import { and, asc, count, desc, eq, getTableColumns, inArray, or, sql, type SQL } from 'drizzle-orm';
import type {
  ApproveAndEmitCreditNoteCommand,
  CreditNoteLineRecord,
  CreditNoteRecord,
  CreditNotesListFilter,
  CreditNoteView,
  ICreditNoteRepository,
  InvoiceCreditNoteAggregation,
} from '../../../application/billing/ports';
import type { AccessScopeFilter } from '../../../application/clients/ports';
import type { BusinessDate } from '../../../shared/datetime';
import type { AppDatabase } from '../client';
import {
  clientes,
  documentos,
  facturas,
  facturasRectificativas,
  lineasRectificativa,
  type FacturaRectificativaRow,
  type LineaRectificativaRow,
} from '../schema';
import { guardedIdempotencyInsert } from './invoice-repository';
import { clientScopeCondition, isUniqueViolation, likePattern, toD1Statement } from './scope-sql';

const CREDIT_NOTE_CLIENT_COLUMN = sql.raw('facturas_rectificativas.cliente_id');

function toCreditNoteRecord(row: FacturaRectificativaRow): CreditNoteRecord {
  return {
    ...row,
    fechaEmision: row.fechaEmision as BusinessDate | null,
  };
}

function toLineRecord(row: LineaRectificativaRow): CreditNoteLineRecord {
  return { ...row };
}

/**
 * Repositorio D1 de `facturas_rectificativas` y `lineas_rectificativa` (FR-87, RB-07, RB-14, RB-15, RB-22).
 * La aprobación y emisión se ejecuta en un único `db.$client.batch()` atómico (serie `RECTIFICATIVA` +
 * transición de la rectificativa + recálculo de saldo/estado de la factura original + clave de idempotencia).
 */
export class CreditNoteRepository implements ICreditNoteRepository {
  constructor(private readonly db: AppDatabase) {}

  private viewQuery() {
    return this.db
      .select({
        r: getTableColumns(facturasRectificativas),
        facturaOriginalNumero: facturas.numeroFactura,
        facturaOriginalFechaEmision: facturas.fechaEmision,
        clienteNombre: clientes.nombre,
        clienteEstado: clientes.estado,
        pdfDocumentId: documentos.id,
      })
      .from(facturasRectificativas)
      .innerJoin(facturas, eq(facturas.id, facturasRectificativas.facturaOriginalId))
      .innerJoin(clientes, eq(clientes.id, facturasRectificativas.clienteId))
      .leftJoin(
        documentos,
        and(eq(documentos.entidadId, facturasRectificativas.id), eq(documentos.tipoDocumento, 'RECTIFICATIVA_PDF')),
      );
  }

  private toView(row: Awaited<ReturnType<ReturnType<CreditNoteRepository['viewQuery']>['all']>>[number]): CreditNoteView {
    return {
      ...toCreditNoteRecord(row.r),
      facturaOriginalNumero: row.facturaOriginalNumero,
      facturaOriginalFechaEmision: row.facturaOriginalFechaEmision as BusinessDate | null,
      clienteNombre: row.clienteNombre,
      clienteEstado: row.clienteEstado,
      pdfDocumentId: row.pdfDocumentId,
    };
  }

  async list(filter: CreditNotesListFilter, scope: AccessScopeFilter): Promise<{ items: CreditNoteView[]; total: number }> {
    const conditions: SQL[] = [];
    const scopeCondition = clientScopeCondition(scope, CREDIT_NOTE_CLIENT_COLUMN);
    if (scopeCondition) conditions.push(scopeCondition);
    if (filter.estado !== undefined) conditions.push(eq(facturasRectificativas.estado, filter.estado));
    if (filter.clienteId !== undefined) conditions.push(eq(facturasRectificativas.clienteId, filter.clienteId));
    if (filter.facturaOriginalId !== undefined) conditions.push(eq(facturasRectificativas.facturaOriginalId, filter.facturaOriginalId));
    if (filter.q !== undefined && filter.q.length > 0) {
      const pattern = likePattern(filter.q);
      const search = or(
        sql`lower(coalesce(${facturasRectificativas.numeroRectificativa}, '')) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(coalesce(${facturas.numeroFactura}, '')) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${facturasRectificativas.motivo}) LIKE ${pattern} ESCAPE '\\'`,
      );
      if (search) conditions.push(search);
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [rows, totals] = await Promise.all([
      this.viewQuery()
        .where(where)
        .orderBy(desc(facturasRectificativas.createdAt), desc(facturasRectificativas.id))
        .limit(filter.limit)
        .offset(filter.offset),
      this.db
        .select({ total: count() })
        .from(facturasRectificativas)
        .innerJoin(facturas, eq(facturas.id, facturasRectificativas.facturaOriginalId))
        .innerJoin(clientes, eq(clientes.id, facturasRectificativas.clienteId))
        .where(where),
    ]);
    return { items: rows.map((row) => this.toView(row)), total: totals[0]?.total ?? 0 };
  }

  async listByInvoice(invoiceId: string): Promise<CreditNoteView[]> {
    const rows = await this.viewQuery()
      .where(eq(facturasRectificativas.facturaOriginalId, invoiceId))
      .orderBy(desc(facturasRectificativas.createdAt), desc(facturasRectificativas.id));
    return rows.map((row) => this.toView(row));
  }

  async findView(id: string): Promise<CreditNoteView | null> {
    const row = await this.viewQuery().where(eq(facturasRectificativas.id, id)).get();
    return row ? this.toView(row) : null;
  }

  async findLines(creditNoteId: string): Promise<CreditNoteLineRecord[]> {
    const rows = await this.db
      .select()
      .from(lineasRectificativa)
      .where(eq(lineasRectificativa.rectificativaId, creditNoteId))
      .orderBy(asc(lineasRectificativa.orden));
    return rows.map(toLineRecord);
  }

  async findLinesByCreditNoteIds(ids: readonly string[]): Promise<Map<string, CreditNoteLineRecord[]>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.db
      .select()
      .from(lineasRectificativa)
      .where(inArray(lineasRectificativa.rectificativaId, unique))
      .orderBy(asc(lineasRectificativa.orden));
    const map = new Map<string, CreditNoteLineRecord[]>();
    for (const row of rows) {
      const list = map.get(row.rectificativaId) ?? [];
      list.push(toLineRecord(row));
      map.set(row.rectificativaId, list);
    }
    return map;
  }

  async aggregateEmittedByInvoice(invoiceId: string): Promise<InvoiceCreditNoteAggregation> {
    const row = await this.db
      .select({
        totalRectificadoCents: sql<number>`COALESCE(SUM(${facturasRectificativas.importeRectificacionCents}), 0)`,
        saldoFavorClienteCents: sql<number>`COALESCE(SUM(${facturasRectificativas.saldoFavorClienteCents}), 0)`,
      })
      .from(facturasRectificativas)
      .where(and(eq(facturasRectificativas.facturaOriginalId, invoiceId), eq(facturasRectificativas.estado, 'EMITIDA')))
      .get();
    return {
      totalRectificadoCents: Number(row?.totalRectificadoCents ?? 0),
      saldoFavorClienteCents: Number(row?.saldoFavorClienteCents ?? 0),
    };
  }

  async insert(record: CreditNoteRecord, lines: readonly CreditNoteLineRecord[]): Promise<void> {
    const statements: D1PreparedStatement[] = [toD1Statement(this.db, this.db.insert(facturasRectificativas).values(record))];
    for (const line of lines) {
      statements.push(toD1Statement(this.db, this.db.insert(lineasRectificativa).values(line)));
    }
    await this.db.$client.batch(statements);
  }

  /**
   * Emisión atómica en un único `db.$client.batch()`:
   * 1. Incrementa `series_numeracion.ultimo_numero` solo si la rectificativa y la factura siguen en la versión/estado esperados;
   * 2. Actualiza `facturas_rectificativas` a `EMITIDA` con el número oficial y el impacto congelado;
   * 3. Actualiza `facturas` (`saldo_pendiente_cents`, y `estado = 'RECTIFICADA'` si se rectificó el 100 %);
   * 4. Reserva la clave de idempotencia si fue proporcionada.
   */
  async approveAndEmitAtomically(c: ApproveAndEmitCreditNoteCommand): Promise<boolean> {
    const canEmit = sql`EXISTS (
      SELECT 1 FROM facturas_rectificativas gr
      INNER JOIN facturas gf ON gf.id = gr.factura_original_id
      WHERE gr.id = ${c.creditNoteId}
        AND gr.version = ${c.expectedVersion}
        AND gr.estado = 'PENDIENTE_APROBACION'
        AND gr.numero_rectificativa IS NULL
        AND gf.id = ${c.invoiceId}
        AND gf.version = ${c.expectedInvoiceVersion}
        AND gf.estado IN ('EMITIDA', 'VENCIDA', 'PAGADA')
        AND COALESCE((
          SELECT SUM(em.importe_rectificacion_cents)
          FROM facturas_rectificativas em
          WHERE em.factura_original_id = gf.id AND em.estado = 'EMITIDA'
        ), 0) + gr.importe_rectificacion_cents <= gf.importe_total_cents
    )`;

    const statements: D1PreparedStatement[] = [
      toD1Statement(
        this.db,
        sql`UPDATE series_numeracion
            SET ultimo_numero = ultimo_numero + 1, updated_at = ${c.now}
            WHERE id = ${c.serieId} AND tipo_documento = 'RECTIFICATIVA' AND activa = 1 AND ${canEmit}`,
      ),
      toD1Statement(
        this.db,
        sql`UPDATE facturas_rectificativas
            SET estado = 'EMITIDA',
                serie_numeracion_id = ${c.serieId},
                numero_rectificativa = (SELECT s.prefijo || '-' || s.anio || '-' || printf('%06d', s.ultimo_numero) FROM series_numeracion s WHERE s.id = ${c.serieId}),
                fecha_emision = ${c.fechaEmision},
                datos_fiscales_emision = ${c.datosFiscalesEmision},
                saldo_factura_antes_cents = ${c.saldoFacturaAntesCents},
                saldo_factura_despues_cents = ${c.saldoFacturaDespuesCents},
                saldo_favor_cliente_cents = ${c.saldoFavorClienteCents},
                resuelto_por_usuario_id = ${c.resueltoPorUsuarioId},
                resuelto_en = ${c.now},
                comentarios_resolucion = ${c.comentariosResolucion},
                emitida_en = ${c.now},
                version = version + 1,
                updated_at = ${c.now}
            WHERE id = ${c.creditNoteId}
              AND version = ${c.expectedVersion}
              AND estado = 'PENDIENTE_APROBACION'
              AND numero_rectificativa IS NULL
              AND EXISTS (SELECT 1 FROM series_numeracion s WHERE s.id = ${c.serieId} AND s.tipo_documento = 'RECTIFICATIVA' AND s.activa = 1)
              AND EXISTS (
                SELECT 1 FROM facturas gf
                WHERE gf.id = ${c.invoiceId}
                  AND gf.version = ${c.expectedInvoiceVersion}
                  AND gf.estado IN ('EMITIDA', 'VENCIDA', 'PAGADA')
              )`,
      ),
      c.transicionaARectificada
        ? toD1Statement(
            this.db,
            sql`UPDATE facturas
                SET estado = 'RECTIFICADA',
                    saldo_pendiente_cents = 0,
                    motivo_estado = ${`Rectificativa ${c.creditNoteId}`},
                    version = version + 1,
                    updated_at = ${c.now}
                WHERE id = ${c.invoiceId}
                  AND version = ${c.expectedInvoiceVersion}
                  AND changes() = 1`,
          )
        : toD1Statement(
            this.db,
            sql`UPDATE facturas
                SET saldo_pendiente_cents = ${c.saldoFacturaDespuesCents},
                    version = version + 1,
                    updated_at = ${c.now}
                WHERE id = ${c.invoiceId}
                  AND version = ${c.expectedInvoiceVersion}
                  AND changes() = 1`,
          ),
    ];

    if (c.idempotency !== null) {
      statements.push(
        guardedIdempotencyInsert(
          this.db,
          c.idempotency,
          sql`changes() = 1 AND EXISTS (
            SELECT 1 FROM facturas_rectificativas gr
            WHERE gr.id = ${c.creditNoteId}
              AND gr.version = ${c.expectedVersion + 1}
              AND gr.estado = 'EMITIDA'
              AND gr.numero_rectificativa IS NOT NULL
          )`,
        ),
      );
    }

    try {
      const results = await this.db.$client.batch(statements);
      return (results[1]?.meta.changes ?? 0) === 1 && (results[2]?.meta.changes ?? 0) === 1;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async reject(
    id: string,
    expectedVersion: number,
    resueltoPorUsuarioId: string,
    comentarios: string,
    now: string,
  ): Promise<CreditNoteRecord | null> {
    const row = await this.db
      .update(facturasRectificativas)
      .set({
        estado: 'RECHAZADA',
        resueltoPorUsuarioId,
        resueltoEn: now,
        comentariosResolucion: comentarios,
        version: sql`${facturasRectificativas.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(facturasRectificativas.id, id),
          eq(facturasRectificativas.version, expectedVersion),
          eq(facturasRectificativas.estado, 'PENDIENTE_APROBACION'),
        ),
      )
      .returning()
      .get();
    return row ? toCreditNoteRecord(row) : null;
  }

  async setRutaPdfOnce(creditNoteId: string, rutaPdf: string, now: string): Promise<boolean> {
    const row = await this.db
      .update(facturasRectificativas)
      .set({ rutaPdf, updatedAt: now })
      .where(and(eq(facturasRectificativas.id, creditNoteId), sql`${facturasRectificativas.rutaPdf} IS NULL`))
      .returning({ id: facturasRectificativas.id })
      .get();
    return row !== undefined;
  }
}
