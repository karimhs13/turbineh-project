# Requisitos 
Sistema de facturacion, gestion de facturas y cobro multiplataforma

## Requisitos de negocio 
-Aplicacion interna de gestion y validacion de cobros y facturas.
-Notificacion de estados y gestion en tiempo real de facturacion.
  -Incluir contacto del soporte (email y telefono de la empresa + Direccion fiscal)
  -Notificacion debe ser por correo al cliente (y al lector asociado ??), 5 dias antes del limite de pago, a partir de aqui cada 2 dias como recordatorio
la facturacion es siempre a principios de mes 


-gestion lo mas rapida posible. **
-permitir una futura conexion con una pasarela de pago propia de la empresa(Stripe)



## Requisitos de usuario 
-Disponer de los siguientes roles dentro de la Aplicacion divididos y ordenados por prioridad
 superadmim = es el unico que tiene acceso a configuracion interna de la aplicacion         
 admin = tiene acceso a la vista de todos las facturas de la web y gestion de acceso de los lectores y puede cambiar el plazo de pago 
 lector = tiene acceso a las facturas unicamente que haya realizado el propio lector o informacion asignada por un admin (puede leer y descargar)
-usuario debe tener un correro con dominio de la empresa(@turbineh.com)
-La informacion del cliente debe recopilarse en el momento de hacer la factura

## Requisitos del sistema 

### Requisitos Funcionales 
- FR1. xxxxx 
- FR2. xxxxx 
- FR2.1. xxxxx 
- FR2.2. xxxxx 
- ... 

### Requisitos No-Funcionales 
- NFR1. xxxxx 
- NFR2. xxxxx 
- NFR3. xxxxx 
- ...

-Guardar y modificar la informacion de la factura(una factura mensual ya entregada no se puede modificar)



A ordenar: 
  Suscripcion mensual dependiendo de la facturacion del negocio()
  en el momento que se haga la factura hay que recopilar todos los datos del cliente
  la factura puede modificarse dentro del trimestre, una vez acabado el trimestre, es decir la declaracion de impuestos no puede modificarse.
  aplicacion independiente de la interfaz de turbineh
