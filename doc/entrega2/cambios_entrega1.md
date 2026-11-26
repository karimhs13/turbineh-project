# Cambios respecto a la Entrega 1

| Elemento | Cambio | Motivo | Impacto en Entrega 2 | Validación / pendiente |
|---|---|---|---|---|
| RB-10, RB-28, CU-17 y CU-54 | Separamos baja y supresión. Delimitamos datos personales, contactos compartidos, recobro mínimo y documentos conservados. | Concretar qué ocurre con la ficha sin alterar las facturas. | E-R de clientes, facturas y auditoría. | Alcance documentado. Validar plazos de conservación por tipo documental. |
| FR-59, RB-09, RB-20, CU-23, CU-24 y CU-33 | Tras un rebote se intenta un aviso por WhatsApp simulado con consentimiento y teléfono válido. Registramos cada intento. | Hacer explícito el canal complementario pedido por Alejandro. | Adaptador de mensajería, secuencia de envío y registro de intentos. | Requisito recogido. Una entrega del aviso no acredita la del PDF. |
| FR-65, CU-35, CU-36 y CU-39 | Al retener un pago se abre una alerta con motivo y enlace al movimiento. | El responsable necesita saber que tiene un cobro por revisar. | Secuencia de conciliación y notificaciones internas. | Q-09: administración como destino entre carteras es una propuesta pendiente. |
| FR-45, CU-09, CU-23 y CU-24 | Definimos el rol por empresa, el resultado por destinatario y el reintento solo para los afectados. | Una empresa puede tener varios contactos de facturación. | Vínculo cliente–contacto, registro de envíos y secuencia de entrega parcial. | Q-10: validar si basta que un contacto reciba el PDF para marcar la factura como enviada. |

Los impactos identifican qué revisar en el diseño. El feedback se incorpora en los requisitos y flujos existentes, conservando los 54 identificadores y los actores de los diagramas de casos de uso.
