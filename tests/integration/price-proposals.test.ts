import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb } from '../../src/infrastructure/db/client';
import { ProposalRepository } from '../../src/infrastructure/db/repositories/proposal-repository';
import { parseBusinessDate } from '../../src/shared/datetime';
import {
  PriceProposalResponseSchema,
  PriceProposalsListResponseSchema,
  TierEvaluationResponseSchema,
  TierReviewsListResponseSchema,
} from '../../src/shared/schemas/subscriptions';
import { api, auditByRequest, auditFor, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import { countRows, expectError, expectForbiddenAudited, newLector } from './client-helpers';
import {
  addDays,
  createActiveClient,
  createActiveSubscription,
  createProposal,
  createSubscription,
  getSubscription,
  historyRows,
  PLAN_SEED,
  PROPOSAL_SEED,
  SUB_SEED,
  subscriptionRow,
  TIER_SEED,
  todayBd,
  transitionOk,
  yearsAgo,
} from './subscription-helpers';

let adminCookie = '';
let superCookie = '';

beforeAll(async () => {
  await ensureSeed();
});

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await ensureSeed();
  [adminCookie, superCookie] = await Promise.all([loginOk('admin@turbineh.com'), loginOk('superadmin@turbineh.com')]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Suscripción ACTIVA en Tramo 2 de PLAN-ENT con más de un año de antigüedad (candidata a revisión anual). */
async function tieredSubscription(ownerCookie: string) {
  return createActiveSubscription(ownerCookie, { planTarifarioId: PLAN_SEED.ENT, tramoAnualId: TIER_SEED.T2, fechaInicio: yearsAgo(400) });
}

const REVISION_BODY = {
  origen: 'REVISION_TRAMO_ANUAL',
  tramoPropuestoId: TIER_SEED.T3,
  importePropuestoCents: 110000,
  fechaVigenciaAplicacion: addDays(todayBd(), 21),
  volumenFacturacionAnualCents: 75_000_000,
  fuenteFacturacion: 'Cuentas anuales verificadas (sintéticas)',
  motivo: 'Revisión anual por volumen verificado',
};

async function approve(cookie: string, id: string, body: Record<string, unknown> = {}) {
  return api(`/price-proposals/${id}/approve`, { method: 'POST', cookie, body });
}

describe('Campaña de revisión anual y simulador de tramo (FR-48, FR-89)', () => {
  it('tier-reviews y evaluate-tier respetan el alcance de cartera', async () => {
    const a = await newLector('Lectora revisiones A');
    const b = await newLector('Lector revisiones B');
    const { subscription: subA } = await tieredSubscription(a.cookie);
    const { subscription: recent } = await createActiveSubscription(a.cookie, { planTarifarioId: PLAN_SEED.ENT, tramoAnualId: TIER_SEED.T1, fechaInicio: addDays(todayBd(), -30) });
    const { subscription: subB } = await tieredSubscription(b.cookie);

    const reviewsA = TierReviewsListResponseSchema.parse(await (await api('/subscriptions/tier-reviews', { cookie: a.cookie })).json());
    expect(reviewsA.items.map((i) => i.suscripcionId)).toEqual([subA.id]);
    expect(reviewsA.items[0]).toMatchObject({ elegible: true, diasDesdeUltimaRevision: 400, tramoAnualId: TIER_SEED.T2, accesoVia: 'CARTERA' });

    const allA = TierReviewsListResponseSchema.parse(await (await api('/subscriptions/tier-reviews?soloElegibles=false', { cookie: a.cookie })).json());
    expect(allA.items.map((i) => i.suscripcionId).sort()).toEqual([subA.id, recent.id].sort());
    expect(allA.items.find((i) => i.suscripcionId === recent.id)?.elegible).toBe(false);

    const adminIds = TierReviewsListResponseSchema.parse(await (await api('/subscriptions/tier-reviews?pageSize=100', { cookie: adminCookie })).json()).items.map(
      (i) => i.suscripcionId,
    );
    expect(adminIds).toEqual(expect.arrayContaining([subA.id, subB.id, SUB_SEED.NORTE_SOLAR]));

    const evaluation = await api(`/subscriptions/${subA.id}/evaluate-tier`, { method: 'POST', cookie: a.cookie, body: { volumenFacturacionAnualCents: 75_000_000 } });
    expect(evaluation.status).toBe(200);
    const result = TierEvaluationResponseSchema.parse(await evaluation.json()).evaluacion;
    expect(result).toMatchObject({ cambiaTramo: true, tarifaSugeridaCents: 110000, diferenciaCents: 45000, tarifaActualCents: 65000 });
    expect(result.tramoSugerido?.id).toBe(TIER_SEED.T3);
    const sameTier = TierEvaluationResponseSchema.parse(
      await (await api(`/subscriptions/${subA.id}/evaluate-tier`, { method: 'POST', cookie: a.cookie, body: { volumenFacturacionAnualCents: 20_000_000 } })).json(),
    ).evaluacion;
    expect(sameTier).toMatchObject({ cambiaTramo: false, diferenciaCents: 0 });
    expect((await subscriptionRow(subA.id))?.tarifa_acordada_cents).toBe(65000);

    await expectForbiddenAudited(await api(`/subscriptions/${subA.id}/evaluate-tier`, { method: 'POST', cookie: b.cookie, body: { volumenFacturacionAnualCents: 1 } }), b.id);
    const noTiers = await createActiveSubscription(a.cookie, { planTarifarioId: PLAN_SEED.BASE });
    await expectError(await api(`/subscriptions/${noTiers.subscription.id}/evaluate-tier`, { method: 'POST', cookie: a.cookie, body: { volumenFacturacionAnualCents: 1 } }), 422);
  });
});

describe('Flujo completo de REVISION_TRAMO_ANUAL (A-11, RB-16)', () => {
  it('LECTOR propone sin alterar la tarifa; LECTOR no aprueba (403); ADMINISTRADOR aprueba en una transacción atómica', async () => {
    const lector = await newLector('Lector propone');
    const { subscription } = await tieredSubscription(lector.cookie);

    const missing = await api(`/subscriptions/${subscription.id}/price-proposals`, {
      method: 'POST',
      cookie: lector.cookie,
      body: { ...REVISION_BODY, volumenFacturacionAnualCents: null, fuenteFacturacion: 'abc' },
    });
    const missingError = await expectError(missing, 400);
    expect(JSON.stringify(missingError.details)).toContain('volumenFacturacionAnualCents');

    const createResponse = await api(`/subscriptions/${subscription.id}/price-proposals`, { method: 'POST', cookie: lector.cookie, body: REVISION_BODY });
    expect(createResponse.status).toBe(201);
    const proposal = PriceProposalResponseSchema.parse(await createResponse.clone().json()).proposal;
    expect(proposal).toMatchObject({
      estado: 'PENDIENTE',
      importeAnteriorCents: 65000,
      importePropuestoCents: 110000,
      diferenciaCents: 45000,
      esRetroactiva: false,
      requiereAprobadorIndependiente: true,
      tramoActualId: TIER_SEED.T2,
      tramoPropuestoId: TIER_SEED.T3,
      volumenFacturacionAnualCents: 75_000_000,
    });
    expect((await auditByRequest(createResponse.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['SUBSCRIPTION_PROPOSAL_CREATED']);
    expect(await subscriptionRow(subscription.id)).toMatchObject({ tarifa_acordada_cents: 65000, tramo_anual_id: TIER_SEED.T2 });
    expect(await historyRows(subscription.id)).toHaveLength(1);

    const lectorApprove = await expectForbiddenAudited(await approve(lector.cookie, proposal.id), lector.id);
    expect(lectorApprove).toMatchObject({ permisoRequerido: 'subscriptions.proposals.approve' });

    const before = await subscriptionRow(subscription.id);
    const response = await approve(adminCookie, proposal.id, { comentariosEvaluacion: 'Volumen verificado' });
    expect(response.status).toBe(200);
    const approved = PriceProposalResponseSchema.parse(await response.clone().json()).proposal;
    expect(approved).toMatchObject({ estado: 'APROBADA', evaluadoPor: { id: SEED_IDS.ADMIN }, comentariosEvaluacion: 'Volumen verificado' });

    const history = await historyRows(subscription.id);
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ fecha_inicio_vigencia: yearsAgo(400), fecha_fin_vigencia: addDays(REVISION_BODY.fechaVigenciaAplicacion, -1), importe_tarifa_cents: 65000 });
    expect(history[1]).toMatchObject({
      fecha_inicio_vigencia: REVISION_BODY.fechaVigenciaAplicacion,
      fecha_fin_vigencia: null,
      importe_tarifa_cents: 110000,
      tramo_anual_id: TIER_SEED.T3,
      propuesta_ajuste_id: proposal.id,
    });
    expect(await subscriptionRow(subscription.id)).toMatchObject({
      tarifa_acordada_cents: 110000,
      tramo_anual_id: TIER_SEED.T3,
      ultima_revision_tramo_fecha: todayBd(),
      prorrateo_inicial_cents: before?.prorrateo_inicial_cents,
      version: (before?.version ?? 0) + 1,
    });
    const audit = await auditByRequest(response.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['SUBSCRIPTION_PROPOSAL_APPROVED']);
    expect(JSON.parse(audit[0]?.valor_nuevo ?? '{}')).toMatchObject({ tarifaAcordadaCents: 110000, facturasRetroactivasGeneradas: 0 });

    const detail = await getSubscription(lector.cookie, subscription.id);
    expect(detail.historicoTarifas.map((h) => h.importeTarifaCents)).toEqual([110000, 65000]);
    expect(detail.elegibleRevisionAnual).toBe(false);
    const reviews = TierReviewsListResponseSchema.parse(await (await api('/subscriptions/tier-reviews', { cookie: lector.cookie })).json());
    expect(reviews.items).toHaveLength(0);

    await expectError(await approve(adminCookie, proposal.id), 422);
  });

  it('rechaza propuestas sin cambio, con tramo de otro plan o sobre suscripciones canceladas (422)', async () => {
    const lector = await newLector('Lector validaciones');
    const { subscription } = await tieredSubscription(lector.cookie);
    const noChange = await api(`/subscriptions/${subscription.id}/price-proposals`, {
      method: 'POST',
      cookie: lector.cookie,
      body: { origen: 'AJUSTE_MANUAL', tramoPropuestoId: TIER_SEED.T2, importePropuestoCents: 65000, fechaVigenciaAplicacion: todayBd(), motivo: 'Sin cambios reales' },
    });
    expect((await expectError(noChange, 422)).details).toMatchObject({ rule: 'PROPOSAL_NO_CHANGE' });

    // Omitir tramoPropuestoId o enviarlo null significa mantener el tramo actual: con misma tarifa también es 422.
    for (const extra of [{}, { tramoPropuestoId: null }]) {
      const noChangeKeepTier = await api(`/subscriptions/${subscription.id}/price-proposals`, {
        method: 'POST',
        cookie: lector.cookie,
        body: { origen: 'AJUSTE_MANUAL', ...extra, importePropuestoCents: 65000, fechaVigenciaAplicacion: todayBd(), motivo: 'Mantener tramo y tarifa' },
      });
      expect((await expectError(noChangeKeepTier, 422)).details).toMatchObject({ rule: 'PROPOSAL_NO_CHANGE' });
    }

    const { subscription: baseSub } = await createActiveSubscription(lector.cookie, { planTarifarioId: PLAN_SEED.BASE });
    const foreignTier = await api(`/subscriptions/${baseSub.id}/price-proposals`, {
      method: 'POST',
      cookie: lector.cookie,
      body: { origen: 'AJUSTE_MANUAL', tramoPropuestoId: TIER_SEED.T3, importePropuestoCents: 110000, fechaVigenciaAplicacion: todayBd(), motivo: 'Tramo ajeno' },
    });
    expect((await expectError(foreignTier, 422)).details).toMatchObject({ rule: 'TRAMO_INVALIDO' });

    const cancelled = await transitionOk(lector.cookie, baseSub.id, 'cancel', { version: baseSub.version, fechaBajaEfectiva: todayBd(), motivo: 'Baja de prueba' });
    const onCancelled = await api(`/subscriptions/${cancelled.id}/price-proposals`, {
      method: 'POST',
      cookie: lector.cookie,
      body: { origen: 'AJUSTE_MANUAL', importePropuestoCents: 16000, fechaVigenciaAplicacion: todayBd(), motivo: 'Ajuste tras baja' },
    });
    expect((await expectError(onCancelled, 422)).details).toMatchObject({ rule: 'SUBSCRIPTION_STATE_TRANSITION' });
  });
});

describe('Anti-autoaprobación (RB-07)', () => {
  it('ADMINISTRADOR no aprueba su propia propuesta > 500 € (403 RB-07 + AUTHZ_DENIED); otro SUPERADMINISTRADOR sí', async () => {
    const { subscription } = await tieredSubscription(adminCookie);
    const proposal = await createProposal(adminCookie, subscription.id, {
      origen: 'AJUSTE_MANUAL',
      importePropuestoCents: 65000 + 50001,
      fechaVigenciaAplicacion: addDays(todayBd(), 10),
      motivo: 'Ampliación de cobertura',
    });
    expect(proposal.requiereAprobadorIndependiente).toBe(true);

    const self = await approve(adminCookie, proposal.id, { comentariosEvaluacion: 'Me la apruebo' });
    expect(self.status).toBe(403);
    const body = (await self.clone().json()) as { error: { details?: Record<string, unknown>; message: string } };
    expect(body.error.details).toMatchObject({ rule: 'RB-07' });
    expect(body.error.message).toContain('RB-07');
    const extra = await expectForbiddenAudited(self, SEED_IDS.ADMIN);
    expect(extra).toMatchObject({ rule: 'RB-07', operacion: 'price_proposals.approve' });
    expect((await subscriptionRow(subscription.id))?.tarifa_acordada_cents).toBe(65000);

    const bySuper = await approve(superCookie, proposal.id, { comentariosEvaluacion: 'Revisado por otro aprobador' });
    expect(bySuper.status).toBe(200);
    expect(PriceProposalResponseSchema.parse(await bySuper.json()).proposal.evaluadoPor?.id).toBe(SEED_IDS.SUPERADMIN);
    expect((await subscriptionRow(subscription.id))?.tarifa_acordada_cents).toBe(115001);
  });

  it('una variación ≥ 10 % también exige otro aprobador, pero un ajuste pequeño puede autoaprobarse', async () => {
    const { subscription } = await tieredSubscription(adminCookie);
    const tenPercent = await createProposal(adminCookie, subscription.id, {
      origen: 'AJUSTE_MANUAL',
      importePropuestoCents: 65000 - 6500,
      fechaVigenciaAplicacion: addDays(todayBd(), 5),
      motivo: 'Descuento comercial del 10 %',
    });
    const denied = await approve(adminCookie, tenPercent.id);
    await expectForbiddenAudited(denied, SEED_IDS.ADMIN);
    const reject = await api(`/price-proposals/${tenPercent.id}/reject`, { method: 'POST', cookie: superCookie, body: { comentariosEvaluacion: 'Descuento no justificado' } });
    expect(reject.status).toBe(200);

    const small = await createProposal(adminCookie, subscription.id, {
      origen: 'AJUSTE_MANUAL',
      importePropuestoCents: 67000,
      fechaVigenciaAplicacion: addDays(todayBd(), 5),
      motivo: 'Actualización menor',
    });
    expect(small.requiereAprobadorIndependiente).toBe(false);
    expect((await approve(adminCookie, small.id)).status).toBe(200);
    expect((await subscriptionRow(subscription.id))?.tarifa_acordada_cents).toBe(67000);
  });
});

describe('Retroactividad (FR-89, RB-33)', () => {
  it('exige confirmación explícita y comentario; aprobada por otro usuario actualiza el histórico sin facturas automáticas', async () => {
    const lector = await newLector('Lector retroactivo');
    const { subscription } = await tieredSubscription(lector.cookie);
    const vigencia = addDays(todayBd(), -10);
    const proposal = await createProposal(lector.cookie, subscription.id, {
      origen: 'AJUSTE_MANUAL',
      importePropuestoCents: 66000,
      fechaVigenciaAplicacion: vigencia,
      motivo: 'Corrección de tarifa mal aplicada',
    });
    expect(proposal).toMatchObject({ esRetroactiva: true, requiereRegularizacion: true, regularizacionConfirmada: false, requiereAprobadorIndependiente: true });
    const retroList = PriceProposalsListResponseSchema.parse(await (await api('/price-proposals?soloRetroactivas=true&pageSize=100', { cookie: lector.cookie })).json());
    expect(retroList.items.map((p) => p.id)).toEqual([proposal.id]);

    const noConfirm = await approve(adminCookie, proposal.id, { comentariosEvaluacion: 'Plan de regularización manual' });
    expect((await expectError(noConfirm, 422)).details).toMatchObject({ rule: 'RB-33', field: 'confirmarRegularizacionManual' });
    const noComment = await approve(adminCookie, proposal.id, { confirmarRegularizacionManual: true });
    expect((await expectError(noComment, 422)).details).toMatchObject({ rule: 'RB-33', field: 'comentariosEvaluacion' });
    expect(await historyRows(subscription.id)).toHaveLength(1);

    const ok = await approve(adminCookie, proposal.id, { confirmarRegularizacionManual: true, comentariosEvaluacion: 'Abono manual del diferencial en la próxima factura' });
    expect(ok.status).toBe(200);
    expect(PriceProposalResponseSchema.parse(await ok.clone().json()).proposal).toMatchObject({ estado: 'APROBADA', regularizacionConfirmada: true });
    const history = await historyRows(subscription.id);
    expect(history.map((h) => [h.fecha_inicio_vigencia, h.fecha_fin_vigencia, h.importe_tarifa_cents])).toEqual([
      [yearsAgo(400), addDays(vigencia, -1), 65000],
      [vigencia, null, 66000],
    ]);
    const audit = (await auditByRequest(ok.headers.get('X-Request-Id')))[0];
    expect(audit?.accion).toBe('SUBSCRIPTION_PROPOSAL_APPROVED');
    expect(JSON.parse(audit?.valor_nuevo ?? '{}')).toMatchObject({
      esRetroactiva: true,
      regularizacionManualRequerida: true,
      regularizacionConfirmada: true,
      facturasRetroactivasGeneradas: 0,
    });
    // Ningún cobro/factura: el estado de la suscripción y su prorrateo inicial no cambian.
    expect(await subscriptionRow(subscription.id)).toMatchObject({ estado: 'ACTIVA', prorrateo_inicial_cents: subscription.prorrateoInicialCents });
  });
});

describe('Rechazo y listado de propuestas', () => {
  it('exige motivo ≥ 5, marca RECHAZADA sin tocar la suscripción ni el histórico y bloquea re-aprobar (422)', async () => {
    const lector = await newLector('Lector rechazo');
    const { subscription } = await tieredSubscription(lector.cookie);
    const proposal = await createProposal(lector.cookie, subscription.id, REVISION_BODY);
    const rowBefore = await subscriptionRow(subscription.id);

    await expectForbiddenAudited(await api(`/price-proposals/${proposal.id}/reject`, { method: 'POST', cookie: lector.cookie, body: { comentariosEvaluacion: 'No me gusta' } }), lector.id);
    await expectError(await api(`/price-proposals/${proposal.id}/reject`, { method: 'POST', cookie: adminCookie, body: { comentariosEvaluacion: 'no' } }), 400);
    const rejected = await api(`/price-proposals/${proposal.id}/reject`, { method: 'POST', cookie: adminCookie, body: { comentariosEvaluacion: 'Volumen no acreditado' } });
    expect(rejected.status).toBe(200);
    expect(PriceProposalResponseSchema.parse(await rejected.json()).proposal).toMatchObject({ estado: 'RECHAZADA', comentariosEvaluacion: 'Volumen no acreditado' });
    expect(await subscriptionRow(subscription.id)).toEqual(rowBefore);
    expect(await historyRows(subscription.id)).toHaveLength(1);
    expect(await auditFor('SUBSCRIPTION_PROPOSAL_REJECTED', proposal.id)).toHaveLength(1);

    expect((await expectError(await approve(adminCookie, proposal.id), 422)).details).toMatchObject({ rule: 'PROPOSAL_ALREADY_RESOLVED' });
    await expectError(await api(`/price-proposals/${proposal.id}/reject`, { method: 'POST', cookie: adminCookie, body: { comentariosEvaluacion: 'Otra vez' } }), 422);
    await expectError(await approve(adminCookie, '00000000-0000-4000-8000-0000000000dd'), 404);
  });

  it('LECTOR solo lista propuestas de su cartera; ADMIN ve todas, incluida la del seed', async () => {
    const a = await newLector('Lectora listado A');
    const b = await newLector('Lector listado B');
    const { subscription: subA } = await tieredSubscription(a.cookie);
    const { subscription: subB } = await tieredSubscription(b.cookie);
    const pA = await createProposal(a.cookie, subA.id, REVISION_BODY);
    const pB = await createProposal(b.cookie, subB.id, REVISION_BODY);

    const listA = PriceProposalsListResponseSchema.parse(await (await api('/price-proposals', { cookie: a.cookie })).json());
    expect(listA.items.map((p) => p.id)).toEqual([pA.id]);
    const adminList = PriceProposalsListResponseSchema.parse(await (await api('/price-proposals?estado=PENDIENTE&pageSize=100', { cookie: adminCookie })).json());
    expect(adminList.items.map((p) => p.id)).toEqual(expect.arrayContaining([pA.id, pB.id]));
    const seedVisible = adminList.items.some((p) => p.id === PROPOSAL_SEED.NORTE_SOLAR);
    const seedState = await countRows("SELECT COUNT(*) AS n FROM propuestas_ajuste WHERE id = ? AND estado = 'PENDIENTE'", PROPOSAL_SEED.NORTE_SOLAR);
    expect(seedVisible).toBe(seedState === 1);

    await expectForbiddenAudited(
      await api(`/subscriptions/${subA.id}/price-proposals`, { method: 'POST', cookie: b.cookie, body: REVISION_BODY }),
      b.id,
    );
  });
});

describe('Atomicidad, concurrencia y recálculo en PENDIENTE', () => {
  it('si la suscripción avanza a version + 1 concurrentemente, ProposalRepository.approve() devuelve false sin marcar APROBADA ni mutar el histórico', async () => {
    const lector = await newLector('Lector concurrencia');
    const { subscription } = await tieredSubscription(lector.cookie);
    const proposal = await createProposal(lector.cookie, subscription.id, REVISION_BODY);
    const openHistory = (await historyRows(subscription.id))[0];
    expect(openHistory).toBeDefined();

    // Otro usuario modifica condiciones de pago justo antes del lote de aprobación (version pasa de N a N + 1).
    const patch = await api(`/subscriptions/${subscription.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { version: subscription.version, condicionesPagoDias: 45 },
    });
    expect(patch.status).toBe(200);
    expect((await subscriptionRow(subscription.id))?.version).toBe(subscription.version + 1);

    const repo = new ProposalRepository(createDb(env.DB));
    const applied = await repo.approve({
      proposalId: proposal.id,
      subscriptionId: subscription.id,
      expectedSubscriptionVersion: subscription.version,
      previousHistory: openHistory ? { id: openHistory.id, fechaFinVigencia: parseBusinessDate(addDays(REVISION_BODY.fechaVigenciaAplicacion, -1)) } : null,
      newHistory: {
        id: crypto.randomUUID(),
        suscripcionId: subscription.id,
        tramoAnualId: TIER_SEED.T3,
        fechaInicioVigencia: parseBusinessDate(REVISION_BODY.fechaVigenciaAplicacion),
        fechaFinVigencia: null,
        importeTarifaCents: 110000,
        divisa: subscription.divisa,
        motivoCambio: 'Intento obsoleto',
        propuestaAjusteId: proposal.id,
        registradoPorUsuarioId: SEED_IDS.ADMIN,
        createdAt: new Date().toISOString(),
      },
      subscriptionChanges: { tarifaAcordadaCents: 110000, tramoAnualId: TIER_SEED.T3, ultimaRevisionTramoFecha: parseBusinessDate(todayBd()) },
      evaluadoPorUsuarioId: SEED_IDS.ADMIN,
      comentariosEvaluacion: 'Aprobación concurrente',
      regularizacionConfirmada: false,
      now: new Date().toISOString(),
    });

    expect(applied).toBe(false);
    expect((await repo.findById(proposal.id))?.estado).toBe('PENDIENTE');
    expect(await subscriptionRow(subscription.id)).toMatchObject({
      tarifa_acordada_cents: 65000,
      tramo_anual_id: TIER_SEED.T2,
      version: subscription.version + 1,
    });
    const history = await historyRows(subscription.id);
    expect(history).toHaveLength(1);
    expect(history[0]?.fecha_fin_vigencia).toBeNull();
  });

  it('aprobar una propuesta sobre una suscripción PENDIENTE recalcula el prorrateo inicial con la nueva tarifa', async () => {
    const client = await createActiveClient(adminCookie);
    const pending = await createSubscription(adminCookie, client.id, {
      planTarifarioId: PLAN_SEED.ENT,
      tramoAnualId: TIER_SEED.T2,
      fechaInicio: '2025-11-15',
    });
    expect(pending).toMatchObject({ estado: 'PENDIENTE', tarifaAcordadaCents: 65000, prorrateoInicialCents: 34667 });

    const proposal = await createProposal(adminCookie, pending.id, {
      origen: 'AJUSTE_MANUAL',
      tramoPropuestoId: TIER_SEED.T3,
      importePropuestoCents: 110000,
      fechaVigenciaAplicacion: addDays(todayBd(), 10),
      motivo: 'Cambio de tramo antes de activar',
    });
    const approved = await approve(superCookie, proposal.id, { comentariosEvaluacion: 'Ajuste previo a la activación' });
    expect(approved.status).toBe(200);

    // 110000 × (16 / 30) = 58666,666... → 58667 céntimos exactos.
    const updated = await getSubscription(adminCookie, pending.id);
    expect(updated).toMatchObject({ estado: 'PENDIENTE', tarifaAcordadaCents: 110000, tramoAnualId: TIER_SEED.T3, prorrateoInicialCents: 58667 });
    expect(updated.prorrateo.formula).toMatch(/1100,00\s€ × \(16 \/ 30 días\) = 586,67\s€/u);
  });
});
