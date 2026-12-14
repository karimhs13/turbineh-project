# Diseño de la interfaz gráfica
**Equipo:** Grupo Perritos · **Versión:** 2.2 (14/12/2026)

Aquí se describe cómo será la interfaz web de Turbine: para quién es, qué aspecto tiene, qué pantallas hay y cómo se pasa de una a otra. Cada pantalla parte de un caso de uso de la Entrega 1 ([especificación](../../casos-de-uso/casos-uso-especificacion.md)) y de los [requisitos](../../requisitos/Requisitos%20V4%20ACTUAL.md), así que no aparece ninguna funcionalidad nueva. Como ampliación, la entrega incluye una web funcional ([`app/`](../../../app/README.md)) construida a partir de estos bocetos.

## 1. Contexto de uso

- **Usuarios.** Solo el personal de TurbineH, con la jerarquía de RB-01: *Responsable (personal operativo)* ← *Administrador* ← *Superadministrador*. Cada rol hereda lo que puede hacer el anterior. El cliente, la gestoría y los sistemas externos no tienen pantallas: reciben correos, el paquete de la gestoría o usan la API (CU-52, CU-53).
- **Cartera.** Un responsable solo ve sus clientes y los que le han delegado. El administrador ve todos (UR-02, FR-03, NFR-04). Si alguien abre un cliente o una factura fuera de su cartera, la interfaz responde «no existe o no está en tu cartera» (CU-12 FE-1, CU-29 FE-1).
- **Dispositivos.** La interfaz es responsive (NFR-02). En el móvil, el menú lateral se sustituye por una barra inferior con Inicio, Hoy, Clientes, Cobros y Más. Los botones son grandes y no dependen del paso del ratón (NFR-48).

## 2. Sistema visual

| Elemento | Decisión |
|---|---|
| Color principal | Turquesa `#0D7F7B` para el botón principal de cada pantalla, el elemento activo del menú y los enlaces. Texto principal `#0B1F2E` sobre fondo `#F5F8F8`; tarjetas en blanco; texto secundario `#56676F`; bordes `#DCE5E6`. |
| Colores de estado | Bien `#2F7D4F` (pagada, entregada, activo), aviso `#B7791F` (pendiente, por validar, retenido) y mal `#A8432F` (vencida, fallida, bloqueado). El estado se escribe siempre en texto, además de con el color. |
| Tipografía | Instrument Sans, una sola familia. Títulos de pantalla de 28 px; texto de 14 px. Las cifras usan dígitos de ancho fijo para que las columnas de importes queden alineadas. |
| Componentes | Tarjetas con borde fino y esquinas de 8 px, tablas, pestañas, diálogos modales para las acciones sobre un elemento y avisos breves que confirman cada acción. |
| Estructura | Menú lateral fijo, cabecera con buscador y contenido con un ancho máximo de 1150 px. |

**Cómo leer los bocetos.** Los bocetos no llevan datos: las tarjetas solo tienen su título, las tablas tienen las columnas pero no filas, y en las listas cada dato es una barra gris. El panel de la derecha dice qué pantalla es, quién la usa y qué casos de uso cubre. Las pantallas más importantes (UI-02, UI-04, UI-07, UI-08, UI-10 y UI-11) llevan además notas numeradas.

## 3. Catálogo de pantallas

| ID | Pantalla | Ruta | Actor mínimo | Casos de uso |
|---|---|---|---|---|
| UI-01 | Inicio de sesión y recuperación | — (sin sesión) | Responsable | CU-01, CU-02 |
| UI-02 | Inicio, Hoy y Avisos | `/`, `/hoy`, `/avisos` | Responsable | CU-38, CU-39 |
| UI-03 | Clientes: búsqueda, filtros y asignación | `/clientes` | Responsable; asignar y delegar: Administrador | CU-11, CU-04 |
| UI-04 | Ficha del cliente | `/clientes/:id` | Responsable | CU-12, CU-08, CU-09, CU-13 |
| UI-05 | Alta de cliente | `/clientes` › Nuevo cliente | Responsable | CU-05, CU-06 |
| UI-06 | Suscripción | Ficha › Suscripción | Responsable | CU-14, CU-15, CU-16 |
| UI-07 | Baja y anonimización | Ficha › ⋯ | Baja: Responsable; anonimizar: Administrador | CU-17, CU-54 |
| UI-08 | Nueva factura | `/facturas/nueva` | Responsable | CU-20, CU-21, CU-22 |
| UI-09 | Aprobaciones | `/aprobaciones` | Solicitar: Responsable; resolver: Administrador | CU-26, CU-27 |
| UI-10 | Facturas y detalle de factura | `/facturas`, `/facturas/:id` | Responsable | CU-29, CU-23, CU-24 |
| UI-11 | Cobros y conciliación | `/cobros` | Responsable | CU-35, CU-36 |
| UI-12 | Incidencias | `/incidencias` | Responsable | CU-40 |
| UI-13 | Usuarios | `/usuarios` | Administrador | CU-03 |
| UI-14 | Fusionar o reactivar ficha | Ficha › Duplicados | Administrador | CU-07 |
| UI-15 | Importaciones | `/importaciones` | Administrador | CU-10, CU-32 |
| UI-16 | Tramos y tarifas | `/tramos` | Tabla: Superadministrador; revisión: Administrador | CU-18, CU-19 |
| UI-17 | Más acciones de una factura emitida | Factura › Más acciones | Administrador; pausar: responsable con permiso | CU-28, CU-34, CU-37 |
| UI-18 | Catálogo | `/catalogo` | Administrador | CU-30 |
| UI-19 | Presupuestos | `/presupuestos` | Responsable | CU-31 |
| UI-20 | Dashboard financiero | `/dashboard` | Administrador | CU-41, CU-42 |
| UI-21 | Informes y paquete para la gestoría | `/informes` | Informes: Responsable; paquete: Administrador | CU-43, CU-45 |
| UI-22 | Periodos | `/periodos` | Administrador; reabrir: Superadministrador | CU-44 |
| UI-23 | Configuración | `/configuracion` | Administrador; parámetros: Superadministrador | CU-46, CU-47 |
| UI-24 | Plantillas | `/plantillas` | Administrador | CU-48 |
| UI-25 | Auditoría | `/auditoria` | Superadministrador | CU-49 |
| UI-26 | Salud y copias | `/salud` | Superadministrador | CU-50, CU-51 |

**Cobertura.** 50 de los 54 casos de uso tienen pantalla. Los otros cuatro no los usa ninguna persona: CU-25 y CU-33 los lanza el planificador (su efecto se ve en UI-02, UI-10 y UI-26), y CU-52 y CU-53 se usan a través de la API REST.

## 4. Navegación

Todas las pantallas comparten un **menú lateral** (Inicio, Hoy, Clientes, Facturas, Presupuestos, Cobros, Aprobaciones, Incidencias, Informes y Avisos), cada opción con su contador de pendientes. El grupo **Administración** solo lo ven los administradores (RB-01), y Auditoría y Salud y copias, solo el superadministrador. Arriba siempre están el **buscador global** (tecla `/` o Ctrl+K: cliente, NIF, contacto o número de factura, FR-69), el cambio de tema y la campana de avisos. Si alguien escribe la ruta de una pantalla para la que su rol no tiene permiso, vuelve a Inicio.

Los recorridos más habituales:

- **Desde Inicio y Hoy (UI-02):** cada tarea lleva directamente a donde se resuelve: un cobro retenido a UI-11, una incidencia a UI-12, un fallo de entrega o un borrador a UI-10 y una aprobación a UI-09 (FR-66, NFR-41).
- **Clientes:** de UI-03 se va a la ficha (UI-04), que reúne en pestañas los contactos, la suscripción (UI-06), los comentarios y los duplicados (UI-14). Desde la ficha se abren el alta de factura (UI-08) y la baja o la anonimización (UI-07).
- **Facturas:** UI-08 → emitir → UI-10. Si la factura supera el umbral, pasa a UI-09; cuando se aprueba, queda «Lista para emitir» en UI-10. Desde UI-10, «Más acciones» abre UI-17. UI-19 convierte un presupuesto aceptado en un borrador de UI-08.
- **Cerrar sesión:** está en el menú del usuario, abajo a la izquierda, y devuelve a UI-01.

Todas las transiciones, con sus condiciones, están en los modelos de navegación de la [parte operativa](../diagrams/navegacion.png) y de la [administración](../diagrams/navegacion_admin.png).

## 5. Pantallas

### UI-01 — Inicio de sesión y recuperación
*CU-01, CU-02 · FR-01, FR-18, FR-19, FR-72*

![UI-01](../prototipos/UI-01.png)

- Si el correo o la contraseña no son válidos, el mensaje es genérico: «El email o la contraseña no son correctos». Tras 5 fallos seguidos, el acceso se bloquea dos minutos (CU-01 FE-2). Una cuenta desactivada no puede entrar (CU-01 FE-3).
- «He olvidado la contraseña» pide el email y siempre responde lo mismo, exista o no la cuenta. El enlace caduca en 30 minutos (CU-02, CU-02 FE-1).

### UI-02 — Inicio, Hoy y Avisos
*CU-38, CU-39 · UR-02, FR-27, FR-66, NFR-41, NFR-48*

![UI-02 Inicio](../prototipos/UI-02.png)

![UI-02 Hoy](../prototipos/UI-02-hoy.png)

- **Inicio** reúne las cifras que piden una acción: lo que queda por cobrar y lo vencido, los cobros sin asignar, las incidencias, lo facturado en el mes, los clientes por validar, y las aprobaciones (si es administrador) o los borradores (si es responsable). Cada cifra abre el listado ya filtrado. Al administrador se le añade la gráfica de facturación.
- **Hoy** ordena las tareas por urgencia (rojo, ámbar, gris). Si no hay ninguna, muestra «No hay nada esperando por ti» (CU-38 FE-1).

![UI-02 móvil](../prototipos/UI-02-movil.png)

![UI-02 Avisos](../prototipos/UI-02-avisos.png)

- **Avisos:** al abrir un aviso, se marca como leído y se salta a lo que lo originó. La pantalla tiene un filtro «Solo sin leer» y una preferencia para recibir los avisos informativos en un resumen diario (CU-39). Las alertas operativas no se cierran solo con leerlas: siguen en Hoy hasta que se resuelve su origen (RB-25).

### UI-03 — Clientes
*CU-11, CU-04 · FR-04, FR-41, FR-68, FR-69, FR-73, NFR-42*

![UI-03](../prototipos/UI-03.png)

- Filtros por país, provincia, sector, estado y responsable, más los grupos Favoritos, Recientes y Con deuda. Los filtros se guardan en la URL y pueden guardarse como **vista** con nombre. «Exportar» genera un CSV o un PDF solo con lo que el usuario ve, y la exportación queda registrada.
- **Selección masiva:** marcar como favoritos y, si es administrador, «Cambiar responsable» o «Delegar temporalmente». La delegación pide la persona y la fecha de fin; el responsable no cambia (CU-04).
- Si ningún cliente cumple los filtros, la pantalla muestra «Ningún cliente cumple estos filtros» y ofrece quitarlos (CU-11 FE-1).

### UI-04 — Ficha del cliente
*CU-12, CU-08, CU-09, CU-13 · UR-05, FR-02, FR-39, FR-45, FR-84, RB-05, RB-31, RB-32*

![UI-04](../prototipos/UI-04.png)

- La cabecera muestra el NIF, la ubicación, el estado, las etiquetas y estas acciones: Favorito, **Editar**, Nueva factura y ⋯ (UI-07). Debajo, tres cifras: pendiente de cobro, número de facturas y suscripción.
- Si falta la dirección fiscal, aparece un aviso y «Nueva factura» queda desactivado. Si el cliente está por validar, se avisa de que un administrador tiene que validarlo; el administrador ve el botón «Validar cliente» (RB-04).
- Pestañas: Facturas · Datos fiscales · **Contactos** · Suscripción (UI-06) · **Comentarios** · Historial · Duplicados (UI-14, solo administradores).
- **Contactos (CU-09):** añadir, editar, desactivar y reactivar. No se puede desactivar el único contacto de facturación de un cliente activo (CU-09 FE-1, RB-05).

![UI-04 Editar](../prototipos/UI-04-editar.png)

- **Editar (CU-08):** datos comerciales y fiscales, plazo de pago y etiquetas. Las etiquetas sirven para filtrar y no cambian el estado contable (RB-31). Al guardar, el valor anterior queda en el Historial y en la auditoría.

![UI-04 Comentarios](../prototipos/UI-04-comentarios.png)

- **Comentarios (CU-13):** notas internas con menciones `@nombre` y un adjunto opcional. Un archivo que no sea PDF, imagen, Word o Excel, o que pase de 5 MB, se rechaza con «No se puede adjuntar este archivo» (CU-13 FE-1). Los comentarios nunca se envían al cliente (RB-32).

### UI-05 — Alta de cliente
*CU-05, CU-06 · FR-02, FR-46, FR-56, RB-04, RB-19*

![UI-05](../prototipos/UI-05.png)

- Pide el nombre, el NIF, el país, la provincia, el sector, la dirección fiscal y el email de facturación. El cliente se crea «Por validar» y asignado a quien lo da de alta.
- Si el NIF ya existe, aparece «Ya existe un cliente con este NIF», con un enlace a esa ficha, y «Crear cliente» se desactiva (CU-06). Si hay que fusionar las dos fichas, lo hace un administrador en UI-14.
- Sin dirección fiscal, el cliente se guarda igualmente, pero no se le puede facturar hasta completarla (CU-05 FA-1).

### UI-06 — Suscripción
*CU-14, CU-15, CU-16 · FR-05, FR-06, FR-28, FR-54, RB-06, RB-16*

![UI-06](../prototipos/UI-06.png)

- Plan, cuota sugerida por el tramo del cliente y fecha de inicio. La **primera cuota prorrateada** se recalcula al momento con la fórmula a la vista: días facturados × cuota / días del mes (CU-15).
- Si falta la dirección fiscal o un contacto de facturación, aparece «No se puede activar la suscripción» con el dato que falta (CU-14 FE-1). Un descuento de más del 20 % sobre la tarifa pasa a aprobación (UI-09).
- **Pausar** pide el motivo y la fecha prevista de reanudación. **Reanudar** es siempre una acción explícita (CU-16).

### UI-07 — Baja y anonimización
*CU-17, CU-54 · FR-42, FR-75, FR-81, RB-10, RB-18*

![UI-07 Baja](../prototipos/UI-07.png)

- **Registrar baja (CU-17):** pide la fecha efectiva y el motivo. Antes de confirmar, muestra qué facturas siguen en cobro. El cliente pasa a «Baja solicitada» y la suscripción se cancela; la deuda no se perdona (CU-17 FE-1).

![UI-07 Anonimizar](../prototipos/UI-07-anonimizar.png)

- **Anonimizar (CU-54), solo administradores:** muestra qué se anonimiza (los datos personales de los contactos) y qué se conserva (facturas, PDF, importes y auditoría). Exige la referencia de la solicitud y marcar «Entiendo que la anonimización es irreversible»; sin las dos cosas, el botón está desactivado (CU-54 FE-2). Si hay facturas pendientes, avisa de que el cobro seguirá con los datos mínimos (CU-54 FE-1).

### UI-08 — Nueva factura
*CU-20, CU-21, CU-22 · FR-22, FR-29, FR-49, FR-50, NFR-24, RB-14*

![UI-08](../prototipos/UI-08.png)

- Tres pasos: cliente → conceptos → revisar. Solo se ofrecen los clientes activos con dirección fiscal. Las líneas son editables y el total se calcula al momento.
- En «Revisar» se ven la vista previa y el destinatario. Si el cliente no tiene contacto de facturación, se indica «Sin contacto de facturación».
- «Guardar borrador» no consume número (RB-14). «Emitir y enviar» asigna el número y el vencimiento. Si el total supera el umbral, el botón cambia a «Enviar a aprobación» (CU-22 FA-1, UI-09).

### UI-09 — Aprobaciones
*CU-26, CU-27 · FR-33, NFR-23, RB-07*

![UI-09](../prototipos/UI-09.png)

- La pestaña «Pendientes de resolver» solo la ve el administrador. Recoge emisiones, rectificaciones, anulaciones, declaraciones de incobrable y cambios de tarifa, con el motivo y el importe. Desde ahí se puede **Aprobar** o **Rechazar**; rechazar exige un motivo, que recibe quien pidió la aprobación.
- Una solicitud propia no se puede aprobar: aparece «La pediste tú: otro administrador tiene que resolverla» (RB-07). Si otra persona ya la resolvió, se avisa (CU-27 FE-1).
- En «Mis solicitudes» se sigue el estado de cada solicitud y se puede cancelar mientras esté pendiente (CU-26 FA-1).

### UI-10 — Facturas y detalle de factura
*CU-29, CU-23, CU-24 · FR-08, FR-17, FR-59, FR-83, RB-15, RB-20*

![UI-10 Listado](../prototipos/UI-10-listado.png)

- **Listado:** filtros por periodo (semana, mes, año o fechas), estado, cobro y país, con los totales de facturado, cobrado y por cobrar. La columna «Recorrido» muestra en qué fase está cada factura. Se puede exportar.

![UI-10](../prototipos/UI-10.png)

- **Detalle:** la línea de vida (Borrador → Aprobación → Emitida → Entregada → Cobrada), el estado de envío y de cobro, las líneas, los totales y el botón «PDF». Una factura emitida no se edita; se corrige desde UI-17 (RB-15).
- **Envíos (CU-23):** una fila por destinatario, con su resultado («Entregado» o «Rebotado»). Si un envío ha fallado, avisos de la incidencia y de los recordatorios pausados (RB-20).
- **Reenviar (CU-24):** se envía el mismo PDF, con el mismo número, a un contacto de facturación activo, y se registra como «Reintento». La entrega pasa a «Entregada», la incidencia se resuelve y se reanudan los recordatorios. Si no queda ningún contacto válido, aparece «Esta factura no se ha podido notificar» (CU-24 FE-1).

### UI-11 — Cobros y conciliación
*CU-35, CU-36 · FR-11, FR-63, FR-64, FR-65, RB-22, RB-23*

![UI-11](../prototipos/UI-11.png)

- A la izquierda, la lista de cobros; a la derecha, el detalle del seleccionado. Los cobros retenidos muestran por qué se han retenido, por ejemplo «Dos facturas del mismo cliente encajan con el importe» (CU-35 FE-1).
- «¿A qué factura corresponde?» ofrece las facturas candidatas y las demás pendientes. Al elegir una, se ve si el importe es exacto, si es un pago parcial o si se ha pagado de más.
- «Asignar cobro» concilia el cobro y deja constancia de quién lo hizo. Si el importe no cuadra, la factura no pasa a Pagada y se abre una incidencia por la diferencia (CU-35 FA-2, RB-22).

### UI-12 — Incidencias
*CU-40 · FR-61, FR-83, RB-11, RB-20*

![UI-12](../prototipos/UI-12.png)

- Lista filtrable por estado. El detalle muestra el tipo, la prioridad, el cliente y la factura enlazada. La incidencia avanza de Abierta a En revisión, luego a Resuelta y por último a Cerrada.
- Para resolverla hay que escribir qué se ha hecho (CU-40 FE-1). Con «Nueva incidencia» se registra cualquier problema que necesite seguimiento.

### UI-13 — Usuarios
*CU-03 · FR-01, FR-72, RB-01, RB-27*

![UI-13](../prototipos/UI-13.png)

- «Alta de usuario» pide el correo corporativo y el rol, y envía un enlace para crear la contraseña. Solo se aceptan cuentas @turbineh.com, y un correo ya registrado se rechaza (CU-03 FE-1).
- El rol se cambia desde la propia lista. **Desactivar** obliga a reasignar los clientes del usuario y se confirma manteniendo pulsado el botón; el historial del usuario se conserva (CU-03 FA-2).

### UI-14 — Fusionar o reactivar ficha
*CU-07 · FR-56, RB-12, RB-19*

![UI-14](../prototipos/UI-14.png)

- Se elige la ficha que se absorbe; la actual se conserva como principal. Sus facturas, contactos e historial pasan a la principal y las facturas emitidas no cambian. Una ficha inactiva se puede reactivar. Todo queda auditado.

### UI-15 — Importaciones
*CU-10, CU-32 · FR-70, FR-71, RB-26*

![UI-15](../prototipos/UI-15.png)

- **Clientes por CSV (CU-10):** antes de importar, cada fila se valida y se marca como «Válida», «Falta el nombre», «NIF no válido» o «Duplicado». Solo entran las válidas, como clientes por validar. Si el fichero no se puede leer, se avisa (CU-10 FE-1).
- **Facturas históricas (CU-32):** entran como migradas, conservan su numeración original y no se reenvían a los clientes.

### UI-16 — Tramos y tarifas
*CU-18, CU-19 · FR-47, FR-48, RB-16, RB-30*

![UI-16](../prototipos/UI-16.png)

- **Tabla de tramos:** solo la edita el superadministrador, y los cambios se aplican a partir del mes siguiente.
- **Revisión anual (CU-19):** se introduce la facturación verificada y su fuente, y el sistema propone el tramo. El administrador puede aprobar la actualización o rechazarla. Un ajuste fuera de tarifa pasa a aprobación.

### UI-17 — Más acciones de una factura emitida
*CU-28, CU-34, CU-37 · FR-61, FR-62, FR-87, RB-08, RB-15*

![UI-17](../prototipos/UI-17.png)

- **Pausar o reanudar recordatorios (CU-34):** pide el tipo («En disputa» o «Seguimiento pausado»), el motivo y la fecha de revisión. Lo puede hacer el administrador o un responsable con permiso.
- **Rectificar, Anular y Declarar incobrable (CU-28, CU-37):** solo administradores. Las tres exigen un motivo y la aprobación de otro administrador, y la factura original nunca se modifica. «Declarar incobrable» solo está disponible si la factura está vencida. Si el periodo está cerrado o ya hay una solicitud pendiente, las acciones se desactivan y se explica por qué.

### UI-18 — Catálogo
*CU-30 · FR-22, FR-57*

![UI-18](../prototipos/UI-18.png)

- Conceptos facturables con su precio e IVA, y categorías. Se pueden añadir, activar y desactivar; desactivar un concepto o una categoría no altera las facturas ya emitidas.

### UI-19 — Presupuestos
*CU-31 · FR-86, RB-34*

![UI-19](../prototipos/UI-19.png)

- Para un nuevo presupuesto se elige el cliente y se indican el concepto y el importe. Después se registra la aceptación o el rechazo, adjuntando la respuesta del cliente como evidencia. Solo un presupuesto aceptado se convierte en un borrador de factura (UI-08).

### UI-20 — Dashboard financiero
*CU-41, CU-42 · FR-13, FR-24, FR-30, FR-67, FR-88*

![UI-20](../prototipos/UI-20.png)

- Facturación del mes, cobros del mes, saldo pendiente y saldo vencido. Gráfica de los últimos 12 meses frente al objetivo y al año anterior, y reparto de la deuda por antigüedad.
- Al pulsar un trabajador se ven su evolución y su cartera. Los **objetivos** mensuales se editan y guardan su historial (CU-42). Cada cifra lleva a su listado.

### UI-21 — Informes y paquete para la gestoría
*CU-43, CU-45 · FR-37, FR-68, NFR-42*

![UI-21](../prototipos/UI-21.png)

- **Informes (CU-43):** facturas pendientes de cobro o clientes, en CSV, solo con los datos de la cartera del usuario. Cada exportación queda en «Mis exportaciones».
- **Paquete para la gestoría (CU-45), solo administradores:** se genera por periodo y lleva versión. Un periodo sin facturas no genera paquete.

### UI-22 — Periodos
*CU-44 · FR-36, RB-08*

![UI-22](../prototipos/UI-22.png)

- El administrador cierra un periodo; no puede cerrarlo si quedan facturas en curso. Un periodo cerrado no admite facturas, rectificativas ni cobros con fecha en él. Para reabrirlo hay que pedirlo con un motivo, y solo lo autoriza el superadministrador.

### UI-23 — Configuración
*CU-46, CU-47 · FR-14, FR-21, FR-26, FR-28, RB-03, RB-30*

![UI-23](../prototipos/UI-23.png)

- **Parámetros y emisor:** plazo de pago (de 1 a 120 días), umbral de aprobación, calendario de recordatorios y datos del emisor, con validación y el paso «Revisar y confirmar». Solo el superadministrador puede cambiarlos.
- **Alertas** (activar y ajustar reglas) y **Calendario laboral** (festivos): los envíos que caen en festivo pasan al siguiente día laborable.

### UI-24 — Plantillas
*CU-48 · FR-79, FR-80*

![UI-24](../prototipos/UI-24.png)

- Cada plantilla se puede editar y probar con «Enviar prueba a mi correo». Al activar una, se crea una versión nueva; las anteriores se pueden restaurar.

### UI-25 — Auditoría
*CU-49 · FR-75, RB-28*

![UI-25](../prototipos/UI-25.png)

- Registro de solo lectura: nadie puede modificarlo ni borrarlo. Se busca por acción, entidad o motivo, y se filtra por usuario o por «Sistema». Cada fila muestra el valor de antes y el de después.

### UI-26 — Salud y copias
*CU-50, CU-51 · FR-15, FR-76, FR-78, FR-91*

![UI-26](../prototipos/UI-26.png)

- Estado de los conectores (pasarela de correo, conector bancario, cola de envíos) y de las ejecuciones automáticas, con su resultado y motivo.
- **Copias de seguridad:** se pueden restaurar en pruebas o, manteniendo pulsado el botón, en producción. Una copia que no supera la verificación de integridad no se restaura (CU-51 FE-1).

## 6. Decisiones de usabilidad y accesibilidad

| Principio | Decisión |
|---|---|
| Consistencia | El mismo menú, buscador y cabecera en todas las pantallas. Los estados se muestran siempre con la misma etiqueta y el mismo color, acompañados de texto. |
| Visibilidad del estado | Línea de vida de cada factura; contadores en el menú; un aviso (*toast*) confirma cada acción. |
| Prevención de errores | Los botones están desactivados mientras faltan datos (emitir sin dirección fiscal, crear un cliente con NIF duplicado, anonimizar sin solicitud). Las acciones irreversibles piden una confirmación explícita o mantener pulsado el botón (FR-42). Las operaciones sensibles pasan por aprobación (RB-07). |
| Mensajes de error | Cada mensaje dice qué ha pasado y cómo resolverlo, en lenguaje de negocio y sin borrar lo ya escrito (NFR-49). |
| Eficiencia | Hoy e Inicio llevan directamente al punto de resolución (NFR-41). Hay buscador global con teclado, filtros en la URL y vistas guardadas. |
| Accesibilidad | Las etiquetas están asociadas a cada campo, los botones tienen nombre accesible y el foco es visible. La interfaz respeta la preferencia de reducir el movimiento y tiene tema claro y oscuro. |

## 7. Coherencia con el diseño del sistema

La interfaz es la capa de presentación de la arquitectura de la Entrega 2. Todas las pantallas consultan el rol y la cartera en un único punto, el control de acceso central (NFR-45). Los estados de cliente, factura, entrega, cobro e incidencia son los del [modelo de datos](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ENTIDAD-RELACION/modelo_datos.md). Las acciones sensibles quedan en la auditoría (FR-75).

**Simplificaciones respecto a los casos de uso.** Los bocetos cubren el flujo principal de cada caso de uso con pantalla. Algunas alternativas quedan fuera:

- Reasignar una aprobación a otra persona (CU-27 FA-2).
- Revertir una conciliación (CU-36 FA-1).
- Vincular un contacto que ya existe en otra empresa (CU-09).
- Detectar un conflicto entre dos ediciones simultáneas (CU-08 FE-1).
- Anonimizar con alcance PERSONA (en todas las empresas de un contacto).
- Bloquear la emisión en un periodo cerrado (CU-22 FE-1). La factura siempre se emite con la fecha de hoy, y un periodo con facturas en curso no se puede cerrar.

Siguen especificadas en los casos de uso y se podrán añadir más adelante.

## 8. Revisión del diseño

Hemos repasado cada boceto con la ficha de su caso de uso (flujo principal, alternativas, excepciones y postcondiciones), con los requisitos y con el modelo de datos de la Entrega 2. La columna de casos de uso del catálogo confirma que todos los que usa una persona tienen pantalla. No se ha hecho una evaluación heurística ni pruebas con usuarios.

