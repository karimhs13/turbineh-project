# Diseño de la interfaz gráfica
**Equipo:** Grupo Perritos · **Versión:** 1.1 (13/12/2026)

Este documento describe la interfaz web de Turbine a partir de los casos de uso de la Entrega 1 actualizada ([especificación de casos de uso](../../casos-de-uso/casos-uso-especificacion.md)), los [requisitos](../../requisitos/Requisitos%20V4%20ACTUAL.md) y el diseño de la Entrega 2 ([arquitectura](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ARQUITECTURA/arquitectura.md), [diagrama de clases](../../diagrama-de-clase-UML/diagrama_clases.md), [modelo de datos](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ENTIDAD-RELACION/modelo_datos.md) y [secuencias](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/SECUENCIA/diagramas_secuencia.md)). No añade funcionalidades: cada pantalla y cada mensaje sale de un caso de uso, un requisito o una regla de negocio ya existentes, que se citan junto a cada elemento.

## 1. Contexto de uso

**Actores.** La interfaz web la usan solo personas de TurbineH, con la jerarquía de roles de RB-01: *Personal operativo (Lector)* ← *Administrador* ← *Superadministrador*. Cada rol hereda lo que puede hacer el anterior, y el actor de cada pantalla es el actor mínimo que indica la ficha del caso de uso.

**Quién no tiene pantallas.** El cliente de TurbineH no usa la aplicación: solo recibe comunicaciones (correo y aviso por WhatsApp simulado, A-12). Tampoco son usuarios la gestoría, que recibe el paquete fuera del sistema (A-06, CU-45), ni el sistema externo, que usa la API REST (CU-52, CU-53). Los actores no humanos (Planificador del sistema, Servicio de mensajería, Pasarela de cobros) no tienen interfaz: su efecto se ve en las pantallas del personal, por ejemplo el resultado de un envío en UI-10 o un cobro retenido en UI-11.

**Objetivos principales.** Saber cada día qué hay que atender y resolverlo con pocos pasos (UR-02, FR-66, NFR-41); mantener los datos de los clientes (UR-05); preparar y emitir facturas correctas (UR-01); resolver fallos de entrega (RB-20) y cobros dudosos (FR-65); y tramitar bajas y anonimizaciones sin tocar los documentos contables (RB-10, RB-18).

**Alcance de los datos.** Un usuario solo ve y busca los clientes de su cartera (UR-02, FR-03, NFR-04). Todas las pantallas lo recuerdan con el indicador «Solo ves los clientes de tu cartera», y el acceso a un cliente no asignado se deniega y se registra (CU-12 FE-1, CU-29 FE-1).

**Dispositivos y entorno.** Aplicación web responsive para uso en oficina desde ordenador, y también desde tableta y móvil (NFR-02). Desde el móvil deben poder hacerse, sin depender del paso del ratón, las tareas de aprobar, consultar y marcar incidencias (CU-38 FA-1, NFR-48). La interfaz incluye autoguardado de borradores y mensajes de error en lenguaje de negocio (FR-40, NFR-49), y evita los envíos duplicados en operaciones críticas (NFR-24). Es la capa de presentación de la arquitectura: no contiene reglas de negocio y todas sus peticiones pasan por el control de acceso central (NFR-45).

## 2. Catálogo de pantallas

Todas las pantallas tienen boceto y ficha en el apartado 4. El menú lateral es el mismo en todas; el grupo «Administración» solo aparece a los roles que pueden usarlo (RB-01).

| ID | Pantalla | Actor | Caso(s) de uso | Objetivo | Boceto |
|---|---|---|---|---|---|
| UI-01 | Inicio de sesión y recuperación de contraseña | Personal operativo (Lector) | CU-01, CU-02 | Entrar con la cuenta corporativa o restablecer la contraseña con un enlace temporal | [UI-01.png](../prototipos/UI-01.png) |
| UI-02 | Pantalla de trabajo diario (alertas y pendientes) | Personal operativo (Lector) | CU-38, CU-39 | Ver lo que hay que atender hoy y gestionar las notificaciones internas | [UI-02.png](../prototipos/UI-02.png), [vista móvil](../prototipos/UI-02-movil.png) |
| UI-03 | Cartera de clientes: búsqueda, listado y asignación | Personal operativo (Lector); asignar y delegar: Administrador | CU-11, CU-04 | Localizar clientes y facturas de la cartera; asignar y delegar clientes | [UI-03.png](../prototipos/UI-03.png) |
| UI-04 | Ficha del cliente (datos, contactos, historial, comentarios) | Personal operativo (Lector) | CU-12, CU-08, CU-09, CU-13 | Consultar y mantener los datos de un cliente, sus contactos y sus comentarios | [UI-04.png](../prototipos/UI-04.png) |
| UI-05 | Alta de cliente con aviso de duplicado | Personal operativo (Lector) | CU-05, CU-06 | Dar de alta una empresa cliente con aviso de identificador fiscal repetido | [UI-05.png](../prototipos/UI-05.png) |
| UI-06 | Suscripción del cliente (alta, prorrateo, pausa) | Personal operativo (Lector) | CU-14, CU-15, CU-16 | Registrar o cambiar la suscripción, ver el prorrateo y pausarla o reanudarla | [UI-06.png](../prototipos/UI-06.png) |
| UI-07 | Baja y anonimización | Baja: Personal operativo (Lector). Anonimizar: Administrador | CU-17, CU-54 | Registrar la baja manteniendo el recobro y, como trámite aparte, anonimizar datos personales | [UI-07.png](../prototipos/UI-07.png) |
| UI-08 | Nueva factura: validar, previsualizar y emitir | Personal operativo (Lector) | CU-20, CU-21, CU-22 | Preparar una factura puntual, validarla y emitirla con número único | [UI-08.png](../prototipos/UI-08.png) |
| UI-09 | Bandeja de aprobaciones | Solicitar: Personal operativo (Lector). Resolver: Administrador | CU-26, CU-27 | Solicitar y resolver aprobaciones de operaciones sensibles | [UI-09.png](../prototipos/UI-09.png) |
| UI-10 | Detalle de factura y entrega (PDF, estado de entrega, reenvío) | Personal operativo (Lector) | CU-29, CU-23, CU-24 | Consultar la factura, descargar su PDF y resolver un fallo de entrega | [UI-10.png](../prototipos/UI-10.png) |
| UI-11 | Cobros y conciliación manual | Personal operativo (Lector) | CU-35, CU-36 | Revisar los cobros retenidos y conciliarlos o revertirlos a mano | [UI-11.png](../prototipos/UI-11.png) |
| UI-12 | Incidencias de facturación | Personal operativo (Lector) | CU-40 | Seguir y cerrar las incidencias de un cliente o de una factura | [UI-12.png](../prototipos/UI-12.png) |
| UI-13 | Usuarios internos | Administrador | CU-03 | Crear, modificar y desactivar cuentas con su rol | [UI-13.png](../prototipos/UI-13.png) |
| UI-14 | Fusionar o reactivar ficha de cliente | Administrador | CU-07 | Resolver un duplicado sin alterar las facturas emitidas | [UI-14.png](../prototipos/UI-14.png) |
| UI-15 | Importaciones: clientes desde CSV y facturas históricas | Clientes: Personal operativo (Lector). Históricas: Administrador | CU-10, CU-32 | Cargar datos en bloque validando antes cada fila | [UI-15.png](../prototipos/UI-15.png) |
| UI-16 | Tramos y tarifas; revisión anual de tramo | Tabla: Superadministrador. Revisión: Administrador | CU-18, CU-19 | Mantener los tramos y validar el cambio anual de tarifa | [UI-16.png](../prototipos/UI-16.png) |
| UI-17 | Acciones sobre una factura emitida | Administrador; pausar: Personal operativo con permiso | CU-28, CU-37, CU-34 | Rectificar, anular, declarar incobrable o pausar recordatorios | [UI-17.png](../prototipos/UI-17.png) |
| UI-18 | Catálogo de conceptos y categorías | Administrador | CU-30 | Mantener conceptos reutilizables y categorías | [UI-18.png](../prototipos/UI-18.png) |
| UI-19 | Presupuestos | Personal operativo (Lector) | CU-31 | Registrar presupuestos y convertirlos en factura | [UI-19.png](../prototipos/UI-19.png) |
| UI-20 | Dashboard financiero y objetivos | Administrador | CU-41, CU-42 | Ver facturado, cobrado y pendiente frente a objetivos | [UI-20.png](../prototipos/UI-20.png) |
| UI-21 | Informes y paquete para la gestoría | Informes: Personal operativo (Lector). Paquete: Administrador | CU-43, CU-45 | Exportar informes y generar el paquete periódico | [UI-21.png](../prototipos/UI-21.png) |
| UI-22 | Cierre y reapertura de periodos | Administrador; reapertura: Superadministrador | CU-44 | Bloquear y reabrir periodos con autorización | [UI-22.png](../prototipos/UI-22.png) |
| UI-23 | Configuración: parámetros, emisor, alertas y calendario | Superadministrador; alertas y calendario: Administrador | CU-46, CU-47 | Ajustar la configuración global y las reglas de alerta | [UI-23.png](../prototipos/UI-23.png) |
| UI-24 | Plantillas de notificación | Administrador | CU-48 | Editar, probar y versionar las comunicaciones | [UI-24.png](../prototipos/UI-24.png) |
| UI-25 | Auditoría | Superadministrador | CU-49 | Revisar el registro inmutable de acciones sensibles | [UI-25.png](../prototipos/UI-25.png) |
| UI-26 | Salud del sistema y copias de seguridad | Superadministrador | CU-50, CU-51 | Supervisar procesos automáticos y restaurar copias | [UI-26.png](../prototipos/UI-26.png) |

CU-23 y CU-35 los inicia un actor no humano (Servicio de mensajería y Pasarela de cobros). En UI-10 y UI-11 el personal operativo ve su resultado y actúa sobre él (reintento manual de CU-23 FA-2; conciliación manual de CU-36).

**Cobertura de los casos de uso.** Los 54 casos de uso de la Entrega 1 tienen pantalla salvo cuatro que no tienen actor humano y, por tanto, no tienen interfaz: CU-25 (generar facturas recurrentes) y CU-33 (enviar recordatorios), que ejecuta el Planificador del sistema y cuyo efecto se ve en UI-02, UI-10 y UI-26; y CU-52 y CU-53, que usa un sistema externo a través de la API REST (§6). La tabla del [anexo de cobertura](#anexo-cobertura-de-casos-de-uso) relaciona cada caso de uso con su pantalla.

Los bocetos son de baja fidelidad y su fuente editable es HTML ([`prototipos/fuente/`](../prototipos/fuente/)). Se regeneran con `python exportar.py`. Cada lámina numera sus elementos y explica cada número en una columna de notas con el caso de uso y el requisito de origen.

## 3. Modelo de navegación

![Modelo de navegación](../diagrams/navegacion.png)

Fuente: [`sources/navegacion.puml`](../sources/navegacion.puml) · exportado: [`diagrams/navegacion.svg`](../diagrams/navegacion.svg)

Para que el diagrama siga siendo legible, las pantallas de administración están en un segundo modelo:

![Modelo de navegación de administración](../diagrams/navegacion_admin.png)

Fuente: [`sources/navegacion_admin.puml`](../sources/navegacion_admin.puml) · exportado: [`diagrams/navegacion_admin.svg`](../diagrams/navegacion_admin.svg)

Los estados son pantallas y las transiciones son acciones del usuario, con la condición entre corchetes y la respuesta tras la barra. Se incluyen:

- **Entrada y salida:** UI-01 lleva a UI-02 con credenciales válidas. Cerrar sesión o una sesión caducada por inactividad vuelve a UI-01 desde cualquier pantalla (CU-01 FA-1, FA-2).
- **Acceso directo a la resolución:** desde UI-02, cada elemento abre la pantalla donde se resuelve: un fallo de entrega abre UI-10, un cobro retenido UI-11, una aprobación UI-09 y una incidencia UI-12 (FR-66, NFR-41).
- **Retornos y cancelaciones:** UI-05, UI-06, UI-07 y UI-08 vuelven a la pantalla de origen al cancelar, sin cambios. Desde UI-08, «Guardar borrador» conserva la factura en Borrador.
- **Errores que dejan al usuario en la misma pantalla:** credenciales erróneas, cliente no asignado, datos no válidos, conflicto de edición, último contacto de facturación, emisión bloqueada (datos fiscales, periodo cerrado, fallo del PDF), anonimización sin solicitud y factura ya conciliada.
- **Flujo de aprobación:** si la factura requiere aprobación, UI-08 lleva a UI-09. Una vez aprobada, la factura queda Lista para emitir y se vuelve a UI-08 para confirmarla (CU-22 FA-1). Lo mismo ocurre con un ajuste de tarifa (UI-06, UI-16) y con rectificar, anular o declarar incobrable (UI-17).
- **Clientes:** UI-03 lleva al alta (UI-05) y a la importación (UI-15); un duplicado lleva a UI-14, que solo usa un administrador. Tras el alta o la reactivación se configura la suscripción (UI-06).
- **Factura emitida:** desde UI-10, «Más acciones» abre UI-17. Presupuestos (UI-19) convierte un presupuesto aceptado en un borrador de UI-08.
- **Administración:** el grupo «Administración» del menú abre UI-13, UI-16, UI-18, UI-20 y UI-22 a UI-24 (Administrador) y UI-25 y UI-26 (Superadministrador). Desde UI-20 una cifra abre su listado; desde UI-26 las excepciones abren UI-12.

## 4. Especificación de pantallas

### UI-01 — Inicio de sesión y recuperación de contraseña
- Actor(es): Personal operativo (Lector); Administrador y Superadministrador por herencia.
- Requisitos y casos de uso: CU-01, CU-02; UR-01, FR-01, FR-18, FR-19, FR-72, NFR-04.
- Acceso: dirección de la aplicación sin sesión activa, «Cerrar sesión» o sesión caducada.
- Objetivo: entrar con la cuenta corporativa o restablecer la contraseña.

**Boceto:** ![UI-01](../prototipos/UI-01.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Correo corporativo y contraseña | Correo @turbineh.com, contraseña | «Iniciar sesión» crea la sesión con los permisos del rol y abre UI-02 | Correo fuera del dominio rechazado; mensaje genérico ante credenciales erróneas |
| Enlace «¿Has olvidado tu contraseña?» | — | Abre el bloque «Recuperar contraseña» | — |
| Recuperar contraseña | Correo corporativo | «Enviar enlace» genera un enlace temporal y lo envía | Mismo mensaje neutro exista o no la cuenta |
| Contraseña nueva | Contraseña nueva y repetida | «Guardar contraseña» la guarda e invalida el enlace y las sesiones anteriores | Confirmación «Contraseña actualizada»; enlace caducado con opción de pedir otro |
| Aviso de sesión caducada | — | Se muestra al volver tras la inactividad | Texto informativo sobre el formulario |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Se crea la sesión | UI-02 con el rol del usuario (CU-01 paso 4) |
| Correo fuera del dominio | «Solo se admiten cuentas corporativas» | Corregir el correo (CU-01 FE-1) |
| Credenciales erróneas | «Correo o contraseña incorrectos», sin decir qué dato falla; tras el máximo de intentos, bloqueo temporal registrado | Reintentar mientras la cuenta no esté bloqueada (CU-01 FE-2) |
| Cuenta desactivada | Rechazo sin más información | Fin (CU-01 FE-3) |
| Sesión caducada | Aviso «Tu sesión se ha cerrado por inactividad» | Volver a autenticarse (CU-01 FA-2) |
| Correo no registrado en la recuperación | Mensaje neutro, sin envío | Fin (CU-02 FE-1) |
| Enlace caducado | «Este enlace ha caducado» | «Pedir un enlace nuevo» (CU-02 FA-1) |

### UI-02 — Pantalla de trabajo diario (alertas y pendientes)
- Actor(es): Personal operativo (Lector). La pestaña «Administración» de la bandeja, solo Administrador.
- Requisitos y casos de uso: CU-38, CU-39; UR-02, FR-27, FR-65, FR-66, NFR-01, NFR-40, NFR-41, NFR-48, RB-25.
- Acceso: tras iniciar sesión (UI-01) o desde «Trabajo diario» en el menú lateral.
- Objetivo: ver en un solo lugar lo que hay que atender hoy y llegar directamente a su resolución.

**Boceto:** ![UI-02](../prototipos/UI-02.png)

**Vista móvil:** ![UI-02 móvil](../prototipos/UI-02-movil.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Grupos de pendientes | Fallos de entrega, conciliaciones pendientes, aprobaciones, vencimientos próximos e impagos, alertas operativas y revisiones, con su número | Cada elemento tiene un botón que abre el punto de resolución: UI-10, UI-11, UI-09 o la factura | Grupo vacío: «No tienes nada pendiente en este grupo» |
| Indicador de cartera | «Solo ves los clientes de tu cartera» | — | Presente en todas las pantallas |
| Bandeja de notificaciones | Tipo, prioridad, estado y enlace al origen | Filtrar; «Abrir movimiento» o «Abrir incidencia» saltan a lo que originó la alerta (D6) | — |
| Botones de estado | — | «Marcar como leída» (informativas); «Atendida» y «Resuelta» (operativas) | Una alerta operativa no se cierra solo con leerla |
| Pestaña «Administración» | Alertas sin responsable único o con varias carteras | Solo la ven los administradores | Criterio D2 / Q-09, validado por el cliente |
| «Preferencias» | Tiempo real o resumen diario, por tipo de evento | Guarda las preferencias | — |
| Vista móvil | Mismos grupos en una columna; menú en botón y barra inferior | Aprobar o rechazar (solo Administrador, CU-27), consultar y marcar como atendida | Botones de 44 px siempre visibles, sin paso de ratón |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Grupos con los pendientes de la cartera | Pantalla de resolución de cada elemento (CU-38 paso 4) |
| Sin pendientes | Un único aviso de que no hay nada que atender | Fin (CU-38 FE-1) |
| Intento de cerrar una alerta operativa como leída | «Esta alerta necesita una acción» | La alerta sigue abierta hasta Atendida o Resuelta (CU-39 FE-1, RB-25) |
| Uso desde móvil | Vista adaptada | Aprobar, consultar o marcar incidencias (CU-38 FA-1) |

### UI-03 — Cartera de clientes: búsqueda, listado y asignación
- Actor(es): Personal operativo (Lector). Acciones masivas de asignación y delegación: Administrador.
- Requisitos y casos de uso: CU-11, CU-04; UR-02, UR-03, FR-03, FR-04, FR-41, FR-69, FR-73, FR-81, NFR-04, NFR-46, RB-29.
- Acceso: Menú «Clientes», buscador global o desde UI-02.
- Objetivo: Localizar clientes de la cartera y, si es administrador, asignarlos, delegarlos o desasignarlos.

**Boceto:** ![UI-03](../prototipos/UI-03.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Buscador | Nombre, identificador fiscal, contacto o número de factura | Devuelve coincidencias paginadas | Solo datos a los que el usuario tiene acceso |
| Filtros y favoritos | Ubicación, sector, estado, responsable; favoritos y recientes | Actualiza el listado | — |
| «Guardar vista» | Nombre de la vista | Guarda los filtros para el usuario | Vistas propias del usuario |
| Listado | Cliente, sector, ubicación, estado, responsable, pendiente | Abrir un cliente lleva a UI-04; «Nuevo cliente» a UI-05; «Importar CSV» a UI-15 | Paginación en servidor |
| Acciones masivas (Administrador) | Clientes seleccionados, usuario destino, fechas de delegación | Asignar, delegar temporalmente o desasignar | Confirmación con el alcance; resumen de correctos y fallidos |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito de búsqueda | Resultados filtrados | Abrir un resultado (CU-11 paso 5) |
| Sin resultados | «No hay clientes con estos filtros» | Relajar filtros (CU-11 FE-1) |
| Usuario destino inactivo | Se rechaza esa asignación con el motivo | Elegir otro usuario (CU-04 FE-1) |
| Fallo parcial | Resumen con los fallidos y su motivo; los válidos quedan aplicados | UI-03 (CU-04 FE-2) |
| Cancelación | Sin cambios | UI-03 |

### UI-04 — Ficha del cliente
- Actor(es): Personal operativo (Lector). «Anonimizar datos personales» solo para Administrador.
- Requisitos y casos de uso: CU-12, CU-08, CU-09, CU-13; UR-02, UR-05, FR-02, FR-16, FR-31, FR-39, FR-40, FR-45, FR-46, FR-74, FR-84, FR-85, RB-05, RB-12, RB-13, RB-31, RB-32, NFR-27, A-10.
- Acceso: desde UI-03 (cliente de la cartera), desde el buscador global o desde un elemento de UI-02.
- Objetivo: ver la situación del cliente y mantener sus datos, contactos y comentarios.

**Boceto:** ![UI-04](../prototipos/UI-04.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Cabecera | Nombre, estado del cliente, etiquetas, saldo pendiente | «Editar etiquetas» | Las etiquetas no cambian el estado contable (RB-31) |
| Botones de acción | — | «Editar ficha» (CU-08), «Nueva factura puntual» (UI-08), «Registrar baja» y «Anonimizar datos personales» (UI-07) | «Anonimizar» solo aparece a administradores |
| Aviso de borrador | Cambios no guardados de una edición anterior | «Recuperar» o «descartar» | Autoguardado (FR-40) |
| Pestañas | Datos comerciales y fiscales, Contactos, Suscripción, Facturas, Historial | Suscripción abre UI-06; una factura abre UI-10 | — |
| Tabla de contactos | Nombre, rol en la empresa, correo y teléfono, idioma, consentimiento del aviso, estado | «Añadir contacto», «Vincular contacto existente», «Editar», «Desactivar» | No se desactiva el único contacto de facturación de un cliente activo (RB-05) |
| Comentarios internos | Texto con menciones; nota restringida; adjuntos | «Publicar comentario», «Adjuntar archivo» | Formato o tamaño no permitidos; nunca se envían al cliente (RB-32) |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito al guardar | Ficha actualizada; el valor anterior queda en el historial | UI-04 (CU-08 paso 5) |
| Cliente no asignado | Acceso denegado y registrado | Vuelta a UI-03 (CU-12 FE-1) |
| Datos no válidos | Campo y motivo, sin borrar lo escrito | Corregir (CU-08 FE-2, NFR-49) |
| Conflicto de edición | Aviso y diferencias; no se sobrescribe | El usuario elige qué valores conserva (CU-08 FE-1) |
| Desactivar el último contacto de facturación | «No se puede desactivar el único contacto de facturación» | Añadir otro contacto antes (CU-09 FE-1) |
| Adjunto no permitido | «No se puede adjuntar este archivo» | Elegir otro fichero (CU-13 FE-1) |
| Cierre sin guardar | Borrador conservado | Se recupera al reabrir la ficha (CU-08 FA-2) |

### UI-05 — Alta de cliente con aviso de duplicado
- Actor(es): Personal operativo (Lector).
- Requisitos y casos de uso: CU-05, CU-06; UR-05, FR-02, FR-40, FR-46, FR-56, NFR-35, NFR-49, RB-04, RB-05, RB-19.
- Acceso: UI-03, botón «Nuevo cliente».
- Objetivo: Dar de alta una empresa con datos comerciales, fiscales y de contacto, avisando si el identificador fiscal ya existe.

**Boceto:** ![UI-05](../prototipos/UI-05.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Datos comerciales | Nombre comercial, sector, ubicación | — | Separados de los fiscales (FR-46) |
| Datos fiscales | Razón social, identificador fiscal, domicilio, país, divisa | — | Sin validación rígida para extranjeros; formato raro: aviso que no bloquea |
| Contactos | Nombre, rol, correo, teléfono, contacto de facturación | «Añadir contacto» | Al menos uno de facturación |
| Aviso de duplicado | Datos de la ficha existente | Abrir ficha, pedir fusión o reactivación (UI-14) o continuar | Nunca fusiona por sí mismo |
| Autoguardado | «Borrador guardado automáticamente» | Recupera lo escrito al volver | FR-40 |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Cliente en Pendiente de validación, asignado a quien lo crea; se ofrece la suscripción | UI-04 / UI-06 (CU-05 pasos 5–7) |
| Datos no válidos | Campo y motivo, sin borrar el resto | Corregir (CU-05 FE-1) |
| Datos fiscales incompletos | Se guarda e indica qué falta; no se puede activar ni facturar | Completar después (CU-05 FA-1, RB-04) |
| Duplicado | Aviso con la ficha coincidente | Elegir opción (CU-05 FE-2, CU-06 FA-1) |
| Cancelación | Borrador conservado | UI-03 |

### UI-06 — Suscripción del cliente (alta, prorrateo, pausa)
- Actor(es): Personal operativo (Lector).
- Requisitos y casos de uso: CU-14, CU-15, CU-16; UR-02, FR-05, FR-06, FR-07, FR-31, FR-32, FR-44, FR-47, FR-49, FR-52, FR-53, FR-54, NFR-22, NFR-36, RB-04, RB-06, RB-12, RB-16, RB-17.
- Acceso: UI-04, pestaña «Suscripción», o tras el alta del cliente (UI-05).
- Objetivo: Registrar o modificar la suscripción viendo el importe exacto de la primera cuota, y pausarla o reanudarla.

**Boceto:** ![UI-06](../prototipos/UI-06.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Condiciones | Plan, fecha de inicio, condiciones de pago, responsable, enlaces | — | — |
| Tarifa | Tramo anual y tarifa sugerida | «Ajustar importe o aplicar descuento» | Por encima del umbral pasa a aprobación (UI-09) |
| Vista previa del prorrateo | Días facturados sobre días del mes y fórmula | Se recalcula al cambiar la fecha | Día 1: cuota completa; último día: un solo día |
| «Confirmar suscripción» | — | Guarda, activa al cliente y programa la facturación mensual | Bloqueado si falta contacto o dato fiscal |
| Pausar / Reanudar | Motivo, desde, reactivación prevista; fecha efectiva | Pausa sin nuevas mensualidades; reanudar es explícito | Se muestran las consecuencias antes de confirmar |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Suscripción registrada; cliente activo | UI-04 (CU-14 paso 8) |
| Inicio futuro o carencia | Cliente en Pendiente de validación sin cobros ni alertas | — (CU-14 FA-1) |
| Faltan datos | «No se puede activar la suscripción» con el dato concreto | Ir a contactos o datos fiscales (CU-14 FE-1) |
| Cliente de baja | Operación rechazada con el estado | Reactivación por un administrador, UI-14 (CU-14 FE-2) |
| Fecha de reactivación alcanzada | Aviso al responsable; no se reanuda solo | Reanudar o ampliar la pausa (CU-16 paso 6, FA-1) |
| Cuota no válida | Se pide revisar la tarifa | No se continúa (CU-15 FE-1) |

### UI-07 — Baja y anonimización
- Actor(es): baja, Personal operativo (Lector); anonimización, Administrador (Superadministrador por herencia).
- Requisitos y casos de uso: CU-17, CU-54; UR-02, UR-03, UR-04, FR-12, FR-31, FR-42, FR-75, FR-81, RB-06, RB-10, RB-18, RB-28, A-16, Q-02, Q-08.
- Acceso: desde UI-04, botones «Registrar baja» o «Anonimizar datos personales».
- Objetivo: detener la facturación futura manteniendo el recobro y, como trámite aparte, atender una solicitud de supresión de datos sin alterar los documentos contables.

**Boceto:** ![UI-07](../prototipos/UI-07.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Bloque «Registrar baja del cliente» | Fecha efectiva, motivo | Muestra qué facturas siguen en recobro; «Confirmar baja» | Tras confirmar, estado Baja solicitada |
| Resumen «Qué pasará» | Facturas pendientes con vencimiento e importe | Informativo | Desde la fecha efectiva no hay mensualidades nuevas (RB-18) |
| Bloque «Anonimizar datos personales» | Solicitud documentada, alcance, contacto afectado | «Adjuntar solicitud» | Sin solicitud, «Anonimizar» desactivado (CU-54 FE-2) |
| Alcance | CLIENTE (solo el vínculo con esta empresa) o PERSONA (todas sus empresas) | Con PERSONA se avisa antes a los responsables de las otras empresas | Criterio D5, validado por el cliente |
| «Se anonimizará / Se conserva» | Nombre, correo, teléfono y destinatario de los envíos / facturas, PDF, importes, datos fiscales de emisión y auditoría | Informativo | Alcance visible antes de confirmar (CU-54 paso 2, FR-81) |
| Confirmación explícita | Casilla «Entiendo que la anonimización es irreversible» | Activa «Anonimizar» junto con la solicitud adjunta | Acción irreversible (FR-42) |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Baja confirmada | Cliente en Baja solicitada; se elimina la recurrencia futura | UI-04; pasará a Inactivo al cumplirse la fecha y saldarse las facturas (CU-17 pasos 5–7) |
| Baja con deuda pendiente | Las facturas siguen en recobro; no se perdonan | La baja definitiva espera al cobro (CU-17 FE-1) |
| Anonimización sin solicitud | Botón desactivado | Adjuntar la solicitud (CU-54 FE-2) |
| Facturas sin cobrar | «El seguimiento de cobro seguirá con los datos mínimos necesarios» | El administrador decide si continúa (CU-54 FE-1) |
| Único contacto de facturación de un cliente activo | Aviso antes de continuar | Revisar los contactos (secuencia CU-54, RB-05) |
| Anonimización ejecutada | Datos personales anonimizados; auditoría con quién, cuándo y alcance, sin valores anteriores | UI-04 (CU-54 pasos 4–6) |
| Cancelación | Sin cambios | UI-04 (CU-54 FA-1) |

### UI-08 — Nueva factura: validar, previsualizar y emitir
- Actor(es): Personal operativo (Lector).
- Requisitos y casos de uso: CU-20, CU-21, CU-22 (y CU-26 si requiere aprobación); UR-01, UR-02, FR-05, FR-08, FR-22, FR-23, FR-29, FR-31, FR-32, FR-40, FR-42, FR-50, FR-51, FR-57, FR-58, NFR-14, NFR-21, NFR-22, NFR-24, NFR-34, NFR-37, RB-08, RB-14, RB-15, A-13.
- Acceso: desde UI-04, «Nueva factura puntual»; o desde UI-09, con la factura ya aprobada.
- Objetivo: preparar una factura puntual, validarla y emitirla con número único, PDF y vencimiento.

**Boceto:** ![UI-08](../prototipos/UI-08.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Pasos | Preparar borrador → Validar y previsualizar → Emitir | Indican en qué punto está la factura | — |
| Cabecera de la factura | Cliente, divisa, categoría, centro de coste, vencimiento propuesto | Valores por defecto del cliente, editables | — |
| Líneas | Concepto, cantidad, precio unitario, descuento, impuesto, subtotal | «Añadir línea», «Añadir desde el catálogo» | Campo no válido marcado sin borrar el resto (CU-20 FE-1) |
| Totales y número | Base, impuestos, total; «Número: se asigna al emitir» | Cálculo con precisión decimal fija | El borrador no consume número (RB-14) |
| Indicador de autoguardado | «Borrador guardado automáticamente» | — | FR-40, NFR-49 |
| Panel de validación | Datos fiscales, contacto de facturación, impuesto, divisa y desviación del importe | «Ir a datos fiscales»; casilla «Confirmo que el importe es correcto» | Bloqueo si falta un dato fiscal; aviso que no bloquea si el importe es atípico |
| Vista previa | Documento tal como quedará | — | — |
| Botón principal | «Emitir factura», o «Solicitar aprobación» si la requiere | Abre la confirmación o crea la solicitud | — |
| Confirmación | Explica que la emisión es irreversible | «Emitir factura» o «Volver al borrador» | Durante la emisión, «Procesando…» con el botón desactivado (NFR-24) |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Número asignado, PDF generado, factura Emitida con vencimiento; se lanza el envío | UI-10 (CU-22 pasos 6–9) |
| Faltan datos fiscales | «Faltan datos fiscales del cliente» con el dato concreto; emisión bloqueada | «Ir a datos fiscales» (UI-04); la factura sigue en Borrador (CU-21 FE-1) |
| Importe fuera del patrón | Aviso que no bloquea | Confirmar conscientemente (CU-21 FA-1) |
| Requiere aprobación | «Quedará Pendiente de aprobación y no consumirá número» | UI-09; tras aprobarse, Lista para emitir y vuelta a UI-08 (CU-22 FA-1) |
| Doble pulsación | «Procesando…»; se emite una sola factura | — (CU-22 FA-3) |
| Periodo cerrado | «No se puede emitir en un periodo cerrado» | Sigue en Borrador; solo un superadministrador reabre el periodo (CU-22 FE-1, RB-08) |
| Fallo del PDF | «No se ha podido generar el PDF»; no consume número | Reintentar (CU-22 FE-2) |
| Cancelación | «Volver al borrador» o «Guardar borrador» | La factura queda en Borrador |

### UI-09 — Bandeja de aprobaciones
- Actor(es): Solicitar y consultar: Personal operativo (Lector). Resolver y reasignar: Administrador.
- Requisitos y casos de uso: CU-26, CU-27; UR-03, FR-33, FR-34, FR-49, NFR-23, RB-07, RB-16.
- Acceso: Menú «Aprobaciones», desde UI-02 o tras una operación que requiere aprobación (UI-06, UI-08, UI-16, UI-17).
- Objetivo: Resolver las solicitudes pendientes y seguir el estado de las propias.

**Boceto:** ![UI-09](../prototipos/UI-09.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Pestaña «Pendientes de resolver» | Tipo, cliente, solicitante, importe, fecha | Seleccionar una solicitud | Solo administradores |
| Detalle | Motivo de la regla, valores, comentario del solicitante | Comentario del aprobador | — |
| Aprobar / Rechazar | Comentario o motivo | Continúa o devuelve la operación y avisa al solicitante | Rechazar exige motivo; queda auditado |
| Reasignar | Nuevo aprobador o suplente, motivo | Cambia el aprobador | Se registran original, nuevo, fecha y motivo |
| Pestaña «Mis solicitudes» | Estado y comentario del aprobador | «Cancelar solicitud» si está pendiente | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Aprobación | Operación original continúa (emisión, tarifa, rectificativa o incobrable) | UI-08 u origen (CU-27 paso 5) |
| Rechazo | Operación devuelta con el motivo | Solicitante notificado (CU-27 FA-1) |
| Solicitud propia sobre el umbral | «No puedes aprobar tu propia solicitud» | Otro aprobador (CU-27 FE-2, RB-07) |
| Ya resuelta | Aviso de que ya no está pendiente | — (CU-27 FE-1) |
| Cancelación por el solicitante | Operación vuelve a su estado anterior | — (CU-26 FA-1) |

### UI-10 — Detalle de factura y entrega
- Actor(es): Personal operativo (Lector). El envío lo realiza el Servicio de mensajería (CU-23).
- Requisitos y casos de uso: CU-29, CU-23, CU-24; UR-01, UR-02, FR-08, FR-09, FR-50, FR-59, FR-77, FR-83, NFR-11, NFR-14, NFR-37, NFR-38, RB-09, RB-13, RB-15, RB-20, A-12.
- Acceso: desde UI-04 (pestaña Facturas), desde el buscador, desde UI-08 tras emitir o desde un fallo de entrega en UI-02.
- Objetivo: consultar la factura y su PDF y resolver un fallo de entrega sin duplicar la factura.

**Boceto:** ![UI-10](../prototipos/UI-10.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Cabecera | Número, estado de la factura, estado de entrega, fechas, total, pendiente de cobro | — | Estado de entrega independiente del cobro (D1 / Q-10) |
| «Descargar PDF original» | — | Descarga el PDF tal como se emitió, desde la sesión autenticada | Enlace no válido rechazado (CU-29 FE-2) |
| Aviso de incidencia | Fallo de entrega y recordatorios pausados | — | RB-20 |
| Tabla de envíos | Destinatario, tipo (envío original, reintento, aviso), canal, destino usado, fecha, resultado | «Corregir contacto» abre la edición en UI-04 | El aviso por WhatsApp tiene su propio resultado y no acredita la entrega |
| «Reenviar solo a Luis» | — | Reenvía el mismo PDF, con el mismo número, solo al destinatario fallido | El nuevo intento aparece como «Reintento» |
| «Enviar a otro contacto de facturación» | — | Elige otro contacto activo | — |
| Leyenda de estados de entrega | Entregada, Parcial, Fallida, Pendiente | Informativa | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito de la consulta | Datos, estado, historial de envíos y cobros | — (CU-29 paso 2) |
| Rebote de un destinatario | Entrega Parcial; incidencia abierta; recordatorios pausados; la factura no figura como notificada | Corregir el contacto y reenviar (CU-23 FE-1, CU-24) |
| Aviso por WhatsApp enviado | Fila «Aviso» con resultado «Aviso enviado» | La incidencia sigue abierta (CU-23 FA-1, CU-24 paso 4) |
| Reenvío confirmado | Se recalcula el estado de entrega; se cierra la incidencia y se reanudan los recordatorios | UI-10 (CU-24 paso 5) |
| Sin contactos válidos | «Esta factura no se ha podido notificar» | Añadir un contacto en UI-04; la factura se destaca en UI-02 (CU-24 FE-1) |
| Servicio de mensajería no disponible | Envío pendiente o fallido; la factura sigue registrada | Reintentar más tarde (CU-23 FE-2) |
| Factura de un cliente no asignado | Acceso denegado y registrado | Fin (CU-29 FE-1) |

### UI-11 — Cobros y conciliación manual
- Actor(es): Personal operativo (Lector). CU-35 lo inicia la Pasarela de cobros.
- Requisitos y casos de uso: CU-35, CU-36; UR-01, UR-02, FR-11, FR-63, FR-64, FR-65, NFR-31, NFR-39, NFR-50, RB-22, RB-23, RB-24, A-14.
- Acceso: menú «Cobros», o «Conciliar» / «Abrir movimiento» desde UI-02 (con el movimiento ya seleccionado).
- Objetivo: resolver los cobros que la detección automática no pudo asociar y corregir conciliaciones.

**Boceto:** ![UI-11](../prototipos/UI-11.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Pestañas | Pendientes de conciliar, Conciliaciones hechas, Registro de eventos | — | — |
| Lista de cobros retenidos | Fecha, importe, referencia, motivo de la retención | Seleccionar un movimiento | Si se llega desde una alerta, ya está seleccionado |
| Facturas candidatas | Factura, cliente, pendiente, estado | Elegir una factura | Las candidatas conservan su estado hasta conciliar |
| Diferencia de importe | Diferencia entre cobro y pendiente | Informativa | Cobro parcial: la factura no pasa a Pagada (RB-22) |
| Comentario | Motivo de la conciliación (obligatorio) | «Conciliar cobro» o «Cancelar» | Registra quién, cuándo y por qué |
| «Revertir» | Motivo de la reversión (obligatorio) | Desvincula sin borrar el historial | NFR-39 |
| «Registrar con justificante» | Justificante | Corrige el estado de cobro de un pago llegado por otra vía | CU-36 FA-3 |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Cobro inequívoco | No aparece aquí: se concilia solo, la factura pasa a Pagada y se notifica al responsable | — (CU-35 pasos 4–6) |
| Cobro dudoso | Retenido con su motivo; alerta con enlace al movimiento en UI-02 (o en la bandeja de administración si hay varias carteras o ninguna) | Conciliar a mano (CU-35 FE-1, FR-65) |
| Importe distinto | Cobro parcial; la factura no se marca como pagada y se abre una incidencia por la diferencia | UI-12 (CU-35 FA-2, CU-36 FA-2) |
| Cobro duplicado | Se ignora y queda constancia en el registro de eventos | — (CU-35 FA-1) |
| Conciliación correcta | Cobro asociado; si queda saldada, se detienen los recordatorios y la alerta pasa a atendida | UI-11 (CU-36 paso 6) |
| Factura ya saldada | «Esta factura ya está pagada con otro cobro» | Elegir otra factura o cancelar (CU-36 FE-1) |
| Reversión | Conciliación desvinculada con motivo; saldo recalculado | UI-11 (CU-36 FA-1) |

### UI-12 — Incidencias de facturación
- Actor(es): Personal operativo (Lector).
- Requisitos y casos de uso: CU-40, CU-34 FA-2; UR-02, FR-61, FR-83, FR-84, FR-85, RB-11, RB-20, RB-32.
- Acceso: Menú «Incidencias», desde UI-02 o desde UI-26 (excepciones de la generación mensual).
- Objetivo: Seguir y cerrar los problemas de un cliente o de una factura.

**Boceto:** ![UI-12](../prototipos/UI-12.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Listado y filtros | Tipo, cliente/factura, prioridad, origen, estado | Seleccionar | Las del sistema se marcan con origen «Sistema» |
| Datos de la incidencia | Tipo, prioridad, responsable, factura asociada | «Abrir factura» lleva a UI-10 | — |
| Pausar recordatorios | Fecha de revisión | Aplica la pausa de CU-34 | — |
| Comentarios y adjuntos | Texto con menciones, archivo | «Publicar», «Adjuntar archivo» | Nunca se envían al cliente (RB-32) |
| «Cerrar incidencia» | Resolución | Cierra y levanta las pausas | Sin resolución no se cierra |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Incidencia registrada / cerrada con su resolución | UI-12 (CU-40 pasos 3, 6) |
| Cierre sin resolución | «Indica cómo se ha resuelto para poder cerrarla» | Escribir la resolución (CU-40 FE-1) |
| Incidencia automática | Aparece asignada al responsable | — (CU-40 FA-2) |

### UI-13 — Usuarios internos
- Actor(es): Administrador (Superadministrador por herencia).
- Requisitos y casos de uso: CU-03; UR-03, FR-01, FR-03, FR-72, RB-01, RB-27, RB-29.
- Acceso: Menú «Administración › Usuarios».
- Objetivo: Crear, modificar y desactivar cuentas personales con su rol.

**Boceto:** ![UI-13](../prototipos/UI-13.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Listado | Nombre, correo, rol, clientes, estado | «Editar», «Desactivar» | Las inactivas se conservan |
| Nuevo usuario | Correo corporativo, rol | «Crear y enviar enlace» envía un enlace temporal | Solo @turbineh.com; Superadministrador solo lo concede otro |
| Desactivar | — | Confirmación; invalida sesiones | Conserva historial y auditoría |
| Reasignar clientes | Clientes del usuario desactivado | Abre UI-03 | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Cuenta creada y enlace enviado | UI-13 (CU-03 pasos 4–5) |
| Correo no válido o ya registrado | Motivo junto al campo | Corregir (CU-03 FE-1) |
| Rol no permitido | Operación denegada | — (CU-03 FE-2) |
| Desactivación | Cuenta Inactiva | Ofrece reasignar clientes (CU-03 FA-2) |

### UI-14 — Fusionar o reactivar ficha de cliente
- Actor(es): Administrador.
- Requisitos y casos de uso: CU-07; UR-03, FR-56, RB-12, RB-19.
- Acceso: Desde el aviso de duplicado de UI-05, desde UI-15 (fila duplicada) o desde una notificación.
- Objetivo: Resolver un duplicado con control humano, sin alterar las facturas emitidas.

**Boceto:** ![UI-14](../prototipos/UI-14.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Reactivar ficha histórica | Datos y estado de la ficha histórica | «Reactivar» | Queda en Pendiente de validación |
| Fusión campo a campo | Valores de ambas fichas | Elegir ficha principal y valor de cada campo | — |
| Qué se moverá | Contactos, facturas, comentarios | Informativo | Las facturas emitidas no cambian |
| «Confirmar fusión» | — | Ejecuta y registra el origen de cada dato | Auditado |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Reactivación | Ficha reactivada con su historial | UI-06 (CU-07 pasos 4–5) |
| Fusión | Una ficha vigente con historial íntegro | UI-04 (CU-07 FA-1) |
| Usuario sin permiso | «Solo un administrador puede fusionar o reactivar fichas» | Pedirlo a un administrador (CU-07 FE-1) |

### UI-15 — Importaciones: clientes desde CSV y facturas históricas
- Actor(es): Clientes: Personal operativo (Lector). Facturas históricas: Administrador.
- Requisitos y casos de uso: CU-10, CU-32; UR-03, UR-05, FR-35, FR-70, FR-71, FR-81, NFR-15, NFR-43, RB-26.
- Acceso: UI-03, «Importar CSV», o menú «Administración › Importaciones».
- Objetivo: Cargar datos en bloque sin corromper los existentes.

**Boceto:** ![UI-15](../prototipos/UI-15.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Pasos | Subir, asociar columnas, revisar, importar | — | — |
| Asociación de columnas | Columna del fichero → campo | — | — |
| Revisión por filas | Válida, error con motivo, duplicada | Omitir o enviar a revisión (UI-14) | Nada se inserta antes de confirmar |
| «Importar solo las válidas» | Alcance | Importa en segundo plano con estado | Resumen auditado |
| Facturas históricas | Datos y documento original | Importa como Migrada | No consume numeración ni notifica |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Resumen de creadas y rechazadas | UI-03 (CU-10 paso 8, CU-32 paso 6) |
| Fichero no válido | «No se puede leer el fichero» | Subir otro (CU-10 FE-1) |
| Filas con error | Solo se rechazan esas filas | — (CU-10 FE-2, CU-32 FE-1) |
| Cancelación | Sin cambios | Subir un fichero corregido (CU-10 FA-1) |

### UI-16 — Tramos y tarifas; revisión anual de tramo
- Actor(es): Tabla: Superadministrador. Revisión anual: Administrador.
- Requisitos y casos de uso: CU-18, CU-19; UR-03, UR-04, FR-07, FR-47, FR-48, FR-89, NFR-33, RB-16, RB-30, RB-33, A-08, A-11.
- Acceso: Menú «Administración › Tramos y tarifas», o la notificación de revisión pendiente.
- Objetivo: Mantener los tramos y validar el cambio anual de tarifa de cada cliente.

**Boceto:** ![UI-16](../prototipos/UI-16.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Tabla de tramos | Límites y tarifa mensual | Editar, «Añadir tramo» | Sin solapes ni huecos |
| Fecha de efecto | Fecha | «Guardar tabla» | Solo operaciones futuras |
| Revisión anual | Facturación verificada y su fuente | Propone tramo y tarifa con la diferencia | — |
| Aprobar / Rechazar / Ajustar | Comentario o motivo; importe | Actualiza la tarifa con fecha de efecto | Ajuste sobre el umbral: aprobación (UI-09) |
| Expediente de regularización | — | Para correcciones retroactivas | Sin facturas ni cobros retroactivos automáticos |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Tabla guardada | Cambio aplicado al futuro | — (CU-18 paso 5) |
| Tramos solapados | «El tramo C se solapa con el B» | Ajustar límites (CU-18 FE-1) |
| Revisión aprobada | Tarifa nueva auditada | — (CU-19 paso 6) |
| Revisión rechazada | Se mantiene la tarifa | — (CU-19 FA-1) |
| Dato no disponible o retroactivo | Revisión pendiente o expediente | — (CU-19 FE-1) |

### UI-17 — Acciones sobre una factura emitida
- Actor(es): Rectificar, anular y declarar incobrable: Administrador. Pausar recordatorios: Personal operativo con permiso explícito.
- Requisitos y casos de uso: CU-28, CU-37, CU-34; UR-02, UR-03, FR-50, FR-61, FR-62, FR-87, RB-02, RB-08, RB-15, RB-22.
- Acceso: UI-10, botón «Más acciones».
- Objetivo: Corregir o cerrar una factura emitida sin editarla, y gestionar sus recordatorios.

**Boceto:** ![UI-17](../prototipos/UI-17.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Botones de acción | — | Rectificar, Anular, Declarar incobrable, Pausar recordatorios | Solo los que permite el rol y el estado |
| Rectificar / Anular | Motivo y cambios | «Solicitar autorización» (UI-09) | Vista previa del documento vinculado |
| Declarar incobrable | Motivo | «Solicitar aprobación» | Solo facturas vencidas; no equivale a Pagada |
| Pausar recordatorios | En disputa o Seguimiento pausado, motivo, fecha de revisión | «Pausar», «Reanudar seguimiento» | El saldo sigue pendiente |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Rectificación aprobada | Rectificativa emitida; original Rectificada; saldo recalculado | UI-10 (CU-28 pasos 5–6) |
| Autorización rechazada | Factura sin cambios y motivo | — (CU-28 FE-2, CU-37 FA-1) |
| Periodo cerrado | «No se puede rectificar: el periodo está cerrado» | Reapertura por superadministrador, UI-22 (CU-28 FE-1) |
| Sin permiso para pausar | «No tienes permiso para pausar recordatorios» | Pedirlo a un administrador (CU-34 FE-1) |
| Factura pagada | «La acción no procede» | — (CU-34 FE-2, CU-37 FE-1) |

### UI-18 — Catálogo de conceptos y categorías
- Actor(es): Administrador (Superadministrador por herencia).
- Requisitos y casos de uso: CU-30; UR-03, FR-22, FR-57, NFR-17.
- Acceso: Menú «Administración › Catálogo».
- Objetivo: Mantener los conceptos reutilizables y las categorías de factura.

**Boceto:** ![UI-18](../prototipos/UI-18.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Conceptos | Descripción, precio orientativo, impuesto por defecto, estado | Editar, desactivar, nuevo | Desactivar no cambia facturas anteriores |
| Categorías | Nombre, estado | Renombrar, deshabilitar | Las facturas emitidas conservan el nombre original |
| Nuevo concepto | Descripción, precio, impuesto | «Guardar» | Aviso si la descripción ya existe |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Concepto disponible en UI-08 y UI-06 | — (CU-30 paso 4) |
| Concepto duplicado | Aviso con enlace al existente | Editar el existente o guardar (CU-30 FE-1) |

### UI-19 — Presupuestos
- Actor(es): Personal operativo (Lector).
- Requisitos y casos de uso: CU-31; UR-02, FR-86, RB-34.
- Acceso: Menú «Presupuestos».
- Objetivo: Registrar presupuestos, su aceptación o rechazo y convertirlos en factura.

**Boceto:** ![UI-19](../prototipos/UI-19.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Listado | Presupuesto, cliente, importe, estado | Seleccionar; «Nuevo presupuesto» | — |
| Detalle | Líneas e importes | «Registrar aceptación», «Registrar rechazo» con evidencia | — |
| «Convertir en factura puntual» | — | Crea un borrador en UI-08 vinculado | Solo si está aceptado; el presupuesto no cambia |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Conversión | Borrador de factura con su propia numeración | UI-08 (CU-31 paso 5) |
| Rechazado | No se puede convertir | — (CU-31 FA-1) |
| Sin aceptación | «Solo se convierten presupuestos aceptados» | Registrar la aceptación (CU-31 FE-1) |

### UI-20 — Dashboard financiero y objetivos
- Actor(es): Administrador (Superadministrador por herencia).
- Requisitos y casos de uso: CU-41, CU-42; UR-03, UR-04, FR-13, FR-24, FR-25, FR-30, FR-67, FR-88, NFR-18, NFR-21, A-03, A-04, A-15.
- Acceso: Menú «Administración › Dashboard».
- Objetivo: Ver lo facturado, cobrado y pendiente frente a los objetivos y llegar al detalle.

**Boceto:** ![UI-20](../prototipos/UI-20.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Periodo | Semana, mes, año | Recalcula | — |
| Filtros | Cliente, serie, categoría | Acota las cifras | — |
| Cifras | Facturado, cobrado, pendiente en moneda base; progreso | Pulsar abre el listado que la compone | Conversión solo para mostrar |
| Objetivos | Tipo, periodo, importe, historial | Nuevo, editar, ver historial | No afectan a la emisión |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Cifras y progreso | Listado de detalle (CU-41 pasos 5–6) |
| Sin tipo de cambio | Aviso y exclusión del total convertido | — (CU-41 FE-1) |
| Objetivo duplicado | Se propone modificar el existente | — (CU-42 FE-1) |
| Exportar listado | Archivo generado | UI-21 (CU-41 FA-2) |

### UI-21 — Informes y paquete para la gestoría
- Actor(es): Informes: Personal operativo (Lector). Paquete para la gestoría: Administrador.
- Requisitos y casos de uso: CU-43, CU-45; UR-02, UR-03, UR-04, FR-35, FR-37, FR-68, FR-77, NFR-14, NFR-15, NFR-25, NFR-26, NFR-42, A-06.
- Acceso: Menú «Informes».
- Objetivo: Exportar informes en CSV o PDF y generar el paquete periódico de la gestoría.

**Boceto:** ![UI-21](../prototipos/UI-21.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Generar informe | Informe, filtros, formato CSV o PDF | «Generar», «Guardar filtros» | Solo datos permitidos al usuario |
| Mis exportaciones | Archivo, fecha, estado | «Descargar» con acceso autenticado | Estado se mantiene al cerrar sesión |
| Paquete para la gestoría | Mensual o trimestral, periodo | «Generar paquete», descargar versiones | Versionado y fechado |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Completado | Archivo descargable; exportación auditada | — (CU-43 pasos 5–7) |
| Completado con errores | Se indica qué falló | Reintentar con filtros más acotados (CU-43 FE-1) |
| Periodo sin datos | No se genera paquete vacío | — (CU-45 FE-1) |
| Regenerar paquete | Nueva versión sin sobrescribir | — (CU-45 FA-1) |

### UI-22 — Cierre y reapertura de periodos
- Actor(es): Cierra: Administrador. Autoriza la reapertura: Superadministrador.
- Requisitos y casos de uso: CU-44; UR-03, UR-04, FR-36, FR-42, FR-81, RB-08, RB-33.
- Acceso: Menú «Administración › Periodos».
- Objetivo: Bloquear los cambios económicos de un periodo y reabrirlo solo con autorización.

**Boceto:** ![UI-22](../prototipos/UI-22.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Listado de periodos | Periodo, tipo, estado, quién cerró | «Cerrar», «Solicitar reapertura» | — |
| Cerrar periodo | Alcance e incidencias pendientes | Confirmación explícita | Auditado |
| Reabrir | Motivo | «Solicitar reapertura» | Requiere Superadministrador |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Cierre | Periodo bloqueado | — (CU-44 pasos 4–5) |
| Operaciones en curso | No se permite cerrar | Esperar a que terminen (CU-44 FE-1) |
| Reapertura autorizada | Periodo abierto; auditado quién y por qué | — (CU-44 FA-1) |

### UI-23 — Configuración: parámetros, emisor, alertas y calendario
- Actor(es): Parámetros y datos del emisor: Superadministrador. Alertas y calendario: Administrador.
- Requisitos y casos de uso: CU-46, CU-47; UR-03, UR-04, FR-10, FR-14, FR-21, FR-26, FR-28, FR-60, FR-81, NFR-16, NFR-19, NFR-20, RB-02, RB-03, RB-30, A-02, A-13.
- Acceso: Menú «Administración › Configuración».
- Objetivo: Ajustar la configuración global, el emisor, las reglas de alerta y los días no laborables.

**Boceto:** ![UI-23](../prototipos/UI-23.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Parámetros generales | Plazo de pago, cadencia de recordatorios, umbral de aprobación | «Revisar y confirmar» | Alcance visible; solo afecta al futuro |
| Datos del emisor | Datos fiscales y corporativos | Guardar; preparar otra emisora sin activar | — |
| Reglas de alerta | Condición predefinida y parámetro | Activar, desactivar, previsualizar efecto | Conjunto cerrado de condiciones |
| Calendario laboral | Festivos y fines de semana | Marcar días | Los envíos se aplazan al siguiente día laborable |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Cambio guardado y auditado | — (CU-46 paso 5, CU-47 paso 5) |
| Valor no válido | Motivo en lenguaje de negocio | Se mantiene el valor anterior (CU-46 FE-1) |
| Usuario sin rol administrativo | Acción denegada | — (CU-47 FE-1, RB-02) |

### UI-24 — Plantillas de notificación
- Actor(es): Administrador (Superadministrador por herencia).
- Requisitos y casos de uso: CU-48; UR-01, UR-02, UR-03, FR-79, FR-80, NFR-38, RB-09, RB-32.
- Acceso: Menú «Administración › Plantillas».
- Objetivo: Editar, probar y versionar los textos que se envían a los clientes.

**Boceto:** ![UI-24](../prototipos/UI-24.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Plantilla e idioma | Plantilla, idioma | Elegir o crear | — |
| Editor | Asunto y texto con variables | — | Se valida cada variable |
| Vista previa | Texto con datos de ejemplo | — | — |
| «Enviar prueba» / «Activar» | — | Prueba a dirección interna; activar crea versión | Activar bloqueado con variables erróneas |
| Versiones | Historial | «Restaurar» | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Nueva versión activa | — (CU-48 pasos 6–7) |
| Variable no reconocida | Se señala la variable | Corregir (CU-48 FE-1) |
| Versión con problemas | — | Restaurar una anterior (CU-48 FA-1) |

### UI-25 — Auditoría
- Actor(es): Superadministrador.
- Requisitos y casos de uso: CU-49; UR-04, FR-75, NFR-23, NFR-25, NFR-31, NFR-39, RB-27, RB-28.
- Acceso: Menú «Administración › Auditoría».
- Objetivo: Revisar quién hizo cada acción sensible y su efecto, sin poder modificarlo.

**Boceto:** ![UI-25](../prototipos/UI-25.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Filtros | Usuario, acción, entidad, fechas | Filtrar | — |
| Registros | Fecha y hora, usuario, acción, entidad, motivo | Abrir detalle | Incluye usuarios inactivos |
| Detalle | Estado anterior y posterior | «Ver cronología de esta entidad» | Sin editar ni borrar |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Consulta | Registros filtrados | — (CU-49 paso 3) |
| Trazabilidad de una entidad | Cronología completa | — (CU-49 FA-1) |
| Intento de modificar | No existe la opción | — (CU-49 FE-1) |

### UI-26 — Salud del sistema y copias de seguridad
- Actor(es): Superadministrador.
- Requisitos y casos de uso: CU-50, CU-51; UR-03, UR-04, FR-15, FR-38, FR-43, FR-76, FR-78, FR-81, FR-91, NFR-29, NFR-32, NFR-47, A-17.
- Acceso: Menú «Administración › Salud y copias».
- Objetivo: Comprobar que los procesos automáticos funcionan y gestionar las copias de seguridad.

**Boceto:** ![UI-26](../prototipos/UI-26.png)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Indicadores | Generación mensual, cola de envíos, conectores, última copia | «Ver excepciones» abre UI-12 | Solo estados confirmados |
| Registro diario | Tarea, resultado, motivo | — | — |
| Copias | Fecha, contenido, estado | «Restaurar», «Descargar» | Descarga autenticada |
| Restaurar | Destino: producción o pruebas | Confirmación con alcance | Resultado auditado |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Restauración correcta | Resumen del resultado | — (CU-51 paso 7) |
| Copia dañada | Se aborta sin tocar datos | Elegir otra copia (CU-51 FE-1) |
| Conector degradado | Envíos pendientes o fallidos; documentos se siguen creando | Reintento al recuperarse (CU-50 FE-1) |
| Excepciones de la generación mensual | Encaminadas a incidencias | UI-12 (CU-50 FA-1) |

## 5. Decisiones de usabilidad y accesibilidad
| Principio | Decisión concreta | Pantalla(s) |
|---|---|---|
| Consistencia y estándares | Mismo menú lateral, buscador, indicador de cartera y botón de notificaciones en todas las pantallas. La acción conserva su nombre en todo el flujo («Emitir factura» en el botón y en la confirmación). Los estados (factura, entrega, cliente, notificación) se muestran siempre con la misma etiqueta y los nombres del modelo de datos. | Todas |
| Visibilidad del estado y feedback | Estado de la factura y estado de entrega en la cabecera; pasos de la emisión; «Borrador guardado automáticamente»; «Procesando…» durante la emisión; resultado por destinatario en los envíos. | UI-08, UI-10, UI-04 |
| Prevención de errores | Botón desactivado y «Procesando…» ante una doble pulsación (NFR-24). Confirmación solo en acciones irreversibles: emitir y anonimizar (FR-42). «Anonimizar» bloqueado sin solicitud y sin confirmación. Alcance visible antes de confirmar (FR-81). Autoguardado de borradores (FR-40). No se puede desactivar el último contacto de facturación (RB-05). | UI-07, UI-08, UI-04 |
| Mensajes de error | Cada error dice qué ha pasado y cómo resolverlo, en lenguaje de negocio y sin borrar lo ya escrito (NFR-49). Ejemplos: «Faltan datos fiscales del cliente» con enlace a la ficha, o «Esta factura ya está pagada con otro cobro». | UI-01, UI-04, UI-08, UI-11 |
| Eficiencia y simplicidad | La pantalla de trabajo diario abre cada pendiente en su punto de resolución y la alerta lleva al movimiento o a la incidencia que la originó, con el mínimo de clics (FR-66, NFR-41, D6). Valores por defecto en la factura (divisa, vencimiento e impuesto del cliente). | UI-02, UI-08, UI-11 |
| Accesibilidad | Tipografía muy legible, texto con contraste alto sobre fondo blanco, etiquetas visibles encima de cada campo, estados con texto y no solo con color, y botones con texto que dice lo que hacen. En móvil, botones de 44 px siempre visibles, sin depender del paso del ratón (NFR-48). La navegación por teclado y el foco visible se exigirán en la implementación; los bocetos no lo pueden demostrar. | Todas; UI-02 móvil |

## 6. Coherencia con el diseño del sistema

Todas las acciones entran por la *Interfaz web* y pasan por el *Control de acceso central* (rol y cartera, NFR-45) antes de llegar al módulo. Las operaciones son las del [diagrama de clases de la Entrega 2](../../diagrama-de-clase-UML/InvoiceH_Diagrama_Clases_Unificado.puml).

| Caso de uso | Pantalla y acción | Componente / operación del diseño | Requisito |
|---|---|---|---|
| CU-01 | UI-01 / Iniciar sesión | `Usuario.iniciarSesion()`, `Sesion.comprobarValidez()` (M1); secuencia `CU-01.puml` | UR-01, FR-01, FR-18, FR-19, NFR-04 |
| CU-01 FA-1 | UI-02 / Cerrar sesión | `Usuario.cerrarSesion()`, `Sesion.cerrarSesion()` (M1) | FR-19 |
| CU-02 | UI-01 / Enviar enlace, Guardar contraseña | `Usuario.solicitarRecuperacionContrasena()`, `Usuario.restablecerContrasena()` (añadidas en la Entrega 3, ver §7) | FR-72, NFR-04 |
| CU-38 | UI-02 / Ver pendientes y abrir un elemento | `NotificacionInterna` y `ReglaAlertaCorporativa.evaluarCondicion()` (M6), filtradas por `AsignacionCliente` (M2) | UR-02, FR-66, NFR-01, NFR-41, NFR-48 |
| CU-39 | UI-02 / Leída, Atendida, Resuelta | `NotificacionInterna.marcarComoLeida()`, `NotificacionInterna.resolver()` (M6) | FR-27, FR-65, NFR-40, RB-25 |
| CU-12 | UI-04 / Abrir ficha | `Cliente`, `DatosFiscales`, `ClienteContacto`, `Suscripcion`, `Factura` (consulta); acceso por `AsignacionCliente` | UR-02, FR-16, FR-31 |
| CU-08 | UI-04 / Editar ficha y etiquetas | `Cliente.actualizarDatos()`, `DatosFiscales.actualizarDatos()`, `EtiquetaOperativa.actualizarEtiqueta()` (M2) | UR-05, FR-02, FR-40, FR-46, FR-74, FR-82, RB-12, RB-31 |
| CU-09 | UI-04 / Añadir, vincular, desactivar contacto | `PersonaContacto.actualizarContacto()`, `ClienteContacto.registrarConsentimiento()`, `ClienteContacto.activo` (M2) | UR-05, FR-45, RB-05, RB-13, A-10 |
| CU-13 | UI-04 / Publicar comentario, adjuntar | `ComentarioInterno.publicarComentario()`, `ComentarioInterno.mencionarUsuario()` (M6), `DocumentoAdjunto` (M2) | FR-39, FR-84, FR-85, RB-32, NFR-27 |
| CU-17 | UI-07 / Confirmar baja | `Cliente.estado` = BAJA_SOLICITADA (M2), `Suscripcion.fechaBajaEfectiva` y `Suscripcion.cancelarSuscripcion()` (M3); secuencia `CU-17.puml` | UR-02, FR-12, FR-31, RB-06, RB-18 |
| CU-54 | UI-07 / Anonimizar | `SolicitudAnonimizacion.confirmar()`, `SolicitudAnonimizacion.registrarEjecucion()` (M2), `RegistroAuditoria` (M1); secuencia `CU-54.puml` | UR-03, UR-04, FR-42, FR-75, FR-81, RB-10, RB-28, A-16 |
| CU-20 | UI-08 / Añadir líneas, guardar borrador | `LineaFactura.calcularSubtotal()`, `Factura.calcularTotal()`, `ConceptoCatalogo` (M4) | UR-02, FR-05, FR-22, FR-23, FR-29, FR-40, FR-57, NFR-21, NFR-22, RB-14 |
| CU-21 | UI-08 / Validar y previsualizar | `DatosFiscales.validarDatos()` (M2); regla de desviación de M6 | FR-32, FR-58, A-13 |
| CU-22 | UI-08 / Emitir | `Factura.emitirFactura()`, `SerieNumeracion.obtenerSiguienteNumero()`, `Factura.generarPDF()` (M4), `PeriodoContable.comprobarPeriodoAbierto()` (M7); secuencia `CU-22.puml` | FR-08, FR-42, FR-50, FR-51, NFR-24, NFR-34, RB-08, RB-14 |
| CU-22 FA-1, CU-26 | UI-08 / Solicitar aprobación | `SolicitudAprobacion.solicitarAprobacion()`, `SolicitudAprobacion.comprobarAutoaprobacion()` (M6); secuencia `CU-26_27.puml` | FR-33, NFR-23, RB-07, RB-16 |
| CU-29 | UI-10 / Descargar PDF original | `Factura.rutaPDF` en el almacén de documentos; control de acceso central | UR-02, FR-08, FR-50, FR-77, NFR-37 |
| CU-23 | UI-10 / Ver envíos | `RegistroEnvio.registrarIntento()`, `RegistroEnvio.actualizarEstado()`, `IntentoEnvio`, `Factura.estadoEntrega` (M4, M7); adaptador de mensajería | UR-01, FR-09, FR-59, NFR-38, RB-09, RB-13, A-12 |
| CU-24 | UI-10 / Reenviar solo al destinatario fallido | `RegistroEnvio.registrarIntento()` como REINTENTO (M7), `IncidenciaFacturacion.pausarRecordatorios()`, `reanudarRecordatorios()`, `resolverIncidencia()` (M5); secuencia `ciclo_completo.puml` | FR-59, FR-83, NFR-38, RB-20 |
| CU-35 | UI-11 / Ver cobro retenido | `EventoCobro.registrarCobro()`, `EventoCobro.procesarCobro()`, `ConciliacionPago.conciliarPago()` (M5), `NotificacionInterna.enviarNotificacion()` (M6); conector de cobros; secuencia `CU-35.puml` | UR-01, FR-63, FR-64, NFR-31, RB-22, RB-23, RB-24, A-14 |
| CU-36 | UI-11 / Conciliar, Revertir | `ConciliacionPago.conciliarPago()`, `ConciliacionPago.revertirConciliacion()`, `DiscrepanciaCobro.resolverDiscrepancia()` (M5) | UR-02, FR-11, FR-63, FR-64, NFR-31, NFR-39, RB-22, RB-23 |

| CU-11 | UI-03 / Buscar, filtrar, guardar vista | `Cliente.marcarFavorito()` (M2), `VistaGuardadaInforme.guardarVista()`, `aplicarFiltros()` (M6); control de acceso por `AsignacionCliente` | UR-02, FR-04, FR-41, FR-69, NFR-46 |
| CU-04 | UI-03 / Asignar, delegar | `AsignacionCliente` (M2), `DelegacionTemporal.activarDelegacion()`, `finalizarDelegacion()` (M1) | FR-03, FR-73, FR-81, RB-29 |
| CU-05, CU-06 | UI-05 / Guardar cliente | `Cliente`, `DatosFiscales.validarDatos()`, `ClienteContacto` (M2) | UR-05, FR-02, FR-46, FR-56, RB-19 |
| CU-14, CU-15 | UI-06 / Confirmar suscripción | `Suscripcion.activarSuscripcion()`, `Suscripcion.calcularProrrateo()`, `TramoAnual.comprobarTramo()` (M3) | FR-05, FR-06, FR-44, FR-52, RB-17 |
| CU-16 | UI-06 / Pausar, reanudar | `Suscripcion.suspenderSuscripcion()`, `activarSuscripcion()` (M3) | FR-54, RB-06 |
| CU-27 | UI-09 / Aprobar, rechazar | `SolicitudAprobacion.aprobarSolicitud()`, `rechazarSolicitud()`, `comprobarAutoaprobacion()`; `OperacionAprobable` (M6, PD-04) | FR-33, NFR-23, RB-07 |
| CU-40, CU-34 FA-2 | UI-12 / Pausar, cerrar | `IncidenciaFacturacion.pausarRecordatorios()`, `resolverIncidencia()` (M5), `ComentarioInterno` (M6) | FR-61, FR-83, RB-32 |
| CU-03 | UI-13 / Desactivar usuario | `Usuario.desactivarCuenta()`, `Rol.tienePermiso()` (M1) | FR-03, FR-72, RB-27 |
| CU-28 | UI-17 / Rectificar, anular | `Factura.rectificar()`, `Factura.anular()` (estado, PD-01), `FacturaRectificativa.calcularRectificacion()`, `recalcularSaldoPendiente()` (M4); `RectificacionFactura` (PD-04) | FR-87, RB-08, RB-15 |
| CU-37 | UI-17 / Declarar incobrable | `Factura.declararIncobrable()` (M4), `ExpedienteIncobrable.solicitarDeclaracion()`, `aprobarDeclaracion()` (M5); `DeclaracionIncobrable` (PD-04) | FR-62, RB-22 |
| CU-34 | UI-17 / Pausar recordatorios | `IncidenciaFacturacion.pausarRecordatorios()`, `reanudarRecordatorios()` (M5) | FR-61, RB-02 |
| CU-18 | UI-16 / Guardar tabla | `TramoAnual.actualizarTarifa()`, `PlanTarifario.actualizarTarifa()` (M3) | FR-47, NFR-33, RB-30 |
| CU-19 | UI-16 / Aprobar revisión | `PropuestaAjuste.calcularDiferencia()`, `aprobarPropuesta()`, `rechazarPropuesta()`, `HistoricoTarifa` (M3); `CambioTarifa` (PD-04) | FR-48, FR-89, RB-16 |
| CU-30 | UI-18 / Guardar concepto | `ConceptoCatalogo.actualizarConcepto()`, `actualizarPrecio()` (M4) | FR-22, FR-57, NFR-17 |
| CU-31 | UI-19 / Aceptar, convertir | `Presupuesto.aceptarPresupuesto()`, `rechazarPresupuesto()`, `convertirEnFactura()` (M4) | FR-86, RB-34 |
| CU-41 | UI-20 / Ver cifras | `TasaCambioHistorica.convertirImporte()` (M4), `ObjetivoFinanciero.calcularProgreso()` (M6) | FR-13, FR-30, FR-67, FR-88 |
| CU-42 | UI-20 / Objetivos | `ObjetivoFinanciero.actualizarObjetivo()`, `consultarHistorial()` (M6) | FR-24, NFR-18 |
| CU-43 | UI-21 / Generar informe | `VistaGuardadaInforme.exportarInforme()` (M6), `TareaBatch` (M7) | FR-68, NFR-42 |
| CU-45 | UI-21 / Generar paquete | `PaqueteExportacionGestoria.validarDatos()`, `generarPaquete()`, `exportarPaquete()` (M7) | FR-37 |
| CU-44 | UI-22 / Cerrar, reabrir | `PeriodoContable.cerrarPeriodo()`, `reabrirPeriodo()` (M7) | FR-36, RB-08 |
| CU-46 | UI-23 / Parámetros y emisor | `ConfiguracionEmisor.actualizarConfiguracion()` (M7) | FR-14, FR-21, RB-30 |
| CU-47 | UI-23 / Alertas y calendario | `ReglaAlertaCorporativa.activarRegla()`, `desactivarRegla()`, `evaluarCondicion()` (M6), `CalendarioLaboral.agregarFestivo()` (M7) | FR-26, FR-28, RB-03 |
| CU-48 | UI-24 / Editar, activar | `PlantillaNotificacion.actualizarPlantilla()`, `generarContenido()` (M7) | FR-79, FR-80 |
| CU-49 | UI-25 / Consultar | `RegistroAuditoria.consultarRegistro()` (M1) | FR-75, RB-28 |
| CU-50 | UI-26 / Panel de salud | `TareaBatch.registrarResultado()`, `registrarExcepcion()` (M7, PD-05), `RegistroEnvio` (M7) | FR-78, FR-91 |
| CU-51 | UI-26 / Copias | `CopiaSeguridad` (M7) | FR-15, FR-76 |
| CU-07, CU-10, CU-32 | UI-14, UI-15 | Sin operación propia en el diagrama de clases (ver §7) | FR-56, FR-70, FR-71 |

### Contrato de interfaz de sistema
No se documenta ningún contrato adicional. Las pantallas usan las operaciones de los módulos a través del control de acceso central, tal como se describe en la arquitectura de la Entrega 2. La única interfaz entre sistemas, la API REST de CU-52 y CU-53, no tiene pantallas y queda fuera de este documento.

## 7. Revisión del diseño

**Qué se ha revisado.** Cada boceto se ha contrastado con la ficha de su caso de uso: flujo principal, alternativas, excepciones y postcondiciones. También se han contrastado con los requisitos, el diagrama de clases, el modelo de datos y las secuencias de la Entrega 2. Se ha comprobado que todos los identificadores citados en los bocetos existen en los requisitos actuales.

**No se ha realizado evaluación heurística ni pruebas con usuarios.** La revisión ha consistido en el contraste descrito en el párrafo anterior.

**Problemas detectados y cambios realizados:**

| Problema detectado | Cambio o decisión |
|---|---|
| La regla «una factura emitida no se edita» se había asociado a RB-10, que trata de la anonimización. | Se cita RB-15, que es la que lo establece. |
| En móvil, aprobar es una de las tareas citadas (CU-38 FA-1), pero resolver aprobaciones es CU-27, con actor Administrador. | El botón «Aprobar» de la vista móvil solo aparece a administradores y nunca para las solicitudes propias (RB-07). |
| La bandeja de administración (D2 / Q-09) no tenía lugar en la interfaz. | Pestaña «Administración» en la bandeja de notificaciones, solo para administradores. |
| La anonimización podía confundirse con la baja. | Dos bloques separados en UI-07, cada uno con sus botones y su confirmación (CU-17 paso 7). |
| El estado de entrega podía confundirse con el estado de la factura. | Dos etiquetas distintas en la cabecera de UI-10 y una leyenda de los cuatro estados de entrega. |
| CU-02 no tenía operación propia en el diagrama de clases de la Entrega 2. | Corregido: `Usuario` incorpora `solicitarRecuperacionContrasena()` y `restablecerContrasena()` en el diagrama unificado y en el del módulo 1 (ver [entrega2_updated](../entrega2_updated/README.md)). |
| Parecía que `Requisitos V4 ACTUAL.md` tenía identificadores repetidos con textos distintos (FR-03, NFR-01 y NFR-02). | Las segundas apariciones están dentro de los comentarios de ejemplo de la plantilla, que no se ven en el documento. No hay duplicados: cada identificador se cita con su único significado. |
| 18 casos de uso no tenían pantalla y 5 pantallas del catálogo no tenían boceto. | Se han bocetado todas las pantallas (UI-01 a UI-26); solo quedan sin interfaz los cuatro casos de uso sin actor humano (CU-25, CU-33, CU-52, CU-53). |
| El menú lateral de los bocetos no daba acceso a facturas, presupuestos, informes ni administración. | Menú único en todas las láminas, con el grupo «Administración» visible solo para los roles autorizados (RB-01). |
| Al bocetar las pantallas nuevas se ha visto que el diagrama de clases de la Entrega 2 no tiene operación propia para crear usuarios (CU-03 paso 4), reasignar una solicitud (CU-27 FA-2), fusionar fichas (CU-07), importar (CU-10, CU-32) ni restaurar una copia (CU-51). | Pendiente: añadir esas operaciones al diagrama de clases (`Usuario`, `SolicitudAprobacion`, `Cliente`, `CopiaSeguridad`). Las pantallas no dependen de su nombre exacto. |

## Anexo: cobertura de casos de uso

| CU | Pantalla(s) | CU | Pantalla(s) | CU | Pantalla(s) |
|---|---|---|---|---|---|
| CU-01 | UI-01 | CU-19 | UI-16 | CU-37 | UI-17 |
| CU-02 | UI-01 | CU-20 | UI-08 | CU-38 | UI-02 |
| CU-03 | UI-13 | CU-21 | UI-08 | CU-39 | UI-02 |
| CU-04 | UI-03 | CU-22 | UI-08 | CU-40 | UI-12 |
| CU-05 | UI-05 | CU-23 | UI-10 | CU-41 | UI-20 |
| CU-06 | UI-05 | CU-24 | UI-10 | CU-42 | UI-20 |
| CU-07 | UI-14 | CU-25 | Sin interfaz (Planificador); efecto en UI-26 | CU-43 | UI-21 |
| CU-08 | UI-04 | CU-26 | UI-09 | CU-44 | UI-22 |
| CU-09 | UI-04 | CU-27 | UI-09 | CU-45 | UI-21 |
| CU-10 | UI-15 | CU-28 | UI-17 | CU-46 | UI-23 |
| CU-11 | UI-03 | CU-29 | UI-10 | CU-47 | UI-23 |
| CU-12 | UI-04 | CU-30 | UI-18 | CU-48 | UI-24 |
| CU-13 | UI-04, UI-12 | CU-31 | UI-19 | CU-49 | UI-25 |
| CU-14 | UI-06 | CU-32 | UI-15 | CU-50 | UI-26 |
| CU-15 | UI-06 | CU-33 | Sin interfaz (Planificador); efecto en UI-02, UI-10 | CU-51 | UI-26 |
| CU-16 | UI-06 | CU-34 | UI-17, UI-12 | CU-52 | Sin interfaz (API) |
| CU-17 | UI-07 | CU-35 | UI-11 | CU-53 | Sin interfaz (API) |
| CU-18 | UI-16 | CU-36 | UI-11 | CU-54 | UI-07 |
