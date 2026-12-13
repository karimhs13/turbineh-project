import { and, asc, count, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { IPlanRepository, PlanChanges, PlanRecord, TierChanges, TierRecord } from '../../../application/subscriptions/ports';
import type { AppDatabase } from '../client';
import { planesTarifarios, suscripciones, tramosAnuales, type PlanTarifarioRow, type TramoAnualRow } from '../schema';
import { isUniqueViolation, likePattern, toBool, toInt, type SqliteBatch } from './scope-sql';

function toPlan(row: PlanTarifarioRow): PlanRecord {
  return {
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    descripcion: row.descripcion,
    periodicidadBase: row.periodicidadBase,
    tarifaEstandarCents: row.tarifaEstandarCents,
    divisa: row.divisa,
    vigente: toBool(row.vigente),
    creadoPorUsuarioId: row.creadoPorUsuarioId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toTier(row: TramoAnualRow): TierRecord {
  return {
    id: row.id,
    planTarifarioId: row.planTarifarioId,
    nombre: row.nombre,
    umbralMinimoCents: row.umbralMinimoCents,
    umbralMaximoCents: row.umbralMaximoCents,
    tarifaAplicableCents: row.tarifaAplicableCents,
    orden: row.orden,
    activo: toBool(row.activo),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function tierValues(tier: TierRecord) {
  return { ...tier, activo: toInt(tier.activo) };
}

const LIVE_STATES = ['PENDIENTE', 'ACTIVA', 'SUSPENDIDA'] as const;

/**
 * Repositorio D1 del catálogo de planes tarifarios y tramos anuales. Ninguna escritura toca
 * `suscripciones` ni `historico_tarifas` (aislamiento del histórico, NFR-33 / RB-30).
 */
export class PlanRepository implements IPlanRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(filter: { vigente?: boolean | undefined; q?: string | undefined }): Promise<PlanRecord[]> {
    const conditions: SQL[] = [];
    if (filter.vigente !== undefined) conditions.push(eq(planesTarifarios.vigente, toInt(filter.vigente)));
    if (filter.q !== undefined) {
      const pattern = likePattern(filter.q);
      const search = or(
        sql`lower(${planesTarifarios.nombre}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${planesTarifarios.codigo}) LIKE ${pattern} ESCAPE '\\'`,
      );
      if (search) conditions.push(search);
    }
    const rows = await this.db
      .select()
      .from(planesTarifarios)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(sql`${planesTarifarios.vigente} DESC`, asc(planesTarifarios.nombre), asc(planesTarifarios.id));
    return rows.map(toPlan);
  }

  async findById(id: string): Promise<PlanRecord | null> {
    const row = await this.db.select().from(planesTarifarios).where(eq(planesTarifarios.id, id)).get();
    return row ? toPlan(row) : null;
  }

  async listTiers(planIds: readonly string[]): Promise<TierRecord[]> {
    if (planIds.length === 0) return [];
    const rows = await this.db
      .select()
      .from(tramosAnuales)
      .where(inArray(tramosAnuales.planTarifarioId, [...planIds]))
      .orderBy(asc(tramosAnuales.planTarifarioId), asc(tramosAnuales.orden), asc(tramosAnuales.umbralMinimoCents), asc(tramosAnuales.id));
    return rows.map(toTier);
  }

  async findTier(tierId: string): Promise<TierRecord | null> {
    const row = await this.db.select().from(tramosAnuales).where(eq(tramosAnuales.id, tierId)).get();
    return row ? toTier(row) : null;
  }

  async countLiveSubscriptions(planIds: readonly string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (planIds.length === 0) return result;
    const rows = await this.db
      .select({ planId: suscripciones.planTarifarioId, total: count() })
      .from(suscripciones)
      .where(and(inArray(suscripciones.planTarifarioId, [...planIds]), inArray(suscripciones.estado, [...LIVE_STATES])))
      .groupBy(suscripciones.planTarifarioId);
    for (const row of rows) result.set(row.planId, row.total);
    return result;
  }

  async insert(plan: PlanRecord, tiers: readonly TierRecord[]): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_CODE' }> {
    const statements: SqliteBatch = [this.db.insert(planesTarifarios).values({ ...plan, vigente: toInt(plan.vigente) })];
    if (tiers.length > 0) statements.push(this.db.insert(tramosAnuales).values(tiers.map(tierValues)));
    try {
      await this.db.batch(statements);
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_CODE' };
      throw error;
    }
  }

  async update(id: string, expectedVersion: number, changes: PlanChanges, now: string): Promise<PlanRecord | null> {
    const row = await this.db
      .update(planesTarifarios)
      .set({ ...changes, version: sql`${planesTarifarios.version} + 1`, updatedAt: now })
      .where(and(eq(planesTarifarios.id, id), eq(planesTarifarios.version, expectedVersion)))
      .returning()
      .get();
    return row ? toPlan(row) : null;
  }

  async deprecate(id: string, expectedVersion: number, now: string): Promise<PlanRecord | null> {
    const row = await this.db
      .update(planesTarifarios)
      .set({ vigente: 0, version: sql`${planesTarifarios.version} + 1`, updatedAt: now })
      .where(and(eq(planesTarifarios.id, id), eq(planesTarifarios.version, expectedVersion), eq(planesTarifarios.vigente, 1)))
      .returning()
      .get();
    return row ? toPlan(row) : null;
  }

  async insertTier(tier: TierRecord): Promise<void> {
    await this.db.insert(tramosAnuales).values(tierValues(tier)).run();
  }

  async updateTier(tierId: string, changes: TierChanges, now: string): Promise<TierRecord | null> {
    const row = await this.db
      .update(tramosAnuales)
      .set({ ...changes, updatedAt: now })
      .where(eq(tramosAnuales.id, tierId))
      .returning()
      .get();
    return row ? toTier(row) : null;
  }

  async deactivateTier(tierId: string, now: string): Promise<TierRecord | null> {
    const row = await this.db
      .update(tramosAnuales)
      .set({ activo: 0, updatedAt: now })
      .where(and(eq(tramosAnuales.id, tierId), eq(tramosAnuales.activo, 1)))
      .returning()
      .get();
    return row ? toTier(row) : null;
  }
}
