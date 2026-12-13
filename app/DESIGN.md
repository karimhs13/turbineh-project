# Turbine · plan de diseño (v3, desde cero)

Stack: React + Vite + Tailwind + shadcn/ui, solo frontend (datos de prueba en localStorage).
Herramientas: skills `frontend-design`, `impeccable` (audit/critique), `emil` (break-ui, mobile-native), Playwright para capturas.

## Para quién y para qué
Responsables de cartera y administradores de una gestoría que emiten facturas, persiguen cobros y resuelven incidencias.
La pantalla tiene que responder siempre a una pregunta: **"¿qué dinero está esperando a que yo haga algo?"**

## Color (tema cálido; los tokens permiten un segundo tema más adelante)
| Token | Hex | Uso |
|---|---|---|
| `papel` | `#FAF9F7` | fondo de la app |
| `piedra` | `#ECE8E1` | sidebar, cabeceras de tabla, separadores |
| `tinta` | `#2A2622` | texto (marrón casi negro, no `#111`) |
| `petroleo` | `#1E5A57` | acento: acción principal, foco, enlace activo |
| `musgo` | `#4F7A3A` | cobrado / pagada |
| `ocre` | `#B7791F` | pendiente / vencida |
| `ladrillo` | `#A8432F` | error / incidencia / incobrable |

El calor sale de los neutros (piedra, tinta), no del acento. Así se evita el cliché "crema + terracota".

## Tipografía
- Una sola familia: **Instrument Sans** (UI y titulares), con `font-variant-numeric: tabular-nums` en importes y tablas.
- Escala: 13 (meta) · 14 (tabla) · 16 (cuerpo) · 20 (título de sección) · 28 (título de página).
- Sin etiquetas en mayúsculas: las cabeceras de tabla van en minúscula inicial, 13 px, en `tinta/60`.

## Estructura
```
┌────────┬──────────────────────────────────────────────┐
│ sidebar│  barra: búsqueda global (/)   ·  avisos  ·  yo │
│ piedra ├──────────────────────────────────────────────┤
│        │  título  + acción principal a la derecha     │
│ Hoy    │  barra de filtros (chips: país, sector, ...) │
│ Client.│  ┌─────────────── tabla ──────────┐┌detalle┐ │
│ Factur.│  │                                ││ panel │ │
│ Cobros │  └────────────────────────────────┘└───────┘ │
│ Incid. │                                              │
└────────┴──────────────────────────────────────────────┘
Móvil: sidebar → Sheet; tabla → tarjetas; barra inferior de 5 entradas.
```
Todo alineado a la izquierda. Los importes se alinean a la derecha.

## Lo memorable (solo uno)
**La línea de vida de la factura**: un trazo horizontal borrador → aprobación → emitida → entregada → cobrada. Aparece en la ficha y, en miniatura, en cada fila de la tabla de facturas. El resto de la interfaz es silencioso.

## Pantallas y piezas
| Pantalla | Piezas shadcn | Construidas por nosotros |
|---|---|---|
| Login / recuperación | login-03, Field | — |
| Hoy | Card, Badge | lista de tareas por urgencia |
| Clientes (FR-04, FR-69, FR-83) | Data Table, Popover+Command (filtro por facetas: país, provincia, sector, estado, responsable), Checkbox | vistas guardadas, acciones masivas, exportar CSV |
| Ficha cliente (UI-05/06) | Tabs, Sheet, Form | — |
| Nueva factura | Field, useFieldArray, Select | tabla de líneas con totales, stepper, vista previa |
| Facturas (FR-17) | Data Table, ToggleGroup (periodo), Calendar rango | línea de vida mini, exportar CSV/PDF (impresión) |
| Cobros / conciliación | Resizable | maestro-detalle cobro ↔ candidatas |
| Aprobaciones, Incidencias, Avisos | Data Table, Dialog, Sonner | — |
| Análisis admin (FR-13) | **en espera** del profesor | — |

## Principios
1. El dinero manda: importes grandes, tabulares, siempre con su estado de color.
2. Un solo botón principal por pantalla.
3. Filtros visibles como chips quitables; la URL guarda el filtro.
4. Teclado: `/` busca, `Esc` cierra, foco visible en `petroleo`.
5. Movimiento solo como respuesta a una acción (abrir panel, confirmar), con `prefers-reduced-motion` respetado.

## Revisión contra lo genérico
- Descartado: cards idénticas con sombra gris para todo. Se usan tablas y superficies planas con bordes `piedra`.
- Descartado: acento terracota sobre crema (lo más típico de "cálido"). Se usa petróleo sobre neutros cálidos.
- Descartado: KPIs "número grande + flechita" como portada. Hoy es una lista de tareas.
