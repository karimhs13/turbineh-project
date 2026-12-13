import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthMeResponse, LoginRequest, Rol } from '../../shared/schemas/auth';
import { fetchMe, login as apiLogin, logout as apiLogout } from '../api/auth';
import { ApiClientError, onUnauthorized } from '../api/client';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthMeResponse['user'] | null;
  permissions: readonly string[];
  /** Mensaje mostrado en `/login` cuando la sesión expiró o fue revocada. */
  sessionNotice: string | null;
  login: (input: LoginRequest) => Promise<void>;
  logout: (notice?: string | null) => Promise<void>;
  refresh: () => Promise<void>;
  hasPermission: (permission: string) => boolean;
  clearSessionNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const ROLE_LABELS: Readonly<Record<Rol, string>> = {
  LECTOR: 'Lector',
  ADMINISTRADOR: 'Administrador',
  SUPERADMINISTRADOR: 'Superadministrador',
};

/** Estado de autenticación de la SPA: consulta `GET /auth/me` al arrancar y reacciona a cualquier `401`. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [me, setMe] = useState<AuthMeResponse | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await fetchMe();
      setMe(data);
      setStatus('authenticated');
    } catch (error) {
      setMe(null);
      setStatus('anonymous');
      if (!(error instanceof ApiClientError) || error.status !== 401) {
        setSessionNotice(error instanceof ApiClientError ? error.message : 'No se pudo comprobar la sesión.');
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(
    () =>
      onUnauthorized((error) => {
        setMe(null);
        setStatus('anonymous');
        setSessionNotice(error.message);
      }),
    [],
  );

  const login = useCallback(async (input: LoginRequest) => {
    const data = await apiLogin(input);
    setMe(data);
    setStatus('authenticated');
    setSessionNotice(null);
  }, []);

  const logout = useCallback(async (notice: string | null = 'Ha cerrado la sesión correctamente.') => {
    try {
      await apiLogout();
    } catch {
      // Si la sesión ya caducó, fue revocada (401) o falló la red, limpiamos igualmente el estado local.
    } finally {
      setMe(null);
      setStatus('anonymous');
      setSessionNotice(notice);
    }
  }, []);

  const value = useMemo<AuthContextValue>(() => {
    const permissions = me?.permissions ?? [];
    return {
      status,
      user: me?.user ?? null,
      permissions,
      sessionNotice,
      login,
      logout,
      refresh,
      hasPermission: (permission: string) => permissions.includes(permission),
      clearSessionNotice: () => setSessionNotice(null),
    };
  }, [status, me, sessionNotice, login, logout, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (ctx === null) throw new Error('useAuth() debe usarse dentro de <AuthProvider>.');
  return ctx;
}
