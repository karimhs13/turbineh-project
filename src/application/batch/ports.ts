import type {
  EntidadItemBatch,
  EstadoItemBatch,
  EstadoTareaBatch,
  OrigenTareaBatch,
  TipoProcesoBatch,
} from '../../shared/batch';
import type { CanalEnvio, ClaveAviso, EstadoEnvio } from '../../shared/communications';
import type { BusinessDate } from '../../shared/datetime';
import type { BatchDeliveriesSummary, ConnectorHealthStats } from '../../shared/schemas/batch';
import type { ComponentCheck } from '../../shared/schemas/health';
import type { EstadoFactura, TipoFactura } from '../../domain/billing/factura-state';
import type { EstadoCliente } from '../../domain/clients/client-state';
import type { FiscalDataLike } from '../../domain/clients/fiscal-validation';
import type { CodigoEstrategiaNormativa } from '../../domain/subscriptions/prorrateo-strategy';

/**
 * Puertos de persistencia y consulta para el motor de automatización batch y el panel de salud (SLICE-08).
 */

export interface BatchTaskRecord {
  id: string;
  nombre: string;
  tipoProceso: TipoProcesoBatch;
  origen: OrigenTareaBatch;
  fechaNegocio: BusinessDate;
  periodoObjetivo: string | null;
  claveIdempotencia: string;
  estado: EstadoTareaBatch;
  fechaInicio: string;
  fechaFin: string | null;
  duracionMs: number | null;
  numeroReintentos: number;
  totalElementos: number;
  elementosProcesados: number;
  elementosExitosos: number;
  elementosOmitidos: number;
  elementosFallidos: number;
  falloForzadoEnIndice: number | null;
  motivoFalloGlobal: string | null;
  resumen: Record<string, unknown> | null;
  iniciadoPorUsuarioId: string | null;
  iniciadoPorNombre: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BatchTaskInsert {
  id: string;
  nombre: string;
  tipoProceso: TipoProcesoBatch;
  origen: OrigenTareaBatch;
  fechaNegocio: BusinessDate;
  periodoObjetivo: string | null;
  claveIdempotencia: string;
  estado: EstadoTareaBatch;
  fechaInicio: string;
  totalElementos: number;
  falloForzadoEnIndice: number | null;
  /** Resumen inicial (p. ej. parámetros de ejecución para reanudaciones coherentes). */
  resumen?: Record<string, unknown> | null;
  iniciadoPorUsuarioId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BatchTaskUpdate {
  origen?: OrigenTareaBatch;
  estado?: EstadoTareaBatch;
  fechaFin?: string | null;
  duracionMs?: number | null;
  numeroReintentos?: number;
  totalElementos?: number;
  elementosProcesados?: number;
  elementosExitosos?: number;
  elementosOmitidos?: number;
  elementosFallidos?: number;
  falloForzadoEnIndice?: number | null;
  motivoFalloGlobal?: string | null;
  resumen?: Record<string, unknown> | null;
  updatedAt: string;
}

export interface BatchTaskItemRecord {
  id: string;
  tareaBatchId: string;
  claveElemento: string;
  claveIdempotenciaGlobal: string;
  orden: number;
  entidadTipo: EntidadItemBatch;
  entidadId: string;
  clienteId: string | null;
  clienteNombre: string | null;
  suscripcionId: string | null;
  facturaId: string | null;
  facturaNumero: string | null;
  estado: EstadoItemBatch;
  codigoResultado: string;
  detalle: string;
  datos: Record<string, unknown> | null;
  procesadoEn: string;
}

export interface BatchTaskItemUpsert {
  id: string;
  tareaBatchId: string;
  claveElemento: string;
  claveIdempotenciaGlobal: string;
  orden: number;
  entidadTipo: EntidadItemBatch;
  entidadId: string;
  clienteId: string | null;
  suscripcionId: string | null;
  facturaId: string | null;
  estado: EstadoItemBatch;
  codigoResultado: string;
  detalle: string;
  datos: Record<string, unknown> | null;
  procesadoEn: string;
}

export interface ListBatchTasksFilter {
  tipoProceso?: TipoProcesoBatch | undefined;
  estado?: EstadoTareaBatch | undefined;
  origen?: OrigenTareaBatch | undefined;
  fechaDesde?: BusinessDate | undefined;
  fechaHasta?: BusinessDate | undefined;
  limit: number;
  offset: number;
}

export interface IBatchTaskRepository {
  findById(id: string): Promise<BatchTaskRecord | null>;
  findByIdempotencyKey(claveIdempotencia: string): Promise<BatchTaskRecord | null>;
  findLatestByProcess(tipoProceso: TipoProcesoBatch): Promise<BatchTaskRecord | null>;
  findLatestCron(): Promise<BatchTaskRecord | null>;
  list(filter: ListBatchTasksFilter): Promise<{ items: BatchTaskRecord[]; total: number }>;
  insertTask(record: BatchTaskInsert): Promise<void>;
  updateTask(id: string, changes: BatchTaskUpdate): Promise<BatchTaskRecord>;
  listItems(
    tareaBatchId: string,
    filter: { estadoItem?: EstadoItemBatch | undefined; limit: number; offset: number },
  ): Promise<{ items: BatchTaskItemRecord[]; total: number }>;
  findAllItems(tareaBatchId: string): Promise<BatchTaskItemRecord[]>;
  upsertItem(item: BatchTaskItemUpsert): Promise<void>;
  countDeliveriesSummary(tareaBatchId: string): Promise<BatchDeliveriesSummary>;
}

/* ------------------------------- Puertos de consulta específicos ------------------------------- */

export interface RecurringSubscriptionCandidate {
  id: string;
  clienteId: string;
  clienteNombre: string;
  clienteEstado: EstadoCliente;
  clienteFiscal: FiscalDataLike | null;
  planTarifarioId: string;
  planNombre: string;
  responsableUsuarioId: string | null;
  creadoPorUsuarioId: string;
  fechaInicio: BusinessDate;
  fechaBajaEfectiva: BusinessDate | null;
  tarifaAcordadaCents: number;
  divisa: string;
  condicionesPagoDias: number | null;
  estrategiaProrrateo: CodigoEstrategiaNormativa;
  prorrateoInicialCents: number;
  prorrateoDiasFacturados: number;
  prorrateoDiasMes: number;
}

export interface IRecurringBillingQueryPort {
  findActiveSubscriptions(): Promise<RecurringSubscriptionCandidate[]>;
  findExistingRecurringInvoicesForPeriod(
    periodoFacturado: BusinessDate,
  ): Promise<Map<string, { id: string; numeroFactura: string | null }>>;
  findDefaultRecurringCategoryId(): Promise<string | null>;
}

export interface DeferredDeliveryCandidate {
  id: string;
  facturaId: string | null;
  facturaNumero: string | null;
  facturaEstado: EstadoFactura | null;
  facturaSaldoPendienteCents: number | null;
  clienteId: string | null;
  clienteNombre: string | null;
  canal: CanalEnvio;
  claveAviso: ClaveAviso;
  destinatario: string;
  estado: EstadoEnvio;
  fechaProgramada: BusinessDate;
  aplazadoDesdeFecha: BusinessDate;
  recordatoriosPausados: boolean;
}

export interface ReminderInvoiceDbCandidate {
  id: string;
  numeroFactura: string | null;
  clienteId: string;
  clienteNombre: string;
  estado: EstadoFactura;
  tipo: TipoFactura;
  fechaEmision: BusinessDate | null;
  fechaVencimiento: BusinessDate;
  saldoPendienteCents: number;
  divisa: string;
  recordatoriosPausados: boolean;
  /** Snapshot fiscal congelado en la emisión (JSON); de él se obtiene el país del emisor para el calendario laboral. */
  datosFiscalesEmision: string | null;
}

export interface IReminderQueryPort {
  findDeferredDeliveriesDue(fechaNegocio: BusinessDate): Promise<DeferredDeliveryCandidate[]>;
  findOpenInvoicesForReminders(): Promise<ReminderInvoiceDbCandidate[]>;
  findExistingReminderDeliveryKeys(keys: readonly string[]): Promise<Set<string>>;
}

export interface OverdueInvoiceCandidate {
  id: string;
  numeroFactura: string | null;
  clienteId: string;
  clienteNombre: string;
  fechaVencimiento: BusinessDate;
  saldoPendienteCents: number;
  divisa: string;
}

export interface ReactivationSubscriptionCandidate {
  id: string;
  clienteId: string;
  clienteNombre: string;
  planNombre: string;
  responsableUsuarioId: string | null;
  fechaReactivacionPrevista: BusinessDate;
  motivoPausa: string | null;
}

export interface ExpiredDelegationCandidate {
  id: string;
  cedenteUsuarioId: string;
  receptorUsuarioId: string;
  clienteId: string | null;
  clienteNombre: string | null;
  fechaInicio: BusinessDate;
  fechaFin: BusinessDate;
}

export interface IMaintenanceQueryPort {
  findOverdueCandidateInvoices(fechaNegocio: BusinessDate): Promise<OverdueInvoiceCandidate[]>;
  findReactivationDueSubscriptions(fechaNegocio: BusinessDate): Promise<ReactivationSubscriptionCandidate[]>;
  markSubscriptionReactivationNotified(suscripcionId: string, notifiedAt: string): Promise<boolean>;
  findExpiredDelegations(fechaNegocio: BusinessDate): Promise<ExpiredDelegationCandidate[]>;
  expireDelegation(delegacionId: string, finalizedAt: string, motivo: string): Promise<boolean>;
}

export interface ISystemHealthQueryPort {
  checkD1(): Promise<ComponentCheck>;
  checkR2(): Promise<ComponentCheck>;
  getBatchStatsLast7Days(sinceIso: string): Promise<{
    totalEjecuciones: number;
    completadas: number;
    completadasConErrores: number;
    fallidas: number;
    duracionMediaMs: number | null;
  }>;
  getCommunicationsHealthStats(sinceIso: string): Promise<{
    pendientesTotal: number;
    aplazadosFestivo: number;
    fallidosUltimos7Dias: number;
    entregadosUltimos7Dias: number;
    conectores: {
      EMAIL: ConnectorHealthStats;
      WHATSAPP: ConnectorHealthStats;
    };
  }>;
}
