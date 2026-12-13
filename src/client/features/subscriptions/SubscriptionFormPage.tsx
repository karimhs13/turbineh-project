import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { ClientDetail, ClientSummary } from '../../../shared/schemas/clients';
import type { DelegationCandidate } from '../../../shared/schemas/delegations';
import type { PlanTarifarioPublic } from '../../../shared/schemas/plans';
import {
  CreateSubscriptionRequestSchema,
  type EstrategiaProrrateo,
  type ProrrateoResultDto,
} from '../../../shared/schemas/subscriptions';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { getClient, listDelegationCandidates } from '../../api/clients';
import { createSubscription, listPlans, previewProration } from '../../api/subscriptions';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, INPUT_CLASS, Spinner, TableSkeleton } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useFormDraft } from '../../hooks/useFormDraft';
import ClientPicker from '../clients/ClientPicker';
import { ClientStateBadge, COMMON_CURRENCIES, todayBusinessDate } from '../clients/clientUi';
import { centsToInput, ESTRATEGIA_LABELS, money, MONEY_INPUT_HINT, parseMoneyInput } from './subscriptionUi';

interface FormValues {
  clienteId: string;
  planTarifarioId: string;
  tramoAnualId: string;
  tarifa: string;
  divisa: string;
  fechaInicio: string;
  estrategia: EstrategiaProrrateo;
  condicionesPagoDias: string;
  condicionesPago: string;
  enlaceContrato: string;
  responsableUsuarioId: string;
  activarInmediatamente: boolean;
}

const EMPTY: FormValues = {
  clienteId: '',
  planTarifarioId: '',
  tramoAnualId: '',
  tarifa: '',
  divisa: '',
  fechaInicio: todayBusinessDate(),
  estrategia: 'DIAS_REALES',
  condicionesPagoDias: '',
  condicionesPago: '',
  enlaceContrato: '',
  responsableUsuarioId: '',
  activarInmediatamente: false,
};

function Check({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2 text-sm">
      <span aria-hidden="true" className={`flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${ok ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
        {ok ? '✓' : '✕'}
      </span>
      <span className="text-slate-800">{label}</span>
      <span className="sr-only">{ok ? 'correcto' : 'pendiente'}</span>
    </li>
  );
}

/** Alta de suscripción (FR-05, FR-40, FR-52, FR-53, RB-04) con autoguardado y vista previa de prorrateo. */
export default function SubscriptionFormPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const presetClientId = searchParams.get('clienteId') ?? '';

  const [values, setValues] = useState<FormValues>({ ...EMPTY, clienteId: presetClientId });
  const [dirty, setDirty] = useState(false);
  const [plans, setPlans] = useState<PlanTarifarioPublic[] | null>(null);
  const [plansError, setPlansError] = useState<ApiClientError | null>(null);
  const [users, setUsers] = useState<DelegationCandidate[]>([]);
  const [client, setClient] = useState<ClientDetail | null>(null);
  const [clientLoading, setClientLoading] = useState(false);
  const [preview, setPreview] = useState<ProrrateoResultDto | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const draft = useFormDraft<FormValues>('subscription:new', values, { dirty });

  const update = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };

  useEffect(() => {
    listPlans({ vigente: 'true' })
      .then(setPlans)
      .catch((caught) => setPlansError(toClientError(caught)));
    listDelegationCandidates()
      .then(setUsers)
      .catch(() => setUsers([]));
  }, []);

  // Ficha del cliente seleccionado (preparación RB-04 y divisa por defecto).
  useEffect(() => {
    if (values.clienteId === '') {
      setClient(null);
      return undefined;
    }
    const controller = new AbortController();
    setClientLoading(true);
    getClient(values.clienteId, controller.signal)
      .then((detail) => {
        setClient(detail);
        setValues((current) => (current.divisa === '' ? { ...current, divisa: detail.fiscal?.divisa ?? '' } : current));
      })
      .catch(() => setClient(null))
      .finally(() => {
        if (!controller.signal.aborted) setClientLoading(false);
      });
    return () => controller.abort();
  }, [values.clienteId]);

  const plan = plans?.find((p) => p.id === values.planTarifarioId) ?? null;
  const activeTiers = useMemo(() => plan?.tramos.filter((t) => t.activo) ?? [], [plan]);
  const tarifaCents = parseMoneyInput(values.tarifa);
  const divisa = values.divisa || plan?.divisa || 'EUR';
  const isFuture = values.fechaInicio > todayBusinessDate();
  const readiness = client?.billingReadiness ?? null;
  const canActivateNow = client !== null && readiness?.puedeFacturarRecurrente === true && !isFuture;
  const activationBlockReason = client === null
    ? 'Seleccione primero un cliente.'
    : isFuture
      ? 'La fecha de inicio es futura: la suscripción quedará Pendiente hasta su activación (FR-53).'
      : client.estado === 'PENDIENTE_VALIDACION'
        ? 'El cliente está pendiente de validación: la suscripción quedará Pendiente (FR-53).'
        : readiness?.puedeFacturarRecurrente !== true
          ? 'El cliente no cumple los requisitos para facturar (RB-04).'
          : null;

  useEffect(() => {
    if (!canActivateNow && values.activarInmediatamente) setValues((current) => ({ ...current, activarInmediatamente: false }));
  }, [canActivateNow, values.activarInmediatamente]);

  // Vista previa del prorrateo en tiempo real (sin efectos en BD).
  const previewKey = useDebouncedValue(JSON.stringify({ t: tarifaCents, f: values.fechaInicio, d: divisa, e: values.estrategia }), 250);
  useEffect(() => {
    const { t, f, d, e } = JSON.parse(previewKey) as { t: number | null; f: string; d: string; e: EstrategiaProrrateo };
    if (t === null || !/^\d{4}-\d{2}-\d{2}$/.test(f) || !/^[A-Z]{3}$/.test(d)) {
      setPreview(null);
      setPreviewError(null);
      return undefined;
    }
    const controller = new AbortController();
    setPreviewLoading(true);
    previewProration({ tarifaMensualCents: t, fechaInicio: f, divisa: d, estrategia: e }, controller.signal)
      .then((result) => {
        setPreview(result);
        setPreviewError(null);
      })
      .catch((caught) => {
        if (controller.signal.aborted) return;
        setPreview(null);
        setPreviewError(toClientError(caught).message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPreviewLoading(false);
      });
    return () => controller.abort();
  }, [previewKey]);

  const selectPlan = (planId: string) => {
    const selected = plans?.find((p) => p.id === planId) ?? null;
    setValues((current) => ({
      ...current,
      planTarifarioId: planId,
      tramoAnualId: '',
      tarifa: selected === null ? '' : centsToInput(selected.tarifaEstandarCents),
    }));
    setDirty(true);
  };

  const selectTier = (tierId: string) => {
    const tier = activeTiers.find((t) => t.id === tierId) ?? null;
    setValues((current) => ({
      ...current,
      tramoAnualId: tierId,
      tarifa: tier !== null ? centsToInput(tier.tarifaAplicableCents) : plan !== null ? centsToInput(plan.tarifaEstandarCents) : current.tarifa,
    }));
    setDirty(true);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    const localErrors: Record<string, string> = {};
    if (values.tarifa.trim() !== '' && tarifaCents === null) localErrors['tarifaAcordadaCents'] = 'Indique un importe válido con hasta 2 decimales.';
    const parsed = CreateSubscriptionRequestSchema.safeParse({
      clienteId: values.clienteId,
      planTarifarioId: values.planTarifarioId,
      tramoAnualId: values.tramoAnualId || null,
      responsableUsuarioId: values.responsableUsuarioId || null,
      fechaInicio: values.fechaInicio,
      ...(tarifaCents === null ? {} : { tarifaAcordadaCents: tarifaCents }),
      ...(values.divisa ? { divisa: values.divisa } : {}),
      condicionesPagoDias: values.condicionesPagoDias.trim() === '' ? null : Number(values.condicionesPagoDias),
      condicionesPago: values.condicionesPago.trim() || null,
      enlaceContrato: values.enlaceContrato,
      estrategiaProrrateo: values.estrategia,
      activarInmediatamente: values.activarInmediatamente,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.');
        if (!(key in localErrors)) localErrors[key] = issue.message;
      }
    }
    setFieldErrors(localErrors);
    if (!parsed.success || Object.keys(localErrors).length > 0) return;

    setSubmitting(true);
    try {
      const created = await createSubscription(parsed.data);
      draft.clear();
      toast.show(`Suscripción creada en estado ${created.estado === 'ACTIVA' ? 'Activa' : 'Pendiente'}.`);
      navigate(`/suscripciones/${created.id}`);
    } catch (caught) {
      const apiError = toClientError(caught);
      setError(apiError);
      setFieldErrors(fieldErrorsFrom(apiError));
      setSubmitting(false);
    }
  };

  const savedAtLabel = draft.lastSavedAt === null ? null : new Intl.DateTimeFormat('es-ES', { timeStyle: 'medium' }).format(draft.lastSavedAt);
  const pickerValue: ClientSummary | null = null;

  return (
    <div className="space-y-6">
      <Link to="/suscripciones" className="text-sm text-brand-700 hover:underline">
        ← Volver a suscripciones
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Nueva suscripción</h1>
        <p className="mt-1 text-xs text-slate-500">
          {savedAtLabel !== null ? `Borrador guardado automáticamente a las ${savedAtLabel}` : 'Los cambios se guardan como borrador local mientras escribe (FR-40).'}
        </p>
      </div>

      {draft.pending !== null && (
        <Alert
          tone="info"
          title="Hay un borrador sin guardar de este formulario"
          action={
            <div className="flex shrink-0 gap-2">
              <Button
                onClick={() => {
                  const restored = draft.restore();
                  if (restored !== null) {
                    setValues({ ...EMPTY, ...restored });
                    setDirty(true);
                  }
                }}
                className="px-3 py-1.5 text-xs"
              >
                Recuperar borrador
              </Button>
              <Button variant="secondary" onClick={draft.discard} className="px-3 py-1.5 text-xs">
                Descartar
              </Button>
            </div>
          }
        >
          Guardado el {new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(draft.pending.savedAt))}.
        </Alert>
      )}

      {error !== null && (
        <Alert tone="error" title="No se pudo crear la suscripción" requestId={error.requestId}>
          {error.message} Sus datos se mantienen en el formulario.
        </Alert>
      )}
      {plansError !== null && (
        <Alert tone="error" title="No se pudo cargar el catálogo de planes" requestId={plansError.requestId}>
          {plansError.message}
        </Alert>
      )}

      <form noValidate onSubmit={(e) => void onSubmit(e)} className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-base font-semibold text-slate-900">Cliente</h2>
            {values.clienteId === '' ? (
              <ClientPicker
                label="Cliente de su cartera"
                value={pickerValue}
                onChange={(c) => {
                  if (c !== null) {
                    setValues((current) => ({ ...current, clienteId: c.id, divisa: c.divisa ?? current.divisa }));
                    setDirty(true);
                  }
                }}
              />
            ) : clientLoading && client === null ? (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <Spinner /> Cargando cliente…
              </div>
            ) : client === null ? (
              <Alert tone="warning" title="No se pudo cargar el cliente seleccionado" action={<Button variant="secondary" onClick={() => update('clienteId', '')}>Elegir otro</Button>}>
                Puede que no exista o que no pertenezca a su cartera.
              </Alert>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{client.comercial.nombre}</p>
                    <p className="truncate font-mono text-xs text-slate-500">
                      {client.fiscal?.idFiscal} · {client.fiscal?.divisa}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <ClientStateBadge estado={client.estado} />
                    <button type="button" onClick={() => update('clienteId', '')} className="text-xs font-semibold text-brand-700 hover:underline">
                      Cambiar
                    </button>
                  </div>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Preparación del cliente (RB-04)</p>
                  <ul className="mt-2 grid gap-2 sm:grid-cols-3">
                    <Check ok={client.estado === 'ACTIVO'} label="Cliente activo" />
                    <Check ok={client.billingReadiness.fiscalCompleto} label="Datos fiscales completos" />
                    <Check ok={client.billingReadiness.tieneContactoFacturacionActivo} label="Contacto de facturación activo" />
                  </ul>
                  {!['ACTIVO', 'PENDIENTE_VALIDACION'].includes(client.estado) && (
                    <p className="mt-2 text-sm text-red-700">Este cliente no admite nuevas suscripciones en su estado actual (FR-31).</p>
                  )}
                </div>
              </div>
            )}
            {fieldErrors['clienteId'] !== undefined && <p className="text-xs text-red-600">{fieldErrors['clienteId']}</p>}
          </section>

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-base font-semibold text-slate-900">Plan y tarifa</h2>
            {plans === null && plansError === null ? (
              <TableSkeleton rows={2} />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Plan tarifario" error={fieldErrors['planTarifarioId']}>
                  {(p) => (
                    <select {...p} value={values.planTarifarioId} onChange={(e) => selectPlan(e.target.value)} className={INPUT_CLASS}>
                      <option value="">Seleccione un plan…</option>
                      {(plans ?? []).map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.nombre} — {money(pl.tarifaEstandarCents, pl.divisa)}/mes
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Tramo anual" error={fieldErrors['tramoAnualId']} hint={activeTiers.length === 0 ? 'Este plan no tiene tramos anuales.' : 'Al elegir un tramo se propone su tarifa.'}>
                  {(p) => (
                    <select {...p} value={values.tramoAnualId} onChange={(e) => selectTier(e.target.value)} disabled={activeTiers.length === 0} className={INPUT_CLASS}>
                      <option value="">Sin tramo (tarifa estándar)</option>
                      {activeTiers.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.nombre} — {money(t.tarifaAplicableCents, plan?.divisa)}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Tarifa mensual acordada" error={fieldErrors['tarifaAcordadaCents']} hint={MONEY_INPUT_HINT}>
                  {(p) => <input {...p} inputMode="decimal" value={values.tarifa} onChange={(e) => update('tarifa', e.target.value)} className={INPUT_CLASS} placeholder="650,00" />}
                </Field>
                <Field label="Divisa" error={fieldErrors['divisa']} hint="Por defecto, la divisa fiscal del cliente.">
                  {(p) => (
                    <select {...p} value={values.divisa} onChange={(e) => update('divisa', e.target.value)} className={INPUT_CLASS}>
                      <option value="">{plan?.divisa ?? 'EUR'} (por defecto)</option>
                      {COMMON_CURRENCIES.map(([code, label]) => (
                        <option key={code} value={code}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              </div>
            )}
          </section>

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-base font-semibold text-slate-900">Fechas y condiciones</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Fecha de inicio" error={fieldErrors['fechaInicio']}>
                {(p) => <input {...p} type="date" value={values.fechaInicio} onChange={(e) => update('fechaInicio', e.target.value)} className={INPUT_CLASS} />}
              </Field>
              <Field label="Estrategia de prorrateo" error={fieldErrors['estrategiaProrrateo']}>
                {(p) => (
                  <select {...p} value={values.estrategia} onChange={(e) => update('estrategia', e.target.value as EstrategiaProrrateo)} className={INPUT_CLASS}>
                    {(Object.keys(ESTRATEGIA_LABELS) as EstrategiaProrrateo[]).map((e) => (
                      <option key={e} value={e}>
                        {ESTRATEGIA_LABELS[e]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Días de pago" error={fieldErrors['condicionesPagoDias']} hint="Entre 0 y 180 (opcional).">
                {(p) => (
                  <input {...p} type="number" min={0} max={180} value={values.condicionesPagoDias} onChange={(e) => update('condicionesPagoDias', e.target.value)} className={INPUT_CLASS} />
                )}
              </Field>
              <Field label="Responsable" error={fieldErrors['responsableUsuarioId']}>
                {(p) => (
                  <select {...p} value={values.responsableUsuarioId} onChange={(e) => update('responsableUsuarioId', e.target.value)} className={INPUT_CLASS}>
                    <option value="">Sin responsable específico</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nombre} ({u.email})
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <div className="sm:col-span-2">
                <Field label="Condiciones de pago" error={fieldErrors['condicionesPago']}>
                  {(p) => <textarea {...p} rows={2} value={values.condicionesPago} onChange={(e) => update('condicionesPago', e.target.value)} className={INPUT_CLASS} />}
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Enlace al contrato" error={fieldErrors['enlaceContrato']} hint="URL http:// o https:// (opcional).">
                  {(p) => <input {...p} type="url" value={values.enlaceContrato} onChange={(e) => update('enlaceContrato', e.target.value)} className={INPUT_CLASS} placeholder="https://…" />}
                </Field>
              </div>
            </div>
            <label className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${canActivateNow ? 'border-slate-200' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
              <input
                type="checkbox"
                checked={values.activarInmediatamente}
                disabled={!canActivateNow}
                onChange={(e) => update('activarInmediatamente', e.target.checked)}
                className="mt-0.5"
              />
              <span>
                <span className="font-medium">Activar inmediatamente</span>
                <span className="block text-xs">{activationBlockReason ?? 'La suscripción empezará en estado Activa.'}</span>
              </span>
            </label>
          </section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <section aria-live="polite" className="rounded-xl border border-brand-200 bg-brand-50/40 p-4 shadow-sm sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">Vista previa del prorrateo</h2>
              {previewLoading && <Spinner />}
            </div>
            {preview === null ? (
              <p className="mt-2 text-sm text-slate-500">{previewError ?? 'Indique una tarifa y una fecha de inicio para calcular la primera mensualidad.'}</p>
            ) : (
              <div className="mt-3 space-y-3 text-sm">
                <p className="text-3xl font-semibold tabular-nums text-slate-900">{money(preview.importeProrrateadoCents, preview.divisa)}</p>
                <p className="rounded-lg bg-white px-3 py-2 font-mono text-xs text-slate-800 ring-1 ring-slate-200">{preview.formulaLegible}</p>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Días facturados</dt>
                    <dd className="font-semibold text-slate-900">
                      {preview.diasFacturados} / {preview.diasTotalesMes}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Fin del periodo inicial</dt>
                    <dd className="font-semibold text-slate-900">{preview.fechaFinPeriodoInicial}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-slate-500">Inicio del ciclo ordinario</dt>
                    <dd className="font-semibold text-slate-900">{preview.fechaInicioCicloOrdinario}</dd>
                  </div>
                </dl>
                {preview.esUltimoDiaMes && preview.aplicaProrrateo && (
                  <Alert tone="info">Alta el último día del mes: se factura exactamente 1 día de {preview.diasTotalesMes} (RB-17).</Alert>
                )}
                <p className="text-xs text-slate-500">{preview.desglose}</p>
              </div>
            )}
          </section>
          <div className="flex flex-col gap-2">
            <Button type="submit" busy={submitting} busyLabel="Procesando…" disabled={values.clienteId === '' || values.planTarifarioId === ''}>
              Crear suscripción
            </Button>
            <Button variant="secondary" onClick={() => navigate('/suscripciones')} disabled={submitting}>
              Cancelar
            </Button>
          </div>
        </aside>
      </form>
    </div>
  );
}
