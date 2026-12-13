import { Factura } from '../../domain/billing/factura';
import {
  assertInvoiceEligibleForBadDebt,
  BAD_DEBT_MESSAGES,
  convertBadDebtToBaseCurrency,
} from '../../domain/payments/bad-debt-rules';
import {
  assertIncidentCanPauseReminders,
  assertIncidentResolution,
  assertIncidentTransition,
  assertValidIncidentReviewDate,
} from '../../domain/payments/incident-rules';
import type { NormalizedPaymentEvent } from '../../domain/payments/payment-event-adapter';
import {
  buildManualReconciliationPlan,
  calculateReconciliationRevert,
  computeAvailablePaymentAmountCents,
  type TargetInvoiceForManualReconciliation,
} from '../../domain/payments/reconciliation-rules';
import {
  ConciliacionStrategyChain,
  resolveAmbiguousAlertRouting,
  type OpenInvoiceCandidate,
} from '../../domain/payments/reconciliation-strategy';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, type AuditAction } from '../../domain/security/audit-actions';
import { nowUtcIso, parseBusinessDate, toBusinessDate, type BusinessDate } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import { addCents, cents, formatMoney } from '../../shared/money';
import type { EnrutamientoAlertaCobro, EstadoCobro } from '../../shared/payments';
import { buildPaginationMeta } from '../../shared/schemas/common';
import type {
  ApproveBadDebtCaseInput,
  BadDebtCaseDto,
  BadDebtCasesListResponse,
  CreateBadDebtCaseInput,
  CreateIncidentInput,
  DiscrepancyDto,
  IncidentDto,
  IncidentsListResponse,
  IngestPaymentResponse,
  InvoicePaymentSummaryDto,
  ListBadDebtCasesQuery,
  ListIncidentsQuery,
  ListPaymentEventsQuery,
  ManualReconcilePaymentInput,
  PaymentCandidateDto,
  PaymentEventDetailDto,
  PaymentEventsListResponse,
  PaymentEventSummaryDto,
  ReconciliationDto,
  RejectBadDebtCaseInput,
  ResolveIncidentInput,
  RevertReconciliationInput,
  RevertReconciliationResponse,
  ToggleIncidentRemindersPauseInput,
  UpdateIncidentInput,
} from '../../shared/schemas/payments';
import {
  computeRequestHash,
  IDEMPOTENCY_KEY_REUSED_MESSAGE,
  IDEMPOTENCY_OPERATIONS,
  IDEMPOTENCY_TTL_MS,
  type IdempotencyOperation,
} from '../billing/idempotency';
import type { IAccountingPeriodGuard, IIdempotencyRepository, IInvoiceRepository, InvoiceView } from '../billing/ports';
import type { AccessScopeFilter, IClientRepository, UserRef } from '../clients/ports';
import type { CommunicationControlRecord, IDeliveryRepository } from '../communications/ports';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import type { IdempotentResult } from './facturacion-facade';
import type {
  BadDebtCaseView,
  DiscrepancyView,
  IncidentView,
  IPaymentRepository,
  PaymentEventRecord,
  ReconciliationView,
} from '../payments/ports';

export interface ConciliacionFacadeDeps {
  payments: IPaymentRepository;
  invoices: IInvoiceRepository;
  clients: IClientRepository;
  deliveries: IDeliveryRepository;
  idempotency: IIdempotencyRepository;
  periodGuard: IAccountingPeriodGuard;
  eventBus: IDomainEventBus;
  strategyChain?: ConciliacionStrategyChain;
  clock?: Clock;
  idGenerator?: () => string;
}

export interface IConciliacionFacade {
  ingestAndProcessPayment(
    actor: AuthenticatedActor,
    normalizedEvent: NormalizedPaymentEvent,
    ctx: RequestContext,
    idempotencyKey?: string | null,
  ): Promise<IdempotentResult<IngestPaymentResponse>>;
  listPaymentEvents(
    actor: AuthenticatedActor,
    query: ListPaymentEventsQuery,
    scope: AccessScopeFilter,
  ): Promise<PaymentEventsListResponse>;
  getPaymentEvent(actor: AuthenticatedActor, id: string, ctx: RequestContext | null): Promise<PaymentEventDetailDto>;
  reconcileManually(
    actor: AuthenticatedActor,
    eventId: string,
    input: ManualReconcilePaymentInput,
    ctx: RequestContext,
    idempotencyKey?: string | null,
  ): Promise<IdempotentResult<PaymentEventDetailDto>>;
  revertReconciliation(
    actor: AuthenticatedActor,
    reconciliationId: string,
    input: RevertReconciliationInput,
    ctx: RequestContext,
    idempotencyKey?: string | null,
  ): Promise<IdempotentResult<RevertReconciliationResponse>>;
  getInvoicePaymentSummary(actor: AuthenticatedActor, facturaId: string): Promise<InvoicePaymentSummaryDto>;
  listIncidents(
    actor: AuthenticatedActor,
    query: ListIncidentsQuery,
    scope: AccessScopeFilter,
  ): Promise<IncidentsListResponse>;
  createIncident(actor: AuthenticatedActor, input: CreateIncidentInput, ctx: RequestContext): Promise<IncidentDto>;
  getIncident(actor: AuthenticatedActor, id: string): Promise<IncidentDto>;
  updateIncident(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateIncidentInput,
    ctx: RequestContext,
  ): Promise<IncidentDto>;
  toggleIncidentRemindersPause(
    actor: AuthenticatedActor,
    id: string,
    input: ToggleIncidentRemindersPauseInput,
    ctx: RequestContext,
  ): Promise<IncidentDto>;
  resolveIncident(
    actor: AuthenticatedActor,
    id: string,
    input: ResolveIncidentInput,
    ctx: RequestContext,
  ): Promise<IncidentDto>;
  listBadDebtCases(
    actor: AuthenticatedActor,
    query: ListBadDebtCasesQuery,
    scope: AccessScopeFilter,
  ): Promise<BadDebtCasesListResponse>;
  createBadDebtCase(
    actor: AuthenticatedActor,
    input: CreateBadDebtCaseInput,
    ctx: RequestContext,
  ): Promise<BadDebtCaseDto>;
  getBadDebtCase(actor: AuthenticatedActor, id: string): Promise<BadDebtCaseDto>;
  approveBadDebtCase(
    actor: AuthenticatedActor,
    id: string,
    input: ApproveBadDebtCaseInput,
    ctx: RequestContext,
    idempotencyKey?: string | null,
  ): Promise<IdempotentResult<BadDebtCaseDto>>;
  rejectBadDebtCase(
    actor: AuthenticatedActor,
    id: string,
    input: RejectBadDebtCaseInput,
    ctx: RequestContext,
  ): Promise<BadDebtCaseDto>;
}

const FALLBACK_USER = (id: string): UserRef => ({ id, nombre: 'Usuario del sistema', email: '' });

function userRefOrNull(map: ReadonlyMap<string, UserRef>, id: string | null): UserRef | null {
  if (id === null) return null;
  return map.get(id) ?? FALLBACK_USER(id);
}

function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function toCandidateDto(c: OpenInvoiceCandidate): PaymentCandidateDto {
  return {
    facturaId: c.facturaId,
    numeroFactura: c.numeroFactura,
    clienteId: c.clienteId,
    clienteNombre: c.clienteNombre,
    estado: c.estado,
    divisa: c.divisa,
    importeTotalCents: c.importeTotalCents,
    saldoPendienteCents: c.saldoPendienteCents,
    fechaVencimiento: c.fechaVencimiento,
    responsableUsuarioId: c.responsableUsuarioId,
  };
}

function toDiscrepancyDto(d: DiscrepancyView, users: ReadonlyMap<string, UserRef>): DiscrepancyDto {
  return {
    id: d.id,
    eventoCobroId: d.eventoCobroId,
    facturaSugeridaId: d.facturaSugeridaId,
    facturaSugeridaNumero: d.facturaSugeridaNumero,
    clienteSugeridoId: d.clienteSugeridoId,
    clienteSugeridoNombre: d.clienteSugeridoNombre,
    tipo: d.tipo,
    importeDiferenciaCents: d.importeDiferenciaCents,
    divisa: d.divisa,
    descripcion: d.descripcion,
    fechaDeteccion: d.fechaDeteccion,
    resuelta: d.resuelta,
    resolucionNotas: d.resolucionNotas,
    resueltaPor: userRefOrNull(users, d.resueltaPorUsuarioId),
    resueltaEn: d.resueltaEn,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

function toReconciliationDto(r: ReconciliationView, users: ReadonlyMap<string, UserRef>): ReconciliationDto {
  return {
    id: r.id,
    eventoCobroId: r.eventoCobroId,
    eventoReferenciaTransaccion: r.eventoReferenciaTransaccion,
    eventoOrigenPago: r.eventoOrigenPago,
    eventoFechaCobro: r.eventoFechaCobro,
    facturaId: r.facturaId,
    facturaNumero: r.facturaNumero,
    clienteId: r.clienteId,
    clienteNombre: r.clienteNombre,
    fechaConciliacion: r.fechaConciliacion,
    importeImputadoCents: r.importeImputadoCents,
    divisa: r.divisa,
    tipoConciliacion: r.tipoConciliacion,
    reglaOrigen: r.reglaOrigen,
    estado: r.estado,
    conciliadoPor: userRefOrNull(users, r.conciliadoPorUsuarioId),
    motivoReversion: r.motivoReversion,
    revertidoPor: userRefOrNull(users, r.revertidoPorUsuarioId),
    revertidoEn: r.revertidoEn,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toPaymentSummaryDto(
  e: PaymentEventRecord,
  discrepancy: DiscrepancyView | null,
  activeCount: number,
  users: ReadonlyMap<string, UserRef>,
): PaymentEventSummaryDto {
  return {
    id: e.id,
    origenPago: e.origenPago,
    referenciaTransaccion: e.referenciaTransaccion,
    referenciaFacturaRecibida: e.referenciaFacturaRecibida,
    concepto: e.concepto,
    ordenanteNombre: e.ordenanteNombre,
    ordenanteIdFiscal: e.ordenanteIdFiscal,
    fechaCobro: e.fechaCobro,
    importeCents: e.importeCents,
    importeImputadoCents: e.importeImputadoCents,
    importeDisponibleCents: computeAvailablePaymentAmountCents(e.importeCents, e.importeImputadoCents),
    divisa: e.divisa,
    estado: e.estado,
    enrutamientoAlerta: e.enrutamientoAlerta,
    responsableAlerta: userRefOrNull(users, e.responsableAlertaUsuarioId),
    estrategiaAplicada: e.estrategiaAplicada,
    discrepancia: discrepancy === null ? null : toDiscrepancyDto(discrepancy, users),
    conciliacionesActivasCount: activeCount,
    version: e.version,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function toIncidentDto(inc: IncidentView, users: ReadonlyMap<string, UserRef>): IncidentDto {
  return {
    id: inc.id,
    clienteId: inc.clienteId,
    clienteNombre: inc.clienteNombre,
    facturaId: inc.facturaId,
    facturaNumero: inc.facturaNumero,
    discrepanciaCobroId: inc.discrepanciaCobroId,
    origen: inc.origen,
    titulo: inc.titulo,
    descripcion: inc.descripcion,
    motivo: inc.motivo,
    fechaApertura: inc.fechaApertura,
    fechaRevision: inc.fechaRevision,
    prioridad: inc.prioridad,
    estado: inc.estado,
    recordatoriosPausados: inc.recordatoriosPausados,
    resolucion: inc.resolucion,
    fechaResolucion: inc.fechaResolucion,
    creadoPor: userRefOrNull(users, inc.creadoPorUsuarioId),
    asignadoA: userRefOrNull(users, inc.asignadoAUsuarioId),
    resueltoPor: userRefOrNull(users, inc.resueltoPorUsuarioId),
    version: inc.version,
    createdAt: inc.createdAt,
    updatedAt: inc.updatedAt,
  };
}

function toBadDebtDto(exp: BadDebtCaseView, users: ReadonlyMap<string, UserRef>): BadDebtCaseDto {
  return {
    id: exp.id,
    facturaId: exp.facturaId,
    facturaNumero: exp.facturaNumero,
    facturaEstado: exp.facturaEstado,
    facturaSaldoPendienteCents: exp.facturaSaldoPendienteCents,
    clienteId: exp.clienteId,
    clienteNombre: exp.clienteNombre,
    fechaSolicitud: exp.fechaSolicitud,
    fechaDeclaracion: exp.fechaDeclaracion,
    justificacion: exp.justificacion,
    documentacion: exp.documentacion,
    importeIncobrableCents: exp.importeIncobrableCents,
    divisa: exp.divisa,
    importeMonedaBaseCents: exp.importeMonedaBaseCents,
    monedaBaseSnapshot: exp.monedaBaseSnapshot,
    estado: exp.estado,
    solicitadoPor: users.get(exp.solicitadoPorUsuarioId) ?? FALLBACK_USER(exp.solicitadoPorUsuarioId),
    resueltoPor: userRefOrNull(users, exp.resueltoPorUsuarioId),
    resueltoEn: exp.resueltoEn,
    comentariosResolucion: exp.comentariosResolucion,
    version: exp.version,
    createdAt: exp.createdAt,
    updatedAt: exp.updatedAt,
  };
}

function buildFacturaEntity(inv: InvoiceView): Factura {
  return new Factura({
    id: inv.id,
    estado: inv.estado,
    estadoEntrega: inv.estadoEntrega,
    numeroFactura: inv.numeroFactura,
    requiereAprobacion: inv.requiereAprobacion,
    fechaEmision: inv.fechaEmision,
    fechaVencimiento: inv.fechaVencimiento,
    importeTotalCents: inv.importeTotalCents,
    saldoPendienteCents: inv.saldoPendienteCents,
    motivoEstado: inv.motivoEstado,
    aprobacionSolicitadaPorUsuarioId: inv.aprobacionSolicitadaPorUsuarioId,
    aprobadoPorUsuarioId: inv.aprobadoPorUsuarioId,
  });
}

/**
 * Patrón **Facade** (`ConciliacionFacade`) del Módulo 5 (`SLICE-09`):
 * Coordina la ingesta desacoplada de cobros, el motor de conciliación (`Strategy`),
 * la conciliación manual, la reversión auditada (`FacturaState.revertirPago`),
 * las incidencias con pausa de recordatorios y los expedientes de deuda incobrable.
 */
export class ConciliacionFacade implements IConciliacionFacade {
  private readonly clock: Clock;
  private readonly newId: () => string;
  private readonly strategyChain: ConciliacionStrategyChain;

  constructor(private readonly deps: ConciliacionFacadeDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
    this.strategyChain = deps.strategyChain ?? new ConciliacionStrategyChain();
  }

  private today(): BusinessDate {
    return toBusinessDate(nowUtcIso(this.clock));
  }

  private async publish(
    actor: AuthenticatedActor | null,
    type: AuditAction,
    entidad: string,
    id: string | null,
    ctx: RequestContext | null,
    data: { before?: unknown; after?: unknown; motivo?: string | null },
  ): Promise<void> {
    await this.deps.eventBus.publish({
      type,
      occurredAt: nowUtcIso(this.clock),
      actor: actor === null ? null : actorToEventActor(actor),
      entity: { tipo: entidad, id },
      ...(data.before === undefined ? {} : { before: data.before }),
      ...(data.after === undefined ? {} : { after: data.after }),
      motivo: data.motivo ?? null,
      context: ctx === null ? { requestId: null, ipOrigen: null } : toEventContext(ctx),
    });
  }

  private async checkIdempotency<T>(
    key: string | null | undefined,
    operacion: IdempotencyOperation,
    userId: string,
    requestHash: string,
  ): Promise<IdempotentResult<T> | null> {
    if (!key) return null;
    const now = nowUtcIso(this.clock);
    const existing = await this.deps.idempotency.find(key, operacion, userId);
    if (existing === null) return null;
    if (existing.expiresAt <= now) {
      await this.deps.idempotency.deleteExpired(key, operacion, userId, now);
      return null;
    }
    if (existing.requestHash !== requestHash) {
      throw new ConflictError(IDEMPOTENCY_KEY_REUSED_MESSAGE, {
        details: { rule: 'IDEMPOTENCY_KEY_CONFLICT', operacion },
      });
    }
    return {
      statusCode: 200,
      body: JSON.parse(existing.responseBody) as T,
      replayed: true,
    };
  }

  private async storeIdempotency<T>(
    key: string | null | undefined,
    operacion: IdempotencyOperation,
    userId: string,
    requestHash: string,
    statusCode: 200 | 201,
    entidadId: string,
    body: T,
  ): Promise<void> {
    if (!key || !this.deps.idempotency.save) return;
    const nowDate = this.clock();
    await this.deps.idempotency.save({
      clave: key,
      operacion,
      usuarioId: userId,
      requestHash,
      statusCode,
      responseBody: JSON.stringify(body),
      entidadId,
      createdAt: nowDate.toISOString(),
      expiresAt: new Date(nowDate.getTime() + IDEMPOTENCY_TTL_MS).toISOString(),
    });
  }

  private async loadPaymentEventDetail(eventId: string): Promise<PaymentEventDetailDto> {
    const event = await this.deps.payments.findPaymentEventById(eventId);
    if (event === null) throw new NotFoundError('El movimiento de cobro solicitado no existe.');
    const [discrepancy, reconciliations] = await Promise.all([
      this.deps.payments.findDiscrepancyByEventId(eventId),
      this.deps.payments.listReconciliationsByEventId(eventId),
    ]);

    const userIds: string[] = [];
    if (event.responsableAlertaUsuarioId) userIds.push(event.responsableAlertaUsuarioId);
    if (event.registradoPorUsuarioId) userIds.push(event.registradoPorUsuarioId);
    if (discrepancy?.resueltaPorUsuarioId) userIds.push(discrepancy.resueltaPorUsuarioId);
    for (const r of reconciliations) {
      if (r.conciliadoPorUsuarioId) userIds.push(r.conciliadoPorUsuarioId);
      if (r.revertidoPorUsuarioId) userIds.push(r.revertidoPorUsuarioId);
    }
    const users = await this.deps.payments.findUserRefs(userIds);
    const activeCount = reconciliations.filter((r) => r.estado === 'ACTIVA').length;
    const candidatos = parseJsonArray<PaymentCandidateDto>(event.candidatosJson);

    return {
      ...toPaymentSummaryDto(event, discrepancy, activeCount, users),
      candidatos,
      conciliaciones: reconciliations.map((r) => toReconciliationDto(r, users)),
      registradoPor: userRefOrNull(users, event.registradoPorUsuarioId),
      payloadOrigen: parseJsonObject(event.payloadOrigenJson),
    };
  }

  /* ---------------------------------- 1. Ingesta y motor automático ---------------------------------- */

  async ingestAndProcessPayment(
    actor: AuthenticatedActor,
    normalizedEvent: NormalizedPaymentEvent,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<IngestPaymentResponse>> {
    const requestHash = await computeRequestHash('payment-ingest', normalizedEvent);
    const replayed = await this.checkIdempotency<IngestPaymentResponse>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.PAYMENT_INGEST,
      actor.id,
      requestHash,
    );
    if (replayed !== null) return replayed;

    await this.deps.periodGuard.assertPeriodOpen(normalizedEvent.fechaCobro);

    const existingDup = await this.deps.payments.findPaymentEventByReference(
      normalizedEvent.origenPago,
      normalizedEvent.referenciaTransaccion,
    );
    if (existingDup !== null) {
      throw new ConflictError(
        `Ya existe un movimiento de cobro registrado con origen ${normalizedEvent.origenPago} y referencia ${normalizedEvent.referenciaTransaccion}.`,
        {
          details: {
            rule: 'DUPLICATE_PAYMENT_TRANSACTION',
            origenPago: normalizedEvent.origenPago,
            referenciaTransaccion: normalizedEvent.referenciaTransaccion,
          },
        },
      );
    }

    const openInvoices = await this.deps.payments.listOpenInvoicesForReconciliation();
    const decision = this.strategyChain.evaluate(normalizedEvent, openInvoices);
    const now = nowUtcIso(this.clock);
    const today = this.today();
    const eventId = this.newId();

    let estadoEvento: EstadoCobro = 'CON_DISCREPANCIA';
    let importeImputadoCents = 0;
    let enrutamientoAlerta: EnrutamientoAlertaCobro = 'NINGUNO';
    let responsableAlertaUsuarioId: string | null = null;
    let candidatos: PaymentCandidateDto[] = [];
    let reconciliationRecord = null;
    let invoiceUpdate = null;
    let discrepancyRecord = null;
    let incidentRecord = null;
    let paidInvoiceSnapshot: { facturaId: string; fromEstado: string; conciliacionId: string; numeroFactura: string } | null = null;

    if (decision.kind === 'EXACT_MATCH') {
      const invoiceView = await this.deps.invoices.findView(decision.factura.facturaId);
      if (invoiceView === null) {
        throw new ConflictError('La factura candidata cambió durante la conciliación; reintente la operación.');
      }
      const reconciliationId = this.newId();
      const facturaEntity = buildFacturaEntity(invoiceView);
      const transition = facturaEntity.marcarPagada({
        conciliacionId: reconciliationId,
        saldoPendienteTrasPagoCents: 0,
      });

      estadoEvento = 'CONCILIADO';
      importeImputadoCents = decision.importeImputadoCents;
      candidatos = [toCandidateDto(decision.factura)];
      reconciliationRecord = {
        id: reconciliationId,
        eventoCobroId: eventId,
        facturaId: invoiceView.id,
        clienteId: invoiceView.clienteId,
        fechaConciliacion: normalizedEvent.fechaCobro,
        importeImputadoCents: decision.importeImputadoCents,
        divisa: normalizedEvent.divisa,
        tipoConciliacion: 'AUTOMATICA' as const,
        reglaOrigen: decision.strategyName,
        estado: 'ACTIVA' as const,
        conciliadoPorUsuarioId: actor.id,
        motivoReversion: null,
        revertidoPorUsuarioId: null,
        revertidoEn: null,
        createdAt: now,
        updatedAt: now,
      };
      invoiceUpdate = {
        facturaId: invoiceView.id,
        expectedVersion: invoiceView.version,
        nuevoEstado: transition.to,
        nuevoSaldoPendienteCents: 0,
      };
      paidInvoiceSnapshot = {
        facturaId: invoiceView.id,
        fromEstado: invoiceView.estado,
        conciliacionId: reconciliationId,
        numeroFactura: decision.factura.numeroFactura,
      };
    } else if (decision.kind === 'PARTIAL_PAYMENT') {
      const invoiceView = await this.deps.invoices.findView(decision.factura.facturaId);
      if (invoiceView === null) {
        throw new ConflictError('La factura candidata cambió durante la conciliación; reintente la operación.');
      }
      const routing = resolveAmbiguousAlertRouting([decision.factura]);
      const reconciliationId = this.newId();
      const discrepancyId = this.newId();
      const incidentId = this.newId();

      estadoEvento = 'CON_DISCREPANCIA';
      importeImputadoCents = decision.importeImputadoCents;
      enrutamientoAlerta = routing.enrutamiento;
      responsableAlertaUsuarioId = routing.responsableUsuarioId;
      candidatos = [toCandidateDto(decision.factura)];

      reconciliationRecord = {
        id: reconciliationId,
        eventoCobroId: eventId,
        facturaId: invoiceView.id,
        clienteId: invoiceView.clienteId,
        fechaConciliacion: normalizedEvent.fechaCobro,
        importeImputadoCents: decision.importeImputadoCents,
        divisa: normalizedEvent.divisa,
        tipoConciliacion: 'AUTOMATICA' as const,
        reglaOrigen: `${decision.strategyName} (pago parcial RB-24)`,
        estado: 'ACTIVA' as const,
        conciliadoPorUsuarioId: actor.id,
        motivoReversion: null,
        revertidoPorUsuarioId: null,
        revertidoEn: null,
        createdAt: now,
        updatedAt: now,
      };
      invoiceUpdate = {
        facturaId: invoiceView.id,
        expectedVersion: invoiceView.version,
        nuevoEstado: invoiceView.estado,
        nuevoSaldoPendienteCents: decision.saldoRestanteCents,
      };
      const descripcion = `Pago parcial recibido (${formatMoney(cents(decision.importeImputadoCents), normalizedEvent.divisa)}) para ${decision.factura.numeroFactura}; queda un saldo pendiente de ${formatMoney(cents(decision.saldoRestanteCents), normalizedEvent.divisa)} (RB-24).`;
      discrepancyRecord = {
        id: discrepancyId,
        eventoCobroId: eventId,
        facturaSugeridaId: invoiceView.id,
        clienteSugeridoId: invoiceView.clienteId,
        tipo: 'PAGO_INFERIOR' as const,
        importeDiferenciaCents: decision.saldoRestanteCents,
        divisa: normalizedEvent.divisa,
        descripcion,
        fechaDeteccion: today,
        resuelta: false,
        resolucionNotas: null,
        resueltaPorUsuarioId: null,
        resueltaEn: null,
        createdAt: now,
        updatedAt: now,
      };
      incidentRecord = {
        id: incidentId,
        clienteId: invoiceView.clienteId,
        facturaId: invoiceView.id,
        discrepanciaCobroId: discrepancyId,
        origen: 'DISCREPANCIA_COBRO' as const,
        claveOrigenUnica: `DISCREPANCIA:${discrepancyId}`,
        titulo: `Pago parcial en ${decision.factura.numeroFactura}`,
        descripcion,
        motivo: 'Discrepancia automática por pago inferior al saldo pendiente (RB-24, Q-04).',
        fechaApertura: today,
        fechaRevision: null,
        prioridad: 'ALTA' as const,
        estado: 'ABIERTA' as const,
        recordatoriosPausados: false,
        resolucion: null,
        fechaResolucion: null,
        creadoPorUsuarioId: actor.id,
        asignadoAUsuarioId: decision.factura.responsableUsuarioId,
        resueltoPorUsuarioId: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
    } else if (decision.kind === 'OVERPAYMENT') {
      const routing = resolveAmbiguousAlertRouting([decision.factura]);
      const discrepancyId = this.newId();
      const incidentId = this.newId();

      estadoEvento = 'CON_DISCREPANCIA';
      importeImputadoCents = 0;
      enrutamientoAlerta = routing.enrutamiento;
      responsableAlertaUsuarioId = routing.responsableUsuarioId;
      candidatos = [toCandidateDto(decision.factura)];

      const descripcion = `Sobrepago detectado para ${decision.factura.numeroFactura}: el cobro (${formatMoney(cents(normalizedEvent.importeCents), normalizedEvent.divisa)}) supera el saldo pendiente en ${formatMoney(cents(decision.excesoCents), normalizedEvent.divisa)}. Movimiento retenido para revisión manual (FR-64, Q-04).`;
      discrepancyRecord = {
        id: discrepancyId,
        eventoCobroId: eventId,
        facturaSugeridaId: decision.factura.facturaId,
        clienteSugeridoId: decision.factura.clienteId,
        tipo: 'PAGO_SUPERIOR' as const,
        importeDiferenciaCents: decision.excesoCents,
        divisa: normalizedEvent.divisa,
        descripcion,
        fechaDeteccion: today,
        resuelta: false,
        resolucionNotas: null,
        resueltaPorUsuarioId: null,
        resueltaEn: null,
        createdAt: now,
        updatedAt: now,
      };
      incidentRecord = {
        id: incidentId,
        clienteId: decision.factura.clienteId,
        facturaId: decision.factura.facturaId,
        discrepanciaCobroId: discrepancyId,
        origen: 'DISCREPANCIA_COBRO' as const,
        claveOrigenUnica: `DISCREPANCIA:${discrepancyId}`,
        titulo: `Sobrepago detectado en ${decision.factura.numeroFactura}`,
        descripcion,
        motivo: 'Discrepancia automática por pago superior al saldo pendiente (FR-64, Q-04).',
        fechaApertura: today,
        fechaRevision: null,
        prioridad: 'ALTA' as const,
        estado: 'ABIERTA' as const,
        recordatoriosPausados: false,
        resolucion: null,
        fechaResolucion: null,
        creadoPorUsuarioId: actor.id,
        asignadoAUsuarioId: decision.factura.responsableUsuarioId,
        resueltoPorUsuarioId: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
    } else {
      // AMBIGUOUS (RB-23, Q-09)
      const routing = resolveAmbiguousAlertRouting(decision.candidatos);
      const discrepancyId = this.newId();
      const singleCandidate = decision.candidatos.length === 1 ? decision.candidatos[0]! : null;

      estadoEvento = 'CON_DISCREPANCIA';
      importeImputadoCents = 0;
      enrutamientoAlerta = routing.enrutamiento;
      responsableAlertaUsuarioId = routing.responsableUsuarioId;
      candidatos = decision.candidatos.map(toCandidateDto);

      discrepancyRecord = {
        id: discrepancyId,
        eventoCobroId: eventId,
        facturaSugeridaId: singleCandidate?.facturaId ?? null,
        clienteSugeridoId: singleCandidate?.clienteId ?? null,
        tipo: 'REFERENCIA_AMBIGUA' as const,
        importeDiferenciaCents: normalizedEvent.importeCents,
        divisa: normalizedEvent.divisa,
        descripcion: decision.motivo,
        fechaDeteccion: today,
        resuelta: false,
        resolucionNotas: null,
        resueltaPorUsuarioId: null,
        resueltaEn: null,
        createdAt: now,
        updatedAt: now,
      };
    }

    const persisted = await this.deps.payments.persistIngestedPayment({
      event: {
        id: eventId,
        origenPago: normalizedEvent.origenPago,
        referenciaTransaccion: normalizedEvent.referenciaTransaccion,
        referenciaFacturaRecibida: normalizedEvent.referenciaFacturaRecibida,
        concepto: normalizedEvent.concepto,
        ordenanteNombre: normalizedEvent.ordenanteNombre,
        ordenanteIdFiscal: normalizedEvent.ordenanteIdFiscal,
        fechaCobro: normalizedEvent.fechaCobro,
        importeCents: normalizedEvent.importeCents,
        importeImputadoCents,
        divisa: normalizedEvent.divisa,
        estado: estadoEvento,
        enrutamientoAlerta,
        responsableAlertaUsuarioId,
        candidatosJson: JSON.stringify(candidatos),
        payloadOrigenJson: JSON.stringify(normalizedEvent.payloadOrigen),
        estrategiaAplicada: decision.strategyName,
        registradoPorUsuarioId: actor.id,
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      reconciliation: reconciliationRecord,
      invoiceUpdate,
      discrepancy: discrepancyRecord,
      incident: incidentRecord,
      now,
    });

    if (!persisted.ok) {
      if (persisted.reason === 'DUPLICATE_TRANSACTION') {
        throw new ConflictError(
          `Ya existe un movimiento de cobro registrado con origen ${normalizedEvent.origenPago} y referencia ${normalizedEvent.referenciaTransaccion}.`,
          { details: { rule: 'DUPLICATE_PAYMENT_TRANSACTION' } },
        );
      }
      throw new ConflictError('La factura objetivo fue modificada concurrentemente; reintente la ingesta del cobro.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    // Eventos de dominio y auditoría
    await this.publish(actor, AUDIT_ACTIONS.PAYMENT_EVENT_INGESTED, AUDIT_ENTITIES.EVENTO_COBRO, eventId, ctx, {
      after: {
        origenPago: normalizedEvent.origenPago,
        referenciaTransaccion: normalizedEvent.referenciaTransaccion,
        importeCents: normalizedEvent.importeCents,
        divisa: normalizedEvent.divisa,
        estado: estadoEvento,
        decision: decision.kind,
        estrategiaAplicada: decision.strategyName,
        enrutamientoAlerta,
        responsableAlertaUsuarioId,
      },
    });

    if (reconciliationRecord !== null) {
      await this.publish(
        actor,
        AUDIT_ACTIONS.PAYMENT_RECONCILED_AUTO,
        AUDIT_ENTITIES.CONCILIACION_PAGO,
        reconciliationRecord.id,
        ctx,
        {
          after: {
            eventoCobroId: eventId,
            facturaId: reconciliationRecord.facturaId,
            clienteId: reconciliationRecord.clienteId,
            importeImputadoCents: reconciliationRecord.importeImputadoCents,
            divisa: reconciliationRecord.divisa,
            reglaOrigen: reconciliationRecord.reglaOrigen,
          },
        },
      );
    }

    if (paidInvoiceSnapshot !== null) {
      await this.publish(
        actor,
        AUDIT_ACTIONS.INVOICE_MARKED_PAID,
        AUDIT_ENTITIES.FACTURA,
        paidInvoiceSnapshot.facturaId,
        ctx,
        {
          before: { estado: paidInvoiceSnapshot.fromEstado },
          after: {
            estado: 'PAGADA',
            saldoPendienteCents: 0,
            conciliacionId: paidInvoiceSnapshot.conciliacionId,
            eventoCobroId: eventId,
            reglaOrigen: decision.strategyName,
          },
          motivo: `Conciliación automática ${paidInvoiceSnapshot.conciliacionId} (${decision.strategyName})`,
        },
      );
    }

    if (discrepancyRecord !== null) {
      if (discrepancyRecord.tipo === 'REFERENCIA_AMBIGUA') {
        await this.publish(actor, AUDIT_ACTIONS.PAYMENT_AMBIGUOUS_DETECTED, AUDIT_ENTITIES.EVENTO_COBRO, eventId, ctx, {
          after: {
            discrepanciaId: discrepancyRecord.id,
            tipo: discrepancyRecord.tipo,
            enrutamientoAlerta,
            responsableAlertaUsuarioId,
            candidatosCount: candidatos.length,
            importeCents: normalizedEvent.importeCents,
            divisa: normalizedEvent.divisa,
          },
          motivo: discrepancyRecord.descripcion,
        });
      } else {
        await this.publish(
          actor,
          AUDIT_ACTIONS.PAYMENT_DISCREPANCY_DETECTED,
          AUDIT_ENTITIES.DISCREPANCIA_COBRO,
          discrepancyRecord.id,
          ctx,
          {
            after: {
              eventoCobroId: eventId,
              tipo: discrepancyRecord.tipo,
              facturaId: discrepancyRecord.facturaSugeridaId,
              clienteId: discrepancyRecord.clienteSugeridoId,
              importeDiferenciaCents: discrepancyRecord.importeDiferenciaCents,
              divisa: discrepancyRecord.divisa,
              enrutamientoAlerta,
              responsableAlertaUsuarioId,
            },
            motivo: discrepancyRecord.descripcion,
          },
        );
      }
    }

    if (incidentRecord !== null) {
      await this.publish(
        actor,
        AUDIT_ACTIONS.INCIDENT_CREATED,
        AUDIT_ENTITIES.INCIDENCIA_FACTURACION,
        incidentRecord.id,
        ctx,
        {
          after: {
            clienteId: incidentRecord.clienteId,
            facturaId: incidentRecord.facturaId,
            discrepanciaCobroId: incidentRecord.discrepanciaCobroId,
            origen: incidentRecord.origen,
            titulo: incidentRecord.titulo,
            prioridad: incidentRecord.prioridad,
          },
          motivo: incidentRecord.motivo,
        },
      );
    }

    const detail = await this.loadPaymentEventDetail(eventId);
    const body: IngestPaymentResponse = {
      event: detail,
      decision: decision.kind,
      incidenciaCreadaId: incidentRecord?.id ?? null,
    };
    await this.storeIdempotency(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.PAYMENT_INGEST,
      actor.id,
      requestHash,
      201,
      eventId,
      body,
    );
    return { statusCode: 201, body, replayed: false };
  }

  /* ---------------------------------- 2. Consulta y listado de cobros ---------------------------------- */

  async listPaymentEvents(
    _actor: AuthenticatedActor,
    query: ListPaymentEventsQuery,
    scope: AccessScopeFilter,
  ): Promise<PaymentEventsListResponse> {
    const { items, total } = await this.deps.payments.listPaymentEvents(query, scope);
    const userIds: string[] = [];
    for (const item of items) {
      if (item.event.responsableAlertaUsuarioId) userIds.push(item.event.responsableAlertaUsuarioId);
      if (item.discrepancy?.resueltaPorUsuarioId) userIds.push(item.discrepancy.resueltaPorUsuarioId);
    }
    const users = await this.deps.payments.findUserRefs(userIds);
    return {
      items: items.map((item) =>
        toPaymentSummaryDto(item.event, item.discrepancy, item.activeReconciliationsCount, users),
      ),
      pagination: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async getPaymentEvent(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext | null,
  ): Promise<PaymentEventDetailDto> {
    const detail = await this.loadPaymentEventDetail(id);
    // Q-09: auditar todo acceso a cobros en discrepancia / ambiguos.
    if (detail.estado === 'CON_DISCREPANCIA' || detail.enrutamientoAlerta !== 'NINGUNO') {
      await this.publish(actor, AUDIT_ACTIONS.PAYMENT_AMBIGUOUS_ACCESSED, AUDIT_ENTITIES.EVENTO_COBRO, detail.id, ctx, {
        after: {
          estado: detail.estado,
          enrutamientoAlerta: detail.enrutamientoAlerta,
          tipoDiscrepancia: detail.discrepancia?.tipo ?? null,
        },
        motivo: 'Consulta de movimiento de cobro ambiguo o con discrepancia (FR-65, Q-09).',
      });
    }
    return detail;
  }

  /* ---------------------------------- 3. Conciliación manual y reversión ---------------------------------- */

  async reconcileManually(
    actor: AuthenticatedActor,
    eventId: string,
    input: ManualReconcilePaymentInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<PaymentEventDetailDto>> {
    const requestHash = await computeRequestHash(eventId, input);
    const replayed = await this.checkIdempotency<PaymentEventDetailDto>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.PAYMENT_RECONCILE,
      actor.id,
      requestHash,
    );
    if (replayed !== null) return replayed;

    const event = await this.deps.payments.findPaymentEventById(eventId);
    if (event === null) throw new NotFoundError('El movimiento de cobro solicitado no existe.');
    if (event.version !== input.version) {
      throw new ConflictError('El movimiento de cobro ha sido modificado por otro usuario. Recargue la vista e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT', expectedVersion: input.version, currentVersion: event.version },
      });
    }

    const today = this.today();
    await this.deps.periodGuard.assertPeriodOpen(today);

    const invoiceViews = new Map<string, InvoiceView>();
    const targetInvoices = new Map<string, TargetInvoiceForManualReconciliation>();
    for (const alloc of input.imputaciones) {
      const inv = await this.deps.invoices.findView(alloc.facturaId);
      if (inv === null) {
        throw new NotFoundError(`La factura solicitada (${alloc.facturaId}) no existe.`);
      }
      invoiceViews.set(inv.id, inv);
      targetInvoices.set(inv.id, {
        facturaId: inv.id,
        numeroFactura: inv.numeroFactura,
        clienteId: inv.clienteId,
        estado: inv.estado,
        divisa: inv.divisa,
        importeTotalCents: inv.importeTotalCents,
        saldoPendienteCents: inv.saldoPendienteCents,
      });
    }

    const plan = buildManualReconciliationPlan({
      eventImporteCents: event.importeCents,
      eventImporteImputadoCents: event.importeImputadoCents,
      eventDivisa: event.divisa,
      allocations: input.imputaciones,
      invoicesById: targetInvoices,
    });

    const now = nowUtcIso(this.clock);
    const discrepancy = await this.deps.payments.findDiscrepancyByEventId(eventId);
    const reconciliations = [];
    const invoiceUpdates = [];
    const newlyPaid: Array<{ facturaId: string; fromEstado: string; conciliacionId: string }> = [];

    for (const outcome of plan.imputaciones) {
      const inv = invoiceViews.get(outcome.facturaId)!;
      const reconciliationId = this.newId();
      let nuevoEstado = inv.estado;
      if (outcome.quedaPagada) {
        const entity = buildFacturaEntity(inv);
        const transition = entity.marcarPagada({
          conciliacionId: reconciliationId,
          saldoPendienteTrasPagoCents: 0,
        });
        nuevoEstado = transition.to;
        newlyPaid.push({ facturaId: inv.id, fromEstado: inv.estado, conciliacionId: reconciliationId });
      }

      reconciliations.push({
        id: reconciliationId,
        eventoCobroId: eventId,
        facturaId: inv.id,
        clienteId: inv.clienteId,
        fechaConciliacion: today,
        importeImputadoCents: outcome.importeImputadoCents,
        divisa: event.divisa,
        tipoConciliacion: 'MANUAL' as const,
        reglaOrigen: input.motivo,
        estado: 'ACTIVA' as const,
        conciliadoPorUsuarioId: actor.id,
        motivoReversion: null,
        revertidoPorUsuarioId: null,
        revertidoEn: null,
        createdAt: now,
        updatedAt: now,
      });

      invoiceUpdates.push({
        facturaId: inv.id,
        expectedVersion: inv.version,
        nuevoEstado,
        nuevoSaldoPendienteCents: outcome.nuevoSaldoPendienteCents,
      });
    }

    const willResolveDiscrepancy =
      discrepancy !== null && !discrepancy.resuelta && (input.resolverDiscrepancia || plan.nuevoImporteDisponibleEventoCents === 0);

    const nuevoEstadoEvento: EstadoCobro =
      plan.nuevoImporteDisponibleEventoCents === 0
        ? 'CONCILIADO'
        : willResolveDiscrepancy
          ? 'PROCESADO'
          : event.estado === 'PENDIENTE'
            ? 'PROCESADO'
            : event.estado;

    const clearRouting = nuevoEstadoEvento === 'CONCILIADO' || willResolveDiscrepancy;
    const applied = await this.deps.payments.persistManualReconciliation({
      eventId,
      expectedEventVersion: event.version,
      nuevoImporteImputadoCents: plan.nuevoImporteImputadoEventoCents,
      nuevoEstadoEvento,
      nuevoEnrutamientoAlerta: clearRouting ? 'NINGUNO' : event.enrutamientoAlerta,
      nuevoResponsableAlertaUsuarioId: clearRouting ? null : event.responsableAlertaUsuarioId,
      reconciliations,
      invoiceUpdates,
      resolveDiscrepancy:
        willResolveDiscrepancy && discrepancy !== null
          ? {
              discrepancyId: discrepancy.id,
              notas: input.notasResolucion?.trim() || input.motivo,
              resueltaPorUsuarioId: actor.id,
            }
          : null,
      now,
    });

    if (!applied) {
      throw new ConflictError('El movimiento de cobro o alguna factura destino fue modificada concurrentemente. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    for (const r of reconciliations) {
      await this.publish(actor, AUDIT_ACTIONS.PAYMENT_RECONCILED_MANUAL, AUDIT_ENTITIES.CONCILIACION_PAGO, r.id, ctx, {
        after: {
          eventoCobroId: eventId,
          facturaId: r.facturaId,
          clienteId: r.clienteId,
          importeImputadoCents: r.importeImputadoCents,
          divisa: r.divisa,
        },
        motivo: input.motivo,
      });
    }

    for (const paid of newlyPaid) {
      await this.publish(actor, AUDIT_ACTIONS.INVOICE_MARKED_PAID, AUDIT_ENTITIES.FACTURA, paid.facturaId, ctx, {
        before: { estado: paid.fromEstado },
        after: {
          estado: 'PAGADA',
          saldoPendienteCents: 0,
          conciliacionId: paid.conciliacionId,
          eventoCobroId: eventId,
        },
        motivo: `Conciliación manual ${paid.conciliacionId}: ${input.motivo}`,
      });
    }

    if (willResolveDiscrepancy && discrepancy !== null) {
      await this.publish(
        actor,
        AUDIT_ACTIONS.PAYMENT_DISCREPANCY_RESOLVED,
        AUDIT_ENTITIES.DISCREPANCIA_COBRO,
        discrepancy.id,
        ctx,
        {
          before: { resuelta: false },
          after: { resuelta: true, eventoCobroId: eventId },
          motivo: input.notasResolucion?.trim() || input.motivo,
        },
      );
    }

    const detail = await this.loadPaymentEventDetail(eventId);
    await this.storeIdempotency(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.PAYMENT_RECONCILE,
      actor.id,
      requestHash,
      200,
      eventId,
      detail,
    );
    return { statusCode: 200, body: detail, replayed: false };
  }

  async revertReconciliation(
    actor: AuthenticatedActor,
    reconciliationId: string,
    input: RevertReconciliationInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<RevertReconciliationResponse>> {
    const requestHash = await computeRequestHash(reconciliationId, input);
    const replayed = await this.checkIdempotency<RevertReconciliationResponse>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.PAYMENT_REVERT,
      actor.id,
      requestHash,
    );
    if (replayed !== null) return replayed;

    const reconciliation = await this.deps.payments.findReconciliationById(reconciliationId);
    if (reconciliation === null) throw new NotFoundError('La conciliación de pago solicitada no existe.');

    const [event, invoice, discrepancy] = await Promise.all([
      this.deps.payments.findPaymentEventById(reconciliation.eventoCobroId),
      this.deps.invoices.findView(reconciliation.facturaId),
      this.deps.payments.findDiscrepancyByEventId(reconciliation.eventoCobroId),
    ]);
    if (event === null) throw new NotFoundError('El movimiento de cobro asociado no existe.');
    if (invoice === null) throw new NotFoundError('La factura asociada no existe.');

    const calc = calculateReconciliationRevert({
      reconciliationEstado: reconciliation.estado,
      reconciliationImporteCents: reconciliation.importeImputadoCents,
      invoiceEstado: invoice.estado,
      invoiceImporteTotalCents: invoice.importeTotalCents,
      invoiceSaldoPendienteCents: invoice.saldoPendienteCents,
      eventImporteImputadoCents: event.importeImputadoCents,
    });

    const today = this.today();
    await this.deps.periodGuard.assertPeriodOpen(today);

    let nuevoEstadoFactura = invoice.estado;
    if (calc.facturaEstabaPagada) {
      // Patrón State: PagadaState.revertirPago decide transición a EMITIDA o VENCIDA.
      const entity = buildFacturaEntity(invoice);
      const outcome = entity.revertirPago({
        conciliacionId: reconciliation.id,
        motivo: input.motivo,
        nuevoSaldoPendienteCents: calc.nuevoSaldoPendienteFacturaCents,
        today,
      });
      nuevoEstadoFactura = outcome.to;
    }

    const hasOpenDiscrepancy = discrepancy !== null && !discrepancy.resuelta;
    const nuevoEstadoEvento: EstadoCobro =
      hasOpenDiscrepancy ? 'CON_DISCREPANCIA' : calc.nuevoImporteImputadoEventoCents === 0 ? 'PENDIENTE' : 'PROCESADO';

    const now = nowUtcIso(this.clock);
    const applied = await this.deps.payments.persistRevertReconciliation({
      reconciliationId: reconciliation.id,
      accion: input.accion,
      motivo: input.motivo,
      revertidoPorUsuarioId: actor.id,
      facturaId: invoice.id,
      expectedInvoiceVersion: invoice.version,
      nuevoEstadoFactura,
      nuevoSaldoPendienteFacturaCents: calc.nuevoSaldoPendienteFacturaCents,
      eventoCobroId: event.id,
      expectedEventVersion: event.version,
      nuevoImporteImputadoEventoCents: calc.nuevoImporteImputadoEventoCents,
      nuevoEstadoEvento,
      now,
    });

    if (!applied) {
      throw new ConflictError('La conciliación, el movimiento o la factura fue modificada concurrentemente. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    await this.publish(
      actor,
      AUDIT_ACTIONS.PAYMENT_RECONCILIATION_REVERTED,
      AUDIT_ENTITIES.CONCILIACION_PAGO,
      reconciliation.id,
      ctx,
      {
        before: {
          estadoConciliacion: 'ACTIVA',
          facturaEstado: invoice.estado,
          facturaSaldoPendienteCents: invoice.saldoPendienteCents,
          eventoImporteImputadoCents: event.importeImputadoCents,
        },
        after: {
          estadoConciliacion: input.accion,
          facturaId: invoice.id,
          facturaEstado: nuevoEstadoFactura,
          facturaSaldoPendienteCents: calc.nuevoSaldoPendienteFacturaCents,
          eventoCobroId: event.id,
          eventoImporteImputadoCents: calc.nuevoImporteImputadoEventoCents,
        },
        motivo: input.motivo,
      },
    );

    const [updatedRec, updatedEvent] = await Promise.all([
      this.deps.payments.findReconciliationById(reconciliation.id),
      this.loadPaymentEventDetail(event.id),
    ]);
    const userIds = [
      updatedRec?.conciliadoPorUsuarioId,
      updatedRec?.revertidoPorUsuarioId,
    ].filter((u): u is string => Boolean(u));
    const users = await this.deps.payments.findUserRefs(userIds);

    const body: RevertReconciliationResponse = {
      reconciliation: toReconciliationDto(updatedRec!, users),
      event: updatedEvent,
      facturaEstadoNuevo: nuevoEstadoFactura,
      facturaSaldoPendienteNuevoCents: calc.nuevoSaldoPendienteFacturaCents,
    };
    await this.storeIdempotency(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.PAYMENT_REVERT,
      actor.id,
      requestHash,
      200,
      reconciliation.id,
      body,
    );
    return { statusCode: 200, body, replayed: false };
  }

  /* ---------------------------------- 4. Resumen por factura ---------------------------------- */

  async getInvoicePaymentSummary(_actor: AuthenticatedActor, facturaId: string): Promise<InvoicePaymentSummaryDto> {
    const invoice = await this.deps.invoices.findView(facturaId);
    if (invoice === null) throw new NotFoundError('La factura solicitada no existe.');

    const [reconciliations, incidents, badDebtCases] = await Promise.all([
      this.deps.payments.listReconciliationsByInvoiceId(facturaId),
      this.deps.payments.listIncidentsByInvoiceId(facturaId),
      this.deps.payments.listBadDebtCasesByInvoiceId(facturaId),
    ]);

    const userIds: string[] = [];
    for (const r of reconciliations) {
      if (r.conciliadoPorUsuarioId) userIds.push(r.conciliadoPorUsuarioId);
      if (r.revertidoPorUsuarioId) userIds.push(r.revertidoPorUsuarioId);
    }
    for (const inc of incidents) {
      if (inc.creadoPorUsuarioId) userIds.push(inc.creadoPorUsuarioId);
      if (inc.asignadoAUsuarioId) userIds.push(inc.asignadoAUsuarioId);
      if (inc.resueltoPorUsuarioId) userIds.push(inc.resueltoPorUsuarioId);
    }
    for (const exp of badDebtCases) {
      userIds.push(exp.solicitadoPorUsuarioId);
      if (exp.resueltoPorUsuarioId) userIds.push(exp.resueltoPorUsuarioId);
    }
    const users = await this.deps.payments.findUserRefs(userIds);

    let totalCobrado = cents(0);
    for (const r of reconciliations) {
      if (r.estado === 'ACTIVA') {
        totalCobrado = addCents(totalCobrado, cents(r.importeImputadoCents));
      }
    }

    return {
      facturaId: invoice.id,
      numeroFactura: invoice.numeroFactura,
      estado: invoice.estado,
      divisa: invoice.divisa,
      importeTotalCents: invoice.importeTotalCents,
      totalCobradoActivoCents: totalCobrado,
      saldoPendienteCents: invoice.saldoPendienteCents,
      conciliaciones: reconciliations.map((r) => toReconciliationDto(r, users)),
      incidencias: incidents.map((i) => toIncidentDto(i, users)),
      expedientesIncobrables: badDebtCases.map((e) => toBadDebtDto(e, users)),
    };
  }

  /* ---------------------------------- 5. Incidencias de facturación ---------------------------------- */

  async listIncidents(
    _actor: AuthenticatedActor,
    query: ListIncidentsQuery,
    scope: AccessScopeFilter,
  ): Promise<IncidentsListResponse> {
    const { items, total } = await this.deps.payments.listIncidents(query, scope);
    const userIds: string[] = [];
    for (const i of items) {
      if (i.creadoPorUsuarioId) userIds.push(i.creadoPorUsuarioId);
      if (i.asignadoAUsuarioId) userIds.push(i.asignadoAUsuarioId);
      if (i.resueltoPorUsuarioId) userIds.push(i.resueltoPorUsuarioId);
    }
    const users = await this.deps.payments.findUserRefs(userIds);
    return {
      items: items.map((i) => toIncidentDto(i, users)),
      pagination: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async createIncident(
    actor: AuthenticatedActor,
    input: CreateIncidentInput,
    ctx: RequestContext,
  ): Promise<IncidentDto> {
    const client = await this.deps.clients.findById(input.clienteId);
    if (client === null) throw new NotFoundError('El cliente solicitado no existe.');

    const facturaId = input.facturaId ?? null;
    if (facturaId !== null) {
      const invoice = await this.deps.invoices.findView(facturaId);
      if (invoice === null) throw new NotFoundError('La factura solicitada no existe.');
      if (invoice.clienteId !== input.clienteId) {
        throw new UnprocessableEntityError('La factura seleccionada no pertenece al cliente indicado.', {
          details: { rule: 'INVOICE_CLIENT_MISMATCH', clienteId: input.clienteId, facturaClienteId: invoice.clienteId },
        });
      }
    }

    const today = this.today();
    const fechaRevision = input.fechaRevision ? parseBusinessDate(input.fechaRevision) : null;
    assertValidIncidentReviewDate(today, fechaRevision);

    if (input.pausarRecordatorios) {
      assertIncidentCanPauseReminders(facturaId);
    }

    const now = nowUtcIso(this.clock);
    const id = this.newId();
    const shouldPause = input.pausarRecordatorios && facturaId !== null;
    const beforeCtrl = shouldPause ? await this.deps.deliveries.getCommunicationControl(facturaId) : null;
    const pauseControl: CommunicationControlRecord | null = shouldPause
      ? {
          facturaId,
          recordatoriosPausados: true,
          motivoPausa: 'INCIDENCIA',
          detallePausa: input.motivo,
          pausadoEn: now,
          pausadoPorUsuarioId: actor.id,
          fechaRevision,
          reanudadoEn: null,
          reanudadoPorUsuarioId: null,
          updatedAt: now,
        }
      : null;
    // Incidencia y pausa de recordatorios se persisten en un único batch atómico (FR-61, CLAUDE.md §3).
    await this.deps.payments.insertIncident({
      id,
      clienteId: input.clienteId,
      facturaId,
      discrepanciaCobroId: null,
      origen: 'MANUAL',
      claveOrigenUnica: null,
      titulo: input.titulo,
      descripcion: input.descripcion,
      motivo: input.motivo,
      fechaApertura: today,
      fechaRevision,
      prioridad: input.prioridad,
      estado: 'ABIERTA',
      recordatoriosPausados: input.pausarRecordatorios,
      resolucion: null,
      fechaResolucion: null,
      creadoPorUsuarioId: actor.id,
      asignadoAUsuarioId: actor.id,
      resueltoPorUsuarioId: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    }, pauseControl);

    if (pauseControl !== null && facturaId !== null) {
      await this.publish(
        actor,
        AUDIT_ACTIONS.REMINDERS_PAUSED,
        AUDIT_ENTITIES.CONTROL_COMUNICACION_FACTURA,
        facturaId,
        ctx,
        {
          before: beforeCtrl ? { recordatoriosPausados: beforeCtrl.recordatoriosPausados, motivoPausa: beforeCtrl.motivoPausa } : null,
          after: { facturaId, recordatoriosPausados: true, motivoPausa: 'INCIDENCIA', incidenciaId: id, fechaRevision },
          motivo: input.motivo,
        },
      );
    }

    await this.publish(actor, AUDIT_ACTIONS.INCIDENT_CREATED, AUDIT_ENTITIES.INCIDENCIA_FACTURACION, id, ctx, {
      after: {
        clienteId: input.clienteId,
        facturaId,
        titulo: input.titulo,
        prioridad: input.prioridad,
        recordatoriosPausados: input.pausarRecordatorios,
        fechaRevision,
      },
      motivo: input.motivo,
    });

    return this.getIncident(actor, id);
  }

  async getIncident(_actor: AuthenticatedActor, id: string): Promise<IncidentDto> {
    const inc = await this.deps.payments.findIncidentById(id);
    if (inc === null) throw new NotFoundError('La incidencia solicitada no existe.');
    const userIds = [inc.creadoPorUsuarioId, inc.asignadoAUsuarioId, inc.resueltoPorUsuarioId].filter(
      (u): u is string => Boolean(u),
    );
    const users = await this.deps.payments.findUserRefs(userIds);
    return toIncidentDto(inc, users);
  }

  async updateIncident(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateIncidentInput,
    ctx: RequestContext,
  ): Promise<IncidentDto> {
    const current = await this.deps.payments.findIncidentById(id);
    if (current === null) throw new NotFoundError('La incidencia solicitada no existe.');
    if (current.version !== input.version) {
      throw new ConflictError('La incidencia ha sido modificada por otro usuario. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT', expectedVersion: input.version, currentVersion: current.version },
      });
    }

    if (input.estado !== undefined) {
      assertIncidentTransition(current.estado, input.estado);
    }
    const nextReviewDate =
      input.fechaRevision === undefined
        ? current.fechaRevision
        : input.fechaRevision === null
          ? null
          : parseBusinessDate(input.fechaRevision);
    assertValidIncidentReviewDate(current.fechaApertura, nextReviewDate);

    const now = nowUtcIso(this.clock);
    const updated = await this.deps.payments.updateIncident(
      id,
      input.version,
      {
        ...(input.titulo !== undefined ? { titulo: input.titulo } : {}),
        ...(input.descripcion !== undefined ? { descripcion: input.descripcion } : {}),
        ...(input.motivo !== undefined ? { motivo: input.motivo } : {}),
        ...(input.prioridad !== undefined ? { prioridad: input.prioridad } : {}),
        ...(input.estado !== undefined ? { estado: input.estado } : {}),
        ...(input.fechaRevision !== undefined ? { fechaRevision: nextReviewDate } : {}),
        ...(input.asignadoAUsuarioId !== undefined ? { asignadoAUsuarioId: input.asignadoAUsuarioId } : {}),
      },
      now,
    );

    if (updated === null) {
      throw new ConflictError('La incidencia fue modificada concurrentemente. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    await this.publish(actor, AUDIT_ACTIONS.INCIDENT_UPDATED, AUDIT_ENTITIES.INCIDENCIA_FACTURACION, id, ctx, {
      before: {
        titulo: current.titulo,
        prioridad: current.prioridad,
        estado: current.estado,
        fechaRevision: current.fechaRevision,
      },
      after: {
        titulo: updated.titulo,
        prioridad: updated.prioridad,
        estado: updated.estado,
        fechaRevision: updated.fechaRevision,
      },
      motivo: input.motivo ?? null,
    });

    return this.getIncident(actor, id);
  }

  async toggleIncidentRemindersPause(
    actor: AuthenticatedActor,
    id: string,
    input: ToggleIncidentRemindersPauseInput,
    ctx: RequestContext,
  ): Promise<IncidentDto> {
    const current = await this.deps.payments.findIncidentById(id);
    if (current === null) throw new NotFoundError('La incidencia solicitada no existe.');
    if (current.version !== input.version) {
      throw new ConflictError('La incidencia ha sido modificada por otro usuario. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT', expectedVersion: input.version, currentVersion: current.version },
      });
    }

    assertIncidentCanPauseReminders(current.facturaId);
    const facturaId = current.facturaId!;
    const fechaRevision =
      input.fechaRevision === undefined
        ? current.fechaRevision
        : input.fechaRevision === null
          ? null
          : parseBusinessDate(input.fechaRevision);
    assertValidIncidentReviewDate(current.fechaApertura, fechaRevision);

    const now = nowUtcIso(this.clock);
    const beforeCtrl = await this.deps.deliveries.getCommunicationControl(facturaId);
    const nextControl: CommunicationControlRecord = input.pausar
      ? {
          facturaId,
          recordatoriosPausados: true,
          motivoPausa: 'INCIDENCIA',
          detallePausa: input.motivo,
          pausadoEn: now,
          pausadoPorUsuarioId: actor.id,
          fechaRevision,
          reanudadoEn: null,
          reanudadoPorUsuarioId: null,
          updatedAt: now,
        }
      : {
          facturaId,
          recordatoriosPausados: false,
          motivoPausa: beforeCtrl?.motivoPausa ?? 'INCIDENCIA',
          detallePausa: beforeCtrl?.detallePausa ?? input.motivo,
          pausadoEn: beforeCtrl?.pausadoEn ?? null,
          pausadoPorUsuarioId: beforeCtrl?.pausadoPorUsuarioId ?? null,
          fechaRevision: null,
          reanudadoEn: now,
          reanudadoPorUsuarioId: actor.id,
          updatedAt: now,
        };
    // Incidencia y control de comunicación se actualizan en un único batch atómico (FR-61, CLAUDE.md §3).
    const updated = await this.deps.payments.updateIncident(
      id,
      input.version,
      {
        recordatoriosPausados: input.pausar,
        ...(input.fechaRevision !== undefined ? { fechaRevision } : {}),
      },
      now,
      nextControl,
    );
    if (updated === null) {
      throw new ConflictError('La incidencia fue modificada concurrentemente. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    if (input.pausar) {
      await this.publish(
        actor,
        AUDIT_ACTIONS.REMINDERS_PAUSED,
        AUDIT_ENTITIES.CONTROL_COMUNICACION_FACTURA,
        facturaId,
        ctx,
        {
          before: beforeCtrl ? { recordatoriosPausados: beforeCtrl.recordatoriosPausados, motivoPausa: beforeCtrl.motivoPausa } : null,
          after: { facturaId, recordatoriosPausados: true, motivoPausa: 'INCIDENCIA', incidenciaId: id, fechaRevision },
          motivo: input.motivo,
        },
      );
    } else {
      await this.publish(
        actor,
        AUDIT_ACTIONS.REMINDERS_RESUMED,
        AUDIT_ENTITIES.CONTROL_COMUNICACION_FACTURA,
        facturaId,
        ctx,
        {
          before: beforeCtrl ? { recordatoriosPausados: beforeCtrl.recordatoriosPausados } : null,
          after: { facturaId, recordatoriosPausados: false, incidenciaId: id },
          motivo: input.motivo,
        },
      );
    }

    await this.publish(actor, AUDIT_ACTIONS.INCIDENT_UPDATED, AUDIT_ENTITIES.INCIDENCIA_FACTURACION, id, ctx, {
      before: { recordatoriosPausados: current.recordatoriosPausados },
      after: { recordatoriosPausados: input.pausar, fechaRevision },
      motivo: input.motivo,
    });

    return this.getIncident(actor, id);
  }

  async resolveIncident(
    actor: AuthenticatedActor,
    id: string,
    input: ResolveIncidentInput,
    ctx: RequestContext,
  ): Promise<IncidentDto> {
    const current = await this.deps.payments.findIncidentById(id);
    if (current === null) throw new NotFoundError('La incidencia solicitada no existe.');
    if (current.version !== input.version) {
      throw new ConflictError('La incidencia ha sido modificada por otro usuario. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT', expectedVersion: input.version, currentVersion: current.version },
      });
    }

    // Cierre directo validado como → RESUELTA → CERRADA: nunca se cierra sin resolución registrada.
    const targetEstado = assertIncidentResolution(current.estado, input.cerrarDirectamente);

    const today = this.today();
    const now = nowUtcIso(this.clock);
    const shouldResume = input.reanudarRecordatorios && current.facturaId !== null;
    const beforeCtrl =
      shouldResume && current.facturaId !== null
        ? await this.deps.deliveries.getCommunicationControl(current.facturaId)
        : null;
    const resumeControl: CommunicationControlRecord | null =
      beforeCtrl !== null && beforeCtrl.recordatoriosPausados
        ? {
            ...beforeCtrl,
            recordatoriosPausados: false,
            reanudadoEn: now,
            reanudadoPorUsuarioId: actor.id,
            updatedAt: now,
          }
        : null;

    // Resolución y reanudación de recordatorios en un único batch atómico (FR-61, CLAUDE.md §3).
    const updated = await this.deps.payments.updateIncident(
      id,
      input.version,
      {
        estado: targetEstado,
        resolucion: input.resolucion,
        fechaResolucion: today,
        resueltoPorUsuarioId: actor.id,
        ...(shouldResume ? { recordatoriosPausados: false } : {}),
      },
      now,
      resumeControl,
    );
    if (updated === null) {
      throw new ConflictError('La incidencia fue modificada concurrentemente. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    if (resumeControl !== null && beforeCtrl !== null && current.facturaId !== null) {
      await this.publish(
        actor,
        AUDIT_ACTIONS.REMINDERS_RESUMED,
        AUDIT_ENTITIES.CONTROL_COMUNICACION_FACTURA,
        current.facturaId,
        ctx,
        {
          before: { recordatoriosPausados: true, motivoPausa: beforeCtrl.motivoPausa },
          after: { facturaId: current.facturaId, recordatoriosPausados: false, incidenciaId: id },
          motivo: input.resolucion,
        },
      );
    }

    await this.publish(actor, AUDIT_ACTIONS.INCIDENT_RESOLVED, AUDIT_ENTITIES.INCIDENCIA_FACTURACION, id, ctx, {
      before: { estado: current.estado },
      after: { estado: targetEstado, resolucion: input.resolucion, reanudarRecordatorios: shouldResume },
      motivo: input.resolucion,
    });

    return this.getIncident(actor, id);
  }

  /* ---------------------------------- 6. Expedientes de deuda incobrable ---------------------------------- */

  async listBadDebtCases(
    _actor: AuthenticatedActor,
    query: ListBadDebtCasesQuery,
    scope: AccessScopeFilter,
  ): Promise<BadDebtCasesListResponse> {
    const { items, total } = await this.deps.payments.listBadDebtCases(query, scope);
    const userIds: string[] = [];
    for (const item of items) {
      userIds.push(item.solicitadoPorUsuarioId);
      if (item.resueltoPorUsuarioId) userIds.push(item.resueltoPorUsuarioId);
    }
    const users = await this.deps.payments.findUserRefs(userIds);
    return {
      items: items.map((e) => toBadDebtDto(e, users)),
      pagination: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async createBadDebtCase(
    actor: AuthenticatedActor,
    input: CreateBadDebtCaseInput,
    ctx: RequestContext,
  ): Promise<BadDebtCaseDto> {
    const invoice = await this.deps.invoices.findView(input.facturaId);
    if (invoice === null) throw new NotFoundError('La factura solicitada no existe.');

    assertInvoiceEligibleForBadDebt(invoice.estado, invoice.saldoPendienteCents);

    const today = this.today();
    const now = nowUtcIso(this.clock);
    const id = this.newId();
    const importeMonedaBaseCents = convertBadDebtToBaseCurrency(
      invoice.saldoPendienteCents,
      invoice.tasaCambioMicrosSnapshot,
    );
    const monedaBaseSnapshot = invoice.monedaBaseSnapshot ?? invoice.divisa;

    const inserted = await this.deps.payments.insertBadDebtCase({
      id,
      facturaId: invoice.id,
      clienteId: invoice.clienteId,
      fechaSolicitud: today,
      fechaDeclaracion: null,
      justificacion: input.justificacion,
      documentacion: input.documentacion?.trim() || null,
      importeIncobrableCents: invoice.saldoPendienteCents,
      divisa: invoice.divisa,
      importeMonedaBaseCents,
      monedaBaseSnapshot,
      estado: 'PENDIENTE',
      solicitadoPorUsuarioId: actor.id,
      resueltoPorUsuarioId: null,
      resueltoEn: null,
      comentariosResolucion: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    if (!inserted.ok) {
      throw new ConflictError('Ya existe un expediente de deuda incobrable pendiente o aprobado para esta factura.', {
        details: { rule: 'ACTIVE_BAD_DEBT_CASE_EXISTS', facturaId: invoice.id },
      });
    }

    await this.publish(actor, AUDIT_ACTIONS.BAD_DEBT_REQUESTED, AUDIT_ENTITIES.EXPEDIENTE_INCOBRABLE, id, ctx, {
      after: {
        facturaId: invoice.id,
        clienteId: invoice.clienteId,
        importeIncobrableCents: invoice.saldoPendienteCents,
        divisa: invoice.divisa,
        importeMonedaBaseCents,
        monedaBaseSnapshot,
      },
      motivo: input.justificacion,
    });

    return this.getBadDebtCase(actor, id);
  }

  async getBadDebtCase(_actor: AuthenticatedActor, id: string): Promise<BadDebtCaseDto> {
    const exp = await this.deps.payments.findBadDebtCaseById(id);
    if (exp === null) throw new NotFoundError('El expediente de deuda incobrable solicitado no existe.');
    const userIds = [exp.solicitadoPorUsuarioId, exp.resueltoPorUsuarioId].filter((u): u is string => Boolean(u));
    const users = await this.deps.payments.findUserRefs(userIds);
    return toBadDebtDto(exp, users);
  }

  async approveBadDebtCase(
    actor: AuthenticatedActor,
    id: string,
    input: ApproveBadDebtCaseInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<BadDebtCaseDto>> {
    const requestHash = await computeRequestHash(id, input);
    const replayed = await this.checkIdempotency<BadDebtCaseDto>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.BAD_DEBT_APPROVE,
      actor.id,
      requestHash,
    );
    if (replayed !== null) return replayed;

    const current = await this.deps.payments.findBadDebtCaseById(id);
    if (current === null) throw new NotFoundError('El expediente de deuda incobrable solicitado no existe.');
    if (current.estado !== 'PENDIENTE') {
      throw new UnprocessableEntityError(BAD_DEBT_MESSAGES.CASE_NOT_PENDING, {
        details: { rule: 'BAD_DEBT_CASE_NOT_PENDING', estado: current.estado },
      });
    }
    if (current.version !== input.version) {
      throw new ConflictError('El expediente de deuda incobrable fue modificado por otro usuario. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT', expectedVersion: input.version, currentVersion: current.version },
      });
    }

    const invoice = await this.deps.invoices.findView(current.facturaId);
    if (invoice === null) throw new NotFoundError('La factura asociada al expediente no existe.');
    assertInvoiceEligibleForBadDebt(invoice.estado, invoice.saldoPendienteCents);

    const today = this.today();
    await this.deps.periodGuard.assertPeriodOpen(today);

    // Patrón State: Factura.marcarIncobrable exige expediente aprobado y preserva saldo_pendiente_cents (> 0).
    const entity = buildFacturaEntity(invoice);
    const transition = entity.marcarIncobrable({
      expedienteIncobrableId: current.id,
      expedienteAprobado: true,
    });

    const now = nowUtcIso(this.clock);
    const applied = await this.deps.payments.approveBadDebtAtomically({
      caseId: current.id,
      expectedCaseVersion: current.version,
      facturaId: invoice.id,
      expectedInvoiceVersion: invoice.version,
      fechaDeclaracion: today,
      resueltoPorUsuarioId: actor.id,
      comentariosResolucion: input.comentariosResolucion?.trim() || null,
      motivoEstadoFactura: transition.motivo ?? `Expediente ${current.id}`,
      now,
    });

    if (!applied) {
      throw new ConflictError('El expediente o la factura fue modificado concurrentemente. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    await this.publish(actor, AUDIT_ACTIONS.BAD_DEBT_APPROVED, AUDIT_ENTITIES.EXPEDIENTE_INCOBRABLE, current.id, ctx, {
      before: { estado: 'PENDIENTE' },
      after: {
        estado: 'APROBADO',
        facturaId: invoice.id,
        fechaDeclaracion: today,
        importeIncobrableCents: current.importeIncobrableCents,
        importeMonedaBaseCents: current.importeMonedaBaseCents,
      },
      motivo: input.comentariosResolucion?.trim() || current.justificacion,
    });

    await this.publish(
      actor,
      AUDIT_ACTIONS.INVOICE_MARKED_UNCOLLECTIBLE,
      AUDIT_ENTITIES.FACTURA,
      invoice.id,
      ctx,
      {
        before: { estado: invoice.estado, saldoPendienteCents: invoice.saldoPendienteCents },
        after: {
          estado: 'INCOBRABLE',
          saldoPendienteCents: invoice.saldoPendienteCents,
          expedienteIncobrableId: current.id,
        },
        motivo: `Expediente de deuda incobrable ${current.id} aprobado (FR-62, RB-22).`,
      },
    );

    const dto = await this.getBadDebtCase(actor, current.id);
    await this.storeIdempotency(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.BAD_DEBT_APPROVE,
      actor.id,
      requestHash,
      200,
      current.id,
      dto,
    );
    return { statusCode: 200, body: dto, replayed: false };
  }

  async rejectBadDebtCase(
    actor: AuthenticatedActor,
    id: string,
    input: RejectBadDebtCaseInput,
    ctx: RequestContext,
  ): Promise<BadDebtCaseDto> {
    const current = await this.deps.payments.findBadDebtCaseById(id);
    if (current === null) throw new NotFoundError('El expediente de deuda incobrable solicitado no existe.');
    if (current.estado !== 'PENDIENTE') {
      throw new UnprocessableEntityError(BAD_DEBT_MESSAGES.CASE_NOT_PENDING, {
        details: { rule: 'BAD_DEBT_CASE_NOT_PENDING', estado: current.estado },
      });
    }
    if (current.version !== input.version) {
      throw new ConflictError('El expediente de deuda incobrable fue modificado por otro usuario. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT', expectedVersion: input.version, currentVersion: current.version },
      });
    }

    const now = nowUtcIso(this.clock);
    const updated = await this.deps.payments.rejectBadDebtCase(
      current.id,
      input.version,
      actor.id,
      input.comentariosResolucion,
      now,
    );
    if (updated === null) {
      throw new ConflictError('El expediente de deuda incobrable fue modificado concurrentemente. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    await this.publish(actor, AUDIT_ACTIONS.BAD_DEBT_REJECTED, AUDIT_ENTITIES.EXPEDIENTE_INCOBRABLE, current.id, ctx, {
      before: { estado: 'PENDIENTE' },
      after: { estado: 'RECHAZADO', facturaId: current.facturaId },
      motivo: input.comentariosResolucion,
    });

    return this.getBadDebtCase(actor, current.id);
  }
}
