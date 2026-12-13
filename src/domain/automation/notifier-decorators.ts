import { nowUtcIso } from '../../shared/datetime';
import type { TipoIntento } from '../../shared/communications';
import type {
  IAttemptLogger,
  ICalendarLookup,
  INotifier,
  NotificationRequest,
  NotificationResult,
  NotifierPipelineDeps,
} from './notifier';

/**
 * Patrón **Decorator** sobre `INotifier` (FR-59, RB-03, NFR-38):
 * Añade dinámicamente aplazamiento en días no laborables, política de reintentos
 * y registro inmutable en `intentos_envio` sin proliferación de subclases.
 */

/**
 * Decorador interior: persiste cada intento individual en `intentos_envio` (éxito o fallo).
 */
export class AttemptLoggingNotifierDecorator implements INotifier {
  constructor(
    private readonly inner: INotifier,
    private readonly attemptLogger: IAttemptLogger,
    private readonly nowIso: () => string = () => nowUtcIso(),
  ) {}

  async send(request: NotificationRequest): Promise<NotificationResult> {
    const result = await this.inner.send(request);
    const numeroIntento = request.startingAttemptNumber ?? 1;
    const timestamp = this.nowIso();

    await this.attemptLogger.logAttempt({
      registroEnvioId: request.deliveryRecordId,
      numeroIntento,
      fechaIntento: timestamp,
      tipoIntento: request.initialAttemptType,
      canal: request.canal,
      destinoUsado: request.recipientAddress,
      resultado: result.outcome,
      codigoError: result.errorCode,
      detalleResultado: result.detail,
      referenciaExterna: result.externalRef,
      ejecutadoPorUsuarioId: request.executedByUserId,
    });

    return result;
  }
}

/**
 * Decorador intermedio: reintenta automáticamente hasta `maxAttempts` únicamente cuando `result.retryable === true`
 * (`FALLO_TRANSITORIO`, `ERROR_CONECTOR`). Nunca reintenta ante `REBOTADO_PERMANENTE`, `ENTREGADO`, `ENVIADO` u `OMITIDO_*`.
 */
export class RetryNotifierDecorator implements INotifier {
  private readonly maxAttempts: number;

  constructor(
    private readonly inner: INotifier,
    maxAttempts = 3,
  ) {
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
      throw new RangeError('maxAttempts debe ser un entero mayor o igual que 1.');
    }
    this.maxAttempts = maxAttempts;
  }

  async send(request: NotificationRequest): Promise<NotificationResult> {
    const baseAttemptNumber = request.startingAttemptNumber ?? 1;
    let lastResult: NotificationResult | null = null;
    let attemptsExecuted = 0;

    for (let cycleAttempt = 1; cycleAttempt <= this.maxAttempts; cycleAttempt += 1) {
      attemptsExecuted = cycleAttempt;
      const attemptType: TipoIntento =
        cycleAttempt === 1 ? request.initialAttemptType : 'REINTENTO';

      const attemptRequest: NotificationRequest = {
        ...request,
        initialAttemptType: attemptType,
        startingAttemptNumber: baseAttemptNumber + (cycleAttempt - 1),
        cycleAttempt,
      };

      const result = await this.inner.send(attemptRequest);
      lastResult = result;

      if (!result.retryable) {
        return { ...result, attempts: attemptsExecuted };
      }
    }

    // Se agotaron los reintentos con resultado reintentable.
    return {
      ...(lastResult as NotificationResult),
      attempts: attemptsExecuted,
    };
  }
}

/**
 * Decorador exterior: si `request.respectBusinessDays === true`, verifica el `CalendarioLaboral`.
 * Si la fecha cae en fin de semana o festivo, no invoca el canal interno, registra el intento
 * `APLAZADO_FESTIVO` (`resultado = 'APLAZADO'`) y devuelve `status = 'APLAZADO'` con `deferredToDate`.
 */
export class BusinessDayDeferredNotifierDecorator implements INotifier {
  constructor(
    private readonly inner: INotifier,
    private readonly calendarLookup: ICalendarLookup,
    private readonly attemptLogger: IAttemptLogger,
    private readonly nowIso: () => string = () => nowUtcIso(),
  ) {}

  async send(request: NotificationRequest): Promise<NotificationResult> {
    if (request.respectBusinessDays) {
      const check = await this.calendarLookup.checkBusinessDay(request.scheduledDate, request.countryCode);
      if (!check.esDiaHabil) {
        const motivo = check.motivoNoHabil ?? 'Día no laborable';
        const detail = `Envío aplazado al primer día laborable (${check.siguienteDiaHabil}) por ${motivo} (RB-03).`;
        const numeroIntento = request.startingAttemptNumber ?? 1;

        await this.attemptLogger.logAttempt({
          registroEnvioId: request.deliveryRecordId,
          numeroIntento,
          fechaIntento: this.nowIso(),
          tipoIntento: 'APLAZADO_FESTIVO',
          canal: request.canal,
          destinoUsado: request.recipientAddress,
          resultado: 'APLAZADO',
          codigoError: null,
          detalleResultado: detail,
          referenciaExterna: null,
          ejecutadoPorUsuarioId: request.executedByUserId,
        });

        return {
          status: 'APLAZADO',
          outcome: 'APLAZADO',
          retryable: false,
          attempts: 1,
          detail,
          errorCode: null,
          externalRef: null,
          deferredFromDate: request.scheduledDate,
          deferredToDate: check.siguienteDiaHabil,
        };
      }
    }

    return this.inner.send(request);
  }
}

/**
 * Compone la cadena oficial de decoradores de interior a exterior:
 * `BusinessDayDeferredNotifierDecorator` → `RetryNotifierDecorator` → `AttemptLoggingNotifierDecorator` → `base`.
 */
export function composeNotifierPipeline(base: INotifier, deps: NotifierPipelineDeps): INotifier {
  const nowIso = deps.nowIso ?? (() => nowUtcIso());
  const withLogging = new AttemptLoggingNotifierDecorator(base, deps.attemptLogger, nowIso);
  const withRetries = new RetryNotifierDecorator(withLogging, deps.maxAttempts ?? 3);
  return new BusinessDayDeferredNotifierDecorator(withRetries, deps.calendarLookup, deps.attemptLogger, nowIso);
}
