# SLICES — InvoiceH (Plan General de Vertical Slices)

## 1. Propósito de este documento

Este documento define la **división general en 12 vertical slices** para implementar la aplicación web **InvoiceH** siguiendo [IDEA.md](../IDEA.md) y [ARCHITECTURE.md](./ARCHITECTURE.md).

- Cada slice es **vertical y autónomo**: atraviesa base de datos (D1), dominio/patrones, API (Hono), interfaz (React) y pruebas (Vitest), dejando la aplicación ejecutable y demostrable al terminar.
- Cada slice está dimensionado para poder ejecutarse limpiamente en **un único chat/prompt de Claude Code**.
- Este documento es únicamente el **mapa general**. El detalle exhaustivo de cada entrega (contrato exacto, criterios de aceptación, **Definition of Done** y **tests rigurosos**) se especificará de forma independiente en `docs/slices/SLICE-01.md` … `docs/slices/SLICE-12.md`.

---

## 2. Mapa de dependencias y progresión

```mermaid
flowchart TD
    S01["Slice 1: Walking Skeleton"]
    S02["Slice 2: Auth, RBAC y Auditoría"]
    S03["Slice 3: Clientes, Contactos y Cartera"]
    S04["Slice 4: Planes, Tramos y Suscripciones"]
    S05["Slice 5: Facturación, Presupuestos y Estados"]
    S06["Slice 6: PDFs en R2, Descarga Segura y Rectificativas"]
    S07["Slice 7: Comunicaciones, Calendario y Simuladores"]
    S08["Slice 8: Batch Mensual Idempotente y Modo Demo"]
    S09["Slice 9: Pagos, Conciliación, Incidencias e Incobrables"]
    S10["Slice 10: Mesa Diaria, Aprobaciones, Comentarios y Alertas"]
    S11["Slice 11: Dashboard Financiero, Informes y Búsqueda Global"]
    S12["Slice 12: Cierre de Periodos, Gestoría, CSV/Migración, RGPD y Backups"]

    S01 --> S02 --> S03 --> S04 --> S05 --> S06
    S06 --> S07 --> S08
    S06 --> S09
    S08 --> S10
    S09 --> S10
    S10 --> S11 --> S12
```

### Hitos de demostrabilidad
- **Tras Slice 1:** entorno local Cloudflare Workers (`D1` + `R2` + React + Hono + Vitest) funcionando con `npm run dev`.
- **Tras Slice 6:** ciclo completo de cliente → suscripción con prorrateo → factura emitida → PDF inmutable en R2 → rectificativa.
- **Tras Slice 10:** producto completo demostrable de extremo a extremo (incluyendo batch día 1, simuladores Email/WhatsApp/Pagos, conciliación, mesa diaria y todos los patrones GoF).
- **Tras Slice 12:** cobertura íntegra de reporting avanzado, cierre contable, gestoría, migración/CSV, RGPD y API externa.

---

## 3. Resumen tabular de los 12 Vertical Slices

| Slice | Nombre | Módulos UML | Patrones GoF principales | Depende de |
|---|---|---|---|---|
| **SLICE-01** | Walking Skeleton & Infraestructura base | Base transversal | — | Ninguno |
| **SLICE-02** | Autenticación, Roles (RBAC), Sesiones y Auditoría | Módulo 1 | **Proxy**, **Observer** | SLICE-01 |
| **SLICE-03** | Clientes, Datos Fiscales, Contactos y Cartera | Módulo 2 | **Proxy** *(cartera/delegación)* | SLICE-02 |
| **SLICE-04** | Planes Tarifarios, Tramos y Suscripciones con Prorrateo | Módulo 3 | **State**, **Strategy** | SLICE-03 |
| **SLICE-05** | Facturación Puntual, Catálogo, Presupuestos y Estados | Módulo 4 (A) | **Builder**, **State**, **Facade** | SLICE-04 |
| **SLICE-06** | PDFs Inmutables en R2, Descarga Segura y Rectificativas | Módulo 4 (B) | **Proxy** *(descargas R2)* | SLICE-05 |
| **SLICE-07** | Comunicaciones, Calendario Laboral y Simuladores | Módulo 7 (Com.) | **Factory Method**, **Adapter**, **Decorator** | SLICE-06 |
| **SLICE-08** | Facturación Mensual (Día 1), Batch Idempotente y Modo Demo | Módulo 7 (Batch) | **Template Method** | SLICE-07 |
| **SLICE-09** | Pagos, Conciliación, Discrepancias, Incidencias e Incobrables | Módulo 5 | **Adapter**, **Strategy**, **Facade** | SLICE-06 |
| **SLICE-10** | Mesa de Trabajo Diaria, Aprobaciones, Comentarios y Alertas | Módulo 6 (Op.) | **Command**, **Strategy**, **Observer** | SLICE-08, SLICE-09 |
| **SLICE-11** | Dashboard Financiero, Objetivos, Informes y Búsqueda Global | Módulo 6 (Rep.) | **Factory Method**, **Template Method** | SLICE-10 |
| **SLICE-12** | Gobierno, Cierre de Periodos, Gestoría, CSV/Migración, RGPD y Backups | Módulos 2 y 7 | **Singleton** *(isolate)*, **Builder** | SLICE-11 |

---

## 4. Descripción de cada Vertical Slice

### SLICE-01 — Walking Skeleton & Infraestructura base
- **Objetivo:** dejar operativo el esqueleto mínimo ejecutable del proyecto en local sobre Cloudflare Workers.
- **Alcance:** configuración de `package.json`, `wrangler.jsonc`, `vite.config.ts` (`@cloudflare/vite-plugin`), `drizzle.config.ts`, TypeScript estricto, React + Tailwind CSS, Hono (`/api/v1/health`), bindings locales de D1 y R2, utilidades compartidas (`money.ts` en céntimos y `datetime.ts` UTC), layout responsive base y configuración de Vitest.
- **Especificación detallada:** [`docs/slices/SLICE-01.md`](./slices/SLICE-01.md) *(completado)*.

### SLICE-02 — Autenticación, Roles (RBAC), Sesiones y Auditoría inmutable
- **Objetivo:** asegurar el acceso corporativo, el control de permisos centralizado y la trazabilidad transversal desde el inicio.
- **Alcance:** login exclusivo `@turbineh.com` con `PBKDF2`, sesiones con cookies `HttpOnly`, expiración por inactividad, bloqueo por intentos fallidos, recuperación de contraseña simulada, jerarquía inclusiva (`Lector < Administrador < Superadministrador`), `AuthorizationServiceProxy`, `DomainEventBus` + `AuditoriaObserver` (*append-only*), gestión básica de usuarios (alta y desactivación sin borrado de historial) y seed inicial con los 3 roles demo.
- **Especificación detallada:** [`docs/slices/SLICE-02.md`](./slices/SLICE-02.md) *(completado)*.

### SLICE-03 — Clientes, Datos Fiscales, Contactos y Cartera
- **Objetivo:** gestionar el directorio vivo de empresas clientes y su estructura comercial/de acceso.
- **Alcance:** alta y edición diferenciando datos comerciales y datos fiscales internacionales, alerta de duplicados por `idFiscal` (sin fusión automática), relación N:M entre `Cliente` y `PersonaContacto` (rol por empresa, idioma, consentimiento WhatsApp, bloqueo de borrado del único contacto de facturación activo), estados del cliente, asignación de cartera, delegación temporal con reversión automática, etiquetas operativas, concurrencia optimista (`version`), autoguardado de borrador y búsqueda/filtros (ubicación, sector, favoritos, recientes).
- **Especificación detallada:** [`docs/slices/SLICE-03.md`](./slices/SLICE-03.md) *(completado)*.

### SLICE-04 — Planes Tarifarios, Tramos Anuales y Suscripciones con Prorrateo
- **Objetivo:** modelar la relación recurrente de facturación y toda la lógica de tarifas y prorrateo.
- **Alcance:** gestión de `PlanTarifario` y `TramoAnual` (editable por Superadministrador), ficha de `Suscripcion` con máquina de estados (`SuscripcionState`), cálculo de prorrateo por días reales (`ProrrateoDiasRealesStrategy`) con vista previa de fórmula/desglose (incluyendo alta el último día de mes), activaciones futuras/carencias, pausas temporales con aviso sin reanudación implícita, bajas que conservan el recobro pendiente, `HistoricoTarifa` y propuestas de revisión anual de tramo.
- **Especificación detallada:** [`docs/slices/SLICE-04.md`](./slices/SLICE-04.md) *(completado)*.

### SLICE-05 — Facturación Puntual, Catálogo de Conceptos, Presupuestos y Ciclo de Vida
- **Objetivo:** habilitar el núcleo contable de emisión de presupuestos y facturas con garantías legales.
- **Alcance:** `ConceptoCatalogo`, `Presupuesto` (aceptación/rechazo con evidencia y conversión trazable a factura puntual), `FacturaBuilder` + `FacturacionFacade`, máquina de estados `FacturaState` (`BORRADOR` → `PENDIENTE_APROBACION` → `LISTA_PARA_EMITIR` → `EMITIDA` → …), `SerieNumeracion` atómica sin saltos ni duplicados, snapshot fiscal inmutable al emitir, categorías personalizadas inmutables en histórico, centros de coste, emisión multidivisa y `TasaCambioHistorica`.
- **Especificación detallada:** [`docs/slices/SLICE-05.md`](./slices/SLICE-05.md) *(completado)*.

### SLICE-06 — PDFs Inmutables en R2, Descarga Segura y Facturas Rectificativas
- **Objetivo:** completar el ciclo documental legal con generación de PDFs, almacenamiento privado y rectificaciones.
- **Alcance:** generación de PDF estándar e inmutable con `pdf-lib` al emitir factura, persistencia en R2, descarga protegida mediante `SecureDocumentProxy` (sin URLs públicas), adjuntos en clientes y facturas con restricción de formato y tamaño, vista previa antes de emitir con evaluación de advertencias/bloqueos fiscales y emisión autorizada de `FacturaRectificativa` (total o parcial) recalculando el saldo pendiente.
- **Especificación detallada:** [`docs/slices/SLICE-06.md`](./slices/SLICE-06.md) *(completado)*.

### SLICE-07 — Comunicaciones, Calendario Laboral, Plantillas y Simuladores (Email + WhatsApp)
- **Objetivo:** gestionar el envío trazable de facturas y recordatorios con contingencia controlada.
- **Alcance:** `CalendarioLaboral` (festivos y fines de semana), `PlantillaNotificacion` parametrizable con validación de variables, historial de versiones, previsualización e idioma por contacto, `NotifierFactory`, `SimulatedWhatsAppAdapter`, decoradores de aplazamiento laborable, registro de intentos y reintentos (`RegistroEnvio` + `IntentoEnvio`), cálculo de `EstadoEntrega` (`PENDIENTE`, `ENTREGADA`, `PARCIAL`, `FALLIDA`) y protocolo de rebote de correo con aviso complementario simulado por WhatsApp (sin acreditar entrega del PDF).
- **Especificación detallada:** [`docs/slices/SLICE-07.md`](./slices/SLICE-07.md) *(completado)*.

### SLICE-08 — Facturación Mensual Automática (Día 1), Tareas Batch Idempotentes y Modo Demo
- **Objetivo:** automatizar los procesos periódicos con tolerancia a fallos y control demostrable en vivo.
- **Alcance:** `TareaBatchTemplate` con claves de idempotencia y aislamiento individual de excepciones, `FacturacionMensualBatch` (día 1 de mes), `RecordatoriosPagoBatch` (día de emisión, -3 días, -1 día y cada 2 días tras vencimiento respetando condiciones del cliente), integración con `scheduled()` de Cloudflare Cron, panel de **Modo Demo Universitaria** (simulación de fechas y reanudación tras fallo forzado), registro diario de ejecuciones y panel de salud del sistema.
- **Especificación detallada:** [`docs/slices/SLICE-08.md`](./slices/SLICE-08.md) *(completado)*.

### SLICE-09 — Pagos, Motor de Conciliación, Discrepancias, Incidencias e Incobrables
- **Objetivo:** cerrar el ciclo económico desde la entrada de cobros simulados hasta el seguimiento de impagos.
- **Alcance:** adaptadores de banco y pasarela simulada (`Adapter`), motor de conciliación (`Strategy` + `ConciliacionFacade`) para asociación automática por coincidencia exacta y retención en bandeja manual ante ambigüedad (enrutando la alerta a responsable único o a administración según cartera), gestión de pagos parciales y sobrepagos (`DiscrepanciaCobro`), reversión auditada de conciliaciones, módulo de `IncidenciaFacturacion` (con pausa/reanudación de recordatorios) y flujo de `ExpedienteIncobrable` diferenciado de `PAGADA`.
- **Especificación detallada:** [`docs/slices/SLICE-09.md`](./slices/SLICE-09.md) *(completado)*.

### SLICE-10 — Mesa de Trabajo Diaria, Aprobaciones, Comentarios y Alertas Corporativas
- **Objetivo:** unificar la operativa cotidiana de los usuarios en una experiencia rápida, colaborativa y controlada.
- **Alcance:** pantalla principal de **Trabajo Diario** (vencimientos, impagos, fallos de entrega, conciliaciones, aprobaciones y revisiones accionables en pocos clics), bandeja de `SolicitudAprobacion` respaldada por `Command` (descuentos, rectificativas, incobrables, reasignación/suplentes, regla anti-autoaprobación y deshacer en operaciones reversibles), `ReglaAlertaCorporativa` (desviación porcentual histórica, vencimiento próximo, fallo operativo), `NotificacionInterna` (tiempo real vs resumen diario; informativa vs alerta/incidencia) y `ComentarioInterno` (operativo vs restringido con `@menciones`).
- **Especificación detallada:** [`docs/slices/SLICE-10.md`](./slices/SLICE-10.md) *(completado)*.

### SLICE-11 — Dashboard Financiero, Objetivos, Informes (CSV/PDF) y Búsqueda Global
- **Objetivo:** proporcionar visibilidad ejecutiva accionable, exportación segura y localización instantánea.
- **Alcance:** dashboard financiero con métricas consolidadas en moneda base (filtros por semana, mes y año) y navegación *drill-down* desde cualquier KPI hasta sus registros exactos, `ObjetivoFinanciero` con indicador de progreso e historial de cambios, `ReportExporterFactory` (CSV UTF-8 y PDF respetando permisos por cartera), `VistaGuardadaInforme`, auditoría de exportaciones, limpieza automática de informes temporales y búsqueda global rápida multisectorial.
- **Especificación detallada:** [`docs/slices/SLICE-11.md`](./slices/SLICE-11.md) *(completado)*.

### SLICE-12 — Gobierno, Cierre de Periodos, Gestoría, Importación CSV/Migración, RGPD y Backups
- **Objetivo:** completar las capacidades administrativas avanzadas, cumplimiento normativo e integración externa.
- **Alcance:** `ConfiguracionEmisor` parametrizable (con caché `Singleton` acotada al isolate), `PeriodoContable` (cierre mensual/trimestral que bloquea modificaciones y reapertura auditada por Superadministrador), `PaqueteGestoriaBuilder` versionado y descargable, asistente de importación CSV de clientes con validación fila a fila, importación administrativa de facturas `MIGRADA` (sin consumir serie ni enviar avisos), flujo completo de `SolicitudAnonimizacion` (RGPD preservando PDFs y auditoría), `CopiaSeguridadBatch` con procedimiento de restauración y API REST autenticada para sistemas externos (consulta de deuda, solicitud de bajas y notificación de eventos).
- **Especificación detallada:** [`docs/slices/SLICE-12.md`](./slices/SLICE-12.md) *(completado)*.

---

## 5. Convención para los futuros `SLICE-XX.md`

Cuando se genere cada archivo individual en `docs/slices/SLICE-XX.md`, seguirá una plantilla uniforme pensada para pasarse directamente como contexto/prompt a Claude Code:

1. **Objetivo y alcance exacto** (qué entra y qué queda explícitamente fuera).
2. **Cambios de datos y contratos** (tablas/migración D1, objetos R2 y endpoints REST con esquemas Zod).
3. **Diseño de dominio y patrones GoF** (clases/interfaces exactas a implementar).
4. **Interfaz de usuario** (vistas, flujos y estados vacíos/error/carga).
5. **Definition of Done (DoD)** verificable punto por punto.
6. **Plan de tests rigurosos** (casos unitarios de dominio + casos de integración en Workers/D1 + verificación manual en local).
