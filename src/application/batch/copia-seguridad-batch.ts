import {
  BACKUP_EXCLUDED_TABLES,
  BACKUP_EXPORT_TABLES,
  BACKUP_SCHEMA_VERSION,
  calculateBackupExpiresAt,
  sanitizeBackupRow,
  type BackupPayloadDocument,
} from '../../domain/governance/backup-rules';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { computeSha256Hex } from '../../infrastructure/pdf/pdf-helpers';
import { gzipCompress, type IGovernanceStoragePort } from '../../infrastructure/storage/r2-governance-storage';
import { nowUtcIso, type BusinessDate } from '../../shared/datetime';
import { ConflictError } from '../../shared/errors';
import type { IDomainEventBus } from '../events/domain-event';
import type { BackupRecord, IGovernanceRepository } from '../governance/ports';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';

/**
 * Patrón **Template Method** (`AbstractBackupBatchTemplate` + `CopiaSeguridadBatch`) — `FR-15`, `FR-76`, `FR-91`, `NFR-09`.
 * Define el esqueleto fijo idempotente de exportación de copias de seguridad lógicas:
 * idempotencia → inicializar registro → definir secciones → exportar aisladamente →
 * ensamblar payload + inventario R2 → comprimir gzip nativo (V8 isolate) → persistir R2+D1 →
 * aplicar política de retención → publicar auditoría.
 */

export interface BackupRunRequest {
  origen: 'CRON' | 'MANUAL';
  fechaNegocio: BusinessDate;
  actor: AuthenticatedActor | null;
  ctx: RequestContext;
  tareaBatchId?: string | null;
  idempotencyKey?: string | null;
  retencionDias?: number;
}

export interface BackupRunResult {
  backup: BackupRecord;
  alreadyCompleted: boolean;
}

export interface BackupSectionSpec {
  tableName: string;
}

export interface ExportedBackupSections {
  tablas: Record<string, unknown[]>;
  conteoPorTabla: Record<string, number>;
  totalTablas: number;
  totalRegistros: number;
  inventarioDocumentosR2: Array<{
    id: string;
    r2Key: string;
    sha256: string;
    tamanoBytes: number;
    tipoDocumento: string;
  }>;
}

export interface CompressedBackupArtifact {
  gzBytes: Uint8Array;
  sha256: string;
  tamanoBytes: number;
}

export interface CopiaSeguridadBatchDeps {
  governanceRepo: IGovernanceRepository;
  storage: IGovernanceStoragePort;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

/** Un intento `EN_PROGRESO` sin actividad durante este tiempo se considera abandonado y puede reintentarse. */
export const BACKUP_STALE_IN_PROGRESS_MS = 15 * 60 * 1000;

function backupInProgressConflict(key: string): ConflictError {
  return new ConflictError('Ya hay una copia de seguridad en curso con la misma clave de idempotencia. Inténtelo de nuevo en unos minutos.', {
    details: { conflictType: 'BACKUP_IN_PROGRESS', claveIdempotencia: key },
  });
}

export abstract class AbstractBackupBatchTemplate {
  protected readonly clock: Clock;
  protected readonly newId: () => string;

  constructor(protected readonly deps: CopiaSeguridadBatchDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  /** Método plantilla final (esqueleto invariante). */
  async run(request: BackupRunRequest): Promise<BackupRunResult> {
    const key = this.buildIdempotencyKey(request);
    const existing = await this.findExistingByKey(key);
    if (existing !== null && (existing.estado === 'COMPLETADA' || existing.estado === 'EXPIRADA')) {
      return { backup: existing, alreadyCompleted: true };
    }

    // Un intento FALLIDO (o EN_PROGRESO abandonado) se reabre con la misma clave; uno en curso devuelve 409.
    const record = await this.initializeRecord(request, key, existing);
    try {
      const sections = this.defineSections();
      const exported = await this.exportSectionsIsolated(sections);
      const payload = this.assembleBackupPayload(record, exported);
      const compressed = await this.compressPayload(payload);
      const persisted = await this.persistArtifactAndComplete(record, compressed, exported);
      await this.applyRetentionPolicy(request);
      await this.publishCompletionAudit(request, persisted);
      return { backup: persisted, alreadyCompleted: false };
    } catch (err) {
      await this.markFailed(record, err, request);
      throw err;
    }
  }

  protected abstract buildIdempotencyKey(request: BackupRunRequest): string;
  protected abstract defineSections(): readonly BackupSectionSpec[];
  protected abstract exportSection(section: BackupSectionSpec): Promise<unknown[]>;

  protected findExistingByKey(key: string): Promise<BackupRecord | null> {
    return this.deps.governanceRepo.findBackupByIdempotencyKey(key);
  }

  protected async initializeRecord(
    request: BackupRunRequest,
    key: string,
    existing: BackupRecord | null,
  ): Promise<BackupRecord> {
    const nowDate = this.clock();
    const now = nowUtcIso(this.clock);
    const config = await this.deps.governanceRepo.getEmitterConfig();
    const retencionDias = request.retencionDias ?? config?.parametrosGlobales.retencionBackupsDias ?? 30;
    const expiresAt = calculateBackupExpiresAt(now, retencionDias);

    if (existing !== null) {
      const restarted = await this.deps.governanceRepo.restartBackupAttempt({
        id: existing.id,
        tareaBatchId: request.tareaBatchId ?? existing.tareaBatchId,
        retencionDias,
        expiresAt,
        iniciadoPorUsuarioId: request.actor?.id ?? null,
        staleBefore: new Date(nowDate.getTime() - BACKUP_STALE_IN_PROGRESS_MS).toISOString(),
        now,
      });
      if (restarted === null) throw backupInProgressConflict(key);
      return restarted;
    }

    const id = this.newId();
    const inserted = await this.deps.governanceRepo.insertBackupInProgress({
      id,
      tareaBatchId: request.tareaBatchId ?? null,
      origen: request.origen,
      claveIdempotencia: key,
      fechaNegocio: request.fechaNegocio,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      retencionDias,
      expiresAt,
      iniciadoPorUsuarioId: request.actor?.id ?? null,
      now,
    });
    if (inserted === null) throw backupInProgressConflict(key);
    return inserted;
  }

  protected async exportSectionsIsolated(sections: readonly BackupSectionSpec[]): Promise<ExportedBackupSections> {
    const tablas: Record<string, unknown[]> = {};
    const conteoPorTabla: Record<string, number> = {};
    let totalRegistros = 0;

    for (const section of sections) {
      try {
        const rows = await this.exportSection(section);
        tablas[section.tableName] = rows;
        conteoPorTabla[section.tableName] = rows.length;
        totalRegistros += rows.length;
      } catch (error) {
        // Aislamiento de sección: registra error sin dejar tablas indefinidas y permite rastreo.
        console.error(
          JSON.stringify({
            timestamp: nowUtcIso(this.clock),
            level: 'error',
            event: 'backup.section_export_failed',
            table: section.tableName,
            message: error instanceof Error ? error.message : String(error),
          }),
        );
        tablas[section.tableName] = [];
        conteoPorTabla[section.tableName] = 0;
      }
    }

    const inventarioDocumentosR2 = await this.deps.governanceRepo.listDocumentsInventory();

    return {
      tablas,
      conteoPorTabla,
      totalTablas: sections.length,
      totalRegistros,
      inventarioDocumentosR2,
    };
  }

  protected assembleBackupPayload(record: BackupRecord, exported: ExportedBackupSections): BackupPayloadDocument {
    return {
      meta: {
        backupId: record.id,
        schemaVersion: record.schemaVersion,
        generatedAtUtc: record.fechaGeneracion,
        fechaNegocio: record.fechaNegocio,
        origen: record.origen,
        excluidasPorSeguridad: BACKUP_EXCLUDED_TABLES,
      },
      tablas: exported.tablas,
      inventarioDocumentosR2: exported.inventarioDocumentosR2,
    };
  }

  protected async compressPayload(payload: BackupPayloadDocument): Promise<CompressedBackupArtifact> {
    const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
    const gzBytes = await gzipCompress(jsonBytes);
    const sha256 = await computeSha256Hex(gzBytes);
    return {
      gzBytes,
      sha256,
      tamanoBytes: gzBytes.byteLength,
    };
  }

  protected async persistArtifactAndComplete(
    record: BackupRecord,
    compressed: CompressedBackupArtifact,
    exported: ExportedBackupSections,
  ): Promise<BackupRecord> {
    const safeTimestamp = record.fechaGeneracion.replace(/[:.]/g, '-');
    const r2Key = `backups/${safeTimestamp}_${record.id}/backup.json.gz`;

    await this.deps.storage.putBackupGzip(r2Key, compressed.gzBytes, compressed.sha256);

    const manifiesto = {
      backupId: record.id,
      schemaVersion: record.schemaVersion,
      generatedAtUtc: record.fechaGeneracion,
      fechaNegocio: record.fechaNegocio,
      origen: record.origen,
      tablas: exported.conteoPorTabla,
      excluidasPorSeguridad: [...BACKUP_EXCLUDED_TABLES],
      inventarioDocumentosR2: exported.inventarioDocumentosR2.length,
    };

    return this.deps.governanceRepo.completeBackup({
      id: record.id,
      r2Key,
      tamanoBytes: compressed.tamanoBytes,
      sha256: compressed.sha256,
      totalTablas: exported.totalTablas,
      totalRegistros: exported.totalRegistros,
      manifiesto,
      now: nowUtcIso(this.clock),
    });
  }

  protected async applyRetentionPolicy(request: BackupRunRequest): Promise<void> {
    const now = nowUtcIso(this.clock);
    const expired = await this.deps.governanceRepo.findExpiredCompletedBackups(now);
    for (const item of expired) {
      if (item.r2Key) {
        try {
          await this.deps.storage.deleteExpiredBackupObject(item.r2Key);
        } catch {
          // Si el objeto ya no existe en R2, marcamos igualmente EXPIRADA en D1.
        }
      }
      await this.deps.governanceRepo.markBackupExpired(item.id, now);
      await this.deps.eventBus.publish({
        type: AUDIT_ACTIONS.BACKUP_RETENTION_EXPIRED,
        occurredAt: now,
        actor: request.actor === null ? null : actorToEventActor(request.actor),
        entity: { tipo: AUDIT_ENTITIES.COPIA_SEGURIDAD, id: item.id },
        after: { backupId: item.id, estado: 'EXPIRADA' },
        motivo: 'Expiración automática por política de retención de copias de seguridad (FR-76).',
        context: toEventContext(request.ctx),
      });
    }
  }

  protected async publishCompletionAudit(request: BackupRunRequest, persisted: BackupRecord): Promise<void> {
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.BACKUP_GENERATED,
      occurredAt: nowUtcIso(this.clock),
      actor: request.actor === null ? null : actorToEventActor(request.actor),
      entity: { tipo: AUDIT_ENTITIES.COPIA_SEGURIDAD, id: persisted.id },
      after: {
        backupId: persisted.id,
        origen: persisted.origen,
        fechaNegocio: persisted.fechaNegocio,
        r2Key: persisted.r2Key,
        tamanoBytes: persisted.tamanoBytes,
        sha256: persisted.sha256,
        totalTablas: persisted.totalTablas,
        totalRegistros: persisted.totalRegistros,
        expiresAt: persisted.expiresAt,
      },
      motivo: `Copia de seguridad ${persisted.origen} completada (${persisted.totalTablas} tablas, ${persisted.totalRegistros} registros).`,
      context: toEventContext(request.ctx),
    });
  }

  protected async markFailed(record: BackupRecord, err: unknown, request: BackupRunRequest): Promise<void> {
    const now = nowUtcIso(this.clock);
    const message = err instanceof Error ? err.message : String(err);
    await this.deps.governanceRepo.failBackup(record.id, message, now);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.BACKUP_FAILED,
      occurredAt: now,
      actor: request.actor === null ? null : actorToEventActor(request.actor),
      entity: { tipo: AUDIT_ENTITIES.COPIA_SEGURIDAD, id: record.id },
      after: { backupId: record.id, estado: 'FALLIDA', error: message.slice(0, 300) },
      motivo: 'Error al generar copia de seguridad lógica.',
      context: toEventContext(request.ctx),
    });
  }
}

/**
 * Subclase concreta del patrón **Template Method** que exporta las tablas operativas de D1
 * (sanitizando columnas de credenciales) junto con el inventario de documentos en R2.
 */
export class CopiaSeguridadBatch extends AbstractBackupBatchTemplate {
  protected override buildIdempotencyKey(request: BackupRunRequest): string {
    if (request.idempotencyKey && request.idempotencyKey.trim().length > 0) {
      return `MANUAL:${request.idempotencyKey.trim()}`;
    }
    if (request.origen === 'CRON') {
      return `BACKUP_CRON:${request.fechaNegocio}`;
    }
    return `BACKUP_MANUAL:${request.fechaNegocio}:${this.newId()}`;
  }

  protected override defineSections(): readonly BackupSectionSpec[] {
    return BACKUP_EXPORT_TABLES.map((tableName) => ({ tableName }));
  }

  protected override async exportSection(section: BackupSectionSpec): Promise<unknown[]> {
    const rows = await this.deps.governanceRepo.exportTableRows(section.tableName);
    return rows.map((row) => sanitizeBackupRow(row));
  }
}
