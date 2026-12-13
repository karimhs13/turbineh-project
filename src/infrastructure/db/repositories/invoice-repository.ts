import { and, count, desc, eq, getTableColumns, gte, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AccessScopeFilter, UserRef } from '../../../application/clients/ports';
import {
  IDEMPOTENCY_PENDING_BODY,
  type CreditNoteApprovalFactsRecord,
  type EmitInvoiceCommand,
  type IBillingScopeResolver,
  type IdempotencyReservation,
  type IInvoiceRepository,
  type InvoiceApprovalFactsRecord,
  type InvoiceDraftChanges,
  type InvoiceListFilter,
  type InvoiceRecord,
  type InvoiceTransitionChanges,
  type InvoiceView,
  type LineRecord,
} from '../../../application/billing/ports';
import type { IInvoiceDeliveryStatusStore } from '../../../application/communications/ports';
import type { EstadoEntrega, EstadoFactura } from '../../../domain/billing/factura-state';
import type { BusinessDate } from '../../../shared/datetime';
import type { AppDatabase } from '../client';
import {
  asignacionesClientes,
  categoriasFactura,
  centrosCoste,
  clientes,
  facturas,
  facturasRectificativas,
  lineasFactura,
  presupuestos,
  usuarios,
  type FacturaRow,
} from '../schema';
import { findLinesBy, guardedLineInsert } from './document-lines-sql';
import { clientScopeCondition, isUniqueViolation, likePattern, toBool, toD1Statement, toInt } from './scope-sql';

/** Columna de cliente cualificada para el filtro de cartera (subconsultas correlacionadas). */
const INVOICE_CLIENT_COLUMN = sql.raw('facturas.cliente_id');

function parseMotivos(json: string | null): string[] {
  if (json === null) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((m): m is string => typeof m === 'string') : [];
  } catch {
    return [];
  }
}

export function toInvoiceRecord(row: FacturaRow): InvoiceRecord {
  const { motivosAprobacionJson, ...rest } = row;
  return {
    ...rest,
    fechaEmision: row.fechaEmision as BusinessDate | null,
    fechaVencimiento: row.fechaVencimiento as BusinessDate,
    periodoFacturado: row.periodoFacturado as BusinessDate | null,
    fechaVencimientoPersonalizada: toBool(row.fechaVencimientoPersonalizada),
    requiereAprobacion: toBool(row.requiereAprobacion),
    motivosAprobacion: parseMotivos(motivosAprobacionJson),
  };
}

/** Registro de dominio → valores de inserción Drizzle (booleanos a 0/1 y motivos a JSON). */
export function toInvoiceValues(record: InvoiceRecord) {
  const { motivosAprobacion, ...rest } = record;
  return {
    ...rest,
    fechaVencimientoPersonalizada: toInt(record.fechaVencimientoPersonalizada),
    requiereAprobacion: toInt(record.requiereAprobacion),
    motivosAprobacionJson: JSON.stringify(motivosAprobacion),
  };
}

function toDraftChangeValues(changes: InvoiceDraftChanges) {
  const { motivosAprobacion, fechaVencimientoPersonalizada, requiereAprobacion, ...rest } = changes;
  return {
    ...rest,
    ...(motivosAprobacion === undefined ? {} : { motivosAprobacionJson: JSON.stringify(motivosAprobacion) }),
    ...(fechaVencimientoPersonalizada === undefined ? {} : { fechaVencimientoPersonalizada: toInt(fechaVencimientoPersonalizada) }),
    ...(requiereAprobacion === undefined ? {} : { requiereAprobacion: toInt(requiereAprobacion) }),
  };
}

/** Reserva condicionada de la clave de idempotencia en el mismo lote atómico (NFR-24). */
export function guardedIdempotencyInsert(db: AppDatabase, r: IdempotencyReservation, guard: SQL): D1PreparedStatement {
  return toD1Statement(
    db,
    sql`
    INSERT INTO idempotency_keys
      (clave, operacion, usuario_id, request_hash, status_code, response_body, entidad_id, created_at, expires_at)
    SELECT ${r.clave}, ${r.operacion}, ${r.usuarioId}, ${r.requestHash}, ${r.statusCode}, ${IDEMPOTENCY_PENDING_BODY}, ${r.entidadId},
           ${r.createdAt}, ${r.expiresAt}
    WHERE ${guard}`,
  );
}

/**
 * Repositorio D1 de facturas. El alcance de cartera se aplica con `clientScopeCondition()`, toda escritura usa
 * concurrencia optimista (`version`) y la emisión asigna el número oficial en un único `db.$client.batch()`
 * (incremento de serie + transición + snapshot + clave de idempotencia) sin saltos ni duplicados.
 */
export class InvoiceRepository implements IInvoiceRepository, IBillingScopeResolver, IInvoiceDeliveryStatusStore {
  constructor(private readonly db: AppDatabase) {}

  private viewQuery() {
    return this.db
      .select({
        f: getTableColumns(facturas),
        clienteNombre: clientes.nombre,
        clienteSector: clientes.sector,
        clienteEstado: clientes.estado,
        assignedUserId: asignacionesClientes.usuarioId,
        presupuestoNumero: presupuestos.numeroPresupuesto,
        categoriaNombreActual: categoriasFactura.nombre,
        centroCosteNombreActual: centrosCoste.nombre,
      })
      .from(facturas)
      .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
      .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, facturas.clienteId))
      .leftJoin(presupuestos, eq(presupuestos.id, facturas.presupuestoOrigenId))
      .leftJoin(categoriasFactura, eq(categoriasFactura.id, facturas.categoriaFacturaId))
      .leftJoin(centrosCoste, eq(centrosCoste.id, facturas.centroCosteId));
  }

  private toView(row: Awaited<ReturnType<ReturnType<InvoiceRepository['viewQuery']>['all']>>[number]): InvoiceView {
    return {
      ...toInvoiceRecord(row.f),
      clienteNombre: row.clienteNombre,
      clienteSector: row.clienteSector,
      clienteEstado: row.clienteEstado,
      assignedUserId: row.assignedUserId,
      presupuestoNumero: row.presupuestoNumero,
      categoriaNombreActual: row.categoriaNombreActual,
      centroCosteNombreActual: row.centroCosteNombreActual,
    };
  }

  async list(filter: InvoiceListFilter, scope: AccessScopeFilter): Promise<{ items: InvoiceView[]; total: number }> {
    const conditions: SQL[] = [];
    const scopeCondition = clientScopeCondition(scope, INVOICE_CLIENT_COLUMN);
    if (scopeCondition) conditions.push(scopeCondition);
    if (filter.clienteId !== undefined) conditions.push(eq(facturas.clienteId, filter.clienteId));
    if (filter.estado !== undefined) conditions.push(eq(facturas.estado, filter.estado));
    if (filter.estadoEntrega !== undefined) conditions.push(eq(facturas.estadoEntrega, filter.estadoEntrega));
    if (filter.tipo !== undefined) conditions.push(eq(facturas.tipo, filter.tipo));
    if (filter.sector !== undefined) conditions.push(sql`lower(${clientes.sector}) = ${filter.sector.toLowerCase()}`);
    if (filter.categoriaId !== undefined) conditions.push(eq(facturas.categoriaFacturaId, filter.categoriaId));
    if (filter.divisa !== undefined) conditions.push(eq(facturas.divisa, filter.divisa));
    if (filter.fechaEmisionDesde !== undefined) conditions.push(gte(facturas.fechaEmision, filter.fechaEmisionDesde));
    if (filter.fechaEmisionHasta !== undefined) conditions.push(lte(facturas.fechaEmision, filter.fechaEmisionHasta));
    if (filter.soloPendientesAprobacion === true) conditions.push(eq(facturas.estado, 'PENDIENTE_APROBACION'));
    if (filter.search !== undefined) {
      const pattern = likePattern(filter.search);
      const search = or(
        sql`lower(coalesce(${facturas.numeroFactura}, '')) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'`,
      );
      if (search) conditions.push(search);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [rows, totals] = await Promise.all([
      this.viewQuery()
        .where(where)
        .orderBy(desc(facturas.createdAt), desc(facturas.id))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db
        .select({ total: count() })
        .from(facturas)
        .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
        .where(where),
    ]);
    return { items: rows.map((row) => this.toView(row)), total: totals[0]?.total ?? 0 };
  }

  async findView(id: string): Promise<InvoiceView | null> {
    const row = await this.viewQuery().where(eq(facturas.id, id)).get();
    return row ? this.toView(row) : null;
  }

  findLines(invoiceId: string): Promise<LineRecord[]> {
    return findLinesBy(this.db, 'factura', invoiceId);
  }

  async insert(record: InvoiceRecord, lines: readonly LineRecord[]): Promise<void> {
    const statements: D1PreparedStatement[] = [toD1Statement(this.db, this.db.insert(facturas).values(toInvoiceValues(record)))];
    for (const line of lines) {
      statements.push(toD1Statement(this.db, this.db.insert(lineasFactura).values(line)));
    }
    await this.db.$client.batch(statements);
  }

  async updateDraft(
    id: string,
    expectedVersion: number,
    changes: InvoiceDraftChanges,
    lines: readonly LineRecord[] | null,
    now: string,
  ): Promise<InvoiceRecord | null> {
    const guard = sql`EXISTS (SELECT 1 FROM facturas gf WHERE gf.id = ${id} AND gf.version = ${expectedVersion} AND gf.estado = 'BORRADOR' AND gf.numero_factura IS NULL)`;
    const statements: D1PreparedStatement[] = [];
    if (lines !== null) {
      statements.push(toD1Statement(this.db, this.db.delete(lineasFactura).where(and(eq(lineasFactura.facturaId, id), guard))));
      for (const line of lines) statements.push(guardedLineInsert(this.db, line, guard));
    }
    statements.push(
      toD1Statement(
        this.db,
        this.db
          .update(facturas)
          .set({ ...toDraftChangeValues(changes), version: sql`${facturas.version} + 1`, updatedAt: now })
          .where(and(eq(facturas.id, id), eq(facturas.version, expectedVersion), eq(facturas.estado, 'BORRADOR'))),
      ),
    );
    const results = await this.db.$client.batch(statements);
    if ((results[results.length - 1]?.meta.changes ?? 0) !== 1) return null;
    const row = await this.db.select().from(facturas).where(eq(facturas.id, id)).get();
    return row ? toInvoiceRecord(row) : null;
  }

  async transition(
    id: string,
    expectedVersion: number,
    fromEstado: EstadoFactura,
    changes: InvoiceTransitionChanges,
    now: string,
  ): Promise<InvoiceRecord | null> {
    const row = await this.db
      .update(facturas)
      .set({ ...changes, version: sql`${facturas.version} + 1`, updatedAt: now })
      .where(and(eq(facturas.id, id), eq(facturas.version, expectedVersion), eq(facturas.estado, fromEstado)))
      .returning()
      .get();
    return row ? toInvoiceRecord(row) : null;
  }

  async deleteDraft(id: string): Promise<boolean> {
    const guard = sql`EXISTS (SELECT 1 FROM facturas gf WHERE gf.id = ${id} AND gf.estado = 'BORRADOR' AND gf.numero_factura IS NULL)`;
    const results = await this.db.$client.batch([
      toD1Statement(this.db, this.db.delete(lineasFactura).where(and(eq(lineasFactura.facturaId, id), guard))),
      toD1Statement(
        this.db,
        this.db.delete(facturas).where(and(eq(facturas.id, id), eq(facturas.estado, 'BORRADOR'), sql`${facturas.numeroFactura} IS NULL`)),
      ),
    ]);
    return (results[1]?.meta.changes ?? 0) === 1;
  }

  async findRecurringBySubscriptionPeriod(
    suscripcionId: string,
    periodoFacturado: BusinessDate,
  ): Promise<{ id: string; estado: EstadoFactura; numeroFactura: string | null } | null> {
    const row = await this.db
      .select({ id: facturas.id, estado: facturas.estado, numeroFactura: facturas.numeroFactura })
      .from(facturas)
      .where(
        and(
          eq(facturas.tipo, 'RECURRENTE'),
          eq(facturas.suscripcionId, suscripcionId),
          eq(facturas.periodoFacturado, periodoFacturado),
          sql`${facturas.estado} != 'ANULADA'`,
        ),
      )
      .get();
    return row ?? null;
  }

  /**
   * Emisión atómica (FR-51, NFR-34, RB-12, RB-14): un único lote D1 que
   *  1. incrementa `series_numeracion.ultimo_numero` solo si la factura sigue emitible con la versión esperada;
   *  2. asigna el número leído de la serie recién incrementada, congela snapshots y pasa a EMITIDA;
   *  3. reserva la clave de idempotencia si la emisión se aplicó.
   * Si la versión/estado no coincide, ninguna sentencia modifica nada (cero saltos en la serie).
   */
  async emitAtomically(c: EmitInvoiceCommand): Promise<boolean> {
    const emittable = sql`EXISTS (SELECT 1 FROM facturas gf WHERE gf.id = ${c.invoiceId} AND gf.version = ${c.expectedVersion} AND gf.estado IN ('BORRADOR', 'LISTA_PARA_EMITIR') AND gf.numero_factura IS NULL)`;
    const statements: D1PreparedStatement[] = [
      toD1Statement(
        this.db,
        sql`UPDATE series_numeracion
            SET ultimo_numero = ultimo_numero + 1, updated_at = ${c.now}
            WHERE id = ${c.serieId} AND activa = 1 AND ${emittable}`,
      ),
      toD1Statement(
        this.db,
        sql`UPDATE facturas
            SET estado = 'EMITIDA',
                serie_numeracion_id = ${c.serieId},
                numero_factura = (SELECT s.prefijo || '-' || s.anio || '-' || printf('%06d', s.ultimo_numero) FROM series_numeracion s WHERE s.id = ${c.serieId}),
                fecha_emision = ${c.fechaEmision},
                datos_fiscales_emision = ${c.datosFiscalesEmision},
                categoria_nombre_snapshot = ${c.categoriaNombreSnapshot},
                centro_coste_nombre_snapshot = ${c.centroCosteNombreSnapshot},
                tasa_cambio_historica_id = ${c.tasaCambioHistoricaId},
                tasa_cambio_micros_snapshot = ${c.tasaCambioMicrosSnapshot},
                moneda_base_snapshot = ${c.monedaBaseSnapshot},
                importe_total_moneda_base_cents = ${c.importeTotalMonedaBaseCents},
                saldo_pendiente_cents = importe_total_cents,
                estado_entrega = 'PENDIENTE',
                motivo_estado = NULL,
                emitida_en = ${c.now},
                emitida_por_usuario_id = ${c.emitidaPorUsuarioId},
                version = version + 1,
                updated_at = ${c.now}
            WHERE id = ${c.invoiceId}
              AND version = ${c.expectedVersion}
              AND estado IN ('BORRADOR', 'LISTA_PARA_EMITIR')
              AND numero_factura IS NULL
              AND EXISTS (SELECT 1 FROM series_numeracion s WHERE s.id = ${c.serieId} AND s.activa = 1)`,
      ),
    ];
    if (c.idempotency !== null) {
      // `changes() = 1`: la sentencia inmediatamente anterior del lote (la emisión) se aplicó en ESTA petición;
      // evita reservar la clave si otra petición concurrente emitió primero (incluso en el mismo milisegundo).
      statements.push(
        guardedIdempotencyInsert(
          this.db,
          c.idempotency,
          sql`changes() = 1 AND EXISTS (SELECT 1 FROM facturas gf WHERE gf.id = ${c.invoiceId} AND gf.version = ${c.expectedVersion + 1} AND gf.emitida_en = ${c.now} AND gf.numero_factura IS NOT NULL)`,
        ),
      );
    }
    try {
      const results = await this.db.$client.batch(statements);
      return (results[1]?.meta.changes ?? 0) === 1;
    } catch (error) {
      // Colisión concurrente de `Idempotency-Key` en otro documento: el lote entero se revierte sin saltar serie.
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async setRutaPdfOnce(invoiceId: string, rutaPdf: string, now: string): Promise<boolean> {
    const row = await this.db
      .update(facturas)
      .set({ rutaPdf, updatedAt: now })
      .where(and(eq(facturas.id, invoiceId), sql`${facturas.rutaPdf} IS NULL`))
      .returning({ id: facturas.id })
      .get();
    return row !== undefined;
  }

  async findInvoiceStatusFacts(invoiceId: string): Promise<{
    id: string;
    estado: string;
    estadoEntrega: EstadoEntrega;
    numeroFactura: string | null;
    fechaEmision: BusinessDate | null;
    fechaVencimiento: BusinessDate;
    importeTotalCents: number;
    saldoPendienteCents: number;
  } | null> {
    const row = await this.db
      .select({
        id: facturas.id,
        estado: facturas.estado,
        estadoEntrega: facturas.estadoEntrega,
        numeroFactura: facturas.numeroFactura,
        fechaEmision: facturas.fechaEmision,
        fechaVencimiento: facturas.fechaVencimiento,
        importeTotalCents: facturas.importeTotalCents,
        saldoPendienteCents: facturas.saldoPendienteCents,
      })
      .from(facturas)
      .where(eq(facturas.id, invoiceId))
      .get();
    if (!row) return null;
    return {
      ...row,
      fechaEmision: row.fechaEmision as BusinessDate | null,
      fechaVencimiento: row.fechaVencimiento as BusinessDate,
    };
  }

  async updateDeliveryStatus(invoiceId: string, estadoEntrega: EstadoEntrega, now: string): Promise<void> {
    await this.db
      .update(facturas)
      .set({ estadoEntrega, updatedAt: now })
      .where(eq(facturas.id, invoiceId));
  }

  async findUserRefs(ids: readonly string[]): Promise<Map<string, UserRef>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.db.select({ id: usuarios.id, nombre: usuarios.nombre, email: usuarios.email }).from(usuarios).where(inArray(usuarios.id, unique));
    return new Map(rows.map((r) => [r.id, r]));
  }

  /* -------------------------------- IBillingScopeResolver (Proxy) -------------------------------- */

  async findInvoiceClientId(invoiceId: string): Promise<string | null> {
    const row = await this.db.select({ clienteId: facturas.clienteId }).from(facturas).where(eq(facturas.id, invoiceId)).get();
    return row?.clienteId ?? null;
  }

  async findQuoteClientId(quoteId: string): Promise<string | null> {
    const row = await this.db.select({ clienteId: presupuestos.clienteId }).from(presupuestos).where(eq(presupuestos.id, quoteId)).get();
    return row?.clienteId ?? null;
  }

  async findCreditNoteClientId(creditNoteId: string): Promise<string | null> {
    const row = await this.db
      .select({ clienteId: facturasRectificativas.clienteId })
      .from(facturasRectificativas)
      .where(eq(facturasRectificativas.id, creditNoteId))
      .get();
    return row?.clienteId ?? null;
  }

  async findInvoiceApprovalFacts(invoiceId: string): Promise<InvoiceApprovalFactsRecord | null> {
    const row = await this.db
      .select({
        invoiceId: facturas.id,
        clienteId: facturas.clienteId,
        solicitadoPorUsuarioId: facturas.aprobacionSolicitadaPorUsuarioId,
        importeTotalCents: facturas.importeTotalCents,
        importeTotalMonedaBaseCents: facturas.importeTotalMonedaBaseCents,
        subtotalBrutoCents: facturas.subtotalBrutoCents,
        totalDescuentoCents: facturas.totalDescuentoCents,
        maxDescuentoLineaBps: sql<number>`COALESCE((SELECT MAX(l.descuento_bps) FROM lineas_factura l WHERE l.factura_id = facturas.id), 0)`,
      })
      .from(facturas)
      .where(eq(facturas.id, invoiceId))
      .get();
    return row ? { ...row, maxDescuentoLineaBps: Number(row.maxDescuentoLineaBps) } : null;
  }

  async findCreditNoteApprovalFacts(creditNoteId: string): Promise<CreditNoteApprovalFactsRecord | null> {
    const row = await this.db
      .select({
        creditNoteId: facturasRectificativas.id,
        clienteId: facturasRectificativas.clienteId,
        solicitadoPorUsuarioId: facturasRectificativas.solicitadoPorUsuarioId,
        importeRectificacionCents: facturasRectificativas.importeRectificacionCents,
        importeMonedaBaseCents: facturasRectificativas.importeMonedaBaseCents,
      })
      .from(facturasRectificativas)
      .where(eq(facturasRectificativas.id, creditNoteId))
      .get();
    return row ?? null;
  }
}
