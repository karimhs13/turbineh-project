import { z } from 'zod';
import { parseBusinessDate } from '../datetime';
import {
  ENRUTAMIENTO_ALERTA_COBRO_VALUES,
  ESTADO_COBRO_VALUES,
  ESTADO_CONCILIACION_VALUES,
  ESTADO_EXPEDIENTE_INCOBRABLE_VALUES,
  ESTADO_INCIDENCIA_VALUES,
  ORIGEN_INCIDENCIA_VALUES,
  ORIGEN_PAGO_VALUES,
  PRIORIDAD_VALUES,
  TIPO_CONCILIACION_VALUES,
  TIPO_DISCREPANCIA_VALUES,
} from '../payments';
import { UserRefSchema, VersionSchema } from './billing-catalog';
import { EstadoFacturaSchema } from './billing-enums';
import { PaginationMetaSchema, PaginationQuerySchema } from './common';
import { BusinessDateSchema } from './subscriptions';

/**
 * Contratos Zod compartidos del Módulo 5 — Pagos, Conciliación, Discrepancias, Incidencias e Incobrables (SLICE-09).
 * Todos los importes van en céntimos enteros (`INTEGER`); fechas contables en BusinessDate (`YYYY-MM-DD`);
 * instantes en ISO-8601 UTC (`TEXT`).
 */

export const OrigenPagoSchema = z.enum(ORIGEN_PAGO_VALUES);
export const EstadoCobroSchema = z.enum(ESTADO_COBRO_VALUES);
export const EnrutamientoAlertaCobroSchema = z.enum(ENRUTAMIENTO_ALERTA_COBRO_VALUES);
export const TipoConciliacionSchema = z.enum(TIPO_CONCILIACION_VALUES);
export const EstadoConciliacionSchema = z.enum(ESTADO_CONCILIACION_VALUES);
export const TipoDiscrepanciaSchema = z.enum(TIPO_DISCREPANCIA_VALUES);
export const OrigenIncidenciaSchema = z.enum(ORIGEN_INCIDENCIA_VALUES);
export const PrioridadIncidenciaSchema = z.enum(PRIORIDAD_VALUES);
export const EstadoIncidenciaSchema = z.enum(ESTADO_INCIDENCIA_VALUES);
export const EstadoExpedienteIncobrableSchema = z.enum(ESTADO_EXPEDIENTE_INCOBRABLE_VALUES);

const UuidSchema = z.string().uuid('El identificador no es válido.');
const CurrencySchema = z
  .string({ error: 'La divisa es obligatoria.' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'La divisa debe ser un código ISO 4217 de 3 letras (p. ej. EUR, CHF, USD).');

const PositiveCentsSchema = z
  .number({ error: 'El importe debe ser un entero en céntimos.' })
  .int('El importe debe ser un entero en céntimos.')
  .positive('El importe debe ser mayor que cero.');

const SettledAtSchema = z
  .string({ error: 'La fecha de liquidación es obligatoria.' })
  .trim()
  .refine((value) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      try {
        parseBusinessDate(value);
        return true;
      } catch {
        return false;
      }
    }
    // ISO-8601 con zona horaria (Z o ±HH:MM).
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
      return !Number.isNaN(new Date(value).getTime());
    }
    return false;
  }, 'La fecha de liquidación debe ser una fecha contable YYYY-MM-DD o un instante ISO-8601 con zona horaria.');

/* ------------------------------------------------------------------------------------------------
 * 1. Webhook heterogéneo (Adapter) y Simulador de cobros
 * ---------------------------------------------------------------------------------------------- */

export const bankTransferWebhookSchema = z.object({
  provider: z.literal('BANK_TRANSFER'),
  referenciaBanco: z
    .string({ error: 'La referencia bancaria es obligatoria.' })
    .trim()
    .min(3, 'La referencia bancaria debe tener entre 3 y 120 caracteres.')
    .max(120, 'La referencia bancaria debe tener entre 3 y 120 caracteres.'),
  fechaValor: BusinessDateSchema,
  importeCentimos: PositiveCentsSchema,
  moneda: CurrencySchema,
  concepto: z
    .string({ error: 'El concepto bancario es obligatorio.' })
    .trim()
    .min(1, 'El concepto bancario debe tener entre 1 y 300 caracteres.')
    .max(300, 'El concepto bancario debe tener entre 1 y 300 caracteres.'),
  referenciaFactura: z.string().trim().max(64, 'La referencia de factura no puede superar 64 caracteres.').nullish(),
  ordenanteNombre: z.string().trim().max(160, 'El nombre del ordenante no puede superar 160 caracteres.').nullish(),
  ordenanteIdFiscal: z.string().trim().max(64, 'El identificador fiscal del ordenante no puede superar 64 caracteres.').nullish(),
  ibanOrdenante: z.string().trim().max(64, 'El IBAN del ordenante no puede superar 64 caracteres.').nullish(),
});

export const paymentGatewayWebhookSchema = z.object({
  provider: z.literal('PAYMENT_GATEWAY'),
  transactionId: z
    .string({ error: 'El transactionId de la pasarela es obligatorio.' })
    .trim()
    .min(3, 'El transactionId debe tener entre 3 y 120 caracteres.')
    .max(120, 'El transactionId debe tener entre 3 y 120 caracteres.'),
  settledAt: SettledAtSchema,
  amountCents: PositiveCentsSchema,
  currency: CurrencySchema,
  description: z
    .string({ error: 'La descripción del pago es obligatoria.' })
    .trim()
    .min(1, 'La descripción debe tener entre 1 y 300 caracteres.')
    .max(300, 'La descripción debe tener entre 1 y 300 caracteres.'),
  invoiceReference: z.string().trim().max(64, 'La referencia de factura no puede superar 64 caracteres.').nullish(),
  payerName: z.string().trim().max(160, 'El nombre del pagador no puede superar 160 caracteres.').nullish(),
  payerTaxId: z.string().trim().max(64, 'El identificador fiscal del pagador no puede superar 64 caracteres.').nullish(),
  paymentMethod: z.string().trim().max(64).nullish(),
});

export const paymentWebhookSchema = z.discriminatedUnion('provider', [
  bankTransferWebhookSchema,
  paymentGatewayWebhookSchema,
]);

export type BankTransferWebhookInput = z.infer<typeof bankTransferWebhookSchema>;
export type PaymentGatewayWebhookInput = z.infer<typeof paymentGatewayWebhookSchema>;
export type PaymentWebhookInput = z.infer<typeof paymentWebhookSchema>;

export const simulatePaymentEventSchema = z.object({
  origenPago: OrigenPagoSchema,
  referenciaTransaccion: z
    .string()
    .trim()
    .min(3, 'La referencia de transacción debe tener entre 3 y 120 caracteres.')
    .max(120, 'La referencia de transacción debe tener entre 3 y 120 caracteres.')
    .optional(),
  fechaCobro: BusinessDateSchema,
  importeCents: PositiveCentsSchema,
  divisa: CurrencySchema,
  concepto: z
    .string({ error: 'El concepto es obligatorio.' })
    .trim()
    .min(3, 'El concepto debe tener entre 3 y 300 caracteres.')
    .max(300, 'El concepto debe tener entre 3 y 300 caracteres.'),
  referenciaFactura: z.string().trim().max(64, 'La referencia de factura no puede superar 64 caracteres.').nullish(),
  ordenanteNombre: z.string().trim().max(160, 'El nombre del ordenante no puede superar 160 caracteres.').nullish(),
  ordenanteIdFiscal: z.string().trim().max(64, 'El identificador fiscal no puede superar 64 caracteres.').nullish(),
});

export type SimulatePaymentEventInput = z.infer<typeof simulatePaymentEventSchema>;

/* ------------------------------------------------------------------------------------------------
 * 2. Conciliación manual y reversión auditada
 * ---------------------------------------------------------------------------------------------- */

export const manualAllocationItemSchema = z.object({
  facturaId: UuidSchema,
  importeImputadoCents: PositiveCentsSchema,
});

export const manualReconcilePaymentSchema = z
  .object({
    version: VersionSchema,
    imputaciones: z
      .array(manualAllocationItemSchema, { error: 'Debe indicar al menos una factura a conciliar.' })
      .min(1, 'Debe indicar al menos una factura a conciliar.')
      .max(20, 'Como máximo se pueden imputar 20 facturas en una sola operación.'),
    motivo: z
      .string({ error: 'El motivo de la conciliación manual es obligatorio.' })
      .trim()
      .min(5, 'El motivo debe tener al menos 5 caracteres.')
      .max(500, 'El motivo no puede superar 500 caracteres.'),
    resolverDiscrepancia: z.boolean().default(true),
    notasResolucion: z.string().trim().max(500, 'Las notas de resolución no pueden superar 500 caracteres.').nullish(),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    for (let i = 0; i < data.imputaciones.length; i += 1) {
      const id = data.imputaciones[i]!.facturaId;
      if (seen.has(id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['imputaciones', i, 'facturaId'],
          message: 'No se puede repetir la misma factura en las imputaciones.',
        });
      }
      seen.add(id);
    }
  });

export type ManualReconcilePaymentInput = z.infer<typeof manualReconcilePaymentSchema>;

export const revertReconciliationSchema = z.object({
  accion: z.enum(['REVERTIDA', 'DESVINCULADA']).default('REVERTIDA'),
  motivo: z
    .string({ error: 'Debe indicar un motivo obligatorio para revertir o desvincular la conciliación (NFR-39).' })
    .trim()
    .min(5, 'El motivo debe tener al menos 5 caracteres.')
    .max(500, 'El motivo no puede superar 500 caracteres.'),
});

export type RevertReconciliationInput = z.infer<typeof revertReconciliationSchema>;

/* ------------------------------------------------------------------------------------------------
 * 3. Incidencias de facturación
 * ---------------------------------------------------------------------------------------------- */

export const createIncidentSchema = z.object({
  clienteId: UuidSchema,
  facturaId: UuidSchema.nullish(),
  titulo: z
    .string({ error: 'El título de la incidencia es obligatorio.' })
    .trim()
    .min(3, 'El título debe tener entre 3 y 160 caracteres.')
    .max(160, 'El título debe tener entre 3 y 160 caracteres.'),
  descripcion: z
    .string({ error: 'La descripción es obligatoria.' })
    .trim()
    .min(5, 'La descripción debe tener entre 5 y 2000 caracteres.')
    .max(2000, 'La descripción debe tener entre 5 y 2000 caracteres.'),
  motivo: z
    .string({ error: 'El motivo de la incidencia es obligatorio.' })
    .trim()
    .min(5, 'El motivo debe tener entre 5 y 500 caracteres.')
    .max(500, 'El motivo debe tener entre 5 y 500 caracteres.'),
  prioridad: PrioridadIncidenciaSchema.default('MEDIA'),
  fechaRevision: BusinessDateSchema.nullish(),
  pausarRecordatorios: z.boolean().default(false),
});

export type CreateIncidentInput = z.infer<typeof createIncidentSchema>;

export const updateIncidentSchema = z.object({
  version: VersionSchema,
  titulo: z.string().trim().min(3, 'El título debe tener entre 3 y 160 caracteres.').max(160).optional(),
  descripcion: z.string().trim().min(5, 'La descripción debe tener entre 5 y 2000 caracteres.').max(2000).optional(),
  motivo: z.string().trim().min(5, 'El motivo debe tener entre 5 y 500 caracteres.').max(500).optional(),
  prioridad: PrioridadIncidenciaSchema.optional(),
  estado: z.enum(['ABIERTA', 'EN_REVISION', 'CERRADA']).optional(),
  fechaRevision: BusinessDateSchema.nullish(),
  asignadoAUsuarioId: UuidSchema.nullish(),
});

export type UpdateIncidentInput = z.infer<typeof updateIncidentSchema>;

export const toggleIncidentRemindersPauseSchema = z.object({
  version: VersionSchema,
  pausar: z.boolean(),
  motivo: z
    .string({ error: 'Indique el motivo para pausar o reanudar los recordatorios (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'El motivo debe tener entre 5 y 500 caracteres.')
    .max(500, 'El motivo no puede superar 500 caracteres.'),
  fechaRevision: BusinessDateSchema.nullish(),
});

export type ToggleIncidentRemindersPauseInput = z.infer<typeof toggleIncidentRemindersPauseSchema>;

export const resolveIncidentSchema = z.object({
  version: VersionSchema,
  resolucion: z
    .string({ error: 'Indique el detalle de la resolución (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'La resolución debe tener entre 5 y 2000 caracteres.')
    .max(2000, 'La resolución no puede superar 2000 caracteres.'),
  cerrarDirectamente: z.boolean().default(false),
  reanudarRecordatorios: z.boolean().default(false),
});

export type ResolveIncidentInput = z.infer<typeof resolveIncidentSchema>;

/* ------------------------------------------------------------------------------------------------
 * 4. Expedientes de deuda incobrable
 * ---------------------------------------------------------------------------------------------- */

export const createBadDebtCaseSchema = z.object({
  facturaId: UuidSchema,
  justificacion: z
    .string({ error: 'La justificación de incobrabilidad es obligatoria (mínimo 15 caracteres).' })
    .trim()
    .min(15, 'La justificación debe tener al menos 15 caracteres.')
    .max(2000, 'La justificación no puede superar 2000 caracteres.'),
  documentacion: z.string().trim().max(1000, 'La referencia documental no puede superar 1000 caracteres.').nullish(),
});

export type CreateBadDebtCaseInput = z.infer<typeof createBadDebtCaseSchema>;

export const approveBadDebtCaseSchema = z.object({
  version: VersionSchema,
  comentariosResolucion: z.string().trim().max(1000, 'Los comentarios no pueden superar 1000 caracteres.').nullish(),
  confirmacionIrreversible: z.literal(true, {
    error: 'Debe confirmar explícitamente la declaración irreversible de deuda incobrable (FR-42, FR-81).',
  }),
});

export type ApproveBadDebtCaseInput = z.infer<typeof approveBadDebtCaseSchema>;

export const rejectBadDebtCaseSchema = z.object({
  version: VersionSchema,
  comentariosResolucion: z
    .string({ error: 'Indique el motivo del rechazo (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'El motivo del rechazo debe tener al menos 5 caracteres.')
    .max(1000, 'Los comentarios no pueden superar 1000 caracteres.'),
});

export type RejectBadDebtCaseInput = z.infer<typeof rejectBadDebtCaseSchema>;

/* ------------------------------------------------------------------------------------------------
 * 5. Query schemas de listados paginados (NFR-46)
 * ---------------------------------------------------------------------------------------------- */

export const listPaymentEventsQuerySchema = PaginationQuerySchema.extend({
  estado: EstadoCobroSchema.optional(),
  origenPago: OrigenPagoSchema.optional(),
  enrutamientoAlerta: EnrutamientoAlertaCobroSchema.optional(),
  tipoDiscrepancia: TipoDiscrepanciaSchema.optional(),
  q: z.string().trim().max(120).optional(),
});

export type ListPaymentEventsQuery = z.infer<typeof listPaymentEventsQuerySchema>;

export const listIncidentsQuerySchema = PaginationQuerySchema.extend({
  estado: EstadoIncidenciaSchema.optional(),
  prioridad: PrioridadIncidenciaSchema.optional(),
  origen: OrigenIncidenciaSchema.optional(),
  clienteId: UuidSchema.optional(),
  facturaId: UuidSchema.optional(),
  recordatoriosPausados: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  q: z.string().trim().max(120).optional(),
});

export type ListIncidentsQuery = z.infer<typeof listIncidentsQuerySchema>;

export const listBadDebtCasesQuerySchema = PaginationQuerySchema.extend({
  estado: EstadoExpedienteIncobrableSchema.optional(),
  clienteId: UuidSchema.optional(),
  facturaId: UuidSchema.optional(),
  q: z.string().trim().max(120).optional(),
});

export type ListBadDebtCasesQuery = z.infer<typeof listBadDebtCasesQuerySchema>;

/* ------------------------------------------------------------------------------------------------
 * 6. DTOs públicos de respuesta
 * ---------------------------------------------------------------------------------------------- */

export const PaymentCandidateDtoSchema = z.object({
  facturaId: z.string(),
  numeroFactura: z.string(),
  clienteId: z.string(),
  clienteNombre: z.string(),
  estado: z.enum(['EMITIDA', 'VENCIDA']),
  divisa: z.string(),
  importeTotalCents: z.number().int().nonnegative(),
  saldoPendienteCents: z.number().int().nonnegative(),
  fechaVencimiento: z.string(),
  responsableUsuarioId: z.string().nullable(),
});
export type PaymentCandidateDto = z.infer<typeof PaymentCandidateDtoSchema>;

export const DiscrepancyDtoSchema = z.object({
  id: z.string(),
  eventoCobroId: z.string(),
  facturaSugeridaId: z.string().nullable(),
  facturaSugeridaNumero: z.string().nullable(),
  clienteSugeridoId: z.string().nullable(),
  clienteSugeridoNombre: z.string().nullable(),
  tipo: TipoDiscrepanciaSchema,
  importeDiferenciaCents: z.number().int().positive(),
  divisa: z.string(),
  descripcion: z.string(),
  fechaDeteccion: z.string(),
  resuelta: z.boolean(),
  resolucionNotas: z.string().nullable(),
  resueltaPor: UserRefSchema.nullable(),
  resueltaEn: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DiscrepancyDto = z.infer<typeof DiscrepancyDtoSchema>;

export const ReconciliationDtoSchema = z.object({
  id: z.string(),
  eventoCobroId: z.string(),
  eventoReferenciaTransaccion: z.string(),
  eventoOrigenPago: OrigenPagoSchema,
  eventoFechaCobro: z.string(),
  facturaId: z.string(),
  facturaNumero: z.string().nullable(),
  clienteId: z.string(),
  clienteNombre: z.string(),
  fechaConciliacion: z.string(),
  importeImputadoCents: z.number().int().positive(),
  divisa: z.string(),
  tipoConciliacion: TipoConciliacionSchema,
  reglaOrigen: z.string(),
  estado: EstadoConciliacionSchema,
  conciliadoPor: UserRefSchema.nullable(),
  motivoReversion: z.string().nullable(),
  revertidoPor: UserRefSchema.nullable(),
  revertidoEn: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ReconciliationDto = z.infer<typeof ReconciliationDtoSchema>;

export const PaymentEventSummaryDtoSchema = z.object({
  id: z.string(),
  origenPago: OrigenPagoSchema,
  referenciaTransaccion: z.string(),
  referenciaFacturaRecibida: z.string().nullable(),
  concepto: z.string(),
  ordenanteNombre: z.string().nullable(),
  ordenanteIdFiscal: z.string().nullable(),
  fechaCobro: z.string(),
  importeCents: z.number().int().positive(),
  importeImputadoCents: z.number().int().nonnegative(),
  importeDisponibleCents: z.number().int().nonnegative(),
  divisa: z.string(),
  estado: EstadoCobroSchema,
  enrutamientoAlerta: EnrutamientoAlertaCobroSchema,
  responsableAlerta: UserRefSchema.nullable(),
  estrategiaAplicada: z.string().nullable(),
  discrepancia: DiscrepancyDtoSchema.nullable(),
  conciliacionesActivasCount: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PaymentEventSummaryDto = z.infer<typeof PaymentEventSummaryDtoSchema>;

export const PaymentEventDetailDtoSchema = PaymentEventSummaryDtoSchema.extend({
  candidatos: z.array(PaymentCandidateDtoSchema),
  conciliaciones: z.array(ReconciliationDtoSchema),
  registradoPor: UserRefSchema.nullable(),
  payloadOrigen: z.record(z.string(), z.unknown()),
});
export type PaymentEventDetailDto = z.infer<typeof PaymentEventDetailDtoSchema>;

export const PaymentEventsListResponseSchema = z.object({
  items: z.array(PaymentEventSummaryDtoSchema),
  pagination: PaginationMetaSchema,
});
export type PaymentEventsListResponse = z.infer<typeof PaymentEventsListResponseSchema>;

export const IngestPaymentResponseSchema = z.object({
  event: PaymentEventDetailDtoSchema,
  decision: z.enum(['EXACT_MATCH', 'PARTIAL_PAYMENT', 'OVERPAYMENT', 'AMBIGUOUS']),
  incidenciaCreadaId: z.string().nullable(),
});
export type IngestPaymentResponse = z.infer<typeof IngestPaymentResponseSchema>;

export const PaymentEventResponseSchema = z.object({
  event: PaymentEventDetailDtoSchema,
});
export type PaymentEventResponse = z.infer<typeof PaymentEventResponseSchema>;

export const RevertReconciliationResponseSchema = z.object({
  reconciliation: ReconciliationDtoSchema,
  event: PaymentEventDetailDtoSchema,
  facturaEstadoNuevo: EstadoFacturaSchema,
  facturaSaldoPendienteNuevoCents: z.number().int().nonnegative(),
});
export type RevertReconciliationResponse = z.infer<typeof RevertReconciliationResponseSchema>;

export const IncidentDtoSchema = z.object({
  id: z.string(),
  clienteId: z.string(),
  clienteNombre: z.string(),
  facturaId: z.string().nullable(),
  facturaNumero: z.string().nullable(),
  discrepanciaCobroId: z.string().nullable(),
  origen: OrigenIncidenciaSchema,
  titulo: z.string(),
  descripcion: z.string(),
  motivo: z.string(),
  fechaApertura: z.string(),
  fechaRevision: z.string().nullable(),
  prioridad: PrioridadIncidenciaSchema,
  estado: EstadoIncidenciaSchema,
  recordatoriosPausados: z.boolean(),
  resolucion: z.string().nullable(),
  fechaResolucion: z.string().nullable(),
  creadoPor: UserRefSchema.nullable(),
  asignadoA: UserRefSchema.nullable(),
  resueltoPor: UserRefSchema.nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type IncidentDto = z.infer<typeof IncidentDtoSchema>;

export const IncidentsListResponseSchema = z.object({
  items: z.array(IncidentDtoSchema),
  pagination: PaginationMetaSchema,
});
export type IncidentsListResponse = z.infer<typeof IncidentsListResponseSchema>;

export const IncidentResponseSchema = z.object({
  incident: IncidentDtoSchema,
});
export type IncidentResponse = z.infer<typeof IncidentResponseSchema>;

export const BadDebtCaseDtoSchema = z.object({
  id: z.string(),
  facturaId: z.string(),
  facturaNumero: z.string().nullable(),
  facturaEstado: EstadoFacturaSchema,
  facturaSaldoPendienteCents: z.number().int().nonnegative(),
  clienteId: z.string(),
  clienteNombre: z.string(),
  fechaSolicitud: z.string(),
  fechaDeclaracion: z.string().nullable(),
  justificacion: z.string(),
  documentacion: z.string().nullable(),
  importeIncobrableCents: z.number().int().positive(),
  divisa: z.string(),
  importeMonedaBaseCents: z.number().int().positive(),
  monedaBaseSnapshot: z.string(),
  estado: EstadoExpedienteIncobrableSchema,
  solicitadoPor: UserRefSchema,
  resueltoPor: UserRefSchema.nullable(),
  resueltoEn: z.string().nullable(),
  comentariosResolucion: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BadDebtCaseDto = z.infer<typeof BadDebtCaseDtoSchema>;

export const BadDebtCasesListResponseSchema = z.object({
  items: z.array(BadDebtCaseDtoSchema),
  pagination: PaginationMetaSchema,
});
export type BadDebtCasesListResponse = z.infer<typeof BadDebtCasesListResponseSchema>;

export const BadDebtCaseResponseSchema = z.object({
  badDebtCase: BadDebtCaseDtoSchema,
});
export type BadDebtCaseResponse = z.infer<typeof BadDebtCaseResponseSchema>;

export const InvoicePaymentSummaryDtoSchema = z.object({
  facturaId: z.string(),
  numeroFactura: z.string().nullable(),
  estado: EstadoFacturaSchema,
  divisa: z.string(),
  importeTotalCents: z.number().int().nonnegative(),
  totalCobradoActivoCents: z.number().int().nonnegative(),
  saldoPendienteCents: z.number().int().nonnegative(),
  conciliaciones: z.array(ReconciliationDtoSchema),
  incidencias: z.array(IncidentDtoSchema),
  expedientesIncobrables: z.array(BadDebtCaseDtoSchema),
});
export type InvoicePaymentSummaryDto = z.infer<typeof InvoicePaymentSummaryDtoSchema>;
