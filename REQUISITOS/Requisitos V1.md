# Revisión de la primera extracción de requisitos de Turbine

Revisión de los 47 RF y 17 RNF aportados por el equipo. Fecha: 14 de octubre de 2026.

## Base y criterio de la revisión

Las únicas fuentes de autoridad para las observaciones de negocio son estas dos transcripciones:

- **O: original**, [transcripción de la sesión](</Users/karimhamdouchi/Documents/uni/uni tercero/ada/recursos/ADApl2627A-Transcripción Método del caso.pdf>). Se cita mediante sus identificadores Pxxx y, cuando resulta útil, página.
- **A: ampliada**, [transcripción ampliada](</Users/karimhamdouchi/Documents/uni/uni tercero/ada/recursos/caso_turbine_facturacion_ampliado.pdf>). Se cita por la página impresa y el tema del párrafo, porque carece de identificadores Pxxx.

Los apuntes del proyecto se han leído como contexto, no como evidencia de lo que pide Alejandro. No se han utilizado fuentes externas ni se ha intentado completar la normativa fiscal por cuenta propia. Este documento revisa vuestra propuesta; no sustituye la negociación pendiente por una especificación final.

**Valoración:** la estructura temática es útil y la cobertura del núcleo es amplia. La principal debilidad es la fidelidad de algunos detalles: se convierten ejemplos en obligaciones, se omiten condiciones y se mezclan necesidades con soluciones técnicas. Los bloques son áreas funcionales, no clases UML ya identificadas.

**Prioridades de revisión:**

- **Alta:** puede cambiar el negocio, permitir una operación indebida, generar un compromiso no expresado o impedir justificar el requisito ante el cliente.
- **Media:** la necesidad está respaldada, pero falta una condición, excepción, permiso, resultado o parte relevante.
- **Baja:** terminología, organización o precisión de redacción sin cambio sustancial de comportamiento.

La prioridad indica la importancia de corregir la extracción, no la prioridad de implementación ni la dificultad técnica. “Bien encaminado” tampoco significa que sus criterios de aceptación estén completos.

## Correcciones que conviene abordar primero

1. **Trazabilidad de toda la lista.** Los números [8], [9], etc. no tienen una correspondencia verificable en el material aportado. La original utiliza Pxxx y la ampliada tiene solo 16 páginas. Si esos números pertenecen a una bibliografía o a referencias de otra herramienta, incorporad su mapa; de lo contrario, sustituidlos por O/Pxxx y A/página + párrafo. Un requisito compuesto puede necesitar varias fuentes.
2. **RNF-REN-01:** los dos segundos son una propuesta del equipo, no una cifra dictada por Alejandro. Falta acordar cómo se medirá el rendimiento.
3. **RF-SEG-01:** no existe autorregistro, tampoco para empleados con dominio válido. Las cuentas se crean o invitan por personal autorizado.
4. **RF-NOT-01:** crear un documento o borrador no es la condición de envío. Hay emisión, aprobación cuando corresponda y registro independiente del resultado de envío.
5. **RF-NOT-03:** los días tres y cinco no deben fijarse como fechas del calendario ni aplicarse ignorando condiciones pactadas, como treinta días. La cadencia es configurable y el pago detiene el flujo.
6. **RF-FAC-04:** Alejandro rechaza una enumeración cerrada dictada por él. Separad el análisis del ciclo de vida de los estados de cobro, entrega y disputa que pueden coexistir.
7. **RF-FAC-05:** falta de datos fiscales bloquea; importe anómalo advierte y no siempre bloquea. Las aprobaciones económicas tienen reglas propias.
8. **RF-FAC-10:** el cierre afecta a cambios económicos ordinarios; existen excepciones auditadas y reapertura con permiso superior y motivo.
9. **RNF-SEG-01 y RNF-SEG-03:** no se exige expresamente cifrar todo en almacenamiento ni obligar a usar enlaces temporales con tokens. Sí se exige proteger datos, cifrar comunicaciones y autorizar las descargas.
10. **RF-COB-02:** Stripe simulado es prioritario; diseñar para otras fuentes no equivale a exigir tres integraciones bancarias reales.

## Revisión de cada requisito funcional

### Bloque 1. Clientes, contactos y suscripciones

- **RF-CLI-01 — Media, bien encaminado.** La separación de nombre comercial y razón social, datos fiscales, país y moneda está respaldada. Sector aparece en los filtros, pero la distinción estricta entre “país comercial” y “moneda fiscal” es vuestra organización del dato. Añadid validación según país cuando se conozca, sin asumir formato español para todos los identificadores ni fiscalidad internacional automática. Separad datos mínimos para crear ficha de los imprescindibles para activar recurrencia o emitir. **Fuente:** A/p. 2, datos comerciales y fiscales; A/p. 11, calidad de datos; A/p. 12, activación sin datos suficientes; O/P137, P141.

- **RF-CLI-02 — Media, incompleto.** Bien conservar el histórico al inactivar contactos. Falta conservar los destinatarios de cada envío aunque luego cambien los contactos; no basta guardar la lista actual. La posibilidad de un contacto asociado a varias sociedades aparece como apertura del modelo, no como obligación inequívoca de implementar toda esa gestión ahora. **Fuente:** A/p. 2, contactos múltiples y consultores; A/p. 5, reintentos de entrega.

- **RF-CLI-03 — Media, incompleto.** Añadid la posibilidad de asociar un documento firmado externamente y explicitad que la suscripción mensual no impone permanencia anual. La relación comercial y la factura son objetos distintos. Los conceptos configurados en la suscripción sirven para generar las líneas recurrentes. **Fuente:** A/p. 2, relación comercial; A/p. 4, líneas de facturación; O/P211.

- **RF-CLI-04 — Media, incompleto.** El cálculo y la previsualización son correctos; “muestreo” debería ser “previsualización”. Faltan la primera factura proporcional y la mensualidad normal del día uno siguiente, la excepción acordada sin prorrateo y el inicio futuro. Documentad cómo se calcula con meses de distinta duración y alta en último día: Alejandro pide decidir una regla coherente, no proporciona la fórmula. **Fuente:** A/p. 3-4, recurrencia y fecha futura; O/P212.

- **RF-CLI-05 — Media, incompleto.** Añadid fuente y fecha del dato anual, revisión pendiente si no se dispone de él, registro del aprobador y precios anterior/nuevo, y fecha de efecto. Un cambio no reescribe meses anteriores; una regularización retroactiva necesita decisión explícita y aprobada. El dato puede introducirse manualmente o proceder de una fuente simulada. **Fuente:** A/p. 2, tarifas; A/p. 10, campaña de revisión y corrección de datos; O/P114, P146, P180-P183.

- **RF-CLI-06 — Media, bien encaminado.** “Primer mes gratuito” está respaldado; “periodo de prueba” añade una modalidad que no se define expresamente. Sustituidla por gratuidad temporal acordada o marcad la interpretación. Registrad vigencia de descuentos y aplicación/caducidad. Los umbrales y el nivel de aprobación son configurables; no fijéis cifras ni una escalada incondicional al superadministrador. **Fuente:** A/p. 2-3, excepciones; A/p. 15, descuento caducado.

- **RF-CLI-07 — Alta, mezcla dos funciones y pierde condiciones.** Separad pausa y baja. La pausa tiene motivo, fecha de inicio y fecha prevista de reactivación **si se conoce**; al llegar, avisa y respeta la política de confirmación. La baja necesita fecha efectiva y puede recibirse o registrarse; desde esa fecha cesan nuevas mensualidades, aunque continúe el recobro anterior. No confundid pausa de suscripción con pausa de recordatorios. **Fuente:** A/p. 4, pausas y bajas; O/P098, P154, P175-P179, P192, P203.

- **RF-CLI-08 — Media, bien encaminado.** Reactivar exige comprobar que es la misma entidad y que puede conservarse legalmente su ficha. Detectar un duplicado produce una advertencia, no una fusión automática. La fusión administrativa aparece condicionada a que decidáis implementarla. **Fuente:** A/p. 4, reactivación y duplicados; A/p. 11, calidad de datos; O/P100, P112, P185-P187.

- **RF-CLI-09 — Media, incompleto.** La búsqueda pedida es global: nombre comercial, razón social, identificador, contacto, número de factura y posiblemente correo. Vuestra formulación la reduce a clientes. Separad búsqueda de gestión de etiquetas; “impagado” no se sustituye por una etiqueta manual. Vistas guardadas, favoritos y recientes aparecen como mejoras posibles. **Fuente:** A/p. 6, búsqueda; A/p. 9, etiquetas; A/p. 11, acceso rápido; O/P141.

### Bloque 2. Facturas

- **RF-FAC-01 — Media, bien encaminado.** Deben generarse facturas nuevas, no reenviarse el mismo PDF mensualmente. Debe aplicarse la suscripción vigente, con inicio, pausas, baja efectiva, tarifa aprobada y descuentos vigentes. Añadid recuperación de ejecuciones pendientes tras caída, mediante referencia al requisito de fiabilidad. El día uno está confirmado; una hora exacta obligatoria no. **Fuente:** A/p. 3-4, recurrencia; A/p. 8, recuperación; A/p. 15, escenario de excepciones; O/P156, P162, P173, P182-P183, P212.

- **RF-FAC-02 — Media, incompleto.** Las líneas requieren concepto, cantidad, precio unitario, descuento cuando aplique e impuesto. El catálogo ofrece valores orientativos ajustables y no cambia facturas históricas al editarse. Diferenciad la gestión del catálogo de la creación de facturas. Las recurrentes también parten de líneas configuradas. **Fuente:** A/p. 4, puntuales y catálogo; O/P037, P147.

- **RF-FAC-03 — Alta, precisar alcance de unicidad y series.** El identificador es la combinación serie/número; la unicidad del número se exige dentro de la serie. La original sí pide numeración correlativa. En borrador puede no consumirse número definitivo; al emitir debe asignarse de forma segura bajo concurrencia. Reintentar un envío conserva factura y número. Una serie rectificativa separada aparece como posibilidad; no atribuyáis al cliente la obligación de activar siempre exactamente dos series. **Fuente:** A/p. 3, numeración; O/P218.

- **RF-FAC-04 — Alta, modelado demasiado cerrado.** No afirméis que la lista es un flujo formal ya establecido por Alejandro: él pide analizarlo y dice que no es una enumeración cerrada. Además, falta aprobada/lista para emitir. Una factura enviada puede estar vencida y en disputa; una lista plana puede ocultar esa coexistencia. La separación en dimensiones y las transiciones exactas son propuestas del equipo que hay que justificar. Definid eventos, permisos y consecuencias. **Fuente:** A/p. 3, ciclo de vida; A/p. 5, disputa y cobros; A/p. 13, entrega.

- **RF-FAC-05 — Alta, confunde bloqueo y advertencia.** Separad vista previa, bloqueo por datos fiscales imprescindibles, advertencia por importe anómalo y solicitud de aprobación cuando una regla económica lo exige. Alejandro admite que una anomalía no siempre bloquee, por ejemplo en un proyecto puntual caro. La regla de anomalías debe ser configurable. **Fuente:** A/p. 4, validación y anomalías; A/p. 3, aprobaciones.

- **RF-FAC-06 — Media, incompleto y con añadido.** El núcleo está respaldado. Faltan fechas, líneas, bases, total, condiciones de pago, datos fiscales y contacto de soporte. El IBAN no se exige expresamente en estas transcripciones: si lo proponéis, marcadlo como propuesta. Es esencial conservar el PDF original o garantizar una reproducción consistente pese a cambios de logo o plantilla. **Fuente:** A/p. 4, PDF corporativo; O/P090, P150, P218.

- **RF-FAC-07 — Media, bien encaminado con matiz.** A/p. 10 respalda no editar directamente una emitida para corregir un error o devolver parte y crear un documento vinculado. A/p. 3 matiza los cambios relevantes según las reglas de gestoría: no extendáis la prohibición sin distinguir documento económico y metadatos operativos como comentarios o entrega. Faltan permiso administrativo, aprobación según importe y efecto de rectificativas en el saldo. Registrad la evolución respecto a la edición trimestral original. **Fuente:** A/p. 3 y 10, rectificación; O/P083-P085.

- **RF-FAC-08 — Alta, incompleto y con bloqueo no definido.** Falta factura puntual de importe muy alto y explicación del motivo de aprobación. “Congelar” no define qué queda bloqueado; lo expresamente pedido es aprobación antes del envío en los casos sensibles. Documentad el punto de emisión dentro de vuestro flujo. Faltan pendiente/aprobada/rechazada, comentario, separación de funciones cuando corresponda y reasignación o suplencia. La recurrente normal de suscripción aprobada no necesita aprobación manual cada mes. **Fuente:** A/p. 3, workflow; A/p. 12-13, bandeja y suplencias.

- **RF-FAC-09 — Media, precisar alcance.** La importación histórica es una necesidad añadida para migración futura; no la presentéis sin distinguirla del núcleo inicial. No debe disparar emails al cliente ni consumir numeración nueva; conserva número y documento originales si están disponibles, y marca migrada. “No disparar avisos de cobro” es más estrecho que lo pedido: la importación tampoco envía de repente la propia factura. Acordad cómo se incorporan deudas migradas al seguimiento posterior; no inventéis una exclusión permanente. **Fuente:** A/p. 6, importación histórica.

- **RF-FAC-10 — Alta, restricción excesiva.** Se trata de cierre **administrativo**, no de incorporar contabilidad completa. Bloquea cambios ordinarios en elementos económicos, no toda modificación operativa. Existen procedimiento excepcional auditado y reapertura con permiso superior y motivo. Cierra un administrador autorizado. **Fuente:** A/p. 13, históricos y cierres.

### Bloque 3. Cobros y conciliación

- **RF-COB-01 — Media, bien encaminado.** La práctica necesita consultar pagos y recibir eventos simulados, sin acceder al Stripe real ni cobrar dentro de la aplicación. Añadid movimiento sin referencia a revisión manual y vinculad la deduplicación con RNF-DIS-02. “Pasarela” es el colaborador externo, no una función propia de cobro del sistema. **Fuente:** A/p. 5, Stripe; A/p. 10, integraciones; O/P074-P075, P106-P108, P147, P195-P196.

- **RF-COB-02 — Alta, puede inflar el alcance.** Alejandro pide una conciliación extensible a otras fuentes, pero prioriza Stripe simulado. No exige integrar cuentas reales de Stripe, Revolut y banco en esta entrega. Conservad los datos del movimiento: importe, fecha, moneda, concepto y referencia. Una coincidencia clara se propone o concilia según política; una dudosa se revisa. El algoritmo concreto, incluido el uso de fechas o tolerancias, es diseño pendiente, no una regla dictada. **Fuente:** A/p. 5, fuentes y coincidencias; A/p. 10, integraciones prioritarias; O/P039, P074.

- **RF-COB-03 — Media, bien encaminado.** Está respaldado tratar diferencias de importe sin falsear una liquidación correcta. Dejad explícito que no se ofrece fraccionamiento comercial. Diferenciad importe recibido, importe aplicado y diferencia pendiente; acordad estados y tratamiento del exceso, pues no hay un flujo detallado de devolución definido. **Fuente:** A/p. 5, importes incorrectos; O/P174-P175.

- **RF-COB-04 — Media, incompleto.** Conservad también la conciliación original, quién o qué regla la hizo y el movimiento asociado. Revertir no elimina el evento anterior. El registro debe explicar la historia completa, no solo el motivo de desvinculación. **Fuente:** A/p. 5, reversión y trazabilidad.

- **RF-COB-05 — Media, incompleto.** La decisión exige motivo y aprobación, además de autorización. Distinguid incobrable, cancelada, anulada, rectificada y pagada; pagada exige cobro detectado o validado. No impondría un “ajuste de saldo” de mecánica contable concreta sin acordarlo: puede requerirse otro documento. **Fuente:** A/p. 5, deuda incobrable; A/p. 10, saldo y rectificativas.

- **RF-COB-06 — Media, incompleto.** Cambiad “obligatoriedades” por “obligaciones”. Debe consultar por identificador, devolver existencia de obligaciones y detalle mínimo autorizado. Faltan contrato documentado, autenticación de API separada, permisos, límites razonables y registro de llamadas importantes. Una API externa no puede eludir las reglas de la interfaz. El endpoint de solicitud de baja aparece como posibilidad adicional. **Fuente:** A/p. 10, API; O/P203, P212.

### Bloque 4. Comunicaciones e incidencias

- **RF-NOT-01 — Alta, desencadenante incorrecto.** “Al crearse el documento” puede enviar borradores o facturas pendientes de aprobación. La fuente habla de envío automático cuando corresponde, por defecto al contacto de facturación. Identificad la condición de envío dentro del ciclo de vida y registrad canal, intento, fecha, destinatario y resultado. Un fallo no crea una factura nueva. **Fuente:** A/p. 3, aprobación antes de enviar; A/p. 4-5, envío; A/p. 13, estados de mensajes; O/P088, P111.

- **RF-NOT-02 — Media, incompleto.** Además de registrar el rebote, la factura no debe figurar como correctamente notificada. Diferenciad envío original y reintentos, y permitid otro contacto según configuración. No equiparéis petición aceptada por servidor, mensaje enviado, entregado y leído; lectura solo si se conoce. **Fuente:** A/p. 5, rebotes; A/p. 13, observabilidad de mensajes.

- **RF-NOT-03 — Alta, faltan precedencia y fin del flujo.** Los días tres y cinco son ejemplos de la política habitual, no fechas mensuales universales. El plazo y la cadencia son configurables; las condiciones pactadas prevalecen. El flujo para al detectar/validar pago o por intervención autorizada. Estableced con el cliente la referencia temporal y el tratamiento de recordatorios previos en plazos especiales; no deduzcáis silenciosamente “cinco días antes”. **Fuente:** A/p. 5, recordatorios; O/P088, P123, P144, P157-P158.

- **RF-NOT-04 — Media, incompleto.** Bien motivo y revisión; falta visibilidad interna de la deuda y aviso/tarea al terminar la pausa. No cambia el saldo ni implica pausa de la suscripción. Una incidencia puede suspender recordatorios si se indica expresamente. **Fuente:** A/p. 5, seguimiento pausado; A/p. 9, incidencias.

- **RF-NOT-05 — Media, incompleto.** Falta pago confirmado al responsable, disputa y aprobación rechazada, entre otros eventos relevantes. Administrador ve bandeja global; usuario operativo, su ámbito. Hay leído y atendido/resuelto, con prioridades, y preferencias de canal/resumen; abrir una notificación no resuelve la deuda. Corregid “una centro”. **Fuente:** A/p. 6, notificaciones; A/p. 12, preferencias; O/P123, P196, P199-P201.

- **RF-NOT-06 — Media, asociación imprecisa.** La incidencia se asocia a cliente y **opcionalmente** factura, no a uno u otro indistintamente. Faltan estado, comentarios, adjuntos y resolución al cerrar. Puede pausar recordatorios por decisión explícita. Sigue siendo gestión interna; no crea un portal de tickets para clientes. **Fuente:** A/p. 9, incidencias y comentarios.

- **RF-NOT-07 — Media, incompleto.** Las menciones están respaldadas, especialmente en factura o incidencia; no limitad el alcance olvidando esta última. Los comentarios son internos, no enviados automáticamente al cliente. Hay notas normales en el ámbito autorizado y notas administrativas restringidas. Añadid ese control o vinculadlo al modelo de permisos. **Fuente:** A/p. 9, comentarios; A/p. 13, notas sensibles.

### Bloque 5. Usuarios y permisos

- **RF-SEG-01 — Alta, ambigüedad de autorregistro.** La ampliada dice expresamente que no hay autorregistro. Una dirección corporativa válida no concede acceso por sí sola; superadministrador o administrador con permiso crea/invita y desactiva cuentas. Falta recuperación de contraseña y caducidad de sus enlaces. El dominio autorizado es configuración; no confundid validar dominio con verificar la propiedad del buzón, que no se especifica como procedimiento. **Fuente:** A/p. 6-7, usuarios; A/p. 8, dominio; O/P138, P141, P205.

- **RF-SEG-02 — Media, bien encaminado.** Los tres perfiles tienen respaldo en la ampliada. Especificad capacidades, no solo nombres o una jerarquía que presuponga herencia irrestricta. Superadministración tiene configuración profunda; administradores operan según permisos; operativos actúan en asignaciones. Aprobaciones sensibles pueden exigir separación de funciones incluso entre perfiles elevados. **Fuente:** A/p. 7, roles; A/p. 12, aprobaciones; O/P119, P147, P149, P151.

- **RF-SEG-03 — Media, incompleto.** Añadid asignar y desasignar, herencia de tareas pendientes al nuevo responsable y conservación de autoría histórica. Debe aplicarse también a exportaciones, descargas y API, con rechazo en servidor al acceder por URL a una factura ajena. La creación de facturas por operativo depende del permiso otorgado, según la ampliación. **Fuente:** A/p. 6-7, exportación y asignaciones; A/p. 11, URLs; O/P147, P149, P159-P161.

- **RF-SEG-04 — Media, incompleto.** La delegación la realiza un administrador, conserva la asignación principal y caduca al finalizar el intervalo. La suplencia de aprobadores es otra función relacionada que vuestra redacción no cubre. **Fuente:** A/p. 7, sustituciones; A/p. 13, aprobadores ausentes.

- **RF-SEG-05 — Media, necesidad válida y solución abierta.** El comportamiento es evitar sobrescritura silenciosa y detectar/resolver conflicto. Bloqueo es una alternativa, no un mecanismo obligatorio. Además, emisión/numeración/conciliación deben ser consistentes bajo concurrencia. Puede expresarse como RNF de integridad con una función de aviso de conflicto si os resulta más claro. **Fuente:** A/p. 7, concurrencia; A/p. 3, numeración; A/p. 13, doble clic.

- **RF-SEG-06 — Media, incompleto.** La expiración e invalidación están respaldadas; el tiempo concreto está por definir. Falta cierre de sesión voluntario y protección básica frente a fallos repetidos de login. “Programado” no tiene por qué significar que exista una pantalla para configurar todos esos valores: eso sería una decisión adicional. **Fuente:** A/p. 11, sesiones.

### Bloque 6. Trabajo diario e informes

- **RF-INF-01 — Media, incompleto.** Faltan vencidas, revisiones anuales y otras tareas asignadas. Debe permitir ir al elemento para resolverlo con pocos clics y respetar el ámbito autorizado. Evitad que duplique literalmente la bandeja de avisos: una reúne eventos y la otra facilita el trabajo pendiente. **Fuente:** A/p. 6, pantalla diaria.

- **RF-INF-02 — Media, incompleto y con métrica propuesta.** “Tasa de impagos” es una propuesta razonable, pero no aparece expresamente como indicador en los párrafos del dashboard. Sí aparecen trimestre, vencido, tiempo medio de cobro, evolución, clientes con mayor deuda y previsión sencilla. El panel debe explicar el origen de cada cifra y permitir llegar al detalle. No confundid facturado, cobrado y saldo. **Fuente:** A/p. 6, dashboard; A/p. 10, explicación de cifras; O/P104, P130-P131.

- **RF-INF-03 — Media, incompleto.** Faltan país, tipo recurrente/puntual y moneda cuando tenga sentido. Las exportaciones deben registrar fecha/hora, filtros y usuario y auditarse si son masivas y sensibles. Retención de informes temporales distinta de conservación de facturas. CSV debe preservar tildes y nombres extranjeros. **Fuente:** A/p. 6, informes; A/p. 11, compatibilidad; A/p. 13-14, auditoría y retención.

- **RF-INF-04 — Media, incompleto.** Además de previsualizar/mapear/validar, debe poder decidirse corregir fichero o importar filas válidas según política. La operación registra creados, actualizados, rechazados y motivos. No inventéis qué columnas identifican una actualización: queda por acordar. Tras la ampliación, CSV es una integración prioritaria, no algo meramente opcional porque lo fuese en la original. **Fuente:** A/p. 6, CSV; A/p. 10, prioridades; O/P141.

- **RF-INF-05 — Media, añadido no demostrado y omisiones.** El paquete para gestoría está respaldado, pero “resumen de IVA” no se pide expresamente como componente del paquete. Se habla de listado de emitidas, rectificativas, cobros y PDFs o ZIP organizado, con formato configurable/acordado. Faltan fecha de generación, periodo y versiones al regenerar. Exportar no obliga a dar acceso web a la gestoría. **Fuente:** A/p. 13, gestoría; O/P146, exclusión de Verifactu.

### Bloque 7. Configuración

- **RF-CFG-01 — Media, incompleto.** Faltan tabla de rangos y tarifas, dominio, logo/plantilla, monedas habilitadas, impuestos disponibles, canales y políticas de automatización. “Tipos de IVA” limita demasiado el catálogo de impuestos configurables sin exigir fiscalidad mundial. Validar/auditar cambios y proteger los históricos es parte del comportamiento. **Fuente:** A/p. 2, tarifas e impuestos; A/p. 8, configuración.

- **RF-CFG-02 — Media, incompleto.** Añadid elección de idioma por cliente/contacto, variables de responsable y soporte, aviso si faltan variables y versión/historial de plantilla utilizada. La interfaz interna puede empezar en español; lo mínimo de dos idiomas se pide para las plantillas principales, no para traducir todo el producto. **Fuente:** A/p. 8-9, plantillas y multidioma.

- **RF-CFG-03 — Baja, bien encaminado.** La fuente admite un entorno de prueba o una forma de simular antes de activar. Separad envío de prueba y previsualización del calendario si necesitáis verificarlos individualmente. No deduzcáis que Alejandro exige una infraestructura de sandbox sofisticada. **Fuente:** A/p. 8, simulación previa.

- **RF-CFG-04 — Media, incompleto.** La pantalla de salud incluye última generación, cola de correo, errores recientes de integración y último backup correcto. El registro de ejecuciones incluye cantidades, fallos y causas, también en recordatorios, conciliación e informes programados. Monitorizar es una función; reintentar sin duplicar y continuar ante fallos son propiedades de fiabilidad separadas. **Fuente:** A/p. 8, ejecuciones; A/p. 10, monitorización; A/p. 11, logs frente a auditoría.

## Revisión de cada requisito no funcional

### Rendimiento y eficiencia

- **RNF-REN-01 — Alta, cifra sin respaldo.** Alejandro pide respuesta prácticamente inmediata con conexión normal y miles de clientes; no fija dos segundos. Podéis proponer ese objetivo, identificándolo como propuesta pendiente de validación. Definid operaciones, volumen, dispositivo/red, concurrencia y criterio de medición; “condiciones normales” no permite verificarlo. **Fuente:** A/p. 8, rendimiento; A/p. 14, objetivos de usabilidad.

- **RNF-REN-02 — Media, bien encaminado e incompleto.** Segundo plano y no congelar la interfaz están expresamente pedidos. Faltan estado/progreso, aviso al terminar y persistencia de la tarea al cerrar/reabrir la página. 3.000 PDFs es un escenario narrado, no una capacidad máxima ni plazo comprometido. El procesamiento asíncrono también incluye funciones observables de consulta de tareas. **Fuente:** A/p. 8, informes pesados; A/p. 13, segundo plano.

- **RNF-REN-03 — Media, categoría y diseño.** La precisión monetaria es integridad/corrección, no velocidad. La fuente pide precisión decimal, totales consistentes y regla de redondeo documentada. “Tipos exactos” puede ser decisión técnica justificada, no la única solución posible; cualquier solución debe preservar los céntimos conforme a la regla. Añadid igualdad entre datos guardados, PDF e informes. **Fuente:** A/p. 12, importes.

### Usabilidad y accesibilidad

- **RNF-USA-01 — Media, bien encaminado.** “Completamente adaptativa” es poco verificable. Identificad tareas móviles esperadas: consultar, revisar pago/impago, incidencia y aprobación urgente, además de las operaciones descritas en la original. La ampliada no espera configurar series complejas en móvil. Compatibilidad con navegadores actuales Android/iOS es un criterio independiente. **Fuente:** A/p. 9, movilidad; A/p. 11, compatibilidad; O/P046, P141, P217.

- **RNF-USA-02 — Media, bien encaminado pero insuficientemente medible.** El objetivo de menos de un minuto sí aparece en la original y se mantiene en la ampliada; no es inventado. Falta escenario y perfil: usuario habitual, datos listos, qué inicia/finaliza cada operación y si se mide cliente y suscripción juntos o por separado. Pocos clics necesita un criterio propuesto y validado. La ampliada también pide prueba con usuario que conoce administración pero no la app, con ayuda mínima. **Fuente:** O/P043, P216; A/p. 8 y 14, usabilidad.

- **RNF-USA-03 — Media, bien encaminado.** Añadid uso con zoom y controles independientes de hover. Contraste, etiquetas, teclado y errores comprensibles sí aparecen. Un estándar y nivel formal concreto, por ejemplo WCAG AA, sería vuestra propuesta: no figura como compromiso cerrado en la entrevista. **Fuente:** A/p. 9, accesibilidad.

- **RNF-USA-04 — Baja, absolutismo innecesario.** “Patrones visuales idénticos en todos los formularios” es más rígido que consistencia. Conservad posiciones y comportamiento previsibles para acciones equivalentes, y adaptad lo necesario a cada tarea. Los errores deben expresarse en lenguaje de negocio, sin datos técnicos sensibles. **Fuente:** A/p. 9, UX; A/p. 11, logs; A/p. 14, consistencia.

### Seguridad y privacidad

- **RNF-SEG-01 — Alta, mezcla protección y solución no exigida.** La fuente no obliga expresamente a cifrar en reposo todos los datos fiscales y personales. Sí exige comunicaciones cifradas, contraseñas nunca en texto plano, protección de documentos, minimización y conservación. Separad esos objetivos. El almacenamiento cifrado puede ser una propuesta de diseño, identificada como tal. “Conforme a normativa vigente” no sustituye definir la política con gestoría; no inventéis normas o años de retención. **Fuente:** A/p. 7-8, seguridad y privacidad; A/p. 13-14, conservación; O/P219.

- **RNF-SEG-02 — Baja, correcto.** Separar secretos del código/repositorio está respaldado. La restricción no se limita al repositorio público: la fuente dice que no estén en el repositorio. No exige una tecnología específica de gestión de secretos. **Fuente:** A/p. 7, secretos; A/p. 11, despliegue.

- **RNF-SEG-03 — Alta, mecanismo obligatorio no respaldado.** La obligación es autenticar y autorizar cada acceso según cliente/factura y evitar URLs públicas adivinables. **Si** se generan enlaces temporales, caducan. No se exige utilizarlos siempre ni se afirma que todos los documentos estén cifrados en almacenamiento. No llaméis a esto “documentos cifrados” sin una propuesta técnica explícita. **Fuente:** A/p. 7, documentos sensibles; A/p. 11, autorización de URLs.

### Fiabilidad y recuperación

- **RNF-DIS-01 — Media, correcto e incompleto.** Incluid recuperación de la ejecución no iniciada durante una caída, además de reanudar una iniciada. No perder emisiones es tan relevante como no duplicarlas. Falta cubrir recarga/doble clic y reintentos de envío/conciliación mediante requisitos relacionados. **Fuente:** A/p. 3, reintentos; A/p. 8, disponibilidad; A/p. 13, doble clic.

- **RNF-DIS-02 — Baja, correcto.** La deduplicación de eventos de pago está expresamente pedida. Delimitad recepción repetida del mismo evento frente a pagos distintos de importe idéntico. Su relación principal es con RF-COB-01 y la conciliación; no con cierre de periodos. **Fuente:** A/p. 5, Stripe; A/p. 15, evento duplicado.

- **RNF-DIS-03 — Media, correcto e incompleto.** Un fallo individual no detiene el resto, pero también debe identificarse su causa, registrarse el resultado y avisar a quien pueda resolverlo. No es solo un “fallo técnico”: ausencia de contacto, pausa, baja efectiva u otra excepción requieren tratamientos distintos. **Fuente:** A/p. 8, ejecución por cliente; A/p. 15, escenario del día uno.

### Escalabilidad y arquitectura

- **RNF-ESC-01 — Media, volumen respaldado y absoluto no verificable.** Miles de clientes y cientos de miles de facturas sí aparecen; también decenas o centenares de usuarios internos, que omitís. “Sin degradación” requiere un umbral y escenario, no puede prometerse para cualquier carga. El objetivo de crecimiento debe ligarse a rendimiento medido y a no rehacer el modelo. No se especifica una cifra de usuarios simultáneos. **Fuente:** A/p. 8, escala; O/P170-P171.

- **RNF-ESC-02 — Baja, correcto con aclaración.** Se exige independencia operativa respecto a Brain; debe seguir funcionando si Brain cambia o desaparece. No prohíbe una API o integración futura. Podéis clasificarlo como restricción arquitectónica en lugar de escalabilidad. **Fuente:** A/p. 1, independencia; A/p. 10, API; O/P092-P096.

### Auditoría y mantenimiento

- **RNF-MAN-01 — Media, mezcla función, propiedad y diseño.** Registrar y consultar/filtrar auditoría son funciones; impedir reescribir el pasado es integridad/seguridad; una “tabla” es solución técnica. La fuente incluye clientes, datos fiscales, vencimientos, descuentos, asignaciones, disputas, conciliaciones y configuración, además de lo que ya mencionáis. Valores previo/nuevo están expresos para cambios de tarifa y son una buena propuesta para otros cambios, no un contenido universal aplicable a toda acción. El superadministrador consulta sin reescribir. Contemplad anonimización cuando proceda sin destruir la trazabilidad necesaria. **Fuente:** A/p. 2, aprobación de tarifa; A/p. 7, auditoría; A/p. 13, exportaciones.

- **RNF-MAN-02 — Media, correcto y clasificable mejor.** Corresponde principalmente a recuperabilidad. Alejandro pide política definida, copias de datos/documentos y demostrar restauración, no solo redactar un procedimiento. Frecuencia, retención, pérdida admisible y tiempo de recuperación quedan pendientes de concretar; no inventéis valores. Privacidad y backups requieren política compatible. **Fuente:** A/p. 7-8, backups y privacidad; O/P186-P188, P207-P208.

## Necesidades explícitas poco cubiertas o ausentes

Esta lista indica huecos de vuestra versión, no asigna IDs finales ni implica que todo deba entrar en el mismo hito. Primero decidid si ampliar un requisito existente o separar una función verificable.

### Huecos con impacto alto

- **Administración de cuentas:** alta/invitación por autorizado, desactivación manteniendo autoría, recuperación de contraseña y caducidad de enlaces. La autenticación por dominio no cubre estas funciones. **A/p. 6-7.**
- **Histórico documental y económico:** conservar PDF original o reproducción consistente; no alterar facturas antiguas por cambios de tarifas, catálogo, logo, plantilla o configuración. No basta bloquear la edición manual de una factura. **A/p. 2-4 y 8.**
- **Cálculo de factura:** cálculo de bases, impuestos y total coherentes con líneas y redondeo. La precisión decimal sola no especifica la función de cálculo. **O/P218; A/p. 4 y 12.**
- **Aprobaciones completas:** motivo, estado, comentario, permiso, separación de funciones según regla, reasignación/suplencia y recurrentes normales sin aprobación repetida. **A/p. 3 y 12-13.**
- **Trazabilidad del envío y del pago:** intento, resultado, fecha, destinatario, canal y reintentos; aviso de pago confirmado al responsable interno. La fuente no exige enviar un recibo PDF nuevo por el cobro. **O/P196, P199-P201; A/p. 5-6 y 13.**
- **Privacidad y conservación:** localizar datos personales de un contacto, eliminación/anonimización cuando proceda, política que considere activos/históricos/backups y conservación de documentos legales. Baja comercial no equivale a borrado de datos. **A/p. 7-8 y 13-14.**
- **Seguridad efectiva:** comunicaciones cifradas, contraseñas nunca en texto plano, autorización también en servidor/API/exportaciones, protección básica contra login repetidamente fallido. **A/p. 7, 10-11.**
- **Documentación y verificabilidad:** documentación breve de usuario, técnica de despliegue/mantenimiento, datos/API/configuración/restauración y reglas/decisiones; pruebas automáticas de reglas económicas y escenarios de aceptación comprensibles. La auditoría no sustituye documentación ni pruebas. **O/P128; A/p. 11 y 14-15.**

### Huecos con impacto medio

- **Inicio futuro y estados de facturación:** pendiente de activación, activo, pausado, baja solicitada/inactivo y consecuencias explícitas. No convertir prospectos en un CRM completo. **A/p. 3-4 y 12.**
- **Historial de negocio del cliente:** línea temporal de alta, responsable, tarifa, factura, pago, incidencia, pausa, baja y reactivación; distinta de auditoría técnica completa. **A/p. 11.**
- **Adjuntos:** pedido, presupuesto aceptado, justificante, documento de gestoría, con tipo/descripción, permisos, límites de formatos/tamaño y prevención de ejecución peligrosa. Incluye documento comercial firmado fuera. **A/p. 2 y 9-10.**
- **Acciones masivas:** cantidad de afectados, confirmación cuando sea sensible/destructiva, resultados con éxitos y errores; sin marcar masivamente pagadas sin controles. **A/p. 9.**
- **Tareas largas:** seguimiento de estado/progreso, permanencia al cerrar pestaña y aviso de finalización. **A/p. 8 y 13.**
- **Fechas y zonas horarias:** instantes consistentes y visualización adecuada; fecha legal de factura según fecha de negocio, no tomada sin más del servidor. **A/p. 9.**
- **Despliegue y compatibilidad:** entorno desarrollo/pruebas y puesta en producción reproducible, tecnología libre o razonablemente accesible, navegadores modernos, PDF estándar y CSV sin corrupción de caracteres. No obliga a elegir Go/React. **O/P147, P151; A/p. 11.**
- **Datos de prueba:** ficticios/anonimizados, separados de producción; no usar datos reales en repositorios ni capturas de memoria. **A/p. 13.**
- **Uso de formularios y recuperación:** valores por defecto visibles, preservar datos ante errores y borradores/deshacer cuando tenga sentido; confirmar acciones según gravedad. Parte de ello admite análisis, no aplicación indiscriminada. **A/p. 9 y 14.**
- **Retención diferenciada:** exportaciones e informes temporales con plazo configurable y documentos contables con política propia. **A/p. 13-14.**
- **Mantenibilidad real:** convenciones, migraciones, pruebas, documentación y configuración centralizada para que otro equipo continúe. “Auditoría + backups” no cubre por sí solo mantenibilidad. **A/p. 14-15.**

## Ampliaciones y posibilidades: no convertirlas todas en obligatorias

La ampliada mezcla necesidades directas, preferencias y opciones futuras. Marcad el alcance antes de escribir “el sistema debe” para todo.

- **Presupuestos y conversión a factura:** se plantea como ampliación interesante. **A/p. 9-10.**
- **Importación administrativa de facturas históricas:** nueva necesidad para migración futura, distinta del núcleo y de la importación CSV de clientes prioritaria. **A/p. 6 y 10.**
- **WhatsApp:** complementario, puede simularse; requiere número adecuado y consentimiento de canal. No exige proveedor real. **A/p. 4-5, 10 y 13.**
- **Informes programados:** el administrador podría configurar resúmenes; requiere destinatarios autorizados. **A/p. 8.**
- **API adicional de solicitud de baja:** ejemplo posible; la consulta de obligaciones pendientes sí es una necesidad identificada. **A/p. 10.**
- **Fusión de fichas:** si se implementa, administrativa y auditada; nunca automática por coincidencia fiscal. **A/p. 4.**
- **Multiempresa completa, centros de coste/proyectos, objetivos financieros, conversión de moneda para informes:** ampliaciones expresamente situadas fuera del mínimo o condicionadas. Los datos del emisor configurables y la moneda de la factura sí forman parte de la base. **A/p. 11-12.**
- **Alertas adicionales y calendario laboral:** posibilidades que requieren decidir reglas y alcance; no imponer calendarios mundiales ni un motor genérico ilimitado. **A/p. 12.**
- **Vistas guardadas, favoritos, recientes y métricas agregadas de uso:** mejoras posibles, sin sustituir autorización ni vigilar empleados. **A/p. 6, 11 y 14.**
- **Doble factor e IA:** no obligatorios para el mínimo. Si se añade IA, debe ser desactivable, respetar permisos y no decidir cambios económicos importantes sin confirmación. **A/p. 6-7 y 14.**

Tampoco está exigido que los clientes accedan a la web, que exista chat general/externo, que el sistema cobre, que se implemente Verifactu, que haya fiscalidad mundial automática o que se ofrezca fraccionamiento comercial. **O/P074-P075, P101, P146-P148, P175; A/p. 2-3, 5 y 9.**

## Contradicciones y evolución que deben quedar registradas

No es suficiente elegir una frase sin explicar su relación con las demás. La ampliada mantiene la base y luego concreta cambios; donde los concreta podéis justificar la interpretación, y donde no, registrar la pregunta.

1. **“Lector” solo consulta frente a operativo que edita.** O/P147 contiene la limitación; O/P149 y P159 amplían capacidades; A/p. 7 aclara que crea facturas si tiene permiso y trabaja en lo asignado. Vuestra elección de “Usuario Operativo” es adecuada, pero explicitad el permiso.
2. **Edición trimestral frente a documento emitido protegido.** O/P083-P085 permite edición hasta cambio de trimestre. A/p. 3 pide trazabilidad y reglas de gestoría; A/p. 10 define rectificativa para errores/devoluciones y A/p. 13 añade cierre administrativo y excepción. No conservar la edición libre trimestral como norma suficiente.
3. **Baja pendiente de pagar frente a cese de nuevas mensualidades.** O/P098, P154 y P168-P169 sugieren esperar pago, pero O/P176-P177 ya detiene facturas. A/p. 4 separa expresamente baja comercial y deuda, por lo que respalda vuestra intención de mantener recobro sin seguir facturando.
4. **Datos conservados para marketing frente a propósito administrativo.** O/P112 acepta una observación sobre marketing; A/p. 13 prohíbe usar automáticamente datos de facturación para campañas. Conservación y usos posteriores son decisiones distintas.
5. **Alta de cliente sí frente a respuesta “No”.** O/P209 niega de forma aislada crear un cliente, mientras O/P038, P080, P107, P159 y la ampliada describen repetidamente el alta. Registrad la inconsistencia; la interpretación coherente es mantener alta interna, con la reserva pendiente de aclaración del fragmento aislado.
6. **Stripe real frente a simulación.** O/P108 pide Stripe como mínimo; O/P147 permite simulación, confirmada por A/p. 5 y 10. La exigencia final de práctica es demostrar esa colaboración simulada.

## Cómo llevar vuestra versión a una revisión defendible

Conservad los IDs actuales para poder seguir los cambios. Cuando dividáis un requisito, usad una convención estable y mantened su relación con el ID anterior.

Para cada entrada, completad estas piezas:

- **Fuente verificable:** documento + Pxxx o página/párrafo.
- **Naturaleza:** necesidad expresada, interpretación del equipo, decisión pendiente o propuesta de diseño.
- **Actor y permiso:** quién inicia/autoriza, sobre qué ámbito.
- **Condición y resultado:** cuándo actúa y qué debe observarse.
- **Excepciones:** datos faltantes, conflicto, fallo externo, pausa, rechazo, duplicado.
- **Criterio de aceptación:** evidencia concreta; para RNF, escenario de medida y valores propuestos que aún necesiten validar.
- **Alcance:** base, ampliación aceptada o posible mejora, separado de prioridad.

No necesitáis una lista infinitamente larga ni duplicar todo entre RF y RNF. Una misma necesidad puede dar lugar a una función y una propiedad complementaria: por ejemplo, consultar una exportación es una función; impedir exportar clientes ajenos es una restricción transversal de seguridad. Referenciadlas entre sí en lugar de mantener versiones contradictorias.

### Ejemplos breves de corrección, sujetos a vuestra revisión

**RF-SEG-01, parte de autenticación:** “El sistema permitirá iniciar sesión con correo del dominio corporativo autorizado y contraseña a usuarios internos habilitados. Las cuentas serán creadas o invitadas por un superadministrador o administrador con permiso; no habrá autorregistro.” Separad recuperación de contraseña y administración de cuentas.

**RF-FAC-05, parte de validación:** “Antes de emitir, el sistema comprobará los datos fiscales imprescindibles y bloqueará la emisión indicando los ausentes. Los importes anómalos generarán una advertencia configurable; el bloqueo o aprobación adicional dependerá de la regla aplicable.” Separad previsualización y workflow si los verificáis de forma independiente.

**RF-FAC-10, cierre:** “Un administrador autorizado podrá cerrar administrativamente un periodo. El cierre impedirá cambios ordinarios en elementos económicos; las excepciones serán auditadas y la reapertura requerirá permiso superior y motivo.” Definid aún las operaciones afectadas y el permiso superior.

**RNF-REN-01, fuente y propuesta:** “Las búsquedas y aperturas habituales deberán ofrecer una respuesta fluida con miles de clientes.” Añadid después vuestro objetivo cuantitativo y escenario, rotulado **propuesta pendiente de validación**, en lugar de atribuir dos segundos a Alejandro.

## Preguntas de negocio que aún no están resueltas por la fuente

- ¿Qué regla exacta de prorrateo y redondeo se aplica y desde qué fecha de efecto?
- ¿Cómo se calculan los recordatorios previos para clientes con plazos especiales? ¿Se usa calendario laboral?
- ¿Qué operaciones económicas requieren aprobación, a partir de qué umbrales y con qué separación de funciones?
- ¿Qué cambios de una emitida pueden hacerse sin rectificativa, conforme a la regla que dé gestoría?
- ¿Qué modificaciones se consideran ordinarias en periodo cerrado y quién puede reabrirlo?
- ¿Qué política de conciliación permite automatismo, qué identifica una coincidencia inequívoca y cómo se resuelven excesos?
- ¿Qué escala y escenario se usarán para aceptar rendimiento, y qué política de backup/recuperación/conservación se aprobará?
- ¿Qué ampliaciones entran en el hito actual y cuáles quedan documentadas para evolución?

Estas preguntas no invalidan la extracción: identifican decisiones que la transcripción deja abiertas. Para una versión rigurosa, es mejor declararlas pendientes que convertir una elección del equipo en una afirmación del cliente.
