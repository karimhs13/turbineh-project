# Requisitos

## 1. Contexto y alcance

### 1.1. Objetivo del sistema

El objetivo del sistema es automatizar la gestión de clientes, la generación de facturas y el seguimiento de sus pagos, eliminando los procesos manuales actuales.

La solución permitirá registrar clientes, emitir sus facturas recurrentes o puntuales y monitorizar de forma clara qué facturas están cobradas, pendientes o vencidas. Asimismo, enviará avisos y recordatorios automáticos de pago para agilizar el cobro y evitar errores en el seguimiento de los pagos.

### 1.2. Alcance

El sistema diseñado para TurbineH se encarga de automatizar todo el trabajo relacionado con los clientes, sus suscripciones mensuales, la creación de facturas y el control de los pagos. Para dejar claros los límites del proyecto, se detalla qué hace la aplicación y qué queda fuera.

Dentro del alcance:
* **Gestión de clientes:** Guardar la información de las empresas, gestionar sus contactos, asignar qué empleado se encarga de cada cliente y avisar si intentamos crear un cliente repetido usando su identificador fiscal.
* **Facturación automática y puntual:** Crear las facturas automáticamente el día 1 de cada mes para los clientes con suscripción, calcular la parte proporcional si un cliente entra a mitad de mes, y permitir crear facturas sueltas usando un catálogo básico de productos o servicios.
* **PDFs y envíos:** Generar las facturas en formato PDF con su número correspondiente sin dar saltos en la numeración, enviarlas por correo electrónico al cliente y reintentar el envío si hay algún fallo.
* **Avisos de cobro y retrasos:** Programar correos de recordatorio cuando una factura está cerca de vencer o se ha retrasado, permitir pausar los avisos si el cliente reclama un fallo y gestionar el perdón o anulación de deudas con la aprobación de un usuario administrador.
* **Control de cobros y bancos:** Recibir información de pagos (simulando plataformas) para marcar automáticamente las facturas como pagadas, enviando a revisión manual cualquier pago donde el importe no coincida o haya dudas.
* **Pantallas de trabajo e informes:** Ofrecer una pantalla de tareas diarias para el trabajo rápido, un panel con los números principales del negocio, buscador global y exportación de datos a ficheros CSV y PDF según los permisos de cada usuario.
* **Seguridad y administración:** Control de acceso por usuario y rol, registro de quién ha hecho cada acción importante en el sistema, copias de seguridad y una API para conectar la aplicación con otros sistemas en el futuro.

Fuera del alcance:
* **Gestión comercial:** No sirve para buscar clientes potenciales, llevar el seguimiento de llamadas comerciales ni gestionar embudos de venta. Solo trabaja con empresas que ya van a contratar.
* **Cálculo automático de impuestos internacionales:** El sistema no calcula normativas fiscales complejas de otros países de forma automática; la configuración de impuestos la introduce el usuario o se delega a la gestoría.
* **Integración con bancos o pasarelas reales:** No se contratarán servicios reales de cobro ni de envío de SMS/WhatsApp; todas las integraciones externas se simularán mediante código para las pruebas.
* **Uso de Inteligencia Artificial:** Todo el cálculo de fechas, dinero y previsiones se hace con fórmulas matemáticas y programación tradicional, sin usar modelos predictivos ni IA.
* **Contabilidad completa:** La aplicación no es un programa de contabilidad general, únicamente genera y organiza los datos para enviárselos a la gestoría externa.


### 1.3. Actores y partes interesadas

Identificar las personas, organizaciones o sistemas que interactúan con el sistema
o tienen algún interés relevante en su funcionamiento.

<!--
EJEMPLO:

| Actor / stakeholder | Descripción | Intereses principales |
|---|---|---|
| Personal administrativo | Personal de Turbine encargado de gestionar clientes, facturas y cobros | Realizar las tareas administrativas de forma rápida y disponer de información actualizada |
| Administrador | Usuario con permisos sobre la gestión del sistema y sus usuarios | Gestionar usuarios, permisos y configuración |
| Cliente de Turbine | Empresa a la que Turbine presta sus servicios y factura periódicamente | Recibir correctamente sus facturas y comunicaciones relacionadas con los pagos |
| Sistema de pagos | Sistema externo en el que se reflejan los cobros | Proporcionar información que permita determinar si una factura ha sido pagada |

Los elementos anteriores son únicamente un ejemplo de cómo documentar esta sección.
El equipo debe identificar y justificar los actores y stakeholders que considere
adecuados a partir de la información del caso.
-->

| Actor / stakeholder | Descripción | Intereses principales |
|---|---|---|
| Personal operativo (Lector) | Empleados de TurbineH encargados del alta de clientes y gestión de facturas | Interfaz ágil y sencilla, guardado de borradores y trazabilidad de facturas emitidas |
| Administrador | Personal con responsabilidad directiva sobre los procesos de cobro y supervisión global | Gestión de usuarios, configuración de alertas, aprobación de operaciones y cierre de periodos |
| Superadministrador | Rol técnico con acceso total al sistema y a su infraestructura | Parametrización de datos del emisor, asignación de permisos, gestión de copias de seguridad y reapertura excepcional de periodos |
| Cliente de TurbineH | Entidad receptora de las facturas y comunicaciones | Recepción de facturas en PDF, desglose correcto de los importes y notificaciones oportunas |
| Gestoría | Asesoría contable y fiscal externa a TurbineH | Recepción periódica de paquetes con facturas emitidas, rectificativas y resúmenes de cobro |


## 2. Requisitos de negocio

Los requisitos de negocio describen los objetivos, necesidades o resultados que
la organización pretende conseguir mediante el desarrollo del sistema. No describen
todavía funcionalidades concretas del software.

<!--
EJEMPLO:

| ID | Requisito | Fuente |
|---|---|---|
| BR-01 | Reducir el trabajo manual asociado a la generación de facturas y al seguimiento de los cobros | Cliente / entrevista |
| BR-02 | Hacer más eficiente la gestión administrativa a medida que aumente el número de clientes de Turbine | Cliente / entrevista |

Observa que estos requisitos expresan POR QUÉ se necesita el sistema y qué pretende
conseguir la organización. No indican todavía cómo debe hacerlo el software.

Cliente / entrevista / decisión del equipo / otra
-->

| ID | Requisito | Fuente |
|---|---|---|
| BR-01 | Automatizar la gestión, validación y seguimiento de facturas y cobros para eliminar el trabajo manual repetitivo y minimizar errores humanos | Cliente / Entrevista |
| BR-02 | Disponer de visibilidad en tiempo real sobre el estado de la facturación y el flujo de cobro | Cliente / Entrevista |
| BR-03 | Reducir la tasa de impagos y los retrasos en los cobros mediante la automatización de notificaciones y recordatorios periodicos a los clientes | Cliente / Entrevista
| BR-04 | Optimizar los tiempos de atención y resolución de dudas sobre facturas incluyendo la información de contacto y soporte en las comunicaciones | Cliente / Entrevista
| BR-05 | Estandarizar el ciclo de facturación fijando la emisión de cobros a principios de cada mes para mantener un flujo predecible | Cliente / Entrevista
| BR-06 | Agilizar la operativa diaria del personal administrativo asegurando una gestión lo más rápida y eficiente posible | Cliente / Entrevista
| BR-07 | Garantizar la escalabilidad del sistema permitiendo la futura integración con la pasarela de pagos propia de la empresa | Decisión del equipo

## 3. Requisitos de usuario

Los requisitos de usuario describen las necesidades, objetivos o servicios que los
usuarios esperan obtener del sistema. Deben expresarse desde el punto de vista del
usuario, evitando entrar todavía en detalles internos de implementación.

<!--
EJEMPLO:

| ID | Actor | Requisito | Fuente |
|---|---|---|---|
| UR-01 | Personal administrativo | Poder generar y gestionar facturas de los clientes sin tener que realizar manualmente cada facturación mensual | Cliente / entrevista |
| UR-02 | Personal administrativo | Poder conocer qué facturas están pagadas y cuáles siguen pendientes | Cliente / entrevista |
| UR-03 | Administrador | Poder gestionar los usuarios del sistema y determinar a qué clientes puede acceder cada uno | Cliente / entrevista |

Un requisito de usuario expresa QUÉ necesita conseguir un usuario con el sistema,
pero normalmente no especifica todavía todos los comportamientos detallados que
serán necesarios para proporcionarle ese servicio.
-->

| ID | Actor | Requisito | Fuente |
|---|---|---|---|
| UR-01 | Todos los usuarios | Acceder a la plataforma utilizando únicamente cuentas de correo corporativas con el dominio de la empresa (@turbineh.com) | Cliente / Entrevista |
| UR-02 | Lector | Crear, editar, consultar, revisar y descargar únicamente las facturas creadas por él mismo o la información asignada expresamente por un Administrador | Cliente / Entrevista
| UR-03 | Administrador | Gestionar el acceso de los usuarios con el rol "Lector" y supervisar la totalidad de las facturas y clientes del sistema | Cliente / Entrevista |
| UR-04 | Superadministrador | Disponer de acceso exclusivo a la configuración interna de la aplicación, ajustar los plazos de pago de las facturas y acceder a copias de seguridad periódicas de los movimientos realizados en la aplicación | Cliente / Entrevista |
| UR-05 | Administrador/Lector | Registrar la información completa del cliente | Cliente / Entrevista



## 4. Requisitos del sistema

### 4.1. Requisitos funcionales

Los requisitos funcionales describen comportamientos, servicios u operaciones que
debe proporcionar el sistema. Siempre que sea posible, deben formularse de manera
clara, precisa y verificable.

<!--
EJEMPLO:

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-01 | El sistema deberá permitir crear y almacenar una factura asociada a un cliente | UR-01 |
| FR-02 | El sistema deberá permitir indicar si la facturación de un cliente es puntual o recurrente | UR-01 |
| FR-03 | El sistema deberá generar automáticamente las nuevas facturas correspondientes a una facturación recurrente | UR-01 |
| FR-04 | El sistema deberá registrar si una factura se encuentra pagada o pendiente de pago | UR-02 |
| FR-05 | El sistema deberá permitir al administrador asignar clientes a los usuarios del sistema | UR-03 |

Evita requisitos como "El sistema gestionará las facturas correctamente", porque
no permiten saber con precisión qué comportamiento se espera.

También deben evitarse decisiones de diseño innecesarias, por ejemplo:
"El sistema utilizará una tabla SQL denominada FACTURAS".
Eso corresponde al diseño, no a los requisitos.
-->

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-01 | El sistema deberá permitir el inicio de sesión mediante correo electrónico corporativo con el dominio @turbineh.com y contraseña | UR-01 |
| FR-02 | El sistema deberá permitir el alta, modificación y gestión de empresas cliente, incluyendo sus datos fiscales, información de contacto y la asignación a usuarios  | UR-03, UR-05 |
| FR-03 | El sistema deberá permitir al Administrador crear nuevos usuarios, desactivarlos y asignarles los clientes sobre los que tendrá acceso | UR-03 |
| FR-04 | El sistema deberá permitir la búsqueda y filtrado de clientes por ubicación, sector, marcados como favoritos o recientes | UR-02, UR-03 |
| FR-06 | El sistema deberá calcular la primera mensualidad de una suscripción de forma proporcional según la fecha de alta | UR-01, UR-02, UR-03, UR-04 |
| FR-07 | El sistema deberá permitir el ajuste manual de importes y la actualización de precios en suscripciones tras la revisión anual del tramo del cliente | UR-02, UR-03, UR-04 |
| FR-05 | El sistema deberá permitir la creación de facturas puntuales y la configuración de suscripciones recurrentes con generación automatizada de una nueva factura mensual el día 1 de cada mes | UR-01, UR-02, UR-03 |
| FR-08 | El sistema deberá generar y almacenar las facturas en formato PDF, incorporando los datos fiscales, desglose de IVA, numeración secuencial e imagen de Turbine | UR-01, UR-02 |
| FR-09 | El sistema deberá enviar automáticamente las facturas emitidas por correo electrónico al cliente y registrar la confirmación/resultado del envío | UR-01 |
| FR-10 | El sistema deberá programar y enviar recordatorios automáticos de pago por correo electrónico, uno el día de la generación, otro a tres días de vencer el pago, a un día de vencer el pago y cada dos días tras el vencimiento, detener los avisos tras la confirmación del cobro y notificar sobre las incidencias | UR-01 |
| FR-11 | El sistema deberá permitir la corrección y actualización manual del estado de cobro de una factura, registrando la auditoría | UR-02, UR-03 |
| FR-12 | El sistema deberá registrar las solicitudes de baja de suscripciones para detener la emisión de nuevas mensualidades, manteniendo el seguimiento de las facturas pendientes para completar la baja definitiva | UR-02, UR-03 |
| FR-13 | El sistema deberá ofrecer un panel global con información sobre lo facturado, cobrado y pendiente, con filtros de visualización por semana, mes y año | UR-03, UR-04 |
| FR-14 | El sistema deberá permitir al Superadmnistrador modificar la configuración interna de la aplicación, como la definición del plazo de pago | UR-04 |
| FR-15 | El sistema deberá gestionar y permitir al Superadministrador el acceso a copias de seguridad periódicas de las operaciones y movimientos realizados en la aplicación | UR-04 |
| FR-16 | El sistema deberá permitir la consulta del historial completo de facturación y movimientos asociados a un cliente | UR-03, UR-04 |
| FR-17 | El sistema deberá permitir la busqueda y filtrado de facturas según su fecha de emisión, tipo (puntual o recurrente), estado de cobro o  actividad de la empresa | UR-02, UR-03 |
| FR-18 | El sistema deberá cerrar e invalidar automáticamente las sesiones de usuario que permanezcan inactivas tras un periodo de tiempo predeterminado | UR-01 |
| FR-19 | El sistema deberá controlar y gestionar los intentos fallidos de inicio de sesión para moderar accesos no autorizados | UR-01 |
| FR-20 | El sistema deberá aplicar la lógica económica del negocio (prorrateo, generación mensual de idempotente, vencimientos, cálculo de impuestos, permisos, conciliación, cambios de estado) validando su ejecución mediante pruebas | UR-01, UR-03, UR-04 |
| FR-21 | El sistema deberá permitir al Superadministrador modificar los datos fiscales y corporativos del emisor que se incluyen en las facturas emitidas | UR-04 |
| FR-22 | El sistema deberá permitir al Administrador y al Superadministrador gestionar categorías personalizadas para la clasificación de facturas | UR-03, UR-04 |
| FR-23 | El sistema deberá permitir al usuario asignar opcionalmente un centro de coste o proyecto a una factura | UR-02, UR-03 |
| FR-24 | El sistema deberá permitir al Administrador y Superadministrador configurar objetivos mensuales o anuales de facturación y cobro | UR-03, UR-04 |
| FR-25 | El sistema deberá mostrar en un dashboard un indicador de progreso respecto a los objetivos vigentes de facturación y cobro | UR-01, UR-03, UR-04 |
| FR-26 | El sistema deberá permitir al Administrador y Superadministrador configurar reglas de alerta corporativas mediante parámetros predefinidos | UR-03, UR-04 |
| FR-27 | El sistema deberá permitir a cada usuario personalizar sus preferencias individuales de notificación, así como solicitar la pausa de alertas en facturas concretas si posee el permiso explícito | UR-02, UR-03 |
| FR-28 | El sistema deberá permitir al Administrador y Superadministrador gestionar un calendario laboral básico, incluyendo fines de semana y festivos, para gestionar las fechas de notificación | UR-03, UR-04 |
| FR-29 | El sistema deberá permitir la emisión y almacenamiento de facturas en la divisa seleccionada por el usuario | UR-02, UR-03 |
| FR-30 | El sistema deberá calcular y mostrar en el dashboard los importes convertidos a una moneda base utilizando una tabla de cambios registrada para reporting | UR-01, UR-03, UR-04
| FR-31 | El sistema deberá gestionar la trazabilidad del estado del cliente, permitiendo únicamente transacciones de facturación en estados válidos | UR-02, UR-03 |
| FR-32 | El sistema deberá verificar que los datos fiscales del cliente sean suficientes antes de activar una suscripción o emitir una factura recurrente. La falta de un canal de envío utilizable no impide generar y registrar la factura, pero deja su entrega pendiente. Correo electrónico y WhatsApp se evalúan por separado; WhatsApp requiere un número válido y consentimiento registrado. | UR-01, UR-02, UR-03 |
| FR-33 | El sistema deberá disponer de una bandeja de aprobaciones donde los usuarios solicitantes puedan consultar el estado de sus peticiones junto con los comentarios del aprobador | UR-01, UR-02, UR-03 |
| FR-34 | El sistema deberá permitir al Administrador y Superadministrador reasignar manualmente solicitudes de aprobación pendientes o designar suplentes en caso de ausencia del aprobador principal | UR-03, UR-04 |
| FR-35 | El sistema deberá procesar tareas de larga duración en segundo plano, mostrando un indicador de estado (Pendiente, Procesando, Completado, Completado con errores) que se mantendrá al navegar o reabrir la sesión | UR-02, UR-03 |
| FR-36 | El sistema deberá permitir al Administrador y Superadministrador realizar el cierre administrativo de periodos, mensuales o trimestrales, para bloquear modificaciones | UR-03, UR-04 |
| FR-37 | El sistema deberá permitir la exportación de paquetes de datos periódicos, mensual o trimestral, para gestoría, registrando la versión y la fecha de generación | UR-03, UR-04 |
| FR-38 | El sistema deberá incluir un módulo de observabilidad para el seguimiento del estado de envío de comunicaciones sin simular estados no confirmados | UR-03, UR-04 |
| FR-39 | El sistema deberá permitir la gestión diferenciada de comentarios operativos, visibles para el personal general, y notas internas restringidas, visibles solo para roles administrativos | UR-02, UR-03, UR-04 |
| FR-40 | El sistema deberá ofrecer la funcionalidad de guardado automático de borradores en la creación o edición de documentos y fichas de clientes para evitar la pérdida accidental de información | UR-02, UR-03 |
| FR-41 | El sistema deberá ofrecer un mecanismo de búsqueda global rápida e indexada que permita a los usuarios localizar clientes o facturas en muy poco tiempo sin navegar por menús profundos | UR-01, UR-02, UR-03 |
| FR-42 | El sistema deberá proporcionar confirmaciones explícitas solo cuando estén involucradas acciones legales irreversibles, ofreciendo la opción de deshacer en operaciones reversibles | UR-02, UR-03 |
| FR-43 | El sistema deberá procesar de forma tolerante a fallos la generación masiva de facturación recurrente, aislando las excepciones para su gestión individual sin interrumpir el procesamiento del resto de clientes | UR-01 |
| FR-44 | El sistema deberá permitir la gestión de una ficha o suscripción por cliente, registrando la fecha de inicio, el plan o servicio contratado, la tarifa acordada, el responsable asignado, las condiciones de pago y enlaces a documentos externos | UR-02, UR-03 |
| FR-45 | El sistema deberá permitir asociar múltiples personas de contacto a un mismo cliente, asignando roles específicos y gestionando su estado sin alterar la trazabilidad de las notificaciones previas. El rol se asigna por empresa. Se admitirán varios contactos de facturación activos y se registrará el resultado de entrega individual | UR-02, UR-03 |
| FR-46 | El sistema deberá gestionar de forma diferenciada los datos comerciales de los datos fiscales del cliente | UR-01, UR-02, UR-03 |
| FR-47 | El sistema deberá almacenar una tabla de tramos de facturación anual y tarifas asociadas mediante parámetros de configuración editables por el Superadministrador | UR-04 |
| FR-48 | El sistema deberá detectar las revisiones anuales de tramo por cliente y proponer la actualización de tarifa correspondiente, requiriendo validación de un administrador | UR-03, UR-04 |
| FR-49 | El sistema deberá permitir la aplicación de descuentos extraordinarios, modificaciones manuales de importes, cambios de fecha de vencimientos o emisión de facturas puntuales de importe elevado | UR-03, UR-04 |
| FR-50 | El sistema deberá gestionar el ciclo de vida de una factura mediante estados Borrador, Pendiente de aprobación, Lista para emitir, Emitida, Vencida, Pagada, Anulada, Rectificada e Incobrable, justificando el motivo en los estados de bloqueo. El estado de entrega del PDF se gestiona por separado como Pendiente, Entregada, Parcial o Fallida | UR-01, UR-02, UR-03, UR-04 |
| FR-51 | El sistema deberá gestionar la asignación de numeración secuencial única por serie en el momento de la emisión de la factura, evitando duplicados | UR-01, UR-02, UR-03 |
| FR-52 | El sistema deberá calcular el prorrateo de la primera cuota en altas a mitad de mes, mostrando una vista previa del importe exacto antes de confirmar el registro | UR-01, UR-02, UR-03 |
| FR-53 | El sistema deberá permitir la configuración de activaciones con fecha futura o carencias iniciales acordadas, manteniendo al cliente en estado Pendiente de validación sin emitir cobros ni alertas hasta la fecha fijada | UR-02, UR-03 |
| FR-54 | El sistema deberá permitir la pausa temporal de suscripciones especificando motivo, fecha de inicio y fecha prevista de reactivación, notificando al responsable al alcanzar dicha fecha sin reanudar cobros de forma implícita | UR-02, UR-03 |
| FR-55 | El sistema deberá exponer un servicio o API para consultar el estado de deuda pendiente de un cliente y procesar solicitudes de baja, deteniendo las recurrentes futuras pero manteniendo el flujo de recobro activo | UR-01, UR-03 |
| FR-56 | El sistema deberá detectar posibles duplicados al dar de alta a un cliente mediante el identificador fiscal, permitiendo la reactivación de fichas históricas o la fusión asistida por un Administrador | UR-03, UR-04 |
| FR-57 | El sistema deberá disponer de un catálogo interno de conceptos reutilizables, editable al redactar facturas puntuales o configurar suscripciones | UR-02, UR-03 |
| FR-58 | El sistema deberá mostrar una vista previa de la factura antes de su emisión y evaluar las reglas de advertencia o bloqueo por datos fiscales incompletos | UR-01, UR-02, UR-03 |
| FR-59 | El sistema deberá gestionar el envío de facturas por canales configurables, registrando intentos, reintentos, estado de entrega e incidencias por rebotado. Ante un fallo confirmado del correo, se intentará un aviso complementario por WhatsApp simulado al destinatario afectado si tiene número válido y consentimiento registrado. Cada intento conservará canal, destinatario, fecha y resultado. El aviso por sí solo no acredita la entrega del PDF | UR-01, UR-02, UR-03 |
| FR-60 | El sistema deberá permitir la configuración global de los plazos de vencimiento y cadencia de recordatorios de impago, respetando las condiciones de pago particulares pactadas en la ficha del cliente | UR-01, UR-03, UR-04 |
| FR-61 | El sistema deberá permitir pausar temporalmente los recordatorios automáticos de una factura concreta mediante estados como En disputa o Seguimiento pausado, especificando motivo y fecha de revisión sin alterar su condición de saldo pendiente | UR-02, UR-03 |
| FR-62 | El sistema deberá permitir el marcado de deudas como Incobrables mediante un flujo restringido de aprobación y justificación auditada, sin confudir dicho estado con un cobro verificado (Pagada) | UR-03, UR-04 |
| FR-63 | El sistema deberá proporcionar un motor de conciliación bancaria o pasarela desacoplado capaz de procesar eventos simulados y asociarlos automáticamente a facturas por coincidencia clara o derivarlos a revisión manual en caso de discrepancias o ambigüedades | UR-01, UR-02, UR-03 |
| FR-64 | El sistema deberá gestionar discrepancias en los cobros, como pagos parciales o sobrepagos, registrando el importe abonado y manteniendo el saldo pendiente diferenciado sin marcar la factura como totalmente saldada | UR-02, UR-03 |
| FR-65 | El sistema deberá disponer de una bandeja de notificaciones internas para los responsables de cliente con filtrado por tipo, nivel de prioridad y gestión de estados. Al retener un cobro ambiguo se abrirá una alerta operativa enlazada al movimiento. Si todos los candidatos pertenecen a una misma cartera con responsable único, se avisará a ese responsable; si afectan a varias carteras o no hay responsable único, la alerta irá a la bandeja de administración, accesible solo a roles administrativos autorizados. El cobro quedará pendiente de conciliación manual y se auditarán el acceso y la asignación. | UR-01, UR-02, UR-03, UR-04 |
| FR-66 | El sistema deberá ofrecer una pantalla de trabajo diario que centralice alertas operativas, vencimientos próximos, impagos, conciliaciones pendientes, fallos de entrega, aprobaciones y revisiones, permitiendo acceder directamente a la resolución de cada elemento | UR-01, UR-02, UR-03, UR-04 |
| FR-67 | El sistema deberá incluir un dashboard financiero administrativo con métricas consolidadas | UR-03, UR-04 |
| FR-68 | El sistema deberá permitir la generación y exportación de informes filtrables a formatos CSV y PDF, respetando los permisos de acceso del usuario | UR-02, UR-03, UR-04 |
| FR-69 | El sistema deberá implementar una búsqueda global multisectorial y permitir guardar filtros o vistas personalizadas para consultas frecuentes | UR-01, UR-02, UR-03, UR-04 |
| FR-70 | El sistema deberá proporcionar un asistente de importación CSV de clientes con mapeo de columnas, vista previa, validación previa a la inserción, gestión de errores por fila y registro de auditoría del lote | UR-03, UR-04 |
| FR-71 | El sistema deberá permitir la importación administrativa de facturas históricas marcándolas como Migradas, conservando su documento original sin disparar notificaciones electrónicas al cliente ni consumir la serie activa de numeración | UR-03, UR-04 |
| FR-72 | El sistema deberá gestionar la administración de usuarios internos, incluyendo recuperación de contraseña por enlaces temporales y desactivación de cuentas sin borrado de historial | UR-01, UR-03, UR-04 |
| FR-73 | El sistema deberá permitir la delegación temporal de clientes asignados a otro usuario operativo, revirtiendo automáticamente al finalizar el periodo | UR-02, UR-03 |
| FR-74 | El sistema deberá implementar un control de concurrencia o bloqueo al editar documentos o clientes, notificando al usuario si los datos fueron modificados por otra persona antes de guardar | UR-01, UR-02, UR-03 |
| FR-75 | El sistema deberá registrar de manera inmutable y no editable en la auditoría todas las acciones sensibles | UR-03, UR-04 |
| FR-76 | El sistema deberá gestionar las copias de seguridad automáticas de datos y almacenamiento de documentos, incluyendo herramientas y procedimientos documentados para su restauración | UR-04 |
| FR-77 | El sistema deberá restringir la descarga de documentos sensibles, evitando URLs públicas y adivinables y verificando los permisos del usuario autenticado | UR-01, UR-02, UR-03, UR-04 |
| FR-78 | El sistema deberá disponer de un registro diario de ejecución para tareas automáticas en segundo plano, detallando ejecuciones exitosas, fallidas y sus motivos | UR-03, UR-04 |
| FR-79 | El sistema deberá permitir el envío y generación de pruebas y previsualizaciones antes de activar cambios en plantillas de notificaciones o reglas de automatización | UR-03, UR-04 |
| FR-80 | El sistema deberá permitir la gestión y edición de plantillas de notificación con variables parametrizables, validación de variables en previsualización, historial de versiones y selección de idioma por cliente o contacto | UR-01, UR-02, UR-03 |
| FR-81 | El sistema deberá ejecutar acciones administrativas solicitando confirmación explícita, mostrando el alcance previo y generando un resumen de ejecuciones exitosas y fallidas | UR-03, UR-04 |
| FR-82 | El sistema deberá permitir la clasificación flexible de empresas mediante etiquetas operativas, diferenciándolas estrictamente de los estados contables | UR-02, UR-03 |
| FR-83 | El sistema deberá incluir un módulo interno de gestión de incidencias de facturación asociadas a clientes o facturas, con capacidad de pausar recordatorios si se indica | UR-02, UR-03 |
| FR-84 | El sistema deberá permitir la inserción de comentarios internos en clientes, facturas o incidencias con menciones a otros usuarios para la generación de notificaciones internas | UR-01, UR-02, UR-03 |
| FR-85 | El sistema deberá permitir adjuntar archivos a fichas de clientes y facturas, restringiendo formatos y tamaños máximos por seguridad | UR-02, UR-03 |
| FR-86 | El sistema deberá permitir la emisión de presupuestos, su registro como aceptados o rechazados con evidencia adjunta y la conversión directa a factura puntual conservando trazabilidad entre ambos documentos independientes | UR-02, UR-03 |
| FR-87 | El sistema deberá gestionar la creación de facturas rectificativas y notas de crédito vinculadas a la factura original previa autorización administrativa, recalculando el saldo pendiente del cliente | UR-03, UR-04 |
| FR-88 | El sistema deberá permitir la navegación interactiva desde las cifras agregadas del dashboard, KPIs de saldo, facturado o pendiente, hasta el listado detallado de registros que componen dicho importe | UR-02, UR-03, UR-04 |
| FR-89 | El sistema deberá incluir una campaña de revisión anual de tramos con propuesta de ajuste de precios, registro de la fuente de facturación verificada e imposición de regularizaciones explícitas y auditadas ante correcciones retroactivas | UR-03, UR-04 |
| FR-90 | El sistema deberá exponer una API REST documentada y autenticada para consultar deuda, solicitar bajas o notificar eventos desde sistemas externos sin saltarse las reglas de negocio de la plataforma | UR-03, UR-04 |
| FR-91 | El sistema deberá ofrecer un panel de salud que muestre el estado de las ejecuciones automáticas, colas de envíos pendientes, errores en conectores e información sobre la última copia de seguridad realizada | UR-03, UR-04 |


### 4.2. Requisitos no funcionales

Los requisitos no funcionales describen propiedades de calidad, restricciones o
condiciones que debe satisfacer el sistema. Cuando sea posible, deberán incluir
algún criterio que permita determinar si el requisito se cumple.

<!--
EJEMPLO:

| ID | Categoría | Requisito | Criterio verificable |
|---|---|---|---|
| NFR-01 | Usabilidad | Las operaciones administrativas habituales deberán poder realizarse de forma rápida y sencilla | Una operación habitual como generar o consultar una factura debería poder completarse aproximadamente en menos de un minuto |
| NFR-02 | Portabilidad / Usabilidad | La aplicación deberá poder utilizarse desde distintos tipos de dispositivo | Las principales funcionalidades deberán ser utilizables desde ordenador, tableta y teléfono móvil |
| NFR-03 | Escalabilidad | El sistema deberá poder gestionar un crecimiento significativo del número de clientes | El diseño no deberá asumir un número pequeño o fijo de clientes y deberá permitir gestionar potencialmente miles de ellos |

Evita expresiones difíciles de comprobar como:
"La aplicación deberá ser moderna", "muy rápida" o "fácil de usar".

Cuando el cliente emplee expresiones de este tipo, el equipo deberá intentar
transformarlas en criterios más concretos y verificables o documentar la
interpretación realizada.
-->

| ID | Categoría | Requisito | Criterio verificable |
|---|---|---|---|
| NFR-01 | Usabilidad / Eficiencia | La interfaz deberá permitir realizar las operaciones de gestión de forma rápida y sencilla | Una operación administrativa cotidiana se podrá completar en menos de un minuto y con el mínimo posible de clics |
| NFR-02 | Diseño responsive | La aplicación deberá ser totalmente adaptable y accesible desde diversas plataformas | La interfaz será funcional y usable desde ordenadores, tablets y dispositivos móviles |
| NFR-03 | Compatibilidad | La aplicación deberá ser compatible y funcional en navegadores actuales de escritorio y móviles | La interfaz web se ejecutará correctamente en los navegadores principales tanto en escritorio como en dispositivos móviles | 
| NFR-04 | Seguridad | El sistema deberá garantizar la protección de los datos personales y fiscales, cumpliendo las restricciones de acceso | La información fiscal y de clientes estará protegida mediante el control de acceso según roles, impidiendo que ningún usuario acceda a clientes o facturas no autorizados |
| NFR-05 | Fiabilidad | El sistema deberá evitar la generación de facturas o avisos duplicados y mantener la trazabilidad de los cambios | Se garantizará la unicidad en los procesos de facturación para evitar emisiones o avisos duplicados y se registrará un historial de auditoría para cada cambio de estado o cobro |
| NFR-06 | Escalabilidad | El sistema deberá estar preparado para soportar el crecimiento de datos y usuarios sin necesidad de reestructurar la arquitectura | El diseño del software permitirá el aumento de clientes sin empeorar el tiempo de respuesta del sistema |
| NFR-07 | Mantenibilidad | El código, la arquitectura y las reglas del sistema deberán estar documentados para facilitar su evolución | La documentación permitirá realizar el mantenimiento preventivo y la futura integración de nuevas funcionalidades o servicios externos |
| NFR-08 | Calidad | La lógica económica del sistema deberá estar validada mediante pruebas automatizadas | Las reglas financieras (prorrateos, generación mensual idempotente, vencimientos, cálculo de impuestos, permisos, conciliación, cambios de estado) contarán con pruebas automáticas escritas en lenguaje comprensible dentro del departamento de administración |
| NFR-09 | Documentación | El sistema deberá contar con documentación técnica concisa y estructurada para el despliegue, mantenimiento y configuración de la aplicación | Se incluirán las instrucciones de configuración, despliegue, restauración de backups y especificación del modelo de datos y la API |
| NFR-10 | Documentación | El sistema deberá incluir una guía de usuario breve y orientada a tareas reales | La documentación de usuario estará estructurada como un manual centrado en trabajos habituales para consultas ágiles |
| NFR-11 | Despliegue | El sistema deberá desplegarse usando software libre o de acceso razonable y accesible | El entorno podrá desplegarse utilizando herramientas gratuitas o de código abierto
| NFR-12 | Mantenibilidad | El sistema deberá mantener una separación entre el código fuente, la configuración y los secretos del código | Las credenciales, claves API y variables de entorno se gestionarán mediante archivos de configuración independientes
| NFR-13 | Despliegue | El sistema deberá contar con un proceso de despliegue automatizado y reproducible | La puesta en marcha de la web estará automatizada de modo que se pueda replicar en cualquier servidor sin depender del equipo local del desarrollo
| NFR-14 | Usabilidad | Las facturas e informes PDF generados por el sistema deberán ser compatibles con visualizadores estándar | Los documentos PDF generados se abrirán y visualizarán correctamente con cualquier herramienta estándar sin sufrir modificaciones o distorsiones |
| NFR-15 | Integridad | Las exportaciones de datos en CSV deberán utilizar la codificación de carácteres estándar (UTF-8) | Los archivos CSV exportados conservarán correctamente las tildes y caracteres especiales al abrirse
| NFR-16 | Escalabilidad | El sistema deberá permitir la futura gestión de múltiples empresas emisoras | Los datos fiscales de la empresa se guardarán de forma configurable y no fijos en el código |
| NFR-17 | Integridad | La modificación del nombre de una categoría de clasificación no deberá alterar el histórico de datos registrados en facturas anteriores | Las facturas emitidas conservarán el nombre de la categoría original con el que fueron creadas, aunque la categoría sea renombrada o deshabilitada |
| NFR-18 | Integridad | La gestión de los objetivos de facturación y cobro se mantendrá separada de la emisión de facturas y conservará un historial de cambios | Las modificaciones de los objetivos no alterarán los datos de las facturas emitidas y el sistema registrará la fecha y el cambio realizado para evitar comparaciones engañosas |
| NFR-19 | Mantenibilidad | La gestión de alertas se basará en un conjunto cerrado de condiciones parametrizables sin recurrir a motores BPMN | La configuración de alertas se realizará evaluando parámetros predefinidos |
| NFR-20 | Mantenibilidad | El control de días laborables se realizará mediante configuración interna sin dependencias de APIs externas | La determinación de días festivos y fines de semanas se realizará mediante la configuración de un calendario básico en el propio sistema |
| NFR-21 | Integridad | El importe total y la divisa original de una factura emitida deberán ser inmutables frente a variaciones en las tasas de cambio de divisas | El importe original en la moneda de emisión se mantendrá fijo sin recalcularse, almacenando de forma desacoplada la conversión a moneda base utilizada.
| NFR-22 | Integridad | El tratamiento de datos y cálulos de importes se realizará mediante tipos de datos numéricos de precisión fija | Los importes de facturas, los datos numéricos presentes en el PDF y las sumas del dashboard coincidirán de manera exacta al céntimo |
| NFR-23 | Seguridad | Toda reasignación de aprobación o cambio en el flujo de autorización de transacciones deberá quedar registrada de manera inmutable en un historial de auditoría | El sistema almacenará el identificador que reasigna, el aprobador original, el nuevo asignado, la fecha y el motivo expuesto |
| NFR-24 | Usabilidad | Las interfaces de usuario deberán aplicar mecanismos de prevención de envíos duplicados, deshabilitación de botones y claves de idempotencia, en operaciones críticas | El sistema responderá con un mensaje de "Procesando" ante peticiones simultáneas sobre la emisión o cobro |
| NFR-25 | Auditoría | Toda exportación de datos sensibles o generación de informes deberá quedar registrada incluyendo el usuario, la fecha y hora, filtros aplicados y número de registros exportados | Las consultas al registro de auditoría mostrarán la trazabilidad completa sobre qué usuario exportó datos de clientes o facturas |
| NFR-26 | Mantenibilidad | El sistema gestionará la limpieza automática de archivos temporales de informes tras un periodo configurable, sin afectar a los documentos legales emitidos | Los archivos temporales caducados se eliminarán del servidor sin alterar las facturas e informes legales |
| NFR-27 | Seguridad | Los entornos de desarrollo o demos se alimentarán exclusivamente con datos sintéticos o anonimizados | Se prohibirá la presencia de datos reales de clientes o credenciales en el repositorio de control de versiones o capturas de la documentación |
| NFR-28 | Usabilidad | La interfaz de usuario deberá ser consistente en sus elementos de interacción y permitir a un usuario crear un cliente y dejar prepara su suscripción en un entorno de prueba con asistencia mínima | Los formularios mantendrán la misma disposición visual de acciones principales y las acciones comunes no contarán con más de 3 clics de profundidad |
| NFR-29 | Rendimiento | El sistema registrará las métricas de rendimiento del software, como tiempos de respuesta, fallos de ejecución, tasa de error en tareas en segundo plano, sin convertirlo en vigilancia de empleados | Los paneles de observabilidad mostrarán agregados técnicos globales respetando la privacidad de los empleados |
| NFR-30 | Mantenibilidad | La aplicación se construirá siguiendo convenciones estándar, migraciones de bases de datos, pruebas y desarrollando documentación de despliegue | El repositorio incluirá documentación y scripts necesarios para realizar el despliegue
| NFR-31 | Trazabilidad | Toda automatización ejecutada por el sistema deberá ser transparente y explicable, asociando cada cambio de estado a un evento o registro | Si una factura se marca como pagada, el sistema mostrará de forma directa el justificante de dicho cambio de estado |
| NFR-32 | Mantenibilidad | El sistema de facturación dirigirá las excepciones de procesamiento a una cola de incidencias administrables sin detener la ejecución global | El sistema completará las facturas válidas y registrará individualmente las fallidas en la bandeja de excepciones |
| NFR-33 | Integridad | Las facturas emitidas y tarifas aplicadas a facturas previas no podrán ser modificadas ni recalculadas de forma retroactiva tras actualizar las tablas de tarifas o los datos del cliente | Al abrir o consultar una factura emitida en el pasado, sus importes y datos de contacto del receptor se mantendrán idénticos a los del momento en que fue emitida |
| NFR-34 | Seguridad | La numeración de facturas deberá garantizar la asignación de números correlativos únicos por serie sin producir duplicados ni saltos en la numeración | La emisión simultánea de facturas por varios usuarios asignará números únicos y consecutivos sin generar duplicados ni huecos en la serie |
| NFR-35 | Mantenibilidad | El modelos de datos fiscal deberá ser internacionalizable, permitiendo registrar identificadores fiscales y direcciones de cualquier país sin imponer validaciones rígidas exclusivas | Se podrán registrar clientes con identificadores fiscales extranjeros y formatos de dirección internacionales seleccionando el país y divisa correspondiente |
| NFR-36 | Usabilidad | El cálculo del prorrateo se basará en una regla de días reales sobre el total de días del mes, resolviendo de forma consistente el alta en el último día del mes | La vista previa mostrará la fórmula y el desglose de días aplicado para que el usuario valide el importe antes de guardar la suscripción |
| NFR-37 | Integridad | La representación visual y los documentos PDF de las facturas históricas emitidas deberán ser inmutables frente a cambios posteriores en logos, tipografías o plantillas corporativas | La regeneración o consulta de un PDF histórico conservará el diseño y la versión del documento que fue emitido originalmente en la base de datos o almacenamiento de archivos |
| NFR-38 | Tolerancia | El motor de notificaciones gestionará reintentos de envío sin duplicar el documento contable ni reasignar números de factura por errores en la entrega del correo o canal secundario | Reintentar el envío de una factura con correo rebotado enviará el documento a la dirección corregida manteniendo el mismo número de factura e historial |
| NFR-39 | Trazabilidad | La reversión o desvinculación de una conciliación de pago previamente realizada deberá registrar un historial inmutable indicando el usuario o reglar origen, el usuario que revierte, la fecha y el motivo expuesto | La consulta a la auditoría de una factura mostrará el evento de conciliación inicial, el motivo de la anulación y el nuevo estado del saldo sin eliminar el registro histórico del movimiento |
| NFR-40 | Usabilidad | Las notificaciones internas deberán permitir la configuración de canales de entrega por rol y tipo de evento | Los usuarios podrán personalizar qué alertas reciben en tiempo real frente a cuáles se consolidad en un resumen diario sin colapsar el correo de los administradores |
| NFR-41 | Usabilidad | La pantalla de trabajo diario permitirá resolver o gestionar las incidencias operativas comunes con el mínimo de clics posibles desde el panel principal | El usuario podrá acceder y resolver las incidencias de la pantalla diaria en el menor número de clics posibles |
| NFR-42 | Seguridad | Las exportaciones de datos aplicarán de forma estricta los filtros de permisos por rol, impidiendo el acceso o descarga de registros no asignados al usuario | Un usuario con rol Lector que descargue un reporte solo obtendrá los datos de las empresas que tiene explícitamente asignadas |
| NFR-43 | Tolerancia | La importación de datos por CSV validará los registros fila a fila en una etapa previa, evitando la corrupción parcial de los datos antes errores de formato o duplicados | La importaciónde un CSV con filas corruptas rechazará únicamente las líneas erróneas sin detener ni corromper los registros válidos |
| NFR-44 | Escalabilidad | La arquitectura de gestión de usuarios e identidades estará diseñada de forma modular, permitiendo la integración futura de autenticación de doble factor | La estructura de autenticación permitirá añadir módulos de doble autenticación sin requerir reestructurar la tabla de usuarios ni la base de datos existentes |
| NFR-45 | Seguridad | La arquitectura del software centralizará el modelo de automatización mediante un mecanismo unificado, evitando lógica de permisos dispersa | Ninguna vista o controlador ejecutará consultas sin pasar por el módulo central de verificación de permisos |
| NFR-46 | Rendimiento | Las consultas y búsquedas habituales responderán de forma fluida mediante paginación en servidor y optimización de índices | La navegación por listados mostrará únicamente las filas de la página activa sin cargar todo el histórico |
| NFR-47 | Disponibilidad | Si el servicio se recupera tras una caída durante la ejecución de una tarea automática mensual, el motor reanudará la emisión omitiendo los registros procesados sin duplicar documentos | La interrupción forzada del servido a mitad de un lote no generará facturas ni series duplicadas al reiniciar el proceso |
| NFR-48 | Usabilidad | La interfaz web aplicará principios de diseño responsive y accesibilidad, permitiendo la operativa esencial desde dispositivos móviles | Las tareas cotidianas de aprobación, consulta y marcado de incidencias serán ejecutables desde pantalla móvil sin depender de interacción por paso de ratón |
| NFR-49 | Usabilidad | Los formularios extensos incluirán autoguardado de borradores y validaciones con mensajes de error comprensibles en lenguaje de negocio | Si la validación de un formulario falla, el sistema indicará el campo y el motivo exacto sin eliminar la información ya completada en el resto de campos |
| NFR-50 | Mantenibilidad | El almacenamiento de marcas temporales se realizará de forma estandarizada en UTC, convirtiéndose a la zona horaria de visualización o a la fecha de negocio contable aplicable | La recepción de eventos de pago internacionales conservará la fecha fiscal correspondiente según la regla de negocio sin verse alterada por la zona horaria del servidor |


## 5. Reglas de negocio

Reglas del dominio o de la organización que condicionan el comportamiento del sistema
pero que no representan por sí mismas una funcionalidad.

| ID | Regla |
|---|---|
| RB-01 | El sistema implementará una estructura de permisos jerárquica e inclusiva de tres niveles, Lector $\leftarrow$ Administrador $\leftarrow$ Superadministrador, donde cualquier rol de nivel superior hereda automáticamente la totalidad de acciones de los roles inferiores |
| RB-02 | Las reglas de alertas globales son de gestión exclusiva para los roles administrativos. Un usuario lector no podrá desactivar ni omitir recordatorios de impago salvo que cuente con un permiso explícito |
| RB-03 | Si la fecha programada para el envío de una notificación coincide con un fin de semana o festivo registrado en el calendario laboral del sistema, la acción se pospondrá al primer día laborable inmediatamente posterior |
| RB-04 | No se podrá activar la emisión de facturas recurrentes ni generar documentos de cobros para un cliente si carece de datos fiscales válidos o un contacto asignado |
| RB-05 | El sistema impedirá la eliminación del único contacto de facturación asociado a un cliente en estado activo, mostrando un mensaje al usuario |
| RB-06 | La cancelación de una suscripción o servicio recurrente no eliminará los procesos de cobro sobre las facturas emitidas y pendientes de pago |
| RB-07 | Un usuario no podrá aprobar sus propias solicitudes de facturación o modificación cuando el importe supere el umbral configurable por los administradores |
| RB-08 | Una vez cerrado un periodo mensual o trimestral, no se permitirán altas, modificaciones o anulaciones sobre los elementos económicos. Su reapertura requerirá autorización del Superadministrador y un registro del motivo en la auditoría |
| RB-09 | El canal de contacto operativo, email de facturación, no se utilizará para comunicaciones comerciales. Las comunicaciones por canales alternativos requerirán el registro explícito del consentimiento del cliente |
| RB-10 | La anonimización o supresión de la ficha de un cliente en cumplimiento de las normativas de privacidad no alterará ni invalidará las facturas históricas emitidas, conservando los documentos PDF originales e importes fijados. La baja comercial detiene nuevas mensualidades. La supresión requiere solicitud documentada y revisión de los datos en el ámbito de esa solicitud. Se anonimizarán identificadores personales operativos, nombre, correo y teléfono cuando proceda, preservando vínculos ajenos, datos mínimos de recobro justificados, documentos emitidos y trazabilidad según CU-54 |
| RB-11 | Si un cliente presenta inconsistencias en la ejecución de la recurrencia, la generación de su factura se pausará y se redirigirá a la bandeja de incidencias del Administrador con el motivo correspondiente |
| RB-12 | La factura representa el documento contable emitido en un momento dado, mientras que la ficha comercial representa la relación contractual vigente. Las modificaciones en la ficha no alterarán las facturas ya emitidas |
| RB-13 | El envío de un documento contable registrará de forma fija e inmutable la dirección de correo y la persona de contacto receptora en ese instante, conservando el registro histórico aunque dicho contacto sea posteriormente desactivado o modificado |
| RB-14 | Las facturas en estado Borrador no consumirán número de serie. La numeración secuencial definitiva se asignará únicamente al pasar al estado Emitida, prohibiéndose la eliminación física de cualquier documento que ya posea número oficial |
| RB-15 | Una factura emitida no podrá ser editada directamente. Cualquier correción o anulación con impacto legal sobre un documento emitido deberá realizarse mediante la emisión de una factura rectificativa o el procedimiento equivalente registrado en la auditoría |
| RB-16 | Las propuestas de descuento o ajuste de tarifa que superen el umbral configurado requerirán la aprobación explícita de un Administrador o Superadministrador, registrando en auditoría el usuario aprobador, la fecha y los valores previo y posterior |
| RB-17 | Todo alta de suscripción realizada entre los días 2 y el último día del mes generará una factura proporcional por los días restantes. Si el alta ocurre en el último día del mes, se facturará únicamente ese día como prorrateo, iniciando el ciclo ordinario completo el día 1 siguiente |
| RB-18 | La tramitación de la baja de un cliente detendrá inmediatamente la generación de nuevas mensualidades desde la fecha efectiva de cancelación, pero no perdonará ni eliminará facturas previas impagadas, las cuales se mantendrán en el flujo de recobro |
| RB-19 | El sistema advertirá la existencia de clientes con el mismo identificador fiscal al intentar registrarlos de nuevo, pero no fusionará las fichas automáticamente ni moverá facturas o contactos sin intervención explícita de un Administrador |
| RB-20 | Si una comunicación electrónica resulta fallida, la factura no se marcará como notificada. Se creará automáticamente una incidencia en la bandeja del responsable y se suspenderán los recordatorios automáticos hasta la actualización del contacto. Se podrá cursar el aviso de contingencia previsto en FR-59 durante la pausa. Un rebote individual no invalida entregas confirmadas a otros destinatarios |
| RB-21 | El flujo de recordatorios y la declaración de vencimiento de una factura se calcularán individualmente según el plazo fijado en el acuerdo comercial del cliente, sobreponiéndose al parámetro general sistema |
| RB-22 | El estado Pagada requiere exclusivamente la verificación de un cobro efectivo. La imposibilidad de cobro se tramitará mediante la declaración de Incobrable o la emisión de una factura rectificativa, manteniendo la distinción contable |
| RB-23 | Ante coincidencias múltiples de importe o datos ambiguos en un movimiento de cobro entrante, el sistema jamás asignará el pago de forma automática a una factura por azar, la transacción quedará retenida en la bandeja de conciliación manual |
| RB-24 | La recepción de un pago inferior al total nominal de la factura no modificará el estado a Pagada. Se registrará un cobro parcial, asociando la transacción y dejando abierta la incidencia por la diferencia restante |
| RB-25 | Las notificaciones internas de tipo informativo se darán por completadas al marcarse como Leídas, mientras que las alertas operativas o incidencias requerirán el marcado explícito de Atendida o Resuelta por parte del responsable |
| RB-26 | Las facturas importadas mediante procesos de migración no consumirán numeración de las series activas del sistema ni desencadenarán envíos automáticos de notificaciones o cobros al cliente |
| RB-27 | Las cuentas de usuarios que abandonen la organización se marcarán como Inactivas para impedir su acceso, pero sus registros de actividad en la auditoría e historial se conservarán intactos |
| RB-28 | El registro de auditoría será estrictamente de solo lectura incluso para el rol Superadministrador. Toda solicitud legal de supresión de datos se resolverá mediante la anonimización manteniendo la trazabilidad del evento |
| RB-29 | No se permite el uso de cuentas compartidas. Toda delegación operativa o cobertura de ausencia se tramitará mediante asignaciones temporales asociadas a la identidad de cada usuario |
| RB-30 | Las modificaciones en la configuración global se aplicarán exclusivamente a futuras operaciones sin alterar el comportamiento de las facturas o compromisos vigentes |
| RB-31 | Las etiquetas operativas creadas por los usuarios no podrán sustituir, sobrescribir ni alterar los estados derivados de la lógica contable |
| RB-32 | Los comentarios redactados en facturas, clientes e incidencias tendrán carácter estrictamente interno y no se incluirán en las comunicaciones destinadas al cliente |
| RB-33 | Las correcciones sobre datos de facturación de periodos anteriores no generarán facturas ni cobros retroactivos de forma automática, requerirán la aprobación explícita de un Administrador mediante un expediente de regularización |
| RB-34 | La conversión de un presupuesto aceptado a factura generará un documento contable nuevo con su propia numeración y serie, manteniendo el presupuesto original inalterado en su archivo histórico |


## 6. Suposiciones y decisiones de análisis

En esta sección se documentarán las decisiones tomadas por el equipo cuando la
información proporcionada por el cliente no sea suficiente para determinar unívocamente
un requisito.

| ID | Suposición o decisión | Justificación | Requisitos afectados |
|---|---|---|---|
| A-01 | Se realizará un esquema de trabajo con al menos dos entornos independientes: Desarrollo/Pruebas y Producción | Garantizar la estabilidad de la aplicación en producción, permitiendo validar y probar nuevas funcionalidades sin poner en riesgo los datos. | NFR-10, NFR-11, NFR-12 |
| A-02 | En el primer despliegue se contemplará una única empresa emisora, parametrizable mediante configuración, dejando el diseño preparado para la inclusión de múltiples empresas en el futuro | Priorizar el desarrollo de la aplicación orientado a un solo cliente sin mantener los datos fijos en el código | FR-21, NFR-16 |
| A-03 | El módulo de presupuestos y objetivos se trabaja como una herramienta informativa sin que tenga impactar en la emisión de facturas | Cumplir la petición del cliente de ofrecer información del rendimiento sin modificar la facturación | FR-24, FR-25, NFR-18 |
| A-04 | Distinción entre la moneda de facturación y la moneda de reporting, gestionando los tipos mediante registros históricos de conversión | Garantizar la validez legal de las facturas emitidas y evitar que las variaciones alteren los importes registrados en estas | FR-29, FR-30, NFR-21 |
| A-05 | El sistema no incluirá funciones de prospección ni gestión de ventas, limitándose a clientes con estados que afectan a la facturación y el cobro | Limitar el desarrollo a la facturación, omitiendo el seguimiento de potenciales clientes interesados | FR-31 , RB-04 |
| A-06 | Se descarte el rol de gestoría como usuario directo del sistema en la primera versión, desarrollando la exportación de paquetes para cubrir la necesidad de su existencia | Limitar los permisos y evitar accesos globales a terceros no operativos | FR-37, RB-08 |
| A-07 | El cálculo de importes, fechas de vencimiento, retenciones y reglas de negocio se implementará mediante lógica de programación tradicional, excluyendo el uso de modelos de Inteligencia Artificial | Garantizar precisión matemática y legal en la facturación, evitando la incertidumbre o el coste por consumo de tokens | FR-20, FR-67, NFR-08, NFR-31
| A-08 | La arquitectura del sistema desacoplará la definición de planes, periodos, tarifas y sociedades emisoras, de manera que la incorporación de nuevos modelos de cobro o canales no requiera tener que reestructurar todo el código | Garantizar la gestión de futuros cambios | Sin referencia específica |
| A-09 | El sistema permitirá seleccionar impuestos configurables y registrar datos fiscales internacionales, sin integrar lógica de deducción automática de normativas fiscales de otros paises | Adaptar la plataforma a clientes internacionales sin sustituis las competencias de la gestoría externa | FR-46, NFR-35 |
| A-10 | El modelo permitirá vincular un mismo contacto a múltiples empresas y desactivar contactos sin aplicar borrado físico | Garantizar la trazabilidad histórica de envíos y cubrir casos de grupos empresariales o consultores externos sin duplicar fichas | FR-45, RB-13 |
| A-11 | La detección de cambio de tramo por facturación anual generará una propuesta de actualización que requerirá confirmación por parte de un responsable | Evitar cambios automáticos no deseados en la facturación de los clientes por discrepancias o datos externos mal interpretados | FR-48, RB-16 |
| A-12 | El envío de avisos por canales secundarios se modelará en la arquitectura mediante un adaptador desacoplado que simulará la entrega y gestión de estados sin requerir la contratación de un proveedor externo | Permitir la validación técnica del flujo de comunicaciones y consentimiento sin incurrir en costes de licencias o integraciones de terceros en el entorno académico | FR-59, NFR-38 |
| A-13 | Las alertas por desviaciones en el importe de la factura se evaluarán mediante la comparación porcentual configurable con una media histórica del cliente, descartando modelos probabilísticos o de Inteligencia Artificial | Cumplir el requisito de advertir al usuario sobre posibles errores de tecleo mediante una regla transparente, explicable y sin costes adicionales | FR-58, NFR-31 |
| A-14 | La integración con fuentes de cobro se modelará mediante conectores estandarizados que transforman cualquier entrada a un esquema unificado de movimientos | Garantizar la independencia respecto a las pasarelas y permitir añadir nuevos métodos de cobro sin modificar el motor principal | FR-53, NFR-06, A-08 |
| A-15 | El cálculo de ingresos en el dashboard se basará en la agregación lineal de las suscripciones activas vigentes, descartando modelos de estimación probabilística o Inteligencia Artificial | Proporcionar una métrica financiera transparente, fiable y de bajo coste computacional | FR-67, A-07 |
| A-16 | Ante peticiones de derecho de supresión, RGPD, el sistema anonimizará los datos personales de la ficha operativa sin eliminar los registros contables ni los logs de auditoría | Armonizar el derecho al olvido con el cumplimiento de las obligaciones legales de conservación contable y la trazabilidad del sistema | RB-10, RB-28, FR-75
| A-17 | Los fallos de infraestructura en conectores de terceros se aislarán mediante estados de entrega pendientes o fallidos sin interrumpir la creación válida de los documentos contables en el sistema | Evitar que la indisponibilidad de un servicio externo impida el correcto registro de operaciones financieras | FR-91, NFR-38, A-14 |

## 7. Dudas, ambigüedades y cuestiones pendientes

Se incluirán aquí aspectos de la información proporcionada por el cliente que sean
ambiguos, incompletos, contradictorios o que requieran aclaración.

| ID | Cuestión | Origen | Impacto | Estado / resolución |
|---|---|---|---|---|
| Q-01 | Definición de la regla de prorrateo en altas a mitad de mes | Entrevista | Alto | Resuelta: Se aplicará la regla de días reales sobre total de días del mes en curso |
| Q-02 | Tratamiento de deudas en solicitudes de baja comercial | Entrevista | Alto | Resuelta: La baja detiene la recurrencia pero mantiene el recobro de facturas previas |
| Q-03 | Fusión automática frente a manual al detectar clientes duplicados por identificador fiscal | Entrevista | Medio | Resuelta: Se prohíbe la fusión automática. El sistema avisará de la coincidencia y la operación deberá ser ejecutada y auditada manualmente por un Administrador |
| Q-04 | Tratamiento de pagos parciales o montos abonados de más en la pasarela o transferencia | Entrevista | Alto | Resuelta: No se considerará la factura como saldada. Se registrará un cobro parcial manteniendo la deuda restante o la diferencia para revisión manual |
| Q-05 | Comportamiento del motor de emisión automática tras una caída prolongada del servidor el día 1 de mes | Entrevista | Alto | Resuelta: El motor será idempotente y reanudará la tarea al recuperar el servicio, detectando e ignorando las facturas ya emitidas para evitar duplicados |
| Q-06 | Conservación visual de las plantillas e imagen corporativa en la regeneración de documentos PDF de facturas históricas | Entrevista | Medio | Resuelta: Los documentos históricos serán inmutables y conservarán la versión del documento e imagen corporativa vigentes en el momento exacto de su emisión |
| Q-07 | Tratamiento contable y operativo de facturas declaradas como deudas incobrables | Entrevista | Alto | Resuelta: El marcado como incobrable requerirá la aprobación administrativa y se diferenciará contablemente del estado Pagada, el cual exige verificación de cobro |
| Q-08 | Política de supresión de datos personales, RGPD, en relación con las obligaciones legales de conservación contable | Entrevista | Alto | Resuelta: Se aplicará la anonimización de la ficha del cliente en lugar del borrado físico, preservando la inmutabilidad de los documentos PDF emitidos y los registros de auditoría |
| Q-09 | Cobro ambiguo con candidatos de distintas carteras | Feedback de Alejandro | Alto | Resuelta para esta entrega: La alerta va a la bandeja de administración cuando los candidatos pertenecen a varias carteras o no hay un responsable único. Solo acceden roles administrativos autorizados; el movimiento queda pendiente de conciliación manual y se auditan el acceso y la asignación. |
| Q-10 | Entrega parcial a varios contactos activos | Feedback de Alejandro | Alto | Resuelta para esta entrega: El estado de entrega se calcula sobre los destinatarios previstos del registro de envío: ENTREGADA cuando todos confirman el PDF; PARCIAL cuando al menos uno lo confirma pero no todos; FALLIDA cuando ninguno lo confirma y todos los intentos han terminado sin entrega; PENDIENTE cuando ninguno lo ha confirmado y queda algún intento sin resolver. El aviso de WhatsApp no cuenta como entrega del PDF. |

## 8. Trazabilidad

La tabla permitirá comprobar la relación entre las necesidades de negocio,
los requisitos de usuario y los requisitos del sistema.

| Requisito de negocio | Requisito de usuario | Requisito funcional / no funcional |
|---|---|---|
| BR-01 | UR-01, UR-02 | FR-01, FR-05, FR-08, FR-09, NFR-05 |
| BR-02 | UR-02, UR-03 | FR-13, FR-17, FR-25, FR-41, NFR-01 |
| BR-03 | UR-01, UR-03 | FR-10, FR-26, RB-02, RB-03 |
| BR-04 | UR-01, UR-05 | FR-02, FR-08, RB-04, RB-05 |
| BR-05 | UR-01, UR-02 | FR-05, FR-06, RB-04 |
| BR-06 | UR-02, UR-03 | FR-40, FR-41, FR-42, NFR-28 |
| BR-07 | UR-03, UR-04 | FR-46, NFR-06, A-08, RB-15 |

## 9. Glosario

| Término | Definición |
|---|---|
| Idempotencia | Propiedad de una operación por la cual puede ejecutarse varias veces sin alterar el resultado más allá de la aplicación inicial |
| Prorrateo | Cálculo proporcional de la cuota de un servicio o suscripción cuando el periodo de uso no abarca el mes completo |
| Datos Sintéticos | Información generada mediante algoritmos o anonimización que simula datos reales para su uso seguro en entornos de prueba o desarrollo sin comprometer la privacidad |
| RGPD | Reglamento General de Protección de Datos (General Data Protection Regulation). Normativa europea que regula la privacidad, el tratamiento y la libre circulación de los datos personales, garantizando derechos como la minimización, el acceso y la supresión (derecho al olvido) |
| KPI | Indicador Clave de Rendimiento (Key Performance Indicator). Valor métrico cuantificable que mide el rendimiento y estado de los procesos del negocio (como facturación total, saldo pendiente o tiempo medio de cobro) mostrado en los paneles de control |
| UTC | Estándar horario primario por el cual el mundo regula los relojes y el tiempo, utilizado en bases de datos para registrar marcas temporales independientes de la zona horaria local |