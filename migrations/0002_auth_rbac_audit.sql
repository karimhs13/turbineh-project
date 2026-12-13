-- Migración 0002: Módulo 1 — Seguridad, Roles (RBAC), Sesiones, Recuperación y Auditoría inmutable

CREATE TABLE IF NOT EXISTS usuarios (
  id TEXT PRIMARY KEY NOT NULL,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('LECTOR', 'ADMINISTRADOR', 'SUPERADMINISTRADOR')),
  estado_cuenta TEXT NOT NULL DEFAULT 'ACTIVA' CHECK (estado_cuenta IN ('ACTIVA', 'SUSPENDIDA', 'BLOQUEADA', 'DESACTIVADA')),
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  fecha_baja TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_usuarios_rol ON usuarios(rol);
CREATE INDEX IF NOT EXISTS idx_usuarios_estado ON usuarios(estado_cuenta);

CREATE TABLE IF NOT EXISTS sesiones (
  id TEXT PRIMARY KEY NOT NULL,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  token_hash TEXT NOT NULL UNIQUE,
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  ip_origen TEXT,
  user_agent TEXT,
  fecha_inicio TEXT NOT NULL,
  ultima_actividad TEXT NOT NULL,
  fecha_expiracion TEXT NOT NULL,
  fecha_cierre TEXT,
  motivo_cierre TEXT CHECK (
    motivo_cierre IS NULL OR motivo_cierre IN (
      'LOGOUT',
      'INACTIVITY_TIMEOUT',
      'ABSOLUTE_EXPIRY',
      'ACCOUNT_DEACTIVATED',
      'PASSWORD_RESET',
      'REVOKED_BY_ADMIN'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_sesiones_usuario_activa ON sesiones(usuario_id, activa);
CREATE INDEX IF NOT EXISTS idx_sesiones_expiracion ON sesiones(fecha_expiracion);

CREATE TABLE IF NOT EXISTS login_rate_limits (
  scope_key TEXT PRIMARY KEY NOT NULL,
  failed_count INTEGER NOT NULL DEFAULT 0,
  first_failed_at TEXT NOT NULL,
  last_failed_at TEXT NOT NULL,
  locked_until TEXT
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_password_reset_usuario ON password_reset_tokens(usuario_id);

CREATE TABLE IF NOT EXISTS simulated_outbox (
  id TEXT PRIMARY KEY NOT NULL,
  canal TEXT NOT NULL CHECK (canal IN ('EMAIL')),
  destinatario TEXT NOT NULL,
  asunto TEXT NOT NULL,
  cuerpo TEXT NOT NULL,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_simulated_outbox_created ON simulated_outbox(created_at DESC);

CREATE TABLE IF NOT EXISTS registros_auditoria (
  id TEXT PRIMARY KEY NOT NULL,
  fecha_hora TEXT NOT NULL,
  actor_usuario_id TEXT REFERENCES usuarios(id),
  actor_email TEXT,
  actor_rol TEXT,
  accion TEXT NOT NULL,
  entidad_afectada TEXT NOT NULL,
  entidad_id TEXT,
  valor_anterior TEXT,
  valor_nuevo TEXT,
  motivo TEXT,
  request_id TEXT,
  ip_origen TEXT
);

CREATE INDEX IF NOT EXISTS idx_auditoria_fecha_hora ON registros_auditoria(fecha_hora DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_actor ON registros_auditoria(actor_usuario_id, fecha_hora DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_accion ON registros_auditoria(accion, fecha_hora DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_entidad ON registros_auditoria(entidad_afectada, entidad_id);

-- Inmutabilidad garantizada a nivel de motor SQLite (RB-28)
CREATE TRIGGER IF NOT EXISTS trg_registros_auditoria_no_update
BEFORE UPDATE ON registros_auditoria
BEGIN
  SELECT RAISE(ABORT, 'RegistroAuditoria es inmutable: UPDATE prohibido');
END;

CREATE TRIGGER IF NOT EXISTS trg_registros_auditoria_no_delete
BEFORE DELETE ON registros_auditoria
BEGIN
  SELECT RAISE(ABORT, 'RegistroAuditoria es inmutable: DELETE prohibido');
END;
