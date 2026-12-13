import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { EntidadComentario, TipoComentario } from '../../../shared/operations';
import type { CommentDto, CommentsListResponse } from '../../../shared/schemas/operations';
import { ApiClientError } from '../../api/client';
import { createComment, listComments, updateComment } from '../../api/operations';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, formatUtcInstant, INPUT_CLASS, TableSkeleton } from '../../components/ui';

interface CommentsPanelProps {
  entidadTipo: EntidadComentario;
  entidadId: string;
  title?: string;
}

function toClientError(caught: unknown): ApiClientError {
  if (caught instanceof ApiClientError) return caught;
  return new ApiClientError({
    status: 0,
    code: 'NETWORK_ERROR',
    message: caught instanceof Error ? caught.message : 'Error inesperado.',
    requestId: null,
  });
}

/**
 * Panel reutilizable de `ComentarioInterno` (`FR-39`, `FR-84`, `RB-32`).
 * - Diferencia visualmente comentarios `OPERATIVO` y notas `RESTRINGIDO` (solo Administración).
 * - Soporta `@menciones` corporativas `@turbineh.com` y edición inline con concurrencia optimista (`version`).
 */
export default function CommentsPanel({
  entidadTipo,
  entidadId,
  title = 'Comentarios internos',
}: CommentsPanelProps) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canCreate = hasPermission('comments.create');
  const canCreateRestricted = hasPermission('comments.create_restricted');

  const [data, setData] = useState<CommentsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);

  const [tipo, setTipo] = useState<TipoComentario>('OPERATIVO');
  const [contenido, setContenido] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [editing, setEditing] = useState<{ id: string; version: number; contenido: string } | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listComments({ entidadTipo, entidadId, limit: 50, offset: 0 });
      setData(result);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [entidadTipo, entidadId]);

  useEffect(() => {
    void load();
  }, [load]);

  const insertMention = (email: string) => {
    setContenido((prev) => {
      const sep = prev.length === 0 || /\s$/.test(prev) ? '' : ' ';
      return `${prev}${sep}@${email} `;
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!contenido.trim()) {
      setFormError('Escribe un comentario antes de publicarlo.');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      await createComment({
        entidadTipo,
        entidadId,
        tipo: canCreateRestricted ? tipo : 'OPERATIVO',
        contenido: contenido.trim(),
      });
      setContenido('');
      setTipo('OPERATIVO');
      toast.show(
        tipo === 'RESTRINGIDO' && canCreateRestricted
          ? 'Nota interna restringida publicada (solo visible para Administración).'
          : 'Comentario interno publicado.',
      );
      await load();
    } catch (caught) {
      setFormError(toClientError(caught).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (comment: CommentDto) => {
    if (!editing || !editing.contenido.trim()) {
      setEditError('El contenido del comentario no puede quedar vacío.');
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      await updateComment(comment.id, {
        version: editing.version,
        contenido: editing.contenido.trim(),
      });
      setEditing(null);
      toast.show('Comentario interno actualizado.');
      await load();
    } catch (caught) {
      const err = toClientError(caught);
      setEditError(
        err.status === 409
          ? 'Conflicto de edición concurrente (409): el comentario fue modificado por otro usuario. Recarga la lista.'
          : err.message,
      );
    } finally {
      setEditSaving(false);
    }
  };

  const mentionableUsers = data?.mentionableUsers ?? [];

  return (
    <section
      aria-label={title}
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500">
            Uso estrictamente interno (RB-32): jamás se incluyen en PDFs ni comunicaciones al cliente.
          </p>
        </div>
        {data !== null && (
          <span className="text-xs font-medium text-slate-500">
            {data.total} {data.total === 1 ? 'comentario' : 'comentarios'}
          </span>
        )}
      </div>

      {canCreate && (
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          {canCreateRestricted && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-medium text-slate-700">Visibilidad:</span>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <input
                  type="radio"
                  name={`comment-type-${entidadId}`}
                  value="OPERATIVO"
                  checked={tipo === 'OPERATIVO'}
                  onChange={() => setTipo('OPERATIVO')}
                />
                Operativo (equipo con acceso a la cartera)
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                <input
                  type="radio"
                  name={`comment-type-${entidadId}`}
                  value="RESTRINGIDO"
                  checked={tipo === 'RESTRINGIDO'}
                  onChange={() => setTipo('RESTRINGIDO')}
                />
                Restringido (solo Administración)
              </label>
            </div>
          )}

          <div>
            <label htmlFor={`comment-body-${entidadId}`} className="sr-only">
              Nuevo comentario interno
            </label>
            <textarea
              id={`comment-body-${entidadId}`}
              rows={3}
              value={contenido}
              onChange={(e) => setContenido(e.target.value)}
              placeholder="Escribe una nota interna… Usa @correo@turbineh.com para mencionar a un compañero."
              className={INPUT_CLASS}
              disabled={submitting}
            />
          </div>

          {mentionableUsers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500">Mencionar rápido:</span>
              {mentionableUsers
                .filter((u) => !(tipo === 'RESTRINGIDO' && u.rol === 'LECTOR'))
                .map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => insertMention(u.email)}
                    className="rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-brand-400 hover:text-brand-700"
                  >
                    @{u.email}
                  </button>
                ))}
            </div>
          )}

          {formError !== null && <Alert tone="error">{formError}</Alert>}

          <div className="flex justify-end">
            <Button type="submit" busy={submitting} disabled={submitting}>
              {tipo === 'RESTRINGIDO' && canCreateRestricted ? 'Publicar nota restringida' : 'Publicar comentario'}
            </Button>
          </div>
        </form>
      )}

      {error !== null && (
        <div className="mt-4">
          <Alert tone="error" requestId={error.requestId}>
            {error.message}
          </Alert>
        </div>
      )}

      {loading && data === null ? (
        <div className="mt-4">
          <TableSkeleton rows={3} />
        </div>
      ) : data === null || data.items.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">
          Todavía no hay comentarios internos registrados en este elemento.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {data.items.map((comment) => {
            const isEditing = editing?.id === comment.id;
            return (
              <li
                key={comment.id}
                className={
                  comment.restringido
                    ? 'rounded-lg border border-amber-300 bg-amber-50/60 p-3'
                    : 'rounded-lg border border-slate-200 bg-white p-3'
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{comment.autor.nombre}</span>
                    <span className="text-xs text-slate-500">{comment.autor.email}</span>
                    {comment.restringido ? (
                      <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                        Nota restringida · Solo Administración
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        Operativo
                      </span>
                    )}
                    {comment.editado && (
                      <span className="text-[11px] italic text-slate-500">
                        (editado · v{comment.version})
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">{formatUtcInstant(comment.createdAt).local}</span>
                    {comment.canEdit && !isEditing && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditError(null);
                          setEditing({ id: comment.id, version: comment.version, contenido: comment.contenido });
                        }}
                        className="text-xs font-medium text-brand-700 hover:underline"
                      >
                        Editar
                      </button>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="mt-2 space-y-2">
                    <textarea
                      rows={3}
                      value={editing.contenido}
                      onChange={(e) => setEditing({ ...editing, contenido: e.target.value })}
                      className={INPUT_CLASS}
                      disabled={editSaving}
                    />
                    {editError !== null && <Alert tone="error">{editError}</Alert>}
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setEditing(null);
                          setEditError(null);
                        }}
                        disabled={editSaving}
                      >
                        Cancelar
                      </Button>
                      <Button
                        onClick={() => void handleSaveEdit(comment)}
                        busy={editSaving}
                        disabled={editSaving}
                      >
                        Guardar cambios
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{comment.contenido}</p>
                    {comment.menciones.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {comment.menciones.map((m) => (
                          <span
                            key={m.usuarioId}
                            className="inline-flex items-center rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-800 ring-1 ring-brand-200"
                          >
                            @{m.email}
                          </span>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
