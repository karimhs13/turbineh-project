/**
 * Utilidades temporales en UTC (Invariante #2 de AGENTS.md).
 *
 * - `UtcIsoString`: instante de auditoría `YYYY-MM-DDTHH:mm:ss.sssZ`.
 * - `BusinessDate`: fecha contable `YYYY-MM-DD` sin componente horaria.
 * - Toda la aritmética usa `Date.UTC`, por lo que es inmune a cambios de horario de verano (DST).
 */

export type UtcIsoString = string & { readonly __brand: 'UtcIsoString' };
export type BusinessDate = string & { readonly __brand: 'BusinessDate' };

const MS_PER_DAY = 86_400_000;
const UTC_ISO_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const BUSINESS_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Instante actual en UTC ISO-8601. El reloj es inyectable para tests deterministas. */
export function nowUtcIso(clock: () => Date = () => new Date()): UtcIsoString {
  return clock().toISOString() as UtcIsoString;
}

/**
 * Valida un timestamp UTC estricto con milisegundos y sufijo `Z`.
 * Rechaza offsets (`+02:00`), formatos sin milisegundos y fechas inexistentes (`2026-02-30…`).
 */
export function parseUtcIso(value: string): UtcIsoString {
  if (!UTC_ISO_PATTERN.test(value)) {
    throw new RangeError(`Marca temporal UTC inválida: "${value}". Formato esperado YYYY-MM-DDTHH:mm:ss.sssZ.`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.toISOString() !== value) {
    throw new RangeError(`Marca temporal UTC inexistente en el calendario: "${value}".`);
  }
  return value as UtcIsoString;
}

/** Número de días del mes (`month` 1..12) en calendario gregoriano, considerando años bisiestos. */
export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || year < 1970 || year > 9999) {
    throw new RangeError(`Año fuera de rango (1970-9999): ${String(year)}.`);
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError(`Mes inválido (1-12): ${String(month)}.`);
  }
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Descompone una fecha contable validada en sus componentes numéricos. */
function splitBusinessDate(value: string): { year: number; month: number; day: number } {
  const match = BUSINESS_DATE_PATTERN.exec(value);
  if (!match) {
    throw new RangeError(`Fecha contable inválida: "${value}". Formato esperado YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 9999 || month < 1 || month > 12) {
    throw new RangeError(`Fecha contable inexistente en el calendario: "${value}".`);
  }
  if (day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError(`Fecha contable inexistente en el calendario: "${value}".`);
  }
  return { year, month, day };
}

/** Valida una fecha contable `YYYY-MM-DD` real del calendario gregoriano (p. ej. rechaza `2025-02-29`). */
export function parseBusinessDate(value: string): BusinessDate {
  splitBusinessDate(value);
  return value as BusinessDate;
}

/** Fecha contable UTC correspondiente a un instante UTC. */
export function toBusinessDate(iso: UtcIsoString): BusinessDate {
  return parseBusinessDate(iso.slice(0, 10));
}

/** Milisegundos UTC de la medianoche de una fecha contable. */
function businessDateToUtcMs(date: BusinessDate): number {
  const { year, month, day } = splitBusinessDate(date);
  return Date.UTC(year, month - 1, day);
}

/** Suma (o resta, si es negativo) días naturales a una fecha contable sin efectos DST. */
export function addDaysBusinessDate(date: BusinessDate, days: number): BusinessDate {
  if (!Number.isSafeInteger(days)) {
    throw new RangeError('El número de días debe ser un entero seguro.');
  }
  const result = new Date(businessDateToUtcMs(date) + days * MS_PER_DAY);
  if (Number.isNaN(result.getTime())) {
    throw new RangeError('La fecha resultante está fuera del rango representable.');
  }
  return parseBusinessDate(result.toISOString().slice(0, 10));
}

/** Diferencia exacta en días naturales `to - from` (negativa si `to` es anterior). */
export function diffDaysBusinessDate(from: BusinessDate, to: BusinessDate): number {
  return Math.round((businessDateToUtcMs(to) - businessDateToUtcMs(from)) / MS_PER_DAY);
}

/** Compara dos fechas contables: `-1` si `a < b`, `0` si son iguales y `1` si `a > b`. */
export function compareBusinessDates(a: BusinessDate, b: BusinessDate): -1 | 0 | 1 {
  const diff = businessDateToUtcMs(a) - businessDateToUtcMs(b);
  if (diff < 0) return -1;
  if (diff > 0) return 1;
  return 0;
}

const MS_PER_HOUR = 3_600_000;

/** Suma (o resta) un número entero de horas a un instante UTC ISO-8601. */
export function addHoursUtc(iso: UtcIsoString, hours: number): UtcIsoString {
  if (!Number.isSafeInteger(hours)) {
    throw new RangeError('El número de horas debe ser un entero seguro.');
  }
  const baseMs = new Date(parseUtcIso(iso)).getTime();
  const next = new Date(baseMs + hours * MS_PER_HOUR);
  if (Number.isNaN(next.getTime())) {
    throw new RangeError('La marca temporal resultante está fuera del rango representable.');
  }
  return next.toISOString() as UtcIsoString;
}
