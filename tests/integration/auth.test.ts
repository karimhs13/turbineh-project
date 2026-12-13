import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listPermisos } from '../../src/domain/security/roles';
import { AuthMeResponseSchema, DevOutboxResponseSchema } from '../../src/shared/schemas/auth';
import { ApiErrorResponseSchema } from '../../src/shared/schemas/common';
import {
  api,
  auditByRequest,
  auditFor,
  createUserDirect,
  DEMO_PASSWORD,
  ensureSeed,
  getUserRow,
  login,
  loginOk,
  SEED_IDS,
  sessionSetCookie,
  uniqueEmail,
  uniqueIp,
} from './auth-helpers';

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await ensureSeed();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function sessionRowFromCookie(cookie: string) {
  const token = decodeURIComponent(cookie.split('=')[1] ?? '');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { token, hash, row: await env.DB.prepare('SELECT * FROM sesiones WHERE token_hash = ?').bind(hash).first<Record<string, unknown>>() };
}

describe('POST /api/v1/auth/login', () => {
  it.each([
    ['superadmin@turbineh.com', 'SUPERADMINISTRADOR', SEED_IDS.SUPERADMIN],
    ['admin@turbineh.com', 'ADMINISTRADOR', SEED_IDS.ADMIN],
    ['lector@turbineh.com', 'LECTOR', SEED_IDS.LECTOR],
  ] as const)('login correcto de %s (seed) → 200, cookie HttpOnly + SameSite=Lax, sesión hasheada y auditoría', async (email, rol, id) => {
    const response = await api('/auth/login', { method: 'POST', body: { email: email.toUpperCase(), password: DEMO_PASSWORD } });
    expect(response.status).toBe(200);

    const setCookie = sessionSetCookie(response);
    expect(setCookie).not.toBeNull();
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toMatch(/Path=\//);
    expect(setCookie).toMatch(/Max-Age=28800/);
    expect(setCookie).not.toMatch(/Secure/i); // http://localhost → sin Secure

    const body = AuthMeResponseSchema.parse(await response.json());
    expect(body.user).toMatchObject({ id, email, rol, estadoCuenta: 'ACTIVA' });
    expect(body.permissions).toEqual(listPermisos(rol));
    expect(JSON.stringify(body)).not.toMatch(/passwordHash|password_hash|pbkdf2/);

    const cookie = (setCookie ?? '').split(';')[0] ?? '';
    const { token, hash, row } = await sessionRowFromCookie(cookie);
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(row).toMatchObject({ usuario_id: id, activa: 1, token_hash: hash });
    // Nunca se persiste el token en claro.
    const leak = await env.DB.prepare('SELECT COUNT(*) AS n FROM sesiones WHERE token_hash = ?').bind(token).first<{ n: number }>();
    expect(leak?.n).toBe(0);
    expect(Date.parse(String(row?.['fecha_expiracion'])) - Date.parse(String(row?.['fecha_inicio']))).toBe(8 * 60 * 60 * 1000);

    const audit = await auditByRequest(response.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['AUTH_LOGIN_SUCCESS']);
    expect(audit[0]).toMatchObject({ actor_usuario_id: id, actor_email: email, actor_rol: rol, entidad_afectada: 'Sesion' });
    expect(`${audit[0]?.valor_nuevo}`).not.toContain(token);
  });

  it('correo no corporativo (externo@gmail.com) → 400 VALIDATION_ERROR', async () => {
    const response = await api('/auth/login', { method: 'POST', body: { email: 'externo@gmail.com', password: 'loquesea' } });
    expect(response.status).toBe(400);
    const body = ApiErrorResponseSchema.parse(await response.json());
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(body.error.details)).toContain('Solo se permiten cuentas corporativas @turbineh.com.');
  });

  it('JSON malformado → 400 (no 500)', async () => {
    const response = await api('/auth/login', { method: 'POST', rawBody: '{"email":' });
    expect(response.status).toBe(400);
    expect(ApiErrorResponseSchema.parse(await response.json()).error.code).toBe('VALIDATION_ERROR');
  });

  it('contraseña incorrecta → 401 UNAUTHORIZED, sin cookie y con AUTH_LOGIN_FAILED auditado', async () => {
    const user = await createUserDirect('LECTOR');
    const response = await api('/auth/login', { method: 'POST', body: { email: user.email, password: 'Incorrecta2026' } });
    expect(response.status).toBe(401);
    expect(sessionSetCookie(response)).toBeNull();
    const body = ApiErrorResponseSchema.parse(await response.json());
    expect(body.error).toMatchObject({ code: 'UNAUTHORIZED', message: 'Correo o contraseña incorrectos.' });

    const audit = await auditByRequest(response.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['AUTH_LOGIN_FAILED']);
    expect(audit[0]?.actor_usuario_id).toBe(user.id);
    expect((await getUserRow(user.id))?.failed_login_attempts).toBe(1);
  });

  it('correo corporativo inexistente → 401 con el mismo mensaje y auditoría sin actor', async () => {
    const response = await api('/auth/login', { method: 'POST', body: { email: uniqueEmail('fantasma'), password: 'Loquesea2026' } });
    expect(response.status).toBe(401);
    expect(ApiErrorResponseSchema.parse(await response.json()).error.message).toBe('Correo o contraseña incorrectos.');
    const audit = await auditByRequest(response.headers.get('X-Request-Id'));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ accion: 'AUTH_LOGIN_FAILED', actor_usuario_id: null });
  });

  it('fuerza bruta (FR-19): el 5.º fallo bloquea → 429 con retryAfterSeconds y AUTH_ACCOUNT_LOCKED; la contraseña correcta sigue bloqueada', async () => {
    const user = await createUserDirect('LECTOR');
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await api('/auth/login', { method: 'POST', body: { email: user.email, password: `Mal${attempt}2026xx` } });
      expect(response.status).toBe(401);
    }

    const fifth = await api('/auth/login', { method: 'POST', body: { email: user.email, password: 'Mal52026xx' } });
    expect(fifth.status).toBe(429);
    const body = ApiErrorResponseSchema.parse(await fifth.json());
    expect(body.error.code).toBe('TOO_MANY_REQUESTS');
    expect(body.error.details?.['retryAfterSeconds']).toBe(15 * 60);
    expect(Number(fifth.headers.get('Retry-After'))).toBe(15 * 60);
    expect((await auditByRequest(fifth.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual([
      'AUTH_LOGIN_FAILED',
      'AUTH_ACCOUNT_LOCKED',
    ]);

    const row = await getUserRow(user.id);
    expect(row?.failed_login_attempts).toBe(5);
    expect(Date.parse(row?.locked_until ?? '')).toBeGreaterThan(Date.now());

    // Contraseña correcta mientras locked_until está vigente → sigue en 429 y sin sesión.
    const correct = await api('/auth/login', { method: 'POST', body: { email: user.email, password: user.password } });
    expect(correct.status).toBe(429);
    expect(sessionSetCookie(correct)).toBeNull();
    const retry = ApiErrorResponseSchema.parse(await correct.json()).error.details?.['retryAfterSeconds'];
    expect(typeof retry === 'number' && retry > 0).toBe(true);
    expect((await getUserRow(user.id))?.failed_login_attempts).toBe(5);
  });

  it('bloqueo progresivo: tras caducar el primer bloqueo, el 6.º fallo bloquea 30 minutos; un login correcto reinicia contadores', async () => {
    const user = await createUserDirect('LECTOR');
    const expired = new Date(Date.now() - 1000).toISOString();
    await env.DB.prepare('UPDATE usuarios SET failed_login_attempts = 5, locked_until = ? WHERE id = ?').bind(expired, user.id).run();

    const sixth = await api('/auth/login', { method: 'POST', body: { email: user.email, password: 'MalOtraVez2026' } });
    expect(sixth.status).toBe(429);
    expect(ApiErrorResponseSchema.parse(await sixth.json()).error.details?.['retryAfterSeconds']).toBe(30 * 60);

    await env.DB.prepare('UPDATE usuarios SET locked_until = ? WHERE id = ?').bind(expired, user.id).run();
    const ok = await api('/auth/login', { method: 'POST', body: { email: user.email, password: user.password } });
    expect(ok.status).toBe(200);
    const row = await getUserRow(user.id);
    expect(row?.failed_login_attempts).toBe(0);
    expect(row?.locked_until).toBeNull();
  });

  it('límite por IP: 15 fallos desde la misma IP en 15 min bloquean ese origen (429) incluso para otra cuenta', async () => {
    const ip = uniqueIp();
    for (let i = 0; i < 14; i += 1) {
      const response = await api('/auth/login', { method: 'POST', ip, body: { email: uniqueEmail('ipbrute'), password: 'Nada2026xxxx' } });
      expect(response.status).toBe(401);
    }
    const fifteenth = await api('/auth/login', { method: 'POST', ip, body: { email: uniqueEmail('ipbrute'), password: 'Nada2026xxxx' } });
    expect(fifteenth.status).toBe(429);

    const blocked = await api('/auth/login', { method: 'POST', ip, body: { email: 'admin@turbineh.com', password: DEMO_PASSWORD } });
    expect(blocked.status).toBe(429);
    // Desde otra IP la cuenta legítima sigue pudiendo entrar.
    expect((await login('admin@turbineh.com')).response.status).toBe(200);
  });

  it('cuenta DESACTIVADA con contraseña correcta → 401 y sin sesión', async () => {
    const user = await createUserDirect('LECTOR');
    await env.DB.prepare("UPDATE usuarios SET estado_cuenta = 'DESACTIVADA' WHERE id = ?").bind(user.id).run();
    const response = await api('/auth/login', { method: 'POST', body: { email: user.email, password: user.password } });
    expect(response.status).toBe(401);
    expect(sessionSetCookie(response)).toBeNull();
    expect(ApiErrorResponseSchema.parse(await response.json()).error.message).toMatch(/no está activa/);
  });
});

describe('GET /api/v1/auth/me y caducidad de sesión (FR-18)', () => {
  it('con cookie válida devuelve usuario, permisos heredados y sesión; renueva ultima_actividad', async () => {
    const cookie = await loginOk('admin@turbineh.com');
    const { row: before } = await sessionRowFromCookie(cookie);
    const response = await api('/auth/me', { cookie });
    expect(response.status).toBe(200);
    const body = AuthMeResponseSchema.parse(await response.json());
    expect(body.user.email).toBe('admin@turbineh.com');
    expect(body.permissions).toEqual(expect.arrayContaining(['session.self.read', 'system.health.read', 'users.read', 'audit.read']));
    expect(body.permissions).not.toContain('users.manage_superadmin');
    expect(body.session.id).toBe(before?.['id']);
    const { row: after } = await sessionRowFromCookie(cookie);
    expect(String(after?.['ultima_actividad']) >= String(before?.['ultima_actividad'])).toBe(true);
  });

  it('sin cookie → 401; cookie desconocida → 401 y la cookie se limpia', async () => {
    expect((await api('/auth/me')).status).toBe(401);
    const response = await api('/auth/me', { cookie: 'invoiceh_session=token-inventado-que-no-existe-1234567890' });
    expect(response.status).toBe(401);
    expect(sessionSetCookie(response)).toMatch(/Max-Age=0/);
  });

  it('inactividad > 30 min → 401, sesión cerrada con INACTIVITY_TIMEOUT y AUTH_SESSION_EXPIRED auditado', async () => {
    const cookie = await loginOk('lector@turbineh.com');
    const { hash, row } = await sessionRowFromCookie(cookie);
    const stale = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    await env.DB.prepare('UPDATE sesiones SET ultima_actividad = ? WHERE token_hash = ?').bind(stale, hash).run();

    const response = await api('/auth/me', { cookie });
    expect(response.status).toBe(401);
    const body = ApiErrorResponseSchema.parse(await response.json());
    expect(body.error.details).toMatchObject({ reason: 'INACTIVITY_TIMEOUT' });
    expect(sessionSetCookie(response)).toMatch(/Max-Age=0/);

    const { row: closed } = await sessionRowFromCookie(cookie);
    expect(closed).toMatchObject({ activa: 0, motivo_cierre: 'INACTIVITY_TIMEOUT' });
    expect(closed?.['fecha_cierre']).not.toBeNull();
    const audit = await auditByRequest(response.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['AUTH_SESSION_EXPIRED']);
    expect(audit[0]).toMatchObject({ entidad_id: row?.['id'], motivo: 'INACTIVITY_TIMEOUT', actor_usuario_id: SEED_IDS.LECTOR });

    // Reintentar con la misma cookie sigue en 401 sin duplicar el evento.
    const again = await api('/auth/me', { cookie });
    expect(again.status).toBe(401);
    expect(await auditByRequest(again.headers.get('X-Request-Id'))).toEqual([]);
  });

  it('expiración absoluta (8 h) aunque haya actividad reciente → 401 ABSOLUTE_EXPIRY', async () => {
    const cookie = await loginOk('lector@turbineh.com');
    const { hash } = await sessionRowFromCookie(cookie);
    await env.DB.prepare('UPDATE sesiones SET fecha_expiracion = ? WHERE token_hash = ?')
      .bind(new Date(Date.now() - 1).toISOString(), hash)
      .run();
    const response = await api('/auth/me', { cookie });
    expect(response.status).toBe(401);
    const { row } = await sessionRowFromCookie(cookie);
    expect(row).toMatchObject({ activa: 0, motivo_cierre: 'ABSOLUTE_EXPIRY' });
  });
});

describe('POST /api/v1/auth/logout', () => {
  it('invalida la sesión en D1, limpia la cookie, audita y la cookie anterior deja de servir', async () => {
    const cookie = await loginOk('admin@turbineh.com');
    const response = await api('/auth/logout', { method: 'POST', cookie });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(sessionSetCookie(response)).toMatch(/invoiceh_session=;.*Max-Age=0/);

    const { row } = await sessionRowFromCookie(cookie);
    expect(row).toMatchObject({ activa: 0, motivo_cierre: 'LOGOUT' });
    expect((await auditByRequest(response.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['AUTH_LOGOUT']);

    expect((await api('/auth/me', { cookie })).status).toBe(401);
    expect((await api('/auth/logout', { method: 'POST', cookie })).status).toBe(401);
  });

  it('sin sesión → 401', async () => {
    expect((await api('/auth/logout', { method: 'POST' })).status).toBe(401);
  });
});

describe('Recuperación de contraseña (FR-72)', () => {
  async function latestOutboxFor(email: string) {
    const response = await api('/auth/dev-outbox');
    expect(response.status).toBe(200);
    const { items } = DevOutboxResponseSchema.parse(await response.json());
    return items.find((item) => item.destinatario === email);
  }

  it('forgot-password responde 200 con el mismo mensaje exista o no la cuenta y solo escribe correo para la existente', async () => {
    const user = await createUserDirect('LECTOR');
    const ghost = uniqueEmail('fantasma');
    const countBefore = await env.DB.prepare('SELECT COUNT(*) AS n FROM simulated_outbox').first<{ n: number }>();

    const existing = await api('/auth/forgot-password', { method: 'POST', body: { email: user.email } });
    const missing = await api('/auth/forgot-password', { method: 'POST', body: { email: ghost } });
    expect(existing.status).toBe(200);
    expect(missing.status).toBe(200);
    expect(await existing.json()).toEqual(await missing.json());

    const countAfter = await env.DB.prepare('SELECT COUNT(*) AS n FROM simulated_outbox').first<{ n: number }>();
    expect((countAfter?.n ?? 0) - (countBefore?.n ?? 0)).toBe(1);
    const ghostMail = await env.DB.prepare('SELECT COUNT(*) AS n FROM simulated_outbox WHERE destinatario = ?').bind(ghost).first<{ n: number }>();
    expect(ghostMail?.n).toBe(0);

    expect((await auditByRequest(existing.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['AUTH_PASSWORD_RESET_REQUESTED']);
    expect(await auditByRequest(missing.headers.get('X-Request-Id'))).toEqual([]);
  });

  it('forgot-password con formato inválido → 400', async () => {
    expect((await api('/auth/forgot-password', { method: 'POST', body: { email: 'alguien@gmail.com' } })).status).toBe(400);
  });

  it('reset-password: cambia la contraseña, revoca sesiones (PASSWORD_RESET), rechaza reutilizar el token (422) y permite login con la nueva', async () => {
    const user = await createUserDirect('ADMINISTRADOR');
    const oldCookie = await loginOk(user.email, user.password);

    await api('/auth/forgot-password', { method: 'POST', body: { email: user.email } });
    const mail = await latestOutboxFor(user.email);
    expect(mail).toBeDefined();
    const resetUrl = String(mail?.metadata?.['resetUrl']);
    expect(resetUrl).toMatch(/^http:\/\/localhost\/reset-password\?token=/);
    const token = decodeURIComponent(new URL(resetUrl).searchParams.get('token') ?? '');
    expect(mail?.cuerpo).toContain(resetUrl);
    // El token solo existe hasheado en D1.
    const stored = await env.DB.prepare('SELECT COUNT(*) AS n FROM password_reset_tokens WHERE token_hash = ?').bind(token).first<{ n: number }>();
    expect(stored?.n).toBe(0);

    const newPassword = 'NuevaClave2026Z';
    const reset = await api('/auth/reset-password', { method: 'POST', body: { token, newPassword } });
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ ok: true });

    const { row: oldSession } = await sessionRowFromCookie(oldCookie);
    expect(oldSession).toMatchObject({ activa: 0, motivo_cierre: 'PASSWORD_RESET' });
    expect((await api('/auth/me', { cookie: oldCookie })).status).toBe(401);

    const reuse = await api('/auth/reset-password', { method: 'POST', body: { token, newPassword: 'OtraClave2026Q' } });
    expect(reuse.status).toBe(422);
    expect(ApiErrorResponseSchema.parse(await reuse.json()).error.code).toBe('UNPROCESSABLE_ENTITY');

    expect((await login(user.email, user.password)).response.status).toBe(401);
    expect((await login(user.email, newPassword)).response.status).toBe(200);

    const completed = await auditByRequest(reset.headers.get('X-Request-Id'));
    expect(completed.map((a) => a.accion)).toEqual(['AUTH_PASSWORD_RESET_COMPLETED']);
    expect(JSON.stringify(completed)).not.toContain(token);
    expect(JSON.stringify(completed)).not.toContain(newPassword);
  });

  it('reset-password con token caducado o inventado → 422; contraseña débil → 400', async () => {
    const user = await createUserDirect('LECTOR');
    await api('/auth/forgot-password', { method: 'POST', body: { email: user.email } });
    const mail = await latestOutboxFor(user.email);
    const token = decodeURIComponent(new URL(String(mail?.metadata?.['resetUrl'])).searchParams.get('token') ?? '');

    expect((await api('/auth/reset-password', { method: 'POST', body: { token, newPassword: 'debil' } })).status).toBe(400);

    await env.DB.prepare('UPDATE password_reset_tokens SET expires_at = ? WHERE usuario_id = ?')
      .bind(new Date(Date.now() - 1).toISOString(), user.id)
      .run();
    expect((await api('/auth/reset-password', { method: 'POST', body: { token, newPassword: 'ValidaPeroTarde2026' } })).status).toBe(422);
    expect(
      (await api('/auth/reset-password', { method: 'POST', body: { token: 'x'.repeat(43), newPassword: 'ValidaPeroTarde2026' } })).status,
    ).toBe(422);
    expect(await auditFor('AUTH_PASSWORD_RESET_COMPLETED', user.id)).toEqual([]);
  });

  it('dev-outbox → 403 fuera del entorno demo sintético', async () => {
    await env.DB.prepare("UPDATE system_meta SET value = 'production' WHERE key = 'environment'").run();
    try {
      const response = await api('/auth/dev-outbox');
      expect(response.status).toBe(403);
      expect(ApiErrorResponseSchema.parse(await response.json()).error.code).toBe('FORBIDDEN');
    } finally {
      await ensureSeed();
    }
  });
});

describe('Rutas públicas de SLICE-01 siguen públicas', () => {
  it('GET /api/v1/health no exige sesión', async () => {
    const response = await api('/health');
    expect(response.status).toBe(200);
  });
});
