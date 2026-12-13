import type { AttachmentEntityType, DocumentDto, DocumentEntityType, DocumentType } from '../../shared/schemas/documents';
import type { UserRef } from '../clients/ports';
import type { AuthenticatedActor, RequestContext } from '../security/types';

/**
 * Puertos de almacenamiento privado de documentos en Cloudflare R2 (FR-08, FR-77, FR-85, FR-86, Q-06, NFR-37).
 * `SecureDocumentProxy` implementa `IDocumentStorageService` envolviendo al sujeto real `R2DocumentStorageService`.
 */

export interface DocumentoRecord {
  id: string;
  tipoDocumento: DocumentType;
  entidadTipo: DocumentEntityType;
  entidadId: string;
  clienteId: string;
  nombreOriginal: string;
  mimeType: string;
  tamanoBytes: number;
  sha256: string;
  r2Key: string;
  inmutable: boolean;
  subidoPorUsuarioId: string;
  createdAt: string;
}

export interface StoredDocumentStream {
  documento: DocumentoRecord;
  body: ArrayBuffer;
}

export interface UploadAttachmentCommand {
  entidadTipo: AttachmentEntityType;
  entidadId: string;
  clienteId: string;
  nombreOriginal: string;
  declaredMimeType: string;
  bytes: ArrayBuffer;
}

export interface StoreLegalPdfInput {
  id?: string;
  tipoDocumento: 'FACTURA_PDF' | 'RECTIFICATIVA_PDF';
  entidadTipo: 'FACTURA' | 'RECTIFICATIVA';
  entidadId: string;
  clienteId: string;
  anio: number;
  prefijoSerie: string;
  nombreOriginal: string;
  bytes: Uint8Array;
  subidoPorUsuarioId: string;
  now: string;
}

export interface IDocumentStorageService {
  download(actor: AuthenticatedActor, documentId: string, ctx: RequestContext): Promise<StoredDocumentStream>;
  uploadAttachment(actor: AuthenticatedActor, cmd: UploadAttachmentCommand, ctx: RequestContext): Promise<DocumentDto>;
  listAttachments(
    actor: AuthenticatedActor,
    entidadTipo: AttachmentEntityType,
    entidadId: string,
    clienteId: string,
    ctx: RequestContext,
  ): Promise<DocumentDto[]>;
  deleteAttachment(actor: AuthenticatedActor, documentId: string, ctx: RequestContext): Promise<{ deleted: true; documentId: string }>;
  /** Operación interna de sistema para sellar PDFs legales inmutables (FACTURA_PDF / RECTIFICATIVA_PDF). */
  storeImmutableLegalPdf(input: StoreLegalPdfInput): Promise<DocumentoRecord>;
}

export interface IDocumentRepository {
  findById(id: string): Promise<DocumentoRecord | null>;
  findLegalPdf(tipoDocumento: 'FACTURA_PDF' | 'RECTIFICATIVA_PDF', entidadId: string): Promise<DocumentoRecord | null>;
  listAttachmentsByEntity(entidadTipo: AttachmentEntityType, entidadId: string): Promise<DocumentoRecord[]>;
  countAttachmentsByEntity(entidadTipo: AttachmentEntityType, entidadId: string): Promise<number>;
  insert(record: DocumentoRecord): Promise<void>;
  insertAttachmentWithinLimit(record: DocumentoRecord, maxPorEntidad: number): Promise<boolean>;
  deleteById(id: string): Promise<boolean>;
  findUserRefs(ids: readonly string[]): Promise<Map<string, UserRef>>;
}

/** Proyección pública de `DocumentoRecord` → `DocumentDto`: nunca expone `r2Key` (`FR-77`). */
export function toDocumentDto(record: DocumentoRecord, subidoPor: UserRef): DocumentDto {
  return {
    id: record.id,
    tipoDocumento: record.tipoDocumento,
    entidadTipo: record.entidadTipo,
    entidadId: record.entidadId,
    clienteId: record.clienteId,
    nombreOriginal: record.nombreOriginal,
    mimeType: record.mimeType,
    tamanoBytes: record.tamanoBytes,
    sha256: record.sha256,
    inmutable: record.inmutable,
    subidoPor,
    createdAt: record.createdAt,
    downloadPath: `/api/v1/documents/${record.id}/download`,
  };
}
