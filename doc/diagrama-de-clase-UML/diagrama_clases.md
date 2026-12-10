# Diagrama UML de clases

El modelo conserva los siete módulos del UML refinado. La revisión incorpora los cambios necesarios para que el [UML unificado](InvoiceH_Diagrama_Clases_Unificado.puml), el [E‑R](../DIAGRAMAS-ER-SEC-ARQ-entrega2/ENTIDAD-RELACION/modelo_datos.md) y las [secuencias](../DIAGRAMAS-ER-SEC-ARQ-entrega2/SECUENCIA/diagramas_secuencia.md) expliquen los mismos flujos. El unificado muestra las relaciones entre módulos; las vistas por módulo permiten leer las clases y sus operaciones con más espacio.

| Escenario | Clases y relaciones | Por qué se modeló así |
|---|---|---|
| Cartera y contactos (CU-04, CU-09) | `AsignacionCliente` vincula al responsable principal con el cliente. `ClienteContacto` conecta una empresa con una `PersonaContacto`. | La delegación temporal no sustituye la asignación principal. Si una persona representa a dos empresas, puede tener un rol y un consentimiento distintos en cada una. |
| Baja y supresión (CU-17, CU-54) | `Suscripcion.fechaBajaEfectiva`, `SolicitudAnonimizacion` y `RegistroAuditoria`. | La fecha efectiva detiene nuevas mensualidades y el recobro anterior continúa. La supresión es una solicitud independiente, con confirmación, alcance y registro de la actuación. |
| Emisión y aprobación (CU-22, CU-25, CU-26 y CU-27) | `Factura`, `SerieNumeracion`, `Suscripcion` y `SolicitudAprobacion`, que identifica la operación pendiente. | La factura recibe número al emitirse. Distinguir el mes facturado de la fecha de emisión permite detectar qué mensualidad ya se emitió al recuperar un lote interrumpido. |
| Envío y reintentos (CU-23, CU-24, CU-33) | Cada `RegistroEnvio` conserva sus `IntentoEnvio`. `Factura` distingue el estado de entrega del ciclo de facturación y cobro. | Si Ana recibe el PDF y el correo de Luis rebota, se puede reintentar a Luis conservando el resultado de Ana. El aviso simulado de WhatsApp tiene su propio resultado. |
| Cobro dudoso e incidencias (CU-35, CU-36, CU-39 y CU-40) | `EventoCobro`, `ConciliacionPago`, `NotificacionInterna` e `IncidenciaFacturacion`. | La alerta puede llevar al movimiento retenido. Una incidencia siempre tiene cliente y puede existir antes de que haya factura. |

La separación de tablas intermedias y las restricciones de unicidad se detallan en el E‑R. El UML expresa las asociaciones y responsabilidades del dominio. Las secuencias resumen algunas llamadas con el nombre del módulo que las realiza.

Q-09 y Q-10 quedaron resueltas por decisión del equipo; los criterios acordados están en el [registro de cambios](../entrega2/cambios_entrega1.md).

## Servicios transversales y clases coordinadoras

**Los servicios transversales no se duplican por módulo.** Cada uno tiene un único dueño en el diagrama unificado y ningún otro módulo declara una versión propia:

| Servicio | Quién lo tiene | Cómo lo usan los demás módulos |
|---|---|---|
| Permisos | M1: `Usuario`, `Rol` (`tienePermiso`), `Sesion` y `DelegacionTemporal` | Ningún otro módulo tiene clases ni operaciones de permisos. Todos pasan por el control de acceso central de la arquitectura. |
| Auditoría | M1: `RegistroAuditoria` | Los demás módulos le avisan de sus acciones sensibles. No hay un registro de auditoría por módulo. |
| Notificación interna | M6: `NotificacionInterna` y `ReglaAlertaCorporativa` | M5 y M7 piden la alerta a M6 con enlace al cobro o a la incidencia. No crean notificaciones propias. |
| Envío al cliente | M7: `PlantillaNotificacion`, `RegistroEnvio` e `IntentoEnvio` | M4 y M5 piden el envío a M7. |

**Las clases coordinadoras no concentran la lógica.** Ninguna clase reúne reglas que pertenecen a otras, y el trabajo se reparte entre quien posee cada regla. Quien coordina entre varias clases es el módulo, que es el participante de las secuencias, y no una clase. La emisión de una factura reparte así su trabajo: `Factura` emite y calcula, `SerieNumeracion` da el número, `DatosFiscales` valida y `SolicitudAprobacion` impide la autoaprobación.

**Ejemplo: del caso de uso a la clase responsable.**

| Caso de uso | Paso | Clase que lo hace (módulo) | Operación |
|---|---|---|---|
| CU-22 Emitir factura | Comprobar que los datos fiscales están completos | `DatosFiscales` (M2) | `validarDatos()` |
| | Comprobar que el periodo no está cerrado | `PeriodoContable` (M7) | `comprobarPeriodoAbierto()` |
| | Exigir aprobación si procede y evitar la autoaprobación | `SolicitudAprobacion` (M6) | `comprobarAutoaprobacion()` |
| | Asignar el número correlativo | `SerieNumeracion` (M4) | `obtenerSiguienteNumero()` |
| | Calcular el total con la tasa de cambio del momento | `Factura` (M4), `LineaFactura`, `TasaCambioHistorica` | `calcularTotal()`, `convertirImporte()` |
| | Emitir y generar el PDF | `Factura` (M4) | `emitirFactura()`, `generarPDF()` |
| CU-35 Registrar cobro | Dar de alta el cobro | `EventoCobro` (M5) | `registrarCobro()` |
| | Conciliar o detectar el descuadre | `ConciliacionPago` y `DiscrepanciaCobro` (M5) | `conciliarPago()`, `detectarDiscrepancia()` |
| | Avisar al responsable | `NotificacionInterna` (M6) | `enviarNotificacion()` |

**Cambios hechos en el UML tras el feedback.**
- `Factura` tiene ahora `marcarPagada(conciliacion)` y `recalcularEstadoEntrega()`. Antes esas transiciones solo se describían en las secuencias y en el modelo de datos. El estado se pone en PAGADA al conciliar un cobro (CU-35) y el de entrega se recalcula tras cada intento de envío (CU-24). Está en el unificado y en la vista del módulo 4.
- `EventoCobro` conserva sus dos operaciones y se reparten así: `registrarCobro()` da de alta el evento en estado PENDIENTE (primera transacción de CU-35) y `procesarCobro()` lo evalúa y le da su resultado, conciliado o con discrepancia (segunda transacción). Véase el [detalle del escenario](../DIAGRAMAS-ER-SEC-ARQ-entrega2/SECUENCIA/diagramas_secuencia.md#cu-35-en-detalle-transacciones-errores-e-idempotencia).
- El `.svg` del unificado, el `.png` del módulo 4 y el `.png` de `CU-35` se han regenerado a partir de los `.puml` actualizados con PlantUML 1.2024.7. La maquetación puede diferir un poco de la anterior, porque el programa coloca las cajas de nuevo.

## Cambios de la Entrega 3
El diagrama incorpora cuatro patrones de diseño como refinamiento de las clases existentes. El modelo de datos no cambia. La justificación de cada uno está en [PatronesDiseno.md](../entrega3/report/PatronesDiseno.md).

| Patrón | Clases afectadas | Cambio |
|---|---|---|
| State (PD-01) | `Factura` | Delega su ciclo de vida en `EstadoCicloFactura` y sus nueve estados. `EstadoFactura` se conserva como código persistido. `Factura` expone ahora las operaciones de su ciclo de vida, incluida `marcarPagada()`, pero cada una solo delega en el estado actual, que es donde está la regla. |
| Adapter (PD-02a) | `EventoCobro` | El conector de cobros recibe los movimientos a través de `FuenteCobros` y sus adaptadores. |
| Adapter (PD-02b) | `RegistroEnvio` | Envía por `CanalMensajeria`, con un adaptador para el correo y otro para el WhatsApp simulado. |
| Command (PD-04) | `SolicitudAprobacion` | Guarda la operación pendiente como una `OperacionAprobable` y la reanuda al aprobarse. |
| Template Method (PD-05) | `TareaBatch` | Pasa a ser abstracta; cada proceso automático es una subclase. |

Además, `Usuario` incorpora `solicitarRecuperacionContrasena()` y `restablecerContrasena()`, que faltaban para CU-02 (recuperar contraseña). La lista completa está en [entrega2_updated](../entrega3/entrega2_updated/README.md).
