# SLICE-12 — Gobierno, Cierre de Periodos, Gestoría, Importación CSV/Migración, RGPD, Backups y API Externa

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-12` (entrega final — cierre del plan de 12 vertical slices) |
| **Título** | Gobierno, Cierre de Periodos Contables, Paquetes para Gestoría, Importación CSV / Facturas Migradas, RGPD, Copias de Seguridad y API Externa |
| **Dependencias previas** | `SLICE-01` .. `SLICE-11` (especialmente `SLICE-02` RBAC/Auditoría, `SLICE-03` Clientes/Contactos N:M, `SLICE-04` Suscripciones, `SLICE-05` Facturación/`IAccountingPeriodGuard`/`configuracion_emisor`, `SLICE-06` PDFs/R2/`SecureDocumentProxy`, `SLICE-08` `TareaBatchTemplate`/Cron/Panel de Salud, `SLICE-09` Conciliación/Incidencias y `SLICE-11` Exportación CSV/PDF) |
| **Módulos UML cubiertos** | **Módulo 2** (`SolicitudAnonimizacion`, `Cliente`, `PersonaContacto`, `ClienteContacto`) y **Módulo 7** (`ConfiguracionEmisor`, `PeriodoContable`, `PaqueteExportacionGestoria`, `CopiaSeguridad`, `TareaBatch`) + integración transversal con **Módulos 1, 3, 4 y 5** |
| **Requisitos funcionales (`FR-*`)** | `FR-14`, `FR-15`, `FR-21`, `FR-36`, `FR-37`, `FR-55`, `FR-60`, `FR-70`, `FR-71`, `FR-76`, `FR-77`, `FR-81`, `FR-90`, `FR-91` |
| **Requisitos no funcionales (`NFR-*`)** | `NFR-04`, `NFR-05`, `NFR-09`, `NFR-10`, `NFR-12`, `NFR-14`, `NFR-15`, `NFR-16`, `NFR-22`, `NFR-24`, `NFR-25`, `NFR-27`, `NFR-29`, `NFR-33`, `NFR-34`, `NFR-43`, `NFR-45`, `NFR-46`, `NFR-48`, `NFR-49`, `NFR-50` |
| **Reglas de negocio (`RB-*`)** | `RB-01`, `RB-06`, `RB-08`, `RB-10`, `RB-12`, `RB-14`, `RB-15`, `RB-18`, `RB-19`, `RB-21`, `RB-26`, `RB-28`, `RB-30`, `RB-33` |
| **Suposiciones y cuestiones (`A-*`, `Q-*`)** | `A-02`, `A-06`, `A-16`, `Q-02`, `Q-03`, `Q-08` |
| **Patrones GoF concretos** | **Singleton** *(acotado al isolate)* (`ConfiguracionEmisorCache`), **Builder** (`PaqueteGestoriaBuilder`), **Template Method** (`CopiaSeguridadBatch`), **Facade** (`GobiernoFacade`) y **Proxy** (`AuthorizationServiceProxy` + `SecureDocumentProxy`) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo

Completar las capacidades de gobierno administrativo, cumplimiento normativo y conectividad externa de **InvoiceH** cerrando la última sección pendiente de la barra lateral (`/configuracion`), sustituyendo el *stub* `AllowAllPeriodsGuard` por la protección real de periodos contables (`D1AccountingPeriodGuard`), activando el bloque real de copias de seguridad en el Panel de Salud (`FR-91`) y entregando documentación operativa concisa (`docs/OPERATIONS.md`).

### 2.2. Alcance exacto (qué entra en SLICE-12)

1. **Configuración Global del Emisor (`ConfiguracionEmisor`) + Caché `Singleton` acotada al isolate (`FR-14`, `FR-21`, `FR-60`, `NFR-16`, `RB-30`, `A-02`):**
   - Extensión de `configuracion_emisor` con `parametros_globales_json` (cadencia global de recordatorios, retención de copias de seguridad en días, retención de informes temporales en horas y bandera de API externa).
   - Consulta para `ADMINISTRADOR+` y edición exclusiva para `SUPERADMINISTRADOR` con concurrencia optimista (`version` → `409 Conflict`).
   - Implementación real del patrón **Singleton acotado al isolate** (`ConfiguracionEmisorCache`) consumido por `GET /api/v1/billing/config`, `GET /api/v1/governance/emitter-config` y las fachadas que leen parámetros globales, con invalidación explícita inmediata al guardar cambios y TTL de seguridad de 60 segundos.
   - Aplicación estricta de `RB-30`: los cambios rigen solo para futuras operaciones y nunca alteran facturas ya emitidas ni condiciones de pago pactadas por cliente (`RB-21`).

2. **Cierre y Reapertura de Periodos Contables (`PeriodoContable`) + `D1AccountingPeriodGuard` (`FR-36`, `RB-08`, `RB-33`):**
   - Creación/gestión de periodos contables `MENSUAL` (`YYYY-MM`) y `TRIMESTRAL` (`YYYY-Q1..Q4`) con historial inmutable de cierres y reaperturas (`periodos_contables_historial`).
   - Cierre administrativo por `ADMINISTRADOR+` (con confirmación explícita e `Idempotency-Key`) que bloquea operaciones económicas cuya fecha contable caiga dentro del rango `[fecha_inicio, fecha_fin]`.
   - Reapertura excepcional exclusiva de `SUPERADMINISTRADOR` con motivo obligatorio y registro inmutable en historial y auditoría (`RB-08`).
   - Sustitución de `AllowAllPeriodsGuard` por `D1AccountingPeriodGuard` en `src/worker/composition.ts`, aplicando el bloqueo de forma transparente en emisión de facturas, emisión de rectificativas, conciliación/reversión de cobros, importación de facturas `MIGRADA` y `FacturacionMensualBatch` (`CODIGO_RESULTADO = 'PERIODO_CERRADO'`).

3. **Paquetes Versionados para Gestoría (`PaqueteExportacionGestoria`) + `PaqueteGestoriaBuilder` (`FR-37`, `FR-77`, `NFR-14`, `NFR-15`, `NFR-25`, `A-06`):**
   - Generación de paquetes `.zip` versionados (`v1`, `v2`, ...) por `PeriodoContable` para la gestoría externa (`ADMINISTRADOR+`), sin crear cuentas de usuario para la gestoría (`A-06`).
   - Implementación real del patrón **Builder** (`PaqueteGestoriaBuilder`) apoyado en un empaquetador ZIP determinista 100 % TypeScript puro (método STORE + CRC-32 IEEE 802.3, sin dependencias nativas ni Node `fs`), almacenado en R2 bajo `gestoria/{periodoId}/v{version}.zip`.
   - Contenido del paquete: `manifest.json` (con SHA-256 por fichero), `facturas.csv` (UTF-8 con BOM), `rectificativas.csv` (UTF-8 con BOM), `cobros.csv` (UTF-8 con BOM) y `resumen_gestoria.pdf` (generado con `pdf-lib`).
   - Descarga privada autenticada y auditada (`GESTORIA_PACKAGE_DOWNLOADED`, `NFR-25`), actualizando el estado del paquete a `DESCARGADO`.

4. **Asistente de Importación CSV de Clientes (`FR-70`, `FR-81`, `NFR-43`, `RB-19`) e Importación Administrativa de Facturas `MIGRADA` (`FR-71`, `RB-26`):**
   - Asistente en 2 etapas para clientes CSV (`preview` con mapeo de columnas + validación fila a fila + detección de duplicados por `idFiscalNormalizado` sin fusión automática `Q-03`/`RB-19`, y `commit` idempotente que importa solo las filas válidas aislando errores sin corromper el lote `NFR-43`).
   - Registro persistente de lotes en `importaciones_lotes` con auditoría completa.
   - Importación administrativa de facturas históricas marcadas como `tipo = 'MIGRADA'`: `serie_numeracion_id = NULL` (no consume serie activa `RB-26`), preserva su número externo original, permite adjuntar el PDF original validado (almacenado inmutable en R2 bajo `invoices/{anio}/MIGRADA/{facturaId}.pdf`), verifica `D1AccountingPeriodGuard` y **jamás** dispara correos, WhatsApp ni recordatorios (`FR-71`, `RB-26`).

5. **RGPD — Flujo Completo de `SolicitudAnonimizacion` (`RB-10`, `RB-28`, `A-16`, `Q-08`, CU-54):**
   - Registro de solicitudes documentadas de supresión (`alcance`: `CONTACTO_EN_CLIENTE`, `CONTACTO_GLOBAL` o `CLIENTE`) con referencia documental obligatoria.
   - Cálculo de impacto previo en tiempo real:
     - Delimitación de vínculos N:M cuando una `PersonaContacto` representa a varias empresas (CU-54).
     - Evaluación de deuda pendiente (`EMITIDA`/`VENCIDA` con `saldo_pendiente_cents > 0`): conservación del mínimo de datos fiscales justificados para el recobro cuando existe deuda pendiente (`datos_minimos_recobro_conservados = 1`), y anonimización completa de datos personales operativos cuando no existe deuda.
     - Detención automática de suscripciones activas si el alcance es `CLIENTE` (sin condonar deuda previa `RB-18`).
   - Confirmación y ejecución exclusiva de `ADMINISTRADOR+` con confirmación explícita e `Idempotency-Key`, preservando el 100 % intactos las facturas emitidas, snapshots fiscales, PDFs en R2, registros de envío y `registros_auditoria` (`RB-10`, `RB-28`, `Q-08`).

6. **Copias de Seguridad (`CopiaSeguridad`, `CopiaSeguridadBatch`) y Verificación de Restauración (`FR-15`, `FR-76`, `FR-91`, `NFR-09`):**
   - `CopiaSeguridadBatch` (patrón **Template Method**) que exporta las tablas operativas de D1 + manifiesto del inventario R2 a JSON estructurado comprimido nativamente con `CompressionStream('gzip')` (V8 isolate) bajo `backups/{fechaUTC}/backup.json.gz`.
   - Excluye explícitamente secretos efímeros (`sesiones`, `password_reset_tokens`, hashes de claves API/contraseñas sensibles innecesarias o con marcador documentado de restauración sintética) y aplica política de retención configurable (`retencionBackupsDias`).
   - Ejecución automática enganchada al ciclo diario de `MantenimientoDiarioBatch` (`0 2 * * *`) con referencia `tarea_batch_id` y ejecución manual / descarga / verificación de restauración (*dry-run* con comprobación de SHA-256, `DecompressionStream('gzip')` y conteo de tablas) exclusiva para `SUPERADMINISTRADOR`.
   - Conexión real del bloque `copiaSeguridad` en `GET /api/v1/system/health-panel` (`FR-91`), sustituyendo el *placeholder* de SLICE-08.

7. **API REST Autenticada para Sistemas Externos (`FR-55`, `FR-90`, `RB-06`, `RB-18`, `NFR-12`) + Documentación Operativa (`NFR-09`, `NFR-10`):**
   - Gestión de claves API externas (`api_clients`) por `SUPERADMINISTRADOR` (almacenadas solo como hash SHA-256 + prefijo visible; el secreto en claro se muestra una única vez al crear la clave y jamás entra en auditoría).
   - Middleware `externalApiAuth` (`Authorization: Bearer <key>` o `X-API-Key: <key>`) con comparación en tiempo constante y validación de `scopes`.
   - Tres endpoints bajo `/api/v1/external/*` que reutilizan estrictamente las reglas de negocio de InvoiceH:
     - `GET /api/v1/external/clients/:clientId/debt` (`debt:read`)
     - `POST /api/v1/external/clients/:clientId/cancellation-requests` (`cancellations:write`, con `Idempotency-Key`)
     - `POST /api/v1/external/events` (`events:write`, con `Idempotency-Key`)
   - Endpoint de especificación resumida `GET /api/v1/external/spec` y documento técnico/guía de usuario `docs/OPERATIONS.md` (despliegue, secretos `.dev.vars`, restauración de backups y uso de la API externa).

### 2.3. Exclusiones explícitas (fuera de alcance)

- **Multi-empresa emisora simultánea:** solo existe un registro activo `id = 'default'` en `configuracion_emisor` (`A-02`); el diseño queda preparado (`NFR-16`) pero no se añade selector multi-tenant.
- **Restauración destructiva en caliente desde el navegador:** por seguridad en un Worker stateless, `verify-restore` valida criptográfica y estructuralmente el `.json.gz` y emite el plan de restauración verificado, mientras que la restauración real sobre D1 se documenta como procedimiento reproducible con Wrangler (`docs/OPERATIONS.md`, `FR-76`, `NFR-09`).
- **Compresión DEFLATE avanzada o cifrado PGP en paquetes ZIP:** se usa ZIP estándar sin compresión (STORE + CRC-32) para garantizar compatibilidad universal y cero dependencias nativas en V8 isolate.
- **Conectores reales de ERP/contabilidad externa o envío automático del paquete a la gestoría por email:** la gestoría no tiene cuenta en InvoiceH (`A-06`) y el paquete se descarga manualmente por un Administrador.
- **Importación CSV de presupuestos, suscripciones o pagos:** la importación CSV de `FR-70` cubre exclusivamente empresas cliente (con datos fiscales y contacto principal opcional); las facturas históricas se importan mediante el formulario/API de facturas `MIGRADA` (`FR-71`).
- **Fusión automática de clientes duplicados en CSV:** estrictamente prohibida (`RB-19`, `Q-03`); el asistente advierte duplicados y permite omitirlos o confirmar alta consciente.

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL: `migrations/0013_governance_periods_gestoria_gdpr_backups.sql`

> **Regla crítica D1/SQLite:** no se modifica ni renombra `tareas_batch`, `documentos` ni `facturas` (evitando ruptura de claves foráneas y triggers existentes). `configuracion_emisor` solo recibe una columna aditiva (`ALTER TABLE ... ADD COLUMN`).

```sql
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
```

### 3.2. Esquema Drizzle

1. Actualizar `src/infrastructure/db/schema/billing.ts`: añadir `parametrosGlobalesJson: text('parametros_globales_json').notNull().default(...)` a `configuracionEmisor`.
2. Crear `src/infrastructure/db/schema/governance.ts` reflejando 1:1 las 7 tablas nuevas (`periodosContables`, `periodosContablesHistorial`, `paquetesExportacionGestoria`, `importacionesLotes`, `solicitudesAnonimizacion`, `copiasSeguridad`, `apiClients`) y reexportarlas desde `src/infrastructure/db/schema/index.ts`.

### 3.3. Reglas de almacenamiento en Cloudflare R2

| Prefijo R2 | Patrón de clave | Contenido | Regla de acceso y ciclo de vida |
|---|---|---|---|
| `gestoria/` | `gestoria/{periodoId}/v{version}.zip` | Paquete ZIP determinista (`manifest.json`, `facturas.csv`, `rectificativas.csv`, `cobros.csv`, `resumen_gestoria.pdf`) | Inmutable una vez generado; descarga solo vía `GET /api/v1/governance/gestoria/packages/:id/download` (`ADMINISTRADOR+`, auditado). |
| `backups/` | `backups/{YYYY-MM-DDTHH-mm-ssZ}_{backupId}/backup.json.gz` | Snapshot JSON lógico comprimido con `CompressionStream('gzip')` | Descarga y verificación solo vía endpoints `/api/v1/governance/backups/:id/*` (`SUPERADMINISTRADOR`, auditado). Limpieza automática de objetos expirados según `retencionBackupsDias` sin borrar el registro en D1. |
| `invoices/` | `invoices/{anio}/MIGRADA/{facturaId}.pdf` | PDF original adjuntado al importar una factura `MIGRADA` (`FR-71`) | Registrado en `documentos` (`tipo_documento = 'FACTURA_PDF'`, `inmutable = 1`) y servido únicamente vía `/api/v1/documents/:id/download` (`SecureDocumentProxy`). |

### 3.4. Datos sintéticos de seed (`seeds/seed.sql`)

Añadir al final de `seeds/seed.sql` (idempotente con `INSERT OR IGNORE`):
- **Periodos contables sintéticos:**
  - `per-2026-09` (`MENSUAL`, `2026-09`, `2026-09-01`..`2026-09-30`, estado `CERRADO` por `user-admin-01`, con su registro en `periodos_contables_historial`, listo para demostrar bloqueo `RB-08` y reapertura por `SUPERADMINISTRADOR`).
  - `per-2026-10` (`MENSUAL`, `2026-10`, `2026-10-01`..`2026-10-31`, estado `ABIERTO`, listo para cerrar y generar paquete de gestoría en vivo).
  - `per-2026-q3` (`TRIMESTRAL`, `2026-Q3`, `2026-07-01`..`2026-09-30`, estado `CERRADO`).
- **Solicitud de anonimización RGPD demo:**
  - `gdpr-demo-01` en estado `SOLICITADA` (alcance `CONTACTO_EN_CLIENTE`, documento de solicitud sintético `RGPD-2026-001`, lista para revisar impacto y ejecutar desde la UI).
- **Cliente de API externa demo:**
  - `apicli-demo-01` (`Portal Clientes Demo`, prefijo `invh_ext_demo`, hash SHA-256 de la clave sintética documentada `invh_ext_demo_turbineh_2026_synthetic_key_001` — marcada explícitamente como clave sintética de laboratorio en `docs/OPERATIONS.md`, scopes `["debt:read","cancellations:write","events:write"]`).
- **No** se precargan objetos R2 binarios en `seed.sql` (coherente con `SLICE-06` y `SLICE-11`); el botón «Generar copia de seguridad ahora» y «Generar paquete de gestoría» crean los objetos reales en el bucket R2 local en 1 clic.

---

## 4. Contratos REST (Hono) y validación (Zod)

### 4.1. Permisos nuevos en `src/domain/security/roles.ts`

| Código de permiso | Rol mínimo | Descripción |
|---|---|---|
| `governance.config.read` | `ADMINISTRADOR` | Consultar configuración global del emisor y estadísticas de caché |
| `governance.config.manage` | `SUPERADMINISTRADOR` | Modificar configuración fiscal y parámetros globales del emisor |
| `periods.read` | `ADMINISTRADOR` | Listar periodos contables y su historial |
| `periods.close` | `ADMINISTRADOR` | Crear y cerrar periodos contables mensuales/trimestrales |
| `periods.reopen` | `SUPERADMINISTRADOR` | Reabrir un periodo contable cerrado con motivo auditado (`RB-08`) |
| `gestoria.manage` | `ADMINISTRADOR` | Generar, listar y descargar paquetes versionados para gestoría (`FR-37`) |
| `imports.clients` | `ADMINISTRADOR` | Previsualizar y confirmar importación CSV de clientes (`FR-70`) |
| `imports.migrated_invoices` | `ADMINISTRADOR` | Importar facturas históricas `MIGRADA` (`FR-71`) |
| `gdpr.request` | `LECTOR` | Crear y consultar solicitudes de anonimización RGPD sobre su cartera (global para `ADMINISTRADOR+`) |
| `gdpr.manage` | `ADMINISTRADOR` | Consultar impacto completo, confirmar/ejecutar y rechazar solicitudes RGPD (`RB-10`) |
| `backups.manage` | `SUPERADMINISTRADOR` | Ejecutar, listar, descargar y verificar restauración de copias de seguridad (`FR-15`, `FR-76`) |
| `api_clients.manage` | `SUPERADMINISTRADOR` | Crear, listar y revocar claves de API externa (`FR-90`) |

### 4.2. Endpoints internos de Gobierno (`/api/v1/governance/*`)

Todos requieren `authSession` y pasan por `AuthorizationServiceProxy`.

| Método | Ruta | Permiso | `Idempotency-Key` | Códigos HTTP |
|---|---|---|---|---|
| `GET` | `/api/v1/governance/emitter-config` | `governance.config.read` | No | `200`, `401`, `403`, `404` |
| `PATCH` | `/api/v1/governance/emitter-config` | `governance.config.manage` | Opcional | `200`, `400`, `401`, `403`, `409` (versión), `422` |
| `GET` | `/api/v1/governance/periods` | `periods.read` | No | `200`, `401`, `403` |
| `POST` | `/api/v1/governance/periods` | `periods.close` | Opcional | `201`, `400`, `401`, `403`, `409` (código duplicado), `422` |
| `GET` | `/api/v1/governance/periods/:id` | `periods.read` | No | `200`, `401`, `403`, `404` |
| `POST` | `/api/v1/governance/periods/:id/close` | `periods.close` | Recomendado | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/governance/periods/:id/reopen` | `periods.reopen` | Opcional | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/governance/gestoria/packages` | `gestoria.manage` | No | `200`, `401`, `403` |
| `POST` | `/api/v1/governance/gestoria/packages` | `gestoria.manage` | Recomendado | `201`, `400`, `401`, `403`, `404`, `422` |
| `GET` | `/api/v1/governance/gestoria/packages/:id/download` | `gestoria.manage` | No | `200` (`application/zip`), `401`, `403`, `404` |
| `GET` | `/api/v1/governance/imports/batches` | `imports.clients` | No | `200`, `401`, `403` |
| `POST` | `/api/v1/governance/imports/clients/preview` | `imports.clients` | No | `200`, `400`, `401`, `403`, `422` |
| `POST` | `/api/v1/governance/imports/clients/commit` | `imports.clients` | Recomendado | `201` / `200` (replay), `400`, `401`, `403`, `422` |
| `POST` | `/api/v1/governance/imports/migrated-invoices` | `imports.migrated_invoices` | Recomendado | `201` / `200` (replay), `400`, `401`, `403`, `404`, `409` (número duplicado), `422` (periodo cerrado / PDF inválido) |
| `GET` | `/api/v1/governance/gdpr/requests` | `gdpr.request` *(cartera si `LECTOR`; global si `ADMINISTRADOR+`)* | No | `200`, `401`, `403` |
| `POST` | `/api/v1/governance/gdpr/requests` | `gdpr.request` *(valida cartera si `LECTOR`)* | No | `201`, `400`, `401`, `403`, `404`, `422` |
| `GET` | `/api/v1/governance/gdpr/requests/:id/impact` | `gdpr.manage` | No | `200`, `401`, `403`, `404` |
| `POST` | `/api/v1/governance/gdpr/requests/:id/execute` | `gdpr.manage` | Recomendado | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/governance/gdpr/requests/:id/reject` | `gdpr.manage` | No | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/governance/backups` | `backups.manage` | No | `200`, `401`, `403` |
| `POST` | `/api/v1/governance/backups/run` | `backups.manage` | Recomendado | `201` / `200` (replay), `401`, `403`, `422` |
| `GET` | `/api/v1/governance/backups/:id/download` | `backups.manage` | No | `200` (`application/gzip`), `401`, `403`, `404`, `422` (expirada) |
| `POST` | `/api/v1/governance/backups/:id/verify-restore` | `backups.manage` | No | `200`, `401`, `403`, `404`, `422` |
| `GET` | `/api/v1/governance/api-clients` | `api_clients.manage` | No | `200`, `401`, `403` |
| `POST` | `/api/v1/governance/api-clients` | `api_clients.manage` | No | `201`, `400`, `401`, `403`, `409` |
| `POST` | `/api/v1/governance/api-clients/:id/revoke` | `api_clients.manage` | No | `200`, `400`, `401`, `403`, `404`, `422` |

### 4.3. Endpoints de API Externa Autenticada (`/api/v1/external/*`)

Autenticados exclusivamente mediante `externalApiAuth` (`Authorization: Bearer <apiKey>` o `X-API-Key: <apiKey>`). Si `parametrosGlobales.apiExternaHabilitada === false`, responden `503 ServiceUnavailableError`.

| Método | Ruta | Scope requerido | `Idempotency-Key` | Códigos HTTP |
|---|---|---|---|---|
| `GET` | `/api/v1/external/spec` | Cualquier clave activa (o sesión `ADMINISTRADOR+`) | No | `200`, `401`, `503` |
| `GET` | `/api/v1/external/clients/:clientId/debt` | `debt:read` | No | `200`, `401`, `403` (scope), `404`, `503` |
| `POST` | `/api/v1/external/clients/:clientId/cancellation-requests` | `cancellations:write` | **Obligatorio** | `200` (replay) / `201`, `400`, `401`, `403`, `404`, `422`, `503` |
| `POST` | `/api/v1/external/events` | `events:write` | **Obligatorio** | `200` (replay) / `201`, `400`, `401`, `403`, `404`, `422`, `503` |

### 4.4. Esquemas Zod compartidos (`src/shared/schemas/governance.ts`)

Todos los mensajes de error en español claro de negocio (`NFR-49`):

- **`ParametrosGlobalesSchema`**:
  - `cadenciaRecordatoriosDias`: array de enteros no vacío (máx 10 elementos, p. ej. `[0, -3, -1, 2]`).
  - `retencionBackupsDias`: entero `1..365` (por defecto `30`).
  - `retencionInformesTemporalesHoras`: entero `1..168` (por defecto `24`).
  - `apiExternaHabilitada`: `boolean`.
- **`UpdateEmitterConfigRequestSchema`**:
  - `version`: entero `>= 1` (concurrencia optimista obligatoria).
  - `nombreEmpresa` (`2..160`), `identificacionFiscal` (`3..40`), `direccionFiscal` (`5..240`), `codigoPostal` (`nullable`, máx `20`), `ciudad` (`2..100`), `pais` (`^[A-Z]{2}$`), `divisaBase` (`^[A-Z]{3}$`), `emailContacto` (`email`), `telefonoContacto` (`nullable`, máx `40`).
  - `plazoPagoDefectoDias` (`0..180`), `umbralAprobacionImporteCents` (`int >= 0`), `umbralAprobacionDescuentoBps` (`int 0..10000`), `umbralAutoaprobacionCents` (`int >= 0`).
  - `parametrosGlobales`: `ParametrosGlobalesSchema`.
- **`CreateAccountingPeriodRequestSchema`**:
  - `tipoPeriodo`: `'MENSUAL' | 'TRIMESTRAL'`.
  - `codigoPeriodo`: regex `/^\d{4}-(0[1-9]|1[0-2])$/` si `MENSUAL`, o `/^\d{4}-Q[1-4]$/` si `TRIMESTRAL` (las fechas `fechaInicio` y `fechaFin` se derivan determinísticamente del `codigoPeriodo`, evitando errores manuales de calendario).
- **`CloseAccountingPeriodRequestSchema`**: `version` (`int >= 1`), `motivo` (`5..400`), `confirmacionExplicita: z.literal(true)`.
- **`ReopenAccountingPeriodRequestSchema`**: `version` (`int >= 1`), `motivo` (`10..500`), `confirmacionExplicita: z.literal(true)`.
- **`GenerateGestoriaPackageRequestSchema`**: `periodoContableId` (`string min 1`), `formato: z.enum(['ZIP_CSV', 'ZIP_COMPLETO']).default('ZIP_COMPLETO')`.
- **`ClientsCsvPreviewRequestSchema`**: `nombreArchivo` (`1..160`), `csvText` (`1..1_048_576` chars), `delimiter: z.enum([',', ';', 'auto']).default('auto')`, `columnMapping` opcional (`Record<string, string>`).
- **`ClientsCsvCommitRequestSchema`**: hereda `ClientsCsvPreviewRequestSchema` + `skipDuplicates: z.boolean().default(true)` + `confirmacionExplicita: z.literal(true)`.
- **`ImportMigratedInvoiceRequestSchema`**:
  - `clienteId`, `numeroFacturaExterno` (`2..60`), `fechaEmision` (`BusinessDate`), `fechaVencimiento` (`BusinessDate`, `>= fechaEmision`), `estado` (`'EMITIDA' | 'VENCIDA' | 'PAGADA' | 'INCOBRABLE'`), `divisa` (`^[A-Z]{3}$`), `categoriaNombre` (`optional`, máx `80`), `notas` (`optional`), `lineas` (array no vacío de `{ descripcion, cantidadX100, precioUnitarioCents, descuentoBps, impuestoBps }`), `pdfBase64` (`optional`, decodificado y validado como `%PDF-` `1 B..5 MiB`), `pdfNombreOriginal` (`optional`).
- **`CreateGdprRequestSchema`**: `alcance` (`'CONTACTO_EN_CLIENTE' | 'CONTACTO_GLOBAL' | 'CLIENTE'`), `clienteId`, `personaContactoId` (`nullable`), `documentoSolicitud` (`3..200`), `motivo` (`10..500`).
- **`ExecuteGdprRequestSchema`**: `version` (`int >= 1`), `comentariosResolucion` (`5..500`), `confirmacionExplicita: z.literal(true)`.
- **`RejectGdprRequestSchema`**: `version` (`int >= 1`), `comentariosResolucion` (`10..500`).
- **`CreateApiClientRequestSchema`**: `nombre` (`3..100`), `descripcion` (`optional`, máx `300`), `scopes` (array no vacío de `'debt:read' | 'cancellations:write' | 'events:write'`).
- **`ExternalCancellationRequestSchema`**: `fechaBajaEfectiva` (`BusinessDate`), `motivo` (`5..400`), `referenciaExterna` (`optional`, máx `120`).
- **`ExternalEventRequestSchema`**: unión discriminada por `tipoEvento`:
  - `'PAYMENT_NOTIFICATION'`: `{ provider: 'BANK_TRANSFER' | 'PAYMENT_GATEWAY', referenciaTransaccion, fechaCobro, importeCents, divisa, referenciaFactura?, concepto?, ibanOrigen? }`
  - `'CLIENT_CANCELLATION_NOTICE'`: `{ clienteId, fechaBajaEfectiva, motivo, referenciaExterna? }`
  - `'BILLING_DISPUTE_NOTICE'`: `{ clienteId, facturaId, motivo, descripcion, prioridad?: 'BAJA' | 'MEDIA' | 'ALTA', pausarRecordatorios?: boolean }`

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Archivos a crear y modificar

| Capa | Archivo | Responsabilidad |
|---|---|---|
| **Dominio** | `src/domain/governance/accounting-period.ts` | Derivación determinista de rangos `YYYY-MM` / `YYYY-Q#`, reglas de transición `ABIERTO ↔ CERRADO` y verificación de pertenencia de `BusinessDate` (`RB-08`). |
| **Dominio** | `src/domain/governance/paquete-gestoria-builder.ts` | Patrón **Builder** (`PaqueteGestoriaBuilder`): valida completitud del paquete, genera CSVs UTF-8 con BOM, calcula totales en céntimos enteros, construye `manifest.json` con SHA-256 por archivo y ensambla el artefacto final. |
| **Dominio** | `src/domain/governance/csv-client-parser.ts` | Parser CSV RFC-4180 determinista (soporta comillas, separador `,` o `;`, autodetect), normalización de cabeceras, validación fila a fila (`NFR-43`) y detección de duplicados intra-archivo por `idFiscalNormalizado` (`RB-19`). |
| **Dominio** | `src/domain/governance/gdpr-rules.ts` | Motor determinista CU-54 (`evaluateGdprImpact`, `buildAnonymizedContactFields`, `buildAnonymizedClientFields`): preserva vínculos ajenos, determina conservación mínima por deuda pendiente y garantiza inmutabilidad de histórico (`RB-10`, `Q-08`). |
| **Dominio** | `src/domain/governance/backup-rules.ts` | Definición de secciones/tablas exportables, sanitización de campos excluidos, cálculo de `expiresAt` y verificación de integridad del manifiesto de restauración (`FR-76`). |
| **Dominio** | `src/domain/security/roles.ts` *(mod.)* | Añadir los 12 permisos de SLICE-12 a `PERMISOS` y asignarlos en la jerarquía inclusiva (`RolLector`, `RolAdministrador`, `RolSuperadministrador`). |
| **Dominio** | `src/domain/security/audit-actions.ts` *(mod.)* | Añadir acciones y entidades auditables de SLICE-12 y añadir `'apikey'`, `'keyhash'`, `'secret'`, `'authorization'` a `SENSITIVE_KEYS` de `sanitizeAuditPayload`. |
| **Infraestructura** | `src/infrastructure/cache/configuracion-emisor-cache.ts` | Patrón **Singleton acotado al isolate** (`ConfiguracionEmisorCache`) con `getInstance()`, `get(loader)`, `invalidate()`, TTL 60 s y contadores `hits`/`misses`. |
| **Infraestructura** | `src/infrastructure/export/zip-archive-builder.ts` | Generador ZIP estándar 100 % TypeScript puro (STORE + CRC-32 IEEE 802.3) compatible con Cloudflare Workers V8 isolate. |
| **Infraestructura** | `src/infrastructure/pdf/gestoria-summary-pdf.ts` | Generador de `resumen_gestoria.pdf` con `pdf-lib` (emisor, periodo, versión, totales facturado/rectificado/cobrado en moneda base y desglose por estado). |
| **Infraestructura** | `src/infrastructure/storage/r2-governance-storage.ts` | Lectura/escritura/borrado (solo backups expirados) en R2 bajo `gestoria/` y `backups/`, incluyendo compresión/descompresión `gzip` nativa (`CompressionStream` / `DecompressionStream`). |
| **Infraestructura** | `src/infrastructure/db/schema/governance.ts` | Esquema Drizzle de las 7 tablas nuevas + actualización de `configuracionEmisor` en `billing.ts`. |
| **Infraestructura** | `src/infrastructure/db/repositories/governance-repository.ts` | Repositorio D1 para configuración del emisor (escritura + lectura), periodos contables, paquetes de gestoría, lotes de importación, solicitudes RGPD, copias de seguridad y `api_clients`. |
| **Infraestructura** | `src/infrastructure/db/d1-accounting-period-guard.ts` | Implementación real de `IAccountingPeriodGuard` sobre `periodos_contables` (`RB-08`). |
| **Aplicación** | `src/application/governance/ports.ts` | Interfaces de puertos de repositorio y almacenamiento para `GobiernoFacade` y `CopiaSeguridadBatch`. |
| **Aplicación** | `src/application/batch/copia-seguridad-batch.ts` | Patrón **Template Method** (`CopiaSeguridadBatch`): esqueleto fijo idempotente de exportación por secciones aisladas, compresión gzip, persistencia R2+D1, retención y auditoría. |
| **Aplicación** | `src/application/facades/gobierno-facade.ts` | Patrón **Facade** (`GobiernoFacade`): orquesta configuración del emisor, periodos, paquetes de gestoría, importación CSV/migradas, RGPD, backups y API externa. |
| **Aplicación** | `src/application/security/authorization-proxy.ts` *(mod.)* | Métodos autorizados y auditados para cada operación de `GobiernoFacade` (incluyendo verificación de cartera para `gdpr.request` de `LECTOR`). |
| **Aplicación** | `src/application/batch/mantenimiento-diario-batch.ts` *(mod.)* | Enganchar gancho opcional `backupRunner` al final del ciclo diario (idéntico a `alertRulesEvaluator` y `tempReportCleaner`), pasando `tareaBatchId = result.tarea.id`. |
| **Aplicación** | `src/application/facades/batch-orchestration-facade.ts` *(mod.)* | Inyectar `latestBackupQuery` en `getSystemHealthPanel()` para devolver el estado real de la última copia de seguridad (`FR-91`). |
| **Worker** | `src/worker/middleware/externalApiAuth.ts` | Middleware de autenticación por clave API (`Bearer` / `X-API-Key`), hash SHA-256 + comparación en tiempo constante, verificación de `apiExternaHabilitada` y scopes. |
| **Worker** | `src/worker/routes/governance.ts` | Rutas `/api/v1/governance/*`. |
| **Worker** | `src/worker/routes/external.ts` | Rutas `/api/v1/external/*`. |
| **Worker** | `src/worker/composition.ts` y `src/worker/app.ts` *(mod.)* | Sustituir `AllowAllPeriodsGuard` por `D1AccountingPeriodGuard`, conectar `ConfiguracionEmisorCache`, `GobiernoFacade`, `CopiaSeguridadBatch` y montar `/api/v1/governance` y `/api/v1/external`. |
| **Documentación** | `docs/OPERATIONS.md` | Guía concisa de despliegue, configuración/secretos (`.dev.vars`), procedimiento de restauración de copias de seguridad y referencia de la API externa (`NFR-09`, `NFR-10`, `FR-76`, `FR-90`). |

### 5.2. Contratos exactos de los Patrones GoF

#### A. Singleton acotado al isolate (`ConfiguracionEmisorCache`)
```ts
export class ConfiguracionEmisorCache {
  private static instance: ConfiguracionEmisorCache | null = null;
  private cached: { value: EmitterConfigRecord; loadedAtMs: number } | null = null;
  private hits = 0;
  private misses = 0;

  private constructor(private readonly ttlMs = 60_000) {}

  static getInstance(): ConfiguracionEmisorCache {
    if (ConfiguracionEmisorCache.instance === null) {
      ConfiguracionEmisorCache.instance = new ConfiguracionEmisorCache();
    }
    return ConfiguracionEmisorCache.instance;
  }

  /** Solo para aislamiento entre tests unitarios/integración. */
  static resetInstanceForTests(): void {
    ConfiguracionEmisorCache.instance = null;
  }

  async get(loader: () => Promise<EmitterConfigRecord | null>, nowMs = Date.now()): Promise<EmitterConfigRecord | null> { /* ... */ }
  invalidate(): void { this.cached = null; }
  getStats(): { hits: number; misses: number; cached: boolean } { /* ... */ }
}
```
- **Regla obligatoria:** cada `PATCH /api/v1/governance/emitter-config` exitoso invoca `ConfiguracionEmisorCache.getInstance().invalidate()` antes de responder `200`, garantizando coherencia inmediata en el isolate.

#### B. Builder (`PaqueteGestoriaBuilder`)
```ts
export interface IPaqueteGestoriaBuilder {
  setPeriodo(periodo: PeriodoContableInfo, version: number): this;
  setEmisor(emisor: EmitterSummary): this;
  withFacturas(facturas: readonly GestoriaFacturaRow[]): this;
  withRectificativas(rectificativas: readonly GestoriaRectificativaRow[]): this;
  withCobros(cobros: readonly GestoriaCobroRow[]): this;
  withResumenPdf(pdfBytes: Uint8Array): this;
  build(generatedAtUtc: string): Promise<BuiltGestoriaPackage>;
}
```
- Valida que `periodo`, `emisor` y los arrays obligatorios estén establecidos antes de construir (`UnprocessableEntityError` si falta alguno).
- Calcula `importeFacturadoBaseCents`, `importeCobradoBaseCents` y conteos usando aritmética entera en céntimos (`src/shared/money.ts`).
- Genera los CSV UTF-8 con BOM (`\uFEFF`), calcula SHA-256 por archivo con Web Crypto API (`crypto.subtle.digest('SHA-256', ...)`), incluye `manifest.json` y empaqueta todo mediante `ZipArchiveBuilder` devolviendo `{ zipBytes, sha256, tamanoBytes, manifiesto, nombreArchivo, totales }`.

#### C. Template Method (`CopiaSeguridadBatch`)
```ts
export abstract class AbstractBackupBatchTemplate {
  /** Método plantilla final (esqueleto invariante). */
  async run(request: BackupRunRequest): Promise<BackupRunResult> {
    const key = this.buildIdempotencyKey(request);
    const existing = await this.findExistingCompleted(key);
    if (existing) return { backup: existing, alreadyCompleted: true };
    const record = await this.initializeRecord(request, key);
    try {
      const sections = this.defineSections();
      const exported = await this.exportSectionsIsolated(sections);
      const payload = this.assembleBackupPayload(record, exported);
      const compressed = await this.compressPayload(payload);
      const persisted = await this.persistArtifactAndComplete(record, compressed, exported);
      await this.applyRetentionPolicy(request);
      await this.publishCompletionAudit(request, persisted);
      return { backup: persisted, alreadyCompleted: false };
    } catch (err) {
      await this.markFailed(record, err);
      throw err;
    }
  }
  protected abstract buildIdempotencyKey(request: BackupRunRequest): string;
  protected abstract defineSections(): readonly BackupSectionSpec[];
  protected abstract exportSection(section: BackupSectionSpec): Promise<unknown[]>;
}
```
- `CopiaSeguridadBatch` hereda de `AbstractBackupBatchTemplate` e implementa la exportación de las tablas operativas de D1 + inventario de objetos en `documentos` (sin copiar tokens de sesión ni contraseñas/hashes de acceso).

### 5.3. Reglas de negocio deterministas críticas

1. **Bloqueo de periodo cerrado (`RB-08`):** una fecha contable `d` (`YYYY-MM-DD`) está bloqueada si existe al menos una fila en `periodos_contables` con `estado = 'CERRADO'` tal que `fecha_inicio <= d AND d <= fecha_fin`. Al reabrir dicho periodo (`estado = 'ABIERTO'`), la fecha vuelve a ser operable (salvo que exista otro periodo cerrado —p. ej. trimestral— que todavía la cubra).
2. **Importación CSV de clientes (`FR-70`, `NFR-43`, `RB-19`):**
   - Columnas soportadas (autodetectadas por alias normalizados sin tildes ni mayúsculas): `nombre`, `sector`, `ciudad`, `paisComercial`, `idFiscal`, `razonSocial`, `direccionFiscal`, `codigoPostal`, `ciudadFiscal`, `paisFiscal`, `divisa`, `condicionesPagoDias`, `contactoNombre`, `contactoEmail`, `contactoTelefono`, `contactoIdioma`.
   - Errores por fila (campos obligatorios vacíos, país ISO-2 inválido, divisa ISO-3 inválida, email de contacto inválido) marcan solo esa fila como `ERROR` con mensaje exacto en español; las filas válidas se importan íntegramente en `commit`.
   - Duplicados por `idFiscalNormalizado`: marcados como `ADVERTENCIA_DUPLICADO` en `preview`; en `commit` con `skipDuplicates: true` pasan a `filas_omitidas`, y con `skipDuplicates: false` se crean como clientes nuevos sin fusionar jamás (`RB-19`, `Q-03`).
3. **Facturas `MIGRADA` (`FR-71`, `RB-26`):**
   - `tipo = 'MIGRADA'`, `serie_numeracion_id = NULL`, `numero_factura = numeroFacturaExterno` (único global en `facturas`).
   - `estado_entrega = 'ENTREGADA'`; no crea `RegistroEnvio` ni encola recordatorios (además, `RecordatoriosPagoBatch` ya excluye facturas `MIGRADA` según `RB-26`).
   - Si `estado = 'PAGADA'`, `saldo_pendiente_cents = 0`; en caso contrario `saldo_pendiente_cents = importe_total_cents`.
4. **RGPD / CU-54 (`RB-10`, `RB-28`, `Q-08`):**
   - `CONTACTO_EN_CLIENTE`: desactiva el vínculo en `clientes_contactos` (`activo = 0`, `consentimiento_whatsapp = 0`). Si la `PersonaContacto` tiene otros vínculos activos en otras empresas (`vinculos_ajenos_preservados > 0`), **no** se anonimiza su ficha global `personas_contacto`. Si no tiene otros vínculos activos, se anonimiza `personas_contacto` (`nombre`, `email`, `telefono = NULL`, `telefono_valido = 0`, `activo = 0`, `fecha_anonimizacion = nowUtc`).
   - `CONTACTO_GLOBAL`: desactiva todos los vínculos en `clientes_contactos` y anonimiza `personas_contacto`.
   - `CLIENTE`:
     - Si tiene suscripciones `ACTIVA` o `SUSPENDIDA` o `PENDIENTE`, las cancela (`CANCELADA`) con motivo `'Baja por solicitud de supresión RGPD'` sin borrar deuda previa (`RB-18`).
     - Calcula `deudaPendienteCents = SUM(saldo_pendiente_cents)` de facturas en `EMITIDA`/`VENCIDA`.
     - Si `deudaPendienteCents === 0`: pasa cliente a `INACTIVO`, anonimiza `clientes.nombre` (`'Cliente Anonimizado #' + shortId`), `notas_comerciales = NULL`, `web = NULL`, anonimiza contactos exclusivos del cliente y preserva `vinculos_ajenos_preservados`.
     - Si `deudaPendienteCents > 0`: marca `datos_minimos_recobro_conservados = 1`, pasa cliente a `BAJA_SOLICITADA`, anonimiza datos no esenciales (`notas_comerciales = NULL`, `web = NULL`) y conserva `razon_social`/`id_fiscal` y el contacto de facturación mínimo justificado para el recobro.
   - En **todos** los casos: `facturas`, `documentos` (PDFs en R2), `registros_envio` y `registros_auditoria` permanecen 100 % inalterados.
5. **API Externa (`FR-55`, `FR-90`):**
   - `POST /api/v1/external/clients/:clientId/cancellation-requests` exige `Idempotency-Key`, pasa el cliente a `BAJA_SOLICITADA`, cancela suscripciones recurrentes activas/pendientes/suspendidas con `fechaBajaEfectiva`, conserva intactas las facturas impagadas y devuelve `{ clientId, clientState, cancelledSubscriptionsCount, pendingDebtMonedaBaseCents, pendingInvoicesCount }`.
   - `POST /api/v1/external/events` exige `Idempotency-Key` y delega en `ConciliacionFacade` (para `PAYMENT_NOTIFICATION`), `OperativaDiariaFacade` (para `CLIENT_CANCELLATION_NOTICE`) o el servicio de incidencias de `ConciliacionFacade` (para `BILLING_DISPUTE_NOTICE`).

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Navegación y rutas

- Activar el último elemento de `src/client/components/Layout.tsx`:
  - `{ label: 'Configuración', to: '/configuracion', permission: 'governance.config.read', icon: ... }` (visible para `ADMINISTRADOR` y `SUPERADMINISTRADOR`; oculto para `LECTOR`).
- Ruta en `src/client/App.tsx`:
  - `/configuracion` → `GovernancePage` (`RequirePermission permission="governance.config.read"`, carga diferida con `lazy()`).
- En la ficha de cliente (`ClientDetailPage`), añadir acción accesible «Solicitar supresión RGPD» para `LECTOR` (su cartera) y `ADMINISTRADOR+` que abre el modal de creación de `SolicitudAnonimizacion` y enlaza con la bandeja RGPD.

### 6.2. Vistas y pestañas de `GovernancePage` (`src/client/features/governance/`)

Interfaz organizada en **6 pestañas** limpias y responsive (escritorio + móvil, `NFR-02`, `NFR-48`):

1. **Emisor y Parámetros** (`EmitterConfigTab.tsx`):
   - Formulario con datos fiscales del emisor, plazo de pago por defecto, umbrales de aprobación/autoaprobación, cadencia de recordatorios, retención de backups e informes y conmutador de API externa.
   - Solo lectura con aviso informativo para `ADMINISTRADOR`; editable con control de versión optimista (`409` sin perder datos, `NFR-49`) y badge de estado de caché `Singleton` para `SUPERADMINISTRADOR`.
2. **Periodos Contables y Gestoría** (`PeriodsGestoriaTab.tsx`):
   - Tabla de periodos mensuales y trimestrales con badges (`ABIERTO` verde, `CERRADO` rojo), historial desplegable de cierres/reaperturas y botones:
     - «Crear periodo» (`ADMINISTRADOR+`)
     - «Cerrar periodo» con modal de confirmación explícita y motivo (`ADMINISTRADOR+`)
     - «Reabrir periodo» con modal de confirmación explícita y motivo >= 10 caracteres (visible solo para `SUPERADMINISTRADOR`)
     - «Generar paquete gestoría (vN)» (`ADMINISTRADOR+`) y listado de paquetes versionados con botón «Descargar ZIP» y resumen de totales.
3. **Importación CSV y Migración** (`ImportsTab.tsx`):
   - **Asistente CSV de clientes:** selector de archivo `.csv` o pegado de texto, mapeo de columnas interactivo, tabla de vista previa fila a fila con badges `Válida` / `Duplicado` / `Error` y motivo por fila, opción «Omitir duplicados» y botón de confirmación explícita «Importar N clientes válidos» (`FR-70`, `FR-81`, `NFR-43`).
   - **Importar factura histórica (`MIGRADA`):** formulario para cliente, número externo, fechas, estado, líneas y subida opcional del PDF original, con aviso claro de que no consume serie ni envía avisos (`FR-71`, `RB-26`).
   - Historial paginado de lotes de importación.
4. **RGPD / Anonimización** (`GdprTab.tsx`):
   - Listado de `SolicitudAnonimizacion` con filtros por estado, botón «Nueva solicitud documentada» y panel de **Análisis de Impacto** antes de confirmar (muestra deuda pendiente, vínculos ajenos preservados, suscripciones que se detendrán y campos exactos a anonimizar).
   - Acciones «Confirmar y ejecutar anonimización» (modal de confirmación explícita irreversible, `FR-42`) y «Rechazar» (`ADMINISTRADOR+`).
5. **Copias de Seguridad** (`BackupsTab.tsx` — visible solo si `hasPermission('backups.manage')`):
   - Listado de copias de seguridad con origen (`CRON`/`MANUAL`), estado, tamaño, tablas/registros y fecha de expiración.
   - Botones «Generar copia ahora», «Descargar `.json.gz`» y «Verificar integridad / Dry-run de restauración» (muestra modal con verificación SHA-256, conteo por tabla y pasos reproducibles de restauración).
6. **API Externa** (`ApiClientsTab.tsx` — visible solo si `hasPermission('api_clients.manage')`):
   - Listado de claves activas/revocadas (mostrando solo prefijo, scopes y último uso).
   - Modal «Generar clave API» que muestra el token en claro **una única vez** con botón copiar y advertencia de seguridad.
   - Botón «Revocar clave» con confirmación explícita y panel de referencia rápida de los 3 endpoints `/api/v1/external/*`.

### 6.3. Actualización del Panel de Salud (`HealthPage.tsx`)

- Sustituir el estado estático de «Sin copias registradas todavía — habilitado en SLICE-12» por la tarjeta real conectada a `copiaSeguridad` devuelto por `GET /api/v1/system/health-panel`, mostrando fecha de última copia, estado, tamaño y enlace directo a `/configuracion` (para `SUPERADMINISTRADOR`).

### 6.4. Estados obligatorios en todas las vistas

- **Carga:** `TableSkeleton` / `Spinner` y botones deshabilitados con texto «Procesando...» durante mutaciones (`NFR-24`).
- **Vacío:** mensajes claros con llamada a la acción contextual.
- **Error de validación / `409 Conflict` / `422`:** banners inline por campo y resumen sin limpiar los datos introducidos por el usuario (`NFR-49`).
- **Confirmación explícita:** obligatoria en cerrar periodo, reabrir periodo, confirmar lote CSV, ejecutar anonimización RGPD y revocar clave API (`FR-42`, `FR-81`).

---

## 7. Definition of Done (DoD)

- [ ] Migración `migrations/0013_governance_periods_gestoria_gdpr_backups.sql` aplicada limpiamente con `npm run db:migrate:local` y seed actualizado ejecutable con `npm run db:seed:local`.
- [ ] Esquema Drizzle actualizado (`billing.ts`, `governance.ts`, `index.ts`) 100 % alineado con la migración `0013`.
- [ ] Todas las invariantes de `AGENTS.md` cumplidas: céntimos enteros, UTC ISO-8601, inmutabilidad legal, sin borrados físicos de auditoría/facturas/PDFs, RBAC centralizado, descargas privadas en R2, concurrencia optimista (`409`), idempotencia y 100 % compatibilidad V8 isolate (cero dependencias Node nativas).
- [ ] **Singleton** (`ConfiguracionEmisorCache`) operativo con invalidación explícita al actualizar `ConfiguracionEmisor` y respetando `RB-30`.
- [ ] **PeriodoContable** y **`D1AccountingPeriodGuard`** conectados en `src/worker/composition.ts`: cerrar un periodo bloquea (`422`) emisión de facturas, rectificativas, conciliaciones, facturas `MIGRADA` y batch mensual; reabrirlo (solo `SUPERADMINISTRADOR`) desbloquea con auditoría inmutable.
- [ ] **Builder** (`PaqueteGestoriaBuilder`) + `ZipArchiveBuilder` generan archivos `.zip` válidos y descargables en R2 (`gestoria/{periodoId}/v{version}.zip`) con `manifest.json`, CSVs UTF-8 BOM y `resumen_gestoria.pdf` (`pdf-lib`), auditando cada descarga.
- [ ] Asistente CSV de clientes (`preview` + `commit`) valida fila a fila aislando errores (`NFR-43`) y detecta duplicados sin fusionar (`RB-19`); importación de facturas `MIGRADA` no consume serie ni dispara envíos (`RB-26`).
- [ ] Flujo RGPD (`SolicitudAnonimizacion`) implementa CU-54 (`CONTACTO_EN_CLIENTE` preservando vínculos ajenos, `CLIENTE` con conservación mínima si hay deuda pendiente y anonimización completa si no la hay, preservando siempre facturas, PDFs y auditoría).
- [ ] **Template Method** (`CopiaSeguridadBatch`) genera backups `.json.gz` en R2 (vía Cron diario y disparo manual `SUPERADMINISTRADOR`), aplica retención, permite verificación/dry-run de restauración y actualiza el Panel de Salud (`FR-91`).
- [ ] API externa `/api/v1/external/*` autenticada con claves hasheadas (`api_clients`), scopes e `Idempotency-Key` obligatorio en escritura, sin saltarse reglas de negocio (`RB-06`, `RB-18`, `RB-08`).
- [ ] Interfaz `/configuracion` activa en la barra lateral (eliminando el último «Próx.»), responsive y diferenciada por rol, más documentación operativa en `docs/OPERATIONS.md`.
- [ ] `npm run typecheck`, `npm test` (unitarios + integración Workers/D1/R2) y `npm run build` pasan al 100 % con **cero regresiones** en `SLICE-01`..`SLICE-11`.

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio (`tests/domain/governance.test.ts`)

1. **Caché `Singleton` (`ConfiguracionEmisorCache`):**
   - Primera lectura llama al loader (`misses = 1`); segunda lectura dentro del TTL devuelve caché sin llamar al loader (`hits = 1`).
   - Tras `invalidate()`, la siguiente lectura recarga desde el loader (`misses = 2`).
   - Tras expirar el TTL (reloj simulado `+61s`), recarga automáticamente.
2. **Periodos contables (`accounting-period.ts`):**
   - Derivación exacta de fechas para `2026-02` (28 días), `2028-02` (año bisiesto, 29 días), `2026-Q1` (`01-01`..`03-31`), `2026-Q4` (`10-01`..`12-31`).
   - Rechazo de códigos malformados (`2026-13`, `2026-Q5`, `2026-00`).
   - Inclusión exacta en bordes (`fecha_inicio`, fecha intermedia, `fecha_fin`) y exclusión en `fecha_inicio - 1 día` y `fecha_fin + 1 día`.
3. **`PaqueteGestoriaBuilder` + `ZipArchiveBuilder`:**
   - Error controlado si se llama `build()` sin periodo o sin emisor.
   - Totales calculados al céntimo entero coinciden exactamente con la suma de facturas y cobros.
   - CSVs incluyen BOM UTF-8 (`\uFEFF`) y escapan correctamente tildes, comillas y saltos de línea (`NFR-15`).
   - El binario ZIP generado comienza por firma `PK\x03\x04` y contiene `End of Central Directory` `PK\x05\x06` con los 5 ficheros esperados y checksums SHA-256 válidos en `manifest.json`.
4. **Parser CSV de clientes (`csv-client-parser.ts`):**
   - Autodetección de separador `,` y `;`, campos entrecomillados con comas internas y cabeceras en español/inglés.
   - Aislamiento por fila (`NFR-43`): un lote con 3 filas válidas, 1 con NIF vacío y 1 con email inválido devuelve exactamente 3 válidas y 2 errores detallados con número de fila.
   - Detección de duplicado intra-archivo por `idFiscalNormalizado` (ignorando guiones/espacios/mayúsculas).
5. **Reglas RGPD CU-54 (`gdpr-rules.ts`):**
   - `CONTACTO_EN_CLIENTE` con 2 empresas vinculadas → marca `anonymizeGlobalContact = false` y `vinculosAjenosPreservados = 1`.
   - `CONTACTO_EN_CLIENTE` con 1 única empresa → marca `anonymizeGlobalContact = true` y genera email sintético `.invalid`.
   - `CLIENTE` con deuda `12550` céntimos → `datosMinimosRecobroConservados = true` (preserva NIF y razón social).
   - `CLIENTE` con deuda `0` → `datosMinimosRecobroConservados = false` (anonimiza ficha operativa completa).
6. **Sanitización de auditoría (`sanitizeAuditPayload`):**
   - Verifica que `apiKey`, `keyHash`, `secret` y `authorization` (anidados o en raíz) se eliminan recursivamente.

### 8.2. Tests de integración Workers/D1/R2 (`tests/integration/governance.test.ts`)

1. **Configuración del Emisor + `Singleton` (`FR-14`, `FR-21`, `RB-30`):**
   - `LECTOR` recibe `403` en `GET` y `PATCH /api/v1/governance/emitter-config`.
   - `ADMINISTRADOR` puede `GET` (`200`), pero recibe `403` en `PATCH`.
   - `SUPERADMINISTRADOR` actualiza datos fiscales y parámetros globales (`200`), invalida caché y la siguiente lectura devuelve los nuevos valores; un `PATCH` con `version` obsoleta devuelve `409 Conflict`.
   - Facturas ya emitidas conservan intacto su `datos_fiscales_emision` (`RB-30`).
2. **Periodos Contables + `D1AccountingPeriodGuard` (`FR-36`, `RB-08`):**
   - `ADMINISTRADOR` crea y cierra un periodo mensual (`2026-10`).
   - Intentar emitir una factura, emitir una rectificativa, conciliar un cobro o importar una factura `MIGRADA` con fecha en `2026-10` devuelve `422` con `rule: 'PERIODO_CERRADO'`.
   - `ADMINISTRADOR` intentando reabrir el periodo recibe `403`.
   - `SUPERADMINISTRADOR` reabre el periodo con motivo auditado (`200`), se registra en `periodos_contables_historial` y auditoría, y emitir una factura en `2026-10` vuelve a tener éxito.
3. **Paquetes de Gestoría en R2 (`FR-37`, `FR-77`, `NFR-25`):**
   - `ADMINISTRADOR` genera `v1` y luego `v2` para un periodo (`201`), verificando incremento automático de versión y almacenamiento en R2 bajo `gestoria/{periodoId}/v{version}.zip`.
   - Descarga autenticada devuelve `200`, `Content-Type: application/zip`, actualiza estado a `DESCARGADO` y registra `GESTORIA_PACKAGE_DOWNLOADED` en `registros_auditoria`.
   - `LECTOR` recibe `403`.
4. **Importación CSV de clientes y Facturas `MIGRADA` (`FR-70`, `FR-71`, `NFR-43`, `RB-19`, `RB-26`):**
   - `preview` + `commit` con CSV mixto (filas válidas + fila errónea + NIF duplicado existente) crea solo los válidos, omite duplicado y fila errónea, registra `importaciones_lotes` y respeta `Idempotency-Key` en reenvío (`200` + `Idempotency-Replayed: true`).
   - Importación de factura `MIGRADA` con PDF válido: crea factura con `tipo = 'MIGRADA'`, `serie_numeracion_id = NULL`, **no incrementa `series_numeracion.ultimo_numero`**, **no crea `registros_envio`**, almacena el PDF inmutable en R2 y permite descargarlo vía `/api/v1/documents/:id/download`.
   - Reintentar con mismo número externo devuelve `409`; adjuntar archivo no-PDF devuelve `422`.
5. **RGPD / Anonimización (`RB-10`, `RB-28`, `Q-08`):**
   - Caso contacto multi-empresa (`CONTACTO_EN_CLIENTE`): desactiva vínculo solo en empresa A y mantiene intacta la `PersonaContacto` en empresa B.
   - Caso cliente con deuda pendiente (`CLIENTE`): detiene suscripción activa, conserva datos mínimos fiscales para recobro (`datos_minimos_recobro_conservados = 1`) y mantiene intactas sus facturas, PDFs en R2 y auditoría.
   - Caso cliente sin deuda (`CLIENTE`): anonimiza ficha comercial y contacto exclusivo manteniendo intactos los documentos legales y `registros_auditoria`.
   - `LECTOR` puede crear solicitud sobre su cartera (`201`), recibe `403` en cliente fuera de cartera y recibe `403` al intentar ejecutarla.
6. **Copias de Seguridad y Panel de Salud (`FR-15`, `FR-76`, `FR-91`):**
   - `ADMINISTRADOR` recibe `403` en `/api/v1/governance/backups/*`.
   - `SUPERADMINISTRADOR` ejecuta copia manual (`201`), descarga el `.json.gz` (`200`), ejecuta `verify-restore` (`200` con `checksumValid: true` y conteo de tablas/registros) y verifica que `GET /api/v1/system/health-panel` reporta `copiaSeguridad.disponible === true` con la última copia real.
   - Ejecución con misma clave de idempotencia no duplica el backup (`200`, `alreadyCompleted: true`).
7. **API Externa Autenticada (`/api/v1/external/*`, `FR-55`, `FR-90`):**
   - Sin clave o con clave inválida/revocada → `401`.
   - Clave sin scope adecuado (p. ej. solo `debt:read` llamando a `cancellation-requests`) → `403`.
   - `GET /api/v1/external/clients/:id/debt` devuelve deuda exacta al céntimo en moneda base y listado de facturas pendientes.
   - `POST /api/v1/external/clients/:id/cancellation-requests` sin `Idempotency-Key` → `400`; con `Idempotency-Key` → detiene suscripción activa, pasa cliente a `BAJA_SOLICITADA` y conserva deuda previa intacta (`RB-06`, `RB-18`); reenvío con misma clave devuelve replay `200`.
   - `POST /api/v1/external/events` (`PAYMENT_NOTIFICATION`) concilia automáticamente una factura con coincidencia exacta pasando por `ConciliacionFacade` (sin saltarse `D1AccountingPeriodGuard` ni auditoría).

### 8.3. Guion breve de verificación manual en local (`npm run dev`)

1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Iniciar sesión como **Superadministrador** (`superadmin@turbineh.com`), comprobar que **Configuración** aparece activa en el menú lateral y abrir `/configuracion`.
3. **Emisor:** modificar el teléfono de contacto del emisor, guardar y verificar que el aviso de éxito se muestra y los nuevos datos persisten al recargar.
4. **Periodos y Gestoría:** intentar emitir una factura con fecha en `2026-09` (periodo cerrado del seed) y comprobar el bloqueo `RB-08`; reabrir `2026-09` con motivo desde `/configuracion`, volver a cerrar `2026-10`, generar un paquete de gestoría `v1` y descargar el `.zip` comprobando `manifest.json`, los 3 CSV y `resumen_gestoria.pdf`.
5. **Importación CSV y Migradas:** subir/pegar un CSV con 2 clientes válidos y 1 fila con error, revisar el preview fila a fila, confirmar la importación y verificar los clientes creados; importar una factura `MIGRADA` con PDF y comprobar que su número externo no alteró la serie activa ni generó envíos en `/comunicaciones`.
6. **RGPD:** abrir la solicitud `gdpr-demo-01` en la pestaña RGPD, inspeccionar el análisis de impacto, ejecutar la anonimización y verificar que el cliente/contacto quedó anonimizado mientras sus facturas y registros en `/auditoria` permanecen intactos.
7. **Backups y Salud:** generar una copia de seguridad manual, pulsar «Verificar integridad / Dry-run», descargar el `.json.gz` y visitar `/` (Estado del Sistema) para confirmar que la tarjeta de copia de seguridad muestra la ejecución reciente.
8. **API Externa:** crear una clave API en la pestaña correspondiente, copiar el token mostrado una sola vez, consultar `GET /api/v1/external/clients/<id>/debt` con `Authorization: Bearer <token>` y revocar la clave comprobando que la siguiente petición devuelve `401`.
