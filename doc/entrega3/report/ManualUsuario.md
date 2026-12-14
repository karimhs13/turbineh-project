# Manual de usuario
**Aplicación:** Turbine · **Equipo:** Grupo Perritos · **Versión:** 2.1 (14/12/2026)

## 1. Introducción
Turbine es la aplicación web de facturación de TurbineH. Sirve para llevar los clientes y sus contactos, preparar y emitir facturas, comprobar que llegan, revisar los cobros y, cada mañana, ver de un vistazo qué hay pendiente.

Este manual es para el personal de TurbineH que la usa a diario:
- **Responsable (personal operativo).** Gestiona los clientes de su cartera, sus facturas y sus cobros.
- **Administrador.** Puede hacer todo lo anterior con todos los clientes. Además, aprueba operaciones sensibles, gestiona usuarios y anonimiza datos personales.
- **Superadministrador.** Puede hacer todo lo anterior. Además, cambia los parámetros generales, autoriza la reapertura de periodos, consulta la auditoría y supervisa el sistema.

Los clientes de TurbineH no usan la aplicación: reciben las facturas por correo electrónico.

> **Sobre las imágenes.** Son los bocetos del [diseño de la interfaz](DisenoInterfaz.md), por eso no llevan datos: donde iría un nombre o un importe verás una barra gris o un hueco. El panel de la derecha indica de qué pantalla se trata.

## 2. Primer acceso
**Qué necesitas.** Una cuenta con tu correo corporativo `@turbineh.com`. No puedes crearla tú: la da de alta un administrador, que te asigna un rol. Al crearla recibes un enlace en tu correo para elegir tu contraseña.

**Si olvidas la contraseña:**
1. En la pantalla de inicio de sesión, pulsa «He olvidado la contraseña».
2. Escribe tu email y pulsa «Enviar enlace».
3. Abre el enlace que te llega al correo y elige una contraseña nueva. El enlace caduca a los 30 minutos.

Por seguridad, la respuesta siempre es la misma («Revisa tu correo»), exista o no la cuenta.

**Dispositivos.** Basta con un navegador, en el ordenador, la tableta o el móvil. No hay que instalar nada.

![Inicio de sesión](../prototipos/UI-01.png)

## 3. Visión general de la interfaz
Al iniciar sesión se abre **Inicio**, con las cifras que piden una acción: lo que queda por cobrar, los cobros sin asignar, las incidencias abiertas, lo facturado en el mes, los clientes y, según tu rol, las aprobaciones o los borradores. Si pulsas una cifra, se abre su listado ya filtrado. Debajo aparecen «Lo más urgente», «Quién debe más» y «Clientes por país».

![Inicio](../prototipos/UI-02.png)

**Qué hay en todas las pantallas:**
- **Menú lateral:** Inicio, Hoy, Clientes, Facturas, Presupuestos, Cobros, Aprobaciones, Incidencias, Informes y Avisos, con un contador de pendientes. Los administradores ven además el grupo «Administración»: Dashboard, Usuarios, Tramos y tarifas, Catálogo, Importaciones, Periodos, Configuración y Plantillas. El superadministrador ve también Auditoría y Salud y copias.
- **Buscador**, en la parte superior: busca clientes, NIF, contactos o números de factura de tu cartera. Se abre también con la tecla `/` o con Ctrl+K.
- **Tema claro u oscuro** y **campana de avisos**, arriba a la derecha.
- **Tu usuario**, abajo a la izquierda, con «Cerrar sesión».

Solo ves los clientes de tu cartera y los que te hayan delegado; el administrador ve todos. Si abres un cliente o una factura que no es tuyo, la aplicación muestra «no existe o no está en tu cartera».

**Hoy** reúne todas tus tareas pendientes, de la más urgente a la menos urgente: cobros sin asignar, incidencias, facturas vencidas, aprobaciones, clientes por validar y borradores. La barra de color indica la urgencia (rojo, ámbar o gris). Al pulsar una tarea se abre la pantalla donde se resuelve. Si no tienes nada, verás «No hay nada esperando por ti».

![Hoy](../prototipos/UI-02-hoy.png)

**En el móvil**, el menú lateral se sustituye por una barra inferior con Inicio, Hoy, Clientes, Cobros y «Más».

![Hoy en el móvil](../prototipos/UI-02-movil.png)

**Avisos** muestra tus avisos internos. Al abrir uno, se marca como leído y se salta a lo que lo originó. Puedes filtrar «Solo sin leer», pulsar «Marcar todos como leídos» y elegir si quieres recibir los avisos informativos en un resumen diario. Las alertas que piden una acción siguen en Hoy hasta que se resuelve lo que las causó.

![Avisos](../prototipos/UI-02-avisos.png)

## 4. Operaciones principales

### 4.1. Iniciar sesión
**Quién puede realizarla:** cualquier persona con una cuenta activa.

**Pasos:**
1. Abre la dirección de la aplicación.
2. Escribe tu email y tu contraseña.
3. Pulsa «Entrar».

**Resultado esperado:** se abre Inicio con las opciones de tu rol.

**Si algo sale mal:**
- «El email o la contraseña no son correctos»: el mensaje no dice qué dato falla. Vuelve a intentarlo.
- «Demasiados intentos. Espera dos minutos y vuelve a probar»: tras cinco fallos seguidos, el acceso se bloquea dos minutos.
- «Tu cuenta está desactivada. Habla con un administrador.»

### 4.2. Consultar y mantener la ficha de un cliente
**Quién puede realizarla:** responsable, sobre los clientes de su cartera.

**Pasos:**
1. Abre el cliente desde «Clientes», desde el buscador o desde una tarea de Hoy.
2. En la cabecera tienes el nombre, el NIF, la ubicación, el estado y las etiquetas. Debajo, el pendiente de cobro, el número de facturas y la suscripción.
3. Usa las pestañas: Facturas, Datos fiscales, Contactos, Suscripción, Comentarios e Historial.
4. **Editar:** pulsa «Editar», cambia los datos comerciales o fiscales, el plazo de pago o las etiquetas, y pulsa «Guardar cambios».
5. **Contactos:** «Añadir contacto», «Editar», «Desactivar» o «Reactivar». Las facturas se envían a los contactos con rol «Facturación».
6. **Comentarios:** escribe una nota interna (puedes mencionar a alguien con `@nombre`), adjunta un archivo si hace falta y pulsa «Publicar comentario».

![Ficha del cliente](../prototipos/UI-04.png)

![Editar el cliente](../prototipos/UI-04-editar.png)

![Comentarios internos](../prototipos/UI-04-comentarios.png)

**Resultado esperado:** los cambios se guardan, y el valor anterior queda en el Historial y en la auditoría. Los comentarios nunca se envían al cliente.

**Si algo sale mal:**
- «No se puede desactivar el único contacto de facturación. Añade otro antes»: un cliente activo necesita al menos uno.
- «No se puede adjuntar este archivo»: solo se admiten PDF, imágenes, Word o Excel de hasta 5 MB.
- «No se pueden emitir facturas a este cliente»: falta la dirección fiscal. Complétala con «Editar».
- «Alta pendiente de validar»: un administrador tiene que validar el cliente con «Validar cliente» antes de poder facturarle.

### 4.3. Emitir una factura
**Quién puede realizarla:** responsable, sobre los clientes de su cartera.

**Antes de empezar:** el cliente debe estar activo y tener dirección fiscal.

**Pasos:**
1. En la ficha del cliente, pulsa «Nueva factura». También puedes hacerlo desde «Facturas».
2. **Cliente:** si no venías de una ficha, elige el cliente. Solo aparecen los clientes a los que se puede facturar.
3. **Conceptos:** añade líneas con «Añadir línea» (concepto, cantidad, precio e IVA) o con «Añadir cuota de suscripción». El total se calcula al momento en la vista previa, que indica «Sin número».
4. Pulsa «Revisar». Comprueba la vista previa y a quién se envía la factura.
5. Pulsa «Emitir y enviar». Si todavía no quieres emitirla, pulsa «Guardar borrador».

![Nueva factura](../prototipos/UI-08.png)

**Resultado esperado:** la factura queda Emitida, con su número y su vencimiento, y se envía al cliente. El borrador no consume número.

**Si la factura necesita aprobación.** Si el total supera el umbral configurado, el botón dice «Enviar a aprobación»:
1. Púlsalo. La factura queda Pendiente de aprobación y los administradores reciben un aviso.
2. Otro administrador la aprueba o la rechaza en «Aprobaciones» (apartado 4.12).
3. Si se aprueba, la factura queda Lista para emitir: ábrela y pulsa «Emitir». Si se rechaza, recibes el motivo en tus avisos.

**Si algo sale mal:**
- «Sin contacto de facturación»: añade un contacto con rol «Facturación» en la ficha del cliente.
- Un cliente sin dirección fiscal o por validar no aparece en la lista: complétalo antes (apartado 4.2).

### 4.4. Gestionar un fallo de entrega
**Quién puede realizarla:** responsable, sobre las facturas de su cartera.

**Antes de empezar:** el correo de una factura ha rebotado para algún destinatario. La aplicación abre una incidencia, pausa los recordatorios de esa factura y la pone en Hoy.

**Pasos:**
1. En Hoy, pulsa la tarea «Fallo de entrega» o abre la factura.
2. En el detalle verás los avisos «Recordatorios pausados» y «Fallo de entrega», con el enlace «Abrir incidencia».
3. En la tabla «Envíos» localiza el destinatario cuyo resultado es «Rebotado».
4. Si el correo estaba mal, corrígelo en la ficha del cliente (Contactos › «Editar»).
5. En «Reenviar el mismo PDF a», elige un contacto de facturación y pulsa «Reenviar».

![Detalle de factura](../prototipos/UI-10.png)

**Resultado esperado:** se envía el mismo PDF, con el mismo número, y en Envíos aparece una fila nueva de tipo «Reintento». La entrega pasa a «Entregada», la incidencia se resuelve y los recordatorios se reanudan. La factura nunca se duplica.

**Si algo sale mal:**
- «Esta factura no se ha podido notificar»: el cliente no tiene ningún contacto de facturación válido. Añade uno en su ficha.
- Puedes descargar el PDF en cualquier momento con «PDF».

### 4.5. Asignar un cobro retenido
**Quién puede realizarla:** responsable, sobre los cobros de su cartera.

**Antes de empezar:** ha llegado un cobro que la aplicación no ha podido asociar sola, por ejemplo porque dos facturas encajan con el importe o porque falta la referencia. Los cobros que coinciden sin dudas con una factura se concilian solos y no necesitan nada.

**Pasos:**
1. En Hoy, pulsa la tarea del cobro sin asignar, o entra en «Cobros» y elige un cobro «Retenido».
2. Lee el motivo en «Por qué está retenido».
3. En «¿A qué factura corresponde?», elige la factura. Cada una indica si el importe es exacto, cuánto falta o si se ha pagado de más.
4. Pulsa «Asignar cobro».

![Cobros y conciliación](../prototipos/UI-11.png)

**Resultado esperado:** el cobro queda asignado y se registra quién lo hizo. Si el importe es exacto, la factura pasa a Pagada.

**Si algo sale mal:**
- Pago parcial: la factura no pasa a Pagada y se abre una incidencia por la diferencia.
- Pago de más: se abre una incidencia para decidir si el exceso se devuelve o queda a cuenta.

### 4.6. Dar de baja o anonimizar a un cliente
**Quién puede realizarla:** la baja, el responsable del cliente; la anonimización, solo un administrador.

**Antes de empezar:** son dos trámites distintos. La **baja** detiene la facturación futura, pero las facturas pendientes se siguen cobrando. La **anonimización** atiende una solicitud de supresión de datos personales y no cambia ninguna factura.

**Pasos para registrar la baja:**
1. En la ficha del cliente, pulsa el botón ⋯ y luego «Registrar baja».
2. Indica la fecha efectiva y el motivo.
3. Revisa «Qué pasará»: las facturas que siguen en cobro y su importe.
4. Pulsa «Confirmar baja».

![Registrar baja](../prototipos/UI-07.png)

**Pasos para anonimizar (administradores):**
1. En la ficha del cliente, pulsa el botón ⋯ y luego «Anonimizar datos personales».
2. Revisa qué se anonimiza (el nombre, el email y el teléfono de los contactos) y qué se conserva (facturas, PDF, importes, datos fiscales y auditoría).
3. Escribe la referencia de la solicitud documentada.
4. Marca «Entiendo que la anonimización es irreversible» y pulsa «Anonimizar».

![Anonimizar datos personales](../prototipos/UI-07-anonimizar.png)

**Resultado esperado:** con la baja, el cliente pasa a «Baja solicitada» y su suscripción se cancela. Con la anonimización, los contactos quedan anonimizados y la operación queda en la auditoría.

**Si algo sale mal:**
- Si el cliente debe dinero, la baja no lo perdona: las facturas siguen en cobro.
- Sin la solicitud documentada o sin marcar la casilla, el botón «Anonimizar» no se activa.
- Si quedan facturas sin cobrar, se avisa de que el cobro seguirá con los datos mínimos necesarios.

#### Operaciones del responsable

### 4.7. Buscar y dar de alta un cliente
**Quién puede realizarla:** responsable.

**Pasos:**
1. En «Clientes», filtra por nombre o NIF, país, provincia, sector, estado o responsable, o usa Todos, Favoritos, Recientes y Con deuda. Con «Vistas» › «Guardar estos filtros como vista» puedes guardar una búsqueda que repites a menudo, y con «Exportar» la descargas.
2. Si el cliente no existe, pulsa «Nuevo cliente».
3. Rellena el nombre o la razón social, el NIF, el país, la provincia, el sector, la dirección fiscal y el email de facturación.
4. Pulsa «Crear cliente».

![Clientes](../prototipos/UI-03.png)

![Nuevo cliente](../prototipos/UI-05.png)

**Resultado esperado:** el cliente se crea «Por validar» y asignado a ti, y se abre su ficha.

**Si algo sale mal:**
- «Ya existe un cliente con este NIF»: el aviso enlaza con la ficha existente y «Crear cliente» se desactiva. Si son la misma empresa, un administrador puede fusionarlas (apartado 4.14).
- «Ningún cliente cumple estos filtros»: quita algún filtro.
- Sin dirección fiscal, el cliente se guarda, pero no se le puede facturar hasta completarla.

### 4.8. Configurar, pausar o reanudar la suscripción
**Quién puede realizarla:** responsable, sobre los clientes de su cartera.

**Antes de empezar:** el cliente debe tener dirección fiscal y un contacto de facturación.

**Pasos:**
1. En la ficha del cliente, abre la pestaña «Suscripción».
2. Indica el plan, la cuota mensual (se sugiere la del tramo del cliente) y la fecha de inicio. La primera cuota prorrateada se calcula al momento, con la fórmula a la vista.
3. Pulsa «Confirmar suscripción».
4. Para pausarla, indica el motivo y la fecha prevista de reanudación y pulsa «Pausar». Para reanudarla, pulsa «Reanudar».

![Suscripción](../prototipos/UI-06.png)

**Resultado esperado:** la suscripción queda activa. Durante una pausa no se generan mensualidades, y las facturas ya emitidas siguen su cobro.

**Si algo sale mal:**
- «No se puede activar la suscripción»: falta la dirección fiscal o un contacto de facturación.
- Un descuento de más del 20 % sobre la tarifa queda pendiente de aprobación.

### 4.9. Registrar un presupuesto y convertirlo en factura
**Quién puede realizarla:** responsable.

**Pasos:**
1. En «Presupuestos», pulsa «Nuevo presupuesto», elige el cliente, escribe el concepto y el importe sin IVA, y pulsa «Guardar».
2. Cuando el cliente responda, pulsa «Registrar aceptación» o «Registrar rechazo» e indica la evidencia (el documento o el correo de respuesta).
3. Si lo ha aceptado, pulsa «Convertir en factura puntual» y sigue el apartado 4.3.

![Presupuestos](../prototipos/UI-19.png)

**Resultado esperado:** se crea un borrador de factura con las líneas del presupuesto. Desde el presupuesto, «Ver factura» lleva a ese borrador.

**Si algo sale mal:** solo un presupuesto aceptado se convierte en factura.

### 4.10. Gestionar una incidencia o pausar los recordatorios de una factura
**Quién puede realizarla:** responsable. Para pausar recordatorios hace falta permiso.

**Pasos:**
1. En «Incidencias», abre una incidencia o pulsa «Nueva incidencia». Elige el cliente, el tipo y la prioridad, escribe la descripción y pulsa «Abrir incidencia».
2. Haz avanzar la incidencia con «Marcar en revisión», «Marcar resuelta» y «Cerrar». Para resolverla, escribe qué se ha hecho.
3. Para pausar los recordatorios de una factura, abre su detalle y pulsa «Más acciones» › «Pausar recordatorios». Elige «En disputa» o «Seguimiento pausado», escribe el motivo, indica la fecha de revisión y pulsa «Pausar». Para volver a activarlos, pulsa «Reanudar recordatorios».

![Incidencias](../prototipos/UI-12.png)

**Resultado esperado:** la incidencia queda resuelta y luego cerrada. Mientras los recordatorios están pausados, la factura conserva su saldo pendiente.

**Si algo sale mal:**
- Sin escribir qué se ha hecho, la incidencia no se puede resolver.
- «Pausar recordatorios (sin permiso)»: pide el permiso a un administrador.

### 4.11. Exportar un informe
**Quién puede realizarla:** responsable.

**Pasos:**
1. En «Informes», elige «Facturas pendientes de cobro» o «Clientes» y pulsa «Generar CSV».
2. La exportación aparece en «Mis exportaciones».

![Informes](../prototipos/UI-21.png)

**Resultado esperado:** se descarga el CSV, que solo contiene datos de tu cartera, y la exportación queda registrada.

#### Operaciones del administrador

### 4.12. Aprobar o rechazar una solicitud
**Quién puede realizarla:** administrador. Quien pidió la solicitud puede seguirla en «Mis solicitudes».

**Pasos:**
1. En «Aprobaciones», pestaña «Pendientes de resolver», revisa el tipo, el motivo y el importe.
2. Pulsa «Aprobar», o pulsa «Rechazar», escribe el motivo y confirma.

![Aprobaciones](../prototipos/UI-09.png)

**Resultado esperado:** la operación continúa (o se devuelve) y quien la pidió recibe un aviso. La decisión queda auditada.

**Si algo sale mal:**
- «La pediste tú: otro administrador tiene que resolverla.»
- «Otra persona ya la ha resuelto»: no se hace nada más.
- Quien la pidió puede cancelarla en «Mis solicitudes» mientras siga pendiente.

### 4.13. Gestionar usuarios y asignar clientes
**Quién puede realizarla:** administrador.

**Pasos:**
1. En «Usuarios», escribe el correo corporativo, elige el rol y pulsa «Crear y enviar enlace».
2. Para cambiar el rol de alguien, elígelo en su fila.
3. Para dar de baja a alguien, pulsa «Desactivar», elige a quién se reasignan sus clientes y mantén pulsado el botón para confirmar.
4. Para asignar clientes, en «Clientes» selecciónalos y elige «Cambiar responsable» o «Delegar temporalmente» (indica la persona y la fecha de fin).

![Usuarios](../prototipos/UI-13.png)

**Resultado esperado:** la persona recibe un enlace para elegir su contraseña. Un usuario desactivado ya no puede entrar, pero su historial se conserva. Una delegación termina sola en la fecha indicada.

**Si algo sale mal:**
- «Solo se admiten cuentas @turbineh.com.» o «Ese correo ya está registrado.»

### 4.14. Fusionar o reactivar una ficha duplicada
**Quién puede realizarla:** administrador.

**Pasos:**
1. En la ficha del cliente que quieres conservar, abre la pestaña «Duplicados».
2. En «Ficha que se absorbe», elige la otra ficha y pulsa «Confirmar fusión».
3. Si la ficha está inactiva, puedes pulsar «Reactivar esta ficha».

![Duplicados](../prototipos/UI-14.png)

**Resultado esperado:** queda una sola ficha, con las facturas, los contactos y el historial de las dos. Las facturas emitidas no cambian.

### 4.15. Rectificar, anular o declarar incobrable una factura
**Quién puede realizarla:** administrador.

**Antes de empezar:** la factura está emitida o vencida y su periodo no está cerrado.

**Pasos:**
1. En el detalle de la factura, pulsa «Más acciones».
2. Elige «Rectificar», «Anular» o «Declarar incobrable» (esta última, solo con facturas vencidas).
3. Escribe el motivo y, si rectificas, el nuevo total correcto. Pulsa «Solicitar autorización».

![Más acciones de una factura](../prototipos/UI-17.png)

**Resultado esperado:** la solicitud pasa a «Aprobaciones» y la resuelve otro administrador. La factura original nunca se modifica.

**Si algo sale mal:**
- «El periodo está cerrado: solo el superadministrador puede reabrirlo.»
- «Ya hay una solicitud pendiente.»

### 4.16. Mantener tramos, tarifas, catálogo y la revisión anual
**Quién puede realizarla:** la tabla de tramos, el superadministrador; la revisión anual y el catálogo, el administrador.

**Pasos:**
1. En «Tramos y tarifas», edita los límites y la cuota de cada tramo y pulsa «Guardar tabla». Los cambios se aplican a partir del mes siguiente.
2. En la revisión anual, pulsa «Revisar» en un cliente, introduce la facturación anual verificada y su fuente, y pulsa «Aprobar actualización» o «Rechazar».
3. En «Catálogo», añade conceptos con su precio e IVA y categorías, y actívalos o desactívalos.

![Tramos y tarifas](../prototipos/UI-16.png)

![Catálogo](../prototipos/UI-18.png)

**Resultado esperado:** los cambios solo afectan a operaciones futuras; las facturas emitidas no cambian.

**Si algo sale mal:** un ajuste que se sale de la tarifa pasa a aprobación.

### 4.17. Dashboard, paquete para la gestoría, periodos e importaciones
**Quién puede realizarla:** administrador. La reapertura de un periodo la autoriza el superadministrador.

**Pasos:**
1. En «Dashboard», filtra por responsable o sector. Pulsa una cifra o un trabajador para ver el detalle, edita los objetivos mensuales en «Objetivos mensuales» y descarga los datos con «Exportar CSV».
2. En «Informes», en «Paquete para la gestoría», elige el periodo y pulsa «Generar paquete».
3. En «Periodos», pulsa «Cerrar». Para corregir un periodo cerrado, pulsa «Solicitar reapertura», escribe el motivo y pulsa «Enviar».
4. En «Importaciones», sube un CSV con las columnas `nombre;nif`, revisa el resultado de cada fila y pulsa «Importar solo las válidas».

![Dashboard](../prototipos/UI-20.png)

![Periodos](../prototipos/UI-22.png)

![Importaciones](../prototipos/UI-15.png)

**Resultado esperado:** el paquete queda guardado con su versión; un periodo cerrado no admite facturas, rectificativas ni cobros con fecha en él; los clientes importados entran «Por validar».

**Si algo sale mal:**
- «No se puede cerrar»: hay facturas en curso en ese periodo.
- Un periodo sin facturas no genera paquete.
- «No se puede leer el fichero: necesita las columnas «nombre» y «nif»». Las filas con «Falta el nombre», «NIF no válido» o «Duplicado» no se importan.

### 4.18. Configurar parámetros, alertas, calendario y plantillas
**Quién puede realizarla:** los parámetros y los datos del emisor, el superadministrador; las alertas, el calendario y las plantillas, el administrador.

**Pasos:**
1. En «Configuración», pestaña «Parámetros y emisor», cambia el plazo de pago, el umbral de aprobación, el calendario de recordatorios o los datos del emisor, y pulsa «Revisar y confirmar».
2. En la pestaña «Alertas», activa o ajusta las reglas. En «Calendario laboral», añade o quita festivos.
3. En «Plantillas», edita el asunto y el texto, pulsa «Enviar prueba a mi correo» y, si todo está bien, «Activar».

![Configuración](../prototipos/UI-23.png)

![Plantillas](../prototipos/UI-24.png)

**Resultado esperado:** los cambios se aplican a partir de ese momento y quedan auditados. Los envíos que caen en festivo pasan al siguiente día laborable. Cada vez que activas una plantilla se crea una versión nueva, y en «Versiones» puedes «Restaurar» una anterior.

**Si algo sale mal:** un valor no válido se rechaza con el motivo, por ejemplo «El plazo de pago debe estar entre 1 y 120 días».

#### Operaciones del superadministrador

### 4.19. Consultar la auditoría y supervisar el sistema
**Quién puede realizarla:** superadministrador.

**Pasos:**
1. En «Auditoría», busca por acción, entidad o motivo, y filtra por usuario o por «Sistema». Cada registro muestra el valor de antes y el de después.
2. En «Salud y copias», revisa la cola de envíos, los conectores y las ejecuciones automáticas.
3. Para restaurar una copia, pulsa «Restaurar» y elige el entorno: «Restaurar en pruebas», o mantén pulsado el botón para restaurar en producción.

![Auditoría](../prototipos/UI-25.png)

![Salud y copias](../prototipos/UI-26.png)

**Resultado esperado:** la auditoría solo se consulta: nadie puede modificarla. Cada restauración queda en la auditoría.

**Si algo sale mal:** «La copia no supera la verificación de integridad: no se ha tocado nada. Elige otra copia.»

## 5. Problemas frecuentes y ayuda
| Problema | Qué puede hacer el usuario |
|---|---|
| «Nueva factura» está desactivado. | Al cliente le falta la dirección fiscal o no está activo. Complétala con «Editar» o pide a un administrador que lo valide. |
| La factura no se emite, sino que pasa a aprobación. | Es lo previsto si supera el umbral. Cuando la aprueben, ábrela y pulsa «Emitir». |
| El correo de una factura ha rebotado. | Corrige el contacto en la ficha y, en el detalle de la factura, usa «Reenviar el mismo PDF a». |
| Un cobro aparece retenido. | Ábrelo desde Hoy o desde «Cobros», elige la factura y pulsa «Asignar cobro». |
| No encuentro un cliente. | Solo ves tu cartera y los clientes que te han delegado. Pide a un administrador que te lo asigne. |
| No puedo desactivar un contacto. | Es el único contacto de facturación de un cliente activo. Añade otro antes. |
| No puedo activar una suscripción. | Falta la dirección fiscal o un contacto de facturación. |
| No puedo convertir un presupuesto. | Registra antes la aceptación del cliente. |
| No veo el grupo «Administración» del menú. | Solo lo ven los administradores; Auditoría y Salud y copias, solo el superadministrador. |
| He olvidado la contraseña. | Usa «He olvidado la contraseña» en la pantalla de inicio de sesión. |

## 6. Cobertura (anexo técnico breve)
| Apartado del manual | Caso de uso | Pantallas |
|---|---|---|
| 2. Primer acceso | CU-02, CU-03 (enlace inicial) | UI-01 |
| 3. Visión general | CU-38, CU-39 | UI-02 |
| 4.1 | CU-01 | UI-01 |
| 4.2 | CU-12, CU-08, CU-09, CU-13 | UI-04 |
| 4.3 | CU-20, CU-21, CU-22, CU-26 | UI-04, UI-08, UI-10 |
| 4.4 | CU-23, CU-24, CU-29 | UI-02, UI-10 |
| 4.5 | CU-35, CU-36 | UI-02, UI-11 |
| 4.6 | CU-17, CU-54 | UI-04, UI-07 |
| 4.7 | CU-11, CU-05, CU-06 | UI-03, UI-05 |
| 4.8 | CU-14, CU-15, CU-16 | UI-04, UI-06 |
| 4.9 | CU-31 | UI-19, UI-08 |
| 4.10 | CU-40, CU-34 | UI-12, UI-17 |
| 4.11 | CU-43 | UI-21 |
| 4.12 | CU-26, CU-27 | UI-09 |
| 4.13 | CU-03, CU-04 | UI-13, UI-03 |
| 4.14 | CU-07 | UI-14 |
| 4.15 | CU-28, CU-37 | UI-10, UI-17, UI-09 |
| 4.16 | CU-18, CU-19, CU-30 | UI-16, UI-18 |
| 4.17 | CU-41, CU-42, CU-45, CU-44, CU-10, CU-32 | UI-20, UI-21, UI-22, UI-15 |
| 4.18 | CU-46, CU-47, CU-48 | UI-23, UI-24 |
| 4.19 | CU-49, CU-50, CU-51 | UI-25, UI-26 |

Notas:
- CU-25, CU-33, CU-52 y CU-53 no aparecen porque no los usa nadie directamente: los lanza la propia aplicación o un sistema externo. Su efecto se ve en Hoy y en el detalle de la factura.
