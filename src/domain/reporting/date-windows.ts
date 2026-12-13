import {
  addDaysBusinessDate,
  compareBusinessDates,
  daysInMonth,
  diffDaysBusinessDate,
  parseBusinessDate,
  type BusinessDate,
} from '../../shared/datetime';
import type { DashboardGranularity, PeriodicidadObjetivo } from '../../shared/reporting';

/**
 * Cálculo puro y determinista de ventanas temporales y cubos (*buckets*) para el Dashboard Financiero
 * (`FR-13`, `FR-67`) y para los periodos de `ObjetivoFinanciero` (`FR-24`).
 * 100 % inmune a cambios horarios (DST) usando únicamente `BusinessDate` (`Date.UTC`).
 */

export interface TimeBucket {
  readonly bucketKey: string;
  readonly label: string;
  readonly fechaInicio: BusinessDate;
  readonly fechaFin: BusinessDate;
}

export interface DateWindowResolution {
  readonly granularity: DashboardGranularity;
  readonly fechaReferencia: BusinessDate;
  readonly desde: BusinessDate;
  readonly hasta: BusinessDate;
  readonly etiquetaPeriodo: string;
  readonly bucketGranularity: 'DAY' | 'MONTH';
  readonly buckets: readonly TimeBucket[];
}

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

const MONTH_SHORT_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function splitYmd(date: BusinessDate): { year: number; month: number; day: number } {
  const validated = parseBusinessDate(date);
  return {
    year: Number(validated.slice(0, 4)),
    month: Number(validated.slice(5, 7)),
    day: Number(validated.slice(8, 10)),
  };
}

/** Devuelve el día de la semana UTC (`0 = domingo`, `1 = lunes`, ..., `6 = sábado`). */
function utcDayOfWeek(date: BusinessDate): number {
  const { year, month, day } = splitYmd(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function buildDailyBuckets(desde: BusinessDate, hasta: BusinessDate): TimeBucket[] {
  const buckets: TimeBucket[] = [];
  let cursor = desde;
  while (compareBusinessDates(cursor, hasta) <= 0) {
    const { month, day } = splitYmd(cursor);
    buckets.push({
      bucketKey: cursor,
      label: `${pad2(day)}/${pad2(month)}`,
      fechaInicio: cursor,
      fechaFin: cursor,
    });
    cursor = addDaysBusinessDate(cursor, 1);
  }
  return buckets;
}

function buildMonthlyBuckets(desde: BusinessDate, hasta: BusinessDate): TimeBucket[] {
  const start = splitYmd(desde);
  const end = splitYmd(hasta);
  const buckets: TimeBucket[] = [];
  let year = start.year;
  let month = start.month;

  while (year < end.year || (year === end.year && month <= end.month)) {
    const monthStart = parseBusinessDate(`${year}-${pad2(month)}-01`);
    const monthEnd = parseBusinessDate(`${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}`);
    const clampedStart = compareBusinessDates(monthStart, desde) < 0 ? desde : monthStart;
    const clampedEnd = compareBusinessDates(monthEnd, hasta) > 0 ? hasta : monthEnd;
    buckets.push({
      bucketKey: `${year}-${pad2(month)}`,
      label: `${MONTH_SHORT_ES[month - 1]} ${year}`,
      fechaInicio: clampedStart,
      fechaFin: clampedEnd,
    });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return buckets;
}

/**
 * Resuelve la ventana temporal y los cubos de serie temporal para `SEMANA`, `MES`, `ANIO`
 * o un rango personalizado `[desde, hasta]`.
 */
export function resolveDateWindow(params: {
  granularity: DashboardGranularity;
  fechaReferencia: BusinessDate;
  desde?: BusinessDate | undefined;
  hasta?: BusinessDate | undefined;
}): DateWindowResolution {
  const fechaReferencia = parseBusinessDate(params.fechaReferencia);

  if (params.desde !== undefined || params.hasta !== undefined) {
    if (params.desde === undefined || params.hasta === undefined) {
      throw new RangeError('Debe especificar tanto fecha "desde" como fecha "hasta".');
    }
    const desde = parseBusinessDate(params.desde);
    const hasta = parseBusinessDate(params.hasta);
    const diffDays = diffDaysBusinessDate(desde, hasta);
    if (diffDays < 0) {
      throw new RangeError('La fecha "desde" no puede ser posterior a la fecha "hasta".');
    }
    if (diffDays > 366) {
      throw new RangeError('El rango personalizado no puede superar 366 días.');
    }
    const bucketGranularity: 'DAY' | 'MONTH' = diffDays <= 45 ? 'DAY' : 'MONTH';
    const buckets = bucketGranularity === 'DAY' ? buildDailyBuckets(desde, hasta) : buildMonthlyBuckets(desde, hasta);
    return {
      granularity: params.granularity,
      fechaReferencia,
      desde,
      hasta,
      etiquetaPeriodo: `${desde} — ${hasta}`,
      bucketGranularity,
      buckets,
    };
  }

  if (params.granularity === 'SEMANA') {
    const dow = utcDayOfWeek(fechaReferencia);
    const offsetToMonday = dow === 0 ? -6 : 1 - dow;
    const desde = addDaysBusinessDate(fechaReferencia, offsetToMonday);
    const hasta = addDaysBusinessDate(desde, 6);
    return {
      granularity: 'SEMANA',
      fechaReferencia,
      desde,
      hasta,
      etiquetaPeriodo: `Semana ${desde} al ${hasta}`,
      bucketGranularity: 'DAY',
      buckets: buildDailyBuckets(desde, hasta),
    };
  }

  if (params.granularity === 'MES') {
    const { year, month } = splitYmd(fechaReferencia);
    const lastDay = daysInMonth(year, month);
    const desde = parseBusinessDate(`${year}-${pad2(month)}-01`);
    const hasta = parseBusinessDate(`${year}-${pad2(month)}-${pad2(lastDay)}`);
    return {
      granularity: 'MES',
      fechaReferencia,
      desde,
      hasta,
      etiquetaPeriodo: `${MONTH_NAMES_ES[month - 1]} ${year}`,
      bucketGranularity: 'DAY',
      buckets: buildDailyBuckets(desde, hasta),
    };
  }

  // ANIO
  const { year } = splitYmd(fechaReferencia);
  const desde = parseBusinessDate(`${year}-01-01`);
  const hasta = parseBusinessDate(`${year}-12-31`);
  return {
    granularity: 'ANIO',
    fechaReferencia,
    desde,
    hasta,
    etiquetaPeriodo: `Año ${year}`,
    bucketGranularity: 'MONTH',
    buckets: buildMonthlyBuckets(desde, hasta),
  };
}

/** Clave de cubo (`YYYY-MM-DD` o `YYYY-MM`) a la que pertenece una fecha contable. */
export function bucketKeyForDate(date: BusinessDate, bucketGranularity: 'DAY' | 'MONTH'): string {
  return bucketGranularity === 'DAY' ? date : date.slice(0, 7);
}

/** Calcula los límites exactos `[fechaInicio, fechaFin]` de un `ObjetivoFinanciero` a partir de su periodicidad y etiqueta. */
export function resolveObjectivePeriodBounds(
  periodicidad: PeriodicidadObjetivo,
  periodo: string,
): { fechaInicio: BusinessDate; fechaFin: BusinessDate } {
  const trimmed = periodo.trim();
  if (periodicidad === 'MENSUAL') {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(trimmed);
    if (!match) {
      throw new RangeError(`Periodo mensual inválido: "${periodo}". Formato esperado YYYY-MM.`);
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    return {
      fechaInicio: parseBusinessDate(`${year}-${pad2(month)}-01`),
      fechaFin: parseBusinessDate(`${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}`),
    };
  }

  const match = /^(\d{4})$/.exec(trimmed);
  if (!match) {
    throw new RangeError(`Periodo anual inválido: "${periodo}". Formato esperado YYYY.`);
  }
  const year = Number(match[1]);
  return {
    fechaInicio: parseBusinessDate(`${year}-01-01`),
    fechaFin: parseBusinessDate(`${year}-12-31`),
  };
}

/** Comprueba si dos ventanas de fechas contables solapan (inclusivo en extremos). */
export function dateRangesOverlap(
  startA: BusinessDate,
  endA: BusinessDate,
  startB: BusinessDate,
  endB: BusinessDate,
): boolean {
  return compareBusinessDates(startA, endB) <= 0 && compareBusinessDates(endA, startB) >= 0;
}
