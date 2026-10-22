# Requisitos

Versión de trabajo de 19 de octubre de 2026. Alcance de esta revisión: únicamente requisitos funcionales y no funcionales para la Entrega 1. Este archivo usa las nueve secciones, tablas y columnas de la plantilla oficial v2; no constituye todavía el documento completo de requisitos de la entrega.

Las secciones no desarrolladas están señaladas expresamente. No se modifican Scrum, UML ni casos de uso. Las decisiones y dudas de las secciones 6 y 7 son el soporte necesario para no inventar reglas dentro de FR y NFR.

Fuentes: O = entrevista original, bloques Pxxx; A = transcripción ampliada, página impresa y tema del párrafo. La asignación exacta por requisito y las equivalencias anteriores están en [Fuentes y equivalencias](fuentes-y-equivalencias-requisitos.md). Las posibilidades futuras se reservan en [Ampliaciones para revisar después](ampliaciones-futuras.md), sin incorporarlas como compromisos del núcleo.

## 1. Contexto y alcance

### 1.1. Objetivo del sistema

Aplicación administrativa interna de Turbine para gestionar clientes y facturas y seguir cobros de forma automatizada. Este contexto mínimo delimita los FR y NFR; la redacción completa de contexto queda pendiente.

### 1.2. Alcance

Se especifican necesidades de la aplicación, sin implementarla: facturación puntual y mensual, cobros mediante Stripe simulado, comunicaciones por email, permisos y control administrativo. Los clientes externos no acceden a la web; el sistema no ejecuta pagos ni depende de Brain. No se exige Verifactu ni fiscalidad internacional automática.

Se incluyen las necesidades expresas del caso ampliado. Las posibilidades expresamente futuras u opcionales se recogen fuera del núcleo. Las tecnologías y mecanismos concretos se reservan para el diseño. Las pruebas descritas son criterios de aceptación futuros, no resultados de una aplicación ya construida.

### 1.3. Actores y partes interesadas

Pendiente de formalizar en una revisión posterior. Para leer los FR se utilizan los perfiles de operativo, administrador y superadministrador y los servicios externos de cobros y correo descritos por el cliente; no se presupone herencia ilimitada de permisos.

| Actor / stakeholder | Descripción | Intereses principales |
|---|---|---|

## 2. Requisitos de negocio

Pendiente. No se redactan BR en esta revisión limitada a FR y NFR.

| ID | Requisito | Fuente |
|---|---|---|

## 3. Requisitos de usuario

Pendiente. No se redactan UR ni se crean relaciones ficticias. En los FR se indica el tema de la necesidad cuya formalización falta.

| ID | Actor | Requisito | Fuente |
|---|---|---|---|

## 4. Requisitos del sistema

### 4.1. Requisitos funcionales

Los grupos siguientes solo facilitan la lectura; los identificadores son únicos y continuos. El permiso concreto de una acción sensible se rige por la política de Q-08. «Personal autorizado» no concede por sí solo una capacidad a todos los perfiles.

#### Acceso y cuentas

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-01 | El sistema deberá permitir iniciar sesión con correo del dominio corporativo autorizado y contraseña únicamente a usuarios internos con cuenta habilitada; deberá rechazar credenciales incorrectas y cuentas desactivadas. | Necesidad de acceso y cuentas (UR pendiente). |
| FR-02 | El sistema deberá permitir al superadministrador o a un administrador con permiso crear o invitar cuentas internas y asignarles un perfil autorizado. No deberá ofrecer autorregistro, aunque el correo pertenezca al dominio corporativo. | Necesidad de acceso y cuentas (UR pendiente). |
| FR-03 | El sistema deberá permitir desactivar una cuenta, invalidar sus sesiones activas y conservar la autoría histórica de sus operaciones. | Necesidad de acceso y cuentas (UR pendiente). |
| FR-04 | El sistema deberá permitir recuperar la contraseña mediante un enlace con caducidad y rechazar su uso una vez vencido; la duración se concretará según Q-08. | Necesidad de acceso y cuentas (UR pendiente). |
| FR-05 | El sistema deberá permitir cerrar la sesión e invalidarla al superar el periodo de inactividad acordado en Q-08. | Necesidad de acceso y cuentas (UR pendiente). |
| FR-06 | El sistema deberá distinguir superadministración, administración y operación. El operativo trabajará sobre sus clientes autorizados; la administración gestionará operaciones y asignaciones según permisos; la superadministración dispondrá de configuración profunda. Las capacidades concretas se completarán en Q-08. | Necesidad de acceso y cuentas (UR pendiente). |
| FR-07 | El sistema deberá permitir a un administrador asignar, reasignar y desasignar clientes a usuarios operativos. El nuevo responsable deberá recibir las tareas pendientes y el histórico deberá conservar al autor de cada acción. | Necesidad de acceso y cuentas (UR pendiente). |
| FR-08 | El sistema deberá permitir a un administrador delegar temporalmente clientes entre usuarios, indicando el intervalo, conservando la asignación principal y haciendo caducar el acceso delegado al terminar el intervalo. | Necesidad de acceso y cuentas (UR pendiente). |

#### Clientes y contactos

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-09 | El sistema deberá permitir al personal autorizado crear, consultar y modificar empresas cliente, distinguiendo nombre comercial, razón social, identificador fiscal, domicilio fiscal, país, moneda acordada, sector y ubicación. El ámbito de acceso deberá respetar las asignaciones y permisos. | Necesidad de clientes y contactos (UR pendiente). |
| FR-10 | El sistema deberá validar campos obligatorios, correos e identificadores fiscales según el país cuando se conozca y normalizar espacios. Deberá distinguir datos mínimos de alta, de activación recurrente y de emisión, admitiendo que falten datos comerciales no imprescindibles; los mínimos concretos quedan en Q-01. | Necesidad de clientes y contactos (UR pendiente). |
| FR-11 | El sistema deberá permitir asociar varios contactos a una empresa, identificar sus funciones de contratación, facturación o cobro y modificar o inactivar contactos sin perder el histórico de los envíos recibidos. | Necesidad de clientes y contactos (UR pendiente). |
| FR-12 | El sistema deberá advertir de posibles duplicados por identificador fiscal antes de crear un cliente; la coincidencia no deberá fusionar automáticamente las fichas. | Necesidad de clientes y contactos (UR pendiente). |
| FR-13 | El sistema deberá permitir reactivar la ficha de un antiguo cliente cuando un usuario autorizado confirme que corresponde a la misma entidad y su conservación sea procedente, manteniendo su histórico. | Necesidad de clientes y contactos (UR pendiente). |
| FR-14 | El sistema deberá mostrar una línea temporal de negocio del cliente con altas, cambios de responsable y tarifa, facturas emitidas, pagos, incidencias, pausas, baja y reactivación, diferenciada del registro completo de auditoría. | Necesidad de clientes y contactos (UR pendiente). |
| FR-15 | El sistema deberá advertir al intentar eliminar o inactivar el único contacto de facturación de un cliente activo, indicando el riesgo para el siguiente envío. | Necesidad de clientes y contactos (UR pendiente). |
| FR-16 | El sistema deberá permitir importar clientes desde CSV mediante correspondencia de columnas y previsualización, mostrando errores de validación y posibles identificadores fiscales duplicados antes de confirmar. | Necesidad de clientes y contactos (UR pendiente). |
| FR-17 | El sistema deberá registrar cada importación como una operación y presentar un resumen de registros creados, actualizados y rechazados con sus motivos. La confirmación y tratamiento de filas inválidas se regirán por la política pendiente en Q-09. | Necesidad de clientes y contactos (UR pendiente). |

#### Suscripciones y tarifas

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-18 | El sistema deberá registrar la suscripción separadamente de las facturas, incluyendo fecha de inicio, plan o servicio, tarifa acordada, conceptos facturables, condiciones de pago y responsable interno; deberá permitir asociar un documento firmado fuera de la aplicación si existe. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-19 | El sistema deberá permitir una fecha de inicio futura y mostrar la suscripción pendiente de activación; antes de esa fecha no deberá generar sus mensualidades ni recordatorios por obligaciones aún inexistentes. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-20 | El sistema deberá calcular y mostrar antes de confirmar el alta la primera cuota proporcional desde la fecha de inicio hasta final de mes y generar su factura cuando corresponda. La mensualidad normal comenzará el día uno siguiente; fórmula, inclusión de días y redondeo quedan en Q-02. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-21 | El sistema deberá permitir registrar expresamente el acuerdo autorizado de comenzar a facturar el mes siguiente sin cobrar prorrateo, diferenciándolo de un error u omisión de la cuota inicial. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-22 | El sistema deberá impedir activar una recurrencia cuando falten los datos fiscales imprescindibles y explicar qué información debe completarse. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-23 | El sistema deberá permitir al usuario autorizado registrar una pausa de suscripción con motivo, fecha de inicio y fecha prevista de reactivación si se conoce. Durante el periodo de pausa aplicable no deberá generar las mensualidades correspondientes y deberá conservar el recobro de deudas anteriores. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-24 | Al alcanzar la fecha prevista de reactivación, el sistema deberá avisar al responsable y solicitar confirmación antes de reactivar cuando lo exija la política acordada. El tratamiento de pausas parciales queda en Q-03. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-25 | El sistema deberá permitir registrar una solicitud de baja con su fecha efectiva y consultar la deuda pendiente. Desde la fecha efectiva deberá detener nuevas mensualidades aunque existan facturas anteriores impagadas, manteniendo el seguimiento de estas. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-26 | El sistema deberá representar las situaciones de pendiente de activación, activo, pausado, baja solicitada e inactivo que afecten a la facturación y mostrar las consecuencias de un cambio antes de confirmarlo. La representación es una decisión de análisis según A-02. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-27 | El sistema deberá permitir al superadministrador administrar los rangos de facturación anual y sus precios para nuevas revisiones, sin modificar las condiciones ya aplicadas a facturas emitidas. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-28 | El sistema deberá identificar las revisiones anuales pendientes según el calendario configurado y permitir introducir la facturación anual verificada del cliente con fuente y fecha o disponer de ella mediante una fuente simulada; sin dato verificado la revisión deberá permanecer pendiente. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-29 | El sistema deberá proponer el rango correspondiente al dato anual y requerir aprobación humana antes de cambiar la cuota, registrando aprobador, fecha, precio anterior, precio nuevo y fecha de efecto, sin reescribir meses anteriores. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-30 | El sistema deberá permitir corregir un dato de revisión con trazabilidad y consultar su impacto potencial. Una regularización retroactiva deberá ser explícita y aprobada y no deberá generar facturas automáticamente por corregir el dato; su procedimiento queda en Q-04. | Necesidad de suscripciones y tarifas (UR pendiente). |
| FR-31 | El sistema deberá permitir proponer descuentos temporales, gratuidades acordadas y precios especiales, registrando su vigencia y aplicándolos únicamente durante ella y tras la aprobación exigida por las reglas económicas. | Necesidad de suscripciones y tarifas (UR pendiente). |

#### Aprobaciones

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-32 | El sistema deberá solicitar aprobación antes del envío cuando las reglas configuradas identifiquen una modificación manual de importe, descuento extraordinario, vencimiento fuera de política o factura puntual de importe elevado, mostrando el motivo. Los umbrales y aprobadores quedan en Q-04. | Necesidad de aprobaciones (UR pendiente). |
| FR-33 | El sistema deberá generar las recurrentes normales derivadas de una suscripción aprobada sin exigir una aprobación manual nueva cada mes, mientras no se produzca una excepción sujeta a revisión. | Necesidad de aprobaciones (UR pendiente). |
| FR-34 | El sistema deberá ofrecer una bandeja de aprobación donde el solicitante consulte si su petición está pendiente, aprobada o rechazada y el comentario del aprobador; el aprobador autorizado deberá poder aprobar o rechazar la solicitud. | Necesidad de aprobaciones (UR pendiente). |
| FR-35 | El sistema deberá impedir que el solicitante apruebe su propia operación cuando la regla configurada exija separación de funciones, con independencia de su perfil elevado. | Necesidad de aprobaciones (UR pendiente). |
| FR-36 | El sistema deberá permitir a un administrador reasignar una aprobación pendiente o designar un suplente y registrar la reasignación, preservando la solicitud y su historial. | Necesidad de aprobaciones (UR pendiente). |

#### Facturación

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-37 | El sistema deberá permitir a un usuario con permiso preparar y corregir una factura puntual en borrador con varias líneas de concepto, cantidad, precio unitario, descuento cuando proceda e impuesto, asociada al cliente autorizado. | Necesidad de facturación (UR pendiente). |
| FR-38 | El sistema deberá permitir mantener conceptos frecuentes con descripción, precio orientativo e impuesto por defecto y reutilizarlos al preparar facturas; el usuario deberá poder ajustar descripción y precio sin cambiar facturas históricas al modificar el catálogo. | Necesidad de facturación (UR pendiente). |
| FR-39 | El sistema deberá calcular las bases, descuentos, impuestos y total de una factura a partir de sus líneas y de la regla de redondeo documentada, manteniendo coherencia con el documento mostrado. | Necesidad de facturación (UR pendiente). |
| FR-40 | El sistema deberá permitir seleccionar los impuestos aplicables entre los dados de alta y registrar la moneda de la factura. No deberá deducir automáticamente la fiscalidad internacional ni cambiar el importe original por variaciones de cambio para informes. | Necesidad de facturación (UR pendiente). |
| FR-41 | El sistema deberá mostrar una vista previa de la factura antes de emitirla y bloquear la emisión si faltan datos fiscales imprescindibles, identificando los campos ausentes. | Necesidad de facturación (UR pendiente). |
| FR-42 | El sistema deberá advertir cuando el importe se desvíe del patrón del cliente según una regla configurable. La advertencia por sí sola no deberá bloquear la emisión; solo se bloqueará o solicitará aprobación cuando lo exija otra regla aplicable. | Necesidad de facturación (UR pendiente). |
| FR-43 | El sistema deberá emitir una factura únicamente cuando se satisfagan las validaciones y controles aplicables, asignándole serie y número correlativo único dentro de esa serie. El borrador no consumirá número definitivo según A-03. | Necesidad de facturación (UR pendiente). |
| FR-44 | El sistema deberá generar y conservar el PDF emitido con identidad corporativa, datos fiscales de emisor y cliente, serie y número, fechas, líneas, bases, impuestos, total, condiciones de pago y contacto de soporte. La conservación del original es la opción de A-03. | Necesidad de facturación (UR pendiente). |
| FR-45 | El sistema deberá permitir conocer la situación documental, de entrega, de cobro y de seguimiento de una factura, incluyendo su vencimiento, disputa y documentos de rectificación asociados cuando existan, sin tratar situaciones simultáneas como necesariamente excluyentes; véase A-02. | Necesidad de facturación (UR pendiente). |
| FR-46 | El día uno de cada mes el sistema deberá generar una factura nueva por la mensualidad exigible de cada suscripción aplicable, usando sus conceptos, tarifa aprobada, descuentos vigentes y vencimiento pactado y respetando fecha de inicio, pausas y baja efectiva. | Necesidad de facturación (UR pendiente). |
| FR-47 | Al recuperarse de una caída, el sistema deberá identificar las mensualidades cuya generación quedó pendiente, incluidas ejecuciones no iniciadas, y permitir recuperarlas sin crear una segunda factura para la misma obligación. | Necesidad de facturación (UR pendiente). |
| FR-48 | El sistema deberá impedir la alteración silenciosa o el borrado de una factura emitida; deberá permitir corregir borradores y tramitar las correcciones económicas posteriores mediante el procedimiento autorizado de rectificación. Los metadatos operativos y reglas concretas de gestoría quedan delimitados en Q-05. | Necesidad de facturación (UR pendiente). |
| FR-49 | El sistema deberá permitir a un usuario con permiso administrativo iniciar desde la factura original una rectificación por error o devolución, generar el documento vinculado y obtener la aprobación exigida según importe, conservando ambos documentos. | Necesidad de facturación (UR pendiente). |
| FR-50 | El sistema deberá permitir a un administrador autorizado cerrar un mes o trimestre, impedir los cambios económicos ordinarios en ese periodo y canalizar las excepciones mediante un procedimiento auditado. La reapertura requerirá permiso superior y motivo; las operaciones y permisos concretos quedan en Q-05. | Necesidad de facturación (UR pendiente). |

#### Comunicaciones y recobro

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-51 | El sistema deberá enviar automáticamente el PDF emitido por correo al contacto de facturación cuando corresponda y se haya obtenido la aprobación necesaria. Crear un borrador no deberá desencadenar el envío. | Necesidad de comunicaciones y recobro (UR pendiente). |
| FR-52 | El sistema deberá registrar por intento el canal, los destinatarios utilizados, fecha, plantilla y resultado, distinguiendo cola, envío, entrega cuando sea conocida, fallo y reintento; no deberá inventar lectura o entrega no confirmadas por el proveedor. | Necesidad de comunicaciones y recobro (UR pendiente). |
| FR-53 | El sistema deberá registrar un rebote como fallo de entrega, abrir la incidencia correspondiente, avisar al responsable y permitir corregir el contacto y reenviar o emplear otro contacto según configuración, conservando la factura y su numeración. | Necesidad de comunicaciones y recobro (UR pendiente). |
| FR-54 | El sistema deberá calcular el vencimiento aplicando las condiciones pactadas para el cliente y, en su ausencia, el plazo general configurable, inicialmente de cinco días según la pauta del cliente; el cómputo temporal exacto queda en Q-06. | Necesidad de comunicaciones y recobro (UR pendiente). |
| FR-55 | El sistema deberá programar recordatorios previos, al vencimiento y posteriores ante impago conforme a la cadencia configurada. La pauta descrita es aviso alrededor del tercer día y recobro cada dos o tres días después del vencimiento; no son días fijos del mes ni sustituyen los plazos particulares. Los valores iniciales y anclajes quedan en Q-06. | Necesidad de comunicaciones y recobro (UR pendiente). |
| FR-56 | Al detectar o validar un cobro que salde la obligación, el sistema deberá actualizar la situación de pago, detener el flujo de recordatorios correspondiente y notificarlo al responsable interno del cliente, sin exigir un nuevo recibo PDF para el cliente. | Necesidad de comunicaciones y recobro (UR pendiente). |
| FR-57 | El sistema deberá permitir al usuario con permiso suspender temporalmente los recordatorios de una factura con motivo y fecha de revisión, manteniendo visible la deuda y avisando al responsable al llegar la revisión. La reanudación posterior queda en Q-06. | Necesidad de comunicaciones y recobro (UR pendiente). |
| FR-58 | El sistema deberá distinguir destinatarios y preferencias de canal para comunicaciones administrativas y conservar el consentimiento cuando el canal lo requiera. El envío por email es la base; la activación de WhatsApp se reserva para una ampliación. | Necesidad de comunicaciones y recobro (UR pendiente). |
| FR-59 | El sistema deberá permitir a quien tenga permiso editar las plantillas principales de factura, aviso previo, vencimiento e impago con variables de empresa, factura, importe, vencimiento, responsable y soporte, y disponer de versiones en español e inglés seleccionables por cliente o contacto. | Necesidad de comunicaciones y recobro (UR pendiente). |
| FR-60 | El sistema deberá permitir previsualizar plantillas, advertir de variables ausentes y enviar pruebas internas antes de activar cambios. Deberá conservar la identificación de la plantilla utilizada en cada envío; el historial completo de versiones es una alternativa, no una obligación adicional. | Necesidad de comunicaciones y recobro (UR pendiente). |
| FR-61 | El sistema deberá permitir previsualizar el calendario resultante de una regla de recordatorios con un cliente de ejemplo antes de activar el cambio, sin enviar comunicaciones reales durante esa simulación. | Necesidad de comunicaciones y recobro (UR pendiente). |

#### Cobros y conciliación

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-62 | El sistema deberá permitir consultar movimientos de cobro y recibir eventos de pago mediante una integración simulada de Stripe, sin ejecutar pagos ni exigir acceso a cuentas reales. | Necesidad de cobros y conciliación (UR pendiente). |
| FR-63 | El sistema deberá intentar asociar un movimiento a una factura utilizando los datos disponibles de importe, fecha, moneda, concepto y referencia. Solo propondrá o ejecutará la conciliación automática cuando sea inequívoca conforme a la política acordada en Q-07. | Necesidad de cobros y conciliación (UR pendiente). |
| FR-64 | El sistema deberá dejar pendientes de revisión los movimientos sin referencia suficiente o con varias coincidencias posibles y permitir su asociación manual por un usuario autorizado, sin elegir arbitrariamente una factura del mismo importe. | Necesidad de cobros y conciliación (UR pendiente). |
| FR-65 | El sistema deberá detectar y mostrar diferencias por importes inferiores o superiores al esperado, conservando el movimiento asociado cuando proceda y dejando la diferencia para revisión. No deberá marcar la factura como correctamente saldada ignorando la discrepancia ni ofrecer pago fraccionado como modalidad comercial. | Necesidad de cobros y conciliación (UR pendiente). |
| FR-66 | El sistema deberá permitir revertir una conciliación incorrecta conservando el evento original, quién o qué regla la realizó, quién la revirtió y por qué, recalculando la deuda y el seguimiento según las reglas aplicables. | Necesidad de cobros y conciliación (UR pendiente). |
| FR-67 | El sistema deberá permitir una decisión administrativa de cancelar o considerar incobrable una deuda con motivo y aprobación, manteniéndola diferenciada de una factura pagada; el documento y efecto económico requeridos se concretarán con gestoría en Q-05. | Necesidad de cobros y conciliación (UR pendiente). |
| FR-68 | El sistema deberá calcular los importes facturados, cobrados y pendientes de cada cliente considerando sus facturas, cobros y rectificativas, y permitir localizar los documentos y movimientos que explican cada importe. | Necesidad de cobros y conciliación (UR pendiente). |

#### Consulta y trabajo diario

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-69 | El sistema deberá permitir buscar clientes y facturas por nombre comercial, razón social, identificador fiscal, contacto, correo y número de factura, y aplicar filtros de ubicación, sector, fecha, tipo y situación de la factura dentro del ámbito autorizado. | Necesidad de consulta y trabajo diario (UR pendiente). |
| FR-70 | El sistema deberá permitir a un usuario autorizado consultar una factura y descargar su PDF emitido, sin generar por ello una nueva factura ni modificar el documento conservado. | Necesidad de consulta y trabajo diario (UR pendiente). |
| FR-71 | El sistema deberá presentar al usuario su trabajo pendiente: vencimientos próximos, facturas vencidas, movimientos por conciliar, problemas de entrega, aprobaciones, revisiones anuales y tareas asignadas, con acceso al elemento correspondiente. | Necesidad de consulta y trabajo diario (UR pendiente). |
| FR-72 | El sistema deberá notificar al responsable los pagos confirmados, vencimientos, rebotes, disputas, revisiones y decisiones de aprobación de sus clientes y ofrecer al administrador una bandeja global conforme a sus permisos. | Necesidad de consulta y trabajo diario (UR pendiente). |
| FR-73 | El sistema deberá distinguir entre notificación leída y asunto atendido o resuelto; la lectura de un aviso no deberá saldar deudas ni resolver incidencias. | Necesidad de consulta y trabajo diario (UR pendiente). |
| FR-74 | El sistema deberá permitir ajustar las preferencias personales de recepción interna y por email dentro de la política corporativa. Una preferencia personal no deberá desactivar las obligaciones de recobro ni sustituir una pausa autorizada. | Necesidad de consulta y trabajo diario (UR pendiente). |

#### Colaboración interna

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-75 | El sistema deberá permitir abrir y seguir una incidencia administrativa vinculada a un cliente y opcionalmente a una factura, con responsable, estado, prioridad, comentarios, adjuntos y resolución al cierre. Solo pausará recordatorios cuando se indique expresamente y exista permiso. | Necesidad de colaboración interna (UR pendiente). |
| FR-76 | El sistema deberá permitir comentarios internos en clientes, facturas e incidencias, con menciones que notifiquen al destinatario autorizado. Deberá distinguir comentario ordinario y nota restringida a administración y no enviar comentarios automáticamente al cliente. | Necesidad de colaboración interna (UR pendiente). |
| FR-77 | El sistema deberá permitir adjuntar a clientes, facturas e incidencias documentos con tipo y descripción, como pedidos, acuerdos, justificantes y documentos de gestoría, respetando los permisos del elemento y los límites de seguridad acordados en Q-12. | Necesidad de colaboración interna (UR pendiente). |

#### Informes y exportación

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-78 | El sistema deberá ofrecer solo a perfiles administrativos autorizados el panel global de facturado, cobrado, pendiente, vencido, evolución, tiempo medio de cobro, mayores deudas, recurrente esperado, puntuales y previsión basada en suscripciones activas, por semana, mes, trimestre y año cuando corresponda; cada cifra permitirá consultar su detalle. | Necesidad de informes y exportación (UR pendiente). |
| FR-79 | El sistema deberá permitir generar informes y exportar resultados en CSV y un informe legible en PDF, filtrando por periodo, cliente, responsable, país, sector, situación, tipo de factura y moneda cuando proceda, únicamente con datos del ámbito autorizado. | Necesidad de informes y exportación (UR pendiente). |
| FR-80 | El sistema deberá dejar en los metadatos o en auditoría la fecha y hora, los filtros y el usuario que generó una exportación, y auditar las exportaciones masivas de información sensible. | Necesidad de informes y exportación (UR pendiente). |
| FR-81 | El sistema deberá permitir conservar informes y exportaciones generados durante un tiempo configurable y regenerarlos si los datos y permisos lo permiten, aplicando una política distinta de la conservación de facturas emitidas. | Necesidad de informes y exportación (UR pendiente). |
| FR-82 | El sistema deberá permitir generar un paquete mensual o trimestral para gestoría con listados de facturas emitidas, rectificativas, cobros y los PDF o un ZIP organizado, registrando momento de generación, periodo y versión cuando se regenere; no se requiere una cuenta de gestoría en la aplicación. | Necesidad de informes y exportación (UR pendiente). |
| FR-83 | El sistema deberá permitir operaciones masivas autorizadas de reasignación, exportación de selección, cambio de sector e informes, mostrando el número de elementos afectados, solicitando confirmación cuando sean sensibles o destructivas y devolviendo éxitos y errores; no deberá ofrecer un marcado masivo de pago sin los controles de cobro. | Necesidad de informes y exportación (UR pendiente). |

#### Configuración y control

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-84 | El sistema deberá permitir al superadministrador configurar plazos generales, cadencias, dominio corporativo, datos fiscales del emisor, logo, plantilla, series, impuestos, monedas habilitadas, umbrales, canales y políticas de automatización, validando y auditando los cambios sin reescribir facturas emitidas. | Necesidad de configuración y control (UR pendiente). |
| FR-85 | El sistema deberá registrar actor o proceso, instante, operación y objeto afectado en altas y cambios de clientes, datos fiscales, emisiones, vencimientos, aprobaciones, reasignaciones, disputas, conciliaciones, exportaciones sensibles y configuración; en cambios de tarifa deberá conservar precio anterior y nuevo. | Necesidad de configuración y control (UR pendiente). |
| FR-86 | El sistema deberá permitir al superadministrador consultar y filtrar el historial de auditoría sin facultad para reescribir sus registros. | Necesidad de configuración y control (UR pendiente). |
| FR-87 | El sistema deberá registrar cada ejecución de generación mensual, recordatorios y conciliación con fecha, resultado, cantidades procesadas y fallidas y motivos, identificando las excepciones y notificándolas a quien pueda resolverlas. | Necesidad de configuración y control (UR pendiente). |
| FR-88 | El sistema deberá mostrar a un perfil administrativo autorizado el estado de la última generación recurrente, cola de correos, errores recientes de integración y último backup correcto. | Necesidad de configuración y control (UR pendiente). |
| FR-89 | El sistema deberá permitir consultar el estado o progreso de las tareas largas y su resultado, incluyendo errores, y avisar cuando finalicen; la tarea deberá seguir existiendo al cerrar la pestaña. | Necesidad de configuración y control (UR pendiente). |
| FR-90 | El sistema deberá realizar copias automáticas de datos y documentos según una política definida y permitir restaurarlos mediante un procedimiento documentado; frecuencia, retención y objetivos de recuperación quedan en Q-11. | Necesidad de configuración y control (UR pendiente). |
| FR-91 | El sistema deberá permitir al personal autorizado localizar los datos personales de un contacto y tramitar su eliminación o anonimización cuando proceda conforme a la política validada, contemplando activos, históricos y copias y preservando los documentos que deban conservarse. | Necesidad de configuración y control (UR pendiente). |

#### Integración

| ID | Requisito | Relacionado con |
|---|---|---|
| FR-92 | El sistema deberá ofrecer una consulta externa documentada que, dado un identificador de cliente, indique si existen obligaciones pendientes y devuelva el detalle mínimo autorizado, aplicando autenticación de API separada, permisos, límites y registro de las llamadas importantes. El contrato y subconjunto concreto quedan en Q-13. | Necesidad de integración (UR pendiente). |

### 4.2. Requisitos no funcionales

Cada criterio indica cómo comprobar la propiedad cuando exista un diseño o implementación evaluable. Las cifras no fijadas por el cliente se mantienen pendientes; esos criterios no quedan cerrados para aceptación hasta resolver sus Q asociadas. El control funcional y su propiedad de calidad se complementan, sin duplicar la misma obligación con significados distintos.

| ID | Categoría | Requisito | Criterio verificable |
|---|---|---|---|
| NFR-01 | Usabilidad | Las operaciones administrativas frecuentes deberán poder completarse con pocos pasos y con el objetivo de menos de un minuto. | Cronometrar tareas concretas de alta estándar, preparación de factura y consulta de cobro con usuarios representativos; registrar finalización, tiempo, errores y pasos. El objetivo procede del cliente; tareas, muestra y ayuda permitida deben cerrarse en Q-10. No es un plazo de entrega de emails externos. |
| NFR-02 | Rendimiento | Las búsquedas y aperturas habituales deberán responder con fluidez con miles de clientes y sin cargar todo el histórico de facturas en el navegador. | Medir tiempos de búsqueda y apertura en el volumen, concurrencia y entorno acordados. El cliente no fijó un umbral numérico; Q-10 debe cerrarlo antes de aceptar este requisito. No se impone el antiguo límite de dos segundos como aprobado. |
| NFR-03 | Capacidad de respuesta | Las operaciones pesadas deberán ejecutarse sin bloquear la interacción y persistir independientemente de la pestaña. | Durante un lote de generación de PDF o informe extenso, realizar consultas y otra tarea administrativa; cerrar y reabrir la pestaña y verificar que el trabajo conserva identidad, estado y resultado, sin duplicarse. |
| NFR-04 | Escalabilidad | El sistema deberá admitir crecimiento a miles de clientes, cientos de miles de facturas y decenas o centenares de usuarios internos sin rehacer el modelo de negocio. | Revisar que no existan límites estructurales ligados a la cartera inicial y probar con datos sintéticos y concurrencia acordados en Q-10. Los volúmenes descritos son el orden de magnitud, no una cifra de sesiones simultáneas fijada por el cliente. |
| NFR-05 | Compatibilidad y movilidad | La aplicación deberá ser web adaptable y utilizable desde ordenador, tableta y navegadores actuales de Android e iOS. | Ejecutar acceso, consulta de clientes, revisión de pagos e impagos, aprobación urgente e incidencias en las tres clases de dispositivo. Comprobar que el contenido y las acciones esenciales son accesibles; matriz concreta pendiente en Q-10. |
| NFR-06 | Accesibilidad | Los flujos esenciales deberán disponer de etiquetas claras, contraste adecuado, navegación por teclado, uso con zoom y controles que no dependan exclusivamente del ratón. | Recorrer acceso, cliente, factura y revisión de cobro por teclado y con zoom; comprobar foco, etiquetas, errores y ausencia de funciones exclusivas de hover. El protocolo y contraste mínimo se acordarán en Q-10; no se afirma una certificación no solicitada. |
| NFR-07 | Usabilidad | Las acciones equivalentes deberán mantener una disposición y un comportamiento previsibles, y los errores deberán explicar la causa en lenguaje administrativo sin exponer información técnica sensible. | Provocar datos incompletos, conflicto y fallo externo; verificar mensajes útiles, conservación de los otros campos cuando proceda y ausencia de secretos o trazas técnicas. Revisar consistencia de acciones equivalentes sin exigir formularios idénticos. |
| NFR-08 | Exactitud monetaria | Los cálculos deberán preservar precisión decimal y aplicar una regla de redondeo documentada, con totales coherentes entre datos guardados, PDF e informes. | Comparar bases, descuentos, impuestos y total con casos de referencia calculados según Q-02; comprobar igualdad de los importes redondeados en almacenamiento, documento y agregados. No se prescribe un tipo de base de datos concreto. |
| NFR-09 | Integridad documental | El PDF emitido y los datos económicos históricos no deberán cambiar por modificaciones posteriores de tarifas, catálogo, logo, plantillas o configuración. | Emitir una factura de prueba, modificar cada configuración y descargar el original; comprobar que el archivo emitido y sus importes permanecen iguales. La conservación del original responde a A-03. |
| NFR-10 | Integridad y concurrencia | Las ediciones concurrentes no deberán sobrescribir cambios ajenos silenciosamente y las operaciones económicas críticas deberán conservar su consistencia. | Editar el mismo registro en dos sesiones y guardar ambas versiones; verificar conflicto o bloqueo informado y ausencia de pérdida silenciosa. Emitir y conciliar concurrentemente y comprobar numeración única y saldo correcto. |
| NFR-11 | Fiabilidad | Los reintentos, recargas o dobles solicitudes de la misma emisión, envío programado o conciliación no deberán duplicar su efecto económico ni generar otra factura para la misma obligación. | Repetir una operación con la misma identidad y simular interrupción y reanudación del día uno; comprobar una factura por obligación y un efecto por operación. Distinguir reintentos autorizados de envío y recordatorios legítimos distintos. |
| NFR-12 | Fiabilidad | La recepción reiterada del mismo evento de pago no deberá contabilizar el cobro varias veces. | Reenviar un evento idéntico varias veces y comprobar un solo efecto de cobro. Enviar dos eventos distintos del mismo importe y verificar que no se eliminan por la mera coincidencia del importe. |
| NFR-13 | Tolerancia a fallos | Una excepción individual durante la facturación automática no deberá detener el procesamiento del resto de clientes y deberá quedar identificada para resolución. | Procesar un lote con casos válidos, datos ausentes, pausa y baja efectiva; verificar que los válidos se procesan, las exclusiones esperadas no generan facturas y los errores quedan registrados y dirigidos al responsable. |
| NFR-14 | Seguridad | La autorización por perfil y cliente deberá aplicarse a interfaz, peticiones directas, API, búsquedas, exportaciones, documentos y adjuntos; ocultar un menú no deberá ser el control de acceso. | Con un usuario limitado, intentar consultar, modificar, exportar y descargar un cliente ajeno por URL y API: se deniega sin revelar el dato. Si se usan enlaces temporales, comprobar que caducan y respetan el alcance autorizado. |
| NFR-15 | Seguridad | Las comunicaciones deberán estar cifradas y las contraseñas no deberán almacenarse en texto plano ni exponerse en respuestas o registros. | Inspeccionar tráfico y configuración de transporte; comprobar la protección de contraseñas en almacenamiento y su ausencia en logs y respuestas. El mecanismo concreto pertenece al diseño y no se impone cifrado de cada campo como petición literal del cliente. |
| NFR-16 | Seguridad | El acceso deberá disponer de protección básica frente a intentos fallidos repetidos y de caducidad de sesión y de enlaces de recuperación conforme a la política acordada. | Repetir accesos inválidos y comprobar que se activa la protección de Q-08; verificar que una sesión inactiva, una cuenta desactivada y un enlace vencido ya no permiten acceso. No se inventan tres o cinco intentos ni una duración concreta. |
| NFR-17 | Seguridad de configuración | Las credenciales y secretos de integraciones, incluso simuladas, deberán mantenerse fuera del código y del repositorio y separados de la configuración pública. | Revisar el repositorio, ejemplos, capturas y registros de la aplicación; comprobar que no contienen secretos y que el despliegue permite aportarlos por un canal de configuración protegido. |
| NFR-18 | Integridad y trazabilidad | La auditoría deberá protegerse frente a modificación o eliminación ordinaria por cualquier perfil, incluido el superadministrador; la anonimización legal deberá seguir un procedimiento específico sin reescribir el hecho de negocio. | Intentar alterar registros desde las operaciones disponibles para cada perfil y comprobar rechazo. Revisar que una anonimización autorizada preserva los hechos y relaciones que deba conservar la política validada, según Q-11. |
| NFR-19 | Privacidad y conservación | El tratamiento deberá minimizar datos, distinguir baja comercial de eliminación y aplicar políticas diferenciadas a fichas operativas, documentos legales, informes temporales y copias. Los datos de facturación no se reutilizarán automáticamente para marketing. | Revisar el ciclo de vida de cada categoría y ejecutar una solicitud autorizada de localización y anonimización con política de Q-11; verificar que las facturas conservadas no quedan inválidas ni se activa una campaña comercial. No se fija un plazo legal sin validar. |
| NFR-20 | Recuperabilidad | Las copias de datos y documentos deberán permitir una restauración demostrable bajo los objetivos de recuperación acordados. | Restaurar en un entorno aislado una copia de prueba y contrastar integridad de clientes, documentos y cobros; medir tiempo y pérdida de datos contra Q-11. Declarar que existe un backup no satisface la comprobación. |
| NFR-21 | Independencia operativa | La administración de facturas y cobros deberá funcionar sin depender de la disponibilidad de Brain, sin impedir futuras consultas externas autorizadas. | Mantener Brain inaccesible y recorrer alta, facturación, cobros y comunicaciones simuladas; comprobar que el núcleo no requiere sus servicios. La API de consulta no obliga a integrar Brain. |
| NFR-22 | Mantenibilidad | Las integraciones deberán poder sustituirse sin redefinir los datos y reglas de factura y distinguir los fallos del proveedor de los errores de creación documental. | Revisar los límites de integración y simular una caída de correo o cobros; comprobar que se informa de la operación que falló, preservando facturas y eventos existentes. No obliga a añadir bancos reales ni microservicios. |
| NFR-23 | Seguridad de archivos | Los adjuntos deberán someterse a restricciones de formato y tamaño, no ejecutarse como código y respetar la autorización del elemento asociado. | Intentar adjuntar formatos no admitidos, archivos sobre el límite y acceder como usuario no autorizado; comprobar rechazo seguro. Los valores y formatos se cerrarán en Q-12. |
| NFR-24 | Interoperabilidad | Los PDF deberán abrirse en lectores estándar y los CSV preservar tildes y caracteres internacionales. Las fechas e instantes deberán almacenarse y mostrarse consistentemente según su zona y fecha de negocio. | Abrir PDF y CSV de prueba con nombres internacionales y comprobar sus valores; probar eventos cercanos a medianoche en zonas distintas, verificando orden temporal y fecha de negocio según Q-06. |
| NFR-25 | Mantenibilidad y documentación | El sistema deberá contar con documentación breve de usuario y documentación técnica de despliegue, mantenimiento, datos, API, configuración, reglas y restauración, con convenciones y evolución de datos documentadas. | Un equipo distinto deberá poder seguir las instrucciones para poner en marcha un entorno de prueba y localizar las reglas y decisiones relevantes. Se verificará en las fases que corresponda; esta entrega solo especifica la necesidad. |
| NFR-26 | Verificabilidad | Las reglas económicas y de autorización deberán disponer de pruebas automatizadas y escenarios de aceptación comprensibles para administración cuando se implemente el sistema. | Revisar pruebas de prorrateo, generación mensual sin duplicados, vencimientos, impuestos, permisos, conciliación y transiciones, enlazadas a requisitos. No se afirma que exista una aplicación implementada en esta entrega. |
| NFR-27 | Desplegabilidad | La solución deberá poder desplegarse con tecnología libre o razonablemente accesible, disponer de entorno de desarrollo y pruebas y puesta en marcha reproducible, con configuración y secretos separados. | Comprobar documentación, disponibilidad de componentes y puesta en marcha en un entorno limpio. La elección concreta de tecnología corresponde al diseño y no se deduce del stack de Brain. |
| NFR-28 | Privacidad de pruebas | Los datos de demostración y prueba deberán ser ficticios o anonimizados y estar separados de producción, sin datos reales de clientes en repositorios ni capturas de la memoria. | Inspeccionar fixtures, documentos y capturas y verificar la separación de entornos y datos; probar que una carga de demostración no altera producción. |

## 5. Reglas de negocio

Pendiente de formalizar como RB. Las condiciones de negocio necesarias se expresan dentro de los FR y en las dudas, sin presentar esta sección como terminada.

| ID | Regla |
|---|---|

## 6. Suposiciones y decisiones de análisis

Las propuestas A-02 y A-03 son elecciones de análisis para esta versión de trabajo, pendientes de revisión del equipo; no se atribuyen como decisiones ya aprobadas por el cliente.

| ID | Suposición o decisión | Justificación | Requisitos afectados |
|---|---|---|---|
| A-01 | Usar «usuario operativo» para el perfil denominado inicialmente «lector»; sus acciones dependen del permiso y del cliente asignado. | O/P149 y A/p. 7 aclaran que puede editar y crear facturas si tiene permiso. | FR-06, FR-07, FR-09 |
| A-02 | Propuesta de análisis: representar por separado situación documental, entrega, cobro y seguimiento, así como situaciones del cliente que afectan a facturación; no se afirma una máquina de estados cerrada aprobada. | Una factura enviada puede estar vencida y en disputa simultáneamente; A/p. 3 y 5. | FR-45, FR-26 |
| A-03 | Propuesta: no consumir número definitivo en borrador y conservar el PDF original al emitir. | A/p. 3 permite no consumir número en borrador y A/p. 4 admite conservar el original; se eligen opciones coherentes que debe revisar el equipo. | FR-43, FR-44, NFR-09 |
| A-04 | Dejar pendiente la relación formal con UR y la trazabilidad BR-UR; la columna «Relacionado con» identifica provisionalmente la necesidad por tema, sin inventar IDs. | El alcance actual se limita a funcionales y no funcionales; se conservan las nueve secciones y columnas oficiales. | Todos los FR y NFR |
| A-05 | Las aclaraciones expresas de la ampliación concretan el caso inicial; las contradicciones no resueltas se registran como preguntas. Las funciones futuras quedan en un archivo separado. | A/p. 1 y 15 pide mantener la base, justificar interpretaciones y registrar dudas. | FR-25, FR-48, FR-62, FR-58, FR-92 |

## 7. Dudas, ambigüedades y cuestiones pendientes

| ID | Cuestión | Origen | Impacto | Estado / resolución |
|---|---|---|---|---|
| Q-01 | Determinar los campos mínimos de alta, activación y emisión por país y el permiso de alta del operativo. | O/P137, P159, P209; A/p. 2, 7, 11-12 | Validación y activación; no convertir todos los datos comerciales en obligatorios. | Pendiente de cliente/gestoría; el alta interna se conserva por la evidencia reiterada frente al «No» aislado de P209. |
| Q-02 | Acordar fórmula de prorrateo, días incluidos, alta en último día y redondeo de líneas, impuestos y total. | O/P212; A/p. 3 y 12 | Cuota inicial y exactitud monetaria. | Pendiente de propuesta del equipo y validación del cliente; no se asumen meses de treinta días. |
| Q-03 | Fijar efecto de pausa o baja a mitad de mes, fecha efectiva, reactivación y prorrateos o devoluciones. | A/p. 3-4 | Generación y cese de mensualidades. | Pendiente; se mantiene que la baja detiene nuevas cuotas y conserva recobro anterior. |
| Q-04 | Concretar umbrales, aprobadores, suplencias, separación de funciones y efecto de editar una solicitud ya aprobada. | A/p. 2-3, 10 y 12 | Excepciones comerciales, emisión y revisiones. | Pendiente de cliente; no se inventan importes ni aprobaciones universales. |
| Q-05 | Precisar cambios permitidos tras emisión, rectificativas, incobrables, saldo y excepciones o reapertura de periodos. | O/P083-P085; A/p. 3, 5, 10 y 13 | Integridad histórica y procedimientos económicos. | Pendiente de gestoría/cliente; la edición libre hasta fin de trimestre se considera insuficiente tras las aclaraciones. |
| Q-06 | Acordar referencia temporal de vencimientos y recordatorios, pauta inicial, plazos especiales, fin de pausa y zona/fecha de negocio. | O/P088, P158; A/p. 5, 9 y 12 | Fechas de cobro, recobro y eventos internacionales. | Pendiente. El plazo pactado prevalece; festivos y calendario laboral quedan fuera del núcleo actual. |
| Q-07 | Definir coincidencia inequívoca, automatismo o propuesta, tolerancias y resolución de excesos, faltas y reversión. | A/p. 5 | Conciliación correcta y saldo explicable. | Pendiente; no elegir factura únicamente por igualdad de importe. |
| Q-08 | Cerrar matriz de permisos, configuración de sesiones, recuperación e intentos fallidos y caducidades. | A/p. 6-7 y 11 | Acceso interno, delegación y seguridad. | Pendiente. No hay autorregistro; un rol elevado no evita la separación de funciones. |
| Q-09 | Decidir esquema CSV, actualización frente a alta, filas inválidas y política de importación parcial. | A/p. 6 | Previsualización, duplicados y resultados de importación. | Pendiente de equipo y validación del efecto de negocio. |
| Q-10 | Acordar tiempos de respuesta, volumen, concurrencia, entorno, tareas, usuarios, ayuda permitida, navegadores y protocolo de accesibilidad. | O/P043, P216; A/p. 8-9 y 14 | Aceptación de rendimiento, escala y usabilidad. | Pendiente. El objetivo de menos de un minuto sí tiene fuente; no hay umbral aprobado de dos segundos. |
| Q-11 | Definir conservación y anonimización, documentos legales, copias, frecuencia y retención de backup, tiempo y pérdida de datos admisibles. | O/P185-P188; A/p. 7 y 13-14 | Privacidad, recuperación y trazabilidad. | Pendiente de política validada; no se establecen plazos legales por cuenta propia. |
| Q-12 | Acordar formatos y tamaño de adjuntos, protección de archivos, destinatarios alternativos y política de reintentos. | A/p. 4-5 y 9 | Seguridad y entrega de documentos. | Pendiente de equipo/cliente según el impacto operativo. |
| Q-13 | Fijar identificador externo, campos mínimos, autenticación de API, permisos, límites y formato del paquete de gestoría e indicadores. | O/P203; A/p. 6, 10 y 13 | Contrato de integración e informes. | Pendiente; solo se compromete la consulta de obligaciones y no la baja externa como función adicional. |
| Q-14 | Aclarar la posibilidad de mantener formularios en borrador y deshacer acciones según su gravedad. | A/p. 9 y 14 | Recuperación de errores de usuario. | Pendiente de concretar flujos; preservar campos ante error sí se incluye como criterio de usabilidad. |

## 8. Trazabilidad

Pendiente de construir al redactar BR y UR. La cobertura de fuentes de todos los FR y NFR y el mapa desde los identificadores anteriores sí están disponibles en el documento auxiliar. No se declaran cadenas BR-UR-FR inexistentes.

| Requisito de negocio | Requisito de usuario | Requisito funcional / no funcional |
|---|---|---|

## 9. Glosario

Pendiente de desarrollar con el resto del documento. En esta revisión, «cliente» designa la empresa facturada, «usuario» al empleado interno y «suscripción» la relación comercial que origina facturas distintas cada mes.

| Término | Definición |
|---|---|

