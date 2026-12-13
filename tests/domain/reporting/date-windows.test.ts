import { describe, expect, it } from 'vitest';
import {
  dateRangesOverlap,
  resolveDateWindow,
  resolveObjectivePeriodBounds,
} from '../../../src/domain/reporting/date-windows';
import { parseBusinessDate } from '../../../src/shared/datetime';

describe('SLICE-11 — Ventanas temporales y cubos de dashboard (date-windows)', () => {
  it('SEMANA ISO resuelve lunes–domingo para miércoles, lunes y domingo incluyendo cambio de mes y año', () => {
    // Miércoles 2026-12-09 → lunes 2026-12-07 a domingo 2026-12-13
    const wed = resolveDateWindow({ granularity: 'SEMANA', fechaReferencia: parseBusinessDate('2026-12-09') });
    expect(wed.desde).toBe('2026-12-07');
    expect(wed.hasta).toBe('2026-12-13');
    expect(wed.bucketGranularity).toBe('DAY');
    expect(wed.buckets).toHaveLength(7);

    // Lunes 2026-12-07 → misma semana
    const mon = resolveDateWindow({ granularity: 'SEMANA', fechaReferencia: parseBusinessDate('2026-12-07') });
    expect(mon.desde).toBe('2026-12-07');
    expect(mon.hasta).toBe('2026-12-13');

    // Domingo 2026-12-13 → misma semana
    const sun = resolveDateWindow({ granularity: 'SEMANA', fechaReferencia: parseBusinessDate('2026-12-13') });
    expect(sun.desde).toBe('2026-12-07');
    expect(sun.hasta).toBe('2026-12-13');

    // Cruce de año: jueves 2026-12-31 → lunes 2026-12-28 a domingo 2027-01-03
    const yearCross = resolveDateWindow({ granularity: 'SEMANA', fechaReferencia: parseBusinessDate('2026-12-31') });
    expect(yearCross.desde).toBe('2026-12-28');
    expect(yearCross.hasta).toBe('2027-01-03');
    expect(yearCross.buckets).toHaveLength(7);
    expect(yearCross.buckets[0]?.bucketKey).toBe('2026-12-28');
    expect(yearCross.buckets[6]?.bucketKey).toBe('2027-01-03');
  });

  it('MES respeta febrero bisiesto (29), febrero no bisiesto (28) y meses de 31 días', () => {
    const leapFeb = resolveDateWindow({ granularity: 'MES', fechaReferencia: parseBusinessDate('2024-02-15') });
    expect(leapFeb.desde).toBe('2024-02-01');
    expect(leapFeb.hasta).toBe('2024-02-29');
    expect(leapFeb.buckets).toHaveLength(29);

    const nonLeapFeb = resolveDateWindow({ granularity: 'MES', fechaReferencia: parseBusinessDate('2026-02-10') });
    expect(nonLeapFeb.desde).toBe('2026-02-01');
    expect(nonLeapFeb.hasta).toBe('2026-02-28');
    expect(nonLeapFeb.buckets).toHaveLength(28);

    const dec = resolveDateWindow({ granularity: 'MES', fechaReferencia: parseBusinessDate('2026-12-11') });
    expect(dec.desde).toBe('2026-12-01');
    expect(dec.hasta).toBe('2026-12-31');
    expect(dec.buckets).toHaveLength(31);
  });

  it('ANIO devuelve del 1 de enero al 31 de diciembre con exactamente 12 cubos mensuales', () => {
    const year = resolveDateWindow({ granularity: 'ANIO', fechaReferencia: parseBusinessDate('2026-06-15') });
    expect(year.desde).toBe('2026-01-01');
    expect(year.hasta).toBe('2026-12-31');
    expect(year.bucketGranularity).toBe('MONTH');
    expect(year.buckets).toHaveLength(12);
    expect(year.buckets[0]?.bucketKey).toBe('2026-01');
    expect(year.buckets[11]?.bucketKey).toBe('2026-12');
  });

  it('Rango personalizado: valida desde <= hasta, usa cubos diarios (<=45 días) o mensuales (>45 días)', () => {
    expect(() =>
      resolveDateWindow({
        granularity: 'MES',
        fechaReferencia: parseBusinessDate('2026-12-11'),
        desde: parseBusinessDate('2026-12-20'),
        hasta: parseBusinessDate('2026-12-10'),
      }),
    ).toThrow(/posterior/i);

    const shortRange = resolveDateWindow({
      granularity: 'MES',
      fechaReferencia: parseBusinessDate('2026-12-11'),
      desde: parseBusinessDate('2026-11-01'),
      hasta: parseBusinessDate('2026-12-15'), // 44 días de diferencia → 45 cubos diarios
    });
    expect(shortRange.bucketGranularity).toBe('DAY');
    expect(shortRange.buckets).toHaveLength(45);

    const longRange = resolveDateWindow({
      granularity: 'MES',
      fechaReferencia: parseBusinessDate('2026-12-11'),
      desde: parseBusinessDate('2026-10-01'),
      hasta: parseBusinessDate('2026-12-31'), // > 45 días → 3 cubos mensuales
    });
    expect(longRange.bucketGranularity).toBe('MONTH');
    expect(longRange.buckets).toHaveLength(3);
    expect(longRange.buckets.map((b) => b.bucketKey)).toEqual(['2026-10', '2026-11', '2026-12']);
  });

  it('resolveObjectivePeriodBounds y dateRangesOverlap calculan límites exactos para MENSUAL y ANUAL', () => {
    expect(resolveObjectivePeriodBounds('MENSUAL', '2024-02')).toEqual({
      fechaInicio: '2024-02-01',
      fechaFin: '2024-02-29',
    });
    expect(resolveObjectivePeriodBounds('ANUAL', '2026')).toEqual({
      fechaInicio: '2026-01-01',
      fechaFin: '2026-12-31',
    });
    expect(
      dateRangesOverlap(
        parseBusinessDate('2026-12-01'),
        parseBusinessDate('2026-12-31'),
        parseBusinessDate('2026-12-28'),
        parseBusinessDate('2027-01-03'),
      ),
    ).toBe(true);
    expect(
      dateRangesOverlap(
        parseBusinessDate('2026-11-01'),
        parseBusinessDate('2026-11-30'),
        parseBusinessDate('2026-12-01'),
        parseBusinessDate('2026-12-31'),
      ),
    ).toBe(false);
  });
});
