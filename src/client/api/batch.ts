import type {
  EstadoItemBatch,
  EstadoTareaBatch,
  OrigenTareaBatch,
  TipoProcesoBatch,
} from '../../shared/batch';
import {
  BatchPreviewResponseSchema,
  BatchRunResponseSchema,
  BatchTaskDetailResponseSchema,
  BatchTasksListResponseSchema,
  SystemHealthPanelResponseSchema,
  type BatchPreviewResponse,
  type BatchRunResponse,
  type BatchTaskDetailResponse,
  type BatchTasksListResponse,
  type PreviewBatchTaskRequest,
  type ResumeBatchTaskRequest,
  type RunBatchTaskRequest,
  type SystemHealthPanelResponse,
} from '../../shared/schemas/batch';
import { apiRequest, type ApiResult } from './client';

export interface ListBatchTasksParams {
  tipoProceso?: TipoProcesoBatch | '';
  estado?: EstadoTareaBatch | '';
  origen?: OrigenTareaBatch | '';
  fechaDesde?: string;
  fechaHasta?: string;
  limit?: number;
  offset?: number;
}

export function listBatchTasks(
  params: ListBatchTasksParams = {},
  signal?: AbortSignal,
): Promise<ApiResult<BatchTasksListResponse>> {
  return apiRequest('/batch/tasks', {
    schema: BatchTasksListResponseSchema,
    query: {
      tipoProceso: params.tipoProceso || undefined,
      estado: params.estado || undefined,
      origen: params.origen || undefined,
      fechaDesde: params.fechaDesde || undefined,
      fechaHasta: params.fechaHasta || undefined,
      limit: params.limit,
      offset: params.offset,
    },
    ...(signal === undefined ? {} : { signal }),
  });
}

export function getBatchTask(
  id: string,
  params: { estadoItem?: EstadoItemBatch | ''; limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<ApiResult<BatchTaskDetailResponse>> {
  return apiRequest(`/batch/tasks/${encodeURIComponent(id)}`, {
    schema: BatchTaskDetailResponseSchema,
    query: {
      estadoItem: params.estadoItem || undefined,
      limit: params.limit,
      offset: params.offset,
    },
    ...(signal === undefined ? {} : { signal }),
  });
}

export function previewBatchTask(
  input: PreviewBatchTaskRequest,
): Promise<ApiResult<BatchPreviewResponse>> {
  return apiRequest('/batch/preview', {
    method: 'POST',
    body: input,
    schema: BatchPreviewResponseSchema,
  });
}

export function runBatchTask(
  input: RunBatchTaskRequest,
  idempotencyKey?: string,
): Promise<ApiResult<BatchRunResponse>> {
  return apiRequest('/batch/run', {
    method: 'POST',
    body: input,
    schema: BatchRunResponseSchema,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  });
}

export function resumeBatchTask(
  id: string,
  input: ResumeBatchTaskRequest,
  idempotencyKey?: string,
): Promise<ApiResult<BatchRunResponse>> {
  return apiRequest(`/batch/tasks/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
    body: input,
    schema: BatchRunResponseSchema,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  });
}

export function fetchSystemHealthPanel(signal?: AbortSignal): Promise<ApiResult<SystemHealthPanelResponse>> {
  return apiRequest('/system/health-panel', {
    schema: SystemHealthPanelResponseSchema,
    ...(signal === undefined ? {} : { signal }),
  });
}
