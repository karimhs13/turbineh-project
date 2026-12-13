import { describe, expect, it, vi } from 'vitest';
import { AuditoriaObserver } from '../../../src/application/events/auditoria-observer';
import type { DomainEvent, IDomainEventObserver } from '../../../src/application/events/domain-event';
import { DomainEventBus } from '../../../src/application/events/domain-event-bus';
import type { IAuditQueryService } from '../../../src/application/security/audit-query-service';
import { AuthorizationServiceProxy } from '../../../src/application/security/authorization-proxy';
import type { AuditRecord, IAuditRepository } from '../../../src/application/security/ports';
import type { AuthenticatedActor, RequestContext } from '../../../src/application/security/types';
import type { IUserManagementService } from '../../../src/application/security/user-management-service';
import { AccessControlService } from '../../../src/domain/security/access-control';
import type { RolNombre } from '../../../src/domain/security/roles';
import { ForbiddenError } from '../../../src/shared/errors';
import type { UserPublic } from '../../../src/shared/schemas/auth';

function makeEvent(type: string, overrides: Partial<DomainEvent> = {}): DomainEvent {
  return {
    type,
    occurredAt: '2026-12-10T10:00:00.000Z',
    actor: { usuarioId: 'u-1', email: 'admin@turbineh.com', rol: 'ADMINISTRADOR' },
    entity: { tipo: 'Usuario', id: 'u-2' },
    context: { requestId: 'req-1', ipOrigen: '203.0.113.5' },
    ...overrides,
  };
}

class RecordingObserver implements IDomainEventObserver {
  readonly received: string[] = [];
  constructor(
    readonly name: string,
    private readonly accepted: ReadonlySet<string>,
    private readonly log: string[],
  ) {}
  supports(eventType: string): boolean {
    return this.accepted.has(eventType);
  }
  async handle(event: DomainEvent): Promise<void> {
    this.received.push(event.type);
    this.log.push(`${this.name}:${event.type}`);
  }
}

class InMemoryAuditRepository implements IAuditRepository {
  readonly records: AuditRecord[] = [];
  async append(record: AuditRecord): Promise<void> {
    this.records.push(record);
  }
  async findPaginated(): Promise<{ items: AuditRecord[]; total: number }> {
    return { items: [...this.records], total: this.records.length };
  }
}

describe('DomainEventBus (Observer)', () => {
  it('notifica a múltiples observadores suscritos, en orden, y omite a los que no soportan el evento', async () => {
    const log: string[] = [];
    const bus = new DomainEventBus();
    const a = new RecordingObserver('A', new Set(['USER_CREATED', 'AUTHZ_DENIED']), log);
    const b = new RecordingObserver('B', new Set(['USER_CREATED']), log);
    const c = new RecordingObserver('C', new Set(['OTRO_EVENTO']), log);
    bus.subscribe(a);
    bus.subscribe(b);
    bus.subscribe(c);

    await bus.publish(makeEvent('USER_CREATED'));
    await bus.publish(makeEvent('AUTHZ_DENIED'));

    expect(log).toEqual(['A:USER_CREATED', 'B:USER_CREATED', 'A:AUTHZ_DENIED']);
    expect(c.received).toEqual([]);
  });

  it('permite cancelar la suscripción y rechaza suscripciones duplicadas', async () => {
    const log: string[] = [];
    const bus = new DomainEventBus();
    const a = new RecordingObserver('A', new Set(['USER_CREATED']), log);
    const unsubscribe = bus.subscribe(a);
    expect(() => bus.subscribe(a)).toThrow(/ya está suscrito/);
    unsubscribe();
    await bus.publish(makeEvent('USER_CREATED'));
    expect(log).toEqual([]);
    expect(bus.observerCount).toBe(0);
  });

  it('propaga el error de un observador (la auditoría no se pierde en silencio)', async () => {
    const bus = new DomainEventBus();
    bus.subscribe({
      name: 'Roto',
      supports: () => true,
      handle: () => Promise.reject(new Error('D1 caído')),
    });
    await expect(bus.publish(makeEvent('USER_CREATED'))).rejects.toThrow('D1 caído');
  });
});

describe('AuditoriaObserver', () => {
  it('persiste eventos auditables saneando valorAnterior/valorNuevo y omite los no auditables', async () => {
    const repo = new InMemoryAuditRepository();
    const bus = new DomainEventBus();
    bus.subscribe(new AuditoriaObserver(repo, () => 'audit-1'));

    await bus.publish(
      makeEvent('USER_UPDATED', {
        before: { nombre: 'Ana', passwordHash: 'pbkdf2…' },
        after: { nombre: 'Ana B.', token: 'secreto', nested: { token_hash: 'x', ok: true } },
        motivo: 'Corrección de nombre',
      }),
    );
    await bus.publish(makeEvent('FACTURA_EMITIDA'));

    expect(repo.records).toHaveLength(1);
    expect(repo.records[0]).toEqual({
      id: 'audit-1',
      fechaHora: '2026-12-10T10:00:00.000Z',
      actorUsuarioId: 'u-1',
      actorEmail: 'admin@turbineh.com',
      actorRol: 'ADMINISTRADOR',
      accion: 'USER_UPDATED',
      entidadAfectada: 'Usuario',
      entidadId: 'u-2',
      valorAnterior: '{"nombre":"Ana"}',
      valorNuevo: '{"nombre":"Ana B.","nested":{"ok":true}}',
      motivo: 'Corrección de nombre',
      requestId: 'req-1',
      ipOrigen: '203.0.113.5',
    });
  });
});

describe('AuthorizationServiceProxy (Proxy)', () => {
  const ctx: RequestContext = { requestId: 'req-42', ipOrigen: '198.51.100.1', userAgent: 'vitest' };
  const actorOf = (rol: RolNombre): AuthenticatedActor => ({ id: `id-${rol}`, email: `${rol.toLowerCase()}@turbineh.com`, nombre: rol, rol });
  const sampleUser: UserPublic = {
    id: 'target',
    nombre: 'Objetivo',
    email: 'objetivo@turbineh.com',
    rol: 'LECTOR',
    estadoCuenta: 'ACTIVA',
    fechaBaja: null,
    version: 1,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  };

  function setup(targetRol: RolNombre = 'LECTOR') {
    const real = {
      listUsers: vi.fn<IUserManagementService['listUsers']>(async () => ({
        items: [sampleUser],
        pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
      })),
      getUser: vi.fn<IUserManagementService['getUser']>(async () => sampleUser),
      createUser: vi.fn<IUserManagementService['createUser']>(async () => sampleUser),
      updateUser: vi.fn<IUserManagementService['updateUser']>(async () => sampleUser),
      deactivateUser: vi.fn<IUserManagementService['deactivateUser']>(async () => sampleUser),
      reactivateUser: vi.fn<IUserManagementService['reactivateUser']>(async () => sampleUser),
    } satisfies IUserManagementService;
    const audit = {
      listAudit: vi.fn<IAuditQueryService['listAudit']>(async () => ({
        items: [],
        pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
      })),
    } satisfies IAuditQueryService;
    const published: DomainEvent[] = [];
    const bus = new DomainEventBus();
    bus.subscribe({ name: 'Captura', supports: () => true, handle: async (e) => void published.push(e) });
    const proxy = new AuthorizationServiceProxy({
      users: real,
      audit,
      accessControl: new AccessControlService(),
      eventBus: bus,
      targetRoles: { findRolById: async () => targetRol },
      clock: () => new Date('2026-12-10T12:00:00.000Z'),
    });
    return { real, audit, published, proxy };
  }

  it('delega al servicio real cuando AccessControlService autoriza (sin publicar denegaciones)', async () => {
    const { real, audit, published, proxy } = setup();
    const query = { page: 1, pageSize: 20 };
    await expect(proxy.listUsers(actorOf('ADMINISTRADOR'), query, ctx)).resolves.toMatchObject({ items: [sampleUser] });
    await proxy.listAudit(actorOf('ADMINISTRADOR'), query, ctx);
    expect(real.listUsers).toHaveBeenCalledTimes(1);
    expect(real.listUsers).toHaveBeenCalledWith(actorOf('ADMINISTRADOR'), query);
    expect(audit.listAudit).toHaveBeenCalledTimes(1);
    expect(published).toEqual([]);
  });

  it('cuando deniega NO invoca el servicio real, publica AUTHZ_DENIED y lanza ForbiddenError', async () => {
    const { real, audit, published, proxy } = setup();
    const lector = actorOf('LECTOR');
    await expect(proxy.listUsers(lector, { page: 1, pageSize: 20 }, ctx)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(proxy.listAudit(lector, { page: 1, pageSize: 20 }, ctx)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      proxy.createUser(lector, { nombre: 'X Y', email: 'x@turbineh.com', rol: 'LECTOR', password: 'Abcdefghi1' }, ctx),
    ).rejects.toBeInstanceOf(ForbiddenError);

    expect(real.listUsers).not.toHaveBeenCalled();
    expect(real.createUser).not.toHaveBeenCalled();
    expect(audit.listAudit).not.toHaveBeenCalled();
    expect(published.map((e) => e.type)).toEqual(['AUTHZ_DENIED', 'AUTHZ_DENIED', 'AUTHZ_DENIED']);
    expect(published[0]).toMatchObject({
      actor: { usuarioId: 'id-LECTOR', rol: 'LECTOR' },
      entity: { tipo: 'Usuario', id: null },
      after: { permisoRequerido: 'users.read', operacion: 'users.list' },
      context: { requestId: 'req-42', ipOrigen: '198.51.100.1' },
    });
    expect(published[1]).toMatchObject({ entity: { tipo: 'RegistroAuditoria' }, after: { permisoRequerido: 'audit.read' } });
  });

  it('anti-escalada: un ADMINISTRADOR no puede crear un SUPERADMINISTRADOR', async () => {
    const { real, published, proxy } = setup();
    await expect(
      proxy.createUser(
        actorOf('ADMINISTRADOR'),
        { nombre: 'Nuevo Super', email: 'ns@turbineh.com', rol: 'SUPERADMINISTRADOR', password: 'Abcdefghi1' },
        ctx,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(real.createUser).not.toHaveBeenCalled();
    expect(published[0]?.after).toMatchObject({ permisoRequerido: 'users.manage_superadmin' });
  });

  it.each([
    ['editar', (p: AuthorizationServiceProxy, a: AuthenticatedActor) => p.updateUser(a, 'target', { nombre: 'Otro Nombre', version: 1 }, ctx)],
    ['desactivar', (p: AuthorizationServiceProxy, a: AuthenticatedActor) => p.deactivateUser(a, 'target', { motivo: 'Baja voluntaria', version: 1 }, ctx)],
    ['reactivar', (p: AuthorizationServiceProxy, a: AuthenticatedActor) => p.reactivateUser(a, 'target', { motivo: 'Reincorporación', version: 1 }, ctx)],
  ])('anti-escalada: un ADMINISTRADOR no puede %s a un SUPERADMINISTRADOR', async (_label, op) => {
    const { real, published, proxy } = setup('SUPERADMINISTRADOR');
    await expect(op(proxy, actorOf('ADMINISTRADOR'))).rejects.toBeInstanceOf(ForbiddenError);
    expect(real.updateUser).not.toHaveBeenCalled();
    expect(real.deactivateUser).not.toHaveBeenCalled();
    expect(real.reactivateUser).not.toHaveBeenCalled();
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({ type: 'AUTHZ_DENIED', entity: { id: 'target' } });
  });

  it('anti-escalada: un ADMINISTRADOR no puede promover a SUPERADMINISTRADOR; un SUPERADMINISTRADOR sí', async () => {
    const { real, proxy } = setup('LECTOR');
    await expect(
      proxy.updateUser(actorOf('ADMINISTRADOR'), 'target', { rol: 'SUPERADMINISTRADOR', version: 1 }, ctx),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(real.updateUser).not.toHaveBeenCalled();
    await proxy.updateUser(actorOf('SUPERADMINISTRADOR'), 'target', { rol: 'SUPERADMINISTRADOR', version: 1 }, ctx);
    expect(real.updateUser).toHaveBeenCalledTimes(1);
  });
});
