import { AUDIT_ACTIONS } from '../../domain/security/audit-actions';
import { toBusinessDate, type UtcIsoString } from '../../shared/datetime';
import type { DomainEvent, IDomainEventObserver } from './domain-event';
import type { IAutomaticIncidentStore } from '../payments/ports';

const SUPPORTED_EVENTS: ReadonlySet<string> = new Set<string>([
  AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED,
  AUDIT_ACTIONS.BATCH_ITEM_FAILED,
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function asString(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Patrón **Observer** (`IncidenciaAutomaticaObserver`) suscrito a `DomainEventBus` (`FR-83`, `RB-11`, `RB-20`).
 *
 * Reacciona automáticamente sin acoplar los módulos emisores:
 * - `DELIVERY_EMAIL_BOUNCED` (no de prueba) → crea una `IncidenciaFacturacion` con `origen = 'REBOTE_EMAIL'`,
 *   `prioridad = 'ALTA'`, `recordatorios_pausados = 1` y clave única `'REBOTE_EMAIL:' + facturaId`.
 * - `BATCH_ITEM_FAILED` → crea una `IncidenciaFacturacion` con `origen = 'BATCH_ERROR'`,
 *   `prioridad = 'ALTA'`, `recordatorios_pausados = 0` y clave única `'BATCH_ERROR:' + claveElemento`.
 *
 * Captura cualquier conflicto de unicidad en `clave_origen_unica` para mantener idempotencia absoluta
 * y nunca interrumpir el flujo emisor.
 */
export class IncidenciaAutomaticaObserver implements IDomainEventObserver {
  readonly name = 'IncidenciaAutomaticaObserver';

  constructor(
    private readonly store: IAutomaticIncidentStore,
    private readonly idGenerator: () => string = () => crypto.randomUUID(),
  ) {}

  supports(eventType: string): boolean {
    return SUPPORTED_EVENTS.has(eventType);
  }

  async handle(event: DomainEvent): Promise<void> {
    const after = asRecord(event.after);
    if (after === null) return;

    const fechaApertura = toBusinessDate(event.occurredAt as UtcIsoString);

    if (event.type === AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED) {
      if (after['esPrueba'] === true) return;
      const facturaId = asString(after, 'facturaId');
      if (facturaId === null) return;
      const clienteId = asString(after, 'clienteId') ?? (await this.store.findInvoiceClientId(facturaId));
      if (clienteId === null) return;

      const destinatario = asString(after, 'destinatario') ?? 'correo de facturación';
      const detalle = asString(after, 'detalle') ?? 'Rebote permanente de correo electrónico detectado.';

      await this.store.createAutomaticIncidentIfNotExists({
        id: this.idGenerator(),
        clienteId,
        facturaId,
        discrepanciaCobroId: null,
        origen: 'REBOTE_EMAIL',
        claveOrigenUnica: `REBOTE_EMAIL:${facturaId}`,
        titulo: `Rebote permanente de correo (${destinatario})`,
        descripcion: `El envío de correo electrónico hacia ${destinatario} ha rebotado de forma permanente. ${detalle}`,
        motivo: 'Rebote permanente de correo electrónico (RB-20); recordatorios pausados automáticamente.',
        fechaApertura,
        fechaRevision: null,
        prioridad: 'ALTA',
        estado: 'ABIERTA',
        recordatoriosPausados: true,
        resolucion: null,
        fechaResolucion: null,
        creadoPorUsuarioId: event.actor?.usuarioId ?? null,
        asignadoAUsuarioId: null,
        resueltoPorUsuarioId: null,
        version: 1,
        createdAt: event.occurredAt,
        updatedAt: event.occurredAt,
      });
      return;
    }

    if (event.type === AUDIT_ACTIONS.BATCH_ITEM_FAILED) {
      const clienteId = asString(after, 'clienteId');
      if (clienteId === null) return;

      const claveElemento = asString(after, 'claveElemento') ?? event.entity.id ?? this.idGenerator();
      const facturaId = asString(after, 'facturaId');
      const tipoProceso = asString(after, 'tipoProceso') ?? 'BATCH';
      const detalle = asString(after, 'detalle') ?? event.motivo ?? 'Error aislado durante la ejecución batch.';

      await this.store.createAutomaticIncidentIfNotExists({
        id: this.idGenerator(),
        clienteId,
        facturaId,
        discrepanciaCobroId: null,
        origen: 'BATCH_ERROR',
        claveOrigenUnica: `BATCH_ERROR:${claveElemento}`,
        titulo: `Error en proceso automático ${tipoProceso}`,
        descripcion: `El elemento ${claveElemento} del proceso batch ${tipoProceso} falló y fue aislado sin detener el lote: ${detalle}`,
        motivo: `Fallo aislado en tarea automática ${tipoProceso} (RB-11).`,
        fechaApertura,
        fechaRevision: null,
        prioridad: 'ALTA',
        estado: 'ABIERTA',
        recordatoriosPausados: false,
        resolucion: null,
        fechaResolucion: null,
        creadoPorUsuarioId: event.actor?.usuarioId ?? null,
        asignadoAUsuarioId: null,
        resueltoPorUsuarioId: null,
        version: 1,
        createdAt: event.occurredAt,
        updatedAt: event.occurredAt,
      });
    }
  }
}
