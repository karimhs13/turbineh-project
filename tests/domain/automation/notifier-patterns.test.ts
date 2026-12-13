import { describe, expect, it, vi } from 'vitest';
import { CalendarioLaboral, checkBusinessDayWithCalendars } from '../../../src/domain/automation/calendario-laboral';
import type { AttemptLogEntry, IAttemptLogger, ICalendarLookup, NotificationRequest } from '../../../src/domain/automation/notifier';
import {
  EmailNotifierFactory,
  NotifierFactoryRegistry,
  WhatsAppNotifierFactory,
} from '../../../src/domain/automation/notifier-factory';
import { SimulatedEmailAdapter } from '../../../src/infrastructure/simulators/simulated-email-adapter';
import { SimulatedWhatsAppAdapter } from '../../../src/infrastructure/simulators/simulated-whatsapp-adapter';
import { parseBusinessDate, type BusinessDate } from '../../../src/shared/datetime';

function createMemoryCalendarLookup(): ICalendarLookup {
  const cal2026 = new CalendarioLaboral({
    anio: 2026,
    pais: 'ES',
    nombre: 'España 2026',
    diasNoLaborables: [0, 6],
    festivos: [{ fecha: parseBusinessDate('2026-12-25'), nombre: 'Navidad' }],
  });
  const map = new Map<number, CalendarioLaboral>([[2026, cal2026]]);
  return {
    async checkBusinessDay(date: BusinessDate, countryCode: string) {
      return checkBusinessDayWithCalendars(date, countryCode, map);
    },
  };
}

function createMemoryLogger(): { logger: IAttemptLogger; entries: AttemptLogEntry[] } {
  const entries: AttemptLogEntry[] = [];
  return {
    entries,
    logger: {
      async logAttempt(entry) {
        entries.push(entry);
      },
    },
  };
}

function baseRequest(overrides: Partial<NotificationRequest> = {}): NotificationRequest {
  return {
    deliveryRecordId: 'del-1',
    canal: 'EMAIL',
    recipientAddress: 'cliente@empresa.example',
    recipientName: 'Marta Roldán',
    subject: 'Factura FAC-2026-000001',
    body: 'Adjuntamos factura.',
    scheduledDate: parseBusinessDate('2026-12-22'), // Martes hábil
    countryCode: 'ES',
    respectBusinessDays: true,
    initialAttemptType: 'ENVIO_INICIAL',
    startingAttemptNumber: 1,
    executedByUserId: 'user-1',
    ...overrides,
  };
}

describe('Patrones GoF del motor de notificaciones (Factory Method + Adapter + Decorator)', () => {
  const emailAdapter = new SimulatedEmailAdapter(() => 'uuid-email');
  const whatsappAdapter = new SimulatedWhatsAppAdapter(() => 'uuid-wa');
  const registry = new NotifierFactoryRegistry([
    new EmailNotifierFactory(emailAdapter),
    new WhatsAppNotifierFactory(whatsappAdapter),
  ]);

  it('Factory Method: NotifierFactoryRegistry resuelve EmailNotifierFactory y WhatsAppNotifierFactory por canal', () => {
    expect(registry.has('EMAIL')).toBe(true);
    expect(registry.has('WHATSAPP')).toBe(true);
    expect(registry.get('EMAIL')).toBeInstanceOf(EmailNotifierFactory);
    expect(registry.get('WHATSAPP')).toBeInstanceOf(WhatsAppNotifierFactory);
  });

  it('Adapter SimulatedEmailAdapter: entrega normal, rebote permanente, softbounce y fail', async () => {
    const ok = await emailAdapter.send(baseRequest({ recipientAddress: 'ok@cliente.test' }), 1);
    expect(ok).toMatchObject({ outcome: 'ENTREGADO', retryable: false, externalRef: 'sim-email-uuid-email' });

    const bounce = await emailAdapter.send(baseRequest({ recipientAddress: 'user@bounce.test' }), 1);
    expect(bounce).toMatchObject({ outcome: 'REBOTADO_PERMANENTE', retryable: false, errorCode: 'SMTP_550_USER_UNKNOWN' });

    const soft1 = await emailAdapter.send(baseRequest({ recipientAddress: 'temp@softbounce.test' }), 1);
    expect(soft1).toMatchObject({ outcome: 'FALLO_TRANSITORIO', retryable: true, errorCode: 'SMTP_451_TEMP_FAIL' });

    const soft2 = await emailAdapter.send(baseRequest({ recipientAddress: 'temp@softbounce.test' }), 2);
    expect(soft2).toMatchObject({ outcome: 'ENTREGADO', retryable: false });

    const fail = await emailAdapter.send(baseRequest({ recipientAddress: 'down@fail.test' }), 3);
    expect(fail).toMatchObject({ outcome: 'ERROR_CONECTOR', retryable: true, errorCode: 'CONNECTOR_TIMEOUT' });
  });

  it('Adapter SimulatedWhatsAppAdapter: exige consentimiento y E.164 válido, falla en +34000000000 y envía en válido', async () => {
    const noConsent = await whatsappAdapter.send(
      baseRequest({ canal: 'WHATSAPP', recipientAddress: '+34600112233', whatsappConsentConfirmed: false }),
      1,
    );
    expect(noConsent.outcome).toBe('OMITIDO_SIN_CONSENTIMIENTO');

    const badPhone = await whatsappAdapter.send(
      baseRequest({ canal: 'WHATSAPP', recipientAddress: '600112233', whatsappConsentConfirmed: true }),
      1,
    );
    expect(badPhone.outcome).toBe('OMITIDO_TELEFONO_INVALIDO');

    const undeliverable = await whatsappAdapter.send(
      baseRequest({ canal: 'WHATSAPP', recipientAddress: '+34000000000', whatsappConsentConfirmed: true }),
      1,
    );
    expect(undeliverable).toMatchObject({ outcome: 'ERROR_CONECTOR', errorCode: 'WA_SIM_UNDELIVERABLE' });

    const ok = await whatsappAdapter.send(
      baseRequest({ canal: 'WHATSAPP', recipientAddress: '+34600112233', whatsappConsentConfirmed: true }),
      1,
    );
    expect(ok).toMatchObject({ outcome: 'ENVIADO', retryable: false, externalRef: 'sim-wa-uuid-wa' });
  });

  it('Decorator BusinessDayDeferredNotifierDecorator: aplaza en festivo sin llamar al canal y despacha con bypass', async () => {
    const spySend = vi.spyOn(emailAdapter, 'send');
    const { logger, entries } = createMemoryLogger();
    const notifier = registry.get('EMAIL').createDecoratedNotifier({
      calendarLookup: createMemoryCalendarLookup(),
      attemptLogger: logger,
      nowIso: () => '2026-12-25T10:00:00.000Z',
    });

    const deferred = await notifier.send(
      baseRequest({ scheduledDate: parseBusinessDate('2026-12-25'), respectBusinessDays: true }),
    );
    expect(deferred.status).toBe('APLAZADO');
    expect(deferred.deferredFromDate).toBe('2026-12-25');
    expect(deferred.deferredToDate).toBe('2026-12-28');
    expect(spySend).not.toHaveBeenCalled();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      tipoIntento: 'APLAZADO_FESTIVO',
      resultado: 'APLAZADO',
      numeroIntento: 1,
    });

    // Con respectBusinessDays = false sí despacha inmediatamente.
    const immediate = await notifier.send(
      baseRequest({
        scheduledDate: parseBusinessDate('2026-12-25'),
        respectBusinessDays: false,
        startingAttemptNumber: 2,
      }),
    );
    expect(immediate.status).toBe('ENTREGADO');
    expect(spySend).toHaveBeenCalledTimes(1);
    spySend.mockRestore();
  });

  it('Decorators RetryNotifierDecorator + AttemptLoggingNotifierDecorator: softbounce=2, bounce=1 sin reintento, fail=3', async () => {
    const calendarLookup = createMemoryCalendarLookup();

    // 1) *@softbounce.test → exactamente 2 intentos (ENVIO_INICIAL fallido + REINTENTO entregado)
    const softLog = createMemoryLogger();
    const emailNotifierSoft = registry.get('EMAIL').createDecoratedNotifier({
      calendarLookup,
      attemptLogger: softLog.logger,
      maxAttempts: 3,
      nowIso: () => '2026-12-22T10:00:00.000Z',
    });
    const softRes = await emailNotifierSoft.send(baseRequest({ recipientAddress: 'retry@softbounce.test' }));
    expect(softRes.status).toBe('ENTREGADO');
    expect(softRes.attempts).toBe(2);
    expect(softLog.entries.map((e) => [e.numeroIntento, e.tipoIntento, e.resultado])).toEqual([
      [1, 'ENVIO_INICIAL', 'FALLO_TRANSITORIO'],
      [2, 'REINTENTO', 'ENTREGADO'],
    ]);

    // 2) *@bounce.test → exactamente 1 intento y NO reintenta
    const bounceLog = createMemoryLogger();
    const emailNotifierBounce = registry.get('EMAIL').createDecoratedNotifier({
      calendarLookup,
      attemptLogger: bounceLog.logger,
      maxAttempts: 3,
      nowIso: () => '2026-12-22T10:00:00.000Z',
    });
    const bounceRes = await emailNotifierBounce.send(baseRequest({ recipientAddress: 'bad@bounce.test' }));
    expect(bounceRes.status).toBe('FALLIDO');
    expect(bounceRes.outcome).toBe('REBOTADO_PERMANENTE');
    expect(bounceRes.attempts).toBe(1);
    expect(bounceLog.entries).toHaveLength(1);

    // 3) *@fail.test → agota exactamente maxAttempts = 3
    const failLog = createMemoryLogger();
    const emailNotifierFail = registry.get('EMAIL').createDecoratedNotifier({
      calendarLookup,
      attemptLogger: failLog.logger,
      maxAttempts: 3,
      nowIso: () => '2026-12-22T10:00:00.000Z',
    });
    const failRes = await emailNotifierFail.send(baseRequest({ recipientAddress: 'down@fail.test' }));
    expect(failRes.status).toBe('FALLIDO');
    expect(failRes.outcome).toBe('ERROR_CONECTOR');
    expect(failRes.attempts).toBe(3);
    expect(failLog.entries.map((e) => [e.numeroIntento, e.tipoIntento, e.resultado])).toEqual([
      [1, 'ENVIO_INICIAL', 'ERROR_CONECTOR'],
      [2, 'REINTENTO', 'ERROR_CONECTOR'],
      [3, 'REINTENTO', 'ERROR_CONECTOR'],
    ]);
  });
});
