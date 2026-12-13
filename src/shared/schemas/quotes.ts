import { z } from 'zod';
import { UserRefSchema, VersionSchema, IsoCurrencySchema } from './billing-catalog';
import { EstadoFacturaSchema } from './billing-enums';
import { AccesoViaSchema } from './clients';
import { PaginationMetaSchema, PaginationQuerySchema } from './common';
import { BusinessDateSchema } from './subscriptions';

/**
 * Presupuestos (FR-86, RB-34) y piezas de documento compartidas con facturas (líneas, desglose de impuestos).
 * Cantidades ×100 (`1,50 uds = 150`), importes en céntimos enteros y porcentajes en puntos básicos.
 */

/* ------------------------------------------------------------------------------------------------
 * Líneas de documento (reutilizadas por quotes.ts e invoices.ts)
 * ---------------------------------------------------------------------------------------------- */

export const DocumentLineInputSchema = z.object({
  conceptoCatalogoId: z.string().uuid('El identificador del concepto de catálogo no es válido.').nullable().optional(),
  descripcion: z
    .string({ error: 'La descripción de la línea es obligatoria.' })
    .trim()
    .min(2, 'La descripción de la línea es obligatoria.')
    .max(300, 'La descripción de la línea no puede superar 300 caracteres.'),
  cantidadX100: z
    .number({ error: 'La cantidad debe ser un número.' })
    .int('La cantidad admite como máximo 2 decimales.')
    .min(1, 'La cantidad debe ser mayor que cero.')
    .max(100_000_000, 'La cantidad excede el máximo permitido.'),
  precioUnitarioCents: z
    .number({ error: 'El precio unitario debe ser un número.' })
    .int('El precio unitario debe expresarse en céntimos enteros.')
    .min(0, 'El precio unitario no puede ser negativo.')
    .max(1_000_000_000, 'El precio unitario excede el máximo permitido.'),
  descuentoBps: z
    .number({ error: 'El descuento debe ser un número.' })
    .int('El descuento debe expresarse en puntos básicos enteros.')
    .min(0, 'El descuento debe estar entre 0 % y 100 %.')
    .max(10_000, 'El descuento debe estar entre 0 % y 100 %.')
    .default(0),
  impuestoBps: z
    .number({ error: 'El impuesto debe ser un número.' })
    .int('El impuesto debe expresarse en puntos básicos enteros.')
    .min(0, 'El impuesto debe estar entre 0 % y 100 %.')
    .max(10_000, 'El impuesto debe estar entre 0 % y 100 %.')
    .default(2100),
});

export const DocumentLineSchema = z.object({
  id: z.string(),
  orden: z.number().int(),
  conceptoCatalogoId: z.string().nullable(),
  descripcion: z.string(),
  cantidadX100: z.number().int(),
  precioUnitarioCents: z.number().int(),
  descuentoBps: z.number().int(),
  impuestoBps: z.number().int(),
  importeBrutoCents: z.number().int(),
  importeDescuentoCents: z.number().int(),
  baseImponibleCents: z.number().int(),
  importeImpuestoCents: z.number().int(),
  totalLineaCents: z.number().int(),
});

export const TaxBreakdownItemSchema = z.object({
  impuestoBps: z.number().int(),
  baseImponibleCents: z.number().int(),
  importeImpuestoCents: z.number().int(),
});

const NotasSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z.string().trim().max(1000, 'Las notas no pueden superar 1000 caracteres.').nullable().optional(),
);

const LineasPresupuestoSchema = z
  .array(DocumentLineInputSchema, { error: 'Debe añadir al menos una línea al presupuesto.' })
  .min(1, 'Debe añadir al menos una línea al presupuesto.')
  .max(100, 'Un presupuesto admite como máximo 100 líneas.');

const OptionalUuid = (label: string) => z.string().uuid(`El identificador de ${label} no es válido.`).nullable().optional();

/* ------------------------------------------------------------------------------------------------
 * Peticiones
 * ---------------------------------------------------------------------------------------------- */

export const EstadoPresupuestoSchema = z.enum(['BORRADOR', 'ENVIADO', 'ACEPTADO', 'RECHAZADO', 'CADUCADO'], {
  error: 'Seleccione un estado de presupuesto válido.',
});

export const PresupuestoAccionSchema = z.enum(['editar', 'enviar', 'aceptar', 'rechazar', 'caducar', 'convertir']);

export const CreateQuoteRequestSchema = z
  .object({
    clienteId: z.string({ error: 'Seleccione un cliente.' }).uuid('El identificador de cliente no es válido.'),
    fechaCreacion: BusinessDateSchema.optional(),
    fechaValidez: BusinessDateSchema,
    divisa: IsoCurrencySchema.optional(),
    categoriaFacturaId: OptionalUuid('categoría'),
    centroCosteId: OptionalUuid('centro de coste'),
    notas: NotasSchema,
    lineas: LineasPresupuestoSchema,
  })
  .refine((q) => q.fechaCreacion === undefined || q.fechaValidez >= q.fechaCreacion, {
    message: 'La fecha de validez no puede ser anterior a la fecha de creación.',
    path: ['fechaValidez'],
  });

export const UpdateQuoteRequestSchema = z.object({
  version: VersionSchema,
  fechaValidez: BusinessDateSchema.optional(),
  divisa: IsoCurrencySchema.optional(),
  categoriaFacturaId: OptionalUuid('categoría'),
  centroCosteId: OptionalUuid('centro de coste'),
  notas: NotasSchema,
  lineas: LineasPresupuestoSchema.optional(),
});

export const QuoteVersionRequestSchema = z.object({ version: VersionSchema });

export const AcceptQuoteRequestSchema = z.object({
  version: VersionSchema,
  evidenciaAceptacion: z
    .string({ error: 'Registre la evidencia de aceptación del cliente (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'Registre la evidencia de aceptación del cliente (mínimo 5 caracteres).')
    .max(500, 'La evidencia no puede superar 500 caracteres.'),
});

export const RejectQuoteRequestSchema = z.object({
  version: VersionSchema,
  motivo: z
    .string({ error: 'Indique el motivo del rechazo (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'Indique el motivo del rechazo (mínimo 5 caracteres).')
    .max(500, 'El motivo no puede superar 500 caracteres.'),
});

export const ConvertQuoteRequestSchema = z.object({
  fechaVencimiento: BusinessDateSchema.optional(),
  notas: NotasSchema,
});

export const QuotesListQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(100, 'La búsqueda no puede superar 100 caracteres.').optional(),
  clienteId: z.string().uuid('El identificador de cliente no es válido.').optional(),
  estado: EstadoPresupuestoSchema.optional(),
  divisa: IsoCurrencySchema.optional(),
  fechaDesde: BusinessDateSchema.optional(),
  fechaHasta: BusinessDateSchema.optional(),
});

/* ------------------------------------------------------------------------------------------------
 * DTOs
 * ---------------------------------------------------------------------------------------------- */

export const QuoteSummarySchema = z.object({
  id: z.string(),
  numeroPresupuesto: z.string(),
  clienteId: z.string(),
  clienteNombre: z.string(),
  estado: EstadoPresupuestoSchema,
  fechaCreacion: z.string(),
  fechaValidez: z.string(),
  divisa: z.string(),
  importeTotalCents: z.number().int(),
  caducadoPorFecha: z.boolean(),
  facturaConvertidaId: z.string().nullable(),
  facturaConvertidaNumero: z.string().nullable(),
  accesoVia: AccesoViaSchema,
  version: z.number().int(),
  updatedAt: z.string(),
});

export const QuoteDetailSchema = QuoteSummarySchema.extend({
  categoriaFacturaId: z.string().nullable(),
  categoriaNombre: z.string().nullable(),
  centroCosteId: z.string().nullable(),
  centroCosteNombre: z.string().nullable(),
  subtotalBrutoCents: z.number().int(),
  totalDescuentoCents: z.number().int(),
  baseImponibleCents: z.number().int(),
  totalImpuestosCents: z.number().int(),
  notas: z.string().nullable(),
  evidenciaAceptacion: z.string().nullable(),
  motivoRechazo: z.string().nullable(),
  fechaEnvio: z.string().nullable(),
  fechaResolucion: z.string().nullable(),
  resueltoPor: UserRefSchema.nullable(),
  creadoPor: UserRefSchema,
  facturaConvertidaEstado: EstadoFacturaSchema.nullable(),
  desgloseImpuestos: z.array(TaxBreakdownItemSchema),
  lineas: z.array(DocumentLineSchema),
  operacionesPermitidas: z.array(PresupuestoAccionSchema),
  createdAt: z.string(),
});

export const QuoteResponseSchema = z.object({ quote: QuoteDetailSchema });
export const QuotesListResponseSchema = z.object({ items: z.array(QuoteSummarySchema), pagination: PaginationMetaSchema });

export type DocumentLineInput = z.infer<typeof DocumentLineInputSchema>;
export type DocumentLine = z.infer<typeof DocumentLineSchema>;
export type TaxBreakdownItem = z.infer<typeof TaxBreakdownItemSchema>;
export type EstadoPresupuesto = z.infer<typeof EstadoPresupuestoSchema>;
export type PresupuestoAccionDto = z.infer<typeof PresupuestoAccionSchema>;
export type CreateQuoteRequest = z.infer<typeof CreateQuoteRequestSchema>;
export type UpdateQuoteRequest = z.infer<typeof UpdateQuoteRequestSchema>;
export type QuoteVersionRequest = z.infer<typeof QuoteVersionRequestSchema>;
export type AcceptQuoteRequest = z.infer<typeof AcceptQuoteRequestSchema>;
export type RejectQuoteRequest = z.infer<typeof RejectQuoteRequestSchema>;
export type ConvertQuoteRequest = z.infer<typeof ConvertQuoteRequestSchema>;
export type QuotesListQuery = z.infer<typeof QuotesListQuerySchema>;
export type QuoteSummary = z.infer<typeof QuoteSummarySchema>;
export type QuoteDetail = z.infer<typeof QuoteDetailSchema>;
export type QuotesListResponse = z.infer<typeof QuotesListResponseSchema>;
