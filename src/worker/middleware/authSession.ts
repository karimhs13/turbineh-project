import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { ABSOLUTE_TTL_MS } from '../../domain/security/auth-provider';
import { UnauthorizedError } from '../../shared/errors';
import { createSecurityContainer } from '../composition';
import { isHttps, requestContext } from '../http-helpers';
import type { AppEnv } from '../types';

export const SESSION_COOKIE = 'invoiceh_session';

function cookieOptions(c: Context<AppEnv>) {
  return { path: '/', httpOnly: true, sameSite: 'Lax' as const, secure: isHttps(c) };
}

/** Cookie de sesión `HttpOnly`, `SameSite=Lax`, `Path=/` (y `Secure` en HTTPS). */
export function setSessionCookie(c: Context<AppEnv>, token: string): void {
  setCookie(c, SESSION_COOKIE, token, { ...cookieOptions(c), maxAge: Math.floor(ABSOLUTE_TTL_MS / 1000) });
}

/** Borra la cookie (`Max-Age=0`). */
export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, cookieOptions(c));
}

/**
 * Exige una sesión válida (FR-18): lee `invoiceh_session`, delega en `AuthService.validateSession`
 * (activa → cuenta ACTIVA → expiración absoluta → inactividad), renueva `ultima_actividad` y deja el
 * contexto en `c.get('auth')`. Ante cualquier `401` limpia la cookie del navegador.
 */
export const authSession = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE);
  const { authService } = createSecurityContainer(c.env);
  try {
    c.set('auth', await authService.validateSession(token, requestContext(c)));
  } catch (error) {
    if (error instanceof UnauthorizedError && token !== undefined) {
      clearSessionCookie(c);
    }
    throw error;
  }
  await next();
});
