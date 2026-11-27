# Diagrama UML de clases

El modelo conserva los siete módulos del UML refinado. La revisión incorpora los cambios necesarios para que el [UML unificado](InvoiceH_Diagrama_Clases_Unificado.puml), el [E‑R](../DIAGRAMAS-ER-SEC-ARQ-entrega2/ENTIDAD-RELACION/modelo_datos.md) y las [secuencias](../DIAGRAMAS-ER-SEC-ARQ-entrega2/SECUENCIA/diagramas_secuencia.md) expliquen los mismos flujos. El unificado muestra las relaciones entre módulos; las vistas por módulo permiten leer las clases y sus operaciones con más espacio.

| Escenario | Clases y relaciones | Por qué se modeló así |
|---|---|---|
| Cartera y contactos (CU-04, CU-09) | `AsignacionCliente` vincula al responsable principal con el cliente. `ClienteContacto` conecta una empresa con una `PersonaContacto`. | La delegación temporal no sustituye la asignación principal. Si una persona representa a dos empresas, puede tener un rol y un consentimiento distintos en cada una. |
| Baja y supresión (CU-17, CU-54) | `Suscripcion.fechaBajaEfectiva`, `SolicitudAnonimizacion` y `RegistroAuditoria`. | La fecha efectiva detiene nuevas mensualidades y el recobro anterior continúa. La supresión es una solicitud independiente, con confirmación, alcance y registro de la actuación. |
| Emisión y aprobación (CU-22, CU-25, CU-26 y CU-27) | `Factura`, `SerieNumeracion`, `Suscripcion` y `SolicitudAprobacion`, que identifica la operación pendiente. | La factura recibe número al emitirse. Distinguir el mes facturado de la fecha de emisión permite detectar qué mensualidad ya se emitió al recuperar un lote interrumpido. |
| Envío y reintentos (CU-23, CU-24, CU-33) | Cada `RegistroEnvio` conserva sus `IntentoEnvio`. `Factura` distingue el estado de entrega del ciclo de facturación y cobro. | Si Ana recibe el PDF y el correo de Luis rebota, se puede reintentar a Luis conservando el resultado de Ana. El aviso simulado de WhatsApp tiene su propio resultado. |
| Cobro dudoso e incidencias (CU-35, CU-36, CU-39 y CU-40) | `EventoCobro`, `ConciliacionPago`, `NotificacionInterna` e `IncidenciaFacturacion`. | La alerta puede llevar al movimiento retenido. Una incidencia siempre tiene cliente y puede existir antes de que haya factura. |

La separación de tablas intermedias y las restricciones de unicidad se detallan en el E‑R. El UML expresa las asociaciones y responsabilidades del dominio. Las secuencias resumen algunas llamadas con el nombre del módulo que las realiza.

Las preguntas sobre alertas entre carteras y entrega parcial siguen pendientes de validación (Q-09 y Q-10). Se recogen en el [registro de cambios](../entrega2/cambios_entrega1.md).
