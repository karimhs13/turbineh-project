import { z } from 'zod';
import { parseBusinessDate } from '../datetime';
import { AccesoViaSchema, ClientBillingReadinessSchema, EstadoClienteSchema } from './clients';
import { PaginationMetaSchema, PaginationQuerySchema } from './common';
import { CentsNonNegativeSchema, CurrencyCodeSchema, TramoAnualPublicSchema } from './plans';

/**
 * Suscripciones, prorrateo, histórico de tarifas y propuestas de ajuste (Módulo 3).
 * Importes en céntimos enteros; fechas contables `YYYY-MM-DD` (`BusinessDate`).
 */

export const EstadoSuscripcionSchema = z.enum(['PENDIENTE', 'ACTIVA', 'SUSPENDIDA', 'CANCELADA', 'FINALIZADA'], {
  error: 'Seleccione un estado de suscripción válido.',
});
export const EstrategiaProrrateoSchema = z.enum(['DIAS_REALES', 'SIN_PRORRATEO'], {
  error: 'Seleccione una estrategia de prorrateo válida.',
});
export const OrigenPropuestaSchema = z.enum(['REVISION_TRAMO_ANUAL', 'AJUSTE_MANUAL'], {
  error: 'Seleccione un origen de propuesta válido.',
});
export const EstadoPropuestaSchema = z.enum(['PENDIENTE', 'APROBADA', 'RECHAZADA'], {
  error: 'Seleccione un estado de propuesta válido.',
});
export const SuscripcionAccionSchema = z.enum([
  'activar',
  'pausar',
  'reanudar',
  'cancelar',
  'finalizar',
  'editar_condiciones',
  'proponer_ajuste',
]);

const BUSINESS_DATE_MESSAGE = 'La fecha debe tener formato YYYY-MM-DD y existir en el calendario.';

export const BusinessDateSchema = z.string({ error: BUSINESS_DATE_MESSAGE }).refine((v) => {
  try {
    parseBusinessDate(v);
    return true;
  } catch {
    return false;
  }
}, BUSINESS_DATE_MESSAGE);

const URL_MESSAGE = 'El enlace al contrato debe ser una URL http:// o https:// válida.';

function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

export const HttpUrlNullableSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z
    .string({ error: URL_MESSAGE })
    .trim()
    .max(500, 'El enlace al contrato no puede superar 500 caracteres.')
    .refine(isHttpUrl, URL_MESSAGE)
    .nullable(),
);

const VersionSchema = z
  .number({ error: 'Falta la versión de la ficha (concurrencia optimista).' })
  .int('La versión debe ser un número entero.')
  .min(1, 'La versión debe ser mayor o igual que 1.');

const CondicionesPagoDiasSchema = z
  .number({ error: 'Los días de pago deben ser un número.' })
  .int('Los días de pago deben ser un número entero.')
  .min(0, 'Los días de pago no pueden ser negativos.')
  .max(180, 'Los días de pago no pueden superar 180.');

const CondicionesPagoSchema = z.string().trim().max(500, 'Las condiciones de pago no pueden superar 500 caracteres.');

const optionalMotivo = z.string().trim().max(500, 'El motivo no puede superar 500 caracteres.').optional();

function motivoMin5(message: string) {
  return z.string({ error: message }).trim().min(5, message).max(500, 'El motivo no puede superar 500 caracteres.');
}

const queryBool = z.enum(['true', 'false'], { error: 'El filtro debe ser true o false.' });

/* ------------------------------------------------------------------------------------------------
 * Peticiones
 * ---------------------------------------------------------------------------------------------- */

export const ProrationPreviewRequestSchema = z.object({
  tarifaMensualCents: CentsNonNegativeSchema,
  fechaInicio: BusinessDateSchema,
  divisa: CurrencyCodeSchema.default('EUR'),
  estrategia: EstrategiaProrrateoSchema.default('DIAS_REALES'),
});

export const CreateSubscriptionRequestSchema = z.object({
  clienteId: z.string({ error: 'Seleccione un cliente.' }).uuid('El identificador de cliente no es válido.'),
  planTarifarioId: z.string({ error: 'Seleccione un plan tarifario.' }).uuid('El identificador de plan tarifario no es válido.'),
  tramoAnualId: z.string().uuid('El identificador de tramo no es válido.').nullable().optional(),
  responsableUsuarioId: z.string().uuid('El identificador del responsable no es válido.').nullable().optional(),
  fechaInicio: BusinessDateSchema,
  tarifaAcordadaCents: CentsNonNegativeSchema.optional(),
  divisa: CurrencyCodeSchema.optional(),
  condicionesPagoDias: CondicionesPagoDiasSchema.nullable().optional(),
  condicionesPago: CondicionesPagoSchema.nullable().optional(),
  enlaceContrato: HttpUrlNullableSchema.optional(),
  estrategiaProrrateo: EstrategiaProrrateoSchema.default('DIAS_REALES'),
  activarInmediatamente: z.boolean({ error: 'Indique si desea activar inmediatamente.' }).default(false),
});

export const UpdateSubscriptionRequestSchema = z.object({
  version: VersionSchema,
  fechaInicio: BusinessDateSchema.optional(),
  estrategiaProrrateo: EstrategiaProrrateoSchema.optional(),
  responsableUsuarioId: z.string().uuid('El identificador del responsable no es válido.').nullable().optional(),
  condicionesPagoDias: CondicionesPagoDiasSchema.nullable().optional(),
  condicionesPago: CondicionesPagoSchema.nullable().optional(),
  enlaceContrato: HttpUrlNullableSchema.optional(),
});

export const ActivateSubscriptionRequestSchema = z.object({
  version: VersionSchema,
  adelantarFechaInicio: z.boolean().default(false),
  motivo: optionalMotivo,
});

export const PauseSubscriptionRequestSchema = z
  .object({
    version: VersionSchema,
    fechaPausaInicio: BusinessDateSchema,
    fechaReactivacionPrevista: BusinessDateSchema,
    motivo: motivoMin5('Indique un motivo de pausa de al menos 5 caracteres.'),
  })
  .refine((v) => v.fechaReactivacionPrevista > v.fechaPausaInicio, {
    message: 'La fecha prevista de reactivación debe ser posterior a la fecha de inicio de la pausa.',
    path: ['fechaReactivacionPrevista'],
  });

export const ResumeSubscriptionRequestSchema = z.object({
  version: VersionSchema,
  motivo: optionalMotivo,
});

export const CancelSubscriptionRequestSchema = z.object({
  version: VersionSchema,
  fechaBajaEfectiva: BusinessDateSchema,
  motivo: motivoMin5('Indique un motivo de baja de al menos 5 caracteres.'),
});

export const FinalizeSubscriptionRequestSchema = z.object({
  version: VersionSchema,
  fechaFin: BusinessDateSchema,
  motivo: motivoMin5('Indique un motivo de finalización de al menos 5 caracteres.'),
});

export const EvaluateTierRequestSchema = z.object({
  volumenFacturacionAnualCents: CentsNonNegativeSchema,
});

export const CreatePriceProposalRequestSchema = z
  .object({
    origen: OrigenPropuestaSchema,
    tramoPropuestoId: z.string().uuid('El identificador de tramo no es válido.').nullable().optional(),
    importePropuestoCents: CentsNonNegativeSchema,
    fechaVigenciaAplicacion: BusinessDateSchema,
    volumenFacturacionAnualCents: CentsNonNegativeSchema.nullable().optional(),
    fuenteFacturacion: z.string().trim().max(500, 'La fuente de facturación no puede superar 500 caracteres.').nullable().optional(),
    motivo: motivoMin5('Indique un motivo de al menos 5 caracteres.'),
  })
  .superRefine((v, ctx) => {
    if (v.origen !== 'REVISION_TRAMO_ANUAL') return;
    if (v.volumenFacturacionAnualCents === null || v.volumenFacturacionAnualCents === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['volumenFacturacionAnualCents'],
        message: 'La revisión anual de tramo exige el volumen de facturación anual verificado.',
      });
    }
    if ((v.fuenteFacturacion ?? '').trim().length < 5) {
      ctx.addIssue({
        code: 'custom',
        path: ['fuenteFacturacion'],
        message: 'Indique la fuente de facturación utilizada (mínimo 5 caracteres).',
      });
    }
  });

export const ApprovePriceProposalRequestSchema = z.object({
  comentariosEvaluacion: z.string().trim().max(500, 'Los comentarios no pueden superar 500 caracteres.').optional(),
  confirmarRegularizacionManual: z.boolean().default(false),
});

export const RejectPriceProposalRequestSchema = z.object({
  comentariosEvaluacion: z
    .string({ error: 'Indique el motivo del rechazo (mínimo 5 caracteres).' })
    .trim()
    .min(5, 'Indique el motivo del rechazo (mínimo 5 caracteres).')
    .max(500, 'Los comentarios no pueden superar 500 caracteres.'),
});

export const SubscriptionsListQuerySchema = PaginationQuerySchema.extend({
  clienteId: z.string().uuid('El identificador de cliente no es válido.').optional(),
  planTarifarioId: z.string().uuid('El identificador de plan tarifario no es válido.').optional(),
  estado: EstadoSuscripcionSchema.optional(),
  q: z.string().trim().max(100, 'El texto de búsqueda no puede superar 100 caracteres.').optional(),
  reactivacionPendiente: queryBool.optional(),
  activacionFutura: queryBool.optional(),
});

export const PriceProposalsListQuerySchema = PaginationQuerySchema.extend({
  estado: EstadoPropuestaSchema.optional(),
  origen: OrigenPropuestaSchema.optional(),
  suscripcionId: z.string().uuid('El identificador de suscripción no es válido.').optional(),
  clienteId: z.string().uuid('El identificador de cliente no es válido.').optional(),
  soloRetroactivas: queryBool.optional(),
});

export const TierReviewsListQuerySchema = PaginationQuerySchema.extend({
  soloElegibles: queryBool.default('true'),
});

/* ------------------------------------------------------------------------------------------------
 * DTOs de respuesta
 * ---------------------------------------------------------------------------------------------- */

const UserRefSchema = z.object({ id: z.string(), nombre: z.string(), email: z.string() });

export const ProrrateoResultSchema = z.object({
  estrategia: EstrategiaProrrateoSchema,
  aplicaProrrateo: z.boolean(),
  importeProrrateadoCents: z.number().int(),
  tarifaMensualCents: z.number().int(),
  divisa: z.string(),
  fechaInicio: z.string(),
  fechaFinPeriodoInicial: z.string(),
  fechaInicioCicloOrdinario: z.string(),
  diasFacturados: z.number().int(),
  diasTotalesMes: z.number().int(),
  esUltimoDiaMes: z.boolean(),
  formulaLegible: z.string(),
  desglose: z.string(),
});

export const SubscriptionSummarySchema = z.object({
  id: z.string(),
  clienteId: z.string(),
  clienteNombre: z.string(),
  planTarifarioId: z.string(),
  planCodigo: z.string(),
  planNombre: z.string(),
  tramoAnualId: z.string().nullable(),
  tramoNombre: z.string().nullable(),
  estado: EstadoSuscripcionSchema,
  fechaInicio: z.string(),
  fechaFin: z.string().nullable(),
  fechaBajaEfectiva: z.string().nullable(),
  fechaPausaInicio: z.string().nullable(),
  fechaReactivacionPrevista: z.string().nullable(),
  tarifaAcordadaCents: z.number().int(),
  divisa: z.string(),
  prorrateoInicialCents: z.number().int(),
  responsable: UserRefSchema.nullable(),
  reactivacionPendienteRevision: z.boolean(),
  activacionFutura: z.boolean(),
  accesoVia: AccesoViaSchema,
  version: z.number().int().positive(),
  updatedAt: z.string(),
});

export const HistoricoTarifaPublicSchema = z.object({
  id: z.string(),
  suscripcionId: z.string(),
  tramoAnualId: z.string().nullable(),
  tramoNombre: z.string().nullable(),
  fechaInicioVigencia: z.string(),
  fechaFinVigencia: z.string().nullable(),
  importeTarifaCents: z.number().int(),
  divisa: z.string(),
  motivoCambio: z.string(),
  propuestaAjusteId: z.string().nullable(),
  registradoPor: UserRefSchema,
  createdAt: z.string(),
});

export const PriceProposalPublicSchema = z.object({
  id: z.string(),
  suscripcionId: z.string(),
  clienteId: z.string(),
  clienteNombre: z.string(),
  planNombre: z.string(),
  origen: OrigenPropuestaSchema,
  tramoActualId: z.string().nullable(),
  tramoActualNombre: z.string().nullable(),
  tramoPropuestoId: z.string().nullable(),
  tramoPropuestoNombre: z.string().nullable(),
  fechaSolicitud: z.string(),
  fechaVigenciaAplicacion: z.string(),
  importeAnteriorCents: z.number().int(),
  importePropuestoCents: z.number().int(),
  diferenciaCents: z.number().int(),
  divisa: z.string(),
  volumenFacturacionAnualCents: z.number().int().nullable(),
  fuenteFacturacion: z.string().nullable(),
  esRetroactiva: z.boolean(),
  requiereRegularizacion: z.boolean(),
  regularizacionConfirmada: z.boolean(),
  requiereAprobadorIndependiente: z.boolean(),
  motivo: z.string(),
  estado: EstadoPropuestaSchema,
  solicitadoPor: UserRefSchema,
  evaluadoPor: UserRefSchema.nullable(),
  fechaEvaluacion: z.string().nullable(),
  comentariosEvaluacion: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const SubscriptionDetailSchema = SubscriptionSummarySchema.extend({
  cliente: z.object({
    id: z.string(),
    nombre: z.string(),
    estado: EstadoClienteSchema,
    divisa: z.string().nullable(),
    billingReadiness: ClientBillingReadinessSchema,
  }),
  plan: z.object({
    id: z.string(),
    codigo: z.string(),
    nombre: z.string(),
    vigente: z.boolean(),
    divisa: z.string(),
    tarifaEstandarCents: z.number().int(),
    tieneTramosActivos: z.boolean(),
  }),
  tramo: TramoAnualPublicSchema.nullable(),
  motivoEstado: z.string().nullable(),
  motivoPausa: z.string().nullable(),
  avisoReactivacionEmitidoEn: z.string().nullable(),
  condicionesPagoDias: z.number().int().nullable(),
  condicionesPago: z.string().nullable(),
  enlaceContrato: z.string().nullable(),
  conservaRecobroPendiente: z.boolean(),
  ultimaRevisionTramoFecha: z.string().nullable(),
  prorrateo: z.object({
    estrategia: EstrategiaProrrateoSchema,
    importeCents: z.number().int(),
    diasFacturados: z.number().int(),
    diasMes: z.number().int(),
    formula: z.string(),
  }),
  operacionesPermitidas: z.array(SuscripcionAccionSchema),
  elegibleFacturacionRecurrente: z.boolean(),
  elegibleRevisionAnual: z.boolean(),
  historicoTarifas: z.array(HistoricoTarifaPublicSchema),
  propuestasAjuste: z.array(PriceProposalPublicSchema),
  creadoPorUsuarioId: z.string(),
  createdAt: z.string(),
});

export const TierReviewItemSchema = z.object({
  suscripcionId: z.string(),
  clienteId: z.string(),
  clienteNombre: z.string(),
  planTarifarioId: z.string(),
  planNombre: z.string(),
  tramoAnualId: z.string().nullable(),
  tramoNombre: z.string().nullable(),
  tarifaAcordadaCents: z.number().int(),
  divisa: z.string(),
  fechaReferenciaRevision: z.string(),
  diasDesdeUltimaRevision: z.number().int(),
  elegible: z.boolean(),
  propuestasPendientes: z.number().int().nonnegative(),
  accesoVia: AccesoViaSchema,
});

export const TierEvaluationSchema = z.object({
  suscripcionId: z.string(),
  volumenFacturacionAnualCents: z.number().int(),
  tramoActualId: z.string().nullable(),
  tarifaActualCents: z.number().int(),
  divisa: z.string(),
  tramoSugerido: TramoAnualPublicSchema.nullable(),
  tarifaSugeridaCents: z.number().int().nullable(),
  diferenciaCents: z.number().int().nullable(),
  cambiaTramo: z.boolean(),
  mensaje: z.string(),
});

export const ProrationPreviewResponseSchema = z.object({ preview: ProrrateoResultSchema });
export const SubscriptionResponseSchema = z.object({ subscription: SubscriptionDetailSchema });
export const SubscriptionsListResponseSchema = z.object({
  items: z.array(SubscriptionSummarySchema),
  pagination: PaginationMetaSchema,
  reactivacionesPendientes: z.number().int().nonnegative(),
});
export const TierReviewsListResponseSchema = z.object({ items: z.array(TierReviewItemSchema), pagination: PaginationMetaSchema });
export const TierEvaluationResponseSchema = z.object({ evaluacion: TierEvaluationSchema });
export const PriceProposalResponseSchema = z.object({ proposal: PriceProposalPublicSchema });
export const PriceProposalsListResponseSchema = z.object({ items: z.array(PriceProposalPublicSchema), pagination: PaginationMetaSchema });

export type EstadoSuscripcion = z.infer<typeof EstadoSuscripcionSchema>;
export type EstrategiaProrrateo = z.infer<typeof EstrategiaProrrateoSchema>;
export type OrigenPropuesta = z.infer<typeof OrigenPropuestaSchema>;
export type EstadoPropuesta = z.infer<typeof EstadoPropuestaSchema>;
export type SuscripcionAccionDto = z.infer<typeof SuscripcionAccionSchema>;
export type ProrationPreviewRequest = z.infer<typeof ProrationPreviewRequestSchema>;
export type CreateSubscriptionRequest = z.infer<typeof CreateSubscriptionRequestSchema>;
export type UpdateSubscriptionRequest = z.infer<typeof UpdateSubscriptionRequestSchema>;
export type ActivateSubscriptionRequest = z.infer<typeof ActivateSubscriptionRequestSchema>;
export type PauseSubscriptionRequest = z.infer<typeof PauseSubscriptionRequestSchema>;
export type ResumeSubscriptionRequest = z.infer<typeof ResumeSubscriptionRequestSchema>;
export type CancelSubscriptionRequest = z.infer<typeof CancelSubscriptionRequestSchema>;
export type FinalizeSubscriptionRequest = z.infer<typeof FinalizeSubscriptionRequestSchema>;
export type EvaluateTierRequest = z.infer<typeof EvaluateTierRequestSchema>;
export type CreatePriceProposalRequest = z.infer<typeof CreatePriceProposalRequestSchema>;
export type ApprovePriceProposalRequest = z.infer<typeof ApprovePriceProposalRequestSchema>;
export type RejectPriceProposalRequest = z.infer<typeof RejectPriceProposalRequestSchema>;
export type SubscriptionsListQuery = z.infer<typeof SubscriptionsListQuerySchema>;
export type PriceProposalsListQuery = z.infer<typeof PriceProposalsListQuerySchema>;
export type TierReviewsListQuery = z.infer<typeof TierReviewsListQuerySchema>;
export type ProrrateoResultDto = z.infer<typeof ProrrateoResultSchema>;
export type SubscriptionSummary = z.infer<typeof SubscriptionSummarySchema>;
export type SubscriptionDetail = z.infer<typeof SubscriptionDetailSchema>;
export type HistoricoTarifaPublic = z.infer<typeof HistoricoTarifaPublicSchema>;
export type PriceProposalPublic = z.infer<typeof PriceProposalPublicSchema>;
export type TierReviewItem = z.infer<typeof TierReviewItemSchema>;
export type TierEvaluation = z.infer<typeof TierEvaluationSchema>;
export type SubscriptionsListResponse = z.infer<typeof SubscriptionsListResponseSchema>;
export type TierReviewsListResponse = z.infer<typeof TierReviewsListResponseSchema>;
export type PriceProposalsListResponse = z.infer<typeof PriceProposalsListResponseSchema>;
