import { describe, expect, it } from 'vitest';
import { calculateDocument, calculateDocumentTotals, calculateLine, type LineInput } from '../../../src/domain/billing/line-calculator';
import { UnprocessableEntityError } from '../../../src/shared/errors';
import {
  cents,
  convertCentsWithRateMicros,
  IDENTITY_RATE,
  parseDecimalToRateMicros,
  RATE_SCALE,
  rateMicros,
  rateMicrosToDecimalString,
} from '../../../src/shared/money';

const line = (overrides: Partial<LineInput> = {}): LineInput => ({
  descripcion: 'Concepto de prueba',
  cantidadX100: 100,
  precioUnitarioCents: 10_000,
  descuentoBps: 0,
  impuestoBps: 2100,
  ...overrides,
});

describe('Tasas de cambio en micros (RateMicros, FR-29/FR-30)', () => {
  it.each([
    ['1.045', 1_045_000],
    ['0.006125', 6_125],
    ['1,0625', 1_062_500],
    ['2', 2_000_000],
    ['0.000001', 1],
    [' 0.928 ', 928_000],
  ])('parseDecimalToRateMicros("%s") → %d sin coma flotante', (input, expected) => {
    expect(parseDecimalToRateMicros(input)).toBe(expected);
  });

  it.each(['1.1234567', '0', '0.000000', '-1.2', '+1', 'abc', '', '1.2.3', '1e3'])('rechaza "%s"', (input) => {
    expect(() => parseDecimalToRateMicros(input)).toThrow(RangeError);
  });

  it('rateMicros solo acepta enteros seguros estrictamente positivos', () => {
    expect(rateMicros(1)).toBe(1);
    expect(IDENTITY_RATE).toBe(RATE_SCALE);
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => rateMicros(bad)).toThrow(RangeError);
    }
  });

  it('convierte con redondeo determinista half-away-from-zero y sin deriva flotante', () => {
    // 100 × 1,005 = 100,5 → 101 (la mitad exacta se aleja de cero).
    expect(convertCentsWithRateMicros(cents(100), rateMicros(1_005_000))).toBe(101);
    expect(convertCentsWithRateMicros(cents(-100), rateMicros(1_005_000))).toBe(-101);
    expect(convertCentsWithRateMicros(cents(100), rateMicros(1_004_999))).toBe(100);
    // 0,1 + 0,2 en flotante no es 0,3: aquí 10 céntimos × 3,0 son exactamente 30.
    expect(convertCentsWithRateMicros(cents(10), rateMicros(3_000_000))).toBe(30);
    expect(convertCentsWithRateMicros(cents(240_000), rateMicros(1_045_000))).toBe(250_800);
    expect(convertCentsWithRateMicros(cents(163_350), IDENTITY_RATE)).toBe(163_350);
  });

  it('serializa la tasa con 6 decimales canónicos', () => {
    expect(rateMicrosToDecimalString(rateMicros(1_045_000))).toBe('1.045000');
    expect(rateMicrosToDecimalString(rateMicros(6_125))).toBe('0.006125');
    expect(rateMicrosToDecimalString(rateMicros(12_000_000))).toBe('12.000000');
  });
});

describe('Cálculo de líneas al céntimo (line-calculator)', () => {
  it('cantidad fraccionaria con descuento e IVA: exactitud al céntimo en cada paso', () => {
    const calc = calculateLine(line({ cantidadX100: 150, precioUnitarioCents: 9_999, descuentoBps: 1_250, impuestoBps: 2_100 }), 1);
    // 99,99 × 1,5 = 149,985 → 149,99 (half-away).
    expect(calc.importeBrutoCents).toBe(14_999);
    // 149,99 × 12,5 % = 18,74875 → 18,75.
    expect(calc.importeDescuentoCents).toBe(1_875);
    expect(calc.baseImponibleCents).toBe(13_124);
    // 131,24 × 21 % = 27,5604 → 27,56.
    expect(calc.importeImpuestoCents).toBe(2_756);
    expect(calc.totalLineaCents).toBe(15_880);
    expect(calc.orden).toBe(1);
    expect(calc.conceptoCatalogoId).toBeNull();
  });

  it('descuento del 100 %: base 0, impuesto 0, total 0', () => {
    const calc = calculateLine(line({ cantidadX100: 300, precioUnitarioCents: 45_000, descuentoBps: 10_000 }), 1);
    expect(calc.importeBrutoCents).toBe(135_000);
    expect(calc.importeDescuentoCents).toBe(135_000);
    expect(calc.baseImponibleCents).toBe(0);
    expect(calc.importeImpuestoCents).toBe(0);
    expect(calc.totalLineaCents).toBe(0);
  });

  it('tipo 0 % (operación internacional A-09) y mezcla 21 % / 10 % / 0 %: el desglose cuadra al céntimo', () => {
    const { lineas, totals } = calculateDocument([
      line({ cantidadX100: 100, precioUnitarioCents: 10_000, impuestoBps: 2_100 }),
      line({ cantidadX100: 250, precioUnitarioCents: 3_333, impuestoBps: 1_000 }),
      line({ cantidadX100: 100, precioUnitarioCents: 5_000, impuestoBps: 0 }),
      line({ cantidadX100: 50, precioUnitarioCents: 1_001, impuestoBps: 2_100 }),
    ]);
    expect(lineas.map((l) => l.orden)).toEqual([1, 2, 3, 4]);
    // 33,33 × 2,5 = 83,325 → 83,33 ; IVA 10 % = 8,333 → 8,33.
    expect(lineas[1]).toMatchObject({ importeBrutoCents: 8_333, importeImpuestoCents: 833 });
    // 10,01 × 0,5 = 5,005 → 5,01 ; IVA 21 % = 1,0521 → 1,05.
    expect(lineas[3]).toMatchObject({ importeBrutoCents: 501, importeImpuestoCents: 105 });
    expect(totals.desgloseImpuestos.map((d) => d.impuestoBps)).toEqual([0, 1_000, 2_100]);
    expect(totals.desgloseImpuestos).toEqual([
      { impuestoBps: 0, baseImponibleCents: 5_000, importeImpuestoCents: 0 },
      { impuestoBps: 1_000, baseImponibleCents: 8_333, importeImpuestoCents: 833 },
      { impuestoBps: 2_100, baseImponibleCents: 10_501, importeImpuestoCents: 2_205 },
    ]);
    const sumBase = totals.desgloseImpuestos.reduce((acc, d) => acc + d.baseImponibleCents, 0);
    const sumTax = totals.desgloseImpuestos.reduce((acc, d) => acc + d.importeImpuestoCents, 0);
    expect(sumBase).toBe(totals.baseImponibleCents);
    expect(sumTax).toBe(totals.totalImpuestosCents);
    expect(totals).toMatchObject({ subtotalBrutoCents: 23_834, totalDescuentoCents: 0, baseImponibleCents: 23_834, totalImpuestosCents: 3_038, importeTotalCents: 26_872 });
    expect(totals.importeTotalCents).toBe(lineas.reduce((acc, l) => acc + l.totalLineaCents, 0));
  });

  it('importes grandes: el producto intermedio supera MAX_SAFE_INTEGER y se resuelve con BigInt sin perder precisión', () => {
    const calc = calculateLine(line({ cantidadX100: 100_000_000, precioUnitarioCents: 1_000_000_000, descuentoBps: 3, impuestoBps: 2_100 }), 1);
    // Producto intermedio 1e9 × 1e8 = 1e17 > 9,007e15.
    expect(1_000_000_000 * 100_000_000).toBeGreaterThan(Number.MAX_SAFE_INTEGER);
    expect(calc.importeBrutoCents).toBe(1_000_000_000_000_000);
    expect(calc.importeDescuentoCents).toBe(300_000_000_000);
    expect(calc.baseImponibleCents).toBe(999_700_000_000_000);
    expect(calc.importeImpuestoCents).toBe(209_937_000_000_000);
    expect(calc.totalLineaCents).toBe(1_209_637_000_000_000);
    expect(Number.isSafeInteger(calc.totalLineaCents)).toBe(true);
  });

  it('agrega líneas con el mismo tipo impositivo y calcula el mayor descuento de línea', () => {
    const totals = calculateDocumentTotals([
      calculateLine(line({ descuentoBps: 500 }), 1),
      calculateLine(line({ descuentoBps: 1_600 }), 2),
    ]);
    expect(totals.desgloseImpuestos).toHaveLength(1);
    expect(totals.maxDescuentoLineaBps).toBe(1_600);
    expect(totals.totalDescuentoCents).toBe(500 + 1_600);
  });

  it.each([
    [{ cantidadX100: 0 }, 'cantidad'],
    [{ cantidadX100: -100 }, 'cantidad'],
    [{ cantidadX100: 1.5 }, 'cantidad'],
    [{ precioUnitarioCents: -1 }, 'precio'],
    [{ precioUnitarioCents: 10.5 }, 'precio'],
    [{ descuentoBps: 10_001 }, 'descuento'],
    [{ impuestoBps: -1 }, 'impuesto'],
    [{ descripcion: ' ' }, 'descripción'],
  ])('rechaza líneas inválidas %o con 422', (overrides, palabra) => {
    try {
      calculateLine(line(overrides as Partial<LineInput>), 3);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(UnprocessableEntityError);
      expect((error as UnprocessableEntityError).message).toContain('Línea 3');
      expect((error as UnprocessableEntityError).message).toContain(palabra);
    }
  });
});
