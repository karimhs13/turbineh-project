import { z } from 'zod';
import { VersionSchema } from './billing-catalog';
import { BusinessDateSchema } from './subscriptions';

/**
 * Esquemas Zod del Calendario Laboral y Festivos (FR-28, NFR-20, RB-03).
 */

export const CountryCodeSchema = z
  .string({ error: 'Indique el código ISO-2 del país (p. ej. ES).' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'El país debe ser un código ISO de 2 letras mayúsculas (p. ej. ES).');

export const WeekdaySchema = z
  .number({ error: 'Cada día de la semana debe ser un entero entre 0 (Domingo) y 6 (Sábado).' })
  .int('Cada día de la semana debe ser un entero entre 0 y 6.')
  .min(0, 'El día mínimo es 0 (Domingo).')
  .max(6, 'El día máximo es 6 (Sábado).');

const NonWorkingDaysSchema = z
  .array(WeekdaySchema, { error: 'Indique una lista válida de días no laborables (0..6).' })
  .refine((days) => new Set(days).size === days.length, 'No puede repetir días en la lista de días no laborables.');

export const ListCalendarsQuerySchema = z.object({
  anio: z.coerce.number().int().min(2020).max(2100).optional(),
  pais: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'El código de país debe tener 2 letras.')
    .optional(),
});

export const CreateCalendarSchema = z.object({
  anio: z
    .number({ error: 'Indique el año del calendario.' })
    .int('El año debe ser un entero.')
    .min(2020, 'El año mínimo permitido es 2020.')
    .max(2100, 'El año máximo permitido es 2100.'),
  pais: CountryCodeSchema,
  nombre: z
    .string({ error: 'Indique un nombre para el calendario.' })
    .trim()
    .min(3, 'El nombre debe tener al menos 3 caracteres.')
    .max(120, 'El nombre no puede superar 120 caracteres.'),
  diasNoLaborables: NonWorkingDaysSchema.default([0, 6]),
  activo: z.boolean().default(true),
});

export const UpdateCalendarSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(3, 'El nombre debe tener al menos 3 caracteres.')
    .max(120, 'El nombre no puede superar 120 caracteres.')
    .optional(),
  diasNoLaborables: NonWorkingDaysSchema.optional(),
  activo: z.boolean().optional(),
  version: VersionSchema,
});

export const CreateHolidaySchema = z.object({
  fecha: BusinessDateSchema,
  nombre: z
    .string({ error: 'Indique el nombre del festivo.' })
    .trim()
    .min(2, 'El nombre del festivo debe tener al menos 2 caracteres.')
    .max(120, 'El nombre del festivo no puede superar 120 caracteres.'),
});

export const CheckBusinessDayQuerySchema = z.object({
  fecha: BusinessDateSchema,
  pais: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'El país debe ser un código ISO-2.')
    .default('ES'),
});

/* ------------------------------------------- DTOs ------------------------------------------- */

export const HolidayPublicSchema = z.object({
  id: z.string(),
  calendarioId: z.string(),
  fecha: z.string(),
  nombre: z.string(),
  creadoPorUsuarioId: z.string(),
  createdAt: z.string(),
});

export const CalendarSummarySchema = z.object({
  id: z.string(),
  anio: z.number().int(),
  pais: z.string(),
  nombre: z.string(),
  diasNoLaborables: z.array(z.number().int()),
  activo: z.boolean(),
  totalFestivos: z.number().int().nonnegative(),
  creadoPorUsuarioId: z.string(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CalendarDetailSchema = CalendarSummarySchema.extend({
  festivos: z.array(HolidayPublicSchema),
});

export const BusinessDayCheckResultSchema = z.object({
  fecha: z.string(),
  pais: z.string(),
  esDiaHabil: z.boolean(),
  motivoNoHabil: z.string().nullable(),
  siguienteDiaHabil: z.string(),
});

export const CalendarsListResponseSchema = z.object({ items: z.array(CalendarSummarySchema) });
export const CalendarResponseSchema = z.object({ calendar: CalendarDetailSchema });
export const HolidayResponseSchema = z.object({ holiday: HolidayPublicSchema });
export const DeleteHolidayResponseSchema = z.object({ id: z.string(), calendarioId: z.string(), eliminado: z.literal(true) });

export type ListCalendarsQuery = z.infer<typeof ListCalendarsQuerySchema>;
export type CreateCalendarRequest = z.infer<typeof CreateCalendarSchema>;
export type UpdateCalendarRequest = z.infer<typeof UpdateCalendarSchema>;
export type CreateHolidayRequest = z.infer<typeof CreateHolidaySchema>;
export type CheckBusinessDayQuery = z.infer<typeof CheckBusinessDayQuerySchema>;
export type HolidayPublic = z.infer<typeof HolidayPublicSchema>;
export type CalendarSummary = z.infer<typeof CalendarSummarySchema>;
export type CalendarDetail = z.infer<typeof CalendarDetailSchema>;
export type BusinessDayCheckResult = z.infer<typeof BusinessDayCheckResultSchema>;
