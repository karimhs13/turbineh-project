import { describe, expect, it } from 'vitest';
import {
  evaluateSubscriptionBillingForPeriod,
  resolveDueDateDays,
  resolveRecurringTaxBps,
  type RecurringBillingEvaluationInput,
} from '../../src/domain/automation/recurring-billing-rules';
import { parseBusinessDate } from '../../src/shared/datetime';

function baseInput(overrides: Partial<RecurringBillingEvaluationInput> = {}): RecurringBillingEvaluationInput {
  return {
    suscripcion: {
      id: 'sub-1',
      fechaInicio: parseBusinessDate('2027-01-01'),
      fechaBajaEfectiva: null,
      tarifaAcordadaCents: 9900,
      divisa: 'EUR',
      estrategiaProrrateo: 'DIAS_REALES',
      prorrateoInicialCents: 9900,
      prorrateoDiasFacturados: 31,
      prorrateoDiasMes: 31,
      condicionesPagoDias: null,
    },
    planNombre: 'Plan Base Mensual',
    cliente: {
      id: 'cli-1',
      nombre: 'Norte Solar S.L.',
      estado: 'ACTIVO',
      fiscal: {
        idFiscal: 'B-29000101',
        razonSocial: 'Norte Solar S.L.',
        direccionFiscal: 'Calle Sol 12',
        ciudadFiscal: 'Málaga',
        pais: 'ES',
        divisa: 'EUR',
        condicionesPagoDias: 30,
      },
    },
    emisor: {
      pais: 'ES',
      divisaBase: 'EUR',
      plazoPagoDefectoDias: 30,
    },
    fechaNegocio: parseBusinessDate('2027-01-01'),
    serieDisponible: true,
    tasaDisponible: true,
    periodoAbierto: true,
    facturaExistenteId: null,
    ...overrides,
  };
}

describe('SLICE-08 — Reglas puras de facturación mensual recurrente (FR-05, FR-06, RB-04, RB-17, RB-21, Q-01)', () => {
  it('alta el día 1 de mes (2027-01-01) factura cuota mensual completa', () => {
    const decision = evaluateSubscriptionBillingForPeriod(baseInput());
    expect(decision.decision).toBe('FACTURAR');
    if (decision.decision !== 'FACTURAR') return;
    expect(decision.aplicaProrrateo).toBe(false);
    expect(decision.precioUnitarioCents).toBe(9900);
    expect(decision.periodoFacturado).toBe('2027-01-01');
    expect(decision.descripcionLinea).toContain('Cuota mensual Plan Base Mensual');
    expect(decision.impuestoBps).toBe(2100);
    expect(decision.fechaEmision).toBe('2027-01-01');
    expect(decision.fechaVencimiento).toBe('2027-01-31');
  });

  it('alta a mitad de mes (2027-01-15) aplica prorrateo en 2027-01 y cuota completa en 2027-02', () => {
    const sub = {
      ...baseInput().suscripcion,
      fechaInicio: parseBusinessDate('2027-01-15'),
      tarifaAcordadaCents: 100000,
      prorrateoInicialCents: 54839, // 100000 * 17 / 31 = 54838.709 -> 54839
      prorrateoDiasFacturados: 17,
      prorrateoDiasMes: 31,
    };

    const jan = evaluateSubscriptionBillingForPeriod(
      baseInput({ suscripcion: sub, fechaNegocio: parseBusinessDate('2027-01-01') }),
    );
    expect(jan.decision).toBe('FACTURAR');
    if (jan.decision === 'FACTURAR') {
      expect(jan.aplicaProrrateo).toBe(true);
      expect(jan.precioUnitarioCents).toBe(54839);
      expect(jan.diasFacturados).toBe(17);
      expect(jan.diasMes).toBe(31);
      expect(jan.descripcionLinea).toContain('17/31 días');
    }

    const feb = evaluateSubscriptionBillingForPeriod(
      baseInput({ suscripcion: sub, fechaNegocio: parseBusinessDate('2027-02-01') }),
    );
    expect(feb.decision).toBe('FACTURAR');
    if (feb.decision === 'FACTURAR') {
      expect(feb.aplicaProrrateo).toBe(false);
      expect(feb.precioUnitarioCents).toBe(100000);
      expect(feb.periodoFacturado).toBe('2027-02-01');
    }
  });

  it('caso límite crítico (RB-17, Q-01): alta el último día de mes (2027-01-31) factura 1/31 en enero y cuota completa en febrero', () => {
    const sub = {
      ...baseInput().suscripcion,
      fechaInicio: parseBusinessDate('2027-01-31'),
      tarifaAcordadaCents: 9900,
      prorrateoInicialCents: 319, // 9900 / 31 = 319.35 -> 319
      prorrateoDiasFacturados: 1,
      prorrateoDiasMes: 31,
    };

    const jan = evaluateSubscriptionBillingForPeriod(
      baseInput({ suscripcion: sub, fechaNegocio: parseBusinessDate('2027-01-01') }),
    );
    expect(jan.decision).toBe('FACTURAR');
    if (jan.decision === 'FACTURAR') {
      expect(jan.aplicaProrrateo).toBe(true);
      expect(jan.precioUnitarioCents).toBe(319);
      expect(jan.diasFacturados).toBe(1);
      expect(jan.diasMes).toBe(31);
      expect(jan.descripcionLinea).toContain('1/31 días');
    }

    const feb = evaluateSubscriptionBillingForPeriod(
      baseInput({ suscripcion: sub, fechaNegocio: parseBusinessDate('2027-02-01') }),
    );
    expect(feb.decision).toBe('FACTURAR');
    if (feb.decision === 'FACTURAR') {
      expect(feb.aplicaProrrateo).toBe(false);
      expect(feb.precioUnitarioCents).toBe(9900);
    }
  });

  it('omite suscripción con fecha_inicio en mes futuro (FR-53)', () => {
    const decision = evaluateSubscriptionBillingForPeriod(
      baseInput({
        suscripcion: {
          ...baseInput().suscripcion,
          fechaInicio: parseBusinessDate('2027-02-01'),
        },
        fechaNegocio: parseBusinessDate('2027-01-01'),
      }),
    );
    expect(decision.decision).toBe('OMITIR');
    if (decision.decision === 'OMITIR') {
      expect(decision.codigoResultado).toBe('FECHA_INICIO_FUTURA');
    }
  });

  it('omite suscripción con fecha_baja_efectiva anterior al periodo (FR-12, RB-18)', () => {
    const decision = evaluateSubscriptionBillingForPeriod(
      baseInput({
        suscripcion: {
          ...baseInput().suscripcion,
          fechaInicio: parseBusinessDate('2026-01-01'),
          fechaBajaEfectiva: parseBusinessDate('2026-12-31'),
        },
        fechaNegocio: parseBusinessDate('2027-01-01'),
      }),
    );
    expect(decision.decision).toBe('OMITIR');
    if (decision.decision === 'OMITIR') {
      expect(decision.codigoResultado).toBe('BAJA_ANTERIOR_AL_PERIODO');
    }
  });

  it('prioridad de plazo de vencimiento (RB-21): suscripción > cliente > emisor', () => {
    expect(resolveDueDateDays(15, 45, 30)).toBe(15);
    expect(resolveDueDateDays(null, 45, 30)).toBe(45);
    expect(resolveDueDateDays(null, null, 30)).toBe(30);

    const decision = evaluateSubscriptionBillingForPeriod(
      baseInput({
        suscripcion: { ...baseInput().suscripcion, condicionesPagoDias: 15 },
        cliente: {
          ...baseInput().cliente,
          fiscal: { ...baseInput().cliente.fiscal!, condicionesPagoDias: 45 },
        },
      }),
    );
    expect(decision.decision).toBe('FACTURAR');
    if (decision.decision === 'FACTURAR') {
      expect(decision.plazoDias).toBe(15);
      expect(decision.fechaVencimiento).toBe('2027-01-16');
    }
  });

  it('IVA determinista: 2100 bps si el país coincide con el emisor y 0 bps para extranjero (A-09)', () => {
    expect(resolveRecurringTaxBps('ES', 'ES')).toBe(2100);
    expect(resolveRecurringTaxBps('es', 'ES')).toBe(2100);
    expect(resolveRecurringTaxBps('CH', 'ES')).toBe(0);
    expect(resolveRecurringTaxBps('GB', 'ES')).toBe(0);
  });

  it.each(['PENDIENTE_VALIDACION', 'BLOQUEADO', 'INACTIVO', 'BAJA_SOLICITADA'] as const)(
    'rechaza cliente en estado %s (FR-31, RB-06)',
    (estado) => {
      const decision = evaluateSubscriptionBillingForPeriod(
        baseInput({
          cliente: { ...baseInput().cliente, estado },
        }),
      );
      expect(decision.decision).toBe('FALLAR');
      if (decision.decision === 'FALLAR') {
        expect(decision.codigoResultado).toBe('CLIENTE_ESTADO_INVALIDO');
      }
    },
  );

  it('rechaza cliente con datos fiscales incompletos, falta de serie o falta de tasa de cambio (FR-32, RB-04)', () => {
    const noFiscal = evaluateSubscriptionBillingForPeriod(
      baseInput({
        cliente: { ...baseInput().cliente, fiscal: null },
      }),
    );
    expect(noFiscal.decision).toBe('FALLAR');
    if (noFiscal.decision === 'FALLAR') expect(noFiscal.codigoResultado).toBe('DATOS_FISCALES_INCOMPLETOS');

    const noSeries = evaluateSubscriptionBillingForPeriod(baseInput({ serieDisponible: false }));
    expect(noSeries.decision).toBe('FALLAR');
    if (noSeries.decision === 'FALLAR') expect(noSeries.codigoResultado).toBe('SIN_SERIE_ACTIVA');

    const noRate = evaluateSubscriptionBillingForPeriod(
      baseInput({
        suscripcion: { ...baseInput().suscripcion, divisa: 'CHF' },
        tasaDisponible: false,
      }),
    );
    expect(noRate.decision).toBe('FALLAR');
    if (noRate.decision === 'FALLAR') expect(noRate.codigoResultado).toBe('SIN_TASA_CAMBIO');
  });
});
