import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuditEntry, AuditListResponse } from '../../../shared/schemas/audit';
import { RolSchema } from '../../../shared/schemas/auth';
import { listAudit } from '../../api/audit';
import { toClientError, type ApiClientError } from '../../api/client';
import { ROLE_LABELS } from '../../auth/AuthContext';
import { Alert, Button, EmptyState, formatUtcInstant, INPUT_CLASS, Modal, Pagination, TableSkeleton } from '../../components/ui';

const PAGE_SIZE = 20;

/** Acciones conocidas del Módulo 1 con su etiqueta de negocio y tono del badge. */
const ACTION_META: Readonly<Record<string, { label: string; tone: 'ok' | 'warn' | 'danger' | 'info' | 'neutral' }>> = {
  AUTH_LOGIN_SUCCESS: { label: 'Inicio de sesión', tone: 'ok' },
  AUTH_LOGIN_FAILED: { label: 'Inicio de sesión fallido', tone: 'warn' },
  AUTH_ACCOUNT_LOCKED: { label: 'Cuenta bloqueada', tone: 'danger' },
  AUTH_LOGOUT: { label: 'Cierre de sesión', tone: 'neutral' },
  AUTH_SESSION_EXPIRED: { label: 'Sesión caducada', tone: 'neutral' },
  AUTH_PASSWORD_RESET_REQUESTED: { label: 'Recuperación solicitada', tone: 'info' },
  AUTH_PASSWORD_RESET_COMPLETED: { label: 'Contraseña restablecida', tone: 'info' },
  USER_CREATED: { label: 'Usuario creado', tone: 'ok' },
  USER_UPDATED: { label: 'Usuario modificado', tone: 'info' },
  USER_ROLE_CHANGED: { label: 'Cambio de rol', tone: 'warn' },
  USER_DEACTIVATED: { label: 'Usuario desactivado', tone: 'danger' },
  USER_REACTIVATED: { label: 'Usuario reactivado', tone: 'ok' },
  AUTHZ_DENIED: { label: 'Acceso denegado', tone: 'danger' },
  SYSTEM_SEED_INITIALIZED: { label: 'Datos iniciales', tone: 'neutral' },
};

const TONE_CLASSES = {
  ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  warn: 'bg-amber-50 text-amber-800 ring-amber-200',
  danger: 'bg-red-50 text-red-700 ring-red-200',
  info: 'bg-sky-50 text-sky-700 ring-sky-200',
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
} as const;

const ENTITY_OPTIONS = ['Usuario', 'Sesion', 'RegistroAuditoria', 'Sistema'] as const;

function ActionBadge({ accion }: { accion: string }) {
  const meta = ACTION_META[accion] ?? { label: accion, tone: 'neutral' as const };
  return (
    <span
      title={accion}
      className={`inline-block max-w-full truncate rounded-full px-2 py-0.5 align-middle text-xs font-semibold ring-1 ${TONE_CLASSES[meta.tone]}`}
    >
      {meta.label}
    </span>
  );
}

function roleLabel(rol: string | null): string {
  if (rol === null) return '—';
  const parsed = RolSchema.safeParse(rol);
  return parsed.success ? ROLE_LABELS[parsed.data] : rol;
}

/** Convierte un `input[type=date]` (YYYY-MM-DD) en el instante UTC de inicio o fin de ese día. */
function dayToUtc(day: string, end: boolean): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  return `${day}T${end ? '23:59:59.999' : '00:00:00.000'}Z`;
}

function Timestamp({ iso }: { iso: string }) {
  const { utc, local } = formatUtcInstant(iso);
  return (
    <time dateTime={iso} title={`Hora local: ${local}`} className="block">
      <span className="block font-mono text-xs text-slate-900">{utc}</span>
      <span className="block text-xs text-slate-500">{local}</span>
    </time>
  );
}

function JsonBlock({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</h3>
      {value === null || value === undefined ? (
        <p className="mt-1 text-sm text-slate-400">Sin datos</p>
      ) : (
        <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{JSON.stringify(value, null, 2)}</pre>
      )}
    </div>
  );
}

function AuditDetailModal({ entry, onClose }: { entry: AuditEntry; onClose: () => void }) {
  return (
    <Modal
      title="Detalle del registro de auditoría"
      description="Registro inmutable: no puede modificarse ni eliminarse."
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Cerrar
        </Button>
      }
    >
      <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-slate-500">Fecha y hora</dt>
          <dd>
            <Timestamp iso={entry.fechaHora} />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Acción</dt>
          <dd>
            <ActionBadge accion={entry.accion} /> <code className="ml-1 text-xs text-slate-500">{entry.accion}</code>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Actor</dt>
          <dd className="break-all">
            {entry.actorEmail ?? 'Sistema'} · {roleLabel(entry.actorRol)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Entidad afectada</dt>
          <dd className="break-all">
            {entry.entidadAfectada}
            {entry.entidadId !== null && <code className="block text-xs text-slate-500">{entry.entidadId}</code>}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs text-slate-500">Motivo</dt>
          <dd>{entry.motivo ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Petición</dt>
          <dd className="break-all font-mono text-xs">{entry.requestId ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">IP de origen</dt>
          <dd className="font-mono text-xs">{entry.ipOrigen ?? '—'}</dd>
        </div>
      </dl>
      <div className="mt-4 space-y-3">
        <JsonBlock label="Valor anterior" value={entry.valorAnterior} />
        <JsonBlock label="Valor nuevo" value={entry.valorNuevo} />
      </div>
    </Modal>
  );
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'loaded'; data: AuditListResponse }
  | { kind: 'failed'; error: ApiClientError };

/** Registro de auditoría de solo lectura (FR-75, RB-28): sin acciones de edición ni borrado. */
export default function AuditLogPage() {
  const [accion, setAccion] = useState('');
  const [entidad, setEntidad] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<AuditEntry | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const rangeInvalid = desde !== '' && hasta !== '' && desde > hasta;

  const load = useCallback(async () => {
    if (rangeInvalid) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    try {
      const desdeUtc = dayToUtc(desde, false);
      const hastaUtc = dayToUtc(hasta, true);
      const data = await listAudit(
        {
          page,
          pageSize: PAGE_SIZE,
          ...(accion ? { accion } : {}),
          ...(entidad ? { entidadAfectada: entidad } : {}),
          ...(desdeUtc ? { desde: desdeUtc } : {}),
          ...(hastaUtc ? { hasta: hastaUtc } : {}),
        },
        controller.signal,
      );
      if (!controller.signal.aborted) setState({ kind: 'loaded', data });
    } catch (error) {
      if (!controller.signal.aborted) setState({ kind: 'failed', error: toClientError(error) });
    } finally {
      if (!controller.signal.aborted) setRefreshing(false);
    }
  }, [page, accion, entidad, desde, hasta, rangeInvalid]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const changeFilter = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setPage(1);
  };
  const closeDetail = useCallback(() => setSelected(null), []);
  const filtersActive = accion !== '' || entidad !== '' || desde !== '' || hasta !== '';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Auditoría</h1>
          <p className="mt-1 text-sm text-slate-600">Registro inmutable (solo lectura) de accesos, cambios de usuarios y denegaciones. Horas en UTC.</p>
        </div>
        <Button variant="secondary" onClick={() => void load()} busy={refreshing} busyLabel="Actualizando…">
          Actualizar
        </Button>
      </div>

      <section aria-label="Filtros" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Acción</span>
          <select value={accion} onChange={(e) => changeFilter(setAccion)(e.target.value)} className={INPUT_CLASS}>
            <option value="">Todas las acciones</option>
            {Object.entries(ACTION_META).map(([value, meta]) => (
              <option key={value} value={value}>
                {meta.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Entidad afectada</span>
          <select value={entidad} onChange={(e) => changeFilter(setEntidad)(e.target.value)} className={INPUT_CLASS}>
            <option value="">Todas las entidades</option>
            {ENTITY_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Desde (UTC)</span>
          <input type="date" value={desde} onChange={(e) => changeFilter(setDesde)(e.target.value)} className={INPUT_CLASS} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">Hasta (UTC)</span>
          <input type="date" value={hasta} onChange={(e) => changeFilter(setHasta)(e.target.value)} className={INPUT_CLASS} />
        </label>
        {rangeInvalid && (
          <p role="alert" className="text-xs text-red-600 sm:col-span-2 lg:col-span-4">
            La fecha «desde» no puede ser posterior a «hasta».
          </p>
        )}
      </section>

      {state.kind === 'loading' && <TableSkeleton rows={8} />}

      {state.kind === 'failed' && (
        <Alert
          tone="error"
          title="No se pudo cargar el registro de auditoría"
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
          title={filtersActive ? 'No hay eventos que coincidan con los filtros' : 'Todavía no hay eventos registrados'}
          {...(filtersActive ? { description: 'Amplíe el rango de fechas o elimine algún filtro.' } : {})}
        />
      )}

      {state.kind === 'loaded' && state.data.items.length > 0 && (
        <div aria-busy={refreshing} className={refreshing ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm xl:block">
            <table className="w-full table-fixed divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="w-[170px] px-3 py-3">Fecha y hora</th>
                  <th scope="col" className="w-[195px] px-3 py-3">Actor</th>
                  <th scope="col" className="w-[195px] px-3 py-3">Acción</th>
                  <th scope="col" className="w-[160px] px-3 py-3">Entidad</th>
                  <th scope="col" className="px-3 py-3">Motivo</th>
                  <th scope="col" className="w-[116px] whitespace-nowrap px-3 py-3 text-right">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.data.items.map((entry) => (
                  <tr key={entry.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-3">
                      <Timestamp iso={entry.fechaHora} />
                    </td>
                    <td className="px-3 py-3">
                      <p className="truncate text-slate-900" title={entry.actorEmail ?? 'Sistema'}>
                        {entry.actorEmail ?? 'Sistema'}
                      </p>
                      <p className="text-xs text-slate-500">{roleLabel(entry.actorRol)}</p>
                    </td>
                    <td className="px-3 py-3">
                      <div className="max-w-full overflow-hidden">
                        <ActionBadge accion={entry.accion} />
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <p className="truncate text-slate-900" title={entry.entidadAfectada}>
                        {entry.entidadAfectada}
                      </p>
                      {entry.entidadId !== null && (
                        <p className="truncate font-mono text-xs text-slate-500" title={entry.entidadId}>
                          {entry.entidadId}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-600">
                      <p className="line-clamp-2 break-words" title={entry.motivo ?? undefined}>
                        {entry.motivo ?? '—'}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <Button variant="secondary" onClick={() => setSelected(entry)} className="whitespace-nowrap px-3 py-1.5 text-xs">
                        Ver detalle
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 xl:hidden">
            {state.data.items.map((entry) => (
              <li key={entry.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <ActionBadge accion={entry.accion} />
                  <span className="text-right">
                    <Timestamp iso={entry.fechaHora} />
                  </span>
                </div>
                <p className="mt-2 break-all text-sm text-slate-900">
                  {entry.actorEmail ?? 'Sistema'} <span className="text-xs text-slate-500">· {roleLabel(entry.actorRol)}</span>
                </p>
                <p className="text-xs text-slate-500">
                  {entry.entidadAfectada}
                  {entry.motivo !== null && <> · {entry.motivo}</>}
                </p>
                <Button variant="secondary" onClick={() => setSelected(entry)} className="mt-3 w-full px-3 py-1.5 text-xs">
                  Ver detalle
                </Button>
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

      {selected !== null && <AuditDetailModal entry={selected} onClose={closeDetail} />}
    </div>
  );
}
