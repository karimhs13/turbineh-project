import type {
  InvoiceDeviationSample,
  OperationalFailureSample,
  UpcomingDueInvoiceSample,
} from '../../domain/operations/alert-strategy';
import type { RolNombre } from '../../domain/security/roles';
import type { BusinessDate, UtcIsoString } from '../../shared/datetime';
import type {
  BandejaNotificaciones,
  CanalNotificacion,
  CommandType,
  DestinatarioNotificacion,
  DestinatarioReglaAlerta,
  EntidadAprobacion,
  EntidadComentario,
  EntidadNotificacion,
  EstadoComando,
  EstadoNotificacion,
  EstadoSolicitud,
  TipoComentario,
  TipoCondicionAlerta,
  TipoNotificacion,
  TipoOperacionAprobacion,
} from '../../shared/operations';
import type { PrioridadIncidencia } from '../../shared/payments';
import type {
  DailyWorkbenchInvoiceItem,
  DailyWorkbenchPaymentItem,
  DailyWorkbenchReviewItem,
  UserRef,
} from '../../shared/schemas/operations';
import type { AccessScopeFilter } from '../clients/ports';

/* ------------------------------------------------------------------------------------------------
 * 1. Registros de persistencia del Módulo 6 (Operativa Diaria — SLICE-10)
 * ---------------------------------------------------------------------------------------------- */

export interface ApprovalRecord {
  id: string;
  tipoOperacion: TipoOperacionAprobacion;
  entidadTipo: EntidadAprobacion;
  entidadId: string;
  clienteId: string;
  clienteNombre: string;
  titulo: string;
  motivo: string;
  importeCents: number;
  divisa: string;
  importeMonedaBaseCents: number;
  monedaBaseSnapshot: string;
  payloadJson: string;
  estado: EstadoSolicitud;
  solicitanteUsuarioId: string;
  aprobadorAsignadoUsuarioId: string | null;
  aprobadorOriginalUsuarioId: string | null;
  resueltoPorUsuarioId: string | null;
  comentariosResolucion: string | null;
  fechaSolicitud: string;
  fechaResolucion: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface NewApprovalRecord {
  id: string;
  tipoOperacion: TipoOperacionAprobacion;
  entidadTipo: EntidadAprobacion;
  entidadId: string;
  clienteId: string;
  titulo: string;
  motivo: string;
  importeCents: number;
  divisa: string;
  importeMonedaBaseCents: number;
  monedaBaseSnapshot: string;
  payloadJson: string;
  estado: EstadoSolicitud;
  solicitanteUsuarioId: string;
  aprobadorAsignadoUsuarioId: string | null;
  aprobadorOriginalUsuarioId: string | null;
  fechaSolicitud: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalDeputyRecord {
  id: string;
  titularUsuarioId: string;
  suplenteUsuarioId: string;
  fechaInicio: BusinessDate;
  fechaFin: BusinessDate;
  motivo: string;
  activa: boolean;
  creadoPorUsuarioId: string;
  revocadoPorUsuarioId: string | null;
  revocadoEn: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommandLogRecord {
  id: string;
  commandType: CommandType;
  entidadTipo: string;
  entidadId: string;
  reversible: boolean;
  estado: EstadoComando;
  beforeSnapshotJson: string;
  afterSnapshotJson: string;
  motivo: string | null;
  ejecutadoPorUsuarioId: string;
  ejecutadoEn: string;
  deshechoPorUsuarioId: string | null;
  deshechoEn: string | null;
  motivoDeshacer: string | null;
  undoExpiresAt: string | null;
}

export interface AlertRuleRecord {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string;
  tipoCondicion: TipoCondicionAlerta;
  umbralValor: number;
  parametrosJson: string;
  prioridad: PrioridadIncidencia;
  canalDefecto: CanalNotificacion;
  destinatarioTipo: DestinatarioReglaAlerta;
  activa: boolean;
  configuradoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: string;
  destinatarioUsuarioId: string | null;
  destinatarioTipo: DestinatarioNotificacion;
  tipo: TipoNotificacion;
  categoriaEvento: string;
  canal: CanalNotificacion;
  prioridad: PrioridadIncidencia;
  estado: EstadoNotificacion;
  titulo: string;
  mensaje: string;
  claveDeduplicacion: string | null;
  reglaAlertaId: string | null;
  entidadTipo: EntidadNotificacion | null;
  entidadId: string | null;
  clienteId: string | null;
  clienteNombre: string | null;
  enlaceRuta: string | null;
  leidaEn: string | null;
  atendidaPorUsuarioId: string | null;
  atendidaEn: string | null;
  resueltaPorUsuarioId: string | null;
  resueltaEn: string | null;
  notasResolucion: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NewNotificationRecord {
  id: string;
  destinatarioUsuarioId: string | null;
  destinatarioTipo: DestinatarioNotificacion;
  tipo: TipoNotificacion;
  categoriaEvento: string;
  canal: CanalNotificacion;
  prioridad: PrioridadIncidencia;
  estado: EstadoNotificacion;
  titulo: string;
  mensaje: string;
  claveDeduplicacion: string | null;
  reglaAlertaId: string | null;
  entidadTipo: EntidadNotificacion | null;
  entidadId: string | null;
  clienteId: string | null;
  enlaceRuta: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationPreferenceRecord {
  usuarioId: string;
  tipoNotificacion: TipoNotificacion;
  canal: CanalNotificacion;
  silenciada: boolean;
  updatedAt: string;
}

export interface CommentRecord {
  id: string;
  entidadTipo: EntidadComentario;
  entidadId: string;
  clienteId: string;
  autorUsuarioId: string;
  tipo: TipoComentario;
  restringido: boolean;
  contenido: string;
  mencionesJson: string;
  editado: boolean;
  editadoEn: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface OperationsUserInfo {
  id: string;
  nombre: string;
  email: string;
  rol: RolNombre;
  activo: boolean;
}

/* ------------------------------------------------------------------------------------------------
 * 2. Puertos especializados (Observer, Command, Scope y Repositorio principal)
 * ---------------------------------------------------------------------------------------------- */

export interface ICommandLogRepository {
  insertCommandLog(record: CommandLogRecord): Promise<void>;
  findCommandLogById(id: string): Promise<CommandLogRecord | null>;
  markCommandUndone(input: {
    id: string;
    deshechoPorUsuarioId: string;
    deshechoEn: UtcIsoString;
    motivoDeshacer: string;
  }): Promise<boolean>;
  listRecentCommandsByUser(usuarioId: string, limit: number): Promise<CommandLogRecord[]>;
}

export interface INotificationStore {
  createNotificationIfNotExists(record: NewNotificationRecord): Promise<boolean>;
  findUserPreference(usuarioId: string, tipo: TipoNotificacion): Promise<NotificationPreferenceRecord | null>;
  findClientResponsibleUserId(clienteId: string): Promise<string | null>;
  findInvoiceClientId(facturaId: string): Promise<string | null>;
}

export interface IApprovalSyncStore {
  createApprovalIfNotExists(record: NewApprovalRecord): Promise<boolean>;
  syncPendingApprovalResolution(input: {
    entidadTipo: EntidadAprobacion;
    entidadId: string;
    estado: 'APROBADA' | 'RECHAZADA' | 'CANCELADA';
    resueltoPorUsuarioId: string | null;
    comentariosResolucion: string | null;
    fechaResolucion: string;
    updatedAt: string;
  }): Promise<boolean>;
  findInvoiceSyncInfo(facturaId: string): Promise<{
    id: string;
    clienteId: string;
    clienteNombre: string;
    numeroFactura: string | null;
    importeTotalCents: number;
    divisa: string;
    importeMonedaBaseCents: number;
    monedaBaseSnapshot: string;
    version: number;
  } | null>;
  findProposalSyncInfo(proposalId: string): Promise<{
    id: string;
    suscripcionId: string;
    clienteId: string;
    clienteNombre: string;
    importePropuestoCents: number;
    divisa: string;
    motivo: string;
    requiereRegularizacion: boolean;
  } | null>;
  findCreditNoteSyncInfo(creditNoteId: string): Promise<{
    id: string;
    facturaOriginalId: string;
    clienteId: string;
    clienteNombre: string;
    importeRectificacionCents: number;
    divisa: string;
    importeMonedaBaseCents: number;
    monedaBaseSnapshot: string;
    tipoRectificacion: string;
    motivo: string;
    version: number;
  } | null>;
  findBadDebtSyncInfo(badDebtId: string): Promise<{
    id: string;
    facturaId: string;
    clienteId: string;
    clienteNombre: string;
    importeIncobrableCents: number;
    divisa: string;
    importeMonedaBaseCents: number;
    monedaBaseSnapshot: string;
    justificacion: string;
    version: number;
  } | null>;
  findDefaultApproverUserId(): Promise<string | null>;
}

export interface IOperationsScopePort {
  findApprovalAccessInfo(id: string): Promise<{ clienteId: string; solicitanteUsuarioId: string } | null>;
  findCommentEntityClientId(entidadTipo: EntidadComentario, entidadId: string): Promise<string | null>;
  findCommentAccessInfo(id: string): Promise<{
    clienteId: string;
    autorUsuarioId: string;
    tipo: TipoComentario;
  } | null>;
  findNotificationAccessInfo(id: string): Promise<{
    destinatarioUsuarioId: string | null;
    destinatarioTipo: DestinatarioNotificacion;
  } | null>;
}

export interface IOperationsRepository
  extends ICommandLogRepository,
    INotificationStore,
    IApprovalSyncStore,
    IOperationsScopePort {
  // Usuarios
  findUsersByIds(ids: readonly string[]): Promise<Map<string, OperationsUserInfo>>;
  findUserRefsByIds(ids: readonly string[]): Promise<Map<string, UserRef>>;
  findActiveUsersByEmails(emails: readonly string[]): Promise<OperationsUserInfo[]>;
  listActiveCorporateUsers(): Promise<OperationsUserInfo[]>;
  hasUserClientAccess(usuarioId: string, clienteId: string, effectiveDate: BusinessDate): Promise<boolean>;

  // Aprobaciones y Suplentes
  listApprovals(
    filter: {
      estado?: EstadoSolicitud;
      tipoOperacion?: TipoOperacionAprobacion;
      aprobadorId?: string;
      limit: number;
      offset: number;
    },
    scope: AccessScopeFilter,
    requesterOnlyOrScopeUserId: string | null,
  ): Promise<{ items: ApprovalRecord[]; total: number }>;
  findApprovalById(id: string): Promise<ApprovalRecord | null>;
  insertApproval(record: NewApprovalRecord): Promise<{ ok: boolean }>;
  resolveApprovalStrict(input: {
    id: string;
    expectedVersion: number;
    estado: 'APROBADA' | 'RECHAZADA' | 'CANCELADA';
    resueltoPorUsuarioId: string;
    comentariosResolucion: string | null;
    fechaResolucion: string;
    updatedAt: string;
  }): Promise<boolean>;
  finalizeApprovalAfterDelegate(input: {
    id: string;
    estado: 'APROBADA' | 'RECHAZADA';
    resueltoPorUsuarioId: string;
    comentariosResolucion: string | null;
    fechaResolucion: string;
    updatedAt: string;
  }): Promise<void>;
  reassignApproval(input: {
    id: string;
    expectedVersion: number;
    nuevoAprobadorUsuarioId: string | null;
    aprobadorOriginalUsuarioId: string | null;
    updatedAt: string;
  }): Promise<ApprovalRecord | null>;

  listDeputies(): Promise<ApprovalDeputyRecord[]>;
  findActiveDeputiesOnDate(today: BusinessDate): Promise<ApprovalDeputyRecord[]>;
  findDeputyById(id: string): Promise<ApprovalDeputyRecord | null>;
  insertDeputy(record: ApprovalDeputyRecord): Promise<void>;
  revokeDeputy(id: string, revocadoPorUsuarioId: string, now: UtcIsoString): Promise<boolean>;

  // Reglas de Alerta Corporativa
  listAlertRules(onlyActive?: boolean): Promise<AlertRuleRecord[]>;
  findAlertRuleById(id: string): Promise<AlertRuleRecord | null>;
  insertAlertRule(record: AlertRuleRecord): Promise<{ ok: boolean }>;
  updateAlertRule(input: {
    id: string;
    expectedVersion: number;
    changes: Partial<
      Pick<
        AlertRuleRecord,
        | 'nombre'
        | 'descripcion'
        | 'umbralValor'
        | 'parametrosJson'
        | 'prioridad'
        | 'canalDefecto'
        | 'destinatarioTipo'
        | 'activa'
      >
    >;
    updatedAt: string;
  }): Promise<AlertRuleRecord | null>;

  // Datos de lectura para evaluación de estrategias de alerta
  loadInvoiceDeviationSamples(): Promise<InvoiceDeviationSample[]>;
  loadUpcomingDueInvoiceSamples(): Promise<UpcomingDueInvoiceSample[]>;
  loadOperationalFailureSamples(): Promise<OperationalFailureSample[]>;

  // Notificaciones Internas y Preferencias
  listNotifications(filter: {
    usuarioId: string;
    canReadAdminInbox: boolean;
    bandeja: BandejaNotificaciones;
    tipo?: TipoNotificacion;
    prioridad?: PrioridadIncidencia;
    estado?: EstadoNotificacion;
    canal?: CanalNotificacion;
    limit: number;
    offset: number;
  }): Promise<{ items: NotificationRecord[]; total: number }>;
  findNotificationById(id: string): Promise<NotificationRecord | null>;
  updateNotificationState(input: {
    id: string;
    estado: EstadoNotificacion;
    leidaEn?: string;
    atendidaPorUsuarioId?: string;
    atendidaEn?: string;
    resueltaPorUsuarioId?: string;
    resueltaEn?: string;
    notasResolucion?: string | null;
    updatedAt: string;
  }): Promise<NotificationRecord | null>;
  getNotificationsSummaryData(
    usuarioId: string,
    canReadAdminInbox: boolean,
  ): Promise<{
    pendientesPropias: number;
    noLeidasPropias: number;
    requierenAccionPropias: number;
    pendientesAdministracion: number;
    resumenDiario: NotificationRecord[];
  }>;
  listUserPreferences(usuarioId: string): Promise<NotificationPreferenceRecord[]>;
  upsertUserPreferences(records: readonly NotificationPreferenceRecord[]): Promise<void>;

  // Comentarios Internos
  listComments(filter: {
    entidadTipo: EntidadComentario;
    entidadId: string;
    includeRestricted: boolean;
    limit: number;
    offset: number;
  }): Promise<{ items: CommentRecord[]; total: number }>;
  findCommentById(id: string): Promise<CommentRecord | null>;
  insertComment(record: CommentRecord): Promise<void>;
  updateComment(input: {
    id: string;
    expectedVersion: number;
    contenido: string;
    mencionesJson: string;
    editadoEn: string;
    updatedAt: string;
  }): Promise<CommentRecord | null>;

  // Lecturas agregadas de Mesa de Trabajo Diaria (FR-66)
  loadWorkbenchUpcomingInvoices(today: BusinessDate, horizonDays: number, scope: AccessScopeFilter): Promise<DailyWorkbenchInvoiceItem[]>;
  loadWorkbenchOverdueInvoices(today: BusinessDate, scope: AccessScopeFilter): Promise<DailyWorkbenchInvoiceItem[]>;
  loadWorkbenchDeliveryFailures(scope: AccessScopeFilter): Promise<DailyWorkbenchInvoiceItem[]>;
  loadWorkbenchPendingPayments(
    usuarioId: string,
    canReadAdminInbox: boolean,
    scope: AccessScopeFilter,
  ): Promise<DailyWorkbenchPaymentItem[]>;
  loadWorkbenchPendingReviews(today: BusinessDate, scope: AccessScopeFilter): Promise<DailyWorkbenchReviewItem[]>;
}
