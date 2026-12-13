---
name: check-slice
description: >-
  Audita y verifica la implementación de uno o varios vertical slices de InvoiceH
  (ej. /check-slice 1, /check-slice 01 02, /check-slice 1-3) frente a su especificación
  docs/slices/SLICE-XX.md, docs/ARCHITECTURE.md y las invariantes de AGENTS.md.
  Auditoría de solo lectura en la primera pasada, con plan listo para aplicar correcciones
  directamente en el siguiente turno.
---

# `/check-slice <numero(s)>` — Auditoría de Vertical Slice

Esta skill define el protocolo de **revisión rigurosa** para comprobar cómo ha quedado la implementación de uno o varios vertical slices.

> **Regla de ejecución en dos pasos:** Durante la ejecución de `/check-slice`, realiza una **auditoría de solo lectura** (no modifiques código, tests ni `docs/slices/SLICE-XX.md` sin confirmación). Si detectas hallazgos, asume que **el siguiente mensaje del usuario en este mismo chat será para aplicar las correcciones directamente**, por lo que cierra el informe con un plan concreto de cambios listo para ejecutar en cuanto el usuario lo confirme.

---

## Paso 1: Parsear los números de slice

1. Extrae uno o varios números de slice del argumento del usuario. Soporta:
   - Individual: `/check-slice 1`, `/check-slice 05`
   - Lista separada por espacios o comas: `/check-slice 1 2 3`, `/check-slice 1,2,3`
   - Rango: `/check-slice 1-3`
2. Normaliza cada número a dos dígitos (`01`..`12`). Si falta o está fuera de rango, pídelo al usuario antes de empezar.
3. Comprueba que existe `docs/slices/SLICE-XX.md` para cada slice solicitado. Si alguno no existe, indícalo claramente.

---

## Paso 2: Leer especificación y marco de referencia

Para cada slice `XX` solicitado, lee:
1. `AGENTS.md` (las 10 invariantes no negociables).
2. `docs/ARCHITECTURE.md` (stack, estructura, patrones GoF, reglas de Workers/D1/R2).
3. `docs/slices/SLICE-XX.md` (alcance, exclusiones, migración D1, R2, contratos REST/Zod, patrones GoF, UI, **DoD** y **plan de tests rigurosos**).

---

## Paso 3: Ejecutar verificaciones reales (sin suponer nada)

Ejecuta en el workspace los comandos de validación (si el proyecto ya tiene `package.json`, a partir de `SLICE-01`):

1. `npm run typecheck` — confirmar 0 errores de TypeScript estricto.
2. `npm run db:migrate:local` — confirmar que todas las migraciones D1 aplican limpiamente.
3. `npm test` — confirmar que el 100 % de los tests pasan (incluidos slices anteriores).
4. `npm run build` — confirmar que compila el cliente y el bundle del Worker sin errores.
5. Escaneo rápido de higiene en `src/` y `tests/`:
   - Buscar tests omitidos o desactivados (`.skip`, `.only`, `xit`, `xdescribe`, `test.todo`).
   - Buscar escapes de tipado (`as any`, `: any`, `@ts-ignore`, `@ts-expect-error`).
   - Buscar dependencias o APIs incompatibles con el V8 isolate de Cloudflare Workers (`node:fs`, `puppeteer`, `playwright`, `better-sqlite3`, URLs públicas de R2).

---

## Paso 4: Auditoría profunda del código del slice

Inspecciona los archivos reales implementados para cada `SLICE-XX` y comprueba punto por punto:

1. **Datos y persistencia (`migrations/`, `src/infrastructure/db/`, `seeds/`):**
   - ¿Coinciden tablas, columnas, claves foráneas, `UNIQUE`, índices y tipos (`INTEGER` en céntimos, `TEXT` UTC, `version INTEGER`) con `SLICE-XX.md`?
   - ¿Hay operaciones atómicas donde se exige (numeración de serie, idempotencia)?
2. **Contratos API y validación (`src/worker/routes/`, `src/shared/schemas/`):**
   - ¿Existen todos los endpoints especificados con sus códigos HTTP (`200/201/400/401/403/404/409`) y validación Zod?
   - ¿Pasan todos por el control centralizado de autenticación/RBAC/cartera?
3. **Dominio y Patrones GoF (`src/domain/`, `src/application/`, `src/infrastructure/`):**
   - ¿Están implementados los patrones GoF exigidos en `SLICE-XX.md` con interfaces claras y responsabilidad real (no «de adorno»)?
   - ¿Se respetan las reglas de negocio deterministas y casos límite?
4. **Interfaz de usuario (`src/client/`):**
   - ¿Existen las rutas, vistas, formularios, estados (carga/vacío/error), permisos visibles por rol y diseño responsive pedidos?
5. **Tests rigurosos (`tests/domain/`, `tests/integration/`):**
   - Compara uno por uno los casos definidos en `docs/slices/SLICE-XX.md` contra los tests implementados.
   - Comprueba que prueban lógica real (no mocks que anulan el dominio ni aserciones triviales).
6. **Invariantes de `AGENTS.md` y *scope creep*:**
   - ¿Se respeta la precisión al céntimo, UTC, inmutabilidad, auditoría *append-only*, descargas privadas por Proxy y ausencia de secretos/datos reales?
   - ¿Se mantuvo el alcance dentro del slice sin romper slices anteriores?

---

## Paso 5: Emitir el informe de auditoría

Presenta un informe conciso y accionable con esta estructura (si se revisan varios slices, una sección por slice más un veredicto global):

1. **Veredicto:** `✅ APROBADO` | `⚠️ APROBADO CON OBSERVACIONES` | `❌ REQUIERE CORRECCIONES`
2. **Estado de verificación automática:** tabla con `typecheck`, `db:migrate:local`, `npm test` (nº de tests pasados/fallidos/omitidos), `npm run build` e higiene (`any` / `.skip`).
3. **Checklist del DoD:** estado (`✅` / `⚠️` / `❌`) frente a cada punto del DoD de `SLICE-XX.md`.
4. **Patrones GoF, Invariantes y Tests rigurosos:** resumen breve de lo verificado y si falta algún caso límite.
5. **Hallazgos (con enlaces a archivo y línea):**
   - **Críticos (bloqueantes):** incumplimientos del DoD, invariantes rotas, bugs o tests faltantes/fallando.
   - **Importantes:** desviaciones de contrato, patrones incompletos o validaciones débiles.
   - **Menores (opcionales):** mejoras de claridad o UX sin bloqueo.
6. **Plan de corrección directa en este chat** *(incluir solo si el veredicto no es `✅ APROBADO`)*:
   - Lista breve y numerada de los cambios concretos (archivo, línea y qué se modificará) que aplicarás directamente en el siguiente turno si el usuario lo confirma.
   - Indicar qué hallazgos se corregirán por defecto (críticos + importantes, y opcionalmente menores) y cerrar pidiendo confirmación directa al usuario (p. ej. *«¿Quieres que aplique estas correcciones ahora mismo?»*).
   - **No** generar un bloque de «prompt para copiar/pegar en otra IA» salvo que el usuario lo pida explícitamente.

---

## Paso 6: Corrección directa en el turno siguiente (si el usuario confirma)

Cuando el usuario responda pidiendo aplicar las correcciones (todo el plan o un subconjunto de puntos):

1. Aplica únicamente las correcciones acordadas sobre código/tests (sin alterar `docs/slices/SLICE-XX.md` salvo petición explícita).
2. Re-ejecuta las verificaciones reales necesarias (`npm run typecheck`, `npm run db:migrate:local` si hubo cambios en migraciones, `npm test` y `npm run build`).
3. Confirma los archivos modificados, el resultado de las verificaciones y emite el veredicto actualizado (`✅ APROBADO` si ya no quedan bloqueos ni hallazgos pendientes).
