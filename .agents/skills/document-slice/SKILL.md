---
name: document-slice
description: >-
  Genera la especificación completa y verificable (docs/slices/SLICE-XX.md) de un
  vertical slice de InvoiceH (01 a 12), incluyendo contratos D1/R2/API, patrones GoF,
  UI, Definition of Done (DoD) y plan de tests rigurosos. Activar cuando el usuario
  invoque /document-slice <numero> o pida redactar un SLICE-XX.md.
---

# `/document-slice <numero>` — Especificación de Vertical Slice

Esta skill define el procedimiento exacto para redactar `docs/slices/SLICE-XX.md` en **InvoiceH**.

> **Regla de alcance:** en este comando solo redactas la especificación en `docs/slices/SLICE-XX.md`. **No implementes el código del slice**; la implementación se ejecutará después con `/implement-slice <numero>` (con el agente que el usuario elija).

---

## Paso 1: Validar el número de slice

1. Extrae el número de slice del argumento del usuario (por ejemplo `1` → `01`, `05` → `05`, `12` → `12`).
2. Comprueba que está en el rango `01`..`12`. Si falta o no es válido, pide el número al usuario antes de continuar.
3. Si `docs/slices/SLICE-XX.md` ya existe, pregunta al usuario si desea sobrescribirlo o refinarlo antes de editarlo.

---

## Paso 2: Leer fuentes de verdad y estado real del repositorio

Antes de redactar una sola línea, lee obligatoriamente:

1. `AGENTS.md` (invariantes no negociables y flujo entre agentes).
2. `IDEA.md` (visión y límites del producto).
3. `docs/ARCHITECTURE.md` (stack Cloudflare Workers, estructura de carpetas, patrones GoF, D1/R2, seguridad).
4. `docs/SLICES.md` (alcance general y dependencias del `SLICE-XX`).
5. Los requisitos y reglas aplicables a este slice en `Documentos para la IA/Requisitos V4 ACTUAL.md` (`FR-*`, `NFR-*`, `RB-*`, `A-*`, `Q-*`).
6. Las clases, atributos, enums y relaciones del módulo correspondiente en `Documentos para la IA/InvoiceH_Diagrama_Clases_Unificado.puml`.
7. Si `XX > 01`: inspecciona los `docs/slices/SLICE-*.md` previos y el estado actual del código (`migrations/`, `src/infrastructure/db/`, `src/worker/routes/`, `src/shared/`) para que la especificación encaje exactamente con los nombres, tablas y tipos ya existentes.

---

## Paso 3: Redactar `docs/slices/SLICE-XX.md` sin ambigüedades

Crea el archivo `docs/slices/SLICE-XX.md` siguiendo estrictamente esta estructura:

1. **Cabecera y metadatos**
   - Número y título del slice.
   - Dependencias previas (`SLICE-*`).
   - Módulos UML y requisitos/reglas trazados (`FR-*`, `NFR-*`, `RB-*`, `Q-*`).
   - Patrones GoF concretos a implementar en este slice.
2. **Objetivo, alcance exacto y exclusiones**
   - Qué entra exactamente en el slice.
   - Lista explícita de **qué queda fuera** (para evitar *scope creep* durante la implementación).
3. **Modelo de datos, migración D1 y almacenamiento R2**
   - Archivo de migración SQL esperado (p. ej. `migrations/000X_*.sql`) con columnas exactas, tipos SQLite (`INTEGER` en céntimos para dinero, `TEXT` UTC ISO-8601 para fechas, `version INTEGER` para concurrencia optimista si aplica), `PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE` e índices.
   - Esquema Drizzle correspondiente (`src/infrastructure/db/schema/*.ts`).
   - Claves y reglas de objetos R2 (si aplica en el slice).
   - Datos sintéticos de seed (si aplica).
4. **Contratos REST (Hono) y validación (Zod)**
   - Tabla de endpoints (`/api/v1/...`), método HTTP, roles permitidos y comportamiento de cartera/delegación.
   - Esquemas Zod compartidos en `src/shared/schemas/` (campos, tipos, restricciones y mensajes de error en español).
   - Códigos de respuesta exactos (`200`, `201`, `400`, `401`, `403`, `404`, `409`, `422`) y uso de `Idempotency-Key` si corresponde.
5. **Diseño de dominio, aplicación y Patrones GoF**
   - Archivos exactos a crear/modificar en `src/domain/`, `src/application/` y `src/infrastructure/`.
   - Definición concreta de interfaces, clases y métodos de cada patrón GoF de este slice (evitando patrones «de adorno»).
   - Reglas de negocio deterministas detalladas (fórmulas exactas, transiciones de estado válidas/inválidas, validaciones de borde).
6. **Interfaz de usuario (React + Tailwind CSS)**
   - Rutas de React Router, vistas, componentes y acciones principales.
   - Visibilidad y permisos diferenciados por rol (`Lector`, `Administrador`, `Superadministrador`).
   - Estados obligatorios: carga, vacío, error de validación sin perder datos, confirmación explícita en acciones irreversibles / deshacer en reversibles y diseño responsive escritorio + móvil.
7. **Definition of Done (DoD)**
   - Checklist verificable punto por punto que cubra:
     - Cumplimiento de todas las invariantes de `AGENTS.md` aplicables.
     - Implementación completa de migraciones, dominio/patrones, API, UI y seeds.
     - Ejecución limpia de `npx wrangler types` (si cambia `wrangler.jsonc`), `npm run db:migrate:local`, `npm run typecheck`, `npm test` y `npm run build`.
     - Cero regresiones en slices previos.
8. **Plan de tests rigurosos (Vitest)**
   - **Tests unitarios de dominio (`tests/domain/...`):** lista concreta de casos de prueba con entradas, comportamiento esperado y **casos límite críticos** (aritmética al céntimo, bordes de fechas/prorrateo, transiciones ilegales de `State`, reglas de `Strategy`, reacciones de `Observer`, bloqueos de `Proxy`, etc.).
   - **Tests de integración Workers/D1/R2 (`tests/integration/...`):** lista concreta de casos HTTP end-to-end (autorización por rol y cartera `403`, concurrencia optimista `409`, transacciones atómicas, idempotencia, persistencia en D1/R2 y auditoría inmutable).
   - **Guion breve de verificación manual en local (`npm run dev`):** pasos concretos para comprobar la UI y la demo.

---

## Paso 4: Autoverificación antes de responder

Antes de entregar el resultado al usuario, verifica que `docs/slices/SLICE-XX.md`:
- No deja ninguna decisión crítica ambigua o «a criterio del implementador».
- Respeta el 100 % de las invariantes de `AGENTS.md` (céntimos enteros, UTC, inmutabilidad, RBAC, compatibilidad V8 isolate de Cloudflare Workers).
- Está dimensionado para implementarse limpiamente en una única sesión.
- Incluye DoD verificable y tests rigurosos concretos (no genéricos).

Al finalizar, indica la ruta clicable de `docs/slices/SLICE-XX.md` y recuerda al usuario que ya puede ejecutar `/implement-slice XX` con la IA que elija.
