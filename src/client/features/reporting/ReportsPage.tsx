import { useCallback, useEffect, useState } from 'react';
import {
  DASHBOARD_GRANULARITY_VALUES,
  FORMATO_INFORME_VALUES,
  TIPO_INFORME_VALUES,
  type DashboardGranularity,
  type FormatoInforme,
  type TipoInforme,
} from '../../../shared/reporting';
import type {
  ReportFilters,
  SavedReportViewDto,
  TempReportDto,
  TempReportsListResponse,
} from '../../../shared/schemas/reporting';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import {
  cleanupTempReports,
  createSavedReportView,
  deleteSavedReportView,
  downloadTempReportFile,
  exportReport,
  fetchSavedReportViews,
  fetchTempReports,
  updateSavedReportView,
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
import { formatBytes, GRANULARITY_LABELS, TIPO_INFORME_LABELS } from './reportingUi';

const PAGE_SIZE = 10;

/**
 * Centro de Informes filtrables, `VistaGuardadaInforme`, exportación CSV/PDF segura y limpieza temporal
 * (`FR-68`, `FR-69`, `FR-77`, `NFR-14`, `NFR-15`, `NFR-25`, `NFR-26`, `NFR-42`).
 */
export default function ReportsPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canExport = hasPermission('reports.export');
  const canManageViews = hasPermission('reports.views.manage');
  const canCleanup = hasPermission('reports.cleanup');
  const canReadAll = hasPermission('reports.read_all');

  // Estado del constructor de informes
  const [tipoInforme, setTipoInforme] = useState<TipoInforme>('FACTURAS');
  const [formato, setFormato] = useState<FormatoInforme>('CSV');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [estado, setEstado] = useState('');
  const [divisa, setDivisa] = useState('');
  const [sector, setSector] = useState('');
  const [granularity, setGranularity] = useState<DashboardGranularity>('MES');
  const [fechaReferencia, setFechaReferencia] = useState(new Date().toISOString().slice(0, 10));
  const [retencionHoras, setRetencionHoras] = useState(24);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<ApiClientError | null>(null);

  // Vistas guardadas
  const [views, setViews] = useState<SavedReportViewDto[]>([]);
  const [viewsLoading, setViewsLoading] = useState(true);
  const [viewsError, setViewsError] = useState<string | null>(null);

  // Modal guardar / editar vista
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [editingView, setEditingView] = useState<SavedReportViewDto | null>(null);
  const [viewNombre, setViewNombre] = useState('');
  const [viewDescripcion, setViewDescripcion] = useState('');
  const [viewBusy, setViewBusy] = useState(false);
  const [viewFormError, setViewFormError] = useState<ApiClientError | null>(null);
  const [viewFieldErrors, setViewFieldErrors] = useState<Record<string, string>>({});

  // Confirmación eliminar vista
  const [deletingView, setDeletingView] = useState<SavedReportViewDto | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Historial de exportaciones temporales
  const [exportsPage, setExportsPage] = useState(1);
  const [exportsData, setExportsData] = useState<TempReportsListResponse | null>(null);
  const [exportsLoading, setExportsLoading] = useState(true);
  const [exportsError, setExportsError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [cleanupBusy, setCleanupBusy] = useState(false);

  const buildCurrentFilters = (): ReportFilters => {
    const filtros: ReportFilters = {};
    if (desde.trim()) filtros.desde = desde.trim();
    if (hasta.trim()) filtros.hasta = hasta.trim();
    if (estado.trim()) filtros.estado = estado.trim();
    if (divisa.trim()) filtros.divisa = divisa.trim();
    if (tipoInforme === 'CLIENTES' && sector.trim()) filtros.sector = sector.trim();
    if (tipoInforme === 'RESUMEN_FINANCIERO') {
      filtros.granularity = granularity;
      if (fechaReferencia.trim()) filtros.fechaReferencia = fechaReferencia.trim();
    }
    if (tipoInforme === 'SUSCRIPCIONES' && fechaReferencia.trim()) {
      filtros.fechaReferencia = fechaReferencia.trim();
    }
    return filtros;
  };

  const applyViewToBuilder = (view: SavedReportViewDto) => {
    setTipoInforme(view.tipoInforme);
    setFormato(view.formatoExportacion);
    setDesde(view.filtros.desde ?? '');
    setHasta(view.filtros.hasta ?? '');
    setEstado(view.filtros.estado ?? view.filtros.estados?.[0] ?? '');
    setDivisa(view.filtros.divisa ?? '');
    setSector(view.filtros.sector ?? '');
    if (view.filtros.granularity) setGranularity(view.filtros.granularity);
    if (view.filtros.fechaReferencia) setFechaReferencia(view.filtros.fechaReferencia);
    toast.show(`Filtros de «${view.nombre}» aplicados.`, { tone: 'info' });
  };

  const loadViews = useCallback(async () => {
    setViewsLoading(true);
    setViewsError(null);
    try {
      const res = await fetchSavedReportViews();
      setViews(res.items);
    } catch (err: unknown) {
      setViewsError(toClientError(err).message);
    } finally {
      setViewsLoading(false);
    }
  }, []);

  const loadExports = useCallback(async () => {
    setExportsLoading(true);
    setExportsError(null);
    try {
      const res = await fetchTempReports({
        limit: PAGE_SIZE,
        offset: (exportsPage - 1) * PAGE_SIZE,
      });
      setExportsData(res);
    } catch (err: unknown) {
      setExportsError(toClientError(err).message);
    } finally {
      setExportsLoading(false);
    }
  }, [exportsPage]);

  useEffect(() => {
    void loadViews();
  }, [loadViews]);

  useEffect(() => {
    void loadExports();
  }, [loadExports]);

  const executeExport = async (
    params: {
      tipo: TipoInforme;
      fmt: FormatoInforme;
      filtros: ReportFilters;
      vistaGuardadaId?: string;
    },
  ) => {
    setExportBusy(true);
    setExportError(null);
    try {
      const idempotencyKey = `report-${params.tipo}-${params.fmt}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const report = await exportReport(
        {
          tipoInforme: params.tipo,
          formato: params.fmt,
          filtros: params.filtros,
          ...(params.vistaGuardadaId ? { vistaGuardadaId: params.vistaGuardadaId } : {}),
          retencionHoras,
        },
        idempotencyKey,
      );
      await downloadTempReportFile(report.id, report.nombreArchivo);
      toast.show(`Informe ${params.fmt} generado (${report.numRegistros} registros).`, { tone: 'success' });
      setExportsPage(1);
      await loadExports();
    } catch (err: unknown) {
      setExportError(toClientError(err));
    } finally {
      setExportBusy(false);
    }
  };

  const handleGenerateClick = async (event: React.FormEvent) => {
    event.preventDefault();
    await executeExport({
      tipo: tipoInforme,
      fmt: formato,
      filtros: buildCurrentFilters(),
    });
  };

  const openSaveViewModal = (viewToEdit: SavedReportViewDto | null = null) => {
    if (viewToEdit !== null) {
      applyViewToBuilder(viewToEdit);
      setEditingView(viewToEdit);
      setViewNombre(viewToEdit.nombre);
      setViewDescripcion(viewToEdit.descripcion ?? '');
    } else {
      setEditingView(null);
      setViewNombre('');
      setViewDescripcion('');
    }
    setViewFormError(null);
    setViewFieldErrors({});
    setViewModalOpen(true);
  };

  const handleSaveViewSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setViewBusy(true);
    setViewFormError(null);
    setViewFieldErrors({});
    try {
      const filtros = buildCurrentFilters();
      if (editingView === null) {
        await createSavedReportView({
          nombre: viewNombre.trim(),
          descripcion: viewDescripcion.trim() || null,
          tipoInforme,
          filtros,
          formatoExportacion: formato,
        });
        toast.show('Vista guardada creada correctamente.', { tone: 'success' });
      } else {
        await updateSavedReportView(editingView.id, {
          nombre: viewNombre.trim(),
          descripcion: viewDescripcion.trim() || null,
          tipoInforme,
          filtros,
          formatoExportacion: formato,
          version: editingView.version,
        });
        toast.show('Vista guardada actualizada.', { tone: 'success' });
      }
      setViewModalOpen(false);
      await loadViews();
    } catch (err: unknown) {
      const clientErr = toClientError(err);
      setViewFormError(clientErr);
      setViewFieldErrors(fieldErrorsFrom(clientErr));
    } finally {
      setViewBusy(false);
    }
  };

  const handleConfirmDeleteView = async () => {
    if (deletingView === null) return;
    setDeleteBusy(true);
    try {
      await deleteSavedReportView(deletingView.id);
      toast.show(`Vista «${deletingView.nombre}» eliminada.`, { tone: 'success' });
      setDeletingView(null);
      await loadViews();
    } catch (err: unknown) {
      toast.show(toClientError(err).message, { tone: 'error' });
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleDownloadTemp = async (report: TempReportDto) => {
    setDownloadingId(report.id);
    try {
      await downloadTempReportFile(report.id, report.nombreArchivo);
    } catch (err: unknown) {
      toast.show(toClientError(err).message, { tone: 'error' });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleManualCleanup = async () => {
    setCleanupBusy(true);
    try {
      const res = await cleanupTempReports({});
      toast.show(`Limpieza completada: ${res.eliminados} archivo(s) expirado(s) eliminado(s) de tmp/reports/.`, { tone: 'success' });
      await loadExports();
    } catch (err: unknown) {
      toast.show(toClientError(err).message, { tone: 'error' });
    } finally {
      setCleanupBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Informes y Exportaciones</h1>
          <p className="mt-1 text-sm text-slate-600">
            Genere exportaciones filtrables en CSV (UTF-8) o PDF bajo su alcance RBAC, guarde vistas frecuentes y descargue archivos privados con caducidad controlada.
          </p>
        </div>
        <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
          {canReadAll ? 'Alcance: Global TurbineH' : 'Alcance: Mi cartera y delegaciones (NFR-42)'}
        </span>
      </header>

      {/* Constructor de informes */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Generador de informes</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Cada exportación se registra en auditoría (NFR-25) y se almacena temporalmente en R2 privado (`tmp/reports/`).
        </p>

        <form onSubmit={(e) => void handleGenerateClick(e)} className="mt-4 space-y-4">
          {exportError !== null && (
            <Alert tone="error" title="No se pudo generar el informe" requestId={exportError.requestId}>
              {exportError.message}
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Tipo de informe">
              {(props) => (
                <select
                  {...props}
                  value={tipoInforme}
                  onChange={(e) => {
                    setTipoInforme(e.target.value as TipoInforme);
                    setEstado('');
                  }}
                  className={INPUT_CLASS}
                >
                  {TIPO_INFORME_VALUES.map((t) => (
                    <option key={t} value={t}>
                      {TIPO_INFORME_LABELS[t]}
                    </option>
                  ))}
                </select>
              )}
            </Field>

            <Field label="Formato de salida">
              {(props) => (
                <select
                  {...props}
                  value={formato}
                  onChange={(e) => setFormato(e.target.value as FormatoInforme)}
                  className={INPUT_CLASS}
                >
                  {FORMATO_INFORME_VALUES.map((f) => (
                    <option key={f} value={f}>
                      {f === 'CSV' ? 'CSV (UTF-8 con BOM)' : 'PDF estándar (pdf-lib)'}
                    </option>
                  ))}
                </select>
              )}
            </Field>

            <Field label="Divisa original (opcional)">
              {(props) => (
                <select
                  {...props}
                  value={divisa}
                  onChange={(e) => setDivisa(e.target.value)}
                  className={INPUT_CLASS}
                >
                  <option value="">Todas</option>
                  <option value="EUR">EUR</option>
                  <option value="CHF">CHF</option>
                  <option value="GBP">GBP</option>
                  <option value="USD">USD</option>
                </select>
              )}
            </Field>

            <Field label="Retención temporal (horas)" hint="Entre 1 y 168 h (defecto 24 h)">
              {(props) => (
                <input
                  {...props}
                  type="number"
                  min={1}
                  max={168}
                  value={retencionHoras}
                  onChange={(e) => setRetencionHoras(Math.max(1, Math.min(168, Number(e.target.value) || 24)))}
                  className={INPUT_CLASS}
                />
              )}
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Fecha desde (opcional)">
              {(props) => (
                <input {...props} type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className={INPUT_CLASS} />
              )}
            </Field>
            <Field label="Fecha hasta (opcional)">
              {(props) => (
                <input {...props} type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className={INPUT_CLASS} />
              )}
            </Field>

            {tipoInforme !== 'RESUMEN_FINANCIERO' && (
              <Field label="Estado (opcional)">
                {(props) => (
                  <input
                    {...props}
                    type="text"
                    value={estado}
                    onChange={(e) => setEstado(e.target.value.toUpperCase())}
                    placeholder={
                      tipoInforme === 'FACTURAS'
                        ? 'EMITIDA, VENCIDA, PAGADA...'
                        : tipoInforme === 'CLIENTES'
                          ? 'ACTIVO, INACTIVO...'
                          : tipoInforme === 'COBROS'
                            ? 'CONCILIADO, CON_DISCREPANCIA...'
                            : 'ACTIVA, SUSPENDIDA...'
                    }
                    className={INPUT_CLASS}
                  />
                )}
              </Field>
            )}

            {tipoInforme === 'CLIENTES' && (
              <Field label="Sector (opcional)">
                {(props) => (
                  <input
                    {...props}
                    type="text"
                    value={sector}
                    onChange={(e) => setSector(e.target.value)}
                    placeholder="Ej.: Energía, Logística..."
                    className={INPUT_CLASS}
                  />
                )}
              </Field>
            )}

            {tipoInforme === 'RESUMEN_FINANCIERO' && (
              <>
                <Field label="Granularidad">
                  {(props) => (
                    <select
                      {...props}
                      value={granularity}
                      onChange={(e) => setGranularity(e.target.value as DashboardGranularity)}
                      className={INPUT_CLASS}
                    >
                      {DASHBOARD_GRANULARITY_VALUES.map((g) => (
                        <option key={g} value={g}>
                          {GRANULARITY_LABELS[g]}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Fecha de referencia">
                  {(props) => (
                    <input
                      {...props}
                      type="date"
                      value={fechaReferencia}
                      onChange={(e) => setFechaReferencia(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  )}
                </Field>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {canExport && (
              <Button type="submit" busy={exportBusy} busyLabel="Procesando…">
                Generar y descargar informe
              </Button>
            )}
            {canManageViews && (
              <Button variant="secondary" onClick={() => openSaveViewModal(null)} disabled={exportBusy}>
                Guardar como vista
              </Button>
            )}
          </div>
        </form>
      </section>

      {/* Vistas Guardadas (FR-69) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Mis vistas guardadas</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Reutilice sus combinaciones de filtros y formatos frecuentes en un clic.
        </p>

        {viewsError !== null && (
          <div className="mt-3">
            <Alert tone="error">{viewsError}</Alert>
          </div>
        )}
        {viewsLoading && (
          <div className="mt-4">
            <TableSkeleton rows={3} />
          </div>
        )}
        {!viewsLoading && views.length === 0 && (
          <div className="mt-4">
            <EmptyState
              title="Aún no tiene vistas guardadas"
              description="Configure sus filtros arriba y pulse «Guardar como vista» para reutilizarlos."
            />
          </div>
        )}
        {!viewsLoading && views.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {views.map((view) => (
              <article key={view.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{view.nombre}</h3>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">
                        {TIPO_INFORME_LABELS[view.tipoInforme]}
                      </span>
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {view.formatoExportacion}
                      </span>
                    </div>
                  </div>
                  {view.descripcion !== null && <p className="mt-1 text-xs text-slate-600">{view.descripcion}</p>}
                  <p className="mt-2 truncate font-mono text-[11px] text-slate-500">
                    Filtros: {JSON.stringify(view.filtros)}
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                  <Button variant="secondary" onClick={() => applyViewToBuilder(view)} className="px-2.5 py-1 text-xs">
                    Aplicar filtros
                  </Button>
                  {canExport && (
                    <Button
                      onClick={() =>
                        void executeExport({
                          tipo: view.tipoInforme,
                          fmt: view.formatoExportacion,
                          filtros: view.filtros,
                          vistaGuardadaId: view.id,
                        })
                      }
                      busy={exportBusy}
                      className="px-2.5 py-1 text-xs"
                    >
                      Exportar ahora
                    </Button>
                  )}
                  {canManageViews && (
                    <>
                      <Button variant="ghost" onClick={() => openSaveViewModal(view)} className="px-2.5 py-1 text-xs">
                        Editar
                      </Button>
                      <Button variant="ghost" onClick={() => setDeletingView(view)} className="px-2.5 py-1 text-xs text-red-600 hover:bg-red-50">
                        Eliminar
                      </Button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Historial de Exportaciones Temporales */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Exportaciones temporales</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Descarga privada autenticada sin URLs públicas (FR-77). Los archivos expirados se eliminan de `tmp/reports/` sin afectar documentos legales (NFR-26).
            </p>
          </div>
          {canCleanup && (
            <Button
              variant="secondary"
              busy={cleanupBusy}
              busyLabel="Limpiando…"
              onClick={() => void handleManualCleanup()}
            >
              Limpiar temporales expirados
            </Button>
          )}
        </div>

        {exportsError !== null && (
          <div className="mt-3">
            <Alert tone="error">{exportsError}</Alert>
          </div>
        )}
        {exportsLoading && (
          <div className="mt-4">
            <TableSkeleton rows={4} />
          </div>
        )}
        {!exportsLoading && exportsData !== null && exportsData.items.length === 0 && (
          <div className="mt-4">
            <EmptyState
              title="Sin exportaciones registradas"
              description="Los archivos CSV y PDF que genere aparecerán aquí para descarga privada durante su periodo de retención."
            />
          </div>
        )}

        {!exportsLoading && exportsData !== null && exportsData.items.length > 0 && (
          <div className="mt-4 space-y-4">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Archivo</th>
                    <th className="px-3 py-2.5">Tipo / Formato</th>
                    <th className="px-3 py-2.5">Registros</th>
                    <th className="px-3 py-2.5">Tamaño</th>
                    <th className="px-3 py-2.5">Generado / Expira (UTC)</th>
                    <th className="px-3 py-2.5">Estado</th>
                    <th className="px-3 py-2.5 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {exportsData.items.map((item) => {
                    const created = formatUtcInstant(item.createdAt);
                    const expires = formatUtcInstant(item.expiresAt);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-3">
                          <p className="font-medium text-slate-900">{item.nombreArchivo}</p>
                          <p className="text-xs text-slate-500">
                            {item.solicitadoPor.nombre} · {item.alcancePermiso}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-700">
                          {TIPO_INFORME_LABELS[item.tipoInforme]} · <span className="font-semibold">{item.formato}</span>
                        </td>
                        <td className="px-3 py-3 tabular-nums text-slate-700">{item.numRegistros}</td>
                        <td className="px-3 py-3 tabular-nums text-xs text-slate-600">{formatBytes(item.tamanoBytes)}</td>
                        <td className="px-3 py-3 text-xs text-slate-600">
                          <p>{created.utc}</p>
                          <p className="text-slate-400">Expira: {expires.utc}</p>
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={[
                              'inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1',
                              item.estado === 'DISPONIBLE'
                                ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                                : 'bg-slate-100 text-slate-600 ring-slate-200',
                            ].join(' ')}
                          >
                            {item.estado === 'DISPONIBLE' ? 'Disponible' : 'Eliminado'}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right">
                          {item.estado === 'DISPONIBLE' ? (
                            <Button
                              variant="secondary"
                              busy={downloadingId === item.id}
                              busyLabel="Descargando…"
                              onClick={() => void handleDownloadTemp(item)}
                              className="px-3 py-1 text-xs"
                            >
                              Descargar
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">Expirado</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {exportsData.totalItems > PAGE_SIZE && (
              <Pagination
                page={exportsPage}
                pageSize={PAGE_SIZE}
                totalItems={exportsData.totalItems}
                totalPages={Math.ceil(exportsData.totalItems / PAGE_SIZE)}
                onPageChange={setExportsPage}
              />
            )}
          </div>
        )}
      </section>

      {/* Modal Crear / Editar Vista Guardada */}
      {viewModalOpen && (
        <Modal
          title={editingView === null ? 'Guardar vista de informe' : 'Editar vista guardada'}
          description={`Tipo: ${TIPO_INFORME_LABELS[tipoInforme]} · Formato: ${formato}`}
          onClose={() => setViewModalOpen(false)}
          closeDisabled={viewBusy}
          footer={
            <>
              <Button variant="secondary" onClick={() => setViewModalOpen(false)} disabled={viewBusy}>
                Cancelar
              </Button>
              <Button type="submit" form="saved-view-form" busy={viewBusy} busyLabel="Guardando…">
                {editingView === null ? 'Guardar vista' : 'Actualizar vista'}
              </Button>
            </>
          }
        >
          <form id="saved-view-form" onSubmit={(e) => void handleSaveViewSubmit(e)} className="space-y-4">
            {viewFormError !== null && (
              <Alert tone="error" requestId={viewFormError.requestId}>
                {viewFormError.message}
              </Alert>
            )}
            <Field label="Nombre de la vista" error={viewFieldErrors['nombre']}>
              {(props) => (
                <input
                  {...props}
                  type="text"
                  required
                  value={viewNombre}
                  onChange={(e) => setViewNombre(e.target.value)}
                  placeholder="Ej.: Facturas vencidas EUR"
                  className={INPUT_CLASS}
                />
              )}
            </Field>
            <Field label="Descripción (opcional)" error={viewFieldErrors['descripcion']}>
              {(props) => (
                <textarea
                  {...props}
                  rows={2}
                  value={viewDescripcion}
                  onChange={(e) => setViewDescripcion(e.target.value)}
                  className={INPUT_CLASS}
                />
              )}
            </Field>
          </form>
        </Modal>
      )}

      {/* Modal Confirmar Eliminación de Vista */}
      {deletingView !== null && (
        <Modal
          title="Eliminar vista guardada"
          description={`¿Desea eliminar la vista «${deletingView.nombre}»? Esta acción no afecta a informes ya generados.`}
          onClose={() => setDeletingView(null)}
          closeDisabled={deleteBusy}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDeletingView(null)} disabled={deleteBusy}>
                Cancelar
              </Button>
              <Button variant="danger" onClick={() => void handleConfirmDeleteView()} busy={deleteBusy} busyLabel="Eliminando…">
                Eliminar vista
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">
            La configuración de filtros de esta vista se eliminará permanentemente de su perfil.
          </p>
        </Modal>
      )}
    </div>
  );
}
