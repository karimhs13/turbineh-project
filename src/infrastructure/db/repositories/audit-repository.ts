import { and, count, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import type { AuditFilter, AuditRecord, IAuditRepository } from '../../../application/security/ports';
import type { AppDatabase } from '../client';
import { registrosAuditoria } from '../schema';

/**
 * `AuditRepository` estrictamente append-only (RB-28): **solo** `append` y `findPaginated`.
 * No existe —ni debe añadirse— ningún método de actualización o borrado; además, los triggers
 * `trg_registros_auditoria_no_update/no_delete` de la migración 0002 abortan cualquier intento directo.
 */
export class AuditRepository implements IAuditRepository {
  constructor(private readonly db: AppDatabase) {}

  async append(record: AuditRecord): Promise<void> {
    await this.db.insert(registrosAuditoria).values(record).run();
  }

  async findPaginated(filter: AuditFilter): Promise<{ items: AuditRecord[]; total: number }> {
    const conditions: SQL[] = [];
    if (filter.accion !== undefined) conditions.push(eq(registrosAuditoria.accion, filter.accion));
    if (filter.entidadAfectada !== undefined) conditions.push(eq(registrosAuditoria.entidadAfectada, filter.entidadAfectada));
    if (filter.actorUsuarioId !== undefined) conditions.push(eq(registrosAuditoria.actorUsuarioId, filter.actorUsuarioId));
    if (filter.desde !== undefined) conditions.push(gte(registrosAuditoria.fechaHora, filter.desde));
    if (filter.hasta !== undefined) conditions.push(lte(registrosAuditoria.fechaHora, filter.hasta));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [items, totals] = await this.db.batch([
      this.db
        .select()
        .from(registrosAuditoria)
        .where(where)
        // `rowid` desempata eventos del mismo milisegundo respetando el orden real de inserción.
        .orderBy(desc(registrosAuditoria.fechaHora), desc(sql`rowid`))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db.select({ total: count() }).from(registrosAuditoria).where(where),
    ]);
    return { items, total: totals[0]?.total ?? 0 };
  }
}
