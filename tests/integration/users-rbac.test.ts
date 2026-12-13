import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserPublicSchema } from '../../src/shared/schemas/auth';
import { ApiErrorResponseSchema } from '../../src/shared/schemas/common';
import { UserResponseSchema, UsersListResponseSchema } from '../../src/shared/schemas/users';
import {
  api,
  auditByRequest,
  auditFor,
  createUserDirect,
  ensureSeed,
  getUserRow,
  loginOk,
  SEED_IDS,
  uniqueEmail,
} from './auth-helpers';

let superCookie = '';
let adminCookie = '';
let lectorCookie = '';

beforeAll(async () => {
  await ensureSeed();
});

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await ensureSeed();
  [superCookie, adminCookie, lectorCookie] = await Promise.all([
    loginOk('superadmin@turbineh.com'),
    loginOk('admin@turbineh.com'),
    loginOk('lector@turbineh.com'),
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function expectDenied(response: Response, actorId: string, permiso: string): Promise<void> {
  expect(response.status).toBe(403);
  const body = ApiErrorResponseSchema.parse(await response.json());
  expect(body.error.code).toBe('FORBIDDEN');
  expect(body.error.details).toMatchObject({ permisoRequerido: permiso });
  const audit = await auditByRequest(response.headers.get('X-Request-Id'));
  expect(audit.map((a) => a.accion)).toEqual(['AUTHZ_DENIED']);
  expect(audit[0]?.actor_usuario_id).toBe(actorId);
  expect(JSON.parse(audit[0]?.valor_nuevo ?? '{}')).toMatchObject({ permisoRequerido: permiso });
}

function newUserBody(rol: string, overrides: Record<string, unknown> = {}) {
  return { nombre: 'Persona de Prueba', email: uniqueEmail(rol.toLowerCase()), rol, password: 'Segura2026Clave', ...overrides };
}

describe('Matriz RBAC (RB-01, NFR-45)', () => {
  it('LECTOR en GET /users, POST /users y GET /audit → 403 + AUTHZ_DENIED', async () => {
    await expectDenied(await api('/users', { cookie: lectorCookie }), SEED_IDS.LECTOR, 'users.read');
    await expectDenied(
      await api('/users', { method: 'POST', cookie: lectorCookie, body: newUserBody('LECTOR') }),
      SEED_IDS.LECTOR,
      'users.create',
    );
    await expectDenied(await api('/audit', { cookie: lectorCookie }), SEED_IDS.LECTOR, 'audit.read');
    await expectDenied(await api(`/users/${SEED_IDS.ADMIN}`, { cookie: lectorCookie }), SEED_IDS.LECTOR, 'users.read');
  });

  it('sin sesión → 401 en todas las rutas protegidas', async () => {
    for (const [method, path] of [
      ['GET', '/users'],
      ['POST', '/users'],
      ['GET', `/users/${SEED_IDS.LECTOR}`],
      ['PATCH', `/users/${SEED_IDS.LECTOR}`],
      ['POST', `/users/${SEED_IDS.LECTOR}/deactivate`],
      ['POST', `/users/${SEED_IDS.LECTOR}/reactivate`],
      ['GET', '/audit'],
    ] as const) {
      const response = await api(path, { method, ...(method === 'GET' ? {} : { body: {} }) });
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  it('ADMINISTRADOR puede listar, crear LECTOR y ADMINISTRADOR, editar y desactivar un LECTOR', async () => {
    const list = await api('/users', { cookie: adminCookie });
    expect(list.status).toBe(200);
    const listed = UsersListResponseSchema.parse(await list.json());
    expect(listed.items.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(listed)).not.toMatch(/passwordHash|password_hash|pbkdf2/);

    const lectorRes = await api('/users', { method: 'POST', cookie: adminCookie, body: newUserBody('LECTOR', { email: '  Nuevo.Lector@TurbineH.com ' }) });
    expect(lectorRes.status).toBe(201);
    const { user: lector } = UserResponseSchema.parse(await lectorRes.json());
    expect(lector).toMatchObject({ email: 'nuevo.lector@turbineh.com', rol: 'LECTOR', estadoCuenta: 'ACTIVA', version: 1, fechaBaja: null });
    expect((await auditByRequest(lectorRes.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['USER_CREATED']);

    const adminRes = await api('/users', { method: 'POST', cookie: adminCookie, body: newUserBody('ADMINISTRADOR') });
    expect(adminRes.status).toBe(201);

    const edit = await api(`/users/${lector.id}`, { method: 'PATCH', cookie: adminCookie, body: { nombre: 'Lector Renombrado', version: 1 } });
    expect(edit.status).toBe(200);
    const { user: edited } = UserResponseSchema.parse(await edit.json());
    expect(edited).toMatchObject({ nombre: 'Lector Renombrado', version: 2 });
    const editAudit = await auditByRequest(edit.headers.get('X-Request-Id'));
    expect(editAudit.map((a) => a.accion)).toEqual(['USER_UPDATED']);
    expect(JSON.parse(editAudit[0]?.valor_anterior ?? '{}')).toMatchObject({ nombre: 'Persona de Prueba', version: 1 });

    const role = await api(`/users/${lector.id}`, { method: 'PATCH', cookie: adminCookie, body: { rol: 'ADMINISTRADOR', motivo: 'Promoción', version: 2 } });
    expect(role.status).toBe(200);
    const roleAudit = await auditByRequest(role.headers.get('X-Request-Id'));
    expect(roleAudit.map((a) => a.accion)).toEqual(['USER_ROLE_CHANGED']);
    expect(roleAudit[0]?.motivo).toBe('Promoción');

    const target = await createUserDirect('LECTOR');
    const deactivate = await api(`/users/${target.id}/deactivate`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Fin de contrato temporal', version: 1 },
    });
    expect(deactivate.status).toBe(200);
    expect(UserResponseSchema.parse(await deactivate.json()).user).toMatchObject({ estadoCuenta: 'DESACTIVADA', version: 2 });
  });

  it('GET /users/:id devuelve el detalle sin passwordHash; id inexistente → 404', async () => {
    const response = await api(`/users/${SEED_IDS.LECTOR}`, { cookie: adminCookie });
    expect(response.status).toBe(200);
    const raw = await response.text();
    expect(raw).not.toMatch(/passwordHash|password_hash|pbkdf2/);
    expect(UserPublicSchema.strict().parse(JSON.parse(raw).user).email).toBe('lector@turbineh.com');
    expect((await api('/users/no-existe', { cookie: adminCookie })).status).toBe(404);
  });

  it('ADMINISTRADOR intentando crear, editar, promover o desactivar un SUPERADMINISTRADOR → 403 + AUTHZ_DENIED', async () => {
    await expectDenied(
      await api('/users', { method: 'POST', cookie: adminCookie, body: newUserBody('SUPERADMINISTRADOR') }),
      SEED_IDS.ADMIN,
      'users.manage_superadmin',
    );
    await expectDenied(
      await api(`/users/${SEED_IDS.SUPERADMIN}`, { method: 'PATCH', cookie: adminCookie, body: { nombre: 'Hackeado', version: 1 } }),
      SEED_IDS.ADMIN,
      'users.manage_superadmin',
    );
    await expectDenied(
      await api(`/users/${SEED_IDS.SUPERADMIN}/deactivate`, {
        method: 'POST',
        cookie: adminCookie,
        body: { motivo: 'Intento de escalada', version: 1 },
      }),
      SEED_IDS.ADMIN,
      'users.manage_superadmin',
    );
    const lector = await createUserDirect('LECTOR');
    await expectDenied(
      await api(`/users/${lector.id}`, { method: 'PATCH', cookie: adminCookie, body: { rol: 'SUPERADMINISTRADOR', version: 1 } }),
      SEED_IDS.ADMIN,
      'users.manage_superadmin',
    );
    // Nada ha cambiado en D1.
    expect((await getUserRow(SEED_IDS.SUPERADMIN))?.estado_cuenta).toBe('ACTIVA');
    expect((await getUserRow(lector.id))?.rol).toBe('LECTOR');
  });

  it('SUPERADMINISTRADOR puede crear y gestionar otro SUPERADMINISTRADOR', async () => {
    const created = await api('/users', { method: 'POST', cookie: superCookie, body: newUserBody('SUPERADMINISTRADOR') });
    expect(created.status).toBe(201);
    const { user } = UserResponseSchema.parse(await created.json());
    expect(user.rol).toBe('SUPERADMINISTRADOR');

    const edit = await api(`/users/${user.id}`, { method: 'PATCH', cookie: superCookie, body: { nombre: 'Super Dos', version: 1 } });
    expect(edit.status).toBe(200);
    const deactivate = await api(`/users/${user.id}/deactivate`, {
      method: 'POST',
      cookie: superCookie,
      body: { motivo: 'Rotación de responsables', version: 2 },
    });
    expect(deactivate.status).toBe(200);
    const reactivate = await api(`/users/${user.id}/reactivate`, {
      method: 'POST',
      cookie: superCookie,
      body: { motivo: 'Vuelve al equipo', version: 3 },
    });
    expect(reactivate.status).toBe(200);
    expect(UserResponseSchema.parse(await reactivate.json()).user).toMatchObject({ estadoCuenta: 'ACTIVA', version: 4 });
  });
});

describe('Reglas de integridad y concurrencia', () => {
  it('email duplicado (también con mayúsculas/espacios) → 409 CONFLICT', async () => {
    const response = await api('/users', { method: 'POST', cookie: adminCookie, body: newUserBody('LECTOR', { email: ' Lector@TurbineH.com ' }) });
    expect(response.status).toBe(409);
    expect(ApiErrorResponseSchema.parse(await response.json()).error.code).toBe('CONFLICT');
  });

  it('validación Zod en alta: contraseña débil o correo externo → 400', async () => {
    expect((await api('/users', { method: 'POST', cookie: adminCookie, body: newUserBody('LECTOR', { password: 'corta' }) })).status).toBe(400);
    expect((await api('/users', { method: 'POST', cookie: adminCookie, body: newUserBody('LECTOR', { email: 'x@gmail.com' }) })).status).toBe(400);
    expect((await api(`/users/${SEED_IDS.LECTOR}`, { method: 'PATCH', cookie: adminCookie, body: { version: 1 } })).status).toBe(400);
  });

  it('colisión optimista: version desactualizada en PATCH → 409 sin modificar el registro', async () => {
    const target = await createUserDirect('LECTOR', { nombre: 'Original' });
    const first = await api(`/users/${target.id}`, { method: 'PATCH', cookie: adminCookie, body: { nombre: 'Primera edición', version: 1 } });
    expect(first.status).toBe(200);
    const stale = await api(`/users/${target.id}`, { method: 'PATCH', cookie: superCookie, body: { nombre: 'Edición pisada', version: 1 } });
    expect(stale.status).toBe(409);
    const body = ApiErrorResponseSchema.parse(await stale.json());
    expect(body.error).toMatchObject({ code: 'CONFLICT', details: { currentVersion: 2 } });
    const row = await env.DB.prepare('SELECT nombre, version FROM usuarios WHERE id = ?').bind(target.id).first();
    expect(row).toEqual({ nombre: 'Primera edición', version: 2 });
    expect(await auditByRequest(stale.headers.get('X-Request-Id'))).toEqual([]);
  });

  it('colisión optimista también en desactivación → 409', async () => {
    const target = await createUserDirect('LECTOR');
    const response = await api(`/users/${target.id}/deactivate`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Motivo suficiente', version: 7 },
    });
    expect(response.status).toBe(409);
    expect((await getUserRow(target.id))?.estado_cuenta).toBe('ACTIVA');
  });

  it('motivo obligatorio (≥ 5 caracteres) para desactivar → 400', async () => {
    const target = await createUserDirect('LECTOR');
    const response = await api(`/users/${target.id}/deactivate`, { method: 'POST', cookie: adminCookie, body: { motivo: 'no', version: 1 } });
    expect(response.status).toBe(400);
    expect(JSON.stringify(ApiErrorResponseSchema.parse(await response.json()).error.details)).toContain('al menos 5 caracteres');
  });

  it('auto-desactivación (actor.id === target.id) → 422', async () => {
    const response = await api(`/users/${SEED_IDS.ADMIN}/deactivate`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Me doy de baja', version: (await getUserRow(SEED_IDS.ADMIN))?.version ?? 1 },
    });
    expect(response.status).toBe(422);
    expect(ApiErrorResponseSchema.parse(await response.json()).error.message).toBe('No puede desactivar su propia cuenta.');
    expect((await getUserRow(SEED_IDS.ADMIN))?.estado_cuenta).toBe('ACTIVA');
  });

  it('degradar o desactivar al último SUPERADMINISTRADOR activo → 422', async () => {
    const activeSupers = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'SUPERADMINISTRADOR' AND estado_cuenta = 'ACTIVA'",
    ).first<{ n: number }>();
    // En esta prueba Elena (seed) es la única Superadministradora activa.
    await env.DB.prepare(
      "UPDATE usuarios SET estado_cuenta = 'DESACTIVADA' WHERE rol = 'SUPERADMINISTRADOR' AND id <> ? AND estado_cuenta = 'ACTIVA'",
    )
      .bind(SEED_IDS.SUPERADMIN)
      .run();
    expect(activeSupers?.n).toBeGreaterThanOrEqual(1);

    const version = (await getUserRow(SEED_IDS.SUPERADMIN))?.version ?? 1;
    const demote = await api(`/users/${SEED_IDS.SUPERADMIN}`, {
      method: 'PATCH',
      cookie: superCookie,
      body: { rol: 'ADMINISTRADOR', version },
    });
    expect(demote.status).toBe(422);
    expect(ApiErrorResponseSchema.parse(await demote.json()).error.message).toMatch(/último Superadministrador/);

    const deactivate = await api(`/users/${SEED_IDS.SUPERADMIN}/deactivate`, {
      method: 'POST',
      cookie: superCookie,
      body: { motivo: 'Intento de dejar el sistema sin Superadministrador', version },
    });
    expect(deactivate.status).toBe(422);
    const row = await getUserRow(SEED_IDS.SUPERADMIN);
    expect(row).toMatchObject({ rol: 'SUPERADMINISTRADOR', estado_cuenta: 'ACTIVA', version });
  });

  it('con dos SUPERADMINISTRADORES activos, uno puede degradar al otro', async () => {
    const other = await createUserDirect('SUPERADMINISTRADOR');
    const response = await api(`/users/${other.id}`, { method: 'PATCH', cookie: superCookie, body: { rol: 'ADMINISTRADOR', version: 1 } });
    expect(response.status).toBe(200);
    expect((await getUserRow(other.id))?.rol).toBe('ADMINISTRADOR');
  });

  it('desactivar con sesión abierta (RB-27): DESACTIVADA sin borrado, sesión revocada al instante y auditoría previa intacta', async () => {
    const target = await createUserDirect('LECTOR');
    const targetCookie = await loginOk(target.email, target.password);
    expect((await api('/auth/me', { cookie: targetCookie })).status).toBe(200);
    const priorAudit = await env.DB.prepare('SELECT * FROM registros_auditoria WHERE actor_usuario_id = ? ORDER BY rowid')
      .bind(target.id)
      .all();
    expect(priorAudit.results.length).toBeGreaterThan(0);

    const response = await api(`/users/${target.id}/deactivate`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Baja definitiva del empleado', version: 1 },
    });
    expect(response.status).toBe(200);

    const row = await getUserRow(target.id);
    expect(row).toMatchObject({ estado_cuenta: 'DESACTIVADA', version: 2 });
    expect(row?.fecha_baja).not.toBeNull();
    const sessions = await env.DB.prepare('SELECT activa, motivo_cierre FROM sesiones WHERE usuario_id = ?').bind(target.id).all();
    expect(sessions.results).toEqual([{ activa: 0, motivo_cierre: 'ACCOUNT_DEACTIVATED' }]);

    const audit = await auditByRequest(response.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['USER_DEACTIVATED']);
    expect(audit[0]?.motivo).toBe('Baja definitiva del empleado');
    expect(JSON.parse(audit[0]?.valor_nuevo ?? '{}')).toMatchObject({ estadoCuenta: 'DESACTIVADA', sesionesRevocadas: 1 });

    expect((await api('/auth/me', { cookie: targetCookie })).status).toBe(401);
    const after = await env.DB.prepare('SELECT * FROM registros_auditoria WHERE actor_usuario_id = ? ORDER BY rowid')
      .bind(target.id)
      .all();
    expect(after.results.slice(0, priorAudit.results.length)).toEqual(priorAudit.results);

    // Desactivar de nuevo una cuenta ya desactivada → 422.
    const again = await api(`/users/${target.id}/deactivate`, { method: 'POST', cookie: adminCookie, body: { motivo: 'Otra vez más', version: 2 } });
    expect(again.status).toBe(422);
  });

  it('reactivar devuelve el acceso, limpia bloqueos y registra USER_REACTIVATED; reactivar una cuenta activa → 422', async () => {
    const target = await createUserDirect('LECTOR');
    await api(`/users/${target.id}/deactivate`, { method: 'POST', cookie: adminCookie, body: { motivo: 'Excedencia larga', version: 1 } });
    await env.DB.prepare('UPDATE usuarios SET failed_login_attempts = 3, locked_until = ? WHERE id = ?')
      .bind(new Date(Date.now() + 60_000).toISOString(), target.id)
      .run();
    expect((await api('/auth/login', { method: 'POST', body: { email: target.email, password: target.password } })).status).toBe(429);

    const response = await api(`/users/${target.id}/reactivate`, { method: 'POST', cookie: adminCookie, body: { motivo: 'Fin de excedencia', version: 2 } });
    expect(response.status).toBe(200);
    expect(UserResponseSchema.parse(await response.json()).user).toMatchObject({ estadoCuenta: 'ACTIVA', fechaBaja: null, version: 3 });
    const row = await getUserRow(target.id);
    expect(row).toMatchObject({ failed_login_attempts: 0, locked_until: null });
    expect((await auditFor('USER_REACTIVATED', target.id)).map((a) => a.motivo)).toEqual(['Fin de excedencia']);

    expect((await api('/auth/login', { method: 'POST', body: { email: target.email, password: target.password } })).status).toBe(200);
    const again = await api(`/users/${target.id}/reactivate`, { method: 'POST', cookie: adminCookie, body: { motivo: 'Ya estaba activa', version: 3 } });
    expect(again.status).toBe(422);
  });

  it('un cambio de rol surte efecto inmediato en la siguiente petición (permisos evaluados por petición)', async () => {
    const target = await createUserDirect('ADMINISTRADOR');
    const targetCookie = await loginOk(target.email, target.password);
    expect((await api('/users', { cookie: targetCookie })).status).toBe(200);
    await api(`/users/${target.id}`, { method: 'PATCH', cookie: superCookie, body: { rol: 'LECTOR', version: 1 } });
    expect((await api('/users', { cookie: targetCookie })).status).toBe(403);
  });

  it('no existe borrado físico: DELETE /users/:id → 404 y el usuario sigue en D1', async () => {
    const target = await createUserDirect('LECTOR');
    const response = await api(`/users/${target.id}`, { method: 'DELETE', cookie: superCookie });
    expect(response.status).toBe(404);
    expect(await getUserRow(target.id)).not.toBeNull();
  });
});

describe('Paginación en servidor (NFR-46)', () => {
  it('page=1&pageSize=2 y page=2&pageSize=2 con totalItems y totalPages exactos', async () => {
    const tag = `paginacion${Date.now().toString(36)}`;
    for (const nombre of [`${tag} Ana`, `${tag} Bruno`, `${tag} Carla`]) {
      await createUserDirect('LECTOR', { nombre });
    }

    const page1 = UsersListResponseSchema.parse(await (await api(`/users?search=${tag}&page=1&pageSize=2`, { cookie: adminCookie })).json());
    expect(page1.pagination).toEqual({ page: 1, pageSize: 2, totalItems: 3, totalPages: 2 });
    expect(page1.items.map((u) => u.nombre)).toEqual([`${tag} Ana`, `${tag} Bruno`]);

    const page2 = UsersListResponseSchema.parse(await (await api(`/users?search=${tag}&page=2&pageSize=2`, { cookie: adminCookie })).json());
    expect(page2.pagination).toEqual({ page: 2, pageSize: 2, totalItems: 3, totalPages: 2 });
    expect(page2.items.map((u) => u.nombre)).toEqual([`${tag} Carla`]);

    const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM usuarios').first<{ n: number }>();
    const all = UsersListResponseSchema.parse(await (await api('/users?page=1&pageSize=2', { cookie: adminCookie })).json());
    expect(all.pagination).toEqual({ page: 1, pageSize: 2, totalItems: total?.n, totalPages: Math.ceil((total?.n ?? 0) / 2) });
  });

  it('filtros por rol y estado, búsqueda literal de comodines y validación de paginación', async () => {
    const lectores = UsersListResponseSchema.parse(await (await api('/users?rol=LECTOR&pageSize=100', { cookie: adminCookie })).json());
    expect(lectores.items.every((u) => u.rol === 'LECTOR')).toBe(true);
    const target = await createUserDirect('LECTOR');
    await api(`/users/${target.id}/deactivate`, { method: 'POST', cookie: adminCookie, body: { motivo: 'Para filtrar estado', version: 1 } });
    const desactivados = UsersListResponseSchema.parse(
      await (await api('/users?estadoCuenta=DESACTIVADA&pageSize=100', { cookie: adminCookie })).json(),
    );
    expect(desactivados.items.some((u) => u.id === target.id)).toBe(true);
    expect(desactivados.items.every((u) => u.estadoCuenta === 'DESACTIVADA')).toBe(true);

    const wildcard = UsersListResponseSchema.parse(await (await api('/users?search=%25', { cookie: adminCookie })).json());
    expect(wildcard.pagination.totalItems).toBe(0);

    expect((await api('/users?pageSize=101', { cookie: adminCookie })).status).toBe(400);
    expect((await api('/users?page=0', { cookie: adminCookie })).status).toBe(400);
    expect((await api('/users?rol=JEFE', { cookie: adminCookie })).status).toBe(400);
  });
});
