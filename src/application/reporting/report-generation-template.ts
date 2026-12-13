import { resolveDateWindow } from '../../domain/reporting/date-windows';
import {
  computeDashboardMetrics,
  evaluateSubscriptionMrr,
  resolveInvoicePendingBaseCents,
  resolveInvoiceTotalBaseCents,
  type DashboardComputationOutput,
} from '../../domain/reporting/kpi-calculator';
import type {
  ExportedReportArtifact,
  ReportColumn,
  ReportDataset,
  ReportSummaryMetric,
} from '../../domain/reporting/report-types';
import {
  buildReportFilename,
  buildTempReportR2Key,
  calculateTempReportExpiresAt,
} from '../../domain/reporting/temp-report-policy';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import type { ReportExporterFactoryRegistry } from '../../infrastructure/export/report-exporter-registry';
import { parseBusinessDate, toBusinessDate, type BusinessDate, type UtcIsoString } from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';
import { addCents, cents, centsToDecimalString, ZERO_CENTS } from '../../shared/money';
import type { FormatoInforme, TipoInforme } from '../../shared/reporting';
import type { ReportFilters } from '../../shared/schemas/reporting';
import type { IDomainEventBus } from '../events/domain-event';
import { actorToEventActor, type AuthenticatedActor, type RequestContext } from '../security/types';
import type {
  ClienteReportRowRaw,
  CobroReportRowRaw,
  FacturaReportRowRaw,
  IReportingRepository,
  ITempReportStoragePort,
  ReportingScope,
  SuscripcionReportRowRaw,
  TempReportRecord,
} from './ports';

/**
 * Patrón **Template Method** (`ReportGenerationTemplate`) para la generación y exportación segura de informes
 * (`FR-68`, `FR-77`, `NFR-14`, `NFR-15`, `NFR-25`, `NFR-26`, `NFR-42`).
 *
 * Esqueleto fijo (invariante):
 *   1. Validar y normalizar filtros (`validateAndNormalizeFilters`)
 *   2. Cargar registros acotados estrictamente por RBAC/cartera (`loadScopedRecords`)
 *   3. Construir columnas, filas y resumen en moneda base (`buildDataset`)
 *   4. Exportar mediante `ReportExporterFactory` (**Factory Method**: CSV UTF-8 o PDF `pdf-lib`)
 *   5. Persistir en R2 bajo `tmp/reports/{id}.{ext}` y registrar en `informes_temporales`
 *   6. Publicar evento de auditoría `REPORT_EXPORTED` con usuario, timestamp UTC, filtros y `numRegistros` (`NFR-25`).
 */

export interface ReportTemplateDeps {
  readonly reportingRepo: IReportingRepository;
  readonly storage: ITempReportStoragePort;
  readonly exporterRegistry: ReportExporterFactoryRegistry;
  readonly eventBus: IDomainEventBus;
}

export interface GenerateReportTemplateInput {
  readonly reportId: string;
  readonly actor: AuthenticatedActor;
  readonly scope: ReportingScope;
  readonly formato: FormatoInforme;
  readonly filtros: ReportFilters;
  readonly vistaGuardadaId: string | null;
  readonly retencionHoras: number;
  readonly monedaBase: string;
  readonly generatedAtUtc: UtcIsoString;
  readonly ctx: RequestContext;
}

export interface BuildDatasetContext<TRaw> {
  readonly reportId: string;
  readonly actor: AuthenticatedActor;
  readonly scope: ReportingScope;
  readonly monedaBase: string;
  readonly generatedAtUtc: UtcIsoString;
  readonly filtros: ReportFilters;
  readonly records: TRaw;
}

export interface GeneratedTempReportResult {
  readonly record: TempReportRecord;
  readonly artifact: ExportedReportArtifact;
}

function formatCentsCanonical(amountCents: number, currency: string): string {
  return `${centsToDecimalString(cents(amountCents)).replace('.', ',')} ${currency}`;
}

function formatBpsCanonical(bps: number): string {
  return `${centsToDecimalString(cents(bps)).replace('.', ',')} %`;
}

export abstract class ReportGenerationTemplate<TRaw> {
  abstract readonly tipoInforme: TipoInforme;

  constructor(protected readonly deps: ReportTemplateDeps) {}

  /** Esqueleto fijo (final) del patrón Template Method. */
  async execute(input: GenerateReportTemplateInput): Promise<GeneratedTempReportResult> {
    const normalizedFilters = this.validateAndNormalizeFilters(input.filtros);
    const records = await this.loadScopedRecords(input.scope, normalizedFilters, input.monedaBase, input.generatedAtUtc);
    const dataset = this.buildDataset({
      reportId: input.reportId,
      actor: input.actor,
      scope: input.scope,
      monedaBase: input.monedaBase,
      generatedAtUtc: input.generatedAtUtc,
      filtros: normalizedFilters,
      records,
    });
    const factory = this.deps.exporterRegistry.getFactory(input.formato);
    const artifact = await factory.generate(dataset);
    return this.persistAndAudit(input, normalizedFilters, dataset, artifact);
  }

  protected validateAndNormalizeFilters(filtros: ReportFilters): ReportFilters {
    return filtros;
  }

  protected abstract loadScopedRecords(
    scope: ReportingScope,
    filtros: ReportFilters,
    monedaBase: string,
    generatedAtUtc: UtcIsoString,
  ): Promise<TRaw>;

  protected abstract buildDataset(ctx: BuildDatasetContext<TRaw>): ReportDataset;

  private async persistAndAudit(
    input: GenerateReportTemplateInput,
    normalizedFilters: ReportFilters,
    dataset: ReportDataset,
    artifact: ExportedReportArtifact,
  ): Promise<GeneratedTempReportResult> {
    const r2Key = buildTempReportR2Key(input.reportId, artifact.fileExtension);
    const nombreArchivo = buildReportFilename(this.tipoInforme, input.generatedAtUtc, artifact.fileExtension);
    const expiresAt = calculateTempReportExpiresAt(input.generatedAtUtc, input.retencionHoras);
    const filtrosJson = JSON.stringify(normalizedFilters);

    await this.deps.storage.putTempReport({
      r2Key,
      bytes: artifact.bytes,
      mimeType: artifact.mimeType,
      metadata: {
        reportId: input.reportId,
        tipoInforme: this.tipoInforme,
        formato: input.formato,
        requestedByUserId: input.actor.id,
        expiresAt,
        sha256: artifact.sha256,
      },
    });

    const record: TempReportRecord = {
      id: input.reportId,
      tipoInforme: this.tipoInforme,
      formato: input.formato,
      nombreArchivo,
      mimeType: artifact.mimeType,
      tamanoBytes: artifact.bytes.byteLength,
      sha256: artifact.sha256,
      r2Key,
      filtrosJson,
      alcancePermiso: input.scope.alcance,
      numRegistros: dataset.rows.length,
      estado: 'DISPONIBLE',
      retencionHoras: input.retencionHoras,
      expiresAt,
      deletedAt: null,
      vistaGuardadaId: input.vistaGuardadaId,
      solicitadoPorUsuarioId: input.actor.id,
      createdAt: input.generatedAtUtc,
      updatedAt: input.generatedAtUtc,
    };

    try {
      await this.deps.reportingRepo.insertTempReport(record);
    } catch (error) {
      await this.deps.storage.deleteTempReport(r2Key);
      throw error;
    }

    // NFR-25: auditoría obligatoria con usuario, fecha UTC, filtros aplicados, alcance y numRegistros.
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.REPORT_EXPORTED,
      occurredAt: input.generatedAtUtc,
      actor: actorToEventActor(input.actor),
      entity: { tipo: AUDIT_ENTITIES.INFORME_TEMPORAL, id: record.id },
      after: {
        informeId: record.id,
        tipoInforme: record.tipoInforme,
        formato: record.formato,
        nombreArchivo: record.nombreArchivo,
        alcancePermiso: record.alcancePermiso,
        filtros: normalizedFilters,
        numRegistros: record.numRegistros,
        tamanoBytes: record.tamanoBytes,
        retencionHoras: record.retencionHoras,
        expiresAt: record.expiresAt,
        vistaGuardadaId: record.vistaGuardadaId,
      },
      motivo: `Exportación de informe ${record.tipoInforme} en formato ${record.formato} (${record.numRegistros} registros)`,
      context: { requestId: input.ctx.requestId, ipOrigen: input.ctx.ipOrigen },
    });

    return { record, artifact };
  }
}

/* ------------------------------------------------------------------------------------------------
 * 5 subclases concretas de ReportGenerationTemplate
 * ---------------------------------------------------------------------------------------------- */

/** 1. Informe de Facturas (`FACTURAS`). */
export class FacturasReportGenerator extends ReportGenerationTemplate<readonly FacturaReportRowRaw[]> {
  readonly tipoInforme = 'FACTURAS' as const;

  protected async loadScopedRecords(
    scope: ReportingScope,
    filtros: ReportFilters,
  ): Promise<readonly FacturaReportRowRaw[]> {
    return this.deps.reportingRepo.loadFacturasReportRows(scope, filtros);
  }

  protected buildDataset(ctx: BuildDatasetContext<readonly FacturaReportRowRaw[]>): ReportDataset {
    const columns: ReportColumn[] = [
      { key: 'numero', header: 'Número', align: 'left' },
      { key: 'fechaEmision', header: 'Fecha emisión', align: 'left' },
      { key: 'fechaVencimiento', header: 'Vencimiento', align: 'left' },
      { key: 'cliente', header: 'Cliente', align: 'left' },
      { key: 'tipo', header: 'Tipo', align: 'left' },
      { key: 'estado', header: 'Estado', align: 'left' },
      { key: 'divisa', header: 'Divisa', align: 'left' },
      { key: 'totalOriginal', header: 'Total original', align: 'right' },
      { key: 'totalBase', header: `Total (${ctx.monedaBase})`, align: 'right' },
      { key: 'saldoPendienteBase', header: `Saldo pendiente (${ctx.monedaBase})`, align: 'right' },
      { key: 'categoria', header: 'Categoría', align: 'left' },
    ];

    let totalBaseSum = ZERO_CENTS;
    let saldoPendienteSum = ZERO_CENTS;

    const rows = ctx.records.map((r) => {
      const totalBase = resolveInvoiceTotalBaseCents({
        divisa: r.divisa,
        monedaBase: ctx.monedaBase,
        importeTotalCents: r.importeTotalCents,
        importeTotalMonedaBaseCents: r.importeTotalMonedaBaseCents,
        tasaCambioMicrosSnapshot: r.tasaCambioMicrosSnapshot,
      });
      const pendingBase = resolveInvoicePendingBaseCents({
        divisa: r.divisa,
        monedaBase: ctx.monedaBase,
        saldoPendienteCents: r.saldoPendienteCents,
        tasaCambioMicrosSnapshot: r.tasaCambioMicrosSnapshot,
      });
      totalBaseSum = addCents(totalBaseSum, totalBase);
      saldoPendienteSum = addCents(saldoPendienteSum, pendingBase);

      return {
        numero: r.numeroFactura ?? 'Sin numerar',
        fechaEmision: r.fechaEmision ?? '-',
        fechaVencimiento: r.fechaVencimiento,
        cliente: r.clienteNombre,
        tipo: r.tipo,
        estado: r.estado,
        divisa: r.divisa,
        totalOriginal: formatCentsCanonical(r.importeTotalCents, r.divisa),
        totalBase: formatCentsCanonical(totalBase, ctx.monedaBase),
        saldoPendienteBase: formatCentsCanonical(pendingBase, ctx.monedaBase),
        categoria: r.categoria,
      };
    });

    const summary: ReportSummaryMetric[] = [
      { label: 'Nº facturas', value: String(rows.length) },
      { label: `Facturado total (${ctx.monedaBase})`, value: formatCentsCanonical(totalBaseSum, ctx.monedaBase) },
      { label: `Saldo pendiente total (${ctx.monedaBase})`, value: formatCentsCanonical(saldoPendienteSum, ctx.monedaBase) },
    ];

    return {
      reportId: ctx.reportId,
      tipoInforme: this.tipoInforme,
      titulo: 'Informe de Facturas',
      subtitulo: 'Listado filtrado de facturas y saldos en moneda base',
      generatedAtUtc: ctx.generatedAtUtc,
      generatedByEmail: ctx.actor.email,
      alcance: ctx.scope.alcance,
      monedaBase: ctx.monedaBase,
      filtrosAplicados: ctx.filtros as Record<string, unknown>,
      columns,
      rows,
      summary,
    };
  }
}

/** 2. Informe de Clientes (`CLIENTES`). */
export class ClientesReportGenerator extends ReportGenerationTemplate<readonly ClienteReportRowRaw[]> {
  readonly tipoInforme = 'CLIENTES' as const;

  protected async loadScopedRecords(
    scope: ReportingScope,
    filtros: ReportFilters,
    monedaBase: string,
  ): Promise<readonly ClienteReportRowRaw[]> {
    return this.deps.reportingRepo.loadClientesReportRows(scope, filtros, monedaBase);
  }

  protected buildDataset(ctx: BuildDatasetContext<readonly ClienteReportRowRaw[]>): ReportDataset {
    const columns: ReportColumn[] = [
      { key: 'nombre', header: 'Nombre', align: 'left' },
      { key: 'razonSocial', header: 'Razón social', align: 'left' },
      { key: 'idFiscal', header: 'ID Fiscal', align: 'left' },
      { key: 'pais', header: 'País', align: 'left' },
      { key: 'sector', header: 'Sector', align: 'left' },
      { key: 'estado', header: 'Estado', align: 'left' },
      { key: 'divisa', header: 'Divisa', align: 'left' },
      { key: 'responsable', header: 'Responsable', align: 'left' },
      { key: 'facturacionBase', header: `Facturación acumulada (${ctx.monedaBase})`, align: 'right' },
    ];

    let totalFacturacion = ZERO_CENTS;
    let activosCount = 0;

    const rows = ctx.records.map((r) => {
      if (r.estado === 'ACTIVO') activosCount += 1;
      totalFacturacion = addCents(totalFacturacion, cents(r.facturacionAcumuladaBaseCents));
      return {
        nombre: r.nombre,
        razonSocial: r.razonSocial,
        idFiscal: r.idFiscal,
        pais: r.pais,
        sector: r.sector,
        estado: r.estado,
        divisa: r.divisa,
        responsable: r.responsableNombre ?? 'Sin asignar',
        facturacionBase: formatCentsCanonical(r.facturacionAcumuladaBaseCents, ctx.monedaBase),
      };
    });

    const summary: ReportSummaryMetric[] = [
      { label: 'Nº clientes', value: String(rows.length) },
      { label: 'Clientes activos', value: String(activosCount) },
      { label: `Facturación total (${ctx.monedaBase})`, value: formatCentsCanonical(totalFacturacion, ctx.monedaBase) },
    ];

    return {
      reportId: ctx.reportId,
      tipoInforme: this.tipoInforme,
      titulo: 'Informe de Clientes',
      subtitulo: 'Cartera de clientes con datos fiscales y facturación acumulada',
      generatedAtUtc: ctx.generatedAtUtc,
      generatedByEmail: ctx.actor.email,
      alcance: ctx.scope.alcance,
      monedaBase: ctx.monedaBase,
      filtrosAplicados: ctx.filtros as Record<string, unknown>,
      columns,
      rows,
      summary,
    };
  }
}

/** 3. Informe de Cobros (`COBROS`). */
export class CobrosReportGenerator extends ReportGenerationTemplate<readonly CobroReportRowRaw[]> {
  readonly tipoInforme = 'COBROS' as const;

  protected async loadScopedRecords(
    scope: ReportingScope,
    filtros: ReportFilters,
    monedaBase: string,
  ): Promise<readonly CobroReportRowRaw[]> {
    return this.deps.reportingRepo.loadCobrosReportRows(scope, filtros, monedaBase);
  }

  protected buildDataset(ctx: BuildDatasetContext<readonly CobroReportRowRaw[]>): ReportDataset {
    const columns: ReportColumn[] = [
      { key: 'fechaCobro', header: 'Fecha cobro', align: 'left' },
      { key: 'origen', header: 'Origen', align: 'left' },
      { key: 'referencia', header: 'Referencia', align: 'left' },
      { key: 'factura', header: 'Factura', align: 'left' },
      { key: 'cliente', header: 'Cliente', align: 'left' },
      { key: 'estado', header: 'Estado', align: 'left' },
      { key: 'divisa', header: 'Divisa', align: 'left' },
      { key: 'importeCobro', header: 'Importe cobro', align: 'right' },
      { key: 'importeImputadoBase', header: `Importe imputado (${ctx.monedaBase})`, align: 'right' },
    ];

    let totalConciliadoBase = ZERO_CENTS;
    let pendientesODiscrepancia = 0;

    const rows = ctx.records.map((r) => {
      totalConciliadoBase = addCents(totalConciliadoBase, cents(r.importeImputadoBaseCents));
      if (r.estado === 'PENDIENTE' || r.estado === 'CON_DISCREPANCIA' || r.estado === 'CONCILIADO_PARCIAL') {
        pendientesODiscrepancia += 1;
      }
      return {
        fechaCobro: r.fechaCobro,
        origen: r.origenPago,
        referencia: r.referenciaTransaccion,
        factura: r.numeroFactura ?? '-',
        cliente: r.clienteNombre ?? 'Sin asignar',
        estado: r.estado,
        divisa: r.divisa,
        importeCobro: formatCentsCanonical(r.importeCobroCents, r.divisa),
        importeImputadoBase: formatCentsCanonical(r.importeImputadoBaseCents, ctx.monedaBase),
      };
    });

    const summary: ReportSummaryMetric[] = [
      { label: 'Nº movimientos', value: String(rows.length) },
      { label: `Importe conciliado (${ctx.monedaBase})`, value: formatCentsCanonical(totalConciliadoBase, ctx.monedaBase) },
      { label: 'Pendientes / discrepancia', value: String(pendientesODiscrepancia) },
    ];

    return {
      reportId: ctx.reportId,
      tipoInforme: this.tipoInforme,
      titulo: 'Informe de Cobros y Conciliaciones',
      subtitulo: 'Movimientos de pago e imputaciones en moneda base',
      generatedAtUtc: ctx.generatedAtUtc,
      generatedByEmail: ctx.actor.email,
      alcance: ctx.scope.alcance,
      monedaBase: ctx.monedaBase,
      filtrosAplicados: ctx.filtros as Record<string, unknown>,
      columns,
      rows,
      summary,
    };
  }
}

/** 4. Informe de Suscripciones (`SUSCRIPCIONES`). */
export class SuscripcionesReportGenerator extends ReportGenerationTemplate<{
  fechaReferencia: BusinessDate;
  rows: readonly SuscripcionReportRowRaw[];
}> {
  readonly tipoInforme = 'SUSCRIPCIONES' as const;

  protected async loadScopedRecords(
    scope: ReportingScope,
    filtros: ReportFilters,
    monedaBase: string,
    generatedAtUtc: UtcIsoString,
  ): Promise<{ fechaReferencia: BusinessDate; rows: readonly SuscripcionReportRowRaw[] }> {
    const fechaReferencia = filtros.fechaReferencia
      ? parseBusinessDate(filtros.fechaReferencia)
      : toBusinessDate(generatedAtUtc);
    const rows = await this.deps.reportingRepo.loadSuscripcionesReportRows(scope, filtros, fechaReferencia, monedaBase);
    return { fechaReferencia, rows };
  }

  protected buildDataset(
    ctx: BuildDatasetContext<{ fechaReferencia: BusinessDate; rows: readonly SuscripcionReportRowRaw[] }>,
  ): ReportDataset {
    const columns: ReportColumn[] = [
      { key: 'cliente', header: 'Cliente', align: 'left' },
      { key: 'plan', header: 'Plan', align: 'left' },
      { key: 'periodicidad', header: 'Periodicidad', align: 'left' },
      { key: 'estado', header: 'Estado', align: 'left' },
      { key: 'fechaInicio', header: 'Fecha inicio', align: 'left' },
      { key: 'tarifaAcordada', header: 'Tarifa acordada', align: 'right' },
      { key: 'divisa', header: 'Divisa', align: 'left' },
      { key: 'mrrBase', header: `MRR equivalente (${ctx.monedaBase})`, align: 'right' },
    ];

    let activas = 0;
    let totalMrr = ZERO_CENTS;

    const rows = ctx.records.rows.map((r) => {
      const mrrEval = evaluateSubscriptionMrr(r, ctx.records.fechaReferencia, ctx.monedaBase);
      if (mrrEval.eligible) activas += 1;
      if (mrrEval.eligible && mrrEval.monthlyBaseCents !== null) {
        totalMrr = addCents(totalMrr, mrrEval.monthlyBaseCents);
      }
      const mrrLabel = !mrrEval.eligible
        ? formatCentsCanonical(0, ctx.monedaBase)
        : mrrEval.missingExchangeRate || mrrEval.monthlyBaseCents === null
          ? 'Sin tasa cambio'
          : formatCentsCanonical(mrrEval.monthlyBaseCents, ctx.monedaBase);

      return {
        cliente: r.clienteNombre,
        plan: r.planNombre,
        periodicidad: r.periodicidadBase,
        estado: r.estado,
        fechaInicio: r.fechaInicio,
        tarifaAcordada: formatCentsCanonical(r.tarifaAcordadaCents, r.divisa),
        divisa: r.divisa,
        mrrBase: mrrLabel,
      };
    });

    const summary: ReportSummaryMetric[] = [
      { label: 'Nº suscripciones', value: String(rows.length) },
      { label: 'Suscripciones activas vigentes', value: String(activas) },
      { label: `MRR lineal total (${ctx.monedaBase})`, value: formatCentsCanonical(totalMrr, ctx.monedaBase) },
    ];

    return {
      reportId: ctx.reportId,
      tipoInforme: this.tipoInforme,
      titulo: 'Informe de Suscripciones y MRR Lineal',
      subtitulo: `Agregación determinista de ingresos recurrentes a fecha ${ctx.records.fechaReferencia} (A-15)`,
      generatedAtUtc: ctx.generatedAtUtc,
      generatedByEmail: ctx.actor.email,
      alcance: ctx.scope.alcance,
      monedaBase: ctx.monedaBase,
      filtrosAplicados: ctx.filtros as Record<string, unknown>,
      columns,
      rows,
      summary,
    };
  }
}

/** 5. Informe de Resumen Financiero Consolidado (`RESUMEN_FINANCIERO`). */
export class ResumenFinancieroReportGenerator extends ReportGenerationTemplate<{
  etiquetaPeriodo: string;
  desde: BusinessDate;
  hasta: BusinessDate;
  computed: DashboardComputationOutput;
}> {
  readonly tipoInforme = 'RESUMEN_FINANCIERO' as const;

  protected async loadScopedRecords(
    scope: ReportingScope,
    filtros: ReportFilters,
    monedaBase: string,
    generatedAtUtc: UtcIsoString,
  ): Promise<{
    etiquetaPeriodo: string;
    desde: BusinessDate;
    hasta: BusinessDate;
    computed: DashboardComputationOutput;
  }> {
    const fechaReferencia = filtros.fechaReferencia
      ? parseBusinessDate(filtros.fechaReferencia)
      : toBusinessDate(generatedAtUtc);
    const window = resolveDateWindow({
      granularity: filtros.granularity ?? 'MES',
      fechaReferencia,
      desde: filtros.desde ? parseBusinessDate(filtros.desde) : undefined,
      hasta: filtros.hasta ? parseBusinessDate(filtros.hasta) : undefined,
    });
    const raw = await this.deps.reportingRepo.loadDashboardRawData(scope, {
      desde: window.desde,
      hasta: window.hasta,
      fechaReferencia: window.fechaReferencia,
      monedaBase,
      clienteId: filtros.clienteId,
      divisa: filtros.divisa,
    });
    const computed = computeDashboardMetrics({
      window,
      monedaBase,
      ...raw,
    });
    return {
      etiquetaPeriodo: window.etiquetaPeriodo,
      desde: window.desde,
      hasta: window.hasta,
      computed,
    };
  }

  protected buildDataset(
    ctx: BuildDatasetContext<{
      etiquetaPeriodo: string;
      desde: BusinessDate;
      hasta: BusinessDate;
      computed: DashboardComputationOutput;
    }>,
  ): ReportDataset {
    const columns: ReportColumn[] = [
      { key: 'periodo', header: 'Periodo', align: 'left' },
      { key: 'facturadoBruto', header: 'Facturado bruto', align: 'right' },
      { key: 'rectificado', header: 'Rectificado', align: 'right' },
      { key: 'facturadoNeto', header: 'Facturado neto', align: 'right' },
      { key: 'cobrado', header: 'Cobrado', align: 'right' },
      { key: 'pendiente', header: 'Pendiente', align: 'right' },
      { key: 'vencido', header: 'Vencido', align: 'right' },
      { key: 'incobrable', header: 'Incobrable', align: 'right' },
    ];

    const { kpis, series } = ctx.records.computed;

    const rows = series.map((pt) => ({
      periodo: `${pt.label} (${pt.bucketKey})`,
      facturadoBruto: formatCentsCanonical(pt.facturadoBrutoCents, ctx.monedaBase),
      rectificado: formatCentsCanonical(pt.rectificadoCents, ctx.monedaBase),
      facturadoNeto: formatCentsCanonical(pt.facturadoNetoCents, ctx.monedaBase),
      cobrado: formatCentsCanonical(pt.cobradoCents, ctx.monedaBase),
      pendiente: formatCentsCanonical(pt.pendienteCents, ctx.monedaBase),
      vencido: formatCentsCanonical(pt.vencidoCents, ctx.monedaBase),
      incobrable: formatCentsCanonical(pt.incobrableCents, ctx.monedaBase),
    }));

    const summary: ReportSummaryMetric[] = [
      { label: 'Facturado neto', value: formatCentsCanonical(kpis.facturadoNetoCents, ctx.monedaBase) },
      { label: 'Cobrado', value: formatCentsCanonical(kpis.cobradoCents, ctx.monedaBase) },
      { label: 'Pendiente periodo', value: formatCentsCanonical(kpis.pendientePeriodoCents, ctx.monedaBase) },
      { label: 'Incobrable', value: formatCentsCanonical(kpis.incobrableCents, ctx.monedaBase) },
      { label: 'MRR activo', value: formatCentsCanonical(kpis.mrrSuscripcionesActivasCents, ctx.monedaBase) },
      { label: 'Tasa de cobro', value: formatBpsCanonical(kpis.tasaCobroBps) },
    ];

    return {
      reportId: ctx.reportId,
      tipoInforme: this.tipoInforme,
      titulo: 'Resumen Financiero Consolidado',
      subtitulo: `${ctx.records.etiquetaPeriodo} (${ctx.records.desde} a ${ctx.records.hasta})`,
      generatedAtUtc: ctx.generatedAtUtc,
      generatedByEmail: ctx.actor.email,
      alcance: ctx.scope.alcance,
      monedaBase: ctx.monedaBase,
      filtrosAplicados: ctx.filtros as Record<string, unknown>,
      columns,
      rows,
      summary,
    };
  }
}

/** Registro extensible de generadores concretos del patrón Template Method. */
export class ReportGeneratorRegistry {
  private readonly generators = new Map<TipoInforme, ReportGenerationTemplate<unknown>>();

  constructor(generators: readonly ReportGenerationTemplate<unknown>[]) {
    for (const generator of generators) {
      this.generators.set(generator.tipoInforme, generator);
    }
  }

  getGenerator(tipoInforme: TipoInforme): ReportGenerationTemplate<unknown> {
    const gen = this.generators.get(tipoInforme);
    if (gen === undefined) {
      throw new UnprocessableEntityError(`No existe un generador registrado para el tipo de informe "${tipoInforme}".`);
    }
    return gen;
  }
}
