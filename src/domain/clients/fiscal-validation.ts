import { ValidationError } from '../../shared/errors';

/**
 * Validación fiscal internacional flexible (NFR-35, A-09): no se impone el formato español.
 * La normalización determinista de `idFiscal` es la base de la detección de duplicados (FR-56, RB-19).
 */

export const FISCAL_ID_MIN_NORMALIZED_LENGTH = 3;

/** `" b-29.000/101 "` → `"B29000101"`; `"CHE-100.200.300"` → `"CHE100200300"`. */
export function normalizeFiscalIdLoose(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s./-]+/g, '');
}

/**
 * Normaliza un identificador fiscal y rechaza (`400`) los que, tras normalizar, tienen menos de
 * 3 caracteres alfanuméricos (p. ej. `"---"`, `"A-1"`).
 */
export function normalizeFiscalId(raw: string): string {
  const normalized = normalizeFiscalIdLoose(raw);
  if (normalized.length < FISCAL_ID_MIN_NORMALIZED_LENGTH || !/^[A-Z0-9]+$/.test(normalized)) {
    throw new ValidationError('El identificador fiscal debe contener al menos 3 letras o números.', {
      details: {
        issues: [{ path: 'fiscal.idFiscal', message: 'El identificador fiscal debe contener al menos 3 letras o números.' }],
      },
    });
  }
  return normalized;
}

/** Elimina espacios, guiones y paréntesis. Cadena vacía o ausente → `null`. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const normalized = raw.replace(/[\s()-]+/g, '');
  return normalized.length === 0 ? null : normalized;
}

/** E.164: prefijo `+`, primer dígito 1-9 y de 7 a 15 dígitos en total. */
export function isValidInternationalPhone(normalized: string | null): boolean {
  return normalized !== null && /^\+[1-9]\d{6,14}$/.test(normalized);
}

/** Cálculo determinista de `telefono` (normalizado, si existe) y `telefonoValido` para persistir. */
export function evaluatePhoneValidity(raw: string | null | undefined): { telefono: string | null; telefonoValido: boolean } {
  const trimmed = raw?.trim() ?? '';
  if (trimmed.length === 0) return { telefono: null, telefonoValido: false };
  const normalized = normalizePhone(trimmed);
  const valid = isValidInternationalPhone(normalized);
  // Un teléfono válido se guarda normalizado; uno local se conserva tal cual como referencia comercial.
  return { telefono: valid ? normalized : trimmed, telefonoValido: valid };
}

export interface FiscalDataLike {
  idFiscal: string | null | undefined;
  razonSocial: string | null | undefined;
  direccionFiscal: string | null | undefined;
  codigoPostal?: string | null | undefined;
  ciudadFiscal: string | null | undefined;
  pais: string | null | undefined;
  divisa: string | null | undefined;
  condicionesPagoDias?: number | null | undefined;
}

export const FISCAL_FIELD_LABELS = {
  idFiscal: 'identificador fiscal',
  razonSocial: 'razón social',
  direccionFiscal: 'dirección fiscal',
  ciudadFiscal: 'ciudad fiscal',
  pais: 'país fiscal',
  divisa: 'divisa',
} as const;

export type RequiredFiscalField = keyof typeof FISCAL_FIELD_LABELS;

const isFilled = (value: string | null | undefined): value is string => typeof value === 'string' && value.trim().length > 0;

/** Campos fiscales obligatorios ausentes o inválidos (`codigoPostal` y `condicionesPagoDias` son opcionales). */
export function missingFiscalFields(fiscal: FiscalDataLike | null): RequiredFiscalField[] {
  if (fiscal === null) return Object.keys(FISCAL_FIELD_LABELS) as RequiredFiscalField[];
  const missing: RequiredFiscalField[] = [];
  if (!isFilled(fiscal.idFiscal) || normalizeFiscalIdLoose(fiscal.idFiscal).length < FISCAL_ID_MIN_NORMALIZED_LENGTH) missing.push('idFiscal');
  if (!isFilled(fiscal.razonSocial)) missing.push('razonSocial');
  if (!isFilled(fiscal.direccionFiscal)) missing.push('direccionFiscal');
  if (!isFilled(fiscal.ciudadFiscal)) missing.push('ciudadFiscal');
  if (!isFilled(fiscal.pais) || !/^[A-Z]{2}$/.test(fiscal.pais.trim().toUpperCase())) missing.push('pais');
  if (!isFilled(fiscal.divisa) || !/^[A-Z]{3}$/.test(fiscal.divisa.trim().toUpperCase())) missing.push('divisa');
  return missing;
}

/** Suficiencia fiscal para activar y facturar (FR-32, RB-04). */
export function isFiscalDataComplete(fiscal: FiscalDataLike | null): boolean {
  return missingFiscalFields(fiscal).length === 0;
}
