# Turbine · prototipo de interfaz (v3)

Solo frontend: React + Vite + Tailwind + shadcn/ui. No hay servidor; los datos de ejemplo se guardan en el navegador (localStorage).
El plan de diseño está en [DESIGN.md](DESIGN.md). La versión anterior en HTML sigue en `../web/`.

## Arrancar
```bash
cd app
npm install
npm run dev      # http://localhost:5173
npm run build    # genera dist/ (se puede abrir con npm run preview)
```

## Usuarios de prueba (cualquier contraseña de 4+ caracteres)
- `ana@turbineh.com`: responsable, ve solo su cartera.
- `pablo@turbineh.com`: administrador, ve todos los clientes y aprueba facturas.

"Restablecer datos de ejemplo" está en el menú del usuario (abajo a la izquierda).

## Qué cubre
| Pantalla | Requisitos |
|---|---|
| Hoy: tareas ordenadas por urgencia | panel de trabajo diario |
| Clientes: filtros por país, provincia, sector, estado y responsable; favoritos, recientes, con deuda; vistas guardadas; acciones masivas; exportar CSV/PDF | FR-04, FR-69, FR-83, FR-68 |
| Búsqueda global (`/` o Ctrl+K): nombre, razón social, NIF, contacto, email, factura | FR-69 |
| Ficha de cliente | UI-05, UI-06 |
| Facturas: periodo semana/mes/año/fechas, estado, cobro, país; totales facturado/cobrado/pendiente; exportar | FR-17, FR-68 |
| Nueva factura en 3 pasos con líneas editables y vista previa; umbral de aprobación; aviso de importe atípico | CU-21, FR-49 |
| Cobros: lista y detalle lado a lado; pago parcial o de más abre incidencia | conciliación |
| Aprobaciones (admin), Incidencias (UI-12), Avisos | RB-07 |

Las exportaciones quedan registradas (FR-80) y solo incluyen lo que el usuario puede ver (NFR-42).

## Pendiente
- Análisis de ventas del administrador (FR-13): en espera de la respuesta del profesor.
- La aprobación pedida por un administrador sin un segundo administrador queda colgada, como se acordó.
- Segundo tema de color: los colores ya son variables en `src/index.css`.
