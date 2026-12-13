import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import type { DelegationCandidate } from '../../../shared/schemas/delegations';
import type { TramoAnualPublic } from '../../../shared/schemas/plans';
import type { EstrategiaProrrateo, PriceProposalPublic, SubscriptionDetail, TierEvaluation } from '../../../shared/schemas/subscriptions';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { listDelegationCandidates } from '../../api/clients';
import { evaluateTier, getSubscription, listPlans, updateSubscription } from '../../api/subscriptions';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, formatUtcInstant, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { ClientStateBadge, DelegatedBadge, formatBusinessDate } from '../clients/clientUi';
import { ApproveProposalModal, CreateProposalModal, isSelfApprovalBlocked, RejectProposalModal } from './ProposalModals';
import { ActivateModal, CancelModal, FinalizeModal, PauseModal, ResumeModal, type TransitionKind } from './SubscriptionModals';
import {
  Card,
  DiffAmount,
  ESTRATEGIA_LABELS,
  money,
  MONEY_INPUT_HINT,
  ORIGEN_PROPUESTA_LABELS,
  parseMoneyInput,
  ProposalStateBadge,
  RetroBadge,
  Row,
  SubscriptionStateBadge,
} from './subscriptionUi';

type ActiveModal =
  | { kind: TransitionKind }
  | { kind: 'proposal' }
  | { kind: 'approve'; proposal: PriceProposalPublic }
  | { kind: 'reject'; proposal: PriceProposalPublic }
  | null;

const TRANSITION_MESSAGES: Readonly<Record<TransitionKind, string>> = {
  activate: 'Suscripción activada.',
  pause: 'Suscripción pausada.',
  resume: 'Suscripción reanudada.',
  cancel: 'Suscripción cancelada. El recobro pendiente se mantiene.',
  finalize: 'Suscripción finalizada.',
};

/** Condiciones editables con concurrencia optimista (FR-74). */
function ConditionsForm({
  subscription,
  users,
  onSaved,
  onReload,
}: {
  subscription: SubscriptionDetail;
  users: DelegationCandidate[];
  onSaved: (s: SubscriptionDetail) => void;
  onReload: () => void;
}) {
  const [dias, setDias] = useState(subscription.condicionesPagoDias?.toString() ?? '');
  const [condiciones, setCondiciones] = useState(subscription.condicionesPago ?? '');
  const [enlace, setEnlace] = useState(subscription.enlaceContrato ?? '');
  const [responsableId, setResponsableId] = useState(subscription.responsable?.id ?? '');
  const [fechaInicio, setFechaInicio] = useState(subscription.fechaInicio);
  const [estrategia, setEstrategia] = useState<EstrategiaProrrateo>(subscription.prorrateo.estrategia);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const canEditStart = subscription.estado === 'PENDIENTE';
  const currentResponsableId = subscription.responsable?.id ?? '';

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      const updated = await updateSubscription(subscription.id, {
        version: subscription.version,
        condicionesPagoDias: dias.trim() === '' ? null : Number(dias),
        condicionesPago: condiciones.trim() || null,
        enlaceContrato: enlace.trim() || null,
        ...(responsableId !== currentResponsableId ? { responsableUsuarioId: responsableId || null } : {}),
        ...(canEditStart && fechaInicio !== subscription.fechaInicio ? { fechaInicio } : {}),
        ...(canEditStart && estrategia !== subscription.prorrateo.estrategia ? { estrategiaProrrateo: estrategia } : {}),
      });
      onSaved(updated);
    } catch (caught) {
      const apiError = toClientError(caught);
      setError(apiError);
      setFieldErrors(fieldErrorsFrom(apiError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      {error !== null && (
        <Alert
          tone={error.code === 'CONFLICT' ? 'warning' : 'error'}
          title={error.code === 'CONFLICT' ? 'La suscripción fue modificada por otro usuario' : undefined}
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
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Días de pago" error={fieldErrors['condicionesPagoDias']}>
          {(p) => <input {...p} type="number" min={0} max={180} value={dias} onChange={(e) => setDias(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <Field label="Responsable" error={fieldErrors['responsableUsuarioId']}>
          {(p) => (
            <select {...p} value={responsableId} onChange={(e) => setResponsableId(e.target.value)} className={INPUT_CLASS}>
              <option value="">Sin responsable específico</option>
              {subscription.responsable !== null && !users.some((u) => u.id === subscription.responsable?.id) && (
                <option value={subscription.responsable.id}>
                  {subscription.responsable.nombre} ({subscription.responsable.email})
                </option>
              )}
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre} ({u.email})
                </option>
              ))}
            </select>
          )}
        </Field>
        {canEditStart && (
          <>
            <Field label="Fecha de inicio (solo en Pendiente)" hint="Recalcula el prorrateo inicial." error={fieldErrors['fechaInicio']}>
              {(p) => <input {...p} type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} className={INPUT_CLASS} />}
            </Field>
            <Field label="Estrategia de prorrateo (solo en Pendiente)" error={fieldErrors['estrategiaProrrateo']}>
              {(p) => (
                <select {...p} value={estrategia} onChange={(e) => setEstrategia(e.target.value as EstrategiaProrrateo)} className={INPUT_CLASS}>
                  {(Object.keys(ESTRATEGIA_LABELS) as EstrategiaProrrateo[]).map((e) => (
                    <option key={e} value={e}>
                      {ESTRATEGIA_LABELS[e]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </>
        )}
      </div>
      <Field label="Condiciones de pago" error={fieldErrors['condicionesPago']}>
        {(p) => <textarea {...p} rows={2} value={condiciones} onChange={(e) => setCondiciones(e.target.value)} className={INPUT_CLASS} />}
      </Field>
      <Field label="Enlace al contrato" error={fieldErrors['enlaceContrato']}>
        {(p) => <input {...p} type="url" value={enlace} onChange={(e) => setEnlace(e.target.value)} className={INPUT_CLASS} />}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" busy={saving} busyLabel="Guardando…">
          Guardar condiciones
        </Button>
      </div>
    </form>
  );
}

/** Ficha de suscripción (FR-12, FR-44, FR-48, FR-52..54, FR-74, FR-89): acciones derivadas de `operacionesPermitidas`. */
export default function SubscriptionDetailPage() {
  const { id = '' } = useParams();
  const toast = useToast();
  const { hasPermission, user } = useAuth();
  const canUpdate = hasPermission('subscriptions.update');
  const canFinalize = hasPermission('subscriptions.update_all');
  const canPropose = hasPermission('subscriptions.proposals.create');
  const canApprove = hasPermission('subscriptions.proposals.approve');

  const [subscription, setSubscription] = useState<SubscriptionDetail | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [tiers, setTiers] = useState<TramoAnualPublic[]>([]);
  const [users, setUsers] = useState<DelegationCandidate[]>([]);
  const [volumen, setVolumen] = useState('');
  const [evaluation, setEvaluation] = useState<TierEvaluation | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const detail = await getSubscription(id);
      setSubscription(detail);
      const plans = await listPlans();
      setTiers(plans.find((p) => p.id === detail.planTarifarioId)?.tramos.filter((t) => t.activo) ?? []);
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    listDelegationCandidates()
      .then(setUsers)
      .catch(() => setUsers([]));
  }, []);

  if (error !== null) {
    return (
      <div className="space-y-4">
        <Link to="/suscripciones" className="text-sm text-brand-700 hover:underline">
          ← Volver a suscripciones
        </Link>
        <Alert
          tone="error"
          title={error.status === 403 ? 'Acceso denegado' : error.status === 404 ? 'Suscripción no encontrada' : 'No se pudo cargar la suscripción'}
          requestId={error.requestId}
          action={
            error.status >= 500 || error.status === 0 ? (
              <Button variant="secondary" onClick={() => void load()} className="shrink-0">
                Reintentar
              </Button>
            ) : undefined
          }
        >
          {error.message}
        </Alert>
      </div>
    );
  }
  if (subscription === null) return <TableSkeleton rows={8} />;

  const s = subscription;
  const ops = s.operacionesPermitidas;
  const pendingProposals = s.propuestasAjuste.filter((p) => p.estado === 'PENDIENTE');

  const runEvaluation = async () => {
    const cents = parseMoneyInput(volumen);
    if (cents === null) {
      setEvalError('Indique un volumen anual válido con hasta 2 decimales.');
      return;
    }
    setEvaluating(true);
    setEvalError(null);
    try {
      setEvaluation(await evaluateTier(s.id, cents));
    } catch (caught) {
      setEvalError(toClientError(caught).message);
    } finally {
      setEvaluating(false);
    }
  };

  const afterTransition = (kind: TransitionKind, updated: SubscriptionDetail) => {
    setSubscription(updated);
    setModal(null);
    toast.show(TRANSITION_MESSAGES[kind]);
  };

  const afterProposal = async (message: string) => {
    setModal(null);
    await load();
    toast.show(message);
  };

  const reload = () => {
    setModal(null);
    setEditing(false);
    void load();
  };

  return (
    <div className="space-y-6">
      <Link to="/suscripciones" className="text-sm text-brand-700 hover:underline">
        ← Volver a suscripciones
      </Link>

      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{s.clienteNombre}</h1>
            <SubscriptionStateBadge estado={s.estado} />
            <DelegatedBadge accesoVia={s.accesoVia} long />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {s.planNombre}
            {s.tramoNombre ? ` · ${s.tramoNombre}` : ''} · <strong className="tabular-nums">{money(s.tarifaAcordadaCents, s.divisa)}/mes</strong>
          </p>
          {s.motivoEstado !== null && <p className="mt-1 text-sm text-slate-500">Motivo: {s.motivoEstado}</p>}
        </div>
        {canUpdate && (
          <div className="flex flex-wrap gap-2">
            {ops.includes('activar') && <Button onClick={() => setModal({ kind: 'activate' })}>Activar</Button>}
            {ops.includes('reanudar') && <Button onClick={() => setModal({ kind: 'resume' })}>Reanudar</Button>}
            {ops.includes('pausar') && (
              <Button variant="secondary" onClick={() => setModal({ kind: 'pause' })}>
                Pausar
              </Button>
            )}
            {ops.includes('cancelar') && (
              <Button variant="danger" onClick={() => setModal({ kind: 'cancel' })}>
                Cancelar
              </Button>
            )}
            {canFinalize && ops.includes('finalizar') && (
              <Button variant="danger" onClick={() => setModal({ kind: 'finalize' })}>
                Finalizar
              </Button>
            )}
          </div>
        )}
      </header>

      {s.reactivacionPendienteRevision && (
        <Alert
          tone="warning"
          title={`La fecha prevista de reactivación (${formatBusinessDate(s.fechaReactivacionPrevista ?? '')}) ya se ha alcanzado`}
          action={
            canUpdate && ops.includes('reanudar') ? (
              <Button onClick={() => setModal({ kind: 'resume' })} className="shrink-0">
                Reanudar suscripción
              </Button>
            ) : undefined
          }
        >
          La suscripción sigue pausada y sin facturación hasta que se reanude explícitamente (FR-54).
        </Alert>
      )}
      {s.activacionFutura && <Alert tone="info">Activación futura: la suscripción comienza el {formatBusinessDate(s.fechaInicio)} y no factura hasta su activación (FR-53).</Alert>}
      {s.estado === 'CANCELADA' && (
        <Alert tone="info" title="Suscripción cancelada">
          Baja efectiva el {formatBusinessDate(s.fechaBajaEfectiva ?? '')}. {s.conservaRecobroPendiente ? 'El recobro de la deuda previa se mantiene (RB-06, RB-18).' : ''}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Datos contractuales">
          <dl className="divide-y divide-slate-100">
            <Row label="Cliente">
              <Link to={`/clientes/${s.clienteId}`} className="text-brand-700 hover:underline">
                {s.cliente.nombre}
              </Link>{' '}
              <ClientStateBadge estado={s.cliente.estado} />
            </Row>
            <Row label="Plan">
              {s.plan.nombre} <span className="text-xs text-slate-500">({s.plan.codigo}{s.plan.vigente ? '' : ' · descatalogado'})</span>
            </Row>
            <Row label="Tramo">{s.tramo?.nombre ?? null}</Row>
            <Row label="Tarifa acordada">{money(s.tarifaAcordadaCents, s.divisa)} / mes</Row>
            <Row label="Fecha de inicio">{formatBusinessDate(s.fechaInicio)}</Row>
            {s.fechaPausaInicio !== null && (
              <Row label="Pausa">
                Desde {formatBusinessDate(s.fechaPausaInicio)} · reactivación prevista {formatBusinessDate(s.fechaReactivacionPrevista ?? '')}
                {s.motivoPausa ? ` · ${s.motivoPausa}` : ''}
              </Row>
            )}
            {s.fechaFin !== null && <Row label="Fecha de fin">{formatBusinessDate(s.fechaFin)}</Row>}
            <Row label="Responsable">{s.responsable?.nombre ?? null}</Row>
            <Row label="Facturación recurrente">{s.elegibleFacturacionRecurrente ? 'Elegible' : 'No elegible'}</Row>
          </dl>
        </Card>

        <Card title="Prorrateo inicial">
          <p className="text-2xl font-semibold tabular-nums text-slate-900">{money(s.prorrateo.importeCents, s.divisa)}</p>
          <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 ring-1 ring-slate-200">{s.prorrateo.formula}</p>
          <dl className="mt-3 divide-y divide-slate-100">
            <Row label="Estrategia">{ESTRATEGIA_LABELS[s.prorrateo.estrategia]}</Row>
            <Row label="Días facturados">
              {s.prorrateo.diasFacturados} / {s.prorrateo.diasMes}
            </Row>
          </dl>
          <p className="mt-2 text-xs text-slate-500">Calculado al alta; se factura en el primer ciclo (no se modifica al cambiar el plan, NFR-33).</p>
        </Card>
      </div>

      <Card
        title="Condiciones de pago y responsable"
        action={
          canUpdate && ops.includes('editar_condiciones') ? (
            <Button variant="ghost" onClick={() => setEditing((v) => !v)} className="px-2 py-1 text-xs">
              {editing ? 'Cerrar edición' : 'Editar'}
            </Button>
          ) : undefined
        }
      >
        {editing ? (
          <ConditionsForm
            key={s.version}
            subscription={s}
            users={users}
            onSaved={(updated) => {
              setSubscription(updated);
              setEditing(false);
              toast.show('Condiciones guardadas.');
            }}
            onReload={reload}
          />
        ) : (
          <dl className="divide-y divide-slate-100">
            <Row label="Días de pago">{s.condicionesPagoDias === null ? null : `${s.condicionesPagoDias} días`}</Row>
            <Row label="Condiciones">{s.condicionesPago}</Row>
            <Row label="Responsable">{s.responsable === null ? null : `${s.responsable.nombre} (${s.responsable.email})`}</Row>
            <Row label="Contrato">
              {s.enlaceContrato === null ? null : (
                <a href={s.enlaceContrato} target="_blank" rel="noreferrer noopener" className="break-all text-brand-700 hover:underline">
                  {s.enlaceContrato}
                </a>
              )}
            </Row>
          </dl>
        )}
      </Card>

      <Card title="Histórico de tarifas">
        {s.historicoTarifas.length === 0 ? (
          <p className="text-sm text-slate-500">Sin registros.</p>
        ) : (
          <ol className="space-y-2">
            {s.historicoTarifas.map((h) => (
              <li key={h.id} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold tabular-nums text-slate-900">{money(h.importeTarifaCents, h.divisa)}/mes</span>
                  <span className={`text-xs font-medium ${h.fechaFinVigencia === null ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {formatBusinessDate(h.fechaInicioVigencia)} → {h.fechaFinVigencia === null ? 'vigente' : formatBusinessDate(h.fechaFinVigencia)}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {h.tramoNombre ? `${h.tramoNombre} · ` : ''}
                  {h.motivoCambio} · {h.registradoPor.nombre}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card
        title="Revisión anual de tramo y propuestas de ajuste"
        action={
          canPropose && ops.includes('proponer_ajuste') ? (
            <Button onClick={() => setModal({ kind: 'proposal' })} className="px-3 py-1.5 text-xs">
              Crear propuesta de ajuste
            </Button>
          ) : undefined
        }
      >
        {s.elegibleRevisionAnual && (
          <div className="mb-3">
            <Alert tone="info">Han pasado 12 meses o más desde la última revisión de tramo: es candidata a la campaña de revisión anual (FR-48).</Alert>
          </div>
        )}
        {s.plan.tieneTramosActivos ? (
          <div className="space-y-3 rounded-lg border border-slate-200 p-3">
            <p className="text-sm font-medium text-slate-800">Simulador de tramo por volumen anual verificado</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Field label="Volumen anual de facturación" error={evalError ?? undefined} hint={MONEY_INPUT_HINT}>
                  {(p) => <input {...p} inputMode="decimal" value={volumen} onChange={(e) => setVolumen(e.target.value)} className={INPUT_CLASS} placeholder="750000,00" />}
                </Field>
              </div>
              <Button variant="secondary" onClick={() => void runEvaluation()} busy={evaluating} busyLabel="Calculando…">
                Evaluar tramo
              </Button>
            </div>
            {evaluation !== null && (
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="text-slate-800">{evaluation.mensaje}</p>
                {evaluation.diferenciaCents !== null && evaluation.cambiaTramo && (
                  <p className="mt-1">
                    Diferencia mensual: <DiffAmount value={evaluation.diferenciaCents} currency={evaluation.divisa} />
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-slate-500">El plan de esta suscripción no tiene tramos anuales activos.</p>
        )}

        <div className="mt-4">
          {s.propuestasAjuste.length === 0 ? (
            <p className="text-sm text-slate-500">No hay propuestas de ajuste registradas.</p>
          ) : (
            <ul className="space-y-2">
              {s.propuestasAjuste.map((p) => {
                const blocked = isSelfApprovalBlocked(p, user?.id);
                return (
                  <li key={p.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <ProposalStateBadge estado={p.estado} />
                      <span className="font-medium text-slate-900">{ORIGEN_PROPUESTA_LABELS[p.origen]}</span>
                      {p.esRetroactiva && <RetroBadge />}
                    </div>
                    <p className="mt-1 tabular-nums text-slate-700">
                      {money(p.importeAnteriorCents, p.divisa)} → {money(p.importePropuestoCents, p.divisa)} (<DiffAmount value={p.diferenciaCents} currency={p.divisa} />) desde{' '}
                      {formatBusinessDate(p.fechaVigenciaAplicacion)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {p.motivo} · Solicitada por {p.solicitadoPor.nombre}
                      {p.fuenteFacturacion ? ` · Fuente: ${p.fuenteFacturacion}` : ''}
                    </p>
                    {p.estado === 'PENDIENTE' && canApprove && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Button onClick={() => setModal({ kind: 'approve', proposal: p })} disabled={blocked} className="px-3 py-1.5 text-xs">
                          Aprobar
                        </Button>
                        <Button variant="secondary" onClick={() => setModal({ kind: 'reject', proposal: p })} className="px-3 py-1.5 text-xs">
                          Rechazar
                        </Button>
                        {blocked && <span className="text-xs text-amber-700">No puede aprobar su propia propuesta: supera el umbral o es retroactiva (RB-07).</span>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {pendingProposals.length > 0 && !canApprove && <p className="mt-2 text-xs text-slate-500">La aprobación de propuestas corresponde a un Administrador.</p>}
        </div>
      </Card>

      <p className="text-xs text-slate-400">
        Versión {s.version} · Actualizado {formatUtcInstant(s.updatedAt).local}
      </p>

      {modal?.kind === 'activate' && <ActivateModal subscription={s} onClose={() => setModal(null)} onDone={(u) => afterTransition('activate', u)} onReload={reload} />}
      {modal?.kind === 'pause' && <PauseModal subscription={s} onClose={() => setModal(null)} onDone={(u) => afterTransition('pause', u)} onReload={reload} />}
      {modal?.kind === 'resume' && <ResumeModal subscription={s} onClose={() => setModal(null)} onDone={(u) => afterTransition('resume', u)} onReload={reload} />}
      {modal?.kind === 'cancel' && <CancelModal subscription={s} onClose={() => setModal(null)} onDone={(u) => afterTransition('cancel', u)} onReload={reload} />}
      {modal?.kind === 'finalize' && <FinalizeModal subscription={s} onClose={() => setModal(null)} onDone={(u) => afterTransition('finalize', u)} onReload={reload} />}
      {modal?.kind === 'proposal' && (
        <CreateProposalModal
          subscription={s}
          tiers={tiers}
          evaluation={evaluation}
          onClose={() => setModal(null)}
          onDone={() => void afterProposal('Propuesta de ajuste creada. La tarifa no cambia hasta su aprobación.')}
        />
      )}
      {modal?.kind === 'approve' && (
        <ApproveProposalModal proposal={modal.proposal} onClose={() => setModal(null)} onDone={() => void afterProposal('Propuesta aprobada y tarifa actualizada.')} />
      )}
      {modal?.kind === 'reject' && (
        <RejectProposalModal proposal={modal.proposal} onClose={() => setModal(null)} onDone={() => void afterProposal('Propuesta rechazada.')} />
      )}
    </div>
  );
}
