import { evaluateClientBillingReadiness, type ClientBillingReadiness } from '../../domain/clients/client-state';
import type { AccessControlService } from '../../domain/security/access-control';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, type AuditAction } from '../../domain/security/audit-actions';
import { PERMISOS } from '../../domain/security/roles';
import { ProrrateoStrategyRegistry, type ProrrateoResult } from '../../domain/subscriptions/prorrateo-strategy';
import {
  calcularDiferencia,
  DIAS_REVISION_ANUAL,
  diasDesdeUltimaRevision,
  esElegibleRevisionAnual,
} from '../../domain/subscriptions/proposal-rules';
import { assertClientePermiteAltaSuscripcion, Suscripcion } from '../../domain/subscriptions/suscripcion';
import type { ClienteActivacionInfo, SuscripcionAccion, SuscripcionTransitionOutcome } from '../../domain/subscriptions/suscripcion-state';
import { resolverTramoPorVolumen } from '../../domain/subscriptions/tier-rules';
import { addDaysBusinessDate, nowUtcIso, parseBusinessDate, toBusinessDate, type BusinessDate } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import { cents, formatMoney } from '../../shared/money';
import { buildPaginationMeta, type PaginationMeta } from '../../shared/schemas/common';
import type {
  ActivateSubscriptionRequest,
  CancelSubscriptionRequest,
  CreateSubscriptionRequest,
  EvaluateTierRequest,
  FinalizeSubscriptionRequest,
  PauseSubscriptionRequest,
  ProrationPreviewRequest,
  ProrrateoResultDto,
  ResumeSubscriptionRequest,
  SubscriptionDetail,
  SubscriptionSummary,
  TierEvaluation,
  TierReviewItem,
  TierReviewsListQuery,
  SubscriptionsListQuery,
  UpdateSubscriptionRequest,
} from '../../shared/schemas/subscriptions';
import { readinessContacts } from '../clients/client-service';
import type { AccessScopeFilter, ClientAggregate, IClientPortfolioResolver, IClientRepository, IContactRepository, IDelegationRepository } from '../clients/ports';
import { ScopeEvaluator, versionConflict, VIA_TO_DTO } from '../clients/shared';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, type AuthenticatedActor, type RequestContext } from '../security/types';
import { toTierPublic } from './plan-service';
import { eventContextOf, prorrateoChanges, toHistoryPublic, toProposalPublic, toProrrateoDto, toSuscripcionEntity } from './mappers';
import type {
  HistoryRecord,
  IPlanRepository,
  IPriceProposalRepository,
  ISubscriptionRepository,
  SubscriptionChanges,
  SubscriptionRecord,
  SubscriptionView,
  UpdateSubscriptionOptions,
} from './ports';

export interface SubscriptionsPage {
  items: SubscriptionSummary[];
  pagination: PaginationMeta;
  reactivacionesPendientes: number;
}

export interface TierReviewsPage {
  items: TierReviewItem[];
  pagination: PaginationMeta;
}

/**
 * Sujeto real del Proxy para suscripciones (FR-05, FR-06, FR-12, FR-44, FR-52, FR-53, FR-54, FR-74).
 * No decide permisos ni cartera (`AuthorizationServiceProxy`), pero sí todas las reglas de negocio: el
 * prorrateo se delega en `IProrrateoStrategy` (Strategy) y todas las transiciones en `Suscripcion` (State).
 */
export interface ISubscriptionManagementService {
  previewProration(input: ProrationPreviewRequest): ProrrateoResultDto;
  listSubscriptions(actor: AuthenticatedActor, query: SubscriptionsListQuery, scope: AccessScopeFilter, ctx: RequestContext | null): Promise<SubscriptionsPage>;
  getSubscription(actor: AuthenticatedActor, id: string, ctx: RequestContext | null): Promise<SubscriptionDetail>;
  createSubscription(actor: AuthenticatedActor, input: CreateSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail>;
  updateSubscription(actor: AuthenticatedActor, id: string, input: UpdateSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail>;
  activateSubscription(actor: AuthenticatedActor, id: string, input: ActivateSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail>;
  pauseSubscription(actor: AuthenticatedActor, id: string, input: PauseSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail>;
  resumeSubscription(actor: AuthenticatedActor, id: string, input: ResumeSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail>;
  cancelSubscription(actor: AuthenticatedActor, id: string, input: CancelSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail>;
  finalizeSubscription(actor: AuthenticatedActor, id: string, input: FinalizeSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail>;
  listTierReviews(actor: AuthenticatedActor, query: TierReviewsListQuery, scope: AccessScopeFilter): Promise<TierReviewsPage>;
  evaluateTier(actor: AuthenticatedActor, id: string, input: EvaluateTierRequest): Promise<TierEvaluation>;
}

export const SUBSCRIPTION_MESSAGES = {
  NOT_FOUND: 'La suscripción solicitada no existe.',
  CLIENT_NOT_FOUND: 'El cliente solicitado no existe.',
  PLAN_NOT_FOUND: 'El plan tarifario seleccionado no existe.',
  PLAN_DEPRECATED: 'El plan tarifario está descatalogado: no admite nuevas suscripciones (las existentes se conservan).',
  TIER_INVALID: 'El tramo anual seleccionado no existe, no pertenece al plan o está desactivado.',
  DUPLICATE_LIVE: 'El cliente ya tiene una suscripción viva (pendiente, activa o suspendida) sobre este plan tarifario.',
  RESPONSABLE_NOT_FOUND: 'El usuario responsable indicado no existe.',
  RESPONSABLE_INACTIVE: 'El usuario responsable indicado no tiene una cuenta activa.',
  PLAN_WITHOUT_TIERS: 'El plan de esta suscripción no tiene tramos anuales activos que evaluar.',
  REACTIVATION_DUE: 'La fecha prevista de reactivación se ha alcanzado: la suscripción sigue SUSPENDIDA hasta una reanudación explícita (FR-54).',
} as const;

/** Acción de dominio → acción auditada (tabla de correspondencia, sin lógica de estado). */
const TRANSITION_AUDIT: Readonly<Record<SuscripcionAccion, AuditAction>> = {
  activar: AUDIT_ACTIONS.SUBSCRIPTION_ACTIVATED,
  pausar: AUDIT_ACTIONS.SUBSCRIPTION_PAUSED,
  reanudar: AUDIT_ACTIONS.SUBSCRIPTION_RESUMED,
  cancelar: AUDIT_ACTIONS.SUBSCRIPTION_CANCELLED,
  finalizar: AUDIT_ACTIONS.SUBSCRIPTION_FINALIZED,
  editar_condiciones: AUDIT_ACTIONS.SUBSCRIPTION_UPDATED,
  proponer_ajuste: AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_CREATED,
};

export interface SubscriptionManagementServiceDeps {
  subscriptions: ISubscriptionRepository;
  proposals: IPriceProposalRepository;
  plans: IPlanRepository;
  clients: IClientRepository;
  contacts: IContactRepository;
  portfolio: IClientPortfolioResolver;
  directory: Pick<IDelegationRepository, 'findUser'>;
  accessControl: AccessControlService;
  eventBus: IDomainEventBus;
  strategies?: ProrrateoStrategyRegistry;
  clock?: Clock;
  idGenerator?: () => string;
}

interface ClientBillingInfo {
  agg: ClientAggregate;
  readiness: ClientBillingReadiness;
}

function definedEntries<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Instantánea auditable de los campos contractuales de la suscripción. */
function subscriptionSnapshot(r: SubscriptionRecord) {
  return {
    estado: r.estado,
    clienteId: r.clienteId,
    planTarifarioId: r.planTarifarioId,
    tramoAnualId: r.tramoAnualId,
    responsableUsuarioId: r.responsableUsuarioId,
    fechaInicio: r.fechaInicio,
    fechaFin: r.fechaFin,
    fechaBajaEfectiva: r.fechaBajaEfectiva,
    fechaPausaInicio: r.fechaPausaInicio,
    fechaReactivacionPrevista: r.fechaReactivacionPrevista,
    tarifaAcordadaCents: r.tarifaAcordadaCents,
    divisa: r.divisa,
    condicionesPagoDias: r.condicionesPagoDias,
    condicionesPago: r.condicionesPago,
    enlaceContrato: r.enlaceContrato,
    estrategiaProrrateo: r.estrategiaProrrateo,
    prorrateoInicialCents: r.prorrateoInicialCents,
    conservaRecobroPendiente: r.conservaRecobroPendiente,
    version: r.version,
  };
}

export class SubscriptionManagementService implements ISubscriptionManagementService {
  private readonly clock: Clock;
  private readonly newId: () => string;
  private readonly strategies: ProrrateoStrategyRegistry;

  constructor(private readonly deps: SubscriptionManagementServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
    this.strategies = deps.strategies ?? new ProrrateoStrategyRegistry();
  }

  private today(): BusinessDate {
    return toBusinessDate(nowUtcIso(this.clock));
  }

  /** Patrón Strategy: la estrategia se resuelve por código en el registro, sin condicionales. */
  private prorrateo(estrategia: string, tarifaMensualCents: number, fechaInicio: BusinessDate, divisa: string): ProrrateoResult {
    return this.strategies.get(estrategia).calcular({ tarifaMensualCents: cents(tarifaMensualCents), fechaInicio, divisa });
  }

  private async loadView(id: string): Promise<SubscriptionView> {
    const view = await this.deps.subscriptions.findView(id);
    if (view === null) throw new NotFoundError(SUBSCRIPTION_MESSAGES.NOT_FOUND);
    return view;
  }

  private async conflictOrNotFound(id: string): Promise<never> {
    const current = await this.deps.subscriptions.findById(id);
    if (current === null) throw new NotFoundError(SUBSCRIPTION_MESSAGES.NOT_FOUND);
    throw versionConflict(current.version);
  }

  private async billingInfo(clienteId: string): Promise<ClientBillingInfo> {
    const [agg, links] = await Promise.all([this.deps.clients.findById(clienteId), this.deps.contacts.listLinksForClient(clienteId)]);
    if (agg === null) throw new NotFoundError(SUBSCRIPTION_MESSAGES.CLIENT_NOT_FOUND);
    return {
      agg,
      readiness: evaluateClientBillingReadiness({ estado: agg.cliente.estado, fiscal: agg.fiscal, contactos: readinessContacts(links) }),
    };
  }

  private activacionInfo(info: ClientBillingInfo): ClienteActivacionInfo {
    return { estado: info.agg.cliente.estado, readiness: info.readiness };
  }

  private async assertResponsable(usuarioId: string | null | undefined): Promise<void> {
    if (usuarioId === null || usuarioId === undefined) return;
    const user = await this.deps.directory.findUser(usuarioId);
    if (user === null) throw new UnprocessableEntityError(SUBSCRIPTION_MESSAGES.RESPONSABLE_NOT_FOUND, { details: { rule: 'RESPONSABLE' } });
    if (user.estadoCuenta !== 'ACTIVA') {
      throw new UnprocessableEntityError(SUBSCRIPTION_MESSAGES.RESPONSABLE_INACTIVE, { details: { rule: 'RESPONSABLE' } });
    }
  }

  private evaluator(actor: AuthenticatedActor): Promise<ScopeEvaluator> {
    return ScopeEvaluator.create(actor, this.deps.accessControl, this.deps.portfolio, this.today());
  }

  private toSummary(view: SubscriptionView, entity: Suscripcion, today: BusinessDate, evaluator: ScopeEvaluator): SubscriptionSummary {
    const via = evaluator.via(view.clienteId, view.assignedUserId, PERMISOS.SUBSCRIPTIONS_READ_ALL);
    return {
      id: view.id,
      clienteId: view.clienteId,
      clienteNombre: view.clienteNombre,
      planTarifarioId: view.planTarifarioId,
      planCodigo: view.planCodigo,
      planNombre: view.planNombre,
      tramoAnualId: view.tramoAnualId,
      tramoNombre: view.tramoNombre,
      estado: entity.estado,
      fechaInicio: view.fechaInicio,
      fechaFin: view.fechaFin,
      fechaBajaEfectiva: view.fechaBajaEfectiva,
      fechaPausaInicio: view.fechaPausaInicio,
      fechaReactivacionPrevista: view.fechaReactivacionPrevista,
      tarifaAcordadaCents: view.tarifaAcordadaCents,
      divisa: view.divisa,
      prorrateoInicialCents: view.prorrateoInicialCents,
      responsable: view.responsable,
      reactivacionPendienteRevision: entity.tieneReactivacionPendiente(today),
      activacionFutura: entity.tieneActivacionFutura(today),
      accesoVia: via === null ? 'CARTERA' : VIA_TO_DTO[via],
      version: view.version,
      updatedAt: view.updatedAt,
    };
  }

  private async buildDetail(actor: AuthenticatedActor, view: SubscriptionView): Promise<SubscriptionDetail> {
    const today = this.today();
    const [billing, plan, tiers, history, proposals, evaluator] = await Promise.all([
      this.billingInfo(view.clienteId),
      this.deps.plans.findById(view.planTarifarioId),
      this.deps.plans.listTiers([view.planTarifarioId]),
      this.deps.subscriptions.listHistory(view.id),
      this.deps.proposals.listForSubscription(view.id),
      this.evaluator(actor),
    ]);
    if (plan === null) throw new NotFoundError(SUBSCRIPTION_MESSAGES.PLAN_NOT_FOUND);
    const entity = toSuscripcionEntity(view);
    const tieneTramosActivos = tiers.some((t) => t.activo);
    const tramo = view.tramoAnualId === null ? null : (tiers.find((t) => t.id === view.tramoAnualId) ?? null);
    return {
      ...this.toSummary(view, entity, today, evaluator),
      cliente: {
        id: billing.agg.cliente.id,
        nombre: billing.agg.cliente.nombre,
        estado: billing.agg.cliente.estado,
        divisa: billing.agg.fiscal?.divisa ?? null,
        billingReadiness: billing.readiness,
      },
      plan: {
        id: plan.id,
        codigo: plan.codigo,
        nombre: plan.nombre,
        vigente: plan.vigente,
        divisa: plan.divisa,
        tarifaEstandarCents: plan.tarifaEstandarCents,
        tieneTramosActivos,
      },
      tramo: tramo === null ? null : toTierPublic(tramo),
      motivoEstado: view.motivoEstado,
      motivoPausa: view.motivoPausa,
      avisoReactivacionEmitidoEn: view.avisoReactivacionEmitidoEn,
      condicionesPagoDias: view.condicionesPagoDias,
      condicionesPago: view.condicionesPago,
      enlaceContrato: view.enlaceContrato,
      conservaRecobroPendiente: view.conservaRecobroPendiente,
      ultimaRevisionTramoFecha: view.ultimaRevisionTramoFecha,
      prorrateo: {
        estrategia: view.estrategiaProrrateo,
        importeCents: view.prorrateoInicialCents,
        diasFacturados: view.prorrateoDiasFacturados,
        diasMes: view.prorrateoDiasMes,
        formula: view.prorrateoFormula,
      },
      operacionesPermitidas: entity.operacionesPermitidas(),
      elegibleFacturacionRecurrente: entity.esElegibleParaFacturacionRecurrente(today),
      elegibleRevisionAnual: esElegibleRevisionAnual(
        { estado: entity.estado, planTieneTramosActivos: tieneTramosActivos, ultimaRevisionTramoFecha: view.ultimaRevisionTramoFecha, fechaInicio: view.fechaInicio },
        today,
      ),
      historicoTarifas: history.map(toHistoryPublic),
      propuestasAjuste: proposals.map(toProposalPublic),
      creadoPorUsuarioId: view.creadoPorUsuarioId,
      createdAt: view.createdAt,
    };
  }

  /**
   * FR-54 — sincronización perezosa e idempotente: las pausas visibles cuya reactivación prevista ya llegó
   * reciben un único aviso `SUBSCRIPTION_REACTIVATION_DUE` y **siguen SUSPENDIDAS** (nunca se reanudan solas).
   */
  private async syncReactivationNotices(scope: AccessScopeFilter, ctx: RequestContext | null, subscriptionId?: string): Promise<void> {
    const now = nowUtcIso(this.clock);
    const marked = await this.deps.subscriptions.markReactivationNotices(scope, this.today(), now, subscriptionId);
    for (const record of marked) {
      await this.deps.eventBus.publish({
        type: AUDIT_ACTIONS.SUBSCRIPTION_REACTIVATION_DUE,
        occurredAt: now,
        actor: null,
        entity: { tipo: AUDIT_ENTITIES.SUSCRIPCION, id: record.id },
        after: {
          estado: record.estado,
          clienteId: record.clienteId,
          fechaReactivacionPrevista: record.fechaReactivacionPrevista,
          reactivacionPendienteRevision: true,
          reanudacionAutomatica: false,
        },
        motivo: SUBSCRIPTION_MESSAGES.REACTIVATION_DUE,
        context: eventContextOf(ctx),
      });
    }
  }

  /* --------------------------------------------- Lectura --------------------------------------------- */

  previewProration(input: ProrationPreviewRequest): ProrrateoResultDto {
    return toProrrateoDto(this.prorrateo(input.estrategia, input.tarifaMensualCents, parseBusinessDate(input.fechaInicio), input.divisa));
  }

  async listSubscriptions(
    actor: AuthenticatedActor,
    query: SubscriptionsListQuery,
    scope: AccessScopeFilter,
    ctx: RequestContext | null,
  ): Promise<SubscriptionsPage> {
    await this.syncReactivationNotices(scope, ctx);
    const today = this.today();
    const [{ items, total }, reactivacionesPendientes, evaluator] = await Promise.all([
      this.deps.subscriptions.list(
        {
          page: query.page,
          pageSize: query.pageSize,
          today,
          clienteId: query.clienteId,
          planTarifarioId: query.planTarifarioId,
          estado: query.estado,
          q: query.q !== undefined && query.q.length > 0 ? query.q : undefined,
          reactivacionPendiente: query.reactivacionPendiente === 'true' ? true : undefined,
          activacionFutura: query.activacionFutura === 'true' ? true : undefined,
        },
        scope,
      ),
      this.deps.subscriptions.countReactivationsDue(scope, today),
      this.evaluator(actor),
    ]);
    return {
      items: items.map((view) => this.toSummary(view, toSuscripcionEntity(view), today, evaluator)),
      pagination: buildPaginationMeta(query.page, query.pageSize, total),
      reactivacionesPendientes,
    };
  }

  async getSubscription(actor: AuthenticatedActor, id: string, ctx: RequestContext | null): Promise<SubscriptionDetail> {
    await this.loadView(id);
    await this.syncReactivationNotices({ mode: 'ALL' }, ctx, id);
    return this.buildDetail(actor, await this.loadView(id));
  }

  /* ---------------------------------------------- Alta ---------------------------------------------- */

  async createSubscription(actor: AuthenticatedActor, input: CreateSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    const plan = await this.deps.plans.findById(input.planTarifarioId);
    if (plan === null) throw new NotFoundError(SUBSCRIPTION_MESSAGES.PLAN_NOT_FOUND);
    if (!plan.vigente) {
      throw new UnprocessableEntityError(SUBSCRIPTION_MESSAGES.PLAN_DEPRECATED, { details: { rule: 'PLAN_DEPRECATED', planTarifarioId: plan.id } });
    }
    const billing = await this.billingInfo(input.clienteId);
    assertClientePermiteAltaSuscripcion(billing.agg.cliente.estado);

    let tramo = null;
    if (input.tramoAnualId !== undefined && input.tramoAnualId !== null) {
      tramo = await this.deps.plans.findTier(input.tramoAnualId);
      if (tramo === null || tramo.planTarifarioId !== plan.id || !tramo.activo) {
        throw new UnprocessableEntityError(SUBSCRIPTION_MESSAGES.TIER_INVALID, { details: { rule: 'TRAMO_INVALIDO' } });
      }
    }
    await this.assertResponsable(input.responsableUsuarioId);

    const today = this.today();
    const fechaInicio = parseBusinessDate(input.fechaInicio);
    const tarifa = input.tarifaAcordadaCents ?? tramo?.tarifaAplicableCents ?? plan.tarifaEstandarCents;
    const divisa = input.divisa ?? billing.agg.fiscal?.divisa ?? plan.divisa;
    const prorrateo = this.prorrateo(input.estrategiaProrrateo, tarifa, fechaInicio, divisa);

    const id = this.newId();
    // FR-53: toda alta nace PENDIENTE; solo se activa a través del patrón State (RB-04 + fecha de inicio).
    const entity = new Suscripcion({
      id,
      estado: 'PENDIENTE',
      fechaInicio,
      fechaFin: null,
      fechaBajaEfectiva: null,
      fechaPausaInicio: null,
      fechaReactivacionPrevista: null,
      motivoPausa: null,
      avisoReactivacionEmitidoEn: null,
      motivoEstado: null,
      conservaRecobroPendiente: true,
    });
    if (input.activarInmediatamente) {
      entity.activar({ today, cliente: this.activacionInfo(billing), adelantarFechaInicio: false, motivo: 'Activación inmediata en el alta' });
    }
    const state = entity.snapshot();

    const now = nowUtcIso(this.clock);
    const record: SubscriptionRecord = {
      id,
      clienteId: input.clienteId,
      planTarifarioId: plan.id,
      tramoAnualId: tramo?.id ?? null,
      responsableUsuarioId: input.responsableUsuarioId ?? null,
      fechaInicio,
      fechaFin: null,
      fechaBajaEfectiva: null,
      fechaPausaInicio: null,
      fechaReactivacionPrevista: null,
      motivoPausa: null,
      avisoReactivacionEmitidoEn: null,
      estado: state.estado,
      motivoEstado: state.motivoEstado,
      tarifaAcordadaCents: tarifa,
      divisa,
      condicionesPagoDias: input.condicionesPagoDias ?? null,
      condicionesPago: input.condicionesPago ?? null,
      estrategiaProrrateo: input.estrategiaProrrateo,
      ...prorrateoChanges(prorrateo),
      enlaceContrato: input.enlaceContrato ?? null,
      conservaRecobroPendiente: true,
      ultimaRevisionTramoFecha: null,
      creadoPorUsuarioId: actor.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    const history: HistoryRecord = {
      id: this.newId(),
      suscripcionId: id,
      tramoAnualId: record.tramoAnualId,
      fechaInicioVigencia: fechaInicio,
      fechaFinVigencia: null,
      importeTarifaCents: tarifa,
      divisa,
      motivoCambio: 'Tarifa inicial acordada en el alta de la suscripción',
      propuestaAjusteId: null,
      registradoPorUsuarioId: actor.id,
      createdAt: now,
    };
    const result = await this.deps.subscriptions.insertWithInitialHistory(record, history);
    if (!result.ok) {
      throw new ConflictError(SUBSCRIPTION_MESSAGES.DUPLICATE_LIVE, {
        details: { conflictType: 'DUPLICATE_LIVE_SUBSCRIPTION', clienteId: input.clienteId, planTarifarioId: plan.id },
      });
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.SUBSCRIPTION_CREATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.SUSCRIPCION, id },
      after: { ...subscriptionSnapshot(record), historicoTarifaInicialId: history.id, prorrateoFormula: record.prorrateoFormula },
      context: eventContextOf(ctx),
    });
    return this.buildDetail(actor, await this.loadView(id));
  }

  /* --------------------------------------------- Edición --------------------------------------------- */

  async updateSubscription(actor: AuthenticatedActor, id: string, input: UpdateSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    const current = await this.loadView(id);
    if (current.version !== input.version) throw versionConflict(current.version);
    const entity = toSuscripcionEntity(current);
    entity.assertPuedeEditar({ cambiaFechaInicio: input.fechaInicio !== undefined || input.estrategiaProrrateo !== undefined });
    await this.assertResponsable(input.responsableUsuarioId);

    const { version: _version, ...rest } = input;
    const changes = definedEntries(rest) as SubscriptionChanges;
    const options: UpdateSubscriptionOptions = {};
    const fechaInicio = input.fechaInicio === undefined ? current.fechaInicio : parseBusinessDate(input.fechaInicio);
    const estrategia = input.estrategiaProrrateo ?? current.estrategiaProrrateo;
    if (fechaInicio !== current.fechaInicio || estrategia !== current.estrategiaProrrateo) {
      Object.assign(changes, prorrateoChanges(this.prorrateo(estrategia, current.tarifaAcordadaCents, fechaInicio, current.divisa)));
      if (fechaInicio !== current.fechaInicio) options.syncInitialHistoryStart = fechaInicio;
    }

    const now = nowUtcIso(this.clock);
    const updated = await this.deps.subscriptions.update(id, input.version, changes, now, options);
    if (updated === null) return this.conflictOrNotFound(id);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.SUBSCRIPTION_UPDATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.SUSCRIPCION, id },
      before: subscriptionSnapshot(current),
      after: subscriptionSnapshot(updated),
      context: eventContextOf(ctx),
    });
    return this.buildDetail(actor, await this.loadView(id));
  }

  /* ------------------------------------- Transiciones (patrón State) ------------------------------------- */

  /**
   * Plantilla común de transición: versión → delegación en `Suscripcion` (State) → recalculo de prorrateo si
   * el estado lo pide → persistencia con concurrencia optimista → auditoría.
   */
  private async transition(
    actor: AuthenticatedActor,
    id: string,
    version: number,
    ctx: RequestContext,
    run: (entity: Suscripcion, current: SubscriptionView) => Promise<SuscripcionTransitionOutcome>,
  ): Promise<SubscriptionDetail> {
    const current = await this.loadView(id);
    if (current.version !== version) throw versionConflict(current.version);
    const entity = toSuscripcionEntity(current);
    const outcome = await run(entity, current);

    const changes: SubscriptionChanges = { ...outcome.cambios };
    const options: UpdateSubscriptionOptions = {};
    if (outcome.recalcularProrrateo) {
      Object.assign(changes, prorrateoChanges(this.prorrateo(current.estrategiaProrrateo, current.tarifaAcordadaCents, entity.fechaInicio, current.divisa)));
      options.syncInitialHistoryStart = entity.fechaInicio;
    }
    const now = nowUtcIso(this.clock);
    const updated = await this.deps.subscriptions.update(id, version, changes, now, options);
    if (updated === null) return this.conflictOrNotFound(id);

    await this.deps.eventBus.publish({
      type: TRANSITION_AUDIT[outcome.accion],
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.SUSCRIPCION, id },
      before: subscriptionSnapshot(current),
      after: {
        ...subscriptionSnapshot(updated),
        transicion: { from: outcome.from, to: outcome.to },
        prorrateoRecalculado: outcome.recalcularProrrateo,
        elegibleFacturacionRecurrente: entity.esElegibleParaFacturacionRecurrente(this.today()),
      },
      motivo: outcome.motivo,
      context: eventContextOf(ctx),
    });
    return this.buildDetail(actor, await this.loadView(id));
  }

  activateSubscription(actor: AuthenticatedActor, id: string, input: ActivateSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    return this.transition(actor, id, input.version, ctx, async (entity, current) =>
      entity.activar({
        today: this.today(),
        cliente: this.activacionInfo(await this.billingInfo(current.clienteId)),
        adelantarFechaInicio: input.adelantarFechaInicio,
        motivo: input.motivo,
      }),
    );
  }

  pauseSubscription(actor: AuthenticatedActor, id: string, input: PauseSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    return this.transition(actor, id, input.version, ctx, async (entity) =>
      entity.pausar({
        motivo: input.motivo,
        fechaPausaInicio: parseBusinessDate(input.fechaPausaInicio),
        fechaReactivacionPrevista: parseBusinessDate(input.fechaReactivacionPrevista),
      }),
    );
  }

  resumeSubscription(actor: AuthenticatedActor, id: string, input: ResumeSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    return this.transition(actor, id, input.version, ctx, async (entity, current) =>
      entity.reanudar({ today: this.today(), cliente: this.activacionInfo(await this.billingInfo(current.clienteId)), motivo: input.motivo }),
    );
  }

  cancelSubscription(actor: AuthenticatedActor, id: string, input: CancelSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    return this.transition(actor, id, input.version, ctx, async (entity) =>
      entity.cancelar({ motivo: input.motivo, fechaBajaEfectiva: parseBusinessDate(input.fechaBajaEfectiva) }),
    );
  }

  finalizeSubscription(actor: AuthenticatedActor, id: string, input: FinalizeSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    return this.transition(actor, id, input.version, ctx, async (entity) =>
      entity.finalizar({ motivo: input.motivo, fechaFin: parseBusinessDate(input.fechaFin) }),
    );
  }

  /* ---------------------------------- Revisión anual de tramos (FR-48) ---------------------------------- */

  async listTierReviews(actor: AuthenticatedActor, query: TierReviewsListQuery, scope: AccessScopeFilter): Promise<TierReviewsPage> {
    const today = this.today();
    const [{ items, total }, evaluator] = await Promise.all([
      this.deps.subscriptions.listTierReviews(
        { page: query.page, pageSize: query.pageSize, cutoff: addDaysBusinessDate(today, -DIAS_REVISION_ANUAL), soloElegibles: query.soloElegibles === 'true' },
        scope,
      ),
      this.evaluator(actor),
    ]);
    return {
      items: items.map((row) => {
        const via = evaluator.via(row.clienteId, row.assignedUserId, PERMISOS.SUBSCRIPTIONS_READ_ALL);
        return {
          suscripcionId: row.suscripcionId,
          clienteId: row.clienteId,
          clienteNombre: row.clienteNombre,
          planTarifarioId: row.planTarifarioId,
          planNombre: row.planNombre,
          tramoAnualId: row.tramoAnualId,
          tramoNombre: row.tramoNombre,
          tarifaAcordadaCents: row.tarifaAcordadaCents,
          divisa: row.divisa,
          fechaReferenciaRevision: row.ultimaRevisionTramoFecha ?? row.fechaInicio,
          diasDesdeUltimaRevision: diasDesdeUltimaRevision(row, today),
          elegible: esElegibleRevisionAnual(
            { estado: 'ACTIVA', planTieneTramosActivos: true, ultimaRevisionTramoFecha: row.ultimaRevisionTramoFecha, fechaInicio: row.fechaInicio },
            today,
          ),
          propuestasPendientes: row.propuestasPendientes,
          accesoVia: via === null ? 'CARTERA' : VIA_TO_DTO[via],
        };
      }),
      pagination: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async evaluateTier(_actor: AuthenticatedActor, id: string, input: EvaluateTierRequest): Promise<TierEvaluation> {
    const current = await this.loadView(id);
    const tiers = (await this.deps.plans.listTiers([current.planTarifarioId])).filter((t) => t.activo);
    if (tiers.length === 0) {
      throw new UnprocessableEntityError(SUBSCRIPTION_MESSAGES.PLAN_WITHOUT_TIERS, { details: { rule: 'PLAN_SIN_TRAMOS' } });
    }
    const sugerido = resolverTramoPorVolumen(tiers, input.volumenFacturacionAnualCents);
    const diferencia = sugerido === null ? null : calcularDiferencia(cents(sugerido.tarifaAplicableCents), cents(current.tarifaAcordadaCents));
    const cambiaTramo = sugerido !== null && (sugerido.id !== current.tramoAnualId || diferencia !== 0);
    const volumen = formatMoney(cents(input.volumenFacturacionAnualCents), current.divisa);
    let mensaje: string;
    if (sugerido === null) {
      mensaje = `Ningún tramo activo del plan cubre un volumen anual de ${volumen}: revise la configuración de tramos.`;
    } else if (cambiaTramo) {
      mensaje = `Con un volumen anual de ${volumen} corresponde «${sugerido.nombre}» (${formatMoney(cents(sugerido.tarifaAplicableCents), current.divisa)}/mes). Puede crear una propuesta de ajuste: la tarifa no cambia hasta su aprobación.`;
    } else {
      mensaje = `Con un volumen anual de ${volumen} la suscripción ya está en el tramo y la tarifa correctos («${sugerido.nombre}»).`;
    }
    return {
      suscripcionId: current.id,
      volumenFacturacionAnualCents: input.volumenFacturacionAnualCents,
      tramoActualId: current.tramoAnualId,
      tarifaActualCents: current.tarifaAcordadaCents,
      divisa: current.divisa,
      tramoSugerido: sugerido === null ? null : toTierPublic(sugerido),
      tarifaSugeridaCents: sugerido?.tarifaAplicableCents ?? null,
      diferenciaCents: diferencia,
      cambiaTramo,
      mensaje,
    };
  }
}
