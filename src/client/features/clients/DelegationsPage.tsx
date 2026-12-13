import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { ClientSummary } from '../../../shared/schemas/clients';
import {
  CreateDelegationRequestSchema,
  EstadoDelegacionSchema,
  type DelegationCandidate,
  type DelegationPublic,
  type DelegationsListResponse,
} from '../../../shared/schemas/delegations';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { createDelegation, listDelegationCandidates, listDelegations, revokeDelegation } from '../../api/clients';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, EmptyState, Field, INPUT_CLASS, Modal, Pagination, TableSkeleton } from '../../components/ui';
import ClientPicker from './ClientPicker';
import { DelegationStateBadge, ESTADO_DELEGACION_LABELS, formatBusinessDate, todayBusinessDate } from './clientUi';

const PAGE_SIZE = 10;
type LoadState = { kind: 'loading' } | { kind: 'loaded'; data: DelegationsListResponse } | { kind: 'failed'; error: ApiClientError };

function issuesToErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

/** Alta de delegación temporal (FR-73): el LECTOR solo puede ceder su propia cartera. */
function CreateDelegationModal({ onClose, onCreated }: { onClose: () => void; onCreated: (d: DelegationPublic) => void }) {
  const { user, hasPermission } = useAuth();
  const manageAll = hasPermission('delegations.manage_all');
  const [candidates, setCandidates] = useState<DelegationCandidate[]>([]);
  const [cedente, setCedente] = useState(user?.id ?? '');
  const [receptor, setReceptor] = useState('');
  const [alcance, setAlcance] = useState<'cartera' | 'cliente'>('cartera');
  const [cliente, setCliente] = useState<ClientSummary | null>(null);
  const [fechaInicio, setFechaInicio] = useState(todayBusinessDate());
  const [fechaFin, setFechaFin] = useState('');
  const [motivo, setMotivo] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    listDelegationCandidates()
      .then(setCandidates)
      .catch((caught: unknown) => setError(toClientError(caught)));
  }, []);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    const parsed = CreateDelegationRequestSchema.safeParse({
      cedenteUsuarioId: cedente,
      receptorUsuarioId: receptor,
      clienteId: alcance === 'cliente' ? (cliente?.id ?? '') : null,
      fechaInicio,
      fechaFin,
      motivo,
    });
    if (!parsed.success) {
      setFieldErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      onCreated(await createDelegation(parsed.data));
    } catch (caught) {
      const clientError = toClientError(caught);
      setError(clientError);
      setFieldErrors(fieldErrorsFrom(clientError));
      setSubmitting(false);
    }
  };

  const cedenteNombre = candidates.find((c) => c.id === cedente)?.nombre ?? user?.nombre ?? '';

  return (
    <Modal
      title="Nueva delegación temporal"
      description="El receptor podrá trabajar con la cartera cedida durante el periodo indicado (ambos días incluidos). Al finalizar, el acceso se revierte automáticamente."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="delegation-form" busy={submitting} busyLabel="Creando…">
            Crear delegación
          </Button>
        </>
      }
    >
      <form id="delegation-form" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <Field label="Usuario que cede la cartera" error={fieldErrors['cedenteUsuarioId']}>
          {(p) =>
            manageAll ? (
              <select
                {...p}
                value={cedente}
                onChange={(e) => {
                  setCedente(e.target.value);
                  setCliente(null);
                }}
                className={INPUT_CLASS}
              >
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} ({c.email})
                  </option>
                ))}
              </select>
            ) : (
              <input {...p} value={cedenteNombre} disabled className={INPUT_CLASS} />
            )
          }
        </Field>
        <Field label="Usuario receptor" error={fieldErrors['receptorUsuarioId']}>
          {(p) => (
            <select {...p} value={receptor} onChange={(e) => setReceptor(e.target.value)} className={INPUT_CLASS}>
              <option value="">Seleccione un usuario…</option>
              {candidates
                .filter((c) => c.id !== cedente)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} ({c.email})
                  </option>
                ))}
            </select>
          )}
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700">Alcance</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={alcance === 'cartera'} onChange={() => setAlcance('cartera')} /> Toda la cartera del cedente
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" checked={alcance === 'cliente'} onChange={() => setAlcance('cliente')} /> Un cliente concreto
          </label>
        </fieldset>
        {alcance === 'cliente' && (
          <div>
            <ClientPicker label="Cliente de la cartera del cedente" value={cliente} onChange={setCliente} extraQuery={{ asignadoAUsuarioId: cedente }} />
            {fieldErrors['clienteId'] !== undefined && <p className="mt-1 text-xs text-red-600">Seleccione el cliente a delegar.</p>}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Fecha de inicio" error={fieldErrors['fechaInicio']}>
            {(p) => <input {...p} type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <Field label="Fecha de fin (incluida)" error={fieldErrors['fechaFin']}>
            {(p) => <input {...p} type="date" min={fechaInicio} value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} className={INPUT_CLASS} />}
          </Field>
        </div>
        <Field label="Motivo" error={fieldErrors['motivo']}>
          {(p) => <input {...p} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="p. ej. Cobertura de vacaciones" className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}

function RevokeModal({ delegation, onClose, onRevoked }: { delegation: DelegationPublic; onClose: () => void; onRevoked: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || motivo.trim().length < 5) return;
    setSubmitting(true);
    setError(null);
    try {
      await revokeDelegation(delegation.id, motivo.trim());
      onRevoked();
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };
  return (
    <Modal
      title="Revocar delegación"
      description={`${delegation.receptor.nombre} perderá inmediatamente el acceso a ${delegation.cliente?.nombre ?? `la cartera de ${delegation.cedente.nombre}`}.`}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="revoke-form" variant="danger" busy={submitting} busyLabel="Revocando…" disabled={motivo.trim().length < 5}>
            Revocar
          </Button>
        </>
      }
    >
      <form id="revoke-form" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <Field label="Motivo de la revocación (mínimo 5 caracteres)">
          {(p) => <input {...p} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}

/** Delegaciones temporales de cartera (FR-73, RB-29) con estado efectivo calculado en servidor. */
export default function DelegationsPage() {
  const { user, hasPermission } = useAuth();
  const toast = useToast();
  const manageAll = hasPermission('delegations.manage_all');
  const canCreate = hasPermission('delegations.create_own');
  const [estado, setEstado] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [modal, setModal] = useState<{ kind: 'create' } | { kind: 'revoke'; delegation: DelegationPublic } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);
    try {
      const data = await listDelegations({ page, pageSize: PAGE_SIZE, estadoEfectivo: estado }, controller.signal);
      if (!controller.signal.aborted) setState({ kind: 'loaded', data });
    } catch (error) {
      if (!controller.signal.aborted) setState({ kind: 'failed', error: toClientError(error) });
    } finally {
      if (!controller.signal.aborted) setRefreshing(false);
    }
  }, [page, estado]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  useEffect(() => setPage(1), [estado]);

  const canRevoke = (d: DelegationPublic) => d.activa && (manageAll || d.cedente.id === user?.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link to="/clientes" className="text-sm text-brand-700 hover:underline">
            ← Volver a clientes
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Delegaciones temporales</h1>
          <p className="mt-1 text-sm text-slate-600">
            {manageAll ? 'Todas las delegaciones de cartera.' : 'Delegaciones que ha cedido o recibido.'} No se encadenan: una cartera recibida no puede volver a delegarse.
          </p>
        </div>
        {canCreate && <Button onClick={() => setModal({ kind: 'create' })}>Nueva delegación</Button>}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
        {['', ...EstadoDelegacionSchema.options].map((value) => (
          <button
            key={value || 'todas'}
            type="button"
            aria-pressed={estado === value}
            onClick={() => setEstado(value)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ring-1 ${
              estado === value ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
            }`}
          >
            {value === '' ? 'Todas' : ESTADO_DELEGACION_LABELS[value as keyof typeof ESTADO_DELEGACION_LABELS]}
          </button>
        ))}
      </div>

      {state.kind === 'loading' && <TableSkeleton />}
      {state.kind === 'failed' && (
        <Alert tone="error" title="No se pudieron cargar las delegaciones" requestId={state.error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {state.error.message}
        </Alert>
      )}
      {state.kind === 'loaded' && state.data.items.length === 0 && (
        <EmptyState title="No hay delegaciones con este filtro" description="Cree una delegación para cubrir ausencias o vacaciones." />
      )}
      {state.kind === 'loaded' && state.data.items.length > 0 && (
        <div aria-busy={refreshing} className={refreshing ? 'opacity-70' : ''}>
          <ul className="grid gap-3 md:grid-cols-2">
            {state.data.items.map((d) => (
              <li key={d.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm text-slate-900">
                    <span className="font-semibold">{d.cedente.nombre}</span> → <span className="font-semibold">{d.receptor.nombre}</span>
                  </p>
                  <DelegationStateBadge estado={d.estadoEfectivo} />
                </div>
                <dl className="mt-2 space-y-1 text-xs text-slate-600">
                  <div>
                    <dt className="inline font-medium">Alcance: </dt>
                    <dd className="inline">
                      {d.cliente === null ? (
                        'Toda la cartera'
                      ) : (
                        <Link to={`/clientes/${d.cliente.id}`} className="text-brand-700 hover:underline">
                          {d.cliente.nombre}
                        </Link>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline font-medium">Periodo: </dt>
                    <dd className="inline">
                      {formatBusinessDate(d.fechaInicio)} – {formatBusinessDate(d.fechaFin)} (UTC, ambos incluidos)
                    </dd>
                  </div>
                  <div>
                    <dt className="inline font-medium">Motivo: </dt>
                    <dd className="inline">{d.motivo}</dd>
                  </div>
                  {d.motivoFinalizacion !== null && (
                    <div>
                      <dt className="inline font-medium">Finalización: </dt>
                      <dd className="inline">{d.motivoFinalizacion}</dd>
                    </div>
                  )}
                </dl>
                {canRevoke(d) && (
                  <Button variant="secondary" onClick={() => setModal({ kind: 'revoke', delegation: d })} className="mt-3 px-3 py-1.5 text-xs text-red-700">
                    Revocar delegación
                  </Button>
                )}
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
        <CreateDelegationModal
          onClose={() => setModal(null)}
          onCreated={(d) => {
            setModal(null);
            toast.show(`Delegación creada: ${d.receptor.nombre} cubre ${d.cliente?.nombre ?? `la cartera de ${d.cedente.nombre}`}.`);
            void load();
          }}
        />
      )}
      {modal?.kind === 'revoke' && (
        <RevokeModal
          delegation={modal.delegation}
          onClose={() => setModal(null)}
          onRevoked={() => {
            setModal(null);
            toast.show('Delegación revocada. El acceso del receptor se ha retirado.');
            void load();
          }}
        />
      )}
    </div>
  );
}
