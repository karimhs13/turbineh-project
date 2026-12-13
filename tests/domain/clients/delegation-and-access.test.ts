import { describe, expect, it, vi } from 'vitest';
import type { IClientManagementService } from '../../../src/application/clients/client-service';
import type { IContactManagementService } from '../../../src/application/clients/contact-service';
import type { IDelegationManagementService } from '../../../src/application/clients/delegation-service';
import type { ClientAccessInfo, IClientPortfolioResolver } from '../../../src/application/clients/ports';
import type { DomainEvent } from '../../../src/application/events/domain-event';
import { DomainEventBus } from '../../../src/application/events/domain-event-bus';
import { AuthorizationServiceProxy } from '../../../src/application/security/authorization-proxy';
import type { AuthenticatedActor, RequestContext } from '../../../src/application/security/types';
import {
  assertDelegationCreatable,
  computeDelegationStatus,
  delegationDurationDays,
  delegationsOverlap,
  findOverlappingDelegation,
  isDelegationEffectiveOn,
  type DelegationLike,
} from '../../../src/domain/clients/delegation-rules';
import { AccessControlService } from '../../../src/domain/security/access-control';
import { PERMISOS, type RolNombre } from '../../../src/domain/security/roles';
import { addDaysBusinessDate, parseBusinessDate, toBusinessDate, nowUtcIso, type BusinessDate } from '../../../src/shared/datetime';
import { ForbiddenError, NotFoundError, UnprocessableEntityError } from '../../../src/shared/errors';
import { ClientsListQuerySchema, type ClientDetail } from '../../../src/shared/schemas/clients';

const bd = (value: string): BusinessDate => parseBusinessDate(value);
const FIXED_NOW = new Date('2026-12-10T12:00:00.000Z');
const clock = () => FIXED_NOW;
const TODAY = toBusinessDate(nowUtcIso(clock));

function delegation(overrides: Partial<DelegationLike> = {}): DelegationLike {
  return {
    cedenteUsuarioId: 'B',
    receptorUsuarioId: 'A',
    clienteId: null,
    fechaInicio: '2026-12-01',
    fechaFin: '2026-12-15',
    activa: true,
    finalizadaPorUsuarioId: null,
    ...overrides,
  };
}

describe('computeDelegationStatus / isDelegationEffectiveOn (reloj inyectado)', () => {
  const d = delegation();

  it('antes de fechaInicio → PROGRAMADA (no efectiva)', () => {
    const today = addDaysBusinessDate(bd(d.fechaInicio), -1);
    expect(computeDelegationStatus(d, today)).toBe('PROGRAMADA');
    expect(isDelegationEffectiveOn(d, today)).toBe(false);
  });

  it('exactamente en fechaInicio y en fechaFin (rango inclusivo) → VIGENTE', () => {
    for (const today of [bd(d.fechaInicio), bd(d.fechaFin)]) {
      expect(computeDelegationStatus(d, today)).toBe('VIGENTE');
      expect(isDelegationEffectiveOn(d, today)).toBe(true);
    }
  });

  it('al día siguiente de fechaFin, aunque activa = true en BD → EXPIRADA (reversión automática sin Cron)', () => {
    const today = addDaysBusinessDate(bd(d.fechaFin), 1);
    expect(d.activa).toBe(true);
    expect(computeDelegationStatus(d, today)).toBe('EXPIRADA');
    expect(isDelegationEffectiveOn(d, today)).toBe(false);
  });

  it('activa = false con finalizadaPorUsuarioId → REVOCADA; sin él → EXPIRADA (sincronizada)', () => {
    const revocada = delegation({ activa: false, finalizadaPorUsuarioId: 'B' });
    expect(computeDelegationStatus(revocada, bd('2026-12-05'))).toBe('REVOCADA');
    expect(isDelegationEffectiveOn(revocada, bd('2026-12-05'))).toBe(false);
    expect(computeDelegationStatus(delegation({ activa: false }), bd('2026-12-20'))).toBe('EXPIRADA');
  });
});

describe('Validación de alta de delegaciones', () => {
  const base = { cedenteUsuarioId: 'B', receptorUsuarioId: 'A', fechaInicio: bd('2026-12-10'), fechaFin: bd('2026-12-20') };
  const ruleOf = (fn: () => void): unknown => {
    try {
      fn();
    } catch (error) {
      if (error instanceof UnprocessableEntityError) return error.details?.['rule'];
      throw error;
    }
    return null;
  };

  it('acepta una delegación válida, incluida la de exactamente 365 días', () => {
    expect(() => assertDelegationCreatable(base, TODAY)).not.toThrow();
    const fin = addDaysBusinessDate(bd('2026-12-10'), 364);
    expect(delegationDurationDays(bd('2026-12-10'), fin)).toBe(365);
    expect(() => assertDelegationCreatable({ ...base, fechaFin: fin }, TODAY)).not.toThrow();
  });

  it('rechaza auto-delegación, fechaFin < fechaInicio, fechaFin < hoy y duración > 365 días', () => {
    expect(ruleOf(() => assertDelegationCreatable({ ...base, receptorUsuarioId: 'B' }, TODAY))).toBe('DELEGATION_SELF');
    expect(ruleOf(() => assertDelegationCreatable({ ...base, fechaFin: bd('2026-12-09') }, TODAY))).toBe('DELEGATION_RANGE');
    expect(
      ruleOf(() => assertDelegationCreatable({ ...base, fechaInicio: bd('2026-12-01'), fechaFin: bd('2026-12-09') }, TODAY)),
    ).toBe('DELEGATION_EXPIRED');
    expect(ruleOf(() => assertDelegationCreatable({ ...base, fechaFin: addDaysBusinessDate(bd('2026-12-10'), 365) }, TODAY))).toBe(
      'DELEGATION_MAX_DURATION',
    );
  });

  it('detecta solapamiento exacto, cartera completa vs cliente específico y bordes inclusivos', () => {
    const existing = delegation({ clienteId: 'C1', fechaInicio: '2026-12-01', fechaFin: '2026-12-15' });
    expect(delegationsOverlap(delegation({ clienteId: 'C1' }), existing)).toBe(true);
    expect(delegationsOverlap(delegation({ clienteId: null, fechaInicio: '2026-12-15', fechaFin: '2026-12-20' }), existing)).toBe(true);
    expect(delegationsOverlap(delegation({ clienteId: 'C2' }), existing)).toBe(false);
    expect(delegationsOverlap(delegation({ clienteId: 'C1', fechaInicio: '2026-12-16', fechaFin: '2026-12-20' }), existing)).toBe(false);
    expect(delegationsOverlap(delegation({ receptorUsuarioId: 'Z', clienteId: 'C1' }), existing)).toBe(false);
    expect(delegationsOverlap(delegation({ clienteId: 'C1' }), { ...existing, activa: false })).toBe(false);
    expect(findOverlappingDelegation(delegation({ clienteId: 'C1' }), [existing])).toBe(existing);
  });
});

describe('AccessControlService.canAccessClient', () => {
  const acl = new AccessControlService();
  const ctx = (assignedUserId: string | null, delegations: DelegationLike[] = []) => ({
    clienteId: 'cliente-1',
    assignedUserId,
    delegations,
    today: bd('2026-12-10'),
    globalPermission: PERMISOS.CLIENTS_READ_ALL,
  });

  it.each(['ADMINISTRADOR', 'SUPERADMINISTRADOR'] as const)('%s accede a clientes sin asignar y de cualquier cartera (GLOBAL_ROLE)', (rol) => {
    expect(acl.canAccessClient({ id: 'adm', rol }, ctx(null))).toEqual({ allowed: true, via: 'GLOBAL_ROLE' });
    expect(acl.canAccessClient({ id: 'adm', rol }, ctx('otro'))).toEqual({ allowed: true, via: 'GLOBAL_ROLE' });
  });

  it('LECTOR accede a su cliente asignado (PORTFOLIO_ASSIGNMENT)', () => {
    expect(acl.canAccessClient({ id: 'A', rol: 'LECTOR' }, ctx('A'))).toEqual({ allowed: true, via: 'PORTFOLIO_ASSIGNMENT' });
  });

  it('LECTOR accede con delegación vigente de cartera o del cliente concreto (TEMPORARY_DELEGATION)', () => {
    expect(acl.canAccessClient({ id: 'A', rol: 'LECTOR' }, ctx('B', [delegation()]))).toEqual({ allowed: true, via: 'TEMPORARY_DELEGATION' });
    expect(acl.canAccessClient({ id: 'A', rol: 'LECTOR' }, ctx('B', [delegation({ clienteId: 'cliente-1' })])).allowed).toBe(true);
  });

  it('LECTOR es denegado en cliente de otra cartera sin delegación vigente', () => {
    const lector = { id: 'A', rol: 'LECTOR' as const };
    expect(acl.canAccessClient(lector, ctx('B')).allowed).toBe(false);
    expect(acl.canAccessClient(lector, ctx(null)).allowed).toBe(false);
    expect(acl.canAccessClient(lector, ctx('B', [delegation({ clienteId: 'otro-cliente' })])).allowed).toBe(false);
    expect(acl.canAccessClient(lector, ctx('B', [delegation({ fechaFin: '2026-12-09' })])).allowed).toBe(false);
    expect(acl.canAccessClient(lector, ctx('B', [delegation({ activa: false, finalizadaPorUsuarioId: 'B' })])).allowed).toBe(false);
  });

  it('no transitividad: B→A vigente no da acceso a C a los clientes de B aunque A→C esté vigente', () => {
    const chain = [delegation({ cedenteUsuarioId: 'B', receptorUsuarioId: 'A' }), delegation({ cedenteUsuarioId: 'A', receptorUsuarioId: 'C' })];
    const c = { id: 'C', rol: 'LECTOR' as const };
    expect(acl.canAccessClient(c, ctx('B', chain)).allowed).toBe(false);
    expect(acl.canAccessClient(c, ctx('A', chain))).toEqual({ allowed: true, via: 'TEMPORARY_DELEGATION' });
  });

  it('canAccessDelegation: LECTOR consulta siendo cedente o receptor y revoca solo como cedente', () => {
    const d = { cedenteUsuarioId: 'B', receptorUsuarioId: 'A' };
    expect(acl.canAccessDelegation({ id: 'A', rol: 'LECTOR' }, d, 'read').allowed).toBe(true);
    expect(acl.canAccessDelegation({ id: 'A', rol: 'LECTOR' }, d, 'revoke').allowed).toBe(false);
    expect(acl.canAccessDelegation({ id: 'B', rol: 'LECTOR' }, d, 'revoke').allowed).toBe(true);
    expect(acl.canAccessDelegation({ id: 'Z', rol: 'LECTOR' }, d, 'read').allowed).toBe(false);
    expect(acl.canAccessDelegation({ id: 'Z', rol: 'ADMINISTRADOR' }, d, 'revoke').allowed).toBe(true);
  });
});

describe('AuthorizationServiceProxy con cartera y delegaciones (Proxy)', () => {
  const reqCtx: RequestContext = { requestId: 'req-77', ipOrigen: '198.51.100.7', userAgent: 'vitest' };
  const actorOf = (id: string, rol: RolNombre): AuthenticatedActor => ({ id, email: `${id}@turbineh.com`, nombre: id, rol });
  const detail = { id: 'cliente-1' } as unknown as ClientDetail;

  function setup(info: ClientAccessInfo | null, contactLinks: Array<{ clienteId: string; assignedUserId: string | null }> | null = []) {
    const clients = {
      listClients: vi.fn<IClientManagementService['listClients']>(async () => ({
        items: [],
        pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
      })),
      findDuplicates: vi.fn<IClientManagementService['findDuplicates']>(async () => []),
      createClient: vi.fn<IClientManagementService['createClient']>(async () => detail),
      getClient: vi.fn<IClientManagementService['getClient']>(async () => detail),
      updateClient: vi.fn<IClientManagementService['updateClient']>(async () => detail),
      changeClientState: vi.fn<IClientManagementService['changeClientState']>(async () => detail),
      assignClient: vi.fn<IClientManagementService['assignClient']>(async () => detail),
      setFavorite: vi.fn<IClientManagementService['setFavorite']>(async () => ({ clienteId: 'cliente-1', favorito: true })),
      assignTag: vi.fn<IClientManagementService['assignTag']>(async () => ({ clienteId: 'cliente-1', etiquetas: [] })),
      removeTag: vi.fn<IClientManagementService['removeTag']>(async () => ({ clienteId: 'cliente-1', etiquetas: [] })),
      mergeClients: vi.fn<IClientManagementService['mergeClients']>(),
    } satisfies IClientManagementService;
    const contacts = {
      listContacts: vi.fn<IContactManagementService['listContacts']>(),
      createContact: vi.fn<IContactManagementService['createContact']>(),
      updateContact: vi.fn<IContactManagementService['updateContact']>(),
      deactivateContact: vi.fn<IContactManagementService['deactivateContact']>(),
      reactivateContact: vi.fn<IContactManagementService['reactivateContact']>(),
      linkContact: vi.fn<IContactManagementService['linkContact']>(),
      updateLink: vi.fn<IContactManagementService['updateLink']>(),
      deactivateLink: vi.fn<IContactManagementService['deactivateLink']>(),
    } satisfies IContactManagementService;
    const delegations = {
      listDelegations: vi.fn<IDelegationManagementService['listDelegations']>(),
      listCandidates: vi.fn<IDelegationManagementService['listCandidates']>(),
      createDelegation: vi.fn<IDelegationManagementService['createDelegation']>(),
      revokeDelegation: vi.fn<IDelegationManagementService['revokeDelegation']>(),
      syncExpiredDelegations: vi.fn<IDelegationManagementService['syncExpiredDelegations']>(),
    } satisfies IDelegationManagementService;
    const resolver = {
      resolveClientAccess: vi.fn<IClientPortfolioResolver['resolveClientAccess']>(async () => info),
      findActiveDelegationsForReceptor: vi.fn<IClientPortfolioResolver['findActiveDelegationsForReceptor']>(async () => info?.delegations ?? []),
      findContactLinkedClients: vi.fn<IClientPortfolioResolver['findContactLinkedClients']>(async () => contactLinks),
      findDelegationParties: vi.fn<IClientPortfolioResolver['findDelegationParties']>(async () => ({
        cedenteUsuarioId: 'B',
        receptorUsuarioId: 'A',
      })),
    } satisfies IClientPortfolioResolver;
    const published: DomainEvent[] = [];
    const bus = new DomainEventBus();
    bus.subscribe({ name: 'Captura', supports: () => true, handle: async (e) => void published.push(e) });
    const proxy = new AuthorizationServiceProxy({
      users: {} as never,
      audit: {} as never,
      accessControl: new AccessControlService(),
      eventBus: bus,
      targetRoles: { findRolById: async () => null },
      clock,
      clients,
      contacts,
      delegations,
      portfolioResolver: resolver,
    });
    return { proxy, clients, contacts, delegations, resolver, published };
  }

  const foreignClient: ClientAccessInfo = { clienteId: 'cliente-1', estado: 'ACTIVO', assignedUserId: 'B', delegations: [] };

  it('si canAccessClient deniega: publica AUTHZ_DENIED, lanza ForbiddenError y NUNCA invoca al servicio real', async () => {
    const { proxy, clients, contacts, published } = setup(foreignClient);
    const lector = actorOf('A', 'LECTOR');
    await expect(proxy.getClient(lector, 'cliente-1', reqCtx)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(proxy.updateClient(lector, 'cliente-1', { version: 1, comercial: { nombre: 'X Y' } }, reqCtx)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(
      proxy.linkClientContact(
        lector,
        'cliente-1',
        { mode: 'existing', personaContactoId: '30000000-0000-4000-8000-000000000001', rol: 'COMERCIAL', idioma: 'es', consentimientoWhatsApp: false },
        reqCtx,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(clients.getClient).not.toHaveBeenCalled();
    expect(clients.updateClient).not.toHaveBeenCalled();
    expect(contacts.linkContact).not.toHaveBeenCalled();
    expect(published.map((e) => e.type)).toEqual(['AUTHZ_DENIED', 'AUTHZ_DENIED', 'AUTHZ_DENIED']);
    expect(published[0]).toMatchObject({
      actor: { usuarioId: 'A', rol: 'LECTOR' },
      entity: { tipo: 'Cliente', id: 'cliente-1' },
      after: { permisoRequerido: 'clients.read', operacion: 'clients.get', clienteId: 'cliente-1' },
      context: { requestId: 'req-77' },
    });
  });

  it('delega al servicio real con delegación vigente y con permiso global sin consultar la cartera', async () => {
    const delegated: ClientAccessInfo = { ...foreignClient, delegations: [delegation()] };
    const { proxy, clients, resolver, published } = setup(delegated);
    await proxy.getClient(actorOf('A', 'LECTOR'), 'cliente-1', reqCtx);
    expect(clients.getClient).toHaveBeenCalledTimes(1);
    await proxy.getClient(actorOf('adm', 'ADMINISTRADOR'), 'cliente-1', reqCtx);
    expect(clients.getClient).toHaveBeenCalledTimes(2);
    expect(resolver.resolveClientAccess).toHaveBeenCalledTimes(1);
    expect(published).toEqual([]);
  });

  it('cliente inexistente → NotFoundError sin AUTHZ_DENIED', async () => {
    const { proxy, clients, published } = setup(null);
    await expect(proxy.getClient(actorOf('A', 'LECTOR'), 'nope', reqCtx)).rejects.toBeInstanceOf(NotFoundError);
    expect(clients.getClient).not.toHaveBeenCalled();
    expect(published).toEqual([]);
  });

  it('listados: inyecta AccessScopeFilter SCOPED al LECTOR y ALL al Administrador', async () => {
    const { proxy, clients } = setup(foreignClient);
    const query = ClientsListQuerySchema.parse({});
    await proxy.listClients(actorOf('A', 'LECTOR'), query, reqCtx);
    await proxy.listClients(actorOf('adm', 'ADMINISTRADOR'), query, reqCtx);
    expect(clients.listClients.mock.calls[0]?.[2]).toEqual({ mode: 'SCOPED', userId: 'A', effectiveDate: '2026-12-10' });
    expect(clients.listClients.mock.calls[1]?.[2]).toEqual({ mode: 'ALL' });
  });

  it('cambio de estado administrativo por un LECTOR en su propia cartera → 403 sin invocar al servicio', async () => {
    const own: ClientAccessInfo = { ...foreignClient, assignedUserId: 'A' };
    const { proxy, clients, published } = setup(own);
    await expect(proxy.changeClientState(actorOf('A', 'LECTOR'), 'cliente-1', { estado: 'BLOQUEADO', motivo: 'Impago grave', version: 1 }, reqCtx)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(clients.changeClientState).not.toHaveBeenCalled();
    expect(published[0]?.after).toMatchObject({ permisoRequerido: 'clients.update_all' });
    await proxy.changeClientState(actorOf('A', 'LECTOR'), 'cliente-1', { estado: 'BAJA_SOLICITADA', motivo: 'Cierre previsto', version: 1 }, reqCtx);
    expect(clients.changeClientState).toHaveBeenCalledTimes(1);
  });

  it('alta por LECTOR: autoasignación forzada y 403 si intenta asignar a un tercero', async () => {
    const { proxy, clients, published } = setup(foreignClient);
    const input = {
      comercial: { nombre: 'Nueva SL', sector: 'Energía', ciudad: 'Cádiz', paisComercial: 'ES' },
      fiscal: { idFiscal: 'B-11000111', razonSocial: 'Nueva SL', direccionFiscal: 'Calle 1', ciudadFiscal: 'Cádiz', pais: 'ES', divisa: 'EUR' },
    };
    await proxy.createClient(actorOf('A', 'LECTOR'), input, reqCtx);
    expect(clients.createClient.mock.calls[0]?.[1].asignadoAUsuarioId).toBe('A');
    await expect(proxy.createClient(actorOf('A', 'LECTOR'), { ...input, asignadoAUsuarioId: 'B' }, reqCtx)).rejects.toBeInstanceOf(ForbiddenError);
    expect(clients.createClient).toHaveBeenCalledTimes(1);
    expect(published[0]?.after).toMatchObject({ permisoRequerido: 'clients.assign' });
  });

  it('contacto compartido con otra cartera: LECTOR no puede editarlo globalmente', async () => {
    const { proxy, contacts, published } = setup(foreignClient, [
      { clienteId: 'propio', assignedUserId: 'A' },
      { clienteId: 'ajeno', assignedUserId: 'B' },
    ]);
    await expect(proxy.updateContact(actorOf('A', 'LECTOR'), 'p1', { nombre: 'Otro', version: 1 }, reqCtx)).rejects.toBeInstanceOf(ForbiddenError);
    expect(contacts.updateContact).not.toHaveBeenCalled();
    expect(published[0]).toMatchObject({ type: 'AUTHZ_DENIED', after: { clientesFueraDeAlcance: ['ajeno'] } });
  });

  it('delegaciones: LECTOR no crea en nombre de otro ni revoca como receptor', async () => {
    const { proxy, delegations, published } = setup(foreignClient);
    await expect(
      proxy.createDelegation(
        actorOf('A', 'LECTOR'),
        { cedenteUsuarioId: 'B', receptorUsuarioId: 'A', clienteId: null, fechaInicio: '2026-12-10', fechaFin: '2026-12-12', motivo: 'Vacaciones' },
        reqCtx,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(proxy.revokeDelegation(actorOf('A', 'LECTOR'), 'd1', { motivo: 'Ya no hace falta' }, reqCtx)).rejects.toBeInstanceOf(ForbiddenError);
    expect(delegations.createDelegation).not.toHaveBeenCalled();
    expect(delegations.revokeDelegation).not.toHaveBeenCalled();
    expect(published.map((e) => e.type)).toEqual(['AUTHZ_DENIED', 'AUTHZ_DENIED']);
  });
});
