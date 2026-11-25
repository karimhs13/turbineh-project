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
- FR1. Iniciar y cerrar sesión, solo con correo @turbineh.com.

- FR2. Roles:
  - FR2.1. Superadmin: único con acceso a la configuración interna.
  - FR2.2. Admin: ve todas las facturas, gestiona el acceso de los lectores y cambia el plazo de pago.
  - FR2.3. Lector: consulta y descarga solo sus facturas o las que le asigne un admin.

- FR3: Dlientes:
  - Recoger y guardar datos del cliente (nombre empresa, NIF email)
  - Reusar datos de clientes que ya haya.

- FR4. Facturas:
  - FR4.1. Crear una factura puntual con cliente, concepto e importe.
  - FR4.2. Generar facturas mensuales recurrentes automáticamente a principios de mes.
  - FR4.3. Numeración correlativa y cálculo automático de IVA y total.
  - FR4.4. Incluir en la factura los datos fiscales y el contacto de soporte (email, teléfono y dirección fiscal).
  - FR4.5. Generar el PDF y enviarlo por correo.
  - FR4.6. Descargar facturas en PDF.

- FR5. Poder modificar facturas y editarlas mientras que no se hayan mandao ya.

- FR6. Estados y cobros:
  - FR6.1. Estados: emitida, pendiente, cobrada e impagada, actualizados en tiempo real.
  - FR6.2. Marcar una factura como cobrada.
  - FR6.3. Apartado de impagos.

- FR7. Notificaciones:
  - FR7.1. Aviso por correo al cliente (y al lector asociado, si se confirma) 5 días antes del límite de pago y luego cada 2 días hasta que se cobre.
  - FR7.2. Confirmación al cliente cuando se cobra.
  - FR7.3. Incluir el contacto de soporte en los avisos.

- FR8. Planes:
  - FR8.1. Asignar la suscripción mensual según el tramo de facturación del cliente.
  - FR8.2. Revisión anual del plan.

  - FR9. Filtrar facturas por fecha.


### Requisitos No-Funcionales 
- NFR1.facturar en menos de un minuto y con pocos clics.

- NFR2. Web responsive

- NFR4. que la factura cumpla con la normativa 

- NFR5. Integridad: las facturas NO se tcaon.

- NFR7. Extensibilidad: preparada para conectar Stripe en el futuro, sin implementarlo ahora.

- NFR8. Identidad visual: coherente con la paleta de Turbineh 

- NFR9. Independencia: funciona como aplicación separada de la interfaz de Turbineh.

- NFR10. Fiabilidad: los avisos no se duplican ni se pierden.

- Guardar y modificar la informacion de la factura(una factura mensual ya entregada no se puede modificar)


A ordenar: 
  Suscripcion mensual dependiendo de la facturacion del negocio()
  en el momento que se haga la factura hay que recopilar todos los datos del cliente
  la factura puede modificarse dentro del trimestre, una vez acabado el trimestre, es decir la declaracion de impuestos no puede modificarse.
  aplicacion independiente de la interfaz de turbineh



  Nota: una cosa que no hicimos en la clase anterior y creo que es importante: Definir los roles de cada uno del grupo y Scrum Master.
