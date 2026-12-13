-- Migración 0012: Módulo 6 (Reporting) — Objetivos Financieros, Historial, Vistas Guardadas e Informes Temporales (SLICE-11)
-- Convenciones: importes en céntimos enteros (INTEGER), fechas contables en BusinessDate (YYYY-MM-DD),
-- marcas temporales en ISO-8601 UTC (TEXT).

-- 1. Objetivos Financieros (UML ObjetivoFinanciero — FR-24, FR-25, NFR-18, A-03)
CREATE TABLE IF NOT EXISTS objetivos_financieros (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('FACTURACION', 'COBRO')),
  periodicidad TEXT NOT NULL CHECK (periodicidad IN ('MENSUAL', 'ANUAL')),
  -- Etiqueta determinista del periodo: 'YYYY-MM' para MENSUAL, 'YYYY' para ANUAL.
  periodo TEXT NOT NULL,
  -- Importe objetivo en céntimos enteros en la moneda base del emisor.
  importe_objetivo_cents INTEGER NOT NULL CHECK (importe_objetivo_cents > 0),
  divisa_base TEXT NOT NULL DEFAULT 'EUR',
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT NOT NULL,
  notas TEXT,
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  actualizado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (fecha_inicio <= fecha_fin)
);

-- Solo un objetivo ACTIVO por combinación (tipo, periodicidad, periodo).
CREATE UNIQUE INDEX IF NOT EXISTS uq_objetivo_activo_tipo_periodo
  ON objetivos_financieros (tipo, periodicidad, periodo)
  WHERE activo = 1;

CREATE INDEX IF NOT EXISTS idx_objetivos_activo_fechas
  ON objetivos_financieros (activo, fecha_inicio, fecha_fin);

CREATE INDEX IF NOT EXISTS idx_objetivos_tipo_periodo
  ON objetivos_financieros (tipo, periodicidad, periodo DESC);

CREATE TRIGGER IF NOT EXISTS trg_objetivos_financieros_no_delete
BEFORE DELETE ON objetivos_financieros
BEGIN
  SELECT RAISE(ABORT, 'Los objetivos financieros no admiten borrado físico (NFR-18); desactívelos para conservar el historial.');
END;

-- 2. Historial Inmutable de Cambios de Objetivos Financieros (NFR-18, RB-28)
CREATE TABLE IF NOT EXISTS objetivos_financieros_historial (
  id TEXT PRIMARY KEY,
  objetivo_id TEXT NOT NULL REFERENCES objetivos_financieros(id),
  tipo_cambio TEXT NOT NULL CHECK (tipo_cambio IN ('CREACION', 'ACTUALIZACION', 'DESACTIVACION', 'REACTIVACION')),
  nombre_anterior TEXT,
  nombre_nuevo TEXT NOT NULL,
  importe_anterior_cents INTEGER CHECK (importe_anterior_cents IS NULL OR importe_anterior_cents > 0),
  importe_nuevo_cents INTEGER NOT NULL CHECK (importe_nuevo_cents > 0),
  fecha_inicio_anterior TEXT,
  fecha_inicio_nueva TEXT NOT NULL,
  fecha_fin_anterior TEXT,
  fecha_fin_nueva TEXT NOT NULL,
  activo_anterior INTEGER CHECK (activo_anterior IS NULL OR activo_anterior IN (0, 1)),
  activo_nuevo INTEGER NOT NULL CHECK (activo_nuevo IN (0, 1)),
  motivo TEXT NOT NULL,
  cambiado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  fecha_cambio TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_objetivos_historial_objetivo
  ON objetivos_financieros_historial (objetivo_id, fecha_cambio DESC);

CREATE TRIGGER IF NOT EXISTS trg_objetivos_historial_no_update
BEFORE UPDATE ON objetivos_financieros_historial
BEGIN
  SELECT RAISE(ABORT, 'El historial de objetivos financieros es estrictamente inmutable (NFR-18).');
END;

CREATE TRIGGER IF NOT EXISTS trg_objetivos_historial_no_delete
BEFORE DELETE ON objetivos_financieros_historial
BEGIN
  SELECT RAISE(ABORT, 'El historial de objetivos financieros es estrictamente inmutable (NFR-18).');
END;

-- 3. Vistas Guardadas de Informes (UML VistaGuardadaInforme — FR-69)
CREATE TABLE IF NOT EXISTS vistas_guardadas_informes (
  id TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  nombre TEXT NOT NULL,
  nombre_normalizado TEXT NOT NULL,
  descripcion TEXT,
  tipo_informe TEXT NOT NULL CHECK (
    tipo_informe IN ('FACTURAS', 'CLIENTES', 'COBROS', 'SUSCRIPCIONES', 'RESUMEN_FINANCIERO')
  ),
  filtros_json TEXT NOT NULL DEFAULT '{}',
  formato_exportacion TEXT NOT NULL CHECK (formato_exportacion IN ('CSV', 'PDF')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (usuario_id, nombre_normalizado)
);

CREATE INDEX IF NOT EXISTS idx_vistas_guardadas_usuario
  ON vistas_guardadas_informes (usuario_id, updated_at DESC);

-- 4. Catálogo de Informes Temporales en R2 (FR-68, FR-77, NFR-25, NFR-26, NFR-42)
CREATE TABLE IF NOT EXISTS informes_temporales (
  id TEXT PRIMARY KEY,
  tipo_informe TEXT NOT NULL CHECK (
    tipo_informe IN ('FACTURAS', 'CLIENTES', 'COBROS', 'SUSCRIPCIONES', 'RESUMEN_FINANCIERO')
  ),
  formato TEXT NOT NULL CHECK (formato IN ('CSV', 'PDF')),
  nombre_archivo TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  tamano_bytes INTEGER NOT NULL CHECK (tamano_bytes >= 0),
  sha256 TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE CHECK (r2_key LIKE 'tmp/reports/%'),
  filtros_json TEXT NOT NULL DEFAULT '{}',
  alcance_permiso TEXT NOT NULL CHECK (alcance_permiso IN ('GLOBAL', 'CARTERA')),
  num_registros INTEGER NOT NULL CHECK (num_registros >= 0),
  estado TEXT NOT NULL DEFAULT 'DISPONIBLE' CHECK (estado IN ('DISPONIBLE', 'ELIMINADO')),
  retencion_horas INTEGER NOT NULL DEFAULT 24 CHECK (retencion_horas BETWEEN 1 AND 168),
  expires_at TEXT NOT NULL,
  deleted_at TEXT,
  vista_guardada_id TEXT REFERENCES vistas_guardadas_informes(id) ON DELETE SET NULL,
  solicitado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_informes_temporales_usuario_fecha
  ON informes_temporales (solicitado_por_usuario_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_informes_temporales_expiracion
  ON informes_temporales (estado, expires_at ASC);

CREATE TRIGGER IF NOT EXISTS trg_informes_temporales_no_delete
BEFORE DELETE ON informes_temporales
BEGIN
  SELECT RAISE(ABORT, 'Los metadatos de informes temporales no admiten borrado físico (NFR-25); la limpieza solo marca estado ELIMINADO y borra el objeto en R2.');
END;

-- 5. Índices de soporte para búsqueda global rápida y agregaciones de dashboard (FR-41, FR-69, NFR-46)
CREATE INDEX IF NOT EXISTS idx_facturas_fecha_emision_estado
  ON facturas (fecha_emision DESC, estado)
  WHERE fecha_emision IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_conciliaciones_estado_fecha
  ON conciliaciones_pago (estado, fecha_conciliacion DESC);

CREATE INDEX IF NOT EXISTS idx_rectificativas_estado_fecha_emision
  ON facturas_rectificativas (estado, fecha_emision DESC)
  WHERE fecha_emision IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_expedientes_incobrables_aprobado_fecha
  ON expedientes_incobrables (estado, fecha_declaracion DESC)
  WHERE fecha_declaracion IS NOT NULL;
