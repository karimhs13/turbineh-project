import { z } from 'zod';
import { UserRefSchema, VersionSchema } from './billing-catalog';
import { EstadoClienteSchema } from './clients';
import { FiscalEmissionSnapshotSchema, InvoiceDetailSchema, TaxBreakdownItemSchema } from './invoices';
import { BusinessDateSchema } from './subscriptions';

/**
 * Contratos compartidos para Facturas Rectificativas / Notas de Crédito (FR-87, RB-07, RB-14, RB-15, RB-22).
 * Todos los importes van en céntimos enteros (`INTEGER`); los porcentajes en puntos básicos (`0..10000`).
 */

export const TipoRectificacionEnum = z.enum(['TOTAL', 'PARCIAL']);
export const EstadoRectificativaEnum = z.enum(['PENDIENTE_APROBACION', 'EMITIDA', 'RECHAZADA']);

const UuidSchema = z.string().uuid('El identificador no es válido.');

export const CreditNoteLineInputSchema = z.object({
  descripcion: z
    .string({ error: 'La descripción de la línea es obligatoria.' })
    .trim()
    .min(2, 'La descripción de la línea debe tener al menos 2 caracteres.')
    .max(300, 'La descripción de la línea no puede superar 300 caracteres.'),
  cantidadX100: z
    .number({ error: 'La cantidad debe ser un entero (unidades × 100).' })
    .int('La cantidad debe ser un entero (unidades × 100).')
    .positive('La cantidad debe ser mayor que cero.'),
  precioUnitarioCents: z
    .number({ error: 'El precio unitario debe ser un entero en céntimos.' })
    .int('El precio unitario debe ser un entero en céntimos.')
    .nonnegative('El precio unitario no puede ser negativo.'),
  descuentoBps: z
    .number({ error: 'El descuento debe ser un entero en puntos básicos (0..10000).' })
    .int('El descuento debe ser un entero en puntos básicos.')
    .min(0, 'El descuento no puede ser negativo.')
    .max(10_000, 'El descuento no puede superar el 100 %.')
    .default(0),
  impuestoBps: z
    .number({ error: 'El impuesto debe ser un entero en puntos básicos (0..10000).' })
    .int('El impuesto debe ser un entero en puntos básicos.')
    .min(0, 'El impuesto no puede ser negativo.')
    .max(10_000, 'El impuesto no puede superar el 100 %.')
    .default(2100),
});

export const CreditNoteLineSchema = z.object({
  id: z.string(),
  orden: z.number().int().positive(),
  descripcion: z.string(),
  cantidadX100: z.number().int().positive(),
  precioUnitarioCents: z.number().int().nonnegative(),
  descuentoBps: z.number().int().min(0).max(10_000),
  impuestoBps: z.number().int().min(0).max(10_000),
  importeBrutoCents: z.number().int().nonnegative(),
  importeDescuentoCents: z.number().int().nonnegative(),
  baseImponibleCents: z.number().int().nonnegative(),
  importeImpuestoCents: z.number().int().nonnegative(),
  totalLineaCents: z.number().int().nonnegative(),
});

export const CreateCreditNoteRequestSchema = z
  .object({
    tipoRectificacion: TipoRectificacionEnum,
    motivo: z
      .string({ error: 'Indique el motivo legal de la rectificación (mínimo 10 caracteres).' })
      .trim()
      .min(10, 'Indique el motivo legal de la rectificación (mínimo 10 caracteres).')
      .max(500, 'El motivo no puede superar 500 caracteres.'),
    lineas: z.array(CreditNoteLineInputSchema).max(100, 'Una rectificativa admite como máximo 100 líneas.').optional(),
  })
  .superRefine((data, ctx) => {
    if (data.tipoRectificacion === 'TOTAL') {
      if (data.lineas !== undefined && data.lineas.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['lineas'],
          message: 'En una rectificativa TOTAL las líneas se calculan automáticamente desde la factura original y no deben enviarse.',
        });
      }
    } else if (data.lineas === undefined || data.lineas.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['lineas'],
        message: 'Una rectificativa PARCIAL debe incluir al menos una línea de abono.',
      });
    }
  });

export const ApproveAndEmitCreditNoteRequestSchema = z.object({
  version: VersionSchema,
  fechaEmision: BusinessDateSchema.optional(),
  serieNumeracionId: UuidSchema.optional(),
  comentarios: z.string().trim().max(500, 'Los comentarios no pueden superar 500 caracteres.').optional(),
});

export const RejectCreditNoteRequestSchema = z.object({
  version: VersionSchema,
  comentarios: z
    .string({ error: 'Indique el motivo del rechazo (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'Indique el motivo del rechazo (mínimo 5 caracteres).')
    .max(500, 'Los comentarios no pueden superar 500 caracteres.'),
});

export const CreditNotesListQuerySchema = z.object({
  estado: EstadoRectificativaEnum.optional(),
  clienteId: UuidSchema.optional(),
  facturaOriginalId: UuidSchema.optional(),
  q: z.string().trim().max(100, 'La búsqueda no puede superar 100 caracteres.').optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const CreditNoteSummaryItemSchema = z.object({
  id: z.string(),
  facturaOriginalId: z.string(),
  facturaOriginalNumero: z.string().nullable(),
  cliente: z.object({
    id: z.string(),
    nombreComercial: z.string(),
    estado: EstadoClienteSchema,
  }),
  numeroRectificativa: z.string().nullable(),
  tipoRectificacion: TipoRectificacionEnum,
  estado: EstadoRectificativaEnum,
  fechaEmision: z.string().nullable(),
  motivo: z.string(),
  divisa: z.string(),
  subtotalBrutoCents: z.number().int(),
  totalDescuentoCents: z.number().int(),
  baseImponibleCents: z.number().int(),
  totalImpuestosCents: z.number().int(),
  importeRectificacionCents: z.number().int(),
  tasaCambioMicrosSnapshot: z.number().int().nullable(),
  monedaBaseSnapshot: z.string().nullable(),
  importeMonedaBaseCents: z.number().int().nullable(),
  saldoFacturaAntesCents: z.number().int().nullable(),
  saldoFacturaDespuesCents: z.number().int().nullable(),
  saldoFavorClienteCents: z.number().int().nonnegative(),
  pdfDocumentId: z.string().nullable(),
  solicitadoPor: UserRefSchema,
  solicitadoEn: z.string(),
  resueltoPor: UserRefSchema.nullable(),
  resueltoEn: z.string().nullable(),
  comentariosResolucion: z.string().nullable(),
  emitidaEn: z.string().nullable(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const CreditNoteDetailSchema = CreditNoteSummaryItemSchema.extend({
  datosFiscalesEmision: FiscalEmissionSnapshotSchema.nullable(),
  desgloseImpuestos: z.array(TaxBreakdownItemSchema),
  lineas: z.array(CreditNoteLineSchema),
});

export const InvoiceCreditNotesSummarySchema = z.object({
  importeOriginalCents: z.number().int().nonnegative(),
  totalRectificadoCents: z.number().int().nonnegative(),
  importeRectificableRestanteCents: z.number().int().nonnegative(),
  saldoPendienteCents: z.number().int().nonnegative(),
  saldoFavorClienteCents: z.number().int().nonnegative(),
  divisa: z.string(),
  puedeSolicitarRectificativa: z.boolean(),
});

export const CreditNoteResponseSchema = z.object({
  creditNote: CreditNoteDetailSchema,
});

export const ApproveCreditNoteResponseSchema = z.object({
  creditNote: CreditNoteDetailSchema,
  invoice: InvoiceDetailSchema,
});

export const CreditNotesListResponseSchema = z.object({
  items: z.array(CreditNoteSummaryItemSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export const InvoiceCreditNotesResponseSchema = z.object({
  summary: InvoiceCreditNotesSummarySchema,
  items: z.array(CreditNoteDetailSchema),
});

export type TipoRectificacion = z.infer<typeof TipoRectificacionEnum>;
export type EstadoRectificativa = z.infer<typeof EstadoRectificativaEnum>;
export type CreditNoteLineInput = z.infer<typeof CreditNoteLineInputSchema>;
export type CreditNoteLineDto = z.infer<typeof CreditNoteLineSchema>;
export type CreateCreditNoteRequest = z.infer<typeof CreateCreditNoteRequestSchema>;
export type ApproveAndEmitCreditNoteRequest = z.infer<typeof ApproveAndEmitCreditNoteRequestSchema>;
export type RejectCreditNoteRequest = z.infer<typeof RejectCreditNoteRequestSchema>;
export type CreditNotesListQuery = z.infer<typeof CreditNotesListQuerySchema>;
export type CreditNoteSummaryItem = z.infer<typeof CreditNoteSummaryItemSchema>;
export type CreditNoteDetail = z.infer<typeof CreditNoteDetailSchema>;
export type InvoiceCreditNotesSummary = z.infer<typeof InvoiceCreditNotesSummarySchema>;
export type CreditNoteResponse = z.infer<typeof CreditNoteResponseSchema>;
export type ApproveCreditNoteResponse = z.infer<typeof ApproveCreditNoteResponseSchema>;
export type CreditNotesListResponse = z.infer<typeof CreditNotesListResponseSchema>;
export type InvoiceCreditNotesResponse = z.infer<typeof InvoiceCreditNotesResponseSchema>;
