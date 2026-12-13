# SLICE-08 — Facturación Mensual Automática (Día 1), Tareas Batch Idempotentes y Modo Demo

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-08` — Facturación Mensual Automática (Día 1), Tareas Batch Idempotentes y Modo Demo |
| **Dependencias previas** | `SLICE-01` (Cloudflare Workers, D1, R2 `STORAGE`, `wrangler.jsonc` con `triggers.crons = ["0 2 * * *"]`, `money.ts` en céntimos enteros, `datetime.ts` en UTC y `BusinessDate`, `structuredLogger`, `GET /api/v1/health`), `SLICE-02` (autenticación `@turbineh.com`, sesiones `HttpOnly`, RBAC jerárquico, `AuthorizationServiceProxy`, `DomainEventBus` + `AuditoriaObserver`), `SLICE-03` (`clientes`, `datos_fiscales`, `delegaciones_temporales`), `SLICE-04` (`suscripciones` con `prorrateo_inicial_cents`, `tarifa_acordada_cents`, `condiciones_pago_dias`, `fecha_reactivacion_prevista`, `aviso_reactivacion_emitido_en`, `ProrrateoDiasRealesStrategy`), `SLICE-05` (`facturas` con `tipo = 'RECURRENTE'`, `periodo_facturado` en `BusinessDate`, `FacturaBuilder`, `FacturaState` con `marcarVencida`, `series_numeracion`, `tasas_cambio_historicas`, `configuracion_emisor`, `FacturacionFacade`), `SLICE-06` (sellado de PDF inmutable en R2, `SecureDocumentProxy`) y `SLICE-07` (`calendarios_laborales`, `plantillas_notificacion`, `registros_envio` con columna `tarea_batch_id` y `uq_registros_envio_idempotencia`, `intentos_envio`, `facturas_control_comunicacion`, `NotifierFactory` + `Decorator` + `Adapter` simulados, `EntregaEstadoObserver` y `ComunicacionesFacade`) |
| **Módulos UML cubiertos** | **Módulo 7 — Automatización, Comunicaciones y Configuración Global (Batch y Observabilidad)** (`TareaBatch`, `EstadoTarea`, relación `TareaBatch "0..1" -- "0..*" RegistroEnvio`) + **Módulo 3** (`Suscripcion` recurrente y aviso de reactivación `FR-54`) + **Módulo 4** (`Factura` recurrente y transición automática a `VENCIDA`) + **Módulo 1** (extensión de `PERMISOS`, `Rol`, `AuthorizationServiceProxy`, `RegistroAuditoria` y expiración automática de `DelegacionTemporal`) |
| **Requisitos y reglas trazados** | `FR-05` *(generación automatizada de nueva factura mensual el día 1 de cada mes para suscripciones recurrentes)*, `FR-06` y `FR-52` *(prorrateo proporcional en primera mensualidad de altas a mitad de mes)*, `FR-09` *(envío automático de facturas emitidas y registro del resultado)*, `FR-10` *(recordatorios automáticos de pago: día de emisión, `-3` días, `-1` día y cada `2` días tras el vencimiento; detener tras cobro o pausa)*, `FR-12` *(suscripciones en baja no generan nuevas mensualidades pero mantienen el seguimiento de facturas pendientes)*, `FR-20` *(tests automatizados de generación mensual idempotente, vencimientos y recordatorios)*, `FR-31` *(solo clientes en estado válido admiten facturación recurrente)*, `FR-32` *(verificación de datos fiscales antes de emitir factura recurrente; falta de canal utilizable no impide emitir y deja entrega `PENDIENTE`)*, `FR-35` *(tareas de larga duración con estado persistido `PENDIENTE`, `EN_EJECUCION`, `COMPLETADA`, `COMPLETADA_CON_ERRORES`, `FALLIDA` visible al navegar o reabrir sesión)*, `FR-42` y `FR-81` *(confirmación explícita en acciones administrativas batch mostrando alcance previo y resumen de éxitos/fallos)*, `FR-43` *(generación masiva tolerante a fallos aislando excepciones por cliente sin detener el lote)*, `FR-53` *(activaciones futuras sin cobros ni alertas antes de su fecha)*, `FR-54` *(pausas temporales sin facturación y aviso al responsable al llegar la fecha prevista sin reanudación implícita)*, `FR-60` *(plazos de vencimiento y cadencia de recordatorios respetando condiciones particulares del cliente/suscripción)*, `FR-73` *(expiración automática de delegaciones temporales al finalizar periodo)*, `FR-78` *(registro diario de ejecución de tareas automáticas detallando éxitos, fallos y motivos)*, `FR-91` *(panel de salud del sistema: ejecuciones automáticas, colas de envíos pendientes/fallidos, errores en conectores e información de última copia de seguridad)*, `NFR-01`, `NFR-02`, `NFR-04`, `NFR-05` *(evitar facturas y avisos duplicados mediante idempotencia)*, `NFR-08`, `NFR-24` *(prevención de envíos duplicados, deshabilitación de botones e idempotencia)*, `NFR-27` *(solo datos sintéticos)*, `NFR-29` *(métricas técnicas globales de rendimiento y tasa de error sin vigilancia individual)*, `NFR-31` *(automatización explicable)*, `NFR-32` *(excepciones dirigidas a registro de incidencias/errores sin detener la ejecución global)*, `NFR-34` *(numeración correlativa sin saltos ni duplicados)*, `NFR-45`, `NFR-46`, `NFR-47` *(reanudación tras caída a mitad de lote omitiendo registros ya procesados sin duplicar documentos)*, `NFR-48`, `NFR-50`, `RB-01`, `RB-03` *(respeto estricto al calendario laboral en recordatorios)*, `RB-04` *(impedir facturación recurrente sin datos fiscales válidos)*, `RB-06`, `RB-11` *(aislar inconsistencias de recurrencia sin detener el lote)*, `RB-17`, `RB-18`, `RB-20` *(respetar pausa de recordatorios por rebote)*, `RB-21` *(vencimiento y cadencia de recordatorios calculados sobre el plazo particular de cada cliente/suscripción)*, `RB-26` *(facturas `MIGRADA` excluidas de recordatorios automáticos)*, `RB-28`, `A-07`, `A-17`, `Q-01`, `Q-05` |
| **Patrones GoF en este slice** | **Template Method** (`TareaBatchTemplate<TItem, TResult>` con subclases concretas `FacturacionMensualBatch`, `RecordatoriosPagoBatch` y `MantenimientoDiarioBatch`) y **Facade** (`BatchOrchestrationFacade` protegiendo la ejecución manual/demo, previsualización de alcance, reanudación tras fallo y panel de salud detrás de `AuthorizationServiceProxy`) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Dotar a **InvoiceH** de un **motor de automatización batch idempotente, tolerante a fallos y demostrable en vivo** sobre Cloudflare Workers (tanto vía Cron Trigger `scheduled()` como desde el panel de **Modo Demo Universitaria**), que cubra:

1. **Esqueleto unificado mediante el patrón Template Method (`TareaBatchTemplate`):**
   - Comprobación de clave de idempotencia determinista (`clave_idempotencia`).
   - Carga ordenada y reproducible de elementos elegibles.
   - Procesamiento elemento a elemento en `try/catch` aislando excepciones individuales (`FR-43`, `NFR-32`, `RB-11`, `A-17`).
   - Reanudación idempotente tras caída o fallo forzado a mitad de lote (`NFR-47`, `Q-05`), omitiendo automáticamente los elementos ya confirmados sin duplicar facturas, series ni envíos.
   - Vista previa de alcance sin efectos secundarios (`FR-81`) y persistencia del estado y resumen diario en D1 (`FR-35`, `FR-78`).
2. **Tres procesos batch concretos:**
   - **`FacturacionMensualBatch` (`RECURRING_BILLING`):** emite el día 1 de cada mes (o en recuperación posterior del mismo mes si el servicio estuvo caído el día 1, `Q-05`) las facturas recurrentes (`tipo = 'RECURRENTE'`) de todas las suscripciones `ACTIVA`, aplicando prorrateo inicial (`RB-17`, `Q-01`) o cuota completa, sellando el PDF inmutable en R2 y disparando el envío automático por email (`FR-09`, `FR-32`, `A-17`).
   - **`RecordatoriosPagoBatch` (`PAYMENT_REMINDERS`):** evalúa diariamente las facturas abiertas (`EMITIDA` / `VENCIDA`, `saldo_pendiente_cents > 0`, excluyendo `MIGRADA` y pausadas) aplicando la cadencia exacta de `FR-10` (día de emisión, `-3` días, `-1` día y cada `2` días tras vencimiento) sobre la fecha de vencimiento individual (`RB-21`), respetando el `CalendarioLaboral` (`RB-03`) y despachando también envíos previamente aplazados por festivo cuya `fecha_programada` haya llegado.
   - **`MantenimientoDiarioBatch` (`DAILY_MAINTENANCE`):** transiciona automáticamente a `VENCIDA` las facturas `EMITIDA` con `fecha_vencimiento < fechaNegocio` vía `FacturaState`, emite avisos auditables de reactivación prevista para suscripciones `SUSPENDIDA` sin reactivarlas implícitamente (`FR-54`) y expira delegaciones temporales vencidas (`FR-73`).
3. **Integración real del handler `scheduled()` en `src/worker/index.ts`** para el Cron diario `0 2 * * *`.
4. **Panel de Modo Demo Universitaria, Registro Diario de Tareas (`FR-78`) y Panel de Salud Operativo (`FR-91`, `NFR-29`).**

### 2.2. Qué entra exactamente en `SLICE-08`
1. **Persistencia D1 y esquema Drizzle (migración `0009`):**
   - Migración `migrations/0009_batch_automation.sql` y esquema `src/infrastructure/db/schema/batch.ts` (re-exportado en `src/infrastructure/db/schema/index.ts`) con:
     - Tabla `tareas_batch` (con trigger anti-borrado físico).
     - Tabla `tareas_batch_items` (trazabilidad por elemento y reanudación idempotente, con trigger anti-borrado físico).
     - Índice único parcial `uq_facturas_recurrente_suscripcion_periodo` sobre `facturas(suscripcion_id, periodo_facturado)` para blindar la unicidad de la facturación mensual a nivel de base de datos (`NFR-05`, `NFR-47`, `Q-05`).
     - Índice `idx_registros_envio_tarea_batch` sobre `registros_envio(tarea_batch_id)` para consultar envíos desencadenados por una tarea batch.
   - Actualización idempotente de `seeds/seed.sql` (`schema_version = '0009'`):
     - Series de numeración activas para el año `2027` (`FAC`, `PRE`, `REC`, `ultimo_numero = 0`) para que la demo en vivo pueda simular el día 1 de enero de 2027 sin errores de serie inexistente.
     - Una ejecución histórica demo en `tareas_batch` + `tareas_batch_items` (`DAILY_MAINTENANCE:2026-12-10`, estado `COMPLETADA`) sin modificar clientes, suscripciones ni facturas existentes (cero regresiones en tests de `SLICE-01`..`SLICE-07`).
2. **Dominio puro (`src/domain/automation/`):**
   - `src/shared/batch.ts`: vocabulario cerrado compartido (`TIPO_PROCESO_BATCH_VALUES`, `ORIGEN_TAREA_BATCH_VALUES`, `ESTADO_TAREA_BATCH_VALUES`, `ESTADO_ITEM_BATCH_VALUES`, `ENTIDAD_ITEM_BATCH_VALUES`, `CODIGO_RESULTADO_BATCH_VALUES`).
   - `src/domain/automation/batch-idempotency.ts`: generadores puros y deterministas de claves de idempotencia de tarea y de elemento (`buildTaskIdempotencyKey`, `buildRecurringInvoiceItemKey`, `buildReminderItemKey`, `buildReminderDeliveryIdempotencyKey`, `toBillingPeriodStart`, `extractYearMonth`).
   - `src/domain/automation/reminder-schedule.ts`: motor puro de cadencia de recordatorios (`evaluateReminderRule`, `isInvoiceEligibleForReminders`) cubriendo `FR-10`, `FR-60`, `RB-21`, `RB-26`.
   - `src/domain/automation/recurring-billing-rules.ts`: reglas puras de elegibilidad de suscripciones y cálculo de cuota mensual vs prorrateo inicial (`evaluateSubscriptionBillingForPeriod`, `resolveDueDateDays`, `resolveRecurringTaxBps`).
3. **Aplicación, Template Method y Fachada (`src/application/batch/`, `src/application/facades/`):**
   - `TareaBatchTemplate<TItem, TOutcome>` (`src/application/batch/tarea-batch-template.ts`) y `SimulatedBatchCrashError`.
   - `FacturacionMensualBatch` (`src/application/batch/facturacion-mensual-batch.ts`).
   - `RecordatoriosPagoBatch` (`src/application/batch/recordatorios-pago-batch.ts`).
   - `MantenimientoDiarioBatch` (`src/application/batch/mantenimiento-diario-batch.ts`).
   - Extensión retrocompatible en `ComunicacionesFacade`: métodos `sendInvoiceReminder(...)` y `dispatchDeferredDeliveries(...)` para despachar recordatorios con `claveAviso`, `claveIdempotencia` y `tareaBatchId` reutilizando el pipeline completo de `SLICE-07` (`NotifierFactory` + `BusinessDayDeferredNotifierDecorator` + `RetryNotifierDecorator` + `AttemptLoggingNotifierDecorator` + contingencia WhatsApp + `EntregaEstadoObserver`).
   - Extensión retrocompatible en `FacturacionFacade`: método interno/de servicio `createAndEmitRecurringInvoice(...)` y `markInvoiceOverdueBySystem(...)` para emitir facturas recurrentes con numeración atómica, snapshot fiscal y PDF en R2 reutilizando el 100 % de las invariantes de `SLICE-05` y `SLICE-06`.
   - `BatchOrchestrationFacade` (`src/application/facades/batch-orchestration-facade.ts`) protegida tras `AuthorizationServiceProxy`.
   - Implementación real de `scheduled()` en `src/worker/index.ts`.
4. **Contratos REST (Hono) y validación (Zod):**
   - Nuevo módulo `src/worker/routes/batch.ts` montado en `/api/v1/batch`.
   - Nuevo módulo `src/worker/routes/system.ts` montado en `/api/v1/system` (`GET /api/v1/system/health-panel`).
   - Esquemas Zod compartidos en `src/shared/schemas/batch.ts`.
5. **Interfaz React + Tailwind CSS responsive:**
   - Nueva sección en barra lateral **«Automatización»** (`/automatizacion` y `/automatizacion/:id`) visible para `ADMINISTRADOR` y `SUPERADMINISTRADOR` con **Modo Demo Universitaria**, vista previa con confirmación explícita (`FR-81`), simulación de fallo forzado + reanudación (`Q-05`) y registro diario de tareas (`FR-78`).
   - Ampliación de `HealthPage.tsx` (`/`) para mostrar el **Panel de Salud Operativo (`FR-91`, `NFR-29`)** a roles `ADMINISTRADOR` y `SUPERADMINISTRADOR` manteniendo intacta la vista básica para `LECTOR`.

### 2.3. Qué queda explícitamente FUERA de `SLICE-08`
- **NO** implementar las tablas ni la UI de `EventoCobro`, `ConciliacionPago`, `DiscrepanciaCobro`, `IncidenciaFacturacion` ni `ExpedienteIncobrable` (`SLICE-09`). *Preparación:* cada fallo individual en `tareas_batch_items` queda registrado con `estado = 'FALLIDO'`, `codigo_resultado`, `detalle`, `cliente_id`, `suscripcion_id` y `factura_id`, y publica `BATCH_ITEM_FAILED` en `DomainEventBus` para que `SLICE-09`/`SLICE-10` suscriban observadores que abran incidencias y alertas sin modificar `TareaBatchTemplate`.
- **NO** implementar `NotificacionInterna`, `ReglaAlertaCorporativa` ni la pantalla de **Trabajo Diario** (`SLICE-10`).
- **NO** implementar `RevisionTramosBatch` ni campaña automática de revisión anual de tramos (`SLICE-10`/`SLICE-12`).
- **NO** implementar `CopiaSeguridadBatch`, restauración de backups ni limpieza de `tmp/reports` (`SLICE-11`/`SLICE-12`). En el panel de salud (`FR-91`), la tarjeta de copias de seguridad muestra explícitamente el estado estructurado `disponible: false` hasta `SLICE-12`.
- **NO** implementar cierre real de `PeriodoContable` ni edición de `ConfiguracionEmisor` (`SLICE-12`).
- **NO** conectar con servicios externos ni pasarelas reales (`A-12`, Invariante #10).
- **NO** romper ni degradar el comportamiento ni los tests existentes de `SLICE-01`..`SLICE-07` (incluyendo `GET /api/v1/health` público).

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0009_batch_automation.sql`)

> **Nota sobre numeración:** el repositorio contiene `0001_init_system.sql` hasta `0008_communications_calendar.sql`, por lo que esta migración debe nombrarse exactamente `migrations/0009_batch_automation.sql`.

```sql
-- Migración 0009: Módulo 7 — Tareas Batch Idempotentes, Facturación Mensual y Salud Operativa (SLICE-08)
-- Tablas: tareas_batch, tareas_batch_items.
-- Índices adicionales: unicidad de factura recurrente por suscripción/periodo e índice tarea_batch_id en registros_envio.
-- Convenciones: fechas de negocio en BusinessDate (YYYY-MM-DD), marcas temporales en ISO-8601 UTC.

-- 1. Tareas Batch (UML TareaBatch — FR-35, FR-78, NFR-05, NFR-29, NFR-47, Q-05)
CREATE TABLE IF NOT EXISTS tareas_batch (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  tipo_proceso TEXT NOT NULL CHECK (
    tipo_proceso IN ('RECURRING_BILLING', 'PAYMENT_REMINDERS', 'DAILY_MAINTENANCE')
  ),
  origen TEXT NOT NULL CHECK (
    origen IN ('CRON', 'MANUAL_DEMO', 'REANUDACION')
  ),
  -- Fecha de negocio evaluada (YYYY-MM-DD).
  fecha_negocio TEXT NOT NULL,
  -- Periodo objetivo YYYY-MM para RECURRING_BILLING; NULL para el resto.
  periodo_objetivo TEXT,
  -- Clave determinista única por proceso y fecha/periodo (p. ej. RECURRING_BILLING:2027-01).
  clave_idempotencia TEXT NOT NULL UNIQUE,
  -- Estados UML + COMPLETADA_CON_ERRORES exigido por FR-35.
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'EN_EJECUCION', 'COMPLETADA', 'COMPLETADA_CON_ERRORES', 'FALLIDA')
  ),
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT,
  duracion_ms INTEGER CHECK (duracion_ms IS NULL OR duracion_ms >= 0),
  numero_reintentos INTEGER NOT NULL DEFAULT 0 CHECK (numero_reintentos >= 0),
  total_elementos INTEGER NOT NULL DEFAULT 0 CHECK (total_elementos >= 0),
  elementos_procesados INTEGER NOT NULL DEFAULT 0 CHECK (elementos_procesados >= 0),
  elementos_exitosos INTEGER NOT NULL DEFAULT 0 CHECK (elementos_exitosos >= 0),
  elementos_omitidos INTEGER NOT NULL DEFAULT 0 CHECK (elementos_omitidos >= 0),
  elementos_fallidos INTEGER NOT NULL DEFAULT 0 CHECK (elementos_fallidos >= 0),
  -- Solo usado en Modo Demo para demostrar interrupción a mitad de lote y reanudación (NFR-47, Q-05).
  fallo_forzado_en_indice INTEGER CHECK (fallo_forzado_en_indice IS NULL OR fallo_forzado_en_indice >= 0),
  motivo_fallo_global TEXT,
  -- JSON estructurado con contadores de negocio del proceso y, en la clave `parametros`, los parámetros de ejecución
  -- (p. ej. {"parametros":{"enviarFacturas":false}}) que se reutilizan al reanudar.
  resumen_json TEXT,
  -- NULL cuando la ejecución proviene de Cloudflare Cron (scheduled()).
  iniciado_por_usuario_id TEXT REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tareas_batch_tipo_fecha
  ON tareas_batch(tipo_proceso, fecha_negocio DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tareas_batch_estado
  ON tareas_batch(estado, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tareas_batch_origen
  ON tareas_batch(origen, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tareas_batch_created
  ON tareas_batch(created_at DESC);

-- 2. Detalle por Elemento de Tarea Batch (FR-43, FR-78, NFR-32, NFR-47, Q-05)
CREATE TABLE IF NOT EXISTS tareas_batch_items (
  id TEXT PRIMARY KEY,
  tarea_batch_id TEXT NOT NULL REFERENCES tareas_batch(id),
  -- Clave determinista del elemento dentro de la tarea (permite omitir los ya confirmados al reanudar).
  clave_elemento TEXT NOT NULL,
  -- Clave global trazable (p. ej. RECURRING_BILLING:2027-01:SUB:<id>).
  clave_idempotencia_global TEXT NOT NULL,
  orden INTEGER NOT NULL CHECK (orden >= 1),
  entidad_tipo TEXT NOT NULL CHECK (
    entidad_tipo IN ('SUSCRIPCION', 'FACTURA', 'DELEGACION', 'ENVIO')
  ),
  entidad_id TEXT NOT NULL,
  cliente_id TEXT REFERENCES clientes(id),
  suscripcion_id TEXT REFERENCES suscripciones(id),
  factura_id TEXT REFERENCES facturas(id),
  estado TEXT NOT NULL CHECK (estado IN ('EXITOSO', 'OMITIDO', 'FALLIDO')),
  codigo_resultado TEXT NOT NULL,
  detalle TEXT NOT NULL,
  datos_json TEXT,
  procesado_en TEXT NOT NULL,
  UNIQUE (tarea_batch_id, clave_elemento)
);

CREATE INDEX IF NOT EXISTS idx_batch_items_tarea_orden
  ON tareas_batch_items(tarea_batch_id, orden ASC);
CREATE INDEX IF NOT EXISTS idx_batch_items_tarea_estado
  ON tareas_batch_items(tarea_batch_id, estado);
CREATE INDEX IF NOT EXISTS idx_batch_items_global_key
  ON tareas_batch_items(clave_idempotencia_global);
CREATE INDEX IF NOT EXISTS idx_batch_items_cliente
  ON tareas_batch_items(cliente_id, procesado_en DESC);

-- 3. Blindaje de unicidad de factura recurrente por suscripción y periodo en D1 (NFR-05, NFR-47, Q-05)
-- periodo_facturado almacena BusinessDate 'YYYY-MM-01' (primer día del mes facturado).
CREATE UNIQUE INDEX IF NOT EXISTS uq_facturas_recurrente_suscripcion_periodo
  ON facturas(suscripcion_id, periodo_facturado)
  WHERE tipo = 'RECURRENTE'
    AND suscripcion_id IS NOT NULL
    AND periodo_facturado IS NOT NULL
    AND estado != 'ANULADA';

-- 4. Índice en registros_envio para la relación UML TareaBatch "0..1" -- "0..*" RegistroEnvio
CREATE INDEX IF NOT EXISTS idx_registros_envio_tarea_batch
  ON registros_envio(tarea_batch_id, created_at DESC)
  WHERE tarea_batch_id IS NOT NULL;

-- === Triggers SQLite de preservación del registro diario de tareas (FR-78, NFR-31) ===

CREATE TRIGGER IF NOT EXISTS trg_tareas_batch_no_delete
BEFORE DELETE ON tareas_batch
BEGIN
  SELECT RAISE(ABORT, 'FR-78: El registro histórico de tareas batch no puede eliminarse físicamente.');
END;

CREATE TRIGGER IF NOT EXISTS trg_tareas_batch_items_no_delete
BEFORE DELETE ON tareas_batch_items
BEGIN
  SELECT RAISE(ABORT, 'FR-78: El detalle histórico de elementos batch no puede eliminarse físicamente.');
END;
```

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/batch.ts`)
- Crear `src/infrastructure/db/schema/batch.ts` reflejando 1:1 las tablas `tareasBatch` y `tareasBatchItems` (reutilizando los enums cerrados de `src/shared/batch.ts` para que el dominio puro no dependa de Drizzle).
- Re-exportar `export * from './batch';` en `src/infrastructure/db/schema/index.ts`.
- Exportar los tipos inferidos `TareaBatchRow`, `NewTareaBatchRow`, `TareaBatchItemRow`, `NewTareaBatchItemRow`.

### 3.3. Almacenamiento R2
- `SLICE-08` no introduce nuevos prefijos R2. Cada factura recurrente emitida por `FacturacionMensualBatch` reutiliza el flujo de `SLICE-06` (`invoices/{anio}/{serie}/{facturaId}.pdf`) generando y sellando su PDF inmutable con `pdf-lib` tras `SecureDocumentProxy` sin exponer URLs públicas (Invariante #6).

### 3.4. Datos sintéticos de seed (`seeds/seed.sql`)
Actualizar `seeds/seed.sql` de forma **100 % idempotente y aditiva** (sin alterar filas existentes de `SLICE-01`..`SLICE-07`):
1. Actualizar `system_meta.schema_version` a `'0009'`.
2. Añadir series de numeración activas para `2027` (`INSERT OR IGNORE INTO series_numeracion`):
   - `64000000-0000-4000-8000-000000000004`: `anio = 2027`, `tipo_documento = 'FACTURA'`, `prefijo = 'FAC'`, `ultimo_numero = 0`, `activa = 1`.
   - `64000000-0000-4000-8000-000000000005`: `anio = 2027`, `tipo_documento = 'PRESUPUESTO'`, `prefijo = 'PRE'`, `ultimo_numero = 0`, `activa = 1`.
   - `64000000-0000-4000-8000-000000000006`: `anio = 2027`, `tipo_documento = 'RECTIFICATIVA'`, `prefijo = 'REC'`, `ultimo_numero = 0`, `activa = 1`.
3. Añadir una ejecución histórica de ejemplo en `tareas_batch` (`INSERT OR IGNORE`):
   - `id = '90000000-0000-4000-8000-000000000001'`, `nombre = 'Mantenimiento diario — 2026-12-10'`, `tipo_proceso = 'DAILY_MAINTENANCE'`, `origen = 'CRON'`, `fecha_negocio = '2026-12-10'`, `clave_idempotencia = 'DAILY_MAINTENANCE:2026-12-10'`, `estado = 'COMPLETADA'`, `total_elementos = 0`, `elementos_procesados = 0`, `elementos_exitosos = 0`, `elementos_omitidos = 0`, `elementos_fallidos = 0`, `duracion_ms = 42`, `iniciado_por_usuario_id = NULL`.
   - Esto garantiza que el panel de salud y el registro de tareas muestren datos coherentes al arrancar `npm run dev`, mientras los escenarios de `2026-12-01` / `2027-01-01` (`FacturacionMensualBatch`) y `2026-12-12` / `2026-12-14` / `2026-12-17` (`RecordatoriosPagoBatch`) quedan limpios y listos para ejecutarse en vivo durante la demostración.

---

## 4. Contratos REST (Hono) y validación (Zod)

### 4.1. Nuevos permisos RBAC y acciones de auditoría
En `src/domain/security/roles.ts`:
- `BATCH_READ: 'batch.read'` → `ADMINISTRADOR`, `SUPERADMINISTRADOR`.
- `BATCH_EXECUTE: 'batch.execute'` → `ADMINISTRADOR`, `SUPERADMINISTRADOR`.
- `SYSTEM_HEALTH_DETAILED: 'system.health.detailed'` → `ADMINISTRADOR`, `SUPERADMINISTRADOR`.
- El rol `LECTOR` **no** posee ninguno de estos permisos y recibe `403 Forbidden` (con registro `AUTHZ_DENIED` en auditoría) al intentar invocar cualquier endpoint `/api/v1/batch/*` o `/api/v1/system/health-panel`.

En `src/domain/security/audit-actions.ts`:
- `AUDIT_ACTIONS`: `BATCH_TASK_STARTED`, `BATCH_TASK_COMPLETED`, `BATCH_TASK_COMPLETED_WITH_ERRORS`, `BATCH_TASK_FAILED`, `BATCH_TASK_RESUMED`, `BATCH_ITEM_FAILED`.
- `AUDIT_ENTITIES`: `TAREA_BATCH: 'TareaBatch'`, `TAREA_BATCH_ITEM: 'TareaBatchItem'`.

### 4.2. Tabla de endpoints REST

Todos los endpoints requieren sesión autenticada (`authSession`, `401` si falta/expirada) y pasan obligatoriamente por `AuthorizationServiceProxy` (`NFR-45`).

| Método | Ruta | Permiso requerido | Roles permitidos | `Idempotency-Key` | Descripción | Códigos HTTP |
|---|---|---|---|---|---|---|
| `GET` | `/api/v1/batch/tasks` | `batch.read` | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | No | Listado paginado del registro diario de tareas batch (`FR-78`), filtrable por `tipoProceso`, `estado`, `origen`, `fechaDesde`, `fechaHasta`. | `200`, `400`, `401`, `403` |
| `GET` | `/api/v1/batch/tasks/:id` | `batch.read` | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | No | Detalle de una `TareaBatch` con sus métricas, `resumen`, listado paginado/filtrable de `tareas_batch_items` (`estadoItem`: `EXITOSO` \| `OMITIDO` \| `FALLIDO`) y resumen de envíos desencadenados. | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/api/v1/batch/preview` | `batch.execute` | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | No | Previsualización sin efectos secundarios del alcance de un proceso batch para una `fechaNegocio` (`FR-81`): clave de idempotencia resultante, estado si ya existía, total de elementos elegibles, ya procesados, advertencias y muestra de elementos. | `200`, `400`, `401`, `403`, `422` |
| `POST` | `/api/v1/batch/run` | `batch.execute` | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | Opcional *(recomendada)* + clave de negocio | Ejecuta una tarea batch en **Modo Demo** para una `fechaNegocio` (exige `confirmado: true` según `FR-81`). Soporta `falloForzadoEnIndice` para demostrar recuperación tras caída (`NFR-47`, `Q-05`). | `200` *(ya completada)*, `201` *(ejecutada)*, `400`, `401`, `403`, `409` *(en ejecución / colisión idempotencia)*, `422` |
| `POST` | `/api/v1/batch/tasks/:id/resume` | `batch.execute` | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | Opcional | Reanuda una tarea en estado `FALLIDA`, `COMPLETADA_CON_ERRORES` o `EN_EJECUCION` **interrumpida** (sin latido durante más de `BATCH_STALE_RUNNING_THRESHOLD_MS`, ver §5.2) (`NFR-47`, `Q-05`), omitiendo automáticamente los elementos ya confirmados (`EXITOSO` / `OMITIDO`). Exige `confirmado: true`. | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/system/health-panel` | `system.health.detailed` | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | No | Panel de salud operativo completo (`FR-91`, `NFR-29`): D1/R2, estado de Cron, última ejecución por proceso batch, tasa de error 7 días, cola de envíos pendientes/aplazados/fallidos, salud de conectores simulados Email/WhatsApp y estado de copias de seguridad. | `200`, `401`, `403` |

> **Retrocompatibilidad:** `GET /api/v1/health` (público de `SLICE-01`) se mantiene intacto sin cambios de contrato.

### 4.3. Esquemas Zod compartidos (`src/shared/schemas/batch.ts`)

```ts
// Vocabulario base en src/shared/batch.ts:
export const TIPO_PROCESO_BATCH_VALUES = [
  'RECURRING_BILLING',
  'PAYMENT_REMINDERS',
  'DAILY_MAINTENANCE',
] as const;

export const ORIGEN_TAREA_BATCH_VALUES = ['CRON', 'MANUAL_DEMO', 'REANUDACION'] as const;

export const ESTADO_TAREA_BATCH_VALUES = [
  'PENDIENTE',
  'EN_EJECUCION',
  'COMPLETADA',
  'COMPLETADA_CON_ERRORES',
  'FALLIDA',
] as const;

export const ESTADO_ITEM_BATCH_VALUES = ['EXITOSO', 'OMITIDO', 'FALLIDO'] as const;

export const ENTIDAD_ITEM_BATCH_VALUES = ['SUSCRIPCION', 'FACTURA', 'DELEGACION', 'ENVIO'] as const;

// Detección de tareas interrumpidas por una caída real del Worker (NFR-47, Q-05), compartida por servidor y cliente:
export const BATCH_STALE_RUNNING_THRESHOLD_MS = 15 * 60 * 1000;
export function isStaleRunningBatchTask(task: { estado: EstadoTareaBatch; updatedAt: string }, nowMs: number): boolean;
export function isResumableBatchTask(task: { estado: EstadoTareaBatch; updatedAt: string }, nowMs: number): boolean;
```

Esquemas Zod principales en `src/shared/schemas/batch.ts` (mensajes de error en español):
- **`ListBatchTasksQuerySchema`:**
  - `tipoProceso`: `z.enum(TIPO_PROCESO_BATCH_VALUES).optional()`
  - `estado`: `z.enum(ESTADO_TAREA_BATCH_VALUES).optional()`
  - `origen`: `z.enum(ORIGEN_TAREA_BATCH_VALUES).optional()`
  - `fechaDesde`: `BusinessDateSchema.optional()`
  - `fechaHasta`: `BusinessDateSchema.optional()`
  - `limit`: `z.coerce.number().int().min(1).max(100).default(20)`
  - `offset`: `z.coerce.number().int().min(0).default(0)`
  - Validación `.refine`: si existen `fechaDesde` y `fechaHasta`, exige `fechaDesde <= fechaHasta` («La fecha de inicio no puede ser posterior a la fecha de fin.»).
- **`GetBatchTaskQuerySchema`:**
  - `estadoItem`: `z.enum(ESTADO_ITEM_BATCH_VALUES).optional()`
  - `limit`: `z.coerce.number().int().min(1).max(100).default(50)`
  - `offset`: `z.coerce.number().int().min(0).default(0)`
- **`PreviewBatchTaskRequestSchema`:**
  - `tipoProceso`: `z.enum(TIPO_PROCESO_BATCH_VALUES)`
  - `fechaNegocio`: `BusinessDateSchema`
  - `enviarFacturas`: `z.boolean().default(true)`
- **`RunBatchTaskRequestSchema`:**
  - `tipoProceso`: `z.enum(TIPO_PROCESO_BATCH_VALUES)`
  - `fechaNegocio`: `BusinessDateSchema`
  - `confirmado`: `z.literal(true, { errorMap: () => ({ message: 'Debe confirmar explícitamente la ejecución de la tarea batch (FR-81).' }) })`
  - `enviarFacturas`: `z.boolean().default(true)`
  - `falloForzadoEnIndice`: `z.number().int().min(0).max(500).optional()` *(solo para demostrar interrupción y reanudación en Modo Demo)*
- **`ResumeBatchTaskRequestSchema`:**
  - `confirmado`: `z.literal(true, { errorMap: () => ({ message: 'Debe confirmar explícitamente la reanudación de la tarea batch (FR-81).' }) })`
  - `enviarFacturas`: `z.boolean().optional()` *(si se omite, se reutiliza el valor guardado en `resumen_json.parametros.enviarFacturas` al crear la tarea; si no existe, `true`)*
  - `falloForzadoEnIndice`: `z.number().int().min(0).max(500).optional()`

Contratos de respuesta tipados (`src/shared/schemas/batch.ts`):
- **`BatchTaskSummary`:** `id`, `nombre`, `tipoProceso`, `origen`, `fechaNegocio`, `periodoObjetivo`, `claveIdempotencia`, `estado`, `fechaInicio`, `fechaFin`, `duracionMs`, `numeroReintentos`, `totalElementos`, `elementosProcesados`, `elementosExitosos`, `elementosOmitidos`, `elementosFallidos`, `motivoFalloGlobal`, `resumen`, `iniciadoPorUsuarioId`, `iniciadoPorNombre`, `createdAt`, `updatedAt`.
- **`BatchTaskItemPublic`:** `id`, `tareaBatchId`, `claveElemento`, `claveIdempotenciaGlobal`, `orden`, `entidadTipo`, `entidadId`, `clienteId`, `clienteNombre`, `suscripcionId`, `facturaId`, `facturaNumero`, `estado`, `codigoResultado`, `detalle`, `datos`, `procesadoEn`.
- **`BatchPreviewResponse`:** `tipoProceso`, `fechaNegocio`, `periodoObjetivo`, `claveIdempotencia`, `tareaExistente: { id, estado, elementosExitosos, elementosOmitidos, elementosFallidos } | null`, `requiereReanudacion: boolean`, `yaCompletada: boolean`, `totalCandidatos: number`, `estimacionProcesar: number`, `estimacionOmitir: number`, `estimacionAdvertencias: number`, `advertencias: Array<{ codigo: string; mensaje: string }>`, `muestraElementos: Array<{ claveElemento: string; entidadTipo: EntidadItemBatch; entidadId: string; etiqueta: string; accionPrevista: 'PROCESAR' | 'OMITIR' | 'CON_ERROR_PREVISTO'; detalle: string }>`.
- **`BatchRunResponse`:** `tarea: BatchTaskSummary`, `alreadyCompleted: boolean`, `resumed: boolean`, `items: BatchTaskItemPublic[]`.
- **`SystemHealthPanelResponse`:**
  - `timestamp: UtcIsoString`
  - `estadoGeneral: 'OPERATIVO' | 'DEGRADADO' | 'CRITICO'`
  - `infraestructura: { d1: ComponentCheck; r2: ComponentCheck }`
  - `cron: { expresion: string; ultimaEjecucionCron: BatchTaskSummary | null }`
  - `tareasBatch: { ultimasPorProceso: Record<TipoProcesoBatch, BatchTaskSummary | null>; ultimos7Dias: { totalEjecuciones: number; completadas: number; completadasConErrores: number; fallidas: number; tasaErrorPorcentaje: number; duracionMediaMs: number | null } }`
  - `comunicaciones: { pendientesTotal: number; aplazadosFestivo: number; fallidosUltimos7Dias: number; entregadosUltimos7Dias: number; conectores: { EMAIL: ConnectorHealthStats; WHATSAPP: ConnectorHealthStats } }`
  - `copiaSeguridad: { disponible: false; ultimaCopia: null; mensaje: string }` *(contrato estable para `SLICE-12`)*

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Archivos exactos a crear o modificar

| Capa | Archivo | Responsabilidad |
|---|---|---|
| Shared | `src/shared/batch.ts` *(nuevo)* | Enums cerrados y tipos del dominio batch. |
| Shared | `src/shared/schemas/batch.ts` *(nuevo)* | Esquemas Zod y DTOs REST de batch y panel de salud. |
| Domain | `src/domain/automation/batch-idempotency.ts` *(nuevo)* | Generación pura y determinista de claves de idempotencia y cálculo de periodo `YYYY-MM-01`. |
| Domain | `src/domain/automation/reminder-schedule.ts` *(nuevo)* | Reglas puras de elegibilidad y cadencia de recordatorios (`FR-10`, `FR-60`, `RB-21`, `RB-26`). |
| Domain | `src/domain/automation/recurring-billing-rules.ts` *(nuevo)* | Reglas puras de facturación recurrente mensual (prorrateo vs cuota completa, plazo de vencimiento, IVA por país, validaciones de elegibilidad). |
| Domain | `src/domain/security/roles.ts` *(modificar)* | Añadir `BATCH_READ`, `BATCH_EXECUTE`, `SYSTEM_HEALTH_DETAILED`. |
| Domain | `src/domain/security/audit-actions.ts` *(modificar)* | Añadir acciones y entidades de auditoría batch. |
| Application | `src/application/batch/ports.ts` *(nuevo)* | Puertos `IBatchTaskRepository`, `IRecurringBillingQueryPort`, `IReminderQueryPort`, `IMaintenanceQueryPort`, `ISystemHealthQueryPort`. |
| Application | `src/application/batch/tarea-batch-template.ts` *(nuevo)* | **Patrón Template Method:** clase abstracta `TareaBatchTemplate<TItem, TOutcome>` + `SimulatedBatchCrashError`. |
| Application | `src/application/batch/facturacion-mensual-batch.ts` *(nuevo)* | Subclase concreta `FacturacionMensualBatch`. |
| Application | `src/application/batch/recordatorios-pago-batch.ts` *(nuevo)* | Subclase concreta `RecordatoriosPagoBatch`. |
| Application | `src/application/batch/mantenimiento-diario-batch.ts` *(nuevo)* | Subclase concreta `MantenimientoDiarioBatch`. |
| Application | `src/application/facades/batch-orchestration-facade.ts` *(nuevo)* | **Patrón Facade:** orquestación de previews, ejecuciones demo, reanudaciones, consultas del registro diario, ciclo `scheduled()` y panel de salud (`FR-91`). |
| Application | `src/application/facades/facturacion-facade.ts` *(modificar)* | Añadir `createAndEmitRecurringInvoice(...)` y `markInvoiceOverdueAutomated(...)` reutilizando `FacturaBuilder`, `FacturaState`, serie atómica y sellado PDF en R2. |
| Application | `src/application/facades/comunicaciones-facade.ts` *(modificar)* | Añadir `sendInvoiceReminder(...)` y `dispatchDeferredDeliveries(...)` reutilizando `NotifierFactory` + `Decorator` + contingencia WhatsApp + `EntregaEstadoObserver`. |
| Application | `src/application/security/authorization-proxy.ts` *(modificar)* | Exponer métodos de `BatchOrchestrationFacade` protegidos por `batch.read`, `batch.execute` y `system.health.detailed`. |
| Infrastructure | `src/infrastructure/db/schema/batch.ts` *(nuevo)* + `index.ts` *(modificar)* | Tablas Drizzle `tareasBatch` y `tareasBatchItems`. |
| Infrastructure | `src/infrastructure/db/repositories/batch-repository.ts` *(nuevo)* | Repositorio D1 para `tareas_batch`, `tareas_batch_items`, consultas elegibles y métricas del panel de salud. |
| Worker | `src/worker/routes/batch.ts` *(nuevo)* | Rutas `/api/v1/batch/*`. |
| Worker | `src/worker/routes/system.ts` *(nuevo)* | Ruta `/api/v1/system/health-panel`. |
| Worker | `src/worker/composition.ts` *(modificar)* | Cablear `BatchRepository`, las 3 subclases de `TareaBatchTemplate`, `BatchOrchestrationFacade` y `AuthorizationServiceProxy`. |
| Worker | `src/worker/app.ts` *(modificar)* | Montar `batchRoutes` y `systemRoutes`. |
| Worker | `src/worker/index.ts` *(modificar)* | Implementar `scheduled()` ejecutando el ciclo diario real (`MantenimientoDiarioBatch` → `FacturacionMensualBatch` si el mes aún no está completado → `RecordatoriosPagoBatch`). |
| Client | `src/client/api/batch.ts` *(nuevo)* | Cliente HTTP tipado para `/api/v1/batch/*` y `/api/v1/system/health-panel`. |
| Client | `src/client/features/automation/AutomationPage.tsx` *(nuevo)* | Panel de Modo Demo Universitaria + Registro Diario de Tareas (`FR-78`, `FR-81`). |
| Client | `src/client/features/automation/BatchTaskDetailPage.tsx` *(nuevo)* | Detalle de tarea batch + elementos + reanudación (`FR-35`, `FR-78`, `NFR-47`). |
| Client | `src/client/features/system/HealthPage.tsx` *(modificar)* | Integrar Panel de Salud Operativo (`FR-91`, `NFR-29`) para `ADMINISTRADOR`+. |
| Client | `src/client/components/Layout.tsx` y `src/client/App.tsx` *(modificar)* | Enlace lateral **«Automatización»** y rutas `/automatizacion` y `/automatizacion/:id`. |

### 5.2. Patrón Template Method — `TareaBatchTemplate<TItem, TOutcome>`

```ts
export interface BatchExecutionRequest {
  fechaNegocio: BusinessDate;
  origen: OrigenTareaBatch;
  actor: AuthenticatedActor | null; // null cuando origen === 'CRON'
  ctx: RequestContext;
  enviarFacturas?: boolean;
  falloForzadoEnIndice?: number;
  resumeTaskId?: string;
}

export interface BatchItemOutcome {
  estado: EstadoItemBatch; // 'EXITOSO' | 'OMITIDO' | 'FALLIDO'
  codigoResultado: string;
  detalle: string;
  clienteId?: string | null;
  suscripcionId?: string | null;
  facturaId?: string | null;
  datos?: Record<string, unknown>;
}

export abstract class TareaBatchTemplate<TItem> {
  abstract readonly tipoProceso: TipoProcesoBatch;

  /** Método plantilla (esqueleto fijo, no sobrescribible por subclases). */
  async execute(request: BatchExecutionRequest): Promise<BatchRunResult> { /* ... */ }

  /** Previsualización sin escritura en D1/R2 ni disparos externos (FR-81). */
  async preview(request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>): Promise<BatchPreviewResponse> { /* ... */ }

  // Hooks abstractos implementados por cada subclase concreta:
  protected abstract buildTaskName(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string;
  protected abstract buildIdempotencyKey(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string;
  protected abstract resolveTargetPeriod(request: Pick<BatchExecutionRequest, 'fechaNegocio'>): string | null;
  protected abstract loadEligibleItems(request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>): Promise<readonly TItem[]>;
  protected abstract getItemMetadata(item: TItem, request: Pick<BatchExecutionRequest, 'fechaNegocio'>): {
    claveElemento: string;
    claveIdempotenciaGlobal: string;
    entidadTipo: EntidadItemBatch;
    entidadId: string;
    clienteId?: string | null;
    suscripcionId?: string | null;
    facturaId?: string | null;
    etiquetaPreview: string;
  };
  protected abstract evaluatePreviewItem(item: TItem, request: Pick<BatchExecutionRequest, 'fechaNegocio' | 'enviarFacturas'>): Promise<{
    accionPrevista: 'PROCESAR' | 'OMITIR' | 'CON_ERROR_PREVISTO';
    detalle: string;
    advertencia?: { codigo: string; mensaje: string };
  }>;
  protected abstract processItem(item: TItem, context: BatchItemExecutionContext): Promise<BatchItemOutcome>;
  protected buildSummary(outcomes: readonly BatchItemOutcome[]): Record<string, unknown> { return {}; }
}
```

**Invariantes del método plantilla `execute()`:**
1. **Idempotencia de tarea (`NFR-05`, `Q-05`):** busca por `clave_idempotencia` (o por `resumeTaskId` si se reanuda):
   - Si ya existe en estado `COMPLETADA` → devuelve `{ alreadyCompleted: true, resumed: false, tarea, items }` sin tocar ningún elemento.
   - Si ya existe en estado `EN_EJECUCION` **con latido reciente** (`now - updated_at <= BATCH_STALE_RUNNING_THRESHOLD_MS`, 15 min) → lanza `409 ConflictError` (`BATCH_TASK_RUNNING`).
   - Si ya existe en estado `EN_EJECUCION` **sin latido** durante más de 15 min, se considera **interrumpida por una caída real del Worker** (límite de CPU, desalojo, despliegue) y recibe el mismo tratamiento que `FALLIDA` (ver siguiente punto). Sin esta regla, una caída real dejaría la clave bloqueada indefinidamente (`NFR-47`, `Q-05`).
   - Si existe en estado `FALLIDA`, `COMPLETADA_CON_ERRORES` o `EN_EJECUCION` interrumpida:
     - En invocación normal (`origen === 'MANUAL_DEMO'` sin `resumeTaskId`), devuelve `409 ConflictError` indicando que la tarea existe incompleta y debe reanudarse con `POST /api/v1/batch/tasks/:id/resume` (evita ejecuciones accidentales duplicadas).
     - En `origen === 'CRON'` o `origen === 'REANUDACION'` (con `resumeTaskId`), reanuda automáticamente: incrementa `numero_reintentos`, marca `estado = 'EN_EJECUCION'`, carga los `clave_elemento` ya en `EXITOSO` u `OMITIDO` y solo procesa los restantes o los previamente `FALLIDO` (actualizando su fila en `tareas_batch_items` si se reintenta un `FALLIDO`).
   - Si no existe → inserta fila `tareas_batch` con `estado = 'EN_EJECUCION'`, guarda los parámetros de ejecución en `resumen_json.parametros` (`enviarFacturas`) y publica `BATCH_TASK_STARTED`.
   - **Parámetros al reanudar:** si la petición no indica `enviarFacturas`, se reutiliza el valor guardado en `resumen_json.parametros` (una demo lanzada sin envío no envía correos al reanudarse). Cada `resumen_json` posterior conserva la clave `parametros`.
2. **Carga dentro del bloque protegido:** la carga de elementos elegibles, la lectura de elementos ya persistidos y la actualización de `total_elementos` se ejecutan dentro del mismo `try` que el bucle; cualquier fallo en esa fase deja la tarea en `FALLIDA` (reanudable), **nunca** en `EN_EJECUCION`.
3. **Latido (`heartbeat`):** durante el bucle, el template renueva `tareas_batch.updated_at` como máximo cada 60 s, de modo que una ejecución viva nunca supera el umbral de interrupción de 15 min.
4. **Aislamiento de excepciones por elemento (`FR-43`, `NFR-32`, `RB-11`, `A-17`):** cada llamada a `processItem()` está envuelta en `try/catch`. Cualquier error no fatal convierte únicamente ese elemento en `FALLIDO`, persiste el motivo en `tareas_batch_items`, publica `BATCH_ITEM_FAILED` en `DomainEventBus` (entidad `TareaBatchItem` con el **id real del elemento persistido**) y continúa con el resto del lote.
5. **Fallo forzado para demostración (`falloForzadoEnIndice`, `NFR-47`, `Q-05`):** si `falloForzadoEnIndice !== undefined` y el índice de elementos pendientes procesados en la pasada actual alcanza `falloForzadoEnIndice`, el template lanza `SimulatedBatchCrashError`, actualiza `tareas_batch` a `estado = 'FALLIDA'`, `motivo_fallo_global = 'Interrupción simulada (Modo Demo) en el elemento #N para verificar reanudación idempotente (Q-05).'`, conserva persistidos los elementos `0..N-1` y publica `BATCH_TASK_FAILED`.
6. **Cierre determinista:** al terminar el bucle, recalcula totales reales leyendo los `tareas_batch_items` de la tarea, fija `estado = elementosFallidos > 0 ? 'COMPLETADA_CON_ERRORES' : 'COMPLETADA'`, guarda `fecha_fin`, `duracion_ms` y `resumen_json`, y publica `BATCH_TASK_COMPLETED` o `BATCH_TASK_COMPLETED_WITH_ERRORS`.

### 5.3. Reglas de negocio deterministas detalladas

#### 5.3.1. `FacturacionMensualBatch` (`RECURRING_BILLING`)
- **Clave de idempotencia de tarea:** `RECURRING_BILLING:<YYYY-MM>` (donde `<YYYY-MM>` se extrae de `fechaNegocio`).
- **Periodo facturado:** `periodoFacturado = '<YYYY-MM>-01'` (`BusinessDate`, compatible 1:1 con `facturas.periodo_facturado` de `SLICE-05`).
- **Clave de elemento:** `SUB:<suscripcionId>:<YYYY-MM>`.
- **Suscripciones candidatas:** todas las filas en `suscripciones` con `estado = 'ACTIVA'`, ordenadas por `(fecha_inicio ASC, id ASC)`.
  - Si `suscripcion.fecha_inicio > ultimoDiaDelMes(YYYY-MM)` → `OMITIDO` (`FECHA_INICIO_FUTURA`, `FR-53`).
  - Si `suscripcion.fecha_baja_efectiva !== null && suscripcion.fecha_baja_efectiva < '<YYYY-MM>-01'` → `OMITIDO` (`BAJA_ANTERIOR_AL_PERIODO`, `FR-12`, `RB-18`).
  - *Las suscripciones `PENDIENTE`, `SUSPENDIDA`, `CANCELADA` y `FINALIZADA` jamás se incluyen como candidatas a facturar.*
- **Comprobación de duplicado previo (`NFR-05`, `Q-05`):** si existe factura `tipo = 'RECURRENTE'`, `estado NOT IN ('ANULADA', 'BORRADOR')` para `(suscripcionId, periodoFacturado)` → `OMITIDO` (`FACTURA_YA_EMITIDA`, adjuntando `facturaId` existente).
- **Borrador recurrente huérfano (`NFR-47`, `Q-05`):** un `BORRADOR` recurrente sin número para `(suscripcionId, periodoFacturado)` (caída entre la inserción y la emisión) **no** cuenta como factura emitida. `createAndEmitRecurringInvoice(...)`:
  - Si la emisión falla tras insertar el borrador, lo elimina (solo `BORRADOR` sin número) antes de propagar el error.
  - Si al insertar choca con `uq_facturas_recurrente_suscripcion_periodo` y la fila existente es un `BORRADOR` sin número, lo elimina y reintenta la inserción una única vez; si la existente ya está emitida, lanza `409` (`RECURRING_INVOICE_DUPLICATE`), que el batch traduce a `OMITIDO` (`FACTURA_YA_EMITIDA`).
- **Validaciones bloqueantes aisladas por cliente (`FR-31`, `FR-32`, `RB-04`, `RB-11`):**
  1. Cliente en estado distinto de `ACTIVO` → `FALLIDO` (`CLIENTE_ESTADO_INVALIDO`).
  2. Datos fiscales incompletos (`idFiscal`, `razonSocial`, `direccionFiscal`, `pais`, `divisa`) → `FALLIDO` (`DATOS_FISCALES_INCOMPLETOS`).
  3. Serie activa `FACTURA` inexistente para el año de `fechaNegocio` → `FALLIDO` (`SIN_SERIE_ACTIVA`).
  4. Tasa de cambio inexistente cuando `suscripcion.divisa !== configuracionEmisor.divisaBase` → `FALLIDO` (`SIN_TASA_CAMBIO`).
- **Cálculo de importe en céntimos enteros (`FR-05`, `FR-06`, `RB-17`, `Q-01`, Invariante #1):**
  - Si `suscripcion.fecha_inicio.slice(0, 7) === '<YYYY-MM>'` y día de `fecha_inicio >= 2`:
    - Importe base unitario = `suscripcion.prorrateo_inicial_cents` (si `estrategia_prorrateo === 'DIAS_REALES'`, verificado con `ProrrateoDiasRealesStrategy`), o `suscripcion.tarifa_acordada_cents` si `estrategia_prorrateo === 'SIN_PRORRATEO'`.
    - Descripción de línea: `Cuota proporcional ${plan.nombre} (${YYYY-MM}, ${diasFacturados}/${diasMes} días)`.
  - En cualquier otro caso (alta día 1 o meses sucesivos):
    - Importe base unitario = `suscripcion.tarifa_acordada_cents`.
    - Descripción de línea: `Cuota mensual ${plan.nombre} — periodo ${YYYY-MM}`.
  - Cantidad = `100` (`1,00`), descuento = `0` bps.
  - Impuesto (`impuestoBps`): `2100` (21 %) si `cliente.datosFiscales.pais === emisor.pais`, `0` (exento) en caso contrario (`A-09`).
- **Fecha de vencimiento (`RB-21`, `FR-60`):**
  - `plazoDias = suscripcion.condiciones_pago_dias ?? cliente.datosFiscales.condiciones_pago_dias ?? emisor.plazo_pago_defecto_dias`.
  - `fechaEmision = fechaNegocio` (`BusinessDate`).
  - `fechaVencimiento = addDaysBusinessDate(fechaEmision, plazoDias)`.
- **Emisión y entrega (`FR-09`, `FR-32`, `A-17`):**
  - Emite vía `FacturacionFacade.createAndEmitRecurringInvoice(...)`: asigna número correlativo atómico en D1, congela snapshot fiscal y tasa de cambio, y sella el PDF inmutable en R2.
  - Si `enviarFacturas === true`: invoca `ComunicacionesFacade.sendInvoice(...)` con `tareaBatchId` y `fechaEnvioSimulada = fechaNegocio` dentro de `try/catch`. Si el cliente no tiene contactos de facturación o falla el conector/correo, **no revierte ni falla el item**: la factura queda válidamente emitida (`estado_entrega = 'PENDIENTE'` o `'FALLIDA'`) y el detalle del item informa el resultado del envío (`FR-32`, `A-17`).

#### 5.3.2. `RecordatoriosPagoBatch` (`PAYMENT_REMINDERS`)
- **Clave de idempotencia de tarea:** `PAYMENT_REMINDERS:<YYYY-MM-DD>`.
- **Fase 1 — Despacho de envíos aplazados por festivo (`RB-03`):**
  - Consulta `registros_envio` en estado `PENDIENTE` con `es_prueba = 0`, `fecha_programada <= fechaNegocio` y `aplazado_desde_fecha IS NOT NULL`.
  - Si hoy (`fechaNegocio`) sigue siendo no laborable, se omite sin duplicar.
  - Si la factura asociada ya está `PAGADA`, `ANULADA`, `RECTIFICADA`, `INCOBRABLE` o con `recordatorios_pausados = 1`, se omite (`FACTURA_CERRADA_O_PAUSADA`).
  - En caso contrario, ejecuta el envío real reutilizando el `RegistroEnvio` existente a través de `ComunicacionesFacade.dispatchDeferredDeliveries(...)`.
- **Fase 2 — Evaluación de cadencia de recordatorios (`FR-10`, `FR-60`, `RB-21`, `RB-26`):**
  - Carga todas las facturas con `estado IN ('EMITIDA', 'VENCIDA')`, `tipo != 'MIGRADA'` y `saldo_pendiente_cents > 0`, ordenadas por `(fecha_vencimiento ASC, id ASC)`.
  - Función pura `evaluateReminderRule(factura, fechaNegocio)`:
    - `diasParaVencimiento = diffDaysBusinessDate(fechaNegocio, factura.fechaVencimiento)`.
    - Si `factura.fechaEmision === fechaNegocio` → `{ claveAviso: 'RECORDATORIO_EMISION', tag: 'EMISION', diasParaVencimiento, diasRetraso: 0 }`.
    - Si `diasParaVencimiento === 3` → `{ claveAviso: 'RECORDATORIO_PRE_VENCIMIENTO_3D', tag: 'D-3', diasParaVencimiento: 3, diasRetraso: 0 }`.
    - Si `diasParaVencimiento === 1` → `{ claveAviso: 'RECORDATORIO_PRE_VENCIMIENTO_1D', tag: 'D-1', diasParaVencimiento: 1, diasRetraso: 0 }`.
    - Si `diasParaVencimiento < 0`: sea `diasRetraso = -diasParaVencimiento`. Si `diasRetraso >= 2 && diasRetraso % 2 === 0` → `{ claveAviso: 'RECORDATORIO_IMPAGO', tag: 'OVERDUE_D+' + diasRetraso, diasParaVencimiento: 0, diasRetraso }`.
    - En cualquier otro día → `null` (no corresponde recordatorio hoy; no se incluye como elemento).
  - El país del calendario laboral (`RB-03`) se toma del emisor del snapshot fiscal congelado de la factura (`ES` por defecto), tanto en la ejecución como en la vista previa.
  - Para cada factura elegible hoy:
    - Si `facturas_control_comunicacion.recordatorios_pausados === 1` → item `OMITIDO` (`RECORDATORIO_PAUSADO`, `RB-20`, `FR-61`).
    - Invoca `ComunicacionesFacade.sendInvoiceReminder(...)` pasando `claveAviso`, `tag`, `tareaBatchId` y `fechaProgramada = fechaNegocio`.
    - Clave de idempotencia en `registros_envio`: `REMINDER:<facturaId>:<contactoId>:<tag>` (garantiza que un contacto nunca recibe dos veces el mismo recordatorio, `NFR-05`).
    - Si todos los contactos ya tenían ese recordatorio registrado → `OMITIDO` (`RECORDATORIO_YA_ENVIADO`).
    - Si el cliente no tiene contactos de facturación con email → `OMITIDO` (`SIN_CONTACTOS_FACTURACION`, `FR-32`).
    - Si la fecha cae en fin de semana/festivo (`RB-03`) → `BusinessDayDeferredNotifierDecorator` crea el registro en `PENDIENTE` aplazado al primer día hábil siguiente y el item batch queda `EXITOSO` (`RECORDATORIO_APLAZADO`).
    - Si algún correo rebota → `ComunicacionesFacade` aplica automáticamente el protocolo de `SLICE-07` (pausa recordatorios, contingencia WhatsApp si hay teléfono válido y consentimiento, evento `DELIVERY_EMAIL_BOUNCED`).

#### 5.3.3. `MantenimientoDiarioBatch` (`DAILY_MAINTENANCE`)
- **Clave de idempotencia de tarea:** `DAILY_MAINTENANCE:<YYYY-MM-DD>`.
- Carga y procesa de forma ordenada tres tipos de elementos:
  1. **Facturas vencidas (`OVERDUE:<facturaId>`):** facturas `estado = 'EMITIDA'` con `saldo_pendiente_cents > 0` y `fecha_vencimiento < fechaNegocio`. Ejecuta `Factura.marcarVencida({ today: fechaNegocio })` vía `FacturacionFacade.markInvoiceOverdueAutomated(...)` y audita `INVOICE_MARKED_OVERDUE`.
  2. **Avisos de reactivación prevista (`REACTIVATION:<suscripcionId>`, `FR-54`):** suscripciones `estado = 'SUSPENDIDA'` con `fecha_reactivacion_prevista <= fechaNegocio` y `aviso_reactivacion_emitido_en IS NULL`. Actualiza únicamente `aviso_reactivacion_emitido_en = nowUtcIso()` y publica `SUBSCRIPTION_REACTIVATION_DUE` en `DomainEventBus`, **sin cambiar el estado a `ACTIVA`**.
  3. **Expiración de delegaciones temporales (`DELEGATION:<delegacionId>`, `FR-73`):** delegaciones con `activa = 1` y `fecha_fin < fechaNegocio`. Marca `activa = 0`, `finalizada_en = nowUtcIso()`, `motivo_finalizacion = 'Expiración automática por fin de periodo (batch diario)'` y publica `DELEGATION_EXPIRED`.

#### 5.3.4. Integración en `scheduled()` (`src/worker/index.ts`)
- Ejecuta secuencialmente para `fechaNegocio = toBusinessDate(scheduledIso)` (con `origen = 'CRON'`, `actor = null`):
  1. `MantenimientoDiarioBatch` (actualiza facturas vencidas antes de evaluar recordatorios).
  2. `FacturacionMensualBatch`: se ejecuta automáticamente si **no** existe ya una `TareaBatch` en estado `COMPLETADA` para `RECURRING_BILLING:<YYYY-MM>` (así corre el día 1 de cada mes y se autorrecupera el día 2+ si hubo caída el día 1, `Q-05`). Si la tarea del mes quedó `FALLIDA`, `COMPLETADA_CON_ERRORES` o `EN_EJECUCION` interrumpida (§5.2), el Cron la reanuda automáticamente.
  3. `RecordatoriosPagoBatch` (despacha aplazados y evalúa cadencia del día).
- Envuelve cada paso en `try/catch` con `logJson(...)` para garantizar aislamiento entre procesos.

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Rutas y navegación
- En `src/client/components/Layout.tsx`: añadir entrada **«Automatización»** (`/automatizacion`, permiso `batch.read`). Solo visible para `ADMINISTRADOR` y `SUPERADMINISTRADOR`.
- En `src/client/App.tsx`:
  - `/automatizacion` → `<RequirePermission permission="batch.read"><Lazy><AutomationPage /></Lazy></RequirePermission>`
  - `/automatizacion/:id` → `<RequirePermission permission="batch.read"><Lazy><BatchTaskDetailPage /></Lazy></RequirePermission>`

### 6.2. Vista `AutomationPage` (`/automatizacion`)
1. **Panel «Modo Demo Universitaria» (`FR-81`, `NFR-24`, `Q-05`):**
   - Selector de proceso: *Facturación mensual recurrente*, *Ciclo de recordatorios de pago*, *Mantenimiento diario (vencimientos, pausas y delegaciones)*.
   - Selector de fecha simulada (`input type="date"`) con botones de acceso rápido: **«Día 1 mes actual»**, **«Día 1 mes siguiente»**, **«Hoy»**.
   - Checkbox «Enviar facturas automáticamente por correo al emitir» (visible en Facturación mensual, activado por defecto).
   - Sección colapsable «Simulación de recuperación ante caída (Q-05)»: campo numérico opcional `falloForzadoEnIndice` («Forzar interrupción controlada en el elemento #N»).
   - Botón **«Previsualizar alcance»** → llama a `POST /api/v1/batch/preview` y abre un modal/bloque de confirmación explícita (`FR-42`, `FR-81`) mostrando:
     - Clave de idempotencia que se aplicará.
     - Aviso claro si la tarea ya está `COMPLETADA` o pendiente de reanudación.
     - Contadores previstos (`candidatos`, `a procesar`, `a omitir`, `errores previstos`) y tabla previa de elementos.
     - Botón **«Confirmar y ejecutar»** (deshabilitado con spinner «Procesando…» durante la petición, `NFR-24`).
   - Tras ejecutar, muestra un banner resumen con el resultado (`COMPLETADA`, `COMPLETADA_CON_ERRORES` o `FALLIDA`), contadores exactos y enlace directo a `/automatizacion/:id` (y botón inmediato **«Reanudar ahora»** si terminó en `FALLIDA`). La reanudación desde la UI no envía `enviarFacturas`, de modo que se respeta el parámetro original de la tarea.
2. **Registro diario de tareas automáticas (`FR-78`, `FR-35`):**
   - Filtros por `tipoProceso`, `estado`, `origen` (`CRON`, `MANUAL_DEMO`, `REANUDACION`) y rango de fechas.
   - Tabla responsive (tarjetas en móvil, tabla en escritorio, `NFR-02`, `NFR-48`) con paginación en servidor (`NFR-46`): fecha de negocio, proceso, clave de idempotencia, origen, badge de estado (`PENDIENTE`, `EN_EJECUCION`, `COMPLETADA`, `COMPLETADA_CON_ERRORES`, `FALLIDA`), progreso (`exitosos / omitidos / fallidos`), duración, reintentos y acciones (**«Ver detalle»**, **«Reanudar»** si `FALLIDA`, `COMPLETADA_CON_ERRORES` o `EN_EJECUCION` interrumpida — misma regla `isResumableBatchTask` que el servidor).
   - Estados obligatorios: esqueleto de carga, estado vacío amigable, error de validación/red conservando la selección del usuario (`NFR-49`).

### 6.3. Vista `BatchTaskDetailPage` (`/automatizacion/:id`)
- Cabecera con estado persistido (`FR-35`), clave de idempotencia, origen, fecha de negocio, periodo, fecha inicio/fin, duración, reintentos, motivo de fallo global (si existe) y botón **«Reanudar tarea»** con confirmación explícita si `estado` es `FALLIDA`, `COMPLETADA_CON_ERRORES` o `EN_EJECUCION` interrumpida (sin latido > 15 min).
- Tarjetas de resumen numérico (`total`, `exitosos`, `omitidos`, `fallidos`).
- Tabla filtrable por estado (`Todos`, `EXITOSO`, `OMITIDO`, `FALLIDO`) de `tareas_batch_items` con enlaces clicables a `/clientes/:id`, `/suscripciones/:id` y `/facturacion/:id`.

### 6.4. Ampliación de `HealthPage` (`/` — `FR-91`, `NFR-29`)
- **`LECTOR`:** mantiene exactamente la vista actual (`/api/v1/health` + verificación del motor de cálculo) sin llamar a `/api/v1/system/health-panel`.
- **`ADMINISTRADOR` y `SUPERADMINISTRADOR`:** además de las tarjetas D1/R2, carga `GET /api/v1/system/health-panel` y renderiza el **Panel de Salud Operativo**:
  1. **Automatización y Cron (`0 2 * * *`):** última ejecución por cada proceso batch, total ejecuciones y tasa de error de los últimos 7 días (`NFR-29`), duración media y botón «Ir a Automatización».
  2. **Cola de comunicaciones y conectores simulados:** envíos `PENDIENTE` (destacando aplazados por festivo), `FALLIDO` últimos 7 días, y tarjetas separadas de salud para conectores `EMAIL` y `WHATSAPP` (tasa de entrega, rebotes y errores de conector).
  3. **Copias de seguridad:** tarjeta informativa indicando el estado de última copia de seguridad (`Sin copias registradas todavía — habilitado en SLICE-12`).

---

## 7. Definition of Done (DoD)

El slice `SLICE-08` se considerará terminado únicamente cuando se verifiquen el 100 % de estos puntos:

- [ ] **Migración D1 y Drizzle:** `migrations/0009_batch_automation.sql` se aplica limpiamente con `npm run db:migrate:local`; incluye `tareas_batch`, `tareas_batch_items`, `uq_facturas_recurrente_suscripcion_periodo`, `idx_registros_envio_tarea_batch` y triggers anti-borrado. Esquema `src/infrastructure/db/schema/batch.ts` sincronizado y re-exportado.
- [ ] **Seed idempotente:** `npm run db:seed:local` se ejecuta dos veces consecutivas sin errores, actualiza `schema_version = '0009'`, crea series `2027` y la tarea histórica demo sin romper los fixtures de `SLICE-01`..`SLICE-07`.
- [ ] **Invariantes de `AGENTS.md`:** aritmética 100 % en céntimos enteros (`money.ts`), fechas contables `BusinessDate` e instantes UTC (`datetime.ts`), inmutabilidad de facturas emitidas y PDFs en R2, numeración atómica sin saltos ni duplicados, RBAC centralizado en `AuthorizationServiceProxy` (`LECTOR` bloqueado con `403`), auditoría *append-only*, compatibilidad 100 % V8 isolate de Cloudflare Workers y cero integraciones externas reales.
- [ ] **Patrón Template Method real:** `TareaBatchTemplate` implementa el esqueleto fijo (`execute` y `preview`) con 3 subclases reales (`FacturacionMensualBatch`, `RecordatoriosPagoBatch`, `MantenimientoDiarioBatch`) sin lógica duplicada de idempotencia ni de aislamiento de errores.
- [ ] **Facturación mensual día 1 y prorrateo:** genera y emite facturas `RECURRENTE` (`periodo_facturado = YYYY-MM-01`) con PDF en R2 y envío automático, aplica prorrateo inicial (`RB-17`, `Q-01`), respeta plazos de pago particulares (`RB-21`), aísla clientes inconsistentes (`FR-43`, `RB-11`) y bloquea duplicados por BD y por aplicación (`NFR-05`).
- [ ] **Recordatorios de pago y calendario laboral:** evalúa exactamente día de emisión, `-3` días, `-1` día y cada `2` días tras vencimiento (`FR-10`), excluye `MIGRADA` (`RB-26`), saldadas y pausadas (`FR-61`, `RB-20`), aplaza fines de semana/festivos (`RB-03`) y despacha envíos aplazados al llegar su día hábil sin duplicar avisos.
- [ ] **Mantenimiento diario y Cron `scheduled()`:** `MantenimientoDiarioBatch` marca facturas vencidas vía `FacturaState`, emite avisos de reactivación de suscripciones pausadas sin reactivarlas (`FR-54`) y expira delegaciones vencidas (`FR-73`). `src/worker/index.ts` ejecuta el ciclo diario real en `scheduled()` incluyendo autorrecuperación tras caída del día 1 (`Q-05`).
- [ ] **Reanudación tras fallo forzado:** una interrupción a mitad de lote deja la tarea en `FALLIDA` conservando los elementos `0..N-1` y al invocar `POST /api/v1/batch/tasks/:id/resume` completa `N..M` sin duplicar facturas, series ni envíos (`NFR-47`, `Q-05`). Un fallo al cargar candidatos deja la tarea `FALLIDA` (nunca bloqueada en `EN_EJECUCION`), una tarea `EN_EJECUCION` sin latido > 15 min es reanudable, y un `BORRADOR` recurrente huérfano se reclama y emite sin duplicados ni saltos de serie.
- [ ] **UI completa y responsive:** `/automatizacion`, `/automatizacion/:id` y el Panel de Salud Operativo en `/` (`FR-91`) implementados con confirmación explícita tras vista previa (`FR-81`), deshabilitación de botones (`NFR-24`), estados de carga/vacío/error y visibilidad diferenciada por rol.
- [ ] **Verificaciones técnicas en verde:**
  - `npm run db:migrate:local` sin errores.
  - `npm run typecheck` con 0 errores.
  - `npm test` con el 100 % de tests unitarios e integración pasando (nuevos de `SLICE-08` + cero regresiones en `SLICE-01`..`SLICE-07`).
  - `npm run build` exitoso (cliente + bundle del Worker).

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio (`tests/domain/`)

1. **`tests/domain/batch-idempotency.test.ts`:**
   - `buildTaskIdempotencyKey` genera claves deterministas exactas para `RECURRING_BILLING:YYYY-MM`, `PAYMENT_REMINDERS:YYYY-MM-DD` y `DAILY_MAINTENANCE:YYYY-MM-DD`.
   - `toBillingPeriodStart('2027-01-15') === '2027-01-01'` y `toBillingPeriodStart('2026-12-01') === '2026-12-01'`.
   - Claves de elemento y de entrega de recordatorios son únicas por `(facturaId, contactoId, tag)` y estables ante re-ejecuciones.

2. **`tests/domain/recurring-billing-rules.test.ts`:**
   - Alta el día 1 de mes (`2027-01-01`) → cuota mensual completa (`tarifaAcordadaCents`).
   - Alta a mitad de mes (`2027-01-15`) → aplica `prorrateoInicialCents` en `2027-01` y cuota completa en `2027-02`.
   - **Caso límite crítico (`RB-17`, `Q-01`):** alta el último día de mes (`2027-01-31`) → factura 1/31 días en `2027-01` y cuota completa en `2027-02`.
   - Suscripción con `fecha_inicio` en mes futuro (`2027-02-01` evaluada en `2027-01`) → `OMITIDO` (`FECHA_INICIO_FUTURA`, `FR-53`).
   - Suscripción con `fecha_baja_efectiva` anterior al periodo → `OMITIDO` (`BAJA_ANTERIOR_AL_PERIODO`, `RB-18`).
   - Prioridad de plazo de vencimiento (`RB-21`): `suscripcion.condiciones_pago_dias` > `cliente.condiciones_pago_dias` > `emisor.plazo_pago_defecto_dias`.
   - IVA determinista: `2100` bps para país igual al emisor (`ES`), `0` bps para país extranjero (`CH`, `GB`, `A-09`).
   - Rechazo de cliente en estado `PENDIENTE_VALIDACION`/`BLOQUEADO`/`INACTIVO` o con datos fiscales incompletos (`FR-31`, `FR-32`, `RB-04`).

3. **`tests/domain/reminder-schedule.test.ts`:**
   - Día de emisión (`fechaNegocio === fechaEmision`) → `RECORDATORIO_EMISION`.
   - `fechaVencimiento - 3 días` → `RECORDATORIO_PRE_VENCIMIENTO_3D`.
   - `fechaVencimiento - 2 días` → `null` (sin aviso).
   - `fechaVencimiento - 1 día` → `RECORDATORIO_PRE_VENCIMIENTO_1D`.
   - Día exacto de vencimiento (`0`) → `null`.
   - Día `+1` tras vencimiento → `null`; día `+2` → `RECORDATORIO_IMPAGO` (`OVERDUE_D+2`); día `+3` → `null`; día `+4` → `RECORDATORIO_IMPAGO` (`OVERDUE_D+4`).
   - Plazo particular de cliente (15 días vs 45 días): verifica que `-3`, `-1` y `+2` se calculan sobre la fecha de vencimiento individual (`RB-21`).
   - Factura `PAGADA`, `ANULADA`, `RECTIFICADA`, `INCOBRABLE`, `BORRADOR`, `saldo_pendiente_cents === 0` o `tipo === 'MIGRADA'` (`RB-26`) → no elegible (`null`).

4. **`tests/domain/tarea-batch-template.test.ts`:**
   - Verifica el esqueleto completo de `TareaBatchTemplate` con una subclase sintética:
     - Ejecución limpia → `COMPLETADA`, todos `EXITOSO`.
     - Segunda ejecución con misma clave → devuelve `alreadyCompleted: true` sin invocar `processItem`.
     - Excepción lanzada en el elemento #2 de 4 → elemento #2 queda `FALLIDO`, elementos #1, #3 y #4 terminan `EXITOSO`, estado final `COMPLETADA_CON_ERRORES` (`FR-43`, `FR-35`).
     - `falloForzadoEnIndice: 2` en lote de 4 → procesa #0 y #1, falla en #2 (`estado = 'FALLIDA'`); al reanudar, omite #0 y #1 y procesa únicamente #2 y #3 terminando en `COMPLETADA` (`NFR-47`, `Q-05`).
     - Colisión si la tarea está `EN_EJECUCION` con latido reciente → lanza `409 ConflictError` (reloj fijo, sin depender de la fecha real).
     - Fallo al cargar candidatos (`loadEligibleItems` lanza) → tarea `FALLIDA`; al reanudar se completa (`NFR-47`).
     - Reanudar `COMPLETADA_CON_ERRORES` reintenta únicamente el elemento `FALLIDO` reutilizando su misma fila; `BATCH_ITEM_FAILED` referencia el id real del `TareaBatchItem`.
     - Reanudar sin `enviarFacturas` reutiliza el valor original guardado en `resumen_json.parametros`.
     - Tarea `EN_EJECUCION` con último latido hace 14 min → `409 BATCH_TASK_RUNNING`; hace 60 min → `MANUAL_DEMO` recibe `409 BATCH_TASK_INCOMPLETE`, la vista previa marca `requiereReanudacion` y `CRON` la reanuda hasta `COMPLETADA` (`numero_reintentos = 1`).

### 8.2. Tests de integración Workers/D1/R2 (`tests/integration/batch-automation.test.ts`)

1. **RBAC y control de acceso (`NFR-45`, `RB-01`):**
   - Sin sesión → `401` en `/api/v1/batch/*` y `/api/v1/system/health-panel`.
   - Usuario `LECTOR` → `403` en `GET /api/v1/batch/tasks`, `POST /api/v1/batch/preview`, `POST /api/v1/batch/run`, `POST /api/v1/batch/tasks/:id/resume` y `GET /api/v1/system/health-panel`, registrando `AUTHZ_DENIED` en `registros_auditoria`.
   - Usuario `ADMINISTRADOR` y `SUPERADMINISTRADOR` → `200`/`201` autorizados.
2. **Confirmación explícita y preview sin efectos secundarios (`FR-81`):**
   - `POST /api/v1/batch/preview` devuelve alcance estimado sin crear filas en `tareas_batch`, `facturas` ni `registros_envio`.
   - `POST /api/v1/batch/run` sin `confirmado: true` → `400`/`422`.
3. **Facturación mensual end-to-end e idempotencia (`FR-05`, `FR-09`, `FR-32`, `FR-43`, `NFR-05`, `NFR-34`):**
   - Escenario con 3 suscripciones activas (una normal con email válido, una con alta día 15 prorrateada y sin contactos de facturación, y una cuyo cliente está `BLOQUEADO`):
     - Ejecuta `RECURRING_BILLING` para `2027-01-01`.
     - Verifica estado final `COMPLETADA_CON_ERRORES` (`exitosos = 2`, `fallidos = 1`).
     - Las 2 facturas emitidas tienen números correlativos consecutivos sin saltos (`FAC-2027-000001`, `FAC-2027-000002`), `periodo_facturado = '2027-01-01'`, PDF inmutable existente en R2, snapshot fiscal congelado, la prorrateada usa `prorrateo_inicial_cents` y queda con `estado_entrega = 'PENDIENTE'` (`FR-32`).
     - El cliente `BLOQUEADO` queda aislado en `tareas_batch_items` (`FALLIDO`, `CLIENTE_ESTADO_INVALIDO`) y emite `BATCH_ITEM_FAILED` en auditoría.
   - Ejecutar de nuevo `RECURRING_BILLING` para `2027-01-01` (o intentar duplicar en `2027-01-05`) devuelve `alreadyCompleted: true` y mantiene exactamente las mismas 2 facturas sin incrementar la serie.
4. **Fallo forzado a mitad de lote y reanudación idempotente (`NFR-47`, `Q-05`):**
   - Lote con 3 suscripciones válidas ejecutado con `falloForzadoEnIndice: 1`:
     - Emite la factura #1 (`FAC-2027-000001`), interrumpe antes de la #2 y marca la tarea `FALLIDA`.
   - Reanuda con `POST /api/v1/batch/tasks/:id/resume`:
     - Omite la suscripción #1 (ya emitida), emite exactamente las #2 y #3 (`FAC-2027-000002`, `FAC-2027-000003`), incrementa `numero_reintentos = 1`, termina en `COMPLETADA`, cero facturas duplicadas y cero saltos de serie.
5. **Recordatorios de pago, calendario laboral y pausas (`FR-10`, `FR-60`, `FR-61`, `RB-03`, `RB-20`, `RB-26`):**
   - Factura venciendo el `2026-12-15`:
     - Ejecutar `PAYMENT_REMINDERS` en `2026-12-12` (sábado, `D-3`) → crea `RegistroEnvio` en estado `PENDIENTE` aplazado a lunes `2026-12-14` (`aplazado_desde_fecha = '2026-12-12'`, `RB-03`).
     - Re-ejecutar en `2026-12-12` → `alreadyCompleted: true`, sin duplicados.
     - Ejecutar en `2026-12-14` (lunes, `D-1`) → despacha el aplazado `D-3` y envía `D-1`.
     - Ejecutar `DAILY_MAINTENANCE` en `2026-12-16` → factura pasa de `EMITIDA` a `VENCIDA` (`INVOICE_MARKED_OVERDUE`).
     - Ejecutar `PAYMENT_REMINDERS` en `2026-12-17` (`+2d`) → envía `RECORDATORIO_IMPAGO`.
     - Pausar recordatorios en la factura y ejecutar en `2026-12-19` (`+4d`) → `OMITIDO` (`RECORDATORIO_PAUSADO`).
     - Verificar que una factura `tipo = 'MIGRADA'` nunca genera recordatorios (`RB-26`).
6. **Mantenimiento diario (`FR-54`, `FR-73`):**
   - Suscripción `SUSPENDIDA` con `fecha_reactivacion_prevista <= fechaNegocio` → rellena `aviso_reactivacion_emitido_en`, publica `SUBSCRIPTION_REACTIVATION_DUE` y **permanece `SUSPENDIDA`** (sin reactivación implícita).
   - Delegación temporal con `activa = 1` y `fecha_fin < fechaNegocio` → pasa a `activa = 0` y publica `DELEGATION_EXPIRED`.
7. **Panel de salud (`FR-91`, `NFR-29`) e inmutabilidad del registro (`FR-78`):**
   - `GET /api/v1/system/health-panel` devuelve métricas reales de D1, R2, últimas tareas batch, tasa de error, cola de envíos/conectores y bloque `copiaSeguridad.disponible === false`.
   - Intentar `DELETE FROM tareas_batch` o `DELETE FROM tareas_batch_items` en D1 falla por trigger SQLite (`FR-78`).
   - Invocación directa del flujo `scheduled()` ejecuta el ciclo diario completo de forma idempotente (incluyendo autorrecuperación de facturación mensual si el día 1 no se ejecutó, `Q-05`).

8. **Borrador recurrente huérfano (`NFR-47`, `Q-05`):**
   - Con un `BORRADOR` `RECURRENTE` sin número ya existente para `(suscripcionId, '2027-06-01')`, ejecutar `RECURRING_BILLING` en `2027-06-01` → el elemento queda `EXITOSO` (no `OMITIDO`), el huérfano desaparece, existe exactamente una factura `EMITIDA` para la suscripción y el periodo, y la serie avanza exactamente por las facturas emitidas.

### 8.3. Guion breve de verificación manual en local (`npm run dev`)
1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Iniciar sesión como `lector@turbineh.com`: comprobar que **«Automatización»** no aparece en el menú lateral y que `/` muestra solo el estado básico sin el panel operativo.
3. Cerrar sesión e iniciar como `admin@turbineh.com`:
   - Abrir `/` (**Estado del Sistema**): comprobar las tarjetas del **Panel de Salud Operativo** (Cron `0 2 * * *`, tarea histórica demo, cola de comunicaciones, conectores Email/WhatsApp y estado de copias de seguridad).
   - Abrir **«Automatización»** (`/automatizacion`): seleccionar *Facturación mensual recurrente* para `2027-01-01`, pulsar **«Previsualizar alcance»**, revisar los candidatos y pulsar **«Confirmar y ejecutar»**.
   - Verificar en `/automatizacion/:id` los resultados y navegar a la nueva factura `FAC-2027-000001` en `/facturacion/:id` comprobando su PDF inmutable y sus envíos.
   - Repetir la ejecución para `2027-01-01` y comprobar el aviso de idempotencia («ya completada, 0 duplicados»).
   - Probar el escenario **Modo Demo Q-05**: lanzar *Facturación mensual* para `2027-02-01` con `falloForzadoEnIndice = 0`, ver el estado `FALLIDA`, pulsar **«Reanudar»** y comprobar que se completa limpiamente sin duplicar facturas ni saltar numeración.
   - Probar *Recordatorios de pago* para `2026-12-12` (sábado, `D-3` de `FAC-2026-000001`) y verificar el aplazamiento laborable al lunes `2026-12-14` en `/comunicaciones`.
