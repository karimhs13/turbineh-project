import { parseBusinessDate, type BusinessDate } from '../../shared/datetime';
import type { OrigenPago } from '../../shared/payments';

/**
 * Patrón **Adapter** (contrato de dominio) — `IPaymentEventSource<TRaw>` (`FR-63`, `NFR-50`, `A-14`).
 *
 * Desacopla el motor de conciliación del formato heterogéneo de cada fuente de cobro
 * (transferencias bancarias SEPA/internacionales, pasarela de pagos simulada, etc.).
 */

export interface NormalizedPaymentEvent {
  readonly origenPago: OrigenPago;
  readonly referenciaTransaccion: string;
  readonly referenciaFacturaRecibida: string | null;
  readonly concepto: string;
  readonly ordenanteNombre: string | null;
  readonly ordenanteIdFiscal: string | null;
  readonly fechaCobro: BusinessDate;
  readonly importeCents: number;
  readonly divisa: string;
  readonly payloadOrigen: Record<string, unknown>;
}

export interface IPaymentEventSource<TRaw> {
  readonly origenPago: OrigenPago;
  adapt(raw: TRaw): NormalizedPaymentEvent;
}

const INVOICE_NUMBER_PATTERN = /[A-Z]{2,6}-\d{4}-\d{4,8}/i;

/**
 * Extrae de forma determinista el primer número de factura con formato estándar (`PREFIJO-AAAA-NNNNNN`)
 * desde un texto libre (p. ej. el concepto bancario o la descripción de pasarela).
 */
export function extractInvoiceNumberFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = INVOICE_NUMBER_PATTERN.exec(text);
  return match ? match[0].toUpperCase() : null;
}

/** Normaliza un identificador fiscal a caracteres alfanuméricos en mayúsculas para cotejo determinista. */
export function normalizeTaxId(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

/** Limpia un texto opcional devolviendo `null` si está vacío tras recortar espacios. */
export function cleanOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Convierte una fecha contable `YYYY-MM-DD` o un instante ISO-8601 con zona horaria (`Z` o `±HH:MM`)
 * a `BusinessDate` en UTC sin depender de la zona horaria local del runtime (`NFR-50`).
 */
export function parseSettledAtToUtcBusinessDate(value: string): BusinessDate {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return parseBusinessDate(trimmed);
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Fecha de liquidación inválida: "${value}".`);
  }
  return parseBusinessDate(date.toISOString().slice(0, 10));
}
