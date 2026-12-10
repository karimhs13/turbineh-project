# Cambios respecto a la Entrega 1

| Elemento | Cambio | Motivo | Impacto en Entrega 2 | Validación / pendiente |
|---|---|---|---|---|
| RB-10, RB-28, CU-17 y CU-54 | Separamos baja y supresión. Delimitamos datos personales, contactos compartidos, recobro mínimo y documentos conservados. | Concretar qué ocurre con la ficha sin alterar las facturas. | E-R de clientes, facturas y auditoría. | Alcance documentado. Validar plazos de conservación por tipo documental. |
| FR-59, RB-09, RB-20, CU-23, CU-24 y CU-33 | Tras un rebote se intenta un aviso por WhatsApp simulado con consentimiento y teléfono válido. Registramos cada intento. | Hacer explícito el canal complementario pedido por Alejandro. | Adaptador de mensajería, secuencia de envío y registro de intentos. | Requisito recogido. Una entrega del aviso no acredita la del PDF. |
| FR-65, CU-35, CU-36 y CU-39 | Al retener un pago se abre una alerta con motivo y enlace al movimiento. | El responsable necesita saber que tiene un cobro por revisar. | Secuencia de conciliación y notificaciones internas. | Q-09 resuelta: La alerta va a la bandeja de administración cuando los candidatos pertenecen a varias carteras o no hay un responsable único. Solo acceden roles administrativos autorizados; el movimiento queda pendiente de conciliación manual y se auditan el acceso y la asignación. |
| FR-45, CU-09, CU-23 y CU-24 | Definimos el rol por empresa, el resultado por destinatario y el reintento solo para los afectados. | Una empresa puede tener varios contactos de facturación. | Vínculo cliente–contacto, registro de envíos y secuencia de entrega parcial. | Q-10 resuelta: El estado de entrega se calcula sobre los destinatarios previstos del registro de envío: ENTREGADA cuando todos confirman el PDF; PARCIAL cuando al menos uno lo confirma pero no todos; FALLIDA cuando ninguno lo confirma y todos los intentos han terminado sin entrega; PENDIENTE cuando ninguno lo ha confirmado y queda algún intento sin resolver. El aviso de WhatsApp no cuenta como entrega del PDF. |
| FR-32 y CU-25 | Aclaramos que los datos fiscales válidos condicionan la emisión; si falta un canal de envío utilizable, la factura se emite y queda pendiente de entrega. Correo y WhatsApp se evalúan por separado; WhatsApp requiere número válido y consentimiento. | Evitar que la falta de contacto impida facturar o que el sistema intente enviar a un destino inválido. | Estados de emisión y entrega, incidencia y reanudación del envío en la secuencia CU-25. | Regla alineada en requisitos, caso de uso, E-R y diagrama de secuencia. |

Los impactos identifican qué revisar en el diseño. El feedback se incorpora en los requisitos y flujos existentes, conservando los 54 identificadores y los actores de los diagramas de casos de uso.

## Estado de cada cambio: incorporado o pendiente de validar

**Ya incorporado** en requisitos, casos de uso, E-R, secuencias y UML:
- Separación de la baja y la anonimización, con el alcance de datos personales acotado (RB-10, RB-28, CU-17, CU-54).
- Aviso por WhatsApp simulado tras un rebote, con consentimiento y teléfono válido, y registro de cada intento. El canal complementario es el pedido por Alejandro.
- Alerta con motivo y enlace al movimiento cuando se retiene un cobro (FR-65).
- Rol por empresa, resultado por destinatario y reintento solo para los afectados (FR-45).
- Aclaración de FR-32 y CU-25 sobre los datos fiscales y el envío pendiente.
- Criterios de Q-09 (a quién va la alerta) y de Q-10 (cómo se calcula el estado de entrega).

**Pendiente de validar.** Estas decisiones son propuestas del equipo y todavía no están validadas por el cliente:
- Las decisiones D1 a D6 que se han tomado a partir de ese feedback, incluidos los criterios de Q-09 y Q-10.
- Los plazos de conservación por tipo documental. No tenemos plazos del cliente y no los hemos inventado: el modelo los trata como parámetro.
- Las 14 relaciones del diagrama de dominio que no tienen todavía un equivalente explícito en el E-R.
- El gestor de base de datos y el modo en que se comunican los módulos (llamadas directas o bus de eventos).

**Decidido por el equipo en la revisión posterior al feedback de la Entrega 2.** Son decisiones de diseño internas. No cambian ningún requisito del cliente y no necesitan su validación, salvo que quiera fijar la caducidad de la caché de permisos.
- Fronteras transaccionales y reintento del cobro (CU-35): `diagramas_secuencia.md`, `modelo_datos.md` y las notas de `CU-35.puml`.
- Cuenta técnica `SISTEMA` para firmar la auditoría de las acciones automáticas, y significado de los estados PENDIENTE, PROCESADO, CONCILIADO y CON_DISCREPANCIA del cobro: `modelo_datos.md`.
- Caché breve de permisos y comprobación de salud del control de acceso; modo de solo consulta descartado: `arquitectura.md`.
- `Factura` gana `marcarPagada` y `recalcularEstadoEntrega` en el UML: `diagrama_clases.md` y los `.puml` del unificado y del módulo 4.

**Sigue pendiente de decidir por el grupo** (afecta al trabajo de otros compañeros): el gestor de base de datos (el E-R usa tipos de PostgreSQL y hay un DDL de Oracle) y si los módulos se hablan por llamadas directas o por un bus de eventos.
