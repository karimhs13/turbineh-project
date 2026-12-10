# Arquitectura y componentes

## Vista representada
**Arquitectura lógica por capas, con siete módulos de negocio; no es una topología de despliegue.** `puml-Arquitectura/arquitectura.puml` es la vista unificada, con las cuatro capas de izquierda a derecha. Además hay **un diagrama por módulo** (`puml-Arquitectura/arquitectura_M1…M7.puml`) que muestra el componente del módulo, sus clases, los módulos de los que depende y la infraestructura que usa.

Cada módulo es el mismo paquete que aparece en el diagrama de clases y en el modelo de datos, y es el participante de los diagramas de secuencia.

## Responsabilidades
| Componente | Capa | Responsabilidad | Relaciones principales |
|---|---|---|---|
| Interfaz web | 1 Presentación | Entrada y presentación de datos; responsive y con autoguardado de borradores. | Control de acceso central |
| API REST | 1 Presentación | Consulta de deuda y recepción de bajas por sistemas externos, con clave e idempotencia (CU-52, CU-53). | Control de acceso central |
| Control de acceso central | 2 Aplicación | Sesión, rol, permisos y cartera asignada; ninguna petición llega a un módulo sin pasar por aquí (NFR-45). Guarda un tiempo corto los permisos ya resueltos de cada sesión y avisa si empieza a fallar. | Módulos M1 a M7 |
| Planificador de tareas | 2 Aplicación | Lanza los procesos batch idempotentes: facturación mensual, recordatorios, copias y limpieza. Todos comparten el esqueleto de `TareaBatch` (Template Method, PD-05). | M7 |
| Conector de cobros | 2 Aplicación | Traduce los cobros del banco o pasarela simulados a un esquema unificado. Cada origen tiene un adaptador que implementa la interfaz `FuenteCobros` (Adapter, PD-02a). | M5 |
| M1 Seguridad, Roles y Auditoría | 3 Dominio | Usuarios, roles, delegaciones y registro de auditoría de solo inserción. | Todos le registran acciones sensibles |
| M2 Clientes | 3 Dominio | Clientes, cartera, contactos y anonimización de contactos. | M1, M4, M6, M7 |
| M3 Suscripciones y Tarifas | 3 Dominio | Planes, tarifas, prorrateo, histórico y propuestas de ajuste. | M2, M1 |
| M4 Facturación | 3 Dominio | Presupuestos, facturas, numeración, rectificativas y estado de entrega. | M2, M3, M7 |
| M5 Pagos y Conciliación | 3 Dominio | Cobros, conciliación, discrepancias, incidencias e incobrables. | M4, M2 |
| M6 Operativa y Reporting | 3 Dominio | Aprobaciones, alertas y bandeja interna, comentarios, objetivos e informes. | M1, M2, M3, M4, M5 |
| M7 Automatización y Comunicaciones | 3 Dominio | Configuración global, envíos por destinatario y sus intentos, tareas batch, copias y paquete de gestoría. | M2, M4, M5, M6 |
| Generador de documentos | 4 Infraestructura | PDF de facturas, informes CSV/PDF y paquete de gestoría. | Almacén de documentos |
| Adaptador de mensajería | 4 Infraestructura | Correo electrónico y WhatsApp simulado, cada uno con un adaptador que implementa la interfaz `CanalMensajeria` y devuelve un `EstadoEnvio` (Adapter, PD-02b). | Proveedor externo |
| Acceso a datos | 4 Infraestructura | Repositorios y transacciones. | Base de datos relacional |
| Base de datos relacional | 4 Infraestructura | Persistencia según el modelo físico E-R. | — |
| Almacén de documentos | 4 Infraestructura | PDF emitidos, adjuntos y copias de seguridad. | — |

Actores externos: **personal operativo y administradores** (por la interfaz web), **sistema externo** (por la API), **gestoría** (recibe el paquete fuera del sistema, A-06), **origen de cobros** y **correo / WhatsApp simulado** (A-12, A-14).

## Justificación y alternativas
### Enfoque general: capas y módulos

Hemos elegido una **arquitectura lógica por capas** con **siete módulos de negocio**. El diagrama unificado separa las capas explícitamente en columnas, de izquierda a derecha. Es una vista lógica, no una topología de despliegue.

| Capa | Qué contiene | Responsabilidad |
|---|---|---|
| **1 · Presentación** | Interfaz web y API REST | Recoger las acciones de usuarios y de sistemas externos. No contiene reglas de negocio. |
| **2 · Aplicación** | Control de acceso central, planificador de tareas y conector de cobros | Decidir quién puede hacer qué, lanzar los procesos automáticos y traducir los cobros externos a un formato único. |
| **3 · Dominio** | Los 7 módulos (M1 a M7) | Las reglas de negocio: clientes, tarifas, facturación, cobros, aprobaciones y comunicaciones. |
| **4 · Infraestructura y persistencia** | Generador de documentos, adaptador de mensajería, acceso a datos, base de datos y almacén de documentos | Guardar datos y ficheros y hablar con el correo. |

**Reglas de dependencia** (las que hacen que esto sea una arquitectura por capas de verdad):

1. Las peticiones solo avanzan hacia la derecha: presentación → aplicación → dominio → infraestructura. Una capa no se salta a la siguiente.
2. **Ninguna petición llega a un módulo sin pasar por el control de acceso central** (NFR-45). Los permisos no se reparten por el código.
3. Los módulos nunca hablan con la base de datos directamente: usan la capa de acceso a datos.
4. Los sistemas externos quedan **fuera** del sistema. Los cobros y el correo se conectan por un adaptador, y la gestoría no se conecta: recibe el paquete por un cauce externo.

**Por qué por capas y por módulos.** El proyecto es una aplicación web para una sola empresa emisora (A-02), con un equipo pequeño y un dominio acotado. Las capas separan las responsabilidades. Los módulos reparten el trabajo del equipo. No hemos planteado microservicios, porque añadirían complejidad de despliegue que el alcance no pide. Es un **monolito modular**: un solo despliegue, con módulos claramente separados.

---

**Alternativas descartadas.**
- *Microservicios:* añadirían despliegue, red y consistencia distribuida que un sistema de una sola empresa emisora no necesita.
- *Una arquitectura sin capas, con los módulos hablando directamente con la base de datos:* dispersaría los permisos y haría imposible garantizar el punto único de control de acceso.
- *Bus de eventos de dominio entre módulos* (propuesto por otro miembro del grupo): descartado por el grupo. En un monolito modular con una sola base de datos, las llamadas directas dejan cada flujo visible en las secuencias y dentro de una misma transacción; un bus añadiría entrega asíncrona, reintentos y orden de eventos que ningún requisito pide.

### Qué priorizamos

| # | Prioridad | Decisión de diseño | Dónde se ve | Requisitos |
|---|---|---|---|---|
| 1 | **Integridad contable** | Una factura emitida no se modifica ni se recalcula. Se guardan copias fijas de los datos fiscales, la categoría y la tasa de cambio del momento, y también el vencimiento. El PDF emitido se conserva tal cual. Se usan importes de precisión fija. | M4, almacén de documentos, E-R | NFR-17, 21, 22, 33, 37, RB-14 |
| 2 | **Robustez y tolerancia a fallos** | Los procesos automáticos son idempotentes: si el servidor cae a mitad de un lote, se reanuda sin duplicar facturas ni series. Si una factura falla, se registra como excepción y el resto continúa. Los reintentos de envío no duplican documentos. El fallo de un servicio externo no impide crear la factura. | Planificador, M7, M4, M5 | NFR-05, 24, 32, 38, 47, Q-05, A-17 |
| 3 | **Seguridad y acceso** | Un único punto de control de permisos, con roles y cartera de clientes asignada. Las exportaciones respetan los mismos filtros. Nada de cuentas compartidas: la delegación es temporal y nominal. | Control de acceso central, M1, M2 | NFR-04, 42, 45, RB-07, RB-29 |
| 4 | **Trazabilidad y auditoría** | Los cambios sensibles (estado, cobro, reasignación de aprobaciones, conciliación y su reversión, exportaciones) quedan en un registro de auditoría de solo inserción. Cada cambio automático se explica con un evento. | M1 (todos los módulos le avisan) | NFR-23, 25, 31, 39, RB-28 |
| 5 | **Escalabilidad** | El diseño no asume un número fijo de clientes (miles). Hay paginación en servidor e índices. Los datos del emisor son configurables, para admitir más empresas emisoras en el futuro. La identidad está separada para poder añadir doble factor. | M2, M7, M1 | NFR-03, 06, 16, 44, 46, A-02 |
| 6 | **Extensibilidad y mantenimiento** | Los puntos que cambian se aíslan detrás de un adaptador: cobros (conectores a un esquema unificado), mensajería (canal simulado) y días laborables (calendario interno). Planes, tarifas y emisores están desacoplados. | Conector de cobros, adaptador de mensajería, M3, M7 | NFR-07, 12, 19, 20, A-08, A-12, A-14 |
| 7 | **Usabilidad y portabilidad** | Interfaz responsive con autoguardado de borradores, prevención de envíos duplicados y mensajes de error en lenguaje de negocio. La API REST permite integrar sistemas externos. | Capa de presentación | NFR-01, 02, 24, 48, 49 |
| 8 | **Simplicidad y bajo coste** | Software libre y entornos separados de desarrollo y producción. Importes, vencimientos y alertas con lógica tradicional, sin IA. Correo y canal secundario simulados. | Transversal | NFR-11, A-01, A-07, A-12, A-13 |

**Cómo leer esta tabla.** Si dos prioridades chocan, el orden de la tabla marca el desempate. Por ejemplo, preferimos que una factura emitida sea inmutable (prioridad 1) aunque corregir un error cueste un paso más: hay que emitir una rectificativa.

---

### Decisiones por módulo

#### Módulo 1 · Seguridad, Roles y Auditoría
**Contiene:** Usuario, Rol, Permiso, Sesión, Delegación temporal y Registro de auditoría.
- **Control de acceso por roles** con tres niveles de autoridad (Lector, Administrador, Superadministrador) en una sola tabla de roles. Esto simplifica el modelo y permite que un nivel herede del anterior.
- **Contraseñas siempre como hash**, nunca en claro, y sesiones con caducidad.
- **Delegación temporal** en lugar de cuentas compartidas (RB-29). La delegación no cambia la asignación principal del cliente.
- **Registro de auditoría de solo inserción** (RB-28): no se puede editar ni borrar.
- La gestión de identidades es modular para poder añadir doble factor sin rehacer la tabla de usuarios (NFR-44).
- **Prioriza:** seguridad, trazabilidad.
- **Dependencias:** todos los módulos le registran sus acciones sensibles.

#### Módulo 2 · Clientes y Estructura Comercial
**Contiene:** Cliente, Asignación de cliente (cartera), Datos fiscales, Persona de contacto (con su vínculo a cada cliente), Solicitud de anonimización, Etiqueta, Centro de coste y Documento adjunto.
- **Cartera explícita:** cada cliente tiene un responsable principal (`AsignacionCliente`). Es la base para decidir qué clientes ve y gestiona cada usuario.
- **Datos comerciales separados de los fiscales**, con identificadores fiscales y direcciones de cualquier país sin validaciones rígidas (NFR-35).
- **El identificador fiscal no es único:** si se repite, se avisa pero no se bloquea. Nunca hay fusión automática de clientes duplicados (Q-03).
- **Anonimizar solo los datos personales de los contactos (D3, D5).** La ficha fiscal de la empresa, las facturas y la auditoría no se tocan. Si el contacto trabaja para varias empresas, la solicitud tiene alcance CLIENTE (solo se desactiva ese vínculo) o PERSONA (se anonimiza la persona en todas sus empresas, avisando antes a sus responsables).
- **El rol del contacto va en el vínculo empresa–persona**, porque una misma persona puede ser contacto de varias empresas con funciones distintas (A-10, FR-45). No hay borrado físico: se desactiva.
- **La baja y la anonimización son trámites separados.** La baja detiene la facturación futura desde su fecha efectiva y mantiene el recobro de lo pendiente (CU-17, RB-18). La anonimización exige solicitud documentada y confirmación del administrador, conserva las facturas y la auditoría (CU-54, A-16) y acota primero el vínculo cuando un contacto pertenece a varias empresas.
- **Prioriza:** integridad, seguridad (cartera), escalabilidad (miles de clientes).

#### Módulo 3 · Suscripciones, Planes y Tarifas
**Contiene:** Plan tarifario, Tramo anual, Suscripción, Histórico de tarifa y Propuesta de ajuste.
- **Planes, tarifas y periodos desacoplados** de la lógica de facturación, para añadir nuevos modelos de cobro sin reestructurar (A-08).
- **Histórico de tarifas:** cambiar una tarifa nunca altera facturas pasadas (NFR-33).
- **Prorrateo por días reales** del mes, con la fórmula visible antes de guardar (Q-01, NFR-36).
- **Un cambio de tramo es una propuesta**, no una modificación automática: necesita confirmación de un responsable (A-11).
- **Prioriza:** integridad, extensibilidad.

#### Módulo 4 · Facturación y Documentos Contables
**Contiene:** Factura, Línea, Serie de numeración, Rectificativa, Presupuesto, Catálogo de conceptos y Tasa de cambio histórica.
- **El número se asigna al emitir**, nunca en borrador, y es correlativo y único por serie incluso con usuarios simultáneos (NFR-34, RB-14).
- **La emisión se bloquea hasta completar los datos fiscales**, y las facturas que requieren aprobación se quedan pendientes **sin consumir número** (CU-22).
- **El vencimiento se fija al emitir** y no cambia si luego cambian las condiciones de la suscripción.
- **Estado de entrega independiente del cobro (D1):** la factura guarda si se ha entregado (ENTREGADA, PARCIAL, FALLIDA o PENDIENTE), calculado a partir del resultado de cada destinatario. No afecta al vencimiento ni al cobro.
- **Rectificar en lugar de editar:** una factura emitida solo se corrige con una rectificativa.
- Un presupuesto aceptado se convierte en una factura nueva, con su propia serie (RB-34).
- Moneda de emisión y de reporting separadas, con tasas históricas (A-04, NFR-21).
- El generador de documentos (PDF y CSV) está separado de la lógica de facturación.
- **Prioriza:** integridad contable, robustez.
- **Dependencias:** consulta clientes (M2) y suscripciones (M3), y consulta el periodo contable (M7) antes de emitir.

#### Módulo 5 · Pagos, Conciliación e Incidencias
**Contiene:** Evento de cobro, Conciliación, Discrepancia, Incidencia de facturación y Expediente incobrable.
- **Conectores estandarizados:** cualquier banco o pasarela se traduce a un esquema unificado, así que añadir una fuente nueva no toca el motor (A-14).
- **Un cobro se procesa una sola vez:** la referencia de transacción es única.
- **Solo la coincidencia inequívoca concilia sola** (referencia, importe completo, divisa y fecha). Un pago parcial o de más no salda la factura (Q-04) y una coincidencia ambigua pasa a conciliación manual.
- **Revertir una conciliación no borra nada:** queda un historial con quién, cuándo y por qué (NFR-39).
- Una incidencia siempre pertenece a un cliente y, opcionalmente, a una factura de ese cliente.
- **Prioriza:** robustez, trazabilidad, extensibilidad.
- **Dependencias:** imputa cobros a facturas (M4) y las incidencias a clientes (M2).

#### Módulo 6 · Operativa Diaria, Aprobaciones y Reporting
**Contiene:** Solicitud de aprobación, Regla de alerta, Notificación interna, Comentario interno, Objetivo financiero y Vista guardada de informe.
- **Cada solicitud apunta a la operación concreta** (emisión, rectificativa, cambio de tarifa o incobrable). Al aprobar se reanuda esa operación; al rechazar se devuelve con el motivo.
- **Nadie aprueba sus propias solicitudes** por encima del umbral (RB-07), y cualquier reasignación de aprobación queda auditada (NFR-23).
- **Las alertas usan un conjunto cerrado de condiciones parametrizables**, sin motores de procesos ni IA (NFR-19, A-13).
- **Los objetivos y el reporting son informativos**: no modifican nunca la facturación (A-03, NFR-18).
- Las notificaciones internas se pueden recibir en tiempo real o en resumen diario (NFR-40).
- **A quién llega una alerta (D2, Q-09 resuelta):** al responsable si hay uno único en una cartera; si hay varias carteras o no hay responsable único, a la bandeja de administración con acceso autorizado. El cobro se mantiene sin conciliar hasta revisión manual; acceso y asignación quedan auditados (CU-39).
- **Cada alerta enlaza con lo que la originó (D6):** el movimiento de cobro dudoso o la incidencia de entrega, para saltar directamente a resolverlo.
- **Prioriza:** seguridad, trazabilidad, usabilidad.
- **Dependencias:** M1 (usuarios), M3, M4 y M5 (las operaciones sujetas a aprobación).

#### Módulo 7 · Automatización, Comunicaciones y Configuración Global
**Contiene:** Configuración del emisor, Periodo contable, Tarea batch, Plantilla de notificación, Registro de envío, Intento de envío, Copia de seguridad, Paquete de exportación para la gestoría y Calendario laboral.
- **Procesos batch idempotentes** con clave de idempotencia, para poder reanudarlos tras una caída sin duplicar nada (NFR-05, NFR-47, Q-05).
- **Cada envío guarda la dirección y el contacto receptor tal como estaban en ese instante**, incluso si la ficha cambia después (RB-13). Cada intento (canal, destino y resultado) se conserva aparte, por destinatario.
- **El WhatsApp simulado es solo un aviso tras un fallo de entrega del correo**, con número válido y consentimiento registrado. Su confirmación no acredita que el PDF se haya entregado (CU-24). Una clave de aviso evita duplicar recordatorios en un reintento (NFR-38).
- **Los datos del emisor son configurables**, no están fijos en el código, y el diseño admite varias empresas en el futuro (A-02, NFR-16).
- **Las copias de seguridad (CU-51)** se programan como tareas batch. Una copia dañada no se restaura, y al restaurar una buena se vuelven a aplicar las anonimizaciones ejecutadas después de su fecha, para que un dato anonimizado no reaparezca (D3). El modelo no fija plazo de retención de copias: es un parámetro.
- **El periodo contable puede cerrarse** y a partir de ahí no se emite en él.
- **El paquete de gestoría es versionado y se descarga:** regenerarlo crea una versión nueva sin sobrescribir la anterior. La gestoría no es usuaria del sistema (A-06, FR-37, CU-45).
- **Calendario de festivos interno**, sin depender de APIs externas (NFR-20). Envío por correo electrónico y WhatsApp simulado (A-12).
- **Prioriza:** robustez, extensibilidad, trazabilidad.
- **Dependencias:** M4 (facturas a enviar), M5 (recordatorios), M2 (contacto receptor).

---

### Decisiones transversales

- **Una sola base de datos relacional**, con el modelo físico del diagrama E-R. Las marcas de tiempo se guardan en UTC (NFR-50).
- **Los PDF legales se conservan aparte**, en el almacén de documentos, y no se regeneran. Los archivos temporales de informes se limpian sin tocar los legales (NFR-26).
- **La gestoría queda fuera del sistema:** recibe el paquete por el cauce que acuerde con Turbine (A-06).
- **Pruebas automáticas** para la lógica económica: prorrateos, idempotencia, vencimientos, impuestos, permisos y conciliación (NFR-08).
- **Configuración y secretos separados del código**, y entornos de desarrollo y producción independientes (NFR-12, A-01).

---

### Compromisos que hemos aceptado

| Decisión | Lo bueno | Lo que cuesta |
|---|---|---|
| Monolito modular en lugar de microservicios | Un solo despliegue, más simple para el equipo | Escalar significa escalar todo a la vez. Los módulos comparten base de datos. |
| Base de datos única compartida | Integridad referencial fuerte entre módulos | Hay claves foráneas entre módulos (M2, M4, M5, M6) que los acoplan. |
| Control de acceso en un punto central | Permisos coherentes, sin lógica dispersa | Todo pasa por ahí: hay que cuidar su rendimiento y su disponibilidad. |
| Facturas inmutables y rectificativas | Validez legal y trazabilidad | Corregir un error exige un paso más (la rectificativa). |
| Conciliación automática solo si es inequívoca | Evita dar por cobrada una deuda por error | Más casos pasan a revisión manual. |
| Canales y cobros simulados | Se valida el flujo sin contratar proveedores | Falta la integración real con un proveedor. |

---

## Escenarios de calidad comprobables

Cada atributo de calidad de la tabla de prioridades se convierte en un escenario con estímulo, respuesta y forma de comprobarlo. Los requisitos del cliente no fijan umbrales numéricos de rendimiento ni de disponibilidad, y no los hemos inventado. Los criterios de aceptación son observables y se pueden probar con los datos de ejemplo.

| # | Prioridad | Estímulo | Respuesta del sistema | Cómo se comprueba | Requisitos |
|---|---|---|---|---|---|
| 1 | Integridad contable | Se cambia la tarifa de un plan o se intenta editar una factura ya emitida. | La factura emitida no cambia. Su importe, sus datos fiscales y su vencimiento son los de la emisión. Solo se corrige con una rectificativa. | Emitir una factura, cambiar la tarifa y comprobar que la factura y su PDF son idénticos. | NFR-17, 22, 33, 37, RB-10 |
| 2 | Robustez | El servidor cae a mitad del lote mensual de facturación y se relanza. | El lote continúa. Omite las facturas ya emitidas y recupera las pendientes. Una factura que falla se registra como excepción y no detiene el resto. | Forzar la caída en un lote de prueba. Al relanzar no hay facturas duplicadas ni huecos en la numeración de la serie. | NFR-05, 32, 47, Q-05 |
| 3 | Robustez | El mismo cobro llega dos veces, incluso a la vez. | Solo se procesa uno. El segundo se ignora. | Enviar el mismo movimiento dos veces. Resulta un evento y como mucho una conciliación activa. | NFR-31, 50, RB-22, 23, 24 |
| 4 | Seguridad | Un usuario pide datos de un cliente que no está en su cartera, por la interfaz, por una exportación o por la API. | El control de acceso central lo deniega antes de llegar a ningún módulo. | Con un usuario Lector, probar las tres vías sobre un cliente ajeno. Ninguna devuelve datos. | NFR-04, 42, 45 |
| 5 | Trazabilidad | Se concilia un cobro y luego se revierte la conciliación. | La fila de conciliación no se borra: queda REVERTIDA con su motivo, y la auditoría registra quién, cuándo y por qué. | Revertir una conciliación y consultar el historial. | NFR-23, 39, RB-28 |
| 6 | Tolerancia a servicios externos | El correo rebota o el proveedor de mensajería no responde. | La factura se crea igualmente. El fallo se registra por destinatario, se abre una incidencia y se avisa al responsable. | Simular un rebote. La factura existe, con estado de entrega distinto de ENTREGADA. | A-17, NFR-24, 38, CU-24 |
| 7 | Escalabilidad | Crece el número de clientes. | Los listados se paginan en el servidor y usan índices, sin asumir un número fijo de clientes. | Cargar un volumen grande de clientes de prueba y revisar que los listados no devuelven todo de golpe. El umbral de tiempo hay que fijarlo con el cliente. | NFR-03, 06 |

## Qué pasa si falla o se satura el control de acceso central

Centralizar los permisos tiene un coste, y la tabla de compromisos ya lo decía: todo pasa por ahí y hay que cuidar su disponibilidad. Esto es lo que ya garantiza el diseño y lo que queda como mejora posible.

**Ya cubierto por el diseño.**
- **Falla cerrado.** Ninguna petición llega a un módulo sin pasar por el control (NFR-45). Si el control no puede decidir, la petición se rechaza y no se salta la comprobación. Se pierde disponibilidad, nunca seguridad.
- **Es un componente del mismo despliegue, no un servicio remoto.** Con un monolito modular no hay red entre la aplicación y el control. Cuando se satura, lo que se satura es la aplicación, y se escala como un único conjunto.
- **Los procesos automáticos no dependen de las sesiones.** El planificador de tareas lanza los lotes sobre M7 y el conector de cobros entrega a M5 sin pasar por el control de las personas usuarias. Si no se pueden iniciar sesiones, la facturación mensual, los recordatorios y la recepción de cobros siguen funcionando, y los lotes siguen siendo idempotentes (NFR-47).
- **Los fallos de servicios externos están aislados** (A-17): una caída del correo no bloquea la creación de documentos.

**Decisiones del equipo tras el feedback.** Son decisiones de diseño internas, sin efecto en los requisitos del cliente.
- **Adoptada: guardar los permisos ya resueltos de cada sesión durante un tiempo corto.** Una caída breve del almacén de permisos no cierra la sesión de todo el mundo. El control sigue siendo el único punto de decisión, porque la caché vive dentro del propio componente. La caducidad es un parámetro de configuración, sin valor fijo en el diseño. Una caché que caduca tarde dejaría ver un permiso retirado, así que se invalida al instante cuando cambia el rol de la persona, termina una delegación o se da de baja la cuenta.
- **Adoptada: comprobación de salud del control de acceso.** Si empieza a tardar o a fallar, se avisa a la bandeja de administración.
- **Descartada: modo de solo consulta con permisos antiguos.** Mantendría las lecturas con permisos que el control ya no puede confirmar. Eso relaja la centralización (NFR-45) y puede enseñar datos a quien ya no debería verlos. Preferimos perder disponibilidad antes que seguridad, que es el orden de prioridades de este documento.

## Ya cubierto y mejora posible

| Tema | Ya cubierto por el diseño | Mejora posible (sin decidir) |
|---|---|---|
| Permisos | Control único y obligatorio, roles, cartera, delegación nominal, exportaciones filtradas, caché breve de permisos de sesión y comprobación de salud. | Ninguna pendiente. El modo de solo consulta está descartado. |
| Cobros | Referencia única, conciliación solo si es inequívoca, reversión sin borrado. | Conector real con un banco o una pasarela. Hoy es simulado. |
| Facturación | Número al emitir, inmutabilidad, rectificativas y lotes idempotentes. | Varias empresas emisoras: la estructura lo admite, pero no se diseña ahora. |
| Comunicaciones | Envío por destinatario, reintentos y aviso por WhatsApp simulado. | Proveedor real de correo y WhatsApp. |
| Autenticación | Contraseñas con hash y sesiones con caducidad. | Doble factor: la estructura de identidad lo admite. |
| Módulos entre sí | Llamadas directas, documentadas en las secuencias. | Bus de eventos: descartado por el grupo. |

### Qué queda preparado pero no implementado

- **Varias empresas emisoras** (NFR-16): la configuración del emisor es una tabla de una sola fila. Para ampliarlo habría que ligar series y facturas a un emisor.
- **Doble factor de autenticación** (NFR-44): la estructura de identidad lo admite, pero no se diseña ahora.
- **Proveedor real de correo, WhatsApp y cobros**: hoy son adaptadores simulados.

### Decisiones cerradas con el grupo

- **El gestor de base de datos es Oracle.** El E-R usa sus tipos de dato, el mismo gestor que el DDL de Marcos.
- **Los módulos se comunican por llamadas directas.** Es lo que ya usan las secuencias y los patrones de diseño; el bus de eventos de dominio que proponía Marcos queda descartado (ver «Alternativas descartadas»).
- **Estado global de entrega (Q-10 resuelta):** el UML y el E-R separan la entrega del ciclo de vida y cobro. La factura queda ENTREGADA solo cuando todos los destinatarios confirman el PDF; los resultados mixtos quedan PARCIALES.

## Trazabilidad
| Caso de uso | Componentes que cooperan |
|---|---|
| CU-01 | Interfaz web → Control de acceso central → M1 → Acceso a datos → Base de datos |
| CU-05, CU-17, CU-54 | Interfaz web → Control de acceso central → M2 (con M3, M4, M6, M7 y M1 según el caso) → Acceso a datos → Base de datos |
| CU-14 | Interfaz web → Control de acceso central → M3 (consulta a M2) → Acceso a datos |
| CU-22, CU-23 | Interfaz web → Control de acceso central → M4 → Generador de documentos → Almacén de documentos; M4 → M7 → Adaptador de mensajería → correo |
| CU-24 | M7 → Adaptador de mensajería; M7 → M5 (incidencia) y M6 (aviso al responsable) |
| CU-25, CU-33 | Planificador de tareas → M7 → M4 y M5; M7 → Adaptador de mensajería |
| CU-26, CU-27 | Interfaz web → Control de acceso central → M6 → M4 |
| CU-35, CU-36 | Origen de cobros → Conector de cobros → M5 → M4; M5 → M6 → Acceso a datos |
| CU-45 | M7 → Generador de documentos → Almacén de documentos; la gestoría lo recibe fuera del sistema |
| CU-51 | Planificador de tareas → M7 → Almacén de documentos y Acceso a datos |
| CU-52, CU-53 | Sistema externo → API REST → Control de acceso central → M2, M4 y M5 |

## Patrones de diseño (Entrega 3)
Los componentes no cambian. En la Entrega 3 se documenta la estructura interna de algunos de ellos con patrones de diseño; el detalle está en [PatronesDiseno.md](../../entrega3/report/PatronesDiseno.md).

| Componente | Patrón | Qué aporta |
|---|---|---|
| Conector de cobros | Adapter (PD-02a) | Un adaptador por origen de cobros; M5 solo recibe `EventoCobro` en el esquema unificado (A-14). |
| Adaptador de mensajería | Adapter (PD-02b) | Correo y WhatsApp simulado con el mismo contrato; sustituir el simulado por un proveedor real no toca M7 (A-12). |
| Planificador de tareas y M7 | Template Method (PD-05) | Idempotencia, aislamiento de fallos y registro de resultado comunes a todos los procesos automáticos. |
| M4 Facturación | State (PD-01) | Las transiciones del ciclo de vida de la factura se deciden en una clase por estado. |
| M6 Operativa | Command (PD-04) | La solicitud de aprobación guarda la operación concreta y la reanuda al aprobarse, sin conocer las reglas de M3, M4 y M5. |

Todas las colaboraciones son llamadas directas entre módulos, como decidió el grupo.
