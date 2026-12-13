import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import {
  MAX_ATTACHMENTS_PER_ENTITY,
  MAX_ATTACHMENT_SIZE_BYTES,
  type DocumentDto,
} from '../../../shared/schemas/documents';
import { toClientError, type ApiClientError } from '../../api/client';
import {
  deleteDocument,
  documentDownloadUrl,
  listEntityAttachments,
  uploadEntityAttachment,
  type AttachmentResource,
} from '../../api/documents';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, formatUtcInstant, Modal, Spinner } from '../../components/ui';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function canInlinePreview(mimeType: string): boolean {
  return mimeType === 'application/pdf' || mimeType.startsWith('image/');
}

/**
 * Tarjeta reutilizable de documentos adjuntos privados en R2 (FR-77, FR-85, FR-86).
 * Compatible con `ClientDetailPage`, `InvoiceDetailPage` y `QuoteDetailPage`.
 */
export default function AttachmentsCard({
  resource,
  entityId,
  title = 'Documentos adjuntos',
  subtitle = 'PDF, PNG, JPG, WEBP, TXT o CSV · Máx. 5 MB · Hasta 20 adjuntos',
}: {
  resource: AttachmentResource;
  entityId: string;
  title?: string;
  subtitle?: string;
}) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canRead = hasPermission('documents.read');
  const canUpload = hasPermission('documents.upload');
  const canDelete = hasPermission('documents.delete');

  const [attachments, setAttachments] = useState<DocumentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiClientError | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [deletingTarget, setDeletingTarget] = useState<DocumentDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      setAttachments(await listEntityAttachments(resource, entityId));
    } catch (caught) {
      setLoadError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [canRead, entityId, resource]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canRead) return null;

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setUploadError(null);

    if (attachments.length >= MAX_ATTACHMENTS_PER_ENTITY) {
      setUploadError(`Se ha alcanzado el límite máximo de ${MAX_ATTACHMENTS_PER_ENTITY} adjuntos.`);
      return;
    }
    if (file.size === 0) {
      setUploadError('El archivo seleccionado está vacío.');
      return;
    }
    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      setUploadError('El archivo supera el tamaño máximo permitido de 5 MB.');
      return;
    }

    setUploading(true);
    try {
      const created = await uploadEntityAttachment(resource, entityId, file);
      setAttachments((prev) => [created, ...prev]);
      toast.show(`Archivo «${created.nombreOriginal}» subido correctamente.`);
    } catch (caught) {
      setUploadError(toClientError(caught).message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!canUpload || uploading) return;
    const file = event.dataTransfer.files?.[0];
    void handleFile(file);
  };

  const confirmDelete = async () => {
    if (!deletingTarget) return;
    setDeleting(true);
    try {
      await deleteDocument(deletingTarget.id);
      setAttachments((prev) => prev.filter((item) => item.id !== deletingTarget.id));
      toast.show(`Adjunto «${deletingTarget.nombreOriginal}» eliminado.`);
      setDeletingTarget(null);
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section aria-label={title} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        {canUpload && (
          <div className="shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv"
              className="sr-only"
              aria-label="Seleccionar archivo adjunto"
              disabled={uploading || attachments.length >= MAX_ATTACHMENTS_PER_ENTITY}
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            <Button
              variant="secondary"
              busy={uploading}
              busyLabel="Subiendo…"
              disabled={attachments.length >= MAX_ATTACHMENTS_PER_ENTITY}
              onClick={() => fileInputRef.current?.click()}
            >
              Subir archivo
            </Button>
          </div>
        )}
      </div>

      {canUpload && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!uploading) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`mb-4 rounded-lg border-2 border-dashed px-4 py-3 text-center text-xs transition-colors ${
            dragging ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200 bg-slate-50 text-slate-500'
          }`}
        >
          {uploading ? (
            <span className="inline-flex items-center gap-2 font-medium text-slate-700">
              <Spinner /> Validando formato y guardando en almacenamiento privado…
            </span>
          ) : (
            <span>
              Arrastre un archivo aquí o pulse <strong>Subir archivo</strong> ({attachments.length}/{MAX_ATTACHMENTS_PER_ENTITY}).
            </span>
          )}
        </div>
      )}

      {uploadError !== null && (
        <div className="mb-3">
          <Alert tone="error" title="No se pudo subir el archivo">
            {uploadError}
          </Alert>
        </div>
      )}

      {loadError !== null ? (
        <Alert
          tone="error"
          requestId={loadError.requestId}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Reintentar
            </Button>
          }
        >
          {loadError.message}
        </Alert>
      ) : loading ? (
        <p className="flex items-center gap-2 py-4 text-sm text-slate-500">
          <Spinner /> Cargando documentos adjuntos…
        </p>
      ) : attachments.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500">
          No hay documentos adjuntos registrados todavía.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {attachments.map((doc) => (
            <li key={doc.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900">{doc.nombreOriginal}</p>
                <p className="text-xs text-slate-500">
                  {doc.mimeType} · {formatFileSize(doc.tamanoBytes)} · Subido por {doc.subidoPor.nombre} el{' '}
                  {formatUtcInstant(doc.createdAt).local}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canInlinePreview(doc.mimeType) && (
                  <a
                    href={documentDownloadUrl(doc.id, 'inline')}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                  >
                    Ver
                  </a>
                )}
                <a
                  href={documentDownloadUrl(doc.id, 'attachment')}
                  className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                >
                  Descargar
                </a>
                {canDelete && !doc.inmutable && (
                  <Button
                    variant="ghost"
                    className="px-2.5 py-1.5 text-xs text-red-700"
                    onClick={() => setDeletingTarget(doc)}
                  >
                    Eliminar
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {deletingTarget !== null && (
        <Modal
          title="Eliminar documento adjunto"
          description={`Se eliminará «${deletingTarget.nombreOriginal}» del almacenamiento privado. Esta acción no afecta al PDF legal de la factura.`}
          onClose={() => setDeletingTarget(null)}
          closeDisabled={deleting}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDeletingTarget(null)} disabled={deleting}>
                Cancelar
              </Button>
              <Button variant="danger" onClick={() => void confirmDelete()} busy={deleting} busyLabel="Eliminando…">
                Eliminar adjunto
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-600">Esta operación no se puede deshacer y quedará registrada en la auditoría.</p>
        </Modal>
      )}
    </section>
  );
}
