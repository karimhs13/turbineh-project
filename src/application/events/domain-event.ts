/**
 * Contratos del patrón Observer (DomainEventBus). Los emisores (servicios de aplicación, proxies)
 * publican hechos de dominio sin conocer a quién le interesan (auditoría hoy; notificaciones internas
 * y estado de entrega en slices posteriores).
 */

/** Quién originó el evento. En intentos de login con correo inexistente solo se conoce el email. */
export interface EventActor {
  usuarioId: string | null;
  email: string | null;
  rol: string | null;
}

/** Correlación técnica con la petición HTTP que provocó el evento. */
export interface EventContext {
  requestId: string | null;
  ipOrigen: string | null;
}

export interface DomainEvent<TType extends string = string> {
  readonly type: TType;
  /** ISO-8601 UTC. */
  readonly occurredAt: string;
  readonly actor: EventActor | null;
  readonly entity: { readonly tipo: string; readonly id: string | null };
  readonly before?: unknown;
  readonly after?: unknown;
  readonly motivo?: string | null;
  readonly context: EventContext;
}

export interface IDomainEventObserver {
  readonly name: string;
  supports(eventType: string): boolean;
  handle(event: DomainEvent): Promise<void>;
}

export interface IDomainEventBus {
  subscribe(observer: IDomainEventObserver): () => void;
  publish(event: DomainEvent): Promise<void>;
}
