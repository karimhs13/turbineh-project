import type { AuditEntry, AuditListQuery, AuditListResponse } from '../../shared/schemas/audit';
import { buildPaginationMeta } from '../../shared/schemas/common';
import type { AuditRecord, IAuditRepository } from './ports';
import type { AuthenticatedActor } from './types';

/** Sujeto real del patrón Proxy para la consulta read-only de auditoría (FR-75). */
export interface IAuditQueryService {
  listAudit(actor: AuthenticatedActor, query: AuditListQuery): Promise<AuditListResponse>;
}

function parseJson(value: string | null): unknown {
  if (value === null) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function toAuditEntry(record: AuditRecord): AuditEntry {
  return {
    ...record,
    valorAnterior: parseJson(record.valorAnterior),
    valorNuevo: parseJson(record.valorNuevo),
  };
}

export class AuditQueryService implements IAuditQueryService {
  constructor(private readonly auditRepository: IAuditRepository) {}

  async listAudit(_actor: AuthenticatedActor, query: AuditListQuery): Promise<AuditListResponse> {
    const { items, total } = await this.auditRepository.findPaginated({
      page: query.page,
      pageSize: query.pageSize,
      accion: query.accion,
      entidadAfectada: query.entidadAfectada,
      actorUsuarioId: query.actorUsuarioId,
      desde: query.desde,
      hasta: query.hasta,
    });
    return { items: items.map(toAuditEntry), pagination: buildPaginationMeta(query.page, query.pageSize, total) };
  }
}
