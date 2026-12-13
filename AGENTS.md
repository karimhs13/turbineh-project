# AGENTS.md — InvoiceH

Guía compartida para todos los agentes de IA que trabajan en el repositorio **InvoiceH** (aplicación web universitaria para la asignatura *Análisis y Diseño de Aplicaciones*, caso de estudio **TurbineH**).

---

## 1. Contexto del proyecto

- **Producto:** plataforma web de facturación recurrente/puntual y gestión de cobros para TurbineH, implementada como proyecto universitario demostrable con **datos sintéticos** e **integraciones externas simuladas** (Email, WhatsApp y Pasarela/Banco).
- **Stack:** monolito modular en **TypeScript estricto** sobre **Cloudflare Workers** + **Workers Static Assets** (`@cloudflare/vite-plugin`), **Hono** (API REST), **React + Vite + Tailwind CSS** (SPA), **Cloudflare D1 (SQLite)** con **Drizzle ORM**, **Cloudflare R2** (archivos privados), **`pdf-lib`** (PDFs en V8 isolate), **Zod** y **Vitest**.
- **Objetivo operativo:** ejecutable en local en cualquier ordenador con `npm install` + migraciones/seed D1 local + `npm run dev` (sin Docker ni servicios de pago), y desplegable en Cloudflare Workers.

---

## 2. Mapa de documentación (fuentes de verdad)

Leer siempre en este orden de prioridad:

1. [`IDEA.md`](./IDEA.md) — Visión de producto, perfiles, pilares y límites (qué es y qué no es InvoiceH).
2. [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — Stack, estructura de carpetas, módulos UML, patrones GoF, persistencia D1/R2, seguridad/RBAC y simuladores.
3. [`docs/SLICES.md`](./docs/SLICES.md) — Mapa general de los 12 vertical slices y sus dependencias.
4. `docs/slices/SLICE-XX.md` — Especificación detallada, contratos, DoD y plan de tests rigurosos de cada slice.
5. [`Documentos para la IA/Requisitos V4 ACTUAL.md`](./Documentos%20para%20la%20IA/Requisitos%20V4%20ACTUAL.md) y [`Documentos para la IA/InvoiceH_Diagrama_Clases_Unificado.puml`](./Documentos%20para%20la%20IA/InvoiceH_Diagrama_Clases_Unificado.puml) — Especificación funcional/reglas de negocio (`FR-*`, `NFR-*`, `RB-*`, `Q-*`) y modelo de dominio UML de referencia.

---

## 3. Flujo de trabajo por fases y comandos compartidos

Este proyecto separa explícitamente **tres fases** mediante comandos disponibles tanto en **Gemini (Antigravity)** como en **Claude Code**, permitiendo al usuario elegir qué IA usar en cada paso (por ejemplo, cruzar modelos entre implementación y auditoría):

### `/document-slice <numero>` — Especificación (`docs/slices/SLICE-XX.md`)
- Redacta cada `docs/slices/SLICE-XX.md` basándose en `IDEA.md`, `docs/ARCHITECTURE.md`, `docs/SLICES.md`, los documentos de `Documentos para la IA/` y el estado real del repositorio.
- Garantiza que cada `SLICE-XX.md` sea **autocontenido, verificable y sin ambigüedades**, incluyendo:
  1. Objetivo, alcance exacto y exclusiones explícitas.
  2. Tablas/migraciones D1, objetos R2 y contratos REST/Zod.
  3. Clases/interfaces de dominio y patrones GoF concretos a implementar.
  4. Requisitos de interfaz de usuario (vistas, estados vacíos/carga/error, permisos por rol).
  5. **Definition of Done (DoD)** punto por punto.
  6. **Plan de tests rigurosos** (unitarios de dominio, integración en Workers/D1 y casos límite críticos).
- No implementa código ni deja decisiones críticas «a criterio del implementador».

### `/implement-slice <numero>` — Implementación vertical
- Implementa el slice **estrictamente** siguiendo `docs/slices/SLICE-XX.md` y `docs/ARCHITECTURE.md`.
- Construye la entrega vertical completa (migración + dominio/patrones + API + UI + seeds si aplica + tests Vitest) y verifica el 100 % del DoD antes de dar el slice por terminado.
- Ver [`CLAUDE.md`](./CLAUDE.md) para convenciones adicionales de implementación en Claude Code.

### `/check-slice <numero(s)>` — Auditoría y corrección en dos pasos
- Audita uno o varios slices (`1`, `01 02`, `1-3`) en modo **solo lectura** frente a `docs/slices/SLICE-XX.md`, `docs/ARCHITECTURE.md` y las invariantes de este archivo, ejecutando verificaciones reales (`typecheck`, `db:migrate:local`, `test`, `build`).
- Si detecta hallazgos, propone un plan concreto listo para aplicar directamente en el turno siguiente si el usuario lo confirma.

---

## 4. Invariantes no negociables del dominio y la arquitectura

Ningún slice ni agente puede violar estas reglas:

1. **Precisión financiera al céntimo (`INTEGER`):** jamás usar `float`/`number` decimal para almacenar o sumar dinero. Todos los importes en D1 y en el dominio van en **céntimos enteros** (y porcentajes en puntos básicos) usando `src/shared/money.ts`.
2. **Fechas en UTC:** persistir marcas temporales en ISO-8601 UTC (`src/shared/datetime.ts`), separando fecha contable (`YYYY-MM-DD`) de instantes de auditoría.
3. **Inmutabilidad legal:** una factura en estado `EMITIDA` (o posterior) **no se edita ni se borra físicamente**. Sus datos fiscales, categoría, divisa, tasa de cambio y PDF en R2 quedan congelados. Las correcciones legales se hacen mediante `FacturaRectificativa`.
4. **Numeración correlativa sin saltos ni duplicados:** `BORRADOR` y `MIGRADA` no consumen serie. El número oficial se asigna atómicamente al emitir dentro de una transacción en D1.
5. **RBAC centralizado e inclusivo:** jerarquía `Lector (1) < Administrador (2) < Superadministrador (3)`. Ningún endpoint ejecuta consultas sin pasar por el control central de permisos, cartera asignada y delegaciones vigentes. Prohibida la autoaprobación por encima del umbral.
6. **Descargas privadas (sin URLs públicas de R2):** todo PDF, adjunto o paquete se sirve únicamente por endpoints autenticados protegidos por `SecureDocumentProxy`.
7. **Auditoría *append-only* y RGPD:** `RegistroAuditoria` es estrictamente de solo lectura (`INSERT` / `SELECT`). Las solicitudes de supresión RGPD anonimizan datos personales operativos sin borrar facturas, PDFs ni auditoría.
8. **Concurrencia optimista e idempotencia:** las entidades editables validan `version` (`409 Conflict` en colisión); las tareas batch y endpoints críticos usan claves de idempotencia.
9. **Compatibilidad 100 % Cloudflare Workers (V8 isolate):** prohibidas dependencias que requieran binarios nativos de Node, filesystem local o Puppeteer/Chromium. Usar `pdf-lib` y Web Crypto API (`PBKDF2-SHA256`).
10. **Sin IA ni servicios de pago reales:** toda la lógica de negocio es determinista; Email, WhatsApp y Pasarela/Banco funcionan mediante adaptadores simulados. Nunca incluir datos personales reales ni secretos en el repositorio.

---

## 5. Disciplina de Patrones de Diseño (Sesión 3.1)

Los patrones de diseño documentados en `docs/ARCHITECTURE.md` (Factory Method, Builder, Singleton acotado al isolate, Adapter, Proxy, Facade, Decorator, State, Strategy, Observer, Template Method, Command) son parte central de la evaluación académica:

- Implementarlos con nombres claros, interfaces explícitas y responsabilidad real (nunca «de adorno»).
- Respetar el Principio Abierto/Cerrado y el bajo acoplamiento entre `src/domain`, `src/application`, `src/infrastructure` y `src/worker`.

---

## 6. Comandos estándar del proyecto

*(Disponibles a partir de `SLICE-01`)*:

```bash
npm install                  # Instalar dependencias
npm run db:migrate:local     # Aplicar migraciones SQL en D1 local
npm run db:seed:local        # Cargar datos sintéticos de demostración
npm run dev                  # Levantar React + Hono Worker + D1 + R2 locales
npm test                     # Ejecutar suite de tests Vitest
npm run typecheck            # Verificar TypeScript estricto (tsc --noEmit)
npm run build                # Compilar cliente y verificar bundle del Worker
npx wrangler types           # Regenerar tipos Env tras cambiar wrangler.jsonc
```
