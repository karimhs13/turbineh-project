import { z } from 'zod';
import { EstadoEntregaSchema } from './billing-enums';
import { IdiomaContactoSchema } from './contacts';
import { BusinessDateSchema } from './subscriptions';
import { CanalEnvioSchema } from './templates';

/**
 * Esquemas Zod para Envíos, Intentos, Contingencia WhatsApp, Reintentos y Control de Recordatorios (SLICE-07).
 */

export const EstadoEnvioSchema = z.enum(['PENDIENTE', 'ENVIADO', 'ENTREGADO', 'FALLIDO']);

export const ClaveAvisoSchema = z.enum([
  'FACTURA_EMITIDA',
  'RECORDATORIO_EMISION',
  'RECORDATORIO_PRE_VENCIMIENTO_3D',
  'RECORDATORIO_PRE_VENCIMIENTO_1D',
  'RECORDATORIO_IMPAGO',
  'PRUEBA_PLANTILLA',
]);

export const TipoIntentoSchema = z.enum([
  'ENVIO_INICIAL',
  'REINTENTO',
  'CONTINGENCIA_WHATSAPP',
  'APLAZADO_FESTIVO',
  'PRUEBA',
]);

export const ResultadoIntentoSchema = z.enum([
  'ENTREGADO',
  'ENVIADO',
  'REBOTADO_PERMANENTE',
  'FALLO_TRANSITORIO',
  'ERROR_CONECTOR',
  'APLAZADO',
  'OMITIDO_SIN_CONSENTIMIENTO',
  'OMITIDO_TELEFONO_INVALIDO',
]);

export const WhatsAppContingenciaEstadoSchema = z.enum([
  'NO_APLICA',
  'ENVIADO',
  'FALLIDO',
  'OMITIDO_SIN_CONSENTIMIENTO',
  'OMITIDO_TELEFONO_INVALIDO',
]);

export const MotivoPausaRecordatorioSchema = z.enum(['REBOTE_EMAIL', 'MANUAL', 'INCIDENCIA']);

const queryBool = z
  .enum(['true', 'false'], { error: 'El filtro debe ser true o false.' })
  .transform((value) => value === 'true');

/* ----------------------------------------- Peticiones ----------------------------------------- */

export const SendInvoiceDeliverySchema = z.object({
  fechaEnvioSimulada: BusinessDateSchema.optional(),
  bypassCalendarioLaboral: z.boolean().default(false),
  contactoIds: z
    .array(z.string().uuid('Identificador de contacto no válido.'))
    .min(1, 'Si especifica contactos, debe seleccionar al menos uno.')
    .optional(),
});

export const RetryDeliverySchema = z.object({
  usarEmailActualizadoContacto: z.boolean().default(false),
  destinoOverride: z.string().trim().email('Introduzca una dirección de correo electrónico válida.').optional(),
  fechaEnvioSimulada: BusinessDateSchema.optional(),
  bypassCalendarioLaboral: z.boolean().default(false),
  motivo: z
    .string()
    .trim()
    .min(3, 'El motivo debe tener al menos 3 caracteres.')
    .max(300, 'El motivo no puede superar 300 caracteres.')
    .optional(),
});

export const ListDeliveriesQuerySchema = z.object({
  limit: z.coerce
    .number({ error: 'El límite debe ser un número.' })
    .int('El límite debe ser un entero.')
    .min(1, 'El límite mínimo es 1.')
    .max(100, 'El límite máximo es 100.')
    .default(20),
  offset: z.coerce
    .number({ error: 'El desplazamiento debe ser un número.' })
    .int('El desplazamiento debe ser un entero.')
    .min(0, 'El desplazamiento mínimo es 0.')
    .default(0),
  estado: EstadoEnvioSchema.optional(),
  canal: CanalEnvioSchema.optional(),
  claveAviso: ClaveAvisoSchema.optional(),
  facturaId: z.string().uuid('Identificador de factura no válido.').optional(),
  clienteId: z.string().uuid('Identificador de cliente no válido.').optional(),
  esPrueba: queryBool.optional(),
  desde: BusinessDateSchema.optional(),
  hasta: BusinessDateSchema.optional(),
  search: z.string().trim().max(120, 'La búsqueda no puede superar 120 caracteres.').optional(),
});

export const PauseRemindersSchema = z.object({
  detalle: z
    .string({ error: 'Indique el motivo de la pausa de recordatorios (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'Indique el motivo de la pausa (mínimo 5 caracteres).')
    .max(300, 'El motivo no puede superar 300 caracteres.'),
  fechaRevision: BusinessDateSchema.optional(),
});

export const ResumeRemindersSchema = z.object({
  motivo: z
    .string({ error: 'Indique el motivo de la reanudación (mínimo 3 caracteres).' })
    .trim()
    .min(3, 'El motivo debe tener al menos 3 caracteres.')
    .max(300, 'El motivo no puede superar 300 caracteres.'),
});

/* ------------------------------------------- DTOs ------------------------------------------- */

export const DeliveryAttemptPublicSchema = z.object({
  id: z.string(),
  registroEnvioId: z.string(),
  numeroIntento: z.number().int(),
  fechaIntento: z.string(),
  tipoIntento: TipoIntentoSchema,
  canal: CanalEnvioSchema,
  destinoUsado: z.string(),
  resultado: ResultadoIntentoSchema,
  codigoError: z.string().nullable(),
  detalleResultado: z.string(),
  referenciaExterna: z.string().nullable(),
  ejecutadoPorUsuarioId: z.string().nullable(),
  createdAt: z.string(),
});

export const DeliveryPublicSchema = z.object({
  id: z.string(),
  facturaId: z.string().nullable(),
  facturaNumero: z.string().nullable(),
  clienteId: z.string().nullable(),
  clienteNombre: z.string().nullable(),
  personaContactoId: z.string().nullable(),
  plantillaId: z.string().nullable(),
  plantillaVersion: z.number().int().nullable(),
  claveAviso: ClaveAvisoSchema,
  canal: CanalEnvioSchema,
  nombreDestinatario: z.string(),
  destinatario: z.string(),
  idiomaAplicado: IdiomaContactoSchema,
  asuntoRenderizado: z.string().nullable(),
  contenidoRenderizado: z.string(),
  estado: EstadoEnvioSchema,
  fechaProgramada: z.string(),
  aplazadoDesdeFecha: z.string().nullable(),
  fechaEnvio: z.string().nullable(),
  numeroIntentos: z.number().int(),
  resultadoEntrega: z.string().nullable(),
  whatsappContingenciaEstado: WhatsAppContingenciaEstadoSchema.nullable(),
  esPrueba: z.boolean(),
  iniciadoPorUsuarioId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const DeliveryDetailSchema = DeliveryPublicSchema.extend({
  intentos: z.array(DeliveryAttemptPublicSchema),
  emailActualContacto: z.string().nullable(),
});

export const CommunicationControlPublicSchema = z.object({
  facturaId: z.string(),
  recordatoriosPausados: z.boolean(),
  motivoPausa: MotivoPausaRecordatorioSchema.nullable(),
  detallePausa: z.string().nullable(),
  pausadoEn: z.string().nullable(),
  pausadoPorUsuarioId: z.string().nullable(),
  fechaRevision: z.string().nullable(),
  reanudadoEn: z.string().nullable(),
  reanudadoPorUsuarioId: z.string().nullable(),
  updatedAt: z.string().nullable(),
});

export const EligibleRecipientPublicSchema = z.object({
  personaContactoId: z.string(),
  nombre: z.string(),
  email: z.string(),
  idioma: IdiomaContactoSchema,
  telefono: z.string().nullable(),
  telefonoValido: z.boolean(),
  consentimientoWhatsApp: z.boolean(),
  whatsappElegible: z.boolean(),
  motivoWhatsappNoElegible: z.string().nullable(),
});

export const DeliveriesObservabilityMetricsSchema = z.object({
  total: z.number().int().nonnegative(),
  entregados: z.number().int().nonnegative(),
  enviados: z.number().int().nonnegative(),
  pendientes: z.number().int().nonnegative(),
  fallidos: z.number().int().nonnegative(),
  contingenciaWhatsappEnviados: z.number().int().nonnegative(),
  aplazadosCalendario: z.number().int().nonnegative(),
});

export const DeliveriesListResponseSchema = z.object({
  items: z.array(DeliveryPublicSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int(),
  offset: z.number().int(),
  metrics: DeliveriesObservabilityMetricsSchema,
});

export const DeliveryDetailResponseSchema = z.object({ delivery: DeliveryDetailSchema });

export const SendInvoiceDeliveryResponseSchema = z.object({
  facturaId: z.string(),
  estadoEntrega: EstadoEntregaSchema,
  envios: z.array(DeliveryDetailSchema),
  advertencias: z.array(z.object({ codigo: z.string(), mensaje: z.string() })),
  controlComunicacion: CommunicationControlPublicSchema,
});

export const RetryDeliveryResponseSchema = z.object({
  delivery: DeliveryDetailSchema,
  estadoEntregaFactura: EstadoEntregaSchema.nullable(),
});

export const InvoiceDeliveriesResponseSchema = z.object({
  facturaId: z.string(),
  estadoEntrega: EstadoEntregaSchema,
  controlComunicacion: CommunicationControlPublicSchema,
  destinatariosElegibles: z.array(EligibleRecipientPublicSchema),
  envios: z.array(DeliveryDetailSchema),
});

export const CommunicationControlResponseSchema = z.object({
  controlComunicacion: CommunicationControlPublicSchema,
});

export const TestSendTemplateResponseSchema = z.object({
  delivery: DeliveryDetailSchema,
});

export type EstadoEnvio = z.infer<typeof EstadoEnvioSchema>;
export type ClaveAviso = z.infer<typeof ClaveAvisoSchema>;
export type TipoIntento = z.infer<typeof TipoIntentoSchema>;
export type ResultadoIntento = z.infer<typeof ResultadoIntentoSchema>;
export type WhatsAppContingenciaEstado = z.infer<typeof WhatsAppContingenciaEstadoSchema>;
export type MotivoPausaRecordatorio = z.infer<typeof MotivoPausaRecordatorioSchema>;
export type SendInvoiceDeliveryRequest = z.infer<typeof SendInvoiceDeliverySchema>;
export type RetryDeliveryRequest = z.infer<typeof RetryDeliverySchema>;
export type ListDeliveriesQuery = z.infer<typeof ListDeliveriesQuerySchema>;
export type PauseRemindersRequest = z.infer<typeof PauseRemindersSchema>;
export type ResumeRemindersRequest = z.infer<typeof ResumeRemindersSchema>;
export type DeliveryAttemptPublic = z.infer<typeof DeliveryAttemptPublicSchema>;
export type DeliveryPublic = z.infer<typeof DeliveryPublicSchema>;
export type DeliveryDetail = z.infer<typeof DeliveryDetailSchema>;
export type CommunicationControlPublic = z.infer<typeof CommunicationControlPublicSchema>;
export type EligibleRecipientPublic = z.infer<typeof EligibleRecipientPublicSchema>;
export type DeliveriesObservabilityMetrics = z.infer<typeof DeliveriesObservabilityMetricsSchema>;
export type DeliveriesListResponse = z.infer<typeof DeliveriesListResponseSchema>;
export type SendInvoiceDeliveryResponse = z.infer<typeof SendInvoiceDeliveryResponseSchema>;
export type RetryDeliveryResponse = z.infer<typeof RetryDeliveryResponseSchema>;
export type InvoiceDeliveriesResponse = z.infer<typeof InvoiceDeliveriesResponseSchema>;
