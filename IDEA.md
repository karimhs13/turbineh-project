# IDEA — InvoiceH (Aplicación Web)

## 1. Resumen ejecutivo

**InvoiceH** es una aplicación web diseñada como proyecto universitario para implementar de forma demostrable y completa el sistema de facturación y gestión de cobros del caso de estudio **TurbineH**.

La idea central es sustituir una operativa administrativa manual, propensa a errores y dispersa por una **plataforma web unificada** que automatice el ciclo completo de facturación —desde el alta de una empresa cliente y su suscripción hasta la emisión de facturas en PDF, el envío de recordatorios de pago y la conciliación de cobros—, todo ello trabajando con **datos sintéticos** e **integraciones externas simuladas** para poder probar y demostrar cualquier escenario de negocio sin costes ni dependencias comerciales reales.

---

## 2. El problema que resuelve

En una empresa de servicios con clientes recurrentes y encargos puntuales como TurbineH, llevar la facturación de forma manual genera cuatro puntos de dolor claros:

- **Trabajo repetitivo cada mes:** emitir una a una las facturas de suscripción al inicio de mes y calcular a mano los importes proporcionales cuando un cliente entra a mitad de mes.
- **Errores difíciles de corregir:** saltos en la numeración de facturas, facturas editadas tras haberse enviado o cambios en la ficha del cliente que alteran el histórico contable.
- **Ceguera sobre los cobros:** no saber de un vistazo qué está cobrado, pendiente o vencido, ni detectar a tiempo pagos parciales, sobrepagos o transferencias ambiguas.
- **Seguimiento manual y desordenado:** perseguir impagos con correos sueltos sin un criterio claro de plazos, días laborables o pausas cuando un cliente abre una reclamación.

---

## 3. Propuesta de valor y visión del producto

InvoiceH convierte la facturación y el recobro en un proceso **predecible, trazable y sin fricción**:

- **Operación en piloto automático controlado:** el sistema emite las mensualidades de forma ordenada, programa los avisos de cobro respetando festivos y concilia automáticamente los pagos inequívocos.
- **Excepciones aisladas, nunca bloqueantes:** si un cliente tiene datos incompletos, un correo rebota o un pago no cuadra exactamente, el resto del sistema sigue funcionando con normalidad y el caso concreto pasa a una bandeja de revisión para resolverse en pocos clics.
- **Transparencia total:** ninguna acción automática es una «caja negra». Cada cambio de estado, cálculo de prorrateo, aviso enviado o conciliación deja un motivo claro y una huella consultable.
- **Demostrabilidad académica:** toda la experiencia está pensada para poder recorrer en vivo tanto el «camino feliz» como los casos límite reales (altas a fin de mes, rebotes de correo con aviso alternativo, cobros ambiguos, cierres de periodo o anonimización por privacidad) usando datos inventados y conectores simulados.

---

## 4. Para quién está pensada

La experiencia web se articula alrededor de tres perfiles internos con autoridad creciente, más dos destinatarios externos que se benefician del sistema sin necesidad de acceder a la plataforma:

- **Personal operativo (Lector):** gestiona su cartera asignada en el día a día. Busca una interfaz ágil para dar de alta clientes, guardar borradores sin perder trabajo, emitir presupuestos o facturas puntuales y atender incidencias de sus cuentas.
- **Administrador:** supervisa la salud global de la facturación y los cobros. Aprueba excepciones sensibles (descuentos relevantes, ajustes de tarifa, rectificativas o deudas incobrables), resuelve cobros ambiguos entre carteras, gestiona el equipo operativo y cierra periodos contables.
- **Superadministrador:** gobierna la configuración global de la plataforma (datos fiscales del emisor, tramos tarifarios, calendario laboral, copias de seguridad y reaperturas excepcionales de periodos cerrados).
- **Cliente de TurbineH *(externo)*:** recibe facturas en PDF claras e inmutables y recordatorios oportunos y respetuosos en su idioma y canal autorizado.
- **Gestoría *(externa)*:** recibe paquetes periódicos cerrados y ordenados con la información contable lista para su trabajo, sin necesidad de tener cuenta dentro de la aplicación.

---

## 5. Pilares de la experiencia web

Sin entrar todavía en arquitectura ni en desglose de pantallas técnicas, el producto se apoya en siete grandes espacios de valor:

1. **Mesa de trabajo diaria:** punto de entrada orientado a la acción que concentra vencimientos próximos, impagos, fallos de entrega, aprobaciones pendientes, revisiones de tarifa y cobros por conciliar, permitiendo resolver cada tarea con el mínimo de pasos.
2. **Gestión viva de clientes y suscripciones:** ficha comercial con contactos múltiples, etiquetas operativas, planes, altas con prorrateo previsualizable, activaciones futuras, pausas temporales, bajas que respetan la deuda previa y revisiones anuales de tramo.
3. **Ciclo de facturación confiable:** creación de presupuestos convertibles a factura, emisión recurrente y puntual con vista previa previa a la confirmación, numeración correlativa limpia, generación de PDFs históricos inmutables y emisión controlada de facturas rectificativas.
4. **Cobros y conciliación sin conjeturas:** entrada de eventos de cobro simulados que se concilian automáticamente cuando la coincidencia es exacta, y se retienen para revisión manual cuando hay pagos parciales, sobrepagos o referencias ambiguas.
5. **Comunicaciones inteligentes y respetuosas:** envío de facturas y recordatorios con plantillas parametrizables, respeto estricto al calendario laboral, pausa automática o manual ante incidencias y contingencia controlada por canal alternativo simulado (WhatsApp) cuando existe consentimiento.
6. **Visibilidad financiera y cierre:** panel ejecutivo con cifras agregadas de facturado, cobrado y pendiente, seguimiento de objetivos, navegación directa desde cualquier indicador hasta el listado de registros que lo componen, exportación de informes y cierre administrativo de periodos.
7. **Confianza, control y observabilidad:** auditoría inmutable de acciones sensibles, registro claro de tareas automáticas y de entregas, delegaciones temporales de cartera entre compañeros y panel de salud del sistema.

---

## 6. Principios de diseño del producto

- **Lógica determinista y explicable:** todos los importes, prorrateos, vencimientos y alertas responden a reglas claras y verificables, sin opacidad ni modelos predictivos.
- **Cero fricción en lo cotidiano:** autoguardado de borradores, búsqueda global rápida, vistas filtrables reutilizables, deshacer en acciones reversibles y confirmación explícita solo ante acciones con impacto legal irreversible.
- **Separación entre lo vivo y lo inmutable:** la ficha comercial del cliente evoluciona con el tiempo, pero una factura emitida (sus importes, divisa, categoría, datos fiscales y PDF) permanece congelada como fotografía legal de ese instante.
- **Privacidad y seguridad por diseño:** cada usuario ve únicamente lo que le corresponde por rol y cartera; el derecho de supresión se atiende anonimizando datos personales sin destruir jamás la contabilidad ni la auditoría.
- **Entorno autocontenido y seguro:** al ser un proyecto académico, toda la aplicación funciona con empresas y clientes ficticios y simula pasarelas de pago y canales de envío, manteniendo el diseño preparado conceptualmente para integrarse con servicios reales en el futuro.

---

## 7. Qué NO es InvoiceH

Para mantener el foco del proyecto claro y evitar desviaciones en fases posteriores, InvoiceH **no** pretende ser:

- **Un CRM comercial:** no gestiona clientes potenciales, embudos de venta ni seguimiento de llamadas comerciales; solo trabaja con clientes que contratan servicios.
- **Un programa de contabilidad general (ERP):** organiza la facturación y prepara paquetes para la gestoría externa, pero no sustituye a la contabilidad completa.
- **Un motor fiscal internacional automático:** permite registrar clientes y divisas de distintos países, pero no deduce normativas tributarias extranjeras de forma automática.
- **Una aplicación basada en Inteligencia Artificial:** no utiliza modelos predictivos ni probabilísticos para calcular dinero, fechas o previsiones.
- **Un producto comercial conectado a bancos o mensajería real:** no procesa dinero real ni contrata APIs de pago, correo o WhatsApp de producción; esas piezas externas se simulan para validar y demostrar el sistema.

---

## 8. Señales de éxito de la idea

Sabremos que esta idea está bien plasmada cuando la aplicación web final permita:

- Recorrer de principio a fin el ciclo de vida de un cliente ficticio (alta, suscripción con prorrateo, emisión de factura PDF, envío, recordatorio, cobro y conciliación) de forma fluida y comprensible en una demostración.
- Mostrar de manera evidente la diferencia de experiencia y permisos entre `Lector`, `Administrador` y `Superadministrador`.
- Demostrar con claridad cómo el sistema gestiona los casos incómodos del mundo real (pagos parciales, cobros ambiguos, rebotes de envío, periodos cerrados, rectificativas y anonimización) sin romperse ni perder trazabilidad.
- Servir como base limpia y sin ambigüedades para definir a continuación **`ARCHITECTURE.md`** y **`SLICES.md`**.
