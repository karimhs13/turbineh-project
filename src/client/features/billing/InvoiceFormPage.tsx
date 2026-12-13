import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { ClientSummary } from '../../../shared/schemas/clients';
import { CreateInvoiceRequestSchema, UpdateInvoiceRequestSchema, type InvoiceDetail } from '../../../shared/schemas/invoices';
import type { DocumentLineInput } from '../../../shared/schemas/quotes';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { createInvoice, getInvoice, updateInvoice } from '../../api/billing';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, INPUT_CLASS, Spinner, TableSkeleton } from '../../components/ui';
import { useFormDraft } from '../../hooks/useFormDraft';
import ClientPicker from '../clients/ClientPicker';
import { ClientStateBadge, COMMON_CURRENCIES, formatBusinessDate, todayBusinessDate } from '../clients/clientUi';
import { approvalWarnings, computeTotals, issuesToErrors, TotalsSummary } from './billingUi';
import LineItemsEditor, { emptyLine, lineFromDocument, toLineInput, type LineDraft } from './LineItemsEditor';
import { addDaysIso, useBillingReferences } from './useBillingReferences';

interface FormValues {
  clienteId: string;
  divisa: string;
  categoriaFacturaId: string;
  centroCosteId: string;
  fechaEmisionPrevista: string;
  vencimientoManual: boolean;
  fechaVencimiento: string;
  periodoFacturado: string;
  notas: string;
  lineas: LineDraft[];
}

function emptyValues(clienteId: string): FormValues {
  return {
    clienteId,
    divisa: '',
    categoriaFacturaId: '',
    centroCosteId: '',
    fechaEmisionPrevista: todayBusinessDate(),
    vencimientoManual: false,
    fechaVencimiento: '',
    periodoFacturado: '',
    notas: '',
    lineas: [emptyLine()],
  };
}

function valuesFromInvoice(invoice: InvoiceDetail): FormValues {
  return {
    clienteId: invoice.clienteId,
    divisa: invoice.divisa,
    categoriaFacturaId: invoice.categoriaFacturaId ?? '',
    centroCosteId: invoice.centroCosteId ?? '',
    fechaEmisionPrevista: invoice.fechaEmision ?? todayBusinessDate(),
    vencimientoManual: invoice.fechaVencimientoPersonalizada,
    fechaVencimiento: invoice.fechaVencimiento,
    periodoFacturado: invoice.periodoFacturado ?? '',
    notas: invoice.notas ?? '',
    lineas: invoice.lineas.map(lineFromDocument),
  };
}

/**
 * Alta y edición de facturas puntuales en BORRADOR (FR-05, FR-40, FR-49, FR-57, FR-74, RB-21): autoguardado local,
 * selector de catálogo, resumen al céntimo en tiempo real y aviso dinámico de reglas de aprobación.
 */
export default function InvoiceFormPage({ mode }: { mode: 'create' | 'edit' }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [values, setValues] = useState<FormValues>(() => emptyValues(searchParams.get('clienteId') ?? ''));
  const [dirty, setDirty] = useState(false);
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  const [loadError, setLoadError] = useState<ApiClientError | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [showLineErrors, setShowLineErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const refs = useBillingReferences(values.clienteId);

  const draft = useFormDraft<FormValues>(mode === 'create' ? 'invoice:new' : `invoice:edit:${id}`, values, {
    dirty,
    baseVersion: invoice?.version ?? null,
  });

  const loadInvoice = useCallback(async () => {
    if (mode !== 'edit') return;
    setLoadError(null);
    try {
      const detail = await getInvoice(id);
      setInvoice(detail);
      setValues(valuesFromInvoice(detail));
      setDirty(false);
      setError(null);
    } catch (caught) {
      setLoadError(toClientError(caught));
    }
  }, [id, mode]);

  useEffect(() => {
    void loadInvoice();
  }, [loadInvoice]);

  const update = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };

  // Divisa fiscal del cliente por defecto (FR-29).
  useEffect(() => {
    const divisa = refs.client?.fiscal?.divisa;
    if (divisa !== undefined && values.divisa === '') setValues((current) => ({ ...current, divisa }));
  }, [refs.client, values.divisa]);

  const plazoDias = refs.client?.fiscal?.condicionesPagoDias ?? refs.config?.plazoPagoDefectoDias ?? null;
  const vencimientoPorDefecto = plazoDias === null ? '' : addDaysIso(values.fechaEmisionPrevista, plazoDias);
  const vencimientoPersonalizado = values.vencimientoManual && values.fechaVencimiento !== '' && values.fechaVencimiento !== vencimientoPorDefecto;
  const divisa = values.divisa || refs.client?.fiscal?.divisa || refs.config?.divisaBase || 'EUR';

  const parsedLines = useMemo(() => values.lineas.map(toLineInput), [values.lineas]);
  const validInputs = parsedLines.map((p) => p.input).filter((i): i is DocumentLineInput => i !== null);
  const totals = useMemo(() => computeTotals(validInputs), [validInputs]);
  const warnings = approvalWarnings(totals, refs.config, { divisa, vencimientoPersonalizado });

  const activeCategories = refs.categories.filter((c) => c.activa || c.id === values.categoriaFacturaId);
  const activeCenters = refs.costCenters.filter((c) => c.activo || c.id === values.centroCosteId);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setShowLineErrors(true);
    const lineas = parsedLines.map((p) => p.input);
    if (lineas.some((l) => l === null) || lineas.length === 0) {
      setFieldErrors(lineas.length === 0 ? { lineas: 'La factura debe contener al menos una línea.' } : {});
      return;
    }
    const common = {
      divisa,
      categoriaFacturaId: values.categoriaFacturaId || null,
      centroCosteId: values.centroCosteId || null,
      fechaEmisionPrevista: values.fechaEmisionPrevista,
      fechaVencimiento: values.vencimientoManual && values.fechaVencimiento !== '' ? values.fechaVencimiento : null,
      periodoFacturado: values.periodoFacturado || null,
      notas: values.notas,
      lineas,
    };
    const parsed =
      mode === 'create'
        ? CreateInvoiceRequestSchema.safeParse({ clienteId: values.clienteId, ...common })
        : UpdateInvoiceRequestSchema.safeParse({ version: invoice?.version ?? 0, ...common });
    if (!parsed.success) {
      setFieldErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const saved = 'clienteId' in parsed.data ? await createInvoice(parsed.data) : await updateInvoice(id, parsed.data);
      draft.clear();
      toast.show(
        saved.requiereAprobacion
          ? 'Borrador guardado. Requiere aprobación antes de emitirse.'
          : mode === 'create'
            ? 'Factura puntual creada en borrador (sin número de serie).'
            : 'Borrador actualizado.',
      );
      navigate(`/facturacion/${saved.id}`);
    } catch (caught) {
      const apiError = toClientError(caught);
      setError(apiError);
      setFieldErrors(fieldErrorsFrom(apiError));
      setSubmitting(false);
    }
  };

  if (mode === 'edit' && loadError !== null) {
    return (
      <Alert tone="error" title="No se pudo cargar la factura" requestId={loadError.requestId} action={<Button variant="secondary" onClick={() => void loadInvoice()}>Reintentar</Button>}>
        {loadError.message}
      </Alert>
    );
  }
  if (mode === 'edit' && invoice === null) return <TableSkeleton rows={8} />;
  if (mode === 'edit' && invoice !== null && !invoice.operacionesPermitidas.includes('editar')) {
    return (
      <Alert tone="warning" title="Esta factura ya no es editable" action={<Link to={`/facturacion/${invoice.id}`} className="text-sm font-semibold text-brand-700 hover:underline">Ver ficha</Link>}>
        Solo los borradores admiten edición. Una factura emitida es inmutable: cualquier corrección legal requiere una factura rectificativa (RB-15).
      </Alert>
    );
  }

  const savedAtLabel = draft.lastSavedAt === null ? null : new Intl.DateTimeFormat('es-ES', { timeStyle: 'medium' }).format(draft.lastSavedAt);
  const pickerValue: ClientSummary | null = null;
  const client = refs.client;

  return (
    <div className="space-y-6">
      <Link to={mode === 'edit' ? `/facturacion/${id}` : '/facturacion'} className="text-sm text-brand-700 hover:underline">
        ← {mode === 'edit' ? 'Volver a la factura' : 'Volver a facturas'}
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{mode === 'create' ? 'Nueva factura puntual' : 'Editar borrador de factura'}</h1>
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
          Guardado el {new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(draft.pending.savedAt))}
          {mode === 'edit' && draft.pending.baseVersion !== null && invoice !== null && draft.pending.baseVersion !== invoice.version
            ? ' sobre una versión anterior de la factura.'
            : '.'}
        </Alert>
      )}

      {error !== null && (
        <Alert
          tone={error.code === 'CONFLICT' ? 'warning' : 'error'}
          title={error.code === 'CONFLICT' ? 'Otro usuario modificó esta factura' : 'No se pudo guardar la factura'}
          requestId={error.requestId}
          action={
            error.code === 'CONFLICT' ? (
              <Button variant="secondary" onClick={() => void loadInvoice()} className="shrink-0">
                Recargar versión actual
              </Button>
            ) : undefined
          }
        >
          {error.message} {error.code === 'CONFLICT' ? 'Sus cambios siguen guardados como borrador local.' : 'Sus datos se mantienen en el formulario.'}
        </Alert>
      )}
      {refs.catalogError !== null && (
        <Alert tone="error" title="No se pudo cargar la configuración de facturación" requestId={refs.catalogError.requestId}>
          {refs.catalogError.message}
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
              <Alert
                tone="warning"
                title="No se pudo cargar el cliente seleccionado"
                action={mode === 'create' ? <Button variant="secondary" onClick={() => update('clienteId', '')}>Elegir otro</Button> : undefined}
              >
                {refs.clientError?.message ?? 'Puede que no exista o que no pertenezca a su cartera.'}
              </Alert>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{client.comercial.nombre}</p>
                    <p className="truncate font-mono text-xs text-slate-500">
                      {client.fiscal?.idFiscal} · {client.fiscal?.divisa} · plazo {client.fiscal?.condicionesPagoDias ?? refs.config?.plazoPagoDefectoDias ?? '—'} días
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
                {client.estado !== 'ACTIVO' && (
                  <Alert tone="warning">
                    El cliente no está ACTIVO: podrá guardar el borrador, pero la emisión quedará bloqueada hasta su activación (FR-31, RB-04).
                  </Alert>
                )}
              </div>
            )}
            {fieldErrors['clienteId'] !== undefined && <p className="text-xs text-red-600">{fieldErrors['clienteId']}</p>}
          </section>

          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-base font-semibold text-slate-900">Datos de la factura</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Divisa" error={fieldErrors['divisa']} hint="Por defecto, la divisa fiscal del cliente (FR-29).">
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
                        {c.activa ? '' : ' (desactivada)'}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Centro de coste / proyecto" error={fieldErrors['centroCosteId']} hint={client !== null && activeCenters.length === 0 ? 'El cliente no tiene centros de coste activos.' : 'Solo centros activos de este cliente (FR-23).'}>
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
              <Field label="Fecha de emisión prevista" error={fieldErrors['fechaEmisionPrevista']}>
                {(p) => <input {...p} type="date" value={values.fechaEmisionPrevista} onChange={(e) => update('fechaEmisionPrevista', e.target.value)} className={INPUT_CLASS} />}
              </Field>
              <div className="space-y-1 sm:col-span-2">
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={values.vencimientoManual}
                    onChange={(e) => {
                      setValues((current) => ({ ...current, vencimientoManual: e.target.checked, fechaVencimiento: current.fechaVencimiento || vencimientoPorDefecto }));
                      setDirty(true);
                    }}
                    className="mt-0.5"
                  />
                  <span>
                    <span className="font-medium text-slate-700">Modificar la fecha de vencimiento</span>
                    <span className="block text-xs text-slate-500">
                      Por defecto: {vencimientoPorDefecto ? formatBusinessDate(vencimientoPorDefecto) : '—'} (emisión + {plazoDias ?? '—'} días pactados, RB-21).
                    </span>
                  </span>
                </label>
                {values.vencimientoManual && (
                  <Field label="Fecha de vencimiento" error={fieldErrors['fechaVencimiento']} hint="Una fecha distinta del plazo pactado exige aprobación previa (FR-49).">
                    {(p) => <input {...p} type="date" value={values.fechaVencimiento} onChange={(e) => update('fechaVencimiento', e.target.value)} className={`${INPUT_CLASS} sm:max-w-xs`} />}
                  </Field>
                )}
              </div>
              <Field label="Periodo facturado (opcional)" error={fieldErrors['periodoFacturado']}>
                {(p) => <input {...p} type="date" value={values.periodoFacturado} onChange={(e) => update('periodoFacturado', e.target.value)} className={INPUT_CLASS} />}
              </Field>
              <div className="sm:col-span-2">
                <Field label="Notas visibles en el documento" error={fieldErrors['notas']}>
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
            <h2 className="mb-3 text-base font-semibold text-slate-900">Resumen financiero</h2>
            <TotalsSummary totals={totals} divisa={divisa} />
            {validInputs.length !== values.lineas.length && (
              <p className="mt-2 text-xs text-amber-700">Hay líneas incompletas que no se incluyen en el resumen.</p>
            )}
            {warnings.length > 0 && (
              <div className="mt-3">
                <Alert tone="warning" title="Requerirá aprobación antes de emitir">
                  <ul className="list-disc space-y-1 pl-5">
                    {warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </Alert>
              </div>
            )}
          </section>
          <div className="flex flex-col gap-2">
            <Button type="submit" busy={submitting} busyLabel="Procesando…" disabled={values.clienteId === '' || client === null}>
              {mode === 'create' ? 'Guardar borrador' : 'Guardar cambios'}
            </Button>
            <Button variant="secondary" onClick={() => navigate(mode === 'edit' ? `/facturacion/${id}` : '/facturacion')} disabled={submitting}>
              Cancelar
            </Button>
          </div>
        </aside>
      </form>
    </div>
  );
}
