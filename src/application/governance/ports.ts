import type {
  GestoriaCobroRow,
  GestoriaFacturaRow,
  GestoriaRectificativaRow,
} from '../../domain/governance/paquete-gestoria-builder';
import type { ExistingFiscalIdMatch } from '../../domain/governance/csv-client-parser';
import type { GdprOtherCompanyLink } from '../../domain/governance/gdpr-rules';
import type { EmitterConfigRecord } from '../../infrastructure/cache/configuracion-emisor-cache';
import type { EstadoCliente } from '../../domain/clients/client-state';
import type { BusinessDate } from '../../shared/datetime';
import type {
  AlcanceAnonimizacion,
  ApiScope,
  EstadoAnonimizacion,
  EstadoPeriodoContable,
  FormatoPaqueteGestoria,
  GestoriaManifest,
  ParametrosGlobales,
  TipoPeriodoContable,
} from '../../shared/schemas/governance';
import type { AccessScopeFilter } from '../clients/ports';

/**
 * Puertos del Módulo de Gobierno (SLICE-12): repositorio D1 y consultas especializadas
 * para `GobiernoFacade`, `CopiaSeguridadBatch`, `BatchOrchestrationFacade` y `externalApiAuth`.
 */

/* ------------------------------------ Configuración Emisor ------------------------------------ */

export interface UpdateEmitterConfigChanges {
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
  parametrosGlobales: ParametrosGlobales;
}

/* ------------------------------------ Periodos Contables ------------------------------------ */

export interface AccountingPeriodRecord {
  id: string;
  tipoPeriodo: TipoPeriodoContable;
  codigoPeriodo: string;
  fechaInicio: BusinessDate;
  fechaFin: BusinessDate;
  estado: EstadoPeriodoContable;
  fechaCierre: string | null;
  cerradoPorUsuarioId: string | null;
  cerradoPorNombre: string | null;
  motivoCierre: string | null;
  fechaReapertura: string | null;
  reabiertoPorUsuarioId: string | null;
  reabiertoPorNombre: string | null;
  motivoReapertura: string | null;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  paquetesCount: number;
}

export interface AccountingPeriodHistoryRecord {
  id: string;
  periodoContableId: string;
  accion: 'CREACION' | 'CIERRE' | 'REAPERTURA';
  estadoAnterior: EstadoPeriodoContable | null;
  estadoNuevo: EstadoPeriodoContable;
  motivo: string;
  ejecutadoPorUsuarioId: string;
  ejecutadoPorNombre: string | null;
  fechaAccion: string;
}

/* ------------------------------------ Paquetes Gestoría ------------------------------------ */

export interface GestoriaPackageRecord {
  id: string;
  periodoContableId: string;
  codigoPeriodo: string | null;
  version: number;
  periodoInicio: BusinessDate;
  periodoFin: BusinessDate;
  formato: FormatoPaqueteGestoria;
  estado: 'PENDIENTE' | 'GENERADO' | 'DESCARGADO' | 'ERROR';
  nombreArchivo: string;
  mimeType: string;
  r2Key: string;
  tamanoBytes: number;
  sha256: string;
  totalFacturas: number;
  totalRectificativas: number;
  totalCobros: number;
  importeFacturadoBaseCents: number;
  importeCobradoBaseCents: number;
  divisaBase: string;
  manifiesto: GestoriaManifest;
  generadoPorUsuarioId: string;
  generadoPorNombre: string | null;
  fechaGeneracion: string;
  descargadoPorUsuarioId: string | null;
  ultimaDescargaEn: string | null;
  createdAt: string;
}

/* ------------------------------------ Lotes de Importación ------------------------------------ */

export interface ImportBatchRecord {
  id: string;
  tipo: 'CLIENTES_CSV' | 'FACTURAS_MIGRADAS';
  nombreArchivo: string;
  estado: 'COMPLETADO' | 'COMPLETADO_CON_ERRORES' | 'FALLIDO';
  totalFilas: number;
  filasValidas: number;
  filasImportadas: number;
  filasOmitidas: number;
  filasErroneas: number;
  mapeoColumnas: Record<string, string> | null;
  resumenErrores: Array<{ fila: number; errores: string[] }>;
  entidadesCreadas: Array<{ id: string; etiqueta: string; fila?: number }>;
  ejecutadoPorUsuarioId: string;
  ejecutadoPorNombre: string | null;
  createdAt: string;
}

/* ------------------------------------ RGPD / Anonimización ------------------------------------ */

export interface GdprRequestRecord {
  id: string;
  alcance: AlcanceAnonimizacion;
  clienteId: string;
  clienteNombre: string | null;
  personaContactoId: string | null;
  personaContactoNombre: string | null;
  personaContactoEmail: string | null;
  documentoSolicitud: string;
  motivo: string;
  estado: EstadoAnonimizacion;
  fechaSolicitud: string;
  fechaConfirmacion: string | null;
  fechaEjecucion: string | null;
  camposAnonimizados: string[];
  deudaPendienteCents: number;
  datosMinimosRecobroConservados: boolean;
  vinculosAjenosPreservados: number;
  suscripcionesDetenidas: number;
  solicitadoPorUsuarioId: string;
  solicitadoPorNombre: string | null;
  confirmadoPorUsuarioId: string | null;
  confirmadoPorNombre: string | null;
  comentariosResolucion: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface GdprImpactFacts {
  clienteNombre: string;
  personaContactoNombre: string | null;
  deudaPendienteCents: number;
  facturasConDeudaCount: number;
  facturasPreservadasCount: number;
  documentosPdfPreservadosCount: number;
  otherActiveCompanyLinks: GdprOtherCompanyLink[];
  exclusiveClientContactIds: string[];
  sharedClientContactIds: string[];
  activeSubscriptionIds: string[];
}

/* ------------------------------------ Copias de Seguridad ------------------------------------ */

export interface BackupRecord {
  id: string;
  tareaBatchId: string | null;
  origen: 'CRON' | 'MANUAL';
  claveIdempotencia: string;
  fechaNegocio: BusinessDate;
  fechaGeneracion: string;
  estado: 'EN_PROGRESO' | 'COMPLETADA' | 'FALLIDA' | 'EXPIRADA';
  r2Key: string | null;
  tamanoBytes: number;
  sha256: string | null;
  schemaVersion: string;
  totalTablas: number;
  totalRegistros: number;
  manifiesto: Record<string, unknown>;
  retencionDias: number;
  expiresAt: string;
  errorDetalle: string | null;
  iniciadoPorUsuarioId: string | null;
  iniciadoPorNombre: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LatestBackupHealthSummary {
  id: string;
  origen: 'CRON' | 'MANUAL';
  fechaNegocio: BusinessDate;
  fechaGeneracion: string;
  estado: 'EN_PROGRESO' | 'COMPLETADA' | 'FALLIDA' | 'EXPIRADA';
  tamanoBytes: number;
  totalTablas: number;
  totalRegistros: number;
  expiresAt: string;
}

export interface ILatestBackupQueryPort {
  findLatestBackupForHealth(): Promise<LatestBackupHealthSummary | null>;
}

/* ------------------------------------ API Externa ------------------------------------ */

export interface ApiClientRecord {
  id: string;
  nombre: string;
  descripcion: string | null;
  prefijoClave: string;
  keyHash: string;
  scopes: ApiScope[];
  activo: boolean;
  ultimoUsoEn: string | null;
  creadoPorUsuarioId: string;
  creadoPorNombre: string | null;
  revocadoPorUsuarioId: string | null;
  revocadoEn: string | null;
  motivoRevocacion: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExternalClientDebtInvoiceRow {
  id: string;
  numeroFactura: string | null;
  estado: string;
  fechaEmision: string | null;
  fechaVencimiento: string;
  divisa: string;
  importeTotalCents: number;
  saldoPendienteCents: number;
  tasaCambioMicrosSnapshot: number | null;
  monedaBaseSnapshot: string | null;
}

/* ------------------------------------ Puerto Repositorio Principal ------------------------------------ */

export interface IGovernanceRepository extends ILatestBackupQueryPort {
  // Emisor
  getEmitterConfig(): Promise<EmitterConfigRecord | null>;
  updateEmitterConfig(
    expectedVersion: number,
    changes: UpdateEmitterConfigChanges,
    now: string,
  ): Promise<EmitterConfigRecord | null>;

  // Periodos contables
  listPeriods(filter: {
    tipoPeriodo?: TipoPeriodoContable | undefined;
    estado?: EstadoPeriodoContable | undefined;
  }): Promise<AccountingPeriodRecord[]>;
  findPeriodById(id: string): Promise<AccountingPeriodRecord | null>;
  findPeriodHistory(periodoId: string): Promise<AccountingPeriodHistoryRecord[]>;
  createPeriod(
    period: {
      id: string;
      tipoPeriodo: TipoPeriodoContable;
      codigoPeriodo: string;
      fechaInicio: BusinessDate;
      fechaFin: BusinessDate;
      creadoPorUsuarioId: string;
      now: string;
    },
    historyId: string,
  ): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_PERIOD_CODE' }>;
  closePeriod(params: {
    id: string;
    expectedVersion: number;
    motivo: string;
    usuarioId: string;
    historyId: string;
    now: string;
  }): Promise<AccountingPeriodRecord | null>;
  reopenPeriod(params: {
    id: string;
    expectedVersion: number;
    motivo: string;
    usuarioId: string;
    historyId: string;
    now: string;
  }): Promise<AccountingPeriodRecord | null>;

  // Paquetes gestoría
  listGestoriaPackages(periodoContableId?: string): Promise<GestoriaPackageRecord[]>;
  findGestoriaPackageById(id: string): Promise<GestoriaPackageRecord | null>;
  getNextGestoriaVersion(periodoContableId: string): Promise<number>;
  queryGestoriaPeriodData(
    fechaInicio: BusinessDate,
    fechaFin: BusinessDate,
    monedaBase: string,
  ): Promise<{
    facturas: GestoriaFacturaRow[];
    rectificativas: GestoriaRectificativaRow[];
    cobros: GestoriaCobroRow[];
  }>;
  /** Reserva la versión del paquete; `ok: false` si otra generación concurrente ya la reservó (UNIQUE). */
  insertGestoriaPackage(record: Omit<GestoriaPackageRecord, 'codigoPeriodo' | 'generadoPorNombre'>): Promise<{ ok: boolean }>;
  /** Transición condicional de estado (`PENDIENTE → GENERADO` / `PENDIENTE → ERROR`). */
  setGestoriaPackageEstado(
    id: string,
    from: GestoriaPackageRecord['estado'],
    to: GestoriaPackageRecord['estado'],
  ): Promise<void>;
  markGestoriaPackageDownloaded(id: string, usuarioId: string, now: string): Promise<void>;

  // Importaciones
  findExistingClientsByFiscalIds(normalizedIds: readonly string[]): Promise<Map<string, ExistingFiscalIdMatch>>;
  insertImportBatch(record: Omit<ImportBatchRecord, 'ejecutadoPorNombre'>): Promise<void>;
  listImportBatches(filter: {
    tipo?: 'CLIENTES_CSV' | 'FACTURAS_MIGRADAS' | undefined;
    page: number;
    pageSize: number;
  }): Promise<{ items: ImportBatchRecord[]; total: number }>;
  existsInvoiceNumber(numeroFactura: string): Promise<boolean>;

  // RGPD
  listGdprRequests(
    filter: { estado?: EstadoAnonimizacion | undefined; clienteId?: string | undefined },
    scope: AccessScopeFilter,
  ): Promise<GdprRequestRecord[]>;
  findGdprRequestById(id: string): Promise<GdprRequestRecord | null>;
  insertGdprRequest(params: {
    id: string;
    alcance: AlcanceAnonimizacion;
    clienteId: string;
    personaContactoId: string | null;
    documentoSolicitud: string;
    motivo: string;
    solicitadoPorUsuarioId: string;
    now: string;
  }): Promise<void>;
  loadGdprImpactFacts(
    clienteId: string,
    personaContactoId: string | null,
  ): Promise<GdprImpactFacts | null>;
  executeGdprAnonymization(params: {
    requestId: string;
    expectedVersion: number;
    alcance: AlcanceAnonimizacion;
    clienteId: string;
    personaContactoId: string | null;
    anonymizeGlobalContact: boolean;
    exclusiveClientContactIds: readonly string[];
    deudaPendienteCents: number;
    datosMinimosRecobroConservados: boolean;
    vinculosAjenosPreservados: number;
    activeSubscriptionIds: readonly string[];
    nuevoEstadoCliente: EstadoCliente | null;
    camposAnonimizados: readonly string[];
    confirmadoPorUsuarioId: string;
    comentariosResolucion: string;
    now: string;
    today: BusinessDate;
  }): Promise<GdprRequestRecord | null>;
  rejectGdprRequest(params: {
    requestId: string;
    expectedVersion: number;
    confirmadoPorUsuarioId: string;
    comentariosResolucion: string;
    now: string;
  }): Promise<GdprRequestRecord | null>;

  // Copias de seguridad
  listBackups(limit?: number): Promise<BackupRecord[]>;
  findBackupById(id: string): Promise<BackupRecord | null>;
  /** Devuelve el registro asociado a la clave de idempotencia en cualquier estado. */
  findBackupByIdempotencyKey(claveIdempotencia: string): Promise<BackupRecord | null>;
  /** Inserta el registro `EN_PROGRESO`; devuelve `null` si otra ejecución ya reservó la misma clave. */
  insertBackupInProgress(params: {
    id: string;
    tareaBatchId: string | null;
    origen: 'CRON' | 'MANUAL';
    claveIdempotencia: string;
    fechaNegocio: BusinessDate;
    schemaVersion: string;
    retencionDias: number;
    expiresAt: string;
    iniciadoPorUsuarioId: string | null;
    now: string;
  }): Promise<BackupRecord | null>;
  /**
   * Reabre de forma condicional un intento `FALLIDA` (o `EN_PROGRESO` abandonado antes de `staleBefore`)
   * para reintentarlo con la misma clave de idempotencia. Devuelve `null` si otra ejecución lo tomó antes.
   */
  restartBackupAttempt(params: {
    id: string;
    tareaBatchId: string | null;
    retencionDias: number;
    expiresAt: string;
    iniciadoPorUsuarioId: string | null;
    staleBefore: string;
    now: string;
  }): Promise<BackupRecord | null>;
  completeBackup(params: {
    id: string;
    r2Key: string;
    tamanoBytes: number;
    sha256: string;
    totalTablas: number;
    totalRegistros: number;
    manifiesto: Record<string, unknown>;
    now: string;
  }): Promise<BackupRecord>;
  /** Marca `FALLIDA` solo si el intento sigue `EN_PROGRESO` (nunca degrada una copia ya completada). */
  failBackup(id: string, errorDetalle: string, now: string): Promise<void>;
  findExpiredCompletedBackups(now: string): Promise<Array<{ id: string; r2Key: string | null }>>;
  markBackupExpired(id: string, now: string): Promise<void>;
  exportTableRows(tableName: string): Promise<Record<string, unknown>[]>;
  listDocumentsInventory(): Promise<
    Array<{ id: string; r2Key: string; sha256: string; tamanoBytes: number; tipoDocumento: string }>
  >;

  // API Externa
  listApiClients(): Promise<ApiClientRecord[]>;
  findApiClientById(id: string): Promise<ApiClientRecord | null>;
  findActiveApiClientByKeyHash(keyHash: string): Promise<ApiClientRecord | null>;
  insertApiClient(params: {
    id: string;
    nombre: string;
    descripcion: string | null;
    prefijoClave: string;
    keyHash: string;
    scopes: ApiScope[];
    creadoPorUsuarioId: string;
    now: string;
  }): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_NAME' }>;
  revokeApiClient(id: string, usuarioId: string, motivo: string, now: string): Promise<ApiClientRecord | null>;
  touchApiClientLastUsed(id: string, now: string): Promise<void>;
  findClientPendingInvoicesForExternalDebt(clienteId: string): Promise<ExternalClientDebtInvoiceRow[]>;
  /** Baja atómica; `null` si el cliente cambió de versión o no está en un estado que admita la baja. */
  cancelClientSubscriptionsForExternalRequest(params: {
    clienteId: string;
    expectedClientVersion: number;
    fechaBajaEfectiva: BusinessDate;
    motivo: string;
    now: string;
  }): Promise<{ cancelledSubscriptionsCount: number; clientState: EstadoCliente } | null>;
}
