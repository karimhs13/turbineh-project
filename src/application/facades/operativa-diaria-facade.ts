import {
  AlertaRuleStrategyRegistry,
  type AlertRuleConfig,
} from '../../domain/operations/alert-strategy';
import {
  APPROVAL_MESSAGES,
  evaluateApprovalEligibility,
  isDeputyActiveOnDate,
  isIrreversibleApprovalOperation,
} from '../../domain/operations/approval-rules';
import {
  extractMentionEmails,
  filterMentionRecipients,
  type MentionCandidateUser,
} from '../../domain/operations/comment-rules';
import {
  assertValidNotificationPreferences,
  assertValidNotificationTransition,
  notificationRequiresAction,
  resolveNotificationDelivery,
} from '../../domain/operations/notification-rules';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import {
  nowUtcIso,
  parseBusinessDate,
  toBusinessDate,
  type BusinessDate,
  type UtcIsoString,
} from '../../shared/datetime';
import {
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  UnprocessableEntityError,
} from '../../shared/errors';
import { cents, convertCentsWithRateMicros, rateMicros } from '../../shared/money';
import { TIPO_NOTIFICACION_VALUES, type EntidadComentario, type TipoCondicionAlerta } from '../../shared/operations';
import type { CommunicationControlPublic } from '../../shared/schemas/communications';
import type {
  AlertEvaluationResponse,
  AlertPreviewResponse,
  AlertRuleDto,
  AlertRuleParametros,
  ApprovalDeputyDto,
  ApprovalDto,
  ApprovalsListResponse,
  CommandExecutionDto,
  CommandResultDto,
  CommentDto,
  CommentMentionDto,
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
  ApproveApprovalInput,
  UserRef,
} from '../../shared/schemas/operations';
import {
  computeRequestHash,
  IDEMPOTENCY_KEY_REUSED_MESSAGE,
  IDEMPOTENCY_OPERATIONS,
  IDEMPOTENCY_TTL_MS,
  type IdempotencyOperation,
} from '../billing/idempotency';
import type { IBillingConfigRepository, IExchangeRateRepository, IIdempotencyRepository } from '../billing/ports';
import type { RevertReconciliationInput, RevertReconciliationResponse } from '../../shared/schemas/payments';
import type { AccessScopeFilter } from '../clients/ports';
import { CommandExecutor, type CommandContext } from '../commands/admin-command';
import {
  AprobarSolicitudCommand,
  createReassignApprovalUndoHandler,
  ReasignarAprobacionCommand,
  RechazarSolicitudCommand,
  type ApprovalCommandDelegates,
} from '../commands/approval-commands';
import {
  createPauseRemindersUndoHandler,
  PausarRecordatoriosCommand,
  RevertirConciliacionCommand,
} from '../commands/operational-commands';
import type { IDeliveryRepository } from '../communications/ports';
import type { IDomainEventBus } from '../events/domain-event';
import type {
  AlertRuleRecord,
  ApprovalDeputyRecord,
  ApprovalRecord,
  CommandLogRecord,
  CommentRecord,
  IOperationsRepository,
  NotificationRecord,
} from '../operations/ports';
import type { Clock } from '../security/ports';
import { actorToEventActor, type AuthenticatedActor, type RequestContext } from '../security/types';
import type { IPriceProposalService } from '../subscriptions/proposal-service';
import type { ComunicacionesFacade } from './comunicaciones-facade';
import type { ConciliacionFacade } from './conciliacion-facade';
import type { FacturacionFacade, IdempotentResult } from './facturacion-facade';

export interface ApprovalResolveResponse extends CommandResultDto<{ solicitudId: string; estado: string }> {
  approval: ApprovalDto;
}

export interface ApprovalReassignResponse extends CommandResultDto<{ solicitudId: string; nuevoAprobadorUsuarioId: string; version: number }> {
  approval: ApprovalDto;
}

export interface UndoCommandResponse {
  commandId: string;
  commandType: CommandLogRecord['commandType'];
  estado: 'DESHECHO';
  restored: Record<string, unknown>;
}

export interface IOperativaDiariaFacade {
  getDailyWorkbench(
    actor: AuthenticatedActor,
    query: DailyWorkbenchQuery,
    scope: AccessScopeFilter,
    canReadAdminInbox: boolean,
  ): Promise<DailyWorkbenchResponse>;
  listApprovals(
    actor: AuthenticatedActor,
    query: ListApprovalsQuery,
    scope: AccessScopeFilter,
    canReadAll: boolean,
  ): Promise<ApprovalsListResponse>;
  getApproval(actor: AuthenticatedActor, id: string): Promise<ApprovalDto>;
  createApproval(actor: AuthenticatedActor, input: CreateApprovalInput, ctx: RequestContext): Promise<ApprovalDto>;
  approveApproval(
    actor: AuthenticatedActor,
    id: string,
    input: ApproveApprovalInput,
    ctx: RequestContext,
    idempotencyKey?: string | null,
  ): Promise<IdempotentResult<ApprovalResolveResponse>>;
  rejectApproval(
    actor: AuthenticatedActor,
    id: string,
    input: RejectApprovalInput,
    ctx: RequestContext,
    idempotencyKey?: string | null,
  ): Promise<IdempotentResult<ApprovalResolveResponse>>;
  reassignApproval(
    actor: AuthenticatedActor,
    id: string,
    input: ReassignApprovalInput,
    ctx: RequestContext,
  ): Promise<ApprovalReassignResponse>;
  listDeputies(actor: AuthenticatedActor): Promise<{ items: ApprovalDeputyDto[] }>;
  createDeputy(actor: AuthenticatedActor, input: CreateDeputyInput, ctx: RequestContext): Promise<ApprovalDeputyDto>;
  revokeDeputy(actor: AuthenticatedActor, id: string, ctx: RequestContext): Promise<ApprovalDeputyDto>;
  pauseReminders(
    actor: AuthenticatedActor,
    input: PauseRemindersCommandInput,
    ctx: RequestContext,
  ): Promise<CommandResultDto<CommunicationControlPublic>>;
  undoCommand(
    actor: AuthenticatedActor,
    commandId: string,
    input: UndoCommandInput,
    ctx: RequestContext,
    idempotencyKey?: string | null,
  ): Promise<IdempotentResult<UndoCommandResponse>>;
  listRecentCommands(actor: AuthenticatedActor): Promise<{ items: CommandExecutionDto[] }>;
  revertReconciliation(
    actor: AuthenticatedActor,
    reconciliationId: string,
    input: RevertReconciliationInput,
    ctx: RequestContext,
    idempotencyKey?: string | null,
  ): Promise<IdempotentResult<RevertReconciliationResponse>>;
  listAlertRules(actor: AuthenticatedActor): Promise<{ items: AlertRuleDto[] }>;
  createAlertRule(actor: AuthenticatedActor, input: CreateAlertRuleInput, ctx: RequestContext): Promise<AlertRuleDto>;
  updateAlertRule(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateAlertRuleInput,
    ctx: RequestContext,
  ): Promise<AlertRuleDto>;
  previewAlertRule(actor: AuthenticatedActor, input: PreviewAlertRuleInput): Promise<AlertPreviewResponse>;
  evaluateActiveAlertRules(
    actor: AuthenticatedActor | null,
    input: EvaluateAlertsInput,
    ctx: RequestContext,
  ): Promise<AlertEvaluationResponse>;
  listNotifications(
    actor: AuthenticatedActor,
    query: ListNotificationsQuery,
    canReadAdminInbox: boolean,
  ): Promise<NotificationsListResponse>;
  getNotificationsSummary(
    actor: AuthenticatedActor,
    canReadAdminInbox: boolean,
  ): Promise<NotificationsSummaryResponse>;
  updateNotificationState(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateNotificationStateInput,
    ctx: RequestContext,
  ): Promise<NotificationDto>;
  getNotificationPreferences(actor: AuthenticatedActor): Promise<{ preferencias: NotificationPreferenceDto[] }>;
  updateNotificationPreferences(
    actor: AuthenticatedActor,
    input: UpdateNotificationPreferencesInput,
    ctx: RequestContext,
  ): Promise<{ preferencias: NotificationPreferenceDto[] }>;
  listComments(
    actor: AuthenticatedActor,
    query: ListCommentsQuery,
    canReadRestricted: boolean,
  ): Promise<CommentsListResponse>;
  createComment(
    actor: AuthenticatedActor,
    input: CreateCommentInput,
    canReadRestricted: boolean,
    ctx: RequestContext,
  ): Promise<CommentDto>;
  updateComment(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateCommentInput,
    canReadRestricted: boolean,
    ctx: RequestContext,
  ): Promise<CommentDto>;
}

export interface OperativaDiariaFacadeDeps {
  operations: IOperationsRepository;
  billingConfig: IBillingConfigRepository;
  exchangeRates: IExchangeRateRepository;
  idempotency: IIdempotencyRepository;
  deliveries: Pick<IDeliveryRepository, 'getCommunicationControl' | 'upsertCommunicationControl'>;
  facturacion: Pick<
    FacturacionFacade,
    'approveInvoice' | 'rejectInvoiceApproval' | 'approveAndEmitCreditNote' | 'rejectCreditNote'
  >;
  proposals: Pick<IPriceProposalService, 'approveProposal' | 'rejectProposal'>;
  conciliacion: Pick<ConciliacionFacade, 'approveBadDebtCase' | 'rejectBadDebtCase' | 'revertReconciliation'>;
  comunicaciones: Pick<ComunicacionesFacade, 'pauseInvoiceReminders' | 'resumeInvoiceReminders'>;
  eventBus: IDomainEventBus;
  strategyRegistry?: AlertaRuleStrategyRegistry;
  clock?: Clock;
  idGenerator?: () => string;
}

const UNKNOWN_USER: UserRef = { id: '00000000-0000-4000-8000-000000000000', nombre: 'Usuario', email: 'sistema@turbineh.com' };

function userRefOrUnknown(map: ReadonlyMap<string, UserRef>, id: string): UserRef {
  return map.get(id) ?? { ...UNKNOWN_USER, id };
}

function userRefOrNull(map: ReadonlyMap<string, UserRef>, id: string | null): UserRef | null {
  if (id === null) return null;
  return map.get(id) ?? { ...UNKNOWN_USER, id };
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fallback controlado
  }
  return {};
}

function parseStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string');
    }
  } catch {
    // Fallback controlado
  }
  return [];
}

function validateThresholdForCondition(tipoCondicion: TipoCondicionAlerta, umbralValor: number): void {
  if (tipoCondicion === 'DESVIACION_PORCENTUAL' && (umbralValor < 100 || umbralValor > 100000)) {
    throw new UnprocessableEntityError(
      'Para DESVIACION_PORCENTUAL, el umbral en puntos básicos debe estar entre 100 (1 %) y 100000 (1000 %).',
      { details: { rule: 'INVALID_ALERT_THRESHOLD', tipoCondicion, umbralValor } },
    );
  }
  if (tipoCondicion === 'VENCIMIENTO_PROXIMO' && (umbralValor < 1 || umbralValor > 90)) {
    throw new UnprocessableEntityError('Para VENCIMIENTO_PROXIMO, el umbral en días debe estar entre 1 y 90.', {
      details: { rule: 'INVALID_ALERT_THRESHOLD', tipoCondicion, umbralValor },
    });
  }
  if (tipoCondicion === 'FALLO_OPERATIVO' && (umbralValor < 1 || umbralValor > 100)) {
    throw new UnprocessableEntityError('Para FALLO_OPERATIVO, el recuento mínimo debe estar entre 1 y 100.', {
      details: { rule: 'INVALID_ALERT_THRESHOLD', tipoCondicion, umbralValor },
    });
  }
}

function commentEntityRoute(entidadTipo: EntidadComentario, entidadId: string): string {
  switch (entidadTipo) {
    case 'CLIENTE':
      return `/clientes/${entidadId}`;
    case 'FACTURA':
      return `/facturacion/${entidadId}`;
    case 'INCIDENCIA':
      return '/cobros?tab=incidencias';
  }
}

/**
 * Patrón **Facade** (`OperativaDiariaFacade`) detrás de `AuthorizationServiceProxy`.
 * Orquesta Mesa de Trabajo Diaria, Aprobaciones/Suplentes, Comandos con `undo()`,
 * Reglas de Alerta (`Strategy`), Notificaciones Internas y Comentarios Internos.
 */
export class OperativaDiariaFacade implements IOperativaDiariaFacade {
  private readonly clock: Clock;
  private readonly newId: () => string;
  private readonly strategyRegistry: AlertaRuleStrategyRegistry;
  private readonly commandExecutor: CommandExecutor;
  private readonly approvalDelegates: ApprovalCommandDelegates;

  constructor(private readonly deps: OperativaDiariaFacadeDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
    this.strategyRegistry = deps.strategyRegistry ?? new AlertaRuleStrategyRegistry();
    this.approvalDelegates = {
      operations: deps.operations,
      facturacion: deps.facturacion,
      proposals: deps.proposals,
      conciliacion: deps.conciliacion,
      eventBus: deps.eventBus,
    };
    this.commandExecutor = new CommandExecutor({
      commandLog: deps.operations,
      eventBus: deps.eventBus,
      idGenerator: this.newId,
      undoHandlers: {
        REASIGNAR_APROBACION: createReassignApprovalUndoHandler(deps.operations, deps.eventBus),
        PAUSAR_RECORDATORIOS: createPauseRemindersUndoHandler(deps.comunicaciones, deps.deliveries),
      },
    });
  }

  private now(): UtcIsoString {
    return nowUtcIso(this.clock);
  }

  private today(): BusinessDate {
    return toBusinessDate(this.now());
  }

  private buildCommandContext(actor: AuthenticatedActor, ctx: RequestContext): CommandContext {
    const nowUtc = this.now();
    return {
      actor: { id: actor.id, email: actor.email, rol: actor.rol },
      requestId: ctx.requestId,
      ipOrigen: ctx.ipOrigen,
      nowUtc,
      today: toBusinessDate(nowUtc),
    };
  }

  private async getUmbralAutoaprobacionCents(): Promise<number> {
    const cfg = await this.deps.billingConfig.getConfig();
    if (cfg === null) {
      throw new ServiceUnavailableError('La configuración del emisor no está cargada.');
    }
    return cfg.umbralAutoaprobacionCents;
  }

  private async checkIdempotency<T>(
    key: string | null | undefined,
    operacion: IdempotencyOperation,
    usuarioId: string,
    requestHash: string,
  ): Promise<IdempotentResult<T> | null> {
    if (!key) return null;
    const existing = await this.deps.idempotency.find(key, operacion, usuarioId);
    if (existing === null) return null;
    if (existing.requestHash !== requestHash) {
      throw new ConflictError(IDEMPOTENCY_KEY_REUSED_MESSAGE, {
        details: { rule: 'IDEMPOTENCY_KEY_CONFLICT', operacion },
      });
    }
    return {
      statusCode: existing.statusCode,
      body: JSON.parse(existing.responseBody) as T,
      replayed: true,
    };
  }

  private async storeIdempotency<T>(
    key: string | null | undefined,
    operacion: IdempotencyOperation,
    usuarioId: string,
    requestHash: string,
    statusCode: 200 | 201,
    resourceId: string | null,
    body: T,
  ): Promise<void> {
    if (!key || !this.deps.idempotency.save) return;
    const nowMs = this.clock().getTime();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + IDEMPOTENCY_TTL_MS).toISOString();
    await this.deps.idempotency.save({
      clave: key,
      operacion,
      usuarioId,
      requestHash,
      statusCode,
      responseBody: JSON.stringify(body),
      entidadId: resourceId,
      createdAt: nowIso,
      expiresAt,
    });
  }

  private async mapApprovalsToDto(
    records: readonly ApprovalRecord[],
    actor: AuthenticatedActor,
    umbralAutoaprobacionCents: number,
    today: BusinessDate,
  ): Promise<ApprovalDto[]> {
    if (records.length === 0) return [];
    const userIds = new Set<string>();
    for (const r of records) {
      userIds.add(r.solicitanteUsuarioId);
      if (r.aprobadorAsignadoUsuarioId) userIds.add(r.aprobadorAsignadoUsuarioId);
      if (r.aprobadorOriginalUsuarioId) userIds.add(r.aprobadorOriginalUsuarioId);
      if (r.resueltoPorUsuarioId) userIds.add(r.resueltoPorUsuarioId);
    }
    const [users, activeDeputies] = await Promise.all([
      this.deps.operations.findUserRefsByIds([...userIds]),
      this.deps.operations.findActiveDeputiesOnDate(today),
    ]);

    return records.map((r) => {
      const eligibility = evaluateApprovalEligibility({
        actorId: actor.id,
        actorRol: actor.rol,
        solicitanteUsuarioId: r.solicitanteUsuarioId,
        aprobadorAsignadoUsuarioId: r.aprobadorAsignadoUsuarioId,
        estado: r.estado,
        importeMonedaBaseCents: r.importeMonedaBaseCents,
        umbralAutoaprobacionCents,
        activeDeputies,
        today,
      });

      return {
        id: r.id,
        tipoOperacion: r.tipoOperacion,
        entidadTipo: r.entidadTipo,
        entidadId: r.entidadId,
        clienteId: r.clienteId,
        clienteNombre: r.clienteNombre,
        titulo: r.titulo,
        motivo: r.motivo,
        importeCents: r.importeCents,
        divisa: r.divisa,
        importeMonedaBaseCents: r.importeMonedaBaseCents,
        monedaBaseSnapshot: r.monedaBaseSnapshot,
        payload: parseJsonObject(r.payloadJson),
        estado: r.estado,
        solicitante: userRefOrUnknown(users, r.solicitanteUsuarioId),
        aprobadorAsignado: userRefOrNull(users, r.aprobadorAsignadoUsuarioId),
        aprobadorOriginal: userRefOrNull(users, r.aprobadorOriginalUsuarioId),
        resueltoPor: userRefOrNull(users, r.resueltoPorUsuarioId),
        comentariosResolucion: r.comentariosResolucion,
        fechaSolicitud: r.fechaSolicitud,
        fechaResolucion: r.fechaResolucion,
        version: r.version,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        canResolve: eligibility.canResolve,
        blockedBySelfApproval: eligibility.blockedBySelfApproval,
        requiresExplicitConfirmation: isIrreversibleApprovalOperation(r.tipoOperacion),
        resolvedViaDeputy: eligibility.resolvedViaDeputy,
      };
    });
  }

  private async mapNotificationsToDto(records: readonly NotificationRecord[]): Promise<NotificationDto[]> {
    if (records.length === 0) return [];
    const userIds = new Set<string>();
    for (const r of records) {
      if (r.atendidaPorUsuarioId) userIds.add(r.atendidaPorUsuarioId);
      if (r.resueltaPorUsuarioId) userIds.add(r.resueltaPorUsuarioId);
    }
    const users = await this.deps.operations.findUserRefsByIds([...userIds]);
    return records.map((r) => ({
      id: r.id,
      destinatarioUsuarioId: r.destinatarioUsuarioId,
      destinatarioTipo: r.destinatarioTipo,
      tipo: r.tipo,
      categoriaEvento: r.categoriaEvento,
      canal: r.canal,
      prioridad: r.prioridad,
      estado: r.estado,
      requiereAccion: notificationRequiresAction(r.tipo, r.estado),
      titulo: r.titulo,
      mensaje: r.mensaje,
      reglaAlertaId: r.reglaAlertaId,
      entidadTipo: r.entidadTipo,
      entidadId: r.entidadId,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      enlaceRuta: r.enlaceRuta,
      leidaEn: r.leidaEn,
      atendidaPor: userRefOrNull(users, r.atendidaPorUsuarioId),
      atendidaEn: r.atendidaEn,
      resueltaPor: userRefOrNull(users, r.resueltaPorUsuarioId),
      resueltaEn: r.resueltaEn,
      notasResolucion: r.notasResolucion,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  private async mapAlertRulesToDto(records: readonly AlertRuleRecord[]): Promise<AlertRuleDto[]> {
    if (records.length === 0) return [];
    const users = await this.deps.operations.findUserRefsByIds(records.map((r) => r.configuradoPorUsuarioId));
    return records.map((r) => ({
      id: r.id,
      codigo: r.codigo,
      nombre: r.nombre,
      descripcion: r.descripcion,
      tipoCondicion: r.tipoCondicion,
      umbralValor: r.umbralValor,
      parametros: parseJsonObject(r.parametrosJson) as AlertRuleParametros,
      prioridad: r.prioridad,
      canalDefecto: r.canalDefecto,
      destinatarioTipo: r.destinatarioTipo,
      activa: r.activa,
      configuradoPor: userRefOrUnknown(users, r.configuradoPorUsuarioId),
      version: r.version,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  private async mapDeputiesToDto(records: readonly ApprovalDeputyRecord[], today: BusinessDate): Promise<ApprovalDeputyDto[]> {
    if (records.length === 0) return [];
    const ids = new Set<string>();
    for (const r of records) {
      ids.add(r.titularUsuarioId);
      ids.add(r.suplenteUsuarioId);
      ids.add(r.creadoPorUsuarioId);
      if (r.revocadoPorUsuarioId) ids.add(r.revocadoPorUsuarioId);
    }
    const users = await this.deps.operations.findUserRefsByIds([...ids]);
    return records.map((r) => ({
      id: r.id,
      titular: userRefOrUnknown(users, r.titularUsuarioId),
      suplente: userRefOrUnknown(users, r.suplenteUsuarioId),
      fechaInicio: r.fechaInicio,
      fechaFin: r.fechaFin,
      motivo: r.motivo,
      activa: r.activa,
      vigenteHoy: isDeputyActiveOnDate(r, today),
      creadoPor: userRefOrUnknown(users, r.creadoPorUsuarioId),
      revocadoPor: userRefOrNull(users, r.revocadoPorUsuarioId),
      revocadoEn: r.revocadoEn,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  private async mapCommentsToDto(records: readonly CommentRecord[], actor: AuthenticatedActor): Promise<CommentDto[]> {
    if (records.length === 0) return [];
    const userIds = new Set<string>();
    for (const r of records) {
      userIds.add(r.autorUsuarioId);
      for (const mId of parseStringArray(r.mencionesJson)) {
        userIds.add(mId);
      }
    }
    const users = await this.deps.operations.findUserRefsByIds([...userIds]);
    const isAdmin = actor.rol === 'ADMINISTRADOR' || actor.rol === 'SUPERADMINISTRADOR';
    return records.map((r) => {
      const mentionIds = parseStringArray(r.mencionesJson);
      const menciones: CommentMentionDto[] = mentionIds
        .map((id) => users.get(id))
        .filter((u): u is UserRef => u !== undefined)
        .map((u) => ({ usuarioId: u.id, nombre: u.nombre, email: u.email }));

      return {
        id: r.id,
        entidadTipo: r.entidadTipo,
        entidadId: r.entidadId,
        clienteId: r.clienteId,
        autor: userRefOrUnknown(users, r.autorUsuarioId),
        tipo: r.tipo,
        restringido: r.restringido,
        contenido: r.contenido,
        menciones,
        editado: r.editado,
        editadoEn: r.editadoEn,
        version: r.version,
        canEdit: isAdmin || r.autorUsuarioId === actor.id,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    });
  }

  /* ------------------------------------ 1. Mesa de Trabajo Diaria (FR-66) ------------------------------------ */

  async getDailyWorkbench(
    actor: AuthenticatedActor,
    query: DailyWorkbenchQuery,
    scope: AccessScopeFilter,
    canReadAdminInbox: boolean,
  ): Promise<DailyWorkbenchResponse> {
    const fecha = query.fecha ? parseBusinessDate(query.fecha) : this.today();
    const umbral = await this.getUmbralAutoaprobacionCents();

    const [
      notificationsResult,
      vencimientosProximos,
      impagos,
      fallosEntrega,
      conciliacionesPendientes,
      approvalsRaw,
      revisionesPendientes,
    ] = await Promise.all([
      this.deps.operations.listNotifications({
        usuarioId: actor.id,
        canReadAdminInbox,
        bandeja: canReadAdminInbox ? 'TODAS' : 'PROPIA',
        limit: 50,
        offset: 0,
      }),
      this.deps.operations.loadWorkbenchUpcomingInvoices(fecha, 7, scope),
      this.deps.operations.loadWorkbenchOverdueInvoices(fecha, scope),
      this.deps.operations.loadWorkbenchDeliveryFailures(scope),
      this.deps.operations.loadWorkbenchPendingPayments(actor.id, canReadAdminInbox, scope),
      this.deps.operations.listApprovals(
        { estado: 'PENDIENTE', limit: 30, offset: 0 },
        scope,
        canReadAdminInbox ? null : actor.id,
      ),
      this.deps.operations.loadWorkbenchPendingReviews(fecha, scope),
    ]);

    const pendingNotifRecords = notificationsResult.items.filter((n) => notificationRequiresAction(n.tipo, n.estado));
    const [alertasPendientes, aprobacionesPendientes] = await Promise.all([
      this.mapNotificationsToDto(pendingNotifRecords.slice(0, 15)),
      this.mapApprovalsToDto(approvalsRaw.items, actor, umbral, fecha),
    ]);

    return {
      fecha,
      esVistaGlobal: scope.mode === 'ALL',
      resumen: {
        notificacionesPendientes: pendingNotifRecords.length,
        vencimientosProximos: vencimientosProximos.length,
        impagos: impagos.length,
        fallosEntrega: fallosEntrega.length,
        conciliacionesPendientes: conciliacionesPendientes.length,
        aprobacionesPendientes: approvalsRaw.total,
        revisionesPendientes: revisionesPendientes.length,
      },
      alertasPendientes,
      vencimientosProximos,
      impagos,
      fallosEntrega,
      conciliacionesPendientes,
      aprobacionesPendientes,
      revisionesPendientes,
    };
  }

  /* ------------------------------------ 2. Aprobaciones y Suplentes (FR-33, FR-34) ------------------------------------ */

  async listApprovals(
    actor: AuthenticatedActor,
    query: ListApprovalsQuery,
    scope: AccessScopeFilter,
    canReadAll: boolean,
  ): Promise<ApprovalsListResponse> {
    const today = this.today();
    const umbral = await this.getUmbralAutoaprobacionCents();
    const raw = await this.deps.operations.listApprovals(
      {
        ...(query.estado ? { estado: query.estado } : {}),
        ...(query.tipoOperacion ? { tipoOperacion: query.tipoOperacion } : {}),
        ...(query.aprobadorId ? { aprobadorId: query.aprobadorId } : {}),
        limit: query.soloAccionables ? 100 : query.limit,
        offset: query.soloAccionables ? 0 : query.offset,
      },
      scope,
      canReadAll ? null : actor.id,
    );

    const mapped = await this.mapApprovalsToDto(raw.items, actor, umbral, today);
    if (query.soloAccionables) {
      const actionable = mapped.filter((item) => item.canResolve);
      return {
        items: actionable.slice(query.offset, query.offset + query.limit),
        total: actionable.length,
        limit: query.limit,
        offset: query.offset,
      };
    }

    return {
      items: mapped,
      total: raw.total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async getApproval(actor: AuthenticatedActor, id: string): Promise<ApprovalDto> {
    const record = await this.deps.operations.findApprovalById(id);
    if (record === null) {
      throw new NotFoundError('La solicitud de aprobación solicitada no existe.');
    }
    const umbral = await this.getUmbralAutoaprobacionCents();
    const [dto] = await this.mapApprovalsToDto([record], actor, umbral, this.today());
    if (dto === undefined) throw new NotFoundError('La solicitud de aprobación solicitada no existe.');
    return dto;
  }

  async createApproval(
    actor: AuthenticatedActor,
    input: CreateApprovalInput,
    ctx: RequestContext,
  ): Promise<ApprovalDto> {
    const config = await this.deps.billingConfig.getConfig();
    if (config === null) {
      throw new ServiceUnavailableError('La configuración del emisor no está cargada.');
    }

    await this.assertApprovalEntityBelongsToClient(input);

    if (input.aprobadorAsignadoUsuarioId) {
      const users = await this.deps.operations.findUsersByIds([input.aprobadorAsignadoUsuarioId]);
      const target = users.get(input.aprobadorAsignadoUsuarioId);
      if (target === undefined || !target.activo || (target.rol !== 'ADMINISTRADOR' && target.rol !== 'SUPERADMINISTRADOR')) {
        throw new UnprocessableEntityError(APPROVAL_MESSAGES.INVALID_ASSIGNEE_ROLE, {
          details: { rule: 'INVALID_ASSIGNEE_ROLE' },
        });
      }
    }

    const today = this.today();
    let importeMonedaBaseCents = input.importeCents;
    if (input.divisa !== config.divisaBase) {
      const rate = await this.deps.exchangeRates.findLatest(input.divisa, config.divisaBase, today);
      if (rate === null) {
        throw new UnprocessableEntityError(
          `No existe tasa de cambio histórica registrada de ${input.divisa} a ${config.divisaBase}.`,
          { details: { rule: 'EXCHANGE_RATE_MISSING', divisa: input.divisa, monedaBase: config.divisaBase } },
        );
      }
      importeMonedaBaseCents = convertCentsWithRateMicros(cents(input.importeCents), rateMicros(rate.tasaMicros));
    }

    const now = this.now();
    const id = this.newId();
    const assigned = input.aprobadorAsignadoUsuarioId ?? null;
    const inserted = await this.deps.operations.insertApproval({
      id,
      tipoOperacion: input.tipoOperacion,
      entidadTipo: input.entidadTipo,
      entidadId: input.entidadId,
      clienteId: input.clienteId,
      titulo: input.titulo,
      motivo: input.motivo,
      importeCents: input.importeCents,
      divisa: input.divisa,
      importeMonedaBaseCents,
      monedaBaseSnapshot: config.divisaBase,
      payloadJson: JSON.stringify({ manual: true }),
      estado: 'PENDIENTE',
      solicitanteUsuarioId: actor.id,
      aprobadorAsignadoUsuarioId: assigned,
      aprobadorOriginalUsuarioId: assigned,
      fechaSolicitud: now,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    if (!inserted.ok) {
      throw new ConflictError('Ya existe una solicitud de aprobación pendiente para esa entidad.', {
        details: { rule: 'DUPLICATE_PENDING_APPROVAL', entidadTipo: input.entidadTipo, entidadId: input.entidadId },
      });
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.APPROVAL_REQUESTED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.SOLICITUD_APROBACION, id },
      after: {
        tipoOperacion: input.tipoOperacion,
        entidadTipo: input.entidadTipo,
        entidadId: input.entidadId,
        clienteId: input.clienteId,
        titulo: input.titulo,
        importeCents: input.importeCents,
        divisa: input.divisa,
        importeMonedaBaseCents,
        aprobadorAsignadoUsuarioId: assigned,
      },
      motivo: input.motivo,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return this.getApproval(actor, id);
  }

  /**
   * Garantiza la coherencia de una solicitud manual: el cliente existe (`404`) y la entidad referenciada
   * es el propio cliente o una factura existente (`404`) que pertenece a ese cliente (`422`).
   */
  private async assertApprovalEntityBelongsToClient(input: CreateApprovalInput): Promise<void> {
    const clienteExistente = await this.deps.operations.findCommentEntityClientId('CLIENTE', input.clienteId);
    if (clienteExistente === null) {
      throw new NotFoundError('El cliente indicado en la solicitud no existe.');
    }

    if (input.entidadTipo === 'CLIENTE') {
      if (input.entidadId !== input.clienteId) {
        throw new UnprocessableEntityError(
          'Cuando la entidad asociada es un CLIENTE, su identificador debe coincidir con el cliente de la solicitud.',
          { details: { rule: 'APPROVAL_ENTITY_CLIENT_MISMATCH', entidadTipo: input.entidadTipo } },
        );
      }
      return;
    }

    const facturaClienteId = await this.deps.operations.findInvoiceClientId(input.entidadId);
    if (facturaClienteId === null) {
      throw new NotFoundError('La factura asociada a la solicitud no existe.');
    }
    if (facturaClienteId !== input.clienteId) {
      throw new UnprocessableEntityError('La factura indicada no pertenece al cliente de la solicitud.', {
        details: { rule: 'APPROVAL_ENTITY_CLIENT_MISMATCH', entidadTipo: input.entidadTipo },
      });
    }
  }

  async approveApproval(
    actor: AuthenticatedActor,
    id: string,
    input: ApproveApprovalInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<ApprovalResolveResponse>> {
    const requestHash = await computeRequestHash(id, { action: 'APPROVE', ...input });
    const replayed = await this.checkIdempotency<ApprovalResolveResponse>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.APPROVAL_RESOLVE,
      actor.id,
      requestHash,
    );
    if (replayed !== null) return replayed;

    const record = await this.deps.operations.findApprovalById(id);
    if (record === null) {
      throw new NotFoundError('La solicitud de aprobación solicitada no existe.');
    }

    const umbral = await this.getUmbralAutoaprobacionCents();
    const cmd = new AprobarSolicitudCommand(
      record,
      {
        expectedVersion: input.version,
        comentariosResolucion: input.comentariosResolucion ?? null,
        confirmarIrreversible: input.confirmarIrreversible,
        umbralAutoaprobacionCents: umbral,
      },
      this.approvalDelegates,
    );

    const exec = await this.commandExecutor.execute(cmd, this.buildCommandContext(actor, ctx));
    const approval = await this.getApproval(actor, id);
    const body: ApprovalResolveResponse = { ...exec, approval };

    await this.storeIdempotency(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.APPROVAL_RESOLVE,
      actor.id,
      requestHash,
      200,
      id,
      body,
    );
    return { statusCode: 200, body, replayed: false };
  }

  async rejectApproval(
    actor: AuthenticatedActor,
    id: string,
    input: RejectApprovalInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<ApprovalResolveResponse>> {
    const requestHash = await computeRequestHash(id, { action: 'REJECT', ...input });
    const replayed = await this.checkIdempotency<ApprovalResolveResponse>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.APPROVAL_RESOLVE,
      actor.id,
      requestHash,
    );
    if (replayed !== null) return replayed;

    const record = await this.deps.operations.findApprovalById(id);
    if (record === null) {
      throw new NotFoundError('La solicitud de aprobación solicitada no existe.');
    }

    const umbral = await this.getUmbralAutoaprobacionCents();
    const cmd = new RechazarSolicitudCommand(
      record,
      {
        expectedVersion: input.version,
        comentariosResolucion: input.comentariosResolucion,
        umbralAutoaprobacionCents: umbral,
      },
      this.approvalDelegates,
    );

    const exec = await this.commandExecutor.execute(cmd, this.buildCommandContext(actor, ctx));
    const approval = await this.getApproval(actor, id);
    const body: ApprovalResolveResponse = { ...exec, approval };

    await this.storeIdempotency(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.APPROVAL_RESOLVE,
      actor.id,
      requestHash,
      200,
      id,
      body,
    );
    return { statusCode: 200, body, replayed: false };
  }

  async reassignApproval(
    actor: AuthenticatedActor,
    id: string,
    input: ReassignApprovalInput,
    ctx: RequestContext,
  ): Promise<ApprovalReassignResponse> {
    const record = await this.deps.operations.findApprovalById(id);
    if (record === null) {
      throw new NotFoundError('La solicitud de aprobación solicitada no existe.');
    }

    const cmd = new ReasignarAprobacionCommand(
      record,
      {
        expectedVersion: input.version,
        nuevoAprobadorUsuarioId: input.nuevoAprobadorUsuarioId,
        motivo: input.motivo,
      },
      this.deps.operations,
      this.deps.eventBus,
    );

    const exec = await this.commandExecutor.execute(cmd, this.buildCommandContext(actor, ctx));
    const approval = await this.getApproval(actor, id);
    return { ...exec, approval };
  }

  async listDeputies(_actor: AuthenticatedActor): Promise<{ items: ApprovalDeputyDto[] }> {
    const rows = await this.deps.operations.listDeputies();
    return { items: await this.mapDeputiesToDto(rows, this.today()) };
  }

  async createDeputy(
    actor: AuthenticatedActor,
    input: CreateDeputyInput,
    ctx: RequestContext,
  ): Promise<ApprovalDeputyDto> {
    const users = await this.deps.operations.findUsersByIds([input.titularUsuarioId, input.suplenteUsuarioId]);
    const titular = users.get(input.titularUsuarioId);
    const suplente = users.get(input.suplenteUsuarioId);

    const isAdminUser = (u: { activo: boolean; rol: string } | undefined) =>
      u !== undefined && u.activo && (u.rol === 'ADMINISTRADOR' || u.rol === 'SUPERADMINISTRADOR');

    if (!isAdminUser(titular) || !isAdminUser(suplente)) {
      throw new UnprocessableEntityError(APPROVAL_MESSAGES.INVALID_DEPUTY_ROLE, {
        details: { rule: 'INVALID_DEPUTY_ROLE' },
      });
    }

    const now = this.now();
    const record: ApprovalDeputyRecord = {
      id: this.newId(),
      titularUsuarioId: input.titularUsuarioId,
      suplenteUsuarioId: input.suplenteUsuarioId,
      fechaInicio: parseBusinessDate(input.fechaInicio),
      fechaFin: parseBusinessDate(input.fechaFin),
      motivo: input.motivo,
      activa: true,
      creadoPorUsuarioId: actor.id,
      revocadoPorUsuarioId: null,
      revocadoEn: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.deps.operations.insertDeputy(record);

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.APPROVAL_DEPUTY_CREATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.SUPLENTE_APROBACION, id: record.id },
      after: {
        titularUsuarioId: record.titularUsuarioId,
        suplenteUsuarioId: record.suplenteUsuarioId,
        fechaInicio: record.fechaInicio,
        fechaFin: record.fechaFin,
      },
      motivo: record.motivo,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    const [dto] = await this.mapDeputiesToDto([record], this.today());
    if (dto === undefined) throw new NotFoundError('No se pudo cargar la suplencia creada.');
    return dto;
  }

  async revokeDeputy(actor: AuthenticatedActor, id: string, ctx: RequestContext): Promise<ApprovalDeputyDto> {
    const existing = await this.deps.operations.findDeputyById(id);
    if (existing === null) {
      throw new NotFoundError('La suplencia de aprobación solicitada no existe.');
    }
    if (!existing.activa) {
      throw new ConflictError('La suplencia de aprobación ya se encuentra revocada.', {
        details: { rule: 'DEPUTY_ALREADY_REVOKED' },
      });
    }

    const now = this.now();
    const revoked = await this.deps.operations.revokeDeputy(id, actor.id, now);
    if (!revoked) {
      throw new ConflictError('La suplencia de aprobación ya fue revocada concurrentemente.', {
        details: { rule: 'DEPUTY_ALREADY_REVOKED' },
      });
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.APPROVAL_DEPUTY_REVOKED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.SUPLENTE_APROBACION, id },
      before: { activa: true, titularUsuarioId: existing.titularUsuarioId, suplenteUsuarioId: existing.suplenteUsuarioId },
      after: { activa: false, revocadoPorUsuarioId: actor.id, revocadoEn: now },
      motivo: 'Revocación manual de suplencia de aprobación',
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    const updated = await this.deps.operations.findDeputyById(id);
    const [dto] = await this.mapDeputiesToDto(updated ? [updated] : [], this.today());
    if (dto === undefined) throw new NotFoundError('La suplencia solicitada no existe.');
    return dto;
  }

  /* ------------------------------------ 3. Comandos y Undo (Patrón Command — FR-42) ------------------------------------ */

  async pauseReminders(
    actor: AuthenticatedActor,
    input: PauseRemindersCommandInput,
    ctx: RequestContext,
  ): Promise<CommandResultDto<CommunicationControlPublic>> {
    const cmd = new PausarRecordatoriosCommand(
      {
        facturaId: input.facturaId,
        motivoPausa: input.motivoPausa,
        detalle: input.detalle,
        ...(input.fechaRevision !== undefined ? { fechaRevision: input.fechaRevision } : {}),
      },
      this.deps.comunicaciones,
      this.deps.deliveries,
    );
    return this.commandExecutor.execute(cmd, this.buildCommandContext(actor, ctx));
  }

  async undoCommand(
    actor: AuthenticatedActor,
    commandId: string,
    input: UndoCommandInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<UndoCommandResponse>> {
    const requestHash = await computeRequestHash(commandId, input);
    const replayed = await this.checkIdempotency<UndoCommandResponse>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.COMMAND_UNDO,
      actor.id,
      requestHash,
    );
    if (replayed !== null) return replayed;

    const result = await this.commandExecutor.undo(commandId, input.motivo, this.buildCommandContext(actor, ctx));
    await this.storeIdempotency(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.COMMAND_UNDO,
      actor.id,
      requestHash,
      200,
      commandId,
      result,
    );
    return { statusCode: 200, body: result, replayed: false };
  }

  /**
   * Revierte o desvincula una conciliación a través de `RevertirConciliacionCommand` (irreversible),
   * dejando trazabilidad unificada en `comandos_ejecutados`. Los reintentos con la misma
   * `Idempotency-Key` se delegan directamente en `ConciliacionFacade` (replay o `409`)
   * para no registrar un comando duplicado.
   */
  async revertReconciliation(
    actor: AuthenticatedActor,
    reconciliationId: string,
    input: RevertReconciliationInput,
    ctx: RequestContext,
    idempotencyKey: string | null = null,
  ): Promise<IdempotentResult<RevertReconciliationResponse>> {
    if (idempotencyKey) {
      const existing = await this.deps.idempotency.find(idempotencyKey, IDEMPOTENCY_OPERATIONS.PAYMENT_REVERT, actor.id);
      if (existing !== null) {
        return this.deps.conciliacion.revertReconciliation(actor, reconciliationId, input, ctx, idempotencyKey);
      }
    }

    const cmd = new RevertirConciliacionCommand(reconciliationId, input, idempotencyKey, this.deps.conciliacion);
    const exec = await this.commandExecutor.execute(cmd, this.buildCommandContext(actor, ctx));
    return { statusCode: 200, body: exec.data, replayed: false };
  }

  async listRecentCommands(actor: AuthenticatedActor): Promise<{ items: CommandExecutionDto[] }> {
    const rows = await this.deps.operations.listRecentCommandsByUser(actor.id, 20);
    const userIds = new Set<string>();
    for (const r of rows) {
      userIds.add(r.ejecutadoPorUsuarioId);
      if (r.deshechoPorUsuarioId) userIds.add(r.deshechoPorUsuarioId);
    }
    const users = await this.deps.operations.findUserRefsByIds([...userIds]);
    const now = this.now();

    return {
      items: rows.map((r) => ({
        id: r.id,
        commandType: r.commandType,
        entidadTipo: r.entidadTipo,
        entidadId: r.entidadId,
        reversible: r.reversible,
        estado: r.estado,
        motivo: r.motivo,
        ejecutadoPor: userRefOrUnknown(users, r.ejecutadoPorUsuarioId),
        ejecutadoEn: r.ejecutadoEn,
        deshechoPor: userRefOrNull(users, r.deshechoPorUsuarioId),
        deshechoEn: r.deshechoEn,
        motivoDeshacer: r.motivoDeshacer,
        undoExpiresAt: r.undoExpiresAt,
        canUndoNow: r.reversible && r.estado === 'EJECUTADO' && r.undoExpiresAt !== null && now <= r.undoExpiresAt,
      })),
    };
  }

  /* ------------------------------------ 4. Reglas de Alerta Corporativa (Strategy — FR-26, FR-79) ------------------------------------ */

  async listAlertRules(_actor: AuthenticatedActor): Promise<{ items: AlertRuleDto[] }> {
    const rows = await this.deps.operations.listAlertRules(false);
    return { items: await this.mapAlertRulesToDto(rows) };
  }

  async createAlertRule(
    actor: AuthenticatedActor,
    input: CreateAlertRuleInput,
    ctx: RequestContext,
  ): Promise<AlertRuleDto> {
    validateThresholdForCondition(input.tipoCondicion, input.umbralValor);
    const now = this.now();
    const record: AlertRuleRecord = {
      id: this.newId(),
      codigo: input.codigo,
      nombre: input.nombre,
      descripcion: input.descripcion,
      tipoCondicion: input.tipoCondicion,
      umbralValor: input.umbralValor,
      parametrosJson: JSON.stringify(input.parametros ?? {}),
      prioridad: input.prioridad,
      canalDefecto: input.canalDefecto,
      destinatarioTipo: input.destinatarioTipo,
      activa: input.activa,
      configuradoPorUsuarioId: actor.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    const inserted = await this.deps.operations.insertAlertRule(record);
    if (!inserted.ok) {
      throw new ConflictError(`Ya existe una regla de alerta con el código «${input.codigo}».`, {
        details: { rule: 'DUPLICATE_ALERT_RULE_CODE', codigo: input.codigo },
      });
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.ALERT_RULE_CREATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.REGLA_ALERTA_CORPORATIVA, id: record.id },
      after: {
        codigo: record.codigo,
        nombre: record.nombre,
        tipoCondicion: record.tipoCondicion,
        umbralValor: record.umbralValor,
        activa: record.activa,
      },
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    const [dto] = await this.mapAlertRulesToDto([record]);
    if (dto === undefined) throw new NotFoundError('No se pudo cargar la regla creada.');
    return dto;
  }

  async updateAlertRule(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateAlertRuleInput,
    ctx: RequestContext,
  ): Promise<AlertRuleDto> {
    const existing = await this.deps.operations.findAlertRuleById(id);
    if (existing === null) {
      throw new NotFoundError('La regla de alerta solicitada no existe.');
    }
    if (existing.version !== input.version) {
      throw new ConflictError('La regla de alerta fue modificada por otro usuario. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT', expectedVersion: input.version, currentVersion: existing.version },
      });
    }
    if (input.umbralValor !== undefined) {
      validateThresholdForCondition(existing.tipoCondicion, input.umbralValor);
    }

    const now = this.now();
    const updated = await this.deps.operations.updateAlertRule({
      id,
      expectedVersion: input.version,
      changes: {
        ...(input.nombre !== undefined ? { nombre: input.nombre } : {}),
        ...(input.descripcion !== undefined ? { descripcion: input.descripcion } : {}),
        ...(input.umbralValor !== undefined ? { umbralValor: input.umbralValor } : {}),
        ...(input.parametros !== undefined ? { parametrosJson: JSON.stringify(input.parametros) } : {}),
        ...(input.prioridad !== undefined ? { prioridad: input.prioridad } : {}),
        ...(input.canalDefecto !== undefined ? { canalDefecto: input.canalDefecto } : {}),
        ...(input.destinatarioTipo !== undefined ? { destinatarioTipo: input.destinatarioTipo } : {}),
        ...(input.activa !== undefined ? { activa: input.activa } : {}),
      },
      updatedAt: now,
    });
    if (updated === null) {
      throw new ConflictError('La regla de alerta fue modificada concurrentemente. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.ALERT_RULE_UPDATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.REGLA_ALERTA_CORPORATIVA, id },
      before: {
        nombre: existing.nombre,
        umbralValor: existing.umbralValor,
        activa: existing.activa,
        version: existing.version,
      },
      after: {
        nombre: updated.nombre,
        umbralValor: updated.umbralValor,
        activa: updated.activa,
        version: updated.version,
      },
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    const [dto] = await this.mapAlertRulesToDto([updated]);
    if (dto === undefined) throw new NotFoundError('La regla de alerta solicitada no existe.');
    return dto;
  }

  async previewAlertRule(_actor: AuthenticatedActor, input: PreviewAlertRuleInput): Promise<AlertPreviewResponse> {
    const fechaNegocio = input.fechaNegocio ? parseBusinessDate(input.fechaNegocio) : this.today();
    const [facturasRecientes, facturasProximasVencer, fallosOperativos] = await Promise.all([
      input.tipoCondicion === 'DESVIACION_PORCENTUAL'
        ? this.deps.operations.loadInvoiceDeviationSamples()
        : Promise.resolve([]),
      input.tipoCondicion === 'VENCIMIENTO_PROXIMO'
        ? this.deps.operations.loadUpcomingDueInvoiceSamples()
        : Promise.resolve([]),
      input.tipoCondicion === 'FALLO_OPERATIVO'
        ? this.deps.operations.loadOperationalFailureSamples()
        : Promise.resolve([]),
    ]);

    const config: AlertRuleConfig = {
      id: input.reglaId ?? 'preview',
      codigo: 'PREVIEW',
      nombre: input.nombre,
      tipoCondicion: input.tipoCondicion,
      umbralValor: input.umbralValor,
      parametros: input.parametros ?? {},
      prioridad: input.prioridad,
      canalDefecto: input.canalDefecto,
      destinatarioTipo: input.destinatarioTipo,
    };

    const strategy = this.strategyRegistry.get(input.tipoCondicion);
    const coincidencias = strategy.evaluate({
      regla: config,
      today: fechaNegocio,
      facturasRecientes,
      facturasProximasVencer,
      fallosOperativos,
    });

    return {
      fechaNegocio,
      tipoCondicion: input.tipoCondicion,
      totalCoincidencias: coincidencias.length,
      coincidencias,
    };
  }

  async evaluateActiveAlertRules(
    actor: AuthenticatedActor | null,
    input: EvaluateAlertsInput,
    ctx: RequestContext,
  ): Promise<AlertEvaluationResponse> {
    const fechaNegocio = input.fechaNegocio ? parseBusinessDate(input.fechaNegocio) : this.today();
    const rules = await this.deps.operations.listAlertRules(true);
    if (rules.length === 0) {
      return {
        fechaNegocio,
        reglasEvaluadas: 0,
        candidatosDetectados: 0,
        notificacionesCreadas: 0,
        duplicadasOmitidas: 0,
        detallePorRegla: [],
      };
    }

    const [facturasRecientes, facturasProximasVencer, fallosOperativos] = await Promise.all([
      this.deps.operations.loadInvoiceDeviationSamples(),
      this.deps.operations.loadUpcomingDueInvoiceSamples(),
      this.deps.operations.loadOperationalFailureSamples(),
    ]);

    const now = this.now();
    let candidatosDetectados = 0;
    let notificacionesCreadas = 0;
    let duplicadasOmitidas = 0;
    const detallePorRegla: AlertEvaluationResponse['detallePorRegla'] = [];

    for (const rule of rules) {
      const config: AlertRuleConfig = {
        id: rule.id,
        codigo: rule.codigo,
        nombre: rule.nombre,
        tipoCondicion: rule.tipoCondicion,
        umbralValor: rule.umbralValor,
        parametros: parseJsonObject(rule.parametrosJson) as AlertRuleConfig['parametros'],
        prioridad: rule.prioridad,
        canalDefecto: rule.canalDefecto,
        destinatarioTipo: rule.destinatarioTipo,
      };
      const strategy = this.strategyRegistry.get(rule.tipoCondicion);
      const candidates = strategy.evaluate({
        regla: config,
        today: fechaNegocio,
        facturasRecientes,
        facturasProximasVencer,
        fallosOperativos,
      });

      candidatosDetectados += candidates.length;
      let ruleCreated = 0;

      for (const candidate of candidates) {
        const targets: Array<{ destinatarioTipo: 'RESPONSABLE_CARTERA' | 'BANDEJA_ADMINISTRACION'; userId: string | null; suffix: string }> = [];
        if (rule.destinatarioTipo === 'RESPONSABLE_CARTERA') {
          if (candidate.responsableUsuarioId !== null) {
            targets.push({ destinatarioTipo: 'RESPONSABLE_CARTERA', userId: candidate.responsableUsuarioId, suffix: 'CARTERA' });
          } else {
            targets.push({ destinatarioTipo: 'BANDEJA_ADMINISTRACION', userId: null, suffix: 'ADMIN' });
          }
        } else if (rule.destinatarioTipo === 'BANDEJA_ADMINISTRACION') {
          targets.push({ destinatarioTipo: 'BANDEJA_ADMINISTRACION', userId: null, suffix: 'ADMIN' });
        } else {
          // AMBOS
          if (candidate.responsableUsuarioId !== null) {
            targets.push({ destinatarioTipo: 'RESPONSABLE_CARTERA', userId: candidate.responsableUsuarioId, suffix: 'CARTERA' });
          }
          targets.push({ destinatarioTipo: 'BANDEJA_ADMINISTRACION', userId: null, suffix: 'ADMIN' });
        }

        for (const target of targets) {
          let canal = rule.canalDefecto;
          if (target.userId !== null) {
            const pref = await this.deps.operations.findUserPreference(target.userId, 'ALERTA');
            canal = resolveNotificationDelivery({
              tipo: 'ALERTA',
              defaultCanal: rule.canalDefecto,
              preference: pref,
            }).canal;
          }

          const created = await this.deps.operations.createNotificationIfNotExists({
            id: this.newId(),
            destinatarioUsuarioId: target.userId,
            destinatarioTipo: target.destinatarioTipo,
            tipo: 'ALERTA',
            categoriaEvento: rule.tipoCondicion,
            canal,
            prioridad: rule.prioridad,
            estado: 'PENDIENTE',
            titulo: candidate.titulo,
            mensaje: candidate.mensaje,
            claveDeduplicacion: `${candidate.claveDeduplicacion}:${target.suffix}`,
            reglaAlertaId: rule.id,
            entidadTipo: candidate.entidadTipo,
            entidadId: candidate.entidadId,
            clienteId: candidate.clienteId,
            enlaceRuta: candidate.enlaceRuta,
            createdAt: now,
            updatedAt: now,
          });
          if (created) {
            notificacionesCreadas += 1;
            ruleCreated += 1;
          } else {
            duplicadasOmitidas += 1;
          }
        }
      }

      detallePorRegla.push({
        reglaId: rule.id,
        codigo: rule.codigo,
        candidatos: candidates.length,
        creadas: ruleCreated,
      });
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.ALERT_RULES_EVALUATED,
      occurredAt: now,
      actor: actor ? actorToEventActor(actor) : { usuarioId: null, email: 'cron@turbineh.com', rol: 'SISTEMA' },
      entity: { tipo: AUDIT_ENTITIES.REGLA_ALERTA_CORPORATIVA, id: null },
      after: {
        fechaNegocio,
        reglasEvaluadas: rules.length,
        candidatosDetectados,
        notificacionesCreadas,
        duplicadasOmitidas,
      },
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return {
      fechaNegocio,
      reglasEvaluadas: rules.length,
      candidatosDetectados,
      notificacionesCreadas,
      duplicadasOmitidas,
      detallePorRegla,
    };
  }

  /* ------------------------------------ 5. Notificaciones Internas y Preferencias (FR-27, FR-65, RB-25) ------------------------------------ */

  async listNotifications(
    actor: AuthenticatedActor,
    query: ListNotificationsQuery,
    canReadAdminInbox: boolean,
  ): Promise<NotificationsListResponse> {
    const bandeja = query.bandeja ?? (canReadAdminInbox ? 'TODAS' : 'PROPIA');
    const raw = await this.deps.operations.listNotifications({
      usuarioId: actor.id,
      canReadAdminInbox,
      bandeja,
      ...(query.tipo ? { tipo: query.tipo } : {}),
      ...(query.prioridad ? { prioridad: query.prioridad } : {}),
      ...(query.estado ? { estado: query.estado } : {}),
      ...(query.canal ? { canal: query.canal } : {}),
      limit: query.limit,
      offset: query.offset,
    });

    return {
      items: await this.mapNotificationsToDto(raw.items),
      total: raw.total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async getNotificationsSummary(
    actor: AuthenticatedActor,
    canReadAdminInbox: boolean,
  ): Promise<NotificationsSummaryResponse> {
    const data = await this.deps.operations.getNotificationsSummaryData(actor.id, canReadAdminInbox);
    return {
      pendientesPropias: data.pendientesPropias,
      noLeidasPropias: data.noLeidasPropias,
      requierenAccionPropias: data.requierenAccionPropias,
      pendientesAdministracion: data.pendientesAdministracion,
      totalPendientesBadge: data.requierenAccionPropias + data.pendientesAdministracion,
      resumenDiario: await this.mapNotificationsToDto(data.resumenDiario),
    };
  }

  async updateNotificationState(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateNotificationStateInput,
    ctx: RequestContext,
  ): Promise<NotificationDto> {
    const current = await this.deps.operations.findNotificationById(id);
    if (current === null) {
      throw new NotFoundError('La notificación interna solicitada no existe.');
    }

    assertValidNotificationTransition(current.tipo, current.estado, input.estado);

    const now = this.now();
    const updated = await this.deps.operations.updateNotificationState({
      id,
      estado: input.estado,
      ...(current.leidaEn === null ? { leidaEn: now } : {}),
      ...(input.estado === 'ATENDIDA'
        ? { atendidaPorUsuarioId: actor.id, atendidaEn: now }
        : {}),
      ...(input.estado === 'RESUELTA'
        ? {
            ...(current.atendidaPorUsuarioId === null ? { atendidaPorUsuarioId: actor.id, atendidaEn: now } : {}),
            resueltaPorUsuarioId: actor.id,
            resueltaEn: now,
          }
        : {}),
      ...(input.notasResolucion !== undefined ? { notasResolucion: input.notasResolucion ?? null } : {}),
      updatedAt: now,
    });

    if (updated === null) {
      throw new ConflictError('No se pudo actualizar el estado de la notificación.');
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.NOTIFICATION_STATE_CHANGED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.NOTIFICACION_INTERNA, id },
      before: { estado: current.estado },
      after: {
        estado: updated.estado,
        tipo: updated.tipo,
        requiereAccion: notificationRequiresAction(updated.tipo, updated.estado),
      },
      motivo: input.notasResolucion ?? null,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    const [dto] = await this.mapNotificationsToDto([updated]);
    if (dto === undefined) throw new NotFoundError('La notificación solicitada no existe.');
    return dto;
  }

  async getNotificationPreferences(actor: AuthenticatedActor): Promise<{ preferencias: NotificationPreferenceDto[] }> {
    const existing = await this.deps.operations.listUserPreferences(actor.id);
    const byType = new Map(existing.map((p) => [p.tipoNotificacion, p]));

    return {
      preferencias: TIPO_NOTIFICACION_VALUES.map((tipo) => {
        const saved = byType.get(tipo);
        return {
          tipoNotificacion: tipo,
          canal: saved?.canal ?? 'TIEMPO_REAL',
          silenciada: tipo === 'INFORMATIVA' ? (saved?.silenciada ?? false) : false,
          puedeSilenciar: tipo === 'INFORMATIVA',
          updatedAt: saved?.updatedAt ?? null,
        };
      }),
    };
  }

  async updateNotificationPreferences(
    actor: AuthenticatedActor,
    input: UpdateNotificationPreferencesInput,
    ctx: RequestContext,
  ): Promise<{ preferencias: NotificationPreferenceDto[] }> {
    assertValidNotificationPreferences(input.preferencias);
    const now = this.now();

    await this.deps.operations.upsertUserPreferences(
      input.preferencias.map((p) => ({
        usuarioId: actor.id,
        tipoNotificacion: p.tipoNotificacion,
        canal: p.canal,
        silenciada: p.tipoNotificacion === 'INFORMATIVA' ? p.silenciada : false,
        updatedAt: now,
      })),
    );

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.NOTIFICATION_PREFERENCES_UPDATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PREFERENCIA_NOTIFICACION, id: actor.id },
      after: { preferencias: input.preferencias },
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return this.getNotificationPreferences(actor);
  }

  /* ------------------------------------ 6. Comentarios Internos y @menciones (FR-39, FR-84, RB-32) ------------------------------------ */

  async listComments(
    actor: AuthenticatedActor,
    query: ListCommentsQuery,
    canReadRestricted: boolean,
  ): Promise<CommentsListResponse> {
    const [raw, activeUsers] = await Promise.all([
      this.deps.operations.listComments({
        entidadTipo: query.entidadTipo,
        entidadId: query.entidadId,
        includeRestricted: canReadRestricted,
        limit: query.limit,
        offset: query.offset,
      }),
      this.deps.operations.listActiveCorporateUsers(),
    ]);

    return {
      items: await this.mapCommentsToDto(raw.items, actor),
      total: raw.total,
      limit: query.limit,
      offset: query.offset,
      mentionableUsers: activeUsers.map((u) => ({
        id: u.id,
        nombre: u.nombre,
        email: u.email,
        rol: u.rol,
      })),
    };
  }

  private async resolveAuthorizedMentions(input: {
    contenido: string;
    explicitIds: readonly string[];
    tipo: CommentRecord['tipo'];
    authorUsuarioId: string;
    clienteId: string;
    today: BusinessDate;
  }): Promise<MentionCandidateUser[]> {
    const emails = extractMentionEmails(input.contenido);
    const [byEmails, byIds] = await Promise.all([
      emails.length > 0 ? this.deps.operations.findActiveUsersByEmails(emails) : Promise.resolve([]),
      input.explicitIds.length > 0 ? this.deps.operations.findUsersByIds(input.explicitIds) : Promise.resolve(new Map()),
    ]);

    const merged = new Map<string, { id: string; nombre: string; email: string; rol: MentionCandidateUser['rol']; activo: boolean }>();
    for (const u of byEmails) merged.set(u.id, u);
    for (const u of byIds.values()) merged.set(u.id, u);

    const candidates: MentionCandidateUser[] = [];
    for (const u of merged.values()) {
      const isAdmin = u.rol === 'ADMINISTRADOR' || u.rol === 'SUPERADMINISTRADOR';
      const hasClientAccess = isAdmin
        ? true
        : await this.deps.operations.hasUserClientAccess(u.id, input.clienteId, input.today);
      candidates.push({
        usuarioId: u.id,
        email: u.email,
        nombre: u.nombre,
        rol: u.rol,
        activo: u.activo,
        hasClientAccess,
      });
    }

    return filterMentionRecipients(input.tipo, input.authorUsuarioId, candidates);
  }

  async createComment(
    actor: AuthenticatedActor,
    input: CreateCommentInput,
    _canReadRestricted: boolean,
    ctx: RequestContext,
  ): Promise<CommentDto> {
    const clienteId = await this.deps.operations.findCommentEntityClientId(input.entidadTipo, input.entidadId);
    if (clienteId === null) {
      throw new NotFoundError('La entidad asociada al comentario no existe.');
    }

    const now = this.now();
    const today = toBusinessDate(now);
    const recipients = await this.resolveAuthorizedMentions({
      contenido: input.contenido,
      explicitIds: input.mencionUsuarioIds ?? [],
      tipo: input.tipo,
      authorUsuarioId: actor.id,
      clienteId,
      today,
    });

    const record: CommentRecord = {
      id: this.newId(),
      entidadTipo: input.entidadTipo,
      entidadId: input.entidadId,
      clienteId,
      autorUsuarioId: actor.id,
      tipo: input.tipo,
      restringido: input.tipo === 'RESTRINGIDO',
      contenido: input.contenido,
      mencionesJson: JSON.stringify(recipients.map((r) => r.usuarioId)),
      editado: false,
      editadoEn: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    await this.deps.operations.insertComment(record);

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.COMMENT_CREATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.COMENTARIO_INTERNO, id: record.id },
      after: {
        entidadTipo: record.entidadTipo,
        entidadId: record.entidadId,
        clienteId: record.clienteId,
        tipo: record.tipo,
        restringido: record.restringido,
        mencionesCount: recipients.length,
      },
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    const enlaceRuta = commentEntityRoute(record.entidadTipo, record.entidadId);
    for (const recipient of recipients) {
      await this.deps.eventBus.publish({
        type: AUDIT_ACTIONS.COMMENT_MENTION_CREATED,
        occurredAt: now,
        actor: actorToEventActor(actor),
        entity: { tipo: AUDIT_ENTITIES.COMENTARIO_INTERNO, id: record.id },
        after: {
          comentarioId: record.id,
          destinatarioUsuarioId: recipient.usuarioId,
          autorNombre: actor.nombre,
          entidadTipo: record.entidadTipo,
          entidadId: record.entidadId,
          clienteId: record.clienteId,
          tipo: record.tipo,
          extracto: record.contenido.slice(0, 200),
          enlaceRuta,
        },
        context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
      });
    }

    const [dto] = await this.mapCommentsToDto([record], actor);
    if (dto === undefined) throw new NotFoundError('No se pudo cargar el comentario creado.');
    return dto;
  }

  async updateComment(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateCommentInput,
    _canReadRestricted: boolean,
    ctx: RequestContext,
  ): Promise<CommentDto> {
    const current = await this.deps.operations.findCommentById(id);
    if (current === null) {
      throw new NotFoundError('El comentario interno solicitado no existe.');
    }
    if (current.version !== input.version) {
      throw new ConflictError('El comentario fue modificado por otro usuario. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT', expectedVersion: input.version, currentVersion: current.version },
      });
    }

    const now = this.now();
    const today = toBusinessDate(now);
    const recipients = await this.resolveAuthorizedMentions({
      contenido: input.contenido,
      explicitIds: input.mencionUsuarioIds ?? [],
      tipo: current.tipo,
      authorUsuarioId: actor.id,
      clienteId: current.clienteId,
      today,
    });

    const updated = await this.deps.operations.updateComment({
      id,
      expectedVersion: input.version,
      contenido: input.contenido,
      mencionesJson: JSON.stringify(recipients.map((r) => r.usuarioId)),
      editadoEn: now,
      updatedAt: now,
    });
    if (updated === null) {
      throw new ConflictError('El comentario fue modificado concurrentemente. Recargue e inténtelo de nuevo.', {
        details: { rule: 'OPTIMISTIC_LOCK_CONFLICT' },
      });
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.COMMENT_UPDATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.COMENTARIO_INTERNO, id },
      before: { version: current.version },
      after: { version: updated.version, editado: true },
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    const previousMentions = new Set(parseStringArray(current.mencionesJson));
    const enlaceRuta = commentEntityRoute(updated.entidadTipo, updated.entidadId);
    for (const recipient of recipients) {
      if (previousMentions.has(recipient.usuarioId)) continue;
      await this.deps.eventBus.publish({
        type: AUDIT_ACTIONS.COMMENT_MENTION_CREATED,
        occurredAt: now,
        actor: actorToEventActor(actor),
        entity: { tipo: AUDIT_ENTITIES.COMENTARIO_INTERNO, id },
        after: {
          comentarioId: id,
          destinatarioUsuarioId: recipient.usuarioId,
          autorNombre: actor.nombre,
          entidadTipo: updated.entidadTipo,
          entidadId: updated.entidadId,
          clienteId: updated.clienteId,
          tipo: updated.tipo,
          extracto: updated.contenido.slice(0, 200),
          enlaceRuta,
        },
        context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
      });
    }

    const [dto] = await this.mapCommentsToDto([updated], actor);
    if (dto === undefined) throw new NotFoundError('El comentario solicitado no existe.');
    return dto;
  }
}
