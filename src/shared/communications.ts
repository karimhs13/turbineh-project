/**
 * Vocabulario cerrado del Módulo 7 — Comunicaciones (SLICE-07).
 * Vive en `src/shared` para que el dominio puro (`src/domain/automation`) no dependa de la
 * infraestructura Drizzle; `src/infrastructure/db/schema/communications.ts` lo reutiliza 1:1.
 */

export const CODIGO_PLANTILLA_VALUES = [
  'FACTURA_EMITIDA',
  'RECORDATORIO_EMISION',
  'RECORDATORIO_PRE_VENCIMIENTO_3D',
  'RECORDATORIO_PRE_VENCIMIENTO_1D',
  'RECORDATORIO_IMPAGO',
  'CONTINGENCIA_REBOTE_WHATSAPP',
] as const;

export const TIPO_PLANTILLA_VALUES = ['RECORDATORIO', 'AVISO', 'CONFIRMACION'] as const;

export const CANAL_ENVIO_VALUES = ['EMAIL', 'WHATSAPP'] as const;

export const ESTADO_ENVIO_VALUES = ['PENDIENTE', 'ENVIADO', 'ENTREGADO', 'FALLIDO'] as const;

export const CLAVE_AVISO_VALUES = [
  'FACTURA_EMITIDA',
  'RECORDATORIO_EMISION',
  'RECORDATORIO_PRE_VENCIMIENTO_3D',
  'RECORDATORIO_PRE_VENCIMIENTO_1D',
  'RECORDATORIO_IMPAGO',
  'PRUEBA_PLANTILLA',
] as const;

export const TIPO_INTENTO_VALUES = [
  'ENVIO_INICIAL',
  'REINTENTO',
  'CONTINGENCIA_WHATSAPP',
  'APLAZADO_FESTIVO',
  'PRUEBA',
] as const;

export const RESULTADO_INTENTO_VALUES = [
  'ENTREGADO',
  'ENVIADO',
  'REBOTADO_PERMANENTE',
  'FALLO_TRANSITORIO',
  'ERROR_CONECTOR',
  'APLAZADO',
  'OMITIDO_SIN_CONSENTIMIENTO',
  'OMITIDO_TELEFONO_INVALIDO',
] as const;

export const WHATSAPP_CONTINGENCIA_ESTADO_VALUES = [
  'NO_APLICA',
  'ENVIADO',
  'FALLIDO',
  'OMITIDO_SIN_CONSENTIMIENTO',
  'OMITIDO_TELEFONO_INVALIDO',
] as const;

export const MOTIVO_PAUSA_RECORDATORIO_VALUES = ['REBOTE_EMAIL', 'MANUAL', 'INCIDENCIA'] as const;

export type CodigoPlantilla = (typeof CODIGO_PLANTILLA_VALUES)[number];
export type TipoPlantilla = (typeof TIPO_PLANTILLA_VALUES)[number];
export type CanalEnvio = (typeof CANAL_ENVIO_VALUES)[number];
export type EstadoEnvio = (typeof ESTADO_ENVIO_VALUES)[number];
export type ClaveAviso = (typeof CLAVE_AVISO_VALUES)[number];
export type TipoIntento = (typeof TIPO_INTENTO_VALUES)[number];
export type ResultadoIntento = (typeof RESULTADO_INTENTO_VALUES)[number];
export type WhatsAppContingenciaEstado = (typeof WHATSAPP_CONTINGENCIA_ESTADO_VALUES)[number];
export type MotivoPausaRecordatorio = (typeof MOTIVO_PAUSA_RECORDATORIO_VALUES)[number];
/** Idiomas de plantilla/envío; idénticos a `IDIOMA_CONTACTO_VALUES` (verificado en tests de esquema). */
export const IDIOMA_PLANTILLA_VALUES = ['es', 'en', 'fr', 'de', 'pt', 'it'] as const;
export type IdiomaPlantilla = (typeof IDIOMA_PLANTILLA_VALUES)[number];
