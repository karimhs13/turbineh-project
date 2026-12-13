import { basisPoints, cents, type BasisPoints, type Cents } from '../../shared/money';

/**
 * Reglas deterministas de aprobación previa a la emisión (FR-49, RB-16) y anti-autoaprobación (RB-07).
 * No consultan nada: reciben los importes ya calculados y los umbrales de `ConfiguracionEmisor`.
 */

export interface ApprovalThresholds {
  /** Importe en moneda base por encima del cual se exige aprobación (500_000 = 5.000,00 €). */
  umbralAprobacionImporteCents: Cents;
  /** Descuento (línea o total) por encima del cual se exige aprobación (1500 = 15,00 %). */
  umbralAprobacionDescuentoBps: BasisPoints;
  /** Importe por encima del cual el solicitante no puede aprobar su propia factura (50_000 = 500,00 €). */
  umbralAutoaprobacionCents: Cents;
}

export const DEFAULT_APPROVAL_THRESHOLDS: ApprovalThresholds = {
  umbralAprobacionImporteCents: cents(500_000),
  umbralAprobacionDescuentoBps: basisPoints(1_500),
  umbralAutoaprobacionCents: cents(50_000),
};

export type ApprovalReasonCode = 'IMPORTE_ELEVADO' | 'DESCUENTO_EXTRAORDINARIO' | 'VENCIMIENTO_PERSONALIZADO';

export const APPROVAL_REASON_MESSAGES: Readonly<Record<ApprovalReasonCode, string>> = {
  IMPORTE_ELEVADO: 'Importe elevado: el total en moneda base supera el umbral de aprobación (FR-49).',
  DESCUENTO_EXTRAORDINARIO: 'Descuento extraordinario: supera el porcentaje máximo sin aprobación (FR-49, RB-16).',
  VENCIMIENTO_PERSONALIZADO: 'Fecha de vencimiento modificada manualmente respecto al plazo pactado con el cliente (RB-21).',
};

export const RB07_INVOICE_MESSAGE =
  'No puede aprobar su propia factura porque supera el umbral configurado (RB-07). Debe aprobarla otro Administrador.';

export interface DiscountFacts {
  subtotalBrutoCents: number;
  totalDescuentoCents: number;
  maxDescuentoLineaBps: number;
}

export interface ApprovalInput extends DiscountFacts {
  /** `null` si es multidivisa sin tasa disponible (no dispara por importe). */
  importeTotalMonedaBaseCents: number | null;
  fechaVencimientoPersonalizada: boolean;
}

export interface ApprovalRequirement {
  requiereAprobacion: boolean;
  codigos: ApprovalReasonCode[];
  motivos: string[];
}

/**
 * Descuento extraordinario: alguna línea supera el umbral o el descuento total supera el umbral
 * sobre el bruto (`totalDescuento × 10000 > bruto × umbral`, exacto con BigInt).
 */
export function hasExtraordinaryDiscount(facts: DiscountFacts, umbralBps: number): boolean {
  if (facts.maxDescuentoLineaBps > umbralBps) return true;
  return BigInt(facts.totalDescuentoCents) * 10_000n > BigInt(facts.subtotalBrutoCents) * BigInt(umbralBps);
}

/** FR-49 / RB-16: requiere aprobación si se cumple al menos uno de los 3 disparadores. */
export function evaluateInvoiceApprovalRequirement(input: ApprovalInput, thresholds: ApprovalThresholds): ApprovalRequirement {
  const codigos: ApprovalReasonCode[] = [];
  if (input.importeTotalMonedaBaseCents !== null && input.importeTotalMonedaBaseCents > thresholds.umbralAprobacionImporteCents) {
    codigos.push('IMPORTE_ELEVADO');
  }
  if (hasExtraordinaryDiscount(input, thresholds.umbralAprobacionDescuentoBps)) {
    codigos.push('DESCUENTO_EXTRAORDINARIO');
  }
  if (input.fechaVencimientoPersonalizada) {
    codigos.push('VENCIMIENTO_PERSONALIZADO');
  }
  return { requiereAprobacion: codigos.length > 0, codigos, motivos: codigos.map((c) => APPROVAL_REASON_MESSAGES[c]) };
}

export interface InvoiceApprovalFacts extends DiscountFacts {
  solicitadoPorUsuarioId: string | null;
  importeTotalCents: number;
  importeTotalMonedaBaseCents: number | null;
}

/**
 * RB-07: el aprobador no puede ser el solicitante si el importe (en moneda base, o en divisa original
 * si no hay conversión) supera el umbral de autoaprobación o existe un descuento extraordinario.
 */
export function isForbiddenInvoiceSelfApproval(facts: InvoiceApprovalFacts, aprobadorId: string, thresholds: ApprovalThresholds): boolean {
  if (facts.solicitadoPorUsuarioId === null || facts.solicitadoPorUsuarioId !== aprobadorId) return false;
  const importe = facts.importeTotalMonedaBaseCents ?? facts.importeTotalCents;
  if (importe > thresholds.umbralAutoaprobacionCents) return true;
  return hasExtraordinaryDiscount(facts, thresholds.umbralAprobacionDescuentoBps);
}
