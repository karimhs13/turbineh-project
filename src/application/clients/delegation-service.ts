import {
  assertDelegationCreatable,
  AUTO_EXPIRY_REASON,
  computeDelegationStatus,
  findOverlappingDelegation,
} from '../../domain/clients/delegation-rules';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { nowUtcIso, parseBusinessDate, toBusinessDate, type BusinessDate } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import { buildPaginationMeta, type PaginationMeta } from '../../shared/schemas/common';
import type {
  CreateDelegationRequest,
  DelegationCandidate,
  DelegationPublic,
  DelegationsListQuery,
  RevokeDelegationRequest,
} from '../../shared/schemas/delegations';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import type { AccessScopeFilter, DelegationRecord, DelegationView, IClientRepository, IDelegationRepository } from './ports';

export interface DelegationsPage {
  items: DelegationPublic[];
  pagination: PaginationMeta;
}

/** Sujeto real del Proxy para delegaciones temporales (FR-73, RB-29). */
export interface IDelegationManagementService {
  listDelegations(actor: AuthenticatedActor, query: DelegationsListQuery, scope: AccessScopeFilter): Promise<DelegationsPage>;
  listCandidates(actor: AuthenticatedActor): Promise<DelegationCandidate[]>;
  createDelegation(actor: AuthenticatedActor, input: CreateDelegationRequest, ctx: RequestContext): Promise<DelegationPublic>;
  revokeDelegation(actor: AuthenticatedActor, id: string, input: RevokeDelegationRequest, ctx: RequestContext): Promise<DelegationPublic>;
  /** Reversión automática perezosa: marca vencidas como inactivas y publica `DELEGATION_EXPIRED`. */
  syncExpiredDelegations(today: BusinessDate): Promise<number>;
}

export const DELEGATION_MESSAGES = {
  NOT_FOUND: 'La delegación temporal solicitada no existe.',
  USER_NOT_FOUND: 'El usuario indicado no existe.',
  USER_INACTIVE: 'Solo se puede delegar entre usuarios con cuenta activa.',
  CLIENT_NOT_FOUND: 'El cliente indicado no existe.',
  CLIENT_NOT_OWNED: 'El cliente indicado no pertenece a la cartera asignada del cedente.',
  OVERLAP: 'Ya existe una delegación activa del mismo cedente al mismo receptor que se solapa con esas fechas.',
  NOT_ACTIVE: 'La delegación ya no está activa (expirada o revocada).',
} as const;

export interface DelegationManagementServiceDeps {
  delegations: IDelegationRepository;
  clients: Pick<IClientRepository, 'findById'>;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

function delegationSnapshot(d: DelegationRecord) {
  return {
    cedenteUsuarioId: d.cedenteUsuarioId,
    receptorUsuarioId: d.receptorUsuarioId,
    clienteId: d.clienteId,
    fechaInicio: d.fechaInicio,
    fechaFin: d.fechaFin,
    activa: d.activa,
  };
}

export class DelegationManagementService implements IDelegationManagementService {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: DelegationManagementServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  private today(): BusinessDate {
    return toBusinessDate(nowUtcIso(this.clock));
  }

  private toPublic(view: DelegationView, today: BusinessDate): DelegationPublic {
    return {
      id: view.id,
      cedente: view.cedente,
      receptor: view.receptor,
      cliente: view.cliente,
      fechaInicio: view.fechaInicio,
      fechaFin: view.fechaFin,
      activa: view.activa,
      estadoEfectivo: computeDelegationStatus(view, today),
      motivo: view.motivo,
      creadoPorUsuarioId: view.creadoPorUsuarioId,
      finalizadaEn: view.finalizadaEn,
      finalizadaPorUsuarioId: view.finalizadaPorUsuarioId,
      motivoFinalizacion: view.motivoFinalizacion,
      createdAt: view.createdAt,
      updatedAt: view.updatedAt,
    };
  }

  async syncExpiredDelegations(today: BusinessDate): Promise<number> {
    const nowIso = nowUtcIso(this.clock);
    const expired = await this.deps.delegations.syncExpired(today, nowIso, AUTO_EXPIRY_REASON);
    for (const d of expired) {
      await this.deps.eventBus.publish({
        type: AUDIT_ACTIONS.DELEGATION_EXPIRED,
        occurredAt: nowIso,
        actor: null,
        entity: { tipo: AUDIT_ENTITIES.DELEGACION_TEMPORAL, id: d.id },
        before: { ...delegationSnapshot(d), activa: true },
        after: { ...delegationSnapshot(d), activa: false, finalizadaEn: d.finalizadaEn },
        motivo: AUTO_EXPIRY_REASON,
        context: { requestId: null, ipOrigen: null },
      });
    }
    return expired.length;
  }

  async listDelegations(_actor: AuthenticatedActor, query: DelegationsListQuery, scope: AccessScopeFilter): Promise<DelegationsPage> {
    const today = this.today();
    await this.syncExpiredDelegations(today);
    const { items, total } = await this.deps.delegations.list(
      {
        page: query.page,
        pageSize: query.pageSize,
        estadoEfectivo: query.estadoEfectivo,
        cedenteUsuarioId: query.cedenteUsuarioId,
        receptorUsuarioId: query.receptorUsuarioId,
        clienteId: query.clienteId,
      },
      scope,
      today,
    );
    return { items: items.map((v) => this.toPublic(v, today)), pagination: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  async listCandidates(_actor: AuthenticatedActor): Promise<DelegationCandidate[]> {
    const users = await this.deps.delegations.listActiveUsers();
    return users.map((u) => ({ id: u.id, nombre: u.nombre, email: u.email, rol: u.rol }));
  }

  private async requireActiveUser(id: string): Promise<void> {
    const user = await this.deps.delegations.findUser(id);
    if (user === null) throw new NotFoundError(DELEGATION_MESSAGES.USER_NOT_FOUND);
    if (user.estadoCuenta !== 'ACTIVA') {
      throw new UnprocessableEntityError(DELEGATION_MESSAGES.USER_INACTIVE, { details: { rule: 'DELEGATION_USER_INACTIVE', usuarioId: id } });
    }
  }

  async createDelegation(actor: AuthenticatedActor, input: CreateDelegationRequest, ctx: RequestContext): Promise<DelegationPublic> {
    const today = this.today();
    const fechaInicio = parseBusinessDate(input.fechaInicio);
    const fechaFin = parseBusinessDate(input.fechaFin);
    await this.requireActiveUser(input.cedenteUsuarioId);
    await this.requireActiveUser(input.receptorUsuarioId);
    assertDelegationCreatable({ cedenteUsuarioId: input.cedenteUsuarioId, receptorUsuarioId: input.receptorUsuarioId, fechaInicio, fechaFin }, today);

    const clienteId = input.clienteId ?? null;
    if (clienteId !== null) {
      const client = await this.deps.clients.findById(clienteId);
      if (client === null) throw new NotFoundError(DELEGATION_MESSAGES.CLIENT_NOT_FOUND);
      if (client.asignacion?.usuarioId !== input.cedenteUsuarioId) {
        throw new UnprocessableEntityError(DELEGATION_MESSAGES.CLIENT_NOT_OWNED, { details: { rule: 'DELEGATION_CLIENT_SCOPE' } });
      }
    }

    // Las vencidas se desactivan antes de comprobar solapes (no deben bloquear una nueva delegación).
    await this.syncExpiredDelegations(today);
    const nowIso = nowUtcIso(this.clock);
    const record: DelegationRecord = {
      id: this.newId(),
      cedenteUsuarioId: input.cedenteUsuarioId,
      receptorUsuarioId: input.receptorUsuarioId,
      clienteId,
      fechaInicio,
      fechaFin,
      activa: true,
      motivo: input.motivo,
      creadoPorUsuarioId: actor.id,
      finalizadaEn: null,
      finalizadaPorUsuarioId: null,
      motivoFinalizacion: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const existing = await this.deps.delegations.findActiveBetween(input.cedenteUsuarioId, input.receptorUsuarioId);
    const overlap = findOverlappingDelegation(record, existing);
    if (overlap !== null) {
      throw new ConflictError(DELEGATION_MESSAGES.OVERLAP, { details: { conflictType: 'DELEGATION_OVERLAP', delegationId: overlap.id } });
    }

    await this.deps.delegations.insert(record);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.DELEGATION_CREATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.DELEGACION_TEMPORAL, id: record.id },
      after: delegationSnapshot(record),
      motivo: input.motivo,
      context: toEventContext(ctx),
    });
    const view = await this.deps.delegations.findById(record.id);
    if (view === null) throw new NotFoundError(DELEGATION_MESSAGES.NOT_FOUND);
    return this.toPublic(view, today);
  }

  async revokeDelegation(
    actor: AuthenticatedActor,
    id: string,
    input: RevokeDelegationRequest,
    ctx: RequestContext,
  ): Promise<DelegationPublic> {
    const today = this.today();
    await this.syncExpiredDelegations(today);
    const current = await this.deps.delegations.findById(id);
    if (current === null) throw new NotFoundError(DELEGATION_MESSAGES.NOT_FOUND);
    if (!current.activa) throw new UnprocessableEntityError(DELEGATION_MESSAGES.NOT_ACTIVE, { details: { rule: 'DELEGATION_STATE' } });

    const nowIso = nowUtcIso(this.clock);
    const revoked = await this.deps.delegations.revoke(id, actor.id, input.motivo, nowIso);
    if (revoked === null) throw new UnprocessableEntityError(DELEGATION_MESSAGES.NOT_ACTIVE, { details: { rule: 'DELEGATION_STATE' } });
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.DELEGATION_REVOKED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.DELEGACION_TEMPORAL, id },
      before: delegationSnapshot(current),
      after: { ...delegationSnapshot(revoked), finalizadaEn: revoked.finalizadaEn, finalizadaPorUsuarioId: revoked.finalizadaPorUsuarioId },
      motivo: input.motivo,
      context: toEventContext(ctx),
    });
    const view = await this.deps.delegations.findById(id);
    if (view === null) throw new NotFoundError(DELEGATION_MESSAGES.NOT_FOUND);
    return this.toPublic(view, today);
  }
}
