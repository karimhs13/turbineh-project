import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AccessScopeFilter, ITagRepository, TagChanges, TagRecord } from '../../../application/clients/ports';
import type { AppDatabase } from '../client';
import { clientesEtiquetas, etiquetasOperativas } from '../schema';
import { clientScopeCondition, isUniqueViolation } from './scope-sql';

/** Repositorio D1 del catálogo `etiquetas_operativas` y del vínculo N:M `clientes_etiquetas`. */
export class TagRepository implements ITagRepository {
  constructor(private readonly db: AppDatabase) {}

  /** Nº de clientes con la etiqueta visibles en el alcance (cartera + delegaciones vigentes del LECTOR). */
  private visibleCountSql(scope: AccessScopeFilter) {
    const scopeCondition = clientScopeCondition(scope, sql`vc.cliente_id`) ?? sql`1 = 1`;
    return sql<number>`(SELECT COUNT(*) FROM clientes_etiquetas vc WHERE vc.etiqueta_id = ${etiquetasOperativas.id} AND ${scopeCondition})`;
  }

  async list(scope: AccessScopeFilter): Promise<Array<TagRecord & { clientesCount: number }>> {
    const rows = await this.db
      .select({
        id: etiquetasOperativas.id,
        nombre: etiquetasOperativas.nombre,
        nombreNormalizado: etiquetasOperativas.nombreNormalizado,
        descripcion: etiquetasOperativas.descripcion,
        color: etiquetasOperativas.color,
        createdAt: etiquetasOperativas.createdAt,
        updatedAt: etiquetasOperativas.updatedAt,
        clientesCount: this.visibleCountSql(scope),
      })
      .from(etiquetasOperativas)
      .orderBy(asc(sql`lower(${etiquetasOperativas.nombre})`), asc(etiquetasOperativas.id));
    return rows.map((r) => ({ ...r, clientesCount: Number(r.clientesCount) }));
  }

  async findById(id: string): Promise<TagRecord | null> {
    return (await this.db.select().from(etiquetasOperativas).where(eq(etiquetasOperativas.id, id)).get()) ?? null;
  }

  async findByIds(ids: readonly string[]): Promise<TagRecord[]> {
    if (ids.length === 0) return [];
    return this.db.select().from(etiquetasOperativas).where(inArray(etiquetasOperativas.id, [...ids]));
  }

  async countVisibleClients(tagId: string, scope: AccessScopeFilter): Promise<number> {
    const row = await this.db
      .select({ total: this.visibleCountSql(scope) })
      .from(etiquetasOperativas)
      .where(eq(etiquetasOperativas.id, tagId))
      .get();
    return Number(row?.total ?? 0);
  }

  async insert(tag: TagRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_NAME' }> {
    try {
      await this.db.insert(etiquetasOperativas).values(tag).run();
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_NAME' };
      throw error;
    }
  }

  async update(id: string, changes: TagChanges, now: string): Promise<TagRecord | null | 'DUPLICATE_NAME'> {
    try {
      const row = await this.db
        .update(etiquetasOperativas)
        .set({ ...changes, updatedAt: now })
        .where(eq(etiquetasOperativas.id, id))
        .returning()
        .get();
      return row ?? null;
    } catch (error) {
      if (isUniqueViolation(error)) return 'DUPLICATE_NAME';
      throw error;
    }
  }

  async delete(id: string): Promise<number | null> {
    const [unlinked, deleted] = await this.db.batch([
      this.db.delete(clientesEtiquetas).where(eq(clientesEtiquetas.etiquetaId, id)).returning({ clienteId: clientesEtiquetas.clienteId }),
      this.db.delete(etiquetasOperativas).where(eq(etiquetasOperativas.id, id)).returning({ id: etiquetasOperativas.id }),
    ]);
    return deleted.length === 0 ? null : unlinked.length;
  }

  async listForClient(clienteId: string): Promise<TagRecord[]> {
    const rows = await this.db
      .select({ tag: etiquetasOperativas })
      .from(clientesEtiquetas)
      .innerJoin(etiquetasOperativas, eq(etiquetasOperativas.id, clientesEtiquetas.etiquetaId))
      .where(eq(clientesEtiquetas.clienteId, clienteId))
      .orderBy(asc(sql`lower(${etiquetasOperativas.nombre})`));
    return rows.map((r) => r.tag);
  }

  async listForClients(clienteIds: readonly string[]): Promise<Map<string, TagRecord[]>> {
    const result = new Map<string, TagRecord[]>();
    if (clienteIds.length === 0) return result;
    const rows = await this.db
      .select({ clienteId: clientesEtiquetas.clienteId, tag: etiquetasOperativas })
      .from(clientesEtiquetas)
      .innerJoin(etiquetasOperativas, eq(etiquetasOperativas.id, clientesEtiquetas.etiquetaId))
      .where(inArray(clientesEtiquetas.clienteId, [...new Set(clienteIds)]))
      .orderBy(asc(sql`lower(${etiquetasOperativas.nombre})`));
    for (const row of rows) {
      const list = result.get(row.clienteId) ?? [];
      list.push(row.tag);
      result.set(row.clienteId, list);
    }
    return result;
  }

  async assignToClient(clienteId: string, etiquetaId: string, actorId: string, now: string): Promise<boolean> {
    const rows = await this.db
      .insert(clientesEtiquetas)
      .values({ clienteId, etiquetaId, asignadaPorUsuarioId: actorId, createdAt: now })
      .onConflictDoNothing()
      .returning({ clienteId: clientesEtiquetas.clienteId });
    return rows.length > 0;
  }

  async removeFromClient(clienteId: string, etiquetaId: string): Promise<boolean> {
    const rows = await this.db
      .delete(clientesEtiquetas)
      .where(and(eq(clientesEtiquetas.clienteId, clienteId), eq(clientesEtiquetas.etiquetaId, etiquetaId)))
      .returning({ clienteId: clientesEtiquetas.clienteId });
    return rows.length > 0;
  }
}
