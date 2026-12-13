# SLICE-11 — Dashboard Financiero, Objetivos, Informes (CSV/PDF) y Búsqueda Global

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-11` — Dashboard Financiero, Objetivos, Informes (CSV/PDF) y Búsqueda Global |
| **Dependencias previas** | `SLICE-01` (Cloudflare Workers, D1, R2, `money.ts` en céntimos enteros, `datetime.ts` en UTC y `BusinessDate`, `errors.ts`, `prefixes.ts` con `tmp/reports/`), `SLICE-02` (autenticación `@turbineh.com`, sesiones `HttpOnly`, RBAC jerárquico inclusivo, `AuthorizationServiceProxy`, `DomainEventBus` + `AuditoriaObserver`), `SLICE-03` (`clientes`, `personas_contacto`, `clientes_contactos`, `asignaciones_clientes`, `delegaciones_temporales`, resolución de cartera), `SLICE-04` (`planes_tarifarios`, `tramos_anuales`, `suscripciones`, `historico_tarifas`), `SLICE-05` (`configuracion_emisor`, `facturas`, `lineas_factura`, `presupuestos`, `categorias_factura`, `centros_coste`, `tasas_cambio_historicas`, `idempotency_keys`), `SLICE-06` (`facturas_rectificativas`, `documentos`, `pdf-lib` + `src/infrastructure/pdf/pdf-helpers.ts`, descarga privada), `SLICE-07` (`registros_envio`), `SLICE-08` (`tareas_batch`, `MantenimientoDiarioBatch`, `scheduled()`), `SLICE-09` (`eventos_cobro`, `conciliaciones_pago`, `discrepancias_cobro`, `incidencias_facturacion`, `expedientes_incobrables`, enrutamiento `Q-09`), `SLICE-10` (`solicitudes_aprobacion`, `notificaciones_internas`, `Layout.tsx`) |
| **Módulos UML cubiertos** | **Módulo 6 — Operativa Diaria, Aprobaciones y Reporting (Parte Reporting)**: `ObjetivoFinanciero`, `TipoObjetivo` (`FACTURACION`, `COBRO`), `VistaGuardadaInforme`, `FormatoInforme` (`CSV`, `PDF`) + extensiones de trazabilidad y ciclo de vida `ObjetivoFinancieroHistorial` (`NFR-18`) e `InformeTemporal` (`NFR-25`, `NFR-26`, `FR-77`) + **Módulo 1** (extensión de `PERMISOS`, `Rol`, `AuthorizationServiceProxy` y `RegistroAuditoria`) + **Módulo 7** (gancho de limpieza automática en `MantenimientoDiarioBatch`) |
| **Requisitos y reglas trazados** | `FR-13` *(panel global con facturado, cobrado y pendiente, con filtros por semana, mes y año)*, `FR-24` *(configuración de objetivos mensuales o anuales de facturación y cobro por Administrador y Superadministrador)*, `FR-25` *(indicador de progreso en el dashboard respecto a los objetivos vigentes de facturación y cobro)*, `FR-30` *(cálculo y visualización en el dashboard de importes convertidos a moneda base usando la tabla de cambios registrada para reporting)*, `FR-41` *(mecanismo de búsqueda global rápida e indexada para localizar clientes o facturas sin navegar por menús profundos)*, `FR-67` *(dashboard financiero administrativo con métricas consolidadas)*, `FR-68` *(generación y exportación de informes filtrables a CSV y PDF respetando permisos de acceso del usuario)*, `FR-69` *(búsqueda global multisectorial y guardado de filtros o vistas personalizadas `VistaGuardadaInforme` para consultas frecuentes)*, `FR-77` *(descarga privada sin URLs públicas ni adivinables verificando permisos del usuario autenticado)*, `FR-88` *(navegación interactiva drill-down desde cualquier KPI agregado del dashboard hasta el listado exacto de registros que lo componen)*, `NFR-01`, `NFR-02`, `NFR-04`, `NFR-05`, `NFR-06`, `NFR-14` *(informes PDF compatibles con visualizadores estándar vía `pdf-lib`)*, `NFR-15` *(exportaciones CSV en UTF-8 conservando tildes y caracteres especiales)*, `NFR-18` *(objetivos separados de la emisión de facturas y con historial inmutable de cambios)*, `NFR-21` *(importe y divisa original de facturas inmutables; dashboard usa la conversión a moneda base)*, `NFR-22` *(precisión fija al céntimo: coincidencia exacta entre BD, PDF y sumas del dashboard)*, `NFR-24`, `NFR-25` *(auditoría completa de exportaciones e informes con usuario, fecha/hora UTC, filtros aplicados y número de registros)*, `NFR-26` *(limpieza automática de archivos temporales de informes tras periodo configurable sin afectar documentos legales)*, `NFR-27`, `NFR-28`, `NFR-42` *(exportaciones aplican estrictamente los filtros de permisos por rol y cartera)*, `NFR-45` *(RBAC centralizado en `AuthorizationServiceProxy`)*, `NFR-46` *(paginación en servidor e índices)*, `NFR-48`, `NFR-49`, `NFR-50`, `RB-01`, `RB-22` *(distinción contable entre `PAGADA` e `INCOBRABLE`)*, `RB-28`, `A-03` *(objetivos como herramienta informativa sin impacto en emisión)*, `A-15` *(ingresos recurrentes/MRR basados en agregación lineal determinista de suscripciones activas vigentes, sin IA ni modelos probabilísticos)*, `Q-07`, `Q-09` |
| **Patrones GoF en este slice** | **Factory Method** (`ReportExporterFactory` abstracta con `CsvExporterFactory` y `PdfExporterFactory` creando `IReportExporter` concretos: `CsvReportExporter` y `PdfReportExporter`, resueltos mediante `ReportExporterFactoryRegistry`), **Template Method** (`ReportGenerationTemplate` definiendo el flujo invariante validar filtros → cargar registros acotados por RBAC → construir columnas/filas → calcular resumen en moneda base → exportar vía `ReportExporterFactory` → almacenar temporalmente en R2 `tmp/reports/` → auditar `NFR-25`, con 5 subclases concretas: `FacturasReportGenerator`, `ClientesReportGenerator`, `CobrosReportGenerator`, `SuscripcionesReportGenerator`, `ResumenFinancieroReportGenerator`), **Facade** (`ReportingFacade` tras `AuthorizationServiceProxy`) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Dotar a InvoiceH de **visibilidad financiera ejecutiva, reporting exportable seguro y localización instantánea** sobre todo el ciclo de facturación y cobros, manteniendo precisión exacta al céntimo y aislamiento estricto por rol/cartera:

1. **Dashboard Financiero consolidado en moneda base (`FR-13`, `FR-30`, `FR-67`, `NFR-21`, `NFR-22`, `A-15`):**
   - Muestra KPIs consolidados en la moneda base del emisor (`configuracion_emisor.divisa_base`, por defecto `EUR`):
     - **Facturado bruto** (facturas emitidas en el periodo).
     - **Rectificado** (facturas rectificativas emitidas en el periodo).
     - **Facturado neto** (`facturadoBrutoCents - rectificadoCents`).
     - **Cobrado** (conciliaciones activas cuya fecha contable de cobro cae en el periodo).
     - **Pendiente del periodo** y **Pendiente acumulado total** (saldo vivo de facturas `EMITIDA`/`VENCIDA`).
     - **Vencido** (subconjunto vencido del pendiente del periodo y acumulado).
     - **Incobrable** (expedientes incobrables aprobados en el periodo, estrictamente separado de `Cobrado`, `RB-22`/`Q-07`).
     - **MRR de suscripciones activas** (`A-15`): agregación lineal determinista de las suscripciones en estado `ACTIVA` vigentes en `fechaReferencia` (normalizando `MENSUAL`, `TRIMESTRAL` y `ANUAL` a equivalente mensual entero en moneda base, sin IA ni estimación probabilística).
     - **Tasa de cobro** (en puntos básicos `tasaCobroBps`).
   - Filtros de visualización obligatorios por **`SEMANA`**, **`MES`** y **`ANIO`** (con `fechaReferencia` navegable anterior/siguiente y rango personalizado opcional), además de series temporales por tramo (días en semana/mes, meses en año) y desglose por estado de factura, categoría y divisa original.
   - **Ámbito por rol (`NFR-04`, `NFR-45`):** `ADMINISTRADOR` y `SUPERADMINISTRADOR` ven cifras globales de TurbineH (`alcance: 'GLOBAL'`); `LECTOR` ve únicamente cifras calculadas sobre los clientes de su cartera asignada + delegaciones vigentes (`alcance: 'CARTERA'`).
2. **Navegación interactiva *drill-down* (`FR-88`, `NFR-22`):**
   - Desde cualquier tarjeta de KPI (`FACTURADO`, `RECTIFICADO`, `COBRADO`, `PENDIENTE`, `PENDIENTE_ACUMULADO`, `VENCIDO`, `INCOBRABLE`, `MRR_ACTIVO`), el usuario hace clic y obtiene el listado paginado exacto de registros que componen esa cifra, con su suma verificada idéntica al céntimo al KPI y enlace directo a la ficha de cada documento/cliente/suscripción.
3. **Gestión de `ObjetivoFinanciero` con progreso e historial inmutable (`FR-24`, `FR-25`, `NFR-18`, `A-03`):**
   - `ADMINISTRADOR` y `SUPERADMINISTRADOR` crean, editan y desactivan objetivos **mensuales (`MENSUAL`)** o **anuales (`ANUAL`)** de **`FACTURACION`** o **`COBRO`** (en moneda base).
   - El dashboard muestra automáticamente el indicador de progreso (importe ejecutado vs objetivo, porcentaje en puntos básicos y estado `EN_CURSO` / `CUMPLIDO` / `NO_ALCANZADO`) de todos los objetivos vigentes que solapan con el periodo consultado.
   - Cada creación, modificación de importe/fechas/nombre o desactivación registra una entrada inmutable (*append-only*) en `objetivos_financieros_historial` (`NFR-18`), garantizando trazabilidad sin alterar nunca las facturas emitidas (`A-03`).
4. **Informes filtrables, `VistaGuardadaInforme`, exportación CSV/PDF y limpieza automática (`FR-68`, `FR-69`, `FR-77`, `NFR-14`, `NFR-15`, `NFR-25`, `NFR-26`, `NFR-42`):**
   - Generación de 5 tipos de informe estructurado mediante el patrón **Template Method** (`ReportGenerationTemplate`): `FACTURAS`, `CLIENTES`, `COBROS`, `SUSCRIPCIONES` y `RESUMEN_FINANCIERO`.
   - Exportación en **`CSV`** (UTF-8 con BOM `\uFEFF`, tildes/ñ íntegras, escapado RFC 4180 y protección anti-CSV-injection, `NFR-15`) y **`PDF`** (estándar multipágina con `pdf-lib`, sin Chromium, `NFR-14`) mediante el patrón **Factory Method** (`ReportExporterFactory`).
   - Aplicación estricta de permisos y cartera/delegaciones vigentes al generar el informe (`NFR-42`): un `LECTOR` jamás puede exportar registros fuera de su cartera ni descargar un archivo temporal generado por otro usuario.
   - Persistencia privada en R2 bajo `tmp/reports/{id}.{csv|pdf}` (`R2_PREFIXES.tmpReports`), catálogo en `informes_temporales` con caducidad configurable (`retencion_horas`, por defecto `24` horas), descarga privada vía `/api/v1/reports/exports/:id/download` (`FR-77`) y auditoría obligatoria con usuario, timestamp UTC, filtros aplicados y `numRegistros` (`NFR-25`).
   - Guardado, consulta, edición, eliminación y ejecución directa de **`VistaGuardadaInforme`** por usuario (`FR-69`).
   - **Limpieza automática de archivos temporales (`NFR-26`):** servicio `TempReportCleanupService` conectado al ciclo diario de `MantenimientoDiarioBatch` (`scheduled()`) y ejecutable manualmente por `ADMINISTRADOR`/`SUPERADMINISTRADOR` (`POST /api/v1/reports/cleanup`), que elimina de R2 **exclusivamente** objetos expirados con prefijo `tmp/reports/` (blindaje absoluto sobre `invoices/`, `attachments/`, `gestoria/` y `backups/`).
5. **Búsqueda global multisectorial rápida e indexada (`FR-41`, `FR-69`, `NFR-46`):**
   - Endpoint rápido `/api/v1/search?q=...` que busca simultáneamente en **7 categorías** respetando el alcance RBAC/cartera/delegaciones y `Q-09`:
     1. `CLIENTES` (nombre, razón social, `id_fiscal`, sector, ciudad)
     2. `CONTACTOS` (nombre, email, teléfono — solo de clientes accesibles)
     3. `FACTURAS` (número de factura, nombre/razón social de cliente, categoría, notas)
     4. `PRESUPUESTOS` (número de presupuesto, cliente, notas)
     5. `SUSCRIPCIONES` (nombre del plan, cliente, condiciones/enlace)
     6. `COBROS` (referencia de transacción, referencia recibida, concepto, ordenante — respetando `Q-09`)
     7. `INCIDENCIAS` (título, motivo, descripción, cliente)
   - Accesible desde cualquier pantalla mediante la barra de búsqueda global en `Layout.tsx` (atajo `Ctrl+K` / `Cmd+K`) y en la vista dedicada `/buscar` con filtros por categoría.

### 2.2. Qué entra exactamente en `SLICE-11`
1. **Persistencia D1 y esquema Drizzle (migración `0012`):**
   - `migrations/0012_reporting_objectives_views_exports.sql` y `src/infrastructure/db/schema/reporting.ts` (re-exportado en `src/infrastructure/db/schema/index.ts`) con 4 tablas:
     - `objetivos_financieros` (con `version` para concurrencia optimista y trigger anti-borrado físico)
     - `objetivos_financieros_historial` (trigger anti-UPDATE y anti-DELETE: estrictamente *append-only*, `NFR-18`)
     - `vistas_guardadas_informes` (con `version` para concurrencia optimista)
     - `informes_temporales` (catálogo de archivos temporales en R2 `tmp/reports/` con trigger anti-borrado físico para conservar trazabilidad `NFR-25`/`NFR-26`)
   - Índices de soporte para búsqueda global y agregaciones de dashboard.
   - Actualización estrictamente aditiva e idempotente de `seeds/seed.sql` (`schema_version = '0012'`, objetivos demo, historial inicial y vistas guardadas demo; sin alterar ninguna fila de `SLICE-01`..`SLICE-10`).
2. **Vocabulario compartido y esquemas Zod:**
   - `src/shared/reporting.ts` (enums cerrados de granularidad, métricas *drill-down*, tipos de objetivo, formatos de informe, tipos de informe, estados de informe temporal y categorías de búsqueda global).
   - `src/shared/schemas/reporting.ts` (esquemas Zod completos con mensajes en español).
3. **Dominio puro (`src/domain/reporting/`):**
   - `date-windows.ts`: cálculo determinista de ventanas `SEMANA` (ISO lunes–domingo), `MES` y `ANIO` + generación de cubos (*buckets*) de serie temporal sin efectos DST (`src/shared/datetime.ts`).
   - `kpi-calculator.ts`: agregación exacta en céntimos enteros (`src/shared/money.ts`), conversión por `tasaMicros` con `BigInt` *half-away-from-zero*, normalización lineal de MRR (`A-15`), cálculo de `tasaCobroBps` y cálculo de progreso de `ObjetivoFinanciero` (`NFR-18`, `NFR-22`).
   - `report-types.ts`: contratos puros `ReportDataset`, `ReportColumn`, `ReportRow`, `ReportSummaryMetric`, `ExportedReportArtifact`, `IReportExporter` y clase abstracta **`ReportExporterFactory`** (**Factory Method**).
   - `temp-report-policy.ts`: validación de prefijo `tmp/reports/` (`NFR-26`), cálculo de `expiresAt` a partir de horas de retención configurables (`1..168` h, defecto `24` h) y saneamiento de nombres de archivo.
4. **Infraestructura de exportación (`src/infrastructure/export/`):**
   - `csv-report-exporter.ts`: `CsvReportExporter` y `CsvExporterFactory` (UTF-8 con BOM `\uFEFF`, escapado RFC 4180 y protección anti-fórmulas `NFR-15`).
   - `pdf-report-exporter.ts`: `PdfReportExporter` y `PdfExporterFactory` (`pdf-lib` multipágina reutilizando `src/infrastructure/pdf/pdf-helpers.ts`, `NFR-14`).
   - `report-exporter-registry.ts`: `ReportExporterFactoryRegistry` (OCP).
5. **Aplicación (`src/application/`):**
   - `src/application/reporting/ports.ts`: interfaces `IReportingRepository`, `ITempReportStoragePort`, `ITempReportCleanupService`.
   - `src/application/reporting/report-generation-template.ts`: clase abstracta **`ReportGenerationTemplate`** (**Template Method**) y sus 5 subclases concretas (`FacturasReportGenerator`, `ClientesReportGenerator`, `CobrosReportGenerator`, `SuscripcionesReportGenerator`, `ResumenFinancieroReportGenerator`).
   - `src/application/reporting/temp-report-cleanup-service.ts`: `TempReportCleanupService` (`NFR-26`).
   - `src/application/facades/reporting-facade.ts`: `ReportingFacade` (`IReportingFacade`).
   - Extensión de `src/domain/security/roles.ts`, `src/domain/security/audit-actions.ts`, `src/application/billing/idempotency.ts`, `src/application/security/authorization-proxy.ts` y gancho opcional `tempReportCleaner` en `MantenimientoDiarioBatch` (`src/application/batch/mantenimiento-diario-batch.ts`).
6. **Infraestructura D1 y R2 (`src/infrastructure/`):**
   - `src/infrastructure/db/repositories/reporting-repository.ts`: `ReportingRepository` (consultas agregadas, *drill-down* paginado, CRUD de objetivos + historial, CRUD de vistas guardadas, catálogo de informes temporales y búsqueda global indexada con alcance RBAC/cartera/delegaciones).
   - `src/infrastructure/storage/r2-temp-report-storage.ts`: `R2TempReportStorage` (put/get/delete exclusivamente bajo `tmp/reports/`).
   - Composición actualizada en `src/worker/composition.ts`.
7. **API REST (Hono):**
   - `src/worker/routes/dashboard.ts` montado en `/api/v1/dashboard`.
   - `src/worker/routes/objectives.ts` montado en `/api/v1/objectives`.
   - `src/worker/routes/reports.ts` montado en `/api/v1/reports`.
   - `src/worker/routes/search.ts` montado en `/api/v1/search`.
   - Montaje en `src/worker/app.ts`.
8. **Interfaz de usuario (React + Tailwind CSS responsive):**
   - Activación del ítem **«Dashboard»** (`/dashboard`) en `Layout.tsx` + barra de **búsqueda global rápida** (`Ctrl+K` / `Cmd+K`) en la cabecera superior de `Layout.tsx`.
   - Rutas en `src/client/App.tsx`: `/dashboard`, `/informes`, `/buscar`.
   - Vistas en `src/client/features/reporting/`:
     - `DashboardPage.tsx`: selector de periodo (`Semana` / `Mes` / `Año`, navegación anterior/siguiente), tarjetas KPI clicables con panel/modal de *drill-down* paginado, gráfica de barras SVG pura (sin librerías pesadas) de evolución Facturado vs Cobrado, desglose por estado/categoría/divisa y bloque de **Objetivos Financieros** (barras de progreso, creación/edición para `ADMINISTRADOR`/`SUPERADMINISTRADOR` y modal de historial de cambios).
     - `ReportsPage.tsx`: generador de informes filtrables (5 tipos × `CSV`/`PDF`), gestión de **Vistas Guardadas** (guardar filtros, aplicar en 1 clic, ejecutar exportación, editar/eliminar), tabla de **Exportaciones Temporales** con botón de descarga privada y botón de **Limpieza de temporales expirados** (solo `ADMINISTRADOR`/`SUPERADMINISTRADOR`).
     - `GlobalSearchModal.tsx` (en cabecera de `Layout.tsx`) y `GlobalSearchPage.tsx` (`/buscar`).

### 2.3. Qué queda explícitamente FUERA de `SLICE-11`
- **NO** implementar edición de `ConfiguracionEmisor` con caché `Singleton` acotada al isolate (`SLICE-12`).
- **NO** implementar `PeriodoContable` (cierre mensual/trimestral y reapertura auditada), `PaqueteGestoriaBuilder` (ZIP versionado para gestoría), importación CSV de clientes, importación de facturas `MIGRADA`, `SolicitudAnonimizacion` RGPD, `CopiaSeguridadBatch` ni API externa con API Keys (`SLICE-12`).
- **NO** utilizar Inteligencia Artificial, modelos predictivos ni estimaciones probabilísticas para calcular ingresos o previsiones (`A-15`, `Invariante #10`).
- **NO** exponer URLs públicas de R2 ni URLs prefirmadas sin verificación de sesión y permisos (`FR-77`, `Invariante #6`).
- **NO** instalar librerías de generación de PDF basadas en Chromium/Puppeteer ni dependencias nativas de Node (`Invariante #9`).
- **NO** modificar el comportamiento de rutas previas (`/` sigue apuntando a `HealthPage`) ni romper tests de `SLICE-01`..`SLICE-10`.

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0012_reporting_objectives_views_exports.sql`)

> **Nota sobre numeración:** el repositorio contiene `0001_init_system.sql` hasta `0011_operations_approvals_alerts_comments.sql`, por lo que esta migración debe nombrarse exactamente `migrations/0012_reporting_objectives_views_exports.sql`.

```sql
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
```

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/reporting.ts`)
- Reflejar 1:1 las 4 tablas anteriores (`objetivosFinancieros`, `objetivosFinancierosHistorial`, `vistasGuardadasInformes`, `informesTemporales`) importando los arrays `const` cerrados desde `src/shared/reporting.ts`.
- Exportar tipos `$inferSelect` y `$inferInsert` para las 4 tablas.
- Re-exportar `export * from './reporting';` en `src/infrastructure/db/schema/index.ts`.

### 3.3. Almacenamiento en Cloudflare R2 (`tmp/reports/`)
- **Prefijo obligatorio:** `R2_PREFIXES.tmpReports` (`tmp/reports/`), definido ya en `src/infrastructure/storage/prefixes.ts`.
- **Formato de clave determinista:** `tmp/reports/${informeId}.${ext}` donde `ext` es `'csv'` o `'pdf'`.
- **Metadatos R2 (`httpMetadata` + `customMetadata`):**
  - `httpMetadata.contentType`: `'text/csv; charset=utf-8'` para CSV, `'application/pdf'` para PDF.
  - `customMetadata`: `{ reportId, tipoInforme, formato, requestedByUserId, expiresAt, sha256 }`.
- **Seguridad (`FR-77`, `Invariante #6`):** jamás se genera ni devuelve una URL pública de R2. La descarga ocurre únicamente mediante `GET /api/v1/reports/exports/:id/download` (cabeceras `Content-Disposition: attachment; filename="..."`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`).
- **Blindaje de limpieza (`NFR-26`):** `R2TempReportStorage.deleteTempReport(r2Key)` rechaza con error cualquier clave que no empiece estrictamente por `'tmp/reports/'` o que contenga `'..'`, haciendo imposible borrar objetos de `invoices/`, `attachments/`, `gestoria/` o `backups/`.

### 3.4. Datos sintéticos de seed (`seeds/seed.sql`)
Añadir al final de `seeds/seed.sql` (estrictamente aditivo, `INSERT OR IGNORE`, sin modificar ninguna fila de `SLICE-01`..`SLICE-10` y actualizando `schema_version` a `'0012'`):
- `UPDATE system_metadata SET value = '0012', updated_at = '2026-12-11T00:00:00.000Z' WHERE key = 'schema_version';`
- **3 `objetivos_financieros` demo (año 2026 y diciembre 2026):**
  1. `b1000000-0000-4000-8000-000000000001`: `'Objetivo Facturación Diciembre 2026'`, `FACTURACION`, `MENSUAL`, `'2026-12'`, `500000` (5.000,00 EUR), `2026-12-01`..`2026-12-31`, `activo = 1`.
  2. `b1000000-0000-4000-8000-000000000002`: `'Objetivo Cobro Diciembre 2026'`, `COBRO`, `MENSUAL`, `'2026-12'`, `400000` (4.000,00 EUR), `2026-12-01`..`2026-12-31`, `activo = 1`.
  3. `b1000000-0000-4000-8000-000000000003`: `'Objetivo Facturación Anual 2026'`, `FACTURACION`, `ANUAL`, `'2026'`, `2500000` (25.000,00 EUR), `2026-01-01`..`2026-12-31`, `activo = 1`.
- **3 filas iniciales en `objetivos_financieros_historial`** (`tipo_cambio = 'CREACION'`, `cambiado_por_usuario_id = '00000000-0000-4000-8000-000000000002'`).
- **2 `vistas_guardadas_informes` demo:**
  1. `b3000000-0000-4000-8000-000000000001` (de `admin@turbineh.com`): `'Facturas pendientes Q4 2026'`, `FACTURAS`, `CSV`, filtros `{"estados":["EMITIDA","VENCIDA"],"desde":"2026-10-01","hasta":"2026-12-31"}`.
  2. `b3000000-0000-4000-8000-000000000002` (de `lector@turbineh.com`): `'Mi cartera de clientes activos'`, `CLIENTES`, `PDF`, filtros `{"estado":"ACTIVO"}`.

---

## 4. Contratos REST (Hono) y validación (Zod)

### 4.1. Nuevos permisos (`src/domain/security/roles.ts`) y acciones de auditoría (`src/domain/security/audit-actions.ts`)

**Permisos a añadir a `PERMISOS`:**
- En `RolLector` (heredados automáticamente por `RolAdministrador` y `RolSuperadministrador`):
  - `DASHBOARD_READ: 'dashboard.read'` (acotado a cartera + delegaciones vigentes para `LECTOR`)
  - `OBJECTIVES_READ: 'objectives.read'` (solo lectura de objetivos vigentes)
  - `REPORTS_READ: 'reports.read'` (ver sus propias vistas guardadas e informes temporales)
  - `REPORTS_EXPORT: 'reports.export'` (exportar CSV/PDF acotado estrictamente a su cartera, `NFR-42`)
  - `REPORTS_VIEWS_MANAGE: 'reports.views.manage'` (CRUD sobre sus propias `VistaGuardadaInforme`)
  - `SEARCH_GLOBAL: 'search.global'` (búsqueda global acotada a su cartera + delegaciones y `Q-09`)
- En `RolAdministrador` (heredados por `RolSuperadministrador`):
  - `DASHBOARD_READ_ALL: 'dashboard.read_all'` (alcance global sobre toda la empresa)
  - `OBJECTIVES_MANAGE: 'objectives.manage'` (crear, editar y desactivar/reactivar `ObjetivoFinanciero`, `FR-24`)
  - `REPORTS_READ_ALL: 'reports.read_all'` (consultar listado global de informes temporales generados y auditar)
  - `REPORTS_CLEANUP: 'reports.cleanup'` (disparar limpieza manual de informes temporales expirados, `NFR-26`)

**Acciones de auditoría a añadir a `AUDIT_ACTIONS`:**
- `OBJECTIVE_CREATED: 'OBJECTIVE_CREATED'`
- `OBJECTIVE_UPDATED: 'OBJECTIVE_UPDATED'`
- `OBJECTIVE_DEACTIVATED: 'OBJECTIVE_DEACTIVATED'`
- `OBJECTIVE_REACTIVATED: 'OBJECTIVE_REACTIVATED'`
- `REPORT_VIEW_CREATED: 'REPORT_VIEW_CREATED'`
- `REPORT_VIEW_UPDATED: 'REPORT_VIEW_UPDATED'`
- `REPORT_VIEW_DELETED: 'REPORT_VIEW_DELETED'`
- `REPORT_EXPORTED: 'REPORT_EXPORTED'` *(obligatorio por `NFR-25`)*
- `REPORT_DOWNLOADED: 'REPORT_DOWNLOADED'` *(obligatorio por `FR-77` / `NFR-25`)*
- `REPORT_CLEANUP_EXECUTED: 'REPORT_CLEANUP_EXECUTED'` *(obligatorio por `NFR-26`)*

**Entidades a añadir a `AUDIT_ENTITIES`:**
- `OBJETIVO_FINANCIERO: 'ObjetivoFinanciero'`
- `VISTA_GUARDADA_INFORME: 'VistaGuardadaInforme'`
- `INFORME_TEMPORAL: 'InformeTemporal'`

### 4.2. Tabla de endpoints REST (`/api/v1/*`)

Todos los endpoints exigen sesión autenticada (`authSession`) y pasan sin excepción por `AuthorizationServiceProxy` (`NFR-45`).

| Método | Ruta | Permiso requerido | Alcance / Cartera | Idempotency-Key | Respuestas |
|---|---|---|---|---|---|
| `GET` | `/api/v1/dashboard` | `dashboard.read` | `GLOBAL` si `dashboard.read_all`; `CARTERA` (cartera + delegaciones vigentes) para `LECTOR` | No | `200`, `400`, `401`, `403` |
| `GET` | `/api/v1/dashboard/drilldown` | `dashboard.read` | Mismo alcance estricto que `/dashboard` (`FR-88`) | No | `200`, `400`, `401`, `403` |
| `GET` | `/api/v1/objectives` | `objectives.read` | Objetivos corporativos; progreso calculado sobre alcance del actor | No | `200`, `400`, `401`, `403` |
| `POST` | `/api/v1/objectives` | `objectives.manage` | Solo `ADMINISTRADOR` / `SUPERADMINISTRADOR` (`FR-24`) | Opcional | `201`, `400`, `401`, `403`, `409`, `422` |
| `PATCH` | `/api/v1/objectives/:id` | `objectives.manage` | Solo `ADMINISTRADOR` / `SUPERADMINISTRADOR` + concurrencia optimista (`version`) | No | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/objectives/:id/deactivate` | `objectives.manage` | Solo `ADMINISTRADOR` / `SUPERADMINISTRADOR` + `version` + `motivo` | No | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/objectives/:id/reactivate` | `objectives.manage` | Solo `ADMINISTRADOR` / `SUPERADMINISTRADOR` + `version` + `motivo` | No | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/objectives/:id/history` | `objectives.read` | Historial inmutable ordenado descendente (`NFR-18`) | No | `200`, `401`, `403`, `404` |
| `GET` | `/api/v1/reports/views` | `reports.read` | Vistas guardadas del usuario autenticado (`usuario_id = actor.id`) | No | `200`, `400`, `401`, `403` |
| `POST` | `/api/v1/reports/views` | `reports.views.manage` | Crea vista propiedad del usuario autenticado | No | `201`, `400`, `401`, `403`, `409`, `422` |
| `PATCH` | `/api/v1/reports/views/:id` | `reports.views.manage` | Solo el propietario (`usuario_id = actor.id`) + `version` | No | `200`, `400`, `401`, `403`, `404`, `409` |
| `DELETE` | `/api/v1/reports/views/:id` | `reports.views.manage` | Solo el propietario (`usuario_id = actor.id`) | No | `200`, `401`, `403`, `404` |
| `POST` | `/api/v1/reports/export` | `reports.export` | Aplica filtro estricto de cartera para `LECTOR` (`NFR-42`); audita `REPORT_EXPORTED` (`NFR-25`) | Soportado (`REPORT_EXPORT`) | `201`, `400`, `401`, `403`, `409`, `422` |
| `GET` | `/api/v1/reports/exports` | `reports.read` | Propias para `LECTOR`; todas o filtradas por `usuarioId` si `reports.read_all` | No | `200`, `400`, `401`, `403` |
| `GET` | `/api/v1/reports/exports/:id/download` | `reports.read` | Propietario exacto (`solicitado_por_usuario_id = actor.id`) o `reports.read_all`; nunca `LECTOR` ajeno (`FR-77`, `NFR-42`) | No | `200` (binario), `401`, `403`, `404` (si expirado/eliminado) |
| `POST` | `/api/v1/reports/cleanup` | `reports.cleanup` | Solo `ADMINISTRADOR` / `SUPERADMINISTRADOR`; limpia expirados en `tmp/reports/` (`NFR-26`) | No | `200`, `400`, `401`, `403` |
| `GET` | `/api/v1/search` | `search.global` | Búsqueda multisectorial acotada estrictamente por cartera/delegaciones y `Q-09` (`FR-41`, `FR-69`) | No | `200`, `400`, `401`, `403` |

### 4.3. Vocabulario compartido (`src/shared/reporting.ts`) y esquemas Zod (`src/shared/schemas/reporting.ts`)

**Enums cerrados en `src/shared/reporting.ts`:**
- `DASHBOARD_GRANULARITY_VALUES = ['SEMANA', 'MES', 'ANIO'] as const`
- `DASHBOARD_DRILLDOWN_METRIC_VALUES = ['FACTURADO', 'RECTIFICADO', 'COBRADO', 'PENDIENTE', 'PENDIENTE_ACUMULADO', 'VENCIDO', 'INCOBRABLE', 'MRR_ACTIVO'] as const`
- `TIPO_OBJETIVO_VALUES = ['FACTURACION', 'COBRO'] as const`
- `PERIODICIDAD_OBJETIVO_VALUES = ['MENSUAL', 'ANUAL'] as const`
- `TIPO_CAMBIO_OBJETIVO_VALUES = ['CREACION', 'ACTUALIZACION', 'DESACTIVACION', 'REACTIVACION'] as const`
- `ESTADO_PROGRESO_OBJETIVO_VALUES = ['EN_CURSO', 'CUMPLIDO', 'NO_ALCANZADO'] as const`
- `FORMATO_INFORME_VALUES = ['CSV', 'PDF'] as const`
- `TIPO_INFORME_VALUES = ['FACTURAS', 'CLIENTES', 'COBROS', 'SUSCRIPCIONES', 'RESUMEN_FINANCIERO'] as const`
- `ESTADO_INFORME_TEMPORAL_VALUES = ['DISPONIBLE', 'ELIMINADO'] as const`
- `ALCANCE_REPORTING_VALUES = ['GLOBAL', 'CARTERA'] as const`
- `SEARCH_CATEGORY_VALUES = ['CLIENTES', 'CONTACTOS', 'FACTURAS', 'PRESUPUESTOS', 'SUSCRIPCIONES', 'COBROS', 'INCIDENCIAS'] as const`

**Contratos Zod principales en `src/shared/schemas/reporting.ts` (todos los mensajes de error en español):**
1. **`DashboardQuerySchema`:**
   - `granularity`: `z.enum(DASHBOARD_GRANULARITY_VALUES).default('MES')`
   - `fechaReferencia`: `BusinessDateSchema.optional()` (por defecto fecha contable UTC de hoy)
   - `desde` / `hasta`: `BusinessDateSchema.optional()` (si se envían ambos, valida `desde <= hasta` y ventana máxima de `366` días; si solo se envía uno, `400`)
   - `clienteId`: `UuidSchema.optional()` (si `LECTOR` pasa un `clienteId` fuera de su cartera, `AuthorizationServiceProxy` devuelve `403 Forbidden`)
   - `divisa`: `CurrencyCodeSchema.optional()` (filtra por divisa original, manteniendo totales en moneda base)
2. **`DashboardDrilldownQuerySchema`:**
   - Extiende `DashboardQuerySchema` añadiendo:
     - `metric`: `z.enum(DASHBOARD_DRILLDOWN_METRIC_VALUES)` (obligatorio)
     - `limit`: `z.coerce.number().int().min(1).max(100).default(25)`
     - `offset`: `z.coerce.number().int().min(0).default(0)`
3. **`CreateObjectiveRequestSchema`:**
   - `nombre`: `z.string().trim().min(3).max(120)`
   - `tipo`: `z.enum(TIPO_OBJETIVO_VALUES)`
   - `periodicidad`: `z.enum(PERIODICIDAD_OBJETIVO_VALUES)`
   - `periodo`: `z.string().trim()` validado por `.superRefine`:
     - Si `periodicidad === 'MENSUAL'`: formato estricto `/^\d{4}-(0[1-9]|1[0-2])$/` (`YYYY-MM`); calcula automáticamente `fechaInicio = YYYY-MM-01` y `fechaFin = YYYY-MM-<ultimoDia>` salvo coincidencia exacta.
     - Si `periodicidad === 'ANUAL'`: formato estricto `/^\d{4}$/` (`YYYY`, rango `2020..2099`); calcula `fechaInicio = YYYY-01-01` y `fechaFin = YYYY-12-31`.
   - `importeObjetivoCents`: `z.number().int().positive('El importe objetivo debe ser mayor que 0 céntimos.')`
   - `notas`: `z.string().trim().max(500).nullable().optional()`
   - `motivo`: `z.string().trim().min(3, 'Indique el motivo del alta del objetivo.').max(300).default('Configuración inicial de objetivo')`
4. **`UpdateObjectiveRequestSchema`:**
   - `nombre`: `z.string().trim().min(3).max(120).optional()`
   - `importeObjetivoCents`: `z.number().int().positive().optional()`
   - `notas`: `z.string().trim().max(500).nullable().optional()`
   - `motivo`: `z.string().trim().min(3, 'Debe indicar el motivo del cambio para el historial de auditoría.').max(300)` *(obligatorio por `NFR-18`)*
   - `version`: `z.number().int().min(1)` *(obligatorio para concurrencia optimista `409`)*
   - `.refine`: exige al menos un campo modificable (`nombre`, `importeObjetivoCents` o `notas`).
5. **`ToggleObjectiveRequestSchema` (para `/deactivate` y `/reactivate`):**
   - `motivo`: `z.string().trim().min(3).max(300)`
   - `version`: `z.number().int().min(1)`
6. **`ReportFiltersSchema`:**
   - `desde`: `BusinessDateSchema.optional()`
   - `hasta`: `BusinessDateSchema.optional()` (con `.refine` `desde <= hasta`)
   - `clienteId`: `UuidSchema.optional()`
   - `estados`: `z.array(z.string().trim().min(1).max(40)).max(15).optional()`
   - `estado`: `z.string().trim().min(1).max(40).optional()`
   - `tipo`: `z.string().trim().min(1).max(40).optional()`
   - `divisa`: `CurrencyCodeSchema.optional()`
   - `sector`: `z.string().trim().min(1).max(80).optional()`
   - `categoriaFacturaId`: `UuidSchema.optional()`
   - `granularity`: `z.enum(DASHBOARD_GRANULARITY_VALUES).optional()` (para `RESUMEN_FINANCIERO`)
   - `fechaReferencia`: `BusinessDateSchema.optional()`
7. **`CreateSavedReportViewRequestSchema` / `UpdateSavedReportViewRequestSchema`:**
   - `nombre`: `z.string().trim().min(2).max(100)`
   - `descripcion`: `z.string().trim().max(300).nullable().optional()`
   - `tipoInforme`: `z.enum(TIPO_INFORME_VALUES)`
   - `filtros`: `ReportFiltersSchema.default({})`
   - `formatoExportacion`: `z.enum(FORMATO_INFORME_VALUES)`
   - (En `PATCH`: además `version: z.number().int().min(1)`).
8. **`ExportReportRequestSchema`:**
   - `tipoInforme`: `z.enum(TIPO_INFORME_VALUES)`
   - `formato`: `z.enum(FORMATO_INFORME_VALUES)`
   - `filtros`: `ReportFiltersSchema.default({})`
   - `vistaGuardadaId`: `UuidSchema.optional()`
   - `retencionHoras`: `z.number().int().min(1).max(168).default(24)` *(configurable para `NFR-26`)*
9. **`CleanupTempReportsRequestSchema`:**
   - `fechaCorteUtc`: `UtcIsoSchema.optional()` *(para pruebas/Modo Demo: permite simular limpieza en un instante futuro sin esperar 24 h reales)*
10. **`GlobalSearchQuerySchema`:**
    - `q`: `z.string().trim().min(2, 'Introduzca al menos 2 caracteres para buscar.').max(100)`
    - `categories`: `z.string().optional()` (lista separada por comas de `SEARCH_CATEGORY_VALUES`, por defecto todas)
    - `limitPerCategory`: `z.coerce.number().int().min(1).max(20).default(5)`

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Archivos a crear y modificar

| Capa | Archivo | Responsabilidad |
|---|---|---|
| **Shared** | `src/shared/reporting.ts` | Vocabulario cerrado y tipos compartidos de reporting, objetivos y búsqueda global |
| **Shared** | `src/shared/schemas/reporting.ts` | Contratos Zod de entrada y DTOs de respuesta |
| **Domain** | `src/domain/reporting/date-windows.ts` | Cálculo puro de ventanas `SEMANA`/`MES`/`ANIO` y cubos temporales en UTC/BusinessDate |
| **Domain** | `src/domain/reporting/kpi-calculator.ts` | Fórmulas exactas al céntimo, conversión por micros `BigInt`, MRR lineal (`A-15`), `tasaCobroBps` y progreso de objetivos |
| **Domain** | `src/domain/reporting/report-types.ts` | `IReportExporter`, `ReportDataset`, `ExportedReportArtifact` y **`ReportExporterFactory`** (**Factory Method**) |
| **Domain** | `src/domain/reporting/temp-report-policy.ts` | Validación de prefijo `tmp/reports/`, cálculo de `expiresAt` y saneamiento de nombres de archivo |
| **Domain** | `src/domain/security/roles.ts` *(modificar)* | Nuevos permisos `dashboard.*`, `objectives.*`, `reports.*`, `search.global` |
| **Domain** | `src/domain/security/audit-actions.ts` *(modificar)* | Nuevas acciones `OBJECTIVE_*`, `REPORT_*` y entidades |
| **Infrastructure** | `src/infrastructure/db/schema/reporting.ts` | Esquema Drizzle de las 4 tablas nuevas |
| **Infrastructure** | `src/infrastructure/db/schema/index.ts` *(modificar)* | Re-exportación de `./reporting` |
| **Infrastructure** | `src/infrastructure/export/csv-report-exporter.ts` | `CsvReportExporter` + `CsvExporterFactory` (UTF-8 BOM, RFC 4180, anti-CSV-injection) |
| **Infrastructure** | `src/infrastructure/export/pdf-report-exporter.ts` | `PdfReportExporter` + `PdfExporterFactory` (`pdf-lib` multipágina, `NFR-14`) |
| **Infrastructure** | `src/infrastructure/export/report-exporter-registry.ts` | `ReportExporterFactoryRegistry` |
| **Infrastructure** | `src/infrastructure/storage/r2-temp-report-storage.ts` | `R2TempReportStorage` acotado estrictamente a `tmp/reports/` |
| **Infrastructure** | `src/infrastructure/db/repositories/reporting-repository.ts` | `ReportingRepository` (agregaciones, *drill-down*, objetivos + historial, vistas, temporales y búsqueda global) |
| **Application** | `src/application/reporting/ports.ts` | Puertos `IReportingRepository`, `ITempReportStoragePort`, `ITempReportCleanupService` |
| **Application** | `src/application/reporting/report-generation-template.ts` | **`ReportGenerationTemplate`** (**Template Method**) + 5 generadores concretos |
| **Application** | `src/application/reporting/temp-report-cleanup-service.ts` | `TempReportCleanupService` (`NFR-26`) |
| **Application** | `src/application/facades/reporting-facade.ts` | **`ReportingFacade`** (`IReportingFacade`) |
| **Application** | `src/application/security/authorization-proxy.ts` *(modificar)* | Métodos protegidos de dashboard, objetivos, informes, descarga, limpieza y búsqueda global |
| **Application** | `src/application/billing/idempotency.ts` *(modificar)* | Añadir `'REPORT_EXPORT'` a `IdempotencyOperation` |
| **Application** | `src/application/batch/mantenimiento-diario-batch.ts` *(modificar)* | Gancho opcional `tempReportCleaner` ejecutado en el ciclo diario de `scheduled()` |
| **Worker** | `src/worker/routes/dashboard.ts`, `objectives.ts`, `reports.ts`, `search.ts` | Rutas Hono `/api/v1/dashboard`, `/objectives`, `/reports`, `/search` |
| **Worker** | `src/worker/composition.ts`, `src/worker/app.ts` *(modificar)* | Cableado DI de `ReportingFacade`, `TempReportCleanupService` y montaje de rutas |
| **Client** | `src/client/api/reporting.ts` | Cliente HTTP tipado hacia los 4 módulos de endpoints |
| **Client** | `src/client/features/reporting/*` | `DashboardPage.tsx`, `ReportsPage.tsx`, `GlobalSearchModal.tsx`, `GlobalSearchPage.tsx`, subcomponentes de KPIs/drill-down/objetivos |
| **Client** | `src/client/components/Layout.tsx`, `src/client/App.tsx` *(modificar)* | Activación de enlace `/dashboard`, acceso a `/informes`, buscador global `Ctrl+K`/`Cmd+K` en cabecera y rutas |

### 5.2. Patrón GoF 1: Factory Method (`ReportExporterFactory`)

```ts
// src/domain/reporting/report-types.ts
export interface ReportColumn {
  readonly key: string;
  readonly header: string;
  readonly align?: 'left' | 'right';
}

export interface ReportSummaryMetric {
  readonly label: string;
  readonly value: string;
}

export interface ReportDataset {
  readonly reportId: string;
  readonly tipoInforme: TipoInforme;
  readonly titulo: string;
  readonly subtitulo: string;
  readonly generatedAtUtc: UtcIsoString;
  readonly generatedByEmail: string;
  readonly alcance: AlcanceReporting;
  readonly monedaBase: string;
  readonly filtrosAplicados: Record<string, unknown>;
  readonly columns: readonly ReportColumn[];
  readonly rows: readonly Record<string, string>[];
  readonly summary: readonly ReportSummaryMetric[];
}

export interface ExportedReportArtifact {
  readonly formato: FormatoInforme;
  readonly mimeType: string;
  readonly fileExtension: 'csv' | 'pdf';
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

export interface IReportExporter {
  readonly formato: FormatoInforme;
  readonly mimeType: string;
  readonly fileExtension: 'csv' | 'pdf';
  export(dataset: ReportDataset): Promise<ExportedReportArtifact>;
}

/** Creador abstracto del patrón Factory Method (docs/ARCHITECTURE.md §5.1). */
export abstract class ReportExporterFactory {
  abstract readonly formato: FormatoInforme;
  abstract createExporter(): IReportExporter;

  async generate(dataset: ReportDataset): Promise<ExportedReportArtifact> {
    const exporter = this.createExporter();
    return exporter.export(dataset);
  }
}
```

- **`CsvExporterFactory extends ReportExporterFactory`** → devuelve `new CsvReportExporter()`:
  - Codifica en UTF-8 anteponiendo BOM (`0xEF 0xBB 0xBF`) para apertura directa con tildes/ñ en Excel/LibreOffice (`NFR-15`).
  - Cabecera con `columns.map((c) => c.header)`, delimitador `;` o `,` — **decisión cerrada: coma `,` estándar RFC 4180** con entrecomillado obligatorio cuando la celda contiene `,`, `"`, `\n` o `\r` (escapando `"` como `""`).
  - **Neutralización anti-CSV-injection:** si una celda textual comienza por `=`, `+`, `-`, `@`, `\t` o `\r` (y no es un número negativo puro con formato `^-?\d+([.,]\d+)?$`), se prefija con `'` antes de entrecomillar.
  - Calcula `sha256` vía Web Crypto API (`computeSha256Hex`).
- **`PdfExporterFactory extends ReportExporterFactory`** → devuelve `new PdfReportExporter()`:
  - Genera PDF estándar A4 horizontal (landscape `841.89 × 595.28` pt) con `pdf-lib` y fuentes estándar `StandardFonts.Helvetica` / `HelveticaBold`, 100 % compatible con V8 isolate (`NFR-14`, `Invariante #9`).
  - Saneado WinAnsi para caracteres españoles (`á é í ó ú ñ ü €` reutilizando `src/infrastructure/pdf/pdf-helpers.ts`).
  - Incluye: cabecera corporativa TurbineH, título, subtítulo, alcance (`GLOBAL` / `CARTERA`), fecha UTC, bloque de filtros aplicados, tabla paginada automáticamente con repetición de cabecera en páginas siguientes, caja de resumen de totales en moneda base y pie de página `Página X de Y`.
- **`ReportExporterFactoryRegistry`:** mapa `Map<FormatoInforme, ReportExporterFactory>` que resuelve `CSV` → `CsvExporterFactory` y `PDF` → `PdfExporterFactory` sin `switch` en la capa de aplicación (Principio Abierto/Cerrado).

### 5.3. Patrón GoF 2: Template Method (`ReportGenerationTemplate`)

```ts
// src/application/reporting/report-generation-template.ts
export abstract class ReportGenerationTemplate<TRaw> {
  abstract readonly tipoInforme: TipoInforme;

  /** Esqueleto fijo (final) del patrón Template Method. */
  async execute(input: GenerateReportTemplateInput): Promise<GeneratedTempReportResult> {
    const normalizedFilters = this.validateAndNormalizeFilters(input.filtros);
    const records = await this.loadScopedRecords(input.scope, normalizedFilters);
    const dataset = this.buildDataset({
      reportId: input.reportId,
      actor: input.actor,
      scope: input.scope,
      monedaBase: input.monedaBase,
      generatedAtUtc: input.generatedAtUtc,
      filtros: normalizedFilters,
      records,
    });
    const factory = this.deps.exporterRegistry.getFactory(input.formato);
    const artifact = await factory.generate(dataset);
    // Persistencia privada en R2 (tmp/reports/{id}.{ext}) + catálogo D1 + auditoría NFR-25
    return this.persistAndAudit(input, normalizedFilters, dataset, artifact);
  }

  protected validateAndNormalizeFilters(filtros: ReportFilters): ReportFilters { return filtros; }
  protected abstract loadScopedRecords(scope: ReportingScope, filtros: ReportFilters): Promise<TRaw>;
  protected abstract buildDataset(ctx: BuildDatasetContext<TRaw>): ReportDataset;
}
```

**5 subclases concretas:**
1. **`FacturasReportGenerator` (`FACTURAS`):** columnas `Número`, `Fecha emisión`, `Vencimiento`, `Cliente`, `Tipo`, `Estado`, `Divisa`, `Total original`, `Total (Moneda base)`, `Saldo pendiente (Base)`, `Categoría`. Resumen: nº facturas, facturado total en moneda base, saldo pendiente total en moneda base.
2. **`ClientesReportGenerator` (`CLIENTES`):** columnas `Nombre`, `Razón social`, `ID Fiscal`, `País`, `Sector`, `Estado`, `Divisa`, `Responsable`, `Facturación acumulada (Base)`. Resumen: nº clientes, activos, facturación total en moneda base.
3. **`CobrosReportGenerator` (`COBROS`):** columnas `Fecha cobro`, `Origen`, `Referencia`, `Factura`, `Cliente`, `Estado`, `Divisa`, `Importe cobro`, `Importe imputado (Base)`. Resumen: nº movimientos, importe conciliado total en moneda base, pendientes/discrepancia.
4. **`SuscripcionesReportGenerator` (`SUSCRIPCIONES`):** columnas `Cliente`, `Plan`, `Periodicidad`, `Estado`, `Fecha inicio`, `Tarifa acordada`, `Divisa`, `MRR equivalente (Base)`. Resumen: nº suscripciones, activas, MRR total en moneda base (`A-15`).
5. **`ResumenFinancieroReportGenerator` (`RESUMEN_FINANCIERO`):** ejecuta el mismo cálculo consolidado del dashboard para la granularidad/fechas indicadas y genera una fila por periodo (*bucket* temporal) con `Periodo`, `Facturado bruto`, `Rectificado`, `Facturado neto`, `Cobrado`, `Pendiente`, `Vencido`, `Incobrable` (todo en moneda base). Resumen: totales exactos del periodo + MRR activo + tasa de cobro.

### 5.4. Reglas de negocio deterministas exactas

1. **Ventanas temporales (`src/domain/reporting/date-windows.ts`):**
   - `SEMANA`: lunes (`dayOfWeek === 1`) a domingo (`dayOfWeek === 0` → +6 días desde lunes) de la semana ISO que contiene `fechaReferencia`. Cubos: 7 días (`YYYY-MM-DD`).
   - `MES`: `YYYY-MM-01` hasta `YYYY-MM-<daysInMonth(year, month)>`. Cubos: cada día del mes (`YYYY-MM-DD`).
   - `ANIO`: `YYYY-01-01` hasta `YYYY-12-31`. Cubos: los 12 meses (`YYYY-01` .. `YYYY-12`).
   - Rango personalizado (`desde` y `hasta`): si `diffDays <= 45`, cubos diarios (`YYYY-MM-DD`); si `diffDays > 45`, cubos mensuales (`YYYY-MM`).
2. **Conversión a moneda base y precisión al céntimo (`src/domain/reporting/kpi-calculator.ts`, `NFR-22`, `FR-30`):**
   - `convertCentsWithRateMicros(amountCents: Cents, tasaMicros: number): Cents`:
     - Usa `BigInt`: `num = BigInt(amountCents) * BigInt(tasaMicros)`, divisor `1_000_000n`, redondeo entero *half-away-from-zero* (`>= 500_000n` redondea alejándose de cero).
   - **Facturas:** usan el snapshot inmutable `importe_total_moneda_base_cents` (o `importe_total_cents` si `divisa === monedaBase`). Para `saldoPendienteMonedaBaseCents` de una factura en divisa extranjera, se aplica `convertCentsWithRateMicros(saldo_pendiente_cents, tasa_cambio_micros_snapshot ?? 1_000_000)`.
   - **Rectificativas:** usan `importe_moneda_base_cents` (o `importe_rectificacion_cents` si `divisa === monedaBase`).
   - **Conciliaciones de cobro (`cobradoCents`):** filtradas por `conciliaciones_pago.estado = 'ACTIVA'` y `eventos_cobro.fecha_cobro BETWEEN desde AND hasta`; cada imputación se convierte a moneda base con `facturas.tasa_cambio_micros_snapshot` (si la factura tiene tasa congelada) o tasa histórica vigente en `fecha_cobro` si faltara, o `1_000_000` si está en moneda base.
   - **MRR lineal (`mrrSuscripcionesActivasCents`, `A-15`):**
     - Elegibles: `suscripciones.estado = 'ACTIVA'` con `fecha_inicio <= fechaReferencia AND (fecha_fin IS NULL OR fecha_fin >= fechaReferencia)`.
     - Normalización mensual exacta con `BigInt` *half-away-from-zero*:
       - `MENSUAL`: `tarifaBaseCents`
       - `TRIMESTRAL`: `roundDivBigInt(tarifaBaseCents, 3n)`
       - `ANUAL`: `roundDivBigInt(tarifaBaseCents, 12n)`
     - Si `suscripcion.divisa !== monedaBase`: busca la última tasa en `tasas_cambio_historicas` con `divisa_origen = suscripcion.divisa AND divisa_destino = monedaBase AND fecha_registro <= fechaReferencia`. Si no existe tasa registrada, la suscripción se contabiliza en `suscripcionesSinTasaCambioCount` y no inventa ningún tipo de cambio.
   - **Tasa de cobro (`tasaCobroBps`):**
     - Si `facturadoNetoCents <= 0`: `0`.
     - En caso contrario: `roundDivBigInt(BigInt(cobradoCents) * 10_000n, BigInt(facturadoNetoCents))` (puede superar `10000` bps = 100 % si en el periodo se cobraron facturas de periodos anteriores).
3. **Progreso de `ObjetivoFinanciero` (`FR-25`, `NFR-18`, `A-03`):**
   - Para cada objetivo activo que solapa con la ventana del dashboard (`objetivo.fechaInicio <= hasta AND objetivo.fechaFin >= desde`), se calcula su importe ejecutado real en el periodo propio del objetivo (`[objetivo.fechaInicio, objetivo.fechaFin]`):
     - Si `tipo === 'FACTURACION'`: `facturadoNetoCents` en `[objetivo.fechaInicio, objetivo.fechaFin]` (acotado al alcance del actor).
     - Si `tipo === 'COBRO'`: `cobradoCents` en `[objetivo.fechaInicio, objetivo.fechaFin]` (acotado al alcance del actor).
   - `progresoBps = importeObjetivoCents > 0 ? Math.max(0, roundDivBigInt(BigInt(importeActualCents) * 10_000n, BigInt(importeObjetivoCents))) : 0`.
   - `restanteCents = Math.max(0, importeObjetivoCents - importeActualCents)`.
   - `estadoProgreso`:
     - `'CUMPLIDO'` si `importeActualCents >= importeObjetivoCents`.
     - `'NO_ALCANZADO'` si `fechaReferencia > objetivo.fechaFin` y `importeActualCents < importeObjetivoCents`.
     - `'EN_CURSO'` en caso contrario.
   - Crear o modificar un objetivo **nunca** toca ninguna tabla de facturas ni suscripciones (`A-03`, `NFR-18`).
4. **Limpieza automática de informes temporales (`NFR-26`):**
   - `TempReportCleanupService.cleanupExpired(actor, fechaCorteUtc, ctx)` busca todos los `informes_temporales` con `estado = 'DISPONIBLE' AND expires_at <= fechaCorteUtc`.
   - Para cada registro: valida `assertTempReportR2Key(row.r2Key)` (`tmp/reports/...`), borra el objeto en R2 (`bucket.delete(row.r2Key)`), actualiza `estado = 'ELIMINADO', deleted_at = nowUtc, updated_at = nowUtc` en D1 (sin `DELETE` físico).
   - Si un elemento falla, se aísla y se registra en `errores[]` sin abortar el resto.
   - Emite `REPORT_CLEANUP_EXECUTED` a `DomainEventBus` con `{ fechaCorteUtc, evaluados, eliminados, fallidos }`.
   - `MantenimientoDiarioBatch.execute()` invoca `tempReportCleaner.cleanupExpired(null, nowUtcIso(clock), ctx)` tras el mantenimiento principal (mismo patrón no bloqueante que `alertRulesEvaluator` de `SLICE-10`).
5. **Búsqueda global multisectorial (`FR-41`, `FR-69`):**
   - Normaliza `q` con `.trim()`, escapa comodines SQL (`%`, `_`, `\`) y busca con `LIKE '%' || ? || '%' ESCAPE '\'` (case-insensitive en SQLite para ASCII + comparación normalizada).
   - Aplica estrictamente `scopeSql` (cartera asignada + delegaciones vigentes para `LECTOR`, y para `COBROS` aplica `Q-09`: `LECTOR` solo ve eventos de cobro de facturas de su cartera o con `enrutamiento_alerta = 'RESPONSABLE_CARTERA' AND responsable_alerta_usuario_id = actor.id`, jamás `BANDEJA_ADMINISTRACION`).
   - Cada resultado devuelve `{ category, id, title, subtitle, badge, route, updatedAt }` para navegación directa en 1 clic.

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Rutas y navegación (`Layout.tsx` y `App.tsx`)
1. **Sidebar (`Layout.tsx`):**
   - Activar el ítem existente **`Dashboard`** → `to: '/dashboard'`, `permission: 'dashboard.read'`.
   - Añadir ítem **`Informes`** (justo debajo de `Dashboard`) → `to: '/informes'`, `permission: 'reports.read'`.
2. **Cabecera superior (`Layout.tsx`):**
   - Añadir botón/input compacto de **Búsqueda global** (`Buscar clientes, facturas...  Ctrl+K`) visible en escritorio y como botón de lupa en móvil (`NFR-02`, `NFR-48`).
   - Atajo de teclado global `Ctrl+K` / `Cmd+K` abre `GlobalSearchModal.tsx` con debounce (`250 ms`), resultados agrupados por categoría, navegación con teclado (`↑`/`↓`/`Enter`/`Esc`) y enlace «Ver todos los resultados en `/buscar?q=...`».
3. **Rutas en `App.tsx`:**
   - `/dashboard` → `RequirePermission("dashboard.read")` → `DashboardPage` (lazy).
   - `/informes` → `RequirePermission("reports.read")` → `ReportsPage` (lazy).
   - `/buscar` → `RequirePermission("search.global")` → `GlobalSearchPage` (lazy).

### 6.2. Vistas y experiencia por rol

1. **`DashboardPage.tsx` (`/dashboard`):**
   - **Cabecera:** título «Dashboard Financiero», badge de ámbito (`Global TurbineH` para `ADMINISTRADOR`/`SUPERADMINISTRADOR` vs `Mi cartera y delegaciones` para `LECTOR`), moneda base (`EUR`), selector de granularidad (`Semana` / `Mes` / `Año`), controles de navegación (`◀ Anterior` / `Hoy` / `Siguiente ▶`) y botón rápido «Exportar resumen» (salta o dispara exportación `RESUMEN_FINANCIERO`).
   - **Grid de KPIs clicables (`FR-13`, `FR-67`, `FR-88`):**
     - Tarjetas para: **Facturado neto** (con desglose bruto − rectificado), **Cobrado** (con tasa de cobro `%`), **Pendiente del periodo** (y badge de pendiente acumulado), **Vencido**, **Incobrable** (con etiqueta aclaratoria «No contabilizado como cobro») y **MRR Suscripciones Activas** (con subtítulo «Agregación lineal determinista»).
     - Cada tarjeta es un botón accesible con indicador «Ver desglose →» que abre el **Drawer/Modal de Drill-Down** paginado (`GET /api/v1/dashboard/drilldown`), mostrando la suma verificada y enlaces clicables a cada factura, cobro, expediente o suscripción.
   - **Evolución temporal y desgloses:**
     - Gráfico de barras comparativo en SVG accesible (Facturado neto vs Cobrado por día/mes) con tooltips de texto y tabla resumen responsive.
     - Tarjetas secundarias de desglose por **Estado de factura**, **Categoría** y **Divisa original** (mostrando importe original y equivalente en moneda base).
   - **Sección de Objetivos Financieros (`FR-24`, `FR-25`, `NFR-18`):**
     - Lista de objetivos vigentes con barra de progreso, porcentaje, importe actual vs objetivo, restante y badge (`En curso` / `Cumplido` / `No alcanzado`).
     - Botón **«Ver historial»** disponible para todos los roles con `objectives.read` (muestra tabla cronológica inmutable con motivo, autor y valores anterior/nuevo).
     - Botones **«Nuevo objetivo»**, **«Editar»** y **«Desactivar / Reactivar»** visibles **únicamente** para `ADMINISTRADOR` y `SUPERADMINISTRADOR` (`objectives.manage`), exigiendo motivo obligatorio en cada modificación (`NFR-18`) y preservando el formulario si hay error de validación (`NFR-49`).
2. **`ReportsPage.tsx` (`/informes`):**
   - **Constructor de informes y exportación (`FR-68`):**
     - Selector de tipo (`Facturas`, `Clientes`, `Cobros`, `Suscripciones`, `Resumen financiero`), formato (`CSV (UTF-8)` / `PDF`), filtros dinámicos según el tipo elegido (fechas, cliente, estado, divisa, sector) y retención temporal (`24 h` por defecto).
     - Botón **«Generar y descargar informe»** (deshabilitado con estado «Procesando…» y cabecera `Idempotency-Key` para evitar duplicados, `NFR-24`) + botón **«Guardar como vista»** (`FR-69`).
   - **Vistas Guardadas (`VistaGuardadaInforme`):**
     - Tarjetas/lista de vistas del usuario con acciones en 1 clic: **Aplicar filtros**, **Exportar ahora**, **Editar** y **Eliminar** (con confirmación).
   - **Historial de Exportaciones Temporales:**
     - Tabla paginada con nombre de archivo, tipo, formato, nº registros, tamaño, fecha de creación, caducidad y estado (`Disponible` / `Eliminado`).
     - Botón **«Descargar»** (solo si `DISPONIBLE`, descarga privada autenticada sin URL pública, `FR-77`).
     - Botón **«Limpiar temporales expirados»** visible **solo** para `ADMINISTRADOR`/`SUPERADMINISTRADOR` (`reports.cleanup`, `NFR-26`).
3. **Estados obligatorios (`NFR-02`, `NFR-48`, `NFR-49`):**
   - Skeleton de carga en tarjetas, tablas y drill-down.
   - Estados vacíos informativos («Sin movimientos en este periodo», «Sin objetivos configurados», «No se encontraron resultados para “…”»).
   - Mensajes de error claros en español conservando los valores introducidos en formularios.
   - Diseño 100 % responsive (móvil, tablet y escritorio) sin depender de hover para acciones principales.

---

## 7. Definition of Done (DoD)

- [ ] **Migración D1 y Drizzle:** `migrations/0012_reporting_objectives_views_exports.sql` creada y aplicada limpiamente con `npm run db:migrate:local`; `src/infrastructure/db/schema/reporting.ts` sincronizado 1:1 y re-exportado en `index.ts`; triggers anti-borrado/inmutabilidad verificados.
- [ ] **Seeds idempotentes:** `seeds/seed.sql` actualizado de forma estrictamente aditiva (`schema_version = '0012'`), ejecutándose limpiamente dos veces seguidas con `npm run db:seed:local`.
- [ ] **Invariante #1 y #2 (céntimos enteros y UTC):** cero `float` en cálculos de KPIs, conversiones de divisa, MRR lineal, tasas o progreso de objetivos; fechas contables en `BusinessDate` y auditoría en `UtcIsoString`.
- [ ] **Invariante #5 (RBAC centralizado):** todos los endpoints pasan por `AuthorizationServiceProxy`; `LECTOR` ve y exporta **exclusivamente** su cartera + delegaciones vigentes (`NFR-42`); solo `ADMINISTRADOR`/`SUPERADMINISTRADOR` gestionan objetivos y limpieza manual; `LECTOR` recibe `403` al intentar descargar un informe temporal ajeno o filtrar un `clienteId` fuera de cartera.
- [ ] **Invariante #6 y #9 (descargas privadas y compatibilidad V8 isolate):** informes almacenados en R2 bajo `tmp/reports/{id}.{csv|pdf}`, servidos solo por endpoint autenticado; PDFs generados con `pdf-lib` y CSVs en UTF-8 con BOM + anti-CSV-injection.
- [ ] **Patrones GoF implementados con responsabilidad real:**
  - `ReportExporterFactory` (**Factory Method**: `CsvExporterFactory`, `PdfExporterFactory`, `ReportExporterFactoryRegistry`).
  - `ReportGenerationTemplate` (**Template Method**: 5 subclases concretas).
  - `ReportingFacade` (**Facade** tras `AuthorizationServiceProxy`).
- [ ] **Auditoría (`NFR-18`, `NFR-25`, `NFR-26`):** `objetivos_financieros_historial` inmutable, `REPORT_EXPORTED` con filtros y `numRegistros`, `REPORT_DOWNLOADED`, `REPORT_CLEANUP_EXECUTED` y gancho de limpieza en `MantenimientoDiarioBatch` sin tocar jamás documentos legales.
- [ ] **UI completa y responsive:** `/dashboard` (KPIs + drill-down + gráfico + objetivos + historial), `/informes` (generador CSV/PDF + vistas guardadas + historial temporal + limpieza Admin+) y búsqueda global (`Ctrl+K`/`Cmd+K` + `/buscar`).
- [ ] **Verificaciones automáticas en verde:**
  - `npm run db:migrate:local`
  - `npm run db:seed:local`
  - `npm run typecheck` (0 errores TypeScript estricto)
  - `npm test` (100 % tests unitarios e integración en verde, **0 regresiones** en `SLICE-01`..`SLICE-10`)
  - `npm run build` (bundle cliente + Worker compilado limpiamente)

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio (`tests/domain/reporting/`)

1. **`tests/domain/reporting/date-windows.test.ts`:**
   - Ventana `SEMANA` ISO para un miércoles, un lunes y un domingo (incluyendo cambio de mes y cambio de año, p. ej. `2026-12-31` → lunes `2026-12-28` a domingo `2027-01-03`).
   - Ventana `MES` para febrero bisiesto (`2024-02` → 29 cubos), febrero no bisiesto (`2026-02` → 28 cubos) y mes de 31 días (`2026-12` → 31 cubos).
   - Ventana `ANIO` devuelve `YYYY-01-01`..`YYYY-12-31` y exactamente 12 cubos mensuales.
   - Rango personalizado con `desde > hasta` lanza error; rango `<= 45` días genera cubos diarios y `> 45` días genera cubos mensuales.
2. **`tests/domain/reporting/kpi-calculator.test.ts`:**
   - Precisión al céntimo: suma de facturas en `EUR` y `USD` con `tasaMicros` (`925000` = 0,925) usando redondeo *half-away-from-zero* (`NFR-22`, `FR-30`).
   - `facturadoNetoCents = facturadoBrutoCents - rectificadoCents` (incluyendo caso límite en que una rectificativa supera lo facturado en el periodo → neto negativo exacto).
   - Separación estricta de `INCOBRABLE` vs `PAGADA`: un expediente incobrable aprobado incrementa `incobrableCents` y **nunca** suma a `cobradoCents` (`RB-22`, `Q-07`).
   - MRR lineal (`A-15`): suscripción `MENSUAL` (`10000` → `10000`), `TRIMESTRAL` (`10000` → `3333`), `ANUAL` (`10000` → `833`), conversión de suscripción `USD` con tasa histórica vigente y conteo de `suscripcionesSinTasaCambioCount` si falta tasa.
   - Excluye suscripciones `PENDIENTE`, `SUSPENDIDA`, `CANCELADA`, `FINALIZADA` o con `fechaInicio > fechaReferencia`.
   - `tasaCobroBps`: `0` cuando `facturadoNetoCents <= 0`; valor exacto en bps cuando `cobradoCents > facturadoNetoCents`.
   - Progreso de `ObjetivoFinanciero`: cálculo exacto de `progresoBps`, `restanteCents` y estados `EN_CURSO`, `CUMPLIDO` (exacto al 100 % y por encima) y `NO_ALCANZADO` (cuando `fechaReferencia > fechaFin`).
3. **`tests/domain/reporting/report-exporters.test.ts`:**
   - `CsvExporterFactory` produce bytes con BOM UTF-8 (`0xEF 0xBB 0xBF`), conserva tildes y `ñ`/`€` (`NFR-15`), escapa comas/comillas/saltos de línea RFC 4180 y neutraliza fórmulas maliciosas (`=SUM(A1)`, `+CMD`, `@HYPERLINK`, `-1+1`) sin alterar números negativos legítimos (`-125,50`).
   - `PdfExporterFactory` produce un documento PDF válido (`%PDF-1.7`, parseable con `PDFDocument.load()` de `pdf-lib`), multipágina cuando supera el alto de página (`>= 40` filas), con `sha256` determinista (`NFR-14`).
   - `ReportExporterFactoryRegistry` despacha `CSV` y `PDF` sin condicionales en consumidores.
   - `temp-report-policy.ts`: acepta `tmp/reports/<uuid>.csv`, rechaza `invoices/2026/FAC/1.pdf`, `attachments/...` y path traversal `tmp/reports/../invoices/1.pdf` (`NFR-26`).

### 8.2. Tests de integración Workers/D1/R2 (`tests/integration/reporting.test.ts`)

1. **Dashboard financiero y conversión a moneda base (`FR-13`, `FR-30`, `FR-67`, `NFR-22`):**
   - `GET /api/v1/dashboard?granularity=MES&fechaReferencia=2026-12-11` como `ADMIN`: devuelve `alcance: 'GLOBAL'`, `monedaBase: 'EUR'`, KPIs exactos en céntimos enteros, series temporales y `mrrSuscripcionesActivasCents` lineal (`A-15`).
   - Filtros `SEMANA`, `MES` y `ANIO` devuelven las ventanas y sumas coherentes.
   - Factura en divisa extranjera (`USD`) emitida con `tasa_cambio_micros_snapshot` suma exactamente su `importe_total_moneda_base_cents` al dashboard sin alterar su importe original (`NFR-21`).
2. **Aislamiento RBAC por cartera y delegaciones (`NFR-04`, `NFR-42`, `NFR-45`):**
   - `LECTOR` consultando `/api/v1/dashboard` recibe `alcance: 'CARTERA'` con cifras estrictamente menores/acotadas a sus clientes asignados + delegaciones vigentes.
   - `LECTOR` pasando `clienteId` fuera de su cartera en `/dashboard` o `/dashboard/drilldown` recibe `403 Forbidden` y se audita `AUTHZ_DENIED`.
3. **Drill-down exacto al céntimo (`FR-88`, `NFR-22`):**
   - Para cada métrica (`FACTURADO`, `COBRADO`, `PENDIENTE`, `VENCIDO`, `INCOBRABLE`, `MRR_ACTIVO`), la suma `totalMonedaBaseCents` devuelta por `/api/v1/dashboard/drilldown` coincide exactamente al céntimo con la tarjeta correspondiente de `/api/v1/dashboard`.
4. **CRUD de `ObjetivoFinanciero`, concurrencia optimista e historial inmutable (`FR-24`, `FR-25`, `NFR-18`, `A-03`):**
   - `LECTOR` intentando `POST /api/v1/objectives` recibe `403 Forbidden`.
   - `ADMIN` crea un objetivo mensual (`201`), intenta crear otro activo en el mismo `(tipo, periodicidad, periodo)` → `409 Conflict`.
   - `ADMIN` edita importe con `version` correcta (`200`) y genera entrada `ACTUALIZACION` en `/history`; reintentar con `version` antigua devuelve `409 Conflict`.
   - `ADMIN` desactiva (`200`, `DESACTIVACION` en historial) y reactiva (`200`).
   - Verificar en D1 que un `UPDATE`/`DELETE` directo sobre `objetivos_financieros_historial` falla por trigger SQL (`NFR-18`), y que ningún campo de `facturas` se altera (`A-03`).
5. **Vistas guardadas (`VistaGuardadaInforme`) y exportación CSV/PDF con `Idempotency-Key` (`FR-68`, `FR-69`, `FR-77`, `NFR-14`, `NFR-15`, `NFR-25`, `NFR-42`):**
   - Usuario crea, lista, actualiza (con `version` y `409` en colisión) y elimina su vista guardada; otro usuario recibe `403`/`404` al intentar modificarla o borrarla.
   - `POST /api/v1/reports/export` genera informe `CSV` y `PDF` en R2 bajo `tmp/reports/{id}.{ext}`:
     - Repetir la petición con misma `Idempotency-Key` devuelve replay sin duplicar objeto R2 ni fila D1.
     - Comprobar en `registro_auditoria` la existencia de `REPORT_EXPORTED` con `usuario_id`, `filtros`, `numRegistros` y `alcancePermiso` (`NFR-25`).
     - Descargar vía `GET /api/v1/reports/exports/:id/download`: devuelve `200`, bytes válidos (BOM UTF-8 + tildes en CSV; header `%PDF-` parseable en PDF) y registra `REPORT_DOWNLOADED`.
     - **Seguridad `NFR-42` / `FR-77`:** `LECTOR` exportando `FACTURAS` solo obtiene filas de su cartera; si `LECTOR` intenta descargar el `informeTemporal.id` generado por `ADMIN`, recibe `403 Forbidden`.
6. **Limpieza automática de informes temporales (`NFR-26`):**
   - Generar un informe temporal + verificar un PDF legal existente en R2 (`invoices/...`).
   - Ejecutar `POST /api/v1/reports/cleanup` con `fechaCorteUtc` posterior a `expires_at` (y verificar también vía `MantenimientoDiarioBatch`):
     - El objeto `tmp/reports/...` desaparece de R2 y su fila en `informes_temporales` pasa a `estado = 'ELIMINADO'` con `deleted_at`.
     - Intentar descargar el informe limpiado devuelve `404 Not Found`.
     - El PDF legal en `invoices/...` permanece 100 % intacto en R2 y D1.
     - `LECTOR` intentando `POST /api/v1/reports/cleanup` recibe `403 Forbidden`.
7. **Búsqueda global multisectorial (`FR-41`, `FR-69`):**
   - `GET /api/v1/search?q=Norte` como `ADMIN` devuelve resultados clasificados en múltiples categorías (`CLIENTES`, `FACTURAS`, `SUSCRIPCIONES`, `INCIDENCIAS`, etc.).
   - `GET /api/v1/search?q=SEPA-2026-DEMO-AMB-01` (cobro ambiguo en `BANDEJA_ADMINISTRACION`, `Q-09`): visible para `ADMIN`, **oculto** (`0` resultados en `COBROS`) para `LECTOR`.
   - `q` de 1 carácter devuelve `400 ValidationError`.

### 8.3. Guion breve de verificación manual en local (`npm run dev`)
1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Iniciar sesión como `admin@turbineh.com`:
   - Abrir **Dashboard** (`/dashboard`): alternar `Semana` / `Mes` / `Año`, verificar KPIs en `EUR`, hacer clic en **Facturado neto** y **MRR Suscripciones Activas** para comprobar el *drill-down* y que la suma coincide al céntimo.
   - En **Objetivos Financieros**, editar el objetivo de Facturación Diciembre 2026 indicando un motivo, comprobar que se actualiza la barra de progreso y abrir **Ver historial** para confirmar la traza inmutable.
   - Pulsar `Ctrl+K` (o clic en la barra superior), escribir `Norte` y verificar resultados agrupados de clientes, facturas y suscripciones con navegación en 1 clic.
   - Abrir **Informes** (`/informes`), aplicar una vista guardada, exportar en **CSV** (abrir y comprobar tildes/ñ) y en **PDF** (abrir en el visor del navegador), y verificar en **Auditoría** (`/auditoria`) el evento `REPORT_EXPORTED` con filtros y nº de registros.
3. Cerrar sesión e iniciar como `lector@turbineh.com`:
   - Confirmar en **Dashboard** el badge «Mi cartera y delegaciones», que no aparecen botones de edición de objetivos ni limpieza de temporales, y que al exportar un informe CSV solo aparecen clientes/facturas de su cartera.
   - Buscar con `Ctrl+K` `SEPA-2026-DEMO-AMB-01` y confirmar que el cobro ambiguo de administración no aparece.
