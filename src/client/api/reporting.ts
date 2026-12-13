import { z } from 'zod';
import {
  CleanupTempReportsResponseSchema,
  DashboardDrilldownResponseSchema,
  DashboardResponseSchema,
  GlobalSearchResponseSchema,
  ObjectiveHistoryResponseSchema,
  ObjectiveProgressDtoSchema,
  ObjectivesListResponseSchema,
  SavedReportViewDtoSchema,
  SavedReportViewsListResponseSchema,
  TempReportDtoSchema,
  TempReportsListResponseSchema,
  type CleanupTempReportsRequest,
  type CleanupTempReportsResponse,
  type CreateObjectiveRequest,
  type CreateSavedReportViewRequest,
  type DashboardDrilldownResponse,
  type DashboardResponse,
  type ExportReportRequest,
  type GlobalSearchResponse,
  type ObjectiveHistoryResponse,
  type ObjectiveProgressDto,
  type ObjectivesListResponse,
  type SavedReportViewDto,
  type SavedReportViewsListResponse,
  type TempReportDto,
  type TempReportsListResponse,
  type ToggleObjectiveRequest,
  type UpdateObjectiveRequest,
  type UpdateSavedReportViewRequest,
} from '../../shared/schemas/reporting';
import { ApiErrorResponseSchema } from '../../shared/schemas/common';
import type {
  DashboardDrilldownMetric,
  DashboardGranularity,
  EstadoInformeTemporal,
  FormatoInforme,
  PeriodicidadObjetivo,
  SearchCategory,
  TipoInforme,
  TipoObjetivo,
} from '../../shared/reporting';
import { ApiClientError, apiRequest } from './client';

const ObjectiveEnvelopeSchema = z.object({ objective: ObjectiveProgressDtoSchema });
const SavedViewEnvelopeSchema = z.object({ view: SavedReportViewDtoSchema });
const DeleteViewResponseSchema = z.object({ deleted: z.literal(true), id: z.string() });
const ExportReportEnvelopeSchema = z.object({ report: TempReportDtoSchema });

export async function fetchDashboard(params: {
  granularity: DashboardGranularity;
  fechaReferencia?: string | undefined;
  desde?: string | undefined;
  hasta?: string | undefined;
  clienteId?: string | undefined;
  divisa?: string | undefined;
}): Promise<DashboardResponse> {
  const res = await apiRequest('/dashboard', {
    schema: DashboardResponseSchema,
    query: params,
  });
  return res.data;
}

export async function fetchDashboardDrilldown(params: {
  granularity: DashboardGranularity;
  metric: DashboardDrilldownMetric;
  fechaReferencia?: string | undefined;
  desde?: string | undefined;
  hasta?: string | undefined;
  clienteId?: string | undefined;
  divisa?: string | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}): Promise<DashboardDrilldownResponse> {
  const res = await apiRequest('/dashboard/drilldown', {
    schema: DashboardDrilldownResponseSchema,
    query: params,
  });
  return res.data;
}

export async function fetchObjectives(params?: {
  tipo?: TipoObjetivo | undefined;
  periodicidad?: PeriodicidadObjetivo | undefined;
  activo?: boolean | undefined;
  fechaReferencia?: string | undefined;
}): Promise<ObjectivesListResponse> {
  const res = await apiRequest('/objectives', {
    schema: ObjectivesListResponseSchema,
    query: params
      ? {
          tipo: params.tipo,
          periodicidad: params.periodicidad,
          activo: params.activo === undefined ? undefined : String(params.activo),
          fechaReferencia: params.fechaReferencia,
        }
      : undefined,
  });
  return res.data;
}

export async function createObjective(
  input: CreateObjectiveRequest,
  idempotencyKey?: string,
): Promise<ObjectiveProgressDto> {
  const res = await apiRequest('/objectives', {
    method: 'POST',
    schema: ObjectiveEnvelopeSchema,
    body: input,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  });
  return res.data.objective;
}

export async function updateObjective(id: string, input: UpdateObjectiveRequest): Promise<ObjectiveProgressDto> {
  const res = await apiRequest(`/objectives/${id}`, {
    method: 'PATCH',
    schema: ObjectiveEnvelopeSchema,
    body: input,
  });
  return res.data.objective;
}

export async function deactivateObjective(id: string, input: ToggleObjectiveRequest): Promise<ObjectiveProgressDto> {
  const res = await apiRequest(`/objectives/${id}/deactivate`, {
    method: 'POST',
    schema: ObjectiveEnvelopeSchema,
    body: input,
  });
  return res.data.objective;
}

export async function reactivateObjective(id: string, input: ToggleObjectiveRequest): Promise<ObjectiveProgressDto> {
  const res = await apiRequest(`/objectives/${id}/reactivate`, {
    method: 'POST',
    schema: ObjectiveEnvelopeSchema,
    body: input,
  });
  return res.data.objective;
}

export async function fetchObjectiveHistory(id: string): Promise<ObjectiveHistoryResponse> {
  const res = await apiRequest(`/objectives/${id}/history`, {
    schema: ObjectiveHistoryResponseSchema,
  });
  return res.data;
}

export async function fetchSavedReportViews(): Promise<SavedReportViewsListResponse> {
  const res = await apiRequest('/reports/views', {
    schema: SavedReportViewsListResponseSchema,
  });
  return res.data;
}

export async function createSavedReportView(input: CreateSavedReportViewRequest): Promise<SavedReportViewDto> {
  const res = await apiRequest('/reports/views', {
    method: 'POST',
    schema: SavedViewEnvelopeSchema,
    body: input,
  });
  return res.data.view;
}

export async function updateSavedReportView(
  id: string,
  input: UpdateSavedReportViewRequest,
): Promise<SavedReportViewDto> {
  const res = await apiRequest(`/reports/views/${id}`, {
    method: 'PATCH',
    schema: SavedViewEnvelopeSchema,
    body: input,
  });
  return res.data.view;
}

export async function deleteSavedReportView(id: string): Promise<{ deleted: true; id: string }> {
  const res = await apiRequest(`/reports/views/${id}`, {
    method: 'DELETE',
    schema: DeleteViewResponseSchema,
  });
  return res.data;
}

export async function exportReport(
  input: ExportReportRequest,
  idempotencyKey?: string,
): Promise<TempReportDto> {
  const res = await apiRequest('/reports/export', {
    method: 'POST',
    schema: ExportReportEnvelopeSchema,
    body: input,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  });
  return res.data.report;
}

export async function fetchTempReports(params?: {
  tipoInforme?: TipoInforme | undefined;
  formato?: FormatoInforme | undefined;
  estado?: EstadoInformeTemporal | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}): Promise<TempReportsListResponse> {
  const res = await apiRequest('/reports/exports', {
    schema: TempReportsListResponseSchema,
    query: params,
  });
  return res.data;
}

/** Descarga privada autenticada de un informe temporal (sin URLs públicas de R2, FR-77). */
export async function downloadTempReportFile(id: string, fallbackFilename: string): Promise<void> {
  const response = await fetch(`/api/v1/reports/exports/${encodeURIComponent(id)}/download`, {
    method: 'GET',
    credentials: 'same-origin',
  });
  if (!response.ok) {
    let message = `No se pudo descargar el informe (HTTP ${response.status}).`;
    let code: ApiClientError['code'] = 'INTERNAL_ERROR';
    let requestId: string | null = response.headers.get('X-Request-Id');
    try {
      const parsed = ApiErrorResponseSchema.safeParse(await response.json());
      if (parsed.success) {
        message = parsed.data.error.message;
        code = parsed.data.error.code;
        requestId = parsed.data.error.requestId;
      }
    } catch {
      // Respuesta no JSON
    }
    throw new ApiClientError({ status: response.status, code, message, requestId });
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fallbackFilename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function cleanupTempReports(input: CleanupTempReportsRequest = {}): Promise<CleanupTempReportsResponse> {
  const res = await apiRequest('/reports/cleanup', {
    method: 'POST',
    schema: CleanupTempReportsResponseSchema,
    body: input,
  });
  return res.data;
}

export async function fetchGlobalSearch(params: {
  q: string;
  categories?: readonly SearchCategory[] | undefined;
  limitPerCategory?: number | undefined;
  signal?: AbortSignal | undefined;
}): Promise<GlobalSearchResponse> {
  const res = await apiRequest('/search', {
    schema: GlobalSearchResponseSchema,
    query: {
      q: params.q,
      categories: params.categories && params.categories.length > 0 ? params.categories.join(',') : undefined,
      limitPerCategory: params.limitPerCategory,
    },
    ...(params.signal ? { signal: params.signal } : {}),
  });
  return res.data;
}
