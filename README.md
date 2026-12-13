# InvoiceH — Plataforma de Facturación y Gestión de Cobros (TurbineH)

Aplicación web full-stack de facturación recurrente/puntual, conciliación de cobros, operativa diaria, reporting ejecutivo y gobierno administrativo, desarrollada como proyecto universitario para la asignatura **Análisis y Diseño de Aplicaciones** (caso de estudio **TurbineH**).

> **Despliegue en vivo (Cloudflare Workers):** https://invoiceh.damonkeanedkl.workers.dev  
> **Aviso:** todos los datos precargados (`seeds/seed.sql`) son 100 % sintéticos y todas las integraciones externas (Email, WhatsApp, Banco y Pasarela de Pagos) funcionan mediante adaptadores simulados deterministas, sin dependencias de servicios de pago ni IA.

---

## Stack tecnológico

- **Runtime & Despliegue:** Cloudflare Workers (V8 isolate) + Workers Static Assets (`@cloudflare/vite-plugin`), Cron Trigger diario (`0 2 * * *`).
- **Backend / API REST:** TypeScript estricto + Hono (`/api/v1/*`) + Zod.
- **Frontend SPA:** React 19 + Vite + React Router + Tailwind CSS.
- **Persistencia:** Cloudflare D1 (SQLite) con Drizzle ORM (`migrations/0001`..`0013`) y Cloudflare R2 privado (`invoices/`, `attachments/`, `gestoria/`, `backups/`, `tmp/reports/`).
- **Documentos y criptografía en V8:** `pdf-lib` (PDFs legales e informes), Web Crypto API (`PBKDF2-SHA256`, SHA-256), Web Streams (`CompressionStream('gzip')`) y empaquetador ZIP puro en TypeScript.
- **Testing:** Vitest (unitarios de dominio + integración en `workerd` con `@cloudflare/vitest-plugin`).

---

## Arranque rápido en local

Requisitos previos: **Node.js >= 20.19** (no requiere Docker ni cuentas externas).

```bash
# 1. Instalar dependencias
npm install

# 2. Aplicar las 13 migraciones SQL en D1 local
npm run db:migrate:local

# 3. Cargar datos sintéticos de demostración (idempotente)
npm run db:seed:local

# 4. Levantar React + Hono Worker + D1 + R2 locales
npm run dev
```

La aplicación quedará disponible en `http://localhost:5173`.

### Cuentas sintéticas de demostración

| Rol | Correo corporativo | Contraseña demo | Alcance |
|---|---|---|---|
| **Superadministrador** | `superadmin@turbineh.com` | `TurbineH!2026` | Control total (emisor, reapertura de periodos, backups, claves API, usuarios) |
| **Administrador** | `admin@turbineh.com` | `TurbineH!2026` | Gestión global de clientes, facturación, cobros, aprobaciones, gestoría y RGPD |
| **Lector (cartera 1)** | `lector@turbineh.com` | `TurbineH!2026` | Consulta y operativa acotada a su cartera asignada y delegaciones activas |
| **Lector (cartera 2)** | `lector2@turbineh.com` | `TurbineH!2026` | Consulta y operativa acotada a su cartera asignada |

---

## Comandos principales

```bash
npm run dev                  # Desarrollo local (React + Hono + D1 + R2 en workerd)
npm run typecheck            # Verificación TypeScript estricto (tsc -b --noEmit)
npm test                     # Suite completa Vitest (unitarios + integración)
npm run test:unit            # Solo tests unitarios de dominio
npm run test:integration     # Solo tests de integración Workers/D1/R2
npm run build                # Compilar cliente React y bundle del Worker
npm run db:migrate:local     # Aplicar migraciones D1 en local
npm run db:seed:local        # Cargar seed sintético en D1 local
npm run db:migrate:remote    # Aplicar migraciones D1 en Cloudflare
npm run db:seed:remote       # Cargar seed sintético en Cloudflare D1
npm run deploy               # Compilar y desplegar en Cloudflare Workers
npx wrangler types           # Regenerar tipos Env tras editar wrangler.jsonc
```

---

## Módulos y funcionalidades implementadas (12 Vertical Slices)

1. **Infraestructura y Salud** (`SLICE-01`): esqueleto Cloudflare Workers + D1 + R2, dinero en céntimos enteros (`src/shared/money.ts`) y fechas UTC (`src/shared/datetime.ts`).
2. **Seguridad, RBAC y Auditoría** (`SLICE-02`): login `@turbineh.com` con `PBKDF2-SHA256`, cookies `HttpOnly`, bloqueo por intentos fallidos, jerarquía inclusiva (`Lector < Administrador < Superadministrador`) y `RegistroAuditoria` *append-only*.
3. **Clientes, Contactos y Cartera** (`SLICE-03`): ficha comercial/fiscal internacional, contactos N:M por empresa con idioma y consentimiento WhatsApp, detección de duplicados (`RB-19`), etiquetas, cartera y delegaciones temporales.
4. **Planes, Tramos y Suscripciones** (`SLICE-04`): planes tarifarios escalados por tramos anuales, prorrateo por días reales, pausas temporales, bajas con preservación de recobro y propuestas de ajuste de tarifa.
5. **Facturación, Catálogo y Presupuestos** (`SLICE-05`): catálogo de conceptos, presupuestos convertibles a factura, numeración atómica sin saltos, snapshot fiscal inmutable, centros de coste y multidivisa con tasa histórica.
6. **PDFs Inmutables en R2 y Rectificativas** (`SLICE-06`): generación de PDF con `pdf-lib`, almacenamiento privado en R2 sin URLs públicas, adjuntos y facturas rectificativas totales/parciales.
7. **Comunicaciones y Calendario Laboral** (`SLICE-07`): calendario laboral, plantillas multiidioma versionadas, simuladores de Email y WhatsApp con protocolo de rebote y registro de intentos.
8. **Batch Idempotente y Modo Demo** (`SLICE-08`): facturación mensual día 1, recordatorios programados, mantenimiento diario, Cron `0 2 * * *`, modo demo universitaria y Panel de Salud.
9. **Pagos, Conciliación, Incidencias e Incobrables** (`SLICE-09`): ingesta bancaria/pasarela simulada, conciliación automática y manual, discrepancias, reversiones auditadas, incidencias y expedientes incobrables.
10. **Mesa de Trabajo Diaria y Aprobaciones** (`SLICE-10`): bandeja operativa diaria, flujo de aprobaciones con regla anti-autoaprobación y deshacer reversible, reglas de alerta corporativa, notificaciones y comentarios con `@menciones`.
11. **Dashboard Financiero, Informes y Búsqueda Global** (`SLICE-11`): KPIs en moneda base con *drill-down*, objetivos financieros, exportación CSV/PDF con vistas guardadas y búsqueda global.
12. **Gobierno, Periodos, Gestoría, Importación, RGPD, Backups y API Externa** (`SLICE-12`): configuración del emisor, cierre/reapertura de periodos contables (`RB-08`), paquetes `.zip` versionados para gestoría, importación CSV de clientes y facturas `MIGRADA`, flujo RGPD (CU-54), copias de seguridad `.json.gz` con verificación *dry-run* y API externa autenticada (`/api/v1/external/*`).

---

## Patrones de diseño GoF implementados

| Patrón GoF | Implementación principal en el código |
|---|---|
| **Proxy** | `AuthorizationServiceProxy` ([authorization-proxy.ts](./src/application/security/authorization-proxy.ts)), `SecureDocumentProxy` ([secure-document-proxy.ts](./src/application/documents/secure-document-proxy.ts)) |
| **Observer** | `DomainEventBus` + `AuditoriaObserver` ([domain-event-bus.ts](./src/application/events/domain-event-bus.ts)) |
| **State** | `SuscripcionState` ([suscripcion-state.ts](./src/domain/subscriptions/suscripcion-state.ts)), `FacturaState` ([factura-state.ts](./src/domain/billing/factura-state.ts)) |
| **Strategy** | `ProrrateoDiasRealesStrategy` ([prorrateo-strategy.ts](./src/domain/subscriptions/prorrateo-strategy.ts)), motor de conciliación ([reconciliation-strategy.ts](./src/domain/payments/reconciliation-strategy.ts)), reglas de alerta ([alert-strategy.ts](./src/domain/operations/alert-strategy.ts)) |
| **Builder** | `FacturaBuilder` ([factura-builder.ts](./src/domain/billing/factura-builder.ts)), `PaqueteGestoriaBuilder` ([paquete-gestoria-builder.ts](./src/domain/governance/paquete-gestoria-builder.ts)) |
| **Facade** | `FacturacionFacade`, `ConciliacionFacade`, `GobiernoFacade`, `ReportingFacade` (`src/application/facades/`) |
| **Factory Method** | `NotifierFactory` ([notifier-factory.ts](./src/domain/automation/notifier-factory.ts)), `ReportExporterFactory` ([report-exporter-registry.ts](./src/infrastructure/export/report-exporter-registry.ts)) |
| **Adapter** | `SimulatedEmailAdapter`, `SimulatedWhatsAppAdapter`, `BankTransferPaymentAdapter`, `SimulatedGatewayAdapter` (`src/infrastructure/simulators/`) |
| **Decorator** | `BusinessDayDeferredNotifierDecorator`, `AttemptLoggingNotifierDecorator`, `RetryNotifierDecorator` ([notifier-decorators.ts](./src/domain/automation/notifier-decorators.ts)) |
| **Template Method** | `TareaBatchTemplate` ([tarea-batch-template.ts](./src/application/batch/tarea-batch-template.ts)), `CopiaSeguridadBatch` ([copia-seguridad-batch.ts](./src/application/batch/copia-seguridad-batch.ts)), `ReportGenerationTemplate` ([report-generation-template.ts](./src/application/reporting/report-generation-template.ts)) |
| **Command** | `IAdminCommand` + `CommandExecutor` ([admin-command.ts](./src/application/commands/admin-command.ts)) |
| **Singleton** *(acotado al isolate)* | `ConfiguracionEmisorCache` ([configuracion-emisor-cache.ts](./src/infrastructure/cache/configuracion-emisor-cache.ts)) |

> Ver explicación detallada y trazabilidad completa con los PDFs de la Sesión 3.1 en [`DISEÑO.md`](./DISEÑO.md).

---

## Documentación del repositorio

- [`IDEA.md`](./IDEA.md) — Visión de producto, perfiles, pilares y alcance.
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — Arquitectura, módulos UML, patrones GoF, persistencia y seguridad.
- [`docs/SLICES.md`](./docs/SLICES.md) — Mapa general de los 12 vertical slices y enlaces a `docs/slices/SLICE-01.md`..`SLICE-12.md`.
- [`docs/MANUAL_USUARIO.md`](./docs/MANUAL_USUARIO.md) — Manual de usuario completo por secciones, roles y flujos de la interfaz web.
- [`docs/OPERATIONS.md`](./docs/OPERATIONS.md) — Despliegue en Cloudflare Workers, procedimiento de backups/restauración y referencia cURL de la API externa `/api/v1/external/*`.
- [`AGENTS.md`](./AGENTS.md) — Invariantes no negociables del dominio y flujo de trabajo del repositorio.
