# SLICE-10 — Mesa de Trabajo Diaria, Aprobaciones, Comentarios y Alertas Corporativas

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-10` — Mesa de Trabajo Diaria, Aprobaciones, Comentarios y Alertas Corporativas |
| **Dependencias previas** | `SLICE-01` (Cloudflare Workers, D1, R2, `money.ts` en céntimos enteros, `datetime.ts` en UTC y `BusinessDate`, `errors.ts`), `SLICE-02` (autenticación `@turbineh.com`, sesiones `HttpOnly`, RBAC jerárquico inclusivo, `AuthorizationServiceProxy`, `DomainEventBus` + `AuditoriaObserver`), `SLICE-03` (`clientes`, `asignaciones_clientes`, `delegaciones_temporales`, resolución de cartera y titular único), `SLICE-04` (`suscripciones`, `propuestas_ajuste`), `SLICE-05` (`facturas`, `configuracion_emisor` con `umbral_autoaprobacion_cents`, `idempotency_keys`), `SLICE-06` (`facturas_rectificativas`), `SLICE-07` (`facturas_control_comunicacion`, `registros_envio`), `SLICE-08` (`tareas_batch`, `MantenimientoDiarioBatch`, `scheduled()`), `SLICE-09` (`eventos_cobro`, `conciliaciones_pago`, `discrepancias_cobro`, `incidencias_facturacion`, `expedientes_incobrables`, enrutamiento `Q-09`) |
| **Módulos UML cubiertos** | **Módulo 6 — Operativa Diaria, Aprobaciones y Reporting (Parte Operativa)**: `SolicitudAprobacion`, `ReglaAlertaCorporativa`, `NotificacionInterna`, `ComentarioInterno`, `EstadoSolicitud`, `TipoCondicionAlerta`, `Prioridad`, `EstadoNotificacion`, `TipoNotificacion`, `CanalNotificacion`, `TipoComentario` + extensiones operativas `SuplenteAprobacion`, `PreferenciaNotificacionUsuario` y `ComandoEjecutado` + **Módulo 1** (extensión de `PERMISOS`, `Rol`, `AuthorizationServiceProxy` y `RegistroAuditoria`) |
| **Requisitos y reglas trazados** | `FR-26` *(configuración de reglas de alerta corporativas mediante parámetros predefinidos por Administrador/Superadministrador)*, `FR-27` *(preferencias individuales de notificación por usuario y solicitud/ejecución de pausa de alertas si posee permiso explícito)*, `FR-33` *(bandeja de aprobaciones donde solicitantes consultan el estado de sus peticiones y comentarios del aprobador)*, `FR-34` *(reasignación manual de solicitudes pendientes y designación de suplentes en ausencia del aprobador principal)*, `FR-39` *(gestión diferenciada de comentarios operativos visibles para personal general y notas internas restringidas visibles solo para roles administrativos)*, `FR-42` *(confirmación explícita solo en acciones legales irreversibles y opción de deshacer en operaciones reversibles)*, `FR-48` / `FR-49` / `FR-62` / `FR-87` *(integración en bandeja unificada de propuestas de tarifa, descuentos/importes elevados, incobrables y rectificativas)*, `FR-65` *(bandeja de notificaciones internas con filtrado por tipo, prioridad y estados, y enrutamiento `Q-09` de cobros ambiguos a responsable único o bandeja de administración)*, `FR-66` *(pantalla de Trabajo Diario centralizando alertas, vencimientos próximos, impagos, conciliaciones, fallos de entrega, aprobaciones y revisiones accionables en pocos clics)*, `FR-79` *(previsualización/prueba de reglas de alerta antes de activar cambios)*, `FR-84` *(comentarios internos en clientes, facturas o incidencias con `@menciones` que generan notificaciones internas)*, `NFR-01`, `NFR-02`, `NFR-04`, `NFR-05`, `NFR-19` *(alertas basadas en conjunto cerrado de condiciones parametrizables sin motores BPMN)*, `NFR-22`, `NFR-23` *(auditoría inmutable de reasignaciones de aprobación con aprobador original, nuevo asignado, fecha y motivo)*, `NFR-24`, `NFR-27`, `NFR-28`, `NFR-31`, `NFR-40` *(canales de notificación `TIEMPO_REAL` vs `RESUMEN_DIARIO` configurables por usuario)*, `NFR-41`, `NFR-45`, `NFR-46`, `NFR-48`, `NFR-49`, `NFR-50`, `RB-01`, `RB-02`, `RB-07` *(prohibida autoaprobación por encima del umbral configurable)*, `RB-16`, `RB-25` *(notificaciones `INFORMATIVA` se completan al marcarse `LEIDA`; `ALERTA` e `INCIDENCIA` exigen `ATENDIDA` o `RESUELTA`)*, `RB-28`, `RB-32` *(comentarios estrictamente internos, jamás incluidos en comunicaciones al cliente)*, `A-07`, `A-13` *(desviación porcentual determinista frente a media histórica del cliente, sin IA)*, `Q-09` |
| **Patrones GoF en este slice** | **Command** (`IAdminCommand`, `CommandExecutor`, `AprobarSolicitudCommand` [despachando a `FacturacionFacade`, `PriceProposalService` y `ConciliacionFacade`], `RechazarSolicitudCommand`, `ReasignarAprobacionCommand` [reversible con `undo()`], `PausarRecordatoriosCommand` [reversible con `undo()`], `RevertirConciliacionCommand`), **Strategy** (`IAlertaRuleStrategy` con `DesviacionPorcentualStrategy`, `VencimientoProximoStrategy` y `FalloOperativoStrategy`, gestionadas por `AlertaRuleStrategyRegistry`), **Observer** (`NotificacionInternaObserver` y `SolicitudAprobacionSyncObserver` suscritos a `DomainEventBus`), **Facade** (`OperativaDiariaFacade` tras `AuthorizationServiceProxy`) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Unificar la **operativa cotidiana** de los tres roles internos de InvoiceH en una experiencia ágil, colaborativa, determinista y auditada:

1. **Pantalla de Trabajo Diario (`FR-66`, `NFR-01`, `NFR-28`, `NFR-41`, `NFR-48`):**
   - Punto de entrada operativo que agrega en una única vista (filtrada estrictamente por rol, cartera asignada y delegaciones vigentes) los frentes accionables del día:
     - Alertas y notificaciones internas pendientes.
     - Facturas con vencimiento próximo (próximos 7 días).
     - Impagos (`VENCIDA` con `saldo_pendiente_cents > 0`).
     - Fallos de entrega (`estado_entrega IN ('FALLIDA', 'PARCIAL')`).
     - Cobros pendientes de conciliación manual (aplicando `Q-09`: `RESPONSABLE_CARTERA` vs `BANDEJA_ADMINISTRACION`).
     - Solicitudes de aprobación pendientes (propias en seguimiento para `LECTOR`; accionables para `ADMINISTRADOR`/`SUPERADMINISTRADOR`).
     - Revisiones pendientes (propuestas de ajuste anual `PENDIENTE` + suscripciones `SUSPENDIDA` cuya `fecha_reactivacion_prevista <= hoy`).
   - Cada tarjeta/fila permite resolver o saltar directamente a la acción en 1–2 clics.
2. **Bandeja unificada de `SolicitudAprobacion`, suplentes y patrón `Command` con `undo()` (`FR-33`, `FR-34`, `FR-42`, `RB-07`, `NFR-23`):**
   - Centraliza todas las peticiones de aprobación del sistema (`FACTURA_DESCUENTO_IMPORTE`, `PROPUESTA_TARIFA`, `FACTURA_RECTIFICATIVA`, `EXPEDIENTE_INCOBRABLE`, `REGULARIZACION_MANUAL`).
   - Se sincroniza automáticamente con los eventos emitidos por `SLICE-04`, `SLICE-05`, `SLICE-06` y `SLICE-09` (manteniendo 100 % de compatibilidad con los endpoints previos).
   - Aplica la guarda anti-autoaprobación `RB-07` por encima de `configuracion_emisor.umbral_autoaprobacion_cents`.
   - Permite a `ADMINISTRADOR`/`SUPERADMINISTRADOR` **reasignar** aprobaciones pendientes (`ReasignarAprobacionCommand`, auditable según `NFR-23` y **reversible con `undo()`**) y configurar **suplentes temporales** (`SuplenteAprobacion`, `FR-34`) para que un suplente pueda resolver solicitudes asignadas al aprobador ausente.
   - Permite pausar recordatorios de una factura mediante `PausarRecordatoriosCommand` (**reversible con `undo()`** dentro de la ventana de 24 horas si no hubo modificaciones posteriores, mostrando botón «Deshacer» en la UI según `FR-42`).
   - Exige **confirmación explícita** (`FR-42`) únicamente en acciones legales/económicas irreversibles (aprobar rectificativa, declarar incobrable, aprobar cambio de tarifa, revertir conciliación).
3. **Motor determinista de `ReglaAlertaCorporativa` (patrón `Strategy` — `FR-26`, `FR-79`, `NFR-19`, `A-13`, `RB-02`):**
   - Conjunto cerrado de tres estrategias parametrizables sin BPMN ni IA:
     - `DesviacionPorcentualStrategy` (`DESVIACION_PORCENTUAL`, `A-13`): detecta facturas cuyo `importe_total_moneda_base_cents` se desvía `>= umbral_valor` (en puntos básicos, p. ej. `3000` = 30,00 %) respecto a la media entera histórica de las últimas facturas del cliente.
     - `VencimientoProximoStrategy` (`VENCIMIENTO_PROXIMO`): detecta facturas `EMITIDA` con saldo pendiente que vencen dentro de los próximos `umbral_valor` días.
     - `FalloOperativoStrategy` (`FALLO_OPERATIVO`): detecta acumulación de fallos de entrega (`FALLIDA`), incidencias de origen automático (`REBOTE_EMAIL`/`BATCH_ERROR`) o tareas batch con error cuando el recuento alcanza `umbral_valor`.
   - Soporta **previsualización en seco** (`preview` sin persistir alertas, `FR-79`) antes de guardar/activar una regla y **evaluación en vivo** (manual y desde `MantenimientoDiarioBatch`).
4. **Bandeja de `NotificacionInterna`, preferencias y `NotificacionInternaObserver` (`FR-27`, `FR-65`, `NFR-40`, `RB-25`, `Q-09`):**
   - `NotificacionInternaObserver` escucha `DomainEventBus` y crea notificaciones internas deduplicadas respetando las preferencias de canal del usuario (`TIEMPO_REAL` vs `RESUMEN_DIARIO`, `NFR-40`) y la regla `Q-09` de cobros ambiguos.
   - Aplica estrictamente `RB-25`:
     - `INFORMATIVA`: se completa al marcarse `LEIDA`.
     - `ALERTA` e `INCIDENCIA`: `LEIDA` no las completa; exigen transición explícita a `ATENDIDA` o `RESUELTA` por el responsable.
5. **Sistema de `ComentarioInterno` con visibilidad diferenciada y `@menciones` (`FR-39`, `FR-84`, `RB-32`):**
   - Asociable a `CLIENTE`, `FACTURA` o `INCIDENCIA`.
   - `OPERATIVO` (`restringido = 0`): visible para cualquier usuario con acceso a la cartera del cliente.
   - `RESTRINGIDO` (`restringido = 1`): visible y creable **exclusivamente** por `ADMINISTRADOR` y `SUPERADMINISTRADOR` (`FR-39`); nunca se devuelve ni filtra a un `LECTOR`.
   - Soporta `@menciones` (resueltas determinísticamente por `@email` corporativo o lista explícita `mencionUsuarioIds`), generando notificaciones internas para los usuarios mencionados autorizados a ver el comentario (un `LECTOR` jamás recibe notificación de un comentario `RESTRINGIDO` ni de un cliente fuera de su cartera).
   - Estrictamente internos (`RB-32`): jamás se renderizan en PDFs ni en plantillas de comunicaciones al cliente.

### 2.2. Qué entra exactamente en `SLICE-10`
1. **Persistencia D1 y esquema Drizzle (migración `0011`):**
   - `migrations/0011_operations_approvals_alerts_comments.sql` y `src/infrastructure/db/schema/operations.ts` (re-exportado en `src/infrastructure/db/schema/index.ts`) con 7 tablas:
     - `solicitudes_aprobacion` (trigger anti-borrado físico)
     - `suplentes_aprobacion`
     - `comandos_ejecutados` (trigger anti-borrado físico)
     - `reglas_alerta_corporativa`
     - `notificaciones_internas`
     - `preferencias_notificacion_usuario`
     - `comentarios_internos` (trigger anti-borrado físico)
   - Actualización idempotente de `seeds/seed.sql` (`schema_version = '0011'`) estrictamente aditiva (sin tocar ninguna fila de `SLICE-01`..`SLICE-09`).
2. **Vocabulario compartido y esquemas Zod:**
   - `src/shared/operations.ts` (enums cerrados del Módulo 6 operativo).
   - `src/shared/schemas/operations.ts` (contratos Zod con mensajes en español).
3. **Dominio puro (`src/domain/operations/`):**
   - `approval-rules.ts`: validación anti-autoaprobación (`RB-07`), elegibilidad de aprobador/suplente (`FR-34`), transiciones de `EstadoSolicitud`.
   - `alert-strategy.ts`: interfaz `IAlertaRuleStrategy`, `DesviacionPorcentualStrategy`, `VencimientoProximoStrategy`, `FalloOperativoStrategy`, `AlertaRuleStrategyRegistry`.
   - `notification-rules.ts`: transiciones válidas de `EstadoNotificacion` según `RB-25` (`INFORMATIVA` vs `ALERTA`/`INCIDENCIA`), resolución de canal según `PreferenciaNotificacionUsuario` (`NFR-40`).
   - `comment-rules.ts`: extracción determinista de `@menciones`, reglas de visibilidad `OPERATIVO` vs `RESTRINGIDO` (`FR-39`) y filtrado de destinatarios de mención.
4. **Aplicación (`src/application/`):**
   - `src/application/commands/`: `admin-command.ts` (`IAdminCommand`, `CommandExecutionResult`, `CommandExecutor`), `approval-commands.ts` (`AprobarSolicitudCommand`, `RechazarSolicitudCommand`, `ReasignarAprobacionCommand`), `operational-commands.ts` (`PausarRecordatoriosCommand`, `RevertirConciliacionCommand`).
   - `src/application/events/notificacion-interna-observer.ts` (`NotificacionInternaObserver`) y `src/application/events/solicitud-aprobacion-sync-observer.ts` (`SolicitudAprobacionSyncObserver`), ambos suscritos a `DomainEventBus`.
   - `src/application/operations/ports.ts`: interfaces de persistencia y lectura de mesa diaria.
   - `src/application/facades/operativa-diaria-facade.ts`: `OperativaDiariaFacade` (`IOperativaDiariaFacade`).
   - Extensión de `src/domain/security/roles.ts`, `src/domain/security/audit-actions.ts`, `src/application/billing/idempotency.ts`, `src/application/security/authorization-proxy.ts` y gancho opcional en `MantenimientoDiarioBatch` para evaluar reglas de alerta activas.
5. **Infraestructura (`src/infrastructure/`):**
   - `src/infrastructure/db/repositories/operations-repository.ts` (`OperationsRepository`).
   - Composición actualizada en `src/worker/composition.ts`.
6. **API REST (Hono):**
   - `src/worker/routes/workbench.ts` montado en `/api/v1/workbench`.
   - `src/worker/routes/approvals.ts` montado en `/api/v1/approvals`.
   - `src/worker/routes/commands.ts` montado en `/api/v1/commands`.
   - `src/worker/routes/alerts.ts` montado en `/api/v1/alerts`.
   - `src/worker/routes/notifications.ts` montado en `/api/v1/notifications`.
   - `src/worker/routes/comments.ts` montado en `/api/v1/comments`.
7. **Interfaz de usuario (React + Tailwind CSS responsive):**
   - Activación del ítem **«Trabajo Diario»** (`/trabajo-diario`) en `Layout.tsx` + campana de notificaciones no leídas en la cabecera superior.
   - Vistas en `src/client/features/operations/`:
     - `/trabajo-diario` (`DailyWorkbenchPage.tsx`): pestañas/bloques de **Resumen Operativo**, **Aprobaciones y Suplentes**, **Notificaciones y Preferencias** y **Reglas de Alerta** (solo `ADMINISTRADOR`/`SUPERADMINISTRADOR`).
     - Componente reutilizable `CommentsPanel.tsx` integrado en `ClientDetailPage.tsx`, `InvoiceDetailPage.tsx` y panel de detalle de incidencias (`PaymentsPage.tsx` / `IncidentDetailModal`), con selector `Operativo` / `Restringido` (solo Admin+), soporte de `@menciones` y edición con `version`.
     - Toast con acción **«Deshacer»** (`FR-42`) al ejecutar comandos reversibles (`PausarRecordatoriosCommand`, `ReasignarAprobacionCommand`).

### 2.3. Qué queda explícitamente FUERA de `SLICE-10`
- **NO** implementar Dashboard Financiero ejecutivo con KPIs consolidados, gráficos de progreso de `ObjetivoFinanciero`, `VistaGuardadaInforme`, `ReportExporterFactory` (CSV/PDF) ni búsqueda global multisectorial (`SLICE-11`).
- **NO** implementar `ConfiguracionEmisor` editable con `Singleton`, `PeriodoContable` (cierre/reapertura), `PaqueteGestoriaBuilder`, importación CSV/facturas `MIGRADA`, anonimización RGPD, `CopiaSeguridadBatch` ni API externa con API Keys (`SLICE-12`).
- **NO** enviar emails o push reales para notificaciones internas: las notificaciones internas viven en `notificaciones_internas` (y opcionalmente un resumen consolidado consultable vía endpoint para el canal `RESUMEN_DIARIO`).
- **NO** usar motores de reglas externos (BPMN) ni IA/ML para detección de anomalías (`NFR-19`, `A-07`, `A-13`, `Invariante #10`).
- **NO** romper ni degradar los tests existentes de `SLICE-01`..`SLICE-09` (mantener `/` apuntando a `HealthPage` y conservar intactos todos los endpoints previos).

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0011_operations_approvals_alerts_comments.sql`)

> **Nota sobre numeración:** el repositorio contiene `0001_init_system.sql` hasta `0010_payments_reconciliation_incidents.sql`, por lo que esta migración debe nombrarse exactamente `migrations/0011_operations_approvals_alerts_comments.sql`.

```sql
-- Migración 0011: Módulo 6 (Operativa Diaria) — Aprobaciones, Suplentes, Comandos, Alertas, Notificaciones y Comentarios (SLICE-10)
-- Convenciones: importes en céntimos enteros (INTEGER), porcentajes en puntos básicos (INTEGER),
-- fechas contables en BusinessDate (YYYY-MM-DD), marcas temporales en ISO-8601 UTC (TEXT).

-- 1. Solicitudes de Aprobación unificadas (UML SolicitudAprobacion — FR-33, FR-34, RB-07, RB-16, NFR-23)
CREATE TABLE IF NOT EXISTS solicitudes_aprobacion (
  id TEXT PRIMARY KEY,
  tipo_operacion TEXT NOT NULL CHECK (
    tipo_operacion IN (
      'FACTURA_DESCUENTO_IMPORTE',
      'PROPUESTA_TARIFA',
      'FACTURA_RECTIFICATIVA',
      'EXPEDIENTE_INCOBRABLE',
      'REGULARIZACION_MANUAL'
    )
  ),
  entidad_tipo TEXT NOT NULL CHECK (
    entidad_tipo IN ('FACTURA', 'PROPUESTA_AJUSTE', 'FACTURA_RECTIFICATIVA', 'EXPEDIENTE_INCOBRABLE', 'CLIENTE')
  ),
  entidad_id TEXT NOT NULL,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  titulo TEXT NOT NULL,
  motivo TEXT NOT NULL,
  importe_cents INTEGER NOT NULL CHECK (importe_cents >= 0),
  divisa TEXT NOT NULL,
  importe_moneda_base_cents INTEGER NOT NULL CHECK (importe_moneda_base_cents >= 0),
  moneda_base_snapshot TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'APROBADA', 'RECHAZADA', 'CANCELADA')
  ),
  solicitante_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  aprobador_asignado_usuario_id TEXT REFERENCES usuarios(id),
  aprobador_original_usuario_id TEXT REFERENCES usuarios(id),
  resuelto_por_usuario_id TEXT REFERENCES usuarios(id),
  comentarios_resolucion TEXT,
  fecha_solicitud TEXT NOT NULL,
  fecha_resolucion TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Solo una solicitud PENDIENTE activa por entidad concreta.
CREATE UNIQUE INDEX IF NOT EXISTS uq_solicitud_aprobacion_pendiente_entidad
  ON solicitudes_aprobacion (entidad_tipo, entidad_id)
  WHERE estado = 'PENDIENTE';

CREATE INDEX IF NOT EXISTS idx_solicitudes_aprobacion_estado_fecha
  ON solicitudes_aprobacion (estado, fecha_solicitud DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_aprobacion_solicitante
  ON solicitudes_aprobacion (solicitante_usuario_id, estado, fecha_solicitud DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_aprobacion_aprobador
  ON solicitudes_aprobacion (aprobador_asignado_usuario_id, estado, fecha_solicitud DESC);

CREATE INDEX IF NOT EXISTS idx_solicitudes_aprobacion_cliente
  ON solicitudes_aprobacion (cliente_id, estado);

CREATE TRIGGER IF NOT EXISTS trg_solicitudes_aprobacion_no_delete
BEFORE DELETE ON solicitudes_aprobacion
BEGIN
  SELECT RAISE(ABORT, 'solicitudes_aprobacion no permite borrado físico (trazabilidad de aprobaciones)');
END;

-- 2. Suplentes temporales de aprobación (FR-34, NFR-23, RB-29)
CREATE TABLE IF NOT EXISTS suplentes_aprobacion (
  id TEXT PRIMARY KEY,
  titular_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  suplente_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT NOT NULL,
  motivo TEXT NOT NULL,
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  revocado_por_usuario_id TEXT REFERENCES usuarios(id),
  revocado_en TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (titular_usuario_id <> suplente_usuario_id),
  CHECK (fecha_fin >= fecha_inicio)
);

CREATE INDEX IF NOT EXISTS idx_suplentes_aprobacion_titular
  ON suplentes_aprobacion (titular_usuario_id, activa, fecha_inicio, fecha_fin);

CREATE INDEX IF NOT EXISTS idx_suplentes_aprobacion_suplente
  ON suplentes_aprobacion (suplente_usuario_id, activa, fecha_inicio, fecha_fin);

-- 3. Registro de Comandos ejecutados y soporte de undo() (Patrón Command — FR-42)
CREATE TABLE IF NOT EXISTS comandos_ejecutados (
  id TEXT PRIMARY KEY,
  command_type TEXT NOT NULL CHECK (
    command_type IN (
      'APROBAR_SOLICITUD',
      'RECHAZAR_SOLICITUD',
      'REASIGNAR_APROBACION',
      'PAUSAR_RECORDATORIOS',
      'REVERTIR_CONCILIACION'
    )
  ),
  entidad_tipo TEXT NOT NULL,
  entidad_id TEXT NOT NULL,
  reversible INTEGER NOT NULL DEFAULT 0 CHECK (reversible IN (0, 1)),
  estado TEXT NOT NULL DEFAULT 'EJECUTADO' CHECK (estado IN ('EJECUTADO', 'DESHECHO')),
  before_snapshot_json TEXT NOT NULL,
  after_snapshot_json TEXT NOT NULL,
  motivo TEXT,
  ejecutado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  ejecutado_en TEXT NOT NULL,
  deshecho_por_usuario_id TEXT REFERENCES usuarios(id),
  deshecho_en TEXT,
  motivo_deshacer TEXT,
  undo_expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_comandos_ejecutados_usuario
  ON comandos_ejecutados (ejecutado_por_usuario_id, ejecutado_en DESC);

CREATE INDEX IF NOT EXISTS idx_comandos_ejecutados_entidad
  ON comandos_ejecutados (entidad_tipo, entidad_id, ejecutado_en DESC);

CREATE TRIGGER IF NOT EXISTS trg_comandos_ejecutados_no_delete
BEFORE DELETE ON comandos_ejecutados
BEGIN
  SELECT RAISE(ABORT, 'comandos_ejecutados no permite borrado físico (auditoría de comandos)');
END;

-- 4. Reglas de Alerta Corporativa (UML ReglaAlertaCorporativa — FR-26, FR-79, NFR-19, A-13, RB-02)
CREATE TABLE IF NOT EXISTS reglas_alerta_corporativa (
  id TEXT PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  tipo_condicion TEXT NOT NULL CHECK (
    tipo_condicion IN ('DESVIACION_PORCENTUAL', 'VENCIMIENTO_PROXIMO', 'FALLO_OPERATIVO')
  ),
  -- DESVIACION_PORCENTUAL: puntos básicos (ej. 3000 = 30,00 %); VENCIMIENTO_PROXIMO: días; FALLO_OPERATIVO: recuento mínimo.
  umbral_valor INTEGER NOT NULL CHECK (umbral_valor > 0),
  parametros_json TEXT NOT NULL DEFAULT '{}',
  prioridad TEXT NOT NULL DEFAULT 'MEDIA' CHECK (prioridad IN ('BAJA', 'MEDIA', 'ALTA')),
  canal_defecto TEXT NOT NULL DEFAULT 'TIEMPO_REAL' CHECK (canal_defecto IN ('TIEMPO_REAL', 'RESUMEN_DIARIO')),
  destinatario_tipo TEXT NOT NULL DEFAULT 'RESPONSABLE_CARTERA' CHECK (
    destinatario_tipo IN ('RESPONSABLE_CARTERA', 'BANDEJA_ADMINISTRACION', 'AMBOS')
  ),
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  configurado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reglas_alerta_activa_tipo
  ON reglas_alerta_corporativa (activa, tipo_condicion);

-- 5. Notificaciones Internas (UML NotificacionInterna — FR-27, FR-65, NFR-40, RB-25, Q-09)
CREATE TABLE IF NOT EXISTS notificaciones_internas (
  id TEXT PRIMARY KEY,
  destinatario_usuario_id TEXT REFERENCES usuarios(id),
  destinatario_tipo TEXT NOT NULL CHECK (
    destinatario_tipo IN ('USUARIO', 'RESPONSABLE_CARTERA', 'BANDEJA_ADMINISTRACION')
  ),
  tipo TEXT NOT NULL CHECK (tipo IN ('INFORMATIVA', 'ALERTA', 'INCIDENCIA')),
  categoria_evento TEXT NOT NULL,
  canal TEXT NOT NULL DEFAULT 'TIEMPO_REAL' CHECK (canal IN ('TIEMPO_REAL', 'RESUMEN_DIARIO')),
  prioridad TEXT NOT NULL DEFAULT 'MEDIA' CHECK (prioridad IN ('BAJA', 'MEDIA', 'ALTA')),
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (
    estado IN ('PENDIENTE', 'LEIDA', 'ATENDIDA', 'RESUELTA')
  ),
  titulo TEXT NOT NULL,
  mensaje TEXT NOT NULL,
  clave_deduplicacion TEXT,
  regla_alerta_id TEXT REFERENCES reglas_alerta_corporativa(id),
  entidad_tipo TEXT CHECK (
    entidad_tipo IS NULL OR entidad_tipo IN (
      'CLIENTE', 'FACTURA', 'EVENTO_COBRO', 'INCIDENCIA',
      'SOLICITUD_APROBACION', 'COMENTARIO', 'SUSCRIPCION', 'TAREA_BATCH'
    )
  ),
  entidad_id TEXT,
  cliente_id TEXT REFERENCES clientes(id),
  enlace_ruta TEXT,
  leida_en TEXT,
  atendida_por_usuario_id TEXT REFERENCES usuarios(id),
  atendida_en TEXT,
  resuelta_por_usuario_id TEXT REFERENCES usuarios(id),
  resuelta_en TEXT,
  notas_resolucion TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (destinatario_tipo = 'BANDEJA_ADMINISTRACION' AND destinatario_usuario_id IS NULL)
    OR (destinatario_tipo IN ('USUARIO', 'RESPONSABLE_CARTERA') AND destinatario_usuario_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notificaciones_dedup_activa
  ON notificaciones_internas (clave_deduplicacion)
  WHERE clave_deduplicacion IS NOT NULL AND estado IN ('PENDIENTE', 'LEIDA', 'ATENDIDA');

CREATE INDEX IF NOT EXISTS idx_notificaciones_destinatario_estado
  ON notificaciones_internas (destinatario_usuario_id, estado, prioridad, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notificaciones_bandeja_admin
  ON notificaciones_internas (destinatario_tipo, estado, prioridad, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notificaciones_cliente
  ON notificaciones_internas (cliente_id, estado);

-- 6. Preferencias individuales de notificación por usuario (FR-27, NFR-40)
CREATE TABLE IF NOT EXISTS preferencias_notificacion_usuario (
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  tipo_notificacion TEXT NOT NULL CHECK (tipo_notificacion IN ('INFORMATIVA', 'ALERTA', 'INCIDENCIA')),
  canal TEXT NOT NULL CHECK (canal IN ('TIEMPO_REAL', 'RESUMEN_DIARIO')),
  silenciada INTEGER NOT NULL DEFAULT 0 CHECK (silenciada IN (0, 1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (usuario_id, tipo_notificacion),
  CHECK (tipo_notificacion = 'INFORMATIVA' OR silenciada = 0)
);

-- 7. Comentarios Internos operativos y restringidos con @menciones (UML ComentarioInterno — FR-39, FR-84, RB-32)
CREATE TABLE IF NOT EXISTS comentarios_internos (
  id TEXT PRIMARY KEY,
  entidad_tipo TEXT NOT NULL CHECK (entidad_tipo IN ('CLIENTE', 'FACTURA', 'INCIDENCIA')),
  entidad_id TEXT NOT NULL,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  autor_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  tipo TEXT NOT NULL DEFAULT 'OPERATIVO' CHECK (tipo IN ('OPERATIVO', 'RESTRINGIDO')),
  restringido INTEGER NOT NULL DEFAULT 0 CHECK (restringido IN (0, 1)),
  contenido TEXT NOT NULL,
  menciones_json TEXT NOT NULL DEFAULT '[]',
  editado INTEGER NOT NULL DEFAULT 0 CHECK (editado IN (0, 1)),
  editado_en TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((tipo = 'RESTRINGIDO' AND restringido = 1) OR (tipo = 'OPERATIVO' AND restringido = 0))
);

CREATE INDEX IF NOT EXISTS idx_comentarios_entidad
  ON comentarios_internos (entidad_tipo, entidad_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_comentarios_cliente_tipo
  ON comentarios_internos (cliente_id, tipo, created_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_comentarios_internos_no_delete
BEFORE DELETE ON comentarios_internos
BEGIN
  SELECT RAISE(ABORT, 'comentarios_internos no permite borrado físico (trazabilidad interna)');
END;
```

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/operations.ts`)
- Refleja 1:1 las 7 tablas anteriores (`solicitudesAprobacion`, `suplentesAprobacion`, `comandosEjecutados`, `reglasAlertaCorporativa`, `notificacionesInternas`, `preferenciasNotificacionUsuario`, `comentariosInternos`), reutilizando los enums cerrados exportados desde `src/shared/operations.ts` (y `PRIORIDAD_VALUES` de `src/shared/payments.ts`).
- Exporta todos los tipos inferidos (`SolicitudAprobacionRow`, `NewSolicitudAprobacionRow`, etc.) y se re-exporta en `src/infrastructure/db/schema/index.ts`.

### 3.3. Almacenamiento R2
- `SLICE-10` **no** introduce nuevos prefijos de R2. Si una solicitud aprobada corresponde a `FACTURA_RECTIFICATIVA`, el `EmitirRectificativaCommand` delega en `FacturacionFacade.approveCreditNote`, que ya sella el PDF inmutable en R2 mediante `SecureDocumentProxy` (`SLICE-06`).

### 3.4. Datos sintéticos de seed (`seeds/seed.sql`)
Actualizar `schema_version` a `'0011'` e insertar de forma estrictamente idempotente (`INSERT OR IGNORE`) y **sin modificar ninguna fila de `SLICE-01`..`SLICE-09`**:

1. **3 reglas de alerta corporativa (`reglas_alerta_corporativa`):**
   - `a0000000-0000-4000-8000-000000000001`: `ALERT_DESVIACION_30`, `DESVIACION_PORCENTUAL`, `umbral_valor = 3000` (30,00 %), `parametros_json = '{"ventanaMeses":6,"minFacturasHistoricas":2}'`, `prioridad = 'ALTA'`, `destinatario_tipo = 'AMBOS'`, `activa = 1`.
   - `a0000000-0000-4000-8000-000000000002`: `ALERT_VENCIMIENTO_5D`, `VENCIMIENTO_PROXIMO`, `umbral_valor = 5` (5 días), `parametros_json = '{"incluirVencidas":false}'`, `prioridad = 'MEDIA'`, `destinatario_tipo = 'RESPONSABLE_CARTERA'`, `activa = 1`.
   - `a0000000-0000-4000-8000-000000000003`: `ALERT_FALLO_OPERATIVO`, `FALLO_OPERATIVO`, `umbral_valor = 1`, `parametros_json = '{"origenes":["REBOTE_EMAIL","BATCH_ERROR"]}'`, `prioridad = 'ALTA'`, `destinatario_tipo = 'BANDEJA_ADMINISTRACION'`, `activa = 1`.
2. **3 solicitudes de aprobación pendientes (`solicitudes_aprobacion`)** espejo de los registros `PENDIENTE` ya existentes en `seeds/seed.sql` (solicitante: Lucía Serrano `...0003`; aprobador asignado: Carlos Mendoza `...0002`):
   - `a1000000-0000-4000-8000-000000000001`: `FACTURA_DESCUENTO_IMPORTE` → `FACTURA` `66000000-0000-4000-8000-000000000004` (`658240` EUR, descuento 20 %).
   - `a1000000-0000-4000-8000-000000000002`: `PROPUESTA_TARIFA` → `PROPUESTA_AJUSTE` `54000000-0000-4000-8000-000000000001` (`110000` EUR, Tramo 3).
   - `a1000000-0000-4000-8000-000000000003`: `FACTURA_RECTIFICATIVA` → `FACTURA_RECTIFICATIVA` `70000000-0000-4000-8000-000000000001` (`36300` EUR, parcial sobre `FAC-2026-000001`).
3. **2 notificaciones internas (`notificaciones_internas`):**
   - `a2000000-0000-4000-8000-000000000001`: `BANDEJA_ADMINISTRACION` (`destinatario_usuario_id = NULL`), `tipo = 'ALERTA'`, `categoria_evento = 'COBRO_AMBIGUO'`, `prioridad = 'ALTA'`, `estado = 'PENDIENTE'`, enlazada al cobro ambiguo `95000000-0000-4000-8000-000000000001` (`/cobros/95000000-0000-4000-8000-000000000001`) — demuestra `Q-09` y `RB-25`.
   - `a2000000-0000-4000-8000-000000000002`: `USUARIO` (`destinatario_usuario_id = '00000000-0000-4000-8000-000000000003'`), `tipo = 'INFORMATIVA'`, `categoria_evento = 'INCIDENCIA_ABIERTA'`, `prioridad = 'BAJA'`, `estado = 'PENDIENTE'`, enlazada a `FAC-2026-000001` (`/facturacion/66000000-0000-4000-8000-000000000001`) — demuestra `RB-25` (`INFORMATIVA` se completa con `LEIDA`).
4. **2 comentarios internos (`comentarios_internos`)** sobre `FAC-2026-000001` (`66000000-0000-4000-8000-000000000001`, Norte Solar):
   - `a3000000-0000-4000-8000-000000000001`: `OPERATIVO` (`restringido = 0`), autor Lucía Serrano (`...0003`), menciona a `admin@turbineh.com` (`...0002`).
   - `a3000000-0000-4000-8000-000000000002`: `RESTRINGIDO` (`restringido = 1`), autor Carlos Mendoza (`...0002`), nota interna administrativa invisible para `LECTOR` (`FR-39`).

---

## 4. Contratos REST (Hono) y validación (Zod)

Todos los endpoints exigen sesión autenticada (`authSession` → `401` si no hay sesión) y pasan obligatoriamente por `AuthorizationServiceProxy` (`NFR-45`).

### 4.1. Tabla de endpoints

| Método | Ruta | Permiso / Rol | Alcance cartera / Reglas | Códigos HTTP |
|---|---|---|---|---|
| `GET` | `/api/v1/workbench/daily` | `workbench.read` (`LECTOR+`) | Cartera propia + delegaciones vigentes para `LECTOR`; global + bandeja admin (`Q-09`) para `ADMIN+`. Query: `fecha` (`YYYY-MM-DD`, opcional, defecto hoy UTC). | `200`, `400`, `401`, `403` |
| `GET` | `/api/v1/approvals` | `approvals.read` (`LECTOR+`) / `approvals.read_all` (`ADMIN+`) | `LECTOR` ve solo sus propias solicitudes o las de su cartera; `ADMIN+` ve todas (filtros: `estado`, `tipoOperacion`, `aprobadorId`, `soloAccionables`, `limit`, `offset`). | `200`, `400`, `401`, `403` |
| `GET` | `/api/v1/approvals/:id` | `approvals.read` / `approvals.read_all` | Detalle completo de `SolicitudAprobacion` + comentarios del aprobador (`FR-33`) + si el actor puede resolverla (`canResolve`, `blockedBySelfApproval`). | `200`, `401`, `403`, `404` |
| `POST` | `/api/v1/approvals` | `approvals.create` (`LECTOR+`) | Crea una `SolicitudAprobacion` manual (p. ej. `REGULARIZACION_MANUAL`) validando cartera del cliente. | `201`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/approvals/:id/approve` | `approvals.resolve` (`ADMIN+`) | Despacha `AprobarSolicitudCommand`. Valida `RB-07` (anti-autoaprobación → `403`), asignado/suplente (`FR-34`), `version` (`409`), acepta `Idempotency-Key`. | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/approvals/:id/reject` | `approvals.resolve` (`ADMIN+`) | Despacha `RechazarSolicitudCommand`. Motivo/comentarios obligatorios (`min 5`). Valida `version` (`409`), acepta `Idempotency-Key`. | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/approvals/:id/reassign` | `approvals.reassign` (`ADMIN+`) | Despacha `ReasignarAprobacionCommand` (**reversible**). Devuelve `commandId` para `undo()`. Valida nuevo aprobador activo con rol `ADMIN+`, `version` (`409`), registra `NFR-23`. | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/approvals/deputies` | `approvals.reassign` (`ADMIN+`) | Lista `suplentes_aprobacion` (activos e históricos). | `200`, `401`, `403` |
| `POST` | `/api/v1/approvals/deputies` | `approvals.reassign` (`ADMIN+`) | Designa un suplente temporal (`FR-34`, `NFR-23`). Valida titular y suplente `ADMIN+` distintos, `fechaFin >= fechaInicio`. | `201`, `400`, `401`, `403`, `422` |
| `POST` | `/api/v1/approvals/deputies/:id/revoke` | `approvals.reassign` (`ADMIN+`) | Revoca un suplente activo registrando auditoría. | `200`, `401`, `403`, `404`, `409` |
| `POST` | `/api/v1/commands/pause-reminders` | `communications.pause_reminders` (`ADMIN+`) | Despacha `PausarRecordatoriosCommand` (**reversible**). Devuelve `commandId` y `undoExpiresAt` para «Deshacer» (`FR-42`). | `200`, `400`, `401`, `403`, `404`, `422` |
| `POST` | `/api/v1/commands/:id/undo` | `commands.undo` (`ADMIN+`) | Ejecuta `undo()` de un comando reversible dentro de su ventana vigente sin conflictos posteriores. Acepta `Idempotency-Key`. | `200`, `400`, `401`, `403`, `404`, `409` |
| `GET` | `/api/v1/commands/recent` | `approvals.resolve` (`ADMIN+`) | Últimos comandos ejecutados por el usuario (para recuperar acción «Deshacer»). | `200`, `401`, `403` |
| `GET` | `/api/v1/alerts/rules` | `alert_rules.read` (`ADMIN+`) | Lista `reglas_alerta_corporativa` (`FR-26`, `RB-02`). | `200`, `401`, `403` |
| `POST` | `/api/v1/alerts/rules` | `alert_rules.manage` (`ADMIN+`) | Crea regla de alerta parametrizada (`NFR-19`). | `201`, `400`, `401`, `403`, `409`, `422` |
| `PATCH` | `/api/v1/alerts/rules/:id` | `alert_rules.manage` (`ADMIN+`) | Actualiza parámetros, umbral o estado `activa` con concurrencia optimista (`version` → `409`). | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/alerts/rules/preview` | `alert_rules.manage` (`ADMIN+`) | Previsualiza qué alertas dispararía una regla (nueva o editada) sin persistir nada (`FR-79`). | `200`, `400`, `401`, `403`, `422` |
| `POST` | `/api/v1/alerts/evaluate` | `alert_rules.manage` (`ADMIN+`) | Evalúa las reglas activas para una `fechaNegocio` (defecto hoy UTC) y persiste las notificaciones deduplicadas. | `200`, `400`, `401`, `403` |
| `GET` | `/api/v1/notifications` | `notifications.read` (`LECTOR+`) | Bandeja de notificaciones internas con filtros (`tipo`, `prioridad`, `estado`, `canal`, `bandeja`: `'PROPIA' \| 'ADMINISTRACION' \| 'TODAS'`, `limit`, `offset`). `LECTOR` recibe `403` si solicita `bandeja=ADMINISTRACION` (`Q-09`). | `200`, `400`, `401`, `403` |
| `GET` | `/api/v1/notifications/summary` | `notifications.read` (`LECTOR+`) | Contadores de pendientes/no leídas (para badge de cabecera) + resumen diario consolidado (`RESUMEN_DIARIO`, `NFR-40`). | `200`, `401`, `403` |
| `PATCH` | `/api/v1/notifications/:id/state` | `notifications.manage` (`LECTOR+`) | Cambia estado (`LEIDA`, `ATENDIDA`, `RESUELTA`) aplicando `RB-25` y validando propiedad/bandeja (`Q-09`). | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/notifications/preferences` | `notifications.read` (`LECTOR+`) | Preferencias actuales del usuario autenticado (`INFORMATIVA`, `ALERTA`, `INCIDENCIA`). | `200`, `401`, `403` |
| `PUT` | `/api/v1/notifications/preferences` | `notifications.manage` (`LECTOR+`) | Actualiza preferencias (`TIEMPO_REAL` vs `RESUMEN_DIARIO`, `silenciada` solo en `INFORMATIVA` — `FR-27`, `NFR-40`). | `200`, `400`, `401`, `403`, `422` |
| `GET` | `/api/v1/comments` | `comments.read` (`LECTOR+`) | Lista comentarios de `entidadTipo` (`CLIENTE`\|`FACTURA`\|`INCIDENCIA`) + `entidadId`. Valida cartera; filtra `RESTRINGIDO` si el actor no tiene `comments.read_restricted` (`FR-39`). | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/api/v1/comments` | `comments.create` (`LECTOR+`) | Crea comentario (`OPERATIVO` o `RESTRINGIDO` si tiene `comments.create_restricted` → `403` para `LECTOR`), resuelve `@menciones` y dispara notificaciones (`FR-84`). | `201`, `400`, `401`, `403`, `404`, `422` |
| `PATCH` | `/api/v1/comments/:id` | `comments.create` (`LECTOR+`) | Edita contenido de comentario propio (o cualquier comentario si `ADMIN+`) con concurrencia optimista (`version` → `409`), marcando `editado = 1`. | `200`, `400`, `401`, `403`, `404`, `409`, `422` |

### 4.2. Esquemas Zod compartidos (`src/shared/operations.ts` y `src/shared/schemas/operations.ts`)

- **`src/shared/operations.ts`** (enums cerrados):
  - `TIPO_OPERACION_APROBACION_VALUES = ['FACTURA_DESCUENTO_IMPORTE', 'PROPUESTA_TARIFA', 'FACTURA_RECTIFICATIVA', 'EXPEDIENTE_INCOBRABLE', 'REGULARIZACION_MANUAL'] as const`
  - `ENTIDAD_APROBACION_VALUES = ['FACTURA', 'PROPUESTA_AJUSTE', 'FACTURA_RECTIFICATIVA', 'EXPEDIENTE_INCOBRABLE', 'CLIENTE'] as const`
  - `ESTADO_SOLICITUD_VALUES = ['PENDIENTE', 'APROBADA', 'RECHAZADA', 'CANCELADA'] as const`
  - `COMMAND_TYPE_VALUES = ['APROBAR_SOLICITUD', 'RECHAZAR_SOLICITUD', 'REASIGNAR_APROBACION', 'PAUSAR_RECORDATORIOS', 'REVERTIR_CONCILIACION'] as const`
  - `ESTADO_COMANDO_VALUES = ['EJECUTADO', 'DESHECHO'] as const`
  - `TIPO_CONDICION_ALERTA_VALUES = ['DESVIACION_PORCENTUAL', 'VENCIMIENTO_PROXIMO', 'FALLO_OPERATIVO'] as const`
  - `DESTINATARIO_REGLA_ALERTA_VALUES = ['RESPONSABLE_CARTERA', 'BANDEJA_ADMINISTRACION', 'AMBOS'] as const`
  - `DESTINATARIO_NOTIFICACION_VALUES = ['USUARIO', 'RESPONSABLE_CARTERA', 'BANDEJA_ADMINISTRACION'] as const`
  - `TIPO_NOTIFICACION_VALUES = ['INFORMATIVA', 'ALERTA', 'INCIDENCIA'] as const`
  - `CANAL_NOTIFICACION_VALUES = ['TIEMPO_REAL', 'RESUMEN_DIARIO'] as const`
  - `ESTADO_NOTIFICACION_VALUES = ['PENDIENTE', 'LEIDA', 'ATENDIDA', 'RESUELTA'] as const`
  - `ENTIDAD_COMENTARIO_VALUES = ['CLIENTE', 'FACTURA', 'INCIDENCIA'] as const`
  - `TIPO_COMENTARIO_VALUES = ['OPERATIVO', 'RESTRINGIDO'] as const`

- **`src/shared/schemas/operations.ts`** (validación con mensajes en español):
  - `dailyWorkbenchQuerySchema`: `{ fecha?: BusinessDate }`.
  - `listApprovalsQuerySchema`: `{ estado?, tipoOperacion?, aprobadorId?, soloAccionables?: boolean, limit?: 1..100, offset?: >=0 }`.
  - `createApprovalSchema`: `{ tipoOperacion: 'REGULARIZACION_MANUAL', entidadTipo: 'CLIENTE' | 'FACTURA', entidadId: uuid, clienteId: uuid, titulo: 3..140, motivo: 5..500, importeCents: int >= 0, divisa: 3 chars upper, aprobadorAsignadoUsuarioId?: uuid | null }`.
  - `resolveApprovalSchema`: `{ version: int >= 1, comentariosResolucion: string (opcional en approve, obligatorio 5..500 en reject), confirmarIrreversible: boolean (obligatorio `true` en approve para acciones legales irreversibles) }`.
  - `reassignApprovalSchema`: `{ version: int >= 1, nuevoAprobadorUsuarioId: uuid, motivo: 5..300 }`.
  - `createDeputySchema`: `{ titularUsuarioId: uuid, suplenteUsuarioId: uuid, fechaInicio: BusinessDate, fechaFin: BusinessDate, motivo: 5..300 }` (refine `titularUsuarioId !== suplenteUsuarioId` y `fechaFin >= fechaInicio`).
  - `pauseRemindersCommandSchema`: `{ facturaId: uuid, motivoPausa: 'INCIDENCIA' | 'DISPUTA' | 'SEGUIMIENTO_PAUSADO', detalle: 5..300, fechaRevision?: BusinessDate | null }`.
  - `undoCommandSchema`: `{ motivo: 3..300 }`.
  - `createAlertRuleSchema` / `updateAlertRuleSchema` / `previewAlertRuleSchema`:
    - `codigo`: `/^[A-Z0-9_-]{3,40}$/`
    - `nombre`: 3..120, `descripcion`: 5..400
    - `tipoCondicion`: `TIPO_CONDICION_ALERTA_VALUES`
    - `umbralValor`: `int > 0` (si `DESVIACION_PORCENTUAL`: `100..100000` bps, es decir `1%..1000%`; si `VENCIMIENTO_PROXIMO`: `1..90` días; si `FALLO_OPERATIVO`: `1..100`)
    - `parametros`: objeto tipado según `tipoCondicion` (`ventanaMeses?: 1..24`, `minFacturasHistoricas?: 1..12`, `origenes?: ('REBOTE_EMAIL' | 'BATCH_ERROR' | 'DISCREPANCIA_COBRO')[]`)
    - `prioridad`, `canalDefecto`, `destinatarioTipo`, `activa` (y `version` en `PATCH`).
  - `listNotificationsQuerySchema`: `{ tipo?, prioridad?, estado?, canal?, bandeja?: 'PROPIA' | 'ADMINISTRACION' | 'TODAS', limit?: 1..100, offset?: >=0 }`.
  - `updateNotificationStateSchema`: `{ estado: 'LEIDA' | 'ATENDIDA' | 'RESUELTA', notasResolucion?: 0..400 }`.
  - `updateNotificationPreferencesSchema`: `{ preferencias: Array<{ tipoNotificacion, canal, silenciada }> }` (refine: `silenciada === false` si `tipoNotificacion !== 'INFORMATIVA'`).
  - `listCommentsQuerySchema`: `{ entidadTipo, entidadId: uuid, limit?: 1..100, offset?: >=0 }`.
  - `createCommentSchema`: `{ entidadTipo, entidadId: uuid, tipo: 'OPERATIVO' | 'RESTRINGIDO', contenido: 1..2000, mencionUsuarioIds?: uuid[] }`.
  - `updateCommentSchema`: `{ version: int >= 1, contenido: 1..2000, mencionUsuarioIds?: uuid[] }`.

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Archivos exactos a crear / modificar
- **Dominio puro (`src/domain/operations/`):**
  - `src/domain/operations/approval-rules.ts`
  - `src/domain/operations/alert-strategy.ts`
  - `src/domain/operations/notification-rules.ts`
  - `src/domain/operations/comment-rules.ts`
- **Dominio seguridad (extensión):**
  - `src/domain/security/roles.ts` (nuevos permisos en `PERMISOS`, `RolLector`, `RolAdministrador`)
  - `src/domain/security/audit-actions.ts` (nuevas acciones y entidades del Módulo 6)
- **Aplicación (`src/application/`):**
  - `src/application/commands/admin-command.ts`
  - `src/application/commands/approval-commands.ts`
  - `src/application/commands/operational-commands.ts`
  - `src/application/events/notificacion-interna-observer.ts`
  - `src/application/events/solicitud-aprobacion-sync-observer.ts`
  - `src/application/operations/ports.ts`
  - `src/application/facades/operativa-diaria-facade.ts`
  - `src/application/billing/idempotency.ts` (añadir `APPROVAL_RESOLVE`, `COMMAND_UNDO`)
  - `src/application/security/authorization-proxy.ts` (métodos delegados de `OperativaDiariaFacade`)
  - `src/application/batch/mantenimiento-diario-batch.ts` (gancho opcional para invocar evaluación de reglas de alerta corporativa activas en el ciclo diario)
- **Infraestructura (`src/infrastructure/`):**
  - `src/infrastructure/db/schema/operations.ts` + `src/infrastructure/db/schema/index.ts`
  - `src/infrastructure/db/repositories/operations-repository.ts`
- **Worker (`src/worker/`):**
  - `src/worker/composition.ts`
  - `src/worker/app.ts`
  - `src/worker/routes/{workbench,approvals,commands,alerts,notifications,comments}.ts`

### 5.2. Patrón Command (`src/application/commands/`)

```ts
export interface CommandActor {
  id: string;
  email: string;
  rol: RolNombre;
}

export interface CommandContext {
  actor: CommandActor;
  requestId: string | null;
  ipOrigen: string | null;
  nowUtc: UtcIsoString;
  today: BusinessDate;
}

export interface CommandExecutionResult<TData = unknown> {
  commandId: string;
  commandType: CommandType;
  reversible: boolean;
  undoExpiresAt: UtcIsoString | null;
  data: TData;
}

export interface IAdminCommand<TData = unknown> {
  readonly commandType: CommandType;
  readonly entidadTipo: string;
  readonly entidadId: string;
  readonly reversible: boolean;
  readonly requiresExplicitConfirmation: boolean;
  execute(ctx: CommandContext): Promise<{
    data: TData;
    beforeSnapshot: Record<string, unknown>;
    afterSnapshot: Record<string, unknown>;
    motivo: string | null;
  }>;
  undo?(
    ctx: CommandContext,
    record: { beforeSnapshot: Record<string, unknown>; afterSnapshot: Record<string, unknown> },
    motivoDeshacer: string,
  ): Promise<Record<string, unknown>>;
}
```

- **`CommandExecutor`:**
  1. Ejecuta `command.execute(ctx)`.
  2. Calcula `undoExpiresAt = command.reversible ? addHoursUtc(ctx.nowUtc, 24) : null`.
  3. Persiste el registro inmutable en `comandos_ejecutados`.
  4. Publica `COMMAND_EXECUTED` en `DomainEventBus` (auditoría automática).
  5. En `undo(commandId, motivo, ctx)`:
     - Carga `comandos_ejecutados` (`404` si no existe).
     - Valida `reversible === true` (`409 Conflict` si es irreversible: *"Esta operación tiene impacto legal/contable irreversible y no admite deshacer"*).
     - Valida `estado === 'EJECUTADO'` (`409 Conflict` si ya fue deshecho).
     - Valida `undoExpiresAt !== null && ctx.nowUtc <= undoExpiresAt` (`409 Conflict` si expiró la ventana de 24h).
     - Invoca el handler `undo()` del comando correspondiente, que verifica que el estado actual de la entidad sigue coincidiendo con `afterSnapshot` (`409 Conflict` si otro usuario modificó la entidad después).
     - Marca `estado = 'DESHECHO'`, `deshecho_por_usuario_id`, `deshecho_en`, `motivo_deshacer` y publica `COMMAND_UNDONE`.

- **Comandos concretos:**
  - `AprobarSolicitudCommand` (`reversible = false`, `requiresExplicitConfirmation = true`): verifica `RB-07` y elegibilidad de aprobador/suplente; despacha según `tipoOperacion`:
    - `FACTURA_DESCUENTO_IMPORTE` → `FacturacionFacade.approveInvoice(...)`
    - `PROPUESTA_TARIFA` → `PriceProposalService.approveProposal(...)`
    - `FACTURA_RECTIFICATIVA` → `FacturacionFacade.approveCreditNote(...)`
    - `EXPEDIENTE_INCOBRABLE` → `ConciliacionFacade.approveBadDebtCase(...)`
    - `REGULARIZACION_MANUAL` → marca la solicitud `APROBADA` directamente y registra auditoría.
  - `RechazarSolicitudCommand` (`reversible = false`, `requiresExplicitConfirmation = false`): despacha rechazo al servicio propietario y actualiza `solicitudes_aprobacion` a `RECHAZADA`.
  - `ReasignarAprobacionCommand` (`reversible = true`, `requiresExplicitConfirmation = false`): cambia `aprobador_asignado_usuario_id` en `solicitudes_aprobacion` (preservando `aprobador_original_usuario_id`), audita `APPROVAL_REASSIGNED` (`NFR-23`). Su `undo()` restaura el `aprobador_asignado_usuario_id` anterior si la solicitud sigue `PENDIENTE`.
  - `PausarRecordatoriosCommand` (`reversible = true`, `requiresExplicitConfirmation = false`): pausa recordatorios vía `ComunicacionesFacade.pauseInvoiceReminders(...)` guardando el estado previo de `facturas_control_comunicacion`. Su `undo()` restaura `recordatorios_pausados = 0` (o estado previo exacto) vía `resumeInvoiceReminders(...)`.
  - `RevertirConciliacionCommand` (`reversible = false`, `requiresExplicitConfirmation = true`): envuelve `ConciliacionFacade.revertReconciliation(...)` para trazabilidad unificada de comandos.

### 5.3. Patrón Strategy (`src/domain/operations/alert-strategy.ts`)

```ts
export interface AlertEvaluationCandidate {
  entidadTipo: 'FACTURA' | 'INCIDENCIA' | 'TAREA_BATCH';
  entidadId: string;
  clienteId: string | null;
  clienteNombre: string | null;
  responsableUsuarioId: string | null;
  titulo: string;
  mensaje: string;
  claveDeduplicacion: string;
  enlaceRuta: string;
  metricas: Record<string, number | string>;
}

export interface AlertRuleEvaluationInput {
  regla: AlertRuleConfig;
  today: BusinessDate;
  facturasRecientes: readonly InvoiceDeviationSample[];
  facturasProximasVencer: readonly UpcomingDueInvoiceSample[];
  fallosOperativos: readonly OperationalFailureSample[];
}

export interface IAlertaRuleStrategy {
  readonly tipoCondicion: TipoCondicionAlerta;
  evaluate(input: AlertRuleEvaluationInput): AlertEvaluationCandidate[];
}
```

- **Reglas matemáticas deterministas exactas (sin coma flotante persistida, `A-13`, `NFR-19`):**
  1. **`DesviacionPorcentualStrategy`:**
     - Para cada factura candidata (`EMITIDA` o `PENDIENTE_APROBACION` del cliente, excluyendo `MIGRADA`):
     - Toma sus facturas históricas del mismo cliente en los últimos `ventanaMeses` (defecto `6`), excluyendo la propia factura.
     - Si `historicas.length < minFacturasHistoricas` (defecto `2`), no dispara.
     - Calcula `mediaCents = Math.round(sum(importeMonedaBaseCents) / historicas.length)`.
     - Si `mediaCents <= 0`, no dispara.
     - Calcula `desviacionBps = Math.round((Math.abs(actualCents - mediaCents) * 10000) / mediaCents)`.
     - Dispara si `desviacionBps >= regla.umbralValor`.
     - Incluye en `mensaje` la fórmula explicable (`NFR-31`): importe actual, media histórica (`N` facturas), porcentaje de desviación y umbral configurado.
     - `claveDeduplicacion = 'ALERT_RULE:' + regla.id + ':FACTURA:' + factura.id`.
  2. **`VencimientoProximoStrategy`:**
     - Para cada factura `EMITIDA` con `saldoPendienteCents > 0`:
     - Calcula `diasRestantes = diffBusinessDaysCalendar(today, factura.fechaVencimiento)`.
     - Dispara si `diasRestantes >= 0 && diasRestantes <= regla.umbralValor`.
     - `claveDeduplicacion = 'ALERT_RULE:' + regla.id + ':DUE:' + factura.id + ':' + factura.fechaVencimiento`.
  3. **`FalloOperativoStrategy`:**
     - Agrupa fallos activos filtrados por `parametros.origenes` (por defecto `['REBOTE_EMAIL', 'BATCH_ERROR']` + facturas `estado_entrega = 'FALLIDA'`).
     - Si `fallos.length >= regla.umbralValor`, dispara un candidato por fallo (o un candidato consolidado si hay fallo global sin cliente) con `claveDeduplicacion = 'ALERT_RULE:' + regla.id + ':FAIL:' + fallo.entidadId`.

### 5.4. Patrón Observer (`NotificacionInternaObserver` y `SolicitudAprobacionSyncObserver`)
- **`NotificacionInternaObserver`** se suscribe a `DomainEventBus` en `composition.ts` y escucha:
  - `PAYMENT_AMBIGUOUS_DETECTED`: aplica estrictamente `Q-09` leyendo `enrutamientoAlerta` y `responsableAlertaUsuarioId` del evento (`RESPONSABLE_CARTERA` → notificación al usuario; `BANDEJA_ADMINISTRACION` → `destinatario_tipo = 'BANDEJA_ADMINISTRACION'`, `destinatario_usuario_id = NULL`), `tipo = 'ALERTA'`, `prioridad = 'ALTA'`, enlace a `/cobros/${eventoId}`.
  - `PAYMENT_DISCREPANCY_DETECTED`: `tipo = 'INCIDENCIA'`, `prioridad = 'ALTA'` al responsable de cartera o bandeja admin.
  - `DELIVERY_EMAIL_BOUNCED` (no prueba) y `BATCH_ITEM_FAILED`: `tipo = 'INCIDENCIA'`, `prioridad = 'ALTA'`.
  - `INCIDENT_CREATED`: `tipo = 'INCIDENCIA'`, prioridad de la incidencia.
  - `APPROVAL_REQUESTED`: `tipo = 'ALERTA'`, `prioridad = 'MEDIA'` al `aprobadorAsignadoUsuarioId` (o `BANDEJA_ADMINISTRACION` si no está asignado).
  - `APPROVAL_REASSIGNED`: `tipo = 'ALERTA'`, `prioridad = 'MEDIA'` al nuevo aprobador asignado.
  - `APPROVAL_APPROVED` / `APPROVAL_REJECTED`: `tipo = 'INFORMATIVA'`, `prioridad = 'MEDIA'` al `solicitanteUsuarioId` (`FR-33`).
  - `COMMENT_MENTION_CREATED`: `tipo = 'INFORMATIVA'`, `prioridad = 'MEDIA'` a cada usuario mencionado autorizado.
  - `SUBSCRIPTION_REACTIVATION_DUE`: `tipo = 'ALERTA'`, `prioridad = 'MEDIA'` al responsable de cartera (`FR-54`).
  - Respeta siempre `PreferenciaNotificacionUsuario` del destinatario (`TIEMPO_REAL` vs `RESUMEN_DIARIO`; si `tipo === 'INFORMATIVA'` y `silenciada === 1`, omite la inserción). Captura conflictos de `clave_deduplicacion` sin romper nunca el flujo emisor.
- **`SolicitudAprobacionSyncObserver`** escucha `INVOICE_APPROVAL_REQUESTED`, `SUBSCRIPTION_PROPOSAL_CREATED`, `CREDIT_NOTE_REQUESTED`, `BAD_DEBT_REQUESTED` para crear automáticamente su `SolicitudAprobacion` espejo en `solicitudes_aprobacion`, y escucha `INVOICE_APPROVED`/`INVOICE_APPROVAL_REJECTED`, `SUBSCRIPTION_PROPOSAL_APPROVED`/`REJECTED`, `CREDIT_NOTE_EMITTED`/`REJECTED`, `BAD_DEBT_APPROVED`/`REJECTED` para mantener sincronizado el estado si alguien resolvió por los endpoints específicos de `SLICE-04`..`SLICE-09`.

### 5.5. Reglas de negocio deterministas adicionales
- **Transiciones de `EstadoNotificacion` (`RB-25`):**
  - Si `tipo === 'INFORMATIVA'`: `PENDIENTE → LEIDA` (estado terminal válido; también se acepta `RESUELTA`).
  - Si `tipo IN ('ALERTA', 'INCIDENCIA')`: `PENDIENTE → LEIDA` (sigue **pendiente de atención**, no se considera completada), `PENDIENTE | LEIDA → ATENDIDA`, `PENDIENTE | LEIDA | ATENDIDA → RESUELTA`. No se permite retroceder de `RESUELTA` a `PENDIENTE`.
- **Visibilidad y `@menciones` en `ComentarioInterno` (`FR-39`, `FR-84`, `RB-32`):**
  - `extractMentionEmails(contenido)` detecta patrones `@([a-z0-9._%+-]+@turbineh\.com)` (case-insensitive, deduplicados).
  - Si el comentario es `RESTRINGIDO`:
    - Solo usuarios con `comments.create_restricted` (`ADMIN+`) pueden crearlo (`403` para `LECTOR`).
    - Solo usuarios con `comments.read_restricted` (`ADMIN+`) pueden leerlo (omitido silenciosamente en listados para `LECTOR`).
    - Cualquier `@mención` a un usuario `LECTOR` dentro de un comentario `RESTRINGIDO` se ignora al generar notificaciones (nunca filtra información restringida).
  - Si el comentario es `OPERATIVO`: solo se genera notificación de mención si el usuario mencionado está `ACTIVA` y tiene acceso al cliente (rol `ADMIN+` o cartera/delegación vigente).
- **Regla anti-autoaprobación (`RB-07`):**
  - `isForbiddenSelfApproval(actorId, solicitanteId, importeMonedaBaseCents, umbralAutoaprobacionCents)`: devuelve `true` cuando `actorId === solicitanteId && importeMonedaBaseCents > umbralAutoaprobacionCents`. En tal caso `AprobarSolicitudCommand` lanza `ForbiddenError` (`403`) indicando explícitamente el umbral y la regla `RB-07`.

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Rutas, navegación y componentes
- **Navegación (`src/client/components/Layout.tsx`):**
  - Activar el ítem **«Trabajo Diario»** con `to: '/trabajo-diario'`, `permission: 'workbench.read'`.
  - Añadir en la cabecera superior (junto a `UserMenu`) un botón de campana con badge numérico de notificaciones pendientes (`GET /api/v1/notifications/summary`) que enlaza a `/trabajo-diario?tab=notificaciones`.
- **Ruta nueva (`src/client/App.tsx`):**
  - `/trabajo-diario` → `DailyWorkbenchPage.tsx` (lazy-loaded, protegido por `RequirePermission permission="workbench.read"`).
- **Cliente API (`src/client/api/operations.ts`):**
  - Funciones tipadas para todos los endpoints de `/workbench`, `/approvals`, `/commands`, `/alerts`, `/notifications` y `/comments`.
- **Vistas y componentes (`src/client/features/operations/`):**
  1. `DailyWorkbenchPage.tsx` con 4 pestañas (`?tab=resumen|aprobaciones|notificaciones|alertas`):
     - **Pestaña «Resumen Operativo» (`FR-66`, `NFR-41`):** tarjetas KPI accionables (Vencimientos próximos, Impagos, Fallos de entrega, Conciliaciones pendientes, Aprobaciones, Revisiones de tarifa) + listas priorizadas con acciones rápidas en 1–2 clics (p. ej. «Aprobar/Rechazar», «Pausar recordatorios» con «Deshacer», «Ir a conciliar», «Marcar atendida»).
     - **Pestaña «Aprobaciones y Suplentes» (`FR-33`, `FR-34`):** tabla filtrable por estado y tipo; para `LECTOR` muestra sus solicitudes con comentarios del aprobador; para `ADMIN+` muestra botones Aprobar (con modal de confirmación explícita en acciones irreversibles `FR-42`), Rechazar (motivo obligatorio), Reasignar (con botón **«Deshacer»** en el toast) y subsección de gestión de **Suplentes temporales**.
     - **Pestaña «Notificaciones y Preferencias» (`FR-27`, `FR-65`, `NFR-40`, `RB-25`, `Q-09`):** filtros por tipo, prioridad, estado y bandeja (`Propia` / `Bandeja Administración` solo para `ADMIN+`), distinción visual clara entre `INFORMATIVA` (botón «Marcar leída») y `ALERTA`/`INCIDENCIA` (botones «Marcar atendida» / «Marcar resuelta»), vista del **Resumen Diario** y panel de **Preferencias personales** (`Tiempo real` vs `Resumen diario`).
     - **Pestaña «Reglas de Alerta» (`FR-26`, `FR-79`, solo visible para `ADMIN+`):** listado de reglas activas/inactivas, modal de creación/edición con parámetros por tipo de estrategia, botón **«Previsualizar impactos»** (`FR-79`, muestra coincidencias antes de activar) y botón **«Evaluar ahora»**.
  2. `CommentsPanel.tsx` (componente reutilizable):
     - Integrado en `ClientDetailPage.tsx`, `InvoiceDetailPage.tsx` y panel de incidencias en `PaymentsPage.tsx`.
     - Diferencia visualmente comentarios `OPERATIVO` (borde neutro) y `RESTRINGIDO` (badge ámbar/rojo «Nota restringida · Solo Administración», invisible para `LECTOR`).
     - Selector de tipo (`Operativo` / `Restringido`) solo visible para `ADMIN+`.
     - Asistente/sugerencia de `@menciones` con los correos `@turbineh.com` activos y edición inline preservando `version`.

### 6.2. Visibilidad por rol y estados obligatorios
- **`LECTOR`:** ve Trabajo Diario acotado a su cartera/delegaciones, sus solicitudes de aprobación (solo lectura + creación manual), su bandeja de notificaciones propias y preferencias, y comentarios `OPERATIVO`. **No** ve pestaña de Reglas de Alerta, **no** ve `Bandeja Administración` (`Q-09`), **no** ve comentarios `RESTRINGIDO` (`FR-39`), **no** puede aprobar/reasignar ni pausar recordatorios.
- **`ADMINISTRADOR` y `SUPERADMINISTRADOR`:** acceso completo a todas las pestañas, bandeja global de aprobaciones, suplentes, `Bandeja Administración`, reglas de alerta (CRUD + preview + evaluación), comandos con `undo()` y comentarios `RESTRINGIDO`.
- **Estados obligatorios (`NFR-48`, `NFR-49`, `FR-42`):**
  - *Carga:* `TableSkeleton` / spinners en botones con deshabilitación anti-doble envío (`NFR-24`).
  - *Vacío:* estados vacíos descriptivos por bloque (*«Sin aprobaciones pendientes»*, *«Tu bandeja de notificaciones está al día»*).
  - *Error:* mensajes de validación por campo en español sin borrar los datos escritos; aviso claro en `409 Conflict` por concurrencia optimista.
  - *Confirmación vs Deshacer (`FR-42`):* modal de confirmación explícita **solo** en operaciones irreversibles (aprobar rectificativa, declarar incobrable, aprobar cambio de tarifa/factura, revertir conciliación); toast con botón **«Deshacer»** en operaciones reversibles (`ReasignarAprobacionCommand`, `PausarRecordatoriosCommand`).
  - *Responsive (`NFR-02`, `NFR-48`):* diseño en cuadrícula adaptable (`grid-cols-1 md:grid-cols-2 lg:grid-cols-3`) y tarjetas apilables en móvil sin depender de *hover*.

---

## 7. Definition of Done (DoD)

- [ ] **Migración D1 y Drizzle:** `migrations/0011_operations_approvals_alerts_comments.sql` aplicada limpiamente con `npm run db:migrate:local`, esquema `src/infrastructure/db/schema/operations.ts` sincronizado y re-exportado, y `seeds/seed.sql` actualizado a `'0011'` sin modificar filas de `SLICE-01`..`SLICE-09`.
- [ ] **Invariantes de `AGENTS.md`:** aritmética entera en céntimos y puntos básicos (cero `float` para dinero o desviaciones), fechas en UTC/`BusinessDate`, concurrencia optimista (`409`), idempotencia (`Idempotency-Key`), triggers anti-borrado físico en `solicitudes_aprobacion`, `comandos_ejecutados` y `comentarios_internos`, compatibilidad 100 % Cloudflare Workers V8 isolate y cero IA/servicios externos reales.
- [ ] **RBAC centralizado (`NFR-45`):** todos los endpoints nuevos pasan por `AuthorizationServiceProxy`; `LECTOR` jamás accede a `BANDEJA_ADMINISTRACION`, reglas de alerta ni comentarios `RESTRINGIDO`; regla anti-autoaprobación `RB-07` aplicada en servidor.
- [ ] **Patrones GoF reales y testeados:**
  - `Command` (`IAdminCommand`, `CommandExecutor`, comandos concretos y `undo()` funcional en comandos reversibles).
  - `Strategy` (`IAlertaRuleStrategy`, `DesviacionPorcentualStrategy`, `VencimientoProximoStrategy`, `FalloOperativoStrategy`, `AlertaRuleStrategyRegistry`).
  - `Observer` (`NotificacionInternaObserver` y `SolicitudAprobacionSyncObserver` suscritos a `DomainEventBus`).
  - `Facade` (`OperativaDiariaFacade`).
- [ ] **UI completa y responsive:** `/trabajo-diario` activo en `Layout.tsx`, badge de notificaciones en cabecera, 4 pestañas operativas, `CommentsPanel` integrado en clientes, facturas e incidencias, confirmaciones explícitas en irreversibles y «Deshacer» funcional en reversibles.
- [ ] **Verificaciones técnicas obligatorias en verde:**
  - `npm run db:migrate:local` y `npm run db:seed:local` sin errores.
  - `npm run typecheck` con 0 errores.
  - `npm test` con 100 % de tests nuevos y de `SLICE-01`..`SLICE-09` en verde (cero regresiones).
  - `npm run build` exitoso (cliente + bundle Worker).

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio (`tests/domain/operations.test.ts`)
1. **Reglas de aprobación y `RB-07` (`approval-rules.ts`):**
   - Bloquea autoaprobación cuando `actorId === solicitanteId` y `importeMonedaBaseCents > umbralAutoaprobacionCents` (p. ej. `50001 > 50000`).
   - Permite autoaprobación en el límite exacto (`50000 === 50000`) cuando el tipo de operación lo admite.
   - Autoriza a un `SuplenteAprobacion` vigente (`fechaInicio <= today <= fechaFin`, `activa = 1`) a resolver una solicitud asignada al titular, y rechaza suplente expirado (`today > fechaFin`) o revocado (`activa = 0`).
   - Rechaza transiciones ilegales de `EstadoSolicitud` (p. ej. `APROBADA → RECHAZADA`, `RECHAZADA → APROBADA`).
2. **Estrategias de alertas (`alert-strategy.ts`):**
   - `DesviacionPorcentualStrategy`:
     - Media histórica `[100000, 100000]` (= `100000` céntimos), nueva factura `130000` → desviación exacta `3000` bps (`30,00 %`) → dispara con umbral `3000`, NO dispara con umbral `3001`.
     - Desviación negativa: media `100000`, nueva factura `65000` → `3500` bps → dispara.
     - Menos facturas históricas que `minFacturasHistoricas` (p. ej. solo 1 factura previa) → no dispara.
     - Facturas `MIGRADA` excluidas del cálculo.
   - `VencimientoProximoStrategy`:
     - Umbral `5` días: factura que vence hoy (`0` días) y en `5` días exactos → disparan; factura que vence en `6` días o ya vencida (`-1` día) → no disparan.
   - `FalloOperativoStrategy`:
     - Dispara únicamente cuando el recuento de fallos elegibles alcanza `umbralValor`.
3. **Notificaciones y `RB-25` (`notification-rules.ts`):**
   - `INFORMATIVA`: `PENDIENTE → LEIDA` la marca completada.
   - `ALERTA` e `INCIDENCIA`: `PENDIENTE → LEIDA` mantiene `requiereAccion = true`; solo `ATENDIDA` o `RESUELTA` completan la alerta.
   - Rechaza silenciar notificaciones `ALERTA` o `INCIDENCIA` en preferencias (`NFR-40`).
   - Respeta enrutamiento de canal `TIEMPO_REAL` vs `RESUMEN_DIARIO` según preferencia del usuario.
4. **Comentarios y `@menciones` (`comment-rules.ts`):**
   - Extrae `@admin@turbineh.com` y `@superadmin@turbineh.com` normalizando mayúsculas y deduplicando menciones repetidas; ignora correos fuera de `@turbineh.com`.
   - En comentario `RESTRINGIDO`, filtra cualquier usuario `LECTOR` de la lista de destinatarios notificables (`FR-39`).

### 8.2. Tests de integración Workers/D1 (`tests/integration/operations.test.ts`)
1. **Trabajo Diario (`GET /api/v1/workbench/daily`):**
   - `LECTOR` (`lector@turbineh.com`) solo recibe vencimientos, impagos, incidencias y aprobaciones de su cartera (`Norte Solar`, `Alba Logística`), nunca `Helvetia Cloud` ni la bandeja de administración `Q-09`.
   - `ADMINISTRADOR` recibe vista global incluyendo el cobro ambiguo en `BANDEJA_ADMINISTRACION` y las 3 aprobaciones pendientes seed.
2. **Bandeja de aprobaciones + `Command` + `RB-07` + Suplentes (`FR-33`, `FR-34`):**
   - `LECTOR` consulta `GET /api/v1/approvals` y ve sus solicitudes; intentar aprobar o reasignar devuelve `403`.
   - Crear solicitud por `ADMINISTRADOR` por importe `> umbral_autoaprobacion_cents` (`60000 > 50000`) y tratar de autoaprobarla → `403` (`RB-07`); `SUPERADMINISTRADOR` sí puede aprobarla → `200` y auditoría registrada.
   - Reasignar solicitud (`POST /api/v1/approvals/:id/reassign`) con `ReasignarAprobacionCommand` → actualiza `aprobador_asignado_usuario_id`, audita `APPROVAL_REASSIGNED` (`NFR-23`) y devuelve `commandId`; ejecutar `POST /api/v1/commands/:commandId/undo` restaura al aprobador original y audita `COMMAND_UNDONE` (`FR-42`).
   - Intentar `undo()` sobre un `AprobarSolicitudCommand` (irreversible) o sobre un comando ya deshecho → `409 Conflict`.
   - Designar suplente (`POST /api/v1/approvals/deputies`) vigente permite al suplente aprobar una solicitud asignada al titular; revocarlo bloquea la resolución.
   - Concurrencia optimista: enviar `version` obsoleta en approve/reject/reassign → `409 Conflict`.
   - Idempotencia: repetir `POST /api/v1/approvals/:id/approve` con misma `Idempotency-Key` devuelve respuesta idempotente; reutilizarla con payload distinto devuelve `409`.
3. **Pausa de recordatorios reversible (`PausarRecordatoriosCommand`):**
   - `ADMIN` pausa recordatorios vía `POST /api/v1/commands/pause-reminders` → `recordatorios_pausados = 1` y devuelve `commandId`.
   - `POST /api/v1/commands/:commandId/undo` restaura `recordatorios_pausados = 0`.
   - `LECTOR` recibe `403` (`RB-02`).
4. **Reglas de alerta corporativa (`Strategy` + preview `FR-79`):**
   - `LECTOR` recibe `403` en `/api/v1/alerts/rules`.
   - `ADMIN` crea una regla `DESVIACION_PORCENTUAL`, ejecuta `POST /api/v1/alerts/rules/preview` (verifica que devuelve coincidencias sin insertar en `notificaciones_internas`), y luego ejecuta `POST /api/v1/alerts/evaluate` (inserta notificaciones deduplicadas; una segunda evaluación idéntica no genera duplicados).
5. **Notificaciones internas, `Observer` y `Q-09`:**
   - Al ingestar un cobro ambiguo multicartera (vía `SLICE-09`), `NotificacionInternaObserver` crea automáticamente una `NotificacionInterna` en `BANDEJA_ADMINISTRACION` accesible para `ADMIN` y bloqueada con `403` para `LECTOR`.
   - `PATCH /api/v1/notifications/:id/state` valida `RB-25`: marcar `LEIDA` en una `ALERTA` no la resuelve; marcar `ATENDIDA` y luego `RESUELTA` registra `atendida_por_usuario_id`/`resuelta_por_usuario_id`.
   - `PUT /api/v1/notifications/preferences` guarda `RESUMEN_DIARIO` y rechaza `422` si se intenta silenciar `ALERTA` o `INCIDENCIA`.
6. **Comentarios internos y `@menciones` (`FR-39`, `FR-84`):**
   - `ADMIN` publica comentario `RESTRINGIDO` y `OPERATIVO` en `FAC-2026-000001`.
   - `LECTOR` lista comentarios de `FAC-2026-000001` y **solo** recibe el `OPERATIVO` (el `RESTRINGIDO` queda filtrado); intentar crear un `RESTRINGIDO` como `LECTOR` devuelve `403`.
   - Publicar comentario `OPERATIVO` con `@admin@turbineh.com` dispara automáticamente una `NotificacionInterna` para `admin@turbineh.com`.
   - Editar comentario con `version` desactualizada devuelve `409 Conflict`.
   - Verificar que el borrado físico directo en D1 sobre `solicitudes_aprobacion`, `comandos_ejecutados` y `comentarios_internos` es abortado por los triggers SQL.

### 8.3. Guion breve de verificación manual en local (`npm run dev`)
1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Iniciar sesión como **Carlos Mendoza (`admin@turbineh.com`)** y abrir **«Trabajo Diario»** (`/trabajo-diario`):
   - Comprobar el badge de notificaciones en la barra superior y los bloques del **Resumen Operativo** (cobro ambiguo, incidencias, 3 aprobaciones pendientes, vencimientos).
   - En **Aprobaciones**, reasignar una solicitud a `superadmin@turbineh.com` y pulsar **«Deshacer»** en el toast para verificar la reversión inmediata (`FR-42`).
   - Aprobar la propuesta de tarifa o rectificativa confirmando en el modal explícito (`FR-42`) y comprobar el registro en **Auditoría** (`/auditoria`).
   - En **Reglas de Alerta**, pulsar **«Previsualizar impactos»** (`FR-79`) y luego **«Evaluar ahora»**.
   - Abrir `FAC-2026-000001` (`/facturacion/66000000-0000-4000-8000-000000000001`), comprobar ambos comentarios (`Operativo` y `Restringido`) y publicar uno mencionando `@lector@turbineh.com`.
3. Cerrar sesión e iniciar como **Lucía Serrano (`lector@turbineh.com`)**:
   - Abrir **«Trabajo Diario»**: comprobar que solo ve su cartera, que NO aparece la pestaña **Reglas de Alerta** ni la **Bandeja Administración**, y que ve la notificación de la `@mención` recién creada.
   - Abrir `FAC-2026-000001`: comprobar que el comentario `RESTRINGIDO` de Administración es completamente invisible (`FR-39`).
