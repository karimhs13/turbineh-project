import { z } from 'zod';
import { UserRefSchema } from './billing-catalog';

/**
 * Contratos compartidos para documentos privados en Cloudflare R2 (FR-08, FR-77, FR-85, FR-86, Q-06, NFR-37).
 * Ningún DTO público expone `r2Key`: toda descarga pasa por `/api/v1/documents/:id/download`.
 */

export const MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MiB (5.242.880 B)
export const MAX_ATTACHMENTS_PER_ENTITY = 20;

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'text/csv',
] as const;

export type AllowedAttachmentMimeType = (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number];

export const DocumentTypeEnum = z.enum([
  'FACTURA_PDF',
  'RECTIFICATIVA_PDF',
  'ADJUNTO_CLIENTE',
  'ADJUNTO_FACTURA',
  'EVIDENCIA_PRESUPUESTO',
]);

export const DocumentEntityTypeEnum = z.enum(['CLIENTE', 'FACTURA', 'RECTIFICATIVA', 'PRESUPUESTO']);

export const AttachmentEntityTypeEnum = z.enum(['CLIENTE', 'FACTURA', 'PRESUPUESTO']);

export const DownloadDispositionQuerySchema = z.object({
  disposition: z.enum(['attachment', 'inline']).default('attachment'),
});

export const DocumentDtoSchema = z.object({
  id: z.string().uuid(),
  tipoDocumento: DocumentTypeEnum,
  entidadTipo: DocumentEntityTypeEnum,
  entidadId: z.string(),
  clienteId: z.string(),
  nombreOriginal: z.string(),
  mimeType: z.string(),
  tamanoBytes: z.number().int().positive(),
  sha256: z.string().length(64),
  inmutable: z.boolean(),
  subidoPor: UserRefSchema,
  createdAt: z.string(),
  downloadPath: z.string(),
});

export const AttachmentResponseSchema = z.object({
  attachment: DocumentDtoSchema,
});

export const AttachmentsListResponseSchema = z.object({
  attachments: z.array(DocumentDtoSchema),
});

export const DeleteDocumentResponseSchema = z.object({
  deleted: z.literal(true),
  documentId: z.string(),
});

export type DocumentType = z.infer<typeof DocumentTypeEnum>;
export type DocumentEntityType = z.infer<typeof DocumentEntityTypeEnum>;
export type AttachmentEntityType = z.infer<typeof AttachmentEntityTypeEnum>;
export type DownloadDispositionQuery = z.infer<typeof DownloadDispositionQuerySchema>;
export type DocumentDto = z.infer<typeof DocumentDtoSchema>;
export type AttachmentResponse = z.infer<typeof AttachmentResponseSchema>;
export type AttachmentsListResponse = z.infer<typeof AttachmentsListResponseSchema>;
export type DeleteDocumentResponse = z.infer<typeof DeleteDocumentResponseSchema>;
