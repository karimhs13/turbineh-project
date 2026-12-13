import { addHoursUtc, type UtcIsoString } from '../../shared/datetime';
import type { TipoInforme } from '../../shared/reporting';

/**
 * Política pura de ciclo de vida y seguridad para informes temporales en Cloudflare R2 (`NFR-26`, `FR-77`).
 * Garantiza que ningún informe temporal pueda almacenarse ni borrarse fuera del prefijo `tmp/reports/`.
 */

export const TEMP_REPORT_R2_PREFIX = 'tmp/reports/';
export const DEFAULT_TEMP_REPORT_RETENTION_HOURS = 24;
export const MIN_TEMP_REPORT_RETENTION_HOURS = 1;
export const MAX_TEMP_REPORT_RETENTION_HOURS = 168;

const SAFE_TEMP_REPORT_KEY_PATTERN = /^tmp\/reports\/[A-Za-z0-9_-]+\.(csv|pdf)$/;

/**
 * Valida estrictamente que una clave R2 pertenece exclusivamente a `tmp/reports/` sin path traversal (`NFR-26`).
 * Protege `invoices/`, `attachments/`, `gestoria/` y `backups/` frente a cualquier borrado accidental o malicioso.
 */
export function assertTempReportR2Key(r2Key: string): string {
  const trimmed = r2Key.trim();
  if (
    !trimmed.startsWith(TEMP_REPORT_R2_PREFIX) ||
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    !SAFE_TEMP_REPORT_KEY_PATTERN.test(trimmed)
  ) {
    throw new RangeError(
      `Clave R2 de informe temporal inválida o fuera del prefijo autorizado (${TEMP_REPORT_R2_PREFIX}): "${r2Key}".`,
    );
  }
  return trimmed;
}

/** Construye la clave determinista `tmp/reports/{reportId}.{csv|pdf}`. */
export function buildTempReportR2Key(reportId: string, extension: 'csv' | 'pdf'): string {
  return assertTempReportR2Key(`${TEMP_REPORT_R2_PREFIX}${reportId}.${extension}`);
}

/** Calcula el instante UTC de expiración según las horas de retención configuradas (`1..168` h). */
export function calculateTempReportExpiresAt(createdAtUtc: UtcIsoString, retencionHoras: number): UtcIsoString {
  if (
    !Number.isInteger(retencionHoras) ||
    retencionHoras < MIN_TEMP_REPORT_RETENTION_HOURS ||
    retencionHoras > MAX_TEMP_REPORT_RETENTION_HOURS
  ) {
    throw new RangeError(
      `Las horas de retención deben estar entre ${MIN_TEMP_REPORT_RETENTION_HOURS} y ${MAX_TEMP_REPORT_RETENTION_HOURS}.`,
    );
  }
  return addHoursUtc(createdAtUtc, retencionHoras);
}

/** Sanea un nombre de archivo eliminando caracteres de control, separadores de ruta y símbolos inseguros. */
export function sanitizeReportFilename(raw: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : 'informe';
}

/** Genera el nombre de descarga legible para un informe temporal (p. ej. `informe_facturas_20261211_183000.csv`). */
export function buildReportFilename(
  tipoInforme: TipoInforme,
  generatedAtUtc: UtcIsoString,
  extension: 'csv' | 'pdf',
): string {
  const stamp = generatedAtUtc.slice(0, 19).replace(/[-:]/g, '').replace('T', '_');
  const slug = tipoInforme.toLowerCase();
  return sanitizeReportFilename(`informe_${slug}_${stamp}.${extension}`);
}
