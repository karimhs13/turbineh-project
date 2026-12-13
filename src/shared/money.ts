/**
 * Aritmética financiera de precisión fija (Invariante #1 de AGENTS.md / NFR-22).
 *
 * - Todos los importes se representan como **céntimos enteros** (`Cents`).
 * - Todos los porcentajes se representan como **puntos básicos** (`BasisPoints`, 2100 = 21,00 %).
 * - Ningún cálculo usa coma flotante: los productos intermedios se resuelven con `BigInt`
 *   y el redondeo es determinista *half-away-from-zero*.
 * - Compartido por cliente (presentación) y servidor (cálculo y persistencia).
 */

export type Cents = number & { readonly __brand: 'Cents' };
export type BasisPoints = number & { readonly __brand: 'BasisPoints' };

const CENTS_ERROR = 'El importe en céntimos debe ser un entero seguro.';
const BPS_ERROR = 'Los puntos básicos deben ser un entero seguro.';
const OVERFLOW_ERROR = 'El resultado de la operación monetaria excede el rango entero seguro.';

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);

/** Construye un importe en céntimos validando que sea un entero seguro (rechaza decimales, NaN, ±Infinity). */
export function cents(value: number): Cents {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(CENTS_ERROR);
  }
  // Normaliza -0 a 0 para evitar artefactos en comparaciones con Object.is y serialización.
  return (value === 0 ? 0 : value) as Cents;
}

/** Construye un porcentaje en puntos básicos validando que sea un entero seguro. */
export function basisPoints(value: number): BasisPoints {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(BPS_ERROR);
  }
  return (value === 0 ? 0 : value) as BasisPoints;
}

export const ZERO_CENTS: Cents = cents(0);

/** Convierte un `bigint` ya calculado a `Cents` comprobando el rango seguro. */
function bigintToCents(value: bigint): Cents {
  if (value > MAX_SAFE || value < MIN_SAFE) {
    throw new RangeError(OVERFLOW_ERROR);
  }
  return cents(Number(value));
}

/** Formato aceptado: `-` opcional, dígitos enteros y hasta 2 decimales separados por `.` o `,`. */
const DECIMAL_PATTERN = /^(-)?(\d+)(?:[.,](\d{1,2}))?$/;

/**
 * Parsea un importe decimal textual a céntimos **sin coma flotante** (solo cadenas y `BigInt`).
 *
 * Acepta: `"0"`, `"125"`, `"125.5"`, `"125.50"`, `"125,50"`, `"-0.05"`.
 * Rechaza: cadenas vacías, espacios, letras, signo `+`, separadores de miles (`"1.234,56"`),
 * más de 2 decimales (`"10.125"`) o múltiples separadores (`"12.3.4"`).
 */
export function parseDecimalToCents(input: string): Cents {
  const match = DECIMAL_PATTERN.exec(input);
  if (!match) {
    throw new RangeError(
      `Importe decimal inválido: "${input}". Use dígitos con hasta 2 decimales separados por "." o ",".`,
    );
  }
  const [, sign, integerPart = '0', fractionPart = ''] = match;
  const fraction = fractionPart.padEnd(2, '0');
  const magnitude = BigInt(integerPart) * 100n + BigInt(fraction);
  return bigintToCents(sign === '-' ? -magnitude : magnitude);
}

/** Suma exacta de importes, verificando el rango entero seguro en cada paso. */
export function addCents(...values: readonly Cents[]): Cents {
  let total = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(CENTS_ERROR);
    }
    total += value;
    if (!Number.isSafeInteger(total)) {
      throw new RangeError(OVERFLOW_ERROR);
    }
  }
  return cents(total);
}

/** Resta exacta `a - b`, verificando el rango entero seguro. */
export function subtractCents(a: Cents, b: Cents): Cents {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) {
    throw new RangeError(CENTS_ERROR);
  }
  const result = a - b;
  if (!Number.isSafeInteger(result)) {
    throw new RangeError(OVERFLOW_ERROR);
  }
  return cents(result);
}

/** Cambia el signo de un importe evitando producir `-0`. */
export function negateCents(a: Cents): Cents {
  return cents(a === 0 ? 0 : -a);
}

/**
 * Calcula `amount × numerator / denominator` con `BigInt` y redondeo *half-away-from-zero*
 * (la mitad exacta se aleja de cero: +0,5 → +1 y −0,5 → −1).
 *
 * El producto intermedio puede superar `Number.MAX_SAFE_INTEGER` sin perder precisión;
 * solo se exige que el resultado final quepa en un entero seguro.
 */
export function multiplyCentsByRatio(amount: Cents, numerator: number, denominator: number): Cents {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError(CENTS_ERROR);
  }
  if (!Number.isSafeInteger(numerator)) {
    throw new RangeError('El numerador de la proporción debe ser un entero seguro.');
  }
  if (!Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new RangeError('El denominador de la proporción debe ser un entero seguro mayor que cero.');
  }

  const product = BigInt(amount) * BigInt(numerator);
  const negative = product < 0n;
  const absNum = negative ? -product : product;
  const den = BigInt(denominator);

  let quotient = absNum / den;
  const remainder = absNum % den;
  if (remainder * 2n >= den) {
    quotient += 1n;
  }
  return bigintToCents(negative ? -quotient : quotient);
}

/** Aplica un porcentaje en puntos básicos (p. ej. IVA 21 % = 2100 bps) con redondeo determinista. */
export function applyBasisPoints(amount: Cents, bps: BasisPoints): Cents {
  return multiplyCentsByRatio(amount, bps, 10_000);
}

/**
 * Total de línea para cantidades con hasta 2 decimales representadas como enteros ×100
 * (p. ej. 1,5 unidades = `150`).
 */
export function calculateLineTotal(unitPriceCents: Cents, quantityTimes100: number): Cents {
  return multiplyCentsByRatio(unitPriceCents, quantityTimes100, 100);
}

/** Serializa céntimos a cadena decimal canónica con 2 decimales: `"0.00"`, `"125.50"`, `"-0.05"`. */
export function centsToDecimalString(amount: Cents): string {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError(CENTS_ERROR);
  }
  const value = BigInt(amount);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const units = abs / 100n;
  const fraction = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${units.toString()}.${fraction}`;
}

/**
 * Formatea un importe para **presentación visual** (nunca para cálculos).
 * Ejemplo: `formatMoney(cents(12550))` → `"125,50 €"`.
 */
export function formatMoney(amount: Cents, currency = 'EUR', locale = 'es-ES'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(
    Number(centsToDecimalString(amount)),
  );
}

/* ------------------------------------------------------------------------------------------------
 * Tasas de cambio en micros (FR-29, FR-30, NFR-21, A-04): escala fija 1_000_000, sin coma flotante.
 * `1045000` = 1,045000 unidades de la divisa destino por cada unidad de la divisa origen.
 * ---------------------------------------------------------------------------------------------- */

export type RateMicros = number & { readonly __brand: 'RateMicros' };

/** Escala de las tasas de cambio: 1 unidad = 1_000_000 micros. */
export const RATE_SCALE = 1_000_000;

const RATE_ERROR = 'La tasa de cambio en micros debe ser un entero seguro mayor que cero.';
const RATE_DECIMAL_PATTERN = /^(\d+)(?:[.,](\d{1,6}))?$/;

/** Construye una tasa en micros validando que sea un entero seguro estrictamente positivo. */
export function rateMicros(value: number): RateMicros {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(RATE_ERROR);
  }
  return value as RateMicros;
}

/** Tasa identidad (misma divisa): 1,000000. */
export const IDENTITY_RATE: RateMicros = rateMicros(RATE_SCALE);

/**
 * Parsea una tasa decimal textual (`"1.045"`, `"0,006125"`) a micros **sin coma flotante**.
 * Acepta hasta 6 decimales separados por `.` o `,`; rechaza signos, más de 6 decimales y valores `<= 0`.
 */
export function parseDecimalToRateMicros(input: string): RateMicros {
  const match = RATE_DECIMAL_PATTERN.exec(input.trim());
  if (!match) {
    throw new RangeError(`Tasa de cambio inválida: "${input}". Use un número positivo con hasta 6 decimales (p. ej. 1,045000).`);
  }
  const [, integerPart = '0', fractionPart = ''] = match;
  const micros = BigInt(integerPart) * BigInt(RATE_SCALE) + BigInt(fractionPart.padEnd(6, '0'));
  if (micros <= 0n) {
    throw new RangeError('La tasa de cambio debe ser mayor que cero.');
  }
  if (micros > MAX_SAFE) {
    throw new RangeError('La tasa de cambio excede el rango entero seguro.');
  }
  return rateMicros(Number(micros));
}

/** Convierte un importe a la divisa destino: `amount × rate / 1_000_000` con BigInt y redondeo half-away-from-zero. */
export function convertCentsWithRateMicros(amount: Cents, rate: RateMicros): Cents {
  return multiplyCentsByRatio(amount, rateMicros(rate), RATE_SCALE);
}

/** Serializa una tasa en micros a su representación decimal canónica con 6 decimales: `"1.045000"`. */
export function rateMicrosToDecimalString(rate: RateMicros): string {
  const value = BigInt(rateMicros(rate));
  const units = value / BigInt(RATE_SCALE);
  const fraction = (value % BigInt(RATE_SCALE)).toString().padStart(6, '0');
  return `${units.toString()}.${fraction}`;
}
