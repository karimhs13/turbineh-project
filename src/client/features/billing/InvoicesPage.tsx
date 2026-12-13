import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { CategoriaFacturaPublic } from '../../../shared/schemas/billing-catalog';
import { EstadoEntregaSchema, EstadoFacturaSchema, TipoFacturaSchema, type InvoicesListResponse } from '../../../shared/schemas/invoices';
import { toClientError, type ApiClientError } from '../../api/client';
import { listCategories, listInvoices } from '../../api/billing';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, EmptyState, INPUT_CLASS, Pagination, TableSkeleton } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { COMMON_CURRENCIES, DelegatedBadge, formatBusinessDate } from '../clients/clientUi';
import {
  BillingSubNav,
  DeliveryStateBadge,
  ESTADO_ENTREGA_LABELS,
  ESTADO_FACTURA_LABELS,
  InvoiceStateBadge,
  money,
  TIPO_FACTURA_LABELS,
} from './billingUi';

const PAGE_SIZE = 10;

type LoadState = { kind: 'loading' } | { kind: 'loaded'; data: InvoicesListResponse } | { kind: 'failed'; error: ApiClientError };

interface Filters {
  search: string;
  tipo: string;
  estado: string;
  estadoEntrega: string;
  sector: string;
  categoriaId: string;
  divisa: string;
  desde: string;
  hasta: string;
  pendientes: boolean;
}

const EMPTY_FILTERS: Filters = { search: '', tipo: '', estado: '', estadoEntrega: '', sector: '', categoriaId: '', divisa: '', desde: '', hasta: '', pendientes: false };

/** Listado de facturas con búsqueda y filtros (FR-17), paginado en servidor (NFR-46) y tarjetas en móvil (NFR-02). */
export default function InvoicesPage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const canCreate = hasPermission('invoices.create');
  const isGlobal = hasPermission('invoices.read_all');
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [categories, setCategories] = useState<CategoriaFacturaPublic[]>([]);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const debouncedSearch = useDebouncedValue(filters.search.trim(), 300);
  const debouncedSector = useDebouncedValue(filters.sector.trim(), 300);

  useEffect(() => {
    listCategories()
      .then(setCategories)
      .catch(() => setCategories([]));
  }, []);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    try {
      const data = await listInvoices(
        {
          page,
          pageSize: PAGE_SIZE,
          search: debouncedSearch,
          tipo: filters.tipo,
          estado: filters.estado,
          estadoEntrega: filters.estadoEntrega,
          sector: debouncedSector,
          categoriaId: filters.categoriaId,
          divisa: filters.divisa,
          fechaEmisionDesde: filters.desde,
          fechaEmisionHasta: filters.hasta,
          soloPendientesAprobacion: filters.pendientes ? 'true' : undefined,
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
  }, [page, debouncedSearch, debouncedSector, filters.tipo, filters.estado, filters.estadoEntrega, filters.categoriaId, filters.divisa, filters.desde, filters.hasta, filters.pendientes]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, debouncedSector, filters.tipo, filters.estado, filters.estadoEntrega, filters.categoriaId, filters.divisa, filters.desde, filters.hasta, filters.pendientes]);

  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters((current) => ({ ...current, [key]: value }));
  const filtersActive = JSON.stringify({ ...filters, search: filters.search.trim(), sector: filters.sector.trim() }) !== JSON.stringify(EMPTY_FILTERS);

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Facturación</h1>
          <p className="mt-1 text-sm text-slate-500">
            {isGlobal ? 'Todas las facturas de TurbineH.' : 'Facturas de los clientes de su cartera y delegaciones vigentes.'}
          </p>
        </div>
        {canCreate && <Button onClick={() => navigate('/facturacion/nueva')}>Nueva factura puntual</Button>}
      </header>

      <BillingSubNav active="invoices" />

      <section aria-label="Filtros" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block space-y-1 text-sm sm:col-span-2">
            <span className="font-medium text-slate-700">Buscar</span>
            <input type="search" value={filters.search} onChange={(e) => set('search', e.target.value)} placeholder="Número de factura o cliente…" className={INPUT_CLASS} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Estado</span>
            <select value={filters.estado} onChange={(e) => set('estado', e.target.value)} className={INPUT_CLASS}>
              <option value="">Todos</option>
              {EstadoFacturaSchema.options.map((e) => (
                <option key={e} value={e}>
                  {ESTADO_FACTURA_LABELS[e]}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Entrega</span>
            <select value={filters.estadoEntrega} onChange={(e) => set('estadoEntrega', e.target.value)} className={INPUT_CLASS}>
              <option value="">Todas</option>
              {EstadoEntregaSchema.options.map((e) => (
                <option key={e} value={e}>
                  {ESTADO_ENTREGA_LABELS[e]}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Tipo</span>
            <select value={filters.tipo} onChange={(e) => set('tipo', e.target.value)} className={INPUT_CLASS}>
              <option value="">Todos</option>
              {TipoFacturaSchema.options.map((t) => (
                <option key={t} value={t}>
                  {TIPO_FACTURA_LABELS[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Sector del cliente</span>
            <input value={filters.sector} onChange={(e) => set('sector', e.target.value)} placeholder="Energía, Logística…" className={INPUT_CLASS} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Categoría</span>
            <select value={filters.categoriaId} onChange={(e) => set('categoriaId', e.target.value)} className={INPUT_CLASS}>
              <option value="">Todas</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                  {c.activa ? '' : ' (desactivada)'}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Divisa</span>
            <select value={filters.divisa} onChange={(e) => set('divisa', e.target.value)} className={INPUT_CLASS}>
              <option value="">Todas</option>
              {COMMON_CURRENCIES.map(([code]) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Emitida desde</span>
            <input type="date" value={filters.desde} onChange={(e) => set('desde', e.target.value)} className={INPUT_CLASS} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-700">Emitida hasta</span>
            <input type="date" value={filters.hasta} onChange={(e) => set('hasta', e.target.value)} className={INPUT_CLASS} />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={filters.pendientes} onChange={(e) => set('pendientes', e.target.checked)} />
            Pendientes de aprobación
          </label>
          {filtersActive && (
            <Button variant="ghost" onClick={() => setFilters(EMPTY_FILTERS)} className="ml-auto px-2 py-1 text-xs">
              Limpiar filtros
            </Button>
          )}
        </div>
      </section>

      {state.kind === 'loading' && <TableSkeleton />}
      {state.kind === 'failed' && (
        <Alert
          tone="error"
          title="No se pudieron cargar las facturas"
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
            title={filtersActive ? 'Ninguna factura coincide con los filtros' : 'Todavía no hay facturas'}
            description={filtersActive ? 'Pruebe con otra búsqueda o limpie los filtros.' : 'Cree una factura puntual o convierta un presupuesto aceptado.'}
          />
          <div className="flex justify-center">
            {filtersActive ? (
              <Button variant="secondary" onClick={() => setFilters(EMPTY_FILTERS)}>
                Limpiar filtros
              </Button>
            ) : (
              canCreate && <Button onClick={() => navigate('/facturacion/nueva')}>Nueva factura puntual</Button>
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
                  <th scope="col" className="px-4 py-3">Emisión / Vencimiento</th>
                  <th scope="col" className="px-4 py-3">Categoría</th>
                  <th scope="col" className="px-4 py-3">Estado</th>
                  <th scope="col" className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.data.items.map((i) => (
                  <tr key={i.id} className="align-top">
                    <td className="px-4 py-3">
                      <Link to={`/facturacion/${i.id}`} className="font-mono font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {i.numeroFactura ?? <span className="font-sans text-slate-500">Sin numerar — Borrador</span>}
                      </Link>
                      <p className="text-xs text-slate-500">{TIPO_FACTURA_LABELS[i.tipo]}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-900">{i.clienteNombre}</p>
                      <p className="text-xs text-slate-500">{i.clienteSector}</p>
                      <DelegatedBadge accesoVia={i.accesoVia} />
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-700">
                      <p>
                        {i.fechaEmision ? formatBusinessDate(i.fechaEmision) : '—'}
                        {i.numeroFactura === null && i.fechaEmision ? <span className="ml-1 text-xs text-slate-400">(prevista)</span> : null}
                      </p>
                      <p className="text-xs text-slate-500">Vence {formatBusinessDate(i.fechaVencimiento)}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{i.categoriaNombre ?? <span className="text-slate-400">—</span>}</td>
                    <td className="space-y-1 px-4 py-3">
                      <InvoiceStateBadge estado={i.estado} />
                      <div>
                        <DeliveryStateBadge estado={i.estadoEntrega} />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <p className="font-medium text-slate-900">{money(i.importeTotalCents, i.divisa)}</p>
                      {i.monedaBase !== null && i.divisa !== i.monedaBase && i.importeTotalMonedaBaseCents !== null && (
                        <p className="text-xs text-slate-500">≈ {money(i.importeTotalMonedaBaseCents, i.monedaBase)}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 lg:hidden">
            {state.data.items.map((i) => (
              <li key={i.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link to={`/facturacion/${i.id}`} className="block truncate font-mono font-medium text-slate-900">
                      {i.numeroFactura ?? <span className="font-sans text-slate-500">Sin numerar — Borrador</span>}
                    </Link>
                    <p className="truncate text-xs text-slate-500">{i.clienteNombre}</p>
                  </div>
                  <InvoiceStateBadge estado={i.estado} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Total</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">{money(i.importeTotalCents, i.divisa)}</dd>
                    {i.monedaBase !== null && i.divisa !== i.monedaBase && i.importeTotalMonedaBaseCents !== null && (
                      <dd className="text-slate-500">≈ {money(i.importeTotalMonedaBaseCents, i.monedaBase)}</dd>
                    )}
                  </div>
                  <div>
                    <dt className="text-slate-500">Vencimiento</dt>
                    <dd className="text-slate-800">{formatBusinessDate(i.fechaVencimiento)}</dd>
                  </div>
                </dl>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <DeliveryStateBadge estado={i.estadoEntrega} />
                  <DelegatedBadge accesoVia={i.accesoVia} />
                </div>
                <Link
                  to={`/facturacion/${i.id}`}
                  className="mt-3 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700"
                >
                  Ver factura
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
