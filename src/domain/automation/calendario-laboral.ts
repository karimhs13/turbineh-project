import { addDaysBusinessDate, parseBusinessDate, type BusinessDate } from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';

/**
 * Entidad de dominio `CalendarioLaboral` (FR-28, NFR-20, RB-03).
 * Cálculo 100 % determinista y puro de días laborables en UTC sin dependencias externas.
 */

export const DEFAULT_NON_WORKING_WEEKDAYS: readonly number[] = [0, 6];

const WEEKDAY_NAMES_ES: Readonly<Record<number, string>> = {
  0: 'domingo',
  1: 'lunes',
  2: 'martes',
  3: 'miércoles',
  4: 'jueves',
  5: 'viernes',
  6: 'sábado',
};

export interface FestivoCalendarioItem {
  readonly fecha: BusinessDate;
  readonly nombre: string;
}

export interface CalendarioLaboralProps {
  readonly anio: number;
  readonly pais: string;
  readonly nombre: string;
  readonly diasNoLaborables?: readonly number[];
  readonly festivos?: readonly FestivoCalendarioItem[];
}

export interface BusinessDayCheckResult {
  readonly fecha: BusinessDate;
  readonly pais: string;
  readonly esDiaHabil: boolean;
  readonly motivoNoHabil: string | null;
  readonly siguienteDiaHabil: BusinessDate;
}

/** Día de la semana en UTC (`0 = Domingo .. 6 = Sábado`) para una fecha contable `YYYY-MM-DD`. */
export function weekdayUtc(date: BusinessDate): number {
  const validated = parseBusinessDate(date);
  const year = Number(validated.slice(0, 4));
  const month = Number(validated.slice(5, 7));
  const day = Number(validated.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** Valida que el conjunto de días semanales no laborables sea válido y deje al menos un día laborable. */
export function validateNonWorkingWeekdays(days: readonly number[]): number[] {
  const unique = new Set<number>();
  for (const day of days) {
    if (!Number.isInteger(day) || day < 0 || day > 6) {
      throw new UnprocessableEntityError(`Día de la semana inválido: ${String(day)}. Debe estar entre 0 (Domingo) y 6 (Sábado).`, {
        details: { rule: 'CALENDAR_INVALID_WEEKDAYS', day },
      });
    }
    unique.add(day);
  }
  if (unique.size >= 7) {
    throw new UnprocessableEntityError('El calendario laboral debe tener al menos un día laborable a la semana (no puede marcar los 7 días como no laborables).', {
      details: { rule: 'CALENDAR_NO_WORKING_DAYS' },
    });
  }
  return [...unique].sort((a, b) => a - b);
}

/** Parsea `dias_no_laborables_json` desde D1 con fallback seguro a `[0, 6]`. */
export function parseNonWorkingWeekdaysJson(json: string): number[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (Array.isArray(parsed) && parsed.every((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 6)) {
      return validateNonWorkingWeekdays(parsed);
    }
  } catch {
    // Fallback por defecto.
  }
  return [...DEFAULT_NON_WORKING_WEEKDAYS];
}

export class CalendarioLaboral {
  readonly anio: number;
  readonly pais: string;
  readonly nombre: string;
  readonly diasNoLaborables: ReadonlySet<number>;
  private readonly festivosMap: ReadonlyMap<BusinessDate, string>;

  constructor(props: CalendarioLaboralProps) {
    if (!Number.isInteger(props.anio) || props.anio < 2020 || props.anio > 2100) {
      throw new UnprocessableEntityError('El año del calendario laboral debe estar entre 2020 y 2100.', {
        details: { rule: 'CALENDAR_INVALID_YEAR', anio: props.anio },
      });
    }
    const normalizedCountry = props.pais.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(normalizedCountry)) {
      throw new UnprocessableEntityError('El país del calendario laboral debe ser un código ISO de 2 letras.', {
        details: { rule: 'CALENDAR_INVALID_COUNTRY', pais: props.pais },
      });
    }
    this.anio = props.anio;
    this.pais = normalizedCountry;
    this.nombre = props.nombre.trim();
    const validatedDays = validateNonWorkingWeekdays(props.diasNoLaborables ?? DEFAULT_NON_WORKING_WEEKDAYS);
    this.diasNoLaborables = new Set(validatedDays);

    const map = new Map<BusinessDate, string>();
    for (const holiday of props.festivos ?? []) {
      this.validarFestivo(holiday.fecha);
      map.set(holiday.fecha, holiday.nombre);
    }
    this.festivosMap = map;
  }

  /** Crea un calendario por defecto (fines de semana `[0, 6]` sin festivos adicionales) cuando no existe uno cargado. */
  static defaultFor(anio: number, pais = 'ES'): CalendarioLaboral {
    return new CalendarioLaboral({
      anio,
      pais,
      nombre: `Calendario por defecto ${pais} ${anio}`,
      diasNoLaborables: DEFAULT_NON_WORKING_WEEKDAYS,
      festivos: [],
    });
  }

  /** Valida que la fecha de un festivo pertenezca al año del calendario (422 si no coincide). */
  validarFestivo(fecha: BusinessDate): void {
    const validated = parseBusinessDate(fecha);
    const year = Number(validated.slice(0, 4));
    if (year !== this.anio) {
      throw new UnprocessableEntityError(
        `La fecha del festivo (${validated}) debe pertenecer al año ${this.anio} del calendario laboral.`,
        { details: { rule: 'HOLIDAY_YEAR_MISMATCH', calendarioAnio: this.anio, fecha: validated } },
      );
    }
  }

  /** `true` si y solo si el día de la semana no está en `diasNoLaborables` y la fecha no es festivo. */
  esDiaHabil(fecha: BusinessDate): boolean {
    const validated = parseBusinessDate(fecha);
    const wd = weekdayUtc(validated);
    if (this.diasNoLaborables.has(wd)) return false;
    if (this.festivosMap.has(validated)) return false;
    return true;
  }

  /** Devuelve el motivo descriptivo por el que `fecha` no es hábil, o `null` si es laborable. */
  motivoNoHabil(fecha: BusinessDate): string | null {
    const validated = parseBusinessDate(fecha);
    const holidayName = this.festivosMap.get(validated);
    if (holidayName !== undefined) {
      return `Festivo: ${holidayName}`;
    }
    const wd = weekdayUtc(validated);
    if (this.diasNoLaborables.has(wd)) {
      const dayName = WEEKDAY_NAMES_ES[wd] ?? `día ${wd}`;
      return `Día no laborable (${dayName})`;
    }
    return null;
  }

  /**
   * Si `fecha` es hábil devuelve la misma fecha; si no, avanza día a día hasta encontrar
   * el primer día hábil posterior (RB-03). Soporta salto de año consultando `nextYearCalendar`.
   */
  calcularSiguienteDiaHabil(fecha: BusinessDate, nextYearCalendar?: CalendarioLaboral | null): BusinessDate {
    const calendars = new Map<number, CalendarioLaboral>([[this.anio, this]]);
    if (nextYearCalendar !== undefined && nextYearCalendar !== null) {
      calendars.set(nextYearCalendar.anio, nextYearCalendar);
    }
    return checkBusinessDayWithCalendars(fecha, this.pais, calendars).siguienteDiaHabil;
  }
}

/**
 * Resuelve si una fecha es hábil y cuál es el primer día hábil inmediatamente posterior,
 * soportando múltiples calendarios por año (p. ej. salto 2026 → 2027) y fallback `[0, 6]` si falta un año.
 */
export function checkBusinessDayWithCalendars(
  fecha: BusinessDate,
  pais: string,
  calendarsByYear: ReadonlyMap<number, CalendarioLaboral>,
): BusinessDayCheckResult {
  const normalizedCountry = pais.trim().toUpperCase();
  const initialDate = parseBusinessDate(fecha);

  const calendarForDate = (d: BusinessDate): CalendarioLaboral => {
    const year = Number(d.slice(0, 4));
    return calendarsByYear.get(year) ?? CalendarioLaboral.defaultFor(year, normalizedCountry);
  };

  const initialCal = calendarForDate(initialDate);
  const esDiaHabil = initialCal.esDiaHabil(initialDate);
  const motivoNoHabil = esDiaHabil ? null : initialCal.motivoNoHabil(initialDate);

  if (esDiaHabil) {
    return {
      fecha: initialDate,
      pais: normalizedCountry,
      esDiaHabil: true,
      motivoNoHabil: null,
      siguienteDiaHabil: initialDate,
    };
  }

  let current = initialDate;
  for (let i = 0; i < 366; i += 1) {
    current = addDaysBusinessDate(current, 1);
    const cal = calendarForDate(current);
    if (cal.esDiaHabil(current)) {
      return {
        fecha: initialDate,
        pais: normalizedCountry,
        esDiaHabil: false,
        motivoNoHabil,
        siguienteDiaHabil: current,
      };
    }
  }

  throw new UnprocessableEntityError('No se encontró ningún día hábil en los próximos 366 días para el calendario configurado.', {
    details: { rule: 'CALENDAR_NO_WORKING_DAYS', fecha: initialDate, pais: normalizedCountry },
  });
}
