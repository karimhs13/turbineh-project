/**
 * Autenticación modular (NFR-44) y políticas puras de seguridad de sesión (FR-18, FR-19).
 * Sin dependencias de Hono, D1 ni Web Crypto: todo es determinista y testeable con un reloj inyectado.
 */

export interface AuthCredentials {
  /** Correo corporativo ya normalizado (`trim().toLowerCase()`). */
  email: string;
  password: string;
}

export type AuthResult =
  | { ok: true; usuarioId: string }
  | { ok: false; reason: 'INVALID_CREDENTIALS' };

/**
 * Contrato de cualquier proveedor de autenticación. Un futuro `TotpAuthProvider` (2FA) podrá
 * decorar o sustituir a `PasswordAuthProvider` sin modificar la tabla `usuarios` ni `AuthService`.
 */
export interface IAuthProvider {
  readonly method: string;
  authenticate(credentials: AuthCredentials): Promise<AuthResult>;
}

/** Credencial almacenada desacoplada del esquema de `usuarios`. */
export interface StoredCredential {
  usuarioId: string;
  secretHash: string;
}

/** Puerto de lectura de credenciales que consume un `IAuthProvider` basado en secreto. */
export interface ICredentialStore {
  findCredentialByEmail(email: string): Promise<StoredCredential | null>;
}

/* ------------------------------------------------------------------------------------------------
 * Bloqueo progresivo por fuerza bruta (FR-19)
 * ---------------------------------------------------------------------------------------------- */

const MINUTE_MS = 60 * 1000;

export const LOCKOUT_FIRST_THRESHOLD = 5;

/** Duración del bloqueo según el número de fallos consecutivos tras incrementar el contador. */
export function calculateLockoutDurationMs(failedAttemptsAfterIncrement: number): number {
  if (!Number.isInteger(failedAttemptsAfterIncrement) || failedAttemptsAfterIncrement < LOCKOUT_FIRST_THRESHOLD) {
    return 0;
  }
  if (failedAttemptsAfterIncrement === LOCKOUT_FIRST_THRESHOLD) return 15 * MINUTE_MS;
  if (failedAttemptsAfterIncrement <= 9) return 30 * MINUTE_MS;
  return 60 * MINUTE_MS;
}

/** Umbral por IP: 15 fallos dentro de una ventana de 15 minutos → bloqueo de 15 minutos. */
export const IP_RATE_LIMIT = {
  MAX_FAILURES: 15,
  WINDOW_MS: 15 * MINUTE_MS,
  LOCKOUT_MS: 15 * MINUTE_MS,
} as const;

export interface IpRateLimitState {
  failedCount: number;
  firstFailedAt: string;
  lockedUntil: string | null;
}

/** Nuevo estado del contador por IP tras un intento fallido (reinicia la ventana si ha caducado). */
export function registerIpFailure(previous: IpRateLimitState | null, nowMs: number): IpRateLimitState {
  const nowIso = new Date(nowMs).toISOString();
  const windowExpired = previous === null || nowMs - Date.parse(previous.firstFailedAt) > IP_RATE_LIMIT.WINDOW_MS;
  const failedCount = windowExpired ? 1 : previous.failedCount + 1;
  const firstFailedAt = windowExpired ? nowIso : previous.firstFailedAt;
  const lockedUntil =
    failedCount >= IP_RATE_LIMIT.MAX_FAILURES ? new Date(nowMs + IP_RATE_LIMIT.LOCKOUT_MS).toISOString() : null;
  return { failedCount, firstFailedAt, lockedUntil };
}

/** Segundos restantes de un bloqueo (`0` si no está bloqueado). Redondea hacia arriba. */
export function remainingLockSeconds(lockedUntil: string | null, nowMs: number): number {
  if (lockedUntil === null) return 0;
  const remaining = Date.parse(lockedUntil) - nowMs;
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}

/* ------------------------------------------------------------------------------------------------
 * Caducidad de sesión (FR-18)
 * ---------------------------------------------------------------------------------------------- */

export const INACTIVITY_LIMIT_MS = 30 * MINUTE_MS;
export const ABSOLUTE_TTL_MS = 8 * 60 * MINUTE_MS;

export type EstadoCuentaNombre = 'ACTIVA' | 'SUSPENDIDA' | 'BLOQUEADA' | 'DESACTIVADA';

export interface SessionSnapshot {
  activa: number | boolean;
  ultimaActividad: string;
  fechaExpiracion: string;
}

export type SessionCloseReason = 'ACCOUNT_DEACTIVATED' | 'ABSOLUTE_EXPIRY' | 'INACTIVITY_TIMEOUT';

export type SessionValidity =
  | { valid: true }
  /** La sesión ya estaba cerrada (logout, revocada…): no hay que volver a cerrarla. */
  | { valid: false; reason: 'SESSION_CLOSED' }
  | { valid: false; reason: SessionCloseReason };

/**
 * Evalúa, en este orden estricto: (a) sesión activa, (b) cuenta `ACTIVA`,
 * (c) expiración absoluta y (d) inactividad. Los bordes son inclusivos:
 * exactamente 30 min de inactividad u 8 h de vida siguen siendo válidos; 1 ms más, no.
 */
export function evaluateSessionValidity(
  session: SessionSnapshot,
  userEstado: EstadoCuentaNombre,
  nowMs: number,
): SessionValidity {
  if (!(session.activa === 1 || session.activa === true)) {
    return { valid: false, reason: 'SESSION_CLOSED' };
  }
  if (userEstado !== 'ACTIVA') {
    return { valid: false, reason: 'ACCOUNT_DEACTIVATED' };
  }
  if (nowMs > Date.parse(session.fechaExpiracion)) {
    return { valid: false, reason: 'ABSOLUTE_EXPIRY' };
  }
  if (nowMs - Date.parse(session.ultimaActividad) > INACTIVITY_LIMIT_MS) {
    return { valid: false, reason: 'INACTIVITY_TIMEOUT' };
  }
  return { valid: true };
}
