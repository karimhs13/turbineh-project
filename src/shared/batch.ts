/**
 * Vocabulario cerrado del dominio de Automatización Batch (Módulo 7 — SLICE-08).
 * Compartido entre dominio puro, aplicación, Drizzle, Zod y cliente React.
 */

export const TIPO_PROCESO_BATCH_VALUES = [
  'RECURRING_BILLING',
  'PAYMENT_REMINDERS',
  'DAILY_MAINTENANCE',
] as const;

export const ORIGEN_TAREA_BATCH_VALUES = ['CRON', 'MANUAL_DEMO', 'REANUDACION'] as const;

export const ESTADO_TAREA_BATCH_VALUES = [
  'PENDIENTE',
  'EN_EJECUCION',
  'COMPLETADA',
  'COMPLETADA_CON_ERRORES',
  'FALLIDA',
] as const;

export const ESTADO_ITEM_BATCH_VALUES = ['EXITOSO', 'OMITIDO', 'FALLIDO'] as const;

export const ENTIDAD_ITEM_BATCH_VALUES = ['SUSCRIPCION', 'FACTURA', 'DELEGACION', 'ENVIO'] as const;

export const CODIGO_RESULTADO_BATCH_VALUES = [
  // Facturación mensual recurrente (FR-05, FR-06, FR-31, FR-32, FR-43, FR-53, RB-04, RB-11, RB-17, RB-18)
  'FACTURA_EMITIDA',
  'FACTURA_EMITIDA_SIN_ENVIO',
  'FACTURA_EMITIDA_ENVIO_PENDIENTE',
  'FACTURA_YA_EMITIDA',
  'FECHA_INICIO_FUTURA',
  'BAJA_ANTERIOR_AL_PERIODO',
  'CLIENTE_ESTADO_INVALIDO',
  'DATOS_FISCALES_INCOMPLETOS',
  'SIN_SERIE_ACTIVA',
  'SIN_TASA_CAMBIO',
  'PERIODO_CERRADO',
  // Recordatorios de pago y despacho de aplazados (FR-10, FR-60, FR-61, RB-03, RB-20, RB-21, RB-26)
  'RECORDATORIO_ENVIADO',
  'RECORDATORIO_APLAZADO',
  'RECORDATORIO_PAUSADO',
  'RECORDATORIO_YA_ENVIADO',
  'SIN_CONTACTOS_FACTURACION',
  'ENVIO_APLAZADO_DESPACHADO',
  'ENVIO_APLAZADO_DIA_NO_HABIL',
  'FACTURA_CERRADA_O_PAUSADA',
  'ENVIO_FALLIDO',
  // Mantenimiento diario (FacturaState, FR-54, FR-73)
  'FACTURA_MARCADA_VENCIDA',
  'FACTURA_YA_NO_VENCIBLE',
  'AVISO_REACTIVACION_EMITIDO',
  'DELEGACION_EXPIRADA',
  // Error genérico aislado por elemento (FR-43, NFR-32)
  'ERROR_INESPERADO',
] as const;

export type TipoProcesoBatch = (typeof TIPO_PROCESO_BATCH_VALUES)[number];
export type OrigenTareaBatch = (typeof ORIGEN_TAREA_BATCH_VALUES)[number];
export type EstadoTareaBatch = (typeof ESTADO_TAREA_BATCH_VALUES)[number];
export type EstadoItemBatch = (typeof ESTADO_ITEM_BATCH_VALUES)[number];
export type EntidadItemBatch = (typeof ENTIDAD_ITEM_BATCH_VALUES)[number];
export type CodigoResultadoBatch = (typeof CODIGO_RESULTADO_BATCH_VALUES)[number];

/**
 * Umbral de inactividad tras el cual una tarea en `EN_EJECUCION` se considera interrumpida por una caída real
 * del Worker (límite de CPU, desalojo, despliegue) y pasa a ser reanudable (NFR-47, Q-05).
 * El template renueva `updated_at` tras cada elemento procesado (latido), por lo que una ejecución viva nunca lo supera.
 */
export const BATCH_STALE_RUNNING_THRESHOLD_MS = 15 * 60 * 1000;

/** `true` si la tarea figura `EN_EJECUCION` pero lleva más de `BATCH_STALE_RUNNING_THRESHOLD_MS` sin latido. */
export function isStaleRunningBatchTask(
  task: { estado: EstadoTareaBatch; updatedAt: string },
  nowMs: number,
): boolean {
  if (task.estado !== 'EN_EJECUCION') return false;
  const updatedMs = Date.parse(task.updatedAt);
  return Number.isFinite(updatedMs) && nowMs - updatedMs > BATCH_STALE_RUNNING_THRESHOLD_MS;
}

/** `true` si la tarea puede reanudarse (`FALLIDA`, `COMPLETADA_CON_ERRORES` o `EN_EJECUCION` interrumpida). */
export function isResumableBatchTask(task: { estado: EstadoTareaBatch; updatedAt: string }, nowMs: number): boolean {
  return task.estado === 'FALLIDA' || task.estado === 'COMPLETADA_CON_ERRORES' || isStaleRunningBatchTask(task, nowMs);
}
