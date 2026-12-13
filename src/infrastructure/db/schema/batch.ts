import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import {
  ENTIDAD_ITEM_BATCH_VALUES,
  ESTADO_ITEM_BATCH_VALUES,
  ESTADO_TAREA_BATCH_VALUES,
  ORIGEN_TAREA_BATCH_VALUES,
  TIPO_PROCESO_BATCH_VALUES,
} from '../../../shared/batch';
import { usuarios } from './auth';
import { facturas } from './billing';
import { clientes } from './clients';
import { suscripciones } from './subscriptions';

/**
 * Módulo 7 — Automatización Batch Idempotente y Observabilidad (SLICE-08).
 * Refleja 1:1 la migración `0009_batch_automation.sql` (los triggers anti-borrado viven en SQL).
 */

export * from '../../../shared/batch';

/** 1. Tareas Batch (UML TareaBatch — FR-35, FR-78, NFR-05, NFR-29, NFR-47, Q-05). */
export const tareasBatch = sqliteTable(
  'tareas_batch',
  {
    id: text('id').primaryKey(),
    nombre: text('nombre').notNull(),
    tipoProceso: text('tipo_proceso', { enum: TIPO_PROCESO_BATCH_VALUES }).notNull(),
    origen: text('origen', { enum: ORIGEN_TAREA_BATCH_VALUES }).notNull(),
    fechaNegocio: text('fecha_negocio').notNull(),
    periodoObjetivo: text('periodo_objetivo'),
    claveIdempotencia: text('clave_idempotencia').notNull().unique(),
    estado: text('estado', { enum: ESTADO_TAREA_BATCH_VALUES }).notNull().default('PENDIENTE'),
    fechaInicio: text('fecha_inicio').notNull(),
    fechaFin: text('fecha_fin'),
    duracionMs: integer('duracion_ms'),
    numeroReintentos: integer('numero_reintentos').notNull().default(0),
    totalElementos: integer('total_elementos').notNull().default(0),
    elementosProcesados: integer('elementos_procesados').notNull().default(0),
    elementosExitosos: integer('elementos_exitosos').notNull().default(0),
    elementosOmitidos: integer('elementos_omitidos').notNull().default(0),
    elementosFallidos: integer('elementos_fallidos').notNull().default(0),
    falloForzadoEnIndice: integer('fallo_forzado_en_indice'),
    motivoFalloGlobal: text('motivo_fallo_global'),
    resumenJson: text('resumen_json'),
    iniciadoPorUsuarioId: text('iniciado_por_usuario_id').references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_tareas_batch_tipo_fecha').on(table.tipoProceso, sql`${table.fechaNegocio} DESC`, sql`${table.createdAt} DESC`),
    index('idx_tareas_batch_estado').on(table.estado, sql`${table.createdAt} DESC`),
    index('idx_tareas_batch_origen').on(table.origen, sql`${table.createdAt} DESC`),
    index('idx_tareas_batch_created').on(sql`${table.createdAt} DESC`),
  ],
);

/** 2. Detalle por Elemento de Tarea Batch (FR-43, FR-78, NFR-32, NFR-47, Q-05). */
export const tareasBatchItems = sqliteTable(
  'tareas_batch_items',
  {
    id: text('id').primaryKey(),
    tareaBatchId: text('tarea_batch_id')
      .notNull()
      .references(() => tareasBatch.id),
    claveElemento: text('clave_elemento').notNull(),
    claveIdempotenciaGlobal: text('clave_idempotencia_global').notNull(),
    orden: integer('orden').notNull(),
    entidadTipo: text('entidad_tipo', { enum: ENTIDAD_ITEM_BATCH_VALUES }).notNull(),
    entidadId: text('entidad_id').notNull(),
    clienteId: text('cliente_id').references(() => clientes.id),
    suscripcionId: text('suscripcion_id').references(() => suscripciones.id),
    facturaId: text('factura_id').references(() => facturas.id),
    estado: text('estado', { enum: ESTADO_ITEM_BATCH_VALUES }).notNull(),
    codigoResultado: text('codigo_resultado').notNull(),
    detalle: text('detalle').notNull(),
    datosJson: text('datos_json'),
    procesadoEn: text('procesado_en').notNull(),
  },
  (table) => [
    unique().on(table.tareaBatchId, table.claveElemento),
    index('idx_batch_items_tarea_orden').on(table.tareaBatchId, table.orden),
    index('idx_batch_items_tarea_estado').on(table.tareaBatchId, table.estado),
    index('idx_batch_items_global_key').on(table.claveIdempotenciaGlobal),
    index('idx_batch_items_cliente').on(table.clienteId, sql`${table.procesadoEn} DESC`),
  ],
);

export type TareaBatchRow = typeof tareasBatch.$inferSelect;
export type NewTareaBatchRow = typeof tareasBatch.$inferInsert;
export type TareaBatchItemRow = typeof tareasBatchItems.$inferSelect;
export type NewTareaBatchItemRow = typeof tareasBatchItems.$inferInsert;
