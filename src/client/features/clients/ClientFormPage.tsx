import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  CreateClientRequestSchema,
  UpdateClientRequestSchema,
  type ClientDetail,
  type DuplicateMatch,
} from '../../../shared/schemas/clients';
import type { DelegationCandidate } from '../../../shared/schemas/delegations';
import type { TagPublic } from '../../../shared/schemas/tags';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { checkDuplicates, createClient, getClient, listDelegationCandidates, listTags, updateClient } from '../../api/clients';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, INPUT_CLASS, Spinner, TableSkeleton } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useFormDraft } from '../../hooks/useFormDraft';
import { ClientStateBadge, COMMON_COUNTRIES, COMMON_CURRENCIES, TagPill } from './clientUi';

interface FormValues {
  comercial: {
    nombre: string;
    sector: string;
    ciudad: string;
    provinciaEstado: string;
    paisComercial: string;
    web: string;
    notasComerciales: string;
  };
  fiscal: {
    idFiscal: string;
    razonSocial: string;
    direccionFiscal: string;
    codigoPostal: string;
    ciudadFiscal: string;
    pais: string;
    divisa: string;
    condicionesPagoDias: string;
  };
  etiquetaIds: string[];
  asignadoAUsuarioId: string;
}

const EMPTY: FormValues = {
  comercial: { nombre: '', sector: '', ciudad: '', provinciaEstado: '', paisComercial: 'ES', web: '', notasComerciales: '' },
  fiscal: { idFiscal: '', razonSocial: '', direccionFiscal: '', codigoPostal: '', ciudadFiscal: '', pais: 'ES', divisa: 'EUR', condicionesPagoDias: '' },
  etiquetaIds: [],
  asignadoAUsuarioId: '',
};

function fromDetail(client: ClientDetail): FormValues {
  return {
    comercial: {
      nombre: client.comercial.nombre,
      sector: client.comercial.sector,
      ciudad: client.comercial.ciudad,
      provinciaEstado: client.comercial.provinciaEstado ?? '',
      paisComercial: client.comercial.paisComercial,
      web: client.comercial.web ?? '',
      notasComerciales: client.comercial.notasComerciales ?? '',
    },
    fiscal: {
      idFiscal: client.fiscal?.idFiscal ?? '',
      razonSocial: client.fiscal?.razonSocial ?? '',
      direccionFiscal: client.fiscal?.direccionFiscal ?? '',
      codigoPostal: client.fiscal?.codigoPostal ?? '',
      ciudadFiscal: client.fiscal?.ciudadFiscal ?? '',
      pais: client.fiscal?.pais ?? '',
      divisa: client.fiscal?.divisa ?? '',
      condicionesPagoDias: client.fiscal?.condicionesPagoDias === null || client.fiscal === null ? '' : String(client.fiscal.condicionesPagoDias),
    },
    etiquetaIds: client.etiquetas.map((t) => t.id),
    asignadoAUsuarioId: client.asignacion?.usuario.id ?? '',
  };
}

function toPayloadParts(values: FormValues) {
  const dias = values.fiscal.condicionesPagoDias.trim();
  return {
    comercial: { ...values.comercial },
    fiscal: { ...values.fiscal, condicionesPagoDias: dias === '' ? null : Number(dias) },
  };
}

function issuesToErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join('.');
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 text-sm text-slate-500">{description}</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function DuplicatePanel({
  matches,
  canReactivate,
  confirmed,
  onConfirmedChange,
  motivo,
  onMotivoChange,
  motivoError,
}: {
  matches: DuplicateMatch[];
  canReactivate: boolean;
  confirmed: boolean;
  onConfirmedChange: (v: boolean) => void;
  motivo: string;
  onMotivoChange: (v: string) => void;
  motivoError?: string | undefined;
}) {
  return (
    <div role="alert" className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-semibold">Posible cliente duplicado: ya existe {matches.length === 1 ? 'una ficha' : `${matches.length} fichas`} con el mismo identificador fiscal.</p>
      <ul className="space-y-2">
        {matches.map((m) => (
          <li key={m.id} className="flex flex-col gap-2 rounded-lg bg-white/70 p-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium text-slate-900">{m.nombre}</p>
              <p className="text-xs text-slate-600">
                {m.razonSocial} · <span className="font-mono">{m.idFiscal}</span> · {m.pais}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ClientStateBadge estado={m.estado} />
              {m.enTuCartera ? (
                <Link to={`/clientes/${m.id}`} className="text-xs font-semibold text-brand-700 hover:underline">
                  {m.estado === 'INACTIVO' && canReactivate ? 'Abrir ficha para reactivarla' : 'Ver ficha'}
                </Link>
              ) : (
                <span className="text-xs text-slate-500">Fuera de su cartera</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p>InvoiceH nunca fusiona fichas automáticamente. Si realmente es una empresa distinta, confírmelo indicando el motivo.</p>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={confirmed} onChange={(e) => onConfirmedChange(e.target.checked)} className="mt-0.5" />
        Confirmar creación/edición como ficha independiente
      </label>
      {confirmed && (
        <Field label="Motivo de la ficha independiente" error={motivoError}>
          {(props) => <input {...props} value={motivo} onChange={(e) => onMotivoChange(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      )}
    </div>
  );
}

/** Alta y edición de clientes (FR-02, FR-40, FR-46, FR-56) con autoguardado de borrador y alerta de duplicados. */
export default function ClientFormPage({ mode }: { mode: 'create' | 'edit' }) {
  const params = useParams();
  const clientId = mode === 'edit' ? (params['id'] ?? '') : null;
  const navigate = useNavigate();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const canAssign = hasPermission('clients.assign');
  const canReactivate = hasPermission('clients.update_all');

  const [original, setOriginal] = useState<ClientDetail | null>(null);
  const [loadError, setLoadError] = useState<ApiClientError | null>(null);
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [dirty, setDirty] = useState(false);
  const [tags, setTags] = useState<TagPublic[]>([]);
  const [users, setUsers] = useState<DelegationCandidate[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [matches, setMatches] = useState<DuplicateMatch[]>([]);
  const [checkingDup, setCheckingDup] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [motivoDuplicado, setMotivoDuplicado] = useState('');

  const draftKey = mode === 'create' ? 'client:new' : `client:edit:${clientId ?? ''}`;
  const draft = useFormDraft<FormValues>(draftKey, values, { dirty, baseVersion: original?.version ?? null });

  const loadClient = useCallback(async () => {
    if (clientId === null) return;
    setLoadError(null);
    try {
      const client = await getClient(clientId);
      setOriginal(client);
      setValues(fromDetail(client));
      setDirty(false);
    } catch (caught) {
      setLoadError(toClientError(caught));
    }
  }, [clientId]);

  useEffect(() => {
    void loadClient();
    listTags()
      .then(setTags)
      .catch(() => setTags([]));
    if (mode === 'create' && canAssign) {
      listDelegationCandidates()
        .then(setUsers)
        .catch(() => setUsers([]));
    }
  }, [loadClient, mode, canAssign]);

  const update = <S extends 'comercial' | 'fiscal'>(section: S, field: keyof FormValues[S], value: string) => {
    setValues((current) => ({ ...current, [section]: { ...current[section], [field]: value } }));
    setDirty(true);
  };

  // Comprobación de duplicados en tiempo real (debounced) por identificador fiscal.
  const debouncedIdFiscal = useDebouncedValue(values.fiscal.idFiscal.trim(), 500);
  useEffect(() => {
    const unchanged = original !== null && debouncedIdFiscal === (original.fiscal?.idFiscal ?? '');
    if (debouncedIdFiscal.length < 3 || unchanged) {
      setMatches([]);
      setConfirmDuplicate(false);
      setMotivoDuplicado('');
      return undefined;
    }
    const controller = new AbortController();
    setCheckingDup(true);
    checkDuplicates(debouncedIdFiscal, clientId ?? undefined, controller.signal)
      .then((result) => {
        setMatches(result.matches);
        if (result.matches.length === 0) {
          setConfirmDuplicate(false);
          setMotivoDuplicado('');
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setCheckingDup(false);
      });
    return () => controller.abort();
  }, [debouncedIdFiscal, clientId, original]);

  const toggleTag = (id: string) => {
    setValues((current) => ({
      ...current,
      etiquetaIds: current.etiquetaIds.includes(id) ? current.etiquetaIds.filter((t) => t !== id) : [...current.etiquetaIds, id],
    }));
    setDirty(true);
  };

  const versionChangedSinceDraft = draft.pending !== null && original !== null && draft.pending.baseVersion !== null && draft.pending.baseVersion !== original.version;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    const parts = toPayloadParts(values);
    const duplicateFields = matches.length > 0 && confirmDuplicate ? { confirmarDuplicado: true, motivoDuplicado } : {};

    if (mode === 'create') {
      const parsed = CreateClientRequestSchema.safeParse({
        ...parts,
        etiquetaIds: values.etiquetaIds,
        ...(canAssign ? { asignadoAUsuarioId: values.asignadoAUsuarioId === '' ? null : values.asignadoAUsuarioId } : {}),
        ...duplicateFields,
      });
      if (!parsed.success) {
        setFieldErrors(issuesToErrors(parsed.error.issues));
        return;
      }
      setFieldErrors({});
      setSubmitting(true);
      try {
        const created = await createClient(parsed.data);
        draft.clear();
        toast.show(`Cliente «${created.comercial.nombre}» creado en estado Pendiente de validación.`);
        navigate(`/clientes/${created.id}`, { replace: true });
      } catch (caught) {
        handleError(toClientError(caught));
      }
      return;
    }

    if (original === null) return;
    const parsed = UpdateClientRequestSchema.safeParse({ ...parts, version: original.version, ...duplicateFields });
    if (!parsed.success) {
      setFieldErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const saved = await updateClient(original.id, parsed.data);
      draft.clear();
      toast.show('Cambios de la ficha guardados.');
      navigate(`/clientes/${saved.id}`, { replace: true });
    } catch (caught) {
      handleError(toClientError(caught));
    }
  };

  // Ante cualquier error se conservan todos los datos escritos (NFR-49).
  const handleError = (clientError: ApiClientError) => {
    setSubmitting(false);
    setError(clientError);
    setFieldErrors(fieldErrorsFrom(clientError));
    if (clientError.details?.['conflictType'] === 'DUPLICATE_FISCAL_ID' && Array.isArray(clientError.details['matches'])) {
      setMatches(clientError.details['matches'] as DuplicateMatch[]);
    }
  };

  const reloadServerVersion = async () => {
    if (clientId === null) return;
    try {
      const fresh = await getClient(clientId);
      setOriginal(fresh);
      setError(null);
      toast.show(`Versión ${fresh.version} cargada. Sus cambios se mantienen en el formulario; revíselos antes de guardar.`, { tone: 'info' });
    } catch (caught) {
      setError(toClientError(caught));
    }
  };

  const savedAtLabel = useMemo(
    () => (draft.lastSavedAt === null ? null : new Intl.DateTimeFormat('es-ES', { timeStyle: 'medium' }).format(draft.lastSavedAt)),
    [draft.lastSavedAt],
  );

  if (mode === 'edit' && loadError !== null) {
    return (
      <Alert tone="error" title="No se pudo cargar la ficha" requestId={loadError.requestId} action={<Button variant="secondary" onClick={() => void loadClient()}>Reintentar</Button>}>
        {loadError.message}
      </Alert>
    );
  }
  if (mode === 'edit' && original === null) return <TableSkeleton rows={6} />;

  const err = (path: string) => fieldErrors[path];
  const isVersionConflict = error?.code === 'CONFLICT' && error.details?.['conflictType'] === 'VERSION_MISMATCH';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link to={clientId ? `/clientes/${clientId}` : '/clientes'} className="text-sm text-brand-700 hover:underline">
            ← {clientId ? 'Volver a la ficha' : 'Volver al directorio'}
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            {mode === 'create' ? 'Nuevo cliente' : `Editar «${original?.comercial.nombre ?? ''}»`}
          </h1>
        </div>
        <p className="text-xs text-slate-500" aria-live="polite">
          {savedAtLabel !== null ? `Borrador guardado automáticamente a las ${savedAtLabel}` : 'Los cambios se guardan como borrador local mientras escribe.'}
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
                    setValues(restored);
                    setDirty(true);
                  }
                }}
                className="px-3 py-1.5 text-xs"
              >
                Recuperar
              </Button>
              <Button variant="secondary" onClick={draft.discard} className="px-3 py-1.5 text-xs">
                Descartar
              </Button>
            </div>
          }
        >
          Guardado el {new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(draft.pending.savedAt))}.
          {versionChangedSinceDraft && ' Atención: la ficha ha cambiado en el servidor desde que se guardó este borrador.'}
        </Alert>
      )}

      {error !== null && (
        <Alert
          tone={error.code === 'CONFLICT' ? 'warning' : 'error'}
          requestId={error.requestId}
          action={
            isVersionConflict ? (
              <Button variant="secondary" onClick={() => void reloadServerVersion()} className="shrink-0">
                Cargar versión actual
              </Button>
            ) : undefined
          }
        >
          {error.message}
        </Alert>
      )}

      <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-6">
        <Section title="1. Datos comerciales" description="Cómo se conoce a la empresa en el día a día. No se usan en la factura.">
          <Field label="Nombre comercial" error={err('comercial.nombre')}>
            {(p) => <input {...p} value={values.comercial.nombre} onChange={(e) => update('comercial', 'nombre', e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <Field label="Sector" error={err('comercial.sector')}>
            {(p) => <input {...p} value={values.comercial.sector} onChange={(e) => update('comercial', 'sector', e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <Field label="Ciudad" error={err('comercial.ciudad')}>
            {(p) => <input {...p} value={values.comercial.ciudad} onChange={(e) => update('comercial', 'ciudad', e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <Field label="Provincia / estado (opcional)" error={err('comercial.provinciaEstado')}>
            {(p) => (
              <input {...p} value={values.comercial.provinciaEstado} onChange={(e) => update('comercial', 'provinciaEstado', e.target.value)} className={INPUT_CLASS} />
            )}
          </Field>
          <Field label="País comercial (ISO-2)" error={err('comercial.paisComercial')} hint="Elija uno o escriba cualquier código ISO de 2 letras.">
            {(p) => (
              <input
                {...p}
                list="paises-iso"
                maxLength={2}
                value={values.comercial.paisComercial}
                onChange={(e) => update('comercial', 'paisComercial', e.target.value.toUpperCase())}
                className={INPUT_CLASS}
              />
            )}
          </Field>
          <Field label="Web (opcional)" error={err('comercial.web')}>
            {(p) => (
              <input {...p} type="url" placeholder="https://" value={values.comercial.web} onChange={(e) => update('comercial', 'web', e.target.value)} className={INPUT_CLASS} />
            )}
          </Field>
          <div className="sm:col-span-2">
            <Field label="Notas comerciales (opcional)" error={err('comercial.notasComerciales')}>
              {(p) => (
                <textarea
                  {...p}
                  rows={3}
                  value={values.comercial.notasComerciales}
                  onChange={(e) => update('comercial', 'notasComerciales', e.target.value)}
                  className={INPUT_CLASS}
                />
              )}
            </Field>
          </div>
          {mode === 'create' && tags.length > 0 && (
            <fieldset className="sm:col-span-2">
              <legend className="text-sm font-medium text-slate-700">Etiquetas operativas iniciales</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {tags.map((t) => (
                  <label key={t.id} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-1 py-0.5">
                    <input type="checkbox" checked={values.etiquetaIds.includes(t.id)} onChange={() => toggleTag(t.id)} />
                    <TagPill tag={t} />
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {mode === 'create' && canAssign && (
            <Field label="Responsable inicial de cartera" error={err('asignadoAUsuarioId')}>
              {(p) => (
                <select
                  {...p}
                  value={values.asignadoAUsuarioId}
                  onChange={(e) => {
                    setValues((c) => ({ ...c, asignadoAUsuarioId: e.target.value }));
                    setDirty(true);
                  }}
                  className={INPUT_CLASS}
                >
                  <option value="">Sin asignar</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nombre} ({u.email})
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
        </Section>

        <Section title="2. Datos fiscales internacionales" description="Datos legales que aparecerán en las facturas. Admite identificadores y direcciones de cualquier país.">
          <Field
            label="Identificador fiscal"
            error={err('fiscal.idFiscal')}
            hint={checkingDup ? <span className="inline-flex items-center gap-1"><Spinner className="h-3 w-3 border-2" /> Comprobando duplicados…</span> : 'NIF/CIF, VAT, UID, EIN, RFC…'}
          >
            {(p) => <input {...p} value={values.fiscal.idFiscal} onChange={(e) => update('fiscal', 'idFiscal', e.target.value)} className={`${INPUT_CLASS} font-mono`} />}
          </Field>
          <Field label="Razón social" error={err('fiscal.razonSocial')}>
            {(p) => <input {...p} value={values.fiscal.razonSocial} onChange={(e) => update('fiscal', 'razonSocial', e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <div className="sm:col-span-2">
            <Field label="Dirección fiscal" error={err('fiscal.direccionFiscal')}>
              {(p) => <input {...p} value={values.fiscal.direccionFiscal} onChange={(e) => update('fiscal', 'direccionFiscal', e.target.value)} className={INPUT_CLASS} />}
            </Field>
          </div>
          <Field label="Código postal (opcional)" error={err('fiscal.codigoPostal')}>
            {(p) => <input {...p} value={values.fiscal.codigoPostal} onChange={(e) => update('fiscal', 'codigoPostal', e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <Field label="Ciudad fiscal" error={err('fiscal.ciudadFiscal')}>
            {(p) => <input {...p} value={values.fiscal.ciudadFiscal} onChange={(e) => update('fiscal', 'ciudadFiscal', e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <Field label="País fiscal (ISO-2)" error={err('fiscal.pais')}>
            {(p) => (
              <input
                {...p}
                list="paises-iso"
                maxLength={2}
                value={values.fiscal.pais}
                onChange={(e) => update('fiscal', 'pais', e.target.value.toUpperCase())}
                className={INPUT_CLASS}
              />
            )}
          </Field>
          <Field label="Divisa (ISO-4217)" error={err('fiscal.divisa')}>
            {(p) => (
              <input
                {...p}
                list="divisas-iso"
                maxLength={3}
                value={values.fiscal.divisa}
                onChange={(e) => update('fiscal', 'divisa', e.target.value.toUpperCase())}
                className={INPUT_CLASS}
              />
            )}
          </Field>
          <Field label="Condiciones de pago particulares (días, opcional)" error={err('fiscal.condicionesPagoDias')}>
            {(p) => (
              <input
                {...p}
                type="number"
                inputMode="numeric"
                min={0}
                max={180}
                value={values.fiscal.condicionesPagoDias}
                onChange={(e) => update('fiscal', 'condicionesPagoDias', e.target.value)}
                className={INPUT_CLASS}
              />
            )}
          </Field>
        </Section>

        <datalist id="paises-iso">
          {COMMON_COUNTRIES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </datalist>
        <datalist id="divisas-iso">
          {COMMON_CURRENCIES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </datalist>

        {matches.length > 0 && (
          <DuplicatePanel
            matches={matches}
            canReactivate={canReactivate}
            confirmed={confirmDuplicate}
            onConfirmedChange={setConfirmDuplicate}
            motivo={motivoDuplicado}
            onMotivoChange={setMotivoDuplicado}
            motivoError={err('motivoDuplicado')}
          />
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => navigate(clientId ? `/clientes/${clientId}` : '/clientes')} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" busy={submitting} busyLabel="Guardando…" disabled={matches.length > 0 && !confirmDuplicate}>
            {mode === 'create' ? 'Crear cliente' : 'Guardar cambios'}
          </Button>
        </div>
      </form>
    </div>
  );
}
