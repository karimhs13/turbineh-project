# Turbine: requisitos revisados y clasificados

Fecha: 17 de octubre de 2026. Base: los 47 RF y 17 RNF de la primera versión del equipo.


## Requisitos funcionales, agrupados por actor

**Personal de Turbine (todos los perfiles)**

| ID | Qué debe hacer | Origen de la información |
| --- | --- | --- |
| RF-SEG-01 | **Acceso corporativo sin autorregistro [Corrección alta].** El sistema debe permitir iniciar sesión con correo del dominio corporativo autorizado y contraseña a usuarios internos habilitados. No debe existir autorregistro: el superadministrador o un administrador con permiso crea o invita usuarios. Debe permitir desactivar cuentas sin borrar la autoría de sus acciones y recuperar la contraseña mediante enlaces con fecha de vencimiento. | [35][48] — transcripción original y ampliada |
| RF-SEG-02 | **Roles y permisos.** El sistema debe distinguir superadministración con configuración profunda, administración con capacidades de operación y gestión según permisos, y usuarios operativos que trabajan sobre lo asignado. Debe existir un modelo coherente de autorización. | [49][50] — transcripción original y ampliada |
| RF-SEG-06 | **Sesiones.** El sistema debe permitir cerrar sesión, expirar las sesiones tras inactividad razonable e invalidar las sesiones activas de una cuenta desactivada. | [54] — transcripción ampliada |

**Empleado operativo (sobre sus clientes asignados)**

| ID | Qué debe hacer | Origen de la información |
| --- | --- | --- |
| RF-CLI-01 | **Registro de clientes y datos fiscales.** El sistema debe permitir registrar y gestionar empresas cliente, distinguiendo su nombre comercial de su razón social y almacenando identificador fiscal, domicilio fiscal, país, moneda acordada y datos de contacto. Debe permitir su clasificación por sector y ubicación, sin asumir que todos los identificadores fiscales y direcciones tienen formato español. | [8] — transcripción original y ampliada |
| RF-CLI-02 | **Contactos múltiples e histórico.** El sistema debe permitir asociar varios contactos a una empresa y marcarlos como inactivos sin perder el histórico. Debe conservar los destinatarios utilizados en cada envío aunque después cambien los contactos actuales. | [8][9] — transcripción ampliada |
| RF-CLI-03 | **Suscripciones comerciales.** El sistema debe registrar la relación comercial recurrente con fecha de inicio, plan o servicio, tarifa acordada, condiciones de pago y responsable interno. La suscripción mensual y las facturas generadas son conceptos distintos; no se establece permanencia anual. | [11] — transcripción original y ampliada |
| RF-CLI-04 | **Cálculo y previsualización del prorrateo.** Al iniciar el servicio durante un mes, el sistema debe calcular la parte proporcional hasta final de mes y mostrarla antes de confirmar el alta. La mensualidad normal siguiente comienza el día uno. Alejandro también menciona inicio futuro y excepción comercial explícita sin prorrateo. | [12] — transcripción original y ampliada |
| RF-CLI-05 | **Revisión anual de rangos.** El sistema debe identificar las revisiones anuales de facturación pendientes, permitir disponer del dato verificado, proponer el rango correspondiente y requerir validación humana antes de cambiar la cuota. Debe registrar aprobador, fecha y precio anterior/nuevo. El cambio tiene fecha de efecto y no cambia meses anteriores. | [13] — transcripción original y ampliada |
| RF-CLI-06 | **Excepciones comerciales y descuentos.** El sistema debe permitir proponer descuentos temporales, gratuidad acordada y precios especiales, sometiendo los cambios económicos sensibles a aprobación según reglas y umbrales configurables. | [16][17] — transcripción ampliada |
| RF-CLI-07 | **Pausas y bajas [Corrección alta].** **Pausa:** el sistema debe permitir registrar una pausa temporal con motivo, fecha de inicio y fecha prevista de reactivación **si se conoce**. Durante la pausa no debe generar las mensualidades correspondientes, pero debe conservar el seguimiento de deudas anteriores. Al llegar la fecha prevista debe avisar al responsable y respetar la política configurada cuando esta exija confirmación para reactivar.<br><br>**Baja:** el sistema debe permitir recibir o registrar una solicitud de baja y consultar las obligaciones pendientes. Desde la fecha efectiva de baja debe cesar la generación de nuevas mensualidades, aunque exista deuda anterior, manteniendo su recobro.<br><br>Se mantienen ambas funciones bajo el ID original para conservar trazabilidad; se describen por separado para no confundir sus efectos. | [18][19] — transcripción original y ampliada |
| RF-CLI-08 | **Duplicados y reactivación.** El sistema debe advertir de posibles duplicados por identificador fiscal y permitir reactivar una ficha histórica cuando corresponda a la misma entidad y su conservación sea procedente. La detección no debe fusionar empresas automáticamente. | [20][21] — transcripción ampliada |
| RF-CLI-09 | **Búsqueda y etiquetas.** El sistema debe permitir buscar clientes por nombre comercial, razón social, identificador fiscal o contacto y filtrarlos por ubicación y sector. Alejandro plantea etiquetas organizativas, como estratégico o riesgo de cobro, que no deben sustituir estados derivados de facturas. | [22][23] — transcripción original y ampliada |
| RF-FAC-02 | **Facturas puntuales y catálogo.** El sistema debe permitir crear facturas puntuales con varias líneas y utilizar conceptos frecuentes de un catálogo ligero. Cada línea puede incluir concepto, cantidad, precio unitario, descuento e impuesto. La descripción y el precio pueden ajustarse al preparar la factura. | [26][27] — transcripción original y ampliada |
| RF-FAC-04 | **Ciclo de vida de facturas [Corrección alta].** El sistema debe representar la preparación, aprobación cuando corresponda, emisión y envío de una factura y permitir conocer su vencimiento, situación de cobro, seguimiento de disputa, anulación o rectificación cuando corresponda. Debe impedir alteraciones silenciosas de una factura emitida.<br><br>Los nombres citados por Alejandro, incluidos borrador y aprobada/lista para emitir, son situaciones que deben analizarse; **no forman una lista cerrada ni una secuencia exclusiva confirmada por el cliente**. | [30] — transcripción ampliada |
| RF-FAC-05 | **Vista previa, validación y advertencias [Corrección alta].** El sistema debe mostrar una vista previa antes de emitir. Si faltan datos fiscales imprescindibles, debe bloquear la emisión e indicar los ausentes. Si el importe se desvía de forma inusual del patrón del cliente, debe generar una advertencia mediante una regla configurable; esta advertencia **no implica siempre bloqueo**. Las reglas de aprobación económica se aplican según RF-FAC-08. | [31] — transcripción ampliada |
| RF-FAC-06 | **PDF corporativo.** El sistema debe generar automáticamente un PDF de factura consistente con la identidad corporativa y sus datos: numeración, fechas, líneas, bases, impuestos, total, condiciones de pago, datos fiscales y contacto de soporte. Debe conservar el PDF original emitido o permitir su reproducción consistente pese a posteriores cambios de imagen o plantilla. | [32] — transcripción original y ampliada |
| RF-COB-02 | **Conciliación automática y manual [Corrección alta].** El sistema debe intentar asociar movimientos de pago con facturas utilizando la información disponible del movimiento, como importe, fecha, moneda, concepto y referencia. Una coincidencia clara debe proponerse o asociarse automáticamente según la política definida; las coincidencias dudosas o movimientos sin referencia suficiente deben quedar para revisión manual, conservando trazabilidad.<br><br>Para la práctica se prioriza Stripe simulado. El diseño debe permitir incorporar otras fuentes posteriormente, sin exigir por este requisito conexiones reales con Stripe, Revolut y entidades bancarias. No se fija aquí un algoritmo de asociación no acordado. | [39] — transcripción ampliada |
| RF-COB-03 | **Diferencias de importe.** El sistema debe detectar cobros inferiores o superiores al importe esperado y señalar la diferencia para revisión, sin dar por correctamente saldada una factura ignorando esa diferencia. Esta necesidad no introduce el pago fraccionado como modalidad comercial. | [40] — transcripción original y ampliada |
| RF-COB-04 | **Reversión de asociaciones de pagos.** El sistema debe permitir revertir una asociación de pagos incorrecta conservando el evento original, quién o qué regla la realizó, quién la revirtió y el motivo de la reversión. | [40] — transcripción ampliada |
| RF-NOT-01 | **Envío automático de facturas [Corrección alta].** El sistema debe enviar automáticamente la factura emitida en PDF cuando corresponda según su ciclo de vida y las reglas aplicables, una vez obtenida la aprobación cuando sea necesaria. El canal por defecto es el correo electrónico al contacto de facturación.<br><br>La mera creación de un borrador no debe desencadenar el envío. Cada intento debe registrar canal, destinatario, fecha y resultado; un fallo debe permitir reintentar sin crear otra factura. | [42] — transcripción original y ampliada |
| RF-NOT-02 | **Errores de entrega.** El sistema debe detectar y registrar rebotes, avisar al responsable del cliente y permitir corregir el contacto y reenviar. Un rebote no debe figurar como notificación correcta y deben distinguirse el envío original y sus reintentos. | [42] — transcripción ampliada |
| RF-NOT-03 | **Recordatorios y recobro [Corrección alta].** El sistema debe enviar recordatorios previos, al vencimiento y posteriores ante impago según plazos y cadencias configurables por el superadministrador. Las condiciones de pago pactadas con un cliente prevalecen sobre el vencimiento general.<br><br>La pauta habitual descrita por Alejandro es factura, aviso alrededor del día tres, vencimiento por defecto a cinco días y posteriores avisos cada dos o tres días. Estos valores no se tratan como días fijos del mes ni como una política invariable para todos los clientes. El flujo debe detenerse al detectarse o validarse el pago y respetar las intervenciones autorizadas, incluida la pausa de RF-NOT-04. | [43] — transcripción original y ampliada |
| RF-NOT-04 | **Pausa de recordatorios.** El sistema debe permitir suspender temporalmente los recordatorios de una factura con motivo y fecha de revisión, manteniendo visible internamente que sigue pendiente y que debe revisarse al terminar la pausa. | [44] — transcripción ampliada |
| RF-NOT-05 | **Avisos internos.** El sistema debe disponer de avisos internos sobre eventos relevantes, como pago confirmado, vencimiento, rebote, revisión pendiente o aprobación. El responsable recibe los correspondientes a sus clientes; el administrador puede ver la bandeja global. Debe distinguirse entre leer una notificación y atender o resolver el asunto. | [45][46] — transcripción original y ampliada |
| RF-NOT-06 | **Incidencias internas.** El sistema debe permitir abrir incidencias administrativas asociadas a un cliente y opcionalmente a una factura, con responsable, estado, prioridad y seguimiento de su resolución. No se trata de un portal de soporte para clientes externos. | [23] — transcripción ampliada |
| RF-NOT-07 | **Comentarios y menciones.** El sistema debe permitir comentarios internos asociados a elementos concretos del trabajo administrativo y menciones que notifiquen a otros usuarios. Los comentarios no se envían automáticamente al cliente y deben respetar las restricciones de acceso correspondientes. | [47] — transcripción ampliada |
| RF-SEG-05 | **Concurrencia de edición.** El sistema debe detectar o impedir que una edición sobrescriba silenciosamente cambios de otra persona sobre el mismo elemento. Numeración, asociación de pagos y operaciones con dinero críticas deben mantener consistencia bajo varios usuarios a la vez. | [53] — transcripción ampliada |
| RF-INF-01 | **Trabajo diario.** El sistema debe presentar las tareas inmediatas del ámbito del usuario, como facturas por vencer o vencidas, pagos por asociar, problemas de entrega, aprobaciones y revisiones pendientes, con acceso al elemento correspondiente para resolverlo. | [46] — transcripción ampliada |
| RF-INF-03 | **Informes y exportación.** El sistema debe permitir filtrar informes por periodo, cliente, responsable, país, sector, estado y tipo de factura, y moneda cuando tenga sentido, y exportar resultados a CSV e informes legibles a PDF respetando los permisos del usuario. | [56][57] — transcripción ampliada |
| RF-INF-04 | **Importación CSV de clientes.** El sistema debe permitir importar clientes desde CSV, previsualizar datos, mapear columnas y detectar errores y duplicados antes de confirmar. La operación debe registrar creados, actualizados, rechazados y motivos, según la política de importación definida. | [22][58] — transcripción original y ampliada |

**Administrador**

| ID | Qué debe hacer | Origen de la información |
| --- | --- | --- |
| RF-FAC-07 | **Facturas rectificativas.** Para corregir un error económico de una factura emitida o devolver parte de su importe, el sistema debe disponer de un flujo de rectificación vinculado al documento original, con permiso administrativo y aprobación según importe. Debe impedir la alteración silenciosa del documento histórico y considerar los documentos relacionados al calcular el saldo. | [29][33] — transcripción ampliada |
| RF-FAC-08 | **Aprobación de operaciones sensibles [Corrección alta].** El sistema debe dejar pendientes de aprobación, antes de enviarlas, las facturas afectadas por modificaciones manuales de importe, descuentos extraordinarios, vencimientos fuera de lo habitual o importes puntuales elevados según reglas configuradas. Debe explicar el motivo y mostrar al solicitante si la petición está pendiente, aprobada o rechazada, con el comentario del aprobador.<br><br>Las facturas recurrentes normales derivadas de suscripciones ya aprobadas no requieren una nueva aprobación manual cada mes. Cuando la regla exija separación de funciones, el solicitante no debe aprobar su propia solicitud. Un administrador debe poder reasignar una aprobación o gestionar un suplente, dejando registro. | [17][34] — transcripción ampliada |
| RF-FAC-09 | **Importación histórica de facturas.** Como necesidad expresada para una **migración futura**, se contempla importar facturas históricas marcándolas como migradas, conservando su número y documento original si está disponible, sin consumir numeración nueva ni enviar automáticamente correos al cliente por importarlas. | [35] — transcripción ampliada |
| RF-FAC-10 | **Cierre administrativo de periodos [Corrección alta].** El sistema debe permitir a un administrador autorizado cerrar administrativamente un mes o trimestre. En un periodo cerrado debe impedir cambios ordinarios en elementos económicos, salvo mediante un procedimiento excepcional auditado. La reapertura requiere permiso superior y motivo. Este cierre no implica bloquear cualquier modificación operativa ni implementar contabilidad completa. | [36] — transcripción ampliada |
| RF-COB-05 | **Deuda incobrable.** El sistema debe permitir una decisión administrativa controlada para cancelar o considerar incobrable una deuda, con motivo y aprobación, sin presentarla como pagada si no existe un cobro detectado o validado. El tratamiento puede requerir un documento adicional según lo que determine gestoría. | [37] — transcripción ampliada |
| RF-SEG-03 | **Asignación por cliente.** El sistema debe permitir a los administradores asignar y desasignar clientes a usuarios operativos, limitando su acceso y gestión al ámbito autorizado. La reasignación conserva la autoría histórica y permite al nuevo responsable heredar las tareas pendientes. | [51][52] — transcripción original y ampliada |
| RF-SEG-04 | **Delegación temporal.** El sistema debe permitir a un administrador delegar clientes durante un intervalo sin perder la asignación principal. La delegación debe vencer al finalizar y no debe requerir compartir credenciales. | [53] — transcripción ampliada |
| RF-INF-02 | **Dashboard financiero.** El sistema debe ofrecer a administradores un panel con facturado, cobrado, pendiente, vencido, evolución e ingresos recurrentes y puntuales, con periodos como semana, mes, trimestre y año. Las cifras deben poder explicarse y relacionarse con los datos que las componen. | [29] — transcripción original y ampliada |
| RF-INF-05 | **Paquetes para gestoría.** El sistema debe permitir generar un paquete mensual o trimestral para gestoría con listado de facturas emitidas, rectificativas, cobros y PDFs o un ZIP organizado. Debe registrar generación, periodo y versiones cuando se regenere el paquete. | [59] — transcripción ampliada |
| RF-CFG-04 | **Salud de procesos.** El sistema debe ofrecer una pantalla sencilla con última generación recurrente, cola de correos, errores recientes de integración y último backup correcto. Las ejecuciones automáticas deben registrar resultados y fallos para que estos no pasen inadvertidos. | [38][64] — transcripción ampliada |

**Responsable de configuración (superadministrador)**

| ID | Qué debe hacer | Origen de la información |
| --- | --- | --- |
| RF-FAC-03 | **Numeración y series [Corrección alta].** El sistema debe asignar al emitir cada factura una serie y un número correlativo, único dentro de esa serie, evitando duplicidades incluso con emisiones simultáneas. El superadministrador configura las series. Un reintento de envío debe conservar la factura y su numeración, sin crear otra factura. Alejandro aclara que un borrador no consuma número definitivo y contempla series adicionales como posibilidad. | [28][29] — transcripción original y ampliada |
| RF-CFG-01 | **Parámetros globales.** El sistema debe permitir la configuración autorizada de plazos generales, recordatorios, series, datos fiscales del emisor, impuestos y umbrales de aprobación. Alejandro también expresa la configuración de rangos y tarifas, dominio permitido, logo y plantilla, monedas y políticas de automatización, sin reescribir facturas emitidas por cambios posteriores. | [13] — transcripción ampliada |
| RF-CFG-02 | **Plantillas en español e inglés.** El sistema debe permitir editar plantillas de comunicación con variables y preparar al menos español e inglés para las plantillas principales. Debe permitir elegir idioma por cliente o contacto y advertir de variables ausentes en la previsualización. | [62][63] — transcripción ampliada |
| RF-CFG-03 | **Prueba y previsualización.** El sistema debe permitir enviar comunicaciones de prueba y previsualizar el calendario de recordatorios antes de activar cambios de automatización. Alejandro plantea un entorno de pruebas o una forma de simular esas operaciones. | [62] — transcripción ampliada |

**Aplicación y servicios colaboradores**

| ID | Quién colabora | Qué debe hacer | Origen de la información |
| --- | --- | --- | --- |
| RF-FAC-01 | Calendario y generación de facturas | **Generación mensual recurrente.** El sistema debe generar automáticamente una factura nueva el día uno de cada mes a partir de las suscripciones que deban facturarse, respetando inicio, pausas y baja efectiva. La recurrencia no consiste en reenviar cada mes una misma factura. | [12] — transcripción original y ampliada |
| RF-COB-01 | Integración de pagos simulada | **Integración simulada de pagos.** El sistema debe permitir consultar pagos y recibir eventos de pago de una integración simulada de Stripe. La aplicación comprueba y sigue los cobros; no actúa como pasarela para ejecutarlos. | [37][38] — transcripción original y ampliada |
| RF-COB-06 | API externa | **Consulta externa de obligaciones pendientes.** El sistema debe ofrecer una consulta por API que, dado un identificador de cliente, indique si existen obligaciones pendientes y devuelva el detalle mínimo autorizado. La API debe respetar las reglas de negocio y permisos de la aplicación. | [19][41] — transcripción original y ampliada |

## Requisitos no funcionales

| ID | Cómo debe ser | Origen de la información |
| --- | --- | --- |
| RNF-REN-01 | **Respuesta fluida [Corrección alta].** Las búsquedas y aperturas habituales deben ofrecer una respuesta fluida, prácticamente inmediata en una conexión normal, con miles de clientes. El umbral cuantitativo y el escenario de medición quedan pendientes de validar. **No se atribuye a Alejandro el límite de dos segundos.** | [65][66] — transcripción ampliada |
| RNF-REN-02 | **Operaciones pesadas.** Las operaciones pesadas deben ejecutarse en segundo plano sin congelar la interfaz y permitir continuar trabajando. Deben ofrecer estado o progreso, persistir al cerrar la pestaña y avisar cuando estén listas. | [66][67] — transcripción ampliada |
| RNF-REN-03 | **Precisión monetaria.** Los cálculos monetarios deben preservar la precisión decimal y producir totales consistentes entre datos guardados, PDF y dashboard. Las reglas de redondeo deben documentarse. | [68] — transcripción ampliada |
| RNF-USA-01 | **Uso multidispositivo.** La aplicación web debe ser adaptable y usable desde ordenador, tableta y navegadores actuales de Android e iOS. Alejandro identifica tareas móviles de consulta, aprobación urgente, revisión de pagos e impagos e incidencias. | [39] — transcripción original y ampliada |
| RNF-USA-02 | **Rapidez de las tareas habituales.** Las tareas administrativas habituales deben realizarse con pocos clics y con el objetivo de menos de un minuto. La evaluación de usabilidad debe aclarar usuario, tarea y condiciones de medida. | [37] — transcripción original y ampliada |
| RNF-USA-03 | **Accesibilidad.** La interfaz debe ofrecer etiquetas claras, contraste adecuado, navegación por teclado, uso con zoom y controles que no dependan de pasar el ratón por encima, con errores comprensibles. | [69][72] — transcripción ampliada |
| RNF-USA-04 | **Consistencia y errores claros.** La interfaz debe mantener comportamiento y disposición previsibles para acciones equivalentes y presentar errores en lenguaje de negocio, sin exponer información técnica sensible. | [73][74] — transcripción ampliada |
| RNF-SEG-01 | **Protección de datos [Corrección alta].** El sistema debe proteger datos personales, fiscales y documentos mediante control de acceso, comunicaciones cifradas y políticas de minimización y conservación. Las contraseñas no deben almacenarse en texto plano. La eliminación o ocultar datos personales cuando proceda debe considerar datos activos, históricos y copias de seguridad, sin que una baja comercial borre automáticamente documentación que deba conservarse.<br><br>La exigencia de cifrar en reposo todos los datos fiscales y personales se conserva como propuesta separada; **no se presenta como obligación expresamente dictada por Alejandro**. | [69] — transcripción original y ampliada |
| RNF-SEG-02 | **Secretos fuera del código.** Las credenciales y secretos de integraciones deben mantenerse separados del código y fuera del repositorio. | [75] — transcripción ampliada |
| RNF-SEG-03 | **Acceso autorizado a documentos [Corrección alta].** Solo los usuarios autenticados y autorizados deben poder descargar documentos de su ámbito. Los documentos sensibles no deben quedar expuestos mediante URLs públicas adivinables. **Si se generan enlaces temporales, deben vencer**; su utilización obligatoria y el mecanismo de tokens no se consideran decisiones ya fijadas por el cliente. | [75] — transcripción ampliada |
| RNF-DIS-01 | **Recuperación sin duplicar facturas.** La generación mensual debe poder recuperarse tras una caída, detectar emisiones pendientes y reintentarse sin perder ni duplicar facturas. | [25][76] — transcripción ampliada |
| RNF-DIS-02 | **Eventos de pago repetidos.** Recibir varias veces el mismo evento de pago no debe producir cobros duplicados. | [36][37] — transcripción ampliada |
| RNF-DIS-03 | **Aislamiento de fallos.** Un fallo de procesamiento de un cliente no debe detener el resto de la ejecución automática. Las excepciones deben quedar identificadas para su resolución. | [25][64] — transcripción ampliada |
| RNF-ESC-01 | **Crecimiento del sistema.** El sistema debe poder crecer a miles de clientes, cientos de miles de facturas históricas y decenas o centenares de usuarios internos sin rehacer el modelo, manteniendo el comportamiento de rendimiento que se acuerde. | [76][77] — transcripción original y ampliada |
| RNF-ESC-02 | **Independencia respecto a Brain.** La aplicación administrativa debe poder funcionar independientemente de Brain, incluso si este cambia o desaparece, sin impedir una futura comunicación mediante API. | [38][78] — transcripción original y ampliada |
| RNF-MAN-01 | **Auditoría protegida.** Las acciones críticas deben dejar rastro que permita conocer qué ocurrió y quién lo hizo. La auditoría no debe permitir reescribir el pasado; el superadministrador puede consultarla y filtrarla. Deben contemplarse los cambios relevantes en clientes, facturas, cobros, asignaciones, aprobaciones y configuración. | [57][79] — transcripción ampliada |
| RNF-MAN-02 | **Copias y restauración.** El sistema debe contar con copias automáticas de datos y documentos, una política definida y un mecanismo de restauración cuya recuperación se demuestre. | [75] — transcripción ampliada |

## Actores y casos de uso del UML

- **Empleado operativo:** gestiona los clientes asignados y sus operaciones según permisos.
- **Administrador:** gestiona asignaciones, aprobaciones, operaciones y consultas globales autorizadas.
- **Superadministrador:** administra la configuración global y las series.
- **Servicios colaboradores:** calendario de facturación, integración simulada de pagos y API externa.

La agrupación identifica actores del sistema; no fija por sí sola una matriz exhaustiva de permisos. El cliente de Turbine recibe facturas y comunicaciones, pero no inicia sesión en esta aplicación interna.

## 2. Interpretaciones del equipo

Aquí se recogen las ideas de la v1 que añaden algo o deciden un detalle que Alejandro no cerró. El equipo puede aceptarlas, cambiarlas o quitarlas; **no se presentan como decisiones aprobadas por Alejandro**.

### I-01. Agrupación exacta de los campos

**Relacionado:** RF-CLI-01. Separar país como dato comercial y moneda como dato fiscal es vuestra organización. Alejandro exige almacenar esos datos y diferenciar identidad comercial/fiscal, pero no dicta esa clasificación campo por campo. La estructura definitiva debe documentarse sin atribuírsela literalmente.

### I-02. Periodos de prueba

**Relacionado:** RF-CLI-06. La v1 incluye periodos de prueba; la fuente habla de descuentos, primer mes gratuito y precios pactados. Una prueba comercial con reglas de duración, activación o conversión automática amplía lo expresado. Puede mantenerse como propuesta, no como función confirmada.

### I-03. Series diferenciadas obligatorias

**Relacionado:** RF-FAC-03. La v1 concreta el soporte de series diferenciadas para ordinarias y rectificativas. Alejandro pide configuración y unicidad dentro de la serie y contempla otra serie como posibilidad; no se deduce una obligación de activar siempre ambas. Su necesidad concreta debe decidirse con las reglas aplicables de gestoría.

### I-04. Representación de estados

**Relacionado:** RF-FAC-04. La lista plana de estados de la v1 es una propuesta de modelado, no una enumeración cerrada dictada por Alejandro. **Propuesta surgida en la revisión:** separar estado documental, cobro y entrega/disputa para representar situaciones simultáneas. Esa organización tampoco se atribuye a Alejandro ni se da aquí por aprobada por el equipo; su modelo definitivo está en D-07.

### I-05. Bloqueo automático por cualquier importe anómalo

**Relacionado:** RF-FAC-05. La v1 convierte desviación en bloqueo hasta confirmación. Alejandro pide advertencia configurable y admite casos en que no bloquea. Solo puede añadirse un bloqueo si una regla de aprobación o política acordada lo justifica; no debe aplicarse como regla universal.

### I-06. IBAN obligatorio en el PDF

**Relacionado:** RF-FAC-06. La v1 lo incluye, pero las transcripciones no lo exigen expresamente. Puede proponerse dentro del formato acordado de factura, sin presentarlo como un campo dictado en la entrevista.

### I-07. “Congelar” la factura pendiente de aprobación

**Relacionado:** RF-FAC-08. La aprobación antes del envío está expresada; el bloqueo de todos los campos, el instante de emisión y la edición permitida durante la espera no están definidos con esa precisión. Es necesario decidir el comportamiento, no mantener “congelar” como regla ambigua.

### I-08. Algoritmo y conexiones bancarias

**Relacionado:** RF-COB-02. Emparejar siempre automáticamente por importe, referencia o fecha, con un orden o tolerancias concretos, es una elección de diseño. Exigir conexión real con las tres fuentes citadas ampliaría el alcance. La fuente deja que una coincidencia clara se proponga o concilie según política.

### I-09. Ajuste contable concreto al declarar incobrable

**Relacionado:** RF-COB-05. Registrar un ajuste de saldo mediante un mecanismo contable determinado no está definido. Sí lo están motivo, aprobación y distinción respecto a un cobro. Gestoría debe aclarar documentos y efecto económico.

### I-10. Jerarquía de permisos estrictamente heredada

**Relacionado:** RF-SEG-02. Los tres perfiles están respaldados; que cada nivel herede automáticamente todas las facultades del inferior no está especificado. La separación de funciones en aprobaciones debe respetarse aunque el usuario tenga privilegios elevados.

### I-11. Bloqueo como mecanismo de varios usuarios a la vez

**Relacionado:** RF-SEG-05. La propiedad exigida es evitar sobrescrituras silenciosas y mantener consistencia. Un bloqueo es una alternativa; detección de conflicto es otra. No hay tecnología o mecanismo único fijado.

### I-12. Configuración del tiempo de inactividad

**Relacionado:** RF-SEG-06. La v1 habla de periodo “programado”. Alejandro pide expiración razonable, pero no obliga a una pantalla que permita cambiar ese valor. El tiempo y su gestión son decisiones pendientes.

### I-13. Tasa de impagos como KPI

**Relacionado:** RF-INF-02. Está en vuestra propuesta, pero no se exige con ese nombre en el listado del dashboard. Puede mantenerse como indicador propuesto, con fórmula y periodo acordados. No debe confundirse con el importe vencido, que sí está expresamente mencionado.

### I-14. Resumen de IVA en el paquete de gestoría

**Relacionado:** RF-INF-05. Es un componente añadido por la v1. La fuente enumera emitidas, rectificativas, cobros y PDFs/ZIP; el resumen fiscal adicional debe acordarse, sin suponer que se exige una función de declaración tributaria.

### I-15. Respuesta inferior a dos segundos

**Relacionado:** RNF-REN-01. Se conserva como **objetivo cuantitativo propuesto por la v1**, pendiente de validar. No es una cifra expresada por Alejandro ni se considera automáticamente aceptada por conservarla en este registro.

### I-16. Tipos de datos exactos

**Relacionado:** RNF-REN-03. La precisión decimal y la coherencia de totales son explícitas; escoger un tipo de almacenamiento o representación concreto pertenece al diseño. La decisión debe garantizar la propiedad y documentar redondeos.

### I-17. Formularios visualmente idénticos

**Relacionado:** RNF-USA-04. La v1 pide identidad visual entre todos los formularios. Alejandro pide consistencia para reducir errores, compatible con adaptar cada tarea. No es obligatorio que todos tengan exactamente la misma composición.

### I-18. Cifrado en reposo de todos los datos

**Relacionado:** RNF-SEG-01. Es una propuesta de protección de la v1. Alejandro pide protección, comunicaciones cifradas y contraseñas no almacenadas en texto plano; no fija explícitamente cifrado en reposo de cada dato personal/fiscal ni un mecanismo para ello.

### I-19. Tokens y enlaces temporales como única descarga

**Relacionado:** RNF-SEG-03. La v1 hace obligatorio ese mecanismo. La fuente obliga a autenticar y autorizar; la fecha de vencimiento es obligatoria **si se utilizan enlaces temporales**. La elección del mecanismo queda abierta.

### I-20. Ausencia absoluta de degradación

**Relacionado:** RNF-ESC-01. “Sin degradación” para cualquier carga no es un compromiso medible de la fuente. Debe sustituirse por crecimiento y rendimiento aceptable en un escenario acordado, sin inventar una cantidad de usuarios simultáneos.

### I-21. Tabla de auditoría y valores anterior/nuevo universales

**Relacionado:** RNF-MAN-01. Una tabla concreta es una decisión de almacenamiento. Conservar precios anterior/nuevo está expresado para revisión de tarifas; extenderlo a todas las acciones es una propuesta del equipo, que debe adaptarse al tipo de evento y a la privacidad. No todas las acciones tienen un “valor anterior” comparable.

## 3. Decisiones que quedan pendientes

Cada entrada indica qué falta y quién debería intervenir. “Equipo” identifica una decisión de análisis o diseño; “Alejandro/gestoría” identifica una regla de negocio o criterio que no se puede atribuir al cliente sin validación. No se fijan valores por silencio.

### D-01. Datos obligatorios y validación

**Afecta:** RF-CLI-01, RF-CLI-02, RF-CLI-08, RF-FAC-02 y RF-FAC-05.

Aclarar los campos mínimos para alta, activación recurrente y emisión; validaciones por país; tratamiento de duplicados y excepciones; y alcance de contactos compartidos entre sociedades. **Resolver:** equipo con validación de Alejandro/gestoría para los datos imprescindibles de facturación.

### D-02. Prorrateo y redondeo

**Afecta:** RF-CLI-04 y RNF-REN-03.

Definir cómputo de días, inclusión del día de alta, último día de mes, regla de redondeo y efecto de una excepción sin prorrateo. **Resolver:** equipo propone una regla coherente y la valida con Alejandro.

### D-03. Tarifas y revisión anual

**Afecta:** RF-CLI-05 y RF-CFG-01.

Aclarar rangos/precios, calendario de revisión, fuentes verificables, permisos de aprobación y fecha de efecto. Una corrección retroactiva requiere decisión explícita; no se generan regularizaciones automáticamente. **Resolver:** Alejandro con propuesta del equipo.

### D-04. Reglas y umbrales de aprobación

**Afecta:** RF-CLI-06, RF-FAC-02, RF-FAC-05, RF-FAC-08 y RF-CFG-01.

Definir descuentos, cambios de vencimiento, importes elevados y anomalías que requieren revisión; umbrales, aprobadores, suplentes y separación de funciones. Distinguir una advertencia de un bloqueo. **Resolver:** Alejandro; equipo documenta la matriz y el flujo.

### D-05. Fechas de pausa, reactivación y baja

**Afecta:** RF-CLI-07 y RF-FAC-01.

Aclarar fecha efectiva de baja, aplicación durante un mes iniciado, política de confirmación al reactivar y efectos económicos de pausas parciales. Son invariables ya expresadas que no se generan mensualidades durante la pausa correspondiente y que la baja no elimina el recobro anterior. **Resolver:** Alejandro con propuesta del equipo.

### D-06. Series y formato documental

**Afecta:** RF-FAC-03, RF-FAC-06 y RF-CFG-01.

Definir series iniciales, formato, política sobre borradores y documentos de muestra; decidir conservar PDF emitido o reproducción consistente. Acordar IBAN y demás campos adicionales si el equipo los propone. **Resolver:** equipo con Alejandro/gestoría para contenido y reglas de numeración.

### D-07. Modelo de estados y desencadenante de envío

**Afecta:** RF-FAC-04, RF-FAC-08 y RF-NOT-01.

Proponer estados/dimensiones, transiciones y permisos; especificar qué se edita mientras una aprobación está pendiente y cuándo ocurre la emisión frente a la aprobación. El envío debe producirse solo cuando corresponda y con la aprobación necesaria obtenida. **Resolver:** equipo modela y valida los comportamientos de negocio con Alejandro.

### D-08. Rectificación, incobrables y cierres

**Afecta:** RF-FAC-07, RF-FAC-10 y RF-COB-05.

Aclarar qué cambios de una emitida requieren documento rectificativo, cómo afecta una cancelación/incobrable al saldo, qué cambios económicos son ordinarios en un periodo cerrado y qué permiso superior permite reabrir. No decidir reglas legales a partir de la antigua frase sobre edición trimestral. **Resolver:** Alejandro/gestoría; equipo documenta el procedimiento.

### D-09. Política de importación

**Afecta:** RF-INF-04 y RF-FAC-09.

Definir formatos/columnas, criterio para actualizar frente a crear, importación parcial o rechazo y tratamiento de deudas migradas. Importar histórico no emite otra factura ni dispara correos; no se deduce de ello que sus deudas deban excluirse para siempre del recobro. **Resolver:** equipo con Alejandro para efectos de negocio.

### D-10. Política de asociación de pagos y diferencias

**Afecta:** RF-COB-02 y RF-COB-03.

Definir cuándo una coincidencia es inequívoca, qué se propone y qué se concilia sin intervención, reglas de referencia/importe/moneda y cómo se resuelven excesos o faltas. Una igualdad de importe por sí sola no debe llevar a pagar la factura equivocada. **Resolver:** equipo propone reglas y Alejandro valida automatismos y excepciones.

### D-11. Contrato de API

**Afecta:** RF-COB-06.

Aclarar identificación de cliente, respuesta mínima de obligaciones, autenticación separada de API, permisos, límites y registro de llamadas. Determinar el subconjunto representativo del hito y posibles solicitudes de baja externas. **Resolver:** equipo con validación de alcance de Alejandro/profesorado.

### D-12. Comunicaciones, incidencias y plantillas

**Afecta:** RF-NOT-01, RF-NOT-02, RF-NOT-05, RF-NOT-06, RF-NOT-07, RF-CFG-02 y RF-CFG-03.

Definir destinatarios alternativos, reintentos, estados de entrega que permite el proveedor, preferencias de canal, permisos sobre notas, estados de incidencias y plantillas principales por idioma. No atribuir lectura al cliente cuando el proveedor no la conoce. **Resolver:** equipo con Alejandro para política operativa.

### D-13. Calendario de recordatorios

**Afecta:** RF-NOT-03, RF-NOT-04 y RF-CFG-01.

Aclarar el instante de referencia de los avisos, cadencias iniciales, adaptación a plazos especiales, fines de semana/festivos y conducta tras la fecha de revisión de una pausa. No imponer automáticamente el día tres a clientes con otras condiciones. **Resolver:** Alejandro con propuesta del equipo.

### D-14. Permisos y sesiones

**Afecta:** RF-SEG-01, RF-SEG-02, RF-SEG-03, RF-SEG-04, RF-SEG-06 y RNF-SEG-03.

Definir matriz de permisos, facultades de creación/invitación, duración de sesión y enlaces de recuperación, alcance de delegación y mecanismo de descarga. El dominio autorizado no concede acceso por sí solo; una cuenta desactivada pierde sus sesiones. **Resolver:** equipo con Alejandro para capacidades y políticas.

### D-15. Gestión de conflictos concurrentes

**Afecta:** RF-SEG-05; relacionado con RF-FAC-03 y RF-COB-02.

Elegir cómo detectar o impedir conflictos y qué se ofrece al usuario al encontrarlos, preservando numeración y operaciones económicas consistentes. **Resolver:** equipo; validar con Alejandro el comportamiento visible si afecta al flujo de trabajo.

### D-16. Informes y paquete de gestoría

**Afecta:** RF-INF-02, RF-INF-03 y RF-INF-05.

Definir fórmulas de indicadores, filtros/formatos y contenido acordado con gestoría. Decidir si se incorporan tasa de impagos y resumen de IVA como ampliaciones de la propuesta. Las cifras deben reasociarse con su detalle. **Resolver:** equipo con Alejandro/gestoría.

### D-17. Auditoría, ejecuciones y recuperación

**Afecta:** RF-CFG-04, RNF-MAN-01 y RNF-MAN-02.

Aclarar eventos y campos por tipo de auditoría, consulta, registros de tareas, frecuencia y retención de copias de seguridad, pérdida admisible y tiempo de recuperación. Definir demostración de restauración; no basta declarar que habrá copias. **Resolver:** equipo con Alejandro para política y objetivos.

### D-18. Alcance de mejoras y fuentes externas

**Afecta:** RF-CLI-09, RF-FAC-09 y RF-COB-02.

Confirmar qué entra en el hito actual, especialmente etiquetas organizativas, migración histórica y fuentes adicionales de cobro. Distinguir la integración simulada prioritaria de una cuenta real o de una ampliación futura. **Resolver:** equipo con Alejandro/profesorado.

### D-19. Criterios medibles de calidad

**Afecta:** RNF-REN-01, RNF-REN-02, RNF-USA-01, RNF-USA-02, RNF-USA-03 y RNF-ESC-01.

Validar si se acepta el objetivo propuesto de dos segundos y definir operaciones, volumen, varios usuarios a la vez, equipo/red y método de medición. Aclarar tareas de menos de un minuto, dispositivos/navegadores y criterios de accesibilidad. No introducir una norma o nivel de certificación como si Alejandro lo hubiera fijado. **Resolver:** equipo propone criterios verificables y los valida con Alejandro.

### D-20. Privacidad, conservación y protección en almacenamiento

**Afecta:** RNF-SEG-01, RNF-MAN-01 y RNF-MAN-02.

Definir conservación/eliminación/ocultar datos personales de fichas, históricos y copias, y las garantías técnicas de protección en reposo. Distinguir documentos emitidos de informes temporales y preservar la trazabilidad necesaria. No inventar plazos legales ni dar por aprobado cifrar cada campo. **Resolver:** equipo con Alejandro y asesoramiento correspondiente para obligaciones de conservación.

## Cambios y alcance de esta versión

Se corrigieron estos 13 IDs de importancia alta: RF-CLI-07, RF-FAC-03, RF-FAC-04, RF-FAC-05, RF-FAC-08, RF-FAC-10, RF-COB-02, RF-NOT-01, RF-NOT-03, RF-SEG-01, RNF-REN-01, RNF-SEG-01 y RNF-SEG-03.

Al separar el contenido, también se ajustó la redacción de otros IDs y se movieron sus añadidos al apartado 2. Las mejoras de importancia media o baja que no aparecen aquí siguen pendientes; esta versión no cierra toda la especificación.

Las 21 interpretaciones y las 20 decisiones pendientes se refieren a los IDs actuales; no son funciones nuevas. 
