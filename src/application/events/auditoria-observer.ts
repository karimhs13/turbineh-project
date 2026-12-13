import { AUDITABLE_ACTIONS, sanitizeAuditPayload } from '../../domain/security/audit-actions';
import type { IAuditRepository } from '../security/ports';
import type { DomainEvent, IDomainEventObserver } from './domain-event';

function serialize(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return JSON.stringify(sanitizeAuditPayload(value));
}

/**
 * Patrón **Observer** — observador concreto que persiste cada evento auditable del Módulo 1
 * en `registros_auditoria` (append-only), saneando antes `valorAnterior`/`valorNuevo`.
 */
export class AuditoriaObserver implements IDomainEventObserver {
  readonly name = 'AuditoriaObserver';

  constructor(
    private readonly auditRepository: IAuditRepository,
    private readonly idGenerator: () => string = () => crypto.randomUUID(),
  ) {}

  supports(eventType: string): boolean {
    return AUDITABLE_ACTIONS.has(eventType);
  }

  async handle(event: DomainEvent): Promise<void> {
    await this.auditRepository.append({
      id: this.idGenerator(),
      fechaHora: event.occurredAt,
      actorUsuarioId: event.actor?.usuarioId ?? null,
      actorEmail: event.actor?.email ?? null,
      actorRol: event.actor?.rol ?? null,
      accion: event.type,
      entidadAfectada: event.entity.tipo,
      entidadId: event.entity.id,
      valorAnterior: serialize(event.before),
      valorNuevo: serialize(event.after),
      motivo: event.motivo ?? null,
      requestId: event.context.requestId,
      ipOrigen: event.context.ipOrigen,
    });
  }
}
