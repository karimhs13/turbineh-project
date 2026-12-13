import { z } from 'zod';
import {
  BANDEJA_NOTIFICACIONES_VALUES,
  CANAL_NOTIFICACION_VALUES,
  COMMAND_TYPE_VALUES,
  DESTINATARIO_NOTIFICACION_VALUES,
  DESTINATARIO_REGLA_ALERTA_VALUES,
  ENTIDAD_APROBACION_VALUES,
  ENTIDAD_COMENTARIO_VALUES,
  ENTIDAD_NOTIFICACION_VALUES,
  ESTADO_COMANDO_VALUES,
  ESTADO_NOTIFICACION_VALUES,
  ESTADO_SOLICITUD_VALUES,
  MOTIVO_PAUSA_COMANDO_VALUES,
  ORIGEN_FALLO_ALERTA_VALUES,
  TIPO_COMENTARIO_VALUES,
  TIPO_CONDICION_ALERTA_VALUES,
  TIPO_NOTIFICACION_VALUES,
  TIPO_OPERACION_APROBACION_VALUES,
} from '../operations';
import { PRIORIDAD_VALUES } from '../payments';
import { UserRefSchema, VersionSchema } from './billing-catalog';
import { BusinessDateSchema } from './subscriptions';

/**
 * Contratos Zod compartidos del Módulo 6 (Operativa Diaria) — SLICE-10.
 * Todos los importes van en céntimos enteros (`INTEGER`); los porcentajes en puntos básicos (`INTEGER`);
 * fechas contables en BusinessDate (`YYYY-MM-DD`); instantes en ISO-8601 UTC (`TEXT`).
 */

export const TipoOperacionAprobacionSchema = z.enum(TIPO_OPERACION_APROBACION_VALUES);
export const EntidadAprobacionSchema = z.enum(ENTIDAD_APROBACION_VALUES);
export const EstadoSolicitudSchema = z.enum(ESTADO_SOLICITUD_VALUES);
export const CommandTypeSchema = z.enum(COMMAND_TYPE_VALUES);
export const EstadoComandoSchema = z.enum(ESTADO_COMANDO_VALUES);
export const TipoCondicionAlertaSchema = z.enum(TIPO_CONDICION_ALERTA_VALUES);
export const DestinatarioReglaAlertaSchema = z.enum(DESTINATARIO_REGLA_ALERTA_VALUES);
export const DestinatarioNotificacionSchema = z.enum(DESTINATARIO_NOTIFICACION_VALUES);
export const TipoNotificacionSchema = z.enum(TIPO_NOTIFICACION_VALUES);
export const CanalNotificacionSchema = z.enum(CANAL_NOTIFICACION_VALUES);
export const EstadoNotificacionSchema = z.enum(ESTADO_NOTIFICACION_VALUES);
export const EntidadNotificacionSchema = z.enum(ENTIDAD_NOTIFICACION_VALUES);
export const EntidadComentarioSchema = z.enum(ENTIDAD_COMENTARIO_VALUES);
export const TipoComentarioSchema = z.enum(TIPO_COMENTARIO_VALUES);
export const PrioridadOperativaSchema = z.enum(PRIORIDAD_VALUES);
export const BandejaNotificacionesSchema = z.enum(BANDEJA_NOTIFICACIONES_VALUES);
export const MotivoPausaComandoSchema = z.enum(MOTIVO_PAUSA_COMANDO_VALUES);
export const OrigenFalloAlertaSchema = z.enum(ORIGEN_FALLO_ALERTA_VALUES);

const UuidSchema = z.string().uuid('El identificador no es válido.');
const CurrencySchema = z
  .string({ error: 'La divisa es obligatoria.' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'La divisa debe ser un código ISO 4217 de 3 letras (p. ej. EUR, CHF, USD).');

const LimitOffsetQueryBase = z.object({
  limit: z.coerce
    .number({ error: 'El límite debe ser un número entero.' })
    .int('El límite debe ser un número entero.')
    .min(1, 'El límite mínimo es 1.')
    .max(100, 'El límite máximo es 100.')
    .default(50),
  offset: z.coerce
    .number({ error: 'El desplazamiento debe ser un número entero.' })
    .int('El desplazamiento debe ser un número entero.')
    .min(0, 'El desplazamiento no puede ser negativo.')
    .default(0),
});

const QueryBoolSchema = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'boolean') return val;
  if (val === 'true' || val === '1') return true;
  if (val === 'false' || val === '0') return false;
  return val;
}, z.boolean().optional());

/* ------------------------------------------------------------------------------------------------
 * 1. Mesa de Trabajo Diaria (FR-66)
 * ---------------------------------------------------------------------------------------------- */

export const dailyWorkbenchQuerySchema = z.object({
  fecha: BusinessDateSchema.optional(),
});

export type DailyWorkbenchQuery = z.infer<typeof dailyWorkbenchQuerySchema>;

/* ------------------------------------------------------------------------------------------------
 * 2. Bandeja de Aprobaciones y Suplentes (FR-33, FR-34, RB-07, NFR-23)
 * ---------------------------------------------------------------------------------------------- */

export const listApprovalsQuerySchema = LimitOffsetQueryBase.extend({
  estado: EstadoSolicitudSchema.optional(),
  tipoOperacion: TipoOperacionAprobacionSchema.optional(),
  aprobadorId: UuidSchema.optional(),
  soloAccionables: QueryBoolSchema,
});

export const createApprovalSchema = z.object({
  tipoOperacion: z.literal('REGULARIZACION_MANUAL', {
    error: 'Solo se pueden crear solicitudes manuales de tipo REGULARIZACION_MANUAL.',
  }),
  entidadTipo: z.enum(['CLIENTE', 'FACTURA'], {
    error: 'La entidad asociada debe ser CLIENTE o FACTURA.',
  }),
  entidadId: UuidSchema,
  clienteId: UuidSchema,
  titulo: z
    .string({ error: 'El título de la solicitud es obligatorio.' })
    .trim()
    .min(3, 'El título debe tener entre 3 y 140 caracteres.')
    .max(140, 'El título debe tener entre 3 y 140 caracteres.'),
  motivo: z
    .string({ error: 'El motivo de la solicitud es obligatorio.' })
    .trim()
    .min(5, 'El motivo debe tener entre 5 y 500 caracteres.')
    .max(500, 'El motivo debe tener entre 5 y 500 caracteres.'),
  importeCents: z
    .number({ error: 'El importe debe ser un número entero en céntimos.' })
    .int('El importe debe ser un entero en céntimos.')
    .nonnegative('El importe no puede ser negativo.'),
  divisa: CurrencySchema,
  aprobadorAsignadoUsuarioId: UuidSchema.nullish(),
});

export const approveApprovalSchema = z.object({
  version: VersionSchema,
  comentariosResolucion: z
    .string()
    .trim()
    .max(500, 'Los comentarios de resolución no pueden superar 500 caracteres.')
    .nullish(),
  confirmarIrreversible: z.boolean().default(false),
});

export const rejectApprovalSchema = z.object({
  version: VersionSchema,
  comentariosResolucion: z
    .string({ error: 'El motivo de rechazo es obligatorio.' })
    .trim()
    .min(5, 'Los comentarios de rechazo deben tener entre 5 y 500 caracteres.')
    .max(500, 'Los comentarios de rechazo deben tener entre 5 y 500 caracteres.'),
});

export const resolveApprovalSchema = approveApprovalSchema;

export const reassignApprovalSchema = z.object({
  version: VersionSchema,
  nuevoAprobadorUsuarioId: UuidSchema,
  motivo: z
    .string({ error: 'El motivo de reasignación es obligatorio.' })
    .trim()
    .min(5, 'El motivo de reasignación debe tener entre 5 y 300 caracteres.')
    .max(300, 'El motivo de reasignación debe tener entre 5 y 300 caracteres.'),
});

export const createDeputySchema = z
  .object({
    titularUsuarioId: UuidSchema,
    suplenteUsuarioId: UuidSchema,
    fechaInicio: BusinessDateSchema,
    fechaFin: BusinessDateSchema,
    motivo: z
      .string({ error: 'El motivo de la suplencia es obligatorio.' })
      .trim()
      .min(5, 'El motivo debe tener entre 5 y 300 caracteres.')
      .max(300, 'El motivo debe tener entre 5 y 300 caracteres.'),
  })
  .refine((data) => data.titularUsuarioId !== data.suplenteUsuarioId, {
    message: 'El titular y el suplente deben ser usuarios distintos.',
    path: ['suplenteUsuarioId'],
  })
  .refine((data) => data.fechaFin >= data.fechaInicio, {
    message: 'La fecha de fin debe ser igual o posterior a la fecha de inicio.',
    path: ['fechaFin'],
  });

export type ListApprovalsQuery = z.infer<typeof listApprovalsQuerySchema>;
export type CreateApprovalInput = z.infer<typeof createApprovalSchema>;
export type ApproveApprovalInput = z.infer<typeof approveApprovalSchema>;
export type RejectApprovalInput = z.infer<typeof rejectApprovalSchema>;
export type ReassignApprovalInput = z.infer<typeof reassignApprovalSchema>;
export type CreateDeputyInput = z.infer<typeof createDeputySchema>;

/* ------------------------------------------------------------------------------------------------
 * 3. Comandos y Undo (Patrón Command — FR-42)
 * ---------------------------------------------------------------------------------------------- */

export const pauseRemindersCommandSchema = z.object({
  facturaId: UuidSchema,
  motivoPausa: MotivoPausaComandoSchema,
  detalle: z
    .string({ error: 'El detalle de la pausa es obligatorio.' })
    .trim()
    .min(5, 'El detalle debe tener entre 5 y 300 caracteres.')
    .max(300, 'El detalle debe tener entre 5 y 300 caracteres.'),
  fechaRevision: BusinessDateSchema.nullish(),
});

export const undoCommandSchema = z.object({
  motivo: z
    .string({ error: 'El motivo para deshacer es obligatorio.' })
    .trim()
    .min(3, 'El motivo debe tener entre 3 y 300 caracteres.')
    .max(300, 'El motivo debe tener entre 3 y 300 caracteres.'),
});

export type PauseRemindersCommandInput = z.infer<typeof pauseRemindersCommandSchema>;
export type UndoCommandInput = z.infer<typeof undoCommandSchema>;

/* ------------------------------------------------------------------------------------------------
 * 4. Reglas de Alerta Corporativa (Patrón Strategy — FR-26, FR-79, NFR-19, A-13)
 * ---------------------------------------------------------------------------------------------- */

export const alertRuleParametrosSchema = z
  .object({
    ventanaMeses: z
      .number()
      .int('La ventana de meses debe ser un número entero.')
      .min(1, 'La ventana mínima es de 1 mes.')
      .max(24, 'La ventana máxima es de 24 meses.')
      .optional(),
    minFacturasHistoricas: z
      .number()
      .int('El mínimo de facturas históricas debe ser un número entero.')
      .min(1, 'El mínimo de facturas históricas es 1.')
      .max(12, 'El máximo de facturas históricas configurables es 12.')
      .optional(),
    incluirVencidas: z.boolean().optional(),
    origenes: z.array(OrigenFalloAlertaSchema).min(1, 'Debe indicar al menos un origen de fallo.').optional(),
  })
  .default({});

function validateThresholdRange(
  tipoCondicion: (typeof TIPO_CONDICION_ALERTA_VALUES)[number],
  umbralValor: number,
  ctx: z.RefinementCtx,
): void {
  if (tipoCondicion === 'DESVIACION_PORCENTUAL' && (umbralValor < 100 || umbralValor > 100000)) {
    ctx.addIssue({
      code: 'custom',
      path: ['umbralValor'],
      message: 'Para DESVIACION_PORCENTUAL, el umbral en puntos básicos debe estar entre 100 (1 %) y 100000 (1000 %).',
    });
  } else if (tipoCondicion === 'VENCIMIENTO_PROXIMO' && (umbralValor < 1 || umbralValor > 90)) {
    ctx.addIssue({
      code: 'custom',
      path: ['umbralValor'],
      message: 'Para VENCIMIENTO_PROXIMO, el umbral en días debe estar entre 1 y 90.',
    });
  } else if (tipoCondicion === 'FALLO_OPERATIVO' && (umbralValor < 1 || umbralValor > 100)) {
    ctx.addIssue({
      code: 'custom',
      path: ['umbralValor'],
      message: 'Para FALLO_OPERATIVO, el recuento mínimo debe estar entre 1 y 100.',
    });
  }
}

export const createAlertRuleSchema = z
  .object({
    codigo: z
      .string({ error: 'El código de regla es obligatorio.' })
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,40}$/, 'El código debe tener entre 3 y 40 caracteres (A-Z, 0-9, _ o -).'),
    nombre: z
      .string({ error: 'El nombre de la regla es obligatorio.' })
      .trim()
      .min(3, 'El nombre debe tener entre 3 y 120 caracteres.')
      .max(120, 'El nombre debe tener entre 3 y 120 caracteres.'),
    descripcion: z
      .string({ error: 'La descripción de la regla es obligatoria.' })
      .trim()
      .min(5, 'La descripción debe tener entre 5 y 400 caracteres.')
      .max(400, 'La descripción debe tener entre 5 y 400 caracteres.'),
    tipoCondicion: TipoCondicionAlertaSchema,
    umbralValor: z
      .number({ error: 'El umbral debe ser un entero positivo.' })
      .int('El umbral debe ser un número entero.')
      .positive('El umbral debe ser mayor que cero.'),
    parametros: alertRuleParametrosSchema,
    prioridad: PrioridadOperativaSchema.default('MEDIA'),
    canalDefecto: CanalNotificacionSchema.default('TIEMPO_REAL'),
    destinatarioTipo: DestinatarioReglaAlertaSchema.default('RESPONSABLE_CARTERA'),
    activa: z.boolean().default(true),
  })
  .superRefine((data, ctx) => validateThresholdRange(data.tipoCondicion, data.umbralValor, ctx));

export const updateAlertRuleSchema = z.object({
  version: VersionSchema,
  nombre: z
    .string()
    .trim()
    .min(3, 'El nombre debe tener entre 3 y 120 caracteres.')
    .max(120, 'El nombre debe tener entre 3 y 120 caracteres.')
    .optional(),
  descripcion: z
    .string()
    .trim()
    .min(5, 'La descripción debe tener entre 5 y 400 caracteres.')
    .max(400, 'La descripción debe tener entre 5 y 400 caracteres.')
    .optional(),
  umbralValor: z
    .number()
    .int('El umbral debe ser un número entero.')
    .positive('El umbral debe ser mayor que cero.')
    .optional(),
  parametros: alertRuleParametrosSchema.optional(),
  prioridad: PrioridadOperativaSchema.optional(),
  canalDefecto: CanalNotificacionSchema.optional(),
  destinatarioTipo: DestinatarioReglaAlertaSchema.optional(),
  activa: z.boolean().optional(),
});

export const previewAlertRuleSchema = z
  .object({
    reglaId: UuidSchema.optional(),
    nombre: z.string().trim().min(3).max(120).default('Previsualización de regla'),
    tipoCondicion: TipoCondicionAlertaSchema,
    umbralValor: z.number().int().positive(),
    parametros: alertRuleParametrosSchema,
    prioridad: PrioridadOperativaSchema.default('MEDIA'),
    canalDefecto: CanalNotificacionSchema.default('TIEMPO_REAL'),
    destinatarioTipo: DestinatarioReglaAlertaSchema.default('RESPONSABLE_CARTERA'),
    fechaNegocio: BusinessDateSchema.optional(),
  })
  .superRefine((data, ctx) => validateThresholdRange(data.tipoCondicion, data.umbralValor, ctx));

export const evaluateAlertsSchema = z.object({
  fechaNegocio: BusinessDateSchema.optional(),
});

export type AlertRuleParametros = z.infer<typeof alertRuleParametrosSchema>;
export type CreateAlertRuleInput = z.infer<typeof createAlertRuleSchema>;
export type UpdateAlertRuleInput = z.infer<typeof updateAlertRuleSchema>;
export type PreviewAlertRuleInput = z.infer<typeof previewAlertRuleSchema>;
export type EvaluateAlertsInput = z.infer<typeof evaluateAlertsSchema>;

/* ------------------------------------------------------------------------------------------------
 * 5. Notificaciones Internas y Preferencias (FR-27, FR-65, NFR-40, RB-25, Q-09)
 * ---------------------------------------------------------------------------------------------- */

export const listNotificationsQuerySchema = LimitOffsetQueryBase.extend({
  tipo: TipoNotificacionSchema.optional(),
  prioridad: PrioridadOperativaSchema.optional(),
  estado: EstadoNotificacionSchema.optional(),
  canal: CanalNotificacionSchema.optional(),
  bandeja: BandejaNotificacionesSchema.optional(),
});

export const updateNotificationStateSchema = z.object({
  estado: z.enum(['LEIDA', 'ATENDIDA', 'RESUELTA'], {
    error: 'El nuevo estado debe ser LEIDA, ATENDIDA o RESUELTA.',
  }),
  notasResolucion: z
    .string()
    .trim()
    .max(400, 'Las notas de resolución no pueden superar 400 caracteres.')
    .nullish(),
});

export const updateNotificationPreferencesSchema = z.object({
  preferencias: z
    .array(
      z.object({
        tipoNotificacion: TipoNotificacionSchema,
        canal: CanalNotificacionSchema,
        silenciada: z.boolean().default(false),
      }),
    )
    .min(1, 'Debe indicar al menos una preferencia de notificación.')
    .max(3, 'Solo existen 3 tipos de notificación configurables.'),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
export type UpdateNotificationStateInput = z.infer<typeof updateNotificationStateSchema>;
export type UpdateNotificationPreferencesInput = z.infer<typeof updateNotificationPreferencesSchema>;

/* ------------------------------------------------------------------------------------------------
 * 6. Comentarios Internos con @menciones (FR-39, FR-84, RB-32)
 * ---------------------------------------------------------------------------------------------- */

export const listCommentsQuerySchema = LimitOffsetQueryBase.extend({
  entidadTipo: EntidadComentarioSchema,
  entidadId: UuidSchema,
});

export const createCommentSchema = z.object({
  entidadTipo: EntidadComentarioSchema,
  entidadId: UuidSchema,
  tipo: TipoComentarioSchema.default('OPERATIVO'),
  contenido: z
    .string({ error: 'El contenido del comentario es obligatorio.' })
    .trim()
    .min(1, 'El comentario no puede estar vacío.')
    .max(2000, 'El comentario no puede superar 2000 caracteres.'),
  mencionUsuarioIds: z.array(UuidSchema).max(20).optional(),
});

export const updateCommentSchema = z.object({
  version: VersionSchema,
  contenido: z
    .string({ error: 'El contenido del comentario es obligatorio.' })
    .trim()
    .min(1, 'El comentario no puede estar vacío.')
    .max(2000, 'El comentario no puede superar 2000 caracteres.'),
  mencionUsuarioIds: z.array(UuidSchema).max(20).optional(),
});

export type ListCommentsQuery = z.infer<typeof listCommentsQuerySchema>;
export type CreateCommentInput = z.infer<typeof createCommentSchema>;
export type UpdateCommentInput = z.infer<typeof updateCommentSchema>;

/* ------------------------------------------------------------------------------------------------
 * 7. DTOs de respuesta compartidos (Backend ↔ Cliente React)
 * ---------------------------------------------------------------------------------------------- */

export type UserRef = z.infer<typeof UserRefSchema>;

export interface ApprovalDto {
  id: string;
  tipoOperacion: (typeof TIPO_OPERACION_APROBACION_VALUES)[number];
  entidadTipo: (typeof ENTIDAD_APROBACION_VALUES)[number];
  entidadId: string;
  clienteId: string;
  clienteNombre: string;
  titulo: string;
  motivo: string;
  importeCents: number;
  divisa: string;
  importeMonedaBaseCents: number;
  monedaBaseSnapshot: string;
  payload: Record<string, unknown>;
  estado: (typeof ESTADO_SOLICITUD_VALUES)[number];
  solicitante: UserRef;
  aprobadorAsignado: UserRef | null;
  aprobadorOriginal: UserRef | null;
  resueltoPor: UserRef | null;
  comentariosResolucion: string | null;
  fechaSolicitud: string;
  fechaResolucion: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  canResolve: boolean;
  blockedBySelfApproval: boolean;
  requiresExplicitConfirmation: boolean;
  resolvedViaDeputy: boolean;
}

export interface ApprovalsListResponse {
  items: ApprovalDto[];
  total: number;
  limit: number;
  offset: number;
}

export interface ApprovalDeputyDto {
  id: string;
  titular: UserRef;
  suplente: UserRef;
  fechaInicio: string;
  fechaFin: string;
  motivo: string;
  activa: boolean;
  vigenteHoy: boolean;
  creadoPor: UserRef;
  revocadoPor: UserRef | null;
  revocadoEn: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommandExecutionDto {
  id: string;
  commandType: (typeof COMMAND_TYPE_VALUES)[number];
  entidadTipo: string;
  entidadId: string;
  reversible: boolean;
  estado: (typeof ESTADO_COMANDO_VALUES)[number];
  motivo: string | null;
  ejecutadoPor: UserRef;
  ejecutadoEn: string;
  deshechoPor: UserRef | null;
  deshechoEn: string | null;
  motivoDeshacer: string | null;
  undoExpiresAt: string | null;
  canUndoNow: boolean;
}

export interface CommandResultDto<TData = unknown> {
  commandId: string;
  commandType: (typeof COMMAND_TYPE_VALUES)[number];
  reversible: boolean;
  undoExpiresAt: string | null;
  data: TData;
}

export interface AlertRuleDto {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string;
  tipoCondicion: (typeof TIPO_CONDICION_ALERTA_VALUES)[number];
  umbralValor: number;
  parametros: AlertRuleParametros;
  prioridad: (typeof PRIORIDAD_VALUES)[number];
  canalDefecto: (typeof CANAL_NOTIFICACION_VALUES)[number];
  destinatarioTipo: (typeof DESTINATARIO_REGLA_ALERTA_VALUES)[number];
  activa: boolean;
  configuradoPor: UserRef;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface AlertPreviewMatchDto {
  entidadTipo: 'FACTURA' | 'INCIDENCIA' | 'TAREA_BATCH';
  entidadId: string;
  clienteId: string | null;
  clienteNombre: string | null;
  responsableUsuarioId: string | null;
  titulo: string;
  mensaje: string;
  claveDeduplicacion: string;
  enlaceRuta: string;
  metricas: Record<string, number | string>;
}

export interface AlertPreviewResponse {
  fechaNegocio: string;
  tipoCondicion: (typeof TIPO_CONDICION_ALERTA_VALUES)[number];
  totalCoincidencias: number;
  coincidencias: AlertPreviewMatchDto[];
}

export interface AlertEvaluationResponse {
  fechaNegocio: string;
  reglasEvaluadas: number;
  candidatosDetectados: number;
  notificacionesCreadas: number;
  duplicadasOmitidas: number;
  detallePorRegla: Array<{
    reglaId: string;
    codigo: string;
    candidatos: number;
    creadas: number;
  }>;
}

export interface NotificationDto {
  id: string;
  destinatarioUsuarioId: string | null;
  destinatarioTipo: (typeof DESTINATARIO_NOTIFICACION_VALUES)[number];
  tipo: (typeof TIPO_NOTIFICACION_VALUES)[number];
  categoriaEvento: string;
  canal: (typeof CANAL_NOTIFICACION_VALUES)[number];
  prioridad: (typeof PRIORIDAD_VALUES)[number];
  estado: (typeof ESTADO_NOTIFICACION_VALUES)[number];
  requiereAccion: boolean;
  titulo: string;
  mensaje: string;
  reglaAlertaId: string | null;
  entidadTipo: (typeof ENTIDAD_NOTIFICACION_VALUES)[number] | null;
  entidadId: string | null;
  clienteId: string | null;
  clienteNombre: string | null;
  enlaceRuta: string | null;
  leidaEn: string | null;
  atendidaPor: UserRef | null;
  atendidaEn: string | null;
  resueltaPor: UserRef | null;
  resueltaEn: string | null;
  notasResolucion: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationsListResponse {
  items: NotificationDto[];
  total: number;
  limit: number;
  offset: number;
}

export interface NotificationPreferenceDto {
  tipoNotificacion: (typeof TIPO_NOTIFICACION_VALUES)[number];
  canal: (typeof CANAL_NOTIFICACION_VALUES)[number];
  silenciada: boolean;
  puedeSilenciar: boolean;
  updatedAt: string | null;
}

export interface NotificationsSummaryResponse {
  pendientesPropias: number;
  noLeidasPropias: number;
  requierenAccionPropias: number;
  pendientesAdministracion: number;
  totalPendientesBadge: number;
  resumenDiario: NotificationDto[];
}

export interface CommentMentionDto {
  usuarioId: string;
  nombre: string;
  email: string;
}

export interface CommentDto {
  id: string;
  entidadTipo: (typeof ENTIDAD_COMENTARIO_VALUES)[number];
  entidadId: string;
  clienteId: string;
  autor: UserRef;
  tipo: (typeof TIPO_COMENTARIO_VALUES)[number];
  restringido: boolean;
  contenido: string;
  menciones: CommentMentionDto[];
  editado: boolean;
  editadoEn: string | null;
  version: number;
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CommentsListResponse {
  items: CommentDto[];
  total: number;
  limit: number;
  offset: number;
  mentionableUsers: Array<{ id: string; nombre: string; email: string; rol: string }>;
}

export interface DailyWorkbenchInvoiceItem {
  id: string;
  numeroFactura: string | null;
  clienteId: string;
  clienteNombre: string;
  estado: string;
  estadoEntrega: string;
  fechaEmision: string | null;
  fechaVencimiento: string | null;
  diasHastaVencimiento: number | null;
  importeTotalCents: number;
  saldoPendienteCents: number;
  divisa: string;
  recordatoriosPausados: boolean;
}

export interface DailyWorkbenchPaymentItem {
  id: string;
  referenciaTransaccion: string;
  concepto: string;
  fechaCobro: string;
  importeCents: number;
  importePendienteImputarCents: number;
  divisa: string;
  estado: string;
  enrutamientoAlerta: string;
  tipoDiscrepancia: string | null;
  clienteSugeridoNombre: string | null;
}

export interface DailyWorkbenchReviewItem {
  kind: 'PROPUESTA_TARIFA' | 'REACTIVACION_SUSCRIPCION';
  id: string;
  clienteId: string;
  clienteNombre: string;
  titulo: string;
  detalle: string;
  fechaReferencia: string;
  enlaceRuta: string;
}

export interface DailyWorkbenchResponse {
  fecha: string;
  esVistaGlobal: boolean;
  resumen: {
    notificacionesPendientes: number;
    vencimientosProximos: number;
    impagos: number;
    fallosEntrega: number;
    conciliacionesPendientes: number;
    aprobacionesPendientes: number;
    revisionesPendientes: number;
  };
  alertasPendientes: NotificationDto[];
  vencimientosProximos: DailyWorkbenchInvoiceItem[];
  impagos: DailyWorkbenchInvoiceItem[];
  fallosEntrega: DailyWorkbenchInvoiceItem[];
  conciliacionesPendientes: DailyWorkbenchPaymentItem[];
  aprobacionesPendientes: ApprovalDto[];
  revisionesPendientes: DailyWorkbenchReviewItem[];
}
