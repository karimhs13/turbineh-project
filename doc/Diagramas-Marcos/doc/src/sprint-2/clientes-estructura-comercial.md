# Sprint 2 · Parte 2: clientes y estructura comercial

Versión 0.1, 5 de noviembre de 2026. Modelo de dominio preliminar para revisar con el equipo.

## 1. Base documental y alcance

Se ha consultado la guía operativa local `recursos/DesApl-26-GrupoA-Guía operativa-v1.0.pdf`: apartados 1.4 (fuentes, decisiones y suposiciones), 2.2 (coherencia y trazabilidad), 5.2 (fuentes editables) y 7.1–7.6 (diseño). La guía exige para la Entrega 2 clases, modelo físico E-R, secuencias y arquitectura/componentes; este modelo de dominio es un paso preliminar hacia el diagrama de clases. La guía no prescribe el orden concreto propuesto en los mensajes del equipo.

Fuentes del repositorio utilizadas:

- **Requisitos:** `origin/requisitos-pablo:Requisitos_template_v2.md`, commit `22594b06853d8f9d450504b3c084ee997b7f4603`, de 22 de octubre de 2026. Se usan las tablas reales de requisitos, no los ejemplos comentados de la plantilla.
- **Casos de uso:** `casos-uso-especificacion.md`, en `main`, commit consultado `645ce03`. Casos centrales CU-05 a CU-13; dependencias CU-04, CU-14 y CU-54.
- **Diagramas de casos de uso:** `codigo-diagramas-casos-uso.md`, módulo M2.

**Límite de actualización:** se intentaron `git fetch origin` y `git pull --ff-only`, pero ambos fallaron con `Could not resolve host: github.com`. Por tanto, estas son las versiones disponibles localmente, no una confirmación del estado remoto actual. Los casos de uso mencionan `requisitos_finales.md`; no se encontró ese nombre en los archivos ni en el historial local consultado. La rama de requisitos sí contiene los FR, RB y A citados por esos casos. Falta confirmar si el archivo citado fue renombrado o está en cambios remotos posteriores.

El alcance comprende la identidad comercial y fiscal de empresas ya cliente, sus personas de contacto, clasificación y responsabilidad interna. No se añaden oportunidades, campañas, embudos de venta ni una jerarquía de grupos empresariales. El modelo no identifica «estructura comercial» con un CRM.

## 2. Diagrama principal

Fuente PlantUML editable: [clientes-estructura-comercial.puml](clientes-estructura-comercial.puml).

```mermaid
classDiagram
direction TB
class Cliente {
  identificador
  nombreComercial
  sector
  ubicacionOperativa
  monedaAcordada
  estadoOperativo
  fechaAlta
}
class DatosFiscales {
  razonSocial
  identificadorFiscal
  domicilioFiscal
  paisFiscal
}
class Contacto {
  identificador
  nombre
  correo
  telefono
  idiomaPreferido
}
class VinculoContacto {
  funciones
  activo
}
class Etiqueta {
  identificador
  nombre
}
class AsignacionCliente {
  tipo
  fechaInicio
  fechaFin
}
class UsuarioInterno {
  identificador
  nombre
}
class EventoCliente {
  fechaHora
  tipo
  descripcion
}
Cliente "1" *-- "1" DatosFiscales : tiene
Cliente "0..*" -- "0..*" Etiqueta : se clasifica con
Cliente "1" -- "1..*" VinculoContacto : mantiene
Contacto "1" -- "0..*" VinculoContacto : participa en
Cliente "1" -- "0..*" AsignacionCliente : tiene
UsuarioInterno "1" -- "0..*" AsignacionCliente : recibe
Cliente "1" -- "0..*" EventoCliente : tiene historial
UsuarioInterno "0..1" -- "0..*" EventoCliente : origina
```

Es un modelo conceptual: no se fijan claves foráneas, tablas, tipos SQL ni métodos CRUD. La guía pide operaciones cuando corresponda en el diagrama de clases de la entrega; se incorporarán al refinar este modelo. Los identificadores distinguen entidades del negocio y no imponen todavía su implementación.

## 3. Qué representa cada clase

| Clase | Responsabilidad y motivo |
|---|---|
| Cliente | Representa la empresa cliente y sus datos operativos. El nombre comercial se diferencia de la razón social. Sector y ubicación permiten filtrar; la moneda recoge el acuerdo de facturación. |
| DatosFiscales | Objeto de valor exclusivo de la ficha: razón social, identificador y domicilio fiscales y país. Puede contener campos pendientes al dar de alta. La composición expresa pertenencia al cliente; no implica borrar documentos históricos. |
| Contacto | Identifica a la persona, que puede relacionarse con varias empresas. No es un usuario de la aplicación. |
| VinculoContacto | Relaciona una persona con una empresa. Guarda sus funciones y si la relación está activa. Evita duplicar a la persona o imponerle la misma función en todas las empresas. |
| Etiqueta | Clasificación operativa flexible, por ejemplo «estratégico» o «beta». Un cliente puede tener varias y una etiqueta utilizarse en varios clientes. No cambia estados contables. |
| AsignacionCliente | Relación temporal entre cliente y usuario responsable. Distingue la asignación principal de las delegaciones y permite conservar asignaciones anteriores. |
| UsuarioInterno | Referencia compartida con la parte 1. Aquí solo se muestran los datos necesarios para reconocer responsables y autores, sin redefinir cuentas, roles o autenticación. |
| EventoCliente | Entrada de la cronología de negocio: alta, reasignación, cambio relevante, reactivación u otros hechos procedentes de módulos relacionados. No equivale al registro completo de auditoría. |

## 4. Multiplicidades y reglas

| Relación o regla | Interpretación |
|---|---|
| Cliente–DatosFiscales: 1 a 1 | Existe un bloque fiscal por ficha; sus campos pueden estar incompletos. No significa que toda alta esté fiscalmente validada. |
| Cliente–VinculoContacto: 1 a 1..* | La ficha registrada sigue CU-05, que pide al menos un contacto. La edición provisional antes de guardar queda fuera de esta multiplicidad. |
| Contacto–VinculoContacto: 1 a 0..* | Cada vínculo identifica una persona; una misma persona puede vincularse a varias empresas. Se permiten fichas sin vínculos actuales para conservar trazabilidad. |
| Funciones del vínculo | Conjunto no vacío de contratación, facturación e impagos. Permitir varias funciones por vínculo es una decisión preliminar: una persona puede cubrir más de una función en una empresa. |
| Cliente activo | Debe conservar al menos un vínculo de facturación activo. No se permite desactivar el último, según CU-09 y RB-05. |
| Vigencia de contactos | Se propone desactivar el vínculo con una empresa sin afectar a sus vínculos con otras. Este alcance contextual debe validarse con el equipo; si se necesita desactivación global se añadirá por separado. |
| Asignaciones | Cada asignación corresponde exactamente a un cliente y un usuario. Puede haber muchas históricas o delegadas; se propone como máximo una principal vigente por cliente. Se permite no tener principal vigente por la desasignación de CU-04. |
| Delegación | Tiene fecha de fin obligatoria y no sustituye la asignación principal. El acceso delegado caduca al terminar; el registro histórico se conserva. |
| Autor del evento | Puede haber un usuario o ninguno cuando lo origine un proceso automático. Su origen automático deberá identificarse en el refinamiento. |
| Duplicados | El identificador fiscal sirve para advertir coincidencias, no para fusionar automáticamente ni para imponer ya una unicidad física que impediría los escenarios de CU-06. La identificación depende también del país. |
| Conservación | Modificar datos fiscales o contactos no cambia las facturas emitidas ni los destinatarios registrados en envíos anteriores. |
| Estados | Se separan el estado operativo de la ficha, las etiquetas y los estados de suscripciones y facturas. El catálogo y las transiciones se cerrarán con las otras partes. |

## 5. Trazabilidad

Los identificadores de esta tabla pertenecen a la rama de requisitos citada en el apartado 1. No deben mezclarse con los FR de `doc/src/requisitos.md`, que utiliza otra numeración.

| Necesidad | Requisitos y decisiones | Casos de uso | Soporte en el diseño |
|---|---|---|---|
| Identidad comercial y fiscal internacional | FR-02, FR-46, NFR-35 | CU-05, CU-08 | Cliente y DatosFiscales; mínimos de alta y de activación distintos. |
| Clasificación por sector, ubicación y etiquetas | FR-04, FR-82, RB-31 | CU-08, CU-11 | Atributos sector y ubicación; relación muchos a muchos con Etiqueta. |
| Contactos compartidos y funciones | FR-45, A-10, RB-05 | CU-05, CU-09 | Contacto y VinculoContacto; restricción sobre el último contacto de facturación. |
| Detección, fusión y reactivación | FR-56, RB-19 | CU-06, CU-07 | Identificador fiscal, estado y cronología. La operación administrativa se diseñará en servicios y secuencias. |
| Responsables, delegación y ámbito de acceso | FR-03, FR-73, RB-29, NFR-04 | CU-04 | AsignacionCliente y UsuarioInterno; la autorización se comprueba en arquitectura y servicios. |
| Ficha e historial | FR-16, FR-31, FR-75 | CU-12 | EventoCliente y referencias futuras a los hechos de facturación y suscripción. Auditoría transversal separada. |
| Importación | FR-35, FR-70 | CU-10 | Reutiliza las mismas entidades y validaciones; lote y resultados por fila se añadirán en una vista de soporte. |
| Favoritos y vistas guardadas | FR-04, FR-69 | CU-11 | Preferencias del usuario; no son etiquetas globales de Cliente. Se detallarán en el refinamiento. |
| Comentarios y archivos | FR-39, FR-84, FR-85, RB-32 | CU-13 | Entidades de soporte Comentario y Adjunto con autor y permisos, pendientes de la vista complementaria. |
| Histórico de envíos | FR-45, FR-59, RB-13 | CU-09; relación con CU-23 | El módulo de comunicaciones guardará una copia de los datos del destinatario usados, además del vínculo al contacto. |
| Privacidad y conservación | RB-10, RB-28, A-16 | CU-54 | Anonimización controlada de datos operativos; conservación de documentos y auditoría según las reglas especificadas. |

## 6. Límites con las demás partes y refinamiento

Suscripción, Factura y Comunicación se conectarán con Cliente cuando se integren los modelos del equipo. Sus precios, estados, importes, líneas y entregas se definen en sus respectivas partes. La moneda acordada del cliente no sustituye a la moneda propia de cada factura. Un evento de historial puede referenciar uno de esos hechos, pero no duplicar sus datos completos ni convertirse en la fuente de cálculo de deuda.

El siguiente refinamiento debe incorporar una vista complementaria para comentarios, adjuntos, lotes de importación y preferencias de consulta; identificar operaciones y responsabilidades; y conectar sus secuencias con autorización, auditoría y comunicaciones. La concurrencia de FR-74 se concretará al diseñar la persistencia. No se añaden por defecto clases como pantalla, gestor o repositorio a este primer modelo de dominio.

Decisiones pendientes del equipo:

1. Confirmar la versión remota vigente de requisitos y sustituir la referencia provisional de este documento si procede.
2. Validar una única asignación principal vigente y la posibilidad de varias delegaciones concurrentes.
3. Validar varias funciones y la desactivación por vínculo de contacto.
4. Acordar mínimos fiscales, estados de ficha y tratamiento del contacto mínimo tras una anonimización. La regla de contacto mínimo se aplica al alta ordinaria y al uso activo; su excepción de conservación histórica requiere diseño explícito con CU-54.
5. Confirmar si sector y ubicación siguen siendo campos o requieren catálogos administrables. Los requisitos actuales no justifican todavía crear entidades independientes para ellos.

## 7. Comprobación respecto a la guía

Este artefacto aporta clases conceptuales, atributos, asociaciones, multiplicidades y una composición justificada. Las decisiones propias están identificadas y existe trazabilidad a requisitos y casos de uso. No completa por sí solo la Entrega 2: faltan el refinamiento de clases y operaciones, la arquitectura/componentes, el E-R físico, las secuencias y los documentos de seguimiento del equipo.
