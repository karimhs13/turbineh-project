# Modelo físico de datos

## Alcance
Modelo físico entidad–relación (notación IE / patas de gallo) de **InvoiceH (TurbineH)**: **50 tablas y 70 relaciones** repartidas en los 7 módulos de negocio. Cubre los 54 casos de uso de la Entrega 1 y está derivado del diagrama de clases del grupo (véase `diagrama_clases.md`). El gestor de base de datos elegido por el grupo es **Oracle**, y los tipos de dato son los suyos: `NUMBER(10)` para claves y enteros, `NUMBER(5)` para años y contadores pequeños, `NUMBER(p,s)` para importes y porcentajes, `VARCHAR2(n)` y `CHAR(n)` para texto, `CLOB` para textos largos, y `DATE` y `TIMESTAMP WITH TIME ZONE` para fechas. Los indicadores sí/no son `NUMBER(1)` con los valores 0 y 1, para que el esquema sirva también en versiones de Oracle anteriores a la 23ai, que no admiten `BOOLEAN` en columnas.

Se entrega en dos niveles de detalle, porque el modelo completo es demasiado grande para leerse en una página:

- `puml-ER/modelo_datos.puml`: modelo completo (50 tablas). Sirve de fuente única; está pensado para verse ampliado.
- `puml-ER/modelo_datos_M1…M7.puml`: **un diagrama por módulo**, con las tablas de otros módulos solo como referencia de sus claves. Es el que conviene insertar en el informe.
- `puml-ER/modelo_datos_vista_general.puml`: solo nombres de tabla y relaciones entre módulos.

| Módulo | Tablas |
|---|---|
| M1 · Seguridad, Roles y Auditoría | `USUARIO`, `ROL`, `PERMISO`, `ROL_PERMISO`, `USUARIO_ROL`, `SESION`, `DELEGACION_TEMPORAL`, `REGISTRO_AUDITORIA` |
| M2 · Clientes y Estructura Comercial | `CLIENTE`, `ASIGNACION_CLIENTE`, `SOLICITUD_ANONIMIZACION`, `DATOS_FISCALES`, `PERSONA_CONTACTO`, `CLIENTE_CONTACTO`, `ETIQUETA_OPERATIVA`, `CLIENTE_ETIQUETA`, `CENTRO_COSTE`, `DOCUMENTO_ADJUNTO` |
| M3 · Suscripciones, Planes y Tarifas | `PLAN_TARIFARIO`, `TRAMO_ANUAL`, `SUSCRIPCION`, `HISTORICO_TARIFA`, `PROPUESTA_AJUSTE` |
| M4 · Facturación y Documentos Contables | `SERIE_NUMERACION`, `TASA_CAMBIO_HISTORICA`, `CONCEPTO_CATALOGO`, `PRESUPUESTO`, `FACTURA`, `LINEA_FACTURA`, `FACTURA_RECTIFICATIVA` |
| M5 · Pagos, Conciliación e Incidencias | `EVENTO_COBRO`, `INCIDENCIA_FACTURACION`, `CONCILIACION_PAGO`, `DISCREPANCIA_COBRO`, `EXPEDIENTE_INCOBRABLE` |
| M6 · Operativa Diaria, Aprobaciones y Reporting | `SOLICITUD_APROBACION`, `REGLA_ALERTA_CORPORATIVA`, `COMENTARIO_INTERNO`, `NOTIFICACION_INTERNA`, `OBJETIVO_FINANCIERO`, `VISTA_GUARDADA_INFORME` |
| M7 · Automatización, Comunicaciones y Configuración Global | `CONFIGURACION_EMISOR`, `PERIODO_CONTABLE`, `TAREA_BATCH`, `PLANTILLA_NOTIFICACION`, `REGISTRO_ENVIO`, `INTENTO_ENVIO`, `PAQUETE_EXPORTACION_GESTORIA`, `COPIA_SEGURIDAD`, `CALENDARIO_LABORAL` |

## Justificación del modelo
- **Una tabla por clase persistente**, salvo estas excepciones razonadas: la jerarquía de roles (`RolLector`, `RolAdministrador`, `RolSuperadministrador`) vive en una sola tabla `ROL` con un nivel de autoridad; las asociaciones N:M (`USUARIO_ROL`, `ROL_PERMISO`, `CLIENTE_ETIQUETA`) se resuelven con tablas intermedias; `CLIENTE_CONTACTO` guarda el **rol, el idioma, el estado y el consentimiento de WhatsApp del vínculo** empresa–persona (A-10).
- **Las facturas emitidas son inmutables (RB-10).** `FACTURA` guarda copias fijas de lo que tenía el cliente al emitir (`datos_fiscales_emision`, `importe_total`, `divisa`, `id_tasa_cambio`, `fecha_vencimiento`) y la ruta del PDF original. Ni la baja ni la anonimización del cliente las tocan.
- **Cada envío conserva lo que se usó en ese instante (RB-13).** `REGISTRO_ENVIO` guarda nombre y dirección del destinatario como copia fija, y `INTENTO_ENVIO` guarda cada intento (canal, destino, resultado). Un registro por factura y destinatario permite que una factura con dos contactos de facturación tenga un resultado distinto para cada uno.
- **Estado de entrega separado del estado de cobro.** `FACTURA.estado` (ciclo de vida y cobro) y `FACTURA.estado_entrega` (ENTREGADA / PARCIAL / FALLIDA / PENDIENTE) son columnas independientes (decisión D1).
- **La anonimización tiene su propia tabla** (`SOLICITUD_ANONIMIZACION`), separada de la baja del cliente, para guardar el documento de la solicitud, quién la confirma, cuándo se ejecuta y qué campos se trataron (decisiones D3 y D5).
- **Las alertas se pueden dirigir a una persona o a la bandeja de administración**, y pueden enlazar con el cobro o la incidencia que las originó (`NOTIFICACION_INTERNA`, decisiones D2 y D6).
- **Integridad referencial completa:** toda relación del diagrama es una clave foránea declarada; la opcionalidad de cada FK (`NOT NULL` o no) coincide con la cardinalidad mínima del lado padre, y la cardinalidad máxima del lado hijo se refleja en un `UNIQUE` cuando es 1 o 0..1.

## Reglas y restricciones
**La notación gráfica no valida automáticamente las restricciones.** Las que no se dibujan son estas (las columnas `NOT NULL` y `UNIQUE` sí aparecen en los diagramas con ● y UK):

### Módulo 1 · Seguridad, Roles y Auditoría

**`USUARIO`**
- estado_cuenta IN ('ACTIVA','SUSPENDIDA','BLOQUEADA','DESACTIVADA')
- existe una cuenta técnica `SISTEMA`, en estado BLOQUEADA y sin roles ni sesiones, que firma en la auditoría las acciones de los procesos automáticos

**`ROL`**
- nivel_autoridad: 1 = Lector, 2 = Administrador, 3 = Superadministrador

**`DELEGACION_TEMPORAL`**
- fecha_fin >= fecha_inicio
- id_usuario_cedente <> id_usuario_receptor

**`REGISTRO_AUDITORIA`**
- solo inserción: sin UPDATE ni DELETE (RB-28)
- las acciones automáticas (conciliación automática, lotes del planificador) se registran con el usuario técnico `SISTEMA`
- en una anonimización, valor_anterior queda NULL (no se guarda el dato personal), valor_nuevo lista los campos tratados y motivo referencia la solicitud (CU-54)


### Módulo 2 · Clientes y Estructura Comercial

**`CLIENTE`**
- estado IN ('PENDIENTE_VALIDACION','ACTIVO','BAJA_SOLICITADA','INACTIVO','BLOQUEADO')
- al darlo de alta, estado = PENDIENTE_VALIDACION (CU-05)
- BAJA_SOLICITADA: registrada la baja con fecha efectiva; pasa a INACTIVO al saldarse las facturas pendientes (CU-17)

**`ASIGNACION_CLIENTE`**
- un cliente tiene como mucho un responsable principal (RB-29, CU-04)
- la delegación temporal NO modifica esta fila (CU-04 FA-1): el receptor accede por DELEGACION_TEMPORAL
- sin fila = cliente sin asignar (CU-04 FA-2)

**`SOLICITUD_ANONIMIZACION`**
- estado IN ('PENDIENTE','CONFIRMADA','EJECUTADA','CANCELADA')
- alcance IN ('CLIENTE','PERSONA'): CLIENTE = petición ligada a una empresa; PERSONA = petición de la propia persona, en todas sus empresas
- id_persona_contacto es obligatorio si alcance = 'PERSONA'
- sin documento_solicitud no se puede continuar (CU-54 FE-2)
- la confirmación la da un administrador, de forma explícita (CU-54)
- campos_anonimizados guarda los nombres de los campos tratados, nunca sus valores
- se tramita aparte de la baja (CU-17)

**`DATOS_FISCALES`**
- id_fiscal con índice no único (RB-19: se avisa, no se bloquea)

**`PERSONA_CONTACTO`**
- al anonimizar: nombre, email y telefono pasan a 'ANONIMIZADO-<id>' (o NULL), activo = false y se rellena fecha_anonimizacion
- no se tocan los datos fiscales de la empresa ni las facturas (RB-10)

**`CLIENTE_CONTACTO`**
- rol IN ('FACTURACION','IMPAGOS','COMERCIAL','OTRO'): la función es por vínculo empresa–persona (A-10, FR-45)
- varias personas pueden tener rol FACTURACION en la misma empresa
- aviso por WhatsApp solo si consentimiento_whatsapp y PERSONA_CONTACTO.telefono_valido (CU-23 FA-1)
- activo = false desactiva solo este vínculo empresa–persona; los vínculos de la persona con otras empresas no cambian (A-10)

**`DOCUMENTO_ADJUNTO`**
- siempre cuelga de un cliente; opcionalmente de una factura y/o una incidencia de ese mismo cliente


### Módulo 3 · Suscripciones, Planes y Tarifas

**`TRAMO_ANUAL`**
- umbral_maximo > umbral_minimo

**`SUSCRIPCION`**
- estado IN ('PENDIENTE','ACTIVA','SUSPENDIDA','CANCELADA','FINALIZADA')
- fecha_baja_efectiva >= fecha_inicio
- desde fecha_baja_efectiva no se generan nuevas mensualidades; las facturas ya emitidas no se tocan (RB-18)

**`PROPUESTA_AJUSTE`**
- estado IN ('PENDIENTE','APROBADA','RECHAZADA')


### Módulo 4 · Facturación y Documentos Contables

**`SERIE_NUMERACION`**
- UNIQUE (anio, tipo_documento, prefijo)

**`TASA_CAMBIO_HISTORICA`**
- UNIQUE (divisa_origen, divisa_destino, fecha_registro)

**`PRESUPUESTO`**
- estado IN ('BORRADOR','ENVIADO','ACEPTADO','RECHAZADO','CADUCADO')

**`FACTURA`**
- estado IN ('BORRADOR','PENDIENTE_APROBACION','LISTA_PARA_EMITIR','EMITIDA','PAGADA','VENCIDA','ANULADA','RECTIFICADA','INCOBRABLE')
- fecha_vencimiento se fija al emitir y no cambia si luego cambian las condiciones de la suscripción (CU-22, RB-03)
- estado_entrega IN ('PENDIENTE','ENTREGADA','PARCIAL','FALLIDA'): es independiente de estado y lo recalcula el módulo 7 tras cada intento
- El estado de entrega se calcula sobre los destinatarios previstos del registro de envío: ENTREGADA cuando todos confirman el PDF; PARCIAL cuando al menos uno lo confirma pero no todos; FALLIDA cuando ninguno lo confirma y todos los intentos han terminado sin entrega; PENDIENTE cuando ninguno lo ha confirmado y queda algún intento sin resolver. El aviso de WhatsApp no cuenta como entrega del PDF.
- tipo IN ('RECURRENTE','PUNTUAL','MIGRADA')
- UNIQUE (id_serie, numero_factura); el número se asigna al emitir (RB-14).
- periodo_facturado identifica el mes de servicio. Unicidad por suscripción y periodo para la mensualidad ordinaria. Al reanudar el lote se omiten las ya emitidas y se recuperan las pendientes (CU-25).

**`LINEA_FACTURA`**
- CHECK: exactamente una de id_factura / id_presupuesto no es NULL
- cantidad > 0

**`FACTURA_RECTIFICATIVA`**
- tipo_rectificacion IN ('TOTAL','PARCIAL')


### Módulo 5 · Pagos, Conciliación e Incidencias

**`EVENTO_COBRO`**
- estado IN ('PENDIENTE','PROCESADO','CONCILIADO','CON_DISCREPANCIA'): PENDIENTE recibido sin evaluar o con evaluación a reintentar; PROCESADO evaluado sin imputación activa ni discrepancia abierta; CONCILIADO imputado a una factura; CON_DISCREPANCIA retenido para revisión manual
- referencia_transaccion única: un evento no se procesa dos veces; si llega otra vez mientras sigue PENDIENTE se reanuda su evaluación, y si ya estaba CONCILIADO o CON_DISCREPANCIA se ignora

**`INCIDENCIA_FACTURACION`**
- estado IN ('ABIERTA','EN_REVISION','RESUELTA','CERRADA')
- prioridad IN ('BAJA','MEDIA','ALTA')
- si hay id_factura, esa factura pertenece a id_cliente (CU-40)
- no se puede cerrar sin resolucion (CU-40 FE-1)

**`CONCILIACION_PAGO`**
- tipo_conciliacion IN ('AUTOMATICA','MANUAL')
- estado IN ('ACTIVA','REVERTIDA','DESVINCULADA')
- la reversión no borra la fila (NFR-39)

**`DISCREPANCIA_COBRO`**
- tipo IN ('REFERENCIA_AMBIGUA','PAGO_INFERIOR','PAGO_SUPERIOR')

**`EXPEDIENTE_INCOBRABLE`**
- estado IN ('PENDIENTE','APROBADO','RECHAZADO')


### Módulo 6 · Operativa Diaria, Aprobaciones y Reporting

**`SOLICITUD_APROBACION`**
- estado IN ('PENDIENTE','APROBADA','RECHAZADA','CANCELADA')
- tipo_operacion IN ('EMISION','RECTIFICATIVA','CAMBIO_TARIFA','INCOBRABLE')
- exactamente una de id_factura / id_propuesta / id_expediente no es NULL, según tipo_operacion (CU-26, CU-27)
- id_usuario_solicitante <> id_usuario_aprobador (RB-07)

**`REGLA_ALERTA_CORPORATIVA`**
- tipo_condicion IN ('DESVIACION_PORCENTUAL','VENCIMIENTO_PROXIMO','FALLO_OPERATIVO')

**`COMENTARIO_INTERNO`**
- tipo IN ('OPERATIVO','RESTRINGIDO')
- al menos uno de id_cliente / id_factura / id_incidencia no es NULL

**`NOTIFICACION_INTERNA`**
- tipo IN ('INFORMATIVA','ALERTA','INCIDENCIA')
- canal IN ('TIEMPO_REAL','RESUMEN_DIARIO')
- prioridad IN ('BAJA','MEDIA','ALTA')
- estado IN ('PENDIENTE','LEIDA','ATENDIDA','RESUELTA'): las informativas se cierran al leerse y las de acción solo al atenderse o resolverse (CU-39, RB-25)
- destinatario_tipo IN ('USUARIO','ADMINISTRACION'): con ADMINISTRACION, id_usuario es NULL y la ven todos los administradores
- como mucho uno de id_regla / id_comentario / id_evento / id_incidencia no es NULL: es el elemento al que se salta desde la alerta

**`OBJETIVO_FINANCIERO`**
- tipo IN ('FACTURACION','COBRO')
- sin FK: el avance se calcula agregando facturas/cobros del periodo, no se persiste la relación

**`VISTA_GUARDADA_INFORME`**
- formato_exportacion IN ('CSV','PDF')


### Módulo 7 · Automatización, Comunicaciones y Configuración Global

**`CONFIGURACION_EMISOR`**
- sin FK: tabla de una sola fila (singleton) con los datos del emisor (RB-28/RB-29: configuración global)

**`PERIODO_CONTABLE`**
- estado IN ('ABIERTO','CERRADO')

**`TAREA_BATCH`**
- estado IN ('PENDIENTE','EN_EJECUCION','COMPLETADA','FALLIDA')

**`PLANTILLA_NOTIFICACION`**
- tipo IN ('RECORDATORIO','AVISO','CONFIRMACION')

**`REGISTRO_ENVIO`**
- canal IN ('EMAIL','WHATSAPP')
- estado IN ('PENDIENTE','ENVIADO','ENTREGADO','FALLIDO')
- destinatario (dirección) y nombre_destinatario son una copia fija del momento del envío, aunque la ficha cambie después (RB-13)
- clave_aviso única (factura + tipo de aviso + destinatario + fecha): un reintento no duplica el aviso (CU-33)
- un registro por factura y destinatario; cada intento se guarda en INTENTO_ENVIO
- excepción a RB-13: si se anonimiza a la persona (CU-54), nombre_destinatario y destinatario pasan a 'ANONIMIZADO-<id>'; la fecha, el canal y el resultado se conservan

**`INTENTO_ENVIO`**
- tipo_intento IN ('ENVIO','REINTENTO','AVISO')
- canal IN ('EMAIL','WHATSAPP')
- resultado IN ('ENTREGADO','REBOTADO','ERROR','AVISO_ENVIADO')
- destino_usado es una copia fija del momento del intento (RB-13)
- un AVISO por WhatsApp no acredita la entrega del PDF (CU-24)
- si se anonimiza a la persona (CU-54), destino_usado pasa a 'ANONIMIZADO-<id>'

**`PAQUETE_EXPORTACION_GESTORIA`**
- formato IN ('CSV','PDF')
- estado IN ('PENDIENTE','GENERADO','DESCARGADO','ERROR')
- UNIQUE (periodo_inicio, periodo_fin, version): regenerar crea una versión nueva sin sobrescribir (CU-45 FA-1)
- la gestoría recibe el paquete fuera del sistema (A-06)

**`COPIA_SEGURIDAD`**
- contenido IN ('DATOS','DOCUMENTOS','AMBOS')
- estado IN ('GENERADA','VERIFICADA','DANADA'): una copia dañada no se restaura (CU-51 FE-1)
- al restaurar una copia se vuelven a aplicar las anonimizaciones EJECUTADAS después de su fecha (CU-51, CU-54)
- la retención de copias es un parámetro de configuración: el modelo no fija ningún plazo

**`CALENDARIO_LABORAL`**
- UNIQUE (anio, pais)
- sin FK: es una dependencia de cálculo de las fechas de envío, no una asociación persistente

### Reglas que no son de una sola tabla (se validan en la capa de negocio)
**M1 · Seguridad, Roles y Auditoría**
- Usuario–Rol y Rol–Permiso son N:M (1..*–1..*): la tabla intermedia no puede imponer el mínimo 1; se valida en la capa de negocio.
- La jerarquía Rol → RolLector / RolAdministrador / RolSuperadministrador se implementa en una sola tabla ROL (atributo nivel_autoridad).
- USUARIO.contrasena_hash: el atributo «contrasena» del diagrama de clases se persiste siempre como hash, nunca en claro.

**M2 · Clientes y Estructura Comercial**
- Cliente–PersonaContacto es N:M (1..*–0..*): el mínimo 1 contacto por cliente (CU-05, RB-04) se valida en la capa de negocio.
- Cliente–EtiquetaOperativa es N:M (0..*–0..*) y se resuelve con CLIENTE_ETIQUETA.

**M3 · Suscripciones, Planes y Tarifas**
- HISTORICO_TARIFA: la cardinalidad 1..* se cumple creando la primera fila al activar la suscripción (no es exigible con FK).
- PROPUESTA_AJUSTE.id_usuario_evaluador admite NULL: una propuesta pendiente aún no tiene evaluador.

**M4 · Facturación y Documentos Contables**
- FACTURA.id_tasa_cambio admite NULL: las facturas en la divisa base no necesitan tasa de cambio.
- FACTURA.numero_factura e id_serie son NULL mientras la factura está en BORRADOR; se asignan al emitir (RB-14).

**M6 · Operativa Diaria, Aprobaciones y Reporting**
- NOTIFICACION_INTERNA.id_comentario admite NULL: las notificaciones disparadas por una regla de alerta no proceden de un comentario.

**M7 · Automatización, Comunicaciones y Configuración Global**
- REGISTRO_ENVIO.id_tarea admite NULL: los envíos individuales (p. ej. CU-23) no pertenecen a una tarea batch.
- CALENDARIO_LABORAL → REGISTRO_ENVIO es una dependencia de cálculo (línea discontinua en el diagrama de clases): no genera FK.

## Ejemplo de integridad entre módulos: registrar un cobro (CU-35)

Este ejemplo sigue un cobro de principio a fin y responde a tres preguntas: qué registro externo debe ser único, cómo se enlaza el cobro con la factura y qué pasa si la operación falla a mitad. Cruza cuatro módulos: M5 (cobro y conciliación), M4 (factura), M6 (alerta) y M1 (auditoría). La secuencia está en `CU-35.puml` y su descripción paso a paso en [diagramas_secuencia.md](../SECUENCIA/diagramas_secuencia.md).

**Qué registro externo debe ser único.** `EVENTO_COBRO.referencia_transaccion` (restricción UNIQUE). Es la referencia que trae el movimiento del banco o la pasarela. Si el mismo movimiento llega dos veces, el segundo `INSERT` viola la restricción y no se procesa otra vez, aunque las dos entregas lleguen a la vez.

**Cómo se enlaza con la factura.** `EVENTO_COBRO` no tiene clave foránea a `FACTURA`, y es deliberado: un cobro puede llegar sin que se sepa todavía a qué factura corresponde. El vínculo se crea solo al conciliar, en `CONCILIACION_PAGO`, con dos FK obligatorias (`id_evento` e `id_factura`) y el importe imputado. Un movimiento dudoso se queda sin fila de conciliación hasta que alguien lo resuelve a mano. `FACTURA` no tiene una columna de saldo: lo cobrado de una factura se deduce de sus conciliaciones en estado ACTIVA.

**Qué cambia en cada ruta.** Cada ruta se ejecuta en una sola transacción de base de datos (la capa de acceso a datos de la arquitectura ofrece repositorios y transacciones).

| Ruta | Tablas que cambian | Módulo que escribe |
|---|---|---|
| A · Cobro inequívoco | `CONCILIACION_PAGO` (nueva fila AUTOMATICA, ACTIVA, con el importe imputado) | M5 |
| | `EVENTO_COBRO.estado` pasa a CONCILIADO | M5 |
| | `FACTURA.estado` pasa a PAGADA | M4, a petición de M5 |
| | `REGISTRO_AUDITORIA` (nueva fila con la conciliación) | M1 |
| B · Varias candidatas o sin referencia | `DISCREPANCIA_COBRO` (tipo REFERENCIA_AMBIGUA, ligada al evento) | M5 |
| | `EVENTO_COBRO.estado` pasa a CON_DISCREPANCIA | M5 |
| | `NOTIFICACION_INTERNA` con `id_evento` (a un usuario o a la bandeja de administración, D2 y D6) | M6 |
| | `FACTURA` no cambia | |
| C · Importe distinto | `INCIDENCIA_FACTURACION` (con `id_cliente` e `id_factura`) | M5 |
| | `DISCREPANCIA_COBRO` (PAGO_INFERIOR o PAGO_SUPERIOR, ligada a la incidencia) | M5 |
| | `EVENTO_COBRO.estado` pasa a CON_DISCREPANCIA | M5 |
| | `FACTURA` no pasa a PAGADA | |

**Qué pasa si falla a mitad.**
- Todo o nada: si falla cualquier paso de una ruta, se deshace la transacción entera. No puede quedar una conciliación sin factura pagada, una factura pagada sin conciliación ni un cobro retenido sin su alerta, porque retener y avisar van en la misma transacción.
- El alta del evento (`INSERT` en `EVENTO_COBRO`, con estado PENDIENTE) se confirma antes, en su propia transacción. Si la conciliación falla, el cobro no se pierde: queda PENDIENTE y se reintenta su evaluación.
- Si el mismo evento vuelve a llegar mientras sigue PENDIENTE, se reanuda su evaluación en lugar de crear otro. Si ya estaba CONCILIADO o CON_DISCREPANCIA, se ignora.

**Contratos entre módulos que usa el ejemplo.**

| Relación entre módulos | Qué garantiza |
|---|---|
| `CONCILIACION_PAGO.id_factura` (M5) hacia `FACTURA` (M4) | No existe una conciliación sin factura. M5 no escribe en tablas de M4: pide a M4 que marque la factura como pagada, y M4 solo lo acepta si está EMITIDA o VENCIDA. |
| `INCIDENCIA_FACTURACION.id_cliente` (M5) hacia `CLIENTE` (M2) | Toda incidencia pertenece a un cliente. Si lleva factura, esa factura es de ese cliente (CU-40). |
| `NOTIFICACION_INTERNA.id_evento` e `id_incidencia` (M6) hacia M5 | La alerta enlaza con el movimiento o la incidencia que la originó (D6). |
| `REGISTRO_AUDITORIA.id_usuario` (M1) hacia `USUARIO` | Cada acción sensible queda registrada y el registro es de solo inserción (RB-28). |

Las dependencias van siempre en el mismo sentido (M6 hacia M5, M5 hacia M4 y M2), sin ciclos entre módulos.

> **Decisión del equipo tras el feedback de la Entrega 2.** Las fronteras transaccionales, el reintento de un evento PENDIENTE y los estados admitidos de la factura (EMITIDA o VENCIDA) son una precisión de diseño que el equipo adopta ahora. El modelo anterior ya fijaba la unicidad de la referencia y las claves foráneas, pero no describía qué se confirma junto ni qué se reintenta. Son decisiones técnicas internas: no cambian ningún requisito del cliente.

**Dos puntos que el ejemplo dejó abiertos y quedan decididos.**
- **Quién firma la auditoría de una acción automática.** Una conciliación automática no la hace una persona, pero `REGISTRO_AUDITORIA.id_usuario` es obligatorio. Se crea una cuenta técnica `SISTEMA` en `USUARIO`, bloqueada (`estado_cuenta` BLOQUEADA, sin contraseña utilizable, sin roles ni sesiones), que no puede iniciar sesión. Firma las acciones de los procesos automáticos: la conciliación automática, los lotes del planificador y las limpiezas. El esquema no cambia y la auditoría sigue siendo de solo inserción.
- **Qué significan los estados del cobro.** PENDIENTE: recibido y aún sin evaluar, o con una evaluación que falló y debe reintentarse. PROCESADO: evaluado, sin imputación activa y sin discrepancia abierta (por ejemplo, tras revertir una conciliación o cerrar una discrepancia sin imputar el pago). CONCILIADO: imputado a una factura. CON_DISCREPANCIA: retenido para revisión manual.

## Verificación de coherencia entre el modelo completo y los parciales

Se ha comparado con un script (`doc/src/verificar_fk_er.py`) el modelo completo (`modelo_datos.puml`), la vista general y los siete modelos por módulo:

| Comprobación | Resultado |
|---|---|
| Tablas del modelo completo | 50 |
| Relaciones del modelo completo | 70, con 70 columnas FK |
| Relaciones de la vista general frente al completo | Las 70 coinciden (misma pareja de tablas y misma cardinalidad) |
| Tablas de los siete parciales (M1 a M7) | 8 + 10 + 5 + 7 + 5 + 6 + 9 = 50, sin repetidas ni ausentes |
| Atributos, tipos, obligatoriedad y FK de cada tabla parcial frente al completo | 0 discrepancias |
| Relaciones del completo que no aparecen en ningún parcial | Ninguna |

Esta comprobación cubre las relaciones del modelo E-R. No cubre las 14 relaciones del diagrama de dominio que todavía no tienen equivalente explícito (véase el final de este documento).

## Trazabilidad
| Casos de uso | Tablas / columnas | Observación |
|---|---|---|
| CU-01, CU-02, CU-03 | `USUARIO`, `SESION`, `ROL`, `PERMISO`, `ROL_PERMISO`, `USUARIO_ROL` | Acceso, recuperación de contraseña y gestión de usuarios. La contraseña se guarda siempre como hash. |
| CU-04 | `ASIGNACION_CLIENTE`, `DELEGACION_TEMPORAL` | Cartera de clientes y delegación temporal y nominal (RB-29). |
| CU-05 a CU-12 | `CLIENTE`, `DATOS_FISCALES`, `PERSONA_CONTACTO`, `CLIENTE_CONTACTO`, `ETIQUETA_OPERATIVA`, `CLIENTE_ETIQUETA` | Alta, duplicados, fusión, contactos, importación y búsqueda. |
| CU-13 | `COMENTARIO_INTERNO`, `DOCUMENTO_ADJUNTO`, `CENTRO_COSTE` | Comentarios y adjuntos sobre cliente o factura. |
| CU-14, CU-15, CU-16, CU-19 | `SUSCRIPCION`, `PLAN_TARIFARIO`, `TRAMO_ANUAL`, `HISTORICO_TARIFA`, `PROPUESTA_AJUSTE` | Suscripción, prorrateo, pausa y revisión de tramo (propuesta, no cambio automático). |
| CU-17, CU-53 | `CLIENTE.estado` (`BAJA_SOLICITADA`, `INACTIVO`), `SUSCRIPCION.fecha_baja_efectiva` | Baja con fecha efectiva; el recobro de lo pendiente continúa. |
| CU-18 | `PLAN_TARIFARIO`, `TRAMO_ANUAL` | Tramos y tarifas. |
| CU-20, CU-21, CU-22, CU-25, CU-32 | `FACTURA`, `LINEA_FACTURA`, `SERIE_NUMERACION`, `TASA_CAMBIO_HISTORICA`, `CONCEPTO_CATALOGO` | Creación, validación, emisión, facturación mensual e importación histórica. |
| CU-23, CU-24 | `REGISTRO_ENVIO`, `INTENTO_ENVIO`, `PLANTILLA_NOTIFICACION`, `FACTURA.estado_entrega`, `INCIDENCIA_FACTURACION`, `NOTIFICACION_INTERNA` | Envío por destinatario, fallo de entrega, aviso por WhatsApp simulado y alerta al responsable. |
| CU-26, CU-27 | `SOLICITUD_APROBACION` | Cada solicitud apunta a una sola operación (factura, propuesta o expediente). |
| CU-28 | `FACTURA_RECTIFICATIVA` | Rectificar o anular sin editar la factura emitida. |
| CU-29, CU-30, CU-31 | `FACTURA.ruta_pdf`, `CONCEPTO_CATALOGO`, `PRESUPUESTO` | Consulta de PDF, catálogo y presupuestos. |
| CU-33, CU-34 | `REGISTRO_ENVIO`, `INTENTO_ENVIO`, `TAREA_BATCH`, `INCIDENCIA_FACTURACION.recordatorios_pausados` | Recordatorios sin duplicar (clave de aviso) y pausa. |
| CU-35, CU-36 | `EVENTO_COBRO`, `CONCILIACION_PAGO`, `DISCREPANCIA_COBRO`, `NOTIFICACION_INTERNA.id_evento` | Cobro inequívoco concilia solo; el dudoso queda pendiente y avisa (D2, D6). |
| CU-37 | `EXPEDIENTE_INCOBRABLE` | Deuda incobrable con aprobación. |
| CU-38, CU-39 | `NOTIFICACION_INTERNA`, `REGLA_ALERTA_CORPORATIVA` | Bandeja de trabajo: estados leída, atendida y resuelta, y prioridad. |
| CU-40 | `INCIDENCIA_FACTURACION` | Incidencias de un cliente, opcionalmente de una factura suya. |
| CU-41, CU-42, CU-43 | `OBJETIVO_FINANCIERO`, `VISTA_GUARDADA_INFORME` | Informativo; no modifica la facturación. |
| CU-44, CU-45 | `PERIODO_CONTABLE`, `PAQUETE_EXPORTACION_GESTORIA` | Cierre de periodo y paquete versionado para la gestoría (A-06). |
| CU-46, CU-47, CU-48 | `CONFIGURACION_EMISOR`, `CALENDARIO_LABORAL`, `REGLA_ALERTA_CORPORATIVA`, `PLANTILLA_NOTIFICACION` | Parámetros globales. |
| CU-49 | `REGISTRO_AUDITORIA` | Solo inserción (RB-28). |
| CU-50, CU-51 | `TAREA_BATCH`, `COPIA_SEGURIDAD` | Ejecuciones y copias; el modelo no fija plazo de retención. |
| CU-52 | (consulta, sin tablas propias) | Lectura de deuda por API sobre `FACTURA` y `EVENTO_COBRO`. |
| CU-54 | `SOLICITUD_ANONIMIZACION`, `PERSONA_CONTACTO.fecha_anonimizacion`, `REGISTRO_AUDITORIA` | Anonimización de contactos, aparte de la baja (D3, D4, D5). |

## Decisiones del modelo y puntos abiertos
El [registro de cambios](../../entrega2/cambios_entrega1.md) recoge las decisiones cerradas y los puntos que siguen abiertos. El cliente ha validado las decisiones D1 a D6; las principales para este modelo son las siguientes.

- **D1 / Q-10 resuelta.** El estado global se calcula con todos los destinatarios del registro de envío según el criterio cerrado en la fila Q-10 del registro de cambios.
- **D2 / Q-09 resuelta.** Una alerta va al responsable único de una cartera; si afecta a varias carteras o no hay responsable único, va a la bandeja de administración con acceso autorizado. El cobro requiere revisión manual y se auditan el acceso y la asignación.
- **D3** Qué se anonimiza (solo datos personales de contactos; no los datos fiscales de la empresa ni las facturas) y que **no se fija ningún plazo legal de retención**: no figura en la documentación del cliente y no se ha inventado.
- **D5** Alcance CLIENTE o PERSONA cuando un contacto comparte varias empresas.
- **Relaciones del diagrama de dominio sin tabla propia:** 14 relaciones del diagrama de dominio no tienen todavía un equivalente explícito en este modelo. Está pendiente revisar con el equipo si alguna debe materializarse como clave foránea o tabla.
