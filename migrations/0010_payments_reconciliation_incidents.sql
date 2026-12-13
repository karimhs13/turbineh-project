-- Migración 0010: Módulo 5 — Pagos, Conciliación, Discrepancias, Incidencias e Incobrables (SLICE-09)
-- Tablas: eventos_cobro, conciliaciones_pago, discrepancias_cobro, incidencias_facturacion, expedientes_incobrables.
-- Convenciones: importes en céntimos enteros (INTEGER), fechas contables en BusinessDate (YYYY-MM-DD),
-- marcas temporales en ISO-8601 UTC (TEXT).

-- 1. Eventos de Cobro normalizados (UML EventoCobro — FR-63, FR-65, NFR-50, A-14, Q-09)
CREATE TABLE IF NOT EXISTS eventos_cobro (
  id TEXT PRIMARY KEY,
  origen_pago TEXT NOT NULL CHECK (
    origen_pago IN ('BANK_TRANSFER', 'PAYMENT_GATEWAY')
  ),
  referencia_transaccion TEXT NOT NULL,
  -- Referencia comercial/concepto del movimiento (p. ej. "Pago FAC-2026-000001").
  referencia_factura_recibida TEXT,
  concepto TEXT NOT NULL,
  ordenante_nombre TEXT,
  ordenante_id_fiscal TEXT,
  -- Fecha contable del cobro (YYYY-MM-DD, NFR-50).
  fecha_cobro TEXT NOT NULL,
  importe_cents INTEGER NOT NULL CHECK (importe_cents > 0),
  importe_imputado_cents INTEGER NOT NULL DEFAULT 0 CHECK (
    importe_imputado_cents >= 0 AND importe_imputado_cents <= importe_cents
  ),
  divisa TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'PROCESADO', 'CONCILIADO', 'CON_DISCREPANCIA')
  ),
  -- Enrutamiento de alerta para cobros retenidos/ambiguos (FR-65, Q-09).
  enrutamiento_alerta TEXT NOT NULL DEFAULT 'NINGUNO' CHECK (
    enrutamiento_alerta IN ('NINGUNO', 'RESPONSABLE_CARTERA', 'BANDEJA_ADMINISTRACION')
  ),
  responsable_alerta_usuario_id TEXT REFERENCES usuarios(id),
  -- JSON con candidatos evaluados por las estrategias (para transparencia NFR-31 y revisión manual).
  candidatos_json TEXT NOT NULL DEFAULT '[]',
  -- Payload crudo recibido del adaptador (para trazabilidad técnica sin datos bancarios sensibles reales).
  payload_origen_json TEXT NOT NULL,
  estrategia_aplicada TEXT,
  registrado_por_usuario_id TEXT REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (origen_pago, referencia_transaccion)
);

CREATE INDEX IF NOT EXISTS idx_eventos_cobro_estado_fecha
  ON eventos_cobro(estado, fecha_cobro DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_eventos_cobro_enrutamiento
  ON eventos_cobro(enrutamiento_alerta, responsable_alerta_usuario_id, estado);
CREATE INDEX IF NOT EXISTS idx_eventos_cobro_divisa_importe
  ON eventos_cobro(divisa, importe_cents);

-- 2. Conciliaciones de Pago (UML ConciliacionPago — FR-11, FR-63, FR-64, NFR-31, NFR-39)
-- Registro históricamente inmutable ante borrado: las reversiones cambian estado a REVERTIDA o DESVINCULADA.
CREATE TABLE IF NOT EXISTS conciliaciones_pago (
  id TEXT PRIMARY KEY,
  evento_cobro_id TEXT NOT NULL REFERENCES eventos_cobro(id),
  factura_id TEXT NOT NULL REFERENCES facturas(id),
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  fecha_conciliacion TEXT NOT NULL,
  importe_imputado_cents INTEGER NOT NULL CHECK (importe_imputado_cents > 0),
  divisa TEXT NOT NULL,
  tipo_conciliacion TEXT NOT NULL CHECK (
    tipo_conciliacion IN ('AUTOMATICA', 'MANUAL')
  ),
  -- Nombre de la estrategia o motivo que justificó la imputación (NFR-31).
  regla_origen TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'ACTIVA' CHECK (
    estado IN ('ACTIVA', 'REVERTIDA', 'DESVINCULADA')
  ),
  conciliado_por_usuario_id TEXT REFERENCES usuarios(id),
  motivo_reversion TEXT,
  revertido_por_usuario_id TEXT REFERENCES usuarios(id),
  revertido_en TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (estado = 'ACTIVA' AND motivo_reversion IS NULL AND revertido_en IS NULL)
    OR (estado IN ('REVERTIDA', 'DESVINCULADA') AND motivo_reversion IS NOT NULL AND revertido_en IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_conciliaciones_evento
  ON conciliaciones_pago(evento_cobro_id, estado);
CREATE INDEX IF NOT EXISTS idx_conciliaciones_factura
  ON conciliaciones_pago(factura_id, estado, fecha_conciliacion DESC);
CREATE INDEX IF NOT EXISTS idx_conciliaciones_cliente
  ON conciliaciones_pago(cliente_id, fecha_conciliacion DESC);

CREATE TRIGGER IF NOT EXISTS trg_conciliaciones_no_delete
BEFORE DELETE ON conciliaciones_pago
BEGIN
  SELECT RAISE(ABORT, 'NFR-39: Las conciliaciones de pago nunca se eliminan físicamente; deben marcarse como REVERTIDA o DESVINCULADA.');
END;

-- 3. Discrepancias de Cobro (UML DiscrepanciaCobro — FR-63, FR-64, RB-23, RB-24, Q-04, Q-09)
CREATE TABLE IF NOT EXISTS discrepancias_cobro (
  id TEXT PRIMARY KEY,
  evento_cobro_id TEXT NOT NULL UNIQUE REFERENCES eventos_cobro(id),
  factura_sugerida_id TEXT REFERENCES facturas(id),
  cliente_sugerido_id TEXT REFERENCES clientes(id),
  tipo TEXT NOT NULL CHECK (
    tipo IN ('REFERENCIA_AMBIGUA', 'PAGO_INFERIOR', 'PAGO_SUPERIOR')
  ),
  -- En PAGO_INFERIOR: saldo pendiente restante (>0). En PAGO_SUPERIOR: exceso abonado (>0).
  -- En REFERENCIA_AMBIGUA: importe total sin asignar (>0).
  importe_diferencia_cents INTEGER NOT NULL CHECK (importe_diferencia_cents > 0),
  divisa TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  fecha_deteccion TEXT NOT NULL,
  resuelta INTEGER NOT NULL DEFAULT 0 CHECK (resuelta IN (0, 1)),
  resolucion_notas TEXT,
  resuelta_por_usuario_id TEXT REFERENCES usuarios(id),
  resuelta_en TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_discrepancias_resuelta_tipo
  ON discrepancias_cobro(resuelta, tipo, fecha_deteccion DESC);
CREATE INDEX IF NOT EXISTS idx_discrepancias_factura
  ON discrepancias_cobro(factura_sugerida_id);

-- 4. Incidencias de Facturación (UML IncidenciaFacturacion — FR-61, FR-83, RB-02, RB-11, RB-20, RB-24)
CREATE TABLE IF NOT EXISTS incidencias_facturacion (
  id TEXT PRIMARY KEY,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  factura_id TEXT REFERENCES facturas(id),
  discrepancia_cobro_id TEXT REFERENCES discrepancias_cobro(id),
  origen TEXT NOT NULL DEFAULT 'MANUAL' CHECK (
    origen IN ('MANUAL', 'DISCREPANCIA_COBRO', 'REBOTE_EMAIL', 'BATCH_ERROR')
  ),
  -- Clave opcional para evitar incidencias duplicadas automáticas desde Observer.
  clave_origen_unica TEXT,
  titulo TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  motivo TEXT NOT NULL,
  fecha_apertura TEXT NOT NULL,
  fecha_revision TEXT,
  prioridad TEXT NOT NULL DEFAULT 'MEDIA' CHECK (
    prioridad IN ('BAJA', 'MEDIA', 'ALTA')
  ),
  estado TEXT NOT NULL DEFAULT 'ABIERTA' CHECK (
    estado IN ('ABIERTA', 'EN_REVISION', 'RESUELTA', 'CERRADA')
  ),
  recordatorios_pausados INTEGER NOT NULL DEFAULT 0 CHECK (recordatorios_pausados IN (0, 1)),
  resolucion TEXT,
  fecha_resolucion TEXT,
  creado_por_usuario_id TEXT REFERENCES usuarios(id),
  asignado_a_usuario_id TEXT REFERENCES usuarios(id),
  resuelto_por_usuario_id TEXT REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_incidencias_clave_origen_activa
  ON incidencias_facturacion(clave_origen_unica)
  WHERE clave_origen_unica IS NOT NULL AND estado IN ('ABIERTA', 'EN_REVISION');

CREATE INDEX IF NOT EXISTS idx_incidencias_cliente_estado
  ON incidencias_facturacion(cliente_id, estado, prioridad);
CREATE INDEX IF NOT EXISTS idx_incidencias_factura_estado
  ON incidencias_facturacion(factura_id, estado);
CREATE INDEX IF NOT EXISTS idx_incidencias_estado_fecha
  ON incidencias_facturacion(estado, prioridad, fecha_apertura DESC);

-- 5. Expedientes de Deuda Incobrable (UML ExpedienteIncobrable — FR-62, RB-07, RB-22, Q-07)
CREATE TABLE IF NOT EXISTS expedientes_incobrables (
  id TEXT PRIMARY KEY,
  factura_id TEXT NOT NULL REFERENCES facturas(id),
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  fecha_solicitud TEXT NOT NULL,
  fecha_declaracion TEXT,
  justificacion TEXT NOT NULL,
  documentacion TEXT,
  -- Importe pendiente congelado en el momento de la solicitud y su equivalente en moneda base (RB-07, NFR-21).
  importe_incobrable_cents INTEGER NOT NULL CHECK (importe_incobrable_cents > 0),
  divisa TEXT NOT NULL,
  importe_moneda_base_cents INTEGER NOT NULL CHECK (importe_moneda_base_cents > 0),
  moneda_base_snapshot TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'APROBADO', 'RECHAZADO')
  ),
  solicitado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  resuelto_por_usuario_id TEXT REFERENCES usuarios(id),
  resuelto_en TEXT,
  comentarios_resolucion TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Como máximo un expediente PENDIENTE o APROBADO por factura simultáneamente.
CREATE UNIQUE INDEX IF NOT EXISTS uq_expediente_incobrable_activo_factura
  ON expedientes_incobrables(factura_id)
  WHERE estado IN ('PENDIENTE', 'APROBADO');

CREATE INDEX IF NOT EXISTS idx_expedientes_incobrables_estado
  ON expedientes_incobrables(estado, fecha_solicitud DESC);
CREATE INDEX IF NOT EXISTS idx_expedientes_incobrables_cliente
  ON expedientes_incobrables(cliente_id, estado);

CREATE TRIGGER IF NOT EXISTS trg_expedientes_incobrables_no_delete
BEFORE DELETE ON expedientes_incobrables
BEGIN
  SELECT RAISE(ABORT, 'FR-62/RB-28: Los expedientes de deuda incobrable no pueden eliminarse físicamente.');
END;
