import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { EstadoItemBatch } from '../../../shared/batch';
import type { BatchTaskDetailResponse } from '../../../shared/schemas/batch';
import { getBatchTask, resumeBatchTask } from '../../api/batch';
import { toClientError, type ApiClientError } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import {
  Alert,
  Button,
  EmptyState,
  formatUtcInstant,
  Modal,
  Pagination,
  TableSkeleton,
} from '../../components/ui';
import {
  BatchItemStatusBadge,
  BatchTaskStatusBadge,
  formatDurationMs,
  isResumableTask,
  ORIGIN_LABELS,
  PROCESS_LABELS,
} from './automationUi';

const ITEM_PAGE_SIZE = 50;

export default function BatchTaskDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canExecute = hasPermission('batch.execute');

  const [estadoFilter, setEstadoFilter] = useState<EstadoItemBatch | ''>('');
  const [page, setPage] = useState<number>(1);
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'loaded'; data: BatchTaskDetailResponse }
    | { kind: 'error'; error: ApiClientError }
  >({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);

  const [resumeOpen, setResumeOpen] = useState(false);
  const [resumeBusy, setResumeBusy] = useState(false);
  const [resumeError, setResumeError] = useState<ApiClientError | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRefreshing(true);
    try {
      const res = await getBatchTask(
        id,
        {
          estadoItem: estadoFilter,
          limit: ITEM_PAGE_SIZE,
          offset: (page - 1) * ITEM_PAGE_SIZE,
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setState({ kind: 'loaded', data: res.data });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setState({ kind: 'error', error: toClientError(error, 'No se pudo cargar el detalle de la tarea batch.') });
    } finally {
      if (!controller.signal.aborted) setRefreshing(false);
    }
  }, [id, estadoFilter, page]);

  useEffect(() => {
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  const handleConfirmResume = async () => {
    if (!id || resumeBusy) return;
    setResumeError(null);
    setResumeBusy(true);
    try {
      const res = await resumeBatchTask(id, { confirmado: true }, `resume-${crypto.randomUUID()}`);
      setResumeOpen(false);
      toast.show(
        `Tarea reanudada (${res.data.tarea.estado}): ${res.data.tarea.elementosExitosos} exitosos, ${res.data.tarea.elementosFallidos} fallidos.`,
      );
      await load();
    } catch (error) {
      setResumeError(toClientError(error, 'No se pudo reanudar la tarea batch.'));
    } finally {
      setResumeBusy(false);
    }
  };

  if (state.kind === 'loading') {
    return (
      <div className="space-y-4">
        <Link to="/automatizacion" className="text-sm font-medium text-brand-700 hover:underline">
          ← Volver a Automatización
        </Link>
        <TableSkeleton rows={6} />
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className="space-y-4">
        <Link to="/automatizacion" className="text-sm font-medium text-brand-700 hover:underline">
          ← Volver a Automatización
        </Link>
        <Alert
          tone="error"
          title="No se pudo cargar la tarea batch"
          requestId={state.error.requestId}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Reintentar
            </Button>
          }
        >
          {state.error.message}
        </Alert>
      </div>
    );
  }

  const { tarea, items, totalItems, enviosResumen } = state.data;
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / ITEM_PAGE_SIZE);
  const startedFormatted = formatUtcInstant(tarea.fechaInicio);
  const finishedFormatted = tarea.fechaFin ? formatUtcInstant(tarea.fechaFin) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <Link to="/automatizacion" className="text-sm font-medium text-brand-700 hover:underline">
            ← Volver a Automatización
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{tarea.nombre}</h1>
            <BatchTaskStatusBadge estado={tarea.estado} />
          </div>
          <p className="text-xs text-slate-500">
            {PROCESS_LABELS[tarea.tipoProceso]} · Clave{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">{tarea.claveIdempotencia}</code>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => void load()} busy={refreshing} busyLabel="Actualizando…">
            Actualizar
          </Button>
          {canExecute && isResumableTask(tarea) && (
            <Button
              onClick={() => {
                setResumeError(null);
                setResumeOpen(true);
              }}
            >
              Reanudar tarea
            </Button>
          )}
        </div>
      </div>

      {tarea.motivoFalloGlobal !== null && (
        <Alert tone="error" title="Motivo de interrupción o fallo global">
          {tarea.motivoFalloGlobal}
        </Alert>
      )}

      {/* Metadatos persistidos (FR-35, FR-78) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-slate-500">Fecha de negocio</dt>
            <dd className="font-semibold text-slate-900 tabular-nums">{tarea.fechaNegocio}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Periodo objetivo</dt>
            <dd className="font-semibold text-slate-900">{tarea.periodoObjetivo ?? 'Diario'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Origen / Iniciado por</dt>
            <dd className="font-semibold text-slate-900">
              {ORIGIN_LABELS[tarea.origen]} · {tarea.iniciadoPorNombre ?? 'Sistema (Cron)'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Duración · Reintentos</dt>
            <dd className="font-semibold text-slate-900 tabular-nums">
              {formatDurationMs(tarea.duracionMs)} · {tarea.numeroReintentos} reintento(s)
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Inicio (UTC)</dt>
            <dd className="font-medium text-slate-800 tabular-nums" title={startedFormatted.local}>
              {startedFormatted.utc}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Fin (UTC)</dt>
            <dd className="font-medium text-slate-800 tabular-nums" title={finishedFormatted?.local}>
              {finishedFormatted ? finishedFormatted.utc : 'En curso'}
            </dd>
          </div>
          {enviosResumen.total > 0 && (
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Envíos desencadenados por esta tarea</dt>
              <dd className="font-medium text-slate-800 tabular-nums">
                {enviosResumen.total} total · {enviosResumen.entregados + enviosResumen.enviados} entregados ·{' '}
                {enviosResumen.aplazados} aplazados · {enviosResumen.fallidos} fallidos
              </dd>
            </div>
          )}
        </dl>
      </section>

      {/* Tarjetas de resumen numérico */}
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <dt className="text-xs font-medium text-slate-500">Total elementos</dt>
          <dd className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{tarea.totalElementos}</dd>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
          <dt className="text-xs font-medium text-emerald-700">Exitosos</dt>
          <dd className="mt-1 text-2xl font-bold text-emerald-800 tabular-nums">{tarea.elementosExitosos}</dd>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
          <dt className="text-xs font-medium text-slate-600">Omitidos</dt>
          <dd className="mt-1 text-2xl font-bold text-slate-800 tabular-nums">{tarea.elementosOmitidos}</dd>
        </div>
        <div className="rounded-xl border border-red-200 bg-red-50/50 p-4 shadow-sm">
          <dt className="text-xs font-medium text-red-700">Fallidos</dt>
          <dd className="mt-1 text-2xl font-bold text-red-800 tabular-nums">{tarea.elementosFallidos}</dd>
        </div>
      </dl>

      {/* Filtro y tabla de elementos */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900">Detalle por elemento ({totalItems})</h2>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-medium">
            {(
              [
                { value: '', label: 'Todos' },
                { value: 'EXITOSO', label: 'Exitosos' },
                { value: 'OMITIDO', label: 'Omitidos' },
                { value: 'FALLIDO', label: 'Fallidos' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => {
                  setEstadoFilter(opt.value);
                  setPage(1);
                }}
                className={[
                  'rounded-md px-3 py-1 transition-colors',
                  estadoFilter === opt.value
                    ? 'bg-brand-700 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                ].join(' ')}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {items.length === 0 ? (
          <EmptyState
            title="Sin elementos para mostrar"
            description={
              estadoFilter === ''
                ? 'Esta tarea no tenía elementos candidatos que procesar en la fecha indicada.'
                : 'No hay elementos con el estado seleccionado.'
            }
          />
        ) : (
          <>
            <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:block">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">#</th>
                      <th className="px-4 py-3">Entidad / Vínculos</th>
                      <th className="px-4 py-3">Estado</th>
                      <th className="px-4 py-3">Código</th>
                      <th className="px-4 py-3">Detalle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-3 text-slate-500 tabular-nums">{item.orden}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-medium text-slate-700">
                              {item.entidadTipo}
                            </span>
                            {item.clienteId !== null && (
                              <Link
                                to={`/clientes/${item.clienteId}`}
                                className="font-medium text-brand-700 hover:underline"
                              >
                                {item.clienteNombre ?? 'Cliente'}
                              </Link>
                            )}
                            {item.suscripcionId !== null && (
                              <Link
                                to={`/suscripciones/${item.suscripcionId}`}
                                className="text-slate-600 hover:text-brand-700 hover:underline"
                              >
                                Suscripción
                              </Link>
                            )}
                            {item.facturaId !== null && (
                              <Link
                                to={`/facturacion/${item.facturaId}`}
                                className="font-semibold text-brand-700 hover:underline"
                              >
                                {item.facturaNumero ?? 'Ver factura'}
                              </Link>
                            )}
                          </div>
                          <code className="mt-0.5 block text-[11px] text-slate-400">{item.claveElemento}</code>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <BatchItemStatusBadge estado={item.estado} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <code className="text-xs font-medium text-slate-700">{item.codigoResultado}</code>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">{item.detalle}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-3 md:hidden">
              {items.map((item) => (
                <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono text-slate-500">
                      #{item.orden} · {item.entidadTipo}
                    </span>
                    <BatchItemStatusBadge estado={item.estado} />
                  </div>
                  <code className="block text-xs font-semibold text-slate-800">{item.codigoResultado}</code>
                  <p className="text-xs text-slate-600">{item.detalle}</p>
                  <div className="flex flex-wrap gap-3 pt-1 text-xs">
                    {item.clienteId !== null && (
                      <Link to={`/clientes/${item.clienteId}`} className="font-medium text-brand-700 hover:underline">
                        {item.clienteNombre ?? 'Ver cliente'}
                      </Link>
                    )}
                    {item.suscripcionId !== null && (
                      <Link to={`/suscripciones/${item.suscripcionId}`} className="font-medium text-brand-700 hover:underline">
                        Suscripción
                      </Link>
                    )}
                    {item.facturaId !== null && (
                      <Link to={`/facturacion/${item.facturaId}`} className="font-semibold text-brand-700 hover:underline">
                        {item.facturaNumero ?? 'Ver factura'}
                      </Link>
                    )}
                  </div>
                </article>
              ))}
            </div>

            <Pagination
              page={page}
              totalPages={totalPages}
              totalItems={totalItems}
              pageSize={ITEM_PAGE_SIZE}
              onPageChange={setPage}
              disabled={refreshing}
            />
          </>
        )}
      </section>

      {resumeOpen && (
        <Modal
          title="Confirmar reanudación de tarea batch"
          description={`${tarea.nombre} (${tarea.claveIdempotencia})`}
          onClose={() => setResumeOpen(false)}
          closeDisabled={resumeBusy}
          footer={
            <>
              <Button variant="secondary" onClick={() => setResumeOpen(false)} disabled={resumeBusy}>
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
              Se omitirán automáticamente los{' '}
              <strong>{tarea.elementosExitosos + tarea.elementosOmitidos}</strong> elementos ya confirmados y se completarán únicamente los pendientes o fallidos (NFR-47, Q-05).
            </p>
            {resumeError !== null && (
              <Alert tone="error" title="Error al reanudar" requestId={resumeError.requestId}>
                {resumeError.message}
              </Alert>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
