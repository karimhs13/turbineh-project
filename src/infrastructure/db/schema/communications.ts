import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, unique, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { usuarios } from './auth';
import { facturas } from './billing';
import { clientes, IDIOMA_CONTACTO_VALUES, personasContacto } from './clients';
import {
  CODIGO_PLANTILLA_VALUES,
  TIPO_PLANTILLA_VALUES,
  CANAL_ENVIO_VALUES,
  ESTADO_ENVIO_VALUES,
  CLAVE_AVISO_VALUES,
  TIPO_INTENTO_VALUES,
  RESULTADO_INTENTO_VALUES,
  WHATSAPP_CONTINGENCIA_ESTADO_VALUES,
  MOTIVO_PAUSA_RECORDATORIO_VALUES,
} from '../../../shared/communications';

/**
 * Módulo 7 — Comunicaciones, Calendario Laboral y Plantillas (SLICE-07).
 * Refleja 1:1 la migración `0008_communications_calendar.sql`.
 * Fechas contables/hábiles en BusinessDate (YYYY-MM-DD), marcas temporales en ISO-8601 UTC.
 */

// Enums compartidos (fuente única en `src/shared/communications.ts`), reexportados por compatibilidad.
export * from '../../../shared/communications';

/** 1. Calendario Laboral (FR-28, NFR-20, RB-03). */
export const calendariosLaborales = sqliteTable(
  'calendarios_laborales',
  {
    id: text('id').primaryKey(),
    anio: integer('anio').notNull(),
    pais: text('pais').notNull(),
    nombre: text('nombre').notNull(),
    diasNoLaborablesJson: text('dias_no_laborables_json').notNull().default('[0,6]'),
    activo: integer('activo').notNull().default(1),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    unique().on(table.anio, table.pais),
    index('idx_calendarios_pais_anio').on(table.pais, table.anio, table.activo),
  ],
);

/** 2. Festivos por Calendario Laboral (FR-28, RB-03). */
export const festivosCalendario = sqliteTable(
  'festivos_calendario',
  {
    id: text('id').primaryKey(),
    calendarioId: text('calendario_id')
      .notNull()
      .references(() => calendariosLaborales.id, { onDelete: 'cascade' }),
    fecha: text('fecha').notNull(),
    nombre: text('nombre').notNull(),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    unique().on(table.calendarioId, table.fecha),
    index('idx_festivos_calendario_fecha').on(table.calendarioId, table.fecha),
  ],
);

/** 3. Plantillas de Notificación (FR-79, FR-80). */
export const plantillasNotificacion = sqliteTable(
  'plantillas_notificacion',
  {
    id: text('id').primaryKey(),
    codigo: text('codigo', { enum: CODIGO_PLANTILLA_VALUES }).notNull(),
    nombre: text('nombre').notNull(),
    tipo: text('tipo', { enum: TIPO_PLANTILLA_VALUES }).notNull(),
    canal: text('canal', { enum: CANAL_ENVIO_VALUES }).notNull(),
    idioma: text('idioma', { enum: IDIOMA_CONTACTO_VALUES }).notNull(),
    asunto: text('asunto'),
    contenido: text('contenido').notNull(),
    versionActual: integer('version_actual').notNull().default(1),
    activa: integer('activa').notNull().default(1),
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
    unique().on(table.codigo, table.canal, table.idioma),
    index('idx_plantillas_lookup').on(table.codigo, table.canal, table.idioma, table.activa),
    index('idx_plantillas_tipo_canal').on(table.tipo, table.canal, table.activa),
  ],
);

/** 4. Historial Inmutable de Versiones de Plantilla (FR-80). */
export const plantillasNotificacionVersiones = sqliteTable(
  'plantillas_notificacion_versiones',
  {
    id: text('id').primaryKey(),
    plantillaId: text('plantilla_id')
      .notNull()
      .references(() => plantillasNotificacion.id, { onDelete: 'cascade' }),
    numeroVersion: integer('numero_version').notNull(),
    asunto: text('asunto'),
    contenido: text('contenido').notNull(),
    motivoCambio: text('motivo_cambio').notNull(),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    unique().on(table.plantillaId, table.numeroVersion),
    index('idx_plantillas_versiones_plantilla').on(table.plantillaId, sql`${table.numeroVersion} DESC`),
  ],
);

/** 5. Registro de Envíos (FR-09, FR-38, FR-45, FR-59, RB-13, Q-10). */
export const registrosEnvio = sqliteTable(
  'registros_envio',
  {
    id: text('id').primaryKey(),
    facturaId: text('factura_id').references(() => facturas.id),
    clienteId: text('cliente_id').references(() => clientes.id),
    personaContactoId: text('persona_contacto_id').references(() => personasContacto.id),
    plantillaId: text('plantilla_id').references(() => plantillasNotificacion.id),
    plantillaVersion: integer('plantilla_version'),
    tareaBatchId: text('tarea_batch_id'),
    claveAviso: text('clave_aviso', { enum: CLAVE_AVISO_VALUES }).notNull(),
    claveIdempotencia: text('clave_idempotencia'),
    canal: text('canal', { enum: CANAL_ENVIO_VALUES }).notNull(),
    nombreDestinatario: text('nombre_destinatario').notNull(),
    destinatario: text('destinatario').notNull(),
    idiomaAplicado: text('idioma_aplicado', { enum: IDIOMA_CONTACTO_VALUES }).notNull(),
    asuntoRenderizado: text('asunto_renderizado'),
    contenidoRenderizado: text('contenido_renderizado').notNull(),
    estado: text('estado', { enum: ESTADO_ENVIO_VALUES }).notNull().default('PENDIENTE'),
    fechaProgramada: text('fecha_programada').notNull(),
    aplazadoDesdeFecha: text('aplazado_desde_fecha'),
    fechaEnvio: text('fecha_envio'),
    numeroIntentos: integer('numero_intentos').notNull().default(0),
    resultadoEntrega: text('resultado_entrega'),
    whatsappContingenciaEstado: text('whatsapp_contingencia_estado', {
      enum: WHATSAPP_CONTINGENCIA_ESTADO_VALUES,
    }),
    esPrueba: integer('es_prueba').notNull().default(0),
    iniciadoPorUsuarioId: text('iniciado_por_usuario_id').references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_registros_envio_idempotencia')
      .on(table.claveIdempotencia)
      .where(sql`${table.claveIdempotencia} IS NOT NULL AND ${table.esPrueba} = 0`),
    index('idx_registros_envio_factura').on(table.facturaId, table.claveAviso, sql`${table.createdAt} DESC`),
    index('idx_registros_envio_cliente').on(table.clienteId, sql`${table.createdAt} DESC`),
    index('idx_registros_envio_estado_fecha').on(table.estado, table.canal, sql`${table.createdAt} DESC`),
    index('idx_registros_envio_contacto').on(table.personaContactoId, sql`${table.createdAt} DESC`),
  ],
);

/** 6. Intentos de Envío — append-only (FR-59, NFR-38). */
export const intentosEnvio = sqliteTable(
  'intentos_envio',
  {
    id: text('id').primaryKey(),
    registroEnvioId: text('registro_envio_id')
      .notNull()
      .references(() => registrosEnvio.id),
    numeroIntento: integer('numero_intento').notNull(),
    fechaIntento: text('fecha_intento').notNull(),
    tipoIntento: text('tipo_intento', { enum: TIPO_INTENTO_VALUES }).notNull(),
    canal: text('canal', { enum: CANAL_ENVIO_VALUES }).notNull(),
    destinoUsado: text('destino_usado').notNull(),
    resultado: text('resultado', { enum: RESULTADO_INTENTO_VALUES }).notNull(),
    codigoError: text('codigo_error'),
    detalleResultado: text('detalle_resultado').notNull(),
    referenciaExterna: text('referencia_externa'),
    ejecutadoPorUsuarioId: text('ejecutado_por_usuario_id').references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    unique().on(table.registroEnvioId, table.numeroIntento),
    index('idx_intentos_envio_registro').on(table.registroEnvioId, table.numeroIntento),
    index('idx_intentos_envio_fecha').on(sql`${table.fechaIntento} DESC`),
  ],
);

/** 7. Control de Pausa de Recordatorios por Factura (RB-02, RB-20, FR-61). */
export const facturasControlComunicacion = sqliteTable(
  'facturas_control_comunicacion',
  {
    facturaId: text('factura_id')
      .primaryKey()
      .references(() => facturas.id),
    recordatoriosPausados: integer('recordatorios_pausados').notNull().default(0),
    motivoPausa: text('motivo_pausa', { enum: MOTIVO_PAUSA_RECORDATORIO_VALUES }),
    detallePausa: text('detalle_pausa'),
    pausadoEn: text('pausado_en'),
    pausadoPorUsuarioId: text('pausado_por_usuario_id').references(() => usuarios.id),
    fechaRevision: text('fecha_revision'),
    reanudadoEn: text('reanudado_en'),
    reanudadoPorUsuarioId: text('reanudado_por_usuario_id').references(() => usuarios.id),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_facturas_control_pausados').on(table.recordatoriosPausados, sql`${table.updatedAt} DESC`),
  ],
);

export type CalendarioLaboralRow = typeof calendariosLaborales.$inferSelect;
export type NewCalendarioLaboralRow = typeof calendariosLaborales.$inferInsert;
export type FestivoCalendarioRow = typeof festivosCalendario.$inferSelect;
export type NewFestivoCalendarioRow = typeof festivosCalendario.$inferInsert;
export type PlantillaNotificacionRow = typeof plantillasNotificacion.$inferSelect;
export type NewPlantillaNotificacionRow = typeof plantillasNotificacion.$inferInsert;
export type PlantillaNotificacionVersionRow = typeof plantillasNotificacionVersiones.$inferSelect;
export type NewPlantillaNotificacionVersionRow = typeof plantillasNotificacionVersiones.$inferInsert;
export type RegistroEnvioRow = typeof registrosEnvio.$inferSelect;
export type NewRegistroEnvioRow = typeof registrosEnvio.$inferInsert;
export type IntentoEnvioRow = typeof intentosEnvio.$inferSelect;
export type NewIntentoEnvioRow = typeof intentosEnvio.$inferInsert;
export type FacturaControlComunicacionRow = typeof facturasControlComunicacion.$inferSelect;
export type NewFacturaControlComunicacionRow = typeof facturasControlComunicacion.$inferInsert;
