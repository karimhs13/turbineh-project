import { UnprocessableEntityError } from '../../shared/errors';
import { cents, convertCentsWithRateMicros, RATE_SCALE, rateMicros, type Cents } from '../../shared/money';
import type { EstadoFactura } from '../billing/factura-state';

/**
 * Reglas puras para `ExpedienteIncobrable` (`FR-62`, `RB-07`, `RB-22`, `Q-07`).
 */

export const BAD_DEBT_ELIGIBLE_STATES: ReadonlySet<EstadoFactura> = new Set<EstadoFactura>(['EMITIDA', 'VENCIDA']);

export const BAD_DEBT_MESSAGES = {
  INVOICE_NOT_ELIGIBLE:
    'Solo se puede declarar como deuda incobrable una factura en estado EMITIDA o VENCIDA con saldo pendiente positivo (FR-62, RB-22).',
  RB07_SELF_APPROVAL:
    'No puede aprobar su propio expediente de deuda incobrable porque el importe en moneda base supera el umbral de autoaprobación configurado (RB-07). Debe aprobarlo otro Administrador.',
  CASE_NOT_PENDING: 'Solo se pueden aprobar o rechazar expedientes de deuda incobrable en estado PENDIENTE.',
} as const;

export function isInvoiceEligibleForBadDebt(estado: EstadoFactura, saldoPendienteCents: number): boolean {
  return BAD_DEBT_ELIGIBLE_STATES.has(estado) && Number.isSafeInteger(saldoPendienteCents) && saldoPendienteCents > 0;
}

export function assertInvoiceEligibleForBadDebt(estado: EstadoFactura, saldoPendienteCents: number): void {
  if (!isInvoiceEligibleForBadDebt(estado, saldoPendienteCents)) {
    throw new UnprocessableEntityError(BAD_DEBT_MESSAGES.INVOICE_NOT_ELIGIBLE, {
      details: { rule: 'INVOICE_NOT_ELIGIBLE_FOR_BAD_DEBT', estado, saldoPendienteCents },
    });
  }
}

/**
 * Convierte el saldo pendiente incobrable a moneda base usando la tasa histórica congelada de la factura (`NFR-21`).
 */
export function convertBadDebtToBaseCurrency(saldoPendienteCents: number, tasaCambioMicrosSnapshot: number | null): Cents {
  const rate = rateMicros(tasaCambioMicrosSnapshot ?? RATE_SCALE);
  return convertCentsWithRateMicros(cents(saldoPendienteCents), rate);
}

export interface BadDebtApprovalFacts {
  readonly solicitadoPorUsuarioId: string;
  readonly importeMonedaBaseCents: number;
}

/**
 * Regla anti-autoaprobación `RB-07` para `ExpedienteIncobrable`:
 * Prohíbe que el mismo usuario apruebe su propia solicitud cuando `importeMonedaBaseCents > umbralAutoaprobacionCents`.
 */
export function isForbiddenBadDebtSelfApproval(
  facts: BadDebtApprovalFacts,
  aprobadorId: string,
  umbralAutoaprobacionCents: number,
): boolean {
  return facts.solicitadoPorUsuarioId === aprobadorId && facts.importeMonedaBaseCents > umbralAutoaprobacionCents;
}
