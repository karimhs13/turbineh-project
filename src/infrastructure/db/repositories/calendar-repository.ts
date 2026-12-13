import { and, asc, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type {
  CalendarListItem,
  CalendarRecord,
  CalendarWithHolidays,
  HolidayRecord,
  ICalendarRepository,
} from '../../../application/communications/ports';
import { parseNonWorkingWeekdaysJson } from '../../../domain/automation/calendario-laboral';
import type { BusinessDate } from '../../../shared/datetime';
import type { AppDatabase } from '../client';
import { calendariosLaborales, festivosCalendario, type CalendarioLaboralRow, type FestivoCalendarioRow } from '../schema';
import { toBool, toInt } from './scope-sql';

function toCalendarRecord(row: CalendarioLaboralRow): CalendarRecord {
  return {
    id: row.id,
    anio: row.anio,
    pais: row.pais,
    nombre: row.nombre,
    diasNoLaborables: parseNonWorkingWeekdaysJson(row.diasNoLaborablesJson),
    activo: toBool(row.activo),
    creadoPorUsuarioId: row.creadoPorUsuarioId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toHolidayRecord(row: FestivoCalendarioRow): HolidayRecord {
  return {
    id: row.id,
    calendarioId: row.calendarioId,
    fecha: row.fecha as BusinessDate,
    nombre: row.nombre,
    creadoPorUsuarioId: row.creadoPorUsuarioId,
    createdAt: row.createdAt,
  };
}

/** Repositorio D1 de `calendarios_laborales` y `festivos_calendario` (FR-28, NFR-20, RB-03). */
export class CalendarRepository implements ICalendarRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(filter: { anio?: number | undefined; pais?: string | undefined }): Promise<CalendarListItem[]> {
    const conditions: SQL[] = [];
    if (filter.anio !== undefined) conditions.push(eq(calendariosLaborales.anio, filter.anio));
    if (filter.pais !== undefined) conditions.push(eq(calendariosLaborales.pais, filter.pais.toUpperCase()));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await this.db
      .select()
      .from(calendariosLaborales)
      .where(where)
      .orderBy(desc(calendariosLaborales.anio), asc(calendariosLaborales.pais));

    if (rows.length === 0) return [];

    const ids = rows.map((r) => r.id);
    const counts = await this.db
      .select({ calendarioId: festivosCalendario.calendarioId, total: count() })
      .from(festivosCalendario)
      .where(inArray(festivosCalendario.calendarioId, ids))
      .groupBy(festivosCalendario.calendarioId);
    const countMap = new Map(counts.map((c) => [c.calendarioId, c.total]));

    return rows.map((row) => ({
      ...toCalendarRecord(row),
      festivosCount: countMap.get(row.id) ?? 0,
    }));
  }

  private async attachHolidays(row: CalendarioLaboralRow): Promise<CalendarWithHolidays> {
    const holidayRows = await this.db
      .select()
      .from(festivosCalendario)
      .where(eq(festivosCalendario.calendarioId, row.id))
      .orderBy(asc(festivosCalendario.fecha));
    return {
      ...toCalendarRecord(row),
      festivos: holidayRows.map(toHolidayRecord),
    };
  }

  async findById(id: string): Promise<CalendarWithHolidays | null> {
    const row = await this.db.select().from(calendariosLaborales).where(eq(calendariosLaborales.id, id)).get();
    return row ? this.attachHolidays(row) : null;
  }

  async findByYearAndCountry(anio: number, pais: string): Promise<CalendarWithHolidays | null> {
    const row = await this.db
      .select()
      .from(calendariosLaborales)
      .where(and(eq(calendariosLaborales.anio, anio), eq(calendariosLaborales.pais, pais.toUpperCase())))
      .get();
    return row ? this.attachHolidays(row) : null;
  }

  async findActiveByCountryAndYears(pais: string, years: readonly number[]): Promise<CalendarWithHolidays[]> {
    const uniqueYears = [...new Set(years)];
    if (uniqueYears.length === 0) return [];
    const rows = await this.db
      .select()
      .from(calendariosLaborales)
      .where(
        and(
          eq(calendariosLaborales.pais, pais.toUpperCase()),
          inArray(calendariosLaborales.anio, uniqueYears),
          eq(calendariosLaborales.activo, 1),
        ),
      );
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const holidayRows = await this.db
      .select()
      .from(festivosCalendario)
      .where(inArray(festivosCalendario.calendarioId, ids))
      .orderBy(asc(festivosCalendario.fecha));

    const byCalendar = new Map<string, HolidayRecord[]>();
    for (const h of holidayRows) {
      const list = byCalendar.get(h.calendarioId) ?? [];
      list.push(toHolidayRecord(h));
      byCalendar.set(h.calendarioId, list);
    }

    return rows.map((row) => ({
      ...toCalendarRecord(row),
      festivos: byCalendar.get(row.id) ?? [],
    }));
  }

  async insert(record: CalendarRecord): Promise<CalendarWithHolidays> {
    await this.db.insert(calendariosLaborales).values({
      id: record.id,
      anio: record.anio,
      pais: record.pais,
      nombre: record.nombre,
      diasNoLaborablesJson: JSON.stringify(record.diasNoLaborables),
      activo: toInt(record.activo),
      creadoPorUsuarioId: record.creadoPorUsuarioId,
      version: record.version,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
    return { ...record, festivos: [] };
  }

  async update(
    id: string,
    expectedVersion: number,
    changes: { nombre?: string; diasNoLaborables?: number[]; activo?: boolean },
    now: string,
  ): Promise<CalendarWithHolidays | null> {
    const row = await this.db
      .update(calendariosLaborales)
      .set({
        ...(changes.nombre === undefined ? {} : { nombre: changes.nombre }),
        ...(changes.diasNoLaborables === undefined ? {} : { diasNoLaborablesJson: JSON.stringify(changes.diasNoLaborables) }),
        ...(changes.activo === undefined ? {} : { activo: toInt(changes.activo) }),
        version: sql`${calendariosLaborales.version} + 1`,
        updatedAt: now,
      })
      .where(and(eq(calendariosLaborales.id, id), eq(calendariosLaborales.version, expectedVersion)))
      .returning()
      .get();
    return row ? this.attachHolidays(row) : null;
  }

  async addHoliday(holiday: HolidayRecord): Promise<HolidayRecord> {
    await this.db.insert(festivosCalendario).values({
      id: holiday.id,
      calendarioId: holiday.calendarioId,
      fecha: holiday.fecha,
      nombre: holiday.nombre,
      creadoPorUsuarioId: holiday.creadoPorUsuarioId,
      createdAt: holiday.createdAt,
    });
    return holiday;
  }

  async findHolidayById(calendarioId: string, holidayId: string): Promise<HolidayRecord | null> {
    const row = await this.db
      .select()
      .from(festivosCalendario)
      .where(and(eq(festivosCalendario.id, holidayId), eq(festivosCalendario.calendarioId, calendarioId)))
      .get();
    return row ? toHolidayRecord(row) : null;
  }

  async deleteHoliday(calendarioId: string, holidayId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(festivosCalendario)
      .where(and(eq(festivosCalendario.id, holidayId), eq(festivosCalendario.calendarioId, calendarioId)))
      .returning({ id: festivosCalendario.id })
      .get();
    return deleted !== undefined;
  }
}
