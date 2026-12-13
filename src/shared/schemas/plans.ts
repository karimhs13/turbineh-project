import { z } from 'zod';

/**
 * Planes tarifarios y tramos anuales (Módulo 3, FR-47, NFR-33, RB-30).
 * Todas las tarifas y umbrales se expresan en **céntimos enteros** (cuota mensual en el caso de tarifas).
 * Compartido por Hono (validación en servidor) y React (formularios y tipado del cliente HTTP).
 */

export const PeriodicidadBaseSchema = z.enum(['MENSUAL', 'TRIMESTRAL', 'ANUAL'], {
  error: 'Seleccione una periodicidad válida (MENSUAL, TRIMESTRAL o ANUAL).',
});

export const CurrencyCodeSchema = z
  .string({ error: 'Indique una divisa ISO-4217 de 3 letras (p. ej. EUR, USD, CHF).' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Indique una divisa ISO-4217 de 3 letras (p. ej. EUR, USD, CHF).');

export const CentsNonNegativeSchema = z
  .number({ error: 'El importe debe ser un número.' })
  .int('El importe en céntimos debe ser un entero.')
  .min(0, 'El importe no puede ser negativo.')
  .max(999_999_999_999, 'El importe excede el máximo permitido.');

const TIER_RANGE_MESSAGE = 'El umbral máximo debe ser estrictamente superior al umbral mínimo.';

const TierNombreSchema = z
  .string({ error: 'El nombre del tramo es obligatorio.' })
  .trim()
  .min(2, 'El nombre del tramo debe tener al menos 2 caracteres.')
  .max(100, 'El nombre del tramo no puede superar 100 caracteres.');

const TierOrdenSchema = z
  .number({ error: 'El orden debe ser un número.' })
  .int('El orden debe ser un número entero.')
  .min(1, 'El orden mínimo es 1.')
  .max(100, 'El orden máximo es 100.');

export const CreateTierInputSchema = z
  .object({
    nombre: TierNombreSchema,
    umbralMinimoCents: CentsNonNegativeSchema,
    umbralMaximoCents: CentsNonNegativeSchema.nullable().default(null),
    tarifaAplicableCents: CentsNonNegativeSchema,
    orden: TierOrdenSchema.optional(),
  })
  .refine((t) => t.umbralMaximoCents === null || t.umbralMaximoCents > t.umbralMinimoCents, {
    message: TIER_RANGE_MESSAGE,
    path: ['umbralMaximoCents'],
  });

export const UpdateTierRequestSchema = z
  .object({
    nombre: TierNombreSchema.optional(),
    umbralMinimoCents: CentsNonNegativeSchema.optional(),
    umbralMaximoCents: CentsNonNegativeSchema.nullable().optional(),
    tarifaAplicableCents: CentsNonNegativeSchema.optional(),
    orden: TierOrdenSchema.optional(),
  })
  .refine(
    (t) =>
      t.umbralMinimoCents === undefined ||
      t.umbralMaximoCents === undefined ||
      t.umbralMaximoCents === null ||
      t.umbralMaximoCents > t.umbralMinimoCents,
    { message: TIER_RANGE_MESSAGE, path: ['umbralMaximoCents'] },
  )
  .refine((t) => Object.values(t).some((v) => v !== undefined), { message: 'Indique al menos un campo a modificar.' });

export const DeactivateTierRequestSchema = z.object({
  motivo: z
    .string({ error: 'Indique un motivo de al menos 5 caracteres.' })
    .trim()
    .min(5, 'Indique un motivo de al menos 5 caracteres.')
    .max(500, 'El motivo no puede superar 500 caracteres.'),
});

const PlanNombreSchema = z
  .string({ error: 'El nombre del plan es obligatorio.' })
  .trim()
  .min(2, 'El nombre del plan debe tener al menos 2 caracteres.')
  .max(120, 'El nombre del plan no puede superar 120 caracteres.');

const DescripcionSchema = z.string().trim().max(500, 'La descripción no puede superar 500 caracteres.').nullable().optional();

const VersionSchema = z
  .number({ error: 'Falta la versión de la ficha (concurrencia optimista).' })
  .int('La versión debe ser un número entero.')
  .min(1, 'La versión debe ser mayor o igual que 1.');

export const CreatePlanRequestSchema = z.object({
  codigo: z
    .string({ error: 'El código del plan es obligatorio.' })
    .trim()
    .min(2, 'El código debe tener al menos 2 caracteres.')
    .max(32, 'El código no puede superar 32 caracteres.')
    .regex(/^[A-Za-z0-9_-]+$/, 'El código solo puede contener letras, números, guiones y guiones bajos.')
    .transform((v) => v.toUpperCase()),
  nombre: PlanNombreSchema,
  descripcion: DescripcionSchema,
  periodicidadBase: PeriodicidadBaseSchema.default('MENSUAL'),
  tarifaEstandarCents: CentsNonNegativeSchema,
  divisa: CurrencyCodeSchema.default('EUR'),
  tramos: z.array(CreateTierInputSchema).max(20, 'Un plan no puede tener más de 20 tramos iniciales.').optional(),
});

export const UpdatePlanRequestSchema = z.object({
  nombre: PlanNombreSchema.optional(),
  descripcion: DescripcionSchema,
  periodicidadBase: PeriodicidadBaseSchema.optional(),
  tarifaEstandarCents: CentsNonNegativeSchema.optional(),
  divisa: CurrencyCodeSchema.optional(),
  version: VersionSchema,
});

export const DeprecatePlanRequestSchema = z.object({
  version: VersionSchema,
  motivo: z
    .string({ error: 'Indique un motivo de al menos 5 caracteres.' })
    .trim()
    .min(5, 'Indique un motivo de al menos 5 caracteres.')
    .max(500, 'El motivo no puede superar 500 caracteres.'),
});

export const PlansListQuerySchema = z.object({
  vigente: z.enum(['true', 'false'], { error: 'El filtro «vigente» debe ser true o false.' }).optional(),
  q: z.string().trim().max(100, 'El texto de búsqueda no puede superar 100 caracteres.').optional(),
});

/* ------------------------------------------------------------------------------------------------
 * DTOs de respuesta
 * ---------------------------------------------------------------------------------------------- */

export const TramoAnualPublicSchema = z.object({
  id: z.string(),
  planTarifarioId: z.string(),
  nombre: z.string(),
  umbralMinimoCents: z.number().int(),
  umbralMaximoCents: z.number().int().nullable(),
  tarifaAplicableCents: z.number().int(),
  orden: z.number().int(),
  activo: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const PlanTarifarioPublicSchema = z.object({
  id: z.string(),
  codigo: z.string(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
  periodicidadBase: PeriodicidadBaseSchema,
  tarifaEstandarCents: z.number().int(),
  divisa: z.string(),
  vigente: z.boolean(),
  creadoPorUsuarioId: z.string(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
  tramos: z.array(TramoAnualPublicSchema),
  suscripcionesVivasCount: z.number().int().nonnegative(),
});

export const PlansListResponseSchema = z.object({ items: z.array(PlanTarifarioPublicSchema) });
export const PlanResponseSchema = z.object({ plan: PlanTarifarioPublicSchema });
export const TierResponseSchema = z.object({ tier: TramoAnualPublicSchema });

export type PeriodicidadBase = z.infer<typeof PeriodicidadBaseSchema>;
export type CreateTierInput = z.infer<typeof CreateTierInputSchema>;
export type UpdateTierRequest = z.infer<typeof UpdateTierRequestSchema>;
export type DeactivateTierRequest = z.infer<typeof DeactivateTierRequestSchema>;
export type CreatePlanRequest = z.infer<typeof CreatePlanRequestSchema>;
export type UpdatePlanRequest = z.infer<typeof UpdatePlanRequestSchema>;
export type DeprecatePlanRequest = z.infer<typeof DeprecatePlanRequestSchema>;
export type PlansListQuery = z.infer<typeof PlansListQuerySchema>;
export type TramoAnualPublic = z.infer<typeof TramoAnualPublicSchema>;
export type PlanTarifarioPublic = z.infer<typeof PlanTarifarioPublicSchema>;
