import { AuditListResponseSchema, type AuditListResponse } from '../../shared/schemas/audit';
import { apiRequest } from './client';

export interface AuditListParams {
  page: number;
  pageSize: number;
  accion?: string;
  entidadAfectada?: string;
  desde?: string;
  hasta?: string;
}

export async function listAudit(params: AuditListParams, signal?: AbortSignal): Promise<AuditListResponse> {
  const { data } = await apiRequest('/audit', {
    schema: AuditListResponseSchema,
    query: { ...params },
    ...(signal === undefined ? {} : { signal }),
  });
  return data;
}
