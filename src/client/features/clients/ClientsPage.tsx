import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { EstadoClienteSchema, type ClientsListResponse, type ClientSummary } from '../../../shared/schemas/clients';
import type { DelegationCandidate } from '../../../shared/schemas/delegations';
import type { TagPublic } from '../../../shared/schemas/tags';
import { toClientError, type ApiClientError } from '../../api/client';
import { listClients, listDelegationCandidates, listTags, setFavorite } from '../../api/clients';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, EmptyState, INPUT_CLASS, Pagination, TableSkeleton } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { ClientStateBadge, COMMON_COUNTRIES, DelegatedBadge, ESTADO_CLIENTE_LABELS, FavoriteButton, TagPill } from './clientUi';
import MergeClientsModal from './MergeClientsModal';
import TagsModal from './TagsModal';

const PAGE_SIZE = 10;
const SECTOR_SUGGESTIONS = ['Energía', 'Logística', 'Tecnología', 'Biotecnología', 'Industria', 'Construcción', 'Transporte', 'Alimentación'];

type QuickFilter = 'todos' | 'favoritos' | 'recientes';
type LoadState = { kind: 'loading' } | { kind: 'loaded'; data: ClientsListResponse } | { kind: 'failed'; error: ApiClientError };

/** Directorio vivo de clientes (FR-04): filtros, favoritos/recientes y paginación en servidor (NFR-46). */
export default function ClientsPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const canCreate = hasPermission('clients.create');
  const isAdmin = hasPermission('clients.read_all');
  const canManageTags = hasPermission('clients.tags.manage');
  const canMerge = hasPermission('clients.merge');

  const [search, setSearch] = useState('');
  const [quick, setQuick] = useState<QuickFilter>('todos');
  const [pais, setPais] = useState('');
  const [ciudad, setCiudad] = useState('');
  const [sector, setSector] = useState('');
  const [estado, setEstado] = useState('');
  const [etiquetaId, setEtiquetaId] = useState('');
  const [responsable, setResponsable] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [tags, setTags] = useState<TagPublic[]>([]);
  const [users, setUsers] = useState<DelegationCandidate[]>([]);
  const [favBusy, setFavBusy] = useState<string | null>(null);
  const [modal, setModal] = useState<'tags' | 'merge' | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const debouncedPais = useDebouncedValue(pais.trim().toUpperCase(), 300);
  const validPais = /^[A-Z]{2}$/.test(debouncedPais) ? debouncedPais : '';
  const debouncedCiudad = useDebouncedValue(ciudad.trim(), 300);
  const debouncedSector = useDebouncedValue(sector.trim(), 300);

  const loadTags = useCallback(async () => {
    try {
      setTags(await listTags());
    } catch {
      setTags([]);
    }
  }, []);

  useEffect(() => {
    void loadTags();
    if (isAdmin) {
      listDelegationCandidates()
        .then(setUsers)
        .catch(() => setUsers([]));
    }
  }, [loadTags, isAdmin]);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    try {
      const data = await listClients(
        {
          page,
          pageSize: PAGE_SIZE,
          search: debouncedSearch,
          pais: validPais,
          ciudad: debouncedCiudad,
          sector: debouncedSector,
          estado,
          etiquetaId,
          asignadoAUsuarioId: responsable,
          favoritos: quick === 'favoritos' ? 'true' : undefined,
          recientes: quick === 'recientes' ? 'true' : undefined,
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
  }, [page, debouncedSearch, validPais, debouncedCiudad, debouncedSector, estado, etiquetaId, responsable, quick]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, validPais, debouncedCiudad, debouncedSector, estado, etiquetaId, responsable, quick]);

  const filtersActive =
    debouncedSearch !== '' || pais !== '' || debouncedCiudad !== '' || debouncedSector !== '' || estado !== '' || etiquetaId !== '' || responsable !== '' || quick !== 'todos';

  const clearFilters = () => {
    setSearch('');
    setQuick('todos');
    setPais('');
    setCiudad('');
    setSector('');
    setEstado('');
    setEtiquetaId('');
    setResponsable('');
  };

  const patchItem = (id: string, favorito: boolean) =>
    setState((current) =>
      current.kind === 'loaded'
        ? { ...current, data: { ...current.data, items: current.data.items.map((i) => (i.id === id ? { ...i, favorito } : i)) } }
        : current,
    );

  const toggleFavorite = async (client: ClientSummary) => {
    const next = !client.favorito;
    setFavBusy(client.id);
    try {
      await setFavorite(client.id, next);
      patchItem(client.id, next);
      toast.show(next ? `«${client.nombre}» añadido a favoritos.` : `«${client.nombre}» quitado de favoritos.`, {
        onUndo: async () => {
          await setFavorite(client.id, !next);
          patchItem(client.id, !next);
          if (quick === 'favoritos') void load();
        },
      });
      if (quick === 'favoritos' && !next) void load();
    } catch (error) {
      toast.show(toClientError(error).message, { tone: 'error' });
    } finally {
      setFavBusy(null);
    }
  };

  const quickButton = (value: QuickFilter, label: string) => (
    <button
      type="button"
      onClick={() => setQuick(value)}
      aria-pressed={quick === value}
      className={`rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-brand-600 ${
        quick === value ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Clientes</h1>
          <p className="mt-1 text-sm text-slate-600">
            {isAdmin ? 'Directorio completo de empresas cliente.' : 'Clientes de su cartera y de delegaciones temporales vigentes.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/clientes/delegaciones"
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Delegaciones
          </Link>
          {canManageTags && (
            <Button variant="secondary" onClick={() => setModal('tags')}>
              Gestionar etiquetas
            </Button>
          )}
          {canMerge && (
            <Button variant="secondary" onClick={() => setModal('merge')}>
              Fusionar duplicados
            </Button>
          )}
          {canCreate && <Button onClick={() => navigate('/clientes/nuevo')}>Nuevo cliente</Button>}
        </div>
      </div>

      <section aria-label="Filtros" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, razón social, identificador fiscal o ciudad"
            aria-label="Buscar clientes"
            className={`${INPUT_CLASS} md:flex-1`}
          />
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filtros rápidos">
            {quickButton('todos', 'Todos')}
            {quickButton('favoritos', '★ Favoritos')}
            {quickButton('recientes', 'Recientes')}
          </div>
        </div>
        <div className={`grid gap-3 sm:grid-cols-2 ${isAdmin ? 'lg:grid-cols-6' : 'lg:grid-cols-5'}`}>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-slate-700">País (ISO-2)</span>
            <input
              list="paises-filtro-iso"
              maxLength={2}
              value={pais}
              onChange={(e) => setPais(e.target.value.toUpperCase())}
              placeholder="Todos (p. ej. ES, CH)"
              className={INPUT_CLASS}
            />
            <datalist id="paises-filtro-iso">
              {COMMON_COUNTRIES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </datalist>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-slate-700">Ciudad</span>
            <input value={ciudad} onChange={(e) => setCiudad(e.target.value)} placeholder="Cualquiera" className={INPUT_CLASS} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-slate-700">Sector</span>
            <input list="sector-sugerencias" value={sector} onChange={(e) => setSector(e.target.value)} placeholder="Todos" className={INPUT_CLASS} />
            <datalist id="sector-sugerencias">
              {SECTOR_SUGGESTIONS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-slate-700">Estado</span>
            <select value={estado} onChange={(e) => setEstado(e.target.value)} className={INPUT_CLASS}>
              <option value="">Todos</option>
              {EstadoClienteSchema.options.map((value) => (
                <option key={value} value={value}>
                  {ESTADO_CLIENTE_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="font-medium text-slate-700">Etiqueta operativa</span>
            <select value={etiquetaId} onChange={(e) => setEtiquetaId(e.target.value)} className={INPUT_CLASS}>
              <option value="">Todas</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.nombre}
                </option>
              ))}
            </select>
          </label>
          {isAdmin && (
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Responsable</span>
              <select value={responsable} onChange={(e) => setResponsable(e.target.value)} className={INPUT_CLASS}>
                <option value="">Todos</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {filtersActive && (
          <div className="flex justify-end">
            <Button variant="ghost" onClick={clearFilters} className="px-2 py-1 text-xs">
              Limpiar filtros
            </Button>
          </div>
        )}
      </section>

      {state.kind === 'loading' && <TableSkeleton />}

      {state.kind === 'failed' && (
        <Alert
          tone="error"
          title="No se pudo cargar el directorio de clientes"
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
            title={filtersActive ? 'No hay clientes en su cartera con estos filtros' : 'Todavía no hay clientes en su cartera'}
            description={filtersActive ? 'Pruebe con otra búsqueda o limpie los filtros.' : 'Cree el primer cliente para empezar a trabajar.'}
          />
          <div className="flex justify-center">
            {filtersActive ? (
              <Button variant="secondary" onClick={clearFilters}>
                Limpiar filtros
              </Button>
            ) : (
              canCreate && <Button onClick={() => navigate('/clientes/nuevo')}>Crear primer cliente</Button>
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
                  <th scope="col" className="w-10 px-3 py-3">
                    <span className="sr-only">Favorito</span>
                  </th>
                  <th scope="col" className="px-4 py-3">Cliente</th>
                  <th scope="col" className="px-4 py-3">ID fiscal</th>
                  <th scope="col" className="px-4 py-3">Sector y ubicación</th>
                  <th scope="col" className="px-4 py-3">Estado y etiquetas</th>
                  <th scope="col" className="px-4 py-3">Responsable</th>
                  <th scope="col" className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.data.items.map((c) => (
                  <tr key={c.id} className="align-top">
                    <td className="px-3 py-3">
                      <FavoriteButton active={c.favorito} label={c.nombre} disabled={favBusy === c.id} onToggle={() => void toggleFavorite(c)} />
                    </td>
                    <td className="px-4 py-3">
                      <Link to={`/clientes/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {c.nombre}
                      </Link>
                      <p className="text-xs text-slate-500">{c.razonSocial}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs text-slate-800">{c.idFiscal}</p>
                      <p className="text-xs text-slate-500">
                        {c.paisFiscal} · {c.divisa}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-800">{c.sector}</p>
                      <p className="text-xs text-slate-500">
                        {c.ciudad}
                        {c.provinciaEstado ? `, ${c.provinciaEstado}` : ''} ({c.paisComercial})
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <ClientStateBadge estado={c.estado} />
                      {c.etiquetas.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {c.etiquetas.map((t) => (
                            <TagPill key={t.id} tag={t} />
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-800">{c.responsable?.nombre ?? <span className="text-slate-400">Sin asignar</span>}</p>
                      <DelegatedBadge accesoVia={c.accesoVia} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link to={`/clientes/${c.id}`} className="text-sm font-semibold text-brand-700 hover:underline">
                        Ver ficha
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 lg:hidden">
            {state.data.items.map((c) => (
              <li key={c.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start gap-2">
                  <FavoriteButton active={c.favorito} label={c.nombre} disabled={favBusy === c.id} onToggle={() => void toggleFavorite(c)} />
                  <div className="min-w-0 flex-1">
                    <Link to={`/clientes/${c.id}`} className="block truncate font-medium text-slate-900">
                      {c.nombre}
                    </Link>
                    <p className="truncate text-xs text-slate-500">{c.razonSocial}</p>
                  </div>
                  <ClientStateBadge estado={c.estado} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-slate-500">ID fiscal</dt>
                    <dd className="font-mono text-slate-800">{c.idFiscal}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">País / divisa</dt>
                    <dd className="text-slate-800">
                      {c.paisFiscal} · {c.divisa}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Ubicación</dt>
                    <dd className="text-slate-800">
                      {c.ciudad} ({c.paisComercial})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Responsable</dt>
                    <dd className="text-slate-800">{c.responsable?.nombre ?? 'Sin asignar'}</dd>
                  </div>
                </dl>
                <div className="mt-3 flex flex-wrap items-center gap-1">
                  <DelegatedBadge accesoVia={c.accesoVia} />
                  {c.etiquetas.map((t) => (
                    <TagPill key={t.id} tag={t} />
                  ))}
                </div>
                <Link
                  to={`/clientes/${c.id}`}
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

      {modal === 'tags' && (
        <TagsModal
          onClose={() => {
            setModal(null);
            void loadTags();
            void load();
          }}
        />
      )}
      {modal === 'merge' && (
        <MergeClientsModal
          onClose={() => setModal(null)}
          onMerged={(message) => {
            setModal(null);
            toast.show(message);
            void load();
          }}
        />
      )}
    </div>
  );
}
