# Especificación de casos de uso

**Proyecto:** Sistema interno de facturación y seguimiento de cobros para TurbineH
**Asignatura:** Análisis y Diseño de Aplicaciones (2026-27) · Universidad de Málaga
**Entrega:** 1 · **Autor:** José Melero Carmona

Este documento especifica, siguiendo la plantilla de la asignatura, los casos de uso representados en los diagramas de `codigo-diagramas-casos-uso.md` y `diagramas-casos-uso.pdf`. Se derivan de los requisitos definitivos (`requisitos_finales.md`): cada caso enlaza con los requisitos funcionales (FR), reglas de negocio (RB) y requisitos no funcionales (NFR) que utiliza.

## Convenciones de modelado

- **Actores humanos.** Siguen la jerarquía de la regla RB-01: *Personal operativo (Lector)* ← *Administrador* ← *Superadministrador*. Cada rol hereda todas las acciones del anterior, por lo que un caso asociado al Lector también lo puede ejecutar un Administrador o un Superadministrador, y solo se indica el actor mínimo necesario.
- **Actores no humanos.** *Planificador del sistema* (procesos automáticos), *Servicio de mensajería* (correo y canal secundario simulado, A-12), *Pasarela de cobros* (eventos de cobro simulados, A-14), *Sistema externo* (consumidor de la API) y *Gestoría* (receptora de paquetes de exportación, A-06). El cliente de TurbineH no usa la aplicación: solo recibe comunicaciones.
- **Alcance de los datos.** Un usuario operativo solo accede a los clientes que le han sido asignados (UR-02, FR-03, NFR-04); esta restricción se aplica en todos los casos y solo se repite donde es relevante.
- **Estados de la factura** (FR-50, FR-61, FR-62, FR-71): Borrador, Pendiente de aprobación, Lista para emitir, Emitida, Vencida, Pagada, Anulada, Rectificada, y los estados de bloqueo o excepción En disputa / Seguimiento pausado, Incobrable y Migrada. «Pagada» exige siempre un cobro verificado (RB-22). El estado de entrega del PDF se registra aparte: Pendiente, Entregada, Parcial o Fallida.
- **Relaciones entre casos.** `«include»` para fragmentos obligatorios reutilizados (validar, previsualizar, calcular prorrateo, emitir, enviar, detectar duplicados) y `«extend»` para comportamientos condicionales (aprobación, fallo de entrega, fusión de fichas, conciliación manual, comentarios y adjuntos, pausa de recordatorios).
- **Auditoría.** Toda acción sensible queda registrada de forma inmutable (FR-75, RB-28); no se repite en cada caso.
- **Requisitos no modelados.** FR-20 (validar la lógica económica mediante pruebas automatizadas) es una actividad de calidad y no una interacción de un actor con el sistema, por lo que no tiene caso de uso propio. Los requisitos de comportamiento transversal (FR-40 autoguardado de borradores, FR-42 confirmaciones y deshacer, FR-74 control de concurrencia, FR-81 acciones administrativas con confirmación) se recogen como flujos alternativos o de excepción de los casos a los que afectan.

## Índice de casos de uso

| ID | Caso de uso | Actor principal | Módulo |
|---|---|---|---|
| CU-01 | Iniciar sesión | Personal operativo (Lector) | 1. Acceso y usuarios |
| CU-02 | Recuperar contraseña | Personal operativo (Lector) | 1. Acceso y usuarios |
| CU-03 | Gestionar usuarios internos | Administrador | 1. Acceso y usuarios |
| CU-04 | Asignar y delegar clientes | Administrador | 1. Acceso y usuarios |
| CU-05 | Registrar cliente | Personal operativo (Lector) | 2. Clientes y contactos |
| CU-06 | Detectar cliente duplicado | (incluido) | 2. Clientes y contactos |
| CU-07 | Fusionar o reactivar ficha de cliente | Administrador | 2. Clientes y contactos |
| CU-08 | Modificar cliente y etiquetas | Personal operativo (Lector) | 2. Clientes y contactos |
| CU-09 | Gestionar personas de contacto | Personal operativo (Lector) | 2. Clientes y contactos |
| CU-10 | Importar clientes desde CSV | Personal operativo (Lector) | 2. Clientes y contactos |
| CU-11 | Buscar y filtrar | Personal operativo (Lector) | 2. Clientes y contactos |
| CU-12 | Consultar ficha e historial del cliente | Personal operativo (Lector) | 2. Clientes y contactos |
| CU-13 | Gestionar comentarios y adjuntos | Personal operativo (Lector) | 2. Clientes y contactos |
| CU-14 | Gestionar suscripción del cliente | Personal operativo (Lector) | 3. Suscripciones y tarifas |
| CU-15 | Calcular prorrateo | (incluido) | 3. Suscripciones y tarifas |
| CU-16 | Pausar y reanudar suscripción | Personal operativo (Lector) | 3. Suscripciones y tarifas |
| CU-17 | Registrar baja del cliente | Personal operativo (Lector) | 3. Suscripciones y tarifas |
| CU-18 | Gestionar tramos y tarifas | Superadministrador | 3. Suscripciones y tarifas |
| CU-19 | Revisar tramo anual | Administrador | 3. Suscripciones y tarifas |
| CU-20 | Crear factura puntual | Personal operativo (Lector) | 4. Facturación |
| CU-21 | Validar y previsualizar factura | (incluido) | 4. Facturación |
| CU-22 | Emitir factura | Personal operativo (Lector) | 4. Facturación |
| CU-23 | Enviar factura al cliente | Servicio de mensajería | 4. Facturación |
| CU-24 | Gestionar fallo de entrega | Personal operativo (Lector) | 4. Facturación |
| CU-25 | Generar facturas recurrentes del mes | Planificador del sistema | 4. Facturación |
| CU-26 | Solicitar aprobación | Personal operativo (Lector) | 4. Facturación |
| CU-27 | Resolver solicitud de aprobación | Administrador | 4. Facturación |
| CU-28 | Rectificar o anular factura | Administrador | 4. Facturación |
| CU-29 | Consultar factura y descargar PDF | Personal operativo (Lector) | 4. Facturación |
| CU-30 | Gestionar catálogo de conceptos y categorías | Administrador | 4. Facturación |
| CU-31 | Gestionar presupuestos | Personal operativo (Lector) | 4. Facturación |
| CU-32 | Importar facturas históricas | Administrador | 4. Facturación |
| CU-33 | Enviar recordatorios de pago | Planificador del sistema | 5. Cobros |
| CU-34 | Pausar recordatorios de una factura | Personal operativo (Lector) | 5. Cobros |
| CU-35 | Registrar cobros recibidos | Pasarela de cobros | 5. Cobros |
| CU-36 | Conciliar cobro manualmente | Personal operativo (Lector) | 5. Cobros |
| CU-37 | Declarar deuda incobrable | Administrador | 5. Cobros |
| CU-38 | Consultar pantalla de trabajo diario | Personal operativo (Lector) | 6. Trabajo diario |
| CU-39 | Gestionar notificaciones internas | Personal operativo (Lector) | 6. Trabajo diario |
| CU-40 | Gestionar incidencias de facturación | Personal operativo (Lector) | 6. Trabajo diario |
| CU-41 | Consultar dashboard financiero | Administrador | 7. Informes y cierres |
| CU-42 | Gestionar objetivos de facturación y cobro | Administrador | 7. Informes y cierres |
| CU-43 | Generar y exportar informes | Personal operativo (Lector) | 7. Informes y cierres |
| CU-44 | Cerrar y reabrir periodo | Administrador | 7. Informes y cierres |
| CU-45 | Generar paquete para la gestoría | Administrador | 7. Informes y cierres |
| CU-46 | Configurar parámetros del sistema y datos del emisor | Superadministrador | 8. Administración e integración |
| CU-47 | Configurar alertas y calendario laboral | Administrador | 8. Administración e integración |
| CU-48 | Gestionar plantillas de notificación | Administrador | 8. Administración e integración |
| CU-49 | Consultar auditoría | Superadministrador | 8. Administración e integración |
| CU-50 | Supervisar salud del sistema y ejecuciones | Superadministrador | 8. Administración e integración |
| CU-51 | Gestionar copias de seguridad y restauración | Superadministrador | 8. Administración e integración |
| CU-52 | Consultar deuda de un cliente por API | Sistema externo | 8. Administración e integración |
| CU-53 | Recibir solicitud de baja por API | Sistema externo | 8. Administración e integración |
| CU-54 | Anonimizar datos personales de un cliente | Administrador | 8. Administración e integración |

---

## CU-01 — Iniciar sesión

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-01 |
| **Nombre** | Iniciar sesión |
| **Objetivo** | Permitir que una persona de TurbineH acceda a la aplicación con su cuenta corporativa. |
| **Actores participantes** | Personal operativo (Lector) (principal); Administrador y Superadministrador por herencia. |
| **Requisitos relacionados** | UR-01, FR-01, FR-18, FR-19, NFR-04 |

---

### 2. Precondiciones

- PRE-1. El usuario dispone de una cuenta activa con correo del dominio @turbineh.com.

---

### 3. Flujo principal

1. **Actor:** abre la aplicación e introduce su correo corporativo y su contraseña.
2. **Sistema:** comprueba que el correo pertenece al dominio @turbineh.com.
3. **Sistema:** verifica las credenciales y que la cuenta está activa.
4. **Sistema:** crea la sesión y muestra la pantalla de trabajo diario correspondiente al rol del usuario.

---

### 4. Flujos alternativos

#### FA-1 — Cierre manual de sesión

**Se produce en:** después del paso 4 del flujo principal.  
**Condición:** el usuario decide cerrar la sesión.

1. **Actor:** solicita cerrar sesión.
2. **Sistema:** invalida la sesión y muestra la pantalla de acceso.

**Continuación:** el caso de uso termina.

#### FA-2 — Cierre de sesión por inactividad

**Se produce en:** después del paso 4 del flujo principal.  
**Condición:** la sesión permanece inactiva durante el tiempo predeterminado.

1. **Sistema:** cierra e invalida automáticamente la sesión.
2. **Actor:** intenta volver a usar la aplicación.
3. **Sistema:** solicita autenticarse de nuevo.

**Continuación:** el caso de uso continúa en el paso 1 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Correo fuera del dominio corporativo

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el correo no pertenece al dominio @turbineh.com.

1. **Sistema:** rechaza el acceso e informa de que solo se admiten cuentas corporativas.

**Resultado:** no se crea sesión; el caso de uso termina.

#### FE-2 — Credenciales incorrectas

**Se produce en:** paso 3 del flujo principal.  
**Condición:** la contraseña no es correcta.

1. **Sistema:** muestra un mensaje genérico de error y contabiliza el intento fallido.
2. **Sistema:** si se supera el número máximo de intentos, bloquea temporalmente la cuenta y lo registra.

**Resultado:** el usuario puede volver a intentarlo (paso 1) mientras la cuenta no esté bloqueada.

#### FE-3 — Cuenta inactiva

**Se produce en:** paso 3 del flujo principal.  
**Condición:** la cuenta ha sido desactivada.

1. **Sistema:** rechaza el acceso sin revelar más información.

**Resultado:** no se crea sesión; el caso de uso termina.

---

### 6. Postcondiciones

- POST-1. Existe una sesión activa asociada al usuario con los permisos de su rol, o ningún acceso concedido.
- POST-2. Los intentos fallidos y los bloqueos quedan registrados.

---

## CU-02 — Recuperar contraseña

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-02 |
| **Nombre** | Recuperar contraseña |
| **Objetivo** | Permitir que un usuario restablezca su contraseña mediante un enlace temporal. |
| **Actores participantes** | Personal operativo (Lector) (principal); Servicio de mensajería (secundario). |
| **Requisitos relacionados** | FR-72, NFR-04 |

---

### 2. Precondiciones

- PRE-1. El usuario dispone de una cuenta activa con correo corporativo.

---

### 3. Flujo principal

1. **Actor:** solicita recuperar la contraseña e indica su correo corporativo.
2. **Sistema:** genera un enlace temporal de restablecimiento.
3. **Servicio de mensajería:** entrega el enlace al correo del usuario.
4. **Actor:** abre el enlace e introduce una nueva contraseña.
5. **Sistema:** valida la contraseña, la guarda e invalida el enlace y las sesiones anteriores.
6. **Sistema:** confirma el cambio al usuario.

---

### 4. Flujos alternativos

#### FA-1 — Enlace caducado

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el enlace ha superado su tiempo de validez.

1. **Sistema:** informa de que el enlace ha caducado.
2. **Actor:** solicita un nuevo enlace.

**Continuación:** el caso de uso continúa en el paso 2 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Correo no registrado

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el correo no corresponde a ninguna cuenta.

1. **Sistema:** muestra el mismo mensaje neutro que en el caso normal y no envía ningún correo, para no revelar qué cuentas existen.

**Resultado:** no se genera ningún enlace; el caso de uso termina.

---

### 6. Postcondiciones

- POST-1. La contraseña del usuario queda actualizada.
- POST-2. El enlace utilizado y las sesiones previas dejan de ser válidos.

---

## CU-03 — Gestionar usuarios internos

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-03 |
| **Nombre** | Gestionar usuarios internos |
| **Objetivo** | Crear, modificar y desactivar cuentas de usuarios internos y asignarles un rol. |
| **Actores participantes** | Administrador (principal); Superadministrador por herencia. |
| **Requisitos relacionados** | UR-03, FR-03, FR-72, RB-01, RB-27, RB-29 |

---

### 2. Precondiciones

- PRE-1. El administrador ha iniciado sesión.

---

### 3. Flujo principal

1. **Actor:** abre la gestión de usuarios y elige crear un usuario.
2. **Actor:** indica el correo corporativo y el rol.
3. **Sistema:** valida el dominio y que no exista otra cuenta con el mismo correo.
4. **Sistema:** crea la cuenta y envía al usuario un enlace temporal para establecer su contraseña.
5. **Sistema:** muestra la cuenta creada.

---

### 4. Flujos alternativos

#### FA-1 — Modificar un usuario

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el administrador quiere cambiar el rol o los datos de un usuario existente.

1. **Actor:** selecciona el usuario y modifica sus datos o su rol.
2. **Sistema:** valida y guarda los cambios.

**Continuación:** el caso de uso termina.

#### FA-2 — Desactivar un usuario

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el usuario abandona la organización o deja de usar la aplicación.

1. **Actor:** selecciona el usuario y elige desactivarlo.
2. **Sistema:** pide confirmación explícita.
3. **Actor:** confirma.
4. **Sistema:** marca la cuenta como Inactiva, invalida sus sesiones y conserva su historial y los registros de auditoría.
5. **Sistema:** ofrece reasignar sus clientes (CU-04).

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Correo no válido o ya registrado

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el correo no es del dominio autorizado o ya existe una cuenta.

1. **Sistema:** rechaza la operación e indica el motivo.

**Resultado:** no se crea la cuenta; el administrador puede corregir los datos (paso 2).

#### FE-2 — Rol no permitido

**Se produce en:** paso 3 del flujo principal.  
**Condición:** un administrador intenta conceder el rol de Superadministrador sin serlo.

1. **Sistema:** deniega la operación.

**Resultado:** no se crea ni modifica la cuenta.

---

### 6. Postcondiciones

- POST-1. La cuenta queda creada, modificada o desactivada.
- POST-2. No existen cuentas compartidas: cada cuenta corresponde a una persona (RB-29).
- POST-3. El cambio queda auditado.

---

## CU-04 — Asignar y delegar clientes

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-04 |
| **Nombre** | Asignar y delegar clientes |
| **Objetivo** | Determinar qué usuarios operativos gestionan cada cliente, incluidas las delegaciones temporales y las operaciones masivas. |
| **Actores participantes** | Administrador (principal). |
| **Requisitos relacionados** | UR-03, FR-03, FR-42, FR-73, FR-81, RB-29 |

---

### 2. Precondiciones

- PRE-1. El administrador ha iniciado sesión.
- PRE-2. Existen clientes y usuarios operativos activos.

---

### 3. Flujo principal

1. **Actor:** selecciona uno o varios clientes, con ayuda de la búsqueda y filtros (CU-11).
2. **Actor:** elige asignar o reasignar los clientes a un usuario operativo.
3. **Sistema:** muestra el alcance de la acción (cuántos clientes y qué usuario) y solicita confirmación explícita.
4. **Actor:** confirma la acción.
5. **Sistema:** aplica la asignación y conserva en el histórico quién realizó cada acción anterior.
6. **Sistema:** muestra un resumen con las operaciones correctas y las fallidas.

---

### 4. Flujos alternativos

#### FA-1 — Delegación temporal

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el responsable de los clientes estará ausente.

1. **Actor:** indica el usuario sustituto y las fechas de inicio y fin.
2. **Sistema:** crea la delegación sin modificar la asignación principal.
3. **Sistema:** al finalizar el periodo, revierte automáticamente la delegación.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

#### FA-2 — Desasignar clientes

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el administrador quiere dejar los clientes sin usuario operativo.

1. **Actor:** elige desasignar.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Usuario destino inactivo

**Se produce en:** paso 5 del flujo principal.  
**Condición:** el usuario destino está desactivado.

1. **Sistema:** rechaza la asignación de ese usuario e informa del motivo.

**Resultado:** las asignaciones no se aplican.

#### FE-2 — Fallo parcial en una acción masiva

**Se produce en:** paso 5 del flujo principal.  
**Condición:** una parte de los clientes no puede asignarse.

1. **Sistema:** aplica los cambios válidos y registra los fallidos con su motivo.

**Resultado:** el resumen del paso 6 muestra los errores; el resto de cambios permanece aplicado.

---

### 6. Postcondiciones

- POST-1. Los clientes quedan asignados, desasignados o delegados al usuario indicado.
- POST-2. Cada usuario ve solo los clientes que tiene asignados o delegados.
- POST-3. El cambio queda auditado.

---

## CU-05 — Registrar cliente

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-05 |
| **Nombre** | Registrar cliente |
| **Objetivo** | Dar de alta una empresa cliente con sus datos fiscales, comerciales y de contacto. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-05, FR-02, FR-40, FR-46, NFR-35, RB-05 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión y puede dar de alta clientes.

---

### 3. Flujo principal

1. **Actor:** elige «nuevo cliente».
2. **Actor:** introduce los datos comerciales (nombre comercial, sector, ubicación) y los datos fiscales (razón social, identificador fiscal, domicilio, país y divisa).
3. **Actor:** añade al menos una persona de contacto y marca cuál es el contacto de facturación.
4. **Sistema:** valida los datos y comprueba si existe un cliente con el mismo identificador fiscal (CU-06).
5. **Sistema:** guarda el cliente separando los datos comerciales de los fiscales.
6. **Sistema:** asigna el cliente al usuario que lo ha creado y lo deja en estado Pendiente de validación.
7. **Sistema:** ofrece configurar su suscripción (CU-14).

---

### 4. Flujos alternativos

#### FA-1 — Alta con datos fiscales incompletos

**Se produce en:** paso 4 del flujo principal.  
**Condición:** faltan datos que no son imprescindibles para guardar la ficha.

1. **Sistema:** permite guardar la ficha e indica qué datos faltan.
2. **Sistema:** impide activar suscripciones o emitir facturas hasta completarlos (RB-04).

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

#### FA-2 — Cliente extranjero

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el cliente pertenece a otro país.

1. **Actor:** selecciona el país y la divisa del cliente.
2. **Sistema:** admite identificadores fiscales y formatos de dirección internacionales sin aplicar validaciones rígidas.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

#### FA-3 — Recuperación de un borrador

**Se produce en:** pasos 2 y 3 del flujo principal.  
**Condición:** el formulario se cierra antes de guardar.

1. **Sistema:** conserva el borrador de forma automática.
2. **Actor:** vuelve al formulario y recupera lo escrito.

**Continuación:** el caso de uso continúa en el paso donde se interrumpió.

---

### 5. Flujos de excepción

#### FE-1 — Datos no válidos

**Se produce en:** paso 4 del flujo principal.  
**Condición:** algún campo tiene un formato incorrecto.

1. **Sistema:** indica el campo y el motivo exacto, sin borrar el resto de datos.

**Resultado:** el actor corrige y el caso de uso regresa al paso 2.

#### FE-2 — Cliente duplicado

**Se produce en:** paso 4 del flujo principal.  
**Condición:** existe una ficha con el mismo identificador fiscal.

1. **Sistema:** avisa de la coincidencia (CU-06) y no fusiona ninguna ficha por sí mismo.

**Resultado:** el actor puede abrir la ficha existente, solicitar la fusión o reactivación a un administrador (CU-07) o continuar si confirma que es otra entidad.

---

### 6. Postcondiciones

- POST-1. El cliente y sus contactos existen, con un contacto de facturación asignado.
- POST-2. El cliente queda en estado Pendiente de validación y asignado a un usuario.
- POST-3. El alta queda auditada.

---

## CU-06 — Detectar cliente duplicado

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-06 |
| **Nombre** | Detectar cliente duplicado |
| **Objetivo** | Avisar de que ya existe un cliente con el mismo identificador fiscal antes de crear uno nuevo. |
| **Actores participantes** | Ninguno directo; lo incluyen CU-05 y CU-10. |
| **Requisitos relacionados** | FR-56, RB-19, Q-03 |

---

### 2. Precondiciones

- PRE-1. Se ha recibido un identificador fiscal de un cliente nuevo.

---

### 3. Flujo principal

1. **Sistema:** recibe los datos del cliente que se va a crear.
2. **Sistema:** busca clientes, activos o históricos, con el mismo identificador fiscal.
3. **Sistema:** no encuentra ninguna coincidencia.
4. **Sistema:** devuelve el resultado al caso de uso que lo invoca.

---

### 4. Flujos alternativos

#### FA-1 — Existe una ficha coincidente

**Se produce en:** paso 3 del flujo principal.  
**Condición:** hay una ficha con el mismo identificador fiscal.

1. **Sistema:** avisa de la coincidencia y muestra los datos de la ficha existente.
2. **Actor (el del caso invocador):** decide abrir la ficha existente, solicitar su reactivación o fusión (CU-07) o continuar si es otra entidad.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Formato de identificador no reconocido

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el identificador no sigue un formato conocido para el país indicado.

1. **Sistema:** advierte de la posible incorrección sin bloquear el alta.

**Resultado:** el caso invocador puede continuar.

---

### 6. Postcondiciones

- POST-1. El caso invocador conoce si existen coincidencias.
- POST-2. No se ha fusionado ni modificado ninguna ficha ni se han movido facturas o contactos.

---

## CU-07 — Fusionar o reactivar ficha de cliente

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-07 |
| **Nombre** | Fusionar o reactivar ficha de cliente |
| **Objetivo** | Resolver un duplicado reactivando una ficha histórica o fusionando dos fichas bajo control de un administrador. |
| **Actores participantes** | Administrador (principal). |
| **Requisitos relacionados** | UR-03, FR-56, RB-19, RB-12, Q-03 |

---

### 2. Precondiciones

- PRE-1. El sistema ha detectado un cliente duplicado (CU-06).
- PRE-2. El administrador ha iniciado sesión.

---

### 3. Flujo principal

1. **Actor:** abre la ficha duplicada y elige reactivar la ficha histórica.
2. **Sistema:** muestra los datos de la ficha histórica y su estado.
3. **Actor:** confirma la reactivación.
4. **Sistema:** reactiva la ficha conservando su historial y la deja en estado Pendiente de validación.
5. **Sistema:** pide configurar la suscripción (CU-14).

---

### 4. Flujos alternativos

#### FA-1 — Fusión asistida de dos fichas

**Se produce en:** paso 1 del flujo principal.  
**Condición:** existen dos fichas activas de la misma entidad.

1. **Actor:** elige fusionar y selecciona cuál es la ficha principal.
2. **Sistema:** muestra qué contactos, facturas y datos se moverían y las diferencias entre campos.
3. **Actor:** elige, campo a campo, qué datos se conservan y confirma.
4. **Sistema:** ejecuta la fusión sin alterar las facturas ya emitidas y deja constancia del origen de cada dato.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Operación solicitada por un usuario sin permiso

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el usuario no es administrador.

1. **Sistema:** deniega la operación.

**Resultado:** el usuario puede pedir la fusión o reactivación a un administrador.

---

### 6. Postcondiciones

- POST-1. Queda una única ficha vigente con el historial íntegro.
- POST-2. Las facturas emitidas no se han alterado.
- POST-3. La operación queda auditada.

---

## CU-08 — Modificar cliente y etiquetas

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-08 |
| **Nombre** | Modificar cliente y etiquetas |
| **Objetivo** | Mantener actualizados los datos comerciales y fiscales de un cliente y clasificarlo con etiquetas operativas. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-05, FR-02, FR-40, FR-46, FR-74, FR-82, RB-12, RB-31 |

---

### 2. Precondiciones

- PRE-1. El cliente existe y está asignado al usuario.

---

### 3. Flujo principal

1. **Actor:** abre la ficha del cliente (CU-12) y elige editarla.
2. **Actor:** modifica datos comerciales, fiscales o etiquetas.
3. **Sistema:** valida los cambios.
4. **Actor:** guarda los cambios.
5. **Sistema:** guarda la ficha, registrando el valor anterior y el nuevo.

---

### 4. Flujos alternativos

#### FA-1 — Gestionar etiquetas

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el usuario quiere clasificar el cliente (por ejemplo, estratégico o beta).

1. **Actor:** añade o quita etiquetas libres.
2. **Sistema:** las guarda sin modificar el estado contable del cliente ni de sus facturas.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

#### FA-2 — Recuperación de borrador

**Se produce en:** paso 2 del flujo principal.  
**Condición:** se cierra la edición sin guardar.

1. **Sistema:** conserva el borrador de forma automática y lo recupera al reabrir la ficha.

**Continuación:** el caso de uso continúa en el paso 2 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Conflicto de edición

**Se produce en:** paso 5 del flujo principal.  
**Condición:** otra persona modificó la ficha mientras se editaba.

1. **Sistema:** no sobrescribe los datos y avisa de que la ficha ha cambiado.
2. **Sistema:** muestra las diferencias.

**Resultado:** el actor decide qué valores conservar y el caso de uso regresa al paso 4.

#### FE-2 — Datos no válidos

**Se produce en:** paso 3 del flujo principal.  
**Condición:** algún campo no es válido.

1. **Sistema:** indica el campo y el motivo, sin eliminar lo ya escrito.

**Resultado:** el actor corrige y el caso de uso regresa al paso 2.

---

### 6. Postcondiciones

- POST-1. La ficha refleja los cambios y conserva el valor anterior en el historial.
- POST-2. Las facturas ya emitidas no se alteran (RB-12).
- POST-3. Las etiquetas no sustituyen a los estados contables (RB-31).

---

## CU-09 — Gestionar personas de contacto

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-09 |
| **Nombre** | Gestionar personas de contacto |
| **Objetivo** | Asociar, modificar y desactivar las personas de contacto de un cliente conservando la trazabilidad de las comunicaciones. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-05, FR-45, RB-05, RB-13, A-10 |

---

### 2. Precondiciones

- PRE-1. El cliente existe y está asignado al usuario.

---

### 3. Flujo principal

1. **Actor:** abre la ficha del cliente y elige añadir una persona de contacto.
2. **Actor:** introduce nombre, correo, teléfono, idioma y rol (contratación, facturación o impagos).
3. **Sistema:** valida los datos.
4. **Sistema:** asocia el contacto al cliente con su función para esa empresa. Puede haber varios contactos de facturación activos, cada uno con su idioma, teléfono y consentimiento aplicable al aviso complementario.
5. **Sistema:** muestra la lista actualizada de contactos.

---

### 4. Flujos alternativos

#### FA-1 — Vincular un contacto existente

**Se produce en:** paso 1 del flujo principal.  
**Condición:** la persona ya existe como contacto de otra empresa.

1. **Actor:** busca y selecciona el contacto existente.
2. **Sistema:** lo vincula al cliente sin duplicar la ficha.

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

#### FA-2 — Desactivar un contacto

**Se produce en:** paso 1 del flujo principal.  
**Condición:** la persona ya no debe recibir comunicaciones.

1. **Actor:** elige desactivar el contacto.
2. **Sistema:** lo marca como inactivo sin borrarlo, y conserva el registro de las comunicaciones ya enviadas (RB-13).

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Último contacto de facturación

**Se produce en:** paso 1 de FA-2.  
**Condición:** el contacto es el único contacto de facturación de un cliente activo.

1. **Sistema:** impide desactivarlo o eliminarlo y muestra un mensaje al usuario (RB-05).

**Resultado:** el contacto permanece activo hasta que se asigne otro.

---

### 6. Postcondiciones

- POST-1. El cliente tiene las personas de contacto actualizadas, con al menos un contacto de facturación activo.
- POST-2. Las comunicaciones ya enviadas conservan su destinatario original.

---

## CU-10 — Importar clientes desde CSV

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-10 |
| **Nombre** | Importar clientes desde CSV |
| **Objetivo** | Cargar varios clientes a la vez sin riesgo de introducir datos corruptos. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-05, FR-35, FR-70, FR-81, NFR-15, NFR-43 |

---

### 2. Precondiciones

- PRE-1. El usuario dispone de un fichero CSV y puede dar de alta clientes.

---

### 3. Flujo principal

1. **Actor:** sube el fichero CSV.
2. **Actor:** asocia las columnas del fichero con los campos del cliente.
3. **Sistema:** valida cada fila antes de insertar nada, detectando duplicados (CU-06), y muestra una previsualización con los errores por fila.
4. **Actor:** elige importar solo las filas válidas.
5. **Sistema:** muestra el alcance de la importación y pide confirmación explícita.
6. **Actor:** confirma.
7. **Sistema:** importa las filas válidas como tarea en segundo plano, mostrando su estado.
8. **Sistema:** muestra y registra un resumen de la importación: filas creadas, rechazadas y motivos.

---

### 4. Flujos alternativos

#### FA-1 — Corregir el fichero

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el actor prefiere corregir el fichero.

1. **Actor:** cancela la importación y sube un fichero corregido.

**Continuación:** el caso de uso continúa en el paso 1 del flujo principal.

#### FA-2 — Duplicados dentro del lote

**Se produce en:** paso 3 del flujo principal.  
**Condición:** una fila coincide con un cliente existente.

1. **Sistema:** marca la fila como duplicada.
2. **Actor:** decide omitirla o enviarla a revisión de un administrador (CU-07).

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Fichero no válido

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el fichero no es un CSV legible o no tiene la codificación esperada.

1. **Sistema:** rechaza el fichero con un mensaje claro.

**Resultado:** no se importa nada.

#### FE-2 — Filas con errores

**Se produce en:** paso 7 del flujo principal.  
**Condición:** hay filas con errores de formato.

1. **Sistema:** rechaza únicamente esas filas y conserva intactos los registros válidos.

**Resultado:** el resumen del paso 8 indica las filas rechazadas.

---

### 6. Postcondiciones

- POST-1. Los clientes válidos quedan creados y asignados al usuario.
- POST-2. No se ha corrompido ningún dato existente.
- POST-3. El lote queda registrado en la auditoría con su resumen.

---

## CU-11 — Buscar y filtrar

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-11 |
| **Nombre** | Buscar y filtrar |
| **Objetivo** | Localizar con rapidez clientes y facturas mediante búsqueda global, filtros y vistas guardadas. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-04, FR-17, FR-41, FR-69, NFR-46 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión.

---

### 3. Flujo principal

1. **Actor:** escribe en el buscador global parte del nombre, identificador fiscal, contacto o número de factura.
2. **Sistema:** devuelve las coincidencias de clientes y facturas a las que el usuario tiene acceso, paginadas.
3. **Actor:** aplica filtros: en clientes, ubicación, sector, favoritos o recientes; en facturas, fecha de emisión, tipo (puntual o recurrente), estado de cobro y actividad de la empresa.
4. **Sistema:** actualiza los resultados.
5. **Actor:** abre un resultado.

---

### 4. Flujos alternativos

#### FA-1 — Guardar una vista

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el usuario usa con frecuencia la misma consulta.

1. **Actor:** guarda el filtro con un nombre.
2. **Sistema:** lo almacena asociado al usuario y permite reutilizarlo.

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

#### FA-2 — Marcar un cliente como favorito

**Se produce en:** paso 5 del flujo principal.  
**Condición:** el usuario desea acceder rápido a un cliente.

1. **Actor:** marca el cliente como favorito.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Sin resultados

**Se produce en:** paso 2 del flujo principal.  
**Condición:** ningún registro coincide.

1. **Sistema:** indica que no hay resultados y sugiere relajar los filtros.

**Resultado:** el actor modifica la búsqueda y regresa al paso 1.

---

### 6. Postcondiciones

- POST-1. Los resultados solo incluyen datos a los que el usuario tiene acceso.
- POST-2. No se modifica ningún dato de negocio; las vistas guardadas pertenecen al usuario.

---

## CU-12 — Consultar ficha e historial del cliente

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-12 |
| **Nombre** | Consultar ficha e historial del cliente |
| **Objetivo** | Ver de un vistazo la situación de un cliente, su historial de facturación y sus movimientos. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-16, FR-31 |

---

### 2. Precondiciones

- PRE-1. El cliente existe y está asignado al usuario (o el usuario es administrador).

---

### 3. Flujo principal

1. **Actor:** abre la ficha de un cliente.
2. **Sistema:** muestra datos comerciales y fiscales, contactos, suscripción, estado y etiquetas.
3. **Sistema:** muestra el saldo pendiente y las facturas con su estado.
4. **Sistema:** muestra el historial completo de facturación y movimientos del cliente.
5. **Actor:** consulta un elemento del historial.

---

### 4. Flujos alternativos

#### FA-1 — Añadir un comentario o adjunto

**Se produce en:** paso 5 del flujo principal.  
**Condición:** el usuario quiere dejar constancia interna.

1. **Actor:** elige añadir un comentario o un adjunto (CU-13).

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Cliente no asignado

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el usuario accede a un cliente que no tiene asignado.

1. **Sistema:** deniega el acceso y registra el intento.

**Resultado:** el caso de uso termina.

---

### 6. Postcondiciones

- POST-1. No se modifica ningún dato.

---

## CU-13 — Gestionar comentarios y adjuntos

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-13 |
| **Nombre** | Gestionar comentarios y adjuntos |
| **Objetivo** | Dejar constancia interna mediante comentarios, menciones y documentos adjuntos en clientes, facturas e incidencias. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | FR-39, FR-84, FR-85, RB-32, NFR-27 |

---

### 2. Precondiciones

- PRE-1. El usuario tiene acceso al cliente, factura o incidencia.

---

### 3. Flujo principal

1. **Actor:** elige añadir un comentario en un cliente, factura o incidencia.
2. **Actor:** escribe el texto y, si quiere, menciona a otros usuarios.
3. **Sistema:** guarda el comentario como interno, visible para el personal operativo.
4. **Sistema:** notifica a los usuarios mencionados (CU-39).

---

### 4. Flujos alternativos

#### FA-1 — Nota restringida

**Se produce en:** paso 2 del flujo principal.  
**Condición:** un administrador marca el texto como nota interna restringida.

1. **Actor:** marca la nota como restringida.
2. **Sistema:** la guarda visible solo para roles administrativos.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

#### FA-2 — Adjuntar un archivo

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el usuario quiere adjuntar un documento.

1. **Actor:** selecciona el fichero.
2. **Sistema:** valida el formato y el tamaño máximo permitidos.
3. **Sistema:** guarda el adjunto asociado al elemento, aplicando sus mismos permisos.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Formato o tamaño no permitido

**Se produce en:** paso 2 de FA-2.  
**Condición:** el formato o el tamaño exceden lo permitido.

1. **Sistema:** rechaza el fichero e indica el motivo.

**Resultado:** el adjunto no se guarda.

---

### 6. Postcondiciones

- POST-1. El comentario o adjunto queda asociado al elemento con sus mismos permisos.
- POST-2. Los comentarios nunca se incluyen en las comunicaciones al cliente (RB-32).

---

## CU-14 — Gestionar suscripción del cliente

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-14 |
| **Nombre** | Gestionar suscripción del cliente |
| **Objetivo** | Registrar o modificar la relación comercial de un cliente: plan, tarifa, fecha de inicio, condiciones de pago y recurrencia. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-05, FR-07, FR-31, FR-32, FR-44, FR-47, FR-49, FR-52, FR-53, RB-04, RB-12, RB-17 |

---

### 2. Precondiciones

- PRE-1. El cliente existe y está asignado al usuario.
- PRE-2. El cliente tiene datos fiscales válidos y un contacto asignado (RB-04), o está pendiente de completarlos.

---

### 3. Flujo principal

1. **Actor:** abre la suscripción del cliente y elige crearla o modificarla.
2. **Actor:** indica el plan o servicio contratado, la fecha de inicio, las condiciones de pago, el responsable asignado y, si procede, los enlaces a documentos externos.
3. **Sistema:** sugiere la tarifa según el tramo de facturación anual del cliente (CU-18).
4. **Actor:** confirma la tarifa y marca la facturación como recurrente.
5. **Sistema:** verifica que los datos fiscales y de contacto son suficientes para activar la suscripción.
6. **Sistema:** calcula la primera cuota proporcional (CU-15) y muestra una vista previa del importe exacto antes de confirmar.
7. **Actor:** confirma el registro.
8. **Sistema:** guarda la suscripción, activa al cliente y programa la facturación recurrente mensual.

---

### 4. Flujos alternativos

#### FA-1 — Activación con fecha futura o carencia inicial

**Se produce en:** paso 2 del flujo principal.  
**Condición:** la fecha de inicio es posterior a hoy o existe una carencia acordada.

1. **Actor:** indica la fecha de inicio futura.
2. **Sistema:** deja al cliente en estado Pendiente de validación y no emite cobros ni alertas hasta esa fecha.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

#### FA-2 — Ajuste manual del importe o descuento extraordinario

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el actor modifica la tarifa o aplica un descuento.

1. **Sistema:** comprueba si el ajuste supera el umbral configurado.
2. **Sistema:** si lo supera, solicita aprobación (CU-26) y deja la suscripción pendiente.

**Continuación:** al aprobarse, el caso de uso continúa en el paso 5 del flujo principal.

#### FA-3 — Alta el día 1 del mes

**Se produce en:** paso 6 del flujo principal.  
**Condición:** la fecha de inicio es el día 1 de un mes.

1. **Sistema:** no genera factura proporcional y deja el ciclo ordinario completo.

**Continuación:** el caso de uso continúa en el paso 7 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Datos fiscales o de contacto insuficientes

**Se produce en:** paso 5 del flujo principal.  
**Condición:** falta el contacto de facturación o algún dato fiscal imprescindible.

1. **Sistema:** bloquea la activación e indica qué falta.

**Resultado:** la suscripción no se activa; el actor completa los datos (CU-08, CU-09) y regresa al paso 5.

#### FE-2 — Estado del cliente no válido

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el cliente está dado de baja o en un estado que no admite transacciones de facturación.

1. **Sistema:** rechaza la operación e indica el estado del cliente.

**Resultado:** el caso de uso termina; para un cliente histórico se usa la reactivación (CU-07).

---

### 6. Postcondiciones

- POST-1. La suscripción queda registrada con su tarifa, condiciones y fecha de inicio.
- POST-2. El cliente queda en el estado correspondiente y programada su facturación recurrente.
- POST-3. Los cambios no alteran las facturas ya emitidas (RB-12).

---

## CU-15 — Calcular prorrateo

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-15 |
| **Nombre** | Calcular prorrateo |
| **Objetivo** | Obtener el importe proporcional de la primera cuota cuando el alta no coincide con el día 1 del mes. |
| **Actores participantes** | Ninguno directo; lo incluyen CU-14 y CU-16. |
| **Requisitos relacionados** | FR-06, FR-52, NFR-22, NFR-36, RB-17, Q-01 |

---

### 2. Precondiciones

- PRE-1. Se conocen la fecha de alta y la cuota mensual.

---

### 3. Flujo principal

1. **Sistema:** recibe la fecha de alta y la cuota mensual.
2. **Sistema:** calcula la cuota proporcional por los días restantes del mes, incluido el día del alta, sobre el total de días del mes, con precisión decimal fija.
3. **Sistema:** devuelve el importe junto con la fórmula y el desglose de días aplicado.

---

### 4. Flujos alternativos

#### FA-1 — Alta el último día del mes

**Se produce en:** paso 2 del flujo principal.  
**Condición:** la fecha de alta es el último día del mes.

1. **Sistema:** calcula la factura por ese único día y deja el ciclo ordinario completo para el día 1 siguiente.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

#### FA-2 — Alta el día 1

**Se produce en:** paso 2 del flujo principal.  
**Condición:** la fecha de alta es el día 1.

1. **Sistema:** devuelve la cuota completa sin prorrateo.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Cuota no válida

**Se produce en:** paso 1 del flujo principal.  
**Condición:** la cuota mensual no existe o no es válida.

1. **Sistema:** rechaza el cálculo e indica que debe revisarse la tarifa.

**Resultado:** el caso invocador no puede continuar hasta corregirla.

---

### 6. Postcondiciones

- POST-1. El caso invocador conoce el importe proporcional y su desglose.
- POST-2. No se modifica ningún dato.

---

## CU-16 — Pausar y reanudar suscripción

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-16 |
| **Nombre** | Pausar y reanudar suscripción |
| **Objetivo** | Suspender temporalmente la facturación de un cliente sin darlo de baja y retomarla de forma explícita. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-54, FR-31, RB-06 |

---

### 2. Precondiciones

- PRE-1. La suscripción está activa (para pausar) o pausada (para reanudar).

---

### 3. Flujo principal

1. **Actor:** elige pausar la suscripción de un cliente.
2. **Actor:** indica el motivo, la fecha de inicio y la fecha prevista de reactivación.
3. **Sistema:** muestra las consecuencias: no se generarán nuevas mensualidades durante la pausa y las facturas anteriores seguirán su recobro.
4. **Actor:** confirma.
5. **Sistema:** cambia el cliente a Pausado y registra el motivo y las fechas.
6. **Sistema:** al llegar la fecha prevista, notifica al responsable (CU-39) sin reanudar los cobros de forma implícita.
7. **Actor:** reanuda la suscripción indicando la fecha efectiva.
8. **Sistema:** reanuda la generación de mensualidades, calculando el prorrateo si procede (CU-15).

---

### 4. Flujos alternativos

#### FA-1 — Ampliar la pausa

**Se produce en:** paso 7 del flujo principal.  
**Condición:** el cliente no puede reanudar en la fecha prevista.

1. **Actor:** indica una nueva fecha prevista de reactivación.
2. **Sistema:** actualiza la fecha y mantiene la pausa.

**Continuación:** el caso de uso continúa en el paso 6 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Facturas ya emitidas durante el periodo de pausa

**Se produce en:** paso 5 del flujo principal.  
**Condición:** existen facturas emitidas antes del inicio de la pausa y aún pendientes.

1. **Sistema:** no las altera ni las anula y mantiene su seguimiento de cobro.

**Resultado:** la pausa se registra sin afectar a lo ya emitido.

---

### 6. Postcondiciones

- POST-1. El cliente queda pausado o reactivado, con el motivo y las fechas registrados.
- POST-2. No se generan mensualidades durante la pausa.

---

## CU-17 — Registrar baja del cliente

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-17 |
| **Nombre** | Registrar baja del cliente |
| **Objetivo** | Detener la emisión de nuevas mensualidades manteniendo el recobro de las facturas pendientes. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-12, FR-31, RB-06, RB-18, Q-02 |

---

### 2. Precondiciones

- PRE-1. El cliente está activo y tiene una suscripción.

---

### 3. Flujo principal

1. **Actor:** registra la solicitud de baja con su fecha efectiva y el motivo.
2. **Sistema:** comprueba las facturas pendientes de pago del cliente.
3. **Sistema:** informa de que desde la fecha efectiva no se generarán nuevas mensualidades y de qué facturas anteriores seguirán en recobro.
4. **Actor:** confirma la baja.
5. **Sistema:** deja al cliente en estado Baja solicitada y elimina la recurrencia futura desde la fecha efectiva.
6. **Sistema:** mantiene el seguimiento de cobro de las facturas pendientes.
7. **Sistema:** al cumplirse la fecha efectiva y saldarse las facturas, completa la baja definitiva y deja al cliente Inactivo. La anonimización se tramita por separado en CU-54 si existe una solicitud documentada.

---

### 4. Flujos alternativos

#### FA-1 — Baja iniciada desde un sistema externo

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el sistema externo envió una solicitud de baja por API (CU-53).

1. **Sistema:** crea una tarea para el responsable del cliente.
2. **Actor:** abre la tarea y registra la baja con los datos recibidos.

**Continuación:** el caso de uso continúa en el paso 2 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Cliente con deuda pendiente

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el cliente tiene facturas impagadas.

1. **Sistema:** no perdona ni elimina las facturas pendientes y las mantiene en el flujo de recobro.

**Resultado:** la baja se registra, pero la baja definitiva espera al cobro de las facturas.

---

### 6. Postcondiciones

- POST-1. No se generan nuevas mensualidades desde la fecha efectiva.
- POST-2. Las facturas anteriores impagadas continúan en recobro.
- POST-3. El estado del cliente y la baja quedan registrados.

---

## CU-18 — Gestionar tramos y tarifas

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-18 |
| **Nombre** | Gestionar tramos y tarifas |
| **Objetivo** | Mantener la tabla de tramos de facturación anual y las tarifas asociadas. |
| **Actores participantes** | Superadministrador (principal). |
| **Requisitos relacionados** | UR-04, FR-47, RB-30, NFR-33, A-08 |

---

### 2. Precondiciones

- PRE-1. El superadministrador ha iniciado sesión.

---

### 3. Flujo principal

1. **Actor:** abre la tabla de tramos y tarifas.
2. **Actor:** crea, modifica o desactiva un tramo indicando sus límites y la tarifa asociada.
3. **Sistema:** valida que los tramos no se solapen ni dejen huecos.
4. **Actor:** confirma el cambio con su fecha de efecto.
5. **Sistema:** guarda la tabla, aplicándola solo a operaciones futuras.

---

### 4. Flujos alternativos

#### FA-1 — Añadir más tramos

**Se produce en:** paso 2 del flujo principal.  
**Condición:** se quiere pasar de unos pocos tramos a más.

1. **Actor:** añade tramos nuevos.
2. **Sistema:** los incorpora sin requerir cambios en el código ni en las facturas existentes.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Tramos solapados o con huecos

**Se produce en:** paso 3 del flujo principal.  
**Condición:** los límites se solapan o dejan un hueco.

1. **Sistema:** rechaza el cambio e indica el tramo conflictivo.

**Resultado:** la tabla no se modifica y el actor regresa al paso 2.

---

### 6. Postcondiciones

- POST-1. La tabla de tramos queda actualizada y solo afecta a futuras operaciones.
- POST-2. Las facturas ya emitidas conservan sus importes y tarifas (NFR-33).
- POST-3. El cambio queda auditado.

---

## CU-19 — Revisar tramo anual

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-19 |
| **Nombre** | Revisar tramo anual |
| **Objetivo** | Revisar cada año si un cliente cambia de tramo de facturación y actualizar su tarifa con validación humana. |
| **Actores participantes** | Administrador (principal). |
| **Requisitos relacionados** | UR-03, FR-07, FR-48, FR-89, RB-16, RB-33, A-11 |

---

### 2. Precondiciones

- PRE-1. Existe una revisión anual abierta para el cliente.
- PRE-2. Existe la tabla de tramos y tarifas (CU-18).

---

### 3. Flujo principal

1. **Sistema:** detecta los clientes con revisión anual de tramo pendiente y notifica a sus responsables (CU-39).
2. **Actor:** abre la revisión de un cliente.
3. **Actor:** introduce la facturación anual verificada, con su fuente.
4. **Sistema:** propone el tramo y la nueva tarifa y muestra la diferencia con la actual.
5. **Actor:** aprueba la actualización con un comentario.
6. **Sistema:** registra quién aprobó, cuándo, la tarifa anterior y la nueva, y actualiza el precio de la suscripción con fecha de efecto.

---

### 4. Flujos alternativos

#### FA-1 — Rechazar la propuesta

**Se produce en:** paso 5 del flujo principal.  
**Condición:** el administrador no acepta la propuesta.

1. **Actor:** rechaza la propuesta e indica el motivo.
2. **Sistema:** mantiene la tarifa actual y cierra la revisión.

**Continuación:** el caso de uso termina.

#### FA-2 — Ajuste manual tras la revisión

**Se produce en:** paso 5 del flujo principal.  
**Condición:** el administrador quiere ajustar el importe propuesto.

1. **Actor:** modifica el importe.
2. **Sistema:** valida el ajuste y, si supera el umbral, requiere aprobación de un administrador o superadministrador (RB-16).

**Continuación:** el caso de uso continúa en el paso 6 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Dato anual no disponible o corrección retroactiva

**Se produce en:** paso 3 del flujo principal.  
**Condición:** no hay dato verificado, o se descubre un error en un dato de un periodo anterior.

1. **Sistema:** deja la revisión pendiente, o, si es una corrección retroactiva, exige un expediente de regularización explícito y auditado.
2. **Sistema:** no genera facturas ni cobros retroactivos de forma automática.

**Resultado:** la tarifa no cambia hasta que un administrador lo apruebe.

---

### 6. Postcondiciones

- POST-1. La revisión queda resuelta y auditada.
- POST-2. La tarifa nueva solo afecta a las facturas futuras.

---

## CU-20 — Crear factura puntual

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-20 |
| **Nombre** | Crear factura puntual |
| **Objetivo** | Preparar una factura de un servicio concreto, con una o varias líneas, que queda como borrador hasta su emisión. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-05, FR-22, FR-23, FR-29, FR-31, FR-40, FR-57, NFR-21, NFR-22, RB-14 |

---

### 2. Precondiciones

- PRE-1. El cliente existe, está asignado al usuario y se encuentra en un estado que admite facturación.
- PRE-2. El usuario tiene permiso para crear facturas.

---

### 3. Flujo principal

1. **Actor:** elige «nueva factura puntual» desde la ficha del cliente.
2. **Sistema:** propone valores por defecto (divisa del cliente, vencimiento según sus condiciones de pago e impuesto configurado).
3. **Actor:** añade las líneas de la factura: concepto, cantidad, precio unitario, descuento e impuesto.
4. **Sistema:** calcula bases, impuestos y total con precisión decimal fija.
5. **Actor:** guarda la factura.
6. **Sistema:** valida y muestra la vista previa (CU-21).
7. **Sistema:** guarda la factura en estado Borrador, sin consumir número de serie (RB-14), y ofrece emitirla (CU-22).

---

### 4. Flujos alternativos

#### FA-1 — Usar conceptos del catálogo

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el usuario quiere reutilizar un concepto del catálogo.

1. **Actor:** selecciona un concepto del catálogo (CU-30).
2. **Sistema:** rellena la línea y permite editar su descripción y precio antes de guardar.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

#### FA-2 — Seleccionar divisa, categoría o centro de coste

**Se produce en:** paso 2 del flujo principal.  
**Condición:** la factura debe emitirse en otra divisa, clasificarse o imputarse a un proyecto.

1. **Actor:** selecciona la divisa de emisión, la categoría y, opcionalmente, el centro de coste o proyecto.
2. **Sistema:** guarda las selecciones junto con la factura.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

#### FA-3 — Convertir un presupuesto aceptado

**Se produce en:** paso 1 del flujo principal.  
**Condición:** existe un presupuesto aceptado del cliente.

1. **Actor:** elige convertir el presupuesto (CU-31).
2. **Sistema:** crea la factura puntual con sus líneas, conservando el vínculo entre ambos documentos.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

#### FA-4 — Recuperar un borrador

**Se produce en:** pasos 3 a 5 del flujo principal.  
**Condición:** el formulario se cierra antes de guardar.

1. **Sistema:** conserva el borrador de forma automática y lo recupera al reabrir.

**Continuación:** el caso de uso continúa en el paso donde se interrumpió.

---

### 5. Flujos de excepción

#### FE-1 — Datos incompletos o no válidos

**Se produce en:** paso 6 del flujo principal.  
**Condición:** faltan datos imprescindibles o hay importes incorrectos.

1. **Sistema:** indica el campo y el motivo exacto sin borrar lo ya completado.

**Resultado:** el actor corrige y el caso de uso regresa al paso 3.

#### FE-2 — Conflicto de edición

**Se produce en:** paso 7 del flujo principal.  
**Condición:** otra persona modificó el borrador al mismo tiempo.

1. **Sistema:** avisa del conflicto sin sobrescribir los cambios del otro usuario.

**Resultado:** el actor revisa las diferencias y el caso de uso regresa al paso 5.

---

### 6. Postcondiciones

- POST-1. Existe una factura en estado Borrador asociada al cliente, sin número definitivo.
- POST-2. Los importes cuadran al céntimo y conservan su divisa original.

---

## CU-21 — Validar y previsualizar factura

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-21 |
| **Nombre** | Validar y previsualizar factura |
| **Objetivo** | Detectar errores antes de emitir y mostrar cómo quedará la factura. |
| **Actores participantes** | Ninguno directo; lo incluyen CU-20 y CU-22. |
| **Requisitos relacionados** | FR-58, FR-32, A-13 |

---

### 2. Precondiciones

- PRE-1. Existe una factura en estado Borrador.

---

### 3. Flujo principal

1. **Sistema:** recibe la factura en borrador.
2. **Sistema:** comprueba los datos fiscales del emisor y del cliente, el contacto de facturación, el impuesto y la divisa.
3. **Sistema:** compara el importe con la media histórica del cliente según la regla porcentual configurada.
4. **Sistema:** genera la vista previa del documento.
5. **Sistema:** devuelve la vista previa sin avisos ni bloqueos.

---

### 4. Flujos alternativos

#### FA-1 — Importe fuera del patrón del cliente

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el importe se desvía del patrón del cliente más del porcentaje configurado.

1. **Sistema:** muestra una advertencia sin bloquear, ya que puede tratarse de un proyecto puntual de importe elevado.
2. **Actor (del caso invocador):** confirma de forma consciente que desea continuar.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Datos fiscales incompletos

**Se produce en:** paso 2 del flujo principal.  
**Condición:** falta un dato fiscal imprescindible del emisor o del cliente.

1. **Sistema:** bloquea la emisión e indica exactamente qué dato falta.

**Resultado:** la factura permanece en Borrador hasta completar los datos.

---

### 6. Postcondiciones

- POST-1. El caso invocador dispone de la vista previa y del resultado de la validación.
- POST-2. No se modifica ningún dato.

---

## CU-22 — Emitir factura

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-22 |
| **Nombre** | Emitir factura |
| **Objetivo** | Convertir una factura en borrador en una factura emitida con número único, PDF y vencimiento. |
| **Actores participantes** | Personal operativo (Lector) (principal); Planificador del sistema (en facturas recurrentes). |
| **Requisitos relacionados** | UR-01, FR-08, FR-42, FR-50, FR-51, NFR-14, NFR-24, NFR-34, NFR-37, RB-14, RB-15, RB-08 |

---

### 2. Precondiciones

- PRE-1. La factura está en estado Borrador o Lista para emitir.
- PRE-2. El periodo no está cerrado (RB-08).

---

### 3. Flujo principal

1. **Actor:** solicita emitir la factura.
2. **Sistema:** valida y previsualiza la factura (CU-21).
3. **Sistema:** comprueba si requiere aprobación; si no la requiere, la deja Lista para emitir.
4. **Sistema:** solicita confirmación explícita, por tratarse de una acción irreversible.
5. **Actor:** confirma la emisión.
6. **Sistema:** asigna un número único y correlativo dentro de la serie, de forma segura ante usuarios simultáneos.
7. **Sistema:** genera y conserva el PDF con los datos fiscales, el desglose de IVA, la numeración y la imagen de TurbineH.
8. **Sistema:** marca la factura como Emitida y calcula su vencimiento.
9. **Sistema:** envía la factura al cliente (CU-23).

---

### 4. Flujos alternativos

#### FA-1 — Factura que requiere aprobación

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el importe se modificó manualmente, hay un descuento extraordinario, el vencimiento es atípico o la factura puntual es de importe elevado.

1. **Sistema:** deja la factura en estado Pendiente de aprobación sin consumir número.
2. **Actor:** solicita la aprobación (CU-26) y espera su resolución (CU-27).
3. **Sistema:** tras la aprobación, la deja Lista para emitir.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

#### FA-2 — Emisión desde la generación recurrente

**Se produce en:** paso 1 del flujo principal.  
**Condición:** la factura procede de una suscripción vigente.

1. **Planificador del sistema:** solicita la emisión (CU-25).
2. **Sistema:** omite la confirmación del paso 4, ya que la suscripción fue validada previamente.

**Continuación:** el caso de uso continúa en el paso 6 del flujo principal.

#### FA-3 — Doble solicitud de emisión

**Se produce en:** paso 5 del flujo principal.  
**Condición:** el actor pulsa dos veces o llegan peticiones simultáneas.

1. **Sistema:** deshabilita la acción, responde «Procesando» y detecta la repetición.
2. **Sistema:** emite una sola factura.

**Continuación:** el caso de uso continúa en el paso 6 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Periodo cerrado

**Se produce en:** paso 1 del flujo principal.  
**Condición:** la fecha de emisión pertenece a un periodo cerrado.

1. **Sistema:** rechaza la emisión.

**Resultado:** la factura permanece en Borrador; solo un superadministrador puede reabrir el periodo (CU-44).

#### FE-2 — Fallo al generar el PDF

**Se produce en:** paso 7 del flujo principal.  
**Condición:** no se puede generar el documento.

1. **Sistema:** deshace la emisión y no consume número definitivo.
2. **Sistema:** registra el error técnico.

**Resultado:** la factura queda sin emitir y puede reintentarse.

---

### 6. Postcondiciones

- POST-1. La factura queda Emitida con número único, PDF y vencimiento.
- POST-2. La factura no puede editarse directamente; solo mediante rectificativa (RB-15).
- POST-3. El PDF conserva el diseño original aunque cambie la plantilla corporativa (NFR-37).
- POST-4. La emisión queda auditada.

---

## CU-23 — Enviar factura al cliente

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-23 |
| **Nombre** | Enviar factura al cliente |
| **Objetivo** | Entregar la factura en PDF al contacto de facturación y registrar el resultado del envío. |
| **Actores participantes** | Servicio de mensajería (principal en el envío); Personal operativo (Lector) (reintentos). |
| **Requisitos relacionados** | UR-01, FR-09, FR-59, NFR-38, RB-09, RB-13, A-12 |

---

### 2. Precondiciones

- PRE-1. La factura está Emitida.
- PRE-2. El cliente tiene un contacto de facturación activo.

---

### 3. Flujo principal

1. **Sistema:** selecciona el canal configurado (correo electrónico por defecto) y los contactos de facturación activos.
2. **Sistema:** compone el mensaje con la plantilla y el idioma del contacto, adjuntando el PDF.
3. **Servicio de mensajería:** entrega el mensaje al destinatario.
4. **Sistema:** registra el intento con el canal, el destinatario, la fecha y el resultado, guardando de forma fija la dirección y el contacto receptor.
5. **Sistema:** calcula el estado de entrega a partir de los destinatarios previstos del registro de envío: ENTREGADA si todos confirman el PDF; PARCIAL si al menos uno confirma pero no todos; FALLIDA si ninguno confirma y todos los intentos han terminado sin entrega; PENDIENTE si ninguno confirma y queda algún intento sin resolver. Conserva el resultado individual de cada destinatario; el aviso de WhatsApp no cuenta como entrega del PDF.

---

### 4. Flujos alternativos

#### FA-1 — Aviso por WhatsApp tras un fallo de correo

**Se produce en:** FE-1, al confirmarse el fallo de correo para un destinatario.

1. **Sistema:** abre CU-24 y comprueba el teléfono y el consentimiento registrado para WhatsApp del contacto afectado.
2. **Servicio de mensajería:** si ambos son válidos, intenta entregar un aviso complementario por WhatsApp simulado.
3. **Sistema:** registra destinatario, canal, fecha, resultado y consentimiento aplicado. Sin teléfono válido o consentimiento, omite el intento. La incidencia permanece abierta hasta resolver la entrega del PDF.

**Continuación:** CU-24 gestiona únicamente los destinatarios afectados.

#### FA-2 — Reintento manual

**Se produce en:** paso 1 del flujo principal.  
**Condición:** un usuario reenvía una factura previamente fallida o a una dirección corregida.

1. **Actor:** solicita reenviar la factura.
2. **Sistema:** registra un nuevo intento como reintento, sin duplicar el documento ni cambiar su número.

**Continuación:** el caso de uso continúa en el paso 2 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Envío rechazado o rebotado

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el servicio devuelve un rechazo o un rebote.

1. **Sistema:** no marca la factura como notificada y registra el fallo.
2. **Sistema:** abre la gestión del fallo de entrega (CU-24).

**Resultado:** la factura permanece Emitida con envío fallido; el documento no se duplica.

#### FE-2 — Servicio no disponible

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el conector de mensajería no responde.

1. **Sistema:** deja el envío como pendiente o fallido sin impedir el registro de la factura.
2. **Sistema:** registra el error técnico para el panel de salud (CU-50).

**Resultado:** el envío puede reintentarse más tarde.

---

### 6. Postcondiciones

- POST-1. Queda registrado el intento, el destinatario y el resultado.
- POST-2. La factura conserva su número aunque se reintente el envío.

---

## CU-24 — Gestionar fallo de entrega

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-24 |
| **Nombre** | Gestionar fallo de entrega |
| **Objetivo** | Resolver un envío rebotado o fallido sin duplicar la factura. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | FR-59, FR-83, NFR-38, RB-20 |

---

### 2. Precondiciones

- PRE-1. Un envío de factura ha fallado o ha rebotado (CU-23).

---

### 3. Flujo principal

1. **Sistema:** crea automáticamente una incidencia en la bandeja del responsable del cliente y suspende los recordatorios automáticos hasta que se actualice el contacto.
2. **Sistema:** notifica al responsable (CU-39).
3. **Actor:** consulta el fallo y corrige el contacto de facturación (CU-09).
4. **Actor:** reenvía el mismo PDF únicamente a los destinatarios afectados (CU-23). El aviso complementario por WhatsApp se registra por separado y no cierra por sí solo la incidencia.
5. **Sistema:** al confirmarse la entrega, cierra la incidencia y reanuda los recordatorios.

---

### 4. Flujos alternativos

#### FA-1 — Existe otro contacto de facturación

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el cliente tiene otro contacto de facturación activo.

1. **Actor:** selecciona el otro contacto como destinatario.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — No hay contactos válidos

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el cliente no tiene ningún contacto válido.

1. **Sistema:** mantiene la factura sin notificar y la destaca en la pantalla de trabajo diario (CU-38).

**Resultado:** el caso de uso queda pendiente hasta que se registre un contacto válido.

---

### 6. Postcondiciones

- POST-1. La factura no figura como notificada hasta que haya una entrega confirmada.
- POST-2. El envío original y los reintentos se distinguen en el historial.

---

## CU-25 — Generar facturas recurrentes del mes

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-25 |
| **Nombre** | Generar facturas recurrentes del mes |
| **Objetivo** | Generar cada mes, sin intervención manual, las facturas de todas las suscripciones activas. |
| **Actores participantes** | Planificador del sistema (principal). |
| **Requisitos relacionados** | UR-01, FR-05, FR-43, FR-78, NFR-05, NFR-32, NFR-47, RB-11, Q-05 |

---

### 2. Precondiciones

- PRE-1. Es el día 1 del mes, o se reanuda un proceso interrumpido.
- PRE-2. Existen suscripciones activas.

---

### 3. Flujo principal

1. **Planificador del sistema:** lanza el proceso mensual de facturación.
2. **Sistema:** selecciona las suscripciones activas: no pausadas, sin inicio futuro y sin baja efectiva.
3. **Sistema:** crea para cada una la factura a partir de sus conceptos y su tarifa vigente.
4. **Sistema:** emite cada factura (CU-22).
5. **Sistema:** registra la ejecución: clientes procesados, facturas creadas y fallidas con su motivo.
6. **Sistema:** notifica las excepciones al responsable de cada cliente (CU-39).

---

### 4. Flujos alternativos

#### FA-1 — Reanudación tras una caída

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el servicio se recupera tras una caída durante la ejecución.

1. **Sistema:** detecta las facturas ya generadas y las omite.
2. **Sistema:** continúa con las pendientes sin duplicar documentos ni series.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

#### FA-2 — Cliente sin contacto de facturación

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el cliente no tiene ningún canal de envío utilizable.

1. **Sistema:** genera y emite la factura, la registra con el estado de entrega pendiente y crea una incidencia para el responsable del cliente.
2. **Sistema:** no intenta el envío por un canal cuyo destino no sea válido. Correo electrónico y WhatsApp se evalúan por separado; WhatsApp requiere, además, número válido y consentimiento registrado.
3. **Sistema:** al registrar o corregir un contacto, permite reanudar el envío pendiente por el canal que ya sea utilizable y conserva el resultado de cada intento.

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Inconsistencia en un cliente

**Se produce en:** paso 3 del flujo principal.  
**Condición:** un cliente presenta una inconsistencia en su recurrencia (por ejemplo, datos fiscales inválidos).

1. **Sistema:** pausa la generación de esa factura y la envía a la bandeja de incidencias del administrador con el motivo.
2. **Sistema:** continúa con el resto de clientes sin interrumpir el proceso.

**Resultado:** las facturas válidas se completan y las fallidas quedan registradas individualmente.

---

### 6. Postcondiciones

- POST-1. Cada suscripción activa tiene como máximo una factura del mes.
- POST-2. La ejecución queda registrada con su resultado.

---

## CU-26 — Solicitar aprobación

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-26 |
| **Nombre** | Solicitar aprobación |
| **Objetivo** | Obtener la aprobación necesaria antes de completar una operación económica sensible. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-03, FR-33, FR-49, RB-07, RB-16, NFR-23 |

---

### 2. Precondiciones

- PRE-1. El usuario realiza una operación que activa una regla de aprobación: descuento extraordinario, importe modificado, vencimiento atípico, factura puntual elevada, rectificativa o deuda incobrable.

---

### 3. Flujo principal

1. **Sistema:** detecta que la operación requiere aprobación y explica el motivo.
2. **Actor:** añade un comentario y envía la solicitud.
3. **Sistema:** crea la solicitud en estado pendiente y deja la operación en espera.
4. **Sistema:** notifica al aprobador correspondiente (CU-39).
5. **Actor:** consulta el estado de sus solicitudes y los comentarios del aprobador en la bandeja de aprobaciones.

---

### 4. Flujos alternativos

#### FA-1 — Cancelar la solicitud

**Se produce en:** paso 5 del flujo principal.  
**Condición:** el solicitante desiste mientras está pendiente.

1. **Actor:** cancela la solicitud.
2. **Sistema:** devuelve la operación a su estado anterior.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Aprobador no disponible

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el aprobador principal está ausente.

1. **Sistema:** permite reasignar la solicitud a un suplente (CU-27).

**Resultado:** la solicitud sigue pendiente con el nuevo aprobador.

#### FE-2 — Aprobación de la propia solicitud

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el solicitante intenta aprobarse a sí mismo un importe que supera el umbral.

1. **Sistema:** lo impide (RB-07) y exige otro aprobador.

**Resultado:** la operación queda en espera.

---

### 6. Postcondiciones

- POST-1. Existe una solicitud pendiente y la operación queda detenida hasta su resolución.
- POST-2. La solicitud queda registrada con su motivo.

---

## CU-27 — Resolver solicitud de aprobación

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-27 |
| **Nombre** | Resolver solicitud de aprobación |
| **Objetivo** | Aprobar o rechazar solicitudes pendientes dejando constancia de la decisión. |
| **Actores participantes** | Administrador (principal); Superadministrador por herencia. |
| **Requisitos relacionados** | UR-03, FR-33, FR-34, NFR-23, RB-07, RB-16 |

---

### 2. Precondiciones

- PRE-1. Existe una solicitud de aprobación pendiente (CU-26).
- PRE-2. El aprobador no es el solicitante cuando el importe supera el umbral configurado.

---

### 3. Flujo principal

1. **Actor:** abre su bandeja de aprobaciones.
2. **Sistema:** lista las solicitudes pendientes.
3. **Actor:** selecciona una y consulta el motivo, los valores, el cliente y el solicitante.
4. **Actor:** aprueba la solicitud con un comentario.
5. **Sistema:** continúa la operación original (emisión, cambio de tarifa, rectificativa o incobrable) y notifica al solicitante (CU-39).
6. **Sistema:** registra quién decidió, cuándo, el motivo y los valores previo y posterior.

---

### 4. Flujos alternativos

#### FA-1 — Rechazar la solicitud

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el aprobador no está de acuerdo.

1. **Actor:** rechaza e indica el motivo.
2. **Sistema:** devuelve la operación al solicitante y le notifica la decisión.

**Continuación:** el caso de uso continúa en el paso 6 del flujo principal.

#### FA-2 — Reasignar la solicitud

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el aprobador principal está ausente.

1. **Actor:** reasigna la solicitud a otro administrador o designa un suplente.
2. **Sistema:** registra quién reasigna, el aprobador original, el nuevo aprobador, la fecha y el motivo.

**Continuación:** el caso de uso termina para el aprobador original.

---

### 5. Flujos de excepción

#### FE-1 — Solicitud ya resuelta

**Se produce en:** paso 4 del flujo principal.  
**Condición:** otra persona ya resolvió la solicitud.

1. **Sistema:** informa de que la solicitud ya no está pendiente.

**Resultado:** no se aplica ninguna acción adicional.

#### FE-2 — Aprobación de una solicitud propia

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el aprobador es el solicitante y el importe supera el umbral.

1. **Sistema:** impide la aprobación (RB-07).

**Resultado:** la solicitud permanece pendiente para otro aprobador.

---

### 6. Postcondiciones

- POST-1. La solicitud queda resuelta o reasignada, y la operación continúa o se cancela.
- POST-2. La decisión queda auditada de forma inmutable.

---

## CU-28 — Rectificar o anular factura

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-28 |
| **Nombre** | Rectificar o anular factura |
| **Objetivo** | Corregir o anular una factura emitida mediante una factura rectificativa o nota de crédito vinculada. |
| **Actores participantes** | Administrador (principal). |
| **Requisitos relacionados** | UR-03, FR-50, FR-87, NFR-33, RB-08, RB-15, RB-22 |

---

### 2. Precondiciones

- PRE-1. La factura está Emitida o Vencida; su estado de entrega se gestiona por separado.
- PRE-2. El periodo no está cerrado.

---

### 3. Flujo principal

1. **Actor:** abre la factura emitida y elige rectificarla.
2. **Sistema:** propone los datos de la rectificativa a partir de la original.
3. **Actor:** indica el motivo y los cambios o el importe.
4. **Sistema:** solicita la autorización administrativa (CU-26) y espera su resolución (CU-27).
5. **Sistema:** emite la rectificativa o nota de crédito (CU-22), vinculada a la original.
6. **Sistema:** marca la original como Rectificada y recalcula el saldo pendiente del cliente.

---

### 4. Flujos alternativos

#### FA-1 — Anular la factura

**Se produce en:** paso 1 del flujo principal.  
**Condición:** procede la anulación en lugar de la rectificación.

1. **Actor:** elige anular e indica el motivo.
2. **Sistema:** tras la autorización, emite el documento de anulación vinculado y marca la original como Anulada.

**Continuación:** el caso de uso continúa en el paso 6 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Periodo cerrado

**Se produce en:** paso 5 del flujo principal.  
**Condición:** la factura pertenece a un periodo cerrado.

1. **Sistema:** deniega la operación (RB-08).

**Resultado:** solo un superadministrador puede reabrir el periodo (CU-44).

#### FE-2 — Autorización rechazada

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el aprobador rechaza la rectificación.

1. **Sistema:** mantiene la factura sin cambios y notifica el motivo.

**Resultado:** el caso de uso termina.

---

### 6. Postcondiciones

- POST-1. La factura original conserva sus importes y queda marcada como Rectificada o Anulada.
- POST-2. Existe un documento vinculado a la original y el saldo del cliente está recalculado.
- POST-3. «Pagada» no se utiliza para reflejar una imposibilidad de cobro (RB-22).

---

## CU-29 — Consultar factura y descargar PDF

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-29 |
| **Nombre** | Consultar factura y descargar PDF |
| **Objetivo** | Ver el detalle de una factura y descargar su documento. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-08, FR-50, FR-77, NFR-11, NFR-14, NFR-37 |

---

### 2. Precondiciones

- PRE-1. El usuario tiene acceso al cliente de la factura.

---

### 3. Flujo principal

1. **Actor:** abre la factura desde la ficha del cliente o desde la búsqueda (CU-11).
2. **Sistema:** muestra sus datos, su estado y el historial de envíos y cobros asociados.
3. **Actor:** solicita descargar el PDF.
4. **Sistema:** verifica los permisos del usuario autenticado.
5. **Sistema:** entrega el PDF original tal como se emitió.

---

### 4. Flujos alternativos

#### FA-1 — Consultar un borrador

**Se produce en:** paso 3 del flujo principal.  
**Condición:** la factura está en Borrador.

1. **Actor:** solicita la vista previa.
2. **Sistema:** muestra la vista previa en lugar del PDF emitido.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Factura de un cliente no asignado

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el usuario intenta abrir una factura de un cliente que no tiene asignado.

1. **Sistema:** deniega el acceso y lo registra.

**Resultado:** el caso de uso termina.

#### FE-2 — Enlace de descarga no válido

**Se produce en:** paso 4 del flujo principal.  
**Condición:** se usa un enlace público, adivinable o caducado.

1. **Sistema:** rechaza la descarga.

**Resultado:** el usuario debe descargarla desde la aplicación autenticado.

---

### 6. Postcondiciones

- POST-1. El usuario ha consultado o descargado el documento original.
- POST-2. No se modifica ningún dato.

---

## CU-30 — Gestionar catálogo de conceptos y categorías

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-30 |
| **Nombre** | Gestionar catálogo de conceptos y categorías |
| **Objetivo** | Mantener los conceptos reutilizables y las categorías para clasificar facturas. |
| **Actores participantes** | Administrador (principal); Superadministrador por herencia. |
| **Requisitos relacionados** | UR-03, FR-22, FR-57, NFR-17 |

---

### 2. Precondiciones

- PRE-1. El administrador ha iniciado sesión.

---

### 3. Flujo principal

1. **Actor:** abre el catálogo.
2. **Actor:** crea un concepto con su descripción, precio orientativo e impuesto por defecto.
3. **Sistema:** valida los datos y guarda el concepto.
4. **Sistema:** lo pone a disposición al redactar facturas puntuales y configurar suscripciones.

---

### 4. Flujos alternativos

#### FA-1 — Gestionar categorías

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el administrador quiere clasificar facturas por categorías personalizadas.

1. **Actor:** crea, renombra o deshabilita una categoría.
2. **Sistema:** guarda el cambio sin alterar el nombre de la categoría en las facturas ya emitidas.

**Continuación:** el caso de uso termina.

#### FA-2 — Desactivar un concepto

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el concepto deja de usarse.

1. **Actor:** desactiva el concepto.
2. **Sistema:** deja de ofrecerlo, sin afectar a facturas anteriores.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Concepto duplicado

**Se produce en:** paso 3 del flujo principal.  
**Condición:** ya existe un concepto con la misma descripción.

1. **Sistema:** avisa del duplicado.

**Resultado:** el actor decide editar el existente o guardar el nuevo.

---

### 6. Postcondiciones

- POST-1. El catálogo y las categorías quedan actualizados.
- POST-2. Las facturas históricas conservan el nombre original de la categoría (NFR-17).

---

## CU-31 — Gestionar presupuestos

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-31 |
| **Nombre** | Gestionar presupuestos |
| **Objetivo** | Emitir presupuestos, registrar su aceptación o rechazo y convertirlos en factura puntual. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-86, RB-34 |

---

### 2. Precondiciones

- PRE-1. El cliente existe y está asignado al usuario.

---

### 3. Flujo principal

1. **Actor:** crea un presupuesto para un cliente con sus líneas e importes.
2. **Sistema:** guarda el presupuesto como documento independiente de las facturas.
3. **Actor:** registra que el cliente lo ha aceptado y adjunta la evidencia (CU-13).
4. **Actor:** elige convertirlo en factura puntual.
5. **Sistema:** crea un borrador de factura (CU-20) con su propia numeración y serie, conservando el vínculo con el presupuesto.
6. **Sistema:** mantiene el presupuesto original inalterado en el archivo histórico.

---

### 4. Flujos alternativos

#### FA-1 — Presupuesto rechazado

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el cliente rechaza el presupuesto.

1. **Actor:** registra el rechazo y la evidencia.
2. **Sistema:** marca el presupuesto como rechazado y no permite convertirlo.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Conversión sin aceptación

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el presupuesto no está aceptado.

1. **Sistema:** impide la conversión e indica el motivo.

**Resultado:** el caso de uso termina.

---

### 6. Postcondiciones

- POST-1. El presupuesto queda registrado como aceptado o rechazado.
- POST-2. Si se convirtió, existe una factura nueva vinculada al presupuesto, que no se modifica.

---

## CU-32 — Importar facturas históricas

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-32 |
| **Nombre** | Importar facturas históricas |
| **Objetivo** | Incorporar facturas anteriores al sistema sin alterar la numeración activa ni notificar al cliente. |
| **Actores participantes** | Administrador (principal). |
| **Requisitos relacionados** | UR-03, FR-71, FR-81, NFR-43, RB-26 |

---

### 2. Precondiciones

- PRE-1. El administrador dispone de las facturas y sus documentos originales.
- PRE-2. Los clientes asociados existen en el sistema.

---

### 3. Flujo principal

1. **Actor:** inicia la importación de facturas históricas y aporta los datos y los documentos originales.
2. **Sistema:** valida cada registro y muestra una previsualización con los errores.
3. **Sistema:** muestra el alcance de la importación y pide confirmación explícita.
4. **Actor:** confirma.
5. **Sistema:** importa las facturas marcándolas como Migradas y conserva el documento original.
6. **Sistema:** muestra un resumen de las importaciones correctas y fallidas.

---

### 4. Flujos alternativos

#### FA-1 — Corregir antes de importar

**Se produce en:** paso 3 del flujo principal.  
**Condición:** hay errores en la previsualización.

1. **Actor:** corrige los datos o excluye las filas con error.

**Continuación:** el caso de uso continúa en el paso 2 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Cliente inexistente o factura duplicada

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el cliente no existe o el número de factura ya está registrado.

1. **Sistema:** rechaza solo ese registro e indica el motivo.

**Resultado:** el resto de registros válidos puede importarse.

---

### 6. Postcondiciones

- POST-1. Las facturas importadas quedan como Migradas con su documento original.
- POST-2. No se ha consumido numeración de las series activas ni se ha enviado ninguna notificación o cobro al cliente.
- POST-3. El lote queda auditado.

---

## CU-33 — Enviar recordatorios de pago

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-33 |
| **Nombre** | Enviar recordatorios de pago |
| **Objetivo** | Recordar automáticamente los pagos pendientes y perseguir los vencidos hasta que se cobren. |
| **Actores participantes** | Planificador del sistema (principal); Servicio de mensajería (secundario). |
| **Requisitos relacionados** | UR-01, FR-10, FR-60, NFR-05, RB-02, RB-03, RB-20, RB-21 |

---

### 2. Precondiciones

- PRE-1. Existen facturas Emitidas con cobro pendiente.
- PRE-2. Hay configurados el plazo de vencimiento y la cadencia de recordatorios (CU-46).

---

### 3. Flujo principal

1. **Planificador del sistema:** evalúa a diario las facturas pendientes.
2. **Sistema:** determina el vencimiento de cada factura aplicando el plazo pactado en la ficha del cliente o, en su defecto, el plazo por defecto.
3. **Sistema:** decide si toca enviar un recordatorio: el día de la generación, tres días antes del vencimiento, un día antes, o cada dos días tras el vencimiento.
4. **Sistema:** compone el mensaje con la plantilla y el idioma del contacto.
5. **Servicio de mensajería:** envía el correo al contacto de facturación.
6. **Sistema:** registra el envío y evita duplicar avisos.
7. **Sistema:** si la factura ha vencido, la marca como Vencida y notifica al responsable (CU-39).

---

### 4. Flujos alternativos

#### FA-1 — Seguimiento pausado

**Se produce en:** paso 3 del flujo principal.  
**Condición:** la factura está En disputa o con Seguimiento pausado (CU-34).

1. **Sistema:** no envía ningún aviso, pero mantiene visible internamente que la factura sigue pendiente.

**Continuación:** el caso de uso termina para esa factura.

#### FA-2 — Envío en día no laborable

**Se produce en:** paso 5 del flujo principal.  
**Condición:** la fecha programada coincide con un fin de semana o festivo del calendario laboral.

1. **Sistema:** pospone el envío al primer día laborable siguiente.

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

#### FA-3 — Cobro detectado

**Se produce en:** paso 3 del flujo principal.  
**Condición:** la factura ya ha sido cobrada (CU-35).

1. **Sistema:** detiene los avisos de esa factura.

**Continuación:** el caso de uso termina para esa factura.

---

### 5. Flujos de excepción

#### FE-1 — Fallo en el envío

**Se produce en:** paso 5 del flujo principal.  
**Condición:** el servicio devuelve un rebote o un error.

1. **Sistema:** registra el rebote por destinatario, abre una incidencia al responsable y pausa los recordatorios. Aplica una vez el aviso complementario por WhatsApp previsto en CU-23/FA-1 si se cumplen sus condiciones, sin iniciar una nueva cadena de reintentos (CU-24).

**Resultado:** el recordatorio se reprograma cuando se corrija el contacto.

---

### 6. Postcondiciones

- POST-1. Los recordatorios enviados quedan registrados y el siguiente queda programado, o el flujo está detenido.
- POST-2. Ninguna factura recibe avisos duplicados.

---

## CU-34 — Pausar recordatorios de una factura

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-34 |
| **Nombre** | Pausar recordatorios de una factura |
| **Objetivo** | Suspender los avisos automáticos de una factura concreta (por disputa o seguimiento pausado) sin perderla de vista. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-27, FR-61, RB-02 |

---

### 2. Precondiciones

- PRE-1. La factura tiene el cobro pendiente o está Vencida.
- PRE-2. El usuario tiene el permiso explícito para pausar alertas (RB-02).

---

### 3. Flujo principal

1. **Actor:** abre la factura y elige pausar los recordatorios.
2. **Actor:** selecciona el estado (En disputa o Seguimiento pausado), indica el motivo y la fecha de revisión.
3. **Sistema:** detiene los recordatorios automáticos de esa factura.
4. **Sistema:** mantiene la factura como saldo pendiente, visible en la pantalla de trabajo diario.
5. **Sistema:** al llegar la fecha de revisión, avisa al responsable (CU-39).
6. **Actor:** reanuda el seguimiento.
7. **Sistema:** retoma los recordatorios según la cadencia configurada.

---

### 4. Flujos alternativos

#### FA-1 — Prorrogar la pausa

**Se produce en:** paso 6 del flujo principal.  
**Condición:** la disputa continúa.

1. **Actor:** indica una nueva fecha de revisión.

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

#### FA-2 — Pausa originada desde una incidencia

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el usuario indicó la pausa al abrir una incidencia (CU-40).

1. **Sistema:** aplica la pausa con el motivo de la incidencia.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Usuario sin permiso

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el usuario no tiene el permiso explícito.

1. **Sistema:** deniega la pausa.

**Resultado:** el usuario puede pedirla a un administrador.

#### FE-2 — Factura ya pagada

**Se produce en:** paso 1 del flujo principal.  
**Condición:** la factura ya está Pagada.

1. **Sistema:** indica que la acción no procede.

**Resultado:** el caso de uso termina.

---

### 6. Postcondiciones

- POST-1. Los recordatorios de la factura quedan pausados o reanudados.
- POST-2. El saldo pendiente no se altera y el motivo queda registrado.

---

## CU-35 — Registrar cobros recibidos

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-35 |
| **Nombre** | Registrar cobros recibidos |
| **Objetivo** | Detectar los pagos y asociarlos a las facturas que saldan, sin contabilizar dos veces el mismo. |
| **Actores participantes** | Pasarela de cobros (principal). |
| **Requisitos relacionados** | UR-01, FR-63, FR-64, NFR-31, NFR-50, RB-22, RB-23, RB-24, A-14 |

---

### 2. Precondiciones

- PRE-1. El conector de cobros está configurado.
- PRE-2. Existen facturas con cobro pendiente.

---

### 3. Flujo principal

1. **Pasarela de cobros:** envía un evento de cobro.
2. **Sistema:** transforma el evento al esquema unificado de movimientos, almacenando la marca temporal en UTC.
3. **Sistema:** comprueba que el evento no se ha procesado antes.
4. **Sistema:** busca la factura por coincidencia clara de referencia, importe, divisa y fecha.
5. **Sistema:** concilia el cobro con la factura, la marca como Pagada y detiene sus recordatorios.
6. **Sistema:** notifica al responsable (CU-39) y guarda el justificante que respalda el cambio de estado.

---

### 4. Flujos alternativos

#### FA-1 — Evento duplicado

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el evento ya fue procesado.

1. **Sistema:** lo ignora y deja constancia.

**Continuación:** el caso de uso termina.

#### FA-2 — Pago parcial o sobrepago

**Se produce en:** paso 5 del flujo principal.  
**Condición:** el importe es inferior o superior al de la factura.

1. **Sistema:** registra el importe abonado como cobro parcial y mantiene el saldo pendiente o la diferencia.
2. **Sistema:** no marca la factura como Pagada y abre una incidencia por la diferencia.

**Continuación:** el caso de uso termina; la diferencia se resuelve en CU-36.

---

### 5. Flujos de excepción

#### FE-1 — Coincidencia ambigua

**Se produce en:** paso 4 del flujo principal.  
**Condición:** varios candidatos coinciden en importe o los datos son ambiguos.

1. **Sistema:** retiene el pago en la bandeja de conciliación manual y conserva el estado de las facturas candidatas.
2. **Sistema:** genera una alerta interna (CU-39) enlazada al movimiento de CU-36. Si hay un responsable único, la envía a su bandeja; si los candidatos pertenecen a varias carteras o no hay responsable único, la envía a la bandeja de administración, accesible solo a roles administrativos autorizados. El cobro sigue pendiente de conciliación manual y se auditan el acceso y la asignación.

**Resultado:** el cobro queda pendiente de conciliación (CU-36).

#### FE-2 — Conector no disponible

**Se produce en:** paso 1 del flujo principal.  
**Condición:** falla la integración.

1. **Sistema:** reintenta y registra el error técnico para el panel de salud (CU-50).

**Resultado:** los cobros se procesarán cuando se recupere la conexión.

---

### 6. Postcondiciones

- POST-1. El cobro queda registrado y conciliado, o retenido para conciliación manual.
- POST-2. Una factura solo figura como Pagada si hay un cobro que lo justifica (RB-22).

---

## CU-36 — Conciliar cobro manualmente

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-36 |
| **Nombre** | Conciliar cobro manualmente |
| **Objetivo** | Resolver los cobros que la detección automática no pudo asociar, o corregir el estado de cobro de una factura. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-11, FR-63, FR-64, NFR-31, NFR-39, RB-22, RB-23 |

---

### 2. Precondiciones

- PRE-1. Existe un cobro pendiente de conciliar, o una conciliación que corregir.

---

### 3. Flujo principal

1. **Actor:** abre los cobros pendientes desde la pantalla de trabajo diario.
2. **Sistema:** lista los cobros retenidos y sugiere facturas candidatas.
3. **Actor:** selecciona el cobro y la factura que corresponde.
4. **Sistema:** muestra la diferencia de importe, si la hay.
5. **Actor:** confirma la conciliación con un comentario.
6. **Sistema:** asocia el cobro a la factura y registra quién lo hizo, cuándo y por qué. Si el saldo queda saldado, detiene sus recordatorios. Al resolver la discrepancia, marca atendida la alerta vinculada al movimiento.

---

### 4. Flujos alternativos

#### FA-1 — Revertir una conciliación

**Se produce en:** paso 1 del flujo principal.  
**Condición:** una conciliación previa fue incorrecta.

1. **Actor:** selecciona la conciliación y elige revertirla indicando el motivo.
2. **Sistema:** desvincula el cobro sin eliminar el registro histórico y recalcula el saldo de la factura.

**Continuación:** el caso de uso termina.

#### FA-2 — Pago parcial

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el cobro es inferior al importe de la factura.

1. **Sistema:** registra el cobro parcial y mantiene la diferencia pendiente.

**Continuación:** el caso de uso continúa en el paso 6 del flujo principal sin marcar la factura como Pagada.

#### FA-3 — Corrección manual del estado de cobro

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el pago llegó por una vía no integrada.

1. **Actor:** actualiza el estado y adjunta el justificante.

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Factura ya conciliada

**Se produce en:** paso 3 del flujo principal.  
**Condición:** la factura seleccionada ya está saldada por otro cobro.

1. **Sistema:** avisa del conflicto y no permite duplicar la conciliación.

**Resultado:** el actor elige otra factura o cancela.

---

### 6. Postcondiciones

- POST-1. La conciliación queda registrada o revertida, siempre con usuario, fecha y motivo.
- POST-2. La factura solo está Pagada si hay un cobro verificado.

---

## CU-37 — Declarar deuda incobrable

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-37 |
| **Nombre** | Declarar deuda incobrable |
| **Objetivo** | Declarar incobrable una factura vencida mediante un flujo restringido, justificado y auditado. |
| **Actores participantes** | Administrador (principal); Superadministrador por herencia. |
| **Requisitos relacionados** | UR-03, FR-62, RB-22, Q-07 |

---

### 2. Precondiciones

- PRE-1. La factura está Vencida y sin cobrar.

---

### 3. Flujo principal

1. **Actor:** abre la factura vencida y elige declararla incobrable, indicando el motivo.
2. **Sistema:** exige aprobación (CU-26) y espera su resolución (CU-27).
3. **Sistema:** tras la aprobación, marca la factura como Incobrable.
4. **Sistema:** detiene sus recordatorios.
5. **Sistema:** indica que contablemente puede requerirse otra actuación, como una rectificativa (CU-28).

---

### 4. Flujos alternativos

#### FA-1 — Solicitud rechazada

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el aprobador rechaza la solicitud.

1. **Sistema:** mantiene la factura como Vencida y conserva su seguimiento.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Factura ya pagada

**Se produce en:** paso 1 del flujo principal.  
**Condición:** la factura ya está Pagada.

1. **Sistema:** indica que la acción no procede.

**Resultado:** el caso de uso termina.

---

### 6. Postcondiciones

- POST-1. La factura figura como Incobrable, no como Pagada.
- POST-2. La decisión queda auditada con el motivo y el aprobador.

---

## CU-38 — Consultar pantalla de trabajo diario

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-38 |
| **Nombre** | Consultar pantalla de trabajo diario |
| **Objetivo** | Ver en un solo lugar lo que hay que atender hoy y acceder directamente a su resolución. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-66, NFR-01, NFR-41, NFR-48 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión.

---

### 3. Flujo principal

1. **Sistema:** tras iniciar sesión, muestra la pantalla de trabajo diario.
2. **Sistema:** agrupa alertas operativas, vencimientos próximos, impagos, conciliaciones pendientes, fallos de entrega, aprobaciones y revisiones, limitados a los clientes del usuario.
3. **Actor:** selecciona un elemento.
4. **Sistema:** lo abre en el punto exacto de resolución con el mínimo de pasos.

---

### 4. Flujos alternativos

#### FA-1 — Usar la pantalla desde móvil

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el usuario accede desde un móvil.

1. **Actor:** aprueba, consulta o marca incidencias desde una pantalla adaptada.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — No hay pendientes

**Se produce en:** paso 2 del flujo principal.  
**Condición:** no hay elementos que atender.

1. **Sistema:** lo indica.

**Resultado:** el caso de uso termina.

---

### 6. Postcondiciones

- POST-1. No se modifica ningún dato por la mera consulta.

---

## CU-39 — Gestionar notificaciones internas

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-39 |
| **Nombre** | Gestionar notificaciones internas |
| **Objetivo** | Que los eventos relevantes lleguen a la persona correcta y puedan atenderse y resolverse. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-27, FR-65, NFR-40, RB-25 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión.

---

### 3. Flujo principal

1. **Sistema:** ante un evento (pago recibido, cobro retenido para revisión manual, factura vencida, rebote, aprobación, revisión anual o mención), notifica al responsable del cliente.
2. **Actor:** abre su bandeja de notificaciones.
3. **Sistema:** muestra las notificaciones filtradas por tipo, prioridad y estado.
4. **Actor:** marca como Leídas las informativas y como Atendidas o Resueltas las que requieren acción.
5. **Sistema:** actualiza su estado.

---

### 4. Flujos alternativos

#### FA-1 — Configurar preferencias

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el usuario quiere cambiar cómo recibe las alertas.

1. **Actor:** elige, por tipo de evento, recibir la alerta en tiempo real o en un resumen diario.
2. **Sistema:** guarda sus preferencias.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Notificación sin acción registrada

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el usuario intenta dejar como leída una alerta operativa que requiere resolución.

1. **Sistema:** mantiene la alerta abierta hasta que se marque como Atendida o Resuelta.

**Resultado:** la alerta sigue en la bandeja.

---

### 6. Postcondiciones

- POST-1. Las notificaciones quedan con su estado y prioridad.
- POST-2. Las informativas se completan al marcarse Leídas y las operativas al resolverse (RB-25).

---

## CU-40 — Gestionar incidencias de facturación

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-40 |
| **Nombre** | Gestionar incidencias de facturación |
| **Objetivo** | Hacer el seguimiento interno de un problema administrativo asociado a un cliente o a una factura. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, FR-83, RB-20 |

---

### 2. Precondiciones

- PRE-1. El cliente está asignado al usuario.

---

### 3. Flujo principal

1. **Actor:** abre una incidencia asociada a un cliente y, opcionalmente, a una factura.
2. **Actor:** indica el tipo, la prioridad y el responsable.
3. **Sistema:** registra la incidencia.
4. **Actor:** añade comentarios y adjuntos (CU-13) y actualiza su estado.
5. **Actor:** cierra la incidencia indicando la resolución.
6. **Sistema:** guarda la resolución y levanta las pausas asociadas, si las hay.

---

### 4. Flujos alternativos

#### FA-1 — Pausar recordatorios

**Se produce en:** paso 2 del flujo principal.  
**Condición:** la incidencia afecta al cobro de una factura.

1. **Actor:** indica que la incidencia pausa los recordatorios.
2. **Sistema:** aplica la pausa (CU-34) con la fecha de revisión.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

#### FA-2 — Incidencia automática

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el sistema detecta un rebote o una inconsistencia de recurrencia.

1. **Sistema:** abre la incidencia por sí mismo y la asigna al responsable.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Cierre sin resolución

**Se produce en:** paso 5 del flujo principal.  
**Condición:** se intenta cerrar sin indicar una resolución.

1. **Sistema:** no permite el cierre.

**Resultado:** la incidencia permanece abierta.

---

### 6. Postcondiciones

- POST-1. La incidencia queda registrada con su historial y su resolución.
- POST-2. Las pausas asociadas quedan levantadas al cerrarla.

---

## CU-41 — Consultar dashboard financiero

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-41 |
| **Nombre** | Consultar dashboard financiero |
| **Objetivo** | Ver lo facturado, cobrado y pendiente en un periodo, con su progreso respecto a los objetivos, y llegar al detalle de cada cifra. |
| **Actores participantes** | Administrador (principal); Superadministrador por herencia. |
| **Requisitos relacionados** | UR-03, UR-04, FR-13, FR-25, FR-30, FR-67, FR-88, NFR-21, NFR-46, A-04, A-15 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión con rol Administrador o superior.
- PRE-2. Existen facturas y, para convertir divisas, una tabla de cambios registrada.

---

### 3. Flujo principal

1. **Actor:** abre el dashboard financiero.
2. **Sistema:** muestra las métricas consolidadas de facturado, cobrado y pendiente.
3. **Actor:** selecciona el periodo de visualización (semana, mes o año).
4. **Sistema:** recalcula las cifras, convierte los importes a la moneda base de reporting con la tabla de cambios y muestra el progreso respecto a los objetivos vigentes (CU-42).
5. **Actor:** selecciona una cifra agregada.
6. **Sistema:** abre el listado detallado de los registros que componen ese importe.

---

### 4. Flujos alternativos

#### FA-1 — Filtrar por criterios adicionales

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el actor quiere acotar las cifras (cliente, serie, categoría).

1. **Actor:** aplica los filtros.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

#### FA-2 — Exportar lo visualizado

**Se produce en:** paso 6 del flujo principal.  
**Condición:** el actor necesita el detalle fuera del sistema.

1. **Actor:** solicita exportar el listado.

**Continuación:** se ejecuta CU-43.

---

### 5. Flujos de excepción

#### FE-1 — Sin tipo de cambio para una fecha

**Se produce en:** paso 4 del flujo principal.  
**Condición:** falta el tipo de cambio de la divisa en la fecha de la factura.

1. **Sistema:** indica qué importes no se han podido convertir y los excluye del total convertido.

**Resultado:** el dashboard se muestra sin esos importes convertidos, con el aviso.

---

### 6. Postcondiciones

- POST-1. No se modifica ningún dato; la conversión solo afecta a la visualización.
- POST-2. El importe y la divisa originales de las facturas no se alteran (NFR-21).

---

## CU-42 — Gestionar objetivos de facturación y cobro

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-42 |
| **Nombre** | Gestionar objetivos de facturación y cobro |
| **Objetivo** | Definir los objetivos mensuales o anuales con los que se mide el progreso en el dashboard. |
| **Actores participantes** | Administrador (principal); Superadministrador por herencia. |
| **Requisitos relacionados** | UR-03, UR-04, FR-24, FR-25, FR-31, NFR-18, A-03 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión con rol Administrador o superior.

---

### 3. Flujo principal

1. **Actor:** abre la gestión de objetivos.
2. **Actor:** crea un objetivo indicando tipo (facturación o cobro), periodo (mensual o anual) e importe.
3. **Sistema:** valida los datos y guarda el objetivo con fecha, usuario y valor inicial.
4. **Sistema:** lo incorpora al indicador de progreso del dashboard (CU-41).

---

### 4. Flujos alternativos

#### FA-1 — Modificar un objetivo

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el actor edita un objetivo existente.

1. **Actor:** cambia el importe o el periodo.
2. **Sistema:** conserva el valor anterior en el historial de cambios.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

#### FA-2 — Consultar el historial de un objetivo

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el actor quiere ver cómo ha evolucionado.

1. **Sistema:** lista los cambios con usuario y fecha.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Periodos solapados

**Se produce en:** paso 3 del flujo principal.  
**Condición:** ya existe un objetivo del mismo tipo y periodo.

1. **Sistema:** rechaza el alta y propone modificar el existente.

**Resultado:** no se crea el objetivo duplicado.

---

### 6. Postcondiciones

- POST-1. Los objetivos vigentes y su historial quedan guardados.
- POST-2. Los objetivos no afectan a la emisión de facturas (A-03, NFR-18).

---

## CU-43 — Generar y exportar informes

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-43 |
| **Nombre** | Generar y exportar informes |
| **Objetivo** | Obtener informes filtrables en CSV o PDF respetando los permisos del usuario. |
| **Actores participantes** | Personal operativo (Lector) (principal). |
| **Requisitos relacionados** | UR-02, UR-03, UR-04, FR-35, FR-68, FR-77, NFR-14, NFR-15, NFR-25, NFR-26, NFR-42 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión.

---

### 3. Flujo principal

1. **Actor:** elige un informe y define los filtros.
2. **Actor:** selecciona el formato (CSV o PDF) y solicita la generación.
3. **Sistema:** limita los datos a los clientes y registros a los que el usuario tiene acceso.
4. **Sistema:** procesa el informe en segundo plano con un indicador de estado (Pendiente, Procesando, Completado).
5. **Sistema:** deja el archivo disponible para su descarga con acceso autenticado.
6. **Actor:** descarga el informe.
7. **Sistema:** registra la exportación (usuario, fecha y hora, filtros y nombre del archivo).

---

### 4. Flujos alternativos

#### FA-1 — Guardar los filtros

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el actor usará los mismos filtros con frecuencia.

1. **Actor:** guarda la vista con un nombre.

**Continuación:** el caso de uso continúa en el paso 2 del flujo principal.

#### FA-2 — Cerrar la sesión mientras se procesa

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el actor abandona la pantalla.

1. **Sistema:** mantiene la tarea y su estado al volver a abrir la sesión.

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Completado con errores

**Se produce en:** paso 4 del flujo principal.  
**Condición:** alguna parte del informe falla.

1. **Sistema:** marca la tarea como Completado con errores e indica qué parte falló.

**Resultado:** el actor puede reintentar con filtros más acotados.

---

### 6. Postcondiciones

- POST-1. La exportación queda auditada.
- POST-2. Los archivos temporales se eliminan pasado el periodo configurado, sin afectar a los documentos legales.

---

## CU-44 — Cerrar y reabrir periodo

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-44 |
| **Nombre** | Cerrar y reabrir periodo |
| **Objetivo** | Bloquear las modificaciones económicas de un periodo cerrado y reabrirlo solo con autorización justificada. |
| **Actores participantes** | Administrador (principal, cierra el periodo); Superadministrador (autoriza la reapertura). |
| **Requisitos relacionados** | UR-03, UR-04, FR-36, FR-42, FR-81, RB-08, RB-33 |

---

### 2. Precondiciones

- PRE-1. El periodo (mes o trimestre) ha terminado.

---

### 3. Flujo principal

1. **Actor:** elige el periodo que quiere cerrar.
2. **Sistema:** muestra el alcance del cierre y las incidencias pendientes del periodo.
3. **Actor:** confirma el cierre de forma explícita.
4. **Sistema:** bloquea altas, modificaciones y anulaciones de los elementos económicos del periodo.
5. **Sistema:** registra el cierre en la auditoría.

---

### 4. Flujos alternativos

#### FA-1 — Reabrir un periodo

**Se produce en:** paso 1 del flujo principal.  
**Condición:** hay que corregir un periodo cerrado.

1. **Actor:** solicita la reapertura e indica el motivo.
2. **Sistema:** exige la autorización del Superadministrador (RB-08); si el actor lo es, continúa directamente.
3. **Sistema:** reabre el periodo y registra en la auditoría quién lo hizo y por qué.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Operaciones en curso

**Se produce en:** paso 3 del flujo principal.  
**Condición:** hay emisiones o tareas del periodo aún en proceso.

1. **Sistema:** advierte de ello y no permite cerrar hasta que terminen.

**Resultado:** el periodo permanece abierto.

---

### 6. Postcondiciones

- POST-1. El periodo queda cerrado o reabierto, con su registro de auditoría.
- POST-2. Las correcciones de periodos cerrados no generan cobros retroactivos automáticos (RB-33).

---

## CU-45 — Generar paquete para la gestoría

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-45 |
| **Nombre** | Generar paquete para la gestoría |
| **Objetivo** | Exportar mensual o trimestralmente los datos que necesita la gestoría, que no es usuaria del sistema. |
| **Actores participantes** | Administrador (principal); Gestoría (secundario, receptor del paquete). |
| **Requisitos relacionados** | UR-03, UR-04, FR-35, FR-37, NFR-25, A-06 |

---

### 2. Precondiciones

- PRE-1. El periodo a exportar tiene facturas emitidas.

---

### 3. Flujo principal

1. **Actor:** elige el periodo (mensual o trimestral) del paquete.
2. **Sistema:** genera el paquete en segundo plano con un indicador de estado.
3. **Sistema:** registra su versión y la fecha de generación.
4. **Actor:** descarga el paquete.
5. **Gestoría:** recibe el paquete por el cauce que acuerde con Turbine, fuera del sistema.
6. **Sistema:** registra la exportación en la auditoría.

---

### 4. Flujos alternativos

#### FA-1 — Regenerar el paquete

**Se produce en:** paso 1 del flujo principal.  
**Condición:** ya existe un paquete del periodo y han cambiado los datos.

1. **Sistema:** genera una nueva versión sin sobrescribir la anterior.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Periodo sin datos

**Se produce en:** paso 2 del flujo principal.  
**Condición:** no hay facturas en el periodo.

1. **Sistema:** lo indica y no genera paquete vacío.

**Resultado:** el caso de uso termina.

---

### 6. Postcondiciones

- POST-1. Existe un paquete versionado y fechado del periodo.
- POST-2. La gestoría no tiene acceso directo al sistema (A-06).

---

## CU-46 — Configurar parámetros del sistema y datos del emisor

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-46 |
| **Nombre** | Configurar parámetros del sistema y datos del emisor |
| **Objetivo** | Mantener la configuración global (plazos, umbrales) y los datos fiscales de la empresa emisora. |
| **Actores participantes** | Superadministrador (principal). |
| **Requisitos relacionados** | UR-04, FR-14, FR-21, FR-60, FR-81, NFR-12, NFR-16, RB-30, A-02 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión como Superadministrador.

---

### 3. Flujo principal

1. **Actor:** abre la configuración del sistema.
2. **Actor:** modifica un parámetro global (plazo de pago, cadencia de recordatorios, umbral de aprobación) o los datos fiscales y corporativos del emisor.
3. **Sistema:** muestra el alcance del cambio y solicita confirmación.
4. **Actor:** confirma.
5. **Sistema:** guarda el cambio, que solo se aplica a operaciones futuras, y lo registra en la auditoría.

---

### 4. Flujos alternativos

#### FA-1 — Valores de otra empresa emisora

**Se produce en:** paso 2 del flujo principal.  
**Condición:** se prepara una futura segunda empresa emisora.

1. **Actor:** guarda los datos de la nueva emisora sin activarla.

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Valor no válido

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el valor es incoherente (plazo negativo, identificador fiscal vacío).

1. **Sistema:** rechaza el cambio y explica el motivo en lenguaje de negocio.

**Resultado:** la configuración anterior se mantiene.

---

### 6. Postcondiciones

- POST-1. La configuración queda guardada con historial de cambios.
- POST-2. Las facturas ya emitidas y los compromisos vigentes no cambian (RB-30).

---

## CU-47 — Configurar alertas y calendario laboral

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-47 |
| **Nombre** | Configurar alertas y calendario laboral |
| **Objetivo** | Definir las reglas de alerta corporativas y los días no laborables que condicionan los envíos. |
| **Actores participantes** | Administrador (principal); Superadministrador por herencia. |
| **Requisitos relacionados** | UR-03, UR-04, FR-26, FR-28, RB-02, RB-03, NFR-19, NFR-20, A-13 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión con rol Administrador o superior.

---

### 3. Flujo principal

1. **Actor:** abre la configuración de alertas.
2. **Actor:** elige una condición entre las predefinidas (por ejemplo, desviación porcentual del importe respecto a la media del cliente) y fija sus parámetros.
3. **Sistema:** valida y guarda la regla.
4. **Actor:** abre el calendario laboral y marca fines de semana y festivos.
5. **Sistema:** guarda el calendario, que se aplica a las fechas de notificación (CU-33).

---

### 4. Flujos alternativos

#### FA-1 — Previsualizar la regla

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el actor quiere comprobar el efecto antes de activarla.

1. **Sistema:** muestra qué facturas habrían disparado la alerta.

**Continuación:** el caso de uso continúa en el paso 3 del flujo principal.

#### FA-2 — Desactivar una regla

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el actor desactiva una regla existente.

1. **Sistema:** la desactiva y registra el cambio.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Usuario sin rol administrativo

**Se produce en:** paso 1 del flujo principal.  
**Condición:** un usuario Lector intenta modificar reglas globales.

1. **Sistema:** deniega la acción (RB-02).

**Resultado:** las reglas permanecen sin cambios.

---

### 6. Postcondiciones

- POST-1. Las reglas y el calendario quedan guardados.
- POST-2. Las reglas son un conjunto cerrado de condiciones parametrizables (NFR-19).

---

## CU-48 — Gestionar plantillas de notificación

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-48 |
| **Nombre** | Gestionar plantillas de notificación |
| **Objetivo** | Editar los textos de las comunicaciones con variables, probarlos y versionarlos antes de activarlos. |
| **Actores participantes** | Administrador (principal); Superadministrador por herencia; Servicio de mensajería (secundario). |
| **Requisitos relacionados** | UR-01, UR-02, UR-03, FR-79, FR-80, NFR-38, RB-09, RB-32 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión con rol Administrador o superior.

---

### 3. Flujo principal

1. **Actor:** elige una plantilla, o crea una nueva, e indica su idioma.
2. **Actor:** edita el texto usando variables parametrizables.
3. **Sistema:** valida que todas las variables existan en la previsualización.
4. **Actor:** envía una prueba a una dirección interna.
5. **Servicio de mensajería:** entrega el correo de prueba.
6. **Actor:** activa la plantilla.
7. **Sistema:** guarda una nueva versión y conserva el historial.

---

### 4. Flujos alternativos

#### FA-1 — Restaurar una versión anterior

**Se produce en:** paso 1 del flujo principal.  
**Condición:** una versión nueva no funciona como se esperaba.

1. **Actor:** selecciona una versión anterior y la reactiva.

**Continuación:** el caso de uso continúa en el paso 7 del flujo principal.

#### FA-2 — Plantilla en varios idiomas

**Se produce en:** paso 1 del flujo principal.  
**Condición:** el cliente o contacto tiene otro idioma.

1. **Actor:** crea la variante en ese idioma.

**Continuación:** el caso de uso continúa en el paso 2 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Variable no reconocida

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el texto usa una variable que no existe.

1. **Sistema:** impide activar la plantilla y señala la variable.

**Resultado:** el actor la corrige.

---

### 6. Postcondiciones

- POST-1. La plantilla queda versionada y solo se activa tras validarla.
- POST-2. Los comentarios internos nunca se incluyen en las comunicaciones (RB-32).

---

## CU-49 — Consultar auditoría

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-49 |
| **Nombre** | Consultar auditoría |
| **Objetivo** | Revisar el registro inmutable de las acciones sensibles realizadas en el sistema. |
| **Actores participantes** | Superadministrador (principal). |
| **Requisitos relacionados** | UR-04, FR-75, NFR-23, NFR-31, NFR-39, RB-27, RB-28 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión como Superadministrador.

---

### 3. Flujo principal

1. **Actor:** abre la auditoría.
2. **Actor:** filtra por usuario, acción, entidad o rango de fechas.
3. **Sistema:** muestra los registros con usuario, fecha y hora, acción, motivo y estado anterior y posterior.
4. **Actor:** abre un registro para ver su detalle.

---

### 4. Flujos alternativos

#### FA-1 — Seguir la trazabilidad de una entidad

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el actor parte de una factura, un cliente o una conciliación.

1. **Sistema:** muestra la cronología completa de esa entidad, incluyendo reasignaciones de aprobación y reversiones de conciliación.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Intento de modificar un registro

**Se produce en:** paso 4 del flujo principal.  
**Condición:** el actor intenta editar o borrar un registro.

1. **Sistema:** no ofrece la opción; la auditoría es de solo lectura, incluso para el Superadministrador.

**Resultado:** los registros permanecen inalterados.

---

### 6. Postcondiciones

- POST-1. No se modifica ningún registro; la consulta no altera la auditoría.
- POST-2. Los registros de usuarios inactivos se conservan (RB-27).

---

## CU-50 — Supervisar salud del sistema y ejecuciones

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-50 |
| **Nombre** | Supervisar salud del sistema y ejecuciones |
| **Objetivo** | Comprobar que las tareas automáticas, los envíos y los conectores funcionan y detectar fallos a tiempo. |
| **Actores participantes** | Superadministrador (principal). |
| **Requisitos relacionados** | UR-03, UR-04, FR-38, FR-43, FR-78, FR-91, NFR-29, NFR-32, NFR-47, A-17 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión como Superadministrador.

---

### 3. Flujo principal

1. **Actor:** abre el panel de salud.
2. **Sistema:** muestra el estado de las ejecuciones automáticas, las colas de envíos pendientes, los errores de conectores y la última copia de seguridad.
3. **Actor:** abre el registro diario de ejecuciones.
4. **Sistema:** lista las ejecuciones exitosas y fallidas con sus motivos.
5. **Actor:** consulta el estado de entrega de las comunicaciones.
6. **Sistema:** muestra el estado real confirmado, sin simular estados no confirmados.

---

### 4. Flujos alternativos

#### FA-1 — Revisar una ejecución con excepciones

**Se produce en:** paso 4 del flujo principal.  
**Condición:** la generación mensual aisló clientes con error.

1. **Actor:** abre las excepciones, que el sistema encamina a la cola de incidencias (CU-40).

**Continuación:** el caso de uso continúa en el paso 5 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Conector degradado

**Se produce en:** paso 2 del flujo principal.  
**Condición:** un conector externo falla.

1. **Sistema:** muestra los envíos como pendientes o fallidos sin interrumpir la creación de documentos válidos.

**Resultado:** los envíos se reintentan cuando el conector se recupere.

---

### 6. Postcondiciones

- POST-1. No se modifica ningún dato por la consulta.
- POST-2. Las métricas de rendimiento y de error quedan disponibles para su análisis.

---

## CU-51 — Gestionar copias de seguridad y restauración

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-51 |
| **Nombre** | Gestionar copias de seguridad y restauración |
| **Objetivo** | Acceder a las copias periódicas de datos y documentos y restaurarlas siguiendo el procedimiento documentado. |
| **Actores participantes** | Superadministrador (principal). |
| **Requisitos relacionados** | UR-04, FR-15, FR-76, FR-81, NFR-27 |

---

### 2. Precondiciones

- PRE-1. El usuario ha iniciado sesión como Superadministrador.
- PRE-2. Existe al menos una copia automática generada.

---

### 3. Flujo principal

1. **Actor:** abre la gestión de copias.
2. **Sistema:** lista las copias con fecha, contenido y estado.
3. **Actor:** selecciona una copia y solicita restaurarla.
4. **Sistema:** muestra el alcance de la restauración y solicita confirmación explícita.
5. **Actor:** confirma.
6. **Sistema:** restaura los datos y documentos según el procedimiento documentado.
7. **Sistema:** resume el resultado y lo registra en la auditoría.

---

### 4. Flujos alternativos

#### FA-1 — Solo consultar o descargar la copia

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el actor solo necesita acceder a la copia.

1. **Actor:** consulta su información o la descarga con acceso autenticado.

**Continuación:** el caso de uso termina.

#### FA-2 — Restaurar en un entorno de pruebas

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el actor quiere validar la copia sin tocar producción.

1. **Actor:** elige el entorno de pruebas como destino.

**Continuación:** el caso de uso continúa en el paso 6 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Copia dañada

**Se produce en:** paso 6 del flujo principal.  
**Condición:** la copia no supera la verificación de integridad.

1. **Sistema:** aborta la restauración sin tocar los datos actuales.

**Resultado:** el actor puede elegir otra copia.

---

### 6. Postcondiciones

- POST-1. Los datos están restaurados o permanecen intactos.
- POST-2. La operación queda auditada.

---

## CU-52 — Consultar deuda de un cliente por API

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-52 |
| **Nombre** | Consultar deuda de un cliente por API |
| **Objetivo** | Que un sistema externo autorizado conozca la deuda pendiente de un cliente sin acceder a la interfaz. |
| **Actores participantes** | Sistema externo (principal). |
| **Requisitos relacionados** | UR-01, UR-03, FR-55, FR-90, NFR-04 |

---

### 2. Precondiciones

- PRE-1. El sistema externo dispone de credenciales válidas.

---

### 3. Flujo principal

1. **Sistema externo:** solicita la deuda de un cliente identificándolo.
2. **Sistema:** autentica la petición y comprueba sus permisos.
3. **Sistema:** calcula el saldo pendiente a partir de las facturas no cobradas.
4. **Sistema:** devuelve el estado de deuda.

---

### 4. Flujos alternativos

#### FA-1 — Cliente con cobros parciales

**Se produce en:** paso 3 del flujo principal.  
**Condición:** hay facturas parcialmente cobradas.

1. **Sistema:** devuelve el saldo pendiente diferenciado del importe abonado.

**Continuación:** el caso de uso continúa en el paso 4 del flujo principal.

---

### 5. Flujos de excepción

#### FE-1 — Credenciales inválidas

**Se produce en:** paso 2 del flujo principal.  
**Condición:** la autenticación falla.

1. **Sistema:** rechaza la petición sin revelar datos.

**Resultado:** no se devuelve información.

#### FE-2 — Cliente no encontrado

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el identificador no corresponde a ningún cliente.

1. **Sistema:** devuelve un error de recurso no encontrado.

**Resultado:** el caso de uso termina.

---

### 6. Postcondiciones

- POST-1. La consulta no modifica ningún dato.
- POST-2. La petición queda registrada.

---

## CU-53 — Recibir solicitud de baja por API

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-53 |
| **Nombre** | Recibir solicitud de baja por API |
| **Objetivo** | Registrar una solicitud de baja procedente de un sistema externo sin saltarse las reglas de negocio. |
| **Actores participantes** | Sistema externo (principal). |
| **Requisitos relacionados** | UR-01, UR-03, FR-12, FR-55, FR-90, RB-06, RB-18, Q-02 |

---

### 2. Precondiciones

- PRE-1. El sistema externo dispone de credenciales válidas.
- PRE-2. El cliente existe y tiene una suscripción activa.

---

### 3. Flujo principal

1. **Sistema externo:** envía la solicitud de baja de un cliente.
2. **Sistema:** autentica la petición y valida los datos.
3. **Sistema:** registra la solicitud y pone al cliente en estado Baja solicitada.
4. **Sistema:** detiene la emisión de nuevas mensualidades desde la fecha efectiva.
5. **Sistema:** mantiene activo el recobro de las facturas emitidas y pendientes.
6. **Sistema:** notifica al responsable del cliente (CU-39).

---

### 4. Flujos alternativos

#### FA-1 — Baja ya solicitada

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el cliente ya está en Baja solicitada.

1. **Sistema:** responde de forma idempotente sin duplicar la solicitud.

**Continuación:** el caso de uso termina.

---

### 5. Flujos de excepción

#### FE-1 — Credenciales inválidas

**Se produce en:** paso 2 del flujo principal.  
**Condición:** la autenticación falla.

1. **Sistema:** rechaza la petición.

**Resultado:** no se registra ninguna baja.

#### FE-2 — Cliente sin suscripción activa

**Se produce en:** paso 3 del flujo principal.  
**Condición:** no hay recurrencia que detener.

1. **Sistema:** devuelve un error explicativo.

**Resultado:** el estado del cliente no cambia.

---

### 6. Postcondiciones

- POST-1. El cliente figura en Baja solicitada y no se generan nuevas mensualidades.
- POST-2. Las deudas pendientes siguen en seguimiento hasta que se completen (CU-17).

---

## CU-54 — Anonimizar datos personales de un cliente

### 1. Identificación

| Campo | Descripción |
|---|---|
| **Identificador** | CU-54 |
| **Nombre** | Anonimizar datos personales de un cliente |
| **Objetivo** | Atender una solicitud de supresión de datos (RGPD) sin alterar los documentos contables ni la auditoría. |
| **Actores participantes** | Administrador (principal); Superadministrador por herencia. |
| **Requisitos relacionados** | UR-03, UR-04, FR-42, FR-75, FR-81, RB-10, RB-28, A-16, Q-08 |

---

### 2. Precondiciones

- PRE-1. Existe una solicitud legal de supresión documentada para el cliente.

---

### 3. Flujo principal

1. **Actor:** abre la ficha del cliente y elige anonimizar sus datos personales, adjuntando la solicitud.
2. **Sistema:** muestra el alcance: qué campos de la ficha operativa se anonimizarán y qué registros contables se conservarán.
3. **Actor:** confirma de forma explícita, al tratarse de una acción irreversible.
4. **Sistema:** anonimiza los identificadores personales, nombre, correo y teléfono operativos comprendidos en la solicitud. Si el contacto representa a otras empresas, delimita los vínculos afectados antes de intervenir. Si hay deuda pendiente, aplica FE-1 y limita el acceso a los datos mínimos justificados de recobro.
5. **Sistema:** conserva las facturas emitidas, los registros contables y los logs de auditoría.
6. **Sistema:** registra quién autorizó la operación, cuándo y qué alcance tuvo, sin copiar los datos suprimidos al nuevo asiento. Conserva intactos el PDF original, importes y datos fiscales de emisión. El plazo de conservación por clase de documento queda pendiente de validación.

---

### 4. Flujos alternativos

#### FA-1 — Cancelar antes de confirmar

**Se produce en:** paso 3 del flujo principal.  
**Condición:** el actor se arrepiente.

1. **Actor:** cancela.

**Continuación:** el caso de uso termina sin cambios.

---

### 5. Flujos de excepción

#### FE-1 — Facturas pendientes de cobro

**Se produce en:** paso 2 del flujo principal.  
**Condición:** el cliente tiene facturas sin cobrar.

1. **Sistema:** advierte de que el seguimiento de cobro seguirá con los datos mínimos necesarios.

**Resultado:** el actor decide si continúa.

#### FE-2 — Sin solicitud documentada

**Se produce en:** paso 1 del flujo principal.  
**Condición:** no se adjunta la solicitud.

1. **Sistema:** no permite continuar.

**Resultado:** el cliente permanece sin cambios.

---

### 6. Postcondiciones

- POST-1. Los datos personales están anonimizados; las facturas históricas siguen siendo válidas (RB-10).
- POST-2. La auditoría permanece íntegra (RB-28).
