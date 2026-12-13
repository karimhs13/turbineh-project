import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, unique, uniqueIndex } from 'drizzle-orm/sqlite-core';
import {
  ALCANCE_REPORTING_VALUES,
  ESTADO_INFORME_TEMPORAL_VALUES,
  FORMATO_INFORME_VALUES,
  PERIODICIDAD_OBJETIVO_VALUES,
  TIPO_CAMBIO_OBJETIVO_VALUES,
  TIPO_INFORME_VALUES,
  TIPO_OBJETIVO_VALUES,
} from '../../../shared/reporting';
import { usuarios } from './auth';

/**
 * Módulo 6 (Parte Reporting — SLICE-11): Objetivos Financieros, Historial Inmutable,
 * Vistas Guardadas de Informes y Catálogo de Informes Temporales en R2 (`tmp/reports/`).
 * Refleja 1:1 la migración `0012_reporting_objectives_views_exports.sql`
 * (los triggers de inmutabilidad y anti-borrado viven en SQL).
 */

export * from '../../../shared/reporting';

/** 1. Objetivos Financieros (FR-24, FR-25, NFR-18, A-03). */
export const objetivosFinancieros = sqliteTable(
  'objetivos_financieros',
  {
    id: text('id').primaryKey(),
    nombre: text('nombre').notNull(),
    tipo: text('tipo', { enum: TIPO_OBJETIVO_VALUES }).notNull(),
    periodicidad: text('periodicidad', { enum: PERIODICIDAD_OBJETIVO_VALUES }).notNull(),
    periodo: text('periodo').notNull(),
    importeObjetivoCents: integer('importe_objetivo_cents').notNull(),
    divisaBase: text('divisa_base').notNull().default('EUR'),
    fechaInicio: text('fecha_inicio').notNull(),
    fechaFin: text('fecha_fin').notNull(),
    notas: text('notas'),
    activo: integer('activo').notNull().default(1),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    actualizadoPorUsuarioId: text('actualizado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_objetivo_activo_tipo_periodo')
      .on(table.tipo, table.periodicidad, table.periodo)
      .where(sql`${table.activo} = 1`),
    index('idx_objetivos_activo_fechas').on(table.activo, table.fechaInicio, table.fechaFin),
    index('idx_objetivos_tipo_periodo').on(table.tipo, table.periodicidad, sql`${table.periodo} DESC`),
  ],
);

/** 2. Historial Inmutable de Cambios de Objetivos Financieros (NFR-18, RB-28). */
export const objetivosFinancierosHistorial = sqliteTable(
  'objetivos_financieros_historial',
  {
    id: text('id').primaryKey(),
    objetivoId: text('objetivo_id')
      .notNull()
      .references(() => objetivosFinancieros.id),
    tipoCambio: text('tipo_cambio', { enum: TIPO_CAMBIO_OBJETIVO_VALUES }).notNull(),
    nombreAnterior: text('nombre_anterior'),
    nombreNuevo: text('nombre_nuevo').notNull(),
    importeAnteriorCents: integer('importe_anterior_cents'),
    importeNuevoCents: integer('importe_nuevo_cents').notNull(),
    fechaInicioAnterior: text('fecha_inicio_anterior'),
    fechaInicioNueva: text('fecha_inicio_nueva').notNull(),
    fechaFinAnterior: text('fecha_fin_anterior'),
    fechaFinNueva: text('fecha_fin_nueva').notNull(),
    activoAnterior: integer('activo_anterior'),
    activoNuevo: integer('activo_nuevo').notNull(),
    motivo: text('motivo').notNull(),
    cambiadoPorUsuarioId: text('cambiado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    fechaCambio: text('fecha_cambio').notNull(),
  },
  (table) => [
    index('idx_objetivos_historial_objetivo').on(table.objetivoId, sql`${table.fechaCambio} DESC`),
  ],
);

/** 3. Vistas Guardadas de Informes (UML VistaGuardadaInforme — FR-69). */
export const vistasGuardadasInformes = sqliteTable(
  'vistas_guardadas_informes',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    nombre: text('nombre').notNull(),
    nombreNormalizado: text('nombre_normalizado').notNull(),
    descripcion: text('descripcion'),
    tipoInforme: text('tipo_informe', { enum: TIPO_INFORME_VALUES }).notNull(),
    filtrosJson: text('filtros_json').notNull().default('{}'),
    formatoExportacion: text('formato_exportacion', { enum: FORMATO_INFORME_VALUES }).notNull(),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    unique().on(table.usuarioId, table.nombreNormalizado),
    index('idx_vistas_guardadas_usuario').on(table.usuarioId, sql`${table.updatedAt} DESC`),
  ],
);

/** 4. Catálogo de Informes Temporales en R2 (FR-68, FR-77, NFR-25, NFR-26, NFR-42). */
export const informesTemporales = sqliteTable(
  'informes_temporales',
  {
    id: text('id').primaryKey(),
    tipoInforme: text('tipo_informe', { enum: TIPO_INFORME_VALUES }).notNull(),
    formato: text('formato', { enum: FORMATO_INFORME_VALUES }).notNull(),
    nombreArchivo: text('nombre_archivo').notNull(),
    mimeType: text('mime_type').notNull(),
    tamanoBytes: integer('tamano_bytes').notNull(),
    sha256: text('sha256').notNull(),
    r2Key: text('r2_key').notNull().unique(),
    filtrosJson: text('filtros_json').notNull().default('{}'),
    alcancePermiso: text('alcance_permiso', { enum: ALCANCE_REPORTING_VALUES }).notNull(),
    numRegistros: integer('num_registros').notNull(),
    estado: text('estado', { enum: ESTADO_INFORME_TEMPORAL_VALUES }).notNull().default('DISPONIBLE'),
    retencionHoras: integer('retencion_horas').notNull().default(24),
    expiresAt: text('expires_at').notNull(),
    deletedAt: text('deleted_at'),
    vistaGuardadaId: text('vista_guardada_id').references(() => vistasGuardadasInformes.id, { onDelete: 'set null' }),
    solicitadoPorUsuarioId: text('solicitado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_informes_temporales_usuario_fecha').on(table.solicitadoPorUsuarioId, sql`${table.createdAt} DESC`),
    index('idx_informes_temporales_expiracion').on(table.estado, table.expiresAt),
  ],
);

export type ObjetivoFinancieroRow = typeof objetivosFinancieros.$inferSelect;
export type NewObjetivoFinancieroRow = typeof objetivosFinancieros.$inferInsert;
export type ObjetivoFinancieroHistorialRow = typeof objetivosFinancierosHistorial.$inferSelect;
export type NewObjetivoFinancieroHistorialRow = typeof objetivosFinancierosHistorial.$inferInsert;
export type VistaGuardadaInformeRow = typeof vistasGuardadasInformes.$inferSelect;
export type NewVistaGuardadaInformeRow = typeof vistasGuardadasInformes.$inferInsert;
export type InformeTemporalRow = typeof informesTemporales.$inferSelect;
export type NewInformeTemporalRow = typeof informesTemporales.$inferInsert;
