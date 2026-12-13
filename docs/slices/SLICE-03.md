# SLICE-03 — Clientes, Datos Fiscales, Contactos y Cartera

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-03` — Clientes, Datos Fiscales, Contactos y Cartera |
| **Dependencias previas** | `SLICE-01` (infraestructura Workers/D1/R2/React/Vitest) y `SLICE-02` (autenticación `@turbineh.com`, sesiones `HttpOnly`, RBAC jerárquico, `AuthorizationServiceProxy`, `DomainEventBus` + `AuditoriaObserver`) |
| **Módulos UML cubiertos** | **Módulo 2 — Clientes y Estructura Comercial** (`Cliente`, `DatosFiscales`, `AsignacionCliente`, `ClienteContacto`, `PersonaContacto`, `EtiquetaOperativa`, `EstadoCliente`) y **Módulo 1 — Seguridad, Roles y Auditoría** (`DelegacionTemporal`, extensión de `AccessControlService` y `AuthorizationServiceProxy` con control de cartera y delegaciones vigentes) |
| **Requisitos y reglas trazados** | `FR-02`, `FR-03` *(asignación de cartera)*, `FR-04`, `FR-20` *(tests de permisos y reglas de dominio)*, `FR-31`, `FR-32`, `FR-40` *(autoguardado de fichas de cliente)*, `FR-42`, `FR-45`, `FR-46`, `FR-56`, `FR-73`, `FR-74`, `FR-75`, `FR-81`, `FR-82`, `NFR-01`, `NFR-02`, `NFR-04`, `NFR-05`, `NFR-08`, `NFR-27`, `NFR-28`, `NFR-35`, `NFR-45`, `NFR-46`, `NFR-48`, `NFR-49`, `NFR-50`, `RB-01`, `RB-04`, `RB-05`, `RB-09`, `RB-19`, `RB-28`, `RB-29`, `RB-31`, `A-05`, `A-09`, `A-10`, `Q-03` |
| **Patrones GoF en este slice** | **Proxy** *(extensión de `AuthorizationServiceProxy` para control centralizado de rol + cartera asignada + delegaciones temporales vigentes)* e integración con **Observer** (`DomainEventBus` + `AuditoriaObserver` ya existentes) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Construir el directorio vivo de empresas cliente de **InvoiceH**, su ficha diferenciada de datos comerciales y datos fiscales internacionalizables, la red de contactos N:M por empresa con consentimiento explícito de WhatsApp, la clasificación mediante etiquetas operativas desacopladas de los estados contables, la asignación de cartera y las delegaciones temporales con reversión automática. Todo acceso y mutación sobre clientes, contactos, etiquetas y delegaciones pasa obligatoriamente por `AuthorizationServiceProxy` (`NFR-45`), garantizando aislamiento estricto de cartera para `LECTOR`, concurrencia optimista (`version` → `409 Conflict`) y trazabilidad *append-only* en `registros_auditoria`.

### 2.2. Qué entra exactamente en `SLICE-03`
1. **Persistencia D1 y esquema Drizzle (migración `0004`):**
   - Tablas `clientes`, `datos_fiscales` (composición 1:1 con `clientes`), `asignaciones_clientes` (0..1 por cliente), `delegaciones_temporales`, `personas_contacto`, `clientes_contactos` (relación N:M), `etiquetas_operativas`, `clientes_etiquetas` (relación N:M) y `clientes_preferencias_usuario` (favoritos y accesos recientes por usuario).
   - Índices en D1 para paginación, búsqueda y filtros (`estado`, `sector`, `pais_comercial`, `ciudad`, `id_fiscal_normalizado`, `usuario_id`, fechas de delegación).
   - Actualización idempotente de `seeds/seed.sql` añadiendo un segundo usuario `LECTOR` (`lector2@turbineh.com`), 4 etiquetas operativas, 5 empresas cliente sintéticas (nacionales e internacionales, en distintos estados), 5 personas de contacto (incluido un contacto compartido N:M entre dos empresas) y 1 delegación histórica expirada para demostrabilidad inmediata.
2. **Ficha comercial vs. datos fiscales internacionalizables (`FR-02`, `FR-46`, `NFR-35`, `A-09`):**
   - Separación explícita en BD, API y UI entre datos comerciales (`nombre`, `sector`, `ciudad`, `provinciaEstado`, `paisComercial`, `web`, `notasComerciales`) y datos fiscales (`idFiscal`, `razonSocial`, `direccionFiscal`, `codigoPostal`, `ciudadFiscal`, `pais`, `divisa`, `condicionesPagoDias`).
   - Validación fiscal internacional flexible (sin imponer formato rígido exclusivamente español) con normalización determinista de `idFiscal` para detección fiable de duplicados.
   - Concurrencia optimista obligatoria (`version`) en `Cliente` y `PersonaContacto` con respuesta `409 Conflict` ante colisiones (`FR-74`).
3. **Detección de duplicados por `idFiscal` y fusión asistida (`FR-56`, `RB-19`, `Q-03`):**
   - Comprobación en tiempo real y en servidor por `id_fiscal_normalizado`.
   - Prohibida la fusión automática: el alta/edición con duplicado devuelve `409 Conflict` con los candidatos detectados, permitiendo al usuario reactivar una ficha histórica o confirmar explícitamente con motivo la creación de una ficha separada (auditada).
   - Flujo explícito de **fusión asistida** exclusivo para `ADMINISTRADOR` / `SUPERADMINISTRADOR` con confirmación explícita, motivo obligatorio, transferencia controlada de contactos/etiquetas, paso de la ficha origen a `INACTIVO` (sin borrado físico) y auditoría completa.
4. **Ciclo de estados del cliente y evaluación de preparación para facturar (`FR-31`, `FR-32`, `RB-04`, `RB-05`):**
   - Estados `PENDIENTE_VALIDACION`, `ACTIVO`, `BAJA_SOLICITADA`, `INACTIVO` y `BLOQUEADO` con matriz de transiciones válidas, permisos diferenciados y guardas obligatorias para activar (`DatosFiscales` completos + al menos un contacto de facturación activo).
   - Evaluador de dominio `evaluateClientBillingReadiness()` (preparado para `SLICE-04`, `SLICE-05` y `SLICE-06`) que evalúa por separado suficiencia fiscal, contacto de facturación activo, disponibilidad de email y disponibilidad de WhatsApp (teléfono válido + consentimiento registrado).
5. **Contactos N:M (`PersonaContacto` ↔ `ClienteContacto`) (`FR-45`, `RB-05`, `RB-09`, `A-10`):**
   - Una misma `PersonaContacto` puede representar a varias empresas con `rol`, `idioma`, `activo` y `consentimientoWhatsApp` independientes por empresa.
   - Sin borrado físico de contactos ni vínculos (desactivación lógica preservando trazabilidad histórica).
   - **Bloqueo estricto `RB-05`:** impide desactivar el vínculo, cambiar el rol desde `FACTURACION` o desactivar globalmente la `PersonaContacto` si dejaría a cualquier cliente en estado `ACTIVO` sin al menos un contacto de facturación activo (`422 Unprocessable Entity`).
   - **Consentimiento WhatsApp (`RB-09`, `FR-32`):** cálculo determinista de `telefonoValido` (formato internacional E.164) y exigencia de teléfono válido para registrar `consentimientoWhatsApp = true`, persistiendo `fechaConsentimiento` en UTC.
6. **Cartera (`AsignacionCliente`), Delegación Temporal (`DelegacionTemporal`) y Patrón `Proxy` (`FR-03`, `FR-73`, `NFR-04`, `NFR-45`, `RB-01`, `RB-29`):**
   - Asignación de cartera principal (`0..1` usuario por cliente) gestionada por `ADMINISTRADOR` / `SUPERADMINISTRADOR`. Al crear un cliente, un `LECTOR` queda asignado automáticamente como responsable principal del mismo.
   - Delegación temporal de toda la cartera del cedente o de un cliente específico a otro usuario activo con rango inclusivo `[fechaInicio, fechaFin]` (`BusinessDate` UTC), sin encadenamiento transitivo y con **reversión automática determinista** al superar `fechaFin`.
   - Extensión de `AccessControlService` y `AuthorizationServiceProxy` para verificar rol + cartera asignada + delegación temporal vigente en cada petición, auditando toda denegación (`AUTHZ_DENIED`).
7. **Etiquetas operativas (`FR-82`, `RB-31`):**
   - Catálogo de `EtiquetaOperativa` administrado por `ADMINISTRADOR` / `SUPERADMINISTRADOR` y asignación N:M a clientes.
   - Regla de dominio explícita que impide nombres de etiqueta que colisionen con estados contables o de cliente (`RB-31`), y diferenciación visual clara en la UI.
8. **Interfaz React + Tailwind CSS responsive (`FR-04`, `FR-40`, `FR-42`, `FR-81`, `NFR-01`, `NFR-02`, `NFR-28`, `NFR-48`, `NFR-49`):**
   - Directorio `/clientes` con paginación en servidor y filtros por texto, ubicación (país/ciudad), sector, estado, etiqueta, favoritos y recientes.
   - Formulario `/clientes/nuevo` y `/clientes/:id/editar` con autoguardado de borrador (`useFormDraft` en `localStorage`), alerta de duplicados por `idFiscal` y retención de datos ante errores.
   - Ficha de detalle `/clientes/:id` con estado, checklist de preparación para facturar, favorito con «Deshacer», etiquetas operativas con «Deshacer», asignación de cartera y gestión de contactos N:M.
   - Vista `/clientes/delegaciones`, modal de etiquetas operativas y modal de fusión asistida con confirmación explícita.

### 2.3. Qué queda explícitamente FUERA de `SLICE-03`
- **NO** implementar `CentroCoste` (corresponde a `SLICE-05`).
- **NO** implementar `DocumentoAdjunto` ni subidas/descargas en Cloudflare R2 ni `SecureDocumentProxy` (corresponde a `SLICE-06`).
- **NO** implementar `SolicitudAnonimizacion` ni el flujo de anonimización RGPD (corresponde a `SLICE-12`; únicamente se deja la columna nullable `fecha_anonimizacion` en `personas_contacto` para compatibilidad futura).
- **NO** implementar `PlanTarifario`, `TramoAnual` ni `Suscripcion` (corresponde a `SLICE-04`).
- **NO** implementar `Factura`, `Presupuesto`, `ComentarioInterno`, `IncidenciaFacturacion`, `NotificacionInterna` ni `SolicitudAprobacion` (`SLICE-05` a `SLICE-10`).
- **NO** implementar el asistente de importación CSV de clientes (`FR-70`, corresponde a `SLICE-12`).
- **NO** implementar la búsqueda global multisectorial de clientes + facturas (`FR-41`/`FR-69`, corresponde a `SLICE-11`; en este slice se implementa la búsqueda y filtrado propios del directorio de clientes `FR-04`).
- **NO** implementar Cron Triggers (`scheduled()`) para expiración de delegaciones (corresponde a `SLICE-08`; en este slice la reversión automática es 100 % determinista en tiempo de evaluación + sincronización perezosa auditada).
- **NO** modificar el comportamiento de ningún endpoint ni test de `SLICE-01` ni `SLICE-02` (salvo ampliar la lista de permisos devueltos en `GET /api/v1/auth/me` conforme a la nueva jerarquía de permisos y el seed con el cuarto usuario demo).

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0004_clients_contacts_portfolio.sql`)

> **Nota sobre numeración:** el repositorio ya contiene `0001_init_system.sql`, `0002_auth_rbac_audit.sql` y `0003_audit_no_replace.sql`, por lo que esta migración debe ser exactamente `migrations/0004_clients_contacts_portfolio.sql`.

```sql
-- Migración 0004: Módulo 2 (Clientes, Datos Fiscales, Contactos N:M, Etiquetas, Cartera)
-- y Módulo 1 (Delegaciones Temporales)

CREATE TABLE IF NOT EXISTS clientes (
  id TEXT PRIMARY KEY NOT NULL,
  nombre TEXT NOT NULL,
  sector TEXT NOT NULL,
  ciudad TEXT NOT NULL,
  provincia_estado TEXT,
  pais_comercial TEXT NOT NULL,
  web TEXT,
  notas_comerciales TEXT,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE_VALIDACION' CHECK (
    estado IN (
      'PENDIENTE_VALIDACION',
      'ACTIVO',
      'BAJA_SOLICITADA',
      'INACTIVO',
      'BLOQUEADO'
    )
  ),
  motivo_estado TEXT,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_clientes_estado ON clientes(estado);
CREATE INDEX IF NOT EXISTS idx_clientes_sector ON clientes(sector);
CREATE INDEX IF NOT EXISTS idx_clientes_ubicacion ON clientes(pais_comercial, ciudad);
CREATE INDEX IF NOT EXISTS idx_clientes_nombre ON clientes(nombre);
CREATE INDEX IF NOT EXISTS idx_clientes_updated_at ON clientes(updated_at DESC);

-- Composición 1:1 diferenciada (FR-46, NFR-35). No se impone UNIQUE sobre id_fiscal_normalizado
-- porque RB-19/Q-03 permiten advertir duplicados sin bloqueo absoluto ni fusión automática.
CREATE TABLE IF NOT EXISTS datos_fiscales (
  cliente_id TEXT PRIMARY KEY NOT NULL REFERENCES clientes(id),
  id_fiscal TEXT NOT NULL,
  id_fiscal_normalizado TEXT NOT NULL,
  razon_social TEXT NOT NULL,
  direccion_fiscal TEXT NOT NULL,
  codigo_postal TEXT,
  ciudad_fiscal TEXT NOT NULL,
  pais TEXT NOT NULL,
  divisa TEXT NOT NULL,
  condiciones_pago_dias INTEGER CHECK (
    condiciones_pago_dias IS NULL OR (condiciones_pago_dias >= 0 AND condiciones_pago_dias <= 180)
  ),
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_datos_fiscales_id_norm ON datos_fiscales(id_fiscal_normalizado);
CREATE INDEX IF NOT EXISTS idx_datos_fiscales_pais ON datos_fiscales(pais);
CREATE INDEX IF NOT EXISTS idx_datos_fiscales_divisa ON datos_fiscales(divisa);

-- Asignación principal de cartera (Cliente 1 -- 0..1 AsignacionCliente)
CREATE TABLE IF NOT EXISTS asignaciones_clientes (
  cliente_id TEXT PRIMARY KEY NOT NULL REFERENCES clientes(id),
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  asignado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  fecha_asignacion TEXT NOT NULL,
  motivo TEXT
);

CREATE INDEX IF NOT EXISTS idx_asignaciones_usuario ON asignaciones_clientes(usuario_id);

-- Delegación temporal de cartera o cliente concreto (FR-73, RB-29)
-- fecha_inicio y fecha_fin son fechas de negocio UTC (YYYY-MM-DD), rango inclusivo [fecha_inicio, fecha_fin].
CREATE TABLE IF NOT EXISTS delegaciones_temporales (
  id TEXT PRIMARY KEY NOT NULL,
  cedente_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  receptor_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  cliente_id TEXT REFERENCES clientes(id),
  fecha_inicio TEXT NOT NULL,
  fecha_fin TEXT NOT NULL,
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  motivo TEXT NOT NULL,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  finalizada_en TEXT,
  finalizada_por_usuario_id TEXT REFERENCES usuarios(id),
  motivo_finalizacion TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (cedente_usuario_id <> receptor_usuario_id),
  CHECK (fecha_fin >= fecha_inicio)
);

CREATE INDEX IF NOT EXISTS idx_delegaciones_receptor_activa
  ON delegaciones_temporales(receptor_usuario_id, activa, fecha_inicio, fecha_fin);
CREATE INDEX IF NOT EXISTS idx_delegaciones_cedente_activa
  ON delegaciones_temporales(cedente_usuario_id, activa);
CREATE INDEX IF NOT EXISTS idx_delegaciones_cliente
  ON delegaciones_temporales(cliente_id);

-- Personas de contacto reutilizables entre múltiples empresas (A-10, FR-45)
CREATE TABLE IF NOT EXISTS personas_contacto (
  id TEXT PRIMARY KEY NOT NULL,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  telefono TEXT,
  telefono_valido INTEGER NOT NULL DEFAULT 0 CHECK (telefono_valido IN (0, 1)),
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  fecha_anonimizacion TEXT,
  creado_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_personas_contacto_activo ON personas_contacto(activo);
CREATE INDEX IF NOT EXISTS idx_personas_contacto_nombre ON personas_contacto(nombre);

-- Vínculo N:M Cliente <-> PersonaContacto con rol, idioma y consentimiento por empresa (FR-45, RB-09)
CREATE TABLE IF NOT EXISTS clientes_contactos (
  id TEXT PRIMARY KEY NOT NULL,
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  persona_contacto_id TEXT NOT NULL REFERENCES personas_contacto(id),
  rol TEXT NOT NULL CHECK (
    rol IN ('FACTURACION', 'ADMINISTRACION', 'COMERCIAL', 'TECNICO', 'OTRO')
  ),
  idioma TEXT NOT NULL DEFAULT 'es' CHECK (
    idioma IN ('es', 'en', 'fr', 'de', 'pt', 'it')
  ),
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  consentimiento_whatsapp INTEGER NOT NULL DEFAULT 0 CHECK (consentimiento_whatsapp IN (0, 1)),
  fecha_consentimiento TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (cliente_id, persona_contacto_id)
);

CREATE INDEX IF NOT EXISTS idx_clientes_contactos_cliente
  ON clientes_contactos(cliente_id, activo, rol);
CREATE INDEX IF NOT EXISTS idx_clientes_contactos_persona
  ON clientes_contactos(persona_contacto_id, activo);

-- Etiquetas operativas independientes de estados contables (FR-82, RB-31)
CREATE TABLE IF NOT EXISTS etiquetas_operativas (
  id TEXT PRIMARY KEY NOT NULL,
  nombre TEXT NOT NULL,
  nombre_normalizado TEXT NOT NULL UNIQUE,
  descripcion TEXT,
  color TEXT NOT NULL DEFAULT 'slate' CHECK (
    color IN ('slate', 'blue', 'emerald', 'amber', 'rose', 'violet', 'cyan')
  ),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clientes_etiquetas (
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  etiqueta_id TEXT NOT NULL REFERENCES etiquetas_operativas(id),
  asignada_por_usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (cliente_id, etiqueta_id)
);

CREATE INDEX IF NOT EXISTS idx_clientes_etiquetas_etiqueta ON clientes_etiquetas(etiqueta_id);

-- Preferencias por usuario sobre clientes: favoritos y accesos recientes (FR-04).
-- Se mantiene separada de `clientes` para que marcar favorito o consultar un cliente
-- sea personal por usuario y no incremente `clientes.version` (evitando falsos 409 Conflict).
CREATE TABLE IF NOT EXISTS clientes_preferencias_usuario (
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  cliente_id TEXT NOT NULL REFERENCES clientes(id),
  favorito INTEGER NOT NULL DEFAULT 0 CHECK (favorito IN (0, 1)),
  ultimo_acceso_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (usuario_id, cliente_id)
);

CREATE INDEX IF NOT EXISTS idx_clientes_pref_favorito
  ON clientes_preferencias_usuario(usuario_id, favorito);
CREATE INDEX IF NOT EXISTS idx_clientes_pref_reciente
  ON clientes_preferencias_usuario(usuario_id, ultimo_acceso_at DESC);
```

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/clients.ts` y exportación en `index.ts`)
Crear `src/infrastructure/db/schema/clients.ts` reflejando exactamente las 9 tablas, columnas, `enum`s, claves foráneas e índices de `0004_clients_contacts_portfolio.sql`, y re-exportar desde `src/infrastructure/db/schema/index.ts` (`export * from './clients';`).

Constantes tipadas exportadas desde `src/infrastructure/db/schema/clients.ts`:
- `ESTADO_CLIENTE_VALUES = ['PENDIENTE_VALIDACION', 'ACTIVO', 'BAJA_SOLICITADA', 'INACTIVO', 'BLOQUEADO'] as const`
- `ROL_CONTACTO_VALUES = ['FACTURACION', 'ADMINISTRACION', 'COMERCIAL', 'TECNICO', 'OTRO'] as const`
- `IDIOMA_CONTACTO_VALUES = ['es', 'en', 'fr', 'de', 'pt', 'it'] as const`
- `COLOR_ETIQUETA_VALUES = ['slate', 'blue', 'emerald', 'amber', 'rose', 'violet', 'cyan'] as const`
- Tipos inferidos (`ClienteRow`, `DatosFiscalesRow`, `AsignacionClienteRow`, `DelegacionTemporalRow`, `PersonaContactoRow`, `ClienteContactoRow`, `EtiquetaOperativaRow`, `ClienteEtiquetaRow`, `ClientePreferenciaUsuarioRow` y sus correspondientes `New*Row`).

### 3.3. Almacenamiento R2
No aplica en `SLICE-03`. No se crea ni modifica ningún objeto en R2 (los adjuntos de clientes se introducen en `SLICE-06` con `SecureDocumentProxy`).

### 3.4. Datos sintéticos de seed (`seeds/seed.sql`)
Actualizar `seeds/seed.sql` de forma **100 % idempotente** (`INSERT OR IGNORE` / `INSERT OR REPLACE`, sin datos personales reales `NFR-27`):
1. Actualizar `system_meta.schema_version` a `'0004'`.
2. Añadir un cuarto usuario demo (`LECTOR`) con la misma contraseña de demostración `TurbineH!2026` (hash PBKDF2-SHA256 real con 100.000 iteraciones y sal propia distinta):
   - `id`: `'00000000-0000-4000-8000-000000000004'`
   - `nombre`: `'Javier Ortega'`
   - `email`: `'lector2@turbineh.com'`
   - `rol`: `'LECTOR'`
3. Insertar **4 etiquetas operativas** sintéticas:
   - `10000000-0000-4000-8000-000000000001`: `VIP` (`amber`, «Cuenta estratégica de seguimiento prioritario»)
   - `10000000-0000-4000-8000-000000000002`: `Internacional` (`blue`, «Cliente con facturación internacional o multidivisa»)
   - `10000000-0000-4000-8000-000000000003`: `Grupo empresarial` (`violet`, «Pertenece a un grupo con contactos compartidos»)
   - `10000000-0000-4000-8000-000000000004`: `Atención preferente` (`emerald`, «Seguimiento operativo prioritario»)
4. Insertar **5 clientes sintéticos + sus `datos_fiscales` + `asignaciones_clientes`** cubriendo todos los escenarios de demostración:
   - `20000000-0000-4000-8000-000000000001` — **Norte Solar Energía S.L.** (`sector: 'Energía'`, `ciudad: 'Málaga'`, `paisComercial: 'ES'`, `estado: 'ACTIVO'`, `idFiscal: 'B-29000101'`, `idFiscalNormalizado: 'B29000101'`, `pais: 'ES'`, `divisa: 'EUR'`, `condicionesPagoDias: 30`), asignado a **Lucía Serrano** (`...0003`), etiquetas `VIP` + `Grupo empresarial`, marcado como favorito para Lucía.
   - `20000000-0000-4000-8000-000000000002` — **Alba Logística Iberia S.A.** (`sector: 'Logística'`, `ciudad: 'Madrid'`, `paisComercial: 'ES'`, `estado: 'ACTIVO'`, `idFiscal: 'A-28000202'`, `idFiscalNormalizado: 'A28000202'`, `pais: 'ES'`, `divisa: 'EUR'`, `condicionesPagoDias: 15`), asignado a **Lucía Serrano** (`...0003`), con **un único contacto de facturación activo** (escenario listo para demostrar el bloqueo `RB-05`).
   - `20000000-0000-4000-8000-000000000003` — **Helvetia Cloud Systems AG** (`sector: 'Tecnología'`, `ciudad: 'Zúrich'`, `paisComercial: 'CH'`, `estado: 'ACTIVO'`, `idFiscal: 'CHE-100.200.300'`, `idFiscalNormalizado: 'CHE100200300'`, `pais: 'CH'`, `divisa: 'CHF'`, `condicionesPagoDias: 45`), asignado a **Javier Ortega** (`...0004`), etiquetas `Internacional` + `Grupo empresarial` (escenario de aislamiento de cartera para Lucía y cliente objetivo de delegación temporal).
   - `20000000-0000-4000-8000-000000000004` — **Atlantic BioLabs Ltd.** (`sector: 'Biotecnología'`, `ciudad: 'Londres'`, `paisComercial: 'GB'`, `estado: 'PENDIENTE_VALIDACION'`, `idFiscal: 'GB-99000404'`, `idFiscalNormalizado: 'GB99000404'`, `pais: 'GB'`, `divisa: 'GBP'`, `condicionesPagoDias: NULL`), asignado a **Carlos Mendoza** (`...0002`), etiqueta `Internacional`, **sin contactos vinculados** (escenario listo para demostrar la guarda de activación `FR-32`/`RB-04`).
   - `20000000-0000-4000-8000-000000000005` — **Viento Sur Renovables S.L.** (`sector: 'Energía'`, `ciudad: 'Sevilla'`, `paisComercial: 'ES'`, `estado: 'INACTIVO'`, `motivoEstado: 'Baja comercial cerrada en ejercicio anterior'`, `idFiscal: 'B-41000505'`, `idFiscalNormalizado: 'B41000505'`, `pais: 'ES'`, `divisa: 'EUR'`), sin asignación (escenario listo para demostrar detección de duplicados y reactivación de ficha histórica `FR-56`/`RB-19`).
5. Insertar **5 `personas_contacto` sintéticas + 6 vínculos `clientes_contactos`**:
   - `30000000-0000-4000-8000-000000000001` — **Marta Roldán** (`marta.roldan@nortesolar.example`, `+34600111201`, `telefono_valido: 1`): vinculada a **Norte Solar Energía S.L.** (`FACTURACION`, `es`, `consentimiento_whatsapp: 1`) **Y** a **Helvetia Cloud Systems AG** (`ADMINISTRACION`, `en`, `consentimiento_whatsapp: 0`) — demuestra relación N:M (`FR-45`, `A-10`).
   - `30000000-0000-4000-8000-000000000002` — **Diego Morales** (`diego.morales@nortesolar.example`, `+34600111202`, `telefono_valido: 1`): vinculado a **Norte Solar Energía S.L.** (`FACTURACION`, `es`, `consentimiento_whatsapp: 0`).
   - `30000000-0000-4000-8000-000000000003` — **Sofía Delgado** (`sofia.delgado@albalogistica.example`, `+34600111203`, `telefono_valido: 1`): único contacto de facturación activo de **Alba Logística Iberia S.A.** (`FACTURACION`, `es`, `consentimiento_whatsapp: 1`).
   - `30000000-0000-4000-8000-000000000004` — **Lukas Weber** (`lukas.weber@helvetiacloud.example`, `+41445001204`, `telefono_valido: 1`): vinculado a **Helvetia Cloud Systems AG** (`FACTURACION`, `de`, `consentimiento_whatsapp: 1`).
   - `30000000-0000-4000-8000-000000000005` — **Clara Fuentes** (`clara.fuentes@vientosur.example`, `NULL`, `telefono_valido: 0`): vinculada a **Viento Sur Renovables S.L.** (`FACTURACION`, `es`, `activo: 1`, `consentimiento_whatsapp: 0`).
6. Insertar **1 `delegacion_temporal` histórica ya expirada** (`40000000-0000-4000-8000-000000000001`): Javier Ortega → Lucía Serrano sobre `Helvetia Cloud Systems AG`, `fecha_inicio: '2026-11-01'`, `fecha_fin: '2026-11-15'`, `activa: 0`, `motivo: 'Cobertura de vacaciones de noviembre'`, `motivo_finalizacion: 'Expiración automática por fin de periodo'`.

---

## 4. Contratos REST (Hono) y validación (Zod)

Todas las rutas requieren cookie de sesión válida (`authSession` aplicado ruta por ruta, nunca con `*`, siguiendo la convención de `SLICE-02` para que métodos no soportados respondan `404`). Ninguna ruta accede directamente a los servicios reales ni repositorios: **todas invocan `AuthorizationServiceProxy`**.

### 4.1. Tabla de endpoints (`/api/v1/*`)

#### A. Clientes (`/api/v1/clients`)

| Método | Ruta | Permiso requerido | Alcance de cartera / delegación | Códigos HTTP |
|---|---|---|---|---|
| `GET` | `/api/v1/clients` | `clients.read` | `LECTOR`: solo cartera asignada + delegaciones vigentes. `ADMIN`/`SUPERADMIN`: todos (`clients.read_all`). | `200`, `400`, `401` |
| `GET` | `/api/v1/clients/duplicates` | `clients.create` | Comprueba duplicados por `idFiscal` en todo el sistema devolviendo **solo metadatos mínimos seguros** (`id`, `nombre`, `razonSocial`, `idFiscal`, `pais`, `estado`, `enTuCartera`). | `200`, `400`, `401` |
| `POST` | `/api/v1/clients` | `clients.create` | `LECTOR`: autoasigna el cliente a sí mismo (rechaza `403` si especifica `asignadoAUsuarioId` de tercero). `ADMIN`/`SUPERADMIN`: puede indicar `asignadoAUsuarioId` o dejarlo `null`. | `201`, `400`, `401`, `403`, `409`, `422` |
| `POST` | `/api/v1/clients/merge` | `clients.merge` | Solo `ADMIN`/`SUPERADMIN`. Fusión asistida manual con confirmación explícita y `version` de ambos clientes (`RB-19`, `Q-03`). | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `GET` | `/api/v1/clients/:id` | `clients.read` | Cartera o delegación vigente (o `clients.read_all`). Registra `ultimo_acceso_at` del actor para el filtro «Recientes». | `200`, `401`, `403`, `404` |
| `PATCH` | `/api/v1/clients/:id` | `clients.update` | Cartera o delegación vigente (o `clients.update_all`). Requiere `version` (`409` en colisión). | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/clients/:id/state` | `clients.update` (+ `clients.update_all` en transiciones admin) | Cartera o delegación vigente para `PENDIENTE_VALIDACION → ACTIVO`, `ACTIVO ↔ BAJA_SOLICITADA`; `clients.update_all` para `BLOQUEADO`, `INACTIVO` y reactivaciones desde `INACTIVO`/`BLOQUEADO`. Requiere `version`. | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `PUT` | `/api/v1/clients/:id/assignment` | `clients.assign` | Solo `ADMIN`/`SUPERADMIN`. Asigna o desasigna (`usuarioId: null`) la cartera principal del cliente. Requiere `version`. | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `PUT` | `/api/v1/clients/:id/favorite` | `clients.read` | Cartera o delegación vigente (o `clients.read_all`). Actualiza `favorito` del actor sin modificar `clientes.version`. | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/api/v1/clients/:id/tags/:tagId` | `clients.tags.assign` | Cartera o delegación vigente (o `clients.update_all`). Idempotente si ya está asignada. | `200`, `401`, `403`, `404` |
| `DELETE` | `/api/v1/clients/:id/tags/:tagId` | `clients.tags.assign` | Cartera o delegación vigente (o `clients.update_all`). | `200`, `401`, `403`, `404` |

#### B. Contactos N:M (`/api/v1/contacts` y `/api/v1/clients/:clientId/contacts`)

| Método | Ruta | Permiso requerido | Alcance de cartera / delegación | Códigos HTTP |
|---|---|---|---|---|
| `GET` | `/api/v1/contacts` | `clients.read` | `ADMIN`/`SUPERADMIN`: todos. `LECTOR`: contactos vinculados a clientes de su cartera/delegaciones vigentes o creados por él mismo. | `200`, `400`, `401` |
| `POST` | `/api/v1/contacts` | `clients.contacts.manage` | Crea una `PersonaContacto`. `409` si el email ya existe (devolviendo `{ existingContactId, nombre, email }` para reutilización N:M sin filtrar empresas ajenas). | `201`, `400`, `401`, `403`, `409` |
| `PATCH` | `/api/v1/contacts/:contactId` | `clients.contacts.manage` | `ADMIN`/`SUPERADMIN`: cualquiera. `LECTOR`: solo si el contacto NO está vinculado a clientes fuera de su cartera/delegación (`403` si es compartido con otra cartera). Requiere `version`. | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/contacts/:contactId/deactivate` | `clients.contacts.manage` | Misma regla de cartera que `PATCH`. Valida **`RB-05`** sobre todos los clientes `ACTIVO` vinculados (`422` si dejaría alguno sin contacto de facturación activo). Requiere `version` y `motivo`. | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/contacts/:contactId/reactivate` | `clients.contacts.manage` | Misma regla de cartera que `PATCH`. Requiere `version` y `motivo`. | `200`, `400`, `401`, `403`, `404`, `409` |
| `POST` | `/api/v1/clients/:clientId/contacts` | `clients.contacts.manage` | Cartera o delegación vigente del `clientId` (o `clients.update_all`). Vincula una `PersonaContacto` existente (`personaContactoId`) o crea una nueva y la vincula atómicamente. | `201`, `400`, `401`, `403`, `404`, `409`, `422` |
| `PATCH` | `/api/v1/clients/:clientId/contacts/:linkId` | `clients.contacts.manage` | Cartera o delegación vigente del `clientId`. Actualiza `rol`, `idioma`, `activo`, `consentimientoWhatsApp`. Valida `RB-05` y `RB-09` (`422`). | `200`, `400`, `401`, `403`, `404`, `422` |
| `DELETE` | `/api/v1/clients/:clientId/contacts/:linkId` | `clients.contacts.manage` | Cartera o delegación vigente del `clientId`. **Desactiva lógicamente** el vínculo (`activo = 0`, sin borrado físico `A-10`). Valida `RB-05` (`422`). | `200`, `401`, `403`, `404`, `422` |

#### C. Etiquetas Operativas (`/api/v1/tags`)

| Método | Ruta | Permiso requerido | Alcance | Códigos HTTP |
|---|---|---|---|---|
| `GET` | `/api/v1/tags` | `clients.tags.read` | Todos los roles autenticados. Devuelve catálogo ordenado alfabéticamente con contador de clientes visibles. | `200`, `401` |
| `POST` | `/api/v1/tags` | `clients.tags.manage` | Solo `ADMIN`/`SUPERADMIN`. Valida `RB-31` (`422`) y unicidad (`409`). | `201`, `400`, `401`, `403`, `409`, `422` |
| `PATCH` | `/api/v1/tags/:tagId` | `clients.tags.manage` | Solo `ADMIN`/`SUPERADMIN`. Valida `RB-31` (`422`) y unicidad (`409`). | `200`, `400`, `401`, `403`, `404`, `409`, `422` |
| `DELETE` | `/api/v1/tags/:tagId` | `clients.tags.manage` | Solo `ADMIN`/`SUPERADMIN`. Elimina la etiqueta y sus vínculos en `clientes_etiquetas` (nunca toca estados). | `200`, `401`, `403`, `404` |

#### D. Delegaciones Temporales (`/api/v1/delegations`)

| Método | Ruta | Permiso requerido | Alcance | Códigos HTTP |
|---|---|---|---|---|
| `GET` | `/api/v1/delegations` | `delegations.read_own` | `LECTOR`: delegaciones donde es cedente o receptor. `ADMIN`/`SUPERADMIN` (`delegations.manage_all`): todas. Sincroniza perezosamente delegaciones expiradas antes de responder. | `200`, `400`, `401` |
| `GET` | `/api/v1/delegations/candidates` | `delegations.create_own` | Devuelve lista mínima `{ id, nombre, email, rol }` de usuarios con `estadoCuenta === 'ACTIVA'` para selectores de delegación y asignación (sin exponer datos sensibles de gestión de usuarios). | `200`, `401` |
| `POST` | `/api/v1/delegations` | `delegations.create_own` | `LECTOR`: solo con `cedenteUsuarioId === actor.id` (`403` si intenta delegar por otro). `ADMIN`/`SUPERADMIN` (`delegations.manage_all`): cualquier cedente activo. | `201`, `400`, `401`, `403`, `404`, `409`, `422` |
| `POST` | `/api/v1/delegations/:id/revoke` | `delegations.revoke_own` | `LECTOR`: solo si `cedenteUsuarioId === actor.id`. `ADMIN`/`SUPERADMIN`: cualquiera. Requiere `motivo`. | `200`, `400`, `401`, `403`, `404`, `422` |

### 4.2. Esquemas Zod compartidos (`src/shared/schemas/`)

Crear 4 archivos de esquemas compartidos cliente/servidor con mensajes de error en español en lenguaje de negocio (`NFR-49`):

1. **`src/shared/schemas/clients.ts`:**
   - `EstadoClienteSchema`: `z.enum(['PENDIENTE_VALIDACION', 'ACTIVO', 'BAJA_SOLICITADA', 'INACTIVO', 'BLOQUEADO'])`.
   - `CountryCodeSchema`: `z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Indique un código de país ISO de 2 letras (p. ej. ES, FR, US, CH).')`.
   - `CurrencyCodeSchema`: `z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Indique una divisa ISO de 3 letras (p. ej. EUR, USD, GBP, CHF).')`.
   - `FiscalIdSchema`: `z.string().trim().min(3, 'El identificador fiscal debe tener al menos 3 caracteres.').max(40, 'El identificador fiscal no puede superar 40 caracteres.').regex(/^[A-Za-z0-9\s./-]+$/, 'El identificador fiscal solo puede contener letras, números, espacios, puntos, guiones o barras.')`.
   - `DatosComercialesInputSchema`: `nombre` (2..150), `sector` (2..100), `ciudad` (2..100), `provinciaEstado` (opcional/nullable, max 100), `paisComercial` (`CountryCodeSchema`), `web` (opcional/nullable, URL `http://` o `https://`, max 250), `notasComerciales` (opcional/nullable, max 1000).
   - `DatosFiscalesInputSchema`: `idFiscal` (`FiscalIdSchema`), `razonSocial` (2..200), `direccionFiscal` (5..300), `codigoPostal` (opcional/nullable, max 20), `ciudadFiscal` (2..100), `pais` (`CountryCodeSchema`), `divisa` (`CurrencyCodeSchema`), `condicionesPagoDias` (`z.number().int().min(0).max(180).nullable().optional()`).
   - `CreateClientRequestSchema`: `{ comercial: DatosComercialesInputSchema, fiscal: DatosFiscalesInputSchema, asignadoAUsuarioId?: string | null, etiquetaIds?: string[], confirmarDuplicado?: boolean, motivoDuplicado?: string }` — con `.refine`: si `confirmarDuplicado === true`, exigir `motivoDuplicado` de al menos 5 caracteres.
   - `UpdateClientRequestSchema`: `{ comercial?: DatosComercialesInputSchema.partial(), fiscal?: DatosFiscalesInputSchema.partial(), version: positive int, confirmarDuplicado?: boolean, motivoDuplicado?: string }` — con `.refine`: debe incluir al menos un campo en `comercial` o `fiscal`.
   - `ChangeClientStateRequestSchema`: `{ estado: EstadoClienteSchema, motivo?: string (max 300), version: positive int }`.
   - `AssignClientRequestSchema`: `{ usuarioId: z.string().uuid().nullable(), motivo: string (5..300), version: positive int }`.
   - `SetFavoriteRequestSchema`: `{ favorito: z.boolean() }`.
   - `MergeClientsRequestSchema`: `{ sourceClientId: uuid, targetClientId: uuid, sourceVersion: positive int, targetVersion: positive int, motivo: string (10..400), confirmarFusion: z.literal(true, { error: 'Debe confirmar explícitamente la fusión asistida.' }), transferirContactos: z.boolean().default(true), transferirEtiquetas: z.boolean().default(true) }` — con `.refine(v => v.sourceClientId !== v.targetClientId)`.
   - `ClientsListQuerySchema`: extiende `PaginationQuerySchema` con `search`, `pais`, `ciudad`, `sector`, `estado`, `etiquetaId`, `favoritos` (`'true' | 'false'` → boolean), `recientes` (`'true' | 'false'` → boolean), `asignadoAUsuarioId`, `sortBy` (`'nombre' | 'updatedAt' | 'createdAt' | 'ultimoAcceso'`), `sortDir` (`'asc' | 'desc'`).
   - `DuplicatesQuerySchema`: `{ idFiscal: z.string().trim().min(2).max(40), excludeClientId?: uuid }`.
   - DTOs de respuesta: `ClientSummarySchema`, `ClientDetailSchema` (incluye `comercial`, `fiscal`, `estado`, `motivoEstado`, `asignacion`, `accesoVia` (`'CARTERA' | 'DELEGACION' | 'GLOBAL'`), `etiquetas`, `contactos`, `favorito`, `ultimoAccesoAt`, `billingReadiness`, `version`, `createdAt`, `updatedAt`), `DuplicateMatchSchema`, `ClientMergeResultSchema`.

2. **`src/shared/schemas/contacts.ts`:**
   - `RolContactoSchema`: `z.enum(['FACTURACION', 'ADMINISTRACION', 'COMERCIAL', 'TECNICO', 'OTRO'])`.
   - `IdiomaContactoSchema`: `z.enum(['es', 'en', 'fr', 'de', 'pt', 'it'])`.
   - `ContactEmailSchema`: `z.string().trim().toLowerCase().email('Indique un correo electrónico válido.').max(160)` *(los contactos externos de clientes pueden usar cualquier dominio, no `@turbineh.com`)*.
   - `ContactPhoneSchema`: `z.string().trim().max(30).nullable().optional()` (se acepta cadena libre o vacía, pero `evaluatePhoneValidity` marca `telefonoValido = true` únicamente para formato internacional E.164 normalizado `/^\+[1-9]\d{6,14}$/`).
   - `CreateContactRequestSchema`, `UpdateContactRequestSchema` (con `version`), `ContactStatusChangeRequestSchema` (`motivo` 5..300 + `version`), `ContactsListQuerySchema`.
   - `LinkClientContactRequestSchema`: unión discriminada por `mode`:
     - `{ mode: 'existing', personaContactoId: uuid, rol, idioma, consentimientoWhatsApp: boolean }`
     - `{ mode: 'new', nombre, email, telefono?, rol, idioma, consentimientoWhatsApp: boolean }`
   - `UpdateClientContactRequestSchema`: `{ rol?, idioma?, activo?, consentimientoWhatsApp? }` (al menos un campo presente).

3. **`src/shared/schemas/tags.ts`:**
   - `ColorEtiquetaSchema`, `CreateTagRequestSchema` (`nombre` 2..40, `descripcion` max 200 opcional, `color`), `UpdateTagRequestSchema`, `TagPublicSchema`.

4. **`src/shared/schemas/delegations.ts`:**
   - `BusinessDateSchema`: valida `YYYY-MM-DD` existente en calendario gregoriano usando `parseBusinessDate()` de `src/shared/datetime.ts`.
   - `EstadoDelegacionSchema`: `z.enum(['PROGRAMADA', 'VIGENTE', 'EXPIRADA', 'REVOCADA'])`.
   - `CreateDelegationRequestSchema`: `{ cedenteUsuarioId: uuid, receptorUsuarioId: uuid, clienteId?: uuid | null, fechaInicio: BusinessDateSchema, fechaFin: BusinessDateSchema, motivo: string (5..300) }` — con `.refine(v => v.cedenteUsuarioId !== v.receptorUsuarioId)` y `.refine(v => v.fechaFin >= v.fechaInicio)`.
   - `RevokeDelegationRequestSchema`: `{ motivo: string (5..300) }`.
   - `DelegationsListQuerySchema`: extiende `PaginationQuerySchema` con `estadoEfectivo`, `cedenteUsuarioId`, `receptorUsuarioId`, `clienteId`.
   - `DelegationPublicSchema` y `DelegationCandidateSchema`.

### 4.3. Códigos de respuesta y detalles estructurados en errores
- **`409 Conflict` (concurrencia optimista `FR-74`):** `{ error: { code: 'CONFLICT', message: 'La ficha fue modificada por otro usuario. Recargue los datos antes de guardar.', requestId, details: { conflictType: 'VERSION_MISMATCH', currentVersion } } }`.
- **`409 Conflict` (duplicado fiscal `FR-56`/`RB-19`):** `{ error: { code: 'CONFLICT', message: 'Ya existe al menos un cliente con el mismo identificador fiscal. Revise las coincidencias antes de continuar.', requestId, details: { conflictType: 'DUPLICATE_FISCAL_ID', duplicateDetected: true, matches: [...] } } }`.
- **`409 Conflict` (email de contacto existente en `POST /contacts`):** `{ error: { code: 'CONFLICT', message: 'Ya existe una persona de contacto con ese correo electrónico. Puede vincularla directamente a este cliente.', requestId, details: { conflictType: 'DUPLICATE_CONTACT_EMAIL', existingContact: { id, nombre, email, activo } } } }`.
- **`422 Unprocessable Entity` (`RB-05` único contacto de facturación):** `{ error: { code: 'UNPROCESSABLE_ENTITY', message: 'No se puede eliminar ni desactivar el único contacto de facturación activo de un cliente en estado ACTIVO.', requestId, details: { rule: 'RB-05', affectedClientIds } } }`.
- **`422 Unprocessable Entity` (`RB-09` consentimiento WhatsApp sin teléfono válido):** `{ error: { code: 'UNPROCESSABLE_ENTITY', message: 'Para registrar el consentimiento de WhatsApp el contacto debe disponer de un teléfono válido en formato internacional (p. ej. +34600111222).', requestId, details: { rule: 'RB-09' } } }`.
- **`422 Unprocessable Entity` (`RB-31` nombre de etiqueta reservado):** `{ error: { code: 'UNPROCESSABLE_ENTITY', message: 'El nombre de la etiqueta operativa no puede coincidir con un estado contable o de cliente.', requestId, details: { rule: 'RB-31' } } }`.
- **`403 Forbidden` (fuera de cartera/delegación):** auditado automáticamente como `AUTHZ_DENIED` con `permisoRequerido`, `operacion` y `entidadId`.

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Estructura de archivos exactos a crear y modificar

| Capa | Archivo | Responsabilidad |
|---|---|---|
| **Dominio (Seguridad)** | `src/domain/security/roles.ts` *(modificar)* | Añadir permisos del Módulo 2 y delegaciones respetando herencia inclusiva `Lector < Administrador < Superadministrador`. |
| **Dominio (Seguridad)** | `src/domain/security/access-control.ts` *(modificar)* | Añadir `ClientAccessContext`, `canAccessClient()` y `canAccessDelegation()` manteniendo intacta la firma de `can()`. |
| **Dominio (Seguridad)** | `src/domain/security/audit-actions.ts` *(modificar)* | Añadir entidades y acciones auditables de clientes, contactos, cartera, etiquetas y delegaciones. |
| **Dominio (Clientes)** | `src/domain/clients/fiscal-validation.ts` *(crear)* | Normalización internacional de `idFiscal`, validación de suficiencia fiscal (`isFiscalDataComplete`) y validación/normalización de teléfono E.164 (`normalizePhone`, `isValidInternationalPhone`). |
| **Dominio (Clientes)** | `src/domain/clients/client-state.ts` *(crear)* | Matriz de transiciones de `EstadoCliente`, permisos requeridos por transición, `evaluateClientBillingReadiness()` y helpers `canEmitBillingForClientState()` / `canCollectPendingDebtInState()`. |
| **Dominio (Clientes)** | `src/domain/clients/contact-rules.ts` *(crear)* | Reglas puras de `RB-05` (`assertBillingContactInvariant`), `RB-09` (`assertWhatsAppConsentAllowed`), y regla de contacto compartido entre carteras. |
| **Dominio (Clientes)** | `src/domain/clients/tag-rules.ts` *(crear)* | Normalización de etiquetas y validación estricta `RB-31` contra estados contables/cliente reservados. |
| **Dominio (Clientes)** | `src/domain/clients/delegation-rules.ts` *(crear)* | `computeDelegationStatus()`, `isDelegationEffectiveOn()`, validación de rango/duración máxima (365 días), anti-auto-delegación y detección de solapamiento de fechas. |
| **Aplicación (Seguridad)** | `src/application/security/authorization-proxy.ts` *(modificar)* | Extender **`AuthorizationServiceProxy`** (Patrón **Proxy**) con control de cartera asignada, delegaciones vigentes y anti-fuga de contactos compartidos; auditar cada `403` vía `DomainEventBus`. |
| **Aplicación (Clientes)** | `src/application/clients/ports.ts` *(crear)* | Interfaces de repositorios (`IClientRepository`, `IContactRepository`, `ITagRepository`, `IDelegationRepository`, `IClientPortfolioResolver`) y tipos de entrada/salida. |
| **Aplicación (Clientes)** | `src/application/clients/client-service.ts` *(crear)* | `IClientManagementService` + `ClientManagementService` (alta, detalle, listado paginado, duplicados, edición con versión, cambio de estado, asignación, favorito, etiquetas en cliente, fusión asistida). |
| **Aplicación (Clientes)** | `src/application/clients/contact-service.ts` *(crear)* | `IContactManagementService` + `ContactManagementService` (CRUD lógico de `PersonaContacto` y vínculos N:M `ClienteContacto` con validación `RB-05` y `RB-09`). |
| **Aplicación (Clientes)** | `src/application/clients/tag-service.ts` *(crear)* | `ITagManagementService` + `TagManagementService` (gestión del catálogo de etiquetas con `RB-31`). |
| **Aplicación (Clientes)** | `src/application/clients/delegation-service.ts` *(crear)* | `IDelegationManagementService` + `DelegationManagementService` (alta, listado con sincronización perezosa de expiraciones, candidatos y revocación). |
| **Infraestructura (DB)** | `src/infrastructure/db/schema/clients.ts` *(crear)* y `schema/index.ts` *(modificar)* | Esquema Drizzle del Módulo 2 y delegaciones. |
| **Infraestructura (DB)** | `src/infrastructure/db/repositories/client-repository.ts` *(crear)* | Consultas D1 parametrizadas, filtro SQL de cartera/delegación vigente, concurrencia optimista atómica vía `db.batch()`, detección de duplicados y fusión asistida atómica. |
| **Infraestructura (DB)** | `src/infrastructure/db/repositories/contact-repository.ts` *(crear)* | Consultas D1 para `personas_contacto` y `clientes_contactos` (conteo de contactos de facturación activos por cliente, vínculos visibles por cartera). |
| **Infraestructura (DB)** | `src/infrastructure/db/repositories/tag-repository.ts` *(crear)* | Consultas D1 para `etiquetas_operativas` y `clientes_etiquetas`. |
| **Infraestructura (DB)** | `src/infrastructure/db/repositories/delegation-repository.ts` *(crear)* | Consultas D1 para `delegaciones_temporales`, resolución de delegación vigente (no transitiva) y expiración atómica de vencidas. |
| **Worker** | `src/worker/composition.ts` *(modificar)* | Conectar repositorios y servicios del Módulo 2 y delegaciones dentro de `AuthorizationServiceProxy` en el contenedor de dependencias. |
| **Worker** | `src/worker/routes/clients.ts`, `contacts.ts`, `tags.ts`, `delegations.ts` *(crear)* y `src/worker/app.ts` *(modificar)* | Montar `/api/v1/clients`, `/api/v1/contacts`, `/api/v1/tags` y `/api/v1/delegations`. |

### 5.2. Patrón GoF: `Proxy` ampliado con cartera y delegaciones (`AuthorizationServiceProxy`)

`AuthorizationServiceProxy` (`src/application/security/authorization-proxy.ts`) mantiene compatibilidad 100 % hacia atrás con `SLICE-02` (los nuevos servicios y `portfolioResolver` se añaden en `AuthorizationProxyDeps` como opcionales para no romper los tests unitarios existentes de `SLICE-02`, y en `composition.ts` se inyectan siempre todos).

Flujo exacto en el Proxy ante cualquier operación sobre un cliente concreto (`clienteId`):
1. Verifica el permiso de rol base en `AccessControlService.can(actor, permiso)`. Si falla → emite `AUTHZ_DENIED` y lanza `ForbiddenError (403)` sin tocar el servicio real.
2. Si el actor tiene permiso global (`clients.read_all` para lectura o `clients.update_all` para escritura) → delega directamente al servicio real.
3. En caso contrario (`LECTOR`):
   - Consulta `portfolioResolver.resolveClientAccess(actor.id, clienteId, todayBusinessDate)`:
     - Si el cliente no existe → lanza `NotFoundError (404)` *(sin emitir `AUTHZ_DENIED`)*.
     - Si `assignedUserId === actor.id` → acceso concedido (`via: 'PORTFOLIO_ASSIGNMENT'`).
     - Si existe al menos una `DelegacionTemporal` con `activa = 1`, `receptor_usuario_id = actor.id`, `cedente_usuario_id = assignedUserId` *(exactamente 1 salto, jamás transitivo)*, `(delegacion.cliente_id IS NULL OR delegacion.cliente_id = clienteId)`, `fecha_inicio <= today <= fecha_fin` y el cedente no ha perdido la titularidad → acceso concedido (`via: 'TEMPORARY_DELEGATION'`).
     - En otro caso → emite `AUTHZ_DENIED` con `{ permisoRequerido, operacion, clienteId }` en `DomainEventBus` y lanza `ForbiddenError (403)` **sin invocar al servicio real**.
4. Para listados (`listClients`, `listContacts`, `listDelegations`):
   - El Proxy calcula el `AccessScopeFilter` obligatorio para el actor (para `ADMIN`/`SUPERADMIN`: `{ mode: 'ALL' }`; para `LECTOR`: `{ mode: 'SCOPED', userId: actor.id, effectiveDate: todayBusinessDate }`) y lo inyecta en la llamada al servicio real. Así ninguna consulta SQL puede olvidar el filtro de cartera (`NFR-45`).

### 5.3. Reglas de negocio deterministas detalladas

#### A. Normalización fiscal y teléfonos (`src/domain/clients/fiscal-validation.ts`)
- `normalizeFiscalId(raw: string): string`:
  `raw.trim().toUpperCase().replace(/[\s./-]+/g, '')`.
  Ejemplo: `"B-29.000/101"` → `"B29000101"`; `"CHE-100.200.300"` → `"CHE100200300"`.
  Rechaza valores cuyo resultado normalizado tenga menos de 3 caracteres alfanuméricos.
- `normalizePhone(raw: string | null | undefined): string | null`:
  Elimina espacios, guiones y paréntesis. Si queda vacío → `null`.
- `isValidInternationalPhone(normalized: string | null): boolean`:
  Devuelve `true` si y solo si `normalized !== null && /^\+[1-9]\d{6,14}$/.test(normalized)` (estándar E.164: prefijo `+` + 7 a 15 dígitos).
  - Si un contacto guarda un teléfono sin prefijo internacional (p. ej. `"600111222"`), se permite guardarlo como referencia comercial, pero `telefonoValido` se calcula determinísticamente como `false` y **no** podrá activar `consentimientoWhatsApp`.
  - Si un contacto que tenía `telefonoValido = true` y `consentimientoWhatsApp = true` en algún vínculo actualiza su teléfono a uno inválido o vacío, `telefonoValido` pasa a `false` y el evaluador `evaluateClientBillingReadiness()` refleja inmediatamente `tieneWhatsAppUtilizable = false` con advertencia explícita (`FR-32`).

#### B. Matriz de transiciones de `EstadoCliente` (`src/domain/clients/client-state.ts`)

| Estado origen | Estados destino permitidos | Requiere `clients.update_all` (Admin+) | Requiere `motivo` (≥5 chars) | Guardas adicionales |
|---|---|---|---|---|
| `PENDIENTE_VALIDACION` | `ACTIVO` | No *(cartera)* | No | `fiscalCompleto === true` y `tieneContactoFacturacionActivo === true` (`FR-32`, `RB-04`) |
| `PENDIENTE_VALIDACION` | `INACTIVO` | Sí | Sí | — |
| `PENDIENTE_VALIDACION` | `BLOQUEADO` | Sí | Sí | — |
| `ACTIVO` | `BAJA_SOLICITADA` | No *(cartera)* | Sí | — |
| `ACTIVO` | `BLOQUEADO` | Sí | Sí | — |
| `ACTIVO` | `INACTIVO` | Sí | Sí | — |
| `BAJA_SOLICITADA` | `ACTIVO` | No *(cartera)* | No | `fiscalCompleto === true` y `tieneContactoFacturacionActivo === true` |
| `BAJA_SOLICITADA` | `INACTIVO` | Sí | Sí | — |
| `BAJA_SOLICITADA` | `BLOQUEADO` | Sí | Sí | — |
| `BLOQUEADO` | `ACTIVO` | Sí | Sí | `fiscalCompleto === true` y `tieneContactoFacturacionActivo === true` |
| `BLOQUEADO` | `PENDIENTE_VALIDACION` | Sí | Sí | — |
| `BLOQUEADO` | `INACTIVO` | Sí | Sí | — |
| `INACTIVO` | `PENDIENTE_VALIDACION` | Sí | Sí | Reactivación de ficha histórica (`FR-56`) |
| `INACTIVO` | `ACTIVO` | Sí | Sí | `fiscalCompleto === true` y `tieneContactoFacturacionActivo === true` |

Cualquier transición no listada (incluida la transición al mismo estado actual) devuelve `422 Unprocessable Entity`.

#### C. `evaluateClientBillingReadiness()` (`FR-32`, `RB-04`)
Devuelve:
```ts
export interface ClientBillingReadiness {
  puedeActivarse: boolean;
  puedeFacturarRecurrente: boolean;
  fiscalCompleto: boolean;
  tieneContactoFacturacionActivo: boolean;
  contactosFacturacionActivosCount: number;
  tieneEmailUtilizable: boolean;
  tieneWhatsAppUtilizable: boolean;
  bloqueos: string[];
  advertencias: string[];
}
```
- `bloqueos` contiene motivos bloqueantes si falta algún campo fiscal obligatorio o si `contactosFacturacionActivosCount === 0` (y para `puedeFacturarRecurrente`, además si `cliente.estado !== 'ACTIVO'`).
- `tieneEmailUtilizable`: al menos un contacto de facturación activo (vínculo activo + persona activa + sin `fechaAnonimizacion`) con `email` válido no vacío.
- `tieneWhatsAppUtilizable`: al menos un contacto de facturación activo con `persona.telefonoValido === true` **y** `vinculo.consentimientoWhatsApp === true`.
- Si hay contacto de facturación activo pero ninguno tiene WhatsApp habilitado, NO es bloqueo; si ninguno tuviera email válido (caso extremo tras futura anonimización), se emite advertencia («Entrega pendiente: sin canal de correo electrónico utilizable») sin bloquear generación contable conforme a `FR-32`.

#### D. Regla `RB-05` (único contacto de facturación activo)
Un contacto cuenta como «contacto de facturación activo» de un cliente `C` si y solo si:
`clientes_contactos.cliente_id = C.id AND clientes_contactos.rol = 'FACTURACION' AND clientes_contactos.activo = 1 AND personas_contacto.activo = 1`.
- Si `C.estado === 'ACTIVO'` y una operación (`PATCH` vínculo cambiando `rol` o `activo=0`, `DELETE` vínculo, o `POST /contacts/:id/deactivate`) reduce ese conteo de `1` a `0` → lanzar `UnprocessableEntityError (422)` con `details: { rule: 'RB-05' }`.
- Si `C.estado !== 'ACTIVO'` (p. ej. `PENDIENTE_VALIDACION` o `INACTIVO`), la operación sí está permitida.

#### E. Regla `RB-31` (etiquetas operativas vs. estados contables)
En `src/domain/clients/tag-rules.ts`:
- `normalizeTagName(raw: string)`: `raw.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[\s-]+/g, '_')`.
- Conjunto reservado `RESERVED_ACCOUNTING_STATE_NAMES`:
  `PENDIENTE_VALIDACION`, `ACTIVO`, `BAJA_SOLICITADA`, `INACTIVO`, `BLOQUEADO`, `BORRADOR`, `PENDIENTE_APROBACION`, `LISTA_PARA_EMITIR`, `EMITIDA`, `VENCIDA`, `PAGADA`, `ANULADA`, `RECTIFICADA`, `INCOBRABLE`, `MIGRADA`, `PENDIENTE`, `ENTREGADA`, `PARCIAL`, `FALLIDA`.
- Si `RESERVED_ACCOUNTING_STATE_NAMES.has(normalizeTagName(nombre))` → rechazar con `422 Unprocessable Entity` (`details: { rule: 'RB-31' }`).

#### F. Reglas de `DelegacionTemporal` (`src/domain/clients/delegation-rules.ts`)
- Duración inclusiva: `diffDaysBusinessDate(fechaInicio, fechaFin) + 1`, máximo `365` días.
- Al crear: `compareBusinessDates(fechaFin, today) >= 0` (no puede crearse ya expirada).
- Solapamiento: dos delegaciones activas con mismo `(cedenteUsuarioId, receptorUsuarioId)` y mismo ámbito (`clienteId` igual, o alguna de las dos es de cartera completa `clienteId === null`) se solapan si `a.fechaInicio <= b.fechaFin && b.fechaInicio <= a.fechaFin` → `409 Conflict`.
- Vigencia efectiva: `isDelegationEffectiveOn(d, today)` es `true` **únicamente** si `d.activa === true && compareBusinessDates(d.fechaInicio, today) <= 0 && compareBusinessDates(today, d.fechaFin) <= 0`.
- Reversión automática: en cuanto `today > d.fechaFin`, `isDelegationEffectiveOn` devuelve `false` instantáneamente (sin depender de Cron), y `syncExpiredDelegations(today)` marca `activa = 0`, `finalizada_en = nowUtcIso(clock)`, `motivo_finalizacion = 'Expiración automática por fin de periodo'` y publica `DELEGATION_EXPIRED` en `DomainEventBus`.
- No transitividad: una delegación de B hacia C **jamás** otorga acceso a clientes cuya `asignaciones_clientes.usuario_id = A` aunque A tenga una delegación vigente hacia B.

#### G. Atomicidad en D1 (`db.batch`)
En Cloudflare D1 (sin `db.transaction()` interactivo):
- **Alta de cliente (`POST /api/v1/clients`):** insertar `clientes`, `datos_fiscales`, `asignaciones_clientes` (si aplica) y `clientes_etiquetas` (si aplica) dentro de un único `db.batch([...])`.
- **Edición con concurrencia optimista (`PATCH /api/v1/clients/:id`):** en un único `db.batch([...])`, actualizar `datos_fiscales` condicionado a `EXISTS (SELECT 1 FROM clientes WHERE id = ? AND version = ?)` **antes** de ejecutar `UPDATE clientes SET ..., version = version + 1 WHERE id = ? AND version = ? RETURNING *`. Si la actualización de `clientes` no devuelve fila, no se muta ninguna tabla y se lanza `ConflictError (409)`.
- **Fusión asistida (`POST /api/v1/clients/merge`):** en un único `db.batch([...])`, verificar ambas versiones (`sourceVersion` y `targetVersion`), copiar contactos no duplicados y etiquetas no duplicadas a `targetClient`, pasar `sourceClient` a `INACTIVO` (incrementando `version`) e incrementar `targetClient.version`. Si alguna versión falló, ninguna mutación se aplica (`409 Conflict`).

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Rutas de React Router y navegación (`src/client/App.tsx` y `Layout.tsx`)
Activar la sección **Clientes** en `Layout.tsx` (`to: '/clientes'`, `permission: 'clients.read'`, ajustando `<NavLink end={item.to === '/'}>` para mantener resaltada la sección en subrutas) y añadir en `App.tsx` dentro de `<RequireAuth><Layout />`:
- `/clientes` → `<RequirePermission permission="clients.read"><ClientsPage /></RequirePermission>`
- `/clientes/nuevo` → `<RequirePermission permission="clients.create"><ClientFormPage mode="create" /></RequirePermission>`
- `/clientes/delegaciones` → `<RequirePermission permission="delegations.read_own"><DelegationsPage /></RequirePermission>`
- `/clientes/:id` → `<RequirePermission permission="clients.read"><ClientDetailPage /></RequirePermission>`
- `/clientes/:id/editar` → `<RequirePermission permission="clients.update"><ClientFormPage mode="edit" /></RequirePermission>`

### 6.2. Vistas, componentes y flujos clave
1. **`ClientsPage.tsx` (`/clientes`):**
   - Cabecera con título «Clientes», botón «Nuevo cliente», enlace «Delegaciones» y (solo `ADMIN`/`SUPERADMIN`) botones «Gestionar etiquetas» y «Fusionar duplicados».
   - Barra de filtros compacta y responsive (`FR-04`):
     - Búsqueda debounced (`useDebouncedValue`, 300 ms) por nombre, razón social, identificador fiscal o ciudad.
     - Filtros rápidos de pestaña/chips: **Todos**, **Favoritos**, **Recientes**.
     - Desplegables: País (ubicación), Sector, Estado (`EstadoCliente`), Etiqueta operativa y (solo `ADMIN`/`SUPERADMIN`) Responsable asignado.
   - Tabla en escritorio / tarjetas apiladas en móvil (`NFR-02`, `NFR-48`) mostrando: botón estrella Favorito (con toast «Deshacer»), Nombre comercial + Razón social, ID Fiscal + País/Divisa, Sector y Ubicación, **Estado** (badge semántico diferenciado) + **Etiquetas operativas** (pills aparte, `RB-31`), Responsable (con badge «Delegado» si el `LECTOR` accede vía delegación temporal vigente) y acción «Ver ficha».
   - Paginación en servidor (`NFR-46`).
2. **`ClientFormPage.tsx` (`/clientes/nuevo` y `/clientes/:id/editar`):**
   - Dos secciones claramente diferenciadas (`FR-46`):
     - **Sección 1 — Datos comerciales:** nombre comercial, sector, ciudad, provincia/estado, país comercial, web, notas comerciales, etiquetas iniciales y (solo `ADMIN`/`SUPERADMIN` en alta) responsable inicial de cartera.
     - **Sección 2 — Datos fiscales internacionales (`NFR-35`):** identificador fiscal (con comprobación automática debounced contra `/api/v1/clients/duplicates`), razón social, dirección fiscal, código postal (opcional), ciudad fiscal, país fiscal (selector ISO-2 con opción de escribir cualquier código ISO-2), divisa (selector ISO-4217) y condiciones de pago particulares en días (opcional).
   - **Autoguardado de borrador (`FR-40`, `NFR-49`):** hook `src/client/hooks/useFormDraft.ts` con debounce de 600 ms en `localStorage`, indicador visible («Borrador guardado automáticamente a las HH:mm:ss») y banner de recuperación/descarte al volver al formulario (advirtiendo si la versión del servidor cambió).
   - **Alerta de duplicados por `idFiscal` (`FR-56`, `RB-19`, `Q-03`):** si se detectan coincidencias (en tiempo real o ante `409 Conflict`), muestra panel de advertencia con el listado de clientes coincidentes, enlace directo a la ficha si está en su cartera (con acción rápida de reactivación si está `INACTIVO` y tiene permiso) y checkbox explícito «Confirmar creación/edición como ficha independiente» + campo obligatorio de motivo. Jamás fusiona automáticamente.
   - Ante error de validación (`400`/`422`) o `409 Conflict` de versión, muestra el mensaje exacto por campo/cabecera **sin borrar los datos introducidos** (`NFR-49`).
3. **`ClientDetailPage.tsx` (`/clientes/:id`):**
   - Cabecera con nombre comercial, badge de `EstadoCliente` (separado de las etiquetas), estrella Favorito (reversible con toast «Deshacer»), badge «Acceso por delegación temporal» si aplica, y botones «Editar ficha» y «Cambiar estado».
   - **Tarjeta de preparación para facturar (`FR-32`, `RB-04`):** muestra de forma visual y explicable si los datos fiscales están completos, si existe contacto de facturación activo, y el estado independiente de los canales Email y WhatsApp (teléfono válido + consentimiento).
   - **Bloques diferenciados:** Datos comerciales | Datos fiscales | Cartera asignada (con botón «Reasignar cartera» solo visible para `ADMIN`/`SUPERADMIN`) | Etiquetas operativas (asignar/quitar con toast «Deshacer», visualmente separadas del estado).
   - **Sección de Contactos N:M (`FR-45`, `RB-05`, `RB-09`):**
     - Lista de vínculos activos e inactivos (toggle «Mostrar inactivos») mostrando nombre, email, teléfono (con indicador de validez E.164), rol en esta empresa, idioma, estado de consentimiento WhatsApp (con fecha UTC formateada si activo) y acciones: editar vínculo, gestionar consentimiento WhatsApp, desactivar vínculo (con toast «Deshacer» si procede; si viola `RB-05`, el botón explica el bloqueo y/o muestra el mensaje `422` del servidor), y editar datos globales de la persona de contacto (bloqueado con aviso claro si un `LECTOR` intenta editar un contacto compartido con otra cartera).
     - Modal «Añadir contacto» con dos pestañas: **Crear nuevo contacto** y **Vincular contacto existente** (buscando en `/api/v1/contacts`, demostrando la relación N:M `A-10`).
4. **`DelegationsPage.tsx` (`/clientes/delegaciones`):**
   - Listado paginado de delegaciones con filtros por estado efectivo (`PROGRAMADA`, `VIGENTE`, `EXPIRADA`, `REVOCADA`), indicando cedente, receptor, alcance («Toda la cartera» o nombre del cliente concreto), rango de fechas y motivo.
   - Modal «Nueva delegación temporal» (`FR-73`): selector de usuario receptor (`/api/v1/delegations/candidates`), selector de cedente (fijo al propio usuario para `LECTOR`, editable para `ADMIN`/`SUPERADMIN`), alcance (toda la cartera o cliente específico del cedente), fecha inicio, fecha fin y motivo.
   - Acción «Revocar delegación» con modal de confirmación explícita y motivo obligatorio.
5. **`TagsModal.tsx` y `MergeClientsModal.tsx` (solo `ADMIN`/`SUPERADMIN`):**
   - `TagsModal`: crear, renombrar, cambiar color y eliminar etiquetas operativas (mostrando error claro ante nombres reservados `RB-31`).
   - `MergeClientsModal` (`FR-56`, `FR-42`, `FR-81`, `Q-03`): selector de cliente origen y cliente destino, resumen claro del alcance antes de ejecutar (origen pasará a `INACTIVO`, nº de contactos y etiquetas a transferir), opciones de transferencia, motivo obligatorio (≥10 caracteres) y confirmación explícita.

### 6.3. Permisos diferenciados por rol en la UI

| Acción / Elemento UI | `LECTOR` | `ADMINISTRADOR` | `SUPERADMINISTRADOR` |
|---|---|---|---|
| Ver `/clientes` | Solo su cartera + delegaciones vigentes | Todos los clientes | Todos los clientes |
| Crear cliente (`/clientes/nuevo`) | Sí (autoasignado a sí mismo) | Sí (puede elegir responsable) | Sí (puede elegir responsable) |
| Editar ficha comercial/fiscal | Solo su cartera + delegaciones vigentes | Todos | Todos |
| Activar / solicitar baja | Solo su cartera + delegaciones vigentes | Todos | Todos |
| Bloquear / inactivar / reactivar cliente | Oculto (y `403` en API) | Sí (con motivo) | Sí (con motivo) |
| Asignar / reasignar cartera | Oculto (solo lectura del responsable) | Sí | Sí |
| Fusionar duplicados | Oculto | Sí (confirmación explícita) | Sí (confirmación explícita) |
| Gestionar catálogo de etiquetas | Oculto (puede ver y asignar en su cartera) | Sí | Sí |
| Crear/revocar delegación propia | Sí (como cedente) | Sí | Sí |
| Ver/crear/revocar delegación de terceros | Oculto | Sí | Sí |

### 6.4. Estados obligatorios en todas las vistas
- **Carga:** esqueletos/spinner coherente con `src/client/components/ui.tsx` sin saltos bruscos de diseño.
- **Vacío:** estado vacío claro con llamada a la acción («No hay clientes en su cartera con estos filtros» / botón «Limpiar filtros» o «Crear primer cliente»).
- **Error:** alerta legible con botón «Reintentar» en lecturas; en formularios, errores por campo sin borrar ningún dato escrito (`NFR-49`).
- **Toast con «Deshacer»:** componente reutilizable `Toast` para acciones reversibles (favoritos, asignar/quitar etiqueta, desactivar vínculo de contacto reversible) (`FR-42`).
- **Confirmación explícita:** modales con resumen de impacto y motivo para acciones sensibles (fusión asistida, bloqueo/baja/inactivación, revocación de delegación, desactivación global de contacto) (`FR-42`, `FR-81`).
- **Responsive:** 100 % operable en móvil (≤640 px) y escritorio sin depender de `:hover` (`NFR-02`, `NFR-48`).

---

## 7. Definition of Done (DoD)

El slice `SLICE-03` solo se considera **TERMINADO** cuando se cumplen **todos** estos puntos verificables:

- [ ] **Migración D1:** `migrations/0004_clients_contacts_portfolio.sql` aplica limpiamente con `npm run db:migrate:local` y en `applyD1Migrations` de Vitest, con todos los `CHECK`, `FOREIGN KEY`, `UNIQUE` e índices especificados.
- [ ] **Esquema Drizzle:** `src/infrastructure/db/schema/clients.ts` exportado desde `index.ts` y alineado 1:1 con la migración `0004`.
- [ ] **Seed sintético idempotente:** `npm run db:seed:local` puede ejecutarse dos veces seguidas sin error, cargando 4 usuarios demo, 4 etiquetas, 5 clientes con datos fiscales, 5 personas de contacto (incluido vínculo N:M compartido) y 1 delegación histórica expirada, sin ningún dato real (`NFR-27`).
- [ ] **Invariantes `AGENTS.md` verificadas:**
  - Todas las marcas temporales de creación/actualización/consentimiento/acceso en ISO-8601 UTC y fechas de delegación en `BusinessDate` (`YYYY-MM-DD`).
  - Cero dependencias nativas de Node; 100 % compatible con V8 isolate de Cloudflare Workers.
  - RBAC centralizado: **ninguna ruta** de `/clients`, `/contacts`, `/tags` o `/delegations` accede a repositorios o servicios saltándose `AuthorizationServiceProxy` (`NFR-45`).
  - Auditoría *append-only* vía `DomainEventBus` + `AuditoriaObserver` en todas las acciones sensibles (altas, ediciones, cambios de estado, fusiones, asignaciones, contactos, consentimiento WhatsApp, etiquetas, delegaciones y denegaciones `403`).
  - Concurrencia optimista (`version` → `409 Conflict`) atómica en D1 (`db.batch`) para `Cliente` y `PersonaContacto`.
  - Sin borrado físico de clientes ni contactos (`A-10`, `RB-19`).
- [ ] **Reglas de negocio verificadas en código y tests:**
  - Datos comerciales separados de datos fiscales internacionales (`FR-46`, `NFR-35`).
  - Detección de duplicados por `id_fiscal_normalizado` sin fusión automática (`FR-56`, `RB-19`, `Q-03`) y fusión asistida exclusiva de Admin/Superadmin.
  - Bloqueo `RB-05` sobre el único contacto de facturación activo de un cliente `ACTIVO` (tanto por cambio de rol/desactivación de vínculo como por desactivación global de `PersonaContacto`).
  - Consentimiento WhatsApp (`RB-09`, `FR-32`) exigiendo teléfono internacional válido E.164 y persistiendo `fechaConsentimiento` UTC.
  - Etiquetas operativas bloqueadas ante nombres de estados contables/cliente (`RB-31`).
  - Delegación temporal con reversión automática determinista al vencer `fechaFin` y sin encadenamiento transitivo (`FR-73`, `RB-29`).
- [ ] **Interfaz React responsive:** `/clientes`, `/clientes/nuevo`, `/clientes/:id`, `/clientes/:id/editar`, `/clientes/delegaciones`, modales de etiquetas y fusión, autoguardado `useFormDraft`, toast «Deshacer», confirmación explícita y visibilidad diferenciada por rol.
- [ ] **Verificaciones automáticas en verde:**
  - `npm run db:migrate:local`
  - `npm run db:seed:local` (ejecutado 2 veces para probar idempotencia)
  - `npm run typecheck` (0 errores TypeScript estricto)
  - `npm test` (100 % tests nuevos y todos los tests previos de `SLICE-01` y `SLICE-02` en verde, 0 regresiones)
  - `npm run build` (bundle cliente + Worker sin errores)

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio (`tests/domain/clients/`)

1. **`tests/domain/clients/fiscal-validation.test.ts`**
   - `normalizeFiscalId`: normaliza espacios, guiones, puntos, barras y minúsculas (`" b-29.000/101 "` → `"B29000101"`, `"che-100.200.300"` → `"CHE100200300"`).
   - Acepta identificadores internacionales heterogéneos (`EIN` de EE. UU. `"12-3456789"`, `UID` suizo `"CHE-100.200.300"`, `VAT` británico `"GB99000404"`, `RFC` mexicano `"XAXX010101000"`, `CIF` español `"B-29000101"`) (`NFR-35`).
   - Rechaza identificadores con menos de 3 caracteres alfanuméricos tras normalizar (`"---"`, `"A-1"`).
   - `normalizePhone` + `isValidInternationalPhone`: acepta E.164 válido con o sin espacios/guiones (`"+34 600-111-201"` → `"+34600111201"`, válido), rechaza números locales sin `+` (`"600111201"`), prefijo `+0...`, demasiado cortos (`"+3412"`) o con letras.
   - `isFiscalDataComplete`: devuelve `false` si falta cualquier campo obligatorio; acepta `codigoPostal: null` y `condicionesPagoDias: null` (`NFR-35`).

2. **`tests/domain/clients/client-state.test.ts`**
   - Valida todas las transiciones permitidas y rechaza todas las prohibidas (incluyendo auto-transiciones `ACTIVO → ACTIVO` y transiciones sin motivo cuando es obligatorio).
   - Valida que pasar a `ACTIVO` falla si faltan datos fiscales completos O si no hay al menos 1 contacto de facturación activo (`FR-32`, `RB-04`).
   - Valida permisos por transición: `LECTOR` puede `PENDIENTE_VALIDACION → ACTIVO` y `ACTIVO ↔ BAJA_SOLICITADA`, pero **no** `BLOQUEADO`, `INACTIVO` ni reactivar desde `INACTIVO`/`BLOQUEADO`.
   - `evaluateClientBillingReadiness`:
     - Cliente con datos fiscales completos + contacto facturación activo con email y sin WhatsApp → `puedeActivarse: true`, `tieneEmailUtilizable: true`, `tieneWhatsAppUtilizable: false`, `bloqueos: []`.
     - Cliente con contacto `COMERCIAL` activo pero 0 contactos `FACTURACION` → `puedeActivarse: false` con bloqueo explícito.
     - Cliente con contacto `FACTURACION` cuyo `vinculo.activo = true` pero `persona.activo = false` → cuenta como **0** contactos de facturación activos.
     - Cliente con teléfono inválido + `consentimientoWhatsApp = true` → `tieneWhatsAppUtilizable: false` con advertencia (`FR-32`).
   - `canEmitBillingForClientState`: solo `true` en `ACTIVO`; `canCollectPendingDebtInState`: `true` en todos los estados (`RB-06`, `RB-18`).

3. **`tests/domain/clients/contact-and-tag-rules.test.ts`**
   - **`RB-05`:** permite desactivar o cambiar rol de un contacto de facturación cuando el cliente `ACTIVO` tiene 2 contactos de facturación activos; **bloquea** (`422`) cuando solo queda 1; permite desactivar el único contacto de facturación si el cliente está en `PENDIENTE_VALIDACION` o `INACTIVO`.
   - **`RB-09`:** bloquea activar `consentimientoWhatsApp = true` si `telefonoValido === false`; permite activarlo si `telefonoValido === true` registrando `fechaConsentimiento` UTC; permite revocarlo (`false`) limpiando `fechaConsentimiento`.
   - **`RB-31`:** `validateTagName` rechaza `"Actívo"`, `"ACTIVO"`, `"pendiente validacion"`, `"pagada"`, `"Incobrable"`, `"Borrador"`, `"baja-solicitada"`; acepta `"VIP"`, `"Internacional"`, `"Cliente clave"`, `"Seguimiento Q4"`.

4. **`tests/domain/clients/delegation-and-access.test.ts`**
   - `computeDelegationStatus` y `isDelegationEffectiveOn` con reloj inyectado:
     - Antes de `fechaInicio` → `'PROGRAMADA'` (`effective: false`).
     - Exactamente en `fechaInicio` y en `fechaFin` (inclusivo) → `'VIGENTE'` (`effective: true`).
     - Al día siguiente de `fechaFin` (`today = addDays(fechaFin, 1)`) aunque `activa = true` en BD → `'EXPIRADA'` (`effective: false` — reversión automática determinista).
     - Si `activa = false` y `finalizadaPorUsuarioId !== null` → `'REVOCADA'` (`effective: false`).
   - Validación de creación: rechaza auto-delegación (`cedente === receptor`), `fechaFin < fechaInicio`, `fechaFin < today`, duración > 365 días, y detecta solapamiento exacto (mismo cliente o cartera completa vs cliente específico).
   - `AccessControlService.canAccessClient`:
     - `ADMINISTRADOR` y `SUPERADMINISTRADOR` acceden a clientes sin asignar y de cualquier cartera (`GLOBAL_ROLE`).
     - `LECTOR` accede a cliente asignado (`PORTFOLIO_ASSIGNMENT`), accede a cliente con delegación vigente (`TEMPORARY_DELEGATION`), y es **denegado** (`allowed: false`) en cliente de otra cartera sin delegación vigente.
   - `AuthorizationServiceProxy` (con dobles de prueba): si `AccessControlService.canAccessClient` deniega, publica `AUTHZ_DENIED` en `DomainEventBus`, lanza `ForbiddenError` y **nunca** invoca al servicio real subyacente.

### 8.2. Tests de integración Workers + D1 (`tests/integration/`)

1. **`tests/integration/clients-crud-and-concurrency.test.ts`**
   - Alta diferenciada de cliente internacional (`CH`/`CHF` con `idFiscal` suizo y sin código postal) → `201`, nace en `PENDIENTE_VALIDACION`, autoasignado si lo crea un `LECTOR`, y escribe `CLIENT_CREATED` en `registros_auditoria`.
   - Detección de duplicados por `idFiscal` normalizado (`"B-29000101"` vs `"b 29.000.101"`):
     - `GET /api/v1/clients/duplicates` detecta la coincidencia devolviendo solo metadatos seguros.
     - `POST /api/v1/clients` sin confirmación → `409 Conflict` con `details.duplicateDetected === true` y sin crear fila.
     - `POST /api/v1/clients` con `confirmarDuplicado: true` y `motivoDuplicado` → `201` y escribe `CLIENT_DUPLICATE_CONFIRMED` en auditoría (sin fusionar nada).
   - Concurrencia optimista (`FR-74`): dos lecturas en `version = 1`; el primer `PATCH` devuelve `200` (`version = 2`); el segundo `PATCH` con `version = 1` devuelve **`409 Conflict`** y verifica en D1 que ni `clientes` ni `datos_fiscales` sufrieron mutación parcial.
   - Transiciones de estado (`FR-31`, `FR-32`, `RB-04`):
     - Intentar activar cliente sin contacto de facturación activo → `422`.
     - Añadir contacto de facturación activo y activar → `200` (`ACTIVO`) + auditoría `CLIENT_STATE_CHANGED`.
     - `LECTOR` intenta pasar a `BLOQUEADO` o `INACTIVO` → `403` + `AUTHZ_DENIED` en auditoría.
     - `ADMINISTRADOR` bloquea y reactiva con motivo → `200` + auditoría.
   - Filtros y paginación (`FR-04`, `NFR-46`): búsqueda por texto, país, ciudad, sector, estado, etiqueta, `favoritos=true` (aislado por usuario y sin incrementar `clientes.version`) y `recientes=true` (ordenado por `ultimo_acceso_at DESC` tras abrir `GET /clients/:id`).
   - Fusión asistida (`FR-56`, `RB-19`, `Q-03`):
     - `LECTOR` intenta `POST /api/v1/clients/merge` → `403` + `AUTHZ_DENIED`.
     - `ADMINISTRADOR` fusiona cliente origen en destino: transfiere contactos no duplicados y etiquetas, pasa origen a `INACTIVO` (sin borrarlo físicamente), incrementa versiones de ambos, y registra `CLIENT_MERGED` en auditoría. Colisión de `sourceVersion`/`targetVersion` → `409` sin mutaciones parciales.

2. **`tests/integration/clients-contacts-and-tags.test.ts`**
   - Relación N:M (`FR-45`, `A-10`): crear una `PersonaContacto` y vincularla a dos clientes distintos con `rol`, `idioma` y `consentimientoWhatsApp` diferentes; verificar independencia total por empresa.
   - Duplicado de email en `POST /api/v1/contacts` → `409` devolviendo `{ existingContact }` para reutilización.
   - Bloqueo `RB-05` completo:
     - Cliente `ACTIVO` con 1 solo contacto de facturación activo:
       - `DELETE /clients/:id/contacts/:linkId` → `422` (`rule: 'RB-05'`).
       - `PATCH /clients/:id/contacts/:linkId` cambiando `rol` a `'COMERCIAL'` → `422`.
       - `PATCH /clients/:id/contacts/:linkId` con `activo: false` → `422`.
       - `POST /contacts/:contactId/deactivate` → `422`.
     - Añadir un segundo contacto de facturación activo → ahora sí permite desactivar el primero (`200`, vínculo pasa a `activo: false` sin borrado físico) y permite reactivarlo («Deshacer»).
   - Consentimiento WhatsApp (`RB-09`): activar con teléfono inválido/ausente → `422`; actualizar teléfono a E.164 válido y activar → `200` con `fechaConsentimiento` UTC y evento `CLIENT_CONTACT_CONSENT_CHANGED` en auditoría.
   - Protección de contacto compartido entre carteras: `LECTOR` intenta editar globalmente (`PATCH /contacts/:id`) una `PersonaContacto` vinculada también a un cliente fuera de su cartera → `403` + `AUTHZ_DENIED`; sí puede editar su propio vínculo `PATCH /clients/:ownClientId/contacts/:linkId` → `200`.
   - Etiquetas operativas (`FR-82`, `RB-31`): `LECTOR` intenta crear etiqueta → `403`; `ADMIN` intenta crear etiqueta `"Pagada"` o `"ACTIVO"` → `422`; `ADMIN` crea `"Estratégico"` → `201`, `LECTOR` la asigna y desasigna en su cliente (`200`), e intenta asignarla en cliente ajeno → `403`.

3. **`tests/integration/clients-portfolio-and-delegations.test.ts`**
   - Aislamiento de cartera (`NFR-04`, `NFR-45`):
     - `LECTOR A` en `GET /api/v1/clients` solo recibe clientes de su cartera (paginación exacta).
     - `LECTOR A` intenta `GET /clients/:clienteDeB`, `PATCH /clients/:clienteDeB`, `POST /clients/:clienteDeB/contacts` → todos devuelven `403 Forbidden` y generan `AUTHZ_DENIED` en `registros_auditoria`.
     - `LECTOR A` intenta crear cliente asignándolo a `LECTOR B` → `403`.
     - `ADMINISTRADOR` reasigna `clienteDeB` a `LECTOR A` (`PUT /clients/:id/assignment`) → `200` + `CLIENT_ASSIGNED` en auditoría; `LECTOR A` ahora sí accede (`200`).
   - Ciclo completo de delegación temporal (`FR-73`, `RB-29`):
     - `LECTOR B` delega temporalmente su cartera (o un cliente concreto) a `LECTOR A` con rango vigente `[hoy, hoy+5]` → `201` + `DELEGATION_CREATED`.
     - `LECTOR A` ahora ve el cliente delegado en `GET /api/v1/clients` y puede leerlo/editarlo (`accesoVia: 'DELEGACION'`).
     - **No transitividad:** si `LECTOR A` delega su propia cartera a `LECTOR C`, `LECTOR C` accede a clientes propios de `A`, pero recibe **`403`** al intentar acceder al cliente de `B` delegado a `A`.
     - **Reversión automática por fin de periodo:** al insertar/ajustar una delegación cuyo `fecha_fin` es ayer (con `activa = 1` en D1), el acceso de `LECTOR A` se **deniega inmediatamente con `403`** sin necesidad de Cron, y `GET /api/v1/delegations` sincroniza `activa = 0` y emite `DELEGATION_EXPIRED` en `registros_auditoria`.
     - **Revocación anticipada:** `LECTOR B` revoca su delegación activa (`POST /delegations/:id/revoke`) → `200` + `DELEGATION_REVOKED`; `LECTOR A` pierde acceso inmediatamente (`403`).
     - `LECTOR A` intenta crear una delegación en nombre de `LECTOR B` (`cedenteUsuarioId = B`) o revocar una delegación donde `A` es receptor → `403`.
     - Solapamiento de fechas para mismo `(cedente, receptor, cliente)` → `409 Conflict`.

### 8.3. Guion breve de verificación manual en local (`npm run dev`)

1. Preparar entorno local limpio:
   ```bash
   npm run db:migrate:local
   npm run db:seed:local
   npm run db:seed:local   # Verificar idempotencia
   npm run dev
   ```
2. Iniciar sesión como **Lucía Serrano** (`lector@turbineh.com` / `TurbineH!2026`):
   - Entrar en **Clientes** (`/clientes`): confirmar que solo aparecen **Norte Solar Energía S.L.** y **Alba Logística Iberia S.A.** (2 clientes; no ve `Helvetia Cloud Systems AG`, `Atlantic BioLabs Ltd.` ni `Viento Sur Renovables S.L.`).
   - Probar filtros: **Favoritos** (aparece Norte Solar), quitar/poner favorito y pulsar **Deshacer** en el toast; filtrar por sector `Logística` o ciudad `Madrid`.
   - Abrir **Alba Logística Iberia S.A.**: intentar desactivar a **Sofía Delgado** (único contacto de facturación activo) → verificar que el sistema bloquea la operación con mensaje claro (`RB-05`).
   - Ir a **Nuevo cliente** (`/clientes/nuevo`): escribir datos parciales, recargar la página y comprobar que aparece el banner de **borrador autoguardado** (`FR-40`). Introducir el ID fiscal `B-29000101` → comprobar la alerta de duplicado sin fusión automática (`FR-56`, `RB-19`).
3. Cerrar sesión e iniciar como **Carlos Mendoza** (`admin@turbineh.com` / `TurbineH!2026`):
   - Entrar en **Clientes**: comprobar que ve los **5 clientes** (incluidos internacionales `CH`/`CHF` y `GB`/`GBP`).
   - Abrir **Atlantic BioLabs Ltd.** (`PENDIENTE_VALIDACION`): intentar activarlo → verificar bloqueo por falta de contacto de facturación (`FR-32`, `RB-04`); vincular un contacto existente con rol `FACTURACION` y activarlo → pasa a `ACTIVO`.
   - Abrir **Gestionar etiquetas**: intentar crear `"Pagada"` → bloqueo `RB-31`; crear `"Prioritario"` → éxito.
   - Ir a **Delegaciones** (`/clientes/delegaciones`): crear una delegación vigente de **Javier Ortega** hacia **Lucía Serrano** sobre `Helvetia Cloud Systems AG`.
4. Volver a iniciar sesión como **Lucía Serrano** (`lector@turbineh.com`):
   - Confirmar que ahora ve **Helvetia Cloud Systems AG** con el distintivo «Delegado» en `/clientes`, y comprobar en **Auditoría** (entrando de nuevo como Carlos) que todas las operaciones y denegaciones quedaron registradas de forma inmutable.
