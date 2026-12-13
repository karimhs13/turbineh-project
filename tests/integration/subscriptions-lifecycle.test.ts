import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ProrationPreviewResponseSchema,
  SubscriptionResponseSchema,
  SubscriptionsListResponseSchema,
} from '../../src/shared/schemas/subscriptions';
import { api, auditByRequest, auditFor, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import {
  CLIENT_SEED,
  countRows,
  createClient,
  expectError,
  expectForbiddenAudited,
  getClient,
  insertDelegationDirect,
  linkNewContact,
  newLector,
} from './client-helpers';
import {
  addDays,
  createActiveClient,
  createActiveSubscription,
  createSubscription,
  getSubscription,
  historyRows,
  PLAN_SEED,
  SUB_SEED,
  subscriptionBody,
  subscriptionRow,
  todayBd,
  transition,
  transitionOk,
} from './subscription-helpers';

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

async function preview(cookie: string, body: Record<string, unknown>) {
  const response = await api('/subscriptions/proration-preview', { method: 'POST', cookie, body });
  expect(response.status).toBe(200);
  return ProrationPreviewResponseSchema.parse(await response.json()).preview;
}

async function listIds(cookie: string, query = 'pageSize=100'): Promise<string[]> {
  const response = await api(`/subscriptions?${query}`, { cookie });
  expect(response.status).toBe(200);
  return SubscriptionsListResponseSchema.parse(await response.json()).items.map((i) => i.id);
}

describe('Vista previa de prorrateo (FR-52, NFR-36, RB-17)', () => {
  it('devuelve céntimos exactos y fórmula legible sin tocar la base de datos', async () => {
    const lector = await loginOk('lector@turbineh.com');
    const before = await countRows('SELECT COUNT(*) AS n FROM suscripciones');

    const diaUno = await preview(lector, { tarifaMensualCents: 15000, fechaInicio: '2026-05-01' });
    expect(diaUno).toMatchObject({ aplicaProrrateo: false, importeProrrateadoCents: 15000, diasFacturados: 31, fechaInicioCicloOrdinario: '2026-05-01' });

    const mitad = await preview(lector, { tarifaMensualCents: 65000, fechaInicio: '2025-11-15' });
    expect(mitad).toMatchObject({ importeProrrateadoCents: 34667, diasFacturados: 16, diasTotalesMes: 30, fechaInicioCicloOrdinario: '2025-12-01' });
    expect(mitad.formulaLegible).toMatch(/650,00\s€ × \(16 \/ 30 días\) = 346,67\s€/u);

    const ultimo = await preview(lector, { tarifaMensualCents: 12000, fechaInicio: '2025-03-31' });
    expect(ultimo).toMatchObject({ esUltimoDiaMes: true, diasFacturados: 1, importeProrrateadoCents: 387 });

    const bisiesto = await preview(lector, { tarifaMensualCents: 29000, fechaInicio: '2028-02-29', divisa: 'chf' });
    expect(bisiesto).toMatchObject({ diasTotalesMes: 29, importeProrrateadoCents: 1000, divisa: 'CHF', fechaInicioCicloOrdinario: '2028-03-01' });

    const sinProrrateo = await preview(lector, { tarifaMensualCents: 65000, fechaInicio: '2025-11-15', estrategia: 'SIN_PRORRATEO' });
    expect(sinProrrateo).toMatchObject({ estrategia: 'SIN_PRORRATEO', importeProrrateadoCents: 65000 });

    await expectError(await api('/subscriptions/proration-preview', { method: 'POST', cookie: lector, body: { tarifaMensualCents: 1.5, fechaInicio: '2026-01-10' } }), 400);
    await expectError(await api('/subscriptions/proration-preview', { method: 'POST', cookie: lector, body: { tarifaMensualCents: 100, fechaInicio: '2026-02-30' } }), 400);
    expect((await api('/subscriptions/proration-preview', { method: 'POST', body: { tarifaMensualCents: 100, fechaInicio: '2026-01-10' } })).status).toBe(401);
    expect(await countRows('SELECT COUNT(*) AS n FROM suscripciones')).toBe(before);
  });
});

describe('Alta de suscripción (POST /subscriptions)', () => {
  it('crea la suscripción y su primer HistoricoTarifa atómicamente, con tarifa del tramo y divisa del cliente', async () => {
    const client = await createActiveClient(adminCookie, { divisa: 'USD' });
    const response = await api('/subscriptions', {
      method: 'POST',
      cookie: adminCookie,
      body: subscriptionBody(client.id, { planTarifarioId: PLAN_SEED.ENT, tramoAnualId: '51000000-0000-4000-8000-000000000002', fechaInicio: '2025-11-15', enlaceContrato: '' }),
    });
    expect(response.status).toBe(201);
    const sub = SubscriptionResponseSchema.parse(await response.clone().json()).subscription;
    expect(sub).toMatchObject({
      estado: 'PENDIENTE',
      tarifaAcordadaCents: 65000,
      divisa: 'USD',
      prorrateoInicialCents: 34667,
      enlaceContrato: null,
      conservaRecobroPendiente: true,
      operacionesPermitidas: ['activar', 'cancelar', 'editar_condiciones', 'proponer_ajuste'],
    });
    expect(sub.prorrateo).toMatchObject({ diasFacturados: 16, diasMes: 30 });
    const history = await historyRows(sub.id);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ fecha_inicio_vigencia: '2025-11-15', fecha_fin_vigencia: null, importe_tarifa_cents: 65000, propuesta_ajuste_id: null });
    expect((await auditByRequest(response.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['SUBSCRIPTION_CREATED']);
  });

  it('rechaza duplicar una suscripción viva del mismo cliente y plan (409) sin dejar histórico huérfano', async () => {
    const client = await createActiveClient(adminCookie);
    await createSubscription(adminCookie, client.id);
    const historyBefore = await countRows('SELECT COUNT(*) AS n FROM historico_tarifas');
    const dup = await api('/subscriptions', { method: 'POST', cookie: adminCookie, body: subscriptionBody(client.id) });
    expect((await expectError(dup, 409)).details).toMatchObject({ conflictType: 'DUPLICATE_LIVE_SUBSCRIPTION' });
    expect(await countRows('SELECT COUNT(*) AS n FROM historico_tarifas')).toBe(historyBefore);
    // Otro plan sobre el mismo cliente sí se admite.
    await createSubscription(adminCookie, client.id, { planTarifarioId: PLAN_SEED.ENT });
  });

  it('rechaza el alta sobre clientes INACTIVO o BLOQUEADO (422 FR-31)', async () => {
    const inactivo = await api('/subscriptions', { method: 'POST', cookie: adminCookie, body: subscriptionBody(CLIENT_SEED.VIENTO_SUR) });
    expect((await expectError(inactivo, 422)).details).toMatchObject({ rule: 'FR-31', estadoCliente: 'INACTIVO' });

    const client = await createClient(adminCookie);
    const blocked = await api(`/clients/${client.id}/state`, { method: 'POST', cookie: adminCookie, body: { estado: 'BLOQUEADO', motivo: 'Impago reiterado', version: client.version } });
    expect(blocked.status).toBe(200);
    const bloqueado = await api('/subscriptions', { method: 'POST', cookie: adminCookie, body: subscriptionBody(client.id) });
    expect((await expectError(bloqueado, 422)).details).toMatchObject({ rule: 'FR-31', estadoCliente: 'BLOQUEADO' });
  });

  it('cliente PENDIENTE_VALIDACION: admite alta en PENDIENTE pero bloquea activarInmediatamente (422 RB-04)', async () => {
    const client = await createClient(adminCookie);
    const blocked = await api('/subscriptions', { method: 'POST', cookie: adminCookie, body: subscriptionBody(client.id, { activarInmediatamente: true }) });
    expect((await expectError(blocked, 422)).details).toMatchObject({ rule: 'RB-04', estadoCliente: 'PENDIENTE_VALIDACION' });
    expect(await countRows('SELECT COUNT(*) AS n FROM suscripciones WHERE cliente_id = ?', client.id)).toBe(0);

    const pending = await createSubscription(adminCookie, client.id);
    expect(pending.estado).toBe('PENDIENTE');
    expect(pending.elegibleFacturacionRecurrente).toBe(false);
    expect(pending.cliente.billingReadiness.puedeFacturarRecurrente).toBe(false);
    await expectError(await transition(adminCookie, pending.id, 'activate', { version: pending.version }), 422);
  });

  it('una fechaInicio futura nace PENDIENTE aunque el cliente sea ACTIVO (FR-53) y no puede activarse sin adelantar', async () => {
    const client = await createActiveClient(adminCookie);
    const future = addDays(todayBd(), 20);
    const refused = await api('/subscriptions', { method: 'POST', cookie: adminCookie, body: subscriptionBody(client.id, { fechaInicio: future, activarInmediatamente: true }) });
    expect((await expectError(refused, 422)).details).toMatchObject({ rule: 'FR-53' });

    const sub = await createSubscription(adminCookie, client.id, { fechaInicio: future });
    expect(sub).toMatchObject({ estado: 'PENDIENTE', activacionFutura: true, elegibleFacturacionRecurrente: false });
    const list = SubscriptionsListResponseSchema.parse(await (await api('/subscriptions?activacionFutura=true&pageSize=100', { cookie: adminCookie })).json());
    expect(list.items.some((i) => i.id === sub.id)).toBe(true);

    expect((await expectError(await transition(adminCookie, sub.id, 'activate', { version: sub.version }), 422)).details).toMatchObject({ rule: 'FR-53' });
    const advanced = await transitionOk(adminCookie, sub.id, 'activate', { version: sub.version, adelantarFechaInicio: true });
    expect(advanced).toMatchObject({ estado: 'ACTIVA', fechaInicio: todayBd(), activacionFutura: false });
    expect(advanced.prorrateo.diasMes).toBeGreaterThanOrEqual(28);
    expect((await historyRows(sub.id))[0]?.fecha_inicio_vigencia).toBe(todayBd());
  });
});

describe('Ciclo de vida completo vía HTTP (patrón State)', () => {
  it('PENDIENTE → ACTIVA → SUSPENDIDA → ACTIVA → CANCELADA, conservando el recobro y rechazando transiciones posteriores', async () => {
    const client = await createActiveClient(adminCookie);
    const start = addDays(todayBd(), -40);
    let sub = await createSubscription(adminCookie, client.id, { fechaInicio: start });
    expect(sub.estado).toBe('PENDIENTE');

    sub = await transitionOk(adminCookie, sub.id, 'activate', { version: sub.version, motivo: 'Inicio de servicio' });
    expect(sub).toMatchObject({ estado: 'ACTIVA', elegibleFacturacionRecurrente: true });

    await expectError(await transition(adminCookie, sub.id, 'pause', { version: sub.version, fechaPausaInicio: todayBd(), fechaReactivacionPrevista: todayBd(), motivo: 'Parada técnica' }), 400);
    sub = await transitionOk(adminCookie, sub.id, 'pause', {
      version: sub.version,
      fechaPausaInicio: todayBd(),
      fechaReactivacionPrevista: addDays(todayBd(), 30),
      motivo: 'Parada técnica',
    });
    expect(sub).toMatchObject({ estado: 'SUSPENDIDA', elegibleFacturacionRecurrente: false, reactivacionPendienteRevision: false, motivoPausa: 'Parada técnica' });
    expect(sub.operacionesPermitidas).toContain('reanudar');

    sub = await transitionOk(adminCookie, sub.id, 'resume', { version: sub.version });
    expect(sub).toMatchObject({ estado: 'ACTIVA', fechaPausaInicio: null, fechaReactivacionPrevista: null });

    await expectError(await transition(adminCookie, sub.id, 'cancel', { version: sub.version, fechaBajaEfectiva: todayBd(), motivo: 'no' }), 400);
    const cancelResponse = await transition(adminCookie, sub.id, 'cancel', { version: sub.version, fechaBajaEfectiva: todayBd(), motivo: 'Baja comercial' });
    expect(cancelResponse.status).toBe(200);
    sub = SubscriptionResponseSchema.parse(await cancelResponse.json()).subscription;
    expect(sub).toMatchObject({ estado: 'CANCELADA', conservaRecobroPendiente: true, elegibleFacturacionRecurrente: false, operacionesPermitidas: [] });
    expect((await subscriptionRow(sub.id))?.conserva_recobro_pendiente).toBe(1);

    for (const [action, body] of [
      ['activate', {}],
      ['pause', { fechaPausaInicio: todayBd(), fechaReactivacionPrevista: addDays(todayBd(), 3), motivo: 'Otra pausa' }],
      ['resume', {}],
      ['cancel', { fechaBajaEfectiva: todayBd(), motivo: 'Otra baja' }],
      ['finalize', { fechaFin: todayBd(), motivo: 'Fin forzado' }],
    ] as const) {
      const error = await expectError(await transition(adminCookie, sub.id, action, { version: sub.version, ...body }), 422);
      expect(error.details).toMatchObject({ rule: 'SUBSCRIPTION_STATE_TRANSITION', estado: 'CANCELADA' });
    }
    await expectError(await api(`/subscriptions/${sub.id}`, { method: 'PATCH', cookie: adminCookie, body: { version: sub.version, condicionesPagoDias: 10 } }), 422);

    for (const accion of ['SUBSCRIPTION_CREATED', 'SUBSCRIPTION_ACTIVATED', 'SUBSCRIPTION_PAUSED', 'SUBSCRIPTION_RESUMED', 'SUBSCRIPTION_CANCELLED']) {
      expect(await auditFor(accion, sub.id)).toHaveLength(1);
    }
  });

  it('reanudar revalida RB-04: sin contacto de facturación activo devuelve 422', async () => {
    const client = await createActiveClient(adminCookie);
    const sub = await createSubscription(adminCookie, client.id, { activarInmediatamente: true });
    const paused = await transitionOk(adminCookie, sub.id, 'pause', {
      version: sub.version,
      fechaPausaInicio: todayBd(),
      fechaReactivacionPrevista: addDays(todayBd(), 5),
      motivo: 'Pausa de prueba',
    });
    await env.DB.prepare("UPDATE clientes_contactos SET activo = 0 WHERE cliente_id = ? AND rol = 'FACTURACION'").bind(client.id).run();
    const error = await expectError(await transition(adminCookie, sub.id, 'resume', { version: paused.version }), 422);
    expect(error.details).toMatchObject({ rule: 'RB-04', tieneContactoFacturacionActivo: false });
    expect((await subscriptionRow(sub.id))?.estado).toBe('SUSPENDIDA');
  });
});

describe('Pausa vencida sin reanudación implícita (FR-54)', () => {
  it('sigue SUSPENDIDA, marca reactivacionPendienteRevision y audita SUBSCRIPTION_REACTIVATION_DUE exactamente una vez', async () => {
    const client = await createActiveClient(adminCookie);
    const start = addDays(todayBd(), -20);
    const sub = await createSubscription(adminCookie, client.id, { fechaInicio: start, activarInmediatamente: true });
    const paused = await transitionOk(adminCookie, sub.id, 'pause', {
      version: sub.version,
      fechaPausaInicio: start,
      fechaReactivacionPrevista: addDays(todayBd(), -1),
      motivo: 'Cierre temporal de planta',
    });
    const versionAfterPause = paused.version;

    const first = await getSubscription(adminCookie, sub.id);
    const second = await getSubscription(adminCookie, sub.id);
    const ids = await listIds(adminCookie, 'reactivacionPendiente=true&pageSize=100');
    for (const view of [first, second]) {
      expect(view).toMatchObject({ estado: 'SUSPENDIDA', reactivacionPendienteRevision: true, elegibleFacturacionRecurrente: false, version: versionAfterPause });
    }
    expect(first.avisoReactivacionEmitidoEn).not.toBeNull();
    expect(ids).toContain(sub.id);

    const notices = await auditFor('SUBSCRIPTION_REACTIVATION_DUE', sub.id);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.actor_usuario_id).toBeNull();
    expect(JSON.parse(notices[0]?.valor_nuevo ?? '{}')).toMatchObject({ estado: 'SUSPENDIDA', reanudacionAutomatica: false });
    expect(await subscriptionRow(sub.id)).toMatchObject({ estado: 'SUSPENDIDA', version: versionAfterPause });
    expect(await auditFor('SUBSCRIPTION_RESUMED', sub.id)).toHaveLength(0);

    // La reanudación solo ocurre con acción explícita y limpia el aviso.
    const resumed = await transitionOk(adminCookie, sub.id, 'resume', { version: versionAfterPause, motivo: 'Reapertura confirmada' });
    expect(resumed).toMatchObject({ estado: 'ACTIVA', reactivacionPendienteRevision: false, avisoReactivacionEmitidoEn: null });
  });

  it('la sincronización del listado respeta la cartera: solo avisa sobre pausas visibles', async () => {
    const a = await newLector('Lectora pausas A');
    const b = await newLector('Lector pausas B');
    const { subscription } = await createActiveSubscription(b.cookie, { fechaInicio: addDays(todayBd(), -10) });
    await transitionOk(b.cookie, subscription.id, 'pause', {
      version: subscription.version,
      fechaPausaInicio: addDays(todayBd(), -10),
      fechaReactivacionPrevista: addDays(todayBd(), -2),
      motivo: 'Pausa de B',
    });
    const page = SubscriptionsListResponseSchema.parse(await (await api('/subscriptions', { cookie: a.cookie })).json());
    expect(page.items).toHaveLength(0);
    expect(page.reactivacionesPendientes).toBe(0);
    expect(await auditFor('SUBSCRIPTION_REACTIVATION_DUE', subscription.id)).toHaveLength(0);

    const pageB = SubscriptionsListResponseSchema.parse(await (await api('/subscriptions', { cookie: b.cookie })).json());
    expect(pageB.reactivacionesPendientes).toBe(1);
    expect(pageB.items[0]?.reactivacionPendienteRevision).toBe(true);
    expect(await auditFor('SUBSCRIPTION_REACTIVATION_DUE', subscription.id)).toHaveLength(1);
  });
});

describe('Finalización y concurrencia optimista', () => {
  it('FINALIZADA: LECTOR recibe 403 auditado y ADMINISTRADOR 200', async () => {
    const lector = await newLector('Lector finaliza');
    const { subscription } = await createActiveSubscription(lector.cookie);
    const body = { version: subscription.version, fechaFin: todayBd(), motivo: 'Fin de contrato pactado' };
    const extra = await expectForbiddenAudited(await transition(lector.cookie, subscription.id, 'finalize', body), lector.id);
    expect(extra).toMatchObject({ permisoRequerido: 'subscriptions.update_all', operacion: 'subscriptions.finalize' });
    expect(lector).toBeDefined();
    const finalized = await transitionOk(adminCookie, subscription.id, 'finalize', body);
    expect(finalized).toMatchObject({ estado: 'FINALIZADA', fechaFin: todayBd(), operacionesPermitidas: [] });
    expect(await auditFor('SUBSCRIPTION_FINALIZED', subscription.id)).toHaveLength(1);
  });

  it('PATCH o transición con versión antigua → 409 Conflict; fechaInicio solo editable en PENDIENTE (recalcula prorrateo)', async () => {
    const client = await createActiveClient(adminCookie);
    const sub = await createSubscription(adminCookie, client.id, { fechaInicio: '2026-01-01' });
    expect(sub.prorrateoInicialCents).toBe(15000);

    const edited = await api(`/subscriptions/${sub.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { version: sub.version, fechaInicio: '2025-03-31', condicionesPagoDias: 45, enlaceContrato: 'https://contratos.turbineh.example/x.pdf' },
    });
    expect(edited.status).toBe(200);
    const after = SubscriptionResponseSchema.parse(await edited.json()).subscription;
    expect(after).toMatchObject({ version: sub.version + 1, fechaInicio: '2025-03-31', prorrateoInicialCents: 484, condicionesPagoDias: 45 });
    expect(after.prorrateo).toMatchObject({ diasFacturados: 1, diasMes: 31 });
    expect((await historyRows(sub.id))[0]?.fecha_inicio_vigencia).toBe('2025-03-31');

    const stalePatch = await api(`/subscriptions/${sub.id}`, { method: 'PATCH', cookie: adminCookie, body: { version: sub.version, condicionesPagoDias: 10 } });
    expect((await expectError(stalePatch, 409)).details).toMatchObject({ conflictType: 'VERSION_MISMATCH', currentVersion: after.version });
    const staleTransition = await transition(adminCookie, sub.id, 'activate', { version: sub.version });
    await expectError(staleTransition, 409);

    const active = await transitionOk(adminCookie, sub.id, 'activate', { version: after.version });
    const badDate = await api(`/subscriptions/${sub.id}`, { method: 'PATCH', cookie: adminCookie, body: { version: active.version, fechaInicio: '2025-04-01' } });
    expect((await expectError(badDate, 422)).details).toMatchObject({ rule: 'FECHA_INICIO_NO_EDITABLE' });
    const badUrl = await api(`/subscriptions/${sub.id}`, { method: 'PATCH', cookie: adminCookie, body: { version: active.version, enlaceContrato: 'ftp://x' } });
    await expectError(badUrl, 400);
    expect(await auditFor('SUBSCRIPTION_UPDATED', sub.id)).toHaveLength(1);
  });
});

describe('Aislamiento de cartera y delegaciones (NFR-04, NFR-45)', () => {
  it('LECTOR solo lista/consulta/opera su cartera; delegación vigente concede acceso y al revocarla vuelve el 403', async () => {
    const a = await newLector('Lectora cartera A');
    const b = await newLector('Lector cartera B');
    const { subscription: subA, client: clientA } = await createActiveSubscription(a.cookie);
    const { subscription: subB } = await createActiveSubscription(b.cookie);

    expect(await listIds(a.cookie)).toEqual([subA.id]);
    expect(await listIds(b.cookie)).toEqual([subB.id]);
    expect((await listIds(adminCookie)).length).toBeGreaterThanOrEqual(2);

    const denied = [
      await api(`/subscriptions/${subA.id}`, { cookie: b.cookie }),
      await api(`/subscriptions/${subA.id}`, { method: 'PATCH', cookie: b.cookie, body: { version: subA.version, condicionesPagoDias: 5 } }),
      await transition(b.cookie, subA.id, 'cancel', { version: subA.version, fechaBajaEfectiva: todayBd(), motivo: 'Intento ajeno' }),
      await api(`/subscriptions/${subA.id}/evaluate-tier`, { method: 'POST', cookie: b.cookie, body: { volumenFacturacionAnualCents: 1 } }),
      await api('/subscriptions', { method: 'POST', cookie: b.cookie, body: subscriptionBody(clientA.id, { planTarifarioId: PLAN_SEED.ENT }) }),
    ];
    for (const response of denied) {
      const extra = await expectForbiddenAudited(response, b.id);
      expect(extra).toMatchObject({ clienteId: clientA.id });
    }
    await expectError(await api('/subscriptions/00000000-0000-4000-8000-0000000000ee', { cookie: b.cookie }), 404);

    const delegationId = await insertDelegationDirect({ cedente: a.id, receptor: b.id, fechaInicio: addDays(todayBd(), -1), fechaFin: addDays(todayBd(), 5) });
    expect((await listIds(b.cookie)).sort()).toEqual([subA.id, subB.id].sort());
    const delegated = await getSubscription(b.cookie, subA.id);
    expect(delegated.accesoVia).toBe('DELEGACION');
    const page = SubscriptionsListResponseSchema.parse(await (await api('/subscriptions?pageSize=100', { cookie: b.cookie })).json());
    expect(page.items.find((i) => i.id === subA.id)?.accesoVia).toBe('DELEGACION');

    await env.DB.prepare('UPDATE delegaciones_temporales SET activa = 0 WHERE id = ?').bind(delegationId).run();
    await expectForbiddenAudited(await api(`/subscriptions/${subA.id}`, { cookie: b.cookie }), b.id);
    expect(await listIds(b.cookie)).toEqual([subB.id]);

    // Delegación ya expirada (aunque siga marcada activa) tampoco concede acceso.
    await insertDelegationDirect({ cedente: a.id, receptor: b.id, fechaInicio: addDays(todayBd(), -10), fechaFin: addDays(todayBd(), -1) });
    await expectForbiddenAudited(await api(`/subscriptions/${subA.id}`, { cookie: b.cookie }), b.id);
  });

  it('el seed respeta la cartera: lector ve Norte Solar y Alba, nunca Helvetia (lector2)', async () => {
    const lector = await loginOk('lector@turbineh.com');
    const ids = await listIds(lector);
    expect(ids).toEqual(expect.arrayContaining([SUB_SEED.NORTE_SOLAR, SUB_SEED.ALBA]));
    expect(ids).not.toContain(SUB_SEED.HELVETIA);
    await expectForbiddenAudited(await api(`/subscriptions/${SUB_SEED.HELVETIA}`, { cookie: lector }), SEED_IDS.LECTOR);
    const helvetia = await getSubscription(await loginOk('lector2@turbineh.com'), SUB_SEED.HELVETIA);
    expect(helvetia).toMatchObject({ estado: 'PENDIENTE', divisa: 'CHF', prorrateoInicialCents: 60323 });
  });

  it('un LECTOR crea suscripciones sobre clientes de su cartera (y la tarjeta del cliente sigue accesible)', async () => {
    const lector = await newLector('Lector altas');
    const client = await createClient(lector.cookie);
    await linkNewContact(lector.cookie, client.id);
    const sub = await createSubscription(lector.cookie, client.id);
    expect(sub).toMatchObject({ estado: 'PENDIENTE', accesoVia: 'CARTERA', creadoPorUsuarioId: lector.id });
    expect((await getClient(lector.cookie, client.id)).id).toBe(client.id);
    const filtered = await listIds(lector.cookie, `clienteId=${client.id}`);
    expect(filtered).toEqual([sub.id]);
  });
});
