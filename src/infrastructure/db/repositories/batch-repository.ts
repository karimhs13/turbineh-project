import { and, asc, count, desc, eq, getTableColumns, gte, inArray, isNotNull, isNull, lt, lte, ne, sql, type SQL } from 'drizzle-orm';
import type {
  BatchTaskInsert,
  BatchTaskItemRecord,
  BatchTaskItemUpsert,
  BatchTaskRecord,
  BatchTaskUpdate,
  DeferredDeliveryCandidate,
  ExpiredDelegationCandidate,
  IBatchTaskRepository,
  IMaintenanceQueryPort,
  IRecurringBillingQueryPort,
  IReminderQueryPort,
  ISystemHealthQueryPort,
  ListBatchTasksFilter,
  OverdueInvoiceCandidate,
  ReactivationSubscriptionCandidate,
  RecurringSubscriptionCandidate,
  ReminderInvoiceDbCandidate,
} from '../../../application/batch/ports';
import type { EstadoItemBatch, TipoProcesoBatch } from '../../../shared/batch';
import type { BusinessDate } from '../../../shared/datetime';
import type { BatchDeliveriesSummary, ConnectorHealthStats } from '../../../shared/schemas/batch';
import type { ComponentCheck } from '../../../shared/schemas/health';
import type { AppDatabase } from '../client';
import {
  categoriasFactura,
  clientes,
  datosFiscales,
  delegacionesTemporales,
  facturas,
  facturasControlComunicacion,
  intentosEnvio,
  planesTarifarios,
  registrosEnvio,
  suscripciones,
  systemMeta,
  tareasBatch,
  tareasBatchItems,
  usuarios,
  type TareaBatchItemRow,
  type TareaBatchRow,
} from '../schema';
import { toBool } from './scope-sql';

function parseJsonRecord(raw: string | null): Record<string, unknown> | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function toTaskRecord(row: TareaBatchRow, iniciadoPorNombre: string | null): BatchTaskRecord {
  return {
    id: row.id,
    nombre: row.nombre,
    tipoProceso: row.tipoProceso,
    origen: row.origen,
    fechaNegocio: row.fechaNegocio as BusinessDate,
    periodoObjetivo: row.periodoObjetivo,
    claveIdempotencia: row.claveIdempotencia,
    estado: row.estado,
    fechaInicio: row.fechaInicio,
    fechaFin: row.fechaFin,
    duracionMs: row.duracionMs,
    numeroReintentos: row.numeroReintentos,
    totalElementos: row.totalElementos,
    elementosProcesados: row.elementosProcesados,
    elementosExitosos: row.elementosExitosos,
    elementosOmitidos: row.elementosOmitidos,
    elementosFallidos: row.elementosFallidos,
    falloForzadoEnIndice: row.falloForzadoEnIndice,
    motivoFalloGlobal: row.motivoFalloGlobal,
    resumen: parseJsonRecord(row.resumenJson),
    iniciadoPorUsuarioId: row.iniciadoPorUsuarioId,
    iniciadoPorNombre,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toItemRecord(
  row: TareaBatchItemRow,
  clienteNombre: string | null,
  facturaNumero: string | null,
): BatchTaskItemRecord {
  return {
    id: row.id,
    tareaBatchId: row.tareaBatchId,
    claveElemento: row.claveElemento,
    claveIdempotenciaGlobal: row.claveIdempotenciaGlobal,
    orden: row.orden,
    entidadTipo: row.entidadTipo,
    entidadId: row.entidadId,
    clienteId: row.clienteId,
    clienteNombre,
    suscripcionId: row.suscripcionId,
    facturaId: row.facturaId,
    facturaNumero,
    estado: row.estado,
    codigoResultado: row.codigoResultado,
    detalle: row.detalle,
    datos: parseJsonRecord(row.datosJson),
    procesadoEn: row.procesadoEn,
  };
}

function elapsedSince(startedAt: number): number {
  return Math.max(0, Math.round(Date.now() - startedAt));
}

function buildConnectorStats(
  canal: 'EMAIL' | 'WHATSAPP',
  row: { total: number; exitosos: number; rebotes: number; erroresConector: number } | undefined,
): ConnectorHealthStats {
  const total = Number(row?.total ?? 0);
  const exitosos = Number(row?.exitosos ?? 0);
  const rebotes = Number(row?.rebotes ?? 0);
  const erroresConector = Number(row?.erroresConector ?? 0);
  const tasaExitoPorcentaje = total === 0 ? 100 : Math.round((exitosos / total) * 1000) / 10;
  const estado: 'OPERATIVO' | 'DEGRADADO' = erroresConector > 0 ? 'DEGRADADO' : 'OPERATIVO';
  return {
    canal,
    estado,
    totalIntentos7d: total,
    exitosos7d: exitosos,
    rebotes7d: rebotes,
    erroresConector7d: erroresConector,
    tasaExitoPorcentaje,
  };
}

/**
 * Repositorio D1 para `tareas_batch`, `tareas_batch_items`, consultas de candidatos batch
 * (facturación mensual, recordatorios y mantenimiento diario) y métricas del Panel de Salud (`FR-91`).
 */
export class BatchRepository
  implements
    IBatchTaskRepository,
    IRecurringBillingQueryPort,
    IReminderQueryPort,
    IMaintenanceQueryPort,
    ISystemHealthQueryPort
{
  constructor(
    private readonly db: AppDatabase,
    private readonly storage: R2Bucket,
  ) {}

  /* -------------------------------- IBatchTaskRepository -------------------------------- */

  private taskSelect() {
    return this.db
      .select({
        t: getTableColumns(tareasBatch),
        iniciadoPorNombre: usuarios.nombre,
      })
      .from(tareasBatch)
      .leftJoin(usuarios, eq(usuarios.id, tareasBatch.iniciadoPorUsuarioId));
  }

  private itemSelect() {
    return this.db
      .select({
        i: getTableColumns(tareasBatchItems),
        clienteNombre: clientes.nombre,
        facturaNumero: facturas.numeroFactura,
      })
      .from(tareasBatchItems)
      .leftJoin(clientes, eq(clientes.id, tareasBatchItems.clienteId))
      .leftJoin(facturas, eq(facturas.id, tareasBatchItems.facturaId));
  }

  async findById(id: string): Promise<BatchTaskRecord | null> {
    const row = await this.taskSelect().where(eq(tareasBatch.id, id)).get();
    return row ? toTaskRecord(row.t, row.iniciadoPorNombre) : null;
  }

  async findByIdempotencyKey(claveIdempotencia: string): Promise<BatchTaskRecord | null> {
    const row = await this.taskSelect().where(eq(tareasBatch.claveIdempotencia, claveIdempotencia)).get();
    return row ? toTaskRecord(row.t, row.iniciadoPorNombre) : null;
  }

  async findLatestByProcess(tipoProceso: TipoProcesoBatch): Promise<BatchTaskRecord | null> {
    const row = await this.taskSelect()
      .where(eq(tareasBatch.tipoProceso, tipoProceso))
      .orderBy(desc(tareasBatch.createdAt), desc(tareasBatch.id))
      .limit(1)
      .get();
    return row ? toTaskRecord(row.t, row.iniciadoPorNombre) : null;
  }

  async findLatestCron(): Promise<BatchTaskRecord | null> {
    const row = await this.taskSelect()
      .where(eq(tareasBatch.origen, 'CRON'))
      .orderBy(desc(tareasBatch.createdAt), desc(tareasBatch.id))
      .limit(1)
      .get();
    return row ? toTaskRecord(row.t, row.iniciadoPorNombre) : null;
  }

  async list(filter: ListBatchTasksFilter): Promise<{ items: BatchTaskRecord[]; total: number }> {
    const conditions: SQL[] = [];
    if (filter.tipoProceso !== undefined) conditions.push(eq(tareasBatch.tipoProceso, filter.tipoProceso));
    if (filter.estado !== undefined) conditions.push(eq(tareasBatch.estado, filter.estado));
    if (filter.origen !== undefined) conditions.push(eq(tareasBatch.origen, filter.origen));
    if (filter.fechaDesde !== undefined) conditions.push(gte(tareasBatch.fechaNegocio, filter.fechaDesde));
    if (filter.fechaHasta !== undefined) conditions.push(lte(tareasBatch.fechaNegocio, filter.fechaHasta));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, totals] = await Promise.all([
      this.taskSelect()
        .where(where)
        .orderBy(desc(tareasBatch.fechaNegocio), desc(tareasBatch.createdAt), desc(tareasBatch.id))
        .limit(filter.limit)
        .offset(filter.offset),
      this.db.select({ total: count() }).from(tareasBatch).where(where),
    ]);

    return {
      items: rows.map((r) => toTaskRecord(r.t, r.iniciadoPorNombre)),
      total: Number(totals[0]?.total ?? 0),
    };
  }

  async insertTask(record: BatchTaskInsert): Promise<void> {
    await this.db.insert(tareasBatch).values({
      id: record.id,
      nombre: record.nombre,
      tipoProceso: record.tipoProceso,
      origen: record.origen,
      fechaNegocio: record.fechaNegocio,
      periodoObjetivo: record.periodoObjetivo,
      claveIdempotencia: record.claveIdempotencia,
      estado: record.estado,
      fechaInicio: record.fechaInicio,
      fechaFin: null,
      duracionMs: null,
      numeroReintentos: 0,
      totalElementos: record.totalElementos,
      elementosProcesados: 0,
      elementosExitosos: 0,
      elementosOmitidos: 0,
      elementosFallidos: 0,
      falloForzadoEnIndice: record.falloForzadoEnIndice,
      motivoFalloGlobal: null,
      resumenJson: record.resumen === undefined || record.resumen === null ? null : JSON.stringify(record.resumen),
      iniciadoPorUsuarioId: record.iniciadoPorUsuarioId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }

  async updateTask(id: string, changes: BatchTaskUpdate): Promise<BatchTaskRecord> {
    await this.db
      .update(tareasBatch)
      .set({
        ...(changes.origen === undefined ? {} : { origen: changes.origen }),
        ...(changes.estado === undefined ? {} : { estado: changes.estado }),
        ...(changes.fechaFin === undefined ? {} : { fechaFin: changes.fechaFin }),
        ...(changes.duracionMs === undefined ? {} : { duracionMs: changes.duracionMs }),
        ...(changes.numeroReintentos === undefined ? {} : { numeroReintentos: changes.numeroReintentos }),
        ...(changes.totalElementos === undefined ? {} : { totalElementos: changes.totalElementos }),
        ...(changes.elementosProcesados === undefined ? {} : { elementosProcesados: changes.elementosProcesados }),
        ...(changes.elementosExitosos === undefined ? {} : { elementosExitosos: changes.elementosExitosos }),
        ...(changes.elementosOmitidos === undefined ? {} : { elementosOmitidos: changes.elementosOmitidos }),
        ...(changes.elementosFallidos === undefined ? {} : { elementosFallidos: changes.elementosFallidos }),
        ...(changes.falloForzadoEnIndice === undefined ? {} : { falloForzadoEnIndice: changes.falloForzadoEnIndice }),
        ...(changes.motivoFalloGlobal === undefined ? {} : { motivoFalloGlobal: changes.motivoFalloGlobal }),
        ...(changes.resumen === undefined
          ? {}
          : { resumenJson: changes.resumen === null ? null : JSON.stringify(changes.resumen) }),
        updatedAt: changes.updatedAt,
      })
      .where(eq(tareasBatch.id, id));

    const updated = await this.findById(id);
    if (updated === null) {
      throw new Error(`No se encontró la tarea batch ${id} tras actualizar.`);
    }
    return updated;
  }

  async listItems(
    tareaBatchId: string,
    filter: { estadoItem?: EstadoItemBatch | undefined; limit: number; offset: number },
  ): Promise<{ items: BatchTaskItemRecord[]; total: number }> {
    const conditions: SQL[] = [eq(tareasBatchItems.tareaBatchId, tareaBatchId)];
    if (filter.estadoItem !== undefined) conditions.push(eq(tareasBatchItems.estado, filter.estadoItem));
    const where = and(...conditions);

    const [rows, totals] = await Promise.all([
      this.itemSelect()
        .where(where)
        .orderBy(asc(tareasBatchItems.orden), asc(tareasBatchItems.id))
        .limit(filter.limit)
        .offset(filter.offset),
      this.db.select({ total: count() }).from(tareasBatchItems).where(where),
    ]);

    return {
      items: rows.map((r) => toItemRecord(r.i, r.clienteNombre, r.facturaNumero)),
      total: Number(totals[0]?.total ?? 0),
    };
  }

  async findAllItems(tareaBatchId: string): Promise<BatchTaskItemRecord[]> {
    const rows = await this.itemSelect()
      .where(eq(tareasBatchItems.tareaBatchId, tareaBatchId))
      .orderBy(asc(tareasBatchItems.orden), asc(tareasBatchItems.id));
    return rows.map((r) => toItemRecord(r.i, r.clienteNombre, r.facturaNumero));
  }

  async upsertItem(item: BatchTaskItemUpsert): Promise<void> {
    await this.db
      .insert(tareasBatchItems)
      .values({
        id: item.id,
        tareaBatchId: item.tareaBatchId,
        claveElemento: item.claveElemento,
        claveIdempotenciaGlobal: item.claveIdempotenciaGlobal,
        orden: item.orden,
        entidadTipo: item.entidadTipo,
        entidadId: item.entidadId,
        clienteId: item.clienteId,
        suscripcionId: item.suscripcionId,
        facturaId: item.facturaId,
        estado: item.estado,
        codigoResultado: item.codigoResultado,
        detalle: item.detalle,
        datosJson: item.datos === null ? null : JSON.stringify(item.datos),
        procesadoEn: item.procesadoEn,
      })
      .onConflictDoUpdate({
        target: [tareasBatchItems.tareaBatchId, tareasBatchItems.claveElemento],
        set: {
          orden: item.orden,
          clienteId: item.clienteId,
          suscripcionId: item.suscripcionId,
          facturaId: item.facturaId,
          estado: item.estado,
          codigoResultado: item.codigoResultado,
          detalle: item.detalle,
          datosJson: item.datos === null ? null : JSON.stringify(item.datos),
          procesadoEn: item.procesadoEn,
        },
      });
  }

  async countDeliveriesSummary(tareaBatchId: string): Promise<BatchDeliveriesSummary> {
    const row = await this.db
      .select({
        total: sql<number>`count(*)`,
        entregados: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'ENTREGADO' then 1 else 0 end), 0)`,
        enviados: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'ENVIADO' then 1 else 0 end), 0)`,
        pendientes: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'PENDIENTE' then 1 else 0 end), 0)`,
        aplazados: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'PENDIENTE' and ${registrosEnvio.aplazadoDesdeFecha} is not null then 1 else 0 end), 0)`,
        fallidos: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'FALLIDO' then 1 else 0 end), 0)`,
      })
      .from(registrosEnvio)
      .where(and(eq(registrosEnvio.tareaBatchId, tareaBatchId), eq(registrosEnvio.esPrueba, 0)))
      .get();

    return {
      total: Number(row?.total ?? 0),
      entregados: Number(row?.entregados ?? 0),
      enviados: Number(row?.enviados ?? 0),
      pendientes: Number(row?.pendientes ?? 0),
      aplazados: Number(row?.aplazados ?? 0),
      fallidos: Number(row?.fallidos ?? 0),
    };
  }

  /* -------------------------------- IRecurringBillingQueryPort -------------------------------- */

  async findActiveSubscriptions(): Promise<RecurringSubscriptionCandidate[]> {
    const rows = await this.db
      .select({
        s: getTableColumns(suscripciones),
        planNombre: planesTarifarios.nombre,
        clienteNombre: clientes.nombre,
        clienteEstado: clientes.estado,
        fiscal: getTableColumns(datosFiscales),
      })
      .from(suscripciones)
      .innerJoin(planesTarifarios, eq(planesTarifarios.id, suscripciones.planTarifarioId))
      .innerJoin(clientes, eq(clientes.id, suscripciones.clienteId))
      .leftJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
      .where(eq(suscripciones.estado, 'ACTIVA'))
      .orderBy(asc(suscripciones.fechaInicio), asc(suscripciones.id));

    return rows.map((r) => ({
      id: r.s.id,
      clienteId: r.s.clienteId,
      clienteNombre: r.clienteNombre,
      clienteEstado: r.clienteEstado,
      clienteFiscal:
        r.fiscal && r.fiscal.clienteId
          ? {
              idFiscal: r.fiscal.idFiscal,
              razonSocial: r.fiscal.razonSocial,
              direccionFiscal: r.fiscal.direccionFiscal,
              codigoPostal: r.fiscal.codigoPostal,
              ciudadFiscal: r.fiscal.ciudadFiscal,
              pais: r.fiscal.pais,
              divisa: r.fiscal.divisa,
              condicionesPagoDias: r.fiscal.condicionesPagoDias,
            }
          : null,
      planTarifarioId: r.s.planTarifarioId,
      planNombre: r.planNombre,
      responsableUsuarioId: r.s.responsableUsuarioId,
      creadoPorUsuarioId: r.s.creadoPorUsuarioId,
      fechaInicio: r.s.fechaInicio as BusinessDate,
      fechaBajaEfectiva: r.s.fechaBajaEfectiva as BusinessDate | null,
      tarifaAcordadaCents: r.s.tarifaAcordadaCents,
      divisa: r.s.divisa,
      condicionesPagoDias: r.s.condicionesPagoDias,
      estrategiaProrrateo: r.s.estrategiaProrrateo,
      prorrateoInicialCents: r.s.prorrateoInicialCents,
      prorrateoDiasFacturados: r.s.prorrateoDiasFacturados,
      prorrateoDiasMes: r.s.prorrateoDiasMes,
    }));
  }

  async findExistingRecurringInvoicesForPeriod(
    periodoFacturado: BusinessDate,
  ): Promise<Map<string, { id: string; numeroFactura: string | null }>> {
    const rows = await this.db
      .select({
        id: facturas.id,
        suscripcionId: facturas.suscripcionId,
        numeroFactura: facturas.numeroFactura,
      })
      .from(facturas)
      .where(
        and(
          eq(facturas.tipo, 'RECURRENTE'),
          eq(facturas.periodoFacturado, periodoFacturado),
          isNotNull(facturas.suscripcionId),
          ne(facturas.estado, 'ANULADA'),
          // NFR-47: un BORRADOR recurrente huérfano (caída entre inserción y emisión) no cuenta como emitida;
          // `createAndEmitRecurringInvoice` lo reclama y emite con numeración correlativa.
          ne(facturas.estado, 'BORRADOR'),
        ),
      );

    const map = new Map<string, { id: string; numeroFactura: string | null }>();
    for (const row of rows) {
      if (row.suscripcionId !== null) {
        map.set(row.suscripcionId, { id: row.id, numeroFactura: row.numeroFactura });
      }
    }
    return map;
  }

  async findDefaultRecurringCategoryId(): Promise<string | null> {
    const row = await this.db
      .select({ id: categoriasFactura.id })
      .from(categoriasFactura)
      .where(and(eq(categoriasFactura.nombreNormalizado, 'SERVICIOS_RECURRENTES'), eq(categoriasFactura.activa, 1)))
      .get();
    return row?.id ?? null;
  }

  /* -------------------------------- IReminderQueryPort -------------------------------- */

  async findDeferredDeliveriesDue(fechaNegocio: BusinessDate): Promise<DeferredDeliveryCandidate[]> {
    const rows = await this.db
      .select({
        id: registrosEnvio.id,
        facturaId: registrosEnvio.facturaId,
        facturaNumero: facturas.numeroFactura,
        facturaEstado: facturas.estado,
        facturaSaldoPendienteCents: facturas.saldoPendienteCents,
        clienteId: registrosEnvio.clienteId,
        clienteNombre: clientes.nombre,
        canal: registrosEnvio.canal,
        claveAviso: registrosEnvio.claveAviso,
        destinatario: registrosEnvio.destinatario,
        estado: registrosEnvio.estado,
        fechaProgramada: registrosEnvio.fechaProgramada,
        aplazadoDesdeFecha: registrosEnvio.aplazadoDesdeFecha,
        recordatoriosPausados: facturasControlComunicacion.recordatoriosPausados,
      })
      .from(registrosEnvio)
      .leftJoin(facturas, eq(facturas.id, registrosEnvio.facturaId))
      .leftJoin(clientes, eq(clientes.id, registrosEnvio.clienteId))
      .leftJoin(facturasControlComunicacion, eq(facturasControlComunicacion.facturaId, registrosEnvio.facturaId))
      .where(
        and(
          eq(registrosEnvio.estado, 'PENDIENTE'),
          eq(registrosEnvio.esPrueba, 0),
          lte(registrosEnvio.fechaProgramada, fechaNegocio),
          isNotNull(registrosEnvio.aplazadoDesdeFecha),
        ),
      )
      .orderBy(asc(registrosEnvio.fechaProgramada), asc(registrosEnvio.createdAt), asc(registrosEnvio.id));

    return rows.map((r) => ({
      id: r.id,
      facturaId: r.facturaId,
      facturaNumero: r.facturaNumero,
      facturaEstado: r.facturaEstado,
      facturaSaldoPendienteCents: r.facturaSaldoPendienteCents,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      canal: r.canal,
      claveAviso: r.claveAviso,
      destinatario: r.destinatario,
      estado: r.estado,
      fechaProgramada: r.fechaProgramada as BusinessDate,
      aplazadoDesdeFecha: r.aplazadoDesdeFecha as BusinessDate,
      recordatoriosPausados: toBool(r.recordatoriosPausados),
    }));
  }

  async findOpenInvoicesForReminders(): Promise<ReminderInvoiceDbCandidate[]> {
    const rows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        estado: facturas.estado,
        tipo: facturas.tipo,
        fechaEmision: facturas.fechaEmision,
        fechaVencimiento: facturas.fechaVencimiento,
        saldoPendienteCents: facturas.saldoPendienteCents,
        divisa: facturas.divisa,
        recordatoriosPausados: facturasControlComunicacion.recordatoriosPausados,
        datosFiscalesEmision: facturas.datosFiscalesEmision,
      })
      .from(facturas)
      .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
      .leftJoin(facturasControlComunicacion, eq(facturasControlComunicacion.facturaId, facturas.id))
      .where(
        and(
          inArray(facturas.estado, ['EMITIDA', 'VENCIDA']),
          ne(facturas.tipo, 'MIGRADA'),
          sql`${facturas.saldoPendienteCents} > 0`,
        ),
      )
      .orderBy(asc(facturas.fechaVencimiento), asc(facturas.id));

    return rows.map((r) => ({
      id: r.id,
      numeroFactura: r.numeroFactura,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      estado: r.estado,
      tipo: r.tipo,
      fechaEmision: r.fechaEmision as BusinessDate | null,
      fechaVencimiento: r.fechaVencimiento as BusinessDate,
      saldoPendienteCents: r.saldoPendienteCents,
      divisa: r.divisa,
      recordatoriosPausados: toBool(r.recordatoriosPausados),
      datosFiscalesEmision: r.datosFiscalesEmision,
    }));
  }

  async findExistingReminderDeliveryKeys(keys: readonly string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    const rows = await this.db
      .select({ claveIdempotencia: registrosEnvio.claveIdempotencia })
      .from(registrosEnvio)
      .where(and(inArray(registrosEnvio.claveIdempotencia, [...keys]), eq(registrosEnvio.esPrueba, 0)));
    const result = new Set<string>();
    for (const r of rows) {
      if (r.claveIdempotencia !== null) result.add(r.claveIdempotencia);
    }
    return result;
  }

  /* -------------------------------- IMaintenanceQueryPort -------------------------------- */

  async findOverdueCandidateInvoices(fechaNegocio: BusinessDate): Promise<OverdueInvoiceCandidate[]> {
    const rows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        fechaVencimiento: facturas.fechaVencimiento,
        saldoPendienteCents: facturas.saldoPendienteCents,
        divisa: facturas.divisa,
      })
      .from(facturas)
      .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
      .where(
        and(
          eq(facturas.estado, 'EMITIDA'),
          sql`${facturas.saldoPendienteCents} > 0`,
          lt(facturas.fechaVencimiento, fechaNegocio),
        ),
      )
      .orderBy(asc(facturas.fechaVencimiento), asc(facturas.id));

    return rows.map((r) => ({
      id: r.id,
      numeroFactura: r.numeroFactura,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      fechaVencimiento: r.fechaVencimiento as BusinessDate,
      saldoPendienteCents: r.saldoPendienteCents,
      divisa: r.divisa,
    }));
  }

  async findReactivationDueSubscriptions(fechaNegocio: BusinessDate): Promise<ReactivationSubscriptionCandidate[]> {
    const rows = await this.db
      .select({
        id: suscripciones.id,
        clienteId: suscripciones.clienteId,
        clienteNombre: clientes.nombre,
        planNombre: planesTarifarios.nombre,
        responsableUsuarioId: suscripciones.responsableUsuarioId,
        fechaReactivacionPrevista: suscripciones.fechaReactivacionPrevista,
        motivoPausa: suscripciones.motivoPausa,
      })
      .from(suscripciones)
      .innerJoin(clientes, eq(clientes.id, suscripciones.clienteId))
      .innerJoin(planesTarifarios, eq(planesTarifarios.id, suscripciones.planTarifarioId))
      .where(
        and(
          eq(suscripciones.estado, 'SUSPENDIDA'),
          isNotNull(suscripciones.fechaReactivacionPrevista),
          lte(suscripciones.fechaReactivacionPrevista, fechaNegocio),
          isNull(suscripciones.avisoReactivacionEmitidoEn),
        ),
      )
      .orderBy(asc(suscripciones.fechaReactivacionPrevista), asc(suscripciones.id));

    return rows.map((r) => ({
      id: r.id,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      planNombre: r.planNombre,
      responsableUsuarioId: r.responsableUsuarioId,
      fechaReactivacionPrevista: r.fechaReactivacionPrevista as BusinessDate,
      motivoPausa: r.motivoPausa,
    }));
  }

  async markSubscriptionReactivationNotified(suscripcionId: string, notifiedAt: string): Promise<boolean> {
    const row = await this.db
      .update(suscripciones)
      .set({
        avisoReactivacionEmitidoEn: notifiedAt,
        updatedAt: notifiedAt,
      })
      .where(
        and(
          eq(suscripciones.id, suscripcionId),
          eq(suscripciones.estado, 'SUSPENDIDA'),
          isNull(suscripciones.avisoReactivacionEmitidoEn),
        ),
      )
      .returning({ id: suscripciones.id })
      .get();
    return row !== undefined;
  }

  async findExpiredDelegations(fechaNegocio: BusinessDate): Promise<ExpiredDelegationCandidate[]> {
    const rows = await this.db
      .select({
        id: delegacionesTemporales.id,
        cedenteUsuarioId: delegacionesTemporales.cedenteUsuarioId,
        receptorUsuarioId: delegacionesTemporales.receptorUsuarioId,
        clienteId: delegacionesTemporales.clienteId,
        clienteNombre: clientes.nombre,
        fechaInicio: delegacionesTemporales.fechaInicio,
        fechaFin: delegacionesTemporales.fechaFin,
      })
      .from(delegacionesTemporales)
      .leftJoin(clientes, eq(clientes.id, delegacionesTemporales.clienteId))
      .where(and(eq(delegacionesTemporales.activa, 1), lt(delegacionesTemporales.fechaFin, fechaNegocio)))
      .orderBy(asc(delegacionesTemporales.fechaFin), asc(delegacionesTemporales.id));

    return rows.map((r) => ({
      id: r.id,
      cedenteUsuarioId: r.cedenteUsuarioId,
      receptorUsuarioId: r.receptorUsuarioId,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      fechaInicio: r.fechaInicio as BusinessDate,
      fechaFin: r.fechaFin as BusinessDate,
    }));
  }

  async expireDelegation(delegacionId: string, finalizedAt: string, motivo: string): Promise<boolean> {
    const row = await this.db
      .update(delegacionesTemporales)
      .set({
        activa: 0,
        finalizadaEn: finalizedAt,
        motivoFinalizacion: motivo,
        updatedAt: finalizedAt,
      })
      .where(and(eq(delegacionesTemporales.id, delegacionId), eq(delegacionesTemporales.activa, 1)))
      .returning({ id: delegacionesTemporales.id })
      .get();
    return row !== undefined;
  }

  /* -------------------------------- ISystemHealthQueryPort -------------------------------- */

  async checkD1(): Promise<ComponentCheck> {
    const startedAt = Date.now();
    try {
      const row = await this.db
        .select({ value: systemMeta.value })
        .from(systemMeta)
        .where(eq(systemMeta.key, 'schema_version'))
        .get();
      return { status: 'ok', latencyMs: elapsedSince(startedAt), schemaVersion: row?.value ?? null };
    } catch {
      return {
        status: 'error',
        latencyMs: elapsedSince(startedAt),
        schemaVersion: null,
        error: 'No se pudo consultar la base de datos D1.',
      };
    }
  }

  async checkR2(): Promise<ComponentCheck> {
    const startedAt = Date.now();
    try {
      await this.storage.list({ limit: 1 });
      return { status: 'ok', latencyMs: elapsedSince(startedAt) };
    } catch {
      return {
        status: 'error',
        latencyMs: elapsedSince(startedAt),
        error: 'No se pudo acceder al almacenamiento R2.',
      };
    }
  }

  async getBatchStatsLast7Days(sinceIso: string): Promise<{
    totalEjecuciones: number;
    completadas: number;
    completadasConErrores: number;
    fallidas: number;
    duracionMediaMs: number | null;
  }> {
    const row = await this.db
      .select({
        totalEjecuciones: sql<number>`count(*)`,
        completadas: sql<number>`coalesce(sum(case when ${tareasBatch.estado} = 'COMPLETADA' then 1 else 0 end), 0)`,
        completadasConErrores: sql<number>`coalesce(sum(case when ${tareasBatch.estado} = 'COMPLETADA_CON_ERRORES' then 1 else 0 end), 0)`,
        fallidas: sql<number>`coalesce(sum(case when ${tareasBatch.estado} = 'FALLIDA' then 1 else 0 end), 0)`,
        duracionMediaMs: sql<number | null>`avg(${tareasBatch.duracionMs})`,
      })
      .from(tareasBatch)
      .where(gte(tareasBatch.createdAt, sinceIso))
      .get();

    const avg = row?.duracionMediaMs;
    return {
      totalEjecuciones: Number(row?.totalEjecuciones ?? 0),
      completadas: Number(row?.completadas ?? 0),
      completadasConErrores: Number(row?.completadasConErrores ?? 0),
      fallidas: Number(row?.fallidas ?? 0),
      duracionMediaMs: avg === null || avg === undefined ? null : Math.max(0, Math.round(Number(avg))),
    };
  }

  async getCommunicationsHealthStats(sinceIso: string): Promise<{
    pendientesTotal: number;
    aplazadosFestivo: number;
    fallidosUltimos7Dias: number;
    entregadosUltimos7Dias: number;
    conectores: {
      EMAIL: ConnectorHealthStats;
      WHATSAPP: ConnectorHealthStats;
    };
  }> {
    const [queueRow, recentRow, connectorRows] = await Promise.all([
      this.db
        .select({
          pendientesTotal: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'PENDIENTE' then 1 else 0 end), 0)`,
          aplazadosFestivo: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'PENDIENTE' and ${registrosEnvio.aplazadoDesdeFecha} is not null then 1 else 0 end), 0)`,
        })
        .from(registrosEnvio)
        .where(eq(registrosEnvio.esPrueba, 0))
        .get(),
      this.db
        .select({
          fallidosUltimos7Dias: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'FALLIDO' then 1 else 0 end), 0)`,
          entregadosUltimos7Dias: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} in ('ENTREGADO', 'ENVIADO') then 1 else 0 end), 0)`,
        })
        .from(registrosEnvio)
        .where(and(eq(registrosEnvio.esPrueba, 0), gte(registrosEnvio.createdAt, sinceIso)))
        .get(),
      this.db
        .select({
          canal: intentosEnvio.canal,
          total: sql<number>`count(*)`,
          exitosos: sql<number>`coalesce(sum(case when ${intentosEnvio.resultado} in ('ENTREGADO', 'ENVIADO') then 1 else 0 end), 0)`,
          rebotes: sql<number>`coalesce(sum(case when ${intentosEnvio.resultado} = 'REBOTADO_PERMANENTE' then 1 else 0 end), 0)`,
          erroresConector: sql<number>`coalesce(sum(case when ${intentosEnvio.resultado} in ('ERROR_CONECTOR', 'FALLO_TRANSITORIO') then 1 else 0 end), 0)`,
        })
        .from(intentosEnvio)
        .where(gte(intentosEnvio.createdAt, sinceIso))
        .groupBy(intentosEnvio.canal),
    ]);

    const emailRow = connectorRows.find((r) => r.canal === 'EMAIL');
    const waRow = connectorRows.find((r) => r.canal === 'WHATSAPP');

    return {
      pendientesTotal: Number(queueRow?.pendientesTotal ?? 0),
      aplazadosFestivo: Number(queueRow?.aplazadosFestivo ?? 0),
      fallidosUltimos7Dias: Number(recentRow?.fallidosUltimos7Dias ?? 0),
      entregadosUltimos7Dias: Number(recentRow?.entregadosUltimos7Dias ?? 0),
      conectores: {
        EMAIL: buildConnectorStats('EMAIL', emailRow),
        WHATSAPP: buildConnectorStats('WHATSAPP', waRow),
      },
    };
  }
}
