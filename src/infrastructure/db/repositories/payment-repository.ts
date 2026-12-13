import { and, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { AccessScopeFilter, UserRef } from '../../../application/clients/ports';
import type { CommunicationControlRecord } from '../../../application/communications/ports';
import type {
  BadDebtApprovalFactsRecord,
  BadDebtCaseRecord,
  BadDebtCaseView,
  DiscrepancyView,
  IncidentRecord,
  IncidentView,
  InvoiceVersionSnapshot,
  IPaymentRepository,
  PaymentEventRecord,
  PaymentEventScopeInfo,
  PersistApproveBadDebtCommand,
  PersistIngestedPaymentCommand,
  PersistManualReconciliationCommand,
  PersistRevertReconciliationCommand,
  ReconciliationView,
} from '../../../application/payments/ports';
import type { EstadoFactura } from '../../../domain/billing/factura-state';
import type { OpenInvoiceCandidate } from '../../../domain/payments/reconciliation-strategy';
import type { BusinessDate } from '../../../shared/datetime';
import type { OrigenPago } from '../../../shared/payments';
import type {
  ListBadDebtCasesQuery,
  ListIncidentsQuery,
  ListPaymentEventsQuery,
} from '../../../shared/schemas/payments';
import type { AppDatabase } from '../client';
import { usuarios } from '../schema/auth';
import { facturas } from '../schema/billing';
import { asignacionesClientes, clientes, datosFiscales } from '../schema/clients';
import {
  conciliacionesPago,
  discrepanciasCobro,
  eventosCobro,
  expedientesIncobrables,
  incidenciasFacturacion,
  type EventoCobroRow,
} from '../schema/payments';
import { clientScopeCondition, isUniqueViolation, likePattern, toBool, toD1Statement, toInt } from './scope-sql';

/**
 * Repositorio D1/Drizzle del Módulo 5 (`SLICE-09`):
 * `eventos_cobro`, `conciliaciones_pago`, `discrepancias_cobro`, `incidencias_facturacion` y `expedientes_incobrables`.
 */

function toPaymentEventRecord(row: EventoCobroRow): PaymentEventRecord {
  return {
    id: row.id,
    origenPago: row.origenPago,
    referenciaTransaccion: row.referenciaTransaccion,
    referenciaFacturaRecibida: row.referenciaFacturaRecibida,
    concepto: row.concepto,
    ordenanteNombre: row.ordenanteNombre,
    ordenanteIdFiscal: row.ordenanteIdFiscal,
    fechaCobro: row.fechaCobro as BusinessDate,
    importeCents: row.importeCents,
    importeImputadoCents: row.importeImputadoCents,
    divisa: row.divisa,
    estado: row.estado,
    enrutamientoAlerta: row.enrutamientoAlerta,
    responsableAlertaUsuarioId: row.responsableAlertaUsuarioId,
    candidatosJson: row.candidatosJson,
    payloadOrigenJson: row.payloadOrigenJson,
    estrategiaAplicada: row.estrategiaAplicada,
    registradoPorUsuarioId: row.registradoPorUsuarioId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function paymentEventScopeCondition(scope: AccessScopeFilter): SQL | undefined {
  if (scope.mode === 'ALL') return undefined;
  const { userId, effectiveDate } = scope;
  const reconciledInScope = sql`EXISTS (
    SELECT 1 FROM conciliaciones_pago cp
    WHERE cp.evento_cobro_id = ${eventosCobro.id}
      AND ${clientScopeCondition(scope, sql`cp.cliente_id`)!}
  )`;
  const suggestedInScope = sql`EXISTS (
    SELECT 1 FROM discrepancias_cobro dc
    WHERE dc.evento_cobro_id = ${eventosCobro.id}
      AND dc.cliente_sugerido_id IS NOT NULL
      AND ${clientScopeCondition(scope, sql`dc.cliente_sugerido_id`)!}
  )`;
  const responsibleDirectOrDelegated = sql`(
    ${eventosCobro.enrutamientoAlerta} = 'RESPONSABLE_CARTERA'
    AND (
      ${eventosCobro.responsableAlertaUsuarioId} = ${userId}
      OR EXISTS (
        SELECT 1 FROM delegaciones_temporales sd
        WHERE sd.activa = 1
          AND sd.receptor_usuario_id = ${userId}
          AND sd.cedente_usuario_id = ${eventosCobro.responsableAlertaUsuarioId}
          AND sd.cliente_id IS NULL
          AND sd.fecha_inicio <= ${effectiveDate}
          AND sd.fecha_fin >= ${effectiveDate}
      )
    )
  )`;

  // Q-09: un LECTOR jamás accede a eventos en BANDEJA_ADMINISTRACION.
  return and(
    sql`${eventosCobro.enrutamientoAlerta} <> 'BANDEJA_ADMINISTRACION'`,
    or(reconciledInScope, suggestedInScope, responsibleDirectOrDelegated),
  );
}

export class PaymentRepository implements IPaymentRepository {
  constructor(private readonly db: AppDatabase) {}

  async listOpenInvoicesForReconciliation(): Promise<OpenInvoiceCandidate[]> {
    const rows = await this.db
      .select({
        facturaId: facturas.id,
        numeroFactura: facturas.numeroFactura,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        clienteIdFiscalNormalizado: datosFiscales.idFiscalNormalizado,
        responsableUsuarioId: asignacionesClientes.usuarioId,
        estado: facturas.estado,
        divisa: facturas.divisa,
        importeTotalCents: facturas.importeTotalCents,
        saldoPendienteCents: facturas.saldoPendienteCents,
        fechaVencimiento: facturas.fechaVencimiento,
      })
      .from(facturas)
      .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
      .leftJoin(datosFiscales, eq(datosFiscales.clienteId, facturas.clienteId))
      .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, facturas.clienteId))
      .where(
        and(
          inArray(facturas.estado, ['EMITIDA', 'VENCIDA']),
          sql`${facturas.saldoPendienteCents} > 0`,
          sql`${facturas.numeroFactura} IS NOT NULL`,
        ),
      )
      .orderBy(facturas.fechaVencimiento, facturas.createdAt);

    return rows.map((r) => ({
      facturaId: r.facturaId,
      numeroFactura: r.numeroFactura!,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      clienteIdFiscalNormalizado: r.clienteIdFiscalNormalizado ?? null,
      responsableUsuarioId: r.responsableUsuarioId ?? null,
      estado: r.estado as 'EMITIDA' | 'VENCIDA',
      divisa: r.divisa,
      importeTotalCents: r.importeTotalCents,
      saldoPendienteCents: r.saldoPendienteCents,
      fechaVencimiento: r.fechaVencimiento as BusinessDate,
    }));
  }

  async findInvoiceVersions(facturaIds: readonly string[]): Promise<Map<string, InvoiceVersionSnapshot>> {
    const uniqueIds = [...new Set(facturaIds)];
    const map = new Map<string, InvoiceVersionSnapshot>();
    if (uniqueIds.length === 0) return map;
    const rows = await this.db
      .select({
        id: facturas.id,
        version: facturas.version,
        estado: facturas.estado,
        saldoPendienteCents: facturas.saldoPendienteCents,
      })
      .from(facturas)
      .where(inArray(facturas.id, uniqueIds));
    for (const r of rows) {
      map.set(r.id, {
        id: r.id,
        version: r.version,
        estado: r.estado as EstadoFactura,
        saldoPendienteCents: r.saldoPendienteCents,
      });
    }
    return map;
  }

  async findPaymentEventById(id: string): Promise<PaymentEventRecord | null> {
    const [row] = await this.db.select().from(eventosCobro).where(eq(eventosCobro.id, id)).limit(1);
    return row ? toPaymentEventRecord(row) : null;
  }

  async findPaymentEventByReference(origenPago: OrigenPago, referenciaTransaccion: string): Promise<PaymentEventRecord | null> {
    const [row] = await this.db
      .select()
      .from(eventosCobro)
      .where(and(eq(eventosCobro.origenPago, origenPago), eq(eventosCobro.referenciaTransaccion, referenciaTransaccion)))
      .limit(1);
    return row ? toPaymentEventRecord(row) : null;
  }

  async findPaymentEventScopeInfo(eventId: string): Promise<PaymentEventScopeInfo | null> {
    const [event] = await this.db
      .select({
        id: eventosCobro.id,
        enrutamientoAlerta: eventosCobro.enrutamientoAlerta,
        responsableAlertaUsuarioId: eventosCobro.responsableAlertaUsuarioId,
      })
      .from(eventosCobro)
      .where(eq(eventosCobro.id, eventId))
      .limit(1);
    if (!event) return null;

    const [reconciliations, discrepancies] = await Promise.all([
      this.db
        .select({ clienteId: conciliacionesPago.clienteId })
        .from(conciliacionesPago)
        .where(eq(conciliacionesPago.eventoCobroId, eventId)),
      this.db
        .select({ clienteSugeridoId: discrepanciasCobro.clienteSugeridoId })
        .from(discrepanciasCobro)
        .where(eq(discrepanciasCobro.eventoCobroId, eventId)),
    ]);

    const clientIds = new Set<string>();
    for (const r of reconciliations) clientIds.add(r.clienteId);
    for (const d of discrepancies) {
      if (d.clienteSugeridoId !== null) clientIds.add(d.clienteSugeridoId);
    }

    return {
      id: event.id,
      enrutamientoAlerta: event.enrutamientoAlerta,
      responsableAlertaUsuarioId: event.responsableAlertaUsuarioId,
      linkedClientIds: [...clientIds],
    };
  }

  async listPaymentEvents(
    query: ListPaymentEventsQuery,
    scope: AccessScopeFilter,
  ): Promise<{
    items: Array<{
      event: PaymentEventRecord;
      discrepancy: DiscrepancyView | null;
      activeReconciliationsCount: number;
    }>;
    total: number;
  }> {
    const conditions: SQL[] = [];
    const scopeSql = paymentEventScopeCondition(scope);
    if (scopeSql !== undefined) conditions.push(scopeSql);
    if (query.estado !== undefined) conditions.push(eq(eventosCobro.estado, query.estado));
    if (query.origenPago !== undefined) conditions.push(eq(eventosCobro.origenPago, query.origenPago));
    if (query.enrutamientoAlerta !== undefined) conditions.push(eq(eventosCobro.enrutamientoAlerta, query.enrutamientoAlerta));
    if (query.tipoDiscrepancia !== undefined) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM discrepancias_cobro dc_f WHERE dc_f.evento_cobro_id = ${eventosCobro.id} AND dc_f.tipo = ${query.tipoDiscrepancia})`,
      );
    }
    if (query.q !== undefined && query.q.length > 0) {
      const pattern = likePattern(query.q);
      conditions.push(
        sql`(
          lower(${eventosCobro.referenciaTransaccion}) LIKE ${pattern} ESCAPE '\\'
          OR lower(${eventosCobro.concepto}) LIKE ${pattern} ESCAPE '\\'
          OR lower(COALESCE(${eventosCobro.referenciaFacturaRecibida}, '')) LIKE ${pattern} ESCAPE '\\'
          OR lower(COALESCE(${eventosCobro.ordenanteNombre}, '')) LIKE ${pattern} ESCAPE '\\'
        )`,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)` })
      .from(eventosCobro)
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);
    if (total === 0) return { items: [], total: 0 };

    const rows = await this.db
      .select()
      .from(eventosCobro)
      .where(whereClause)
      .orderBy(desc(eventosCobro.fechaCobro), desc(eventosCobro.createdAt))
      .limit(query.pageSize)
      .offset(offset);

    const eventIds = rows.map((r) => r.id);
    const [discRows, countRows] = await Promise.all([
      this.db
        .select({
          disc: discrepanciasCobro,
          facturaNumero: facturas.numeroFactura,
          clienteNombre: clientes.nombre,
        })
        .from(discrepanciasCobro)
        .leftJoin(facturas, eq(facturas.id, discrepanciasCobro.facturaSugeridaId))
        .leftJoin(clientes, eq(clientes.id, discrepanciasCobro.clienteSugeridoId))
        .where(inArray(discrepanciasCobro.eventoCobroId, eventIds)),
      this.db
        .select({
          eventoCobroId: conciliacionesPago.eventoCobroId,
          cnt: sql<number>`count(*)`,
        })
        .from(conciliacionesPago)
        .where(and(inArray(conciliacionesPago.eventoCobroId, eventIds), eq(conciliacionesPago.estado, 'ACTIVA')))
        .groupBy(conciliacionesPago.eventoCobroId),
    ]);

    const discMap = new Map<string, DiscrepancyView>();
    for (const d of discRows) {
      discMap.set(d.disc.eventoCobroId, {
        id: d.disc.id,
        eventoCobroId: d.disc.eventoCobroId,
        facturaSugeridaId: d.disc.facturaSugeridaId,
        facturaSugeridaNumero: d.facturaNumero ?? null,
        clienteSugeridoId: d.disc.clienteSugeridoId,
        clienteSugeridoNombre: d.clienteNombre ?? null,
        tipo: d.disc.tipo,
        importeDiferenciaCents: d.disc.importeDiferenciaCents,
        divisa: d.disc.divisa,
        descripcion: d.disc.descripcion,
        fechaDeteccion: d.disc.fechaDeteccion as BusinessDate,
        resuelta: toBool(d.disc.resuelta),
        resolucionNotas: d.disc.resolucionNotas,
        resueltaPorUsuarioId: d.disc.resueltaPorUsuarioId,
        resueltaEn: d.disc.resueltaEn,
        createdAt: d.disc.createdAt,
        updatedAt: d.disc.updatedAt,
      });
    }

    const activeCountMap = new Map<string, number>();
    for (const c of countRows) {
      activeCountMap.set(c.eventoCobroId, Number(c.cnt));
    }

    return {
      items: rows.map((r) => ({
        event: toPaymentEventRecord(r),
        discrepancy: discMap.get(r.id) ?? null,
        activeReconciliationsCount: activeCountMap.get(r.id) ?? 0,
      })),
      total,
    };
  }

  async findDiscrepancyByEventId(eventId: string): Promise<DiscrepancyView | null> {
    const [row] = await this.db
      .select({
        disc: discrepanciasCobro,
        facturaNumero: facturas.numeroFactura,
        clienteNombre: clientes.nombre,
      })
      .from(discrepanciasCobro)
      .leftJoin(facturas, eq(facturas.id, discrepanciasCobro.facturaSugeridaId))
      .leftJoin(clientes, eq(clientes.id, discrepanciasCobro.clienteSugeridoId))
      .where(eq(discrepanciasCobro.eventoCobroId, eventId))
      .limit(1);
    if (!row) return null;
    return {
      id: row.disc.id,
      eventoCobroId: row.disc.eventoCobroId,
      facturaSugeridaId: row.disc.facturaSugeridaId,
      facturaSugeridaNumero: row.facturaNumero ?? null,
      clienteSugeridoId: row.disc.clienteSugeridoId,
      clienteSugeridoNombre: row.clienteNombre ?? null,
      tipo: row.disc.tipo,
      importeDiferenciaCents: row.disc.importeDiferenciaCents,
      divisa: row.disc.divisa,
      descripcion: row.disc.descripcion,
      fechaDeteccion: row.disc.fechaDeteccion as BusinessDate,
      resuelta: toBool(row.disc.resuelta),
      resolucionNotas: row.disc.resolucionNotas,
      resueltaPorUsuarioId: row.disc.resueltaPorUsuarioId,
      resueltaEn: row.disc.resueltaEn,
      createdAt: row.disc.createdAt,
      updatedAt: row.disc.updatedAt,
    };
  }

  async listReconciliationsByEventId(eventId: string): Promise<ReconciliationView[]> {
    const rows = await this.db
      .select({
        rec: conciliacionesPago,
        evRef: eventosCobro.referenciaTransaccion,
        evOrigen: eventosCobro.origenPago,
        evFecha: eventosCobro.fechaCobro,
        facturaNumero: facturas.numeroFactura,
        clienteNombre: clientes.nombre,
      })
      .from(conciliacionesPago)
      .innerJoin(eventosCobro, eq(eventosCobro.id, conciliacionesPago.eventoCobroId))
      .innerJoin(facturas, eq(facturas.id, conciliacionesPago.facturaId))
      .innerJoin(clientes, eq(clientes.id, conciliacionesPago.clienteId))
      .where(eq(conciliacionesPago.eventoCobroId, eventId))
      .orderBy(desc(conciliacionesPago.createdAt));
    return rows.map((r) => ({
      id: r.rec.id,
      eventoCobroId: r.rec.eventoCobroId,
      eventoReferenciaTransaccion: r.evRef,
      eventoOrigenPago: r.evOrigen,
      eventoFechaCobro: r.evFecha as BusinessDate,
      facturaId: r.rec.facturaId,
      facturaNumero: r.facturaNumero ?? null,
      clienteId: r.rec.clienteId,
      clienteNombre: r.clienteNombre,
      fechaConciliacion: r.rec.fechaConciliacion as BusinessDate,
      importeImputadoCents: r.rec.importeImputadoCents,
      divisa: r.rec.divisa,
      tipoConciliacion: r.rec.tipoConciliacion,
      reglaOrigen: r.rec.reglaOrigen,
      estado: r.rec.estado,
      conciliadoPorUsuarioId: r.rec.conciliadoPorUsuarioId,
      motivoReversion: r.rec.motivoReversion,
      revertidoPorUsuarioId: r.rec.revertidoPorUsuarioId,
      revertidoEn: r.rec.revertidoEn,
      createdAt: r.rec.createdAt,
      updatedAt: r.rec.updatedAt,
    }));
  }

  async listReconciliationsByInvoiceId(facturaId: string): Promise<ReconciliationView[]> {
    const rows = await this.db
      .select({
        rec: conciliacionesPago,
        evRef: eventosCobro.referenciaTransaccion,
        evOrigen: eventosCobro.origenPago,
        evFecha: eventosCobro.fechaCobro,
        facturaNumero: facturas.numeroFactura,
        clienteNombre: clientes.nombre,
      })
      .from(conciliacionesPago)
      .innerJoin(eventosCobro, eq(eventosCobro.id, conciliacionesPago.eventoCobroId))
      .innerJoin(facturas, eq(facturas.id, conciliacionesPago.facturaId))
      .innerJoin(clientes, eq(clientes.id, conciliacionesPago.clienteId))
      .where(eq(conciliacionesPago.facturaId, facturaId))
      .orderBy(desc(conciliacionesPago.fechaConciliacion), desc(conciliacionesPago.createdAt));
    return rows.map((r) => ({
      id: r.rec.id,
      eventoCobroId: r.rec.eventoCobroId,
      eventoReferenciaTransaccion: r.evRef,
      eventoOrigenPago: r.evOrigen,
      eventoFechaCobro: r.evFecha as BusinessDate,
      facturaId: r.rec.facturaId,
      facturaNumero: r.facturaNumero ?? null,
      clienteId: r.rec.clienteId,
      clienteNombre: r.clienteNombre,
      fechaConciliacion: r.rec.fechaConciliacion as BusinessDate,
      importeImputadoCents: r.rec.importeImputadoCents,
      divisa: r.rec.divisa,
      tipoConciliacion: r.rec.tipoConciliacion,
      reglaOrigen: r.rec.reglaOrigen,
      estado: r.rec.estado,
      conciliadoPorUsuarioId: r.rec.conciliadoPorUsuarioId,
      motivoReversion: r.rec.motivoReversion,
      revertidoPorUsuarioId: r.rec.revertidoPorUsuarioId,
      revertidoEn: r.rec.revertidoEn,
      createdAt: r.rec.createdAt,
      updatedAt: r.rec.updatedAt,
    }));
  }

  async findReconciliationById(id: string): Promise<ReconciliationView | null> {
    const [r] = await this.db
      .select({
        rec: conciliacionesPago,
        evRef: eventosCobro.referenciaTransaccion,
        evOrigen: eventosCobro.origenPago,
        evFecha: eventosCobro.fechaCobro,
        facturaNumero: facturas.numeroFactura,
        clienteNombre: clientes.nombre,
      })
      .from(conciliacionesPago)
      .innerJoin(eventosCobro, eq(eventosCobro.id, conciliacionesPago.eventoCobroId))
      .innerJoin(facturas, eq(facturas.id, conciliacionesPago.facturaId))
      .innerJoin(clientes, eq(clientes.id, conciliacionesPago.clienteId))
      .where(eq(conciliacionesPago.id, id))
      .limit(1);
    if (!r) return null;
    return {
      id: r.rec.id,
      eventoCobroId: r.rec.eventoCobroId,
      eventoReferenciaTransaccion: r.evRef,
      eventoOrigenPago: r.evOrigen,
      eventoFechaCobro: r.evFecha as BusinessDate,
      facturaId: r.rec.facturaId,
      facturaNumero: r.facturaNumero ?? null,
      clienteId: r.rec.clienteId,
      clienteNombre: r.clienteNombre,
      fechaConciliacion: r.rec.fechaConciliacion as BusinessDate,
      importeImputadoCents: r.rec.importeImputadoCents,
      divisa: r.rec.divisa,
      tipoConciliacion: r.rec.tipoConciliacion,
      reglaOrigen: r.rec.reglaOrigen,
      estado: r.rec.estado,
      conciliadoPorUsuarioId: r.rec.conciliadoPorUsuarioId,
      motivoReversion: r.rec.motivoReversion,
      revertidoPorUsuarioId: r.rec.revertidoPorUsuarioId,
      revertidoEn: r.rec.revertidoEn,
      createdAt: r.rec.createdAt,
      updatedAt: r.rec.updatedAt,
    };
  }

  async persistIngestedPayment(
    cmd: PersistIngestedPaymentCommand,
  ): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_TRANSACTION' | 'VERSION_CONFLICT' }> {
    const statements: D1PreparedStatement[] = [];
    const e = cmd.event;

    // Atomicidad (CLAUDE.md §3): si la factura objetivo no se actualiza por colisión de versión,
    // ninguna fila del Módulo 5 debe persistirse. Cada INSERT queda condicionado a que el paso previo
    // del mismo batch haya surtido efecto.
    const invoiceWasUpdated =
      cmd.invoiceUpdate !== null
        ? sql`EXISTS (
            SELECT 1 FROM facturas gf
            WHERE gf.id = ${cmd.invoiceUpdate.facturaId}
              AND gf.version = ${cmd.invoiceUpdate.expectedVersion + 1}
              AND gf.updated_at = ${cmd.now}
              AND gf.estado = ${cmd.invoiceUpdate.nuevoEstado}
              AND gf.saldo_pendiente_cents = ${cmd.invoiceUpdate.nuevoSaldoPendienteCents}
          )`
        : sql`1 = 1`;
    const eventWasInserted = sql`EXISTS (SELECT 1 FROM eventos_cobro ge WHERE ge.id = ${e.id})`;

    if (cmd.invoiceUpdate !== null) {
      const iu = cmd.invoiceUpdate;
      statements.push(
        toD1Statement(
          this.db,
          sql`UPDATE facturas
              SET estado = ${iu.nuevoEstado},
                  saldo_pendiente_cents = ${iu.nuevoSaldoPendienteCents},
                  version = version + 1,
                  updated_at = ${cmd.now}
              WHERE id = ${iu.facturaId}
                AND version = ${iu.expectedVersion}
                AND estado IN ('EMITIDA', 'VENCIDA')`,
        ),
      );
    }

    statements.push(
      toD1Statement(
        this.db,
        sql`INSERT INTO eventos_cobro (
              id, origen_pago, referencia_transaccion, referencia_factura_recibida, concepto,
              ordenante_nombre, ordenante_id_fiscal, fecha_cobro, importe_cents, importe_imputado_cents,
              divisa, estado, enrutamiento_alerta, responsable_alerta_usuario_id, candidatos_json,
              payload_origen_json, estrategia_aplicada, registrado_por_usuario_id, version, created_at, updated_at
            )
            SELECT
              ${e.id}, ${e.origenPago}, ${e.referenciaTransaccion}, ${e.referenciaFacturaRecibida}, ${e.concepto},
              ${e.ordenanteNombre}, ${e.ordenanteIdFiscal}, ${e.fechaCobro}, ${e.importeCents}, ${e.importeImputadoCents},
              ${e.divisa}, ${e.estado}, ${e.enrutamientoAlerta}, ${e.responsableAlertaUsuarioId}, ${e.candidatosJson},
              ${e.payloadOrigenJson}, ${e.estrategiaAplicada}, ${e.registradoPorUsuarioId}, ${e.version}, ${e.createdAt}, ${e.updatedAt}
            WHERE ${invoiceWasUpdated}`,
      ),
    );

    if (cmd.reconciliation !== null) {
      const r = cmd.reconciliation;
      statements.push(
        toD1Statement(
          this.db,
          sql`INSERT INTO conciliaciones_pago (
                id, evento_cobro_id, factura_id, cliente_id, fecha_conciliacion,
                importe_imputado_cents, divisa, tipo_conciliacion, regla_origen, estado,
                conciliado_por_usuario_id, motivo_reversion, revertido_por_usuario_id, revertido_en,
                created_at, updated_at
              )
              SELECT
                ${r.id}, ${r.eventoCobroId}, ${r.facturaId}, ${r.clienteId}, ${r.fechaConciliacion},
                ${r.importeImputadoCents}, ${r.divisa}, ${r.tipoConciliacion}, ${r.reglaOrigen}, ${r.estado},
                ${r.conciliadoPorUsuarioId}, ${r.motivoReversion}, ${r.revertidoPorUsuarioId}, ${r.revertidoEn},
                ${r.createdAt}, ${r.updatedAt}
              WHERE ${eventWasInserted}`,
        ),
      );
    }

    if (cmd.discrepancy !== null) {
      const d = cmd.discrepancy;
      statements.push(
        toD1Statement(
          this.db,
          sql`INSERT INTO discrepancias_cobro (
                id, evento_cobro_id, factura_sugerida_id, cliente_sugerido_id, tipo,
                importe_diferencia_cents, divisa, descripcion, fecha_deteccion, resuelta,
                resolucion_notas, resuelta_por_usuario_id, resuelta_en, created_at, updated_at
              )
              SELECT
                ${d.id}, ${d.eventoCobroId}, ${d.facturaSugeridaId}, ${d.clienteSugeridoId}, ${d.tipo},
                ${d.importeDiferenciaCents}, ${d.divisa}, ${d.descripcion}, ${d.fechaDeteccion}, ${toInt(d.resuelta)},
                ${d.resolucionNotas}, ${d.resueltaPorUsuarioId}, ${d.resueltaEn}, ${d.createdAt}, ${d.updatedAt}
              WHERE ${eventWasInserted}`,
        ),
      );
    }

    if (cmd.incident !== null) {
      const inc = cmd.incident;
      statements.push(
        toD1Statement(
          this.db,
          sql`INSERT INTO incidencias_facturacion (
                id, cliente_id, factura_id, discrepancia_cobro_id, origen, clave_origen_unica,
                titulo, descripcion, motivo, fecha_apertura, fecha_revision, prioridad, estado,
                recordatorios_pausados, resolucion, fecha_resolucion, creado_por_usuario_id,
                asignado_a_usuario_id, resuelto_por_usuario_id, version, created_at, updated_at
              )
              SELECT
                ${inc.id}, ${inc.clienteId}, ${inc.facturaId}, ${inc.discrepanciaCobroId}, ${inc.origen}, ${inc.claveOrigenUnica},
                ${inc.titulo}, ${inc.descripcion}, ${inc.motivo}, ${inc.fechaApertura}, ${inc.fechaRevision}, ${inc.prioridad}, ${inc.estado},
                ${toInt(inc.recordatoriosPausados)}, ${inc.resolucion}, ${inc.fechaResolucion}, ${inc.creadoPorUsuarioId},
                ${inc.asignadoAUsuarioId}, ${inc.resueltoPorUsuarioId}, ${inc.version}, ${inc.createdAt}, ${inc.updatedAt}
              WHERE ${eventWasInserted}`,
        ),
      );
    }

    try {
      const results = await this.db.$client.batch(statements);
      if (cmd.invoiceUpdate !== null) {
        const invoiceChanges = results[0]?.meta?.changes ?? 0;
        const eventChanges = results[1]?.meta?.changes ?? 0;
        if (invoiceChanges !== 1 || eventChanges !== 1) {
          return { ok: false, reason: 'VERSION_CONFLICT' };
        }
      }
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, reason: 'DUPLICATE_TRANSACTION' };
      }
      throw error;
    }
  }

  async persistManualReconciliation(cmd: PersistManualReconciliationCommand): Promise<boolean> {
    const invoiceGuards = cmd.invoiceUpdates.map(
      (iu) =>
        sql`EXISTS (SELECT 1 FROM facturas gf WHERE gf.id = ${iu.facturaId} AND gf.version = ${iu.expectedVersion} AND gf.estado IN ('EMITIDA', 'VENCIDA'))`,
    );
    const allInvoicesValid =
      invoiceGuards.length > 0 ? sql.join(invoiceGuards, sql` AND `) : sql`1 = 1`;

    const nextEventVersion = cmd.expectedEventVersion + 1;
    const eventWasUpdated = sql`EXISTS (SELECT 1 FROM eventos_cobro ge WHERE ge.id = ${cmd.eventId} AND ge.version = ${nextEventVersion})`;

    const statements: D1PreparedStatement[] = [
      toD1Statement(
        this.db,
        sql`UPDATE eventos_cobro
            SET importe_imputado_cents = ${cmd.nuevoImporteImputadoCents},
                estado = ${cmd.nuevoEstadoEvento},
                enrutamiento_alerta = ${cmd.nuevoEnrutamientoAlerta},
                responsable_alerta_usuario_id = ${cmd.nuevoResponsableAlertaUsuarioId},
                version = version + 1,
                updated_at = ${cmd.now}
            WHERE id = ${cmd.eventId}
              AND version = ${cmd.expectedEventVersion}
              AND ${allInvoicesValid}`,
      ),
    ];

    for (const r of cmd.reconciliations) {
      statements.push(
        toD1Statement(
          this.db,
          sql`INSERT INTO conciliaciones_pago (
                id, evento_cobro_id, factura_id, cliente_id, fecha_conciliacion,
                importe_imputado_cents, divisa, tipo_conciliacion, regla_origen, estado,
                conciliado_por_usuario_id, motivo_reversion, revertido_por_usuario_id, revertido_en,
                created_at, updated_at
              )
              SELECT
                ${r.id}, ${r.eventoCobroId}, ${r.facturaId}, ${r.clienteId}, ${r.fechaConciliacion},
                ${r.importeImputadoCents}, ${r.divisa}, ${r.tipoConciliacion}, ${r.reglaOrigen}, ${r.estado},
                ${r.conciliadoPorUsuarioId}, ${r.motivoReversion}, ${r.revertidoPorUsuarioId}, ${r.revertidoEn},
                ${r.createdAt}, ${r.updatedAt}
              WHERE ${eventWasUpdated}`,
        ),
      );
    }

    for (const iu of cmd.invoiceUpdates) {
      statements.push(
        toD1Statement(
          this.db,
          sql`UPDATE facturas
              SET estado = ${iu.nuevoEstado},
                  saldo_pendiente_cents = ${iu.nuevoSaldoPendienteCents},
                  version = version + 1,
                  updated_at = ${cmd.now}
              WHERE id = ${iu.facturaId}
                AND version = ${iu.expectedVersion}
                AND ${eventWasUpdated}`,
        ),
      );
    }

    if (cmd.resolveDiscrepancy !== null) {
      const rd = cmd.resolveDiscrepancy;
      statements.push(
        toD1Statement(
          this.db,
          sql`UPDATE discrepancias_cobro
              SET resuelta = 1,
                  resolucion_notas = ${rd.notas},
                  resuelta_por_usuario_id = ${rd.resueltaPorUsuarioId},
                  resuelta_en = ${cmd.now},
                  updated_at = ${cmd.now}
              WHERE id = ${rd.discrepancyId}
                AND resuelta = 0
                AND ${eventWasUpdated}`,
        ),
      );
    }

    const results = await this.db.$client.batch(statements);
    return (results[0]?.meta?.changes ?? 0) === 1;
  }

  async persistRevertReconciliation(cmd: PersistRevertReconciliationCommand): Promise<boolean> {
    const canRevert = sql`
      EXISTS (SELECT 1 FROM facturas gf WHERE gf.id = ${cmd.facturaId} AND gf.version = ${cmd.expectedInvoiceVersion})
      AND EXISTS (SELECT 1 FROM eventos_cobro ge WHERE ge.id = ${cmd.eventoCobroId} AND ge.version = ${cmd.expectedEventVersion})
    `;
    const recWasReverted = sql`EXISTS (SELECT 1 FROM conciliaciones_pago gr WHERE gr.id = ${cmd.reconciliationId} AND gr.estado = ${cmd.accion} AND gr.revertido_en = ${cmd.now})`;

    const statements: D1PreparedStatement[] = [
      toD1Statement(
        this.db,
        sql`UPDATE conciliaciones_pago
            SET estado = ${cmd.accion},
                motivo_reversion = ${cmd.motivo},
                revertido_por_usuario_id = ${cmd.revertidoPorUsuarioId},
                revertido_en = ${cmd.now},
                updated_at = ${cmd.now}
            WHERE id = ${cmd.reconciliationId}
              AND estado = 'ACTIVA'
              AND ${canRevert}`,
      ),
      toD1Statement(
        this.db,
        sql`UPDATE facturas
            SET estado = ${cmd.nuevoEstadoFactura},
                saldo_pendiente_cents = ${cmd.nuevoSaldoPendienteFacturaCents},
                version = version + 1,
                updated_at = ${cmd.now}
            WHERE id = ${cmd.facturaId}
              AND version = ${cmd.expectedInvoiceVersion}
              AND ${recWasReverted}`,
      ),
      toD1Statement(
        this.db,
        sql`UPDATE eventos_cobro
            SET importe_imputado_cents = ${cmd.nuevoImporteImputadoEventoCents},
                estado = ${cmd.nuevoEstadoEvento},
                version = version + 1,
                updated_at = ${cmd.now}
            WHERE id = ${cmd.eventoCobroId}
              AND version = ${cmd.expectedEventVersion}
              AND ${recWasReverted}`,
      ),
    ];

    const results = await this.db.$client.batch(statements);
    return (results[0]?.meta?.changes ?? 0) === 1;
  }

  /* ---------------------------------------- Incidencias ---------------------------------------- */

  async findIncidentClientId(incidentId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ clienteId: incidenciasFacturacion.clienteId })
      .from(incidenciasFacturacion)
      .where(eq(incidenciasFacturacion.id, incidentId))
      .limit(1);
    return row?.clienteId ?? null;
  }

  async findInvoiceClientId(facturaId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ clienteId: facturas.clienteId })
      .from(facturas)
      .where(eq(facturas.id, facturaId))
      .limit(1);
    return row?.clienteId ?? null;
  }

  async createAutomaticIncidentIfNotExists(record: IncidentRecord): Promise<boolean> {
    try {
      await this.insertIncident(record);
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) {
        return false;
      }
      throw error;
    }
  }

  async listIncidents(
    query: ListIncidentsQuery,
    scope: AccessScopeFilter,
  ): Promise<{ items: IncidentView[]; total: number }> {
    const conditions: SQL[] = [];
    const scopeSql = clientScopeCondition(scope, incidenciasFacturacion.clienteId);
    if (scopeSql !== undefined) conditions.push(scopeSql);
    if (query.estado !== undefined) conditions.push(eq(incidenciasFacturacion.estado, query.estado));
    if (query.prioridad !== undefined) conditions.push(eq(incidenciasFacturacion.prioridad, query.prioridad));
    if (query.origen !== undefined) conditions.push(eq(incidenciasFacturacion.origen, query.origen));
    if (query.clienteId !== undefined) conditions.push(eq(incidenciasFacturacion.clienteId, query.clienteId));
    if (query.facturaId !== undefined) conditions.push(eq(incidenciasFacturacion.facturaId, query.facturaId));
    if (query.recordatoriosPausados !== undefined) {
      conditions.push(eq(incidenciasFacturacion.recordatoriosPausados, toInt(query.recordatoriosPausados)));
    }
    if (query.q !== undefined && query.q.length > 0) {
      const pattern = likePattern(query.q);
      conditions.push(
        sql`(
          lower(${incidenciasFacturacion.titulo}) LIKE ${pattern} ESCAPE '\\'
          OR lower(${incidenciasFacturacion.motivo}) LIKE ${pattern} ESCAPE '\\'
          OR lower(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'
          OR lower(COALESCE(${facturas.numeroFactura}, '')) LIKE ${pattern} ESCAPE '\\'
        )`,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)` })
      .from(incidenciasFacturacion)
      .innerJoin(clientes, eq(clientes.id, incidenciasFacturacion.clienteId))
      .leftJoin(facturas, eq(facturas.id, incidenciasFacturacion.facturaId))
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);
    if (total === 0) return { items: [], total: 0 };

    const rows = await this.db
      .select({
        inc: incidenciasFacturacion,
        clienteNombre: clientes.nombre,
        facturaNumero: facturas.numeroFactura,
      })
      .from(incidenciasFacturacion)
      .innerJoin(clientes, eq(clientes.id, incidenciasFacturacion.clienteId))
      .leftJoin(facturas, eq(facturas.id, incidenciasFacturacion.facturaId))
      .where(whereClause)
      .orderBy(desc(incidenciasFacturacion.fechaApertura), desc(incidenciasFacturacion.createdAt))
      .limit(query.pageSize)
      .offset(offset);

    return {
      items: rows.map((r) => ({
        id: r.inc.id,
        clienteId: r.inc.clienteId,
        clienteNombre: r.clienteNombre,
        facturaId: r.inc.facturaId,
        facturaNumero: r.facturaNumero ?? null,
        discrepanciaCobroId: r.inc.discrepanciaCobroId,
        origen: r.inc.origen,
        claveOrigenUnica: r.inc.claveOrigenUnica,
        titulo: r.inc.titulo,
        descripcion: r.inc.descripcion,
        motivo: r.inc.motivo,
        fechaApertura: r.inc.fechaApertura as BusinessDate,
        fechaRevision: (r.inc.fechaRevision as BusinessDate | null) ?? null,
        prioridad: r.inc.prioridad,
        estado: r.inc.estado,
        recordatoriosPausados: toBool(r.inc.recordatoriosPausados),
        resolucion: r.inc.resolucion,
        fechaResolucion: (r.inc.fechaResolucion as BusinessDate | null) ?? null,
        creadoPorUsuarioId: r.inc.creadoPorUsuarioId,
        asignadoAUsuarioId: r.inc.asignadoAUsuarioId,
        resueltoPorUsuarioId: r.inc.resueltoPorUsuarioId,
        version: r.inc.version,
        createdAt: r.inc.createdAt,
        updatedAt: r.inc.updatedAt,
      })),
      total,
    };
  }

  async listIncidentsByInvoiceId(facturaId: string): Promise<IncidentView[]> {
    const rows = await this.db
      .select({
        inc: incidenciasFacturacion,
        clienteNombre: clientes.nombre,
        facturaNumero: facturas.numeroFactura,
      })
      .from(incidenciasFacturacion)
      .innerJoin(clientes, eq(clientes.id, incidenciasFacturacion.clienteId))
      .leftJoin(facturas, eq(facturas.id, incidenciasFacturacion.facturaId))
      .where(eq(incidenciasFacturacion.facturaId, facturaId))
      .orderBy(desc(incidenciasFacturacion.fechaApertura), desc(incidenciasFacturacion.createdAt));

    return rows.map((r) => ({
      id: r.inc.id,
      clienteId: r.inc.clienteId,
      clienteNombre: r.clienteNombre,
      facturaId: r.inc.facturaId,
      facturaNumero: r.facturaNumero ?? null,
      discrepanciaCobroId: r.inc.discrepanciaCobroId,
      origen: r.inc.origen,
      claveOrigenUnica: r.inc.claveOrigenUnica,
      titulo: r.inc.titulo,
      descripcion: r.inc.descripcion,
      motivo: r.inc.motivo,
      fechaApertura: r.inc.fechaApertura as BusinessDate,
      fechaRevision: (r.inc.fechaRevision as BusinessDate | null) ?? null,
      prioridad: r.inc.prioridad,
      estado: r.inc.estado,
      recordatoriosPausados: toBool(r.inc.recordatoriosPausados),
      resolucion: r.inc.resolucion,
      fechaResolucion: (r.inc.fechaResolucion as BusinessDate | null) ?? null,
      creadoPorUsuarioId: r.inc.creadoPorUsuarioId,
      asignadoAUsuarioId: r.inc.asignadoAUsuarioId,
      resueltoPorUsuarioId: r.inc.resueltoPorUsuarioId,
      version: r.inc.version,
      createdAt: r.inc.createdAt,
      updatedAt: r.inc.updatedAt,
    }));
  }

  async findIncidentById(id: string): Promise<IncidentView | null> {
    const [r] = await this.db
      .select({
        inc: incidenciasFacturacion,
        clienteNombre: clientes.nombre,
        facturaNumero: facturas.numeroFactura,
      })
      .from(incidenciasFacturacion)
      .innerJoin(clientes, eq(clientes.id, incidenciasFacturacion.clienteId))
      .leftJoin(facturas, eq(facturas.id, incidenciasFacturacion.facturaId))
      .where(eq(incidenciasFacturacion.id, id))
      .limit(1);
    if (!r) return null;
    return {
      id: r.inc.id,
      clienteId: r.inc.clienteId,
      clienteNombre: r.clienteNombre,
      facturaId: r.inc.facturaId,
      facturaNumero: r.facturaNumero ?? null,
      discrepanciaCobroId: r.inc.discrepanciaCobroId,
      origen: r.inc.origen,
      claveOrigenUnica: r.inc.claveOrigenUnica,
      titulo: r.inc.titulo,
      descripcion: r.inc.descripcion,
      motivo: r.inc.motivo,
      fechaApertura: r.inc.fechaApertura as BusinessDate,
      fechaRevision: (r.inc.fechaRevision as BusinessDate | null) ?? null,
      prioridad: r.inc.prioridad,
      estado: r.inc.estado,
      recordatoriosPausados: toBool(r.inc.recordatoriosPausados),
      resolucion: r.inc.resolucion,
      fechaResolucion: (r.inc.fechaResolucion as BusinessDate | null) ?? null,
      creadoPorUsuarioId: r.inc.creadoPorUsuarioId,
      asignadoAUsuarioId: r.inc.asignadoAUsuarioId,
      resueltoPorUsuarioId: r.inc.resueltoPorUsuarioId,
      version: r.inc.version,
      createdAt: r.inc.createdAt,
      updatedAt: r.inc.updatedAt,
    };
  }

  /**
   * Sentencia `UPSERT` del control de comunicación de la factura condicionada a `guard`, para encadenarla
   * en el mismo `batch()` atómico que la escritura de la incidencia (`FR-61`, CLAUDE.md §3).
   */
  private communicationControlUpsert(record: CommunicationControlRecord, guard: SQL): D1PreparedStatement {
    return toD1Statement(
      this.db,
      sql`INSERT INTO facturas_control_comunicacion (
            factura_id, recordatorios_pausados, motivo_pausa, detalle_pausa, pausado_en,
            pausado_por_usuario_id, fecha_revision, reanudado_en, reanudado_por_usuario_id, updated_at
          )
          SELECT
            ${record.facturaId}, ${toInt(record.recordatoriosPausados)}, ${record.motivoPausa}, ${record.detallePausa}, ${record.pausadoEn},
            ${record.pausadoPorUsuarioId}, ${record.fechaRevision}, ${record.reanudadoEn}, ${record.reanudadoPorUsuarioId}, ${record.updatedAt}
          WHERE ${guard}
          ON CONFLICT (factura_id) DO UPDATE SET
            recordatorios_pausados = excluded.recordatorios_pausados,
            motivo_pausa = excluded.motivo_pausa,
            detalle_pausa = excluded.detalle_pausa,
            pausado_en = excluded.pausado_en,
            pausado_por_usuario_id = excluded.pausado_por_usuario_id,
            fecha_revision = excluded.fecha_revision,
            reanudado_en = excluded.reanudado_en,
            reanudado_por_usuario_id = excluded.reanudado_por_usuario_id,
            updated_at = excluded.updated_at`,
    );
  }

  async insertIncident(record: IncidentRecord, communicationControl: CommunicationControlRecord | null = null): Promise<void> {
    const insertQuery = this.db.insert(incidenciasFacturacion).values({
      id: record.id,
      clienteId: record.clienteId,
      facturaId: record.facturaId,
      discrepanciaCobroId: record.discrepanciaCobroId,
      origen: record.origen,
      claveOrigenUnica: record.claveOrigenUnica,
      titulo: record.titulo,
      descripcion: record.descripcion,
      motivo: record.motivo,
      fechaApertura: record.fechaApertura,
      fechaRevision: record.fechaRevision,
      prioridad: record.prioridad,
      estado: record.estado,
      recordatoriosPausados: toInt(record.recordatoriosPausados),
      resolucion: record.resolucion,
      fechaResolucion: record.fechaResolucion,
      creadoPorUsuarioId: record.creadoPorUsuarioId,
      asignadoAUsuarioId: record.asignadoAUsuarioId,
      resueltoPorUsuarioId: record.resueltoPorUsuarioId,
      version: record.version,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });

    if (communicationControl === null) {
      await insertQuery;
      return;
    }

    const incidentExists = sql`EXISTS (SELECT 1 FROM incidencias_facturacion gi WHERE gi.id = ${record.id})`;
    await this.db.$client.batch([
      toD1Statement(this.db, insertQuery),
      this.communicationControlUpsert(communicationControl, incidentExists),
    ]);
  }

  async updateIncident(
    id: string,
    expectedVersion: number,
    changes: Partial<
      Pick<
        IncidentRecord,
        | 'titulo'
        | 'descripcion'
        | 'motivo'
        | 'prioridad'
        | 'estado'
        | 'fechaRevision'
        | 'asignadoAUsuarioId'
        | 'recordatoriosPausados'
        | 'resolucion'
        | 'fechaResolucion'
        | 'resueltoPorUsuarioId'
      >
    >,
    now: string,
    communicationControl: CommunicationControlRecord | null = null,
  ): Promise<IncidentView | null> {
    const updateSet: Record<string, unknown> = {
      version: sql`${incidenciasFacturacion.version} + 1`,
      updatedAt: now,
    };
    if (changes.titulo !== undefined) updateSet['titulo'] = changes.titulo;
    if (changes.descripcion !== undefined) updateSet['descripcion'] = changes.descripcion;
    if (changes.motivo !== undefined) updateSet['motivo'] = changes.motivo;
    if (changes.prioridad !== undefined) updateSet['prioridad'] = changes.prioridad;
    if (changes.estado !== undefined) updateSet['estado'] = changes.estado;
    if (changes.fechaRevision !== undefined) updateSet['fechaRevision'] = changes.fechaRevision;
    if (changes.asignadoAUsuarioId !== undefined) updateSet['asignadoAUsuarioId'] = changes.asignadoAUsuarioId;
    if (changes.recordatoriosPausados !== undefined) {
      updateSet['recordatoriosPausados'] = toInt(changes.recordatoriosPausados);
    }
    if (changes.resolucion !== undefined) updateSet['resolucion'] = changes.resolucion;
    if (changes.fechaResolucion !== undefined) updateSet['fechaResolucion'] = changes.fechaResolucion;
    if (changes.resueltoPorUsuarioId !== undefined) updateSet['resueltoPorUsuarioId'] = changes.resueltoPorUsuarioId;

    const whereCurrent = and(eq(incidenciasFacturacion.id, id), eq(incidenciasFacturacion.version, expectedVersion));

    if (communicationControl === null) {
      const updated = await this.db
        .update(incidenciasFacturacion)
        .set(updateSet)
        .where(whereCurrent)
        .returning({ id: incidenciasFacturacion.id });
      if (updated.length === 0) return null;
      return this.findIncidentById(id);
    }

    // El control de comunicación solo se escribe si la incidencia se actualizó en este mismo batch.
    const incidentWasUpdated = sql`EXISTS (
      SELECT 1 FROM incidencias_facturacion gi
      WHERE gi.id = ${id} AND gi.version = ${expectedVersion + 1} AND gi.updated_at = ${now}
    )`;
    const results = await this.db.$client.batch([
      toD1Statement(this.db, this.db.update(incidenciasFacturacion).set(updateSet).where(whereCurrent)),
      this.communicationControlUpsert(communicationControl, incidentWasUpdated),
    ]);
    if ((results[0]?.meta?.changes ?? 0) !== 1) return null;
    return this.findIncidentById(id);
  }

  /* ---------------------------------- Expedientes incobrables ---------------------------------- */

  async findBadDebtCaseClientId(caseId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ clienteId: expedientesIncobrables.clienteId })
      .from(expedientesIncobrables)
      .where(eq(expedientesIncobrables.id, caseId))
      .limit(1);
    return row?.clienteId ?? null;
  }

  async findBadDebtApprovalFacts(caseId: string): Promise<BadDebtApprovalFactsRecord | null> {
    const [row] = await this.db
      .select({
        id: expedientesIncobrables.id,
        facturaId: expedientesIncobrables.facturaId,
        clienteId: expedientesIncobrables.clienteId,
        estado: expedientesIncobrables.estado,
        solicitadoPorUsuarioId: expedientesIncobrables.solicitadoPorUsuarioId,
        importeMonedaBaseCents: expedientesIncobrables.importeMonedaBaseCents,
      })
      .from(expedientesIncobrables)
      .where(eq(expedientesIncobrables.id, caseId))
      .limit(1);
    return row ?? null;
  }

  async listBadDebtCases(
    query: ListBadDebtCasesQuery,
    scope: AccessScopeFilter,
  ): Promise<{ items: BadDebtCaseView[]; total: number }> {
    const conditions: SQL[] = [];
    const scopeSql = clientScopeCondition(scope, expedientesIncobrables.clienteId);
    if (scopeSql !== undefined) conditions.push(scopeSql);
    if (query.estado !== undefined) conditions.push(eq(expedientesIncobrables.estado, query.estado));
    if (query.clienteId !== undefined) conditions.push(eq(expedientesIncobrables.clienteId, query.clienteId));
    if (query.facturaId !== undefined) conditions.push(eq(expedientesIncobrables.facturaId, query.facturaId));
    if (query.q !== undefined && query.q.length > 0) {
      const pattern = likePattern(query.q);
      conditions.push(
        sql`(
          lower(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'
          OR lower(COALESCE(${facturas.numeroFactura}, '')) LIKE ${pattern} ESCAPE '\\'
          OR lower(${expedientesIncobrables.justificacion}) LIKE ${pattern} ESCAPE '\\'
        )`,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [countRow] = await this.db
      .select({ total: sql<number>`count(*)` })
      .from(expedientesIncobrables)
      .innerJoin(clientes, eq(clientes.id, expedientesIncobrables.clienteId))
      .innerJoin(facturas, eq(facturas.id, expedientesIncobrables.facturaId))
      .where(whereClause);
    const total = Number(countRow?.total ?? 0);
    if (total === 0) return { items: [], total: 0 };

    const rows = await this.db
      .select({
        exp: expedientesIncobrables,
        facturaNumero: facturas.numeroFactura,
        facturaEstado: facturas.estado,
        facturaSaldoPendienteCents: facturas.saldoPendienteCents,
        clienteNombre: clientes.nombre,
      })
      .from(expedientesIncobrables)
      .innerJoin(clientes, eq(clientes.id, expedientesIncobrables.clienteId))
      .innerJoin(facturas, eq(facturas.id, expedientesIncobrables.facturaId))
      .where(whereClause)
      .orderBy(desc(expedientesIncobrables.fechaSolicitud), desc(expedientesIncobrables.createdAt))
      .limit(query.pageSize)
      .offset(offset);

    return {
      items: rows.map((r) => ({
        id: r.exp.id,
        facturaId: r.exp.facturaId,
        facturaNumero: r.facturaNumero ?? null,
        facturaEstado: r.facturaEstado as EstadoFactura,
        facturaSaldoPendienteCents: r.facturaSaldoPendienteCents,
        clienteId: r.exp.clienteId,
        clienteNombre: r.clienteNombre,
        fechaSolicitud: r.exp.fechaSolicitud as BusinessDate,
        fechaDeclaracion: (r.exp.fechaDeclaracion as BusinessDate | null) ?? null,
        justificacion: r.exp.justificacion,
        documentacion: r.exp.documentacion,
        importeIncobrableCents: r.exp.importeIncobrableCents,
        divisa: r.exp.divisa,
        importeMonedaBaseCents: r.exp.importeMonedaBaseCents,
        monedaBaseSnapshot: r.exp.monedaBaseSnapshot,
        estado: r.exp.estado,
        solicitadoPorUsuarioId: r.exp.solicitadoPorUsuarioId,
        resueltoPorUsuarioId: r.exp.resueltoPorUsuarioId,
        resueltoEn: r.exp.resueltoEn,
        comentariosResolucion: r.exp.comentariosResolucion,
        version: r.exp.version,
        createdAt: r.exp.createdAt,
        updatedAt: r.exp.updatedAt,
      })),
      total,
    };
  }

  async listBadDebtCasesByInvoiceId(facturaId: string): Promise<BadDebtCaseView[]> {
    const rows = await this.db
      .select({
        exp: expedientesIncobrables,
        facturaNumero: facturas.numeroFactura,
        facturaEstado: facturas.estado,
        facturaSaldoPendienteCents: facturas.saldoPendienteCents,
        clienteNombre: clientes.nombre,
      })
      .from(expedientesIncobrables)
      .innerJoin(clientes, eq(clientes.id, expedientesIncobrables.clienteId))
      .innerJoin(facturas, eq(facturas.id, expedientesIncobrables.facturaId))
      .where(eq(expedientesIncobrables.facturaId, facturaId))
      .orderBy(desc(expedientesIncobrables.fechaSolicitud), desc(expedientesIncobrables.createdAt));

    return rows.map((r) => ({
      id: r.exp.id,
      facturaId: r.exp.facturaId,
      facturaNumero: r.facturaNumero ?? null,
      facturaEstado: r.facturaEstado as EstadoFactura,
      facturaSaldoPendienteCents: r.facturaSaldoPendienteCents,
      clienteId: r.exp.clienteId,
      clienteNombre: r.clienteNombre,
      fechaSolicitud: r.exp.fechaSolicitud as BusinessDate,
      fechaDeclaracion: (r.exp.fechaDeclaracion as BusinessDate | null) ?? null,
      justificacion: r.exp.justificacion,
      documentacion: r.exp.documentacion,
      importeIncobrableCents: r.exp.importeIncobrableCents,
      divisa: r.exp.divisa,
      importeMonedaBaseCents: r.exp.importeMonedaBaseCents,
      monedaBaseSnapshot: r.exp.monedaBaseSnapshot,
      estado: r.exp.estado,
      solicitadoPorUsuarioId: r.exp.solicitadoPorUsuarioId,
      resueltoPorUsuarioId: r.exp.resueltoPorUsuarioId,
      resueltoEn: r.exp.resueltoEn,
      comentariosResolucion: r.exp.comentariosResolucion,
      version: r.exp.version,
      createdAt: r.exp.createdAt,
      updatedAt: r.exp.updatedAt,
    }));
  }

  async findBadDebtCaseById(id: string): Promise<BadDebtCaseView | null> {
    const [r] = await this.db
      .select({
        exp: expedientesIncobrables,
        facturaNumero: facturas.numeroFactura,
        facturaEstado: facturas.estado,
        facturaSaldoPendienteCents: facturas.saldoPendienteCents,
        clienteNombre: clientes.nombre,
      })
      .from(expedientesIncobrables)
      .innerJoin(clientes, eq(clientes.id, expedientesIncobrables.clienteId))
      .innerJoin(facturas, eq(facturas.id, expedientesIncobrables.facturaId))
      .where(eq(expedientesIncobrables.id, id))
      .limit(1);
    if (!r) return null;
    return {
      id: r.exp.id,
      facturaId: r.exp.facturaId,
      facturaNumero: r.facturaNumero ?? null,
      facturaEstado: r.facturaEstado as EstadoFactura,
      facturaSaldoPendienteCents: r.facturaSaldoPendienteCents,
      clienteId: r.exp.clienteId,
      clienteNombre: r.clienteNombre,
      fechaSolicitud: r.exp.fechaSolicitud as BusinessDate,
      fechaDeclaracion: (r.exp.fechaDeclaracion as BusinessDate | null) ?? null,
      justificacion: r.exp.justificacion,
      documentacion: r.exp.documentacion,
      importeIncobrableCents: r.exp.importeIncobrableCents,
      divisa: r.exp.divisa,
      importeMonedaBaseCents: r.exp.importeMonedaBaseCents,
      monedaBaseSnapshot: r.exp.monedaBaseSnapshot,
      estado: r.exp.estado,
      solicitadoPorUsuarioId: r.exp.solicitadoPorUsuarioId,
      resueltoPorUsuarioId: r.exp.resueltoPorUsuarioId,
      resueltoEn: r.exp.resueltoEn,
      comentariosResolucion: r.exp.comentariosResolucion,
      version: r.exp.version,
      createdAt: r.exp.createdAt,
      updatedAt: r.exp.updatedAt,
    };
  }

  async insertBadDebtCase(record: BadDebtCaseRecord): Promise<{ ok: true } | { ok: false; reason: 'ACTIVE_CASE_EXISTS' }> {
    try {
      await this.db.insert(expedientesIncobrables).values({
        id: record.id,
        facturaId: record.facturaId,
        clienteId: record.clienteId,
        fechaSolicitud: record.fechaSolicitud,
        fechaDeclaracion: record.fechaDeclaracion,
        justificacion: record.justificacion,
        documentacion: record.documentacion,
        importeIncobrableCents: record.importeIncobrableCents,
        divisa: record.divisa,
        importeMonedaBaseCents: record.importeMonedaBaseCents,
        monedaBaseSnapshot: record.monedaBaseSnapshot,
        estado: record.estado,
        solicitadoPorUsuarioId: record.solicitadoPorUsuarioId,
        resueltoPorUsuarioId: record.resueltoPorUsuarioId,
        resueltoEn: record.resueltoEn,
        comentariosResolucion: record.comentariosResolucion,
        version: record.version,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      });
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, reason: 'ACTIVE_CASE_EXISTS' };
      }
      throw error;
    }
  }

  async approveBadDebtAtomically(cmd: PersistApproveBadDebtCommand): Promise<boolean> {
    const nextCaseVersion = cmd.expectedCaseVersion + 1;
    const caseApproved = sql`EXISTS (SELECT 1 FROM expedientes_incobrables ge WHERE ge.id = ${cmd.caseId} AND ge.version = ${nextCaseVersion} AND ge.estado = 'APROBADO')`;

    const statements: D1PreparedStatement[] = [
      toD1Statement(
        this.db,
        sql`UPDATE expedientes_incobrables
            SET estado = 'APROBADO',
                fecha_declaracion = ${cmd.fechaDeclaracion},
                resuelto_por_usuario_id = ${cmd.resueltoPorUsuarioId},
                resuelto_en = ${cmd.now},
                comentarios_resolucion = ${cmd.comentariosResolucion},
                version = version + 1,
                updated_at = ${cmd.now}
            WHERE id = ${cmd.caseId}
              AND version = ${cmd.expectedCaseVersion}
              AND estado = 'PENDIENTE'
              AND EXISTS (
                SELECT 1 FROM facturas gf
                WHERE gf.id = ${cmd.facturaId}
                  AND gf.version = ${cmd.expectedInvoiceVersion}
                  AND gf.estado IN ('EMITIDA', 'VENCIDA')
                  AND gf.saldo_pendiente_cents > 0
              )`,
      ),
      toD1Statement(
        this.db,
        sql`UPDATE facturas
            SET estado = 'INCOBRABLE',
                motivo_estado = ${cmd.motivoEstadoFactura},
                version = version + 1,
                updated_at = ${cmd.now}
            WHERE id = ${cmd.facturaId}
              AND version = ${cmd.expectedInvoiceVersion}
              AND ${caseApproved}`,
      ),
    ];

    const results = await this.db.$client.batch(statements);
    return (results[0]?.meta?.changes ?? 0) === 1;
  }

  async rejectBadDebtCase(
    id: string,
    expectedVersion: number,
    resueltoPorUsuarioId: string,
    comentariosResolucion: string,
    now: string,
  ): Promise<BadDebtCaseView | null> {
    const updated = await this.db
      .update(expedientesIncobrables)
      .set({
        estado: 'RECHAZADO',
        resueltoPorUsuarioId,
        resueltoEn: now,
        comentariosResolucion,
        version: sql`${expedientesIncobrables.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(expedientesIncobrables.id, id),
          eq(expedientesIncobrables.version, expectedVersion),
          eq(expedientesIncobrables.estado, 'PENDIENTE'),
        ),
      )
      .returning({ id: expedientesIncobrables.id });

    if (updated.length === 0) return null;
    return this.findBadDebtCaseById(id);
  }

  async findUserRefs(ids: readonly string[]): Promise<Map<string, UserRef>> {
    const uniqueIds = [...new Set(ids.filter((id) => id.length > 0))];
    const map = new Map<string, UserRef>();
    if (uniqueIds.length === 0) return map;
    const rows = await this.db
      .select({ id: usuarios.id, nombre: usuarios.nombre, email: usuarios.email })
      .from(usuarios)
      .where(inArray(usuarios.id, uniqueIds));
    for (const r of rows) {
      map.set(r.id, { id: r.id, nombre: r.nombre, email: r.email });
    }
    return map;
  }
}
