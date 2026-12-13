import { z } from 'zod';
import { PaginationMetaSchema, PaginationQuerySchema } from './common';
import { BusinessDateSchema } from './subscriptions';

/**
 * Configuración de facturación, catálogo de conceptos (FR-57), categorías personalizadas (FR-22, NFR-17),
 * centros de coste (FR-23), tasas de cambio históricas (FR-29, FR-30) y series de numeración (FR-51).
 * Importes en céntimos enteros, porcentajes en puntos básicos y tasas en micros (escala 1_000_000).
 */

export const VersionSchema = z
  .number({ error: 'Falta la versión del registro (concurrencia optimista).' })
  .int('La versión debe ser un número entero.')
  .min(1, 'La versión debe ser mayor o igual que 1.');

export const IsoCurrencySchema = z
  .string({ error: 'Indique una divisa ISO-4217 de 3 letras (p. ej. EUR, USD, CHF).' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Indique una divisa ISO-4217 de 3 letras (p. ej. EUR, USD, CHF).');

export const BasisPointsSchema = (label: string) =>
  z
    .number({ error: `${label} debe ser un número.` })
    .int(`${label} debe expresarse en puntos básicos enteros.`)
    .min(0, `${label} debe estar entre 0 % y 100 %.`)
    .max(10_000, `${label} debe estar entre 0 % y 100 %.`);

const queryBool = z.enum(['true', 'false'], { error: 'El filtro debe ser true o false.' });

const optionalText = (max: number, label: string) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(max, `${label} no puede superar ${max} caracteres.`).nullable().optional(),
  );

const CodeSchema = (label: string) =>
  z
    .string({ error: `El código ${label} es obligatorio.` })
    .trim()
    .min(2, `El código ${label} debe tener al menos 2 caracteres.`)
    .max(32, `El código ${label} no puede superar 32 caracteres.`)
    .regex(/^[A-Z0-9_-]+$/i, `El código ${label} solo admite letras, números, guiones y guiones bajos.`)
    .transform((v) => v.toUpperCase());

const MotivoSchema = z
  .string({ error: 'Indique el motivo (mínimo 5 caracteres).' })
  .trim()
  .min(5, 'Indique el motivo (mínimo 5 caracteres).')
  .max(500, 'El motivo no puede superar 500 caracteres.');

/* ------------------------------------------------------------------------------------------------
 * Conceptos de catálogo (FR-57)
 * ---------------------------------------------------------------------------------------------- */

const ConceptNombreSchema = z
  .string({ error: 'El nombre del concepto es obligatorio.' })
  .trim()
  .min(2, 'El nombre del concepto debe tener al menos 2 caracteres.')
  .max(120, 'El nombre del concepto no puede superar 120 caracteres.');

const ConceptDescripcionSchema = z
  .string({ error: 'La descripción del concepto es obligatoria.' })
  .trim()
  .min(3, 'La descripción debe tener al menos 3 caracteres.')
  .max(500, 'La descripción no puede superar 500 caracteres.');

const PrecioBaseSchema = z
  .number({ error: 'El precio base debe ser un número.' })
  .int('El precio base debe expresarse en céntimos enteros.')
  .min(0, 'El precio base no puede ser negativo.')
  .max(1_000_000_000, 'El precio base excede el máximo permitido.');

export const CreateConceptRequestSchema = z.object({
  codigo: CodeSchema('del concepto'),
  nombre: ConceptNombreSchema,
  descripcion: ConceptDescripcionSchema,
  precioBaseCents: PrecioBaseSchema,
  divisa: IsoCurrencySchema.default('EUR'),
  impuestoDefectoBps: BasisPointsSchema('El impuesto por defecto').default(2100),
  categoriaFacturaId: z.string().uuid('El identificador de categoría no es válido.').nullable().optional(),
});

export const UpdateConceptRequestSchema = z.object({
  version: VersionSchema,
  codigo: CodeSchema('del concepto').optional(),
  nombre: ConceptNombreSchema.optional(),
  descripcion: ConceptDescripcionSchema.optional(),
  precioBaseCents: PrecioBaseSchema.optional(),
  divisa: IsoCurrencySchema.optional(),
  impuestoDefectoBps: BasisPointsSchema('El impuesto por defecto').optional(),
  categoriaFacturaId: z.string().uuid('El identificador de categoría no es válido.').nullable().optional(),
});

export const DeactivateConceptRequestSchema = z.object({ version: VersionSchema, motivo: MotivoSchema });
export const StatusVersionRequestSchema = z.object({ version: VersionSchema });

export const ConceptsListQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(100, 'La búsqueda no puede superar 100 caracteres.').optional(),
  activo: queryBool.optional(),
  categoriaId: z.string().uuid('El identificador de categoría no es válido.').optional(),
});

/* ------------------------------------------------------------------------------------------------
 * Categorías personalizadas (FR-22, NFR-17)
 * ---------------------------------------------------------------------------------------------- */

const CategoryNombreSchema = z
  .string({ error: 'El nombre de la categoría es obligatorio.' })
  .trim()
  .min(2, 'El nombre de la categoría debe tener al menos 2 caracteres.')
  .max(80, 'El nombre de la categoría no puede superar 80 caracteres.');

export const CreateBillingCategoryRequestSchema = z.object({
  nombre: CategoryNombreSchema,
  descripcion: optionalText(300, 'La descripción'),
});

export const UpdateBillingCategoryRequestSchema = z.object({
  version: VersionSchema,
  nombre: CategoryNombreSchema.optional(),
  descripcion: optionalText(300, 'La descripción'),
});

export const CategoriesListQuerySchema = z.object({ activa: queryBool.optional() });

/* ------------------------------------------------------------------------------------------------
 * Centros de coste por cliente (FR-23)
 * ---------------------------------------------------------------------------------------------- */

const CostCenterNombreSchema = z
  .string({ error: 'El nombre del centro de coste es obligatorio.' })
  .trim()
  .min(2, 'El nombre del centro de coste debe tener al menos 2 caracteres.')
  .max(120, 'El nombre del centro de coste no puede superar 120 caracteres.');

export const CreateCostCenterRequestSchema = z.object({
  codigo: CodeSchema('del centro de coste'),
  nombre: CostCenterNombreSchema,
  descripcion: optionalText(300, 'La descripción'),
});

export const UpdateCostCenterRequestSchema = z.object({
  version: VersionSchema,
  codigo: CodeSchema('del centro de coste').optional(),
  nombre: CostCenterNombreSchema.optional(),
  descripcion: optionalText(300, 'La descripción'),
});

/* ------------------------------------------------------------------------------------------------
 * Tasas de cambio históricas (FR-29, FR-30, NFR-21, A-04)
 * ---------------------------------------------------------------------------------------------- */

export const CreateExchangeRateRequestSchema = z.object({
  divisaOrigen: IsoCurrencySchema,
  divisaDestino: IsoCurrencySchema.default('EUR'),
  tasaMicros: z
    .number({ error: 'La tasa debe ser un número entero en micros (1,045000 = 1045000).' })
    .int('La tasa debe expresarse en micros enteros (1,045000 = 1045000).')
    .min(1, 'La tasa de cambio debe ser mayor que cero.')
    .max(1_000_000_000_000, 'La tasa de cambio excede el máximo permitido.'),
  fechaRegistro: BusinessDateSchema,
  fuente: optionalText(150, 'La fuente'),
});

export const ExchangeRatesListQuerySchema = PaginationQuerySchema.extend({
  divisaOrigen: IsoCurrencySchema.optional(),
  divisaDestino: IsoCurrencySchema.optional(),
});

/* ------------------------------------------------------------------------------------------------
 * Series de numeración (FR-51, NFR-34, RB-14)
 * ---------------------------------------------------------------------------------------------- */

export const TipoDocumentoSerieSchema = z.enum(['FACTURA', 'RECTIFICATIVA', 'PRESUPUESTO'], {
  error: 'Seleccione un tipo de documento válido (FACTURA, RECTIFICATIVA o PRESUPUESTO).',
});

export const CreateSeriesRequestSchema = z.object({
  anio: z
    .number({ error: 'El año debe ser un número.' })
    .int('El año debe ser un número entero.')
    .min(2000, 'El año debe estar entre 2000 y 9999.')
    .max(9999, 'El año debe estar entre 2000 y 9999.'),
  tipoDocumento: TipoDocumentoSerieSchema,
  prefijo: z
    .string({ error: 'El prefijo es obligatorio.' })
    .trim()
    .min(2, 'El prefijo debe tener entre 2 y 12 caracteres.')
    .max(12, 'El prefijo debe tener entre 2 y 12 caracteres.')
    .regex(/^[A-Z0-9]+$/i, 'El prefijo solo admite letras y números (sin espacios ni guiones).')
    .transform((v) => v.toUpperCase()),
});

export const UpdateSeriesRequestSchema = z.object({ activa: z.boolean({ error: 'Indique si la serie queda activa.' }) });

export const SeriesListQuerySchema = z.object({
  anio: z.coerce.number({ error: 'El año debe ser un número.' }).int().min(2000).max(9999).optional(),
  tipoDocumento: TipoDocumentoSerieSchema.optional(),
  activa: queryBool.optional(),
});

/* ------------------------------------------------------------------------------------------------
 * DTOs públicos
 * ---------------------------------------------------------------------------------------------- */

export const UserRefSchema = z.object({ id: z.string(), nombre: z.string(), email: z.string() });

export const BillingConfigPublicSchema = z.object({
  id: z.string(),
  nombreEmpresa: z.string(),
  identificacionFiscal: z.string(),
  direccionFiscal: z.string(),
  codigoPostal: z.string().nullable(),
  ciudad: z.string(),
  pais: z.string(),
  divisaBase: z.string(),
  emailContacto: z.string(),
  telefonoContacto: z.string().nullable(),
  plazoPagoDefectoDias: z.number().int(),
  umbralAprobacionImporteCents: z.number().int(),
  umbralAprobacionDescuentoBps: z.number().int(),
  umbralAutoaprobacionCents: z.number().int(),
  version: z.number().int(),
  updatedAt: z.string(),
});

export const ConceptoCatalogoPublicSchema = z.object({
  id: z.string(),
  codigo: z.string(),
  nombre: z.string(),
  descripcion: z.string(),
  precioBaseCents: z.number().int(),
  divisa: z.string(),
  impuestoDefectoBps: z.number().int(),
  categoriaFacturaId: z.string().nullable(),
  categoriaNombre: z.string().nullable(),
  activo: z.boolean(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CategoriaFacturaPublicSchema = z.object({
  id: z.string(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
  activa: z.boolean(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CentroCostePublicSchema = z.object({
  id: z.string(),
  clienteId: z.string(),
  codigo: z.string(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
  activo: z.boolean(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const TasaCambioPublicSchema = z.object({
  id: z.string(),
  divisaOrigen: z.string(),
  divisaDestino: z.string(),
  tasaMicros: z.number().int(),
  tasaDecimal: z.string(),
  fechaRegistro: z.string(),
  fuente: z.string().nullable(),
  registradoPor: UserRefSchema,
  createdAt: z.string(),
});

export const SerieNumeracionPublicSchema = z.object({
  id: z.string(),
  anio: z.number().int(),
  tipoDocumento: TipoDocumentoSerieSchema,
  prefijo: z.string(),
  ultimoNumero: z.number().int(),
  /** Número que se asignaría en la próxima emisión (informativo; nunca se reserva). */
  siguienteNumero: z.string(),
  activa: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const BillingConfigResponseSchema = z.object({ config: BillingConfigPublicSchema });
export const ConceptResponseSchema = z.object({ concept: ConceptoCatalogoPublicSchema });
export const ConceptsListResponseSchema = z.object({ items: z.array(ConceptoCatalogoPublicSchema), pagination: PaginationMetaSchema });
export const CategoryResponseSchema = z.object({ category: CategoriaFacturaPublicSchema });
export const CategoriesListResponseSchema = z.object({ items: z.array(CategoriaFacturaPublicSchema) });
export const CostCenterResponseSchema = z.object({ costCenter: CentroCostePublicSchema });
export const CostCentersListResponseSchema = z.object({ items: z.array(CentroCostePublicSchema) });
export const ExchangeRateResponseSchema = z.object({ exchangeRate: TasaCambioPublicSchema });
export const ExchangeRatesListResponseSchema = z.object({ items: z.array(TasaCambioPublicSchema), pagination: PaginationMetaSchema });
export const SeriesResponseSchema = z.object({ series: SerieNumeracionPublicSchema });
export const SeriesListResponseSchema = z.object({ items: z.array(SerieNumeracionPublicSchema) });

export type CreateConceptRequest = z.infer<typeof CreateConceptRequestSchema>;
export type UpdateConceptRequest = z.infer<typeof UpdateConceptRequestSchema>;
export type DeactivateConceptRequest = z.infer<typeof DeactivateConceptRequestSchema>;
export type StatusVersionRequest = z.infer<typeof StatusVersionRequestSchema>;
export type ConceptsListQuery = z.infer<typeof ConceptsListQuerySchema>;
export type CreateBillingCategoryRequest = z.infer<typeof CreateBillingCategoryRequestSchema>;
export type UpdateBillingCategoryRequest = z.infer<typeof UpdateBillingCategoryRequestSchema>;
export type CategoriesListQuery = z.infer<typeof CategoriesListQuerySchema>;
export type CreateCostCenterRequest = z.infer<typeof CreateCostCenterRequestSchema>;
export type UpdateCostCenterRequest = z.infer<typeof UpdateCostCenterRequestSchema>;
export type CreateExchangeRateRequest = z.infer<typeof CreateExchangeRateRequestSchema>;
export type ExchangeRatesListQuery = z.infer<typeof ExchangeRatesListQuerySchema>;
export type TipoDocumentoSerie = z.infer<typeof TipoDocumentoSerieSchema>;
export type CreateSeriesRequest = z.infer<typeof CreateSeriesRequestSchema>;
export type UpdateSeriesRequest = z.infer<typeof UpdateSeriesRequestSchema>;
export type SeriesListQuery = z.infer<typeof SeriesListQuerySchema>;
export type UserRefDto = z.infer<typeof UserRefSchema>;
export type BillingConfigPublic = z.infer<typeof BillingConfigPublicSchema>;
export type ConceptoCatalogoPublic = z.infer<typeof ConceptoCatalogoPublicSchema>;
export type CategoriaFacturaPublic = z.infer<typeof CategoriaFacturaPublicSchema>;
export type CentroCostePublic = z.infer<typeof CentroCostePublicSchema>;
export type TasaCambioPublic = z.infer<typeof TasaCambioPublicSchema>;
export type SerieNumeracionPublic = z.infer<typeof SerieNumeracionPublicSchema>;
export type ConceptsListResponse = z.infer<typeof ConceptsListResponseSchema>;
export type ExchangeRatesListResponse = z.infer<typeof ExchangeRatesListResponseSchema>;
