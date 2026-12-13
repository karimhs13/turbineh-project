import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import {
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
  TIPO_COMENTARIO_VALUES,
  TIPO_CONDICION_ALERTA_VALUES,
  TIPO_NOTIFICACION_VALUES,
  TIPO_OPERACION_APROBACION_VALUES,
} from '../../../shared/operations';
import { PRIORIDAD_VALUES } from '../../../shared/payments';
import { usuarios } from './auth';
import { clientes } from './clients';

/**
 * Módulo 6 (Operativa Diaria) — Aprobaciones, Suplentes, Comandos, Alertas, Notificaciones y Comentarios (SLICE-10).
 * Refleja 1:1 la migración `0011_operations_approvals_alerts_comments.sql`.
 */

export * from '../../../shared/operations';

/** 1. Solicitudes de Aprobación unificadas (FR-33, FR-34, RB-07, RB-16, NFR-23). */
export const solicitudesAprobacion = sqliteTable(
  'solicitudes_aprobacion',
  {
    id: text('id').primaryKey(),
    tipoOperacion: text('tipo_operacion', { enum: TIPO_OPERACION_APROBACION_VALUES }).notNull(),
    entidadTipo: text('entidad_tipo', { enum: ENTIDAD_APROBACION_VALUES }).notNull(),
    entidadId: text('entidad_id').notNull(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    titulo: text('titulo').notNull(),
    motivo: text('motivo').notNull(),
    importeCents: integer('importe_cents').notNull(),
    divisa: text('divisa').notNull(),
    importeMonedaBaseCents: integer('importe_moneda_base_cents').notNull(),
    monedaBaseSnapshot: text('moneda_base_snapshot').notNull(),
    payloadJson: text('payload_json').notNull().default('{}'),
    estado: text('estado', { enum: ESTADO_SOLICITUD_VALUES }).notNull().default('PENDIENTE'),
    solicitanteUsuarioId: text('solicitante_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    aprobadorAsignadoUsuarioId: text('aprobador_asignado_usuario_id').references(() => usuarios.id),
    aprobadorOriginalUsuarioId: text('aprobador_original_usuario_id').references(() => usuarios.id),
    resueltoPorUsuarioId: text('resuelto_por_usuario_id').references(() => usuarios.id),
    comentariosResolucion: text('comentarios_resolucion'),
    fechaSolicitud: text('fecha_solicitud').notNull(),
    fechaResolucion: text('fecha_resolucion'),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_solicitud_aprobacion_pendiente_entidad')
      .on(table.entidadTipo, table.entidadId)
      .where(sql`${table.estado} = 'PENDIENTE'`),
    index('idx_solicitudes_aprobacion_estado_fecha').on(table.estado, sql`${table.fechaSolicitud} DESC`),
    index('idx_solicitudes_aprobacion_solicitante').on(table.solicitanteUsuarioId, table.estado, sql`${table.fechaSolicitud} DESC`),
    index('idx_solicitudes_aprobacion_aprobador').on(table.aprobadorAsignadoUsuarioId, table.estado, sql`${table.fechaSolicitud} DESC`),
    index('idx_solicitudes_aprobacion_cliente').on(table.clienteId, table.estado),
  ],
);

/** 2. Suplentes temporales de aprobación (FR-34, NFR-23, RB-29). */
export const suplentesAprobacion = sqliteTable(
  'suplentes_aprobacion',
  {
    id: text('id').primaryKey(),
    titularUsuarioId: text('titular_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    suplenteUsuarioId: text('suplente_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    fechaInicio: text('fecha_inicio').notNull(),
    fechaFin: text('fecha_fin').notNull(),
    motivo: text('motivo').notNull(),
    activa: integer('activa').notNull().default(1),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    revocadoPorUsuarioId: text('revocado_por_usuario_id').references(() => usuarios.id),
    revocadoEn: text('revocado_en'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_suplentes_aprobacion_titular').on(table.titularUsuarioId, table.activa, table.fechaInicio, table.fechaFin),
    index('idx_suplentes_aprobacion_suplente').on(table.suplenteUsuarioId, table.activa, table.fechaInicio, table.fechaFin),
  ],
);

/** 3. Comandos ejecutados y soporte de undo() (Patrón Command — FR-42). */
export const comandosEjecutados = sqliteTable(
  'comandos_ejecutados',
  {
    id: text('id').primaryKey(),
    commandType: text('command_type', { enum: COMMAND_TYPE_VALUES }).notNull(),
    entidadTipo: text('entidad_tipo').notNull(),
    entidadId: text('entidad_id').notNull(),
    reversible: integer('reversible').notNull().default(0),
    estado: text('estado', { enum: ESTADO_COMANDO_VALUES }).notNull().default('EJECUTADO'),
    beforeSnapshotJson: text('before_snapshot_json').notNull(),
    afterSnapshotJson: text('after_snapshot_json').notNull(),
    motivo: text('motivo'),
    ejecutadoPorUsuarioId: text('ejecutado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    ejecutadoEn: text('ejecutado_en').notNull(),
    deshechoPorUsuarioId: text('deshecho_por_usuario_id').references(() => usuarios.id),
    deshechoEn: text('deshecho_en'),
    motivoDeshacer: text('motivo_deshacer'),
    undoExpiresAt: text('undo_expires_at'),
  },
  (table) => [
    index('idx_comandos_ejecutados_usuario').on(table.ejecutadoPorUsuarioId, sql`${table.ejecutadoEn} DESC`),
    index('idx_comandos_ejecutados_entidad').on(table.entidadTipo, table.entidadId, sql`${table.ejecutadoEn} DESC`),
  ],
);

/** 4. Reglas de Alerta Corporativa (FR-26, FR-79, NFR-19, A-13, RB-02). */
export const reglasAlertaCorporativa = sqliteTable(
  'reglas_alerta_corporativa',
  {
    id: text('id').primaryKey(),
    codigo: text('codigo').notNull().unique(),
    nombre: text('nombre').notNull(),
    descripcion: text('descripcion').notNull(),
    tipoCondicion: text('tipo_condicion', { enum: TIPO_CONDICION_ALERTA_VALUES }).notNull(),
    umbralValor: integer('umbral_valor').notNull(),
    parametrosJson: text('parametros_json').notNull().default('{}'),
    prioridad: text('prioridad', { enum: PRIORIDAD_VALUES }).notNull().default('MEDIA'),
    canalDefecto: text('canal_defecto', { enum: CANAL_NOTIFICACION_VALUES }).notNull().default('TIEMPO_REAL'),
    destinatarioTipo: text('destinatario_tipo', { enum: DESTINATARIO_REGLA_ALERTA_VALUES })
      .notNull()
      .default('RESPONSABLE_CARTERA'),
    activa: integer('activa').notNull().default(1),
    configuradoPorUsuarioId: text('configurado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_reglas_alerta_activa_tipo').on(table.activa, table.tipoCondicion)],
);

/** 5. Notificaciones Internas (FR-27, FR-65, NFR-40, RB-25, Q-09). */
export const notificacionesInternas = sqliteTable(
  'notificaciones_internas',
  {
    id: text('id').primaryKey(),
    destinatarioUsuarioId: text('destinatario_usuario_id').references(() => usuarios.id),
    destinatarioTipo: text('destinatario_tipo', { enum: DESTINATARIO_NOTIFICACION_VALUES }).notNull(),
    tipo: text('tipo', { enum: TIPO_NOTIFICACION_VALUES }).notNull(),
    categoriaEvento: text('categoria_evento').notNull(),
    canal: text('canal', { enum: CANAL_NOTIFICACION_VALUES }).notNull().default('TIEMPO_REAL'),
    prioridad: text('prioridad', { enum: PRIORIDAD_VALUES }).notNull().default('MEDIA'),
    estado: text('estado', { enum: ESTADO_NOTIFICACION_VALUES }).notNull().default('PENDIENTE'),
    titulo: text('titulo').notNull(),
    mensaje: text('mensaje').notNull(),
    claveDeduplicacion: text('clave_deduplicacion'),
    reglaAlertaId: text('regla_alerta_id').references(() => reglasAlertaCorporativa.id),
    entidadTipo: text('entidad_tipo', { enum: ENTIDAD_NOTIFICACION_VALUES }),
    entidadId: text('entidad_id'),
    clienteId: text('cliente_id').references(() => clientes.id),
    enlaceRuta: text('enlace_ruta'),
    leidaEn: text('leida_en'),
    atendidaPorUsuarioId: text('atendida_por_usuario_id').references(() => usuarios.id),
    atendidaEn: text('atendida_en'),
    resueltaPorUsuarioId: text('resuelta_por_usuario_id').references(() => usuarios.id),
    resueltaEn: text('resuelta_en'),
    notasResolucion: text('notas_resolucion'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_notificaciones_dedup_activa')
      .on(table.claveDeduplicacion)
      .where(sql`${table.claveDeduplicacion} IS NOT NULL AND ${table.estado} IN ('PENDIENTE', 'LEIDA', 'ATENDIDA')`),
    index('idx_notificaciones_destinatario_estado').on(
      table.destinatarioUsuarioId,
      table.estado,
      table.prioridad,
      sql`${table.createdAt} DESC`,
    ),
    index('idx_notificaciones_bandeja_admin').on(
      table.destinatarioTipo,
      table.estado,
      table.prioridad,
      sql`${table.createdAt} DESC`,
    ),
    index('idx_notificaciones_cliente').on(table.clienteId, table.estado),
  ],
);

/** 6. Preferencias individuales de notificación por usuario (FR-27, NFR-40). */
export const preferenciasNotificacionUsuario = sqliteTable(
  'preferencias_notificacion_usuario',
  {
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    tipoNotificacion: text('tipo_notificacion', { enum: TIPO_NOTIFICACION_VALUES }).notNull(),
    canal: text('canal', { enum: CANAL_NOTIFICACION_VALUES }).notNull(),
    silenciada: integer('silenciada').notNull().default(0),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.usuarioId, table.tipoNotificacion] })],
);

/** 7. Comentarios Internos operativos y restringidos con @menciones (FR-39, FR-84, RB-32). */
export const comentariosInternos = sqliteTable(
  'comentarios_internos',
  {
    id: text('id').primaryKey(),
    entidadTipo: text('entidad_tipo', { enum: ENTIDAD_COMENTARIO_VALUES }).notNull(),
    entidadId: text('entidad_id').notNull(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    autorUsuarioId: text('autor_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    tipo: text('tipo', { enum: TIPO_COMENTARIO_VALUES }).notNull().default('OPERATIVO'),
    restringido: integer('restringido').notNull().default(0),
    contenido: text('contenido').notNull(),
    mencionesJson: text('menciones_json').notNull().default('[]'),
    editado: integer('editado').notNull().default(0),
    editadoEn: text('editado_en'),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_comentarios_entidad').on(table.entidadTipo, table.entidadId, sql`${table.createdAt} DESC`),
    index('idx_comentarios_cliente_tipo').on(table.clienteId, table.tipo, sql`${table.createdAt} DESC`),
  ],
);

export type SolicitudAprobacionRow = typeof solicitudesAprobacion.$inferSelect;
export type NewSolicitudAprobacionRow = typeof solicitudesAprobacion.$inferInsert;
export type SuplenteAprobacionRow = typeof suplentesAprobacion.$inferSelect;
export type NewSuplenteAprobacionRow = typeof suplentesAprobacion.$inferInsert;
export type ComandoEjecutadoRow = typeof comandosEjecutados.$inferSelect;
export type NewComandoEjecutadoRow = typeof comandosEjecutados.$inferInsert;
export type ReglaAlertaCorporativaRow = typeof reglasAlertaCorporativa.$inferSelect;
export type NewReglaAlertaCorporativaRow = typeof reglasAlertaCorporativa.$inferInsert;
export type NotificacionInternaRow = typeof notificacionesInternas.$inferSelect;
export type NewNotificacionInternaRow = typeof notificacionesInternas.$inferInsert;
export type PreferenciaNotificacionUsuarioRow = typeof preferenciasNotificacionUsuario.$inferSelect;
export type NewPreferenciaNotificacionUsuarioRow = typeof preferenciasNotificacionUsuario.$inferInsert;
export type ComentarioInternoRow = typeof comentariosInternos.$inferSelect;
export type NewComentarioInternoRow = typeof comentariosInternos.$inferInsert;
