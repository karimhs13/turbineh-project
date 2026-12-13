import { useState, type FormEvent } from 'react';
import type { TramoAnualPublic } from '../../../shared/schemas/plans';
import {
  CreatePriceProposalRequestSchema,
  type OrigenPropuesta,
  type PriceProposalPublic,
  type SubscriptionDetail,
  type TierEvaluation,
} from '../../../shared/schemas/subscriptions';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { approvePriceProposal, createPriceProposal, rejectPriceProposal } from '../../api/subscriptions';
import { Alert, Button, Field, INPUT_CLASS, Modal } from '../../components/ui';
import { todayBusinessDate } from '../clients/clientUi';
import { centsToInput, DiffAmount, money, MONEY_INPUT_HINT, ORIGEN_PROPUESTA_LABELS, parseMoneyInput, RetroBadge } from './subscriptionUi';

/** Resumen compacto de una propuesta para los modales de evaluación. */
function ProposalSummary({ proposal }: { proposal: PriceProposalPublic }) {
  return (
    <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-sm">
      <div className="col-span-2">
        <dt className="text-xs text-slate-500">Suscripción</dt>
        <dd className="font-medium text-slate-900">
          {proposal.clienteNombre} · {proposal.planNombre}
        </dd>
      </div>
      <div>
        <dt className="text-xs text-slate-500">Tarifa actual</dt>
        <dd className="tabular-nums">{money(proposal.importeAnteriorCents, proposal.divisa)}</dd>
      </div>
      <div>
        <dt className="text-xs text-slate-500">Tarifa propuesta</dt>
        <dd className="tabular-nums font-semibold">{money(proposal.importePropuestoCents, proposal.divisa)}</dd>
      </div>
      <div>
        <dt className="text-xs text-slate-500">Diferencia mensual</dt>
        <dd>
          <DiffAmount value={proposal.diferenciaCents} currency={proposal.divisa} />
        </dd>
      </div>
      <div>
        <dt className="text-xs text-slate-500">Vigencia</dt>
        <dd>{proposal.fechaVigenciaAplicacion}</dd>
      </div>
      <div className="col-span-2">
        <dt className="text-xs text-slate-500">Solicitada por</dt>
        <dd>
          {proposal.solicitadoPor.nombre} ({proposal.solicitadoPor.email})
        </dd>
      </div>
    </dl>
  );
}

/** `true` si RB-07 impide que `userId` apruebe la propuesta (el servidor lo refuerza con 403). */
export function isSelfApprovalBlocked(proposal: PriceProposalPublic, userId: string | undefined): boolean {
  return proposal.requiereAprobadorIndependiente && proposal.solicitadoPor.id === userId;
}

/** Aprobación con confirmación explícita (FR-42) y confirmación de regularización manual si es retroactiva (RB-33). */
export function ApproveProposalModal({ proposal, onClose, onDone }: { proposal: PriceProposalPublic; onClose: () => void; onDone: () => void }) {
  const [comentarios, setComentarios] = useState('');
  const [confirmRegularizacion, setConfirmRegularizacion] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const retro = proposal.requiereRegularizacion;
  const commentMissing = retro && comentarios.trim().length < 5;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await approvePriceProposal(proposal.id, {
        ...(comentarios.trim() ? { comentariosEvaluacion: comentarios.trim() } : {}),
        confirmarRegularizacionManual: confirmRegularizacion,
      });
      onDone();
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Aprobar propuesta de ajuste"
      description="La aprobación cierra el tramo vigente del histórico y aplica la nueva tarifa desde la fecha de vigencia."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="approve-proposal" busy={submitting} busyLabel="Procesando…" disabled={!confirmed || (retro && (!confirmRegularizacion || commentMissing))}>
            Aprobar propuesta
          </Button>
        </>
      }
    >
      <form id="approve-proposal" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert tone="error" requestId={error.requestId}>
            {error.message}
          </Alert>
        )}
        <ProposalSummary proposal={proposal} />
        {retro && (
          <Alert tone="warning" title="Corrección retroactiva (RB-33)">
            <RetroBadge /> La vigencia es anterior a hoy. Nunca se generarán facturas ni cobros retroactivos automáticos: la diferencia debe regularizarse manualmente.
          </Alert>
        )}
        <Field label={retro ? 'Plan de regularización manual (obligatorio, mínimo 5 caracteres)' : 'Comentarios (opcional)'}>
          {(p) => <textarea {...p} rows={3} value={comentarios} onChange={(e) => setComentarios(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        {retro && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={confirmRegularizacion} onChange={(e) => setConfirmRegularizacion(e.target.checked)} className="mt-0.5" />
            Confirmo que la regularización de la diferencia se gestionará manualmente.
          </label>
        )}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
          Confirmo la aprobación de esta propuesta de ajuste de tarifa.
        </label>
      </form>
    </Modal>
  );
}

export function RejectProposalModal({ proposal, onClose, onDone }: { proposal: PriceProposalPublic; onClose: () => void; onDone: () => void }) {
  const [comentarios, setComentarios] = useState('');
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await rejectPriceProposal(proposal.id, comentarios.trim());
      onDone();
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Rechazar propuesta de ajuste"
      description="La tarifa y el histórico de la suscripción no cambian."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="reject-proposal" variant="danger" busy={submitting} busyLabel="Procesando…" disabled={comentarios.trim().length < 5}>
            Rechazar propuesta
          </Button>
        </>
      }
    >
      <form id="reject-proposal" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert tone="error" requestId={error.requestId}>
            {error.message}
          </Alert>
        )}
        <ProposalSummary proposal={proposal} />
        <Field label="Motivo del rechazo (obligatorio, mínimo 5 caracteres)">
          {(p) => <textarea {...p} rows={3} value={comentarios} onChange={(e) => setComentarios(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}

/** Creación de una `PropuestaAjuste` (FR-07, FR-48, FR-89): nunca cambia la tarifa hasta su aprobación (A-11). */
export function CreateProposalModal({
  subscription,
  tiers,
  evaluation,
  onClose,
  onDone,
}: {
  subscription: SubscriptionDetail;
  tiers: TramoAnualPublic[];
  evaluation: TierEvaluation | null;
  onClose: () => void;
  onDone: (proposal: PriceProposalPublic) => void;
}) {
  const suggested = evaluation?.tramoSugerido ?? null;
  const [origen, setOrigen] = useState<OrigenPropuesta>(evaluation !== null && tiers.length > 0 ? 'REVISION_TRAMO_ANUAL' : 'AJUSTE_MANUAL');
  const [tramoId, setTramoId] = useState(suggested?.id ?? '');
  const [importe, setImporte] = useState(centsToInput(suggested?.tarifaAplicableCents ?? subscription.tarifaAcordadaCents));
  const [vigencia, setVigencia] = useState(todayBusinessDate());
  const [volumen, setVolumen] = useState(evaluation === null ? '' : centsToInput(evaluation.volumenFacturacionAnualCents));
  const [fuente, setFuente] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const importeCents = parseMoneyInput(importe);
  const isRetro = vigencia !== '' && vigencia < todayBusinessDate();

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const volumenCents = parseMoneyInput(volumen);
    const parsed = CreatePriceProposalRequestSchema.safeParse({
      origen,
      tramoPropuestoId: tramoId || null,
      importePropuestoCents: importeCents ?? Number.NaN,
      fechaVigenciaAplicacion: vigencia,
      volumenFacturacionAnualCents: volumenCents,
      fuenteFacturacion: fuente.trim() || null,
      motivo,
    });
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) errors[issue.path.join('.')] ??= issue.message;
      if (importeCents === null) errors['importePropuestoCents'] = 'Indique un importe válido con hasta 2 decimales.';
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    setError(null);
    try {
      onDone(await createPriceProposal(subscription.id, parsed.data));
    } catch (caught) {
      const apiError = toClientError(caught);
      setError(apiError);
      setFieldErrors(fieldErrorsFrom(apiError));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Crear propuesta de ajuste"
      description="La tarifa vigente no cambia hasta que un Administrador apruebe la propuesta."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="create-proposal" busy={submitting} busyLabel="Procesando…">
            Crear propuesta
          </Button>
        </>
      }
    >
      <form id="create-proposal" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert tone="error" requestId={error.requestId}>
            {error.message}
          </Alert>
        )}
        <p className="text-sm text-slate-600">
          Tarifa vigente: <strong>{money(subscription.tarifaAcordadaCents, subscription.divisa)}</strong>
          {subscription.tramoNombre ? ` (${subscription.tramoNombre})` : ''}
        </p>
        <Field label="Origen" error={fieldErrors['origen']}>
          {(p) => (
            <select {...p} value={origen} onChange={(e) => setOrigen(e.target.value as OrigenPropuesta)} className={INPUT_CLASS}>
              {(Object.keys(ORIGEN_PROPUESTA_LABELS) as OrigenPropuesta[]).map((o) => (
                <option key={o} value={o}>
                  {ORIGEN_PROPUESTA_LABELS[o]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {tiers.length > 0 && (
          <Field label="Tramo propuesto" error={fieldErrors['tramoPropuestoId']}>
            {(p) => (
              <select
                {...p}
                value={tramoId}
                onChange={(e) => {
                  setTramoId(e.target.value);
                  const tier = tiers.find((t) => t.id === e.target.value);
                  if (tier !== undefined) setImporte(centsToInput(tier.tarifaAplicableCents));
                }}
                className={INPUT_CLASS}
              >
                <option value="">Mantener tramo actual</option>
                {tiers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre} — {money(t.tarifaAplicableCents, subscription.divisa)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nueva tarifa mensual" error={fieldErrors['importePropuestoCents']} hint={MONEY_INPUT_HINT}>
            {(p) => <input {...p} inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <Field label="Fecha de vigencia" error={fieldErrors['fechaVigenciaAplicacion']}>
            {(p) => <input {...p} type="date" value={vigencia} onChange={(e) => setVigencia(e.target.value)} className={INPUT_CLASS} />}
          </Field>
        </div>
        {importeCents !== null && (
          <p className="text-sm text-slate-600">
            Diferencia mensual: <DiffAmount value={importeCents - subscription.tarifaAcordadaCents} currency={subscription.divisa} />
          </p>
        )}
        {isRetro && (
          <Alert tone="warning">
            <RetroBadge /> La vigencia es anterior a hoy: requerirá confirmación de regularización manual al aprobar y nunca generará facturas retroactivas automáticas (FR-89).
          </Alert>
        )}
        {origen === 'REVISION_TRAMO_ANUAL' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Volumen anual verificado" error={fieldErrors['volumenFacturacionAnualCents']} hint={MONEY_INPUT_HINT}>
              {(p) => <input {...p} inputMode="decimal" value={volumen} onChange={(e) => setVolumen(e.target.value)} className={INPUT_CLASS} />}
            </Field>
            <Field label="Fuente de facturación" error={fieldErrors['fuenteFacturacion']}>
              {(p) => <input {...p} value={fuente} onChange={(e) => setFuente(e.target.value)} className={INPUT_CLASS} placeholder="Cuentas anuales verificadas…" />}
            </Field>
          </div>
        )}
        <Field label="Motivo (obligatorio, mínimo 5 caracteres)" error={fieldErrors['motivo']}>
          {(p) => <textarea {...p} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}
