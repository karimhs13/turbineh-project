import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { EstadoTareaBatch, OrigenTareaBatch, TipoProcesoBatch } from '../../../shared/batch';
import type {
  BatchPreviewResponse,
  BatchRunResponse,
  BatchTasksListResponse,
  BatchTaskSummary,
} from '../../../shared/schemas/batch';
import { listBatchTasks, previewBatchTask, resumeBatchTask, runBatchTask } from '../../api/batch';
import { toClientError, type ApiClientError } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import {
  Alert,
  Button,
  EmptyState,
  Field,
  INPUT_CLASS,
  Modal,
  Pagination,
  TableSkeleton,
} from '../../components/ui';
import {
  BatchTaskStatusBadge,
  firstDayOfCurrentMonth,
  firstDayOfNextMonth,
  formatDurationMs,
  isResumableTask,
  ORIGIN_LABELS,
  PreviewActionBadge,
  PROCESS_LABELS,
  PROCESS_SHORT_LABELS,
  todayIsoDate,
} from './automationUi';

const PAGE_SIZE = 20;

export default function AutomationPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canExecute = hasPermission('batch.execute');

  // --- Panel Modo Demo Universitaria ---
  const [tipoProceso, setTipoProceso] = useState<TipoProcesoBatch>('RECURRING_BILLING');
  const [fechaNegocio, setFechaNegocio] = useState<string>('2027-01-01');
  const [enviarFacturas, setEnviarFacturas] = useState<boolean>(true);
  const [showDemoCrashSection, setShowDemoCrashSection] = useState<boolean>(false);
  const [falloForzadoInput, setFalloForzadoInput] = useState<string>('');

  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<ApiClientError | null>(null);
  const [previewData, setPreviewData] = useState<BatchPreviewResponse | null>(null);

  const [runBusy, setRunBusy] = useState(false);
  const [runError, setRunError] = useState<ApiClientError | null>(null);
  const [lastRunResult, setLastRunResult] = useState<BatchRunResponse | null>(null);

  // --- Modal de reanudación desde la tabla o el banner ---
  const [resumeTarget, setResumeTarget] = useState<BatchTaskSummary | null>(null);
  const [resumeBusy, setResumeBusy] = useState(false);
  const [resumeError, setResumeError] = useState<ApiClientError | null>(null);

  // --- Registro diario de tareas (FR-78) ---
  const [filterProcess, setFilterProcess] = useState<TipoProcesoBatch | ''>('');
  const [filterState, setFilterState] = useState<EstadoTareaBatch | ''>('');
  const [filterOrigin, setFilterOrigin] = useState<OrigenTareaBatch | ''>('');
  const [filterFrom, setFilterFrom] = useState<string>('');
  const [filterTo, setFilterTo] = useState<string>('');
  const [page, setPage] = useState<number>(1);

  const [listState, setListState] = useState<
    | { kind: 'loading' }
    | { kind: 'loaded'; data: BatchTasksListResponse }
    | { kind: 'error'; error: ApiClientError }
  >({ kind: 'loading' });
  const [listRefreshing, setListRefreshing] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadTasks = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setListRefreshing(true);
    try {
      const res = await listBatchTasks(
        {
          tipoProceso: filterProcess,
          estado: filterState,
          origen: filterOrigin,
          fechaDesde: filterFrom,
          fechaHasta: filterTo,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setListState({ kind: 'loaded', data: res.data });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setListState({ kind: 'error', error: toClientError(error, 'No se pudo cargar el registro de tareas batch.') });
    } finally {
      if (!controller.signal.aborted) setListRefreshing(false);
    }
  }, [filterProcess, filterState, filterOrigin, filterFrom, filterTo, page]);

  useEffect(() => {
    void loadTasks();
    return () => abortRef.current?.abort();
  }, [loadTasks]);

  const parseForcedFailIndex = (): number | undefined | 'INVALID' => {
    const trimmed = falloForzadoInput.trim();
    if (trimmed === '') return undefined;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 0 || n > 500) return 'INVALID';
    return n;
  };

  const handlePreview = async () => {
    setPreviewError(null);
    setRunError(null);
    const forced = parseForcedFailIndex();
    if (forced === 'INVALID') {
      setPreviewError(
        toClientError(
          null,
          'El índice de interrupción simulada debe ser un número entero entre 0 y 500 (o dejarse vacío).',
        ),
      );
      return;
    }

    setPreviewBusy(true);
    try {
      const res = await previewBatchTask({
        tipoProceso,
        fechaNegocio,
        enviarFacturas,
      });
      setPreviewData(res.data);
    } catch (error) {
      setPreviewError(toClientError(error, 'No se pudo previsualizar el alcance del proceso batch.'));
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleConfirmRun = async () => {
    if (previewData === null || runBusy) return;
    setRunError(null);
    const forced = parseForcedFailIndex();
    if (forced === 'INVALID') {
      setRunError(toClientError(null, 'El índice de interrupción simulada debe ser un entero entre 0 y 500.'));
      return;
    }

    setRunBusy(true);
    try {
      const idempotencyKey = `demo-${crypto.randomUUID()}`;
      let body: BatchRunResponse;

      if (previewData.requiereReanudacion && previewData.tareaExistente !== null) {
        const res = await resumeBatchTask(
          previewData.tareaExistente.id,
          {
            confirmado: true,
            enviarFacturas,
            ...(forced === undefined ? {} : { falloForzadoEnIndice: forced }),
          },
          idempotencyKey,
        );
        body = res.data;
      } else {
        const res = await runBatchTask(
          {
            tipoProceso: previewData.tipoProceso,
            fechaNegocio: previewData.fechaNegocio,
            confirmado: true,
            enviarFacturas,
            ...(forced === undefined ? {} : { falloForzadoEnIndice: forced }),
          },
          idempotencyKey,
        );
        body = res.data;
      }

      setLastRunResult(body);
      setPreviewData(null);
      if (body.alreadyCompleted) {
        toast.show('La tarea ya estaba completada: 0 duplicados generados (idempotencia NFR-05).', { tone: 'info' });
      } else if (body.tarea.estado === 'COMPLETADA') {
        toast.show(`Tarea completada: ${body.tarea.elementosExitosos} exitosos, ${body.tarea.elementosOmitidos} omitidos.`);
      } else if (body.tarea.estado === 'COMPLETADA_CON_ERRORES') {
        toast.show(
          `Tarea completada con errores aislados (${body.tarea.elementosFallidos} fallidos, ${body.tarea.elementosExitosos} exitosos).`,
          { tone: 'info' },
        );
      } else {
        toast.show('La tarea finalizó en estado FALLIDA. Puede reanudarla sin duplicar elementos.', { tone: 'error' });
      }
      await loadTasks();
    } catch (error) {
      setRunError(toClientError(error, 'Error al ejecutar la tarea batch.'));
    } finally {
      setRunBusy(false);
    }
  };

  const handleConfirmResume = async () => {
    if (resumeTarget === null || resumeBusy) return;
    setResumeError(null);
    setResumeBusy(true);
    try {
      const res = await resumeBatchTask(
        resumeTarget.id,
        { confirmado: true },
        `resume-${crypto.randomUUID()}`,
      );
      setLastRunResult(res.data);
      setResumeTarget(null);
      toast.show(
        `Tarea reanudada (${res.data.tarea.estado}): ${res.data.tarea.elementosExitosos} exitosos, ${res.data.tarea.elementosFallidos} fallidos.`,
      );
      await loadTasks();
    } catch (error) {
      setResumeError(toClientError(error, 'No se pudo reanudar la tarea batch.'));
    } finally {
      setResumeBusy(false);
    }
  };

  const resetFilters = () => {
    setFilterProcess('');
    setFilterState('');
    setFilterOrigin('');
    setFilterFrom('');
    setFilterTo('');
    setPage(1);
  };

  const totalItems = listState.kind === 'loaded' ? listState.data.total : 0;
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Automatización y Tareas Batch</h1>
        <p className="mt-1 text-sm text-slate-600">
          Motor idempotente de facturación mensual recurrente (día 1), recordatorios de pago con calendario laboral y mantenimiento diario.
        </p>
      </div>

      {/* Panel Modo Demo Universitaria (FR-81, NFR-24, Q-05) */}
      {canExecute && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Modo Demo Universitaria — Ejecución controlada</h2>
              <p className="text-xs text-slate-500">
                Ejecuta la misma <code className="font-mono">TareaBatchTemplate</code> que el Cron diario (<code className="font-mono">0 2 * * *</code>) con fecha simulada y confirmación previa (FR-81).
              </p>
            </div>
            <span className="inline-flex w-fit items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              Template Method · Idempotente
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Proceso automático">
              {(props) => (
                <select
                  {...props}
                  value={tipoProceso}
                  onChange={(e) => {
                    setTipoProceso(e.target.value as TipoProcesoBatch);
                    setPreviewError(null);
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="RECURRING_BILLING">{PROCESS_LABELS.RECURRING_BILLING}</option>
                  <option value="PAYMENT_REMINDERS">{PROCESS_LABELS.PAYMENT_REMINDERS}</option>
                  <option value="DAILY_MAINTENANCE">{PROCESS_LABELS.DAILY_MAINTENANCE}</option>
                </select>
              )}
            </Field>

            <Field label="Fecha de negocio simulada (UTC)">
              {(props) => (
                <div className="space-y-2">
                  <input
                    {...props}
                    type="date"
                    value={fechaNegocio}
                    onChange={(e) => {
                      setFechaNegocio(e.target.value);
                      setPreviewError(null);
                    }}
                    className={INPUT_CLASS}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setFechaNegocio(firstDayOfCurrentMonth())}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Día 1 mes actual
                    </button>
                    <button
                      type="button"
                      onClick={() => setFechaNegocio(firstDayOfNextMonth())}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Día 1 mes siguiente
                    </button>
                    <button
                      type="button"
                      onClick={() => setFechaNegocio(todayIsoDate())}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Hoy
                    </button>
                  </div>
                </div>
              )}
            </Field>
          </div>

          {tipoProceso === 'RECURRING_BILLING' && (
            <label className="flex items-center gap-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={enviarFacturas}
                onChange={(e) => setEnviarFacturas(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
              />
              Enviar facturas automáticamente por correo al emitir (FR-09, tolerante a fallos A-17)
            </label>
          )}

          {/* Sección colapsable Q-05 */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <button
              type="button"
              onClick={() => setShowDemoCrashSection((prev) => !prev)}
              aria-expanded={showDemoCrashSection}
              className="flex w-full items-center justify-between text-left text-xs font-semibold text-slate-700 hover:text-slate-900"
            >
              <span>Simulación de recuperación ante caída (Q-05 / NFR-47)</span>
              <span>{showDemoCrashSection ? 'Ocultar' : 'Mostrar'}</span>
            </button>
            {showDemoCrashSection && (
              <div className="mt-3 max-w-md">
                <Field
                  label="Forzar interrupción controlada en el elemento #N"
                  hint="Opcional (0..500). Deja los elementos 0..N-1 persistidos y marca la tarea como FALLIDA para demostrar reanudación sin duplicados."
                >
                  {(props) => (
                    <input
                      {...props}
                      type="number"
                      min={0}
                      max={500}
                      step={1}
                      placeholder="Vacío = ejecución normal"
                      value={falloForzadoInput}
                      onChange={(e) => setFalloForzadoInput(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  )}
                </Field>
              </div>
            )}
          </div>

          {previewError !== null && (
            <Alert tone="error" title="No se pudo previsualizar el alcance" requestId={previewError.requestId}>
              {previewError.message}
            </Alert>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3">
            <Button
              onClick={() => void handlePreview()}
              busy={previewBusy}
              busyLabel="Calculando alcance…"
              disabled={!fechaNegocio}
            >
              Previsualizar alcance
            </Button>
          </div>
        </section>
      )}

      {/* Banner resumen de la última ejecución */}
      {lastRunResult !== null && (
        <Alert
          tone={
            lastRunResult.alreadyCompleted
              ? 'info'
              : lastRunResult.tarea.estado === 'COMPLETADA'
                ? 'success'
                : lastRunResult.tarea.estado === 'COMPLETADA_CON_ERRORES'
                  ? 'warning'
                  : 'error'
          }
          title={
            lastRunResult.alreadyCompleted
              ? `Tarea ya completada anteriormente (${lastRunResult.tarea.claveIdempotencia})`
              : `${lastRunResult.tarea.nombre} — ${lastRunResult.tarea.estado}`
          }
          action={
            <div className="flex flex-wrap items-center gap-2">
              {isResumableTask(lastRunResult.tarea) && canExecute && (
                <Button
                  variant="primary"
                  onClick={() => {
                    setResumeError(null);
                    setResumeTarget(lastRunResult.tarea);
                  }}
                >
                  Reanudar ahora
                </Button>
              )}
              <Link
                to={`/automatizacion/${lastRunResult.tarea.id}`}
                className="inline-flex items-center rounded-lg border border-current/25 bg-white/80 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-white"
              >
                Ver detalle
              </Link>
            </div>
          }
        >
          <p>
            {lastRunResult.alreadyCompleted
              ? 'La idempotencia ha evitado duplicar documentos o envíos (0 nuevos elementos procesados).'
              : `Procesados ${lastRunResult.tarea.elementosProcesados}/${lastRunResult.tarea.totalElementos}: ${lastRunResult.tarea.elementosExitosos} exitosos, ${lastRunResult.tarea.elementosOmitidos} omitidos, ${lastRunResult.tarea.elementosFallidos} fallidos (${formatDurationMs(lastRunResult.tarea.duracionMs)}).`}
          </p>
          {lastRunResult.tarea.motivoFalloGlobal !== null && (
            <p className="mt-1 text-xs font-medium">{lastRunResult.tarea.motivoFalloGlobal}</p>
          )}
        </Alert>
      )}

      {/* Registro diario de tareas automáticas (FR-78, FR-35) */}
      <section className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Registro diario de tareas automáticas</h2>
            <p className="text-xs text-slate-500">
              Historial inmutable (FR-78) de ejecuciones Cron, Modo Demo y reanudaciones.
            </p>
          </div>
          <Button variant="secondary" onClick={() => void loadTasks()} busy={listRefreshing} busyLabel="Actualizando…">
            Actualizar
          </Button>
        </div>

        {/* Filtros */}
        <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
          <select
            aria-label="Filtrar por proceso"
            value={filterProcess}
            onChange={(e) => {
              setFilterProcess(e.target.value as TipoProcesoBatch | '');
              setPage(1);
            }}
            className={INPUT_CLASS}
          >
            <option value="">Todos los procesos</option>
            <option value="RECURRING_BILLING">Facturación mensual</option>
            <option value="PAYMENT_REMINDERS">Recordatorios de pago</option>
            <option value="DAILY_MAINTENANCE">Mantenimiento diario</option>
          </select>

          <select
            aria-label="Filtrar por estado"
            value={filterState}
            onChange={(e) => {
              setFilterState(e.target.value as EstadoTareaBatch | '');
              setPage(1);
            }}
            className={INPUT_CLASS}
          >
            <option value="">Todos los estados</option>
            <option value="PENDIENTE">Pendiente</option>
            <option value="EN_EJECUCION">En ejecución</option>
            <option value="COMPLETADA">Completada</option>
            <option value="COMPLETADA_CON_ERRORES">Completada con errores</option>
            <option value="FALLIDA">Fallida</option>
          </select>

          <select
            aria-label="Filtrar por origen"
            value={filterOrigin}
            onChange={(e) => {
              setFilterOrigin(e.target.value as OrigenTareaBatch | '');
              setPage(1);
            }}
            className={INPUT_CLASS}
          >
            <option value="">Todos los orígenes</option>
            <option value="CRON">Cron automático</option>
            <option value="MANUAL_DEMO">Modo Demo</option>
            <option value="REANUDACION">Reanudación</option>
          </select>

          <input
            type="date"
            aria-label="Fecha desde"
            value={filterFrom}
            onChange={(e) => {
              setFilterFrom(e.target.value);
              setPage(1);
            }}
            className={INPUT_CLASS}
          />

          <input
            type="date"
            aria-label="Fecha hasta"
            value={filterTo}
            onChange={(e) => {
              setFilterTo(e.target.value);
              setPage(1);
            }}
            className={INPUT_CLASS}
          />

          <Button variant="secondary" onClick={resetFilters}>
            Limpiar filtros
          </Button>
        </div>

        {listState.kind === 'loading' && <TableSkeleton rows={6} />}

        {listState.kind === 'error' && (
          <Alert
            tone="error"
            title="Error al consultar el historial de tareas"
            requestId={listState.error.requestId}
            action={
              <Button variant="secondary" onClick={() => void loadTasks()}>
                Reintentar
              </Button>
            }
          >
            {listState.error.message}
          </Alert>
        )}

        {listState.kind === 'loaded' && listState.data.items.length === 0 && (
          <EmptyState
            title="No hay tareas registradas con los filtros actuales"
            description="Ejecute una tarea desde el panel de Modo Demo Universitaria o ajuste los filtros de búsqueda."
          />
        )}

        {listState.kind === 'loaded' && listState.data.items.length > 0 && (
          <>
            {/* Vista escritorio: tabla */}
            <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:block">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Fecha negocio</th>
                      <th className="px-4 py-3">Proceso / Clave</th>
                      <th className="px-4 py-3">Origen</th>
                      <th className="px-4 py-3">Estado</th>
                      <th className="px-4 py-3">Progreso (Ex / Om / Fa)</th>
                      <th className="px-4 py-3">Duración</th>
                      <th className="px-4 py-3">Reint.</th>
                      <th className="px-4 py-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {listState.data.items.map((task) => (
                      <tr key={task.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900 tabular-nums">
                          {task.fechaNegocio}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{PROCESS_SHORT_LABELS[task.tipoProceso]}</div>
                          <code className="text-xs text-slate-500">{task.claveIdempotencia}</code>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">{ORIGIN_LABELS[task.origen]}</td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <BatchTaskStatusBadge estado={task.estado} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-xs">
                          <span className="font-semibold text-emerald-700">{task.elementosExitosos}</span>
                          <span className="mx-1 text-slate-400">/</span>
                          <span className="font-semibold text-slate-600">{task.elementosOmitidos}</span>
                          <span className="mx-1 text-slate-400">/</span>
                          <span className="font-semibold text-red-600">{task.elementosFallidos}</span>
                          <span className="ml-1.5 text-slate-400">({task.totalElementos})</span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600 tabular-nums">
                          {formatDurationMs(task.duracionMs)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600 tabular-nums">
                          {task.numeroReintentos}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <Link
                              to={`/automatizacion/${task.id}`}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Ver detalle
                            </Link>
                            {canExecute && isResumableTask(task) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setResumeError(null);
                                  setResumeTarget(task);
                                }}
                                className="rounded-md bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-800"
                              >
                                Reanudar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Vista móvil: tarjetas (NFR-02, NFR-48) */}
            <div className="space-y-3 md:hidden">
              {listState.data.items.map((task) => (
                <article key={task.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{PROCESS_SHORT_LABELS[task.tipoProceso]}</p>
                      <code className="text-xs text-slate-500">{task.claveIdempotencia}</code>
                    </div>
                    <BatchTaskStatusBadge estado={task.estado} />
                  </div>
                  <dl className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                    <div>
                      <dt className="text-slate-400">Fecha negocio</dt>
                      <dd className="font-medium text-slate-900">{task.fechaNegocio}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Origen</dt>
                      <dd className="font-medium text-slate-900">{ORIGIN_LABELS[task.origen]}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Resultado (Ex/Om/Fa)</dt>
                      <dd className="font-medium text-slate-900 tabular-nums">
                        {task.elementosExitosos} / {task.elementosOmitidos} / {task.elementosFallidos}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Duración · Reintentos</dt>
                      <dd className="font-medium text-slate-900 tabular-nums">
                        {formatDurationMs(task.duracionMs)} · {task.numeroReintentos}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex items-center gap-2 pt-1">
                    <Link
                      to={`/automatizacion/${task.id}`}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-center text-xs font-semibold text-slate-700"
                    >
                      Ver detalle
                    </Link>
                    {canExecute && isResumableTask(task) && (
                      <Button
                        className="flex-1 py-1.5 text-xs"
                        onClick={() => {
                          setResumeError(null);
                          setResumeTarget(task);
                        }}
                      >
                        Reanudar
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>

            <Pagination
              page={page}
              totalPages={totalPages}
              totalItems={totalItems}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              disabled={listRefreshing}
            />
          </>
        )}
      </section>

      {/* Modal de confirmación explícita con vista previa de alcance (FR-42, FR-81, NFR-24) */}
      {previewData !== null && (
        <Modal
          title="Confirmar ejecución de tarea batch"
          description={`${PROCESS_LABELS[previewData.tipoProceso]} · Fecha simulada ${previewData.fechaNegocio}`}
          onClose={() => setPreviewData(null)}
          closeDisabled={runBusy}
          footer={
            <>
              <Button variant="secondary" onClick={() => setPreviewData(null)} disabled={runBusy}>
                Cancelar
              </Button>
              <Button
                onClick={() => void handleConfirmRun()}
                busy={runBusy}
                busyLabel="Procesando…"
                disabled={previewData.tareaExistente?.estado === 'EN_EJECUCION'}
              >
                {previewData.requiereReanudacion
                  ? 'Confirmar y reanudar'
                  : previewData.yaCompletada
                    ? 'Confirmar comprobación idempotente'
                    : 'Confirmar y ejecutar'}
              </Button>
            </>
          }
        >
          <div className="space-y-4 text-sm">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">Clave de idempotencia determinista</p>
              <code className="text-sm font-semibold text-slate-900">{previewData.claveIdempotencia}</code>
            </div>

            {previewData.yaCompletada && (
              <Alert tone="info" title="Tarea ya completada">
                Esta tarea ya se ejecutó completamente. Confirmar devolverá el resultado existente con 0 duplicados.
              </Alert>
            )}

            {previewData.requiereReanudacion && previewData.tareaExistente !== null && (
              <Alert tone="warning" title={`Tarea incompleta (${previewData.tareaExistente.estado})`}>
                Al confirmar se reanudará la tarea existente omitiendo automáticamente los elementos ya confirmados.
              </Alert>
            )}

            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 p-2.5 text-center">
                <dt className="text-xs text-slate-500">Candidatos</dt>
                <dd className="text-lg font-bold text-slate-900 tabular-nums">{previewData.totalCandidatos}</dd>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5 text-center">
                <dt className="text-xs text-emerald-700">A procesar</dt>
                <dd className="text-lg font-bold text-emerald-800 tabular-nums">{previewData.estimacionProcesar}</dd>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-center">
                <dt className="text-xs text-slate-600">A omitir</dt>
                <dd className="text-lg font-bold text-slate-800 tabular-nums">{previewData.estimacionOmitir}</dd>
              </div>
              <div className="rounded-lg border border-red-200 bg-red-50/60 p-2.5 text-center">
                <dt className="text-xs text-red-700">Errores prev.</dt>
                <dd className="text-lg font-bold text-red-800 tabular-nums">{previewData.estimacionAdvertencias}</dd>
              </div>
            </dl>

            {previewData.advertencias.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Advertencias previas</p>
                <ul className="space-y-1 text-xs text-amber-900">
                  {previewData.advertencias.slice(0, 6).map((adv, i) => (
                    <li key={`${adv.codigo}-${i}`} className="rounded-md bg-amber-50 px-2.5 py-1.5">
                      <span className="font-semibold">{adv.codigo}:</span> {adv.mensaje}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {previewData.muestraElementos.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Alcance previsto ({previewData.muestraElementos.length} de {previewData.totalCandidatos})
                </p>
                <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200">
                  <ul className="divide-y divide-slate-100 text-xs">
                    {previewData.muestraElementos.map((item) => (
                      <li key={item.claveElemento} className="flex items-start justify-between gap-2 px-3 py-2">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">{item.etiqueta}</p>
                          <p className="text-slate-500">{item.detalle}</p>
                        </div>
                        <PreviewActionBadge action={item.accionPrevista} />
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {falloForzadoInput.trim() !== '' && (
              <Alert tone="warning" title="Interrupción simulada activada (Q-05)">
                Se forzará una caída controlada en el elemento #{falloForzadoInput.trim()} para demostrar la reanudación idempotente.
              </Alert>
            )}

            {runError !== null && (
              <Alert tone="error" title="Error en la ejecución" requestId={runError.requestId}>
                {runError.message}
              </Alert>
            )}
          </div>
        </Modal>
      )}

      {/* Modal de confirmación explícita para reanudar una tarea existente (FR-81, NFR-47) */}
      {resumeTarget !== null && (
        <Modal
          title="Confirmar reanudación de tarea batch"
          description={`${resumeTarget.nombre} (${resumeTarget.claveIdempotencia})`}
          onClose={() => setResumeTarget(null)}
          closeDisabled={resumeBusy}
          footer={
            <>
              <Button variant="secondary" onClick={() => setResumeTarget(null)} disabled={resumeBusy}>
                Cancelar
              </Button>
              <Button onClick={() => void handleConfirmResume()} busy={resumeBusy} busyLabel="Reanudando…">
                Confirmar y reanudar
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm text-slate-700">
            <p>
              La tarea se encuentra actualmente en estado <strong>{resumeTarget.estado}</strong>. Al reanudarla, se omitirán automáticamente los{' '}
              <strong>{resumeTarget.elementosExitosos + resumeTarget.elementosOmitidos}</strong> elementos ya confirmados y se procesarán únicamente los pendientes o fallidos sin duplicar facturas, series ni envíos (NFR-47, Q-05).
            </p>
            {resumeError !== null && (
              <Alert tone="error" title="No se pudo reanudar" requestId={resumeError.requestId}>
                {resumeError.message}
              </Alert>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
