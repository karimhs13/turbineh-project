# Artefactos de la Entrega 2 actualizados

**Equipo:** Grupo Perritos · **Versión:** 1.0 (10/12/2026)

Los artefactos de la Entrega 2 se han modificado **en su sitio**, no copiados aquí, para conservar su historial en Git. Esta página solo enumera qué ha cambiado, dónde y por qué. Para ver el detalle de un archivo: `git log --follow -p -- <ruta>`.

Los cambios vienen de tres fuentes:
1. **Feedback de la Entrega 2.** El equipo revisó el diseño tras el feedback y dejó los archivos corregidos como copia en `doc/DIAGRAMAS ENTREGA 2 ACTUALIZADA/entrega2_corregida/` (commit `0f72d31`). En la Entrega 3 esas correcciones se han llevado a los archivos originales.
2. **Patrones de diseño de la Entrega 3** (PD-01, PD-02a, PD-02b, PD-04 y PD-05). La justificación de cada uno está en [PatronesDiseno.md](../report/PatronesDiseno.md).
3. **Coherencia detectada al diseñar la interfaz** ([DisenoInterfaz.md](../report/DisenoInterfaz.md), §6 y §7).

Los cambios de la Entrega 1 que ya se incorporaron en la Entrega 2 siguen en [cambios_entrega1.md](../../entrega2/cambios_entrega1.md).

## 1. Cambios por el feedback de la Entrega 2
| Artefacto | Ruta | Qué cambia | Motivo |
|---|---|---|---|
| Modelo de datos | [modelo_datos.md](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ENTIDAD-RELACION/modelo_datos.md) | Nueva sección «Ejemplo de integridad entre módulos: registrar un cobro (CU-35)»: referencia única del cobro, enlace con la factura, transacciones, fallos a mitad y contratos entre módulos. Define la cuenta técnica `SISTEMA` que firma la auditoría de las acciones automáticas y el significado de los estados del cobro. Añade la verificación de coherencia entre el modelo completo y los parciales. | Feedback de la Entrega 2: ejemplo de integridad del cobro. Decisión interna del equipo. |
| Script de verificación del E-R | [verificar_fk_er.py](../../src/verificar_fk_er.py) | Nuevo. Compara las claves foráneas del modelo completo con la vista general y los siete modelos por módulo. Lo cita `modelo_datos.md`. | Soporte de la verificación anterior. |
| Secuencias (documento) | [diagramas_secuencia.md](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/SECUENCIA/diagramas_secuencia.md) | Nueva sección «CU-35 en detalle: transacciones, errores e idempotencia»: ruta de éxito, rutas de fallo, cómo se evita contar dos veces el mismo cobro, qué es síncrono y límites del ciclo completo. | Feedback de la Entrega 2: CU-35 detallado. |
| Arquitectura | [arquitectura.md](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ARQUITECTURA/arquitectura.md) | Nuevas secciones «Escenarios de calidad comprobables» y «Qué pasa si falla o se satura el control de acceso central». Se adoptan una caché breve de permisos por sesión y una comprobación de salud del control de acceso; se descarta el modo de solo consulta. | Feedback de la Entrega 2: escenarios de calidad. Decisión interna del equipo. |
| Diagrama de clases (unificado y módulo 4) | [InvoiceH_Diagrama_Clases_Unificado.puml](../../diagrama-de-clase-UML/InvoiceH_Diagrama_Clases_Unificado.puml), [modulo4_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo4_clases.puml) | `Factura` añade `marcarPagada(conciliacion)` y `recalcularEstadoEntrega()`. | Feedback de la Entrega 2: UML de `Factura`. |
| Diagrama de clases (documento) | [diagrama_clases.md](../../diagrama-de-clase-UML/diagrama_clases.md) | Nueva sección «Servicios transversales y clases coordinadoras», con un ejemplo de caso de uso a clase responsable. | Feedback de la Entrega 2: reparto de responsabilidades. |
| Registro de cambios | [cambios_entrega1.md](../../entrega2/cambios_entrega1.md) | Nueva sección con el estado de cada cambio: incorporado, validado por el cliente, pendiente de validar, decidido por el equipo o decidido por el grupo. | Feedback de la Entrega 2. |
| Informe Scrum de la Entrega 2 | [InformeScrum_Entrega2.md](../../InformeScrum_Entrega2.md) | Nuevas secciones de correspondencia entre las tarjetas del tablero y los entregables, y de estado de las capturas. | Feedback de la Entrega 2. |
| Índice del repositorio | [README.md](../../../README.md) | Sin cambios por el feedback: el README raíz ya enlazaba cada entrega. En la Entrega 3 solo se añade el enlace a `doc/entrega3/`. | La guía lo cita como cambio del feedback, pero en el repo no hay ninguna versión posterior al feedback. |

## 2. Cambios por los patrones de diseño de la Entrega 3
| Artefacto | Ruta | Qué cambia | Motivo |
|---|---|---|---|
| Diagrama de clases unificado | [InvoiceH_Diagrama_Clases_Unificado.puml](../../diagrama-de-clase-UML/InvoiceH_Diagrama_Clases_Unificado.puml), [SVG](../../diagrama-de-clase-UML/InvoiceH_Diagrama_Clases_Unificado.svg) | `Factura` añade `estadoActual` y las operaciones del ciclo de vida, y aparece la jerarquía `EstadoCicloFactura` con nueve estados. | PD-01 State |
| | | Nuevo paquete «Integración - Conector de cobros» con `ConectorCobros`, `FuenteCobros` y dos adaptadores simulados. | PD-02a Adapter |
| | | Nuevo paquete «Integración - Adaptador de mensajería» con `CanalMensajeria`, `AdaptadorCorreo` y `AdaptadorWhatsAppSimulado`, usado por `RegistroEnvio`. | PD-02b Adapter |
| | | `SolicitudAprobacion` guarda `operacion: OperacionAprobable` y recibe `solicitarAprobacion(op)`; se añaden las órdenes `EmisionFactura`, `RectificacionFactura`, `CambioTarifa` y `DeclaracionIncobrable`, enlazadas con sus receptores. | PD-04 Command |
| | | `TareaBatch` pasa a ser abstracta, con `ejecutarTarea()` como método plantilla y los pasos protegidos; se añaden cuatro subclases. | PD-05 Template Method |
| Diagrama de clases, módulo 4 | [modulo4_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo4_clases.puml), [PNG](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo4_clases.png) | Igual que en el unificado para `Factura` y `EstadoCicloFactura`. | PD-01 State |
| Diagrama de clases, módulo 5 | [modulo5_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo5_clases.puml), [PNG](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo5_clases.png) | Paquete del conector de cobros y su relación con `EventoCobro`. | PD-02a Adapter |
| Diagrama de clases, módulo 6 | [modulo6_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo6_clases.puml), [PNG](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo6_clases.png) | `OperacionAprobable` y las cuatro órdenes. Los receptores de otros módulos aparecen como referencia, con el estereotipo de su módulo. | PD-04 Command |
| Diagrama de clases, módulo 7 | [modulo7_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo7_clases.puml), [PNG](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo7_clases.png) | `TareaBatch` abstracta con sus subclases, agrupadas en el paquete «Procesos automáticos (PD-05)»; paquete del adaptador de mensajería. | PD-05 Template Method, PD-02b Adapter |
| Diagrama de clases (documento) | [diagrama_clases.md](../../diagrama-de-clase-UML/diagrama_clases.md) | Nueva sección «Cambios de la Entrega 3». La frase «Ninguna clase del diagrama declara más de cuatro operaciones» pasa a decir que ninguna clase reúne reglas que pertenecen a otras: ya no se cumplía (`Factura` tenía 5 tras el feedback) y con PD-01 `Factura` expone las operaciones de su ciclo de vida, aunque cada una solo delega en su estado. | PD-01 State y corrección de un dato |
| Secuencia CU-26/27 | [CU-26_27.puml](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/SECUENCIA/puml-Secuencia/CU-26_27.puml), [CU-26_27.png](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/SECUENCIA/CU-26_27.png) | «Reanuda la operación original» pasa a ser `op.ejecutar()`, y el rechazo, `op.devolver(motivo)`. | PD-04 Command |
| Arquitectura | [arquitectura.md](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ARQUITECTURA/arquitectura.md) | Los componentes no cambian. La tabla de componentes nombra el patrón del planificador, del conector de cobros y del adaptador de mensajería, y una sección nueva resume los patrones por componente. | PD-01, PD-02a, PD-02b, PD-04, PD-05 |
| Modelo de datos | [modelo_datos.md](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ENTIDAD-RELACION/modelo_datos.md) | Sin cambios por los patrones: `FACTURA.estado`, `SOLICITUD_APROBACION.tipo_operacion` y `TAREA_BATCH` siguen igual. | — |

## 3. Cambios por coherencia con la interfaz
| Artefacto | Ruta | Qué cambia | Motivo |
|---|---|---|---|
| Diagrama de clases (unificado y módulo 1) | [InvoiceH_Diagrama_Clases_Unificado.puml](../../diagrama-de-clase-UML/InvoiceH_Diagrama_Clases_Unificado.puml), [modulo1_clases.puml](../../diagrama-de-clase-UML/diagramas-de-clase-UML-por-modulo/modulo1_clases.puml) | `Usuario` añade `solicitarRecuperacionContrasena()` y `restablecerContrasena(nuevaContrasena)`. | CU-02 (recuperar contraseña) no tenía ninguna operación en el UML; la pantalla UI-01 la necesita. |

## 4. Cambios por las decisiones cerradas del grupo
| Artefacto | Ruta | Qué cambia | Motivo |
|---|---|---|---|
| Modelo de datos (diagramas) | [puml-ER/](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ENTIDAD-RELACION/puml-ER/) y sus PNG | Las columnas pasan a tipos de Oracle: `NUMBER`, `VARCHAR2`, `CLOB` y `TIMESTAMP WITH TIME ZONE`; los indicadores sí/no son `NUMBER(1)`. `verificar_fk_er.py` sigue dando 0 discrepancias. | El grupo eligió Oracle como gestor de base de datos. |
| Modelo de datos (documento) | [modelo_datos.md](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ENTIDAD-RELACION/modelo_datos.md) | El alcance describe los tipos de Oracle; las decisiones D1 a D6 constan como validadas. | Decisión del grupo y validación del cliente. |
| Arquitectura | [arquitectura.md](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/ARQUITECTURA/arquitectura.md) | El bus de eventos pasa a alternativa descartada; «Puntos a confirmar con el grupo» pasa a «Decisiones cerradas con el grupo» (Oracle y llamadas directas). | Decisión del grupo. |
| Registro de cambios | [cambios_entrega1.md](../../entrega2/cambios_entrega1.md) | D1 a D6 pasan a validadas por el cliente; el gestor y la comunicación entre módulos, a decididos. | Validación del cliente y decisión del grupo. |
| Secuencias CU-35 y ciclo completo | [CU-35.puml](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/SECUENCIA/puml-Secuencia/CU-35.puml), [ciclo_completo.puml](../../DIAGRAMAS-ER-SEC-ARQ-entrega2/SECUENCIA/puml-Secuencia/ciclo_completo.puml) y sus PNG | La nota de la alerta en la bandeja de administración dice «D2, validada por el cliente». | Validación del cliente. |

## 5. Regeneración de las imágenes
- Se han regenerado el SVG del diagrama unificado, los PNG de los módulos 1, 4, 5, 6 y 7, los PNG de las secuencias CU-26/27, CU-35 y del ciclo completo, y los PNG de los ocho diagramas E-R con detalle de columnas. Todos se han generado con PlantUML 1.2026.10 y el motor de dibujo Smetana, que no necesita Graphviz. La colocación de las cajas puede diferir un poco de las imágenes anteriores.
- En las tres secuencias regeneradas, `skinparam ParticipantPadding` se ha sustituido por el bloque `<style>` equivalente, porque esta versión de PlantUML ya no admite el `skinparam` y dibujaba el aviso dentro de la imagen. Las demás secuencias no se han regenerado y mantienen el `skinparam`.
- En el módulo 7, las cuatro subclases de `TareaBatch` van dentro de un paquete porque, sin él, Smetana falla al dibujar el diagrama.

## 6. Pendiente
- **La carpeta `doc/DIAGRAMAS ENTREGA 2 ACTUALIZADA/`** sigue en el repo. Su contenido ya está en los archivos originales, así que es una copia duplicada: el equipo decidirá si se elimina.
