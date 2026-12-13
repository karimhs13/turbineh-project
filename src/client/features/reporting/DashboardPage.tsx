import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { cents, centsToDecimalString, parseDecimalToCents } from '../../../shared/money';
import {
  DASHBOARD_GRANULARITY_VALUES,
  type DashboardDrilldownMetric,
  type DashboardGranularity,
  type PeriodicidadObjetivo,
  type TipoObjetivo,
} from '../../../shared/reporting';
import type {
  DashboardDrilldownResponse,
  DashboardResponse,
  DashboardTimeSeriesPoint,
  ObjectiveHistoryResponse,
  ObjectiveProgressDto,
} from '../../../shared/schemas/reporting';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import {
  createObjective,
  deactivateObjective,
  downloadTempReportFile,
  exportReport,
  fetchDashboard,
  fetchDashboardDrilldown,
  fetchObjectiveHistory,
  fetchObjectives,
  reactivateObjective,
  updateObjective,
} from '../../api/reporting';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import {
  Alert,
  Button,
  EmptyState,
  Field,
  formatUtcInstant,
  INPUT_CLASS,
  Modal,
  Pagination,
  TableSkeleton,
} from '../../components/ui';
import {
  DRILLDOWN_METRIC_LABELS,
  ESTADO_PROGRESO_STYLES,
  formatBpsPercent,
  formatCentsDisplay,
  GRANULARITY_LABELS,
  ObjectiveProgressBadge,
  shiftReferenceDate,
  TIPO_CAMBIO_OBJETIVO_LABELS,
  TIPO_OBJETIVO_LABELS,
} from './reportingUi';

function todayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Gráfico SVG puro accesible de barras comparativas (Facturado neto vs Cobrado). */
function RevenueComparisonChart({
  series,
  currency,
}: {
  series: readonly DashboardTimeSeriesPoint[];
  currency: string;
}) {
  const maxVal = series.reduce(
    (acc, pt) => Math.max(acc, Math.max(0, pt.facturadoNetoCents), Math.max(0, pt.cobradoCents)),
    0,
  );
  const hasActivity = maxVal > 0;
  const chartHeight = 180;
  const groupWidth = Math.max(24, Math.min(54, Math.floor(680 / Math.max(series.length, 1))));
  const svgWidth = Math.max(360, series.length * groupWidth + 32);

  if (!hasActivity) {
    return (
      <EmptyState
        title="Sin movimientos en este periodo"
        description="No hay facturas emitidas ni cobros conciliados dentro de la ventana seleccionada."
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-brand-600" aria-hidden="true" />
          Facturado neto ({currency})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm bg-emerald-500" aria-hidden="true" />
          Cobrado ({currency})
        </span>
      </div>

      <div className="overflow-x-auto pb-2">
        <svg
          role="img"
          aria-label="Evolución comparativa de Facturado neto frente a Cobrado"
          viewBox={`0 0 ${svgWidth} ${chartHeight + 34}`}
          className="h-56 w-full min-w-[360px]"
        >
          <line x1={12} y1={chartHeight} x2={svgWidth - 12} y2={chartHeight} stroke="#cbd5e1" strokeWidth={1} />
          {series.map((pt, idx) => {
            const xBase = 16 + idx * groupWidth;
            const barW = Math.max(5, Math.floor((groupWidth - 8) / 2));
            const hFact = Math.max(0, Math.round((Math.max(0, pt.facturadoNetoCents) / maxVal) * (chartHeight - 16)));
            const hCob = Math.max(0, Math.round((Math.max(0, pt.cobradoCents) / maxVal) * (chartHeight - 16)));
            const showLabel = series.length <= 14 || idx % Math.ceil(series.length / 10) === 0 || idx === series.length - 1;
            return (
              <g key={pt.bucketKey}>
                <rect
                  x={xBase}
                  y={chartHeight - hFact}
                  width={barW}
                  height={hFact}
                  rx={2}
                  className="fill-brand-600"
                >
                  <title>{`${pt.label}: Facturado neto ${formatCentsDisplay(pt.facturadoNetoCents, currency)}`}</title>
                </rect>
                <rect
                  x={xBase + barW + 2}
                  y={chartHeight - hCob}
                  width={barW}
                  height={hCob}
                  rx={2}
                  className="fill-emerald-500"
                >
                  <title>{`${pt.label}: Cobrado ${formatCentsDisplay(pt.cobradoCents, currency)}`}</title>
                </rect>
                {showLabel && (
                  <text
                    x={xBase + barW}
                    y={chartHeight + 16}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px]"
                  >
                    {pt.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/**
 * Dashboard Financiero consolidado en moneda base con drill-down interactivo y Objetivos Financieros
 * (`FR-13`, `FR-24`, `FR-25`, `FR-30`, `FR-67`, `FR-88`, `NFR-18`, `NFR-22`, `A-15`).
 */
export default function DashboardPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canManageObjectives = hasPermission('objectives.manage');
  const canExport = hasPermission('reports.export');

  const [granularity, setGranularity] = useState<DashboardGranularity>('MES');
  const [fechaReferencia, setFechaReferencia] = useState<string>(todayUtcDate);
  const [divisaFilter, setDivisaFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [exportingSummary, setExportingSummary] = useState(false);

  // Gestión ampliada de objetivos (incluyendo inactivos opcionalmente)
  const [showInactiveObjectives, setShowInactiveObjectives] = useState(false);
  const [allObjectives, setAllObjectives] = useState<ObjectiveProgressDto[] | null>(null);

  // Modal Drill-Down
  const [drillMetric, setDrillMetric] = useState<DashboardDrilldownMetric | null>(null);
  const [drillPage, setDrillPage] = useState(1);
  const [drillLoading, setDrillLoading] = useState(false);
  const [drillError, setDrillError] = useState<string | null>(null);
  const [drillData, setDrillData] = useState<DashboardDrilldownResponse | null>(null);

  // Modal Historial de Objetivo
  const [historyModalObj, setHistoryModalObj] = useState<ObjectiveProgressDto | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyData, setHistoryData] = useState<ObjectiveHistoryResponse | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Modal Crear / Editar Objetivo
  const [objectiveFormMode, setObjectiveFormMode] = useState<'create' | 'edit' | null>(null);
  const [editingObjective, setEditingObjective] = useState<ObjectiveProgressDto | null>(null);
  const [objNombre, setObjNombre] = useState('');
  const [objTipo, setObjTipo] = useState<TipoObjetivo>('FACTURACION');
  const [objPeriodicidad, setObjPeriodicidad] = useState<PeriodicidadObjetivo>('MENSUAL');
  const [objPeriodo, setObjPeriodo] = useState(todayUtcDate().slice(0, 7));
  const [objImporteDecimal, setObjImporteDecimal] = useState('5000.00');
  const [objNotas, setObjNotas] = useState('');
  const [objMotivo, setObjMotivo] = useState('');
  const [objBusy, setObjBusy] = useState(false);
  const [objError, setObjError] = useState<ApiClientError | null>(null);
  const [objFieldErrors, setObjFieldErrors] = useState<Record<string, string>>({});

  // Modal Desactivar / Reactivar Objetivo
  const [toggleTarget, setToggleTarget] = useState<ObjectiveProgressDto | null>(null);
  const [toggleMotivo, setToggleMotivo] = useState('');
  const [toggleBusy, setToggleBusy] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDashboard({
        granularity,
        fechaReferencia,
        divisa: divisaFilter || undefined,
      });
      setDashboard(data);
    } catch (err: unknown) {
      setError(toClientError(err));
    } finally {
      setLoading(false);
    }
  }, [granularity, fechaReferencia, divisaFilter]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const loadAllObjectives = useCallback(async () => {
    if (!showInactiveObjectives) {
      setAllObjectives(null);
      return;
    }
    try {
      const res = await fetchObjectives({ fechaReferencia });
      setAllObjectives(res.items);
    } catch {
      // Mantiene objetivos del dashboard
    }
  }, [showInactiveObjectives, fechaReferencia]);

  useEffect(() => {
    void loadAllObjectives();
  }, [loadAllObjectives]);

  // Cargar drill-down al abrir modal o cambiar página
  useEffect(() => {
    if (drillMetric === null) return;
    setDrillLoading(true);
    setDrillError(null);
    fetchDashboardDrilldown({
      granularity,
      metric: drillMetric,
      fechaReferencia,
      divisa: divisaFilter || undefined,
      limit: 20,
      offset: (drillPage - 1) * 20,
    })
      .then((res) => setDrillData(res))
      .catch((err: unknown) => setDrillError(toClientError(err).message))
      .finally(() => setDrillLoading(false));
  }, [drillMetric, drillPage, granularity, fechaReferencia, divisaFilter]);

  const openDrilldown = (metric: DashboardDrilldownMetric) => {
    setDrillPage(1);
    setDrillData(null);
    setDrillMetric(metric);
  };

  const handleQuickExportSummary = async (formato: 'CSV' | 'PDF') => {
    setExportingSummary(true);
    try {
      const report = await exportReport(
        {
          tipoInforme: 'RESUMEN_FINANCIERO',
          formato,
          filtros: {
            granularity,
            fechaReferencia,
            ...(divisaFilter ? { divisa: divisaFilter } : {}),
          },
          retencionHoras: 24,
        },
        `dash-summary-${granularity}-${fechaReferencia}-${formato}-${Date.now()}`,
      );
      await downloadTempReportFile(report.id, report.nombreArchivo);
      toast.show(`Resumen financiero (${formato}) generado y descargado.`, { tone: 'success' });
    } catch (err: unknown) {
      toast.show(toClientError(err).message, { tone: 'error' });
    } finally {
      setExportingSummary(false);
    }
  };

  const openCreateObjective = () => {
    setObjectiveFormMode('create');
    setEditingObjective(null);
    setObjNombre('');
    setObjTipo('FACTURACION');
    setObjPeriodicidad('MENSUAL');
    setObjPeriodo(fechaReferencia.slice(0, 7));
    setObjImporteDecimal('5000.00');
    setObjNotas('');
    setObjMotivo('Configuración inicial de objetivo');
    setObjError(null);
    setObjFieldErrors({});
  };

  const openEditObjective = (obj: ObjectiveProgressDto) => {
    setObjectiveFormMode('edit');
    setEditingObjective(obj);
    setObjNombre(obj.nombre);
    setObjTipo(obj.tipo);
    setObjPeriodicidad(obj.periodicidad);
    setObjPeriodo(obj.periodo);
    setObjImporteDecimal(centsToDecimalString(cents(obj.importeObjetivoCents)));
    setObjNotas(obj.notas ?? '');
    setObjMotivo('');
    setObjError(null);
    setObjFieldErrors({});
  };

  const openHistoryModal = async (obj: ObjectiveProgressDto) => {
    setHistoryModalObj(obj);
    setHistoryLoading(true);
    setHistoryError(null);
    setHistoryData(null);
    try {
      const res = await fetchObjectiveHistory(obj.id);
      setHistoryData(res);
    } catch (err: unknown) {
      setHistoryError(toClientError(err).message);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleSubmitObjective = async (event: React.FormEvent) => {
    event.preventDefault();
    setObjError(null);
    setObjFieldErrors({});

    let importeCents: number;
    try {
      importeCents = parseDecimalToCents(objImporteDecimal.trim());
      if (importeCents <= 0) {
        setObjFieldErrors({ importeObjetivoCents: 'El importe objetivo debe ser mayor que 0.' });
        return;
      }
    } catch {
      setObjFieldErrors({ importeObjetivoCents: 'Introduzca un importe válido con hasta 2 decimales (p. ej. 5000.00).' });
      return;
    }

    setObjBusy(true);
    try {
      if (objectiveFormMode === 'create') {
        await createObjective({
          nombre: objNombre.trim(),
          tipo: objTipo,
          periodicidad: objPeriodicidad,
          periodo: objPeriodo.trim(),
          importeObjetivoCents: importeCents,
          notas: objNotas.trim() || null,
          motivo: objMotivo.trim() || 'Configuración inicial de objetivo',
        });
        toast.show('Objetivo financiero creado correctamente.', { tone: 'success' });
      } else if (objectiveFormMode === 'edit' && editingObjective !== null) {
        await updateObjective(editingObjective.id, {
          nombre: objNombre.trim(),
          importeObjetivoCents: importeCents,
          notas: objNotas.trim() || null,
          motivo: objMotivo.trim(),
          version: editingObjective.version,
        });
        toast.show('Objetivo financiero actualizado y registrado en historial.', { tone: 'success' });
      }
      setObjectiveFormMode(null);
      await Promise.all([loadDashboard(), loadAllObjectives()]);
    } catch (err: unknown) {
      const clientErr = toClientError(err);
      setObjError(clientErr);
      setObjFieldErrors(fieldErrorsFrom(clientErr));
    } finally {
      setObjBusy(false);
    }
  };

  const handleConfirmToggleObjective = async (event: React.FormEvent) => {
    event.preventDefault();
    if (toggleTarget === null) return;
    setToggleBusy(true);
    setToggleError(null);
    try {
      if (toggleTarget.activo) {
        await deactivateObjective(toggleTarget.id, {
          motivo: toggleMotivo.trim(),
          version: toggleTarget.version,
        });
        toast.show('Objetivo desactivado conservando su historial.', { tone: 'success' });
      } else {
        await reactivateObjective(toggleTarget.id, {
          motivo: toggleMotivo.trim(),
          version: toggleTarget.version,
        });
        toast.show('Objetivo reactivado correctamente.', { tone: 'success' });
      }
      setToggleTarget(null);
      setToggleMotivo('');
      await Promise.all([loadDashboard(), loadAllObjectives()]);
    } catch (err: unknown) {
      setToggleError(toClientError(err).message);
    } finally {
      setToggleBusy(false);
    }
  };

  const displayedObjectives = showInactiveObjectives && allObjectives !== null ? allObjectives : (dashboard?.objetivos ?? []);
  const monedaBase = dashboard?.monedaBase ?? 'EUR';

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Dashboard Financiero</h1>
            {dashboard !== null && (
              <span className="inline-flex items-center rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-200">
                {dashboard.alcance === 'GLOBAL' ? 'Global TurbineH' : 'Mi cartera y delegaciones'}
              </span>
            )}
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              Moneda base: {monedaBase}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Métricas consolidadas en moneda base con precisión exacta al céntimo y navegación interactiva hasta el detalle de cada cifra.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <>
              <Button
                variant="secondary"
                busy={exportingSummary}
                busyLabel="Exportando…"
                onClick={() => void handleQuickExportSummary('PDF')}
              >
                Exportar resumen PDF
              </Button>
              <Button
                variant="secondary"
                busy={exportingSummary}
                busyLabel="Exportando…"
                onClick={() => void handleQuickExportSummary('CSV')}
              >
                CSV
              </Button>
            </>
          )}
          <Link
            to="/informes"
            className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Centro de informes →
          </Link>
        </div>
      </header>

      {/* Controles de periodo */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Granularidad temporal" className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
            {DASHBOARD_GRANULARITY_VALUES.map((g) => (
              <button
                key={g}
                type="button"
                role="tab"
                aria-selected={granularity === g}
                onClick={() => setGranularity(g)}
                className={[
                  'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
                  granularity === g ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900',
                ].join(' ')}
              >
                {GRANULARITY_LABELS[g]}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant="secondary"
              onClick={() => setFechaReferencia((prev) => shiftReferenceDate(prev, granularity, -1))}
              className="px-3 py-1.5 text-xs"
            >
              ◀ Anterior
            </Button>
            <Button
              variant="secondary"
              onClick={() => setFechaReferencia(todayUtcDate())}
              className="px-3 py-1.5 text-xs"
            >
              Hoy
            </Button>
            <Button
              variant="secondary"
              onClick={() => setFechaReferencia((prev) => shiftReferenceDate(prev, granularity, 1))}
              className="px-3 py-1.5 text-xs"
            >
              Siguiente ▶
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {dashboard !== null && (
            <span className="text-sm font-semibold text-slate-800">
              {dashboard.etiquetaPeriodo}{' '}
              <span className="font-normal text-slate-500">
                ({dashboard.desde} — {dashboard.hasta})
              </span>
            </span>
          )}
          <select
            aria-label="Filtrar por divisa original"
            value={divisaFilter}
            onChange={(e) => setDivisaFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="">Todas las divisas</option>
            <option value="EUR">Solo EUR</option>
            <option value="CHF">Solo CHF</option>
            <option value="GBP">Solo GBP</option>
            <option value="USD">Solo USD</option>
          </select>
        </div>
      </section>

      {error !== null && (
        <Alert
          tone="error"
          title="No se pudo cargar el Dashboard Financiero"
          requestId={error.requestId}
          action={
            <Button variant="secondary" onClick={() => void loadDashboard()}>
              Reintentar
            </Button>
          }
        >
          {error.message}
        </Alert>
      )}

      {loading && dashboard === null && <TableSkeleton rows={6} />}

      {dashboard !== null && (
        <>
          {/* Grid de KPIs clicables (FR-13, FR-67, FR-88) */}
          <section aria-label="Indicadores financieros clave" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {/* Facturado neto */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Facturado neto</p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                  {formatCentsDisplay(dashboard.kpis.facturadoNetoCents, monedaBase)}
                </p>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
                  <button
                    type="button"
                    onClick={() => openDrilldown('FACTURADO')}
                    className="underline decoration-dotted hover:text-brand-700"
                  >
                    Bruto: {formatCentsDisplay(dashboard.kpis.facturadoBrutoCents, monedaBase)} ({dashboard.kpis.facturasEmitidasCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => openDrilldown('RECTIFICADO')}
                    className="underline decoration-dotted hover:text-rose-700"
                  >
                    Rectif.: −{formatCentsDisplay(dashboard.kpis.rectificadoCents, monedaBase)} ({dashboard.kpis.rectificativasEmitidasCount})
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => openDrilldown('FACTURADO')}
                className="mt-4 inline-flex items-center text-xs font-semibold text-brand-700 hover:underline"
              >
                Ver desglose de facturas →
              </button>
            </div>

            {/* Cobrado */}
            <button
              type="button"
              onClick={() => openDrilldown('COBRADO')}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition-shadow hover:border-emerald-300 hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cobrado en periodo</p>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                    Tasa: {formatBpsPercent(dashboard.kpis.tasaCobroBps)}
                  </span>
                </div>
                <p className="mt-2 text-2xl font-bold tabular-nums text-emerald-700">
                  {formatCentsDisplay(dashboard.kpis.cobradoCents, monedaBase)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {dashboard.kpis.conciliacionesActivasCount} conciliación{dashboard.kpis.conciliacionesActivasCount === 1 ? '' : 'es'} activa{dashboard.kpis.conciliacionesActivasCount === 1 ? '' : 's'}
                </p>
              </div>
              <span className="mt-4 text-xs font-semibold text-brand-700">Ver desglose →</span>
            </button>

            {/* Pendiente */}
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Pendiente del periodo</p>
                  <button
                    type="button"
                    onClick={() => openDrilldown('PENDIENTE_ACUMULADO')}
                    className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    Acumulado: {formatCentsDisplay(dashboard.kpis.pendienteAcumuladoCents, monedaBase)}
                  </button>
                </div>
                <p className="mt-2 text-2xl font-bold tabular-nums text-amber-700">
                  {formatCentsDisplay(dashboard.kpis.pendientePeriodoCents, monedaBase)}
                </p>
                <p className="mt-1 text-xs text-slate-500">Saldo vivo de facturas emitidas/vencidas</p>
              </div>
              <button
                type="button"
                onClick={() => openDrilldown('PENDIENTE')}
                className="mt-4 inline-flex items-center text-xs font-semibold text-brand-700 hover:underline"
              >
                Ver desglose →
              </button>
            </div>

            {/* Vencido */}
            <button
              type="button"
              onClick={() => openDrilldown('VENCIDO')}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition-shadow hover:border-rose-300 hover:shadow-md"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Vencido en periodo</p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-rose-700">
                  {formatCentsDisplay(dashboard.kpis.vencidoPeriodoCents, monedaBase)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Vencido acumulado total: {formatCentsDisplay(dashboard.kpis.vencidoAcumuladoCents, monedaBase)}
                </p>
              </div>
              <span className="mt-4 text-xs font-semibold text-brand-700">Ver desglose →</span>
            </button>

            {/* Incobrable */}
            <button
              type="button"
              onClick={() => openDrilldown('INCOBRABLE')}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition-shadow hover:border-slate-300 hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Incobrable</p>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    No contabilizado como cobro
                  </span>
                </div>
                <p className="mt-2 text-2xl font-bold tabular-nums text-slate-800">
                  {formatCentsDisplay(dashboard.kpis.incobrableCents, monedaBase)}
                </p>
                <p className="mt-1 text-xs text-slate-500">Expedientes incobrables aprobados (RB-22)</p>
              </div>
              <span className="mt-4 text-xs font-semibold text-brand-700">Ver desglose →</span>
            </button>

            {/* MRR Suscripciones Activas */}
            <button
              type="button"
              onClick={() => openDrilldown('MRR_ACTIVO')}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition-shadow hover:border-brand-300 hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">MRR Suscripciones Activas</p>
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
                    {dashboard.kpis.suscripcionesActivasCount} activa{dashboard.kpis.suscripcionesActivasCount === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="mt-2 text-2xl font-bold tabular-nums text-brand-800">
                  {formatCentsDisplay(dashboard.kpis.mrrSuscripcionesActivasCents, monedaBase)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Agregación lineal determinista (A-15)
                  {dashboard.kpis.suscripcionesSinTasaCambioCount > 0 &&
                    ` · ${dashboard.kpis.suscripcionesSinTasaCambioCount} sin tasa de cambio`}
                </p>
              </div>
              <span className="mt-4 text-xs font-semibold text-brand-700">Ver desglose →</span>
            </button>
          </section>

          {/* Gráfico comparativo temporal */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Evolución Facturado neto vs Cobrado</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Consolidado en {monedaBase} para {dashboard.etiquetaPeriodo}.
            </p>
            <div className="mt-4">
              <RevenueComparisonChart series={dashboard.series} currency={monedaBase} />
            </div>
          </section>

          {/* Desgloses por Estado, Categoría y Divisa */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">Por estado de factura</h2>
              {dashboard.desgloseEstados.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">Sin facturas emitidas en este periodo.</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 text-sm">
                  {dashboard.desgloseEstados.map((row) => (
                    <li key={row.estado} className="flex items-center justify-between py-2">
                      <span className="text-slate-700">
                        {row.estado} <span className="text-xs text-slate-400">({row.count})</span>
                      </span>
                      <span className="font-semibold tabular-nums text-slate-900">
                        {formatCentsDisplay(row.importeMonedaBaseCents, monedaBase)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">Por categoría</h2>
              {dashboard.desgloseCategorias.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">Sin facturas emitidas en este periodo.</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 text-sm">
                  {dashboard.desgloseCategorias.map((row) => (
                    <li key={row.categoria} className="flex items-center justify-between py-2">
                      <span className="truncate pr-2 text-slate-700">
                        {row.categoria} <span className="text-xs text-slate-400">({row.count})</span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-900">
                        {formatCentsDisplay(row.importeMonedaBaseCents, monedaBase)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">Por divisa original (FR-30)</h2>
              {dashboard.desgloseDivisas.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">Sin facturas emitidas en este periodo.</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100 text-sm">
                  {dashboard.desgloseDivisas.map((row) => (
                    <li key={row.divisa} className="flex items-center justify-between gap-2 py-2">
                      <div>
                        <p className="font-medium text-slate-800">
                          {row.divisa} <span className="text-xs text-slate-400">({row.count})</span>
                        </p>
                        <p className="text-xs tabular-nums text-slate-500">
                          Original: {formatCentsDisplay(row.importeOriginalCents, row.divisa)}
                        </p>
                      </div>
                      <span className="font-semibold tabular-nums text-slate-900">
                        {formatCentsDisplay(row.importeMonedaBaseCents, monedaBase)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Objetivos Financieros (FR-24, FR-25, NFR-18, A-03) */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Objetivos Financieros</h2>
                <p className="text-xs text-slate-500">
                  Seguimiento informativo sobre moneda base con historial inmutable de cambios (NFR-18, sin impacto en facturación).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={showInactiveObjectives}
                    onChange={(e) => setShowInactiveObjectives(e.target.checked)}
                    className="rounded border-slate-300 text-brand-700 focus:ring-brand-600"
                  />
                  Ver todos (incl. inactivos)
                </label>
                {canManageObjectives && (
                  <Button onClick={openCreateObjective}>Nuevo objetivo</Button>
                )}
              </div>
            </div>

            {displayedObjectives.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="Sin objetivos configurados para este periodo"
                  description={
                    canManageObjectives
                      ? 'Cree un objetivo mensual o anual de facturación o cobro para visualizar su progreso aquí.'
                      : 'No hay objetivos vigentes registrados que solapen con el periodo consultado.'
                  }
                />
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                {displayedObjectives.map((obj) => {
                  const style = ESTADO_PROGRESO_STYLES[obj.estadoProgreso];
                  const barPct = Math.min(100, Math.round(obj.progresoBps / 100));
                  return (
                    <article
                      key={obj.id}
                      className={`rounded-xl border p-4 ${obj.activo ? 'border-slate-200 bg-slate-50/50' : 'border-dashed border-slate-300 bg-slate-50 opacity-80'}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-slate-900">{obj.nombre}</h3>
                            {!obj.activo && (
                              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                Inactivo
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {TIPO_OBJETIVO_LABELS[obj.tipo]} · {obj.periodicidad} ({obj.periodo}) · {obj.fechaInicio} a {obj.fechaFin}
                          </p>
                        </div>
                        <ObjectiveProgressBadge estado={obj.estadoProgreso} />
                      </div>

                      <div className="mt-3">
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="font-semibold tabular-nums text-slate-900">
                            {formatCentsDisplay(obj.importeActualCents, obj.divisaBase)}{' '}
                            <span className="font-normal text-slate-500">
                              de {formatCentsDisplay(obj.importeObjetivoCents, obj.divisaBase)}
                            </span>
                          </span>
                          <span className="font-bold tabular-nums text-slate-800">
                            {formatBpsPercent(obj.progresoBps)}
                          </span>
                        </div>
                        <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full transition-all ${style.barClass}`}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                        <p className="mt-1.5 text-xs text-slate-600">
                          {obj.restanteCents === 0
                            ? 'Objetivo alcanzado en su totalidad.'
                            : `Restante para alcanzar el objetivo: ${formatCentsDisplay(obj.restanteCents, obj.divisaBase)}`}
                        </p>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                        <Button
                          variant="ghost"
                          onClick={() => void openHistoryModal(obj)}
                          className="px-2.5 py-1 text-xs"
                        >
                          Ver historial
                        </Button>
                        {canManageObjectives && (
                          <>
                            <Button
                              variant="secondary"
                              onClick={() => openEditObjective(obj)}
                              className="px-2.5 py-1 text-xs"
                            >
                              Editar
                            </Button>
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setToggleTarget(obj);
                                setToggleMotivo('');
                                setToggleError(null);
                              }}
                              className="px-2.5 py-1 text-xs"
                            >
                              {obj.activo ? 'Desactivar' : 'Reactivar'}
                            </Button>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* Modal de Drill-Down (FR-88) */}
      {drillMetric !== null && (
        <Modal
          title={DRILLDOWN_METRIC_LABELS[drillMetric]}
          description={
            drillData
              ? `Periodo ${drillData.desde} a ${drillData.hasta} · Suma verificada: ${formatCentsDisplay(drillData.totalMonedaBaseCents, drillData.monedaBase)}`
              : 'Cargando registros exactos…'
          }
          onClose={() => setDrillMetric(null)}
          footer={
            <Button variant="secondary" onClick={() => setDrillMetric(null)}>
              Cerrar
            </Button>
          }
        >
          {drillError !== null && <Alert tone="error">{drillError}</Alert>}
          {drillLoading && <TableSkeleton rows={4} />}
          {!drillLoading && drillData !== null && drillData.items.length === 0 && (
            <EmptyState title="Sin registros para esta métrica" description="El saldo de esta tarjeta es cero en el periodo consultado." />
          )}
          {!drillLoading && drillData !== null && drillData.items.length > 0 && (
            <div className="space-y-4">
              <div className="rounded-lg border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-sm font-semibold text-brand-900">
                Total verificado ({drillData.totalItems} registro{drillData.totalItems === 1 ? '' : 's'}):{' '}
                <span className="tabular-nums">{formatCentsDisplay(drillData.totalMonedaBaseCents, drillData.monedaBase)}</span>
              </div>
              <ul className="divide-y divide-slate-200">
                {drillData.items.map((item) => (
                  <li key={`${item.entidadTipo}-${item.id}`} className="py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link
                          to={item.route}
                          onClick={() => setDrillMetric(null)}
                          className="text-sm font-semibold text-brand-700 hover:underline"
                        >
                          {item.referencia}
                        </Link>
                        <p className="truncate text-xs text-slate-700">
                          {item.clienteNombre} · {item.fecha} · {item.estado}
                        </p>
                        {item.detalle !== null && <p className="text-xs text-slate-500">{item.detalle}</p>}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold tabular-nums text-slate-900">
                          {formatCentsDisplay(item.importeMonedaBaseCents, drillData.monedaBase)}
                        </p>
                        {item.divisaOriginal !== drillData.monedaBase && (
                          <p className="text-xs tabular-nums text-slate-500">
                            {formatCentsDisplay(item.importeOriginalCents, item.divisaOriginal)}
                          </p>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              {drillData.totalItems > 20 && (
                <Pagination
                  page={drillPage}
                  pageSize={20}
                  totalItems={drillData.totalItems}
                  totalPages={Math.ceil(drillData.totalItems / 20)}
                  onPageChange={setDrillPage}
                />
              )}
            </div>
          )}
        </Modal>
      )}

      {/* Modal de Historial Inmutable de Objetivo (NFR-18) */}
      {historyModalObj !== null && (
        <Modal
          title={`Historial inmutable — ${historyModalObj.nombre}`}
          description="Registro cronológico de creación y modificaciones (NFR-18)."
          onClose={() => setHistoryModalObj(null)}
          footer={
            <Button variant="secondary" onClick={() => setHistoryModalObj(null)}>
              Cerrar
            </Button>
          }
        >
          {historyError !== null && <Alert tone="error">{historyError}</Alert>}
          {historyLoading && <TableSkeleton rows={3} />}
          {!historyLoading && historyData !== null && (
            <ol className="space-y-3">
              {historyData.items.map((entry) => {
                const when = formatUtcInstant(entry.fechaCambio);
                return (
                  <li key={entry.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {TIPO_CAMBIO_OBJETIVO_LABELS[entry.tipoCambio]}
                      </span>
                      <span className="text-slate-500" title={when.local}>
                        {when.utc}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-700">
                      Importe:{' '}
                      {entry.importeAnteriorCents !== null && (
                        <span className="line-through text-slate-500">
                          {formatCentsDisplay(entry.importeAnteriorCents, historyData.divisaBase)}
                        </span>
                      )}{' '}
                      →{' '}
                      <span className="font-semibold text-slate-900">
                        {formatCentsDisplay(entry.importeNuevoCents, historyData.divisaBase)}
                      </span>
                    </p>
                    <p className="mt-1 text-slate-700">
                      <span className="font-medium">Motivo:</span> {entry.motivo}
                    </p>
                    <p className="mt-0.5 text-slate-500">
                      Autor: {entry.cambiadoPor.nombre} ({entry.cambiadoPor.email})
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </Modal>
      )}

      {/* Modal Crear / Editar Objetivo (solo Administrador+) */}
      {objectiveFormMode !== null && (
        <Modal
          title={objectiveFormMode === 'create' ? 'Nuevo objetivo financiero' : 'Editar objetivo financiero'}
          description="Toda creación o modificación queda registrada en el historial inmutable (NFR-18)."
          onClose={() => setObjectiveFormMode(null)}
          closeDisabled={objBusy}
          footer={
            <>
              <Button variant="secondary" onClick={() => setObjectiveFormMode(null)} disabled={objBusy}>
                Cancelar
              </Button>
              <Button type="submit" form="objective-form" busy={objBusy} busyLabel="Guardando…">
                {objectiveFormMode === 'create' ? 'Crear objetivo' : 'Guardar cambios'}
              </Button>
            </>
          }
        >
          <form id="objective-form" onSubmit={(e) => void handleSubmitObjective(e)} className="space-y-4">
            {objError !== null && (
              <Alert tone="error" requestId={objError.requestId}>
                {objError.message}
              </Alert>
            )}

            <Field label="Nombre del objetivo" error={objFieldErrors['nombre']}>
              {(props) => (
                <input
                  {...props}
                  type="text"
                  required
                  value={objNombre}
                  onChange={(e) => setObjNombre(e.target.value)}
                  placeholder="Ej.: Objetivo Facturación Enero 2027"
                  className={INPUT_CLASS}
                />
              )}
            </Field>

            {objectiveFormMode === 'create' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Tipo" error={objFieldErrors['tipo']}>
                  {(props) => (
                    <select
                      {...props}
                      value={objTipo}
                      onChange={(e) => setObjTipo(e.target.value as TipoObjetivo)}
                      className={INPUT_CLASS}
                    >
                      <option value="FACTURACION">Facturación</option>
                      <option value="COBRO">Cobro</option>
                    </select>
                  )}
                </Field>
                <Field label="Periodicidad" error={objFieldErrors['periodicidad']}>
                  {(props) => (
                    <select
                      {...props}
                      value={objPeriodicidad}
                      onChange={(e) => {
                        const next = e.target.value as PeriodicidadObjetivo;
                        setObjPeriodicidad(next);
                        setObjPeriodo(next === 'MENSUAL' ? fechaReferencia.slice(0, 7) : fechaReferencia.slice(0, 4));
                      }}
                      className={INPUT_CLASS}
                    >
                      <option value="MENSUAL">Mensual</option>
                      <option value="ANUAL">Anual</option>
                    </select>
                  )}
                </Field>
                <Field
                  label="Periodo"
                  error={objFieldErrors['periodo']}
                  hint={objPeriodicidad === 'MENSUAL' ? 'Formato YYYY-MM' : 'Formato YYYY'}
                >
                  {(props) => (
                    <input
                      {...props}
                      type="text"
                      required
                      value={objPeriodo}
                      onChange={(e) => setObjPeriodo(e.target.value)}
                      placeholder={objPeriodicidad === 'MENSUAL' ? '2026-12' : '2026'}
                      className={INPUT_CLASS}
                    />
                  )}
                </Field>
              </div>
            )}

            <Field
              label={`Importe objetivo (${monedaBase})`}
              error={objFieldErrors['importeObjetivoCents']}
              hint="Use punto o coma decimal (máximo 2 decimales)."
            >
              {(props) => (
                <input
                  {...props}
                  type="text"
                  inputMode="decimal"
                  required
                  value={objImporteDecimal}
                  onChange={(e) => setObjImporteDecimal(e.target.value)}
                  className={INPUT_CLASS}
                />
              )}
            </Field>

            <Field label="Motivo del cambio (auditoría NFR-18)" error={objFieldErrors['motivo']}>
              {(props) => (
                <input
                  {...props}
                  type="text"
                  required
                  value={objMotivo}
                  onChange={(e) => setObjMotivo(e.target.value)}
                  placeholder="Explique la razón de la creación o ajuste"
                  className={INPUT_CLASS}
                />
              )}
            </Field>

            <Field label="Notas (opcional)" error={objFieldErrors['notas']}>
              {(props) => (
                <textarea
                  {...props}
                  rows={2}
                  value={objNotas}
                  onChange={(e) => setObjNotas(e.target.value)}
                  className={INPUT_CLASS}
                />
              )}
            </Field>
          </form>
        </Modal>
      )}

      {/* Modal Desactivar / Reactivar Objetivo */}
      {toggleTarget !== null && (
        <Modal
          title={toggleTarget.activo ? 'Desactivar objetivo financiero' : 'Reactivar objetivo financiero'}
          description={`Objetivo: ${toggleTarget.nombre} (${toggleTarget.periodo})`}
          onClose={() => setToggleTarget(null)}
          closeDisabled={toggleBusy}
          footer={
            <>
              <Button variant="secondary" onClick={() => setToggleTarget(null)} disabled={toggleBusy}>
                Cancelar
              </Button>
              <Button
                type="submit"
                form="toggle-objective-form"
                variant={toggleTarget.activo ? 'danger' : 'primary'}
                busy={toggleBusy}
                busyLabel="Aplicando…"
              >
                {toggleTarget.activo ? 'Confirmar desactivación' : 'Confirmar reactivación'}
              </Button>
            </>
          }
        >
          <form id="toggle-objective-form" onSubmit={(e) => void handleConfirmToggleObjective(e)} className="space-y-4">
            {toggleError !== null && <Alert tone="error">{toggleError}</Alert>}
            <Field label="Motivo obligatorio (NFR-18)">
              {(props) => (
                <input
                  {...props}
                  type="text"
                  required
                  minLength={3}
                  value={toggleMotivo}
                  onChange={(e) => setToggleMotivo(e.target.value)}
                  placeholder="Motivo de la desactivación o reactivación"
                  className={INPUT_CLASS}
                />
              )}
            </Field>
          </form>
        </Modal>
      )}
    </div>
  );
}
