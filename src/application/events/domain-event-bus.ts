import type { DomainEvent, IDomainEventBus, IDomainEventObserver } from './domain-event';

/**
 * Patrón **Observer** — sujeto concreto.
 *
 * - Los observadores se notifican **secuencialmente y en orden de suscripción** (determinista).
 * - Solo se notifica a los observadores cuyo `supports(event.type)` es `true`.
 * - Un fallo de un observador se propaga al emisor: la auditoría es obligatoria (RB-27/NFR-05),
 *   por lo que una operación cuyo rastro no puede persistirse no debe darse por completada en silencio.
 */
export class DomainEventBus implements IDomainEventBus {
  private readonly observers: IDomainEventObserver[] = [];

  subscribe(observer: IDomainEventObserver): () => void {
    if (this.observers.includes(observer)) {
      throw new Error(`El observador «${observer.name}» ya está suscrito al bus de eventos.`);
    }
    this.observers.push(observer);
    return () => {
      const index = this.observers.indexOf(observer);
      if (index >= 0) this.observers.splice(index, 1);
    };
  }

  async publish(event: DomainEvent): Promise<void> {
    for (const observer of [...this.observers]) {
      if (observer.supports(event.type)) {
        await observer.handle(event);
      }
    }
  }

  get observerCount(): number {
    return this.observers.length;
  }
}
