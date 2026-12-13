import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { EstadoPresupuestoSchema, type QuotesListResponse } from '../../../shared/schemas/quotes';
import { toClientError, type ApiClientError } from '../../api/client';
import { listQuotes } from '../../api/billing';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, EmptyState, INPUT_CLASS, Pagination, TableSkeleton } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { DelegatedBadge, formatBusinessDate } from '../clients/clientUi';
import { BillingSubNav, ESTADO_PRESUPUESTO_LABELS, money, QuoteStateBadge } from './billingUi';

const PAGE_SIZE = 10;

type LoadState = { kind: 'loading' } | { kind: 'loaded'; data: QuotesListResponse } | { kind: 'failed'; error: ApiClientError };

/** Listado de presupuestos (FR-86) con filtros por estado, cliente y fechas, paginado en servidor. */
export default function QuotesPage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const canCreate = hasPermission('quotes.create');
  const [search, setSearch] = useState('');
  const [estado, setEstado] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const debouncedSearch = useDebouncedValue(search.trim(), 300);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    try {
      const data = await listQuotes({ page, pageSize: PAGE_SIZE, search: debouncedSearch, estado, fechaDesde: desde, fechaHasta: hasta }, controller.signal);
      if (controller.signal.aborted) return;
      setState({ kind: 'loaded', data });
    } catch (error) {
      if (!controller.signal.aborted) setState({ kind: 'failed', error: toClientError(error) });
    } finally {
      if (!controller.signal.aborted) setRefreshing(false);
    }
  }, [page, debouncedSearch, estado, desde, hasta]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, estado, desde, hasta]);

  const filtersActive = debouncedSearch !== '' || estado !== '' || desde !== '' || hasta !== '';
  const clear = () => {
    setSearch('');
    setEstado('');
    setDesde('');
    setHasta('');
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Presupuestos</h1>
          <p className="mt-1 text-sm text-slate-500">Propuestas económicas convertibles en factura puntual una vez aceptadas (FR-86).</p>
        </div>
        {canCreate && <Button onClick={() => navigate('/facturacion/presupuestos/nuevo')}>Nuevo presupuesto</Button>}
      </header>

      <BillingSubNav active="quotes" />

      <section aria-label="Filtros" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-slate-700">Buscar</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Número o cliente…" className={INPUT_CLASS} />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-slate-700">Estado</span>
          <select value={estado} onChange={(e) => setEstado(e.target.value)} className={INPUT_CLASS}>
            <option value="">Todos</option>
            {EstadoPresupuestoSchema.options.map((e) => (
              <option key={e} value={e}>
                {ESTADO_PRESUPUESTO_LABELS[e]}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-slate-700">Creado desde</span>
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className={INPUT_CLASS} />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-slate-700">Creado hasta</span>
          <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className={INPUT_CLASS} />
        </label>
        {filtersActive && (
          <div className="sm:col-span-2 lg:col-span-4">
            <Button variant="ghost" onClick={clear} className="px-2 py-1 text-xs">
              Limpiar filtros
            </Button>
          </div>
        )}
      </section>

      {state.kind === 'loading' && <TableSkeleton />}
      {state.kind === 'failed' && (
        <Alert tone="error" title="No se pudieron cargar los presupuestos" requestId={state.error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {state.error.message}
        </Alert>
      )}
      {state.kind === 'loaded' && state.data.items.length === 0 && (
        <div className="space-y-3">
          <EmptyState
            title={filtersActive ? 'Ningún presupuesto coincide con los filtros' : 'Todavía no hay presupuestos'}
            description={filtersActive ? 'Pruebe con otra búsqueda o limpie los filtros.' : 'Cree el primer presupuesto para un cliente de su cartera.'}
          />
          <div className="flex justify-center">
            {filtersActive ? (
              <Button variant="secondary" onClick={clear}>
                Limpiar filtros
              </Button>
            ) : (
              canCreate && <Button onClick={() => navigate('/facturacion/presupuestos/nuevo')}>Nuevo presupuesto</Button>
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
                  <th scope="col" className="px-4 py-3">Número</th>
                  <th scope="col" className="px-4 py-3">Cliente</th>
                  <th scope="col" className="px-4 py-3">Creación / Validez</th>
                  <th scope="col" className="px-4 py-3">Estado</th>
                  <th scope="col" className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.data.items.map((q) => (
                  <tr key={q.id} className="align-top">
                    <td className="px-4 py-3">
                      <Link to={`/facturacion/presupuestos/${q.id}`} className="font-mono font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {q.numeroPresupuesto}
                      </Link>
                      {q.facturaConvertidaId !== null && (
                        <p className="text-xs text-emerald-700">
                          Convertido →{' '}
                          <Link to={`/facturacion/${q.facturaConvertidaId}`} className="font-mono hover:underline">
                            {q.facturaConvertidaNumero ?? 'factura en borrador'}
                          </Link>
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-900">{q.clienteNombre}</p>
                      <DelegatedBadge accesoVia={q.accesoVia} />
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-700">
                      <p>{formatBusinessDate(q.fechaCreacion)}</p>
                      <p className={`text-xs ${q.caducadoPorFecha ? 'font-medium text-amber-700' : 'text-slate-500'}`}>
                        Válido hasta {formatBusinessDate(q.fechaValidez)}
                        {q.caducadoPorFecha ? ' (vencido)' : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <QuoteStateBadge estado={q.estado} />
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-900">{money(q.importeTotalCents, q.divisa)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-3 lg:hidden">
            {state.data.items.map((q) => (
              <li key={q.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link to={`/facturacion/presupuestos/${q.id}`} className="block truncate font-mono font-medium text-slate-900">
                      {q.numeroPresupuesto}
                    </Link>
                    <p className="truncate text-xs text-slate-500">{q.clienteNombre}</p>
                  </div>
                  <QuoteStateBadge estado={q.estado} />
                </div>
                <p className="mt-2 text-sm font-semibold tabular-nums text-slate-900">{money(q.importeTotalCents, q.divisa)}</p>
                <p className={`text-xs ${q.caducadoPorFecha ? 'text-amber-700' : 'text-slate-500'}`}>Válido hasta {formatBusinessDate(q.fechaValidez)}</p>
                <Link
                  to={`/facturacion/presupuestos/${q.id}`}
                  className="mt-3 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"
                >
                  Ver presupuesto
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
