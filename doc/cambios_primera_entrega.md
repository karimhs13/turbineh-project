# Qué hemos corregido a partir de la primera entrega

*Borrador para la memoria del equipo. Está redactado para usarlo después de aplicar el prompt y comprobar los diagramas. En la carpeta revisada, estos cambios siguen pendientes.*

**La baja de un cliente y sus facturas.** Hemos aclarado qué pasa cuando una empresa deja de trabajar con nosotros. La baja detiene las nuevas mensualidades y las facturas pendientes siguen su curso. Si además recibimos una solicitud documentada de supresión, el administrador revisa qué datos personales de la ficha se pueden anonimizar. Las facturas ya emitidas conservan sus datos de emisión, su importe y su PDF original. También queda constancia de la operación. Si una persona representa a dos empresas, revisamos qué vínculo está afectado antes de cambiar su ficha.

**Qué hacemos cuando rebota un correo.** Antes, el dibujo decía «correo / SMS» y quedaba la duda de cuándo se usaba el segundo canal. Ahora mostramos que, cuando el correo falla, el sistema registra el rebote y puede enviar un aviso por WhatsApp si el contacto tiene un número válido y ha dado su consentimiento. En la práctica usamos un servicio simulado. Guardamos qué ocurrió con cada intento: recibir el aviso de WhatsApp y recibir el PDF son dos hechos distintos.

**Cómo se entera el equipo de un cobro dudoso.** En el dibujo anterior se encontraba una factura y se marcaba como pagada. Hemos añadido el caso que nos preguntó Alejandro: si un ingreso encaja con varias facturas, queda pendiente de conciliación y aparece una alerta interna desde la que se puede abrir el movimiento. Así, quien lo revisa sabe qué tiene que comprobar y las facturas conservan su estado hasta que se resuelva la duda.

**Qué pasa si una empresa tiene dos contactos de facturación.** Hemos hecho explícito el papel de cada contacto dentro de cada empresa y el resultado del envío a cada destinatario. Por ejemplo, si Ana recibe el PDF y el correo de Luis rebota, se conservan los dos resultados. Se puede gestionar el fallo de Luis sin volver a enviarle a Ana un documento que ya recibió.

Para la reunión quedan dos decisiones de negocio: quién se hace cargo de un cobro cuando hay candidatos de distintas carteras y cuándo se considera entregada la factura si solo la recibe una parte de los destinatarios. El feedback pide aclararlas y todavía no fija una respuesta.
