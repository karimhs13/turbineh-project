import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientResponseSchema, ClientsListResponseSchema } from '../../src/shared/schemas/clients';
import {
  DelegationCandidatesResponseSchema,
  DelegationResponseSchema,
  DelegationsListResponseSchema,
} from '../../src/shared/schemas/delegations';
import { api, auditByRequest, auditFor, ensureSeed, loginOk } from './auth-helpers';
import {
  addDays,
  clientBody,
  createClient,
  expectError,
  expectForbiddenAudited,
  insertDelegationDirect,
  newLector,
  todayBd,
} from './client-helpers';

let adminCookie = '';

beforeAll(async () => {
  await ensureSeed();
});

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await ensureSeed();
  adminCookie = await loginOk('admin@turbineh.com');
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function listIds(cookie: string, query = 'pageSize=100'): Promise<string[]> {
  const response = await api(`/clients?${query}`, { cookie });
  expect(response.status).toBe(200);
  return ClientsListResponseSchema.parse(await response.json()).items.map((i) => i.id);
}

async function delegate(cookie: string, body: Record<string, unknown>) {
  return api('/delegations', { method: 'POST', cookie, body: { motivo: 'Cobertura de vacaciones', ...body } });
}

describe('Aislamiento de cartera (NFR-04, NFR-45)', () => {
  it('LECTOR A solo lista su cartera, recibe 403 auditado sobre clientes de B y no puede asignar clientes a B', async () => {
    const a = await newLector('Lectora A');
    const b = await newLector('Lector B');
    const a1 = await createClient(a.cookie);
    const a2 = await createClient(a.cookie);
    const b1 = await createClient(b.cookie);

    const page = ClientsListResponseSchema.parse(await (await api('/clients?pageSize=1', { cookie: a.cookie })).json());
    expect(page.pagination).toEqual({ page: 1, pageSize: 1, totalItems: 2, totalPages: 2 });
    expect((await listIds(a.cookie)).sort()).toEqual([a1.id, a2.id].sort());

    const attempts: Response[] = [
      await api(`/clients/${b1.id}`, { cookie: a.cookie }),
      await api(`/clients/${b1.id}`, { method: 'PATCH', cookie: a.cookie, body: { version: 1, comercial: { sector: 'Intrusión' } } }),
      await api(`/clients/${b1.id}/contacts`, {
        method: 'POST',
        cookie: a.cookie,
        body: { mode: 'new', nombre: 'Intruso', email: 'intruso@cliente.example', rol: 'OTRO', idioma: 'es', consentimientoWhatsApp: false },
      }),
      await api(`/clients/${b1.id}/favorite`, { method: 'PUT', cookie: a.cookie, body: { favorito: true } }),
    ];
    for (const response of attempts) {
      const extra = await expectForbiddenAudited(response, a.id);
      expect(extra).toMatchObject({ clienteId: b1.id });
    }
    expect((await api(`/clients/${crypto.randomUUID()}`, { cookie: a.cookie })).status).toBe(404);

    const assignToB = await api('/clients', { method: 'POST', cookie: a.cookie, body: clientBody({ asignadoAUsuarioId: b.id }) });
    expect(await expectForbiddenAudited(assignToB, a.id)).toMatchObject({ permisoRequerido: 'clients.assign' });
  });

  it('ADMINISTRADOR reasigna el cliente de B a A → 200 + CLIENT_ASSIGNED y A obtiene acceso', async () => {
    const a = await newLector('Lectora A2');
    const b = await newLector('Lector B2');
    const b1 = await createClient(b.cookie);
    expect((await api(`/clients/${b1.id}`, { cookie: a.cookie })).status).toBe(403);

    const lectorAssign = await api(`/clients/${b1.id}/assignment`, { method: 'PUT', cookie: a.cookie, body: { usuarioId: a.id, motivo: 'Me lo quedo', version: 1 } });
    expect(await expectForbiddenAudited(lectorAssign, a.id)).toMatchObject({ permisoRequerido: 'clients.assign' });

    const response = await api(`/clients/${b1.id}/assignment`, {
      method: 'PUT',
      cookie: adminCookie,
      body: { usuarioId: a.id, motivo: 'Redistribución de cartera', version: 1 },
    });
    expect(response.status).toBe(200);
    const { client } = ClientResponseSchema.parse(await response.json());
    expect(client).toMatchObject({ version: 2, asignacion: { usuario: { id: a.id } } });
    const audit = await auditByRequest(response.headers.get('X-Request-Id'));
    expect(audit.map((x) => x.accion)).toEqual(['CLIENT_ASSIGNED']);
    expect(JSON.parse(audit[0]?.valor_anterior ?? '{}')).toEqual({ usuarioId: b.id });
    expect(JSON.parse(audit[0]?.valor_nuevo ?? '{}')).toEqual({ usuarioId: a.id });
    expect(audit[0]?.motivo).toBe('Redistribución de cartera');

    const accessed = await api(`/clients/${b1.id}`, { cookie: a.cookie });
    expect(accessed.status).toBe(200);
    expect(ClientResponseSchema.parse(await accessed.json()).client.accesoVia).toBe('CARTERA');
    expect((await api(`/clients/${b1.id}`, { cookie: b.cookie })).status).toBe(403);

    // Versión antigua → 409; desasignar (usuarioId null) deja el cliente sin responsable.
    const stale = await api(`/clients/${b1.id}/assignment`, { method: 'PUT', cookie: adminCookie, body: { usuarioId: null, motivo: 'Versión vieja', version: 1 } });
    expect((await expectError(stale, 409)).details).toMatchObject({ conflictType: 'VERSION_MISMATCH', currentVersion: 2 });
    const unassign = await api(`/clients/${b1.id}/assignment`, { method: 'PUT', cookie: adminCookie, body: { usuarioId: null, motivo: 'Cliente sin responsable', version: 2 } });
    expect(ClientResponseSchema.parse(await unassign.json()).client.asignacion).toBeNull();
    expect((await api(`/clients/${b1.id}`, { cookie: a.cookie })).status).toBe(403);
  });
});

describe('Ciclo completo de delegación temporal (FR-73, RB-29)', () => {
  it('delegación vigente, no transitividad, solapamiento, revocación anticipada y reglas de propiedad', async () => {
    const a = await newLector('Lectora A3');
    const b = await newLector('Lector B3');
    const c = await newLector('Lector C3');
    const aOwn = await createClient(a.cookie);
    const bClient = await createClient(b.cookie);
    const today = todayBd();

    // B delega toda su cartera en A durante [hoy, hoy+5].
    const created = await delegate(b.cookie, { cedenteUsuarioId: b.id, receptorUsuarioId: a.id, fechaInicio: today, fechaFin: addDays(today, 5) });
    expect(created.status).toBe(201);
    const { delegation } = DelegationResponseSchema.parse(await created.json());
    expect(delegation).toMatchObject({ estadoEfectivo: 'VIGENTE', activa: true, cliente: null, cedente: { id: b.id }, receptor: { id: a.id } });
    expect((await auditByRequest(created.headers.get('X-Request-Id'))).map((x) => x.accion)).toEqual(['DELEGATION_CREATED']);

    // A ve y edita el cliente delegado (accesoVia DELEGACION).
    const listed = ClientsListResponseSchema.parse(await (await api('/clients?pageSize=100', { cookie: a.cookie })).json());
    expect(listed.items.find((i) => i.id === bClient.id)?.accesoVia).toBe('DELEGACION');
    expect(listed.items.find((i) => i.id === aOwn.id)?.accesoVia).toBe('CARTERA');
    const detail = await api(`/clients/${bClient.id}`, { cookie: a.cookie });
    expect(ClientResponseSchema.parse(await detail.json()).client.accesoVia).toBe('DELEGACION');
    const edited = await api(`/clients/${bClient.id}`, { method: 'PATCH', cookie: a.cookie, body: { version: 1, comercial: { sector: 'Cubierto por A' } } });
    expect(edited.status).toBe(200);

    // No transitividad: A delega su cartera en C → C accede a clientes de A pero NO al de B.
    const chained = await delegate(a.cookie, { cedenteUsuarioId: a.id, receptorUsuarioId: c.id, fechaInicio: today, fechaFin: addDays(today, 5) });
    expect(chained.status).toBe(201);
    expect((await api(`/clients/${aOwn.id}`, { cookie: c.cookie })).status).toBe(200);
    await expectForbiddenAudited(await api(`/clients/${bClient.id}`, { cookie: c.cookie }), c.id);
    expect(await listIds(c.cookie)).toEqual([aOwn.id]);

    // Solapamiento del mismo (cedente, receptor, ámbito) → 409, también cliente concreto vs cartera completa.
    const overlap = await delegate(b.cookie, { cedenteUsuarioId: b.id, receptorUsuarioId: a.id, fechaInicio: addDays(today, 3), fechaFin: addDays(today, 9) });
    expect((await expectError(overlap, 409)).details).toMatchObject({ conflictType: 'DELEGATION_OVERLAP', delegationId: delegation.id });
    const overlapClient = await delegate(b.cookie, {
      cedenteUsuarioId: b.id,
      receptorUsuarioId: a.id,
      clienteId: bClient.id,
      fechaInicio: addDays(today, 1),
      fechaFin: addDays(today, 2),
    });
    await expectError(overlapClient, 409);

    // Reglas de propiedad: A no delega en nombre de B ni revoca como receptor.
    const onBehalf = await delegate(a.cookie, { cedenteUsuarioId: b.id, receptorUsuarioId: c.id, fechaInicio: today, fechaFin: addDays(today, 2) });
    expect(await expectForbiddenAudited(onBehalf, a.id)).toMatchObject({ permisoRequerido: 'delegations.manage_all' });
    const revokeAsReceptor = await api(`/delegations/${delegation.id}/revoke`, { method: 'POST', cookie: a.cookie, body: { motivo: 'No la quiero' } });
    await expectForbiddenAudited(revokeAsReceptor, a.id);

    // Revocación anticipada por el cedente → A pierde el acceso al instante.
    const revoked = await api(`/delegations/${delegation.id}/revoke`, { method: 'POST', cookie: b.cookie, body: { motivo: 'Regreso anticipado' } });
    expect(revoked.status).toBe(200);
    expect(DelegationResponseSchema.parse(await revoked.json()).delegation).toMatchObject({
      estadoEfectivo: 'REVOCADA',
      activa: false,
      finalizadaPorUsuarioId: b.id,
      motivoFinalizacion: 'Regreso anticipado',
    });
    expect((await auditByRequest(revoked.headers.get('X-Request-Id'))).map((x) => x.accion)).toEqual(['DELEGATION_REVOKED']);
    await expectForbiddenAudited(await api(`/clients/${bClient.id}`, { cookie: a.cookie }), a.id);
    const again = await api(`/delegations/${delegation.id}/revoke`, { method: 'POST', cookie: b.cookie, body: { motivo: 'Otra vez' } });
    expect((await expectError(again, 422)).details).toMatchObject({ rule: 'DELEGATION_STATE' });

    // Listado: A ve las delegaciones en las que participa (cedente o receptor), filtrables por estado efectivo.
    const mine = DelegationsListResponseSchema.parse(await (await api('/delegations?pageSize=100', { cookie: a.cookie })).json());
    expect(mine.items.map((d) => d.id).sort()).toEqual([delegation.id, DelegationResponseSchema.parse(await chained.json()).delegation.id].sort());
    const revokedOnly = DelegationsListResponseSchema.parse(await (await api('/delegations?estadoEfectivo=REVOCADA', { cookie: a.cookie })).json());
    expect(revokedOnly.items.map((d) => d.id)).toEqual([delegation.id]);
    const cList = DelegationsListResponseSchema.parse(await (await api('/delegations?pageSize=100', { cookie: c.cookie })).json());
    expect(cList.items.every((d) => d.cedente.id === c.id || d.receptor.id === c.id)).toBe(true);
  });

  it('delegación de un cliente concreto: solo ese cliente y solo si pertenece a la cartera del cedente', async () => {
    const a = await newLector('Lectora A4');
    const b = await newLector('Lector B4');
    const b1 = await createClient(b.cookie);
    const b2 = await createClient(b.cookie);
    const aOwn = await createClient(a.cookie);
    const today = todayBd();

    const foreign = await delegate(b.cookie, { cedenteUsuarioId: b.id, receptorUsuarioId: a.id, clienteId: aOwn.id, fechaInicio: today, fechaFin: today });
    expect((await expectError(foreign, 422)).details).toMatchObject({ rule: 'DELEGATION_CLIENT_SCOPE' });

    const ok = await delegate(b.cookie, { cedenteUsuarioId: b.id, receptorUsuarioId: a.id, clienteId: b1.id, fechaInicio: today, fechaFin: today });
    expect(ok.status).toBe(201);
    expect(DelegationResponseSchema.parse(await ok.json()).delegation.cliente).toEqual({ id: b1.id, nombre: b1.comercial.nombre });
    expect((await api(`/clients/${b1.id}`, { cookie: a.cookie })).status).toBe(200);
    expect((await api(`/clients/${b2.id}`, { cookie: a.cookie })).status).toBe(403);
  });

  it('reversión automática: con fecha_fin = ayer (activa = 1) el acceso se deniega al instante y GET /delegations sincroniza DELEGATION_EXPIRED', async () => {
    const a = await newLector('Lectora A5');
    const b = await newLector('Lector B5');
    const b1 = await createClient(b.cookie);
    const today = todayBd();
    const vigente = await insertDelegationDirect({ cedente: b.id, receptor: a.id, fechaInicio: addDays(today, -3), fechaFin: today });
    expect((await api(`/clients/${b1.id}`, { cookie: a.cookie })).status).toBe(200);

    // Se ajusta el fin a ayer sin tocar `activa` (simula el paso de la medianoche UTC).
    await env.DB.prepare('UPDATE delegaciones_temporales SET fecha_fin = ? WHERE id = ?').bind(addDays(today, -1), vigente).run();
    await expectForbiddenAudited(await api(`/clients/${b1.id}`, { cookie: a.cookie }), a.id);
    expect(await listIds(a.cookie)).toEqual([]);
    const before = await env.DB.prepare('SELECT activa FROM delegaciones_temporales WHERE id = ?').bind(vigente).first<{ activa: number }>();
    expect(before?.activa).toBe(1);

    const listed = await api('/delegations?pageSize=100', { cookie: a.cookie });
    expect(listed.status).toBe(200);
    const body = DelegationsListResponseSchema.parse(await listed.json());
    expect(body.items.find((d) => d.id === vigente)).toMatchObject({
      activa: false,
      estadoEfectivo: 'EXPIRADA',
      motivoFinalizacion: 'Expiración automática por fin de periodo',
      finalizadaPorUsuarioId: null,
    });
    const row = await env.DB.prepare('SELECT activa, finalizada_en FROM delegaciones_temporales WHERE id = ?')
      .bind(vigente)
      .first<{ activa: number; finalizada_en: string }>();
    expect(row?.activa).toBe(0);
    expect(row?.finalizada_en).toMatch(/Z$/);
    const expired = await auditFor('DELEGATION_EXPIRED', vigente);
    expect(expired).toHaveLength(1);
    expect(expired[0]).toMatchObject({ actor_usuario_id: null, entidad_afectada: 'DelegacionTemporal', motivo: 'Expiración automática por fin de periodo' });

    // Idempotente: una segunda sincronización no vuelve a auditar.
    await api('/delegations', { cookie: adminCookie });
    expect(await auditFor('DELEGATION_EXPIRED', vigente)).toHaveLength(1);
  });

  it('validaciones de alta: auto-delegación (400), periodo ya finalizado y > 365 días (422), receptor inexistente (404)', async () => {
    const a = await newLector('Lectora A6');
    const b = await newLector('Lector B6');
    const today = todayBd();
    await expectError(await delegate(a.cookie, { cedenteUsuarioId: a.id, receptorUsuarioId: a.id, fechaInicio: today, fechaFin: today }), 400);
    await expectError(await delegate(a.cookie, { cedenteUsuarioId: a.id, receptorUsuarioId: b.id, fechaInicio: today, fechaFin: addDays(today, -1) }), 400);
    const past = await delegate(a.cookie, { cedenteUsuarioId: a.id, receptorUsuarioId: b.id, fechaInicio: addDays(today, -10), fechaFin: addDays(today, -1) });
    expect((await expectError(past, 422)).details).toMatchObject({ rule: 'DELEGATION_EXPIRED' });
    const tooLong = await delegate(a.cookie, { cedenteUsuarioId: a.id, receptorUsuarioId: b.id, fechaInicio: today, fechaFin: addDays(today, 365) });
    expect((await expectError(tooLong, 422)).details).toMatchObject({ rule: 'DELEGATION_MAX_DURATION' });
    await expectError(await delegate(a.cookie, { cedenteUsuarioId: a.id, receptorUsuarioId: crypto.randomUUID(), fechaInicio: today, fechaFin: today }), 404);
    await expectError(await delegate(a.cookie, { cedenteUsuarioId: a.id, receptorUsuarioId: b.id, fechaInicio: '2026-02-30', fechaFin: today }), 400);
  });

  it('ADMIN crea delegaciones de terceros; candidatos expone solo datos mínimos de usuarios activos', async () => {
    const a = await newLector('Lectora A7');
    const b = await newLector('Lector B7');
    const today = todayBd();
    const created = await delegate(adminCookie, { cedenteUsuarioId: b.id, receptorUsuarioId: a.id, fechaInicio: addDays(today, 2), fechaFin: addDays(today, 4) });
    expect(created.status).toBe(201);
    expect(DelegationResponseSchema.parse(await created.json()).delegation.estadoEfectivo).toBe('PROGRAMADA');

    const candidates = await api('/delegations/candidates', { cookie: a.cookie });
    expect(candidates.status).toBe(200);
    const body = DelegationCandidatesResponseSchema.parse(await candidates.json());
    expect(body.items.some((u) => u.id === b.id)).toBe(true);
    for (const item of body.items) expect(Object.keys(item).sort()).toEqual(['email', 'id', 'nombre', 'rol']);
    expect(JSON.stringify(body)).not.toMatch(/password|pbkdf2/);

    const all = DelegationsListResponseSchema.parse(await (await api('/delegations?estadoEfectivo=PROGRAMADA&pageSize=100', { cookie: adminCookie })).json());
    expect(all.items.every((d) => d.estadoEfectivo === 'PROGRAMADA')).toBe(true);
    expect(all.items.some((d) => d.cedente.id === b.id)).toBe(true);
  });
});
