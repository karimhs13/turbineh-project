# SLICE-01 — Walking Skeleton & Infraestructura base

## 1. Cabecera y metadatos

| Campo | Valor |
|---|---|
| **Slice** | `SLICE-01` — Walking Skeleton & Infraestructura base |
| **Dependencias previas** | Ninguna (slice fundacional) |
| **Módulos UML cubiertos** | Base transversal (prepara la estructura modular para los 7 módulos del UML) |
| **Requisitos y reglas trazados** | `FR-20` (base de tests de lógica económica), `NFR-02`, `NFR-03`, `NFR-06`, `NFR-07`, `NFR-08`, `NFR-09`, `NFR-11`, `NFR-12`, `NFR-13`, `NFR-22`, `NFR-27`, `NFR-29`, `NFR-30`, `A-01`, `A-07`, `A-08` |
| **Patrones GoF en este slice** | Ninguno *(no se introducen patrones «de adorno»; los patrones GoF comienzan en `SLICE-02` donde resuelven responsabilidades reales del dominio)* |

---

## 2. Objetivo, alcance exacto y exclusiones

### 2.1. Objetivo
Dejar completamente operativo el esqueleto mínimo ejecutable (*Walking Skeleton*) de **InvoiceH** en local sobre **Cloudflare Workers** (`@cloudflare/vite-plugin`), con **React 19 + Tailwind CSS**, **Hono** (`/api/v1/health`), **Cloudflare D1 (SQLite + Drizzle ORM)**, **Cloudflare R2**, utilidades económicas y temporales compartidas de precisión fija (`money.ts` y `datetime.ts`), manejo centralizado de errores, logs estructurados en JSON y suite automatizada de pruebas **Vitest** (unitarias y de integración en runtime de Workers).

Al terminar este slice, cualquier desarrollador puede ejecutar:
```bash
npm install
npm run db:migrate:local
npm run db:seed:local
npm run dev
npm run typecheck
npm test
npm run build
```
y comprobar de extremo a extremo la aplicación web conectada a D1 y R2 locales.

### 2.2. Qué entra exactamente en `SLICE-01`
1. **Bootstrap del proyecto y configuración estricta:**
   - `package.json` con todos los scripts estándar definidos en `AGENTS.md`.
   - `tsconfig.json` en modo estricto (`strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: false` o documentado, `noImplicitReturns: true`, `noFallthroughCasesInSwitch: true`).
   - `.gitignore` (incluyendo `.wrangler/`, `.dev.vars`, `dist/`, `node_modules/`, `coverage/`) y `.dev.vars.example` (sin secretos reales).
   - `wrangler.jsonc` con bindings `DB` (D1), `STORAGE` (R2), `assets` (Workers Static Assets con `not_found_handling: "single-page-application"` y `run_worker_first: ["/api/*"]`), `triggers.crons` (`["0 2 * * *"]`), `compatibility_date: "2026-12-10"` y `observability` (`enabled: true` y `traces.enabled: true`).
   - `vite.config.ts` con `@cloudflare/vite-plugin`, `@vitejs/plugin-react` y `@tailwindcss/vite`.
   - `drizzle.config.ts` apuntando a `src/infrastructure/db/schema` y `migrations/`.
   - Generación de tipos `worker-configuration.d.ts` mediante `npx wrangler types`.
2. **Esqueleto de carpetas por capas** según `docs/ARCHITECTURE.md` (`src/client/`, `src/worker/`, `src/domain/`, `src/application/`, `src/infrastructure/`, `src/shared/`, `migrations/`, `seeds/`, `tests/`).
3. **Persistencia base D1 y seed idempotente:**
   - Migración `migrations/0001_init_system.sql` con la tabla técnica `system_meta`.
   - Esquema Drizzle en `src/infrastructure/db/schema/system.ts` y factoría de cliente Drizzle en `src/infrastructure/db/client.ts`.
   - Seed inicial idempotente `seeds/seed.sql` que registra metadatos de entorno sintético (`app_env = 'local-demo'`, `schema_version = '0001'`).
4. **Utilidades compartidas críticas (`src/shared/`):**
   - `src/shared/money.ts`: aritmética financiera entera en céntimos (`Cents`) y puntos básicos (`BasisPoints`), redondeo determinista *half-away-from-zero*, parseo seguro de decimales sin coma flotante y formateo monetario.
   - `src/shared/datetime.ts`: fechas UTC ISO-8601 (`UtcIsoString`) separadas de fechas contables (`BusinessDate`, `YYYY-MM-DD`), validación estricta de calendario gregoriano (incluidos años bisiestos) y aritmética de días sin efecto DST.
   - `src/shared/errors.ts`: jerarquía de errores de aplicación con códigos HTTP y códigos máquina.
   - `src/shared/schemas/common.ts` y `src/shared/schemas/health.ts`: esquemas Zod del sobre estándar de error (`ApiErrorSchema`) y del endpoint de salud (`HealthResponseSchema`).
5. **Backend Hono y Worker entrypoint (`src/worker/`):**
   - `src/worker/app.ts` y `src/worker/index.ts` exportando `{ fetch, scheduled }`.
   - Middleware `src/worker/middleware/structuredLogger.ts`: genera `requestId` (`crypto.randomUUID()`), lo expone en cabecera `X-Request-Id` y escribe un log JSON estructurado por petición (método, ruta, status, duración en ms, `requestId`).
   - Middleware `src/worker/middleware/errorHandler.ts`: traduce `AppError`, `ZodError` y errores inesperados al sobre JSON estándar sin filtrar stack traces en respuesta.
   - Ruta `GET /api/v1/health` verificando conectividad real con `env.DB` (D1) y `env.STORAGE` (R2).
   - Fallback explícito `404` JSON para rutas inexistentes bajo `/api/*`.
   - Handler `scheduled()` stub que emite un log JSON estructurado indicando ejecución del cron (preparado para `SLICE-08`).
6. **Frontend React 19 + React Router + Tailwind CSS (`src/client/`):**
   - Layout responsive (barra lateral en escritorio + cajón desplegable en móvil) con identidad visual sobria de **InvoiceH (TurbineH)** y navegación preparada para los módulos futuros (marcados claramente como «Próximamente»).
   - Cliente HTTP tipado (`src/client/api/client.ts`) con validación de respuesta y manejo estructurado de errores.
   - Vista principal `/` (**Estado del Sistema / Inicio**) que consulta `GET /api/v1/health`, muestra los indicadores de API, D1 y R2, estados de carga y error con botón «Reintentar», y una tarjeta de verificación rápida del motor de formato monetario/UTC.
7. **Infraestructura de pruebas Vitest (`tests/`):**
   - `vitest.config.ts` para pruebas unitarias puras (`tests/domain/`, `tests/shared/`).
   - `vitest.workers.config.ts` con `@cloudflare/vitest-pool-workers` para pruebas de integración reales contra D1 y R2 en el runtime de Workers (`tests/integration/`).

### 2.3. Qué queda explícitamente FUERA de `SLICE-01`
- **NO** implementar autenticación, login `@turbineh.com`, contraseñas, sesiones, cookies `HttpOnly`, usuarios, roles RBAC ni tabla `RegistroAuditoria` (corresponde a `SLICE-02`).
- **NO** crear tablas de negocio de clientes, contactos, planes, suscripciones, facturas, pagos, incidencias o notificaciones (`SLICE-03` a `SLICE-12`).
- **NO** instalar ni integrar `pdf-lib` para generación de facturas todavía (`SLICE-06`).
- **NO** implementar simuladores de Email, WhatsApp o Pasarela bancaria (`SLICE-07` y `SLICE-09`).
- **NO** añadir lógica de facturación o recordatorios dentro de `scheduled()` (`SLICE-08`).
- **NO** usar Cloudflare Pages ni configuraciones de Node-only (`fs`, `path` en runtime del Worker, SQLite nativo `better-sqlite3`, Docker).

---

## 3. Modelo de datos, migración D1 y almacenamiento R2

### 3.1. Migración SQL (`migrations/0001_init_system.sql`)

```sql
-- Migración inicial: metadatos técnicos del sistema para verificación de D1 y control de entorno sintético
CREATE TABLE IF NOT EXISTS system_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

**Convenciones obligatorias en esta tabla:**
- `updated_at`: formato ISO-8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`).
- Sin datos personales ni de negocio.

### 3.2. Esquema Drizzle (`src/infrastructure/db/schema/system.ts` e índice `src/infrastructure/db/schema/index.ts`)

```ts
// src/infrastructure/db/schema/system.ts
import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const systemMeta = sqliteTable('system_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type SystemMetaRow = typeof systemMeta.$inferSelect;
export type NewSystemMetaRow = typeof systemMeta.$inferInsert;
```

`src/infrastructure/db/client.ts` exportará:
```ts
import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';

export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type AppDatabase = ReturnType<typeof createDb>;
```

### 3.3. Reglas de almacenamiento R2 (`env.STORAGE`)
- En `SLICE-01` **no se escriben objetos permanentes** en R2 desde la aplicación en uso normal.
- El endpoint `GET /api/v1/health` verifica la disponibilidad del binding `env.STORAGE` ejecutando una operación de solo lectura de bajo coste: `await env.STORAGE.list({ limit: 1 })`.
- Los prefijos oficiales de R2 (`invoices/`, `attachments/`, `gestoria/`, `backups/`, `tmp/reports/`) se declaran como constantes en `src/infrastructure/storage/prefixes.ts` para su reutilización consistente a partir de `SLICE-06`.

### 3.4. Datos sintéticos de seed (`seeds/seed.sql`)
Debe ser **100 % idempotente** (`INSERT OR REPLACE`) para poder re-ejecutarse sin errores:

```sql
INSERT OR REPLACE INTO system_meta (key, value, updated_at) VALUES
  ('schema_version', '0001', '2026-12-10T00:00:00.000Z'),
  ('environment', 'local-demo-synthetic', '2026-12-10T00:00:00.000Z'),
  ('issuer_code', 'TURBINEH', '2026-12-10T00:00:00.000Z');
```

---

## 4. Contratos REST (Hono) y validación (Zod)

### 4.1. Tabla de endpoints

| Método | Ruta | Acceso / Rol | Descripción | Códigos HTTP |
|---|---|---|---|---|
| `GET` | `/api/v1/health` | Público *(diagnóstico técnico sin datos sensibles)* | Verifica el estado del Worker, conectividad real con D1 (`system_meta`) y conectividad real con R2 (`STORAGE.list`). | `200`, `503` |
| `*` | `/api/*` *(no coincidente)* | Público | Respuesta JSON estándar para rutas API inexistentes (evita que devuelva `index.html`). | `404` |

### 4.2. Esquemas Zod compartidos (`src/shared/schemas/`)

#### `src/shared/schemas/common.ts`
```ts
import { z } from 'zod';

export const ApiErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'UNPROCESSABLE_ENTITY',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
]);

export const ApiErrorResponseSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    message: z.string().min(1),
    requestId: z.string().min(1),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});

export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
```

#### `src/shared/schemas/health.ts`
```ts
import { z } from 'zod';

export const ComponentCheckSchema = z.object({
  status: z.enum(['ok', 'error']),
  latencyMs: z.number().int().nonnegative(),
  schemaVersion: z.string().nullable().optional(),
  error: z.string().optional(),
});

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.literal('invoiceh'),
  version: z.string().min(1),
  timestamp: z.string().datetime(),
  checks: z.object({
    d1: ComponentCheckSchema,
    r2: ComponentCheckSchema,
  }),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;
```

### 4.3. Cabeceras y semántica HTTP obligatoria
- Toda respuesta bajo `/api/*` incluye `X-Request-Id: <uuid>` y `Content-Type: application/json; charset=utf-8`.
- `GET /api/v1/health` devuelve:
  - `200 OK` con `status: "ok"` si tanto `checks.d1.status === "ok"` como `checks.r2.status === "ok"`.
  - `503 Service Unavailable` con `status: "degraded"` si falla D1 o R2, detallando qué componente falló sin exponer secretos ni stack traces.
  - En `checks.d1.schemaVersion`: valor de la clave `'schema_version'` en `system_meta`, o `null` si la tabla existe pero el seed aún no se ha ejecutado (no debe marcar error por falta de seed si la tabla responde).
- Cualquier ruta bajo `/api/*` no registrada devuelve `404 Not Found` con `error.code === "NOT_FOUND"` y mensaje en español: `"El endpoint solicitado no existe."`.

---

## 5. Diseño de dominio, aplicación, infraestructura y utilidades compartidas

### 5.1. Archivos exactos a crear

| Capa | Archivo | Responsabilidad |
|---|---|---|
| **Config** | `package.json` | Dependencias y scripts estándar (`dev`, `build`, `typecheck`, `test`, `test:unit`, `test:integration`, `db:migrate:local`, `db:seed:local`, `types`). |
| **Config** | `tsconfig.json` | TypeScript estricto compartido con resolución `Bundler` y path aliases opcionales limpios (o rutas relativas consistentes). |
| **Config** | `wrangler.jsonc` | Worker `invoiceh`, assets SPA, D1 `DB`, R2 `STORAGE`, Cron `0 2 * * *`, `observability` (logs + traces). |
| **Config** | `vite.config.ts` | Vite + `@cloudflare/vite-plugin` + `@vitejs/plugin-react` + `@tailwindcss/vite`. |
| **Config** | `drizzle.config.ts` | Configuración de Drizzle para dialecto `sqlite` y `migrations/`. |
| **Config** | `vitest.config.ts` | Suite unitaria (`tests/shared/**/*.test.ts`, `tests/domain/**/*.test.ts`). |
| **Config** | `vitest.workers.config.ts` | Suite de integración con `@cloudflare/vitest-pool-workers` (`tests/integration/**/*.test.ts`). |
| **Config** | `.gitignore`, `.dev.vars.example` | Exclusión de secretos/estado local y plantilla de variables locales. |
| **Shared** | `src/shared/money.ts` | Aritmética entera en céntimos (`Cents`) y puntos básicos (`BasisPoints`). |
| **Shared** | `src/shared/datetime.ts` | Fechas UTC ISO-8601 (`UtcIsoString`) y fechas contables (`BusinessDate`). |
| **Shared** | `src/shared/errors.ts` | Jerarquía de errores tipados de aplicación (`AppError` y subclases). |
| **Shared** | `src/shared/schemas/common.ts` | `ApiErrorCodeSchema` y `ApiErrorResponseSchema`. |
| **Shared** | `src/shared/schemas/health.ts` | `HealthResponseSchema`. |
| **Infra** | `src/infrastructure/db/schema/system.ts`, `src/infrastructure/db/schema/index.ts`, `src/infrastructure/db/client.ts` | Esquema Drizzle y cliente D1. |
| **Infra** | `src/infrastructure/storage/prefixes.ts` | Constantes de prefijos R2 (`R2_PREFIXES`). |
| **Worker** | `src/worker/types.ts` | Tipo `AppEnv` (`{ Bindings: Env; Variables: { requestId: string } }`). |
| **Worker** | `src/worker/middleware/structuredLogger.ts` | Middleware de `requestId` y logs JSON estructurados. |
| **Worker** | `src/worker/middleware/errorHandler.ts` | Manejador global de errores Hono (`app.onError`). |
| **Worker** | `src/worker/routes/health.ts` | Implementación de `GET /api/v1/health`. |
| **Worker** | `src/worker/app.ts` | Composición de la app Hono (`/api/v1/health`, middlewares, fallback 404 `/api/*`). |
| **Worker** | `src/worker/index.ts` | Entrypoint del Worker exportando `{ fetch, scheduled }`. |
| **Client** | `index.html`, `src/client/index.css`, `src/client/main.tsx`, `src/client/App.tsx` | Entrada SPA React 19 + Tailwind v4 + React Router. |
| **Client** | `src/client/api/client.ts` | Cliente `fetch` tipado hacia `/api/v1` con validación Zod opcional y normalización de errores. |
| **Client** | `src/client/components/Layout.tsx` | Shell responsive (escritorio + móvil) con menú lateral estructurado por pilares de InvoiceH. |
| **Client** | `src/client/features/system/HealthPage.tsx` | Vista de inicio / estado del sistema consumiendo `/api/v1/health`. |
| **DB/Seed** | `migrations/0001_init_system.sql`, `seeds/seed.sql` | Migración inicial y datos sintéticos base. |

### 5.2. Especificación exacta de `src/shared/money.ts`

Todas las operaciones deben cumplir la **Invariante #1** (`AGENTS.md` / `NFR-22`): cero uso de aritmética en coma flotante para almacenar o calcular dinero.

- **Tipos:**
  - `export type Cents = number & { readonly __brand: 'Cents' };`
  - `export type BasisPoints = number & { readonly __brand: 'BasisPoints' };`
- **Constructores y validación:**
  - `cents(value: number): Cents` — valida `Number.isSafeInteger(value)`. Si recibe decimal (`10.5`), `NaN`, `Infinity` o fuera de rango seguro, lanza `RangeError('El importe en céntimos debe ser un entero seguro.')`.
  - `basisPoints(value: number): BasisPoints` — valida `Number.isSafeInteger(value)`. Lanza `RangeError` en caso contrario.
  - `ZERO_CENTS = cents(0)`.
- **Parseo estricto desde texto:**
  - `parseDecimalToCents(input: string): Cents`
    - Acepta formato opcional con signo `-`, dígitos enteros y hasta 2 decimales separados por `.` o `,` (p. ej. `"0"`, `"125"`, `"125.5"`, `"125.50"`, `"125,50"`, `"-0.05"`).
    - Rechaza separadores de miles ambiguos, más de 2 decimales (`"10.125"`), cadenas vacías, espacios internos o letras, lanzando `RangeError`.
    - Implementación exclusivamente con manipulación de cadenas y enteros (`BigInt` / `Number`), **nunca** `parseFloat(input) * 100`.
- **Operaciones aritméticas exactas:**
  - `addCents(...values: readonly Cents[]): Cents` — suma verificando `Number.isSafeInteger` en cada paso.
  - `subtractCents(a: Cents, b: Cents): Cents` — resta verificando `Number.isSafeInteger`.
  - `negateCents(a: Cents): Cents` — devuelve `cents(a === 0 ? 0 : -a)` (evita `-0`).
  - `multiplyCentsByRatio(amount: Cents, numerator: number, denominator: number): Cents`:
    - Valida que `numerator` y `denominator` sean enteros seguros y `denominator > 0`.
    - Calcula `(BigInt(amount) * BigInt(numerator)) / BigInt(denominator)` aplicando redondeo determinista **half-away-from-zero** (mitad exacta se redondea alejándose de cero: `+0.5 → +1`, `-0.5 → -1`):
      - Sea `absNum = abs(BigInt(amount) * BigInt(numerator))`, `den = BigInt(denominator)`:
      - `quotient = absNum / den`, `remainder = absNum % den`.
      - Si `remainder * 2n >= den`, `quotient += 1n`.
      - Aplicar signo original (evitando `-0`) y convertir a `Cents` validando rango seguro.
  - `applyBasisPoints(amount: Cents, bps: BasisPoints): Cents` — delega en `multiplyCentsByRatio(amount, bps, 10_000)`.
  - `calculateLineTotal(unitPriceCents: Cents, quantityTimes100: number): Cents` — o `multiplyCentsByRatio(unitPriceCents, quantityTimes100, 100)` para cantidades con hasta 2 decimales representadas como enteros (p. ej. `1.5` unidades = `150`).
- **Serialización y formateo:**
  - `centsToDecimalString(amount: Cents): string` — `"0.00"`, `"125.50"`, `"-0.05"`.
  - `formatMoney(amount: Cents, currency = 'EUR', locale = 'es-ES'): string` — formatea con `Intl.NumberFormat(locale, { style: 'currency', currency })` a partir de `Number(centsToDecimalString(amount))` (solo para presentación visual, nunca para cálculos).

### 5.3. Especificación exacta de `src/shared/datetime.ts`

Cumple la **Invariante #2** (`AGENTS.md`): persistencia estricta en UTC separando fecha contable (`YYYY-MM-DD`) de timestamp de auditoría (`YYYY-MM-DDTHH:mm:ss.sssZ`).

- **Tipos:**
  - `export type UtcIsoString = string & { readonly __brand: 'UtcIsoString' };`
  - `export type BusinessDate = string & { readonly __brand: 'BusinessDate' };`
- **Funciones:**
  - `nowUtcIso(clock: () => Date = () => new Date()): UtcIsoString` — devuelve `clock().toISOString() as UtcIsoString`.
  - `parseUtcIso(value: string): UtcIsoString` — exige formato exacto `/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/` y verifica que `new Date(value).toISOString() === value` (esto rechaza fechas inexistentes como `2026-02-30T00:00:00.000Z` u offsets como `+02:00`). Si falla, lanza `RangeError`.
  - `parseBusinessDate(value: string): BusinessDate` — exige `/^\d{4}-\d{2}-\d{2}$/` y comprueba que año/mes/día existen realmente en calendario gregoriano (p. ej. `2024-02-29` válido, `2025-02-29` inválido, `2026-13-01` inválido, `2026-04-31` inválido). Si falla, lanza `RangeError`.
  - `toBusinessDate(iso: UtcIsoString): BusinessDate` — devuelve los primeros 10 caracteres validados como `BusinessDate`.
  - `daysInMonth(year: number, month: number): number` — valida `year` entero (`>= 1970 && <= 9999`) y `month` entero (`1..12`); devuelve `new Date(Date.UTC(year, month, 0)).getUTCDate()`.
  - `addDaysBusinessDate(date: BusinessDate, days: number): BusinessDate` — valida `Number.isSafeInteger(days)`, opera exclusivamente con `Date.UTC` para ser inmune a cambios de horario de verano (DST).
  - `diffDaysBusinessDate(from: BusinessDate, to: BusinessDate): number` — devuelve `(Date.UTC(to) - Date.UTC(from)) / 86_400_000` como entero exacto.
  - `compareBusinessDates(a: BusinessDate, b: BusinessDate): -1 | 0 | 1` — retorna `-1` si `a < b`, `0` si `a === b`, `1` si `a > b`.

### 5.4. Especificación de `src/shared/errors.ts`
Clase base `AppError extends Error` con:
- `readonly code: ApiErrorCode`
- `readonly statusCode: 400 | 401 | 403 | 404 | 409 | 422 | 500 | 503`
- `readonly details?: Record<string, unknown>`

Subclases listas para reutilizar en todos los slices:
- `ValidationError` (`400`, `VALIDATION_ERROR`)
- `UnauthorizedError` (`401`, `UNAUTHORIZED`)
- `ForbiddenError` (`403`, `FORBIDDEN`)
- `NotFoundError` (`404`, `NOT_FOUND`)
- `ConflictError` (`409`, `CONFLICT`)
- `UnprocessableEntityError` (`422`, `UNPROCESSABLE_ENTITY`)
- `ServiceUnavailableError` (`503`, `SERVICE_UNAVAILABLE`)

---

## 6. Interfaz de usuario (React 19 + React Router + Tailwind CSS)

### 6.1. Rutas de React Router
- `/` → `HealthPage` (Vista inicial de estado del sistema y bienvenida a InvoiceH).
- `*` → Vista limpia de `404 — Página no encontrada` con botón de regreso a `/`.

### 6.2. Layout responsive (`src/client/components/Layout.tsx`)
- **Escritorio (`lg:` en adelante):** barra lateral fija izquierda con marca **InvoiceH · TurbineH** y listado de secciones planificadas:
  - `Estado del Sistema` (activa, ruta `/`)
  - Secciones futuras visibles como elementos deshabilitados con badge sutil `Próx.`: *Trabajo Diario*, *Clientes*, *Suscripciones*, *Facturación*, *Cobros*, *Dashboard*, *Configuración*.
- **Móvil y tablet (`< lg`):** cabecera superior fija con botón hamburguesa accesible (`aria-label="Abrir menú de navegación"`, `aria-expanded`) que despliega el mismo menú lateral en un cajón superpuesto cerrable con clic fuera o tecla `Escape`.
- **Roles en `SLICE-01`:** todavía no existe autenticación (`SLICE-02`); el header muestra un indicador neutro `Entorno local · Datos sintéticos` sin simular permisos falsos.

### 6.3. Vista `HealthPage` (`src/client/features/system/HealthPage.tsx`)
Debe implementar explícitamente todos los estados de UI:
1. **Estado de carga:** esqueletos (*skeletons*) o indicador accesible `aria-busy="true"` mientras se resuelve `GET /api/v1/health`.
2. **Estado correcto (`status === "ok"`):**
   - Tarjeta resumen con estado global «Sistema operativo», versión (`0.1.0`), marca temporal UTC devuelta por el servidor y botón «Actualizar estado» (deshabilitado mientras refresca para evitar doble envío).
   - Tarjetas individuales para **Worker API (Hono)**, **Base de datos D1 (SQLite)** (mostrando `schemaVersion` y `latencyMs`) y **Almacenamiento R2** (mostrando estado y `latencyMs`).
3. **Estado degradado (`503`) o error de red:**
   - Banner de error claro en español (con `requestId` si existe) sin pantallas en blanco ni excepciones no capturadas, y botón «Reintentar».
4. **Estado vacío parcial:** si `checks.d1.schemaVersion` es `null` (migración aplicada pero seed aún no cargado), mostrar un aviso informativo indicando ejecutar `npm run db:seed:local`.

---

## 7. Definition of Done (DoD)

El slice `SLICE-01` se considerará terminado **únicamente** cuando se cumpla el 100 % de los siguientes puntos:

- [ ] **Estructura y configuración Cloudflare Workers:** `package.json`, `tsconfig.json`, `wrangler.jsonc`, `vite.config.ts`, `drizzle.config.ts`, `.gitignore` y `.dev.vars.example` creados según la especificación.
- [ ] **Observabilidad y tipos del Worker:** `wrangler.jsonc` incluye `compatibility_date: "2026-12-10"`, `observability.enabled: true`, `observability.traces.enabled: true`, `run_worker_first: ["/api/*"]`, y `npx wrangler types` genera `worker-configuration.d.ts` sin errores.
- [ ] **Invariantes de `AGENTS.md`:**
  - `src/shared/money.ts` opera 100 % en enteros (`Cents` / `BasisPoints`) y `BigInt`, sin aritmética en coma flotante.
  - `src/shared/datetime.ts` opera 100 % en UTC separando `UtcIsoString` y `BusinessDate`.
  - Cero dependencias incompatibles con el V8 isolate de Cloudflare Workers.
  - Cero secretos o datos personales reales en el repositorio.
- [ ] **Persistencia D1 y Seed:** `npm run db:migrate:local` aplica `migrations/0001_init_system.sql` y `npm run db:seed:local` carga `seeds/seed.sql` de forma idempotente (ejecutarlo dos veces seguidas termina con código 0).
- [ ] **API Hono:** `GET /api/v1/health` valida D1 y R2 reales, devuelve el contrato `HealthResponseSchema`, incluye `X-Request-Id`, registra logs JSON estructurados y las rutas inexistentes bajo `/api/*` devuelven `404` JSON tipado.
- [ ] **Interfaz React + Tailwind:** layout responsive escritorio/móvil funcional, `HealthPage` muestra correctamente carga, éxito, degradado/error con reintento y aviso de seed pendiente.
- [ ] **Verificación de comandos obligatorios:**
  - `npx wrangler types` → código 0.
  - `npm run db:migrate:local` → código 0.
  - `npm run db:seed:local` → código 0 (verificado también en segunda ejecución consecutiva).
  - `npm run typecheck` → 0 errores (sin `any`, `as any` ni `@ts-ignore`).
  - `npm test` → 100 % de los tests unitarios y de integración en verde (sin `.skip` ni tests desactivados).
  - `npm run build` → compilación limpia del cliente y del bundle del Worker.

---

## 8. Plan de tests rigurosos (Vitest)

### 8.1. Tests unitarios (`tests/shared/`)

#### `tests/shared/money.test.ts`
1. **Validación de enteros seguros (`cents` y `basisPoints`):**
   - Acepta `0`, positivos (`12550`) y negativos (`-500`).
   - Rechaza decimales (`10.5`, `0.1`), `NaN`, `Infinity`, `-Infinity` y números fuera de `Number.MAX_SAFE_INTEGER`.
2. **Parseo estricto sin coma flotante (`parseDecimalToCents`):**
   - Casos clásicos propensos a error IEEE-754: `"0.1"` → `10`, `"0.2"` → `20`, `"19.99"` → `1999`, `"1.005"` → rechaza (3 decimales), `"100.10"` → `10010`, `"125,50"` → `12550`, `"-0.05"` → `-5`, `"0"` → `0`, `"0.0"` → `0`.
   - Casos inválidos rechazados con `RangeError`: `""`, `"   "`, `"10.123"`, `"1.234,56"`, `"abc"`, `"12.3.4"`, `"--5"`, `"+10"` (si no se permite `+`, o validar comportamiento explícito: solo `-` opcional).
3. **Suma, resta y negación (`addCents`, `subtractCents`, `negateCents`):**
   - `addCents(cents(10), cents(20))` === `30` (sin el bug clásico `0.1 + 0.2 = 0.30000000000000004`).
   - `negateCents(cents(0))` es `0` positivo (`Object.is(negateCents(cents(0)), 0) === true`).
   - Detección de overflow si la suma supera `Number.MAX_SAFE_INTEGER`.
4. **Redondeo determinista *half-away-from-zero* (`multiplyCentsByRatio` y `applyBasisPoints`):**
   - `applyBasisPoints(cents(10000), basisPoints(2100))` → `2100` (21 % de 100,00 €).
   - Caso de borde `.5` positivo: `multiplyCentsByRatio(cents(1), 1, 2)` → `1`; `applyBasisPoints(cents(100), basisPoints(50))` → `1` (0,5 céntimos → 1 céntimo).
   - Caso de borde `.5` negativo: `multiplyCentsByRatio(cents(-1), 1, 2)` → `-1`.
   - Caso justo por debajo de `.5`: `multiplyCentsByRatio(cents(100), 1, 3)` → `33` (33.333... → 33); `multiplyCentsByRatio(cents(100), 2, 3)` → `67` (66.666... → 67).
   - Caso de prorrateo último día de mes (adelantando precisión de `SLICE-04`): `multiplyCentsByRatio(cents(9900), 1, 31)` → `319` (`319.354...`).
   - Denominador `<= 0` o no entero lanza `RangeError`.
   - Importes grandes que superarían `MAX_SAFE_INTEGER` en el producto intermedio (`amount * numerator`) pero caben en el resultado final funcionan gracias a `BigInt`.
5. **Serialización y formateo (`centsToDecimalString`, `formatMoney`):**
   - `centsToDecimalString(cents(0))` → `"0.00"`.
   - `centsToDecimalString(cents(5))` → `"0.05"`.
   - `centsToDecimalString(cents(-5))` → `"-0.05"`.
   - `centsToDecimalString(cents(12550))` → `"125.50"`.
   - `formatMoney(cents(12550), 'EUR', 'es-ES')` contiene `"125,50"` y `"€"`.

#### `tests/shared/datetime.test.ts`
1. **Timestamps UTC (`nowUtcIso`, `parseUtcIso`):**
   - `nowUtcIso(() => new Date('2026-12-10T10:15:30.123Z'))` → `"2026-12-10T10:15:30.123Z"`.
   - `parseUtcIso` rechaza offsets no UTC (`"2026-12-10T10:15:30.000+02:00"`), formatos sin milisegundos o fechas imposibles (`"2026-02-30T00:00:00.000Z"`).
2. **Fechas contables (`parseBusinessDate`, `toBusinessDate`):**
   - Acepta `"2024-02-29"` (bisiesto) y `"2026-12-31"`.
   - Rechaza `"2025-02-29"` (no bisiesto), `"2026-04-31"`, `"2026-00-10"`, `"2026-13-01"`, `"2026-1-5"`.
   - `toBusinessDate(parseUtcIso('2026-12-10T23:59:59.999Z'))` → `"2026-12-10"`.
3. **Calendario y aritmética de días (`daysInMonth`, `addDaysBusinessDate`, `diffDaysBusinessDate`, `compareBusinessDates`):**
   - `daysInMonth(2024, 2)` → `29`; `daysInMonth(2025, 2)` → `28`; `daysInMonth(2000, 2)` → `29`; `daysInMonth(2100, 2)` → `28`; `daysInMonth(2026, 4)` → `30`; `daysInMonth(2026, 12)` → `31`.
   - `daysInMonth(2026, 0)` y `daysInMonth(2026, 13)` lanzan `RangeError`.
   - `addDaysBusinessDate(parseBusinessDate('2026-03-28'), 2)` → `"2026-03-30"` (cruza cambio DST europeo sin desviarse).
   - `addDaysBusinessDate(parseBusinessDate('2026-01-31'), 1)` → `"2026-02-01"`.
   - `addDaysBusinessDate(parseBusinessDate('2026-03-01'), -1)` → `"2026-02-28"`.
   - `diffDaysBusinessDate(parseBusinessDate('2026-01-01'), parseBusinessDate('2026-01-31'))` → `30`.
   - `compareBusinessDates` devuelve `-1`, `0`, `1` correctamente.

### 8.2. Tests de integración en runtime de Workers (`tests/integration/health.test.ts`)

Ejecutados con `@cloudflare/vitest-pool-workers` contra D1 y R2 reales del entorno Miniflare:

1. **`GET /api/v1/health` con migración aplicada y seed cargado:**
   - Devuelve HTTP `200`, `Content-Type: application/json`, cabecera `X-Request-Id` no vacía.
   - El cuerpo pasa `HealthResponseSchema.parse(body)`.
   - `body.status === 'ok'`, `body.checks.d1.status === 'ok'`, `body.checks.d1.schemaVersion === '0001'`, `body.checks.r2.status === 'ok'`.
2. **`GET /api/v1/health` con migración aplicada pero sin seed (`system_meta` vacía):**
   - Devuelve HTTP `200`, `body.status === 'ok'`, `body.checks.d1.status === 'ok'`, `body.checks.d1.schemaVersion === null`.
3. **`GET /api/v1/health` en modo degradado cuando D1 falla:**
   - Invocando `app.fetch` con un `env.DB` que rechaza consultas, devuelve HTTP `503`, `body.status === 'degraded'`, `body.checks.d1.status === 'error'` y `body.checks.r2.status === 'ok'` (sin filtrar stack traces).
4. **`GET /api/v1/health` en modo degradado cuando R2 falla:**
   - Invocando `app.fetch` con un `env.STORAGE` cuyo `.list()` rechaza, devuelve HTTP `503`, `body.status === 'degraded'`, `body.checks.d1.status === 'ok'` y `body.checks.r2.status === 'error'`.
5. **Ruta inexistente bajo `/api/*` (`GET /api/v1/does-not-exist`):**
   - Devuelve HTTP `404` con cuerpo válido según `ApiErrorResponseSchema`, `error.code === 'NOT_FOUND'` y `error.requestId` coincidente con la cabecera `X-Request-Id`.
6. **Handler `scheduled()` del Worker:**
   - Invocar `worker.scheduled(controller, env, ctx)` resuelve sin lanzar excepciones y escribe un log JSON estructurado.

### 8.3. Guion breve de verificación manual en local (`npm run dev`)
1. Ejecutar `npm run db:migrate:local && npm run db:seed:local && npm run dev`.
2. Abrir la URL local de Vite en el navegador de escritorio y verificar que carga la pantalla **Estado del Sistema** con los tres indicadores (API, D1 `schemaVersion: 0001`, R2) en verde.
3. Reducir el ancho de ventana a tamaño móvil (`< 640px`) y comprobar que la navegación colapsa en el botón hamburguesa, se abre y cierra correctamente y las tarjetas se apilan sin scroll horizontal.
4. Pulsar «Actualizar estado» y confirmar en la pestaña *Network* que `GET /api/v1/health` devuelve `200 OK` con cabecera `X-Request-Id`.
5. Navegar a `/api/v1/no-existe` y verificar que devuelve JSON `404` (no HTML de la SPA), y navegar a `/ruta-inexistente` para verificar la página 404 de React Router con botón de vuelta a inicio.
