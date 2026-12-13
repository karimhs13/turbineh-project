-- Migración 0008: Módulo 7 (Comunicaciones y Calendario Laboral)
-- Tablas: calendarios_laborales, festivos_calendario, plantillas_notificacion,
-- plantillas_notificacion_versiones, registros_envio, intentos_envio y
-- facturas_control_comunicacion, con triggers de inmutabilidad y append-only.
-- Convenciones: fechas contables/hábiles en BusinessDate (YYYY-MM-DD), marcas temporales en ISO-8601 UTC.

-- 1. Calendario Laboral (FR-28, NFR-20, RB-03)
CREATE TABLE IF NOT EXISTS calendarios_laborales (
  id TEXT PRIMARY KEY,
  anio INTEGER NOT NULL CHECK (anio BETWEEN 2020 AND 2100),
  pais TEXT NOT NULL CHECK (length(pais) = 2),
  nombre TEXT NOT NULL,
  -- JSON array de días de la semana no laborables (0 = Domingo .. 6 = Sábado). Por defecto [0,6].
  dias_no_laborables_json TEXT NOT NULL DEFAULT '[0,6]',
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (anio, pais)
);

CREATE INDEX IF NOT EXISTS idx_calendarios_pais_anio ON calendarios_laborales(pais, anio, activo);

-- 2. Festivos por Calendario Laboral (FR-28, RB-03)
CREATE TABLE IF NOT EXISTS festivos_calendario (
  id TEXT PRIMARY KEY,
  calendario_id TEXT NOT NULL REFERENCES calendarios_laborales(id) ON DELETE CASCADE,
  fecha TEXT NOT NULL,
  nombre TEXT NOT NULL,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  UNIQUE (calendario_id, fecha)
);

CREATE INDEX IF NOT EXISTS idx_festivos_calendario_fecha ON festivos_calendario(calendario_id, fecha);

-- 3. Plantillas de Notificación (FR-79, FR-80)
CREATE TABLE IF NOT EXISTS plantillas_notificacion (
  id TEXT PRIMARY KEY,
  codigo TEXT NOT NULL CHECK (
    codigo IN (
      'FACTURA_EMITIDA',
      'RECORDATORIO_EMISION',
      'RECORDATORIO_PRE_VENCIMIENTO_3D',
      'RECORDATORIO_PRE_VENCIMIENTO_1D',
      'RECORDATORIO_IMPAGO',
      'CONTINGENCIA_REBOTE_WHATSAPP'
    )
  ),
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('RECORDATORIO', 'AVISO', 'CONFIRMACION')),
  canal TEXT NOT NULL CHECK (canal IN ('EMAIL', 'WHATSAPP')),
  idioma TEXT NOT NULL CHECK (idioma IN ('es', 'en', 'fr', 'de', 'pt', 'it')),
  asunto TEXT,
  contenido TEXT NOT NULL,
  version_actual INTEGER NOT NULL DEFAULT 1 CHECK (version_actual >= 1),
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  actualizado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (codigo, canal, idioma)
);

CREATE INDEX IF NOT EXISTS idx_plantillas_lookup ON plantillas_notificacion(codigo, canal, idioma, activa);
CREATE INDEX IF NOT EXISTS idx_plantillas_tipo_canal ON plantillas_notificacion(tipo, canal, activa);

-- 4. Historial Inmutable de Versiones de Plantilla (FR-80)
CREATE TABLE IF NOT EXISTS plantillas_notificacion_versiones (
  id TEXT PRIMARY KEY,
  plantilla_id TEXT NOT NULL REFERENCES plantillas_notificacion(id) ON DELETE CASCADE,
  numero_version INTEGER NOT NULL CHECK (numero_version >= 1),
  asunto TEXT,
  contenido TEXT NOT NULL,
  motivo_cambio TEXT NOT NULL,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  UNIQUE (plantilla_id, numero_version)
);

CREATE INDEX IF NOT EXISTS idx_plantillas_versiones_plantilla
  ON plantillas_notificacion_versiones(plantilla_id, numero_version DESC);

-- 5. Registro de Envíos (FR-09, FR-38, FR-45, FR-59, RB-13, Q-10)
CREATE TABLE IF NOT EXISTS registros_envio (
  id TEXT PRIMARY KEY,
  factura_id TEXT REFERENCES facturas(id),
  cliente_id TEXT REFERENCES clientes(id),
  persona_contacto_id TEXT REFERENCES personas_contacto(id),
  plantilla_id TEXT REFERENCES plantillas_notificacion(id),
  plantilla_version INTEGER,
  -- Referencia preparada para SLICE-08 (tareas_batch).
  tarea_batch_id TEXT,
  clave_aviso TEXT NOT NULL CHECK (
    clave_aviso IN (
      'FACTURA_EMITIDA',
      'RECORDATORIO_EMISION',
      'RECORDATORIO_PRE_VENCIMIENTO_3D',
      'RECORDATORIO_PRE_VENCIMIENTO_1D',
      'RECORDATORIO_IMPAGO',
      'PRUEBA_PLANTILLA'
    )
  ),
  clave_idempotencia TEXT,
  canal TEXT NOT NULL CHECK (canal IN ('EMAIL', 'WHATSAPP')),
  -- Snapshot fijo e inmutable del receptor en el instante del envío (RB-13).
  nombre_destinatario TEXT NOT NULL,
  destinatario TEXT NOT NULL,
  idioma_aplicado TEXT NOT NULL CHECK (idioma_aplicado IN ('es', 'en', 'fr', 'de', 'pt', 'it')),
  asunto_renderizado TEXT,
  contenido_renderizado TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'ENVIADO', 'ENTREGADO', 'FALLIDO')
  ),
  -- Fechas contables YYYY-MM-DD (RB-03).
  fecha_programada TEXT NOT NULL,
  aplazado_desde_fecha TEXT,
  -- Instante UTC ISO-8601 del último intento efectivo.
  fecha_envio TEXT,
  numero_intentos INTEGER NOT NULL DEFAULT 0 CHECK (numero_intentos >= 0),
  resultado_entrega TEXT,
  whatsapp_contingencia_estado TEXT CHECK (
    whatsapp_contingencia_estado IS NULL
    OR whatsapp_contingencia_estado IN (
      'NO_APLICA',
      'ENVIADO',
      'FALLIDO',
      'OMITIDO_SIN_CONSENTIMIENTO',
      'OMITIDO_TELEFONO_INVALIDO'
    )
  ),
  es_prueba INTEGER NOT NULL DEFAULT 0 CHECK (es_prueba IN (0, 1)),
  iniciado_por_usuario_id TEXT REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_registros_envio_idempotencia
  ON registros_envio(clave_idempotencia)
  WHERE clave_idempotencia IS NOT NULL AND es_prueba = 0;

CREATE INDEX IF NOT EXISTS idx_registros_envio_factura
  ON registros_envio(factura_id, clave_aviso, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_registros_envio_cliente
  ON registros_envio(cliente_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_registros_envio_estado_fecha
  ON registros_envio(estado, canal, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_registros_envio_contacto
  ON registros_envio(persona_contacto_id, created_at DESC);

-- 6. Intentos de Envío — append-only (FR-59, NFR-38, CU-23/CU-24)
CREATE TABLE IF NOT EXISTS intentos_envio (
  id TEXT PRIMARY KEY,
  registro_envio_id TEXT NOT NULL REFERENCES registros_envio(id),
  numero_intento INTEGER NOT NULL CHECK (numero_intento >= 1),
  fecha_intento TEXT NOT NULL,
  tipo_intento TEXT NOT NULL CHECK (
    tipo_intento IN (
      'ENVIO_INICIAL',
      'REINTENTO',
      'CONTINGENCIA_WHATSAPP',
      'APLAZADO_FESTIVO',
      'PRUEBA'
    )
  ),
  canal TEXT NOT NULL CHECK (canal IN ('EMAIL', 'WHATSAPP')),
  destino_usado TEXT NOT NULL,
  resultado TEXT NOT NULL CHECK (
    resultado IN (
      'ENTREGADO',
      'ENVIADO',
      'REBOTADO_PERMANENTE',
      'FALLO_TRANSITORIO',
      'ERROR_CONECTOR',
      'APLAZADO',
      'OMITIDO_SIN_CONSENTIMIENTO',
      'OMITIDO_TELEFONO_INVALIDO'
    )
  ),
  codigo_error TEXT,
  detalle_resultado TEXT NOT NULL,
  referencia_externa TEXT,
  ejecutado_por_usuario_id TEXT REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  UNIQUE (registro_envio_id, numero_intento)
);

CREATE INDEX IF NOT EXISTS idx_intentos_envio_registro
  ON intentos_envio(registro_envio_id, numero_intento ASC);
CREATE INDEX IF NOT EXISTS idx_intentos_envio_fecha
  ON intentos_envio(fecha_intento DESC);

-- 7. Control de Pausa de Recordatorios por Factura (RB-02, RB-20, FR-61)
CREATE TABLE IF NOT EXISTS facturas_control_comunicacion (
  factura_id TEXT PRIMARY KEY REFERENCES facturas(id),
  recordatorios_pausados INTEGER NOT NULL DEFAULT 0 CHECK (recordatorios_pausados IN (0, 1)),
  motivo_pausa TEXT CHECK (
    motivo_pausa IS NULL OR motivo_pausa IN ('REBOTE_EMAIL', 'MANUAL', 'INCIDENCIA')
  ),
  detalle_pausa TEXT,
  pausado_en TEXT,
  pausado_por_usuario_id TEXT REFERENCES usuarios(id),
  fecha_revision TEXT,
  reanudado_en TEXT,
  reanudado_por_usuario_id TEXT REFERENCES usuarios(id),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_facturas_control_pausados
  ON facturas_control_comunicacion(recordatorios_pausados, updated_at DESC);

-- === Triggers SQLite de inmutabilidad y trazabilidad histórica (FR-45, FR-59, FR-80, RB-13) ===

CREATE TRIGGER IF NOT EXISTS trg_plantillas_versiones_no_update
BEFORE UPDATE ON plantillas_notificacion_versiones
BEGIN
  SELECT RAISE(ABORT, 'FR-80: El historial de versiones de plantillas es inmutable.');
END;

CREATE TRIGGER IF NOT EXISTS trg_plantillas_versiones_no_delete
BEFORE DELETE ON plantillas_notificacion_versiones
BEGIN
  SELECT RAISE(ABORT, 'FR-80: Prohibida la eliminación física del historial de versiones de plantillas.');
END;

CREATE TRIGGER IF NOT EXISTS trg_registros_envio_snapshot_immutable
BEFORE UPDATE ON registros_envio
WHEN NEW.factura_id IS NOT OLD.factura_id
  OR NEW.cliente_id IS NOT OLD.cliente_id
  OR NEW.persona_contacto_id IS NOT OLD.persona_contacto_id
  OR NEW.clave_aviso <> OLD.clave_aviso
  OR NEW.canal <> OLD.canal
  OR NEW.nombre_destinatario <> OLD.nombre_destinatario
  OR NEW.destinatario <> OLD.destinatario
  OR NEW.idioma_aplicado <> OLD.idioma_aplicado
  OR NEW.es_prueba <> OLD.es_prueba
BEGIN
  SELECT RAISE(ABORT, 'RB-13: El snapshot del destinatario y metadatos de origen de un registro de envío son inmutables.');
END;

CREATE TRIGGER IF NOT EXISTS trg_registros_envio_no_delete
BEFORE DELETE ON registros_envio
BEGIN
  SELECT RAISE(ABORT, 'RB-13/FR-45: Prohibida la eliminación física de registros históricos de envío.');
END;

CREATE TRIGGER IF NOT EXISTS trg_intentos_envio_append_only_update
BEFORE UPDATE ON intentos_envio
BEGIN
  SELECT RAISE(ABORT, 'FR-59: Los intentos de envío son estrictamente append-only y no pueden modificarse.');
END;

CREATE TRIGGER IF NOT EXISTS trg_intentos_envio_append_only_delete
BEFORE DELETE ON intentos_envio
BEGIN
  SELECT RAISE(ABORT, 'FR-59: Prohibida la eliminación física de intentos de envío.');
END;
