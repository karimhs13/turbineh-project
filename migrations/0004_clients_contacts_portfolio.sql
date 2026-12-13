-- Migración 0004: Módulo 2 (Clientes, Datos Fiscales, Contactos N:M, Etiquetas, Cartera)
-- y Módulo 1 (Delegaciones Temporales)

CREATE TABLE IF NOT EXISTS clientes (
  id TEXT PRIMARY KEY NOT NULL,
  nombre TEXT NOT NULL,
  sector TEXT NOT NULL,
  ciudad TEXT NOT NULL,
  provincia_estado TEXT,
  pais_comercial TEXT NOT NULL,
  web TEXT,
  notas_comerciales TEXT,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE_VALIDACION' CHECK (
    estado IN (
      'PENDIENTE_VALIDACION',
      'ACTIVO',
      'BAJA_SOLICITADA',
      'INACTIVO',
      'BLOQUEADO'
    )
  ),
  motivo_estado TEXT,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_clientes_estado ON clientes(estado);
CREATE INDEX IF NOT EXISTS idx_clientes_sector ON clientes(sector);
CREATE INDEX IF NOT EXISTS idx_clientes_ubicacion ON clientes(pais_comercial, ciudad);
CREATE INDEX IF NOT EXISTS idx_clientes_nombre ON clientes(nombre);
CREATE INDEX IF NOT EXISTS idx_clientes_updated_at ON clientes(updated_at DESC);

-- Composición 1:1 diferenciada (FR-46, NFR-35). No se impone UNIQUE sobre id_fiscal_normalizado
-- porque RB-19/Q-03 permiten advertir duplicados sin bloqueo absoluto ni fusión automática.
CREATE TABLE IF NOT EXISTS datos_fiscales (
  cliente_id TEXT PRIMARY KEY NOT NULL REFERENCES clientes(id),
  id_fiscal TEXT NOT NULL,
  id_fiscal_normalizado TEXT NOT NULL,
  razon_social TEXT NOT NULL,
  direccion_fiscal TEXT NOT NULL,
  codigo_postal TEXT,
  ciudad_fiscal TEXT NOT NULL,
  pais TEXT NOT NULL,
  divisa TEXT NOT NULL,
  condiciones_pago_dias INTEGER CHECK (
    condiciones_pago_dias IS NULL OR (condiciones_pago_dias >= 0 AND condiciones_pago_dias <= 180)
  ),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_datos_fiscales_id_norm ON datos_fiscales(id_fiscal_normalizado);
CREATE INDEX IF NOT EXISTS idx_datos_fiscales_pais ON datos_fiscales(pais);
CREATE INDEX IF NOT EXISTS idx_datos_fiscales_divisa ON datos_fiscales(divisa);

-- Asignación principal de cartera (Cliente 1 -- 0..1 AsignacionCliente)
CREATE TABLE IF NOT EXISTS asignaciones_clientes (
  cliente_id TEXT PRIMARY KEY NOT NULL REFERENCES clientes(id),
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  asignado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  fecha_asignacion TEXT NOT NULL,
  motivo TEXT
);

CREATE INDEX IF NOT EXISTS idx_asignaciones_usuario ON asignaciones_clientes(usuario_id);

-- Delegación temporal de cartera o cliente concreto (FR-73, RB-29)
-- fecha_inicio y fecha_fin son fechas de negocio UTC (YYYY-MM-DD), rango inclusivo [fecha_inicio, fecha_fin].
CREATE TABLE IF NOT EXISTS delegaciones_temporales (
  id TEXT PRIMARY KEY NOT NULL,
  cedente_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  receptor_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  cliente_id TEXT REFERENCES clientes(id),
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT NOT NULL,
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  motivo TEXT NOT NULL,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  finalizada_en TEXT,
  finalizada_por_usuario_id TEXT REFERENCES usuarios(id),
  motivo_finalizacion TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (cedente_usuario_id <> receptor_usuario_id),
  CHECK (fecha_fin >= fecha_inicio)
);

CREATE INDEX IF NOT EXISTS idx_delegaciones_receptor_activa
  ON delegaciones_temporales(receptor_usuario_id, activa, fecha_inicio, fecha_fin);
CREATE INDEX IF NOT EXISTS idx_delegaciones_cedente_activa
  ON delegaciones_temporales(cedente_usuario_id, activa);
CREATE INDEX IF NOT EXISTS idx_delegaciones_cliente
  ON delegaciones_temporales(cliente_id);

-- Personas de contacto reutilizables entre múltiples empresas (A-10, FR-45)
CREATE TABLE IF NOT EXISTS personas_contacto (
  id TEXT PRIMARY KEY NOT NULL,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  telefono TEXT,
  telefono_valido INTEGER NOT NULL DEFAULT 0 CHECK (telefono_valido IN (0, 1)),
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  fecha_anonimizacion TEXT,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_personas_contacto_activo ON personas_contacto(activo);
CREATE INDEX IF NOT EXISTS idx_personas_contacto_nombre ON personas_contacto(nombre);

-- Vínculo N:M Cliente <-> PersonaContacto con rol, idioma y consentimiento por empresa (FR-45, RB-09)
CREATE TABLE IF NOT EXISTS clientes_contactos (
  id TEXT PRIMARY KEY NOT NULL,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  persona_contacto_id TEXT NOT NULL REFERENCES personas_contacto(id),
  rol TEXT NOT NULL CHECK (
    rol IN ('FACTURACION', 'ADMINISTRACION', 'COMERCIAL', 'TECNICO', 'OTRO')
  ),
  idioma TEXT NOT NULL DEFAULT 'es' CHECK (
    idioma IN ('es', 'en', 'fr', 'de', 'pt', 'it')
  ),
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  consentimiento_whatsapp INTEGER NOT NULL DEFAULT 0 CHECK (consentimiento_whatsapp IN (0, 1)),
  fecha_consentimiento TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (cliente_id, persona_contacto_id)
);

CREATE INDEX IF NOT EXISTS idx_clientes_contactos_cliente
  ON clientes_contactos(cliente_id, activo, rol);
CREATE INDEX IF NOT EXISTS idx_clientes_contactos_persona
  ON clientes_contactos(persona_contacto_id, activo);

-- Etiquetas operativas independientes de estados contables (FR-82, RB-31)
CREATE TABLE IF NOT EXISTS etiquetas_operativas (
  id TEXT PRIMARY KEY NOT NULL,
  nombre TEXT NOT NULL,
  nombre_normalizado TEXT NOT NULL UNIQUE,
  descripcion TEXT,
  color TEXT NOT NULL DEFAULT 'slate' CHECK (
    color IN ('slate', 'blue', 'emerald', 'amber', 'rose', 'violet', 'cyan')
  ),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clientes_etiquetas (
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  etiqueta_id TEXT NOT NULL REFERENCES etiquetas_operativas(id),
  asignada_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (cliente_id, etiqueta_id)
);

CREATE INDEX IF NOT EXISTS idx_clientes_etiquetas_etiqueta ON clientes_etiquetas(etiqueta_id);

-- Preferencias por usuario sobre clientes: favoritos y accesos recientes (FR-04).
-- Se mantiene separada de `clientes` para que marcar favorito o consultar un cliente
-- sea personal por usuario y no incremente `clientes.version` (evitando falsos 409 Conflict).
CREATE TABLE IF NOT EXISTS clientes_preferencias_usuario (
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  favorito INTEGER NOT NULL DEFAULT 0 CHECK (favorito IN (0, 1)),
  ultimo_acceso_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (usuario_id, cliente_id)
);

CREATE INDEX IF NOT EXISTS idx_clientes_pref_favorito
  ON clientes_preferencias_usuario(usuario_id, favorito);
CREATE INDEX IF NOT EXISTS idx_clientes_pref_reciente
  ON clientes_preferencias_usuario(usuario_id, ultimo_acceso_at DESC);
