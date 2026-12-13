import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { checkDeactivation, checkReactivation, checkRoleChange } from '../../domain/security/user-rules';
import { nowUtcIso } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import type { UserPublic } from '../../shared/schemas/auth';
import { buildPaginationMeta, type PaginationMeta } from '../../shared/schemas/common';
import type {
  CreateUserRequest,
  UpdateUserRequest,
  UserStatusChangeRequest,
  UsersListQuery,
} from '../../shared/schemas/users';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock, IPasswordHasher, IUserRepository, UserRecord } from './ports';
import { actorToEventActor, toEventContext, toUserPublic, type AuthenticatedActor, type RequestContext } from './types';

export interface UsersPage {
  items: UserPublic[];
  pagination: PaginationMeta;
}

/**
 * Sujeto real del patrón Proxy: casos de uso de gestión de usuarios internos (FR-03, RB-27).
 * No comprueba permisos (responsabilidad exclusiva de `AuthorizationServiceProxy`), pero sí
 * las reglas de integridad: duplicados, concurrencia optimista, auto-desactivación y último Superadministrador.
 */
export interface IUserManagementService {
  listUsers(actor: AuthenticatedActor, query: UsersListQuery): Promise<UsersPage>;
  getUser(actor: AuthenticatedActor, id: string): Promise<UserPublic>;
  createUser(actor: AuthenticatedActor, input: CreateUserRequest, ctx: RequestContext): Promise<UserPublic>;
  updateUser(actor: AuthenticatedActor, id: string, input: UpdateUserRequest, ctx: RequestContext): Promise<UserPublic>;
  deactivateUser(actor: AuthenticatedActor, id: string, input: UserStatusChangeRequest, ctx: RequestContext): Promise<UserPublic>;
  reactivateUser(actor: AuthenticatedActor, id: string, input: UserStatusChangeRequest, ctx: RequestContext): Promise<UserPublic>;
}

export const USER_MESSAGES = {
  NOT_FOUND: 'El usuario solicitado no existe.',
  DUPLICATE_EMAIL: 'Ya existe un usuario con ese correo electrónico.',
  VERSION_CONFLICT: 'El usuario ha sido modificado por otra persona. Recargue los datos e inténtelo de nuevo.',
} as const;

export interface UserManagementServiceDeps {
  users: IUserRepository;
  hasher: IPasswordHasher;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

export class UserManagementService implements IUserManagementService {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: UserManagementServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  private async loadOrThrow(id: string): Promise<UserRecord> {
    const user = await this.deps.users.findById(id);
    if (!user) throw new NotFoundError(USER_MESSAGES.NOT_FOUND);
    return user;
  }

  private assertVersion(user: UserRecord, expected: number): void {
    if (user.version !== expected) {
      throw new ConflictError(USER_MESSAGES.VERSION_CONFLICT, { details: { currentVersion: user.version } });
    }
  }

  /** Traduce un `UPDATE … WHERE version = ?` sin filas en 409 (si existe) o 404 (si ya no existe). */
  private async conflictOrNotFound(id: string): Promise<never> {
    const current = await this.deps.users.findById(id);
    if (!current) throw new NotFoundError(USER_MESSAGES.NOT_FOUND);
    throw new ConflictError(USER_MESSAGES.VERSION_CONFLICT, { details: { currentVersion: current.version } });
  }

  async listUsers(_actor: AuthenticatedActor, query: UsersListQuery): Promise<UsersPage> {
    const { items, total } = await this.deps.users.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      rol: query.rol,
      estadoCuenta: query.estadoCuenta,
    });
    return { items: items.map(toUserPublic), pagination: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  async getUser(_actor: AuthenticatedActor, id: string): Promise<UserPublic> {
    return toUserPublic(await this.loadOrThrow(id));
  }

  async createUser(actor: AuthenticatedActor, input: CreateUserRequest, ctx: RequestContext): Promise<UserPublic> {
    if (await this.deps.users.findByEmail(input.email)) {
      throw new ConflictError(USER_MESSAGES.DUPLICATE_EMAIL);
    }
    const nowIso = nowUtcIso(this.clock);
    const result = await this.deps.users.insert({
      id: this.newId(),
      nombre: input.nombre,
      email: input.email,
      passwordHash: await this.deps.hasher.hashPassword(input.password),
      rol: input.rol,
      createdAt: nowIso,
    });
    if (!result.ok) throw new ConflictError(USER_MESSAGES.DUPLICATE_EMAIL);

    const created = toUserPublic(result.user);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.USER_CREATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.USUARIO, id: created.id },
      after: created,
      context: toEventContext(ctx),
    });
    return created;
  }

  async updateUser(actor: AuthenticatedActor, id: string, input: UpdateUserRequest, ctx: RequestContext): Promise<UserPublic> {
    const target = await this.loadOrThrow(id);
    this.assertVersion(target, input.version);

    const roleChanged = input.rol !== undefined && input.rol !== target.rol;
    if (roleChanged && input.rol !== undefined) {
      const activeSuperadmins = await this.deps.users.countActiveByRol('SUPERADMINISTRADOR');
      const violation = checkRoleChange(target, input.rol, activeSuperadmins);
      if (violation) throw new UnprocessableEntityError(violation);
    }

    const nowIso = nowUtcIso(this.clock);
    const updated = await this.deps.users.updateProfile(id, input.version, { nombre: input.nombre, rol: input.rol }, nowIso);
    if (!updated) return this.conflictOrNotFound(id);

    const before = toUserPublic(target);
    const after = toUserPublic(updated);
    await this.deps.eventBus.publish({
      type: roleChanged ? AUDIT_ACTIONS.USER_ROLE_CHANGED : AUDIT_ACTIONS.USER_UPDATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.USUARIO, id },
      before,
      after,
      motivo: input.motivo ?? null,
      context: toEventContext(ctx),
    });
    return after;
  }

  async deactivateUser(
    actor: AuthenticatedActor,
    id: string,
    input: UserStatusChangeRequest,
    ctx: RequestContext,
  ): Promise<UserPublic> {
    const target = await this.loadOrThrow(id);
    this.assertVersion(target, input.version);
    const activeSuperadmins = await this.deps.users.countActiveByRol('SUPERADMINISTRADOR');
    const violation = checkDeactivation(actor.id, target, activeSuperadmins);
    if (violation) throw new UnprocessableEntityError(violation);

    const nowIso = nowUtcIso(this.clock);
    const result = await this.deps.users.deactivate(id, input.version, nowIso);
    if (!result) return this.conflictOrNotFound(id);

    const after = toUserPublic(result.user);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.USER_DEACTIVATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.USUARIO, id },
      before: toUserPublic(target),
      after: { ...after, sesionesRevocadas: result.revokedSessions },
      motivo: input.motivo,
      context: toEventContext(ctx),
    });
    return after;
  }

  async reactivateUser(
    actor: AuthenticatedActor,
    id: string,
    input: UserStatusChangeRequest,
    ctx: RequestContext,
  ): Promise<UserPublic> {
    const target = await this.loadOrThrow(id);
    this.assertVersion(target, input.version);
    const violation = checkReactivation(target);
    if (violation) throw new UnprocessableEntityError(violation);

    const nowIso = nowUtcIso(this.clock);
    const updated = await this.deps.users.reactivate(id, input.version, nowIso);
    if (!updated) return this.conflictOrNotFound(id);

    const after = toUserPublic(updated);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.USER_REACTIVATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.USUARIO, id },
      before: toUserPublic(target),
      after,
      motivo: input.motivo,
      context: toEventContext(ctx),
    });
    return after;
  }
}
