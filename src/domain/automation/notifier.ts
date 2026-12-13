import type { BusinessDate } from '../../shared/datetime';
import type {
  CanalEnvio,
  ResultadoIntento,
  TipoIntento,
} from '../../shared/communications';
import type { BusinessDayCheckResult } from './calendario-laboral';

/**
 * Contratos base del motor de comunicaciones (Patrones Adapter, Factory Method y Decorator).
 */

export interface NotificationAttachmentRef {
  readonly documentId: string;
  readonly filename: string;
}

export interface NotificationRequest {
  /** ID del `RegistroEnvio` al que pertenecen los intentos. */
  readonly deliveryRecordId: string;
  readonly canal: CanalEnvio;
  /** Dirección de destino efectiva usada en este intento (email o teléfono E.164). */
  readonly recipientAddress: string;
  readonly recipientName: string;
  readonly subject: string | null;
  readonly body: string;
  /** Fecha contable solicitada para el envío (`YYYY-MM-DD`). */
  readonly scheduledDate: BusinessDate;
  /** Código ISO-2 de país para consultar el calendario laboral (por defecto `'ES'`). */
  readonly countryCode: string;
  /** Si es `true`, aplaza automáticamente al primer día hábil posterior (RB-03). */
  readonly respectBusinessDays: boolean;
  /** Tipo de intento inicial (`ENVIO_INICIAL`, `REINTENTO`, `CONTINGENCIA_WHATSAPP`, `PRUEBA`). */
  readonly initialAttemptType: TipoIntento;
  /** Número de intento base dentro de `intentos_envio` (1 en envío nuevo; `previos + 1` en reintentos). */
  readonly startingAttemptNumber?: number;
  /** Número de intento dentro del ciclo actual de reintentos (1, 2, 3...) — usado por el simulador determinista. */
  readonly cycleAttempt?: number;
  /** Confirmación de consentimiento WhatsApp registrada para este contacto y cliente (RB-09). */
  readonly whatsappConsentConfirmed?: boolean;
  /** Referencia al PDF legal privado en R2 (nunca URL pública, Invariante #6). */
  readonly attachmentRef?: NotificationAttachmentRef | null;
  /** Usuario que ejecuta o dispara el intento (null en ejecuciones del sistema). */
  readonly executedByUserId: string | null;
}

/** Respuesta normalizada de un canal de notificación (Adapter → dominio). */
export interface ChannelDeliveryOutcome {
  readonly outcome: ResultadoIntento;
  readonly retryable: boolean;
  readonly errorCode: string | null;
  readonly detail: string;
  readonly externalRef: string | null;
}

export type NotificationFinalStatus = 'ENTREGADO' | 'ENVIADO' | 'FALLIDO' | 'APLAZADO';

/** Resultado agregado de una ejecución de `INotifier.send()`. */
export interface NotificationResult {
  readonly status: NotificationFinalStatus;
  readonly outcome: ResultadoIntento;
  readonly retryable: boolean;
  readonly attempts: number;
  readonly detail: string;
  readonly errorCode: string | null;
  readonly externalRef: string | null;
  readonly deferredFromDate: BusinessDate | null;
  readonly deferredToDate: BusinessDate | null;
}

/** Contrato **Adapter**: todo proveedor/simulador externo se adapta a esta interfaz unificada. */
export interface INotificationChannel {
  readonly canal: CanalEnvio;
  send(request: NotificationRequest, cycleAttempt: number): Promise<ChannelDeliveryOutcome>;
}

/** Contrato **Component** para Factory Method y cadena de **Decorator**. */
export interface INotifier {
  send(request: NotificationRequest): Promise<NotificationResult>;
}

/** Puerto de consulta de calendario laboral para `BusinessDayDeferredNotifierDecorator`. */
export interface ICalendarLookup {
  checkBusinessDay(date: BusinessDate, countryCode: string): Promise<BusinessDayCheckResult>;
}

export interface AttemptLogEntry {
  readonly registroEnvioId: string;
  readonly numeroIntento: number;
  readonly fechaIntento: string;
  readonly tipoIntento: TipoIntento;
  readonly canal: CanalEnvio;
  readonly destinoUsado: string;
  readonly resultado: ResultadoIntento;
  readonly codigoError: string | null;
  readonly detalleResultado: string;
  readonly referenciaExterna: string | null;
  readonly ejecutadoPorUsuarioId: string | null;
}

/** Puerto de registro inmutable de intentos para `AttemptLoggingNotifierDecorator` y aplazamientos. */
export interface IAttemptLogger {
  logAttempt(entry: AttemptLogEntry): Promise<void>;
}

export interface NotifierPipelineDeps {
  readonly calendarLookup: ICalendarLookup;
  readonly attemptLogger: IAttemptLogger;
  readonly maxAttempts?: number;
  readonly nowIso?: () => string;
}

/** Convierte un `ResultadoIntento` del canal al estado normalizado de `NotificationResult`. */
export function outcomeToStatus(outcome: ResultadoIntento): NotificationFinalStatus {
  switch (outcome) {
    case 'ENTREGADO':
      return 'ENTREGADO';
    case 'ENVIADO':
      return 'ENVIADO';
    case 'APLAZADO':
      return 'APLAZADO';
    case 'REBOTADO_PERMANENTE':
    case 'FALLO_TRANSITORIO':
    case 'ERROR_CONECTOR':
    case 'OMITIDO_SIN_CONSENTIMIENTO':
    case 'OMITIDO_TELEFONO_INVALIDO':
      return 'FALLIDO';
  }
}

/** Notificador concreto base que envuelve un `INotificationChannel`. */
export class ChannelNotifier implements INotifier {
  constructor(private readonly channel: INotificationChannel) {}

  async send(request: NotificationRequest): Promise<NotificationResult> {
    const cycleAttempt = request.cycleAttempt ?? 1;
    const outcome = await this.channel.send(request, cycleAttempt);
    return {
      status: outcomeToStatus(outcome.outcome),
      outcome: outcome.outcome,
      retryable: outcome.retryable,
      attempts: 1,
      detail: outcome.detail,
      errorCode: outcome.errorCode,
      externalRef: outcome.externalRef,
      deferredFromDate: null,
      deferredToDate: null,
    };
  }
}
