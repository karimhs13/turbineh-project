# Manual de usuario
**Aplicación:** Turbine · **Equipo:** Grupo Perritos · **Versión:** 1.0 (10/12/2026)

## 1. Introducción
Turbine es la aplicación web de facturación de TurbineH. Sirve para llevar los clientes y sus contactos, preparar y emitir facturas, seguir su entrega, revisar los cobros y atender cada día lo que está pendiente.

Este manual está dirigido a las personas de TurbineH que usan la aplicación:
- **Personal operativo.** Gestiona los clientes de su cartera, sus facturas y sus cobros.
- **Administrador.** Hace todo lo anterior y además aprueba operaciones sensibles, anonimiza datos personales y ve las alertas que no tienen un responsable único.
- **Superadministrador.** Hace todo lo anterior y además se ocupa de la configuración general, como reabrir un periodo contable cerrado.

Los clientes de TurbineH no usan la aplicación: reciben las facturas y los avisos por correo electrónico o por WhatsApp.

> **Importante.** Este manual describe el **diseño y los bocetos** de la Entrega 3, no una aplicación ya implementada. Las imágenes son bocetos de baja fidelidad: los textos grises sustituyen a datos reales, y los números en círculo remiten a las notas de cada lámina. Los nombres de botones y mensajes son los previstos en el [diseño de la interfaz](DisenoInterfaz.md).

## 2. Primer acceso
**Qué necesitas.** Una cuenta con tu correo corporativo `@turbineh.com`. No puedes crearla tú: la da de alta un administrador, que te asigna un rol. Al crearla, recibes en tu correo un enlace temporal para establecer tu contraseña.

**Cómo establecer la contraseña la primera vez:**
1. Abre el enlace del correo. Se abre la pantalla de inicio de sesión con el bloque «Contraseña nueva».
2. Escribe la contraseña dos veces y pulsa «Guardar contraseña».
3. Verás «Contraseña actualizada». Ya puedes iniciar sesión (apartado 4.1).

**Si olvidas la contraseña:**
1. En la pantalla de inicio de sesión, pulsa «¿Has olvidado tu contraseña?».
2. Escribe tu correo corporativo y pulsa «Enviar enlace».
3. Abre el enlace que llega a tu correo, escribe la contraseña nueva dos veces y pulsa «Guardar contraseña». Al guardarla, se cierran las sesiones que tuvieras abiertas.

Por seguridad, el mensaje tras pulsar «Enviar enlace» es el mismo exista o no la cuenta. Si el enlace ha caducado, verás «Este enlace ha caducado»: pulsa «Pedir un enlace nuevo».

**Dispositivos.** La aplicación funciona en el navegador del ordenador, la tableta o el móvil. Desde el móvil puedes consultar tus pendientes, marcar incidencias y, si eres administrador, aprobar o rechazar solicitudes.

El diseño no incluye pasos de instalación: es una aplicación web.

![Inicio de sesión y recuperación de contraseña](../prototipos/UI-01.png)

## 3. Visión general de la interfaz
Al iniciar sesión se abre la **pantalla de trabajo diario**, que reúne lo que tienes que atender hoy.

![Pantalla de trabajo diario](../prototipos/UI-02.png)

**Qué hay en la pantalla:**
- **Menú lateral, siempre visible:** Trabajo diario, Clientes, Cobros, Aprobaciones e Incidencias.
- **Buscador, en la parte superior:** busca clientes y facturas de tu cartera.
- **«Solo ves los clientes de tu cartera»:** este indicador aparece en todas las pantallas. Si intentas abrir un cliente que no está en tu cartera, la aplicación te deniega el acceso y lo registra.
- **Grupos de pendientes:** fallos de entrega, conciliaciones pendientes, aprobaciones, vencimientos próximos e impagos, y alertas operativas. Cada grupo muestra cuántos elementos tiene. Cada elemento lleva un botón que te lleva directamente a donde se resuelve: por ejemplo, un fallo de entrega abre el detalle de la factura y un cobro retenido abre la pantalla de cobros. Si un grupo está vacío, verás «No tienes nada pendiente en este grupo».
- **Notificaciones:** la bandeja de avisos internos, con pestañas «Mías» y, solo para administradores, «Administración». Cada aviso enlaza con lo que lo originó, por ejemplo «Abrir movimiento» o «Abrir incidencia».
  - Los avisos informativos se cierran con «Marcar como leída».
  - Las alertas operativas necesitan una acción: se cierran con «Atendida» o «Resuelta». Si intentas cerrarlas solo leyéndolas, verás «Esta alerta necesita una acción».
- **«Preferencias»:** eliges si quieres recibir cada tipo de aviso en tiempo real o en un resumen diario.
- **«Cerrar sesión»:** está en todas las pantallas. Si dejas la aplicación sin usar, la sesión se cierra sola y verás «Tu sesión se ha cerrado por inactividad».

**En el móvil**, los mismos grupos aparecen en una sola columna, el menú se abre con un botón y hay una barra de accesos en la parte inferior. Los botones son grandes y no dependen de pasar el ratón por encima.

![Pantalla de trabajo diario en el móvil](../prototipos/UI-02-movil.png)

## 4. Operaciones principales

### 4.1. Iniciar sesión
**Quién puede realizarla:** cualquier persona con una cuenta activa (personal operativo, administrador o superadministrador).

**Antes de empezar:** tener una cuenta activa con correo `@turbineh.com` y contraseña establecida (apartado 2).

**Pasos:**
1. Abre la dirección de la aplicación. Se muestra la pantalla de inicio de sesión.
2. Escribe tu correo corporativo y tu contraseña.
3. Pulsa «Iniciar sesión».

![Inicio de sesión](../prototipos/UI-01.png)

**Resultado esperado:** se abre la pantalla de trabajo diario con las opciones de tu rol.

**Si algo sale mal:**
- «Solo se admiten cuentas corporativas»: el correo no es `@turbineh.com`. Corrígelo.
- «Correo o contraseña incorrectos»: el mensaje no dice qué dato falla. Vuelve a intentarlo. Tras varios intentos fallidos, la cuenta se bloquea temporalmente; espera o recupera la contraseña (apartado 2).
- Si tu cuenta está desactivada, el acceso se rechaza sin más información. Habla con un administrador.

### 4.2. Consultar la ficha de un cliente
**Quién puede realizarla:** personal operativo, sobre los clientes de su cartera.

**Antes de empezar:** el cliente debe estar asignado a tu cartera.

**Pasos:**
1. Busca el cliente con el buscador superior o desde «Clientes» en el menú. También puedes abrirlo desde un elemento de la pantalla de trabajo diario.
2. En la ficha, consulta la cabecera: nombre, estado del cliente, etiquetas y saldo pendiente.
3. Usa las pestañas para ver los datos comerciales y fiscales, los contactos, la suscripción, las facturas y el historial de cambios.
4. Si necesitas cambiar algo, pulsa «Editar ficha». En la pestaña de contactos puedes usar «Añadir contacto», «Vincular contacto existente», «Editar» o «Desactivar».
5. Para dejar una nota interna, escríbela en «Comentarios internos» y pulsa «Publicar comentario». Puedes mencionar a compañeros, marcar la nota como restringida y adjuntar archivos con «Adjuntar archivo».

![Ficha del cliente](../prototipos/UI-04.png)

**Resultado esperado:** ves la situación completa del cliente. Si guardas un cambio, el valor anterior queda en el historial. Los comentarios internos nunca se envían al cliente.

**Si algo sale mal:**
- Acceso denegado: el cliente no está en tu cartera. El intento queda registrado; pide la asignación a un administrador.
- Un campo no es válido: la ficha marca el campo y el motivo, sin borrar lo que has escrito.
- Otra persona ha cambiado la ficha mientras la editabas: verás un aviso con las diferencias y eliges qué valores conservar. No se sobrescribe nada sin avisar.
- «No se puede desactivar el único contacto de facturación»: un cliente activo necesita al menos uno. Añade otro contacto antes.
- «No se puede adjuntar este archivo»: el formato o el tamaño no están permitidos. Elige otro fichero.
- Si cierras la ficha sin guardar, al volver a abrirla verás un aviso para «Recuperar» o «descartar» los cambios.

### 4.3. Emitir una factura
**Quién puede realizarla:** personal operativo, sobre los clientes de su cartera.

**Antes de empezar:** el cliente debe tener completos sus datos fiscales y al menos un contacto de facturación.

**Pasos:**
1. En la ficha del cliente, pulsa «Nueva factura puntual». Se abre la pantalla de nueva factura en el paso «Preparar borrador».
2. Revisa la cabecera (divisa, categoría, centro de coste y vencimiento propuesto) y añade las líneas con «Añadir línea» o «Añadir desde el catálogo». Los totales se calculan solos. El número de factura todavía no existe: «Número: se asigna al emitir».
3. Pasa a «Validar y previsualizar». El panel de validación comprueba los datos fiscales, el contacto de facturación, el impuesto, la divisa y si el importe se sale de lo habitual. Si el importe es atípico, marca «Confirmo que el importe es correcto».
4. Revisa la vista previa del documento.
5. Pulsa «Emitir factura». En la ventana de confirmación, que avisa de que la emisión no se puede deshacer, pulsa de nuevo «Emitir factura». Mientras se emite, el botón muestra «Procesando…» y no se puede volver a pulsar.

La aplicación guarda el borrador automáticamente («Borrador guardado automáticamente»). Puedes salir con «Guardar borrador» o «Volver al borrador» sin emitir nada.

![Nueva factura](../prototipos/UI-08.png)

**Resultado esperado:** la factura queda Emitida, con su número, su PDF y su fecha de vencimiento. Se abre su detalle y el envío al cliente se pone en marcha.

**Si la factura necesita aprobación.** Algunas facturas no se pueden emitir sin aprobación de un administrador, por ejemplo si llevan un descuento extraordinario. En ese caso:
1. El botón principal dice «Solicitar aprobación» en lugar de «Emitir factura», y la pantalla avisa: «Quedará Pendiente de aprobación y no consumirá número».
2. Pulsa «Solicitar aprobación». La factura queda Pendiente de aprobación y aparece en la bandeja de aprobaciones.
3. Un administrador la revisa en «Aprobaciones». No puede aprobar su propia solicitud si supera el umbral configurado.
4. Recibirás un aviso con la decisión:
   - Si se aprueba, la factura queda Lista para emitir. Vuelve a abrirla y confirma la emisión (paso 5).
   - Si se rechaza, la factura vuelve a Borrador con el motivo del rechazo. Corrígela y vuelve a empezar.

La bandeja de aprobaciones no tiene boceto en esta entrega; su papel está descrito en el [modelo de navegación](DisenoInterfaz.md#3-modelo-de-navegación).

**Si algo sale mal:**
- «Faltan datos fiscales del cliente»: la emisión queda bloqueada y el panel indica qué dato falta. Pulsa «Ir a datos fiscales», complétalo en la ficha y vuelve. La factura sigue en Borrador.
- «No se puede emitir en un periodo cerrado»: la factura sigue en Borrador. Solo un superadministrador puede reabrir el periodo.
- «No se ha podido generar el PDF»: no se ha consumido ningún número. Vuelve a intentarlo.
- Si pulsas dos veces «Emitir factura», solo se emite una.

### 4.4. Gestionar un fallo de entrega
**Quién puede realizarla:** personal operativo, sobre las facturas de los clientes de su cartera.

**Antes de empezar:** el envío de una factura ha fallado o ha rebotado para algún destinatario. La aplicación abre una incidencia, pausa los recordatorios de esa factura y te avisa.

**Pasos:**
1. En la pantalla de trabajo diario, en «Fallos de entrega», pulsa el elemento. Se abre el detalle de la factura.
2. Consulta la cabecera, que muestra por separado el estado de la factura y su estado de entrega (Entregada, Parcial, Fallida o Pendiente), y el aviso de la incidencia.
3. En la tabla de envíos, localiza el destinatario con el resultado fallido. Verás el canal, el destino usado y el tipo de intento: envío original, reintento o aviso.
4. Pulsa «Corregir contacto» y corrige el correo en la ficha del cliente.
5. Vuelve al detalle de la factura y pulsa el botón de reenvío a ese destinatario, por ejemplo «Reenviar solo a Luis». Si el cliente tiene otro contacto de facturación válido, también puedes usar «Enviar a otro contacto de facturación».

![Detalle de factura y entrega](../prototipos/UI-10.png)

**Resultado esperado:**
- Se reenvía el mismo PDF, con el mismo número, solo al destinatario afectado, y el nuevo intento aparece como «Reintento».
- Cuando se confirma la entrega, se recalcula el estado de entrega, la incidencia se cierra y los recordatorios se reanudan.
- La factura nunca se duplica ni cambia de número.

**Si algo sale mal:**
- Si tras el rebote se envió un aviso por WhatsApp, verás una fila «Aviso» con el resultado «Aviso enviado». Ese aviso no demuestra que el cliente haya recibido la factura: la incidencia sigue abierta hasta que se entregue el PDF.
- «Esta factura no se ha podido notificar»: el cliente no tiene ningún contacto válido. Añade uno en su ficha; mientras tanto, la factura se destaca en la pantalla de trabajo diario.
- Si el servicio de mensajería no está disponible, el envío queda pendiente o fallido, pero la factura sigue registrada. Vuelve a intentarlo más tarde.
- Puedes descargar en cualquier momento el PDF original con «Descargar PDF original».

### 4.5. Revisar un cobro retenido y conciliarlo a mano
**Quién puede realizarla:** personal operativo, sobre los cobros de su cartera. Si un cobro podría corresponder a clientes de varias carteras, o a ninguno, la alerta va a la bandeja de administración y lo revisa un administrador.

**Antes de empezar:** ha llegado un cobro que la aplicación no ha podido asociar sola, por ejemplo porque hay varias facturas candidatas o falta la referencia. La aplicación lo retiene y te envía una alerta con enlace al movimiento. Los cobros que coinciden sin dudas con una factura se concilian solos y no aparecen aquí.

**Pasos:**
1. En la pantalla de trabajo diario, pulsa «Conciliar» o, en la alerta, «Abrir movimiento». Se abre la pantalla de cobros con el movimiento ya seleccionado. También puedes entrar desde «Cobros» en el menú.
2. En «Pendientes de conciliar», revisa la fecha, el importe, la referencia y el motivo de la retención.
3. En «Facturas candidatas», elige la factura que corresponde. Comprueba la diferencia de importe.
4. Escribe en el comentario el motivo de la conciliación. Es obligatorio.
5. Pulsa «Conciliar cobro».

![Cobros y conciliación manual](../prototipos/UI-11.png)

**Resultado esperado:** el cobro queda asociado a la factura y se registra quién, cuándo y por qué lo concilió. Si la factura queda saldada, pasa a Pagada, se detienen sus recordatorios y la alerta pasa a atendida.

**Si algo sale mal:**
- El importe del cobro es menor que lo pendiente: se registra como cobro parcial, la factura no pasa a Pagada y se abre una incidencia por la diferencia.
- «Esta factura ya está pagada con otro cobro»: elige otra factura o cancela.
- Si te has equivocado de factura, abre «Conciliaciones hechas», pulsa «Revertir» e indica el motivo. La conciliación se deshace sin borrar el historial y el saldo se recalcula.
- Si el cliente pagó por otra vía, usa «Registrar con justificante» y adjunta el justificante.
- Si el mismo cobro llega dos veces, el segundo se ignora y queda constancia en «Registro de eventos».

### 4.6. Dar de baja o anonimizar a un cliente
**Quién puede realizarla:**
- Registrar la baja: personal operativo, sobre los clientes de su cartera.
- Anonimizar los datos personales de un contacto: solo un administrador o un superadministrador, y siempre a partir de una solicitud documentada.

**Antes de empezar:** son dos trámites distintos.
- La **baja** detiene la facturación futura, pero las facturas pendientes se siguen cobrando.
- La **anonimización** atiende una solicitud de supresión de datos personales. No borra ni cambia ninguna factura.

**Pasos para registrar la baja:**
1. En la ficha del cliente, pulsa «Registrar baja».
2. En «Registrar baja del cliente», indica la fecha efectiva y el motivo.
3. Revisa el resumen «Qué pasará»: qué facturas siguen pendientes de cobro, con su vencimiento e importe, y que desde la fecha efectiva no se generan mensualidades nuevas.
4. Pulsa «Confirmar baja».

**Pasos para anonimizar (administradores):**
1. En la ficha del cliente, pulsa «Anonimizar datos personales».
2. Adjunta la solicitud con «Adjuntar solicitud». Sin ella, el botón «Anonimizar» no se activa.
3. Elige el contacto afectado y el alcance:
   - CLIENTE: solo su vínculo con esta empresa.
   - PERSONA: todas las empresas en las que figura. Antes se avisa a los responsables de esas otras empresas.

   Este criterio de alcance es una propuesta del equipo pendiente de validar con TurbineH.
4. Revisa la lista «Se anonimizará / Se conserva»:
   - Se anonimizan el nombre, el correo, el teléfono y el destinatario de los envíos.
   - Se conservan las facturas, los PDF, los importes, los datos fiscales de emisión y la auditoría.
5. Marca «Entiendo que la anonimización es irreversible» y pulsa «Anonimizar».

![Baja y anonimización](../prototipos/UI-07.png)

**Resultado esperado:**
- **Baja:** el cliente pasa a Baja solicitada y deja de tener facturación recurrente futura. Pasará a Inactivo cuando llegue la fecha efectiva y no le quede nada por cobrar.
- **Anonimización:** los datos personales quedan anonimizados. La auditoría registra quién lo hizo, cuándo y con qué alcance, sin guardar los valores anteriores.

**Si algo sale mal:**
- Si el cliente tiene deuda, la baja no la perdona: las facturas siguen en recobro y la baja definitiva espera al cobro.
- Si hay facturas sin cobrar, la anonimización avisa: «El seguimiento de cobro seguirá con los datos mínimos necesarios». El administrador decide si continúa.
- Si el contacto es el único de facturación de un cliente activo, verás un aviso antes de continuar: revisa los contactos del cliente.
- Si cancelas, no se cambia nada.

## 5. Problemas frecuentes y ayuda
| Problema | Qué puede hacer el usuario |
|---|---|
| No puedo emitir: «Faltan datos fiscales del cliente». | Pulsa «Ir a datos fiscales», completa el dato que indica el panel y vuelve a la factura. Sigue en Borrador, sin número. |
| No puedo emitir: «No se puede emitir en un periodo cerrado». | La factura sigue en Borrador. Pide a un superadministrador que valore reabrir el periodo. |
| La factura no se emite, sino que queda «Pendiente de aprobación». | Es lo previsto si necesita aprobación. Espera el aviso del administrador; cuando esté aprobada, ábrela y confirma la emisión. |
| El correo de una factura ha rebotado. | Abre el fallo desde «Fallos de entrega», pulsa «Corregir contacto», corrige el correo y reenvía solo a ese destinatario. El aviso por WhatsApp no cierra la incidencia. |
| Un cobro aparece retenido. | Abre el movimiento desde la alerta, elige la factura candidata, escribe el motivo y pulsa «Conciliar cobro». |
| He conciliado un cobro con la factura equivocada. | En «Conciliaciones hechas», pulsa «Revertir» e indica el motivo. El historial se conserva. |
| No encuentro un cliente o me deniega el acceso. | Solo ves los clientes de tu cartera. Pide a un administrador que te lo asigne. |
| No puedo cerrar una alerta. | Las alertas operativas se cierran con «Atendida» o «Resuelta», no con «Marcar como leída». |
| No puedo desactivar un contacto. | Es el único contacto de facturación de un cliente activo. Añade otro antes. |
| Se ha cerrado mi sesión. | La sesión se cierra tras un tiempo sin uso. Vuelve a iniciar sesión; los borradores se guardan automáticamente. |
| He olvidado la contraseña o el enlace ha caducado. | Usa «¿Has olvidado tu contraseña?» en la pantalla de inicio de sesión y, si el enlace caduca, «Pedir un enlace nuevo». |

## 6. Cobertura (anexo técnico breve)
| Apartado del manual | Caso de uso | Pantallas |
|---|---|---|
| 2. Primer acceso | CU-02, CU-03 (paso 4: enlace inicial que recibe el usuario) | UI-01 |
| 3. Visión general | CU-38, CU-39 | UI-02 |
| 4.1 | CU-01 | UI-01, UI-02 |
| 4.2 | CU-12, CU-08, CU-09, CU-13 | UI-04 |
| 4.3 | CU-20, CU-21, CU-22, CU-26, CU-27 | UI-04, UI-08, UI-09, UI-10 |
| 4.4 | CU-23, CU-24, CU-29 | UI-02, UI-10, UI-04 |
| 4.5 | CU-35, CU-36 | UI-02, UI-11 |
| 4.6 | CU-17, CU-54 | UI-04, UI-07 |

Notas:
- Todos los apartados se basan en las pantallas con boceto, salvo dos. UI-09 (bandeja de aprobaciones) está en el catálogo y en el modelo de navegación, pero no tiene boceto en esta entrega. La gestión de usuarios del administrador (CU-03) no tiene pantalla en el catálogo: el manual solo usa su paso 4, el enlace que recibe el usuario, que se completa en UI-01.
- Las pantallas y mensajes citados corresponden a las fichas de [DisenoInterfaz.md](DisenoInterfaz.md). Si el diseño cambia, este manual debe actualizarse con él.
