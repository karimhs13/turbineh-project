import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ColorEtiquetaSchema, CreateTagRequestSchema, type ColorEtiqueta, type TagPublic } from '../../../shared/schemas/tags';
import { toClientError, type ApiClientError } from '../../api/client';
import { createTag, deleteTag, listTags, updateTag } from '../../api/clients';
import { Alert, Button, INPUT_CLASS, Modal, Spinner } from '../../components/ui';
import { TAG_SWATCH, TagPill } from './clientUi';

const COLOR_LABELS: Readonly<Record<ColorEtiqueta, string>> = {
  slate: 'Gris',
  blue: 'Azul',
  emerald: 'Verde',
  amber: 'Ámbar',
  rose: 'Rosa',
  violet: 'Violeta',
  cyan: 'Cian',
};

function ColorPicker({ value, onChange, disabled }: { value: ColorEtiqueta; onChange: (c: ColorEtiqueta) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Color de la etiqueta">
      {ColorEtiquetaSchema.options.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={COLOR_LABELS[color]}
          disabled={disabled}
          onClick={() => onChange(color)}
          className={`h-7 w-7 rounded-full ${TAG_SWATCH[color]} ring-offset-2 focus-visible:outline-2 focus-visible:outline-brand-600 ${
            value === color ? 'ring-2 ring-slate-900' : ''
          }`}
        />
      ))}
    </div>
  );
}

function TagRow({ tag, onChanged }: { tag: TagPublic; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [nombre, setNombre] = useState(tag.nombre);
  const [color, setColor] = useState<ColorEtiqueta>(tag.color);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await updateTag(tag.id, { ...(nombre.trim() !== tag.nombre ? { nombre } : {}), color });
      setEditing(false);
      onChanged();
    } catch (caught) {
      setError(toClientError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteTag(tag.id);
      onChanged();
    } catch (caught) {
      setError(toClientError(caught).message);
      setBusy(false);
    }
  };

  return (
    <li className="space-y-2 py-3">
      {editing ? (
        <div className="space-y-2">
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} aria-label="Nombre de la etiqueta" className={INPUT_CLASS} disabled={busy} />
          <ColorPicker value={color} onChange={setColor} disabled={busy} />
          <div className="flex gap-2">
            <Button onClick={() => void save()} busy={busy} busyLabel="Guardando…" className="px-3 py-1.5 text-xs">
              Guardar
            </Button>
            <Button variant="secondary" onClick={() => setEditing(false)} disabled={busy} className="px-3 py-1.5 text-xs">
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <TagPill tag={tag} />
            <p className="mt-1 text-xs text-slate-500">
              {tag.clientesCount} cliente(s){tag.descripcion ? ` · ${tag.descripcion}` : ''}
            </p>
          </div>
          {confirmDelete ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-red-700">¿Eliminar y desvincular de {tag.clientesCount} cliente(s)?</span>
              <Button variant="danger" onClick={() => void remove()} busy={busy} className="px-3 py-1.5 text-xs">
                Eliminar
              </Button>
              <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={busy} className="px-3 py-1.5 text-xs">
                No
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setEditing(true)} className="px-3 py-1.5 text-xs">
                Editar
              </Button>
              <Button variant="secondary" onClick={() => setConfirmDelete(true)} className="px-3 py-1.5 text-xs text-red-700">
                Eliminar
              </Button>
            </div>
          )}
        </div>
      )}
      {error !== null && <Alert tone="error">{error}</Alert>}
    </li>
  );
}

/** Catálogo de etiquetas operativas (FR-82). Rechaza nombres de estados contables o de cliente (RB-31). */
export default function TagsModal({ onClose }: { onClose: () => void }) {
  const [tags, setTags] = useState<TagPublic[] | null>(null);
  const [loadError, setLoadError] = useState<ApiClientError | null>(null);
  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [color, setColor] = useState<ColorEtiqueta>('slate');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setTags(await listTags());
    } catch (caught) {
      setLoadError(toClientError(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const parsed = CreateTagRequestSchema.safeParse({ nombre, descripcion, color });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Revise los datos de la etiqueta.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await createTag(parsed.data);
      setNombre('');
      setDescripcion('');
      await load();
    } catch (caught) {
      setError(toClientError(caught).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Etiquetas operativas"
      description="Clasificación libre de clientes, independiente de los estados de cliente y contables."
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Cerrar
        </Button>
      }
    >
      <form noValidate onSubmit={(e) => void onCreate(e)} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <p className="text-sm font-semibold text-slate-900">Nueva etiqueta</p>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre (p. ej. Prioritario)" aria-label="Nombre" className={INPUT_CLASS} />
        <input
          value={descripcion}
          onChange={(e) => setDescripcion(e.target.value)}
          placeholder="Descripción (opcional)"
          aria-label="Descripción"
          className={INPUT_CLASS}
        />
        <ColorPicker value={color} onChange={setColor} />
        {error !== null && <Alert tone="error">{error}</Alert>}
        <Button type="submit" busy={submitting} busyLabel="Creando…">
          Crear etiqueta
        </Button>
      </form>

      <div className="mt-4">
        {loadError !== null && (
          <Alert tone="error" action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
            {loadError.message}
          </Alert>
        )}
        {tags === null && loadError === null && (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Spinner /> Cargando etiquetas…
          </p>
        )}
        {tags !== null && tags.length === 0 && <p className="text-sm text-slate-500">Todavía no hay etiquetas operativas.</p>}
        {tags !== null && tags.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {tags.map((tag) => (
              <TagRow key={`${tag.id}-${tag.updatedAt}`} tag={tag} onChanged={() => void load()} />
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
