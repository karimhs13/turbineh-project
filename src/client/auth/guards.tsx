import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import ForbiddenPage from '../features/system/ForbiddenPage';
import { useAuth } from './AuthContext';

export function FullPageSpinner({ label = 'Comprobando la sesión…' }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-screen items-center justify-center bg-slate-50">
      <span aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-4 border-brand-100 border-t-brand-600" />
      <span className="ml-3 text-sm text-slate-600">{label}</span>
    </div>
  );
}

/** Protege las rutas privadas: sin sesión redirige a `/login` recordando el destino. */
export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  return <Outlet />;
}

/** Vista controlada de acceso denegado si falta el permiso (el servidor igualmente devolvería 403). */
export function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { hasPermission } = useAuth();
  if (!hasPermission(permission)) return <ForbiddenPage />;
  return <>{children}</>;
}

function redirectTarget(state: unknown): string {
  if (state !== null && typeof state === 'object' && 'from' in state && typeof state.from === 'string' && state.from.startsWith('/')) {
    return state.from;
  }
  return '/';
}

/** Rutas públicas de autenticación: si ya hay sesión, vuelve a la ruta solicitada originalmente (o al inicio). */
export function RedirectIfAuthenticated({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'authenticated') return <Navigate to={redirectTarget(location.state)} replace />;
  return <>{children}</>;
}
