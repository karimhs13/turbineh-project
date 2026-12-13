import { assertTempReportR2Key } from '../../domain/reporting/temp-report-policy';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { nowUtcIso, type UtcIsoString } from '../../shared/datetime';
import type { CleanupTempReportsResponse } from '../../shared/schemas/reporting';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, type AuthenticatedActor, type RequestContext } from '../security/types';
import type { IReportingRepository, ITempReportCleanupService, ITempReportStoragePort } from './ports';

export interface TempReportCleanupServiceDeps {
  readonly reportingRepo: IReportingRepository;
  readonly storage: ITempReportStoragePort;
  readonly eventBus: IDomainEventBus;
  readonly clock?: Clock;
}

/**
 * Servicio de limpieza automática y manual de archivos temporales de informes en R2 (`NFR-26`).
 *
 * Garantías:
 * - Solo evalúa registros en `informes_temporales` con `estado = 'DISPONIBLE' AND expires_at <= fechaCorteUtc`.
 * - Valida `assertTempReportR2Key(r2Key)` antes de borrar en R2: jamás toca `invoices/`, `attachments/`,
 *   `gestoria/` ni `backups/`.
 * - Nunca borra físicamente filas de `informes_temporales` (marca `estado = 'ELIMINADO'` y `deleted_at`).
 * - Aísla errores individuales sin abortar el lote y registra `REPORT_CLEANUP_EXECUTED` en auditoría.
 */
export class TempReportCleanupService implements ITempReportCleanupService {
  private readonly clock: Clock;

  constructor(private readonly deps: TempReportCleanupServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
  }

  async cleanupExpired(
    actor: AuthenticatedActor | null,
    fechaCorteUtc: UtcIsoString,
    ctx: RequestContext,
  ): Promise<CleanupTempReportsResponse> {
    const expired = await this.deps.reportingRepo.listExpiredAvailableTempReports(fechaCorteUtc);
    const now = nowUtcIso(this.clock);

    let eliminados = 0;
    const errores: Array<{ informeId: string; r2Key: string; mensaje: string }> = [];

    for (const row of expired) {
      try {
        const safeKey = assertTempReportR2Key(row.r2Key);
        await this.deps.storage.deleteTempReport(safeKey);
        await this.deps.reportingRepo.markTempReportDeleted(row.id, now);
        eliminados += 1;
      } catch (error) {
        errores.push({
          informeId: row.id,
          r2Key: row.r2Key,
          mensaje: error instanceof Error ? error.message : 'Error desconocido al limpiar informe temporal.',
        });
      }
    }

    const result: CleanupTempReportsResponse = {
      fechaCorteUtc,
      evaluados: expired.length,
      eliminados,
      fallidos: errores.length,
      errores,
    };

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.REPORT_CLEANUP_EXECUTED,
      occurredAt: now,
      actor: actor ? actorToEventActor(actor) : null,
      entity: { tipo: AUDIT_ENTITIES.INFORME_TEMPORAL, id: null },
      after: {
        fechaCorteUtc: result.fechaCorteUtc,
        evaluados: result.evaluados,
        eliminados: result.eliminados,
        fallidos: result.fallidos,
      },
      motivo: `Limpieza de informes temporales expirados (evaluados: ${result.evaluados}, eliminados: ${result.eliminados}, fallidos: ${result.fallidos})`,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return result;
  }
}
