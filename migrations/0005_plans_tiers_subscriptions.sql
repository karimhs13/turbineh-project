-- Migración 0005: Módulo 3 — Planes Tarifarios, Tramos Anuales, Suscripciones,
-- Histórico de Tarifas y Propuestas de Ajuste Anual.
-- Convenciones: importes y umbrales en céntimos enteros (INTEGER), fechas contables YYYY-MM-DD,
-- instantes de auditoría en ISO-8601 UTC.

CREATE TABLE IF NOT EXISTS planes_tarifarios (
  id TEXT PRIMARY KEY NOT NULL,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  descripcion TEXT,
  periodicidad_base TEXT NOT NULL DEFAULT 'MENSUAL' CHECK (
    periodicidad_base IN ('MENSUAL', 'TRIMESTRAL', 'ANUAL')
  ),
  -- Cuota mensual estándar en céntimos enteros (Invariante #1 / NFR-22).
  tarifa_estandar_cents INTEGER NOT NULL CHECK (tarifa_estandar_cents >= 0),
  divisa TEXT NOT NULL DEFAULT 'EUR',
  vigente INTEGER NOT NULL DEFAULT 1 CHECK (vigente IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_planes_vigente ON planes_tarifarios(vigente, nombre);

-- Escalados anuales por volumen de facturación del cliente (FR-47).
-- Rangos inclusivos [umbral_minimo_cents, umbral_maximo_cents]; umbral_maximo_cents NULL = sin límite superior.
CREATE TABLE IF NOT EXISTS tramos_anuales (
  id TEXT PRIMARY KEY NOT NULL,
  plan_tarifario_id TEXT NOT NULL REFERENCES planes_tarifarios(id),
  nombre TEXT NOT NULL,
  umbral_minimo_cents INTEGER NOT NULL CHECK (umbral_minimo_cents >= 0),
  umbral_maximo_cents INTEGER CHECK (
    umbral_maximo_cents IS NULL OR umbral_maximo_cents > umbral_minimo_cents
  ),
  -- Cuota mensual aplicable al tramo en céntimos enteros.
  tarifa_aplicable_cents INTEGER NOT NULL CHECK (tarifa_aplicable_cents >= 0),
  orden INTEGER NOT NULL DEFAULT 1 CHECK (orden >= 1),
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tramos_plan_activo
  ON tramos_anuales(plan_tarifario_id, activo, umbral_minimo_cents);

-- Ficha contractual de suscripción recurrente por cliente (FR-44, FR-52, FR-53, FR-54, FR-12).
CREATE TABLE IF NOT EXISTS suscripciones (
  id TEXT PRIMARY KEY NOT NULL,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  plan_tarifario_id TEXT NOT NULL REFERENCES planes_tarifarios(id),
  tramo_anual_id TEXT REFERENCES tramos_anuales(id),
  responsable_usuario_id TEXT REFERENCES usuarios(id),
  -- Fechas contables (BusinessDate YYYY-MM-DD).
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT,
  fecha_baja_efectiva TEXT,
  fecha_pausa_inicio TEXT,
  fecha_reactivacion_prevista TEXT,
  motivo_pausa TEXT,
  aviso_reactivacion_emitido_en TEXT,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'ACTIVA', 'SUSPENDIDA', 'CANCELADA', 'FINALIZADA')
  ),
  motivo_estado TEXT,
  -- Tarifa mensual acordada vigente en céntimos enteros (desacoplada de cambios futuros del plan, NFR-33).
  tarifa_acordada_cents INTEGER NOT NULL CHECK (tarifa_acordada_cents >= 0),
  divisa TEXT NOT NULL,
  condiciones_pago_dias INTEGER CHECK (
    condiciones_pago_dias IS NULL OR (condiciones_pago_dias >= 0 AND condiciones_pago_dias <= 180)
  ),
  condiciones_pago TEXT,
  -- Prorrateo inicial calculado con IProrrateoStrategy (RB-17, NFR-36).
  estrategia_prorrateo TEXT NOT NULL DEFAULT 'DIAS_REALES' CHECK (
    estrategia_prorrateo IN ('DIAS_REALES', 'SIN_PRORRATEO')
  ),
  prorrateo_inicial_cents INTEGER NOT NULL CHECK (prorrateo_inicial_cents >= 0),
  prorrateo_dias_facturados INTEGER NOT NULL CHECK (prorrateo_dias_facturados >= 1 AND prorrateo_dias_facturados <= 31),
  prorrateo_dias_mes INTEGER NOT NULL CHECK (prorrateo_dias_mes >= 28 AND prorrateo_dias_mes <= 31),
  prorrateo_formula TEXT NOT NULL,
  enlace_contrato TEXT,
  -- Indica explícitamente que una baja conserva el seguimiento de recobro de deuda previa (RB-06, RB-18).
  conserva_recobro_pendiente INTEGER NOT NULL DEFAULT 1 CHECK (conserva_recobro_pendiente IN (0, 1)),
  ultima_revision_tramo_fecha TEXT,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Impide dos suscripciones vivas simultáneas del mismo cliente para el mismo plan tarifario.
CREATE UNIQUE INDEX IF NOT EXISTS uq_suscripciones_cliente_plan_viva
  ON suscripciones(cliente_id, plan_tarifario_id)
  WHERE estado IN ('PENDIENTE', 'ACTIVA', 'SUSPENDIDA');

CREATE INDEX IF NOT EXISTS idx_suscripciones_cliente ON suscripciones(cliente_id, estado);
CREATE INDEX IF NOT EXISTS idx_suscripciones_estado ON suscripciones(estado, fecha_inicio);
CREATE INDEX IF NOT EXISTS idx_suscripciones_plan ON suscripciones(plan_tarifario_id);
CREATE INDEX IF NOT EXISTS idx_suscripciones_reactivacion
  ON suscripciones(estado, fecha_reactivacion_prevista);
CREATE INDEX IF NOT EXISTS idx_suscripciones_responsable ON suscripciones(responsable_usuario_id);

-- Evolución inmutable de tarifas aplicadas a una suscripción (Suscripcion 1 *-- 1..* HistoricoTarifa).
CREATE TABLE IF NOT EXISTS historico_tarifas (
  id TEXT PRIMARY KEY NOT NULL,
  suscripcion_id TEXT NOT NULL REFERENCES suscripciones(id),
  tramo_anual_id TEXT REFERENCES tramos_anuales(id),
  fecha_inicio_vigencia TEXT NOT NULL,
  fecha_fin_vigencia TEXT,
  importe_tarifa_cents INTEGER NOT NULL CHECK (importe_tarifa_cents >= 0),
  divisa TEXT NOT NULL,
  motivo_cambio TEXT NOT NULL,
  propuesta_ajuste_id TEXT,
  registrado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_historico_tarifas_suscripcion
  ON historico_tarifas(suscripcion_id, fecha_inicio_vigencia DESC);

-- Propuestas de revisión anual de tramo y ajustes manuales de tarifa (FR-07, FR-48, FR-89, RB-07, RB-16, RB-33).
CREATE TABLE IF NOT EXISTS propuestas_ajuste (
  id TEXT PRIMARY KEY NOT NULL,
  suscripcion_id TEXT NOT NULL REFERENCES suscripciones(id),
  origen TEXT NOT NULL CHECK (origen IN ('REVISION_TRAMO_ANUAL', 'AJUSTE_MANUAL')),
  tramo_actual_id TEXT REFERENCES tramos_anuales(id),
  tramo_propuesto_id TEXT REFERENCES tramos_anuales(id),
  fecha_solicitud TEXT NOT NULL,
  fecha_vigencia_aplicacion TEXT NOT NULL,
  importe_anterior_cents INTEGER NOT NULL CHECK (importe_anterior_cents >= 0),
  importe_propuesto_cents INTEGER NOT NULL CHECK (importe_propuesto_cents >= 0),
  diferencia_cents INTEGER NOT NULL,
  divisa TEXT NOT NULL,
  volumen_facturacion_anual_cents INTEGER CHECK (
    volumen_facturacion_anual_cents IS NULL OR volumen_facturacion_anual_cents >= 0
  ),
  fuente_facturacion TEXT,
  es_retroactiva INTEGER NOT NULL DEFAULT 0 CHECK (es_retroactiva IN (0, 1)),
  requiere_regularizacion INTEGER NOT NULL DEFAULT 0 CHECK (requiere_regularizacion IN (0, 1)),
  regularizacion_confirmada INTEGER NOT NULL DEFAULT 0 CHECK (regularizacion_confirmada IN (0, 1)),
  motivo TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'APROBADA', 'RECHAZADA')),
  solicitado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  evaluado_por_usuario_id TEXT REFERENCES usuarios(id),
  fecha_evaluacion TEXT,
  comentarios_evaluacion TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_propuestas_suscripcion ON propuestas_ajuste(suscripcion_id, estado);
CREATE INDEX IF NOT EXISTS idx_propuestas_estado_fecha ON propuestas_ajuste(estado, fecha_solicitud DESC);
