-- Migración 0006: Módulo 4 (Parte A) — Catálogo de Conceptos, Categorías de Factura,
-- Centros de Coste (Módulo 2), Tasas de Cambio Históricas, Series de Numeración,
-- Presupuestos, Facturas, Líneas (XOR), Configuración del Emisor (base) e Idempotencia.
-- Convenciones: importes en céntimos enteros (INTEGER), porcentajes en puntos básicos (bps, 0..10000),
-- cantidades en centésimas (cantidad_x100), tasas de cambio en micros (escala 1_000_000),
-- fechas contables YYYY-MM-DD, instantes en ISO-8601 UTC.

-- Configuración base del emisor (A-02, NFR-16). Solo lectura en SLICE-05; editable por Superadmin en SLICE-12.
CREATE TABLE IF NOT EXISTS configuracion_emisor (
  id TEXT PRIMARY KEY NOT NULL,
  nombre_empresa TEXT NOT NULL,
  identificacion_fiscal TEXT NOT NULL,
  direccion_fiscal TEXT NOT NULL,
  codigo_postal TEXT,
  ciudad TEXT NOT NULL,
  pais TEXT NOT NULL,
  divisa_base TEXT NOT NULL DEFAULT 'EUR',
  email_contacto TEXT NOT NULL,
  telefono_contacto TEXT,
  plazo_pago_defecto_dias INTEGER NOT NULL DEFAULT 30 CHECK (
    plazo_pago_defecto_dias >= 0 AND plazo_pago_defecto_dias <= 180
  ),
  -- Umbrales de aprobación (FR-49, RB-07, RB-16) en moneda base / puntos básicos.
  umbral_aprobacion_importe_cents INTEGER NOT NULL DEFAULT 500000 CHECK (umbral_aprobacion_importe_cents >= 0),
  umbral_aprobacion_descuento_bps INTEGER NOT NULL DEFAULT 1500 CHECK (
    umbral_aprobacion_descuento_bps >= 0 AND umbral_aprobacion_descuento_bps <= 10000
  ),
  umbral_autoaprobacion_cents INTEGER NOT NULL DEFAULT 50000 CHECK (umbral_autoaprobacion_cents >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Categorías personalizadas de facturas (FR-22, NFR-17).
-- Renombrar o desactivar una categoría nunca modifica `facturas.categoria_nombre_snapshot`.
CREATE TABLE IF NOT EXISTS categorias_factura (
  id TEXT PRIMARY KEY NOT NULL,
  nombre TEXT NOT NULL,
  nombre_normalizado TEXT NOT NULL UNIQUE,
  descripcion TEXT,
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_categorias_factura_activa ON categorias_factura(activa, nombre);

-- Catálogo interno de conceptos reutilizables (FR-57).
CREATE TABLE IF NOT EXISTS conceptos_catalogo (
  id TEXT PRIMARY KEY NOT NULL,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  precio_base_cents INTEGER NOT NULL CHECK (precio_base_cents >= 0),
  divisa TEXT NOT NULL DEFAULT 'EUR',
  impuesto_defecto_bps INTEGER NOT NULL DEFAULT 2100 CHECK (
    impuesto_defecto_bps >= 0 AND impuesto_defecto_bps <= 10000
  ),
  categoria_factura_id TEXT REFERENCES categorias_factura(id),
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conceptos_catalogo_activo ON conceptos_catalogo(activo, nombre);

-- Centros de coste / proyectos por cliente (Módulo 2 UML, FR-23).
CREATE TABLE IF NOT EXISTS centros_coste (
  id TEXT PRIMARY KEY NOT NULL,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  codigo TEXT NOT NULL,
  nombre TEXT NOT NULL,
  nombre_normalizado TEXT NOT NULL,
  descripcion TEXT,
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (cliente_id, codigo),
  UNIQUE (cliente_id, nombre_normalizado)
);

CREATE INDEX IF NOT EXISTS idx_centros_coste_cliente ON centros_coste(cliente_id, activo, nombre);

-- Tasas de cambio históricas (FR-29, FR-30, NFR-21, A-04).
-- `tasa_micros`: 1 unidad de `divisa_origen` equivale a `tasa_micros / 1_000_000` unidades de `divisa_destino`.
-- Registro histórico de solo inserción: nuevas fechas añaden filas sin alterar facturas ya emitidas.
CREATE TABLE IF NOT EXISTS tasas_cambio_historicas (
  id TEXT PRIMARY KEY NOT NULL,
  divisa_origen TEXT NOT NULL,
  divisa_destino TEXT NOT NULL,
  tasa_micros INTEGER NOT NULL CHECK (tasa_micros > 0),
  fecha_registro TEXT NOT NULL,
  fuente TEXT,
  registrado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  CHECK (divisa_origen <> divisa_destino),
  UNIQUE (divisa_origen, divisa_destino, fecha_registro)
);

CREATE INDEX IF NOT EXISTS idx_tasas_cambio_par_fecha
  ON tasas_cambio_historicas(divisa_origen, divisa_destino, fecha_registro DESC, created_at DESC);

-- Series de numeración correlativa sin saltos ni duplicados (FR-51, NFR-34, RB-14).
CREATE TABLE IF NOT EXISTS series_numeracion (
  id TEXT PRIMARY KEY NOT NULL,
  anio INTEGER NOT NULL CHECK (anio >= 2000 AND anio <= 9999),
  tipo_documento TEXT NOT NULL CHECK (
    tipo_documento IN ('FACTURA', 'RECTIFICATIVA', 'PRESUPUESTO')
  ),
  prefijo TEXT NOT NULL,
  ultimo_numero INTEGER NOT NULL DEFAULT 0 CHECK (ultimo_numero >= 0),
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (anio, tipo_documento, prefijo)
);

CREATE INDEX IF NOT EXISTS idx_series_activas
  ON series_numeracion(tipo_documento, anio, activa);

-- Presupuestos convertibles a factura puntual manteniendo el original inalterado (FR-86, RB-34).
CREATE TABLE IF NOT EXISTS presupuestos (
  id TEXT PRIMARY KEY NOT NULL,
  serie_numeracion_id TEXT NOT NULL REFERENCES series_numeracion(id),
  numero_presupuesto TEXT NOT NULL UNIQUE,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  categoria_factura_id TEXT REFERENCES categorias_factura(id),
  centro_coste_id TEXT REFERENCES centros_coste(id),
  fecha_creacion TEXT NOT NULL,
  fecha_validez TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'BORRADOR' CHECK (
    estado IN ('BORRADOR', 'ENVIADO', 'ACEPTADO', 'RECHAZADO', 'CADUCADO')
  ),
  divisa TEXT NOT NULL,
  subtotal_bruto_cents INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_bruto_cents >= 0),
  total_descuento_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_descuento_cents >= 0),
  base_imponible_cents INTEGER NOT NULL DEFAULT 0 CHECK (base_imponible_cents >= 0),
  total_impuestos_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_impuestos_cents >= 0),
  importe_total_cents INTEGER NOT NULL DEFAULT 0 CHECK (importe_total_cents >= 0),
  notas TEXT,
  evidencia_aceptacion TEXT,
  motivo_rechazo TEXT,
  fecha_envio TEXT,
  fecha_resolucion TEXT,
  resuelto_por_usuario_id TEXT REFERENCES usuarios(id),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (fecha_validez >= fecha_creacion)
);

CREATE INDEX IF NOT EXISTS idx_presupuestos_cliente_estado ON presupuestos(cliente_id, estado);
CREATE INDEX IF NOT EXISTS idx_presupuestos_estado_fecha ON presupuestos(estado, fecha_creacion DESC);

-- Facturas (Módulo 4, FR-05, FR-17, FR-22, FR-23, FR-29, FR-30, FR-49, FR-50, FR-51, RB-12, RB-14, RB-15).
CREATE TABLE IF NOT EXISTS facturas (
  id TEXT PRIMARY KEY NOT NULL,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  suscripcion_id TEXT REFERENCES suscripciones(id),
  presupuesto_origen_id TEXT REFERENCES presupuestos(id),
  serie_numeracion_id TEXT REFERENCES series_numeracion(id),
  -- NULL mientras es BORRADOR, PENDIENTE_APROBACION, LISTA_PARA_EMITIR o ANULADA pre-emisión (RB-14).
  numero_factura TEXT,
  tipo TEXT NOT NULL DEFAULT 'PUNTUAL' CHECK (
    tipo IN ('RECURRENTE', 'PUNTUAL', 'MIGRADA')
  ),
  estado TEXT NOT NULL DEFAULT 'BORRADOR' CHECK (
    estado IN (
      'BORRADOR',
      'PENDIENTE_APROBACION',
      'LISTA_PARA_EMITIR',
      'EMITIDA',
      'VENCIDA',
      'PAGADA',
      'ANULADA',
      'RECTIFICADA',
      'INCOBRABLE'
    )
  ),
  estado_entrega TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado_entrega IN ('PENDIENTE', 'ENTREGADA', 'PARCIAL', 'FALLIDA')
  ),
  -- Fechas contables YYYY-MM-DD.
  fecha_emision TEXT,
  fecha_vencimiento TEXT NOT NULL,
  fecha_vencimiento_personalizada INTEGER NOT NULL DEFAULT 0 CHECK (
    fecha_vencimiento_personalizada IN (0, 1)
  ),
  periodo_facturado TEXT,
  -- Referencias vivas (para filtrado) + snapshots inmutables al emitir (NFR-17, RB-12).
  categoria_factura_id TEXT REFERENCES categorias_factura(id),
  categoria_nombre_snapshot TEXT,
  centro_coste_id TEXT REFERENCES centros_coste(id),
  centro_coste_nombre_snapshot TEXT,
  -- Snapshot JSON inmutable de datos fiscales de emisor + receptor congelado al emitir (RB-12, NFR-33).
  datos_fiscales_emision TEXT,
  -- Divisa e importes exactos en céntimos enteros (Invariante #1 / NFR-22).
  divisa TEXT NOT NULL,
  subtotal_bruto_cents INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_bruto_cents >= 0),
  total_descuento_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_descuento_cents >= 0),
  base_imponible_cents INTEGER NOT NULL DEFAULT 0 CHECK (base_imponible_cents >= 0),
  total_impuestos_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_impuestos_cents >= 0),
  importe_total_cents INTEGER NOT NULL DEFAULT 0 CHECK (importe_total_cents >= 0),
  saldo_pendiente_cents INTEGER NOT NULL DEFAULT 0 CHECK (saldo_pendiente_cents >= 0),
  -- Conversión histórica a moneda base congelada al emitir (FR-30, NFR-21, A-04).
  tasa_cambio_historica_id TEXT REFERENCES tasas_cambio_historicas(id),
  tasa_cambio_micros_snapshot INTEGER CHECK (
    tasa_cambio_micros_snapshot IS NULL OR tasa_cambio_micros_snapshot > 0
  ),
  moneda_base_snapshot TEXT,
  importe_total_moneda_base_cents INTEGER CHECK (
    importe_total_moneda_base_cents IS NULL OR importe_total_moneda_base_cents >= 0
  ),
  -- Reservado para SLICE-06 (PDF inmutable en R2).
  ruta_pdf TEXT,
  -- Notas visibles en documento y motivo de bloqueo/anulación/aprobación (FR-50).
  notas TEXT,
  motivo_estado TEXT,
  -- Flujo de aprobación pre-emisión (FR-49, RB-07, RB-16).
  requiere_aprobacion INTEGER NOT NULL DEFAULT 0 CHECK (requiere_aprobacion IN (0, 1)),
  motivos_aprobacion_json TEXT,
  aprobacion_solicitada_por_usuario_id TEXT REFERENCES usuarios(id),
  aprobacion_solicitada_en TEXT,
  aprobacion_motivo_solicitud TEXT,
  aprobado_por_usuario_id TEXT REFERENCES usuarios(id),
  aprobacion_resuelta_en TEXT,
  aprobacion_comentarios TEXT,
  -- Trazabilidad de emisión y creación.
  emitida_en TEXT,
  emitida_por_usuario_id TEXT REFERENCES usuarios(id),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Unicidad estricta de número oficial de factura cuando existe (NFR-34).
CREATE UNIQUE INDEX IF NOT EXISTS uq_facturas_numero_factura
  ON facturas(numero_factura)
  WHERE numero_factura IS NOT NULL;

-- Trazabilidad 1:1 en conversión Presupuesto -> Factura (RB-34).
CREATE UNIQUE INDEX IF NOT EXISTS uq_facturas_presupuesto_origen
  ON facturas(presupuesto_origen_id)
  WHERE presupuesto_origen_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_facturas_cliente_estado ON facturas(cliente_id, estado);
CREATE INDEX IF NOT EXISTS idx_facturas_estado_emision ON facturas(estado, fecha_emision DESC);
CREATE INDEX IF NOT EXISTS idx_facturas_tipo_estado ON facturas(tipo, estado);
CREATE INDEX IF NOT EXISTS idx_facturas_vencimiento ON facturas(estado, fecha_vencimiento);
CREATE INDEX IF NOT EXISTS idx_facturas_categoria ON facturas(categoria_factura_id);
CREATE INDEX IF NOT EXISTS idx_facturas_created_at ON facturas(created_at DESC);

-- Líneas de detalle compartidas por Factura y Presupuesto con invariante XOR del UML.
CREATE TABLE IF NOT EXISTS lineas_factura (
  id TEXT PRIMARY KEY NOT NULL,
  factura_id TEXT REFERENCES facturas(id) ON DELETE CASCADE,
  presupuesto_id TEXT REFERENCES presupuestos(id) ON DELETE CASCADE,
  concepto_catalogo_id TEXT REFERENCES conceptos_catalogo(id),
  orden INTEGER NOT NULL CHECK (orden >= 1),
  descripcion TEXT NOT NULL,
  -- Cantidad con hasta 2 decimales almacenada como entero × 100 (1,50 uds = 150).
  cantidad_x100 INTEGER NOT NULL CHECK (cantidad_x100 > 0),
  precio_unitario_cents INTEGER NOT NULL CHECK (precio_unitario_cents >= 0),
  -- Descuento e impuesto en puntos básicos (0..10000; 2100 = 21,00 %).
  descuento_bps INTEGER NOT NULL DEFAULT 0 CHECK (descuento_bps >= 0 AND descuento_bps <= 10000),
  impuesto_bps INTEGER NOT NULL DEFAULT 2100 CHECK (impuesto_bps >= 0 AND impuesto_bps <= 10000),
  -- Subtotales calculados de forma determinista y almacenados en céntimos enteros.
  importe_bruto_cents INTEGER NOT NULL CHECK (importe_bruto_cents >= 0),
  importe_descuento_cents INTEGER NOT NULL CHECK (importe_descuento_cents >= 0),
  base_imponible_cents INTEGER NOT NULL CHECK (base_imponible_cents >= 0),
  importe_impuesto_cents INTEGER NOT NULL CHECK (importe_impuesto_cents >= 0),
  total_linea_cents INTEGER NOT NULL CHECK (total_linea_cents >= 0),
  created_at TEXT NOT NULL,
  CHECK (
    (factura_id IS NOT NULL AND presupuesto_id IS NULL)
    OR (factura_id IS NULL AND presupuesto_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_lineas_factura_id ON lineas_factura(factura_id, orden);
CREATE INDEX IF NOT EXISTS idx_lineas_presupuesto_id ON lineas_factura(presupuesto_id, orden);

-- Claves de idempotencia HTTP para operaciones críticas (Invariante #8, NFR-24).
CREATE TABLE IF NOT EXISTS idempotency_keys (
  clave TEXT NOT NULL,
  operacion TEXT NOT NULL,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  request_hash TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_body TEXT NOT NULL,
  entidad_id TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (clave, operacion, usuario_id)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_expires ON idempotency_keys(expires_at);

-- === Triggers SQLite de protección legal e inmutabilidad (RB-14, RB-15, NFR-17, NFR-21, NFR-33) ===

CREATE TRIGGER IF NOT EXISTS trg_facturas_no_delete_issued
BEFORE DELETE ON facturas
WHEN OLD.numero_factura IS NOT NULL OR OLD.estado <> 'BORRADOR'
BEGIN
  SELECT RAISE(ABORT, 'RB-14: Prohibida la eliminación física de facturas con número oficial o fuera de BORRADOR.');
END;

CREATE TRIGGER IF NOT EXISTS trg_facturas_immutable_after_issue
BEFORE UPDATE ON facturas
WHEN OLD.numero_factura IS NOT NULL AND (
  NEW.numero_factura IS NOT OLD.numero_factura
  OR NEW.cliente_id <> OLD.cliente_id
  OR NEW.tipo <> OLD.tipo
  OR NEW.datos_fiscales_emision IS NOT OLD.datos_fiscales_emision
  OR NEW.categoria_nombre_snapshot IS NOT OLD.categoria_nombre_snapshot
  OR NEW.centro_coste_nombre_snapshot IS NOT OLD.centro_coste_nombre_snapshot
  OR NEW.divisa <> OLD.divisa
  OR NEW.subtotal_bruto_cents <> OLD.subtotal_bruto_cents
  OR NEW.total_descuento_cents <> OLD.total_descuento_cents
  OR NEW.base_imponible_cents <> OLD.base_imponible_cents
  OR NEW.total_impuestos_cents <> OLD.total_impuestos_cents
  OR NEW.importe_total_cents <> OLD.importe_total_cents
  OR NEW.tasa_cambio_micros_snapshot IS NOT OLD.tasa_cambio_micros_snapshot
  OR NEW.moneda_base_snapshot IS NOT OLD.moneda_base_snapshot
  OR NEW.importe_total_moneda_base_cents IS NOT OLD.importe_total_moneda_base_cents
  OR NEW.fecha_emision IS NOT OLD.fecha_emision
  OR NEW.estado IN ('BORRADOR', 'PENDIENTE_APROBACION', 'LISTA_PARA_EMITIR', 'ANULADA')
)
BEGIN
  SELECT RAISE(ABORT, 'RB-15: Una factura emitida es legalmente inmutable y no puede editarse ni anularse directamente.');
END;

CREATE TRIGGER IF NOT EXISTS trg_lineas_no_update_frozen
BEFORE UPDATE ON lineas_factura
WHEN (
  OLD.factura_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM facturas f
    WHERE f.id = OLD.factura_id
      AND (f.numero_factura IS NOT NULL OR f.estado <> 'BORRADOR')
  )
) OR (
  OLD.presupuesto_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM presupuestos p
    WHERE p.id = OLD.presupuesto_id
      AND p.estado <> 'BORRADOR'
  )
)
BEGIN
  SELECT RAISE(ABORT, 'RB-15/RB-34: No se pueden modificar líneas de un documento fuera de BORRADOR.');
END;

CREATE TRIGGER IF NOT EXISTS trg_lineas_no_delete_frozen
BEFORE DELETE ON lineas_factura
WHEN (
  OLD.factura_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM facturas f
    WHERE f.id = OLD.factura_id
      AND (f.numero_factura IS NOT NULL OR f.estado <> 'BORRADOR')
  )
) OR (
  OLD.presupuesto_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM presupuestos p
    WHERE p.id = OLD.presupuesto_id
      AND p.estado <> 'BORRADOR'
  )
)
BEGIN
  SELECT RAISE(ABORT, 'RB-14/RB-34: No se pueden eliminar líneas de un documento fuera de BORRADOR.');
END;
