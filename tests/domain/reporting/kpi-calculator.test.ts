import { describe, expect, it } from 'vitest';
import { resolveDateWindow } from '../../../src/domain/reporting/date-windows';
import {
  calculateLinearMrr,
  calculateObjectiveProgress,
  calculateTasaCobroBps,
  computeDashboardMetrics,
  convertCentsWithRateMicros,
} from '../../../src/domain/reporting/kpi-calculator';
import { parseBusinessDate } from '../../../src/shared/datetime';
import { cents } from '../../../src/shared/money';

describe('SLICE-11 — Motor de KPIs, conversión a moneda base, MRR lineal y objetivos (kpi-calculator)', () => {
  it('precisión al céntimo: convierte EUR y USD con tasaMicros (925000) usando redondeo half-away-from-zero', () => {
    // 10005 cents * 925000 / 1_000_000 = 9254.625 → 9255
    expect(convertCentsWithRateMicros(cents(10005), 925_000)).toBe(9255);
    // Exact half: 1 cent * 500_000 / 1_000_000 = 0.5 → 1 (half-away-from-zero)
    expect(convertCentsWithRateMicros(cents(1), 500_000)).toBe(1);
    expect(convertCentsWithRateMicros(cents(-1), 500_000)).toBe(-1);

    const window = resolveDateWindow({ granularity: 'MES', fechaReferencia: parseBusinessDate('2026-12-11') });
    const out = computeDashboardMetrics({
      window,
      monedaBase: 'EUR',
      issuedInvoicesInPeriod: [
        {
          id: 'inv-eur',
          estado: 'EMITIDA',
          fechaEmision: parseBusinessDate('2026-12-05'),
          fechaVencimiento: parseBusinessDate('2027-01-04'),
          divisa: 'EUR',
          categoria: 'Consultoría',
          importeTotalCents: 100_000,
          importeTotalMonedaBaseCents: 100_000,
          saldoPendienteCents: 100_000,
          tasaCambioMicrosSnapshot: 1_000_000,
        },
        {
          id: 'inv-usd',
          estado: 'EMITIDA',
          fechaEmision: parseBusinessDate('2026-12-06'),
          fechaVencimiento: parseBusinessDate('2027-01-05'),
          divisa: 'USD',
          categoria: 'Consultoría',
          importeTotalCents: 10_005,
          importeTotalMonedaBaseCents: null,
          saldoPendienteCents: 10_005,
          tasaCambioMicrosSnapshot: 925_000,
        },
      ],
      openPendingInvoicesAll: [],
      creditNotesInPeriod: [],
      collectionsInPeriod: [],
      badDebtInPeriod: [],
      subscriptions: [],
    });

    expect(out.kpis.facturadoBrutoCents).toBe(109_255);
    expect(out.kpis.facturadoNetoCents).toBe(109_255);
    expect(out.kpis.pendientePeriodoCents).toBe(109_255);
  });

  it('facturadoNetoCents = facturadoBrutoCents - rectificadoCents (admite neto negativo si rectificativa > facturado)', () => {
    const window = resolveDateWindow({ granularity: 'MES', fechaReferencia: parseBusinessDate('2026-12-11') });
    const out = computeDashboardMetrics({
      window,
      monedaBase: 'EUR',
      issuedInvoicesInPeriod: [
        {
          id: 'inv-1',
          estado: 'EMITIDA',
          fechaEmision: parseBusinessDate('2026-12-02'),
          fechaVencimiento: parseBusinessDate('2027-01-01'),
          divisa: 'EUR',
          categoria: 'Servicios',
          importeTotalCents: 50_000,
          importeTotalMonedaBaseCents: 50_000,
          saldoPendienteCents: 50_000,
          tasaCambioMicrosSnapshot: 1_000_000,
        },
      ],
      openPendingInvoicesAll: [],
      creditNotesInPeriod: [
        {
          id: 'cn-1',
          fechaEmision: parseBusinessDate('2026-12-08'),
          divisa: 'EUR',
          importeRectificacionCents: 80_000,
          importeMonedaBaseCents: 80_000,
          tasaCambioMicrosSnapshot: 1_000_000,
        },
      ],
      collectionsInPeriod: [],
      badDebtInPeriod: [],
      subscriptions: [],
    });

    expect(out.kpis.facturadoBrutoCents).toBe(50_000);
    expect(out.kpis.rectificadoCents).toBe(80_000);
    expect(out.kpis.facturadoNetoCents).toBe(-30_000);
    expect(out.kpis.tasaCobroBps).toBe(0);
  });

  it('separa estrictamente INCOBRABLE de COBRADO (RB-22, Q-07)', () => {
    const window = resolveDateWindow({ granularity: 'MES', fechaReferencia: parseBusinessDate('2026-12-11') });
    const out = computeDashboardMetrics({
      window,
      monedaBase: 'EUR',
      issuedInvoicesInPeriod: [],
      openPendingInvoicesAll: [],
      creditNotesInPeriod: [],
      collectionsInPeriod: [
        {
          id: 'col-1',
          fechaCobro: parseBusinessDate('2026-12-05'),
          divisa: 'EUR',
          importeImputadoCents: 40_000,
          tasaCambioMicros: 1_000_000,
        },
      ],
      badDebtInPeriod: [
        {
          id: 'bd-1',
          fechaDeclaracion: parseBusinessDate('2026-12-09'),
          importeMonedaBaseCents: 75_000,
        },
      ],
      subscriptions: [],
    });

    expect(out.kpis.cobradoCents).toBe(40_000);
    expect(out.kpis.incobrableCents).toBe(75_000);
  });

  it('MRR lineal (A-15): normaliza MENSUAL, TRIMESTRAL, ANUAL, convierte USD, cuenta sin tasa y excluye no vigentes', () => {
    const ref = parseBusinessDate('2026-12-11');
    const mrr = calculateLinearMrr(
      [
        // MENSUAL EUR: 10000 → 10000
        {
          id: 's1',
          estado: 'ACTIVA',
          fechaInicio: parseBusinessDate('2026-01-01'),
          fechaFin: null,
          periodicidadBase: 'MENSUAL',
          tarifaAcordadaCents: 10_000,
          divisa: 'EUR',
          tasaCambioMicrosVigente: 1_000_000,
        },
        // TRIMESTRAL EUR: 10000 / 3 = 3333.33 → 3333
        {
          id: 's2',
          estado: 'ACTIVA',
          fechaInicio: parseBusinessDate('2026-01-01'),
          fechaFin: null,
          periodicidadBase: 'TRIMESTRAL',
          tarifaAcordadaCents: 10_000,
          divisa: 'EUR',
          tasaCambioMicrosVigente: 1_000_000,
        },
        // ANUAL EUR: 10000 / 12 = 833.33 → 833
        {
          id: 's3',
          estado: 'ACTIVA',
          fechaInicio: parseBusinessDate('2026-01-01'),
          fechaFin: null,
          periodicidadBase: 'ANUAL',
          tarifaAcordadaCents: 10_000,
          divisa: 'EUR',
          tasaCambioMicrosVigente: 1_000_000,
        },
        // MENSUAL USD con tasa 925000: 10000 * 0.925 = 9250
        {
          id: 's4',
          estado: 'ACTIVA',
          fechaInicio: parseBusinessDate('2026-06-01'),
          fechaFin: null,
          periodicidadBase: 'MENSUAL',
          tarifaAcordadaCents: 10_000,
          divisa: 'USD',
          tasaCambioMicrosVigente: 925_000,
        },
        // ACTIVA sin tasa de cambio → suma a suscripcionesSinTasaCambioCount y no inventa tipo de cambio
        {
          id: 's5',
          estado: 'ACTIVA',
          fechaInicio: parseBusinessDate('2026-06-01'),
          fechaFin: null,
          periodicidadBase: 'MENSUAL',
          tarifaAcordadaCents: 20_000,
          divisa: 'JPY',
          tasaCambioMicrosVigente: null,
        },
        // Excluidas: estados no activos o fuera de vigencia
        {
          id: 's6',
          estado: 'PENDIENTE',
          fechaInicio: parseBusinessDate('2026-01-01'),
          fechaFin: null,
          periodicidadBase: 'MENSUAL',
          tarifaAcordadaCents: 99_999,
          divisa: 'EUR',
          tasaCambioMicrosVigente: 1_000_000,
        },
        {
          id: 's7',
          estado: 'SUSPENDIDA',
          fechaInicio: parseBusinessDate('2026-01-01'),
          fechaFin: null,
          periodicidadBase: 'MENSUAL',
          tarifaAcordadaCents: 99_999,
          divisa: 'EUR',
          tasaCambioMicrosVigente: 1_000_000,
        },
        {
          id: 's8',
          estado: 'CANCELADA',
          fechaInicio: parseBusinessDate('2026-01-01'),
          fechaFin: null,
          periodicidadBase: 'MENSUAL',
          tarifaAcordadaCents: 99_999,
          divisa: 'EUR',
          tasaCambioMicrosVigente: 1_000_000,
        },
        {
          id: 's9',
          estado: 'FINALIZADA',
          fechaInicio: parseBusinessDate('2026-01-01'),
          fechaFin: null,
          periodicidadBase: 'MENSUAL',
          tarifaAcordadaCents: 99_999,
          divisa: 'EUR',
          tasaCambioMicrosVigente: 1_000_000,
        },
        {
          id: 's10',
          estado: 'ACTIVA',
          fechaInicio: parseBusinessDate('2027-01-01'),
          fechaFin: null,
          periodicidadBase: 'MENSUAL',
          tarifaAcordadaCents: 99_999,
          divisa: 'EUR',
          tasaCambioMicrosVigente: 1_000_000,
        },
      ],
      ref,
      'EUR',
    );

    expect(mrr.suscripcionesActivasCount).toBe(5);
    expect(mrr.suscripcionesSinTasaCambioCount).toBe(1);
    expect(mrr.mrrSuscripcionesActivasCents).toBe(10_000 + 3_333 + 833 + 9_250);
  });

  it('tasaCobroBps devuelve 0 cuando facturadoNeto <= 0 y supera 10000 bps si cobrado > facturadoNeto', () => {
    expect(calculateTasaCobroBps(cents(50_000), cents(0))).toBe(0);
    expect(calculateTasaCobroBps(cents(50_000), cents(-10_000))).toBe(0);
    expect(calculateTasaCobroBps(cents(150_000), cents(100_000))).toBe(15_000);
  });

  it('progreso de ObjetivoFinanciero calcula progresoBps, restanteCents y estados EN_CURSO, CUMPLIDO y NO_ALCANZADO', () => {
    const enCurso = calculateObjectiveProgress({
      importeObjetivoCents: 500_000,
      importeActualCents: 250_000,
      fechaFin: parseBusinessDate('2026-12-31'),
      fechaReferencia: parseBusinessDate('2026-12-11'),
    });
    expect(enCurso).toEqual({
      importeActualCents: 250_000,
      restanteCents: 250_000,
      progresoBps: 5_000,
      estadoProgreso: 'EN_CURSO',
    });

    const cumplidoExacto = calculateObjectiveProgress({
      importeObjetivoCents: 500_000,
      importeActualCents: 500_000,
      fechaFin: parseBusinessDate('2026-12-31'),
      fechaReferencia: parseBusinessDate('2026-12-11'),
    });
    expect(cumplidoExacto.progresoBps).toBe(10_000);
    expect(cumplidoExacto.restanteCents).toBe(0);
    expect(cumplidoExacto.estadoProgreso).toBe('CUMPLIDO');

    const superado = calculateObjectiveProgress({
      importeObjetivoCents: 500_000,
      importeActualCents: 625_000,
      fechaFin: parseBusinessDate('2026-12-31'),
      fechaReferencia: parseBusinessDate('2027-01-05'),
    });
    expect(superado.progresoBps).toBe(12_500);
    expect(superado.restanteCents).toBe(0);
    expect(superado.estadoProgreso).toBe('CUMPLIDO');

    const noAlcanzado = calculateObjectiveProgress({
      importeObjetivoCents: 500_000,
      importeActualCents: 499_999,
      fechaFin: parseBusinessDate('2026-12-31'),
      fechaReferencia: parseBusinessDate('2027-01-01'),
    });
    expect(noAlcanzado.restanteCents).toBe(1);
    expect(noAlcanzado.estadoProgreso).toBe('NO_ALCANZADO');
  });
});
