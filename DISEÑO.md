# DISEÑO — Aplicación de Patrones de Diseño (Sesión 3.1) en InvoiceH

Este documento detalla cómo se han aplicado en la implementación real de **InvoiceH** los patrones de diseño estudiados en la asignatura **Análisis y Diseño de Aplicaciones** (*Grado en Ingeniería Informática, 2025-2026*), tomando como referencia directa los tres temarios de la **Sesión 3.1**:

1. `Sesión 3.1 Patrones de diseño creacionales.pdf`
2. `Sesión 3.1 Patrones de diseño estructurales.pdf`
3. `Sesión 3.1 Patrones de diseño de Comportamiento.pdf`

Todos los patrones se han aplicado bajo un principio rector común de la asignatura: el **Principio Abierto/Cerrado (OCP)** —*abierto para extensión, cerrado para modificación*— y **bajo acoplamiento / alta cohesión**, incorporando únicamente los patrones que resuelven un problema real del dominio de facturación y cobros de **TurbineH** (sin patrones «de adorno»).

---

## 1. Mapa resumen frente a los PDFs de la Sesión 3.1

De los **18 patrones** presentados en los tres PDFs de la Sesión 3.1, en InvoiceH se han implementado **12 patrones** de forma explícita y estructural, descartando justificadamente los 6 restantes (ver [Sección 5](#5-patrones-de-los-pdfs-no-utilizados-y-justificación)).

| Categoría (PDF) | Patrón | Estado | Implementaciones reales en InvoiceH |
|---|---|---|---|
| **Creacionales** | **Singleton** | Implementado | `ConfiguracionEmisorCache` (acotado al isolate de Cloudflare Workers) |
| **Creacionales** | **Factory Method** | Implementado | `NotifierFactory` (`EmailNotifierFactory`, `WhatsAppNotifierFactory`) y `ReportExporterFactory` (`CsvExporterFactory`, `PdfExporterFactory`) |
| **Creacionales** | **Builder** | Implementado | `FacturaBuilder` y `PaqueteGestoriaBuilder` |
| **Creacionales** | *Abstract Factory* | No aplicado | Justificado en Sección 5 |
| **Creacionales** | *Prototype* | No aplicado | Justificado en Sección 5 |
| **Estructurales** | **Adapter** | Implementado | `BankTransferPaymentAdapter`, `SimulatedGatewayAdapter`, `SimulatedEmailAdapter`, `SimulatedWhatsAppAdapter` |
| **Estructurales** | **Decorator** | Implementado | `BusinessDayDeferredNotifierDecorator`, `AttemptLoggingNotifierDecorator`, `RetryNotifierDecorator` |
| **Estructurales** | **Facade** | Implementado | `FacturacionFacade`, `ConciliacionFacade`, `ComunicacionesFacade`, `OperativaDiariaFacade`, `ReportingFacade`, `GobiernoFacade`, `BatchOrchestrationFacade` |
| **Estructurales** | **Proxy** | Implementado | `AuthorizationServiceProxy` y `SecureDocumentProxy` |
| **Estructurales** | *Composite* | No aplicado | Justificado en Sección 5 |
| **Estructurales** | *Bridge* | No aplicado | Justificado en Sección 5 |
| **Comportamiento** | **Observer** | Implementado | `DomainEventBus` + 5 observadores (`AuditoriaObserver`, `NotificacionInternaObserver`, `EntregaEstadoObserver`, `IncidenciaAutomaticaObserver`, `SolicitudAprobacionSyncObserver`) |
| **Comportamiento** | **Strategy** | Implementado | `IProrrateoStrategy`, `IConciliacionStrategy`, `IAlertaRuleStrategy` |
| **Comportamiento** | **Command** | Implementado | `IAdminCommand` + `CommandExecutor` (`AprobarSolicitudCommand`, `RechazarSolicitudCommand`, `ReasignarAprobacionCommand`, `PausarRecordatoriosCommand`, `RevertirConciliacionCommand`) |
| **Comportamiento** | **State** | Implementado | `IFacturaState` (9 estados) e `ISuscripcionState` (5 estados) |
| **Comportamiento** | **Template Method** | Implementado | `TareaBatchTemplate` (3 subclases), `AbstractBackupBatchTemplate` (`CopiaSeguridadBatch`) y `ReportGenerationTemplate` (5 subclases) |
| **Comportamiento** | *Mediator* | No aplicado | Justificado en Sección 5 |
| **Comportamiento** | *Iterator* | No aplicado | Justificado en Sección 5 |

---

## 2. Patrones Creacionales (`Sesión 3.1 Patrones de diseño creacionales.pdf`)

### 2.1. Singleton *(acotado al isolate)*

- **Intención del PDF:** asegurar que una clase tenga una única instancia y proporcionar un punto global de acceso a ella, evitando copias inconsistentes de configuración entre módulos.
- **Problema en InvoiceH:** múltiples módulos (emisión de facturas, generación de PDFs, validación de umbrales de aprobación, API externa, paquetes de gestoría) necesitan leer `ConfiguracionEmisor`. Consultar D1 en cada llamada añade latencia innecesaria y riesgo de incoherencia si se cachea de forma dispersa.
- **Implementación:**
  - **Clase:** `ConfiguracionEmisorCache` en [`src/infrastructure/cache/configuracion-emisor-cache.ts`](./src/infrastructure/cache/configuracion-emisor-cache.ts).
  - **Diseño:** constructor `private`, instancia estática única accesible vía `ConfiguracionEmisorCache.getInstance()`, TTL determinista (60 s) e invalidación explícita (`invalidate()`) invocada por `GobiernoFacade` cada vez que un `SUPERADMINISTRADOR` actualiza los datos fiscales o parámetros globales del emisor.
  - **Consumo:** integrado en [`src/infrastructure/db/repositories/billing-catalog-repository.ts`](./src/infrastructure/db/repositories/billing-catalog-repository.ts) y [`src/application/facades/gobierno-facade.ts`](./src/application/facades/gobierno-facade.ts).
  - **Adaptación a Cloudflare Workers:** al ser un runtime *serverless* basado en V8 isolates, el Singleton se acota al ciclo de vida del isolate (sin estado persistente entre despliegues), manteniendo D1 como fuente de verdad.

### 2.2. Factory Method

- **Intención del PDF:** definir una interfaz para crear un objeto, delegando en subclases concretas la decisión de qué clase instanciar, respetando el Principio Abierto/Cerrado.
- **Problema en InvoiceH:** el sistema debe enviar notificaciones por múltiples canales (`EMAIL`, `WHATSAPP`) y exportar informes en múltiples formatos (`CSV`, `PDF`), permitiendo añadir nuevos canales o formatos sin modificar la lógica orquestadora.
- **Implementaciones:**
  1. **Canales de notificación:**
     - **Creador abstracto:** `NotifierFactory` en [`src/domain/automation/notifier-factory.ts`](./src/domain/automation/notifier-factory.ts) (define el método fábrica `createChannel()` y el método de ensamblaje `createNotifier(deps)`).
     - **Creadores concretos:** `EmailNotifierFactory` y `WhatsAppNotifierFactory`, registrados en `NotifierFactoryRegistry`.
     - **Producto:** `INotifier` (`ChannelNotifier` envuelto con decoradores).
  2. **Exportadores de informes:**
     - **Creador abstracto:** `ReportExporterFactory` en [`src/domain/reporting/report-types.ts`](./src/domain/reporting/report-types.ts) (método fábrica `createExporter(): IReportExporter`).
     - **Creadores concretos:** `CsvExporterFactory` ([`src/infrastructure/export/csv-report-exporter.ts`](./src/infrastructure/export/csv-report-exporter.ts)) y `PdfExporterFactory` ([`src/infrastructure/export/pdf-report-exporter.ts`](./src/infrastructure/export/pdf-report-exporter.ts)), gestionados por `ReportExporterFactoryRegistry` ([`src/infrastructure/export/report-exporter-registry.ts`](./src/infrastructure/export/report-exporter-registry.ts)).

### 2.3. Builder

- **Intención del PDF:** separar la construcción paso a paso de un objeto complejo de su representación final, evitando constructores telescópicos y asegurando invariantes antes de construir el producto.
- **Problema en InvoiceH:** tanto una factura legal como un paquete `.zip` de gestoría combinan numerosas partes obligatorias y opcionales que deben validarse y calcularse de forma consistente al céntimo entero antes de persistirse.
- **Implementaciones:**
  1. **Construcción de facturas:**
     - **Clase:** `FacturaBuilder` en [`src/domain/billing/factura-builder.ts`](./src/domain/billing/factura-builder.ts).
     - **Funcionamiento:** ofrece una API fluida (`.conTipo()`, `.paraCliente()`, `.conDivisa()`, `.conCategoria()`, `.conCentroCoste()`, `.conFechas()`, `.agregarLinea()`, `.build()`) que calcula totales en céntimos enteros (`src/shared/money.ts`), aplica descuentos e impuestos por línea, valida reglas fiscales y devuelve un `BuiltFacturaDraft` inmutable y consistente.
  2. **Construcción de paquetes de gestoría:**
     - **Interfaz y clase:** `IPaqueteGestoriaBuilder` / `PaqueteGestoriaBuilder` en [`src/domain/governance/paquete-gestoria-builder.ts`](./src/domain/governance/paquete-gestoria-builder.ts).
     - **Funcionamiento:** ensambla paso a paso `.conPeriodo()`, `.conEmisor()`, `.conVersion()`, `.conFacturas()`, `.conRectificativas()`, `.conCobros()`, `.conResumenPdf()` y en `.build()` valida completitud, genera CSVs UTF-8 con BOM (`facturas.csv`, `rectificativas.csv`, `cobros.csv`), calcula totales al céntimo y construye `manifest.json` con checksums SHA-256 por fichero.

---

## 3. Patrones Estructurales (`Sesión 3.1 Patrones de diseño estructurales.pdf`)

### 3.1. Adapter

- **Intención del PDF:** permitir que clases con interfaces incompatibles trabajen juntas convirtiendo la interfaz de una fuente externa en la que espera el dominio.
- **Problema en InvoiceH:** los cobros llegan con estructuras heterogéneas (transferencias bancarias con `referenciaBanco`/`importeCentimos`/`fechaValor` frente a pasarelas de pago con `transactionId`/`amountCents`/`settledAt`), y los proveedores de envío (Email y WhatsApp simulados) exponen contratos distintos.
- **Implementaciones:**
  1. **Adaptadores de cobros:**
     - **Interfaz objetivo:** `IPaymentEventSource<TInput>` en [`src/domain/payments/payment-event-adapter.ts`](./src/domain/payments/payment-event-adapter.ts).
     - **Adaptadores concretos:** `BankTransferPaymentAdapter` ([`src/infrastructure/simulators/bank-transfer-payment-adapter.ts`](./src/infrastructure/simulators/bank-transfer-payment-adapter.ts)) y `SimulatedGatewayAdapter` ([`src/infrastructure/simulators/simulated-gateway-adapter.ts`](./src/infrastructure/simulators/simulated-gateway-adapter.ts)), que traducen cada payload externo a un `NormalizedPaymentEvent` uniforme.
  2. **Adaptadores de canales de comunicación:**
     - **Interfaz objetivo:** `INotificationChannel` en [`src/domain/automation/notifier.ts`](./src/domain/automation/notifier.ts).
     - **Adaptadores concretos:** `SimulatedEmailAdapter` ([`src/infrastructure/simulators/simulated-email-adapter.ts`](./src/infrastructure/simulators/simulated-email-adapter.ts)) y `SimulatedWhatsAppAdapter` ([`src/infrastructure/simulators/simulated-whatsapp-adapter.ts`](./src/infrastructure/simulators/simulated-whatsapp-adapter.ts)).

### 3.2. Decorator

- **Intención del PDF:** añadir responsabilidades adicionales a un objeto de forma dinámica y componible sin modificar su clase base ni crear una explosión de subclases.
- **Problema en InvoiceH:** un envío de factura o recordatorio por cualquier canal necesita, según el caso, aplazamiento automático en días no laborables, registro inmutable de cada intento en `IntentoEnvio` y reintentos controlados ante fallos transitorios.
- **Implementación:**
  - **Componente:** `INotifier` (`ChannelNotifier`) en [`src/domain/automation/notifier.ts`](./src/domain/automation/notifier.ts).
  - **Decoradores concretos** en [`src/domain/automation/notifier-decorators.ts`](./src/domain/automation/notifier-decorators.ts):
    - `AttemptLoggingNotifierDecorator`: registra cada intento en D1 antes/después del envío.
    - `RetryNotifierDecorator`: reintenta fallos transitorios respetando el máximo de intentos.
    - `BusinessDayDeferredNotifierDecorator`: consulta `CalendarioLaboral` y pospone el envío al siguiente día laborable si coincide con festivo o fin de semana.
  - Los decoradores se componen dinámicamente dentro de `NotifierFactory.createNotifier()`.

### 3.3. Facade

- **Intención del PDF:** proporcionar una interfaz unificada y de alto nivel para un subsistema complejo, reduciendo el acoplamiento de los clientes (rutas HTTP / Cron) con las clases internas.
- **Problema en InvoiceH:** operaciones como emitir una factura, conciliar un cobro o ejecutar una anonimización RGPD coordinan repositorios D1, almacenamiento R2, generadores PDF, validadores de periodo contable, máquinas de estado, idempotencia y publicación de eventos de dominio.
- **Implementaciones** (`src/application/facades/`):
  - `FacturacionFacade` ([`facturacion-facade.ts`](./src/application/facades/facturacion-facade.ts)): coordina presupuestos, borradores, aprobaciones, emisión atómica con serie correlativa, generación de PDF en R2 y rectificativas.
  - `ConciliacionFacade` ([`conciliacion-facade.ts`](./src/application/facades/conciliacion-facade.ts)): coordina ingesta de cobros, estrategias de conciliación, discrepancias, reversiones, incidencias e incobrables.
  - `ComunicacionesFacade` ([`comunicaciones-facade.ts`](./src/application/facades/comunicaciones-facade.ts)): coordina plantillas, envíos, rebotes con contingencia WhatsApp y pausa/reanudación de recordatorios.
  - `OperativaDiariaFacade` ([`operativa-diaria-facade.ts`](./src/application/facades/operativa-diaria-facade.ts)): coordina la mesa de trabajo diaria, aprobaciones, alertas, notificaciones y comentarios.
  - `ReportingFacade` ([`reporting-facade.ts`](./src/application/facades/reporting-facade.ts)): coordina el dashboard financiero, objetivos, exportación de informes y búsqueda global.
  - `GobiernoFacade` ([`gobierno-facade.ts`](./src/application/facades/gobierno-facade.ts)): coordina emisor, periodos contables, paquetes de gestoría, importación CSV/migradas, RGPD, backups y API externa.
  - `BatchOrchestrationFacade` ([`batch-orchestration-facade.ts`](./src/application/facades/batch-orchestration-facade.ts)): coordina las ejecuciones batch del Cron diario, el Modo Demo y el Panel de Salud.

### 3.4. Proxy

- **Intención del PDF:** proporcionar un sustituto o representante de otro objeto para controlar el acceso a él (Proxy de protección y auditoría).
- **Problema en InvoiceH:** la arquitectura exige RBAC jerárquico centralizado (`Lector < Administrador < Superadministrador`), aislamiento por cartera asignada/delegada y prohibición absoluta de URLs públicas en R2 para PDFs, adjuntos o backups.
- **Implementaciones:**
  1. **Proxy de autorización transversal:**
     - **Clase:** `AuthorizationServiceProxy` en [`src/application/security/authorization-proxy.ts`](./src/application/security/authorization-proxy.ts).
     - **Rol:** intercepta **todas** las peticiones autenticadas de los endpoints `/api/v1/*` antes de delegar en los servicios y fachadas reales; valida rol, permisos, pertenencia del cliente a la cartera del usuario o delegación temporal vigente, y rechaza accesos indebidos registrando auditoría de denegación.
  2. **Proxy de documentos privados en R2:**
     - **Clase:** `SecureDocumentProxy` en [`src/application/documents/secure-document-proxy.ts`](./src/application/documents/secure-document-proxy.ts) (implementa `IDocumentStorageService`).
     - **Rol:** envuelve el acceso al bucket privado R2 (`R2DocumentStorage`), verificando políticas de MIME/tamaño en subida, autorización del solicitante en descarga y emitiendo un evento de auditoría inmutable por cada descarga de PDF legal o adjunto.

---

## 4. Patrones de Comportamiento (`Sesión 3.1 Patrones de diseño de Comportamiento.pdf`)

### 4.1. Observer

- **Intención del PDF:** definir una dependencia uno-a-muchos entre objetos de modo que cuando uno cambie de estado, todos sus dependientes sean notificados automáticamente sin acoplarse al emisor.
- **Problema en InvoiceH:** las acciones de negocio (emitir factura, detectar rebote, recibir cobro ambiguo, mencionar a un usuario en un comentario, aprobar una solicitud) deben disparar efectos transversales en otros módulos (auditoría inmutable, notificaciones internas, actualización de estado de entrega, apertura de incidencias) sin crear dependencias circulares.
- **Implementación:**
  - **Sujeto / Bus:** `IDomainEventBus` / `DomainEventBus` en [`src/application/events/domain-event-bus.ts`](./src/application/events/domain-event-bus.ts) y contrato `IDomainEventObserver` en [`src/application/events/domain-event.ts`](./src/application/events/domain-event.ts).
  - **Observadores concretos registrados en [`src/worker/composition.ts`](./src/worker/composition.ts):**
    - `AuditoriaObserver` ([`auditoria-observer.ts`](./src/application/events/auditoria-observer.ts)): persiste cada evento sanitizado en `registros_auditoria` (*append-only*).
    - `NotificacionInternaObserver` ([`notificacion-interna-observer.ts`](./src/application/events/notificacion-interna-observer.ts)): genera notificaciones internas ante alertas, menciones o eventos críticos.
    - `EntregaEstadoObserver` ([`entrega-estado-observer.ts`](./src/application/events/entrega-estado-observer.ts)): recalcula `estadoEntrega` de la factura tras cada intento de envío.
    - `IncidenciaAutomaticaObserver` ([`incidencia-automatica-observer.ts`](./src/application/events/incidencia-automatica-observer.ts)): abre incidencias automáticas y pausa recordatorios ante rebotes o discrepancias.
    - `SolicitudAprobacionSyncObserver` ([`solicitud-aprobacion-sync-observer.ts`](./src/application/events/solicitud-aprobacion-sync-observer.ts)): mantiene sincronizada la bandeja central de aprobaciones.

### 4.2. Strategy

- **Intención del PDF:** definir una familia de algoritmos, encapsular cada uno en una clase independiente y hacerlos intercambiables sin alterar el cliente que los usa.
- **Problema en InvoiceH:** existen múltiples reglas de negocio susceptibles de variar o combinarse (prorrateo de suscripciones, conciliación de cobros, evaluación de reglas de alerta corporativa).
- **Implementaciones:**
  1. **Estrategias de prorrateo** ([`src/domain/subscriptions/prorrateo-strategy.ts`](./src/domain/subscriptions/prorrateo-strategy.ts)):
     - Interfaz `IProrrateoStrategy` con `ProrrateoDiasRealesStrategy` y `SinProrrateoStrategy`, seleccionadas mediante `ProrrateoStrategyRegistry`.
  2. **Estrategias de conciliación de cobros** ([`src/domain/payments/reconciliation-strategy.ts`](./src/domain/payments/reconciliation-strategy.ts)):
     - Interfaz `IConciliacionStrategy` con `ConciliacionPorReferenciaStrategy` y `ConciliacionExactaStrategy`, evaluadas ordenadamente por `ConciliacionStrategyChain`.
  3. **Estrategias de reglas de alerta corporativa** ([`src/domain/operations/alert-strategy.ts`](./src/domain/operations/alert-strategy.ts)):
     - Interfaz `IAlertaRuleStrategy` con `DesviacionPorcentualStrategy`, `VencimientoProximoStrategy` y `FalloOperativoStrategy`, gestionadas por `AlertaRuleStrategyRegistry`.

### 4.3. Command

- **Intención del PDF:** encapsular una petición como un objeto, permitiendo parametrizar clientes con distintas operaciones, registrar auditoría y soportar operaciones reversibles (`undo`).
- **Problema en InvoiceH:** la mesa de trabajo diaria y la bandeja de aprobaciones requieren ejecutar acciones administrativas sensibles con validación previa (`canExecute`), trazabilidad completa (`RegistroAuditoria`) y capacidad de deshacer (`undo()`) en las acciones reversibles.
- **Implementación:**
  - **Interfaz e Invoker:** `IAdminCommand<TData>` y `CommandExecutor` en [`src/application/commands/admin-command.ts`](./src/application/commands/admin-command.ts).
  - **Comandos concretos:**
    - [`src/application/commands/approval-commands.ts`](./src/application/commands/approval-commands.ts): `AprobarSolicitudCommand`, `RechazarSolicitudCommand`, `ReasignarAprobacionCommand` (con verificación anti-autoaprobación).
    - [`src/application/commands/operational-commands.ts`](./src/application/commands/operational-commands.ts): `PausarRecordatoriosCommand` (reversible con `undo()`) y `RevertirConciliacionCommand`.

### 4.4. State

- **Intención del PDF:** permitir que un objeto altere su comportamiento cuando cambia su estado interno, encapsulando cada estado en una clase y eliminando bloques `if/switch` monolíticos.
- **Problema en InvoiceH:** tanto las facturas como las suscripciones tienen ciclos de vida estrictos con reglas legales (p. ej., una factura `EMITIDA` no se edita ni borra; una suscripción `CANCELADA` no puede reactivarse).
- **Implementaciones:**
  1. **Ciclo de vida de Factura** ([`src/domain/billing/factura-state.ts`](./src/domain/billing/factura-state.ts) y [`factura.ts`](./src/domain/billing/factura.ts)):
     - Interfaz `IFacturaState` + 9 clases concretas: `BorradorState`, `PendienteAprobacionState`, `ListaParaEmitirState`, `EmitidaState`, `VencidaState`, `PagadaState`, `AnuladaState`, `RectificadaState`, `IncobrableState`.
  2. **Ciclo de vida de Suscripción** ([`src/domain/subscriptions/suscripcion-state.ts`](./src/domain/subscriptions/suscripcion-state.ts) y [`suscripcion.ts`](./src/domain/subscriptions/suscripcion.ts)):
     - Interfaz `ISuscripcionState` + 5 clases concretas: `PendienteSuscripcionState`, `ActivaSuscripcionState`, `SuspendidaSuscripcionState`, `CanceladaSuscripcionState`, `FinalizadaSuscripcionState`.

### 4.5. Template Method

- **Intención del PDF:** definir el esqueleto de un algoritmo en una clase base abstracta, delegando los pasos variables a las subclases sin permitir alterar la estructura global del proceso.
- **Problema en InvoiceH:** las tareas batch automáticas, los backups lógicos y la generación de informes comparten exactamente el mismo flujo de control (idempotencia, aislamiento de fallos por elemento, auditoría y persistencia), cambiando únicamente la lógica específica de cada proceso.
- **Implementaciones:**
  1. **Procesos batch idempotentes:**
     - **Plantilla:** `TareaBatchTemplate<TItem>` en [`src/application/batch/tarea-batch-template.ts`](./src/application/batch/tarea-batch-template.ts) (esqueleto: comprobar `claveIdempotencia` → cargar candidatos → iterar aislando excepciones por elemento → consolidar resumen).
     - **Subclases concretas:** `FacturacionMensualBatch` ([`facturacion-mensual-batch.ts`](./src/application/batch/facturacion-mensual-batch.ts)), `RecordatoriosPagoBatch` ([`recordatorios-pago-batch.ts`](./src/application/batch/recordatorios-pago-batch.ts)) y `MantenimientoDiarioBatch` ([`mantenimiento-diario-batch.ts`](./src/application/batch/mantenimiento-diario-batch.ts)).
  2. **Copias de seguridad lógicas:**
     - **Plantilla:** `AbstractBackupBatchTemplate` y subclase `CopiaSeguridadBatch` en [`src/application/batch/copia-seguridad-batch.ts`](./src/application/batch/copia-seguridad-batch.ts) (esqueleto: idempotencia → volcado seguro excluyendo credenciales → compresión gzip + SHA-256 → subida a R2 → política de retención → auditoría).
  3. **Generación de informes exportables:**
     - **Plantilla:** `ReportGenerationTemplate<TRaw>` en [`src/application/reporting/report-generation-template.ts`](./src/application/reporting/report-generation-template.ts) con 5 subclases concretas (`FacturasReportGenerator`, `ClientesReportGenerator`, `CobrosReportGenerator`, `SuscripcionesReportGenerator`, `ResumenFinancieroReportGenerator`).

---

## 5. Patrones de los PDFs no utilizados y justificación

En coherencia con las buenas prácticas de diseño enseñadas en la asignatura (evitar sobreingeniería cuando un patrón no aporta valor real):

| Patrón | Categoría | Motivo por el que no se ha aplicado en InvoiceH |
|---|---|---|
| **Abstract Factory** | Creacional | No existen «familias» de productos acoplados que deban instanciarse conjuntamente según una plataforma/tema (p. ej. UI Windows vs macOS). Los canales de notificación y exportadores son productos independientes, cubiertos limpiamente con **Factory Method**. |
| **Prototype** | Creacional | Ninguna entidad de dominio es costosa de instanciar por clonación profunda en memoria; las copias trazables (p. ej. convertir `Presupuesto` a `Factura` o crear una `FacturaRectificativa`) requieren transformaciones de dominio y validaciones fiscales explícitas, modeladas con **Builder** y **Facade**. |
| **Composite** | Estructural | No hay jerarquías recursivas parte-todo de profundidad arbitraria (árboles de carpetas o componentes anidados). Las líneas de factura son una lista plana de un único nivel. |
| **Bridge** | Estructural | No existen dos dimensiones ortogonales de variación independientes que crezcan simultáneamente por herencia; la composición de funcionalidades sobre canales de envío se resuelve mejor con **Decorator** + **Adapter**. |
| **Mediator** | Comportamiento | La coordinación entre módulos ya está desacoplada mediante **Facade** (flujos síncronos de casos de uso) y **Observer** (`DomainEventBus` para efectos secundarios asíncronos), evitando introducir un mediador central monolítico. |
| **Iterator** | Comportamiento | TypeScript y JavaScript incorporan de forma nativa el protocolo iterable (`Symbol.iterator`, `for..of`, arrays y paginación SQL con `limit`/`offset` en D1), por lo que crear clases iteradoras manuales añadiría complejidad innecesaria. |

---

## 6. Diagrama de interacción entre patrones en un flujo real

El siguiente ejemplo ilustra cómo colaboran varios patrones de la Sesión 3.1 durante la **emisión y envío de una factura**:

```mermaid
sequenceDiagram
    participant API as Ruta Hono (/invoices/:id/emit)
    participant Proxy as AuthorizationServiceProxy (Proxy)
    participant Facade as FacturacionFacade (Facade)
    participant State as IFacturaState (State)
    participant Cache as ConfiguracionEmisorCache (Singleton)
    participant Bus as DomainEventBus (Observer)
    participant Notif as NotifierFactory + Decorators (Factory Method + Decorator)

    API->>Proxy: emitInvoice(actor, id, input)
    Proxy->>Facade: verifica RBAC + cartera y delega
    Facade->>Cache: get() datos fiscales del emisor
    Facade->>State: emitir(ctx) valida transición legal
    Facade->>Bus: publish(FacturaEmitida)
    Bus-->>Bus: AuditoriaObserver persiste en D1
    Facade->>Notif: createNotifier('EMAIL').send(req)
    Notif-->>Notif: BusinessDayDeferred -> Retry -> AttemptLogging -> SimulatedEmailAdapter
```
