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
| ... | ... | ... |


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
| UR-03 | Administrador | DisponerGestionar el acceso de los usuarios con el rol "Lector" y supervisar la totalidad de las facturas y clientes del sistema | Cliente / Entrevista |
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
| FR-01 | El sistema deberá permitir el inicio de sesión mediante correo elctrónico corporativo con el dominio @turbineh.com y contraseña | UR-01 |
| FR-02 | El sistema deberá permitir el alta, modificacióno y gestión de empresas cliente, incluyendo sus datos fiscales, información de contacto y la asignación a usuarios  | UR-03, UR-05 |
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
| FR-14 | El sistema deberá permitir al Superadmnistrado modificar la configuración interna de la aplicación, como la definición del plazo de pago | UR-04 |
| FR-15 | El sistema deberá gestionar y permitir al Superadministrador el acceso a copias de seguridad periódicas de las operaciones y movimientos realizados en la aplicación | UR-04 |
| FR-16 | El sistema deberá permitir la consulta del historial completo de facturuación y movimientos asociados a un cliente | UR-03, UR-04 |
| FR-17 | El sistema deberá permitir la busqueda y filtrado de facturas según su fecha de emisión, tipo (puntual o recurrente), estado de cobro o  actividad de la empresa | UR-02, UR-03 |
| FR-18 | El sistema deberá cerrar e invalidar automáticamente las sesionoes de usuario que permanezcan inactivas tras un periodo de tiempo predeterminado | UR-01 |
| FR-19 | El sistema deberá controlar y gestionar los intentos fallidos de inicio de sesión para moderar accesos no autorizados | UR-01 |
| FR-20 | El sistema deberá aplicar la lógica económica del negocio (prorrateo, generación mensual de idempotente, vencimientos, cálculo de impuestos, permisos, conciliación, cambios de estado) validando su ejecución mediante pruebas | UR-01, UR-03, UR-04 |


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
| NFR-03 | Seguridad | El sistema deberá garantizar la protección de los datos personales y fiscales, cumpliendo las restricciones de acceso | La información fiscal y de clientes estará protegida mediante el control de acceso según roles, impidiendo que ningún usuario acceda a clientes o facturas no autorizados |
| NFR-04 | Fiabilidad | El sistema deberá evitar la generación de facturas o avisos duplicados y mantener la trazabilidad de los cambios | Se garantizará la unicidad en los procesos de facturación para evitar emisiones o avisos duplicados y se registrará un historial de auditoría para cada cambio de estado o cobro |
| NFR-05 | Escalabilidad | El sistema deberá estar preparado para soportar el crecimiento de datos y usuarios sin necesitad de reestructurar la arquitectura | El diseño del software permitirá el aumento de clientes sin empeorar el tiempo de respuesta del sistema |
| NFR-06 | Mantenibilidad | El código, la arquitectura y las reglas del sistema deberán estar documentados para facilitar su evolución | La documentación permitirá realizar el mantenimiento preventido y la futura integración de nuevas funcionalidades o servicios externos |
| NFR-07 | Calidad | La lógica económica del sistema deberá estar validada mediante pruebas automatizadas | Las reglas financieras (prorrateos, , generación mensual idempotente, vencimientos, cálculo de impuestos, permisos, conciliación, cambios de estado) contarán con pruebas automáticas escritas en lenguaje comprensible dentro del departamento de administración |
| NFR-08 | Documentación | El sistema deberá contar con documentación técnica concisa y estructurada para el despliegue, mantenimiento y configuración de la aplicación | Se incluirán las instrucciones de configuración, despliegue, restauración de backups y especificación del modelo de datos y la API |
| NFR-09 | Documentación | El sistema deberá incluir una guía de usuario breve y orientada a tareas reales | La documentación de usuario estará estructurada como un manual centrado en trabajos habituales para consultas ágiles |
| NFR-10 | Despliegue | El sistema deberá desplegarse usando software libre o de acceso razonable y accesible |
| NFR-11 | Mantenibilidad | El sistema deberá mantener una separación entre el código fuente, la configuración y los secretos del código | Las credenciales, claves API y variables de entorno se gestionarán mediante archivos de configuración independientes
| NFR-12 | Despliegue | El sistema deberá contar con un proceso de despliegue automatizado y reproducible | La puesta en marcha de la web estará automatizada de modo que se pueda replicar en cualquier servidor sin depender del equipo local del desarrollo



## 5. Reglas de negocio

Reglas del dominio o de la organización que condicionan el comportamiento del sistema
pero que no representan por sí mismas una funcionalidad.

| ID | Regla |
|---|---|
| RB-01 | Jerarquia de permisos: El sistema implementará una estructura de permisos jerárquica e inclusiva de tres niveles, Lecto $\leftarrow$ Administrador $\leftarrow$ Superadministrador, donde cualquier rol de nivel superiro hereda automáticamente la totalidad de acciones de los roles inferiores |
| RB-02 | ... |


## 6. Suposiciones y decisiones de análisis

En esta sección se documentarán las decisiones tomadas por el equipo cuando la
información proporcionada por el cliente no sea suficiente para determinar unívocamente
un requisito.

| ID | Suposición o decisión | Justificación | Requisitos afectados |
|---|---|---|---|
| A-01 | Se realizará un esquema de trabajo con al menos dos entornos independientes: Desarrollo/Pruebas y Producción | Garantizar la estabilidad de la aplicación en producción, permitiendo validar y probar nuevas funcionalidades sin poner en riesgo los datos. | NFR-10, NFR-11, NFR-12 |
| A-02 | ... | ... | ... |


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
| BR-01 | UR-01 | FR-01, FR-02 |
| BR-02 | UR-03 | FR-07, NFR-02 |


## 9. Glosario

| Término | Definición |
|---|---|
| ... | ... |
