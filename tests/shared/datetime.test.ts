import { describe, expect, it } from 'vitest';
import {
  addDaysBusinessDate,
  compareBusinessDates,
  daysInMonth,
  diffDaysBusinessDate,
  nowUtcIso,
  parseBusinessDate,
  parseUtcIso,
  toBusinessDate,
} from '../../src/shared/datetime';

describe('nowUtcIso / parseUtcIso — timestamps UTC', () => {
  it('nowUtcIso usa el reloj inyectado', () => {
    expect(nowUtcIso(() => new Date('2026-12-10T10:15:30.123Z'))).toBe('2026-12-10T10:15:30.123Z');
  });

  it('nowUtcIso por defecto devuelve un timestamp UTC válido', () => {
    const now = nowUtcIso();
    expect(parseUtcIso(now)).toBe(now);
  });

  it('acepta timestamps UTC exactos con milisegundos', () => {
    expect(parseUtcIso('2026-12-10T10:15:30.000Z')).toBe('2026-12-10T10:15:30.000Z');
    expect(parseUtcIso('2024-02-29T23:59:59.999Z')).toBe('2024-02-29T23:59:59.999Z');
  });

  it.each([
    '2026-12-10T10:15:30.000+02:00', // offset no UTC
    '2026-12-10T10:15:30Z', // sin milisegundos
    '2026-12-10T10:15:30.00Z', // milisegundos incompletos
    '2026-12-10 10:15:30.000Z', // separador incorrecto
    '2026-12-10', // solo fecha
    '2026-02-30T00:00:00.000Z', // fecha imposible
    '2025-02-29T00:00:00.000Z', // 29 de febrero en año no bisiesto
    '2026-12-10T24:00:00.000Z', // hora inexistente
    '2026-12-10T10:60:00.000Z', // minuto inexistente
    '',
    'not-a-date',
  ])('parseUtcIso rechaza "%s"', (value) => {
    expect(() => parseUtcIso(value)).toThrow(RangeError);
  });
});

describe('parseBusinessDate / toBusinessDate — fechas contables', () => {
  it.each(['2024-02-29', '2026-12-31', '2000-02-29', '2026-01-01'])('acepta "%s"', (value) => {
    expect(parseBusinessDate(value)).toBe(value);
  });

  it.each(['2025-02-29', '2100-02-29', '2026-04-31', '2026-00-10', '2026-13-01', '2026-1-5', '2026-12-00', '2026-12-32', '26-12-10', '2026/12/10', '', '2026-12-10T00:00:00.000Z'])(
    'rechaza "%s"',
    (value) => {
      expect(() => parseBusinessDate(value)).toThrow(RangeError);
    },
  );

  it('toBusinessDate toma la fecha UTC (sin desplazar por zona horaria)', () => {
    expect(toBusinessDate(parseUtcIso('2026-12-10T23:59:59.999Z'))).toBe('2026-12-10');
    expect(toBusinessDate(parseUtcIso('2026-12-10T00:00:00.000Z'))).toBe('2026-12-10');
  });
});

describe('daysInMonth / addDaysBusinessDate / diffDaysBusinessDate / compareBusinessDates', () => {
  it.each([
    [2024, 2, 29],
    [2025, 2, 28],
    [2000, 2, 29],
    [2100, 2, 28],
    [2026, 4, 30],
    [2026, 12, 31],
    [2026, 1, 31],
  ])('daysInMonth(%d, %d) → %d', (year, month, expected) => {
    expect(daysInMonth(year, month)).toBe(expected);
  });

  it.each([
    [2026, 0],
    [2026, 13],
    [2026, 1.5],
    [1969, 1],
    [10000, 1],
    [2026.5, 1],
  ])('daysInMonth(%d, %d) lanza RangeError', (year, month) => {
    expect(() => daysInMonth(year, month)).toThrow(RangeError);
  });

  it('cruza el cambio de horario de verano europeo sin desviarse', () => {
    expect(addDaysBusinessDate(parseBusinessDate('2026-03-28'), 2)).toBe('2026-03-30');
    expect(addDaysBusinessDate(parseBusinessDate('2026-10-24'), 2)).toBe('2026-10-26');
  });

  it('cruza fin de mes, fin de año y años bisiestos', () => {
    expect(addDaysBusinessDate(parseBusinessDate('2026-01-31'), 1)).toBe('2026-02-01');
    expect(addDaysBusinessDate(parseBusinessDate('2026-03-01'), -1)).toBe('2026-02-28');
    expect(addDaysBusinessDate(parseBusinessDate('2024-03-01'), -1)).toBe('2024-02-29');
    expect(addDaysBusinessDate(parseBusinessDate('2026-12-31'), 1)).toBe('2027-01-01');
    expect(addDaysBusinessDate(parseBusinessDate('2026-12-10'), 0)).toBe('2026-12-10');
    expect(addDaysBusinessDate(parseBusinessDate('2026-01-01'), 365)).toBe('2027-01-01');
  });

  it('addDaysBusinessDate rechaza días no enteros', () => {
    expect(() => addDaysBusinessDate(parseBusinessDate('2026-01-01'), 1.5)).toThrow(RangeError);
    expect(() => addDaysBusinessDate(parseBusinessDate('2026-01-01'), Number.NaN)).toThrow(RangeError);
  });

  it('diffDaysBusinessDate devuelve enteros exactos (también a través de DST)', () => {
    expect(diffDaysBusinessDate(parseBusinessDate('2026-01-01'), parseBusinessDate('2026-01-31'))).toBe(30);
    expect(diffDaysBusinessDate(parseBusinessDate('2026-03-28'), parseBusinessDate('2026-03-30'))).toBe(2);
    expect(diffDaysBusinessDate(parseBusinessDate('2026-01-31'), parseBusinessDate('2026-01-01'))).toBe(-30);
    expect(diffDaysBusinessDate(parseBusinessDate('2024-01-01'), parseBusinessDate('2025-01-01'))).toBe(366);
    expect(diffDaysBusinessDate(parseBusinessDate('2026-05-05'), parseBusinessDate('2026-05-05'))).toBe(0);
  });

  it('compareBusinessDates devuelve -1, 0 y 1', () => {
    const a = parseBusinessDate('2026-01-31');
    const b = parseBusinessDate('2026-02-01');
    expect(compareBusinessDates(a, b)).toBe(-1);
    expect(compareBusinessDates(b, a)).toBe(1);
    expect(compareBusinessDates(a, parseBusinessDate('2026-01-31'))).toBe(0);
  });
});
