# Entrega 3 — Diseño de la interfaz y documentación
Análisis y Diseño de Aplicaciones · Grupo A · 2026–2027 · Turbine

**Equipo:** Grupo Perritos  
**Fecha prevista:** 11/12/2026

## Organización
- `report/`: documentos Markdown y sus versiones PDF finales (el PDF del informe Scrum es obligatorio según §4.6 de la guía). Los PDF se generan con [`doc/src/exportar_pdf.py`](../src/exportar_pdf.py) (requiere la librería `markdown` de Python y Google Chrome): `python exportar_pdf.py InformeScrum` regenera solo el informe Scrum.
- `diagrams/`: diagramas exportados (PNG o SVG).
- `sources/`: fuentes PlantUML (`.puml`).
- `prototipos/`: bocetos exportados (`UI-xx.png`) y su fuente editable (HTML).
- `entrega2_updated/`: registro de los artefactos de la Entrega 2 modificados en su sitio (así se conserva el historial Git) y de las correcciones de la Entrega 1 que afectan al diseño.

## Documentos
- [Informe Scrum](report/InformeScrum.md)
- [Diseño de interfaz](report/DisenoInterfaz.md)
- [Patrones de diseño](report/PatronesDiseno.md)
- [Manual de usuario](report/ManualUsuario.md)
- [Cambios en artefactos anteriores](entrega2_updated/README.md)

No se ha realizado la implementación opcional. El método de las bolas se gestiona por separado mediante el procedimiento establecido.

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
