import { z } from 'zod';
import {
  AccountingPeriodDetailResponseSchema,
  AccountingPeriodDtoSchema,
  AccountingPeriodsListResponseSchema,
  ApiClientDtoSchema,
  ApiClientsListResponseSchema,
  BackupsListResponseSchema,
  ClientsCsvCommitResponseSchema,
  ClientsCsvPreviewResponseSchema,
  CreateApiClientResponseSchema,
  EmitterConfigResponseSchema,
  GdprImpactAnalysisDtoSchema,
  GdprRequestResponseSchema,
  GdprRequestsListResponseSchema,
  GestoriaPackageResponseSchema,
  GestoriaPackagesListResponseSchema,
  ImportBatchesListResponseSchema,
  ImportMigratedInvoiceResponseSchema,
  RevokeApiClientResponseSchema,
  RunBackupResponseSchema,
  VerifyBackupRestoreResponseSchema,
  type AccountingPeriodDetailResponse,
  type AccountingPeriodDto,
  type AccountingPeriodsListResponse,
  type ApiClientDto,
  type ApiClientsListResponse,
  type BackupsListResponse,
  type ClientsCsvCommitRequest,
  type ClientsCsvCommitResponse,
  type ClientsCsvPreviewRequest,
  type ClientsCsvPreviewResponse,
  type CloseAccountingPeriodRequest,
  type CreateAccountingPeriodRequest,
  type CreateApiClientRequest,
  type CreateApiClientResponse,
  type CreateGdprRequest,
  type EmitterConfigResponse,
  type ExecuteGdprRequest,
  type GdprImpactAnalysisDto,
  type GdprRequestDto,
  type GdprRequestsListResponse,
  type GenerateGestoriaPackageRequest,
  type GestoriaPackageDto,
  type GestoriaPackagesListResponse,
  type ImportBatchesListResponse,
  type ImportMigratedInvoiceRequest,
  type ImportMigratedInvoiceResponse,
  type RejectGdprRequest,
  type ReopenAccountingPeriodRequest,
  type RevokeApiClientRequest,
  type RunBackupRequest,
  type RunBackupResponse,
  type UpdateEmitterConfigRequest,
  type VerifyBackupRestoreResponse,
} from '../../shared/schemas/governance';
import { ApiClientError, apiRequest } from './client';

function makeIdempotencyKey(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

/* -------------------------------- 1. Emisor -------------------------------- */

export async function getEmitterConfig(): Promise<EmitterConfigResponse> {
  return (await apiRequest('/governance/emitter-config', { schema: EmitterConfigResponseSchema })).data;
}

export async function updateEmitterConfig(input: UpdateEmitterConfigRequest): Promise<EmitterConfigResponse> {
  return (
    await apiRequest('/governance/emitter-config', {
      method: 'PATCH',
      body: input,
      schema: EmitterConfigResponseSchema,
    })
  ).data;
}

/* -------------------------------- 2. Periodos Contables -------------------------------- */

export async function listAccountingPeriods(query?: {
  tipoPeriodo?: string;
  estado?: string;
}): Promise<AccountingPeriodsListResponse> {
  return (
    await apiRequest('/governance/periods', {
      query,
      schema: AccountingPeriodsListResponseSchema,
    })
  ).data;
}

export async function getAccountingPeriodDetail(id: string): Promise<AccountingPeriodDetailResponse> {
  return (
    await apiRequest(`/governance/periods/${encodeURIComponent(id)}`, {
      schema: AccountingPeriodDetailResponseSchema,
    })
  ).data;
}

export async function createAccountingPeriod(input: CreateAccountingPeriodRequest): Promise<AccountingPeriodDto> {
  const res = await apiRequest('/governance/periods', {
    method: 'POST',
    body: input,
    schema: z.object({ period: AccountingPeriodDtoSchema }),
  });
  return res.data.period;
}

export async function closeAccountingPeriod(
  id: string,
  input: CloseAccountingPeriodRequest,
): Promise<AccountingPeriodDto> {
  const res = await apiRequest(`/governance/periods/${encodeURIComponent(id)}/close`, {
    method: 'POST',
    body: input,
    headers: { 'Idempotency-Key': makeIdempotencyKey('period-close') },
    schema: z.object({ period: AccountingPeriodDtoSchema }),
  });
  return res.data.period;
}

export async function reopenAccountingPeriod(
  id: string,
  input: ReopenAccountingPeriodRequest,
): Promise<AccountingPeriodDto> {
  const res = await apiRequest(`/governance/periods/${encodeURIComponent(id)}/reopen`, {
    method: 'POST',
    body: input,
    schema: z.object({ period: AccountingPeriodDtoSchema }),
  });
  return res.data.period;
}

/* -------------------------------- 3. Gestoría -------------------------------- */

export async function listGestoriaPackages(periodoContableId?: string): Promise<GestoriaPackagesListResponse> {
  return (
    await apiRequest('/governance/gestoria/packages', {
      query: periodoContableId ? { periodoContableId } : undefined,
      schema: GestoriaPackagesListResponseSchema,
    })
  ).data;
}

export async function generateGestoriaPackage(input: GenerateGestoriaPackageRequest): Promise<GestoriaPackageDto> {
  const res = await apiRequest('/governance/gestoria/packages', {
    method: 'POST',
    body: input,
    headers: { 'Idempotency-Key': makeIdempotencyKey('gestoria-pkg') },
    schema: GestoriaPackageResponseSchema,
  });
  return res.data.package;
}

export async function downloadPrivateFile(path: string, fallbackFilename: string): Promise<void> {
  const response = await fetch(`/api/v1${path}`, {
    method: 'GET',
    credentials: 'same-origin',
  });
  if (!response.ok) {
    let message = `Error al descargar archivo (HTTP ${response.status}).`;
    try {
      const json = (await response.json()) as { error?: { message?: string } };
      if (json.error?.message) message = json.error.message;
    } catch {
      // ignore
    }
    throw new ApiClientError({
      status: response.status,
      code: 'INTERNAL_ERROR',
      message,
      requestId: response.headers.get('X-Request-Id'),
    });
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadGestoriaPackageFile(id: string, filename: string): Promise<void> {
  return downloadPrivateFile(`/governance/gestoria/packages/${encodeURIComponent(id)}/download`, filename);
}

/* -------------------------------- 4. Importaciones -------------------------------- */

export async function listImportBatches(query?: {
  tipo?: string;
  page?: number;
  pageSize?: number;
}): Promise<ImportBatchesListResponse> {
  return (
    await apiRequest('/governance/imports/batches', {
      query,
      schema: ImportBatchesListResponseSchema,
    })
  ).data;
}

export async function previewClientsCsv(input: ClientsCsvPreviewRequest): Promise<ClientsCsvPreviewResponse> {
  return (
    await apiRequest('/governance/imports/clients/preview', {
      method: 'POST',
      body: input,
      schema: ClientsCsvPreviewResponseSchema,
    })
  ).data;
}

export async function commitClientsCsv(input: ClientsCsvCommitRequest): Promise<ClientsCsvCommitResponse> {
  return (
    await apiRequest('/governance/imports/clients/commit', {
      method: 'POST',
      body: input,
      headers: { 'Idempotency-Key': makeIdempotencyKey('csv-commit') },
      schema: ClientsCsvCommitResponseSchema,
    })
  ).data;
}

export async function importMigratedInvoice(
  input: ImportMigratedInvoiceRequest,
): Promise<ImportMigratedInvoiceResponse> {
  return (
    await apiRequest('/governance/imports/migrated-invoices', {
      method: 'POST',
      body: input,
      headers: { 'Idempotency-Key': makeIdempotencyKey('migrated-inv') },
      schema: ImportMigratedInvoiceResponseSchema,
    })
  ).data;
}

/* -------------------------------- 5. RGPD -------------------------------- */

export async function listGdprRequests(query?: {
  estado?: string;
  clienteId?: string;
}): Promise<GdprRequestsListResponse> {
  return (
    await apiRequest('/governance/gdpr/requests', {
      query,
      schema: GdprRequestsListResponseSchema,
    })
  ).data;
}

export async function createGdprRequest(input: CreateGdprRequest): Promise<GdprRequestDto> {
  const res = await apiRequest('/governance/gdpr/requests', {
    method: 'POST',
    body: input,
    schema: GdprRequestResponseSchema,
  });
  return res.data.request;
}

export async function getGdprImpact(id: string): Promise<GdprImpactAnalysisDto> {
  return (
    await apiRequest(`/governance/gdpr/requests/${encodeURIComponent(id)}/impact`, {
      schema: GdprImpactAnalysisDtoSchema,
    })
  ).data;
}

export async function executeGdprRequest(id: string, input: ExecuteGdprRequest): Promise<GdprRequestDto> {
  const res = await apiRequest(`/governance/gdpr/requests/${encodeURIComponent(id)}/execute`, {
    method: 'POST',
    body: input,
    headers: { 'Idempotency-Key': makeIdempotencyKey('gdpr-exec') },
    schema: GdprRequestResponseSchema,
  });
  return res.data.request;
}

export async function rejectGdprRequest(id: string, input: RejectGdprRequest): Promise<GdprRequestDto> {
  const res = await apiRequest(`/governance/gdpr/requests/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    body: input,
    schema: GdprRequestResponseSchema,
  });
  return res.data.request;
}

/* -------------------------------- 6. Copias de Seguridad -------------------------------- */

export async function listBackups(): Promise<BackupsListResponse> {
  return (await apiRequest('/governance/backups', { schema: BackupsListResponseSchema })).data;
}

export async function runManualBackup(input: RunBackupRequest = {}): Promise<RunBackupResponse> {
  return (
    await apiRequest('/governance/backups/run', {
      method: 'POST',
      body: input,
      headers: { 'Idempotency-Key': makeIdempotencyKey('backup-run') },
      schema: RunBackupResponseSchema,
    })
  ).data;
}

export function downloadBackupFile(id: string, fechaNegocio: string): Promise<void> {
  return downloadPrivateFile(
    `/governance/backups/${encodeURIComponent(id)}/download`,
    `invoiceh-backup-${fechaNegocio}-${id.slice(0, 8)}.json.gz`,
  );
}

export async function verifyBackupRestore(id: string): Promise<VerifyBackupRestoreResponse> {
  return (
    await apiRequest(`/governance/backups/${encodeURIComponent(id)}/verify-restore`, {
      method: 'POST',
      schema: VerifyBackupRestoreResponseSchema,
    })
  ).data;
}

/* -------------------------------- 7. Clientes API Externa -------------------------------- */

export async function listApiClients(): Promise<ApiClientsListResponse> {
  return (await apiRequest('/governance/api-clients', { schema: ApiClientsListResponseSchema })).data;
}

export async function createApiClient(input: CreateApiClientRequest): Promise<CreateApiClientResponse> {
  return (
    await apiRequest('/governance/api-clients', {
      method: 'POST',
      body: input,
      schema: CreateApiClientResponseSchema,
    })
  ).data;
}

export async function revokeApiClient(id: string, input: RevokeApiClientRequest): Promise<ApiClientDto> {
  const res = await apiRequest(`/governance/api-clients/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
    body: input,
    schema: RevokeApiClientResponseSchema,
  });
  return res.data.apiClient;
}

export { ApiClientDtoSchema };
