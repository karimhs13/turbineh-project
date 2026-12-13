# SLICE-07 — Comunicaciones, Calendario Laboral, Plantillas y Simuladores (Email + WhatsApp)

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-07` — Comunicaciones, Calendario Laboral, Plantillas y Simuladores (Email + WhatsApp) |
| **Dependencias previas** | `SLICE-01` (Cloudflare Workers, D1, R2 `STORAGE`, `money.ts` en céntimos enteros, `datetime.ts` en UTC y `BusinessDate`), `SLICE-02` (autenticación `@turbineh.com`, sesiones `HttpOnly`, RBAC jerárquico, `AuthorizationServiceProxy`, `DomainEventBus` + `AuditoriaObserver`), `SLICE-03` (`clientes`, `personas_contacto` con `telefono`/`telefono_valido`, `clientes_contactos` con `rol = 'FACTURACION'`, `idioma`, `activo`, `consentimiento_whatsapp`, `clientScopeCondition()`), `SLICE-05` (`facturas` con `estado_entrega`, `Factura.recalcularEstadoEntrega()`, `configuracion_emisor`, `idempotency_keys`, `FacturacionFacade`) y `SLICE-06` (`documentos` con `FACTURA_PDF` inmutable en R2, `SecureDocumentProxy`, `InvoiceDetailPage` y `EmissionModal`) |
| **Módulos UML cubiertos** | **Módulo 7 — Automatización, Comunicaciones y Configuración Global (Comunicaciones y Calendario)** (`CalendarioLaboral`, `PlantillaNotificacion`, `TipoPlantilla`, `RegistroEnvio`, `IntentoEnvio`, `CanalEnvio`, `EstadoEnvio`) + **Módulo 4** (`Factura.estadoEntrega`, `EstadoEntrega`, `Factura.recalcularEstadoEntrega()`) + **Módulo 1** (extensión de `PERMISOS`, `Rol`, `AuthorizationServiceProxy` y `RegistroAuditoria`) |
| **Requisitos y reglas trazados** | `FR-09` *(envío de facturas emitidas por correo electrónico al cliente y registro del resultado)*, `FR-20` *(tests automatizados de calendario laboral, entregas, rebotes y permisos)*, `FR-28` *(gestión de calendario laboral básico por Administrador/Superadministrador, fines de semana y festivos)*, `FR-32` *(ausencia de canal utilizable no impide emitir la factura y deja entrega `PENDIENTE`; evaluación separada de Email y WhatsApp exigiendo teléfono válido y consentimiento)*, `FR-38` *(observabilidad de estado de envío sin simular estados no confirmados)*, `FR-45` *(múltiples contactos de facturación activos y trazabilidad individual sin perder histórico al desactivar contactos)*, `FR-50` *(estado de entrega del PDF `PENDIENTE`, `ENTREGADA`, `PARCIAL`, `FALLIDA` separado del estado contable)*, `FR-59` *(canales configurables, intentos/reintentos, protocolo de rebote de correo con aviso complementario simulado por WhatsApp sin acreditar entrega del PDF)*, `FR-74` *(concurrencia optimista en calendario y plantillas)*, `FR-75` *(auditoría inmutable)*, `FR-79` *(previsualización y envío de pruebas antes de activar cambios en plantillas)*, `FR-80` *(plantillas con variables parametrizables, validación de variables, historial de versiones e idioma por contacto)*, `NFR-01`, `NFR-02`, `NFR-04`, `NFR-05` *(evitar avisos duplicados mediante claves de idempotencia)*, `NFR-08`, `NFR-20` *(calendario laboral interno sin APIs externas)*, `NFR-24` *(idempotencia y deshabilitación de botones)*, `NFR-27` *(solo datos y simuladores sintéticos)*, `NFR-31` *(automatización explicable)*, `NFR-38` *(reintentos sin duplicar factura ni reasignar número de serie)*, `NFR-45`, `NFR-46`, `NFR-48`, `NFR-49`, `NFR-50`, `RB-01`, `RB-02` *(gestión de pausas de recordatorios exclusiva de roles administrativos)*, `RB-03` *(aplazamiento automático al primer día laborable posterior si cae en fin de semana o festivo)*, `RB-09` *(email operativo sin uso comercial; canales alternativos exigen consentimiento explícito)*, `RB-13` *(snapshot fijo e inmutable de nombre y dirección receptora en cada envío)*, `RB-20` *(rebote no marca entrega; pausa automática de recordatorios; contingencia WhatsApp permitida durante pausa; rebote individual no invalida otras entregas confirmadas)*, `RB-28`, `RB-32` *(comentarios internos nunca incluidos en comunicaciones al cliente)*, `Q-10` *(cálculo exacto de `EstadoEntrega` con múltiples destinatarios; WhatsApp nunca cuenta como entrega del PDF)*, `A-12`, `A-17` |
| **Patrones GoF en este slice** | **Factory Method** (`NotifierFactory` con `EmailNotifierFactory` y `WhatsAppNotifierFactory` + `NotifierFactoryRegistry`), **Adapter** (`SimulatedEmailAdapter` y `SimulatedWhatsAppAdapter` adaptando simuladores deterministas hacia `INotificationChannel`), **Decorator** (`BusinessDayDeferredNotifierDecorator`, `RetryNotifierDecorator` y `AttemptLoggingNotifierDecorator` componibles sobre `INotifier`), **Observer** (`EntregaEstadoObserver` suscrito a `DomainEventBus` junto a `AuditoriaObserver`) y **Facade** (`ComunicacionesFacade` coordinando calendario, plantillas, envíos, reintentos y contingencia WhatsApp) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Dotar a **InvoiceH** de un **motor de comunicaciones determinista, trazable y tolerante a fallos** (100 % simulado, sin dependencias externas ni costes) que cubra:
1. **`CalendarioLaboral`** configurable por año y país (`FR-28`, `NFR-20`, `RB-03`), con cálculo puro de días hábiles y aplazamiento automático al primer día laborable inmediatamente posterior ante fines de semana y festivos.
2. **`PlantillaNotificacion`** parametrizable por `codigo`, `canal` (`EMAIL` | `WHATSAPP`) e `idioma` (`es`, `en`, `fr`, `de`, `pt`, `it`), con validación estricta de variables (`{{...}}`), historial inmutable de versiones, previsualización en vivo y envío de pruebas simuladas (`FR-79`, `FR-80`).
3. **Motor de envío con patrones GoF reales** (`Factory Method` + `Adapter` + `Decorator` + `Observer` + `Facade`):
   - Despacho de facturas emitidas a todos los contactos de facturación activos del cliente (`FR-09`, `FR-45`), congelando el snapshot del destinatario (`RB-13`) y manteniendo el número de factura intacto en cualquier reintento (`NFR-38`).
   - Simuladores deterministas de **Email** y **WhatsApp** con reglas claras para demostrar entrega correcta, fallo transitorio recuperable en reintento, rebote permanente (`*@bounce.test`) y fallo de conector.
   - **Protocolo de contingencia por rebote (`FR-59`, `RB-20`, `Q-10`):** al confirmarse el rebote del correo de un destinatario, la factura no se marca como entregada para ese destinatario, se pausan automáticamente los recordatorios de esa factura, se emite evento auditable `DELIVERY_EMAIL_BOUNCED` y se dispara automáticamente un aviso complementario por WhatsApp simulado si el destinatario tiene teléfono válido y consentimiento registrado en ese cliente (`RB-09`), dejando constancia explícita de que **WhatsApp no acredita la entrega del PDF**.
   - **Recálculo automático de `facturas.estado_entrega` (`Q-10`, `FR-50`)** vía `EntregaEstadoObserver` reutilizando `Factura.recalcularEstadoEntrega()`.
4. **Módulo de observabilidad de envíos (`FR-38`)** y gestión desde la ficha de factura y la nueva sección **Comunicaciones**.

### 2.2. Qué entra exactamente en `SLICE-07`
1. **Persistencia D1 y esquema Drizzle (migración `0008`):**
   - Migración `migrations/0008_communications_calendar.sql` y esquema `src/infrastructure/db/schema/communications.ts` (re-exportado en `src/infrastructure/db/schema/index.ts`) con 7 tablas:
     - `calendarios_laborales` y `festivos_calendario`.
     - `plantillas_notificacion` y `plantillas_notificacion_versiones` (con triggers de inmutabilidad en versiones).
     - `registros_envio` (con triggers de inmutabilidad de snapshot `RB-13` y prohibición de borrado físico).
     - `intentos_envio` (estrictamente *append-only* mediante triggers SQLite).
     - `facturas_control_comunicacion` (estado de pausa de recordatorios por factura: automática por rebote `RB-20` o manual por `ADMINISTRADOR`+ `RB-02`).
   - Actualización idempotente de `seeds/seed.sql` (`schema_version = '0008'`):
     - Calendario laboral de España `2026` y `2027` (`ES`) con fines de semana (`[0, 6]`) y festivos nacionales sintéticos/estándar (incluyendo `2026-12-25`, `2027-01-01`, `2027-01-06`, etc.).
     - Plantillas iniciales activas (`v1`) en `es` y `en` para: `FACTURA_EMITIDA` (`CONFIRMACION`, `EMAIL`), `RECORDATORIO_EMISION` (`RECORDATORIO`, `EMAIL`), `RECORDATORIO_PRE_VENCIMIENTO_3D` (`RECORDATORIO`, `EMAIL`), `RECORDATORIO_PRE_VENCIMIENTO_1D` (`RECORDATORIO`, `EMAIL`), `RECORDATORIO_IMPAGO` (`RECORDATORIO`, `EMAIL`) y `CONTINGENCIA_REBOTE_WHATSAPP` (`AVISO`, `WHATSAPP`).
     - Un contacto de facturación adicional en el cliente demo `Norte Solar Energía` con email `*@bounce.test`, `telefono_valido = 1` y `consentimiento_whatsapp = 1` (o escenario sintético en `seed.sql`) para poder demostrar en vivo la entrega `PARCIAL` + rebote + contingencia WhatsApp (`Q-10`, `FR-59`) en un solo clic.
2. **Dominio puro y patrones GoF (`src/domain/automation/` y `src/infrastructure/simulators/`):**
   - `CalendarioLaboral` (`src/domain/automation/calendario-laboral.ts`): `esDiaHabil(fecha)`, `calcularSiguienteDiaHabil(fecha)`, `validarFestivo(fecha)`.
   - `PlantillaNotificacion` (`src/domain/automation/plantilla-notificacion.ts`): catálogo cerrado `ALLOWED_TEMPLATE_VARIABLES`, parser/validador de `{{variable}}`, renderizado determinista con contexto de factura/contacto (excluyendo expresamente cualquier comentario interno `RB-32`) y resolución de idioma con fallback a `es`.
   - Contratos `INotificationChannel` e `INotifier` (`src/domain/automation/notifier.ts`).
   - **Factory Method:** `NotifierFactory`, `EmailNotifierFactory`, `WhatsAppNotifierFactory` y `NotifierFactoryRegistry` (`src/domain/automation/notifier-factory.ts`).
   - **Decorator:** `BusinessDayDeferredNotifierDecorator`, `RetryNotifierDecorator` y `AttemptLoggingNotifierDecorator` (`src/domain/automation/notifier-decorators.ts`).
   - **Adapter:** `SimulatedEmailAdapter` y `SimulatedWhatsAppAdapter` (`src/infrastructure/simulators/simulated-email-adapter.ts` y `simulated-whatsapp-adapter.ts`).
   - Regla pura de cálculo de `EstadoEntrega` a partir de registros de envío de factura (`src/domain/automation/delivery-status.ts`), conectada directamente a `Factura.recalcularEstadoEntrega()`.
3. **Aplicación, eventos y Fachada (`src/application/communications/`, `src/application/events/`, `src/application/facades/`):**
   - `EntregaEstadoObserver` (`src/application/events/entrega-estado-observer.ts`) suscrito al `DomainEventBus` en `src/worker/composition.ts`.
   - `ComunicacionesFacade` (`src/application/facades/comunicaciones-facade.ts`) protegida tras `AuthorizationServiceProxy`.
   - Extensión retrocompatible de `POST /api/v1/invoices/:id/emit` en `FacturacionFacade`: acepta `enviarAutomaticamente?: boolean` (por defecto `false` si se omite en API para preservar el 100 % de tests existentes de `SLICE-05`/`SLICE-06`; cuando es `true`, invoca `ComunicacionesFacade.sendInvoice()` dentro de `try/catch` para cumplir `A-17`).
4. **Contratos REST (Hono) y validación (Zod):**
   - Nuevos módulos de rutas en `src/worker/routes/communications.ts`, `templates.ts` y `calendar.ts` montados bajo `/api/v1/communications`, `/api/v1/templates` y `/api/v1/calendar`, además de `POST /api/v1/invoices/:id/send`, `GET /api/v1/invoices/:id/deliveries`, `POST /api/v1/invoices/:id/reminders/pause` y `POST /api/v1/invoices/:id/reminders/resume` en `src/worker/routes/invoices.ts`.
   - Esquemas Zod compartidos en `src/shared/schemas/communications.ts`, `templates.ts` y `calendar.ts`.
5. **Interfaz React + Tailwind CSS responsive:**
   - Nueva entrada en la barra lateral **«Comunicaciones»** (`/comunicaciones`) con subnavegación en 3 vistas: **Envíos y observabilidad** (`/comunicaciones`), **Plantillas** (`/comunicaciones/plantillas`) y **Calendario laboral** (`/comunicaciones/calendario`).
   - Integración en `InvoiceDetailPage` (`/facturacion/:id`): tarjeta de comunicaciones/entregas con envío manual, vista previa de destinatarios, línea de intentos, reintento sin duplicar factura y control de pausa de recordatorios por rebote.
   - Integración en `EmissionModal`: checkbox opcional «Enviar automáticamente por correo al emitir».

### 2.3. Qué queda explícitamente FUERA de `SLICE-07`
- **NO** implementar `TareaBatchTemplate`, `FacturacionMensualBatch`, `RecordatoriosPagoBatch`, programación automática por cadencia (`D-3`, `D-1`, `+2d`) ni ejecución en `scheduled()` de Cron (corresponde a `SLICE-08`). *Nota:* las plantillas de recordatorio y la tabla `facturas_control_comunicacion` se crean aquí listas para que `SLICE-08` las consuma sin cambios de esquema.
- **NO** implementar `IncidenciaFacturacion` ni `NotificacionInterna` en BD (corresponde a `SLICE-09` y `SLICE-10`). En `SLICE-07`, un rebote de email pausa los recordatorios en `facturas_control_comunicacion`, dispara la contingencia WhatsApp si aplica y publica el evento `DELIVERY_EMAIL_BOUNCED` en `DomainEventBus` (auditable hoy y listo para que `SLICE-09`/`SLICE-10` suscriban sus observadores).
- **NO** implementar `EventoCobro`, `ConciliacionPago`, `DiscrepanciaCobro` ni `ExpedienteIncobrable` (`SLICE-09`).
- **NO** implementar `ConfiguracionEmisor` editable ni cierre de `PeriodoContable` (`SLICE-12`).
- **NO** conectar con proveedores reales de SMTP, SendGrid, Resend, Twilio o Meta WhatsApp Cloud API (`A-12`, Invariante #10).
- **NO** romper ni degradar el comportamiento ni los tests existentes de `SLICE-01`..`SLICE-06`.

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0008_communications_calendar.sql`)

> **Nota sobre numeración:** el repositorio contiene `0001_init_system.sql` hasta `0007_documents_credit_notes.sql`, por lo que esta migración debe nombrarse exactamente `migrations/0008_communications_calendar.sql`.

```sql
-- Migración 0008: Módulo 7 (Comunicaciones y Calendario Laboral)
-- Tablas: calendarios_laborales, festivos_calendario, plantillas_notificacion,
-- plantillas_notificacion_versiones, registros_envio, intentos_envio y
-- facturas_control_comunicacion, con triggers de inmutabilidad y append-only.
-- Convenciones: fechas contables/hábiles en BusinessDate (YYYY-MM-DD), marcas temporales en ISO-8601 UTC.

-- 1. Calendario Laboral (FR-28, NFR-20, RB-03)
CREATE TABLE IF NOT EXISTS calendarios_laborales (
  id TEXT PRIMARY KEY,
  anio INTEGER NOT NULL CHECK (anio BETWEEN 2020 AND 2100),
  pais TEXT NOT NULL CHECK (length(pais) = 2),
  nombre TEXT NOT NULL,
  -- JSON array de días de la semana no laborables (0 = Domingo .. 6 = Sábado). Por defecto [0,6].
  dias_no_laborables_json TEXT NOT NULL DEFAULT '[0,6]',
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (anio, pais)
);

CREATE INDEX IF NOT EXISTS idx_calendarios_pais_anio ON calendarios_laborales(pais, anio, activo);

-- 2. Festivos por Calendario Laboral (FR-28, RB-03)
CREATE TABLE IF NOT EXISTS festivos_calendario (
  id TEXT PRIMARY KEY,
  calendario_id TEXT NOT NULL REFERENCES calendarios_laborales(id) ON DELETE CASCADE,
  fecha TEXT NOT NULL,
  nombre TEXT NOT NULL,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  UNIQUE (calendario_id, fecha)
);

CREATE INDEX IF NOT EXISTS idx_festivos_calendario_fecha ON festivos_calendario(calendario_id, fecha);

-- 3. Plantillas de Notificación (FR-79, FR-80)
CREATE TABLE IF NOT EXISTS plantillas_notificacion (
  id TEXT PRIMARY KEY,
  codigo TEXT NOT NULL CHECK (
    codigo IN (
      'FACTURA_EMITIDA',
      'RECORDATORIO_EMISION',
      'RECORDATORIO_PRE_VENCIMIENTO_3D',
      'RECORDATORIO_PRE_VENCIMIENTO_1D',
      'RECORDATORIO_IMPAGO',
      'CONTINGENCIA_REBOTE_WHATSAPP'
    )
  ),
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('RECORDATORIO', 'AVISO', 'CONFIRMACION')),
  canal TEXT NOT NULL CHECK (canal IN ('EMAIL', 'WHATSAPP')),
  idioma TEXT NOT NULL CHECK (idioma IN ('es', 'en', 'fr', 'de', 'pt', 'it')),
  asunto TEXT,
  contenido TEXT NOT NULL,
  version_actual INTEGER NOT NULL DEFAULT 1 CHECK (version_actual >= 1),
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  actualizado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (codigo, canal, idioma)
);

CREATE INDEX IF NOT EXISTS idx_plantillas_lookup ON plantillas_notificacion(codigo, canal, idioma, activa);
CREATE INDEX IF NOT EXISTS idx_plantillas_tipo_canal ON plantillas_notificacion(tipo, canal, activa);

-- 4. Historial Inmutable de Versiones de Plantilla (FR-80)
CREATE TABLE IF NOT EXISTS plantillas_notificacion_versiones (
  id TEXT PRIMARY KEY,
  plantilla_id TEXT NOT NULL REFERENCES plantillas_notificacion(id) ON DELETE CASCADE,
  numero_version INTEGER NOT NULL CHECK (numero_version >= 1),
  asunto TEXT,
  contenido TEXT NOT NULL,
  motivo_cambio TEXT NOT NULL,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  UNIQUE (plantilla_id, numero_version)
);

CREATE INDEX IF NOT EXISTS idx_plantillas_versiones_plantilla
  ON plantillas_notificacion_versiones(plantilla_id, numero_version DESC);

-- 5. Registro de Envíos (FR-09, FR-38, FR-45, FR-59, RB-13, Q-10)
CREATE TABLE IF NOT EXISTS registros_envio (
  id TEXT PRIMARY KEY,
  factura_id TEXT REFERENCES facturas(id),
  cliente_id TEXT REFERENCES clientes(id),
  persona_contacto_id TEXT REFERENCES personas_contacto(id),
  plantilla_id TEXT REFERENCES plantillas_notificacion(id),
  plantilla_version INTEGER,
  -- Referencia preparada para SLICE-08 (tareas_batch).
  tarea_batch_id TEXT,
  clave_aviso TEXT NOT NULL CHECK (
    clave_aviso IN (
      'FACTURA_EMITIDA',
      'RECORDATORIO_EMISION',
      'RECORDATORIO_PRE_VENCIMIENTO_3D',
      'RECORDATORIO_PRE_VENCIMIENTO_1D',
      'RECORDATORIO_IMPAGO',
      'PRUEBA_PLANTILLA'
    )
  ),
  clave_idempotencia TEXT,
  canal TEXT NOT NULL CHECK (canal IN ('EMAIL', 'WHATSAPP')),
  -- Snapshot fijo e inmutable del receptor en el instante del envío (RB-13).
  nombre_destinatario TEXT NOT NULL,
  destinatario TEXT NOT NULL,
  idioma_aplicado TEXT NOT NULL CHECK (idioma_aplicado IN ('es', 'en', 'fr', 'de', 'pt', 'it')),
  asunto_renderizado TEXT,
  contenido_renderizado TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'ENVIADO', 'ENTREGADO', 'FALLIDO')
  ),
  -- Fechas contables YYYY-MM-DD (RB-03).
  fecha_programada TEXT NOT NULL,
  aplazado_desde_fecha TEXT,
  -- Instante UTC ISO-8601 del último intento efectivo.
  fecha_envio TEXT,
  numero_intentos INTEGER NOT NULL DEFAULT 0 CHECK (numero_intentos >= 0),
  resultado_entrega TEXT,
  whatsapp_contingencia_estado TEXT CHECK (
    whatsapp_contingencia_estado IS NULL
    OR whatsapp_contingencia_estado IN (
      'NO_APLICA',
      'ENVIADO',
      'FALLIDO',
      'OMITIDO_SIN_CONSENTIMIENTO',
      'OMITIDO_TELEFONO_INVALIDO'
    )
  ),
  es_prueba INTEGER NOT NULL DEFAULT 0 CHECK (es_prueba IN (0, 1)),
  iniciado_por_usuario_id TEXT REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_registros_envio_idempotencia
  ON registros_envio(clave_idempotencia)
  WHERE clave_idempotencia IS NOT NULL AND es_prueba = 0;

CREATE INDEX IF NOT EXISTS idx_registros_envio_factura
  ON registros_envio(factura_id, clave_aviso, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_registros_envio_cliente
  ON registros_envio(cliente_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_registros_envio_estado_fecha
  ON registros_envio(estado, canal, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_registros_envio_contacto
  ON registros_envio(persona_contacto_id, created_at DESC);

-- 6. Intentos de Envío — append-only (FR-59, NFR-38, CU-23/CU-24)
CREATE TABLE IF NOT EXISTS intentos_envio (
  id TEXT PRIMARY KEY,
  registro_envio_id TEXT NOT NULL REFERENCES registros_envio(id),
  numero_intento INTEGER NOT NULL CHECK (numero_intento >= 1),
  fecha_intento TEXT NOT NULL,
  tipo_intento TEXT NOT NULL CHECK (
    tipo_intento IN (
      'ENVIO_INICIAL',
      'REINTENTO',
      'CONTINGENCIA_WHATSAPP',
      'APLAZADO_FESTIVO',
      'PRUEBA'
    )
  ),
  canal TEXT NOT NULL CHECK (canal IN ('EMAIL', 'WHATSAPP')),
  destino_usado TEXT NOT NULL,
  resultado TEXT NOT NULL CHECK (
    resultado IN (
      'ENTREGADO',
      'ENVIADO',
      'REBOTADO_PERMANENTE',
      'FALLO_TRANSITORIO',
      'ERROR_CONECTOR',
      'APLAZADO',
      'OMITIDO_SIN_CONSENTIMIENTO',
      'OMITIDO_TELEFONO_INVALIDO'
    )
  ),
  codigo_error TEXT,
  detalle_resultado TEXT NOT NULL,
  referencia_externa TEXT,
  ejecutado_por_usuario_id TEXT REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  UNIQUE (registro_envio_id, numero_intento)
);

CREATE INDEX IF NOT EXISTS idx_intentos_envio_registro
  ON intentos_envio(registro_envio_id, numero_intento ASC);
CREATE INDEX IF NOT EXISTS idx_intentos_envio_fecha
  ON intentos_envio(fecha_intento DESC);

-- 7. Control de Pausa de Recordatorios por Factura (RB-02, RB-20, FR-61)
CREATE TABLE IF NOT EXISTS facturas_control_comunicacion (
  factura_id TEXT PRIMARY KEY REFERENCES facturas(id),
  recordatorios_pausados INTEGER NOT NULL DEFAULT 0 CHECK (recordatorios_pausados IN (0, 1)),
  motivo_pausa TEXT CHECK (
    motivo_pausa IS NULL OR motivo_pausa IN ('REBOTE_EMAIL', 'MANUAL', 'INCIDENCIA')
  ),
  detalle_pausa TEXT,
  pausado_en TEXT,
  pausado_por_usuario_id TEXT REFERENCES usuarios(id),
  fecha_revision TEXT,
  reanudado_en TEXT,
  reanudado_por_usuario_id TEXT REFERENCES usuarios(id),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_facturas_control_pausados
  ON facturas_control_comunicacion(recordatorios_pausados, updated_at DESC);

-- === Triggers SQLite de inmutabilidad y trazabilidad histórica (FR-45, FR-59, FR-80, RB-13) ===

CREATE TRIGGER IF NOT EXISTS trg_plantillas_versiones_no_update
BEFORE UPDATE ON plantillas_notificacion_versiones
BEGIN
  SELECT RAISE(ABORT, 'FR-80: El historial de versiones de plantillas es inmutable.');
END;

CREATE TRIGGER IF NOT EXISTS trg_plantillas_versiones_no_delete
BEFORE DELETE ON plantillas_notificacion_versiones
BEGIN
  SELECT RAISE(ABORT, 'FR-80: Prohibida la eliminación física del historial de versiones de plantillas.');
END;

CREATE TRIGGER IF NOT EXISTS trg_registros_envio_snapshot_immutable
BEFORE UPDATE ON registros_envio
WHEN NEW.factura_id IS NOT OLD.factura_id
  OR NEW.cliente_id IS NOT OLD.cliente_id
  OR NEW.persona_contacto_id IS NOT OLD.persona_contacto_id
  OR NEW.clave_aviso <> OLD.clave_aviso
  OR NEW.canal <> OLD.canal
  OR NEW.nombre_destinatario <> OLD.nombre_destinatario
  OR NEW.destinatario <> OLD.destinatario
  OR NEW.idioma_aplicado <> OLD.idioma_aplicado
  OR NEW.es_prueba <> OLD.es_prueba
BEGIN
  SELECT RAISE(ABORT, 'RB-13: El snapshot del destinatario y metadatos de origen de un registro de envío son inmutables.');
END;

CREATE TRIGGER IF NOT EXISTS trg_registros_envio_no_delete
BEFORE DELETE ON registros_envio
BEGIN
  SELECT RAISE(ABORT, 'RB-13/FR-45: Prohibida la eliminación física de registros históricos de envío.');
END;

CREATE TRIGGER IF NOT EXISTS trg_intentos_envio_append_only_update
BEFORE UPDATE ON intentos_envio
BEGIN
  SELECT RAISE(ABORT, 'FR-59: Los intentos de envío son estrictamente append-only y no pueden modificarse.');
END;

CREATE TRIGGER IF NOT EXISTS trg_intentos_envio_append_only_delete
BEFORE DELETE ON intentos_envio
BEGIN
  SELECT RAISE(ABORT, 'FR-59: Prohibida la eliminación física de intentos de envío.');
END;
```

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/communications.ts`)
- Refleja 1:1 las 7 tablas anteriores con sus enums tipados exportados:
  - `CODIGO_PLANTILLA_VALUES = ['FACTURA_EMITIDA', 'RECORDATORIO_EMISION', 'RECORDATORIO_PRE_VENCIMIENTO_3D', 'RECORDATORIO_PRE_VENCIMIENTO_1D', 'RECORDATORIO_IMPAGO', 'CONTINGENCIA_REBOTE_WHATSAPP'] as const`
  - `TIPO_PLANTILLA_VALUES = ['RECORDATORIO', 'AVISO', 'CONFIRMACION'] as const`
  - `CANAL_ENVIO_VALUES = ['EMAIL', 'WHATSAPP'] as const`
  - `ESTADO_ENVIO_VALUES = ['PENDIENTE', 'ENVIADO', 'ENTREGADO', 'FALLIDO'] as const`
  - `CLAVE_AVISO_VALUES = ['FACTURA_EMITIDA', 'RECORDATORIO_EMISION', 'RECORDATORIO_PRE_VENCIMIENTO_3D', 'RECORDATORIO_PRE_VENCIMIENTO_1D', 'RECORDATORIO_IMPAGO', 'PRUEBA_PLANTILLA'] as const`
  - `TIPO_INTENTO_VALUES = ['ENVIO_INICIAL', 'REINTENTO', 'CONTINGENCIA_WHATSAPP', 'APLAZADO_FESTIVO', 'PRUEBA'] as const`
  - `RESULTADO_INTENTO_VALUES = ['ENTREGADO', 'ENVIADO', 'REBOTADO_PERMANENTE', 'FALLO_TRANSITORIO', 'ERROR_CONECTOR', 'APLAZADO', 'OMITIDO_SIN_CONSENTIMIENTO', 'OMITIDO_TELEFONO_INVALIDO'] as const`
  - `WHATSAPP_CONTINGENCIA_ESTADO_VALUES = ['NO_APLICA', 'ENVIADO', 'FALLIDO', 'OMITIDO_SIN_CONSENTIMIENTO', 'OMITIDO_TELEFONO_INVALIDO'] as const`
  - `MOTIVO_PAUSA_RECORDATORIO_VALUES = ['REBOTE_EMAIL', 'MANUAL', 'INCIDENCIA'] as const`
- Re-exportar `export * from './communications';` en `src/infrastructure/db/schema/index.ts`.

### 3.3. Almacenamiento R2
- En `SLICE-07` **no** se crean nuevos prefijos en R2. Al enviar una factura emitida (`FACTURA_EMITIDA`), `ComunicacionesFacade` verifica que exista el PDF legal inmutable (`facturas.ruta_pdf` / `documentos` con `tipo_documento = 'FACTURA_PDF'`) y referencia su identificador y `nombre_original` en el payload simulado del correo (sin exponer URLs públicas de R2, Invariante #6).

### 3.4. Datos sintéticos de seed (`seeds/seed.sql`)
Actualizar `seeds/seed.sql` de forma idempotente (`INSERT OR IGNORE`) y actualizar `schema_version` a `'0008'`:
1. **Calendarios laborales (`ES` `2026` y `2027`):**
   - `80000000-0000-4000-8000-000000000001`: `anio = 2026`, `pais = 'ES'`, `dias_no_laborables_json = '[0,6]'` con festivos `2026-01-01`, `2026-01-06`, `2026-05-01`, `2026-08-15`, `2026-10-12`, `2026-11-01`, `2026-12-06`, `2026-12-08`, `2026-12-25`.
   - `80000000-0000-4000-8000-000000000002`: `anio = 2027`, `pais = 'ES'`, `dias_no_laborables_json = '[0,6]'` con festivos `2027-01-01`, `2027-01-06`, `2027-05-01`, `2027-10-12`, `2027-12-06`, `2027-12-08`, `2027-12-25`.
2. **Plantillas de notificación (`v1` activas + fila correspondiente en `plantillas_notificacion_versiones`):**
   - `FACTURA_EMITIDA` (`CONFIRMACION`, `EMAIL`) en `es` y `en`.
   - `RECORDATORIO_EMISION` (`RECORDATORIO`, `EMAIL`) en `es` y `en`.
   - `RECORDATORIO_PRE_VENCIMIENTO_3D` (`RECORDATORIO`, `EMAIL`) en `es` y `en`.
   - `RECORDATORIO_PRE_VENCIMIENTO_1D` (`RECORDATORIO`, `EMAIL`) en `es` y `en`.
   - `RECORDATORIO_IMPAGO` (`RECORDATORIO`, `EMAIL`) en `es` y `en`.
   - `CONTINGENCIA_REBOTE_WHATSAPP` (`AVISO`, `WHATSAPP`) en `es` y `en`.
3. **Contacto sintético adicional para demostración de rebote y entrega parcial:**
   - Una `PersonaContacto` sintética (`facturacion.rebote@bounce.test`, teléfono `+34600112233`, `telefono_valido = 1`, `activo = 1`) vinculada como segundo contacto `FACTURACION` (idioma `es`, `consentimiento_whatsapp = 1`) al cliente `Norte Solar Energía` (`20000000-0000-4000-8000-000000000001`), de modo que al enviar `FAC-2026-000001` en la demo se observe inmediatamente: 1 contacto entregado + 1 contacto rebotado con contingencia WhatsApp → factura en `estadoEntrega = 'PARCIAL'` y recordatorios pausados automáticamente.

> **Nota sobre compatibilidad con tests existentes:** verificar en los tests de `SLICE-03`/`SLICE-05` si alguno asume un número exacto de contactos para `Norte Solar Energía`; si algún test cuenta exactamente los contactos de `Norte Solar Energía`, vincular el contacto `*@bounce.test` a un cliente dedicado o ajustar únicamente los fixtures de los nuevos tests de `SLICE-07` sin romper aserciones existentes.

---

## 4. Contratos REST (Hono) y validación (Zod)

Todas las rutas requieren sesión autenticada (`authSession`) y pasan exclusivamente por `AuthorizationServiceProxy` (`NFR-45`). Formato de error estándar: `{ error: { code, message, requestId, details? } }`.

### 4.1. Permisos nuevos en `src/domain/security/roles.ts`

| Permiso | Código | `LECTOR` | `ADMINISTRADOR` | `SUPERADMINISTRADOR` | Alcance |
|---|---|:---:|:---:|:---:|---|
| Consultar calendario laboral | `calendar.read` | Sí | Sí | Sí | Global |
| Gestionar calendario y festivos | `calendar.manage` | No | Sí | Sí | Global (`FR-28`) |
| Consultar y previsualizar plantillas | `templates.read` | Sí | Sí | Sí | Global |
| Crear, editar, versionar y probar plantillas | `templates.manage` | No | Sí | Sí | Global (`FR-79`, `FR-80`) |
| Consultar envíos de cartera propia/delegada | `communications.read` | Sí | Sí | Sí | Cartera / Global |
| Consultar observabilidad global de envíos | `communications.read_all` | No | Sí | Sí | Global (`FR-38`) |
| Enviar facturas emitidas | `communications.send` | Sí | Sí | Sí | Cartera / Global |
| Reintentar envíos fallidos / despachar aplazados | `communications.retry` | Sí | Sí | Sí | Cartera / Global |
| Pausar/reanudar recordatorios de factura | `communications.pause_reminders` | No | Sí | Sí | Global (`RB-02`) |

### 4.2. Tabla de endpoints REST

#### Calendario Laboral (`/api/v1/calendar`)
| Método | Ruta | Permiso | Códigos HTTP | Descripción |
|---|---|---|---|---|
| `GET` | `/api/v1/calendar` | `calendar.read` | `200`, `400`, `401` | Lista calendarios laborales con filtro opcional `?anio=&pais=`. |
| `POST` | `/api/v1/calendar` | `calendar.manage` | `201`, `400`, `401`, `403`, `409` | Crea un calendario laboral para `(anio, pais)`. Devuelve `409` si ya existe el par. |
| `GET` | `/api/v1/calendar/:id` | `calendar.read` | `200`, `401`, `404` | Detalle del calendario con su lista ordenada de festivos. |
| `PATCH` | `/api/v1/calendar/:id` | `calendar.manage` | `200`, `400`, `401`, `403`, `404`, `409` | Actualiza `nombre`, `diasNoLaborables` o `activo` validando `version` optimista (`409`). |
| `POST` | `/api/v1/calendar/:id/holidays` | `calendar.manage` | `201`, `400`, `401`, `403`, `404`, `409`, `422` | Añade un festivo (`fecha`, `nombre`). Valida que `fecha` pertenezca a `calendario.anio` (`422`) y no esté duplicado (`409`). |
| `DELETE` | `/api/v1/calendar/:id/holidays/:holidayId` | `calendar.manage` | `200`, `401`, `403`, `404` | Elimina un festivo del calendario. |
| `GET` | `/api/v1/calendar/check-business-day` | `calendar.read` | `200`, `400`, `401` | Query `?fecha=YYYY-MM-DD&pais=ES`. Devuelve `{ fecha, pais, esDiaHabil, motivoNoHabil, siguienteDiaHabil }`. |

#### Plantillas de Notificación (`/api/v1/templates`)
| Método | Ruta | Permiso | Códigos HTTP | Descripción |
|---|---|---|---|---|
| `GET` | `/api/v1/templates` | `templates.read` | `200`, `400`, `401` | Listado filtrable por `?codigo=&tipo=&canal=&idioma=&activa=`. Incluye `variablesPermitidas`. |
| `POST` | `/api/v1/templates` | `templates.manage` | `201`, `400`, `401`, `403`, `409`, `422` | Crea plantilla + versión `1` en `plantillas_notificacion_versiones`. Valida variables (`422` si desconocidas/malformadas) y unicidad `(codigo, canal, idioma)` (`409`). |
| `GET` | `/api/v1/templates/:id` | `templates.read` | `200`, `401`, `404` | Detalle de la plantilla con historial completo de versiones (descendente). |
| `PATCH` | `/api/v1/templates/:id` | `templates.manage` | `200`, `400`, `401`, `403`, `404`, `409`, `422` | Actualiza plantilla validando `version` optimista (`409`) y variables (`422`); si cambian `asunto` o `contenido`, exige `motivoCambio` y crea nueva fila inmutable en `plantillas_notificacion_versiones`. |
| `POST` | `/api/v1/templates/:id/restore-version` | `templates.manage` | `200`, `400`, `401`, `403`, `404`, `409`, `422` | Restaura el contenido de una `numeroVersion` histórica creando una nueva versión (`versionActual + 1`) con `motivoCambio` auditado. |
| `POST` | `/api/v1/templates/:id/preview` | `templates.read` | `200`, `400`, `401`, `403`, `404`, `422` | Previsualiza asunto y cuerpo renderizados (con `facturaId` real respetando cartera o con datos sintéticos de muestra) + validación de variables (permite previsualizar borrador antes de guardar pasando `asuntoDraft`/`contenidoDraft`). |
| `POST` | `/api/v1/templates/:id/test-send` | `templates.manage` | `201`, `400`, `401`, `403`, `404`, `422` | Ejecuta un envío de prueba simulado (`es_prueba = 1`, `clave_aviso = 'PRUEBA_PLANTILLA'`) a un destino de prueba sin alterar ninguna factura (`FR-79`). |

#### Envíos, Reintentos y Observabilidad (`/api/v1/communications` y `/api/v1/invoices/:id/...`)
| Método | Ruta | Permiso | Cartera / Idempotencia | Códigos HTTP | Descripción |
|---|---|---|---|---|---|
| `GET` | `/api/v1/communications` | `communications.read` | `LECTOR`: solo su cartera/delegaciones; `ADMIN`+: global | `200`, `400`, `401` | Listado paginado (`limit`/`offset`) de `registros_envio` filtrable por `estado`, `canal`, `claveAviso`, `facturaId`, `clienteId`, `esPrueba`, `desde`, `hasta`, `search` + métricas agregadas de observabilidad (`FR-38`). |
| `GET` | `/api/v1/communications/:id` | `communications.read` | Valida cartera del `clienteId` (o `communications.read_all` en pruebas sin cliente) | `200`, `401`, `403`, `404` | Detalle completo de un `RegistroEnvio` incluyendo la lista ordenada de `IntentoEnvio` y datos básicos de la factura/plantilla. |
| `POST` | `/api/v1/communications/:id/retry` | `communications.retry` | Valida cartera + `Idempotency-Key` opcional | `200`, `400`, `401`, `403`, `404`, `409`, `422` | Reintenta un envío `FALLIDO` o despacha un envío `PENDIENTE`/aplazado (`NFR-38`). Permite opcionalmente `usarEmailActualizadoContacto: boolean` o `destinoOverride` (email corregido) y `fechaEnvioSimulada` / `bypassCalendarioLaboral`. Nunca modifica el número de factura ni duplica la factura. |
| `POST` | `/api/v1/invoices/:id/send` | `communications.send` | Valida cartera + `Idempotency-Key` recomendado | `201`, `400`, `401`, `403`, `404`, `409`, `422` | Envía una factura emitida (`EMITIDA`, `VENCIDA`, `PAGADA`, `RECTIFICADA`, `INCOBRABLE`) a todos sus contactos de facturación activos (`rol = 'FACTURACION'`, `activo = 1`). Acepta `{ fechaEnvioSimulada?, bypassCalendarioLaboral?, contactoIds? }`. Si no hay contactos de facturación activos, responde `200`/`201` con `envios: []`, `estadoEntrega: 'PENDIENTE'` y advertencia `SIN_CONTACTOS_FACTURACION` (`FR-32`). |
| `GET` | `/api/v1/invoices/:id/deliveries` | `communications.read` | Valida cartera | `200`, `401`, `403`, `404` | Devuelve `estadoEntrega`, `controlComunicacion` (pausa de recordatorios), destinatarios elegibles actuales y todos los `registros_envio` + `intentos_envio` de la factura. |
| `POST` | `/api/v1/invoices/:id/reminders/pause` | `communications.pause_reminders` | Global (`ADMIN`+) | `200`, `400`, `401`, `403`, `404`, `422` | Pausa manualmente los recordatorios de la factura con `detalle` obligatorio y `fechaRevision` opcional (`RB-02`, `FR-61`). |
| `POST` | `/api/v1/invoices/:id/reminders/resume` | `communications.pause_reminders` | Global (`ADMIN`+) | `200`, `400`, `401`, `403`, `404`, `422` | Reanuda los recordatorios de una factura pausada (p. ej. tras corregir un correo rebotado) registrando auditoría. |
| `POST` | `/api/v1/invoices/:id/emit` *(extensión)* | `invoices.emit` | Valida cartera + `Idempotency-Key` | `200`, `400`, `401`, `403`, `404`, `409`, `422` | Extiende el body opcional con `enviarAutomaticamente?: boolean` (default `false`), `fechaEnvioSimulada?: BusinessDate` y `bypassCalendarioLaboral?: boolean`. Si `enviarAutomaticamente === true`, tras sellar el PDF en R2 dispara `ComunicacionesFacade.sendInvoice()` en `try/catch` (`A-17`) y devuelve la factura con `estadoEntrega` actualizado. |

### 4.3. Esquemas Zod compartidos (`src/shared/schemas/`)
Crear:
- `src/shared/schemas/calendar.ts`:
  - `CreateCalendarSchema`: `anio` (int 2020..2100), `pais` (regex `/^[A-Z]{2}$/`), `nombre` (string 3..120), `diasNoLaborables` (array único de enteros `0..6`, mínimo 0, máximo 6 — no puede marcar los 7 días como no laborables, `422`).
  - `UpdateCalendarSchema`: `nombre?`, `diasNoLaborables?`, `activo?`, `version` (int >= 1 obligatorio).
  - `CreateHolidaySchema`: `fecha` (`BusinessDateSchema`), `nombre` (string 2..120).
  - `CheckBusinessDayQuerySchema`: `fecha` (`BusinessDateSchema`), `pais` (default `'ES'`).
- `src/shared/schemas/templates.ts`:
  - `CreateTemplateSchema`: `codigo`, `nombre` (3..120), `tipo`, `canal`, `idioma`, `asunto` (obligatorio 3..200 si `canal === 'EMAIL'`, null/omitido si `WHATSAPP`), `contenido` (string 10..4000), `activa` (default `true`), `motivoCambio` (default `'Creación inicial de plantilla'`).
  - `UpdateTemplateSchema`: `nombre?`, `asunto?`, `contenido?`, `activa?`, `motivoCambio?` (obligatorio si cambian `asunto` o `contenido`, 3..300), `version` (int >= 1 obligatorio).
  - `RestoreTemplateVersionSchema`: `numeroVersion` (int >= 1), `motivoCambio` (3..300), `version` (int >= 1).
  - `PreviewTemplateSchema`: `facturaId?` (UUID), `asuntoDraft?`, `contenidoDraft?`.
  - `TestSendTemplateSchema`: `destino` (email válido si `canal === 'EMAIL'`, teléfono E.164 si `canal === 'WHATSAPP'`), `nombreDestinatario` (default `'Destinatario de prueba'`), `facturaId?` (UUID), `fechaEnvioSimulada?` (`BusinessDateSchema`), `bypassCalendarioLaboral` (default `true`).
- `src/shared/schemas/communications.ts`:
  - `SendInvoiceDeliverySchema`: `fechaEnvioSimulada?` (`BusinessDateSchema`), `bypassCalendarioLaboral` (default `false`), `contactoIds?` (array de UUIDs no vacío si se indica).
  - `RetryDeliverySchema`: `usarEmailActualizadoContacto` (default `false`), `destinoOverride?` (email válido), `fechaEnvioSimulada?` (`BusinessDateSchema`), `bypassCalendarioLaboral` (default `false`), `motivo?` (string 3..300).
  - `ListDeliveriesQuerySchema`: `limit` (1..100, default 20), `offset` (>= 0, default 0), `estado?`, `canal?`, `claveAviso?`, `facturaId?`, `clienteId?`, `esPrueba?`, `desde?`, `hasta?`, `search?`.
  - `PauseRemindersSchema`: `detalle` (string 5..300), `fechaRevision?` (`BusinessDateSchema`).
  - `ResumeRemindersSchema`: `motivo` (string 3..300).
- Actualizar `src/shared/schemas/invoices.ts` (`EmitInvoiceSchema`) añadiendo los campos opcionales `enviarAutomaticamente?: boolean`, `fechaEnvioSimulada?: BusinessDate`, `bypassCalendarioLaboral?: boolean`.

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Archivos exactos a crear y modificar

| Capa | Archivo | Responsabilidad |
|---|---|---|
| **Dominio** | `src/domain/automation/calendario-laboral.ts` | Entidad/regla pura `CalendarioLaboral`: `esDiaHabil()`, `calcularSiguienteDiaHabil()`, validación de días semanales y festivos (`RB-03`, `NFR-20`). |
| **Dominio** | `src/domain/automation/plantilla-notificacion.ts` | Catálogo cerrado `ALLOWED_TEMPLATE_VARIABLES`, extracción y validación de placeholders `{{...}}`, renderizado seguro (`RB-32`) y resolución de idioma con fallback `es` (`FR-80`). |
| **Dominio** | `src/domain/automation/notifier.ts` | Interfaces `INotificationChannel`, `INotifier`, `NotificationRequest`, `NotificationResult`, `ChannelDeliveryOutcome`, `ICalendarLookup`, `IAttemptLogger`. |
| **Dominio** | `src/domain/automation/notifier-factory.ts` | **Factory Method**: clase abstracta `NotifierFactory`, `EmailNotifierFactory`, `WhatsAppNotifierFactory` y `NotifierFactoryRegistry`. |
| **Dominio** | `src/domain/automation/notifier-decorators.ts` | **Decorator**: `BusinessDayDeferredNotifierDecorator`, `RetryNotifierDecorator`, `AttemptLoggingNotifierDecorator` y helper `composeNotifierPipeline()`. |
| **Dominio** | `src/domain/automation/delivery-status.ts` | Función pura `evaluateInvoiceDeliveryStatus()` y `evaluateWhatsAppEligibility()` aplicando `Q-10`, `FR-32`, `FR-59` y `RB-09`. |
| **Dominio (mod)** | `src/domain/security/roles.ts` | Añadir los 9 permisos de `SLICE-07` respetando la herencia inclusiva `RolLector < RolAdministrador < RolSuperadministrador`. |
| **Dominio (mod)** | `src/domain/security/audit-actions.ts` | Añadir acciones y entidades de auditoría (`CALENDAR_*`, `TEMPLATE_*`, `DELIVERY_*`, `REMINDERS_*`). |
| **Infraestructura** | `src/infrastructure/simulators/simulated-email-adapter.ts` | **Adapter**: `SimulatedEmailAdapter` implementando `INotificationChannel` para correo determinista. |
| **Infraestructura** | `src/infrastructure/simulators/simulated-whatsapp-adapter.ts` | **Adapter**: `SimulatedWhatsAppAdapter` implementando `INotificationChannel` para WhatsApp determinista. |
| **Infraestructura** | `src/infrastructure/db/schema/communications.ts` | Esquema Drizzle 1:1 con `0008_communications_calendar.sql`. |
| **Infraestructura** | `src/infrastructure/db/repositories/calendar-repository.ts` | Repositorio D1 de `calendarios_laborales` y `festivos_calendario`. |
| **Infraestructura** | `src/infrastructure/db/repositories/template-repository.ts` | Repositorio D1 de `plantillas_notificacion` y `plantillas_notificacion_versiones`. |
| **Infraestructura** | `src/infrastructure/db/repositories/delivery-repository.ts` | Repositorio D1 de `registros_envio`, `intentos_envio` y `facturas_control_comunicacion`. |
| **Aplicación** | `src/application/communications/ports.ts` | Puertos de repositorio y DTOs de aplicación. |
| **Aplicación** | `src/application/events/entrega-estado-observer.ts` | **Observer**: `EntregaEstadoObserver` suscrito al `DomainEventBus`; recalcula `facturas.estado_entrega` vía `Factura.recalcularEstadoEntrega()` y pausa recordatorios ante `DELIVERY_EMAIL_BOUNCED`. |
| **Aplicación** | `src/application/facades/comunicaciones-facade.ts` | **Facade**: `ComunicacionesFacade` (calendario, plantillas, envío de facturas, contingencia WhatsApp, reintentos, pausas y observabilidad). |
| **Aplicación (mod)** | `src/application/security/authorization-proxy.ts` | Envolver los métodos de `ComunicacionesFacade` con control centralizado de permisos y cartera (`NFR-45`). |
| **Aplicación (mod)** | `src/application/facades/facturacion-facade.ts` | Soporte opcional `enviarAutomaticamente` en `emitInvoice()` (aislado en `try/catch`, `A-17`). |
| **Worker** | `src/worker/routes/calendar.ts`, `templates.ts`, `communications.ts` | Rutas REST Hono del Módulo 7. |
| **Worker (mod)** | `src/worker/routes/invoices.ts`, `src/worker/app.ts`, `src/worker/composition.ts` | Montaje de rutas, endpoints de envío/pausa en `/invoices/:id/*` y registro de `EntregaEstadoObserver` en el `DomainEventBus`. |
| **Shared** | `src/shared/schemas/calendar.ts`, `templates.ts`, `communications.ts` | Esquemas Zod compartidos cliente/servidor. |

### 5.2. Especificación concreta de los Patrones GoF

#### A) Factory Method (`src/domain/automation/notifier-factory.ts`)
```ts
export abstract class NotifierFactory {
  abstract readonly canal: CanalEnvio;
  /** Factory Method: instancia el notificador concreto del canal. */
  abstract createNotifier(): INotifier;

  /** Operación plantilla que construye un pipeline decorado listo para despachar. */
  createDecoratedNotifier(deps: NotifierPipelineDeps): INotifier {
    const base = this.createNotifier();
    return composeNotifierPipeline(base, deps);
  }
}

export class EmailNotifierFactory extends NotifierFactory {
  readonly canal = 'EMAIL' as const;
  constructor(private readonly emailChannel: INotificationChannel) { super(); }
  createNotifier(): INotifier { return new ChannelNotifier(this.emailChannel); }
}

export class WhatsAppNotifierFactory extends NotifierFactory {
  readonly canal = 'WHATSAPP' as const;
  constructor(private readonly whatsappChannel: INotificationChannel) { super(); }
  createNotifier(): INotifier { return new ChannelNotifier(this.whatsappChannel); }
}
```
`NotifierFactoryRegistry` registra las factorías por `CanalEnvio`, permitiendo añadir futuros canales (p. ej. SMS o push) sin modificar `ComunicacionesFacade` (Principio Abierto/Cerrado).

#### B) Adapter (`src/infrastructure/simulators/`)
Ambas implementaciones traducen un simulador determinista a `INotificationChannel`:
- **`SimulatedEmailAdapter`:**
  - Normaliza el correo a minúsculas y aplica reglas deterministas por dominio/patrón:
    1. `*@bounce.test` o `bounce+*@*` → `{ outcome: 'REBOTADO_PERMANENTE', retryable: false, errorCode: 'SMTP_550_USER_UNKNOWN', detail: 'Rebote permanente simulado: buzón inexistente o rechazado.' }`.
    2. `*@softbounce.test` → falla con `{ outcome: 'FALLO_TRANSITORIO', retryable: true, errorCode: 'SMTP_451_TEMP_FAIL', detail: 'Fallo transitorio simulado en servidor SMTP.' }` en el intento `1`, y devuelve `ENTREGADO` a partir del intento `>= 2` (demostrando recuperación automática por `RetryNotifierDecorator`).
    3. `*@fail.test` → devuelve `{ outcome: 'ERROR_CONECTOR', retryable: true, errorCode: 'CONNECTOR_TIMEOUT', detail: 'Error de conector simulado tras agotar reintentos.' }` en todos los intentos.
    4. Cualquier otro email válido → `{ outcome: 'ENTREGADO', retryable: false, externalRef: 'sim-email-<uuid>', detail: 'Entrega de correo confirmada (simulador determinista).' }`.
- **`SimulatedWhatsAppAdapter`:**
  - Verifica formato de teléfono internacional válido (`^\+[1-9]\d{7,14}$`) y flag `whatsappConsentConfirmed === true` (si falta consentimiento devuelve `OMITIDO_SIN_CONSENTIMIENTO`; si el teléfono es inválido devuelve `OMITIDO_TELEFONO_INVALIDO`).
  - Reglas deterministas de simulación:
    1. Teléfonos terminados en `9999` o iguales a `+34000000000` → `{ outcome: 'ERROR_CONECTOR', retryable: false, errorCode: 'WA_SIM_UNDELIVERABLE', detail: 'Fallo simulado de entrega en canal WhatsApp.' }`.
    2. Resto de teléfonos válidos con consentimiento → `{ outcome: 'ENVIADO', retryable: false, externalRef: 'sim-wa-<uuid>', detail: 'Aviso complementario enviado por WhatsApp (simulado). No acredita entrega del PDF.' }`.

#### C) Decorator (`src/domain/automation/notifier-decorators.ts`)
Orden de composición (de exterior a interior) en `composeNotifierPipeline(base, deps)`:
1. **`BusinessDayDeferredNotifierDecorator`** (exterior):
   - Si `request.respectBusinessDays === true`, consulta `deps.calendarLookup.checkBusinessDay(request.scheduledDate, request.countryCode)`.
   - Si `!esDiaHabil`, **no** llama al notificador interno: registra el intento `APLAZADO_FESTIVO` (`resultado = 'APLAZADO'`) a través de `deps.attemptLogger` y devuelve `{ status: 'APLAZADO', deferredToDate: siguienteDiaHabil, attempts: 1, ... }`.
   - Si `esDiaHabil` o `respectBusinessDays === false`, delega al notificador interno.
2. **`RetryNotifierDecorator`** (intermedio):
   - Ejecuta `inner.send()` hasta `maxAttempts` veces (por defecto `3` para `EMAIL`, `1` para `WHATSAPP`).
   - Solo reintenta si `result.retryable === true` (`FALLO_TRANSITORIO` o `ERROR_CONECTOR`). Ante `REBOTADO_PERMANENTE`, `ENTREGADO`, `ENVIADO` u `OMITIDO_*`, detiene el bucle inmediatamente sin malgastar intentos.
   - En cada iteración pasa `attemptNumber` y `tipoIntento` (`ENVIO_INICIAL` en el primer intento, `REINTENTO` en los siguientes).
3. **`AttemptLoggingNotifierDecorator`** (interior, pegado al `ChannelNotifier`):
   - Invoca al `ChannelNotifier` y persiste de forma inmutable cada intento individual en `intentos_envio` vía `deps.attemptLogger.logAttempt(...)`, independientemente de si fue éxito o fallo.

#### D) Observer (`src/application/events/entrega-estado-observer.ts`)
- Se suscribe al `DomainEventBus` escuchando:
  - `DELIVERY_SUCCEEDED`
  - `DELIVERY_DEFERRED`
  - `DELIVERY_FAILED`
  - `DELIVERY_EMAIL_BOUNCED`
  - `DELIVERY_RETRY_SUCCEEDED`
- Al recibir cualquiera de estos eventos con `facturaId` (y `esPrueba === false`):
  1. Carga todos los `registros_envio` de esa factura con `clave_aviso = 'FACTURA_EMITIDA'`, `canal = 'EMAIL'` y `es_prueba = 0`.
  2. Mapea cada registro a `ResultadoEntregaCanal`:
     - `'ENTREGADO'` → `'ENTREGADO'`
     - `'FALLIDO'` → `'FALLIDO'`
     - `'PENDIENTE' | 'ENVIADO'` → `'PENDIENTE'`
  3. Instancia `Factura` y ejecuta `factura.recalcularEstadoEntrega(resultados)` (`Q-10`) y persiste el nuevo `estado_entrega` en `facturas`.
  4. Si el evento es `DELIVERY_EMAIL_BOUNCED`, activa además `facturas_control_comunicacion.recordatorios_pausados = 1`, `motivo_pausa = 'REBOTE_EMAIL'` (`RB-20`) si no estaba ya pausado.

### 5.3. Reglas de negocio deterministas detalladas

1. **Cálculo de día hábil (`CalendarioLaboral`, `RB-03`):**
   - `weekdayUtc(date)`: `new Date(Date.UTC(y, m - 1, d)).getUTCDay()` (`0..6`).
   - `esDiaHabil(date)` es `true` si y solo si `weekdayUtc(date)` **no** está en `diasNoLaborables` AND `date` **no** está en el conjunto de `festivos`.
   - `calcularSiguienteDiaHabil(date)`: si `esDiaHabil(date)` devuelve `date`; si no, avanza día a día con `addDaysBusinessDate(current, 1)` hasta encontrar el primer día hábil (con guarda de seguridad de 366 días y soporte de salto de año `2026-12-31` → `2027-01-01` festivo → `2027-01-04` lunes cargando también el calendario del año siguiente si existe).
   - Si no existe calendario cargado para `(anio, pais)`, aplica por defecto fines de semana sábado/domingo (`[0, 6]`) sin festivos adicionales.
2. **Catálogo cerrado de variables de plantilla (`FR-80`, `RB-32`):**
   - `ALLOWED_TEMPLATE_VARIABLES`:
     - `emisorNombre`, `emisorEmail`, `emisorTelefono`
     - `clienteNombre`, `clienteRazonSocial`
     - `contactoNombre`, `contactoEmail`
     - `facturaNumero`, `facturaFechaEmision`, `facturaFechaVencimiento`, `facturaImporteTotal`, `facturaSaldoPendiente`, `facturaDivisa`, `facturaPeriodo`
     - `diasParaVencimiento`, `diasRetraso`
   - **Prohibido** incluir `comentariosInternos`, `notasInternas` o datos de auditoría (`RB-32`).
   - Expresión de validación: cualquier `{{...}}` con nombre fuera de `ALLOWED_TEMPLATE_VARIABLES`, o llaves sin cerrar (`{{` o `}}` desbalanceadas), provoca `422 Unprocessable Entity` listando exactamente las variables inválidas.
3. **Selección de idioma de plantilla (`FR-80`):**
   - Busca plantilla activa para `(codigo, canal, contacto.idioma)`.
   - Si no existe activa en ese idioma, aplica fallback determinista a `(codigo, canal, 'es')`.
   - Si tampoco existe en `'es'`, lanza `422 Unprocessable Entity` (`TEMPLATE_NOT_FOUND`).
4. **Protocolo exacto de rebote y contingencia WhatsApp (`FR-59`, `RB-09`, `RB-20`, `Q-10`):**
   - Al fallar definitivamente un envío `EMAIL` (`REBOTADO_PERMANENTE` o `ERROR_CONECTOR` tras agotar reintentos):
     1. El `RegistroEnvio` queda en `estado = 'FALLIDO'`.
     2. Se publica `DELIVERY_EMAIL_BOUNCED` (si fue `REBOTADO_PERMANENTE`) o `DELIVERY_FAILED`.
     3. Solo si fue `REBOTADO_PERMANENTE` (fallo confirmado de correo) y el envío pertenece a un `PersonaContacto` + `Cliente`:
        - Se evalúa elegibilidad WhatsApp:
          - Si `clienteContacto.consentimientoWhatsapp !== 1`: se registra un intento `CONTINGENCIA_WHATSAPP` con `resultado = 'OMITIDO_SIN_CONSENTIMIENTO'` y `whatsapp_contingencia_estado = 'OMITIDO_SIN_CONSENTIMIENTO'`.
          - Else si `!personaContacto.telefono || personaContacto.telefonoValido !== 1`: se registra un intento `CONTINGENCIA_WHATSAPP` con `resultado = 'OMITIDO_TELEFONO_INVALIDO'` y `whatsapp_contingencia_estado = 'OMITIDO_TELEFONO_INVALIDO'`.
          - Else: se renderiza la plantilla `CONTINGENCIA_REBOTE_WHATSAPP` (`WHATSAPP`) en el idioma del contacto (con fallback `es`) y se envía vía `WhatsAppNotifierFactory` (`respectBusinessDays = false` por ser contingencia inmediata permitida durante la pausa `RB-20`). Se registra el intento `CONTINGENCIA_WHATSAPP` y se actualiza `whatsapp_contingencia_estado` a `'ENVIADO'` o `'FALLIDO'`.
        - **Invariante crítica:** `registros_envio.estado` **permanece `'FALLIDO'`** independientemente del éxito del aviso WhatsApp, porque WhatsApp jamás acredita la entrega del PDF (`Q-10`, `FR-59`).
5. **Reintento sin duplicación contable (`NFR-38`):**
   - `POST /api/v1/communications/:id/retry` solo se permite sobre envíos en estado `'FALLIDO'` o `'PENDIENTE'` (`422` si ya está `'ENTREGADO'`).
   - Determina `destinoUsado`: si `destinoOverride` viene informado, usa ese email; si `usarEmailActualizadoContacto === true`, lee el `email` actual de `personas_contacto`; si no, reutiliza `registro.destinatario`.
   - El snapshot original `registros_envio.destinatario` **no se sobrescribe** (`RB-13`); la nueva dirección queda registrada en `intentos_envio.destino_usado`.
   - Si el reintento entrega correctamente, `registros_envio.estado` pasa a `'ENTREGADO'` y `EntregaEstadoObserver` recalcula `facturas.estado_entrega` (p. ej. de `'PARCIAL'` o `'FALLIDA'` a `'ENTREGADA'`), sin tocar `facturas.numero_factura` ni crear ninguna factura nueva.

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Rutas y navegación
Añadir en `src/client/components/Layout.tsx` la sección **`Comunicaciones`** (`/comunicaciones`, permiso `communications.read`) y registrar las rutas en `src/client/App.tsx` con carga diferida (`lazy`):

| Ruta | Componente | Permiso | Descripción |
|---|---|---|---|
| `/comunicaciones` | `CommunicationsPage` | `communications.read` | Panel de observabilidad de envíos (`FR-38`), filtros, tabla paginada, drawer de intentos y reintentos. |
| `/comunicaciones/plantillas` | `TemplatesPage` | `templates.read` | Gestión de plantillas parametrizables, editor con validación de variables, previsualización, envío de prueba e historial de versiones (`FR-79`, `FR-80`). |
| `/comunicaciones/calendario` | `CalendarPage` | `calendar.read` | Gestión de calendarios laborales/festivos y calculadora interactiva de siguiente día hábil (`FR-28`, `RB-03`). |

### 6.2. Integración en vistas existentes
- **`InvoiceDetailPage` (`/facturacion/:id`):**
  - Tarjeta **«Comunicaciones y entregas»** (visible si `estado` es `EMITIDA`, `VENCIDA`, `PAGADA`, `RECTIFICADA` o `INCOBRABLE`):
    - Cabecera con `DeliveryStateBadge` y aviso destacado si `controlComunicacion.recordatoriosPausados === true` (motivo + botón **«Reanudar recordatorios»** para `ADMINISTRADOR`+, o botón **«Pausar recordatorios»** si están activos).
    - Botón **«Enviar factura»** (abre `SendInvoiceModal`: lista los contactos de facturación activos con su email, idioma, teléfono/consentimiento WhatsApp; permite indicar fecha de envío simulada para probar fines de semana/festivos y checkbox «Respetar calendario laboral»).
    - Tabla de envíos de la factura con snapshot destinatario, canal, idioma, estado, fecha programada/aplazamiento, badge de contingencia WhatsApp y botón **«Reintentar»** (abre `RetryDeliveryModal` con opción de usar el email actualizado del contacto o introducir correo alternativo).
- **`EmissionModal` (`InvoiceModals.tsx`):**
  - Checkbox **«Enviar factura automáticamente por correo tras emitir»** (deshabilitado con aviso explicativo `FR-32` si el cliente no tiene contactos de facturación activos).

### 6.3. Permisos diferenciados en UI y estados obligatorios
- **`LECTOR`:** ve solo envíos de su cartera/delegaciones; puede enviar facturas de su cartera y reintentar envíos fallidos; puede consultar y previsualizar plantillas y consultar el calendario laboral; **no ve** botones de editar/crear plantillas, gestionar festivos ni pausar/reanudar recordatorios.
- **`ADMINISTRADOR` y `SUPERADMINISTRADOR`:** acceso global a observabilidad de envíos, edición/versionado/pruebas de plantillas, gestión de calendarios/festivos y pausa/reanudación de recordatorios.
- **Estados obligatorios en todas las vistas:**
  - Carga con `TableSkeleton` / `Spinner`.
  - Estado vacío descriptivo con llamada a la acción cuando no haya envíos, festivos o plantillas filtradas.
  - Errores de validación inline por campo (p. ej. variables inválidas `{{foo}}` en plantilla) **sin borrar** el contenido editado (`NFR-49`).
  - Prevención de doble envío (`NFR-24`): botones deshabilitados con texto «Procesando…» y generación de `Idempotency-Key` en envío y reintento.
  - Diseño responsive escritorio + móvil (tarjetas apiladas en móvil para tablas de envíos y festivos, modales con scroll interno).

---

## 7. Definition of Done (DoD)

El `SLICE-07` solo se considera terminado cuando **todos** los puntos siguientes están verificados:

- [ ] **Migración D1 y seed:** `migrations/0008_communications_calendar.sql` aplica limpiamente con `npm run db:migrate:local` y `seeds/seed.sql` aplica de forma idempotente con `npm run db:seed:local` (verificable ejecutándolo 2 veces seguidas sin error).
- [ ] **Triggers de integridad activos en D1:** probados en tests reales contra SQLite/D1: inmutabilidad de `plantillas_notificacion_versiones`, inmutabilidad de snapshot y prohibición de `DELETE` en `registros_envio`, y *append-only* estricto en `intentos_envio`.
- [ ] **Patrones GoF implementados con responsabilidad real:**
  - `NotifierFactory` (`EmailNotifierFactory`, `WhatsAppNotifierFactory`, `NotifierFactoryRegistry`).
  - `SimulatedEmailAdapter` y `SimulatedWhatsAppAdapter` sobre `INotificationChannel`.
  - `BusinessDayDeferredNotifierDecorator`, `RetryNotifierDecorator` y `AttemptLoggingNotifierDecorator` compuestos en pipeline sobre `INotifier`.
  - `EntregaEstadoObserver` suscrito al `DomainEventBus` reutilizando `Factura.recalcularEstadoEntrega()`.
  - `ComunicacionesFacade` detrás de `AuthorizationServiceProxy`.
- [ ] **Reglas de negocio críticas verificadas:**
  - `RB-03`: aplazamiento al primer día hábil en fines de semana, festivos consecutivos y cambio de año.
  - `FR-32`: factura sin contactos de facturación se emite correctamente y queda en `estadoEntrega = 'PENDIENTE'`.
  - `FR-59` / `RB-09` / `RB-20` / `Q-10`: rebote de email pausa recordatorios, intenta contingencia WhatsApp solo con teléfono válido + consentimiento, registra omisión si faltan, y **nunca** marca la factura como `ENTREGADA` por un WhatsApp.
  - `NFR-38`: reintento de envío a dirección corregida mantiene intactos `factura.id`, `numero_factura` y `registros_envio.destinatario` (snapshot), registrando el nuevo destino en `intentos_envio`.
  - `FR-79` / `FR-80` / `RB-32`: validación de variables permitidas, historial de versiones, fallback de idioma a `es`, previsualización y envío de prueba sin alterar facturas.
- [ ] **RBAC y cartera centralizados (`NFR-45`):** ningún endpoint de `/calendar`, `/templates`, `/communications` o `/invoices/:id/send` omite `AuthorizationServiceProxy`.
- [ ] **Compatibilidad V8 isolate:** cero dependencias nativas de Node, cero SDKs externos de email/WhatsApp.
- [ ] **Verificaciones técnicas en verde:**
  - `npm run db:migrate:local`
  - `npm run db:seed:local`
  - `npm run typecheck` (0 errores TypeScript estricto)
  - `npm test` (100 % tests nuevos y **cero regresiones** en `SLICE-01`..`SLICE-06`)
  - `npm run build` (compilación cliente + Worker sin errores)

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio (`tests/domain/automation/`)

1. **`tests/domain/automation/calendario-laboral.test.ts`:**
   - Día laborable normal (miércoles sin festivo) → `esDiaHabil === true`, `calcularSiguienteDiaHabil` devuelve la misma fecha.
   - Sábado → pospone al lunes siguiente (`+2d`); domingo → lunes siguiente (`+1d`).
   - Lunes festivo tras fin de semana (sábado + domingo + lunes festivo) → pospone al martes (`+3d`).
   - Puente de varios festivos consecutivos y salto de año (`2026-12-31` jueves hábil vs `2027-01-01` viernes festivo + fin de semana `02`/`03` → `2027-01-04` lunes).
   - Validación: rechazar configuración con los 7 días de la semana no laborables y rechazar festivo cuyo año no coincide con `calendario.anio`.
2. **`tests/domain/automation/plantilla-notificacion.test.ts`:**
   - Extracción y validación correcta de todas las variables de `ALLOWED_TEMPLATE_VARIABLES`.
   - Rechazo determinista (`422`) ante variable desconocida (`{{comentarioInterno}}`, `{{foo}}`) y ante llaves desbalanceadas (`Hola {{clienteNombre` o `Hola clienteNombre}}`).
   - Renderizado exacto con importes formateados desde céntimos enteros (`163350` → `1.633,50 EUR` o formato determinista) sin exponer datos internos (`RB-32`).
   - Resolución de idioma: devuelve plantilla en idioma del contacto si existe activa; hace fallback a `es` si no existe en `fr`/`de` o si está inactiva; lanza `422` si no existe ni en idioma ni en `es`.
3. **`tests/domain/automation/notifier-patterns.test.ts`:**
   - **Factory Method:** `EmailNotifierFactory` y `WhatsAppNotifierFactory` resuelven el canal correcto desde `NotifierFactoryRegistry`.
   - **Adapter (`SimulatedEmailAdapter`):** entrega exitosa en email normal, rebote permanente no reintentable en `*@bounce.test`, fallo transitorio en intento 1 y entrega en intento 2 para `*@softbounce.test`, error de conector en `*@fail.test`.
   - **Adapter (`SimulatedWhatsAppAdapter`):** rechaza con `OMITIDO_SIN_CONSENTIMIENTO` si `consentimiento === false`, con `OMITIDO_TELEFONO_INVALIDO` si teléfono inválido, falla en `+34000000000`, y envía en teléfono E.164 válido con consentimiento.
   - **Decorator (`BusinessDayDeferredNotifierDecorator`):** en sábado/festivo aplaza al lunes/siguiente hábil sin llamar al canal interno y registra intento `APLAZADO_FESTIVO`; con `respectBusinessDays = false` despacha inmediatamente.
   - **Decorator (`RetryNotifierDecorator` + `AttemptLoggingNotifierDecorator`):**
     - `*@softbounce.test` realiza exactamente 2 intentos (`ENVIO_INICIAL` fallido + `REINTENTO` entregado) y ambos quedan registrados en el logger.
     - `*@bounce.test` realiza exactamente 1 intento (`ENVIO_INICIAL` `REBOTADO_PERMANENTE`) y **no** reintenta.
     - `*@fail.test` agota exactamente `maxAttempts = 3` intentos y devuelve `ERROR_CONECTOR`.
4. **`tests/domain/automation/delivery-status.test.ts`:**
   - Verifica la tabla completa de `Q-10`:
     - `[]` → `PENDIENTE`
     - `['ENTREGADO', 'ENTREGADO']` → `ENTREGADA`
     - `['ENTREGADO', 'FALLIDO']` → `PARCIAL`
     - `['ENTREGADO', 'PENDIENTE']` → `PARCIAL`
     - `['FALLIDO', 'FALLIDO']` → `FALLIDA`
     - `['FALLIDO', 'PENDIENTE']` → `PENDIENTE`
   - Verifica explícitamente que un `CONTINGENCIA_WHATSAPP` exitoso sobre un envío `EMAIL` rebotado mantiene el resultado del envío como `'FALLIDO'` (nunca `'ENTREGADO'`).

### 8.2. Tests de integración Workers/D1/R2 (`tests/integration/communications.test.ts`)

1. **Calendario laboral y RBAC (`FR-28`, `RB-03`):**
   - `LECTOR` puede consultar `GET /api/v1/calendar` y `GET /api/v1/calendar/check-business-day`, pero recibe `403` en `POST /api/v1/calendar` y `POST /api/v1/calendar/:id/holidays`.
   - `ADMINISTRADOR` crea festivo, valida `409` en duplicado y `422` en fecha de otro año, y valida concurrencia optimista `409` al actualizar `diasNoLaborables` con `version` obsoleta.
2. **Plantillas, versiones, previsualización y envío de prueba (`FR-79`, `FR-80`):**
   - `LECTOR` recibe `403` al crear/editar/probar plantillas, pero puede listar y previsualizar (`POST /api/v1/templates/:id/preview`).
   - `ADMINISTRADOR` rechaza variables desconocidas (`422`), actualiza una plantilla creando versión `2` en `plantillas_notificacion_versiones`, restaura versión `1` creando versión `3`, y ejecuta `POST /api/v1/templates/:id/test-send` verificando que crea registro con `es_prueba = 1` sin modificar ninguna factura.
   - Verificación directa en D1 de que `UPDATE`/`DELETE` sobre `plantillas_notificacion_versiones` aborta por trigger.
3. **Envío de factura a múltiples contactos, entrega parcial y contingencia WhatsApp (`FR-09`, `FR-45`, `FR-59`, `RB-09`, `RB-13`, `RB-20`, `Q-10`):**
   - Factura emitida de un cliente con 2 contactos de facturación activos: uno válido (`normal@cliente.test`) y otro rebotado (`rebote@bounce.test` con `telefono_valido = 1` y `consentimiento_whatsapp = 1`).
   - `POST /api/v1/invoices/:id/send` (con `Idempotency-Key`):
     - Crea 2 filas en `registros_envio` (1 `ENTREGADO`, 1 `FALLIDO` con `whatsapp_contingencia_estado = 'ENVIADO'`).
     - Crea intentos inmutables en `intentos_envio` (incluyendo `CONTINGENCIA_WHATSAPP`).
     - `EntregaEstadoObserver` actualiza `facturas.estado_entrega = 'PARCIAL'` y pausa recordatorios (`facturas_control_comunicacion.recordatorios_pausados = 1`, `motivo_pausa = 'REBOTE_EMAIL'`).
     - Repetir la petición con la misma `Idempotency-Key` no duplica registros ni intentos (`NFR-05`).
   - Segundo caso con contacto rebotado **sin consentimiento WhatsApp**: registra `OMITIDO_SIN_CONSENTIMIENTO` y no dispara envío WhatsApp (`RB-09`).
   - Caso de cliente **sin contactos de facturación activos** (`FR-32`): factura emitida con `enviarAutomaticamente: true` se emite sin error (`200`), genera PDF en R2 y permanece en `estadoEntrega = 'PENDIENTE'`.
4. **Aplazamiento por fin de semana / festivo (`RB-03`):**
   - `POST /api/v1/invoices/:id/send` con `fechaEnvioSimulada: '2026-12-25'` (festivo Navidad seguido de sábado 26 y domingo 27) y `bypassCalendarioLaboral: false` → registro en `PENDIENTE`, `aplazado_desde_fecha = '2026-12-25'`, `fecha_programada = '2026-12-28'`, intento `APLAZADO_FESTIVO`, factura en `estadoEntrega = 'PENDIENTE'`.
5. **Reintento sin duplicación contable e inmutabilidad de snapshot (`NFR-38`, `RB-13`):**
   - Modificar el email del contacto rebotado a una dirección válida y ejecutar `POST /api/v1/communications/:id/retry` con `{ usarEmailActualizadoContacto: true }`:
     - El intento de reintento guarda `destino_usado` con el nuevo email y resulta `ENTREGADO`.
     - El snapshot original `registros_envio.destinatario` permanece intacto (`RB-13`).
     - `facturas.estado_entrega` pasa automáticamente de `'PARCIAL'` a `'ENTREGADA'`.
     - `facturas.numero_factura` y el recuento total de facturas en D1 no cambian (`NFR-38`).
   - Verificación directa en D1 de que `UPDATE` del snapshot en `registros_envio`, `DELETE` en `registros_envio` y `UPDATE`/`DELETE` en `intentos_envio` abortan por trigger.
6. **Autorización por cartera y pausa/reanudación de recordatorios (`NFR-45`, `RB-02`):**
   - `LECTOR` de otra cartera recibe `403` al consultar `/api/v1/invoices/:id/deliveries`, enviar o reintentar envíos ajenos, y `GET /api/v1/communications` solo devuelve envíos de su cartera/delegaciones vigentes.
   - `LECTOR` recibe `403` en `POST /api/v1/invoices/:id/reminders/pause` y `/resume`; `ADMINISTRADOR` puede pausar y reanudar con registro en `registros_auditoria`.
7. **Emisión con envío automático tolerante a fallos (`A-17`):**
   - `POST /api/v1/invoices/:id/emit` con `{ enviarAutomaticamente: true }` emite la factura, sella el PDF en R2 y despacha el envío en la misma operación; si el contacto rebota, la factura sigue `EMITIDA` con su PDF intacto y `estadoEntrega = 'FALLIDA'`.

### 8.3. Guion breve de verificación manual en local (`npm run dev`)
1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Iniciar sesión como `admin@turbineh.com` y abrir **Comunicaciones → Calendario laboral**: comprobar festivos de `2026`, añadir un festivo nuevo y probar en la calculadora el `2026-12-25` → debe proponer `2026-12-28`.
3. Abrir **Comunicaciones → Plantillas**: editar `FACTURA_EMITIDA (es)`, intentar insertar `{{variableInvalida}}` y comprobar el error inline sin perder el texto; corregir con `{{facturaNumero}}`, guardar (creando `v2`), abrir el historial de versiones, previsualizar con una factura real y lanzar un envío de prueba.
4. Abrir **Facturación → `FAC-2026-000001`**, pulsar **«Enviar factura»** y observar la entrega `PARCIAL` (1 contacto entregado + 1 contacto `*@bounce.test` rebotado con contingencia WhatsApp simulada y banner de recordatorios pausados).
5. Pulsar **«Reintentar»** en el envío fallido introduciendo un email corregido (`corregido@cliente.test`) y comprobar que el envío pasa a `ENTREGADO`, la factura pasa a `ENTREGADA` sin cambiar su número `FAC-2026-000001`, y el historial de intentos conserva el rebote inicial, la contingencia WhatsApp y el reintento exitoso.
6. Cambiar de sesión a `lector@turbineh.com` y comprobar que **Comunicaciones** muestra solo los envíos de su cartera y oculta los controles administrativos de plantillas, calendario y pausa de recordatorios.
