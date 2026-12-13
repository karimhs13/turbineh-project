import { describe, expect, it } from 'vitest';
import {
  addCents,
  applyBasisPoints,
  basisPoints,
  calculateLineTotal,
  cents,
  centsToDecimalString,
  formatMoney,
  multiplyCentsByRatio,
  negateCents,
  parseDecimalToCents,
  subtractCents,
  ZERO_CENTS,
} from '../../src/shared/money';

describe('cents / basisPoints — validación de enteros seguros', () => {
  it.each([0, 12550, -500, Number.MAX_SAFE_INTEGER, Number.MIN_SAFE_INTEGER])('cents acepta %d', (value) => {
    expect(cents(value)).toBe(value);
  });

  it.each([10.5, 0.1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER - 1])(
    'cents rechaza %d con RangeError',
    (value) => {
      expect(() => cents(value)).toThrow(RangeError);
      expect(() => cents(value)).toThrow('El importe en céntimos debe ser un entero seguro.');
    },
  );

  it.each([0, 2100, -50, 10_000])('basisPoints acepta %d', (value) => {
    expect(basisPoints(value)).toBe(value);
  });

  it.each([21.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.MAX_SAFE_INTEGER + 2])(
    'basisPoints rechaza %d con RangeError',
    (value) => {
      expect(() => basisPoints(value)).toThrow(RangeError);
    },
  );

  it('ZERO_CENTS es cero positivo', () => {
    expect(Object.is(ZERO_CENTS, 0)).toBe(true);
  });

  it('cents normaliza -0 a 0', () => {
    expect(Object.is(cents(-0), 0)).toBe(true);
  });
});

describe('parseDecimalToCents — parseo estricto sin coma flotante', () => {
  it.each([
    ['0.1', 10],
    ['0.2', 20],
    ['19.99', 1999],
    ['100.10', 10010],
    ['125,50', 12550],
    ['125.5', 12550],
    ['125', 12500],
    ['-0.05', -5],
    ['0', 0],
    ['0.0', 0],
    ['-12,3', -1230],
    ['90071992547409.91', 9007199254740991],
  ])('"%s" → %d', (input, expected) => {
    expect(parseDecimalToCents(input)).toBe(expected);
  });

  it('"-0" y "-0.00" devuelven cero positivo (sin -0)', () => {
    expect(Object.is(parseDecimalToCents('-0'), 0)).toBe(true);
    expect(Object.is(parseDecimalToCents('-0.00'), 0)).toBe(true);
  });

  it('"1.005" se rechaza por tener 3 decimales (no se redondea silenciosamente)', () => {
    expect(() => parseDecimalToCents('1.005')).toThrow(RangeError);
  });

  it.each(['', '   ', '10.123', '1.234,56', '1,234.56', 'abc', '12.3.4', '--5', '+10', '1 000', ' 10', '10 ', '.5', '5.', '1e3', '0x10', 'NaN', 'Infinity'])(
    'rechaza "%s" con RangeError',
    (input) => {
      expect(() => parseDecimalToCents(input)).toThrow(RangeError);
    },
  );

  it('rechaza importes que exceden el rango entero seguro', () => {
    expect(() => parseDecimalToCents('90071992547409.92')).toThrow(RangeError);
    expect(() => parseDecimalToCents('99999999999999999999')).toThrow(RangeError);
  });
});

describe('addCents / subtractCents / negateCents', () => {
  it('suma exacta sin el error clásico 0.1 + 0.2', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(addCents(cents(10), cents(20))).toBe(30);
    expect(addCents(parseDecimalToCents('0.1'), parseDecimalToCents('0.2'))).toBe(30);
  });

  it('suma variádica, vacía y con negativos', () => {
    expect(addCents()).toBe(0);
    expect(addCents(cents(1999), cents(1), cents(-500), cents(250))).toBe(1750);
  });

  it('detecta overflow si la suma supera MAX_SAFE_INTEGER', () => {
    expect(() => addCents(cents(Number.MAX_SAFE_INTEGER), cents(1))).toThrow(RangeError);
    expect(() => addCents(cents(Number.MIN_SAFE_INTEGER), cents(-1))).toThrow(RangeError);
  });

  it('resta exacta y detección de overflow', () => {
    expect(subtractCents(cents(12550), cents(2550))).toBe(10000);
    expect(subtractCents(cents(100), cents(250))).toBe(-150);
    expect(() => subtractCents(cents(Number.MIN_SAFE_INTEGER), cents(1))).toThrow(RangeError);
    expect(() => subtractCents(cents(Number.MAX_SAFE_INTEGER), cents(-1))).toThrow(RangeError);
  });

  it('subtractCents de importes iguales devuelve cero positivo', () => {
    expect(Object.is(subtractCents(cents(500), cents(500)), 0)).toBe(true);
  });

  it('negateCents(0) es cero positivo y negar invierte el signo', () => {
    expect(Object.is(negateCents(cents(0)), 0)).toBe(true);
    expect(negateCents(cents(500))).toBe(-500);
    expect(negateCents(cents(-5))).toBe(5);
  });
});

describe('multiplyCentsByRatio / applyBasisPoints — redondeo half-away-from-zero', () => {
  it('21 % de 100,00 € → 21,00 €', () => {
    expect(applyBasisPoints(cents(10000), basisPoints(2100))).toBe(2100);
  });

  it('mitad exacta positiva se redondea hacia arriba (+0,5 → +1)', () => {
    expect(multiplyCentsByRatio(cents(1), 1, 2)).toBe(1);
    expect(applyBasisPoints(cents(100), basisPoints(50))).toBe(1);
    expect(multiplyCentsByRatio(cents(5), 1, 2)).toBe(3);
  });

  it('mitad exacta negativa se aleja de cero (-0,5 → -1)', () => {
    expect(multiplyCentsByRatio(cents(-1), 1, 2)).toBe(-1);
    expect(multiplyCentsByRatio(cents(1), -1, 2)).toBe(-1);
    expect(multiplyCentsByRatio(cents(-5), 1, 2)).toBe(-3);
  });

  it('por debajo y por encima de la mitad', () => {
    expect(multiplyCentsByRatio(cents(100), 1, 3)).toBe(33);
    expect(multiplyCentsByRatio(cents(100), 2, 3)).toBe(67);
    expect(multiplyCentsByRatio(cents(-100), 1, 3)).toBe(-33);
    expect(multiplyCentsByRatio(cents(-100), 2, 3)).toBe(-67);
  });

  it('prorrateo de 1 día en mes de 31 días: 99,00 € × 1/31 → 3,19 €', () => {
    expect(multiplyCentsByRatio(cents(9900), 1, 31)).toBe(319);
  });

  it('IVA 21 % sobre 125,50 € (26,355 → 26,36 €)', () => {
    expect(applyBasisPoints(cents(12550), basisPoints(2100))).toBe(2636);
  });

  it('resultado cero nunca es -0', () => {
    expect(Object.is(multiplyCentsByRatio(cents(-1), 1, 3), 0)).toBe(true);
    expect(Object.is(multiplyCentsByRatio(cents(0), -5, 7), 0)).toBe(true);
  });

  it.each([
    [0, 'cero'],
    [-3, 'negativo'],
    [2.5, 'no entero'],
    [Number.NaN, 'NaN'],
  ])('denominador %d (%s) lanza RangeError', (denominator) => {
    expect(() => multiplyCentsByRatio(cents(100), 1, denominator)).toThrow(RangeError);
  });

  it('numerador no entero lanza RangeError', () => {
    expect(() => multiplyCentsByRatio(cents(100), 1.5, 2)).toThrow(RangeError);
  });

  it('producto intermedio > MAX_SAFE_INTEGER funciona gracias a BigInt', () => {
    const amount = cents(9_000_000_000_000_000); // ≈ MAX_SAFE_INTEGER
    // amount × 3 desborda Number, pero (amount × 3) / 4 cabe en un entero seguro.
    expect(amount * 3).toBeGreaterThan(Number.MAX_SAFE_INTEGER);
    expect(multiplyCentsByRatio(amount, 3, 4)).toBe(6_750_000_000_000_000);
    expect(multiplyCentsByRatio(cents(Number.MAX_SAFE_INTEGER), 10_000, 10_000)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('resultado final fuera de rango lanza RangeError', () => {
    expect(() => multiplyCentsByRatio(cents(Number.MAX_SAFE_INTEGER), 2, 1)).toThrow(RangeError);
  });

  it('calculateLineTotal con cantidades ×100 (1,5 uds × 33,33 € → 50,00 €)', () => {
    expect(calculateLineTotal(cents(3333), 150)).toBe(5000); // 4999,5 → 5000
    expect(calculateLineTotal(cents(1999), 300)).toBe(5997);
  });
});

describe('centsToDecimalString / formatMoney', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [-5, '-0.05'],
    [12550, '125.50'],
    [-12550, '-125.50'],
    [100, '1.00'],
    [Number.MAX_SAFE_INTEGER, '90071992547409.91'],
  ])('centsToDecimalString(%d) → "%s"', (value, expected) => {
    expect(centsToDecimalString(cents(value))).toBe(expected);
  });

  it('ida y vuelta parse ↔ serialización es exacta', () => {
    for (const text of ['0.00', '0.05', '-0.05', '125.50', '19.99', '100.10']) {
      expect(centsToDecimalString(parseDecimalToCents(text))).toBe(text);
    }
  });

  it('formatMoney en es-ES contiene "125,50" y "€"', () => {
    const formatted = formatMoney(cents(12550), 'EUR', 'es-ES');
    expect(formatted).toContain('125,50');
    expect(formatted).toContain('€');
  });

  it('formatMoney usa EUR y es-ES por defecto y formatea negativos', () => {
    expect(formatMoney(cents(12550))).toBe(formatMoney(cents(12550), 'EUR', 'es-ES'));
    expect(formatMoney(cents(-5))).toContain('0,05');
    expect(formatMoney(cents(-5))).toMatch(/[-−]/);
  });
});
