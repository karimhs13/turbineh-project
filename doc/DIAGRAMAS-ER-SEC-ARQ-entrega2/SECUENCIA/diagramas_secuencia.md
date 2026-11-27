# Diagramas UML de secuencia

## Selección de escenarios
Hemos elegido **nueve escenarios (uno en cada módulo salvo M2, que tiene tres) y un ciclo completo** que recorre el flujo de facturación y cobro de principio a fin. Los criterios han sido: (1) que cada módulo aparezca al menos en un diagrama, (2) que estén los casos de uso donde la Entrega 2 toma decisiones nuevas (CU-17, CU-24, CU-35, CU-54), y (3) que los diagramas sean **simples**: solo flujo principal y las alternativas que explican una decisión, sin leyendas ni colores.

El participante de cada diagrama es el **módulo** de negocio (Módulo 2 Clientes, Módulo 4 Facturación…), no la clase, y la base de datos solo aparece donde ayuda a entender el escenario. Todos los diagramas usan `alt`, `opt` y `loop` donde hay alternativas, y separadores de tiempo (`… … …`) cuando algo ocurre mucho después.

| Fichero | Caso de uso | Módulo | Qué muestra |
|---|---|---|---|
| `CU-01.puml` | CU-01 Iniciar sesión | M1 | Autenticación y creación de sesión con los permisos del rol. |
| `CU-05.puml` | CU-05 Registrar cliente | M2 | Alta con validación fiscal y contactos. |
| `CU-14.puml` | CU-14 Gestionar suscripción | M3 | Alta de suscripción con prorrateo. |
| `CU-17.puml` | CU-17 Registrar baja | M2 (con M3, M4 y M7) | Baja con fecha efectiva; no se generan mensualidades nuevas, lo pendiente sigue en recobro, y pasa a INACTIVO al saldarse. |
| `CU-22.puml` | CU-22 Emitir factura | M4 | Validación, aprobación si procede, numeración, PDF y vencimiento. |
| `CU-26_27.puml` | CU-26 y CU-27 | M6 | Solicitar y resolver una aprobación; el solicitante no puede aprobarla. |
| `CU-33.puml` | CU-33 Recordatorios | M7 | Recordatorios por destinatario sin duplicar en un reintento. |
| `CU-35.puml` | CU-35 Registrar cobro | M5 | Conciliación automática si es inequívoco; si no, queda para revisión manual y avisa (D2, D6). |
| `CU-54.puml` | CU-54 Anonimizar | M2 | Solicitud documentada, confirmación, anonimización de contactos, auditoría. |
| `ciclo_completo.puml` | CU-05, 14, 25, 22, 23, 24, 35 | Todos | Del alta al cobro; incluye el fallo de entrega a un destinatario y su reenvío. |

## Descripción de los escenarios nuevos o modificados
**CU-17 · Baja.** 1) El responsable registra la baja con su fecha efectiva. 2) El cliente pasa a BAJA_SOLICITADA y el módulo de suscripciones cierra la recurrencia desde esa fecha. 3) Desde entonces no se generan mensualidades nuevas, pero las facturas pendientes siguen su recobro (el módulo de automatización sigue enviando recordatorios). 4) Al llegar la fecha efectiva, si no hay deuda pendiente, o cuando se salde la que haya, el cliente pasa a INACTIVO. *La baja no anonimiza nada*: es un trámite aparte (CU-54).

**CU-24 en el ciclo completo · Fallo de entrega con varios destinatarios (D1, D2).** 1) Se envía el PDF a cada contacto de facturación (p. ej. Ana y Luis). 2) Si uno rebota, se registra el fallo solo de ese destinatario, se abre o conserva la incidencia de fallo de entrega, se suspenden los recordatorios y se avisa al responsable (o a la bandeja de administración si no hay uno solo). 3) Si hay número válido y consentimiento registrado, se manda un aviso por WhatsApp simulado; **ese aviso no acredita la entrega del PDF**. 4) El estado de entrega se calcula con los destinatarios previstos del registro: ENTREGADA solo cuando todos confirman el PDF; PARCIAL si alguno confirma y no todos; FALLIDA si nadie confirma y todos los intentos terminan sin entrega; PENDIENTE si nadie confirma y queda algún intento sin resolver. Q-10 queda resuelta con este criterio. 5) Cuando un usuario corrige el contacto y reenvía, se reenvía el mismo PDF **sin duplicar el documento ni su número**, se registra un intento nuevo solo para ese destinatario, si el nuevo envío se confirma se recalcula el estado y se cierra esa incidencia. Si el fallo persiste, la incidencia sigue abierta y los avisos quedan pausados.

**CU-35 · Cobro dudoso (D2, D6).** 1) Llega un cobro desde el banco o pasarela simulados. 2) Si la referencia ya estaba registrada, se ignora el evento. Si hay una sola factura candidata y el cobro es inequívoco, completo y verificado, se concilia, se marca la factura como pagada y se detienen sus avisos. 3) Si hay varias candidatas o falta referencia, el movimiento queda **pendiente de conciliación manual**, las facturas conservan su estado y se pide una alerta interna **con enlace al movimiento**. 4) Si los candidatos tienen un único responsable, la alerta va a su bandeja; si hay varias carteras o no existe un responsable único, va a la bandeja de administración, con acceso autorizado y revisión manual auditada. 5) Si el importe no coincide, se abre una incidencia por discrepancia.

**CU-54 · Anonimización (D3, D5).** 1) Un administrador registra la solicitud con su documento. 2) Se delimita el vínculo afectado (alcance CLIENTE o PERSONA) y se comprueba si hay facturas pendientes. 3) Con alcance PERSONA se avisa a los responsables de las empresas afectadas, y al administrador se le avisa antes de continuar si la persona es el único contacto de facturación de un cliente activo. 4) El administrador confirma de forma explícita. 5) Se anonimizan nombre, email y teléfono del contacto y el destinatario guardado en sus registros de envío (se conservan fecha, canal y resultado); si el contacto tiene vínculos con otras empresas, solo se desactiva el vínculo afectado. Se conservan facturas, PDF originales y auditoría, y se anota en la auditoría quién, cuándo, qué solicitud y qué campos se trataron, sin el valor anterior. 6) Al restaurar una copia anterior a una anonimización, se prevé volver a aplicar las solicitudes ejecutadas después de la copia.

## Trazabilidad
| Diagrama | Caso de uso | Participantes / responsabilidades |
|---|---|---|
| `CU-01.puml` | CU-01 | Usuario, Interfaz web, M1 (autenticación y sesión), base de datos. |
| `CU-05.puml` | CU-05 | Usuario, Interfaz, M2 (validación y alta). |
| `CU-14.puml` | CU-14, CU-15 | Usuario, Interfaz, M3 (suscripción y prorrateo). |
| `CU-17.puml` | CU-17 | Usuario, Interfaz, M2 (baja y estado), M3 (cierra la recurrencia), M4 (facturas pendientes), M7 (recordatorios). |
| `CU-22.puml` | CU-22 | Usuario, Interfaz, M4, M6 (aprobación), M7 (periodo contable). |
| `CU-26_27.puml` | CU-26, CU-27 | Solicitante, aprobador, M6, M4. |
| `CU-33.puml` | CU-33 | Planificador, M7 (envíos), M4 (facturas), M5 (incidencia), M6 (aviso al responsable), proveedor de correo y WhatsApp simulado. |
| `CU-35.puml` | CU-35, CU-36, CU-39 | Banco o pasarela, M5, M4, M2, M6 (alerta), M7 (avisos). |
| `CU-54.puml` | CU-54 | Administrador, Interfaz, M2, M4 (facturas pendientes), M1 (auditoría), M6 (aviso), M7 (envíos). |
| `ciclo_completo.puml` | CU-05, 14, 25, 22, 23, 24, 35 | Todos los módulos y los servicios externos. |

## Consistencia
- Los participantes de las secuencias son los **módulos del diagrama de arquitectura** (la capa de dominio), y los mensajes corresponden a operaciones de las clases de cada módulo (véase [UML de clases](../../diagrama-de-clase-UML/diagrama_clases.md)). Es deliberado: dibujar cada clase haría los diagramas ilegibles.
- Las tablas que cada módulo toca coinciden con las de `modelo_datos.md` (por ejemplo, el estado de entrega que se recalcula en el ciclo completo es `FACTURA.estado_entrega`).
- **Pendiente:** CU-02, CU-03, CU-10 y los casos de uso de informes y configuración no tienen secuencia propia; no los hemos considerado relevantes para decidir el diseño.
