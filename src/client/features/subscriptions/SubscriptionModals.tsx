import { useState, type FormEvent, type ReactNode } from 'react';
import type { SubscriptionDetail } from '../../../shared/schemas/subscriptions';
import { toClientError, type ApiClientError } from '../../api/client';
import { transitionSubscription } from '../../api/subscriptions';
import { Alert, Button, Field, INPUT_CLASS, Modal } from '../../components/ui';
import { todayBusinessDate } from '../clients/clientUi';

export type TransitionKind = 'activate' | 'pause' | 'resume' | 'cancel' | 'finalize';

interface Props {
  subscription: SubscriptionDetail;
  onClose: () => void;
  onDone: (updated: SubscriptionDetail) => void;
  onReload: () => void;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Estructura común de los modales de transición: errores, botón de recarga ante 409 y envío único. */
function TransitionModal({
  title,
  description,
  confirmLabel,
  danger = false,
  canSubmit,
  submit,
  onClose,
  onDone,
  onReload,
  children,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  canSubmit: boolean;
  submit: () => Promise<SubscriptionDetail>;
  onClose: () => void;
  onDone: (updated: SubscriptionDetail) => void;
  onReload: () => void;
  children: ReactNode;
}) {
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const formId = `transition-${title.replace(/\s+/g, '-').toLowerCase()}`;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      onDone(await submit());
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={title}
      description={description}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} variant={danger ? 'danger' : 'primary'} busy={submitting} busyLabel="Procesando…" disabled={!canSubmit}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert
            tone={error.code === 'CONFLICT' ? 'warning' : 'error'}
            requestId={error.requestId}
            action={
              error.code === 'CONFLICT' ? (
                <Button variant="secondary" onClick={onReload} className="shrink-0">
                  Recargar ficha
                </Button>
              ) : undefined
            }
          >
            {error.message}
          </Alert>
        )}
        {children}
      </form>
    </Modal>
  );
}

export function ActivateModal({ subscription, onClose, onDone, onReload }: Props) {
  const isFuture = subscription.fechaInicio > todayBusinessDate();
  const [adelantar, setAdelantar] = useState(false);
  const [motivo, setMotivo] = useState('');
  const readiness = subscription.cliente.billingReadiness;
  return (
    <TransitionModal
      title="Activar suscripción"
      description="La suscripción pasará a Activa y entrará en la facturación recurrente desde su fecha de inicio."
      confirmLabel="Activar"
      canSubmit={readiness.puedeFacturarRecurrente && (!isFuture || adelantar)}
      submit={() =>
        transitionSubscription(subscription.id, {
          action: 'activate',
          body: { version: subscription.version, adelantarFechaInicio: adelantar, ...(motivo.trim() ? { motivo: motivo.trim() } : {}) },
        })
      }
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
    >
      {!readiness.puedeFacturarRecurrente && (
        <Alert tone="warning" title="El cliente no cumple los requisitos para activar (RB-04)">
          <ul className="list-disc pl-5">
            {readiness.bloqueos.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </Alert>
      )}
      {isFuture && (
        <div className="space-y-2">
          <Alert tone="info">La fecha de inicio ({subscription.fechaInicio}) es futura (FR-53).</Alert>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={adelantar} onChange={(e) => setAdelantar(e.target.checked)} className="mt-0.5" />
            Adelantar la fecha de inicio a hoy ({todayBusinessDate()}) y recalcular el prorrateo.
          </label>
        </div>
      )}
      <Field label="Motivo (opcional)">{(p) => <input {...p} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}</Field>
    </TransitionModal>
  );
}

export function PauseModal({ subscription, onClose, onDone, onReload }: Props) {
  const today = todayBusinessDate();
  const [inicio, setInicio] = useState(today < subscription.fechaInicio ? subscription.fechaInicio : today);
  const [reactivacion, setReactivacion] = useState(addDays(today < subscription.fechaInicio ? subscription.fechaInicio : today, 30));
  const [motivo, setMotivo] = useState('');
  const datesOk = reactivacion > inicio && inicio >= subscription.fechaInicio;
  return (
    <TransitionModal
      title="Pausar suscripción"
      description="Durante la pausa no se generan mensualidades. Al llegar la fecha prevista recibirá un aviso, pero la reanudación siempre es manual (FR-54)."
      confirmLabel="Pausar"
      canSubmit={datesOk && motivo.trim().length >= 5}
      submit={() =>
        transitionSubscription(subscription.id, {
          action: 'pause',
          body: { version: subscription.version, fechaPausaInicio: inicio, fechaReactivacionPrevista: reactivacion, motivo: motivo.trim() },
        })
      }
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Inicio de la pausa">{(p) => <input {...p} type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} className={INPUT_CLASS} />}</Field>
        <Field label="Reactivación prevista" error={reactivacion <= inicio ? 'Debe ser posterior al inicio de la pausa.' : undefined}>
          {(p) => <input {...p} type="date" value={reactivacion} onChange={(e) => setReactivacion(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </div>
      {inicio < subscription.fechaInicio && <p className="text-xs text-red-600">La pausa no puede empezar antes del inicio de la suscripción.</p>}
      <Field label="Motivo (obligatorio, mínimo 5 caracteres)">
        {(p) => <textarea {...p} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
      </Field>
    </TransitionModal>
  );
}

export function ResumeModal({ subscription, onClose, onDone, onReload }: Props) {
  const [motivo, setMotivo] = useState('');
  const readiness = subscription.cliente.billingReadiness;
  return (
    <TransitionModal
      title="Reanudar suscripción"
      description="La suscripción volverá a estar Activa y elegible para la facturación recurrente."
      confirmLabel="Reanudar"
      canSubmit={readiness.puedeFacturarRecurrente}
      submit={() =>
        transitionSubscription(subscription.id, { action: 'resume', body: { version: subscription.version, ...(motivo.trim() ? { motivo: motivo.trim() } : {}) } })
      }
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
    >
      {!readiness.puedeFacturarRecurrente && (
        <Alert tone="warning" title="El cliente no cumple los requisitos para facturar (RB-04)">
          {readiness.bloqueos.join(' ')}
        </Alert>
      )}
      <Field label="Motivo (opcional)">{(p) => <input {...p} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}</Field>
    </TransitionModal>
  );
}

export function CancelModal({ subscription, onClose, onDone, onReload }: Props) {
  const [fecha, setFecha] = useState(todayBusinessDate());
  const [motivo, setMotivo] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const dateOk = subscription.estado === 'PENDIENTE' || fecha >= subscription.fechaInicio;
  return (
    <TransitionModal
      title="Cancelar suscripción"
      description="Operación irreversible: la suscripción dejará de generar mensualidades."
      confirmLabel="Cancelar suscripción"
      danger
      canSubmit={confirmed && dateOk && motivo.trim().length >= 5}
      submit={() =>
        transitionSubscription(subscription.id, { action: 'cancel', body: { version: subscription.version, fechaBajaEfectiva: fecha, motivo: motivo.trim() } })
      }
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
    >
      <Alert tone="warning" title="El recobro pendiente se mantiene (RB-06, RB-18)">
        La baja no perdona la deuda previa: las facturas y cobros pendientes seguirán su seguimiento habitual.
      </Alert>
      <Field label="Fecha de baja efectiva" error={dateOk ? undefined : 'No puede ser anterior al inicio de la suscripción.'}>
        {(p) => <input {...p} type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={INPUT_CLASS} />}
      </Field>
      <Field label="Motivo de la baja (obligatorio, mínimo 5 caracteres)">
        {(p) => <textarea {...p} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
        Entiendo que la cancelación es irreversible.
      </label>
    </TransitionModal>
  );
}

export function FinalizeModal({ subscription, onClose, onDone, onReload }: Props) {
  const [fecha, setFecha] = useState(todayBusinessDate());
  const [motivo, setMotivo] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const dateOk = fecha >= subscription.fechaInicio;
  return (
    <TransitionModal
      title="Finalizar suscripción"
      description="Estado terminal administrativo e irreversible (solo Administración)."
      confirmLabel="Finalizar"
      danger
      canSubmit={confirmed && dateOk && motivo.trim().length >= 5}
      submit={() => transitionSubscription(subscription.id, { action: 'finalize', body: { version: subscription.version, fechaFin: fecha, motivo: motivo.trim() } })}
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
    >
      <Field label="Fecha de fin" error={dateOk ? undefined : 'No puede ser anterior al inicio de la suscripción.'}>
        {(p) => <input {...p} type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={INPUT_CLASS} />}
      </Field>
      <Field label="Motivo (obligatorio, mínimo 5 caracteres)">
        {(p) => <textarea {...p} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
        Entiendo que la finalización es irreversible.
      </label>
    </TransitionModal>
  );
}
