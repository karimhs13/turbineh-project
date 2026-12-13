import { useEffect, useState, type FormEvent } from 'react';
import { allowedTargetStates, getClientStateTransition } from '../../../domain/clients/client-state';
import type { ClientDetail, EstadoCliente } from '../../../shared/schemas/clients';
import type { DelegationCandidate } from '../../../shared/schemas/delegations';
import { toClientError, type ApiClientError } from '../../api/client';
import { assignClient, changeClientState, listDelegationCandidates } from '../../api/clients';
import { Alert, Button, Field, INPUT_CLASS, Modal } from '../../components/ui';
import { ClientStateBadge, ESTADO_CLIENTE_LABELS } from './clientUi';

/** Cambio de estado con confirmación explícita, motivo y guardas visibles (FR-31, FR-32, FR-81). */
export function ChangeStateModal({
  client,
  canUpdateAll,
  onClose,
  onDone,
  onReload,
}: {
  client: ClientDetail;
  canUpdateAll: boolean;
  onClose: () => void;
  onDone: (updated: ClientDetail) => void;
  onReload: () => void;
}) {
  const targets = allowedTargetStates(client.estado).filter((to) => canUpdateAll || !getClientStateTransition(client.estado, to)?.requiresAdmin);
  const [estado, setEstado] = useState<EstadoCliente | ''>(targets[0] ?? '');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const rule = estado === '' ? null : getClientStateTransition(client.estado, estado);
  const needsReadiness = rule?.requiresBillingReadiness === true && !client.billingReadiness.puedeActivarse;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (estado === '' || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      onDone(await changeClientState(client.id, { estado, ...(motivo.trim() ? { motivo: motivo.trim() } : {}), version: client.version }));
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Cambiar estado del cliente"
      description={`Estado actual: ${ESTADO_CLIENTE_LABELS[client.estado]}.`}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="state-form" busy={submitting} busyLabel="Aplicando…" disabled={estado === '' || needsReadiness}>
            Confirmar cambio
          </Button>
        </>
      }
    >
      <form id="state-form" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert
            tone="error"
            requestId={error.requestId}
            action={
              error.code === 'CONFLICT' ? (
                <Button variant="secondary" onClick={onReload} className="shrink-0">
                  Recargar
                </Button>
              ) : undefined
            }
          >
            {error.message}
          </Alert>
        )}
        {targets.length === 0 ? (
          <p className="text-sm text-slate-600">No hay transiciones disponibles para su rol desde este estado.</p>
        ) : (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700">Nuevo estado</legend>
            {targets.map((to) => (
              <label key={to} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                <input type="radio" name="estado" value={to} checked={estado === to} onChange={() => setEstado(to)} />
                <ClientStateBadge estado={to} />
                {getClientStateTransition(client.estado, to)?.requiresAdmin && <span className="text-xs text-slate-500">(administración)</span>}
              </label>
            ))}
          </fieldset>
        )}
        {needsReadiness && (
          <Alert tone="warning" title="No se puede activar todavía">
            <ul className="list-disc pl-5">
              {client.billingReadiness.bloqueos
                .filter((b) => !b.startsWith('Facturación recurrente'))
                .map((b) => (
                  <li key={b}>{b}</li>
                ))}
            </ul>
          </Alert>
        )}
        {rule?.requiresMotivo && (
          <Field label="Motivo (obligatorio, mínimo 5 caracteres)">
            {(p) => <textarea {...p} rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
          </Field>
        )}
      </form>
    </Modal>
  );
}

/** Asignación / reasignación de la cartera principal (solo Administración, FR-03). */
export function ReassignModal({
  client,
  onClose,
  onDone,
  onReload,
}: {
  client: ClientDetail;
  onClose: () => void;
  onDone: (updated: ClientDetail) => void;
  onReload: () => void;
}) {
  const [users, setUsers] = useState<DelegationCandidate[]>([]);
  const [usuarioId, setUsuarioId] = useState(client.asignacion?.usuario.id ?? '');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    listDelegationCandidates()
      .then(setUsers)
      .catch((caught: unknown) => setError(toClientError(caught)));
  }, []);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || motivo.trim().length < 5) return;
    setSubmitting(true);
    setError(null);
    try {
      onDone(await assignClient(client.id, { usuarioId: usuarioId === '' ? null : usuarioId, motivo: motivo.trim(), version: client.version }));
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Reasignar cartera"
      description={`Responsable actual: ${client.asignacion?.usuario.nombre ?? 'sin asignar'}.`}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="assign-form" busy={submitting} busyLabel="Guardando…" disabled={motivo.trim().length < 5}>
            Guardar asignación
          </Button>
        </>
      }
    >
      <form id="assign-form" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert tone="error" requestId={error.requestId} action={error.code === 'CONFLICT' ? <Button variant="secondary" onClick={onReload}>Recargar</Button> : undefined}>
            {error.message}
          </Alert>
        )}
        <Field label="Nuevo responsable">
          {(p) => (
            <select {...p} value={usuarioId} onChange={(e) => setUsuarioId(e.target.value)} className={INPUT_CLASS}>
              <option value="">Sin asignar</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre} ({u.email})
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Motivo (mínimo 5 caracteres)">
          {(p) => <input {...p} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}
