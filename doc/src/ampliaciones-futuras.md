# Ampliaciones reservadas para revisión posterior

Fecha: 19 de octubre de 2026. Por decisión del equipo en esta revisión, estos temas no se desarrollan como FR/NFR obligatorios del núcleo ni como casos de uso. Se recogen únicamente para no perder las posibilidades expresadas por el cliente. O y A se definen en [Fuentes y equivalencias](fuentes-y-equivalencias-requisitos.md).

| ID de reserva | Tema | Fuente | Condiciones para revisar después | Antecedente |
|---|---|---|---|---|
| AMP-01 | Proveedor real de WhatsApp | A/p. 4 y 10; A/p. 13, consentimiento | La simulación tras rebote forma parte de FR-59 actualizado. Solo la integración con un proveedor real queda como ampliación. | RF-CFG-01; ampliación de canal |
| AMP-02 | Importación de facturas históricas | A/p. 6, migración futura | Separar migración de emisión: conservar número y documento original sin consumir numeración ni enviar correos automáticamente. | RF-FAC-09 |
| AMP-03 | Presupuestos y conversión a factura | A/p. 9-10 | Conservar identidad e histórico de presupuesto y factura y registrar evidencia de aceptación. | Sin ID anterior |
| AMP-04 | Etiquetas, filtros guardados, favoritos y recientes | A/p. 6, 9 y 11 | Son mejoras organizativas; no sustituyen estados de deuda ni autorización. | Parte opcional de RF-CLI-09 |
| AMP-05 | Fusión administrativa de duplicados y contacto compartido entre sociedades | A/p. 2 y 4 | Son posibilidades condicionadas. Detección de duplicados y varios contactos por empresa sí están incluidos. | Parte opcional de RF-CLI-02 y RF-CLI-08 |
| AMP-06 | Informes programados y resúmenes automáticos | A/p. 8 | Solo destinatarios autorizados, con protección del detalle. Las preferencias de avisos del usuario permanecen en el núcleo. | Sin ID anterior |
| AMP-07 | Solicitud de baja por API y API más extensa | A/p. 10 | La consulta de obligaciones pendientes sí se incluye; recepción externa de solicitud y consultas adicionales se revisarán después. | Parte futura de RF-COB-06 |
| AMP-08 | Multiempresa completa | A/p. 11-12 | Varias sociedades emisoras con series y cuentas separadas. Los datos configurables de un emisor sí están incluidos. | Posibilidad de RF-CFG-01 |
| AMP-09 | Centros de coste y proyectos | A/p. 11-12 | Clasificación opcional para informes; no contabilidad completa. | Sin ID anterior |
| AMP-10 | Objetivos de facturación y cobro | A/p. 12 | Metas configurables y su histórico, sin alterar facturas. | Sin ID anterior |
| AMP-11 | Alertas corporativas adicionales y calendario laboral | A/p. 12 | Acordar reglas, festivos y desplazamiento de comunicaciones; no alterar silenciosamente vencimientos. | Extensión opcional de RF-NOT-03 |
| AMP-12 | Conversión de moneda para informes | A/p. 12 | Registrar tipo de cambio y no alterar la moneda ni el total original de la factura. | Sin ID anterior |
| AMP-13 | Doble factor, IA opcional y métricas agregadas de uso | A/p. 6, 14 | Sin sustituir permisos ni automatismos deterministas; sugerencias económicas con confirmación; sin clasificación individual de empleados. | Sin ID anterior |
| AMP-14 | Revolut, banca real e integración CRM | O/P141, P147; A/p. 5 y 10 | Prioridad actual: CSV y Stripe simulado. No se exigen cuentas reales ni integración con Brain. | Parte futura de RF-COB-02 |
| AMP-15 | Borradores automáticos y deshacer según el flujo | A/p. 9 y 14 | Analizar qué operaciones son reversibles y cuándo tiene sentido guardar borrador. No supone deshacer una emisión legalmente irreversible. | Q-14 |

## Exclusiones del sistema descritas por el cliente

No se requiere acceso web para clientes externos, pasarela que ejecute pagos, chat propio, integración obligatoria con Brain o Verifactu, fiscalidad internacional automática ni financiación comercial mediante pagos fraccionados. Son límites del caso, no ampliaciones ya aprobadas. Fuentes: O/P074-P075, P092-P096, P101, P146-P148, P175; A/p. 1-3, 5 y 9.

## Propuestas antiguas que no se convierten en exigencias

No se impone un IBAN en el PDF como campo dictado por el cliente, un límite de dos segundos aprobado, bloqueo tras tres o cinco intentos, enlaces de descarga obligatoriamente de quince minutos, cifrado de cada campo en reposo, bloqueo de toda anomalía económica, dos series siempre activas ni una herencia ilimitada de permisos. Cualquier propuesta futura deberá justificarse y validarse; la protección, autorización e integridad sí permanecen en los requisitos actuales.
