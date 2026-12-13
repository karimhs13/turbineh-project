import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { ClientSummary } from '../../../shared/schemas/clients';
import { CreateQuoteRequestSchema, UpdateQuoteRequestSchema, type DocumentLineInput, type QuoteDetail } from '../../../shared/schemas/quotes';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { createQuote, getQuote, updateQuote } from '../../api/billing';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, INPUT_CLASS, Spinner, TableSkeleton } from '../../components/ui';
import { useFormDraft } from '../../hooks/useFormDraft';
import ClientPicker from '../clients/ClientPicker';
import { ClientStateBadge, COMMON_CURRENCIES, todayBusinessDate } from '../clients/clientUi';
import { computeTotals, issuesToErrors, TotalsSummary } from './billingUi';
import LineItemsEditor, { emptyLine, lineFromDocument, toLineInput, type LineDraft } from './LineItemsEditor';
import { addDaysIso, useBillingReferences } from './useBillingReferences';

interface FormValues {
  clienteId: string;
  fechaCreacion: string;
  fechaValidez: string;
  divisa: string;
  categoriaFacturaId: string;
  centroCosteId: string;
  notas: string;
  lineas: LineDraft[];
}

function emptyValues(clienteId: string): FormValues {
  const today = todayBusinessDate();
  return {
    clienteId,
    fechaCreacion: today,
    fechaValidez: addDaysIso(today, 30),
    divisa: '',
    categoriaFacturaId: '',
    centroCosteId: '',
    notas: '',
    lineas: [emptyLine()],
  };
}

function valuesFromQuote(q: QuoteDetail): FormValues {
  return {
    clienteId: q.clienteId,
    fechaCreacion: q.fechaCreacion,
    fechaValidez: q.fechaValidez,
    divisa: q.divisa,
    categoriaFacturaId: q.categoriaFacturaId ?? '',
    centroCosteId: q.centroCosteId ?? '',
    notas: q.notas ?? '',
    lineas: q.lineas.map(lineFromDocument),
  };
}

/** Alta y edición de presupuestos en BORRADOR (FR-86, FR-40, FR-57, FR-74) con autoguardado y totales en tiempo real. */
export default function QuoteFormPage({ mode }: { mode: 'create' | 'edit' }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [values, setValues] = useState<FormValues>(() => emptyValues(searchParams.get('clienteId') ?? ''));
  const [dirty, setDirty] = useState(false);
  const [quote, setQuote] = useState<QuoteDetail | null>(null);
  const [loadError, setLoadError] = useState<ApiClientError | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [showLineErrors, setShowLineErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const refs = useBillingReferences(values.clienteId);
  const draft = useFormDraft<FormValues>(mode === 'create' ? 'quote:new' : `quote:edit:${id}`, values, { dirty, baseVersion: quote?.version ?? null });

  const loadQuote = useCallback(async () => {
    if (mode !== 'edit') return;
    setLoadError(null);
    try {
      const detail = await getQuote(id);
      setQuote(detail);
      setValues(valuesFromQuote(detail));
      setDirty(false);
      setError(null);
    } catch (caught) {
      setLoadError(toClientError(caught));
    }
  }, [id, mode]);

  useEffect(() => {
    void loadQuote();
  }, [loadQuote]);

  useEffect(() => {
    const divisa = refs.client?.fiscal?.divisa;
    if (divisa !== undefined && values.divisa === '') setValues((current) => ({ ...current, divisa }));
  }, [refs.client, values.divisa]);

  const update = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };

  const divisa = values.divisa || refs.client?.fiscal?.divisa || 'EUR';
  const parsedLines = useMemo(() => values.lineas.map(toLineInput), [values.lineas]);
  const validInputs = parsedLines.map((p) => p.input).filter((i): i is DocumentLineInput => i !== null);
  const totals = useMemo(() => computeTotals(validInputs), [validInputs]);
  const activeCategories = refs.categories.filter((c) => c.activa || c.id === values.categoriaFacturaId);
  const activeCenters = refs.costCenters.filter((c) => c.activo || c.id === values.centroCosteId);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setShowLineErrors(true);
    const lineas = parsedLines.map((p) => p.input);
    if (lineas.some((l) => l === null) || lineas.length === 0) {
      setFieldErrors(lineas.length === 0 ? { lineas: 'Debe añadir al menos una línea al presupuesto.' } : {});
      return;
    }
    const common = {
      fechaValidez: values.fechaValidez,
      divisa,
      categoriaFacturaId: values.categoriaFacturaId || null,
      centroCosteId: values.centroCosteId || null,
      notas: values.notas,
      lineas,
    };
    const parsed =
      mode === 'create'
        ? CreateQuoteRequestSchema.safeParse({ clienteId: values.clienteId, fechaCreacion: values.fechaCreacion, ...common })
        : UpdateQuoteRequestSchema.safeParse({ version: quote?.version ?? 0, ...common });
    if (!parsed.success) {
      setFieldErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const saved = 'clienteId' in parsed.data ? await createQuote(parsed.data) : await updateQuote(id, parsed.data);
      draft.clear();
      toast.show(mode === 'create' ? `Presupuesto ${saved.numeroPresupuesto} creado en borrador.` : 'Presupuesto actualizado.');
      navigate(`/facturacion/presupuestos/${saved.id}`);
    } catch (caught) {
      const apiError = toClientError(caught);
      setError(apiError);
      setFieldErrors(fieldErrorsFrom(apiError));
      setSubmitting(false);
    }
  };

  if (mode === 'edit' && loadError !== null) {
    return (
      <Alert tone="error" title="No se pudo cargar el presupuesto" requestId={loadError.requestId} action={<Button variant="secondary" onClick={() => void loadQuote()}>Reintentar</Button>}>
        {loadError.message}
      </Alert>
    );
  }
  if (mode === 'edit' && quote === null) return <TableSkeleton rows={8} />;
  if (mode === 'edit' && quote !== null && !quote.operacionesPermitidas.includes('editar')) {
    return (
      <Alert tone="warning" title="Este presupuesto ya no es editable" action={<Link to={`/facturacion/presupuestos/${quote.id}`} className="text-sm font-semibold text-brand-700 hover:underline">Ver presupuesto</Link>}>
        Solo los presupuestos en borrador admiten cambios (RB-34).
      </Alert>
    );
  }

  const savedAtLabel = draft.lastSavedAt === null ? null : new Intl.DateTimeFormat('es-ES', { timeStyle: 'medium' }).format(draft.lastSavedAt);
  const pickerValue: ClientSummary | null = null;
  const client = refs.client;

  return (
    <div className="space-y-6">
      <Link to={mode === 'edit' ? `/facturacion/presupuestos/${id}` : '/facturacion/presupuestos'} className="text-sm text-brand-700 hover:underline">
        ← Volver
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          {mode === 'create' ? 'Nuevo presupuesto' : `Editar ${quote?.numeroPresupuesto ?? 'presupuesto'}`}
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          {savedAtLabel !== null ? `Borrador guardado automáticamente a las ${savedAtLabel}` : 'Los cambios se guardan como borrador local mientras escribe (FR-40).'}
        </p>
      </div>

      {draft.pending !== null && (
        <Alert
          tone="info"
          title="Hay un borrador local sin guardar de este formulario"
          action={
            <div className="flex shrink-0 gap-2">
              <Button
                onClick={() => {
                  const restored = draft.restore();
                  if (restored !== null) {
                    setValues({ ...emptyValues(restored.clienteId), ...restored });
                    setDirty(true);
                  }
                }}
                className="px-3 py-1.5 text-xs"
              >
                Restaurar borrador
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
        <Alert
          tone={error.code === 'CONFLICT' ? 'warning' : 'error'}
          title={error.code === 'CONFLICT' ? 'Otro usuario modificó este presupuesto' : 'No se pudo guardar el presupuesto'}
          requestId={error.requestId}
          action={
            error.code === 'CONFLICT' ? (
              <Button variant="secondary" onClick={() => void loadQuote()} className="shrink-0">
                Recargar versión actual
              </Button>
            ) : undefined
          }
        >
          {error.message} Sus datos se mantienen en el formulario.
        </Alert>
      )}

      <form noValidate onSubmit={(e) => void onSubmit(e)} className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-base font-semibold text-slate-900">Cliente</h2>
            {values.clienteId === '' ? (
              <ClientPicker
                label="Cliente de su cartera"
                value={pickerValue}
                onChange={(c) => {
                  if (c !== null) {
                    setValues((current) => ({ ...current, clienteId: c.id, divisa: c.divisa ?? '', centroCosteId: '' }));
                    setDirty(true);
                  }
                }}
              />
            ) : refs.clientLoading && client === null ? (
              <p className="flex items-center gap-2 text-sm text-slate-500">
                <Spinner /> Cargando cliente…
              </p>
            ) : client === null ? (
              <Alert tone="warning" title="No se pudo cargar el cliente" action={mode === 'create' ? <Button variant="secondary" onClick={() => update('clienteId', '')}>Elegir otro</Button> : undefined}>
                {refs.clientError?.message ?? 'Puede que no exista o que no pertenezca a su cartera.'}
              </Alert>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{client.comercial.nombre}</p>
                  <p className="truncate font-mono text-xs text-slate-500">
                    {client.fiscal?.idFiscal} · {client.fiscal?.divisa}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <ClientStateBadge estado={client.estado} />
                  {mode === 'create' && (
                    <button
                      type="button"
                      onClick={() => {
                        setValues((current) => ({ ...current, clienteId: '', centroCosteId: '', divisa: '' }));
                        setDirty(true);
                      }}
                      className="text-xs font-semibold text-brand-700 hover:underline"
                    >
                      Cambiar
                    </button>
                  )}
                </div>
              </div>
            )}
            {fieldErrors['clienteId'] !== undefined && <p className="text-xs text-red-600">{fieldErrors['clienteId']}</p>}
          </section>

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-base font-semibold text-slate-900">Datos del presupuesto</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Fecha de creación" error={fieldErrors['fechaCreacion']} hint={mode === 'edit' ? 'Determina la serie anual: no editable.' : 'Determina la serie PRE del año.'}>
                {(p) => <input {...p} type="date" value={values.fechaCreacion} disabled={mode === 'edit'} onChange={(e) => update('fechaCreacion', e.target.value)} className={INPUT_CLASS} />}
              </Field>
              <Field label="Válido hasta" error={fieldErrors['fechaValidez']}>
                {(p) => <input {...p} type="date" value={values.fechaValidez} onChange={(e) => update('fechaValidez', e.target.value)} className={INPUT_CLASS} />}
              </Field>
              <Field label="Divisa" error={fieldErrors['divisa']}>
                {(p) => (
                  <select {...p} value={values.divisa} onChange={(e) => update('divisa', e.target.value)} className={INPUT_CLASS}>
                    <option value="">{refs.client?.fiscal?.divisa ?? 'EUR'} (divisa del cliente)</option>
                    {COMMON_CURRENCIES.map(([code, label]) => (
                      <option key={code} value={code}>
                        {code} — {label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Categoría" error={fieldErrors['categoriaFacturaId']}>
                {(p) => (
                  <select {...p} value={values.categoriaFacturaId} onChange={(e) => update('categoriaFacturaId', e.target.value)} className={INPUT_CLASS}>
                    <option value="">Sin categoría</option>
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Centro de coste / proyecto" error={fieldErrors['centroCosteId']}>
                {(p) => (
                  <select {...p} value={values.centroCosteId} onChange={(e) => update('centroCosteId', e.target.value)} disabled={client === null} className={INPUT_CLASS}>
                    <option value="">Sin centro de coste</option>
                    {activeCenters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.codigo} — {c.nombre}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <div className="sm:col-span-2">
                <Field label="Notas" error={fieldErrors['notas']}>
                  {(p) => <textarea {...p} rows={2} maxLength={1000} value={values.notas} onChange={(e) => update('notas', e.target.value)} className={INPUT_CLASS} />}
                </Field>
              </div>
            </div>
          </section>

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-base font-semibold text-slate-900">Líneas</h2>
            <LineItemsEditor
              lines={values.lineas}
              onChange={(lineas) => update('lineas', lineas)}
              concepts={refs.concepts}
              divisa={divisa}
              disabled={submitting}
              serverErrors={fieldErrors}
              showErrors={showLineErrors}
            />
            {fieldErrors['lineas'] !== undefined && <p className="text-xs text-red-600">{fieldErrors['lineas']}</p>}
          </section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <section aria-live="polite" className="rounded-xl border border-brand-200 bg-brand-50/40 p-4 shadow-sm sm:p-5">
            <h2 className="mb-3 text-base font-semibold text-slate-900">Resumen</h2>
            <TotalsSummary totals={totals} divisa={divisa} />
          </section>
          <div className="flex flex-col gap-2">
            <Button type="submit" busy={submitting} busyLabel="Procesando…" disabled={values.clienteId === '' || client === null}>
              {mode === 'create' ? 'Crear presupuesto' : 'Guardar cambios'}
            </Button>
            <Button variant="secondary" onClick={() => navigate(mode === 'edit' ? `/facturacion/presupuestos/${id}` : '/facturacion/presupuestos')} disabled={submitting}>
              Cancelar
            </Button>
          </div>
        </aside>
      </form>
    </div>
  );
}
