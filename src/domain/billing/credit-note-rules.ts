import { UnprocessableEntityError } from '../../shared/errors';
import {
  basisPoints,
  cents,
  convertCentsWithRateMicros,
  multiplyCentsByRatio,
  RATE_SCALE,
  rateMicros,
  subtractCents,
  ZERO_CENTS,
  type Cents,
} from '../../shared/money';
import type { TipoRectificacion } from '../../shared/schemas/credit-notes';
import type { EstadoFactura } from './factura-state';
import { calculateDocument, calculateDocumentTotals, type CalculatedLine, type DocumentTotals, type LineInput } from './line-calculator';

/**
 * Reglas puras deterministas de `FacturaRectificativa` / Nota de Crédito (FR-87, RB-07, RB-15, RB-22, NFR-21, NFR-22).
 * Cero coma flotante: toda la aritmética usa enteros en céntimos y `BigInt` vía `src/shared/money.ts`.
 */

export const RECTIFIABLE_INVOICE_STATES: ReadonlySet<EstadoFactura> = new Set<EstadoFactura>(['EMITIDA', 'VENCIDA', 'PAGADA']);

export const CREDIT_NOTE_MESSAGES = {
  NOT_RECTIFIABLE: 'Solo se pueden rectificar facturas en estado EMITIDA, VENCIDA o PAGADA (RB-15).',
  FULLY_RECTIFIED: 'La factura original ya ha sido rectificada al 100 % y no admite nuevas rectificativas.',
  EXCEEDS_REMAINING: 'El importe de la factura rectificativa supera el remanente rectificable de la factura original.',
  EMPTY_AMOUNT: 'El importe a rectificar debe ser mayor que cero.',
  PARTIAL_LINES_REQUIRED: 'Una rectificativa parcial debe incluir al menos una línea de abono.',
  RB07_SELF_APPROVAL:
    'No puede aprobar y emitir su propia factura rectificativa porque supera el umbral de autoaprobación configurado (RB-07). Debe aprobarla otro Administrador.',
} as const;

export function isInvoiceRectifiable(estado: EstadoFactura): boolean {
  return RECTIFIABLE_INVOICE_STATES.has(estado);
}

export function assertInvoiceRectifiable(estado: EstadoFactura): void {
  if (!isInvoiceRectifiable(estado)) {
    throw new UnprocessableEntityError(CREDIT_NOTE_MESSAGES.NOT_RECTIFIABLE, {
      details: { rule: 'INVOICE_NOT_RECTIFIABLE', estado },
    });
  }
}

export function computeRemainingRectifiableCents(importeTotalOriginalCents: number, totalYaRectificadoCents: number): number {
  return Math.max(0, importeTotalOriginalCents - totalYaRectificadoCents);
}

export interface OriginalInvoiceLineSnapshot {
  orden: number;
  descripcion: string;
  cantidadX100: number;
  precioUnitarioCents: number;
  descuentoBps: number;
  impuestoBps: number;
  importeBrutoCents: number;
  importeDescuentoCents: number;
  baseImponibleCents: number;
  importeImpuestoCents: number;
  totalLineaCents: number;
}

export interface OriginalInvoiceForCreditNote {
  id: string;
  numeroFactura: string | null;
  estado: EstadoFactura;
  divisa: string;
  subtotalBrutoCents: number;
  totalDescuentoCents: number;
  baseImponibleCents: number;
  totalImpuestosCents: number;
  importeTotalCents: number;
  saldoPendienteCents: number;
  tasaCambioMicrosSnapshot: number | null;
  monedaBaseSnapshot: string | null;
  lineas: readonly OriginalInvoiceLineSnapshot[];
}

export interface CreditNoteCalculationResult {
  lineas: CalculatedLine[];
  totals: DocumentTotals;
  importeRectificacionCents: Cents;
  importeMonedaBaseCents: Cents;
  tasaCambioMicrosSnapshot: number;
  monedaBaseSnapshot: string;
}

/**
 * Convierte el importe de la rectificativa a moneda base heredando la tasa histórica congelada
 * de la factura original (`NFR-21`), redondeando con *half-away-from-zero*.
 */
export function convertCreditNoteToBaseCurrency(importeRectificacionCents: number, tasaCambioMicrosSnapshot: number | null): Cents {
  const rate = rateMicros(tasaCambioMicrosSnapshot ?? RATE_SCALE);
  return convertCentsWithRateMicros(cents(importeRectificacionCents), rate);
}

/**
 * Calcula líneas e importes exactos al céntimo para una rectificativa `TOTAL` o `PARCIAL`,
 * verificando estado rectificable y tope de remanente no rectificado.
 */
export function calculateCreditNoteDraft(input: {
  facturaOriginal: OriginalInvoiceForCreditNote;
  totalYaRectificadoCents: number;
  tipoRectificacion: TipoRectificacion;
  lineasParciales?: readonly LineInput[] | undefined;
}): CreditNoteCalculationResult {
  const { facturaOriginal, totalYaRectificadoCents, tipoRectificacion, lineasParciales } = input;
  assertInvoiceRectifiable(facturaOriginal.estado);

  const restante = computeRemainingRectifiableCents(facturaOriginal.importeTotalCents, totalYaRectificadoCents);
  if (restante <= 0) {
    throw new UnprocessableEntityError(CREDIT_NOTE_MESSAGES.FULLY_RECTIFIED, {
      details: { rule: 'INVOICE_FULLY_RECTIFIED', importeTotalCents: facturaOriginal.importeTotalCents, totalYaRectificadoCents },
    });
  }

  const tasaMicros = facturaOriginal.tasaCambioMicrosSnapshot ?? RATE_SCALE;
  const monedaBase = facturaOriginal.monedaBaseSnapshot ?? facturaOriginal.divisa;

  if (tipoRectificacion === 'TOTAL') {
    if (totalYaRectificadoCents === 0) {
      const cloned: CalculatedLine[] = facturaOriginal.lineas.map((l, idx) => ({
        orden: idx + 1,
        conceptoCatalogoId: null,
        descripcion: l.descripcion,
        cantidadX100: l.cantidadX100,
        precioUnitarioCents: cents(l.precioUnitarioCents),
        descuentoBps: basisPoints(l.descuentoBps),
        impuestoBps: basisPoints(l.impuestoBps),
        importeBrutoCents: cents(l.importeBrutoCents),
        importeDescuentoCents: cents(l.importeDescuentoCents),
        baseImponibleCents: cents(l.baseImponibleCents),
        importeImpuestoCents: cents(l.importeImpuestoCents),
        totalLineaCents: cents(l.totalLineaCents),
      }));
      const totals = calculateDocumentTotals(cloned);
      const importeRectificacionCents = totals.importeTotalCents;
      return {
        lineas: cloned,
        totals,
        importeRectificacionCents,
        importeMonedaBaseCents: convertCreditNoteToBaseCurrency(importeRectificacionCents, tasaMicros),
        tasaCambioMicrosSnapshot: tasaMicros,
        monedaBaseSnapshot: monedaBase,
      };
    }

    // Rectificación TOTAL del remanente tras rectificativas parciales previas:
    // reparto proporcional determinista en BigInt ajustando el céntimo sobre la base para que base + impuesto === restante.
    const restanteCents = cents(restante);
    let taxCents = multiplyCentsByRatio(restanteCents, facturaOriginal.totalImpuestosCents, facturaOriginal.importeTotalCents);
    let baseCents = subtractCents(restanteCents, taxCents);
    if (baseCents <= 0) {
      baseCents = restanteCents;
      taxCents = ZERO_CENTS;
    }

    const effectiveTaxBps =
      taxCents === 0
        ? 0
        : Math.min(10_000, Math.max(0, Number((BigInt(taxCents) * 10_000n + BigInt(baseCents) / 2n) / BigInt(baseCents))));

    const refLabel = facturaOriginal.numeroFactura ?? facturaOriginal.id;
    const singleLine: CalculatedLine = {
      orden: 1,
      conceptoCatalogoId: null,
      descripcion: `Rectificación total del remanente de la factura ${refLabel}`,
      cantidadX100: 100,
      precioUnitarioCents: baseCents,
      descuentoBps: basisPoints(0),
      impuestoBps: basisPoints(effectiveTaxBps),
      importeBrutoCents: baseCents,
      importeDescuentoCents: ZERO_CENTS,
      baseImponibleCents: baseCents,
      importeImpuestoCents: taxCents,
      totalLineaCents: restanteCents,
    };

    const totals = calculateDocumentTotals([singleLine]);
    return {
      lineas: [singleLine],
      totals,
      importeRectificacionCents: restanteCents,
      importeMonedaBaseCents: convertCreditNoteToBaseCurrency(restanteCents, tasaMicros),
      tasaCambioMicrosSnapshot: tasaMicros,
      monedaBaseSnapshot: monedaBase,
    };
  }

  // Modo PARCIAL
  if (!lineasParciales || lineasParciales.length === 0) {
    throw new UnprocessableEntityError(CREDIT_NOTE_MESSAGES.PARTIAL_LINES_REQUIRED, {
      details: { rule: 'PARTIAL_LINES_REQUIRED' },
    });
  }

  const { lineas, totals } = calculateDocument(lineasParciales);
  if (totals.importeTotalCents <= 0 || totals.baseImponibleCents <= 0) {
    throw new UnprocessableEntityError(CREDIT_NOTE_MESSAGES.EMPTY_AMOUNT, {
      details: { rule: 'CREDIT_NOTE_EMPTY' },
    });
  }
  if (totals.importeTotalCents > restante) {
    throw new UnprocessableEntityError(CREDIT_NOTE_MESSAGES.EXCEEDS_REMAINING, {
      details: {
        rule: 'CREDIT_NOTE_EXCEEDS_REMAINING',
        importeSolicitadoCents: totals.importeTotalCents,
        importeRectificableRestanteCents: restante,
      },
    });
  }

  return {
    lineas,
    totals,
    importeRectificacionCents: totals.importeTotalCents,
    importeMonedaBaseCents: convertCreditNoteToBaseCurrency(totals.importeTotalCents, tasaMicros),
    tasaCambioMicrosSnapshot: tasaMicros,
    monedaBaseSnapshot: monedaBase,
  };
}

export interface CreditNoteBalanceImpactInput {
  estadoFacturaOriginal: EstadoFactura;
  importeTotalOriginalCents: number;
  saldoPendienteActualCents: number;
  totalYaRectificadoCents: number;
  importeRectificacionCents: number;
}

export interface CreditNoteBalanceImpact {
  saldoFacturaAntesCents: number;
  saldoFacturaDespuesCents: number;
  saldoFavorClienteCents: number;
  totalRectificadoFinalCents: number;
  transicionaARectificada: boolean;
}

/**
 * Calcula el impacto contable exacto al emitir una rectificativa (FR-87, RB-15, RB-22):
 * - Reduce `saldoPendienteCents` hasta `0` (nunca negativo);
 * - Si la rectificativa supera el saldo pendiente (p. ej. factura `PAGADA` con saldo `0`), genera `saldoFavorClienteCents`;
 * - Transiciona a `RECTIFICADA` únicamente cuando el acumulado rectificado alcanza el 100 % de la factura original;
 * - Jamás marca una factura como `PAGADA` por efecto de una rectificativa.
 */
export function calculateCreditNoteBalanceImpact(input: CreditNoteBalanceImpactInput): CreditNoteBalanceImpact {
  assertInvoiceRectifiable(input.estadoFacturaOriginal);
  const restante = computeRemainingRectifiableCents(input.importeTotalOriginalCents, input.totalYaRectificadoCents);
  if (restante <= 0) {
    throw new UnprocessableEntityError(CREDIT_NOTE_MESSAGES.FULLY_RECTIFIED, {
      details: { rule: 'INVOICE_FULLY_RECTIFIED' },
    });
  }
  if (input.importeRectificacionCents <= 0) {
    throw new UnprocessableEntityError(CREDIT_NOTE_MESSAGES.EMPTY_AMOUNT, {
      details: { rule: 'CREDIT_NOTE_EMPTY' },
    });
  }
  if (input.importeRectificacionCents > restante) {
    throw new UnprocessableEntityError(CREDIT_NOTE_MESSAGES.EXCEEDS_REMAINING, {
      details: {
        rule: 'CREDIT_NOTE_EXCEEDS_REMAINING',
        importeRectificacionCents: input.importeRectificacionCents,
        importeRectificableRestanteCents: restante,
      },
    });
  }

  const saldoFacturaAntesCents = input.saldoPendienteActualCents;
  const saldoFacturaDespuesCents = Math.max(0, saldoFacturaAntesCents - input.importeRectificacionCents);
  const saldoFavorClienteCents = Math.max(0, input.importeRectificacionCents - saldoFacturaAntesCents);
  const totalRectificadoFinalCents = input.totalYaRectificadoCents + input.importeRectificacionCents;
  const transicionaARectificada = totalRectificadoFinalCents === input.importeTotalOriginalCents;

  return {
    saldoFacturaAntesCents,
    saldoFacturaDespuesCents: transicionaARectificada ? 0 : saldoFacturaDespuesCents,
    saldoFavorClienteCents,
    totalRectificadoFinalCents,
    transicionaARectificada,
  };
}

export interface CreditNoteApprovalFacts {
  solicitadoPorUsuarioId: string;
  importeMonedaBaseCents: number;
}

/**
 * Regla anti-autoaprobación `RB-07` para rectificativas:
 * El solicitante no puede aprobar y emitir su propia rectificativa si `importeMonedaBaseCents > umbralAutoaprobacionCents`.
 */
export function isForbiddenCreditNoteSelfApproval(
  facts: CreditNoteApprovalFacts,
  aprobadorId: string,
  umbralAutoaprobacionCents: number,
): boolean {
  return facts.solicitadoPorUsuarioId === aprobadorId && facts.importeMonedaBaseCents > umbralAutoaprobacionCents;
}
