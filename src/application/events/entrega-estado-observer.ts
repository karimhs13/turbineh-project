import { mapDeliveryStateToChannelOutcome } from '../../domain/automation/delivery-status';
import { Factura, type ResultadoEntregaCanal } from '../../domain/billing/factura';
import type { EstadoFactura } from '../../domain/billing/factura-state';
import { AUDIT_ACTIONS } from '../../domain/security/audit-actions';
import type { IDeliveryRepository, IInvoiceDeliveryStatusStore } from '../communications/ports';
import type { DomainEvent, IDomainEventObserver } from './domain-event';

const SUPPORTED_EVENTS: ReadonlySet<string> = new Set<string>([
  AUDIT_ACTIONS.DELIVERY_SUCCEEDED,
  AUDIT_ACTIONS.DELIVERY_DEFERRED,
  AUDIT_ACTIONS.DELIVERY_FAILED,
  AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED,
  AUDIT_ACTIONS.DELIVERY_RETRY_SUCCEEDED,
]);

function extractDeliveryPayload(after: unknown): {
  facturaId: string | null;
  esPrueba: boolean;
  destinatario: string | null;
  detalle: string | null;
} {
  if (after === null || typeof after !== 'object') {
    return { facturaId: null, esPrueba: false, destinatario: null, detalle: null };
  }
  const obj = after as Record<string, unknown>;
  return {
    facturaId: typeof obj['facturaId'] === 'string' ? obj['facturaId'] : null,
    esPrueba: obj['esPrueba'] === true,
    destinatario: typeof obj['destinatario'] === 'string' ? obj['destinatario'] : null,
    detalle: typeof obj['detalle'] === 'string' ? obj['detalle'] : null,
  };
}

/**
 * Patrón **Observer** (`EntregaEstadoObserver`) suscrito a `DomainEventBus` (FR-50, FR-59, RB-20, Q-10).
 *
 * Al recibir eventos de entrega no de prueba asociados a una factura:
 * 1. Carga los `registros_envio` de tipo `FACTURA_EMITIDA` + canal `EMAIL` (`es_prueba = 0`).
 * 2. Recalcula `facturas.estado_entrega` instanciando `Factura` y ejecutando `factura.recalcularEstadoEntrega()`.
 * 3. Ante `DELIVERY_EMAIL_BOUNCED`, activa automáticamente la pausa de recordatorios (`motivo_pausa = 'REBOTE_EMAIL'`)
 *    en `facturas_control_comunicacion` si no estaba ya pausada (`RB-20`).
 */
export class EntregaEstadoObserver implements IDomainEventObserver {
  readonly name = 'EntregaEstadoObserver';

  constructor(
    private readonly deliveries: IDeliveryRepository,
    private readonly invoices: IInvoiceDeliveryStatusStore,
  ) {}

  supports(eventType: string): boolean {
    return SUPPORTED_EVENTS.has(eventType);
  }

  async handle(event: DomainEvent): Promise<void> {
    const payload = extractDeliveryPayload(event.after);
    if (payload.esPrueba || payload.facturaId === null) {
      return;
    }

    const invoiceFacts = await this.invoices.findInvoiceStatusFacts(payload.facturaId);
    if (invoiceFacts === null) {
      return;
    }

    const emailDeliveries = await this.deliveries.findEmailInvoiceDeliveriesForStatus(payload.facturaId);
    const resultados: ResultadoEntregaCanal[] = emailDeliveries.map((d) =>
      mapDeliveryStateToChannelOutcome(d.estado),
    );

    const factura = new Factura({
      id: invoiceFacts.id,
      estado: invoiceFacts.estado as EstadoFactura,
      estadoEntrega: invoiceFacts.estadoEntrega,
      numeroFactura: invoiceFacts.numeroFactura,
      requiereAprobacion: false,
      fechaEmision: invoiceFacts.fechaEmision,
      fechaVencimiento: invoiceFacts.fechaVencimiento,
      importeTotalCents: invoiceFacts.importeTotalCents,
      saldoPendienteCents: invoiceFacts.saldoPendienteCents,
      motivoEstado: null,
      aprobacionSolicitadaPorUsuarioId: null,
    });

    const nuevoEstadoEntrega = factura.recalcularEstadoEntrega(resultados);
    if (nuevoEstadoEntrega !== invoiceFacts.estadoEntrega) {
      await this.invoices.updateDeliveryStatus(payload.facturaId, nuevoEstadoEntrega, event.occurredAt);
    }

    if (event.type === AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED) {
      const detail = payload.destinatario
        ? `Pausa automática por rebote permanente de correo hacia ${payload.destinatario} (RB-20).`
        : 'Pausa automática por rebote permanente de correo electrónico (RB-20).';
      await this.deliveries.pauseRemindersOnBounceIfNotPaused(payload.facturaId, detail, event.occurredAt);
    }
  }
}
