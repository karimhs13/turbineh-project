import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ClientResponseSchema,
  ClientsListResponseSchema,
  DuplicatesResponseSchema,
  MergeResponseSchema,
} from '../../src/shared/schemas/clients';
import { api, auditByRequest, auditFor, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import {
  CLIENT_SEED,
  clientBody,
  clientRow,
  countRows,
  createClient,
  expectError,
  expectForbiddenAudited,
  fiscalRow,
  getClient,
  linkNewContact,
  newLector,
  TAG_SEED,
  uniqueSuffix,
} from './client-helpers';

let adminCookie = '';
let lectorCookie = '';

beforeAll(async () => {
  await ensureSeed();
});

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await ensureSeed();
  [adminCookie, lectorCookie] = await Promise.all([loginOk('admin@turbineh.com'), loginOk('lector@turbineh.com')]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Alta diferenciada de cliente (FR-02, FR-46, NFR-35)', () => {
  it('cliente internacional CH/CHF sin código postal creado por un LECTOR → 201, PENDIENTE_VALIDACION, autoasignado y auditado', async () => {
    const lector = await newLector('Lectora Alta');
    const body = clientBody({ paisComercial: 'CH', pais: 'CH', divisa: 'CHF', idFiscal: `CHE-${uniqueSuffix()}`, codigoPostal: null, ciudad: 'Basilea' });
    const response = await api('/clients', { method: 'POST', cookie: lector.cookie, body });
    expect(response.status).toBe(201);
    const { client } = ClientResponseSchema.parse(await response.json());

    expect(client.estado).toBe('PENDIENTE_VALIDACION');
    expect(client.version).toBe(1);
    expect(client.asignacion?.usuario.id).toBe(lector.id);
    expect(client.accesoVia).toBe('CARTERA');
    expect(client.comercial).toMatchObject({ nombre: body.comercial.nombre, paisComercial: 'CH', ciudad: 'Basilea' });
    expect(client.fiscal).toMatchObject({ pais: 'CH', divisa: 'CHF', codigoPostal: null });
    expect(client.fiscal?.idFiscalNormalizado).toBe(body.fiscal.idFiscal.replace('-', ''));
    expect(client.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(client.billingReadiness.puedeActivarse).toBe(false);

    const audit = await auditByRequest(response.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['CLIENT_CREATED']);
    expect(audit[0]).toMatchObject({ actor_usuario_id: lector.id, entidad_afectada: 'Cliente', entidad_id: client.id });
    expect(JSON.parse(audit[0]?.valor_nuevo ?? '{}')).toMatchObject({ asignadoAUsuarioId: lector.id, estado: 'PENDIENTE_VALIDACION' });
  });

  it('valida los datos con mensajes de negocio en español (400) y separa errores comerciales y fiscales', async () => {
    const body = clientBody();
    const response = await api('/clients', {
      method: 'POST',
      cookie: adminCookie,
      body: { ...body, fiscal: { ...body.fiscal, pais: 'España', divisa: 'euro' } },
    });
    const error = await expectError(response, 400);
    const issues = (error.details?.['issues'] ?? []) as Array<{ path: string; message: string }>;
    expect(issues.map((i) => i.path)).toEqual(expect.arrayContaining(['fiscal.pais', 'fiscal.divisa']));
    expect(issues.find((i) => i.path === 'fiscal.pais')?.message).toMatch(/código de país ISO de 2 letras/);
  });

  it('identificador fiscal que no normaliza a 3 caracteres → 400 sin crear filas', async () => {
    const before = await countRows('SELECT COUNT(*) AS n FROM clientes');
    const response = await api('/clients', { method: 'POST', cookie: adminCookie, body: clientBody({ idFiscal: '---' }) });
    await expectError(response, 400);
    expect(await countRows('SELECT COUNT(*) AS n FROM clientes')).toBe(before);
  });
});

describe('Duplicados por idFiscal normalizado (FR-56, RB-19, Q-03)', () => {
  it('GET /clients/duplicates detecta "b 29.000.101" frente a "B-29000101" con solo metadatos seguros', async () => {
    const response = await api('/clients/duplicates?idFiscal=b%2029.000.101', { cookie: lectorCookie });
    expect(response.status).toBe(200);
    const body = DuplicatesResponseSchema.parse(await response.json());
    expect(body.duplicateDetected).toBe(true);
    const norte = body.matches.find((m) => m.id === CLIENT_SEED.NORTE_SOLAR);
    expect(norte).toEqual({
      id: CLIENT_SEED.NORTE_SOLAR,
      nombre: 'Norte Solar Energía S.L.',
      razonSocial: 'Norte Solar Energía S.L.',
      idFiscal: 'B-29000101',
      pais: 'ES',
      estado: expect.any(String),
      enTuCartera: true,
    });
    for (const match of body.matches) {
      expect(Object.keys(match).sort()).toEqual(['enTuCartera', 'estado', 'id', 'idFiscal', 'nombre', 'pais', 'razonSocial']);
    }
  });

  it('enTuCartera es false para un LECTOR cuando la coincidencia es de otra cartera', async () => {
    const response = await api('/clients/duplicates?idFiscal=CHE100200300', { cookie: lectorCookie });
    const body = DuplicatesResponseSchema.parse(await response.json());
    expect(body.matches.find((m) => m.id === CLIENT_SEED.HELVETIA)?.enTuCartera).toBe(false);
  });

  it('POST sin confirmación → 409 DUPLICATE_FISCAL_ID sin crear fila; con confirmación y motivo → 201 + CLIENT_DUPLICATE_CONFIRMED', async () => {
    const before = await countRows('SELECT COUNT(*) AS n FROM datos_fiscales WHERE id_fiscal_normalizado = ?', 'B29000101');
    const rejected = await api('/clients', { method: 'POST', cookie: adminCookie, body: clientBody({ idFiscal: 'b 29.000.101' }) });
    const error = await expectError(rejected, 409);
    expect(error.message).toBe('Ya existe al menos un cliente con el mismo identificador fiscal. Revise las coincidencias antes de continuar.');
    expect(error.details).toMatchObject({ conflictType: 'DUPLICATE_FISCAL_ID', duplicateDetected: true });
    expect((error.details?.['matches'] as Array<{ id: string }>).map((m) => m.id)).toContain(CLIENT_SEED.NORTE_SOLAR);
    expect(await countRows('SELECT COUNT(*) AS n FROM datos_fiscales WHERE id_fiscal_normalizado = ?', 'B29000101')).toBe(before);

    const sinMotivo = await api('/clients', {
      method: 'POST',
      cookie: adminCookie,
      body: clientBody({ idFiscal: 'b 29.000.101', confirmarDuplicado: true }),
    });
    await expectError(sinMotivo, 400);

    const confirmed = await api('/clients', {
      method: 'POST',
      cookie: adminCookie,
      body: clientBody({ idFiscal: 'b 29.000.101', confirmarDuplicado: true, motivoDuplicado: 'Filial independiente con contabilidad propia' }),
    });
    expect(confirmed.status).toBe(201);
    const { client } = ClientResponseSchema.parse(await confirmed.json());
    expect(client.fiscal?.idFiscalNormalizado).toBe('B29000101');
    const audit = await auditByRequest(confirmed.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['CLIENT_CREATED', 'CLIENT_DUPLICATE_CONFIRMED']);
    expect(audit[1]?.motivo).toBe('Filial independiente con contabilidad propia');
    // Nunca se fusiona automáticamente: la ficha original sigue intacta.
    expect((await clientRow(CLIENT_SEED.NORTE_SOLAR))?.estado).not.toBe('INACTIVO');
  });

  it('la edición del idFiscal hacia un duplicado también exige confirmación explícita', async () => {
    const created = await createClient(adminCookie);
    const response = await api(`/clients/${created.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { version: 1, fiscal: { idFiscal: 'A 28.000.202' } },
    });
    const error = await expectError(response, 409);
    expect(error.details).toMatchObject({ conflictType: 'DUPLICATE_FISCAL_ID' });
    expect((await clientRow(created.id))?.version).toBe(1);
  });
});

describe('Concurrencia optimista (FR-74)', () => {
  it('dos lecturas en version 1: el primer PATCH → 200 (v2); el segundo → 409 sin mutación parcial en clientes ni datos_fiscales', async () => {
    const created = await createClient(adminCookie);
    const [a, b] = await Promise.all([getClient(adminCookie, created.id), getClient(adminCookie, created.id)]);
    expect(a.version).toBe(1);
    expect(b.version).toBe(1);

    const first = await api(`/clients/${created.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { version: 1, comercial: { sector: 'Aeronáutica' }, fiscal: { razonSocial: 'Razón Social Primera S.L.' } },
    });
    expect(first.status).toBe(200);
    expect(ClientResponseSchema.parse(await first.json()).client.version).toBe(2);
    const rowAfterFirst = await clientRow(created.id);
    const fiscalAfterFirst = await fiscalRow(created.id);

    const second = await api(`/clients/${created.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { version: 1, comercial: { nombre: 'Nombre Pisado' }, fiscal: { razonSocial: 'Razón Social Pisada S.L.' } },
    });
    const error = await expectError(second, 409);
    expect(error.message).toBe('La ficha fue modificada por otro usuario. Recargue los datos antes de guardar.');
    expect(error.details).toEqual({ conflictType: 'VERSION_MISMATCH', currentVersion: 2 });

    expect(await clientRow(created.id)).toEqual(rowAfterFirst);
    expect(await fiscalRow(created.id)).toEqual(fiscalAfterFirst);
    expect(fiscalAfterFirst?.razon_social).toBe('Razón Social Primera S.L.');
    expect(rowAfterFirst?.nombre).toBe(created.comercial.nombre);
  });

  it('PATCH sin campos → 400; PATCH de cliente inexistente → 404', async () => {
    const created = await createClient(adminCookie);
    await expectError(await api(`/clients/${created.id}`, { method: 'PATCH', cookie: adminCookie, body: { version: 1 } }), 400);
    await expectError(
      await api(`/clients/${crypto.randomUUID()}`, { method: 'PATCH', cookie: adminCookie, body: { version: 1, comercial: { sector: 'Otro sector' } } }),
      404,
    );
  });
});

describe('Transiciones de estado (FR-31, FR-32, RB-04)', () => {
  it('activar sin contacto de facturación → 422; tras vincularlo → 200 ACTIVO + CLIENT_STATE_CHANGED', async () => {
    const lector = await newLector('Lector Estados');
    const created = await createClient(lector.cookie);
    const blocked = await api(`/clients/${created.id}/state`, { method: 'POST', cookie: lector.cookie, body: { estado: 'ACTIVO', version: 1 } });
    const error = await expectError(blocked, 422);
    expect(error.details).toMatchObject({ rule: 'RB-04', tieneContactoFacturacionActivo: false });

    await linkNewContact(lector.cookie, created.id, { rol: 'FACTURACION' });
    const ok = await api(`/clients/${created.id}/state`, { method: 'POST', cookie: lector.cookie, body: { estado: 'ACTIVO', version: 1 } });
    expect(ok.status).toBe(200);
    const { client } = ClientResponseSchema.parse(await ok.json());
    expect(client.estado).toBe('ACTIVO');
    expect(client.version).toBe(2);
    expect(client.billingReadiness.puedeFacturarRecurrente).toBe(true);
    const audit = await auditByRequest(ok.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['CLIENT_STATE_CHANGED']);
    expect(JSON.parse(audit[0]?.valor_anterior ?? '{}')).toMatchObject({ estado: 'PENDIENTE_VALIDACION' });
    expect(JSON.parse(audit[0]?.valor_nuevo ?? '{}')).toMatchObject({ estado: 'ACTIVO' });

    // LECTOR: bloquear o inactivar → 403 + AUTHZ_DENIED (sin cambios).
    for (const estado of ['BLOQUEADO', 'INACTIVO']) {
      const denied = await api(`/clients/${created.id}/state`, {
        method: 'POST',
        cookie: lector.cookie,
        body: { estado, motivo: 'Impago reiterado', version: 2 },
      });
      const extra = await expectForbiddenAudited(denied, lector.id);
      expect(extra).toMatchObject({ permisoRequerido: 'clients.update_all', operacion: 'clients.state' });
    }
    expect((await clientRow(created.id))?.estado).toBe('ACTIVO');

    // LECTOR: ACTIVO → BAJA_SOLICITADA sí (con motivo).
    const baja = await api(`/clients/${created.id}/state`, { method: 'POST', cookie: lector.cookie, body: { estado: 'BAJA_SOLICITADA', version: 2 } });
    expect((await expectError(baja, 422)).details).toMatchObject({ rule: 'MOTIVO_REQUIRED' });
  });

  it('ADMINISTRADOR bloquea y reactiva con motivo → 200 + auditoría; auto-transición → 422', async () => {
    const created = await createClient(adminCookie);
    await linkNewContact(adminCookie, created.id);
    await api(`/clients/${created.id}/state`, { method: 'POST', cookie: adminCookie, body: { estado: 'ACTIVO', version: 1 } });

    const same = await api(`/clients/${created.id}/state`, { method: 'POST', cookie: adminCookie, body: { estado: 'ACTIVO', version: 2 } });
    expect((await expectError(same, 422)).details).toMatchObject({ rule: 'CLIENT_STATE_TRANSITION' });

    const block = await api(`/clients/${created.id}/state`, {
      method: 'POST',
      cookie: adminCookie,
      body: { estado: 'BLOQUEADO', motivo: 'Revisión de riesgo de crédito', version: 2 },
    });
    expect(block.status).toBe(200);
    expect(ClientResponseSchema.parse(await block.json()).client).toMatchObject({ estado: 'BLOQUEADO', motivoEstado: 'Revisión de riesgo de crédito', version: 3 });

    const reactivate = await api(`/clients/${created.id}/state`, {
      method: 'POST',
      cookie: adminCookie,
      body: { estado: 'ACTIVO', motivo: 'Riesgo de crédito resuelto', version: 3 },
    });
    expect(reactivate.status).toBe(200);
    expect(ClientResponseSchema.parse(await reactivate.json()).client.estado).toBe('ACTIVO');
    const changes = (await auditFor('CLIENT_STATE_CHANGED', created.id)).map((a) => [JSON.parse(a.valor_nuevo ?? '{}').estado, a.motivo]);
    expect(changes).toEqual([
      ['ACTIVO', null],
      ['BLOQUEADO', 'Revisión de riesgo de crédito'],
      ['ACTIVO', 'Riesgo de crédito resuelto'],
    ]);

    const stale = await api(`/clients/${created.id}/state`, { method: 'POST', cookie: adminCookie, body: { estado: 'BLOQUEADO', motivo: 'Versión antigua', version: 3 } });
    expect((await expectError(stale, 409)).details).toMatchObject({ conflictType: 'VERSION_MISMATCH', currentVersion: 4 });
  });
});

describe('Filtros y paginación del directorio (FR-04, NFR-46)', () => {
  it('búsqueda, país, ciudad, sector, estado, etiqueta, favoritos (aislados por usuario) y recientes', async () => {
    const lector = await newLector('Lector Filtros');
    const otro = await newLector('Lector Otro');
    const marker = `Filtro${uniqueSuffix()}`;
    const a = await createClient(lector.cookie, { nombre: `${marker} Alfa`, ciudad: 'Bilbao', sector: 'Naval', etiquetaIds: [TAG_SEED.VIP] });
    const b = await createClient(lector.cookie, { nombre: `${marker} Beta`, ciudad: 'Lisboa', paisComercial: 'PT', pais: 'PT', sector: 'Ferroviario' });
    const c = await createClient(lector.cookie, { nombre: `${marker} Gamma`, ciudad: 'Bilbao', sector: 'Naval' });

    const list = async (query: string, cookie = lector.cookie) => {
      const response = await api(`/clients?${query}`, { cookie });
      expect(response.status).toBe(200);
      return ClientsListResponseSchema.parse(await response.json());
    };

    const all = await list(`search=${marker}`);
    expect(all.items.map((i) => i.nombre)).toEqual([`${marker} Alfa`, `${marker} Beta`, `${marker} Gamma`]);
    expect(all.items.every((i) => i.accesoVia === 'CARTERA' && i.responsable?.id === lector.id)).toBe(true);

    const page2 = await list(`search=${marker}&page=2&pageSize=2`);
    expect(page2.pagination).toEqual({ page: 2, pageSize: 2, totalItems: 3, totalPages: 2 });
    expect(page2.items.map((i) => i.id)).toEqual([c.id]);

    expect((await list(`search=${marker}&pais=PT`)).items.map((i) => i.id)).toEqual([b.id]);
    expect((await list(`search=${marker}&ciudad=bilbao`)).items.map((i) => i.id)).toEqual([a.id, c.id]);
    expect((await list(`search=${marker}&sector=Ferroviario`)).items.map((i) => i.id)).toEqual([b.id]);
    expect((await list(`search=${marker}&estado=PENDIENTE_VALIDACION`)).pagination.totalItems).toBe(3);
    expect((await list(`search=${marker}&estado=ACTIVO`)).pagination.totalItems).toBe(0);
    const tagged = await list(`search=${marker}&etiquetaId=${TAG_SEED.VIP}`);
    expect(tagged.items.map((i) => i.id)).toEqual([a.id]);
    expect(tagged.items[0]?.etiquetas.map((t) => t.nombre)).toEqual(['VIP']);
    expect((await list(`search=${b.fiscal?.idFiscal.toLowerCase() ?? ''}`)).items.map((i) => i.id)).toEqual([b.id]);

    // Favorito: personal, aislado por usuario y sin incrementar clientes.version.
    const fav = await api(`/clients/${b.id}/favorite`, { method: 'PUT', cookie: lector.cookie, body: { favorito: true } });
    expect(fav.status).toBe(200);
    expect(await fav.json()).toEqual({ clienteId: b.id, favorito: true });
    expect((await clientRow(b.id))?.version).toBe(1);
    expect((await list(`search=${marker}&favoritos=true`)).items.map((i) => i.id)).toEqual([b.id]);
    expect((await list(`favoritos=true`, otro.cookie)).items.some((i) => i.id === b.id)).toBe(false);
    await api(`/clients/${b.id}/favorite`, { method: 'PUT', cookie: lector.cookie, body: { favorito: false } });
    expect((await list(`search=${marker}&favoritos=true`)).pagination.totalItems).toBe(0);

    // Recientes: ordenados por ultimo_acceso_at DESC tras abrir la ficha (sin tocar la versión).
    await getClient(lector.cookie, c.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await getClient(lector.cookie, a.id);
    const recent = await list(`search=${marker}&recientes=true`);
    expect(recent.items.map((i) => i.id)).toEqual([a.id, c.id]);
    expect(recent.items[0]?.ultimoAccesoAt).not.toBeNull();
    expect((await clientRow(a.id))?.version).toBe(1);

    await expectError(await api('/clients?estado=ROTO', { cookie: lector.cookie }), 400);
    await expectError(await api('/clients?pageSize=101', { cookie: lector.cookie }), 400);
  });
});

describe('Fusión asistida (FR-56, RB-19, Q-03)', () => {
  it('LECTOR → 403 + AUTHZ_DENIED', async () => {
    const response = await api('/clients/merge', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        sourceClientId: CLIENT_SEED.ALBA,
        targetClientId: CLIENT_SEED.NORTE_SOLAR,
        sourceVersion: 1,
        targetVersion: 1,
        motivo: 'Intento de fusión no autorizada',
        confirmarFusion: true,
      },
    });
    const extra = await expectForbiddenAudited(response, SEED_IDS.LECTOR);
    expect(extra).toMatchObject({ permisoRequerido: 'clients.merge', operacion: 'clients.merge' });
  });

  it('sin confirmación explícita → 400', async () => {
    const response = await api('/clients/merge', {
      method: 'POST',
      cookie: adminCookie,
      body: { sourceClientId: CLIENT_SEED.ALBA, targetClientId: CLIENT_SEED.NORTE_SOLAR, sourceVersion: 1, targetVersion: 1, motivo: 'Duplicado detectado' },
    });
    const error = await expectError(response, 400);
    expect(JSON.stringify(error.details)).toContain('Debe confirmar explícitamente la fusión asistida.');
  });

  it('ADMINISTRADOR fusiona: transfiere contactos no duplicados y etiquetas, origen INACTIVO sin borrado, versiones +1 y CLIENT_MERGED', async () => {
    const source = await createClient(adminCookie, { etiquetaIds: [TAG_SEED.VIP, TAG_SEED.INTERNACIONAL] });
    const target = await createClient(adminCookie, { etiquetaIds: [TAG_SEED.VIP] });
    const shared = await linkNewContact(adminCookie, target.id, { rol: 'FACTURACION' });
    await api(`/clients/${source.id}/contacts`, {
      method: 'POST',
      cookie: adminCookie,
      body: { mode: 'existing', personaContactoId: shared.personaContactoId, rol: 'COMERCIAL', idioma: 'en', consentimientoWhatsApp: false },
    });
    const exclusive = await linkNewContact(adminCookie, source.id, { rol: 'TECNICO' });

    // Colisión de versión → 409 sin ninguna mutación parcial.
    const linksBefore = await countRows('SELECT COUNT(*) AS n FROM clientes_contactos WHERE cliente_id = ?', target.id);
    const stale = await api('/clients/merge', {
      method: 'POST',
      cookie: adminCookie,
      body: { sourceClientId: source.id, targetClientId: target.id, sourceVersion: 1, targetVersion: 7, motivo: 'Duplicado con versión antigua', confirmarFusion: true },
    });
    expect((await expectError(stale, 409)).details).toMatchObject({ conflictType: 'VERSION_MISMATCH', currentVersion: 1 });
    expect(await countRows('SELECT COUNT(*) AS n FROM clientes_contactos WHERE cliente_id = ?', target.id)).toBe(linksBefore);
    expect((await clientRow(source.id))?.estado).toBe('PENDIENTE_VALIDACION');
    expect((await clientRow(source.id))?.version).toBe(1);

    const response = await api('/clients/merge', {
      method: 'POST',
      cookie: adminCookie,
      body: { sourceClientId: source.id, targetClientId: target.id, sourceVersion: 1, targetVersion: 1, motivo: 'Ficha duplicada por alta manual', confirmarFusion: true },
    });
    expect(response.status).toBe(200);
    const { result } = MergeResponseSchema.parse(await response.json());
    expect(result.contactosTransferidos).toBe(1);
    expect(result.etiquetasTransferidas).toBe(1);
    expect(result.source).toMatchObject({ id: source.id, estado: 'INACTIVO', version: 2 });
    expect(result.target).toMatchObject({ id: target.id, version: 2 });
    expect(result.target.contactos.map((c) => c.personaContactoId).sort()).toEqual([shared.personaContactoId, exclusive.personaContactoId].sort());
    expect(result.target.contactos.find((c) => c.personaContactoId === exclusive.personaContactoId)?.rol).toBe('TECNICO');
    expect(result.target.etiquetas.map((t) => t.nombre).sort()).toEqual(['Internacional', 'VIP']);

    // Sin borrado físico del origen ni de sus vínculos.
    expect(await clientRow(source.id)).not.toBeNull();
    expect(await countRows('SELECT COUNT(*) AS n FROM clientes_contactos WHERE cliente_id = ?', source.id)).toBe(2);
    const uuid = (await env.DB.prepare('SELECT id FROM clientes_contactos WHERE cliente_id = ? AND persona_contacto_id = ?')
      .bind(target.id, exclusive.personaContactoId)
      .first<{ id: string }>())?.id;
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    const audit = await auditByRequest(response.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['CLIENT_MERGED', 'CLIENT_STATE_CHANGED']);
    expect(audit[0]).toMatchObject({ entidad_id: target.id, motivo: 'Ficha duplicada por alta manual' });
    expect(JSON.parse(audit[0]?.valor_nuevo ?? '{}')).toMatchObject({ sourceClientId: source.id, contactosTransferidos: 1, etiquetasTransferidas: 1 });
  });

  it('origen y destino iguales → 400; destino INACTIVO → 422', async () => {
    const a = await createClient(adminCookie);
    const same = await api('/clients/merge', {
      method: 'POST',
      cookie: adminCookie,
      body: { sourceClientId: a.id, targetClientId: a.id, sourceVersion: 1, targetVersion: 1, motivo: 'Mismo cliente por error', confirmarFusion: true },
    });
    await expectError(same, 400);
    const inactive = await clientRow(CLIENT_SEED.VIENTO_SUR);
    const response = await api('/clients/merge', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        sourceClientId: a.id,
        targetClientId: CLIENT_SEED.VIENTO_SUR,
        sourceVersion: 1,
        targetVersion: inactive?.version ?? 1,
        motivo: 'Destino inactivo no permitido',
        confirmarFusion: true,
      },
    });
    expect((await expectError(response, 422)).details).toMatchObject({ rule: 'MERGE_TARGET_STATE' });
  });
});
