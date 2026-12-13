/**
 * Vocabulario cerrado del Módulo 6 (Operativa Diaria) — Aprobaciones, Suplentes,
 * Comandos, Reglas de Alerta, Notificaciones Internas y Comentarios Internos (SLICE-10).
 *
 * Vive en `src/shared` para que el dominio puro (`src/domain/operations`) no dependa
 * de Drizzle; `src/infrastructure/db/schema/operations.ts` lo reutiliza 1:1.
 */

export const TIPO_OPERACION_APROBACION_VALUES = [
  'FACTURA_DESCUENTO_IMPORTE',
  'PROPUESTA_TARIFA',
  'FACTURA_RECTIFICATIVA',
  'EXPEDIENTE_INCOBRABLE',
  'REGULARIZACION_MANUAL',
] as const;

export const ENTIDAD_APROBACION_VALUES = [
  'FACTURA',
  'PROPUESTA_AJUSTE',
  'FACTURA_RECTIFICATIVA',
  'EXPEDIENTE_INCOBRABLE',
  'CLIENTE',
] as const;

export const ESTADO_SOLICITUD_VALUES = ['PENDIENTE', 'APROBADA', 'RECHAZADA', 'CANCELADA'] as const;

export const COMMAND_TYPE_VALUES = [
  'APROBAR_SOLICITUD',
  'RECHAZAR_SOLICITUD',
  'REASIGNAR_APROBACION',
  'PAUSAR_RECORDATORIOS',
  'REVERTIR_CONCILIACION',
] as const;

export const ESTADO_COMANDO_VALUES = ['EJECUTADO', 'DESHECHO'] as const;

export const TIPO_CONDICION_ALERTA_VALUES = [
  'DESVIACION_PORCENTUAL',
  'VENCIMIENTO_PROXIMO',
  'FALLO_OPERATIVO',
] as const;

export const DESTINATARIO_REGLA_ALERTA_VALUES = [
  'RESPONSABLE_CARTERA',
  'BANDEJA_ADMINISTRACION',
  'AMBOS',
] as const;

export const DESTINATARIO_NOTIFICACION_VALUES = [
  'USUARIO',
  'RESPONSABLE_CARTERA',
  'BANDEJA_ADMINISTRACION',
] as const;

export const TIPO_NOTIFICACION_VALUES = ['INFORMATIVA', 'ALERTA', 'INCIDENCIA'] as const;

export const CANAL_NOTIFICACION_VALUES = ['TIEMPO_REAL', 'RESUMEN_DIARIO'] as const;

export const ESTADO_NOTIFICACION_VALUES = ['PENDIENTE', 'LEIDA', 'ATENDIDA', 'RESUELTA'] as const;

export const ENTIDAD_NOTIFICACION_VALUES = [
  'CLIENTE',
  'FACTURA',
  'EVENTO_COBRO',
  'INCIDENCIA',
  'SOLICITUD_APROBACION',
  'COMENTARIO',
  'SUSCRIPCION',
  'TAREA_BATCH',
] as const;

export const ENTIDAD_COMENTARIO_VALUES = ['CLIENTE', 'FACTURA', 'INCIDENCIA'] as const;

export const TIPO_COMENTARIO_VALUES = ['OPERATIVO', 'RESTRINGIDO'] as const;

export const BANDEJA_NOTIFICACIONES_VALUES = ['PROPIA', 'ADMINISTRACION', 'TODAS'] as const;

export const MOTIVO_PAUSA_COMANDO_VALUES = ['INCIDENCIA', 'DISPUTA', 'SEGUIMIENTO_PAUSADO'] as const;

export const ORIGEN_FALLO_ALERTA_VALUES = ['REBOTE_EMAIL', 'BATCH_ERROR', 'DISCREPANCIA_COBRO'] as const;

export type TipoOperacionAprobacion = (typeof TIPO_OPERACION_APROBACION_VALUES)[number];
export type EntidadAprobacion = (typeof ENTIDAD_APROBACION_VALUES)[number];
export type EstadoSolicitud = (typeof ESTADO_SOLICITUD_VALUES)[number];
export type CommandType = (typeof COMMAND_TYPE_VALUES)[number];
export type EstadoComando = (typeof ESTADO_COMANDO_VALUES)[number];
export type TipoCondicionAlerta = (typeof TIPO_CONDICION_ALERTA_VALUES)[number];
export type DestinatarioReglaAlerta = (typeof DESTINATARIO_REGLA_ALERTA_VALUES)[number];
export type DestinatarioNotificacion = (typeof DESTINATARIO_NOTIFICACION_VALUES)[number];
export type TipoNotificacion = (typeof TIPO_NOTIFICACION_VALUES)[number];
export type CanalNotificacion = (typeof CANAL_NOTIFICACION_VALUES)[number];
export type EstadoNotificacion = (typeof ESTADO_NOTIFICACION_VALUES)[number];
export type EntidadNotificacion = (typeof ENTIDAD_NOTIFICACION_VALUES)[number];
export type EntidadComentario = (typeof ENTIDAD_COMENTARIO_VALUES)[number];
export type TipoComentario = (typeof TIPO_COMENTARIO_VALUES)[number];
export type BandejaNotificaciones = (typeof BANDEJA_NOTIFICACIONES_VALUES)[number];
export type MotivoPausaComando = (typeof MOTIVO_PAUSA_COMANDO_VALUES)[number];
export type OrigenFalloAlerta = (typeof ORIGEN_FALLO_ALERTA_VALUES)[number];
