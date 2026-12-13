import type { TipoProcesoBatch } from '../../shared/batch';
import { daysInMonth, parseBusinessDate, type BusinessDate } from '../../shared/datetime';

/**
 * Generadores puros y deterministas de claves de idempotencia y periodos de facturación (NFR-05, NFR-47, Q-05).
 * Sin estado ni efectos secundarios: el mismo proceso y fecha producen siempre exactamente la misma clave.
 */

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Extrae el periodo `YYYY-MM` de una fecha de negocio validada. */
export function extractYearMonth(fechaNegocio: BusinessDate): string {
  const valid = parseBusinessDate(fechaNegocio);
  return valid.slice(0, 7);
}

/** Devuelve el primer día del mes (`YYYY-MM-01`) para la fecha de negocio dada. */
export function toBillingPeriodStart(fechaNegocio: BusinessDate): BusinessDate {
  const yearMonth = extractYearMonth(fechaNegocio);
  return parseBusinessDate(`${yearMonth}-01`);
}

/** Devuelve el último día natural del mes (`YYYY-MM-DD`) para un periodo `YYYY-MM`. */
export function toBillingPeriodEnd(yearMonth: string): BusinessDate {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) {
    throw new RangeError(`Periodo objetivo inválido: "${yearMonth}". Formato esperado YYYY-MM.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = daysInMonth(year, month);
  return parseBusinessDate(`${year}-${pad2(month)}-${pad2(lastDay)}`);
}

/** Clave de idempotencia determinista para una `TareaBatch`. */
export function buildTaskIdempotencyKey(tipoProceso: TipoProcesoBatch, fechaNegocio: BusinessDate): string {
  const valid = parseBusinessDate(fechaNegocio);
  switch (tipoProceso) {
    case 'RECURRING_BILLING':
      return `RECURRING_BILLING:${extractYearMonth(valid)}`;
    case 'PAYMENT_REMINDERS':
      return `PAYMENT_REMINDERS:${valid}`;
    case 'DAILY_MAINTENANCE':
      return `DAILY_MAINTENANCE:${valid}`;
    default: {
      const exhaustive: never = tipoProceso;
      throw new RangeError(`Tipo de proceso batch desconocido: ${String(exhaustive)}`);
    }
  }
}

/** Clave de elemento para la facturación mensual de una suscripción en un periodo `YYYY-MM`. */
export function buildRecurringInvoiceItemKey(suscripcionId: string, yearMonth: string): string {
  return `SUB:${suscripcionId}:${yearMonth}`;
}

/** Clave de elemento para la evaluación de un recordatorio de pago en una factura. */
export function buildReminderItemKey(facturaId: string, tag: string): string {
  return `REMINDER:${facturaId}:${tag}`;
}

/** Clave de elemento para el despacho de un envío aplazado por festivo. */
export function buildDeferredDeliveryItemKey(registroEnvioId: string): string {
  return `DEFERRED:${registroEnvioId}`;
}

/**
 * Clave de idempotencia en `registros_envio` para recordatorios de pago (NFR-05).
 * Garantiza que un contacto nunca reciba dos veces el mismo hito de recordatorio para una factura.
 */
export function buildReminderDeliveryIdempotencyKey(
  facturaId: string,
  personaContactoId: string,
  tag: string,
): string {
  return `REMINDER:${facturaId}:${personaContactoId}:${tag}`;
}

/** Clave de idempotencia en `registros_envio` para el envío automático de una factura recurrente. */
export function buildRecurringDeliveryIdempotencyKey(facturaId: string, personaContactoId: string): string {
  return `RECURRING_INVOICE:${facturaId}:${personaContactoId}`;
}

/** Clave de elemento para marcar una factura como vencida en `MantenimientoDiarioBatch`. */
export function buildMaintenanceOverdueItemKey(facturaId: string): string {
  return `OVERDUE:${facturaId}`;
}

/** Clave de elemento para aviso de reactivación prevista de suscripción pausada (`FR-54`). */
export function buildMaintenanceReactivationItemKey(suscripcionId: string): string {
  return `REACTIVATION:${suscripcionId}`;
}

/** Clave de elemento para expiración automática de delegación temporal (`FR-73`). */
export function buildMaintenanceDelegationItemKey(delegacionId: string): string {
  return `DELEGATION:${delegacionId}`;
}
