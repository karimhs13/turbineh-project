import type { AccessControlService, AccessDecision } from '../../domain/security/access-control';
import { validateAttachmentPolicy } from '../../domain/documents/attachment-policy';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { PERMISOS, type PermisoCodigo } from '../../domain/security/roles';
import { nowUtcIso, toBusinessDate, type BusinessDate } from '../../shared/datetime';
import { ForbiddenError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import type { AttachmentEntityType, DocumentDto } from '../../shared/schemas/documents';
import type { IClientPortfolioResolver } from '../clients/ports';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import type {
  DocumentoRecord,
  IDocumentRepository,
  IDocumentStorageService,
  StoredDocumentStream,
  StoreLegalPdfInput,
  UploadAttachmentCommand,
} from './ports';

export interface SecureDocumentProxyDeps {
  realStorage: IDocumentStorageService;
  documents: IDocumentRepository;
  accessControl: AccessControlService;
  portfolioResolver: IClientPortfolioResolver;
  eventBus: IDomainEventBus;
  clock?: Clock;
}

const OUT_OF_SCOPE_DOC_MESSAGE =
  'No tiene acceso a este documento: el cliente propietario no pertenece a su cartera ni a una delegación temporal vigente.';

/**
 * Patrón **Proxy** estructural (`FR-77`, Invariante #6, `Q-06`, `NFR-37`, `NFR-45`).
 * Envuelve a `R2DocumentStorageService` y centraliza antes de cualquier operación con Cloudflare R2:
 *  1. Control de permisos por rol (`documents.read`, `documents.upload`, `documents.delete`);
 *  2. Control de cartera asignada y delegaciones temporales vigentes cuando el actor no tiene alcance global;
 *  3. Bloqueo absoluto de borrado sobre documentos legales inmutables (`inmutable = 1`);
 *  4. Registro de auditoría inmutable (`DOCUMENT_DOWNLOADED`, `DOCUMENT_UPLOADED`, `DOCUMENT_DELETED`, `AUTHZ_DENIED`).
 */
export class SecureDocumentProxy implements IDocumentStorageService {
  private readonly clock: Clock;

  constructor(private readonly deps: SecureDocumentProxyDeps) {
    this.clock = deps.clock ?? (() => new Date());
  }

  private today(): BusinessDate {
    return toBusinessDate(nowUtcIso(this.clock));
  }

  private async deny(
    actor: AuthenticatedActor,
    decision: Extract<AccessDecision, { allowed: false }>,
    operacion: string,
    entidadId: string | null,
    ctx: RequestContext,
    message: string,
    auditExtra: Record<string, unknown> = {},
  ): Promise<never> {
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.AUTHZ_DENIED,
      occurredAt: nowUtcIso(this.clock),
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.DOCUMENTO, id: entidadId },
      after: { permisoRequerido: decision.permisoRequerido, operacion, ...auditExtra },
      motivo: decision.reason,
      context: toEventContext(ctx),
    });
    throw new ForbiddenError(message, { details: { permisoRequerido: decision.permisoRequerido } });
  }

  private async requirePermission(
    actor: AuthenticatedActor,
    permiso: PermisoCodigo,
    operacion: string,
    entidadId: string | null,
    ctx: RequestContext,
  ): Promise<void> {
    const decision = this.deps.accessControl.can(actor, permiso, { entidad: AUDIT_ENTITIES.DOCUMENTO, ...(entidadId ? { entidadId } : {}) });
    if (!decision.allowed) {
      await this.deny(actor, decision, operacion, entidadId, ctx, 'No tiene permisos para operar con documentos.');
    }
  }

  private async requireClientScope(
    actor: AuthenticatedActor,
    clienteId: string,
    permiso: PermisoCodigo,
    operacion: string,
    entidadId: string | null,
    ctx: RequestContext,
  ): Promise<void> {
    if (this.deps.accessControl.can(actor, PERMISOS.CLIENTS_READ_ALL).allowed) return;
    const info = await this.deps.portfolioResolver.resolveClientAccess(actor.id, clienteId);
    if (info === null) {
      throw new NotFoundError('El cliente propietario del documento no existe.');
    }
    const decision = this.deps.accessControl.canAccessClient(actor, {
      clienteId,
      assignedUserId: info.assignedUserId,
      delegations: info.delegations,
      today: this.today(),
      globalPermission: PERMISOS.CLIENTS_READ_ALL,
    });
    if (!decision.allowed) {
      await this.deny(
        actor,
        { allowed: false, permisoRequerido: permiso, reason: decision.reason },
        operacion,
        entidadId,
        ctx,
        OUT_OF_SCOPE_DOC_MESSAGE,
        { clienteId },
      );
    }
  }

  async download(actor: AuthenticatedActor, documentId: string, ctx: RequestContext): Promise<StoredDocumentStream> {
    await this.requirePermission(actor, PERMISOS.DOCUMENTS_READ, 'documents.download', documentId, ctx);
    const doc = await this.deps.documents.findById(documentId);
    if (doc === null) {
      throw new NotFoundError('El documento solicitado no existe.');
    }
    await this.requireClientScope(actor, doc.clienteId, PERMISOS.DOCUMENTS_READ, 'documents.download', documentId, ctx);

    const stream = await this.deps.realStorage.download(actor, documentId, ctx);

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.DOCUMENT_DOWNLOADED,
      occurredAt: nowUtcIso(this.clock),
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.DOCUMENTO, id: doc.id },
      after: {
        documentId: doc.id,
        tipoDocumento: doc.tipoDocumento,
        entidadTipo: doc.entidadTipo,
        entidadId: doc.entidadId,
        clienteId: doc.clienteId,
        sha256: doc.sha256,
      },
      motivo: null,
      context: toEventContext(ctx),
    });

    return stream;
  }

  async uploadAttachment(actor: AuthenticatedActor, cmd: UploadAttachmentCommand, ctx: RequestContext): Promise<DocumentDto> {
    await this.requirePermission(actor, PERMISOS.DOCUMENTS_UPLOAD, 'documents.upload', cmd.entidadId, ctx);
    await this.requireClientScope(actor, cmd.clienteId, PERMISOS.DOCUMENTS_UPLOAD, 'documents.upload', cmd.entidadId, ctx);

    // Política de seguridad de archivos ANTES de tocar R2 (FR-85): MIME, magic bytes, tamaño 1 B..5 MiB y tope por entidad.
    validateAttachmentPolicy({
      nombreOriginal: cmd.nombreOriginal,
      declaredMimeType: cmd.declaredMimeType,
      bytes: cmd.bytes,
      currentEntityAttachmentCount: await this.deps.documents.countAttachmentsByEntity(cmd.entidadTipo, cmd.entidadId),
    });

    const dto = await this.deps.realStorage.uploadAttachment(actor, cmd, ctx);

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.DOCUMENT_UPLOADED,
      occurredAt: nowUtcIso(this.clock),
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.DOCUMENTO, id: dto.id },
      after: {
        documentId: dto.id,
        tipoDocumento: dto.tipoDocumento,
        entidadTipo: dto.entidadTipo,
        entidadId: dto.entidadId,
        clienteId: dto.clienteId,
        nombreOriginal: dto.nombreOriginal,
        mimeType: dto.mimeType,
        tamanoBytes: dto.tamanoBytes,
        sha256: dto.sha256,
      },
      motivo: null,
      context: toEventContext(ctx),
    });

    return dto;
  }

  async listAttachments(
    actor: AuthenticatedActor,
    entidadTipo: AttachmentEntityType,
    entidadId: string,
    clienteId: string,
    ctx: RequestContext,
  ): Promise<DocumentDto[]> {
    await this.requirePermission(actor, PERMISOS.DOCUMENTS_READ, 'documents.list', entidadId, ctx);
    await this.requireClientScope(actor, clienteId, PERMISOS.DOCUMENTS_READ, 'documents.list', entidadId, ctx);
    return this.deps.realStorage.listAttachments(actor, entidadTipo, entidadId, clienteId, ctx);
  }

  async deleteAttachment(actor: AuthenticatedActor, documentId: string, ctx: RequestContext): Promise<{ deleted: true; documentId: string }> {
    await this.requirePermission(actor, PERMISOS.DOCUMENTS_DELETE, 'documents.delete', documentId, ctx);
    const doc = await this.deps.documents.findById(documentId);
    if (doc === null) {
      throw new NotFoundError('El documento solicitado no existe.');
    }
    await this.requireClientScope(actor, doc.clienteId, PERMISOS.DOCUMENTS_DELETE, 'documents.delete', documentId, ctx);

    if (doc.inmutable) {
      throw new UnprocessableEntityError('Los documentos legales inmutables no pueden eliminarse (Q-06, NFR-37).', {
        details: { rule: 'IMMUTABLE_DOCUMENT', documentId },
      });
    }

    const result = await this.deps.realStorage.deleteAttachment(actor, documentId, ctx);

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.DOCUMENT_DELETED,
      occurredAt: nowUtcIso(this.clock),
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.DOCUMENTO, id: doc.id },
      before: {
        documentId: doc.id,
        tipoDocumento: doc.tipoDocumento,
        entidadTipo: doc.entidadTipo,
        entidadId: doc.entidadId,
        clienteId: doc.clienteId,
        nombreOriginal: doc.nombreOriginal,
        mimeType: doc.mimeType,
        tamanoBytes: doc.tamanoBytes,
        sha256: doc.sha256,
      },
      motivo: null,
      context: toEventContext(ctx),
    });

    return result;
  }

  storeImmutableLegalPdf(input: StoreLegalPdfInput): Promise<DocumentoRecord> {
    return this.deps.realStorage.storeImmutableLegalPdf(input);
  }
}
