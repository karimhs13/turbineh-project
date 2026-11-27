# Informe Scrum: Entrega 2
 
## 1. Identificación del equipo 
####Falta elegir srum master

| Nombre y apellidos | Rol | 
|---|---| 
| | Scrum Master | 
| Carolina Andújar Pacheco | Miembro | 
| Pablo Julián Campoy Fernández | Miembro | 
| Marcos Fernández Marrero | Miembro | 
| Karim Hamdouchi | Miembro |
| Damon Leonardo Keane | Miembro | 
| Jose Melero Carmona | Miembro |
| Joaquín Morillo Zamorano | Miembro |
 
## 2. Organización del trabajo 

| Tareas | Sprint | Desarrollo |
|--------|--------|------------|
<<<<<<< HEAD
| Revisión entrega 1 | 1 y 3 |  |
| Diagrama de dominio | 1 | El compañero Pablo Julián Campoy pensó que sería más eficiente dividir el diagrama de clases en 7 para repartir el trabajo, pero como el diagrama de clases tiene muchos elementos, se decidió hacer uno de dominio abstracto sin atributos ni funciones para que fuese más sencilla la unificación, y que a partir de ella se pudiese construir el diagrama de clases sobre una base sólida. Todos los miembros del equipo consiguieron hacer su parte exitosamente, siendo Pablo Julián Campoy Fernández y Carolina Andújar Navarro quienes terminaron de unificarlos en un diagrama con 45 clases, 1 clase abstracta y 61 relaciones. |
| Diagrama de clases refinado | 2 | Inicialmente, esta tarea estaba pensada para que trabajase en ella todo el equipo, sin embargo, varios miembros carecían de disponibilidad durante la duración del segundo sprint, concretando entre todos que lo mejor sería dividir el trabajo y que aquellos que estuviesen disponibles, trabajasen el diagrama de clases, mientras que el resto trabajarían el resto de diagramas durante el siguiente sprint. Los responsables de esta tarea acabaron siendo Pablo Julián Campoy Fernández y Carolina Andújar Pacheco. Ellos dos consiguieron partiendo del diagrama de dominio adquirido crear el diagrama de clases completo con 44 clases, 1 clase abstracta, 28 enumeraciones y 53 relaciones. |
| Diagrama de arquitectura/componentes | 3 |  |
| Diagrama de secuencia | 3 |  |
| Diagrama de entidad/relación | 3 |  |
=======
| Revisión entrega 1 | 1 y 3 | En una primera instancia, es decir, en el primer sprint, el equipo realizó una revisión general, encontrando cambios mínimos, sin embargo, tras recibir más feedback, el equipo decidió volver a revisar la entrega, consiguiendo detectar algunas cosas a cambiar. Estos cambios (4 en total) afectaban a 7 requisitos y 8 casos de uso, haciendo que tuviésemos que retocar un poco los diagramas ya trabajados anteriormente. |
| Diagrama de dominio | 1 | El compañero Pablo Julián Campoy pensó que sería más eficiente dividir el diagrama de clases en 7 para repartir el trabajo, pero como el diagrama de clases tiene muchos elementos, se decidió hacer uno de dominio abstracto sin atributos ni funciones para que fuese más sencilla la unificación, y que a partir de ella se pudiese construir el diagrama de clases sobre una base sólida. Todos los miembros del equipo consiguieron hacer su parte exitosamente, siendo Pablo Julián Campoy Fernández y Carolina Andújar Pacheco quienes terminaron de unificarlos en un diagrama con 45 clases, 1 clase abstracta y 61 relaciones. |
| Diagrama de clases refinado | 2 | Inicialmente, esta tarea estaba pensada para que trabajase en ella todo el equipo, sin embargo, varios miembros carecían de disponibilidad durante la duración del segundo sprint, concretando entre todos que lo mejor sería dividir el trabajo y que aquellos que estuviesen disponibles, trabajasen el diagrama de clases, mientras que el resto trabajarían el resto de diagramas durante el siguiente sprint. Los responsables de esta tarea acabaron siendo Pablo Julián Campoy Fernández y Carolina Andújar Pacheco. Ellos dos consiguieron partiendo del diagrama de dominio adquirido crear el diagrama de clases completo con 44 clases, 1 clase abstracta, 28 enumeraciones y 53 relaciones. |
| Diagrama de arquitectura/componentes | 3 | Esta tarea fue realizada durante el tercer sprint por los miembros que no habían podido colaborar tanto en el sprint anterior: Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane y Jose Melero Carmona. Partiendo del diagrama de clases ya realizado, consiguieron definir un diagrama completo que se ajusta al diagrama de clases previamente definido. El sistema se organiza en cuatro capas (presentación, aplicación, dominio e infraestructura), con un control de acceso central por el que debe pasar toda petición antes de llegar a un módulo. |
| Diagrama de secuencia | 3 | Esta tarea fue realizada durante el tercer sprint por los miembros que no habían podido colaborar tanto en el sprint anterior: Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane y Jose Melero Carmona. Partiendo del diagrama de clases y del diagrama de arquitectura ya realizados, consiguieron elaborar diez diagramas de secuencia: nueve que representan escenarios concretos y un ciclo completo que recorre el proceso desde el alta del cliente hasta el cobro de la factura. |
| Diagrama de entidad/relación | 3 | Esta tarea fue realizada durante el tercer sprint por los miembros que no habían podido colaborar tanto en el sprint anterior: Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane y Jose Melero Carmona. Partiendo del diagrama de clases ya realizado, consiguieron elaborar un modelo físico de datos con 50 tablas y 70 relaciones que cubre los 54 casos de uso de la entrega anterior. Para ello, las asociaciones de muchos a muchos se resolvieron con tablas intermedias y la jerarquía de roles se unificó en una sola tabla. Además, se tuvieron en cuenta decisiones de diseño como la inmutabilidad de las facturas emitidas, la separación entre el estado de entrega y el estado de cobro, y una tabla propia para las solicitudes de anonimización. |
>>>>>>> 72d7ce2966990e8792fa4591efa8ad9fb9255d1d
| Realización del informe Scrum | 1 y 3 | El responsable de esta tarea fue Joaquín Morillo Zamorano. Se consiguió documentar todo el proceso de trabajo del equipo, así como sus virtudes y errores. También se creó el tablero Kanban. |
 
## 3. Sprints realizados 
 
### Sprint 1 
 
- **Fecha de inicio:** 29/10/2026

- **Fecha de finalización:** 11/11/2026

- **Objetivo del Sprint:**  Organización del trabajo de la entrega y revisión de la entrega anterior.

El equipo se centró en primera instancia en organizar cómo se desarrollaría el trabajo durante la entrega, así como revisar los contenidos de la entrega anterior con el feedback recibido.
También comenzaron con el con los contenidos a entregar.

- **Tareas planificadas:**

| Tarea | Responsables | Descripción |
|-------|--------------|-------------|
| Revisión entrega 1 | Carolina Andújar Pacheco, Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | El equipo revisó el contenido entregado en la entrega anterior para realizar los cambios necesarios y pertinentes. |
| Diagrama de dominio | Carolina Andújar Pacheco, Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | El equipo dividió los requisitos y casos de uso en 7 bloques, de los cuales cada uno realizaría un diagrama abstracto de dominio para posteriormente unificarlos y completarlos en lo que sería el diagrama de clases. |
| Realización del informe Scrum | Joaquín Morillo Zamorano | El responsable se encargó de documentar todo lo sucedido durante el sprint. |

- **Tareas completadas:**

| Tarea | Resultado |
|-------|-----------|
| Revisión entrega 1 | El equipo hizo un repaso inicial, no encontró nada notable y decidió retomarlo durante otro sprint con feedback del cliente.  |

- **Reuniones realizadas:**

| Fecha | Hora | Duración | Miembros | Temas abordados |
|-------|------|----------|----------|-----------------|
| 29/10/2026 | 8:45 am | 1h 45min | Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | El equipo habló sobre la entrega anterior y los aspectos a mejorar, así como sobre las evaluaciones al resto de grupos. También empezaron a plantear cómo se podrían distribuir las tareas en esta entrega. |
| 05/11/2026 | 8:45 am | 1h 45min | Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | El equipo continuó haciendo sus diagramas de dominio y se creó el tablero kanban en trello para que el trabajo estuviese más organizado. |

- **Problemas encontrados:**

-> Falta de un punto de partida definido para la entrega.

- **Soluciones aplicadas:**

-> Estudio de requerimientos del contenido a entregar para una organización más precisa.

#### Estado del tablero en el Sprint Planning 

![Tablero Sprint 1 Planning](Tableros_Entrega2/SprintPlanningE2S1.png)

#### Estado del tablero en la Sprint Retrospective 

![Tablero Sprint 1 Retrospective](Tableros_Entrega2/SprintRetrospectiveE2S1.png)

### Sprint 2 
 
- **Fecha de inicio:** 12/11/2026

- **Fecha de finalización:** 20/11/2026

- **Objetivo del Sprint:** Realización del diagrama de clases.

Debido a falta de disponibilidad de parte del equipo, se decidió que durante este sprint se centraran en trabajar aquellos que tuvieran mayor disponibilidad en unificar las partes del diagrama de dominio ya realizadas, y que a partir del diagrama completo, crearan el diagrama de clases para que durante el siguiente sprint, el resto del equipo trabajase los otros 3 diagramas a realizar. 

- **Tareas planificadas:**

| Tarea | Responsables | Descripción |
|-------|--------------|-------------|
| Diagrama de dominio | Carolina Andújar Pacheco, Pablo Julián Campoy Fernández | Los responsables de esta tarea durante este sprint unificaron los fragmentos ya realizados en el sprint anterior, creando así el diagrama de dominio unificado. |
| Diagrama de clases refinado | Carolina Andújar Pacheco, Pablo Julián Campoy Fernández | Los responsables de esta tarea usaron la base ya construida con el diagrama de dominio para crear el diagrama de clases sobre el que se basarían el resto de diagramas de la entrega. |

- **Tareas completadas:**

| Tarea | Resultado |
|-------|-----------|
| Diagrama de dominio |  El equipo consiguió completar los 7 bloques del diagrama durante el anterior sprint y unificarlos en este en algo coherente para poder convertirlo en el diagrama de clases. |
| Diagrama de clases refinado | Los responsables de esta tarea consiguieron usar el diagrama de dominio unificado para poder crear un diagrama de clases refinado que representa todos los requisitos y casos de uso. |

- **Reuniones realizadas:**

| Fecha | Hora | Duración | Miembros | Temas abordados |
|-------|------|----------|----------|-----------------|
| 12/11/2026 | 8:45 am | 1h 45min | Carolina Andújar Pacheco, Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona | El equipo habló de los diagramas de dominio individuales encontrados, así como de problemas de disponibilidad durante el período de duración de dicho sprint. |

- **Problemas encontrados:**

-> Problemas de disponibilidad de varios miembros del equipo durante la duración del sprint.\
-> Complicaciones a la hora de decidir el tipo de algunas clases del diagrama de clases (interfaz o clase)
-> Dificultad de decisión de tipo de relaciones (1 a 1, 1 a muchos...)

- **Soluciones aplicadas:**

-> El resto de miembros se encargarían de finalizar el diagrama de clases para que en el siguiente sprint, los miembros que no hubiesen estado disponibles, se pudieran centrar en realizar los diagramas restantes.\
-> Se optó por declarar como clase abstracta las clases ambiguas para mayor facilidad de modificación posterior en caso de encontrarlas insatisfactorias.
 
#### Estado del tablero en el Sprint Planning 

![Tablero Sprint 2 Planning](Tableros_Entrega2/SprintPlanningE2S2.png)

#### Estado del tablero en la Sprint Retrospective 

![Tablero Sprint 2 Retrospective](Tableros_Entrega2/SprintRetrospectiveE2S2.png)

### Sprint 3
 
- **Fecha de inicio:** 20/11/2026

- **Fecha de finalización:** 27/11/2026

- **Objetivo del Sprint:**  Finalizar la entrega

Terminar todos los diagramas restantes, así como volver a revisar la entrega anterior y finalizar el Informe Scrum.
Durante este sprint, los miembros que no pudieron colaborar tanto en el sprint anterior se ocuparon de finalizar las tareas restantes.

- **Tareas planificadas:**

| Tarea | Responsables | Descripción |
|-------|--------------|-------------|
| Diagrama de arquitectura/componentes | Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | Los responsables de esta tarea debían realizar el diagrama de arquitectura o componentes basándose en el diagrama de clases ya realizado. |
| Diagrama de secuencia | Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | Los responsables de esta tarea debían realizar el diagrama de secuencia basándose en el diagrama de clases ya realizado. |
| Diagrama de entidad/relación | Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | Los responsables de esta tarea debían realizar el diagrama de entidad-relación basándose en el diagrama de clases ya realizado. |
| Realización del informe Scrum | Joaquín Morillo Zamorano |  El responsable se encargó de documentar todo lo sucedido durante el sprint, así como completar lo sucedido durante el anterior. |
| Revisión entrega 1 | Carolina Andújar Pacheco, Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | El equipo decidió rehacer la revisión ya hecha para asegurar que la entrega anterior era correcta. |

- **Tareas completadas:**

| Tarea | Resultado |
|-------|-----------|
<<<<<<< HEAD
| Diagrama de arquitectura/componentes |  |
| Diagrama de secuencia |  |
| Diagrama de entidad/relación |  |
| Realización del informe Scrum | El informe recaba todo lo sucedido durante la entrega: el modo de trabajo del grupo, los problemas y soluciones hallados, las reuniones realizadas y el estado del tablero kanban. |
| Revisión entrega 1 |  |
=======
| Diagrama de arquitectura/componentes | Los responsables de esta tarea consiguieron, a partir del diagrama de clases, elaborar un diagrama de arquitectura por capas con siete módulos de negocio que representa la estructura lógica del sistema y la relación entre sus componentes. |
| Diagrama de secuencia | Los responsables de esta tarea consiguieron, a partir del diagrama de clases, elaborar 10 diagramas de secuencia que representan los escenarios más relevantes del sistema y el flujo completo de facturación y cobro. |
| Diagrama de entidad/relación | Los responsables de esta tarea consiguieron, a partir del diagrama de clases, elaborar un diagrama entidad/relación que representa el modelo físico de datos del sistema, con 50 tablas y 70 relaciones. |
| Realización del informe Scrum | El informe recaba todo lo sucedido durante la entrega: el modo de trabajo del grupo, los problemas y soluciones hallados, las reuniones realizadas y el estado del tablero kanban. |
| Revisión entrega 1 | El equipo encontró 4 cambios principales a realizar, modificando con ellos 7 requisitos y 8 casos de uso. |
>>>>>>> 72d7ce2966990e8792fa4591efa8ad9fb9255d1d

- **Reuniones realizadas:**

| Fecha | Hora | Duración | Miembros | Temas abordados |
|-------|------|----------|----------|-----------------|
<<<<<<< HEAD
| 27/11/2026 | 8:45 am | 1h 45min | Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | Los miembros encargados de los diagramas restantes, se encargaron de poner en común todos los que habían realizado para llegar a un modelo final. El encargado del informe Scrum se encargó de finalizarlo. |
=======
| 27/11/2026 | 8:45 am | 1h 45min | Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | Los miembros encargados de los diagramas restantes, se encargaron de poner en común todos los que habían realizado para llegar a un modelo final. Se hizo una segunda revisión del contenido de la entrega anterior llegando a encontrar aspectos a cambiar. El encargado del informe Scrum se encargó de finalizarlo. |
>>>>>>> 72d7ce2966990e8792fa4591efa8ad9fb9255d1d

- **Problemas encontrados:**

-> Encuentro tardío de cambios a realizar en requisitos y casos de uso.

- **Soluciones aplicadas:** 

-> Cambios pertinentes aplicados a los diagramas a los cuales afectaban con efectividad y rapidez por parte del equipo.

#### Estado del tablero en el Sprint Planning 
 
![Tablero Sprint 3 Planning](Tableros_Entrega2/SprintPlanningE2S3.png)
 
#### Estado del tablero en la Sprint Retrospective 
 
![Tablero Sprint 3 Retrospective](Tableros_Entrega2/SprintRetrospectiveE2S3.png)
 
## 4. Problemas y riesgos 
 
| Sprint | Problema o riesgo | Estado |
|--------|-------------------|--------|
| 1 | Desconocimiento de un punto de partida adecuado. | Solucionado: Se consiguió encontrar una estructura para hacer la entrega de manera eficiente. |
| 2 | Falta de disponibilidad algunos miembros del equipo para trabajar. | Solucionado: Los miembros disponibles trabajarían en el diagrama de clases y el de dominio dejando el resto al resto de miembros en el siguiente sprint. |
| 2 | Ambigüedad de tipos de clases. | Solucionado: Clases declaradas como abstractas para mayor facilidad de modificación y reubicación. |
| 2 | Dificultad de decisión de tipos de relaciones. | Solucionado: Revisión amplia de la documentación presente de requisitos y casos de uso para salir de dudas. |
<<<<<<< HEAD
| 3 |  |  |
=======
| 3 | Encuentro tardío de cambios a realizar en requisitos y casos de uso. | Solucionado: Cambios pertinentes aplicados a los diagramas a los cuales afectaban con efectividad y rapidez por parte del equipo. |
>>>>>>> 72d7ce2966990e8792fa4591efa8ad9fb9255d1d
 
## 5. Valoración final 

• Qué se ha conseguido.\


• Qué problemas se han encontrado.\


• Qué aspectos han funcionado bien.\


• Qué aspectos deberían mejorarse.\


• Qué acciones se aplicarán en el siguiente Sprint o entrega.\



## Imágenes de guía para los tableros

Adjunto imágenes con significados de las etiquetas de prioridad y de los círculos con iniciales para saber a qué alumno pertenecen

![Guía etiquetas prioridad](Tableros_Entrega2/GuiaPrioridadesTrello.png)

![Guía identificadores miembros](Tableros_Entrega2/GuiaPersonasTrello.png)
