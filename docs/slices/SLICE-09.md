# SLICE-09 — Pagos, Motor de Conciliación, Discrepancias, Incidencias e Incobrables

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-09` — Pagos, Motor de Conciliación, Discrepancias, Incidencias e Incobrables |
| **Dependencias previas** | `SLICE-01` (Cloudflare Workers, D1, R2, `money.ts` en céntimos enteros, `datetime.ts` en UTC y `BusinessDate`, `errors.ts`), `SLICE-02` (autenticación `@turbineh.com`, sesiones `HttpOnly`, RBAC jerárquico, `AuthorizationServiceProxy`, `DomainEventBus` + `AuditoriaObserver`), `SLICE-03` (`clientes`, `asignaciones_clientes`, `delegaciones_temporales`, resolución de cartera y titular único), `SLICE-05` (`facturas` con `saldo_pendiente_cents`, `FacturaState` con `marcarPagada`/`marcarIncobrable`, `configuracion_emisor` con `umbral_autoaprobacion_cents`, `idempotency_keys`, `AllowAllPeriodsGuard`), `SLICE-06` (`facturas_rectificativas` y cálculo del remanente/saldo pendiente tras rectificativas) y `SLICE-07` / `SLICE-08` (`facturas_control_comunicacion` para pausar/reanudar recordatorios, eventos `DELIVERY_EMAIL_BOUNCED` y `BATCH_ITEM_FAILED`) |
| **Módulos UML cubiertos** | **Módulo 5 — Pagos, Conciliación e Incidencias** (`EventoCobro`, `ConciliacionPago`, `DiscrepanciaCobro`, `IncidenciaFacturacion`, `ExpedienteIncobrable`, `EstadoCobro`, `TipoConciliacion`, `EstadoConciliacion`, `TipoDiscrepancia`, `EstadoIncidencia`, `EstadoExpediente`, `Prioridad`) + **Módulo 4** (extensión de `FacturaState` con `revertirPago` y actualización de `saldo_pendiente_cents` / `PAGADA` / `INCOBRABLE`) + **Módulo 1** (extensión de `PERMISOS`, `Rol`, `AuthorizationServiceProxy` y `RegistroAuditoria`) |
| **Requisitos y reglas trazados** | `FR-11` *(corrección y actualización manual del estado de cobro de una factura registrando auditoría)*, `FR-20` *(pruebas automatizadas de conciliación y cambios de estado)*, `FR-42` y `FR-81` *(confirmación explícita en acciones legales/económicas irreversibles o administrativas sensibles)*, `FR-61` *(pausar temporalmente recordatorios automáticos de una factura concreta mediante incidencia/disputa con motivo y fecha de revisión sin alterar su saldo pendiente)*, `FR-62` *(marcado de deudas como `INCOBRABLE` mediante flujo restringido de aprobación y justificación auditada sin confundir con `PAGADA`)*, `FR-63` *(motor de conciliación bancaria o pasarela desacoplado capaz de procesar eventos simulados y asociarlos automáticamente por coincidencia clara o derivarlos a revisión manual en caso de discrepancias o ambigüedades)*, `FR-64` *(gestión de discrepancias en cobros: pagos parciales y sobrepagos, registrando el importe abonado y manteniendo el saldo pendiente diferenciado sin marcar la factura como saldada)*, `FR-65` *(enrutamiento de cobros ambiguos: responsable único de cartera vs bandeja de administración accesible solo a roles administrativos autorizados, con auditoría de acceso y asignación)*, `FR-83` *(módulo interno de gestión de incidencias de facturación asociadas a clientes o facturas con capacidad de pausar recordatorios)*, `NFR-01`, `NFR-02`, `NFR-04`, `NFR-05`, `NFR-08`, `NFR-21`, `NFR-22`, `NFR-24`, `NFR-27`, `NFR-31` *(toda automatización explicable: cada cambio a `PAGADA` muestra justificante de conciliación)*, `NFR-39` *(reversión o desvinculación de conciliación con historial inmutable de origen, usuario que revierte, fecha y motivo)*, `NFR-45`, `NFR-46`, `NFR-48`, `NFR-49`, `NFR-50`, `RB-01`, `RB-02` *(un `LECTOR` no puede pausar/omitir recordatorios salvo permiso explícito)*, `RB-06`, `RB-07` *(anti-autoaprobación por encima del umbral en `ExpedienteIncobrable`)*, `RB-15`, `RB-18`, `RB-20` *(creación automática de incidencia ante rebote de correo)*, `RB-22` *(`PAGADA` exige cobro efectivo verificado; imposibilidad de cobro vía `INCOBRABLE` o rectificativa)*, `RB-23` *(jamás asignar automáticamente un cobro ambiguo por azar; retener en bandeja manual)*, `RB-24` *(pago inferior no marca `PAGADA`: registra cobro parcial y deja abierta la incidencia por la diferencia)*, `RB-28`, `A-07`, `A-14`, `Q-04`, `Q-07`, `Q-09` |
| **Patrones GoF en este slice** | **Adapter** (`IPaymentEventSource` con `BankTransferPaymentAdapter` y `SimulatedGatewayAdapter` normalizando payloads heterogéneos a `NormalizedPaymentEvent`), **Strategy** (`IConciliacionStrategy` con `ConciliacionPorReferenciaStrategy` y `ConciliacionExactaStrategy`, orquestadas por `ConciliacionStrategyChain`), **Facade** (`ConciliacionFacade` coordinando ingesta, conciliación automática/manual, reversión, incidencias y expedientes de incobrable tras `AuthorizationServiceProxy`), **State** (extensión de `IFacturaState` / `PagadaState` con `revertirPago`) y **Observer** (`IncidenciaAutomaticaObserver` suscrito a `DomainEventBus` para abrir incidencias ante `DELIVERY_EMAIL_BOUNCED` y `BATCH_ITEM_FAILED`) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Cerrar el **ciclo económico de cobros, conciliación, incidencias e impagos** en InvoiceH de forma 100 % determinista, auditable y demostrable con conectores simulados:

1. **Ingesta desacoplada de eventos de cobro (patrón Adapter — `FR-63`, `A-14`):**
   - Dos adaptadores concretos sobre `IPaymentEventSource`:
     - `BankTransferPaymentAdapter` (transferencias bancarias SEPA/internacionales con campos heterogéneos como `ibanOrdenante`, `concepto`, `fechaValor`, `importeCentimos`/`importeCents`, `referenciaBanco`).
     - `SimulatedGatewayAdapter` (pasarela de pago simulada con `transactionId`, `invoiceReference`, `amountCents`, `currency`, `settledAt`, `paymentMethod`).
   - Ambos producen un `NormalizedPaymentEvent` homogéneo e idempotente (clave única por `(origen_pago, referencia_transaccion)` para evitar duplicar un mismo cobro).
2. **Motor de conciliación determinista (patrón Strategy + Facade — `FR-63`, `FR-64`, `RB-23`, `RB-24`, `Q-04`, `Q-09`):**
   - Evalúa de forma ordenada e intercambiable:
     1. `ConciliacionPorReferenciaStrategy`: busca coincidencia inequívoca por `numero_factura` presente en la referencia o concepto del movimiento (misma divisa, factura en estado `EMITIDA` o `VENCIDA` con `saldo_pendiente_cents > 0`).
        - Si `importe === saldoPendiente` → **conciliación automática exacta** (`Factura` → `PAGADA`, `saldo = 0`).
        - Si `importe < saldoPendiente` → **pago parcial (`PAGO_INFERIOR`, `RB-24`, `Q-04`)**: imputa `importe` mediante `ConciliacionPago`, reduce `saldo_pendiente_cents` (sin pasar a `PAGADA`), registra `DiscrepanciaCobro(PAGO_INFERIOR)` y abre `IncidenciaFacturacion` por la diferencia restante.
        - Si `importe > saldoPendiente` → **sobrepago (`PAGO_SUPERIOR`, `FR-64`, `Q-04`)**: **NO** marca `PAGADA` automáticamente; retiene el movimiento en estado `CON_DISCREPANCIA`, registra `DiscrepanciaCobro(PAGO_SUPERIOR)` con el excedente y abre `IncidenciaFacturacion` para revisión manual.
     2. `ConciliacionExactaStrategy`: si no hubo referencia directa de factura, busca facturas abiertas (`EMITIDA`/`VENCIDA`, `saldo_pendiente_cents > 0`) con la **misma divisa** e **importe exactamente igual** al `saldo_pendiente_cents` (y, si el cobro incluye identificador fiscal o cliente, filtrando además por cliente):
        - Si existe **exactamente 1** factura candidata → **conciliación automática exacta** (`Factura` → `PAGADA`, `saldo = 0`).
        - Si existen `0` o `>= 2` candidatos → **ambigüedad (`REFERENCIA_AMBIGUA`, `RB-23`, `Q-09`)**: jamás asigna por azar; retiene el cobro en bandeja manual y aplica la regla de enrutamiento `Q-09` (`RESPONSABLE_CARTERA` si todos los candidatos tienen un único responsable común; `BANDEJA_ADMINISTRACION` si afectan a varias carteras o no hay responsable único).
3. **Conciliación manual y reversión auditada (`FR-11`, `NFR-31`, `NFR-39`, `Q-09`):**
   - Permite imputar manualmente un cobro pendiente o con discrepancia a una o varias facturas abiertas de la misma divisa (validando que `sum(imputaciones) <= importeDisponible` y `imputacion <= factura.saldoPendienteCents`), cerrando la discrepancia cuando proceda.
   - Permite a un `ADMINISTRADOR`/`SUPERADMINISTRADOR` **revertir o desvincular** una conciliación activa con motivo obligatorio: la fila de `conciliaciones_pago` pasa a `REVERTIDA` o `DESVINCULADA` (nunca se borra), se recalcula `saldo_pendiente_cents`, la factura `PAGADA` regresa a `EMITIDA` o `VENCIDA` mediante `FacturaState.revertirPago(...)`, y el evento de cobro recupera el importe liberado para nueva conciliación.
4. **Módulo de Incidencias de Facturación (`FR-61`, `FR-83`, `RB-02`, `RB-20`):**
   - CRUD operativo de `IncidenciaFacturacion` asociada a cliente y opcionalmente a factura/discrepancia, con estados (`ABIERTA` → `EN_REVISION` → `RESUELTA` → `CERRADA`), prioridad (`BAJA`, `MEDIA`, `ALTA`), motivo, fecha de revisión y resolución.
   - Integración con `facturas_control_comunicacion` (`SLICE-07`) para pausar/reanudar recordatorios automáticos (`motivo_pausa = 'INCIDENCIA'`, `fecha_revision`) respetando estrictamente `RB-02` (solo roles con `communications.pause_reminders`).
   - `IncidenciaAutomaticaObserver` suscrito a `DomainEventBus` que crea incidencias automáticas ante `DELIVERY_EMAIL_BOUNCED` (`RB-20`) y `BATCH_ITEM_FAILED` (`RB-11`).
5. **Expedientes de Deuda Incobrable (`FR-62`, `RB-07`, `RB-22`, `Q-07`):**
   - Flujo formal de solicitud (`PENDIENTE`) → aprobación (`APROBADO`) o rechazo (`RECHAZADO`) por `ADMINISTRADOR`/`SUPERADMINISTRADOR` con guarda anti-autoaprobación (`RB-07`).
   - Al aprobarse, transiciona la factura a `INCOBRABLE` vía `FacturaState.marcarIncobrable(...)` preservando su `saldo_pendiente_cents` contable (jamás confundido con `PAGADA`).

### 2.2. Qué entra exactamente en `SLICE-09`
1. **Persistencia D1 y esquema Drizzle (migración `0010`):**
   - `migrations/0010_payments_reconciliation_incidents.sql` y `src/infrastructure/db/schema/payments.ts` (re-exportado en `src/infrastructure/db/schema/index.ts`) con las 5 tablas del Módulo 5:
     - `eventos_cobro`
     - `conciliaciones_pago` (con trigger anti-borrado físico `NFR-39`)
     - `discrepancias_cobro`
     - `incidencias_facturacion`
     - `expedientes_incobrables` (con trigger anti-borrado físico `FR-62`)
   - Actualización idempotente de `seeds/seed.sql` (`schema_version = '0010'`):
     - Datos sintéticos demostrativos que no alteran las facturas ni clientes existentes de `SLICE-01`..`SLICE-08` (cero regresiones):
       - Una factura adicional `EMITIDA`/`VENCIDA` demo para pruebas de conciliación/incobrables si hace falta? **NO** — para garantizar **cero regresiones** en los contadores de tests de `SLICE-05`, `SLICE-06`, `SLICE-07` y `SLICE-08` (que asumen el listado exacto de 4 facturas seed), las seeds de `SLICE-09` solo insertan registros propios del Módulo 5 referenciando las entidades ya existentes:
         - 1 `EventoCobro` ambiguo en `BANDEJA_ADMINISTRACION` (`CON_DISCREPANCIA`, `REFERENCIA_AMBIGUA`, `importe_cents = 100000`, `divisa = 'EUR'`) con su `DiscrepanciaCobro` abierta, listo para demostrar conciliación manual en vivo.
         - 1 `IncidenciaFacturacion` abierta sobre `Norte Solar Energía S.L.` / `FAC-2026-000001` (`origen = 'MANUAL'`, `recordatorios_pausados = 0` para no afectar a los tests de `RecordatoriosPagoBatch` de `SLICE-08`).
2. **Vocabulario compartido y esquemas Zod:**
   - `src/shared/payments.ts` (enums cerrados compartidos entre dominio, infraestructura y cliente).
   - `src/shared/schemas/payments.ts` (contratos Zod con mensajes en español para cobros, webhook/simulador, conciliación manual, reversión, incidencias y expedientes de incobrable).
3. **Dominio puro (`src/domain/payments/` + extensión `src/domain/billing/`):**
   - Extensión de `src/domain/billing/factura-state.ts` y `src/domain/billing/factura.ts`: nueva acción `'revertir_pago'` y método `revertirPago(ctx)` permitido únicamente en `PagadaState`.
   - `src/domain/payments/payment-event-adapter.ts`: interfaz `IPaymentEventSource`, tipo `NormalizedPaymentEvent` y utilidades de normalización determinista.
   - `src/domain/payments/reconciliation-strategy.ts`: interfaz `IConciliacionStrategy`, `ConciliacionPorReferenciaStrategy`, `ConciliacionExactaStrategy`, `ConciliacionStrategyChain` y cálculo puro de enrutamiento `Q-09` (`resolveAmbiguousAlertRouting`).
   - `src/domain/payments/reconciliation-rules.ts`: validación pura de imputaciones manuales, cálculo de saldo pendiente exacto al céntimo y verificación de reversión (`NFR-39`).
   - `src/domain/payments/incident-rules.ts`: transiciones válidas de `EstadoIncidencia` (`ABIERTA` ↔ `EN_REVISION` → `RESUELTA` → `CERRADA`, con reapertura controlada) y validaciones de fechas/motivos.
   - `src/domain/payments/bad-debt-rules.ts`: validaciones de elegibilidad de factura y regla anti-autoaprobación `RB-07` (`isForbiddenBadDebtSelfApproval`).
4. **Infraestructura (`src/infrastructure/`):**
   - `src/infrastructure/simulators/bank-transfer-payment-adapter.ts` (`BankTransferPaymentAdapter`).
   - `src/infrastructure/simulators/simulated-gateway-adapter.ts` (`SimulatedGatewayAdapter`).
   - `src/infrastructure/db/repositories/payment-repository.ts` (`PaymentRepository`, implementando puertos de cobros, conciliaciones, discrepancias, incidencias, expedientes incobrables y resolución de alcance/cartera).
5. **Aplicación (`src/application/`):**
   - `src/application/payments/ports.ts`: interfaces de repositorio y resolución de alcance.
   - `src/application/facades/conciliacion-facade.ts`: `ConciliacionFacade` (`IConciliacionFacade`).
   - `src/application/events/incidencia-automatica-observer.ts`: `IncidenciaAutomaticaObserver` suscrito a `DomainEventBus`.
   - Extensión de `src/domain/security/roles.ts`, `src/domain/security/audit-actions.ts`, `src/application/billing/idempotency.ts` y `src/application/security/authorization-proxy.ts`.
6. **API REST (Hono):**
   - `src/worker/routes/payments.ts` montado en `/api/v1/payments`.
   - `src/worker/routes/incidents.ts` montado en `/api/v1/incidents`.
   - `src/worker/routes/bad-debt-cases.ts` montado en `/api/v1/bad-debt-cases`.
   - `src/worker/routes/payment-integrations.ts` montado en `/api/v1/integrations/payments` (`POST /api/v1/integrations/payments/webhook`).
7. **Interfaz de usuario (React + Tailwind CSS responsive):**
   - Activación del ítem **«Cobros»** (`/cobros`) en `Layout.tsx`.
   - Vistas nuevas en `src/client/features/payments/`:
     - `/cobros` (`PaymentsPage.tsx`): pestañas de **Movimientos y Conciliación** (con bandeja manual y badge de enrutamiento `Q-09`), **Simulador de Banco / Pasarela** (solo `ADMINISTRADOR`/`SUPERADMINISTRADOR` con 4 escenarios rápidos: exacto, parcial, sobrepago y ambiguo), **Incidencias** y **Expedientes Incobrables**.
     - `/cobros/:id` (`PaymentEventDetailPage.tsx`): detalle completo de `EventoCobro`, candidatos detectados, discrepancia, historial de conciliaciones (activas y revertidas), formulario de conciliación manual y modal de reversión con confirmación explícita.
     - Integración en `InvoiceDetailPage.tsx`: tarjeta de **Cobros y Conciliaciones** (mostrando justificante `NFR-31`, saldo pendiente, historial de cobros/reversiones), sección de **Incidencias de la factura** y botón/modal de **Solicitar declaración de incobrable** (`FR-62`, `RB-22`).

### 2.3. Qué queda explícitamente FUERA de `SLICE-09`
- **NO** implementar `SolicitudAprobacion` unificada, patrón `Command` con `undo()`, `NotificacionInterna`, `ReglaAlertaCorporativa`, `ComentarioInterno` con `@menciones` ni la pantalla de **Trabajo Diario** (`SLICE-10`). *Preparación:* `ConciliacionFacade` publica los eventos `PAYMENT_AMBIGUOUS_DETECTED`, `PAYMENT_DISCREPANCY_DETECTED`, `INCIDENT_CREATED` y `BAD_DEBT_REQUESTED` en `DomainEventBus` con toda la información de enrutamiento `Q-09` para que `SLICE-10` suscriba `NotificacionInternaObserver` sin tocar `ConciliacionFacade`.
- **NO** implementar Dashboard Financiero con KPIs agregados, `ObjetivoFinanciero`, exportadores CSV/PDF ni búsqueda global (`SLICE-11`).
- **NO** implementar cierre real de `PeriodoContable` (se sigue inyectando `IAccountingPeriodGuard` / `AllowAllPeriodsGuard` para que `SLICE-12` active el bloqueo sin modificar `ConciliacionFacade`), ni API externa con API Keys de terceros (`FR-90`), ni RGPD/backups (`SLICE-12`).
- **NO** conectar con bancos ni pasarelas de pago reales (`Invariante #10`, `A-14`).
- **NO** romper ni degradar los tests existentes de `SLICE-01`..`SLICE-08`.

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0010_payments_reconciliation_incidents.sql`)

> **Nota sobre numeración:** el repositorio contiene `0001_init_system.sql` hasta `0009_batch_automation.sql`, por lo que esta migración debe nombrarse exactamente `migrations/0010_payments_reconciliation_incidents.sql`.

```sql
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
```

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/payments.ts`)
- Refleja 1:1 las 5 tablas (`eventosCobro`, `conciliacionesPago`, `discrepanciasCobro`, `incidenciasFacturacion`, `expedientesIncobrables`) reutilizando los enums cerrados de `src/shared/payments.ts`.
- Se exporta en `src/infrastructure/db/schema/index.ts` (`export * from './payments';`).

### 3.3. Almacenamiento R2
- Este slice **no** introduce nuevos prefijos en R2. Si un usuario desea adjuntar documentación de soporte a una factura o cliente (p. ej. reclamaciones o justificantes de impago para un `ExpedienteIncobrable`), reutiliza los adjuntos privados protegidos por `SecureDocumentProxy` ya implementados en `SLICE-06`.

### 3.4. Seed sintético (`seeds/seed.sql`)
- Actualizar `system_meta.schema_version` a `'0010'`.
- Insertar de forma idempotente (`INSERT OR IGNORE`):
  1. Un `EventoCobro` retenido en `BANDEJA_ADMINISTRACION` (`id = '95000000-0000-4000-8000-000000000001'`, `origen_pago = 'BANK_TRANSFER'`, `referencia_transaccion = 'SEPA-2026-DEMO-AMB-01'`, `concepto = 'Transferencia sin referencia de factura — liquidación pendiente'`, `fecha_cobro = '2026-12-09'`, `importe_cents = 100000`, `divisa = 'EUR'`, `estado = 'CON_DISCREPANCIA'`, `enrutamiento_alerta = 'BANDEJA_ADMINISTRACION'`) con su `DiscrepanciaCobro` (`id = '96000000-0000-4000-8000-000000000001'`, `tipo = 'REFERENCIA_AMBIGUA'`, `importe_diferencia_cents = 100000`, `resuelta = 0`).
  2. Una `IncidenciaFacturacion` abierta sobre `Norte Solar Energía S.L.` y `FAC-2026-000001` (`id = '97000000-0000-4000-8000-000000000001'`, `origen = 'MANUAL'`, `titulo = 'Consulta de desglose de horas de mantenimiento'`, `prioridad = 'MEDIA'`, `estado = 'ABIERTA'`, `recordatorios_pausados = 0`, `fecha_apertura = '2026-12-08'`, `fecha_revision = '2026-12-18'`).
- **Invariante de compatibilidad:** no se modifican filas de `clientes`, `suscripciones`, `facturas`, `facturas_control_comunicacion` ni `tareas_batch`, garantizando cero regresiones en `SLICE-01`..`SLICE-08`.

---

## 4. Contratos REST (Hono) y validación (Zod)

Todos los endpoints requieren sesión activa (`authSession`) y pasan obligatoriamente por `AuthorizationServiceProxy` (`NFR-45`). Los listados implementan paginación en servidor (`page`, `pageSize`, `NFR-46`).

### 4.1. Tabla de endpoints

#### Pagos y Conciliación (`/api/v1/payments` y `/api/v1/integrations/payments`)

| Método | Ruta | Permiso requerido | Alcance / Cartera | Idempotencia / Concurrencia | Códigos |
|---|---|---|---|---|---|
| `POST` | `/api/v1/integrations/payments/webhook` | `payments.ingest` (`ADMIN` / `SUPERADMIN`) | Global | `Idempotency-Key` opcional + unicidad `(origen_pago, referencia_transaccion)` (`409` si duplicada con distinto payload, `200` idempotente si misma clave) | `201`, `200`, `400`, `401`, `403`, `409`, `422` |
| `POST` | `/api/v1/payments/events/simulate` | `payments.ingest` (`ADMIN` / `SUPERADMIN`) | Global | `Idempotency-Key` opcional + unicidad `(origen_pago, referencia_transaccion)` | `201`, `200`, `400`, `401`, `403`, `409`, `422` |
| `GET` | `/api/v1/payments/events` | `payments.read` | `LECTOR`: cobros vinculados a facturas de su cartera/delegaciones vigentes **o** ambiguos con `responsable_alerta_usuario_id = actor.id` (nunca `BANDEJA_ADMINISTRACION`, `Q-09`). `ADMIN`/`SUPERADMIN`: global (`payments.read_all`). | Paginación servidor | `200`, `400`, `401`, `403` |
| `GET` | `/api/v1/payments/events/:id` | `payments.read` | Mismo control de cartera y `Q-09` (`403` + `AUTHZ_DENIED` si `LECTOR` accede a `BANDEJA_ADMINISTRACION` o a otra cartera). **Audita `PAYMENT_AMBIGUOUS_ACCESSED`** cuando el cobro está en `CON_DISCREPANCIA` / ambiguo (`Q-09`). | — | `200`, `401`, `403`, `404` |
| `POST` | `/api/v1/payments/events/:id/reconcile` | `payments.reconcile` | `LECTOR`: solo si el cobro está en su alcance y **todas** las facturas destino pertenecen a su cartera/delegaciones vigentes (`403` en caso contrario). `ADMIN`/`SUPERADMIN`: global. | `Idempotency-Key` opcional + `version` optimista (`409`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/payments/reconciliations/:id/revert` | `payments.revert` (`ADMIN` / `SUPERADMIN`) | Global | `Idempotency-Key` opcional | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/payments/invoices/:facturaId` | `payments.read` | Cartera de la factura (`invoices.read_all` / `payments.read_all` para global) | — | `200`, `401`, `403`, `404` |

#### Incidencias de Facturación (`/api/v1/incidents`)

| Método | Ruta | Permiso requerido | Alcance / Cartera | Concurrencia | Códigos |
|---|---|---|---|---|---|
| `GET` | `/api/v1/incidents` | `incidents.read` | `LECTOR`: clientes de su cartera y delegaciones vigentes. `ADMIN`/`SUPERADMIN`: global (`incidents.read_all`). | Paginación servidor | `200`, `400`, `401`, `403` |
| `POST` | `/api/v1/incidents` | `incidents.manage` | Cartera del `clienteId` (y `facturaId` debe pertenecer al mismo cliente). Si `pausarRecordatorios: true`, exige además `communications.pause_reminders` (`RB-02`, `403` a `LECTOR`). | — | `201`, `400`, `401`, `403`, `404`, `422` |
| `GET` | `/api/v1/incidents/:id` | `incidents.read` | Cartera del cliente de la incidencia | — | `200`, `401`, `403`, `404` |
| `PATCH` | `/api/v1/incidents/:id` | `incidents.manage` | Cartera del cliente de la incidencia (`incidents.manage_all` para global) | `version` optimista (`409`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/incidents/:id/reminders-pause` | `communications.pause_reminders` (`ADMIN` / `SUPERADMIN`) | Global (`RB-02`) | `version` optimista (`409`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/incidents/:id/resolve` | `incidents.manage` | Cartera del cliente de la incidencia. Si `reanudarRecordatorios: true`, exige `communications.pause_reminders` (`RB-02`). | `version` optimista (`409`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |

#### Expedientes de Deuda Incobrable (`/api/v1/bad-debt-cases`)

| Método | Ruta | Permiso requerido | Alcance / Cartera | Concurrencia / Reglas | Códigos |
|---|---|---|---|---|---|
| `GET` | `/api/v1/bad-debt-cases` | `bad_debt.read` | `LECTOR`: cartera/delegaciones vigentes. `ADMIN`/`SUPERADMIN`: global (`bad_debt.read_all`). | Paginación servidor | `200`, `400`, `401`, `403` |
| `POST` | `/api/v1/bad-debt-cases` | `bad_debt.request` | Cartera de la factura (`403` fuera de cartera) | `409` si ya existe expediente `PENDIENTE`/`APROBADO` para la factura | `201`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/bad-debt-cases/:id` | `bad_debt.read` | Cartera de la factura | — | `200`, `401`, `403`, `404` |
| `POST` | `/api/v1/bad-debt-cases/:id/approve` | `bad_debt.approve` (`ADMIN` / `SUPERADMIN`) | Global + **RB-07** (`403` si autoaprobación > `umbral_autoaprobacion_cents`) | `version` optimista (`409`) + `Idempotency-Key` opcional | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/bad-debt-cases/:id/reject` | `bad_debt.approve` (`ADMIN` / `SUPERADMIN`) | Global | `version` optimista (`409`) | `200`, `400`, `401`, `403`, `404`, `409`, `422` |

### 4.2. Vocabulario compartido (`src/shared/payments.ts`) y esquemas Zod (`src/shared/schemas/payments.ts`)

#### `src/shared/payments.ts`
```ts
export const ORIGEN_PAGO_VALUES = ['BANK_TRANSFER', 'PAYMENT_GATEWAY'] as const;
export const ESTADO_COBRO_VALUES = ['PENDIENTE', 'PROCESADO', 'CONCILIADO', 'CON_DISCREPANCIA'] as const;
export const ENRUTAMIENTO_ALERTA_COBRO_VALUES = ['NINGUNO', 'RESPONSABLE_CARTERA', 'BANDEJA_ADMINISTRACION'] as const;
export const TIPO_CONCILIACION_VALUES = ['AUTOMATICA', 'MANUAL'] as const;
export const ESTADO_CONCILIACION_VALUES = ['ACTIVA', 'REVERTIDA', 'DESVINCULADA'] as const;
export const TIPO_DISCREPANCIA_VALUES = ['REFERENCIA_AMBIGUA', 'PAGO_INFERIOR', 'PAGO_SUPERIOR'] as const;
export const ORIGEN_INCIDENCIA_VALUES = ['MANUAL', 'DISCREPANCIA_COBRO', 'REBOTE_EMAIL', 'BATCH_ERROR'] as const;
export const PRIORIDAD_VALUES = ['BAJA', 'MEDIA', 'ALTA'] as const;
export const ESTADO_INCIDENCIA_VALUES = ['ABIERTA', 'EN_REVISION', 'RESUELTA', 'CERRADA'] as const;
export const ESTADO_EXPEDIENTE_INCOBRABLE_VALUES = ['PENDIENTE', 'APROBADO', 'RECHAZADO'] as const;
```

#### Esquemas Zod clave en `src/shared/schemas/payments.ts`
1. **Webhook heterogéneo (`paymentWebhookSchema` — unión discriminada por `provider`):**
   - `provider: 'BANK_TRANSFER'`: `referenciaBanco` (3..120), `fechaValor` (`BusinessDate`), `importeCentimos` (entero `> 0`), `moneda` (ISO 4217 3 letras mayúsculas), `concepto` (1..300), `referenciaFactura?` (string opcional), `ordenanteNombre?`, `ordenanteIdFiscal?`.
   - `provider: 'PAYMENT_GATEWAY'`: `transactionId` (3..120), `settledAt` (`BusinessDate` o ISO-8601 UTC convertible a `BusinessDate` UTC), `amountCents` (entero `> 0`), `currency` (ISO 4217), `description` (1..300), `invoiceReference?`, `payerName?`, `payerTaxId?`.
2. **Simulador de cobros (`simulatePaymentEventSchema`):**
   - `origenPago`: `'BANK_TRANSFER' | 'PAYMENT_GATEWAY'`
   - `referenciaTransaccion`: string `3..120` (opcional: si se omite en el simulador, el servidor genera `SIM-{YYYYMMDD}-{uuid8}`)
   - `fechaCobro`: `BusinessDate`
   - `importeCents`: entero `> 0`
   - `divisa`: ISO 4217 (3 letras mayúsculas)
   - `concepto`: string `3..300`
   - `referenciaFactura`: string opcional `<= 64`
   - `ordenanteNombre`: string opcional `<= 160`
   - `ordenanteIdFiscal`: string opcional `<= 64`
3. **Conciliación manual (`manualReconcilePaymentSchema`):**
   - `version`: entero `>= 1` (concurrencia optimista sobre `eventos_cobro`)
   - `imputaciones`: array no vacío (`1..20`) de `{ facturaId: uuid, importeImputadoCents: entero > 0 }` sin `facturaId` repetidos
   - `motivo`: string `5..500`
   - `resolverDiscrepancia`: boolean (default `true`)
   - `notasResolucion`: string opcional `<= 500`
4. **Reversión / desvinculación (`revertReconciliationSchema`):**
   - `accion`: `'REVERTIDA' | 'DESVINCULADA'` (default `'REVERTIDA'`)
   - `motivo`: string `5..500` (obligatorio, `NFR-39`)
5. **Incidencias (`createIncidentSchema`, `updateIncidentSchema`, `toggleIncidentRemindersPauseSchema`, `resolveIncidentSchema`):**
   - `createIncidentSchema`: `clienteId` (uuid), `facturaId?` (uuid | null), `titulo` (`3..160`), `descripcion` (`5..2000`), `motivo` (`5..500`), `prioridad` (`BAJA | MEDIA | ALTA`, default `MEDIA`), `fechaRevision?` (`BusinessDate` | null), `pausarRecordatorios` (boolean, default `false`).
   - `updateIncidentSchema`: `version` (entero `>= 1`), campos editables opcionales (`titulo`, `descripcion`, `motivo`, `prioridad`, `estado` en `ABIERTA | EN_REVISION | CERRADA`, `fechaRevision`, `asignadoAUsuarioId`).
   - `toggleIncidentRemindersPauseSchema`: `version` (entero `>= 1`), `pausar` (boolean), `motivo` (`5..500`), `fechaRevision?` (`BusinessDate` | null).
   - `resolveIncidentSchema`: `version` (entero `>= 1`), `resolucion` (`5..2000`), `cerrarDirectamente` (boolean, default `false`), `reanudarRecordatorios` (boolean, default `false`).
6. **Expedientes incobrables (`createBadDebtCaseSchema`, `approveBadDebtCaseSchema`, `rejectBadDebtCaseSchema`):**
   - `createBadDebtCaseSchema`: `facturaId` (uuid), `justificacion` (`15..2000`), `documentacion?` (`<= 1000`).
   - `approveBadDebtCaseSchema`: `version` (entero `>= 1`), `comentariosResolucion?` (`<= 1000`), `confirmacionIrreversible: z.literal(true)` (`FR-42`, `FR-81`).
   - `rejectBadDebtCaseSchema`: `version` (entero `>= 1`), `comentariosResolucion` (`5..1000`).

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Archivos exactos a crear / modificar

| Capa | Archivo | Responsabilidad |
|---|---|---|
| **Shared** | `src/shared/payments.ts` *(nuevo)* | Vocabulario cerrado y tipos del Módulo 5 |
| **Shared** | `src/shared/schemas/payments.ts` *(nuevo)* | Esquemas Zod y DTOs públicos de pagos, conciliaciones, incidencias e incobrables |
| **Domain** | `src/domain/billing/factura-state.ts` *(modificar)* | Añadir acción `'revertir_pago'` y `revertirPago(factura, ctx)` en `IFacturaState`, `FacturaStateBase` y `PagadaState` |
| **Domain** | `src/domain/billing/factura.ts` *(modificar)* | Delegar `revertirPago(ctx)` en `this.state` |
| **Domain** | `src/domain/payments/payment-event-adapter.ts` *(nuevo)* | **Adapter** (contrato): `IPaymentEventSource<TRaw>`, `NormalizedPaymentEvent`, extractor determinista de referencia de factura (`extractInvoiceNumberFromText`) |
| **Domain** | `src/domain/payments/reconciliation-strategy.ts` *(nuevo)* | **Strategy**: `IConciliacionStrategy`, `ConciliacionPorReferenciaStrategy`, `ConciliacionExactaStrategy`, `ConciliacionStrategyChain`, `resolveAmbiguousAlertRouting` (`Q-09`) |
| **Domain** | `src/domain/payments/reconciliation-rules.ts` *(nuevo)* | Reglas puras de imputación manual, recálculo de `saldo_pendiente_cents` y validación de reversión (`RB-22`, `RB-24`, `NFR-39`) |
| **Domain** | `src/domain/payments/incident-rules.ts` *(nuevo)* | Transiciones válidas de `EstadoIncidencia` y validaciones de fechas/pausa (`FR-61`, `FR-83`) |
| **Domain** | `src/domain/payments/bad-debt-rules.ts` *(nuevo)* | Elegibilidad de factura para incobrable y `isForbiddenBadDebtSelfApproval` (`FR-62`, `RB-07`, `RB-22`, `Q-07`) |
| **Domain** | `src/domain/security/roles.ts` *(modificar)* | Añadir los 12 permisos del Módulo 5 a `PERMISOS`, `RolLector` y `RolAdministrador` |
| **Domain** | `src/domain/security/audit-actions.ts` *(modificar)* | Añadir acciones y entidades de auditoría del Módulo 5 (`AUDIT_ACTIONS`, `AUDIT_ENTITIES`) |
| **Application** | `src/application/billing/idempotency.ts` *(modificar)* | Añadir `PAYMENT_INGEST`, `PAYMENT_RECONCILE`, `PAYMENT_REVERT`, `BAD_DEBT_APPROVE` a `IDEMPOTENCY_OPERATIONS` |
| **Application** | `src/application/payments/ports.ts` *(nuevo)* | Puertos `IPaymentRepository`, `IPaymentScopeResolver` y tipos de registro |
| **Application** | `src/application/facades/conciliacion-facade.ts` *(nuevo)* | **Facade**: `IConciliacionFacade` / `ConciliacionFacade` |
| **Application** | `src/application/events/incidencia-automatica-observer.ts` *(nuevo)* | **Observer**: `IncidenciaAutomaticaObserver` ante `DELIVERY_EMAIL_BOUNCED` (`RB-20`) y `BATCH_ITEM_FAILED` (`RB-11`) |
| **Application** | `src/application/security/authorization-proxy.ts` *(modificar)* | Métodos proxy para pagos, conciliación manual, reversión, incidencias y expedientes incobrables (incluyendo `Q-09` y `RB-07`) |
| **Infrastructure** | `src/infrastructure/db/schema/payments.ts` *(nuevo)* + `index.ts` *(modificar)* | Esquema Drizzle 1:1 con migración `0010` |
| **Infrastructure** | `src/infrastructure/simulators/bank-transfer-payment-adapter.ts` *(nuevo)* | **Adapter** concreto para transferencias bancarias simuladas |
| **Infrastructure** | `src/infrastructure/simulators/simulated-gateway-adapter.ts` *(nuevo)* | **Adapter** concreto para pasarela de pagos simulada |
| **Infrastructure** | `src/infrastructure/db/repositories/payment-repository.ts` *(nuevo)* | Repositorio D1/Drizzle con operaciones atómicas (`db.batch` / condicional `WHERE version = ?`) |
| **Worker** | `src/worker/routes/payments.ts`, `incidents.ts`, `bad-debt-cases.ts`, `payment-integrations.ts` *(nuevos)* + `app.ts` y `composition.ts` *(modificar)* | Endpoints REST y cableado en raíz de composición |
| **Client** | `src/client/api/payments.ts` *(nuevo)*, `src/client/features/payments/*` *(nuevos)*, `InvoiceDetailPage.tsx`, `Layout.tsx`, `App.tsx` *(modificar)* | Interfaz completa de cobros, conciliación, simulador, incidencias e incobrables |

### 5.2. Especificación concreta de los Patrones GoF

#### A. Patrón **Adapter** (`IPaymentEventSource`)
```ts
export interface NormalizedPaymentEvent {
  readonly origenPago: OrigenPago; // 'BANK_TRANSFER' | 'PAYMENT_GATEWAY'
  readonly referenciaTransaccion: string;
  readonly referenciaFacturaRecibida: string | null;
  readonly concepto: string;
  readonly ordenanteNombre: string | null;
  readonly ordenanteIdFiscal: string | null;
  readonly fechaCobro: BusinessDate;
  readonly importeCents: number;
  readonly divisa: string;
  readonly payloadOrigen: Record<string, unknown>;
}

export interface IPaymentEventSource<TRaw> {
  readonly origenPago: OrigenPago;
  adapt(raw: TRaw): NormalizedPaymentEvent;
}
```
- `BankTransferPaymentAdapter implements IPaymentEventSource<BankTransferWebhookInput>`: normaliza `referenciaBanco → referenciaTransaccion`, `fechaValor → fechaCobro`, `importeCentimos → importeCents`, `moneda → divisa`, y si `referenciaFactura` viene vacía extrae automáticamente un patrón de número de factura (`/[A-Z]{2,6}-\d{4}-\d{4,8}/i`) del campo `concepto`.
- `SimulatedGatewayAdapter implements IPaymentEventSource<PaymentGatewayWebhookInput>`: normaliza `transactionId → referenciaTransaccion`, convierte `settledAt` (ISO-8601 UTC o `BusinessDate`) a `BusinessDate` UTC (`NFR-50`), `amountCents → importeCents`, `currency → divisa`, `description → concepto`, y extrae `referenciaFacturaRecibida` si no viene explícita.

#### B. Patrón **Strategy** (`IConciliacionStrategy`)
```ts
export interface OpenInvoiceCandidate {
  readonly facturaId: string;
  readonly numeroFactura: string;
  readonly clienteId: string;
  readonly clienteNombre: string;
  readonly clienteIdFiscalNormalizado: string | null;
  readonly responsableUsuarioId: string | null;
  readonly estado: 'EMITIDA' | 'VENCIDA';
  readonly divisa: string;
  readonly importeTotalCents: number;
  readonly saldoPendienteCents: number;
  readonly fechaVencimiento: BusinessDate;
}

export type ReconciliationDecision =
  | {
      readonly kind: 'EXACT_MATCH';
      readonly strategyName: string;
      readonly factura: OpenInvoiceCandidate;
      readonly importeImputadoCents: number;
    }
  | {
      readonly kind: 'PARTIAL_PAYMENT';
      readonly strategyName: string;
      readonly factura: OpenInvoiceCandidate;
      readonly importeImputadoCents: number;
      readonly saldoRestanteCents: number;
    }
  | {
      readonly kind: 'OVERPAYMENT';
      readonly strategyName: string;
      readonly factura: OpenInvoiceCandidate;
      readonly excesoCents: number;
    }
  | {
      readonly kind: 'AMBIGUOUS';
      readonly strategyName: string;
      readonly motivo: string;
      readonly candidatos: readonly OpenInvoiceCandidate[];
    }
  | {
      readonly kind: 'NO_MATCH';
      readonly strategyName: string;
    };

export interface IConciliacionStrategy {
  readonly name: string;
  evaluate(event: NormalizedPaymentEvent, openInvoices: readonly OpenInvoiceCandidate[]): ReconciliationDecision;
}
```
- **`ConciliacionPorReferenciaStrategy`:**
  1. Si `event.referenciaFacturaRecibida` es `null`, devuelve `NO_MATCH`.
  2. Filtra `openInvoices` por `numeroFactura.toUpperCase() === ref.toUpperCase()`.
  3. Si no hay coincidencia → devuelve `NO_MATCH` (permite que la siguiente estrategia evalúe si hay coincidencia exacta por importe o caiga en ambigüedad).
  4. Si la factura coincidente tiene **distinta divisa** que `event.divisa` → devuelve `AMBIGUOUS` con ese candidato y motivo explicando el desacuerdo de divisa (jamás convierte divisas automáticamente al conciliar).
  5. Compara `event.importeCents` con `factura.saldoPendienteCents`:
     - `===` → `EXACT_MATCH`
     - `<` → `PARTIAL_PAYMENT` (`importeImputadoCents = event.importeCents`, `saldoRestanteCents = saldo - importe`)
     - `>` → `OVERPAYMENT` (`excesoCents = importe - saldo`)
- **`ConciliacionExactaStrategy`:**
  1. Filtra `openInvoices` por `divisa === event.divisa` y `saldoPendienteCents === event.importeCents`.
  2. Si `event.ordenanteIdFiscal` viene informado (normalizado alfanumérico en mayúsculas) y reduce los candidatos a un subconjunto no vacío, refina sobre ese subconjunto.
  3. Si `candidatos.length === 1` → `EXACT_MATCH`.
  4. Si `candidatos.length > 1` → `AMBIGUOUS` con todos los candidatos (prohibido elegir uno al azar, `RB-23`).
  5. Si `candidatos.length === 0` → `NO_MATCH`.
- **`ConciliacionStrategyChain`:** recorre las estrategias en orden (`[ConciliacionPorReferenciaStrategy, ConciliacionExactaStrategy]`); devuelve la primera decisión distinta de `NO_MATCH`. Si todas devuelven `NO_MATCH`, devuelve `AMBIGUOUS` con los candidatos de la misma divisa (o lista vacía si no hay ninguno) y motivo `'No se encontró ninguna factura abierta con referencia ni importe coincidente.'`.

#### C. Regla determinista de enrutamiento `Q-09` (`resolveAmbiguousAlertRouting`)
```ts
export interface AmbiguousRoutingResult {
  readonly enrutamiento: 'RESPONSABLE_CARTERA' | 'BANDEJA_ADMINISTRACION';
  readonly responsableUsuarioId: string | null;
}
```
- Dado `candidatos: readonly OpenInvoiceCandidate[]`:
  - Si `candidatos.length === 0` → `{ enrutamiento: 'BANDEJA_ADMINISTRACION', responsableUsuarioId: null }`.
  - Extrae el conjunto de `responsableUsuarioId` de todos los candidatos.
  - Si algún candidato tiene `responsableUsuarioId === null` o el tamaño del conjunto es `> 1` → `{ enrutamiento: 'BANDEJA_ADMINISTRACION', responsableUsuarioId: null }`.
  - Si todos comparten el mismo `responsableUsuarioId` no nulo → `{ enrutamiento: 'RESPONSABLE_CARTERA', responsableUsuarioId }`.

#### D. Extensión del patrón **State** (`FacturaState.revertirPago`)
- En `src/domain/billing/factura-state.ts`:
  - Añadir `'revertir_pago'` a `FacturaAccion`.
  - Añadir `RevertirPagoCtx { conciliacionId: string; motivo: string; nuevoSaldoPendienteCents: number; today: BusinessDate }`.
  - En `FacturaStateBase`: `revertirPago` llama a `this.reject(factura, 'revertir_pago')` (`422`).
  - En `PagadaState`: sobrescribe `acciones()` → `['marcar_rectificada', 'revertir_pago']` e implementa `revertirPago(factura, ctx)`:
    - Valida `conciliacionId` no vacío, `motivo.trim().length >= 5`, `nuevoSaldoPendienteCents > 0` y `nuevoSaldoPendienteCents <= factura.importeTotalCents`.
    - Calcula el estado destino: `compareBusinessDates(factura.fechaVencimiento, ctx.today) < 0 ? 'VENCIDA' : 'EMITIDA'`.
    - Devuelve `{ accion: 'revertir_pago', from: 'PAGADA', to, cambios: { estado: to, saldoPendienteCents: ctx.nuevoSaldoPendienteCents, motivoEstado: null }, motivo: ctx.motivo }`.

#### E. Patrón **Facade** (`ConciliacionFacade`)
Expone los casos de uso detrás de `AuthorizationServiceProxy`:
1. `ingestAndProcessPayment(actor, normalizedEvent, ctx, idempotencyKey?)`
2. `listPaymentEvents(actor, query, scope)`
3. `getPaymentEvent(actor, id, ctx)` *(audita `PAYMENT_AMBIGUOUS_ACCESSED` cuando corresponde a `Q-09`)*
4. `reconcileManually(actor, eventId, input, ctx, idempotencyKey?)`
5. `revertReconciliation(actor, reconciliationId, input, ctx, idempotencyKey?)`
6. `getInvoicePaymentSummary(actor, facturaId)`
7. `listIncidents(actor, query, scope)` / `createIncident(...)` / `getIncident(...)` / `updateIncident(...)` / `toggleIncidentRemindersPause(...)` / `resolveIncident(...)`
8. `listBadDebtCases(actor, query, scope)` / `createBadDebtCase(...)` / `getBadDebtCase(...)` / `approveBadDebtCase(...)` / `rejectBadDebtCase(...)`

#### F. Patrón **Observer** (`IncidenciaAutomaticaObserver`)
- Suscrito en `src/worker/composition.ts` (tanto en `createSecurityContainer` como en `createCronBatchRunner`).
- `supports(eventType)`: `eventType === AUDIT_ACTIONS.DELIVERY_EMAIL_BOUNCED || eventType === AUDIT_ACTIONS.BATCH_ITEM_FAILED`.
- Al recibir `DELIVERY_EMAIL_BOUNCED`: si `event.after` contiene `clienteId` y `facturaId`, crea (con `clave_origen_unica = 'REBOTE_EMAIL:' + facturaId` para no duplicar si ya hay una abierta) una `IncidenciaFacturacion` con `origen = 'REBOTE_EMAIL'`, `prioridad = 'ALTA'`, `recordatorios_pausados = 1`.
- Al recibir `BATCH_ITEM_FAILED`: si `event.after` contiene `clienteId`, crea (con `clave_origen_unica = 'BATCH_ERROR:' + claveElemento`) una `IncidenciaFacturacion` con `origen = 'BATCH_ERROR'`, `prioridad = 'ALTA'`, `recordatorios_pausados = 0`.
- Captura errores de unicidad de `clave_origen_unica` silenciosamente para mantener idempotencia absoluta y nunca interferir con el flujo emisor.

### 5.3. Nuevas acciones y entidades de auditoría (`src/domain/security/audit-actions.ts`)
- **Entidades:** `EVENTO_COBRO: 'EventoCobro'`, `CONCILIACION_PAGO: 'ConciliacionPago'`, `DISCREPANCIA_COBRO: 'DiscrepanciaCobro'`, `INCIDENCIA_FACTURACION: 'IncidenciaFacturacion'`, `EXPEDIENTE_INCOBRABLE: 'ExpedienteIncobrable'`.
- **Acciones:** `PAYMENT_EVENT_INGESTED`, `PAYMENT_RECONCILED_AUTO`, `PAYMENT_RECONCILED_MANUAL`, `PAYMENT_DISCREPANCY_DETECTED`, `PAYMENT_AMBIGUOUS_DETECTED`, `PAYMENT_AMBIGUOUS_ACCESSED`, `PAYMENT_RECONCILIATION_REVERTED`, `PAYMENT_DISCREPANCY_RESOLVED`, `INCIDENT_CREATED`, `INCIDENT_UPDATED`, `INCIDENT_RESOLVED`, `BAD_DEBT_REQUESTED`, `BAD_DEBT_APPROVED`, `BAD_DEBT_REJECTED`.

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Rutas y navegación
- `Layout.tsx`: habilitar `{ label: 'Cobros', to: '/cobros', permission: 'payments.read', icon: ... }`.
- `App.tsx`: registrar rutas lazy protegidas por `RequirePermission`:
  - `/cobros` (`payments.read`) → `PaymentsPage`
  - `/cobros/:id` (`payments.read`) → `PaymentEventDetailPage`

### 6.2. Vistas y acciones principales
1. **`PaymentsPage.tsx` (`/cobros`)** con 4 pestañas limpias y responsivas:
   - **Movimientos y Conciliación:** tabla paginada filtrable por estado (`PENDIENTE`, `CON_DISCREPANCIA`, `CONCILIADO`), origen (`BANK_TRANSFER`, `PAYMENT_GATEWAY`), enrutamiento (`RESPONSABLE_CARTERA`, `BANDEJA_ADMINISTRACION`) y búsqueda por referencia/concepto. Badges diferenciados para `PAGO_INFERIOR`, `PAGO_SUPERIOR`, `REFERENCIA_AMBIGUA` y bandeja de administración (`Q-09`).
   - **Simulador de Banco / Pasarela** *(visible solo si `hasPermission('payments.ingest')`)*: formulario para inyectar un evento vía `BankTransferPaymentAdapter` o `SimulatedGatewayAdapter`, más **4 botones de escenario rápido demo** (pre-rellenando el formulario con datos sintéticos sobre una factura abierta seleccionable: *Coincidencia exacta*, *Pago parcial*, *Sobrepago* y *Referencia ambigua*). Botón deshabilitado con estado «Procesando…» y cabecera `Idempotency-Key` (`NFR-24`).
   - **Incidencias de Facturación:** listado paginado filtrable por estado, prioridad, origen y pausa de recordatorios, con botón «Nueva incidencia», edición, resolución y control de pausa de recordatorios (el toggle de pausa solo se habilita si `hasPermission('communications.pause_reminders')`, `RB-02`).
   - **Expedientes Incobrables:** listado paginado filtrable por estado (`PENDIENTE`, `APROBADO`, `RECHAZADO`), mostrando importe incobrable, solicitante, justificación y botones «Aprobar y declarar incobrable» (con modal de confirmación explícita irreversible `FR-42`/`FR-81` y aviso si aplica `RB-07`) y «Rechazar» solo para `ADMINISTRADOR`/`SUPERADMINISTRADOR`.
2. **`PaymentEventDetailPage.tsx` (`/cobros/:id`):**
   - Resumen del movimiento (`origenPago`, `referenciaTransaccion`, `fechaCobro`, `importe`, `importeImputado`, `importeDisponible`, `estado`, `estrategiaAplicada`, `enrutamientoAlerta`).
   - Tarjeta de discrepancia activa (si existe) y tabla de candidatos detectados con enlace a cada factura.
   - Panel de **Conciliación manual** (cuando `importeDisponible > 0` y el actor tiene `payments.reconcile`): permite seleccionar 1..N facturas abiertas de la misma divisa, indicar el importe en euros/divisa (convertido a céntimos enteros en el cliente) y el motivo, validando en vivo sin perder datos si hay error (`NFR-49`).
   - Historial de conciliaciones (activas y revertidas/desvinculadas con motivo, autor y fecha `NFR-39`), con botón «Revertir / Desvincular» (solo `payments.revert`) que abre modal de confirmación explícita y motivo obligatorio.
3. **Integración en `InvoiceDetailPage.tsx` (`/facturacion/:id`):**
   - Tarjeta **Cobros y conciliaciones**: muestra `saldoPendiente`, total cobrado, justificante exacto de pago (`NFR-31`) y tabla de conciliaciones (incluyendo revertidas).
   - Tarjeta **Incidencias asociadas**: incidencias abiertas/resueltas de la factura y acceso rápido para crear una incidencia.
   - Acción **Solicitar declaración de incobrable** (visible cuando la factura está `EMITIDA` o `VENCIDA` con `saldoPendienteCents > 0` y no tiene expediente activo), abriendo modal de solicitud (`FR-62`, `RB-22`).

### 6.3. Estados obligatorios y accesibilidad
- Esqueletos de carga (`TableSkeleton`), estados vacíos informativos con acción primaria contextual, mensajes de error claros sin borrar el formulario (`NFR-49`), confirmaciones explícitas en acciones irreversibles/sensibles (declarar incobrable, revertir conciliación, `FR-42`, `FR-81`), deshabilitación de botones en envío (`NFR-24`) y diseño 100 % responsive escritorio + móvil sin depender de *hover* (`NFR-02`, `NFR-48`).

---

## 7. Definition of Done (DoD)

- [ ] **Invariantes de `AGENTS.md`:** todos los importes y diferencias en céntimos enteros (`INTEGER`, `src/shared/money.ts`); fechas contables en `BusinessDate` y auditoría en UTC ISO-8601 (`src/shared/datetime.ts`); cero ediciones físicas sobre facturas emitidas ni borrados de conciliaciones/expedientes; compatibilidad 100 % V8 isolate; cero datos reales ni integraciones externas reales.
- [ ] **Persistencia y migración:** `migrations/0010_payments_reconciliation_incidents.sql` aplica limpiamente con `npm run db:migrate:local`; `src/infrastructure/db/schema/payments.ts` refleja 1:1 la migración; `npm run db:seed:local` es idempotente y no altera datos de `SLICE-01`..`SLICE-08`.
- [ ] **Patrones GoF reales y verificables:**
  - `Adapter`: `BankTransferPaymentAdapter` y `SimulatedGatewayAdapter` sobre `IPaymentEventSource`.
  - `Strategy`: `ConciliacionPorReferenciaStrategy`, `ConciliacionExactaStrategy` y `ConciliacionStrategyChain` sobre `IConciliacionStrategy`.
  - `Facade`: `ConciliacionFacade` detrás de `AuthorizationServiceProxy`.
  - `State`: `PagadaState.revertirPago` en `FacturaState` sin `if/switch` en servicios.
  - `Observer`: `IncidenciaAutomaticaObserver` suscrito en `DomainEventBus`.
- [ ] **Seguridad y reglas de negocio:**
  - RBAC y cartera estrictos en todos los endpoints (`/api/v1/payments/*`, `/api/v1/integrations/payments/webhook`, `/api/v1/incidents/*`, `/api/v1/bad-debt-cases/*`).
  - `Q-09`: `LECTOR` bloqueado (`403` + `AUTHZ_DENIED`) en cobros de `BANDEJA_ADMINISTRACION` o de otras carteras; acceso a cobros ambiguos auditado (`PAYMENT_AMBIGUOUS_ACCESSED`).
  - `RB-02`: `LECTOR` no puede pausar/reanudar recordatorios desde incidencias (`403`).
  - `RB-07`: autoaprobación de `ExpedienteIncobrable` por encima de `umbral_autoaprobacion_cents` rechazada con `403`.
  - `RB-22` / `Q-07`: `INCOBRABLE` nunca marca `PAGADA` ni pone a cero el saldo pendiente; `PAGADA` exige conciliación verificada.
  - `RB-23`, `RB-24`, `Q-04`: cobros ambiguos nunca se asignan por azar; pagos parciales y sobrepagos nunca marcan `PAGADA` automáticamente.
  - `NFR-39`: reversión conserva el registro de conciliación como `REVERTIDA`/`DESVINCULADA` y restaura saldo/estado de la factura.
- [ ] **UI completa y responsive:** `/cobros`, `/cobros/:id` y tarjetas en `/facturacion/:id` operativas para los 3 roles en escritorio y móvil.
- [ ] **Verificaciones técnicas en verde (cero errores y cero regresiones):**
  - `npm run db:migrate:local`
  - `npm run db:seed:local`
  - `npm run typecheck`
  - `npm test` (todos los tests previos + los nuevos de `SLICE-09`)
  - `npm run build`

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio (`tests/domain/payments.test.ts` y extensión `tests/domain/factura-state.test.ts`)
1. **Adapters (`BankTransferPaymentAdapter`, `SimulatedGatewayAdapter`):**
   - Normalización exacta de campos heterogéneos y extracción automática de `FAC-2026-000001` desde `concepto`/`description` cuando no llega `referenciaFactura`.
   - Conversión de `settledAt` ISO-8601 UTC con zona horaria a `BusinessDate` UTC (`NFR-50`) sin desplazamiento por zona local.
2. **Estrategias de conciliación (`ConciliacionPorReferenciaStrategy`, `ConciliacionExactaStrategy`, `ConciliacionStrategyChain`):**
   - Referencia exacta + importe igual al saldo → `EXACT_MATCH`.
   - Referencia exacta + pago parcial (`1 céntimo` menos que el saldo) → `PARTIAL_PAYMENT` con `saldoRestanteCents = 1` (`RB-24`, `Q-04`).
   - Referencia exacta + sobrepago (`1 céntimo` más que el saldo) → `OVERPAYMENT` con `excesoCents = 1` (`FR-64`, `Q-04`).
   - Referencia exacta + divisa distinta (`USD` vs `EUR`) → `AMBIGUOUS` (jamás concilia cruzando divisas).
   - Sin referencia + 1 única factura abierta con importe exacto → `EXACT_MATCH`.
   - Sin referencia + 2 facturas abiertas con el mismo importe exacto → `AMBIGUOUS` con ambos candidatos (`RB-23`), jamás elige una al azar.
   - Sin referencia + 2 facturas con mismo importe pero `ordenanteIdFiscal` coincide con una sola → `EXACT_MATCH`.
   - Sin referencia + 0 coincidencias → `AMBIGUOUS` sin candidatos.
3. **Enrutamiento `Q-09` (`resolveAmbiguousAlertRouting`):**
   - 2 candidatos de clientes con el mismo `responsableUsuarioId` → `RESPONSABLE_CARTERA` con ese usuario.
   - 2 candidatos de carteras distintas → `BANDEJA_ADMINISTRACION` (`responsableUsuarioId = null`).
   - 1 candidato sin responsable asignado (`null`) o 0 candidatos → `BANDEJA_ADMINISTRACION`.
4. **Reglas de conciliación manual y `FacturaState.revertirPago`:**
   - Rechaza imputación que exceda `importeDisponibleCents` del cobro o `saldoPendienteCents` de la factura (`422`).
   - `PagadaState.revertirPago`: si `fechaVencimiento >= today` vuelve a `EMITIDA`; si `fechaVencimiento < today` vuelve a `VENCIDA`; rechaza motivo `< 5` caracteres o `nuevoSaldoPendienteCents <= 0` (`422`).
   - `EmitidaState`, `BorradorState`, `IncobrableState` rechazan `revertirPago` (`422`).
5. **Reglas de incidencias e incobrables:**
   - Matriz de transiciones de `EstadoIncidencia` (válidas e inválidas).
   - `isForbiddenBadDebtSelfApproval`: bloquea si `solicitanteId === aprobadorId` y `importeMonedaBaseCents > umbralAutoaprobacionCents`; permite si `<= umbral` o si aprueba otro Administrador (`RB-07`).

### 8.2. Tests de integración Workers/D1 (`tests/integration/payments-reconciliation.test.ts`, `tests/integration/incidents-bad-debt.test.ts`)
1. **Webhook y Simulador + 4 escenarios deterministas:**
   - **Exacto:** `POST /api/v1/integrations/payments/webhook` (`BANK_TRANSFER`) con referencia e importe exacto → `201`, `EventoCobro = CONCILIADO`, `ConciliacionPago = ACTIVA (AUTOMATICA)`, `Factura = PAGADA`, `saldo_pendiente_cents = 0`, auditoría `PAYMENT_RECONCILED_AUTO` e `INVOICE_MARKED_PAID`.
   - **Pago parcial (`RB-24`, `Q-04`):** `POST /api/v1/payments/events/simulate` (`PAYMENT_GATEWAY`) con importe menor → `201`, `EventoCobro = CON_DISCREPANCIA`, `ConciliacionPago = ACTIVA`, `Factura` permanece `EMITIDA`/`VENCIDA` con `saldo_pendiente_cents` reducido exactamente al céntimo, `DiscrepanciaCobro(PAGO_INFERIOR)` creada e `IncidenciaFacturacion` abierta automáticamente.
   - **Sobrepago (`FR-64`, `Q-04`):** cobro mayor que el saldo → `201`, `Factura` **NO** pasa a `PAGADA`, `DiscrepanciaCobro(PAGO_SUPERIOR)` creada con el exceso exacto e `IncidenciaFacturacion` abierta.
   - **Ambiguo (`RB-23`, `Q-09`):** dos facturas abiertas de carteras distintas con el mismo importe → cobro retenido con `enrutamiento_alerta = 'BANDEJA_ADMINISTRACION'`; `LECTOR` recibe `403` (+ `AUTHZ_DENIED` en auditoría) al intentar consultarlo o conciliarlo; `ADMINISTRADOR` accede (`200`) generando `PAYMENT_AMBIGUOUS_ACCESSED` en auditoría y lo concilia manualmente (`PAYMENT_RECONCILED_MANUAL`).
   - **Ambiguo en misma cartera (`Q-09`):** dos facturas del mismo responsable → `enrutamiento_alerta = 'RESPONSABLE_CARTERA'`, accesible y conciliable por ese `LECTOR`, bloqueado (`403`) para otro `LECTOR`.
2. **Idempotencia y duplicados:**
   - Reenvío con misma `Idempotency-Key` y mismo cuerpo devuelve la respuesta original sin duplicar filas; misma clave con distinto cuerpo devuelve `409`.
   - Reenvío con mismo `(origen_pago, referencia_transaccion)` sin clave de idempotencia devuelve `409`.
3. **Conciliación manual, concurrencia optimista (`409`) y reversión (`NFR-39`):**
   - Imputación manual parcial/total en una o varias facturas, validación de `version` (`409` en colisión).
   - `POST /api/v1/payments/reconciliations/:id/revert` por `LECTOR` → `403`; por `ADMINISTRADOR` → `200`, fila en `conciliaciones_pago` pasa a `REVERTIDA` (verificando que el trigger SQL impide `DELETE`), `Factura` regresa de `PAGADA` a `EMITIDA`/`VENCIDA` con saldo restaurado, y `EventoCobro` recupera `importe_disponible_cents`.
4. **Incidencias de facturación, pausa de recordatorios (`FR-61`, `RB-02`) y `IncidenciaAutomaticaObserver` (`RB-20`):**
   - `LECTOR` crea y actualiza incidencia sobre cliente de su cartera (`201`/`200`), bloqueado en cliente ajeno (`403`) y bloqueado al intentar pausar recordatorios (`403`, `RB-02`).
   - `ADMINISTRADOR` pausa recordatorios desde la incidencia → actualiza `facturas_control_comunicacion.recordatorios_pausados = 1` con `motivo_pausa = 'INCIDENCIA'` y `fecha_revision`, sin alterar `saldo_pendiente_cents`; al resolver con `reanudarRecordatorios: true` los reanuda.
   - Rebote de correo en `SLICE-07` (`*@bounce.test`) dispara automáticamente `IncidenciaAutomaticaObserver` creando una `IncidenciaFacturacion` con `origen = 'REBOTE_EMAIL'`.
5. **Expedientes de deuda incobrable (`FR-62`, `RB-07`, `RB-22`, `Q-07`):**
   - `LECTOR` solicita expediente sobre factura abierta de su cartera (`201`, `PENDIENTE`); duplicado simultáneo devuelve `409`.
   - `ADMINISTRADOR` que solicitó un expediente por encima de `umbral_autoaprobacion_cents` intenta aprobarlo → `403` (`RB-07` + `AUTHZ_DENIED`); otro `ADMINISTRADOR` o `SUPERADMINISTRADOR` lo aprueba → `200`, `Factura` pasa a `INCOBRABLE` (con `saldo_pendiente_cents > 0`, jamás `PAGADA`), auditoría `BAD_DEBT_APPROVED` e `INVOICE_MARKED_UNCOLLECTIBLE`.
   - Rechazo con motivo devuelve `200`, expediente `RECHAZADO` y factura intacta.

### 8.3. Guion breve de verificación manual en local (`npm run dev`)
1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Iniciar sesión como `admin@turbineh.com` (`TurbineH!2026`) y abrir **Cobros** (`/cobros`):
   - Verificar en **Movimientos y Conciliación** el cobro ambiguo seed en `BANDEJA_ADMINISTRACION`.
   - Ir a **Simulador de Banco / Pasarela** y probar los 4 escenarios rápidos sobre facturas abiertas: observar cómo el cobro exacto marca la factura `PAGADA` (con justificante visible en `/facturacion/:id`), el parcial reduce el saldo y abre incidencia, el sobrepago retiene la factura sin saldarla y el ambiguo enruta según cartera (`Q-09`).
   - Entrar al detalle de una conciliación y ejecutar **Revertir conciliación** con motivo; comprobar en `/facturacion/:id` que la factura regresa a `EMITIDA`/`VENCIDA` y el historial inmutable queda visible.
   - Abrir la pestaña **Incidencias**, crear una incidencia con pausa de recordatorios y verificar el estado en la factura.
   - En `/facturacion/:id` de una factura abierta, solicitar declaración de incobrable, aprobarla (con otro usuario administrador si supera el umbral) y verificar el estado `INCOBRABLE` diferenciado de `PAGADA`.
3. Iniciar sesión como `lector@turbineh.com` y comprobar que no ve el simulador ni cobros de `BANDEJA_ADMINISTRACION`, no puede pausar recordatorios ni revertir conciliaciones, y sí puede gestionar incidencias y solicitar incobrables sobre su cartera.
