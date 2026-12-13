import type { CommunicationControlRecord } from '../communications/ports';
import type { EstadoFactura } from '../../domain/billing/factura-state';
import type { OpenInvoiceCandidate } from '../../domain/payments/reconciliation-strategy';
import type { BusinessDate } from '../../shared/datetime';
import type {
  EnrutamientoAlertaCobro,
  EstadoCobro,
  EstadoConciliacion,
  EstadoExpedienteIncobrable,
  EstadoIncidencia,
  OrigenIncidencia,
  OrigenPago,
  PrioridadIncidencia,
  TipoConciliacion,
  TipoDiscrepancia,
} from '../../shared/payments';
import type {
  ListBadDebtCasesQuery,
  ListIncidentsQuery,
  ListPaymentEventsQuery,
} from '../../shared/schemas/payments';
import type { AccessScopeFilter, UserRef } from '../clients/ports';

/**
 * Puertos del Módulo 5 — Pagos, Conciliación, Discrepancias, Incidencias e Incobrables (`SLICE-09`).
 * Implementados por `PaymentRepository` en `src/infrastructure/db/repositories/payment-repository.ts`.
 */

export interface PaymentEventRecord {
  id: string;
  origenPago: OrigenPago;
  referenciaTransaccion: string;
  referenciaFacturaRecibida: string | null;
  concepto: string;
  ordenanteNombre: string | null;
  ordenanteIdFiscal: string | null;
  fechaCobro: BusinessDate;
  importeCents: number;
  importeImputadoCents: number;
  divisa: string;
  estado: EstadoCobro;
  enrutamientoAlerta: EnrutamientoAlertaCobro;
  responsableAlertaUsuarioId: string | null;
  candidatosJson: string;
  payloadOrigenJson: string;
  estrategiaAplicada: string | null;
  registradoPorUsuarioId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReconciliationRecord {
  id: string;
  eventoCobroId: string;
  facturaId: string;
  clienteId: string;
  fechaConciliacion: BusinessDate;
  importeImputadoCents: number;
  divisa: string;
  tipoConciliacion: TipoConciliacion;
  reglaOrigen: string;
  estado: EstadoConciliacion;
  conciliadoPorUsuarioId: string | null;
  motivoReversion: string | null;
  revertidoPorUsuarioId: string | null;
  revertidoEn: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReconciliationView extends ReconciliationRecord {
  eventoReferenciaTransaccion: string;
  eventoOrigenPago: OrigenPago;
  eventoFechaCobro: BusinessDate;
  facturaNumero: string | null;
  clienteNombre: string;
}

export interface DiscrepancyRecord {
  id: string;
  eventoCobroId: string;
  facturaSugeridaId: string | null;
  clienteSugeridoId: string | null;
  tipo: TipoDiscrepancia;
  importeDiferenciaCents: number;
  divisa: string;
  descripcion: string;
  fechaDeteccion: BusinessDate;
  resuelta: boolean;
  resolucionNotas: string | null;
  resueltaPorUsuarioId: string | null;
  resueltaEn: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DiscrepancyView extends DiscrepancyRecord {
  facturaSugeridaNumero: string | null;
  clienteSugeridoNombre: string | null;
}

export interface IncidentRecord {
  id: string;
  clienteId: string;
  facturaId: string | null;
  discrepanciaCobroId: string | null;
  origen: OrigenIncidencia;
  claveOrigenUnica: string | null;
  titulo: string;
  descripcion: string;
  motivo: string;
  fechaApertura: BusinessDate;
  fechaRevision: BusinessDate | null;
  prioridad: PrioridadIncidencia;
  estado: EstadoIncidencia;
  recordatoriosPausados: boolean;
  resolucion: string | null;
  fechaResolucion: BusinessDate | null;
  creadoPorUsuarioId: string | null;
  asignadoAUsuarioId: string | null;
  resueltoPorUsuarioId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface IncidentView extends IncidentRecord {
  clienteNombre: string;
  facturaNumero: string | null;
}

export interface BadDebtCaseRecord {
  id: string;
  facturaId: string;
  clienteId: string;
  fechaSolicitud: BusinessDate;
  fechaDeclaracion: BusinessDate | null;
  justificacion: string;
  documentacion: string | null;
  importeIncobrableCents: number;
  divisa: string;
  importeMonedaBaseCents: number;
  monedaBaseSnapshot: string;
  estado: EstadoExpedienteIncobrable;
  solicitadoPorUsuarioId: string;
  resueltoPorUsuarioId: string | null;
  resueltoEn: string | null;
  comentariosResolucion: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface BadDebtCaseView extends BadDebtCaseRecord {
  facturaNumero: string | null;
  facturaEstado: EstadoFactura;
  facturaSaldoPendienteCents: number;
  clienteNombre: string;
}

/** Información necesaria para que `AuthorizationServiceProxy` evalúe `Q-09` y cartera en un cobro. */
export interface PaymentEventScopeInfo {
  id: string;
  enrutamientoAlerta: EnrutamientoAlertaCobro;
  responsableAlertaUsuarioId: string | null;
  linkedClientIds: string[];
}

export interface BadDebtApprovalFactsRecord {
  id: string;
  facturaId: string;
  clienteId: string;
  estado: EstadoExpedienteIncobrable;
  solicitadoPorUsuarioId: string;
  importeMonedaBaseCents: number;
}

export interface IPaymentScopeResolver {
  findPaymentEventScopeInfo(eventId: string): Promise<PaymentEventScopeInfo | null>;
  findIncidentClientId(incidentId: string): Promise<string | null>;
  findBadDebtCaseClientId(caseId: string): Promise<string | null>;
  findBadDebtApprovalFacts(caseId: string): Promise<BadDebtApprovalFactsRecord | null>;
}

/** Puerto mínimo para `IncidenciaAutomaticaObserver` (`RB-20`, `RB-11`). */
export interface IAutomaticIncidentStore {
  createAutomaticIncidentIfNotExists(record: IncidentRecord): Promise<boolean>;
  findInvoiceClientId(facturaId: string): Promise<string | null>;
}

export interface PersistIngestedPaymentCommand {
  event: PaymentEventRecord;
  reconciliation: ReconciliationRecord | null;
  invoiceUpdate: {
    facturaId: string;
    expectedVersion: number;
    nuevoEstado: EstadoFactura;
    nuevoSaldoPendienteCents: number;
  } | null;
  discrepancy: DiscrepancyRecord | null;
  incident: IncidentRecord | null;
  now: string;
}

export interface PersistManualReconciliationCommand {
  eventId: string;
  expectedEventVersion: number;
  nuevoImporteImputadoCents: number;
  nuevoEstadoEvento: EstadoCobro;
  nuevoEnrutamientoAlerta: EnrutamientoAlertaCobro;
  nuevoResponsableAlertaUsuarioId: string | null;
  reconciliations: readonly ReconciliationRecord[];
  invoiceUpdates: ReadonlyArray<{
    facturaId: string;
    expectedVersion: number;
    nuevoEstado: EstadoFactura;
    nuevoSaldoPendienteCents: number;
  }>;
  resolveDiscrepancy: {
    discrepancyId: string;
    notas: string | null;
    resueltaPorUsuarioId: string;
  } | null;
  now: string;
}

export interface PersistRevertReconciliationCommand {
  reconciliationId: string;
  accion: 'REVERTIDA' | 'DESVINCULADA';
  motivo: string;
  revertidoPorUsuarioId: string;
  facturaId: string;
  expectedInvoiceVersion: number;
  nuevoEstadoFactura: EstadoFactura;
  nuevoSaldoPendienteFacturaCents: number;
  eventoCobroId: string;
  expectedEventVersion: number;
  nuevoImporteImputadoEventoCents: number;
  nuevoEstadoEvento: EstadoCobro;
  now: string;
}

export interface PersistApproveBadDebtCommand {
  caseId: string;
  expectedCaseVersion: number;
  facturaId: string;
  expectedInvoiceVersion: number;
  fechaDeclaracion: BusinessDate;
  resueltoPorUsuarioId: string;
  comentariosResolucion: string | null;
  motivoEstadoFactura: string;
  now: string;
}

export interface InvoiceVersionSnapshot {
  id: string;
  version: number;
  estado: EstadoFactura;
  saldoPendienteCents: number;
}

export interface IPaymentRepository extends IPaymentScopeResolver, IAutomaticIncidentStore {
  listOpenInvoicesForReconciliation(): Promise<OpenInvoiceCandidate[]>;
  findInvoiceVersions(facturaIds: readonly string[]): Promise<Map<string, InvoiceVersionSnapshot>>;
  findPaymentEventById(id: string): Promise<PaymentEventRecord | null>;
  findPaymentEventByReference(origenPago: OrigenPago, referenciaTransaccion: string): Promise<PaymentEventRecord | null>;
  listPaymentEvents(
    query: ListPaymentEventsQuery,
    scope: AccessScopeFilter,
  ): Promise<{
    items: Array<{
      event: PaymentEventRecord;
      discrepancy: DiscrepancyView | null;
      activeReconciliationsCount: number;
    }>;
    total: number;
  }>;
  findDiscrepancyByEventId(eventId: string): Promise<DiscrepancyView | null>;
  listReconciliationsByEventId(eventId: string): Promise<ReconciliationView[]>;
  listReconciliationsByInvoiceId(facturaId: string): Promise<ReconciliationView[]>;
  findReconciliationById(id: string): Promise<ReconciliationView | null>;
  persistIngestedPayment(cmd: PersistIngestedPaymentCommand): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_TRANSACTION' | 'VERSION_CONFLICT' }>;
  persistManualReconciliation(cmd: PersistManualReconciliationCommand): Promise<boolean>;
  persistRevertReconciliation(cmd: PersistRevertReconciliationCommand): Promise<boolean>;

  // Incidencias
  listIncidents(query: ListIncidentsQuery, scope: AccessScopeFilter): Promise<{ items: IncidentView[]; total: number }>;
  listIncidentsByInvoiceId(facturaId: string): Promise<IncidentView[]>;
  findIncidentById(id: string): Promise<IncidentView | null>;
  /**
   * Inserta la incidencia y, si se indica, persiste en el mismo `batch()` atómico el control de
   * comunicación de la factura (pausa de recordatorios, `FR-61`).
   */
  insertIncident(record: IncidentRecord, communicationControl?: CommunicationControlRecord | null): Promise<void>;
  /**
   * Actualiza la incidencia con concurrencia optimista y, si se indica, persiste atómicamente el control
   * de comunicación de la factura solo cuando la actualización de la incidencia surte efecto.
   */
  updateIncident(
    id: string,
    expectedVersion: number,
    changes: Partial<
      Pick<
        IncidentRecord,
        | 'titulo'
        | 'descripcion'
        | 'motivo'
        | 'prioridad'
        | 'estado'
        | 'fechaRevision'
        | 'asignadoAUsuarioId'
        | 'recordatoriosPausados'
        | 'resolucion'
        | 'fechaResolucion'
        | 'resueltoPorUsuarioId'
      >
    >,
    now: string,
    communicationControl?: CommunicationControlRecord | null,
  ): Promise<IncidentView | null>;

  // Expedientes incobrables
  listBadDebtCases(query: ListBadDebtCasesQuery, scope: AccessScopeFilter): Promise<{ items: BadDebtCaseView[]; total: number }>;
  listBadDebtCasesByInvoiceId(facturaId: string): Promise<BadDebtCaseView[]>;
  findBadDebtCaseById(id: string): Promise<BadDebtCaseView | null>;
  insertBadDebtCase(record: BadDebtCaseRecord): Promise<{ ok: true } | { ok: false; reason: 'ACTIVE_CASE_EXISTS' }>;
  approveBadDebtAtomically(cmd: PersistApproveBadDebtCommand): Promise<boolean>;
  rejectBadDebtCase(
    id: string,
    expectedVersion: number,
    resueltoPorUsuarioId: string,
    comentariosResolucion: string,
    now: string,
  ): Promise<BadDebtCaseView | null>;

  findUserRefs(ids: readonly string[]): Promise<Map<string, UserRef>>;
}
