---
description: Audita y verifica la implementación de uno o varios vertical slices de InvoiceH frente a docs/slices/SLICE-XX.md, docs/ARCHITECTURE.md y AGENTS.md (auditoría de solo lectura en la primera pasada, con plan listo para corregir directamente en el siguiente turno).
argument-hint: <numero(s)-de-slice (ej. 5, 01 02, 1-3)>
---

# `/check-slice $ARGUMENTS` — Auditoría de Vertical Slice

Ejecuta una **revisión rigurosa** de los vertical slices indicados en `$ARGUMENTS`.

> **Regla de ejecución en dos pasos:** Durante `/check-slice`, realiza una **auditoría de solo lectura** (no modifiques código, tests ni `docs/slices/SLICE-XX.md` sin confirmación). Si detectas hallazgos, asume que **el siguiente mensaje del usuario en este mismo chat será para aplicar las correcciones directamente**, por lo que cierra el informe con un plan concreto de cambios listo para ejecutar en cuanto el usuario lo confirme.

## 1. Parsear los números de slice

1. Extrae uno o varios números de slice de `$ARGUMENTS`:
   - Individual: `5`, `05`
   - Lista separada por espacios o comas: `1 2 3`, `1,2,3`
   - Rango: `1-3`
2. Normaliza cada número a dos dígitos (`01`..`12`). Si falta o está fuera de rango, pídelo al usuario antes de empezar.
3. Comprueba que existe `docs/slices/SLICE-XX.md` para cada slice solicitado. Si alguno no existe, indícalo claramente.

## 2. Leer especificación y marco de referencia

Para cada slice `XX` solicitado, lee:
1. `AGENTS.md` (las 10 invariantes no negociables).
2. `docs/ARCHITECTURE.md` (stack, estructura, patrones GoF, reglas de Workers/D1/R2).
3. `docs/slices/SLICE-XX.md` (alcance, exclusiones, migración D1, R2, contratos REST/Zod, patrones GoF, UI, **DoD** y **plan de tests rigurosos**).

## 3. Ejecutar verificaciones reales (sin suponer nada)

Ejecuta en el workspace los comandos de validación (si el proyecto ya tiene `package.json`):
1. `npm run typecheck` — confirmar 0 errores de TypeScript estricto.
2. `npm run db:migrate:local` — confirmar que todas las migraciones D1 aplican limpiamente.
3. `npm test` — confirmar que el 100 % de los tests pasan (incluidos slices anteriores).
4. `npm run build` — confirmar que compila el cliente y el bundle del Worker sin errores.
5. Escaneo rápido de higiene en `src/` y `tests/`:
   - Tests omitidos o desactivados (`.skip`, `.only`, `xit`, `xdescribe`, `test.todo`).
   - Escapes de tipado (`as any`, `: any`, `@ts-ignore`, `@ts-expect-error`).
   - Dependencias o APIs incompatibles con Cloudflare Workers V8 (`node:fs`, `puppeteer`, `playwright`, `better-sqlite3`, URLs públicas de R2).

## 4. Auditoría profunda del código del slice

Inspecciona los archivos reales implementados para cada `SLICE-XX` y verifica:
1. **Datos y persistencia (`migrations/`, `src/infrastructure/db/`, `seeds/`):** tablas, columnas, FKs, `UNIQUE`, índices, tipos (`INTEGER` en céntimos, `TEXT` UTC, `version INTEGER`) y atomicidad (numeración, idempotencia).
2. **Contratos API y validación (`src/worker/routes/`, `src/shared/schemas/`):** endpoints completos, códigos HTTP (`200/201/400/401/403/404/409`), validación Zod y paso obligatorio por el control centralizado de auth/RBAC/cartera.
3. **Dominio y Patrones GoF (`src/domain/`, `src/application/`, `src/infrastructure/`):** patrones exigidos implementados con interfaces claras y responsabilidad real (no «de adorno»), y reglas deterministas + casos límite.
4. **Interfaz de usuario (`src/client/`):** rutas, vistas, formularios, estados (carga/vacío/error), permisos por rol y responsive.
5. **Tests rigurosos (`tests/domain/`, `tests/integration/`):** comparación uno a uno frente a `docs/slices/SLICE-XX.md`, comprobando que prueban lógica real (sin mocks que anulen el dominio ni aserciones triviales).
6. **Invariantes de `AGENTS.md` y *scope creep*:** precisión al céntimo, UTC, inmutabilidad, auditoría *append-only*, descargas privadas por Proxy, ausencia de secretos/datos reales y cero regresiones.

## 5. Emitir el informe de auditoría

Presenta un informe conciso y accionable (si son varios slices, una sección por slice más un veredicto global):
1. **Veredicto:** `✅ APROBADO` | `⚠️ APROBADO CON OBSERVACIONES` | `❌ REQUIERE CORRECCIONES`
2. **Estado de verificación automática:** tabla con `typecheck`, `db:migrate:local`, `npm test` (pasados/fallidos/omitidos), `npm run build` e higiene (`any` / `.skip`).
3. **Checklist del DoD:** estado (`✅` / `⚠️` / `❌`) frente a cada punto del DoD de `SLICE-XX.md`.
4. **Patrones GoF, Invariantes y Tests rigurosos:** resumen breve y si falta algún caso límite.
5. **Hallazgos (con archivo y línea):**
   - **Críticos (bloqueantes)**
   - **Importantes**
   - **Menores (opcionales)**
6. **Plan de corrección directa en este chat** *(solo si el veredicto no es `✅ APROBADO`)*:
   - Lista breve y numerada de los cambios concretos (archivo, línea y qué se modificará) listos para aplicar en el siguiente turno tras confirmación del usuario.
   - Indicar qué hallazgos se corregirán por defecto (críticos + importantes) y cerrar preguntando confirmación directa (p. ej. *«¿Quieres que aplique estas correcciones ahora mismo?»*).
   - **No** generar un bloque de «prompt para copiar/pegar en otra IA» salvo que el usuario lo pida explícitamente.

## 6. Corrección directa en el turno siguiente (si el usuario confirma)

Cuando el usuario confirme aplicar las correcciones:
1. Aplica únicamente las correcciones acordadas sobre código/tests (sin alterar `docs/slices/SLICE-XX.md` salvo petición explícita).
2. Re-ejecuta `npm run typecheck`, `npm run db:migrate:local` (si cambiaron migraciones), `npm test` y `npm run build`.
3. Reporta archivos modificados, resultados reales y el veredicto actualizado.
