# CLAUDE.md — Guía Operativa para Claude Code

Este archivo define cómo **Claude Code** trabaja en **InvoiceH** dentro del flujo de vertical slices (`/document-slice`, `/implement-slice` y `/check-slice`).

> Lee siempre [`AGENTS.md`](./AGENTS.md) y [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) como marco obligatorio antes de documentar, implementar o auditar.

---

## 1. Comandos disponibles en Claude Code

El usuario decide qué IA utiliza en cada fase del slice:

- **`/document-slice <numero>`:** redacta `docs/slices/SLICE-XX.md` (sin escribir código) con alcance, contratos D1/R2/API, patrones GoF, UI, DoD y plan de tests rigurosos.
- **`/implement-slice <numero>`:** implementa el slice siguiendo estrictamente `docs/slices/SLICE-XX.md`, cumple el 100 % del **DoD** y hace pasar todos los **tests rigurosos**.
- **`/check-slice <numero(s)>`:** audita uno o varios slices en modo solo lectura con verificaciones reales y presenta un plan listo para aplicar correcciones si el usuario lo confirma.

---

## 2. Protocolo obligatorio al implementar un slice

Sigue siempre estos pasos en orden:

1. **Lectura completa:** lee `AGENTS.md`, `docs/ARCHITECTURE.md` y el archivo `docs/slices/SLICE-XX.md` correspondiente.
2. **Inspección del estado actual:** revisa el código, migraciones (`migrations/`), esquema Drizzle (`src/infrastructure/db/`), rutas Hono (`src/worker/routes/`) y tests existentes antes de modificar nada.
3. **Implementación vertical ordenada:**
   1. Migración SQL en `migrations/` + esquema Drizzle en `src/infrastructure/db/`.
   2. Tipos/esquemas Zod compartidos en `src/shared/`.
   3. Lógica pura de dominio y patrones GoF en `src/domain/`.
   4. Casos de uso, fachadas, comandos, observadores o batch en `src/application/`.
   5. Repositorios D1/R2, PDFs o simuladores en `src/infrastructure/`.
   6. Rutas REST Hono y middlewares en `src/worker/`.
   7. Interfaz React + Tailwind responsive en `src/client/`.
   8. Datos sintéticos en `seeds/` si el slice lo requiere.
   9. Tests unitarios y de integración en `tests/` cubriendo **todos** los casos definidos en `SLICE-XX.md`.
4. **Verificación obligatoria antes de terminar:**
   - Si modificaste `wrangler.jsonc`, ejecuta `npx wrangler types`.
   - Ejecuta `npm run db:migrate:local` (y `npm run db:seed:local` si cambió el seed).
   - Ejecuta `npm run typecheck` (0 errores).
   - Ejecuta `npm test` (100 % en verde, sin `.skip` ni tests desactivados).
   - Ejecuta `npm run build` (build limpio de frontend y Worker).
5. **Revisión contra el DoD:** comprueba cada ítem del DoD de `SLICE-XX.md` y entrega al usuario un resumen conciso de archivos creados/modificados y resultados reales de verificación.

---

## 3. Reglas técnicas específicas de Cloudflare Workers

- **Runtime V8 isolate:** no uses módulos dependientes de binarios nativos de Node, acceso a disco en runtime ni Puppeteer/Chrome.
  - PDFs: exclusivamente con **`pdf-lib`**.
  - Contraseñas y tokens: exclusivamente con **Web Crypto API** (`PBKDF2-SHA256`, `crypto.getRandomValues`).
  - Almacenamiento de archivos: **Cloudflare R2** (`env.STORAGE`), nunca `fs.writeFile`.
- **Workers Static Assets:** la SPA se sirve desde el propio Worker (`assets` en `wrangler.jsonc`); no introducir configuraciones de Cloudflare Pages.
- **D1 (SQLite):**
  - Usar consultas parametrizadas con Drizzle ORM (nunca concatenación SQL).
  - Usar transacciones/operaciones atómicas (`batch()` / `UPDATE ... RETURNING`) para numeración de facturas e idempotencia.
  - Respetar el tipo `INTEGER` en céntimos para todos los importes monetarios.
- **Observabilidad:** mantener `observability.enabled: true` y `observability.traces.enabled: true` en `wrangler.jsonc` y usar logs estructurados en JSON.

---

## 4. Disciplina de código y pruebas

- **TypeScript estricto:** evitar `any`, casts inseguros (`as any`) y supresiones `@ts-ignore`.
- **Patrones GoF fieles:** implementar exactamente los patrones pedidos en `SLICE-XX.md` con interfaces claras y cohesivas; los tests deben ejercitar el comportamiento del patrón (p. ej. transiciones inválidas en `State`, aislamiento de errores en `Template Method`, bloqueo en `Proxy`, reacción en `Observer`).
- **Tests rigurosos reales:**
  - Probar tanto el «camino feliz» como los **casos límite y de error** (prorrateo el último día de mes, duplicados por `idFiscal`, rebote de correo con/sin consentimiento WhatsApp, pagos parciales/sobrepagos/ambiguos, colisión de `version` `409`, autoaprobación denegada, acceso de `Lector` a cliente ajeno `403`, periodo cerrado bloqueado, idempotencia tras reintento).
  - No mockear la lógica de dominio que se está probando.
- **UI limpia y usable:** Tailwind CSS responsive (escritorio y móvil), estados claros de carga/vacío/error, mensajes de validación en español y lenguaje de negocio, deshabilitación de botones durante envíos críticos.

---

## 5. Qué NO debes hacer

- **No hagas *scope creep*:** no implementes funcionalidades reservadas para slices posteriores.
- **No alteres `docs/slices/SLICE-XX.md` en silencio:** si detectas una contradicción o ambigüedad real en la especificación, infórmalo explícitamente al usuario en lugar de improvisar un cambio de contrato.
- **No te saltes el DoD ni los tests:** si un test falla, corrige el código (o la migración/esquema) hasta que pase; nunca debilites una aserción para forzar verde.
- **No rompas slices anteriores:** todos los tests de slices previos deben seguir pasando al cerrar el slice actual.
- **No subas secretos ni datos reales:** usa `.dev.vars` (ignorado por Git) y datos 100 % sintéticos.
