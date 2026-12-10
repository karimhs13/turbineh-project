# Patrones de diseño
**Equipo:** Grupo Perritos · **Versión:** 1.0 (10/12/2026)

Este documento aplica cuatro patrones al diseño de la Entrega 2. Cada uno resuelve un problema que ya está en nuestros requisitos y en nuestro diagrama de clases; ninguno añade funcionalidad nueva. Se mantiene la numeración de candidatos de la guía de la entrega: PD-03 (Strategy en tarifas) y PD-06 (Proxy de protección) no se aplican en esta versión.

**Límites que se respetan en todo el documento**
- No se introduce un bus de eventos ni el patrón Observer. La elección entre llamadas directas y bus de eventos sigue pendiente en el grupo, así que todas las colaboraciones de los diagramas son llamadas directas, igual que en las secuencias de la Entrega 2.
- El modelo de datos (E-R) no cambia. Los patrones son refinamientos del diseño de clases; lo que se persiste sigue siendo lo mismo.
- Las decisiones D1–D6 se citan como decisiones del equipo pendientes de validar con el cliente.

## 1. Resumen
| ID | Patrón | Categoría | Problema concreto | Elemento afectado |
|---|---|---|---|---|
| PD-01 | State | Comportamiento | Las nueve situaciones de una factura (FR-50) admiten operaciones distintas: solo se edita en Borrador, no se emite con una aprobación pendiente, «Pagada» exige un cobro verificado (RB-22) y, una vez emitida, no se edita (RB-15). Sin el patrón, esas reglas acaban en condiciones repartidas por todas las operaciones de `Factura`. | `Factura` y `EstadoFactura` (M4) |
| PD-02a | Adapter | Estructural | Cada banco o pasarela entrega los cobros con su propio formato, y M5 debe recibirlos en un esquema unificado (A-14). | Conector de cobros (capa de aplicación) y `EventoCobro` (M5) |
| PD-02b | Adapter | Estructural | El correo y el WhatsApp simulado tienen interfaces y respuestas distintas, y el registro de envíos debe tratarlos igual (A-12). | Adaptador de mensajería (infraestructura) y `RegistroEnvio` (M7) |
| PD-04 | Command | Comportamiento | Una solicitud de aprobación debe guardar la operación concreta que espera (emisión, rectificativa, cambio de tarifa o incobrable) y reanudarla al aprobarse (CU-27 paso 5). | `SolicitudAprobacion` (M6) |
| PD-05 | Template Method | Comportamiento | La facturación mensual, los recordatorios, las copias y la limpieza comparten el mismo esqueleto: comprobar una ejecución previa, procesar aislando fallos y registrar el resultado (FR-43, FR-78, NFR-47). | `TareaBatch` (M7) |

## 2. Documentación de cada aplicación

### PD-01 — State en el ciclo de vida de la factura
**Contexto y trazabilidad:**
- Clases: `Factura`, `EstadoFactura`, `SerieNumeracion` y `PeriodoContable` (M4).
- Casos de uso: CU-21 (preparar la factura), CU-22 (emitir), CU-26 y CU-27 (aprobación), CU-28 (rectificar o anular), CU-33 paso 7 (marcar como Vencida), CU-35 (cobro conciliado) y CU-37 (declarar incobrable).
- Requisitos: FR-50, FR-49, FR-62, RB-08, RB-14, RB-15, RB-22 y NFR-05.

**Problema de diseño:** en la Entrega 2, `Factura` guarda su situación en el atributo `estado: EstadoFactura`, un enumerado de nueve valores, y tiene tres operaciones (`emitirFactura()`, `calcularTotal()`, `generarPDF()`). Las reglas de cada situación están en los requisitos pero no en el diseño:
- Solo se editan las líneas en Borrador. Una factura emitida se corrige con una rectificativa (RB-15).
- No se emite una factura con una aprobación pendiente (CU-22 FA-1) ni en un periodo cerrado (RB-08).
- El número se asigna al emitir, nunca antes (RB-14).
- «Pagada» solo se alcanza con un cobro verificado. La imposibilidad de cobro va por Incobrable o por rectificativa (RB-22).
- Pagada, Anulada, Rectificada e Incobrable no admiten más cambios.

Con el enumerado, cada operación nueva (`rectificar()`, `anular()`, `declararIncobrable()`…) tendría que empezar con un `switch` sobre `estado`, y las mismas comprobaciones se repetirían en M4, en M5 (al conciliar) y en M7 (al marcar vencidas). Olvidar un caso en uno de esos `switch` permitiría, por ejemplo, editar una factura emitida o marcar como pagada una factura incobrable, que son justo las dos cosas que RB-15 y RB-22 prohíben.

**Intención y justificación:** State reúne en una clase todo lo que puede hacerse en cada situación. `Factura` delega cada operación en su estado actual y cada estado solo redefine las operaciones que admite; las demás heredan un rechazo con un mensaje de negocio. Así:
- Cada regla está en un único sitio: la numeración solo en `ListaParaEmitir.emitir()` (RB-14), la edición solo en `Borrador` (RB-15) y el paso a Pagada solo en `Emitida.marcarPagada()` y `Vencida.marcarPagada()`, que exigen una `ConciliacionPago` (RB-22). `marcarPagada(conciliacion)` ya existía en `Factura` desde la revisión posterior al feedback de la Entrega 2; con el patrón, `Factura` la delega en su estado.
- Añadir una operación obliga a decidir explícitamente en qué estados se permite; por defecto, en ninguno.
- Favorece la cohesión y el principio abierto-cerrado: un estado nuevo es una clase nueva, sin tocar las demás.

La alternativa sencilla (el `switch` sobre el enumerado) es aceptable con dos o tres estados; con nueve estados y diez operaciones deja noventa combinaciones repartidas por varios módulos.

Fuera del patrón quedan, a propósito, dos situaciones:
- El estado de entrega (`estadoEntrega`, D1) es independiente del ciclo de vida: una factura Emitida puede estar Entregada, Parcial, Fallida o Pendiente. Lo calcula `recalcularEstadoEntrega()`, que no pasa por los estados.
- «En disputa» y «Seguimiento pausado» (FR-61) pausan los recordatorios sin alterar el saldo, y en la Entrega 2 se modelan con `IncidenciaFacturacion.pausarRecordatorios()`, no como estados de la factura.

**Participantes:**
| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Contexto | `Factura` | Mantiene una referencia a su estado actual (`estadoActual`), delega en él cada operación del ciclo de vida y sincroniza el atributo persistido `estado`. |
| Estado (abstracto) | `EstadoCicloFactura` | Declara todas las operaciones del ciclo de vida. Por defecto, cada una rechaza la transición. Devuelve su código con `codigo(): EstadoFactura`. |
| Estados concretos | `Borrador`, `PendienteAprobacion`, `ListaParaEmitir`, `Emitida`, `Vencida` | Redefinen solo las operaciones que admiten y deciden el estado siguiente. |
| Estados concretos finales | `Pagada`, `Anulada`, `Rectificada`, `Incobrable` | No redefinen ninguna operación: cualquier intento de cambio se rechaza. |
| Colaboradores | `SerieNumeracion`, `PeriodoContable` | `ListaParaEmitir` los usa al emitir: número solo al emitir (RB-14) y periodo abierto (RB-08). |

Transiciones que admite cada estado, según FR-50, CU-22, CU-27, CU-28, CU-33, CU-35 y CU-37:

| Estado | Operación admitida | Estado siguiente |
|---|---|---|
| Borrador | `editarLineas()` | Borrador |
| Borrador | `solicitarEmision()` | Pendiente de aprobación si `requiereAprobacion()` (FR-49); si no, Lista para emitir |
| Pendiente de aprobación | `aprobar()` | Lista para emitir |
| Pendiente de aprobación | `rechazar(motivo)` | Borrador |
| Lista para emitir | `emitir()` | Emitida (número, PDF y vencimiento) |
| Emitida | `marcarVencida()` | Vencida |
| Emitida, Vencida | `marcarPagada(conciliación)` | Pagada (RB-22) |
| Emitida, Vencida | `rectificar()` / `anular()` | Rectificada / Anulada, tras aprobación (CU-28) |
| Emitida, Vencida | `declararIncobrable()` | Incobrable, tras aprobación (CU-37) |

**Estructura:** fragmento del diagrama de clases con los participantes ([fuente](../sources/PD-01_clases.puml), [SVG](../diagrams/PD-01_clases.svg)).

![PD-01 State: estructura](../diagrams/PD-01_clases.png)

**Comportamiento:** el personal operativo confirma la emisión de una factura que está Lista para emitir (CU-22). `Factura.emitirFactura()` delega en `ListaParaEmitir.emitir()`, que comprueba el periodo, pide el número a `SerieNumeracion`, genera el PDF y, solo si todo va bien, cambia el estado a `Emitida`. Si el periodo está cerrado (CU-22 FE-1) o falla el PDF (CU-22 FE-2), la factura sigue Lista para emitir y no se consume número. Más tarde, el usuario intenta editar una línea: `Emitida` no redefine `editarLineas()`, así que la operación se rechaza con el mensaje de RB-15 ([fuente](../sources/PD-01_secuencia.puml)).

![PD-01 State: emitir y editar después](../diagrams/PD-01_secuencia.png)

**Consecuencias:**
- Beneficios: cada regla de negocio del ciclo de vida está en un único sitio y es comprobable por separado. Las operaciones no permitidas se rechazan siempre del mismo modo, con un mensaje que la interfaz muestra tal cual (UI-08 y UI-10). M5 y M7 ya no necesitan conocer qué estados admiten un cobro o un vencimiento: llaman a la operación y `Factura` decide.
- Costes: diez clases nuevas en lugar de un enumerado, y una correspondencia que mantener entre cada clase de estado y su valor de `EstadoFactura`, porque es lo que se guarda en la base de datos. Al cargar una factura hay que reconstruir su estado a partir de ese valor.
- Cambio futuro que facilita: si el cliente pidiera que una factura Emitida pudiera quedar «Retenida» mientras se revisa, bastaría con añadir la clase `Retenida` y redefinir en `Emitida` la operación que lleva a ella. Ninguno de los otros ocho estados cambiaría, y las operaciones que `Retenida` no redefina quedarían prohibidas automáticamente. Ese estado no existe hoy en los requisitos; es solo un ejemplo del tipo de cambio.

**Integración:**
- En el diagrama de clases (unificado y módulo 4), `Factura` añade `estadoActual` y las operaciones del ciclo de vida, y aparece la jerarquía `EstadoCicloFactura`. El enumerado `EstadoFactura` se mantiene como código persistido.
- El modelo de datos no cambia: la columna `estado` de `FACTURA` y sus nueve valores siguen igual.
- Ver la sección 3 y [entrega2_updated](../entrega2_updated/README.md).

### PD-02a — Adapter en el conector de cobros
**Contexto y trazabilidad:**
- Componentes: «Conector de cobros (adaptador a esquema unificado)» de la capa de aplicación de la arquitectura de la Entrega 2, y la clase `EventoCobro` (M5).
- Casos de uso: CU-35 (recibir un cobro), incluidos FA-1 (evento duplicado) y FE-2 (conector no disponible), y CU-50 (supervisar la salud del sistema y las ejecuciones).
- Requisitos: A-14, A-17, FR-63, FR-64, NFR-31 y NFR-50.

**Problema de diseño:** A-14 fija que la integración con fuentes de cobro se haga con conectores estandarizados que transforman cualquier entrada a un esquema unificado, para no depender de una pasarela concreta y poder añadir métodos de cobro. En la Entrega 2 ese conector aparece como un componente de la arquitectura, pero sin estructura de clases. Si M5 leyera directamente el formato de cada origen, cada banco o pasarela nueva obligaría a modificar el registro y la conciliación de cobros, que son las partes más delicadas del sistema, y cada formato traería su propia forma de expresar la fecha, la divisa o la referencia.

**Intención y justificación:** Adapter define una única interfaz, `FuenteCobros`, que devuelve `EventoCobro` ya en el esquema unificado (referencia, importe, divisa, fecha en UTC según NFR-50, y origen). Cada origen tiene su adaptador, que traduce su formato a esa interfaz. M5 solo conoce `EventoCobro`, de modo que la conciliación (CU-35, CU-36) y la detección de duplicados (CU-35 FA-1, por `referenciaTransaccion`) no cambian al añadir un origen. Favorece la independencia del proveedor que pide A-14 y el principio abierto-cerrado. La alternativa sencilla, un `if` por origen dentro de M5, mezclaría la traducción de formatos con las reglas de conciliación.

**Participantes:**
| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Cliente | `ConectorCobros` | Recorre las fuentes configuradas, entrega cada `EventoCobro` a M5 con `registrarCobro()` y registra los errores de un origen para la supervisión (CU-35 FE-2, CU-50). |
| Objetivo | `FuenteCobros` | Interfaz común: `obtenerMovimientos(): List<EventoCobro>` y `nombreOrigen()`. |
| Adaptadores | `AdaptadorBancoSimulado`, `AdaptadorPasarelaSimulada` | Llaman al origen con su interfaz propia y traducen cada apunte o notificación a un `EventoCobro`. |
| Adaptados | `BancoSimulado`, `PasarelaCobrosSimulada` | Orígenes externos con su formato propio, simulados en el proyecto. |

El repo no fija qué bancos o pasarelas concretos se integrarán. Por eso los adaptados se llaman «simulados» y la ficha no da nombres de proveedores reales.

**Estructura:** fragmento con los participantes ([fuente](../sources/PD-02_cobros_clases.puml), [SVG](../diagrams/PD-02_cobros_clases.svg)).

![PD-02a Adapter: estructura del conector de cobros](../diagrams/PD-02_cobros_clases.png)

**Comportamiento:** el conector pide movimientos al adaptador de la pasarela. Este consulta la pasarela con su interfaz propia, traduce cada notificación a un `EventoCobro` y devuelve la lista. El conector registra cada evento en M5, que comprueba si la referencia ya existía (y en ese caso lo ignora, CU-35 FA-1) y sigue con la conciliación automática o manual de CU-35. Si la pasarela no responde, el conector reintenta y deja el error registrado para la supervisión; ningún dato de M5 se modifica (CU-35 FE-2, A-17) ([fuente](../sources/PD-02_cobros_secuencia.puml)).

![PD-02a Adapter: un cobro llega en el esquema unificado](../diagrams/PD-02_cobros_secuencia.png)

**Consecuencias:**
- Beneficios: M5 queda aislado de los formatos externos, y cada traducción se prueba por separado con ejemplos de su origen. Los errores de un origen se quedan en su adaptador y en el conector, sin interrumpir a los demás (A-17).
- Costes: una interfaz y una clase por origen, y la responsabilidad de que cada adaptador traduzca correctamente divisas y zonas horarias. Un error de traducción llegaría a M5 con apariencia de dato válido, así que cada adaptador necesita pruebas propias.
- Cambio futuro que facilita: añadir un nuevo método de cobro, que es lo que A-14 pide expresamente. Bastaría con escribir un adaptador nuevo que implemente `FuenteCobros` y registrarlo en el conector, sin tocar `EventoCobro`, la conciliación ni la interfaz UI-11.

**Integración:**
- El diagrama de clases (unificado y módulo 5) añade `ConectorCobros`, `FuenteCobros` y los adaptadores en un paquete de integración aparte de M5. `EventoCobro` no cambia: su atributo `origenPago` ya recogía el origen.
- La arquitectura no cambia de componentes: el «Conector de cobros» ya existía; su descripción se completa con la interfaz del patrón.
- Ver la sección 3 y [entrega2_updated](../entrega2_updated/README.md).

### PD-02b — Adapter en el adaptador de mensajería
**Contexto y trazabilidad:**
- Componentes: «Adaptador de mensajería (correo electrónico y WhatsApp simulado)» de la capa de infraestructura de la Entrega 2, y las clases `RegistroEnvio`, `IntentoEnvio`, `CanalEnvio` y `EstadoEnvio` (M7).
- Casos de uso: CU-23 (enviar la factura), incluidos FE-1 (envío rebotado) y FA-1 (aviso por WhatsApp tras un fallo de correo), CU-24 (resolver un envío fallido) y CU-33 (recordatorios).
- Requisitos: A-12, A-17, NFR-12, NFR-38, RB-09 y RB-13.

**Problema de diseño:** A-12 pide que los avisos por canales secundarios se modelen con un adaptador desacoplado que simule la entrega y los estados sin contratar un proveedor. El correo y el WhatsApp tienen interfaces distintas y responden con códigos distintos, pero `RegistroEnvio` debe registrar cada intento del mismo modo, por destinatario y canal (CU-23, CU-24). Sin el patrón, `RegistroEnvio` tendría que saber cómo se llama a cada servicio y cómo se interpreta cada respuesta, y sustituir el WhatsApp simulado por uno real obligaría a modificar M7.

**Intención y justificación:** Adapter define la interfaz `CanalMensajeria`, con `enviar(destino, asunto, contenido, adjunto): EstadoEnvio`. Cada adaptador habla con su servicio y traduce la respuesta al enumerado `EstadoEnvio` que ya existe en la Entrega 2 (PENDIENTE, ENVIADO, ENTREGADO, FALLIDO); el código original del proveedor se guarda en `IntentoEnvio.resultado`. `RegistroEnvio` trata los dos canales igual, y la diferencia que importa al negocio se mantiene: un aviso por WhatsApp ENVIADO no acredita la entrega del PDF, como ya dice la nota de `IntentoEnvio` en la Entrega 2. Favorece el desacoplamiento que pide A-12 y permite simular los proveedores en el proyecto.

**Participantes:**
| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Cliente | `RegistroEnvio` | Pide el envío por el canal que toque, registra cada intento con `registrarIntento()` y actualiza el estado con `actualizarEstado()`. |
| Objetivo | `CanalMensajeria` | Interfaz común de envío que devuelve un `EstadoEnvio`. |
| Adaptadores | `AdaptadorCorreo`, `AdaptadorWhatsAppSimulado` | Llaman a su servicio con la interfaz propia y traducen su respuesta a `EstadoEnvio`. |
| Adaptados | `ServicioCorreoSimulado`, `ServicioWhatsAppSimulado` | Servicios externos con interfaz y códigos propios, simulados en el proyecto (A-12). |

**Estructura:** fragmento con los participantes ([fuente](../sources/PD-02_mensajeria_clases.puml), [SVG](../diagrams/PD-02_mensajeria_clases.svg)).

![PD-02b Adapter: estructura del adaptador de mensajería](../diagrams/PD-02_mensajeria_clases.png)

**Comportamiento:** se envía una factura a Luis por correo y el servicio devuelve un rebote con su código propio. `AdaptadorCorreo` lo traduce a FALLIDO, y `RegistroEnvio` registra el intento con el código original y actualiza el estado; la factura sigue Emitida y conserva su número (NFR-38, A-17). Como hay teléfono válido y consentimiento registrado, se avisa por WhatsApp con la misma interfaz: `AdaptadorWhatsAppSimulado` traduce la confirmación a ENVIADO, y el intento queda registrado como aviso, no como entrega del PDF (CU-23 FA-1). Si faltara el teléfono o el consentimiento, no se intentaría WhatsApp y la incidencia quedaría para el responsable (CU-24) ([fuente](../sources/PD-02_mensajeria_secuencia.puml)).

![PD-02b Adapter: rebote de correo y aviso por WhatsApp](../diagrams/PD-02_mensajeria_secuencia.png)

**Consecuencias:**
- Beneficios: M7 no depende de ningún proveedor, y los dos canales se simulan en el proyecto con el mismo contrato que tendrían los reales. Lo que ve la interfaz UI-10 (resultado por destinatario y canal) sale de un único vocabulario de estados.
- Costes: traducir a cuatro estados pierde detalle de cada proveedor. Por eso el código original se guarda en `IntentoEnvio.resultado`, que ya existía en la Entrega 2.
- Cambio futuro que facilita: contratar un proveedor real de WhatsApp. Se sustituiría `AdaptadorWhatsAppSimulado` por un adaptador del proveedor, con la misma interfaz, sin tocar `RegistroEnvio`, `IntentoEnvio` ni la lógica de CU-23 y CU-33. Las credenciales irían en la configuración, separadas del código (NFR-12).

**Integración:**
- El diagrama de clases (unificado y módulo 7) añade `CanalMensajeria` y sus dos adaptadores, y su relación con `RegistroEnvio`.
- La arquitectura no cambia de componentes: el «Adaptador de mensajería» ya existía; su descripción se completa.
- Ver la sección 3 y [entrega2_updated](../entrega2_updated/README.md).

### PD-04 — Command en las solicitudes de aprobación
**Contexto y trazabilidad:**
- Clases: `SolicitudAprobacion` (M6) y, como receptores, `Factura`, `FacturaRectificativa` (M4), `PropuestaAjuste` (M3) y `ExpedienteIncobrable` (M5).
- Casos de uso: CU-26 (solicitar aprobación), CU-27 (resolverla), CU-22 FA-1 (emisión que requiere aprobación), CU-28 (rectificar o anular) y CU-37 (declarar incobrable).
- Requisitos: FR-33, FR-34, FR-49, FR-62, RB-07, RB-16 y NFR-23.

**Problema de diseño:** CU-27 paso 5 dice que, al aprobar, el sistema «continúa la operación original (emisión, cambio de tarifa, rectificativa o incobrable)». En la Entrega 2, `SolicitudAprobacion` sabe de qué tipo es la operación (`tipoOperacion`) y a qué factura, propuesta o expediente apunta, pero no cómo continuarla; la secuencia CU-26/27 lo resume como «Reanuda la operación original». Si M6 lo resolviera con un `switch` sobre `tipoOperacion`, tendría que conocer las reglas internas de M3, M4 y M5 (qué hacer al aprobar una rectificativa o al rechazar un incobrable), y cada operación sujeta a aprobación nueva obligaría a modificar M6.

**Intención y justificación:** Command convierte cada operación pendiente en un objeto que sabe ejecutarse y devolverse. `SolicitudAprobacion` guarda una `OperacionAprobable` y, al resolverse, solo llama a `ejecutar()` o a `devolver(motivo)`. Cada orden concreta delega en su receptor, usando operaciones que ya existen en la Entrega 2 (`PropuestaAjuste.aprobarPropuesta()`, `ExpedienteIncobrable.aprobarDeclaracion()`…) o las del ciclo de vida de PD-01 (`Factura.aprobar()`, `Factura.rechazar()`). Así:
- M6 se ocupa solo de lo suyo: quién puede aprobar (RB-07), la reasignación (FR-34) y la auditoría (RB-16, NFR-23).
- Las reglas de cada operación siguen en su módulo.
- La orden se puede reconstruir desde lo que ya se guarda (`tipo_operacion` y la clave de la factura, propuesta o expediente), así que el E-R no cambia.

La alternativa sencilla, un `switch` en `aprobarSolicitud()`, concentraría en M6 el conocimiento de cuatro módulos.

**Participantes:**
| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Invocador | `SolicitudAprobacion` | Guarda la orden pendiente, comprueba la autoaprobación (`comprobarAutoaprobacion()`, RB-07) y, al resolver, llama a `ejecutar()` o `devolver()`. Registra la decisión en la auditoría. |
| Orden | `OperacionAprobable` | Interfaz común: `ejecutar()`, `devolver(motivo)`, `descripcion()` y `valoresPrevioYPosterior()` para la bandeja (FR-33) y la auditoría (RB-16). |
| Órdenes concretas | `EmisionFactura`, `RectificacionFactura`, `CambioTarifa`, `DeclaracionIncobrable` | Una por cada valor de `tipo_operacion` del E-R (EMISION, RECTIFICATIVA, CAMBIO_TARIFA, INCOBRABLE). Cada una sabe continuar o devolver su operación. |
| Receptores | `Factura`, `FacturaRectificativa`, `PropuestaAjuste`, `ExpedienteIncobrable` | Hacen el trabajo real con sus propias operaciones. |
| Cliente | El caso de uso que pide la aprobación (CU-22, CU-28, CU-37 o el cambio de tarifa) | Crea la orden concreta y la entrega con `solicitarAprobacion(op)`. |

**Estructura:** fragmento con los participantes ([fuente](../sources/PD-04_clases.puml), [SVG](../diagrams/PD-04_clases.svg)).

![PD-04 Command: estructura](../diagrams/PD-04_clases.png)

**Comportamiento:** el personal operativo pide emitir una factura con un descuento extraordinario (FR-49). La factura pasa a Pendiente de aprobación sin consumir número (RB-14), crea la orden `EmisionFactura` y la entrega a una nueva `SolicitudAprobacion`, que avisa al aprobador. El administrador la abre en la bandeja (UI-09):
- Si la solicitud es suya y supera el umbral, no puede aprobarla (RB-07, CU-27 FE-2).
- Si aprueba otro administrador, la solicitud llama a `ejecutar()`, la orden llama a `Factura.aprobar()` y la factura pasa a Lista para emitir (PD-01). La decisión queda auditada y el solicitante recibe el aviso de que puede confirmar la emisión.
- Si rechaza, `devolver(motivo)` devuelve la factura a Borrador y el solicitante recibe el motivo.

([fuente](../sources/PD-04_secuencia.puml))

![PD-04 Command: aprobación y reanudación](../diagrams/PD-04_secuencia.png)

**Consecuencias:**
- Beneficios: M6 no depende de las reglas internas de M3, M4 y M5. Todas las solicitudes se muestran y auditan del mismo modo, con `descripcion()` y `valoresPrevioYPosterior()`. Reasignar una solicitud (FR-34) no afecta a la orden que guarda.
- Costes: cuatro clases nuevas y una fábrica que reconstruya la orden a partir de `tipo_operacion` al cargar la solicitud. Las órdenes deben comprobar, al ejecutarse, que el receptor sigue en un estado que lo permite: por ejemplo, que la factura no se ha anulado mientras esperaba. Esa comprobación la da PD-01.
- Cambio futuro que facilita: someter a la bandeja de aprobaciones una operación nueva. Por ejemplo, si el equipo decidiera tramitar por ella la autorización del superadministrador para reabrir un periodo (CU-44), se añadiría la orden concreta y un valor nuevo de `tipo_operacion`, sin modificar `SolicitudAprobacion` ni la bandeja UI-09. Ese valor nuevo sí sería un cambio del E-R, porque su restricción enumera los tipos permitidos.

**Integración:**
- El diagrama de clases (unificado y módulo 6) añade `OperacionAprobable` y las cuatro órdenes, el atributo `operacion` en `SolicitudAprobacion`, y el parámetro `op` en `solicitarAprobacion()`.
- La secuencia CU-26/27 cambia «Reanuda la operación original» por la llamada a la orden.
- El modelo de datos no cambia.
- Ver la sección 3 y [entrega2_updated](../entrega2_updated/README.md).

### PD-05 — Template Method en los procesos automáticos
**Contexto y trazabilidad:**
- Componentes y clases: «Planificador de tareas (procesos batch idempotentes)» de la arquitectura, y las clases `TareaBatch` y `EstadoTarea` (M7), con `Factura`, `RegistroEnvio`, `CopiaSeguridad` e `IncidenciaFacturacion` como destino de cada proceso.
- Casos de uso: CU-25 (facturas recurrentes del mes), incluidos FA-1 (reanudación tras una caída) y FE-1 (inconsistencia en un cliente), CU-33 (recordatorios), CU-50 (supervisar las ejecuciones) y CU-51 (copias de seguridad).
- Requisitos: FR-43, FR-76, FR-78, NFR-05, NFR-26, NFR-32, NFR-38, NFR-47, RB-11 y Q-05.

**Problema de diseño:** la Entrega 2 modela `TareaBatch` como una sola clase con `ejecutarTarea()`, `reintentarTarea()` y `comprobarEjecucionPrevia()`, y con el atributo `tipoProceso` para distinguir cada proceso. Los cuatro procesos automáticos comparten la misma secuencia, que los requisitos exigen a todos:
1. No repetir lo ya hecho tras una caída (NFR-47, Q-05, NFR-05).
2. Aislar el fallo de un elemento sin parar el lote (FR-43, NFR-32).
3. Registrar procesados, correctos y fallidos con su motivo (FR-78).

Lo que cambia es qué se selecciona y qué se hace con cada elemento. Con una sola clase, `ejecutarTarea()` crecería con un `switch` sobre `tipoProceso`. Si cada proceso se escribiera por separado, esas tres garantías se copiarían cuatro veces, y bastaría que uno se olvidara de la idempotencia para duplicar facturas o avisos, que es lo que NFR-05 prohíbe.

**Intención y justificación:** Template Method fija el esqueleto en `TareaBatch.ejecutarTarea()`, que las subclases no redefinen, y deja a cada proceso tres pasos propios: `seleccionarElementos()`, `yaProcesado(elemento)` y `procesarElemento(elemento)`. La idempotencia, el aislamiento de fallos y el registro del resultado se escriben una vez y valen para todos. Es preferible a Strategy aquí porque lo que varía son pasos dentro de un algoritmo fijo, no el algoritmo entero; y es preferible al `switch` porque cada proceso queda en su propia clase.

**Participantes:**
| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Clase abstracta | `TareaBatch` | Define el método plantilla `ejecutarTarea()`: comprueba la ejecución previa con `claveIdempotencia`, selecciona los elementos, omite los ya procesados, procesa cada uno aislando sus fallos y registra el resultado. Implementa `registrarExcepcion()` y `registrarResultado()` por defecto. |
| Clase concreta | `FacturacionMensual` | Selecciona las suscripciones activas (no pausadas, sin inicio futuro ni baja efectiva), crea y emite la factura (CU-25) y, ante una inconsistencia, abre una incidencia (RB-11). Considera procesada una suscripción si ya tiene factura del periodo. |
| Clase concreta | `EnvioRecordatorios` | Selecciona las facturas con cobro pendiente y envía el aviso que toque (CU-33). Considera procesado un aviso si ya está registrado para ese contacto (NFR-38). |
| Clase concreta | `CopiaSeguridadProgramada` | Genera la copia periódica de datos y documentos (FR-76, CU-51). |
| Clase concreta | `LimpiezaTemporales` | Elimina los archivos temporales de informes caducados sin tocar los documentos legales (NFR-26). |
| Cliente | Planificador de tareas | Lanza `ejecutarTarea()` según la programación. |

**Estructura:** fragmento con los participantes ([fuente](../sources/PD-05_clases.puml), [SVG](../diagrams/PD-05_clases.svg)).

![PD-05 Template Method: estructura](../diagrams/PD-05_clases.png)

**Comportamiento:** el servidor se cae durante la facturación del día 1 y, al recuperarse, el planificador vuelve a lanzar `FacturacionMensual` (CU-25 FA-1, Q-05):
1. El método plantilla detecta con la clave de idempotencia del mes que hay una ejecución interrumpida y la reanuda.
2. Para cada suscripción, `yaProcesado()` comprueba si ya tiene factura de ese periodo: las facturadas antes de la caída se omiten (NFR-47) y el resto se procesan.
3. Si una suscripción tiene datos fiscales inválidos, `registrarExcepcion()` abre la incidencia para el administrador y el lote continúa (RB-11, FR-43).
4. Al final se registra el resultado (FR-78).

([fuente](../sources/PD-05_secuencia.puml))

![PD-05 Template Method: reanudación de la facturación mensual](../diagrams/PD-05_secuencia.png)

**Consecuencias:**
- Beneficios: la idempotencia, el aislamiento de fallos y el registro del resultado se garantizan una vez para todos los procesos, y CU-50 puede mostrar todas las ejecuciones con el mismo formato. Cada proceso se prueba solo en sus tres pasos.
- Costes: herencia, con su acoplamiento entre la clase base y las subclases: un cambio en el esqueleto afecta a los cuatro procesos. Un proceso que no encaje en «seleccionar y procesar cada elemento» tendría que forzar el esquema o quedar fuera.
- Cambio futuro que facilita: un proceso automático nuevo, por ejemplo uno diario que marque como Vencidas las facturas que pasen su fecha de vencimiento, si el equipo decidiera separarlo de los recordatorios. Sería una subclase con sus tres pasos, y heredaría sin código adicional la protección contra duplicados y el registro que pide FR-78.

**Integración:**
- El diagrama de clases (unificado y módulo 7) convierte `TareaBatch` en clase abstracta con los pasos protegidos y añade las cuatro subclases. Se mantienen sus atributos, incluido `tipoProceso`, que coincide con la subclase y es lo que se guarda.
- El modelo de datos no cambia.
- Ver la sección 3 y [entrega2_updated](../entrega2_updated/README.md).

## 3. Evolución del diseño
| Artefacto anterior | Cambio | Motivo / patrón | Versión o enlace actualizado |
|---|---|---|---|
| Diagrama de clases unificado y módulo 4: `Factura` con `estado: EstadoFactura` y tres operaciones | `Factura` delega en `estadoActual: EstadoCicloFactura` y añade las operaciones del ciclo de vida (`editarLineas`, `requiereAprobacion`, `solicitarEmision`, `aprobar`, `rechazar`, `marcarVencida`, `rectificar`, `anular`, `declararIncobrable`). `marcarPagada(conciliacion)`, que el equipo añadió tras el feedback de la Entrega 2, pasa a delegar en el estado. Se añade la jerarquía `EstadoCicloFactura` con nueve estados concretos. El enumerado `EstadoFactura` se mantiene como código persistido. | PD-01 | [InvoiceH_Diagrama_Clases_Unificado.puml](../../diagrama-de-clase-UML/InvoiceH_Diagrama_Clases_Unificado.puml), [modulo4_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo4_clases.puml), [fragmento](../sources/PD-01_clases.puml) |
| Diagrama de clases unificado y módulo 5: `EventoCobro` sin estructura para el conector | Se añaden `ConectorCobros`, la interfaz `FuenteCobros` y los adaptadores de banco y pasarela simulados, en un paquete de integración aparte. `EventoCobro` no cambia. | PD-02a | [InvoiceH_Diagrama_Clases_Unificado.puml](../../diagrama-de-clase-UML/InvoiceH_Diagrama_Clases_Unificado.puml), [modulo5_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo5_clases.puml), [fragmento](../sources/PD-02_cobros_clases.puml) |
| Diagrama de clases unificado y módulo 7: `RegistroEnvio` sin contrato con los canales | Se añaden la interfaz `CanalMensajeria`, que devuelve `EstadoEnvio`, y los adaptadores de correo y WhatsApp simulado. | PD-02b | [InvoiceH_Diagrama_Clases_Unificado.puml](../../diagrama-de-clase-UML/InvoiceH_Diagrama_Clases_Unificado.puml), [modulo7_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo7_clases.puml), [fragmento](../sources/PD-02_mensajeria_clases.puml) |
| Arquitectura: componentes «Conector de cobros» y «Adaptador de mensajería» | Mismos componentes; su descripción en `arquitectura.md` nombra la interfaz común y los adaptadores. | PD-02a, PD-02b | [arquitectura.md](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ARQUITECTURA/arquitectura.md) |
| Diagrama de clases unificado y módulo 6: `SolicitudAprobacion` con `tipoOperacion` | Se añaden la interfaz `OperacionAprobable` y las órdenes `EmisionFactura`, `RectificacionFactura`, `CambioTarifa` y `DeclaracionIncobrable`; `SolicitudAprobacion` guarda `operacion` y recibe `solicitarAprobacion(op)`. | PD-04 | [InvoiceH_Diagrama_Clases_Unificado.puml](../../diagrama-de-clase-UML/InvoiceH_Diagrama_Clases_Unificado.puml), [modulo6_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo6_clases.puml), [fragmento](../sources/PD-04_clases.puml) |
| Secuencia CU-26/27: «Reanuda la operación original» | El paso pasa a ser la llamada `operacion.ejecutar()` sobre la orden guardada, y el rechazo, `operacion.devolver(motivo)`. | PD-04 | [CU-26_27.puml](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/SECUENCIA/puml-Secuencia/CU-26_27.puml) |
| Diagrama de clases unificado y módulo 7: `TareaBatch` como clase única con `tipoProceso` | `TareaBatch` pasa a ser abstracta, con `ejecutarTarea()` como método plantilla y los pasos protegidos; se añaden `FacturacionMensual`, `EnvioRecordatorios`, `CopiaSeguridadProgramada` y `LimpiezaTemporales`. | PD-05 | [InvoiceH_Diagrama_Clases_Unificado.puml](../../diagrama-de-clase-UML/InvoiceH_Diagrama_Clases_Unificado.puml), [modulo7_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo7_clases.puml), [fragmento](../sources/PD-05_clases.puml) |
| Modelo de datos (E-R) | Sin cambios. Las tablas `FACTURA` (columna `estado`), `SOLICITUD_APROBACION` (columna `tipo_operacion`) y `TAREA_BATCH` siguen igual; los patrones solo cambian cómo se comportan las clases. | PD-01, PD-04, PD-05 | [modelo_datos.md](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ENTIDAD-RELACION/modelo_datos.md) |

La lista completa de cambios sobre los artefactos de la Entrega 2, incluidos los que no vienen de los patrones, está en [entrega2_updated](../entrega2_updated/README.md).
