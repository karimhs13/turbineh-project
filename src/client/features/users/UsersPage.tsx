import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserPublic } from '../../../shared/schemas/auth';
import { EstadoCuentaSchema, RolSchema } from '../../../shared/schemas/auth';
import type { UsersListResponse } from '../../../shared/schemas/users';
import { toClientError, type ApiClientError } from '../../api/client';
import { listUsers } from '../../api/users';
import { ROLE_LABELS, useAuth } from '../../auth/AuthContext';
import {
  AccountStatusBadge,
  Alert,
  Button,
  EmptyState,
  ESTADO_LABELS,
  formatUtcInstant,
  INPUT_CLASS,
  Pagination,
  RoleBadge,
  TableSkeleton,
} from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { CreateUserModal, EditUserModal, StatusChangeModal } from './UserModals';

const PAGE_SIZE = 10;

type LoadState =
  | { kind: 'loading' }
  | { kind: 'loaded'; data: UsersListResponse }
  | { kind: 'failed'; error: ApiClientError };

type ActiveModal =
  | { kind: 'create' }
  | { kind: 'edit'; user: UserPublic }
  | { kind: 'deactivate'; user: UserPublic }
  | { kind: 'reactivate'; user: UserPublic }
  | null;

interface RowActionsProps {
  user: UserPublic;
  canEdit: boolean;
  canChangeStatus: boolean;
  isSelf: boolean;
  onEdit: () => void;
  onDeactivate: () => void;
  onReactivate: () => void;
}

function RowActions({ user, canEdit, canChangeStatus, isSelf, onEdit, onDeactivate, onReactivate }: RowActionsProps) {
  const active = user.estadoCuenta !== 'DESACTIVADA';
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {canEdit && (
        <Button variant="secondary" onClick={onEdit} className="px-3 py-1.5 text-xs">
          Editar
        </Button>
      )}
      {canChangeStatus && active && !isSelf && (
        <Button variant="secondary" onClick={onDeactivate} className="px-3 py-1.5 text-xs text-red-700">
          Desactivar
        </Button>
      )}
      {canChangeStatus && !active && (
        <Button variant="secondary" onClick={onReactivate} className="px-3 py-1.5 text-xs text-emerald-700">
          Reactivar
        </Button>
      )}
      {isSelf && <span className="self-center text-xs text-slate-400">(usted)</span>}
    </div>
  );
}

/** Gestión de usuarios internos (FR-03): listado paginado en servidor, filtros, alta, edición y (des)activación. */
export default function UsersPage() {
  const { user: me, hasPermission } = useAuth();
  const [search, setSearch] = useState('');
  const [rol, setRol] = useState('');
  const [estado, setEstado] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const debouncedSearch = useDebouncedValue(search.trim());
  const controllerRef = useRef<AbortController | null>(null);

  const canCreate = hasPermission('users.create');
  const canUpdate = hasPermission('users.update');
  const canDeactivate = hasPermission('users.deactivate');
  const canManageSuperadmin = hasPermission('users.manage_superadmin');

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    try {
      const data = await listUsers(
        { page, pageSize: PAGE_SIZE, search: debouncedSearch, rol, estadoCuenta: estado },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      // Si la página quedó vacía tras un cambio (p. ej. filtros), vuelve a la última página con datos.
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
  }, [page, debouncedSearch, rol, estado]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  // Cualquier cambio de filtro vuelve a la primera página.
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, rol, estado]);

  const closeModal = useCallback(() => setModal(null), []);
  const afterMutation = (message: string) => {
    setModal(null);
    setNotice(message);
    void load();
  };
  const reloadFromConflict = () => {
    setModal(null);
    setNotice('Datos recargados. Revise los cambios más recientes antes de volver a intentarlo.');
    void load();
  };

  const manageable = (target: UserPublic) => target.rol !== 'SUPERADMINISTRADOR' || canManageSuperadmin;
  const actionsFor = (target: UserPublic): RowActionsProps => ({
    user: target,
    canEdit: canUpdate && manageable(target),
    canChangeStatus: canDeactivate && manageable(target),
    isSelf: target.id === me?.id,
    onEdit: () => setModal({ kind: 'edit', user: target }),
    onDeactivate: () => setModal({ kind: 'deactivate', user: target }),
    onReactivate: () => setModal({ kind: 'reactivate', user: target }),
  });

  const filtersActive = debouncedSearch.length > 0 || rol !== '' || estado !== '';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Usuarios</h1>
          <p className="mt-1 text-sm text-slate-600">Cuentas internas de TurbineH, roles y estado de acceso. Las bajas nunca borran datos.</p>
        </div>
        {canCreate && (
          <Button onClick={() => setModal({ kind: 'create' })} className="w-full sm:w-auto">
            Nuevo usuario
          </Button>
        )}
      </div>

      {notice !== null && (
        <Alert
          tone="success"
          action={
            <Button variant="ghost" onClick={() => setNotice(null)} className="px-2 py-1 text-xs">
              Cerrar
            </Button>
          }
        >
          {notice}
        </Alert>
      )}

      <section aria-label="Filtros" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <label className="space-y-1 text-sm sm:col-span-1">
          <span className="font-medium text-slate-700">Buscar</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nombre o correo"
            className={INPUT_CLASS}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Rol</span>
          <select value={rol} onChange={(event) => setRol(event.target.value)} className={INPUT_CLASS}>
            <option value="">Todos los roles</option>
            {RolSchema.options.map((value) => (
              <option key={value} value={value}>
                {ROLE_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Estado</span>
          <select value={estado} onChange={(event) => setEstado(event.target.value)} className={INPUT_CLASS}>
            <option value="">Todos los estados</option>
            {EstadoCuentaSchema.options.map((value) => (
              <option key={value} value={value}>
                {ESTADO_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
      </section>

      {state.kind === 'loading' && <TableSkeleton />}

      {state.kind === 'failed' && (
        <Alert
          tone="error"
          title="No se pudo cargar el listado de usuarios"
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
        <EmptyState
          title={filtersActive ? 'Ningún usuario coincide con los filtros' : 'Todavía no hay usuarios'}
          {...(filtersActive ? { description: 'Pruebe con otra búsqueda o limpie los filtros de rol y estado.' } : {})}
        />
      )}

      {state.kind === 'loaded' && state.data.items.length > 0 && (
        <div aria-busy={refreshing} className={refreshing ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
          {/* Escritorio / tablet: tabla */}
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm md:block">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">Usuario</th>
                  <th scope="col" className="px-4 py-3">Rol</th>
                  <th scope="col" className="px-4 py-3">Estado</th>
                  <th scope="col" className="px-4 py-3">Última modificación</th>
                  <th scope="col" className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.data.items.map((target) => (
                  <tr key={target.id} className="align-middle">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{target.nombre}</p>
                      <p className="text-xs text-slate-500">{target.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <RoleBadge rol={target.rol} />
                    </td>
                    <td className="px-4 py-3">
                      <AccountStatusBadge estado={target.estadoCuenta} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500" title={formatUtcInstant(target.updatedAt).utc}>
                      {formatUtcInstant(target.updatedAt).local}
                    </td>
                    <td className="px-4 py-3">
                      <RowActions {...actionsFor(target)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Móvil: tarjetas apiladas (sin depender de hover) */}
          <ul className="space-y-3 md:hidden">
            {state.data.items.map((target) => (
              <li key={target.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{target.nombre}</p>
                    <p className="truncate text-xs text-slate-500">{target.email}</p>
                  </div>
                  <AccountStatusBadge estado={target.estadoCuenta} />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <RoleBadge rol={target.rol} />
                  <RowActions {...actionsFor(target)} />
                </div>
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

      {modal?.kind === 'create' && (
        <CreateUserModal
          canManageSuperadmin={canManageSuperadmin}
          onClose={closeModal}
          onCreated={(created) => afterMutation(`Usuario ${created.email} creado correctamente.`)}
        />
      )}
      {modal?.kind === 'edit' && (
        <EditUserModal
          user={modal.user}
          canManageSuperadmin={canManageSuperadmin}
          onClose={closeModal}
          onSaved={(saved) => afterMutation(`Cambios de ${saved.email} guardados.`)}
          onReload={reloadFromConflict}
        />
      )}
      {(modal?.kind === 'deactivate' || modal?.kind === 'reactivate') && (
        <StatusChangeModal
          user={modal.user}
          mode={modal.kind}
          onClose={closeModal}
          onDone={(changed) =>
            afterMutation(
              changed.estadoCuenta === 'DESACTIVADA'
                ? `La cuenta de ${changed.email} ha sido desactivada y sus sesiones revocadas.`
                : `La cuenta de ${changed.email} vuelve a estar activa.`,
            )
          }
          onReload={reloadFromConflict}
        />
      )}
    </div>
  );
}
