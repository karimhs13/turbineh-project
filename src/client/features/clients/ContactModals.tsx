import { useEffect, useState, type FormEvent } from 'react';
import {
  IdiomaContactoSchema,
  RolContactoSchema,
  type ClientContactLink,
  type ContactPublic,
  type IdiomaContacto,
  type RolContacto,
} from '../../../shared/schemas/contacts';
import { fieldErrorsFrom, toClientError, type ApiClientError } from '../../api/client';
import { linkContact, listContacts, setContactActive, updateContact, updateLink } from '../../api/clients';
import { Alert, Button, Field, INPUT_CLASS, Modal, Spinner } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { IDIOMA_LABELS, ROL_CONTACTO_LABELS } from './clientUi';

const E164 = /^\+[1-9]\d{6,14}$/;
const looksValidPhone = (raw: string) => E164.test(raw.replace(/[\s()-]+/g, ''));

function RolIdiomaFields({
  rol,
  idioma,
  onRol,
  onIdioma,
}: {
  rol: RolContacto;
  idioma: IdiomaContacto;
  onRol: (r: RolContacto) => void;
  onIdioma: (i: IdiomaContacto) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Rol en esta empresa">
        {(p) => (
          <select {...p} value={rol} onChange={(e) => onRol(RolContactoSchema.parse(e.target.value))} className={INPUT_CLASS}>
            {RolContactoSchema.options.map((r) => (
              <option key={r} value={r}>
                {ROL_CONTACTO_LABELS[r]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Idioma de comunicación">
        {(p) => (
          <select {...p} value={idioma} onChange={(e) => onIdioma(IdiomaContactoSchema.parse(e.target.value))} className={INPUT_CLASS}>
            {IdiomaContactoSchema.options.map((i) => (
              <option key={i} value={i}>
                {IDIOMA_LABELS[i]}
              </option>
            ))}
          </select>
        )}
      </Field>
    </div>
  );
}

function ConsentCheckbox({ checked, onChange, phoneValid }: { checked: boolean; onChange: (v: boolean) => void; phoneValid: boolean }) {
  return (
    <div className="space-y-1">
      <label className="flex items-start gap-2 text-sm text-slate-800">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5" />
        La persona ha dado su consentimiento explícito para recibir avisos por WhatsApp en nombre de esta empresa
      </label>
      {!phoneValid && (
        <p className="text-xs text-amber-700">Requiere un teléfono válido en formato internacional (p. ej. +34600111222).</p>
      )}
    </div>
  );
}

/** Alta de contacto en un cliente: crear una persona nueva o vincular una existente (N:M, A-10). */
export function AddContactModal({ clientId, onClose, onDone }: { clientId: string; onClose: () => void; onDone: (link: ClientContactLink) => void }) {
  const [tab, setTab] = useState<'new' | 'existing'>('new');
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [telefono, setTelefono] = useState('');
  const [rol, setRol] = useState<RolContacto>('FACTURACION');
  const [idioma, setIdioma] = useState<IdiomaContacto>('es');
  const [consent, setConsent] = useState(false);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<ContactPublic[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<{ id: string; nombre: string; email: string; telefonoValido: boolean } | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const debounced = useDebouncedValue(search.trim(), 300);

  useEffect(() => {
    if (tab !== 'existing') return undefined;
    const controller = new AbortController();
    setSearching(true);
    listContacts({ search: debounced, activo: 'true', pageSize: 10 }, controller.signal)
      .then((data) => setResults(data.items))
      .catch(() => setResults([]))
      .finally(() => {
        if (!controller.signal.aborted) setSearching(false);
      });
    return () => controller.abort();
  }, [debounced, tab]);

  const existingFromConflict = (() => {
    const existing = error?.details?.['existingContact'];
    if (existing !== null && typeof existing === 'object' && 'id' in existing && 'nombre' in existing && 'email' in existing) {
      return { id: String(existing.id), nombre: String(existing.nombre), email: String(existing.email) };
    }
    return null;
  })();

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    if (tab === 'existing' && selected === null) return;
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const link =
        tab === 'new'
          ? await linkContact(clientId, { mode: 'new', nombre, email, telefono: telefono.trim() === '' ? null : telefono, rol, idioma, consentimientoWhatsApp: consent })
          : await linkContact(clientId, { mode: 'existing', personaContactoId: selected?.id ?? '', rol, idioma, consentimientoWhatsApp: consent });
      onDone(link);
    } catch (caught) {
      const clientError = toClientError(caught);
      setError(clientError);
      setFieldErrors(fieldErrorsFrom(clientError));
      setSubmitting(false);
    }
  };

  const tabButton = (value: 'new' | 'existing', label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === value}
      onClick={() => {
        setTab(value);
        setError(null);
      }}
      className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${tab === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
    >
      {label}
    </button>
  );

  return (
    <Modal
      title="Añadir contacto"
      description="Una misma persona puede representar a varias empresas con rol, idioma y consentimiento distintos en cada una."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="add-contact-form" busy={submitting} busyLabel="Guardando…" disabled={tab === 'existing' && selected === null}>
            {tab === 'new' ? 'Crear y vincular' : 'Vincular contacto'}
          </Button>
        </>
      }
    >
      <div role="tablist" className="mb-4 flex gap-1 rounded-lg bg-slate-100 p-1">
        {tabButton('new', 'Crear nuevo contacto')}
        {tabButton('existing', 'Vincular contacto existente')}
      </div>
      <form id="add-contact-form" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert
            tone="error"
            requestId={error.requestId}
            action={
              existingFromConflict !== null ? (
                <Button
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => {
                    setSelected({ ...existingFromConflict, telefonoValido: false });
                    setTab('existing');
                    setError(null);
                  }}
                >
                  Vincular «{existingFromConflict.nombre}»
                </Button>
              ) : undefined
            }
          >
            {error.message}
          </Alert>
        )}
        {tab === 'new' ? (
          <>
            <Field label="Nombre completo" error={fieldErrors['nombre']}>
              {(p) => <input {...p} value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT_CLASS} />}
            </Field>
            <Field label="Correo electrónico" error={fieldErrors['email']}>
              {(p) => <input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT_CLASS} />}
            </Field>
            <Field label="Teléfono (opcional)" error={fieldErrors['telefono']} hint="Formato internacional para habilitar WhatsApp, p. ej. +34600111222.">
              {(p) => <input {...p} type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} className={INPUT_CLASS} />}
            </Field>
          </>
        ) : selected !== null ? (
          <div className="flex items-center justify-between rounded-lg border border-slate-300 px-3 py-2">
            <div>
              <p className="text-sm font-medium text-slate-900">{selected.nombre}</p>
              <p className="text-xs text-slate-500">{selected.email}</p>
            </div>
            <button type="button" onClick={() => setSelected(null)} className="text-xs font-semibold text-brand-700 hover:underline">
              Cambiar
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre o correo" aria-label="Buscar contacto" className={INPUT_CLASS} />
            <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {searching && (
                <li className="flex items-center gap-2 px-3 py-2 text-xs text-slate-500">
                  <Spinner /> Buscando…
                </li>
              )}
              {!searching && results.length === 0 && <li className="px-3 py-2 text-xs text-slate-500">No hay contactos visibles con esa búsqueda.</li>}
              {!searching &&
                results.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => setSelected(c)} className="w-full px-3 py-2 text-left hover:bg-slate-50">
                      <span className="block text-sm text-slate-900">{c.nombre}</span>
                      <span className="block text-xs text-slate-500">
                        {c.email}
                        {c.telefono ? ` · ${c.telefono}` : ''}
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        )}
        <RolIdiomaFields rol={rol} idioma={idioma} onRol={setRol} onIdioma={setIdioma} />
        <ConsentCheckbox checked={consent} onChange={setConsent} phoneValid={tab === 'new' ? looksValidPhone(telefono) : (selected?.telefonoValido ?? false)} />
      </form>
    </Modal>
  );
}

/** Edición del vínculo con esta empresa (rol, idioma y consentimiento WhatsApp). Valida RB-05 y RB-09 en servidor. */
export function EditLinkModal({
  clientId,
  link,
  onClose,
  onDone,
}: {
  clientId: string;
  link: ClientContactLink;
  onClose: () => void;
  onDone: (link: ClientContactLink) => void;
}) {
  const [rol, setRol] = useState<RolContacto>(link.rol);
  const [idioma, setIdioma] = useState<IdiomaContacto>(link.idioma);
  const [consent, setConsent] = useState(link.consentimientoWhatsApp);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      onDone(await updateLink(clientId, link.linkId, { rol, idioma, consentimientoWhatsApp: consent }));
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={`Vínculo de ${link.nombre}`}
      description="Estos datos solo afectan a la relación con esta empresa."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="edit-link-form" busy={submitting} busyLabel="Guardando…">
            Guardar
          </Button>
        </>
      }
    >
      <form id="edit-link-form" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <RolIdiomaFields rol={rol} idioma={idioma} onRol={setRol} onIdioma={setIdioma} />
        <ConsentCheckbox checked={consent} onChange={setConsent} phoneValid={link.telefonoValido} />
      </form>
    </Modal>
  );
}

/** Edición de los datos globales de la persona (afecta a todas las empresas que representa). */
export function EditPersonaModal({ link, onClose, onDone }: { link: ClientContactLink; onClose: () => void; onDone: () => void }) {
  const [nombre, setNombre] = useState(link.nombre);
  const [email, setEmail] = useState(link.email);
  const [telefono, setTelefono] = useState(link.telefono ?? '');
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await updateContact(link.personaContactoId, { nombre, email, telefono: telefono.trim() === '' ? null : telefono, version: link.personaVersion });
      onDone();
    } catch (caught) {
      const clientError = toClientError(caught);
      setError(clientError);
      setFieldErrors(fieldErrorsFrom(clientError));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Datos de la persona de contacto"
      description="Los cambios se aplican en todas las empresas a las que representa."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="edit-persona-form" busy={submitting} busyLabel="Guardando…">
            Guardar
          </Button>
        </>
      }
    >
      <form id="edit-persona-form" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <Field label="Nombre completo" error={fieldErrors['nombre']}>
          {(p) => <input {...p} value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <Field label="Correo electrónico" error={fieldErrors['email']}>
          {(p) => <input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <Field
          label="Teléfono"
          error={fieldErrors['telefono']}
          hint={looksValidPhone(telefono) ? 'Formato internacional válido.' : 'Sin formato internacional válido, WhatsApp no podrá utilizarse.'}
        >
          {(p) => <input {...p} type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}

/** Desactivación / reactivación global de una persona con confirmación y motivo (RB-05 validado en servidor). */
export function PersonaStatusModal({ link, onClose, onDone }: { link: ClientContactLink; onClose: () => void; onDone: () => void }) {
  const activar = !link.personaActiva;
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || motivo.trim().length < 5) return;
    setSubmitting(true);
    setError(null);
    try {
      await setContactActive(link.personaContactoId, activar, { motivo: motivo.trim(), version: link.personaVersion });
      onDone();
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={activar ? `Reactivar a ${link.nombre}` : `Desactivar a ${link.nombre}`}
      description={
        activar
          ? 'La persona volverá a estar disponible en todas las empresas que representa.'
          : 'La persona dejará de contar como contacto activo en TODAS las empresas que representa. No se borra ningún dato.'
      }
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="persona-status-form"
            variant={activar ? 'primary' : 'danger'}
            busy={submitting}
            busyLabel="Aplicando…"
            disabled={motivo.trim().length < 5}
          >
            {activar ? 'Reactivar' : 'Desactivar'}
          </Button>
        </>
      }
    >
      <form id="persona-status-form" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <Field label="Motivo (mínimo 5 caracteres)">
          {(p) => <input {...p} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}
