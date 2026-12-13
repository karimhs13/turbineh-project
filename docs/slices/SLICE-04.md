# SLICE-04 — Planes Tarifarios, Tramos Anuales y Suscripciones con Prorrateo

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-04` — Planes Tarifarios, Tramos Anuales y Suscripciones con Prorrateo |
| **Dependencias previas** | `SLICE-01` (infraestructura Workers/D1/R2/React/Vitest, `money.ts` en céntimos enteros, `datetime.ts` en UTC), `SLICE-02` (autenticación `@turbineh.com`, sesiones `HttpOnly`, RBAC jerárquico, `AuthorizationServiceProxy`, `DomainEventBus` + `AuditoriaObserver`) y `SLICE-03` (`clientes`, `datos_fiscales`, `asignaciones_clientes`, `delegaciones_temporales`, `clientes_contactos`, `evaluateClientBillingReadiness()` y `clientScopeCondition()`) |
| **Módulos UML cubiertos** | **Módulo 3 — Suscripciones, Planes y Tarifas** (`PlanTarifario`, `TramoAnual`, `Suscripcion`, `HistoricoTarifa`, `PropuestaAjuste`, `EstadoSuscripcion`, `EstadoPropuesta`) + extensión de permisos y auditoría en **Módulo 1 — Seguridad, Roles y Auditoría** (`Rol`, `AuthorizationServiceProxy`, `RegistroAuditoria`) |
| **Requisitos y reglas trazados** | `FR-05` *(configuración de suscripciones recurrentes)*, `FR-06`, `FR-07`, `FR-12`, `FR-20` *(tests de prorrateo, cambios de estado y permisos)*, `FR-31`, `FR-32`, `FR-40` *(autoguardado del formulario de suscripción)*, `FR-42`, `FR-44`, `FR-47`, `FR-48`, `FR-52`, `FR-53`, `FR-54`, `FR-74`, `FR-75`, `FR-89`, `NFR-01`, `NFR-02`, `NFR-04`, `NFR-05`, `NFR-08`, `NFR-22`, `NFR-27`, `NFR-28`, `NFR-33`, `NFR-36`, `NFR-45`, `NFR-46`, `NFR-48`, `NFR-49`, `NFR-50`, `RB-01`, `RB-04`, `RB-06`, `RB-07`, `RB-12`, `RB-16`, `RB-17`, `RB-18`, `RB-28`, `RB-30`, `RB-33`, `A-07`, `A-08`, `A-11`, `Q-01`, `Q-02` |
| **Patrones GoF en este slice** | **Strategy** (`IProrrateoStrategy` con `ProrrateoDiasRealesStrategy`, `SinProrrateoStrategy` y `ProrrateoStrategyRegistry`), **State** (`ISuscripcionState` con `PendienteSuscripcionState`, `ActivaSuscripcionState`, `SuspendidaSuscripcionState`, `CanceladaSuscripcionState` y `FinalizadaSuscripcionState` sobre la entidad `Suscripcion`), además de la integración obligatoria con **Proxy** (`AuthorizationServiceProxy`) y **Observer** (`DomainEventBus` + `AuditoriaObserver`) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Modelar de extremo a extremo la relación contractual recurrente de **InvoiceH**: el catálogo parametrizable de `PlanTarifario` y `TramoAnual` (gobernado por el `SUPERADMINISTRADOR`), el ciclo de vida completo de `Suscripcion` controlado por el patrón **State**, el cálculo determinista y exacto al céntimo del prorrateo inicial mediante el patrón **Strategy** (`ProrrateoDiasRealesStrategy`, incluyendo altas en el último día de mes y años bisiestos con vista previa de fórmula), el control de activaciones futuras/carencias, pausas temporales con aviso sin reactivación implícita, bajas que conservan el seguimiento de recobro pendiente, el `HistoricoTarifa` auditable y el flujo completo de revisión anual de tramos y `PropuestaAjuste` con validación administrativa, regla anti-autoaprobación y bloqueo de regularizaciones retroactivas automáticas.

### 2.2. Qué entra exactamente en `SLICE-04`
1. **Persistencia D1 y esquema Drizzle (migración `0005`):**
   - Tablas `planes_tarifarios`, `tramos_anuales`, `suscripciones`, `historico_tarifas` y `propuestas_ajuste` en `migrations/0005_plans_tiers_subscriptions.sql` y `src/infrastructure/db/schema/subscriptions.ts`.
   - Importes y umbrales estrictamente en **céntimos enteros (`INTEGER`)** (`NFR-22`, Invariante #1); fechas contables en `YYYY-MM-DD` (`BusinessDate`) e instantes de auditoría en ISO-8601 UTC (`NFR-50`, Invariante #2); concurrencia optimista (`version INTEGER`) en `planes_tarifarios` y `suscripciones` (`FR-74`).
   - Índice único parcial en `suscripciones` impidiendo dos suscripciones vivas (`PENDIENTE`, `ACTIVA`, `SUSPENDIDA`) del mismo cliente sobre el mismo plan simultáneamente.
   - Actualización idempotente de `seeds/seed.sql` añadiendo 3 planes tarifarios (2 vigentes + 1 descatalogado), 4 tramos anuales contiguos, 4 suscripciones sintéticas representativas (una activa lista para revisión anual, una pausada con fecha de reactivación ya vencida, una pendiente con activación futura/carencia y una cancelada histórica), su histórico de tarifas y una propuesta de ajuste pendiente.
2. **Planes tarifarios y Tramos anuales (`FR-47`, `NFR-33`, `RB-30`, `A-08`):**
   - CRUD de `PlanTarifario` y gestión de `TramoAnual` por plan, restringidos en escritura exclusivamente a `SUPERADMINISTRADOR` (`plans.manage`) y legibles por todos los roles autenticados (`plans.read`).
   - Validación estricta de no solapamiento de rangos `[umbralMinimoCents, umbralMaximoCents]` entre tramos activos de un mismo plan (`umbralMaximoCents = NULL` permitido solo como techo abierto único).
   - **Aislamiento del histórico (`NFR-33`, `RB-30`):** modificar la tarifa estándar de un plan, actualizar un tramo o descatalogar un plan **nunca** altera `tarifa_acordada_cents` ni `historico_tarifas` de suscripciones existentes; un plan descatalogado solo impide crear nuevas suscripciones.
3. **Estrategia de prorrateo por días reales (`Strategy`, `FR-06`, `FR-52`, `RB-17`, `NFR-36`, `Q-01`):**
   - `IProrrateoStrategy` + `ProrrateoDiasRealesStrategy` (estrategia normativa) + `SinProrrateoStrategy` (demostración OCP) + `ProrrateoStrategyRegistry`.
   - Regla exacta de días reales: si `dia === 1` → mes completo sin prorrateo; si `2 <= dia <= diasMes` → `diasFacturados = diasMes - dia + 1` (el último día del mes factura exactamente `1 / diasMes`), calculado con `multiplyCentsByRatio()` (`BigInt`, redondeo *half-away-from-zero*, cero floats).
   - Endpoint de vista previa sin efectos secundarios (`POST /api/v1/subscriptions/proration-preview`) devolviendo importe exacto, días facturados, días del mes, fecha fin del periodo inicial, fecha de inicio del ciclo ordinario (día 1 siguiente), fórmula legible y desglose textual.
4. **Ciclo de vida de `Suscripcion` (`State`, `FR-12`, `FR-31`, `FR-32`, `FR-44`, `FR-53`, `FR-54`, `RB-04`, `RB-06`, `RB-18`, `Q-02`):**
   - Entidad `Suscripcion` delegando en `ISuscripcionState` (`PENDIENTE`, `ACTIVA`, `SUSPENDIDA`, `CANCELADA`, `FINALIZADA`).
   - **Activación y guarda `RB-04`:** activar una suscripción (`PENDIENTE` → `ACTIVA` o `SUSPENDIDA` → `ACTIVA`) exige que el cliente esté `ACTIVO` y cumpla `evaluateClientBillingReadiness().puedeFacturarRecurrente === true` (datos fiscales completos + al menos un contacto `FACTURACION` activo).
   - **Activaciones futuras y carencias (`FR-53`):** una suscripción con `fechaInicio > today` (o sobre un cliente en `PENDIENTE_VALIDACION`) nace obligatoriamente en `PENDIENTE`, sin emitir cobros ni entrar en facturación recurrente hasta su activación efectiva.
   - **Pausas temporales (`FR-54`):** transición `ACTIVA` → `SUSPENDIDA` con `motivo`, `fechaPausaInicio` y `fechaReactivacionPrevista` (> `fechaPausaInicio`). Al alcanzarse `fechaReactivacionPrevista <= today`, **nunca** se reanuda implícitamente: permanece `SUSPENDIDA`, activa el indicador `reactivacionPendienteRevision = true` y registra de forma idempotente el evento de aviso `SUBSCRIPTION_REACTIVATION_DUE` en auditoría hasta acción explícita del usuario.
   - **Bajas (`FR-12`, `RB-06`, `RB-18`, `Q-02`):** transición a `CANCELADA` con `motivo` y `fechaBajaEfectiva`, deteniendo la elegibilidad para futuras mensualidades (`esElegibleParaFacturacionRecurrente() === false`) pero marcando explícitamente `conservaRecobroPendiente = true` para no perdonar deuda previa.
   - **Finalización:** transición a `FINALIZADA` restringida a `ADMINISTRADOR`/`SUPERADMINISTRADOR` (estado terminal).
   - **Edición de condiciones:** `condicionesPagoDias`, `condicionesPago`, `enlaceContrato`, `responsableUsuarioId` (y `fechaInicio` solo mientras está `PENDIENTE`, recalculando el prorrateo) protegidos por concurrencia optimista (`version` → `409 Conflict`).
5. **Histórico de tarifas (`HistoricoTarifa`) y Propuestas de ajuste / Revisión anual de tramos (`PropuestaAjuste`) (`FR-07`, `FR-48`, `FR-89`, `RB-07`, `RB-16`, `RB-33`, `A-11`):**
   - Creación automática del tramo inicial en `historico_tarifas` al dar de alta cada suscripción.
   - Detección de suscripciones candidatas a revisión anual (`GET /api/v1/subscriptions/tier-reviews`) y simulador de evaluación de tramo por volumen verificado (`POST /api/v1/subscriptions/:id/evaluate-tier`).
   - Creación de `PropuestaAjuste` (`REVISION_TRAMO_ANUAL` o `AJUSTE_MANUAL`) registrando `fuenteFacturacion`, volumen anual verificado, importe anterior, importe propuesto, diferencia y `fechaVigenciaAplicacion` — **nunca** aplica cambios automáticos de tarifa (`A-11`).
   - Aprobación/rechazo exclusivo para `ADMINISTRADOR` / `SUPERADMINISTRADOR` (`subscriptions.proposals.approve`), con **bloqueo anti-autoaprobación (`RB-07`)** si la propuesta supera el umbral (`|diferencia| > 50000` céntimos o `>= 10 %` de variación, o es retroactiva) y el aprobador coincide con el solicitante.
   - **Protección de retroactividad (`FR-89`, `RB-33`):** si `fechaVigenciaAplicacion < today`, la propuesta se marca `esRetroactiva = true` y `requiereRegularizacion = true`, exigiendo confirmación explícita del plan de regularización manual al aprobar (jamás genera facturas ni cobros retroactivos automáticos).
   - Al aprobar, cierre atómico del `HistoricoTarifa` anterior, alta del nuevo tramo vigente y actualización de `Suscripcion` dentro de una única transacción D1.
6. **Seguridad centralizada (`Proxy`) y Auditoría (`Observer`):**
   - Extensión de `PERMISOS`, `Rol`, `AUDIT_ACTIONS`, `AUDIT_ENTITIES` y `AuthorizationServiceProxy` (`NFR-45`): `LECTOR` solo accede a suscripciones y propuestas de clientes en su cartera o delegaciones vigentes (reutilizando `clientScopeCondition()` y `canAccessClient()`); `ADMINISTRADOR` tiene alcance global y aprueba propuestas; `SUPERADMINISTRADOR` hereda todo y gobierna planes y tramos.
7. **Interfaz React + Tailwind CSS responsive (`NFR-01`, `NFR-02`, `NFR-28`, `NFR-48`, `NFR-49`):**
   - Activación de la sección «Suscripciones» en `Layout.tsx`.
   - Rutas `/suscripciones`, `/suscripciones/nueva`, `/suscripciones/:id`, `/suscripciones/planes` y `/suscripciones/propuestas`, además de una tarjeta de suscripciones integrada en `/clientes/:id` con acceso directo a «Nueva suscripción».

### 2.3. Qué queda explícitamente FUERA de `SLICE-04`
- **NO** emitir ni crear `Factura`, `LineaFactura`, `Presupuesto` ni `ConceptoCatalogo` (corresponde a `SLICE-05`). La primera mensualidad prorrateada se calcula, previsualiza y persiste en `suscripciones` (`prorrateo_inicial_cents` y metadatos) para que `SLICE-05` / `SLICE-08` la facturen.
- **NO** generar PDFs ni interactuar con Cloudflare R2 (corresponde a `SLICE-06`).
- **NO** implementar envío de emails/WhatsApp ni `CalendarioLaboral` (corresponde a `SLICE-07`).
- **NO** implementar `TareaBatchTemplate`, `FacturacionMensualBatch`, `RevisionTramosBatch` ni lógica de Cron en `scheduled()` (corresponde a `SLICE-08`; en este slice la detección de revisiones anuales y pausas con reactivación vencida es determinista bajo demanda y mediante endpoints dedicados).
- **NO** implementar `EventoCobro`, `ConciliacionPago` ni `IncidenciaFacturacion` (corresponde a `SLICE-09`).
- **NO** implementar `SolicitudAprobacion` general, patrón `Command`, `NotificacionInterna` ni pantalla de «Trabajo Diario» (corresponde a `SLICE-10`; en `SLICE-04`, `PropuestaAjuste` gestiona su propio ciclo `PENDIENTE` → `APROBADA` / `RECHAZADA` aplicando `RB-07` y `RB-16` directamente, preparado para integrarse en la bandeja unificada de `SLICE-10`).
- **NO** implementar la API pública para sistemas externos de solicitud de bajas (`FR-90`/`FR-55` externo, corresponde a `SLICE-12`).
- **NO** romper ni modificar el comportamiento de ningún endpoint o test de `SLICE-01`, `SLICE-02` ni `SLICE-03`.

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0005_plans_tiers_subscriptions.sql`)

> **Nota sobre numeración:** el repositorio contiene `0001_init_system.sql`, `0002_auth_rbac_audit.sql`, `0003_audit_no_replace.sql` y `0004_clients_contacts_portfolio.sql`, por lo que esta migración debe nombrarse exactamente `migrations/0005_plans_tiers_subscriptions.sql`.

```sql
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
```

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/subscriptions.ts`)
- Crear `src/infrastructure/db/schema/subscriptions.ts` reflejando 1:1 todas las tablas, columnas, enums (`PERIODICIDAD_BASE_VALUES`, `ESTADO_SUSCRIPCION_VALUES`, `ESTRATEGIA_PRORRATEO_VALUES`, `ORIGEN_PROPUESTA_VALUES`, `ESTADO_PROPUESTA_VALUES`), índices y tipos inferidos (`PlanTarifarioRow`, `NewPlanTarifarioRow`, `TramoAnualRow`, `NewTramoAnualRow`, `SuscripcionRow`, `NewSuscripcionRow`, `HistoricoTarifaRow`, `NewHistoricoTarifaRow`, `PropuestaAjusteRow`, `NewPropuestaAjusteRow`).
- Re-exportar desde `src/infrastructure/db/schema/index.ts` añadiendo `export * from './subscriptions';`.

### 3.3. Almacenamiento Cloudflare R2
- **Sin cambios en R2 en `SLICE-04`.** El campo `enlace_contrato` de `Suscripcion` almacena una URL externa (`FR-44`), y los documentos PDF/adjuntos en R2 entran en `SLICE-06`.

### 3.4. Seed sintético idempotente (`seeds/seed.sql`)
Ampliar `seeds/seed.sql` de forma estrictamente idempotente (`INSERT OR IGNORE` + actualizar `system_meta.schema_version` a `'0005'`):
1. **3 planes tarifarios (`50000000-0000-4000-8000-000000000001..03`):**
   - `PLAN-BASE`: **Plan Base Mensual** (`MENSUAL`, `tarifa_estandar_cents = 15000` = 150,00 €, `EUR`, `vigente = 1`, sin tramos).
   - `PLAN-ENT`: **Plan Enterprise Escalado** (`MENSUAL`, `tarifa_estandar_cents = 35000` = 350,00 €, `EUR`, `vigente = 1`, con 4 tramos anuales).
   - `PLAN-LEG`: **Plan Legacy 2024** (`MENSUAL`, `tarifa_estandar_cents = 12000` = 120,00 €, `EUR`, `vigente = 0` — descatalogado, útil para verificar `NFR-33`/`RB-30` y el bloqueo de nuevas suscripciones).
2. **4 tramos anuales contiguos sobre `PLAN-ENT` (`51000000-0000-4000-8000-000000000001..04`):**
   - **Tramo 1 — Hasta 100.000 €:** `umbral_minimo_cents = 0`, `umbral_maximo_cents = 10000000`, `tarifa_aplicable_cents = 35000` (350,00 €/mes), `orden = 1`.
   - **Tramo 2 — 100.000,01 € a 500.000 €:** `umbral_minimo_cents = 10000001`, `umbral_maximo_cents = 50000000`, `tarifa_aplicable_cents = 65000` (650,00 €/mes), `orden = 2`.
   - **Tramo 3 — 500.000,01 € a 1.000.000 €:** `umbral_minimo_cents = 50000001`, `umbral_maximo_cents = 100000000`, `tarifa_aplicable_cents = 110000` (1.100,00 €/mes), `orden = 3`.
   - **Tramo 4 — Más de 1.000.000 €:** `umbral_minimo_cents = 100000001`, `umbral_maximo_cents = NULL`, `tarifa_aplicable_cents = 180000` (1.800,00 €/mes), `orden = 4`.
3. **4 suscripciones sintéticas (`52000000-0000-4000-8000-000000000001..04`) vinculadas a los clientes de `SLICE-03`:**
   - **Suscripción 1 (`...0001`) — Norte Solar Energía S.L.** (`20000000-...0001`, cartera `lector@turbineh.com`): `PLAN-ENT` / Tramo 2 (`65000` cts = 650,00 EUR), `estado = 'ACTIVA'`, `fecha_inicio = '2025-11-15'`, prorrateo inicial `34667` cts (`16 / 30` días), `condiciones_pago_dias = 30`, `enlace_contrato = 'https://contratos.turbineh.example/norte-solar-2025.pdf'`. Al llevar ≥ 12 meses sin revisión de tramo, aparece automáticamente como candidata en la campaña de revisión anual (`FR-48`, `FR-89`).
   - **Suscripción 2 (`...0002`) — Alba Logística Iberia S.A.** (`20000000-...0002`, cartera `lector@turbineh.com`): `PLAN-BASE` (`15000` cts = 150,00 EUR), `estado = 'SUSPENDIDA'`, `fecha_inicio = '2026-06-01'`, `fecha_pausa_inicio = '2026-11-01'`, `fecha_reactivacion_prevista = '2026-12-05'`, `motivo_pausa = 'Reestructuración temporal de almacenes'`, prorrateo inicial `15000` cts (`30 / 30` días). Demuestra el aviso de reactivación prevista vencida sin reanudación implícita (`FR-54`).
   - **Suscripción 3 (`...0003`) — Helvetia Cloud Systems AG** (`20000000-...0003`, cartera `lector2@turbineh.com`): `PLAN-ENT` / Tramo 3 (`110000` cts = 1.100,00 CHF), `estado = 'PENDIENTE'`, `fecha_inicio = '2027-01-15'`, prorrateo inicial `60323` cts (`17 / 31` días), `condiciones_pago_dias = 45`. Demuestra activación futura/carencia (`FR-53`) y aislamiento de cartera entre `lector` y `lector2`.
   - **Suscripción 4 (`...0004`) — Viento Sur Renovables S.L.** (`20000000-...0005`, cliente `INACTIVO`): `PLAN-LEG` (`12000` cts = 120,00 EUR), `estado = 'CANCELADA'`, `fecha_inicio = '2025-03-31'`, `fecha_baja_efectiva = '2025-12-31'`, `motivo_estado = 'Baja comercial solicitada a cierre de ejercicio'`, prorrateo inicial `387` cts (`1 / 31` días — alta el último día de mes `RB-17`), `conserva_recobro_pendiente = 1`.
4. **4 registros en `historico_tarifas` (`53000000-0000-4000-8000-000000000001..04`)** correspondientes al tramo inicial de cada suscripción semilla.
5. **1 propuesta de ajuste pendiente (`54000000-0000-4000-8000-000000000001`)** sobre la Suscripción 1 (Norte Solar): origen `REVISION_TRAMO_ANUAL`, de Tramo 2 (`65000` cts) a Tramo 3 (`110000` cts, diferencia `+45000` cts), volumen anual verificado `62000000` cts (620.000,00 €), `fuente_facturacion = 'Cuentas anuales verificadas 2025 (Registro Mercantil sintético)'`, `fecha_vigencia_aplicacion = '2027-01-01'`, `solicitado_por_usuario_id = lector@turbineh.com`, `estado = 'PENDIENTE'`.

---

## 4. Contratos REST (Hono) y validación (Zod)

Todas las rutas requieren autenticación (`authSession` → `401 UNAUTHORIZED` si falta sesión o expiró) y pasan obligatoriamente por `AuthorizationServiceProxy` (`NFR-45`). Formato de error estándar `{ error: { code, message, requestId, details? } }`.

### 4.1. Tabla de endpoints

#### A. Planes Tarifarios y Tramos Anuales (`/api/v1/plans`)

| Método | Ruta | Permiso | Rol mínimo | Comportamiento y códigos |
|---|---|---|---|---|
| `GET` | `/api/v1/plans` | `plans.read` | `LECTOR` | Lista planes con sus tramos anuales ordenados. Query: `vigente?` (`true\|false`), `q?`. Respuesta `200`. |
| `GET` | `/api/v1/plans/:id` | `plans.read` | `LECTOR` | Detalle de plan con todos sus tramos y recuento de suscripciones vivas. `200` / `404`. |
| `POST` | `/api/v1/plans` | `plans.manage` | `SUPERADMINISTRADOR` | Crea plan tarifario (opcionalmente con tramos iniciales atómicos). `201` / `400` / `403` / `409` (código duplicado) / `422` (tramos solapados). |
| `PATCH` | `/api/v1/plans/:id` | `plans.manage` | `SUPERADMINISTRADOR` | Actualiza plan con `version` obligatoria (`409` en colisión). No modifica suscripciones existentes (`NFR-33`, `RB-30`). `200` / `400` / `403` / `404` / `409`. |
| `POST` | `/api/v1/plans/:id/deprecate` | `plans.manage` | `SUPERADMINISTRADOR` | Descataloga plan (`vigente = 0`) con `version` y `motivo` (≥ 5 chars). Conserva suscripciones vigentes. `200` / `403` / `404` / `409` / `422` (ya descatalogado). |
| `POST` | `/api/v1/plans/:id/tiers` | `plans.manage` | `SUPERADMINISTRADOR` | Añade un `TramoAnual` al plan verificando no solapamiento con tramos activos existentes. `201` / `400` / `403` / `404` / `422`. |
| `PATCH` | `/api/v1/plans/:id/tiers/:tierId` | `plans.manage` | `SUPERADMINISTRADOR` | Actualiza umbrales, nombre, orden o tarifa de un tramo verificando no solapamiento. No altera suscripciones vigentes (`NFR-33`). `200` / `400` / `403` / `404` / `422`. |
| `POST` | `/api/v1/plans/:id/tiers/:tierId/deactivate` | `plans.manage` | `SUPERADMINISTRADOR` | Desactiva lógicamente el tramo (`activo = 0`, sin borrado físico) con `motivo`. `200` / `403` / `404` / `422`. |

#### B. Suscripciones y Prorrateo (`/api/v1/subscriptions`)

| Método | Ruta | Permiso | Rol mínimo y alcance | Comportamiento y códigos |
|---|---|---|---|---|
| `POST` | `/api/v1/subscriptions/proration-preview` | `subscriptions.read` | `LECTOR` *(sin efectos en BD)* | Calcula vista previa determinista del prorrateo con `IProrrateoStrategy` (`FR-52`, `NFR-36`, `RB-17`). `200` / `400`. |
| `GET` | `/api/v1/subscriptions/tier-reviews` | `subscriptions.read` | `LECTOR` *(cartera + delegaciones)* / `ADMIN`+ *(global)* | Lista suscripciones activas candidatas a revisión anual de tramo (`>= 365` días desde `ultima_revision_tramo_fecha ?? fecha_inicio`) o con propuestas pendientes (`FR-48`, `FR-89`). Paginado. `200`. |
| `GET` | `/api/v1/subscriptions` | `subscriptions.read` | `LECTOR` *(cartera + delegaciones)* / `ADMIN`+ *(global)* | Listado paginado en servidor (`page`, `pageSize`). Filtros: `clienteId?`, `planTarifarioId?`, `estado?`, `q?`, `reactivacionPendiente?` (`true`), `activacionFutura?` (`true`). Dispara sincronización perezosa idempotente de avisos `SUBSCRIPTION_REACTIVATION_DUE` en suscripciones pausadas vencidas visibles. `200`. |
| `POST` | `/api/v1/subscriptions` | `subscriptions.create` | `LECTOR` *(solo clientes en su cartera/delegación)* / `ADMIN`+ *(global)* | Crea suscripción + primer registro en `historico_tarifas` atómicamente. Valida plan vigente, estado de cliente (`FR-31`), `RB-04` si `activarInmediatamente=true`, activación futura (`FR-53`) y no duplicidad de plan vivo. `201` / `400` / `403` / `404` / `409` / `422`. |
| `GET` | `/api/v1/subscriptions/:id` | `subscriptions.read` | `LECTOR` *(cartera/delegación del cliente)* / `ADMIN`+ *(global)* | Ficha completa: suscripción, datos del cliente + `billingReadiness`, plan y tramo, prorrateo, `operacionesPermitidas`, `reactivacionPendienteRevision`, `historicoTarifas` y `propuestasAjuste`. `200` / `403` / `404`. |
| `PATCH` | `/api/v1/subscriptions/:id` | `subscriptions.update` | `LECTOR` *(cartera/delegación)* / `ADMIN`+ *(global)* | Edita condiciones (`condicionesPagoDias`, `condicionesPago`, `enlaceContrato`, `responsableUsuarioId`, y `fechaInicio`/`estrategiaProrrateo` solo si `PENDIENTE`, recalculando prorrateo). Requiere `version` (`409` en colisión). No edita `tarifaAcordadaCents` directamente (requiere `PropuestaAjuste`). `200` / `400` / `403` / `404` / `409` / `422`. |
| `POST` | `/api/v1/subscriptions/:id/activate` | `subscriptions.update` | `LECTOR` *(cartera/delegación)* / `ADMIN`+ *(global)* | Transición `PENDIENTE` → `ACTIVA` vía `SuscripcionState`. Valida `RB-04` y `FR-53` (`adelantarFechaInicio?`). Requiere `version`. `200` / `403` / `404` / `409` / `422`. |
| `POST` | `/api/v1/subscriptions/:id/pause` | `subscriptions.update` | `LECTOR` *(cartera/delegación)* / `ADMIN`+ *(global)* | Transición `ACTIVA` → `SUSPENDIDA` (`FR-54`). Requiere `version`, `motivo`, `fechaPausaInicio` y `fechaReactivacionPrevista` (> inicio). `200` / `400` / `403` / `404` / `409` / `422`. |
| `POST` | `/api/v1/subscriptions/:id/resume` | `subscriptions.update` | `LECTOR` *(cartera/delegación)* / `ADMIN`+ *(global)* | Transición explícita `SUSPENDIDA` → `ACTIVA` (`FR-54`). Revalida `RB-04`. Requiere `version` y `motivo?`. `200` / `403` / `404` / `409` / `422`. |
| `POST` | `/api/v1/subscriptions/:id/cancel` | `subscriptions.update` | `LECTOR` *(cartera/delegación)* / `ADMIN`+ *(global)* | Transición `PENDIENTE\|ACTIVA\|SUSPENDIDA` → `CANCELADA` (`FR-12`, `RB-06`, `RB-18`, `Q-02`). Requiere `version`, `motivo` (≥ 5 chars) y `fechaBajaEfectiva`. `200` / `400` / `403` / `404` / `409` / `422`. |
| `POST` | `/api/v1/subscriptions/:id/finalize` | `subscriptions.update_all` | `ADMINISTRADOR` | Transición `ACTIVA\|SUSPENDIDA` → `FINALIZADA`. Requiere `version`, `motivo` (≥ 5 chars) y `fechaFin`. `200` / `400` / `403` / `404` / `409` / `422`. |
| `POST` | `/api/v1/subscriptions/:id/evaluate-tier` | `subscriptions.read` | `LECTOR` *(cartera/delegación)* / `ADMIN`+ *(global)* | Simula qué `TramoAnual` activo del plan corresponde a `volumenFacturacionAnualCents` y calcula la diferencia frente a `tarifaAcordadaCents` sin modificar BD (`FR-48`, `FR-89`). `200` / `400` / `403` / `404` / `422`. |

#### C. Propuestas de Ajuste y Revisión Anual (`/api/v1/price-proposals` y `/api/v1/subscriptions/:id/price-proposals`)

| Método | Ruta | Permiso | Rol mínimo y alcance | Comportamiento y códigos |
|---|---|---|---|---|
| `GET` | `/api/v1/price-proposals` | `subscriptions.read` | `LECTOR` *(solo de su cartera/delegación)* / `ADMIN`+ *(global)* | Listado paginado de propuestas de ajuste. Filtros: `estado?`, `origen?`, `suscripcionId?`, `clienteId?`, `soloRetroactivas?`. `200`. |
| `POST` | `/api/v1/subscriptions/:id/price-proposals` | `subscriptions.proposals.create` | `LECTOR` *(cartera/delegación)* / `ADMIN`+ *(global)* | Crea `PropuestaAjuste` en estado `PENDIENTE` (revisión de tramo o ajuste manual). No modifica tarifa hasta aprobación (`A-11`, `RB-16`). `201` / `400` / `403` / `404` / `422`. |
| `POST` | `/api/v1/price-proposals/:id/approve` | `subscriptions.proposals.approve` | `ADMINISTRADOR` | Aprueba la propuesta atómicamente: actualiza `propuestas_ajuste`, cierra el `HistoricoTarifa` previo, inserta el nuevo `HistoricoTarifa` y actualiza `suscripciones`. Aplica bloqueo anti-autoaprobación `RB-07` (`403`) y confirmación explícita si es retroactiva `RB-33` (`422`). `200` / `400` / `403` / `404` / `422`. |
| `POST` | `/api/v1/price-proposals/:id/reject` | `subscriptions.proposals.approve` | `ADMINISTRADOR` | Rechaza una propuesta `PENDIENTE` con `comentariosEvaluacion` obligatorios (≥ 5 chars). No altera tarifa ni histórico. `200` / `400` / `403` / `404` / `422`. |

> **Regla sobre seguridad de recursos fuera de cartera:** igual que en `SLICE-03`, cuando un `LECTOR` intenta acceder o mutar una suscripción o propuesta cuyo cliente no existe → `404 Not Found`; si el cliente existe pero está fuera de su cartera/delegación vigente → `403 Forbidden` con `OUT_OF_SCOPE_MESSAGE` y registro `AUTHZ_DENIED` en `registros_auditoria`.

### 4.2. Esquemas Zod compartidos (`src/shared/schemas/`)

Crear dos archivos de esquemas Zod reutilizados entre Hono (validación en servidor) y React (validación de formularios y tipado del cliente HTTP), con **mensajes de error claros en español**:

1. **`src/shared/schemas/plans.ts`:**
   - `PeriodicidadBaseSchema = z.enum(['MENSUAL', 'TRIMESTRAL', 'ANUAL'])`
   - `CurrencyCodeSchema`: cadena de 3 letras ISO-4217 en mayúsculas (`/^[A-Z]{3}$/`, normalizada a mayúsculas).
   - `CentsNonNegativeSchema`: `z.number({ error: 'El importe debe ser un número.' }).int('El importe en céntimos debe ser un entero.').min(0, 'El importe no puede ser negativo.').max(999_999_999_999, 'El importe excede el máximo permitido.')`.
   - `CreateTierInputSchema`:
     - `nombre`: `string().trim().min(2).max(100)`
     - `umbralMinimoCents`: `CentsNonNegativeSchema`
     - `umbralMaximoCents`: `CentsNonNegativeSchema.nullable().default(null)`
     - `tarifaAplicableCents`: `CentsNonNegativeSchema`
     - `orden`: `z.number().int().min(1).max(100).optional()`
     - `.refine()` exigiendo que si `umbralMaximoCents !== null`, `umbralMaximoCents > umbralMinimoCents` («El umbral máximo debe ser estrictamente superior al umbral mínimo.»).
   - `UpdateTierRequestSchema`: campos editables del tramo (`nombre`, `umbralMinimoCents`, `umbralMaximoCents`, `tarifaAplicableCents`, `orden`).
   - `DeactivateTierRequestSchema`: `{ motivo: z.string().trim().min(5, 'Indique un motivo de al menos 5 caracteres.').max(500) }`.
   - `CreatePlanRequestSchema`:
     - `codigo`: `z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9_-]+$/, 'El código solo puede contener letras, números, guiones y guiones bajos.').transform((v) => v.toUpperCase())`
     - `nombre`: `z.string().trim().min(2).max(120)`
     - `descripcion`: `z.string().trim().max(500).nullable().optional()`
     - `periodicidadBase`: `PeriodicidadBaseSchema.default('MENSUAL')`
     - `tarifaEstandarCents`: `CentsNonNegativeSchema`
     - `divisa`: `CurrencyCodeSchema.default('EUR')`
     - `tramos`: `z.array(CreateTierInputSchema).max(20).optional()`
   - `UpdatePlanRequestSchema`: `nombre`, `descripcion`, `periodicidadBase`, `tarifaEstandarCents`, `divisa`, `version: z.number().int().min(1)`.
   - `DeprecatePlanRequestSchema`: `{ version: z.number().int().min(1), motivo: z.string().trim().min(5).max(500) }`.
   - `PlansListQuerySchema`: `{ vigente?: 'true' | 'false', q?: string }`.
   - Tipos de respuesta: `TramoAnualPublic`, `PlanTarifarioPublic` (incluye `tramos: TramoAnualPublic[]` y `suscripcionesVivasCount: number`).

2. **`src/shared/schemas/subscriptions.ts`:**
   - `EstadoSuscripcionSchema = z.enum(['PENDIENTE', 'ACTIVA', 'SUSPENDIDA', 'CANCELADA', 'FINALIZADA'])`
   - `EstrategiaProrrateoSchema = z.enum(['DIAS_REALES', 'SIN_PRORRATEO'])`
   - `OrigenPropuestaSchema = z.enum(['REVISION_TRAMO_ANUAL', 'AJUSTE_MANUAL'])`
   - `EstadoPropuestaSchema = z.enum(['PENDIENTE', 'APROBADA', 'RECHAZADA'])`
   - `BusinessDateSchema`: `z.string().refine((v) => { try { parseBusinessDate(v); return true; } catch { return false; } }, 'La fecha debe tener formato YYYY-MM-DD y existir en el calendario.')`
   - `HttpUrlNullableSchema`: acepta `null`, `''` (transformado a `null`) o URL `http://` / `https://` válida de hasta 500 caracteres («El enlace al contrato debe ser una URL http:// o https:// válida.»).
   - `ProrationPreviewRequestSchema`: `{ tarifaMensualCents: CentsNonNegativeSchema, fechaInicio: BusinessDateSchema, divisa: CurrencyCodeSchema.default('EUR'), estrategia: EstrategiaProrrateoSchema.default('DIAS_REALES') }`.
   - `CreateSubscriptionRequestSchema`:
     - `clienteId`: `z.string().uuid('El identificador de cliente no es válido.')`
     - `planTarifarioId`: `z.string().uuid('El identificador de plan tarifario no es válido.')`
     - `tramoAnualId`: `z.string().uuid().nullable().optional()`
     - `responsableUsuarioId`: `z.string().uuid().nullable().optional()`
     - `fechaInicio`: `BusinessDateSchema`
     - `tarifaAcordadaCents`: `CentsNonNegativeSchema.optional()` *(si se omite, se deriva del tramo seleccionado o de `plan.tarifaEstandarCents`)*
     - `divisa`: `CurrencyCodeSchema.optional()` *(si se omite, se deriva de `datos_fiscales.divisa` del cliente o `plan.divisa`)*
     - `condicionesPagoDias`: `z.number().int().min(0).max(180).nullable().optional()`
     - `condicionesPago`: `z.string().trim().max(500).nullable().optional()`
     - `enlaceContrato`: `HttpUrlNullableSchema.optional()`
     - `estrategiaProrrateo`: `EstrategiaProrrateoSchema.default('DIAS_REALES')`
     - `activarInmediatamente`: `z.boolean().default(false)`
   - `UpdateSubscriptionRequestSchema`:
     - `version`: `z.number().int().min(1)`
     - `fechaInicio?`: `BusinessDateSchema` *(solo aceptado en `PENDIENTE`; en otro estado → `422`)*
     - `estrategiaProrrateo?`: `EstrategiaProrrateoSchema` *(solo aceptado en `PENDIENTE`)*
     - `responsableUsuarioId?`: `z.string().uuid().nullable()`
     - `condicionesPagoDias?`: `z.number().int().min(0).max(180).nullable()`
     - `condicionesPago?`: `z.string().trim().max(500).nullable()`
     - `enlaceContrato?`: `HttpUrlNullableSchema`
   - `ActivateSubscriptionRequestSchema`: `{ version: z.number().int().min(1), adelantarFechaInicio: z.boolean().default(false), motivo: z.string().trim().max(500).optional() }`.
   - `PauseSubscriptionRequestSchema`: `{ version: z.number().int().min(1), fechaPausaInicio: BusinessDateSchema, fechaReactivacionPrevista: BusinessDateSchema, motivo: z.string().trim().min(5, 'Indique un motivo de pausa de al menos 5 caracteres.').max(500) }` con `.refine()` comprobando `fechaReactivacionPrevista > fechaPausaInicio` («La fecha prevista de reactivación debe ser posterior a la fecha de inicio de la pausa.»).
   - `ResumeSubscriptionRequestSchema`: `{ version: z.number().int().min(1), motivo: z.string().trim().max(500).optional() }`.
   - `CancelSubscriptionRequestSchema`: `{ version: z.number().int().min(1), fechaBajaEfectiva: BusinessDateSchema, motivo: z.string().trim().min(5, 'Indique un motivo de baja de al menos 5 caracteres.').max(500) }`.
   - `FinalizeSubscriptionRequestSchema`: `{ version: z.number().int().min(1), fechaFin: BusinessDateSchema, motivo: z.string().trim().min(5, 'Indique un motivo de finalización de al menos 5 caracteres.').max(500) }`.
   - `EvaluateTierRequestSchema`: `{ volumenFacturacionAnualCents: CentsNonNegativeSchema }`.
   - `CreatePriceProposalRequestSchema`:
     - `origen`: `OrigenPropuestaSchema`
     - `tramoPropuestoId`: `z.string().uuid().nullable().optional()`
     - `importePropuestoCents`: `CentsNonNegativeSchema`
     - `fechaVigenciaAplicacion`: `BusinessDateSchema`
     - `volumenFacturacionAnualCents`: `CentsNonNegativeSchema.nullable().optional()`
     - `fuenteFacturacion`: `z.string().trim().max(500).nullable().optional()`
     - `motivo`: `z.string().trim().min(5, 'Indique un motivo de al menos 5 caracteres.').max(500)`
     - `.superRefine()`: si `origen === 'REVISION_TRAMO_ANUAL'`, exige `volumenFacturacionAnualCents !== null && volumenFacturacionAnualCents !== undefined` y `fuenteFacturacion` con ≥ 5 caracteres (`FR-89`).
   - `ApprovePriceProposalRequestSchema`: `{ comentariosEvaluacion: z.string().trim().max(500).optional(), confirmarRegularizacionManual: z.boolean().default(false) }`.
   - `RejectPriceProposalRequestSchema`: `{ comentariosEvaluacion: z.string().trim().min(5, 'Indique el motivo del rechazo (mínimo 5 caracteres).').max(500) }`.
   - `SubscriptionsListQuerySchema` (extiende `PaginationQuerySchema`): `clienteId?`, `planTarifarioId?`, `estado?`, `q?`, `reactivacionPendiente?: 'true' | 'false'`, `activacionFutura?: 'true' | 'false'`.
   - `PriceProposalsListQuerySchema` (extiende `PaginationQuerySchema`): `estado?`, `origen?`, `suscripcionId?`, `clienteId?`, `soloRetroactivas?: 'true' | 'false'`.
   - `TierReviewsListQuerySchema` (extiende `PaginationQuerySchema`): `soloElegibles?: 'true' | 'false'` (default `'true'`).

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Archivos exactos a crear y modificar

| Capa | Archivo | Responsabilidad |
|---|---|---|
| **Dominio** | `src/domain/subscriptions/prorrateo-strategy.ts` | Patrón **Strategy**: `IProrrateoStrategy`, `ProrrateoDiasRealesStrategy`, `SinProrrateoStrategy`, `ProrrateoStrategyRegistry`. |
| **Dominio** | `src/domain/subscriptions/tier-rules.ts` | Validación de rangos/no solapamiento de `TramoAnual`, `comprobarTramo(tramo, volumenCents)` y `resolverTramoPorVolumen(tramos, volumenCents)`. |
| **Dominio** | `src/domain/subscriptions/suscripcion-state.ts` | Patrón **State**: interfaz `ISuscripcionState`, las 5 clases concretas (`PendienteSuscripcionState`, `ActivaSuscripcionState`, `SuspendidaSuscripcionState`, `CanceladaSuscripcionState`, `FinalizadaSuscripcionState`) y factoría `createSuscripcionState(estado)`. |
| **Dominio** | `src/domain/subscriptions/suscripcion.ts` | Entidad de dominio `Suscripcion` que encapsula su `ISuscripcionState` y expone `activar()`, `pausar()`, `reanudar()`, `cancelar()`, `finalizar()`, `esElegibleParaFacturacionRecurrente()`, `tieneReactivacionPendiente()` y `operacionesPermitidas()`. |
| **Dominio** | `src/domain/subscriptions/proposal-rules.ts` | Reglas deterministas de `PropuestaAjuste`: cálculo de diferencia, detección de retroactividad (`RB-33`), evaluación de umbral anti-autoaprobación (`RB-07`), elegibilidad de revisión anual (`>= 365` días, `FR-48`) y cálculo de fechas de cierre de `HistoricoTarifa`. |
| **Dominio (mod.)** | `src/domain/security/roles.ts` | Añadir los 9 permisos del Módulo 3 en `PERMISOS` respetando la jerarquía inclusiva (`RB-01`). |
| **Dominio (mod.)** | `src/domain/security/audit-actions.ts` | Añadir `AUDIT_ENTITIES` y `AUDIT_ACTIONS` del Módulo 3. |
| **Aplicación** | `src/application/subscriptions/ports.ts` | Interfaces de repositorio (`IPlanRepository`, `ISubscriptionRepository`, `IPriceProposalRepository`). |
| **Aplicación** | `src/application/subscriptions/plan-service.ts` | `PlanManagementService` (`IPlanManagementService`): CRUD de planes, descatalogación y gestión de tramos anuales con auditoría. |
| **Aplicación** | `src/application/subscriptions/subscription-service.ts` | `SubscriptionManagementService` (`ISubscriptionManagementService`): alta con prorrateo, edición, transiciones vía `Suscripcion` (`State`), sincronización perezosa de avisos de reactivación (`FR-54`), campaña de revisión anual y evaluación de tramo. |
| **Aplicación** | `src/application/subscriptions/proposal-service.ts` | `PriceProposalService` (`IPriceProposalService`): creación, listado, aprobación atómica (con `HistoricoTarifa` + `RB-07` + `RB-33`) y rechazo de `PropuestaAjuste`. |
| **Aplicación (mod.)** | `src/application/security/authorization-proxy.ts` | Añadir todos los métodos de planes, suscripciones y propuestas a `AuthorizationServiceProxy` verificando rol, cartera y delegaciones vigentes. |
| **Infraestructura** | `src/infrastructure/db/schema/subscriptions.ts` | Esquema Drizzle 1:1 con migración `0005`. |
| **Infraestructura (mod.)** | `src/infrastructure/db/schema/index.ts` | Exportar `./subscriptions`. |
| **Infraestructura** | `src/infrastructure/db/repositories/plan-repository.ts` | Repositorio D1 de `planes_tarifarios` y `tramos_anuales`. |
| **Infraestructura** | `src/infrastructure/db/repositories/subscription-repository.ts` | Repositorio D1 de `suscripciones` e `historico_tarifas` usando `clientScopeCondition()` y transacciones atómicas `db.batch()`. |
| **Infraestructura** | `src/infrastructure/db/repositories/proposal-repository.ts` | Repositorio D1 de `propuestas_ajuste` y aplicación atómica de aprobación (`propuestas_ajuste` + `historico_tarifas` + `suscripciones`). |
| **Worker** | `src/worker/routes/plans.ts` | Rutas `/api/v1/plans/*`. |
| **Worker** | `src/worker/routes/subscriptions.ts` | Rutas `/api/v1/subscriptions/*`. |
| **Worker** | `src/worker/routes/price-proposals.ts` | Rutas `/api/v1/price-proposals/*`. |
| **Worker (mod.)** | `src/worker/composition.ts` y `src/worker/app.ts` | Conectar repositorios, servicios en `AuthorizationServiceProxy` y montar las 3 nuevas rutas en Hono. |
| **Compartido** | `src/shared/schemas/plans.ts` y `src/shared/schemas/subscriptions.ts` | Esquemas Zod y DTOs tipados. |

### 5.2. Patrón GoF #1 — Strategy (`IProrrateoStrategy`)

```ts
export interface ProrrateoInput {
  tarifaMensualCents: Cents;
  fechaInicio: BusinessDate;
  divisa: string;
}

export interface ProrrateoResult {
  estrategia: 'DIAS_REALES' | 'SIN_PRORRATEO';
  aplicaProrrateo: boolean;
  importeProrrateadoCents: Cents;
  tarifaMensualCents: Cents;
  divisa: string;
  fechaInicio: BusinessDate;
  fechaFinPeriodoInicial: BusinessDate;
  fechaInicioCicloOrdinario: BusinessDate;
  diasFacturados: number;
  diasTotalesMes: number;
  esUltimoDiaMes: boolean;
  formulaLegible: string;
  desglose: string;
}

export interface IProrrateoStrategy {
  readonly codigo: 'DIAS_REALES' | 'SIN_PRORRATEO';
  readonly nombre: string;
  calcular(input: ProrrateoInput): ProrrateoResult;
}
```

#### Reglas matemáticas exactas de `ProrrateoDiasRealesStrategy` (`FR-06`, `FR-52`, `RB-17`, `NFR-36`, `Q-01`)
1. Descomponer `fechaInicio` (`YYYY-MM-DD`) en `(year, month, day)` usando `parseBusinessDate()` y calcular `diasTotalesMes = daysInMonth(year, month)` (respeta automáticamente febrero de 28 días y bisiestos de 29 días como `2028-02-29`).
2. `fechaFinPeriodoInicial`: `${year}-${pad2(month)}-${pad2(diasTotalesMes)}`.
3. **Caso A — Alta el día 1 (`day === 1`):**
   - `aplicaProrrateo = false`
   - `diasFacturados = diasTotalesMes`
   - `esUltimoDiaMes = false`
   - `importeProrrateadoCents = tarifaMensualCents`
   - `fechaInicioCicloOrdinario = fechaInicio` (el ciclo ordinario comienza ese mismo día 1)
   - `formulaLegible`: `Sin prorrateo: alta el día 1 (${diasTotalesMes}/${diasTotalesMes} días) = ${formatMoney(tarifaMensualCents, divisa)}`
4. **Caso B — Alta entre el día 2 y el último día del mes (`2 <= day <= diasTotalesMes`):**
   - `aplicaProrrateo = true`
   - `diasFacturados = diasTotalesMes - day + 1`
   - `esUltimoDiaMes = day === diasTotalesMes` *(si es el último día del mes, `diasFacturados === 1`, cumpliendo `RB-17`)*
   - `importeProrrateadoCents = multiplyCentsByRatio(tarifaMensualCents, diasFacturados, diasTotalesMes)` *(aritmética entera `BigInt` con redondeo *half-away-from-zero*, CERO floats)*
   - `fechaInicioCicloOrdinario`: día 1 del mes siguiente (`month === 12 ? ${year + 1}-01-01 : ${year}-${pad2(month + 1)}-01`)
   - `formulaLegible`: `${formatMoney(tarifaMensualCents, divisa)} × (${diasFacturados} / ${diasTotalesMes} días) = ${formatMoney(importeProrrateadoCents, divisa)}`
   - `desglose`: incluye fecha de alta, fecha fin del periodo inicial, días facturados (mencionando explícitamente si corresponde al último día del mes) y fecha de inicio del ciclo ordinario completo.
5. **`SinProrrateoStrategy`:** factura siempre `tarifaMensualCents` completos (`aplicaProrrateo = false`, `diasFacturados = diasTotalesMes`, `fechaInicioCicloOrdinario` el día 1 del mes siguiente si `day > 1`, o el propio `fechaInicio` si `day === 1`).
6. **`ProrrateoStrategyRegistry`:** permite obtener la estrategia por código (`get(codigo)`) y registrar nuevas estrategias sin modificar los servicios de aplicación (Principio Abierto/Cerrado).

> **Convención de tarifas en planes con `periodicidadBase`:** todas las tarifas (`PlanTarifario.tarifaEstandarCents`, `TramoAnual.tarifaAplicableCents`, `Suscripcion.tarifaAcordadaCents`) se expresan en **cuota mensual en céntimos enteros**, por lo que `IProrrateoStrategy` recibe directamente `tarifaAcordadaCents` sin ambigüedades de conversión.

### 5.3. Patrón GoF #2 — State (`ISuscripcionState` y `Suscripcion`)

```ts
export type SuscripcionAccion = 'activar' | 'pausar' | 'reanudar' | 'cancelar' | 'finalizar' | 'editar_condiciones' | 'proponer_ajuste';

export interface ISuscripcionState {
  readonly codigo: EstadoSuscripcion;
  activar(suscripcion: Suscripcion, ctx: ActivarContext): SuscripcionTransitionOutcome;
  pausar(suscripcion: Suscripcion, ctx: PausarContext): SuscripcionTransitionOutcome;
  reanudar(suscripcion: Suscripcion, ctx: ReanudarContext): SuscripcionTransitionOutcome;
  cancelar(suscripcion: Suscripcion, ctx: CancelarContext): SuscripcionTransitionOutcome;
  finalizar(suscripcion: Suscripcion, ctx: FinalizarContext): SuscripcionTransitionOutcome;
  puedeEditarCondiciones(): boolean;
  puedeEditarFechaInicio(): boolean;
  puedeRecibirPropuestaAjuste(): boolean;
  esElegibleParaFacturacionRecurrente(suscripcion: Suscripcion, fechaContable: BusinessDate): boolean;
  operacionesPermitidas(): SuscripcionAccion[];
}
```

#### Matriz completa de comportamiento por estado

| Estado (`ISuscripcionState`) | `activar` | `pausar` | `reanudar` | `cancelar` | `finalizar` | `editarCondiciones` | `editarFechaInicio` | `proponerAjuste` | `elegibleFacturacion(fecha)` |
|---|---|---|---|---|---|---|---|---|---|
| **`PendienteSuscripcionState`** | → `ACTIVA` *(exige cliente `ACTIVO` + `RB-04`; si `fechaInicio > today` y `!adelantarFechaInicio` → `422 FR-53`; si `adelantarFechaInicio` → fija `fechaInicio = today` y recalcula prorrateo)* | `422` | `422` | → `CANCELADA` *(motivo ≥ 5)* | `422` | Sí | Sí *(recalcula prorrateo)* | Sí | `false` *(carencia/futuro `FR-53`)* |
| **`ActivaSuscripcionState`** | `422` | → `SUSPENDIDA` *(motivo ≥ 5, `fechaPausaInicio >= fechaInicio`, `fechaReactivacionPrevista > fechaPausaInicio`)* | `422` | → `CANCELADA` *(motivo ≥ 5, `fechaBajaEfectiva >= fechaInicio`, `conservaRecobroPendiente = true`)* | → `FINALIZADA` *(motivo ≥ 5, `fechaFin >= fechaInicio`, requiere Admin+)* | Sí | No (`422`) | Sí | `fechaContable >= fechaInicio` |
| **`SuspendidaSuscripcionState`** | `422` | `422` | → `ACTIVA` *(explícita, nunca automática; revalida cliente `ACTIVO` + `RB-04`; limpia fechas de pausa)* | → `CANCELADA` *(motivo ≥ 5, `fechaBajaEfectiva >= fechaInicio`, `conservaRecobroPendiente = true`)* | → `FINALIZADA` *(motivo ≥ 5, `fechaFin >= fechaInicio`, requiere Admin+)* | Sí | No (`422`) | Sí | `false` *(aunque `fechaReactivacionPrevista <= fechaContable`, `FR-54`)* |
| **`CanceladaSuscripcionState`** | `422` | `422` | `422` | `422` | `422` | No (`422`) | No (`422`) | No (`422`) | `false` |
| **`FinalizadaSuscripcionState`** | `422` | `422` | `422` | `422` | `422` | No (`422`) | No (`422`) | No (`422`) | `false` |

> **Comprobación de pausa vencida (`FR-54`):** `suscripcion.tieneReactivacionPendiente(today)` devuelve `true` si y solo si `estado === 'SUSPENDIDA' && fechaReactivacionPrevista !== null && compareBusinessDates(fechaReactivacionPrevista, today) <= 0`. Al detectarse en consulta con `avisoReactivacionEmitidoEn === null`, el servicio marca `aviso_reactivacion_emitido_en = nowUtcIso()` y publica `SUBSCRIPTION_REACTIVATION_DUE` en `DomainEventBus`, **sin** cambiar el estado a `ACTIVA`.

### 5.4. Reglas deterministas de Tramos, Histórico y Propuestas de Ajuste

1. **Validación de `TramoAnual` (`src/domain/subscriptions/tier-rules.ts`):**
   - `comprobarTramo(tramo, volumenCents)`: `volumenCents >= tramo.umbralMinimoCents && (tramo.umbralMaximoCents === null || volumenCents <= tramo.umbralMaximoCents)`.
   - `assertNoTierOverlap(candidate, existingActiveTiers)`: compara cada tramo activo existente (excluyendo el propio `id` en edición). Dos intervalos `[aMin, aMax]` y `[bMin, bMax]` (con `null` = `+∞`) se solapan si `(aMax === null || bMin <= aMax) && (bMax === null || aMin <= bMax)`. Si existe solapamiento → `UnprocessableEntityError (422)` con `details: { rule: 'TRAMO_OVERLAP', conflictingTierId }`.
   - `resolverTramoPorVolumen(activeTiers, volumenCents)`: devuelve el único tramo activo que satisface `comprobarTramo` o `null` si ningún tramo cubre ese volumen.

2. **Reglas de `PropuestaAjuste` (`src/domain/subscriptions/proposal-rules.ts`):**
   - **Diferencia:** `diferenciaCents = subtractCents(importePropuestoCents, importeAnteriorCents)`. Si `diferenciaCents === 0` y `tramoPropuestoId === tramoActualId` → `422` («La propuesta no introduce ningún cambio de tarifa ni de tramo.»).
   - **Retroactividad (`FR-89`, `RB-33`):** `esRetroactiva = compareBusinessDates(fechaVigenciaAplicacion, today) < 0`. Si es `true`, `requiereRegularizacion = true`. Al aprobar, si `requiereRegularizacion && !confirmarRegularizacionManual` → `422` (`rule: 'RB-33'`, «Las correcciones retroactivas requieren confirmación explícita de regularización manual y nunca generan facturas retroactivas automáticas.») y se exige `comentariosEvaluacion` ≥ 5 caracteres explicando la regularización.
   - **Umbral de anti-autoaprobación (`RB-07`, `RB-16`):**
     - Constantes deterministas exportadas en `src/domain/subscriptions/proposal-rules.ts`:
       - `UMBRAL_AUTOAPROBACION_CENTS = cents(50_000)` *(500,00 € de diferencia absoluta mensual)*
       - `UMBRAL_AUTOAPROBACION_BPS = basisPoints(1_000)` *(10,00 % de variación respecto a la tarifa anterior, usando `applyBasisPoints(importeAnteriorCents, UMBRAL_AUTOAPROBACION_BPS)`)*
     - `requiresIndependentApprover(propuesta)`: devuelve `true` si:
       1. `Math.abs(propuesta.diferenciaCents) > UMBRAL_AUTOAPROBACION_CENTS`, **o**
       2. `propuesta.importeAnteriorCents > 0 && Math.abs(propuesta.diferenciaCents) >= applyBasisPoints(propuesta.importeAnteriorCents, UMBRAL_AUTOAPROBACION_BPS)`, **o**
       3. `propuesta.esRetroactiva === true`.
     - Si `requiresIndependentApprover(propuesta) && propuesta.solicitadoPorUsuarioId === actor.id` → `ForbiddenError (403)` con `details: { rule: 'RB-07' }` y auditoría `AUTHZ_DENIED` («No puede aprobar su propia propuesta de ajuste porque supera el umbral configurado o tiene carácter retroactivo (RB-07). Debe aprobarla otro Administrador.»).
   - **Elegibilidad de campaña de revisión anual (`FR-48`):** una suscripción `ACTIVA` cuyo plan tiene al menos un tramo anual activo es elegible si `diffDaysBusinessDate(ultimaRevisionTramoFecha ?? fechaInicio, today) >= 365`.
   - **Cierre de `HistoricoTarifa` al aprobar:**
     - Sea `vigenteAnterior` el registro de `historico_tarifas` con `fecha_fin_vigencia IS NULL`.
     - `fechaFinAnterior = compareBusinessDates(fechaVigenciaAplicacion, vigenteAnterior.fechaInicioVigencia) > 0 ? addDaysBusinessDate(fechaVigenciaAplicacion, -1) : vigenteAnterior.fechaInicioVigencia`.
     - Se actualiza `vigenteAnterior.fecha_fin_vigencia = fechaFinAnterior` y se inserta el nuevo registro con `fecha_inicio_vigencia = fechaVigenciaAplicacion`, `fecha_fin_vigencia = NULL`, `propuesta_ajuste_id = propuesta.id`.
     - Si la propuesta es `REVISION_TRAMO_ANUAL`, se actualiza también `suscripciones.ultima_revision_tramo_fecha = today`.
     - Si la suscripción está en `PENDIENTE`, se recalcula su prorrateo inicial con la nueva tarifa; si está en `ACTIVA` o `SUSPENDIDA`, su `prorrateo_inicial_cents` original permanece intacto (`NFR-33`).

### 5.5. Permisos RBAC y Acciones de Auditoría

#### Permisos en `src/domain/security/roles.ts`
- **`RolLector` (nivel 1):** añade `plans.read`, `subscriptions.read`, `subscriptions.create`, `subscriptions.update`, `subscriptions.proposals.create`.
- **`RolAdministrador` (nivel 2, hereda Lector):** añade `subscriptions.read_all`, `subscriptions.update_all`, `subscriptions.proposals.approve`.
- **`RolSuperadministrador` (nivel 3, hereda Administrador):** añade `plans.manage`.

#### Entidades y Acciones en `src/domain/security/audit-actions.ts`
- Entidades: `PLAN_TARIFARIO: 'PlanTarifario'`, `TRAMO_ANUAL: 'TramoAnual'`, `SUSCRIPCION: 'Suscripcion'`, `HISTORICO_TARIFA: 'HistoricoTarifa'`, `PROPUESTA_AJUSTE: 'PropuestaAjuste'`.
- Acciones: `PLAN_CREATED`, `PLAN_UPDATED`, `PLAN_DEPRECATED`, `TIER_CREATED`, `TIER_UPDATED`, `TIER_DEACTIVATED`, `SUBSCRIPTION_CREATED`, `SUBSCRIPTION_UPDATED`, `SUBSCRIPTION_ACTIVATED`, `SUBSCRIPTION_PAUSED`, `SUBSCRIPTION_RESUMED`, `SUBSCRIPTION_CANCELLED`, `SUBSCRIPTION_FINALIZED`, `SUBSCRIPTION_REACTIVATION_DUE`, `SUBSCRIPTION_PROPOSAL_CREATED`, `SUBSCRIPTION_PROPOSAL_APPROVED`, `SUBSCRIPTION_PROPOSAL_REJECTED`.

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Navegación y rutas de React Router
1. Activar en `src/client/components/Layout.tsx` el ítem **Suscripciones** → `to: '/suscripciones'`, `permission: 'subscriptions.read'`.
2. Registrar en `src/client/App.tsx` (carga `lazy` igual que Clientes):
   - `/suscripciones` (`RequirePermission permission="subscriptions.read"`) → `SubscriptionsPage`
   - `/suscripciones/nueva` (`RequirePermission permission="subscriptions.create"`) → `SubscriptionFormPage`
   - `/suscripciones/planes` (`RequirePermission permission="plans.read"`) → `PlansPage`
   - `/suscripciones/propuestas` (`RequirePermission permission="subscriptions.read"`) → `PriceProposalsPage`
   - `/suscripciones/:id` (`RequirePermission permission="subscriptions.read"`) → `SubscriptionDetailPage`
3. Integrar una tarjeta **Suscripciones** en `src/client/features/clients/ClientDetailPage.tsx` listando las suscripciones del cliente (badge de estado, plan, tarifa, enlace directo a `/suscripciones/:id`) y botón «Nueva suscripción» hacia `/suscripciones/nueva?clienteId=<id>` (visible con `subscriptions.create` cuando el cliente está `ACTIVO` o `PENDIENTE_VALIDACION`), cumpliendo `NFR-28`.

### 6.2. Vistas, flujos y diferenciación por rol

| Vista | Funcionalidades principales | Visibilidad / permisos por rol |
|---|---|---|
| **`SubscriptionsPage`** (`/suscripciones`) | Cabecera con navegación rápida a **Planes y Tramos** y **Revisiones y Propuestas** + botón **Nueva suscripción**. Filtros en servidor: texto (cliente/plan), estado (`PENDIENTE`, `ACTIVA`, `SUSPENDIDA`, `CANCELADA`, `FINALIZADA`), plan, toggle «Reactivación vencida (`FR-54`)» y «Activación futura (`FR-53`)». Banner destacado si hay suscripciones pausadas con fecha prevista de reactivación alcanzada. Tabla responsive (tarjetas en móvil) paginada en servidor. | `LECTOR`: solo suscripciones de su cartera y delegaciones vigentes (con chip «Delegada» si procede). `ADMIN`/`SUPERADMIN`: todas las suscripciones. |
| **`SubscriptionFormPage`** (`/suscripciones/nueva`) | Formulario con **autoguardado de borrador** (`useFormDraft` en `localStorage`, `FR-40`). Soporta `?clienteId=...`. Muestra el checklist de preparación del cliente (`RB-04`). Al elegir plan, carga sus tramos activos y permite seleccionar tramo (autorrellenando tarifa) o tarifa acordada. **Panel interactivo de Vista Previa de Prorrateo (`FR-52`, `NFR-36`):** llama a `POST /api/v1/subscriptions/proration-preview` al cambiar fecha/tarifa/divisa/estrategia y muestra claramente: importe prorrateado, fórmula exacta (`650,00 € × (16 / 30 días) = 346,67 €`), días facturados, aviso especial si es último día del mes (`RB-17`) y fecha de inicio del ciclo ordinario. Si `fechaInicio > hoy` o cliente `PENDIENTE_VALIDACION`, deshabilita «Activar inmediatamente» con explicación clara (`FR-53`). | `LECTOR`+: puede crear solo sobre clientes de su cartera/delegación. Si hay errores de validación `400`/`422`, muestra mensajes por campo sin borrar ningún dato introducido (`NFR-49`). |
| **`SubscriptionDetailPage`** (`/suscripciones/:id`) | Cabecera con estado (`Badge`), tarifa acordada, plan/tramo y botones contextuales derivados estrictamente de `operacionesPermitidas`: **Activar** (con opción de adelantar fecha si futura), **Pausar** (modal con motivo + fecha inicio + fecha reactivación prevista), **Reanudar** (explícita, con banner de alerta si `reactivacionPendienteRevision = true`), **Cancelar** (modal con **confirmación explícita irreversible** y advertencia visible de que el recobro pendiente se mantiene `RB-06`/`RB-18`), **Finalizar** (modal irreversible, solo `ADMIN`+). Sección editable de condiciones de pago / enlace contrato / responsable con detección de colisión `409 Conflict` (`FR-74`). Tarjeta de **Prorrateo inicial**, **Histórico de tarifas** (orden cronológico inverso, solo lectura) y **Revisión anual de tramo y Propuestas de ajuste** (simulador `evaluate-tier` + botón «Crear propuesta de ajuste»). | `LECTOR`: opera sobre su cartera/delegación; no ve botón «Finalizar» ni botones «Aprobar/Rechazar» propuesta. `ADMIN`+: acceso global, «Finalizar» y aprobar/rechazar propuestas (con aviso si `RB-07` impide autoaprobación). |
| **`PlansPage`** (`/suscripciones/planes`) | Catálogo de planes con filtro «Solo vigentes / Todos», tarjetas desplegables con la tabla de `TramoAnual` de cada plan (umbral mínimo, máximo «En adelante», tarifa mensual, estado activo/inactivo). Nota informativa visible: «Los cambios en tarifas o tramos no alteran suscripciones vigentes (`NFR-33`)». | `LECTOR` y `ADMIN`: vista en modo solo lectura con aviso claro de que la edición está reservada al `SUPERADMINISTRADOR`. `SUPERADMIN`: botones «Nuevo plan», «Editar plan», «Descatalogar plan» (confirmación explícita), «Añadir tramo», «Editar tramo» y «Desactivar tramo». |
| **`PriceProposalsPage`** (`/suscripciones/propuestas`) | Dos pestañas: **1) Propuestas de ajuste** (filtros por estado/origen/retroactivas, diferencia resaltada en `+`/`-`, fuente de facturación y badges de `Retroactiva · Regularización manual`) y **2) Campaña de revisión anual (`FR-48`, `FR-89`)** mostrando suscripciones activas con ≥ 12 meses desde su última revisión y botón directo para abrir su ficha y evaluar tramo. Modales de **Aprobar** (confirmación explícita; si retroactiva, casilla obligatoria de confirmación de regularización manual `RB-33` + comentario obligatorio) y **Rechazar** (comentario obligatorio). | `LECTOR`: consulta propuestas y elegibles de su cartera; sin botones de aprobación/rechazo. `ADMIN`+: consulta global y botones Aprobar/Rechazar; si aplica `RB-07` sobre una propuesta creada por el propio usuario, el botón muestra estado bloqueado con explicación clara (y el servidor refuerza con `403`). |

### 6.3. Estados obligatorios de UI y accesibilidad
- **Carga:** `TableSkeleton` y botones deshabilitados con `Spinner` («Procesando…») durante envíos para prevenir dobles clics (`NFR-24`).
- **Vacío:** estados vacíos descriptivos con llamada a la acción coherente con los permisos del rol (p. ej. en suscripciones sin resultados o sin propuestas pendientes).
- **Errores:** `Alert` con `requestId` y botón «Reintentar» en fallos de red/5xx; mensajes de validación por campo sin perder los datos del formulario (`NFR-49`); ante `409 Conflict`, banner específico invitando a recargar la ficha actualizada.
- **Confirmación explícita (`FR-42`):** requerida en descatalogar plan, desactivar tramo, cancelar suscripción, finalizar suscripción y aprobar propuesta de ajuste.
- **Responsive (`NFR-02`, `NFR-48`):** diseño utilizable en móvil (375 px) y escritorio (1280 px+) sin depender de `hover`.

---

## 7. Definition of Done (DoD)

Marcar el slice como completado únicamente cuando **todos** los puntos siguientes se verifiquen al 100 %:

- [ ] **Invariantes de `AGENTS.md`:**
  - [ ] Cero `float` en persistencia o cálculo monetario: todos los importes, tarifas, umbrales y prorrateos usan `INTEGER` en céntimos y `src/shared/money.ts` (`BigInt`).
  - [ ] Todas las fechas contables en `YYYY-MM-DD` (`BusinessDate`) y marcas temporales en ISO-8601 UTC (`src/shared/datetime.ts`).
  - [ ] Concurrencia optimista (`version` → `409 Conflict`) verificada en `PlanTarifario` y `Suscripcion`.
  - [ ] 100 % compatible con V8 isolate de Cloudflare Workers (cero dependencias nativas Node/filesystem).
  - [ ] Cero datos reales ni secretos; solo datos sintéticos `.example` en `seeds/seed.sql`.
- [ ] **Persistencia y Seed:**
  - [ ] `migrations/0005_plans_tiers_subscriptions.sql` aplicada limpiamente con `npm run db:migrate:local`.
  - [ ] `src/infrastructure/db/schema/subscriptions.ts` refleja 1:1 la migración y está exportado en `schema/index.ts`.
  - [ ] `npm run db:seed:local` ejecutado dos veces seguidas sin errores ni duplicados (idempotente).
- [ ] **Dominio y Patrones GoF reales:**
  - [ ] **Strategy** (`IProrrateoStrategy`, `ProrrateoDiasRealesStrategy`, `SinProrrateoStrategy`, `ProrrateoStrategyRegistry`) implementado y utilizado tanto en la vista previa como en el alta/recalculo de suscripciones.
  - [ ] **State** (`ISuscripcionState` y las 5 clases concretas sobre `Suscripcion`) implementado sin `if/switch` monolíticos en los servicios; controla todas las transiciones y la elegibilidad de facturación recurrente.
  - [ ] **Proxy** (`AuthorizationServiceProxy`) protege el 100 % de los endpoints de planes, tramos, suscripciones y propuestas (rol, cartera, delegaciones, `RB-07` y auditoría `AUTHZ_DENIED`).
  - [ ] **Observer** (`DomainEventBus` + `AuditoriaObserver`) registra de forma inmutable todas las acciones sensibles del Módulo 3 en `registros_auditoria`.
- [ ] **API REST y Validación:**
  - [ ] Todos los endpoints de la Sección 4.1 implementados con esquemas Zod compartidos y códigos HTTP exactos (`200`, `201`, `400`, `401`, `403`, `404`, `409`, `422`).
  - [ ] `NFR-33`/`RB-30` garantizado: editar plan/tramo o descatalogar plan nunca muta suscripciones vigentes ni su histórico.
  - [ ] `FR-54` garantizado: pausa vencida avisa sin reactivar nunca implícitamente.
  - [ ] `FR-89`/`RB-33` garantizado: propuesta retroactiva exige confirmación explícita y nunca genera facturas retroactivas automáticas.
- [ ] **Interfaz React:**
  - [ ] Rutas `/suscripciones`, `/suscripciones/nueva`, `/suscripciones/:id`, `/suscripciones/planes`, `/suscripciones/propuestas` y tarjeta en `/clientes/:id` operativas, responsive y respetando permisos por rol.
  - [ ] Autoguardado de borrador operativo en `/suscripciones/nueva` y vista previa de prorrateo en tiempo real.
- [ ] **Verificación de calidad y cero regresiones:**
  - [ ] `npm run typecheck` termina con 0 errores.
  - [ ] `npm test` ejecuta al 100 % en verde todos los tests previos (`SLICE-01`, `SLICE-02`, `SLICE-03`) y toda la nueva suite de `SLICE-04`.
  - [ ] `npm run build` compila cliente y Worker sin errores ni warnings bloqueantes.

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio (`tests/domain/subscriptions/`)

1. **`tests/domain/subscriptions/prorrateo-strategy.test.ts` (`Strategy`, `FR-06`, `FR-52`, `RB-17`, `NFR-36`, `Q-01`):**
   - Alta día `1` de mes (`2026-05-01`, `15000` cts) → `aplicaProrrateo = false`, `diasFacturados = 31`, `importeProrrateadoCents = 15000`, `fechaInicioCicloOrdinario = '2026-05-01'`.
   - Alta a mitad de mes de 30 días (`2025-11-15`, `65000` cts) → `16 / 30` días → `65000 × 16 / 30 = 34666.666...` → `34667` cts exactos, `fechaFinPeriodoInicial = '2025-11-30'`, `fechaInicioCicloOrdinario = '2025-12-01'`.
   - Alta **último día de mes** de 31 días (`2025-03-31`, `12000` cts) → `esUltimoDiaMes = true`, `diasFacturados = 1`, `diasTotalesMes = 31`, `12000 × 1 / 31 = 387.096...` → `387` cts, `fechaInicioCicloOrdinario = '2025-04-01'`.
   - Alta **31 de diciembre** (`2026-12-31`, `31000` cts) → `1 / 31` = `1000` cts, cambio de año correcto `fechaInicioCicloOrdinario = '2027-01-01'`.
   - **Febrero común** (`2026-02-28`, `28000` cts) → `1 / 28` = `1000` cts; **febrero bisiesto** (`2028-02-29`, `29000` cts) → `1 / 29` = `1000` cts y `2028-02-15` → `15 / 29` = `15000` cts.
   - **Redondeo determinista *half-away-from-zero*:** tarifa `100` cts el día 16 de abril (15/30) → `50` cts; tarifa `101` cts el día 16 de abril (15/30 = 50.5) → `51` cts; tarifa `0` cts → `0` cts.
   - `formulaLegible` y `desglose` contienen los días, el total del mes y el importe formateado.
   - `SinProrrateoStrategy` devuelve siempre `tarifaMensualCents` completo; `ProrrateoStrategyRegistry` resuelve ambas estrategias y admite registrar una tercera estrategia personalizada sin tocar código existente (OCP).

2. **`tests/domain/subscriptions/tier-rules.test.ts` (`FR-47`, `FR-48`):**
   - `comprobarTramo()` en bordes exactos: `umbralMinimoCents`, `umbralMaximoCents`, `umbralMinimoCents - 1`, `umbralMaximoCents + 1` y tramo abierto (`umbralMaximoCents = null`).
   - `assertNoTierOverlap()`: permite tramos contiguos (`[0, 10000000]` y `[10000001, 50000000]` y `[50000001, null]`); rechaza solapamiento exacto en frontera (`[0, 10000000]` y `[10000000, 20000000]` → `422 TRAMO_OVERLAP`); rechaza dos tramos abiertos (`null`); ignora tramos inactivos (`activo = false`) y el propio tramo en edición.
   - `resolverTramoPorVolumen()` devuelve el tramo exacto o `null` cuando existe hueco no cubierto.

3. **`tests/domain/subscriptions/suscripcion-state.test.ts` (`State`, `FR-12`, `FR-31`, `FR-32`, `FR-53`, `FR-54`, `RB-04`, `RB-06`, `RB-18`):**
   - `PENDIENTE` → `ACTIVA` exitosa con cliente `ACTIVO` + `RB-04` completo y `fechaInicio <= today`.
   - `PENDIENTE` → `ACTIVA` bloqueada (`422 RB-04`) si el cliente está `PENDIENTE_VALIDACION`, sin datos fiscales completos o sin contacto `FACTURACION` activo.
   - `PENDIENTE` → `ACTIVA` bloqueada (`422 FR-53`) si `fechaInicio > today` y `adelantarFechaInicio = false`; permitida si `adelantarFechaInicio = true` (actualiza `fechaInicio = today` y marca recalculo de prorrateo).
   - `ACTIVA` → `SUSPENDIDA` exige motivo ≥ 5 chars y `fechaReactivacionPrevista > fechaPausaInicio`.
   - `SUSPENDIDA`: `tieneReactivacionPendiente(today)` es `false` antes de la fecha prevista y `true` en la fecha prevista o después; `esElegibleParaFacturacionRecurrente(today)` es **siempre `false`** incluso tras superar `fechaReactivacionPrevista` (`FR-54`: sin reanudación implícita).
   - `SUSPENDIDA` → `ACTIVA` revalida `RB-04` y limpia datos de pausa.
   - `ACTIVA` / `SUSPENDIDA` / `PENDIENTE` → `CANCELADA` fija `conservaRecobroPendiente = true`, detiene facturación recurrente (`esElegibleParaFacturacionRecurrente() === false`) y rechaza motivo corto.
   - `CANCELADA` y `FINALIZADA` rechazan **todas** las transiciones y ediciones con `422`.
   - `PENDIENTE` nunca es elegible para facturación recurrente; `ACTIVA` solo es elegible si `fechaContable >= fechaInicio`.

4. **`tests/domain/subscriptions/proposal-rules.test.ts` (`FR-07`, `FR-48`, `FR-89`, `RB-07`, `RB-16`, `RB-33`):**
   - Cálculo exacto de `diferenciaCents` positivo y negativo.
   - Detección de retroactividad (`fechaVigenciaAplicacion < today` → `esRetroactiva = true`, `requiereRegularizacion = true`; `=== today` o `> today` → `false`).
   - `requiresIndependentApprover()` (`RB-07`): `false` para cambio no retroactivo de `+2000` cts sobre `65000` cts (< 10 % y ≤ 500 €); `true` si diferencia absoluta `> 50000` cts (`50001` cts); `true` si variación `>= 10 %` (`6500` cts sobre `65000` cts); `true` si es retroactiva independientemente del importe.
   - Elegibilidad anual: `364` días → `false`; `365` días → `true`.
   - Cierre de `HistoricoTarifa`: fecha fin anterior = `fechaVigenciaAplicacion - 1 día` (y mismo día si coincide con el inicio del tramo previo).

### 8.2. Tests de integración Workers/D1 (`tests/integration/`)

1. **`tests/integration/plans-and-tiers.test.ts`:**
   - RBAC estricto (`FR-47`): `LECTOR` y `ADMINISTRADOR` pueden leer `GET /api/v1/plans`, pero reciben `403 Forbidden` (con `AUTHZ_DENIED` en `registros_auditoria`) al intentar `POST/PATCH/deprecate` planes o gestionar tramos. `SUPERADMINISTRADOR` opera con éxito.
   - Creación de plan con tramos contiguos (`201`); rechazo de código duplicado (`409`); rechazo de tramos solapados (`422 TRAMO_OVERLAP`).
   - Concurrencia optimista en `PATCH /api/v1/plans/:id` con `version` obsoleta → `409 Conflict`.
   - Inmutabilidad histórica (`NFR-33`, `RB-30`): actualizar tarifa de un plan/tramo y descatalogar el plan **no modifica** `tarifa_acordada_cents` ni `historico_tarifas` de una suscripción existente, y bloquea (`422`) crear una nueva suscripción sobre el plan descatalogado.
   - Auditoría inmutable registrada para `PLAN_CREATED`, `PLAN_UPDATED`, `PLAN_DEPRECATED`, `TIER_CREATED`, `TIER_UPDATED`, `TIER_DEACTIVATED`.

2. **`tests/integration/subscriptions-lifecycle.test.ts`:**
   - `POST /api/v1/subscriptions/proration-preview`: devuelve fórmula y céntimos exactos (alta día 1, mitad de mes, último día de mes y bisiesto).
   - Alta de suscripción (`POST /api/v1/subscriptions`):
     - Crea suscripción + primer registro en `historico_tarifas` atómicamente.
     - Rechaza duplicar suscripción viva del mismo cliente y plan (`409`).
     - Rechaza alta sobre cliente `INACTIVO` / `BLOQUEADO` (`422`).
     - Cliente `PENDIENTE_VALIDACION` permite alta en `PENDIENTE`, pero bloquea `activarInmediatamente = true` (`422 RB-04`).
     - Alta con `fechaInicio` futura nace en `PENDIENTE` aunque el cliente sea `ACTIVO` (`FR-53`).
   - Ciclo de estados completo vía HTTP: `PENDIENTE` → `ACTIVA` → `SUSPENDIDA` → `ACTIVA` (reanudación explícita) → `CANCELADA` (verificando `conservaRecobroPendiente = true` y rechazo `422` de transiciones posteriores).
   - Pausa vencida (`FR-54`): al consultar una suscripción `SUSPENDIDA` con `fechaReactivacionPrevista <= today`, sigue `SUSPENDIDA`, devuelve `reactivacionPendienteRevision: true`, registra exactamente **una** vez `SUBSCRIPTION_REACTIVATION_DUE` en auditoría (idempotente ante consultas repetidas) y no reanuda cobros.
   - `FINALIZADA` rechazada para `LECTOR` (`403`) y permitida para `ADMINISTRADOR` (`200`).
   - Concurrencia optimista (`FR-74`): `PATCH /api/v1/subscriptions/:id` o transición con `version` antigua → `409 Conflict`.
   - Aislamiento de cartera y delegación (`NFR-04`, `NFR-45`): `LECTOR` solo lista/consulta/opera suscripciones de su cartera; acceso a cliente ajeno devuelve `403` + `AUTHZ_DENIED`; con `DelegacionTemporal` vigente sí accede y al expirar/revocar vuelve a recibir `403`.

3. **`tests/integration/price-proposals.test.ts`:**
   - Campaña `GET /api/v1/subscriptions/tier-reviews` y simulación `POST /api/v1/subscriptions/:id/evaluate-tier` respetando alcance de cartera.
   - Flujo completo de `REVISION_TRAMO_ANUAL`: `LECTOR` crea propuesta con volumen + `fuenteFacturacion` (`201`, no altera tarifa vigente `A-11`); `LECTOR` intenta aprobar → `403`; `ADMINISTRADOR` aprueba → transacción atómica cierra `historico_tarifas` previo, crea el nuevo tramo vigente, actualiza `suscripciones.tarifa_acordada_cents`, `tramo_anual_id`, `ultima_revision_tramo_fecha` y registra `SUBSCRIPTION_PROPOSAL_APPROVED` en auditoría (`RB-16`).
   - **Anti-autoaprobación (`RB-07`):** `ADMINISTRADOR` crea una propuesta con variación `> 500 €` (o `>= 10 %`) e intenta aprobarla él mismo → `403` (`rule: 'RB-07'`) + `AUTHZ_DENIED`; `SUPERADMINISTRADOR` (otro usuario distinto) sí la aprueba con `200`.
   - **Retroactividad (`FR-89`, `RB-33`):** propuesta con `fechaVigenciaAplicacion` pasada se guarda con `esRetroactiva = true`, `requiereRegularizacion = true`; aprobar sin `confirmarRegularizacionManual: true` o sin comentario → `422 RB-33`; aprobar con confirmación explícita por otro usuario distinto → `200`, actualiza histórico sin generar facturas automáticas y audita la regularización manual requerida.
   - Rechazo (`POST /api/v1/price-proposals/:id/reject`): requiere motivo ≥ 5 chars, marca `RECHAZADA`, no altera suscripción ni histórico, y rechaza (`422`) re-aprobar una propuesta ya resuelta.

### 8.3. Guion breve de verificación manual en local (`npm run dev`)
1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Iniciar sesión como **`superadmin@turbineh.com`** (`TurbineH!2026`), entrar en **Suscripciones → Planes y Tramos**, crear un nuevo tramo o editar `Plan Base Mensual` y confirmar el aviso de no retroactividad (`NFR-33`). Probar a añadir un tramo solapado y verificar el error de validación claro.
3. Cerrar sesión e iniciar como **`lector@turbineh.com`**:
   - Verificar en **Suscripciones** que solo aparecen **Norte Solar** (Activa) y **Alba Logística** (Pausada con aviso de reactivación vencida `FR-54`), y **no** aparece **Helvetia Cloud** (cartera de `lector2`).
   - Verificar en **Planes y Tramos** que la vista es de solo lectura (sin botones de edición).
   - Abrir **Alba Logística**, comprobar el banner de reactivación pendiente (sigue `SUSPENDIDA`), pulsar **Reanudar suscripción** y confirmar paso a `ACTIVA`.
   - Ir a **Clientes → Norte Solar → Nueva suscripción** (o **Suscripciones → Nueva suscripción**), elegir fecha el **último día del mes** y observar la vista previa de prorrateo calculando exactamente `1 / días del mes` con fórmula legible (`RB-17`, `NFR-36`); recargar la página y comprobar que el borrador autoguardado se restaura (`FR-40`).
   - En **Norte Solar**, simular una revisión de tramo con volumen `750.000 €` y comprobar que sugiere **Tramo 3**.
4. Iniciar sesión como **`admin@turbineh.com`**:
   - Ir a **Suscripciones → Revisiones y Propuestas**, abrir la propuesta pendiente de **Norte Solar** (creada por `lector@turbineh.com`), aprobarla y verificar en la ficha de la suscripción que el **Histórico de tarifas** muestra el tramo anterior cerrado y el nuevo vigente.
   - Crear como `admin@turbineh.com` una propuesta de ajuste retroactiva o con cambio `> 500 €` y comprobar que el sistema impide autoaprobarla (`RB-07`).
   - Verificar en **Auditoría** que todas las operaciones y denegaciones quedaron registradas de forma inmutable.
   - Comprobar el diseño responsive en viewport móvil (`375 × 812`) desde las DevTools del navegador.
