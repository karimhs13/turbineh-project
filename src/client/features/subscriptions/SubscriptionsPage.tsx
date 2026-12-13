import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { PlanTarifarioPublic } from '../../../shared/schemas/plans';
import { EstadoSuscripcionSchema, type SubscriptionsListResponse } from '../../../shared/schemas/subscriptions';
import { toClientError, type ApiClientError } from '../../api/client';
import { listPlans, listSubscriptions } from '../../api/subscriptions';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, EmptyState, INPUT_CLASS, Pagination, TableSkeleton } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { DelegatedBadge, formatBusinessDate } from '../clients/clientUi';
import { ESTADO_SUSCRIPCION_LABELS, money, SubNav, SubscriptionStateBadge } from './subscriptionUi';

const PAGE_SIZE = 10;

type LoadState = { kind: 'loading' } | { kind: 'loaded'; data: SubscriptionsListResponse } | { kind: 'failed'; error: ApiClientError };

/** Listado de suscripciones (FR-05, FR-53, FR-54) con filtros y paginación en servidor (NFR-46). */
export default function SubscriptionsPage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const canCreate = hasPermission('subscriptions.create');
  const isGlobal = hasPermission('subscriptions.read_all');

  const [search, setSearch] = useState('');
  const [estado, setEstado] = useState('');
  const [planId, setPlanId] = useState('');
  const [reactivacion, setReactivacion] = useState(false);
  const [futura, setFutura] = useState(false);
  const [page, setPage] = useState(1);
  const [plans, setPlans] = useState<PlanTarifarioPublic[]>([]);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const debouncedSearch = useDebouncedValue(search.trim(), 300);

  useEffect(() => {
    listPlans()
      .then(setPlans)
      .catch(() => setPlans([]));
  }, []);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    try {
      const data = await listSubscriptions(
        {
          page,
          pageSize: PAGE_SIZE,
          q: debouncedSearch,
          estado,
          planTarifarioId: planId,
          reactivacionPendiente: reactivacion ? 'true' : undefined,
          activacionFutura: futura ? 'true' : undefined,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (data.items.length === 0 && page > 1 && data.pagination.totalPages > 0) {
        setPage(data.pagination.totalPages);
        return;
      }
      setState({ kind: 'loaded', data });
    } catch (error) {
      if (controller.signal.aborted) return;
      setState({ kind: 'failed', error: toClientError(error) });
    } finally {
      if (!controller.signal.aborted) setRefreshing(false);
    }
  }, [page, debouncedSearch, estado, planId, reactivacion, futura]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, estado, planId, reactivacion, futura]);

  const filtersActive = debouncedSearch !== '' || estado !== '' || planId !== '' || reactivacion || futura;
  const clearFilters = () => {
    setSearch('');
    setEstado('');
    setPlanId('');
    setReactivacion(false);
    setFutura(false);
  };

  const pendingReactivations = state.kind === 'loaded' ? state.data.reactivacionesPendientes : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Suscripciones</h1>
          <p className="mt-1 text-sm text-slate-500">
            {isGlobal ? 'Todas las suscripciones recurrentes de TurbineH.' : 'Suscripciones de los clientes de su cartera y delegaciones vigentes.'}
          </p>
        </div>
        {canCreate && <Button onClick={() => navigate('/suscripciones/nueva')}>Nueva suscripción</Button>}
      </header>

      <SubNav active="list" />

      {pendingReactivations > 0 && (
        <Alert
          tone="warning"
          title={`${pendingReactivations} suscripción(es) pausada(s) con la fecha prevista de reactivación alcanzada`}
          action={
            !reactivacion ? (
              <Button variant="secondary" onClick={() => setReactivacion(true)} className="shrink-0">
                Ver pausas vencidas
              </Button>
            ) : undefined
          }
        >
          Siguen pausadas y sin facturación hasta que alguien las reanude explícitamente (FR-54).
        </Alert>
      )}

      <section aria-label="Filtros" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block space-y-1 text-sm sm:col-span-2 lg:col-span-1">
            <span className="font-medium text-slate-700">Buscar</span>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cliente o plan…" className={INPUT_CLASS} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Estado</span>
            <select value={estado} onChange={(e) => setEstado(e.target.value)} className={INPUT_CLASS}>
              <option value="">Todos</option>
              {EstadoSuscripcionSchema.options.map((e) => (
                <option key={e} value={e}>
                  {ESTADO_SUSCRIPCION_LABELS[e]}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Plan tarifario</span>
            <select value={planId} onChange={(e) => setPlanId(e.target.value)} className={INPUT_CLASS}>
              <option value="">Todos</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                  {p.vigente ? '' : ' (descatalogado)'}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={reactivacion} onChange={(e) => setReactivacion(e.target.checked)} />
            Reactivación vencida (FR-54)
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={futura} onChange={(e) => setFutura(e.target.checked)} />
            Activación futura (FR-53)
          </label>
          {filtersActive && (
            <Button variant="ghost" onClick={clearFilters} className="ml-auto px-2 py-1 text-xs">
              Limpiar filtros
            </Button>
          )}
        </div>
      </section>

      {state.kind === 'loading' && <TableSkeleton />}

      {state.kind === 'failed' && (
        <Alert
          tone="error"
          title="No se pudieron cargar las suscripciones"
          requestId={state.error.requestId}
          action={
            <Button variant="secondary" onClick={() => void load()} busy={refreshing} className="shrink-0">
              Reintentar
            </Button>
          }
        >
          {state.error.message}
        </Alert>
      )}

      {state.kind === 'loaded' && state.data.items.length === 0 && (
        <div className="space-y-3">
          <EmptyState
            title={filtersActive ? 'Ninguna suscripción coincide con los filtros' : 'Todavía no hay suscripciones'}
            description={
              filtersActive
                ? 'Pruebe con otra búsqueda o limpie los filtros.'
                : isGlobal
                  ? 'Cree la primera suscripción recurrente desde aquí o desde la ficha de un cliente.'
                  : 'Cuando sus clientes tengan suscripciones aparecerán aquí.'
            }
          />
          <div className="flex justify-center">
            {filtersActive ? (
              <Button variant="secondary" onClick={clearFilters}>
                Limpiar filtros
              </Button>
            ) : (
              canCreate && <Button onClick={() => navigate('/suscripciones/nueva')}>Crear suscripción</Button>
            )}
          </div>
        </div>
      )}

      {state.kind === 'loaded' && state.data.items.length > 0 && (
        <div aria-busy={refreshing} className={refreshing ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm lg:block">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">Cliente</th>
                  <th scope="col" className="px-4 py-3">Plan y tramo</th>
                  <th scope="col" className="px-4 py-3">Estado</th>
                  <th scope="col" className="px-4 py-3">Inicio</th>
                  <th scope="col" className="px-4 py-3 text-right">Tarifa mensual</th>
                  <th scope="col" className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.data.items.map((s) => (
                  <tr key={s.id} className="align-top">
                    <td className="px-4 py-3">
                      <Link to={`/suscripciones/${s.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {s.clienteNombre}
                      </Link>
                      <div className="mt-1">
                        <DelegatedBadge accesoVia={s.accesoVia} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-800">{s.planNombre}</p>
                      <p className="text-xs text-slate-500">{s.tramoNombre ?? s.planCodigo}</p>
                    </td>
                    <td className="px-4 py-3">
                      <SubscriptionStateBadge estado={s.estado} />
                      {s.reactivacionPendienteRevision && <p className="mt-1 text-xs font-medium text-amber-700">Reactivación vencida: revisar</p>}
                      {s.activacionFutura && <p className="mt-1 text-xs text-sky-700">Activación futura</p>}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-700">{formatBusinessDate(s.fechaInicio)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-900">{money(s.tarifaAcordadaCents, s.divisa)}</td>
                    <td className="px-4 py-3 text-right">
                      <Link to={`/suscripciones/${s.id}`} className="text-sm font-semibold text-brand-700 hover:underline">
                        Ver ficha
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 lg:hidden">
            {state.data.items.map((s) => (
              <li key={s.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link to={`/suscripciones/${s.id}`} className="block truncate font-medium text-slate-900">
                      {s.clienteNombre}
                    </Link>
                    <p className="truncate text-xs text-slate-500">
                      {s.planNombre}
                      {s.tramoNombre ? ` · ${s.tramoNombre}` : ''}
                    </p>
                  </div>
                  <SubscriptionStateBadge estado={s.estado} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Tarifa mensual</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">{money(s.tarifaAcordadaCents, s.divisa)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Inicio</dt>
                    <dd className="text-slate-800">{formatBusinessDate(s.fechaInicio)}</dd>
                  </div>
                </dl>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <DelegatedBadge accesoVia={s.accesoVia} />
                  {s.reactivacionPendienteRevision && <span className="text-xs font-medium text-amber-700">Reactivación vencida: revisar</span>}
                  {s.activacionFutura && <span className="text-xs text-sky-700">Activación futura</span>}
                </div>
                <Link
                  to={`/suscripciones/${s.id}`}
                  className="mt-3 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"
                >
                  Ver ficha
                </Link>
              </li>
            ))}
          </ul>

          <div className="mt-4">
            <Pagination
              page={state.data.pagination.page}
              pageSize={state.data.pagination.pageSize}
              totalItems={state.data.pagination.totalItems}
              totalPages={state.data.pagination.totalPages}
              onPageChange={setPage}
              disabled={refreshing}
            />
          </div>
        </div>
      )}
    </div>
  );
}
