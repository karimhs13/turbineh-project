# Turbine · Resumen breve para el equipo


## ¿Qué aplicación nos piden?

Una **web interna**, independiente de Brain, para registrar clientes, emitir facturas y seguir cobros con poco trabajo manual. Debe funcionar bien en móvil y ordenador. Los clientes de Turbine reciben facturas y avisos, pero **no entran en la aplicación**. La aplicación **no cobra**: comprueba si se ha pagado. Para el proyecto se puede simular Stripe.

## Requisitos funcionales, agrupados por actor

**Personal de Turbine (todos los perfiles)**

| ID | Qué debe hacer | Origen de la información
| --- | --- | --- |
| RF-01  | Iniciar sesión con correo corporativo y contraseña; **la aplicación** valida el dominio ( @turbineh.com). | P124, P125, P138 |

**Empleado operativo** (sobre sus clientes asignados; el administrador también puede hacerlo sobre todos)

| ID | Qué debe hacer | Origen de la información
| --- | --- | --- |
| RF-02 | Dar de alta y editar empresas cliente, datos fiscales y contactos asignados. | P038, P107, P159 |
| RF-04 | Buscar clientes por ubicación, sector, favoritos o recientes. | P141, A11 |
| RF-18 | Buscar facturas por fecha, tipo o estado. |
| RF-05 | Crear facturas puntuales y suscripciones con una **factura nueva cada mes**. | P035, P038 (explícito), P159, P162 |
| RF-07 | Ajustar importes y actualizar el precio tras la revisión anual del tramo del cliente. | P035, P113, P114, P144, P146 |
| RF-08 | Generar y guardar el PDF con datos fiscales, IVA, numeración e imagen de Turbine. | P110, P111, P150, P218 |
| RF-12 | Corregir manualmente un estado de cobro y registrar el cambio. | P081, P149 |
| RF-13 | Registrar la solicitud de baja y parar nuevas mensualidades; completar la baja cuando no queden facturas pendientes, manteniendo entretanto su seguimiento. | P098, P154 |
| RF-17 | Acceder al historial de un cliente | A11 |

**Administrador**

| ID | Qué debe hacer | Origen de la información
| --- | --- | --- | 
| RF-03 | Crear usuarios y asignarles clientes. | P147 |
| RF-14 | Ver un panel global de facturado, cobrado y pendiente filtrado por semana, mes y año. | P103, P104 |
| RF-19 | Desactivar usuarios. | A11 |

**Responsable de configuración** (Superadministrador con permiso adicional)

| ID | Qué debe hacer | Origen de la información
| --- | --- | --- |
| RF-15 | Cambiar ajustes generales, como el plazo de pago habitual de cinco días. | P144 |
| RF-16 | Acceder a copias de seguridad periódicas de los movimientos realizados en la aplicación | P207, P208 |

**Aplicación y servicios colaboradores**

| ID | Quién colabora | Qué debe hacer | Origen de la información
| --- | --- | --- | --- | 
| RF-06 | Calendario de la aplicación | Generar la primera mensualidad proporcional y las siguientes el día 1 y que en el calendario se muestre solo las empresas asociadas a cada uno, todas en caso de administrador y super. | P212 |
| RF-09 | Servicio de correo | Enviar la factura y registrar el resultado para tener resguardo de que se ha enviado la factura. | P088, P110, P111 |
| RF-10 | Proveedor de cobros simulado | Informar si la factura está pagada, pendiente o vencida. | P039, P040 (explícito)|
| RF-11 | Consulta al calendario y servicio de correo | Enviar recordatorios, detenerlos tras el cobro y avisar al responsable. | P040 (parcial) |
| RF-20 | --- | Invalidar sesiones inactivas tras un periodo de tiempo. | A11 |
| RF-21 | --- | Gestionar intentos de login fallidos. | A11 |
| RF-22 | --- | Gestionar reglas económicas mediante pruebas: prorrateo, generación mensual idempontente, vencimientos, cálculo de impuestos, permisos, conciliación, cambios de estado. | A11 |

**Ojo:** el servicio de correo **no inicia sesión ni valida el dominio**. Puede enviar correos de recuperación de contraseña si esa función se añade, pero la entrevista no la confirmó para esta entrega.

## Requisitos no funcionales

| ID | Cómo debe ser | Origen de la información
| --- | --- | ---| 
| RNF-01 | **Rápida y sencilla:** operaciones habituales en pocos clics; objetivo orientativo de menos de un minuto. | P042, P043 (explícito), P216 |
| RNF-02 | **Responsive:** usable desde móvil, tableta y ordenador. | P045, P046 (explícito), P217 |
| RNF-03 | **Segura:** proteger datos personales y fiscales y respetar los permisos por cliente. | P135, P137, P219 |
| RNF-04 | **Fiable:** evitar facturas o avisos duplicados y conservar un historial de cambios. |
| RNF-05 | **Escalable:** pasar de pocos clientes a miles sin rehacer el sistema. | P170 |
| RNF-06 | **Documentada:** facilitar su mantenimiento y la futura integración real con pagos. |

## Actores y casos de uso del UML

- **Empleado operativo** (mejor nombre que «lector»): gestiona los clientes que tiene asignados, sus facturas y cobros. La aclaración final del cliente le permite **crear y editar**, además de consultar.
- **Administrador:** hace lo mismo con todos los clientes, gestiona usuarios y asignaciones, y ve el panel global.
- **Responsable de configuración:** administrador con permiso adicional para ajustes generales y consulta de actividad.
- **Servicio de correo y proveedor de cobros simulado:** sistemas externos para enviar avisos y comprobar pagos.

En el diagrama, agruparía los casos de uso en: **gestionar clientes, gestionar usuarios y asignaciones, emitir facturas, consultar facturas, enviar facturas, comprobar cobros, gestionar recordatorios, tramitar bajas, consultar panel y configurar el sistema**. El cliente de Turbine no necesita un actor con acceso a la web: recibe comunicaciones fuera de ella.

## Cuatro aclaraciones que conviene recordar

1. **Brain queda fuera del proyecto.** Esta es una aplicación administrativa separada.
2. **«Lector o Empleado operativo» no significa solo lectura.** Puede modificar lo que tenga asignado.
3. **Baja y deuda son cosas distintas.** Se dejan de generar facturas nuevas, pero se siguen las pendientes.
4. **Stripe real, WhatsApp, importación CSV y API externa** pueden quedar como ampliaciones. Para la entrega, basta demostrar bien el flujo principal con un simulador de cobros.

**Pendiente de confirmar:** calendario definitivo de recordatorios, reglas de precios y cómo corregir una factura ya emitida. La transcripción contiene respuestas contradictorias; este resumen sigue las aclaraciones finales del cliente.
