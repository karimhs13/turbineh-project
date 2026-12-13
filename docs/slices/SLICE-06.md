# SLICE-06 — PDFs Inmutables en R2, Descarga Segura y Facturas Rectificativas

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-06` — PDFs Inmutables en R2, Descarga Segura y Facturas Rectificativas |
| **Dependencias previas** | `SLICE-01` (Cloudflare Workers, D1, R2 `STORAGE`, `R2_PREFIXES`, `money.ts` en céntimos enteros y puntos básicos, `datetime.ts` en UTC), `SLICE-02` (autenticación `@turbineh.com`, sesiones `HttpOnly`, RBAC jerárquico, `AuthorizationServiceProxy`, `DomainEventBus` + `AuditoriaObserver`), `SLICE-03` (`clientes`, `datos_fiscales`, `asignaciones_clientes`, `delegaciones_temporales`, `clientScopeCondition()`), `SLICE-04` (regla anti-autoaprobación `RB-07`) y `SLICE-05` (`facturas`, `lineas_factura`, `series_numeracion` con serie `RECTIFICATIVA` ya sembrada, `presupuestos`, `configuracion_emisor`, `idempotency_keys`, `FacturaState` con `EmitidaState`/`VencidaState`/`PagadaState`/`RectificadaState`, `FacturacionFacade`, `evaluateEmissionReadiness()`, `FiscalEmissionSnapshot`) |
| **Módulos UML cubiertos** | **Módulo 4 — Facturación y Documentos Contables (Parte B)** (`Factura.generarPDF()`, `Factura.rutaPDF`, `FacturaRectificativa`, `TipoRectificacion`, `SerieNumeracion` para rectificativas) + **Módulo 2** (`DocumentoAdjunto` en composición con `Cliente`, `Factura` y evidencia adjunta en `Presupuesto`) + **Módulo 1** (extensión de `PERMISOS`, `Rol`, `SecureDocumentProxy` y `RegistroAuditoria`) |
| **Requisitos y reglas trazados** | `FR-08` *(generación y almacenamiento de facturas en PDF con datos fiscales, desglose de IVA, numeración secuencial e imagen corporativa de TurbineH)*, `FR-20` *(tests automatizados de lógica económica, permisos y cambios de estado)*, `FR-31`, `FR-32`, `FR-50` *(estado `RECTIFICADA`)*, `FR-51` *(numeración correlativa sin saltos ni duplicados para rectificativas)*, `FR-58` *(vista previa PDF previa a la emisión junto con bloqueos y advertencias fiscales)*, `FR-74` *(concurrencia optimista)*, `FR-75` *(auditoría inmutable)*, `FR-77` *(descarga privada sin URLs públicas ni adivinables verificando permisos y cartera)*, `FR-85` *(adjuntos en fichas de clientes y facturas restringiendo formatos y tamaños máximos)*, `FR-86` *(evidencia adjunta opcional en presupuestos manteniendo compatibilidad con evidencia textual)*, `FR-87` *(facturas rectificativas / notas de crédito vinculadas a la factura original previa autorización administrativa, recalculando el saldo pendiente del cliente)*, `NFR-01`, `NFR-02`, `NFR-04`, `NFR-05`, `NFR-08`, `NFR-14` *(PDF compatible con visualizadores estándar)*, `NFR-21`, `NFR-22` *(precisión exacta al céntimo entre BD y PDF)*, `NFR-24` *(idempotencia y deshabilitación de botones)*, `NFR-27`, `NFR-28`, `NFR-33`, `NFR-34`, `NFR-37` *(inmutabilidad visual del PDF histórico frente a cambios futuros)*, `NFR-45`, `NFR-46`, `NFR-48`, `NFR-49`, `NFR-50`, `RB-01`, `RB-04`, `RB-07` *(anti-autoaprobación en rectificativas)*, `RB-08` *(guarda de periodo abierto `IAccountingPeriodGuard`)*, `RB-12`, `RB-14`, `RB-15` *(corrección de factura emitida exclusivamente mediante rectificativa)*, `RB-22` *(distinción contable entre `PAGADA`, `RECTIFICADA` e `INCOBRABLE`)*, `RB-28`, `Q-06` *(conservación visual inmutable del PDF histórico)*, `A-07` |
| **Patrones GoF en este slice** | **Proxy** (`SecureDocumentProxy` sobre `IDocumentStorageService` / `R2DocumentStorageService` para centralizar control de acceso por rol/cartera/delegación y auditoría en todas las descargas, subidas y eliminaciones de R2, sin URLs públicas), integrado con **Facade** (`FacturacionFacade` extendida para generación/persistencia de PDF al emitir, vista previa PDF y ciclo completo de `FacturaRectificativa`), **State** (`Factura.marcarRectificada()` en `EmitidaState`/`VencidaState`/`PagadaState` → `RectificadaState`) y **Observer** (`DomainEventBus` + `AuditoriaObserver`) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Completar el **ciclo documental legal** del Módulo 4 de **InvoiceH** (hito demostrable «Tras Slice 6» de `docs/SLICES.md`):
1. Generar PDFs legales estándar e inmutables con `pdf-lib` (100 % compatible con Cloudflare Workers V8 isolate) al emitir una factura o una rectificativa, persistirlos en Cloudflare R2 bajo `invoices/{anio}/{serie}/{documentoId}.pdf` y congelar su huella `SHA-256` y ruta.
2. Proteger el 100 % de las descargas y gestiones de archivos de R2 tras **`SecureDocumentProxy`** (`/api/v1/documents/:id/download`), eliminando cualquier URL pública o predecible (`FR-77`), e incorporar gestión segura de **`DocumentoAdjunto`** para clientes, facturas y presupuestos con validación estricta de formato (*magic bytes* + whitelist MIME) y tamaño (`FR-85`).
3. Completar `FR-58` ofreciendo **vista previa PDF al vuelo** antes de emitir una factura (sin consumir serie ni escribir en R2), junto con la evaluación de advertencias y bloqueos fiscales.
4. Implementar el ciclo completo de **`FacturaRectificativa`** (`TOTAL` y `PARCIAL`) vinculada a una factura emitida (`EMITIDA`, `VENCIDA` o `PAGADA`), con autorización administrativa obligatoria (`FR-87`), regla anti-autoaprobación (`RB-07`), numeración correlativa atómica en la serie `RECTIFICATIVA` (`REC-{anio}-{000001}`), generación de PDF inmutable de abono y recálculo exacto al céntimo del saldo pendiente y transición a `RECTIFICADA` cuando se rectifica el 100 % (`RB-15`, `RB-22`).

### 2.2. Qué entra exactamente en `SLICE-06`
1. **Dependencia compatible con V8 isolate:**
   - Instalación de `pdf-lib` en `package.json` (`npm install pdf-lib`). Prohibido añadir binarios nativos, `canvas`, `sharp`, `puppeteer` o módulos Node de sistema de archivos.
2. **Persistencia D1 y esquema Drizzle (migración `0007`):**
   - Migración `migrations/0007_documents_credit_notes.sql` y esquema `src/infrastructure/db/schema/documents.ts` (re-exportado en `src/infrastructure/db/schema/index.ts`) con las tablas:
     - `documentos`: catálogo unificado de documentos privados en R2 (cubre tanto PDFs legales inmutables de `FACTURA_PDF` y `RECTIFICATIVA_PDF` como `DocumentoAdjunto` de `CLIENTE`, `FACTURA` y `PRESUPUESTO`), con `id` UUID opaco, `tipo_documento`, `entidad_tipo`, `entidad_id`, `cliente_id`, `nombre_original`, `mime_type`, `tamano_bytes`, `sha256`, `r2_key` (`UNIQUE`), `inmutable` (`0 | 1`), `subido_por_usuario_id` y `created_at`.
     - `facturas_rectificativas`: entidad `FacturaRectificativa` del UML con estado de flujo (`PENDIENTE_APROBACION`, `EMITIDA`, `RECHAZADA`), `tipo_rectificacion` (`TOTAL | PARCIAL`), `factura_original_id`, `cliente_id`, `serie_numeracion_id`, `numero_rectificativa` (NULL hasta emisión), `fecha_emision` (NULL hasta emisión), `motivo`, snapshot fiscal congelado, importes en céntimos enteros (`base_imponible_cents`, `total_impuestos_cents`, `importe_rectificacion_cents`), conversión a moneda base heredada de la factura original, `saldo_factura_antes_cents`, `saldo_factura_despues_cents`, `saldo_favor_cliente_cents`, `ruta_pdf`, trazabilidad de solicitud/aprobación/rechazo y `version` optimista.
     - `lineas_rectificativa`: desglose de líneas de cada `FacturaRectificativa` (mismas convenciones al céntimo: `cantidad_x100`, `precio_unitario_cents`, `descuento_bps`, `impuesto_bps`, subtotales enteros).
   - **Triggers SQLite de inmutabilidad en D1:**
     - `trg_facturas_pdf_immutable`: impide sobrescribir o borrar `facturas.ruta_pdf` una vez establecido (`Q-06`, `NFR-37`).
     - `trg_documentos_no_delete_immutable`: impide `DELETE` sobre filas de `documentos` con `inmutable = 1`.
     - `trg_documentos_no_update_immutable`: impide `UPDATE` sobre filas de `documentos` con `inmutable = 1`.
     - `trg_rectificativas_no_delete_issued`: impide `DELETE` físico de rectificativas con `numero_rectificativa IS NOT NULL` o `estado <> 'PENDIENTE_APROBACION'` (`RB-14`).
     - `trg_rectificativas_immutable_after_issue`: impide alterar campos legales o regresión de estado tras pasar a `EMITIDA` (solo permite fijar `ruta_pdf` una única vez cuando era `NULL`, protegiéndolo si ya no es `NULL`).
     - `trg_lineas_rectificativa_no_modify_frozen` y `trg_lineas_rectificativa_no_delete_frozen`: bloquean `UPDATE`/`DELETE` de líneas cuando la rectificativa ya no está en `PENDIENTE_APROBACION`.
   - Actualización idempotente de `seeds/seed.sql` (`schema_version = '0007'`): añade 1 solicitud de rectificativa parcial en estado `PENDIENTE_APROBACION` sobre la factura emitida `FAC-2026-000001` (creada por `lector@turbineh.com`, lista para demostración de aprobación y emisión en vivo por `admin@turbineh.com`).
3. **Generación de PDFs con `pdf-lib` (`src/infrastructure/pdf/`):**
   - `InvoicePdfGenerator`: genera el PDF A4 estándar de una `Factura` (tanto versión legal definitiva como borrador con marca de agua diagonal `BORRADOR — SIN VALIDEZ LEGAL` para `FR-58`), con cabecera corporativa vectorial **TurbineH / InvoiceH** (`FR-08`), bloque emisor y receptor desde `datosFiscalesEmision`, número oficial, fechas contables, categoría y centro de coste snapshot, tabla de líneas con soporte multipágina automático, cuadro de desglose agrupado por tipo de IVA (`impuestoBps`), totales exactos al céntimo en divisa original + referencia informativa en moneda base cuando es multidivisa, y pie legal con versión de plantilla (`v1`).
   - `CreditNotePdfGenerator`: genera el PDF A4 estándar de una `FacturaRectificativa`, claramente rotulado **`FACTURA RECTIFICATIVA / NOTA DE CRÉDITO`**, indicando tipo (`TOTAL` / `PARCIAL`), número correlativo (`REC-YYYY-NNNNNN`), referencia obligatoria a la factura original (`numeroFactura` y `fechaEmision`), motivo legal, líneas e importes con signo negativo de abono (`-X,XX €`), desglose de IVA en negativo y resumen de saldo pendiente actualizado.
   - Integración en `FacturacionFacade.emitInvoice()`: tras la transacción atómica en D1, genera y persiste inmediatamente el PDF inmutable en R2, registra la fila `FACTURA_PDF` en `documentos` y fija `facturas.ruta_pdf`. Además, materialización perezosa única (*lazy seal once*) para las 2 facturas emitidas del seed previo (`ruta_pdf IS NULL`), garantizando que una vez sellado el PDF nunca se regenera (`Q-06`, `NFR-37`).
4. **Almacenamiento privado R2, `SecureDocumentProxy` y `DocumentoAdjunto` (`FR-77`, `FR-85`, `FR-86`):**
   - `R2DocumentStorageService` (`src/infrastructure/storage/r2-document-storage.ts`) + `SecureDocumentProxy` (`src/application/documents/secure-document-proxy.ts`):
     - Descarga autenticada `GET /api/v1/documents/:id/download` (con `?disposition=inline|attachment`), validando rol, cartera y delegaciones vigentes antes de leer de R2 y auditando `DOCUMENT_DOWNLOADED`.
     - Subida y listado de adjuntos para clientes (`/api/v1/clients/:id/attachments`), facturas (`/api/v1/invoices/:id/attachments`) y presupuestos (`/api/v1/quotes/:id/attachments`), más borrado controlado (`DELETE /api/v1/documents/:id`, prohibido si `inmutable = 1`).
     - Validador puro de seguridad de archivos (`src/domain/documents/attachment-policy.ts`): whitelist MIME (`application/pdf`, `image/png`, `image/jpeg`, `image/webp`, `text/plain`, `text/csv`), verificación estricta de *magic bytes* en servidor, saneamiento de nombre de archivo, tamaño `1 B .. 5 MiB (5.242.880 B)` y tope de `20` adjuntos por entidad.
5. **Facturas Rectificativas (`FR-87`, `RB-07`, `RB-15`, `RB-22`):**
   - Reglas puras de dominio (`src/domain/billing/credit-note-rules.ts`): cálculo exacto al céntimo de rectificativa `TOTAL` (remanente no rectificado) y `PARCIAL` (a partir de líneas explícitas), validación de tope `importeRectificacionCents <= importeRectificableRestanteCents`, recálculo de `saldoPendienteCents` y `saldoAFavorClienteCents`, determinación de transición a `RECTIFICADA` (solo cuando el acumulado rectificado alcanza el 100 % del total original) y regla anti-autoaprobación `RB-07`.
   - Endpoints REST protegidos por `AuthorizationServiceProxy`:
     - `GET /api/v1/credit-notes` (listado paginado y filtrable por estado/cliente/factura).
     - `GET /api/v1/invoices/:id/credit-notes` (rectificativas vinculadas a una factura).
     - `POST /api/v1/invoices/:id/credit-notes` (solicitar rectificativa `TOTAL` o `PARCIAL` → `PENDIENTE_APROBACION`).
     - `GET /api/v1/credit-notes/:id` (detalle completo incluyendo líneas, PDF y trazabilidad).
     - `POST /api/v1/credit-notes/:id/approve-and-emit` (con `Idempotency-Key`; exclusivo `ADMINISTRADOR`+ con `RB-07`; numera en serie `RECTIFICATIVA`, actualiza saldo/estado de la factura original, genera y persiste PDF inmutable en R2).
     - `POST /api/v1/credit-notes/:id/reject` (exclusivo `ADMINISTRADOR`+ con motivo obligatorio).
6. **Interfaz React + Tailwind CSS responsive:**
   - En `InvoiceDetailPage` (`/facturacion/:id`):
     - Botón **«Descargar PDF»** y **«Ver PDF»** (inline) para facturas emitidas (pasando por `/api/v1/documents/:pdfDocumentId/download`), y **«Vista previa PDF (borrador)»** para facturas pre-emisión (`/api/v1/invoices/:id/preview-pdf`).
     - Tarjeta de **Facturas rectificativas / Notas de crédito** con resumen de importe rectificado, saldo pendiente actualizado, crédito a favor del cliente (si aplica), botón **«Solicitar rectificativa»** (modal con modo `TOTAL` / `PARCIAL`, vista previa en vivo del saldo resultante y motivo) y acciones de **«Aprobar y emitir»** / **«Rechazar»** (con aviso visual `RB-07` si el solicitante intenta autoaprobar por encima del umbral).
     - Tarjeta de **Documentos adjuntos** (subida drag-and-drop / selector con validación inmediata de tamaño y formato, listado, descarga segura y eliminación de adjuntos no inmutables).
   - En `EmissionModal` (`InvoiceModals.tsx`): enlace/botón integrado **«Abrir vista previa PDF (borrador)»** junto a los bloqueos y advertencias fiscales (`FR-58`).
   - En `ClientDetailPage` (`/clientes/:id`): tarjeta **Documentos adjuntos** con subida, descarga segura y borrado de adjuntos del cliente (`FR-85`).
   - En `QuoteDetailPage` (`/facturacion/presupuestos/:id`): tarjeta **Evidencias y documentos adjuntos** para subir y descargar evidencia documental del presupuesto (`FR-86`).
   - Nueva pestaña/vista `/facturacion/rectificativas` accesible desde `BillingSubNav` con listado paginado, filtro por estado (`PENDIENTE_APROBACION`, `EMITIDA`, `RECHAZADA`), enlace a la factura original, descarga directa del PDF de rectificativa y resolución rápida para `ADMINISTRADOR`+.

### 2.3. Qué queda explícitamente FUERA de `SLICE-06`
- **NO** implementar envío de facturas por correo electrónico ni WhatsApp, `CalendarioLaboral`, `PlantillaNotificacion`, `RegistroEnvio` ni `IntentoEnvio` (corresponde a `SLICE-07`). Las facturas y rectificativas emitidas siguen sin disparar envíos externos (`estadoEntrega = 'PENDIENTE'`).
- **NO** implementar `TareaBatchTemplate`, `FacturacionMensualBatch` ni Cron en `scheduled()` (corresponde a `SLICE-08`).
- **NO** implementar `EventoCobro`, `ConciliacionPago`, `DiscrepanciaCobro`, `IncidenciaFacturacion` ni `ExpedienteIncobrable` (corresponde a `SLICE-09`). Aunque una rectificativa sobre factura `PAGADA` informa `saldoAFavorClienteCents`, el reembolso bancario o compensación de pagos pertenece a `SLICE-09`.
- **NO** implementar la bandeja transversal `SolicitudAprobacion` ni el patrón `Command` genérico (`SLICE-10`). En `SLICE-06`, `FacturaRectificativa` gestiona su propio estado `PENDIENTE_APROBACION` → `EMITIDA` / `RECHAZADA` con `RB-07` (análogo a `Factura` en `SLICE-05`, listo para integrarse en la bandeja de `SLICE-10`).
- **NO** implementar exportación masiva CSV/PDF de informes ni limpieza de `tmp/reports/` (`SLICE-11`).
- **NO** implementar edición de `ConfiguracionEmisor`, cierre de `PeriodoContable`, paquetes de gestoría (`gestoria/*.zip`), importación de facturas `MIGRADA` ni anonimización RGPD (`SLICE-12`).
- **NO** exponer URLs públicas de R2 ni endpoints sin autenticación para descargar ningún PDF o adjunto (`FR-77`, Invariante #6).
- **NO** romper ni degradar el comportamiento ni los tests existentes de `SLICE-01`..`SLICE-05`.

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0007_documents_credit_notes.sql`)

> **Nota sobre numeración:** el repositorio contiene `0001_init_system.sql` hasta `0006_billing_core.sql`, por lo que esta migración debe nombrarse exactamente `migrations/0007_documents_credit_notes.sql`.

```sql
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
```

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/documents.ts`)
- Crear `src/infrastructure/db/schema/documents.ts` definiendo `documentos`, `facturasRectificativas` y `lineasRectificativa` con sus `sqliteTable`, FKs y tipos inferidos (`DocumentoRow`, `NewDocumentoRow`, `FacturaRectificativaRow`, `NewFacturaRectificativaRow`, `LineaRectificativaRow`, `NewLineaRectificativaRow`).
- Re-exportar `export * from './documents';` en `src/infrastructure/db/schema/index.ts`.

### 3.3. Reglas exactas de almacenamiento en Cloudflare R2 (`env.STORAGE`)
Usar obligatoriamente `R2_PREFIXES` (`src/infrastructure/storage/prefixes.ts`):

| Tipo de documento | Clave canónica en R2 | `inmutable` | `Content-Type` | Política |
|---|---|---|---|---|
| `FACTURA_PDF` | `invoices/{anio}/{prefijoSerie}/{facturaId}.pdf` | `1` | `application/pdf` | Se escribe una sola vez al emitir (o en sellado único para facturas seed legacy con `ruta_pdf IS NULL`). Nunca se sobrescribe ni borra (`Q-06`, `NFR-37`). |
| `RECTIFICATIVA_PDF` | `invoices/{anio}/{prefijoSerie}/{rectificativaId}.pdf` | `1` | `application/pdf` | Se escribe una sola vez al aprobar y emitir la rectificativa. Nunca se sobrescribe ni borra (`Q-06`, `NFR-37`). |
| `ADJUNTO_CLIENTE` | `attachments/clients/{clienteId}/{uuid}_{nombreSaneado}` | `0` | MIME validado | Subido y borrable por usuarios con permiso sobre ese cliente. |
| `ADJUNTO_FACTURA` | `attachments/invoices/{facturaId}/{uuid}_{nombreSaneado}` | `0` | MIME validado | Subido y borrable por usuarios con permiso sobre el cliente de la factura (se permite adjuntar justificantes aunque la factura esté emitida; nunca afecta al PDF legal). |
| `EVIDENCIA_PRESUPUESTO` | `attachments/quotes/{presupuestoId}/{uuid}_{nombreSaneado}` | `0` | MIME validado | Evidencia documental adjunta de presupuesto (`FR-86`). |

> **Regla de saneamiento de `nombreSaneado`:** convertir a minúsculas, normalizar acentos (NFD sin diacríticos), reemplazar cualquier carácter fuera de `[a-z0-9._-]` por `_`, colapsar guiones bajos consecutivos, eliminar prefijos `.` o `/` (anti path-traversal), y limitar a máximo `80` caracteres conservando la extensión.

### 3.4. Actualización de `seeds/seed.sql`
- Actualizar `schema_version` a `'0007'`.
- Insertar con `INSERT OR IGNORE` 1 solicitud de rectificativa parcial en `PENDIENTE_APROBACION` sobre la factura emitida `FAC-2026-000001` (ID `70000000-0000-4000-8000-000000000001`, cliente `20000000-0000-4000-8000-000000000001`, solicitada por `lector@turbineh.com` — ID `10000000-0000-4000-8000-000000000003`) por un importe parcial de `30000` céntimos base + `6300` céntimos IVA (21 %) = `36300` céntimos (`363,00 €`), con motivo `'Ajuste comercial acordado por retraso en la entrega del módulo de auditoría'` y su línea correspondiente en `lineas_rectificativa`.
- **Importante:** no incluir binarios PDF ni adjuntos en el repositorio Git (`NFR-27`); los PDFs de las 2 facturas emitidas del seed se materializan y sellan en R2 automáticamente en la primera descarga (una sola vez) o al emitir nuevas facturas en vivo.

---

## 4. Contratos REST (Hono) y validación (Zod)

### 4.1. Nuevos permisos RBAC y acciones de auditoría

Añadir en `src/domain/security/roles.ts` (`PERMISOS`):
- `DOCUMENTS_READ: 'documents.read'` — `RolLector`+ (acotado a su cartera y delegaciones vigentes; `ADMINISTRADOR`+ alcance global).
- `DOCUMENTS_UPLOAD: 'documents.upload'` — `RolLector`+ (sobre clientes/facturas/presupuestos de su cartera y delegaciones vigentes; `ADMINISTRADOR`+ alcance global).
- `DOCUMENTS_DELETE: 'documents.delete'` — `RolLector`+ (solo adjuntos no inmutables de su cartera y delegaciones vigentes; `ADMINISTRADOR`+ alcance global sobre adjuntos no inmutables; **nadie** puede borrar `inmutable = 1`).
- `CREDIT_NOTES_READ: 'credit_notes.read'` — `RolLector`+ (cartera propia + delegaciones vigentes).
- `CREDIT_NOTES_READ_ALL: 'credit_notes.read_all'` — `RolAdministrador`+ (alcance global).
- `CREDIT_NOTES_REQUEST: 'credit_notes.request'` — `RolLector`+ (cartera propia + delegaciones vigentes).
- `CREDIT_NOTES_APPROVE: 'credit_notes.approve'` — `RolAdministrador`+ (con regla anti-autoaprobación `RB-07`).

Añadir en `src/domain/security/audit-actions.ts`:
- `AUDIT_ACTIONS`:
  - `INVOICE_PDF_GENERATED: 'INVOICE_PDF_GENERATED'`
  - `CREDIT_NOTE_PDF_GENERATED: 'CREDIT_NOTE_PDF_GENERATED'`
  - `DOCUMENT_DOWNLOADED: 'DOCUMENT_DOWNLOADED'`
  - `DOCUMENT_UPLOADED: 'DOCUMENT_UPLOADED'`
  - `DOCUMENT_DELETED: 'DOCUMENT_DELETED'`
  - `CREDIT_NOTE_REQUESTED: 'CREDIT_NOTE_REQUESTED'`
  - `CREDIT_NOTE_EMITTED: 'CREDIT_NOTE_EMITTED'`
  - `CREDIT_NOTE_REJECTED: 'CREDIT_NOTE_REJECTED'`
- `AUDIT_ENTITIES`:
  - `DOCUMENTO: 'DocumentoAdjunto'`
  - `FACTURA_RECTIFICATIVA: 'FacturaRectificativa'`

### 4.2. Tabla de endpoints REST (`/api/v1/...`)

Todos los endpoints exigen sesión autenticada (`authSession`). Ninguna ruta accede directamente a repositorios ni a `env.STORAGE`: todas invocan `AuthorizationServiceProxy` y/o `SecureDocumentProxy`.

| Método | Ruta | Permiso | Alcance cartera | Idempotencia | Respuestas |
|---|---|---|---|---|---|
| `GET` | `/api/v1/invoices/:id/preview-pdf` | `invoices.read` | Cartera + delegaciones (`ADMIN`+ global) | No | `200` (`application/pdf`), `401`, `403`, `404`, `422` (si la factura ya está emitida: usar descarga legal) |
| `GET` | `/api/v1/invoices/:id/pdf` | `documents.read` | Cartera + delegaciones (`ADMIN`+ global) | No | `200` (`application/pdf`), `401`, `403`, `404`, `422` (si no está emitida todavía). Resuelve/sella una sola vez el PDF legal y delega la descarga en `SecureDocumentProxy`. |
| `GET` | `/api/v1/documents/:id/download` | `documents.read` | Cartera + delegaciones vía `SecureDocumentProxy` | No | `200` (binario + `Content-Disposition` + `X-Content-Type-Options: nosniff` + `Cache-Control: private, no-store`), `401`, `403` (audita `AUTHZ_DENIED`), `404` |
| `DELETE` | `/api/v1/documents/:id` | `documents.delete` | Cartera + delegaciones vía `SecureDocumentProxy` | No | `200` (`{ deleted: true, documentId }`), `401`, `403`, `404`, `422` (`IMMUTABLE_DOCUMENT` si `inmutable = 1`) |
| `GET` | `/api/v1/clients/:id/attachments` | `documents.read` | Cartera + delegaciones | No | `200` (`{ attachments: DocumentDto[] }`), `401`, `403`, `404` |
| `POST` | `/api/v1/clients/:id/attachments` | `documents.upload` | Cartera + delegaciones | No | `201` (`{ attachment: DocumentDto }`), `400`, `401`, `403`, `404`, `422` (MIME/magic bytes/tamaño/límite 20) |
| `GET` | `/api/v1/invoices/:id/attachments` | `documents.read` | Cartera + delegaciones | No | `200` (`{ attachments: DocumentDto[] }`), `401`, `403`, `404` |
| `POST` | `/api/v1/invoices/:id/attachments` | `documents.upload` | Cartera + delegaciones | No | `201` (`{ attachment: DocumentDto }`), `400`, `401`, `403`, `404`, `422` |
| `GET` | `/api/v1/quotes/:id/attachments` | `documents.read` | Cartera + delegaciones | No | `200` (`{ attachments: DocumentDto[] }`), `401`, `403`, `404` |
| `POST` | `/api/v1/quotes/:id/attachments` | `documents.upload` | Cartera + delegaciones | No | `201` (`{ attachment: DocumentDto }`), `400`, `401`, `403`, `404`, `422` |
| `GET` | `/api/v1/credit-notes` | `credit_notes.read` | Cartera + delegaciones (`credit_notes.read_all` global) | No | `200` (`{ items, total, limit, offset }`), `400`, `401`, `403` |
| `GET` | `/api/v1/invoices/:id/credit-notes` | `credit_notes.read` | Cartera + delegaciones | No | `200` (`{ summary, items }`), `401`, `403`, `404` |
| `POST` | `/api/v1/invoices/:id/credit-notes` | `credit_notes.request` | Cartera + delegaciones | No | `201` (`{ creditNote }`), `400`, `401`, `403`, `404`, `422` (estado original no rectificable o importe excede remanente) |
| `GET` | `/api/v1/credit-notes/:id` | `credit_notes.read` | Cartera + delegaciones | No | `200` (`{ creditNote }`), `401`, `403`, `404` |
| `POST` | `/api/v1/credit-notes/:id/approve-and-emit` | `credit_notes.approve` | Global (`ADMIN`+) + `RB-07` | **Sí (`Idempotency-Key`)** | `200` (`{ creditNote, invoice }`), `400`, `401`, `403` (`SELF_APPROVAL_FORBIDDEN`), `404`, `409` (`version` / concurrencia / idempotencia conflictiva), `422` (estado/serie/periodo/saldo) |
| `POST` | `/api/v1/credit-notes/:id/reject` | `credit_notes.approve` | Global (`ADMIN`+) | No | `200` (`{ creditNote }`), `400`, `401`, `403`, `404`, `409`, `422` |

> **Formato de subida de adjuntos (`POST .../attachments`):** `multipart/form-data` con campo obligatorio `file` (`File`). Si falta el campo `file` o el contenido no es `multipart/form-data`, responder `400 ValidationError` con mensaje claro en español.
> **Compatibilidad con `InvoiceDetail` existente:** extender el DTO `InvoiceDetail` (`src/shared/schemas/invoices.ts`) de forma retrocompatible añadiendo:
> - `pdfDocumentId: string | null` (UUID en `documentos` cuando el PDF legal está sellado, para enlazar `/api/v1/documents/:id/download`),
> - `totalRectificadoCents: number` (suma de rectificativas `EMITIDA` de esta factura),
> - `importeRectificableRestanteCents: number` (`Math.max(0, importeTotalCents - totalRectificadoCents)`),
> - `saldoFavorClienteCents: number` (suma de `saldo_favor_cliente_cents` de rectificativas `EMITIDA`).

### 4.3. Esquemas Zod compartidos

#### A. `src/shared/schemas/documents.ts`
- `DocumentTypeEnum = z.enum(['FACTURA_PDF', 'RECTIFICATIVA_PDF', 'ADJUNTO_CLIENTE', 'ADJUNTO_FACTURA', 'EVIDENCIA_PRESUPUESTO'])`
- `DocumentEntityTypeEnum = z.enum(['CLIENTE', 'FACTURA', 'RECTIFICATIVA', 'PRESUPUESTO'])`
- `DownloadDispositionQuerySchema = z.object({ disposition: z.enum(['attachment', 'inline']).default('attachment') })`
- `DocumentDtoSchema`: `id`, `tipoDocumento`, `entidadTipo`, `entidadId`, `clienteId`, `nombreOriginal`, `mimeType`, `tamanoBytes`, `sha256`, `inmutable` (`boolean`), `subidoPor: { id, nombre, email }`, `createdAt`, `downloadPath` (`/api/v1/documents/${id}/download`). **Nunca** incluir `r2Key` en el DTO público (`FR-77`).
- Constantes exportadas compartidas con la UI:
  - `MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024` (`5 MiB`)
  - `MAX_ATTACHMENTS_PER_ENTITY = 20`
  - `ALLOWED_ATTACHMENT_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'text/csv'] as const`

#### B. `src/shared/schemas/credit-notes.ts`
- `TipoRectificacionEnum = z.enum(['TOTAL', 'PARCIAL'])`
- `EstadoRectificativaEnum = z.enum(['PENDIENTE_APROBACION', 'EMITIDA', 'RECHAZADA'])`
- `CreditNoteLineInputSchema`: reutiliza las mismas restricciones que `InvoiceLineInputSchema` (`descripcion` 2..300 chars, `cantidadX100` int > 0, `precioUnitarioCents` int >= 0, `descuentoBps` int 0..10000, `impuestoBps` int 0..10000).
- `CreateCreditNoteRequestSchema` (unión discriminada o `.superRefine`):
  - `tipoRectificacion: TipoRectificacionEnum`
  - `motivo: z.string().trim().min(10, 'Indique el motivo legal de la rectificación (mínimo 10 caracteres).').max(500)`
  - `lineas`: prohibido/omitido cuando `tipoRectificacion === 'TOTAL'` (se calculan automáticamente desde la factura original / remanente); obligatorio con `min(1)` y `max(100)` cuando `tipoRectificacion === 'PARCIAL'`.
- `ApproveAndEmitCreditNoteRequestSchema`:
  - `version: z.number().int().positive()`
  - `fechaEmision: BusinessDateSchema.optional()` (por defecto hoy UTC)
  - `serieNumeracionId: UuidSchema.optional()` (por defecto serie `RECTIFICATIVA` activa del año de `fechaEmision`)
  - `comentarios: z.string().trim().max(500).optional()`
- `RejectCreditNoteRequestSchema`:
  - `version: z.number().int().positive()`
  - `comentarios: z.string().trim().min(5, 'Indique el motivo del rechazo (mínimo 5 caracteres).').max(500)`
- `CreditNotesListQuerySchema`: `estado?`, `clienteId?`, `facturaOriginalId?`, `q?`, `limit` (1..100, default 20), `offset` (>=0, default 0).
- `CreditNoteDetailSchema` y `CreditNoteSummaryItemSchema`: incluyen `id`, `facturaOriginalId`, `facturaOriginalNumero`, `cliente: { id, nombreComercial, estado }`, `numeroRectificativa`, `tipoRectificacion`, `estado`, `fechaEmision`, `motivo`, `divisa`, `subtotalBrutoCents`, `totalDescuentoCents`, `baseImponibleCents`, `totalImpuestosCents`, `importeRectificacionCents`, `tasaCambioMicrosSnapshot`, `monedaBaseSnapshot`, `importeMonedaBaseCents`, `saldoFacturaAntesCents`, `saldoFacturaDespuesCents`, `saldoFavorClienteCents`, `pdfDocumentId`, `datosFiscalesEmision`, `lineas`, `solicitadoPor`, `solicitadoEn`, `resueltoPor`, `resueltoEn`, `comentariosResolucion`, `emitidaEn`, `version`, `createdAt`, `updatedAt`.

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Archivos exactos a crear / modificar

| Capa | Archivo | Responsabilidad |
|---|---|---|
| **Migración / DB** | `migrations/0007_documents_credit_notes.sql` | Tablas `documentos`, `facturas_rectificativas`, `lineas_rectificativa` y triggers de inmutabilidad. |
| **DB Schema** | `src/infrastructure/db/schema/documents.ts` (+ `index.ts`) | Tablas Drizzle y tipos inferidos. |
| **Shared** | `src/shared/schemas/documents.ts`, `src/shared/schemas/credit-notes.ts`, `src/shared/schemas/invoices.ts` (extensión) | Esquemas Zod compartidos cliente/servidor. |
| **Dominio** | `src/domain/documents/attachment-policy.ts` | Validación pura de MIME, *magic bytes*, tamaño (`1..5 MiB`), saneamiento de nombre y clave R2 canónica. |
| **Dominio** | `src/domain/billing/credit-note-rules.ts` | Lógica pura determinista de rectificativas (`TOTAL` / `PARCIAL`), cálculo de líneas/totales al céntimo, recálculo de saldo pendiente y crédito a favor del cliente, y guarda `RB-07`. |
| **Dominio** | `src/domain/security/roles.ts`, `src/domain/security/audit-actions.ts` | Nuevos permisos y acciones/entidades de auditoría. |
| **Infraestructura PDF** | `src/infrastructure/pdf/pdf-helpers.ts`, `src/infrastructure/pdf/invoice-pdf-generator.ts`, `src/infrastructure/pdf/credit-note-pdf-generator.ts` | Generación A4 estándar con `pdf-lib` (cabecera vectorial TurbineH, saneamiento WinAnsi, tabla multipágina, desglose IVA, marca de agua en borrador). |
| **Infraestructura Storage** | `src/infrastructure/storage/r2-document-storage.ts` | Implementación real `R2DocumentStorageService` de `IDocumentStorageService` sobre `env.STORAGE` + `DocumentRepository` en `src/infrastructure/db/repositories/document-repository.ts`. |
| **Infraestructura Repo** | `src/infrastructure/db/repositories/credit-note-repository.ts` (+ extensión en `invoice-repository.ts`) | Persistencia D1 de `facturas_rectificativas`, `lineas_rectificativa` y emisión atómica (`db.$client.batch`) con serie `RECTIFICATIVA` + actualización de `facturas`. |
| **Aplicación Proxy** | `src/application/documents/ports.ts`, `src/application/documents/secure-document-proxy.ts` | Patrón **Proxy** (`SecureDocumentProxy` sobre `IDocumentStorageService`), control RBAC/cartera/delegación y auditoría de descargas/subidas/borrados. |
| **Aplicación Facade** | `src/application/facades/facturacion-facade.ts`, `src/application/billing/ports.ts`, `src/application/billing/idempotency.ts` | Generación/sellado de PDF al emitir, `previewInvoicePdf()`, `ensureInvoicePdf()`, solicitud/aprobación-emisión/rechazo de rectificativas. |
| **Aplicación Security** | `src/application/security/authorization-proxy.ts` | Métodos delegados para PDF preview/legal, rectificativas y adjuntos; mantiene `NFR-45`. |
| **Worker** | `src/worker/composition.ts`, `src/worker/app.ts`, `src/worker/routes/documents.ts`, `src/worker/routes/credit-notes.ts`, `src/worker/routes/invoices.ts`, `src/worker/routes/clients.ts`, `src/worker/routes/quotes.ts` | Composición DI y endpoints REST. |
| **Frontend** | `src/client/api/documents.ts`, `src/client/api/credit-notes.ts`, `src/client/features/documents/AttachmentsCard.tsx`, `src/client/features/billing/CreditNoteModals.tsx`, `src/client/features/billing/CreditNotesPage.tsx`, `src/client/features/billing/InvoiceDetailPage.tsx`, `src/client/features/billing/InvoiceModals.tsx`, `src/client/features/billing/billingUi.tsx`, `src/client/features/clients/ClientDetailPage.tsx`, `src/client/features/billing/QuoteDetailPage.tsx`, `src/client/App.tsx` | UI completa responsive con descargas seguras, vista previa PDF, adjuntos y rectificativas. |

### 5.2. Patrón GoF: `SecureDocumentProxy` (**Proxy estructural**)

```ts
// src/application/documents/ports.ts
export interface StoredDocumentStream {
  documento: DocumentoRecord;
  body: ArrayBuffer;
}

export interface UploadAttachmentCommand {
  entidadTipo: 'CLIENTE' | 'FACTURA' | 'PRESUPUESTO';
  entidadId: string;
  clienteId: string;
  nombreOriginal: string;
  declaredMimeType: string;
  bytes: ArrayBuffer;
}

export interface IDocumentStorageService {
  download(actor: AuthenticatedActor, documentId: string, ctx: RequestContext): Promise<StoredDocumentStream>;
  uploadAttachment(actor: AuthenticatedActor, cmd: UploadAttachmentCommand, ctx: RequestContext): Promise<DocumentDto>;
  listAttachments(
    actor: AuthenticatedActor,
    entidadTipo: 'CLIENTE' | 'FACTURA' | 'PRESUPUESTO',
    entidadId: string,
    clienteId: string,
    ctx: RequestContext,
  ): Promise<DocumentDto[]>;
  deleteAttachment(actor: AuthenticatedActor, documentId: string, ctx: RequestContext): Promise<{ deleted: true; documentId: string }>;
  /** Operación interna de sistema para sellar PDFs legales inmutables (FACTURA_PDF / RECTIFICATIVA_PDF). */
  storeImmutableLegalPdf(input: StoreLegalPdfInput): Promise<DocumentoRecord>;
}
```

Responsabilidades obligatorias de **`SecureDocumentProxy implements IDocumentStorageService`**:
1. Recibe el sujeto real `R2DocumentStorageService`, `DocumentRepository`, `AccessControlService`, `IPortfolioScopeResolver` y `DomainEventBus`.
2. **Antes** de invocar a `realStorage.download(documentId)`:
   - Verifica permiso `PERMISOS.DOCUMENTS_READ`.
   - Carga los metadatos del documento en D1 (si no existe → `404 NotFoundError`).
   - Si el actor es `LECTOR` (no tiene `CLIENTS_READ_ALL`), comprueba `portfolioResolver.canAccessClient(actor.id, doc.clienteId, todayUtc)`. Si es `false` → publica `AUTHZ_DENIED` en `DomainEventBus` y lanza `403 ForbiddenError`.
   - Delega la lectura del objeto en `realStorage.download(...)`.
   - Publica `DOCUMENT_DOWNLOADED` en `DomainEventBus` (con `documentId`, `tipoDocumento`, `entidadTipo`, `entidadId`, `clienteId`, `sha256`).
3. **Antes** de `uploadAttachment`:
   - Verifica `PERMISOS.DOCUMENTS_UPLOAD` + acceso a `cmd.clienteId` (si `LECTOR` fuera de cartera → `AUTHZ_DENIED` + `403`).
   - Invoca `validateAttachmentPolicy(...)` (`attachment-policy.ts`: MIME, *magic bytes*, tamaño `1..5 MiB`, tope `20` adjuntos por entidad).
   - Delega en `realStorage.uploadAttachment(...)` y publica `DOCUMENT_UPLOADED`.
4. **Antes** de `deleteAttachment`:
   - Verifica `PERMISOS.DOCUMENTS_DELETE` + acceso a `doc.clienteId`.
   - Si `doc.inmutable === 1` → lanza `422 UnprocessableEntityError` (`IMMUTABLE_DOCUMENT`, `Q-06`/`NFR-37`).
   - Delega en `realStorage.deleteAttachment(...)` (borra en R2 y D1) y publica `DOCUMENT_DELETED`.

### 5.3. Reglas de negocio deterministas detalladas

#### A. Política de validación de adjuntos (`src/domain/documents/attachment-policy.ts`)
1. `bytes.byteLength === 0` → `422` (`FILE_EMPTY`, «El archivo está vacío.»).
2. `bytes.byteLength > 5_242_880` → `422` (`FILE_TOO_LARGE`, «El archivo supera el tamaño máximo permitido de 5 MB.»).
3. Verificación de *magic bytes* (los primeros bytes reales prevalecen sobre la extensión o cabecera `Content-Type`):
   - `application/pdf`: comienza por `[0x25, 0x50, 0x44, 0x46, 0x2D]` (`%PDF-`).
   - `image/png`: comienza por `[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]`.
   - `image/jpeg`: comienza por `[0xFF, 0xD8, 0xFF]`.
   - `image/webp`: bytes `0..3 === 'RIFF'` y bytes `8..11 === 'WEBP'`.
   - `text/plain` o `text/csv`: `declaredMimeType` debe ser `text/plain` o `text/csv`, no contener bytes nulos (`0x00`), ser decodificable como UTF-8 estricto (`new TextDecoder('utf-8', { fatal: true }).decode(bytes)`) y no empezar por `<svg` ni `<html` ni `<script` (tras trim/lowercase).
   - Cualquier discrepancia (p. ej. un `.exe` o HTML renombrado a `.pdf`) → `422` (`INVALID_FILE_TYPE`, «Formato de archivo no permitido o contenido inconsistente con su tipo MIME.»).
4. Límite por entidad: si la entidad ya tiene `>= 20` adjuntos activos → `422` (`MAX_ATTACHMENTS_REACHED`).

#### B. Generación de PDF con `pdf-lib` (`src/infrastructure/pdf/`)
- **Compatibilidad V8 isolate:** usar exclusivamente `pdf-lib` (`PDFDocument`, `StandardFonts.Helvetica`, `StandardFonts.HelveticaBold`, `rgb`, `degrees`).
- **Saneamiento WinAnsi (`sanitizePdfText`):** reemplazar comillas curvas (`“”` → `"`, `‘’` → `'`), guiones largos (`—`/`–` → `-`), elipsis (`…` → `...`), espacios no separables (`\u00A0` → `' '`) y cualquier carácter no codificable en WinAnsi por `'?'` para evitar excepciones de codificación.
- **Formato de dinero en PDF:** usar `centsToDecimalString` de `src/shared/money.ts` formateado en convención española (`1.234,56 EUR` / `-363,00 EUR`), garantizando coincidencia exacta al céntimo con D1 (`NFR-22`).
- **Desglose de IVA:** agrupar las líneas por `impuestoBps` ascendente y mostrar por cada tipo impositivo: Base imponible, Tipo (`21,00 %`), Cuota IVA. La suma de bases y cuotas debe coincidir exactamente con `baseImponibleCents` y `totalImpuestosCents`.
- **Inmutabilidad visual (`Q-06`, `NFR-37`):**
  - El PDF se genera únicamente desde el `FiscalEmissionSnapshot` congelado y las líneas congeladas de la factura/rectificativa, jamás leyendo el estado vivo del cliente o `ConfiguracionEmisor` tras la emisión.
  - Una vez persistido en R2 y registrado `ruta_pdf`, cualquier descarga posterior lee el binario exacto de R2 sin volver a invocar `pdf-lib`.
- **Vista previa (`previewInvoicePdf`):**
  - Permitida solo si `factura.estado` está en `['BORRADOR', 'PENDIENTE_APROBACION', 'LISTA_PARA_EMITIR']` (si ya está emitida, responder `422` indicando que use el PDF legal definitivo).
  - Construye el snapshot provisional desde `configuracion_emisor` + datos actuales del cliente (si faltan datos fiscales del cliente, muestra placeholder `[PENDIENTE DE COMPLETAR]` en los campos faltantes sin fallar, para que el usuario pueda ver el documento y los bloqueos fiscales juntos).
  - Dibuja marca de agua diagonal semitransparente `BORRADOR - SIN VALIDEZ LEGAL` en todas las páginas. No escribe en R2 ni incrementa `series_numeracion`.

#### C. Reglas de negocio de `FacturaRectificativa` (`src/domain/billing/credit-note-rules.ts`)
1. **Estados rectificables de la factura original:** exclusivamente `EMITIDA`, `VENCIDA` y `PAGADA` (coherente con `FacturaState`). Cualquier otro estado (`BORRADOR`, `PENDIENTE_APROBACION`, `LISTA_PARA_EMITIR`, `ANULADA`, `RECTIFICADA`, `INCOBRABLE`) → `422` (`INVOICE_NOT_RECTIFIABLE`).
2. **Remanente rectificable:**
   - `totalYaRectificadoCents = SUM(importe_rectificacion_cents)` de todas las rectificativas de esa factura en estado `EMITIDA`.
   - `importeRectificableRestanteCents = factura.importeTotalCents - totalYaRectificadoCents`.
   - Si `importeRectificableRestanteCents <= 0` → `422` (`INVOICE_FULLY_RECTIFIED`).
   - Tampoco se permite emitir una rectificativa si ya existe otra rectificativa que cause `totalYaRectificadoCents + nueva.importeRectificacionCents > factura.importeTotalCents` (verificado tanto al solicitar como de nuevo atómicamente al aprobar y emitir).
3. **Cálculo de líneas e importes:**
   - **Modo `TOTAL`:**
     - Si `totalYaRectificadoCents === 0`: clona exactamente todas las líneas de la factura original (mismas cantidades, precios, descuentos e impuestos), garantizando `importeRectificacionCents === factura.importeTotalCents`.
     - Si `totalYaRectificadoCents > 0` (ya hubo rectificativas parciales previas): genera una única línea de rectificación total del remanente calculando de forma proporcional determinista en `BigInt` (`baseImponibleCents` y `totalImpuestosCents` proporcionales a la factura original, ajustando el céntimo de redondeo sobre la base para que `base + impuesto === importeRectificableRestanteCents` exacto al céntimo).
   - **Modo `PARCIAL`:**
     - Calcula cada línea con `calculateLineTotals()` y el agregado con `calculateDocumentTotals()` (`src/domain/billing/line-calculator.ts`).
     - Valida `0 < totales.importeTotalCents <= importeRectificableRestanteCents` (si excede → `422` `CREDIT_NOTE_EXCEEDS_REMAINING`).
4. **Conversión a moneda base (`NFR-21`):**
   - Hereda exactamente `tasaCambioMicrosSnapshot` y `monedaBaseSnapshot` de la factura original (si la factura original era en `EUR`, tasa `1_000_000`). Calcula `importeMonedaBaseCents = convertCentsWithRateMicros(importeRectificacionCents, tasaCambioMicrosSnapshot)` con `BigInt`.
5. **Autorización y regla anti-autoaprobación (`FR-87`, `RB-07`):**
   - Solo `ADMINISTRADOR` o `SUPERADMINISTRADOR` (`PERMISOS.CREDIT_NOTES_APPROVE`) puede aprobar y emitir o rechazar una rectificativa.
   - Al aprobar y emitir: si `actor.id === rectificativa.solicitadoPorUsuarioId` **y** `rectificativa.importeMonedaBaseCents > config.umbralAutoaprobacionCents` (`50000` céntimos = `500,00 €`), rechazar con `403 ForbiddenError` (`SELF_APPROVAL_FORBIDDEN`) y auditar `AUTHZ_DENIED`.
6. **Recálculo de saldo pendiente y estado de la factura original al emitir la rectificativa (`FR-87`, `RB-15`, `RB-22`):**
   - `saldoAntes = factura.saldoPendienteCents`
   - `saldoDespues = Math.max(0, saldoAntes - rectificativa.importeRectificacionCents)`
   - `saldoFavorCliente = Math.max(0, rectificativa.importeRectificacionCents - saldoAntes)` (ej.: factura `PAGADA` con `saldoAntes = 0` y rectificativa de `363,00 €` → `saldoDespues = 0`, `saldoFavorCliente = 36300` céntimos).
   - `totalRectificadoFinal = totalYaRectificadoCents + rectificativa.importeRectificacionCents`
   - Si `totalRectificadoFinal === factura.importeTotalCents`:
     - Invocar `facturaEntity.marcarRectificada({ rectificativaId })` (patrón **State**), transicionando `facturas.estado` a `'RECTIFICADA'` y `saldo_pendiente_cents = 0`.
     - Publicar también `INVOICE_MARKED_RECTIFIED` en `DomainEventBus`.
   - Si `totalRectificadoFinal < factura.importeTotalCents` (rectificación parcial que deja remanente):
     - La factura original mantiene su estado (`EMITIDA`, `VENCIDA` o `PAGADA`) y actualiza únicamente `saldo_pendiente_cents = saldoDespues` y `version = version + 1`. Jamás se marca `PAGADA` por efecto de una rectificativa (`RB-22`).
7. **Emisión atómica en D1 + Idempotencia (`FR-51`, `NFR-24`, `NFR-34`):**
   - `POST /api/v1/credit-notes/:id/approve-and-emit` soporta `Idempotency-Key` (operación `CREDIT_NOTE_EMIT` en `idempotency_keys`).
   - Verifica `periodGuard.assertPeriodOpen(fechaEmision)` (`RB-08`).
   - Dentro de un único `db.$client.batch([...])`:
     1. Incrementa atómicamente `series_numeracion.ultimo_numero` de la serie `RECTIFICATIVA` activa.
     2. Actualiza `facturas_rectificativas` a `EMITIDA` con `numero_rectificativa = prefijo || '-' || anio || '-' || printf('%06d', ultimo_numero)`, `WHERE id = ? AND version = ? AND estado = 'PENDIENTE_APROBACION'`.
     3. Actualiza `facturas` (`saldo_pendiente_cents`, y `estado = 'RECTIFICADA'` si aplica) verificando `WHERE id = ? AND version = ?`.
     4. Reserva la clave de idempotencia si fue proporcionada.
   - Tras el `batch` exitoso, genera y persiste inmediatamente el PDF inmutable de la rectificativa en R2 (`invoices/{anio}/{prefijo}/{rectificativaId}.pdf`), inserta su fila en `documentos` (`RECTIFICATIVA_PDF`, `inmutable = 1`), fija `facturas_rectificativas.ruta_pdf`, finaliza la clave de idempotencia y publica `CREDIT_NOTE_EMITTED` y `CREDIT_NOTE_PDF_GENERATED`.

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Rutas y navegación
- Añadir subruta `/facturacion/rectificativas` en `src/client/App.tsx` (protegida por sesión) y añadir la pestaña **«Rectificativas»** en `BillingSubNav` (`src/client/features/billing/billingUi.tsx`).
- Mantener la coherencia visual del diseño actual (Tailwind CSS, tarjetas `rounded-xl border border-slate-200 bg-white`, badges semánticos, diseño responsive móvil + escritorio sin depender de `hover`, `NFR-02`/`NFR-48`).

### 6.2. Vistas y componentes
1. **`InvoiceDetailPage.tsx` (`/facturacion/:id`):**
   - **Barra de acciones documentales:**
     - En estados pre-emisión (`BORRADOR`, `PENDIENTE_APROBACION`, `LISTA_PARA_EMITIR`): botón **«Vista previa PDF»** que abre `/api/v1/invoices/:id/preview-pdf` en nueva pestaña (con marca de agua de borrador).
     - En estados emitidos (`EMITIDA`, `VENCIDA`, `PAGADA`, `RECTIFICADA`, `INCOBRABLE`): botones **«Ver PDF»** (`disposition=inline`) y **«Descargar PDF»** (`disposition=attachment`) llamando a `/api/v1/invoices/:id/pdf` (o `/api/v1/documents/:pdfDocumentId/download`), mostrando badge «PDF inmutable en R2» cuando `pdfDocumentId !== null`.
   - **Sección «Facturas rectificativas y saldo»** (visible en facturas emitidas/vencidas/pagadas/rectificadas):
     - Resumen compacto: Importe original, Total rectificado, Saldo pendiente actual y (si `> 0`) Crédito a favor del cliente.
     - Botón **«Solicitar rectificativa»** (visible para usuarios con `credit_notes.request` cuando `estado ∈ {EMITIDA, VENCIDA, PAGADA}` y `importeRectificableRestanteCents > 0`).
     - Listado de rectificativas vinculadas con número (o «Pendiente de aprobación»), tipo (`TOTAL`/`PARCIAL`), motivo, importe en negativo, estado y acciones:
       - Descargar PDF (si `EMITIDA`).
       - Botones **«Aprobar y emitir»** y **«Rechazar»** (solo `ADMINISTRADOR`+ con `credit_notes.approve` cuando `estado === 'PENDIENTE_APROBACION'`). Si aplica `RB-07` (el usuario actual es el solicitante y el importe en moneda base supera `umbralAutoaprobacionCents`), el botón «Aprobar y emitir» aparece deshabilitado con explicación clara en lenguaje de negocio.
   - **Sección «Documentos adjuntos» (`AttachmentsCard`):** subida, descarga y borrado de adjuntos de la factura (`FR-85`).
2. **`EmissionModal` (`InvoiceModals.tsx`):**
   - Añadir botón **«Abrir vista previa PDF (borrador)»** junto a los bloqueos y advertencias fiscales (`FR-58`), deshabilitando el botón de emisión mientras se procesa (`Procesando...`, `NFR-24`) y mostrando confirmación explícita de que emitir asigna número correlativo y congela el PDF legal de forma irreversible (`FR-42`).
3. **`CreditNoteModals.tsx`:**
   - **Modal «Solicitar factura rectificativa»:** selector `TOTAL` vs `PARCIAL`, campo obligatorio `motivo` (mín. 10 caracteres), editor de líneas (reutilizando `LineItemsEditor` en modo `PARCIAL`), cálculo en vivo del importe a rectificar y del saldo pendiente resultante, validación sin borrar los datos del formulario en caso de error (`NFR-49`).
   - **Modal «Aprobar y emitir rectificativa»:** confirmación explícita irreversible (`FR-42`) mostrando factura original, importe a abonar, nuevo saldo pendiente, comentarios opcionales y botón con estado `Procesando...` + `Idempotency-Key` generado por intento (`NFR-24`).
   - **Modal «Rechazar rectificativa»:** motivo obligatorio (mín. 5 caracteres).
4. **`CreditNotesPage.tsx` (`/facturacion/rectificativas`):**
   - Filtros por estado (`Todas`, `Pendiente de aprobación`, `Emitida`, `Rechazada`), búsqueda textual (`q`) y paginación en servidor (`limit`/`offset`, `NFR-46`).
   - Tabla responsive (en móvil, filas en tarjeta) con enlace directo a la factura original, descarga del PDF si emitida y acceso rápido a aprobar/rechazar para `ADMINISTRADOR`+.
5. **`AttachmentsCard.tsx` (reutilizable en `ClientDetailPage`, `InvoiceDetailPage`, `QuoteDetailPage`):**
   - Selector de archivo con `accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv"`, aviso visible de límites («PDF, PNG, JPG, WEBP, TXT o CSV · Máx. 5 MB»), barra/estado de subida, estado vacío informativo, mensaje de error de validación sin perder contexto, descarga segura vía `/api/v1/documents/:id/download` y borrado con confirmación (oculto en documentos inmutables).

### 6.3. Permisos visibles en UI por rol
- **`Lector`:** ve y descarga PDFs y adjuntos solo de clientes de su cartera y delegaciones vigentes; puede subir/borrar adjuntos no inmutables de su cartera; puede previsualizar PDFs de borradores y **solicitar** rectificativas de su cartera; **no** ve botones de aprobar/rechazar rectificativas.
- **`Administrador`:** alcance global sobre PDFs, adjuntos y rectificativas; puede aprobar/emitir y rechazar rectificativas, respetando el bloqueo visual y de servidor `RB-07` ante autoaprobación por encima del umbral.
- **`Superadministrador`:** hereda todas las capacidades de `Administrador` (`RB-01`); tampoco puede borrar documentos legales inmutables (`Q-06`, `NFR-37`) ni saltarse `RB-07`.

---

## 7. Definition of Done (DoD)

El `SLICE-06` solo se considera terminado cuando se cumple el **100 %** de los puntos siguientes:

- [ ] `pdf-lib` instalado en `package.json`; cero dependencias nativas de Node, filesystem local ni Puppeteer/Chromium (Invariante #9).
- [ ] Migración `migrations/0007_documents_credit_notes.sql` aplicada limpiamente con `npm run db:migrate:local` y esquema Drizzle `src/infrastructure/db/schema/documents.ts` exportado en `index.ts`.
- [ ] Triggers SQLite de inmutabilidad (`trg_facturas_pdf_immutable`, `trg_documentos_no_delete_immutable`, `trg_documentos_no_update_immutable`, `trg_rectificativas_no_delete_issued`, `trg_rectificativas_immutable_after_issue`, `trg_lineas_rectificativa_*`) creados y verificados por tests de integración.
- [ ] `seeds/seed.sql` actualizado a `schema_version = '0007'` y ejecutable de forma idempotente con `npm run db:seed:local`.
- [ ] Generación de PDF A4 estándar con `pdf-lib` para facturas (cabecera vectorial TurbineH, datos fiscales congelados, desglose de IVA, totales al céntimo, referencia multidivisa y soporte multipágina), vista previa de borrador con marca de agua sin consumir serie (`FR-58`), y PDF de factura rectificativa (`FR-08`, `NFR-14`, `NFR-22`).
- [ ] Persistencia automática e inmutable del PDF en R2 (`invoices/{anio}/{serie}/{id}.pdf`) al emitir facturas y rectificativas, y sellado único perezoso para facturas emitidas previas del seed (`Q-06`, `NFR-37`).
- [ ] `SecureDocumentProxy` implementado como patrón **Proxy** real sobre `R2DocumentStorageService`, protegiendo todas las descargas (`/api/v1/documents/:id/download`), subidas y borrados por rol, cartera y delegaciones vigentes, sin URLs públicas ni exposición de `r2Key` (`FR-77`, Invariante #6).
- [ ] Gestión de `DocumentoAdjunto` en clientes, facturas y presupuestos con validación de whitelist MIME, *magic bytes*, tamaño máximo `5 MiB` y límite de `20` adjuntos por entidad (`FR-85`, `FR-86`).
- [ ] Ciclo completo de `FacturaRectificativa` (`TOTAL` y `PARCIAL`): solicitud, autorización administrativa con `RB-07`, rechazo con motivo, emisión atómica con serie `RECTIFICATIVA` e `Idempotency-Key`, recálculo exacto de `saldoPendienteCents` y `saldoFavorClienteCents`, y transición de la factura original a `RECTIFICADA` vía `FacturaState` únicamente al rectificar el 100 % (`FR-87`, `RB-15`, `RB-22`).
- [ ] Todos los eventos sensibles registrados en `registros_auditoria` (*append-only*) vía `DomainEventBus` + `AuditoriaObserver` (`INVOICE_PDF_GENERATED`, `CREDIT_NOTE_PDF_GENERATED`, `DOCUMENT_DOWNLOADED`, `DOCUMENT_UPLOADED`, `DOCUMENT_DELETED`, `CREDIT_NOTE_REQUESTED`, `CREDIT_NOTE_EMITTED`, `CREDIT_NOTE_REJECTED`, `AUTHZ_DENIED`).
- [ ] UI responsive completa (descarga/vista previa PDF, adjuntos en cliente/factura/presupuesto, solicitud/aprobación/rechazo y listado de rectificativas en `/facturacion/rectificativas`) con estados de carga, vacío, error sin pérdida de datos y confirmación explícita en acciones irreversibles.
- [ ] `npm run typecheck` pasa sin errores.
- [ ] `npm test` (`test:unit` + `test:integration`) pasa al 100 % con todos los tests nuevos de `SLICE-06` y **cero regresiones** en `SLICE-01`..`SLICE-05`.
- [ ] `npm run build` compila cliente y Worker sin errores.

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio e infraestructura pura (`tests/domain/`)

1. **`tests/domain/attachment-policy.test.ts`:**
   - Acepta PDF (`%PDF-1.7`), PNG, JPEG, WEBP, `text/plain` UTF-8 y `text/csv` UTF-8 con tildes dentro de `1 B .. 5 MiB`.
   - Rechaza archivo vacío (`0` bytes → `FILE_EMPTY`) y archivo de `5.242.881` bytes (`5 MiB + 1 B` → `FILE_TOO_LARGE`).
   - Rechaza *spoofing* de MIME: archivo con cabecera `MZ` (`.exe`) o `<html>` declarado como `application/pdf` o `image/png` → `INVALID_FILE_TYPE`.
   - Rechaza `image/svg+xml`, `text/html`, `application/javascript` y `text/plain` que contenga `<svg` o bytes nulos (`0x00`) → `INVALID_FILE_TYPE`.
   - Verifica saneamiento de nombres de archivo frente a *path traversal* (`../../etc/passwd.pdf` → `etc_passwd.pdf`), espacios, tildes y truncado a 80 caracteres conservando extensión.
   - Verifica límite máximo de `20` adjuntos por entidad (`20` → rechaza el 21.º con `MAX_ATTACHMENTS_REACHED`).
2. **`tests/domain/credit-note-rules.test.ts`:**
   - Rechaza solicitud sobre factura en `BORRADOR`, `PENDIENTE_APROBACION`, `LISTA_PARA_EMITIR`, `ANULADA`, `RECTIFICADA` o `INCOBRABLE` (`INVOICE_NOT_RECTIFIABLE`).
   - Acepta solicitud sobre `EMITIDA`, `VENCIDA` y `PAGADA`.
   - Rectificativa `TOTAL` sin rectificaciones previas: clona líneas y produce exactamente el mismo total al céntimo (`baseImponibleCents`, `totalImpuestosCents`, `importeRectificacionCents`); `saldoDespues = 0`, `transicionaARectificada = true`.
   - Rectificativa `PARCIAL` válida: calcula totales con `BigInt` al céntimo, reduce `saldoPendienteCents`, mantiene `transicionaARectificada = false` si queda remanente.
   - Dos rectificativas parciales sucesivas cuya suma iguala el 100 % de la factura original: la segunda activa `transicionaARectificada = true` y deja `saldoPendienteCents = 0`.
   - Rectificativa `PARCIAL` que supera `importeRectificableRestanteCents` por 1 céntimo → error `CREDIT_NOTE_EXCEEDS_REMAINING`.
   - Rectificativa `TOTAL` tras una rectificativa parcial previa: rectifica exactamente el remanente al céntimo (`base + impuestos === remanente`) y activa `transicionaARectificada = true`.
   - Rectificativa sobre factura `PAGADA` (`saldoAntes = 0`): `saldoDespues = 0`, `saldoFavorClienteCents === importeRectificacionCents` (y nunca altera `PAGADA` a menos que sea rectificación del 100 %, en cuyo caso pasa a `RECTIFICADA` preservando el crédito a favor del cliente).
   - Regla `RB-07` anti-autoaprobación: mismo usuario solicitante y aprobador con `importeMonedaBaseCents = 50000` (exactamente el umbral) → permitido; con `50001` céntimos (1 céntimo sobre el umbral) → bloqueado (`SELF_APPROVAL_FORBIDDEN`); distinto aprobador con `500000` céntimos → permitido.
   - Conversión a moneda base en factura multidivisa (`CHF` → `EUR`): hereda la tasa histórica congelada de la factura original (`NFR-21`) y redondea con *half-away-from-zero*.
3. **`tests/domain/pdf-generators.test.ts`:**
   - `InvoicePdfGenerator` genera bytes válidos que comienzan por `%PDF-` y pueden reabrirse con `PDFDocument.load(bytes)` (`NFR-14`), con >= 1 página, manejando correctamente caracteres españoles (`á é í ó ú ñ Ñ €`) y caracteres fuera de WinAnsi sin lanzar errores.
   - `InvoicePdfGenerator` con 35 líneas genera múltiples páginas (`getPageCount() >= 2`) sin solapar ni fallar.
   - `InvoicePdfGenerator` en modo borrador (`esBorrador: true`) produce PDF válido distinto al legal sin exigir `numeroFactura`.
   - `CreditNotePdfGenerator` genera PDF válido recargable con `PDFDocument.load(bytes)` para rectificativas `TOTAL` y `PARCIAL`.

### 8.2. Tests de integración Workers / D1 / R2 (`tests/integration/`)

1. **`tests/integration/documents-and-pdf.test.ts`:**
   - **Emisión con PDF inmutable en R2:** emitir una factura (`POST /api/v1/invoices/:id/emit`) crea automáticamente el objeto en `env.STORAGE` bajo `invoices/{anio}/{prefijo}/{facturaId}.pdf`, fija `facturas.ruta_pdf`, crea fila `FACTURA_PDF` (`inmutable = 1`) en `documentos` con `sha256` coincidente con los bytes de R2, y registra `INVOICE_PDF_GENERATED` en auditoría.
   - **Inmutabilidad histórica (`Q-06`, `NFR-37`):** tras emitir una factura, modificar los datos fiscales del cliente y descargar de nuevo `/api/v1/invoices/:id/pdf` devuelve **exactamente los mismos bytes y SHA-256** que el PDF original; un `UPDATE` directo de `facturas.ruta_pdf` o `DELETE` en `documentos` (`inmutable = 1`) falla por trigger SQLite.
   - **Vista previa PDF previa a la emisión (`FR-58`):** `GET /api/v1/invoices/:id/preview-pdf` sobre un borrador devuelve `200 application/pdf` válido (`%PDF-`), no crea ningún objeto en R2 y no incrementa `series_numeracion.ultimo_numero`; sobre una factura ya `EMITIDA` devuelve `422`.
   - **Descarga protegida por `SecureDocumentProxy` (`FR-77`, `NFR-45`):**
     - Sin sesión → `401`.
     - `LECTOR` sobre cliente de su cartera (o delegación vigente) → `200 application/pdf` + evento `DOCUMENT_DOWNLOADED` en auditoría.
     - `LECTOR` intentando descargar el PDF o un adjunto de un cliente fuera de su cartera → `403` + evento `AUTHZ_DENIED` en auditoría.
     - `ADMINISTRADOR` sobre cualquier cliente → `200` + `DOCUMENT_DOWNLOADED`.
     - Ninguna respuesta JSON expone `r2Key`.
   - **Adjuntos en clientes, facturas y presupuestos (`FR-85`, `FR-86`):**
     - Subida válida de PDF e imagen PNG en cliente, factura y presupuesto → `201`, listado ordenado, descarga binaria idéntica byte a byte y borrado (`200`) que elimina objeto en R2 y fila en D1 + registra `DOCUMENT_UPLOADED` y `DOCUMENT_DELETED`.
     - Intento de borrar el `FACTURA_PDF` vía `DELETE /api/v1/documents/:id` (incluso como `SUPERADMINISTRADOR`) → `422 IMMUTABLE_DOCUMENT`.
     - Subida de archivo fraudulento (HTML renombrado a `.pdf`) o `> 5 MiB` → `422` y ningún objeto huérfano en R2.
2. **`tests/integration/credit-notes.test.ts`:**
   - **Flujo completo `PARCIAL`:** `LECTOR` solicita rectificativa parcial sobre factura emitida de su cartera (`201`, `PENDIENTE_APROBACION`, no consume serie `REC-2026`); `LECTOR` intenta aprobarla → `403`; `ADMINISTRADOR` aprueba y emite con `Idempotency-Key` → `200`, asigna `REC-2026-000001`, genera PDF inmutable en R2, reduce `facturas.saldo_pendiente_cents`, mantiene factura en `EMITIDA` y registra auditoría `CREDIT_NOTE_REQUESTED`, `CREDIT_NOTE_EMITTED`, `CREDIT_NOTE_PDF_GENERATED`.
   - **Idempotencia:** repetir `POST /api/v1/credit-notes/:id/approve-and-emit` con la misma `Idempotency-Key` y mismo cuerpo devuelve `200` con cabecera `Idempotency-Replayed: true` sin incrementar de nuevo `REC-2026` ni volver a descontar saldo; repetir con distinto cuerpo devuelve `409`.
   - **Flujo `TOTAL` y transición a `RECTIFICADA`:** emitir rectificativa `TOTAL` (o parcial que agota el 100 % restante) deja `saldo_pendiente_cents = 0`, transiciona la factura original a `RECTIFICADA`, registra `INVOICE_MARKED_RECTIFIED` y bloquea cualquier intento posterior de rectificar de nuevo (`422`).
   - **Regla anti-autoaprobación (`RB-07`):** `ADMINISTRADOR` solicita rectificativa de `600,00 €` (`> 500,00 €`) e intenta aprobarla él mismo → `403 SELF_APPROVAL_FORBIDDEN` + `AUTHZ_DENIED`; `SUPERADMINISTRADOR` (distinto usuario) sí puede aprobarla y emitirla (`200`).
   - **Rechazo con motivo:** `ADMINISTRADOR` rechaza una solicitud con motivo válido → estado `RECHAZADA`, no consume serie `REC-2026`, no altera saldo de la factura original y registra `CREDIT_NOTE_REJECTED`.
   - **Concurrencia optimista (`FR-74`) e inmutabilidad (`RB-14`/`RB-15`):** aprobar con `version` obsoleta devuelve `409`; `DELETE` o `UPDATE` directo sobre una rectificativa `EMITIDA` es rechazado por triggers SQLite.
   - **Aislamiento de cartera:** `LECTOR` no puede ver ni solicitar rectificativas de facturas de clientes fuera de su cartera (`403`).

### 8.3. Guion breve de verificación manual en local (`npm run dev`)
1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Iniciar sesión como `lector@turbineh.com`:
   - Abrir una factura en `BORRADOR`, pulsar **«Vista previa PDF»** y comprobar que se abre un PDF legible con marca de agua `BORRADOR - SIN VALIDEZ LEGAL` y cabecera TurbineH.
   - Abrir el modal **«Emitir factura»**, comprobar la evaluación de bloqueos/advertencias y confirmar emisión; verificar que inmediatamente aparecen los botones **«Ver PDF»** y **«Descargar PDF»** y que el PDF legal muestra el número `FAC-2026-000003`, desglose de IVA e importes exactos al céntimo.
   - En la ficha de un cliente de su cartera y en la factura emitida, subir un adjunto PDF válido, descargarlo y borrarlo; intentar subir un archivo no permitido (p. ej. `.html` o `.zip`) y comprobar el mensaje claro de validación.
3. Iniciar sesión como `admin@turbineh.com`:
   - Ir a `/facturacion/rectificativas`, abrir la rectificativa parcial pre-sembrada en `PENDIENTE_APROBACION` sobre `FAC-2026-000001`, pulsar **«Aprobar y emitir»**, confirmar y comprobar que se asigna `REC-2026-000001`, se descarga el PDF de nota de crédito en negativo y se recalcula el saldo pendiente en la ficha de `FAC-2026-000001`.
   - Solicitar como `admin@turbineh.com` una rectificativa `TOTAL` superior a `500,00 €` y verificar que la UI bloquea la autoaprobación (`RB-07`); iniciar sesión como `superadmin@turbineh.com`, aprobarla y confirmar que la factura original pasa a estado `RECTIFICADA` con saldo `0,00 €`.
   - Verificar en `/auditoria` los eventos inmutables de generación de PDF, descarga, subida/borrado de adjuntos y ciclo completo de rectificativas.
