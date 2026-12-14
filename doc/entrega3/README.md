# Entrega 3 — Diseño de la interfaz y documentación
Análisis y Diseño de Aplicaciones · Grupo A · 2026–2027 · Turbine

**Equipo:** Grupo Perritos  
**Fecha prevista:** 14/12/2026

## Organización
- `report/`: documentos Markdown y sus versiones PDF finales (el PDF del informe Scrum es obligatorio según §4.6 de la guía). Los PDF se generan con [`doc/src/exportar_pdf.py`](../src/exportar_pdf.py) (requiere la librería `markdown` de Python y Google Chrome): `python exportar_pdf.py InformeScrum` regenera solo el informe Scrum.
- `diagrams/`: diagramas exportados (PNG o SVG).
- `sources/`: fuentes PlantUML (`.puml`).
- `prototipos/`: bocetos de las pantallas (`UI-xx.png`, uno o más por pantalla del catálogo), sin datos y con sus casos de uso.
- `entrega2_updated/`: registro de los artefactos de la Entrega 2 modificados en su sitio (así se conserva el historial Git) y de las correcciones de la Entrega 1 que afectan al diseño.

## Documentos
- [Informe Scrum](report/InformeScrum.md)
- [Diseño de interfaz](report/DisenoInterfaz.md)
- [Patrones de diseño](report/PatronesDiseno.md)
- [Manual de usuario](report/ManualUsuario.md)
- [Cambios en artefactos anteriores](entrega2_updated/README.md)

## Índice de entregables finales (rutas exactas)
| Entregable | Ruta |
|---|---|
| Informe Scrum (fuente / PDF) | [report/InformeScrum.md](report/InformeScrum.md) / [report/InformeScrum.pdf](report/InformeScrum.pdf) |
| Diseño de la interfaz (fuente / PDF) | [report/DisenoInterfaz.md](report/DisenoInterfaz.md) / [report/DisenoInterfaz.pdf](report/DisenoInterfaz.pdf) |
| Patrones de diseño (fuente / PDF) | [report/PatronesDiseno.md](report/PatronesDiseno.md) / [report/PatronesDiseno.pdf](report/PatronesDiseno.pdf) |
| Manual de usuario (fuente / PDF) | [report/ManualUsuario.md](report/ManualUsuario.md) / [report/ManualUsuario.pdf](report/ManualUsuario.pdf) |
| Pantallas (UI-01 a UI-26) | [prototipos/](prototipos/) (bocetos PNG) |
| Diagramas de navegación | Operativa: [sources/navegacion.puml](sources/navegacion.puml), [diagrams/navegacion.svg](diagrams/navegacion.svg). Administración: [sources/navegacion_admin.puml](sources/navegacion_admin.puml), [diagrams/navegacion_admin.svg](diagrams/navegacion_admin.svg) |
| Diagramas de patrones | [sources/](sources/) (`PD-*.puml`), [diagrams/](diagrams/) (`PD-*.svg`/`.png`) |
| Casos de uso y requisitos (Entrega 1 actualizada) | [../casos-de-uso/casos-uso-especificacion.md](../casos-de-uso/casos-uso-especificacion.md), [../requisitos/Requisitos V4 ACTUAL.md](../requisitos/Requisitos%20V4%20ACTUAL.md) |
| Cambios respecto a la Entrega 2 | [entrega2_updated/README.md](entrega2_updated/README.md) |

El prototipo opcional en: [Web](https://karimhs13.github.io/turbineh-project/#/).
Puedes entrar como `ana@turbineh.com` (responsable), `pablo@turbineh.com` (administrador) o `sara@turbineh.com` (superadministradora) con la contraseña `demo`.

