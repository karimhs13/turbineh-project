/**
 * Vocabulario cerrado y tipos compartidos del Módulo 6 (Parte Reporting — SLICE-11):
 * Dashboard Financiero, Objetivos, Informes (CSV/PDF), Vistas Guardadas y Búsqueda Global.
 * Compartido entre cliente (React), servidor (Hono/Dominio) y esquema Drizzle.
 */

export const DASHBOARD_GRANULARITY_VALUES = ['SEMANA', 'MES', 'ANIO'] as const;
export type DashboardGranularity = (typeof DASHBOARD_GRANULARITY_VALUES)[number];

export const DASHBOARD_DRILLDOWN_METRIC_VALUES = [
  'FACTURADO',
  'RECTIFICADO',
  'COBRADO',
  'PENDIENTE',
  'PENDIENTE_ACUMULADO',
  'VENCIDO',
  'INCOBRABLE',
  'MRR_ACTIVO',
] as const;
export type DashboardDrilldownMetric = (typeof DASHBOARD_DRILLDOWN_METRIC_VALUES)[number];

export const TIPO_OBJETIVO_VALUES = ['FACTURACION', 'COBRO'] as const;
export type TipoObjetivo = (typeof TIPO_OBJETIVO_VALUES)[number];

export const PERIODICIDAD_OBJETIVO_VALUES = ['MENSUAL', 'ANUAL'] as const;
export type PeriodicidadObjetivo = (typeof PERIODICIDAD_OBJETIVO_VALUES)[number];

export const TIPO_CAMBIO_OBJETIVO_VALUES = [
  'CREACION',
  'ACTUALIZACION',
  'DESACTIVACION',
  'REACTIVACION',
] as const;
export type TipoCambioObjetivo = (typeof TIPO_CAMBIO_OBJETIVO_VALUES)[number];

export const ESTADO_PROGRESO_OBJETIVO_VALUES = ['EN_CURSO', 'CUMPLIDO', 'NO_ALCANZADO'] as const;
export type EstadoProgresoObjetivo = (typeof ESTADO_PROGRESO_OBJETIVO_VALUES)[number];

export const FORMATO_INFORME_VALUES = ['CSV', 'PDF'] as const;
export type FormatoInforme = (typeof FORMATO_INFORME_VALUES)[number];

export const TIPO_INFORME_VALUES = [
  'FACTURAS',
  'CLIENTES',
  'COBROS',
  'SUSCRIPCIONES',
  'RESUMEN_FINANCIERO',
] as const;
export type TipoInforme = (typeof TIPO_INFORME_VALUES)[number];

export const ESTADO_INFORME_TEMPORAL_VALUES = ['DISPONIBLE', 'ELIMINADO'] as const;
export type EstadoInformeTemporal = (typeof ESTADO_INFORME_TEMPORAL_VALUES)[number];

export const ALCANCE_REPORTING_VALUES = ['GLOBAL', 'CARTERA'] as const;
export type AlcanceReporting = (typeof ALCANCE_REPORTING_VALUES)[number];

export const SEARCH_CATEGORY_VALUES = [
  'CLIENTES',
  'CONTACTOS',
  'FACTURAS',
  'PRESUPUESTOS',
  'SUSCRIPCIONES',
  'COBROS',
  'INCIDENCIAS',
] as const;
export type SearchCategory = (typeof SEARCH_CATEGORY_VALUES)[number];

/** Normalización determinista para unicidad de nombres de vistas guardadas por usuario. */
export function normalizeSavedViewName(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
