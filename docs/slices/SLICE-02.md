# SLICE-02 — Autenticación, Roles (RBAC), Sesiones y Auditoría inmutable

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-02` — Autenticación, Roles (RBAC), Sesiones y Auditoría inmutable |
| **Dependencias previas** | `SLICE-01` (Walking Skeleton, D1/Drizzle, Hono, errorHandler, structuredLogger, React + Tailwind, Vitest) |
| **Módulos UML cubiertos** | **Módulo 1 — Seguridad, Roles y Auditoría** (`Usuario`, `Rol`, `RolLector`, `RolAdministrador`, `RolSuperadministrador`, `Permiso`, `Sesion`, `EstadoCuenta`, `RegistroAuditoria`) |
| **Requisitos y reglas trazados** | `FR-01`, `FR-03` *(alta y desactivación de usuarios; asignación de cartera entra en `SLICE-03`)*, `FR-18`, `FR-19`, `FR-20` *(tests de permisos)*, `FR-72`, `FR-75`, `NFR-04`, `NFR-05` *(trazabilidad)*, `NFR-08`, `NFR-27`, `NFR-44`, `NFR-45`, `NFR-46`, `NFR-48`, `NFR-49`, `NFR-50`, `RB-01`, `RB-27`, `RB-28`, `RB-29` |
| **Patrones GoF en este slice** | **Proxy** (`AuthorizationServiceProxy`) y **Observer** (`DomainEventBus` + `AuditoriaObserver`) |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Establecer la capa transversal de seguridad, identidad, control de acceso centralizado (RBAC) y auditoría inmutable (*append-only*) sobre la infraestructura de `SLICE-01`. Al finalizar este slice, toda operación protegida de **InvoiceH** exige una sesión corporativa válida (`@turbineh.com`), pasa por el proxy central de autorización (`AuthorizationServiceProxy`) y deja trazabilidad inmutable en `registros_auditoria` mediante el bus de eventos de dominio (`DomainEventBus` + `AuditoriaObserver`).

### 2.2. Qué entra exactamente en `SLICE-02`
1. **Persistencia D1 y esquema Drizzle (migración `0002`):**
   - Tablas `usuarios`, `sesiones`, `login_rate_limits`, `password_reset_tokens`, `simulated_outbox` y `registros_auditoria`.
   - Triggers SQLite `BEFORE UPDATE` y `BEFORE DELETE` en `registros_auditoria` para garantizar la inmutabilidad (`RB-28`) incluso a nivel de motor de base de datos.
   - Seed idempotente actualizado (`seeds/seed.sql`) con 3 usuarios sintéticos demo (`superadmin@turbineh.com`, `admin@turbineh.com`, `lector@turbineh.com`) con hashes `PBKDF2-SHA256` reales.
2. **Autenticación corporativa y sesiones seguras (`FR-01`, `FR-18`, `FR-19`, `FR-72`, `NFR-44`):**
   - Acceso exclusivo con correo `@turbineh.com` (normalizado a minúsculas) y contraseña hasheada con **Web Crypto API (`PBKDF2-SHA256`, 100.000 iteraciones, sal aleatoria de 16 bytes)** y comparación en tiempo constante.
   - Interfaz modular `IAuthProvider` (`NFR-44`) implementada por `PasswordAuthProvider`, preparada para incorporar 2FA en el futuro sin modificar la tabla `usuarios`.
   - Sesiones con token opaco (32 bytes aleatorios) almacenado como hash SHA-256 en D1 y enviado en cookie `HttpOnly`, `SameSite=Lax`, `Path=/` (`Secure` en HTTPS).
   - Caducidad automática por **inactividad (30 minutos)** y **expiración absoluta (8 horas)** en el middleware `authSession`.
   - Protección frente a fuerza bruta con bloqueo temporal progresivo (5 fallos → 15 min; 6–9 fallos → 30 min; ≥10 fallos → 60 min) por cuenta y por IP.
   - Recuperación de contraseña con token temporal de un solo uso (30 min) enviado a la bandeja de salida simulada (`simulated_outbox`) y respuesta anti-enumeración.
3. **RBAC jerárquico e inclusivo (`RB-01`, `NFR-45`) y Patrón `Proxy`:**
   - Jerarquía explícita `Rol <|-- RolLector (1) <|-- RolAdministrador (2) <|-- RolSuperadministrador (3)` en `src/domain/security/roles.ts`.
   - Servicio central `AccessControlService` y proxy estructural `AuthorizationServiceProxy` que intercepta todas las operaciones de gestión de usuarios y consulta de auditoría, auditando automáticamente cualquier denegación (`403`).
   - Protección anti-escalada: solo `SUPERADMINISTRADOR` puede crear, modificar o desactivar a otro `SUPERADMINISTRADOR`; ningún usuario puede desactivarse a sí mismo ni dejar el sistema sin al menos un `SUPERADMINISTRADOR` activo.
4. **Auditoría inmutable (`FR-75`, `RB-27`, `RB-28`) y Patrón `Observer`:**
   - `DomainEventBus` + `AuditoriaObserver` escribiendo en `registros_auditoria` ante eventos de autenticación, gestión de usuarios y denegaciones de acceso.
   - Repositorio `AuditRepository` estrictamente *append-only* (solo `append` y `findPaginated`, sin métodos de actualización ni borrado).
5. **Gestión de usuarios internos (`FR-03`, `FR-72`, `RB-27`):**
   - Listado paginado con filtros, alta, edición con concurrencia optimista (`version` → `409 Conflict`), desactivación (sin borrado físico, revocando sesiones activas) y reactivación.
6. **Interfaz React + Tailwind CSS responsive (`NFR-48`, `NFR-49`):**
   - Pantallas `/login`, `/forgot-password` (con visor de bandeja simulada en entorno demo), `/reset-password`, `/usuarios` y `/auditoria`.
   - `AuthProvider` / `useAuth()` con protección de rutas (`RequireAuth`, `RequirePermission`), información del usuario autenticado y botón «Cerrar sesión» en `Layout.tsx`.

### 2.3. Qué queda explícitamente FUERA de `SLICE-02`
- **NO** implementar `DelegacionTemporal` ni `AsignacionCliente` / cartera de clientes (corresponde a `SLICE-03`; solo se deja el tipo opcional `ResourceScope` en `AccessControlService` para extensibilidad limpia).
- **NO** implementar 2FA real (TOTP/WebAuthn); solo se define la interfaz modular `IAuthProvider` (`NFR-44`).
- **NO** implementar tablas ni endpoints de clientes, suscripciones, facturas, pagos, aprobaciones o notificaciones internas (`SLICE-03` a `SLICE-12`).
- **NO** implementar envío real de correos electrónicos (SMTP/Resend/Cloudflare Email); la recuperación de contraseña escribe únicamente en `simulated_outbox`.
- **NO** añadir dependencias de hashing nativas de Node (`bcrypt`, `argon2`, `node:crypto` en el Worker); usar exclusivamente **Web Crypto API** estándar.
- **NO** proteger `GET /api/v1/health` con autenticación (debe permanecer público para no romper `SLICE-01`).

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0002_auth_rbac_audit.sql`)

```sql
-- Migración 0002: Módulo 1 — Seguridad, Roles (RBAC), Sesiones, Recuperación y Auditoría inmutable

CREATE TABLE IF NOT EXISTS usuarios (
  id TEXT PRIMARY KEY NOT NULL,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('LECTOR', 'ADMINISTRADOR', 'SUPERADMINISTRADOR')),
  estado_cuenta TEXT NOT NULL DEFAULT 'ACTIVA' CHECK (estado_cuenta IN ('ACTIVA', 'SUSPENDIDA', 'BLOQUEADA', 'DESACTIVADA')),
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  fecha_baja TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_usuarios_rol ON usuarios(rol);
CREATE INDEX IF NOT EXISTS idx_usuarios_estado ON usuarios(estado_cuenta);

CREATE TABLE IF NOT EXISTS sesiones (
  id TEXT PRIMARY KEY NOT NULL,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  token_hash TEXT NOT NULL UNIQUE,
  activa INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  ip_origen TEXT,
  user_agent TEXT,
  fecha_inicio TEXT NOT NULL,
  ultima_actividad TEXT NOT NULL,
  fecha_expiracion TEXT NOT NULL,
  fecha_cierre TEXT,
  motivo_cierre TEXT CHECK (
    motivo_cierre IS NULL OR motivo_cierre IN (
      'LOGOUT',
      'INACTIVITY_TIMEOUT',
      'ABSOLUTE_EXPIRY',
      'ACCOUNT_DEACTIVATED',
      'PASSWORD_RESET',
      'REVOKED_BY_ADMIN'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_sesiones_usuario_activa ON sesiones(usuario_id, activa);
CREATE INDEX IF NOT EXISTS idx_sesiones_expiracion ON sesiones(fecha_expiracion);

CREATE TABLE IF NOT EXISTS login_rate_limits (
  scope_key TEXT PRIMARY KEY NOT NULL,
  failed_count INTEGER NOT NULL DEFAULT 0,
  first_failed_at TEXT NOT NULL,
  last_failed_at TEXT NOT NULL,
  locked_until TEXT
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_password_reset_usuario ON password_reset_tokens(usuario_id);

CREATE TABLE IF NOT EXISTS simulated_outbox (
  id TEXT PRIMARY KEY NOT NULL,
  canal TEXT NOT NULL CHECK (canal IN ('EMAIL')),
  destinatario TEXT NOT NULL,
  asunto TEXT NOT NULL,
  cuerpo TEXT NOT NULL,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_simulated_outbox_created ON simulated_outbox(created_at DESC);

CREATE TABLE IF NOT EXISTS registros_auditoria (
  id TEXT PRIMARY KEY NOT NULL,
  fecha_hora TEXT NOT NULL,
  actor_usuario_id TEXT REFERENCES usuarios(id),
  actor_email TEXT,
  actor_rol TEXT,
  accion TEXT NOT NULL,
  entidad_afectada TEXT NOT NULL,
  entidad_id TEXT,
  valor_anterior TEXT,
  valor_nuevo TEXT,
  motivo TEXT,
  request_id TEXT,
  ip_origen TEXT
);

CREATE INDEX IF NOT EXISTS idx_auditoria_fecha_hora ON registros_auditoria(fecha_hora DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_actor ON registros_auditoria(actor_usuario_id, fecha_hora DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_accion ON registros_auditoria(accion, fecha_hora DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_entidad ON registros_auditoria(entidad_afectada, entidad_id);

-- Inmutabilidad garantizada a nivel de motor SQLite (RB-28)
CREATE TRIGGER IF NOT EXISTS trg_registros_auditoria_no_update
BEFORE UPDATE ON registros_auditoria
BEGIN
  SELECT RAISE(ABORT, 'RegistroAuditoria es inmutable: UPDATE prohibido');
END;

CREATE TRIGGER IF NOT EXISTS trg_registros_auditoria_no_delete
BEFORE DELETE ON registros_auditoria
BEGIN
  SELECT RAISE(ABORT, 'RegistroAuditoria es inmutable: DELETE prohibido');
END;
```

**Convenciones obligatorias:**
- Todas las columnas de fecha/hora (`created_at`, `updated_at`, `locked_until`, `fecha_baja`, `fecha_inicio`, `ultima_actividad`, `fecha_expiracion`, `fecha_cierre`, `fecha_hora`, etc.) usan ISO-8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`, `src/shared/datetime.ts`).
- `usuarios.email` siempre se persiste normalizado (`trim().toLowerCase()`).
- `registros_auditoria.valor_anterior` y `valor_nuevo` contienen JSON serializado y **jamás** deben incluir `password_hash`, `password`, `token`, ni `token_hash`.

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/auth.ts` y `audit.ts`)
Crear:
- `src/infrastructure/db/schema/auth.ts`: tablas Drizzle `usuarios`, `sesiones`, `loginRateLimits`, `passwordResetTokens`, `simulatedOutbox` y sus tipos inferidos (`UsuarioRow`, `NewUsuarioRow`, `SesionRow`, etc.).
- `src/infrastructure/db/schema/audit.ts`: tabla Drizzle `registrosAuditoria` y tipos `RegistroAuditoriaRow`, `NewRegistroAuditoriaRow`.
- Re-exportar todo desde `src/infrastructure/db/schema/index.ts`.

### 3.3. Almacenamiento R2
No se añaden objetos en R2 en `SLICE-02`.

### 3.4. Seed sintético idempotente (`seeds/seed.sql`)
Actualizar `seeds/seed.sql` conservando `system_meta` (con `schema_version = '0002'`) e insertando con `INSERT OR IGNORE` los 3 usuarios sintéticos de demostración:

| ID fijo | Nombre | Email | Rol | Contraseña demo |
|---|---|---|---|---|
| `00000000-0000-4000-8000-000000000001` | `Elena Navarro` | `superadmin@turbineh.com` | `SUPERADMINISTRADOR` | `TurbineH!2026` |
| `00000000-0000-4000-8000-000000000002` | `Carlos Mendoza` | `admin@turbineh.com` | `ADMINISTRADOR` | `TurbineH!2026` |
| `00000000-0000-4000-8000-000000000003` | `Lucía Serrano` | `lector@turbineh.com` | `LECTOR` | `TurbineH!2026` |

> **Generación de `password_hash` en `seeds/seed.sql`:** precalcular los 3 hashes con el mismo algoritmo exacto (`PBKDF2-SHA256`, `100000` iteraciones, 32 bytes de salida, formato `pbkdf2_sha256$100000$<saltHex32>$<hashHex64>`) usando una sal sintética distinta por usuario, de modo que `npm run db:seed:local` funcione directamente en SQL puro y los 3 usuarios puedan iniciar sesión con `TurbineH!2026`. Añadir también un registro inicial `INSERT OR IGNORE` en `registros_auditoria` con `accion = 'SYSTEM_SEED_INITIALIZED'`, `entidad_afectada = 'Sistema'`.

---

## 4. Contratos REST (Hono) y validación (Zod)

### 4.1. Ampliación de errores estándar (`src/shared/schemas/common.ts` y `src/shared/errors.ts`)
- Añadir `'TOO_MANY_REQUESTS'` a `ApiErrorCodeSchema`.
- Añadir `429` a `AppErrorStatus` y clase `TooManyRequestsError extends AppError` (`code = 'TOO_MANY_REQUESTS'`, `statusCode = 429`).
- Añadir esquema de paginación reutilizable en `src/shared/schemas/common.ts`:
  - `PaginationQuerySchema`: `page` (entero ≥ 1, default `1`), `pageSize` (entero `1..100`, default `20`).
  - `PaginationMetaSchema`: `{ page, pageSize, totalItems, totalPages }`.

### 4.2. Tabla de endpoints (`/api/v1/*`)

| Método | Ruta | Auth | Roles permitidos | Comportamiento y códigos de respuesta |
|---|---|---|---|---|
| `GET` | `/api/v1/health` | Pública | Todos | Sin cambios respecto a `SLICE-01` (`200` / `503`). |
| `POST` | `/api/v1/auth/login` | Pública | — | Valida `@turbineh.com` + contraseña. `200` (set cookie `HttpOnly` + `{ user, permissions, session }`), `400` (Zod), `401` (credenciales inválidas o cuenta no `ACTIVA`), `429` (bloqueo temporal por intentos fallidos con `details.retryAfterSeconds`). |
| `POST` | `/api/v1/auth/logout` | Sesión | Todos | Invalida sesión actual (`LOGOUT`), borra cookie (`Max-Age=0`), audita. `200 { ok: true }`, `401`. |
| `GET` | `/api/v1/auth/me` | Sesión | Todos | Devuelve `{ user, permissions, session }`. `200`, `401` (sin sesión, inactiva o expirada). |
| `POST` | `/api/v1/auth/forgot-password` | Pública | — | Valida email `@turbineh.com`. Si el usuario existe y está `ACTIVA`, crea token de 1 solo uso (30 min) y registra correo en `simulated_outbox` + auditoría. **Siempre** responde `200 { message }` (anti-enumeración). `400` si formato inválido. |
| `POST` | `/api/v1/auth/reset-password` | Pública | — | Valida `{ token, newPassword }`. Verifica token no usado ni expirado, actualiza hash, marca `used_at`, revoca todas las sesiones activas del usuario (`PASSWORD_RESET`), limpia contadores de bloqueo y audita. `200 { ok: true }`, `400` (validación), `422` (token inválido/expirado/usado). |
| `GET` | `/api/v1/auth/dev-outbox` | Demo local | — | Solo operativo si `system_meta.environment === 'local-demo-synthetic'` (si no, `403`). Devuelve últimos 20 correos de `simulated_outbox` ordenados descendentemente (`200 { items }`). |
| `GET` | `/api/v1/users` | Sesión + Proxy | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | Listado paginado (`page`, `pageSize`, `search`, `rol`, `estadoCuenta`). `200 { items, pagination }`, `401`, `403`. |
| `POST` | `/api/v1/users` | Sesión + Proxy | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | Alta de usuario `@turbineh.com`. Crear `SUPERADMINISTRADOR` exige rol `SUPERADMINISTRADOR` (`403` si lo intenta un `ADMINISTRADOR`). `201 { user }`, `400`, `401`, `403`, `409` (email duplicado). |
| `GET` | `/api/v1/users/:id` | Sesión + Proxy | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | Detalle del usuario sin `passwordHash`. `200 { user }`, `401`, `403`, `404`. |
| `PATCH` | `/api/v1/users/:id` | Sesión + Proxy | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | Edita `nombre` y/o `rol`. Exige `version` (`409` si colisión optimista). Editar a o promover a `SUPERADMINISTRADOR` exige ser `SUPERADMINISTRADOR` (`403`). Impedir degradar al último `SUPERADMINISTRADOR` activo (`422`). `200 { user }`, `400`, `401`, `403`, `404`, `409`, `422`. |
| `POST` | `/api/v1/users/:id/deactivate` | Sesión + Proxy | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | Exige `{ motivo, version }`. Pasa a `DESACTIVADA`, fija `fecha_baja`, revoca todas sus sesiones (`ACCOUNT_DEACTIVATED`). Prohibido auto-desactivarse (`422`), desactivar un `SUPERADMINISTRADOR` siendo `ADMINISTRADOR` (`403`), o desactivar el último `SUPERADMINISTRADOR` activo (`422`). `200 { user }`, `400`, `401`, `403`, `404`, `409`, `422`. |
| `POST` | `/api/v1/users/:id/reactivate` | Sesión + Proxy | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | Exige `{ motivo, version }`. Pasa a `ACTIVA`, limpia `fecha_baja`, `locked_until` y `failed_login_attempts`. `200 { user }`, `400`, `401`, `403`, `404`, `409`, `422`. |
| `GET` | `/api/v1/audit` | Sesión + Proxy | `ADMINISTRADOR`, `SUPERADMINISTRADOR` | Consulta paginada *read-only* (`page`, `pageSize`, `accion`, `entidadAfectada`, `actorUsuarioId`, `desde`, `hasta`). `200 { items, pagination }`, `400`, `401`, `403`. |

> **Prohibiciones explícitas:** NO existen `DELETE /api/v1/users/:id` ni `PUT`/`PATCH`/`DELETE /api/v1/audit*` (deben devolver `404` o `405` por el router).

### 4.3. Esquemas Zod compartidos (`src/shared/schemas/`)
Crear dos archivos nuevos:
1. **`src/shared/schemas/auth.ts`**:
   - `RolSchema = z.enum(['LECTOR', 'ADMINISTRADOR', 'SUPERADMINISTRADOR'])`
   - `EstadoCuentaSchema = z.enum(['ACTIVA', 'SUSPENDIDA', 'BLOQUEADA', 'DESACTIVADA'])`
   - `CorporateEmailSchema`: `z.string().trim().toLowerCase().email('Introduzca un correo electrónico válido.').refine((v) => v.endsWith('@turbineh.com'), 'Solo se permiten cuentas corporativas @turbineh.com.')`
   - `StrongPasswordSchema`: mínimo 10 caracteres, máximo 128, al menos 1 mayúscula (`/[A-Z]/`), 1 minúscula (`/[a-z]/`) y 1 dígito (`/[0-9]/`), con mensajes claros en español.
   - `LoginRequestSchema`: `{ email: CorporateEmailSchema, password: z.string().min(1, 'La contraseña es obligatoria.').max(128) }`
   - `ForgotPasswordRequestSchema`: `{ email: CorporateEmailSchema }`
   - `ResetPasswordRequestSchema`: `{ token: z.string().min(16, 'El enlace de recuperación no es válido.'), newPassword: StrongPasswordSchema }`
   - `UserPublicSchema`: `{ id, nombre, email, rol, estadoCuenta, fechaBaja, version, createdAt, updatedAt }` (jamás incluye `passwordHash`).
   - `SessionInfoSchema`: `{ id, fechaInicio, ultimaActividad, fechaExpiracion }`
   - `AuthMeResponseSchema`: `{ user: UserPublicSchema, permissions: z.array(z.string()), session: SessionInfoSchema }`
   - `DevOutboxItemSchema` y `DevOutboxResponseSchema`.
2. **`src/shared/schemas/users.ts`** y **`src/shared/schemas/audit.ts`**:
   - `CreateUserRequestSchema`: `{ nombre: z.string().trim().min(2).max(120), email: CorporateEmailSchema, rol: RolSchema, password: StrongPasswordSchema }`
   - `UpdateUserRequestSchema`: `{ nombre?: z.string().trim().min(2).max(120), rol?: RolSchema, motivo?: z.string().trim().min(3).max(300), version: z.number().int().positive() }` (con `.refine` exigiendo al menos `nombre` o `rol`).
   - `UserStatusChangeRequestSchema`: `{ motivo: z.string().trim().min(5, 'Indique un motivo de al menos 5 caracteres.').max(300), version: z.number().int().positive() }`
   - `UsersListQuerySchema`: extiende `PaginationQuerySchema` con `search?`, `rol?`, `estadoCuenta?`.
   - `AuditListQuerySchema`: extiende `PaginationQuerySchema` con `accion?`, `entidadAfectada?`, `actorUsuarioId?`, `desde?` (ISO UTC), `hasta?` (ISO UTC).
   - `AuditEntrySchema` y `AuditListResponseSchema`.

---

## 5. Diseño de dominio, aplicación y Patrones GoF

### 5.1. Archivos a crear y modificar

| Capa | Ruta exacta | Responsabilidad |
|---|---|---|
| **Domain** | `src/domain/security/roles.ts` | Jerarquía inclusiva de roles (`Rol`, `RolLector`, `RolAdministrador`, `RolSuperadministrador`), catálogo `PERMISOS` y función factoría `createRol(nombre)`. |
| **Domain** | `src/domain/security/access-control.ts` | `AccessControlService`: punto único de decisión de permisos (`can`, `canManageTargetRole`), preparado con `ResourceScope` para `SLICE-03`. |
| **Domain** | `src/domain/security/auth-provider.ts` | Interfaz modular `IAuthProvider` (`NFR-44`), tipos `AuthCredentials`, `AuthResult` y reglas puras de política de bloqueo progresivo (`calculateLockoutDurationMs`) y caducidad de sesión (`evaluateSessionValidity`). |
| **Domain** | `src/domain/security/audit-actions.ts` | Constantes tipadas de acciones de auditoría (`AUDIT_ACTIONS`) y helper `sanitizeAuditPayload` (elimina cualquier campo sensible). |
| **Application** | `src/application/events/domain-event.ts` | Interfaces `DomainEvent`, `IDomainEventObserver` e `IDomainEventBus`. |
| **Application** | `src/application/events/domain-event-bus.ts` | `DomainEventBus` (Patrón **Observer**): registro de observadores y publicación secuencial/determinista. |
| **Application** | `src/application/events/auditoria-observer.ts` | `AuditoriaObserver` (Patrón **Observer**): persiste eventos de dominio en `IAuditRepository`. |
| **Application** | `src/application/security/auth-service.ts` | Casos de uso de login, logout, validación de sesión, forgot-password y reset-password. |
| **Application** | `src/application/security/user-management-service.ts` | Interfaz `IUserManagementService` + implementación real `UserManagementService` (alta, consulta, edición optimista, desactivación y reactivación). |
| **Application** | `src/application/security/authorization-proxy.ts` | `AuthorizationServiceProxy` (Patrón **Proxy**): envuelve `IUserManagementService` y `IAuditQueryService`, verifica permisos en `AccessControlService` y publica `AuthorizationDenied` antes de lanzar `ForbiddenError`. |
| **Infrastructure** | `src/infrastructure/security/crypto.ts` | Web Crypto API: `hashPassword`, `verifyPassword` (`PBKDF2-SHA256`, 100.000 iteraciones), `generateOpaqueToken`, `sha256Hex`, `timingSafeEqualHex`. |
| **Infrastructure** | `src/infrastructure/security/password-auth-provider.ts` | Implementación `PasswordAuthProvider implements IAuthProvider`. |
| **Infrastructure** | `src/infrastructure/db/schema/auth.ts` y `audit.ts` | Esquemas Drizzle de D1. |
| **Infrastructure** | `src/infrastructure/db/repositories/user-repository.ts` | Consultas Drizzle para `usuarios` (con `WHERE id = ? AND version = ?` en actualizaciones). |
| **Infrastructure** | `src/infrastructure/db/repositories/session-repository.ts` | Consultas Drizzle para `sesiones`, `login_rate_limits`, `password_reset_tokens` y `simulated_outbox`. |
| **Infrastructure** | `src/infrastructure/db/repositories/audit-repository.ts` | `AuditRepository` estrictamente *append-only* (`append` y `findPaginated`). |
| **Worker** | `src/worker/types.ts` | Ampliar `AppEnv['Variables']` con `auth?: AuthContext`. |
| **Worker** | `src/worker/middleware/authSession.ts` | Lee cookie `invoiceh_session`, valida sesión (activa, inactividad, expiración, estado de usuario), actualiza `ultima_actividad` y rellena `c.set('auth', ...)`. |
| **Worker** | `src/worker/routes/auth.ts`, `users.ts`, `audit.ts` | Endpoints REST conectando con `AuthService` y `AuthorizationServiceProxy`. |
| **Worker** | `src/worker/app.ts` | Montar `/api/v1/auth`, `/api/v1/users` y `/api/v1/audit`. |

### 5.2. Especificación concreta de los Patrones GoF

#### A. Patrón **Proxy** (`AuthorizationServiceProxy`)
- **Jerarquía de roles (`src/domain/security/roles.ts`):**
  ```ts
  export type RolNombre = 'LECTOR' | 'ADMINISTRADOR' | 'SUPERADMINISTRADOR';

  export const PERMISOS = {
    SYSTEM_HEALTH_READ: 'system.health.read',
    SESSION_SELF_READ: 'session.self.read',
    USERS_READ: 'users.read',
    USERS_CREATE: 'users.create',
    USERS_UPDATE: 'users.update',
    USERS_DEACTIVATE: 'users.deactivate',
    USERS_MANAGE_SUPERADMIN: 'users.manage_superadmin',
    AUDIT_READ: 'audit.read',
  } as const;

  export type PermisoCodigo = (typeof PERMISOS)[keyof typeof PERMISOS];

  export abstract class Rol {
    abstract readonly nombre: RolNombre;
    abstract readonly nivelAutoridad: 1 | 2 | 3;
    abstract getPermisos(): ReadonlySet<PermisoCodigo>;

    tienePermiso(permiso: PermisoCodigo): boolean {
      return this.getPermisos().has(permiso);
    }
  }

  export class RolLector extends Rol {
    readonly nombre: RolNombre = 'LECTOR';
    readonly nivelAutoridad: 1 | 2 | 3 = 1;
    getPermisos(): ReadonlySet<PermisoCodigo> {
      return new Set<PermisoCodigo>([
        PERMISOS.SYSTEM_HEALTH_READ,
        PERMISOS.SESSION_SELF_READ,
      ]);
    }
  }

  export class RolAdministrador extends RolLector {
    override readonly nombre: RolNombre = 'ADMINISTRADOR';
    override readonly nivelAutoridad: 1 | 2 | 3 = 2;
    override getPermisos(): ReadonlySet<PermisoCodigo> {
      return new Set<PermisoCodigo>([
        ...super.getPermisos(),
        PERMISOS.USERS_READ,
        PERMISOS.USERS_CREATE,
        PERMISOS.USERS_UPDATE,
        PERMISOS.USERS_DEACTIVATE,
        PERMISOS.AUDIT_READ,
      ]);
    }
  }

  export class RolSuperadministrador extends RolAdministrador {
    override readonly nombre: RolNombre = 'SUPERADMINISTRADOR';
    override readonly nivelAutoridad: 1 | 2 | 3 = 3;
    override getPermisos(): ReadonlySet<PermisoCodigo> {
      return new Set<PermisoCodigo>([
        ...super.getPermisos(),
        PERMISOS.USERS_MANAGE_SUPERADMIN,
      ]);
    }
  }
  ```
- **`AuthorizationServiceProxy` (`src/application/security/authorization-proxy.ts`):**
  - Implementa `IUserManagementService` y `IAuditQueryService` (o dos proxies que comparten el mismo `AccessControlService` y `DomainEventBus`).
  - Antes de delegar al servicio real:
    1. Comprueba el permiso requerido en `AccessControlService`.
    2. Para operaciones que afectan a un usuario `SUPERADMINISTRADOR` (crear con rol `SUPERADMINISTRADOR`, cambiar hacia/desde `SUPERADMINISTRADOR`, desactivar/reactivar un `SUPERADMINISTRADOR`), exige además `PERMISOS.USERS_MANAGE_SUPERADMIN`.
    3. Si la decisión es denegada: publica evento `AUTHZ_DENIED` en `DomainEventBus` (con `actor`, `permisoRequerido`, `entidadAfectada`, `entidadId`, `requestId`) y lanza `new ForbiddenError(...)`.
  - Ninguna ruta HTTP llama directamente a `UserManagementService` ni a `AuditRepository.findPaginated`: **siempre** pasan por `AuthorizationServiceProxy` (`NFR-45`).

#### B. Patrón **Observer** (`DomainEventBus` + `AuditoriaObserver`)
- `DomainEventBus.publish(event)` ejecuta en orden cada observador registrado cuyo `supports(event.type)` sea `true`.
- `AuditoriaObserver` se suscribe a todos los eventos auditables del módulo 1:
  - `AUTH_LOGIN_SUCCESS`, `AUTH_LOGIN_FAILED`, `AUTH_ACCOUNT_LOCKED`, `AUTH_LOGOUT`, `AUTH_SESSION_EXPIRED`, `AUTH_PASSWORD_RESET_REQUESTED`, `AUTH_PASSWORD_RESET_COMPLETED`
  - `USER_CREATED`, `USER_UPDATED`, `USER_ROLE_CHANGED`, `USER_DEACTIVATED`, `USER_REACTIVATED`
  - `AUTHZ_DENIED`
- Antes de persistir en `registros_auditoria`, `AuditoriaObserver` pasa `valorAnterior` y `valorNuevo` por `sanitizeAuditPayload()` para garantizar que jamás se almacenen contraseñas ni tokens en texto plano o hash.

### 5.3. Reglas de negocio deterministas críticas
1. **Dominio corporativo (`FR-01`):** cualquier correo que no termine en `@turbineh.com` tras `trim().toLowerCase()` es rechazado con `400 VALIDATION_ERROR`.
2. **Caducidad de sesión (`FR-18`):**
   - `INACTIVITY_LIMIT_MS = 30 * 60 * 1000` (30 min).
   - `ABSOLUTE_TTL_MS = 8 * 60 * 60 * 1000` (8 h).
   - En cada petición autenticada, `evaluateSessionValidity(session, userEstado, nowMs)` verifica en este orden: (a) `session.activa === 1`, (b) `userEstado === 'ACTIVA'`, (c) `nowMs <= Date.parse(session.fechaExpiracion)`, (d) `nowMs - Date.parse(session.ultimaActividad) <= INACTIVITY_LIMIT_MS`.
   - Si falla cualquiera, la sesión se marca `activa = 0` con su `motivo_cierre` exacto, se emite `AUTH_SESSION_EXPIRED` y se responde `401 UNAUTHORIZED` con cabecera `Set-Cookie` limpiando `invoiceh_session`.
3. **Bloqueo progresivo (`FR-19`):**
   - `calculateLockoutDurationMs(failedAttemptsAfterIncrement)`:
     - `< 5` → `0` (sin bloqueo).
     - `=== 5` → `15 * 60 * 1000` (15 min).
     - `6..9` → `30 * 60 * 1000` (30 min).
     - `>= 10` → `60 * 60 * 1000` (60 min).
   - Se aplica tanto a `usuarios` (si el correo existe) como a `login_rate_limits` con `scope_key = "ip:<ip>"` (umbral IP: 15 fallos en ventana de 15 min → bloqueo de 15 min).
   - Login exitoso reinicia `failed_login_attempts = 0` y `locked_until = null`.
4. **Reglas de desactivación y último Superadministrador (`RB-27`):**
   - Prohibido desactivarse a sí mismo (`actor.id === target.id` → `422`).
   - Prohibido desactivar o degradar de rol al último usuario `SUPERADMINISTRADOR` con `estado_cuenta = 'ACTIVA'` (`422`).
   - Al desactivar un usuario, en la misma operación se revocan todas sus sesiones activas (`activa = 0`, `motivo_cierre = 'ACCOUNT_DEACTIVATED'`).
5. **Concurrencia optimista (`version`):**
   - `PATCH /api/v1/users/:id`, `POST /api/v1/users/:id/deactivate` y `POST /api/v1/users/:id/reactivate` ejecutan `UPDATE usuarios SET ..., version = version + 1 WHERE id = ? AND version = ?`. Si `changes === 0` y el usuario existe, devuelven `409 Conflict`.

---

## 6. Interfaz de usuario (React + Tailwind CSS)

### 6.1. Rutas y flujo de navegación (`src/client/App.tsx`)
- **Rutas públicas (sin barra lateral):**
  - `/login` (`LoginPage.tsx`): formulario de correo `@turbineh.com` y contraseña, validación inline sin perder el correo en caso de error, alerta clara ante bloqueo `429` (mostrando tiempo restante), enlace a «¿Ha olvidado su contraseña?» y tarjeta discreta «Credenciales de demostración (entorno sintético)» con los 3 roles.
  - `/forgot-password` (`ForgotPasswordPage.tsx`): formulario de solicitud de recuperación + panel desplegable «Bandeja de salida simulada (Demo local)» que consulta `GET /api/v1/auth/dev-outbox` y muestra enlace directo a `/reset-password?token=...`.
  - `/reset-password` (`ResetPasswordPage.tsx`): lee `token` de query string, solicita nueva contraseña y confirmación, valida requisitos de fortaleza en tiempo real y redirige a `/login` tras éxito.
- **Rutas protegidas (`RequireAuth` + `Layout.tsx`):**
  - `/` (`HealthPage.tsx`): accesible para los 3 roles (`LECTOR`, `ADMINISTRADOR`, `SUPERADMINISTRADOR`).
  - `/usuarios` (`UsersPage.tsx`): protegida por permiso `users.read`. Si un `LECTOR` accede manualmente por URL, muestra vista controlada de acceso denegado (`403`) con enlace de vuelta al inicio.
  - `/auditoria` (`AuditLogPage.tsx`): protegida por permiso `audit.read` (solo lectura).

### 6.2. Requisitos de las vistas y permisos en UI
- **`Layout.tsx`:**
  - Mostrar en la barra superior (y en el cajón móvil) el nombre del usuario autenticado, su badge de rol (`Lector`, `Administrador`, `Superadministrador`) y el botón «Cerrar sesión».
  - En el menú lateral, mostrar y habilitar **Usuarios** (`/usuarios`) y **Auditoría** (`/auditoria`) únicamente si `hasPermission('users.read')` / `hasPermission('audit.read')`. Mantener el resto de módulos futuros marcados como «Próx.».
- **`UsersPage.tsx`:**
  - Tabla responsive (en móvil tarjetas apiladas o tabla con scroll limpio sin depender de hover) con paginación en servidor, buscador por nombre/email y filtros por rol y estado.
  - Botón «Nuevo usuario» (modal con validación Zod en cliente + servidor; la opción `SUPERADMINISTRADOR` solo se habilita si el usuario autenticado tiene `users.manage_superadmin`).
  - Acción «Editar» (nombre/rol, enviando `version`, manejando `409 Conflict` con aviso para recargar) y acción «Desactivar» / «Reactivar» con **modal de confirmación explícita y campo obligatorio de motivo** (ocultando/deshabilitando desactivar sobre el propio usuario).
  - Estados obligatorios: carga (*skeleton*/spinner), lista vacía con mensaje claro, y alerta de error sin perder los datos del formulario.
- **`AuditLogPage.tsx`:**
  - Tabla de solo lectura paginada en servidor con fecha/hora UTC (y conversión local legible en tooltip/subtexto), actor (email + rol), acción (badge semántico), entidad afectada, motivo y botón «Ver detalle» para inspeccionar `valorAnterior` y `valorNuevo` en JSON formateado.
  - Filtros por acción, entidad afectada y rango de fechas. Sin botones de edición ni borrado (`RB-28`).

---

## 7. Definition of Done (DoD)

El slice `SLICE-02` solo se considerará **COMPLETADO** cuando se verifiquen el 100 % de los siguientes puntos:

- [ ] **Migración D1 y seed:** `migrations/0002_auth_rbac_audit.sql` creada con todas las tablas, índices y triggers de inmutabilidad en `registros_auditoria`; `npm run db:migrate:local` y `npm run db:seed:local` se ejecutan limpiamente y son re-ejecutables sin error.
- [ ] **Criptografía Workers-native:** `PBKDF2-SHA256` (100.000 iteraciones) y `SHA-256` implementados únicamente con Web Crypto API (cero dependencias nativas de Node).
- [ ] **Patrones GoF reales:** `Rol`/`RolLector`/`RolAdministrador`/`RolSuperadministrador`, `AccessControlService`, `AuthorizationServiceProxy` (**Proxy**) y `DomainEventBus` + `AuditoriaObserver` (**Observer**) implementados con responsabilidades reales; ninguna ruta de `/users` ni `/audit` salta el proxy.
- [ ] **Modularidad 2FA (`NFR-44`):** `IAuthProvider` y `PasswordAuthProvider` implementados desacoplando la verificación de credenciales del esquema de `usuarios`.
- [ ] **Inmutabilidad de auditoría (`RB-28`):** `AuditRepository` sin métodos `update`/`delete` y triggers SQLite probados con error real al intentar `UPDATE` o `DELETE` directo en D1.
- [ ] **Seguridad de sesiones y fuerza bruta (`FR-18`, `FR-19`, `FR-72`):** cookie `HttpOnly`, expiración por inactividad (30 min) y absoluta (8 h), bloqueo progresivo (`429`) y recuperación de contraseña por token de un solo uso con bandeja simulada funcionando de extremo a extremo.
- [ ] **Concurrencia optimista y sin borrado físico (`RB-27`):** `409 Conflict` ante colisión de `version` en edición/desactivación de usuarios; desactivación revoca sesiones activas y conserva auditoría intacta.
- [ ] **UI completa y responsive:** `/login`, `/forgot-password`, `/reset-password`, `/usuarios`, `/auditoria` y `Layout` autenticado operativos en escritorio y móvil, con estados de carga, vacío, error y confirmación explícita.
- [ ] **Calidad y cero regresiones:**
  - `npm run typecheck` termina con 0 errores.
  - `npm test` pasa al 100 % (todos los tests de `SLICE-01` + nuevos tests unitarios y de integración de `SLICE-02`).
  - `npm run build` compila limpio.

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios de dominio (`tests/domain/security/`)

1. **`tests/domain/security/roles.test.ts`:**
   - Herencia inclusiva `RB-01`: `RolLector` < `RolAdministrador` < `RolSuperadministrador` (niveles `1 < 2 < 3`).
   - Todo permiso de `RolLector` está contenido en `RolAdministrador`, y todo permiso de `RolAdministrador` está contenido en `RolSuperadministrador`.
   - `RolLector` no tiene `users.read` ni `audit.read`; `RolAdministrador` tiene `users.create` pero NO `users.manage_superadmin`; `RolSuperadministrador` sí tiene `users.manage_superadmin`.
2. **`tests/domain/security/auth-policies.test.ts`:**
   - Validación de dominio `@turbineh.com`: acepta `Usuario@TurbineH.com` (normalizado), rechaza `user@gmail.com`, `user@turbineh.com.evil.test`, `user@sub.turbineh.com` y cadenas vacías.
   - Política de bloqueo progresivo `calculateLockoutDurationMs`: `1..4` → `0`, `5` → `15 min`, `6..9` → `30 min`, `10` y `15` → `60 min`.
   - Política de validez de sesión `evaluateSessionValidity`:
     - Activa dentro de ventana (inactividad = 29m59s, absoluta = 7h59m) → válida.
     - Borde exacto de inactividad (`30m00s + 1ms`) → `INACTIVITY_TIMEOUT`.
     - Borde exacto de expiración absoluta (`8h00m + 1ms`) aunque haya actividad reciente → `ABSOLUTE_EXPIRY`.
     - Usuario en estado `DESACTIVADA` o `BLOQUEADA` → `ACCOUNT_DEACTIVATED`.
   - `sanitizeAuditPayload`: elimina recursivamente `password`, `passwordHash`, `password_hash`, `token`, `tokenHash`, `token_hash`.
3. **`tests/domain/security/crypto.test.ts`:**
   - `hashPassword` genera formato `pbkdf2_sha256$100000$<32hex>$<64hex>` con sales distintas en dos llamadas para la misma contraseña.
   - `verifyPassword` devuelve `true` con la contraseña correcta y `false` con contraseña distinta, hash corrupto o algoritmo desconocido.
   - `timingSafeEqualHex` devuelve `true` para cadenas iguales y `false` para distinta longitud o distinto contenido.
4. **`tests/domain/security/observer-and-proxy.test.ts`:**
   - `DomainEventBus` notifica a múltiples observadores suscritos y omite observadores cuyo `supports()` es `false`.
   - `AuthorizationServiceProxy` delega al servicio real cuando `AccessControlService` autoriza, y cuando deniega NO invoca el servicio real, publica evento `AUTHZ_DENIED` y lanza `ForbiddenError`.

### 8.2. Tests de integración Workers + D1 (`tests/integration/`)

1. **`tests/integration/auth.test.ts`:**
   - Login exitoso con los 3 usuarios del seed (`superadmin@turbineh.com`, `admin@turbineh.com`, `lector@turbineh.com` + `TurbineH!2026`): devuelve `200`, fija cookie `HttpOnly` + `SameSite=Lax`, crea fila en `sesiones` (con `token_hash`, nunca token en claro) y registra `AUTH_LOGIN_SUCCESS` en `registros_auditoria`.
   - Login con correo no corporativo (`externo@gmail.com`) → `400 VALIDATION_ERROR`.
   - Login con contraseña incorrecta → `401 UNAUTHORIZED` y registra `AUTH_LOGIN_FAILED`.
   - **Fuerza bruta (`FR-19`):** 5 intentos fallidos consecutivos bloquean la cuenta → el 5.º o 6.º intento devuelve `429 TOO_MANY_REQUESTS` con `retryAfterSeconds > 0` y registra `AUTH_ACCOUNT_LOCKED`, incluso si luego se envía la contraseña correcta mientras `locked_until` está vigente.
   - `GET /api/v1/auth/me` con cookie válida devuelve usuario y lista de permisos heredados; sin cookie devuelve `401`.
   - **Expiración por inactividad (`FR-18`):** retrasar `sesiones.ultima_actividad` en D1 a `-31 minutos` → `GET /api/v1/auth/me` devuelve `401`, marca `sesiones.activa = 0` con `motivo_cierre = 'INACTIVITY_TIMEOUT'` y registra `AUTH_SESSION_EXPIRED`.
   - **Logout:** `POST /api/v1/auth/logout` invalida la sesión en D1, limpia cookie y reutilizar la cookie anterior devuelve `401`.
   - **Recuperación de contraseña (`FR-72`):** `POST /api/v1/auth/forgot-password` devuelve `200` tanto para correo existente como inexistente (anti-enumeración); para el existente crea correo en `simulated_outbox`; `POST /api/v1/auth/reset-password` cambia la contraseña, invalida sesiones previas (`PASSWORD_RESET`), rechaza reutilizar el mismo token (`422`) y permite login con la nueva contraseña.
2. **`tests/integration/users-rbac.test.ts`:**
   - **Matriz RBAC (`RB-01`, `NFR-45`):**
     - `LECTOR` en `GET /api/v1/users`, `POST /api/v1/users` y `GET /api/v1/audit` → `403 FORBIDDEN` + registro `AUTHZ_DENIED` en `registros_auditoria`.
     - `ADMINISTRADOR` puede listar, crear `LECTOR` y `ADMINISTRADOR`, editar y desactivar `LECTOR` (`200`/`201`).
     - `ADMINISTRADOR` intentando crear, editar o desactivar un `SUPERADMINISTRADOR` → `403 FORBIDDEN` + `AUTHZ_DENIED`.
     - `SUPERADMINISTRADOR` puede crear y gestionar otro `SUPERADMINISTRADOR`.
   - **Reglas de integridad y concurrencia:**
     - Email duplicado al crear usuario → `409 CONFLICT`.
     - Colisión optimista (`version` desactualizada en `PATCH /api/v1/users/:id`) → `409 CONFLICT`.
     - Auto-desactivación (`actor.id === target.id`) → `422 UNPROCESSABLE_ENTITY`.
     - Intentar desactivar o degradar al último `SUPERADMINISTRADOR` activo → `422 UNPROCESSABLE_ENTITY`.
     - Desactivar un usuario con sesión abierta (`RB-27`): la cuenta pasa a `DESACTIVADA` (no se borra de D1), su sesión queda revocada inmediatamente (`401` en su siguiente petición) y sus registros previos en `registros_auditoria` permanecen intactos.
     - Reactivar el usuario devuelve el acceso y registra `USER_REACTIVATED`.
   - **Paginación en servidor (`NFR-46`):** verificar `page=1&pageSize=2` y `page=2&pageSize=2` con `totalItems` y `totalPages` exactos.
3. **`tests/integration/audit-immutability.test.ts`:**
   - `GET /api/v1/audit` con `ADMINISTRADOR` y `SUPERADMINISTRADOR` devuelve eventos paginados y filtrables por `accion` y `entidadAfectada`.
   - Ningún registro de auditoría contiene `passwordHash`, `password` ni tokens en `valor_anterior` / `valor_nuevo`.
   - **Inmutabilidad a nivel SQLite (`RB-28`):** ejecutar directamente `UPDATE registros_auditoria SET motivo = 'tampered'` y `DELETE FROM registros_auditoria` sobre `env.DB` **debe lanzar error** por los triggers `trg_registros_auditoria_no_update` y `trg_registros_auditoria_no_delete`.
   - `DELETE /api/v1/audit/1` y `PATCH /api/v1/audit/1` devuelven `404`.

### 8.3. Guion breve de verificación manual en local (`npm run dev`)
1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Abrir la app en el navegador: comprobar redirección automática a `/login`.
3. Probar login fallido con `prueba@gmail.com` (error de dominio `@turbineh.com` sin borrar el campo) y 5 intentos fallidos con `lector@turbineh.com` (mensaje de bloqueo temporal).
4. Iniciar sesión como `lector@turbineh.com` / `TurbineH!2026` (o tras esperar/usar `admin@turbineh.com`): comprobar que `Lector` solo ve «Estado del Sistema» y que acceder a `/usuarios` muestra aviso `403`.
5. Cerrar sesión e iniciar como `admin@turbineh.com` / `TurbineH!2026`: entrar en `/usuarios`, crear un usuario nuevo `@turbineh.com`, editarlo, desactivarlo indicando motivo y verificar los eventos registrados en `/auditoria` (incluyendo el detalle JSON).
6. Probar «¿Ha olvidado su contraseña?» en `/forgot-password`, abrir el panel de bandeja simulada local, seguir el enlace a `/reset-password` y completar el cambio de contraseña.
7. Verificar diseño responsive en vista móvil (375px) abriendo el cajón de navegación y comprobando la visibilidad del usuario y el botón de cierre de sesión.
