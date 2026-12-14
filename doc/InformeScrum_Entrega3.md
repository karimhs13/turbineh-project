# Informe Scrum: Entrega 3
 
## 1. Identificación del equipo 

| Nombre y apellidos | Rol | 
|---|---| 
| Karim Hamdouchi | Scrum Master | 
| Carolina Andújar Pacheco | Miembro | 
| Pablo Julián Campoy Fernández | Miembro | 
| Marcos Fernández Marrero | Miembro | 
| Damon Leonardo Keane | Miembro | 
| Jose Melero Carmona | Miembro |
| Joaquín Morillo Zamorano | Miembro |
 
## 2. Organización del trabajo 

| Tareas | Sprint | Desarrollo |
|--------|--------|------------|
| Revisión entrega 2 | 1 | Los responsables de esta tarea fueron Marcos Fernández Marrero, Karim Hamdouchi y José Melero Carmona. Se encargaron de revisar aspectos de los diagramas realizados en la entrega anterior a partir del feedback proporcionado, pudiendo así realizar cambios en ellos: incorporando nuevos patrones de diseño y operaciones al diagrama de clases, detallando CU-35 y actualizando CU-26/27 en el de secuencia, añadiendo escenarios de calidad al de arquitectura y pasando el de Entidad-Relación a tipos de Oracle con un ejemplo de integridad del cobro. |
| Diseño o boceto de la interfaz gráfica | 1 | El equipo decidió realizar varios bocetos y quedarse con el más completo, añadiendo del resto. Al final se consiguió realizar un catálogo de 26 pantallas con sus rutas, el rol mínimo y los casos de uso que cubren (50 de los 54), así como los recorridos de navegación. |
| Patrones de diseño | 1 | Al repasar el diseño de la entrega anterior se detectaron varios puntos donde las reglas quedaban repartidas o duplicadas, y se aplicaron cinco patrones de diseño para resolverlos, sin añadir funcionalidad nueva: State en el ciclo de vida de la factura, Adapter en el conector de cobros y en el adaptador de mensajería, Command en las solicitudes de aprobación y Template Method en los procesos automáticos. |
| Manual de Usuario | 1 | Al haber obtenido un diseño definitivo, se elaboró un manual de usuario organizado por roles (responsable, administrador y superadministrador). Incluye una introducción, el primer acceso, una visión general de la interfaz, 19 operaciones principales explicadas paso a paso (quién puede realizarla, pasos, resultado esperado y qué hacer si algo sale mal), una tabla de problemas frecuentes y un anexo que relaciona cada apartado con los casos de uso y las pantallas. |
| Implementación con la IA | 1 | Poseyendo ya un diseño definitivo con un manual y unos patrones definidos, el equipo se asistió de la Inteligencia Artificial para realizar una implementación Alfa y simplificada del funcionamiento de la web.  |
| Realización del informe Scrum | 1 | El responsable de esta tarea fue Joaquín Morillo Zamorano. Se consiguió documentar todo el proceso de trabajo del equipo, así como sus virtudes y errores. También se creó el tablero Kanban. |

## Estado del product backlog y Sprint backlog

**Tablero de Trello:** [Consultar el tablero](https://trello.com/b/cOaoGa0y)
 
## 3. Sprints realizados 
 
### Sprint 1 
 
- **Fecha de inicio:** 07/12/2026

- **Fecha de finalización:** 14/12/2026

- **Objetivo del Sprint:**  Finalización del proyecto. 

En este sprint el equipo pretende finalizar lo restante del proyecto InvoiceH, realizando un boceto de la web con un manual completo. Documentando sus patrones de diseño y todo el proceso en su respectivo informe

- **Tareas planificadas:**

| Tarea | Responsables | Descripción |
|-------|--------------|-------------|
| Revisión entrega 2 | Marcos Fernández Marrero, Karim Hamdouchi, Jose Melero Carmona | El equipo necesitaba revisar el contenido entregado en la entrega anterior para realizar los cambios necesarios y pertinentes. |
| Diseño o boceto de la interfaz gráfica | Carolina Andújar Pacheco, Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | El equipo decidió realizar varias versiones de posibles modelos de la web, para posteriormente discutirlos y unificar lo mejor de cada uno. |
| Patrones de diseño | Carolina Andújar Pacheco, Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | El equipo buscaba aplicar y documentar correctamente patrones de diseño sobre el diseño de la entrega anterior. |
| Manual de Usuario | Carolina Andújar Pacheco, Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | El equipo debía elaborar un manual de usuario que explicara cómo usar la aplicación en cada rol, a partir de las pantallas diseñadas. |
| Implementación con la IA | Carolina Andújar Pacheco, Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano | El equipo debía construir, con ayuda de la IA, un prototipo funcional de la web a partir del diseño de la interfaz. |
| Realización del informe Scrum | Joaquín Morillo Zamorano | El responsable debía documentar todo lo sucedido durante la entrega. |

- **Tareas completadas:**

| Tarea | Resultado |
|-------|-----------|
| Revisión entrega 2 | Se aplicaron los cambios del feedback, de los patrones de diseño y de la interfaz a los diagramas de la Entrega 2, y quedaron documentados en un registro de cambios. |
| Diseño o boceto de la interfaz gráfica | Se completó el diseño de la interfaz con 26 pantallas (UI-01 a UI-26) que cubren 50 de los 54 casos de uso, además de la decisión de usabilidad y accesibilidad y la comprobación de coherencia con el modelo de datos y la arquitectura. Se entregó también una web funcional como ampliación. |
| Patrones de diseño | Se aplicaron y documentaron cinco patrones de diseño (State, Adapter en dos puntos, Command y Template Method), con sus diagramas, y se actualizaron los artefactos de la Entrega 2 afectados. |
| Manual de Usuario | Se completó el manual de usuario con 19 operaciones explicadas paso a paso, organizadas por rol, y un anexo de cobertura con los casos de uso y las pantallas. |
| Implementación con la IA | Se completó un prototipo navegable con 16 recorridos de prueba que cubren los casos de uso principales del personal operativo, del administrador y del superadministrador. |
| Realización del informe Scrum | El informe recaba todo lo sucedido durante la entrega: el modo de trabajo del grupo, los problemas y soluciones hallados, las reuniones realizadas y el estado del tablero kanban. |

- **Reuniones realizadas:**

| Fecha | Hora | Duración | Miembros | Temas abordados |
|-------|------|----------|----------|-----------------|
| 10/12/2026 | 8:45 am | 1h 45min |  Carolina Andújar Pacheco, Pablo Julián Campoy Fernández, Marcos Fernández Marrero, Karim Hamdouchi, Damon Leonardo Keane, Jose Melero Carmona, Joaquín Morillo Zamorano  | Discusión general acerca del feedback recibido de la entrega anterior y de los aspectos a mejorar. Debate acerca de el modelo ideal de web de los varios propuestos por el grupo. El equipo decidió continuar realizando varios bocetos de web mientras que algunos miembros realizaban los cambios necesarios a la entrega anterior. Se acordó no finalizar la web hasta tener la versión definitiva de los diagramas para así luego no tener que hacer una gran cantidad de cambios, malgastando tiempo que pudieses ser invertido en otras tareas. |

- **Problemas encontrados:**

-> Constricciones de tiempo debido a la recepción tardía del feedback.

- **Soluciones aplicadas:**

-> División del trabajo eficiente. El equipo decidió continuar con la web todo lo posible usando solo los aspectos que sabían que no iban a ser modificados, dejando a completar los aspectos relacionados a los cambios que se debían realizar en la entrega 2 mientras que otros miembros se centraban en realizar dichos cambios a la mayor velocidad posible.

#### Enlace de Trello

[Tablero de la Entrega 3](https://trello.com/b/W36sujE8/invoiceh3)

#### Estado del tablero en el Sprint Planning 

![Tablero Sprint Planning](Tableros_Entrega3/SprintPlanningE3.png)

#### Estado del tablero en la Sprint Retrospective 

![Tablero Sprint Retrospective](Tableros_Entrega3/SprintRetrospectiveE3.png)
 
## 4. Problemas y riesgos 
 
| Sprint | Problema o riesgo | Estado |
|--------|-------------------|--------|
| 1 | Restricción temporal ajustada | Resuelto: El equipo fue capaz de adaptarse y continuar sin demasiada dificultad para llegar a los plazos establecidos. |
 
## 5. Valoración final 

• Qué se ha conseguido.

- Se ha conseguido finalizar el proyecto de forma satisfactoria, pudiendo obtener el producto final de la web que desea el cliente. En este sprint se ha podido documentar con éxito los patrones de diseño de la web, su manual de usuario completo, e incluso una implementación propia.

• Qué problemas se han encontrado.

- Escasez de tiempo para la realización en cascada de las tareas, por lo que el equipo tuvo que dividirse en paralelo parte del trabajo, cosa que fue complicada debido a que ciertas partes eran imposibles de terminar sin información de una tarea que estaba completando otro compañero, pero se resolvió haciendo las tareas de forma más genérica para concretarlas una vez teniendo todos los datos.

• Qué aspectos han funcionado bien.

- El equipo ha demostrado un alto grado de disciplina, compromiso y rigor en la ejecución de las tareas.

• Qué aspectos deberían mejorarse.

- El equipo debería realizar más reuniones para hablar de sus avances de manera formal, aunque si que es cierto que el equipo mantenía constantes chats para compartir avances y cuestiones, una reunión formal hubiese ayudado a solventar dudas antes.

## Imágenes de guía para los tableros

Adjunto imágenes con significados de las etiquetas de prioridad y de los círculos con iniciales para saber a qué alumno pertenecen

![Guía etiquetas prioridad](Tableros_Entrega3/GuiaPrioridadesTrello.png)

![Guía identificadores miembros](Tableros_Entrega3/GuiaPersonasTrello.png)
