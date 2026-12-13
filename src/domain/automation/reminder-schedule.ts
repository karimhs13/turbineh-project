import type { ClaveAviso } from '../../shared/communications';
import { diffDaysBusinessDate, type BusinessDate } from '../../shared/datetime';
import type { EstadoFactura, TipoFactura } from '../billing/factura-state';

/**
 * Motor puro de cadencia de recordatorios de pago (FR-10, FR-60, RB-21, RB-26).
 *
 * Cadencia normativa sobre la fecha de vencimiento particular de cada factura:
 * - Día de emisión (`fechaNegocio === fechaEmision`) → `RECORDATORIO_EMISION` (`EMISION`)
 * - `fechaVencimiento - 3` días → `RECORDATORIO_PRE_VENCIMIENTO_3D` (`D-3`)
 * - `fechaVencimiento - 1` día → `RECORDATORIO_PRE_VENCIMIENTO_1D` (`D-1`)
 * - Cada 2 días naturales tras vencimiento (`+2`, `+4`, `+6`, ...) → `RECORDATORIO_IMPAGO` (`OVERDUE_D+<n>`)
 */

export type ClaveAvisoRecordatorio = Extract<
  ClaveAviso,
  'RECORDATORIO_EMISION' | 'RECORDATORIO_PRE_VENCIMIENTO_3D' | 'RECORDATORIO_PRE_VENCIMIENTO_1D' | 'RECORDATORIO_IMPAGO'
>;

export interface ReminderInvoiceCandidate {
  readonly id: string;
  readonly estado: EstadoFactura;
  readonly tipo: TipoFactura;
  readonly fechaEmision: BusinessDate | null;
  readonly fechaVencimiento: BusinessDate;
  readonly saldoPendienteCents: number;
}

export interface ReminderRuleMatch {
  readonly claveAviso: ClaveAvisoRecordatorio;
  readonly tag: string;
  readonly diasParaVencimiento: number;
  readonly diasRetraso: number;
}

const ELIGIBLE_INVOICE_STATES: ReadonlySet<EstadoFactura> = new Set<EstadoFactura>(['EMITIDA', 'VENCIDA']);

/**
 * Comprueba si la factura es elegible para evaluación de recordatorios automáticos:
 * - Estado abierto (`EMITIDA` o `VENCIDA`)
 * - Saldo pendiente estrictamente positivo (`saldoPendienteCents > 0`)
 * - No es una factura `MIGRADA` (`RB-26`)
 */
export function isInvoiceEligibleForReminders(factura: ReminderInvoiceCandidate): boolean {
  return (
    ELIGIBLE_INVOICE_STATES.has(factura.estado) &&
    factura.tipo !== 'MIGRADA' &&
    factura.saldoPendienteCents > 0
  );
}

/**
 * Evalúa la cadencia exacta de recordatorios para una factura en una fecha de negocio dada.
 * Devuelve `null` si la factura no es elegible o si en `fechaNegocio` no corresponde enviar aviso.
 */
export function evaluateReminderRule(
  factura: ReminderInvoiceCandidate,
  fechaNegocio: BusinessDate,
): ReminderRuleMatch | null {
  if (!isInvoiceEligibleForReminders(factura)) {
    return null;
  }

  const diasParaVencimiento = diffDaysBusinessDate(fechaNegocio, factura.fechaVencimiento);

  if (factura.fechaEmision !== null && factura.fechaEmision === fechaNegocio) {
    return {
      claveAviso: 'RECORDATORIO_EMISION',
      tag: 'EMISION',
      diasParaVencimiento: Math.max(0, diasParaVencimiento),
      diasRetraso: 0,
    };
  }

  if (diasParaVencimiento === 3) {
    return {
      claveAviso: 'RECORDATORIO_PRE_VENCIMIENTO_3D',
      tag: 'D-3',
      diasParaVencimiento: 3,
      diasRetraso: 0,
    };
  }

  if (diasParaVencimiento === 1) {
    return {
      claveAviso: 'RECORDATORIO_PRE_VENCIMIENTO_1D',
      tag: 'D-1',
      diasParaVencimiento: 1,
      diasRetraso: 0,
    };
  }

  if (diasParaVencimiento < 0) {
    const diasRetraso = -diasParaVencimiento;
    if (diasRetraso >= 2 && diasRetraso % 2 === 0) {
      return {
        claveAviso: 'RECORDATORIO_IMPAGO',
        tag: `OVERDUE_D+${diasRetraso}`,
        diasParaVencimiento: 0,
        diasRetraso,
      };
    }
  }

  return null;
}
