-- Migración 0011: Módulo 6 (Operativa Diaria) — Aprobaciones, Suplentes, Comandos, Alertas, Notificaciones y Comentarios (SLICE-10)
-- Convenciones: importes en céntimos enteros (INTEGER), porcentajes en puntos básicos (INTEGER),
-- fechas contables en BusinessDate (YYYY-MM-DD), marcas temporales en ISO-8601 UTC (TEXT).

-- 1. Solicitudes de Aprobación unificadas (UML SolicitudAprobacion — FR-33, FR-34, RB-07, RB-16, NFR-23)
CREATE TABLE IF NOT EXISTS solicitudes_aprobacion (
  id TEXT PRIMARY KEY,
  tipo_operacion TEXT NOT NULL CHECK (
    tipo_operacion IN (
      'FACTURA_DESCUENTO_IMPORTE',
      'PROPUESTA_TARIFA',
      'FACTURA_RECTIFICATIVA',
      'EXPEDIENTE_INCOBRABLE',
      'REGULARIZACION_MANUAL'
    )
  ),
  entidad_tipo TEXT NOT NULL CHECK (
    entidad_tipo IN ('FACTURA', 'PROPUESTA_AJUSTE', 'FACTURA_RECTIFICATIVA', 'EXPEDIENTE_INCOBRABLE', 'CLIENTE')
  ),
  entidad_id TEXT NOT NULL,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  titulo TEXT NOT NULL,
  motivo TEXT NOT NULL,
  importe_cents INTEGER NOT NULL CHECK (importe_cents >= 0),
  divisa TEXT NOT NULL,
  importe_moneda_base_cents INTEGER NOT NULL CHECK (importe_moneda_base_cents >= 0),
  moneda_base_snapshot TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'APROBADA', 'RECHAZADA', 'CANCELADA')
  ),
  solicitante_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  aprobador_asignado_usuario_id TEXT REFERENCES usuarios(id),
  aprobador_original_usuario_id TEXT REFERENCES usuarios(id),
  resuelto_por_usuario_id TEXT REFERENCES usuarios(id),
  comentarios_resolucion TEXT,
  fecha_solicitud TEXT NOT NULL,
  fecha_resolucion TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Solo una solicitud PENDIENTE activa por entidad concreta.
CREATE UNIQUE INDEX IF NOT EXISTS uq_solicitud_aprobacion_pendiente_entidad
  ON solicitudes_aprobacion (entidad_tipo, entidad_id)
  WHERE estado = 'PENDIENTE';

CREATE INDEX IF NOT EXISTS idx_solicitudes_aprobacion_estado_fecha
  ON solicitudes_aprobacion (estado, fecha_solicitud DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_aprobacion_solicitante
  ON solicitudes_aprobacion (solicitante_usuario_id, estado, fecha_solicitud DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_aprobacion_aprobador
  ON solicitudes_aprobacion (aprobador_asignado_usuario_id, estado, fecha_solicitud DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_aprobacion_cliente
  ON solicitudes_aprobacion (cliente_id, estado);

CREATE TRIGGER IF NOT EXISTS trg_solicitudes_aprobacion_no_delete
BEFORE DELETE ON solicitudes_aprobacion
BEGIN
  SELECT RAISE(ABORT, 'solicitudes_aprobacion no permite borrado físico (trazabilidad de aprobaciones)');
END;

-- 2. Suplentes temporales de aprobación (FR-34, NFR-23, RB-29)
CREATE TABLE IF NOT EXISTS suplentes_aprobacion (
  id TEXT PRIMARY KEY,
  titular_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  suplente_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT NOT NULL,
  motivo TEXT NOT NULL,
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  revocado_por_usuario_id TEXT REFERENCES usuarios(id),
  revocado_en TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (titular_usuario_id <> suplente_usuario_id),
  CHECK (fecha_fin >= fecha_inicio)
);

CREATE INDEX IF NOT EXISTS idx_suplentes_aprobacion_titular
  ON suplentes_aprobacion (titular_usuario_id, activa, fecha_inicio, fecha_fin);

CREATE INDEX IF NOT EXISTS idx_suplentes_aprobacion_suplente
  ON suplentes_aprobacion (suplente_usuario_id, activa, fecha_inicio, fecha_fin);

-- 3. Registro de Comandos ejecutados y soporte de undo() (Patrón Command — FR-42)
CREATE TABLE IF NOT EXISTS comandos_ejecutados (
  id TEXT PRIMARY KEY,
  command_type TEXT NOT NULL CHECK (
    command_type IN (
      'APROBAR_SOLICITUD',
      'RECHAZAR_SOLICITUD',
      'REASIGNAR_APROBACION',
      'PAUSAR_RECORDATORIOS',
      'REVERTIR_CONCILIACION'
    )
  ),
  entidad_tipo TEXT NOT NULL,
  entidad_id TEXT NOT NULL,
  reversible INTEGER NOT NULL DEFAULT 0 CHECK (reversible IN (0, 1)),
  estado TEXT NOT NULL DEFAULT 'EJECUTADO' CHECK (estado IN ('EJECUTADO', 'DESHECHO')),
  before_snapshot_json TEXT NOT NULL,
  after_snapshot_json TEXT NOT NULL,
  motivo TEXT,
  ejecutado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  ejecutado_en TEXT NOT NULL,
  deshecho_por_usuario_id TEXT REFERENCES usuarios(id),
  deshecho_en TEXT,
  motivo_deshacer TEXT,
  undo_expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_comandos_ejecutados_usuario
  ON comandos_ejecutados (ejecutado_por_usuario_id, ejecutado_en DESC);

CREATE INDEX IF NOT EXISTS idx_comandos_ejecutados_entidad
  ON comandos_ejecutados (entidad_tipo, entidad_id, ejecutado_en DESC);

CREATE TRIGGER IF NOT EXISTS trg_comandos_ejecutados_no_delete
BEFORE DELETE ON comandos_ejecutados
BEGIN
  SELECT RAISE(ABORT, 'comandos_ejecutados no permite borrado físico (auditoría de comandos)');
END;

-- 4. Reglas de Alerta Corporativa (UML ReglaAlertaCorporativa — FR-26, FR-79, NFR-19, A-13, RB-02)
CREATE TABLE IF NOT EXISTS reglas_alerta_corporativa (
  id TEXT PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  tipo_condicion TEXT NOT NULL CHECK (
    tipo_condicion IN ('DESVIACION_PORCENTUAL', 'VENCIMIENTO_PROXIMO', 'FALLO_OPERATIVO')
  ),
  -- DESVIACION_PORCENTUAL: puntos básicos (ej. 3000 = 30,00 %); VENCIMIENTO_PROXIMO: días; FALLO_OPERATIVO: recuento mínimo.
  umbral_valor INTEGER NOT NULL CHECK (umbral_valor > 0),
  parametros_json TEXT NOT NULL DEFAULT '{}',
  prioridad TEXT NOT NULL DEFAULT 'MEDIA' CHECK (prioridad IN ('BAJA', 'MEDIA', 'ALTA')),
  canal_defecto TEXT NOT NULL DEFAULT 'TIEMPO_REAL' CHECK (canal_defecto IN ('TIEMPO_REAL', 'RESUMEN_DIARIO')),
  destinatario_tipo TEXT NOT NULL DEFAULT 'RESPONSABLE_CARTERA' CHECK (
    destinatario_tipo IN ('RESPONSABLE_CARTERA', 'BANDEJA_ADMINISTRACION', 'AMBOS')
  ),
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  configurado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reglas_alerta_activa_tipo
  ON reglas_alerta_corporativa (activa, tipo_condicion);

-- 5. Notificaciones Internas (UML NotificacionInterna — FR-27, FR-65, NFR-40, RB-25, Q-09)
CREATE TABLE IF NOT EXISTS notificaciones_internas (
  id TEXT PRIMARY KEY,
  destinatario_usuario_id TEXT REFERENCES usuarios(id),
  destinatario_tipo TEXT NOT NULL CHECK (
    destinatario_tipo IN ('USUARIO', 'RESPONSABLE_CARTERA', 'BANDEJA_ADMINISTRACION')
  ),
  tipo TEXT NOT NULL CHECK (tipo IN ('INFORMATIVA', 'ALERTA', 'INCIDENCIA')),
  categoria_evento TEXT NOT NULL,
  canal TEXT NOT NULL DEFAULT 'TIEMPO_REAL' CHECK (canal IN ('TIEMPO_REAL', 'RESUMEN_DIARIO')),
  prioridad TEXT NOT NULL DEFAULT 'MEDIA' CHECK (prioridad IN ('BAJA', 'MEDIA', 'ALTA')),
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'LEIDA', 'ATENDIDA', 'RESUELTA')
  ),
  titulo TEXT NOT NULL,
  mensaje TEXT NOT NULL,
  clave_deduplicacion TEXT,
  regla_alerta_id TEXT REFERENCES reglas_alerta_corporativa(id),
  entidad_tipo TEXT CHECK (
    entidad_tipo IS NULL OR entidad_tipo IN (
      'CLIENTE', 'FACTURA', 'EVENTO_COBRO', 'INCIDENCIA',
      'SOLICITUD_APROBACION', 'COMENTARIO', 'SUSCRIPCION', 'TAREA_BATCH'
    )
  ),
  entidad_id TEXT,
  cliente_id TEXT REFERENCES clientes(id),
  enlace_ruta TEXT,
  leida_en TEXT,
  atendida_por_usuario_id TEXT REFERENCES usuarios(id),
  atendida_en TEXT,
  resuelta_por_usuario_id TEXT REFERENCES usuarios(id),
  resuelta_en TEXT,
  notas_resolucion TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (destinatario_tipo = 'BANDEJA_ADMINISTRACION' AND destinatario_usuario_id IS NULL)
    OR (destinatario_tipo IN ('USUARIO', 'RESPONSABLE_CARTERA') AND destinatario_usuario_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notificaciones_dedup_activa
  ON notificaciones_internas (clave_deduplicacion)
  WHERE clave_deduplicacion IS NOT NULL AND estado IN ('PENDIENTE', 'LEIDA', 'ATENDIDA');

CREATE INDEX IF NOT EXISTS idx_notificaciones_destinatario_estado
  ON notificaciones_internas (destinatario_usuario_id, estado, prioridad, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notificaciones_bandeja_admin
  ON notificaciones_internas (destinatario_tipo, estado, prioridad, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notificaciones_cliente
  ON notificaciones_internas (cliente_id, estado);

-- 6. Preferencias individuales de notificación por usuario (FR-27, NFR-40)
CREATE TABLE IF NOT EXISTS preferencias_notificacion_usuario (
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  tipo_notificacion TEXT NOT NULL CHECK (tipo_notificacion IN ('INFORMATIVA', 'ALERTA', 'INCIDENCIA')),
  canal TEXT NOT NULL CHECK (canal IN ('TIEMPO_REAL', 'RESUMEN_DIARIO')),
  silenciada INTEGER NOT NULL DEFAULT 0 CHECK (silenciada IN (0, 1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (usuario_id, tipo_notificacion),
  CHECK (tipo_notificacion = 'INFORMATIVA' OR silenciada = 0)
);

-- 7. Comentarios Internos operativos y restringidos con @menciones (UML ComentarioInterno — FR-39, FR-84, RB-32)
CREATE TABLE IF NOT EXISTS comentarios_internos (
  id TEXT PRIMARY KEY,
  entidad_tipo TEXT NOT NULL CHECK (entidad_tipo IN ('CLIENTE', 'FACTURA', 'INCIDENCIA')),
  entidad_id TEXT NOT NULL,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  autor_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  tipo TEXT NOT NULL DEFAULT 'OPERATIVO' CHECK (tipo IN ('OPERATIVO', 'RESTRINGIDO')),
  restringido INTEGER NOT NULL DEFAULT 0 CHECK (restringido IN (0, 1)),
  contenido TEXT NOT NULL,
  menciones_json TEXT NOT NULL DEFAULT '[]',
  editado INTEGER NOT NULL DEFAULT 0 CHECK (editado IN (0, 1)),
  editado_en TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((tipo = 'RESTRINGIDO' AND restringido = 1) OR (tipo = 'OPERATIVO' AND restringido = 0))
);

CREATE INDEX IF NOT EXISTS idx_comentarios_entidad
  ON comentarios_internos (entidad_tipo, entidad_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_comentarios_cliente_tipo
  ON comentarios_internos (cliente_id, tipo, created_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_comentarios_internos_no_delete
BEFORE DELETE ON comentarios_internos
BEGIN
  SELECT RAISE(ABORT, 'comentarios_internos no permite borrado físico (trazabilidad interna)');
END;
