import { z } from 'zod';
import { IsoCurrencySchema, UserRefSchema, VersionSchema } from './billing-catalog';
import { AccesoViaSchema, EstadoClienteSchema } from './clients';
import { PaginationMetaSchema, PaginationQuerySchema } from './common';
import { DocumentLineInputSchema, DocumentLineSchema, TaxBreakdownItemSchema } from './quotes';
import { EstadoEntregaSchema, EstadoFacturaSchema, TipoFacturaSchema } from './billing-enums';
import { BusinessDateSchema } from './subscriptions';

export { TaxBreakdownItemSchema, type TaxBreakdownItem } from './quotes';

/**
 * Facturas puntuales y su ciclo de vida (FR-05, FR-17, FR-49, FR-50, FR-51, FR-58, RB-07, RB-14, RB-15).
 * Enums exactos del UML; importes en céntimos enteros, porcentajes en bps y tasas de cambio en micros.
 */

export { EstadoEntregaSchema, EstadoFacturaSchema, TipoFacturaSchema } from './billing-enums';

export const FacturaAccionSchema = z.enum([
  'editar',
  'eliminar',
  'solicitar_aprobacion',
  'aprobar',
  'rechazar_aprobacion',
  'marcar_lista',
  'devolver_a_borrador',
  'emitir',
  'anular',
  'marcar_vencida',
  'marcar_pagada',
  'revertir_pago',
  'marcar_rectificada',
  'marcar_incobrable',
]);

const NotasSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z.string().trim().max(1000, 'Las notas no pueden superar 1000 caracteres.').nullable().optional(),
);

const LineasFacturaSchema = z
  .array(DocumentLineInputSchema, { error: 'La factura debe contener al menos una línea.' })
  .min(1, 'La factura debe contener al menos una línea.')
  .max(100, 'Una factura admite como máximo 100 líneas.');

const OptionalUuid = (label: string) => z.string().uuid(`El identificador de ${label} no es válido.`).nullable().optional();
const queryBool = z.enum(['true', 'false'], { error: 'El filtro debe ser true o false.' });

/* ------------------------------------------------------------------------------------------------
 * Peticiones
 * ---------------------------------------------------------------------------------------------- */

export const CreateInvoiceRequestSchema = z.object({
  clienteId: z.string({ error: 'Seleccione un cliente.' }).uuid('El identificador de cliente no es válido.'),
  divisa: IsoCurrencySchema.optional(),
  categoriaFacturaId: OptionalUuid('categoría'),
  centroCosteId: OptionalUuid('centro de coste'),
  fechaEmisionPrevista: BusinessDateSchema.optional(),
  fechaVencimiento: BusinessDateSchema.nullable().optional(),
  periodoFacturado: BusinessDateSchema.nullable().optional(),
  notas: NotasSchema,
  lineas: LineasFacturaSchema,
});

export const UpdateInvoiceRequestSchema = z.object({
  version: VersionSchema,
  divisa: IsoCurrencySchema.optional(),
  categoriaFacturaId: OptionalUuid('categoría'),
  centroCosteId: OptionalUuid('centro de coste'),
  fechaEmisionPrevista: BusinessDateSchema.optional(),
  fechaVencimiento: BusinessDateSchema.nullable().optional(),
  periodoFacturado: BusinessDateSchema.nullable().optional(),
  notas: NotasSchema,
  lineas: LineasFacturaSchema.optional(),
});

export const RequestInvoiceApprovalSchema = z.object({
  version: VersionSchema,
  motivo: z
    .string({ error: 'Indique el motivo de la solicitud de aprobación (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'Indique el motivo de la solicitud de aprobación (mínimo 5 caracteres).')
    .max(500, 'El motivo no puede superar 500 caracteres.'),
});

export const ApproveInvoiceSchema = z.object({
  version: VersionSchema,
  comentarios: z.string().trim().max(500, 'Los comentarios no pueden superar 500 caracteres.').optional(),
});

export const RejectInvoiceApprovalSchema = z.object({
  version: VersionSchema,
  comentarios: z
    .string({ error: 'Explique el motivo del rechazo para que el solicitante pueda corregirlo (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'Explique el motivo del rechazo para que el solicitante pueda corregirlo (mínimo 5 caracteres).')
    .max(500, 'Los comentarios no pueden superar 500 caracteres.'),
});

export const EmitInvoiceRequestSchema = z.object({
  version: VersionSchema,
  fechaEmision: BusinessDateSchema.optional(),
  serieNumeracionId: z.string().uuid('El identificador de serie no es válido.').optional(),
  confirmarEmisionIrreversible: z.literal(true, {
    error: 'Debe confirmar explícitamente que la emisión es legalmente irreversible (FR-42).',
  }),
  // SLICE-07: envío automático opcional al emitir (tolerante a fallos, A-17).
  enviarAutomaticamente: z.boolean().optional(),
  fechaEnvioSimulada: BusinessDateSchema.optional(),
  bypassCalendarioLaboral: z.boolean().optional(),
});

export const CancelInvoiceSchema = z.object({
  version: VersionSchema,
  motivo: z
    .string({ error: 'Indique el motivo de la anulación (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'Indique el motivo de la anulación (mínimo 5 caracteres).')
    .max(500, 'El motivo no puede superar 500 caracteres.'),
});

export const SimpleVersionSchema = z.object({
  version: VersionSchema,
  motivo: z.string().trim().max(500, 'El motivo no puede superar 500 caracteres.').optional(),
});

/** Vista previa de emisión (FR-58): misma fecha y serie que se enviarán al emitir (por defecto hoy y la serie activa). */
export const EmissionPreviewQuerySchema = z.object({
  fechaEmision: BusinessDateSchema.optional(),
  serieNumeracionId: z.string().uuid('El identificador de serie no es válido.').optional(),
});

export const InvoicesListQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(100, 'La búsqueda no puede superar 100 caracteres.').optional(),
  clienteId: z.string().uuid('El identificador de cliente no es válido.').optional(),
  estado: EstadoFacturaSchema.optional(),
  estadoEntrega: EstadoEntregaSchema.optional(),
  tipo: TipoFacturaSchema.optional(),
  sector: z.string().trim().max(80, 'El sector no puede superar 80 caracteres.').optional(),
  categoriaId: z.string().uuid('El identificador de categoría no es válido.').optional(),
  divisa: IsoCurrencySchema.optional(),
  fechaEmisionDesde: BusinessDateSchema.optional(),
  fechaEmisionHasta: BusinessDateSchema.optional(),
  soloPendientesAprobacion: queryBool.optional(),
});

/* ------------------------------------------------------------------------------------------------
 * DTOs
 * ---------------------------------------------------------------------------------------------- */

export const FiscalEmissionSnapshotSchema = z.object({
  version: z.literal(1),
  generadoEn: z.string(),
  emisor: z.object({
    nombreEmpresa: z.string(),
    identificacionFiscal: z.string(),
    direccionFiscal: z.string(),
    codigoPostal: z.string().nullable(),
    ciudad: z.string(),
    pais: z.string(),
    emailContacto: z.string(),
    telefonoContacto: z.string().nullable(),
  }),
  receptor: z.object({
    clienteId: z.string(),
    nombreComercial: z.string(),
    razonSocial: z.string(),
    idFiscal: z.string(),
    direccionFiscal: z.string(),
    codigoPostal: z.string().nullable(),
    ciudad: z.string(),
    pais: z.string(),
    divisa: z.string(),
  }),
});

export const EmissionIssueSchema = z.object({ codigo: z.string(), mensaje: z.string() });

export const EmissionPreviewSchema = z.object({
  facturaId: z.string(),
  estado: EstadoFacturaSchema,
  fechaEmision: z.string(),
  fechaVencimiento: z.string(),
  divisa: z.string(),
  monedaBase: z.string(),
  subtotalBrutoCents: z.number().int(),
  totalDescuentoCents: z.number().int(),
  baseImponibleCents: z.number().int(),
  totalImpuestosCents: z.number().int(),
  importeTotalCents: z.number().int(),
  desgloseImpuestos: z.array(TaxBreakdownItemSchema),
  tasaCambio: z
    .object({
      id: z.string().nullable(),
      tasaMicros: z.number().int(),
      tasaDecimal: z.string(),
      fechaRegistro: z.string().nullable(),
      esIdentidad: z.boolean(),
    })
    .nullable(),
  importeTotalMonedaBaseCents: z.number().int().nullable(),
  serie: z
    .object({
      id: z.string(),
      prefijo: z.string(),
      anio: z.number().int(),
      ultimoNumero: z.number().int(),
      siguienteNumero: z.string(),
    })
    .nullable(),
  snapshotPrevisto: FiscalEmissionSnapshotSchema.nullable(),
  categoriaNombre: z.string().nullable(),
  centroCosteNombre: z.string().nullable(),
  requiereAprobacion: z.boolean(),
  motivosAprobacion: z.array(z.string()),
  bloqueos: z.array(EmissionIssueSchema),
  advertencias: z.array(EmissionIssueSchema),
  estadoEntregaPrevisto: EstadoEntregaSchema,
  puedeEmitir: z.boolean(),
});

export const InvoiceSummarySchema = z.object({
  id: z.string(),
  numeroFactura: z.string().nullable(),
  clienteId: z.string(),
  clienteNombre: z.string(),
  clienteSector: z.string(),
  tipo: TipoFacturaSchema,
  estado: EstadoFacturaSchema,
  estadoEntrega: EstadoEntregaSchema,
  /** Fecha de emisión real (emitidas) o prevista (pre-emisión). */
  fechaEmision: z.string().nullable(),
  fechaVencimiento: z.string(),
  categoriaNombre: z.string().nullable(),
  divisa: z.string(),
  importeTotalCents: z.number().int(),
  saldoPendienteCents: z.number().int(),
  importeTotalMonedaBaseCents: z.number().int().nullable(),
  monedaBase: z.string().nullable(),
  requiereAprobacion: z.boolean(),
  accesoVia: AccesoViaSchema,
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const InvoiceDetailSchema = InvoiceSummarySchema.extend({
  cliente: z.object({ id: z.string(), nombre: z.string(), estado: EstadoClienteSchema }),
  suscripcionId: z.string().nullable(),
  presupuestoOrigen: z.object({ id: z.string(), numero: z.string() }).nullable(),
  serieNumeracionId: z.string().nullable(),
  fechaVencimientoPersonalizada: z.boolean(),
  periodoFacturado: z.string().nullable(),
  categoriaFacturaId: z.string().nullable(),
  categoriaNombreSnapshot: z.string().nullable(),
  centroCosteId: z.string().nullable(),
  centroCosteNombre: z.string().nullable(),
  centroCosteNombreSnapshot: z.string().nullable(),
  datosFiscalesEmision: FiscalEmissionSnapshotSchema.nullable(),
  subtotalBrutoCents: z.number().int(),
  totalDescuentoCents: z.number().int(),
  baseImponibleCents: z.number().int(),
  totalImpuestosCents: z.number().int(),
  tasaCambioHistoricaId: z.string().nullable(),
  tasaCambioMicrosSnapshot: z.number().int().nullable(),
  notas: z.string().nullable(),
  motivoEstado: z.string().nullable(),
  motivosAprobacion: z.array(z.string()),
  aprobacion: z.object({
    solicitadaPor: UserRefSchema.nullable(),
    solicitadaEn: z.string().nullable(),
    motivoSolicitud: z.string().nullable(),
    aprobadoPor: UserRefSchema.nullable(),
    resueltaEn: z.string().nullable(),
    comentarios: z.string().nullable(),
  }),
  emitidaEn: z.string().nullable(),
  emitidaPor: UserRefSchema.nullable(),
  creadoPor: UserRefSchema,
  esInmutable: z.boolean(),
  consumioSerie: z.boolean(),
  vencidaSegunFecha: z.boolean(),
  operacionesPermitidas: z.array(FacturaAccionSchema),
  desgloseImpuestos: z.array(TaxBreakdownItemSchema),
  lineas: z.array(DocumentLineSchema),
  // SLICE-06: documento PDF legal inmutable y resumen de rectificaciones.
  pdfDocumentId: z.string().nullable(),
  totalRectificadoCents: z.number().int().nonnegative(),
  importeRectificableRestanteCents: z.number().int().nonnegative(),
  saldoFavorClienteCents: z.number().int().nonnegative(),
});

export const InvoiceResponseSchema = z.object({ invoice: InvoiceDetailSchema });
export const EmitInvoiceResponseSchema = z.object({ invoice: InvoiceDetailSchema, advertencias: z.array(EmissionIssueSchema) });
export const InvoicesListResponseSchema = z.object({ items: z.array(InvoiceSummarySchema), pagination: PaginationMetaSchema });
export const EmissionPreviewResponseSchema = z.object({ preview: EmissionPreviewSchema });
export const DeleteInvoiceResponseSchema = z.object({ id: z.string(), eliminada: z.literal(true) });

export type EstadoFactura = z.infer<typeof EstadoFacturaSchema>;
export type EstadoEntrega = z.infer<typeof EstadoEntregaSchema>;
export type TipoFactura = z.infer<typeof TipoFacturaSchema>;
export type FacturaAccionDto = z.infer<typeof FacturaAccionSchema>;
export type CreateInvoiceRequest = z.infer<typeof CreateInvoiceRequestSchema>;
export type UpdateInvoiceRequest = z.infer<typeof UpdateInvoiceRequestSchema>;
export type RequestInvoiceApproval = z.infer<typeof RequestInvoiceApprovalSchema>;
export type ApproveInvoice = z.infer<typeof ApproveInvoiceSchema>;
export type RejectInvoiceApproval = z.infer<typeof RejectInvoiceApprovalSchema>;
export type EmitInvoiceRequest = z.infer<typeof EmitInvoiceRequestSchema>;
export type CancelInvoice = z.infer<typeof CancelInvoiceSchema>;
export type SimpleVersion = z.infer<typeof SimpleVersionSchema>;
export type InvoicesListQuery = z.infer<typeof InvoicesListQuerySchema>;
export type EmissionPreviewQuery = z.infer<typeof EmissionPreviewQuerySchema>;
export type FiscalEmissionSnapshot = z.infer<typeof FiscalEmissionSnapshotSchema>;
export type EmissionIssue = z.infer<typeof EmissionIssueSchema>;
export type EmissionPreviewDto = z.infer<typeof EmissionPreviewSchema>;
export type InvoiceSummary = z.infer<typeof InvoiceSummarySchema>;
export type InvoiceDetail = z.infer<typeof InvoiceDetailSchema>;
export type InvoicesListResponse = z.infer<typeof InvoicesListResponseSchema>;
export type EmitInvoiceResponse = z.infer<typeof EmitInvoiceResponseSchema>;
