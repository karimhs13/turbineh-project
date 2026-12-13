import type { EstadoPresupuesto } from '../../domain/billing/presupuesto-rules';
import type { EstadoCliente } from '../../domain/clients/client-state';
import type { EstadoEntrega, EstadoFactura, TipoFactura } from '../../domain/billing/factura-state';
import type { BusinessDate } from '../../shared/datetime';
import type { TipoDocumentoSerie } from '../../shared/schemas/billing-catalog';
import type { AccessScopeFilter, UserRef } from '../clients/ports';

/**
 * Puertos del Módulo 4 (Parte A): configuración del emisor, catálogo, categorías, centros de coste,
 * tasas de cambio, series, presupuestos, facturas e idempotencia. Implementaciones D1/Drizzle en
 * `src/infrastructure/db/repositories/`. Importes en céntimos enteros, porcentajes en bps, tasas en micros.
 */

/* ------------------------------------------------------------------------------------------------
 * Configuración del emisor (solo lectura en SLICE-05)
 * ---------------------------------------------------------------------------------------------- */

export interface BillingConfigRecord {
  id: string;
  nombreEmpresa: string;
  identificacionFiscal: string;
  direccionFiscal: string;
  codigoPostal: string | null;
  ciudad: string;
  pais: string;
  divisaBase: string;
  emailContacto: string;
  telefonoContacto: string | null;
  plazoPagoDefectoDias: number;
  umbralAprobacionImporteCents: number;
  umbralAprobacionDescuentoBps: number;
  umbralAutoaprobacionCents: number;
  version: number;
  updatedAt: string;
}

export interface IBillingConfigRepository {
  /** Configuración vigente (`id = 'default'`); `null` si no se ha cargado el seed. */
  getConfig(): Promise<BillingConfigRecord | null>;
}

/* ------------------------------------------------------------------------------------------------
 * Conceptos de catálogo
 * ---------------------------------------------------------------------------------------------- */

export interface ConceptRecord {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string;
  precioBaseCents: number;
  divisa: string;
  impuestoDefectoBps: number;
  categoriaFacturaId: string | null;
  activo: boolean;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConceptView extends ConceptRecord {
  categoriaNombre: string | null;
}

export interface ConceptListFilter {
  page: number;
  pageSize: number;
  search?: string | undefined;
  activo?: boolean | undefined;
  categoriaId?: string | undefined;
}

export type ConceptChanges = Partial<
  Pick<ConceptRecord, 'codigo' | 'nombre' | 'descripcion' | 'precioBaseCents' | 'divisa' | 'impuestoDefectoBps' | 'categoriaFacturaId'>
>;

export interface ICatalogRepository {
  list(filter: ConceptListFilter): Promise<{ items: ConceptView[]; total: number }>;
  findById(id: string): Promise<ConceptView | null>;
  findByIds(ids: readonly string[]): Promise<ConceptRecord[]>;
  insert(record: ConceptRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_CODE' }>;
  /** `UPDATE … WHERE version = ?` → `null` si no coincide. Nunca toca líneas ya guardadas (NFR-33). */
  update(id: string, expectedVersion: number, changes: ConceptChanges, now: string): Promise<ConceptRecord | null | 'DUPLICATE_CODE'>;
  setActive(id: string, expectedVersion: number, activo: boolean, now: string): Promise<ConceptRecord | null>;
}

/* ------------------------------------------------------------------------------------------------
 * Categorías personalizadas
 * ---------------------------------------------------------------------------------------------- */

export interface CategoryRecord {
  id: string;
  nombre: string;
  nombreNormalizado: string;
  descripcion: string | null;
  activa: boolean;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type CategoryChanges = Partial<Pick<CategoryRecord, 'nombre' | 'nombreNormalizado' | 'descripcion'>>;

export interface IBillingCategoryRepository {
  list(filter: { activa?: boolean | undefined }): Promise<CategoryRecord[]>;
  findById(id: string): Promise<CategoryRecord | null>;
  insert(record: CategoryRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_NAME' }>;
  /** Renombrar nunca altera `facturas.categoria_nombre_snapshot` (NFR-17). */
  update(id: string, expectedVersion: number, changes: CategoryChanges, now: string): Promise<CategoryRecord | null | 'DUPLICATE_NAME'>;
  setActive(id: string, expectedVersion: number, activa: boolean, now: string): Promise<CategoryRecord | null>;
}

/* ------------------------------------------------------------------------------------------------
 * Centros de coste
 * ---------------------------------------------------------------------------------------------- */

export interface CostCenterRecord {
  id: string;
  clienteId: string;
  codigo: string;
  nombre: string;
  nombreNormalizado: string;
  descripcion: string | null;
  activo: boolean;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type CostCenterChanges = Partial<Pick<CostCenterRecord, 'codigo' | 'nombre' | 'nombreNormalizado' | 'descripcion'>>;
export type CostCenterDuplicate = 'DUPLICATE_CODE' | 'DUPLICATE_NAME';

export interface ICostCenterRepository {
  listForClient(clienteId: string): Promise<CostCenterRecord[]>;
  findById(id: string): Promise<CostCenterRecord | null>;
  insert(record: CostCenterRecord): Promise<{ ok: true } | { ok: false; reason: CostCenterDuplicate }>;
  update(id: string, expectedVersion: number, changes: CostCenterChanges, now: string): Promise<CostCenterRecord | null | CostCenterDuplicate>;
  setActive(id: string, expectedVersion: number, activo: boolean, now: string): Promise<CostCenterRecord | null>;
}

/* ------------------------------------------------------------------------------------------------
 * Tasas de cambio históricas
 * ---------------------------------------------------------------------------------------------- */

export interface ExchangeRateRecord {
  id: string;
  divisaOrigen: string;
  divisaDestino: string;
  tasaMicros: number;
  fechaRegistro: BusinessDate;
  fuente: string | null;
  registradoPorUsuarioId: string;
  createdAt: string;
}

export interface ExchangeRateView extends ExchangeRateRecord {
  registradoPor: UserRef;
}

export interface IExchangeRateRepository {
  list(filter: { page: number; pageSize: number; divisaOrigen?: string | undefined; divisaDestino?: string | undefined }): Promise<{
    items: ExchangeRateView[];
    total: number;
  }>;
  findById(id: string): Promise<ExchangeRateView | null>;
  /** Tasa más reciente del par con `fecha_registro <= onOrBefore` (desempate por `created_at`). */
  findLatest(divisaOrigen: string, divisaDestino: string, onOrBefore: BusinessDate): Promise<ExchangeRateRecord | null>;
  /** Solo inserción: el histórico nunca se edita (NFR-21). */
  insert(record: ExchangeRateRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_PAIR_DATE' }>;
}

/* ------------------------------------------------------------------------------------------------
 * Series de numeración
 * ---------------------------------------------------------------------------------------------- */

export interface SeriesRecord {
  id: string;
  anio: number;
  tipoDocumento: TipoDocumentoSerie;
  prefijo: string;
  ultimoNumero: number;
  activa: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ISeriesRepository {
  list(filter: { anio?: number | undefined; tipoDocumento?: TipoDocumentoSerie | undefined; activa?: boolean | undefined }): Promise<SeriesRecord[]>;
  findById(id: string): Promise<SeriesRecord | null>;
  /** Serie activa del tipo y año (la de menor fecha de alta si hubiera varias históricas). */
  findActive(tipoDocumento: TipoDocumentoSerie, anio: number): Promise<SeriesRecord | null>;
  insert(record: SeriesRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_SERIES' }>;
  /** Cambia solo `activa`; nunca toca `ultimo_numero`. `null` si no existe. */
  setActive(id: string, activa: boolean, now: string): Promise<SeriesRecord | null>;
}

/* ------------------------------------------------------------------------------------------------
 * Líneas de documento (compartidas por presupuestos y facturas, XOR)
 * ---------------------------------------------------------------------------------------------- */

export interface LineRecord {
  id: string;
  facturaId: string | null;
  presupuestoId: string | null;
  conceptoCatalogoId: string | null;
  orden: number;
  descripcion: string;
  cantidadX100: number;
  precioUnitarioCents: number;
  descuentoBps: number;
  impuestoBps: number;
  importeBrutoCents: number;
  importeDescuentoCents: number;
  baseImponibleCents: number;
  importeImpuestoCents: number;
  totalLineaCents: number;
  createdAt: string;
}

export interface DocumentTotalsRecord {
  subtotalBrutoCents: number;
  totalDescuentoCents: number;
  baseImponibleCents: number;
  totalImpuestosCents: number;
  importeTotalCents: number;
}

/* ------------------------------------------------------------------------------------------------
 * Presupuestos
 * ---------------------------------------------------------------------------------------------- */

export interface QuoteRecord extends DocumentTotalsRecord {
  id: string;
  serieNumeracionId: string;
  numeroPresupuesto: string;
  clienteId: string;
  categoriaFacturaId: string | null;
  centroCosteId: string | null;
  fechaCreacion: BusinessDate;
  fechaValidez: BusinessDate;
  estado: EstadoPresupuesto;
  divisa: string;
  notas: string | null;
  evidenciaAceptacion: string | null;
  motivoRechazo: string | null;
  fechaEnvio: string | null;
  fechaResolucion: string | null;
  resueltoPorUsuarioId: string | null;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuoteView extends QuoteRecord {
  clienteNombre: string;
  assignedUserId: string | null;
  categoriaNombre: string | null;
  centroCosteNombre: string | null;
  facturaConvertidaId: string | null;
  facturaConvertidaNumero: string | null;
  facturaConvertidaEstado: EstadoFactura | null;
}

export interface QuoteListFilter {
  page: number;
  pageSize: number;
  search?: string | undefined;
  clienteId?: string | undefined;
  estado?: EstadoPresupuesto | undefined;
  divisa?: string | undefined;
  fechaDesde?: BusinessDate | undefined;
  fechaHasta?: BusinessDate | undefined;
}

export type QuoteHeaderChanges = Partial<
  Pick<QuoteRecord, 'fechaValidez' | 'divisa' | 'categoriaFacturaId' | 'centroCosteId' | 'notas' | keyof DocumentTotalsRecord>
>;

export type QuoteTransitionChanges = Partial<
  Pick<QuoteRecord, 'estado' | 'fechaEnvio' | 'fechaResolucion' | 'resueltoPorUsuarioId' | 'evidenciaAceptacion' | 'motivoRechazo'>
>;

/** Alta atómica: incremento de la serie PRESUPUESTO + presupuesto numerado + líneas (`db.batch`). */
export interface CreateQuoteCommand {
  quote: Omit<QuoteRecord, 'numeroPresupuesto'>;
  lines: readonly LineRecord[];
}

/** Clave de idempotencia reservada en el mismo lote atómico que la operación protegida (NFR-24). */
export interface IdempotencyReservation {
  clave: string;
  operacion: string;
  usuarioId: string;
  requestHash: string;
  statusCode: number;
  entidadId: string;
  createdAt: string;
  expiresAt: string;
}

export interface ConvertQuoteCommand {
  quoteId: string;
  invoice: InvoiceRecord;
  lines: readonly LineRecord[];
  idempotency: IdempotencyReservation | null;
}

export interface IQuoteRepository {
  list(filter: QuoteListFilter, scope: AccessScopeFilter): Promise<{ items: QuoteView[]; total: number }>;
  findView(id: string): Promise<QuoteView | null>;
  findLines(quoteId: string): Promise<LineRecord[]>;
  insertWithNumber(command: CreateQuoteCommand): Promise<{ ok: true } | { ok: false; reason: 'SERIES_UNAVAILABLE' }>;
  /** Edición en BORRADOR con versión optimista (cabecera + reemplazo atómico de líneas). `null` si no aplica. */
  updateDraft(id: string, expectedVersion: number, changes: QuoteHeaderChanges, lines: readonly LineRecord[] | null, now: string): Promise<QuoteRecord | null>;
  transition(id: string, expectedVersion: number, fromEstado: EstadoPresupuesto, changes: QuoteTransitionChanges, now: string): Promise<QuoteRecord | null>;
  /** Conversión 1:1 atómica (factura BORRADOR + líneas + idempotencia). `ALREADY_CONVERTED` por índice único. */
  convertToInvoice(command: ConvertQuoteCommand): Promise<{ ok: true } | { ok: false; reason: 'ALREADY_CONVERTED' }>;
}

/* ------------------------------------------------------------------------------------------------
 * Facturas
 * ---------------------------------------------------------------------------------------------- */

export interface InvoiceRecord extends DocumentTotalsRecord {
  id: string;
  clienteId: string;
  suscripcionId: string | null;
  presupuestoOrigenId: string | null;
  serieNumeracionId: string | null;
  numeroFactura: string | null;
  tipo: TipoFactura;
  estado: EstadoFactura;
  estadoEntrega: EstadoEntrega;
  /** Fecha prevista mientras no se emite; fecha real de emisión una vez emitida. */
  fechaEmision: BusinessDate | null;
  fechaVencimiento: BusinessDate;
  fechaVencimientoPersonalizada: boolean;
  periodoFacturado: BusinessDate | null;
  categoriaFacturaId: string | null;
  categoriaNombreSnapshot: string | null;
  centroCosteId: string | null;
  centroCosteNombreSnapshot: string | null;
  datosFiscalesEmision: string | null;
  divisa: string;
  saldoPendienteCents: number;
  tasaCambioHistoricaId: string | null;
  tasaCambioMicrosSnapshot: number | null;
  monedaBaseSnapshot: string | null;
  importeTotalMonedaBaseCents: number | null;
  rutaPdf: string | null;
  notas: string | null;
  motivoEstado: string | null;
  requiereAprobacion: boolean;
  motivosAprobacion: string[];
  aprobacionSolicitadaPorUsuarioId: string | null;
  aprobacionSolicitadaEn: string | null;
  aprobacionMotivoSolicitud: string | null;
  aprobadoPorUsuarioId: string | null;
  aprobacionResueltaEn: string | null;
  aprobacionComentarios: string | null;
  emitidaEn: string | null;
  emitidaPorUsuarioId: string | null;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceView extends InvoiceRecord {
  clienteNombre: string;
  clienteSector: string;
  clienteEstado: EstadoCliente;
  assignedUserId: string | null;
  presupuestoNumero: string | null;
  categoriaNombreActual: string | null;
  centroCosteNombreActual: string | null;
}

export interface InvoiceListFilter {
  page: number;
  pageSize: number;
  search?: string | undefined;
  clienteId?: string | undefined;
  estado?: EstadoFactura | undefined;
  estadoEntrega?: EstadoEntrega | undefined;
  tipo?: TipoFactura | undefined;
  sector?: string | undefined;
  categoriaId?: string | undefined;
  divisa?: string | undefined;
  fechaEmisionDesde?: BusinessDate | undefined;
  fechaEmisionHasta?: BusinessDate | undefined;
  soloPendientesAprobacion?: boolean | undefined;
}

export type InvoiceDraftChanges = Partial<
  Pick<
    InvoiceRecord,
    | 'divisa'
    | 'fechaEmision'
    | 'fechaVencimiento'
    | 'fechaVencimientoPersonalizada'
    | 'periodoFacturado'
    | 'categoriaFacturaId'
    | 'categoriaNombreSnapshot'
    | 'centroCosteId'
    | 'centroCosteNombreSnapshot'
    | 'tasaCambioHistoricaId'
    | 'tasaCambioMicrosSnapshot'
    | 'monedaBaseSnapshot'
    | 'importeTotalMonedaBaseCents'
    | 'notas'
    | 'requiereAprobacion'
    | 'motivosAprobacion'
    | keyof DocumentTotalsRecord
  >
>;

export type InvoiceTransitionChanges = Partial<
  Pick<
    InvoiceRecord,
    | 'estado'
    | 'motivoEstado'
    | 'aprobacionSolicitadaPorUsuarioId'
    | 'aprobacionSolicitadaEn'
    | 'aprobacionMotivoSolicitud'
    | 'aprobadoPorUsuarioId'
    | 'aprobacionResueltaEn'
    | 'aprobacionComentarios'
    | 'saldoPendienteCents'
  >
>;

/** Emisión atómica sin saltos ni duplicados (FR-51, NFR-34, RB-12, RB-14, NFR-24). */
export interface EmitInvoiceCommand {
  invoiceId: string;
  expectedVersion: number;
  serieId: string;
  fechaEmision: BusinessDate;
  datosFiscalesEmision: string;
  categoriaNombreSnapshot: string | null;
  centroCosteNombreSnapshot: string | null;
  tasaCambioHistoricaId: string | null;
  tasaCambioMicrosSnapshot: number;
  monedaBaseSnapshot: string;
  importeTotalMonedaBaseCents: number;
  emitidaPorUsuarioId: string | null;
  now: string;
  idempotency: IdempotencyReservation | null;
}

export interface IInvoiceRepository {
  list(filter: InvoiceListFilter, scope: AccessScopeFilter): Promise<{ items: InvoiceView[]; total: number }>;
  findView(id: string): Promise<InvoiceView | null>;
  findLines(invoiceId: string): Promise<LineRecord[]>;
  insert(record: InvoiceRecord, lines: readonly LineRecord[]): Promise<void>;
  /** Edición en BORRADOR con versión optimista (cabecera + reemplazo atómico de líneas). `null` si no aplica. */
  updateDraft(id: string, expectedVersion: number, changes: InvoiceDraftChanges, lines: readonly LineRecord[] | null, now: string): Promise<InvoiceRecord | null>;
  /** Transición con guarda `version` + estado de origen. `null` si otro usuario se adelantó. */
  transition(id: string, expectedVersion: number, fromEstado: EstadoFactura, changes: InvoiceTransitionChanges, now: string): Promise<InvoiceRecord | null>;
  /** Borrado físico exclusivo de BORRADOR sin número (RB-14). `true` si se eliminó. */
  deleteDraft(id: string): Promise<boolean>;
  /**
   * Factura `RECURRENTE` no anulada de una suscripción para un periodo (SLICE-08, NFR-05, NFR-47).
   * Permite distinguir un borrador huérfano (caída entre inserción y emisión) de una factura realmente emitida.
   */
  findRecurringBySubscriptionPeriod(
    suscripcionId: string,
    periodoFacturado: BusinessDate,
  ): Promise<{ id: string; estado: EstadoFactura; numeroFactura: string | null } | null>;
  /** `true` si la emisión se aplicó; `false` si la versión/estado no coincidía (sin incremento de serie). */
  emitAtomically(command: EmitInvoiceCommand): Promise<boolean>;
  /** Sella `ruta_pdf` una única vez si todavía era `NULL` (Q-06, NFR-37). */
  setRutaPdfOnce(invoiceId: string, rutaPdf: string, now: string): Promise<boolean>;
  findUserRefs(ids: readonly string[]): Promise<Map<string, UserRef>>;
}

/* ------------------------------------------------------------------------------------------------
 * Idempotencia (NFR-24, Invariante #8)
 * ---------------------------------------------------------------------------------------------- */

export interface IdempotencyRecord {
  clave: string;
  operacion: string;
  usuarioId: string;
  requestHash: string;
  statusCode: number;
  responseBody: string;
  entidadId: string | null;
  createdAt: string;
  expiresAt: string;
}

/** Marcador del cuerpo reservado en el lote atómico antes de serializar la respuesta definitiva. */
export const IDEMPOTENCY_PENDING_BODY = '{"pendiente":true}';

export interface IIdempotencyRepository {
  find(clave: string, operacion: string, usuarioId: string): Promise<IdempotencyRecord | null>;
  /** Registra directamente una clave de idempotencia finalizada (operaciones no basadas en batch de serie). */
  save?(record: IdempotencyRecord): Promise<void>;
  /** Fija la respuesta definitiva de una clave reservada (solo si seguía pendiente). */
  finalize(clave: string, operacion: string, usuarioId: string, statusCode: number, responseBody: string): Promise<void>;
  /** Elimina una clave caducada para poder reutilizarla. */
  deleteExpired(clave: string, operacion: string, usuarioId: string, now: string): Promise<void>;
}

/* ------------------------------------------------------------------------------------------------
 * Resolución de alcance para AuthorizationServiceProxy
 * ---------------------------------------------------------------------------------------------- */

export interface InvoiceApprovalFactsRecord {
  invoiceId: string;
  clienteId: string;
  solicitadoPorUsuarioId: string | null;
  importeTotalCents: number;
  importeTotalMonedaBaseCents: number | null;
  subtotalBrutoCents: number;
  totalDescuentoCents: number;
  maxDescuentoLineaBps: number;
}

export interface CreditNoteApprovalFactsRecord {
  creditNoteId: string;
  clienteId: string;
  solicitadoPorUsuarioId: string;
  importeRectificacionCents: number;
  importeMonedaBaseCents: number | null;
}

export interface IBillingScopeResolver {
  /** Cliente propietario de la factura; `null` si no existe. */
  findInvoiceClientId(invoiceId: string): Promise<string | null>;
  /** Cliente propietario del presupuesto; `null` si no existe. */
  findQuoteClientId(quoteId: string): Promise<string | null>;
  /** Cliente propietario de la factura rectificativa; `null` si no existe. */
  findCreditNoteClientId(creditNoteId: string): Promise<string | null>;
  /** Datos para RB-07 en facturas; `null` si la factura no existe. */
  findInvoiceApprovalFacts(invoiceId: string): Promise<InvoiceApprovalFactsRecord | null>;
  /** Datos para RB-07 en rectificativas; `null` si la rectificativa no existe. */
  findCreditNoteApprovalFacts(creditNoteId: string): Promise<CreditNoteApprovalFactsRecord | null>;
}

/* ------------------------------------------------------------------------------------------------
 * Facturas Rectificativas / Notas de Crédito (SLICE-06, FR-87, RB-07, RB-14, RB-15, RB-22)
 * ---------------------------------------------------------------------------------------------- */

export interface CreditNoteLineRecord {
  id: string;
  rectificativaId: string;
  orden: number;
  descripcion: string;
  cantidadX100: number;
  precioUnitarioCents: number;
  descuentoBps: number;
  impuestoBps: number;
  importeBrutoCents: number;
  importeDescuentoCents: number;
  baseImponibleCents: number;
  importeImpuestoCents: number;
  totalLineaCents: number;
  createdAt: string;
}

export interface CreditNoteRecord {
  id: string;
  facturaOriginalId: string;
  clienteId: string;
  serieNumeracionId: string | null;
  numeroRectificativa: string | null;
  tipoRectificacion: 'TOTAL' | 'PARCIAL';
  estado: 'PENDIENTE_APROBACION' | 'EMITIDA' | 'RECHAZADA';
  fechaEmision: BusinessDate | null;
  motivo: string;
  datosFiscalesEmision: string | null;
  divisa: string;
  subtotalBrutoCents: number;
  totalDescuentoCents: number;
  baseImponibleCents: number;
  totalImpuestosCents: number;
  importeRectificacionCents: number;
  tasaCambioMicrosSnapshot: number | null;
  monedaBaseSnapshot: string | null;
  importeMonedaBaseCents: number | null;
  saldoFacturaAntesCents: number | null;
  saldoFacturaDespuesCents: number | null;
  saldoFavorClienteCents: number;
  rutaPdf: string | null;
  solicitadoPorUsuarioId: string;
  solicitadoEn: string;
  resueltoPorUsuarioId: string | null;
  resueltoEn: string | null;
  comentariosResolucion: string | null;
  emitidaEn: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreditNoteView extends CreditNoteRecord {
  facturaOriginalNumero: string | null;
  facturaOriginalFechaEmision: BusinessDate | null;
  clienteNombre: string;
  clienteEstado: EstadoCliente;
  pdfDocumentId: string | null;
}

export interface CreditNotesListFilter {
  estado?: 'PENDIENTE_APROBACION' | 'EMITIDA' | 'RECHAZADA' | undefined;
  clienteId?: string | undefined;
  facturaOriginalId?: string | undefined;
  q?: string | undefined;
  limit: number;
  offset: number;
}

export interface InvoiceCreditNoteAggregation {
  totalRectificadoCents: number;
  saldoFavorClienteCents: number;
}

export interface ApproveAndEmitCreditNoteCommand {
  creditNoteId: string;
  expectedVersion: number;
  invoiceId: string;
  expectedInvoiceVersion: number;
  serieId: string;
  fechaEmision: BusinessDate;
  datosFiscalesEmision: string;
  saldoFacturaAntesCents: number;
  saldoFacturaDespuesCents: number;
  saldoFavorClienteCents: number;
  transicionaARectificada: boolean;
  resueltoPorUsuarioId: string;
  comentariosResolucion: string | null;
  now: string;
  idempotency: IdempotencyReservation | null;
}

export interface ICreditNoteRepository {
  list(filter: CreditNotesListFilter, scope: AccessScopeFilter): Promise<{ items: CreditNoteView[]; total: number }>;
  listByInvoice(invoiceId: string): Promise<CreditNoteView[]>;
  findView(id: string): Promise<CreditNoteView | null>;
  findLines(creditNoteId: string): Promise<CreditNoteLineRecord[]>;
  findLinesByCreditNoteIds(ids: readonly string[]): Promise<Map<string, CreditNoteLineRecord[]>>;
  aggregateEmittedByInvoice(invoiceId: string): Promise<InvoiceCreditNoteAggregation>;
  insert(record: CreditNoteRecord, lines: readonly CreditNoteLineRecord[]): Promise<void>;
  approveAndEmitAtomically(command: ApproveAndEmitCreditNoteCommand): Promise<boolean>;
  reject(id: string, expectedVersion: number, resueltoPorUsuarioId: string, comentarios: string, now: string): Promise<CreditNoteRecord | null>;
  setRutaPdfOnce(creditNoteId: string, rutaPdf: string, now: string): Promise<boolean>;
}

/* ------------------------------------------------------------------------------------------------
 * Periodo contable (RB-08): puerto preparado para SLICE-12
 * ---------------------------------------------------------------------------------------------- */

export interface IAccountingPeriodGuard {
  isPeriodOpen(fechaContable: BusinessDate): Promise<boolean>;
  /** Lanza `422` si el periodo de la fecha contable está cerrado. */
  assertPeriodOpen(fechaContable: BusinessDate): Promise<void>;
}
