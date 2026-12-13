import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditListResponseSchema } from '../../src/shared/schemas/audit';
import { ApiErrorResponseSchema } from '../../src/shared/schemas/common';
import { createDb } from '../../src/infrastructure/db/client';
import { AuditRepository } from '../../src/infrastructure/db/repositories/audit-repository';
import { api, createUserDirect, ensureSeed, loginOk, uniqueEmail } from './auth-helpers';

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await ensureSeed();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Genera tráfico auditable variado: logins (correcto/fallido), alta, edición, reset y denegación. */
async function generateAuditTraffic(adminCookie: string): Promise<{ userId: string }> {
  await api('/auth/login', { method: 'POST', body: { email: 'admin@turbineh.com', password: 'ClaveErronea2026' } });
  const created = await api('/users', {
    method: 'POST',
    cookie: adminCookie,
    body: { nombre: 'Auditada Prueba', email: uniqueEmail('auditada'), rol: 'LECTOR', password: 'SecretoMuyLargo2026' },
  });
  const { user } = (await created.json()) as { user: { id: string } };
  await api(`/users/${user.id}`, { method: 'PATCH', cookie: adminCookie, body: { nombre: 'Auditada Editada', version: 1 } });
  const lectorCookie = await loginOk('lector@turbineh.com');
  await api('/audit', { cookie: lectorCookie });
  const target = await createUserDirect('LECTOR');
  await api('/auth/forgot-password', { method: 'POST', body: { email: target.email } });
  return { userId: user.id };
}

describe('GET /api/v1/audit (read-only, FR-75)', () => {
  it.each(['admin@turbineh.com', 'superadmin@turbineh.com'])('%s obtiene eventos paginados en orden descendente', async (email) => {
    const cookie = await loginOk(email);
    await generateAuditTraffic(cookie);
    const response = await api('/audit?page=1&pageSize=5', { cookie });
    expect(response.status).toBe(200);
    const body = AuditListResponseSchema.parse(await response.json());
    expect(body.items).toHaveLength(5);
    expect(body.pagination.page).toBe(1);
    expect(body.pagination.pageSize).toBe(5);
    const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM registros_auditoria').first<{ n: number }>();
    expect(body.pagination.totalItems).toBe(total?.n);
    expect(body.pagination.totalPages).toBe(Math.ceil((total?.n ?? 0) / 5));
    const dates = body.items.map((i) => i.fechaHora);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('filtra por accion y entidadAfectada; valorAnterior/valorNuevo llegan como JSON', async () => {
    const cookie = await loginOk('admin@turbineh.com');
    const { userId } = await generateAuditTraffic(cookie);

    const updated = AuditListResponseSchema.parse(await (await api('/audit?accion=USER_UPDATED&pageSize=100', { cookie })).json());
    expect(updated.items.length).toBeGreaterThan(0);
    expect(updated.items.every((i) => i.accion === 'USER_UPDATED')).toBe(true);
    const mine = updated.items.find((i) => i.entidadId === userId);
    expect(mine?.valorAnterior).toMatchObject({ nombre: 'Auditada Prueba' });
    expect(mine?.valorNuevo).toMatchObject({ nombre: 'Auditada Editada' });

    const sesiones = AuditListResponseSchema.parse(await (await api('/audit?entidadAfectada=Sesion&pageSize=100', { cookie })).json());
    expect(sesiones.items.length).toBeGreaterThan(0);
    expect(sesiones.items.every((i) => i.entidadAfectada === 'Sesion')).toBe(true);

    const seed = AuditListResponseSchema.parse(await (await api('/audit?accion=SYSTEM_SEED_INITIALIZED', { cookie })).json());
    expect(seed.items).toHaveLength(1);
    expect(seed.items[0]).toMatchObject({ entidadAfectada: 'Sistema', actorUsuarioId: null });
  });

  it('filtra por rango de fechas UTC y por actor; rango invertido o fecha no UTC → 400', async () => {
    const cookie = await loginOk('admin@turbineh.com');
    await generateAuditTraffic(cookie);
    const future = AuditListResponseSchema.parse(await (await api('/audit?desde=2999-01-01T00:00:00.000Z', { cookie })).json());
    expect(future.pagination.totalItems).toBe(0);
    const past = AuditListResponseSchema.parse(
      await (await api('/audit?desde=2026-12-10T00:00:00Z&hasta=2026-12-10T00:00:00.000Z', { cookie })).json(),
    );
    expect(past.items.map((i) => i.accion)).toContain('SYSTEM_SEED_INITIALIZED');
    const byActor = AuditListResponseSchema.parse(
      await (await api('/audit?actorUsuarioId=00000000-0000-4000-8000-000000000002&pageSize=100', { cookie })).json(),
    );
    expect(byActor.items.length).toBeGreaterThan(0);
    expect(byActor.items.every((i) => i.actorUsuarioId === '00000000-0000-4000-8000-000000000002')).toBe(true);

    expect((await api('/audit?desde=2026-12-11T00:00:00.000Z&hasta=2026-12-10T00:00:00.000Z', { cookie })).status).toBe(400);
    expect((await api('/audit?desde=10/12/2026', { cookie })).status).toBe(400);
  });

  it('ningún registro contiene contraseñas, hashes ni tokens en valor_anterior / valor_nuevo', async () => {
    const cookie = await loginOk('admin@turbineh.com');
    await generateAuditTraffic(cookie);
    const { results } = await env.DB.prepare('SELECT valor_anterior, valor_nuevo FROM registros_auditoria').all<{
      valor_anterior: string | null;
      valor_nuevo: string | null;
    }>();
    expect(results.length).toBeGreaterThan(5);
    const tokenHashes = await env.DB.prepare('SELECT token_hash FROM sesiones UNION SELECT token_hash FROM password_reset_tokens').all<{
      token_hash: string;
    }>();
    for (const row of results) {
      const text = `${row.valor_anterior ?? ''} ${row.valor_nuevo ?? ''}`;
      expect(text).not.toMatch(/"(password|passwordHash|password_hash|newPassword|token|tokenHash|token_hash)"/);
      expect(text).not.toMatch(/pbkdf2_sha256/);
      expect(text).not.toContain('SecretoMuyLargo2026');
      for (const { token_hash } of tokenHashes.results) expect(text).not.toContain(token_hash);
    }
  });
});

describe('Inmutabilidad a nivel SQLite (RB-28)', () => {
  it('UPDATE directo sobre registros_auditoria lanza error por trg_registros_auditoria_no_update', async () => {
    await expect(env.DB.prepare("UPDATE registros_auditoria SET motivo = 'tampered'").run()).rejects.toThrow(
      /RegistroAuditoria es inmutable: UPDATE prohibido/,
    );
    const tampered = await env.DB.prepare("SELECT COUNT(*) AS n FROM registros_auditoria WHERE motivo = 'tampered'").first<{ n: number }>();
    expect(tampered?.n).toBe(0);
  });

  it('DELETE directo sobre registros_auditoria lanza error por trg_registros_auditoria_no_delete', async () => {
    const before = await env.DB.prepare('SELECT COUNT(*) AS n FROM registros_auditoria').first<{ n: number }>();
    await expect(env.DB.prepare('DELETE FROM registros_auditoria').run()).rejects.toThrow(
      /RegistroAuditoria es inmutable: DELETE prohibido/,
    );
    const after = await env.DB.prepare('SELECT COUNT(*) AS n FROM registros_auditoria').first<{ n: number }>();
    expect(after?.n).toBe(before?.n);
    expect(after?.n).toBeGreaterThan(0);
  });

  it('INSERT OR REPLACE sobre un id existente no sobrescribe el registro (trg_registros_auditoria_no_replace)', async () => {
    const seedId = '00000000-0000-4000-8000-0000000000a1';
    const original = await env.DB.prepare('SELECT * FROM registros_auditoria WHERE id = ?').bind(seedId).first();
    const before = await env.DB.prepare('SELECT COUNT(*) AS n FROM registros_auditoria').first<{ n: number }>();
    expect(original).toMatchObject({ accion: 'SYSTEM_SEED_INITIALIZED' });

    await env.DB.prepare(
      "INSERT OR REPLACE INTO registros_auditoria (id, fecha_hora, accion, entidad_afectada, motivo) VALUES (?, '2026-01-01T00:00:00.000Z', 'FALSO', 'Sistema', 'tampered')",
    )
      .bind(seedId)
      .run();

    expect(await env.DB.prepare('SELECT * FROM registros_auditoria WHERE id = ?').bind(seedId).first()).toEqual(original);
    const after = await env.DB.prepare('SELECT COUNT(*) AS n FROM registros_auditoria').first<{ n: number }>();
    expect(after?.n).toBe(before?.n);
    const tampered = await env.DB.prepare("SELECT COUNT(*) AS n FROM registros_auditoria WHERE accion = 'FALSO' OR motivo = 'tampered'").first<{ n: number }>();
    expect(tampered?.n).toBe(0);
  });

  it('el trigger anti-REPLACE no rompe el seed: re-ejecutarlo mantiene un único registro inicial', async () => {
    await ensureSeed();
    await ensureSeed();
    const seedRows = await env.DB.prepare("SELECT COUNT(*) AS n FROM registros_auditoria WHERE accion = 'SYSTEM_SEED_INITIALIZED'").first<{
      n: number;
    }>();
    expect(seedRows?.n).toBe(1);
  });

  it('las inserciones nuevas (id distinto) siguen funcionando con normalidad', async () => {
    const repo = new AuditRepository(createDb(env.DB));
    const id = crypto.randomUUID();
    await repo.append({
      id,
      fechaHora: new Date().toISOString(),
      actorUsuarioId: null,
      actorEmail: null,
      actorRol: null,
      accion: 'AUTHZ_DENIED',
      entidadAfectada: 'Usuario',
      entidadId: null,
      valorAnterior: null,
      valorNuevo: null,
      motivo: 'Prueba de inserción',
      requestId: null,
      ipOrigen: null,
    });
    expect(await env.DB.prepare('SELECT motivo FROM registros_auditoria WHERE id = ?').bind(id).first()).toEqual({
      motivo: 'Prueba de inserción',
    });
  });

  it('AuditRepository solo expone append y findPaginated (sin update/delete)', () => {
    const repo = new AuditRepository(createDb(env.DB));
    const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(repo)).filter((name) => name !== 'constructor');
    expect(methods.sort()).toEqual(['append', 'findPaginated']);
  });

  it.each(['DELETE', 'PATCH', 'PUT'])('%s /api/v1/audit/1 → 404 (no existen rutas de modificación)', async (method) => {
    const cookie = await loginOk('superadmin@turbineh.com');
    const response = await api('/audit/1', { method, cookie, body: { motivo: 'tampered' } });
    expect(response.status).toBe(404);
    expect(ApiErrorResponseSchema.parse(await response.json()).error.code).toBe('NOT_FOUND');
  });
});
