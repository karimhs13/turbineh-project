import { E164_PHONE_REGEX } from '../../domain/automation/delivery-status';
import type {
  ChannelDeliveryOutcome,
  INotificationChannel,
  NotificationRequest,
} from '../../domain/automation/notifier';

/**
 * Patrón **Adapter** (`SimulatedWhatsAppAdapter`) implementando `INotificationChannel` (FR-32, FR-59, RB-09, NFR-27).
 * Traduce reglas deterministas de simulación de WhatsApp sin conexión a APIs externas.
 *
 * **Invariante crítica:** un envío WhatsApp devuelve `ENVIADO` (nunca `ENTREGADO` de factura)
 * y jamás acredita la entrega legal del PDF (`Q-10`).
 */
export class SimulatedWhatsAppAdapter implements INotificationChannel {
  readonly canal = 'WHATSAPP' as const;

  constructor(private readonly idGenerator: () => string = () => crypto.randomUUID()) {}

  async send(request: NotificationRequest, _cycleAttempt: number): Promise<ChannelDeliveryOutcome> {
    if (request.whatsappConsentConfirmed !== true) {
      return {
        outcome: 'OMITIDO_SIN_CONSENTIMIENTO',
        retryable: false,
        errorCode: 'WA_NO_CONSENT',
        detail: 'Aviso WhatsApp omitido: falta consentimiento explícito registrado para este contacto y cliente (RB-09).',
        externalRef: null,
      };
    }

    const phone = request.recipientAddress.trim();
    if (!E164_PHONE_REGEX.test(phone)) {
      return {
        outcome: 'OMITIDO_TELEFONO_INVALIDO',
        retryable: false,
        errorCode: 'WA_INVALID_PHONE',
        detail: 'Aviso WhatsApp omitido: el teléfono no cumple formato internacional E.164 válido (FR-32).',
        externalRef: null,
      };
    }

    if (phone.endsWith('9999') || phone === '+34000000000') {
      return {
        outcome: 'ERROR_CONECTOR',
        retryable: false,
        errorCode: 'WA_SIM_UNDELIVERABLE',
        detail: 'Fallo simulado de entrega en canal WhatsApp.',
        externalRef: null,
      };
    }

    return {
      outcome: 'ENVIADO',
      retryable: false,
      errorCode: null,
      detail: 'Aviso complementario enviado por WhatsApp (simulado). No acredita entrega del PDF.',
      externalRef: `sim-wa-${this.idGenerator()}`,
    };
  }
}
