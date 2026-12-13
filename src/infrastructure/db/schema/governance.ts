import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { usuarios } from './auth';
import { tareasBatch } from './batch';
import { clientes, personasContacto } from './clients';

/**
 * Módulo 7 y Módulo 2 — Gobierno, Periodos Contables, Gestoría, Importaciones,
 * RGPD (`SolicitudAnonimizacion`), Copias de Seguridad y API Externa (SLICE-12).
 * Refleja 1:1 la migración `0013_governance_periods_gestoria_gdpr_backups.sql`.
 */

export const TIPO_PERIODO_CONTABLE_VALUES = ['MENSUAL', 'TRIMESTRAL'] as const;
export const ESTADO_PERIODO_CONTABLE_VALUES = ['ABIERTO', 'CERRADO'] as const;
export const ACCION_HISTORIAL_PERIODO_VALUES = ['CREACION', 'CIERRE', 'REAPERTURA'] as const;
export const FORMATO_PAQUETE_GESTORIA_VALUES = ['ZIP_CSV', 'ZIP_COMPLETO'] as const;
export const ESTADO_PAQUETE_GESTORIA_VALUES = ['PENDIENTE', 'GENERADO', 'DESCARGADO', 'ERROR'] as const;
export const TIPO_LOTE_IMPORTACION_VALUES = ['CLIENTES_CSV', 'FACTURAS_MIGRADAS'] as const;
export const ESTADO_LOTE_IMPORTACION_VALUES = ['COMPLETADO', 'COMPLETADO_CON_ERRORES', 'FALLIDO'] as const;
export const ALCANCE_ANONIMIZACION_VALUES = ['CONTACTO_EN_CLIENTE', 'CONTACTO_GLOBAL', 'CLIENTE'] as const;
export const ESTADO_ANONIMIZACION_VALUES = ['SOLICITADA', 'EJECUTADA', 'RECHAZADA'] as const;
export const ORIGEN_COPIA_SEGURIDAD_VALUES = ['CRON', 'MANUAL'] as const;
export const ESTADO_COPIA_SEGURIDAD_VALUES = ['EN_PROGRESO', 'COMPLETADA', 'FALLIDA', 'EXPIRADA'] as const;

export const periodosContables = sqliteTable(
  'periodos_contables',
  {
    id: text('id').primaryKey(),
    tipoPeriodo: text('tipo_periodo', { enum: TIPO_PERIODO_CONTABLE_VALUES }).notNull(),
    codigoPeriodo: text('codigo_periodo').notNull().unique(),
    fechaInicio: text('fecha_inicio').notNull(),
    fechaFin: text('fecha_fin').notNull(),
    estado: text('estado', { enum: ESTADO_PERIODO_CONTABLE_VALUES }).notNull().default('ABIERTO'),
    fechaCierre: text('fecha_cierre'),
    cerradoPorUsuarioId: text('cerrado_por_usuario_id').references(() => usuarios.id),
    motivoCierre: text('motivo_cierre'),
    fechaReapertura: text('fecha_reapertura'),
    reabiertoPorUsuarioId: text('reabierto_por_usuario_id').references(() => usuarios.id),
    motivoReapertura: text('motivo_reapertura'),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_periodos_contables_estado_fechas').on(table.estado, table.fechaInicio, table.fechaFin),
    index('idx_periodos_contables_tipo_codigo').on(table.tipoPeriodo, sql`${table.codigoPeriodo} DESC`),
  ],
);

export const periodosContablesHistorial = sqliteTable(
  'periodos_contables_historial',
  {
    id: text('id').primaryKey(),
    periodoContableId: text('periodo_contable_id')
      .notNull()
      .references(() => periodosContables.id),
    accion: text('accion', { enum: ACCION_HISTORIAL_PERIODO_VALUES }).notNull(),
    estadoAnterior: text('estado_anterior', { enum: ESTADO_PERIODO_CONTABLE_VALUES }),
    estadoNuevo: text('estado_nuevo', { enum: ESTADO_PERIODO_CONTABLE_VALUES }).notNull(),
    motivo: text('motivo').notNull(),
    ejecutadoPorUsuarioId: text('ejecutado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    fechaAccion: text('fecha_accion').notNull(),
  },
  (table) => [index('idx_periodos_historial_periodo').on(table.periodoContableId, sql`${table.fechaAccion} DESC`)],
);

export const paquetesExportacionGestoria = sqliteTable(
  'paquetes_exportacion_gestoria',
  {
    id: text('id').primaryKey(),
    periodoContableId: text('periodo_contable_id')
      .notNull()
      .references(() => periodosContables.id),
    version: integer('version').notNull(),
    periodoInicio: text('periodo_inicio').notNull(),
    periodoFin: text('periodo_fin').notNull(),
    formato: text('formato', { enum: FORMATO_PAQUETE_GESTORIA_VALUES }).notNull().default('ZIP_COMPLETO'),
    estado: text('estado', { enum: ESTADO_PAQUETE_GESTORIA_VALUES }).notNull().default('GENERADO'),
    nombreArchivo: text('nombre_archivo').notNull(),
    mimeType: text('mime_type').notNull().default('application/zip'),
    r2Key: text('r2_key').notNull().unique(),
    tamanoBytes: integer('tamano_bytes').notNull(),
    sha256: text('sha256').notNull(),
    totalFacturas: integer('total_facturas').notNull().default(0),
    totalRectificativas: integer('total_rectificativas').notNull().default(0),
    totalCobros: integer('total_cobros').notNull().default(0),
    importeFacturadoBaseCents: integer('importe_facturado_base_cents').notNull().default(0),
    importeCobradoBaseCents: integer('importe_cobrado_base_cents').notNull().default(0),
    divisaBase: text('divisa_base').notNull().default('EUR'),
    manifiestoJson: text('manifiesto_json').notNull(),
    generadoPorUsuarioId: text('generado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    fechaGeneracion: text('fecha_generacion').notNull(),
    descargadoPorUsuarioId: text('descargado_por_usuario_id').references(() => usuarios.id),
    ultimaDescargaEn: text('ultima_descarga_en'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    unique().on(table.periodoContableId, table.version),
    index('idx_paquetes_gestoria_periodo').on(table.periodoContableId, sql`${table.version} DESC`),
    index('idx_paquetes_gestoria_fecha').on(sql`${table.fechaGeneracion} DESC`),
  ],
);

export const importacionesLotes = sqliteTable(
  'importaciones_lotes',
  {
    id: text('id').primaryKey(),
    tipo: text('tipo', { enum: TIPO_LOTE_IMPORTACION_VALUES }).notNull(),
    nombreArchivo: text('nombre_archivo').notNull(),
    estado: text('estado', { enum: ESTADO_LOTE_IMPORTACION_VALUES }).notNull(),
    totalFilas: integer('total_filas').notNull(),
    filasValidas: integer('filas_validas').notNull(),
    filasImportadas: integer('filas_importadas').notNull(),
    filasOmitidas: integer('filas_omitidas').notNull().default(0),
    filasErroneas: integer('filas_erroneas').notNull(),
    mapeoColumnasJson: text('mapeo_columnas_json'),
    resumenErroresJson: text('resumen_errores_json').notNull().default('[]'),
    entidadesCreadasJson: text('entidades_creadas_json').notNull().default('[]'),
    ejecutadoPorUsuarioId: text('ejecutado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_importaciones_lotes_tipo_fecha').on(table.tipo, sql`${table.createdAt} DESC`)],
);

export const solicitudesAnonimizacion = sqliteTable(
  'solicitudes_anonimizacion',
  {
    id: text('id').primaryKey(),
    alcance: text('alcance', { enum: ALCANCE_ANONIMIZACION_VALUES }).notNull(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    personaContactoId: text('persona_contacto_id').references(() => personasContacto.id),
    documentoSolicitud: text('documento_solicitud').notNull(),
    motivo: text('motivo').notNull(),
    estado: text('estado', { enum: ESTADO_ANONIMIZACION_VALUES }).notNull().default('SOLICITADA'),
    fechaSolicitud: text('fecha_solicitud').notNull(),
    fechaConfirmacion: text('fecha_confirmacion'),
    fechaEjecucion: text('fecha_ejecucion'),
    camposAnonimizadosJson: text('campos_anonimizados_json').notNull().default('[]'),
    deudaPendienteCents: integer('deuda_pendiente_cents').notNull().default(0),
    datosMinimosRecobroConservados: integer('datos_minimos_recobro_conservados').notNull().default(0),
    vinculosAjenosPreservados: integer('vinculos_ajenos_preservados').notNull().default(0),
    suscripcionesDetenidas: integer('suscripciones_detenidas').notNull().default(0),
    solicitadoPorUsuarioId: text('solicitado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    confirmadoPorUsuarioId: text('confirmado_por_usuario_id').references(() => usuarios.id),
    comentariosResolucion: text('comentarios_resolucion'),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_solicitudes_anonimizacion_cliente').on(table.clienteId, sql`${table.createdAt} DESC`),
    index('idx_solicitudes_anonimizacion_estado').on(table.estado, sql`${table.createdAt} DESC`),
  ],
);

export const copiasSeguridad = sqliteTable(
  'copias_seguridad',
  {
    id: text('id').primaryKey(),
    tareaBatchId: text('tarea_batch_id').references(() => tareasBatch.id),
    origen: text('origen', { enum: ORIGEN_COPIA_SEGURIDAD_VALUES }).notNull(),
    claveIdempotencia: text('clave_idempotencia').notNull().unique(),
    fechaNegocio: text('fecha_negocio').notNull(),
    fechaGeneracion: text('fecha_generacion').notNull(),
    estado: text('estado', { enum: ESTADO_COPIA_SEGURIDAD_VALUES }).notNull().default('EN_PROGRESO'),
    r2Key: text('r2_key').unique(),
    tamanoBytes: integer('tamano_bytes').notNull().default(0),
    sha256: text('sha256'),
    schemaVersion: text('schema_version').notNull().default('0013'),
    totalTablas: integer('total_tablas').notNull().default(0),
    totalRegistros: integer('total_registros').notNull().default(0),
    manifiestoJson: text('manifiesto_json').notNull().default('{}'),
    retencionDias: integer('retencion_dias').notNull().default(30),
    expiresAt: text('expires_at').notNull(),
    errorDetalle: text('error_detalle'),
    iniciadoPorUsuarioId: text('iniciado_por_usuario_id').references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_copias_seguridad_estado_fecha').on(table.estado, sql`${table.fechaGeneracion} DESC`),
    index('idx_copias_seguridad_expires').on(table.estado, table.expiresAt),
  ],
);

export const apiClients = sqliteTable(
  'api_clients',
  {
    id: text('id').primaryKey(),
    nombre: text('nombre').notNull().unique(),
    descripcion: text('descripcion'),
    prefijoClave: text('prefijo_clave').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    scopesJson: text('scopes_json').notNull(),
    activo: integer('activo').notNull().default(1),
    ultimoUsoEn: text('ultimo_uso_en'),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    revocadoPorUsuarioId: text('revocado_por_usuario_id').references(() => usuarios.id),
    revocadoEn: text('revocado_en'),
    motivoRevocacion: text('motivo_revocacion'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_api_clients_activo').on(table.activo, sql`${table.createdAt} DESC`)],
);

export type PeriodoContableRow = typeof periodosContables.$inferSelect;
export type PeriodoContableHistorialRow = typeof periodosContablesHistorial.$inferSelect;
export type PaqueteExportacionGestoriaRow = typeof paquetesExportacionGestoria.$inferSelect;
export type ImportacionLoteRow = typeof importacionesLotes.$inferSelect;
export type SolicitudAnonimizacionRow = typeof solicitudesAnonimizacion.$inferSelect;
export type CopiaSeguridadRow = typeof copiasSeguridad.$inferSelect;
export type ApiClientRow = typeof apiClients.$inferSelect;
