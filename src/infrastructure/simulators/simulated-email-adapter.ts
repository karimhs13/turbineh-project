import type {
  ChannelDeliveryOutcome,
  INotificationChannel,
  NotificationRequest,
} from '../../domain/automation/notifier';

/**
 * Patrón **Adapter** (`SimulatedEmailAdapter`) implementando `INotificationChannel` (FR-09, FR-59, NFR-27).
 * Traduce reglas deterministas de simulación de correo electrónico sin conexión a SMTP ni proveedores externos.
 *
 * Reglas deterministas por patrón de correo (normalizado a minúsculas):
 * 1. `*@bounce.test` o `bounce+*@*` → `REBOTADO_PERMANENTE` (no reintentable, `SMTP_550_USER_UNKNOWN`).
 * 2. `*@softbounce.test` → `FALLO_TRANSITORIO` (reintentable, `SMTP_451_TEMP_FAIL`) en intento 1,
 *    y `ENTREGADO` a partir del intento >= 2 (demuestra `RetryNotifierDecorator`).
 * 3. `*@fail.test` → `ERROR_CONECTOR` (reintentable, `CONNECTOR_TIMEOUT`) en todos los intentos.
 * 4. Cualquier otro email válido → `ENTREGADO` con referencia `sim-email-<uuid>`.
 */
export class SimulatedEmailAdapter implements INotificationChannel {
  readonly canal = 'EMAIL' as const;

  constructor(private readonly idGenerator: () => string = () => crypto.randomUUID()) {}

  async send(request: NotificationRequest, cycleAttempt: number): Promise<ChannelDeliveryOutcome> {
    const normalized = request.recipientAddress.trim().toLowerCase();

    if (normalized.endsWith('@bounce.test') || normalized.startsWith('bounce+')) {
      return {
        outcome: 'REBOTADO_PERMANENTE',
        retryable: false,
        errorCode: 'SMTP_550_USER_UNKNOWN',
        detail: 'Rebote permanente simulado: buzón inexistente o rechazado.',
        externalRef: null,
      };
    }

    if (normalized.endsWith('@softbounce.test')) {
      if (cycleAttempt <= 1) {
        return {
          outcome: 'FALLO_TRANSITORIO',
          retryable: true,
          errorCode: 'SMTP_451_TEMP_FAIL',
          detail: 'Fallo transitorio simulado en servidor SMTP.',
          externalRef: null,
        };
      }
      return {
        outcome: 'ENTREGADO',
        retryable: false,
        errorCode: null,
        detail: `Entrega de correo confirmada tras reintento #${cycleAttempt} (simulador determinista).`,
        externalRef: `sim-email-${this.idGenerator()}`,
      };
    }

    if (normalized.endsWith('@fail.test')) {
      return {
        outcome: 'ERROR_CONECTOR',
        retryable: true,
        errorCode: 'CONNECTOR_TIMEOUT',
        detail: 'Error de conector simulado tras agotar reintentos.',
        externalRef: null,
      };
    }

    return {
      outcome: 'ENTREGADO',
      retryable: false,
      errorCode: null,
      detail: 'Entrega de correo confirmada (simulador determinista).',
      externalRef: `sim-email-${this.idGenerator()}`,
    };
  }
}
