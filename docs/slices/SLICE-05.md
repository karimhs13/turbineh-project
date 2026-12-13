# SLICE-05 — Facturación Puntual, Catálogo de Conceptos, Presupuestos y Ciclo de Vida

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-05` — Facturación Puntual, Catálogo de Conceptos, Presupuestos y Ciclo de Vida |
| **Dependencias previas** | `SLICE-01` (infraestructura Workers/D1/R2/React/Vitest, `money.ts` en céntimos enteros y puntos básicos, `datetime.ts` en UTC), `SLICE-02` (autenticación `@turbineh.com`, sesiones `HttpOnly`, RBAC jerárquico, `AuthorizationServiceProxy`, `DomainEventBus` + `AuditoriaObserver`), `SLICE-03` (`clientes`, `datos_fiscales`, `asignaciones_clientes`, `delegaciones_temporales`, `clientes_contactos`, `evaluateClientBillingReadiness()`, `canEmitBillingForClientState()`, `clientScopeCondition()`) y `SLICE-04` (`suscripciones`, `planes_tarifarios`, regla `RB-07` en `proposal-rules.ts`) |
| **Módulos UML cubiertos** | **Módulo 4 — Facturación y Documentos Contables (Parte A)** (`Factura`, `LineaFactura`, `SerieNumeracion`, `Presupuesto`, `ConceptoCatalogo`, `TasaCambioHistorica`, `EstadoFactura`, `EstadoEntrega`, `TipoFactura`, `EstadoPresupuesto`) + **Módulo 2** (`CentroCoste` en composición con `Cliente`) + soporte de configuración mínima de **Módulo 7** (`ConfiguracionEmisor` solo lectura para snapshot fiscal, divisa base y umbrales) + extensión de permisos y auditoría en **Módulo 1** (`Rol`, `AuthorizationServiceProxy`, `RegistroAuditoria`) |
| **Requisitos y reglas trazados** | `FR-05` *(creación de facturas puntuales)*, `FR-16` *(historial de facturación en ficha de cliente)*, `FR-17` *(búsqueda y filtrado de facturas)*, `FR-20` *(tests de numeración, impuestos, permisos y cambios de estado)*, `FR-22` *(categorías personalizadas)*, `FR-23` *(centros de coste por cliente)*, `FR-29` *(emisión multidivisa)*, `FR-30` *(conversión a moneda base con tabla histórica)*, `FR-31` *(trazabilidad de estado del cliente en facturación)*, `FR-32` *(verificación de datos fiscales y canales por separado)*, `FR-40` *(autoguardado de borradores)*, `FR-42` *(confirmación explícita en acciones irreversibles)*, `FR-49` *(descuentos extraordinarios, importes elevados y cambio de vencimiento)*, `FR-50` *(ciclo de vida completo de factura y estado de entrega separado)*, `FR-51` *(numeración secuencial única por serie al emitir)*, `FR-57` *(catálogo interno de conceptos reutilizables)*, `FR-58` *(vista previa previa a la emisión con bloqueos y advertencias fiscales — versión datos/resumen)*, `FR-74` *(concurrencia optimista)*, `FR-75` *(auditoría inmutable)*, `FR-86` *(presupuestos, aceptación/rechazo con evidencia y conversión trazable a factura puntual)*, `NFR-01`, `NFR-02`, `NFR-04`, `NFR-05`, `NFR-08`, `NFR-16`, `NFR-17`, `NFR-21`, `NFR-22`, `NFR-24`, `NFR-27`, `NFR-28`, `NFR-33`, `NFR-34`, `NFR-35`, `NFR-45`, `NFR-46`, `NFR-48`, `NFR-49`, `NFR-50`, `RB-01`, `RB-04`, `RB-07`, `RB-12`, `RB-14`, `RB-15`, `RB-16`, `RB-21`, `RB-22`, `RB-26`, `RB-28`, `RB-30`, `RB-34`, `A-02`, `A-04`, `A-07`, `A-09` |
| **Patrones GoF en este slice** | **Builder** (`FacturaBuilder` para construir de forma consistente borradores, conversiones de presupuesto y snapshots de emisión), **State** (`IFacturaState` con las 9 clases concretas `BorradorState`, `PendienteAprobacionState`, `ListaParaEmitirState`, `EmitidaState`, `VencidaState`, `PagadaState`, `AnuladaState`, `RectificadaState`, `IncobrableState` sobre la entidad `Factura`), **Facade** (`FacturacionFacade` coordinando validación de periodo/cliente/fiscalidad/tasa de cambio, cálculo, numeración atómica, idempotencia y auditoría), más integración obligatoria con **Proxy** (`AuthorizationServiceProxy`) y **Observer** (`DomainEventBus` + `AuditoriaObserver`) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Habilitar el núcleo contable de **InvoiceH** con garantías legales verificables: catálogo de conceptos reutilizables (`ConceptoCatalogo`), categorías personalizadas inmutables en histórico (`CategoriaFactura`), centros de coste vinculados al cliente (`CentroCoste`), tabla histórica de tipos de cambio (`TasaCambioHistorica`), ciclo completo de `Presupuesto` (con aceptación/rechazo documentado y conversión trazable 1:1 a factura puntual), creación y edición de facturas puntuales mediante `FacturaBuilder`, control polimórfico del ciclo de vida completo con `FacturaState`, flujo de aprobación con regla anti-autoaprobación (`RB-07`) para descuentos extraordinarios, importes elevados o cambios manuales de vencimiento (`FR-49`/`RB-16`), y emisión atómica sin saltos ni duplicados (`SerieNumeracion`, `Idempotency-Key`) congelando snapshot fiscal (emisor + receptor), categoría, divisa y tasa de cambio a moneda base (`EUR`).

### 2.2. Qué entra exactamente en `SLICE-05`
1. **Persistencia D1 y esquema Drizzle (migración `0006`):**
   - Migración `migrations/0006_billing_core.sql` y esquema `src/infrastructure/db/schema/billing.ts` con las tablas:
     - `configuracion_emisor` (registro de emisor sintético TurbineH S.L. para snapshot fiscal sin hardcodear en código, `NFR-16`/`A-02`, de solo lectura en este slice).
     - `conceptos_catalogo` (`FR-57`).
     - `categorias_factura` (`FR-22`, `NFR-17`).
     - `centros_coste` (`FR-23`, composición `Cliente 1 *-- 0..* CentroCoste`).
     - `tasas_cambio_historicas` (`FR-29`, `FR-30`, `NFR-21`, `A-04`), con tasa en **micros enteros** (`tasa_micros INTEGER`, escala `1_000_000`, cero floats).
     - `series_numeracion` (`FR-51`, `NFR-34`, `RB-14`).
     - `presupuestos` (`FR-86`, `RB-34`).
     - `facturas` (`FR-05`, `FR-50`, `FR-51`, `RB-12`, `RB-14`, `RB-15`).
     - `lineas_factura` con restricción SQL `CHECK` XOR exigida por el UML (cada línea pertenece a una `Factura` o a un `Presupuesto`, nunca a ambos).
     - `idempotency_keys` (`NFR-24`, Invariante #8) para proteger operaciones críticas (emisión de factura y conversión de presupuesto).
   - **Triggers SQLite de inmutabilidad en D1:**
     - `trg_facturas_no_delete_issued`: bloquea físicamente `DELETE` sobre cualquier factura con `numero_factura IS NOT NULL` o `estado <> 'BORRADOR'` (`RB-14`).
     - `trg_facturas_immutable_after_issue`: bloquea físicamente `UPDATE` de campos legales congelados (`numero_factura`, `cliente_id`, `datos_fiscales_emision`, `categoria_nombre_snapshot`, `divisa`, importes, tasa de cambio snapshot) o regresión de estado a pre-emisión una vez emitido el documento (`RB-15`, `NFR-17`, `NFR-21`, `NFR-33`).
     - `trg_lineas_no_modify_frozen` y `trg_lineas_no_delete_frozen`: bloquean `UPDATE`/`DELETE` sobre líneas pertenecientes a facturas fuera de `BORRADOR` o presupuestos fuera de `BORRADOR`.
   - Actualización idempotente de `seeds/seed.sql` (`schema_version = '0006'`) con emisor TurbineH, 5 conceptos de catálogo, 4 categorías, 4 centros de coste, 6 tasas de cambio históricas (`CHF`/`GBP`/`USD` → `EUR`), 3 series (`FAC-2026`, `PRE-2026`, `REC-2026`), 3 presupuestos (borrador, enviado, aceptado), 4 facturas (emitida en `EUR`, emitida multidivisa en `CHF`, borrador, pendiente de aprobación) y sus líneas.
2. **Catálogo de conceptos, categorías personalizadas, centros de coste, tasas de cambio y series:**
   - CRUD completo de `ConceptoCatalogo` (`catalog.manage` para `ADMINISTRADOR`+, `catalog.read` para todos). Editar/desactivar un concepto **nunca** altera presupuestos ni facturas previas (`NFR-33`).
   - CRUD de `CategoriaFactura` (`billing.categories.manage` para `ADMINISTRADOR`+, `billing.categories.read` para todos). Renombrar o desactivar una categoría **jamás** altera `categoria_nombre_snapshot` en facturas ya emitidas (`NFR-17`).
   - Gestión de `CentroCoste` por cliente (`/api/v1/clients/:clientId/cost-centers`, accesible según cartera/delegación). Al asociar a una factura o presupuesto, el centro de coste debe estar activo y pertenecer exactamente al mismo cliente.
   - Alta y consulta de `TasaCambioHistorica` (`exchange_rates.manage` para `ADMINISTRADOR`+, `exchange_rates.read` para todos). Registro histórico inmutable (no se editan tasas pasadas; nuevas fechas añaden nuevos registros).
   - Consulta y alta/activación de `SerieNumeracion` (`billing.series.read` para todos, `billing.series.manage` exclusivo `SUPERADMINISTRADOR`).
3. **Presupuestos y conversión trazable a factura puntual (`FR-86`, `RB-34`):**
   - Creación en `BORRADOR` asignando número correlativo propio `PRE-{anio}-{000001}` desde la serie `PRESUPUESTO` (sin tocar jamás la serie `FACTURA`).
   - Edición de cabecera y líneas en `BORRADOR` (con `version` optimista → `409 Conflict`).
   - Ciclo de estados: `BORRADOR` → `ENVIADO` → `ACEPTADO` (exige evidencia textual de aceptación y vigencia `fechaValidez >= today`) / `RECHAZADO` (exige motivo) / `CADUCADO`.
   - Conversión `ACEPTADO` → nueva `Factura` puntual en `BORRADOR` (`POST /api/v1/quotes/:id/convert` con soporte `Idempotency-Key`), dejando el `Presupuesto` original **intacto** en el histórico y garantizando conversión única 1:1 (`409 Conflict` si ya fue convertido).
4. **Motor de cálculo al céntimo, `FacturaBuilder`, `FacturaState` y `FacturacionFacade`:**
   - Aritmética 100 % entera en céntimos (`Cents`), cantidades `cantidadX100`, porcentajes en puntos básicos (`BasisPoints`) y tasas de cambio en micros (`RateMicros = 1_000_000`) usando exclusivamente `BigInt` con redondeo *half-away-from-zero* (`NFR-22`, Invariante #1).
   - `FacturaBuilder`: construcción fluida y validación integral de borradores, facturas convertidas desde presupuesto y snapshots de emisión.
   - `FacturaState`: las 9 clases de estado polimórficas con reglas estrictas de transición (`BORRADOR`, `PENDIENTE_APROBACION`, `LISTA_PARA_EMITIR`, `EMITIDA`, `VENCIDA`, `PAGADA`, `ANULADA`, `RECTIFICADA`, `INCOBRABLE`).
   - Flujo de aprobación integrado (`FR-49`, `RB-07`, `RB-16`): evaluación automática de si una factura requiere aprobación (importe en moneda base `> 500000` céntimos / `5.000,00 €`, descuento extraordinario `> 1500` bps / `15,00 %` en alguna línea o en el total bruto, o modificación manual de la fecha de vencimiento respecto al acuerdo del cliente `RB-21`). Si requiere aprobación, bloquea emisión directa y exige pasar por `PENDIENTE_APROBACION` → aprobación por `ADMINISTRADOR`+ con bloqueo **anti-autoaprobación (`RB-07`)** si el aprobador coincide con el solicitante y se supera el umbral (`50000` céntimos o descuento extraordinario).
   - **Previsualización previa a la emisión (`FR-58`, `FR-31`, `FR-32`, `RB-04`):** endpoint `GET /api/v1/invoices/:id/emission-preview` que devuelve desglose fiscal exacto, equivalencia en moneda base, tasa de cambio que se congelará, siguiente serie activa, lista de `bloqueos[]` (impiden emitir) y lista de `advertencias[]` (p. ej. cliente sin correo electrónico utilizable → no bloquea emisión y deja `estadoEntrega = 'PENDIENTE'`, `FR-32`).
   - **Emisión atómica (`FR-51`, `NFR-34`, `RB-12`, `RB-14`, `NFR-24`):** `POST /api/v1/invoices/:id/emit` con cabecera `Idempotency-Key`, guarda `IAccountingPeriodGuard` (lista para `SLICE-12`), incremento atómico de `series_numeracion` + transición a `EMITIDA` dentro de un único `db.$client.batch(...)` en D1 sin saltos ni duplicados incluso ante colisiones concurrentes, congelando `datosFiscalesEmision` (emisor + receptor), `categoriaNombreSnapshot`, `centroCosteNombreSnapshot` y `tasaCambioMicrosSnapshot`.
   - Transición determinista `EMITIDA` → `VENCIDA` cuando `fechaVencimiento < today` y `saldoPendienteCents > 0`.
   - Eliminación física permitida **solo** en `BORRADOR` (`DELETE /api/v1/invoices/:id`); cualquier intento sobre una factura emitida devuelve `422` (`RB-14`).
5. **Seguridad centralizada (`Proxy`) y Auditoría (`Observer`):**
   - Extensión de `PERMISOS`, `Rol`, `AUDIT_ACTIONS`, `AUDIT_ENTITIES` y `AuthorizationServiceProxy` (`NFR-45`): `LECTOR` solo ve y opera facturas, presupuestos y centros de coste de clientes en su cartera o delegaciones vigentes (`clientScopeCondition()` / `canAccessClient()`); `ADMINISTRADOR` tiene alcance global, aprueba facturas y gestiona catálogo/categorías/tasas; `SUPERADMINISTRADOR` hereda todo y gobierna series de numeración.
6. **Interfaz React + Tailwind CSS responsive (`NFR-01`, `NFR-02`, `NFR-28`, `NFR-48`, `NFR-49`):**
   - Activación de la sección «Facturación» en `Layout.tsx` (`/facturacion`).
   - Vistas: `/facturacion`, `/facturacion/nueva`, `/facturacion/:id`, `/facturacion/:id/editar`, `/facturacion/presupuestos`, `/facturacion/presupuestos/nuevo`, `/facturacion/presupuestos/:id`, `/facturacion/presupuestos/:id/editar`, `/facturacion/catalogo` (pestañas Conceptos, Categorías, Tasas de cambio, Series) + integración de **Centros de coste** y **Facturas/Presupuestos recientes** en `/clientes/:id`.

### 2.3. Qué queda explícitamente FUERA de `SLICE-05`
- **NO** generar archivos PDF con `pdf-lib`, subir/descargar objetos en Cloudflare R2 ni implementar `SecureDocumentProxy` o `DocumentoAdjunto` (corresponde a `SLICE-06`). En `SLICE-05`, `facturas.ruta_pdf` se conserva en el esquema como `NULL` hasta `SLICE-06`, y `presupuestos.evidencia_aceptacion` registra evidencia textual/referencia verificable (en `SLICE-06` podrá además vincularse a un adjunto binario en R2).
- **NO** implementar `FacturaRectificativa` (emisión de notas de crédito / rectificativas totales o parciales, corresponde a `SLICE-06`). El estado `RectificadaState` existe en `FacturaState` pero no se expone ningún endpoint HTTP de rectificación en este slice.
- **NO** enviar correos electrónicos ni mensajes de WhatsApp, ni implementar `CalendarioLaboral`, `PlantillaNotificacion`, `RegistroEnvio` ni `IntentoEnvio` (corresponde a `SLICE-07`). Todas las facturas emitidas en `SLICE-05` nacen con `estado_entrega = 'PENDIENTE'`.
- **NO** implementar `TareaBatchTemplate`, `FacturacionMensualBatch` (emisión automática día 1 de suscripciones) ni lógica de Cron en `scheduled()` (corresponde a `SLICE-08`). En `SLICE-05` solo se crean facturas de tipo `PUNTUAL` por API/UI (las columnas `tipo` y `suscripcion_id` ya quedan preparadas para `SLICE-08` y `SLICE-12`).
- **NO** implementar `EventoCobro`, `ConciliacionPago`, `DiscrepanciaCobro`, `IncidenciaFacturacion` ni `ExpedienteIncobrable` (corresponde a `SLICE-09`). Los estados `PagadaState` e `IncobrableState` existen y se prueban en el dominio (`FacturaState`), pero **no** se exponen endpoints para marcar manualmente una factura como `PAGADA` o `INCOBRABLE` sin verificación de cobro o expediente aprobado (`RB-22`, `Q-07`).
- **NO** implementar la bandeja transversal `SolicitudAprobacion`, patrón `Command`, `NotificacionInterna`, `ComentarioInterno` ni «Trabajo Diario» (corresponde a `SLICE-10`). En `SLICE-05` las facturas gestionan su propio estado `PENDIENTE_APROBACION` con los campos de solicitud/resolución y `RB-07`/`RB-16`.
- **NO** implementar el Dashboard financiero ejecutivo, informes CSV/PDF ni búsqueda global (`SLICE-11`).
- **NO** implementar edición de `ConfiguracionEmisor` (`ConfiguracionEmisorCache` Singleton), `PeriodoContable` (cierre/reapertura), paquetes de gestoría ni importación de facturas `MIGRADA` (`SLICE-12`). En `SLICE-05` se provee la tabla `configuracion_emisor` pre-seeded en lectura y el puerto `IAccountingPeriodGuard` con implementación por defecto abierta.
- **NO** romper ni modificar el comportamiento ni los tests existentes de `SLICE-01`, `SLICE-02`, `SLICE-03` ni `SLICE-04`.

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0006_billing_core.sql`)

> **Nota sobre numeración:** el repositorio contiene `0001_init_system.sql` hasta `0005_plans_tiers_subscriptions.sql`, por lo que esta migración debe nombrarse exactamente `migrations/0006_billing_core.sql`.

```sql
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
```

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/billing.ts`)
- Crear `src/infrastructure/db/schema/billing.ts` mapeando con `sqliteTable` exactamente las 10 tablas de `0006_billing_core.sql` (`configuracionEmisor`, `categoriasFactura`, `conceptosCatalogo`, `centrosCoste`, `tasasCambioHistoricas`, `seriesNumeracion`, `presupuestos`, `facturas`, `lineasFactura`, `idempotencyKeys`) con nombres `camelCase` en TypeScript y `snake_case` exactos en SQL.
- Exportar `export * from './billing';` en `src/infrastructure/db/schema/index.ts`.

### 3.3. Almacenamiento R2
- En `SLICE-05` **no se leen ni escriben objetos en R2** (`facturas.ruta_pdf` queda `NULL` hasta `SLICE-06`). No se modifica `wrangler.jsonc`.

### 3.4. Datos sintéticos de seed (`seeds/seed.sql`)
Ampliar `seeds/seed.sql` de forma 100 % idempotente (`INSERT OR REPLACE` para `system_meta` / `configuracion_emisor` e `INSERT OR IGNORE` para el resto), actualizando `system_meta.schema_version = '0006'` y añadiendo:

1. **`configuracion_emisor`** (`id = 'default'`):
   - `TurbineH Energía y Servicios S.L.`, CIF sintético `B-29999999`, `Parque Tecnológico de Andalucía, Calle Ficticia 100`, `29590`, `Málaga`, `ES`, `divisa_base = 'EUR'`, `facturacion@turbineh.com`, `+34951000100`, `plazo_pago_defecto_dias = 30`, `umbral_aprobacion_importe_cents = 500000`, `umbral_aprobacion_descuento_bps = 1500`, `umbral_autoaprobacion_cents = 50000`.
2. **`categorias_factura`** (prefijo `61000000-...`):
   - `Servicios recurrentes`, `Mantenimiento puntual`, `Consultoría técnica`, `Hardware y sensórica`.
3. **`conceptos_catalogo`** (prefijo `60000000-...`):
   - `CON-AUD`: Auditoría técnica de turbina (`120000` céntimos = 1.200,00 €, IVA 2100 bps, categoría `Consultoría técnica`).
   - `CON-MNT`: Mantenimiento correctivo in situ (`45000` céntimos = 450,00 €, IVA 2100 bps, categoría `Mantenimiento puntual`).
   - `CON-IOT`: Kit sensor IoT de vibración (`85000` céntimos = 850,00 €, IVA 2100 bps, categoría `Hardware y sensórica`).
   - `CON-ING`: Hora de ingeniería especializada (`9500` céntimos = 95,00 €, IVA 2100 bps, categoría `Consultoría técnica`).
   - `CON-LEG`: Revisión de firmware legado (`30000` céntimos = 300,00 €, `activo = 0` para demostrar concepto desactivado).
4. **`centros_coste`** (prefijo `62000000-...`):
   - Norte Solar (`20000000-...0001`): `PRY-SOL-01` («Planta Fotovoltaica Axarquía»), `PRY-SOL-02` («Subestación Sur»).
   - Alba Logística (`20000000-...0002`): `PRY-LOG-01` («Centro Distribución Madrid»).
   - Helvetia Cloud (`20000000-...0003`): `PRY-ZRH-01` («Data Center Zürich Tier IV»).
5. **`tasas_cambio_historicas`** (prefijo `63000000-...`):
   - `CHF` → `EUR`: `2026-09-01` (`1045000`, 1 CHF = 1,045000 EUR) y `2026-12-01` (`1062500`, 1 CHF = 1,062500 EUR).
   - `GBP` → `EUR`: `2026-09-01` (`1175000`) y `2026-12-01` (`1190000`).
   - `USD` → `EUR`: `2026-09-01` (`915000`) y `2026-12-01` (`928000`).
6. **`series_numeracion`** (prefijo `64000000-...`):
   - `64000000-...0001`: `anio = 2026`, `tipo_documento = 'FACTURA'`, `prefijo = 'FAC'`, `ultimo_numero = 2`, `activa = 1`.
   - `64000000-...0002`: `anio = 2026`, `tipo_documento = 'PRESUPUESTO'`, `prefijo = 'PRE'`, `ultimo_numero = 3`, `activa = 1`.
   - `64000000-...0003`: `anio = 2026`, `tipo_documento = 'RECTIFICATIVA'`, `prefijo = 'REC'`, `ultimo_numero = 0`, `activa = 1`.
7. **`presupuestos`** (prefijo `65000000-...`, con sus `lineas_factura` `67000000-...`):
   - `PRE-2026-000001` (`ACEPTADO`, Norte Solar, cartera Lucía, evidencia de aceptación registrada, aún no convertido → listo para probar conversión 1:1 en demo).
   - `PRE-2026-000002` (`ENVIADO`, Alba Logística, cartera Lucía, `fecha_validez = '2027-01-31'` → listo para aceptar/rechazar en demo).
   - `PRE-2026-000003` (`BORRADOR`, Helvetia Cloud, cartera Javier, divisa `CHF`).
8. **`facturas`** (prefijo `66000000-...`, con sus `lineas_factura` `67000000-...`):
   - `66000000-...0001` (`FAC-2026-000001`, `EMITIDA`, `PUNTUAL`, Norte Solar, cartera Lucía, `EUR`, fecha emisión `2026-11-15`, vencimiento `2026-12-15`, snapshot fiscal completo, categoría `Mantenimiento puntual`, centro de coste `Planta Fotovoltaica Axarquía`, tasa `1_000_000`, `importe_total_cents = 163350`, `saldo_pendiente_cents = 163350`).
   - `66000000-...0002` (`FAC-2026-000002`, `EMITIDA`, `PUNTUAL`, Helvetia Cloud, cartera Javier, `CHF`, fecha emisión `2026-11-20`, vencimiento `2027-01-04`, tasa histórica de `2026-09-01` `1045000` congelada → permite demostrar `NFR-21` frente a la tasa más reciente de `2026-12-01` `1062500`!).
   - `66000000-...0003` (`BORRADOR`, `numero_factura = NULL`, Alba Logística, cartera Lucía, `EUR`, lista para editar o emitir en vivo).
   - `66000000-...0004` (`PENDIENTE_APROBACION`, `numero_factura = NULL`, Norte Solar, cartera Lucía, `EUR`, importe elevado / descuento extraordinario 20 % solicitada por Lucía → lista para aprobar por Carlos Mendoza `admin@turbineh.com` o demostrar rechazo).

> **Importante para `seeds/seed.sql`:** insertar siempre las líneas `lineas_factura` mediante `INSERT OR IGNORE` (el trigger solo protege `UPDATE` y `DELETE`, nunca `INSERT`, evitando conflictos en re-ejecución idempotente).

---

## 4. Contratos REST (Hono) y validación (Zod)

Todas las rutas requieren sesión autenticada (`authSession` middleware, `401` si falta/expira) y pasan **obligatoriamente** por `AuthorizationServiceProxy` (`NFR-45`). Ningún handler ejecuta consultas directas a D1 ni evalúa roles manualmente.

### 4.1. Tabla de endpoints REST (`/api/v1/...`)

#### A. Configuración de facturación, Catálogo, Categorías, Tasas de cambio y Series

| Método | Ruta | Permiso requerido | Alcance | Respuestas |
|---|---|---|---|---|
| `GET` | `/api/v1/billing/config` | `invoices.read` | Global (solo lectura: datos emisor, `divisaBase`, plazo defecto, umbrales) | `200`, `401`, `403` |
| `GET` | `/api/v1/catalog/concepts` | `catalog.read` | Global (filtros `search`, `activo`, `categoriaId`, paginado) | `200`, `400`, `401`, `403` |
| `POST` | `/api/v1/catalog/concepts` | `catalog.manage` | `ADMINISTRADOR`+ | `201`, `400`, `401`, `403`, `409` *(código duplicado)* |
| `PATCH` | `/api/v1/catalog/concepts/:id` | `catalog.manage` | `ADMINISTRADOR`+ (exige `version`) | `200`, `400`, `401`, `403`, `404`, `409` |
| `POST` | `/api/v1/catalog/concepts/:id/deactivate` | `catalog.manage` | `ADMINISTRADOR`+ (exige `version`, `motivo`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/catalog/concepts/:id/reactivate` | `catalog.manage` | `ADMINISTRADOR`+ (exige `version`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/billing/categories` | `billing.categories.read` | Global (filtro `activa`) | `200`, `401`, `403` |
| `POST` | `/api/v1/billing/categories` | `billing.categories.manage` | `ADMINISTRADOR`+ | `201`, `400`, `401`, `403`, `409` *(nombre duplicado)* |
| `PATCH` | `/api/v1/billing/categories/:id` | `billing.categories.manage` | `ADMINISTRADOR`+ (exige `version`; no altera histórico `NFR-17`) | `200`, `400`, `401`, `403`, `404`, `409` |
| `POST` | `/api/v1/billing/categories/:id/deactivate` | `billing.categories.manage` | `ADMINISTRADOR`+ (exige `version`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/billing/categories/:id/reactivate` | `billing.categories.manage` | `ADMINISTRADOR`+ (exige `version`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/billing/exchange-rates` | `exchange_rates.read` | Global (filtros `divisaOrigen`, `divisaDestino`, paginado) | `200`, `400`, `401`, `403` |
| `POST` | `/api/v1/billing/exchange-rates` | `exchange_rates.manage` | `ADMINISTRADOR`+ (alta histórica inmutable; no altera facturas emitidas) | `201`, `400`, `401`, `403`, `409` *(par+fecha duplicado)*, `422` |
| `GET` | `/api/v1/billing/series` | `billing.series.read` | Global (filtros `anio`, `tipoDocumento`, `activa`) | `200`, `400`, `401`, `403` |
| `POST` | `/api/v1/billing/series` | `billing.series.manage` | `SUPERADMINISTRADOR` | `201`, `400`, `401`, `403`, `409` *(serie duplicada)* |
| `PATCH` | `/api/v1/billing/series/:id` | `billing.series.manage` | `SUPERADMINISTRADOR` (solo activar/desactivar `activa`) | `200`, `400`, `401`, `403`, `404`, `422` |

#### B. Centros de coste por cliente (`FR-23`, extendiendo `/api/v1/clients`)

| Método | Ruta | Permiso requerido | Alcance | Respuestas |
|---|---|---|---|---|
| `GET` | `/api/v1/clients/:clientId/cost-centers` | `clients.read` | Cartera + delegaciones vigentes (`clients.read_all` global) | `200`, `401`, `403`, `404` |
| `POST` | `/api/v1/clients/:clientId/cost-centers` | `clients.update` | Cartera + delegaciones vigentes (`clients.update_all` global) | `201`, `400`, `401`, `403`, `404`, `409` |
| `PATCH` | `/api/v1/clients/:clientId/cost-centers/:costCenterId` | `clients.update` | Cartera + delegaciones vigentes (exige `version`) | `200`, `400`, `401`, `403`, `404`, `409` |
| `POST` | `/api/v1/clients/:clientId/cost-centers/:costCenterId/deactivate` | `clients.update` | Cartera + delegaciones vigentes (exige `version`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/clients/:clientId/cost-centers/:costCenterId/reactivate` | `clients.update` | Cartera + delegaciones vigentes (exige `version`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |

#### C. Presupuestos (`FR-86`, `RB-34`)

| Método | Ruta | Permiso requerido | Alcance / Idempotencia | Respuestas |
|---|---|---|---|---|
| `GET` | `/api/v1/quotes` | `quotes.read` | `LECTOR`: cartera + delegaciones vigentes; `ADMIN`+: global. Filtros: `search`, `clienteId`, `estado`, `divisa`, `fechaDesde`, `fechaHasta`, paginado | `200`, `400`, `401`, `403` |
| `POST` | `/api/v1/quotes` | `quotes.create` | Cliente en cartera/delegación (`quotes.update_all` global). Asigna número atómico `PRE-{anio}-{000001}` | `201`, `400`, `401`, `403`, `404`, `422` |
| `GET` | `/api/v1/quotes/:id` | `quotes.read` | Cartera + delegaciones vigentes (`quotes.read_all` global) | `200`, `401`, `403`, `404` |
| `PATCH` | `/api/v1/quotes/:id` | `quotes.update` | Solo en `BORRADOR`, exige `version` (`409` en colisión) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/quotes/:id/send` | `quotes.update` | `BORRADOR` → `ENVIADO`, exige `version` | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/quotes/:id/accept` | `quotes.update` | `ENVIADO` → `ACEPTADO`, exige `version` y `evidenciaAceptacion` (mín. 5 chars); bloquea si caducado | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/quotes/:id/reject` | `quotes.update` | `BORRADOR`/`ENVIADO` → `RECHAZADO`, exige `version` y `motivo` (mín. 5 chars) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/quotes/:id/expire` | `quotes.update` | `BORRADOR`/`ENVIADO` → `CADUCADO`, exige `version` | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/quotes/:id/convert` | `invoices.create` | `ACEPTADO` → crea nueva `Factura` puntual en `BORRADOR` (1:1). Soporta cabecera `Idempotency-Key` | `201` *(o replay `201`)*, `400`, `401`, `403`, `404`, `409` *(ya convertido o clave reutilizada)*, `422` |

#### D. Facturas (`FR-05`, `FR-17`, `FR-49`, `FR-50`, `FR-51`, `FR-58`, `RB-07`, `RB-14`, `RB-15`)

| Método | Ruta | Permiso requerido | Alcance / Idempotencia | Respuestas |
|---|---|---|---|---|
| `GET` | `/api/v1/invoices` | `invoices.read` | `LECTOR`: cartera + delegaciones vigentes; `ADMIN`+: global. Filtros (`FR-17`): `search`, `clienteId`, `estado`, `estadoEntrega`, `tipo`, `sector`, `categoriaId`, `divisa`, `fechaEmisionDesde`, `fechaEmisionHasta`, `soloPendientesAprobacion`, paginado | `200`, `400`, `401`, `403` |
| `POST` | `/api/v1/invoices` | `invoices.create` | Crea factura `PUNTUAL` en `BORRADOR` (sin consumir serie). Cliente en cartera/delegación (`invoices.update_all` global) | `201`, `400`, `401`, `403`, `404`, `422` |
| `GET` | `/api/v1/invoices/:id` | `invoices.read` | Cartera + delegaciones vigentes (`invoices.read_all` global). Incluye líneas, desglose IVA, snapshot fiscal, trazabilidad de presupuesto y `operacionesPermitidas` | `200`, `401`, `403`, `404` |
| `PATCH` | `/api/v1/invoices/:id` | `invoices.update` | Solo en `BORRADOR`, exige `version` (`409` en colisión; `422` `RB-15` si no es `BORRADOR`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `DELETE` | `/api/v1/invoices/:id` | `invoices.update` | Solo en `BORRADOR` sin número oficial (`422` `RB-14` en `EMITIDA` o cualquier estado con número) | `200`, `401`, `403`, `404`, `422` |
| `GET` | `/api/v1/invoices/:id/emission-preview` | `invoices.read` | Previsualización sin efectos secundarios (`FR-58`): totales, desglose IVA, snapshot emisor+receptor previsto, tasa de cambio a aplicar, serie activa, `requiereAprobacion`, `bloqueos[]`, `advertencias[]`, `puedeEmitir` | `200`, `401`, `403`, `404`, `422` *(si ya fue emitida/anulada)* |
| `POST` | `/api/v1/invoices/:id/request-approval` | `invoices.update` | `BORRADOR` → `PENDIENTE_APROBACION`, exige `version` y `motivo` (mín. 5 chars) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/invoices/:id/approve` | `invoices.approve` | `ADMINISTRADOR`+. `PENDIENTE_APROBACION` → `LISTA_PARA_EMITIR`, exige `version`. Aplica **bloqueo anti-autoaprobación (`RB-07`)** → `403` + `AUTHZ_DENIED` | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/invoices/:id/reject-approval` | `invoices.approve` | `ADMINISTRADOR`+. `PENDIENTE_APROBACION` → `BORRADOR`, exige `version` y `comentarios` (mín. 5 chars) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/invoices/:id/mark-ready` | `invoices.update` | `BORRADOR` → `LISTA_PARA_EMITIR` (bloquea `422` si `requiereAprobacion === true`), exige `version` | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/invoices/:id/return-to-draft` | `invoices.update` | `LISTA_PARA_EMITIR` → `BORRADOR`, exige `version` y `motivo` opcional | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/invoices/:id/emit` | `invoices.emit` | `BORRADOR` *(si no requiere aprobación)* o `LISTA_PARA_EMITIR` → `EMITIDA`. Asigna número atómico sin saltos, congela snapshot fiscal/categoría/tasa. Exige `version`, `confirmarEmisionIrreversible: true` (`FR-42`) y soporta cabecera **`Idempotency-Key`** (`NFR-24`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/invoices/:id/cancel` | `invoices.update` | Solo estados pre-emisión (`BORRADOR`, `PENDIENTE_APROBACION`, `LISTA_PARA_EMITIR`) → `ANULADA`, exige `version` y `motivo` (mín. 5 chars). En `EMITIDA`+ devuelve `422` (`RB-15`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/invoices/:id/mark-overdue` | `invoices.update` | `EMITIDA` → `VENCIDA` únicamente si `fechaVencimiento < today` y `saldoPendienteCents > 0`, exige `version` | `200`, `400`, `401`, `403`, `404`, `409`, `422` |

### 4.2. Esquemas Zod compartidos (`src/shared/schemas/`)

Crear tres archivos de esquemas compartidos con mensajes de validación claros en español (`NFR-49`):

1. **`src/shared/schemas/billing-catalog.ts`:**
   - `CreateConceptRequestSchema`:
     - `codigo`: `z.string().trim().min(2).max(32).regex(/^[A-Z0-9_-]+$/i)` (normalizado a mayúsculas).
     - `nombre`: `z.string().trim().min(2).max(120)`.
     - `descripcion`: `z.string().trim().min(3).max(500)`.
     - `precioBaseCents`: `z.number().int().min(0).max(1_000_000_000)`.
     - `divisa`: `z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('EUR')`.
     - `impuestoDefectoBps`: `z.number().int().min(0).max(10_000).default(2100)`.
     - `categoriaFacturaId`: `z.string().uuid().nullable().optional()`.
   - `UpdateConceptRequestSchema`: campos editables + `version: z.number().int().min(1)`.
   - `CreateBillingCategoryRequestSchema` (`nombre` 2..80, `descripcion` opcional <= 300), `UpdateBillingCategoryRequestSchema` (+ `version`).
   - `CreateCostCenterRequestSchema` (`codigo` 2..32 alfanumérico/`-`/`_`, `nombre` 2..120, `descripcion` opcional <= 300), `UpdateCostCenterRequestSchema` (+ `version`).
   - `CreateExchangeRateRequestSchema`:
     - `divisaOrigen`: `z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/)`.
     - `divisaDestino`: `z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('EUR')`.
     - `tasaMicros`: `z.number().int().min(1).max(1_000_000_000_000)` *(o helper `parseRateToMicros` en cliente para convertir `"1.0625"` sin float a `1062500`)*.
     - `fechaRegistro`: `BusinessDateSchema` (`YYYY-MM-DD`, validado con `parseBusinessDate`).
     - `fuente`: `z.string().trim().max(150).nullable().optional()`.
   - `CreateSeriesRequestSchema`: `anio` (`2000..9999`), `tipoDocumento` (`'FACTURA' | 'RECTIFICATIVA' | 'PRESUPUESTO'`), `prefijo` (`2..12` caracteres `A-Z0-9`, normalizado a mayúsculas).
   - `UpdateSeriesRequestSchema`: `activa: z.boolean()`.
   - DTOs públicos (`BillingConfigPublic`, `ConceptoCatalogoPublic`, `CategoriaFacturaPublic`, `CentroCostePublic`, `TasaCambioPublic`, `SerieNumeracionPublic`).

2. **`src/shared/schemas/quotes.ts`:**
   - `DocumentLineInputSchema` (reutilizado por `quotes.ts` e `invoices.ts`):
     - `conceptoCatalogoId`: `z.string().uuid().nullable().optional()`.
     - `descripcion`: `z.string().trim().min(2, 'La descripción de la línea es obligatoria.').max(300)`.
     - `cantidadX100`: `z.number().int().min(1, 'La cantidad debe ser mayor que cero.').max(100_000_000)`.
     - `precioUnitarioCents`: `z.number().int().min(0, 'El precio unitario no puede ser negativo.').max(1_000_000_000)`.
     - `descuentoBps`: `z.number().int().min(0).max(10_000, 'El descuento debe estar entre 0 % y 100 %.').default(0)`.
     - `impuestoBps`: `z.number().int().min(0).max(10_000, 'El impuesto debe estar entre 0 % y 100 %.').default(2100)`.
   - `CreateQuoteRequestSchema`: `clienteId` (UUID), `fechaCreacion` (`BusinessDate` opcional, por defecto hoy UTC), `fechaValidez` (`BusinessDate`, `>= fechaCreacion`), `divisa` (3 letras ISO-4217 opcional, por defecto la fiscal del cliente), `categoriaFacturaId` opcional, `centroCosteId` opcional, `notas` opcional (<= 1000), `lineas: z.array(DocumentLineInputSchema).min(1, 'Debe añadir al menos una línea al presupuesto.').max(100)`.
   - `UpdateQuoteRequestSchema`: campos editables + `version: z.number().int().min(1)`.
   - `AcceptQuoteRequestSchema`: `version`, `evidenciaAceptacion: z.string().trim().min(5, 'Registre la evidencia de aceptación del cliente (mínimo 5 caracteres).').max(500)`.
   - `RejectQuoteRequestSchema`: `version`, `motivo: z.string().trim().min(5, 'Indique el motivo del rechazo (mínimo 5 caracteres).').max(500)`.
   - `ConvertQuoteRequestSchema`: `fechaVencimiento` opcional, `notas` opcional.
   - `QuotesListQuerySchema` (heredando `PaginationQuerySchema`).
   - `QuoteSummary`, `QuoteDetail` (incluyendo `facturaConvertidaId`, `facturaConvertidaNumero`, `caducadoPorFecha`, `desgloseImpuestos`, `lineas`).

3. **`src/shared/schemas/invoices.ts`:**
   - Enums Zod exactos del UML:
     - `EstadoFacturaSchema = z.enum(['BORRADOR', 'PENDIENTE_APROBACION', 'LISTA_PARA_EMITIR', 'EMITIDA', 'VENCIDA', 'PAGADA', 'ANULADA', 'RECTIFICADA', 'INCOBRABLE'])`.
     - `EstadoEntregaSchema = z.enum(['PENDIENTE', 'ENTREGADA', 'PARCIAL', 'FALLIDA'])`.
     - `TipoFacturaSchema = z.enum(['RECURRENTE', 'PUNTUAL', 'MIGRADA'])`.
   - `CreateInvoiceRequestSchema`: `clienteId`, `divisa` opcional (por defecto divisa fiscal del cliente), `categoriaFacturaId` opcional, `centroCosteId` opcional, `fechaEmisionPrevista` (`BusinessDate` opcional, por defecto hoy UTC), `fechaVencimiento` (`BusinessDate` opcional; si se omite se calcula como `fechaEmisionPrevista + (cliente.condicionesPagoDias ?? emisor.plazoPagoDefectoDias)`), `periodoFacturado` (`BusinessDate` opcional), `notas` opcional (<= 1000), `lineas: z.array(DocumentLineInputSchema).min(1, 'La factura debe contener al menos una línea.').max(100)`.
   - `UpdateInvoiceRequestSchema`: campos editables + `version: z.number().int().min(1)`.
   - `RequestInvoiceApprovalSchema`: `version`, `motivo: z.string().trim().min(5, 'Indique el motivo de la solicitud de aprobación (mínimo 5 caracteres).').max(500)`.
   - `ApproveInvoiceSchema`: `version`, `comentarios: z.string().trim().max(500).optional()`.
   - `RejectInvoiceApprovalSchema`: `version`, `comentarios: z.string().trim().min(5, 'Explique el motivo del rechazo para que el solicitante pueda corregirlo (mínimo 5 caracteres).').max(500)`.
   - `EmitInvoiceRequestSchema`:
     - `version`: `z.number().int().min(1)`.
     - `fechaEmision`: `BusinessDate` opcional (por defecto hoy UTC).
     - `serieNumeracionId`: `z.string().uuid().optional()` (por defecto la serie activa de `tipo_documento = 'FACTURA'` del año de `fechaEmision`).
     - `confirmarEmisionIrreversible`: `z.literal(true, { error: 'Debe confirmar explícitamente que la emisión es legalmente irreversible (FR-42).' })`.
   - `CancelInvoiceSchema`: `version`, `motivo: z.string().trim().min(5, 'Indique el motivo de la anulación (mínimo 5 caracteres).').max(500)`.
   - `SimpleVersionSchema`: `version: z.number().int().min(1)`, `motivo: z.string().trim().max(500).optional()`.
   - `InvoicesListQuerySchema` (extiende `PaginationQuerySchema`, filtros `FR-17`: `search`, `clienteId`, `estado`, `estadoEntrega`, `tipo`, `sector`, `categoriaId`, `divisa`, `fechaEmisionDesde`, `fechaEmisionHasta`, `soloPendientesAprobacion`).
   - `TaxBreakdownItem`, `FiscalEmissionSnapshot`, `EmissionPreviewDto`, `InvoiceSummary`, `InvoiceDetail`.

### 4.3. Cabecera `Idempotency-Key` (`NFR-24`, Invariante #8)
- Soportada en `POST /api/v1/invoices/:id/emit` y `POST /api/v1/quotes/:id/convert`.
- Reglas deterministas:
  1. Si viene `Idempotency-Key`, debe tener entre 8 y 128 caracteres visibles (sin saltos de línea); si es inválida → `400 ValidationError`.
  2. Se calcula `requestHash = SHA-256(JSON.stringify({ resourceId, payload }))` mediante Web Crypto API (`crypto.subtle.digest('SHA-256', ...)`).
  3. Si ya existe `(clave, operacion, actor.id)` en `idempotency_keys`:
     - Mismo `requestHash`: devolver exactamente `status_code` y `response_body` guardados con cabecera `Idempotency-Replayed: true`, **sin** volver a emitir, numerar ni crear documentos.
     - Distinto `requestHash`: devolver `409 Conflict` (`"La clave de idempotencia ya fue utilizada con parámetros distintos."`).
  4. Si no existe: persistir la clave en `idempotency_keys` (con `expires_at = now + 7 días`) en el **mismo lote atómico D1** que la emisión/conversión.

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Archivos exactos a crear y modificar

#### Capa compartida (`src/shared/`)
- **Modificar:** `src/shared/money.ts` — añadir `RateMicros` (`type RateMicros = number & { readonly __brand: 'RateMicros' }`), `RATE_SCALE = 1_000_000`, `rateMicros(value)`, `parseDecimalToRateMicros(input)` (hasta 6 decimales, sin coma flotante), `convertCentsWithRateMicros(amount, rate)` (delega en `multiplyCentsByRatio(amount, rate, 1_000_000)`) y `rateMicrosToDecimalString(rate)`.
- **Crear:** `src/shared/schemas/billing-catalog.ts`, `src/shared/schemas/quotes.ts`, `src/shared/schemas/invoices.ts`.

#### Capa de dominio (`src/domain/billing/` — 100 % pura, cero dependencias de Hono o D1)
- **Crear:** `src/domain/billing/line-calculator.ts` — cálculo exacto al céntimo de líneas, desglose de impuestos por tipo `impuestoBps` y totales de documento.
- **Crear:** `src/domain/billing/approval-rules.ts` — evaluación determinista de requisitos de aprobación (`FR-49`, `RB-16`) y regla anti-autoaprobación (`RB-07`).
- **Crear:** `src/domain/billing/fiscal-snapshot.ts` — construcción del snapshot JSON inmutable de emisión (`emisor` + `receptor`, `RB-12`, `NFR-33`) y evaluación combinada de bloqueos/advertencias previas a la emisión (`FR-31`, `FR-32`, `FR-58`, `RB-04`).
- **Crear:** `src/domain/billing/factura-state.ts` — **Patrón State** (`IFacturaState` + 9 estados concretos + factoría `createFacturaState`).
- **Crear:** `src/domain/billing/factura.ts` — entidad de dominio `Factura` que delega su comportamiento en `IFacturaState` y expone `recalcularEstadoEntrega()`.
- **Crear:** `src/domain/billing/factura-builder.ts` — **Patrón Builder** (`FacturaBuilder`) para construir borradores validados, conversiones de presupuestos y payloads de emisión.
- **Crear:** `src/domain/billing/presupuesto-rules.ts` — máquina de transiciones de `Presupuesto` (`BORRADOR`, `ENVIADO`, `ACEPTADO`, `RECHAZADO`, `CADUCADO`), validación de vigencia y regla de conversión 1:1 (`RB-34`).
- **Modificar:** `src/domain/security/roles.ts` — añadir permisos del Módulo 4 y asignarlos a la jerarquía inclusiva `RolLector` < `RolAdministrador` < `RolSuperadministrador`.
- **Modificar:** `src/domain/security/audit-actions.ts` — añadir `AUDIT_ACTIONS` y `AUDIT_ENTITIES` del Módulo 4 y `CENTRO_COSTE`.

#### Capa de aplicación (`src/application/`)
- **Crear:** `src/application/billing/ports.ts` — interfaces de repositorios y puertos (`IBillingConfigRepository`, `ICatalogRepository`, `IBillingCategoryRepository`, `ICostCenterRepository`, `IExchangeRateRepository`, `ISeriesRepository`, `IQuoteRepository`, `IInvoiceRepository`, `IIdempotencyRepository`, `IBillingScopeResolver`, `IAccountingPeriodGuard`).
- **Crear:** `src/application/billing/accounting-period-guard.ts` — `AllowAllPeriodsGuard` (implementación por defecto en `SLICE-05`, preparada para sustitución en `SLICE-12` por `D1AccountingPeriodGuard` según Principio Abierto/Cerrado).
- **Crear:** `src/application/billing/catalog-service.ts` — gestión de `ConceptoCatalogo`, `CategoriaFactura`, `CentroCoste`, `TasaCambioHistorica`, `SerieNumeracion` y consulta de `ConfiguracionEmisor`.
- **Crear:** `src/application/facades/facturacion-facade.ts` — **Patrón Facade** (`IFacturacionFacade` + `FacturacionFacade`) orquestando todo el ciclo de vida de `Presupuesto` y `Factura`.
- **Modificar:** `src/application/security/authorization-proxy.ts` — envolver **todos** los métodos de `ICatalogManagementService` e `IFacturacionFacade` con verificación centralizada de rol, cartera/delegaciones vigentes y `RB-07` anti-autoaprobación (publicando `AUTHZ_DENIED` ante cualquier denegación).

#### Capa de infraestructura (`src/infrastructure/`)
- **Crear:** `src/infrastructure/db/schema/billing.ts` y exportar en `src/infrastructure/db/schema/index.ts`.
- **Crear:** `src/infrastructure/db/repositories/billing-catalog-repository.ts` (implementa config emisor, conceptos, categorías, centros de coste, tasas de cambio, series e `idempotency_keys`).
- **Crear:** `src/infrastructure/db/repositories/quote-repository.ts` (incluye asignación atómica de `PRE-{anio}-{000001}` y conversión atómica a `Factura` en `batch()`).
- **Crear:** `src/infrastructure/db/repositories/invoice-repository.ts` (incluye listado con filtros `FR-17` + `clientScopeCondition()`, concurrencia optimista `version`, y **emisión atómica sin saltos ni duplicados** en `db.$client.batch(...)`).

#### Capa HTTP Worker (`src/worker/`)
- **Crear:** `src/worker/routes/billing-catalog.ts` (`/api/v1/billing/*` y `/api/v1/catalog/concepts/*`).
- **Crear:** `src/worker/routes/quotes.ts` (`/api/v1/quotes/*`).
- **Crear:** `src/worker/routes/invoices.ts` (`/api/v1/invoices/*`).
- **Modificar:** `src/worker/routes/clients.ts` — añadir sub-rutas `/:clientId/cost-centers/*`.
- **Modificar:** `src/worker/composition.ts` y `src/worker/app.ts` — cablear dependencias y montar rutas.

### 5.2. Especificación concreta de los Patrones GoF

#### Patrón 1 — **Builder** (`src/domain/billing/factura-builder.ts`)
Responsabilidad real: ensamblar una `Factura` consistente con múltiples partes opcionales (cliente, líneas calculadas al céntimo, categoría, centro de coste, divisa y conversión histórica, fecha de vencimiento calculada vs personalizada, trazabilidad de presupuesto/suscripción, evaluación de aprobación) garantizando invariantes antes de persistir o emitir.

```ts
export interface BuiltFacturaDraft {
  readonly clienteId: string;
  readonly suscripcionId: string | null;
  readonly presupuestoOrigenId: string | null;
  readonly tipo: TipoFactura;
  readonly estado: 'BORRADOR';
  readonly estadoEntrega: 'PENDIENTE';
  readonly divisa: string;
  readonly fechaEmisionPrevista: BusinessDate;
  readonly fechaVencimiento: BusinessDate;
  readonly fechaVencimientoPersonalizada: boolean;
  readonly periodoFacturado: BusinessDate | null;
  readonly categoriaFacturaId: string | null;
  readonly categoriaNombreSnapshot: string | null;
  readonly centroCosteId: string | null;
  readonly centroCosteNombreSnapshot: string | null;
  readonly lineas: readonly CalculatedLine[];
  readonly totals: DocumentTotals;
  readonly monedaBaseSnapshot: string;
  readonly tasaCambioHistoricaId: string | null;
  readonly tasaCambioMicrosSnapshot: RateMicros | null;
  readonly importeTotalMonedaBaseCents: Cents | null;
  readonly requiereAprobacion: boolean;
  readonly motivosAprobacion: readonly string[];
  readonly notas: string | null;
}

export class FacturaBuilder {
  forClient(clienteId: string, condicionesPagoDiasCliente: number | null, plazoDefectoEmisorDias: number): this;
  ofType(tipo: TipoFactura): this;
  fromQuote(presupuestoId: string): this;
  fromSubscription(suscripcionId: string): this;
  withCategory(categoria: { id: string; nombre: string } | null): this;
  withCostCenter(centroCoste: { id: string; clienteId: string; nombre: string; activo: boolean } | null): this;
  withCurrency(divisa: string, monedaBase: string, tasa: { id: string; tasaMicros: RateMicros } | null): this;
  withDates(input: { fechaEmisionPrevista: BusinessDate; fechaVencimiento?: BusinessDate | null; periodoFacturado?: BusinessDate | null }): this;
  addLine(line: LineInput): this;
  withLines(lines: readonly LineInput[]): this;
  withNotes(notas: string | null): this;
  withApprovalThresholds(thresholds: ApprovalThresholds): this;
  build(): BuiltFacturaDraft;
}
```

**Invariantes verificadas en `build()`:**
- `clienteId` y `divisa` obligatorios.
- Al menos 1 línea (`422` si está vacío).
- Si se proporcionó `centroCoste`, verifica `centroCoste.clienteId === clienteId` y `centroCoste.activo === true` (`422` si no).
- Calcula `fechaVencimientoPorDefecto = addDaysBusinessDate(fechaEmisionPrevista, condicionesPagoDiasCliente ?? plazoDefectoEmisorDias)` (`RB-21`). Si el usuario suministró `fechaVencimiento` distinta, valida `fechaVencimiento >= fechaEmisionPrevista` y marca `fechaVencimientoPersonalizada = true`.
- Si `divisa === monedaBase`, fija `tasaCambioMicrosSnapshot = rateMicros(1_000_000)` e `importeTotalMonedaBaseCents = totals.importeTotalCents`. Si `divisa !== monedaBase` y se dispone de tasa, calcula `convertCentsWithRateMicros(totals.importeTotalCents, tasa.tasaMicros)`.
- Ejecuta `evaluateInvoiceApprovalRequirement()` para poblar `requiereAprobacion` y `motivosAprobacion`.

#### Patrón 2 — **State** (`src/domain/billing/factura-state.ts` y `src/domain/billing/factura.ts`)
Responsabilidad real: eliminar condicionales `if/switch` sobre el estado de la factura y blindar por polimorfismo qué operaciones son legales en cada fase.

```ts
export type FacturaAccion =
  | 'editar'
  | 'eliminar'
  | 'solicitar_aprobacion'
  | 'aprobar'
  | 'rechazar_aprobacion'
  | 'marcar_lista'
  | 'devolver_a_borrador'
  | 'emitir'
  | 'anular'
  | 'marcar_vencida'
  | 'marcar_pagada'
  | 'marcar_rectificada'
  | 'marcar_incobrable';

export interface IFacturaState {
  readonly codigo: EstadoFactura;
  editar(factura: Factura): void;
  eliminar(factura: Factura): void;
  solicitarAprobacion(factura: Factura, ctx: SolicitarAprobacionCtx): FacturaTransitionOutcome;
  aprobar(factura: Factura, ctx: AprobarFacturaCtx): FacturaTransitionOutcome;
  rechazarAprobacion(factura: Factura, ctx: RechazarAprobacionCtx): FacturaTransitionOutcome;
  marcarListaParaEmitir(factura: Factura): FacturaTransitionOutcome;
  devolverABorrador(factura: Factura, ctx: DevolverBorradorCtx): FacturaTransitionOutcome;
  emitir(factura: Factura, ctx: EmitirFacturaCtx): FacturaTransitionOutcome;
  anular(factura: Factura, ctx: AnularFacturaCtx): FacturaTransitionOutcome;
  marcarVencida(factura: Factura, ctx: MarcarVencidaCtx): FacturaTransitionOutcome;
  marcarPagada(factura: Factura, ctx: MarcarPagadaCtx): FacturaTransitionOutcome;
  marcarRectificada(factura: Factura, ctx: MarcarRectificadaCtx): FacturaTransitionOutcome;
  marcarIncobrable(factura: Factura, ctx: MarcarIncobrableCtx): FacturaTransitionOutcome;
  puedeEditar(): boolean;
  esInmutable(): boolean;
  consumioSerie(): boolean;
  operacionesPermitidas(factura: Factura): FacturaAccion[];
}
```

**Matriz exacta de transiciones válidas (cualquier otra lanza `422 UnprocessableEntityError`):**

| Estado actual | Operaciones legales | Destino y guardas obligatorias |
|---|---|---|
| `BORRADOR` | `editar`, `eliminar`, `solicitar_aprobacion`, `marcar_lista`, `emitir`, `anular` | `marcar_lista` y `emitir` se **bloquean (`422 APPROVAL_REQUIRED`)** si `factura.requiereAprobacion === true`. `emitir` exige `puedeEmitir === true` (`RB-04`, cliente `ACTIVO`, >= 1 línea, `fechaVencimiento >= fechaEmision`, tasa de cambio presente si multidivisa, periodo abierto). `anular` → `ANULADA` exige `motivo` >= 5 chars sin consumir serie. |
| `PENDIENTE_APROBACION` | `aprobar`, `rechazar_aprobacion`, `anular` | `aprobar` → `LISTA_PARA_EMITIR` (permiso `invoices.approve` + `RB-07` en Proxy). `rechazar_aprobacion` → `BORRADOR` (exige `comentarios` >= 5 chars). `anular` → `ANULADA` (exige `motivo` >= 5 chars). Edición directa bloqueada hasta devolución a `BORRADOR`. |
| `LISTA_PARA_EMITIR` | `emitir`, `devolver_a_borrador`, `anular` | `emitir` → `EMITIDA` (mismas guardas de emisión, no exige volver a aprobar). `devolver_a_borrador` → `BORRADOR`. `anular` → `ANULADA` (motivo >= 5 chars). |
| `EMITIDA` | `marcar_vencida`, `marcar_pagada`, `marcar_rectificada`, `marcar_incobrable` | `esInmutable() === true`, `consumioSerie() === true`. `editar`/`eliminar`/`anular` lanzan `422` (`RB-14`/`RB-15`). `marcar_vencida` exige `fechaVencimiento < today` y `saldoPendienteCents > 0`. `marcar_pagada` exige `conciliacionId` y `saldoPendienteTrasPagoCents === 0` (`RB-22`/`RB-24`). `marcar_rectificada` exige `rectificativaId` (`RB-15`). `marcar_incobrable` exige `expedienteIncobrableId` aprobado (`RB-22`/`Q-07`). |
| `VENCIDA` | `marcar_pagada`, `marcar_rectificada`, `marcar_incobrable` | Mismas guardas estrictas que `EMITIDA`. Inmutable. |
| `PAGADA` | `marcar_rectificada` | Solo admite rectificación legal (`SLICE-06`). Inmutable. |
| `ANULADA` | *(ninguna — estado terminal pre-emisión)* | `esInmutable() === true`, `consumioSerie() === false`. |
| `RECTIFICADA` | *(ninguna — estado terminal)* | `esInmutable() === true`, `consumioSerie() === true`. |
| `INCOBRABLE` | *(ninguna — estado terminal)* | `esInmutable() === true`, `consumioSerie() === true`. Nunca se confunde con `PAGADA` (`RB-22`, `Q-07`). |

#### Patrón 3 — **Facade** (`src/application/facades/facturacion-facade.ts`)
Responsabilidad real: ofrecer a las rutas HTTP (a través de `AuthorizationServiceProxy`) una interfaz cohesiva que coordine `FacturaBuilder`, `Factura`/`IFacturaState`, `evaluateClientBillingReadiness()`, `IAccountingPeriodGuard`, `IInvoiceRepository`, `IQuoteRepository`, `IBillingConfigRepository`, `IExchangeRateRepository`, `ISeriesRepository`, `IIdempotencyRepository` y `DomainEventBus`.

**Secuencia exacta de `FacturacionFacade.emitInvoice(actor, invoiceId, input, ctx, idempotencyKey)`:**
1. Si hay `idempotencyKey`, consultar `IIdempotencyRepository`; si existe con mismo `requestHash` devolver replay; si distinto `requestHash` lanzar `409 Conflict`.
2. Cargar factura + líneas, cliente + datos fiscales + contactos, configuración del emisor, categoría (si tiene), centro de coste (si tiene) y serie activa del año de `fechaEmision`.
3. Verificar `periodGuard.assertPeriodOpen(fechaEmision)` (`RB-08` hook para `SLICE-12`).
4. Resolver `TasaCambioHistorica`:
   - Si `factura.divisa === emisor.divisaBase` → `tasaMicros = 1_000_000`, `tasaId = null`.
   - Si `factura.divisa !== emisor.divisaBase` → buscar la tasa más reciente `(factura.divisa, emisor.divisaBase)` con `fecha_registro <= fechaEmision`; si no existe → `422 UnprocessableEntityError` (`EXCHANGE_RATE_MISSING`).
5. Evaluar `evaluateEmissionReadiness()` (reutilizando `evaluateClientBillingReadiness()`):
   - Bloqueos (`422`): cliente no `ACTIVO` (`FR-31`), datos fiscales incompletos o sin contacto `FACTURACION` activo (`RB-04`), sin líneas, `fechaVencimiento < fechaEmision`, sin serie activa para el año, sin tasa de cambio, o `requiereAprobacion && estado === 'BORRADOR'`.
   - Advertencias (NO bloquean): sin correo electrónico utilizable (`FR-32`, deja `estadoEntrega = 'PENDIENTE'`), WhatsApp con teléfono inválido.
6. Construir entidad `Factura` y llamar `factura.emitir(...)` (Patrón **State**).
7. Ensamblar `datosFiscalesEmision` JSON inmutable (`emisor` + `receptor`), `categoriaNombreSnapshot`, `centroCosteNombreSnapshot` e `importeTotalMonedaBaseCents = convertCentsWithRateMicros(importeTotalCents, tasaMicros)`.
8. Ejecutar `invoiceRepository.emitAtomically(...)` en un único `db.$client.batch([...])` D1:
   - `UPDATE series_numeracion SET ultimo_numero = ultimo_numero + 1, updated_at = ? WHERE id = ? AND activa = 1 AND EXISTS (SELECT 1 FROM facturas WHERE id = ? AND version = ? AND estado IN ('BORRADOR', 'LISTA_PARA_EMITIR') AND numero_factura IS NULL)`
   - `UPDATE facturas SET estado = 'EMITIDA', serie_numeracion_id = ?, numero_factura = (SELECT prefijo || '-' || anio || '-' || printf('%06d', ultimo_numero) FROM series_numeracion WHERE id = ?), fecha_emision = ?, datos_fiscales_emision = ?, categoria_nombre_snapshot = ?, centro_coste_nombre_snapshot = ?, tasa_cambio_historica_id = ?, tasa_cambio_micros_snapshot = ?, moneda_base_snapshot = ?, importe_total_moneda_base_cents = ?, saldo_pendiente_cents = importe_total_cents, emitida_en = ?, emitida_por_usuario_id = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND estado IN ('BORRADOR', 'LISTA_PARA_EMITIR') AND numero_factura IS NULL AND EXISTS (SELECT 1 FROM series_numeracion WHERE id = ? AND activa = 1)`
   - Si `changes === 0` en el `UPDATE facturas`: lanzar `409 Conflict` (`"La factura fue modificada o emitida simultáneamente por otro usuario."`), con **cero incremento** en `series_numeracion`.
   - Si hay `idempotencyKey`, persistir la respuesta en `idempotency_keys` (si falla por colisión simultánea con misma clave, devolver replay).
9. Publicar evento `INVOICE_EMITTED` en `DomainEventBus` (registrando número oficial, totales, divisa, tasa de cambio y advertencias en `registros_auditoria`).

### 5.3. Reglas de negocio deterministas detalladas

1. **Aritmética de líneas (`src/domain/billing/line-calculator.ts`):**
   - `importeBrutoCents = calculateLineTotal(precioUnitarioCents, cantidadX100)` (`precioUnitarioCents × cantidadX100 / 100`, half-away-from-zero).
   - `importeDescuentoCents = applyBasisPoints(importeBrutoCents, descuentoBps)` (`importeBrutoCents × descuentoBps / 10000`).
   - `baseImponibleCents = subtractCents(importeBrutoCents, importeDescuentoCents)`.
   - `importeImpuestoCents = applyBasisPoints(baseImponibleCents, impuestoBps)` (`baseImponibleCents × impuestoBps / 10000`).
   - `totalLineaCents = addCents(baseImponibleCents, importeImpuestoCents)`.
   - Totales del documento: suma exacta de las líneas (`Σ baseImponibleCents`, `Σ importeImpuestoCents`, `importeTotalCents = baseImponibleCents + totalImpuestosCents`) y `desgloseImpuestos` agrupado por `impuestoBps` ordenado ascendentemente.
2. **Aprobación obligatoria y regla anti-autoaprobación (`FR-49`, `RB-07`, `RB-16`):**
   - `requiereAprobacion = true` si se cumple al menos una condición:
     - `importeTotalMonedaBaseCents !== null && importeTotalMonedaBaseCents > config.umbralAprobacionImporteCents` (`500_000` céntimos = 5.000,00 €).
     - Alguna línea tiene `descuentoBps > config.umbralAprobacionDescuentoBps` (`1500` bps = 15,00 %) O `BigInt(totalDescuentoCents) * 10000n > BigInt(subtotalBrutoCents) * BigInt(config.umbralAprobacionDescuentoBps)`.
     - `fechaVencimientoPersonalizada === true` (desviación manual del plazo contractual `RB-21`).
   - **Autoaprobación prohibida (`RB-07`):** en `AuthorizationServiceProxy.approveInvoice()`, si `factura.aprobacionSolicitadaPorUsuarioId === actor.id` Y (`(importeTotalMonedaBaseCents ?? importeTotalCents) > config.umbralAutoaprobacionCents` O existe descuento extraordinario `> config.umbralAprobacionDescuentoBps`), el Proxy publica `AUTHZ_DENIED` y lanza `403 ForbiddenError` (`"No puede aprobar su propia factura porque supera el umbral configurado (RB-07). Debe aprobarla otro Administrador."`).
3. **Jerarquía de permisos (`src/domain/security/roles.ts`, `RB-01`):**
   - `RolLector`: añade `invoices.read`, `invoices.create`, `invoices.update`, `invoices.emit`, `quotes.read`, `quotes.create`, `quotes.update`, `catalog.read`, `billing.categories.read`, `exchange_rates.read`, `billing.series.read`. *(Siempre acotado a cartera propia + delegaciones vigentes para clientes, centros de coste, presupuestos y facturas.)*
   - `RolAdministrador`: hereda todo de `RolLector` + `invoices.read_all`, `invoices.update_all`, `invoices.approve`, `quotes.read_all`, `quotes.update_all`, `catalog.manage`, `billing.categories.manage`, `exchange_rates.manage`.
   - `RolSuperadministrador`: hereda todo de `RolAdministrador` + `billing.series.manage`.
4. **Regla de plazo de vencimiento (`RB-21`):**
   - El plazo por defecto de una nueva factura se calcula con `cliente.datosFiscales.condicionesPagoDias ?? configuracionEmisor.plazoPagoDefectoDias`. El acuerdo particular del cliente prevalece siempre sobre el parámetro general.

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Navegación y rutas de React Router (`src/client/App.tsx` y `Layout.tsx`)
- Activar el ítem **«Facturación»** en `Layout.tsx` apuntando a `/facturacion` (`permission: 'invoices.read'`).
- Añadir subnavegación de pestañas en la cabecera del módulo de Facturación: **Facturas** (`/facturacion`), **Presupuestos** (`/facturacion/presupuestos`) y **Catálogo y configuración** (`/facturacion/catalogo`).
- Registrar con carga diferida (`lazy` + `Suspense`) las rutas:
  - `/facturacion` → `InvoicesPage` (`invoices.read`)
  - `/facturacion/nueva` → `InvoiceFormPage` (`mode="create"`, `invoices.create`)
  - `/facturacion/:id` → `InvoiceDetailPage` (`invoices.read`)
  - `/facturacion/:id/editar` → `InvoiceFormPage` (`mode="edit"`, `invoices.update`)
  - `/facturacion/presupuestos` → `QuotesPage` (`quotes.read`)
  - `/facturacion/presupuestos/nuevo` → `QuoteFormPage` (`mode="create"`, `quotes.create`)
  - `/facturacion/presupuestos/:id` → `QuoteDetailPage` (`quotes.read`)
  - `/facturacion/presupuestos/:id/editar` → `QuoteFormPage` (`mode="edit"`, `quotes.update`)
  - `/facturacion/catalogo` → `BillingCatalogPage` (`catalog.read`)

### 6.2. Vistas y componentes principales (`src/client/features/billing/`)
1. **`InvoicesPage.tsx`:**
   - Filtros de `FR-17`: búsqueda textual (número/cliente), tipo (`PUNTUAL`/`RECURRENTE`/`MIGRADA`), estado (`BORRADOR`…`INCOBRABLE`), estado de entrega (`PENDIENTE`…`FALLIDA`), sector del cliente, categoría, divisa, rango de fecha de emisión y filtro rápido «Pendientes de aprobación».
   - Tabla paginada en servidor (`NFR-46`, tarjetas en móvil `NFR-02`/`NFR-48`) mostrando número (o «Sin numerar — Borrador»), cliente, tipo, fecha emisión/vencimiento, categoría snapshot, total en divisa original + equivalencia en `EUR` si es multidivisa, badge de `EstadoFactura` y badge separado de `EstadoEntrega` (`FR-50`).
   - Botón principal «Nueva factura puntual» (visible con `invoices.create`).
2. **`InvoiceFormPage.tsx` (y editor reutilizable `LineItemsEditor.tsx`):**
   - **Autoguardado de borrador en `localStorage` (`FR-40`, `NFR-49`):** indicador «Borrador guardado automáticamente» con botón para restaurar o descartar borrador local tras recargar la página.
   - Selección de cliente (acotado a cartera del usuario), carga automática de divisa fiscal, plazo de vencimiento pactado (`RB-21`) y selector de `CentroCoste` activos de ese cliente (`FR-23`).
   - Selector de `ConceptoCatalogo` (`FR-57`) para insertar líneas pre-rellenadas que el usuario puede ajustar libremente (descripción, cantidad con hasta 2 decimales, precio unitario, descuento %, IVA %).
   - Resumen financiero en tiempo real (céntimos exactos sin floats, usando `src/shared/money.ts`): subtotal bruto, descuentos, desglose de IVA por tipo, total en divisa de factura y aviso dinámico si se disparan reglas de aprobación (`FR-49`/`RB-16`: importe > 5.000 €, descuento > 15 % o vencimiento modificado).
   - Validación inline por campo sin borrar datos ya completados (`NFR-49`); detección explícita de `409 Conflict` (`FR-74`) ofreciendo recargar la versión actual.
3. **`InvoiceDetailPage.tsx`:**
   - Cabecera clara con número oficial (o aviso «Sin número de serie — borrador»), badge `EstadoFactura`, badge `EstadoEntrega`, enlace al cliente y enlace bidireccional al presupuesto de origen (`FR-86`).
   - Aviso de inmutabilidad legal cuando `esInmutable === true` (`RB-15`: «Documento emitido e inmutable: cualquier corrección legal requiere una factura rectificativa»).
   - Bloque de snapshot fiscal congelado (emisor + receptor, `RB-12`), categoría congelada (`NFR-17`), centro de coste y conversión histórica en `EUR` (`NFR-21`).
   - **Acciones según `operacionesPermitidas` y rol:**
     - `BORRADOR`: Editar, Solicitar aprobación (modal con motivo), Marcar lista para emitir (si no requiere aprobación), **Emitir factura**, Anular borrador (modal con motivo), Eliminar borrador (modal de confirmación).
     - `PENDIENTE_APROBACION`: para `ADMINISTRADOR`+ botones **Aprobar** y **Devolver a borrador** (con aviso claro si el usuario es el solicitante y aplica `RB-07`).
     - `LISTA_PARA_EMITIR`: **Emitir factura**, Devolver a borrador, Anular.
     - `EMITIDA`: si `fechaVencimiento < today`, acción «Marcar como vencida».
   - **Modal de Emisión Irreversible (`FR-42`, `FR-58`, `NFR-24`):**
     - Consulta `GET /api/v1/invoices/:id/emission-preview` al abrirse.
     - Muestra snapshot emisor/receptor, serie que se asignará, tasa de cambio que se congelará, totales y desglose de IVA.
     - Lista visualmente **Bloqueos** (en rojo; deshabilitan el botón de emitir) y **Advertencias** (en ámbar, p. ej. falta de correo → entrega pendiente; permiten emitir).
     - Checkbox obligatorio «Confirmo que esta emisión asignará número oficial y será legalmente irreversible».
     - Envía cabecera `Idempotency-Key` (UUID generado por intento de emisión) y cambia el botón a estado deshabilitado **«Procesando…»** (`NFR-24`).
4. **`QuotesPage.tsx`, `QuoteFormPage.tsx` y `QuoteDetailPage.tsx`:**
   - Listado paginado con filtros por estado/cliente, formulario con `LineItemsEditor` y autoguardado (`FR-40`), vista de detalle con acciones de ciclo de vida (`Enviar`, `Registrar aceptación con evidencia`, `Rechazar con motivo`, `Marcar caducado`) y botón destacado **«Convertir en factura puntual»** (`FR-86`/`RB-34`) en presupuestos `ACEPTADO` aún no convertidos (con `Idempotency-Key` y redirección/enlace a la factura creada).
5. **`BillingCatalogPage.tsx`:**
   - 4 pestañas claras:
     - **Conceptos** (`FR-57`): listado + alta/edición/desactivación (`catalog.manage`).
     - **Categorías** (`FR-22`): listado + nota explicativa de inmutabilidad histórica (`NFR-17`) + gestión (`billing.categories.manage`).
     - **Tasas de cambio** (`FR-29`/`FR-30`): tabla histórica + alta de nueva fecha/par (`exchange_rates.manage`).
     - **Series de numeración** (`FR-51`): tabla con año, tipo, prefijo, último número y estado + alta/activación exclusiva `SUPERADMINISTRADOR` (`billing.series.manage`).
6. **Integración en `ClientDetailPage.tsx` (`/clientes/:id`):**
   - Tarjeta **Centros de coste (`FR-23`)**: lista de centros del cliente con alta/edición/desactivación para usuarios con `clients.update`.
   - Tarjeta **Facturación y presupuestos recientes (`FR-16`)**: últimas facturas y presupuestos del cliente + botones directos «Nueva factura puntual» y «Nuevo presupuesto» (preseleccionando `?clienteId=:id`).

### 6.3. Permisos visibles por rol y estados obligatorios
- `LECTOR`: opera únicamente sobre clientes/presupuestos/facturas de su cartera o delegaciones vigentes; ve el catálogo/categorías/tasas/series en modo solo lectura; no ve botones de aprobar/rechazar facturas ni de administrar catálogo/series.
- `ADMINISTRADOR`: visión global de facturas/presupuestos, aprueba/rechaza facturas pendientes (excepto autoaprobación bloqueada por `RB-07`), gestiona catálogo de conceptos, categorías y tasas de cambio; ve series en solo lectura.
- `SUPERADMINISTRADOR`: hereda todo y además crea/activa/desactiva series de numeración.
- **Estados obligatorios en todas las vistas:** esqueletos de carga (`TableSkeleton`), estado vacío con acción principal, banner/errores inline sin pérdida de datos, confirmación explícita únicamente en acciones irreversibles (emitir factura, eliminar borrador, anular) y diseño 100 % responsive escritorio + móvil sin depender de hover (`NFR-02`, `NFR-48`).

---

## 7. Definition of Done (DoD)

El `SLICE-05` se considerará terminado **únicamente** cuando se cumpla el 100 % de los siguientes puntos:

- [ ] **Invariantes `AGENTS.md`:**
  - [ ] Cero `float`/`number` decimal para dinero, porcentajes, cantidades o tasas de cambio (todo en `Cents`, `BasisPoints`, `cantidadX100` y `RateMicros` con `BigInt` en `src/shared/money.ts`).
  - [ ] Todas las marcas temporales en ISO-8601 UTC y fechas contables en `YYYY-MM-DD`.
  - [ ] Facturas emitidas 100 % inmutables (en `FacturaState`, en API y reforzado con triggers SQLite en D1); prohibida eliminación física de facturas con número oficial (`RB-14`/`RB-15`).
  - [ ] Numeración correlativa atómica sin saltos ni duplicados (`SerieNumeracion`, `BORRADOR` nunca consume serie).
  - [ ] 100 % de los endpoints pasan por `AuthorizationServiceProxy` aplicando rol, cartera, delegaciones vigentes y anti-autoaprobación `RB-07`.
  - [ ] Auditoría *append-only* cubriendo todas las mutaciones y denegaciones (`AUTHZ_DENIED`).
  - [ ] Concurrencia optimista (`version` → `409 Conflict`) en todas las entidades editables e idempotencia (`Idempotency-Key` en D1) en emisión y conversión de presupuesto.
  - [ ] 100 % compatible con Cloudflare Workers V8 isolate (Web Crypto API, sin dependencias nativas de Node ni filesystem).
  - [ ] Datos 100 % sintéticos sin información real ni secretos.
- [ ] **Persistencia y Seeds:**
  - [ ] `migrations/0006_billing_core.sql` y `src/infrastructure/db/schema/billing.ts` creados y exportados.
  - [ ] `npm run db:migrate:local` y `npm run db:seed:local` (ejecutado 2 veces consecutivas para verificar idempotencia) terminan con código 0 sin errores.
- [ ] **Dominio y Patrones GoF:**
  - [ ] `FacturaBuilder` (`Builder`), `IFacturaState` + 9 estados concretos (`State`) y `FacturacionFacade` (`Facade`) implementados con responsabilidad real y sin condicionales `if/switch` de estado fuera de `FacturaState`.
- [ ] **API REST y UI:**
  - [ ] Todos los endpoints de §4.1 operativos y validados con esquemas Zod compartidos.
  - [ ] Todas las rutas y componentes de §6 operativos, responsive (escritorio y móvil) y con permisos diferenciados para `LECTOR`, `ADMINISTRADOR` y `SUPERADMINISTRADOR`.
- [ ] **Calidad y cero regresiones:**
  - [ ] `npm run typecheck` pasa con 0 errores.
  - [ ] `npm test` pasa al 100 % (nuevos tests unitarios e integración de `SLICE-05` + toda la suite existente de `SLICE-01`..`SLICE-04` sin regresiones).
  - [ ] `npm run build` compila SPA + Worker sin errores.

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio (`tests/domain/billing/`)

1. **`tests/domain/billing/money-and-lines.test.ts`:**
   - Conversión `parseDecimalToRateMicros` y `convertCentsWithRateMicros`: `"1.045"` → `1045000`, `"0.006125"` → `6125`, rechaza >6 decimales y valores `<= 0`; redondeo determinista *half-away-from-zero* (`100` céntimos × `1005000 / 1000000` = `101`, sin deriva flotante).
   - Cálculo de línea con cantidad fraccionaria (`cantidadX100 = 150`, `precioUnitarioCents = 9999`, `descuentoBps = 1250`, `impuestoBps = 2100`): verificar exactitud al céntimo de `importeBrutoCents`, `importeDescuentoCents`, `baseImponibleCents`, `importeImpuestoCents` y `totalLineaCents`.
   - Descuento 100 % (`descuentoBps = 10000`) → base 0, impuesto 0, total 0.
   - Tipo impositivo 0 % (`impuestoBps = 0`, operación internacional `A-09`) y mezcla de múltiples tipos (21 %, 10 %, 0 %) en una misma factura: verificar que `desgloseImpuestos` suma exactamente `baseImponibleCents` y `totalImpuestosCents` al céntimo.
   - Importes grandes (superiores a `Number.MAX_SAFE_INTEGER` en el producto intermedio) resueltos con `BigInt` sin pérdida de precisión.

2. **`tests/domain/billing/factura-builder.test.ts`:**
   - Construcción fluida completa con cliente, categoría, centro de coste, divisa `CHF` + tasa histórica, líneas y notas → calcula totales, equivalencia en `EUR` y `fechaVencimiento` respetando `condicionesPagoDias` del cliente sobre el plazo del emisor (`RB-21`).
   - Error `422` si se construye sin líneas, si el centro de coste pertenece a otro cliente, si el centro de coste está inactivo o si `fechaVencimiento < fechaEmisionPrevista`.
   - Activación automática de `requiereAprobacion = true` en los 3 disparadores de `FR-49`/`RB-16`:
     - Importe en moneda base `500001` céntimos (> 5.000,00 €) vs borde `500000` céntimos (no dispara por importe).
     - Descuento en línea `1501` bps (> 15 %) vs borde `1500` bps (no dispara).
     - Fecha de vencimiento personalizada distinta del plazo del cliente.
   - Verificación `RB-07` en `approval-rules.ts`: solicitante == aprobador bloqueado cuando supera `50000` céntimos o descuento extraordinario; permitido cuando el aprobador es un Administrador distinto.

3. **`tests/domain/billing/factura-state.test.ts`:**
   - Recorrido de todas las transiciones legales de los 9 estados (`BORRADOR`, `PENDIENTE_APROBACION`, `LISTA_PARA_EMITIR`, `EMITIDA`, `VENCIDA`, `PAGADA`, `ANULADA`, `RECTIFICADA`, `INCOBRABLE`).
   - Casos límite y bloqueos críticos:
     - `BORRADOR` con `requiereAprobacion = true` rechaza `emitir()` y `marcarListaParaEmitir()` con `422 APPROVAL_REQUIRED`.
     - `BORRADOR` → `EMITIDA` rechazado si `puedeEmitir === false` (cliente `PENDIENTE_VALIDACION`/`BLOQUEADO`/`INACTIVO`, datos fiscales incompletos o sin contacto de facturación activo `RB-04`).
     - `EMITIDA` rechaza `editar()`, `eliminar()`, `anular()`, `devolverABorrador()` con `422` (`RB-14`/`RB-15`).
     - `EMITIDA` → `VENCIDA` rechazado si `fechaVencimiento >= today` o `saldoPendienteCents === 0`; aceptado cuando `fechaVencimiento < today`.
     - `EMITIDA`/`VENCIDA` → `PAGADA` rechazado sin `conciliacionId` o con `saldoPendienteTrasPagoCents > 0` (`RB-22`/`RB-24`).
     - `EMITIDA`/`VENCIDA` → `INCOBRABLE` rechazado sin `expedienteIncobrableId` (`RB-22`/`Q-07`).
     - Estados terminales (`ANULADA`, `RECTIFICADA`, `INCOBRABLE`) rechazan cualquier transición posterior.

4. **`tests/domain/billing/presupuesto-rules.test.ts`:**
   - Transiciones válidas/inválidas de `EstadoPresupuesto`.
   - Bloqueo de aceptación si `fechaValidez < today` (caducado) o si `evidenciaAceptacion` tiene menos de 5 caracteres.
   - Bloqueo de edición una vez en `ENVIADO`, `ACEPTADO`, `RECHAZADO` o `CADUCADO`.
   - Regla de conversión `RB-34`: solo `ACEPTADO` y no convertido previamente puede convertirse en factura puntual.

### 8.2. Tests de integración Workers/D1 (`tests/integration/billing.test.ts`)

Ejecutados en el runtime real de Cloudflare Workers + D1 (`@cloudflare/vitest-pool-workers` con migraciones `0001`..`0006` y seed):

1. **Autorización RBAC, cartera y delegaciones (`Proxy` + `NFR-04` + `NFR-45`):**
   - `LECTOR` (Lucía) solo lista y consulta facturas, presupuestos y centros de coste de su cartera; intentar leer/editar/emitir una factura o presupuesto de Helvetia Cloud (cartera Javier) devuelve `403` y escribe `AUTHZ_DENIED` en `registros_auditoria`.
   - Tras crear una delegación temporal vigente de Javier → Lucía, Lucía accede y puede operar sobre Helvetia Cloud; al revocarla vuelve a recibir `403`.
   - `LECTOR` recibe `403` al intentar crear conceptos en catálogo, crear categorías, registrar tasas de cambio, aprobar facturas o crear series.
   - `ADMINISTRADOR` puede gestionar conceptos/categorías/tasas y aprobar facturas, pero recibe `403` al intentar crear/modificar `series_numeracion` (exclusivo `SUPERADMINISTRADOR`).
2. **Catálogo, categorías inmutables (`NFR-17`) y centros de coste (`FR-23`):**
   - Renombrar y desactivar la categoría «Mantenimiento puntual» después de emitida `FAC-2026-000001` → `GET /api/v1/invoices/66000000-...0001` sigue devolviendo `categoriaNombreSnapshot === 'Mantenimiento puntual'`.
   - Editar el precio de un concepto del catálogo no modifica líneas de presupuestos ni facturas ya guardadas (`NFR-33`).
   - Intentar asignar a una factura un centro de coste perteneciente a otro cliente devuelve `422`.
3. **Presupuestos y conversión trazable (`FR-86`, `RB-34`):**
   - Flujo completo: crear presupuesto (`PRE-2026-000004`, serie `FACTURA` intacta) → editar borrador → enviar → aceptar con evidencia → convertir en factura puntual (`POST /api/v1/quotes/:id/convert` con `Idempotency-Key`).
   - Verificar que el presupuesto queda intacto y de solo lectura, que la nueva factura nace en `BORRADOR` sin consumir serie `FAC`, con `presupuestoOrigenId` enlazado y líneas/totales idénticos.
   - Reintentar conversión con **misma** `Idempotency-Key` devuelve replay `201` con la misma factura; reintentar sin clave o con otra clave devuelve `409 Conflict` (no duplica factura).
4. **Numeración atómica sin saltos ni duplicados, inmutabilidad fiscal y multidivisa (`FR-29`, `FR-30`, `FR-51`, `NFR-21`, `NFR-34`, `RB-12`, `RB-14`, `RB-15`):**
   - Borradores y facturas anuladas pre-emisión **no** incrementan `series_numeracion.ultimo_numero`.
   - Emitir una factura borrador (`POST /api/v1/invoices/:id/emit` con `Idempotency-Key` y `confirmarEmisionIrreversible: true`) asigna exactamente `FAC-2026-000003`, congela `datosFiscalesEmision` (emisor + receptor) y audita `INVOICE_EMITTED`.
   - Reenviar el mismo `emit` con la **misma** `Idempotency-Key` devuelve `200` con `Idempotency-Replayed: true` y el mismo `FAC-2026-000003` sin incrementar `ultimo_numero`.
   - Reenviar `emit` con `version` obsoleta devuelve `409 Conflict` y **no** produce salto en `series_numeracion.ultimo_numero`.
   - Emitir **dos facturas distintas en paralelo (`Promise.all`)** sobre la misma serie asigna dos números consecutivos únicos sin duplicados ni huecos (`FAC-2026-000004` y `FAC-2026-000005`).
   - Tras emitir, modificar la razón social y dirección fiscal del cliente (`PATCH /api/v1/clients/:id`) **no** altera `datosFiscalesEmision` de la factura ya emitida (`RB-12`).
   - Emitir factura en `CHF`, registrar luego una nueva tasa `CHF→EUR` en fecha posterior → la factura emitida conserva exactamente su `tasaCambioMicrosSnapshot` e `importeTotalMonedaBaseCents` originales (`NFR-21`).
   - Intentar `PATCH`, `DELETE` o `POST /cancel` sobre una factura `EMITIDA` devuelve `422` (`RB-14`/`RB-15`); además, un intento directo SQL `DELETE` o `UPDATE` de `importe_total_cents` sobre una factura emitida falla por los triggers de D1.
5. **Flujo de aprobación, anti-autoaprobación (`RB-07`), concurrencia optimista (`FR-74`) y `FR-32`:**
   - Factura con descuento 20 % o importe 6.000 €: intento de emisión directa → `422 APPROVAL_REQUIRED`; `request-approval` → `PENDIENTE_APROBACION`.
   - Si un `ADMINISTRADOR` crea y solicita aprobación de su propia factura de 6.000 € e intenta aprobarla él mismo → `403` + `AUTHZ_DENIED` (`RB-07`); otro `ADMINISTRADOR`/`SUPERADMINISTRADOR` sí puede aprobarla (`→ LISTA_PARA_EMITIR`) y emitirla.
   - Rechazar aprobación devuelve la factura a `BORRADOR` registrando los comentarios del aprobador.
   - Emisión sobre cliente en `PENDIENTE_VALIDACION` (Atlantic BioLabs) bloqueada en `emission-preview` (`puedeEmitir: false`) y `422` en `emit` (`RB-04`); emisión sobre cliente `ACTIVO` sin email válido emite correctamente con advertencia y `estadoEntrega = 'PENDIENTE'` (`FR-32`).
   - Edición concurrente con `version` desactualizada en factura borrador o presupuesto devuelve `409 Conflict` (`FR-74`).
   - Filtros de `GET /api/v1/invoices` (`FR-17`: `tipo`, `estado`, `sector`, `fechaEmisionDesde`/`Hasta`, `divisa`, `search`) y paginación en servidor (`NFR-46`).

### 8.3. Guion breve de verificación manual en local (`npm run dev`)
1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Iniciar sesión como `lector@turbineh.com` (`TurbineH!2026`):
   - Entrar en **Facturación** → comprobar que solo aparecen las facturas de Norte Solar y Alba Logística (cartera de Lucía) y que no aparece `FAC-2026-000002` de Helvetia Cloud.
   - Ir a **Presupuestos** → abrir `PRE-2026-000001` (`ACEPTADO`) → pulsar **«Convertir en factura puntual»** → verificar enlace bidireccional, que el presupuesto permanece intacto y la factura nace en `BORRADOR` sin número de serie.
   - Abrir el borrador → pulsar **«Emitir factura»** → revisar el modal de vista previa (datos fiscales emisor+receptor, IVA, serie `FAC-2026`), marcar confirmación irreversible y emitir → verificar asignación correlativa `FAC-2026-000003` y bloqueo de edición/borrado.
   - Ir a **Clientes → Norte Solar** → verificar tarjetas de **Centros de coste** y **Facturación reciente**.
   - Ir a **Facturación → Catálogo y configuración** → comprobar modo solo lectura para `LECTOR`.
3. Iniciar sesión como `admin@turbineh.com` (`TurbineH!2026`):
   - Ver la vista global incluyendo `FAC-2026-000002` en `CHF` con su equivalencia congelada en `EUR`.
   - Abrir la factura en `PENDIENTE_APROBACION` solicitada por Lucía → aprobarla → verificar transición a `LISTA_PARA_EMITIR`.
   - En **Catálogo y configuración**, renombrar la categoría «Mantenimiento puntual» y comprobar que `FAC-2026-000001` conserva el nombre original congelado.
   - Registrar una nueva tasa `CHF → EUR` y comprobar que `FAC-2026-000002` conserva su importe original y su conversión histórica en `EUR`.
4. Iniciar sesión como `superadmin@turbineh.com` (`TurbineH!2026`):
   - En **Catálogo y configuración → Series de numeración**, crear la serie `FAC-2027` y verificar que queda registrada y auditada en **Auditoría**.
   - Reducir el ancho de ventana a vista móvil (~390 px) y comprobar que listados, formularios, pestañas y modal de emisión son 100 % operables sin desbordamientos.
