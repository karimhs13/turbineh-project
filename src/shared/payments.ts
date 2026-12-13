/**
 * Vocabulario cerrado del Módulo 5 — Pagos, Conciliación, Discrepancias, Incidencias e Incobrables (SLICE-09).
 * Vive en `src/shared` para que el dominio puro (`src/domain/payments`) no dependa de la
 * infraestructura Drizzle; `src/infrastructure/db/schema/payments.ts` lo reutiliza 1:1.
 */

export const ORIGEN_PAGO_VALUES = ['BANK_TRANSFER', 'PAYMENT_GATEWAY'] as const;
export const ESTADO_COBRO_VALUES = ['PENDIENTE', 'PROCESADO', 'CONCILIADO', 'CON_DISCREPANCIA'] as const;
export const ENRUTAMIENTO_ALERTA_COBRO_VALUES = ['NINGUNO', 'RESPONSABLE_CARTERA', 'BANDEJA_ADMINISTRACION'] as const;
export const TIPO_CONCILIACION_VALUES = ['AUTOMATICA', 'MANUAL'] as const;
export const ESTADO_CONCILIACION_VALUES = ['ACTIVA', 'REVERTIDA', 'DESVINCULADA'] as const;
export const TIPO_DISCREPANCIA_VALUES = ['REFERENCIA_AMBIGUA', 'PAGO_INFERIOR', 'PAGO_SUPERIOR'] as const;
export const ORIGEN_INCIDENCIA_VALUES = ['MANUAL', 'DISCREPANCIA_COBRO', 'REBOTE_EMAIL', 'BATCH_ERROR'] as const;
export const PRIORIDAD_VALUES = ['BAJA', 'MEDIA', 'ALTA'] as const;
export const ESTADO_INCIDENCIA_VALUES = ['ABIERTA', 'EN_REVISION', 'RESUELTA', 'CERRADA'] as const;
export const ESTADO_EXPEDIENTE_INCOBRABLE_VALUES = ['PENDIENTE', 'APROBADO', 'RECHAZADO'] as const;

export type OrigenPago = (typeof ORIGEN_PAGO_VALUES)[number];
export type EstadoCobro = (typeof ESTADO_COBRO_VALUES)[number];
export type EnrutamientoAlertaCobro = (typeof ENRUTAMIENTO_ALERTA_COBRO_VALUES)[number];
export type TipoConciliacion = (typeof TIPO_CONCILIACION_VALUES)[number];
export type EstadoConciliacion = (typeof ESTADO_CONCILIACION_VALUES)[number];
export type TipoDiscrepancia = (typeof TIPO_DISCREPANCIA_VALUES)[number];
export type OrigenIncidencia = (typeof ORIGEN_INCIDENCIA_VALUES)[number];
export type PrioridadIncidencia = (typeof PRIORIDAD_VALUES)[number];
export type EstadoIncidencia = (typeof ESTADO_INCIDENCIA_VALUES)[number];
export type EstadoExpedienteIncobrable = (typeof ESTADO_EXPEDIENTE_INCOBRABLE_VALUES)[number];
