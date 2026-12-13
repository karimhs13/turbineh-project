# OPERATIONS — InvoiceH (Guía Operativa, Despliegue, Backups y API Externa)

Documento técnico y operativo de **InvoiceH** (`NFR-09`, `NFR-10`, `FR-15`, `FR-55`, `FR-76`, `FR-90`).

---

## 1. Ejecución local y verificación completa

Requisitos previos: **Node.js ≥ 20.19** (sin Docker ni servicios de pago externos).

```bash
# 1. Instalar dependencias
npm install

# 2. Aplicar migraciones SQL (0001..0013) sobre D1 local
npm run db:migrate:local

# 3. Cargar datos sintéticos de demostración (idempotente)
npm run db:seed:local

# 4. Levantar frontend React + API Hono + D1 + R2 locales
npm run dev
```

### Cuentas sintéticas de demostración (`seeds/seed.sql`)

| Rol | Correo corporativo | Contraseña demo |
|---|---|---|
| `SUPERADMINISTRADOR` | `superadmin@turbineh.com` | `TurbineH!2026` |
| `ADMINISTRADOR` | `admin@turbineh.com` | `TurbineH!2026` |
| `LECTOR` (cartera 1) | `lector@turbineh.com` | `TurbineH!2026` |
| `LECTOR` (cartera 2) | `lector2@turbineh.com` | `TurbineH!2026` |

### Verificación automatizada

```bash
npm run typecheck    # TypeScript estricto (0 errores)
npm test             # Suite completa Vitest (unitarios + integración Workers/D1/R2)
npm run build        # Build cliente React + bundle Worker
```

---

## 2. Configuración, secretos y despliegue en Cloudflare Workers

- **Variables locales:** copiar `.dev.vars.example` a `.dev.vars` (ignorado por Git). Jamás subir secretos ni datos personales reales al repositorio.
- **Secretos en producción:** registrar cualquier secreto de despliegue con `npx wrangler secret put <NOMBRE>`.
- **Bindings (`wrangler.jsonc`):**
  - `DB`: base de datos Cloudflare D1 (`migrations_dir: "migrations"`).
  - `STORAGE`: bucket privado Cloudflare R2 (`invoices/`, `attachments/`, `gestoria/`, `backups/`, `tmp/reports/`). Ningún prefijo se expone públicamente.
  - `triggers.crons`: `0 2 * * *` (ejecución diaria a las 02:00 UTC: mantenimiento diario + copia de seguridad automática + facturación día 1 + recordatorios).
- **Despliegue remoto:**
  1. Aplicar migraciones remotas: `npx wrangler d1 migrations apply DB --remote`
  2. Compilar y desplegar: `npm run build && npx wrangler deploy`
  3. Verificar salud: `GET /api/v1/health` y Panel de Salud (`/api/v1/system/health-panel`).

---

## 3. Copias de Seguridad y Procedimiento de Restauración (`FR-15`, `FR-76`, `NFR-09`)

### Generación automática y manual
- **Automática:** al finalizar cada `MantenimientoDiarioBatch` (`0 2 * * *`), `CopiaSeguridadBatch` (patrón **Template Method**) genera un snapshot lógico comprimido (`CompressionStream('gzip')`) en R2 bajo `backups/{fechaUTC}_{backupId}/backup.json.gz`.
- **Manual:** desde **Configuración → Copias de Seguridad** (exclusivo de `SUPERADMINISTRADOR`) o `POST /api/v1/governance/backups/run`.
- **Exclusiones de seguridad:** el snapshot omite tablas efímeras y credenciales (`sesiones`, `password_reset_tokens`, `login_rate_limits`, `idempotency_keys`, `api_clients`) y enmascara columnas de hash (`password_hash`, `key_hash`, `token_hash`).
- **Retención configurable:** configurable en `ConfiguracionEmisor.parametrosGlobales.retencionBackupsDias` (`1..365` días, por defecto `30`). Las copias expiradas eliminan su objeto en R2 y pasan a estado `EXPIRADA` en D1 sin borrar el registro histórico.

### Verificación *dry-run* y restauración reproducible
Por seguridad en un Worker stateless, el navegador ejecuta una verificación no destructiva (`POST /api/v1/governance/backups/:id/verify-restore`) que comprueba el hash SHA-256, descomprime `.json.gz` y valida el conteo de todas las tablas e inventario R2.

Para restaurar en una base de datos D1 nueva o de recuperación:

1. Descargar el fichero autenticado desde **Configuración → Copias de Seguridad** (`GET /api/v1/governance/backups/:id/download`).
2. Comprobar el checksum SHA-256 contra el valor registrado en `copias_seguridad.sha256`:
   ```bash
   sha256sum invoiceh-backup-*.json.gz
   gunzip -c invoiceh-backup-*.json.gz > backup.json
   ```
3. Preparar la base de datos destino con el esquema oficial (`0001..0013`):
   ```bash
   npx wrangler d1 migrations apply DB --local   # o --remote
   ```
4. Importar las tablas operativas en el orden topológico contenido en `backup.json` (`tablas`) y restablecer las credenciales de acceso de usuarios y claves API (`usuarios.password_hash` y `api_clients`) antes de habilitar el tráfico.
5. Contrastar los objetos legales de R2 (`invoices/`, `gestoria/`) con `inventarioDocumentosR2` y verificar `GET /api/v1/health`.

---

## 4. API REST Autenticada para Sistemas Externos (`FR-55`, `FR-90`, `NFR-12`)

- **Gestión de claves:** exclusiva de `SUPERADMINISTRADOR` en **Configuración → API Externa** (`/api/v1/governance/api-clients`).
- **Seguridad:** solo se persiste el hash SHA-256 y el prefijo visible. La clave en claro se muestra una única vez en el alta y jamás se registra en `registros_auditoria`. Puede deshabilitarse globalmente desde `ConfiguracionEmisor.parametrosGlobales.apiExternaHabilitada = false` (respuestas `503`).
- **Autenticación soportada:** `Authorization: Bearer <apiKey>` o `X-API-Key: <apiKey>`.
- **Clave sintética de laboratorio (solo entorno local / seed):**
  > `invh_ext_demo_turbineh_2026_synthetic_key_001` — clave sintética pre-cargada en `seeds/seed.sql` (`apicli-demo-01`, scopes `debt:read`, `cancellations:write`, `events:write`). **Nunca usar en producción.**

### Endpoints disponibles

| Método | Ruta | Scope | `Idempotency-Key` | Uso |
|---|---|---|---|---|
| `GET` | `/api/v1/external/spec` | Cualquier clave activa (o sesión `ADMIN+`) | No | Especificación resumida |
| `GET` | `/api/v1/external/clients/:clientId/debt` | `debt:read` | No | Deuda pendiente y vencida exacta al céntimo en moneda base |
| `POST` | `/api/v1/external/clients/:clientId/cancellation-requests` | `cancellations:write` | **Obligatorio** | Solicita baja de cliente, cancela suscripciones activas y preserva deuda previa (`RB-06`, `RB-18`) |
| `POST` | `/api/v1/external/events` | `events:write` | **Obligatorio** | Recibe `PAYMENT_NOTIFICATION`, `CLIENT_CANCELLATION_NOTICE` o `BILLING_DISPUTE_NOTICE` |

### Ejemplos cURL (entorno local `http://localhost:5173`)

```bash
# 1. Consultar deuda de un cliente
curl -s http://localhost:5173/api/v1/external/clients/20000000-0000-4000-8000-000000000001/debt \
  -H "Authorization: Bearer invh_ext_demo_turbineh_2026_synthetic_key_001"

# 2. Solicitar baja de cliente (idempotente)
curl -s -X POST http://localhost:5173/api/v1/external/clients/20000000-0000-4000-8000-000000000001/cancellation-requests \
  -H "Authorization: Bearer invh_ext_demo_turbineh_2026_synthetic_key_001" \
  -H "Idempotency-Key: ext-cancel-demo-0001" \
  -H "Content-Type: application/json" \
  -d '{"fechaBajaEfectiva":"2026-12-31","motivo":"Solicitud desde portal externo de clientes"}'

# 3. Notificar evento de cobro (pasa por ConciliacionFacade + D1AccountingPeriodGuard)
curl -s -X POST http://localhost:5173/api/v1/external/events \
  -H "X-API-Key: invh_ext_demo_turbineh_2026_synthetic_key_001" \
  -H "Idempotency-Key: ext-event-pay-0001" \
  -H "Content-Type: application/json" \
  -d '{"tipoEvento":"PAYMENT_NOTIFICATION","provider":"BANK_TRANSFER","referenciaTransaccion":"EXT-TX-001","fechaCobro":"2026-12-10","importeCents":12100,"divisa":"EUR","referenciaFactura":"FAC-2026-000001"}'
```
