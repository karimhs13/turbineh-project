import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanResponseSchema, PlansListResponseSchema, TierResponseSchema } from '../../src/shared/schemas/plans';
import { api, auditByRequest, auditFor, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import { expectError, expectForbiddenAudited } from './client-helpers';
import {
  createActiveClient,
  createPlan,
  createSubscription,
  getSubscription,
  historyRows,
  PLAN_SEED,
  subscriptionBody,
  subscriptionRow,
  TIER_SEED,
} from './subscription-helpers';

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

const CONTIGUOUS_TIERS = [
  { nombre: 'Hasta 100.000 €', umbralMinimoCents: 0, umbralMaximoCents: 10_000_000, tarifaAplicableCents: 20_000 },
  { nombre: '100.000,01 € a 500.000 €', umbralMinimoCents: 10_000_001, umbralMaximoCents: 50_000_000, tarifaAplicableCents: 40_000 },
  { nombre: 'Más de 500.000 €', umbralMinimoCents: 50_000_001, umbralMaximoCents: null, tarifaAplicableCents: 70_000 },
];

describe('Lectura del catálogo (plans.read)', () => {
  it('LECTOR y ADMINISTRADOR listan los planes con sus tramos ordenados', async () => {
    for (const cookie of [lectorCookie, adminCookie]) {
      const response = await api('/plans', { cookie });
      expect(response.status).toBe(200);
      const { items } = PlansListResponseSchema.parse(await response.json());
      const ent = items.find((p) => p.id === PLAN_SEED.ENT);
      expect(ent?.tramos.map((t) => t.id)).toEqual([TIER_SEED.T1, TIER_SEED.T2, TIER_SEED.T3, TIER_SEED.T4]);
      expect(ent?.tramos[3]?.umbralMaximoCents).toBeNull();
      expect(items.find((p) => p.id === PLAN_SEED.LEG)?.vigente).toBe(false);
    }
    const vigentes = PlansListResponseSchema.parse(await (await api('/plans?vigente=true', { cookie: lectorCookie })).json()).items;
    expect(vigentes.every((p) => p.vigente)).toBe(true);
    expect(vigentes.some((p) => p.id === PLAN_SEED.LEG)).toBe(false);
    const detail = await api(`/plans/${PLAN_SEED.ENT}`, { cookie: lectorCookie });
    expect(detail.status).toBe(200);
    expect(PlanResponseSchema.parse(await detail.json()).plan.suscripcionesVivasCount).toBeGreaterThanOrEqual(1);
    await expectError(await api('/plans/00000000-0000-4000-8000-0000000000ff', { cookie: lectorCookie }), 404);
    expect((await api('/plans')).status).toBe(401);
  });
});

describe('RBAC estricto de escritura (FR-47, A-08)', () => {
  it('LECTOR y ADMINISTRADOR reciben 403 + AUTHZ_DENIED en toda escritura; SUPERADMINISTRADOR opera', async () => {
    const plan = await createPlan(superCookie, { tramos: CONTIGUOUS_TIERS.slice(0, 1) });
    const tierId = plan.tramos[0]?.id ?? '';
    const attempts: Array<{ path: string; method: string; body: unknown }> = [
      { path: '/plans', method: 'POST', body: { codigo: 'HACK-1', nombre: 'Plan no autorizado', tarifaEstandarCents: 100 } },
      { path: `/plans/${plan.id}`, method: 'PATCH', body: { nombre: 'Intento', version: plan.version } },
      { path: `/plans/${plan.id}/deprecate`, method: 'POST', body: { version: plan.version, motivo: 'Intento de descatalogar' } },
      { path: `/plans/${plan.id}/tiers`, method: 'POST', body: CONTIGUOUS_TIERS[1] },
      { path: `/plans/${plan.id}/tiers/${tierId}`, method: 'PATCH', body: { tarifaAplicableCents: 1 } },
      { path: `/plans/${plan.id}/tiers/${tierId}/deactivate`, method: 'POST', body: { motivo: 'Intento de desactivar' } },
    ];
    for (const [cookie, actorId] of [
      [lectorCookie, SEED_IDS.LECTOR],
      [adminCookie, SEED_IDS.ADMIN],
    ] as const) {
      for (const attempt of attempts) {
        const extra = await expectForbiddenAudited(await api(attempt.path, { method: attempt.method, body: attempt.body, cookie }), actorId);
        expect(extra).toMatchObject({ permisoRequerido: 'plans.manage' });
      }
    }
    // Nada cambió.
    const after = PlanResponseSchema.parse(await (await api(`/plans/${plan.id}`, { cookie: superCookie })).json()).plan;
    expect(after).toMatchObject({ version: 1, vigente: true, nombre: plan.nombre });
    expect(after.tramos).toHaveLength(1);
  });

  it('crea un plan con tramos contiguos (201), rechaza código duplicado (409) y tramos solapados (422)', async () => {
    const plan = await createPlan(superCookie, { tramos: CONTIGUOUS_TIERS });
    expect(plan.tramos.map((t) => [t.orden, t.umbralMinimoCents, t.umbralMaximoCents])).toEqual([
      [1, 0, 10_000_000],
      [2, 10_000_001, 50_000_000],
      [3, 50_000_001, null],
    ]);

    const dup = await api('/plans', {
      method: 'POST',
      cookie: superCookie,
      body: { codigo: plan.codigo.toLowerCase(), nombre: 'Duplicado', tarifaEstandarCents: 100 },
    });
    expect((await expectError(dup, 409)).details).toMatchObject({ conflictType: 'DUPLICATE_PLAN_CODE' });

    const overlapping = await api('/plans', {
      method: 'POST',
      cookie: superCookie,
      body: {
        codigo: `OVL-${Date.now().toString(36)}`,
        nombre: 'Tramos solapados',
        tarifaEstandarCents: 100,
        tramos: [
          { nombre: 'Tramo A', umbralMinimoCents: 0, umbralMaximoCents: 10_000_000, tarifaAplicableCents: 1 },
          { nombre: 'Tramo B', umbralMinimoCents: 10_000_000, umbralMaximoCents: 20_000_000, tarifaAplicableCents: 2 },
        ],
      },
    });
    expect((await expectError(overlapping, 422)).details).toMatchObject({ rule: 'TRAMO_OVERLAP' });

    const addOverlap = await api(`/plans/${plan.id}/tiers`, {
      method: 'POST',
      cookie: superCookie,
      body: { nombre: 'Solapado', umbralMinimoCents: 60_000_000, umbralMaximoCents: null, tarifaAplicableCents: 1 },
    });
    const error = await expectError(addOverlap, 422);
    expect(error.details).toMatchObject({ rule: 'TRAMO_OVERLAP', conflictingTierId: plan.tramos[2]?.id });

    const badRange = await api('/plans', {
      method: 'POST',
      cookie: superCookie,
      body: { codigo: 'RANGO-MAL', nombre: 'Rango', tarifaEstandarCents: 100, tramos: [{ nombre: 'Tramo X', umbralMinimoCents: 10, umbralMaximoCents: 10, tarifaAplicableCents: 1 }] },
    });
    await expectError(badRange, 400);
  });

  it('gestiona tramos: añadir contiguo, editar, desactivar (sin borrado físico) y 422 si ya estaba inactivo', async () => {
    const plan = await createPlan(superCookie, { tramos: CONTIGUOUS_TIERS.slice(0, 2) });
    const added = await api(`/plans/${plan.id}/tiers`, { method: 'POST', cookie: superCookie, body: CONTIGUOUS_TIERS[2] });
    expect(added.status).toBe(201);
    const tier = TierResponseSchema.parse(await added.json()).tier;
    expect(tier.orden).toBe(3);

    const edited = await api(`/plans/${plan.id}/tiers/${tier.id}`, { method: 'PATCH', cookie: superCookie, body: { tarifaAplicableCents: 75_000 } });
    expect(edited.status).toBe(200);
    expect(TierResponseSchema.parse(await edited.json()).tier.tarifaAplicableCents).toBe(75_000);

    const overlapEdit = await api(`/plans/${plan.id}/tiers/${tier.id}`, { method: 'PATCH', cookie: superCookie, body: { umbralMinimoCents: 40_000_000 } });
    expect((await expectError(overlapEdit, 422)).details).toMatchObject({ rule: 'TRAMO_OVERLAP' });

    const deactivate = await api(`/plans/${plan.id}/tiers/${tier.id}/deactivate`, { method: 'POST', cookie: superCookie, body: { motivo: 'Tramo obsoleto' } });
    expect(deactivate.status).toBe(200);
    expect(TierResponseSchema.parse(await deactivate.json()).tier.activo).toBe(false);
    await expectError(await api(`/plans/${plan.id}/tiers/${tier.id}/deactivate`, { method: 'POST', cookie: superCookie, body: { motivo: 'Otra vez' } }), 422);

    // Un tramo inactivo deja de participar en la regla de no solapamiento.
    const reuse = await api(`/plans/${plan.id}/tiers`, { method: 'POST', cookie: superCookie, body: CONTIGUOUS_TIERS[2] });
    expect(reuse.status).toBe(201);
    const full = PlanResponseSchema.parse(await (await api(`/plans/${plan.id}`, { cookie: superCookie })).json()).plan;
    expect(full.tramos).toHaveLength(4);
    await expectError(await api(`/plans/${PLAN_SEED.BASE}/tiers/${tier.id}`, { method: 'PATCH', cookie: superCookie, body: { orden: 2 } }), 404);
  });
});

describe('Concurrencia optimista y auditoría', () => {
  it('PATCH con versión obsoleta → 409 Conflict y descatalogar dos veces → 422', async () => {
    const plan = await createPlan(superCookie);
    const first = await api(`/plans/${plan.id}`, { method: 'PATCH', cookie: superCookie, body: { nombre: 'Plan renombrado', version: 1 } });
    expect(first.status).toBe(200);
    expect(PlanResponseSchema.parse(await first.json()).plan.version).toBe(2);
    const stale = await api(`/plans/${plan.id}`, { method: 'PATCH', cookie: superCookie, body: { nombre: 'Colisión', version: 1 } });
    expect((await expectError(stale, 409)).details).toMatchObject({ conflictType: 'VERSION_MISMATCH', currentVersion: 2 });

    await expectError(await api(`/plans/${plan.id}/deprecate`, { method: 'POST', cookie: superCookie, body: { version: 1, motivo: 'Versión vieja' } }), 409);
    const deprecated = await api(`/plans/${plan.id}/deprecate`, { method: 'POST', cookie: superCookie, body: { version: 2, motivo: 'Fin de catálogo' } });
    expect(deprecated.status).toBe(200);
    await expectError(await api(`/plans/${plan.id}/deprecate`, { method: 'POST', cookie: superCookie, body: { version: 3, motivo: 'Fin de catálogo' } }), 422);
  });

  it('registra PLAN_CREATED, PLAN_UPDATED, PLAN_DEPRECATED, TIER_CREATED, TIER_UPDATED y TIER_DEACTIVATED', async () => {
    const createResponse = await api('/plans', {
      method: 'POST',
      cookie: superCookie,
      body: { codigo: `AUD-${Date.now().toString(36)}`, nombre: 'Plan auditado', tarifaEstandarCents: 5000, tramos: CONTIGUOUS_TIERS.slice(0, 1) },
    });
    expect(createResponse.status).toBe(201);
    const plan = PlanResponseSchema.parse(await createResponse.clone().json()).plan;
    expect((await auditByRequest(createResponse.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['PLAN_CREATED']);

    const tierResponse = await api(`/plans/${plan.id}/tiers`, { method: 'POST', cookie: superCookie, body: CONTIGUOUS_TIERS[1] });
    const tier = TierResponseSchema.parse(await tierResponse.json()).tier;
    await api(`/plans/${plan.id}/tiers/${tier.id}`, { method: 'PATCH', cookie: superCookie, body: { nombre: 'Tramo renombrado' } });
    await api(`/plans/${plan.id}/tiers/${tier.id}/deactivate`, { method: 'POST', cookie: superCookie, body: { motivo: 'Desactivado en test' } });
    await api(`/plans/${plan.id}`, { method: 'PATCH', cookie: superCookie, body: { tarifaEstandarCents: 6000, version: 1 } });
    await api(`/plans/${plan.id}/deprecate`, { method: 'POST', cookie: superCookie, body: { version: 2, motivo: 'Descatalogado en test' } });

    for (const accion of ['PLAN_CREATED', 'PLAN_UPDATED', 'PLAN_DEPRECATED']) {
      const rows = await auditFor(accion, plan.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ actor_usuario_id: SEED_IDS.SUPERADMIN, entidad_afectada: 'PlanTarifario' });
    }
    for (const accion of ['TIER_CREATED', 'TIER_UPDATED', 'TIER_DEACTIVATED']) {
      const rows = await auditFor(accion, tier.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.entidad_afectada).toBe('TramoAnual');
    }
    const updated = JSON.parse((await auditFor('PLAN_UPDATED', plan.id))[0]?.valor_nuevo ?? '{}') as Record<string, unknown>;
    expect(updated).toMatchObject({ tarifaEstandarCents: 6000, suscripcionesAfectadas: 0 });
    expect((await auditFor('PLAN_DEPRECATED', plan.id))[0]?.motivo).toBe('Descatalogado en test');
  });
});

describe('Aislamiento del histórico (NFR-33, RB-30)', () => {
  it('editar tarifa/tramo y descatalogar el plan no altera suscripciones existentes ni su histórico; bloquea nuevas altas (422)', async () => {
    const plan = await createPlan(superCookie, { tarifaEstandarCents: 20_000, tramos: CONTIGUOUS_TIERS });
    const tierId = plan.tramos[1]?.id ?? '';
    const client = await createActiveClient(adminCookie);
    const sub = await createSubscription(adminCookie, client.id, { planTarifarioId: plan.id, tramoAnualId: tierId, activarInmediatamente: true });
    expect(sub.tarifaAcordadaCents).toBe(40_000);
    const rowBefore = await subscriptionRow(sub.id);
    const historyBefore = await historyRows(sub.id);

    await api(`/plans/${plan.id}`, { method: 'PATCH', cookie: superCookie, body: { tarifaEstandarCents: 99_000, version: plan.version } });
    await api(`/plans/${plan.id}/tiers/${tierId}`, { method: 'PATCH', cookie: superCookie, body: { tarifaAplicableCents: 88_000 } });
    const deprecate = await api(`/plans/${plan.id}/deprecate`, { method: 'POST', cookie: superCookie, body: { version: plan.version + 1, motivo: 'Fin de comercialización' } });
    expect(deprecate.status).toBe(200);
    expect(PlanResponseSchema.parse(await deprecate.json()).plan.suscripcionesVivasCount).toBe(1);

    expect(await subscriptionRow(sub.id)).toEqual(rowBefore);
    expect(await historyRows(sub.id)).toEqual(historyBefore);
    const detail = await getSubscription(adminCookie, sub.id);
    expect(detail).toMatchObject({ estado: 'ACTIVA', tarifaAcordadaCents: 40_000, prorrateoInicialCents: sub.prorrateoInicialCents });
    expect(detail.plan.vigente).toBe(false);

    const other = await createActiveClient(adminCookie);
    const blocked = await api('/subscriptions', { method: 'POST', cookie: adminCookie, body: subscriptionBody(other.id, { planTarifarioId: plan.id }) });
    expect((await expectError(blocked, 422)).details).toMatchObject({ rule: 'PLAN_DEPRECATED' });
    const legacy = await api('/subscriptions', { method: 'POST', cookie: adminCookie, body: subscriptionBody(other.id, { planTarifarioId: PLAN_SEED.LEG }) });
    await expectError(legacy, 422);
  });
});
