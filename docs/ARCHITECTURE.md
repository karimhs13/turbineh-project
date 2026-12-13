# ARCHITECTURE — InvoiceH (Arquitectura Tecnológica)

## 1. Visión general y principios arquitectónicos

**InvoiceH** se implementa como un **monolito modular full-stack en TypeScript** desplegado sobre un único **Cloudflare Worker** (con **Workers Static Assets** para la interfaz web). Esta decisión equilibra rigor de ingeniería del software con simplicidad operativa para un proyecto universitario:

- **Ejecución local sin fricción:** cualquier estudiante puede levantar frontend, API REST, base de datos SQLite (D1), almacenamiento de archivos (R2) y tareas programadas con un único comando (`npm run dev`), sin Docker ni servidores externos.
- **Despliegue real opcional en el plan gratuito de Cloudflare:** la misma configuración de `wrangler.jsonc` funciona en local y en producción.
- **Separación de responsabilidades (Arquitectura en capas / Hexagonal pragmática):** la lógica económica y las reglas de dominio residen en `src/domain` y `src/application`, desacopladas de HTTP (Hono), base de datos (D1/Drizzle) y servicios externos simulados.
- **Diseño dirigido por patrones GoF:** se aplican patrones creacionales, estructurales y de comportamiento de forma justificada para cumplir el Principio Abierto/Cerrado, bajo acoplamiento y alta cohesión.

```mermaid
flowchart LR
    Browser["Navegador (Escritorio / Móvil)<br/>React + Vite + Tailwind SPA"]

    subgraph Worker["Cloudflare Worker único (wrangler.jsonc)"]
        Assets["Workers Static Assets<br/>(HTML/JS/CSS)"]
        API["Hono REST API<br/>(/api/v1/* + Middlewares RBAC/Auth)"]
        Cron["Cron Triggers<br/>(scheduled() + disparos demo)"]
        App["Capa de Aplicación<br/>(Facades, Commands, Observers, Batch)"]
        Domain["Capa de Dominio<br/>(Entidades, States, Strategies, Builders)"]
        Infra["Capa de Infraestructura<br/>(Repos Drizzle, R2, pdf-lib, Adapters)"]
    end

    D1[("Cloudflare D1<br/>(SQLite local / remoto)")]
    R2[("Cloudflare R2<br/>(PDFs, Adjuntos, Backups)")]
    Sim["Simuladores Deterministas<br/>(Email, WhatsApp, Pasarela/Banco)"]

    Browser -->|UI| Assets
    Browser -->|JSON / Cookies HttpOnly| API
    API --> App
    Cron --> App
    App --> Domain
    App --> Infra
    Infra --> D1
    Infra --> R2
    Infra --> Sim
```

---

## 2. Stack tecnológico y justificación

| Capa | Tecnología | Justificación |
|---|---|---|
| **Runtime y Hosting** | **Cloudflare Workers** + **Workers Static Assets** | Un único despliegue para frontend y backend; emulación local idéntica a producción mediante Wrangler/Miniflare. |
| **Lenguaje** | **TypeScript (estricto)** | Tipado compartido entre cliente, servidor, dominio y esquemas de validación; evita errores en cálculos y contratos. |
| **Build & Dev Server** | **Vite** + **`@cloudflare/vite-plugin`** | Levanta React con HMR y el runtime real de Cloudflare Workers (con D1 y R2 locales) en un solo `npm run dev`. |
| **Frontend** | **React 19 + React Router + Tailwind CSS** | Ecosistema estándar, rápido para construir dashboards, formularios con autoguardado y diseño responsive móvil/escritorio. |
| **Backend / API REST** | **Hono** | Framework ultraligero diseñado para Workers; middlewares limpios para sesiones, RBAC centralizado, manejo de errores y API REST documentada. |
| **Base de datos** | **Cloudflare D1 (SQLite)** + **Drizzle ORM** | Base de datos relacional con migraciones SQL (`migrations/`) y transacciones atómicas; en local es un archivo SQLite automático bajo `.wrangler/state/`. |
| **Almacenamiento de objetos** | **Cloudflare R2** | Almacena PDFs inmutables, adjuntos, paquetes de gestoría y copias de seguridad; emulado localmente por Wrangler sin configuración extra. |
| **Generación de PDFs** | **`pdf-lib`** | 100 % JavaScript/TypeScript compatible con el isolate V8 de Workers (no requiere Chromium/Puppeteer ni binarios nativos). |
| **Validación** | **Zod** | Esquemas compartidos entre formularios React, endpoints Hono e importador CSV, con mensajes claros en lenguaje de negocio. |
| **Testing** | **Vitest** (+ `@cloudflare/vitest-pool-workers`) | Pruebas unitarias rápidas del motor financiero/dominio y pruebas de integración contra D1/R2 en el runtime de Workers. |
| **Criptografía** | **Web Crypto API** (estándar Workers) | Hashing de contraseñas (`PBKDF2-SHA256` con sal aleatoria) y generación de tokens de sesión/recuperación sin dependencias nativas. |

---

## 3. Estructura de carpetas del proyecto

```text
invoiceh.com/
├── docs/
│   └── ARCHITECTURE.md          # Este documento
├── migrations/                  # Migraciones SQL incrementales para D1 (generadas con Drizzle)
├── seeds/                       # Datos sintéticos realistas (empresas ficticias, planes, histórico)
├── src/
│   ├── client/                  # Frontend React SPA (Workers Static Assets)
│   │   ├── api/                 # Cliente HTTP tipado hacia /api/v1
│   │   ├── components/          # UI reutilizable (tablas paginadas, modales, badges de estado)
│   │   ├── features/            # Vistas organizadas por área funcional (dashboard, clientes, facturas...)
│   │   ├── hooks/               # Autoguardado de borradores, permisos en UI, debounce búsqueda
│   │   └── main.tsx
│   ├── worker/                  # Entrypoint de Cloudflare Worker
│   │   ├── index.ts             # Exporta fetch (Hono) y scheduled (Cron Triggers)
│   │   ├── middleware/          # authSession, rbacGuard, errorHandler, structuredLogger
│   │   └── routes/              # Rutas REST /api/v1/* organizadas por módulo
│   ├── domain/                  # Lógica de negocio pura (sin dependencias de Hono ni D1)
│   │   ├── security/            # Jerarquía de roles, permisos y reglas de delegación
│   │   ├── clients/             # Estados de cliente, validación fiscal, reglas de contactos y RGPD
│   │   ├── subscriptions/       # Planes, tramos anuales, estrategias de prorrateo
│   │   ├── billing/             # Máquina de estados de Factura, Builder de Factura, líneas, impuestos
│   │   ├── payments/            # Motor de conciliación, discrepancias, incidencias, incobrables
│   │   ├── operations/          # Reglas de aprobación, alertas corporativas, objetivos
│   │   └── automation/          # Calendario laboral, plantillas, estado de entrega, idempotencia
│   ├── application/             # Casos de uso y orquestación
│   │   ├── facades/             # FacturacionFacade, ConciliacionFacade, CierrePeriodoFacade...
│   │   ├── commands/            # Comandos aprobables y reversibles (Command pattern)
│   │   ├── events/              # EventBus interno + Observers (Auditoría, Notificaciones)
│   │   └── batch/               # TareaBatchTemplate y procesos mensuales/recordatorios/backups
│   ├── infrastructure/          # Adaptadores concretos (D1, R2, PDF, simuladores)
│   │   ├── db/                  # Esquema Drizzle y repositorios D1
│   │   ├── storage/             # Repositorio R2 + DocumentDownloadProxy
│   │   ├── pdf/                 # Generador PDF con pdf-lib (facturas e informes)
│   │   ├── export/              # Exportadores CSV (UTF-8) y PDF + paquetes para gestoría
│   │   └── simulators/          # Adaptadores simulados de Email, WhatsApp y Pasarela/Banco
│   └── shared/                  # Código compartido cliente + servidor
│       ├── schemas/             # Validaciones Zod
│       ├── money.ts             # Aritmética entera en céntimos (precisión fija)
│       └── datetime.ts          # Utilidades UTC y conversión a fecha de negocio
├── tests/
│   ├── domain/                  # Pruebas unitarias de reglas económicas y patrones
│   └── integration/             # Pruebas de endpoints y D1/R2 en runtime de Workers
├── wrangler.jsonc               # Configuración de Worker, D1, R2, Cron y observabilidad
├── vite.config.ts               # Vite + @cloudflare/vite-plugin
├── drizzle.config.ts            # Configuración de migraciones D1
└── package.json
```

---

## 4. Arquitectura por módulos (alineación con el UML)

El monolito modular refleja directamente los **7 módulos** del diagrama de clases unificado:

1. **Módulo 1 — Seguridad, Roles y Auditoría:** autenticación corporativa (`@turbineh.com`), gestión de sesiones, jerarquía inclusiva de roles (`Lector` → `Administrador` → `Superadministrador`), delegaciones temporales y registro de auditoría *append-only*.
2. **Módulo 2 — Clientes y Estructura Comercial:** ficha comercial y datos fiscales diferenciados, asignación de cartera, relación N:M entre `Cliente` y `PersonaContacto` (con rol, idioma y consentimiento WhatsApp por empresa), etiquetas operativas, centros de coste, adjuntos y solicitudes de anonimización.
3. **Módulo 3 — Suscripciones, Planes y Tarifas:** planes tarifarios, escalados en `TramoAnual`, suscripciones con prorrateo inicial/pausas/bajas, `HistoricoTarifa` y `PropuestaAjuste` anual.
4. **Módulo 4 — Facturación y Documentos Contables:** `Factura`, `LineaFactura`, `SerieNumeracion`, `FacturaRectificativa`, `Presupuesto`, `ConceptoCatalogo` y `TasaCambioHistorica`.
5. **Módulo 5 — Pagos, Conciliación e Incidencias:** `EventoCobro`, `ConciliacionPago`, `DiscrepanciaCobro`, `IncidenciaFacturacion` y `ExpedienteIncobrable`.
6. **Módulo 6 — Operativa Diaria, Aprobaciones y Reporting:** `SolicitudAprobacion`, `ReglaAlertaCorporativa`, `NotificacionInterna`, `ComentarioInterno`, `ObjetivoFinanciero` y `VistaGuardadaInforme`.
7. **Módulo 7 — Automatización, Comunicaciones y Configuración Global:** `ConfiguracionEmisor`, `PeriodoContable`, `TareaBatch`, `PlantillaNotificacion`, `RegistroEnvio`, `IntentoEnvio`, `CopiaSeguridad`, `PaqueteExportacionGestoria` y `CalendarioLaboral`.

**Regla de comunicación entre módulos:** las rutas HTTP hablan con las **Fachadas** (`src/application/facades`), y los efectos secundarios transversales (auditoría, notificaciones internas, pausas de recordatorios) se propagan mediante eventos de dominio (**Observer**) para evitar dependencias circulares entre módulos.

---

## 5. Aplicación de Patrones de Diseño (Sesión 3.1)

Los patrones de diseño vistos en la asignatura se aplican únicamente donde resuelven un problema real del dominio de InvoiceH:

### 5.1. Patrones Creacionales

| Patrón | Ubicación en InvoiceH | Problema que resuelve |
|---|---|---|
| **Factory Method** | `NotifierFactory` (`EmailNotifierFactory`, `WhatsAppNotifierFactory`) y `ReportExporterFactory` (`CsvExporterFactory`, `PdfExporterFactory`) | Desacopla el motor de envíos y el generador de informes de las clases concretas, permitiendo añadir nuevos canales o formatos respetando el Principio Abierto/Cerrado. |
| **Builder** | `FacturaBuilder` y `PaqueteGestoriaBuilder` | Construye paso a paso objetos complejos con múltiples partes opcionales (cabecera, snapshot fiscal congelado, líneas, descuentos, impuestos, divisa, tasa de cambio y serie) garantizando un objeto consistente antes de emitir. |
| **Singleton** *(acotado al isolate)* | `ConfiguracionEmisorCache` / `CalendarioLaboralProvider` | Mantiene una única instancia compartida en memoria del isolate del Worker (con invalidación explícita cuando el Superadministrador actualiza parámetros globales) para evitar lecturas repetitivas a D1 en una misma ejecución. |

### 5.2. Patrones Estructurales

| Patrón | Ubicación en InvoiceH | Problema que resuelve |
|---|---|---|
| **Adapter** | `BankTransferPaymentAdapter`, `SimulatedGatewayAdapter` (hacia `IPaymentEventSource`) y `SimulatedWhatsAppAdapter` (hacia `INotificationChannel`) | Traduce entradas heterogéneas de distintas fuentes de cobro o canales externos simulados a una interfaz unificada del dominio (`EventoCobro` / envío normalizado), desacoplando el núcleo de proveedores externos. |
| **Proxy** | `AuthorizationServiceProxy` y `SecureDocumentProxy` (descargas R2) | Centraliza el control de acceso (rol, cartera asignada y delegaciones vigentes) y registra auditoría antes de permitir operaciones sensibles o descargar un PDF/adjunto de R2, evitando lógica de permisos dispersa. |
| **Facade** | `FacturacionFacade`, `ConciliacionFacade`, `OperativaDiariaFacade` | Oculta la coordinación compleja entre múltiples entidades (validar periodo abierto, validar datos fiscales, numerar serie, calcular totales, generar PDF en R2, emitir evento de auditoría y programar envío) tras un punto de entrada simple para los endpoints Hono. |
| **Decorator** | `BusinessDayDeferredNotifierDecorator`, `AttemptLoggingNotifierDecorator`, `RetryNotifierDecorator` sobre `INotifier` | Añade dinámicamente aplazamiento en festivos, registro inmutable en `IntentoEnvio` y política de reintentos sobre cualquier canal de envío sin provocar una explosión combinatoria de subclases. |

### 5.3. Patrones de Comportamiento

| Patrón | Ubicación en InvoiceH | Problema que resuelve |
|---|---|---|
| **State** | `FacturaState` (`BorradorState`, `PendienteAprobacionState`, `ListaParaEmitirState`, `EmitidaState`, `VencidaState`, `PagadaState`, `AnuladaState`, `RectificadaState`, `IncobrableState`) y `SuscripcionState` | Elimina condicionales masivos `if/switch` sobre el estado de la factura y garantiza por polimorfismo qué operaciones son legales en cada fase (p. ej. impedir edición directa tras `EMITIDA` o impedir emisión si el periodo está cerrado). |
| **Strategy** | `IProrrateoStrategy` (`ProrrateoDiasRealesStrategy`), `IConciliacionStrategy` (`ConciliacionExactaStrategy`, `ConciliacionPorReferenciaStrategy`), `IAlertaRuleStrategy` (`DesviacionPorcentualStrategy`, `VencimientoProximoStrategy`) | Encapsula algoritmos intercambiables de negocio y permite probar cada regla económica de forma aislada. |
| **Observer** | `DomainEventBus` con observadores `AuditoriaObserver`, `NotificacionInternaObserver`, `EntregaEstadoObserver` | Cuando ocurre un evento (`FacturaEmitida`, `CobroAmbiguoDetectado`, `EnvioRebotado`, `ComentarioConMencion`), todos los módulos interesados reaccionan automáticamente sin acoplar la entidad emisora. |
| **Template Method** | `TareaBatchTemplate` (subclases: `FacturacionMensualBatch`, `RecordatoriosPagoBatch`, `RevisionTramosBatch`, `CopiaSeguridadBatch`) | Define el esqueleto fijo de cualquier tarea automática: comprobar clave de idempotencia → cargar elementos elegibles → procesar cada elemento en `try/catch` aislando excepciones → registrar resumen y estado final. |
| **Command** | `AprobarDescuentoCommand`, `DeclararIncobrableCommand`, `EmitirRectificativaCommand`, `RevertirConciliacionCommand`, `PausarRecordatoriosCommand` | Encapsula solicitudes administrativas como objetos auditables (compatibles con la bandeja de aprobaciones, validación anti-autoaprobación y soporte de `undo()` en acciones reversibles). |

```mermaid
classDiagram
    direction LR
    class Factura {
        -estado: IFacturaState
        +editar()
        +solicitarAprobacion()
        +emitir()
        +marcarPagada()
        +rectificar()
    }
    class IFacturaState {
        <<interface>>
        +editar(f: Factura)
        +emitir(f: Factura)
        +marcarPagada(f: Factura)
    }
    class BorradorState
    class EmitidaState
    class PagadaState

    Factura --> IFacturaState : delega comportamiento
    IFacturaState <|.. BorradorState
    IFacturaState <|.. EmitidaState
    IFacturaState <|.. PagadaState
```

---

## 6. Modelo de datos y almacenamiento (D1 + R2)

### 6.1. Convenciones de integridad en D1 (SQLite)

- **Precisión financiera fija:** todos los importes monetarios se almacenan como enteros en unidad mínima (`INTEGER`, céntimos, p. ej. `12550` = 125,50) y los porcentajes en puntos básicos (`INTEGER`, p. ej. `2100` = 21,00 %) para evitar errores de coma flotante y garantizar coincidencia exacta al céntimo entre BD, PDF y dashboard.
- **Marcas temporales en UTC:** todas las fechas/horas se persisten en formato ISO-8601 UTC (`TEXT`), distinguiendo fechas contables (`YYYY-MM-DD`) de instantes de auditoría (`YYYY-MM-DDTHH:mm:ss.sssZ`).
- **Numeración correlativa sin saltos ni duplicados:** la asignación del número oficial se realiza únicamente al pasar una factura a `EMITIDA`, dentro de una operación atómica en D1 que incrementa `SerieNumeracion.ultimoNumero` (`UPDATE ... RETURNING ultimo_numero`) y persiste la factura en la misma transacción. Las facturas `BORRADOR` y `MIGRADA` no consumen serie.
- **Inmutabilidad histórica:** al emitirse una factura, se guarda un *snapshot* JSON inmutable de `datosFiscalesEmision` (emisor + receptor), la categoría vigente en ese instante y la `TasaCambioHistorica` aplicada para reporting en moneda base.
- **Concurrencia optimista:** las fichas editables (`Cliente`, `Factura` en borrador, `Suscripcion`) incluyen columna `version INTEGER`; cualquier `UPDATE` verifica `WHERE id = ? AND version = ?` y devuelve `409 Conflict` si otro usuario guardó cambios antes.
- **Auditoría inmutable y RGPD:** `RegistroAuditoria` solo expone inserción (`INSERT`) y lectura (`SELECT`); nunca `UPDATE` ni `DELETE`. Ante una `SolicitudAnonimizacion` confirmada, se sobrescriben únicamente los campos personales operativos de `PersonaContacto` / `Cliente` manteniendo intactos los importes, la auditoría y los PDFs legales en R2.
- **Paginación e índices:** todos los listados (clientes, facturas, auditoría, cobros) implementan paginación en servidor (`limit`/`offset` o cursor) e índices en D1 sobre `cliente_id`, `estado`, `fecha_emision`, `numero_factura` y `id_fiscal`.

### 6.2. Organización de objetos en Cloudflare R2

| Prefijo en R2 | Contenido | Política de ciclo de vida |
|---|---|---|
| `invoices/{anio}/{serie}/{facturaId}.pdf` | PDF legal inmutable de cada factura emitida | Permanente, nunca sobrescrito tras emisión |
| `attachments/{entidad}/{entidadId}/{uuid}_{nombre}` | Adjuntos de clientes, facturas y evidencias de presupuestos | Validación estricta de MIME y tamaño máximo |
| `gestoria/{periodoId}/v{version}.zip` | Paquetes periódicos exportados para gestoría | Versionados e inmutables |
| `backups/{fechaUTC}/backup.json.gz` | Copias de seguridad lógicas generadas por `TareaBatch` | Retención configurable |
| `tmp/reports/{uuid}.{csv\|pdf}` | Informes temporales bajo demanda | Limpieza automática periódica sin tocar documentos legales |

Ningún bucket R2 se expone públicamente: toda descarga pasa por `/api/v1/documents/:id/download` protegido por `SecureDocumentProxy`.

---

## 7. Seguridad, autenticación y control de acceso (RBAC)

- **Acceso corporativo:** el inicio de sesión exige correo con dominio `@turbineh.com` y contraseña verificada con `PBKDF2-SHA256` (Web Crypto API). La interfaz `IAuthProvider` queda modularizada para incorporar 2FA en el futuro sin alterar el esquema de `Usuario`.
- **Sesiones seguras:** el token opaco de sesión se guarda hasheado en la tabla `Sesion` (D1) y se envía al navegador en cookie `HttpOnly`, `Secure` (en HTTPS), `SameSite=Lax`. Un middleware valida en cada petición la vigencia, expiración por inactividad y estado de cuenta (`ACTIVA`).
- **Protección frente a fuerza bruta:** contador de intentos fallidos por cuenta/IP con bloqueo temporal progresivo y recuperación mediante enlace temporal de un solo uso (simulado en bandeja de salida local).
- **RBAC jerárquico centralizado:**
  - Niveles inclusivos: `LECTOR (1)` < `ADMINISTRADOR (2)` < `SUPERADMINISTRADOR (3)`.
  - Un único módulo central (`AccessControlService` + `AuthorizationServiceProxy`) decide en el servidor qué registros puede ver o modificar cada usuario, teniendo en cuenta:
    1. Su rol y permisos.
    2. Sus clientes asignados (`AsignacionCliente`).
    3. Las delegaciones temporales vigentes (`DelegacionTemporal`).
    4. La regla anti-autoaprobación cuando una solicitud supera el umbral configurado.
- **Prevención de envíos duplicados:** los endpoints críticos (emitir factura, registrar cobro, cerrar periodo) aceptan cabecera `Idempotency-Key` verificada en D1, complementada con deshabilitación de botones en la interfaz React.

---

## 8. Procesos en segundo plano, idempotencia y simuladores

### 8.1. Tareas automáticas y demostrabilidad académica

En `wrangler.jsonc` se configuran **Cron Triggers** (por ejemplo, ejecución diaria a las `02:00 UTC`) que invocan el handler `scheduled()` del Worker para:
1. Generar la facturación recurrente del día 1 de mes (y prorrateos pendientes).
2. Evaluar recordatorios de pago respetando el `CalendarioLaboral` y los plazos particulares de cada cliente.
3. Detectar revisiones anuales de tramo, expirar delegaciones temporales, limpiar informes temporales y generar copias de seguridad.

> **Modo Demo Universitaria:** además del `scheduled()` real, el panel de Administración/Superadministración incluye acciones explícitas («Ejecutar facturación mensual para fecha X», «Ejecutar ciclo de recordatorios», «Simular llegada de cobros») que invocan exactamente la misma `TareaBatchTemplate` con una fecha de simulación controlada, permitiendo demostrar cualquier escenario durante la evaluación en clase.

### 8.2. Idempotencia y tolerancia a fallos

Cada ejecución batch registra una fila en `TareaBatch` con una `claveIdempotencia` determinista (por ejemplo, `RECURRING_BILLING:2026-05` o `REMINDER:invoice-42:D-3`). Si el proceso se interrumpe a mitad de un lote y se reanuda, omite automáticamente los registros ya procesados y continúa con los restantes; cualquier cliente con datos inconsistentes se aísla en una `IncidenciaFacturacion` sin detener el lote global.

### 8.3. Simuladores deterministas (sin costes externos)

- **Simulador de Email y WhatsApp:** persiste cada intento real en `RegistroEnvio` e `IntentoEnvio` (canal, destinatario fijo, fecha, resultado). Permite configurar correos de prueba que «rebotan» (p. ej. `*@bounce.test`) para demostrar el flujo de contingencia: rebote de correo → apertura de incidencia + pausa de recordatorios → aviso complementario simulado por WhatsApp si hay teléfono válido y consentimiento registrado (sin marcar el PDF como entregado).
- **Simulador de Pasarela / Banco:** panel y endpoint webhook (`/api/v1/integrations/payments/webhook`) capaz de inyectar eventos de cobro normalizados para probar los 4 casos clave: coincidencia exacta (conciliación automática), pago parcial, sobrepago y referencia ambigua (retención en bandeja manual y enrutamiento de alerta a responsable único o a administración según cartera).

---

## 9. Entorno de desarrollo local, despliegue y observabilidad

### 9.1. Configuración base (`wrangler.jsonc`)

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "invoiceh",
  "main": "src/worker/index.ts",
  "compatibility_date": "2026-12-10",
  "assets": {
    "directory": "./dist/client",
    "not_found_handling": "single-page-application"
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "invoiceh-db",
      "database_id": "local-dev-placeholder",
      "migrations_dir": "migrations"
    }
  ],
  "r2_buckets": [
    {
      "binding": "STORAGE",
      "bucket_name": "invoiceh-storage"
    }
  ],
  "triggers": {
    "crons": ["0 2 * * *"]
  },
  "observability": {
    "enabled": true,
    "traces": {
      "enabled": true
    }
  }
}
```

> Tras cualquier cambio de bindings en `wrangler.jsonc`, se ejecuta `npx wrangler types` para mantener sincronizados los tipos de `Env`.

### 9.2. Flujo de trabajo en un ordenador local (3 pasos)

```bash
# 1. Instalar dependencias
npm install

# 2. Aplicar migraciones SQL y cargar datos sintéticos en el D1 local
npm run db:migrate:local
npm run db:seed:local

# 3. Arrancar la aplicación completa (React + Hono Worker + D1 + R2 locales)
npm run dev
```

### 9.3. Estrategia de pruebas y observabilidad

- **Pruebas automatizadas (`npm test`):** suite en Vitest orientada a validar con claridad las reglas económicas críticas (prorrateo por días reales incluido el último día de mes, generación mensual idempotente, vencimientos con calendario laboral, cálculo de IVA/totales al céntimo, permisos RBAC/carteras, conciliación exacta/parcial/ambigua y máquina de estados de facturas).
- **Observabilidad:** logs estructurados en JSON y trazas activadas en Cloudflare Workers (`observability.enabled` + `observability.traces.enabled`), complementados dentro de la aplicación con el panel de salud (`TareaBatch`, colas/intentos de envío, errores de conectores simulados y última copia de seguridad).
- **Separación de secretos:** variables sensibles y claves API de integración se gestionan fuera del repositorio (`.dev.vars` en local ignorado por Git y `wrangler secret put` en despliegue).
