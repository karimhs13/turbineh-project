import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type {
  ClienteReportRowRaw,
  CobroReportRowRaw,
  DashboardDataFilter,
  DashboardRawData,
  DrilldownBadDebtDetail,
  DrilldownCollectionDetail,
  DrilldownCreditNoteDetail,
  DrilldownInvoiceDetail,
  DrilldownPendingDetail,
  DrilldownSubscriptionDetail,
  FacturaReportRowRaw,
  IReportingRepository,
  ObjectiveHistoryRecord,
  ObjectiveRecord,
  ReportingScope,
  SavedReportViewRecord,
  SuscripcionReportRowRaw,
  TempReportRecord,
} from '../../../application/reporting/ports';
import {
  resolveCollectionBaseCents,
  resolveCreditNoteBaseCents,
  resolveInvoiceTotalBaseCents,
} from '../../../domain/reporting/kpi-calculator';
import { parseBusinessDate, type BusinessDate, type UtcIsoString } from '../../../shared/datetime';
import { addCents, cents, centsToDecimalString, subtractCents, ZERO_CENTS } from '../../../shared/money';
import type { SearchCategory, TipoInforme, TipoObjetivo } from '../../../shared/reporting';
import type {
  GlobalSearchCategoryGroup,
  ListObjectivesQuery,
  ListTempReportsQuery,
  ReportFilters,
  SearchResultItemDto,
  UserRef,
} from '../../../shared/schemas/reporting';
import type { AppDatabase } from '../client';
import { usuarios } from '../schema/auth';
import {
  categoriasFactura,
  configuracionEmisor,
  facturas,
  presupuestos,
  tasasCambioHistoricas,
} from '../schema/billing';
import { asignacionesClientes, clientes, clientesContactos, datosFiscales, personasContacto } from '../schema/clients';
import { facturasRectificativas } from '../schema/documents';
import {
  conciliacionesPago,
  eventosCobro,
  expedientesIncobrables,
  incidenciasFacturacion,
} from '../schema/payments';
import {
  informesTemporales,
  objetivosFinancieros,
  objetivosFinancierosHistorial,
  vistasGuardadasInformes,
} from '../schema/reporting';
import { planesTarifarios, suscripciones } from '../schema/subscriptions';
import { clientScopeCondition, likePattern, toBool, toD1Statement, toInt } from './scope-sql';

const ISSUED_INVOICE_STATES = ['EMITIDA', 'VENCIDA', 'PAGADA', 'RECTIFICADA', 'INCOBRABLE'] as const;
const OPEN_INVOICE_STATES = ['EMITIDA', 'VENCIDA'] as const;

function mapObjective(row: typeof objetivosFinancieros.$inferSelect): ObjectiveRecord {
  return {
    id: row.id,
    nombre: row.nombre,
    tipo: row.tipo,
    periodicidad: row.periodicidad,
    periodo: row.periodo,
    importeObjetivoCents: row.importeObjetivoCents,
    divisaBase: row.divisaBase,
    fechaInicio: parseBusinessDate(row.fechaInicio),
    fechaFin: parseBusinessDate(row.fechaFin),
    notas: row.notas,
    activo: toBool(row.activo),
    creadoPorUsuarioId: row.creadoPorUsuarioId,
    actualizadoPorUsuarioId: row.actualizadoPorUsuarioId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapObjectiveHistory(row: typeof objetivosFinancierosHistorial.$inferSelect): ObjectiveHistoryRecord {
  return {
    id: row.id,
    objetivoId: row.objetivoId,
    tipoCambio: row.tipoCambio,
    nombreAnterior: row.nombreAnterior,
    nombreNuevo: row.nombreNuevo,
    importeAnteriorCents: row.importeAnteriorCents,
    importeNuevoCents: row.importeNuevoCents,
    fechaInicioAnterior: row.fechaInicioAnterior ? parseBusinessDate(row.fechaInicioAnterior) : null,
    fechaInicioNueva: parseBusinessDate(row.fechaInicioNueva),
    fechaFinAnterior: row.fechaFinAnterior ? parseBusinessDate(row.fechaFinAnterior) : null,
    fechaFinNueva: parseBusinessDate(row.fechaFinNueva),
    activoAnterior: row.activoAnterior === null ? null : toBool(row.activoAnterior),
    activoNuevo: toBool(row.activoNuevo),
    motivo: row.motivo,
    cambiadoPorUsuarioId: row.cambiadoPorUsuarioId,
    fechaCambio: row.fechaCambio,
  };
}

function mapSavedView(row: typeof vistasGuardadasInformes.$inferSelect): SavedReportViewRecord {
  return {
    id: row.id,
    usuarioId: row.usuarioId,
    nombre: row.nombre,
    nombreNormalizado: row.nombreNormalizado,
    descripcion: row.descripcion,
    tipoInforme: row.tipoInforme,
    filtrosJson: row.filtrosJson,
    formatoExportacion: row.formatoExportacion,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapTempReport(row: typeof informesTemporales.$inferSelect): TempReportRecord {
  return {
    id: row.id,
    tipoInforme: row.tipoInforme,
    formato: row.formato,
    nombreArchivo: row.nombreArchivo,
    mimeType: row.mimeType,
    tamanoBytes: row.tamanoBytes,
    sha256: row.sha256,
    r2Key: row.r2Key,
    filtrosJson: row.filtrosJson,
    alcancePermiso: row.alcancePermiso,
    numRegistros: row.numRegistros,
    estado: row.estado,
    retencionHoras: row.retencionHoras,
    expiresAt: row.expiresAt,
    deletedAt: row.deletedAt,
    vistaGuardadaId: row.vistaGuardadaId,
    solicitadoPorUsuarioId: row.solicitadoPorUsuarioId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Repositorio D1/Drizzle del Módulo 6 (Parte Reporting — SLICE-11).
 * Aplica estrictamente `clientScopeCondition` (cartera + delegaciones vigentes) y `Q-09`
 * en todas las consultas de dashboard, drill-down, informes y búsqueda global.
 */
export class ReportingRepository implements IReportingRepository {
  constructor(private readonly db: AppDatabase) {}

  async getBaseCurrency(): Promise<string> {
    const [row] = await this.db
      .select({ divisaBase: configuracionEmisor.divisaBase })
      .from(configuracionEmisor)
      .where(eq(configuracionEmisor.id, 'default'))
      .limit(1);
    return row?.divisaBase ?? 'EUR';
  }

  async getIssuerHeaderInfo(): Promise<{ nombreEmpresa: string; identificacionFiscal: string; divisaBase: string }> {
    const [row] = await this.db
      .select({
        nombreEmpresa: configuracionEmisor.nombreEmpresa,
        identificacionFiscal: configuracionEmisor.identificacionFiscal,
        divisaBase: configuracionEmisor.divisaBase,
      })
      .from(configuracionEmisor)
      .where(eq(configuracionEmisor.id, 'default'))
      .limit(1);
    return (
      row ?? {
        nombreEmpresa: 'TurbineH Energía y Servicios S.L.',
        identificacionFiscal: 'B-29999999',
        divisaBase: 'EUR',
      }
    );
  }

  async findUserRefs(ids: readonly string[]): Promise<Map<string, UserRef>> {
    const unique = [...new Set(ids.filter((id) => id.length > 0))];
    if (unique.length === 0) return new Map();
    const rows = await this.db
      .select({ id: usuarios.id, nombre: usuarios.nombre, email: usuarios.email })
      .from(usuarios)
      .where(inArray(usuarios.id, unique));
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Carga las tasas históricas más recientes `<= asOfDate` para cada divisa origen hacia `monedaBase`. */
  private async loadLatestExchangeRatesMap(
    monedaBase: string,
    asOfDate: BusinessDate,
  ): Promise<Map<string, number>> {
    const rows = await this.db
      .select({
        divisaOrigen: tasasCambioHistoricas.divisaOrigen,
        tasaMicros: tasasCambioHistoricas.tasaMicros,
        fechaRegistro: tasasCambioHistoricas.fechaRegistro,
        createdAt: tasasCambioHistoricas.createdAt,
      })
      .from(tasasCambioHistoricas)
      .where(
        and(
          eq(tasasCambioHistoricas.divisaDestino, monedaBase),
          lte(tasasCambioHistoricas.fechaRegistro, asOfDate),
        ),
      )
      .orderBy(desc(tasasCambioHistoricas.fechaRegistro), desc(tasasCambioHistoricas.createdAt));

    const map = new Map<string, number>();
    for (const row of rows) {
      const key = row.divisaOrigen.toUpperCase();
      if (!map.has(key)) {
        map.set(key, row.tasaMicros);
      }
    }
    return map;
  }

  /** Resuelve la tasa histórica más reciente `<= fechaCobro` para cobros cuya factura no tenga snapshot. */
  private async findLatestRateForPair(
    divisaOrigen: string,
    divisaDestino: string,
    asOfDate: BusinessDate,
  ): Promise<number | null> {
    if (divisaOrigen.toUpperCase() === divisaDestino.toUpperCase()) return 1_000_000;
    const [row] = await this.db
      .select({ tasaMicros: tasasCambioHistoricas.tasaMicros })
      .from(tasasCambioHistoricas)
      .where(
        and(
          eq(tasasCambioHistoricas.divisaOrigen, divisaOrigen.toUpperCase()),
          eq(tasasCambioHistoricas.divisaDestino, divisaDestino.toUpperCase()),
          lte(tasasCambioHistoricas.fechaRegistro, asOfDate),
        ),
      )
      .orderBy(desc(tasasCambioHistoricas.fechaRegistro), desc(tasasCambioHistoricas.createdAt))
      .limit(1);
    return row?.tasaMicros ?? null;
  }

  /* ----------------------------------------------------------------------------------------------
   * Dashboard y Drill-Down
   * -------------------------------------------------------------------------------------------- */

  async loadDashboardRawData(scope: ReportingScope, filter: DashboardDataFilter): Promise<DashboardRawData> {
    const [
      issuedInvoicesInPeriod,
      openPendingInvoicesAll,
      creditNotesInPeriod,
      collectionsInPeriod,
      badDebtInPeriod,
      subscriptions,
    ] = await Promise.all([
      this.loadDrilldownInvoices(scope, filter),
      this.loadDrilldownPendingAll(scope, filter),
      this.loadDrilldownCreditNotes(scope, filter),
      this.loadDrilldownCollections(scope, filter),
      this.loadDrilldownBadDebt(scope, filter),
      this.loadDrilldownSubscriptions(scope, filter),
    ]);

    return {
      issuedInvoicesInPeriod,
      openPendingInvoicesAll,
      creditNotesInPeriod,
      collectionsInPeriod,
      badDebtInPeriod,
      subscriptions,
    };
  }

  async loadDrilldownInvoices(
    scope: ReportingScope,
    filter: DashboardDataFilter,
  ): Promise<readonly DrilldownInvoiceDetail[]> {
    const conditions: SQL[] = [
      inArray(facturas.estado, ISSUED_INVOICE_STATES),
      isNotNull(facturas.fechaEmision),
      gte(facturas.fechaEmision, filter.desde),
      lte(facturas.fechaEmision, filter.hasta),
    ];
    const scopeSql = clientScopeCondition(scope.accessScope, facturas.clienteId);
    if (scopeSql) conditions.push(scopeSql);
    if (filter.clienteId) conditions.push(eq(facturas.clienteId, filter.clienteId));
    if (filter.divisa) conditions.push(eq(facturas.divisa, filter.divisa));

    const rows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        estado: facturas.estado,
        fechaEmision: facturas.fechaEmision,
        fechaVencimiento: facturas.fechaVencimiento,
        divisa: facturas.divisa,
        categoriaSnapshot: facturas.categoriaNombreSnapshot,
        categoriaNombre: categoriasFactura.nombre,
        importeTotalCents: facturas.importeTotalCents,
        importeTotalMonedaBaseCents: facturas.importeTotalMonedaBaseCents,
        saldoPendienteCents: facturas.saldoPendienteCents,
        tasaCambioMicrosSnapshot: facturas.tasaCambioMicrosSnapshot,
      })
      .from(facturas)
      .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
      .leftJoin(categoriasFactura, eq(categoriasFactura.id, facturas.categoriaFacturaId))
      .where(and(...conditions))
      .orderBy(desc(facturas.fechaEmision), desc(facturas.createdAt));

    return rows
      .filter((r): r is typeof r & { fechaEmision: string } => r.fechaEmision !== null)
      .map((r) => ({
        id: r.id,
        numeroFactura: r.numeroFactura,
        clienteId: r.clienteId,
        clienteNombre: r.clienteNombre,
        estado: r.estado,
        fechaEmision: parseBusinessDate(r.fechaEmision),
        fechaVencimiento: parseBusinessDate(r.fechaVencimiento),
        divisa: r.divisa,
        categoria: r.categoriaSnapshot ?? r.categoriaNombre ?? 'Sin categoría',
        importeTotalCents: r.importeTotalCents,
        importeTotalMonedaBaseCents: r.importeTotalMonedaBaseCents,
        saldoPendienteCents: r.saldoPendienteCents,
        tasaCambioMicrosSnapshot: r.tasaCambioMicrosSnapshot,
      }));
  }

  async loadDrilldownPendingAll(
    scope: ReportingScope,
    filter: DashboardDataFilter,
  ): Promise<readonly DrilldownPendingDetail[]> {
    const conditions: SQL[] = [
      inArray(facturas.estado, OPEN_INVOICE_STATES),
      sql`${facturas.saldoPendienteCents} > 0`,
    ];
    const scopeSql = clientScopeCondition(scope.accessScope, facturas.clienteId);
    if (scopeSql) conditions.push(scopeSql);
    if (filter.clienteId) conditions.push(eq(facturas.clienteId, filter.clienteId));
    if (filter.divisa) conditions.push(eq(facturas.divisa, filter.divisa));

    const rows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        fechaEmision: facturas.fechaEmision,
        fechaVencimiento: facturas.fechaVencimiento,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        estado: facturas.estado,
        divisa: facturas.divisa,
        saldoPendienteCents: facturas.saldoPendienteCents,
        tasaCambioMicrosSnapshot: facturas.tasaCambioMicrosSnapshot,
      })
      .from(facturas)
      .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
      .where(and(...conditions))
      .orderBy(asc(facturas.fechaVencimiento), desc(facturas.createdAt));

    return rows.map((r) => ({
      id: r.id,
      numeroFactura: r.numeroFactura,
      fechaEmision: r.fechaEmision ? parseBusinessDate(r.fechaEmision) : null,
      fechaVencimiento: parseBusinessDate(r.fechaVencimiento),
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      estado: r.estado,
      divisa: r.divisa,
      saldoPendienteCents: r.saldoPendienteCents,
      tasaCambioMicrosSnapshot: r.tasaCambioMicrosSnapshot,
    }));
  }

  async loadDrilldownCreditNotes(
    scope: ReportingScope,
    filter: DashboardDataFilter,
  ): Promise<readonly DrilldownCreditNoteDetail[]> {
    const conditions: SQL[] = [
      eq(facturasRectificativas.estado, 'EMITIDA'),
      isNotNull(facturasRectificativas.fechaEmision),
      gte(facturasRectificativas.fechaEmision, filter.desde),
      lte(facturasRectificativas.fechaEmision, filter.hasta),
    ];
    const scopeSql = clientScopeCondition(scope.accessScope, facturasRectificativas.clienteId);
    if (scopeSql) conditions.push(scopeSql);
    if (filter.clienteId) conditions.push(eq(facturasRectificativas.clienteId, filter.clienteId));
    if (filter.divisa) conditions.push(eq(facturasRectificativas.divisa, filter.divisa));

    const rows = await this.db
      .select({
        id: facturasRectificativas.id,
        numeroRectificativa: facturasRectificativas.numeroRectificativa,
        facturaOriginalId: facturasRectificativas.facturaOriginalId,
        clienteId: facturasRectificativas.clienteId,
        clienteNombre: clientes.nombre,
        fechaEmision: facturasRectificativas.fechaEmision,
        divisa: facturasRectificativas.divisa,
        importeRectificacionCents: facturasRectificativas.importeRectificacionCents,
        importeMonedaBaseCents: facturasRectificativas.importeMonedaBaseCents,
        tasaCambioMicrosSnapshot: facturasRectificativas.tasaCambioMicrosSnapshot,
      })
      .from(facturasRectificativas)
      .innerJoin(clientes, eq(clientes.id, facturasRectificativas.clienteId))
      .where(and(...conditions))
      .orderBy(desc(facturasRectificativas.fechaEmision), desc(facturasRectificativas.createdAt));

    return rows
      .filter((r): r is typeof r & { fechaEmision: string } => r.fechaEmision !== null)
      .map((r) => ({
        id: r.id,
        numeroRectificativa: r.numeroRectificativa,
        facturaOriginalId: r.facturaOriginalId,
        clienteId: r.clienteId,
        clienteNombre: r.clienteNombre,
        fechaEmision: parseBusinessDate(r.fechaEmision),
        divisa: r.divisa,
        importeRectificacionCents: r.importeRectificacionCents,
        importeMonedaBaseCents: r.importeMonedaBaseCents,
        tasaCambioMicrosSnapshot: r.tasaCambioMicrosSnapshot,
      }));
  }

  async loadDrilldownCollections(
    scope: ReportingScope,
    filter: DashboardDataFilter,
  ): Promise<readonly DrilldownCollectionDetail[]> {
    const conditions: SQL[] = [
      eq(conciliacionesPago.estado, 'ACTIVA'),
      gte(eventosCobro.fechaCobro, filter.desde),
      lte(eventosCobro.fechaCobro, filter.hasta),
    ];
    const scopeSql = clientScopeCondition(scope.accessScope, conciliacionesPago.clienteId);
    if (scopeSql) conditions.push(scopeSql);
    if (filter.clienteId) conditions.push(eq(conciliacionesPago.clienteId, filter.clienteId));
    if (filter.divisa) conditions.push(eq(conciliacionesPago.divisa, filter.divisa));

    const rows = await this.db
      .select({
        id: conciliacionesPago.id,
        eventoCobroId: conciliacionesPago.eventoCobroId,
        referenciaTransaccion: eventosCobro.referenciaTransaccion,
        fechaCobro: eventosCobro.fechaCobro,
        facturaId: conciliacionesPago.facturaId,
        numeroFactura: facturas.numeroFactura,
        clienteId: conciliacionesPago.clienteId,
        clienteNombre: clientes.nombre,
        divisa: conciliacionesPago.divisa,
        importeImputadoCents: conciliacionesPago.importeImputadoCents,
        tasaFactura: facturas.tasaCambioMicrosSnapshot,
      })
      .from(conciliacionesPago)
      .innerJoin(eventosCobro, eq(eventosCobro.id, conciliacionesPago.eventoCobroId))
      .innerJoin(facturas, eq(facturas.id, conciliacionesPago.facturaId))
      .innerJoin(clientes, eq(clientes.id, conciliacionesPago.clienteId))
      .where(and(...conditions))
      .orderBy(desc(eventosCobro.fechaCobro), desc(conciliacionesPago.createdAt));

    const result: DrilldownCollectionDetail[] = [];
    for (const r of rows) {
      const fechaCobro = parseBusinessDate(r.fechaCobro);
      let tasa = r.tasaFactura;
      if (tasa === null && r.divisa.toUpperCase() !== filter.monedaBase.toUpperCase()) {
        tasa = await this.findLatestRateForPair(r.divisa, filter.monedaBase, fechaCobro);
      }
      result.push({
        id: r.id,
        eventoCobroId: r.eventoCobroId,
        referenciaTransaccion: r.referenciaTransaccion,
        fechaCobro,
        facturaId: r.facturaId,
        numeroFactura: r.numeroFactura,
        clienteId: r.clienteId,
        clienteNombre: r.clienteNombre,
        divisa: r.divisa,
        importeImputadoCents: r.importeImputadoCents,
        tasaCambioMicros: tasa,
      });
    }
    return result;
  }

  async loadDrilldownBadDebt(
    scope: ReportingScope,
    filter: DashboardDataFilter,
  ): Promise<readonly DrilldownBadDebtDetail[]> {
    const conditions: SQL[] = [
      eq(expedientesIncobrables.estado, 'APROBADO'),
      isNotNull(expedientesIncobrables.fechaDeclaracion),
      gte(expedientesIncobrables.fechaDeclaracion, filter.desde),
      lte(expedientesIncobrables.fechaDeclaracion, filter.hasta),
    ];
    const scopeSql = clientScopeCondition(scope.accessScope, expedientesIncobrables.clienteId);
    if (scopeSql) conditions.push(scopeSql);
    if (filter.clienteId) conditions.push(eq(expedientesIncobrables.clienteId, filter.clienteId));
    if (filter.divisa) conditions.push(eq(expedientesIncobrables.divisa, filter.divisa));

    const rows = await this.db
      .select({
        id: expedientesIncobrables.id,
        facturaId: expedientesIncobrables.facturaId,
        numeroFactura: facturas.numeroFactura,
        clienteId: expedientesIncobrables.clienteId,
        clienteNombre: clientes.nombre,
        fechaDeclaracion: expedientesIncobrables.fechaDeclaracion,
        divisa: expedientesIncobrables.divisa,
        importeIncobrableCents: expedientesIncobrables.importeIncobrableCents,
        importeMonedaBaseCents: expedientesIncobrables.importeMonedaBaseCents,
      })
      .from(expedientesIncobrables)
      .innerJoin(facturas, eq(facturas.id, expedientesIncobrables.facturaId))
      .innerJoin(clientes, eq(clientes.id, expedientesIncobrables.clienteId))
      .where(and(...conditions))
      .orderBy(desc(expedientesIncobrables.fechaDeclaracion), desc(expedientesIncobrables.createdAt));

    return rows
      .filter((r): r is typeof r & { fechaDeclaracion: string } => r.fechaDeclaracion !== null)
      .map((r) => ({
        id: r.id,
        facturaId: r.facturaId,
        numeroFactura: r.numeroFactura,
        clienteId: r.clienteId,
        clienteNombre: r.clienteNombre,
        fechaDeclaracion: parseBusinessDate(r.fechaDeclaracion),
        divisa: r.divisa,
        importeIncobrableCents: r.importeIncobrableCents,
        importeMonedaBaseCents: r.importeMonedaBaseCents,
      }));
  }

  async loadDrilldownSubscriptions(
    scope: ReportingScope,
    filter: DashboardDataFilter,
  ): Promise<readonly DrilldownSubscriptionDetail[]> {
    const conditions: SQL[] = [
      eq(suscripciones.estado, 'ACTIVA'),
      lte(suscripciones.fechaInicio, filter.fechaReferencia),
      or(isNull(suscripciones.fechaFin), gte(suscripciones.fechaFin, filter.fechaReferencia))!,
    ];
    const scopeSql = clientScopeCondition(scope.accessScope, suscripciones.clienteId);
    if (scopeSql) conditions.push(scopeSql);
    if (filter.clienteId) conditions.push(eq(suscripciones.clienteId, filter.clienteId));
    if (filter.divisa) conditions.push(eq(suscripciones.divisa, filter.divisa));

    const [rows, ratesMap] = await Promise.all([
      this.db
        .select({
          id: suscripciones.id,
          clienteId: suscripciones.clienteId,
          clienteNombre: clientes.nombre,
          planNombre: planesTarifarios.nombre,
          periodicidadBase: planesTarifarios.periodicidadBase,
          estado: suscripciones.estado,
          fechaInicio: suscripciones.fechaInicio,
          fechaFin: suscripciones.fechaFin,
          tarifaAcordadaCents: suscripciones.tarifaAcordadaCents,
          divisa: suscripciones.divisa,
        })
        .from(suscripciones)
        .innerJoin(clientes, eq(clientes.id, suscripciones.clienteId))
        .innerJoin(planesTarifarios, eq(planesTarifarios.id, suscripciones.planTarifarioId))
        .where(and(...conditions))
        .orderBy(asc(clientes.nombre), asc(planesTarifarios.nombre)),
      this.loadLatestExchangeRatesMap(filter.monedaBase, filter.fechaReferencia),
    ]);

    return rows.map((r) => {
      const cur = r.divisa.toUpperCase();
      const tasa = cur === filter.monedaBase.toUpperCase() ? 1_000_000 : (ratesMap.get(cur) ?? null);
      return {
        id: r.id,
        clienteId: r.clienteId,
        clienteNombre: r.clienteNombre,
        planNombre: r.planNombre,
        periodicidadBase: r.periodicidadBase,
        estado: r.estado,
        fechaInicio: parseBusinessDate(r.fechaInicio),
        fechaFin: r.fechaFin ? parseBusinessDate(r.fechaFin) : null,
        tarifaAcordadaCents: r.tarifaAcordadaCents,
        divisa: r.divisa,
        tasaCambioMicrosVigente: tasa,
      };
    });
  }

  async computeObjectiveActualCents(
    scope: ReportingScope,
    tipo: TipoObjetivo,
    fechaInicio: BusinessDate,
    fechaFin: BusinessDate,
    monedaBase: string,
    clienteId?: string,
    divisa?: string,
  ): Promise<number> {
    const filter: DashboardDataFilter = {
      desde: fechaInicio,
      hasta: fechaFin,
      fechaReferencia: fechaFin,
      monedaBase,
      clienteId,
      divisa,
    };

    if (tipo === 'FACTURACION') {
      const [invoices, creditNotes] = await Promise.all([
        this.loadDrilldownInvoices(scope, filter),
        this.loadDrilldownCreditNotes(scope, filter),
      ]);
      let bruto = ZERO_CENTS;
      for (const inv of invoices) {
        bruto = addCents(
          bruto,
          resolveInvoiceTotalBaseCents({
            divisa: inv.divisa,
            monedaBase,
            importeTotalCents: inv.importeTotalCents,
            importeTotalMonedaBaseCents: inv.importeTotalMonedaBaseCents,
            tasaCambioMicrosSnapshot: inv.tasaCambioMicrosSnapshot,
          }),
        );
      }
      let rect = ZERO_CENTS;
      for (const cn of creditNotes) {
        rect = addCents(
          rect,
          resolveCreditNoteBaseCents({
            divisa: cn.divisa,
            monedaBase,
            importeRectificacionCents: cn.importeRectificacionCents,
            importeMonedaBaseCents: cn.importeMonedaBaseCents,
            tasaCambioMicrosSnapshot: cn.tasaCambioMicrosSnapshot,
          }),
        );
      }
      return subtractCents(bruto, rect);
    }

    // COBRO
    const collections = await this.loadDrilldownCollections(scope, filter);
    let cobrado = ZERO_CENTS;
    for (const col of collections) {
      cobrado = addCents(
        cobrado,
        resolveCollectionBaseCents({
          divisa: col.divisa,
          monedaBase,
          importeImputadoCents: col.importeImputadoCents,
          tasaCambioMicros: col.tasaCambioMicros,
        }),
      );
    }
    return cobrado;
  }

  /* ----------------------------------------------------------------------------------------------
   * Objetivos Financieros e Historial Inmutable (NFR-18)
   * -------------------------------------------------------------------------------------------- */

  async listObjectives(query: ListObjectivesQuery): Promise<readonly ObjectiveRecord[]> {
    const conditions: SQL[] = [];
    if (query.tipo !== undefined) conditions.push(eq(objetivosFinancieros.tipo, query.tipo));
    if (query.periodicidad !== undefined) conditions.push(eq(objetivosFinancieros.periodicidad, query.periodicidad));
    if (query.activo !== undefined) conditions.push(eq(objetivosFinancieros.activo, toInt(query.activo)));

    const rows = await this.db
      .select()
      .from(objetivosFinancieros)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(objetivosFinancieros.activo), desc(objetivosFinancieros.periodo), asc(objetivosFinancieros.tipo));
    return rows.map(mapObjective);
  }

  async listOverlappingActiveObjectives(desde: BusinessDate, hasta: BusinessDate): Promise<readonly ObjectiveRecord[]> {
    const rows = await this.db
      .select()
      .from(objetivosFinancieros)
      .where(
        and(
          eq(objetivosFinancieros.activo, 1),
          lte(objetivosFinancieros.fechaInicio, hasta),
          gte(objetivosFinancieros.fechaFin, desde),
        ),
      )
      .orderBy(asc(objetivosFinancieros.periodicidad), asc(objetivosFinancieros.tipo), desc(objetivosFinancieros.periodo));
    return rows.map(mapObjective);
  }

  async findObjectiveById(id: string): Promise<ObjectiveRecord | null> {
    const [row] = await this.db
      .select()
      .from(objetivosFinancieros)
      .where(eq(objetivosFinancieros.id, id))
      .limit(1);
    return row ? mapObjective(row) : null;
  }

  async createObjectiveWithHistory(objective: ObjectiveRecord, historyEntry: ObjectiveHistoryRecord): Promise<void> {
    const insertObj = this.db.insert(objetivosFinancieros).values({
      id: objective.id,
      nombre: objective.nombre,
      tipo: objective.tipo,
      periodicidad: objective.periodicidad,
      periodo: objective.periodo,
      importeObjetivoCents: objective.importeObjetivoCents,
      divisaBase: objective.divisaBase,
      fechaInicio: objective.fechaInicio,
      fechaFin: objective.fechaFin,
      notas: objective.notas,
      activo: toInt(objective.activo),
      creadoPorUsuarioId: objective.creadoPorUsuarioId,
      actualizadoPorUsuarioId: objective.actualizadoPorUsuarioId,
      version: objective.version,
      createdAt: objective.createdAt,
      updatedAt: objective.updatedAt,
    });

    const insertHist = this.db.insert(objetivosFinancierosHistorial).values({
      id: historyEntry.id,
      objetivoId: historyEntry.objetivoId,
      tipoCambio: historyEntry.tipoCambio,
      nombreAnterior: historyEntry.nombreAnterior,
      nombreNuevo: historyEntry.nombreNuevo,
      importeAnteriorCents: historyEntry.importeAnteriorCents,
      importeNuevoCents: historyEntry.importeNuevoCents,
      fechaInicioAnterior: historyEntry.fechaInicioAnterior,
      fechaInicioNueva: historyEntry.fechaInicioNueva,
      fechaFinAnterior: historyEntry.fechaFinAnterior,
      fechaFinNueva: historyEntry.fechaFinNueva,
      activoAnterior: historyEntry.activoAnterior === null ? null : toInt(historyEntry.activoAnterior),
      activoNuevo: toInt(historyEntry.activoNuevo),
      motivo: historyEntry.motivo,
      cambiadoPorUsuarioId: historyEntry.cambiadoPorUsuarioId,
      fechaCambio: historyEntry.fechaCambio,
    });

    await this.db.$client.batch([toD1Statement(this.db, insertObj), toD1Statement(this.db, insertHist)]);
  }

  async updateObjectiveWithHistory(
    id: string,
    expectedVersion: number,
    patch: {
      nombre: string;
      importeObjetivoCents: number;
      notas: string | null;
      activo: boolean;
      actualizadoPorUsuarioId: string;
      updatedAt: UtcIsoString;
    },
    historyEntry: ObjectiveHistoryRecord,
  ): Promise<ObjectiveRecord | null> {
    // Actualización con concurrencia optimista + registro inmutable en historial en un único batch atómico (NFR-18):
    // o se aplican ambos (cambio + traza) o ninguno.
    const updateQuery = this.db
      .update(objetivosFinancieros)
      .set({
        nombre: patch.nombre,
        importeObjetivoCents: patch.importeObjetivoCents,
        notas: patch.notas,
        activo: toInt(patch.activo),
        actualizadoPorUsuarioId: patch.actualizadoPorUsuarioId,
        version: expectedVersion + 1,
        updatedAt: patch.updatedAt,
      })
      .where(and(eq(objetivosFinancieros.id, id), eq(objetivosFinancieros.version, expectedVersion)));

    // La entrada de historial solo se inserta si el UPDATE anterior del mismo batch pasó la comprobación
    // de versión (`changes() = 1`); con versión obsoleta no se escribe nada y se devuelve `null` (→ 409).
    const insertHistoryIfUpdated = sql`
      INSERT INTO objetivos_financieros_historial (
        id, objetivo_id, tipo_cambio, nombre_anterior, nombre_nuevo,
        importe_anterior_cents, importe_nuevo_cents,
        fecha_inicio_anterior, fecha_inicio_nueva, fecha_fin_anterior, fecha_fin_nueva,
        activo_anterior, activo_nuevo, motivo, cambiado_por_usuario_id, fecha_cambio
      )
      SELECT
        ${historyEntry.id}, ${historyEntry.objetivoId}, ${historyEntry.tipoCambio},
        ${historyEntry.nombreAnterior}, ${historyEntry.nombreNuevo},
        ${historyEntry.importeAnteriorCents}, ${historyEntry.importeNuevoCents},
        ${historyEntry.fechaInicioAnterior}, ${historyEntry.fechaInicioNueva},
        ${historyEntry.fechaFinAnterior}, ${historyEntry.fechaFinNueva},
        ${historyEntry.activoAnterior === null ? null : toInt(historyEntry.activoAnterior)},
        ${toInt(historyEntry.activoNuevo)}, ${historyEntry.motivo},
        ${historyEntry.cambiadoPorUsuarioId}, ${historyEntry.fechaCambio}
      WHERE changes() = 1
    `;

    const [updateRes, historyRes] = await this.db.$client.batch([
      toD1Statement(this.db, updateQuery),
      toD1Statement(this.db, insertHistoryIfUpdated),
    ]);
    const updated = (updateRes?.meta.changes ?? 0) === 1;
    const historyWritten = (historyRes?.meta.changes ?? 0) === 1;
    if (!updated) {
      return null;
    }
    if (!historyWritten) {
      // Nunca debería ocurrir dentro del mismo batch; se trata como fallo de integridad (NFR-18).
      throw new Error('No se pudo registrar el historial inmutable del objetivo financiero (NFR-18).');
    }

    return this.findObjectiveById(id);
  }

  async listObjectiveHistory(objetivoId: string): Promise<readonly ObjectiveHistoryRecord[]> {
    const rows = await this.db
      .select()
      .from(objetivosFinancierosHistorial)
      .where(eq(objetivosFinancierosHistorial.objetivoId, objetivoId))
      .orderBy(desc(objetivosFinancierosHistorial.fechaCambio), desc(objetivosFinancierosHistorial.id));
    return rows.map(mapObjectiveHistory);
  }

  /* ----------------------------------------------------------------------------------------------
   * Vistas Guardadas de Informes (FR-69)
   * -------------------------------------------------------------------------------------------- */

  async listSavedViewsByUser(usuarioId: string): Promise<readonly SavedReportViewRecord[]> {
    const rows = await this.db
      .select()
      .from(vistasGuardadasInformes)
      .where(eq(vistasGuardadasInformes.usuarioId, usuarioId))
      .orderBy(desc(vistasGuardadasInformes.updatedAt), asc(vistasGuardadasInformes.nombre));
    return rows.map(mapSavedView);
  }

  async findSavedViewById(id: string): Promise<SavedReportViewRecord | null> {
    const [row] = await this.db
      .select()
      .from(vistasGuardadasInformes)
      .where(eq(vistasGuardadasInformes.id, id))
      .limit(1);
    return row ? mapSavedView(row) : null;
  }

  async createSavedView(record: SavedReportViewRecord): Promise<void> {
    await this.db.insert(vistasGuardadasInformes).values({
      id: record.id,
      usuarioId: record.usuarioId,
      nombre: record.nombre,
      nombreNormalizado: record.nombreNormalizado,
      descripcion: record.descripcion,
      tipoInforme: record.tipoInforme,
      filtrosJson: record.filtrosJson,
      formatoExportacion: record.formatoExportacion,
      version: record.version,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }

  async updateSavedView(
    id: string,
    usuarioId: string,
    expectedVersion: number,
    patch: {
      nombre: string;
      nombreNormalizado: string;
      descripcion: string | null;
      tipoInforme: TipoInforme;
      filtrosJson: string;
      formatoExportacion: 'CSV' | 'PDF';
      updatedAt: UtcIsoString;
    },
  ): Promise<SavedReportViewRecord | null> {
    const query = this.db
      .update(vistasGuardadasInformes)
      .set({
        nombre: patch.nombre,
        nombreNormalizado: patch.nombreNormalizado,
        descripcion: patch.descripcion,
        tipoInforme: patch.tipoInforme,
        filtrosJson: patch.filtrosJson,
        formatoExportacion: patch.formatoExportacion,
        version: expectedVersion + 1,
        updatedAt: patch.updatedAt,
      })
      .where(
        and(
          eq(vistasGuardadasInformes.id, id),
          eq(vistasGuardadasInformes.usuarioId, usuarioId),
          eq(vistasGuardadasInformes.version, expectedVersion),
        ),
      );
    const res = await toD1Statement(this.db, query).run();
    if ((res.meta.changes ?? 0) === 0) return null;
    return this.findSavedViewById(id);
  }

  async deleteSavedView(id: string, usuarioId: string): Promise<boolean> {
    const query = this.db
      .delete(vistasGuardadasInformes)
      .where(and(eq(vistasGuardadasInformes.id, id), eq(vistasGuardadasInformes.usuarioId, usuarioId)));
    const res = await toD1Statement(this.db, query).run();
    return (res.meta.changes ?? 0) > 0;
  }

  /* ----------------------------------------------------------------------------------------------
   * Catálogo de Informes Temporales (FR-68, FR-77, NFR-25, NFR-26)
   * -------------------------------------------------------------------------------------------- */

  async insertTempReport(record: TempReportRecord): Promise<void> {
    await this.db.insert(informesTemporales).values({
      id: record.id,
      tipoInforme: record.tipoInforme,
      formato: record.formato,
      nombreArchivo: record.nombreArchivo,
      mimeType: record.mimeType,
      tamanoBytes: record.tamanoBytes,
      sha256: record.sha256,
      r2Key: record.r2Key,
      filtrosJson: record.filtrosJson,
      alcancePermiso: record.alcancePermiso,
      numRegistros: record.numRegistros,
      estado: record.estado,
      retencionHoras: record.retencionHoras,
      expiresAt: record.expiresAt,
      deletedAt: record.deletedAt,
      vistaGuardadaId: record.vistaGuardadaId,
      solicitadoPorUsuarioId: record.solicitadoPorUsuarioId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }

  async findTempReportById(id: string): Promise<TempReportRecord | null> {
    const [row] = await this.db
      .select()
      .from(informesTemporales)
      .where(eq(informesTemporales.id, id))
      .limit(1);
    return row ? mapTempReport(row) : null;
  }

  async listTempReports(params: {
    query: ListTempReportsQuery;
    restrictToUserId?: string | undefined;
  }): Promise<{ totalItems: number; items: readonly TempReportRecord[] }> {
    const conditions: SQL[] = [];
    if (params.restrictToUserId !== undefined) {
      conditions.push(eq(informesTemporales.solicitadoPorUsuarioId, params.restrictToUserId));
    } else if (params.query.usuarioId !== undefined) {
      conditions.push(eq(informesTemporales.solicitadoPorUsuarioId, params.query.usuarioId));
    }
    if (params.query.tipoInforme !== undefined) {
      conditions.push(eq(informesTemporales.tipoInforme, params.query.tipoInforme));
    }
    if (params.query.formato !== undefined) {
      conditions.push(eq(informesTemporales.formato, params.query.formato));
    }
    if (params.query.estado !== undefined) {
      conditions.push(eq(informesTemporales.estado, params.query.estado));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [[countRow], rows] = await Promise.all([
      this.db
        .select({ total: sql<number>`COUNT(*)` })
        .from(informesTemporales)
        .where(whereClause),
      this.db
        .select()
        .from(informesTemporales)
        .where(whereClause)
        .orderBy(desc(informesTemporales.createdAt))
        .limit(params.query.limit)
        .offset(params.query.offset),
    ]);

    return {
      totalItems: Number(countRow?.total ?? 0),
      items: rows.map(mapTempReport),
    };
  }

  async listExpiredAvailableTempReports(fechaCorteUtc: UtcIsoString): Promise<readonly TempReportRecord[]> {
    const rows = await this.db
      .select()
      .from(informesTemporales)
      .where(and(eq(informesTemporales.estado, 'DISPONIBLE'), lte(informesTemporales.expiresAt, fechaCorteUtc)))
      .orderBy(asc(informesTemporales.expiresAt));
    return rows.map(mapTempReport);
  }

  async markTempReportDeleted(id: string, deletedAt: UtcIsoString): Promise<boolean> {
    const query = this.db
      .update(informesTemporales)
      .set({
        estado: 'ELIMINADO',
        deletedAt,
        updatedAt: deletedAt,
      })
      .where(and(eq(informesTemporales.id, id), eq(informesTemporales.estado, 'DISPONIBLE')));
    const res = await toD1Statement(this.db, query).run();
    return (res.meta.changes ?? 0) > 0;
  }

  /* ----------------------------------------------------------------------------------------------
   * Fuentes de datos para los 5 generadores de informes (Template Method)
   * -------------------------------------------------------------------------------------------- */

  async loadFacturasReportRows(scope: ReportingScope, filtros: ReportFilters): Promise<readonly FacturaReportRowRaw[]> {
    const conditions: SQL[] = [];
    const scopeSql = clientScopeCondition(scope.accessScope, facturas.clienteId);
    if (scopeSql) conditions.push(scopeSql);
    if (filtros.clienteId) conditions.push(eq(facturas.clienteId, filtros.clienteId));
    if (filtros.divisa) conditions.push(eq(facturas.divisa, filtros.divisa));
    if (filtros.tipo) conditions.push(sql`${facturas.tipo} = ${filtros.tipo}`);
    if (filtros.categoriaFacturaId) conditions.push(eq(facturas.categoriaFacturaId, filtros.categoriaFacturaId));
    if (filtros.estados && filtros.estados.length > 0) {
      conditions.push(sql`${facturas.estado} IN (${sql.join(filtros.estados.map((s) => sql`${s}`), sql`, `)})`);
    } else if (filtros.estado) {
      conditions.push(sql`${facturas.estado} = ${filtros.estado}`);
    }
    if (filtros.desde) {
      conditions.push(sql`COALESCE(${facturas.fechaEmision}, substr(${facturas.createdAt}, 1, 10)) >= ${filtros.desde}`);
    }
    if (filtros.hasta) {
      conditions.push(sql`COALESCE(${facturas.fechaEmision}, substr(${facturas.createdAt}, 1, 10)) <= ${filtros.hasta}`);
    }

    const rows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        fechaEmision: facturas.fechaEmision,
        fechaVencimiento: facturas.fechaVencimiento,
        clienteNombre: clientes.nombre,
        tipo: facturas.tipo,
        estado: facturas.estado,
        divisa: facturas.divisa,
        importeTotalCents: facturas.importeTotalCents,
        importeTotalMonedaBaseCents: facturas.importeTotalMonedaBaseCents,
        saldoPendienteCents: facturas.saldoPendienteCents,
        tasaCambioMicrosSnapshot: facturas.tasaCambioMicrosSnapshot,
        categoriaSnapshot: facturas.categoriaNombreSnapshot,
        categoriaNombre: categoriasFactura.nombre,
      })
      .from(facturas)
      .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
      .leftJoin(categoriasFactura, eq(categoriasFactura.id, facturas.categoriaFacturaId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(facturas.fechaEmision), desc(facturas.createdAt));

    return rows.map((r) => ({
      id: r.id,
      numeroFactura: r.numeroFactura,
      fechaEmision: r.fechaEmision,
      fechaVencimiento: r.fechaVencimiento,
      clienteNombre: r.clienteNombre,
      tipo: r.tipo,
      estado: r.estado,
      divisa: r.divisa,
      importeTotalCents: r.importeTotalCents,
      importeTotalMonedaBaseCents: r.importeTotalMonedaBaseCents,
      saldoPendienteCents: r.saldoPendienteCents,
      tasaCambioMicrosSnapshot: r.tasaCambioMicrosSnapshot,
      categoria: r.categoriaSnapshot ?? r.categoriaNombre ?? 'Sin categoría',
    }));
  }

  async loadClientesReportRows(
    scope: ReportingScope,
    filtros: ReportFilters,
    monedaBase: string,
  ): Promise<readonly ClienteReportRowRaw[]> {
    const conditions: SQL[] = [];
    const scopeSql = clientScopeCondition(scope.accessScope, clientes.id);
    if (scopeSql) conditions.push(scopeSql);
    if (filtros.clienteId) conditions.push(eq(clientes.id, filtros.clienteId));
    if (filtros.estado) conditions.push(sql`${clientes.estado} = ${filtros.estado}`);
    if (filtros.estados && filtros.estados.length > 0) {
      conditions.push(sql`${clientes.estado} IN (${sql.join(filtros.estados.map((s) => sql`${s}`), sql`, `)})`);
    }
    if (filtros.sector) {
      conditions.push(sql`LOWER(${clientes.sector}) LIKE ${likePattern(filtros.sector)} ESCAPE '\\'`);
    }
    if (filtros.divisa) conditions.push(eq(datosFiscales.divisa, filtros.divisa));

    const clientRows = await this.db
      .select({
        id: clientes.id,
        nombre: clientes.nombre,
        razonSocial: datosFiscales.razonSocial,
        idFiscal: datosFiscales.idFiscal,
        pais: datosFiscales.pais,
        sector: clientes.sector,
        estado: clientes.estado,
        divisa: datosFiscales.divisa,
        responsableNombre: usuarios.nombre,
      })
      .from(clientes)
      .innerJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
      .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, clientes.id))
      .leftJoin(usuarios, eq(usuarios.id, asignacionesClientes.usuarioId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(clientes.nombre));

    if (clientRows.length === 0) return [];

    const clientIds = clientRows.map((c) => c.id);
    const invConditions: SQL[] = [
      inArray(facturas.clienteId, clientIds),
      inArray(facturas.estado, ISSUED_INVOICE_STATES),
    ];
    if (filtros.desde) invConditions.push(gte(facturas.fechaEmision, filtros.desde));
    if (filtros.hasta) invConditions.push(lte(facturas.fechaEmision, filtros.hasta));

    const invRows = await this.db
      .select({
        clienteId: facturas.clienteId,
        divisa: facturas.divisa,
        importeTotalCents: facturas.importeTotalCents,
        importeTotalMonedaBaseCents: facturas.importeTotalMonedaBaseCents,
        tasaCambioMicrosSnapshot: facturas.tasaCambioMicrosSnapshot,
      })
      .from(facturas)
      .where(and(...invConditions));

    const totalsByClient = new Map<string, number>();
    for (const inv of invRows) {
      const prev = totalsByClient.get(inv.clienteId) ?? 0;
      const base = resolveInvoiceTotalBaseCents({
        divisa: inv.divisa,
        monedaBase,
        importeTotalCents: inv.importeTotalCents,
        importeTotalMonedaBaseCents: inv.importeTotalMonedaBaseCents,
        tasaCambioMicrosSnapshot: inv.tasaCambioMicrosSnapshot,
      });
      totalsByClient.set(inv.clienteId, prev + base);
    }

    return clientRows.map((c) => ({
      id: c.id,
      nombre: c.nombre,
      razonSocial: c.razonSocial,
      idFiscal: c.idFiscal,
      pais: c.pais,
      sector: c.sector,
      estado: c.estado,
      divisa: c.divisa,
      responsableNombre: c.responsableNombre ?? null,
      facturacionAcumuladaBaseCents: totalsByClient.get(c.id) ?? 0,
    }));
  }

  async loadCobrosReportRows(
    scope: ReportingScope,
    filtros: ReportFilters,
    monedaBase: string,
  ): Promise<readonly CobroReportRowRaw[]> {
    const conditions: SQL[] = [];
    if (filtros.desde) conditions.push(gte(eventosCobro.fechaCobro, filtros.desde));
    if (filtros.hasta) conditions.push(lte(eventosCobro.fechaCobro, filtros.hasta));
    if (filtros.divisa) conditions.push(eq(eventosCobro.divisa, filtros.divisa));
    if (filtros.estado) conditions.push(sql`${eventosCobro.estado} = ${filtros.estado}`);
    if (filtros.estados && filtros.estados.length > 0) {
      conditions.push(sql`${eventosCobro.estado} IN (${sql.join(filtros.estados.map((s) => sql`${s}`), sql`, `)})`);
    }
    if (filtros.clienteId) {
      conditions.push(
        sql`EXISTS (
          SELECT 1 FROM conciliaciones_pago cp_f
          WHERE cp_f.evento_cobro_id = ${eventosCobro.id}
            AND cp_f.estado = 'ACTIVA'
            AND cp_f.cliente_id = ${filtros.clienteId}
        )`,
      );
    }
    // Aislamiento estricto por cartera + Q-09 para LECTOR
    if (scope.accessScope.mode === 'SCOPED') {
      const userId = scope.accessScope.userId;
      const effectiveDate = scope.accessScope.effectiveDate;
      conditions.push(
        sql`(
          EXISTS (
            SELECT 1 FROM conciliaciones_pago cp_s
            JOIN asignaciones_clientes sa ON sa.cliente_id = cp_s.cliente_id
            WHERE cp_s.evento_cobro_id = ${eventosCobro.id}
              AND cp_s.estado = 'ACTIVA'
              AND (
                sa.usuario_id = ${userId}
                OR EXISTS (
                  SELECT 1 FROM delegaciones_temporales sd
                  WHERE sd.activa = 1
                    AND sd.receptor_usuario_id = ${userId}
                    AND sd.cedente_usuario_id = sa.usuario_id
                    AND (sd.cliente_id IS NULL OR sd.cliente_id = cp_s.cliente_id)
                    AND sd.fecha_inicio <= ${effectiveDate}
                    AND sd.fecha_fin >= ${effectiveDate}
                )
              )
          )
          OR (
            ${eventosCobro.enrutamientoAlerta} = 'RESPONSABLE_CARTERA'
            AND ${eventosCobro.responsableAlertaUsuarioId} = ${userId}
          )
        )`,
      );
    }

    const rows = await this.db
      .select({
        conciliacionId: conciliacionesPago.id,
        eventoCobroId: eventosCobro.id,
        fechaCobro: eventosCobro.fechaCobro,
        origenPago: eventosCobro.origenPago,
        referenciaTransaccion: eventosCobro.referenciaTransaccion,
        numeroFactura: facturas.numeroFactura,
        clienteNombre: clientes.nombre,
        estadoEvento: eventosCobro.estado,
        divisa: eventosCobro.divisa,
        importeCobroCents: eventosCobro.importeCents,
        importeImputadoCents: conciliacionesPago.importeImputadoCents,
        tasaFactura: facturas.tasaCambioMicrosSnapshot,
      })
      .from(eventosCobro)
      .leftJoin(
        conciliacionesPago,
        and(eq(conciliacionesPago.eventoCobroId, eventosCobro.id), eq(conciliacionesPago.estado, 'ACTIVA')),
      )
      .leftJoin(facturas, eq(facturas.id, conciliacionesPago.facturaId))
      .leftJoin(clientes, eq(clientes.id, conciliacionesPago.clienteId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(eventosCobro.fechaCobro), desc(eventosCobro.createdAt));

    const result: CobroReportRowRaw[] = [];
    for (const r of rows) {
      let imputedBase = 0;
      if (r.importeImputadoCents !== null) {
        let tasa = r.tasaFactura;
        if (tasa === null && r.divisa.toUpperCase() !== monedaBase.toUpperCase()) {
          tasa = await this.findLatestRateForPair(r.divisa, monedaBase, parseBusinessDate(r.fechaCobro));
        }
        imputedBase = resolveCollectionBaseCents({
          divisa: r.divisa,
          monedaBase,
          importeImputadoCents: r.importeImputadoCents,
          tasaCambioMicros: tasa,
        });
      }
      result.push({
        id: r.conciliacionId ?? r.eventoCobroId,
        eventoCobroId: r.eventoCobroId,
        fechaCobro: r.fechaCobro,
        origenPago: r.origenPago,
        referenciaTransaccion: r.referenciaTransaccion,
        numeroFactura: r.numeroFactura ?? null,
        clienteNombre: r.clienteNombre ?? null,
        estado: r.estadoEvento,
        divisa: r.divisa,
        importeCobroCents: r.importeCobroCents,
        importeImputadoBaseCents: imputedBase,
      });
    }
    return result;
  }

  async loadSuscripcionesReportRows(
    scope: ReportingScope,
    filtros: ReportFilters,
    fechaReferencia: BusinessDate,
    monedaBase: string,
  ): Promise<readonly SuscripcionReportRowRaw[]> {
    const conditions: SQL[] = [];
    const scopeSql = clientScopeCondition(scope.accessScope, suscripciones.clienteId);
    if (scopeSql) conditions.push(scopeSql);
    if (filtros.clienteId) conditions.push(eq(suscripciones.clienteId, filtros.clienteId));
    if (filtros.divisa) conditions.push(eq(suscripciones.divisa, filtros.divisa));
    if (filtros.estado) conditions.push(sql`${suscripciones.estado} = ${filtros.estado}`);
    if (filtros.estados && filtros.estados.length > 0) {
      conditions.push(sql`${suscripciones.estado} IN (${sql.join(filtros.estados.map((s) => sql`${s}`), sql`, `)})`);
    }
    if (filtros.desde) conditions.push(gte(suscripciones.fechaInicio, filtros.desde));
    if (filtros.hasta) conditions.push(lte(suscripciones.fechaInicio, filtros.hasta));

    const [rows, ratesMap] = await Promise.all([
      this.db
        .select({
          id: suscripciones.id,
          clienteNombre: clientes.nombre,
          planNombre: planesTarifarios.nombre,
          periodicidadBase: planesTarifarios.periodicidadBase,
          estado: suscripciones.estado,
          fechaInicio: suscripciones.fechaInicio,
          fechaFin: suscripciones.fechaFin,
          tarifaAcordadaCents: suscripciones.tarifaAcordadaCents,
          divisa: suscripciones.divisa,
        })
        .from(suscripciones)
        .innerJoin(clientes, eq(clientes.id, suscripciones.clienteId))
        .innerJoin(planesTarifarios, eq(planesTarifarios.id, suscripciones.planTarifarioId))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(asc(clientes.nombre), asc(planesTarifarios.nombre)),
      this.loadLatestExchangeRatesMap(monedaBase, fechaReferencia),
    ]);

    return rows.map((r) => {
      const cur = r.divisa.toUpperCase();
      const tasa = cur === monedaBase.toUpperCase() ? 1_000_000 : (ratesMap.get(cur) ?? null);
      return {
        id: r.id,
        clienteNombre: r.clienteNombre,
        planNombre: r.planNombre,
        periodicidadBase: r.periodicidadBase,
        estado: r.estado,
        fechaInicio: parseBusinessDate(r.fechaInicio),
        fechaFin: r.fechaFin ? parseBusinessDate(r.fechaFin) : null,
        tarifaAcordadaCents: r.tarifaAcordadaCents,
        divisa: r.divisa,
        tasaCambioMicrosVigente: tasa,
      };
    });
  }

  /* ----------------------------------------------------------------------------------------------
   * Búsqueda Global Multisectorial (FR-41, FR-69, Q-09)
   * -------------------------------------------------------------------------------------------- */

  async searchGlobal(
    scope: ReportingScope,
    query: string,
    categories: readonly SearchCategory[],
    limitPerCategory: number,
  ): Promise<readonly GlobalSearchCategoryGroup[]> {
    const pattern = likePattern(query.trim());
    const groups = await Promise.all(
      categories.map((category) => this.searchCategory(scope, category, pattern, limitPerCategory)),
    );
    return groups;
  }

  private async searchCategory(
    scope: ReportingScope,
    category: SearchCategory,
    pattern: string,
    limit: number,
  ): Promise<GlobalSearchCategoryGroup> {
    switch (category) {
      case 'CLIENTES': {
        const scopeSql = clientScopeCondition(scope.accessScope, clientes.id);
        const match = sql`(
          LOWER(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${datosFiscales.razonSocial}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${datosFiscales.idFiscal}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${datosFiscales.idFiscalNormalizado}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${clientes.sector}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${clientes.ciudad}) LIKE ${pattern} ESCAPE '\\'
        )`;
        const whereClause = scopeSql ? and(scopeSql, match) : match;
        const [[cnt], rows] = await Promise.all([
          this.db
            .select({ total: sql<number>`COUNT(*)` })
            .from(clientes)
            .innerJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
            .where(whereClause),
          this.db
            .select({
              id: clientes.id,
              nombre: clientes.nombre,
              razonSocial: datosFiscales.razonSocial,
              idFiscal: datosFiscales.idFiscal,
              ciudad: clientes.ciudad,
              sector: clientes.sector,
              estado: clientes.estado,
              updatedAt: clientes.updatedAt,
            })
            .from(clientes)
            .innerJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
            .where(whereClause)
            .orderBy(desc(clientes.updatedAt))
            .limit(limit),
        ]);
        const items: SearchResultItemDto[] = rows.map((r) => ({
          category: 'CLIENTES',
          id: r.id,
          title: r.nombre,
          subtitle: `${r.idFiscal} · ${r.sector} · ${r.ciudad}`,
          badge: r.estado,
          route: `/clientes/${r.id}`,
          updatedAt: r.updatedAt,
        }));
        return { category, total: Number(cnt?.total ?? 0), items };
      }

      case 'CONTACTOS': {
        const scopeSql = clientScopeCondition(scope.accessScope, clientesContactos.clienteId);
        const match = sql`(
          LOWER(${personasContacto.nombre}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${personasContacto.email}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(COALESCE(${personasContacto.telefono}, '')) LIKE ${pattern} ESCAPE '\\'
        )`;
        const whereClause = scopeSql ? and(scopeSql, match) : match;
        const [[cnt], rows] = await Promise.all([
          this.db
            .select({ total: sql<number>`COUNT(DISTINCT ${personasContacto.id})` })
            .from(personasContacto)
            .innerJoin(clientesContactos, eq(clientesContactos.personaContactoId, personasContacto.id))
            .innerJoin(clientes, eq(clientes.id, clientesContactos.clienteId))
            .where(whereClause),
          this.db
            .select({
              id: personasContacto.id,
              nombre: personasContacto.nombre,
              email: personasContacto.email,
              telefono: personasContacto.telefono,
              clienteId: clientes.id,
              clienteNombre: clientes.nombre,
              rol: clientesContactos.rol,
              updatedAt: personasContacto.updatedAt,
            })
            .from(personasContacto)
            .innerJoin(clientesContactos, eq(clientesContactos.personaContactoId, personasContacto.id))
            .innerJoin(clientes, eq(clientes.id, clientesContactos.clienteId))
            .where(whereClause)
            .orderBy(desc(personasContacto.updatedAt))
            .limit(limit * 3),
        ]);
        const seen = new Set<string>();
        const items: SearchResultItemDto[] = [];
        for (const r of rows) {
          if (seen.has(r.id)) continue;
          seen.add(r.id);
          items.push({
            category: 'CONTACTOS',
            id: r.id,
            title: r.nombre,
            subtitle: `${r.email}${r.telefono ? ` · ${r.telefono}` : ''} · ${r.clienteNombre}`,
            badge: r.rol,
            route: `/clientes/${r.clienteId}`,
            updatedAt: r.updatedAt,
          });
          if (items.length >= limit) break;
        }
        return { category, total: Number(cnt?.total ?? 0), items };
      }

      case 'FACTURAS': {
        const scopeSql = clientScopeCondition(scope.accessScope, facturas.clienteId);
        const match = sql`(
          LOWER(COALESCE(${facturas.numeroFactura}, '')) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${datosFiscales.razonSocial}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(COALESCE(${facturas.categoriaNombreSnapshot}, '')) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(COALESCE(${facturas.notas}, '')) LIKE ${pattern} ESCAPE '\\'
        )`;
        const whereClause = scopeSql ? and(scopeSql, match) : match;
        const [[cnt], rows] = await Promise.all([
          this.db
            .select({ total: sql<number>`COUNT(*)` })
            .from(facturas)
            .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
            .innerJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
            .where(whereClause),
          this.db
            .select({
              id: facturas.id,
              numeroFactura: facturas.numeroFactura,
              clienteNombre: clientes.nombre,
              estado: facturas.estado,
              fechaEmision: facturas.fechaEmision,
              divisa: facturas.divisa,
              importeTotalCents: facturas.importeTotalCents,
              updatedAt: facturas.updatedAt,
            })
            .from(facturas)
            .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
            .innerJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
            .where(whereClause)
            .orderBy(desc(facturas.updatedAt))
            .limit(limit),
        ]);
        const items: SearchResultItemDto[] = rows.map((r) => ({
          category: 'FACTURAS',
          id: r.id,
          title: r.numeroFactura ?? `Borrador ${r.id.slice(0, 8)}`,
          subtitle: `${r.clienteNombre}${r.fechaEmision ? ` · ${r.fechaEmision}` : ''} · ${centsToDecimalString(cents(r.importeTotalCents))} ${r.divisa}`,
          badge: r.estado,
          route: `/facturacion/${r.id}`,
          updatedAt: r.updatedAt,
        }));
        return { category, total: Number(cnt?.total ?? 0), items };
      }

      case 'PRESUPUESTOS': {
        const scopeSql = clientScopeCondition(scope.accessScope, presupuestos.clienteId);
        const match = sql`(
          LOWER(${presupuestos.numeroPresupuesto}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(COALESCE(${presupuestos.notas}, '')) LIKE ${pattern} ESCAPE '\\'
        )`;
        const whereClause = scopeSql ? and(scopeSql, match) : match;
        const [[cnt], rows] = await Promise.all([
          this.db
            .select({ total: sql<number>`COUNT(*)` })
            .from(presupuestos)
            .innerJoin(clientes, eq(clientes.id, presupuestos.clienteId))
            .where(whereClause),
          this.db
            .select({
              id: presupuestos.id,
              numeroPresupuesto: presupuestos.numeroPresupuesto,
              clienteNombre: clientes.nombre,
              estado: presupuestos.estado,
              fechaValidez: presupuestos.fechaValidez,
              updatedAt: presupuestos.updatedAt,
            })
            .from(presupuestos)
            .innerJoin(clientes, eq(clientes.id, presupuestos.clienteId))
            .where(whereClause)
            .orderBy(desc(presupuestos.updatedAt))
            .limit(limit),
        ]);
        const items: SearchResultItemDto[] = rows.map((r) => ({
          category: 'PRESUPUESTOS',
          id: r.id,
          title: r.numeroPresupuesto,
          subtitle: `${r.clienteNombre} · Válido hasta ${r.fechaValidez}`,
          badge: r.estado,
          route: `/facturacion/presupuestos/${r.id}`,
          updatedAt: r.updatedAt,
        }));
        return { category, total: Number(cnt?.total ?? 0), items };
      }

      case 'SUSCRIPCIONES': {
        const scopeSql = clientScopeCondition(scope.accessScope, suscripciones.clienteId);
        const match = sql`(
          LOWER(${planesTarifarios.nombre}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${planesTarifarios.codigo}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(COALESCE(${suscripciones.condicionesPago}, '')) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(COALESCE(${suscripciones.enlaceContrato}, '')) LIKE ${pattern} ESCAPE '\\'
        )`;
        const whereClause = scopeSql ? and(scopeSql, match) : match;
        const [[cnt], rows] = await Promise.all([
          this.db
            .select({ total: sql<number>`COUNT(*)` })
            .from(suscripciones)
            .innerJoin(clientes, eq(clientes.id, suscripciones.clienteId))
            .innerJoin(planesTarifarios, eq(planesTarifarios.id, suscripciones.planTarifarioId))
            .where(whereClause),
          this.db
            .select({
              id: suscripciones.id,
              planNombre: planesTarifarios.nombre,
              clienteNombre: clientes.nombre,
              estado: suscripciones.estado,
              divisa: suscripciones.divisa,
              tarifaAcordadaCents: suscripciones.tarifaAcordadaCents,
              updatedAt: suscripciones.updatedAt,
            })
            .from(suscripciones)
            .innerJoin(clientes, eq(clientes.id, suscripciones.clienteId))
            .innerJoin(planesTarifarios, eq(planesTarifarios.id, suscripciones.planTarifarioId))
            .where(whereClause)
            .orderBy(desc(suscripciones.updatedAt))
            .limit(limit),
        ]);
        const items: SearchResultItemDto[] = rows.map((r) => ({
          category: 'SUSCRIPCIONES',
          id: r.id,
          title: `${r.planNombre} — ${r.clienteNombre}`,
          subtitle: `${centsToDecimalString(cents(r.tarifaAcordadaCents))} ${r.divisa}`,
          badge: r.estado,
          route: `/suscripciones/${r.id}`,
          updatedAt: r.updatedAt,
        }));
        return { category, total: Number(cnt?.total ?? 0), items };
      }

      case 'COBROS': {
        // Aislamiento estricto por cartera + Q-09: LECTOR jamás ve eventos en BANDEJA_ADMINISTRACION.
        const conditions: SQL[] = [
          sql`(
            LOWER(${eventosCobro.referenciaTransaccion}) LIKE ${pattern} ESCAPE '\\'
            OR LOWER(COALESCE(${eventosCobro.referenciaFacturaRecibida}, '')) LIKE ${pattern} ESCAPE '\\'
            OR LOWER(${eventosCobro.concepto}) LIKE ${pattern} ESCAPE '\\'
            OR LOWER(COALESCE(${eventosCobro.ordenanteNombre}, '')) LIKE ${pattern} ESCAPE '\\'
          )`,
        ];
        if (scope.accessScope.mode === 'SCOPED') {
          const userId = scope.accessScope.userId;
          const effectiveDate = scope.accessScope.effectiveDate;
          conditions.push(
            sql`(
              EXISTS (
                SELECT 1 FROM conciliaciones_pago cp_s
                JOIN asignaciones_clientes sa ON sa.cliente_id = cp_s.cliente_id
                WHERE cp_s.evento_cobro_id = ${eventosCobro.id}
                  AND cp_s.estado = 'ACTIVA'
                  AND (
                    sa.usuario_id = ${userId}
                    OR EXISTS (
                      SELECT 1 FROM delegaciones_temporales sd
                      WHERE sd.activa = 1
                        AND sd.receptor_usuario_id = ${userId}
                        AND sd.cedente_usuario_id = sa.usuario_id
                        AND (sd.cliente_id IS NULL OR sd.cliente_id = cp_s.cliente_id)
                        AND sd.fecha_inicio <= ${effectiveDate}
                        AND sd.fecha_fin >= ${effectiveDate}
                    )
                  )
              )
              OR (
                ${eventosCobro.enrutamientoAlerta} = 'RESPONSABLE_CARTERA'
                AND ${eventosCobro.responsableAlertaUsuarioId} = ${userId}
              )
            )`,
          );
        }
        const whereClause = and(...conditions);
        const [[cnt], rows] = await Promise.all([
          this.db
            .select({ total: sql<number>`COUNT(*)` })
            .from(eventosCobro)
            .where(whereClause),
          this.db
            .select({
              id: eventosCobro.id,
              referenciaTransaccion: eventosCobro.referenciaTransaccion,
              concepto: eventosCobro.concepto,
              ordenanteNombre: eventosCobro.ordenanteNombre,
              fechaCobro: eventosCobro.fechaCobro,
              estado: eventosCobro.estado,
              importeCents: eventosCobro.importeCents,
              divisa: eventosCobro.divisa,
              updatedAt: eventosCobro.updatedAt,
            })
            .from(eventosCobro)
            .where(whereClause)
            .orderBy(desc(eventosCobro.fechaCobro), desc(eventosCobro.updatedAt))
            .limit(limit),
        ]);
        const items: SearchResultItemDto[] = rows.map((r) => ({
          category: 'COBROS',
          id: r.id,
          title: r.referenciaTransaccion,
          subtitle: `${r.ordenanteNombre ?? r.concepto} · ${r.fechaCobro} · ${centsToDecimalString(cents(r.importeCents))} ${r.divisa}`,
          badge: r.estado,
          route: `/cobros/${r.id}`,
          updatedAt: r.updatedAt,
        }));
        return { category, total: Number(cnt?.total ?? 0), items };
      }

      case 'INCIDENCIAS': {
        const scopeSql = clientScopeCondition(scope.accessScope, incidenciasFacturacion.clienteId);
        const match = sql`(
          LOWER(${incidenciasFacturacion.titulo}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${incidenciasFacturacion.motivo}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${incidenciasFacturacion.descripcion}) LIKE ${pattern} ESCAPE '\\'
          OR LOWER(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'
        )`;
        const whereClause = scopeSql ? and(scopeSql, match) : match;
        const [[cnt], rows] = await Promise.all([
          this.db
            .select({ total: sql<number>`COUNT(*)` })
            .from(incidenciasFacturacion)
            .innerJoin(clientes, eq(clientes.id, incidenciasFacturacion.clienteId))
            .where(whereClause),
          this.db
            .select({
              id: incidenciasFacturacion.id,
              titulo: incidenciasFacturacion.titulo,
              clienteNombre: clientes.nombre,
              facturaId: incidenciasFacturacion.facturaId,
              estado: incidenciasFacturacion.estado,
              prioridad: incidenciasFacturacion.prioridad,
              updatedAt: incidenciasFacturacion.updatedAt,
            })
            .from(incidenciasFacturacion)
            .innerJoin(clientes, eq(clientes.id, incidenciasFacturacion.clienteId))
            .where(whereClause)
            .orderBy(desc(incidenciasFacturacion.updatedAt))
            .limit(limit),
        ]);
        const items: SearchResultItemDto[] = rows.map((r) => ({
          category: 'INCIDENCIAS',
          id: r.id,
          title: r.titulo,
          subtitle: `${r.clienteNombre} · Prioridad ${r.prioridad}`,
          badge: r.estado,
          route: r.facturaId ? `/facturacion/${r.facturaId}` : `/cobros?tab=incidencias`,
          updatedAt: r.updatedAt,
        }));
        return { category, total: Number(cnt?.total ?? 0), items };
      }
    }
  }
}
