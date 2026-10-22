# Equivalencias y criterio de reducción

Propuesta de 19 de octubre de 2026. Acompaña a [Requisitos resumidos](requisitos-resumidos.md), que sigue las nueve secciones, numeración y tablas de la plantilla oficial v2. Las secciones sin contenido conservan únicamente su estructura, sin marcadores ni requisitos de ejemplo. El [documento detallado](requisitos.md) y su [mapa de fuentes](fuentes-y-equivalencias-requisitos.md) se mantienen intactos. O y A conservan el significado de ese mapa.

## Resultado y recomendación

Los 92 FR no representan 92 servicios independientes: varias filas son validaciones, salidas, excepciones o fases de un mismo proceso. Es razonable **reducirlos a 46 filas principales**, un 50 % menos, agrupando por servicio. No hay un máximo académico que obligue a esa cifra; es una propuesta editorial derivada de los grupos identificados, no un recorte de alcance.

Los NFR cubren propiedades de calidad diferentes y admiten menos fusión. Se proponen **23 en lugar de 28**, conservando las comprobaciones de los cinco pares fusionados. El conjunto pasa de 120 a 69 filas, un 42,5 % menos. Esto reduce la fragmentación de lectura; no reduce en la misma proporción las obligaciones ni las pruebas necesarias.

## Cómo se han agrupado

- Se reúnen pasos de un mismo servicio: importación y resultado; revisión anual, propuesta y registro; preparación y catálogo de conceptos; emisión y documento resultante.
- Se conservan separados servicios con finalidad o autorización distinta: pausa y baja; solicitud comercial y aprobación; emisión y rectificación; conciliación y declaración de incobrable; panel global y consulta del saldo del cliente.
- No se fusionan todas las funciones de un actor bajo «gestionar facturación» o «gestionar clientes»: ocultaría reglas y dificultaría comprobar cobertura.
- Las reglas económicas, permisos, excepciones y cuestiones abiertas siguen siendo obligatorias donde corresponda. La descripción detallada anterior se conserva como soporte para los futuros casos de uso y criterios de aceptación.
- No se crean UR ficticios ni se sustituyen reglas aún pendientes por cifras inventadas. Las partes incompletas y las cuestiones abiertas se conservan en el documento detallado.

## Funcionales: cobertura de los 92 originales

Cada FR original aparece exactamente en una agrupación. Los códigos nuevos tienen la marca R para evitar que, por ejemplo, FR-20 signifique cosas diferentes en documentos que aún no se han migrado. Estas equivalencias no actualizan por sí solas los diagramas ni los casos de uso.

| Propuesta | Servicio | IDs originales conservados | Fuentes primarias heredadas |
|---|---|---|---|
| FR-R01 | Autenticación y sesión | FR-01, FR-04, FR-05 | O/P138-P139; A/p. 6, usuarios internos; A/p. 6, usuarios internos; A/p. 11, sesiones |
| FR-R02 | Gestión de cuentas | FR-02, FR-03 | O/P118; A/p. 6, usuarios internos; A/p. 6, usuarios internos; A/p. 11, sesiones |
| FR-R03 | Roles y permisos | FR-06 | O/P149, P151; A/p. 7, roles |
| FR-R04 | Asignación y delegación | FR-07, FR-08 | O/P147; A/p. 7, asignación; A/p. 7, sustituciones temporales |
| FR-R05 | Gestión de empresas cliente | FR-09, FR-10, FR-12, FR-13 | O/P038, P080, P137, P159; A/p. 2, datos comerciales y fiscales; A/p. 11, calidad de datos; A/p. 12, activación; A/p. 4, duplicados; A/p. 11, calidad de datos; O/P100; A/p. 4, reactivación |
| FR-R06 | Gestión de contactos | FR-11, FR-15 | A/p. 2, contactos múltiples; A/p. 12, contacto de facturación |
| FR-R07 | Historial del cliente | FR-14 | A/p. 11, historial del cliente |
| FR-R08 | Importación de clientes | FR-16, FR-17 | O/P141; A/p. 6, importación CSV; A/p. 6, importación CSV |
| FR-R09 | Gestión de suscripciones | FR-18, FR-19, FR-22, FR-26 | O/P211; A/p. 1, relación comercial; A/p. 4, líneas recurrentes; A/p. 3, fecha futura; A/p. 12, datos fiscales y activación; A/p. 3-4, inicio y pausas; A/p. 12, estado del cliente |
| FR-R10 | Cuota inicial y prorrateo | FR-20, FR-21 | O/P212; A/p. 3, prorrateo; A/p. 3, excepción sin prorrateo |
| FR-R11 | Pausa y reactivación | FR-23, FR-24 | A/p. 4, pausa de suscripción; A/p. 4, reactivación de pausa |
| FR-R12 | Baja efectiva | FR-25 | O/P176-P179, P203; A/p. 4, baja |
| FR-R13 | Revisión anual de tarifas | FR-28, FR-29, FR-30 | O/P114, P146; A/p. 10, campaña anual; A/p. 2, validación humana; A/p. 10, revisión anual; A/p. 10, corrección de revisión |
| FR-R14 | Excepciones comerciales | FR-31 | A/p. 2, excepciones; A/p. 15, descuento caducado |
| FR-R15 | Gestión de aprobaciones | FR-32, FR-34, FR-35, FR-36 | A/p. 3, workflow; A/p. 12, bandeja de aprobaciones; A/p. 12, separación de funciones; A/p. 12-13, suplencias |
| FR-R16 | Preparación de facturas | FR-37, FR-38 | O/P037, P162; A/p. 4, puntuales; A/p. 4, catálogo ligero |
| FR-R17 | Cálculo de importes | FR-39, FR-40 | O/P218; A/p. 4, líneas; A/p. 12, precisión; A/p. 2, fiscalidad configurable; A/p. 12, moneda |
| FR-R18 | Validación y vista previa | FR-41, FR-42 | A/p. 4, validación previa; A/p. 4, importes anómalos |
| FR-R19 | Emisión y PDF | FR-43, FR-44 | O/P218; A/p. 3, emisión y numeración; O/P090, P150, P218; A/p. 4, PDF |
| FR-R20 | Consulta de facturas | FR-45, FR-70 | A/p. 3, ciclo de vida; A/p. 5, disputa; O/P147, P150; A/p. 7, documentos |
| FR-R21 | Facturación recurrente | FR-33, FR-46, FR-47 | A/p. 3, recurrentes normales; O/P156, P173, P182-P183, P212; A/p. 3-4, recurrencia; A/p. 15, día uno; A/p. 8, disponibilidad |
| FR-R22 | Corrección y rectificación | FR-48, FR-49 | O/P083-P085; A/p. 3 y 10, rectificación; A/p. 10, rectificativas |
| FR-R23 | Cierre de periodos | FR-50 | A/p. 13, cierres |
| FR-R24 | Envío y reintento de facturas | FR-51, FR-52, FR-53 | O/P088, P111; A/p. 3-4, envío; A/p. 2, destinatarios históricos; A/p. 4-5 y 13, envíos; A/p. 5, rebotes |
| FR-R25 | Vencimientos y recordatorios | FR-54, FR-55 | O/P088, P144; A/p. 5, vencimientos; O/P158; A/p. 5, recordatorios |
| FR-R26 | Pausa del recobro | FR-57 | A/p. 5, disputa; A/p. 12, permisos de pausa |
| FR-R27 | Confirmación del cobro | FR-56 | O/P123, P196, P199-P201; A/p. 5, pagos |
| FR-R28 | Plantillas y canales | FR-58, FR-59, FR-60, FR-61 | A/p. 4, canal por defecto; A/p. 13, consentimiento; A/p. 8-9, plantillas e idiomas; A/p. 8, simulación y plantillas; A/p. 8, simulación de automatizaciones |
| FR-R29 | Integración de cobros | FR-62 | O/P108, P147; A/p. 5 y 10, Stripe simulado |
| FR-R30 | Conciliación de movimientos | FR-63, FR-64, FR-65, FR-66 | A/p. 5, conciliación; A/p. 5, falta de referencia; O/P175; A/p. 5, importes incorrectos; A/p. 5, reversión |
| FR-R31 | Deuda incobrable o cancelada | FR-67 | A/p. 5, incobrables |
| FR-R32 | Saldo del cliente | FR-68 | A/p. 10, saldo y rectificativas |
| FR-R33 | Búsqueda y filtrado | FR-69 | O/P141; A/p. 6, búsqueda global |
| FR-R34 | Trabajo diario y avisos internos | FR-71, FR-72, FR-73, FR-74 | A/p. 6, trabajo diario; O/P199-P201; A/p. 5-6, notificaciones; A/p. 6, lectura y resolución; A/p. 6, preferencias; A/p. 12, reglas corporativas |
| FR-R35 | Incidencias administrativas | FR-75 | A/p. 9, incidencias |
| FR-R36 | Comentarios y adjuntos | FR-76, FR-77 | A/p. 9, comentarios; A/p. 13, notas sensibles; A/p. 9, adjuntos |
| FR-R37 | Panel financiero | FR-78 | O/P130-P131; A/p. 6 y 10, dashboard |
| FR-R38 | Informes y exportaciones | FR-79, FR-80, FR-81 | A/p. 6, informes; A/p. 13, exportaciones; A/p. 13, retención de informes |
| FR-R39 | Paquete para gestoría | FR-82 | A/p. 13, gestoría |
| FR-R40 | Operaciones masivas | FR-83 | A/p. 9, acciones masivas |
| FR-R41 | Configuración global | FR-27, FR-84 | A/p. 2, tarifas; O/P144, P151; A/p. 8, configuración |
| FR-R42 | Auditoría | FR-85, FR-86 | A/p. 7, auditoría; A/p. 13, exportación; A/p. 7, auditoría |
| FR-R43 | Supervisión de automatismos | FR-87, FR-88, FR-89 | A/p. 8, procesos automáticos; A/p. 10, monitorización; A/p. 8, operaciones pesadas; A/p. 13, tareas en segundo plano |
| FR-R44 | Copias y restauración | FR-90 | O/P186-P188; A/p. 7, backup |
| FR-R45 | Gestión de datos personales | FR-91 | A/p. 7, privacidad; A/p. 14, anonimización |
| FR-R46 | Consulta externa de deuda | FR-92 | O/P203, P212; A/p. 10, API |

## No funcionales: cobertura de los 28 originales

Se agrupan usabilidad y consistencia de interacción; rendimiento y escala; reintentos y eventos duplicados; protección de comunicaciones, contraseñas y secretos; documentación y despliegue reproducible. No se unen accesibilidad con mera adaptación a pantallas ni integridad monetaria con rapidez.

| Propuesta | Categoría | IDs originales conservados | Fuentes primarias heredadas |
|---|---|---|---|
| NFR-R01 | Usabilidad | NFR-01, NFR-07 | O/P043, P216; A/p. 14, usabilidad; A/p. 9 y 14, formularios y errores |
| NFR-R02 | Rendimiento y escalabilidad | NFR-02, NFR-04 | A/p. 8, rendimiento; O/P170-P171; A/p. 8, escala |
| NFR-R03 | Capacidad de respuesta | NFR-03 | A/p. 8 y 13, tareas largas |
| NFR-R04 | Compatibilidad y movilidad | NFR-05 | O/P141, P217; A/p. 9 y 11, dispositivos |
| NFR-R05 | Accesibilidad | NFR-06 | A/p. 9 y 14, accesibilidad y consistencia |
| NFR-R06 | Exactitud monetaria | NFR-08 | A/p. 12, precisión decimal |
| NFR-R07 | Integridad documental | NFR-09 | O/P150; A/p. 2-4, históricos |
| NFR-R08 | Integridad y concurrencia | NFR-10 | A/p. 7, concurrencia |
| NFR-R09 | Fiabilidad e idempotencia | NFR-11, NFR-12 | A/p. 3, reintento; A/p. 8, caída; A/p. 13, doble clic; A/p. 5, eventos repetidos |
| NFR-R10 | Tolerancia a fallos | NFR-13 | A/p. 8, aislamiento; A/p. 15, lote del día uno |
| NFR-R11 | Seguridad | NFR-14 | A/p. 6-7, exportación y documentos; A/p. 10-11, API y URL |
| NFR-R12 | Seguridad y secretos | NFR-15, NFR-17 | A/p. 7, protección de documentos; A/p. 7 y 11, secretos |
| NFR-R13 | Seguridad | NFR-16 | A/p. 11, sesiones |
| NFR-R14 | Integridad y trazabilidad | NFR-18 | A/p. 7, auditoría |
| NFR-R15 | Privacidad y conservación | NFR-19 | O/P219; A/p. 7 y 13-14, privacidad |
| NFR-R16 | Recuperabilidad | NFR-20 | A/p. 7, backups |
| NFR-R17 | Independencia operativa | NFR-21 | O/P092-P096; A/p. 1, independencia |
| NFR-R18 | Mantenibilidad | NFR-22 | A/p. 10, integraciones |
| NFR-R19 | Seguridad de archivos | NFR-23 | A/p. 9, adjuntos |
| NFR-R20 | Interoperabilidad | NFR-24 | A/p. 11, compatibilidad |
| NFR-R21 | Documentación y despliegue | NFR-25, NFR-27 | O/P128; A/p. 11 y 14, documentación y mantenimiento; O/P147, P151; A/p. 11, despliegue |
| NFR-R22 | Verificabilidad | NFR-26 | A/p. 11, pruebas; A/p. 15, trazabilidad |
| NFR-R23 | Privacidad de pruebas | NFR-28 | A/p. 13, datos de prueba |

## Qué se ha comprobado

- Los 92 FR y los 28 NFR originales tienen correspondencia, sin omisiones ni dobles asignaciones.
- El resumen conserva las nueve secciones, numeración, columnas y separadores de las tablas de la plantilla v2. Las secciones sin contenido se dejan vacías, sin reincorporar el listado de dudas ni marcadores de requisitos sin redactar.
- Las decisiones de análisis desarrolladas usan los nuevos códigos. El registro de dudas Q y los apartados sin desarrollar se consultan en el documento detallado; no se han dado por resueltos al omitirlos del resumen.
- Las condiciones de los NFR fusionados y sus comprobaciones se mantienen en la misma fila.
- Las fuentes se heredan de los pasajes del mapa existente; no se añaden referencias a trabajos externos.

Esta comprobación de cobertura por identificadores no demuestra por sí sola equivalencia semántica absoluta: el resumen debe leerse junto al detalle original para especificar validaciones y aceptación. No hay aprobación nueva del cliente ni cambio en la reserva de ampliaciones.

## Si se adopta esta propuesta

Usar una sola versión vigente: trasladar la redacción resumida al documento principal cuando el equipo la revise, actualizar las equivalencias, decisiones, casos de uso y UML y regenerar sus PDF. Hasta entonces, esta copia es una propuesta comparativa; los enlaces del mapa original siguen identificando los requisitos detallados. No borrar el detalle sin haber trasladado sus condiciones a las reglas y escenarios de aceptación.

No se han reducido artificialmente los FR retirando funciones de backups, auditoría o API. Si se desea una lista de 25–30, conviene presentarla como un índice de capacidades de mayor nivel, acompañado de este detalle, en vez de declarar que solo existen 25–30 obligaciones funcionales.
