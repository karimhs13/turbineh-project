-- Migración 0013: Módulo 7 y Módulo 2 — Gobierno, Periodos Contables, Gestoría,
-- Importaciones, RGPD (SolicitudAnonimizacion), Copias de Seguridad y API Externa (SLICE-12).
-- Convenciones: importes en céntimos enteros (INTEGER), fechas contables BusinessDate (YYYY-MM-DD),
-- instantes en ISO-8601 UTC (TEXT).

-- 1. Extensión de configuracion_emisor para parámetros globales (FR-14, FR-21, FR-60, RB-30)
ALTER TABLE configuracion_emisor
  ADD COLUMN parametros_globales_json TEXT NOT NULL
  DEFAULT '{"cadenciaRecordatoriosDias":[0,-3,-1,2],"retencionBackupsDias":30,"retencionInformesTemporalesHoras":24,"apiExternaHabilitada":true}';

-- 2. Periodos Contables (UML PeriodoContable — FR-36, RB-08, RB-33)
CREATE TABLE IF NOT EXISTS periodos_contables (
  id TEXT PRIMARY KEY NOT NULL,
  tipo_periodo TEXT NOT NULL CHECK (tipo_periodo IN ('MENSUAL', 'TRIMESTRAL')),
  -- Etiqueta determinista única: 'YYYY-MM' (MENSUAL) o 'YYYY-Q1'..'YYYY-Q4' (TRIMESTRAL).
  codigo_periodo TEXT NOT NULL UNIQUE,
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'ABIERTO' CHECK (estado IN ('ABIERTO', 'CERRADO')),
  fecha_cierre TEXT,
  cerrado_por_usuario_id TEXT REFERENCES usuarios(id),
  motivo_cierre TEXT,
  fecha_reapertura TEXT,
  reabierto_por_usuario_id TEXT REFERENCES usuarios(id),
  motivo_reapertura TEXT,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (fecha_inicio <= fecha_fin)
);

CREATE INDEX IF NOT EXISTS idx_periodos_contables_estado_fechas
  ON periodos_contables (estado, fecha_inicio, fecha_fin);

CREATE INDEX IF NOT EXISTS idx_periodos_contables_tipo_codigo
  ON periodos_contables (tipo_periodo, codigo_periodo DESC);

CREATE TRIGGER IF NOT EXISTS trg_periodos_contables_no_delete
BEFORE DELETE ON periodos_contables
BEGIN
  SELECT RAISE(ABORT, 'RB-08: Los periodos contables no admiten borrado físico.');
END;

-- 3. Historial Inmutable de Cierres y Reaperturas de Periodo (RB-08)
CREATE TABLE IF NOT EXISTS periodos_contables_historial (
  id TEXT PRIMARY KEY NOT NULL,
  periodo_contable_id TEXT NOT NULL REFERENCES periodos_contables(id),
  accion TEXT NOT NULL CHECK (accion IN ('CREACION', 'CIERRE', 'REAPERTURA')),
  estado_anterior TEXT CHECK (estado_anterior IS NULL OR estado_anterior IN ('ABIERTO', 'CERRADO')),
  estado_nuevo TEXT NOT NULL CHECK (estado_nuevo IN ('ABIERTO', 'CERRADO')),
  motivo TEXT NOT NULL,
  ejecutado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  fecha_accion TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_periodos_historial_periodo
  ON periodos_contables_historial (periodo_contable_id, fecha_accion DESC);

CREATE TRIGGER IF NOT EXISTS trg_periodos_historial_no_update
BEFORE UPDATE ON periodos_contables_historial
BEGIN
  SELECT RAISE(ABORT, 'RB-08: El historial de periodos contables es estrictamente inmutable.');
END;

CREATE TRIGGER IF NOT EXISTS trg_periodos_historial_no_delete
BEFORE DELETE ON periodos_contables_historial
BEGIN
  SELECT RAISE(ABORT, 'RB-08: El historial de periodos contables es estrictamente inmutable.');
END;

-- 4. Paquetes Versionados para Gestoría (UML PaqueteExportacionGestoria — FR-37, FR-77, A-06)
CREATE TABLE IF NOT EXISTS paquetes_exportacion_gestoria (
  id TEXT PRIMARY KEY NOT NULL,
  periodo_contable_id TEXT NOT NULL REFERENCES periodos_contables(id),
  version INTEGER NOT NULL CHECK (version >= 1),
  periodo_inicio TEXT NOT NULL,
  periodo_fin TEXT NOT NULL,
  formato TEXT NOT NULL DEFAULT 'ZIP_COMPLETO' CHECK (formato IN ('ZIP_CSV', 'ZIP_COMPLETO')),
  estado TEXT NOT NULL DEFAULT 'GENERADO' CHECK (estado IN ('PENDIENTE', 'GENERADO', 'DESCARGADO', 'ERROR')),
  nombre_archivo TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/zip',
  r2_key TEXT NOT NULL UNIQUE CHECK (r2_key LIKE 'gestoria/%'),
  tamano_bytes INTEGER NOT NULL CHECK (tamano_bytes >= 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  total_facturas INTEGER NOT NULL DEFAULT 0 CHECK (total_facturas >= 0),
  total_rectificativas INTEGER NOT NULL DEFAULT 0 CHECK (total_rectificativas >= 0),
  total_cobros INTEGER NOT NULL DEFAULT 0 CHECK (total_cobros >= 0),
  importe_facturado_base_cents INTEGER NOT NULL DEFAULT 0,
  importe_cobrado_base_cents INTEGER NOT NULL DEFAULT 0,
  divisa_base TEXT NOT NULL DEFAULT 'EUR',
  manifiesto_json TEXT NOT NULL,
  generado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  fecha_generacion TEXT NOT NULL,
  descargado_por_usuario_id TEXT REFERENCES usuarios(id),
  ultima_descarga_en TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (periodo_contable_id, version)
);

CREATE INDEX IF NOT EXISTS idx_paquetes_gestoria_periodo
  ON paquetes_exportacion_gestoria (periodo_contable_id, version DESC);

CREATE INDEX IF NOT EXISTS idx_paquetes_gestoria_fecha
  ON paquetes_exportacion_gestoria (fecha_generacion DESC);

CREATE TRIGGER IF NOT EXISTS trg_paquetes_gestoria_no_delete
BEFORE DELETE ON paquetes_exportacion_gestoria
BEGIN
  SELECT RAISE(ABORT, 'FR-37: Los paquetes exportados para gestoría no pueden eliminarse físicamente.');
END;

-- 5. Registro de Lotes de Importación (FR-70, FR-71, NFR-43)
CREATE TABLE IF NOT EXISTS importaciones_lotes (
  id TEXT PRIMARY KEY NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('CLIENTES_CSV', 'FACTURAS_MIGRADAS')),
  nombre_archivo TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('COMPLETADO', 'COMPLETADO_CON_ERRORES', 'FALLIDO')),
  total_filas INTEGER NOT NULL CHECK (total_filas >= 0),
  filas_validas INTEGER NOT NULL CHECK (filas_validas >= 0),
  filas_importadas INTEGER NOT NULL CHECK (filas_importadas >= 0),
  filas_omitidas INTEGER NOT NULL DEFAULT 0 CHECK (filas_omitidas >= 0),
  filas_erroneas INTEGER NOT NULL CHECK (filas_erroneas >= 0),
  mapeo_columnas_json TEXT,
  resumen_errores_json TEXT NOT NULL DEFAULT '[]',
  entidades_creadas_json TEXT NOT NULL DEFAULT '[]',
  ejecutado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_importaciones_lotes_tipo_fecha
  ON importaciones_lotes (tipo, created_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_importaciones_lotes_no_delete
BEFORE DELETE ON importaciones_lotes
BEGIN
  SELECT RAISE(ABORT, 'FR-70/FR-71: El historial de lotes de importación no puede eliminarse físicamente.');
END;

-- 6. Solicitudes de Anonimización RGPD (UML SolicitudAnonimizacion — RB-10, RB-28, Q-08, CU-54)
CREATE TABLE IF NOT EXISTS solicitudes_anonimizacion (
  id TEXT PRIMARY KEY NOT NULL,
  alcance TEXT NOT NULL CHECK (alcance IN ('CONTACTO_EN_CLIENTE', 'CONTACTO_GLOBAL', 'CLIENTE')),
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  persona_contacto_id TEXT REFERENCES personas_contacto(id),
  documento_solicitud TEXT NOT NULL,
  motivo TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'SOLICITADA' CHECK (estado IN ('SOLICITADA', 'EJECUTADA', 'RECHAZADA')),
  fecha_solicitud TEXT NOT NULL,
  fecha_confirmacion TEXT,
  fecha_ejecucion TEXT,
  campos_anonimizados_json TEXT NOT NULL DEFAULT '[]',
  deuda_pendiente_cents INTEGER NOT NULL DEFAULT 0 CHECK (deuda_pendiente_cents >= 0),
  datos_minimos_recobro_conservados INTEGER NOT NULL DEFAULT 0 CHECK (datos_minimos_recobro_conservados IN (0, 1)),
  vinculos_ajenos_preservados INTEGER NOT NULL DEFAULT 0 CHECK (vinculos_ajenos_preservados >= 0),
  suscripciones_detenidas INTEGER NOT NULL DEFAULT 0 CHECK (suscripciones_detenidas >= 0),
  solicitado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  confirmado_por_usuario_id TEXT REFERENCES usuarios(id),
  comentarios_resolucion TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (alcance = 'CLIENTE' AND persona_contacto_id IS NULL)
    OR (alcance IN ('CONTACTO_EN_CLIENTE', 'CONTACTO_GLOBAL') AND persona_contacto_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_solicitudes_anonimizacion_cliente
  ON solicitudes_anonimizacion (cliente_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_anonimizacion_estado
  ON solicitudes_anonimizacion (estado, created_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_solicitudes_anonimizacion_no_delete
BEFORE DELETE ON solicitudes_anonimizacion
BEGIN
  SELECT RAISE(ABORT, 'RB-10/RB-28: Las solicitudes de anonimización RGPD no pueden eliminarse físicamente.');
END;

-- 7. Copias de Seguridad (UML CopiaSeguridad — FR-15, FR-76, FR-91)
CREATE TABLE IF NOT EXISTS copias_seguridad (
  id TEXT PRIMARY KEY NOT NULL,
  tarea_batch_id TEXT REFERENCES tareas_batch(id),
  origen TEXT NOT NULL CHECK (origen IN ('CRON', 'MANUAL')),
  clave_idempotencia TEXT NOT NULL UNIQUE,
  fecha_negocio TEXT NOT NULL,
  fecha_generacion TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'EN_PROGRESO' CHECK (estado IN ('EN_PROGRESO', 'COMPLETADA', 'FALLIDA', 'EXPIRADA')),
  r2_key TEXT UNIQUE CHECK (r2_key IS NULL OR r2_key LIKE 'backups/%'),
  tamano_bytes INTEGER NOT NULL DEFAULT 0 CHECK (tamano_bytes >= 0),
  sha256 TEXT CHECK (sha256 IS NULL OR length(sha256) = 64),
  schema_version TEXT NOT NULL DEFAULT '0013',
  total_tablas INTEGER NOT NULL DEFAULT 0 CHECK (total_tablas >= 0),
  total_registros INTEGER NOT NULL DEFAULT 0 CHECK (total_registros >= 0),
  manifiesto_json TEXT NOT NULL DEFAULT '{}',
  retencion_dias INTEGER NOT NULL DEFAULT 30 CHECK (retencion_dias BETWEEN 1 AND 365),
  expires_at TEXT NOT NULL,
  error_detalle TEXT,
  iniciado_por_usuario_id TEXT REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_copias_seguridad_estado_fecha
  ON copias_seguridad (estado, fecha_generacion DESC);

CREATE INDEX IF NOT EXISTS idx_copias_seguridad_expires
  ON copias_seguridad (estado, expires_at);

CREATE TRIGGER IF NOT EXISTS trg_copias_seguridad_no_delete
BEFORE DELETE ON copias_seguridad
BEGIN
  SELECT RAISE(ABORT, 'FR-76: El registro histórico de copias de seguridad no puede eliminarse físicamente.');
END;

-- 8. Claves de API Externa Autenticada (FR-55, FR-90, NFR-12)
CREATE TABLE IF NOT EXISTS api_clients (
  id TEXT PRIMARY KEY NOT NULL,
  nombre TEXT NOT NULL UNIQUE,
  descripcion TEXT,
  prefijo_clave TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE CHECK (length(key_hash) = 64),
  scopes_json TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  ultimo_uso_en TEXT,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  revocado_por_usuario_id TEXT REFERENCES usuarios(id),
  revocado_en TEXT,
  motivo_revocacion TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_clients_activo
  ON api_clients (activo, created_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_api_clients_no_delete
BEFORE DELETE ON api_clients
BEGIN
  SELECT RAISE(ABORT, 'FR-90: Los clientes de API externa se revocan, nunca se eliminan físicamente.');
END;
