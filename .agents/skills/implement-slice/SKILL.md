---
name: implement-slice
description: >-
  Implementa el vertical slice SLICE-XX de InvoiceH siguiendo estrictamente la
  especificación docs/slices/SLICE-XX.md, verificando el 100% del DoD y todos
  los tests rigurosos. Activar cuando el usuario invoque /implement-slice <numero>.
---

# `/implement-slice <numero>` — Implementación de Vertical Slice

Implementa el vertical slice indicado siguiendo **estrictamente** la especificación `docs/slices/SLICE-XX.md`.

## 1. Validación inicial y lectura obligatoria

1. Normaliza el número de slice a dos dígitos (`XX`, por ejemplo `1` → `01`, `12` → `12`). Si falta o está fuera de `01`..`12`, detente y pide al usuario el número de slice.
2. Comprueba que existe `docs/slices/SLICE-XX.md`.
   - Si **no existe**, detente inmediatamente e informa al usuario de que primero debe generarlo usando `/document-slice XX`.
3. Lee completamente en este orden antes de escribir código:
   - `AGENTS.md`
   - `docs/ARCHITECTURE.md`
   - `docs/slices/SLICE-XX.md`
4. Inspecciona el estado actual del repositorio (`migrations/`, `src/`, `seeds/`, `tests/`, `wrangler.jsonc`, `package.json`) para integrarte limpiamente con los slices ya implementados.

## 2. Implementación vertical estricta

Implementa **únicamente** lo especificado en `docs/slices/SLICE-XX.md` (sin *scope creep* ni alterar la especificación en silencio), siguiendo este orden:

1. **Persistencia:** migración SQL en `migrations/` + esquema Drizzle en `src/infrastructure/db/` + objetos R2 si aplica.
2. **Contratos compartidos:** esquemas Zod y tipos en `src/shared/`.
3. **Dominio y Patrones GoF:** lógica pura y clases/interfaces exactas de los patrones definidos en `docs/slices/SLICE-XX.md` dentro de `src/domain/`.
4. **Aplicación:** fachadas, comandos, observadores o tareas batch en `src/application/`.
5. **Infraestructura:** repositorios D1/R2, generador PDF (`pdf-lib`) o simuladores en `src/infrastructure/`.
6. **API REST (Hono):** rutas `/api/v1/*` y middlewares (auth/RBAC/idempotencia/errores) en `src/worker/`.
7. **Interfaz (React + Tailwind):** vistas, formularios, permisos por rol, estados de carga/vacío/error y responsive en `src/client/`.
8. **Seeds:** datos sintéticos en `seeds/` si el slice lo requiere.
9. **Tests rigurosos (Vitest):** implementa **todos** los tests unitarios de dominio y de integración Workers/D1/R2 definidos en `docs/slices/SLICE-XX.md` sin omitir casos límite ni debilitar aserciones.

## 3. Invariantes no negociables

- Dinero siempre en **céntimos enteros (`INTEGER`)** mediante `src/shared/money.ts`; nunca `float`.
- Fechas en **UTC ISO-8601** mediante `src/shared/datetime.ts`.
- Compatibilidad 100 % **Cloudflare Workers (V8 isolate)**: solo `pdf-lib`, Web Crypto API (`PBKDF2-SHA256`), D1 y R2 (sin binarios nativos de Node ni Puppeteer).
- RBAC centralizado, descargas privadas mediante `SecureDocumentProxy`, auditoría *append-only* y facturas emitidas inmutables.
- TypeScript estricto: evitar `any`, `as any`, `@ts-ignore` o tests desactivados (`.skip`).
- Si detectas una contradicción o ambigüedad real en `docs/slices/SLICE-XX.md`, detente e infórmalo al usuario en lugar de improvisar un cambio de contrato.

## 4. Verificación obligatoria (Definition of Done)

Antes de dar el slice por terminado, ejecuta y verifica que pasan con 0 errores:

1. `npx wrangler types` (si se modificó `wrangler.jsonc`).
2. `npm run db:migrate:local` (y `npm run db:seed:local` si aplica).
3. `npm run typecheck` (TypeScript estricto, 0 errores).
4. `npm test` (100 % de tests en verde, incluidos todos los slices anteriores; prohibido `.skip`).
5. `npm run build` (build limpio del cliente y del Worker).

Revisa uno por uno todos los puntos del **Definition of Done (DoD)** en `docs/slices/SLICE-XX.md`.

## 5. Reporte final

Al terminar, responde al usuario de forma concisa indicando:
- Archivos creados y modificados.
- Estado de cada punto del **DoD** de `docs/slices/SLICE-XX.md`.
- Resultados exactos de los comandos de verificación (`typecheck`, `test`, `build`, migraciones).
- Pasos breves para probar el slice en local con `npm run dev` (y recordar que puede auditarlo con `/check-slice XX`).
