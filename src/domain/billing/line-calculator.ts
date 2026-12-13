import { UnprocessableEntityError } from '../../shared/errors';
import {
  addCents,
  applyBasisPoints,
  basisPoints,
  calculateLineTotal,
  cents,
  subtractCents,
  ZERO_CENTS,
  type BasisPoints,
  type Cents,
} from '../../shared/money';

/**
 * Motor de cálculo al céntimo de líneas y totales de documento (FR-05, NFR-22, Invariante #1).
 * Aritmética 100 % entera: cantidades ×100, importes en céntimos y porcentajes en puntos básicos,
 * con productos intermedios en `BigInt` y redondeo *half-away-from-zero* (vía `src/shared/money.ts`).
 */

export interface LineInput {
  conceptoCatalogoId?: string | null | undefined;
  descripcion: string;
  /** Cantidad con hasta 2 decimales como entero ×100 (1,50 uds = 150). */
  cantidadX100: number;
  precioUnitarioCents: number;
  descuentoBps: number;
  impuestoBps: number;
}

export interface CalculatedLine {
  orden: number;
  conceptoCatalogoId: string | null;
  descripcion: string;
  cantidadX100: number;
  precioUnitarioCents: Cents;
  descuentoBps: BasisPoints;
  impuestoBps: BasisPoints;
  importeBrutoCents: Cents;
  importeDescuentoCents: Cents;
  baseImponibleCents: Cents;
  importeImpuestoCents: Cents;
  totalLineaCents: Cents;
}

export interface TaxBreakdownEntry {
  impuestoBps: BasisPoints;
  baseImponibleCents: Cents;
  importeImpuestoCents: Cents;
}

export interface DocumentTotals {
  subtotalBrutoCents: Cents;
  totalDescuentoCents: Cents;
  baseImponibleCents: Cents;
  totalImpuestosCents: Cents;
  importeTotalCents: Cents;
  /** Agrupado por tipo impositivo, ordenado ascendentemente por `impuestoBps`. */
  desgloseImpuestos: TaxBreakdownEntry[];
  /** Mayor descuento aplicado en una línea (para FR-49 / RB-16). */
  maxDescuentoLineaBps: BasisPoints;
}

function invalidLine(orden: number, message: string): UnprocessableEntityError {
  return new UnprocessableEntityError(`Línea ${orden}: ${message}`, { details: { rule: 'LINEA_INVALIDA', orden } });
}

function assertBps(value: number, orden: number, label: string): BasisPoints {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10_000) {
    throw invalidLine(orden, `${label} debe estar entre 0 % y 100 % (0..10000 puntos básicos).`);
  }
  return basisPoints(value);
}

/** Cálculo exacto de una línea: bruto → descuento → base imponible → impuesto → total. */
export function calculateLine(input: LineInput, orden: number): CalculatedLine {
  if (!Number.isSafeInteger(input.cantidadX100) || input.cantidadX100 <= 0) {
    throw invalidLine(orden, 'la cantidad debe ser mayor que cero (máximo 2 decimales).');
  }
  if (!Number.isSafeInteger(input.precioUnitarioCents) || input.precioUnitarioCents < 0) {
    throw invalidLine(orden, 'el precio unitario no puede ser negativo.');
  }
  const descripcion = input.descripcion.trim();
  if (descripcion.length < 2) {
    throw invalidLine(orden, 'la descripción de la línea es obligatoria.');
  }
  const descuentoBps = assertBps(input.descuentoBps, orden, 'el descuento');
  const impuestoBps = assertBps(input.impuestoBps, orden, 'el impuesto');
  const precioUnitarioCents = cents(input.precioUnitarioCents);

  const importeBrutoCents = calculateLineTotal(precioUnitarioCents, input.cantidadX100);
  const importeDescuentoCents = applyBasisPoints(importeBrutoCents, descuentoBps);
  const baseImponibleCents = subtractCents(importeBrutoCents, importeDescuentoCents);
  const importeImpuestoCents = applyBasisPoints(baseImponibleCents, impuestoBps);
  const totalLineaCents = addCents(baseImponibleCents, importeImpuestoCents);

  return {
    orden,
    conceptoCatalogoId: input.conceptoCatalogoId ?? null,
    descripcion,
    cantidadX100: input.cantidadX100,
    precioUnitarioCents,
    descuentoBps,
    impuestoBps,
    importeBrutoCents,
    importeDescuentoCents,
    baseImponibleCents,
    importeImpuestoCents,
    totalLineaCents,
  };
}

/** Totales exactos del documento como suma de líneas + desglose por tipo impositivo. */
export function calculateDocumentTotals(lines: readonly CalculatedLine[]): DocumentTotals {
  let subtotalBrutoCents = ZERO_CENTS;
  let totalDescuentoCents = ZERO_CENTS;
  let baseImponibleCents = ZERO_CENTS;
  let totalImpuestosCents = ZERO_CENTS;
  let maxDescuento = 0;
  const porTipo = new Map<number, { base: Cents; impuesto: Cents }>();

  for (const line of lines) {
    subtotalBrutoCents = addCents(subtotalBrutoCents, line.importeBrutoCents);
    totalDescuentoCents = addCents(totalDescuentoCents, line.importeDescuentoCents);
    baseImponibleCents = addCents(baseImponibleCents, line.baseImponibleCents);
    totalImpuestosCents = addCents(totalImpuestosCents, line.importeImpuestoCents);
    maxDescuento = Math.max(maxDescuento, line.descuentoBps);
    const current = porTipo.get(line.impuestoBps) ?? { base: ZERO_CENTS, impuesto: ZERO_CENTS };
    porTipo.set(line.impuestoBps, {
      base: addCents(current.base, line.baseImponibleCents),
      impuesto: addCents(current.impuesto, line.importeImpuestoCents),
    });
  }

  const desgloseImpuestos = [...porTipo.entries()]
    .sort(([a], [b]) => a - b)
    .map(([impuestoBps, { base, impuesto }]) => ({
      impuestoBps: basisPoints(impuestoBps),
      baseImponibleCents: base,
      importeImpuestoCents: impuesto,
    }));

  return {
    subtotalBrutoCents,
    totalDescuentoCents,
    baseImponibleCents,
    totalImpuestosCents,
    importeTotalCents: addCents(baseImponibleCents, totalImpuestosCents),
    desgloseImpuestos,
    maxDescuentoLineaBps: basisPoints(maxDescuento),
  };
}

/** Calcula todas las líneas (orden 1..n) y los totales del documento. */
export function calculateDocument(inputs: readonly LineInput[]): { lineas: CalculatedLine[]; totals: DocumentTotals } {
  const lineas = inputs.map((input, index) => calculateLine(input, index + 1));
  return { lineas, totals: calculateDocumentTotals(lineas) };
}
