-- Migración 0009: Módulo 7 — Tareas Batch Idempotentes, Facturación Mensual y Salud Operativa (SLICE-08)
-- Tablas: tareas_batch, tareas_batch_items.
-- Índices adicionales: unicidad de factura recurrente por suscripción/periodo e índice tarea_batch_id en registros_envio.
-- Convenciones: fechas de negocio en BusinessDate (YYYY-MM-DD), marcas temporales en ISO-8601 UTC.

-- 1. Tareas Batch (UML TareaBatch — FR-35, FR-78, NFR-05, NFR-29, NFR-47, Q-05)
CREATE TABLE IF NOT EXISTS tareas_batch (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  tipo_proceso TEXT NOT NULL CHECK (
    tipo_proceso IN ('RECURRING_BILLING', 'PAYMENT_REMINDERS', 'DAILY_MAINTENANCE')
  ),
  origen TEXT NOT NULL CHECK (
    origen IN ('CRON', 'MANUAL_DEMO', 'REANUDACION')
  ),
  -- Fecha de negocio evaluada (YYYY-MM-DD).
  fecha_negocio TEXT NOT NULL,
  -- Periodo objetivo YYYY-MM para RECURRING_BILLING; NULL para el resto.
  periodo_objetivo TEXT,
  -- Clave determinista única por proceso y fecha/periodo (p. ej. RECURRING_BILLING:2027-01).
  clave_idempotencia TEXT NOT NULL UNIQUE,
  -- Estados UML + COMPLETADA_CON_ERRORES exigido por FR-35.
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'EN_EJECUCION', 'COMPLETADA', 'COMPLETADA_CON_ERRORES', 'FALLIDA')
  ),
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT,
  duracion_ms INTEGER CHECK (duracion_ms IS NULL OR duracion_ms >= 0),
  numero_reintentos INTEGER NOT NULL DEFAULT 0 CHECK (numero_reintentos >= 0),
  total_elementos INTEGER NOT NULL DEFAULT 0 CHECK (total_elementos >= 0),
  elementos_procesados INTEGER NOT NULL DEFAULT 0 CHECK (elementos_procesados >= 0),
  elementos_exitosos INTEGER NOT NULL DEFAULT 0 CHECK (elementos_exitosos >= 0),
  elementos_omitidos INTEGER NOT NULL DEFAULT 0 CHECK (elementos_omitidos >= 0),
  elementos_fallidos INTEGER NOT NULL DEFAULT 0 CHECK (elementos_fallidos >= 0),
  -- Solo usado en Modo Demo para demostrar interrupción a mitad de lote y reanudación (NFR-47, Q-05).
  fallo_forzado_en_indice INTEGER CHECK (fallo_forzado_en_indice IS NULL OR fallo_forzado_en_indice >= 0),
  motivo_fallo_global TEXT,
  -- JSON estructurado con contadores de negocio del proceso.
  resumen_json TEXT,
  -- NULL cuando la ejecución proviene de Cloudflare Cron (scheduled()).
  iniciado_por_usuario_id TEXT REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tareas_batch_tipo_fecha
  ON tareas_batch(tipo_proceso, fecha_negocio DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tareas_batch_estado
  ON tareas_batch(estado, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tareas_batch_origen
  ON tareas_batch(origen, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tareas_batch_created
  ON tareas_batch(created_at DESC);

-- 2. Detalle por Elemento de Tarea Batch (FR-43, FR-78, NFR-32, NFR-47, Q-05)
CREATE TABLE IF NOT EXISTS tareas_batch_items (
  id TEXT PRIMARY KEY,
  tarea_batch_id TEXT NOT NULL REFERENCES tareas_batch(id),
  -- Clave determinista del elemento dentro de la tarea (permite omitir los ya confirmados al reanudar).
  clave_elemento TEXT NOT NULL,
  -- Clave global trazable (p. ej. RECURRING_BILLING:2027-01:SUB:<id>).
  clave_idempotencia_global TEXT NOT NULL,
  orden INTEGER NOT NULL CHECK (orden >= 1),
  entidad_tipo TEXT NOT NULL CHECK (
    entidad_tipo IN ('SUSCRIPCION', 'FACTURA', 'DELEGACION', 'ENVIO')
  ),
  entidad_id TEXT NOT NULL,
  cliente_id TEXT REFERENCES clientes(id),
  suscripcion_id TEXT REFERENCES suscripciones(id),
  factura_id TEXT REFERENCES facturas(id),
  estado TEXT NOT NULL CHECK (estado IN ('EXITOSO', 'OMITIDO', 'FALLIDO')),
  codigo_resultado TEXT NOT NULL,
  detalle TEXT NOT NULL,
  datos_json TEXT,
  procesado_en TEXT NOT NULL,
  UNIQUE (tarea_batch_id, clave_elemento)
);

CREATE INDEX IF NOT EXISTS idx_batch_items_tarea_orden
  ON tareas_batch_items(tarea_batch_id, orden ASC);
CREATE INDEX IF NOT EXISTS idx_batch_items_tarea_estado
  ON tareas_batch_items(tarea_batch_id, estado);
CREATE INDEX IF NOT EXISTS idx_batch_items_global_key
  ON tareas_batch_items(clave_idempotencia_global);
CREATE INDEX IF NOT EXISTS idx_batch_items_cliente
  ON tareas_batch_items(cliente_id, procesado_en DESC);

-- 3. Blindaje de unicidad de factura recurrente por suscripción y periodo en D1 (NFR-05, NFR-47, Q-05)
-- periodo_facturado almacena BusinessDate 'YYYY-MM-01' (primer día del mes facturado).
CREATE UNIQUE INDEX IF NOT EXISTS uq_facturas_recurrente_suscripcion_periodo
  ON facturas(suscripcion_id, periodo_facturado)
  WHERE tipo = 'RECURRENTE'
    AND suscripcion_id IS NOT NULL
    AND periodo_facturado IS NOT NULL
    AND estado != 'ANULADA';

-- 4. Índice en registros_envio para la relación UML TareaBatch "0..1" -- "0..*" RegistroEnvio
CREATE INDEX IF NOT EXISTS idx_registros_envio_tarea_batch
  ON registros_envio(tarea_batch_id, created_at DESC)
  WHERE tarea_batch_id IS NOT NULL;

-- === Triggers SQLite de preservación del registro diario de tareas (FR-78, NFR-31) ===

CREATE TRIGGER IF NOT EXISTS trg_tareas_batch_no_delete
BEFORE DELETE ON tareas_batch
BEGIN
  SELECT RAISE(ABORT, 'FR-78: El registro histórico de tareas batch no puede eliminarse físicamente.');
END;

CREATE TRIGGER IF NOT EXISTS trg_tareas_batch_items_no_delete
BEFORE DELETE ON tareas_batch_items
BEGIN
  SELECT RAISE(ABORT, 'FR-78: El detalle histórico de elementos batch no puede eliminarse físicamente.');
END;
