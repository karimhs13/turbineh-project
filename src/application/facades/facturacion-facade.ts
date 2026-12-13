import { evaluateInvoiceApprovalRequirement, type ApprovalThresholds } from '../../domain/billing/approval-rules';
import {
  calculateCreditNoteBalanceImpact,
  calculateCreditNoteDraft,
  computeRemainingRectifiableCents,
  isInvoiceRectifiable,
} from '../../domain/billing/credit-note-rules';
import { assertCentroCosteAsignable, FacturaBuilder, type BuiltFacturaDraft, type CentroCosteRef } from '../../domain/billing/factura-builder';
import type { Factura } from '../../domain/billing/factura';
import type { FacturaAccion, FacturaTransitionOutcome } from '../../domain/billing/factura-state';
import {
  buildFiscalEmissionSnapshot,
  evaluateEmissionReadiness,
  serializeFiscalSnapshot,
  type EmissionReadiness,
  type FiscalEmissionSnapshot,
} from '../../domain/billing/fiscal-snapshot';
import { calculateDocument, calculateDocumentTotals, type CalculatedLine, type LineInput } from '../../domain/billing/line-calculator';
import { CreditNotePdfGenerator } from '../../infrastructure/pdf/credit-note-pdf-generator';
import { InvoicePdfGenerator } from '../../infrastructure/pdf/invoice-pdf-generator';
import {
  ALREADY_CONVERTED_MESSAGE,
  assertConvertible,
  assertPresupuestoEditable,
  isCaducadoPorFecha,
  operacionesPermitidasPresupuesto,
  transicionPresupuesto,
  type PresupuestoAccion,
} from '../../domain/billing/presupuesto-rules';
import { evaluateClientBillingReadiness, type ClientBillingReadiness } from '../../domain/clients/client-state';
import type { AccessControlService } from '../../domain/security/access-control';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, type AuditAction } from '../../domain/security/audit-actions';
import { PERMISOS, type PermisoCodigo } from '../../domain/security/roles';
import { compareBusinessDates, nowUtcIso, parseBusinessDate, toBusinessDate, type BusinessDate } from '../../shared/datetime';
import { ConflictError, NotFoundError, ServiceUnavailableError, UnprocessableEntityError } from '../../shared/errors';
import {
  basisPoints,
  cents,
  convertCentsWithRateMicros,
  IDENTITY_RATE,
  rateMicros,
  rateMicrosToDecimalString,
  type RateMicros,
} from '../../shared/money';
import { buildPaginationMeta, type PaginationMeta } from '../../shared/schemas/common';
import type {
  ApproveAndEmitCreditNoteRequest,
  ApproveCreditNoteResponse,
  CreateCreditNoteRequest,
  CreditNoteDetail,
  CreditNoteLineDto,
  CreditNotesListQuery,
  CreditNotesListResponse,
  CreditNoteSummaryItem,
  InvoiceCreditNotesResponse,
  RejectCreditNoteRequest,
} from '../../shared/schemas/credit-notes';
import type {
  ApproveInvoice,
  CancelInvoice,
  CreateInvoiceRequest,
  EmissionIssue,
  EmissionPreviewDto,
  EmissionPreviewQuery,
  EmitInvoiceRequest,
  EmitInvoiceResponse,
  InvoiceDetail,
  InvoicesListQuery,
  InvoiceSummary,
  RejectInvoiceApproval,
  RequestInvoiceApproval,
  SimpleVersion,
  UpdateInvoiceRequest,
} from '../../shared/schemas/invoices';
import type {
  AcceptQuoteRequest,
  ConvertQuoteRequest,
  CreateQuoteRequest,
  QuoteDetail,
  QuotesListQuery,
  QuoteSummary,
  QuoteVersionRequest,
  RejectQuoteRequest,
  UpdateQuoteRequest,
} from '../../shared/schemas/quotes';
import { formatSeriesNumber } from '../billing/catalog-service';
import {
  computeRequestHash,
  IDEMPOTENCY_KEY_REUSED_MESSAGE,
  IDEMPOTENCY_OPERATIONS,
  IDEMPOTENCY_TTL_MS,
  type IdempotencyOperation,
} from '../billing/idempotency';
import {
  lineRecordToInput,
  parseFiscalSnapshot,
  toFacturaEntity,
  toInvoiceSummary,
  toLineDto,
  toLineRecords,
  toQuoteSummary,
  toTaxBreakdownDto,
  totalsFromLines,
} from '../billing/mappers';
import {
  IDEMPOTENCY_PENDING_BODY,
  type BillingConfigRecord,
  type CreditNoteLineRecord,
  type CreditNoteRecord,
  type CreditNoteView,
  type ExchangeRateRecord,
  type IAccountingPeriodGuard,
  type IBillingCategoryRepository,
  type IBillingConfigRepository,
  type ICatalogRepository,
  type ICostCenterRepository,
  type ICreditNoteRepository,
  type IdempotencyRecord,
  type IdempotencyReservation,
  type IExchangeRateRepository,
  type IIdempotencyRepository,
  type IInvoiceRepository,
  type InvoiceDraftChanges,
  type InvoiceRecord,
  type InvoiceView,
  type IQuoteRepository,
  type ISeriesRepository,
  type LineRecord,
  type QuoteView,
  type SeriesRecord,
} from '../billing/ports';
import type { DocumentoRecord, IDocumentRepository, IDocumentStorageService, StoredDocumentStream } from '../documents/ports';
import type { AccessScopeFilter, ClientAggregate, IClientPortfolioResolver, IClientRepository, IContactRepository, UserRef } from '../clients/ports';
import { readinessContacts } from '../clients/client-service';
import { ScopeEvaluator, versionConflict, VIA_TO_DTO } from '../clients/shared';
import type { IDomainEventBus } from '../events/domain-event';
import type { IComunicacionesFacade } from './comunicaciones-facade';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import { isUniqueViolation } from '../../infrastructure/db/repositories/scope-sql';

export interface CreateAndEmitRecurringInvoiceInput {
  actor: AuthenticatedActor | null;
  ctx: RequestContext;
  suscripcionId: string;
  clienteId: string;
  divisa: string;
  fechaEmision: BusinessDate;
  fechaVencimiento: BusinessDate;
  periodoFacturado: BusinessDate;
  descripcionLinea: string;
  precioUnitarioCents: number;
  impuestoBps: number;
  creadoPorUsuarioId: string;
  categoriaFacturaId?: string | null;
  notas?: string | null;
}

export interface CreateAndEmitRecurringInvoiceResult {
  facturaId: string;
  numeroFactura: string;
  estadoEntrega: 'PENDIENTE' | 'ENTREGADA' | 'PARCIAL' | 'FALLIDA';
  importeTotalCents: number;
  divisa: string;
  pdfDocumentId: string;
}

export interface MarkInvoiceOverdueAutomatedResult {
  transitioned: boolean;
  numeroFactura: string | null;
  reason?: string;
}

export interface IdempotentResult<T> {
  statusCode: number;
  body: T;
  replayed: boolean;
}

export interface InvoicesPage {
  items: InvoiceSummary[];
  pagination: PaginationMeta;
}

export interface QuotesPage {
  items: QuoteSummary[];
  pagination: PaginationMeta;
}

/**
 * Patrón **Facade** — punto de entrada único (siempre detrás de `AuthorizationServiceProxy`) al ciclo de vida de
 * `Presupuesto` y `Factura`. Coordina `FacturaBuilder` (Builder), `Factura`/`IFacturaState` (State), la preparación
 * del cliente (RB-04), el guardián de periodo (RB-08), la tasa de cambio histórica (FR-30), la numeración atómica
 * (FR-51), la idempotencia (NFR-24) y la auditoría vía `DomainEventBus` (Observer). No decide permisos ni cartera.
 */
export interface IFacturacionFacade {
  /* Presupuestos (FR-86, RB-34) */
  listQuotes(actor: AuthenticatedActor, query: QuotesListQuery, scope: AccessScopeFilter): Promise<QuotesPage>;
  getQuote(actor: AuthenticatedActor, id: string): Promise<QuoteDetail>;
  createQuote(actor: AuthenticatedActor, input: CreateQuoteRequest, ctx: RequestContext): Promise<QuoteDetail>;
  updateQuote(actor: AuthenticatedActor, id: string, input: UpdateQuoteRequest, ctx: RequestContext): Promise<QuoteDetail>;
  sendQuote(actor: AuthenticatedActor, id: string, input: QuoteVersionRequest, ctx: RequestContext): Promise<QuoteDetail>;
  acceptQuote(actor: AuthenticatedActor, id: string, input: AcceptQuoteRequest, ctx: RequestContext): Promise<QuoteDetail>;
  rejectQuote(actor: AuthenticatedActor, id: string, input: RejectQuoteRequest, ctx: RequestContext): Promise<QuoteDetail>;
  expireQuote(actor: AuthenticatedActor, id: string, input: QuoteVersionRequest, ctx: RequestContext): Promise<QuoteDetail>;
  convertQuote(
    actor: AuthenticatedActor,
    id: string,
    input: ConvertQuoteRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ invoice: InvoiceDetail }>>;
  /* Facturas (FR-05, FR-17, FR-49, FR-50, FR-51, FR-58) */
  listInvoices(actor: AuthenticatedActor, query: InvoicesListQuery, scope: AccessScopeFilter): Promise<InvoicesPage>;
  getInvoice(actor: AuthenticatedActor, id: string): Promise<InvoiceDetail>;
  createInvoice(actor: AuthenticatedActor, input: CreateInvoiceRequest, ctx: RequestContext): Promise<InvoiceDetail>;
  updateInvoice(actor: AuthenticatedActor, id: string, input: UpdateInvoiceRequest, ctx: RequestContext): Promise<InvoiceDetail>;
  deleteInvoice(actor: AuthenticatedActor, id: string, ctx: RequestContext): Promise<{ id: string; eliminada: true }>;
  getEmissionPreview(actor: AuthenticatedActor, id: string, query: EmissionPreviewQuery): Promise<EmissionPreviewDto>;
  requestInvoiceApproval(actor: AuthenticatedActor, id: string, input: RequestInvoiceApproval, ctx: RequestContext): Promise<InvoiceDetail>;
  approveInvoice(actor: AuthenticatedActor, id: string, input: ApproveInvoice, ctx: RequestContext): Promise<InvoiceDetail>;
  rejectInvoiceApproval(actor: AuthenticatedActor, id: string, input: RejectInvoiceApproval, ctx: RequestContext): Promise<InvoiceDetail>;
  markInvoiceReady(actor: AuthenticatedActor, id: string, input: SimpleVersion, ctx: RequestContext): Promise<InvoiceDetail>;
  returnInvoiceToDraft(actor: AuthenticatedActor, id: string, input: SimpleVersion, ctx: RequestContext): Promise<InvoiceDetail>;
  emitInvoice(
    actor: AuthenticatedActor,
    id: string,
    input: EmitInvoiceRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<EmitInvoiceResponse>>;
  cancelInvoice(actor: AuthenticatedActor, id: string, input: CancelInvoice, ctx: RequestContext): Promise<InvoiceDetail>;
  markInvoiceOverdue(actor: AuthenticatedActor, id: string, input: SimpleVersion, ctx: RequestContext): Promise<InvoiceDetail>;
  /* PDFs inmutables y vista previa (SLICE-06: FR-08, FR-58, Q-06, NFR-37) */
  previewInvoicePdf(actor: AuthenticatedActor, id: string): Promise<{ bytes: Uint8Array; filename: string }>;
  downloadInvoiceLegalPdf(actor: AuthenticatedActor, id: string, ctx: RequestContext): Promise<StoredDocumentStream>;
  /* Facturas Rectificativas / Notas de Crédito (SLICE-06: FR-87, RB-07, RB-15, RB-22) */
  listCreditNotes(actor: AuthenticatedActor, query: CreditNotesListQuery, scope: AccessScopeFilter): Promise<CreditNotesListResponse>;
  listInvoiceCreditNotes(actor: AuthenticatedActor, invoiceId: string): Promise<InvoiceCreditNotesResponse>;
  getCreditNote(actor: AuthenticatedActor, id: string): Promise<CreditNoteDetail>;
  requestCreditNote(actor: AuthenticatedActor, invoiceId: string, input: CreateCreditNoteRequest, ctx: RequestContext): Promise<CreditNoteDetail>;
  approveAndEmitCreditNote(
    actor: AuthenticatedActor,
    id: string,
    input: ApproveAndEmitCreditNoteRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<ApproveCreditNoteResponse>>;
  rejectCreditNote(actor: AuthenticatedActor, id: string, input: RejectCreditNoteRequest, ctx: RequestContext): Promise<CreditNoteDetail>;
}

export const BILLING_MESSAGES = {
  INVOICE_NOT_FOUND: 'La factura solicitada no existe.',
  QUOTE_NOT_FOUND: 'El presupuesto solicitado no existe.',
  CLIENT_NOT_FOUND: 'El cliente solicitado no existe.',
  CONFIG_MISSING: 'La configuración del emisor no está cargada. Ejecute `npm run db:seed:local`.',
  CATEGORY_INVALID: 'La categoría seleccionada no existe.',
  CATEGORY_INACTIVE: 'La categoría seleccionada está desactivada: elija una categoría activa.',
  COST_CENTER_INVALID: 'El centro de coste seleccionado no existe.',
  CONCEPT_INVALID: 'Alguna línea hace referencia a un concepto de catálogo que no existe.',
  QUOTE_SERIES_MISSING: 'No existe una serie de numeración PRESUPUESTO activa para el año del presupuesto.',
  QUOTE_VALIDITY: 'La fecha de validez no puede ser anterior a la fecha de creación del presupuesto.',
  SERIES_INVALID: 'La serie indicada no es una serie FACTURA activa del año de emisión.',
  EXCHANGE_RATE_MISSING: 'No hay tasa de cambio histórica registrada para convertir la factura a la moneda base en su fecha de emisión (FR-30).',
  CONCURRENT_EMISSION: 'La factura fue modificada o emitida simultáneamente por otro usuario.',
  PREVIEW_IMMUTABLE: 'La factura ya fue emitida o anulada: no admite vista previa de emisión.',
  PREVIEW_PDF_ISSUED: 'La factura ya está emitida o cerrada: descargue el PDF legal definitivo en lugar de la vista previa.',
  INVOICE_NOT_EMITTED: 'La factura aún no ha sido emitida: utilice la vista previa de borrador antes de emitir.',
  CREDIT_NOTE_NOT_FOUND: 'La factura rectificativa solicitada no existe.',
  CREDIT_NOTE_NOT_PENDING: 'Solo se pueden aprobar o rechazar rectificativas en estado PENDIENTE_APROBACION.',
  CREDIT_NOTE_SERIES_INVALID: 'No existe una serie de numeración RECTIFICATIVA activa para el año de emisión.',
  CREDIT_NOTE_CONCURRENT: 'La factura rectificativa o la factura original fueron modificadas simultáneamente por otro usuario.',
  CREDIT_NOTE_SNAPSHOT_MISSING: 'La factura original carece de snapshot fiscal congelado para emitir la rectificativa.',
  DELETE_CONFLICT: 'La factura cambió de estado mientras se eliminaba. Recargue los datos.',
} as const;

/** Acción de dominio → acción auditada (tabla de correspondencia, sin lógica de estado). */
const INVOICE_TRANSITION_AUDIT: Readonly<Partial<Record<FacturaAccion, AuditAction>>> = {
  solicitar_aprobacion: AUDIT_ACTIONS.INVOICE_APPROVAL_REQUESTED,
  aprobar: AUDIT_ACTIONS.INVOICE_APPROVED,
  rechazar_aprobacion: AUDIT_ACTIONS.INVOICE_APPROVAL_REJECTED,
  marcar_lista: AUDIT_ACTIONS.INVOICE_MARKED_READY,
  devolver_a_borrador: AUDIT_ACTIONS.INVOICE_RETURNED_TO_DRAFT,
  anular: AUDIT_ACTIONS.INVOICE_CANCELLED,
  marcar_vencida: AUDIT_ACTIONS.INVOICE_MARKED_OVERDUE,
  marcar_pagada: AUDIT_ACTIONS.INVOICE_MARKED_PAID,
  marcar_rectificada: AUDIT_ACTIONS.INVOICE_MARKED_RECTIFIED,
  marcar_incobrable: AUDIT_ACTIONS.INVOICE_MARKED_UNCOLLECTIBLE,
};

const QUOTE_TRANSITION_AUDIT: Readonly<Partial<Record<PresupuestoAccion, AuditAction>>> = {
  enviar: AUDIT_ACTIONS.QUOTE_SENT,
  aceptar: AUDIT_ACTIONS.QUOTE_ACCEPTED,
  rechazar: AUDIT_ACTIONS.QUOTE_REJECTED,
  caducar: AUDIT_ACTIONS.QUOTE_EXPIRED,
};

export interface FacturacionFacadeDeps {
  config: IBillingConfigRepository;
  invoices: IInvoiceRepository;
  quotes: IQuoteRepository;
  concepts: ICatalogRepository;
  categories: IBillingCategoryRepository;
  costCenters: ICostCenterRepository;
  exchangeRates: IExchangeRateRepository;
  series: ISeriesRepository;
  idempotency: IIdempotencyRepository;
  clients: IClientRepository;
  contacts: IContactRepository;
  portfolio: IClientPortfolioResolver;
  periodGuard: IAccountingPeriodGuard;
  accessControl: AccessControlService;
  eventBus: IDomainEventBus;
  documents: IDocumentRepository;
  documentStorage: IDocumentStorageService;
  creditNotes: ICreditNoteRepository;
  invoicePdfGenerator?: InvoicePdfGenerator;
  creditNotePdfGenerator?: CreditNotePdfGenerator;
  /** SLICE-07: envío automático opcional al emitir (tolerante a fallos, A-17). */
  communications?: Pick<IComunicacionesFacade, 'sendInvoice'>;
  clock?: Clock;
  idGenerator?: () => string;
}

interface ClientBillingInfo {
  agg: ClientAggregate;
  readiness: ClientBillingReadiness;
}

interface ResolvedRate {
  id: string | null;
  tasaMicros: RateMicros;
  fechaRegistro: BusinessDate | null;
  esIdentidad: boolean;
}

/** Instantánea auditable de los campos económicos y de estado de una factura. */
function invoiceSnapshot(r: InvoiceRecord) {
  return {
    estado: r.estado,
    numeroFactura: r.numeroFactura,
    clienteId: r.clienteId,
    tipo: r.tipo,
    divisa: r.divisa,
    fechaEmision: r.fechaEmision,
    fechaVencimiento: r.fechaVencimiento,
    fechaVencimientoPersonalizada: r.fechaVencimientoPersonalizada,
    categoriaFacturaId: r.categoriaFacturaId,
    centroCosteId: r.centroCosteId,
    subtotalBrutoCents: r.subtotalBrutoCents,
    totalDescuentoCents: r.totalDescuentoCents,
    baseImponibleCents: r.baseImponibleCents,
    totalImpuestosCents: r.totalImpuestosCents,
    importeTotalCents: r.importeTotalCents,
    saldoPendienteCents: r.saldoPendienteCents,
    importeTotalMonedaBaseCents: r.importeTotalMonedaBaseCents,
    requiereAprobacion: r.requiereAprobacion,
    version: r.version,
  };
}

function quoteSnapshot(q: QuoteView) {
  return {
    estado: q.estado,
    numeroPresupuesto: q.numeroPresupuesto,
    clienteId: q.clienteId,
    divisa: q.divisa,
    fechaCreacion: q.fechaCreacion,
    fechaValidez: q.fechaValidez,
    importeTotalCents: q.importeTotalCents,
    version: q.version,
  };
}

function toLineInputs(lineas: readonly { conceptoCatalogoId?: string | null | undefined; descripcion: string; cantidadX100: number; precioUnitarioCents: number; descuentoBps: number; impuestoBps: number }[]): LineInput[] {
  return lineas.map((l) => ({
    conceptoCatalogoId: l.conceptoCatalogoId ?? null,
    descripcion: l.descripcion,
    cantidadX100: l.cantidadX100,
    precioUnitarioCents: l.precioUnitarioCents,
    descuentoBps: l.descuentoBps,
    impuestoBps: l.impuestoBps,
  }));
}

export class FacturacionFacade implements IFacturacionFacade {
  private readonly clock: Clock;
  private readonly newId: () => string;
  private readonly invoicePdfGenerator: InvoicePdfGenerator;
  private readonly creditNotePdfGenerator: CreditNotePdfGenerator;

  constructor(private readonly deps: FacturacionFacadeDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
    this.invoicePdfGenerator = deps.invoicePdfGenerator ?? new InvoicePdfGenerator();
    this.creditNotePdfGenerator = deps.creditNotePdfGenerator ?? new CreditNotePdfGenerator();
  }

  private today(): BusinessDate {
    return toBusinessDate(nowUtcIso(this.clock));
  }

  /* ------------------------------------------------------------------------------------------------
   * Resolución de datos comunes
   * ---------------------------------------------------------------------------------------------- */

  private async loadConfig(): Promise<BillingConfigRecord> {
    const config = await this.deps.config.getConfig();
    if (config === null) throw new ServiceUnavailableError(BILLING_MESSAGES.CONFIG_MISSING);
    return config;
  }

  private thresholds(config: BillingConfigRecord): ApprovalThresholds {
    return {
      umbralAprobacionImporteCents: cents(config.umbralAprobacionImporteCents),
      umbralAprobacionDescuentoBps: basisPoints(config.umbralAprobacionDescuentoBps),
      umbralAutoaprobacionCents: cents(config.umbralAutoaprobacionCents),
    };
  }

  private async billingInfo(clienteId: string): Promise<ClientBillingInfo> {
    const [agg, links] = await Promise.all([this.deps.clients.findById(clienteId), this.deps.contacts.listLinksForClient(clienteId)]);
    if (agg === null) throw new NotFoundError(BILLING_MESSAGES.CLIENT_NOT_FOUND);
    return { agg, readiness: evaluateClientBillingReadiness({ estado: agg.cliente.estado, fiscal: agg.fiscal, contactos: readinessContacts(links) }) };
  }

  /** Nueva asignación: la categoría debe existir y estar activa; conservar la ya asignada siempre es válido. */
  private async resolveCategory(id: string | null, currentId: string | null): Promise<{ id: string; nombre: string } | null> {
    if (id === null) return null;
    const category = await this.deps.categories.findById(id);
    if (category === null) throw new UnprocessableEntityError(BILLING_MESSAGES.CATEGORY_INVALID, { details: { rule: 'CATEGORIA_INVALIDA' } });
    if (!category.activa && id !== currentId) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.CATEGORY_INACTIVE, { details: { rule: 'CATEGORIA_INACTIVA' } });
    }
    return { id: category.id, nombre: category.nombre };
  }

  private async resolveCostCenter(id: string | null): Promise<CentroCosteRef | null> {
    if (id === null) return null;
    const record = await this.deps.costCenters.findById(id);
    if (record === null) throw new UnprocessableEntityError(BILLING_MESSAGES.COST_CENTER_INVALID, { details: { rule: 'CENTRO_COSTE_INVALIDO' } });
    return { id: record.id, clienteId: record.clienteId, nombre: record.nombre, activo: record.activo };
  }

  private async assertConceptsExist(lineas: readonly { conceptoCatalogoId?: string | null | undefined }[]): Promise<void> {
    const ids = [...new Set(lineas.map((l) => l.conceptoCatalogoId).filter((id): id is string => typeof id === 'string'))];
    if (ids.length === 0) return;
    const found = await this.deps.concepts.findByIds(ids);
    if (found.length !== ids.length) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.CONCEPT_INVALID, { details: { rule: 'CONCEPTO_INVALIDO' } });
    }
  }

  /** FR-30: tasa identidad si la divisa es la base; si no, la más reciente con `fecha_registro <= fecha`. */
  private async resolveRate(divisa: string, monedaBase: string, fecha: BusinessDate): Promise<ResolvedRate | null> {
    if (divisa === monedaBase) return { id: null, tasaMicros: IDENTITY_RATE, fechaRegistro: null, esIdentidad: true };
    const rate: ExchangeRateRecord | null = await this.deps.exchangeRates.findLatest(divisa, monedaBase, fecha);
    if (rate === null) return null;
    return { id: rate.id, tasaMicros: rateMicros(rate.tasaMicros), fechaRegistro: rate.fechaRegistro, esIdentidad: false };
  }

  /** Serie FACTURA para emitir: la indicada (validada) o la activa del año de emisión. */
  private async resolveInvoiceSeries(serieId: string | undefined, fechaEmision: BusinessDate): Promise<SeriesRecord | null> {
    const anio = Number(fechaEmision.slice(0, 4));
    if (serieId === undefined) return this.deps.series.findActive('FACTURA', anio);
    const serie = await this.deps.series.findById(serieId);
    if (serie === null || !serie.activa || serie.tipoDocumento !== 'FACTURA' || serie.anio !== anio) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.SERIES_INVALID, { details: { rule: 'SERIE_INVALIDA', serieNumeracionId: serieId } });
    }
    return serie;
  }

  private async evaluator(actor: AuthenticatedActor): Promise<ScopeEvaluator> {
    return ScopeEvaluator.create(actor, this.deps.accessControl, this.deps.portfolio, this.today());
  }

  private viaOf(evaluator: ScopeEvaluator, clienteId: string, assignedUserId: string | null, global: PermisoCodigo) {
    const via = evaluator.via(clienteId, assignedUserId, global);
    return via === null ? 'CARTERA' : VIA_TO_DTO[via];
  }

  private async publish(
    actor: AuthenticatedActor | null,
    type: AuditAction,
    entidad: string,
    id: string,
    ctx: RequestContext,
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
      context: toEventContext(ctx),
    });
  }

  /* ------------------------------------------------------------------------------------------------
   * Idempotencia (NFR-24)
   * ---------------------------------------------------------------------------------------------- */

  /** Registro vigente de la clave (las caducadas se purgan); `409` si se reutiliza con otro cuerpo. */
  private async findIdempotent(key: string, operacion: IdempotencyOperation, actorId: string, requestHash: string): Promise<IdempotencyRecord | null> {
    const now = nowUtcIso(this.clock);
    const existing = await this.deps.idempotency.find(key, operacion, actorId);
    if (existing === null) return null;
    if (existing.expiresAt <= now) {
      await this.deps.idempotency.deleteExpired(key, operacion, actorId, now);
      return null;
    }
    if (existing.requestHash !== requestHash) {
      throw new ConflictError(IDEMPOTENCY_KEY_REUSED_MESSAGE, { details: { conflictType: 'IDEMPOTENCY_KEY_REUSED' } });
    }
    return existing;
  }

  /** Respuesta exacta guardada; si quedó reservada sin cuerpo (interrupción), se reconstruye y se fija. */
  private async replay<T>(record: IdempotencyRecord, rebuild: (entityId: string) => Promise<T>): Promise<IdempotentResult<T>> {
    if (record.responseBody !== IDEMPOTENCY_PENDING_BODY) {
      return { statusCode: record.statusCode, body: JSON.parse(record.responseBody) as T, replayed: true };
    }
    const body = await rebuild(record.entidadId ?? '');
    await this.deps.idempotency.finalize(record.clave, record.operacion, record.usuarioId, record.statusCode, JSON.stringify(body));
    return { statusCode: record.statusCode, body, replayed: true };
  }

  private reservation(key: string, operacion: IdempotencyOperation, actorId: string, requestHash: string, statusCode: number, entidadId: string): IdempotencyReservation {
    const now = this.clock();
    return {
      clave: key,
      operacion,
      usuarioId: actorId,
      requestHash,
      statusCode,
      entidadId,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS).toISOString(),
    };
  }

  /* ------------------------------------------------------------------------------------------------
   * Presupuestos
   * ---------------------------------------------------------------------------------------------- */

  private async loadQuote(id: string): Promise<QuoteView> {
    const view = await this.deps.quotes.findView(id);
    if (view === null) throw new NotFoundError(BILLING_MESSAGES.QUOTE_NOT_FOUND);
    return view;
  }

  private async quoteConflictOrNotFound(id: string): Promise<never> {
    const current = await this.deps.quotes.findView(id);
    if (current === null) throw new NotFoundError(BILLING_MESSAGES.QUOTE_NOT_FOUND);
    throw versionConflict(current.version);
  }

  private async buildQuoteDetail(actor: AuthenticatedActor, view: QuoteView): Promise<QuoteDetail> {
    const today = this.today();
    const [lines, evaluator, users] = await Promise.all([
      this.deps.quotes.findLines(view.id),
      this.evaluator(actor),
      this.deps.invoices.findUserRefs([view.creadoPorUsuarioId, ...(view.resueltoPorUsuarioId ? [view.resueltoPorUsuarioId] : [])]),
    ]);
    const totals = totalsFromLines(lines);
    const caducado = isCaducadoPorFecha(view, today);
    const unknownUser = (id: string): UserRef => ({ id, nombre: 'Usuario desconocido', email: '' });
    return {
      ...toQuoteSummary(view, this.viaOf(evaluator, view.clienteId, view.assignedUserId, PERMISOS.QUOTES_READ_ALL), caducado),
      categoriaFacturaId: view.categoriaFacturaId,
      categoriaNombre: view.categoriaNombre,
      centroCosteId: view.centroCosteId,
      centroCosteNombre: view.centroCosteNombre,
      subtotalBrutoCents: view.subtotalBrutoCents,
      totalDescuentoCents: view.totalDescuentoCents,
      baseImponibleCents: view.baseImponibleCents,
      totalImpuestosCents: view.totalImpuestosCents,
      notas: view.notas,
      evidenciaAceptacion: view.evidenciaAceptacion,
      motivoRechazo: view.motivoRechazo,
      fechaEnvio: view.fechaEnvio,
      fechaResolucion: view.fechaResolucion,
      resueltoPor: view.resueltoPorUsuarioId === null ? null : (users.get(view.resueltoPorUsuarioId) ?? unknownUser(view.resueltoPorUsuarioId)),
      creadoPor: users.get(view.creadoPorUsuarioId) ?? unknownUser(view.creadoPorUsuarioId),
      facturaConvertidaEstado: view.facturaConvertidaEstado,
      desgloseImpuestos: toTaxBreakdownDto(totals.desgloseImpuestos),
      lineas: lines.map(toLineDto),
      operacionesPermitidas: operacionesPermitidasPresupuesto(view, today),
      createdAt: view.createdAt,
    };
  }

  async listQuotes(actor: AuthenticatedActor, query: QuotesListQuery, scope: AccessScopeFilter): Promise<QuotesPage> {
    const today = this.today();
    const [{ items, total }, evaluator] = await Promise.all([
      this.deps.quotes.list(
        {
          page: query.page,
          pageSize: query.pageSize,
          search: query.search !== undefined && query.search.length > 0 ? query.search : undefined,
          clienteId: query.clienteId,
          estado: query.estado,
          divisa: query.divisa,
          fechaDesde: query.fechaDesde === undefined ? undefined : parseBusinessDate(query.fechaDesde),
          fechaHasta: query.fechaHasta === undefined ? undefined : parseBusinessDate(query.fechaHasta),
        },
        scope,
      ),
      this.evaluator(actor),
    ]);
    return {
      items: items.map((v) => toQuoteSummary(v, this.viaOf(evaluator, v.clienteId, v.assignedUserId, PERMISOS.QUOTES_READ_ALL), isCaducadoPorFecha(v, today))),
      pagination: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async getQuote(actor: AuthenticatedActor, id: string): Promise<QuoteDetail> {
    return this.buildQuoteDetail(actor, await this.loadQuote(id));
  }

  async createQuote(actor: AuthenticatedActor, input: CreateQuoteRequest, ctx: RequestContext): Promise<QuoteDetail> {
    const config = await this.loadConfig();
    const agg = await this.deps.clients.findById(input.clienteId);
    if (agg === null) throw new NotFoundError(BILLING_MESSAGES.CLIENT_NOT_FOUND);
    const fechaCreacion = input.fechaCreacion === undefined ? this.today() : parseBusinessDate(input.fechaCreacion);
    const fechaValidez = parseBusinessDate(input.fechaValidez);
    if (compareBusinessDates(fechaValidez, fechaCreacion) < 0) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.QUOTE_VALIDITY, { details: { rule: 'FECHA_VALIDEZ' } });
    }
    const categoria = await this.resolveCategory(input.categoriaFacturaId ?? null, null);
    const centro = await this.resolveCostCenter(input.centroCosteId ?? null);
    assertCentroCosteAsignable(centro, agg.cliente.id);
    await this.assertConceptsExist(input.lineas);
    const { lineas, totals } = calculateDocument(toLineInputs(input.lineas));

    const serie = await this.deps.series.findActive('PRESUPUESTO', Number(fechaCreacion.slice(0, 4)));
    if (serie === null) throw new UnprocessableEntityError(BILLING_MESSAGES.QUOTE_SERIES_MISSING, { details: { rule: 'SIN_SERIE_PRESUPUESTO' } });

    const id = this.newId();
    const now = nowUtcIso(this.clock);
    const result = await this.deps.quotes.insertWithNumber({
      quote: {
        id,
        serieNumeracionId: serie.id,
        clienteId: agg.cliente.id,
        categoriaFacturaId: categoria?.id ?? null,
        centroCosteId: centro?.id ?? null,
        fechaCreacion,
        fechaValidez,
        estado: 'BORRADOR',
        divisa: input.divisa ?? agg.fiscal?.divisa ?? config.divisaBase,
        subtotalBrutoCents: totals.subtotalBrutoCents,
        totalDescuentoCents: totals.totalDescuentoCents,
        baseImponibleCents: totals.baseImponibleCents,
        totalImpuestosCents: totals.totalImpuestosCents,
        importeTotalCents: totals.importeTotalCents,
        notas: input.notas ?? null,
        evidenciaAceptacion: null,
        motivoRechazo: null,
        fechaEnvio: null,
        fechaResolucion: null,
        resueltoPorUsuarioId: null,
        creadoPorUsuarioId: actor.id,
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      lines: toLineRecords(lineas, { presupuestoId: id }, now, this.newId),
    });
    if (!result.ok) throw new UnprocessableEntityError(BILLING_MESSAGES.QUOTE_SERIES_MISSING, { details: { rule: 'SIN_SERIE_PRESUPUESTO' } });

    const view = await this.loadQuote(id);
    await this.publish(actor, AUDIT_ACTIONS.QUOTE_CREATED, AUDIT_ENTITIES.PRESUPUESTO, id, ctx, { after: { ...quoteSnapshot(view), lineas: lineas.length } });
    return this.buildQuoteDetail(actor, view);
  }

  async updateQuote(actor: AuthenticatedActor, id: string, input: UpdateQuoteRequest, ctx: RequestContext): Promise<QuoteDetail> {
    const current = await this.loadQuote(id);
    assertPresupuestoEditable(current.estado);
    if (current.version !== input.version) throw versionConflict(current.version);

    const fechaValidez = input.fechaValidez === undefined ? current.fechaValidez : parseBusinessDate(input.fechaValidez);
    if (compareBusinessDates(fechaValidez, current.fechaCreacion) < 0) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.QUOTE_VALIDITY, { details: { rule: 'FECHA_VALIDEZ' } });
    }
    const categoriaId = input.categoriaFacturaId === undefined ? current.categoriaFacturaId : input.categoriaFacturaId;
    const categoria = await this.resolveCategory(categoriaId, current.categoriaFacturaId);
    const centroId = input.centroCosteId === undefined ? current.centroCosteId : input.centroCosteId;
    const centro = await this.resolveCostCenter(centroId);
    assertCentroCosteAsignable(centro, current.clienteId);

    const now = nowUtcIso(this.clock);
    let lines: LineRecord[] | null = null;
    let totals = null;
    if (input.lineas !== undefined) {
      await this.assertConceptsExist(input.lineas);
      const calc = calculateDocument(toLineInputs(input.lineas));
      lines = toLineRecords(calc.lineas, { presupuestoId: id }, now, this.newId);
      totals = calc.totals;
    }
    const updated = await this.deps.quotes.updateDraft(
      id,
      input.version,
      {
        fechaValidez,
        divisa: input.divisa ?? current.divisa,
        categoriaFacturaId: categoria?.id ?? null,
        centroCosteId: centro?.id ?? null,
        notas: input.notas === undefined ? current.notas : input.notas,
        ...(totals === null
          ? {}
          : {
              subtotalBrutoCents: totals.subtotalBrutoCents,
              totalDescuentoCents: totals.totalDescuentoCents,
              baseImponibleCents: totals.baseImponibleCents,
              totalImpuestosCents: totals.totalImpuestosCents,
              importeTotalCents: totals.importeTotalCents,
            }),
      },
      lines,
      now,
    );
    if (updated === null) return this.quoteConflictOrNotFound(id);
    const view = await this.loadQuote(id);
    await this.publish(actor, AUDIT_ACTIONS.QUOTE_UPDATED, AUDIT_ENTITIES.PRESUPUESTO, id, ctx, {
      before: quoteSnapshot(current),
      after: { ...quoteSnapshot(view), lineasReemplazadas: lines !== null },
    });
    return this.buildQuoteDetail(actor, view);
  }

  private async transitionQuote(
    actor: AuthenticatedActor,
    id: string,
    version: number,
    accion: 'enviar' | 'aceptar' | 'rechazar' | 'caducar',
    ctx: RequestContext,
    extra: { evidenciaAceptacion?: string; motivo?: string } = {},
  ): Promise<QuoteDetail> {
    const current = await this.loadQuote(id);
    if (current.version !== version) throw versionConflict(current.version);
    const transition = transicionPresupuesto(current, accion, { today: this.today(), now: nowUtcIso(this.clock), actorId: actor.id, ...extra });
    const updated = await this.deps.quotes.transition(id, version, current.estado, transition.cambios, nowUtcIso(this.clock));
    if (updated === null) return this.quoteConflictOrNotFound(id);
    const view = await this.loadQuote(id);
    const type = QUOTE_TRANSITION_AUDIT[accion];
    if (type !== undefined) {
      await this.publish(actor, type, AUDIT_ENTITIES.PRESUPUESTO, id, ctx, {
        before: quoteSnapshot(current),
        after: { ...quoteSnapshot(view), transicion: { from: transition.from, to: transition.to }, evidenciaAceptacion: view.evidenciaAceptacion },
        motivo: transition.motivo,
      });
    }
    return this.buildQuoteDetail(actor, view);
  }

  sendQuote(actor: AuthenticatedActor, id: string, input: QuoteVersionRequest, ctx: RequestContext): Promise<QuoteDetail> {
    return this.transitionQuote(actor, id, input.version, 'enviar', ctx);
  }

  acceptQuote(actor: AuthenticatedActor, id: string, input: AcceptQuoteRequest, ctx: RequestContext): Promise<QuoteDetail> {
    return this.transitionQuote(actor, id, input.version, 'aceptar', ctx, { evidenciaAceptacion: input.evidenciaAceptacion });
  }

  rejectQuote(actor: AuthenticatedActor, id: string, input: RejectQuoteRequest, ctx: RequestContext): Promise<QuoteDetail> {
    return this.transitionQuote(actor, id, input.version, 'rechazar', ctx, { motivo: input.motivo });
  }

  expireQuote(actor: AuthenticatedActor, id: string, input: QuoteVersionRequest, ctx: RequestContext): Promise<QuoteDetail> {
    return this.transitionQuote(actor, id, input.version, 'caducar', ctx);
  }

  /**
   * FR-86 / RB-34: convierte un presupuesto ACEPTADO en una factura PUNTUAL en BORRADOR (sin consumir serie),
   * con trazabilidad 1:1 garantizada por índice único y el presupuesto original intacto. Soporta `Idempotency-Key`.
   */
  async convertQuote(
    actor: AuthenticatedActor,
    id: string,
    input: ConvertQuoteRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ invoice: InvoiceDetail }>> {
    const operacion = IDEMPOTENCY_OPERATIONS.QUOTE_CONVERT;
    const requestHash = idempotencyKey === null ? null : await computeRequestHash(id, input);
    const rebuild = async (invoiceId: string) => ({ invoice: await this.getInvoice(actor, invoiceId) });
    if (idempotencyKey !== null && requestHash !== null) {
      const existing = await this.findIdempotent(idempotencyKey, operacion, actor.id, requestHash);
      if (existing !== null) return this.replay(existing, rebuild);
    }

    const quote = await this.loadQuote(id);
    assertConvertible(quote);
    const [config, agg, quoteLines] = await Promise.all([this.loadConfig(), this.deps.clients.findById(quote.clienteId), this.deps.quotes.findLines(id)]);
    if (agg === null) throw new NotFoundError(BILLING_MESSAGES.CLIENT_NOT_FOUND);
    const today = this.today();
    const categoria = quote.categoriaFacturaId === null ? null : { id: quote.categoriaFacturaId, nombre: quote.categoriaNombre ?? '' };
    const centro = await this.resolveCostCenter(quote.centroCosteId);
    const rate = await this.resolveRate(quote.divisa, config.divisaBase, today);

    const draft = new FacturaBuilder()
      .forClient(agg.cliente.id, agg.fiscal?.condicionesPagoDias ?? null, config.plazoPagoDefectoDias)
      .fromQuote(quote.id)
      .withCategory(categoria)
      .withCostCenter(centro)
      .withCurrency(quote.divisa, config.divisaBase, rate === null || rate.id === null ? null : { id: rate.id, tasaMicros: rate.tasaMicros })
      .withDates({ fechaEmisionPrevista: today, fechaVencimiento: input.fechaVencimiento === undefined ? null : parseBusinessDate(input.fechaVencimiento) })
      .withLines(quoteLines.map(lineRecordToInput))
      .withNotes(input.notas === undefined ? quote.notas : input.notas)
      .withApprovalThresholds(this.thresholds(config))
      .build();

    const invoiceId = this.newId();
    const now = nowUtcIso(this.clock);
    const record = this.draftToRecord(draft, invoiceId, actor.id, now);
    const result = await this.deps.quotes.convertToInvoice({
      quoteId: id,
      invoice: record,
      lines: toLineRecords(draft.lineas, { facturaId: invoiceId }, now, this.newId),
      idempotency:
        idempotencyKey === null || requestHash === null ? null : this.reservation(idempotencyKey, operacion, actor.id, requestHash, 201, invoiceId),
    });
    if (!result.ok) {
      if (idempotencyKey !== null && requestHash !== null) {
        const existing = await this.findIdempotent(idempotencyKey, operacion, actor.id, requestHash);
        if (existing !== null) return this.replay(existing, rebuild);
      }
      throw new ConflictError(ALREADY_CONVERTED_MESSAGE, { details: { conflictType: 'QUOTE_ALREADY_CONVERTED' } });
    }

    const body = await rebuild(invoiceId);
    if (idempotencyKey !== null) await this.deps.idempotency.finalize(idempotencyKey, operacion, actor.id, 201, JSON.stringify(body));
    await this.publish(actor, AUDIT_ACTIONS.INVOICE_CREATED, AUDIT_ENTITIES.FACTURA, invoiceId, ctx, {
      after: { ...invoiceSnapshot(record), presupuestoOrigenId: id, motivosAprobacion: record.motivosAprobacion },
    });
    await this.publish(actor, AUDIT_ACTIONS.QUOTE_CONVERTED, AUDIT_ENTITIES.PRESUPUESTO, id, ctx, {
      after: { numeroPresupuesto: quote.numeroPresupuesto, facturaId: invoiceId, importeTotalCents: record.importeTotalCents, divisa: record.divisa },
    });
    return { statusCode: 201, body, replayed: false };
  }

  /* ------------------------------------------------------------------------------------------------
   * Facturas
   * ---------------------------------------------------------------------------------------------- */

  private draftToRecord(draft: BuiltFacturaDraft, id: string, actorId: string, now: string): InvoiceRecord {
    return {
      id,
      clienteId: draft.clienteId,
      suscripcionId: draft.suscripcionId,
      presupuestoOrigenId: draft.presupuestoOrigenId,
      serieNumeracionId: null,
      numeroFactura: null,
      tipo: draft.tipo,
      estado: draft.estado,
      estadoEntrega: draft.estadoEntrega,
      fechaEmision: draft.fechaEmisionPrevista,
      fechaVencimiento: draft.fechaVencimiento,
      fechaVencimientoPersonalizada: draft.fechaVencimientoPersonalizada,
      periodoFacturado: draft.periodoFacturado,
      categoriaFacturaId: draft.categoriaFacturaId,
      categoriaNombreSnapshot: draft.categoriaNombreSnapshot,
      centroCosteId: draft.centroCosteId,
      centroCosteNombreSnapshot: draft.centroCosteNombreSnapshot,
      datosFiscalesEmision: null,
      divisa: draft.divisa,
      subtotalBrutoCents: draft.totals.subtotalBrutoCents,
      totalDescuentoCents: draft.totals.totalDescuentoCents,
      baseImponibleCents: draft.totals.baseImponibleCents,
      totalImpuestosCents: draft.totals.totalImpuestosCents,
      importeTotalCents: draft.totals.importeTotalCents,
      saldoPendienteCents: 0,
      tasaCambioHistoricaId: draft.tasaCambioHistoricaId,
      tasaCambioMicrosSnapshot: draft.tasaCambioMicrosSnapshot,
      monedaBaseSnapshot: draft.monedaBaseSnapshot,
      importeTotalMonedaBaseCents: draft.importeTotalMonedaBaseCents,
      rutaPdf: null,
      notas: draft.notas,
      motivoEstado: null,
      requiereAprobacion: draft.requiereAprobacion,
      motivosAprobacion: [...draft.motivosAprobacion],
      aprobacionSolicitadaPorUsuarioId: null,
      aprobacionSolicitadaEn: null,
      aprobacionMotivoSolicitud: null,
      aprobadoPorUsuarioId: null,
      aprobacionResueltaEn: null,
      aprobacionComentarios: null,
      emitidaEn: null,
      emitidaPorUsuarioId: null,
      creadoPorUsuarioId: actorId,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
  }

  private async loadInvoice(id: string): Promise<InvoiceView> {
    const view = await this.deps.invoices.findView(id);
    if (view === null) throw new NotFoundError(BILLING_MESSAGES.INVOICE_NOT_FOUND);
    return view;
  }

  private async invoiceConflictOrNotFound(id: string): Promise<never> {
    const current = await this.deps.invoices.findView(id);
    if (current === null) throw new NotFoundError(BILLING_MESSAGES.INVOICE_NOT_FOUND);
    throw versionConflict(current.version);
  }

  private async buildInvoiceDetail(actor: AuthenticatedActor, view: InvoiceView): Promise<InvoiceDetail> {
    const today = this.today();
    const userIds = [view.creadoPorUsuarioId, view.aprobacionSolicitadaPorUsuarioId, view.aprobadoPorUsuarioId, view.emitidaPorUsuarioId].filter(
      (u): u is string => u !== null,
    );
    const [lines, evaluator, users, legalPdf, cnAgg] = await Promise.all([
      this.deps.invoices.findLines(view.id),
      this.evaluator(actor),
      this.deps.invoices.findUserRefs(userIds),
      this.deps.documents.findLegalPdf('FACTURA_PDF', view.id),
      this.deps.creditNotes.aggregateEmittedByInvoice(view.id),
    ]);
    const entity = toFacturaEntity(view);
    const totals = totalsFromLines(lines);
    const ref = (id: string | null): UserRef | null => (id === null ? null : (users.get(id) ?? { id, nombre: 'Usuario desconocido', email: '' }));
    const operaciones = entity.operacionesPermitidas();
    return {
      ...toInvoiceSummary(view, this.viaOf(evaluator, view.clienteId, view.assignedUserId, PERMISOS.INVOICES_READ_ALL)),
      cliente: { id: view.clienteId, nombre: view.clienteNombre, estado: view.clienteEstado },
      suscripcionId: view.suscripcionId,
      presupuestoOrigen: view.presupuestoOrigenId === null ? null : { id: view.presupuestoOrigenId, numero: view.presupuestoNumero ?? '' },
      serieNumeracionId: view.serieNumeracionId,
      fechaVencimientoPersonalizada: view.fechaVencimientoPersonalizada,
      periodoFacturado: view.periodoFacturado,
      categoriaFacturaId: view.categoriaFacturaId,
      categoriaNombreSnapshot: view.categoriaNombreSnapshot,
      centroCosteId: view.centroCosteId,
      centroCosteNombre: view.numeroFactura !== null ? view.centroCosteNombreSnapshot : (view.centroCosteNombreActual ?? view.centroCosteNombreSnapshot),
      centroCosteNombreSnapshot: view.centroCosteNombreSnapshot,
      datosFiscalesEmision: parseFiscalSnapshot(view.datosFiscalesEmision),
      subtotalBrutoCents: view.subtotalBrutoCents,
      totalDescuentoCents: view.totalDescuentoCents,
      baseImponibleCents: view.baseImponibleCents,
      totalImpuestosCents: view.totalImpuestosCents,
      tasaCambioHistoricaId: view.tasaCambioHistoricaId,
      tasaCambioMicrosSnapshot: view.tasaCambioMicrosSnapshot,
      notas: view.notas,
      motivoEstado: view.motivoEstado,
      motivosAprobacion: view.motivosAprobacion,
      aprobacion: {
        solicitadaPor: ref(view.aprobacionSolicitadaPorUsuarioId),
        solicitadaEn: view.aprobacionSolicitadaEn,
        motivoSolicitud: view.aprobacionMotivoSolicitud,
        aprobadoPor: ref(view.aprobadoPorUsuarioId),
        resueltaEn: view.aprobacionResueltaEn,
        comentarios: view.aprobacionComentarios,
      },
      emitidaEn: view.emitidaEn,
      emitidaPor: ref(view.emitidaPorUsuarioId),
      creadoPor: ref(view.creadoPorUsuarioId) ?? { id: view.creadoPorUsuarioId, nombre: 'Usuario desconocido', email: '' },
      esInmutable: entity.esInmutable(),
      consumioSerie: entity.consumioSerie(),
      vencidaSegunFecha: operaciones.includes('marcar_vencida') && entity.estaVencidaEn(today),
      operacionesPermitidas: operaciones,
      desgloseImpuestos: toTaxBreakdownDto(totals.desgloseImpuestos),
      lineas: lines.map(toLineDto),
      pdfDocumentId: legalPdf?.id ?? null,
      totalRectificadoCents: cnAgg.totalRectificadoCents,
      importeRectificableRestanteCents: computeRemainingRectifiableCents(view.importeTotalCents, cnAgg.totalRectificadoCents),
      saldoFavorClienteCents: cnAgg.saldoFavorClienteCents,
    };
  }

  async listInvoices(actor: AuthenticatedActor, query: InvoicesListQuery, scope: AccessScopeFilter): Promise<InvoicesPage> {
    const [{ items, total }, evaluator] = await Promise.all([
      this.deps.invoices.list(
        {
          page: query.page,
          pageSize: query.pageSize,
          search: query.search !== undefined && query.search.length > 0 ? query.search : undefined,
          clienteId: query.clienteId,
          estado: query.estado,
          estadoEntrega: query.estadoEntrega,
          tipo: query.tipo,
          sector: query.sector !== undefined && query.sector.length > 0 ? query.sector : undefined,
          categoriaId: query.categoriaId,
          divisa: query.divisa,
          fechaEmisionDesde: query.fechaEmisionDesde === undefined ? undefined : parseBusinessDate(query.fechaEmisionDesde),
          fechaEmisionHasta: query.fechaEmisionHasta === undefined ? undefined : parseBusinessDate(query.fechaEmisionHasta),
          soloPendientesAprobacion: query.soloPendientesAprobacion === 'true' ? true : undefined,
        },
        scope,
      ),
      this.evaluator(actor),
    ]);
    return {
      items: items.map((v) => toInvoiceSummary(v, this.viaOf(evaluator, v.clienteId, v.assignedUserId, PERMISOS.INVOICES_READ_ALL))),
      pagination: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async getInvoice(actor: AuthenticatedActor, id: string): Promise<InvoiceDetail> {
    return this.buildInvoiceDetail(actor, await this.loadInvoice(id));
  }

  async createInvoice(actor: AuthenticatedActor, input: CreateInvoiceRequest, ctx: RequestContext): Promise<InvoiceDetail> {
    const config = await this.loadConfig();
    const agg = await this.deps.clients.findById(input.clienteId);
    if (agg === null) throw new NotFoundError(BILLING_MESSAGES.CLIENT_NOT_FOUND);
    const divisa = input.divisa ?? agg.fiscal?.divisa ?? config.divisaBase;
    const fechaEmisionPrevista = input.fechaEmisionPrevista === undefined ? this.today() : parseBusinessDate(input.fechaEmisionPrevista);
    const categoria = await this.resolveCategory(input.categoriaFacturaId ?? null, null);
    const centro = await this.resolveCostCenter(input.centroCosteId ?? null);
    const rate = await this.resolveRate(divisa, config.divisaBase, fechaEmisionPrevista);
    await this.assertConceptsExist(input.lineas);

    const draft = new FacturaBuilder()
      .forClient(agg.cliente.id, agg.fiscal?.condicionesPagoDias ?? null, config.plazoPagoDefectoDias)
      .ofType('PUNTUAL')
      .withCategory(categoria)
      .withCostCenter(centro)
      .withCurrency(divisa, config.divisaBase, rate === null || rate.id === null ? null : { id: rate.id, tasaMicros: rate.tasaMicros })
      .withDates({
        fechaEmisionPrevista,
        fechaVencimiento: input.fechaVencimiento === undefined || input.fechaVencimiento === null ? null : parseBusinessDate(input.fechaVencimiento),
        periodoFacturado: input.periodoFacturado === undefined || input.periodoFacturado === null ? null : parseBusinessDate(input.periodoFacturado),
      })
      .withLines(toLineInputs(input.lineas))
      .withNotes(input.notas ?? null)
      .withApprovalThresholds(this.thresholds(config))
      .build();

    const id = this.newId();
    const now = nowUtcIso(this.clock);
    const record = this.draftToRecord(draft, id, actor.id, now);
    await this.deps.invoices.insert(record, toLineRecords(draft.lineas, { facturaId: id }, now, this.newId));
    await this.publish(actor, AUDIT_ACTIONS.INVOICE_CREATED, AUDIT_ENTITIES.FACTURA, id, ctx, {
      after: { ...invoiceSnapshot(record), motivosAprobacion: record.motivosAprobacion, lineas: draft.lineas.length },
    });
    return this.getInvoice(actor, id);
  }

  async updateInvoice(actor: AuthenticatedActor, id: string, input: UpdateInvoiceRequest, ctx: RequestContext): Promise<InvoiceDetail> {
    const current = await this.loadInvoice(id);
    // RB-15: el patrón State decide si es editable (solo BORRADOR); después, la versión optimista (FR-74).
    toFacturaEntity(current).editar();
    if (current.version !== input.version) throw versionConflict(current.version);

    const [config, agg, currentLines] = await Promise.all([this.loadConfig(), this.deps.clients.findById(current.clienteId), this.deps.invoices.findLines(id)]);
    if (agg === null) throw new NotFoundError(BILLING_MESSAGES.CLIENT_NOT_FOUND);
    const divisa = input.divisa ?? current.divisa;
    const fechaEmisionPrevista =
      input.fechaEmisionPrevista !== undefined ? parseBusinessDate(input.fechaEmisionPrevista) : (current.fechaEmision ?? this.today());
    // Sin cambios explícitos se conserva una fecha personalizada; si no lo era, se recalcula con el plazo pactado (RB-21).
    const fechaVencimiento =
      input.fechaVencimiento !== undefined
        ? input.fechaVencimiento === null
          ? null
          : parseBusinessDate(input.fechaVencimiento)
        : current.fechaVencimientoPersonalizada
          ? current.fechaVencimiento
          : null;
    const periodoFacturado =
      input.periodoFacturado === undefined ? current.periodoFacturado : input.periodoFacturado === null ? null : parseBusinessDate(input.periodoFacturado);
    const categoriaId = input.categoriaFacturaId === undefined ? current.categoriaFacturaId : input.categoriaFacturaId;
    const centroId = input.centroCosteId === undefined ? current.centroCosteId : input.centroCosteId;
    const categoria = await this.resolveCategory(categoriaId, current.categoriaFacturaId);
    const centro = await this.resolveCostCenter(centroId);
    const rate = await this.resolveRate(divisa, config.divisaBase, fechaEmisionPrevista);
    if (input.lineas !== undefined) await this.assertConceptsExist(input.lineas);

    const draft = new FacturaBuilder()
      .forClient(current.clienteId, agg.fiscal?.condicionesPagoDias ?? null, config.plazoPagoDefectoDias)
      .ofType(current.tipo)
      .withCategory(categoria)
      .withCostCenter(centro)
      .withCurrency(divisa, config.divisaBase, rate === null || rate.id === null ? null : { id: rate.id, tasaMicros: rate.tasaMicros })
      .withDates({ fechaEmisionPrevista, fechaVencimiento, periodoFacturado })
      .withLines(input.lineas !== undefined ? toLineInputs(input.lineas) : currentLines.map(lineRecordToInput))
      .withNotes(input.notas === undefined ? current.notas : input.notas)
      .withApprovalThresholds(this.thresholds(config))
      .build();

    const now = nowUtcIso(this.clock);
    const changes: InvoiceDraftChanges = {
      divisa: draft.divisa,
      fechaEmision: draft.fechaEmisionPrevista,
      fechaVencimiento: draft.fechaVencimiento,
      fechaVencimientoPersonalizada: draft.fechaVencimientoPersonalizada,
      periodoFacturado: draft.periodoFacturado,
      categoriaFacturaId: draft.categoriaFacturaId,
      categoriaNombreSnapshot: draft.categoriaNombreSnapshot,
      centroCosteId: draft.centroCosteId,
      centroCosteNombreSnapshot: draft.centroCosteNombreSnapshot,
      tasaCambioHistoricaId: draft.tasaCambioHistoricaId,
      tasaCambioMicrosSnapshot: draft.tasaCambioMicrosSnapshot,
      monedaBaseSnapshot: draft.monedaBaseSnapshot,
      importeTotalMonedaBaseCents: draft.importeTotalMonedaBaseCents,
      notas: draft.notas,
      requiereAprobacion: draft.requiereAprobacion,
      motivosAprobacion: [...draft.motivosAprobacion],
      subtotalBrutoCents: draft.totals.subtotalBrutoCents,
      totalDescuentoCents: draft.totals.totalDescuentoCents,
      baseImponibleCents: draft.totals.baseImponibleCents,
      totalImpuestosCents: draft.totals.totalImpuestosCents,
      importeTotalCents: draft.totals.importeTotalCents,
    };
    const lines = input.lineas !== undefined ? toLineRecords(draft.lineas, { facturaId: id }, now, this.newId) : null;
    const updated = await this.deps.invoices.updateDraft(id, input.version, changes, lines, now);
    if (updated === null) return this.invoiceConflictOrNotFound(id);
    await this.publish(actor, AUDIT_ACTIONS.INVOICE_UPDATED, AUDIT_ENTITIES.FACTURA, id, ctx, {
      before: invoiceSnapshot(current),
      after: { ...invoiceSnapshot(updated), motivosAprobacion: updated.motivosAprobacion, lineasReemplazadas: lines !== null },
    });
    return this.getInvoice(actor, id);
  }

  async deleteInvoice(actor: AuthenticatedActor, id: string, ctx: RequestContext): Promise<{ id: string; eliminada: true }> {
    const current = await this.loadInvoice(id);
    // RB-14: solo el estado BORRADOR (sin número oficial) admite borrado físico.
    toFacturaEntity(current).eliminar();
    const deleted = await this.deps.invoices.deleteDraft(id);
    if (!deleted) {
      if ((await this.deps.invoices.findView(id)) === null) throw new NotFoundError(BILLING_MESSAGES.INVOICE_NOT_FOUND);
      throw new ConflictError(BILLING_MESSAGES.DELETE_CONFLICT, { details: { conflictType: 'STATE_CHANGED' } });
    }
    await this.publish(actor, AUDIT_ACTIONS.INVOICE_DELETED, AUDIT_ENTITIES.FACTURA, id, ctx, { before: invoiceSnapshot(current) });
    return { id, eliminada: true };
  }

  /* --------------------------------------- Emisión (FR-51/FR-58) --------------------------------------- */

  /** Contexto completo de emisión compartido por la vista previa y la emisión real. */
  private async emissionContext(view: InvoiceView, fechaEmision: BusinessDate, serieId: string | undefined) {
    const [config, billing, lines, serie, periodoAbierto] = await Promise.all([
      this.loadConfig(),
      this.billingInfo(view.clienteId),
      this.deps.invoices.findLines(view.id),
      this.resolveInvoiceSeries(serieId, fechaEmision),
      this.deps.periodGuard.isPeriodOpen(fechaEmision),
    ]);
    const rate = await this.resolveRate(view.divisa, config.divisaBase, fechaEmision);
    const totals = totalsFromLines(lines);
    const importeTotalMonedaBaseCents = rate === null ? null : convertCentsWithRateMicros(cents(view.importeTotalCents), rate.tasaMicros);
    const approval = evaluateInvoiceApprovalRequirement(
      {
        importeTotalMonedaBaseCents,
        subtotalBrutoCents: view.subtotalBrutoCents,
        totalDescuentoCents: view.totalDescuentoCents,
        maxDescuentoLineaBps: totals.maxDescuentoLineaBps,
        fechaVencimientoPersonalizada: view.fechaVencimientoPersonalizada,
      },
      this.thresholds(config),
    );
    const readiness: EmissionReadiness = evaluateEmissionReadiness({
      cliente: { estado: billing.agg.cliente.estado, readiness: billing.readiness },
      lineasCount: lines.length,
      fechaEmision,
      fechaVencimiento: view.fechaVencimiento,
      serieDisponible: serie !== null,
      tasaDisponible: rate !== null,
      periodoAbierto,
      divisa: view.divisa,
      monedaBase: config.divisaBase,
    });
    let snapshot: FiscalEmissionSnapshot | null = null;
    if (billing.readiness.fiscalCompleto) {
      snapshot = buildFiscalEmissionSnapshot(
        {
          nombreEmpresa: config.nombreEmpresa,
          identificacionFiscal: config.identificacionFiscal,
          direccionFiscal: config.direccionFiscal,
          codigoPostal: config.codigoPostal,
          ciudad: config.ciudad,
          pais: config.pais,
          emailContacto: config.emailContacto,
          telefonoContacto: config.telefonoContacto,
        },
        { clienteId: billing.agg.cliente.id, nombreComercial: billing.agg.cliente.nombre, fiscal: billing.agg.fiscal },
        nowUtcIso(this.clock),
      );
    }
    const [categoria, centro] = await Promise.all([
      view.categoriaFacturaId === null ? null : this.deps.categories.findById(view.categoriaFacturaId),
      view.centroCosteId === null ? null : this.deps.costCenters.findById(view.centroCosteId),
    ]);
    return {
      config,
      totals,
      serie,
      rate,
      importeTotalMonedaBaseCents,
      approval,
      readiness,
      snapshot,
      categoriaNombre: categoria?.nombre ?? view.categoriaNombreSnapshot,
      centroCosteNombre: centro?.nombre ?? view.centroCosteNombreSnapshot,
      entity: toFacturaEntity(view, { requiereAprobacion: approval.requiereAprobacion }),
    };
  }

  async getEmissionPreview(actor: AuthenticatedActor, id: string, query: EmissionPreviewQuery): Promise<EmissionPreviewDto> {
    const view = await this.loadInvoice(id);
    if (toFacturaEntity(view).esInmutable()) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.PREVIEW_IMMUTABLE, { details: { rule: 'RB-15', estado: view.estado } });
    }
    const fechaEmision = query.fechaEmision === undefined ? this.today() : parseBusinessDate(query.fechaEmision);
    const ec = await this.emissionContext(view, fechaEmision, query.serieNumeracionId);
    // Las guardas ligadas al ciclo de vida (aprobación pendiente, estado no emitible) las decide el patrón State.
    const simulacion = ec.entity.simularEmision({ fechaEmision, readiness: ec.readiness, emisorUsuarioId: actor.id, now: nowUtcIso(this.clock) });
    const bloqueos: EmissionIssue[] = [...(simulacion.ok ? [] : [{ codigo: simulacion.codigo, mensaje: simulacion.mensaje }]), ...ec.readiness.bloqueos];
    return {
      facturaId: view.id,
      estado: view.estado,
      fechaEmision,
      fechaVencimiento: view.fechaVencimiento,
      divisa: view.divisa,
      monedaBase: ec.config.divisaBase,
      subtotalBrutoCents: view.subtotalBrutoCents,
      totalDescuentoCents: view.totalDescuentoCents,
      baseImponibleCents: view.baseImponibleCents,
      totalImpuestosCents: view.totalImpuestosCents,
      importeTotalCents: view.importeTotalCents,
      desgloseImpuestos: toTaxBreakdownDto(ec.totals.desgloseImpuestos),
      tasaCambio:
        ec.rate === null
          ? null
          : {
              id: ec.rate.id,
              tasaMicros: ec.rate.tasaMicros,
              tasaDecimal: rateMicrosToDecimalString(ec.rate.tasaMicros),
              fechaRegistro: ec.rate.fechaRegistro,
              esIdentidad: ec.rate.esIdentidad,
            },
      importeTotalMonedaBaseCents: ec.importeTotalMonedaBaseCents,
      serie:
        ec.serie === null
          ? null
          : {
              id: ec.serie.id,
              prefijo: ec.serie.prefijo,
              anio: ec.serie.anio,
              ultimoNumero: ec.serie.ultimoNumero,
              siguienteNumero: formatSeriesNumber(ec.serie.prefijo, ec.serie.anio, ec.serie.ultimoNumero + 1),
            },
      snapshotPrevisto: ec.snapshot,
      categoriaNombre: ec.categoriaNombre,
      centroCosteNombre: ec.centroCosteNombre,
      requiereAprobacion: ec.approval.requiereAprobacion,
      motivosAprobacion: ec.approval.motivos,
      bloqueos,
      advertencias: ec.readiness.advertencias,
      estadoEntregaPrevisto: 'PENDIENTE',
      puedeEmitir: bloqueos.length === 0,
    };
  }

  /**
   * Secuencia de emisión (§5.2): idempotencia → carga → periodo abierto → tasa histórica → requisitos →
   * State (`factura.emitir`) → snapshot fiscal congelado → lote atómico D1 (serie + factura + clave) → auditoría.
   */
  async emitInvoice(
    actor: AuthenticatedActor,
    id: string,
    input: EmitInvoiceRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<EmitInvoiceResponse>> {
    const operacion = IDEMPOTENCY_OPERATIONS.INVOICE_EMIT;
    const requestHash = idempotencyKey === null ? null : await computeRequestHash(id, input);
    const rebuild = async (invoiceId: string): Promise<EmitInvoiceResponse> => ({ invoice: await this.getInvoice(actor, invoiceId), advertencias: [] });
    // 1. Idempotencia.
    if (idempotencyKey !== null && requestHash !== null) {
      const existing = await this.findIdempotent(idempotencyKey, operacion, actor.id, requestHash);
      if (existing !== null) return this.replay(existing, rebuild);
    }

    // 2. Carga y concurrencia optimista.
    const view = await this.loadInvoice(id);
    if (view.version !== input.version) throw versionConflict(view.version);
    const fechaEmision = input.fechaEmision === undefined ? this.today() : parseBusinessDate(input.fechaEmision);

    // 3. Periodo contable abierto (RB-08, SLICE-12).
    await this.deps.periodGuard.assertPeriodOpen(fechaEmision);
    const ec = await this.emissionContext(view, fechaEmision, input.serieNumeracionId);

    // 4. Tasa de cambio histórica a moneda base (FR-30).
    if (ec.rate === null || ec.importeTotalMonedaBaseCents === null) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.EXCHANGE_RATE_MISSING, {
        details: { rule: 'EXCHANGE_RATE_MISSING', divisa: view.divisa, monedaBase: ec.config.divisaBase, fechaEmision },
      });
    }

    // 5-6. Requisitos de emisión + patrón State (APPROVAL_REQUIRED / EMISSION_BLOCKED / transición ilegal → 422).
    const now = nowUtcIso(this.clock);
    const outcome: FacturaTransitionOutcome = ec.entity.emitir({ fechaEmision, readiness: ec.readiness, emisorUsuarioId: actor.id, now });
    if (ec.snapshot === null || ec.serie === null) {
      throw new UnprocessableEntityError('No se puede emitir la factura: faltan datos fiscales o serie de numeración.', { details: { rule: 'EMISSION_BLOCKED' } });
    }

    // 7-8. Snapshot fiscal congelado + lote atómico sin saltos ni duplicados.
    const applied = await this.deps.invoices.emitAtomically({
      invoiceId: id,
      expectedVersion: input.version,
      serieId: ec.serie.id,
      fechaEmision,
      datosFiscalesEmision: serializeFiscalSnapshot(ec.snapshot),
      categoriaNombreSnapshot: view.categoriaFacturaId === null ? null : ec.categoriaNombre,
      centroCosteNombreSnapshot: view.centroCosteId === null ? null : ec.centroCosteNombre,
      tasaCambioHistoricaId: ec.rate.id,
      tasaCambioMicrosSnapshot: ec.rate.tasaMicros,
      monedaBaseSnapshot: ec.config.divisaBase,
      importeTotalMonedaBaseCents: ec.importeTotalMonedaBaseCents,
      emitidaPorUsuarioId: actor.id,
      now,
      idempotency:
        idempotencyKey === null || requestHash === null ? null : this.reservation(idempotencyKey, operacion, actor.id, requestHash, 200, id),
    });
    if (!applied) {
      if (idempotencyKey !== null && requestHash !== null) {
        const existing = await this.findIdempotent(idempotencyKey, operacion, actor.id, requestHash);
        if (existing !== null) return this.replay(existing, rebuild);
      }
      throw new ConflictError(BILLING_MESSAGES.CONCURRENT_EMISSION, { details: { conflictType: 'CONCURRENT_EMISSION' } });
    }

    // 8b. Generación y sellado inmediato del PDF legal inmutable en R2 (FR-08, Q-06, NFR-37).
    const emittedView = await this.loadInvoice(id);
    const pdfDoc = await this.sealInvoiceLegalPdf(actor, emittedView, { anio: ec.serie.anio, prefijo: ec.serie.prefijo });

    // 8c. Envío automático opcional al emitir (SLICE-07, A-17): aislado en try/catch para jamás impedir ni revertir la emisión.
    const advertencias: Array<{ codigo: string; mensaje: string }> = [...ec.readiness.advertencias];
    if (input.enviarAutomaticamente === true && this.deps.communications !== undefined) {
      try {
        const sendResult = await this.deps.communications.sendInvoice(
          actor,
          id,
          {
            ...(input.fechaEnvioSimulada === undefined ? {} : { fechaEnvioSimulada: input.fechaEnvioSimulada }),
            bypassCalendarioLaboral: input.bypassCalendarioLaboral ?? false,
          },
          ctx,
          idempotencyKey === null ? null : `emit-auto:${idempotencyKey}`,
        );
        for (const adv of sendResult.body.advertencias) {
          if (!advertencias.some((existing) => existing.codigo === adv.codigo)) {
            advertencias.push(adv);
          }
        }
      } catch {
        advertencias.push({
          codigo: 'ENVIO_AUTOMATICO_FALLIDO',
          mensaje: 'La factura se emitió y selló correctamente, pero el envío automático no pudo completarse (A-17).',
        });
      }
    }

    const invoice = await this.getInvoice(actor, id);
    const body: EmitInvoiceResponse = { invoice, advertencias };
    if (idempotencyKey !== null) await this.deps.idempotency.finalize(idempotencyKey, operacion, actor.id, 200, JSON.stringify(body));

    // 9. Eventos de dominio → AuditoriaObserver.
    await this.publish(actor, AUDIT_ACTIONS.INVOICE_EMITTED, AUDIT_ENTITIES.FACTURA, id, ctx, {
      before: invoiceSnapshot(view),
      after: {
        numeroFactura: invoice.numeroFactura,
        serieNumeracionId: ec.serie.id,
        fechaEmision,
        transicion: { from: outcome.from, to: outcome.to },
        divisa: view.divisa,
        importeTotalCents: view.importeTotalCents,
        totalImpuestosCents: view.totalImpuestosCents,
        tasaCambioMicros: ec.rate.tasaMicros,
        tasaCambioHistoricaId: ec.rate.id,
        monedaBase: ec.config.divisaBase,
        importeTotalMonedaBaseCents: ec.importeTotalMonedaBaseCents,
        estadoEntrega: invoice.estadoEntrega,
        advertencias: advertencias.map((a) => a.codigo),
      },
    });
    await this.publish(actor, AUDIT_ACTIONS.INVOICE_PDF_GENERATED, AUDIT_ENTITIES.FACTURA, id, ctx, {
      after: {
        documentId: pdfDoc.id,
        numeroFactura: invoice.numeroFactura,
        sha256: pdfDoc.sha256,
        tamanoBytes: pdfDoc.tamanoBytes,
      },
    });
    return { statusCode: 200, body, replayed: false };
  }

  /* --------------------------------------- Transiciones (State) --------------------------------------- */

  /**
   * Plantilla común: versión → delegación en `Factura` (State) → persistencia con guarda de versión y estado de
   * origen → auditoría con la acción correspondiente.
   */
  private async transitionInvoice(
    actor: AuthenticatedActor,
    id: string,
    version: number,
    ctx: RequestContext,
    run: (entity: Factura) => FacturaTransitionOutcome,
    resolveOverrides?: (current: InvoiceView) => Promise<{ requiereAprobacion?: boolean }>,
  ): Promise<InvoiceDetail> {
    const current = await this.loadInvoice(id);
    if (current.version !== version) throw versionConflict(current.version);
    const overrides = resolveOverrides === undefined ? {} : await resolveOverrides(current);
    const outcome = run(toFacturaEntity(current, overrides));
    const now = nowUtcIso(this.clock);
    const { fechaEmision: _f, emitidaEn: _e, emitidaPorUsuarioId: _p, ...changes } = outcome.cambios;
    const updated = await this.deps.invoices.transition(id, version, current.estado, changes, now);
    if (updated === null) return this.invoiceConflictOrNotFound(id);
    const type = INVOICE_TRANSITION_AUDIT[outcome.accion];
    if (type !== undefined) {
      await this.publish(actor, type, AUDIT_ENTITIES.FACTURA, id, ctx, {
        before: invoiceSnapshot(current),
        after: { ...invoiceSnapshot(updated), transicion: { from: outcome.from, to: outcome.to } },
        motivo: outcome.motivo,
      });
    }
    return this.getInvoice(actor, id);
  }

  requestInvoiceApproval(actor: AuthenticatedActor, id: string, input: RequestInvoiceApproval, ctx: RequestContext): Promise<InvoiceDetail> {
    return this.transitionInvoice(actor, id, input.version, ctx, (f) =>
      f.solicitarAprobacion({ solicitanteId: actor.id, motivo: input.motivo, now: nowUtcIso(this.clock) }),
    );
  }

  approveInvoice(actor: AuthenticatedActor, id: string, input: ApproveInvoice, ctx: RequestContext): Promise<InvoiceDetail> {
    return this.transitionInvoice(actor, id, input.version, ctx, (f) =>
      f.aprobar({ aprobadorId: actor.id, comentarios: input.comentarios ?? null, now: nowUtcIso(this.clock) }),
    );
  }

  rejectInvoiceApproval(actor: AuthenticatedActor, id: string, input: RejectInvoiceApproval, ctx: RequestContext): Promise<InvoiceDetail> {
    return this.transitionInvoice(actor, id, input.version, ctx, (f) =>
      f.rechazarAprobacion({ aprobadorId: actor.id, comentarios: input.comentarios, now: nowUtcIso(this.clock) }),
    );
  }

  markInvoiceReady(actor: AuthenticatedActor, id: string, input: SimpleVersion, ctx: RequestContext): Promise<InvoiceDetail> {
    return this.transitionInvoice(
      actor,
      id,
      input.version,
      ctx,
      (f) => f.marcarListaParaEmitir(),
      async (current) => {
        // Reevalúa FR-49 / RB-16 con la tasa vigente para evitar eludir aprobación si cambió el tipo de cambio.
        const [config, lines] = await Promise.all([this.loadConfig(), this.deps.invoices.findLines(current.id)]);
        const today = this.today();
        const fechaRate = current.fechaEmision !== null && compareBusinessDates(current.fechaEmision, today) > 0 ? current.fechaEmision : today;
        const rate = await this.resolveRate(current.divisa, config.divisaBase, fechaRate);
        const totals = totalsFromLines(lines);
        const importeTotalMonedaBaseCents = rate === null ? null : convertCentsWithRateMicros(cents(current.importeTotalCents), rate.tasaMicros);
        const approval = evaluateInvoiceApprovalRequirement(
          {
            importeTotalMonedaBaseCents,
            subtotalBrutoCents: current.subtotalBrutoCents,
            totalDescuentoCents: current.totalDescuentoCents,
            maxDescuentoLineaBps: totals.maxDescuentoLineaBps,
            fechaVencimientoPersonalizada: current.fechaVencimientoPersonalizada,
          },
          this.thresholds(config),
        );
        return { requiereAprobacion: current.requiereAprobacion || approval.requiereAprobacion };
      },
    );
  }

  returnInvoiceToDraft(actor: AuthenticatedActor, id: string, input: SimpleVersion, ctx: RequestContext): Promise<InvoiceDetail> {
    return this.transitionInvoice(actor, id, input.version, ctx, (f) => f.devolverABorrador({ motivo: input.motivo ?? null }));
  }

  cancelInvoice(actor: AuthenticatedActor, id: string, input: CancelInvoice, ctx: RequestContext): Promise<InvoiceDetail> {
    return this.transitionInvoice(actor, id, input.version, ctx, (f) => f.anular({ motivo: input.motivo }));
  }

  markInvoiceOverdue(actor: AuthenticatedActor, id: string, input: SimpleVersion, ctx: RequestContext): Promise<InvoiceDetail> {
    return this.transitionInvoice(actor, id, input.version, ctx, (f) => f.marcarVencida({ today: this.today() }));
  }

  /* ------------------------------ Operaciones Batch Automatizadas (SLICE-08) ------------------------------ */

  /**
   * Crea, emite atómicamente (serie sin saltos, snapshot fiscal congelado, tasa histórica) y sella
   * el PDF legal inmutable en R2 para una factura recurrente mensual (`FR-05`, `FR-06`, `NFR-34`, `Q-06`).
   */
  async createAndEmitRecurringInvoice(
    input: CreateAndEmitRecurringInvoiceInput,
  ): Promise<CreateAndEmitRecurringInvoiceResult> {
    const config = await this.loadConfig();
    const billing = await this.billingInfo(input.clienteId);
    if (billing.agg.cliente.estado !== 'ACTIVO') {
      throw new UnprocessableEntityError(
        `El cliente no está ACTIVO (estado: ${billing.agg.cliente.estado}).`,
        { details: { rule: 'CLIENTE_ESTADO_INVALIDO' } },
      );
    }
    if (!billing.readiness.fiscalCompleto) {
      throw new UnprocessableEntityError('Los datos fiscales del cliente están incompletos (RB-04).', {
        details: { rule: 'DATOS_FISCALES_INCOMPLETOS' },
      });
    }

    await this.deps.periodGuard.assertPeriodOpen(input.fechaEmision);

    const serie = await this.resolveInvoiceSeries(undefined, input.fechaEmision);
    if (serie === null) {
      throw new UnprocessableEntityError(
        `No existe serie FACTURA activa para el año ${input.fechaEmision.slice(0, 4)}.`,
        { details: { rule: 'SIN_SERIE_ACTIVA' } },
      );
    }

    const rate = await this.resolveRate(input.divisa, config.divisaBase, input.fechaEmision);
    if (rate === null) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.EXCHANGE_RATE_MISSING, {
        details: { rule: 'SIN_TASA_CAMBIO', divisa: input.divisa, monedaBase: config.divisaBase },
      });
    }

    const categoria = await this.resolveCategory(input.categoriaFacturaId ?? null, null);
    const draft = new FacturaBuilder()
      .forClient(billing.agg.cliente.id, billing.agg.fiscal?.condicionesPagoDias ?? null, config.plazoPagoDefectoDias)
      .fromSubscription(input.suscripcionId)
      .withCategory(categoria)
      .withCurrency(input.divisa, config.divisaBase, rate.id === null ? null : { id: rate.id, tasaMicros: rate.tasaMicros })
      .withDates({
        fechaEmisionPrevista: input.fechaEmision,
        fechaVencimiento: input.fechaVencimiento,
        periodoFacturado: input.periodoFacturado,
      })
      .withLines([
        {
          conceptoCatalogoId: null,
          descripcion: input.descripcionLinea,
          cantidadX100: 100,
          precioUnitarioCents: input.precioUnitarioCents,
          descuentoBps: 0,
          impuestoBps: input.impuestoBps,
        },
      ])
      .withNotes(input.notas ?? null)
      .withApprovalThresholds(this.thresholds(config))
      .build();

    const invoiceId = this.newId();
    const now = nowUtcIso(this.clock);
    const creatorUserId = input.actor?.id ?? input.creadoPorUsuarioId;
    const record: InvoiceRecord = {
      ...this.draftToRecord(draft, invoiceId, creatorUserId, now),
      // Las cuotas recurrentes derivan de suscripciones ya contratadas y aprobadas en SLICE-04.
      requiereAprobacion: false,
      motivosAprobacion: [],
    };

    await this.insertRecurringDraftReclaimingOrphan(record, draft.lineas, input.suscripcionId, input.periodoFacturado, now);

    let insertedView: InvoiceView;
    let applied: boolean;
    let outcome: ReturnType<ReturnType<typeof toFacturaEntity>['emitir']>;
    let importeTotalMonedaBaseCents: ReturnType<typeof convertCentsWithRateMicros>;
    try {
      insertedView = await this.loadInvoice(invoiceId);
      const snapshot = buildFiscalEmissionSnapshot(
        {
          nombreEmpresa: config.nombreEmpresa,
          identificacionFiscal: config.identificacionFiscal,
          direccionFiscal: config.direccionFiscal,
          codigoPostal: config.codigoPostal,
          ciudad: config.ciudad,
          pais: config.pais,
          emailContacto: config.emailContacto,
          telefonoContacto: config.telefonoContacto,
        },
        { clienteId: billing.agg.cliente.id, nombreComercial: billing.agg.cliente.nombre, fiscal: billing.agg.fiscal },
        now,
      );

      importeTotalMonedaBaseCents = convertCentsWithRateMicros(cents(insertedView.importeTotalCents), rate.tasaMicros);
      outcome = toFacturaEntity(insertedView, { requiereAprobacion: false }).emitir({
        fechaEmision: input.fechaEmision,
        readiness: { puedeEmitir: true, bloqueos: [] },
        emisorUsuarioId: input.actor?.id ?? null,
        now,
      });

      applied = await this.deps.invoices.emitAtomically({
        invoiceId,
        expectedVersion: insertedView.version,
        serieId: serie.id,
        fechaEmision: input.fechaEmision,
        datosFiscalesEmision: serializeFiscalSnapshot(snapshot),
        categoriaNombreSnapshot: categoria?.nombre ?? null,
        centroCosteNombreSnapshot: null,
        tasaCambioHistoricaId: rate.id,
        tasaCambioMicrosSnapshot: rate.tasaMicros,
        monedaBaseSnapshot: config.divisaBase,
        importeTotalMonedaBaseCents,
        emitidaPorUsuarioId: input.actor?.id ?? null,
        now,
        idempotency: null,
      });
    } catch (error) {
      // NFR-47: un fallo entre la inserción y la emisión no debe dejar un BORRADOR recurrente huérfano
      // (deleteDraft solo elimina BORRADOR sin número, por lo que nunca afecta a una factura ya emitida).
      await this.deps.invoices.deleteDraft(invoiceId).catch(() => false);
      throw error;
    }

    if (!applied) {
      await this.deps.invoices.deleteDraft(invoiceId);
      throw new ConflictError(BILLING_MESSAGES.CONCURRENT_EMISSION, {
        details: { conflictType: 'CONCURRENT_EMISSION' },
      });
    }

    const emittedView = await this.loadInvoice(invoiceId);
    const pdfDoc = await this.sealInvoiceLegalPdf(input.actor, emittedView, { anio: serie.anio, prefijo: serie.prefijo });

    await this.publish(input.actor, AUDIT_ACTIONS.INVOICE_CREATED, AUDIT_ENTITIES.FACTURA, invoiceId, input.ctx, {
      after: {
        ...invoiceSnapshot(record),
        suscripcionId: input.suscripcionId,
        periodoFacturado: input.periodoFacturado,
        origenBatch: true,
      },
    });
    await this.publish(input.actor, AUDIT_ACTIONS.INVOICE_EMITTED, AUDIT_ENTITIES.FACTURA, invoiceId, input.ctx, {
      before: invoiceSnapshot(insertedView),
      after: {
        numeroFactura: emittedView.numeroFactura,
        serieNumeracionId: serie.id,
        fechaEmision: input.fechaEmision,
        periodoFacturado: input.periodoFacturado,
        suscripcionId: input.suscripcionId,
        transicion: { from: outcome.from, to: outcome.to },
        divisa: emittedView.divisa,
        importeTotalCents: emittedView.importeTotalCents,
        importeTotalMonedaBaseCents,
        estadoEntrega: emittedView.estadoEntrega,
      },
    });
    await this.publish(input.actor, AUDIT_ACTIONS.INVOICE_PDF_GENERATED, AUDIT_ENTITIES.FACTURA, invoiceId, input.ctx, {
      after: {
        documentId: pdfDoc.id,
        numeroFactura: emittedView.numeroFactura,
        sha256: pdfDoc.sha256,
        tamanoBytes: pdfDoc.tamanoBytes,
      },
    });

    return {
      facturaId: emittedView.id,
      numeroFactura: emittedView.numeroFactura ?? emittedView.id,
      estadoEntrega: emittedView.estadoEntrega,
      importeTotalCents: emittedView.importeTotalCents,
      divisa: emittedView.divisa,
      pdfDocumentId: pdfDoc.id,
    };
  }

  /**
   * Inserta el BORRADOR recurrente. Si choca con `uq_facturas_recurrente_suscripcion_periodo` y la fila existente
   * es un BORRADOR sin número (caída previa entre inserción y emisión, NFR-47/Q-05), lo elimina y reintenta una vez;
   * si la existente ya está emitida, lanza `RECURRING_INVOICE_DUPLICATE` (NFR-05).
   */
  private async insertRecurringDraftReclaimingOrphan(
    record: InvoiceRecord,
    lineas: Parameters<typeof toLineRecords>[0],
    suscripcionId: string,
    periodoFacturado: BusinessDate,
    now: string,
  ): Promise<void> {
    const duplicate = (): ConflictError =>
      new ConflictError('Ya existe una factura recurrente para esta suscripción y periodo.', {
        details: { conflictType: 'RECURRING_INVOICE_DUPLICATE' },
      });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await this.deps.invoices.insert(record, toLineRecords(lineas, { facturaId: record.id }, now, this.newId));
        return;
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        const existing = await this.deps.invoices.findRecurringBySubscriptionPeriod(suscripcionId, periodoFacturado);
        if (existing === null || existing.estado !== 'BORRADOR' || existing.numeroFactura !== null || attempt > 0) {
          throw duplicate();
        }
        const removed = await this.deps.invoices.deleteDraft(existing.id);
        if (!removed) throw duplicate();
      }
    }
    throw duplicate();
  }

  /**
   * Transiciona automáticamente una factura `EMITIDA` a `VENCIDA` delegando en `FacturaState.marcarVencida`
   * para una fecha de negocio controlada (Cron o Modo Demo).
   */
  async markInvoiceOverdueAutomated(
    actor: AuthenticatedActor | null,
    id: string,
    fechaNegocio: BusinessDate,
    ctx: RequestContext,
  ): Promise<MarkInvoiceOverdueAutomatedResult> {
    const current = await this.deps.invoices.findView(id);
    if (current === null) {
      return { transitioned: false, numeroFactura: null, reason: 'Factura no encontrada.' };
    }
    if (current.estado !== 'EMITIDA') {
      return {
        transitioned: false,
        numeroFactura: current.numeroFactura,
        reason: `La factura ya está en estado ${current.estado}.`,
      };
    }

    const outcome = toFacturaEntity(current).marcarVencida({ today: fechaNegocio });
    const now = nowUtcIso(this.clock);
    const updated = await this.deps.invoices.transition(id, current.version, 'EMITIDA', { estado: 'VENCIDA' }, now);
    if (updated === null) {
      return {
        transitioned: false,
        numeroFactura: current.numeroFactura,
        reason: 'La factura cambió de estado simultáneamente.',
      };
    }

    await this.publish(actor, AUDIT_ACTIONS.INVOICE_MARKED_OVERDUE, AUDIT_ENTITIES.FACTURA, id, ctx, {
      before: invoiceSnapshot(current),
      after: {
        ...invoiceSnapshot(updated),
        transicion: { from: outcome.from, to: outcome.to },
        fechaEvaluacion: fechaNegocio,
      },
      motivo: outcome.motivo,
    });

    return { transitioned: true, numeroFactura: current.numeroFactura };
  }

  /* --------------------------------------- PDFs (FR-08, FR-58, Q-06, NFR-37) --------------------------------------- */

  private async resolveSeriesMeta(
    serieNumeracionId: string | null,
    numeroDocumento: string | null,
    fechaEmision: string | null,
    fallbackPrefix: string,
  ): Promise<{ anio: number; prefijo: string }> {
    if (serieNumeracionId !== null) {
      const serie = await this.deps.series.findById(serieNumeracionId);
      if (serie !== null) return { anio: serie.anio, prefijo: serie.prefijo };
    }
    if (numeroDocumento !== null) {
      const match = /^([A-Za-z0-9_-]+)-(\d{4})-\d+$/.exec(numeroDocumento);
      if (match && match[1] && match[2]) {
        return { prefijo: match[1], anio: Number(match[2]) };
      }
    }
    const anio = fechaEmision ? Number(fechaEmision.slice(0, 4)) : Number(this.today().slice(0, 4));
    return { anio, prefijo: fallbackPrefix };
  }

  /**
   * Genera y sella una sola vez el PDF legal inmutable de una factura emitida usando exclusivamente
   * el snapshot fiscal y las líneas congeladas (`Q-06`, `NFR-37`).
   */
  private async sealInvoiceLegalPdf(
    actor: AuthenticatedActor | null,
    view: InvoiceView,
    seriesHint?: { anio: number; prefijo: string },
  ): Promise<DocumentoRecord> {
    const existing = await this.deps.documents.findLegalPdf('FACTURA_PDF', view.id);
    if (existing !== null) {
      if (view.rutaPdf === null) {
        await this.deps.invoices.setRutaPdfOnce(view.id, existing.r2Key, nowUtcIso(this.clock));
      }
      return existing;
    }

    const snapshot = parseFiscalSnapshot(view.datosFiscalesEmision);
    if (snapshot === null) {
      throw new UnprocessableEntityError('La factura emitida carece de snapshot fiscal congelado para generar el PDF.');
    }
    const [lines, meta] = await Promise.all([
      this.deps.invoices.findLines(view.id),
      seriesHint ? Promise.resolve(seriesHint) : this.resolveSeriesMeta(view.serieNumeracionId, view.numeroFactura, view.fechaEmision, 'FAC'),
    ]);
    const totals = totalsFromLines(lines);

    const bytes = await this.invoicePdfGenerator.generate({
      esBorrador: false,
      numeroFactura: view.numeroFactura,
      fechaEmision: view.fechaEmision ?? this.today(),
      fechaVencimiento: view.fechaVencimiento,
      periodoFacturado: view.periodoFacturado,
      categoriaNombre: view.categoriaNombreSnapshot,
      centroCosteNombre: view.centroCosteNombreSnapshot,
      divisa: view.divisa,
      monedaBase: view.monedaBaseSnapshot,
      tasaCambioMicros: view.tasaCambioMicrosSnapshot,
      importeTotalMonedaBaseCents: view.importeTotalMonedaBaseCents,
      snapshot,
      lineas: lines,
      subtotalBrutoCents: view.subtotalBrutoCents,
      totalDescuentoCents: view.totalDescuentoCents,
      baseImponibleCents: view.baseImponibleCents,
      totalImpuestosCents: view.totalImpuestosCents,
      importeTotalCents: view.importeTotalCents,
      desgloseImpuestos: totals.desgloseImpuestos,
      notas: view.notas,
    });

    const now = nowUtcIso(this.clock);
    const filename = `${view.numeroFactura ?? view.id}.pdf`;
    const doc = await this.deps.documentStorage.storeImmutableLegalPdf({
      tipoDocumento: 'FACTURA_PDF',
      entidadTipo: 'FACTURA',
      entidadId: view.id,
      clienteId: view.clienteId,
      anio: meta.anio,
      prefijoSerie: meta.prefijo,
      nombreOriginal: filename,
      bytes,
      subidoPorUsuarioId: actor?.id ?? view.creadoPorUsuarioId,
      now,
    });

    await this.deps.invoices.setRutaPdfOnce(view.id, doc.r2Key, now);
    return doc;
  }

  /**
   * Vista previa PDF al vuelo para facturas en pre-emisión (`FR-58`):
   * marca de agua de borrador, sin escribir en R2 ni incrementar `series_numeracion`.
   */
  async previewInvoicePdf(_actor: AuthenticatedActor, id: string): Promise<{ bytes: Uint8Array; filename: string }> {
    const view = await this.loadInvoice(id);
    if (view.estado !== 'BORRADOR' && view.estado !== 'PENDIENTE_APROBACION' && view.estado !== 'LISTA_PARA_EMITIR') {
      throw new UnprocessableEntityError(BILLING_MESSAGES.PREVIEW_PDF_ISSUED, {
        details: { rule: 'PREVIEW_NOT_ALLOWED', estado: view.estado },
      });
    }

    const [config, agg, lines] = await Promise.all([
      this.loadConfig(),
      this.deps.clients.findById(view.clienteId),
      this.deps.invoices.findLines(view.id),
    ]);
    if (agg === null) throw new NotFoundError(BILLING_MESSAGES.CLIENT_NOT_FOUND);

    const fechaEmision = view.fechaEmision ?? this.today();
    const rate = await this.resolveRate(view.divisa, config.divisaBase, fechaEmision);
    const totals = totalsFromLines(lines);
    const PLACEHOLDER = '[PENDIENTE DE COMPLETAR]';

    const snapshot: FiscalEmissionSnapshot = {
      version: 1,
      generadoEn: nowUtcIso(this.clock),
      emisor: {
        nombreEmpresa: config.nombreEmpresa,
        identificacionFiscal: config.identificacionFiscal,
        direccionFiscal: config.direccionFiscal,
        codigoPostal: config.codigoPostal,
        ciudad: config.ciudad,
        pais: config.pais,
        emailContacto: config.emailContacto,
        telefonoContacto: config.telefonoContacto,
      },
      receptor: {
        clienteId: agg.cliente.id,
        nombreComercial: agg.cliente.nombre,
        razonSocial: agg.fiscal?.razonSocial?.trim() || agg.cliente.nombre || PLACEHOLDER,
        idFiscal: agg.fiscal?.idFiscal?.trim() || PLACEHOLDER,
        direccionFiscal: agg.fiscal?.direccionFiscal?.trim() || PLACEHOLDER,
        codigoPostal: agg.fiscal?.codigoPostal ?? null,
        ciudad: agg.fiscal?.ciudadFiscal?.trim() || PLACEHOLDER,
        pais: agg.fiscal?.pais?.trim() || PLACEHOLDER,
        divisa: agg.fiscal?.divisa?.trim() || view.divisa,
      },
    };

    const bytes = await this.invoicePdfGenerator.generate({
      esBorrador: true,
      numeroFactura: null,
      fechaEmision,
      fechaVencimiento: view.fechaVencimiento,
      periodoFacturado: view.periodoFacturado,
      categoriaNombre: view.categoriaNombreActual ?? view.categoriaNombreSnapshot,
      centroCosteNombre: view.centroCosteNombreActual ?? view.centroCosteNombreSnapshot,
      divisa: view.divisa,
      monedaBase: config.divisaBase,
      tasaCambioMicros: rate?.tasaMicros ?? view.tasaCambioMicrosSnapshot,
      importeTotalMonedaBaseCents:
        rate === null ? view.importeTotalMonedaBaseCents : convertCentsWithRateMicros(cents(view.importeTotalCents), rate.tasaMicros),
      snapshot,
      lineas: lines,
      subtotalBrutoCents: view.subtotalBrutoCents,
      totalDescuentoCents: view.totalDescuentoCents,
      baseImponibleCents: view.baseImponibleCents,
      totalImpuestosCents: view.totalImpuestosCents,
      importeTotalCents: view.importeTotalCents,
      desgloseImpuestos: totals.desgloseImpuestos,
      notas: view.notas,
    });

    return { bytes, filename: `borrador-factura-${view.id.slice(0, 8)}.pdf` };
  }

  /**
   * Descarga el PDF legal definitivo de una factura emitida vía `SecureDocumentProxy`.
   * Materializa y sella una sola vez las facturas emitidas previas del seed (`ruta_pdf IS NULL`).
   */
  async downloadInvoiceLegalPdf(actor: AuthenticatedActor, id: string, ctx: RequestContext): Promise<StoredDocumentStream> {
    const doc = await this.ensureInvoiceLegalPdf(actor, id, ctx);
    return this.deps.documentStorage.download(actor, doc.id, ctx);
  }

  /**
   * Devuelve el PDF legal inmutable de una factura emitida, sellándolo una sola vez si aún no existe
   * (facturas emitidas previas del seed). Reutilizado por la descarga segura y por `ComunicacionesFacade`
   * antes de enviar `FACTURA_EMITIDA` (SLICE-07 §3.3). La autorización la aplica el llamante.
   */
  async ensureInvoiceLegalPdf(actor: AuthenticatedActor | null, id: string, ctx: RequestContext): Promise<DocumentoRecord> {
    const view = await this.loadInvoice(id);
    if (view.numeroFactura === null) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.INVOICE_NOT_EMITTED, {
        details: { rule: 'INVOICE_NOT_EMITTED', estado: view.estado },
      });
    }

    let doc = await this.deps.documents.findLegalPdf('FACTURA_PDF', view.id);
    if (doc === null) {
      doc = await this.sealInvoiceLegalPdf(actor, view);
      await this.publish(actor, AUDIT_ACTIONS.INVOICE_PDF_GENERATED, AUDIT_ENTITIES.FACTURA, view.id, ctx, {
        after: {
          documentId: doc.id,
          numeroFactura: view.numeroFactura,
          sha256: doc.sha256,
          tamanoBytes: doc.tamanoBytes,
          selladoPerezoso: true,
        },
      });
    }
    return doc;
  }

  /* ------------------------------ Facturas Rectificativas (SLICE-06, FR-87) ------------------------------ */

  private async resolveCreditNoteSeries(serieId: string | undefined, fechaEmision: BusinessDate): Promise<SeriesRecord> {
    const anio = Number(fechaEmision.slice(0, 4));
    if (serieId === undefined) {
      const active = await this.deps.series.findActive('RECTIFICATIVA', anio);
      if (active === null) {
        throw new UnprocessableEntityError(BILLING_MESSAGES.CREDIT_NOTE_SERIES_INVALID, {
          details: { rule: 'SIN_SERIE_RECTIFICATIVA', anio },
        });
      }
      return active;
    }
    const serie = await this.deps.series.findById(serieId);
    if (serie === null || !serie.activa || serie.tipoDocumento !== 'RECTIFICATIVA' || serie.anio !== anio) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.CREDIT_NOTE_SERIES_INVALID, {
        details: { rule: 'SERIE_INVALIDA', serieNumeracionId: serieId },
      });
    }
    return serie;
  }

  private toCreditNoteLineDto(l: CreditNoteLineRecord): CreditNoteLineDto {
    return {
      id: l.id,
      orden: l.orden,
      descripcion: l.descripcion,
      cantidadX100: l.cantidadX100,
      precioUnitarioCents: l.precioUnitarioCents,
      descuentoBps: l.descuentoBps,
      impuestoBps: l.impuestoBps,
      importeBrutoCents: l.importeBrutoCents,
      importeDescuentoCents: l.importeDescuentoCents,
      baseImponibleCents: l.baseImponibleCents,
      importeImpuestoCents: l.importeImpuestoCents,
      totalLineaCents: l.totalLineaCents,
    };
  }

  private creditNoteLineToCalculated(l: CreditNoteLineRecord): CalculatedLine {
    return {
      orden: l.orden,
      conceptoCatalogoId: null,
      descripcion: l.descripcion,
      cantidadX100: l.cantidadX100,
      precioUnitarioCents: cents(l.precioUnitarioCents),
      descuentoBps: basisPoints(l.descuentoBps),
      impuestoBps: basisPoints(l.impuestoBps),
      importeBrutoCents: cents(l.importeBrutoCents),
      importeDescuentoCents: cents(l.importeDescuentoCents),
      baseImponibleCents: cents(l.baseImponibleCents),
      importeImpuestoCents: cents(l.importeImpuestoCents),
      totalLineaCents: cents(l.totalLineaCents),
    };
  }

  private toCreditNoteSummaryItem(view: CreditNoteView, users: Map<string, UserRef>): CreditNoteSummaryItem {
    const ref = (id: string | null): UserRef | null => (id === null ? null : (users.get(id) ?? { id, nombre: 'Usuario desconocido', email: '' }));
    return {
      id: view.id,
      facturaOriginalId: view.facturaOriginalId,
      facturaOriginalNumero: view.facturaOriginalNumero,
      cliente: {
        id: view.clienteId,
        nombreComercial: view.clienteNombre,
        estado: view.clienteEstado,
      },
      numeroRectificativa: view.numeroRectificativa,
      tipoRectificacion: view.tipoRectificacion,
      estado: view.estado,
      fechaEmision: view.fechaEmision,
      motivo: view.motivo,
      divisa: view.divisa,
      subtotalBrutoCents: view.subtotalBrutoCents,
      totalDescuentoCents: view.totalDescuentoCents,
      baseImponibleCents: view.baseImponibleCents,
      totalImpuestosCents: view.totalImpuestosCents,
      importeRectificacionCents: view.importeRectificacionCents,
      tasaCambioMicrosSnapshot: view.tasaCambioMicrosSnapshot,
      monedaBaseSnapshot: view.monedaBaseSnapshot,
      importeMonedaBaseCents: view.importeMonedaBaseCents,
      saldoFacturaAntesCents: view.saldoFacturaAntesCents,
      saldoFacturaDespuesCents: view.saldoFacturaDespuesCents,
      saldoFavorClienteCents: view.saldoFavorClienteCents,
      pdfDocumentId: view.pdfDocumentId,
      solicitadoPor: ref(view.solicitadoPorUsuarioId) ?? { id: view.solicitadoPorUsuarioId, nombre: 'Usuario desconocido', email: '' },
      solicitadoEn: view.solicitadoEn,
      resueltoPor: ref(view.resueltoPorUsuarioId),
      resueltoEn: view.resueltoEn,
      comentariosResolucion: view.comentariosResolucion,
      emitidaEn: view.emitidaEn,
      version: view.version,
      createdAt: view.createdAt,
      updatedAt: view.updatedAt,
    };
  }

  private toCreditNoteDetail(view: CreditNoteView, lines: readonly CreditNoteLineRecord[], users: Map<string, UserRef>): CreditNoteDetail {
    const totals = calculateDocumentTotals(lines.map((l) => this.creditNoteLineToCalculated(l)));
    return {
      ...this.toCreditNoteSummaryItem(view, users),
      datosFiscalesEmision: parseFiscalSnapshot(view.datosFiscalesEmision),
      desgloseImpuestos: toTaxBreakdownDto(totals.desgloseImpuestos),
      lineas: lines.map((l) => this.toCreditNoteLineDto(l)),
    };
  }

  private async loadCreditNote(id: string): Promise<CreditNoteView> {
    const view = await this.deps.creditNotes.findView(id);
    if (view === null) throw new NotFoundError(BILLING_MESSAGES.CREDIT_NOTE_NOT_FOUND);
    return view;
  }

  async listCreditNotes(_actor: AuthenticatedActor, query: CreditNotesListQuery, scope: AccessScopeFilter): Promise<CreditNotesListResponse> {
    const { items, total } = await this.deps.creditNotes.list(
      {
        estado: query.estado,
        clienteId: query.clienteId,
        facturaOriginalId: query.facturaOriginalId,
        q: query.q,
        limit: query.limit,
        offset: query.offset,
      },
      scope,
    );
    const userIds = items.flatMap((v) => [v.solicitadoPorUsuarioId, ...(v.resueltoPorUsuarioId ? [v.resueltoPorUsuarioId] : [])]);
    const users = await this.deps.invoices.findUserRefs(userIds);
    return {
      items: items.map((v) => this.toCreditNoteSummaryItem(v, users)),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async listInvoiceCreditNotes(_actor: AuthenticatedActor, invoiceId: string): Promise<InvoiceCreditNotesResponse> {
    const [invoice, views, agg] = await Promise.all([
      this.loadInvoice(invoiceId),
      this.deps.creditNotes.listByInvoice(invoiceId),
      this.deps.creditNotes.aggregateEmittedByInvoice(invoiceId),
    ]);
    const userIds = views.flatMap((v) => [v.solicitadoPorUsuarioId, ...(v.resueltoPorUsuarioId ? [v.resueltoPorUsuarioId] : [])]);
    const [linesMap, users] = await Promise.all([
      this.deps.creditNotes.findLinesByCreditNoteIds(views.map((v) => v.id)),
      this.deps.invoices.findUserRefs(userIds),
    ]);
    const restante = computeRemainingRectifiableCents(invoice.importeTotalCents, agg.totalRectificadoCents);
    return {
      summary: {
        importeOriginalCents: invoice.importeTotalCents,
        totalRectificadoCents: agg.totalRectificadoCents,
        importeRectificableRestanteCents: restante,
        saldoPendienteCents: invoice.saldoPendienteCents,
        saldoFavorClienteCents: agg.saldoFavorClienteCents,
        divisa: invoice.divisa,
        puedeSolicitarRectificativa: isInvoiceRectifiable(invoice.estado) && restante > 0,
      },
      items: views.map((v) => this.toCreditNoteDetail(v, linesMap.get(v.id) ?? [], users)),
    };
  }

  async getCreditNote(_actor: AuthenticatedActor, id: string): Promise<CreditNoteDetail> {
    const view = await this.loadCreditNote(id);
    const userIds = [view.solicitadoPorUsuarioId, ...(view.resueltoPorUsuarioId ? [view.resueltoPorUsuarioId] : [])];
    const [lines, users] = await Promise.all([this.deps.creditNotes.findLines(id), this.deps.invoices.findUserRefs(userIds)]);
    return this.toCreditNoteDetail(view, lines, users);
  }

  async requestCreditNote(
    actor: AuthenticatedActor,
    invoiceId: string,
    input: CreateCreditNoteRequest,
    ctx: RequestContext,
  ): Promise<CreditNoteDetail> {
    const [invoice, originalLines, agg] = await Promise.all([
      this.loadInvoice(invoiceId),
      this.deps.invoices.findLines(invoiceId),
      this.deps.creditNotes.aggregateEmittedByInvoice(invoiceId),
    ]);

    const calculated = calculateCreditNoteDraft({
      facturaOriginal: {
        id: invoice.id,
        numeroFactura: invoice.numeroFactura,
        estado: invoice.estado,
        divisa: invoice.divisa,
        subtotalBrutoCents: invoice.subtotalBrutoCents,
        totalDescuentoCents: invoice.totalDescuentoCents,
        baseImponibleCents: invoice.baseImponibleCents,
        totalImpuestosCents: invoice.totalImpuestosCents,
        importeTotalCents: invoice.importeTotalCents,
        saldoPendienteCents: invoice.saldoPendienteCents,
        tasaCambioMicrosSnapshot: invoice.tasaCambioMicrosSnapshot,
        monedaBaseSnapshot: invoice.monedaBaseSnapshot,
        lineas: originalLines,
      },
      totalYaRectificadoCents: agg.totalRectificadoCents,
      tipoRectificacion: input.tipoRectificacion,
      lineasParciales: input.lineas?.map((l) => ({
        descripcion: l.descripcion,
        cantidadX100: l.cantidadX100,
        precioUnitarioCents: l.precioUnitarioCents,
        descuentoBps: l.descuentoBps,
        impuestoBps: l.impuestoBps,
      })),
    });

    const id = this.newId();
    const now = nowUtcIso(this.clock);
    const record: CreditNoteRecord = {
      id,
      facturaOriginalId: invoice.id,
      clienteId: invoice.clienteId,
      serieNumeracionId: null,
      numeroRectificativa: null,
      tipoRectificacion: input.tipoRectificacion,
      estado: 'PENDIENTE_APROBACION',
      fechaEmision: null,
      motivo: input.motivo,
      datosFiscalesEmision: null,
      divisa: invoice.divisa,
      subtotalBrutoCents: calculated.totals.subtotalBrutoCents,
      totalDescuentoCents: calculated.totals.totalDescuentoCents,
      baseImponibleCents: calculated.totals.baseImponibleCents,
      totalImpuestosCents: calculated.totals.totalImpuestosCents,
      importeRectificacionCents: calculated.importeRectificacionCents,
      tasaCambioMicrosSnapshot: calculated.tasaCambioMicrosSnapshot,
      monedaBaseSnapshot: calculated.monedaBaseSnapshot,
      importeMonedaBaseCents: calculated.importeMonedaBaseCents,
      saldoFacturaAntesCents: null,
      saldoFacturaDespuesCents: null,
      saldoFavorClienteCents: 0,
      rutaPdf: null,
      solicitadoPorUsuarioId: actor.id,
      solicitadoEn: now,
      resueltoPorUsuarioId: null,
      resueltoEn: null,
      comentariosResolucion: null,
      emitidaEn: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    const lines: CreditNoteLineRecord[] = calculated.lineas.map((l) => ({
      id: this.newId(),
      rectificativaId: id,
      orden: l.orden,
      descripcion: l.descripcion,
      cantidadX100: l.cantidadX100,
      precioUnitarioCents: l.precioUnitarioCents,
      descuentoBps: l.descuentoBps,
      impuestoBps: l.impuestoBps,
      importeBrutoCents: l.importeBrutoCents,
      importeDescuentoCents: l.importeDescuentoCents,
      baseImponibleCents: l.baseImponibleCents,
      importeImpuestoCents: l.importeImpuestoCents,
      totalLineaCents: l.totalLineaCents,
      createdAt: now,
    }));

    await this.deps.creditNotes.insert(record, lines);
    await this.publish(actor, AUDIT_ACTIONS.CREDIT_NOTE_REQUESTED, AUDIT_ENTITIES.FACTURA_RECTIFICATIVA, id, ctx, {
      after: {
        facturaOriginalId: invoice.id,
        facturaOriginalNumero: invoice.numeroFactura,
        tipoRectificacion: record.tipoRectificacion,
        importeRectificacionCents: record.importeRectificacionCents,
        importeMonedaBaseCents: record.importeMonedaBaseCents,
        divisa: record.divisa,
      },
      motivo: record.motivo,
    });

    return this.getCreditNote(actor, id);
  }

  /**
   * Genera y sella una sola vez el PDF legal inmutable de una rectificativa EMITIDA usando exclusivamente
   * los datos congelados en D1 (snapshot fiscal, líneas, saldos y numeración) (`Q-06`, `NFR-37`).
   * Si el PDF ya existe, solo garantiza `ruta_pdf` y devuelve el registro original sin regenerar nada.
   */
  private async sealCreditNoteLegalPdf(
    actor: AuthenticatedActor,
    cn: CreditNoteView,
    seriesHint?: { anio: number; prefijo: string },
  ): Promise<{ doc: DocumentoRecord; generated: boolean }> {
    const existing = await this.deps.documents.findLegalPdf('RECTIFICATIVA_PDF', cn.id);
    if (existing !== null) {
      if (cn.rutaPdf === null) {
        await this.deps.creditNotes.setRutaPdfOnce(cn.id, existing.r2Key, nowUtcIso(this.clock));
      }
      return { doc: existing, generated: false };
    }

    const snapshot = parseFiscalSnapshot(cn.datosFiscalesEmision);
    if (cn.estado !== 'EMITIDA' || cn.numeroRectificativa === null || cn.fechaEmision === null || snapshot === null) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.CREDIT_NOTE_SNAPSHOT_MISSING, {
        details: { rule: 'CREDIT_NOTE_NOT_EMITTED', estado: cn.estado },
      });
    }

    let meta = seriesHint;
    if (meta === undefined) {
      const serie = cn.serieNumeracionId === null ? null : await this.deps.series.findById(cn.serieNumeracionId);
      meta = serie === null ? { anio: Number(cn.fechaEmision.slice(0, 4)), prefijo: 'REC' } : { anio: serie.anio, prefijo: serie.prefijo };
    }

    const lines = await this.deps.creditNotes.findLines(cn.id);
    const totals = calculateDocumentTotals(lines.map((l) => this.creditNoteLineToCalculated(l)));
    const bytes = await this.creditNotePdfGenerator.generate({
      numeroRectificativa: cn.numeroRectificativa,
      tipoRectificacion: cn.tipoRectificacion,
      fechaEmision: cn.fechaEmision,
      facturaOriginalNumero: cn.facturaOriginalNumero ?? cn.facturaOriginalId,
      facturaOriginalFechaEmision: cn.facturaOriginalFechaEmision,
      motivo: cn.motivo,
      divisa: cn.divisa,
      monedaBase: cn.monedaBaseSnapshot,
      tasaCambioMicros: cn.tasaCambioMicrosSnapshot,
      importeMonedaBaseCents: cn.importeMonedaBaseCents,
      saldoFacturaAntesCents: cn.saldoFacturaAntesCents,
      saldoFacturaDespuesCents: cn.saldoFacturaDespuesCents,
      saldoFavorClienteCents: cn.saldoFavorClienteCents,
      snapshot,
      lineas: lines,
      subtotalBrutoCents: cn.subtotalBrutoCents,
      totalDescuentoCents: cn.totalDescuentoCents,
      baseImponibleCents: cn.baseImponibleCents,
      totalImpuestosCents: cn.totalImpuestosCents,
      importeRectificacionCents: cn.importeRectificacionCents,
      desgloseImpuestos: totals.desgloseImpuestos,
    });

    const now = nowUtcIso(this.clock);
    const doc = await this.deps.documentStorage.storeImmutableLegalPdf({
      tipoDocumento: 'RECTIFICATIVA_PDF',
      entidadTipo: 'RECTIFICATIVA',
      entidadId: cn.id,
      clienteId: cn.clienteId,
      anio: meta.anio,
      prefijoSerie: meta.prefijo,
      nombreOriginal: `${cn.numeroRectificativa}.pdf`,
      bytes,
      subidoPorUsuarioId: actor.id,
      now,
    });
    await this.deps.creditNotes.setRutaPdfOnce(cn.id, doc.r2Key, now);
    return { doc, generated: true };
  }

  /** Sellado perezoso único del PDF de una rectificativa EMITIDA que quedó sin PDF por una interrupción. */
  private async recoverCreditNoteLegalPdf(actor: AuthenticatedActor, creditNoteId: string, ctx: RequestContext): Promise<void> {
    const cn = await this.loadCreditNote(creditNoteId);
    if (cn.estado !== 'EMITIDA' || cn.pdfDocumentId !== null) return;
    const { doc, generated } = await this.sealCreditNoteLegalPdf(actor, cn);
    if (!generated) return;
    await this.publish(actor, AUDIT_ACTIONS.CREDIT_NOTE_PDF_GENERATED, AUDIT_ENTITIES.FACTURA_RECTIFICATIVA, cn.id, ctx, {
      after: {
        documentId: doc.id,
        numeroRectificativa: cn.numeroRectificativa,
        sha256: doc.sha256,
        tamanoBytes: doc.tamanoBytes,
        selladoPerezoso: true,
      },
    });
  }

  async approveAndEmitCreditNote(
    actor: AuthenticatedActor,
    id: string,
    input: ApproveAndEmitCreditNoteRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<ApproveCreditNoteResponse>> {
    const operacion = IDEMPOTENCY_OPERATIONS.CREDIT_NOTE_EMIT;
    const requestHash = idempotencyKey === null ? null : await computeRequestHash(id, input);
    const rebuild = async (creditNoteId: string): Promise<ApproveCreditNoteResponse> => {
      // Recuperación: si la emisión se interrumpió tras el lote D1 (antes de sellar el PDF), el reintento
      // con la misma `Idempotency-Key` sella el PDF legal una única vez a partir de los datos congelados.
      await this.recoverCreditNoteLegalPdf(actor, creditNoteId, ctx);
      const creditNote = await this.getCreditNote(actor, creditNoteId);
      const invoice = await this.getInvoice(actor, creditNote.facturaOriginalId);
      return { creditNote, invoice };
    };

    if (idempotencyKey !== null && requestHash !== null) {
      const existing = await this.findIdempotent(idempotencyKey, operacion, actor.id, requestHash);
      if (existing !== null) return this.replay(existing, rebuild);
    }

    const cn = await this.loadCreditNote(id);
    if (cn.estado !== 'PENDIENTE_APROBACION') {
      throw new UnprocessableEntityError(BILLING_MESSAGES.CREDIT_NOTE_NOT_PENDING, {
        details: { rule: 'CREDIT_NOTE_STATE', estado: cn.estado },
      });
    }
    if (cn.version !== input.version) {
      throw versionConflict(cn.version);
    }

    const fechaEmision = input.fechaEmision === undefined ? this.today() : parseBusinessDate(input.fechaEmision);
    await this.deps.periodGuard.assertPeriodOpen(fechaEmision);

    const [serie, invoice, agg] = await Promise.all([
      this.resolveCreditNoteSeries(input.serieNumeracionId, fechaEmision),
      this.loadInvoice(cn.facturaOriginalId),
      this.deps.creditNotes.aggregateEmittedByInvoice(cn.facturaOriginalId),
    ]);

    if (invoice.datosFiscalesEmision === null || parseFiscalSnapshot(invoice.datosFiscalesEmision) === null) {
      throw new UnprocessableEntityError(BILLING_MESSAGES.CREDIT_NOTE_SNAPSHOT_MISSING);
    }

    const impact = calculateCreditNoteBalanceImpact({
      estadoFacturaOriginal: invoice.estado,
      importeTotalOriginalCents: invoice.importeTotalCents,
      saldoPendienteActualCents: invoice.saldoPendienteCents,
      totalYaRectificadoCents: agg.totalRectificadoCents,
      importeRectificacionCents: cn.importeRectificacionCents,
    });

    // Patrón State: validar la transición a RECTIFICADA cuando se alcanza el 100 % de rectificación (RB-15, RB-22).
    if (impact.transicionaARectificada) {
      toFacturaEntity(invoice).marcarRectificada({ rectificativaId: cn.id });
    }

    const now = nowUtcIso(this.clock);
    const applied = await this.deps.creditNotes.approveAndEmitAtomically({
      creditNoteId: cn.id,
      expectedVersion: input.version,
      invoiceId: invoice.id,
      expectedInvoiceVersion: invoice.version,
      serieId: serie.id,
      fechaEmision,
      datosFiscalesEmision: invoice.datosFiscalesEmision,
      saldoFacturaAntesCents: impact.saldoFacturaAntesCents,
      saldoFacturaDespuesCents: impact.saldoFacturaDespuesCents,
      saldoFavorClienteCents: impact.saldoFavorClienteCents,
      transicionaARectificada: impact.transicionaARectificada,
      resueltoPorUsuarioId: actor.id,
      comentariosResolucion: input.comentarios ?? null,
      now,
      idempotency:
        idempotencyKey === null || requestHash === null ? null : this.reservation(idempotencyKey, operacion, actor.id, requestHash, 200, cn.id),
    });

    if (!applied) {
      if (idempotencyKey !== null && requestHash !== null) {
        const existing = await this.findIdempotent(idempotencyKey, operacion, actor.id, requestHash);
        if (existing !== null) return this.replay(existing, rebuild);
      }
      throw new ConflictError(BILLING_MESSAGES.CREDIT_NOTE_CONCURRENT, { details: { conflictType: 'CONCURRENT_CREDIT_NOTE_EMISSION' } });
    }

    // Generar y sellar PDF inmutable de la rectificativa en R2 (Q-06, NFR-37).
    const sealed = await this.sealCreditNoteLegalPdf(actor, await this.loadCreditNote(cn.id), { anio: serie.anio, prefijo: serie.prefijo });
    const pdfDoc = sealed.doc;

    const body = await rebuild(cn.id);
    if (idempotencyKey !== null) {
      await this.deps.idempotency.finalize(idempotencyKey, operacion, actor.id, 200, JSON.stringify(body));
    }

    await this.publish(actor, AUDIT_ACTIONS.CREDIT_NOTE_EMITTED, AUDIT_ENTITIES.FACTURA_RECTIFICATIVA, cn.id, ctx, {
      before: { estado: cn.estado, version: cn.version },
      after: {
        numeroRectificativa: body.creditNote.numeroRectificativa,
        facturaOriginalId: invoice.id,
        facturaOriginalNumero: invoice.numeroFactura,
        tipoRectificacion: cn.tipoRectificacion,
        importeRectificacionCents: cn.importeRectificacionCents,
        saldoFacturaAntesCents: impact.saldoFacturaAntesCents,
        saldoFacturaDespuesCents: impact.saldoFacturaDespuesCents,
        saldoFavorClienteCents: impact.saldoFavorClienteCents,
        transicionaARectificada: impact.transicionaARectificada,
      },
      motivo: input.comentarios ?? cn.motivo,
    });

    await this.publish(actor, AUDIT_ACTIONS.CREDIT_NOTE_PDF_GENERATED, AUDIT_ENTITIES.FACTURA_RECTIFICATIVA, cn.id, ctx, {
      after: {
        documentId: pdfDoc.id,
        numeroRectificativa: body.creditNote.numeroRectificativa,
        sha256: pdfDoc.sha256,
        tamanoBytes: pdfDoc.tamanoBytes,
      },
    });

    if (impact.transicionaARectificada) {
      await this.publish(actor, AUDIT_ACTIONS.INVOICE_MARKED_RECTIFIED, AUDIT_ENTITIES.FACTURA, invoice.id, ctx, {
        before: invoiceSnapshot(invoice),
        after: {
          estado: 'RECTIFICADA',
          saldoPendienteCents: 0,
          rectificativaId: cn.id,
          numeroRectificativa: body.creditNote.numeroRectificativa,
        },
        motivo: `Rectificada al 100 % por ${body.creditNote.numeroRectificativa ?? cn.id}`,
      });
    }

    return { statusCode: 200, body, replayed: false };
  }

  async rejectCreditNote(
    actor: AuthenticatedActor,
    id: string,
    input: RejectCreditNoteRequest,
    ctx: RequestContext,
  ): Promise<CreditNoteDetail> {
    const cn = await this.loadCreditNote(id);
    if (cn.estado !== 'PENDIENTE_APROBACION') {
      throw new UnprocessableEntityError(BILLING_MESSAGES.CREDIT_NOTE_NOT_PENDING, {
        details: { rule: 'CREDIT_NOTE_STATE', estado: cn.estado },
      });
    }
    if (cn.version !== input.version) {
      throw versionConflict(cn.version);
    }
    const now = nowUtcIso(this.clock);
    const updated = await this.deps.creditNotes.reject(id, input.version, actor.id, input.comentarios, now);
    if (updated === null) {
      const current = await this.deps.creditNotes.findView(id);
      if (current === null) throw new NotFoundError(BILLING_MESSAGES.CREDIT_NOTE_NOT_FOUND);
      throw versionConflict(current.version);
    }

    await this.publish(actor, AUDIT_ACTIONS.CREDIT_NOTE_REJECTED, AUDIT_ENTITIES.FACTURA_RECTIFICATIVA, id, ctx, {
      before: { estado: cn.estado, version: cn.version },
      after: { estado: updated.estado, version: updated.version, facturaOriginalId: cn.facturaOriginalId },
      motivo: input.comentarios,
    });

    return this.getCreditNote(actor, id);
  }
}

