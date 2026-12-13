-- Migración 0007: Módulo 4 (Parte B) + Módulo 2 (DocumentoAdjunto)
-- Catálogo privado de documentos en R2 (PDFs legales inmutables + adjuntos)
-- y Facturas Rectificativas / Notas de Crédito con sus líneas y triggers de inmutabilidad.
-- Convenciones: importes en céntimos enteros (INTEGER), porcentajes en puntos básicos (bps, 0..10000),
-- cantidades en centésimas (cantidad_x100), tasas en micros (1_000_000), fechas YYYY-MM-DD, instantes UTC ISO-8601.

-- Catálogo unificado de documentos almacenados en Cloudflare R2 (FR-08, FR-77, FR-85, FR-86, Q-06, NFR-37).
-- Todo acceso pasa por /api/v1/documents/:id/download a través de SecureDocumentProxy.
CREATE TABLE IF NOT EXISTS documentos (
  id TEXT PRIMARY KEY NOT NULL,
  tipo_documento TEXT NOT NULL CHECK (
    tipo_documento IN (
      'FACTURA_PDF',
      'RECTIFICATIVA_PDF',
      'ADJUNTO_CLIENTE',
      'ADJUNTO_FACTURA',
      'EVIDENCIA_PRESUPUESTO'
    )
  ),
  entidad_tipo TEXT NOT NULL CHECK (
    entidad_tipo IN ('CLIENTE', 'FACTURA', 'RECTIFICATIVA', 'PRESUPUESTO')
  ),
  entidad_id TEXT NOT NULL,
  -- Cliente propietario desnormalizado para verificación O(1) de cartera/delegación en SecureDocumentProxy.
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  nombre_original TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  tamano_bytes INTEGER NOT NULL CHECK (tamano_bytes > 0 AND tamano_bytes <= 5242880),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  r2_key TEXT NOT NULL UNIQUE,
  -- 1 = documento legal inmutable (FACTURA_PDF, RECTIFICATIVA_PDF): jamás editable ni eliminable.
  inmutable INTEGER NOT NULL DEFAULT 0 CHECK (inmutable IN (0, 1)),
  subido_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_documentos_entidad ON documentos(entidad_tipo, entidad_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documentos_cliente ON documentos(cliente_id, tipo_documento);
CREATE UNIQUE INDEX IF NOT EXISTS uq_documentos_pdf_legal_por_entidad
  ON documentos(tipo_documento, entidad_id)
  WHERE tipo_documento IN ('FACTURA_PDF', 'RECTIFICATIVA_PDF');

-- Facturas Rectificativas / Notas de Crédito (Módulo 4 UML, FR-87, RB-07, RB-14, RB-15, RB-22).
CREATE TABLE IF NOT EXISTS facturas_rectificativas (
  id TEXT PRIMARY KEY NOT NULL,
  factura_original_id TEXT NOT NULL REFERENCES facturas(id),
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  serie_numeracion_id TEXT REFERENCES series_numeracion(id),
  -- NULL mientras está en PENDIENTE_APROBACION o RECHAZADA (no consume serie, RB-14).
  numero_rectificativa TEXT,
  tipo_rectificacion TEXT NOT NULL CHECK (tipo_rectificacion IN ('TOTAL', 'PARCIAL')),
  estado TEXT NOT NULL DEFAULT 'PENDIENTE_APROBACION' CHECK (
    estado IN ('PENDIENTE_APROBACION', 'EMITIDA', 'RECHAZADA')
  ),
  -- Fecha contable YYYY-MM-DD (NULL hasta emisión).
  fecha_emision TEXT,
  motivo TEXT NOT NULL,
  -- Snapshot JSON congelado de emisor + receptor (heredado de la factura original al emitir).
  datos_fiscales_emision TEXT,
  -- Divisa e importes positivos en céntimos enteros que representan el importe abonado/rectificado.
  divisa TEXT NOT NULL,
  subtotal_bruto_cents INTEGER NOT NULL CHECK (subtotal_bruto_cents > 0),
  total_descuento_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_descuento_cents >= 0),
  base_imponible_cents INTEGER NOT NULL CHECK (base_imponible_cents > 0),
  total_impuestos_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_impuestos_cents >= 0),
  importe_rectificacion_cents INTEGER NOT NULL CHECK (importe_rectificacion_cents > 0),
  -- Conversión histórica heredada de la factura original (NFR-21).
  tasa_cambio_micros_snapshot INTEGER CHECK (
    tasa_cambio_micros_snapshot IS NULL OR tasa_cambio_micros_snapshot > 0
  ),
  moneda_base_snapshot TEXT,
  importe_moneda_base_cents INTEGER CHECK (
    importe_moneda_base_cents IS NULL OR importe_moneda_base_cents > 0
  ),
  -- Impacto contable sobre la factura original congelado en el momento de emisión (FR-87).
  saldo_factura_antes_cents INTEGER CHECK (
    saldo_factura_antes_cents IS NULL OR saldo_factura_antes_cents >= 0
  ),
  saldo_factura_despues_cents INTEGER CHECK (
    saldo_factura_despues_cents IS NULL OR saldo_factura_despues_cents >= 0
  ),
  saldo_favor_cliente_cents INTEGER NOT NULL DEFAULT 0 CHECK (saldo_favor_cliente_cents >= 0),
  -- Ruta R2 del PDF inmutable de la rectificativa (invoices/{anio}/{serie}/{id}.pdf).
  ruta_pdf TEXT,
  -- Flujo de autorización administrativa (FR-87, RB-07).
  solicitado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  solicitado_en TEXT NOT NULL,
  resuelto_por_usuario_id TEXT REFERENCES usuarios(id),
  resuelto_en TEXT,
  comentarios_resolucion TEXT,
  emitida_en TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_rectificativas_numero
  ON facturas_rectificativas(numero_rectificativa)
  WHERE numero_rectificativa IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rectificativas_factura ON facturas_rectificativas(factura_original_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rectificativas_cliente_estado ON facturas_rectificativas(cliente_id, estado);
CREATE INDEX IF NOT EXISTS idx_rectificativas_estado_fecha ON facturas_rectificativas(estado, created_at DESC);

-- Líneas de detalle de cada factura rectificativa (mismas convenciones que lineas_factura).
CREATE TABLE IF NOT EXISTS lineas_rectificativa (
  id TEXT PRIMARY KEY NOT NULL,
  rectificativa_id TEXT NOT NULL REFERENCES facturas_rectificativas(id) ON DELETE CASCADE,
  orden INTEGER NOT NULL CHECK (orden >= 1),
  descripcion TEXT NOT NULL,
  cantidad_x100 INTEGER NOT NULL CHECK (cantidad_x100 > 0),
  precio_unitario_cents INTEGER NOT NULL CHECK (precio_unitario_cents >= 0),
  descuento_bps INTEGER NOT NULL DEFAULT 0 CHECK (descuento_bps >= 0 AND descuento_bps <= 10000),
  impuesto_bps INTEGER NOT NULL DEFAULT 2100 CHECK (impuesto_bps >= 0 AND impuesto_bps <= 10000),
  importe_bruto_cents INTEGER NOT NULL CHECK (importe_bruto_cents >= 0),
  importe_descuento_cents INTEGER NOT NULL CHECK (importe_descuento_cents >= 0),
  base_imponible_cents INTEGER NOT NULL CHECK (base_imponible_cents >= 0),
  importe_impuesto_cents INTEGER NOT NULL CHECK (importe_impuesto_cents >= 0),
  total_linea_cents INTEGER NOT NULL CHECK (total_linea_cents >= 0),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lineas_rectificativa_id ON lineas_rectificativa(rectificativa_id, orden);

-- === Triggers SQLite de inmutabilidad documental y contable (Q-06, NFR-37, RB-14, RB-15) ===

CREATE TRIGGER IF NOT EXISTS trg_facturas_pdf_immutable
BEFORE UPDATE ON facturas
WHEN OLD.ruta_pdf IS NOT NULL AND NEW.ruta_pdf IS NOT OLD.ruta_pdf
BEGIN
  SELECT RAISE(ABORT, 'Q-06/NFR-37: El PDF legal de una factura emitida es inmutable y no puede sobrescribirse ni eliminarse.');
END;

CREATE TRIGGER IF NOT EXISTS trg_documentos_no_delete_immutable
BEFORE DELETE ON documentos
WHEN OLD.inmutable = 1
BEGIN
  SELECT RAISE(ABORT, 'Q-06/NFR-37: Prohibida la eliminación física de documentos legales inmutables.');
END;

CREATE TRIGGER IF NOT EXISTS trg_documentos_no_update_immutable
BEFORE UPDATE ON documentos
WHEN OLD.inmutable = 1
BEGIN
  SELECT RAISE(ABORT, 'Q-06/NFR-37: Prohibida la modificación de metadatos de documentos legales inmutables.');
END;

CREATE TRIGGER IF NOT EXISTS trg_rectificativas_no_delete_issued
BEFORE DELETE ON facturas_rectificativas
WHEN OLD.numero_rectificativa IS NOT NULL OR OLD.estado <> 'PENDIENTE_APROBACION'
BEGIN
  SELECT RAISE(ABORT, 'RB-14: Prohibida la eliminación física de facturas rectificativas emitidas o resueltas.');
END;

CREATE TRIGGER IF NOT EXISTS trg_rectificativas_immutable_after_issue
BEFORE UPDATE ON facturas_rectificativas
WHEN OLD.numero_rectificativa IS NOT NULL AND (
  NEW.numero_rectificativa IS NOT OLD.numero_rectificativa
  OR NEW.factura_original_id <> OLD.factura_original_id
  OR NEW.cliente_id <> OLD.cliente_id
  OR NEW.tipo_rectificacion <> OLD.tipo_rectificacion
  OR NEW.estado <> OLD.estado
  OR NEW.fecha_emision IS NOT OLD.fecha_emision
  OR NEW.motivo <> OLD.motivo
  OR NEW.datos_fiscales_emision IS NOT OLD.datos_fiscales_emision
  OR NEW.divisa <> OLD.divisa
  OR NEW.subtotal_bruto_cents <> OLD.subtotal_bruto_cents
  OR NEW.total_descuento_cents <> OLD.total_descuento_cents
  OR NEW.base_imponible_cents <> OLD.base_imponible_cents
  OR NEW.total_impuestos_cents <> OLD.total_impuestos_cents
  OR NEW.importe_rectificacion_cents <> OLD.importe_rectificacion_cents
  OR (OLD.ruta_pdf IS NOT NULL AND NEW.ruta_pdf IS NOT OLD.ruta_pdf)
)
BEGIN
  SELECT RAISE(ABORT, 'RB-15/Q-06: Una factura rectificativa emitida es legalmente inmutable.');
END;

CREATE TRIGGER IF NOT EXISTS trg_lineas_rectificativa_no_modify_frozen
BEFORE UPDATE ON lineas_rectificativa
WHEN EXISTS (
  SELECT 1 FROM facturas_rectificativas r
  WHERE r.id = OLD.rectificativa_id
    AND (r.numero_rectificativa IS NOT NULL OR r.estado <> 'PENDIENTE_APROBACION')
)
BEGIN
  SELECT RAISE(ABORT, 'RB-15: No se pueden modificar líneas de una factura rectificativa ya emitida o resuelta.');
END;

CREATE TRIGGER IF NOT EXISTS trg_lineas_rectificativa_no_delete_frozen
BEFORE DELETE ON lineas_rectificativa
WHEN EXISTS (
  SELECT 1 FROM facturas_rectificativas r
  WHERE r.id = OLD.rectificativa_id
    AND (r.numero_rectificativa IS NOT NULL OR r.estado <> 'PENDIENTE_APROBACION')
)
BEGIN
  SELECT RAISE(ABORT, 'RB-14: No se pueden eliminar líneas de una factura rectificativa ya emitida o resuelta.');
END;
