# Entrega 3 — Diseño de la interfaz y documentación
Análisis y Diseño de Aplicaciones · Grupo A · 2026–2027 · Turbine

**Equipo:** Grupo Perritos  
**Fecha prevista:** 11/12/2026

## Organización
- `report/`: documentos Markdown y sus versiones PDF finales (el PDF del informe Scrum es obligatorio según §4.6 de la guía). Los PDF se generan con [`doc/src/exportar_pdf.py`](../src/exportar_pdf.py) (requiere la librería `markdown` de Python y Google Chrome): `python exportar_pdf.py InformeScrum` regenera solo el informe Scrum.
- `diagrams/`: diagramas exportados (PNG o SVG).
- `sources/`: fuentes PlantUML (`.puml`).
- `prototipos/`: bocetos exportados (`UI-xx.png`, uno por pantalla del catálogo) y su fuente editable (HTML).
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
| Informe Scrum (pendiente de completar) | [report/InformeScrum.md](report/InformeScrum.md) / [report/InformeScrum.pdf](report/InformeScrum.pdf) |
| Diseño de la interfaz (fuente / PDF) | [report/DisenoInterfaz.md](report/DisenoInterfaz.md) / [report/DisenoInterfaz.pdf](report/DisenoInterfaz.pdf) |
| Patrones de diseño (fuente / PDF) | [report/PatronesDiseno.md](report/PatronesDiseno.md) / [report/PatronesDiseno.pdf](report/PatronesDiseno.pdf) |
| Manual de usuario (fuente / PDF) | [report/ManualUsuario.md](report/ManualUsuario.md) / [report/ManualUsuario.pdf](report/ManualUsuario.pdf) |
| Bocetos de pantalla (UI-01 a UI-26) | [prototipos/](prototipos/) (PNG) y [prototipos/fuente/](prototipos/fuente/) (HTML; se exportan con `exportar.py` o `exportar.mjs`) |
| Diagramas de navegación | Operativa: [sources/navegacion.puml](sources/navegacion.puml), [diagrams/navegacion.svg](diagrams/navegacion.svg). Administración: [sources/navegacion_admin.puml](sources/navegacion_admin.puml), [diagrams/navegacion_admin.svg](diagrams/navegacion_admin.svg) |
| Diagramas de patrones | [sources/](sources/) (`PD-*.puml`), [diagrams/](diagrams/) (`PD-*.svg`/`.png`) |
| Casos de uso y requisitos (Entrega 1 actualizada) | [../casos-de-uso/casos-uso-especificacion.md](../casos-de-uso/casos-uso-especificacion.md), [../requisitos/Requisitos V4 ACTUAL.md](../requisitos/Requisitos%20V4%20ACTUAL.md) |
| Cambios respecto a la Entrega 2 | [entrega2_updated/README.md](entrega2_updated/README.md) |

El prototipo opcional en [`app/`](../../app/) usa React y Vite con datos ficticios guardados en el navegador. Consulta las [instrucciones de ejecución y el alcance de la demo](../../app/README.md). Puedes entrar como `ana@turbineh.com` (responsable), `pablo@turbineh.com` (administrador) o `sara@turbineh.com` (superadministradora) con la contraseña `demo`.

Los enlaces de los PDF a otros archivos apuntan a la rama `main` del repositorio de GitHub. Las fuentes Markdown conservan sus enlaces relativos.

La coevaluación mediante el método de las bolas se tramita por el canal indicado por el profesorado.

## Comprobación antes de entregar
- [ ] Las pantallas principales y su navegación cubren los casos de uso relevantes, incluidos errores y alternativas.
- [ ] Los patrones responden a problemas reales y se reflejan en los modelos actualizados.
- [ ] El manual corresponde a los bocetos y a las funcionalidades especificadas.
- [ ] Los documentos enlazan los artefactos y los archivos son legibles y accesibles.
- [ ] Se han registrado los cambios con respecto a entregas anteriores.
- [ ] Se incluye el informe Scrum (Markdown y PDF).
- [ ] No queda ningún campo entre corchetes sin rellenar, ni ejemplos de la plantilla, ni `README` de relleno, ni `__MACOSX`.
- [ ] Todos los identificadores citados (CU, FR, RB, NFR, UI, PD) existen y coinciden con los de entregas anteriores.
- [ ] Los PNG y SVG de los diagramas modificados están regenerados.
- [ ] El repositorio es accesible para el profesorado.
