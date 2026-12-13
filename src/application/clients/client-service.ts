import { assertClientStateTransition, evaluateClientBillingReadiness, type ClientBillingReadiness } from '../../domain/clients/client-state';
import { normalizeFiscalId, normalizeFiscalIdLoose } from '../../domain/clients/fiscal-validation';
import type { AccessControlService } from '../../domain/security/access-control';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { PERMISOS } from '../../domain/security/roles';
import { nowUtcIso, toBusinessDate } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import type {
  AssignClientRequest,
  ChangeClientStateRequest,
  ClientDetail,
  ClientMergeResult,
  ClientSummary,
  ClientsListQuery,
  CreateClientRequest,
  DuplicateMatch,
  DuplicatesQuery,
  MergeClientsRequest,
  SetFavoriteRequest,
  UpdateClientRequest,
} from '../../shared/schemas/clients';
import { buildPaginationMeta, type PaginationMeta } from '../../shared/schemas/common';
import type { TagRef } from '../../shared/schemas/tags';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import type {
  AccessScopeFilter,
  ClientAggregate,
  ClientRecord,
  ComercialChanges,
  FiscalChanges,
  IClientPortfolioResolver,
  IClientRepository,
  IContactRepository,
  IDelegationRepository,
  ITagRepository,
  LinkWithPersona,
} from './ports';
import { ScopeEvaluator, toLinkDto, toTagRef, versionConflict, VIA_TO_DTO } from './shared';

export interface ClientsPage {
  items: ClientSummary[];
  pagination: PaginationMeta;
}

/** Alta ya resuelta por el Proxy: `asignadoAUsuarioId` definitivo (autoasignación del LECTOR incluida). */
export interface CreateClientCommand extends CreateClientRequest {
  asignadoAUsuarioId: string | null;
}

/**
 * Sujeto real del Proxy para la gestión de clientes (FR-02, FR-04, FR-31, FR-32, FR-56, FR-74).
 * No decide permisos ni cartera (responsabilidad exclusiva de `AuthorizationServiceProxy`), pero sí
 * todas las reglas de integridad: duplicados fiscales, versión, transiciones de estado y atomicidad.
 */
export interface IClientManagementService {
  listClients(actor: AuthenticatedActor, query: ClientsListQuery, scope: AccessScopeFilter): Promise<ClientsPage>;
  findDuplicates(actor: AuthenticatedActor, query: DuplicatesQuery, scope: AccessScopeFilter): Promise<DuplicateMatch[]>;
  createClient(actor: AuthenticatedActor, input: CreateClientCommand, ctx: RequestContext): Promise<ClientDetail>;
  getClient(actor: AuthenticatedActor, id: string): Promise<ClientDetail>;
  updateClient(actor: AuthenticatedActor, id: string, input: UpdateClientRequest, ctx: RequestContext): Promise<ClientDetail>;
  changeClientState(actor: AuthenticatedActor, id: string, input: ChangeClientStateRequest, ctx: RequestContext): Promise<ClientDetail>;
  assignClient(actor: AuthenticatedActor, id: string, input: AssignClientRequest, ctx: RequestContext): Promise<ClientDetail>;
  setFavorite(actor: AuthenticatedActor, id: string, input: SetFavoriteRequest): Promise<{ clienteId: string; favorito: boolean }>;
  assignTag(actor: AuthenticatedActor, id: string, tagId: string, ctx: RequestContext): Promise<{ clienteId: string; etiquetas: TagRef[] }>;
  removeTag(actor: AuthenticatedActor, id: string, tagId: string, ctx: RequestContext): Promise<{ clienteId: string; etiquetas: TagRef[] }>;
  mergeClients(actor: AuthenticatedActor, input: MergeClientsRequest, ctx: RequestContext): Promise<ClientMergeResult>;
}

export const CLIENT_MESSAGES = {
  NOT_FOUND: 'El cliente solicitado no existe.',
  TAG_NOT_FOUND: 'La etiqueta operativa solicitada no existe.',
  DUPLICATE_FISCAL_ID: 'Ya existe al menos un cliente con el mismo identificador fiscal. Revise las coincidencias antes de continuar.',
  UNKNOWN_TAGS: 'Alguna de las etiquetas operativas indicadas no existe.',
  ASSIGNEE_NOT_FOUND: 'El usuario responsable indicado no existe.',
  ASSIGNEE_INACTIVE: 'El usuario responsable indicado no tiene una cuenta activa.',
  MERGE_TARGET_INACTIVE: 'El cliente destino de la fusión no puede estar INACTIVO. Reactívelo antes de fusionar.',
} as const;

export interface ClientManagementServiceDeps {
  clients: IClientRepository;
  contacts: IContactRepository;
  tags: ITagRepository;
  portfolio: IClientPortfolioResolver;
  directory: Pick<IDelegationRepository, 'findUser'>;
  accessControl: AccessControlService;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

/** Proyección de los vínculos de contacto para `evaluateClientBillingReadiness` (reutilizada por SLICE-04). */
export function readinessContacts(links: readonly LinkWithPersona[]) {
  return links.map((l) => ({
    rol: l.rol,
    vinculoActivo: l.activo,
    personaActiva: l.persona.activo,
    fechaAnonimizacion: l.persona.fechaAnonimizacion,
    email: l.persona.email,
    telefonoValido: l.persona.telefonoValido,
    consentimientoWhatsApp: l.consentimientoWhatsApp,
  }));
}

/** Instantánea auditable de la ficha (datos comerciales y fiscales separados). */
function clientAuditSnapshot(agg: ClientAggregate) {
  return {
    comercial: {
      nombre: agg.cliente.nombre,
      sector: agg.cliente.sector,
      ciudad: agg.cliente.ciudad,
      provinciaEstado: agg.cliente.provinciaEstado,
      paisComercial: agg.cliente.paisComercial,
      web: agg.cliente.web,
      notasComerciales: agg.cliente.notasComerciales,
    },
    fiscal: agg.fiscal === null ? null : { ...agg.fiscal },
    estado: agg.cliente.estado,
    asignadoAUsuarioId: agg.asignacion?.usuarioId ?? null,
    version: agg.cliente.version,
  };
}

function definedEntries<T extends object>(value: T | undefined): Partial<T> {
  if (value === undefined) return {};
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export class ClientManagementService implements IClientManagementService {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: ClientManagementServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  private today() {
    return toBusinessDate(nowUtcIso(this.clock));
  }

  private evaluator(actor: AuthenticatedActor): Promise<ScopeEvaluator> {
    return ScopeEvaluator.create(actor, this.deps.accessControl, this.deps.portfolio, this.today());
  }

  private async loadOrThrow(id: string): Promise<ClientAggregate> {
    const agg = await this.deps.clients.findById(id);
    if (agg === null) throw new NotFoundError(CLIENT_MESSAGES.NOT_FOUND);
    return agg;
  }

  /** `UPDATE … WHERE version = ?` sin filas → 409 (si existe) o 404 (si ya no existe). */
  private async conflictOrNotFound(id: string): Promise<never> {
    const current = await this.deps.clients.findById(id);
    if (current === null) throw new NotFoundError(CLIENT_MESSAGES.NOT_FOUND);
    throw versionConflict(current.cliente.version);
  }

  private async readiness(agg: ClientAggregate, links?: readonly LinkWithPersona[]): Promise<ClientBillingReadiness> {
    const resolved = links ?? (await this.deps.contacts.listLinksForClient(agg.cliente.id));
    return evaluateClientBillingReadiness({ estado: agg.cliente.estado, fiscal: agg.fiscal, contactos: readinessContacts(resolved) });
  }

  private async buildDetail(actor: AuthenticatedActor, agg: ClientAggregate, evaluator?: ScopeEvaluator): Promise<ClientDetail> {
    const id = agg.cliente.id;
    const scope = evaluator ?? (await this.evaluator(actor));
    const [links, tags, pref] = await Promise.all([
      this.deps.contacts.listLinksForClient(id),
      this.deps.tags.listForClient(id),
      this.deps.clients.getPreference(actor.id, id),
    ]);

    // Edición global de una persona: bloqueada si está vinculada a algún cliente fuera del alcance del actor.
    const editable = new Map<string, boolean>();
    if (this.deps.accessControl.can(actor, PERMISOS.CLIENTS_UPDATE_ALL).allowed) {
      for (const l of links) editable.set(l.personaContactoId, true);
    } else if (links.length > 0) {
      const linked = await this.deps.contacts.linkedClientsForPersonas(links.map((l) => l.personaContactoId));
      for (const l of links) editable.set(l.personaContactoId, true);
      for (const row of linked) {
        if (!scope.canAccess(row.clienteId, row.assignedUserId, PERMISOS.CLIENTS_UPDATE_ALL)) editable.set(row.personaContactoId, false);
      }
    }

    const via = scope.via(id, agg.asignacion?.usuarioId ?? null);
    return {
      id,
      comercial: {
        nombre: agg.cliente.nombre,
        sector: agg.cliente.sector,
        ciudad: agg.cliente.ciudad,
        provinciaEstado: agg.cliente.provinciaEstado,
        paisComercial: agg.cliente.paisComercial,
        web: agg.cliente.web,
        notasComerciales: agg.cliente.notasComerciales,
      },
      fiscal:
        agg.fiscal === null
          ? null
          : {
              idFiscal: agg.fiscal.idFiscal,
              idFiscalNormalizado: agg.fiscal.idFiscalNormalizado,
              razonSocial: agg.fiscal.razonSocial,
              direccionFiscal: agg.fiscal.direccionFiscal,
              codigoPostal: agg.fiscal.codigoPostal,
              ciudadFiscal: agg.fiscal.ciudadFiscal,
              pais: agg.fiscal.pais,
              divisa: agg.fiscal.divisa,
              condicionesPagoDias: agg.fiscal.condicionesPagoDias,
              updatedAt: agg.fiscal.updatedAt,
            },
      estado: agg.cliente.estado,
      motivoEstado: agg.cliente.motivoEstado,
      asignacion:
        agg.asignacion === null
          ? null
          : {
              usuario: agg.asignacion.usuario,
              asignadoPorUsuarioId: agg.asignacion.asignadoPorUsuarioId,
              fechaAsignacion: agg.asignacion.fechaAsignacion,
              motivo: agg.asignacion.motivo,
            },
      accesoVia: via === null ? 'CARTERA' : VIA_TO_DTO[via],
      etiquetas: tags.map(toTagRef),
      contactos: links.map((l) => toLinkDto(l, editable.get(l.personaContactoId) ?? true)),
      favorito: pref?.favorito ?? false,
      ultimoAccesoAt: pref?.ultimoAccesoAt ?? null,
      billingReadiness: await this.readiness(agg, links),
      creadoPorUsuarioId: agg.cliente.creadoPorUsuarioId,
      version: agg.cliente.version,
      createdAt: agg.cliente.createdAt,
      updatedAt: agg.cliente.updatedAt,
    };
  }

  private async duplicateMatches(
    actor: AuthenticatedActor,
    normalized: string,
    excludeClientId?: string,
    evaluator?: ScopeEvaluator,
  ): Promise<DuplicateMatch[]> {
    const candidates = await this.deps.clients.findDuplicates(normalized, excludeClientId);
    if (candidates.length === 0) return [];
    const scope = evaluator ?? (await this.evaluator(actor));
    return candidates.map((c) => ({
      id: c.id,
      nombre: c.nombre,
      razonSocial: c.razonSocial,
      idFiscal: c.idFiscal,
      pais: c.pais,
      estado: c.estado,
      enTuCartera: scope.canAccess(c.id, c.assignedUserId),
    }));
  }

  private duplicateConflict(matches: DuplicateMatch[]): ConflictError {
    return new ConflictError(CLIENT_MESSAGES.DUPLICATE_FISCAL_ID, {
      details: { conflictType: 'DUPLICATE_FISCAL_ID', duplicateDetected: true, matches },
    });
  }

  private async assertAssignableUser(usuarioId: string): Promise<void> {
    const user = await this.deps.directory.findUser(usuarioId);
    if (user === null) throw new UnprocessableEntityError(CLIENT_MESSAGES.ASSIGNEE_NOT_FOUND, { details: { rule: 'ASSIGNEE' } });
    if (user.estadoCuenta !== 'ACTIVA') {
      throw new UnprocessableEntityError(CLIENT_MESSAGES.ASSIGNEE_INACTIVE, { details: { rule: 'ASSIGNEE' } });
    }
  }

  /* --------------------------------------------- Lectura --------------------------------------------- */

  async listClients(actor: AuthenticatedActor, query: ClientsListQuery, scope: AccessScopeFilter): Promise<ClientsPage> {
    const sortBy = query.sortBy ?? (query.recientes === true ? 'ultimoAcceso' : 'nombre');
    const sortDir = query.sortDir ?? (sortBy === 'nombre' ? 'asc' : 'desc');
    const { items, total } = await this.deps.clients.list(
      {
        page: query.page,
        pageSize: query.pageSize,
        actorUserId: actor.id,
        search: query.search,
        pais: query.pais,
        ciudad: query.ciudad,
        sector: query.sector,
        estado: query.estado,
        etiquetaId: query.etiquetaId,
        favoritos: query.favoritos,
        recientes: query.recientes,
        asignadoAUsuarioId: query.asignadoAUsuarioId,
        sortBy,
        sortDir,
      },
      scope,
    );
    const tagsByClient = await this.deps.tags.listForClients(items.map((i) => i.cliente.id));
    return {
      items: items.map((item) => ({
        id: item.cliente.id,
        nombre: item.cliente.nombre,
        razonSocial: item.fiscal?.razonSocial ?? null,
        idFiscal: item.fiscal?.idFiscal ?? null,
        paisFiscal: item.fiscal?.pais ?? null,
        divisa: item.fiscal?.divisa ?? null,
        sector: item.cliente.sector,
        ciudad: item.cliente.ciudad,
        provinciaEstado: item.cliente.provinciaEstado,
        paisComercial: item.cliente.paisComercial,
        estado: item.cliente.estado,
        etiquetas: (tagsByClient.get(item.cliente.id) ?? []).map(toTagRef),
        responsable: item.responsable,
        accesoVia: item.accesoVia,
        favorito: item.favorito,
        ultimoAccesoAt: item.ultimoAccesoAt,
        version: item.cliente.version,
        createdAt: item.cliente.createdAt,
        updatedAt: item.cliente.updatedAt,
      })),
      pagination: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async findDuplicates(actor: AuthenticatedActor, query: DuplicatesQuery, _scope: AccessScopeFilter): Promise<DuplicateMatch[]> {
    const normalized = normalizeFiscalIdLoose(query.idFiscal);
    if (normalized.length < 2) return [];
    return this.duplicateMatches(actor, normalized, query.excludeClientId);
  }

  async getClient(actor: AuthenticatedActor, id: string): Promise<ClientDetail> {
    const agg = await this.loadOrThrow(id);
    // «Recientes» (FR-04): preferencia personal, nunca incrementa `clientes.version`.
    await this.deps.clients.touchLastAccess(actor.id, id, nowUtcIso(this.clock));
    return this.buildDetail(actor, agg);
  }

  /* ---------------------------------------------- Alta ---------------------------------------------- */

  async createClient(actor: AuthenticatedActor, input: CreateClientCommand, ctx: RequestContext): Promise<ClientDetail> {
    const normalized = normalizeFiscalId(input.fiscal.idFiscal);
    const evaluator = await this.evaluator(actor);
    const matches = await this.duplicateMatches(actor, normalized, undefined, evaluator);
    // RB-19 / Q-03: jamás se fusiona automáticamente; se exige confirmación explícita con motivo.
    if (matches.length > 0 && input.confirmarDuplicado !== true) throw this.duplicateConflict(matches);

    if (input.asignadoAUsuarioId !== null) await this.assertAssignableUser(input.asignadoAUsuarioId);
    const etiquetaIds = [...new Set(input.etiquetaIds ?? [])];
    if (etiquetaIds.length > 0 && (await this.deps.tags.findByIds(etiquetaIds)).length !== etiquetaIds.length) {
      throw new UnprocessableEntityError(CLIENT_MESSAGES.UNKNOWN_TAGS, { details: { rule: 'UNKNOWN_TAGS' } });
    }

    const nowIso = nowUtcIso(this.clock);
    const id = this.newId();
    const cliente: ClientRecord = {
      id,
      nombre: input.comercial.nombre,
      sector: input.comercial.sector,
      ciudad: input.comercial.ciudad,
      provinciaEstado: input.comercial.provinciaEstado ?? null,
      paisComercial: input.comercial.paisComercial,
      web: input.comercial.web ?? null,
      notasComerciales: input.comercial.notasComerciales ?? null,
      estado: 'PENDIENTE_VALIDACION',
      motivoEstado: null,
      creadoPorUsuarioId: actor.id,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await this.deps.clients.insert({
      cliente,
      fiscal: {
        clienteId: id,
        idFiscal: input.fiscal.idFiscal,
        idFiscalNormalizado: normalized,
        razonSocial: input.fiscal.razonSocial,
        direccionFiscal: input.fiscal.direccionFiscal,
        codigoPostal: input.fiscal.codigoPostal ?? null,
        ciudadFiscal: input.fiscal.ciudadFiscal,
        pais: input.fiscal.pais,
        divisa: input.fiscal.divisa,
        condicionesPagoDias: input.fiscal.condicionesPagoDias ?? null,
        updatedAt: nowIso,
      },
      asignacion:
        input.asignadoAUsuarioId === null
          ? null
          : {
              clienteId: id,
              usuarioId: input.asignadoAUsuarioId,
              asignadoPorUsuarioId: actor.id,
              fechaAsignacion: nowIso,
              motivo: input.asignadoAUsuarioId === actor.id ? 'Autoasignación al crear el cliente' : 'Asignación inicial al crear el cliente',
            },
      etiquetas: etiquetaIds.map((etiquetaId) => ({ etiquetaId, asignadaPorUsuarioId: actor.id })),
    });

    const created = await this.loadOrThrow(id);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.CLIENT_CREATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.CLIENTE, id },
      after: { ...clientAuditSnapshot(created), etiquetaIds },
      context: toEventContext(ctx),
    });
    if (matches.length > 0) {
      await this.deps.eventBus.publish({
        type: AUDIT_ACTIONS.CLIENT_DUPLICATE_CONFIRMED,
        occurredAt: nowIso,
        actor: actorToEventActor(actor),
        entity: { tipo: AUDIT_ENTITIES.CLIENTE, id },
        after: { idFiscalNormalizado: normalized, coincidencias: matches.map((m) => m.id), operacion: 'ALTA' },
        motivo: input.motivoDuplicado?.trim() ?? null,
        context: toEventContext(ctx),
      });
    }
    return this.buildDetail(actor, created, evaluator);
  }

  /* --------------------------------------------- Edición --------------------------------------------- */

  async updateClient(actor: AuthenticatedActor, id: string, input: UpdateClientRequest, ctx: RequestContext): Promise<ClientDetail> {
    const current = await this.loadOrThrow(id);
    if (current.cliente.version !== input.version) throw versionConflict(current.cliente.version);

    const comercial = definedEntries(input.comercial) as ComercialChanges;
    const fiscal = definedEntries(input.fiscal) as FiscalChanges;
    let matches: DuplicateMatch[] = [];
    if (fiscal.idFiscal !== undefined) {
      const normalized = normalizeFiscalId(fiscal.idFiscal);
      fiscal.idFiscalNormalizado = normalized;
      if (normalized !== current.fiscal?.idFiscalNormalizado) {
        matches = await this.duplicateMatches(actor, normalized, id);
        if (matches.length > 0 && input.confirmarDuplicado !== true) throw this.duplicateConflict(matches);
      }
    }

    const nowIso = nowUtcIso(this.clock);
    const updated = await this.deps.clients.update(id, input.version, comercial, fiscal, nowIso);
    if (updated === null) return this.conflictOrNotFound(id);

    const after = await this.loadOrThrow(id);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.CLIENT_UPDATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.CLIENTE, id },
      before: clientAuditSnapshot(current),
      after: clientAuditSnapshot(after),
      context: toEventContext(ctx),
    });
    if (matches.length > 0) {
      await this.deps.eventBus.publish({
        type: AUDIT_ACTIONS.CLIENT_DUPLICATE_CONFIRMED,
        occurredAt: nowIso,
        actor: actorToEventActor(actor),
        entity: { tipo: AUDIT_ENTITIES.CLIENTE, id },
        after: { idFiscalNormalizado: fiscal.idFiscalNormalizado, coincidencias: matches.map((m) => m.id), operacion: 'EDICION' },
        motivo: input.motivoDuplicado?.trim() ?? null,
        context: toEventContext(ctx),
      });
    }
    return this.buildDetail(actor, after);
  }

  async changeClientState(
    actor: AuthenticatedActor,
    id: string,
    input: ChangeClientStateRequest,
    ctx: RequestContext,
  ): Promise<ClientDetail> {
    const current = await this.loadOrThrow(id);
    if (current.cliente.version !== input.version) throw versionConflict(current.cliente.version);
    const readiness = await this.readiness(current);
    assertClientStateTransition({ from: current.cliente.estado, to: input.estado, motivo: input.motivo, readiness });

    const nowIso = nowUtcIso(this.clock);
    const motivo = input.motivo?.trim() ? input.motivo.trim() : null;
    const updated = await this.deps.clients.changeState(id, input.version, input.estado, motivo, nowIso);
    if (updated === null) return this.conflictOrNotFound(id);

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.CLIENT_STATE_CHANGED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.CLIENTE, id },
      before: { estado: current.cliente.estado, version: current.cliente.version },
      after: { estado: updated.estado, version: updated.version },
      motivo,
      context: toEventContext(ctx),
    });
    return this.buildDetail(actor, await this.loadOrThrow(id));
  }

  async assignClient(actor: AuthenticatedActor, id: string, input: AssignClientRequest, ctx: RequestContext): Promise<ClientDetail> {
    const current = await this.loadOrThrow(id);
    if (current.cliente.version !== input.version) throw versionConflict(current.cliente.version);
    if (input.usuarioId !== null) await this.assertAssignableUser(input.usuarioId);

    const nowIso = nowUtcIso(this.clock);
    const updated = await this.deps.clients.assign(
      id,
      input.version,
      input.usuarioId === null
        ? null
        : { usuarioId: input.usuarioId, asignadoPorUsuarioId: actor.id, fechaAsignacion: nowIso, motivo: input.motivo },
      nowIso,
    );
    if (updated === null) return this.conflictOrNotFound(id);

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.CLIENT_ASSIGNED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.CLIENTE, id },
      before: { usuarioId: current.asignacion?.usuarioId ?? null },
      after: { usuarioId: input.usuarioId },
      motivo: input.motivo,
      context: toEventContext(ctx),
    });
    return this.buildDetail(actor, await this.loadOrThrow(id));
  }

  /* ------------------------------------- Preferencias y etiquetas ------------------------------------- */

  async setFavorite(actor: AuthenticatedActor, id: string, input: SetFavoriteRequest): Promise<{ clienteId: string; favorito: boolean }> {
    await this.loadOrThrow(id);
    await this.deps.clients.setFavorite(actor.id, id, input.favorito, nowUtcIso(this.clock));
    return { clienteId: id, favorito: input.favorito };
  }

  private async loadTagOrThrow(tagId: string) {
    const tag = await this.deps.tags.findById(tagId);
    if (tag === null) throw new NotFoundError(CLIENT_MESSAGES.TAG_NOT_FOUND);
    return tag;
  }

  async assignTag(
    actor: AuthenticatedActor,
    id: string,
    tagId: string,
    ctx: RequestContext,
  ): Promise<{ clienteId: string; etiquetas: TagRef[] }> {
    await this.loadOrThrow(id);
    const tag = await this.loadTagOrThrow(tagId);
    const nowIso = nowUtcIso(this.clock);
    if (await this.deps.tags.assignToClient(id, tagId, actor.id, nowIso)) {
      await this.deps.eventBus.publish({
        type: AUDIT_ACTIONS.CLIENT_TAG_ASSIGNED,
        occurredAt: nowIso,
        actor: actorToEventActor(actor),
        entity: { tipo: AUDIT_ENTITIES.CLIENTE, id },
        after: { etiquetaId: tag.id, nombre: tag.nombre },
        context: toEventContext(ctx),
      });
    }
    return { clienteId: id, etiquetas: (await this.deps.tags.listForClient(id)).map(toTagRef) };
  }

  async removeTag(
    actor: AuthenticatedActor,
    id: string,
    tagId: string,
    ctx: RequestContext,
  ): Promise<{ clienteId: string; etiquetas: TagRef[] }> {
    await this.loadOrThrow(id);
    const tag = await this.loadTagOrThrow(tagId);
    if (await this.deps.tags.removeFromClient(id, tagId)) {
      await this.deps.eventBus.publish({
        type: AUDIT_ACTIONS.CLIENT_TAG_REMOVED,
        occurredAt: nowUtcIso(this.clock),
        actor: actorToEventActor(actor),
        entity: { tipo: AUDIT_ENTITIES.CLIENTE, id },
        before: { etiquetaId: tag.id, nombre: tag.nombre },
        context: toEventContext(ctx),
      });
    }
    return { clienteId: id, etiquetas: (await this.deps.tags.listForClient(id)).map(toTagRef) };
  }

  /* ------------------------------------------ Fusión asistida ------------------------------------------ */

  async mergeClients(actor: AuthenticatedActor, input: MergeClientsRequest, ctx: RequestContext): Promise<ClientMergeResult> {
    const source = await this.loadOrThrow(input.sourceClientId);
    const target = await this.loadOrThrow(input.targetClientId);
    if (source.cliente.version !== input.sourceVersion) throw versionConflict(source.cliente.version);
    if (target.cliente.version !== input.targetVersion) throw versionConflict(target.cliente.version);
    if (target.cliente.estado === 'INACTIVO') {
      throw new UnprocessableEntityError(CLIENT_MESSAGES.MERGE_TARGET_INACTIVE, { details: { rule: 'MERGE_TARGET_STATE' } });
    }

    const nowIso = nowUtcIso(this.clock);
    const outcome = await this.deps.clients.merge({
      sourceId: source.cliente.id,
      targetId: target.cliente.id,
      sourceVersion: input.sourceVersion,
      targetVersion: input.targetVersion,
      transferirContactos: input.transferirContactos,
      transferirEtiquetas: input.transferirEtiquetas,
      actorId: actor.id,
      motivoEstadoOrigen: `Fusionado en «${target.cliente.nombre}»: ${input.motivo}`.slice(0, 300),
      now: nowIso,
    });
    if (!outcome.ok) {
      const [s, t] = await Promise.all([this.deps.clients.findById(source.cliente.id), this.deps.clients.findById(target.cliente.id)]);
      if (s === null || t === null) throw new NotFoundError(CLIENT_MESSAGES.NOT_FOUND);
      throw versionConflict(s.cliente.version !== input.sourceVersion ? s.cliente.version : t.cliente.version);
    }

    const [sourceAfter, targetAfter] = await Promise.all([this.loadOrThrow(source.cliente.id), this.loadOrThrow(target.cliente.id)]);
    const eventBase = { occurredAt: nowIso, actor: actorToEventActor(actor), motivo: input.motivo, context: toEventContext(ctx) };
    await this.deps.eventBus.publish({
      ...eventBase,
      type: AUDIT_ACTIONS.CLIENT_MERGED,
      entity: { tipo: AUDIT_ENTITIES.CLIENTE, id: target.cliente.id },
      before: { source: clientAuditSnapshot(source), target: clientAuditSnapshot(target) },
      after: {
        sourceClientId: source.cliente.id,
        targetClientId: target.cliente.id,
        contactosTransferidos: outcome.contactosTransferidos,
        etiquetasTransferidas: outcome.etiquetasTransferidas,
        sourceEstado: sourceAfter.cliente.estado,
        sourceVersion: sourceAfter.cliente.version,
        targetVersion: targetAfter.cliente.version,
      },
    });
    await this.deps.eventBus.publish({
      ...eventBase,
      type: AUDIT_ACTIONS.CLIENT_STATE_CHANGED,
      entity: { tipo: AUDIT_ENTITIES.CLIENTE, id: source.cliente.id },
      before: { estado: source.cliente.estado, version: source.cliente.version },
      after: { estado: sourceAfter.cliente.estado, version: sourceAfter.cliente.version, fusionadoEn: target.cliente.id },
    });

    const evaluator = await this.evaluator(actor);
    return {
      source: await this.buildDetail(actor, sourceAfter, evaluator),
      target: await this.buildDetail(actor, targetAfter, evaluator),
      contactosTransferidos: outcome.contactosTransferidos,
      etiquetasTransferidas: outcome.etiquetasTransferidas,
    };
  }
}
