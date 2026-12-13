---
description: Genera la especificación completa y verificable (docs/slices/SLICE-XX.md) de un vertical slice de InvoiceH (01 a 12), incluyendo contratos D1/R2/API, patrones GoF, UI, DoD y plan de tests rigurosos.
argument-hint: <numero-de-slice (ej. 01, 6, 12)>
---

# `/document-slice $ARGUMENTS` — Especificación de Vertical Slice

Redacta la especificación completa `docs/slices/SLICE-XX.md` para el slice indicado en `$ARGUMENTS`.

> **Regla de alcance:** en este comando solo redactas la especificación en `docs/slices/SLICE-XX.md`. **No implementes el código del slice**; la implementación se ejecutará después con `/implement-slice <numero>` (con la IA que el usuario elija).

## 1. Validación inicial

1. Normaliza `$ARGUMENTS` a dos dígitos (`XX`, por ejemplo `1` → `01`, `12` → `12`). Si `$ARGUMENTS` está vacío o fuera de `01`..`12`, detente y pide al usuario el número de slice.
2. Si `docs/slices/SLICE-XX.md` ya existe, pregunta al usuario si desea sobrescribirlo o refinarlo antes de editarlo.

## 2. Lectura obligatoria de fuentes de verdad y estado real del repo

Antes de redactar, lee obligatoriamente:
1. `AGENTS.md` (invariantes no negociables).
2. `IDEA.md` (visión y límites del producto).
3. `docs/ARCHITECTURE.md` (stack Cloudflare Workers, carpetas, patrones GoF, D1/R2, seguridad).
4. `docs/SLICES.md` (alcance general y dependencias del `SLICE-XX`).
5. Requisitos y reglas aplicables en `Documentos para la IA/Requisitos V4 ACTUAL.md` (`FR-*`, `NFR-*`, `RB-*`, `A-*`, `Q-*`).
6. Clases, atributos, enums y relaciones del módulo correspondiente en `Documentos para la IA/InvoiceH_Diagrama_Clases_Unificado.puml`.
7. Si `XX > 01`: inspecciona los `docs/slices/SLICE-*.md` previos y el estado actual del código (`migrations/`, `src/infrastructure/db/`, `src/worker/routes/`, `src/shared/`) para mantener coherencia exacta con nombres, tablas y tipos ya existentes.

## 3. Estructura obligatoria de `docs/slices/SLICE-XX.md`

Redacta el archivo sin ambigüedades incluyendo:

1. **Cabecera y metadatos:** número, título, dependencias previas, módulos UML, requisitos/reglas (`FR-*`, `NFR-*`, `RB-*`, `Q-*`) y patrones GoF concretos.
2. **Objetivo, alcance exacto y exclusiones explícitas** (qué entra y qué queda fuera para evitar *scope creep*).
3. **Modelo de datos, migración D1 y almacenamiento R2:** archivo SQL `migrations/000X_*.sql` (tipos SQLite `INTEGER` en céntimos, `TEXT` UTC ISO-8601, `version INTEGER` si aplica, `PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE`, índices), esquema Drizzle (`src/infrastructure/db/schema/*.ts`), objetos R2 y seeds sintéticos si aplica.
4. **Contratos REST (Hono) y validación (Zod):** tabla de endpoints `/api/v1/...`, roles permitidos, reglas de cartera/delegación, esquemas Zod en `src/shared/schemas/`, códigos HTTP exactos (`200/201/400/401/403/404/409/422`) y cabecera `Idempotency-Key` si corresponde.
5. **Diseño de dominio, aplicación y Patrones GoF:** archivos exactos en `src/domain/`, `src/application/` y `src/infrastructure/`, interfaces/clases/métodos concretos de cada patrón GoF y reglas de negocio deterministas detalladas.
6. **Interfaz de usuario (React + Tailwind CSS):** rutas, vistas, formularios, permisos por rol (`Lector`, `Administrador`, `Superadministrador`), estados de carga/vacío/error, confirmación en acciones irreversibles y diseño responsive.
7. **Definition of Done (DoD):** checklist verificable punto por punto (invariantes de `AGENTS.md`, entregables completos, `wrangler types`, `db:migrate:local`, `typecheck`, `test`, `build` y cero regresiones).
8. **Plan de tests rigurosos (Vitest):**
   - Tests unitarios de dominio (`tests/domain/...`) con casos límite críticos.
   - Tests de integración Workers/D1/R2 (`tests/integration/...`) con RBAC `403`, concurrencia `409`, transacciones atómicas, idempotencia y auditoría.
   - Guion breve de verificación manual con `npm run dev`.

## 4. Autoverificación y cierre

Verifica que `docs/slices/SLICE-XX.md` no deja decisiones críticas «a criterio del implementador», respeta el 100 % de las invariantes de `AGENTS.md` y está dimensionado para una única sesión de implementación. Indica la ruta generada y recuerda al usuario que ya puede lanzar `/implement-slice XX` con la IA que prefiera.
