import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { PeriodicidadBaseSchema, type PeriodicidadBase, type PlanTarifarioPublic, type TramoAnualPublic } from '../../../shared/schemas/plans';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { addTier, createPlan, deactivateTier, deprecatePlan, listPlans, updatePlan, updateTier } from '../../api/subscriptions';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, EmptyState, Field, INPUT_CLASS, Modal, TableSkeleton } from '../../components/ui';
import { COMMON_CURRENCIES } from '../clients/clientUi';
import { centsToInput, money, MONEY_INPUT_HINT, parseMoneyInput, SubNav } from './subscriptionUi';

type ActiveModal =
  | { kind: 'createPlan' }
  | { kind: 'editPlan'; plan: PlanTarifarioPublic }
  | { kind: 'deprecate'; plan: PlanTarifarioPublic }
  | { kind: 'tier'; plan: PlanTarifarioPublic; tier: TramoAnualPublic | null }
  | { kind: 'deactivateTier'; plan: PlanTarifarioPublic; tier: TramoAnualPublic }
  | null;

const PERIODICIDAD_LABELS: Readonly<Record<PeriodicidadBase, string>> = { MENSUAL: 'Mensual', TRIMESTRAL: 'Trimestral', ANUAL: 'Anual' };

/** Formulario modal genérico con gestión de errores de API y envío único. */
function FormModal({
  title,
  description,
  confirmLabel,
  danger = false,
  canSubmit = true,
  onSubmit,
  onClose,
  children,
  error,
  submitting,
}: {
  title: string;
  description?: string;
  confirmLabel: string;
  danger?: boolean;
  canSubmit?: boolean;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
  error: ApiClientError | null;
  submitting: boolean;
}) {
  const formId = `plan-form-${title.replace(/\s+/g, '-').toLowerCase()}`;
  return (
    <Modal
      title={title}
      {...(description === undefined ? {} : { description })}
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
      <form
        id={formId}
        noValidate
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          if (!submitting && canSubmit) onSubmit();
        }}
        className="space-y-4"
      >
        {error !== null && (
          <Alert tone={error.code === 'CONFLICT' ? 'warning' : 'error'} requestId={error.requestId}>
            {error.message}
            {error.code === 'CONFLICT' && ' Cierre y recargue el catálogo.'}
          </Alert>
        )}
        {children}
      </form>
    </Modal>
  );
}

function useSubmit<T>(action: () => Promise<T>, onDone: (result: T) => void) {
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      onDone(await action());
    } catch (caught) {
      const apiError = toClientError(caught);
      setError(apiError);
      setFieldErrors(fieldErrorsFrom(apiError));
      setSubmitting(false);
    }
  };
  return { error, fieldErrors, submitting, submit: () => void submit() };
}

function PlanModal({ plan, onClose, onDone }: { plan: PlanTarifarioPublic | null; onClose: () => void; onDone: (message: string) => void }) {
  const [codigo, setCodigo] = useState(plan?.codigo ?? '');
  const [nombre, setNombre] = useState(plan?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(plan?.descripcion ?? '');
  const [periodicidad, setPeriodicidad] = useState<PeriodicidadBase>(plan?.periodicidadBase ?? 'MENSUAL');
  const [tarifa, setTarifa] = useState(centsToInput(plan?.tarifaEstandarCents ?? null));
  const [divisa, setDivisa] = useState(plan?.divisa ?? 'EUR');
  const tarifaCents = parseMoneyInput(tarifa);
  const { error, fieldErrors, submitting, submit } = useSubmit(
    () =>
      plan === null
        ? createPlan({ codigo, nombre, descripcion: descripcion.trim() || null, periodicidadBase: periodicidad, tarifaEstandarCents: tarifaCents ?? -1, divisa })
        : updatePlan(plan.id, { nombre, descripcion: descripcion.trim() || null, periodicidadBase: periodicidad, tarifaEstandarCents: tarifaCents ?? -1, divisa, version: plan.version }),
    (saved) => onDone(plan === null ? `Plan «${saved.nombre}» creado.` : `Plan «${saved.nombre}» actualizado. Las suscripciones vigentes no cambian.`),
  );
  return (
    <FormModal
      title={plan === null ? 'Nuevo plan tarifario' : 'Editar plan tarifario'}
      description="La tarifa es una cuota mensual en céntimos exactos."
      confirmLabel={plan === null ? 'Crear plan' : 'Guardar cambios'}
      canSubmit={tarifaCents !== null && nombre.trim().length >= 2 && (plan !== null || codigo.trim().length >= 2)}
      onSubmit={submit}
      onClose={onClose}
      error={error}
      submitting={submitting}
    >
      {plan !== null && <Alert tone="info">Los cambios en tarifas o tramos no alteran suscripciones vigentes (NFR-33).</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Código" error={fieldErrors['codigo']} hint={plan === null ? 'Letras, números, guiones (se guarda en mayúsculas).' : 'No editable.'}>
          {(p) => <input {...p} value={codigo} disabled={plan !== null} onChange={(e) => setCodigo(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <Field label="Nombre" error={fieldErrors['nombre']}>
          {(p) => <input {...p} value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <Field label="Tarifa estándar mensual" error={fieldErrors['tarifaEstandarCents']} hint={MONEY_INPUT_HINT}>
          {(p) => <input {...p} inputMode="decimal" value={tarifa} onChange={(e) => setTarifa(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <Field label="Divisa" error={fieldErrors['divisa']}>
          {(p) => (
            <select {...p} value={divisa} onChange={(e) => setDivisa(e.target.value)} className={INPUT_CLASS}>
              {COMMON_CURRENCIES.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Periodicidad base">
          {(p) => (
            <select {...p} value={periodicidad} onChange={(e) => setPeriodicidad(e.target.value as PeriodicidadBase)} className={INPUT_CLASS}>
              {PeriodicidadBaseSchema.options.map((o) => (
                <option key={o} value={o}>
                  {PERIODICIDAD_LABELS[o]}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field label="Descripción" error={fieldErrors['descripcion']}>
        {(p) => <textarea {...p} rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={INPUT_CLASS} />}
      </Field>
    </FormModal>
  );
}

function TierModal({ plan, tier, onClose, onDone }: { plan: PlanTarifarioPublic; tier: TramoAnualPublic | null; onClose: () => void; onDone: (message: string) => void }) {
  const [nombre, setNombre] = useState(tier?.nombre ?? '');
  const [minimo, setMinimo] = useState(centsToInput(tier?.umbralMinimoCents ?? null));
  const [maximo, setMaximo] = useState(centsToInput(tier?.umbralMaximoCents ?? null));
  const [tarifa, setTarifa] = useState(centsToInput(tier?.tarifaAplicableCents ?? null));
  const [orden, setOrden] = useState(tier?.orden.toString() ?? '');
  const minCents = parseMoneyInput(minimo);
  const maxCents = maximo.trim() === '' ? null : parseMoneyInput(maximo);
  const tarifaCents = parseMoneyInput(tarifa);
  const maxInvalid = maximo.trim() !== '' && (maxCents === null || (minCents !== null && maxCents <= minCents));
  const body = {
    nombre,
    umbralMinimoCents: minCents ?? -1,
    umbralMaximoCents: maxCents,
    tarifaAplicableCents: tarifaCents ?? -1,
    ...(orden.trim() === '' ? {} : { orden: Number(orden) }),
  };
  const { error, fieldErrors, submitting, submit } = useSubmit(
    () => (tier === null ? addTier(plan.id, body) : updateTier(plan.id, tier.id, body)),
    () => onDone(tier === null ? 'Tramo anual añadido.' : 'Tramo anual actualizado. Las suscripciones vigentes no cambian.'),
  );
  const overlap = error?.details?.['rule'] === 'TRAMO_OVERLAP';
  return (
    <FormModal
      title={tier === null ? `Añadir tramo a ${plan.nombre}` : 'Editar tramo anual'}
      description="Rangos inclusivos de facturación anual; deje el máximo vacío para «En adelante»."
      confirmLabel={tier === null ? 'Añadir tramo' : 'Guardar tramo'}
      canSubmit={minCents !== null && tarifaCents !== null && !maxInvalid && nombre.trim().length >= 2}
      onSubmit={submit}
      onClose={onClose}
      error={overlap ? null : error}
      submitting={submitting}
    >
      {overlap && (
        <Alert tone="error" title="Tramo solapado" requestId={error?.requestId ?? null}>
          {error?.message} Revise los umbrales: los tramos activos de un plan no pueden compartir ningún importe.
        </Alert>
      )}
      <Field label="Nombre" error={fieldErrors['nombre']}>
        {(p) => <input {...p} value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT_CLASS} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Umbral mínimo anual" error={fieldErrors['umbralMinimoCents']} hint={MONEY_INPUT_HINT}>
          {(p) => <input {...p} inputMode="decimal" value={minimo} onChange={(e) => setMinimo(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <Field label="Umbral máximo anual" error={maxInvalid ? 'Debe ser un importe superior al mínimo.' : fieldErrors['umbralMaximoCents']} hint="Vacío = sin límite superior.">
          {(p) => <input {...p} inputMode="decimal" value={maximo} onChange={(e) => setMaximo(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <Field label="Tarifa mensual aplicable" error={fieldErrors['tarifaAplicableCents']} hint={MONEY_INPUT_HINT}>
          {(p) => <input {...p} inputMode="decimal" value={tarifa} onChange={(e) => setTarifa(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <Field label="Orden" error={fieldErrors['orden']} hint="Opcional.">
          {(p) => <input {...p} type="number" min={1} max={100} value={orden} onChange={(e) => setOrden(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </div>
    </FormModal>
  );
}

function ReasonModal({
  title,
  description,
  confirmLabel,
  warning,
  action,
  onClose,
  onDone,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  warning: string;
  action: (motivo: string) => Promise<unknown>;
  onClose: () => void;
  onDone: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const { error, submitting, submit } = useSubmit(() => action(motivo.trim()), onDone);
  return (
    <FormModal
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      danger
      canSubmit={confirmed && motivo.trim().length >= 5}
      onSubmit={submit}
      onClose={onClose}
      error={error}
      submitting={submitting}
    >
      <Alert tone="warning">{warning}</Alert>
      <Field label="Motivo (obligatorio, mínimo 5 caracteres)">
        {(p) => <textarea {...p} rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
        Confirmo esta operación.
      </label>
    </FormModal>
  );
}

/** Catálogo de planes tarifarios y tramos anuales (FR-47, NFR-33): edición exclusiva del Superadministrador. */
export default function PlansPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canManage = hasPermission('plans.manage');
  const [onlyActive, setOnlyActive] = useState(true);
  const [plans, setPlans] = useState<PlanTarifarioPublic[] | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [modal, setModal] = useState<ActiveModal>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setPlans(await listPlans(onlyActive ? { vigente: 'true' } : {}));
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, [onlyActive]);

  useEffect(() => {
    void load();
  }, [load]);

  const done = (message: string) => {
    setModal(null);
    toast.show(message);
    void load();
  };

  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Planes tarifarios y tramos anuales</h1>
          <p className="mt-1 text-sm text-slate-500">Catálogo de cuotas mensuales y escalados por volumen anual de facturación.</p>
        </div>
        {canManage && <Button onClick={() => setModal({ kind: 'createPlan' })}>Nuevo plan</Button>}
      </header>

      <SubNav active="plans" />

      <Alert tone="info">Los cambios en tarifas o tramos no alteran suscripciones vigentes (NFR-33).</Alert>
      {!canManage && <Alert tone="warning">Vista de solo lectura: la edición del catálogo está reservada al Superadministrador.</Alert>}

      <div className="flex items-center gap-2 text-sm">
        <span className="text-slate-600">Mostrar:</span>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {[
            [true, 'Solo vigentes'],
            [false, 'Todos'],
          ].map(([value, label]) => (
            <button
              key={String(value)}
              type="button"
              onClick={() => setOnlyActive(value as boolean)}
              aria-pressed={onlyActive === value}
              className={`rounded-md px-3 py-1 font-medium ${onlyActive === value ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
            >
              {label as string}
            </button>
          ))}
        </div>
      </div>

      {error !== null && (
        <Alert
          tone="error"
          title="No se pudo cargar el catálogo"
          requestId={error.requestId}
          action={
            <Button variant="secondary" onClick={() => void load()} className="shrink-0">
              Reintentar
            </Button>
          }
        >
          {error.message}
        </Alert>
      )}
      {plans === null && error === null && <TableSkeleton rows={4} />}
      {plans !== null && plans.length === 0 && (
        <EmptyState title="No hay planes tarifarios" description={canManage ? 'Cree el primer plan del catálogo.' : 'Todavía no se ha configurado ningún plan.'} />
      )}

      {plans !== null && plans.length > 0 && (
        <ul className="space-y-3">
          {plans.map((plan) => {
            const open = expanded.has(plan.id);
            return (
              <li key={plan.id} className="rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <button type="button" onClick={() => toggle(plan.id)} aria-expanded={open} className="min-w-0 text-left">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{plan.nombre}</span>
                      <span className="font-mono text-xs text-slate-500">{plan.codigo}</span>
                      {!plan.vigente && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">Descatalogado</span>}
                    </span>
                    <span className="mt-1 block text-sm text-slate-600">
                      {money(plan.tarifaEstandarCents, plan.divisa)}/mes · {PERIODICIDAD_LABELS[plan.periodicidadBase]} · {plan.tramos.filter((t) => t.activo).length} tramo(s) activo(s) ·{' '}
                      {plan.suscripcionesVivasCount} suscripción(es) viva(s)
                    </span>
                    {plan.descripcion && <span className="mt-1 block text-xs text-slate-500">{plan.descripcion}</span>}
                    <span className="mt-1 block text-xs font-semibold text-brand-700">{open ? 'Ocultar tramos ▲' : 'Ver tramos ▼'}</span>
                  </button>
                  {canManage && (
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" onClick={() => setModal({ kind: 'editPlan', plan })} className="px-3 py-1.5 text-xs">
                        Editar plan
                      </Button>
                      <Button variant="secondary" onClick={() => setModal({ kind: 'tier', plan, tier: null })} className="px-3 py-1.5 text-xs">
                        Añadir tramo
                      </Button>
                      {plan.vigente && (
                        <Button variant="danger" onClick={() => setModal({ kind: 'deprecate', plan })} className="px-3 py-1.5 text-xs">
                          Descatalogar
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                {open && (
                  <div className="border-t border-slate-100 p-4">
                    {plan.tramos.length === 0 ? (
                      <p className="text-sm text-slate-500">Este plan no tiene tramos anuales: aplica siempre la tarifa estándar.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="min-w-full text-sm">
                          <thead className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                            <tr>
                              <th scope="col" className="py-2 pr-4">Tramo</th>
                              <th scope="col" className="py-2 pr-4 text-right">Desde</th>
                              <th scope="col" className="py-2 pr-4 text-right">Hasta</th>
                              <th scope="col" className="py-2 pr-4 text-right">Tarifa/mes</th>
                              <th scope="col" className="py-2 pr-4">Estado</th>
                              {canManage && <th scope="col" className="py-2 text-right">Acciones</th>}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {plan.tramos.map((t) => (
                              <tr key={t.id} className={t.activo ? '' : 'text-slate-400'}>
                                <td className="py-2 pr-4">{t.nombre}</td>
                                <td className="py-2 pr-4 text-right tabular-nums">{money(t.umbralMinimoCents, plan.divisa)}</td>
                                <td className="py-2 pr-4 text-right tabular-nums">{t.umbralMaximoCents === null ? 'En adelante' : money(t.umbralMaximoCents, plan.divisa)}</td>
                                <td className="py-2 pr-4 text-right tabular-nums">{money(t.tarifaAplicableCents, plan.divisa)}</td>
                                <td className="py-2 pr-4">{t.activo ? 'Activo' : 'Inactivo'}</td>
                                {canManage && (
                                  <td className="py-2 text-right">
                                    <div className="flex justify-end gap-1">
                                      <Button variant="ghost" onClick={() => setModal({ kind: 'tier', plan, tier: t })} className="px-2 py-1 text-xs">
                                        Editar
                                      </Button>
                                      {t.activo && (
                                        <Button variant="ghost" onClick={() => setModal({ kind: 'deactivateTier', plan, tier: t })} className="px-2 py-1 text-xs text-red-700">
                                          Desactivar
                                        </Button>
                                      )}
                                    </div>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {modal?.kind === 'createPlan' && <PlanModal plan={null} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'editPlan' && <PlanModal plan={modal.plan} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'tier' && <TierModal plan={modal.plan} tier={modal.tier} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'deprecate' && (
        <ReasonModal
          title={`Descatalogar ${modal.plan.nombre}`}
          description="El plan dejará de admitir nuevas suscripciones."
          confirmLabel="Descatalogar plan"
          warning={`Las ${modal.plan.suscripcionesVivasCount} suscripción(es) vivas conservan su tarifa y su histórico (NFR-33, RB-30).`}
          action={(motivo) => deprecatePlan(modal.plan.id, modal.plan.version, motivo)}
          onClose={() => setModal(null)}
          onDone={() => done('Plan descatalogado.')}
        />
      )}
      {modal?.kind === 'deactivateTier' && (
        <ReasonModal
          title={`Desactivar ${modal.tier.nombre}`}
          description="Desactivación lógica: el tramo se conserva para el histórico."
          confirmLabel="Desactivar tramo"
          warning="Las suscripciones que ya usan este tramo no cambian de tarifa."
          action={(motivo) => deactivateTier(modal.plan.id, modal.tier.id, motivo)}
          onClose={() => setModal(null)}
          onDone={() => done('Tramo desactivado.')}
        />
      )}
    </div>
  );
}
