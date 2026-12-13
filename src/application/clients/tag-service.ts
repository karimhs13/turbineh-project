import { validateTagName } from '../../domain/clients/tag-rules';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { nowUtcIso } from '../../shared/datetime';
import { ConflictError, NotFoundError } from '../../shared/errors';
import type { CreateTagRequest, TagPublic, UpdateTagRequest } from '../../shared/schemas/tags';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import type { AccessScopeFilter, ITagRepository, TagChanges, TagRecord } from './ports';

/** Sujeto real del Proxy para el catálogo de etiquetas operativas (FR-82, RB-31). */
export interface ITagManagementService {
  listTags(actor: AuthenticatedActor, scope: AccessScopeFilter): Promise<TagPublic[]>;
  createTag(actor: AuthenticatedActor, input: CreateTagRequest, ctx: RequestContext): Promise<TagPublic>;
  updateTag(actor: AuthenticatedActor, tagId: string, input: UpdateTagRequest, ctx: RequestContext): Promise<TagPublic>;
  deleteTag(actor: AuthenticatedActor, tagId: string, ctx: RequestContext): Promise<{ id: string; clientesDesvinculados: number }>;
}

export const TAG_MESSAGES = {
  NOT_FOUND: 'La etiqueta operativa solicitada no existe.',
  DUPLICATE: 'Ya existe una etiqueta operativa con ese nombre.',
} as const;

export interface TagManagementServiceDeps {
  tags: ITagRepository;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

function toTagPublic(tag: TagRecord, clientesCount: number): TagPublic {
  return {
    id: tag.id,
    nombre: tag.nombre,
    color: tag.color,
    descripcion: tag.descripcion,
    clientesCount,
    createdAt: tag.createdAt,
    updatedAt: tag.updatedAt,
  };
}

function tagSnapshot(tag: TagRecord) {
  return { nombre: tag.nombre, descripcion: tag.descripcion, color: tag.color };
}

export class TagManagementService implements ITagManagementService {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: TagManagementServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  private duplicate(): ConflictError {
    return new ConflictError(TAG_MESSAGES.DUPLICATE, { details: { conflictType: 'DUPLICATE_TAG_NAME' } });
  }

  async listTags(_actor: AuthenticatedActor, scope: AccessScopeFilter): Promise<TagPublic[]> {
    const tags = await this.deps.tags.list(scope);
    return tags.map((t) => toTagPublic(t, t.clientesCount));
  }

  async createTag(actor: AuthenticatedActor, input: CreateTagRequest, ctx: RequestContext): Promise<TagPublic> {
    const nombreNormalizado = validateTagName(input.nombre);
    const nowIso = nowUtcIso(this.clock);
    const tag: TagRecord = {
      id: this.newId(),
      nombre: input.nombre,
      nombreNormalizado,
      descripcion: input.descripcion,
      color: input.color,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const result = await this.deps.tags.insert(tag);
    if (!result.ok) throw this.duplicate();
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.TAG_CREATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.ETIQUETA_OPERATIVA, id: tag.id },
      after: tagSnapshot(tag),
      context: toEventContext(ctx),
    });
    return toTagPublic(tag, 0);
  }

  async updateTag(actor: AuthenticatedActor, tagId: string, input: UpdateTagRequest, ctx: RequestContext): Promise<TagPublic> {
    const current = await this.deps.tags.findById(tagId);
    if (current === null) throw new NotFoundError(TAG_MESSAGES.NOT_FOUND);
    const changes: TagChanges = {};
    if (input.nombre !== undefined) {
      changes.nombre = input.nombre;
      changes.nombreNormalizado = validateTagName(input.nombre);
    }
    if (input.descripcion !== undefined) changes.descripcion = input.descripcion === null || input.descripcion === '' ? null : input.descripcion;
    if (input.color !== undefined) changes.color = input.color;

    const nowIso = nowUtcIso(this.clock);
    const updated = await this.deps.tags.update(tagId, changes, nowIso);
    if (updated === 'DUPLICATE_NAME') throw this.duplicate();
    if (updated === null) throw new NotFoundError(TAG_MESSAGES.NOT_FOUND);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.TAG_UPDATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.ETIQUETA_OPERATIVA, id: tagId },
      before: tagSnapshot(current),
      after: tagSnapshot(updated),
      context: toEventContext(ctx),
    });
    return toTagPublic(updated, await this.deps.tags.countVisibleClients(tagId, { mode: 'ALL' }));
  }

  async deleteTag(actor: AuthenticatedActor, tagId: string, ctx: RequestContext): Promise<{ id: string; clientesDesvinculados: number }> {
    const current = await this.deps.tags.findById(tagId);
    if (current === null) throw new NotFoundError(TAG_MESSAGES.NOT_FOUND);
    // Solo se eliminan la etiqueta y sus vínculos: nunca se toca el estado de ningún cliente (RB-31).
    const unlinked = await this.deps.tags.delete(tagId);
    if (unlinked === null) throw new NotFoundError(TAG_MESSAGES.NOT_FOUND);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.TAG_DELETED,
      occurredAt: nowUtcIso(this.clock),
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.ETIQUETA_OPERATIVA, id: tagId },
      before: tagSnapshot(current),
      after: { clientesDesvinculados: unlinked },
      context: toEventContext(ctx),
    });
    return { id: tagId, clientesDesvinculados: unlinked };
  }
}
