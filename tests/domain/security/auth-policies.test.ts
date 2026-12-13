import { describe, expect, it } from 'vitest';
import { sanitizeAuditPayload } from '../../../src/domain/security/audit-actions';
import {
  ABSOLUTE_TTL_MS,
  calculateLockoutDurationMs,
  evaluateSessionValidity,
  INACTIVITY_LIMIT_MS,
  IP_RATE_LIMIT,
  registerIpFailure,
  remainingLockSeconds,
} from '../../../src/domain/security/auth-provider';
import {
  checkDeactivation,
  checkReactivation,
  checkRoleChange,
  USER_RULE_MESSAGES,
} from '../../../src/domain/security/user-rules';
import { CorporateEmailSchema, StrongPasswordSchema } from '../../../src/shared/schemas/auth';

const MIN = 60 * 1000;

describe('Dominio corporativo @turbineh.com (FR-01)', () => {
  it('acepta y normaliza Usuario@TurbineH.com', () => {
    expect(CorporateEmailSchema.parse('  Usuario@TurbineH.com ')).toBe('usuario@turbineh.com');
  });

  it.each(['user@gmail.com', 'user@turbineh.com.evil.test', 'user@sub.turbineh.com', '', '   ', 'turbineh.com', '@turbineh.com'])(
    'rechaza «%s»',
    (value) => {
      expect(CorporateEmailSchema.safeParse(value).success).toBe(false);
    },
  );

  it('mensaje en español para dominios externos', () => {
    const result = CorporateEmailSchema.safeParse('user@gmail.com');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Solo se permiten cuentas corporativas @turbineh.com.');
  });
});

describe('StrongPasswordSchema', () => {
  it.each(['TurbineH!2026', 'Abcdefghi1'])('acepta %s', (value) => {
    expect(StrongPasswordSchema.safeParse(value).success).toBe(true);
  });
  it.each(['Abcdefgh1', 'abcdefghij1', 'ABCDEFGHIJ1', 'Abcdefghijk', `A1${'a'.repeat(127)}`])('rechaza %s', (value) => {
    expect(StrongPasswordSchema.safeParse(value).success).toBe(false);
  });
});

describe('calculateLockoutDurationMs — bloqueo progresivo (FR-19)', () => {
  it.each([0, 1, 2, 3, 4])('%d fallos → sin bloqueo', (n) => expect(calculateLockoutDurationMs(n)).toBe(0));
  it('5 fallos → 15 min', () => expect(calculateLockoutDurationMs(5)).toBe(15 * MIN));
  it.each([6, 7, 8, 9])('%d fallos → 30 min', (n) => expect(calculateLockoutDurationMs(n)).toBe(30 * MIN));
  it.each([10, 15, 100])('%d fallos → 60 min', (n) => expect(calculateLockoutDurationMs(n)).toBe(60 * MIN));
});

describe('Limitación por IP y tiempo restante', () => {
  const t0 = Date.parse('2026-12-10T10:00:00.000Z');

  it('15 fallos dentro de la ventana bloquean 15 minutos; la ventana caducada reinicia el contador', () => {
    let state = registerIpFailure(null, t0);
    for (let i = 1; i < IP_RATE_LIMIT.MAX_FAILURES - 1; i += 1) state = registerIpFailure(state, t0 + i * 1000);
    expect(state.failedCount).toBe(14);
    expect(state.lockedUntil).toBeNull();
    state = registerIpFailure(state, t0 + 20_000);
    expect(state.failedCount).toBe(15);
    expect(state.lockedUntil).toBe(new Date(t0 + 20_000 + 15 * MIN).toISOString());

    const reset = registerIpFailure(state, t0 + 15 * MIN + 1);
    expect(reset.failedCount).toBe(1);
    expect(reset.lockedUntil).toBeNull();
  });

  it('remainingLockSeconds redondea hacia arriba y es 0 si ya caducó', () => {
    expect(remainingLockSeconds(null, t0)).toBe(0);
    expect(remainingLockSeconds(new Date(t0 + 1500).toISOString(), t0)).toBe(2);
    expect(remainingLockSeconds(new Date(t0 - 1).toISOString(), t0)).toBe(0);
  });
});

describe('evaluateSessionValidity — caducidad de sesión (FR-18)', () => {
  const inicio = Date.parse('2026-12-10T08:00:00.000Z');
  const fechaExpiracion = new Date(inicio + ABSOLUTE_TTL_MS).toISOString();
  const session = (ultimaActividadMs: number, activa: number = 1) => ({
    activa,
    ultimaActividad: new Date(ultimaActividadMs).toISOString(),
    fechaExpiracion,
  });

  it('válida dentro de ventana (inactividad 29m59s, vida 7h59m)', () => {
    const now = inicio + 7 * 60 * MIN + 59 * MIN;
    expect(evaluateSessionValidity(session(now - (29 * MIN + 59_000)), 'ACTIVA', now)).toEqual({ valid: true });
  });

  it('borde exacto de inactividad: 30m00s sigue válida, 30m00s + 1 ms → INACTIVITY_TIMEOUT', () => {
    const last = inicio + MIN;
    expect(evaluateSessionValidity(session(last), 'ACTIVA', last + INACTIVITY_LIMIT_MS)).toEqual({ valid: true });
    expect(evaluateSessionValidity(session(last), 'ACTIVA', last + INACTIVITY_LIMIT_MS + 1)).toEqual({
      valid: false,
      reason: 'INACTIVITY_TIMEOUT',
    });
  });

  it('borde de expiración absoluta 8h00m + 1 ms → ABSOLUTE_EXPIRY aunque haya actividad reciente', () => {
    const now = inicio + ABSOLUTE_TTL_MS + 1;
    expect(evaluateSessionValidity(session(now - 1000), 'ACTIVA', inicio + ABSOLUTE_TTL_MS)).toEqual({ valid: true });
    expect(evaluateSessionValidity(session(now - 1000), 'ACTIVA', now)).toEqual({ valid: false, reason: 'ABSOLUTE_EXPIRY' });
  });

  it.each(['DESACTIVADA', 'BLOQUEADA', 'SUSPENDIDA'] as const)('usuario %s → ACCOUNT_DEACTIVATED', (estado) => {
    const now = inicio + MIN;
    expect(evaluateSessionValidity(session(now), estado, now)).toEqual({ valid: false, reason: 'ACCOUNT_DEACTIVATED' });
  });

  it('el orden de evaluación es estricto: sesión cerrada antes que cuenta, cuenta antes que expiración', () => {
    const late = inicio + ABSOLUTE_TTL_MS + 10 * MIN;
    expect(evaluateSessionValidity(session(inicio, 0), 'DESACTIVADA', late)).toEqual({ valid: false, reason: 'SESSION_CLOSED' });
    expect(evaluateSessionValidity(session(inicio), 'DESACTIVADA', late)).toEqual({ valid: false, reason: 'ACCOUNT_DEACTIVATED' });
    expect(evaluateSessionValidity(session(inicio), 'ACTIVA', late)).toEqual({ valid: false, reason: 'ABSOLUTE_EXPIRY' });
  });
});

describe('sanitizeAuditPayload', () => {
  it('elimina recursivamente password, passwordHash, password_hash, token, tokenHash y token_hash', () => {
    const input = {
      nombre: 'Ana',
      password: 'secreto',
      passwordHash: 'pbkdf2…',
      password_hash: 'pbkdf2…',
      token: 'abc',
      tokenHash: 'def',
      token_hash: 'ghi',
      nested: { token: 'x', keep: 1, deeper: [{ password: 'y', ok: true }, 'texto', null] },
    };
    const output = sanitizeAuditPayload(input);
    expect(output).toEqual({ nombre: 'Ana', nested: { keep: 1, deeper: [{ ok: true }, 'texto', null] } });
    expect(JSON.stringify(output)).not.toMatch(/password|token/i);
    // No muta la entrada.
    expect(input.password).toBe('secreto');
  });

  it('respeta escalares y null', () => {
    expect(sanitizeAuditPayload(null)).toBeNull();
    expect(sanitizeAuditPayload(5)).toBe(5);
    expect(sanitizeAuditPayload('x')).toBe('x');
  });
});

describe('Reglas de integridad de usuarios (RB-27)', () => {
  const superadmin = { id: 's1', rol: 'SUPERADMINISTRADOR' as const, estadoCuenta: 'ACTIVA' as const };
  const lector = { id: 'l1', rol: 'LECTOR' as const, estadoCuenta: 'ACTIVA' as const };

  it('prohíbe la auto-desactivación', () => {
    expect(checkDeactivation('l1', lector, 2)).toBe(USER_RULE_MESSAGES.SELF_DEACTIVATION);
  });

  it('prohíbe desactivar al último Superadministrador activo pero permite si hay otro', () => {
    expect(checkDeactivation('otro', superadmin, 1)).toBe(USER_RULE_MESSAGES.LAST_SUPERADMIN_DEACTIVATION);
    expect(checkDeactivation('otro', superadmin, 2)).toBeNull();
  });

  it('prohíbe degradar al último Superadministrador activo', () => {
    expect(checkRoleChange(superadmin, 'ADMINISTRADOR', 1)).toBe(USER_RULE_MESSAGES.LAST_SUPERADMIN_DEMOTION);
    expect(checkRoleChange(superadmin, 'ADMINISTRADOR', 2)).toBeNull();
    expect(checkRoleChange(lector, 'ADMINISTRADOR', 1)).toBeNull();
  });

  it('no desactiva una cuenta ya desactivada ni reactiva una activa', () => {
    expect(checkDeactivation('otro', { ...lector, estadoCuenta: 'DESACTIVADA' }, 1)).toBe(USER_RULE_MESSAGES.ALREADY_DEACTIVATED);
    expect(checkReactivation(lector)).toBe(USER_RULE_MESSAGES.ALREADY_ACTIVE);
    expect(checkReactivation({ ...lector, estadoCuenta: 'DESACTIVADA' })).toBeNull();
  });
});
