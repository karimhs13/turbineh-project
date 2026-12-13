import { requiredPermissionForTransition } from '../../domain/clients/client-state';
import { clientsOutsideScope } from '../../domain/clients/contact-rules';
import { isForbiddenSelfApproval, RB07_MESSAGE } from '../../domain/subscriptions/proposal-rules';
import { isForbiddenInvoiceSelfApproval, RB07_INVOICE_MESSAGE } from '../../domain/billing/approval-rules';
import { CREDIT_NOTE_MESSAGES, isForbiddenCreditNoteSelfApproval } from '../../domain/billing/credit-note-rules';
import { BAD_DEBT_MESSAGES, isForbiddenBadDebtSelfApproval } from '../../domain/payments/bad-debt-rules';
import type { NormalizedPaymentEvent } from '../../domain/payments/payment-event-adapter';
import type { AccessControlService, AccessDecision } from '../../domain/security/access-control';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { PERMISOS, type PermisoCodigo, type RolNombre } from '../../domain/security/roles';
import { nowUtcIso, toBusinessDate, type BusinessDate } from '../../shared/datetime';
import { ForbiddenError, NotFoundError, ServiceUnavailableError } from '../../shared/errors';
import { basisPoints, cents } from '../../shared/money';
import type {
  BillingConfigPublic,
  CategoriaFacturaPublic,
  CategoriesListQuery,
  CentroCostePublic,
  ConceptoCatalogoPublic,
  ConceptsListQuery,
  CreateBillingCategoryRequest,
  CreateConceptRequest,
  CreateCostCenterRequest,
  CreateExchangeRateRequest,
  CreateSeriesRequest,
  DeactivateConceptRequest,
  ExchangeRatesListQuery,
  SerieNumeracionPublic,
  SeriesListQuery,
  StatusVersionRequest,
  TasaCambioPublic,
  UpdateBillingCategoryRequest,
  UpdateConceptRequest,
  UpdateCostCenterRequest,
  UpdateSeriesRequest,
} from '../../shared/schemas/billing-catalog';
import type {
  ApproveAndEmitCreditNoteRequest,
  ApproveCreditNoteResponse,
  CreateCreditNoteRequest,
  CreditNoteDetail,
  CreditNotesListQuery,
  CreditNotesListResponse,
  InvoiceCreditNotesResponse,
  RejectCreditNoteRequest,
} from '../../shared/schemas/credit-notes';
import type { DocumentDto } from '../../shared/schemas/documents';
import type {
  ApproveInvoice,
  CancelInvoice,
  CreateInvoiceRequest,
  EmissionPreviewDto,
  EmissionPreviewQuery,
  EmitInvoiceRequest,
  EmitInvoiceResponse,
  InvoiceDetail,
  InvoicesListQuery,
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
  QuoteVersionRequest,
  RejectQuoteRequest,
  UpdateQuoteRequest,
} from '../../shared/schemas/quotes';
import type { AuditListQuery, AuditListResponse } from '../../shared/schemas/audit';
import type { UserPublic } from '../../shared/schemas/auth';
import type {
  AssignClientRequest,
  ChangeClientStateRequest,
  ClientDetail,
  ClientMergeResult,
  ClientsListQuery,
  CreateClientRequest,
  DuplicateMatch,
  DuplicatesQuery,
  MergeClientsRequest,
  SetFavoriteRequest,
  UpdateClientRequest,
} from '../../shared/schemas/clients';
import type {
  ClientContactLink,
  ContactPublic,
  ContactsListQuery,
  ContactStatusChangeRequest,
  CreateContactRequest,
  LinkClientContactRequest,
  UpdateClientContactRequest,
  UpdateContactRequest,
} from '../../shared/schemas/contacts';
import type {
  CreateDelegationRequest,
  DelegationCandidate,
  DelegationPublic,
  DelegationsListQuery,
  RevokeDelegationRequest,
} from '../../shared/schemas/delegations';
import type {
  CreatePlanRequest,
  CreateTierInput,
  DeactivateTierRequest,
  DeprecatePlanRequest,
  PlansListQuery,
  PlanTarifarioPublic,
  TramoAnualPublic,
  UpdatePlanRequest,
  UpdateTierRequest,
} from '../../shared/schemas/plans';
import type {
  ActivateSubscriptionRequest,
  ApprovePriceProposalRequest,
  CancelSubscriptionRequest,
  CreatePriceProposalRequest,
  CreateSubscriptionRequest,
  EvaluateTierRequest,
  FinalizeSubscriptionRequest,
  PauseSubscriptionRequest,
  PriceProposalPublic,
  PriceProposalsListQuery,
  ProrationPreviewRequest,
  ProrrateoResultDto,
  RejectPriceProposalRequest,
  ResumeSubscriptionRequest,
  SubscriptionDetail,
  SubscriptionsListQuery,
  TierEvaluation,
  TierReviewsListQuery,
  UpdateSubscriptionRequest,
} from '../../shared/schemas/subscriptions';
import type { CreateTagRequest, TagPublic, TagRef, UpdateTagRequest } from '../../shared/schemas/tags';
import type {
  CreateUserRequest,
  UpdateUserRequest,
  UserStatusChangeRequest,
  UsersListQuery,
} from '../../shared/schemas/users';
import type { ClientsPage, IClientManagementService } from '../clients/client-service';
import type { ContactsPage, IContactManagementService } from '../clients/contact-service';
import type { DelegationsPage, IDelegationManagementService } from '../clients/delegation-service';
import type { AccessScopeFilter, ClientAccessInfo, IClientPortfolioResolver } from '../clients/ports';
import type { ITagManagementService } from '../clients/tag-service';
import type { IPlanManagementService } from '../subscriptions/plan-service';
import type { ISubscriptionScopeResolver } from '../subscriptions/ports';
import type { IPriceProposalService, PriceProposalsPage } from '../subscriptions/proposal-service';
import type { ISubscriptionManagementService, SubscriptionsPage, TierReviewsPage } from '../subscriptions/subscription-service';
import type { IDomainEventBus } from '../events/domain-event';
import type { IAuditQueryService } from './audit-query-service';
import type { Clock } from './ports';
import { actorToEventActor, type AuthenticatedActor, type RequestContext } from './types';
import type { IUserManagementService, UsersPage } from './user-management-service';
import type { ConceptsPage, ExchangeRatesPage, ICatalogManagementService } from '../billing/catalog-service';
import type { IBillingConfigRepository, IBillingScopeResolver } from '../billing/ports';
import type { IDocumentStorageService, StoredDocumentStream } from '../documents/ports';
import type { ICommunicationsScopeResolver } from '../communications/ports';
import type { IComunicacionesFacade } from '../facades/comunicaciones-facade';
import type { IBatchOrchestrationFacade } from '../facades/batch-orchestration-facade';
import type { IConciliacionFacade } from '../facades/conciliacion-facade';
import type { IPaymentScopeResolver } from '../payments/ports';
import type {
  ApproveBadDebtCaseInput,
  BadDebtCaseDto,
  BadDebtCasesListResponse,
  CreateBadDebtCaseInput,
  CreateIncidentInput,
  IncidentDto,
  IncidentsListResponse,
  IngestPaymentResponse,
  InvoicePaymentSummaryDto,
  ListBadDebtCasesQuery,
  ListIncidentsQuery,
  ListPaymentEventsQuery,
  ManualReconcilePaymentInput,
  PaymentEventDetailDto,
  PaymentEventsListResponse,
  RejectBadDebtCaseInput,
  ResolveIncidentInput,
  RevertReconciliationInput,
  RevertReconciliationResponse,
  ToggleIncidentRemindersPauseInput,
  UpdateIncidentInput,
} from '../../shared/schemas/payments';
import type {
  BatchPreviewResponse,
  BatchRunResponse,
  BatchTaskDetailResponse,
  BatchTasksListResponse,
  GetBatchTaskQuery,
  ListBatchTasksQuery,
  PreviewBatchTaskRequest,
  ResumeBatchTaskRequest,
  RunBatchTaskRequest,
  SystemHealthPanelResponse,
} from '../../shared/schemas/batch';
import type {
  BusinessDayCheckResult,
  CalendarDetail,
  CalendarSummary,
  CreateCalendarRequest,
  CreateHolidayRequest,
  HolidayPublic,
  ListCalendarsQuery,
  UpdateCalendarRequest,
} from '../../shared/schemas/calendar';
import type {
  CommunicationControlPublic,
  DeliveriesListResponse,
  DeliveryDetail,
  InvoiceDeliveriesResponse,
  ListDeliveriesQuery,
  PauseRemindersRequest,
  ResumeRemindersRequest,
  RetryDeliveryRequest,
  RetryDeliveryResponse,
  SendInvoiceDeliveryRequest,
  SendInvoiceDeliveryResponse,
} from '../../shared/schemas/communications';
import type {
  CreateTemplateRequest,
  ListTemplatesQuery,
  PreviewTemplateRequest,
  RestoreTemplateVersionRequest,
  TemplateDetail,
  TemplatePreviewResponse,
  TemplatesListResponse,
  TestSendTemplateRequest,
  UpdateTemplateRequest,
} from '../../shared/schemas/templates';

/** Lector diferido del archivo subido: solo se invoca tras autorizar al actor. */
export type AttachmentFileReader = () => Promise<{ nombreOriginal: string; declaredMimeType: string; bytes: ArrayBuffer }>;
import type { IdempotentResult, IFacturacionFacade, InvoicesPage, QuotesPage } from '../facades/facturacion-facade';
import type {
  ApprovalReassignResponse,
  ApprovalResolveResponse,
  IOperativaDiariaFacade,
  UndoCommandResponse,
} from '../facades/operativa-diaria-facade';
import type { IOperationsScopePort } from '../operations/ports';
import type {
  AlertEvaluationResponse,
  AlertPreviewResponse,
  AlertRuleDto,
  ApprovalDeputyDto,
  ApprovalDto,
  ApprovalsListResponse,
  ApproveApprovalInput,
  CommandExecutionDto,
  CommandResultDto,
  CommentDto,
  CommentsListResponse,
  CreateAlertRuleInput,
  CreateApprovalInput,
  CreateCommentInput,
  CreateDeputyInput,
  DailyWorkbenchQuery,
  DailyWorkbenchResponse,
  EvaluateAlertsInput,
  ListApprovalsQuery,
  ListCommentsQuery,
  ListNotificationsQuery,
  NotificationDto,
  NotificationPreferenceDto,
  NotificationsListResponse,
  NotificationsSummaryResponse,
  PauseRemindersCommandInput,
  PreviewAlertRuleInput,
  ReassignApprovalInput,
  RejectApprovalInput,
  UndoCommandInput,
  UpdateAlertRuleInput,
  UpdateCommentInput,
  UpdateNotificationPreferencesInput,
  UpdateNotificationStateInput,
} from '../../shared/schemas/operations';
import type {
  CleanupTempReportsRequest,
  CleanupTempReportsResponse,
  CreateObjectiveRequest,
  CreateSavedReportViewRequest,
  DashboardDrilldownQuery,
  DashboardDrilldownResponse,
  DashboardQuery,
  DashboardResponse,
  ExportReportRequest,
  GlobalSearchQuery,
  GlobalSearchResponse,
  ListObjectivesQuery,
  ListTempReportsQuery,
  ObjectiveHistoryResponse,
  ObjectiveProgressDto,
  ObjectivesListResponse,
  SavedReportViewDto,
  SavedReportViewsListResponse,
  TempReportDto,
  TempReportsListResponse,
  ToggleObjectiveRequest,
  UpdateObjectiveRequest,
  UpdateSavedReportViewRequest,
} from '../../shared/schemas/reporting';
import type { DownloadedTempReport, IReportingFacade } from '../facades/reporting-facade';
import type { ReportingScope } from '../reporting/ports';
import type { IGobiernoFacade } from '../facades/gobierno-facade';
import type {
  AccountingPeriodDetailResponse,
  AccountingPeriodDto,
  AccountingPeriodsListResponse,
  ApiClientDto,
  ApiClientsListResponse,
  BackupsListResponse,
  ClientsCsvCommitRequest,
  ClientsCsvCommitResponse,
  ClientsCsvPreviewRequest,
  ClientsCsvPreviewResponse,
  CloseAccountingPeriodRequest,
  CreateAccountingPeriodRequest,
  CreateApiClientRequest,
  CreateApiClientResponse,
  CreateGdprRequest,
  EmitterConfigResponse,
  ExecuteGdprRequest,
  GdprImpactAnalysisDto,
  GdprRequestDto,
  GdprRequestsListResponse,
  GenerateGestoriaPackageRequest,
  GestoriaPackageDto,
  GestoriaPackagesListResponse,
  ImportBatchesListResponse,
  ImportMigratedInvoiceRequest,
  ImportMigratedInvoiceResponse,
  ListAccountingPeriodsQuery,
  ListGdprRequestsQuery,
  ListGestoriaPackagesQuery,
  ListImportBatchesQuery,
  RejectGdprRequest,
  ReopenAccountingPeriodRequest,
  RevokeApiClientRequest,
  RunBackupRequest,
  RunBackupResponse,
  UpdateEmitterConfigRequest,
  VerifyBackupRestoreResponse,
} from '../../shared/schemas/governance';

/** Resuelve el rol actual de un usuario objetivo (para la protección anti-escalada). */
export interface ITargetRoleResolver {
  findRolById(id: string): Promise<RolNombre | null>;
}

export interface AuthorizationProxyDeps {
  users: IUserManagementService;
  audit: IAuditQueryService;
  accessControl: AccessControlService;
  eventBus: IDomainEventBus;
  targetRoles: ITargetRoleResolver;
  clock?: Clock;
  /* SLICE-03 (opcionales para mantener compatibilidad con los dobles de prueba de SLICE-02). */
  clients?: IClientManagementService;
  contacts?: IContactManagementService;
  tags?: ITagManagementService;
  delegations?: IDelegationManagementService;
  portfolioResolver?: IClientPortfolioResolver;
  /* SLICE-04 — Módulo 3 (opcionales por la misma razón). */
  plans?: IPlanManagementService;
  subscriptions?: ISubscriptionManagementService;
  proposals?: IPriceProposalService;
  subscriptionScope?: ISubscriptionScopeResolver;
  /* SLICE-05 — Módulo 4 (opcionales por la misma razón). */
  catalog?: ICatalogManagementService;
  billing?: IFacturacionFacade;
  billingScope?: IBillingScopeResolver;
  billingConfig?: IBillingConfigRepository;
  /* SLICE-06 — Documentos privados en R2 (SecureDocumentProxy). */
  documentStorage?: IDocumentStorageService;
  /* SLICE-07 — Comunicaciones, Calendario Laboral y Plantillas. */
  communications?: IComunicacionesFacade;
  communicationsScope?: ICommunicationsScopeResolver;
  /* SLICE-08 — Automatización Batch Idempotente y Panel de Salud Operativo. */
  batch?: IBatchOrchestrationFacade;
  /* SLICE-09 — Pagos, Conciliación, Discrepancias, Incidencias e Incobrables. */
  payments?: IConciliacionFacade;
  paymentsScope?: IPaymentScopeResolver;
  /* SLICE-10 — Mesa de Trabajo Diaria, Aprobaciones, Comandos, Alertas, Notificaciones y Comentarios. */
  operations?: IOperativaDiariaFacade;
  operationsScope?: IOperationsScopePort;
  /* SLICE-11 — Dashboard Financiero, Objetivos, Informes (CSV/PDF) y Búsqueda Global. */
  reporting?: IReportingFacade;
  /* SLICE-12 — Gobierno, Periodos Contables, Gestoría, Importaciones, RGPD, Backups y API Externa. */
  governance?: IGobiernoFacade;
}

type DeniedDecision = Extract<AccessDecision, { allowed: false }>;

const DENIED_MESSAGES: Readonly<Partial<Record<PermisoCodigo, string>>> = {
  [PERMISOS.USERS_READ]: 'No tiene permisos para consultar usuarios.',
  [PERMISOS.USERS_CREATE]: 'No tiene permisos para crear usuarios.',
  [PERMISOS.USERS_UPDATE]: 'No tiene permisos para modificar usuarios.',
  [PERMISOS.USERS_DEACTIVATE]: 'No tiene permisos para desactivar o reactivar usuarios.',
  [PERMISOS.USERS_MANAGE_SUPERADMIN]: 'Solo un Superadministrador puede gestionar cuentas de Superadministrador.',
  [PERMISOS.AUDIT_READ]: 'No tiene permisos para consultar el registro de auditoría.',
  [PERMISOS.CLIENTS_READ]: 'No tiene permisos para consultar clientes.',
  [PERMISOS.CLIENTS_CREATE]: 'No tiene permisos para crear clientes.',
  [PERMISOS.CLIENTS_UPDATE]: 'No tiene permisos para modificar clientes.',
  [PERMISOS.CLIENTS_UPDATE_ALL]: 'Esta operación requiere un Administrador.',
  [PERMISOS.CLIENTS_ASSIGN]: 'Solo un Administrador puede asignar la cartera de un cliente a otro usuario.',
  [PERMISOS.CLIENTS_MERGE]: 'Solo un Administrador puede fusionar clientes duplicados.',
  [PERMISOS.CLIENTS_CONTACTS_MANAGE]: 'No tiene permisos para gestionar contactos.',
  [PERMISOS.CLIENTS_TAGS_READ]: 'No tiene permisos para consultar etiquetas operativas.',
  [PERMISOS.CLIENTS_TAGS_ASSIGN]: 'No tiene permisos para asignar etiquetas operativas.',
  [PERMISOS.CLIENTS_TAGS_MANAGE]: 'Solo un Administrador puede gestionar el catálogo de etiquetas operativas.',
  [PERMISOS.DELEGATIONS_READ_OWN]: 'No tiene permisos para consultar delegaciones.',
  [PERMISOS.DELEGATIONS_CREATE_OWN]: 'No tiene permisos para crear delegaciones.',
  [PERMISOS.DELEGATIONS_REVOKE_OWN]: 'No tiene permisos para revocar delegaciones.',
  [PERMISOS.DELEGATIONS_MANAGE_ALL]: 'Solo un Administrador puede gestionar delegaciones de otros usuarios.',
  [PERMISOS.PLANS_READ]: 'No tiene permisos para consultar el catálogo de planes tarifarios.',
  [PERMISOS.PLANS_MANAGE]: 'Solo un Superadministrador puede gestionar planes tarifarios y tramos anuales.',
  [PERMISOS.SUBSCRIPTIONS_READ]: 'No tiene permisos para consultar suscripciones.',
  [PERMISOS.SUBSCRIPTIONS_CREATE]: 'No tiene permisos para crear suscripciones.',
  [PERMISOS.SUBSCRIPTIONS_UPDATE]: 'No tiene permisos para modificar suscripciones.',
  [PERMISOS.SUBSCRIPTIONS_UPDATE_ALL]: 'Solo un Administrador puede finalizar suscripciones.',
  [PERMISOS.SUBSCRIPTIONS_PROPOSALS_CREATE]: 'No tiene permisos para crear propuestas de ajuste de tarifa.',
  [PERMISOS.SUBSCRIPTIONS_PROPOSALS_APPROVE]: 'Solo un Administrador puede aprobar o rechazar propuestas de ajuste de tarifa.',
  [PERMISOS.INVOICES_READ]: 'No tiene permisos para consultar facturas.',
  [PERMISOS.INVOICES_CREATE]: 'No tiene permisos para crear facturas.',
  [PERMISOS.INVOICES_UPDATE]: 'No tiene permisos para modificar facturas.',
  [PERMISOS.INVOICES_EMIT]: 'No tiene permisos para emitir facturas.',
  [PERMISOS.INVOICES_APPROVE]: 'Solo un Administrador puede aprobar o rechazar la emisión de facturas.',
  [PERMISOS.QUOTES_READ]: 'No tiene permisos para consultar presupuestos.',
  [PERMISOS.QUOTES_CREATE]: 'No tiene permisos para crear presupuestos.',
  [PERMISOS.QUOTES_UPDATE]: 'No tiene permisos para modificar presupuestos.',
  [PERMISOS.CATALOG_READ]: 'No tiene permisos para consultar el catálogo de conceptos.',
  [PERMISOS.CATALOG_MANAGE]: 'Solo un Administrador puede gestionar el catálogo de conceptos.',
  [PERMISOS.GOVERNANCE_CONFIG_READ]: 'Solo un Administrador o Superadministrador puede consultar la configuración global del emisor.',
  [PERMISOS.GOVERNANCE_CONFIG_MANAGE]: 'Solo un Superadministrador puede modificar la configuración global del emisor.',
  [PERMISOS.PERIODS_READ]: 'Solo un Administrador puede consultar los periodos contables.',
  [PERMISOS.PERIODS_CLOSE]: 'Solo un Administrador puede crear o cerrar periodos contables.',
  [PERMISOS.PERIODS_REOPEN]: 'Solo un Superadministrador puede reabrir periodos contables cerrados (RB-08).',
  [PERMISOS.GESTORIA_MANAGE]: 'Solo un Administrador puede generar o descargar paquetes para gestoría.',
  [PERMISOS.IMPORTS_CLIENTS]: 'Solo un Administrador puede importar clientes por CSV.',
  [PERMISOS.IMPORTS_MIGRATED_INVOICES]: 'Solo un Administrador puede importar facturas históricas migradas.',
  [PERMISOS.GDPR_REQUEST]: 'No tiene permisos para registrar o consultar solicitudes RGPD.',
  [PERMISOS.GDPR_MANAGE]: 'Solo un Administrador puede evaluar impacto, ejecutar o rechazar solicitudes RGPD.',
  [PERMISOS.BACKUPS_MANAGE]: 'Solo un Superadministrador puede gestionar copias de seguridad y restauración.',
  [PERMISOS.API_CLIENTS_MANAGE]: 'Solo un Superadministrador puede gestionar claves de API externa.',
  [PERMISOS.BILLING_CATEGORIES_READ]: 'No tiene permisos para consultar las categorías de factura.',
  [PERMISOS.BILLING_CATEGORIES_MANAGE]: 'Solo un Administrador puede gestionar las categorías de factura.',
  [PERMISOS.EXCHANGE_RATES_READ]: 'No tiene permisos para consultar las tasas de cambio.',
  [PERMISOS.EXCHANGE_RATES_MANAGE]: 'Solo un Administrador puede registrar tasas de cambio.',
  [PERMISOS.BILLING_SERIES_READ]: 'No tiene permisos para consultar las series de numeración.',
  [PERMISOS.BILLING_SERIES_MANAGE]: 'Solo un Superadministrador puede crear o activar series de numeración.',
  [PERMISOS.DOCUMENTS_READ]: 'No tiene permisos para consultar o descargar documentos.',
  [PERMISOS.DOCUMENTS_UPLOAD]: 'No tiene permisos para subir documentos adjuntos.',
  [PERMISOS.DOCUMENTS_DELETE]: 'No tiene permisos para eliminar documentos adjuntos.',
  [PERMISOS.CREDIT_NOTES_READ]: 'No tiene permisos para consultar facturas rectificativas.',
  [PERMISOS.CREDIT_NOTES_READ_ALL]: 'No tiene permisos para consultar todas las facturas rectificativas.',
  [PERMISOS.CREDIT_NOTES_REQUEST]: 'No tiene permisos para solicitar facturas rectificativas.',
  [PERMISOS.CREDIT_NOTES_APPROVE]: 'Solo un Administrador puede aprobar, emitir o rechazar facturas rectificativas.',
  [PERMISOS.CALENDAR_READ]: 'No tiene permisos para consultar el calendario laboral.',
  [PERMISOS.CALENDAR_MANAGE]: 'Solo un Administrador puede gestionar el calendario laboral y sus festivos.',
  [PERMISOS.TEMPLATES_READ]: 'No tiene permisos para consultar o previsualizar plantillas de notificación.',
  [PERMISOS.TEMPLATES_MANAGE]: 'Solo un Administrador puede crear, editar, versionar o probar plantillas de notificación.',
  [PERMISOS.COMMUNICATIONS_READ]: 'No tiene permisos para consultar comunicaciones.',
  [PERMISOS.COMMUNICATIONS_READ_ALL]: 'Solo un Administrador puede acceder a la observabilidad global de envíos.',
  [PERMISOS.COMMUNICATIONS_SEND]: 'No tiene permisos para enviar facturas.',
  [PERMISOS.COMMUNICATIONS_RETRY]: 'No tiene permisos para reintentar envíos.',
  [PERMISOS.COMMUNICATIONS_PAUSE_REMINDERS]: 'Solo un Administrador puede pausar o reanudar los recordatorios de una factura.',
  [PERMISOS.BATCH_READ]: 'Solo un Administrador puede consultar el registro de tareas automáticas.',
  [PERMISOS.BATCH_EXECUTE]: 'Solo un Administrador puede previsualizar, ejecutar o reanudar tareas automáticas.',
  [PERMISOS.SYSTEM_HEALTH_DETAILED]: 'Solo un Administrador puede consultar el panel de salud operativo del sistema.',
  [PERMISOS.PAYMENTS_INGEST]: 'Solo un Administrador puede inyectar o simular eventos de cobro.',
  [PERMISOS.PAYMENTS_READ]: 'No tiene permisos para consultar movimientos de cobro.',
  [PERMISOS.PAYMENTS_READ_ALL]: 'Solo un Administrador puede acceder a todos los cobros y a la bandeja de administración (Q-09).',
  [PERMISOS.PAYMENTS_RECONCILE]: 'No tiene permisos para conciliar movimientos de cobro.',
  [PERMISOS.PAYMENTS_REVERT]: 'Solo un Administrador puede revertir o desvincular una conciliación de pago (NFR-39).',
  [PERMISOS.INCIDENTS_READ]: 'No tiene permisos para consultar incidencias de facturación.',
  [PERMISOS.INCIDENTS_READ_ALL]: 'Solo un Administrador puede consultar todas las incidencias de facturación.',
  [PERMISOS.INCIDENTS_MANAGE]: 'No tiene permisos para gestionar incidencias de facturación.',
  [PERMISOS.INCIDENTS_MANAGE_ALL]: 'Solo un Administrador puede gestionar incidencias fuera de su cartera.',
  [PERMISOS.BAD_DEBT_READ]: 'No tiene permisos para consultar expedientes de deuda incobrable.',
  [PERMISOS.BAD_DEBT_READ_ALL]: 'Solo un Administrador puede consultar todos los expedientes de deuda incobrable.',
  [PERMISOS.BAD_DEBT_REQUEST]: 'No tiene permisos para solicitar expedientes de deuda incobrable.',
  [PERMISOS.BAD_DEBT_APPROVE]: 'Solo un Administrador puede aprobar o rechazar expedientes de deuda incobrable (FR-62).',
  [PERMISOS.WORKBENCH_READ]: 'No tiene permisos para acceder a la Mesa de Trabajo Diaria.',
  [PERMISOS.APPROVALS_READ]: 'No tiene permisos para consultar solicitudes de aprobación.',
  [PERMISOS.APPROVALS_READ_ALL]: 'Solo un Administrador puede consultar todas las solicitudes de aprobación.',
  [PERMISOS.APPROVALS_CREATE]: 'No tiene permisos para crear solicitudes de aprobación.',
  [PERMISOS.APPROVALS_RESOLVE]: 'Solo un Administrador puede aprobar o rechazar solicitudes de aprobación.',
  [PERMISOS.APPROVALS_REASSIGN]: 'Solo un Administrador puede reasignar aprobaciones o designar suplentes (FR-34).',
  [PERMISOS.COMMANDS_UNDO]: 'Solo un Administrador puede deshacer comandos operativos (FR-42).',
  [PERMISOS.ALERT_RULES_READ]: 'Solo un Administrador puede consultar las reglas de alerta corporativa (FR-26).',
  [PERMISOS.ALERT_RULES_MANAGE]: 'Solo un Administrador puede configurar, previsualizar o evaluar reglas de alerta corporativa (FR-26, FR-79).',
  [PERMISOS.NOTIFICATIONS_READ]: 'No tiene permisos para consultar notificaciones internas.',
  [PERMISOS.NOTIFICATIONS_MANAGE]: 'No tiene permisos para gestionar notificaciones o preferencias personales.',
  [PERMISOS.NOTIFICATIONS_READ_ADMIN]: 'Solo un Administrador puede acceder a la bandeja de administración (Q-09).',
  [PERMISOS.COMMENTS_READ]: 'No tiene permisos para consultar comentarios internos.',
  [PERMISOS.COMMENTS_READ_RESTRICTED]: 'Solo un Administrador puede ver notas internas restringidas (FR-39).',
  [PERMISOS.COMMENTS_CREATE]: 'No tiene permisos para publicar comentarios internos.',
  [PERMISOS.COMMENTS_CREATE_RESTRICTED]: 'Solo un Administrador puede crear o editar notas internas restringidas (FR-39).',
  [PERMISOS.DASHBOARD_READ]: 'No tiene permisos para consultar el Dashboard Financiero.',
  [PERMISOS.DASHBOARD_READ_ALL]: 'Solo un Administrador puede consultar el alcance global del Dashboard Financiero.',
  [PERMISOS.OBJECTIVES_READ]: 'No tiene permisos para consultar los objetivos financieros.',
  [PERMISOS.OBJECTIVES_MANAGE]: 'Solo un Administrador puede crear, editar o desactivar objetivos financieros (FR-24).',
  [PERMISOS.REPORTS_READ]: 'No tiene permisos para consultar informes.',
  [PERMISOS.REPORTS_READ_ALL]: 'Solo un Administrador puede consultar o descargar informes generados por otros usuarios (FR-77, NFR-42).',
  [PERMISOS.REPORTS_EXPORT]: 'No tiene permisos para exportar informes.',
  [PERMISOS.REPORTS_VIEWS_MANAGE]: 'No tiene permisos para gestionar vistas guardadas de informes.',
  [PERMISOS.REPORTS_CLEANUP]: 'Solo un Administrador puede ejecutar la limpieza manual de informes temporales (NFR-26).',
  [PERMISOS.SEARCH_GLOBAL]: 'No tiene permisos para usar la búsqueda global.',
};

export const OUT_OF_SCOPE_MESSAGE = 'No tiene acceso a este cliente: no pertenece a su cartera ni a una delegación temporal vigente.';
export const SHARED_CONTACT_MESSAGE =
  'Este contacto también representa a empresas de otra cartera: solo un Administrador puede editar sus datos globales. Puede editar su vínculo con sus propios clientes.';

/**
 * Patrón **Proxy** de protección (NFR-45). Única puerta de entrada a los servicios reales de usuarios,
 * auditoría, clientes, contactos, etiquetas, delegaciones, planes, suscripciones, propuestas de ajuste, catálogo de
 * facturación, centros de coste, presupuestos y facturas. Antes de delegar:
 *  1. consulta `AccessControlService` con el permiso de rol requerido;
 *  2. en operaciones sobre un cliente concreto, si el actor no tiene alcance global, resuelve la cartera
 *     asignada y las delegaciones temporales **directas** vigentes (`canAccessClient`);
 *  3. en listados inyecta un `AccessScopeFilter` obligatorio para que ninguna consulta olvide la cartera;
 *  4. ante cualquier denegación publica `AUTHZ_DENIED` en el `DomainEventBus` y lanza `ForbiddenError`
 *     **sin invocar** al servicio real.
 */
export class AuthorizationServiceProxy implements IUserManagementService, IAuditQueryService {
  private readonly clock: Clock;

  constructor(private readonly deps: AuthorizationProxyDeps) {
    this.clock = deps.clock ?? (() => new Date());
  }

  private today(): BusinessDate {
    return toBusinessDate(nowUtcIso(this.clock));
  }

  private need<T>(service: T | undefined, name: string): T {
    if (service === undefined) throw new Error(`AuthorizationServiceProxy: dependencia «${name}» no configurada.`);
    return service;
  }

  private async deny(
    actor: AuthenticatedActor,
    decision: DeniedDecision,
    operacion: string,
    entidadAfectada: string,
    entidadId: string | null,
    ctx: RequestContext | null,
    options: { message?: string; auditExtra?: Record<string, unknown>; details?: Record<string, unknown> } = {},
  ): Promise<never> {
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.AUTHZ_DENIED,
      occurredAt: nowUtcIso(this.clock),
      actor: actorToEventActor(actor),
      entity: { tipo: entidadAfectada, id: entidadId },
      after: { permisoRequerido: decision.permisoRequerido, operacion, ...options.auditExtra },
      motivo: decision.reason,
      context: { requestId: ctx?.requestId ?? null, ipOrigen: ctx?.ipOrigen ?? null },
    });
    throw new ForbiddenError(
      options.message ?? DENIED_MESSAGES[decision.permisoRequerido] ?? 'No tiene permisos para realizar esta operación.',
      { details: { permisoRequerido: decision.permisoRequerido, ...options.details } },
    );
  }

  private async require(
    actor: AuthenticatedActor,
    permiso: PermisoCodigo,
    operacion: string,
    entidadAfectada: string,
    entidadId: string | null,
    ctx: RequestContext | null,
  ): Promise<void> {
    const decision = this.deps.accessControl.can(actor, permiso, { entidad: entidadAfectada, ...(entidadId ? { entidadId } : {}) });
    if (!decision.allowed) {
      await this.deny(actor, decision, operacion, entidadAfectada, entidadId, ctx);
    }
  }

  private has(actor: AuthenticatedActor, permiso: PermisoCodigo): boolean {
    return this.deps.accessControl.can(actor, permiso).allowed;
  }

  /** Anti-escalada: si alguno de los roles implicados es SUPERADMINISTRADOR exige `users.manage_superadmin`. */
  private async requireSuperadminGuard(
    actor: AuthenticatedActor,
    rolesImplicados: ReadonlyArray<RolNombre | null | undefined>,
    operacion: string,
    entidadId: string | null,
    ctx: RequestContext | null,
  ): Promise<void> {
    if (!rolesImplicados.includes('SUPERADMINISTRADOR')) return;
    const decision = this.deps.accessControl.canManageTargetRole(actor, 'SUPERADMINISTRADOR');
    if (!decision.allowed) {
      await this.deny(actor, decision, operacion, AUDIT_ENTITIES.USUARIO, entidadId, ctx);
    }
  }

  /** Filtro de alcance obligatorio para listados (NFR-45). */
  private scopeFor(actor: AuthenticatedActor, globalPermission: PermisoCodigo): AccessScopeFilter {
    return this.has(actor, globalPermission) ? { mode: 'ALL' } : { mode: 'SCOPED', userId: actor.id, effectiveDate: this.today() };
  }

  /**
   * Control de cartera sobre un cliente concreto. Con permiso global no consulta nada y devuelve `null`;
   * en otro caso resuelve titular + delegaciones (404 si no existe, sin `AUTHZ_DENIED`) y deniega si
   * `canAccessClient` no concede acceso.
   */
  private async requireClientAccess(
    actor: AuthenticatedActor,
    clienteId: string,
    permiso: PermisoCodigo,
    globalPermission: PermisoCodigo,
    operacion: string,
    ctx: RequestContext | null,
  ): Promise<ClientAccessInfo | null> {
    await this.require(actor, permiso, operacion, AUDIT_ENTITIES.CLIENTE, clienteId, ctx);
    if (this.has(actor, globalPermission)) return null;
    const resolver = this.need(this.deps.portfolioResolver, 'portfolioResolver');
    const info = await resolver.resolveClientAccess(actor.id, clienteId);
    if (info === null) throw new NotFoundError('El cliente solicitado no existe.');
    const decision = this.deps.accessControl.canAccessClient(actor, {
      clienteId,
      assignedUserId: info.assignedUserId,
      delegations: info.delegations,
      today: this.today(),
      globalPermission,
    });
    if (!decision.allowed) {
      await this.deny(
        actor,
        { allowed: false, permisoRequerido: permiso, reason: decision.reason },
        operacion,
        AUDIT_ENTITIES.CLIENTE,
        clienteId,
        ctx,
        { message: OUT_OF_SCOPE_MESSAGE, auditExtra: { clienteId } },
      );
    }
    return info;
  }

  /**
   * Control de cartera sobre un recurso del Módulo 3 que pertenece a un cliente (suscripción o propuesta).
   * Con permiso global no consulta nada; en otro caso resuelve el cliente propietario (404 si el recurso no
   * existe) y aplica `canAccessClient` con titular + delegaciones vigentes (403 + `AUTHZ_DENIED` si no).
   */
  private async requireOwnedResourceAccess(
    actor: AuthenticatedActor,
    resource: { entidad: string; id: string; notFoundMessage: string; resolveClienteId: () => Promise<string | null> },
    permiso: PermisoCodigo,
    globalPermission: PermisoCodigo,
    operacion: string,
    ctx: RequestContext | null,
  ): Promise<void> {
    await this.require(actor, permiso, operacion, resource.entidad, resource.id, ctx);
    if (this.has(actor, globalPermission)) return;
    const clienteId = await resource.resolveClienteId();
    if (clienteId === null) throw new NotFoundError(resource.notFoundMessage);
    const info = await this.need(this.deps.portfolioResolver, 'portfolioResolver').resolveClientAccess(actor.id, clienteId);
    if (info === null) throw new NotFoundError('El cliente solicitado no existe.');
    const decision = this.deps.accessControl.canAccessClient(actor, {
      clienteId,
      assignedUserId: info.assignedUserId,
      delegations: info.delegations,
      today: this.today(),
      globalPermission,
    });
    if (!decision.allowed) {
      await this.deny(
        actor,
        { allowed: false, permisoRequerido: permiso, reason: decision.reason },
        operacion,
        resource.entidad,
        resource.id,
        ctx,
        { message: OUT_OF_SCOPE_MESSAGE, auditExtra: { clienteId } },
      );
    }
  }

  private requireSubscriptionAccess(
    actor: AuthenticatedActor,
    subscriptionId: string,
    permiso: PermisoCodigo,
    globalPermission: PermisoCodigo,
    operacion: string,
    ctx: RequestContext | null,
  ): Promise<void> {
    const resolver = this.need(this.deps.subscriptionScope, 'subscriptionScope');
    return this.requireOwnedResourceAccess(
      actor,
      {
        entidad: AUDIT_ENTITIES.SUSCRIPCION,
        id: subscriptionId,
        notFoundMessage: 'La suscripción solicitada no existe.',
        resolveClienteId: () => resolver.findSubscriptionClientId(subscriptionId),
      },
      permiso,
      globalPermission,
      operacion,
      ctx,
    );
  }

  /** Anti-fuga: un actor sin alcance global no edita datos globales de contactos compartidos con otras carteras. */
  private async requireContactEditable(actor: AuthenticatedActor, contactId: string, operacion: string, ctx: RequestContext): Promise<void> {
    await this.require(actor, PERMISOS.CLIENTS_CONTACTS_MANAGE, operacion, AUDIT_ENTITIES.PERSONA_CONTACTO, contactId, ctx);
    if (this.has(actor, PERMISOS.CLIENTS_UPDATE_ALL)) return;
    const resolver = this.need(this.deps.portfolioResolver, 'portfolioResolver');
    const linked = await resolver.findContactLinkedClients(contactId);
    if (linked === null) throw new NotFoundError('La persona de contacto solicitada no existe.');
    const delegations = await resolver.findActiveDelegationsForReceptor(actor.id);
    const today = this.today();
    const owners = new Map(linked.map((l) => [l.clienteId, l.assignedUserId]));
    const outside = clientsOutsideScope(
      linked.map((l) => l.clienteId),
      (clienteId) =>
        this.deps.accessControl.canAccessClient(actor, {
          clienteId,
          assignedUserId: owners.get(clienteId) ?? null,
          delegations,
          today,
          globalPermission: PERMISOS.CLIENTS_UPDATE_ALL,
        }).allowed,
    );
    if (outside.length > 0) {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.CLIENTS_UPDATE_ALL,
          reason: 'La persona de contacto está vinculada a clientes fuera de la cartera del actor.',
        },
        operacion,
        AUDIT_ENTITIES.PERSONA_CONTACTO,
        contactId,
        ctx,
        { message: SHARED_CONTACT_MESSAGE, auditExtra: { clientesFueraDeAlcance: outside } },
      );
    }
  }

  /* ----------------------------------- IUserManagementService ----------------------------------- */

  async listUsers(actor: AuthenticatedActor, query: UsersListQuery, ctx: RequestContext | null = null): Promise<UsersPage> {
    await this.require(actor, PERMISOS.USERS_READ, 'users.list', AUDIT_ENTITIES.USUARIO, null, ctx);
    return this.deps.users.listUsers(actor, query);
  }

  async getUser(actor: AuthenticatedActor, id: string, ctx: RequestContext | null = null): Promise<UserPublic> {
    await this.require(actor, PERMISOS.USERS_READ, 'users.get', AUDIT_ENTITIES.USUARIO, id, ctx);
    return this.deps.users.getUser(actor, id);
  }

  async createUser(actor: AuthenticatedActor, input: CreateUserRequest, ctx: RequestContext): Promise<UserPublic> {
    await this.require(actor, PERMISOS.USERS_CREATE, 'users.create', AUDIT_ENTITIES.USUARIO, null, ctx);
    await this.requireSuperadminGuard(actor, [input.rol], 'users.create', null, ctx);
    return this.deps.users.createUser(actor, input, ctx);
  }

  async updateUser(actor: AuthenticatedActor, id: string, input: UpdateUserRequest, ctx: RequestContext): Promise<UserPublic> {
    await this.require(actor, PERMISOS.USERS_UPDATE, 'users.update', AUDIT_ENTITIES.USUARIO, id, ctx);
    const currentRol = await this.deps.targetRoles.findRolById(id);
    await this.requireSuperadminGuard(actor, [currentRol, input.rol], 'users.update', id, ctx);
    return this.deps.users.updateUser(actor, id, input, ctx);
  }

  async deactivateUser(
    actor: AuthenticatedActor,
    id: string,
    input: UserStatusChangeRequest,
    ctx: RequestContext,
  ): Promise<UserPublic> {
    await this.require(actor, PERMISOS.USERS_DEACTIVATE, 'users.deactivate', AUDIT_ENTITIES.USUARIO, id, ctx);
    await this.requireSuperadminGuard(actor, [await this.deps.targetRoles.findRolById(id)], 'users.deactivate', id, ctx);
    return this.deps.users.deactivateUser(actor, id, input, ctx);
  }

  async reactivateUser(
    actor: AuthenticatedActor,
    id: string,
    input: UserStatusChangeRequest,
    ctx: RequestContext,
  ): Promise<UserPublic> {
    await this.require(actor, PERMISOS.USERS_DEACTIVATE, 'users.reactivate', AUDIT_ENTITIES.USUARIO, id, ctx);
    await this.requireSuperadminGuard(actor, [await this.deps.targetRoles.findRolById(id)], 'users.reactivate', id, ctx);
    return this.deps.users.reactivateUser(actor, id, input, ctx);
  }

  /* ------------------------------------- IAuditQueryService ------------------------------------- */

  async listAudit(actor: AuthenticatedActor, query: AuditListQuery, ctx: RequestContext | null = null): Promise<AuditListResponse> {
    await this.require(actor, PERMISOS.AUDIT_READ, 'audit.list', 'RegistroAuditoria', null, ctx);
    return this.deps.audit.listAudit(actor, query);
  }

  /* ------------------------------------------- Clientes ------------------------------------------- */

  async listClients(actor: AuthenticatedActor, query: ClientsListQuery, ctx: RequestContext | null = null): Promise<ClientsPage> {
    await this.require(actor, PERMISOS.CLIENTS_READ, 'clients.list', AUDIT_ENTITIES.CLIENTE, null, ctx);
    return this.need(this.deps.clients, 'clients').listClients(actor, query, this.scopeFor(actor, PERMISOS.CLIENTS_READ_ALL));
  }

  async findClientDuplicates(actor: AuthenticatedActor, query: DuplicatesQuery, ctx: RequestContext | null = null): Promise<DuplicateMatch[]> {
    await this.require(actor, PERMISOS.CLIENTS_CREATE, 'clients.duplicates', AUDIT_ENTITIES.CLIENTE, null, ctx);
    return this.need(this.deps.clients, 'clients').findDuplicates(actor, query, this.scopeFor(actor, PERMISOS.CLIENTS_READ_ALL));
  }

  async createClient(actor: AuthenticatedActor, input: CreateClientRequest, ctx: RequestContext): Promise<ClientDetail> {
    await this.require(actor, PERMISOS.CLIENTS_CREATE, 'clients.create', AUDIT_ENTITIES.CLIENTE, null, ctx);
    let asignadoAUsuarioId: string | null;
    if (this.has(actor, PERMISOS.CLIENTS_ASSIGN)) {
      asignadoAUsuarioId = input.asignadoAUsuarioId ?? null;
    } else {
      // Un LECTOR queda autoasignado; no puede asignar el cliente a un tercero.
      if (input.asignadoAUsuarioId !== undefined && input.asignadoAUsuarioId !== null && input.asignadoAUsuarioId !== actor.id) {
        await this.deny(
          actor,
          { allowed: false, permisoRequerido: PERMISOS.CLIENTS_ASSIGN, reason: 'Un Lector solo puede crear clientes en su propia cartera.' },
          'clients.create',
          AUDIT_ENTITIES.CLIENTE,
          null,
          ctx,
          { auditExtra: { asignadoAUsuarioId: input.asignadoAUsuarioId } },
        );
      }
      asignadoAUsuarioId = actor.id;
    }
    return this.need(this.deps.clients, 'clients').createClient(actor, { ...input, asignadoAUsuarioId }, ctx);
  }

  async mergeClients(actor: AuthenticatedActor, input: MergeClientsRequest, ctx: RequestContext): Promise<ClientMergeResult> {
    await this.require(actor, PERMISOS.CLIENTS_MERGE, 'clients.merge', AUDIT_ENTITIES.CLIENTE, input.targetClientId, ctx);
    return this.need(this.deps.clients, 'clients').mergeClients(actor, input, ctx);
  }

  async getClient(actor: AuthenticatedActor, id: string, ctx: RequestContext | null = null): Promise<ClientDetail> {
    await this.requireClientAccess(actor, id, PERMISOS.CLIENTS_READ, PERMISOS.CLIENTS_READ_ALL, 'clients.get', ctx);
    return this.need(this.deps.clients, 'clients').getClient(actor, id);
  }

  async updateClient(actor: AuthenticatedActor, id: string, input: UpdateClientRequest, ctx: RequestContext): Promise<ClientDetail> {
    await this.requireClientAccess(actor, id, PERMISOS.CLIENTS_UPDATE, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.update', ctx);
    return this.need(this.deps.clients, 'clients').updateClient(actor, id, input, ctx);
  }

  async changeClientState(actor: AuthenticatedActor, id: string, input: ChangeClientStateRequest, ctx: RequestContext): Promise<ClientDetail> {
    const info = await this.requireClientAccess(actor, id, PERMISOS.CLIENTS_UPDATE, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.state', ctx);
    if (info !== null) {
      // Bloquear, inactivar o reactivar desde INACTIVO/BLOQUEADO exige `clients.update_all`.
      const permiso = requiredPermissionForTransition(info.estado, input.estado);
      if (permiso !== null) {
        await this.require(actor, permiso, 'clients.state', AUDIT_ENTITIES.CLIENTE, id, ctx);
      }
    }
    return this.need(this.deps.clients, 'clients').changeClientState(actor, id, input, ctx);
  }

  async assignClient(actor: AuthenticatedActor, id: string, input: AssignClientRequest, ctx: RequestContext): Promise<ClientDetail> {
    await this.require(actor, PERMISOS.CLIENTS_ASSIGN, 'clients.assign', AUDIT_ENTITIES.CLIENTE, id, ctx);
    return this.need(this.deps.clients, 'clients').assignClient(actor, id, input, ctx);
  }

  async setClientFavorite(
    actor: AuthenticatedActor,
    id: string,
    input: SetFavoriteRequest,
    ctx: RequestContext,
  ): Promise<{ clienteId: string; favorito: boolean }> {
    await this.requireClientAccess(actor, id, PERMISOS.CLIENTS_READ, PERMISOS.CLIENTS_READ_ALL, 'clients.favorite', ctx);
    return this.need(this.deps.clients, 'clients').setFavorite(actor, id, input);
  }

  async assignClientTag(
    actor: AuthenticatedActor,
    id: string,
    tagId: string,
    ctx: RequestContext,
  ): Promise<{ clienteId: string; etiquetas: TagRef[] }> {
    await this.requireClientAccess(actor, id, PERMISOS.CLIENTS_TAGS_ASSIGN, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.tags.assign', ctx);
    return this.need(this.deps.clients, 'clients').assignTag(actor, id, tagId, ctx);
  }

  async removeClientTag(
    actor: AuthenticatedActor,
    id: string,
    tagId: string,
    ctx: RequestContext,
  ): Promise<{ clienteId: string; etiquetas: TagRef[] }> {
    await this.requireClientAccess(actor, id, PERMISOS.CLIENTS_TAGS_ASSIGN, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.tags.remove', ctx);
    return this.need(this.deps.clients, 'clients').removeTag(actor, id, tagId, ctx);
  }

  /* ------------------------------------------ Contactos ------------------------------------------ */

  async listContacts(actor: AuthenticatedActor, query: ContactsListQuery, ctx: RequestContext | null = null): Promise<ContactsPage> {
    await this.require(actor, PERMISOS.CLIENTS_READ, 'contacts.list', AUDIT_ENTITIES.PERSONA_CONTACTO, null, ctx);
    return this.need(this.deps.contacts, 'contacts').listContacts(actor, query, this.scopeFor(actor, PERMISOS.CLIENTS_READ_ALL));
  }

  async createContact(actor: AuthenticatedActor, input: CreateContactRequest, ctx: RequestContext): Promise<ContactPublic> {
    await this.require(actor, PERMISOS.CLIENTS_CONTACTS_MANAGE, 'contacts.create', AUDIT_ENTITIES.PERSONA_CONTACTO, null, ctx);
    return this.need(this.deps.contacts, 'contacts').createContact(actor, input, ctx);
  }

  async updateContact(actor: AuthenticatedActor, contactId: string, input: UpdateContactRequest, ctx: RequestContext): Promise<ContactPublic> {
    await this.requireContactEditable(actor, contactId, 'contacts.update', ctx);
    return this.need(this.deps.contacts, 'contacts').updateContact(actor, contactId, input, ctx);
  }

  async deactivateContact(
    actor: AuthenticatedActor,
    contactId: string,
    input: ContactStatusChangeRequest,
    ctx: RequestContext,
  ): Promise<ContactPublic> {
    await this.requireContactEditable(actor, contactId, 'contacts.deactivate', ctx);
    return this.need(this.deps.contacts, 'contacts').deactivateContact(actor, contactId, input, ctx);
  }

  async reactivateContact(
    actor: AuthenticatedActor,
    contactId: string,
    input: ContactStatusChangeRequest,
    ctx: RequestContext,
  ): Promise<ContactPublic> {
    await this.requireContactEditable(actor, contactId, 'contacts.reactivate', ctx);
    return this.need(this.deps.contacts, 'contacts').reactivateContact(actor, contactId, input, ctx);
  }

  async linkClientContact(
    actor: AuthenticatedActor,
    clientId: string,
    input: LinkClientContactRequest,
    ctx: RequestContext,
  ): Promise<ClientContactLink> {
    await this.requireClientAccess(actor, clientId, PERMISOS.CLIENTS_CONTACTS_MANAGE, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.contacts.link', ctx);
    return this.need(this.deps.contacts, 'contacts').linkContact(actor, clientId, input, ctx);
  }

  async updateClientContact(
    actor: AuthenticatedActor,
    clientId: string,
    linkId: string,
    input: UpdateClientContactRequest,
    ctx: RequestContext,
  ): Promise<ClientContactLink> {
    await this.requireClientAccess(actor, clientId, PERMISOS.CLIENTS_CONTACTS_MANAGE, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.contacts.update', ctx);
    return this.need(this.deps.contacts, 'contacts').updateLink(actor, clientId, linkId, input, ctx);
  }

  async deactivateClientContact(
    actor: AuthenticatedActor,
    clientId: string,
    linkId: string,
    ctx: RequestContext,
  ): Promise<ClientContactLink> {
    await this.requireClientAccess(actor, clientId, PERMISOS.CLIENTS_CONTACTS_MANAGE, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.contacts.deactivate', ctx);
    return this.need(this.deps.contacts, 'contacts').deactivateLink(actor, clientId, linkId, ctx);
  }

  /* ------------------------------------------- Etiquetas ------------------------------------------- */

  async listTags(actor: AuthenticatedActor, ctx: RequestContext | null = null): Promise<TagPublic[]> {
    await this.require(actor, PERMISOS.CLIENTS_TAGS_READ, 'tags.list', AUDIT_ENTITIES.ETIQUETA_OPERATIVA, null, ctx);
    return this.need(this.deps.tags, 'tags').listTags(actor, this.scopeFor(actor, PERMISOS.CLIENTS_READ_ALL));
  }

  async createTag(actor: AuthenticatedActor, input: CreateTagRequest, ctx: RequestContext): Promise<TagPublic> {
    await this.require(actor, PERMISOS.CLIENTS_TAGS_MANAGE, 'tags.create', AUDIT_ENTITIES.ETIQUETA_OPERATIVA, null, ctx);
    return this.need(this.deps.tags, 'tags').createTag(actor, input, ctx);
  }

  async updateTag(actor: AuthenticatedActor, tagId: string, input: UpdateTagRequest, ctx: RequestContext): Promise<TagPublic> {
    await this.require(actor, PERMISOS.CLIENTS_TAGS_MANAGE, 'tags.update', AUDIT_ENTITIES.ETIQUETA_OPERATIVA, tagId, ctx);
    return this.need(this.deps.tags, 'tags').updateTag(actor, tagId, input, ctx);
  }

  async deleteTag(actor: AuthenticatedActor, tagId: string, ctx: RequestContext): Promise<{ id: string; clientesDesvinculados: number }> {
    await this.require(actor, PERMISOS.CLIENTS_TAGS_MANAGE, 'tags.delete', AUDIT_ENTITIES.ETIQUETA_OPERATIVA, tagId, ctx);
    return this.need(this.deps.tags, 'tags').deleteTag(actor, tagId, ctx);
  }

  /* ------------------------------------ Delegaciones temporales ------------------------------------ */

  async listDelegations(actor: AuthenticatedActor, query: DelegationsListQuery, ctx: RequestContext | null = null): Promise<DelegationsPage> {
    await this.require(actor, PERMISOS.DELEGATIONS_READ_OWN, 'delegations.list', AUDIT_ENTITIES.DELEGACION_TEMPORAL, null, ctx);
    return this.need(this.deps.delegations, 'delegations').listDelegations(
      actor,
      query,
      this.scopeFor(actor, PERMISOS.DELEGATIONS_MANAGE_ALL),
    );
  }

  async listDelegationCandidates(actor: AuthenticatedActor, ctx: RequestContext | null = null): Promise<DelegationCandidate[]> {
    await this.require(actor, PERMISOS.DELEGATIONS_CREATE_OWN, 'delegations.candidates', AUDIT_ENTITIES.DELEGACION_TEMPORAL, null, ctx);
    return this.need(this.deps.delegations, 'delegations').listCandidates(actor);
  }

  async createDelegation(actor: AuthenticatedActor, input: CreateDelegationRequest, ctx: RequestContext): Promise<DelegationPublic> {
    await this.require(actor, PERMISOS.DELEGATIONS_CREATE_OWN, 'delegations.create', AUDIT_ENTITIES.DELEGACION_TEMPORAL, null, ctx);
    if (input.cedenteUsuarioId !== actor.id && !this.has(actor, PERMISOS.DELEGATIONS_MANAGE_ALL)) {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.DELEGATIONS_MANAGE_ALL,
          reason: 'Un Lector solo puede delegar su propia cartera.',
        },
        'delegations.create',
        AUDIT_ENTITIES.DELEGACION_TEMPORAL,
        null,
        ctx,
        { message: 'Solo puede delegar su propia cartera.', auditExtra: { cedenteUsuarioId: input.cedenteUsuarioId } },
      );
    }
    return this.need(this.deps.delegations, 'delegations').createDelegation(actor, input, ctx);
  }

  async revokeDelegation(
    actor: AuthenticatedActor,
    id: string,
    input: RevokeDelegationRequest,
    ctx: RequestContext,
  ): Promise<DelegationPublic> {
    await this.require(actor, PERMISOS.DELEGATIONS_REVOKE_OWN, 'delegations.revoke', AUDIT_ENTITIES.DELEGACION_TEMPORAL, id, ctx);
    if (!this.has(actor, PERMISOS.DELEGATIONS_MANAGE_ALL)) {
      const parties = await this.need(this.deps.portfolioResolver, 'portfolioResolver').findDelegationParties(id);
      if (parties === null) throw new NotFoundError('La delegación temporal solicitada no existe.');
      const decision = this.deps.accessControl.canAccessDelegation(actor, parties, 'revoke');
      if (!decision.allowed) {
        await this.deny(actor, decision, 'delegations.revoke', AUDIT_ENTITIES.DELEGACION_TEMPORAL, id, ctx, {
          message: 'Solo el usuario cedente (o un Administrador) puede revocar esta delegación.',
        });
      }
    }
    return this.need(this.deps.delegations, 'delegations').revokeDelegation(actor, id, input, ctx);
  }

  /* ---------------------------------- Planes tarifarios y tramos (SLICE-04) ---------------------------------- */

  async listPlans(actor: AuthenticatedActor, query: PlansListQuery, ctx: RequestContext | null = null): Promise<PlanTarifarioPublic[]> {
    await this.require(actor, PERMISOS.PLANS_READ, 'plans.list', AUDIT_ENTITIES.PLAN_TARIFARIO, null, ctx);
    return this.need(this.deps.plans, 'plans').listPlans(query);
  }

  async getPlan(actor: AuthenticatedActor, id: string, ctx: RequestContext | null = null): Promise<PlanTarifarioPublic> {
    await this.require(actor, PERMISOS.PLANS_READ, 'plans.get', AUDIT_ENTITIES.PLAN_TARIFARIO, id, ctx);
    return this.need(this.deps.plans, 'plans').getPlan(id);
  }

  async createPlan(actor: AuthenticatedActor, input: CreatePlanRequest, ctx: RequestContext): Promise<PlanTarifarioPublic> {
    await this.require(actor, PERMISOS.PLANS_MANAGE, 'plans.create', AUDIT_ENTITIES.PLAN_TARIFARIO, null, ctx);
    return this.need(this.deps.plans, 'plans').createPlan(actor, input, ctx);
  }

  async updatePlan(actor: AuthenticatedActor, id: string, input: UpdatePlanRequest, ctx: RequestContext): Promise<PlanTarifarioPublic> {
    await this.require(actor, PERMISOS.PLANS_MANAGE, 'plans.update', AUDIT_ENTITIES.PLAN_TARIFARIO, id, ctx);
    return this.need(this.deps.plans, 'plans').updatePlan(actor, id, input, ctx);
  }

  async deprecatePlan(actor: AuthenticatedActor, id: string, input: DeprecatePlanRequest, ctx: RequestContext): Promise<PlanTarifarioPublic> {
    await this.require(actor, PERMISOS.PLANS_MANAGE, 'plans.deprecate', AUDIT_ENTITIES.PLAN_TARIFARIO, id, ctx);
    return this.need(this.deps.plans, 'plans').deprecatePlan(actor, id, input, ctx);
  }

  async addPlanTier(actor: AuthenticatedActor, planId: string, input: CreateTierInput, ctx: RequestContext): Promise<TramoAnualPublic> {
    await this.require(actor, PERMISOS.PLANS_MANAGE, 'plans.tiers.create', AUDIT_ENTITIES.TRAMO_ANUAL, null, ctx);
    return this.need(this.deps.plans, 'plans').addTier(actor, planId, input, ctx);
  }

  async updatePlanTier(
    actor: AuthenticatedActor,
    planId: string,
    tierId: string,
    input: UpdateTierRequest,
    ctx: RequestContext,
  ): Promise<TramoAnualPublic> {
    await this.require(actor, PERMISOS.PLANS_MANAGE, 'plans.tiers.update', AUDIT_ENTITIES.TRAMO_ANUAL, tierId, ctx);
    return this.need(this.deps.plans, 'plans').updateTier(actor, planId, tierId, input, ctx);
  }

  async deactivatePlanTier(
    actor: AuthenticatedActor,
    planId: string,
    tierId: string,
    input: DeactivateTierRequest,
    ctx: RequestContext,
  ): Promise<TramoAnualPublic> {
    await this.require(actor, PERMISOS.PLANS_MANAGE, 'plans.tiers.deactivate', AUDIT_ENTITIES.TRAMO_ANUAL, tierId, ctx);
    return this.need(this.deps.plans, 'plans').deactivateTier(actor, planId, tierId, input, ctx);
  }

  /* ---------------------------------------- Suscripciones (SLICE-04) ---------------------------------------- */

  async previewProration(actor: AuthenticatedActor, input: ProrationPreviewRequest, ctx: RequestContext | null = null): Promise<ProrrateoResultDto> {
    await this.require(actor, PERMISOS.SUBSCRIPTIONS_READ, 'subscriptions.proration_preview', AUDIT_ENTITIES.SUSCRIPCION, null, ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').previewProration(input);
  }

  async listSubscriptions(actor: AuthenticatedActor, query: SubscriptionsListQuery, ctx: RequestContext | null = null): Promise<SubscriptionsPage> {
    await this.require(actor, PERMISOS.SUBSCRIPTIONS_READ, 'subscriptions.list', AUDIT_ENTITIES.SUSCRIPCION, null, ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').listSubscriptions(
      actor,
      query,
      this.scopeFor(actor, PERMISOS.SUBSCRIPTIONS_READ_ALL),
      ctx,
    );
  }

  async listTierReviews(actor: AuthenticatedActor, query: TierReviewsListQuery, ctx: RequestContext | null = null): Promise<TierReviewsPage> {
    await this.require(actor, PERMISOS.SUBSCRIPTIONS_READ, 'subscriptions.tier_reviews', AUDIT_ENTITIES.SUSCRIPCION, null, ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').listTierReviews(actor, query, this.scopeFor(actor, PERMISOS.SUBSCRIPTIONS_READ_ALL));
  }

  async createSubscription(actor: AuthenticatedActor, input: CreateSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    await this.requireClientAccess(
      actor,
      input.clienteId,
      PERMISOS.SUBSCRIPTIONS_CREATE,
      PERMISOS.SUBSCRIPTIONS_UPDATE_ALL,
      'subscriptions.create',
      ctx,
    );
    return this.need(this.deps.subscriptions, 'subscriptions').createSubscription(actor, input, ctx);
  }

  async getSubscription(actor: AuthenticatedActor, id: string, ctx: RequestContext | null = null): Promise<SubscriptionDetail> {
    await this.requireSubscriptionAccess(actor, id, PERMISOS.SUBSCRIPTIONS_READ, PERMISOS.SUBSCRIPTIONS_READ_ALL, 'subscriptions.get', ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').getSubscription(actor, id, ctx);
  }

  async updateSubscription(actor: AuthenticatedActor, id: string, input: UpdateSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    await this.requireSubscriptionAccess(actor, id, PERMISOS.SUBSCRIPTIONS_UPDATE, PERMISOS.SUBSCRIPTIONS_UPDATE_ALL, 'subscriptions.update', ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').updateSubscription(actor, id, input, ctx);
  }

  async activateSubscription(actor: AuthenticatedActor, id: string, input: ActivateSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    await this.requireSubscriptionAccess(actor, id, PERMISOS.SUBSCRIPTIONS_UPDATE, PERMISOS.SUBSCRIPTIONS_UPDATE_ALL, 'subscriptions.activate', ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').activateSubscription(actor, id, input, ctx);
  }

  async pauseSubscription(actor: AuthenticatedActor, id: string, input: PauseSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    await this.requireSubscriptionAccess(actor, id, PERMISOS.SUBSCRIPTIONS_UPDATE, PERMISOS.SUBSCRIPTIONS_UPDATE_ALL, 'subscriptions.pause', ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').pauseSubscription(actor, id, input, ctx);
  }

  async resumeSubscription(actor: AuthenticatedActor, id: string, input: ResumeSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    await this.requireSubscriptionAccess(actor, id, PERMISOS.SUBSCRIPTIONS_UPDATE, PERMISOS.SUBSCRIPTIONS_UPDATE_ALL, 'subscriptions.resume', ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').resumeSubscription(actor, id, input, ctx);
  }

  async cancelSubscription(actor: AuthenticatedActor, id: string, input: CancelSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    await this.requireSubscriptionAccess(actor, id, PERMISOS.SUBSCRIPTIONS_UPDATE, PERMISOS.SUBSCRIPTIONS_UPDATE_ALL, 'subscriptions.cancel', ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').cancelSubscription(actor, id, input, ctx);
  }

  /** Finalización (estado terminal): exclusiva de Administrador o superior (`subscriptions.update_all`). */
  async finalizeSubscription(actor: AuthenticatedActor, id: string, input: FinalizeSubscriptionRequest, ctx: RequestContext): Promise<SubscriptionDetail> {
    await this.require(actor, PERMISOS.SUBSCRIPTIONS_UPDATE_ALL, 'subscriptions.finalize', AUDIT_ENTITIES.SUSCRIPCION, id, ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').finalizeSubscription(actor, id, input, ctx);
  }

  async evaluateSubscriptionTier(actor: AuthenticatedActor, id: string, input: EvaluateTierRequest, ctx: RequestContext | null = null): Promise<TierEvaluation> {
    await this.requireSubscriptionAccess(actor, id, PERMISOS.SUBSCRIPTIONS_READ, PERMISOS.SUBSCRIPTIONS_READ_ALL, 'subscriptions.evaluate_tier', ctx);
    return this.need(this.deps.subscriptions, 'subscriptions').evaluateTier(actor, id, input);
  }

  /* ----------------------------------- Propuestas de ajuste (SLICE-04) ----------------------------------- */

  async listPriceProposals(actor: AuthenticatedActor, query: PriceProposalsListQuery, ctx: RequestContext | null = null): Promise<PriceProposalsPage> {
    await this.require(actor, PERMISOS.SUBSCRIPTIONS_READ, 'price_proposals.list', AUDIT_ENTITIES.PROPUESTA_AJUSTE, null, ctx);
    return this.need(this.deps.proposals, 'proposals').listProposals(actor, query, this.scopeFor(actor, PERMISOS.SUBSCRIPTIONS_READ_ALL));
  }

  async createPriceProposal(
    actor: AuthenticatedActor,
    subscriptionId: string,
    input: CreatePriceProposalRequest,
    ctx: RequestContext,
  ): Promise<PriceProposalPublic> {
    await this.requireSubscriptionAccess(
      actor,
      subscriptionId,
      PERMISOS.SUBSCRIPTIONS_PROPOSALS_CREATE,
      PERMISOS.SUBSCRIPTIONS_UPDATE_ALL,
      'price_proposals.create',
      ctx,
    );
    return this.need(this.deps.proposals, 'proposals').createProposal(actor, subscriptionId, input, ctx);
  }

  /**
   * Aprobación: exige `subscriptions.proposals.approve` y aplica la regla anti-autoaprobación (RB-07, RB-16):
   * si la propuesta supera el umbral o es retroactiva, el aprobador no puede ser el solicitante.
   */
  async approvePriceProposal(
    actor: AuthenticatedActor,
    id: string,
    input: ApprovePriceProposalRequest,
    ctx: RequestContext,
  ): Promise<PriceProposalPublic> {
    await this.require(actor, PERMISOS.SUBSCRIPTIONS_PROPOSALS_APPROVE, 'price_proposals.approve', AUDIT_ENTITIES.PROPUESTA_AJUSTE, id, ctx);
    const facts = await this.need(this.deps.subscriptionScope, 'subscriptionScope').findProposalApprovalFacts(id);
    if (facts === null) throw new NotFoundError('La propuesta de ajuste solicitada no existe.');
    if (isForbiddenSelfApproval(facts, actor.id)) {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.SUBSCRIPTIONS_PROPOSALS_APPROVE,
          reason: 'Autoaprobación denegada: la propuesta supera el umbral configurado o es retroactiva (RB-07).',
        },
        'price_proposals.approve',
        AUDIT_ENTITIES.PROPUESTA_AJUSTE,
        id,
        ctx,
        {
          message: RB07_MESSAGE,
          details: { rule: 'RB-07' },
          auditExtra: { rule: 'RB-07', diferenciaCents: facts.diferenciaCents, esRetroactiva: facts.esRetroactiva },
        },
      );
    }
    return this.need(this.deps.proposals, 'proposals').approveProposal(actor, id, input, ctx);
  }

  async rejectPriceProposal(
    actor: AuthenticatedActor,
    id: string,
    input: RejectPriceProposalRequest,
    ctx: RequestContext,
  ): Promise<PriceProposalPublic> {
    await this.require(actor, PERMISOS.SUBSCRIPTIONS_PROPOSALS_APPROVE, 'price_proposals.reject', AUDIT_ENTITIES.PROPUESTA_AJUSTE, id, ctx);
    return this.need(this.deps.proposals, 'proposals').rejectProposal(actor, id, input, ctx);
  }
  /* ------------------------------------ Módulo 4: alcance de documentos ------------------------------------ */

  private requireInvoiceAccess(
    actor: AuthenticatedActor,
    invoiceId: string,
    permiso: PermisoCodigo,
    globalPermission: PermisoCodigo,
    operacion: string,
    ctx: RequestContext | null,
  ): Promise<void> {
    const resolver = this.need(this.deps.billingScope, 'billingScope');
    return this.requireOwnedResourceAccess(
      actor,
      {
        entidad: AUDIT_ENTITIES.FACTURA,
        id: invoiceId,
        notFoundMessage: 'La factura solicitada no existe.',
        resolveClienteId: () => resolver.findInvoiceClientId(invoiceId),
      },
      permiso,
      globalPermission,
      operacion,
      ctx,
    );
  }

  private requireQuoteAccess(
    actor: AuthenticatedActor,
    quoteId: string,
    permiso: PermisoCodigo,
    globalPermission: PermisoCodigo,
    operacion: string,
    ctx: RequestContext | null,
  ): Promise<void> {
    const resolver = this.need(this.deps.billingScope, 'billingScope');
    return this.requireOwnedResourceAccess(
      actor,
      {
        entidad: AUDIT_ENTITIES.PRESUPUESTO,
        id: quoteId,
        notFoundMessage: 'El presupuesto solicitado no existe.',
        resolveClienteId: () => resolver.findQuoteClientId(quoteId),
      },
      permiso,
      globalPermission,
      operacion,
      ctx,
    );
  }

  private catalog(): ICatalogManagementService {
    return this.need(this.deps.catalog, 'catalog');
  }

  private billing(): IFacturacionFacade {
    return this.need(this.deps.billing, 'billing');
  }

  /* ------------------------- Configuración y catálogo de facturación (SLICE-05) ------------------------- */

  async getBillingConfig(actor: AuthenticatedActor, ctx: RequestContext | null = null): Promise<BillingConfigPublic> {
    await this.require(actor, PERMISOS.INVOICES_READ, 'billing.config', AUDIT_ENTITIES.CONFIGURACION_EMISOR, null, ctx);
    return this.catalog().getBillingConfig();
  }

  async listConcepts(actor: AuthenticatedActor, query: ConceptsListQuery, ctx: RequestContext | null = null): Promise<ConceptsPage> {
    await this.require(actor, PERMISOS.CATALOG_READ, 'catalog.concepts.list', AUDIT_ENTITIES.CONCEPTO_CATALOGO, null, ctx);
    return this.catalog().listConcepts(query);
  }

  async createConcept(actor: AuthenticatedActor, input: CreateConceptRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic> {
    await this.require(actor, PERMISOS.CATALOG_MANAGE, 'catalog.concepts.create', AUDIT_ENTITIES.CONCEPTO_CATALOGO, null, ctx);
    return this.catalog().createConcept(actor, input, ctx);
  }

  async updateConcept(actor: AuthenticatedActor, id: string, input: UpdateConceptRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic> {
    await this.require(actor, PERMISOS.CATALOG_MANAGE, 'catalog.concepts.update', AUDIT_ENTITIES.CONCEPTO_CATALOGO, id, ctx);
    return this.catalog().updateConcept(actor, id, input, ctx);
  }

  async deactivateConcept(actor: AuthenticatedActor, id: string, input: DeactivateConceptRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic> {
    await this.require(actor, PERMISOS.CATALOG_MANAGE, 'catalog.concepts.deactivate', AUDIT_ENTITIES.CONCEPTO_CATALOGO, id, ctx);
    return this.catalog().deactivateConcept(actor, id, input, ctx);
  }

  async reactivateConcept(actor: AuthenticatedActor, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic> {
    await this.require(actor, PERMISOS.CATALOG_MANAGE, 'catalog.concepts.reactivate', AUDIT_ENTITIES.CONCEPTO_CATALOGO, id, ctx);
    return this.catalog().reactivateConcept(actor, id, input, ctx);
  }

  async listBillingCategories(actor: AuthenticatedActor, query: CategoriesListQuery, ctx: RequestContext | null = null): Promise<CategoriaFacturaPublic[]> {
    await this.require(actor, PERMISOS.BILLING_CATEGORIES_READ, 'billing.categories.list', AUDIT_ENTITIES.CATEGORIA_FACTURA, null, ctx);
    return this.catalog().listCategories(query);
  }

  async createBillingCategory(actor: AuthenticatedActor, input: CreateBillingCategoryRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic> {
    await this.require(actor, PERMISOS.BILLING_CATEGORIES_MANAGE, 'billing.categories.create', AUDIT_ENTITIES.CATEGORIA_FACTURA, null, ctx);
    return this.catalog().createCategory(actor, input, ctx);
  }

  async updateBillingCategory(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateBillingCategoryRequest,
    ctx: RequestContext,
  ): Promise<CategoriaFacturaPublic> {
    await this.require(actor, PERMISOS.BILLING_CATEGORIES_MANAGE, 'billing.categories.update', AUDIT_ENTITIES.CATEGORIA_FACTURA, id, ctx);
    return this.catalog().updateCategory(actor, id, input, ctx);
  }

  async deactivateBillingCategory(actor: AuthenticatedActor, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic> {
    await this.require(actor, PERMISOS.BILLING_CATEGORIES_MANAGE, 'billing.categories.deactivate', AUDIT_ENTITIES.CATEGORIA_FACTURA, id, ctx);
    return this.catalog().deactivateCategory(actor, id, input, ctx);
  }

  async reactivateBillingCategory(actor: AuthenticatedActor, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic> {
    await this.require(actor, PERMISOS.BILLING_CATEGORIES_MANAGE, 'billing.categories.reactivate', AUDIT_ENTITIES.CATEGORIA_FACTURA, id, ctx);
    return this.catalog().reactivateCategory(actor, id, input, ctx);
  }

  async listExchangeRates(actor: AuthenticatedActor, query: ExchangeRatesListQuery, ctx: RequestContext | null = null): Promise<ExchangeRatesPage> {
    await this.require(actor, PERMISOS.EXCHANGE_RATES_READ, 'billing.exchange_rates.list', AUDIT_ENTITIES.TASA_CAMBIO_HISTORICA, null, ctx);
    return this.catalog().listExchangeRates(query);
  }

  async createExchangeRate(actor: AuthenticatedActor, input: CreateExchangeRateRequest, ctx: RequestContext): Promise<TasaCambioPublic> {
    await this.require(actor, PERMISOS.EXCHANGE_RATES_MANAGE, 'billing.exchange_rates.create', AUDIT_ENTITIES.TASA_CAMBIO_HISTORICA, null, ctx);
    return this.catalog().createExchangeRate(actor, input, ctx);
  }

  async listSeries(actor: AuthenticatedActor, query: SeriesListQuery, ctx: RequestContext | null = null): Promise<SerieNumeracionPublic[]> {
    await this.require(actor, PERMISOS.BILLING_SERIES_READ, 'billing.series.list', AUDIT_ENTITIES.SERIE_NUMERACION, null, ctx);
    return this.catalog().listSeries(query);
  }

  async createSeries(actor: AuthenticatedActor, input: CreateSeriesRequest, ctx: RequestContext): Promise<SerieNumeracionPublic> {
    await this.require(actor, PERMISOS.BILLING_SERIES_MANAGE, 'billing.series.create', AUDIT_ENTITIES.SERIE_NUMERACION, null, ctx);
    return this.catalog().createSeries(actor, input, ctx);
  }

  async updateSeries(actor: AuthenticatedActor, id: string, input: UpdateSeriesRequest, ctx: RequestContext): Promise<SerieNumeracionPublic> {
    await this.require(actor, PERMISOS.BILLING_SERIES_MANAGE, 'billing.series.update', AUDIT_ENTITIES.SERIE_NUMERACION, id, ctx);
    return this.catalog().updateSeries(actor, id, input, ctx);
  }

  /* ------------------------------- Centros de coste por cliente (FR-23) ------------------------------- */

  async listCostCenters(actor: AuthenticatedActor, clientId: string, ctx: RequestContext | null = null): Promise<CentroCostePublic[]> {
    await this.requireClientAccess(actor, clientId, PERMISOS.CLIENTS_READ, PERMISOS.CLIENTS_READ_ALL, 'clients.cost_centers.list', ctx);
    return this.catalog().listCostCenters(clientId);
  }

  async createCostCenter(actor: AuthenticatedActor, clientId: string, input: CreateCostCenterRequest, ctx: RequestContext): Promise<CentroCostePublic> {
    await this.requireClientAccess(actor, clientId, PERMISOS.CLIENTS_UPDATE, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.cost_centers.create', ctx);
    return this.catalog().createCostCenter(actor, clientId, input, ctx);
  }

  async updateCostCenter(
    actor: AuthenticatedActor,
    clientId: string,
    costCenterId: string,
    input: UpdateCostCenterRequest,
    ctx: RequestContext,
  ): Promise<CentroCostePublic> {
    await this.requireClientAccess(actor, clientId, PERMISOS.CLIENTS_UPDATE, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.cost_centers.update', ctx);
    return this.catalog().updateCostCenter(actor, clientId, costCenterId, input, ctx);
  }

  async deactivateCostCenter(
    actor: AuthenticatedActor,
    clientId: string,
    costCenterId: string,
    input: StatusVersionRequest,
    ctx: RequestContext,
  ): Promise<CentroCostePublic> {
    await this.requireClientAccess(actor, clientId, PERMISOS.CLIENTS_UPDATE, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.cost_centers.deactivate', ctx);
    return this.catalog().deactivateCostCenter(actor, clientId, costCenterId, input, ctx);
  }

  async reactivateCostCenter(
    actor: AuthenticatedActor,
    clientId: string,
    costCenterId: string,
    input: StatusVersionRequest,
    ctx: RequestContext,
  ): Promise<CentroCostePublic> {
    await this.requireClientAccess(actor, clientId, PERMISOS.CLIENTS_UPDATE, PERMISOS.CLIENTS_UPDATE_ALL, 'clients.cost_centers.reactivate', ctx);
    return this.catalog().reactivateCostCenter(actor, clientId, costCenterId, input, ctx);
  }

  /* --------------------------------------- Presupuestos (FR-86) --------------------------------------- */

  async listQuotes(actor: AuthenticatedActor, query: QuotesListQuery, ctx: RequestContext | null = null): Promise<QuotesPage> {
    await this.require(actor, PERMISOS.QUOTES_READ, 'quotes.list', AUDIT_ENTITIES.PRESUPUESTO, null, ctx);
    return this.billing().listQuotes(actor, query, this.scopeFor(actor, PERMISOS.QUOTES_READ_ALL));
  }

  async createQuote(actor: AuthenticatedActor, input: CreateQuoteRequest, ctx: RequestContext): Promise<QuoteDetail> {
    await this.requireClientAccess(actor, input.clienteId, PERMISOS.QUOTES_CREATE, PERMISOS.QUOTES_UPDATE_ALL, 'quotes.create', ctx);
    return this.billing().createQuote(actor, input, ctx);
  }

  async getQuote(actor: AuthenticatedActor, id: string, ctx: RequestContext | null = null): Promise<QuoteDetail> {
    await this.requireQuoteAccess(actor, id, PERMISOS.QUOTES_READ, PERMISOS.QUOTES_READ_ALL, 'quotes.get', ctx);
    return this.billing().getQuote(actor, id);
  }

  async updateQuote(actor: AuthenticatedActor, id: string, input: UpdateQuoteRequest, ctx: RequestContext): Promise<QuoteDetail> {
    await this.requireQuoteAccess(actor, id, PERMISOS.QUOTES_UPDATE, PERMISOS.QUOTES_UPDATE_ALL, 'quotes.update', ctx);
    return this.billing().updateQuote(actor, id, input, ctx);
  }

  async sendQuote(actor: AuthenticatedActor, id: string, input: QuoteVersionRequest, ctx: RequestContext): Promise<QuoteDetail> {
    await this.requireQuoteAccess(actor, id, PERMISOS.QUOTES_UPDATE, PERMISOS.QUOTES_UPDATE_ALL, 'quotes.send', ctx);
    return this.billing().sendQuote(actor, id, input, ctx);
  }

  async acceptQuote(actor: AuthenticatedActor, id: string, input: AcceptQuoteRequest, ctx: RequestContext): Promise<QuoteDetail> {
    await this.requireQuoteAccess(actor, id, PERMISOS.QUOTES_UPDATE, PERMISOS.QUOTES_UPDATE_ALL, 'quotes.accept', ctx);
    return this.billing().acceptQuote(actor, id, input, ctx);
  }

  async rejectQuote(actor: AuthenticatedActor, id: string, input: RejectQuoteRequest, ctx: RequestContext): Promise<QuoteDetail> {
    await this.requireQuoteAccess(actor, id, PERMISOS.QUOTES_UPDATE, PERMISOS.QUOTES_UPDATE_ALL, 'quotes.reject', ctx);
    return this.billing().rejectQuote(actor, id, input, ctx);
  }

  async expireQuote(actor: AuthenticatedActor, id: string, input: QuoteVersionRequest, ctx: RequestContext): Promise<QuoteDetail> {
    await this.requireQuoteAccess(actor, id, PERMISOS.QUOTES_UPDATE, PERMISOS.QUOTES_UPDATE_ALL, 'quotes.expire', ctx);
    return this.billing().expireQuote(actor, id, input, ctx);
  }

  /** Conversión 1:1 en factura puntual: exige `invoices.create` sobre el cliente del presupuesto (RB-34). */
  async convertQuote(
    actor: AuthenticatedActor,
    id: string,
    input: ConvertQuoteRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ invoice: InvoiceDetail }>> {
    await this.requireQuoteAccess(actor, id, PERMISOS.INVOICES_CREATE, PERMISOS.INVOICES_UPDATE_ALL, 'quotes.convert', ctx);
    return this.billing().convertQuote(actor, id, input, ctx, idempotencyKey);
  }

  /* ----------------------------------------- Facturas (FR-05) ----------------------------------------- */

  async listInvoices(actor: AuthenticatedActor, query: InvoicesListQuery, ctx: RequestContext | null = null): Promise<InvoicesPage> {
    await this.require(actor, PERMISOS.INVOICES_READ, 'invoices.list', AUDIT_ENTITIES.FACTURA, null, ctx);
    return this.billing().listInvoices(actor, query, this.scopeFor(actor, PERMISOS.INVOICES_READ_ALL));
  }

  async createInvoice(actor: AuthenticatedActor, input: CreateInvoiceRequest, ctx: RequestContext): Promise<InvoiceDetail> {
    await this.requireClientAccess(actor, input.clienteId, PERMISOS.INVOICES_CREATE, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.create', ctx);
    return this.billing().createInvoice(actor, input, ctx);
  }

  async getInvoice(actor: AuthenticatedActor, id: string, ctx: RequestContext | null = null): Promise<InvoiceDetail> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_READ, PERMISOS.INVOICES_READ_ALL, 'invoices.get', ctx);
    return this.billing().getInvoice(actor, id);
  }

  async updateInvoice(actor: AuthenticatedActor, id: string, input: UpdateInvoiceRequest, ctx: RequestContext): Promise<InvoiceDetail> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_UPDATE, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.update', ctx);
    return this.billing().updateInvoice(actor, id, input, ctx);
  }

  async deleteInvoice(actor: AuthenticatedActor, id: string, ctx: RequestContext): Promise<{ id: string; eliminada: true }> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_UPDATE, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.delete', ctx);
    return this.billing().deleteInvoice(actor, id, ctx);
  }

  async getEmissionPreview(actor: AuthenticatedActor, id: string, query: EmissionPreviewQuery, ctx: RequestContext | null = null): Promise<EmissionPreviewDto> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_READ, PERMISOS.INVOICES_READ_ALL, 'invoices.emission_preview', ctx);
    return this.billing().getEmissionPreview(actor, id, query);
  }

  async requestInvoiceApproval(actor: AuthenticatedActor, id: string, input: RequestInvoiceApproval, ctx: RequestContext): Promise<InvoiceDetail> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_UPDATE, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.request_approval', ctx);
    return this.billing().requestInvoiceApproval(actor, id, input, ctx);
  }

  /**
   * Aprobación (FR-49): exige `invoices.approve` (Administrador+) y aplica la regla anti-autoaprobación (RB-07):
   * el solicitante no puede aprobar su propia factura si supera el umbral o lleva descuento extraordinario.
   */
  async approveInvoice(actor: AuthenticatedActor, id: string, input: ApproveInvoice, ctx: RequestContext): Promise<InvoiceDetail> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_APPROVE, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.approve', ctx);
    const facts = await this.need(this.deps.billingScope, 'billingScope').findInvoiceApprovalFacts(id);
    if (facts === null) throw new NotFoundError('La factura solicitada no existe.');
    const config = await this.need(this.deps.billingConfig, 'billingConfig').getConfig();
    if (config === null) throw new ServiceUnavailableError('La configuración del emisor no está cargada.');
    const thresholds = {
      umbralAprobacionImporteCents: cents(config.umbralAprobacionImporteCents),
      umbralAprobacionDescuentoBps: basisPoints(config.umbralAprobacionDescuentoBps),
      umbralAutoaprobacionCents: cents(config.umbralAutoaprobacionCents),
    };
    if (isForbiddenInvoiceSelfApproval(facts, actor.id, thresholds)) {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.INVOICES_APPROVE,
          reason: 'Autoaprobación denegada: la factura supera el umbral configurado o lleva un descuento extraordinario (RB-07).',
        },
        'invoices.approve',
        AUDIT_ENTITIES.FACTURA,
        id,
        ctx,
        {
          message: RB07_INVOICE_MESSAGE,
          details: { rule: 'RB-07' },
          auditExtra: {
            rule: 'RB-07',
            importeTotalCents: facts.importeTotalCents,
            importeTotalMonedaBaseCents: facts.importeTotalMonedaBaseCents,
            maxDescuentoLineaBps: facts.maxDescuentoLineaBps,
          },
        },
      );
    }
    return this.billing().approveInvoice(actor, id, input, ctx);
  }

  async rejectInvoiceApproval(actor: AuthenticatedActor, id: string, input: RejectInvoiceApproval, ctx: RequestContext): Promise<InvoiceDetail> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_APPROVE, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.reject_approval', ctx);
    return this.billing().rejectInvoiceApproval(actor, id, input, ctx);
  }

  async markInvoiceReady(actor: AuthenticatedActor, id: string, input: SimpleVersion, ctx: RequestContext): Promise<InvoiceDetail> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_UPDATE, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.mark_ready', ctx);
    return this.billing().markInvoiceReady(actor, id, input, ctx);
  }

  async returnInvoiceToDraft(actor: AuthenticatedActor, id: string, input: SimpleVersion, ctx: RequestContext): Promise<InvoiceDetail> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_UPDATE, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.return_to_draft', ctx);
    return this.billing().returnInvoiceToDraft(actor, id, input, ctx);
  }

  async emitInvoice(
    actor: AuthenticatedActor,
    id: string,
    input: EmitInvoiceRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<EmitInvoiceResponse>> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_EMIT, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.emit', ctx);
    return this.billing().emitInvoice(actor, id, input, ctx, idempotencyKey);
  }

  async cancelInvoice(actor: AuthenticatedActor, id: string, input: CancelInvoice, ctx: RequestContext): Promise<InvoiceDetail> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_UPDATE, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.cancel', ctx);
    return this.billing().cancelInvoice(actor, id, input, ctx);
  }

  async markInvoiceOverdue(actor: AuthenticatedActor, id: string, input: SimpleVersion, ctx: RequestContext): Promise<InvoiceDetail> {
    await this.requireInvoiceAccess(actor, id, PERMISOS.INVOICES_UPDATE, PERMISOS.INVOICES_UPDATE_ALL, 'invoices.mark_overdue', ctx);
    return this.billing().markInvoiceOverdue(actor, id, input, ctx);
  }

  /* --------------------------- PDFs, Documentos Privados y Adjuntos (SLICE-06) --------------------------- */

  private documentStorage(): IDocumentStorageService {
    return this.need(this.deps.documentStorage, 'documentStorage');
  }

  private requireCreditNoteAccess(
    actor: AuthenticatedActor,
    creditNoteId: string,
    permiso: PermisoCodigo,
    globalPermission: PermisoCodigo,
    operacion: string,
    ctx: RequestContext | null,
  ): Promise<void> {
    const resolver = this.need(this.deps.billingScope, 'billingScope');
    return this.requireOwnedResourceAccess(
      actor,
      {
        entidad: AUDIT_ENTITIES.FACTURA_RECTIFICATIVA,
        id: creditNoteId,
        notFoundMessage: 'La factura rectificativa solicitada no existe.',
        resolveClienteId: () => resolver.findCreditNoteClientId(creditNoteId),
      },
      permiso,
      globalPermission,
      operacion,
      ctx,
    );
  }

  async previewInvoicePdf(
    actor: AuthenticatedActor,
    invoiceId: string,
    ctx: RequestContext | null = null,
  ): Promise<{ bytes: Uint8Array; filename: string }> {
    await this.requireInvoiceAccess(actor, invoiceId, PERMISOS.INVOICES_READ, PERMISOS.INVOICES_READ_ALL, 'invoices.preview_pdf', ctx);
    return this.billing().previewInvoicePdf(actor, invoiceId);
  }

  async downloadInvoiceLegalPdf(actor: AuthenticatedActor, invoiceId: string, ctx: RequestContext): Promise<StoredDocumentStream> {
    await this.requireInvoiceAccess(actor, invoiceId, PERMISOS.DOCUMENTS_READ, PERMISOS.CLIENTS_READ_ALL, 'invoices.download_pdf', ctx);
    return this.billing().downloadInvoiceLegalPdf(actor, invoiceId, ctx);
  }

  downloadDocument(actor: AuthenticatedActor, documentId: string, ctx: RequestContext): Promise<StoredDocumentStream> {
    // Delegación directa en SecureDocumentProxy (verifica DOCUMENTS_READ + cartera/delegaciones + auditoría DOCUMENT_DOWNLOADED).
    return this.documentStorage().download(actor, documentId, ctx);
  }

  deleteDocument(actor: AuthenticatedActor, documentId: string, ctx: RequestContext): Promise<{ deleted: true; documentId: string }> {
    // Delegación directa en SecureDocumentProxy (verifica DOCUMENTS_DELETE + cartera + inmutabilidad + auditoría DOCUMENT_DELETED).
    return this.documentStorage().deleteAttachment(actor, documentId, ctx);
  }

  async listClientAttachments(actor: AuthenticatedActor, clientId: string, ctx: RequestContext): Promise<DocumentDto[]> {
    const exists = await this.need(this.deps.portfolioResolver, 'portfolioResolver').resolveClientAccess(actor.id, clientId);
    if (exists === null) throw new NotFoundError('El cliente solicitado no existe.');
    return this.documentStorage().listAttachments(actor, 'CLIENTE', clientId, clientId, ctx);
  }

  /**
   * Subida de adjuntos (FR-85): se autoriza (permiso + cartera, con `AUTHZ_DENIED` si procede) ANTES de leer
   * el cuerpo multipart (`readFile`), de modo que un actor sin acceso nunca hace que el Worker cargue el archivo.
   * `SecureDocumentProxy` repite el control (defensa en profundidad) y valida la política de archivos.
   */
  async uploadClientAttachment(actor: AuthenticatedActor, clientId: string, readFile: AttachmentFileReader, ctx: RequestContext): Promise<DocumentDto> {
    const exists = await this.need(this.deps.portfolioResolver, 'portfolioResolver').resolveClientAccess(actor.id, clientId);
    if (exists === null) throw new NotFoundError('El cliente solicitado no existe.');
    await this.requireClientAccess(actor, clientId, PERMISOS.DOCUMENTS_UPLOAD, PERMISOS.CLIENTS_READ_ALL, 'documents.upload', ctx);
    const file = await readFile();
    return this.documentStorage().uploadAttachment(
      actor,
      { entidadTipo: 'CLIENTE', entidadId: clientId, clienteId: clientId, ...file },
      ctx,
    );
  }

  async listInvoiceAttachments(actor: AuthenticatedActor, invoiceId: string, ctx: RequestContext): Promise<DocumentDto[]> {
    const clienteId = await this.need(this.deps.billingScope, 'billingScope').findInvoiceClientId(invoiceId);
    if (clienteId === null) throw new NotFoundError('La factura solicitada no existe.');
    return this.documentStorage().listAttachments(actor, 'FACTURA', invoiceId, clienteId, ctx);
  }

  async uploadInvoiceAttachment(actor: AuthenticatedActor, invoiceId: string, readFile: AttachmentFileReader, ctx: RequestContext): Promise<DocumentDto> {
    const clienteId = await this.need(this.deps.billingScope, 'billingScope').findInvoiceClientId(invoiceId);
    if (clienteId === null) throw new NotFoundError('La factura solicitada no existe.');
    await this.requireInvoiceAccess(actor, invoiceId, PERMISOS.DOCUMENTS_UPLOAD, PERMISOS.CLIENTS_READ_ALL, 'documents.upload', ctx);
    const file = await readFile();
    return this.documentStorage().uploadAttachment(
      actor,
      { entidadTipo: 'FACTURA', entidadId: invoiceId, clienteId, ...file },
      ctx,
    );
  }

  async listQuoteAttachments(actor: AuthenticatedActor, quoteId: string, ctx: RequestContext): Promise<DocumentDto[]> {
    const clienteId = await this.need(this.deps.billingScope, 'billingScope').findQuoteClientId(quoteId);
    if (clienteId === null) throw new NotFoundError('El presupuesto solicitado no existe.');
    return this.documentStorage().listAttachments(actor, 'PRESUPUESTO', quoteId, clienteId, ctx);
  }

  async uploadQuoteAttachment(actor: AuthenticatedActor, quoteId: string, readFile: AttachmentFileReader, ctx: RequestContext): Promise<DocumentDto> {
    const clienteId = await this.need(this.deps.billingScope, 'billingScope').findQuoteClientId(quoteId);
    if (clienteId === null) throw new NotFoundError('El presupuesto solicitado no existe.');
    await this.requireQuoteAccess(actor, quoteId, PERMISOS.DOCUMENTS_UPLOAD, PERMISOS.CLIENTS_READ_ALL, 'documents.upload', ctx);
    const file = await readFile();
    return this.documentStorage().uploadAttachment(
      actor,
      { entidadTipo: 'PRESUPUESTO', entidadId: quoteId, clienteId, ...file },
      ctx,
    );
  }

  /* --------------------------- Facturas Rectificativas (SLICE-06, FR-87) --------------------------- */

  async listCreditNotes(actor: AuthenticatedActor, query: CreditNotesListQuery, ctx: RequestContext | null = null): Promise<CreditNotesListResponse> {
    await this.require(actor, PERMISOS.CREDIT_NOTES_READ, 'credit_notes.list', AUDIT_ENTITIES.FACTURA_RECTIFICATIVA, null, ctx);
    return this.billing().listCreditNotes(actor, query, this.scopeFor(actor, PERMISOS.CREDIT_NOTES_READ_ALL));
  }

  async listInvoiceCreditNotes(actor: AuthenticatedActor, invoiceId: string, ctx: RequestContext | null = null): Promise<InvoiceCreditNotesResponse> {
    await this.requireInvoiceAccess(actor, invoiceId, PERMISOS.CREDIT_NOTES_READ, PERMISOS.CREDIT_NOTES_READ_ALL, 'invoices.credit_notes.list', ctx);
    return this.billing().listInvoiceCreditNotes(actor, invoiceId);
  }

  async requestCreditNote(
    actor: AuthenticatedActor,
    invoiceId: string,
    input: CreateCreditNoteRequest,
    ctx: RequestContext,
  ): Promise<CreditNoteDetail> {
    await this.requireInvoiceAccess(actor, invoiceId, PERMISOS.CREDIT_NOTES_REQUEST, PERMISOS.CREDIT_NOTES_READ_ALL, 'invoices.credit_notes.request', ctx);
    return this.billing().requestCreditNote(actor, invoiceId, input, ctx);
  }

  async getCreditNote(actor: AuthenticatedActor, id: string, ctx: RequestContext | null = null): Promise<CreditNoteDetail> {
    await this.requireCreditNoteAccess(actor, id, PERMISOS.CREDIT_NOTES_READ, PERMISOS.CREDIT_NOTES_READ_ALL, 'credit_notes.get', ctx);
    return this.billing().getCreditNote(actor, id);
  }

  /**
   * Aprobación y emisión de rectificativa (FR-87): exclusivo `ADMINISTRADOR`+ con regla anti-autoaprobación `RB-07`.
   */
  async approveAndEmitCreditNote(
    actor: AuthenticatedActor,
    id: string,
    input: ApproveAndEmitCreditNoteRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<ApproveCreditNoteResponse>> {
    await this.require(actor, PERMISOS.CREDIT_NOTES_APPROVE, 'credit_notes.approve_and_emit', AUDIT_ENTITIES.FACTURA_RECTIFICATIVA, id, ctx);
    const facts = await this.need(this.deps.billingScope, 'billingScope').findCreditNoteApprovalFacts(id);
    if (facts === null) throw new NotFoundError('La factura rectificativa solicitada no existe.');
    const config = await this.need(this.deps.billingConfig, 'billingConfig').getConfig();
    if (config === null) throw new ServiceUnavailableError('La configuración del emisor no está cargada.');

    const importeBase = facts.importeMonedaBaseCents ?? facts.importeRectificacionCents;
    if (isForbiddenCreditNoteSelfApproval({ solicitadoPorUsuarioId: facts.solicitadoPorUsuarioId, importeMonedaBaseCents: importeBase }, actor.id, config.umbralAutoaprobacionCents)) {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.CREDIT_NOTES_APPROVE,
          reason: 'Autoaprobación denegada: la factura rectificativa supera el umbral de autoaprobación configurado (RB-07).',
        },
        'credit_notes.approve_and_emit',
        AUDIT_ENTITIES.FACTURA_RECTIFICATIVA,
        id,
        ctx,
        {
          message: CREDIT_NOTE_MESSAGES.RB07_SELF_APPROVAL,
          details: { rule: 'SELF_APPROVAL_FORBIDDEN', umbralAutoaprobacionCents: config.umbralAutoaprobacionCents, importeMonedaBaseCents: importeBase },
          auditExtra: { rule: 'SELF_APPROVAL_FORBIDDEN', importeMonedaBaseCents: importeBase, umbralAutoaprobacionCents: config.umbralAutoaprobacionCents },
        },
      );
    }
    return this.billing().approveAndEmitCreditNote(actor, id, input, ctx, idempotencyKey);
  }

  async rejectCreditNote(
    actor: AuthenticatedActor,
    id: string,
    input: RejectCreditNoteRequest,
    ctx: RequestContext,
  ): Promise<CreditNoteDetail> {
    await this.require(actor, PERMISOS.CREDIT_NOTES_APPROVE, 'credit_notes.reject', AUDIT_ENTITIES.FACTURA_RECTIFICATIVA, id, ctx);
    return this.billing().rejectCreditNote(actor, id, input, ctx);
  }

  /* ----------------------- Comunicaciones, Calendario y Plantillas (SLICE-07) ----------------------- */

  private communications(): IComunicacionesFacade {
    return this.need(this.deps.communications, 'communications');
  }

  private async requireDeliveryAccess(
    actor: AuthenticatedActor,
    deliveryId: string,
    permiso: PermisoCodigo,
    globalPermission: PermisoCodigo,
    operacion: string,
    ctx: RequestContext | null,
  ): Promise<void> {
    await this.require(actor, permiso, operacion, AUDIT_ENTITIES.REGISTRO_ENVIO, deliveryId, ctx);
    if (this.has(actor, globalPermission)) return;
    const scopeInfo = await this.need(this.deps.communicationsScope, 'communicationsScope').findDeliveryScopeInfo(deliveryId);
    if (scopeInfo === null) throw new NotFoundError('El registro de envío solicitado no existe.');
    if (scopeInfo.clienteId === null) {
      return this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: globalPermission,
          reason: 'El envío de prueba no pertenece a una cartera asignada; requiere observabilidad global.',
        },
        operacion,
        AUDIT_ENTITIES.REGISTRO_ENVIO,
        deliveryId,
        ctx,
      );
    }
    const clienteId = scopeInfo.clienteId;
    const info = await this.need(this.deps.portfolioResolver, 'portfolioResolver').resolveClientAccess(actor.id, clienteId);
    if (info === null) throw new NotFoundError('El cliente solicitado no existe.');
    const decision = this.deps.accessControl.canAccessClient(actor, {
      clienteId,
      assignedUserId: info.assignedUserId,
      delegations: info.delegations,
      today: this.today(),
      globalPermission,
    });
    if (!decision.allowed) {
      await this.deny(
        actor,
        { allowed: false, permisoRequerido: permiso, reason: decision.reason },
        operacion,
        AUDIT_ENTITIES.REGISTRO_ENVIO,
        deliveryId,
        ctx,
        { message: OUT_OF_SCOPE_MESSAGE, auditExtra: { clienteId } },
      );
    }
  }

  // Calendario Laboral
  async listCalendars(actor: AuthenticatedActor, query: ListCalendarsQuery, ctx: RequestContext | null = null): Promise<CalendarSummary[]> {
    await this.require(actor, PERMISOS.CALENDAR_READ, 'calendar.list', AUDIT_ENTITIES.CALENDARIO_LABORAL, null, ctx);
    return this.communications().listCalendars(query);
  }

  async getCalendar(actor: AuthenticatedActor, id: string, ctx: RequestContext | null = null): Promise<CalendarDetail> {
    await this.require(actor, PERMISOS.CALENDAR_READ, 'calendar.get', AUDIT_ENTITIES.CALENDARIO_LABORAL, id, ctx);
    return this.communications().getCalendar(id);
  }

  async createCalendar(actor: AuthenticatedActor, input: CreateCalendarRequest, ctx: RequestContext): Promise<CalendarDetail> {
    await this.require(actor, PERMISOS.CALENDAR_MANAGE, 'calendar.create', AUDIT_ENTITIES.CALENDARIO_LABORAL, null, ctx);
    return this.communications().createCalendar(actor, input, ctx);
  }

  async updateCalendar(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateCalendarRequest,
    ctx: RequestContext,
  ): Promise<CalendarDetail> {
    await this.require(actor, PERMISOS.CALENDAR_MANAGE, 'calendar.update', AUDIT_ENTITIES.CALENDARIO_LABORAL, id, ctx);
    return this.communications().updateCalendar(actor, id, input, ctx);
  }

  async addCalendarHoliday(
    actor: AuthenticatedActor,
    calendarioId: string,
    input: CreateHolidayRequest,
    ctx: RequestContext,
  ): Promise<HolidayPublic> {
    await this.require(actor, PERMISOS.CALENDAR_MANAGE, 'calendar.holidays.create', AUDIT_ENTITIES.FESTIVO_CALENDARIO, calendarioId, ctx);
    return this.communications().addHoliday(actor, calendarioId, input, ctx);
  }

  async deleteCalendarHoliday(
    actor: AuthenticatedActor,
    calendarioId: string,
    holidayId: string,
    ctx: RequestContext,
  ): Promise<{ id: string; calendarioId: string; eliminado: true }> {
    await this.require(actor, PERMISOS.CALENDAR_MANAGE, 'calendar.holidays.delete', AUDIT_ENTITIES.FESTIVO_CALENDARIO, holidayId, ctx);
    return this.communications().deleteHoliday(actor, calendarioId, holidayId, ctx);
  }

  async checkBusinessDay(
    actor: AuthenticatedActor,
    fecha: BusinessDate,
    pais: string,
    ctx: RequestContext | null = null,
  ): Promise<BusinessDayCheckResult> {
    await this.require(actor, PERMISOS.CALENDAR_READ, 'calendar.check_business_day', AUDIT_ENTITIES.CALENDARIO_LABORAL, null, ctx);
    return this.communications().checkBusinessDay(fecha, pais);
  }

  // Plantillas de Notificación
  async listTemplates(actor: AuthenticatedActor, query: ListTemplatesQuery, ctx: RequestContext | null = null): Promise<TemplatesListResponse> {
    await this.require(actor, PERMISOS.TEMPLATES_READ, 'templates.list', AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, null, ctx);
    return this.communications().listTemplates(query);
  }

  async getTemplate(actor: AuthenticatedActor, id: string, ctx: RequestContext | null = null): Promise<TemplateDetail> {
    await this.require(actor, PERMISOS.TEMPLATES_READ, 'templates.get', AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, id, ctx);
    return this.communications().getTemplate(id);
  }

  async createTemplate(actor: AuthenticatedActor, input: CreateTemplateRequest, ctx: RequestContext): Promise<TemplateDetail> {
    await this.require(actor, PERMISOS.TEMPLATES_MANAGE, 'templates.create', AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, null, ctx);
    return this.communications().createTemplate(actor, input, ctx);
  }

  async updateTemplate(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateTemplateRequest,
    ctx: RequestContext,
  ): Promise<TemplateDetail> {
    await this.require(actor, PERMISOS.TEMPLATES_MANAGE, 'templates.update', AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, id, ctx);
    return this.communications().updateTemplate(actor, id, input, ctx);
  }

  async restoreTemplateVersion(
    actor: AuthenticatedActor,
    id: string,
    input: RestoreTemplateVersionRequest,
    ctx: RequestContext,
  ): Promise<TemplateDetail> {
    await this.require(actor, PERMISOS.TEMPLATES_MANAGE, 'templates.restore_version', AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, id, ctx);
    return this.communications().restoreTemplateVersion(actor, id, input, ctx);
  }

  async previewTemplate(
    actor: AuthenticatedActor,
    id: string,
    input: PreviewTemplateRequest,
    ctx: RequestContext | null = null,
  ): Promise<TemplatePreviewResponse['preview']> {
    await this.require(actor, PERMISOS.TEMPLATES_READ, 'templates.preview', AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, id, ctx);
    if (input.facturaId !== undefined) {
      await this.requireInvoiceAccess(actor, input.facturaId, PERMISOS.INVOICES_READ, PERMISOS.INVOICES_READ_ALL, 'templates.preview', ctx);
    }
    return this.communications().previewTemplate(actor, id, input);
  }

  async testSendTemplate(
    actor: AuthenticatedActor,
    id: string,
    input: TestSendTemplateRequest,
    ctx: RequestContext,
  ): Promise<DeliveryDetail> {
    await this.require(actor, PERMISOS.TEMPLATES_MANAGE, 'templates.test_send', AUDIT_ENTITIES.PLANTILLA_NOTIFICACION, id, ctx);
    if (input.facturaId !== undefined) {
      await this.requireInvoiceAccess(actor, input.facturaId, PERMISOS.INVOICES_READ, PERMISOS.INVOICES_READ_ALL, 'templates.test_send', ctx);
    }
    return this.communications().testSendTemplate(actor, id, input, ctx);
  }

  // Envíos, Reintentos y Control de Recordatorios
  async listDeliveries(
    actor: AuthenticatedActor,
    query: ListDeliveriesQuery,
    ctx: RequestContext | null = null,
  ): Promise<DeliveriesListResponse> {
    await this.require(actor, PERMISOS.COMMUNICATIONS_READ, 'communications.list', AUDIT_ENTITIES.REGISTRO_ENVIO, null, ctx);
    return this.communications().listDeliveries(query, this.scopeFor(actor, PERMISOS.COMMUNICATIONS_READ_ALL));
  }

  async getDelivery(actor: AuthenticatedActor, id: string, ctx: RequestContext | null = null): Promise<DeliveryDetail> {
    await this.requireDeliveryAccess(actor, id, PERMISOS.COMMUNICATIONS_READ, PERMISOS.COMMUNICATIONS_READ_ALL, 'communications.get', ctx);
    return this.communications().getDelivery(id);
  }

  async retryDelivery(
    actor: AuthenticatedActor,
    id: string,
    input: RetryDeliveryRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<RetryDeliveryResponse>> {
    await this.requireDeliveryAccess(actor, id, PERMISOS.COMMUNICATIONS_RETRY, PERMISOS.COMMUNICATIONS_READ_ALL, 'communications.retry', ctx);
    return this.communications().retryDelivery(actor, id, input, ctx, idempotencyKey);
  }

  async sendInvoice(
    actor: AuthenticatedActor,
    invoiceId: string,
    input: SendInvoiceDeliveryRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<SendInvoiceDeliveryResponse>> {
    await this.requireInvoiceAccess(actor, invoiceId, PERMISOS.COMMUNICATIONS_SEND, PERMISOS.COMMUNICATIONS_READ_ALL, 'invoices.send', ctx);
    return this.communications().sendInvoice(actor, invoiceId, input, ctx, idempotencyKey);
  }

  async getInvoiceDeliveries(
    actor: AuthenticatedActor,
    invoiceId: string,
    ctx: RequestContext | null = null,
  ): Promise<InvoiceDeliveriesResponse> {
    await this.requireInvoiceAccess(actor, invoiceId, PERMISOS.COMMUNICATIONS_READ, PERMISOS.COMMUNICATIONS_READ_ALL, 'invoices.deliveries', ctx);
    return this.communications().getInvoiceDeliveries(invoiceId);
  }

  async pauseInvoiceReminders(
    actor: AuthenticatedActor,
    invoiceId: string,
    input: PauseRemindersRequest,
    ctx: RequestContext,
  ): Promise<CommunicationControlPublic> {
    await this.require(actor, PERMISOS.COMMUNICATIONS_PAUSE_REMINDERS, 'invoices.reminders.pause', AUDIT_ENTITIES.CONTROL_COMUNICACION_FACTURA, invoiceId, ctx);
    return this.communications().pauseInvoiceReminders(actor, invoiceId, input, ctx);
  }

  async resumeInvoiceReminders(
    actor: AuthenticatedActor,
    invoiceId: string,
    input: ResumeRemindersRequest,
    ctx: RequestContext,
  ): Promise<CommunicationControlPublic> {
    await this.require(actor, PERMISOS.COMMUNICATIONS_PAUSE_REMINDERS, 'invoices.reminders.resume', AUDIT_ENTITIES.CONTROL_COMUNICACION_FACTURA, invoiceId, ctx);
    return this.communications().resumeInvoiceReminders(actor, invoiceId, input, ctx);
  }

  /* ------------------------------------ Automatización Batch y Panel de Salud (SLICE-08) ------------------------------------ */

  private batch(): IBatchOrchestrationFacade {
    return this.need(this.deps.batch, 'batch');
  }

  async listBatchTasks(
    actor: AuthenticatedActor,
    query: ListBatchTasksQuery,
    ctx: RequestContext | null = null,
  ): Promise<BatchTasksListResponse> {
    await this.require(actor, PERMISOS.BATCH_READ, 'batch.tasks.list', AUDIT_ENTITIES.TAREA_BATCH, null, ctx);
    return this.batch().listTasks(query);
  }

  async getBatchTask(
    actor: AuthenticatedActor,
    id: string,
    query: GetBatchTaskQuery,
    ctx: RequestContext | null = null,
  ): Promise<BatchTaskDetailResponse> {
    await this.require(actor, PERMISOS.BATCH_READ, 'batch.tasks.get', AUDIT_ENTITIES.TAREA_BATCH, id, ctx);
    return this.batch().getTask(id, query);
  }

  async previewBatchTask(
    actor: AuthenticatedActor,
    input: PreviewBatchTaskRequest,
    ctx: RequestContext,
  ): Promise<BatchPreviewResponse> {
    await this.require(actor, PERMISOS.BATCH_EXECUTE, 'batch.preview', AUDIT_ENTITIES.TAREA_BATCH, null, ctx);
    return this.batch().previewTask(input);
  }

  async runBatchTask(
    actor: AuthenticatedActor,
    input: RunBatchTaskRequest,
    ctx: RequestContext,
  ): Promise<{ statusCode: 200 | 201; body: BatchRunResponse }> {
    await this.require(actor, PERMISOS.BATCH_EXECUTE, 'batch.run', AUDIT_ENTITIES.TAREA_BATCH, null, ctx);
    return this.batch().runManualTask(actor, input, ctx);
  }

  async resumeBatchTask(
    actor: AuthenticatedActor,
    id: string,
    input: ResumeBatchTaskRequest,
    ctx: RequestContext,
  ): Promise<BatchRunResponse> {
    await this.require(actor, PERMISOS.BATCH_EXECUTE, 'batch.tasks.resume', AUDIT_ENTITIES.TAREA_BATCH, id, ctx);
    return this.batch().resumeTask(actor, id, input, ctx);
  }

  async getSystemHealthPanel(
    actor: AuthenticatedActor,
    ctx: RequestContext | null = null,
  ): Promise<SystemHealthPanelResponse> {
    await this.require(actor, PERMISOS.SYSTEM_HEALTH_DETAILED, 'system.health_panel', AUDIT_ENTITIES.SISTEMA, null, ctx);
    return this.batch().getSystemHealthPanel();
  }

  /* ----------------------- Pagos, Conciliación, Incidencias e Incobrables (SLICE-09) ----------------------- */

  private payments(): IConciliacionFacade {
    return this.need(this.deps.payments, 'payments');
  }

  private async requirePaymentEventAccess(
    actor: AuthenticatedActor,
    eventId: string,
    permiso: PermisoCodigo,
    operacion: string,
    ctx: RequestContext | null,
  ): Promise<void> {
    await this.require(actor, permiso, operacion, AUDIT_ENTITIES.EVENTO_COBRO, eventId, ctx);
    if (this.has(actor, PERMISOS.PAYMENTS_READ_ALL)) return;

    const scopeInfo = await this.need(this.deps.paymentsScope, 'paymentsScope').findPaymentEventScopeInfo(eventId);
    if (scopeInfo === null) throw new NotFoundError('El movimiento de cobro solicitado no existe.');

    // Q-09 / FR-65: la bandeja de administración es estrictamente exclusiva de roles administrativos.
    if (scopeInfo.enrutamientoAlerta === 'BANDEJA_ADMINISTRACION') {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.PAYMENTS_READ_ALL,
          reason: 'Cobro ambiguo en BANDEJA_ADMINISTRACION restringido a roles administrativos (FR-65, Q-09).',
        },
        operacion,
        AUDIT_ENTITIES.EVENTO_COBRO,
        eventId,
        ctx,
        {
          message: 'Este movimiento de cobro está retenido en la bandeja de administración y solo puede ser consultado o gestionado por un Administrador (Q-09).',
          auditExtra: { enrutamientoAlerta: 'BANDEJA_ADMINISTRACION' },
        },
      );
    }

    const today = this.today();
    const portfolio = this.need(this.deps.portfolioResolver, 'portfolioResolver');

    if (scopeInfo.enrutamientoAlerta === 'RESPONSABLE_CARTERA' && scopeInfo.responsableAlertaUsuarioId !== null) {
      if (scopeInfo.responsableAlertaUsuarioId === actor.id) return;
      const delegations = await portfolio.findActiveDelegationsForReceptor(actor.id);
      const hasFullDelegation = delegations.some(
        (d) =>
          d.activa &&
          d.cedenteUsuarioId === scopeInfo.responsableAlertaUsuarioId &&
          d.clienteId === null &&
          d.fechaInicio <= today &&
          d.fechaFin >= today,
      );
      if (hasFullDelegation) return;
    }

    for (const clienteId of scopeInfo.linkedClientIds) {
      const info = await portfolio.resolveClientAccess(actor.id, clienteId);
      if (info === null) continue;
      const decision = this.deps.accessControl.canAccessClient(actor, {
        clienteId,
        assignedUserId: info.assignedUserId,
        delegations: info.delegations,
        today,
        globalPermission: PERMISOS.PAYMENTS_READ_ALL,
      });
      if (decision.allowed) return;
    }

    await this.deny(
      actor,
      {
        allowed: false,
        permisoRequerido: permiso,
        reason: 'El movimiento de cobro no pertenece a la cartera asignada ni a una delegación vigente del actor (Q-09).',
      },
      operacion,
      AUDIT_ENTITIES.EVENTO_COBRO,
      eventId,
      ctx,
      {
        message: 'No tiene acceso a este movimiento de cobro: no pertenece a su cartera ni a una delegación temporal vigente.',
        auditExtra: { enrutamientoAlerta: scopeInfo.enrutamientoAlerta },
      },
    );
  }

  /**
   * Comprobación anticipada de `payments.ingest` para que las rutas de ingesta respondan `403` (con
   * `AUTHZ_DENIED` auditado) antes de validar o adaptar el cuerpo de la petición.
   */
  async assertCanIngestPayments(actor: AuthenticatedActor, ctx: RequestContext | null = null): Promise<void> {
    await this.require(actor, PERMISOS.PAYMENTS_INGEST, 'payments.ingest', AUDIT_ENTITIES.EVENTO_COBRO, null, ctx);
  }

  async ingestPaymentEvent(
    actor: AuthenticatedActor,
    normalizedEvent: NormalizedPaymentEvent,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<IngestPaymentResponse>> {
    await this.require(actor, PERMISOS.PAYMENTS_INGEST, 'payments.ingest', AUDIT_ENTITIES.EVENTO_COBRO, null, ctx);
    return this.payments().ingestAndProcessPayment(actor, normalizedEvent, ctx, idempotencyKey);
  }

  async listPaymentEvents(
    actor: AuthenticatedActor,
    query: ListPaymentEventsQuery,
    ctx: RequestContext | null = null,
  ): Promise<PaymentEventsListResponse> {
    await this.require(actor, PERMISOS.PAYMENTS_READ, 'payments.events.list', AUDIT_ENTITIES.EVENTO_COBRO, null, ctx);
    return this.payments().listPaymentEvents(actor, query, this.scopeFor(actor, PERMISOS.PAYMENTS_READ_ALL));
  }

  async getPaymentEvent(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext | null = null,
  ): Promise<PaymentEventDetailDto> {
    await this.requirePaymentEventAccess(actor, id, PERMISOS.PAYMENTS_READ, 'payments.events.get', ctx);
    return this.payments().getPaymentEvent(actor, id, ctx);
  }

  async reconcilePaymentManually(
    actor: AuthenticatedActor,
    eventId: string,
    input: ManualReconcilePaymentInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<PaymentEventDetailDto>> {
    await this.requirePaymentEventAccess(actor, eventId, PERMISOS.PAYMENTS_RECONCILE, 'payments.events.reconcile', ctx);
    if (!this.has(actor, PERMISOS.PAYMENTS_READ_ALL)) {
      for (const alloc of input.imputaciones) {
        await this.requireInvoiceAccess(
          actor,
          alloc.facturaId,
          PERMISOS.PAYMENTS_RECONCILE,
          PERMISOS.PAYMENTS_READ_ALL,
          'payments.events.reconcile',
          ctx,
        );
      }
    }
    return this.payments().reconcileManually(actor, eventId, input, ctx, idempotencyKey);
  }

  async revertPaymentReconciliation(
    actor: AuthenticatedActor,
    reconciliationId: string,
    input: RevertReconciliationInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<RevertReconciliationResponse>> {
    await this.require(actor, PERMISOS.PAYMENTS_REVERT, 'payments.reconciliations.revert', AUDIT_ENTITIES.CONCILIACION_PAGO, reconciliationId, ctx);
    // SLICE-10: si la Operativa Diaria está compuesta, la reversión se ejecuta como `RevertirConciliacionCommand`
    // (patrón Command) para trazabilidad unificada en `comandos_ejecutados`.
    if (this.deps.operations !== undefined) {
      return this.deps.operations.revertReconciliation(actor, reconciliationId, input, ctx, idempotencyKey);
    }
    return this.payments().revertReconciliation(actor, reconciliationId, input, ctx, idempotencyKey);
  }

  async getInvoicePaymentSummary(
    actor: AuthenticatedActor,
    facturaId: string,
    ctx: RequestContext | null = null,
  ): Promise<InvoicePaymentSummaryDto> {
    await this.requireInvoiceAccess(actor, facturaId, PERMISOS.PAYMENTS_READ, PERMISOS.PAYMENTS_READ_ALL, 'payments.invoices.summary', ctx);
    return this.payments().getInvoicePaymentSummary(actor, facturaId);
  }

  // Incidencias de facturación
  async listIncidents(
    actor: AuthenticatedActor,
    query: ListIncidentsQuery,
    ctx: RequestContext | null = null,
  ): Promise<IncidentsListResponse> {
    await this.require(actor, PERMISOS.INCIDENTS_READ, 'incidents.list', AUDIT_ENTITIES.INCIDENCIA_FACTURACION, null, ctx);
    return this.payments().listIncidents(actor, query, this.scopeFor(actor, PERMISOS.INCIDENTS_READ_ALL));
  }

  async createIncident(
    actor: AuthenticatedActor,
    input: CreateIncidentInput,
    ctx: RequestContext,
  ): Promise<IncidentDto> {
    await this.requireClientAccess(actor, input.clienteId, PERMISOS.INCIDENTS_MANAGE, PERMISOS.INCIDENTS_MANAGE_ALL, 'incidents.create', ctx);
    if (input.pausarRecordatorios) {
      await this.require(
        actor,
        PERMISOS.COMMUNICATIONS_PAUSE_REMINDERS,
        'incidents.create.pause_reminders',
        AUDIT_ENTITIES.INCIDENCIA_FACTURACION,
        null,
        ctx,
      );
    }
    return this.payments().createIncident(actor, input, ctx);
  }

  async getIncident(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext | null = null,
  ): Promise<IncidentDto> {
    const scopeResolver = this.need(this.deps.paymentsScope, 'paymentsScope');
    await this.requireOwnedResourceAccess(
      actor,
      {
        entidad: AUDIT_ENTITIES.INCIDENCIA_FACTURACION,
        id,
        notFoundMessage: 'La incidencia solicitada no existe.',
        resolveClienteId: () => scopeResolver.findIncidentClientId(id),
      },
      PERMISOS.INCIDENTS_READ,
      PERMISOS.INCIDENTS_READ_ALL,
      'incidents.get',
      ctx,
    );
    return this.payments().getIncident(actor, id);
  }

  async updateIncident(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateIncidentInput,
    ctx: RequestContext,
  ): Promise<IncidentDto> {
    const scopeResolver = this.need(this.deps.paymentsScope, 'paymentsScope');
    await this.requireOwnedResourceAccess(
      actor,
      {
        entidad: AUDIT_ENTITIES.INCIDENCIA_FACTURACION,
        id,
        notFoundMessage: 'La incidencia solicitada no existe.',
        resolveClienteId: () => scopeResolver.findIncidentClientId(id),
      },
      PERMISOS.INCIDENTS_MANAGE,
      PERMISOS.INCIDENTS_MANAGE_ALL,
      'incidents.update',
      ctx,
    );
    return this.payments().updateIncident(actor, id, input, ctx);
  }

  async toggleIncidentRemindersPause(
    actor: AuthenticatedActor,
    id: string,
    input: ToggleIncidentRemindersPauseInput,
    ctx: RequestContext,
  ): Promise<IncidentDto> {
    await this.require(
      actor,
      PERMISOS.COMMUNICATIONS_PAUSE_REMINDERS,
      'incidents.reminders_pause',
      AUDIT_ENTITIES.INCIDENCIA_FACTURACION,
      id,
      ctx,
    );
    return this.payments().toggleIncidentRemindersPause(actor, id, input, ctx);
  }

  async resolveIncident(
    actor: AuthenticatedActor,
    id: string,
    input: ResolveIncidentInput,
    ctx: RequestContext,
  ): Promise<IncidentDto> {
    const scopeResolver = this.need(this.deps.paymentsScope, 'paymentsScope');
    await this.requireOwnedResourceAccess(
      actor,
      {
        entidad: AUDIT_ENTITIES.INCIDENCIA_FACTURACION,
        id,
        notFoundMessage: 'La incidencia solicitada no existe.',
        resolveClienteId: () => scopeResolver.findIncidentClientId(id),
      },
      PERMISOS.INCIDENTS_MANAGE,
      PERMISOS.INCIDENTS_MANAGE_ALL,
      'incidents.resolve',
      ctx,
    );
    if (input.reanudarRecordatorios) {
      await this.require(
        actor,
        PERMISOS.COMMUNICATIONS_PAUSE_REMINDERS,
        'incidents.resolve.resume_reminders',
        AUDIT_ENTITIES.INCIDENCIA_FACTURACION,
        id,
        ctx,
      );
    }
    return this.payments().resolveIncident(actor, id, input, ctx);
  }

  // Expedientes de deuda incobrable
  async listBadDebtCases(
    actor: AuthenticatedActor,
    query: ListBadDebtCasesQuery,
    ctx: RequestContext | null = null,
  ): Promise<BadDebtCasesListResponse> {
    await this.require(actor, PERMISOS.BAD_DEBT_READ, 'bad_debt.list', AUDIT_ENTITIES.EXPEDIENTE_INCOBRABLE, null, ctx);
    return this.payments().listBadDebtCases(actor, query, this.scopeFor(actor, PERMISOS.BAD_DEBT_READ_ALL));
  }

  async createBadDebtCase(
    actor: AuthenticatedActor,
    input: CreateBadDebtCaseInput,
    ctx: RequestContext,
  ): Promise<BadDebtCaseDto> {
    await this.requireInvoiceAccess(actor, input.facturaId, PERMISOS.BAD_DEBT_REQUEST, PERMISOS.BAD_DEBT_READ_ALL, 'bad_debt.create', ctx);
    return this.payments().createBadDebtCase(actor, input, ctx);
  }

  async getBadDebtCase(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext | null = null,
  ): Promise<BadDebtCaseDto> {
    const scopeResolver = this.need(this.deps.paymentsScope, 'paymentsScope');
    await this.requireOwnedResourceAccess(
      actor,
      {
        entidad: AUDIT_ENTITIES.EXPEDIENTE_INCOBRABLE,
        id,
        notFoundMessage: 'El expediente de deuda incobrable solicitado no existe.',
        resolveClienteId: () => scopeResolver.findBadDebtCaseClientId(id),
      },
      PERMISOS.BAD_DEBT_READ,
      PERMISOS.BAD_DEBT_READ_ALL,
      'bad_debt.get',
      ctx,
    );
    return this.payments().getBadDebtCase(actor, id);
  }

  async approveBadDebtCase(
    actor: AuthenticatedActor,
    id: string,
    input: ApproveBadDebtCaseInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<BadDebtCaseDto>> {
    await this.require(actor, PERMISOS.BAD_DEBT_APPROVE, 'bad_debt.approve', AUDIT_ENTITIES.EXPEDIENTE_INCOBRABLE, id, ctx);
    const facts = await this.need(this.deps.paymentsScope, 'paymentsScope').findBadDebtApprovalFacts(id);
    if (facts === null) throw new NotFoundError('El expediente de deuda incobrable solicitado no existe.');
    const config = await this.need(this.deps.billingConfig, 'billingConfig').getConfig();
    if (config === null) throw new ServiceUnavailableError('La configuración del emisor no está cargada.');

    if (isForbiddenBadDebtSelfApproval(facts, actor.id, config.umbralAutoaprobacionCents)) {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.BAD_DEBT_APPROVE,
          reason: 'Autoaprobación denegada: el expediente de deuda incobrable supera el umbral de autoaprobación configurado (RB-07).',
        },
        'bad_debt.approve',
        AUDIT_ENTITIES.EXPEDIENTE_INCOBRABLE,
        id,
        ctx,
        {
          message: BAD_DEBT_MESSAGES.RB07_SELF_APPROVAL,
          details: {
            rule: 'SELF_APPROVAL_FORBIDDEN',
            umbralAutoaprobacionCents: config.umbralAutoaprobacionCents,
            importeMonedaBaseCents: facts.importeMonedaBaseCents,
          },
          auditExtra: {
            rule: 'SELF_APPROVAL_FORBIDDEN',
            importeMonedaBaseCents: facts.importeMonedaBaseCents,
            umbralAutoaprobacionCents: config.umbralAutoaprobacionCents,
          },
        },
      );
    }

    return this.payments().approveBadDebtCase(actor, id, input, ctx, idempotencyKey);
  }

  async rejectBadDebtCase(
    actor: AuthenticatedActor,
    id: string,
    input: RejectBadDebtCaseInput,
    ctx: RequestContext,
  ): Promise<BadDebtCaseDto> {
    await this.require(actor, PERMISOS.BAD_DEBT_APPROVE, 'bad_debt.reject', AUDIT_ENTITIES.EXPEDIENTE_INCOBRABLE, id, ctx);
    return this.payments().rejectBadDebtCase(actor, id, input, ctx);
  }

  /* ------------------------------------ Módulo 6 — Operativa Diaria, Aprobaciones, Alertas y Comentarios (SLICE-10) ------------------------------------ */

  private operations(): IOperativaDiariaFacade {
    return this.need(this.deps.operations, 'operations');
  }

  private operationsScope(): IOperationsScopePort {
    return this.need(this.deps.operationsScope, 'operationsScope');
  }

  async getDailyWorkbench(
    actor: AuthenticatedActor,
    query: DailyWorkbenchQuery,
    ctx: RequestContext | null = null,
  ): Promise<DailyWorkbenchResponse> {
    await this.require(actor, PERMISOS.WORKBENCH_READ, 'workbench.daily', AUDIT_ENTITIES.SISTEMA, null, ctx);
    return this.operations().getDailyWorkbench(
      actor,
      query,
      this.scopeFor(actor, PERMISOS.APPROVALS_READ_ALL),
      this.has(actor, PERMISOS.NOTIFICATIONS_READ_ADMIN),
    );
  }

  async listApprovals(
    actor: AuthenticatedActor,
    query: ListApprovalsQuery,
    ctx: RequestContext | null = null,
  ): Promise<ApprovalsListResponse> {
    await this.require(actor, PERMISOS.APPROVALS_READ, 'approvals.list', AUDIT_ENTITIES.SOLICITUD_APROBACION, null, ctx);
    return this.operations().listApprovals(
      actor,
      query,
      this.scopeFor(actor, PERMISOS.APPROVALS_READ_ALL),
      this.has(actor, PERMISOS.APPROVALS_READ_ALL),
    );
  }

  async getApproval(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext | null = null,
  ): Promise<ApprovalDto> {
    await this.require(actor, PERMISOS.APPROVALS_READ, 'approvals.get', AUDIT_ENTITIES.SOLICITUD_APROBACION, id, ctx);
    if (!this.has(actor, PERMISOS.APPROVALS_READ_ALL)) {
      const info = await this.operationsScope().findApprovalAccessInfo(id);
      if (info === null) throw new NotFoundError('La solicitud de aprobación solicitada no existe.');
      if (info.solicitanteUsuarioId !== actor.id) {
        await this.requireClientAccess(
          actor,
          info.clienteId,
          PERMISOS.APPROVALS_READ,
          PERMISOS.APPROVALS_READ_ALL,
          'approvals.get',
          ctx,
        );
      }
    }
    return this.operations().getApproval(actor, id);
  }

  async createApproval(
    actor: AuthenticatedActor,
    input: CreateApprovalInput,
    ctx: RequestContext,
  ): Promise<ApprovalDto> {
    await this.requireClientAccess(
      actor,
      input.clienteId,
      PERMISOS.APPROVALS_CREATE,
      PERMISOS.APPROVALS_READ_ALL,
      'approvals.create',
      ctx,
    );
    return this.operations().createApproval(actor, input, ctx);
  }

  async approveApproval(
    actor: AuthenticatedActor,
    id: string,
    input: ApproveApprovalInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<ApprovalResolveResponse>> {
    await this.require(actor, PERMISOS.APPROVALS_RESOLVE, 'approvals.approve', AUDIT_ENTITIES.SOLICITUD_APROBACION, id, ctx);
    return this.operations().approveApproval(actor, id, input, ctx, idempotencyKey);
  }

  async rejectApproval(
    actor: AuthenticatedActor,
    id: string,
    input: RejectApprovalInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<ApprovalResolveResponse>> {
    await this.require(actor, PERMISOS.APPROVALS_RESOLVE, 'approvals.reject', AUDIT_ENTITIES.SOLICITUD_APROBACION, id, ctx);
    return this.operations().rejectApproval(actor, id, input, ctx, idempotencyKey);
  }

  async reassignApproval(
    actor: AuthenticatedActor,
    id: string,
    input: ReassignApprovalInput,
    ctx: RequestContext,
  ): Promise<ApprovalReassignResponse> {
    await this.require(actor, PERMISOS.APPROVALS_REASSIGN, 'approvals.reassign', AUDIT_ENTITIES.SOLICITUD_APROBACION, id, ctx);
    return this.operations().reassignApproval(actor, id, input, ctx);
  }

  async listApprovalDeputies(
    actor: AuthenticatedActor,
    ctx: RequestContext | null = null,
  ): Promise<{ items: ApprovalDeputyDto[] }> {
    await this.require(actor, PERMISOS.APPROVALS_REASSIGN, 'approvals.deputies.list', AUDIT_ENTITIES.SUPLENTE_APROBACION, null, ctx);
    return this.operations().listDeputies(actor);
  }

  async createApprovalDeputy(
    actor: AuthenticatedActor,
    input: CreateDeputyInput,
    ctx: RequestContext,
  ): Promise<ApprovalDeputyDto> {
    await this.require(actor, PERMISOS.APPROVALS_REASSIGN, 'approvals.deputies.create', AUDIT_ENTITIES.SUPLENTE_APROBACION, null, ctx);
    return this.operations().createDeputy(actor, input, ctx);
  }

  async revokeApprovalDeputy(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<ApprovalDeputyDto> {
    await this.require(actor, PERMISOS.APPROVALS_REASSIGN, 'approvals.deputies.revoke', AUDIT_ENTITIES.SUPLENTE_APROBACION, id, ctx);
    return this.operations().revokeDeputy(actor, id, ctx);
  }

  async executePauseRemindersCommand(
    actor: AuthenticatedActor,
    input: PauseRemindersCommandInput,
    ctx: RequestContext,
  ): Promise<CommandResultDto<CommunicationControlPublic>> {
    await this.require(
      actor,
      PERMISOS.COMMUNICATIONS_PAUSE_REMINDERS,
      'commands.pause_reminders',
      AUDIT_ENTITIES.CONTROL_COMUNICACION_FACTURA,
      input.facturaId,
      ctx,
    );
    return this.operations().pauseReminders(actor, input, ctx);
  }

  async undoCommand(
    actor: AuthenticatedActor,
    commandId: string,
    input: UndoCommandInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<UndoCommandResponse>> {
    await this.require(actor, PERMISOS.COMMANDS_UNDO, 'commands.undo', AUDIT_ENTITIES.COMANDO_EJECUTADO, commandId, ctx);
    return this.operations().undoCommand(actor, commandId, input, ctx, idempotencyKey);
  }

  async listRecentCommands(
    actor: AuthenticatedActor,
    ctx: RequestContext | null = null,
  ): Promise<{ items: CommandExecutionDto[] }> {
    await this.require(actor, PERMISOS.APPROVALS_RESOLVE, 'commands.recent', AUDIT_ENTITIES.COMANDO_EJECUTADO, null, ctx);
    return this.operations().listRecentCommands(actor);
  }

  async listAlertRules(
    actor: AuthenticatedActor,
    ctx: RequestContext | null = null,
  ): Promise<{ items: AlertRuleDto[] }> {
    await this.require(actor, PERMISOS.ALERT_RULES_READ, 'alerts.rules.list', AUDIT_ENTITIES.REGLA_ALERTA_CORPORATIVA, null, ctx);
    return this.operations().listAlertRules(actor);
  }

  async createAlertRule(
    actor: AuthenticatedActor,
    input: CreateAlertRuleInput,
    ctx: RequestContext,
  ): Promise<AlertRuleDto> {
    await this.require(actor, PERMISOS.ALERT_RULES_MANAGE, 'alerts.rules.create', AUDIT_ENTITIES.REGLA_ALERTA_CORPORATIVA, null, ctx);
    return this.operations().createAlertRule(actor, input, ctx);
  }

  async updateAlertRule(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateAlertRuleInput,
    ctx: RequestContext,
  ): Promise<AlertRuleDto> {
    await this.require(actor, PERMISOS.ALERT_RULES_MANAGE, 'alerts.rules.update', AUDIT_ENTITIES.REGLA_ALERTA_CORPORATIVA, id, ctx);
    return this.operations().updateAlertRule(actor, id, input, ctx);
  }

  async previewAlertRule(
    actor: AuthenticatedActor,
    input: PreviewAlertRuleInput,
    ctx: RequestContext | null = null,
  ): Promise<AlertPreviewResponse> {
    await this.require(actor, PERMISOS.ALERT_RULES_MANAGE, 'alerts.rules.preview', AUDIT_ENTITIES.REGLA_ALERTA_CORPORATIVA, null, ctx);
    return this.operations().previewAlertRule(actor, input);
  }

  async evaluateAlertRules(
    actor: AuthenticatedActor,
    input: EvaluateAlertsInput,
    ctx: RequestContext,
  ): Promise<AlertEvaluationResponse> {
    await this.require(actor, PERMISOS.ALERT_RULES_MANAGE, 'alerts.evaluate', AUDIT_ENTITIES.REGLA_ALERTA_CORPORATIVA, null, ctx);
    return this.operations().evaluateActiveAlertRules(actor, input, ctx);
  }

  async listNotifications(
    actor: AuthenticatedActor,
    query: ListNotificationsQuery,
    ctx: RequestContext | null = null,
  ): Promise<NotificationsListResponse> {
    await this.require(actor, PERMISOS.NOTIFICATIONS_READ, 'notifications.list', AUDIT_ENTITIES.NOTIFICACION_INTERNA, null, ctx);
    const canReadAdminInbox = this.has(actor, PERMISOS.NOTIFICATIONS_READ_ADMIN);
    if (query.bandeja === 'ADMINISTRACION' && !canReadAdminInbox) {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.NOTIFICATIONS_READ_ADMIN,
          reason: 'Solo un Administrador puede consultar la bandeja de administración (Q-09).',
        },
        'notifications.list.admin_inbox',
        AUDIT_ENTITIES.NOTIFICACION_INTERNA,
        null,
        ctx,
      );
    }
    return this.operations().listNotifications(actor, query, canReadAdminInbox);
  }

  async getNotificationsSummary(
    actor: AuthenticatedActor,
    ctx: RequestContext | null = null,
  ): Promise<NotificationsSummaryResponse> {
    await this.require(actor, PERMISOS.NOTIFICATIONS_READ, 'notifications.summary', AUDIT_ENTITIES.NOTIFICACION_INTERNA, null, ctx);
    return this.operations().getNotificationsSummary(actor, this.has(actor, PERMISOS.NOTIFICATIONS_READ_ADMIN));
  }

  async updateNotificationState(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateNotificationStateInput,
    ctx: RequestContext,
  ): Promise<NotificationDto> {
    await this.require(actor, PERMISOS.NOTIFICATIONS_MANAGE, 'notifications.state', AUDIT_ENTITIES.NOTIFICACION_INTERNA, id, ctx);
    const info = await this.operationsScope().findNotificationAccessInfo(id);
    if (info === null) throw new NotFoundError('La notificación interna solicitada no existe.');

    if (info.destinatarioTipo === 'BANDEJA_ADMINISTRACION') {
      await this.require(
        actor,
        PERMISOS.NOTIFICATIONS_READ_ADMIN,
        'notifications.state.admin_inbox',
        AUDIT_ENTITIES.NOTIFICACION_INTERNA,
        id,
        ctx,
      );
    } else if (info.destinatarioUsuarioId !== actor.id) {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.NOTIFICATIONS_MANAGE,
          reason: 'No puede modificar notificaciones pertenecientes a otro usuario.',
        },
        'notifications.state.other_user',
        AUDIT_ENTITIES.NOTIFICACION_INTERNA,
        id,
        ctx,
        { message: 'No tiene acceso a esta notificación interna.' },
      );
    }

    return this.operations().updateNotificationState(actor, id, input, ctx);
  }

  async getNotificationPreferences(
    actor: AuthenticatedActor,
    ctx: RequestContext | null = null,
  ): Promise<{ preferencias: NotificationPreferenceDto[] }> {
    await this.require(actor, PERMISOS.NOTIFICATIONS_READ, 'notifications.preferences.get', AUDIT_ENTITIES.PREFERENCIA_NOTIFICACION, actor.id, ctx);
    return this.operations().getNotificationPreferences(actor);
  }

  async updateNotificationPreferences(
    actor: AuthenticatedActor,
    input: UpdateNotificationPreferencesInput,
    ctx: RequestContext,
  ): Promise<{ preferencias: NotificationPreferenceDto[] }> {
    await this.require(actor, PERMISOS.NOTIFICATIONS_MANAGE, 'notifications.preferences.update', AUDIT_ENTITIES.PREFERENCIA_NOTIFICACION, actor.id, ctx);
    return this.operations().updateNotificationPreferences(actor, input, ctx);
  }

  async listComments(
    actor: AuthenticatedActor,
    query: ListCommentsQuery,
    ctx: RequestContext | null = null,
  ): Promise<CommentsListResponse> {
    await this.require(actor, PERMISOS.COMMENTS_READ, 'comments.list', AUDIT_ENTITIES.COMENTARIO_INTERNO, query.entidadId, ctx);
    const clienteId = await this.operationsScope().findCommentEntityClientId(query.entidadTipo, query.entidadId);
    if (clienteId === null) throw new NotFoundError('La entidad solicitada no existe.');
    await this.requireClientAccess(
      actor,
      clienteId,
      PERMISOS.COMMENTS_READ,
      PERMISOS.CLIENTS_READ_ALL,
      'comments.list',
      ctx,
    );
    return this.operations().listComments(actor, query, this.has(actor, PERMISOS.COMMENTS_READ_RESTRICTED));
  }

  async createComment(
    actor: AuthenticatedActor,
    input: CreateCommentInput,
    ctx: RequestContext,
  ): Promise<CommentDto> {
    await this.require(actor, PERMISOS.COMMENTS_CREATE, 'comments.create', AUDIT_ENTITIES.COMENTARIO_INTERNO, input.entidadId, ctx);
    if (input.tipo === 'RESTRINGIDO') {
      await this.require(
        actor,
        PERMISOS.COMMENTS_CREATE_RESTRICTED,
        'comments.create.restricted',
        AUDIT_ENTITIES.COMENTARIO_INTERNO,
        input.entidadId,
        ctx,
      );
    }
    const clienteId = await this.operationsScope().findCommentEntityClientId(input.entidadTipo, input.entidadId);
    if (clienteId === null) throw new NotFoundError('La entidad solicitada no existe.');
    await this.requireClientAccess(
      actor,
      clienteId,
      PERMISOS.COMMENTS_CREATE,
      PERMISOS.CLIENTS_READ_ALL,
      'comments.create',
      ctx,
    );
    return this.operations().createComment(actor, input, this.has(actor, PERMISOS.COMMENTS_READ_RESTRICTED), ctx);
  }

  async updateComment(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateCommentInput,
    ctx: RequestContext,
  ): Promise<CommentDto> {
    await this.require(actor, PERMISOS.COMMENTS_CREATE, 'comments.update', AUDIT_ENTITIES.COMENTARIO_INTERNO, id, ctx);
    const info = await this.operationsScope().findCommentAccessInfo(id);
    if (info === null) throw new NotFoundError('El comentario interno solicitado no existe.');
    if (info.tipo === 'RESTRINGIDO') {
      await this.require(
        actor,
        PERMISOS.COMMENTS_CREATE_RESTRICTED,
        'comments.update.restricted',
        AUDIT_ENTITIES.COMENTARIO_INTERNO,
        id,
        ctx,
      );
    }
    const isAdmin = this.has(actor, PERMISOS.COMMENTS_CREATE_RESTRICTED);
    if (!isAdmin && info.autorUsuarioId !== actor.id) {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.COMMENTS_CREATE_RESTRICTED,
          reason: 'Solo el autor del comentario o un Administrador puede editarlo.',
        },
        'comments.update.not_author',
        AUDIT_ENTITIES.COMENTARIO_INTERNO,
        id,
        ctx,
        { message: 'Solo puede editar sus propios comentarios internos.' },
      );
    }
    await this.requireClientAccess(
      actor,
      info.clienteId,
      PERMISOS.COMMENTS_CREATE,
      PERMISOS.CLIENTS_READ_ALL,
      'comments.update',
      ctx,
    );
    return this.operations().updateComment(actor, id, input, this.has(actor, PERMISOS.COMMENTS_READ_RESTRICTED), ctx);
  }

  /* ----------------------------------------------------------------------------------------------
   * Módulo 6 (Parte Reporting — SLICE-11): Dashboard, Objetivos, Informes (CSV/PDF) y Búsqueda Global
   * -------------------------------------------------------------------------------------------- */

  private reporting(): IReportingFacade {
    return this.need(this.deps.reporting, 'reporting');
  }

  private reportingScope(actor: AuthenticatedActor, globalPermission: PermisoCodigo): ReportingScope {
    const isGlobal = this.has(actor, globalPermission);
    return {
      actor,
      alcance: isGlobal ? 'GLOBAL' : 'CARTERA',
      accessScope: this.scopeFor(actor, globalPermission),
      effectiveDate: this.today(),
    };
  }

  async getDashboard(
    actor: AuthenticatedActor,
    query: DashboardQuery,
    ctx: RequestContext | null = null,
  ): Promise<DashboardResponse> {
    await this.require(actor, PERMISOS.DASHBOARD_READ, 'dashboard.read', AUDIT_ENTITIES.SISTEMA, null, ctx);
    if (query.clienteId !== undefined) {
      await this.requireClientAccess(
        actor,
        query.clienteId,
        PERMISOS.DASHBOARD_READ,
        PERMISOS.DASHBOARD_READ_ALL,
        'dashboard.read',
        ctx,
      );
    }
    return this.reporting().getDashboard(this.reportingScope(actor, PERMISOS.DASHBOARD_READ_ALL), query);
  }

  async getDashboardDrilldown(
    actor: AuthenticatedActor,
    query: DashboardDrilldownQuery,
    ctx: RequestContext | null = null,
  ): Promise<DashboardDrilldownResponse> {
    await this.require(actor, PERMISOS.DASHBOARD_READ, 'dashboard.drilldown', AUDIT_ENTITIES.SISTEMA, null, ctx);
    if (query.clienteId !== undefined) {
      await this.requireClientAccess(
        actor,
        query.clienteId,
        PERMISOS.DASHBOARD_READ,
        PERMISOS.DASHBOARD_READ_ALL,
        'dashboard.drilldown',
        ctx,
      );
    }
    return this.reporting().getDashboardDrilldown(this.reportingScope(actor, PERMISOS.DASHBOARD_READ_ALL), query);
  }

  async listObjectives(
    actor: AuthenticatedActor,
    query: ListObjectivesQuery,
    ctx: RequestContext | null = null,
  ): Promise<ObjectivesListResponse> {
    await this.require(actor, PERMISOS.OBJECTIVES_READ, 'objectives.list', AUDIT_ENTITIES.OBJETIVO_FINANCIERO, null, ctx);
    return this.reporting().listObjectives(this.reportingScope(actor, PERMISOS.DASHBOARD_READ_ALL), query);
  }

  async createObjective(
    actor: AuthenticatedActor,
    input: CreateObjectiveRequest,
    idempotencyKey: string | null,
    ctx: RequestContext,
  ): Promise<IdempotentResult<ObjectiveProgressDto>> {
    await this.require(actor, PERMISOS.OBJECTIVES_MANAGE, 'objectives.create', AUDIT_ENTITIES.OBJETIVO_FINANCIERO, null, ctx);
    return this.reporting().createObjective(
      this.reportingScope(actor, PERMISOS.DASHBOARD_READ_ALL),
      input,
      idempotencyKey,
      ctx,
    );
  }

  async updateObjective(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateObjectiveRequest,
    ctx: RequestContext,
  ): Promise<ObjectiveProgressDto> {
    await this.require(actor, PERMISOS.OBJECTIVES_MANAGE, 'objectives.update', AUDIT_ENTITIES.OBJETIVO_FINANCIERO, id, ctx);
    return this.reporting().updateObjective(this.reportingScope(actor, PERMISOS.DASHBOARD_READ_ALL), id, input, ctx);
  }

  async deactivateObjective(
    actor: AuthenticatedActor,
    id: string,
    input: ToggleObjectiveRequest,
    ctx: RequestContext,
  ): Promise<ObjectiveProgressDto> {
    await this.require(actor, PERMISOS.OBJECTIVES_MANAGE, 'objectives.deactivate', AUDIT_ENTITIES.OBJETIVO_FINANCIERO, id, ctx);
    return this.reporting().deactivateObjective(this.reportingScope(actor, PERMISOS.DASHBOARD_READ_ALL), id, input, ctx);
  }

  async reactivateObjective(
    actor: AuthenticatedActor,
    id: string,
    input: ToggleObjectiveRequest,
    ctx: RequestContext,
  ): Promise<ObjectiveProgressDto> {
    await this.require(actor, PERMISOS.OBJECTIVES_MANAGE, 'objectives.reactivate', AUDIT_ENTITIES.OBJETIVO_FINANCIERO, id, ctx);
    return this.reporting().reactivateObjective(this.reportingScope(actor, PERMISOS.DASHBOARD_READ_ALL), id, input, ctx);
  }

  async listObjectiveHistory(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext | null = null,
  ): Promise<ObjectiveHistoryResponse> {
    await this.require(actor, PERMISOS.OBJECTIVES_READ, 'objectives.history', AUDIT_ENTITIES.OBJETIVO_FINANCIERO, id, ctx);
    return this.reporting().listObjectiveHistory(id);
  }

  async listSavedReportViews(
    actor: AuthenticatedActor,
    ctx: RequestContext | null = null,
  ): Promise<SavedReportViewsListResponse> {
    await this.require(actor, PERMISOS.REPORTS_READ, 'reports.views.list', AUDIT_ENTITIES.VISTA_GUARDADA_INFORME, null, ctx);
    return this.reporting().listSavedViews(actor);
  }

  async createSavedReportView(
    actor: AuthenticatedActor,
    input: CreateSavedReportViewRequest,
    ctx: RequestContext,
  ): Promise<SavedReportViewDto> {
    await this.require(actor, PERMISOS.REPORTS_VIEWS_MANAGE, 'reports.views.create', AUDIT_ENTITIES.VISTA_GUARDADA_INFORME, null, ctx);
    if (input.filtros.clienteId !== undefined) {
      await this.requireClientAccess(
        actor,
        input.filtros.clienteId,
        PERMISOS.REPORTS_VIEWS_MANAGE,
        PERMISOS.DASHBOARD_READ_ALL,
        'reports.views.create',
        ctx,
      );
    }
    return this.reporting().createSavedView(actor, input, ctx);
  }

  async updateSavedReportView(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateSavedReportViewRequest,
    ctx: RequestContext,
  ): Promise<SavedReportViewDto> {
    await this.require(actor, PERMISOS.REPORTS_VIEWS_MANAGE, 'reports.views.update', AUDIT_ENTITIES.VISTA_GUARDADA_INFORME, id, ctx);
    if (input.filtros.clienteId !== undefined) {
      await this.requireClientAccess(
        actor,
        input.filtros.clienteId,
        PERMISOS.REPORTS_VIEWS_MANAGE,
        PERMISOS.DASHBOARD_READ_ALL,
        'reports.views.update',
        ctx,
      );
    }
    return this.reporting().updateSavedView(actor, id, input, ctx);
  }

  async deleteSavedReportView(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<{ deleted: true; id: string }> {
    await this.require(actor, PERMISOS.REPORTS_VIEWS_MANAGE, 'reports.views.delete', AUDIT_ENTITIES.VISTA_GUARDADA_INFORME, id, ctx);
    return this.reporting().deleteSavedView(actor, id, ctx);
  }

  async exportReport(
    actor: AuthenticatedActor,
    input: ExportReportRequest,
    idempotencyKey: string | null,
    ctx: RequestContext,
  ): Promise<IdempotentResult<TempReportDto>> {
    await this.require(actor, PERMISOS.REPORTS_EXPORT, 'reports.export', AUDIT_ENTITIES.INFORME_TEMPORAL, null, ctx);
    if (input.filtros.clienteId !== undefined) {
      await this.requireClientAccess(
        actor,
        input.filtros.clienteId,
        PERMISOS.REPORTS_EXPORT,
        PERMISOS.DASHBOARD_READ_ALL,
        'reports.export',
        ctx,
      );
    }
    return this.reporting().exportReport(
      this.reportingScope(actor, PERMISOS.DASHBOARD_READ_ALL),
      input,
      idempotencyKey,
      ctx,
    );
  }

  async listTempReports(
    actor: AuthenticatedActor,
    query: ListTempReportsQuery,
    ctx: RequestContext | null = null,
  ): Promise<TempReportsListResponse> {
    await this.require(actor, PERMISOS.REPORTS_READ, 'reports.exports.list', AUDIT_ENTITIES.INFORME_TEMPORAL, null, ctx);
    return this.reporting().listTempReports(actor, query, this.has(actor, PERMISOS.REPORTS_READ_ALL));
  }

  async downloadTempReport(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<DownloadedTempReport> {
    await this.require(actor, PERMISOS.REPORTS_READ, 'reports.exports.download', AUDIT_ENTITIES.INFORME_TEMPORAL, id, ctx);
    const meta = await this.reporting().findTempReportMeta(id);
    if (meta === null) {
      throw new NotFoundError('El informe temporal solicitado no existe.');
    }
    if (meta.solicitadoPorUsuarioId !== actor.id && !this.has(actor, PERMISOS.REPORTS_READ_ALL)) {
      await this.deny(
        actor,
        {
          allowed: false,
          permisoRequerido: PERMISOS.REPORTS_READ_ALL,
          reason: 'No puede descargar un informe temporal generado por otro usuario (FR-77, NFR-42).',
        },
        'reports.exports.download.other_user',
        AUDIT_ENTITIES.INFORME_TEMPORAL,
        id,
        ctx,
      );
    }
    return this.reporting().downloadTempReport(actor, id, ctx);
  }

  async cleanupTempReports(
    actor: AuthenticatedActor,
    input: CleanupTempReportsRequest,
    ctx: RequestContext,
  ): Promise<CleanupTempReportsResponse> {
    await this.require(actor, PERMISOS.REPORTS_CLEANUP, 'reports.cleanup', AUDIT_ENTITIES.INFORME_TEMPORAL, null, ctx);
    return this.reporting().cleanupTempReports(actor, input, ctx);
  }

  async searchGlobal(
    actor: AuthenticatedActor,
    query: GlobalSearchQuery,
    ctx: RequestContext | null = null,
  ): Promise<GlobalSearchResponse> {
    await this.require(actor, PERMISOS.SEARCH_GLOBAL, 'search.global', AUDIT_ENTITIES.SISTEMA, null, ctx);
    return this.reporting().searchGlobal(this.reportingScope(actor, PERMISOS.DASHBOARD_READ_ALL), query);
  }

  /* ==============================================================================================
   * SLICE-12 — Gobierno, Periodos, Gestoría, Importaciones, RGPD, Copias de Seguridad y API Externa
   * ============================================================================================ */

  private governance(): IGobiernoFacade {
    return this.need(this.deps.governance, 'governance');
  }

  async getEmitterConfig(actor: AuthenticatedActor, ctx: RequestContext | null = null): Promise<EmitterConfigResponse> {
    await this.require(
      actor,
      PERMISOS.GOVERNANCE_CONFIG_READ,
      'governance.emitter_config.read',
      AUDIT_ENTITIES.CONFIGURACION_EMISOR,
      'default',
      ctx,
    );
    return this.governance().getEmitterConfig();
  }

  async updateEmitterConfig(
    actor: AuthenticatedActor,
    input: UpdateEmitterConfigRequest,
    ctx: RequestContext,
  ): Promise<EmitterConfigResponse> {
    await this.require(
      actor,
      PERMISOS.GOVERNANCE_CONFIG_MANAGE,
      'governance.emitter_config.update',
      AUDIT_ENTITIES.CONFIGURACION_EMISOR,
      'default',
      ctx,
    );
    return this.governance().updateEmitterConfig(actor, input, ctx);
  }

  async listAccountingPeriods(
    actor: AuthenticatedActor,
    query: ListAccountingPeriodsQuery,
    ctx: RequestContext | null = null,
  ): Promise<AccountingPeriodsListResponse> {
    await this.require(actor, PERMISOS.PERIODS_READ, 'governance.periods.list', AUDIT_ENTITIES.PERIODO_CONTABLE, null, ctx);
    return this.governance().listPeriods(query);
  }

  async getAccountingPeriodDetail(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext | null = null,
  ): Promise<AccountingPeriodDetailResponse> {
    await this.require(actor, PERMISOS.PERIODS_READ, 'governance.periods.get', AUDIT_ENTITIES.PERIODO_CONTABLE, id, ctx);
    return this.governance().getPeriodDetail(id);
  }

  async createAccountingPeriod(
    actor: AuthenticatedActor,
    input: CreateAccountingPeriodRequest,
    ctx: RequestContext,
  ): Promise<AccountingPeriodDto> {
    await this.require(actor, PERMISOS.PERIODS_CLOSE, 'governance.periods.create', AUDIT_ENTITIES.PERIODO_CONTABLE, null, ctx);
    return this.governance().createPeriod(actor, input, ctx);
  }

  async closeAccountingPeriod(
    actor: AuthenticatedActor,
    id: string,
    input: CloseAccountingPeriodRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ period: AccountingPeriodDto }>> {
    await this.require(actor, PERMISOS.PERIODS_CLOSE, 'governance.periods.close', AUDIT_ENTITIES.PERIODO_CONTABLE, id, ctx);
    return this.governance().closePeriod(actor, id, input, ctx, idempotencyKey);
  }

  async reopenAccountingPeriod(
    actor: AuthenticatedActor,
    id: string,
    input: ReopenAccountingPeriodRequest,
    ctx: RequestContext,
  ): Promise<{ period: AccountingPeriodDto }> {
    await this.require(actor, PERMISOS.PERIODS_REOPEN, 'governance.periods.reopen', AUDIT_ENTITIES.PERIODO_CONTABLE, id, ctx);
    return this.governance().reopenPeriod(actor, id, input, ctx);
  }

  async listGestoriaPackages(
    actor: AuthenticatedActor,
    query: ListGestoriaPackagesQuery,
    ctx: RequestContext | null = null,
  ): Promise<GestoriaPackagesListResponse> {
    await this.require(actor, PERMISOS.GESTORIA_MANAGE, 'governance.gestoria.list', AUDIT_ENTITIES.PAQUETE_GESTORIA, null, ctx);
    return this.governance().listGestoriaPackages(query);
  }

  async generateGestoriaPackage(
    actor: AuthenticatedActor,
    input: GenerateGestoriaPackageRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ package: GestoriaPackageDto }>> {
    await this.require(
      actor,
      PERMISOS.GESTORIA_MANAGE,
      'governance.gestoria.generate',
      AUDIT_ENTITIES.PAQUETE_GESTORIA,
      input.periodoContableId,
      ctx,
    );
    return this.governance().generateGestoriaPackage(actor, input, ctx, idempotencyKey);
  }

  async downloadGestoriaPackage(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<{ bytes: Uint8Array; filename: string; mimeType: string }> {
    await this.require(actor, PERMISOS.GESTORIA_MANAGE, 'governance.gestoria.download', AUDIT_ENTITIES.PAQUETE_GESTORIA, id, ctx);
    return this.governance().downloadGestoriaPackage(actor, id, ctx);
  }

  async listImportBatches(
    actor: AuthenticatedActor,
    query: ListImportBatchesQuery,
    ctx: RequestContext | null = null,
  ): Promise<ImportBatchesListResponse> {
    await this.require(actor, PERMISOS.IMPORTS_CLIENTS, 'governance.imports.batches', AUDIT_ENTITIES.LOTE_IMPORTACION, null, ctx);
    return this.governance().listImportBatches(query);
  }

  async previewClientsCsv(
    actor: AuthenticatedActor,
    input: ClientsCsvPreviewRequest,
    ctx: RequestContext | null = null,
  ): Promise<ClientsCsvPreviewResponse> {
    await this.require(actor, PERMISOS.IMPORTS_CLIENTS, 'governance.imports.clients.preview', AUDIT_ENTITIES.LOTE_IMPORTACION, null, ctx);
    return this.governance().previewClientsCsv(input);
  }

  async commitClientsCsv(
    actor: AuthenticatedActor,
    input: ClientsCsvCommitRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<ClientsCsvCommitResponse>> {
    await this.require(actor, PERMISOS.IMPORTS_CLIENTS, 'governance.imports.clients.commit', AUDIT_ENTITIES.LOTE_IMPORTACION, null, ctx);
    return this.governance().commitClientsCsv(actor, input, ctx, idempotencyKey);
  }

  async importMigratedInvoice(
    actor: AuthenticatedActor,
    input: ImportMigratedInvoiceRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<ImportMigratedInvoiceResponse>> {
    await this.require(
      actor,
      PERMISOS.IMPORTS_MIGRATED_INVOICES,
      'governance.imports.migrated_invoices',
      AUDIT_ENTITIES.FACTURA,
      null,
      ctx,
    );
    return this.governance().importMigratedInvoice(actor, input, ctx, idempotencyKey);
  }

  async listGdprRequests(
    actor: AuthenticatedActor,
    query: ListGdprRequestsQuery,
    ctx: RequestContext | null = null,
  ): Promise<GdprRequestsListResponse> {
    await this.require(actor, PERMISOS.GDPR_REQUEST, 'governance.gdpr.list', AUDIT_ENTITIES.SOLICITUD_ANONIMIZACION, null, ctx);
    return this.governance().listGdprRequests(query, this.scopeFor(actor, PERMISOS.GDPR_MANAGE));
  }

  async createGdprRequest(
    actor: AuthenticatedActor,
    input: CreateGdprRequest,
    ctx: RequestContext,
  ): Promise<{ request: GdprRequestDto }> {
    await this.requireClientAccess(
      actor,
      input.clienteId,
      PERMISOS.GDPR_REQUEST,
      PERMISOS.GDPR_MANAGE,
      'governance.gdpr.create',
      ctx,
    );
    return this.governance().createGdprRequest(actor, input, ctx);
  }

  async getGdprImpact(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext | null = null,
  ): Promise<GdprImpactAnalysisDto> {
    await this.require(actor, PERMISOS.GDPR_MANAGE, 'governance.gdpr.impact', AUDIT_ENTITIES.SOLICITUD_ANONIMIZACION, id, ctx);
    return this.governance().getGdprImpact(id);
  }

  async executeGdprRequest(
    actor: AuthenticatedActor,
    id: string,
    input: ExecuteGdprRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ request: GdprRequestDto }>> {
    await this.require(actor, PERMISOS.GDPR_MANAGE, 'governance.gdpr.execute', AUDIT_ENTITIES.SOLICITUD_ANONIMIZACION, id, ctx);
    return this.governance().executeGdprRequest(actor, id, input, ctx, idempotencyKey);
  }

  async rejectGdprRequest(
    actor: AuthenticatedActor,
    id: string,
    input: RejectGdprRequest,
    ctx: RequestContext,
  ): Promise<{ request: GdprRequestDto }> {
    await this.require(actor, PERMISOS.GDPR_MANAGE, 'governance.gdpr.reject', AUDIT_ENTITIES.SOLICITUD_ANONIMIZACION, id, ctx);
    return this.governance().rejectGdprRequest(actor, id, input, ctx);
  }

  async listBackups(actor: AuthenticatedActor, ctx: RequestContext | null = null): Promise<BackupsListResponse> {
    await this.require(actor, PERMISOS.BACKUPS_MANAGE, 'governance.backups.list', AUDIT_ENTITIES.COPIA_SEGURIDAD, null, ctx);
    return this.governance().listBackups();
  }

  async runManualBackup(
    actor: AuthenticatedActor,
    input: RunBackupRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<{ statusCode: 200 | 201; body: RunBackupResponse }> {
    await this.require(actor, PERMISOS.BACKUPS_MANAGE, 'governance.backups.run', AUDIT_ENTITIES.COPIA_SEGURIDAD, null, ctx);
    return this.governance().runManualBackup(actor, input, ctx, idempotencyKey);
  }

  async downloadBackup(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<{ bytes: Uint8Array; filename: string }> {
    await this.require(actor, PERMISOS.BACKUPS_MANAGE, 'governance.backups.download', AUDIT_ENTITIES.COPIA_SEGURIDAD, id, ctx);
    return this.governance().downloadBackup(actor, id, ctx);
  }

  async verifyBackupRestore(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<VerifyBackupRestoreResponse> {
    await this.require(actor, PERMISOS.BACKUPS_MANAGE, 'governance.backups.verify', AUDIT_ENTITIES.COPIA_SEGURIDAD, id, ctx);
    return this.governance().verifyBackupRestore(actor, id, ctx);
  }

  async listApiClients(actor: AuthenticatedActor, ctx: RequestContext | null = null): Promise<ApiClientsListResponse> {
    await this.require(actor, PERMISOS.API_CLIENTS_MANAGE, 'governance.api_clients.list', AUDIT_ENTITIES.API_CLIENT, null, ctx);
    return this.governance().listApiClients();
  }

  async createApiClient(
    actor: AuthenticatedActor,
    input: CreateApiClientRequest,
    ctx: RequestContext,
  ): Promise<CreateApiClientResponse> {
    await this.require(actor, PERMISOS.API_CLIENTS_MANAGE, 'governance.api_clients.create', AUDIT_ENTITIES.API_CLIENT, null, ctx);
    return this.governance().createApiClient(actor, input, ctx);
  }

  async revokeApiClient(
    actor: AuthenticatedActor,
    id: string,
    input: RevokeApiClientRequest,
    ctx: RequestContext,
  ): Promise<{ apiClient: ApiClientDto }> {
    await this.require(actor, PERMISOS.API_CLIENTS_MANAGE, 'governance.api_clients.revoke', AUDIT_ENTITIES.API_CLIENT, id, ctx);
    return this.governance().revokeApiClient(actor, id, input, ctx);
  }
}
