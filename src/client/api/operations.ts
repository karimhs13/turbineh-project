import { z } from 'zod';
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
  DailyWorkbenchResponse,
  EvaluateAlertsInput,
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
import type { CommunicationControlPublic } from '../../shared/schemas/communications';
import { apiRequest } from './client';

/**
 * Cliente HTTP tipado del Módulo 6 (Operativa Diaria — SLICE-10).
 * Todas las rutas pasan por `/api/v1/{workbench,approvals,commands,alerts,notifications,comments}`.
 */

const passThrough = <T>() => z.custom<T>(() => true);

/* ------------------------------------ Mesa de Trabajo Diaria ------------------------------------ */

export async function getDailyWorkbench(fecha?: string): Promise<DailyWorkbenchResponse> {
  const res = await apiRequest('/workbench/daily', {
    schema: passThrough<DailyWorkbenchResponse>(),
    query: { ...(fecha ? { fecha } : {}) },
  });
  return res.data;
}

/* ------------------------------------ Aprobaciones y Suplentes ------------------------------------ */

export async function listApprovals(params: {
  estado?: string;
  tipoOperacion?: string;
  aprobadorId?: string;
  soloAccionables?: boolean;
  limit?: number;
  offset?: number;
} = {}): Promise<ApprovalsListResponse> {
  const res = await apiRequest('/approvals', {
    schema: passThrough<ApprovalsListResponse>(),
    query: {
      ...(params.estado ? { estado: params.estado } : {}),
      ...(params.tipoOperacion ? { tipoOperacion: params.tipoOperacion } : {}),
      ...(params.aprobadorId ? { aprobadorId: params.aprobadorId } : {}),
      ...(params.soloAccionables !== undefined ? { soloAccionables: String(params.soloAccionables) } : {}),
      ...(params.limit !== undefined ? { limit: params.limit } : {}),
      ...(params.offset !== undefined ? { offset: params.offset } : {}),
    },
  });
  return res.data;
}

export async function getApproval(id: string): Promise<ApprovalDto> {
  const res = await apiRequest(`/approvals/${id}`, {
    schema: passThrough<{ approval: ApprovalDto }>(),
  });
  return res.data.approval;
}

export async function createApproval(input: CreateApprovalInput): Promise<ApprovalDto> {
  const res = await apiRequest('/approvals', {
    method: 'POST',
    body: input,
    schema: passThrough<{ approval: ApprovalDto }>(),
  });
  return res.data.approval;
}

export interface ApprovalActionResponse extends CommandResultDto<{ solicitudId: string; estado: string }> {
  approval: ApprovalDto;
}

export interface ApprovalReassignClientResponse
  extends CommandResultDto<{ solicitudId: string; nuevoAprobadorUsuarioId: string; version: number }> {
  approval: ApprovalDto;
}

export async function approveApproval(
  id: string,
  input: ApproveApprovalInput,
  idempotencyKey?: string,
): Promise<ApprovalActionResponse> {
  const res = await apiRequest(`/approvals/${id}/approve`, {
    method: 'POST',
    body: input,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
    schema: passThrough<ApprovalActionResponse>(),
  });
  return res.data;
}

export async function rejectApproval(
  id: string,
  input: RejectApprovalInput,
  idempotencyKey?: string,
): Promise<ApprovalActionResponse> {
  const res = await apiRequest(`/approvals/${id}/reject`, {
    method: 'POST',
    body: input,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
    schema: passThrough<ApprovalActionResponse>(),
  });
  return res.data;
}

export async function reassignApproval(
  id: string,
  input: ReassignApprovalInput,
): Promise<ApprovalReassignClientResponse> {
  const res = await apiRequest(`/approvals/${id}/reassign`, {
    method: 'POST',
    body: input,
    schema: passThrough<ApprovalReassignClientResponse>(),
  });
  return res.data;
}

export async function listApprovalDeputies(): Promise<ApprovalDeputyDto[]> {
  const res = await apiRequest('/approvals/deputies', {
    schema: passThrough<{ items: ApprovalDeputyDto[] }>(),
  });
  return res.data.items;
}

export async function createApprovalDeputy(input: CreateDeputyInput): Promise<ApprovalDeputyDto> {
  const res = await apiRequest('/approvals/deputies', {
    method: 'POST',
    body: input,
    schema: passThrough<{ deputy: ApprovalDeputyDto }>(),
  });
  return res.data.deputy;
}

export async function revokeApprovalDeputy(id: string): Promise<ApprovalDeputyDto> {
  const res = await apiRequest(`/approvals/deputies/${id}/revoke`, {
    method: 'POST',
    body: {},
    schema: passThrough<{ deputy: ApprovalDeputyDto }>(),
  });
  return res.data.deputy;
}

/* ------------------------------------ Comandos y Undo ------------------------------------ */

export async function pauseRemindersCommand(
  input: PauseRemindersCommandInput,
): Promise<CommandResultDto<CommunicationControlPublic>> {
  const res = await apiRequest('/commands/pause-reminders', {
    method: 'POST',
    body: input,
    schema: passThrough<CommandResultDto<CommunicationControlPublic>>(),
  });
  return res.data;
}

export async function undoCommand(
  commandId: string,
  input: UndoCommandInput,
  idempotencyKey?: string,
): Promise<{ commandId: string; commandType: string; estado: 'DESHECHO'; restored: Record<string, unknown> }> {
  const res = await apiRequest(`/commands/${commandId}/undo`, {
    method: 'POST',
    body: input,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
    schema: passThrough<{ commandId: string; commandType: string; estado: 'DESHECHO'; restored: Record<string, unknown> }>(),
  });
  return res.data;
}

export async function listRecentCommands(): Promise<CommandExecutionDto[]> {
  const res = await apiRequest('/commands/recent', {
    schema: passThrough<{ items: CommandExecutionDto[] }>(),
  });
  return res.data.items;
}

/* ------------------------------------ Reglas de Alerta Corporativa ------------------------------------ */

export async function listAlertRules(): Promise<AlertRuleDto[]> {
  const res = await apiRequest('/alerts/rules', {
    schema: passThrough<{ items: AlertRuleDto[] }>(),
  });
  return res.data.items;
}

export async function createAlertRule(input: CreateAlertRuleInput): Promise<AlertRuleDto> {
  const res = await apiRequest('/alerts/rules', {
    method: 'POST',
    body: input,
    schema: passThrough<{ rule: AlertRuleDto }>(),
  });
  return res.data.rule;
}

export async function updateAlertRule(id: string, input: UpdateAlertRuleInput): Promise<AlertRuleDto> {
  const res = await apiRequest(`/alerts/rules/${id}`, {
    method: 'PATCH',
    body: input,
    schema: passThrough<{ rule: AlertRuleDto }>(),
  });
  return res.data.rule;
}

export async function previewAlertRule(input: PreviewAlertRuleInput): Promise<AlertPreviewResponse> {
  const res = await apiRequest('/alerts/rules/preview', {
    method: 'POST',
    body: input,
    schema: passThrough<AlertPreviewResponse>(),
  });
  return res.data;
}

export async function evaluateAlertRules(input: EvaluateAlertsInput = {}): Promise<AlertEvaluationResponse> {
  const res = await apiRequest('/alerts/evaluate', {
    method: 'POST',
    body: input,
    schema: passThrough<AlertEvaluationResponse>(),
  });
  return res.data;
}

/* ------------------------------------ Notificaciones Internas y Preferencias ------------------------------------ */

export async function listNotifications(params: {
  tipo?: string;
  prioridad?: string;
  estado?: string;
  canal?: string;
  bandeja?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<NotificationsListResponse> {
  const res = await apiRequest('/notifications', {
    schema: passThrough<NotificationsListResponse>(),
    query: {
      ...(params.tipo ? { tipo: params.tipo } : {}),
      ...(params.prioridad ? { prioridad: params.prioridad } : {}),
      ...(params.estado ? { estado: params.estado } : {}),
      ...(params.canal ? { canal: params.canal } : {}),
      ...(params.bandeja ? { bandeja: params.bandeja } : {}),
      ...(params.limit !== undefined ? { limit: params.limit } : {}),
      ...(params.offset !== undefined ? { offset: params.offset } : {}),
    },
  });
  return res.data;
}

export async function getNotificationsSummary(): Promise<NotificationsSummaryResponse> {
  const res = await apiRequest('/notifications/summary', {
    schema: passThrough<NotificationsSummaryResponse>(),
  });
  return res.data;
}

export async function updateNotificationState(
  id: string,
  input: UpdateNotificationStateInput,
): Promise<NotificationDto> {
  const res = await apiRequest(`/notifications/${id}/state`, {
    method: 'PATCH',
    body: input,
    schema: passThrough<{ notification: NotificationDto }>(),
  });
  return res.data.notification;
}

export async function getNotificationPreferences(): Promise<NotificationPreferenceDto[]> {
  const res = await apiRequest('/notifications/preferences', {
    schema: passThrough<{ preferencias: NotificationPreferenceDto[] }>(),
  });
  return res.data.preferencias;
}

export async function updateNotificationPreferences(
  input: UpdateNotificationPreferencesInput,
): Promise<NotificationPreferenceDto[]> {
  const res = await apiRequest('/notifications/preferences', {
    method: 'PUT',
    body: input,
    schema: passThrough<{ preferencias: NotificationPreferenceDto[] }>(),
  });
  return res.data.preferencias;
}

/* ------------------------------------ Comentarios Internos ------------------------------------ */

export async function listComments(params: {
  entidadTipo: 'CLIENTE' | 'FACTURA' | 'INCIDENCIA';
  entidadId: string;
  limit?: number;
  offset?: number;
}): Promise<CommentsListResponse> {
  const res = await apiRequest('/comments', {
    schema: passThrough<CommentsListResponse>(),
    query: {
      entidadTipo: params.entidadTipo,
      entidadId: params.entidadId,
      ...(params.limit !== undefined ? { limit: params.limit } : {}),
      ...(params.offset !== undefined ? { offset: params.offset } : {}),
    },
  });
  return res.data;
}

export async function createComment(input: CreateCommentInput): Promise<CommentDto> {
  const res = await apiRequest('/comments', {
    method: 'POST',
    body: input,
    schema: passThrough<{ comment: CommentDto }>(),
  });
  return res.data.comment;
}

export async function updateComment(id: string, input: UpdateCommentInput): Promise<CommentDto> {
  const res = await apiRequest(`/comments/${id}`, {
    method: 'PATCH',
    body: input,
    schema: passThrough<{ comment: CommentDto }>(),
  });
  return res.data.comment;
}
