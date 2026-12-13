import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { usuarios } from './auth';

/**
 * `RegistroAuditoria` (RB-28): tabla estrictamente append-only.
 * La migración 0002 instala triggers `BEFORE UPDATE` / `BEFORE DELETE` que abortan cualquier modificación.
 */
export const registrosAuditoria = sqliteTable(
  'registros_auditoria',
  {
    id: text('id').primaryKey(),
    fechaHora: text('fecha_hora').notNull(),
    actorUsuarioId: text('actor_usuario_id').references(() => usuarios.id),
    actorEmail: text('actor_email'),
    actorRol: text('actor_rol'),
    accion: text('accion').notNull(),
    entidadAfectada: text('entidad_afectada').notNull(),
    entidadId: text('entidad_id'),
    /** JSON serializado y saneado (sin contraseñas ni tokens). */
    valorAnterior: text('valor_anterior'),
    valorNuevo: text('valor_nuevo'),
    motivo: text('motivo'),
    requestId: text('request_id'),
    ipOrigen: text('ip_origen'),
  },
  (table) => [
    index('idx_auditoria_fecha_hora').on(table.fechaHora),
    index('idx_auditoria_actor').on(table.actorUsuarioId, table.fechaHora),
    index('idx_auditoria_accion').on(table.accion, table.fechaHora),
    index('idx_auditoria_entidad').on(table.entidadAfectada, table.entidadId),
  ],
);

export type RegistroAuditoriaRow = typeof registrosAuditoria.$inferSelect;
export type NewRegistroAuditoriaRow = typeof registrosAuditoria.$inferInsert;
