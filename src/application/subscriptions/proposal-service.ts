import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import {
  assertPropuestaIntroduceCambio,
  assertRegularizacionConfirmada,
  calcularDiferencia,
  calcularFechaFinHistoricoAnterior,
  evaluarRetroactividad,
  requiresIndependentApprover,
} from '../../domain/subscriptions/proposal-rules';
import { ProrrateoStrategyRegistry } from '../../domain/subscriptions/prorrateo-strategy';
import { nowUtcIso, parseBusinessDate, toBusinessDate, type BusinessDate } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import { cents } from '../../shared/money';
import { buildPaginationMeta, type PaginationMeta } from '../../shared/schemas/common';
import type {
  ApprovePriceProposalRequest,
  CreatePriceProposalRequest,
  PriceProposalPublic,
  PriceProposalsListQuery,
  RejectPriceProposalRequest,
} from '../../shared/schemas/subscriptions';
import type { AccessScopeFilter } from '../clients/ports';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, type AuthenticatedActor, type RequestContext } from '../security/types';
import { eventContextOf, prorrateoChanges, toProposalPublic, toSuscripcionEntity } from './mappers';
import type { ApproveProposalCommand, IPlanRepository, IPriceProposalRepository, ISubscriptionRepository, ProposalRecord, ProposalView } from './ports';

export interface PriceProposalsPage {
  items: PriceProposalPublic[];
  pagination: PaginationMeta;
}

/**
 * Sujeto real del Proxy para `PropuestaAjuste` (FR-07, FR-48, FR-89, RB-07, RB-16, RB-33, A-11).
 * Una propuesta **nunca** cambia la tarifa hasta su aprobación; la aprobación es una única transacción D1
 * (propuesta + cierre del `HistoricoTarifa` previo + nuevo histórico + suscripción) y jamás genera facturas
 * ni cobros retroactivos automáticos. La regla anti-autoaprobación (RB-07) la aplica `AuthorizationServiceProxy`.
 */
export interface IPriceProposalService {
  listProposals(actor: AuthenticatedActor, query: PriceProposalsListQuery, scope: AccessScopeFilter): Promise<PriceProposalsPage>;
  createProposal(actor: AuthenticatedActor, subscriptionId: string, input: CreatePriceProposalRequest, ctx: RequestContext): Promise<PriceProposalPublic>;
  approveProposal(actor: AuthenticatedActor, id: string, input: ApprovePriceProposalRequest, ctx: RequestContext): Promise<PriceProposalPublic>;
  rejectProposal(actor: AuthenticatedActor, id: string, input: RejectPriceProposalRequest, ctx: RequestContext): Promise<PriceProposalPublic>;
}

export const PROPOSAL_MESSAGES = {
  NOT_FOUND: 'La propuesta de ajuste solicitada no existe.',
  SUBSCRIPTION_NOT_FOUND: 'La suscripción solicitada no existe.',
  TIER_INVALID: 'El tramo propuesto no existe, no pertenece al plan de la suscripción o está desactivado.',
  ALREADY_RESOLVED: 'La propuesta de ajuste ya fue resuelta y no admite nuevas evaluaciones.',
  CONCURRENT_CHANGE: 'La suscripción o la propuesta cambiaron mientras se aprobaba. Recargue los datos e inténtelo de nuevo.',
} as const;

export interface PriceProposalServiceDeps {
  proposals: IPriceProposalRepository;
  subscriptions: ISubscriptionRepository;
  plans: IPlanRepository;
  eventBus: IDomainEventBus;
  strategies?: ProrrateoStrategyRegistry;
  clock?: Clock;
  idGenerator?: () => string;
}

function proposalSnapshot(p: ProposalRecord) {
  return {
    suscripcionId: p.suscripcionId,
    origen: p.origen,
    tramoActualId: p.tramoActualId,
    tramoPropuestoId: p.tramoPropuestoId,
    fechaVigenciaAplicacion: p.fechaVigenciaAplicacion,
    importeAnteriorCents: p.importeAnteriorCents,
    importePropuestoCents: p.importePropuestoCents,
    diferenciaCents: p.diferenciaCents,
    divisa: p.divisa,
    volumenFacturacionAnualCents: p.volumenFacturacionAnualCents,
    fuenteFacturacion: p.fuenteFacturacion,
    esRetroactiva: p.esRetroactiva,
    requiereRegularizacion: p.requiereRegularizacion,
    estado: p.estado,
  };
}

export class PriceProposalService implements IPriceProposalService {
  private readonly clock: Clock;
  private readonly newId: () => string;
  private readonly strategies: ProrrateoStrategyRegistry;

  constructor(private readonly deps: PriceProposalServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
    this.strategies = deps.strategies ?? new ProrrateoStrategyRegistry();
  }

  private today(): BusinessDate {
    return toBusinessDate(nowUtcIso(this.clock));
  }

  private async loadView(id: string): Promise<ProposalView> {
    const view = await this.deps.proposals.findById(id);
    if (view === null) throw new NotFoundError(PROPOSAL_MESSAGES.NOT_FOUND);
    return view;
  }

  private assertPending(view: ProposalView): void {
    if (view.estado !== 'PENDIENTE') {
      throw new UnprocessableEntityError(PROPOSAL_MESSAGES.ALREADY_RESOLVED, { details: { rule: 'PROPOSAL_ALREADY_RESOLVED', estado: view.estado } });
    }
  }

  async listProposals(_actor: AuthenticatedActor, query: PriceProposalsListQuery, scope: AccessScopeFilter): Promise<PriceProposalsPage> {
    const { items, total } = await this.deps.proposals.list(
      {
        page: query.page,
        pageSize: query.pageSize,
        estado: query.estado,
        origen: query.origen,
        suscripcionId: query.suscripcionId,
        clienteId: query.clienteId,
        soloRetroactivas: query.soloRetroactivas === 'true' ? true : undefined,
      },
      scope,
    );
    return { items: items.map(toProposalPublic), pagination: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  async createProposal(
    actor: AuthenticatedActor,
    subscriptionId: string,
    input: CreatePriceProposalRequest,
    ctx: RequestContext,
  ): Promise<PriceProposalPublic> {
    const subscription = await this.deps.subscriptions.findById(subscriptionId);
    if (subscription === null) throw new NotFoundError(PROPOSAL_MESSAGES.SUBSCRIPTION_NOT_FOUND);
    toSuscripcionEntity(subscription).assertPuedeRecibirPropuestaAjuste();

    const tramoPropuestoId = input.tramoPropuestoId ?? null;
    if (tramoPropuestoId !== null) {
      const tier = await this.deps.plans.findTier(tramoPropuestoId);
      if (tier === null || tier.planTarifarioId !== subscription.planTarifarioId || !tier.activo) {
        throw new UnprocessableEntityError(PROPOSAL_MESSAGES.TIER_INVALID, { details: { rule: 'TRAMO_INVALIDO' } });
      }
    }
    const diferencia = calcularDiferencia(cents(input.importePropuestoCents), cents(subscription.tarifaAcordadaCents));
    // `tramoPropuestoId = null` mantiene el tramo actual al aprobar, así que se compara contra el tramo efectivo.
    assertPropuestaIntroduceCambio({
      diferenciaCents: diferencia,
      tramoActualId: subscription.tramoAnualId,
      tramoPropuestoId: tramoPropuestoId ?? subscription.tramoAnualId,
    });

    const today = this.today();
    const fechaVigencia = parseBusinessDate(input.fechaVigenciaAplicacion);
    const retro = evaluarRetroactividad(fechaVigencia, today);
    const now = nowUtcIso(this.clock);
    const record: ProposalRecord = {
      id: this.newId(),
      suscripcionId: subscription.id,
      origen: input.origen,
      tramoActualId: subscription.tramoAnualId,
      tramoPropuestoId,
      fechaSolicitud: today,
      fechaVigenciaAplicacion: fechaVigencia,
      importeAnteriorCents: subscription.tarifaAcordadaCents,
      importePropuestoCents: input.importePropuestoCents,
      diferenciaCents: diferencia,
      divisa: subscription.divisa,
      volumenFacturacionAnualCents: input.volumenFacturacionAnualCents ?? null,
      fuenteFacturacion: input.fuenteFacturacion?.trim() ? input.fuenteFacturacion.trim() : null,
      esRetroactiva: retro.esRetroactiva,
      requiereRegularizacion: retro.requiereRegularizacion,
      regularizacionConfirmada: false,
      motivo: input.motivo,
      estado: 'PENDIENTE',
      solicitadoPorUsuarioId: actor.id,
      evaluadoPorUsuarioId: null,
      fechaEvaluacion: null,
      comentariosEvaluacion: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.deps.proposals.insert(record);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_CREATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PROPUESTA_AJUSTE, id: record.id },
      after: { ...proposalSnapshot(record), requiereAprobadorIndependiente: requiresIndependentApprover(record), tarifaVigenteSinCambios: true },
      motivo: record.motivo,
      context: eventContextOf(ctx),
    });
    return toProposalPublic(await this.loadView(record.id));
  }

  async approveProposal(actor: AuthenticatedActor, id: string, input: ApprovePriceProposalRequest, ctx: RequestContext): Promise<PriceProposalPublic> {
    const proposal = await this.loadView(id);
    this.assertPending(proposal);
    const comentarios = input.comentariosEvaluacion?.trim() ? input.comentariosEvaluacion.trim() : null;
    assertRegularizacionConfirmada({
      requiereRegularizacion: proposal.requiereRegularizacion,
      confirmarRegularizacionManual: input.confirmarRegularizacionManual,
      comentariosEvaluacion: comentarios,
    });

    const subscription = await this.deps.subscriptions.findById(proposal.suscripcionId);
    if (subscription === null) throw new NotFoundError(PROPOSAL_MESSAGES.SUBSCRIPTION_NOT_FOUND);
    const entity = toSuscripcionEntity(subscription);
    entity.assertPuedeRecibirPropuestaAjuste();

    const today = this.today();
    const now = nowUtcIso(this.clock);
    const previous = await this.deps.subscriptions.findOpenHistory(subscription.id);
    const tramoAnualId = proposal.tramoPropuestoId ?? subscription.tramoAnualId;
    const command: ApproveProposalCommand = {
      proposalId: proposal.id,
      subscriptionId: subscription.id,
      expectedSubscriptionVersion: subscription.version,
      previousHistory:
        previous === null
          ? null
          : { id: previous.id, fechaFinVigencia: calcularFechaFinHistoricoAnterior(proposal.fechaVigenciaAplicacion, previous.fechaInicioVigencia) },
      newHistory: {
        id: this.newId(),
        suscripcionId: subscription.id,
        tramoAnualId,
        fechaInicioVigencia: proposal.fechaVigenciaAplicacion,
        fechaFinVigencia: null,
        importeTarifaCents: proposal.importePropuestoCents,
        divisa: proposal.divisa,
        motivoCambio: `${proposal.origen === 'REVISION_TRAMO_ANUAL' ? 'Revisión anual de tramo' : 'Ajuste manual de tarifa'} aprobado: ${proposal.motivo}`.slice(0, 500),
        propuestaAjusteId: proposal.id,
        registradoPorUsuarioId: actor.id,
        createdAt: now,
      },
      subscriptionChanges: {
        tarifaAcordadaCents: proposal.importePropuestoCents,
        tramoAnualId,
        ...(proposal.origen === 'REVISION_TRAMO_ANUAL' ? { ultimaRevisionTramoFecha: today } : {}),
        // Una suscripción aún PENDIENTE recalcula su prorrateo inicial; ACTIVA/SUSPENDIDA lo conservan (NFR-33).
        ...(entity.puedeEditarFechaInicio()
          ? {
              prorrateo: prorrateoChanges(
                this.strategies.get(subscription.estrategiaProrrateo).calcular({
                  tarifaMensualCents: cents(proposal.importePropuestoCents),
                  fechaInicio: subscription.fechaInicio,
                  divisa: subscription.divisa,
                }),
              ),
            }
          : {}),
      },
      evaluadoPorUsuarioId: actor.id,
      comentariosEvaluacion: comentarios,
      regularizacionConfirmada: proposal.requiereRegularizacion && input.confirmarRegularizacionManual,
      now,
    };
    if (!(await this.deps.proposals.approve(command))) {
      throw new ConflictError(PROPOSAL_MESSAGES.CONCURRENT_CHANGE, { details: { conflictType: 'CONCURRENT_APPROVAL' } });
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_APPROVED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PROPUESTA_AJUSTE, id: proposal.id },
      before: { ...proposalSnapshot(proposal), tarifaAcordadaCents: subscription.tarifaAcordadaCents, tramoAnualId: subscription.tramoAnualId },
      after: {
        estado: 'APROBADA',
        suscripcionId: subscription.id,
        tarifaAcordadaCents: proposal.importePropuestoCents,
        tramoAnualId,
        historicoCerradoId: previous?.id ?? null,
        historicoCerradoFechaFin: command.previousHistory?.fechaFinVigencia ?? null,
        historicoNuevoId: command.newHistory.id,
        fechaVigenciaAplicacion: proposal.fechaVigenciaAplicacion,
        esRetroactiva: proposal.esRetroactiva,
        regularizacionManualRequerida: proposal.requiereRegularizacion,
        regularizacionConfirmada: command.regularizacionConfirmada,
        facturasRetroactivasGeneradas: 0,
      },
      motivo: comentarios,
      context: eventContextOf(ctx),
    });
    return toProposalPublic(await this.loadView(id));
  }

  async rejectProposal(actor: AuthenticatedActor, id: string, input: RejectPriceProposalRequest, ctx: RequestContext): Promise<PriceProposalPublic> {
    const proposal = await this.loadView(id);
    this.assertPending(proposal);
    const now = nowUtcIso(this.clock);
    const rejected = await this.deps.proposals.reject(id, actor.id, input.comentariosEvaluacion, now);
    if (rejected === null) {
      throw new UnprocessableEntityError(PROPOSAL_MESSAGES.ALREADY_RESOLVED, { details: { rule: 'PROPOSAL_ALREADY_RESOLVED' } });
    }
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.SUBSCRIPTION_PROPOSAL_REJECTED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PROPUESTA_AJUSTE, id },
      before: proposalSnapshot(proposal),
      after: { estado: 'RECHAZADA', tarifaVigenteSinCambios: true },
      motivo: input.comentariosEvaluacion,
      context: eventContextOf(ctx),
    });
    return toProposalPublic(await this.loadView(id));
  }
}
