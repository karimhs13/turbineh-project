import type {
  DocumentoRecord,
  IDocumentRepository,
  IDocumentStorageService,
  StoredDocumentStream,
  StoreLegalPdfInput,
  UploadAttachmentCommand,
} from '../../application/documents/ports';
import { toDocumentDto } from '../../application/documents/ports';
import type { Clock } from '../../application/security/ports';
import type { AuthenticatedActor, RequestContext } from '../../application/security/types';
import {
  ATTACHMENT_ERRORS,
  attachmentDocumentTypeForEntity,
  buildAttachmentR2Key,
  buildLegalPdfR2Key,
  validateAttachmentPolicy,
} from '../../domain/documents/attachment-policy';
import { nowUtcIso } from '../../shared/datetime';
import { NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import { MAX_ATTACHMENTS_PER_ENTITY, type AttachmentEntityType, type DocumentDto } from '../../shared/schemas/documents';
import { isUniqueViolation } from '../db/repositories/scope-sql';
import { computeSha256Hex } from '../pdf/pdf-helpers';

/**
 * Sujeto real (`RealSubject`) del patrón **Proxy** (`SecureDocumentProxy`).
 * Accede directamente a Cloudflare R2 (`env.STORAGE`) y al catálogo `DocumentRepository` en D1.
 * Las rutas HTTP jamás invocan esta clase directamente: siempre pasan por `SecureDocumentProxy`.
 */
export class R2DocumentStorageService implements IDocumentStorageService {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(
    private readonly bucket: R2Bucket,
    private readonly documents: IDocumentRepository,
    options: { clock?: Clock; idGenerator?: () => string } = {},
  ) {
    this.clock = options.clock ?? (() => new Date());
    this.newId = options.idGenerator ?? (() => crypto.randomUUID());
  }

  async download(_actor: AuthenticatedActor, documentId: string, _ctx: RequestContext): Promise<StoredDocumentStream> {
    const documento = await this.documents.findById(documentId);
    if (documento === null) {
      throw new NotFoundError('El documento solicitado no existe.');
    }
    const obj = await this.bucket.get(documento.r2Key);
    if (obj === null) {
      throw new NotFoundError('El archivo solicitado no está disponible en el almacenamiento.');
    }
    const body = await obj.arrayBuffer();
    return { documento, body };
  }

  async uploadAttachment(actor: AuthenticatedActor, cmd: UploadAttachmentCommand, _ctx: RequestContext): Promise<DocumentDto> {
    const currentCount = await this.documents.countAttachmentsByEntity(cmd.entidadTipo, cmd.entidadId);
    const validated = validateAttachmentPolicy({
      nombreOriginal: cmd.nombreOriginal,
      declaredMimeType: cmd.declaredMimeType,
      bytes: cmd.bytes,
      currentEntityAttachmentCount: currentCount,
    });

    const id = this.newId();
    const r2Key = buildAttachmentR2Key(cmd.entidadTipo, cmd.entidadId, id, validated.nombreSaneado);
    const sha256 = await computeSha256Hex(cmd.bytes);
    const now = nowUtcIso(this.clock);

    await this.bucket.put(r2Key, cmd.bytes, {
      httpMetadata: { contentType: validated.mimeType },
      customMetadata: {
        documentId: id,
        entidadTipo: cmd.entidadTipo,
        entidadId: cmd.entidadId,
        sha256,
      },
    });

    const record: DocumentoRecord = {
      id,
      tipoDocumento: attachmentDocumentTypeForEntity(cmd.entidadTipo),
      entidadTipo: cmd.entidadTipo,
      entidadId: cmd.entidadId,
      clienteId: cmd.clienteId,
      nombreOriginal: validated.nombreOriginal,
      mimeType: validated.mimeType,
      tamanoBytes: validated.tamanoBytes,
      sha256,
      r2Key,
      inmutable: false,
      subidoPorUsuarioId: actor.id,
      createdAt: now,
    };

    let inserted: boolean;
    try {
      inserted = await this.documents.insertAttachmentWithinLimit(record, MAX_ATTACHMENTS_PER_ENTITY);
    } catch (error) {
      await this.bucket.delete(r2Key);
      throw error;
    }
    if (!inserted) {
      // Otra subida concurrente alcanzó el tope entre la validación y la inserción: sin objetos huérfanos en R2.
      await this.bucket.delete(r2Key);
      throw new UnprocessableEntityError(ATTACHMENT_ERRORS.MAX_ATTACHMENTS_REACHED, {
        details: { rule: 'MAX_ATTACHMENTS_REACHED', maxAttachments: MAX_ATTACHMENTS_PER_ENTITY },
      });
    }

    return toDocumentDto(record, { id: actor.id, nombre: actor.nombre, email: actor.email });
  }

  async listAttachments(
    _actor: AuthenticatedActor,
    entidadTipo: AttachmentEntityType,
    entidadId: string,
    _clienteId: string,
    _ctx: RequestContext,
  ): Promise<DocumentDto[]> {
    const records = await this.documents.listAttachmentsByEntity(entidadTipo, entidadId);
    if (records.length === 0) return [];
    const users = await this.documents.findUserRefs(records.map((r) => r.subidoPorUsuarioId));
    return records.map((r) =>
      toDocumentDto(r, users.get(r.subidoPorUsuarioId) ?? { id: r.subidoPorUsuarioId, nombre: 'Usuario desconocido', email: '' }),
    );
  }

  async deleteAttachment(_actor: AuthenticatedActor, documentId: string, _ctx: RequestContext): Promise<{ deleted: true; documentId: string }> {
    const doc = await this.documents.findById(documentId);
    if (doc === null) {
      throw new NotFoundError('El documento solicitado no existe.');
    }
    if (doc.inmutable) {
      throw new UnprocessableEntityError('Los documentos legales inmutables no pueden eliminarse (Q-06, NFR-37).', {
        details: { rule: 'IMMUTABLE_DOCUMENT', documentId },
      });
    }
    const deleted = await this.documents.deleteById(documentId);
    if (!deleted) {
      throw new NotFoundError('El documento solicitado ya no existe.');
    }
    await this.bucket.delete(doc.r2Key);
    return { deleted: true, documentId };
  }

  /**
   * Sella y persiste un PDF legal inmutable una sola vez (`Q-06`, `NFR-37`).
   * Si ya existe en D1 (p. ej. carrera concurrente o consulta repetida), devuelve el registro original sin sobrescribir R2.
   */
  async storeImmutableLegalPdf(input: StoreLegalPdfInput): Promise<DocumentoRecord> {
    const existing = await this.documents.findLegalPdf(input.tipoDocumento, input.entidadId);
    if (existing !== null) {
      return existing;
    }

    const id = input.id ?? this.newId();
    const r2Key = buildLegalPdfR2Key(input.anio, input.prefijoSerie, input.entidadId);
    const sha256 = await computeSha256Hex(input.bytes);

    // No sobrescribir si ya existiese el objeto inmutable en R2
    const existingObj = await this.bucket.head(r2Key);
    if (existingObj === null) {
      await this.bucket.put(r2Key, input.bytes, {
        httpMetadata: { contentType: 'application/pdf' },
        customMetadata: {
          documentId: id,
          tipoDocumento: input.tipoDocumento,
          entidadId: input.entidadId,
          sha256,
          inmutable: '1',
        },
      });
    }

    const record: DocumentoRecord = {
      id,
      tipoDocumento: input.tipoDocumento,
      entidadTipo: input.entidadTipo,
      entidadId: input.entidadId,
      clienteId: input.clienteId,
      nombreOriginal: input.nombreOriginal,
      mimeType: 'application/pdf',
      tamanoBytes: input.bytes.byteLength,
      sha256,
      r2Key,
      inmutable: true,
      subidoPorUsuarioId: input.subidoPorUsuarioId,
      createdAt: input.now,
    };

    try {
      await this.documents.insert(record);
      return record;
    } catch (error) {
      if (isUniqueViolation(error)) {
        const winner = await this.documents.findLegalPdf(input.tipoDocumento, input.entidadId);
        if (winner !== null) return winner;
      }
      throw error;
    }
  }
}
