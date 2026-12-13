import type { AccessScopeFilter } from '../clients/ports';
import type { AuthenticatedActor, RequestContext } from '../security/types';
import type {
  ActiveCollectionSample,
  ActiveSubscriptionMrrSample,
  ApprovedBadDebtSample,
  EmittedCreditNoteSample,
  IssuedInvoiceSample,
  PendingInvoiceSample,
  SubscriptionBillingPeriodicity,
} from '../../domain/reporting/kpi-calculator';
import type { BusinessDate, UtcIsoString } from '../../shared/datetime';
import type {
  AlcanceReporting,
  EstadoInformeTemporal,
  FormatoInforme,
  PeriodicidadObjetivo,
  SearchCategory,
  TipoCambioObjetivo,
  TipoInforme,
  TipoObjetivo,
} from '../../shared/reporting';
import type {
  CleanupTempReportsResponse,
  DrilldownItemDto,
  GlobalSearchCategoryGroup,
  ListObjectivesQuery,
  ListTempReportsQuery,
  ReportFilters,
  UserRef,
} from '../../shared/schemas/reporting';

/**
 * Puertos hexagonales del Módulo 6 (Reporting — SLICE-11).
 * Desacoplan la capa de aplicación (`ReportingFacade`, `ReportGenerationTemplate`, `TempReportCleanupService`)
 * de D1 (`ReportingRepository`) y Cloudflare R2 (`R2TempReportStorage`).
 */

export interface ReportingScope {
  readonly actor: AuthenticatedActor;
  readonly alcance: AlcanceReporting;
  readonly accessScope: AccessScopeFilter;
  readonly effectiveDate: BusinessDate;
}

export interface DashboardDataFilter {
  readonly desde: BusinessDate;
  readonly hasta: BusinessDate;
  readonly fechaReferencia: BusinessDate;
  readonly monedaBase: string;
  readonly clienteId?: string | undefined;
  readonly divisa?: string | undefined;
}

export interface DashboardRawData {
  readonly issuedInvoicesInPeriod: readonly IssuedInvoiceSample[];
  readonly openPendingInvoicesAll: readonly PendingInvoiceSample[];
  readonly creditNotesInPeriod: readonly EmittedCreditNoteSample[];
  readonly collectionsInPeriod: readonly ActiveCollectionSample[];
  readonly badDebtInPeriod: readonly ApprovedBadDebtSample[];
  readonly subscriptions: readonly ActiveSubscriptionMrrSample[];
}

export interface DrilldownInvoiceDetail extends IssuedInvoiceSample {
  readonly numeroFactura: string | null;
  readonly clienteId: string;
  readonly clienteNombre: string;
}

export interface DrilldownPendingDetail extends PendingInvoiceSample {
  readonly numeroFactura: string | null;
  readonly fechaEmision: BusinessDate | null;
  readonly clienteId: string;
  readonly clienteNombre: string;
}

export interface DrilldownCreditNoteDetail extends EmittedCreditNoteSample {
  readonly numeroRectificativa: string | null;
  readonly facturaOriginalId: string;
  readonly clienteId: string;
  readonly clienteNombre: string;
}

export interface DrilldownCollectionDetail extends ActiveCollectionSample {
  readonly eventoCobroId: string;
  readonly referenciaTransaccion: string;
  readonly facturaId: string;
  readonly numeroFactura: string | null;
  readonly clienteId: string;
  readonly clienteNombre: string;
}

export interface DrilldownBadDebtDetail extends ApprovedBadDebtSample {
  readonly facturaId: string;
  readonly numeroFactura: string | null;
  readonly clienteId: string;
  readonly clienteNombre: string;
  readonly divisa: string;
  readonly importeIncobrableCents: number;
}

export interface DrilldownSubscriptionDetail extends ActiveSubscriptionMrrSample {
  readonly clienteId: string;
  readonly clienteNombre: string;
  readonly planNombre: string;
}

export interface ObjectiveRecord {
  readonly id: string;
  readonly nombre: string;
  readonly tipo: TipoObjetivo;
  readonly periodicidad: PeriodicidadObjetivo;
  readonly periodo: string;
  readonly importeObjetivoCents: number;
  readonly divisaBase: string;
  readonly fechaInicio: BusinessDate;
  readonly fechaFin: BusinessDate;
  readonly notas: string | null;
  readonly activo: boolean;
  readonly creadoPorUsuarioId: string;
  readonly actualizadoPorUsuarioId: string;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ObjectiveHistoryRecord {
  readonly id: string;
  readonly objetivoId: string;
  readonly tipoCambio: TipoCambioObjetivo;
  readonly nombreAnterior: string | null;
  readonly nombreNuevo: string;
  readonly importeAnteriorCents: number | null;
  readonly importeNuevoCents: number;
  readonly fechaInicioAnterior: BusinessDate | null;
  readonly fechaInicioNueva: BusinessDate;
  readonly fechaFinAnterior: BusinessDate | null;
  readonly fechaFinNueva: BusinessDate;
  readonly activoAnterior: boolean | null;
  readonly activoNuevo: boolean;
  readonly motivo: string;
  readonly cambiadoPorUsuarioId: string;
  readonly fechaCambio: string;
}

export interface SavedReportViewRecord {
  readonly id: string;
  readonly usuarioId: string;
  readonly nombre: string;
  readonly nombreNormalizado: string;
  readonly descripcion: string | null;
  readonly tipoInforme: TipoInforme;
  readonly filtrosJson: string;
  readonly formatoExportacion: FormatoInforme;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TempReportRecord {
  readonly id: string;
  readonly tipoInforme: TipoInforme;
  readonly formato: FormatoInforme;
  readonly nombreArchivo: string;
  readonly mimeType: string;
  readonly tamanoBytes: number;
  readonly sha256: string;
  readonly r2Key: string;
  readonly filtrosJson: string;
  readonly alcancePermiso: AlcanceReporting;
  readonly numRegistros: number;
  readonly estado: EstadoInformeTemporal;
  readonly retencionHoras: number;
  readonly expiresAt: string;
  readonly deletedAt: string | null;
  readonly vistaGuardadaId: string | null;
  readonly solicitadoPorUsuarioId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/* Filas crudas para los 5 generadores del Template Method */

export interface FacturaReportRowRaw {
  readonly id: string;
  readonly numeroFactura: string | null;
  readonly fechaEmision: string | null;
  readonly fechaVencimiento: string;
  readonly clienteNombre: string;
  readonly tipo: string;
  readonly estado: string;
  readonly divisa: string;
  readonly importeTotalCents: number;
  readonly importeTotalMonedaBaseCents: number | null;
  readonly saldoPendienteCents: number;
  readonly tasaCambioMicrosSnapshot: number | null;
  readonly categoria: string;
}

export interface ClienteReportRowRaw {
  readonly id: string;
  readonly nombre: string;
  readonly razonSocial: string;
  readonly idFiscal: string;
  readonly pais: string;
  readonly sector: string;
  readonly estado: string;
  readonly divisa: string;
  readonly responsableNombre: string | null;
  readonly facturacionAcumuladaBaseCents: number;
}

export interface CobroReportRowRaw {
  readonly id: string;
  readonly eventoCobroId: string;
  readonly fechaCobro: string;
  readonly origenPago: string;
  readonly referenciaTransaccion: string;
  readonly numeroFactura: string | null;
  readonly clienteNombre: string | null;
  readonly estado: string;
  readonly divisa: string;
  readonly importeCobroCents: number;
  readonly importeImputadoBaseCents: number;
}

export interface SuscripcionReportRowRaw {
  readonly id: string;
  readonly clienteNombre: string;
  readonly planNombre: string;
  readonly periodicidadBase: SubscriptionBillingPeriodicity;
  readonly estado: string;
  readonly fechaInicio: BusinessDate;
  readonly fechaFin: BusinessDate | null;
  readonly tarifaAcordadaCents: number;
  readonly divisa: string;
  readonly tasaCambioMicrosVigente: number | null;
}

export interface IReportingRepository {
  getBaseCurrency(): Promise<string>;
  getIssuerHeaderInfo(): Promise<{ nombreEmpresa: string; identificacionFiscal: string; divisaBase: string }>;
  findUserRefs(ids: readonly string[]): Promise<Map<string, UserRef>>;

  // Dashboard y Drill-Down
  loadDashboardRawData(scope: ReportingScope, filter: DashboardDataFilter): Promise<DashboardRawData>;
  loadDrilldownInvoices(scope: ReportingScope, filter: DashboardDataFilter): Promise<readonly DrilldownInvoiceDetail[]>;
  loadDrilldownPendingAll(scope: ReportingScope, filter: DashboardDataFilter): Promise<readonly DrilldownPendingDetail[]>;
  loadDrilldownCreditNotes(scope: ReportingScope, filter: DashboardDataFilter): Promise<readonly DrilldownCreditNoteDetail[]>;
  loadDrilldownCollections(scope: ReportingScope, filter: DashboardDataFilter): Promise<readonly DrilldownCollectionDetail[]>;
  loadDrilldownBadDebt(scope: ReportingScope, filter: DashboardDataFilter): Promise<readonly DrilldownBadDebtDetail[]>;
  loadDrilldownSubscriptions(scope: ReportingScope, filter: DashboardDataFilter): Promise<readonly DrilldownSubscriptionDetail[]>;
  computeObjectiveActualCents(
    scope: ReportingScope,
    tipo: TipoObjetivo,
    fechaInicio: BusinessDate,
    fechaFin: BusinessDate,
    monedaBase: string,
    clienteId?: string,
    divisa?: string,
  ): Promise<number>;

  // Objetivos Financieros e Historial Inmutable (NFR-18)
  listObjectives(query: ListObjectivesQuery): Promise<readonly ObjectiveRecord[]>;
  listOverlappingActiveObjectives(desde: BusinessDate, hasta: BusinessDate): Promise<readonly ObjectiveRecord[]>;
  findObjectiveById(id: string): Promise<ObjectiveRecord | null>;
  createObjectiveWithHistory(objective: ObjectiveRecord, historyEntry: ObjectiveHistoryRecord): Promise<void>;
  updateObjectiveWithHistory(
    id: string,
    expectedVersion: number,
    patch: {
      nombre: string;
      importeObjetivoCents: number;
      notas: string | null;
      activo: boolean;
      actualizadoPorUsuarioId: string;
      updatedAt: UtcIsoString;
    },
    historyEntry: ObjectiveHistoryRecord,
  ): Promise<ObjectiveRecord | null>;
  listObjectiveHistory(objetivoId: string): Promise<readonly ObjectiveHistoryRecord[]>;

  // Vistas Guardadas (FR-69)
  listSavedViewsByUser(usuarioId: string): Promise<readonly SavedReportViewRecord[]>;
  findSavedViewById(id: string): Promise<SavedReportViewRecord | null>;
  createSavedView(record: SavedReportViewRecord): Promise<void>;
  updateSavedView(
    id: string,
    usuarioId: string,
    expectedVersion: number,
    patch: {
      nombre: string;
      nombreNormalizado: string;
      descripcion: string | null;
      tipoInforme: TipoInforme;
      filtrosJson: string;
      formatoExportacion: FormatoInforme;
      updatedAt: UtcIsoString;
    },
  ): Promise<SavedReportViewRecord | null>;
  deleteSavedView(id: string, usuarioId: string): Promise<boolean>;

  // Catálogo de Informes Temporales (FR-68, FR-77, NFR-25, NFR-26)
  insertTempReport(record: TempReportRecord): Promise<void>;
  findTempReportById(id: string): Promise<TempReportRecord | null>;
  listTempReports(params: {
    query: ListTempReportsQuery;
    restrictToUserId?: string | undefined;
  }): Promise<{ totalItems: number; items: readonly TempReportRecord[] }>;
  listExpiredAvailableTempReports(fechaCorteUtc: UtcIsoString): Promise<readonly TempReportRecord[]>;
  markTempReportDeleted(id: string, deletedAt: UtcIsoString): Promise<boolean>;

  // Consultas de datos para los 5 generadores de informes
  loadFacturasReportRows(scope: ReportingScope, filtros: ReportFilters): Promise<readonly FacturaReportRowRaw[]>;
  loadClientesReportRows(scope: ReportingScope, filtros: ReportFilters, monedaBase: string): Promise<readonly ClienteReportRowRaw[]>;
  loadCobrosReportRows(scope: ReportingScope, filtros: ReportFilters, monedaBase: string): Promise<readonly CobroReportRowRaw[]>;
  loadSuscripcionesReportRows(
    scope: ReportingScope,
    filtros: ReportFilters,
    fechaReferencia: BusinessDate,
    monedaBase: string,
  ): Promise<readonly SuscripcionReportRowRaw[]>;

  // Búsqueda Global Multisectorial (FR-41, FR-69, Q-09)
  searchGlobal(
    scope: ReportingScope,
    query: string,
    categories: readonly SearchCategory[],
    limitPerCategory: number,
  ): Promise<readonly GlobalSearchCategoryGroup[]>;
}

export interface StoreTempReportObjectInput {
  readonly r2Key: string;
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly metadata: {
    readonly reportId: string;
    readonly tipoInforme: TipoInforme;
    readonly formato: FormatoInforme;
    readonly requestedByUserId: string;
    readonly expiresAt: string;
    readonly sha256: string;
  };
}

export interface ITempReportStoragePort {
  putTempReport(input: StoreTempReportObjectInput): Promise<void>;
  getTempReport(r2Key: string): Promise<ArrayBuffer | null>;
  deleteTempReport(r2Key: string): Promise<void>;
}

export interface ITempReportCleanupService {
  cleanupExpired(
    actor: AuthenticatedActor | null,
    fechaCorteUtc: UtcIsoString,
    ctx: RequestContext,
  ): Promise<CleanupTempReportsResponse>;
}

export type { DrilldownItemDto };
