import { and, count, desc, eq, getTableColumns, gte, lte, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { AccessScopeFilter } from '../../../application/clients/ports';
import type {
  ConvertQuoteCommand,
  CreateQuoteCommand,
  IQuoteRepository,
  LineRecord,
  QuoteHeaderChanges,
  QuoteListFilter,
  QuoteRecord,
  QuoteTransitionChanges,
  QuoteView,
} from '../../../application/billing/ports';
import type { EstadoPresupuesto } from '../../../domain/billing/presupuesto-rules';
import type { BusinessDate } from '../../../shared/datetime';
import type { AppDatabase } from '../client';
import { asignacionesClientes, categoriasFactura, centrosCoste, clientes, facturas, lineasFactura, presupuestos, type PresupuestoRow } from '../schema';
import { findLinesBy, guardedLineInsert } from './document-lines-sql';
import { guardedIdempotencyInsert, toInvoiceValues } from './invoice-repository';
import { clientScopeCondition, isUniqueViolation, likePattern, toD1Statement } from './scope-sql';

/** Columna de cliente cualificada para el filtro de cartera (subconsultas correlacionadas). */
const QUOTE_CLIENT_COLUMN = sql.raw('presupuestos.cliente_id');

/** Factura generada desde el presupuesto (índice único `uq_facturas_presupuesto_origen`). */
const convertida = alias(facturas, 'factura_convertida');

export function toQuoteRecord(row: PresupuestoRow): QuoteRecord {
  return { ...row, fechaCreacion: row.fechaCreacion as BusinessDate, fechaValidez: row.fechaValidez as BusinessDate };
}

/**
 * Repositorio D1 de presupuestos. La numeración `PRE-{anio}-{000001}` se asigna en el mismo lote que el alta
 * (incremento de la serie PRESUPUESTO + inserción condicionada), y la conversión a factura es atómica y única
 * (índice único sobre `facturas.presupuesto_origen_id`), dejando el presupuesto original intacto (RB-34).
 */
export class QuoteRepository implements IQuoteRepository {
  constructor(private readonly db: AppDatabase) {}

  private viewQuery() {
    return this.db
      .select({
        q: getTableColumns(presupuestos),
        clienteNombre: clientes.nombre,
        assignedUserId: asignacionesClientes.usuarioId,
        categoriaNombre: categoriasFactura.nombre,
        centroCosteNombre: centrosCoste.nombre,
        facturaConvertidaId: convertida.id,
        facturaConvertidaNumero: convertida.numeroFactura,
        facturaConvertidaEstado: convertida.estado,
      })
      .from(presupuestos)
      .innerJoin(clientes, eq(clientes.id, presupuestos.clienteId))
      .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, presupuestos.clienteId))
      .leftJoin(categoriasFactura, eq(categoriasFactura.id, presupuestos.categoriaFacturaId))
      .leftJoin(centrosCoste, eq(centrosCoste.id, presupuestos.centroCosteId))
      .leftJoin(convertida, eq(convertida.presupuestoOrigenId, presupuestos.id));
  }

  private toView(row: Awaited<ReturnType<ReturnType<QuoteRepository['viewQuery']>['all']>>[number]): QuoteView {
    return {
      ...toQuoteRecord(row.q),
      clienteNombre: row.clienteNombre,
      assignedUserId: row.assignedUserId,
      categoriaNombre: row.categoriaNombre,
      centroCosteNombre: row.centroCosteNombre,
      facturaConvertidaId: row.facturaConvertidaId,
      facturaConvertidaNumero: row.facturaConvertidaNumero,
      facturaConvertidaEstado: row.facturaConvertidaEstado,
    };
  }

  async list(filter: QuoteListFilter, scope: AccessScopeFilter): Promise<{ items: QuoteView[]; total: number }> {
    const conditions: SQL[] = [];
    const scopeCondition = clientScopeCondition(scope, QUOTE_CLIENT_COLUMN);
    if (scopeCondition) conditions.push(scopeCondition);
    if (filter.clienteId !== undefined) conditions.push(eq(presupuestos.clienteId, filter.clienteId));
    if (filter.estado !== undefined) conditions.push(eq(presupuestos.estado, filter.estado));
    if (filter.divisa !== undefined) conditions.push(eq(presupuestos.divisa, filter.divisa));
    if (filter.fechaDesde !== undefined) conditions.push(gte(presupuestos.fechaCreacion, filter.fechaDesde));
    if (filter.fechaHasta !== undefined) conditions.push(lte(presupuestos.fechaCreacion, filter.fechaHasta));
    if (filter.search !== undefined) {
      const pattern = likePattern(filter.search);
      const search = or(
        sql`lower(${presupuestos.numeroPresupuesto}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'`,
      );
      if (search) conditions.push(search);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [rows, totals] = await Promise.all([
      this.viewQuery()
        .where(where)
        .orderBy(desc(presupuestos.fechaCreacion), desc(presupuestos.numeroPresupuesto))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db
        .select({ total: count() })
        .from(presupuestos)
        .innerJoin(clientes, eq(clientes.id, presupuestos.clienteId))
        .where(where),
    ]);
    return { items: rows.map((row) => this.toView(row)), total: totals[0]?.total ?? 0 };
  }

  async findView(id: string): Promise<QuoteView | null> {
    const row = await this.viewQuery().where(eq(presupuestos.id, id)).get();
    return row ? this.toView(row) : null;
  }

  findLines(quoteId: string): Promise<LineRecord[]> {
    return findLinesBy(this.db, 'presupuesto', quoteId);
  }

  async insertWithNumber(command: CreateQuoteCommand): Promise<{ ok: true } | { ok: false; reason: 'SERIES_UNAVAILABLE' }> {
    const q = command.quote;
    const serieActiva = sql`EXISTS (SELECT 1 FROM series_numeracion s WHERE s.id = ${q.serieNumeracionId} AND s.activa = 1 AND s.tipo_documento = 'PRESUPUESTO')`;
    const statements: D1PreparedStatement[] = [
      toD1Statement(
        this.db,
        sql`UPDATE series_numeracion SET ultimo_numero = ultimo_numero + 1, updated_at = ${q.createdAt}
            WHERE id = ${q.serieNumeracionId} AND activa = 1 AND tipo_documento = 'PRESUPUESTO'`,
      ),
      toD1Statement(
        this.db,
        sql`
        INSERT INTO presupuestos
          (id, serie_numeracion_id, numero_presupuesto, cliente_id, categoria_factura_id, centro_coste_id, fecha_creacion,
           fecha_validez, estado, divisa, subtotal_bruto_cents, total_descuento_cents, base_imponible_cents,
           total_impuestos_cents, importe_total_cents, notas, evidencia_aceptacion, motivo_rechazo, fecha_envio,
           fecha_resolucion, resuelto_por_usuario_id, creado_por_usuario_id, version, created_at, updated_at)
        SELECT ${q.id}, ${q.serieNumeracionId},
               (SELECT s.prefijo || '-' || s.anio || '-' || printf('%06d', s.ultimo_numero) FROM series_numeracion s WHERE s.id = ${q.serieNumeracionId}),
               ${q.clienteId}, ${q.categoriaFacturaId}, ${q.centroCosteId}, ${q.fechaCreacion}, ${q.fechaValidez}, ${q.estado},
               ${q.divisa}, ${q.subtotalBrutoCents}, ${q.totalDescuentoCents}, ${q.baseImponibleCents}, ${q.totalImpuestosCents},
               ${q.importeTotalCents}, ${q.notas}, NULL, NULL, NULL, NULL, NULL, ${q.creadoPorUsuarioId}, ${q.version},
               ${q.createdAt}, ${q.updatedAt}
        WHERE ${serieActiva}`,
      ),
    ];
    const inserted = sql`EXISTS (SELECT 1 FROM presupuestos gp WHERE gp.id = ${q.id})`;
    for (const line of command.lines) statements.push(guardedLineInsert(this.db, line, inserted));
    const results = await this.db.$client.batch(statements);
    return (results[1]?.meta.changes ?? 0) === 1 ? { ok: true } : { ok: false, reason: 'SERIES_UNAVAILABLE' };
  }

  async updateDraft(
    id: string,
    expectedVersion: number,
    changes: QuoteHeaderChanges,
    lines: readonly LineRecord[] | null,
    now: string,
  ): Promise<QuoteRecord | null> {
    const guard = sql`EXISTS (SELECT 1 FROM presupuestos gp WHERE gp.id = ${id} AND gp.version = ${expectedVersion} AND gp.estado = 'BORRADOR')`;
    const statements: D1PreparedStatement[] = [];
    if (lines !== null) {
      statements.push(toD1Statement(this.db, this.db.delete(lineasFactura).where(and(eq(lineasFactura.presupuestoId, id), guard))));
      for (const line of lines) statements.push(guardedLineInsert(this.db, line, guard));
    }
    statements.push(
      toD1Statement(
        this.db,
        this.db
          .update(presupuestos)
          .set({ ...changes, version: sql`${presupuestos.version} + 1`, updatedAt: now })
          .where(and(eq(presupuestos.id, id), eq(presupuestos.version, expectedVersion), eq(presupuestos.estado, 'BORRADOR'))),
      ),
    );
    const results = await this.db.$client.batch(statements);
    if ((results[results.length - 1]?.meta.changes ?? 0) !== 1) return null;
    const row = await this.db.select().from(presupuestos).where(eq(presupuestos.id, id)).get();
    return row ? toQuoteRecord(row) : null;
  }

  async transition(
    id: string,
    expectedVersion: number,
    fromEstado: EstadoPresupuesto,
    changes: QuoteTransitionChanges,
    now: string,
  ): Promise<QuoteRecord | null> {
    const row = await this.db
      .update(presupuestos)
      .set({ ...changes, version: sql`${presupuestos.version} + 1`, updatedAt: now })
      .where(and(eq(presupuestos.id, id), eq(presupuestos.version, expectedVersion), eq(presupuestos.estado, fromEstado)))
      .returning()
      .get();
    return row ? toQuoteRecord(row) : null;
  }

  async convertToInvoice(command: ConvertQuoteCommand): Promise<{ ok: true } | { ok: false; reason: 'ALREADY_CONVERTED' }> {
    const accepted = sql`EXISTS (SELECT 1 FROM presupuestos gp WHERE gp.id = ${command.quoteId} AND gp.estado = 'ACEPTADO')`;
    const statements: D1PreparedStatement[] = [toD1Statement(this.db, this.db.insert(facturas).values(toInvoiceValues(command.invoice)))];
    const created = sql`EXISTS (SELECT 1 FROM facturas gf WHERE gf.id = ${command.invoice.id} AND gf.presupuesto_origen_id = ${command.quoteId}) AND ${accepted}`;
    for (const line of command.lines) statements.push(guardedLineInsert(this.db, line, created));
    if (command.idempotency !== null) statements.push(guardedIdempotencyInsert(this.db, command.idempotency, created));
    try {
      await this.db.$client.batch(statements);
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'ALREADY_CONVERTED' };
      throw error;
    }
  }
}
