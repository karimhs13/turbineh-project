import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Módulo 1 — Seguridad: usuarios internos, sesiones, limitación de intentos,
 * tokens de recuperación y bandeja de salida simulada (migración 0002).
 * Todas las marcas temporales son ISO-8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`).
 */

export const ROL_VALUES = ['LECTOR', 'ADMINISTRADOR', 'SUPERADMINISTRADOR'] as const;
export const ESTADO_CUENTA_VALUES = ['ACTIVA', 'SUSPENDIDA', 'BLOQUEADA', 'DESACTIVADA'] as const;
export const MOTIVO_CIERRE_VALUES = [
  'LOGOUT',
  'INACTIVITY_TIMEOUT',
  'ABSOLUTE_EXPIRY',
  'ACCOUNT_DEACTIVATED',
  'PASSWORD_RESET',
  'REVOKED_BY_ADMIN',
] as const;

export const usuarios = sqliteTable(
  'usuarios',
  {
    id: text('id').primaryKey(),
    nombre: text('nombre').notNull(),
    /** Siempre normalizado (`trim().toLowerCase()`). */
    email: text('email').notNull().unique(),
    /** `pbkdf2_sha256$<iteraciones>$<saltHex>$<hashHex>`. Nunca se expone por la API. */
    passwordHash: text('password_hash').notNull(),
    rol: text('rol', { enum: ROL_VALUES }).notNull(),
    estadoCuenta: text('estado_cuenta', { enum: ESTADO_CUENTA_VALUES }).notNull().default('ACTIVA'),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: text('locked_until'),
    fechaBaja: text('fecha_baja'),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_usuarios_rol').on(table.rol), index('idx_usuarios_estado').on(table.estadoCuenta)],
);

export const sesiones = sqliteTable(
  'sesiones',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    /** SHA-256 hex del token opaco; el token en claro solo viaja en la cookie `HttpOnly`. */
    tokenHash: text('token_hash').notNull().unique(),
    activa: integer('activa').notNull().default(1),
    ipOrigen: text('ip_origen'),
    userAgent: text('user_agent'),
    fechaInicio: text('fecha_inicio').notNull(),
    ultimaActividad: text('ultima_actividad').notNull(),
    fechaExpiracion: text('fecha_expiracion').notNull(),
    fechaCierre: text('fecha_cierre'),
    motivoCierre: text('motivo_cierre', { enum: MOTIVO_CIERRE_VALUES }),
  },
  (table) => [
    index('idx_sesiones_usuario_activa').on(table.usuarioId, table.activa),
    index('idx_sesiones_expiracion').on(table.fechaExpiracion),
  ],
);

export const loginRateLimits = sqliteTable('login_rate_limits', {
  /** Clave de ámbito, p. ej. `ip:203.0.113.7`. */
  scopeKey: text('scope_key').primaryKey(),
  failedCount: integer('failed_count').notNull().default(0),
  firstFailedAt: text('first_failed_at').notNull(),
  lastFailedAt: text('last_failed_at').notNull(),
  lockedUntil: text('locked_until'),
});

export const passwordResetTokens = sqliteTable(
  'password_reset_tokens',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: text('expires_at').notNull(),
    usedAt: text('used_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_password_reset_usuario').on(table.usuarioId)],
);

export const simulatedOutbox = sqliteTable(
  'simulated_outbox',
  {
    id: text('id').primaryKey(),
    canal: text('canal', { enum: ['EMAIL'] }).notNull(),
    destinatario: text('destinatario').notNull(),
    asunto: text('asunto').notNull(),
    cuerpo: text('cuerpo').notNull(),
    metadataJson: text('metadata_json'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_simulated_outbox_created').on(table.createdAt)],
);

export type UsuarioRow = typeof usuarios.$inferSelect;
export type NewUsuarioRow = typeof usuarios.$inferInsert;
export type SesionRow = typeof sesiones.$inferSelect;
export type NewSesionRow = typeof sesiones.$inferInsert;
export type LoginRateLimitRow = typeof loginRateLimits.$inferSelect;
export type NewLoginRateLimitRow = typeof loginRateLimits.$inferInsert;
export type PasswordResetTokenRow = typeof passwordResetTokens.$inferSelect;
export type NewPasswordResetTokenRow = typeof passwordResetTokens.$inferInsert;
export type SimulatedOutboxRow = typeof simulatedOutbox.$inferSelect;
export type NewSimulatedOutboxRow = typeof simulatedOutbox.$inferInsert;
