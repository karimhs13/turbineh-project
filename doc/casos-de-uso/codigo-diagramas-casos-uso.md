# Código PlantUML de los diagramas de casos de uso

Proyecto TurbineH (sistema de facturación y seguimiento de cobros de Turbine) · Análisis y Diseño de Aplicaciones · Entrega 1 · Autor: José Melero Carmona

Este documento contiene el código PlantUML de cada uno de los 12 diagramas de `diagramas-casos-uso.pdf`. Cada bloque es **autónomo**: incluye su propio estilo (colores, fuentes y espaciado) y se puede copiar y renderizar por separado. Los identificadores `CU-xx` coinciden con `casos-uso-especificacion.md`.

## Cómo renderizar

- **En línea:** pega un bloque en <https://www.plantuml.com/plantuml> (o en cualquier editor compatible con PlantUML).
- **En local:** guarda el bloque como `diagrama.pu` y ejecuta `java -jar plantuml.jar -charset UTF-8 -tpng diagrama.pu` (o `-tsvg`).
- **En VS Code:** extensión *PlantUML* y vista previa con `Alt+D`.

## Convenciones del código

- `usecase "CU-xx\nNombre" as CUxx` define cada caso de uso; los actores usan `actorStyle awesome` y un color por rol.
- Herencia de actores (RB-01): `Lector <|-- Admin` y `Admin <|-- Super`.
- Los actores no humanos (Planificador, Servicio de mensajería, Pasarela de cobros, Sistema externo, Gestoría) se dibujan a la derecha invirtiendo la flecha (`CUxx <-- Actor`) o con `CUxx --> Actor` cuando el caso les entrega algo.
- `A ..> B : <<include>>`: A incluye siempre a B. `A ..> B : <<extend>>`: A amplía a B de forma condicional (la flecha apunta al caso base).

## Índice

1. [Actores del sistema y herencia de roles](#d00)
2. [Visión general: módulos funcionales y actores](#d01)
3. [M1 · Acceso y usuarios](#d02)
4. [M2 · Clientes y contactos](#d03)
5. [M3 · Suscripciones y tarifas](#d04)
6. [M4a · Facturación: creación, emisión y envío](#d05)
7. [M4b · Facturación: aprobaciones, rectificación y catálogos](#d06)
8. [M5 · Cobros y recordatorios](#d07)
9. [M6 · Trabajo diario](#d08)
10. [M7 · Informes y cierres](#d09)
11. [M8a · Administración del sistema](#d10)
12. [M8b · Integración por API y privacidad](#d11)

<a id="d00"></a>
## Diagrama 0. Actores del sistema y herencia de roles

**Casos de uso representados:** Actores del sistema

```plantuml
@startuml D00_actores
title Actores del sistema y herencia de roles
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
top to bottom direction
actor "Superadministrador" as Super #C3A6F4
actor "Administrador" as Admin #F4A6A6
actor "Personal operativo\n(Lector)" as Lector #9FD8CB
actor "Planificador\ndel sistema" as Plan #E3E3E3
actor "Servicio de\nmensajería" as Msg #FFE9A8
actor "Pasarela de cobros\n(simulada)" as Cobros #BFE3F5
actor "Sistema externo\n(API)" as Ext #D5E8C0
actor "Gestoría" as Gest #F9D5E5
Lector <|-- Admin
Admin <|-- Super
Lector -[hidden]down- Plan
Lector -[hidden]down- Msg
Lector -[hidden]down- Cobros
Lector -[hidden]down- Ext
Lector -[hidden]down- Gest
Plan -[hidden]right- Msg
Msg -[hidden]right- Cobros
Cobros -[hidden]right- Ext
Ext -[hidden]right- Gest
note right of Super
  Configuración, auditoría,
  salud y copias de seguridad
end note
note right of Admin
  Usuarios, aprobaciones, informes,
  cierres y rectificativas
end note
note right of Lector
  Opera solo sobre los clientes
  que tiene asignados
end note
legend bottom
  <b>Actores humanos</b>: herencia Superadministrador ⊃ Administrador ⊃ Personal operativo (Lector) (RB-01).
  <b>No humanos</b>: Planificador, Servicio de mensajería (A-12), Pasarela de cobros (A-14) y Sistema externo (API).
  La Gestoría (A-06) solo recibe paquetes de exportación. El cliente de TurbineH no usa la aplicación.
endlegend
@enduml
```

<a id="d01"></a>
## Diagrama 1. Visión general: módulos funcionales y actores

**Casos de uso representados:** Módulos M1 a M8

```plantuml
@startuml D01_vision_general
title Visión general: módulos funcionales y actores
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Personal operativo\n(Lector)" as Lector #9FD8CB
actor "Administrador" as Admin #F4A6A6
actor "Superadministrador" as Super #C3A6F4
actor "Planificador\ndel sistema" as Plan #E3E3E3
actor "Servicio de\nmensajería" as Msg #FFE9A8
actor "Pasarela de cobros\n(simulada)" as Cobros #BFE3F5
actor "Sistema externo\n(API)" as Ext #D5E8C0
actor "Gestoría" as Gest #F9D5E5
Lector <|-- Admin
Admin <|-- Super
rectangle "Sistema de facturación y cobros TurbineH" {
  usecase "M1 Acceso y usuarios\nCU-01 a CU-04" as M1
  usecase "M2 Clientes y contactos\nCU-05 a CU-13" as M2
  usecase "M3 Suscripciones y tarifas\nCU-14 a CU-19" as M3
  usecase "M4 Facturación\nCU-20 a CU-32" as M4
  usecase "M5 Cobros\nCU-33 a CU-37" as M5
  usecase "M6 Trabajo diario\nCU-38 a CU-40" as M6
  usecase "M7 Informes y cierres\nCU-41 a CU-45" as M7
  usecase "M8 Administración e integración\nCU-46 a CU-54" as M8
}
Lector --> M1
Lector --> M2
Lector --> M3
Lector --> M4
Lector --> M5
Lector --> M6
Admin --> M7
Super --> M8
M4 <-- Plan
M5 <-- Plan
M4 <-- Msg
M5 <-- Cobros
M7 <-- Gest
M8 <-- Ext
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  M1…M8 = módulos de la sección «Índice de casos de uso». Cada módulo se detalla
  en un diagrama propio.
endlegend
@enduml
```

<a id="d02"></a>
## Diagrama 2. M1 · Acceso y usuarios

**Casos de uso representados:** CU-01, CU-02, CU-03, CU-04

```plantuml
@startuml D02_acceso_usuarios
title M1 · Acceso y usuarios
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Personal operativo\n(Lector)" as Lector #9FD8CB
actor "Administrador" as Admin #F4A6A6
actor "Servicio de\nmensajería" as Msg #FFE9A8
Lector <|-- Admin
rectangle "Acceso y usuarios" {
  usecase "CU-01\nIniciar sesión" as CU01
  usecase "CU-02\nRecuperar contraseña" as CU02
  usecase "CU-03\nGestionar usuarios\ninternos" as CU03
  usecase "CU-04\nAsignar y delegar\nclientes" as CU04
}
Lector --> CU01
Lector --> CU02
Admin --> CU03
Admin --> CU04
CU02 --> Msg
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  Herencia de actores (RB-01): Superadministrador ⊃ Administrador ⊃ Personal
  operativo (Lector). Un caso asociado a un rol lo puede ejecutar también el rol
  que hereda de él.
endlegend
@enduml
```

<a id="d03"></a>
## Diagrama 3. M2 · Clientes y contactos

CU-09 permite varios contactos activos y asigna el rol de cada uno dentro de la empresa.

**Casos de uso representados:** CU-05, CU-06, CU-07, CU-08, CU-09, CU-10, CU-11, CU-12, CU-13

```plantuml
@startuml D03_clientes_contactos
title M2 · Clientes y contactos
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Personal operativo\n(Lector)" as Lector #9FD8CB
actor "Administrador" as Admin #F4A6A6
Lector <|-- Admin
rectangle "Clientes y contactos" {
  usecase "CU-05\nRegistrar cliente" as CU05
  usecase "CU-06\nDetectar cliente\nduplicado" as CU06
  usecase "CU-07\nFusionar o reactivar\nficha de cliente" as CU07
  usecase "CU-08\nModificar cliente y\netiquetas" as CU08
  usecase "CU-09\nGestionar personas de\ncontacto" as CU09
  usecase "CU-10\nImportar clientes\ndesde CSV" as CU10
  usecase "CU-11\nBuscar y filtrar" as CU11
  usecase "CU-12\nConsultar ficha e\nhistorial del cliente" as CU12
  usecase "CU-13\nGestionar comentarios\ny adjuntos" as CU13
}
Lector --> CU05
Lector --> CU08
Lector --> CU09
Lector --> CU10
Lector --> CU11
Lector --> CU12
Lector --> CU13
Admin --> CU07
CU05 ..> CU06 : <<include>>
CU10 ..> CU06 : <<include>>
CU07 ..> CU06 : <<extend>>
CU13 ..> CU12 : <<extend>>
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  Herencia de actores (RB-01): Superadministrador ⊃ Administrador ⊃ Personal
  operativo (Lector). Un caso asociado a un rol lo puede ejecutar también el rol
  que hereda de él.
  CU-06 no tiene actor directo: lo incluyen el alta (CU-05) y la importación
  (CU-10); CU-07 lo amplía cuando hay duplicado.
endlegend
@enduml
```

<a id="d04"></a>
## Diagrama 4. M3 · Suscripciones y tarifas

**Casos de uso representados:** CU-14, CU-15, CU-16, CU-17, CU-18, CU-19, CU-26

```plantuml
@startuml D04_suscripciones_tarifas
title M3 · Suscripciones y tarifas
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Personal operativo\n(Lector)" as Lector #9FD8CB
actor "Administrador" as Admin #F4A6A6
actor "Superadministrador" as Super #C3A6F4
Lector <|-- Admin
Admin <|-- Super
rectangle "Suscripciones y tarifas" {
  usecase "CU-14\nGestionar suscripción\ndel cliente" as CU14
  usecase "CU-15\nCalcular prorrateo" as CU15
  usecase "CU-16\nPausar y reanudar\nsuscripción" as CU16
  usecase "CU-17\nRegistrar baja del\ncliente" as CU17
  usecase "CU-18\nGestionar tramos y\ntarifas" as CU18
  usecase "CU-19\nRevisar tramo anual" as CU19
  usecase "CU-26\nSolicitar aprobación" as CU26
}
Lector --> CU14
Lector --> CU16
Lector --> CU17
Admin --> CU19
Super --> CU18
Lector --> CU26
CU14 ..> CU15 : <<include>>
CU16 ..> CU15 : <<include>>
CU26 ..> CU14 : <<extend>>
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  Herencia de actores (RB-01): Superadministrador ⊃ Administrador ⊃ Personal
  operativo (Lector). Un caso asociado a un rol lo puede ejecutar también el rol
  que hereda de él.
  CU-26 (solicitar aprobación) amplía la gestión de la suscripción cuando el
  descuento supera el umbral; se especifica en el módulo de facturación.
endlegend
@enduml
```

<a id="d05"></a>
## Diagrama 5. M4a · Facturación: creación, emisión y envío

CU-23 y CU-24 distinguen la entrega del PDF del aviso complementario por WhatsApp simulado tras un rebote. Se conserva el resultado de cada destinatario.

**Casos de uso representados:** CU-20, CU-21, CU-22, CU-23, CU-24, CU-25, CU-29, CU-26

```plantuml
@startuml D05_facturacion_emision
title M4a · Facturación: creación, emisión y envío
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Personal operativo\n(Lector)" as Lector #9FD8CB
actor "Planificador\ndel sistema" as Plan #E3E3E3
actor "Servicio de\nmensajería" as Msg #FFE9A8
rectangle "Facturación: creación, emisión y envío" {
  usecase "CU-20\nCrear factura puntual" as CU20
  usecase "CU-21\nValidar y\nprevisualizar factura" as CU21
  usecase "CU-22\nEmitir factura" as CU22
  usecase "CU-23\nEnviar factura al\ncliente" as CU23
  usecase "CU-24\nGestionar fallo de\nentrega" as CU24
  usecase "CU-25\nGenerar facturas\nrecurrentes del mes" as CU25
  usecase "CU-29\nConsultar factura y\ndescargar PDF" as CU29
  usecase "CU-26\nSolicitar aprobación" as CU26
}
Lector --> CU20
Lector --> CU22
Lector --> CU24
Lector --> CU29
Lector --> CU26
CU25 <-- Plan
CU23 --> Msg
CU20 ..> CU21 : <<include>>
CU22 ..> CU21 : <<include>>
CU22 ..> CU23 : <<include>>
CU25 ..> CU22 : <<include>>
CU24 ..> CU23 : <<extend>>
CU26 ..> CU22 : <<extend>>
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  CU-23 envía la factura mediante el actor Servicio de mensajería; CU-26 amplía la
  emisión cuando el importe supera el umbral (RB-07, RB-16).
endlegend
@enduml
```

<a id="d06"></a>
## Diagrama 6. M4b · Facturación: aprobaciones, rectificación y catálogos

**Casos de uso representados:** CU-26, CU-27, CU-28, CU-22, CU-30, CU-31, CU-32, CU-20

```plantuml
@startuml D06_facturacion_control
title M4b · Facturación: aprobaciones, rectificación y catálogos
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Personal operativo\n(Lector)" as Lector #9FD8CB
actor "Administrador" as Admin #F4A6A6
Lector <|-- Admin
rectangle "Facturación: aprobaciones, rectificación y catálogos" {
  usecase "CU-26\nSolicitar aprobación" as CU26
  usecase "CU-27\nResolver solicitud de\naprobación" as CU27
  usecase "CU-28\nRectificar o anular\nfactura" as CU28
  usecase "CU-30\nGestionar catálogo de\nconceptos y categorías" as CU30
  usecase "CU-31\nGestionar presupuestos" as CU31
  usecase "CU-32\nImportar facturas\nhistóricas" as CU32
  usecase "CU-20\nCrear factura puntual" as CU20
  usecase "CU-22\nEmitir factura" as CU22
}
Lector --> CU26
Lector --> CU31
Admin --> CU27
Admin --> CU28
Admin --> CU30
Admin --> CU32
CU28 ..> CU26 : <<include>>
CU28 ..> CU22 : <<include>>
CU31 ..> CU20 : <<extend>>
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  Herencia de actores (RB-01): Superadministrador ⊃ Administrador ⊃ Personal
  operativo (Lector). Un caso asociado a un rol lo puede ejecutar también el rol
  que hereda de él.
  CU-27 resuelve las solicitudes creadas en CU-26. CU-20 y CU-22 se especifican en
  M4a; aquí aparecen como casos con los que se relacionan las rectificativas y los
  presupuestos.
endlegend
@enduml
```

<a id="d07"></a>
## Diagrama 7. M5 · Cobros y recordatorios

CU-35 deriva una coincidencia ambigua a CU-36 y genera una alerta interna de CU-39. El movimiento sigue pendiente hasta su revisión.

**Casos de uso representados:** CU-33, CU-34, CU-35, CU-36, CU-37, CU-26

```plantuml
@startuml D07_cobros
title M5 · Cobros y recordatorios
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Personal operativo\n(Lector)" as Lector #9FD8CB
actor "Administrador" as Admin #F4A6A6
actor "Planificador\ndel sistema" as Plan #E3E3E3
actor "Servicio de\nmensajería" as Msg #FFE9A8
actor "Pasarela de cobros\n(simulada)" as Cobros #BFE3F5
Lector <|-- Admin
rectangle "Cobros y recordatorios" {
  usecase "CU-33\nEnviar recordatorios\nde pago" as CU33
  usecase "CU-34\nPausar recordatorios\nde una factura" as CU34
  usecase "CU-35\nRegistrar cobros\nrecibidos" as CU35
  usecase "CU-36\nConciliar cobro\nmanualmente" as CU36
  usecase "CU-37\nDeclarar deuda\nincobrable" as CU37
  usecase "CU-26\nSolicitar aprobación" as CU26
}
Lector --> CU34
Lector --> CU36
Admin --> CU37
CU33 <-- Plan
CU33 --> Msg
CU35 <-- Cobros
CU34 ..> CU33 : <<extend>>
CU36 ..> CU35 : <<extend>>
CU37 ..> CU26 : <<include>>
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  Herencia de actores (RB-01): Superadministrador ⊃ Administrador ⊃ Personal
  operativo (Lector). Un caso asociado a un rol lo puede ejecutar también el rol
  que hereda de él.
  CU-36 amplía el registro automático cuando la coincidencia es ambigua (RB-23);
  CU-37 exige aprobación (CU-26 / CU-27).
endlegend
@enduml
```

<a id="d08"></a>
## Diagrama 8. M6 · Trabajo diario

La bandeja de CU-39 da acceso al movimiento pendiente de conciliación. Si hay varias carteras o no existe un responsable único, la alerta se deriva a administración con acceso autorizado y revisión manual auditada.

**Casos de uso representados:** CU-38, CU-39, CU-40, CU-34

```plantuml
@startuml D08_trabajo_diario
title M6 · Trabajo diario
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Personal operativo\n(Lector)" as Lector #9FD8CB
rectangle "Trabajo diario" {
  usecase "CU-38\nConsultar pantalla de\ntrabajo diario" as CU38
  usecase "CU-39\nGestionar\nnotificaciones\ninternas" as CU39
  usecase "CU-40\nGestionar incidencias\nde facturación" as CU40
  usecase "CU-34\nPausar recordatorios\nde una factura" as CU34
}
Lector --> CU38
Lector --> CU39
Lector --> CU40
Lector --> CU34
CU34 ..> CU40 : <<extend>>
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  CU-34 (pausar recordatorios) se especifica en el módulo de cobros; CU-40 puede
  pausarlos si la incidencia afecta al cobro (FR-83).
endlegend
@enduml
```

<a id="d09"></a>
## Diagrama 9. M7 · Informes y cierres

**Casos de uso representados:** CU-41, CU-42, CU-43, CU-44, CU-45

```plantuml
@startuml D09_informes_cierres
title M7 · Informes y cierres
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Personal operativo\n(Lector)" as Lector #9FD8CB
actor "Administrador" as Admin #F4A6A6
actor "Superadministrador" as Super #C3A6F4
actor "Gestoría" as Gest #F9D5E5
Lector <|-- Admin
Admin <|-- Super
rectangle "Informes y cierres" {
  usecase "CU-41\nConsultar dashboard\nfinanciero" as CU41
  usecase "CU-42\nGestionar objetivos de\nfacturación y cobro" as CU42
  usecase "CU-43\nGenerar y exportar\ninformes" as CU43
  usecase "CU-44\nCerrar y reabrir\nperiodo" as CU44
  usecase "CU-45\nGenerar paquete para\nla gestoría" as CU45
}
Admin --> CU41
Admin --> CU42
Lector --> CU43
Admin --> CU44
Admin --> CU45
CU45 --> Gest
CU43 ..> CU41 : <<extend>>
Super --> CU44
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  Herencia de actores (RB-01): Superadministrador ⊃ Administrador ⊃ Personal
  operativo (Lector). Un caso asociado a un rol lo puede ejecutar también el rol
  que hereda de él.
  La reapertura de un periodo (CU-44) la autoriza el Superadministrador (RB-08).
  La Gestoría solo recibe el paquete (A-06).
endlegend
@enduml
```

<a id="d10"></a>
## Diagrama 10. M8a · Administración del sistema

**Casos de uso representados:** CU-46, CU-47, CU-48, CU-49, CU-50, CU-51

```plantuml
@startuml D10_administracion
title M8a · Administración del sistema
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Administrador" as Admin #F4A6A6
actor "Superadministrador" as Super #C3A6F4
actor "Servicio de\nmensajería" as Msg #FFE9A8
Admin <|-- Super
rectangle "Administración del sistema" {
  usecase "CU-46\nConfigurar parámetros\ndel sistema y datos\ndel emisor" as CU46
  usecase "CU-47\nConfigurar alertas y\ncalendario laboral" as CU47
  usecase "CU-48\nGestionar plantillas\nde notificación" as CU48
  usecase "CU-49\nConsultar auditoría" as CU49
  usecase "CU-50\nSupervisar salud del\nsistema y ejecuciones" as CU50
  usecase "CU-51\nGestionar copias de\nseguridad y\nrestauración" as CU51
}
Super --> CU46
Admin --> CU47
Admin --> CU48
Super --> CU49
Super --> CU50
Super --> CU51
CU48 --> Msg
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  Herencia: Superadministrador ⊃ Administrador. El Servicio de mensajería entrega
  los correos de prueba de las plantillas (CU-48).
endlegend
@enduml
```

<a id="d11"></a>
## Diagrama 11. M8b · Integración por API y privacidad

CU-54 requiere una solicitud documentada y acota los datos a anonimizar. La baja comercial de CU-17 mantiene el recobro de deuda pendiente.

**Casos de uso representados:** CU-52, CU-53, CU-54

```plantuml
@startuml D11_api_privacidad
title M8b · Integración por API y privacidad
left to right direction
skinparam actorStyle awesome
skinparam shadowing false
skinparam defaultFontName Arial
skinparam dpi 110
skinparam roundCorner 14
skinparam ranksep 28
skinparam nodesep 18
skinparam ArrowColor #2B5C8A
skinparam ArrowFontColor #1F3B57
skinparam ArrowFontSize 11
skinparam ActorBorderColor #2B5C8A
skinparam ActorFontColor #1F3B57
skinparam UsecaseBackgroundColor #DCEBFA
skinparam UsecaseBorderColor #2B5C8A
skinparam UsecaseFontColor #1F3B57
skinparam UsecaseFontSize 12
skinparam RectangleBackgroundColor #F7FAFD
skinparam RectangleBorderColor #2B5C8A
skinparam RectangleFontColor #1F3B57
skinparam NoteBackgroundColor #FFF8DC
skinparam NoteBorderColor #C9A227
skinparam NoteFontColor #1F3B57
skinparam LegendBackgroundColor #FFF8DC
skinparam LegendBorderColor #C9A227
skinparam LegendFontColor #1F3B57
skinparam TitleFontColor #1F3B57
skinparam TitleFontSize 18
actor "Administrador" as Admin #F4A6A6
actor "Sistema externo\n(API)" as Ext #D5E8C0
rectangle "Integración por API y privacidad" {
  usecase "CU-52\nConsultar deuda de un\ncliente por API" as CU52
  usecase "CU-53\nRecibir solicitud de\nbaja por API" as CU53
  usecase "CU-54\nAnonimizar datos\npersonales de un\ncliente" as CU54
}
Admin --> CU54
CU52 <-- Ext
CU53 <-- Ext
legend bottom
  <b>Notación</b>: línea continua = asociación; discontinua = «include» / «extend».
  CU-xx = identificador en casos-uso-especificacion.md
  CU-53 se resuelve con la misma lógica de baja que CU-17 (detiene la recurrencia
  y mantiene el recobro, Q-02).
endlegend
@enduml
```
