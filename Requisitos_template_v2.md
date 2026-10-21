# Requisitos

## 1. Contexto y alcance

### 1.1. Objetivo del sistema

El objetivo del sistema es automatizar la gestión de clientes, la generación de facturas y el seguimiento de sus pagos, eliminando los procesos manuales actuales.

La solución permitirá registrar clientes, emitir sus facturas recurrentes o puntuales y monitorizar de forma clara qué facturas están cobradas, pendientes o vencidas. Asimismo, enviará avisos y recordatorios automáticos de pago para agilizar el cobro y evitar errores en el seguimiento de los pagos.

### 1.2. Alcance

Descripción de qué responsabilidades corresponden al sistema y, cuando sea relevante,
qué elementos quedan explícitamente fuera de su alcance.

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
| Gestoría | Asesoría contable y fiscal externa a Turbineh | Recepción periódica de paquetes con facturas emitidas, rectificativas y resúmenes de cobro |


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
| FR-32 | El sistema deberá verificar la suficiencia de datos fiscales y de contacto del cliente antes de permitir la activación de cualquier suscripción o emisión facturas recurrentes | UR-01, UR-02, UR-03 |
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



## 5. Reglas de negocio

Reglas del dominio o de la organización que condicionan el comportamiento del sistema
pero que no representan por sí mismas una funcionalidad.

| ID | Regla |
|---|---|
| RB-01 | Jerarquia de permisos: El sistema implementará una estructura de permisos jerárquica e inclusiva de tres niveles, Lector $\leftarrow$ Administrador $\leftarrow$ Superadministrador, donde cualquier rol de nivel superiro hereda automáticamente la totalidad de acciones de los roles inferiores |
| RB-02 | Las reglas de alertas globales son de gestión exclusiva para los roles administrativos. Un usuario lector no podrá desactivar ni omitir recordatorios de impago salvo que cuente con un permiso explícito |
| RB-03 | Si la fecha programada para el envío de una notificación coincide con un fin de semana o festivo registrado en el calendario laboral del sistema, la acción se pospondrá al primer día laborable inmediatamente posterior |
| RB-04 | No se podrá activar la emisión de facturas recurrentes ni generar documentos de cobros para un cliente si carece de datos fiscales válidos o un contacto asignado |
| RB-05 | El sistema impedirá la eliminación del único contacto de facturación asociado a un cliente en estado activo, mostrando un mensaje al usuario |
| RB-06 | La cancelación de una suscripción o servicio recurrente no eliminará los procesos de cobro sobre las facturas emitidas y pendientes de pago |
| RB-07 | Un usuario no podrá aprobar sus propias solicitudes de facturación o modificación cuando el importe supere el umbral configurable por los administradores |
| RB-08 | Una vez cerrado un periodo mensual o trimestral, no se permitirán altas, modificaciones o anulaciones sobre los elementos económicos. Su reapertura requerirá autorización del Superadministrador y un registro del motivo en la auditoría |
| RB-09 | El canal de contacto operativo, email de facturación, no se utilizará para comunicaciones comerciales. Las comunicaciones por canales alternativos requerirán el registro explícito del consentimiento del cliente |
| RB-10 | La anonimización o supresión de la ficha de un cliente en cumplimiento de las normativas de privacidad no alterará ni invalidará las facturas históricas emitidas, conservando los documentos PDF originales e importes fijados |
| RB-11 | Si un cliente presenta inconsistencias en la ejecución de la recurrencia, la generación de su factura se pausará y se redirigirá a la bandeja de incidencias del Administrador con el motivo correspondiente |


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
| A-07 | El cálculo de importes, fechas de vencimiento, retenciones y reglas de negocio se implementará mediante lógica de programación tradicional, excluyendo el uso de modelos de Inteligencia Artificial | Garantizar precisión matemática y legal en la facturación, evitando la incertidumbre o el coste por consumo de tokens | 
| A-08 | La arquitectura del sistema desacoplará la definición de planes, periodos, tarifas y sociedades emisoras, de manera que la incorporación de nuevos modelos de cobro o canales no requiera tener que reestructurar todo el código | Garantizar la gestión de futuros cambios |




## 7. Dudas, ambigüedades y cuestiones pendientes

Se incluirán aquí aspectos de la información proporcionada por el cliente que sean
ambiguos, incompletos, contradictorios o que requieran aclaración.

| ID | Cuestión | Origen | Impacto | Estado / resolución |
|---|---|---|---|---|
| Q-01 | ... | Entrevista | ... | Pendiente |
| Q-02 | ... | ... | ... | Resuelta: ... |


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