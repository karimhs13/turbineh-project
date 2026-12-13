import { ValidationError } from '../../shared/errors';

/**
 * Utilidades de la cabecera `Idempotency-Key` (NFR-24, Invariante #8) para emisión de facturas y conversión
 * de presupuestos. El hash de la petición se calcula con Web Crypto (`SHA-256`), sin dependencias nativas.
 */

export const IDEMPOTENCY_OPERATIONS = {
  INVOICE_EMIT: 'INVOICE_EMIT',
  QUOTE_CONVERT: 'QUOTE_CONVERT',
  CREDIT_NOTE_EMIT: 'CREDIT_NOTE_EMIT',
  INVOICE_SEND: 'INVOICE_SEND',
  DELIVERY_RETRY: 'DELIVERY_RETRY',
  PAYMENT_INGEST: 'PAYMENT_INGEST',
  PAYMENT_RECONCILE: 'PAYMENT_RECONCILE',
  PAYMENT_REVERT: 'PAYMENT_REVERT',
  BAD_DEBT_APPROVE: 'BAD_DEBT_APPROVE',
  APPROVAL_RESOLVE: 'APPROVAL_RESOLVE',
  COMMAND_UNDO: 'COMMAND_UNDO',
  OBJECTIVE_CREATE: 'OBJECTIVE_CREATE',
  REPORT_EXPORT: 'REPORT_EXPORT',
  PERIOD_CLOSE: 'PERIOD_CLOSE',
  GESTORIA_PACKAGE_GENERATE: 'GESTORIA_PACKAGE_GENERATE',
  CLIENTS_CSV_COMMIT: 'CLIENTS_CSV_COMMIT',
  MIGRATED_INVOICE_IMPORT: 'MIGRATED_INVOICE_IMPORT',
  GDPR_EXECUTE: 'GDPR_EXECUTE',
  EXTERNAL_CANCELLATION: 'EXTERNAL_CANCELLATION',
  EXTERNAL_EVENT: 'EXTERNAL_EVENT',
} as const;

export type IdempotencyOperation = (typeof IDEMPOTENCY_OPERATIONS)[keyof typeof IDEMPOTENCY_OPERATIONS];

/** Vigencia de una clave registrada: 7 días. */
export const IDEMPOTENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const IDEMPOTENCY_KEY_REUSED_MESSAGE = 'La clave de idempotencia ya fue utilizada con parámetros distintos.';

/** 8..128 caracteres visibles: sin espacios, saltos de línea ni caracteres de control. */
const KEY_PATTERN = /^[^\s\p{C}]{8,128}$/u;

/** Normaliza la cabecera: `null` si no viene; `400` si es inválida. */
export function parseIdempotencyKey(header: string | null | undefined): string | null {
  if (header === null || header === undefined) return null;
  if (!KEY_PATTERN.test(header)) {
    throw new ValidationError('La cabecera Idempotency-Key debe tener entre 8 y 128 caracteres visibles, sin espacios ni saltos de línea.', {
      details: { issues: [{ path: 'Idempotency-Key', message: 'Clave de idempotencia inválida.' }] },
    });
  }
  return header;
}

/** `SHA-256(JSON.stringify({ resourceId, payload }))` en hexadecimal (Web Crypto API). */
export async function computeRequestHash(resourceId: string, payload: unknown): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify({ resourceId, payload }));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
