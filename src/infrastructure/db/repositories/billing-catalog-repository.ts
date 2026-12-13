import { and, asc, count, desc, eq, getTableColumns, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import {
  IDEMPOTENCY_PENDING_BODY,
  type BillingConfigRecord,
  type CategoryChanges,
  type CategoryRecord,
  type ConceptChanges,
  type ConceptListFilter,
  type ConceptRecord,
  type ConceptView,
  type CostCenterChanges,
  type CostCenterDuplicate,
  type CostCenterRecord,
  type ExchangeRateRecord,
  type ExchangeRateView,
  type IBillingCategoryRepository,
  type IBillingConfigRepository,
  type ICatalogRepository,
  type ICostCenterRepository,
  type IdempotencyRecord,
  type IExchangeRateRepository,
  type IIdempotencyRepository,
  type ISeriesRepository,
  type SeriesRecord,
} from '../../../application/billing/ports';
import type { BusinessDate } from '../../../shared/datetime';
import type { TipoDocumentoSerie } from '../../../shared/schemas/billing-catalog';
import type { AppDatabase } from '../client';
import {
  categoriasFactura,
  centrosCoste,
  conceptosCatalogo,
  configuracionEmisor,
  idempotencyKeys,
  seriesNumeracion,
  tasasCambioHistoricas,
  usuarios,
  type CategoriaFacturaRow,
  type CentroCosteRow,
  type ConceptoCatalogoRow,
  type SerieNumeracionRow,
  type TasaCambioRow,
} from '../schema';
import { ConfiguracionEmisorCache } from '../../cache/configuracion-emisor-cache';
import { parseParametrosGlobales } from './governance-repository';
import { isUniqueViolation, likePattern, toBool, toInt } from './scope-sql';

/**
 * Repositorios D1 del catálogo de facturación (consultas Drizzle parametrizadas): configuración del emisor,
 * conceptos, categorías, centros de coste, tasas de cambio (solo inserción), series e idempotencia.
 */

function uniqueTarget(error: unknown): string {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    const match = /UNIQUE constraint failed: ([\w.,\s]+)/i.exec(current.message);
    if (match?.[1]) return match[1];
    current = current.cause;
  }
  return '';
}

function toConceptRecord(row: ConceptoCatalogoRow): ConceptRecord {
  return { ...row, activo: toBool(row.activo) };
}

function toCategoryRecord(row: CategoriaFacturaRow): CategoryRecord {
  return { ...row, activa: toBool(row.activa) };
}

function toCostCenterRecord(row: CentroCosteRow): CostCenterRecord {
  return { ...row, activo: toBool(row.activo) };
}

function toRateRecord(row: TasaCambioRow): ExchangeRateRecord {
  return { ...row, fechaRegistro: row.fechaRegistro as BusinessDate };
}

function toSeriesRecord(row: SerieNumeracionRow): SeriesRecord {
  return { ...row, activa: toBool(row.activa) };
}

export class BillingConfigRepository implements IBillingConfigRepository {
  constructor(private readonly db: AppDatabase) {}

  async getConfig(): Promise<BillingConfigRecord | null> {
    const cached = await ConfiguracionEmisorCache.getInstance().get(async () => {
      const row = await this.db.select().from(configuracionEmisor).where(eq(configuracionEmisor.id, 'default')).get();
      if (!row) return null;
      return {
        id: row.id,
        nombreEmpresa: row.nombreEmpresa,
        identificacionFiscal: row.identificacionFiscal,
        direccionFiscal: row.direccionFiscal,
        codigoPostal: row.codigoPostal,
        ciudad: row.ciudad,
        pais: row.pais,
        divisaBase: row.divisaBase,
        emailContacto: row.emailContacto,
        telefonoContacto: row.telefonoContacto,
        plazoPagoDefectoDias: row.plazoPagoDefectoDias,
        umbralAprobacionImporteCents: row.umbralAprobacionImporteCents,
        umbralAprobacionDescuentoBps: row.umbralAprobacionDescuentoBps,
        umbralAutoaprobacionCents: row.umbralAutoaprobacionCents,
        parametrosGlobales: parseParametrosGlobales(row.parametrosGlobalesJson),
        version: row.version,
        updatedAt: row.updatedAt,
      };
    });
    if (cached === null) return null;
    const { parametrosGlobales: _pg, ...billingConfig } = cached;
    return billingConfig;
  }
}

export class CatalogRepository implements ICatalogRepository {
  constructor(private readonly db: AppDatabase) {}

  private viewQuery() {
    return this.db
      .select({ c: getTableColumns(conceptosCatalogo), categoriaNombre: categoriasFactura.nombre })
      .from(conceptosCatalogo)
      .leftJoin(categoriasFactura, eq(categoriasFactura.id, conceptosCatalogo.categoriaFacturaId));
  }

  async list(filter: ConceptListFilter): Promise<{ items: ConceptView[]; total: number }> {
    const conditions: SQL[] = [];
    if (filter.activo !== undefined) conditions.push(eq(conceptosCatalogo.activo, toInt(filter.activo)));
    if (filter.categoriaId !== undefined) conditions.push(eq(conceptosCatalogo.categoriaFacturaId, filter.categoriaId));
    if (filter.search !== undefined) {
      const pattern = likePattern(filter.search);
      const search = or(
        sql`lower(${conceptosCatalogo.codigo}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${conceptosCatalogo.nombre}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${conceptosCatalogo.descripcion}) LIKE ${pattern} ESCAPE '\\'`,
      );
      if (search) conditions.push(search);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [rows, totals] = await Promise.all([
      this.viewQuery()
        .where(where)
        .orderBy(desc(conceptosCatalogo.activo), asc(sql`lower(${conceptosCatalogo.nombre})`), asc(conceptosCatalogo.id))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db.select({ total: count() }).from(conceptosCatalogo).where(where),
    ]);
    return { items: rows.map((r) => ({ ...toConceptRecord(r.c), categoriaNombre: r.categoriaNombre })), total: totals[0]?.total ?? 0 };
  }

  async findById(id: string): Promise<ConceptView | null> {
    const row = await this.viewQuery().where(eq(conceptosCatalogo.id, id)).get();
    return row ? { ...toConceptRecord(row.c), categoriaNombre: row.categoriaNombre } : null;
  }

  async findByIds(ids: readonly string[]): Promise<ConceptRecord[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.select().from(conceptosCatalogo).where(inArray(conceptosCatalogo.id, [...ids]));
    return rows.map(toConceptRecord);
  }

  async insert(record: ConceptRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_CODE' }> {
    try {
      await this.db.insert(conceptosCatalogo).values({ ...record, activo: toInt(record.activo) });
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_CODE' };
      throw error;
    }
  }

  async update(id: string, expectedVersion: number, changes: ConceptChanges, now: string): Promise<ConceptRecord | null | 'DUPLICATE_CODE'> {
    try {
      const row = await this.db
        .update(conceptosCatalogo)
        .set({ ...changes, version: sql`${conceptosCatalogo.version} + 1`, updatedAt: now })
        .where(and(eq(conceptosCatalogo.id, id), eq(conceptosCatalogo.version, expectedVersion)))
        .returning()
        .get();
      return row ? toConceptRecord(row) : null;
    } catch (error) {
      if (isUniqueViolation(error)) return 'DUPLICATE_CODE';
      throw error;
    }
  }

  async setActive(id: string, expectedVersion: number, activo: boolean, now: string): Promise<ConceptRecord | null> {
    const row = await this.db
      .update(conceptosCatalogo)
      .set({ activo: toInt(activo), version: sql`${conceptosCatalogo.version} + 1`, updatedAt: now })
      .where(and(eq(conceptosCatalogo.id, id), eq(conceptosCatalogo.version, expectedVersion)))
      .returning()
      .get();
    return row ? toConceptRecord(row) : null;
  }
}

export class BillingCategoryRepository implements IBillingCategoryRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(filter: { activa?: boolean | undefined }): Promise<CategoryRecord[]> {
    const rows = await this.db
      .select()
      .from(categoriasFactura)
      .where(filter.activa === undefined ? undefined : eq(categoriasFactura.activa, toInt(filter.activa)))
      .orderBy(desc(categoriasFactura.activa), asc(sql`lower(${categoriasFactura.nombre})`));
    return rows.map(toCategoryRecord);
  }

  async findById(id: string): Promise<CategoryRecord | null> {
    const row = await this.db.select().from(categoriasFactura).where(eq(categoriasFactura.id, id)).get();
    return row ? toCategoryRecord(row) : null;
  }

  async insert(record: CategoryRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_NAME' }> {
    try {
      await this.db.insert(categoriasFactura).values({ ...record, activa: toInt(record.activa) });
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_NAME' };
      throw error;
    }
  }

  async update(id: string, expectedVersion: number, changes: CategoryChanges, now: string): Promise<CategoryRecord | null | 'DUPLICATE_NAME'> {
    try {
      const row = await this.db
        .update(categoriasFactura)
        .set({ ...changes, version: sql`${categoriasFactura.version} + 1`, updatedAt: now })
        .where(and(eq(categoriasFactura.id, id), eq(categoriasFactura.version, expectedVersion)))
        .returning()
        .get();
      return row ? toCategoryRecord(row) : null;
    } catch (error) {
      if (isUniqueViolation(error)) return 'DUPLICATE_NAME';
      throw error;
    }
  }

  async setActive(id: string, expectedVersion: number, activa: boolean, now: string): Promise<CategoryRecord | null> {
    const row = await this.db
      .update(categoriasFactura)
      .set({ activa: toInt(activa), version: sql`${categoriasFactura.version} + 1`, updatedAt: now })
      .where(and(eq(categoriasFactura.id, id), eq(categoriasFactura.version, expectedVersion)))
      .returning()
      .get();
    return row ? toCategoryRecord(row) : null;
  }
}

export class CostCenterRepository implements ICostCenterRepository {
  constructor(private readonly db: AppDatabase) {}

  private duplicateReason(error: unknown): CostCenterDuplicate {
    return /codigo/i.test(uniqueTarget(error)) ? 'DUPLICATE_CODE' : 'DUPLICATE_NAME';
  }

  async listForClient(clienteId: string): Promise<CostCenterRecord[]> {
    const rows = await this.db
      .select()
      .from(centrosCoste)
      .where(eq(centrosCoste.clienteId, clienteId))
      .orderBy(desc(centrosCoste.activo), asc(sql`lower(${centrosCoste.nombre})`));
    return rows.map(toCostCenterRecord);
  }

  async findById(id: string): Promise<CostCenterRecord | null> {
    const row = await this.db.select().from(centrosCoste).where(eq(centrosCoste.id, id)).get();
    return row ? toCostCenterRecord(row) : null;
  }

  async insert(record: CostCenterRecord): Promise<{ ok: true } | { ok: false; reason: CostCenterDuplicate }> {
    try {
      await this.db.insert(centrosCoste).values({ ...record, activo: toInt(record.activo) });
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: this.duplicateReason(error) };
      throw error;
    }
  }

  async update(id: string, expectedVersion: number, changes: CostCenterChanges, now: string): Promise<CostCenterRecord | null | CostCenterDuplicate> {
    try {
      const row = await this.db
        .update(centrosCoste)
        .set({ ...changes, version: sql`${centrosCoste.version} + 1`, updatedAt: now })
        .where(and(eq(centrosCoste.id, id), eq(centrosCoste.version, expectedVersion)))
        .returning()
        .get();
      return row ? toCostCenterRecord(row) : null;
    } catch (error) {
      if (isUniqueViolation(error)) return this.duplicateReason(error);
      throw error;
    }
  }

  async setActive(id: string, expectedVersion: number, activo: boolean, now: string): Promise<CostCenterRecord | null> {
    const row = await this.db
      .update(centrosCoste)
      .set({ activo: toInt(activo), version: sql`${centrosCoste.version} + 1`, updatedAt: now })
      .where(and(eq(centrosCoste.id, id), eq(centrosCoste.version, expectedVersion)))
      .returning()
      .get();
    return row ? toCostCenterRecord(row) : null;
  }
}

export class ExchangeRateRepository implements IExchangeRateRepository {
  constructor(private readonly db: AppDatabase) {}

  private viewQuery() {
    return this.db
      .select({ r: getTableColumns(tasasCambioHistoricas), userNombre: usuarios.nombre, userEmail: usuarios.email })
      .from(tasasCambioHistoricas)
      .innerJoin(usuarios, eq(usuarios.id, tasasCambioHistoricas.registradoPorUsuarioId));
  }

  private toView(row: { r: TasaCambioRow; userNombre: string; userEmail: string }): ExchangeRateView {
    return { ...toRateRecord(row.r), registradoPor: { id: row.r.registradoPorUsuarioId, nombre: row.userNombre, email: row.userEmail } };
  }

  async list(filter: { page: number; pageSize: number; divisaOrigen?: string | undefined; divisaDestino?: string | undefined }) {
    const conditions: SQL[] = [];
    if (filter.divisaOrigen !== undefined) conditions.push(eq(tasasCambioHistoricas.divisaOrigen, filter.divisaOrigen));
    if (filter.divisaDestino !== undefined) conditions.push(eq(tasasCambioHistoricas.divisaDestino, filter.divisaDestino));
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [rows, totals] = await Promise.all([
      this.viewQuery()
        .where(where)
        .orderBy(
          asc(tasasCambioHistoricas.divisaOrigen),
          asc(tasasCambioHistoricas.divisaDestino),
          desc(tasasCambioHistoricas.fechaRegistro),
          desc(tasasCambioHistoricas.createdAt),
        )
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db.select({ total: count() }).from(tasasCambioHistoricas).where(where),
    ]);
    return { items: rows.map((r) => this.toView(r)), total: totals[0]?.total ?? 0 };
  }

  async findById(id: string): Promise<ExchangeRateView | null> {
    const row = await this.viewQuery().where(eq(tasasCambioHistoricas.id, id)).get();
    return row ? this.toView(row) : null;
  }

  async findLatest(divisaOrigen: string, divisaDestino: string, onOrBefore: BusinessDate): Promise<ExchangeRateRecord | null> {
    const row = await this.db
      .select()
      .from(tasasCambioHistoricas)
      .where(
        and(
          eq(tasasCambioHistoricas.divisaOrigen, divisaOrigen),
          eq(tasasCambioHistoricas.divisaDestino, divisaDestino),
          lte(tasasCambioHistoricas.fechaRegistro, onOrBefore),
        ),
      )
      .orderBy(desc(tasasCambioHistoricas.fechaRegistro), desc(tasasCambioHistoricas.createdAt))
      .get();
    return row ? toRateRecord(row) : null;
  }

  async insert(record: ExchangeRateRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_PAIR_DATE' }> {
    try {
      await this.db.insert(tasasCambioHistoricas).values(record);
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_PAIR_DATE' };
      throw error;
    }
  }
}

export class SeriesRepository implements ISeriesRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(filter: { anio?: number | undefined; tipoDocumento?: TipoDocumentoSerie | undefined; activa?: boolean | undefined }): Promise<SeriesRecord[]> {
    const conditions: SQL[] = [];
    if (filter.anio !== undefined) conditions.push(eq(seriesNumeracion.anio, filter.anio));
    if (filter.tipoDocumento !== undefined) conditions.push(eq(seriesNumeracion.tipoDocumento, filter.tipoDocumento));
    if (filter.activa !== undefined) conditions.push(eq(seriesNumeracion.activa, toInt(filter.activa)));
    const rows = await this.db
      .select()
      .from(seriesNumeracion)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(seriesNumeracion.anio), asc(seriesNumeracion.tipoDocumento), asc(seriesNumeracion.prefijo));
    return rows.map(toSeriesRecord);
  }

  async findById(id: string): Promise<SeriesRecord | null> {
    const row = await this.db.select().from(seriesNumeracion).where(eq(seriesNumeracion.id, id)).get();
    return row ? toSeriesRecord(row) : null;
  }

  async findActive(tipoDocumento: TipoDocumentoSerie, anio: number): Promise<SeriesRecord | null> {
    const row = await this.db
      .select()
      .from(seriesNumeracion)
      .where(and(eq(seriesNumeracion.tipoDocumento, tipoDocumento), eq(seriesNumeracion.anio, anio), eq(seriesNumeracion.activa, 1)))
      .orderBy(asc(seriesNumeracion.createdAt), asc(seriesNumeracion.id))
      .get();
    return row ? toSeriesRecord(row) : null;
  }

  async insert(record: SeriesRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_SERIES' }> {
    try {
      await this.db.insert(seriesNumeracion).values({ ...record, activa: toInt(record.activa) });
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_SERIES' };
      throw error;
    }
  }

  async setActive(id: string, activa: boolean, now: string): Promise<SeriesRecord | null> {
    const row = await this.db
      .update(seriesNumeracion)
      .set({ activa: toInt(activa), updatedAt: now })
      .where(eq(seriesNumeracion.id, id))
      .returning()
      .get();
    return row ? toSeriesRecord(row) : null;
  }
}

export class IdempotencyRepository implements IIdempotencyRepository {
  constructor(private readonly db: AppDatabase) {}

  private keyCondition(clave: string, operacion: string, usuarioId: string): SQL | undefined {
    return and(eq(idempotencyKeys.clave, clave), eq(idempotencyKeys.operacion, operacion), eq(idempotencyKeys.usuarioId, usuarioId));
  }

  async find(clave: string, operacion: string, usuarioId: string): Promise<IdempotencyRecord | null> {
    const row = await this.db.select().from(idempotencyKeys).where(this.keyCondition(clave, operacion, usuarioId)).get();
    return row ?? null;
  }

  async save(record: IdempotencyRecord): Promise<void> {
    await this.db.insert(idempotencyKeys).values(record).onConflictDoNothing();
  }

  async finalize(clave: string, operacion: string, usuarioId: string, statusCode: number, responseBody: string): Promise<void> {
    await this.db
      .update(idempotencyKeys)
      .set({ statusCode, responseBody })
      .where(and(this.keyCondition(clave, operacion, usuarioId), eq(idempotencyKeys.responseBody, IDEMPOTENCY_PENDING_BODY)));
  }

  async deleteExpired(clave: string, operacion: string, usuarioId: string, now: string): Promise<void> {
    await this.db.delete(idempotencyKeys).where(and(this.keyCondition(clave, operacion, usuarioId), lte(idempotencyKeys.expiresAt, now)));
  }
}
