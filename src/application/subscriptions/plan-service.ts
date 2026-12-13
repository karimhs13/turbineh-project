import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { assertNoTierOverlap, assertTierRange, assertTierSetHasNoOverlap } from '../../domain/subscriptions/tier-rules';
import { nowUtcIso } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import type {
  CreatePlanRequest,
  CreateTierInput,
  DeactivateTierRequest,
  DeprecatePlanRequest,
  PlansListQuery,
  PlanTarifarioPublic,
  TramoAnualPublic,
  UpdatePlanRequest,
  UpdateTierRequest,
} from '../../shared/schemas/plans';
import { versionConflict } from '../clients/shared';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import type { IPlanRepository, PlanChanges, PlanRecord, TierChanges, TierRecord } from './ports';

/**
 * Sujeto real del Proxy para el catálogo de planes tarifarios y tramos anuales (FR-47, NFR-33, RB-30, A-08).
 * No decide permisos (solo `SUPERADMINISTRADOR` escribe: lo garantiza `AuthorizationServiceProxy`), pero sí
 * todas las reglas de integridad: código único, versión, no solapamiento de tramos y auditoría.
 * Ninguna operación de este servicio modifica suscripciones ni su histórico de tarifas.
 */
export interface IPlanManagementService {
  listPlans(query: PlansListQuery): Promise<PlanTarifarioPublic[]>;
  getPlan(id: string): Promise<PlanTarifarioPublic>;
  createPlan(actor: AuthenticatedActor, input: CreatePlanRequest, ctx: RequestContext): Promise<PlanTarifarioPublic>;
  updatePlan(actor: AuthenticatedActor, id: string, input: UpdatePlanRequest, ctx: RequestContext): Promise<PlanTarifarioPublic>;
  deprecatePlan(actor: AuthenticatedActor, id: string, input: DeprecatePlanRequest, ctx: RequestContext): Promise<PlanTarifarioPublic>;
  addTier(actor: AuthenticatedActor, planId: string, input: CreateTierInput, ctx: RequestContext): Promise<TramoAnualPublic>;
  updateTier(actor: AuthenticatedActor, planId: string, tierId: string, input: UpdateTierRequest, ctx: RequestContext): Promise<TramoAnualPublic>;
  deactivateTier(actor: AuthenticatedActor, planId: string, tierId: string, input: DeactivateTierRequest, ctx: RequestContext): Promise<TramoAnualPublic>;
}

export const PLAN_MESSAGES = {
  NOT_FOUND: 'El plan tarifario solicitado no existe.',
  TIER_NOT_FOUND: 'El tramo anual solicitado no existe en este plan.',
  DUPLICATE_CODE: 'Ya existe un plan tarifario con ese código.',
  ALREADY_DEPRECATED: 'El plan tarifario ya está descatalogado.',
  TIER_ALREADY_INACTIVE: 'El tramo anual ya está desactivado.',
} as const;

export interface PlanManagementServiceDeps {
  plans: IPlanRepository;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

export function toTierPublic(tier: TierRecord): TramoAnualPublic {
  return {
    id: tier.id,
    planTarifarioId: tier.planTarifarioId,
    nombre: tier.nombre,
    umbralMinimoCents: tier.umbralMinimoCents,
    umbralMaximoCents: tier.umbralMaximoCents,
    tarifaAplicableCents: tier.tarifaAplicableCents,
    orden: tier.orden,
    activo: tier.activo,
    createdAt: tier.createdAt,
    updatedAt: tier.updatedAt,
  };
}

function planSnapshot(plan: PlanRecord) {
  return {
    codigo: plan.codigo,
    nombre: plan.nombre,
    descripcion: plan.descripcion,
    periodicidadBase: plan.periodicidadBase,
    tarifaEstandarCents: plan.tarifaEstandarCents,
    divisa: plan.divisa,
    vigente: plan.vigente,
    version: plan.version,
  };
}

function tierSnapshot(tier: TierRecord) {
  return {
    planTarifarioId: tier.planTarifarioId,
    nombre: tier.nombre,
    umbralMinimoCents: tier.umbralMinimoCents,
    umbralMaximoCents: tier.umbralMaximoCents,
    tarifaAplicableCents: tier.tarifaAplicableCents,
    orden: tier.orden,
    activo: tier.activo,
  };
}

function definedEntries<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export class PlanManagementService implements IPlanManagementService {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: PlanManagementServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  private async toPublic(plans: readonly PlanRecord[]): Promise<PlanTarifarioPublic[]> {
    const ids = plans.map((p) => p.id);
    const [tiers, counts] = await Promise.all([this.deps.plans.listTiers(ids), this.deps.plans.countLiveSubscriptions(ids)]);
    return plans.map((plan) => ({
      id: plan.id,
      codigo: plan.codigo,
      nombre: plan.nombre,
      descripcion: plan.descripcion,
      periodicidadBase: plan.periodicidadBase,
      tarifaEstandarCents: plan.tarifaEstandarCents,
      divisa: plan.divisa,
      vigente: plan.vigente,
      creadoPorUsuarioId: plan.creadoPorUsuarioId,
      version: plan.version,
      createdAt: plan.createdAt,
      updatedAt: plan.updatedAt,
      tramos: tiers.filter((t) => t.planTarifarioId === plan.id).map(toTierPublic),
      suscripcionesVivasCount: counts.get(plan.id) ?? 0,
    }));
  }

  private async loadPlan(id: string): Promise<PlanRecord> {
    const plan = await this.deps.plans.findById(id);
    if (plan === null) throw new NotFoundError(PLAN_MESSAGES.NOT_FOUND);
    return plan;
  }

  private async loadTier(planId: string, tierId: string): Promise<TierRecord> {
    const tier = await this.deps.plans.findTier(tierId);
    if (tier === null || tier.planTarifarioId !== planId) throw new NotFoundError(PLAN_MESSAGES.TIER_NOT_FOUND);
    return tier;
  }

  private async conflictOrNotFound(id: string): Promise<never> {
    const current = await this.deps.plans.findById(id);
    if (current === null) throw new NotFoundError(PLAN_MESSAGES.NOT_FOUND);
    throw versionConflict(current.version);
  }

  private async onePublic(plan: PlanRecord): Promise<PlanTarifarioPublic> {
    const [result] = await this.toPublic([plan]);
    if (result === undefined) throw new NotFoundError(PLAN_MESSAGES.NOT_FOUND);
    return result;
  }

  /* --------------------------------------------- Lectura --------------------------------------------- */

  async listPlans(query: PlansListQuery): Promise<PlanTarifarioPublic[]> {
    const plans = await this.deps.plans.list({
      vigente: query.vigente === undefined ? undefined : query.vigente === 'true',
      q: query.q !== undefined && query.q.length > 0 ? query.q : undefined,
    });
    return this.toPublic(plans);
  }

  async getPlan(id: string): Promise<PlanTarifarioPublic> {
    return this.onePublic(await this.loadPlan(id));
  }

  /* ---------------------------------------------- Planes ---------------------------------------------- */

  async createPlan(actor: AuthenticatedActor, input: CreatePlanRequest, ctx: RequestContext): Promise<PlanTarifarioPublic> {
    const now = nowUtcIso(this.clock);
    const plan: PlanRecord = {
      id: this.newId(),
      codigo: input.codigo,
      nombre: input.nombre,
      descripcion: input.descripcion ?? null,
      periodicidadBase: input.periodicidadBase,
      tarifaEstandarCents: input.tarifaEstandarCents,
      divisa: input.divisa,
      vigente: true,
      creadoPorUsuarioId: actor.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    const tiers: TierRecord[] = (input.tramos ?? []).map((t, index) => ({
      id: this.newId(),
      planTarifarioId: plan.id,
      nombre: t.nombre,
      umbralMinimoCents: t.umbralMinimoCents,
      umbralMaximoCents: t.umbralMaximoCents,
      tarifaAplicableCents: t.tarifaAplicableCents,
      orden: t.orden ?? index + 1,
      activo: true,
      createdAt: now,
      updatedAt: now,
    }));
    assertTierSetHasNoOverlap(tiers);

    const result = await this.deps.plans.insert(plan, tiers);
    if (!result.ok) {
      throw new ConflictError(PLAN_MESSAGES.DUPLICATE_CODE, { details: { conflictType: 'DUPLICATE_PLAN_CODE', codigo: plan.codigo } });
    }
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.PLAN_CREATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PLAN_TARIFARIO, id: plan.id },
      after: { ...planSnapshot(plan), tramos: tiers.map((t) => ({ id: t.id, ...tierSnapshot(t) })) },
      context: toEventContext(ctx),
    });
    return this.onePublic(plan);
  }

  async updatePlan(actor: AuthenticatedActor, id: string, input: UpdatePlanRequest, ctx: RequestContext): Promise<PlanTarifarioPublic> {
    const current = await this.loadPlan(id);
    if (current.version !== input.version) throw versionConflict(current.version);
    const { version: _version, ...rest } = input;
    const changes = definedEntries(rest) as PlanChanges;
    const now = nowUtcIso(this.clock);
    const updated = await this.deps.plans.update(id, input.version, changes, now);
    if (updated === null) return this.conflictOrNotFound(id);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.PLAN_UPDATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PLAN_TARIFARIO, id },
      before: planSnapshot(current),
      after: { ...planSnapshot(updated), suscripcionesAfectadas: 0 },
      motivo: 'Los cambios del plan no alteran suscripciones vigentes ni su histórico (NFR-33).',
      context: toEventContext(ctx),
    });
    return this.onePublic(updated);
  }

  async deprecatePlan(actor: AuthenticatedActor, id: string, input: DeprecatePlanRequest, ctx: RequestContext): Promise<PlanTarifarioPublic> {
    const current = await this.loadPlan(id);
    if (current.version !== input.version) throw versionConflict(current.version);
    if (!current.vigente) {
      throw new UnprocessableEntityError(PLAN_MESSAGES.ALREADY_DEPRECATED, { details: { rule: 'PLAN_ALREADY_DEPRECATED' } });
    }
    const now = nowUtcIso(this.clock);
    const updated = await this.deps.plans.deprecate(id, input.version, now);
    if (updated === null) return this.conflictOrNotFound(id);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.PLAN_DEPRECATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PLAN_TARIFARIO, id },
      before: { vigente: true, version: current.version },
      after: { vigente: false, version: updated.version },
      motivo: input.motivo,
      context: toEventContext(ctx),
    });
    return this.onePublic(updated);
  }

  /* ---------------------------------------------- Tramos ---------------------------------------------- */

  async addTier(actor: AuthenticatedActor, planId: string, input: CreateTierInput, ctx: RequestContext): Promise<TramoAnualPublic> {
    await this.loadPlan(planId);
    const existing = await this.deps.plans.listTiers([planId]);
    const now = nowUtcIso(this.clock);
    const tier: TierRecord = {
      id: this.newId(),
      planTarifarioId: planId,
      nombre: input.nombre,
      umbralMinimoCents: input.umbralMinimoCents,
      umbralMaximoCents: input.umbralMaximoCents,
      tarifaAplicableCents: input.tarifaAplicableCents,
      orden: input.orden ?? existing.reduce((max, t) => Math.max(max, t.orden), 0) + 1,
      activo: true,
      createdAt: now,
      updatedAt: now,
    };
    assertNoTierOverlap(tier, existing);
    await this.deps.plans.insertTier(tier);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.TIER_CREATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.TRAMO_ANUAL, id: tier.id },
      after: tierSnapshot(tier),
      context: toEventContext(ctx),
    });
    return toTierPublic(tier);
  }

  async updateTier(
    actor: AuthenticatedActor,
    planId: string,
    tierId: string,
    input: UpdateTierRequest,
    ctx: RequestContext,
  ): Promise<TramoAnualPublic> {
    await this.loadPlan(planId);
    const current = await this.loadTier(planId, tierId);
    const changes = definedEntries(input) as TierChanges;
    const candidate = { ...current, ...changes };
    // Solo los tramos activos participan en la regla de no solapamiento.
    if (current.activo) assertNoTierOverlap(candidate, await this.deps.plans.listTiers([planId]));
    else assertTierRange(candidate);
    const now = nowUtcIso(this.clock);
    const updated = await this.deps.plans.updateTier(tierId, changes, now);
    if (updated === null) throw new NotFoundError(PLAN_MESSAGES.TIER_NOT_FOUND);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.TIER_UPDATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.TRAMO_ANUAL, id: tierId },
      before: tierSnapshot(current),
      after: tierSnapshot(updated),
      motivo: 'Los cambios del tramo no alteran suscripciones vigentes ni su histórico (NFR-33).',
      context: toEventContext(ctx),
    });
    return toTierPublic(updated);
  }

  async deactivateTier(
    actor: AuthenticatedActor,
    planId: string,
    tierId: string,
    input: DeactivateTierRequest,
    ctx: RequestContext,
  ): Promise<TramoAnualPublic> {
    await this.loadPlan(planId);
    const current = await this.loadTier(planId, tierId);
    if (!current.activo) {
      throw new UnprocessableEntityError(PLAN_MESSAGES.TIER_ALREADY_INACTIVE, { details: { rule: 'TIER_ALREADY_INACTIVE' } });
    }
    const now = nowUtcIso(this.clock);
    const updated = await this.deps.plans.deactivateTier(tierId, now);
    if (updated === null) {
      throw new UnprocessableEntityError(PLAN_MESSAGES.TIER_ALREADY_INACTIVE, { details: { rule: 'TIER_ALREADY_INACTIVE' } });
    }
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.TIER_DEACTIVATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.TRAMO_ANUAL, id: tierId },
      before: { activo: true },
      after: { activo: false },
      motivo: input.motivo,
      context: toEventContext(ctx),
    });
    return toTierPublic(updated);
  }
}
