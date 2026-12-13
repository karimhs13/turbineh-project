import { ApiErrorResponseSchema } from '../../shared/schemas/common';
import {
  AttachmentResponseSchema,
  AttachmentsListResponseSchema,
  DeleteDocumentResponseSchema,
  type DocumentDto,
} from '../../shared/schemas/documents';
import { ApiClientError, apiRequest } from './client';

export type AttachmentResource = 'clients' | 'invoices' | 'quotes';

export function documentDownloadUrl(documentId: string, disposition: 'attachment' | 'inline' = 'attachment'): string {
  return `/api/v1/documents/${documentId}/download?disposition=${disposition}`;
}

export function invoicePreviewPdfUrl(invoiceId: string): string {
  return `/api/v1/invoices/${invoiceId}/preview-pdf`;
}

export function invoiceLegalPdfUrl(invoiceId: string, disposition: 'attachment' | 'inline' = 'attachment'): string {
  return `/api/v1/invoices/${invoiceId}/pdf?disposition=${disposition}`;
}

export async function listEntityAttachments(resource: AttachmentResource, entityId: string, signal?: AbortSignal): Promise<DocumentDto[]> {
  const result = await apiRequest(`/${resource}/${entityId}/attachments`, {
    schema: AttachmentsListResponseSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  return result.data.attachments;
}

export async function uploadEntityAttachment(resource: AttachmentResource, entityId: string, file: File): Promise<DocumentDto> {
  const formData = new FormData();
  formData.append('file', file);

  let response: Response;
  try {
    response = await fetch(`/api/v1/${resource}/${entityId}/attachments`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      body: formData,
    });
  } catch {
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'No se pudo conectar con el servidor para subir el archivo.',
      requestId: null,
    });
  }

  const requestId = response.headers.get('X-Request-Id');
  let payload: unknown = null;
  try {
    payload = (await response.json()) as unknown;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const parsedError = ApiErrorResponseSchema.safeParse(payload);
    if (parsedError.success) {
      const { code, message, details } = parsedError.data.error;
      throw new ApiClientError({
        status: response.status,
        code,
        message,
        requestId: parsedError.data.error.requestId,
        ...(details === undefined ? {} : { details }),
      });
    }
    throw new ApiClientError({
      status: response.status,
      code: 'INTERNAL_ERROR',
      message: `No se pudo subir el archivo (HTTP ${response.status}).`,
      requestId,
    });
  }

  const parsed = AttachmentResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiClientError({
      status: response.status,
      code: 'INVALID_RESPONSE',
      message: 'La respuesta del servidor no tiene el formato esperado.',
      requestId,
    });
  }
  return parsed.data.attachment;
}

export async function deleteDocument(documentId: string): Promise<{ deleted: true; documentId: string }> {
  const result = await apiRequest(`/documents/${documentId}`, {
    method: 'DELETE',
    schema: DeleteDocumentResponseSchema,
  });
  return result.data;
}
