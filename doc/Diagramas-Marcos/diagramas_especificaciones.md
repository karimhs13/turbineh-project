# Diseño Técnico y Arquitectónico del Sistema — Proyecto TurbineH (Global 7 Módulos)

## 0. Visión General y Delimitación de Responsabilidades

El diseño global de **TurbineH** se articula sobre los **7 módulos funcionales** acordados por el equipo. Para permitir el desarrollo paralelo y evitar solapamientos de entidades o lógica de negocio entre integrantes, cada módulo posee en exclusiva sus tablas y clases núcleo y expone contratos explícitos (interfaces y fachadas) hacia el resto del sistema.

| Módulo | Responsabilidad Principal | Entidades / Tablas Núcleo | Contrato Expuesto (Interfaz / Fachada) |
| :--- | :--- | :--- | :--- |
| **P1. Seguridad y Auditoría** | Autenticación, control de acceso RBAC y registro inmutable de trazabilidad. | `USUARIO`, `ROL`, `PERMISO`, `USUARIO_ROL`, `ROL_PERMISO`, `REGISTRO_AUDITORIA` | `ISeguridadAcceso` / `ServicioAuditoria` |
| **P2. Clientes y Comercial** | Gestión de datos fiscales, contactos y segmentación comercial. | `CLIENTE`, `CONTACTO_CLIENTE`, `SEGMENTO`, `CLIENTE_SEGMENTO` | `IClientes` |
| **P3. Suscripciones y Tarifas** | Catálogo de planes recurrentes, tarifas vigentes y cálculo de prorrateos. | `PLAN`, `TARIFA`, `PLAN_TARIFA`, `SUSCRIPCION` | `ISuscripciones` |
| **P4. Facturación y Contabilidad** | Ciclo de vida de presupuestos y facturas, series, rectificativas y sellado PDF. | `SERIE_FACTURACION`, `CATEGORIA_FACTURA`, `CONCEPTO_CATALOGO`, `PRESUPUESTO`, `FACTURA`, `LINEA_FACTURA`, `DOCUMENTO_LEGAL_PDF` | `IFacturacion` / `FacturacionFacade` |
| **P5. Pagos y Conciliación** | Integración con pasarelas, conciliación de cobros e incidencias/impagos. | `COBRO`, `CONCILIACION_PAGO`, `INCIDENCIA_COBRO` | `IPagosConciliacion` |
| **P6. Operativa y Aprobaciones** | Flujos de autorización supervisada y extracción de KPIs financieros. | `SOLICITUD_APROBACION` | `IOperativaAPI` / `OperativaDiariaFacade` |
| **P7. Automatización y Config** | Parámetros globales del emisor, tareas batch (cron) y motor de notificaciones. | `CONFIGURACION_EMISOR`, `TAREA_PROGRAMADA`, `NOTIFICACION` | `IAutomatizacionConfig` / `GestorEventosDominio` |

---

## 1. Diagrama Físico Entidad-Relación

### En qué consiste

Representa la estructura física completa de la base de datos relacional de **TurbineH** (**28 tablas** totalmente conectadas entre los 7 módulos), detallando columnas, tipos de datos concretos de Oracle Database, obligatoriedad (`NOT NULL`), claves primarias (`PK`), claves foráneas (`FK`), restricciones de unicidad (`UK`) y cardinalidades mediante notación **Ingeniería de la Información (Crow's Foot)**. Se entrega tanto en código **PlantUML** como en script **DDL SQL** unificado para su importación directa en **Oracle SQL Data Modeler**.

### Especificación Técnica

* **Normalización en Tercera Forma Normal (3FN):** Se eliminan dependencias transitivas separando catálogos (`CONCEPTO_CATALOGO`, `CATEGORIA_FACTURA`, `SEGMENTO`) y parámetros globales de las entidades transaccionales.
* **Resolución de relaciones muchos a muchos ($N:M$):** Todas las relaciones $N:M$ (`USUARIO_ROL`, `ROL_PERMISO`, `CLIENTE_SEGMENTO`, `PLAN_TARIFA` y `CONCILIACION_PAGO`) se materializan como tablas asociativas cuya **clave primaria es compuesta** por las claves primarias de las tablas padre.
* **Identificación débil y composición:** `LINEA_FACTURA` emplea clave primaria compuesta `(id_factura, num_linea)` al carecer de identidad propia fuera de su factura cabecera.
* **Integridad referencial y unicidad condicional:** `DOCUMENTO_LEGAL_PDF` mantiene una cardinalidad `1:0..1` con `FACTURA` mediante restricción `UNIQUE` sobre `id_factura`. En `FACTURA`, la restricción `UNIQUE (numero_correlativo)` permite múltiples valores `NULL` para borradores y garantiza unicidad estricta en cuanto la factura se emite y recibe número correlativo.
* **Cohesión total del esquema (0 entidades aisladas):** Las 28 tablas están vinculadas mediante claves foráneas explícitas, integrando los parámetros de configuración del emisor (`CONFIGURACION_EMISOR`) y las tareas automáticas (`TAREA_PROGRAMADA`) tanto con `USUARIO` (responsable/auditoría) como con `FACTURA` (emisor fiscal y origen de facturación por lotes).

### Justificación de Diseño

* **Integración de `CONFIGURACION_EMISOR` y `TAREA_PROGRAMADA` en el modelo:** Aunque en despliegues monotenant estas tablas pueden operar de forma transversal, vincular `CONFIGURACION_EMISOR` (`1:N` hacia `FACTURA` y `0..1:N` desde `USUARIO`) y `TAREA_PROGRAMADA` (`0..1:N` hacia `FACTURA` y `1:N` desde `USUARIO`) evita entidades aisladas ("islas") en el modelo conceptual/lógico y aporta trazabilidad real: permite identificar qué configuración fiscal respalda cada factura emitida, qué facturas fueron generadas automáticamente por un proceso *batch* (`id_tarea_origen`) frente a las creadas manualmente, y qué administrador gestiona cada parámetro o tarea.
* **Tabla intermedia `CONCILIACION_PAGO` ($N:M$):** En lugar de incluir `id_factura` como clave foránea directa en `COBRO`, se modela una tabla asociativa con `importe_conciliado`, permitiendo que un mismo cobro liquide varias facturas simultáneamente y que una factura pueda saldarse mediante múltiples pagos parciales.
* **Autorreferencia `1:0..1` en `FACTURA` (`id_factura_rectificada`):** Permite vincular de forma trazable e inmutable cada factura rectificativa con la factura original corregida sin alterar los registros históricos de esta última.
* **Restricción Singleton en `CONFIGURACION_EMISOR`:** Se impone `CHECK (id_config = 1)` a nivel físico para garantizar que exista un único registro maestro de configuración fiscal del emisor.

### Código PlantUML (`01_er_fisico_global.puml`)

```plantuml
@startuml
hide circle
skinparam linetype ortho
skinparam roundcorner 5
skinparam entity {
  BackgroundColor #FFFFFF
  BorderColor #2B5C8A
  HeaderBackgroundColor #EBF3FA
}

' ==========================================================
' 1. SEGURIDAD, ROLES Y AUDITORÍA
' ==========================================================
package "P1: Seguridad y Auditoría" {
  entity "USUARIO" as usuario {
    * id_usuario : NUMBER(10) <<PK>>
    --
    * username : VARCHAR2(50) <<UK>>
    * email : VARCHAR2(120) <<UK>>
    * password_hash : VARCHAR2(255)
    * activo : NUMBER(1)
    * fecha_creacion : TIMESTAMP
  }

  entity "ROL" as rol {
    * id_rol : NUMBER(10) <<PK>>
    --
    * nombre : VARCHAR2(50) <<UK>>
    descripcion : VARCHAR2(200)
  }

  entity "PERMISO" as permiso {
    * id_permiso : NUMBER(10) <<PK>>
    --
    * codigo : VARCHAR2(60) <<UK>>
    * modulo : VARCHAR2(50)
  }

  entity "USUARIO_ROL" as usuario_rol {
    * id_usuario : NUMBER(10) <<PK,FK>>
    * id_rol : NUMBER(10) <<PK,FK>>
    --
    * fecha_asignacion : DATE
  }

  entity "ROL_PERMISO" as rol_permiso {
    * id_rol : NUMBER(10) <<PK,FK>>
    * id_permiso : NUMBER(10) <<PK,FK>>
  }

  entity "REGISTRO_AUDITORIA" as auditoria {
    * id_auditoria : NUMBER(15) <<PK>>
    --
    * id_usuario : NUMBER(10) <<FK>>
    * entidad_afectada : VARCHAR2(60)
    * id_entidad : VARCHAR2(50)
    * accion : VARCHAR2(40)
    * fecha_hora : TIMESTAMP
    detalle_json : CLOB
  }
}

' ==========================================================
' 2. CLIENTES Y ESTRUCTURA COMERCIAL
' ==========================================================
package "P2: Clientes y Estructura Comercial" {
  entity "CLIENTE" as cliente {
    * id_cliente : NUMBER(10) <<PK>>
    --
    * nif_cif : VARCHAR2(20) <<UK>>
    * razon_social : VARCHAR2(150)
    * direccion_fiscal : VARCHAR2(250)
    * pais_iso : CHAR(2)
    * estado_cliente : VARCHAR2(20)
  }

  entity "CONTACTO_CLIENTE" as contacto {
    * id_contacto : NUMBER(10) <<PK>>
    --
    * id_cliente : NUMBER(10) <<FK>>
    * nombre : VARCHAR2(100)
    * email : VARCHAR2(120)
    telefono : VARCHAR2(25)
    * es_principal : NUMBER(1)
  }

  entity "SEGMENTO" as segmento {
    * id_segmento : NUMBER(10) <<PK>>
    --
    * nombre : VARCHAR2(60) <<UK>>
    criterio : VARCHAR2(200)
  }

  entity "CLIENTE_SEGMENTO" as cliente_segmento {
    * id_cliente : NUMBER(10) <<PK,FK>>
    * id_segmento : NUMBER(10) <<PK,FK>>
    --
    * fecha_inclusion : DATE
  }
}

' ==========================================================
' 3. SUSCRIPCIONES, PLANES Y TARIFAS
' ==========================================================
package "P3: Suscripciones, Planes y Tarifas" {
  entity "PLAN" as plan {
    * id_plan : NUMBER(10) <<PK>>
    --
    * codigo_plan : VARCHAR2(30) <<UK>>
    * nombre : VARCHAR2(100)
    * periodicidad : VARCHAR2(20)
    * activo : NUMBER(1)
  }

  entity "TARIFA" as tarifa {
    * id_tarifa : NUMBER(10) <<PK>>
    --
    * importe_base : NUMBER(12,2)
    * divisa : CHAR(3)
    * tipo_impuesto : NUMBER(5,2)
  }

  entity "PLAN_TARIFA" as plan_tarifa {
    * id_plan : NUMBER(10) <<PK,FK>>
    * id_tarifa : NUMBER(10) <<PK,FK>>
    --
    * fecha_inicio_vigencia : DATE
    fecha_fin_vigencia : DATE
  }

  entity "SUSCRIPCION" as suscripcion {
    * id_suscripcion : NUMBER(10) <<PK>>
    --
    * id_cliente : NUMBER(10) <<FK>>
    * id_plan : NUMBER(10) <<FK>>
    * fecha_inicio : DATE
    fecha_fin : DATE
    proxima_facturacion : DATE
    * estado : VARCHAR2(20)
  }
}

' ==========================================================
' 4. FACTURACIÓN Y DOCUMENTOS CONTABLES
' ==========================================================
package "P4: Facturación y Documentos Contables" {
  entity "SERIE_FACTURACION" as serie {
    * id_serie : NUMBER(10) <<PK>>
    --
    * prefijo : VARCHAR2(15)
    * anio_fiscal : NUMBER(4)
    * ultimo_correlativo : NUMBER(10)
    * activa : NUMBER(1)
  }

  entity "CATEGORIA_FACTURA" as cat_factura {
    * id_categoria : NUMBER(10) <<PK>>
    --
    * nombre : VARCHAR2(60) <<UK>>
    * activa : NUMBER(1)
  }

  entity "CONCEPTO_CATALOGO" as concepto {
    * id_concepto : NUMBER(10) <<PK>>
    --
    * codigo : VARCHAR2(30) <<UK>>
    * descripcion : VARCHAR2(200)
    * precio_defecto : NUMBER(12,2)
    * impuesto_defecto : NUMBER(5,2)
    * activo : NUMBER(1)
  }

  entity "PRESUPUESTO" as presupuesto {
    * id_presupuesto : NUMBER(10) <<PK>>
    --
    * id_cliente : NUMBER(10) <<FK>>
    * numero_presupuesto : VARCHAR2(30) <<UK>>
    * fecha_emision : DATE
    fecha_validez : DATE
    * estado : VARCHAR2(20)
    * importe_total : NUMBER(12,2)
  }

  entity "FACTURA" as factura {
    * id_factura : NUMBER(10) <<PK>>
    --
    * id_cliente : NUMBER(10) <<FK>>
    * id_config : NUMBER(1) <<FK>>
    id_suscripcion : NUMBER(10) <<FK>>
    id_serie : NUMBER(10) <<FK>>
    id_categoria : NUMBER(10) <<FK>>
    id_presupuesto_origen : NUMBER(10) <<FK,UK>>
    id_factura_rectificada : NUMBER(10) <<FK,UK>>
    id_tarea_origen : NUMBER(10) <<FK>>
    numero_correlativo : VARCHAR2(35) <<UK>>
    * estado : VARCHAR2(20)
    * fecha_emision : DATE
    fecha_vencimiento : DATE
    * base_imponible : NUMBER(12,2)
    * total_impuestos : NUMBER(12,2)
    * importe_total : NUMBER(12,2)
    * divisa : CHAR(3)
  }

  entity "LINEA_FACTURA" as linea_factura {
    * id_factura : NUMBER(10) <<PK,FK>>
    * num_linea : NUMBER(4) <<PK>>
    --
    id_concepto : NUMBER(10) <<FK>>
    * descripcion : VARCHAR2(250)
    * cantidad : NUMBER(10,3)
    * precio_unitario : NUMBER(12,2)
    * porcentaje_descuento : NUMBER(5,2)
    * porcentaje_impuesto : NUMBER(5,2)
    * importe_linea : NUMBER(12,2)
  }

  entity "DOCUMENTO_LEGAL_PDF" as doc_pdf {
    * id_documento : NUMBER(10) <<PK>>
    --
    * id_factura : NUMBER(10) <<FK,UK>>
    * ruta_almacenamiento : VARCHAR2(300)
    * hash_sha256 : CHAR(64)
    * version_plantilla : VARCHAR2(20)
    * fecha_sellado : TIMESTAMP
  }
}

' ==========================================================
' 5. PAGOS, CONCILIACIÓN E INCIDENCIAS
' ==========================================================
package "P5: Pagos, Conciliación e Incidencias" {
  entity "COBRO" as cobro {
    * id_cobro : NUMBER(10) <<PK>>
    --
    * id_cliente : NUMBER(10) <<FK>>
    * referencia_pasarela : VARCHAR2(80) <<UK>>
    * metodo_pago : VARCHAR2(30)
    * fecha_cobro : TIMESTAMP
    * importe : NUMBER(12,2)
    * estado : VARCHAR2(20)
  }

  entity "CONCILIACION_PAGO" as conciliacion {
    * id_cobro : NUMBER(10) <<PK,FK>>
    * id_factura : NUMBER(10) <<PK,FK>>
    --
    * importe_conciliado : NUMBER(12,2)
    * fecha_conciliacion : TIMESTAMP
    * tipo_conciliacion : VARCHAR2(20)
  }

  entity "INCIDENCIA_COBRO" as incidencia {
    * id_incidencia : NUMBER(10) <<PK>>
    --
    * id_factura : NUMBER(10) <<FK>>
    id_cobro : NUMBER(10) <<FK>>
    * motivo : VARCHAR2(200)
    * estado : VARCHAR2(25)
    * es_incobrable : NUMBER(1)
  }
}

' ==========================================================
' 6. OPERATIVA DIARIA, APROBACIONES Y REPORTING
' ==========================================================
package "P6: Operativa y Aprobaciones" {
  entity "SOLICITUD_APROBACION" as aprobacion {
    * id_solicitud : NUMBER(10) <<PK>>
    --
    * id_solicitante : NUMBER(10) <<FK>>
    id_aprobador : NUMBER(10) <<FK>>
    id_factura : NUMBER(10) <<FK>>
    * tipo_operacion : VARCHAR2(40)
    * estado : VARCHAR2(20)
    justificacion : VARCHAR2(300)
  }
}

' ==========================================================
' 7. AUTOMATIZACIÓN, COMUNICACIONES Y CONFIGURACIÓN
' ==========================================================
package "P7: Configuración y Automatización" {
  entity "CONFIGURACION_EMISOR" as config {
    * id_config : NUMBER(1) <<PK>>
    --
    id_usuario_modificacion : NUMBER(10) <<FK>>
    * nif_emisor : VARCHAR2(20)
    * razon_social_emisor : VARCHAR2(150)
    * moneda_base : CHAR(3)
    * dias_vencimiento_defecto : NUMBER(3)
  }

  entity "TAREA_PROGRAMADA" as tarea {
    * id_tarea : NUMBER(10) <<PK>>
    --
    * id_usuario_responsable : NUMBER(10) <<FK>>
    * nombre : VARCHAR2(80) <<UK>>
    * expresion_cron : VARCHAR2(40)
    ultima_ejecucion : TIMESTAMP
    * estado : VARCHAR2(20)
  }

  entity "NOTIFICACION" as notificacion {
    * id_notificacion : NUMBER(12) <<PK>>
    --
    * id_cliente : NUMBER(10) <<FK>>
    id_factura : NUMBER(10) <<FK>>
    * canal : VARCHAR2(20)
    * destinatario : VARCHAR2(150)
    * estado_envio : VARCHAR2(20)
    fecha_envio : TIMESTAMP
  }
}

' ==========================================================
' RELACIONES Y CARDINALIDADES
' ==========================================================
usuario ||--o{ usuario_rol
rol ||--o{ usuario_rol
rol ||--o{ rol_permiso
permiso ||--o{ rol_permiso
usuario ||--o{ auditoria

cliente ||--o{ contacto
cliente ||--o{ cliente_segmento
segmento ||--o{ cliente_segmento

plan ||--o{ plan_tarifa
tarifa ||--o{ plan_tarifa
cliente ||--o{ suscripcion
plan ||--o{ suscripcion

cliente ||--o{ presupuesto
cliente ||--o{ factura
config ||--o{ factura : emite
suscripcion |o--o{ factura
serie |o--o{ factura
cat_factura |o--o{ factura
presupuesto |o--o| factura
factura |o--o| factura : rectifica
tarea |o--o{ factura : genera_lote
factura ||--|{ linea_factura
concepto |o--o{ linea_factura
factura ||--o| doc_pdf

cliente ||--o{ cobro
cobro ||--o{ conciliacion
factura ||--o{ conciliacion
factura ||--o{ incidencia
cobro |o--o{ incidencia

usuario ||--o{ aprobacion : solicita
usuario |o--o{ aprobacion : resuelve
factura |o--o{ aprobacion

usuario |o--o{ config : actualiza
usuario ||--o{ tarea : gestiona
cliente ||--o{ notificacion
factura |o--o{ notificacion
@enduml
```

### Script DDL SQL Unificado (`01_modelo_fisico_datamodeler.sql`)

> **Instrucciones de importación en Oracle SQL Data Modeler:** Seleccionar `Archivo > Importar > Archivo DDL`, elegir este script con destino **Oracle Database 19c / 21c** y activar en el lienzo `Ver detalles > Todos los detalles` junto con `Notación > Ingeniería de la Información`. Para obtener el **Modelo Lógico**, pulsar `Diseño > Ingeniería a Modelo Lógico`.

```sql
-- ============================================================================
-- PROYECTO TURBINEH - MODELO FÍSICO DE DATOS UNIFICADO (GLOBAL 7 PARTES)
-- Compatible con Oracle SQL Data Modeler (Importación DDL sin errores)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- PARTE 1: SEGURIDAD, ROLES Y AUDITORÍA
-- ----------------------------------------------------------------------------
CREATE TABLE USUARIO (
    id_usuario     NUMBER(10)    NOT NULL,
    username       VARCHAR2(50)  NOT NULL,
    email          VARCHAR2(120) NOT NULL,
    password_hash  VARCHAR2(255) NOT NULL,
    activo         NUMBER(1)     DEFAULT 1 NOT NULL,
    fecha_creacion TIMESTAMP     DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT pk_usuario PRIMARY KEY (id_usuario),
    CONSTRAINT uk_usuario_username UNIQUE (username),
    CONSTRAINT uk_usuario_email UNIQUE (email),
    CONSTRAINT ck_usuario_activo CHECK (activo IN (0, 1))
);

CREATE TABLE ROL (
    id_rol      NUMBER(10)    NOT NULL,
    nombre      VARCHAR2(50)  NOT NULL,
    descripcion VARCHAR2(200),
    CONSTRAINT pk_rol PRIMARY KEY (id_rol),
    CONSTRAINT uk_rol_nombre UNIQUE (nombre)
);

CREATE TABLE PERMISO (
    id_permiso NUMBER(10)   NOT NULL,
    codigo     VARCHAR2(60) NOT NULL,
    modulo     VARCHAR2(50) NOT NULL,
    CONSTRAINT pk_permiso PRIMARY KEY (id_permiso),
    CONSTRAINT uk_permiso_codigo UNIQUE (codigo)
);

CREATE TABLE USUARIO_ROL (
    id_usuario       NUMBER(10) NOT NULL,
    id_rol           NUMBER(10) NOT NULL,
    fecha_asignacion DATE       DEFAULT SYSDATE NOT NULL,
    CONSTRAINT pk_usuario_rol PRIMARY KEY (id_usuario, id_rol),
    CONSTRAINT fk_usurol_usuario FOREIGN KEY (id_usuario) REFERENCES USUARIO (id_usuario),
    CONSTRAINT fk_usurol_rol FOREIGN KEY (id_rol) REFERENCES ROL (id_rol)
);

CREATE TABLE ROL_PERMISO (
    id_rol     NUMBER(10) NOT NULL,
    id_permiso NUMBER(10) NOT NULL,
    CONSTRAINT pk_rol_permiso PRIMARY KEY (id_rol, id_permiso),
    CONSTRAINT fk_rolperm_rol FOREIGN KEY (id_rol) REFERENCES ROL (id_rol),
    CONSTRAINT fk_rolperm_permiso FOREIGN KEY (id_permiso) REFERENCES PERMISO (id_permiso)
);

CREATE TABLE REGISTRO_AUDITORIA (
    id_auditoria     NUMBER(15)   NOT NULL,
    id_usuario       NUMBER(10)   NOT NULL,
    entidad_afectada VARCHAR2(60) NOT NULL,
    id_entidad       VARCHAR2(50) NOT NULL,
    accion           VARCHAR2(40) NOT NULL,
    fecha_hora       TIMESTAMP    DEFAULT CURRENT_TIMESTAMP NOT NULL,
    detalle_json     CLOB,
    CONSTRAINT pk_registro_auditoria PRIMARY KEY (id_auditoria),
    CONSTRAINT fk_auditoria_usuario FOREIGN KEY (id_usuario) REFERENCES USUARIO (id_usuario)
);

-- ----------------------------------------------------------------------------
-- PARTE 2: CLIENTES Y ESTRUCTURA COMERCIAL
-- ----------------------------------------------------------------------------
CREATE TABLE CLIENTE (
    id_cliente       NUMBER(10)    NOT NULL,
    nif_cif          VARCHAR2(20)  NOT NULL,
    razon_social     VARCHAR2(150) NOT NULL,
    direccion_fiscal VARCHAR2(250) NOT NULL,
    pais_iso         CHAR(2)       DEFAULT 'ES' NOT NULL,
    estado_cliente   VARCHAR2(20)  NOT NULL,
    CONSTRAINT pk_cliente PRIMARY KEY (id_cliente),
    CONSTRAINT uk_cliente_nif UNIQUE (nif_cif),
    CONSTRAINT ck_cliente_estado CHECK (estado_cliente IN ('ACTIVO', 'MOROSO', 'BAJA'))
);

CREATE TABLE CONTACTO_CLIENTE (
    id_contacto  NUMBER(10)    NOT NULL,
    id_cliente   NUMBER(10)    NOT NULL,
    nombre       VARCHAR2(100) NOT NULL,
    email        VARCHAR2(120) NOT NULL,
    telefono     VARCHAR2(25),
    es_principal NUMBER(1)     DEFAULT 0 NOT NULL,
    CONSTRAINT pk_contacto_cliente PRIMARY KEY (id_contacto),
    CONSTRAINT fk_contacto_cliente FOREIGN KEY (id_cliente) REFERENCES CLIENTE (id_cliente),
    CONSTRAINT ck_contacto_principal CHECK (es_principal IN (0, 1))
);

CREATE TABLE SEGMENTO (
    id_segmento NUMBER(10)    NOT NULL,
    nombre      VARCHAR2(60)  NOT NULL,
    criterio    VARCHAR2(200),
    CONSTRAINT pk_segmento PRIMARY KEY (id_segmento),
    CONSTRAINT uk_segmento_nombre UNIQUE (nombre)
);

CREATE TABLE CLIENTE_SEGMENTO (
    id_cliente      NUMBER(10) NOT NULL,
    id_segmento     NUMBER(10) NOT NULL,
    fecha_inclusion DATE       DEFAULT SYSDATE NOT NULL,
    CONSTRAINT pk_cliente_segmento PRIMARY KEY (id_cliente, id_segmento),
    CONSTRAINT fk_cliseg_cliente FOREIGN KEY (id_cliente) REFERENCES CLIENTE (id_cliente),
    CONSTRAINT fk_cliseg_segmento FOREIGN KEY (id_segmento) REFERENCES SEGMENTO (id_segmento)
);

-- ----------------------------------------------------------------------------
-- PARTE 3: SUSCRIPCIONES, PLANES Y TARIFAS
-- ----------------------------------------------------------------------------
CREATE TABLE PLAN (
    id_plan      NUMBER(10)    NOT NULL,
    codigo_plan  VARCHAR2(30)  NOT NULL,
    nombre       VARCHAR2(100) NOT NULL,
    periodicidad VARCHAR2(20)  NOT NULL,
    activo       NUMBER(1)     DEFAULT 1 NOT NULL,
    CONSTRAINT pk_plan PRIMARY KEY (id_plan),
    CONSTRAINT uk_plan_codigo UNIQUE (codigo_plan),
    CONSTRAINT ck_plan_periodicidad CHECK (periodicidad IN ('MENSUAL', 'TRIMESTRAL', 'ANUAL')),
    CONSTRAINT ck_plan_activo CHECK (activo IN (0, 1))
);

CREATE TABLE TARIFA (
    id_tarifa     NUMBER(10)   NOT NULL,
    importe_base  NUMBER(12,2) NOT NULL,
    divisa        CHAR(3)      DEFAULT 'EUR' NOT NULL,
    tipo_impuesto NUMBER(5,2)  NOT NULL,
    CONSTRAINT pk_tarifa PRIMARY KEY (id_tarifa),
    CONSTRAINT ck_tarifa_importe CHECK (importe_base >= 0),
    CONSTRAINT ck_tarifa_impuesto CHECK (tipo_impuesto >= 0)
);

CREATE TABLE PLAN_TARIFA (
    id_plan               NUMBER(10) NOT NULL,
    id_tarifa             NUMBER(10) NOT NULL,
    fecha_inicio_vigencia DATE       NOT NULL,
    fecha_fin_vigencia    DATE,
    CONSTRAINT pk_plan_tarifa PRIMARY KEY (id_plan, id_tarifa),
    CONSTRAINT fk_plantar_plan FOREIGN KEY (id_plan) REFERENCES PLAN (id_plan),
    CONSTRAINT fk_plantar_tarifa FOREIGN KEY (id_tarifa) REFERENCES TARIFA (id_tarifa)
);

CREATE TABLE SUSCRIPCION (
    id_suscripcion      NUMBER(10)   NOT NULL,
    id_cliente          NUMBER(10)   NOT NULL,
    id_plan             NUMBER(10)   NOT NULL,
    fecha_inicio        DATE         NOT NULL,
    fecha_fin           DATE,
    proxima_facturacion DATE,
    estado              VARCHAR2(20) NOT NULL,
    CONSTRAINT pk_suscripcion PRIMARY KEY (id_suscripcion),
    CONSTRAINT fk_suscripcion_cliente FOREIGN KEY (id_cliente) REFERENCES CLIENTE (id_cliente),
    CONSTRAINT fk_suscripcion_plan FOREIGN KEY (id_plan) REFERENCES PLAN (id_plan),
    CONSTRAINT ck_suscripcion_estado CHECK (estado IN ('ACTIVA', 'PAUSADA', 'CANCELADA'))
);

-- ----------------------------------------------------------------------------
-- PARTE 7 (MAESTROS): CONFIGURACIÓN GLOBAL Y PLANIFICADOR DE TAREAS
-- ----------------------------------------------------------------------------
CREATE TABLE CONFIGURACION_EMISOR (
    id_config                NUMBER(1)     NOT NULL,
    id_usuario_modificacion  NUMBER(10),
    nif_emisor               VARCHAR2(20)  NOT NULL,
    razon_social_emisor      VARCHAR2(150) NOT NULL,
    moneda_base              CHAR(3)       DEFAULT 'EUR' NOT NULL,
    dias_vencimiento_defecto NUMBER(3)     DEFAULT 30 NOT NULL,
    CONSTRAINT pk_configuracion_emisor PRIMARY KEY (id_config),
    CONSTRAINT fk_config_usuario FOREIGN KEY (id_usuario_modificacion) REFERENCES USUARIO (id_usuario),
    CONSTRAINT ck_config_singleton CHECK (id_config = 1)
);

CREATE TABLE TAREA_PROGRAMADA (
    id_tarea               NUMBER(10)   NOT NULL,
    id_usuario_responsable NUMBER(10)   NOT NULL,
    nombre                 VARCHAR2(80) NOT NULL,
    expresion_cron         VARCHAR2(40) NOT NULL,
    ultima_ejecucion       TIMESTAMP,
    estado                 VARCHAR2(20) NOT NULL,
    CONSTRAINT pk_tarea_programada PRIMARY KEY (id_tarea),
    CONSTRAINT uk_tarea_nombre UNIQUE (nombre),
    CONSTRAINT fk_tarea_usuario FOREIGN KEY (id_usuario_responsable) REFERENCES USUARIO (id_usuario),
    CONSTRAINT ck_tarea_estado CHECK (estado IN ('ACTIVA', 'PAUSADA', 'ERROR'))
);

-- ----------------------------------------------------------------------------
-- PARTE 4: FACTURACIÓN Y DOCUMENTOS CONTABLES
-- ----------------------------------------------------------------------------
CREATE TABLE SERIE_FACTURACION (
    id_serie           NUMBER(10)   NOT NULL,
    prefijo            VARCHAR2(15) NOT NULL,
    anio_fiscal        NUMBER(4)    NOT NULL,
    ultimo_correlativo NUMBER(10)   DEFAULT 0 NOT NULL,
    activa             NUMBER(1)    DEFAULT 1 NOT NULL,
    CONSTRAINT pk_serie_facturacion PRIMARY KEY (id_serie),
    CONSTRAINT uk_serie_prefijo_anio UNIQUE (prefijo, anio_fiscal),
    CONSTRAINT ck_serie_activa CHECK (activa IN (0, 1))
);

CREATE TABLE CATEGORIA_FACTURA (
    id_categoria NUMBER(10)   NOT NULL,
    nombre       VARCHAR2(60) NOT NULL,
    activa       NUMBER(1)    DEFAULT 1 NOT NULL,
    CONSTRAINT pk_categoria_factura PRIMARY KEY (id_categoria),
    CONSTRAINT uk_cat_factura_nombre UNIQUE (nombre),
    CONSTRAINT ck_cat_factura_activa CHECK (activa IN (0, 1))
);

CREATE TABLE CONCEPTO_CATALOGO (
    id_concepto      NUMBER(10)    NOT NULL,
    codigo           VARCHAR2(30)  NOT NULL,
    descripcion      VARCHAR2(200) NOT NULL,
    precio_defecto   NUMBER(12,2)  NOT NULL,
    impuesto_defecto NUMBER(5,2)   NOT NULL,
    activo           NUMBER(1)     DEFAULT 1 NOT NULL,
    CONSTRAINT pk_concepto_catalogo PRIMARY KEY (id_concepto),
    CONSTRAINT uk_concepto_codigo UNIQUE (codigo),
    CONSTRAINT ck_concepto_activo CHECK (activo IN (0, 1))
);

CREATE TABLE PRESUPUESTO (
    id_presupuesto     NUMBER(10)   NOT NULL,
    id_cliente         NUMBER(10)   NOT NULL,
    numero_presupuesto VARCHAR2(30) NOT NULL,
    fecha_emision      DATE         NOT NULL,
    fecha_validez      DATE,
    estado             VARCHAR2(20) NOT NULL,
    importe_total      NUMBER(12,2) NOT NULL,
    CONSTRAINT pk_presupuesto PRIMARY KEY (id_presupuesto),
    CONSTRAINT uk_presupuesto_numero UNIQUE (numero_presupuesto),
    CONSTRAINT fk_presupuesto_cliente FOREIGN KEY (id_cliente) REFERENCES CLIENTE (id_cliente),
    CONSTRAINT ck_presupuesto_estado CHECK (estado IN ('BORRADOR', 'ENVIADO', 'ACEPTADO', 'RECHAZADO', 'CONVERTIDO'))
);

CREATE TABLE FACTURA (
    id_factura             NUMBER(10)   NOT NULL,
    id_cliente             NUMBER(10)   NOT NULL,
    id_config              NUMBER(1)    DEFAULT 1 NOT NULL,
    id_suscripcion         NUMBER(10),
    id_serie               NUMBER(10),
    id_categoria           NUMBER(10),
    id_presupuesto_origen  NUMBER(10),
    id_factura_rectificada NUMBER(10),
    id_tarea_origen        NUMBER(10),
    numero_correlativo     VARCHAR2(35),
    estado                 VARCHAR2(20) NOT NULL,
    fecha_emision          DATE         NOT NULL,
    fecha_vencimiento      DATE,
    base_imponible         NUMBER(12,2) NOT NULL,
    total_impuestos        NUMBER(12,2) NOT NULL,
    importe_total          NUMBER(12,2) NOT NULL,
    divisa                 CHAR(3)      DEFAULT 'EUR' NOT NULL,
    CONSTRAINT pk_factura PRIMARY KEY (id_factura),
    CONSTRAINT uk_factura_numero UNIQUE (numero_correlativo),
    CONSTRAINT uk_factura_presupuesto UNIQUE (id_presupuesto_origen),
    CONSTRAINT uk_factura_rectificada UNIQUE (id_factura_rectificada),
    CONSTRAINT fk_factura_cliente FOREIGN KEY (id_cliente) REFERENCES CLIENTE (id_cliente),
    CONSTRAINT fk_factura_config FOREIGN KEY (id_config) REFERENCES CONFIGURACION_EMISOR (id_config),
    CONSTRAINT fk_factura_suscripcion FOREIGN KEY (id_suscripcion) REFERENCES SUSCRIPCION (id_suscripcion),
    CONSTRAINT fk_factura_serie FOREIGN KEY (id_serie) REFERENCES SERIE_FACTURACION (id_serie),
    CONSTRAINT fk_factura_categoria FOREIGN KEY (id_categoria) REFERENCES CATEGORIA_FACTURA (id_categoria),
    CONSTRAINT fk_factura_presupuesto FOREIGN KEY (id_presupuesto_origen) REFERENCES PRESUPUESTO (id_presupuesto),
    CONSTRAINT fk_factura_rectificada FOREIGN KEY (id_factura_rectificada) REFERENCES FACTURA (id_factura),
    CONSTRAINT fk_factura_tarea FOREIGN KEY (id_tarea_origen) REFERENCES TAREA_PROGRAMADA (id_tarea),
    CONSTRAINT ck_factura_estado CHECK (estado IN ('BORRADOR', 'EMITIDA', 'PAGADA_PARCIAL', 'PAGADA', 'RECTIFICADA', 'ANULADA', 'INCOBRABLE'))
);

CREATE TABLE LINEA_FACTURA (
    id_factura           NUMBER(10)    NOT NULL,
    num_linea            NUMBER(4)     NOT NULL,
    id_concepto          NUMBER(10),
    descripcion          VARCHAR2(250) NOT NULL,
    cantidad             NUMBER(10,3)  NOT NULL,
    precio_unitario      NUMBER(12,2)  NOT NULL,
    porcentaje_descuento NUMBER(5,2)   DEFAULT 0 NOT NULL,
    porcentaje_impuesto  NUMBER(5,2)   NOT NULL,
    importe_linea        NUMBER(12,2)  NOT NULL,
    CONSTRAINT pk_linea_factura PRIMARY KEY (id_factura, num_linea),
    CONSTRAINT fk_linea_factura FOREIGN KEY (id_factura) REFERENCES FACTURA (id_factura),
    CONSTRAINT fk_linea_concepto FOREIGN KEY (id_concepto) REFERENCES CONCEPTO_CATALOGO (id_concepto)
);

CREATE TABLE DOCUMENTO_LEGAL_PDF (
    id_documento        NUMBER(10)    NOT NULL,
    id_factura          NUMBER(10)    NOT NULL,
    ruta_almacenamiento VARCHAR2(300) NOT NULL,
    hash_sha256         CHAR(64)      NOT NULL,
    version_plantilla   VARCHAR2(20)  NOT NULL,
    fecha_sellado       TIMESTAMP     DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT pk_documento_legal_pdf PRIMARY KEY (id_documento),
    CONSTRAINT uk_docpdf_factura UNIQUE (id_factura),
    CONSTRAINT fk_docpdf_factura FOREIGN KEY (id_factura) REFERENCES FACTURA (id_factura)
);

-- ----------------------------------------------------------------------------
-- PARTE 5: PAGOS, CONCILIACIÓN E INCIDENCIAS
-- ----------------------------------------------------------------------------
CREATE TABLE COBRO (
    id_cobro            NUMBER(10)   NOT NULL,
    id_cliente          NUMBER(10)   NOT NULL,
    referencia_pasarela VARCHAR2(80) NOT NULL,
    metodo_pago         VARCHAR2(30) NOT NULL,
    fecha_cobro         TIMESTAMP    NOT NULL,
    importe             NUMBER(12,2) NOT NULL,
    estado              VARCHAR2(20) NOT NULL,
    CONSTRAINT pk_cobro PRIMARY KEY (id_cobro),
    CONSTRAINT uk_cobro_referencia UNIQUE (referencia_pasarela),
    CONSTRAINT fk_cobro_cliente FOREIGN KEY (id_cliente) REFERENCES CLIENTE (id_cliente),
    CONSTRAINT ck_cobro_importe CHECK (importe > 0),
    CONSTRAINT ck_cobro_estado CHECK (estado IN ('PENDIENTE', 'VERIFICADO', 'FALLIDO', 'DEVUELTO'))
);

CREATE TABLE CONCILIACION_PAGO (
    id_cobro           NUMBER(10)   NOT NULL,
    id_factura         NUMBER(10)   NOT NULL,
    importe_conciliado NUMBER(12,2) NOT NULL,
    fecha_conciliacion TIMESTAMP    DEFAULT CURRENT_TIMESTAMP NOT NULL,
    tipo_conciliacion  VARCHAR2(20) NOT NULL,
    CONSTRAINT pk_conciliacion_pago PRIMARY KEY (id_cobro, id_factura),
    CONSTRAINT fk_concil_cobro FOREIGN KEY (id_cobro) REFERENCES COBRO (id_cobro),
    CONSTRAINT fk_concil_factura FOREIGN KEY (id_factura) REFERENCES FACTURA (id_factura),
    CONSTRAINT ck_concil_importe CHECK (importe_conciliado > 0)
);

CREATE TABLE INCIDENCIA_COBRO (
    id_incidencia NUMBER(10)    NOT NULL,
    id_factura    NUMBER(10)    NOT NULL,
    id_cobro      NUMBER(10),
    motivo        VARCHAR2(200) NOT NULL,
    estado        VARCHAR2(25)  NOT NULL,
    es_incobrable NUMBER(1)     DEFAULT 0 NOT NULL,
    CONSTRAINT pk_incidencia_cobro PRIMARY KEY (id_incidencia),
    CONSTRAINT fk_incidencia_factura FOREIGN KEY (id_factura) REFERENCES FACTURA (id_factura),
    CONSTRAINT fk_incidencia_cobro FOREIGN KEY (id_cobro) REFERENCES COBRO (id_cobro),
    CONSTRAINT ck_incidencia_incobrable CHECK (es_incobrable IN (0, 1))
);

-- ----------------------------------------------------------------------------
-- PARTE 6: OPERATIVA DIARIA, APROBACIONES Y REPORTING
-- ----------------------------------------------------------------------------
CREATE TABLE SOLICITUD_APROBACION (
    id_solicitud   NUMBER(10)    NOT NULL,
    id_solicitante NUMBER(10)    NOT NULL,
    id_aprobador   NUMBER(10),
    id_factura     NUMBER(10),
    tipo_operacion VARCHAR2(40)  NOT NULL,
    estado         VARCHAR2(20)  NOT NULL,
    justificacion  VARCHAR2(300),
    CONSTRAINT pk_solicitud_aprobacion PRIMARY KEY (id_solicitud),
    CONSTRAINT fk_aprob_solicitante FOREIGN KEY (id_solicitante) REFERENCES USUARIO (id_usuario),
    CONSTRAINT fk_aprob_aprobador FOREIGN KEY (id_aprobador) REFERENCES USUARIO (id_usuario),
    CONSTRAINT fk_aprob_factura FOREIGN KEY (id_factura) REFERENCES FACTURA (id_factura),
    CONSTRAINT ck_aprob_estado CHECK (estado IN ('PENDIENTE', 'APROBADA', 'RECHAZADA'))
);

-- ----------------------------------------------------------------------------
-- PARTE 7 (COMUNICACIONES): NOTIFICACIONES SALIENTES
-- ----------------------------------------------------------------------------
CREATE TABLE NOTIFICACION (
    id_notificacion NUMBER(12)    NOT NULL,
    id_cliente      NUMBER(10)    NOT NULL,
    id_factura      NUMBER(10),
    canal           VARCHAR2(20)  NOT NULL,
    destinatario    VARCHAR2(150) NOT NULL,
    estado_envio    VARCHAR2(20)  NOT NULL,
    fecha_envio     TIMESTAMP,
    CONSTRAINT pk_notificacion PRIMARY KEY (id_notificacion),
    CONSTRAINT fk_notif_cliente FOREIGN KEY (id_cliente) REFERENCES CLIENTE (id_cliente),
    CONSTRAINT fk_notif_factura FOREIGN KEY (id_factura) REFERENCES FACTURA (id_factura),
    CONSTRAINT ck_notif_estado CHECK (estado_envio IN ('PENDIENTE', 'ENVIADA', 'FALLIDA'))
);
```

---

## 2. Diagrama UML de Clases Técnico

### En qué consiste
Modela la estructura estática orientada a objetos del sistema completo, refinando el modelo conceptual del dominio con visibilidades (`+`, `#`, `-`), tipos de datos fuertes (`BigDecimal` para importes monetarios, `LocalDate`/`LocalDateTime` para fechas), operaciones, interfaces, relaciones de composición (`*--`), agregación (`o--`), asociación y dependencia, aplicando patrones de diseño clásicos (GoF).

### Especificación Técnica

* **Encapsulamiento y tipos de precisión:** Todos los atributos de entidad se declaran privados (`-`) y los importes financieros emplean `BigDecimal` para evitar errores de redondeo en coma flotante.
* **Composición fuerte en agregados:** `Cliente` compone sus `ContactoCliente` (`1 *-- 1..*`) y `Factura` compone sus `LineaFactura` (`1 *-- 1..*`), garantizando la eliminación en cascada dentro del ciclo de vida del agregado.
* **Fronteras modulares mediante Fachadas:** `FacturacionFacade` (P4) y `OperativaDiariaFacade` (P6) centralizan los puntos de entrada públicos hacia cada subsistema.
* **Trazabilidad directa con el modelo de datos:** Las asociaciones entre `Factura`, `ConfiguracionEmisor`, `TareaProgramada` y `Usuario` reflejan exactamente las claves foráneas del modelo relacional.

### Justificación de Diseño (Patrones GoF Aplicados)

| Patrón GoF | Categoría | Clases / Interfaces Involucradas | Problema que Resuelve en TurbineH |
| :--- | :--- | :--- | :--- |
| **State** | Comportamiento | `IEstadoFactura`, `BorradorState`, `EmitidaState`, `RectificadaState`, `AnuladaState` | Garantiza la **inmutabilidad legal (RB-14 / RB-15)**: permite editar líneas solo en `BorradorState`; al pasar a `EmitidaState` bloquea modificaciones y obliga a generar una factura rectificativa. |
| **Builder** | Creacional | `FacturaBuilder` | Evita constructores telescópicos al ensamblar paso a paso facturas complejas procedentes de suscripciones recurrentes o presupuestos aceptados. |
| **Template Method** | Comportamiento | `GeneradorDocumentoLegal`, `GeneradorPdfLegal` | Fija el flujo invariable de validación fiscal, renderizado del contenido y cálculo de firma `SHA-256`, delegando el formato de salida en subclases. |
| **Proxy** | Estructural | `IDocumentoLegal`, `DocumentoLegalPDF`, `DocumentoLegalProxy` | Controla los permisos de acceso y registra obligatoriamente en auditoría cada descarga del documento legal sellado. |
| **Facade** | Estructural | `FacturacionFacade`, `OperativaDiariaFacade` | Reduce el acoplamiento entre los 7 módulos ofreciendo operaciones de alto nivel sin exponer las clases internas de cada subsistema. |
| **Strategy** | Comportamiento | `IEstrategiaProrrateo` (P3), `IEstrategiaConciliacion` (P5) | Permite intercambiar dinámicamente reglas de cálculo de prorrateo (días exactos vs. sin prorrateo) y algoritmos de conciliación bancaria (por referencia vs. FIFO). |
| **Adapter** | Estructural | `IPasarelaPago`, `PasarelaStripeAdapter` | Aísla el dominio financiero del SDK y formato de webhooks de proveedores externos de pago (Stripe/SEPA). |
| **Command** | Comportamiento | `IComandoOperativo`, `SolicitarRectificativaCmd`, `GestorAprobaciones` | Encapsula peticiones sensibles (como emitir rectificativas) en objetos encolables que se ejecutan solo tras la aprobación de un supervisor. |
| **Observer** | Comportamiento | `GestorEventosDominio`, `IObservadorEvento`, `ServicioAuditoria`, `MotorNotificaciones` | Desacopla la lógica transaccional (emisión de facturas o cobros) del registro de trazabilidad (P1) y el envío de correos (P7). |
| **Singleton** | Creacional | `ConfiguracionEmisor` | Asegura una única instancia global en memoria con los datos fiscales y parámetros por defecto del emisor. |
| **Factory Method** | Creacional | `NotificadorFactory`, `EmailNotificadorFactory`, `INotificador` | Permite instanciar distintos canales de notificación (`EmailNotificador`, SMS, webhook) sin acoplar el motor de notificaciones a una implementación concreta. |

### Código PlantUML (`02_clases_global.puml`)

```plantuml
@startuml
skinparam classAttributeIconSize 0
skinparam linetype ortho
skinparam packageStyle rectangle

' ==========================================================
' PARTE 1: SEGURIDAD, ROLES Y AUDITORÍA
' ==========================================================
package "P1. Seguridad y Auditoría" {
  interface IObservadorEvento <<interface>> {
    + actualizar(evento : EventoDominio) : void
  }

  class Usuario {
    - idUsuario : Long
    - username : String
    - email : String
    - passwordHash : String
    - activo : boolean
    + autenticar(password : String) : boolean
    + tienePermiso(codigo : String) : boolean
  }

  class Rol {
    - idRol : Long
    - nombre : String
    + asignarPermiso(p : Permiso) : void
  }

  class Permiso {
    - idPermiso : Long
    - codigo : String
    - modulo : String
  }

  class RegistroAuditoria {
    - idAuditoria : Long
    - entidad : String
    - idEntidad : String
    - accion : String
    - timestamp : LocalDateTime
    - payloadJson : String
  }

  class ServicioAuditoria {
    + actualizar(evento : EventoDominio) : void
    + consultarTrazabilidad(entidad : String, id : String) : List<RegistroAuditoria>
  }

  Usuario "1..*" o-- "1..*" Rol
  Rol "1..*" o-- "1..*" Permiso
  ServicioAuditoria ..|> IObservadorEvento
  ServicioAuditoria "1" --> "*" RegistroAuditoria : registra >
  Usuario "1" <-- "*" RegistroAuditoria : ejecutado por <
}

' ==========================================================
' PARTE 2: CLIENTES Y ESTRUCTURA COMERCIAL
' ==========================================================
package "P2. Clientes y Comercial" {
  class Cliente {
    - idCliente : Long
    - nifCif : String
    - razonSocial : String
    - direccionFiscal : String
    - paisIso : String
    - activo : boolean
    + validarDatosFiscales() : boolean
  }

  class ContactoCliente {
    - idContacto : Long
    - nombre : String
    - email : String
    - telefono : String
    - esPrincipal : boolean
  }

  class SegmentoCliente {
    - idSegmento : Long
    - nombre : String
    - criterio : String
  }

  Cliente "1" *-- "1..*" ContactoCliente
  Cliente "*" o-- "*" SegmentoCliente
}

' ==========================================================
' PARTE 3: SUSCRIPCIONES, PLANES Y TARIFAS
' ==========================================================
package "P3. Suscripciones y Tarifas" {
  interface IEstrategiaProrrateo <<interface>> {
    + calcularImporteProporcional(base : BigDecimal, inicio : LocalDate, fin : LocalDate) : BigDecimal
  }

  class ProrrateoDiasExactos {
    + calcularImporteProporcional(base : BigDecimal, inicio : LocalDate, fin : LocalDate) : BigDecimal
  }

  class SinProrrateo {
    + calcularImporteProporcional(base : BigDecimal, inicio : LocalDate, fin : LocalDate) : BigDecimal
  }

  class Plan {
    - idPlan : Long
    - codigo : String
    - nombre : String
    - periodicidad : Periodicidad
  }

  class Tarifa {
    - idTarifa : Long
    - importeBase : BigDecimal
    - divisa : String
    - tipoImpuesto : BigDecimal
    - vigenciaDesde : LocalDate
  }

  class Suscripcion {
    - idSuscripcion : Long
    - fechaInicio : LocalDate
    - proximaFacturacion : LocalDate
    - estado : EstadoSuscripcion
    - estrategiaProrrateo : IEstrategiaProrrateo
    + calcularCuotaPeriodo(fechaCorte : LocalDate) : BigDecimal
    + cambiarPlan(nuevoPlan : Plan) : void
  }

  ProrrateoDiasExactos ..|> IEstrategiaProrrateo
  SinProrrateo ..|> IEstrategiaProrrateo
  Suscripcion o--> "1" IEstrategiaProrrateo : <<Strategy>>
  Plan "1" *-- "1..*" Tarifa
  Suscripcion "*" --> "1" Plan
  Suscripcion "*" --> "1" Cliente
}

' ==========================================================
' PARTE 4: FACTURACIÓN Y DOCUMENTOS CONTABLES
' ==========================================================
package "P4. Facturación y Documentos Contables" {
  interface IEstadoFactura <<interface>> {
    + editarLinea(f : Factura, l : LineaFactura) : void
    + emitir(f : Factura, serie : SerieFacturacion) : void
    + rectificar(f : Factura, motivo : String) : Factura
    + anular(f : Factura) : void
  }

  class BorradorState {
    + editarLinea(f : Factura, l : LineaFactura) : void
    + emitir(f : Factura, serie : SerieFacturacion) : void
    + rectificar(f : Factura, motivo : String) : Factura
    + anular(f : Factura) : void
  }

  class EmitidaState {
    + editarLinea(f : Factura, l : LineaFactura) : void
    + emitir(f : Factura, serie : SerieFacturacion) : void
    + rectificar(f : Factura, motivo : String) : Factura
    + anular(f : Factura) : void
  }

  class RectificadaState {
    + editarLinea(f : Factura, l : LineaFactura) : void
    + emitir(f : Factura, serie : SerieFacturacion) : void
    + rectificar(f : Factura, motivo : String) : Factura
    + anular(f : Factura) : void
  }

  class AnuladaState {
    + editarLinea(f : Factura, l : LineaFactura) : void
    + emitir(f : Factura, serie : SerieFacturacion) : void
    + rectificar(f : Factura, motivo : String) : Factura
    + anular(f : Factura) : void
  }

  class FacturaBuilder {
    - factura : Factura
    + reset() : void
    + setCliente(c : Cliente) : FacturaBuilder
    + setSuscripcion(s : Suscripcion) : FacturaBuilder
    + addLinea(desc : String, cant : BigDecimal, precio : BigDecimal, iva : BigDecimal) : FacturaBuilder
    + build() : Factura
  }

  abstract class GeneradorDocumentoLegal {
    + generar(f : Factura) : DocumentoLegalPDF
    # validarDatosFiscales(f : Factura) : void
    # {abstract} renderizarContenido(f : Factura) : byte[]
    # calcularHashSHA256(contenido : byte[]) : String
  }

  class GeneradorPdfLegal {
    # renderizarContenido(f : Factura) : byte[]
  }

  interface IDocumentoLegal <<interface>> {
    + descargarContenido(u : Usuario) : byte[]
    + verificarIntegridad() : boolean
  }

  class DocumentoLegalPDF {
    - idDocumento : Long
    - rutaArchivo : String
    - hashSha256 : String
    - versionPlantilla : String
    - fechaSellado : LocalDateTime
    + descargarContenido(u : Usuario) : byte[]
    + verificarIntegridad() : boolean
  }

  class DocumentoLegalProxy {
    - realDocumento : DocumentoLegalPDF
    - servicioAuditoria : ServicioAuditoria
    + descargarContenido(u : Usuario) : byte[]
    + verificarIntegridad() : boolean
  }

  class Factura {
    - idFactura : Long
    - numeroCorrelativo : String
    - fechaEmision : LocalDate
    - fechaVencimiento : LocalDate
    - baseImponible : BigDecimal
    - totalImpuestos : BigDecimal
    - importeTotal : BigDecimal
    - divisa : String
    - estadoActual : IEstadoFactura
    + setEstado(e : IEstadoFactura) : void
    + setNumeroCorrelativo(num : String) : void
    + agregarLinea(l : LineaFactura) : void
    + emitir(serie : SerieFacturacion) : void
    + generarRectificativa(motivo : String) : Factura
    + anular() : void
    + calcularTotales() : void
  }

  class LineaFactura {
    - numLinea : int
    - descripcion : String
    - cantidad : BigDecimal
    - precioUnitario : BigDecimal
    - porcentajeDescuento : BigDecimal
    - porcentajeImpuesto : BigDecimal
    + calcularImporteLinea() : BigDecimal
  }

  class SerieFacturacion {
    - idSerie : Long
    - prefijo : String
    - anioFiscal : int
    - ultimoCorrelativo : long
    + asignarSiguienteNumero() : String
  }

  class Presupuesto {
    - idPresupuesto : Long
    - numeroPresupuesto : String
    - fechaEmision : LocalDate
    - estado : EstadoPresupuesto
    - importeTotal : BigDecimal
    + convertirAFactura(builder : FacturaBuilder) : Factura
  }

  class ConceptoCatalogo {
    - idConcepto : Long
    - codigo : String
    - descripcion : String
    - precioDefecto : BigDecimal
    - impuestoDefecto : BigDecimal
  }

  class CategoriaFactura {
    - idCategoria : Long
    - nombre : String
  }

  class FacturacionFacade {
    + crearYEmitirDesdeSuscripcion(s : Suscripcion) : Factura
    + emitirRectificativa(idFactura : Long, motivo : String) : Factura
    + obtenerSaldoPendiente(idFactura : Long) : BigDecimal
  }

  BorradorState ..|> IEstadoFactura
  EmitidaState ..|> IEstadoFactura
  RectificadaState ..|> IEstadoFactura
  AnuladaState ..|> IEstadoFactura
  Factura o--> "1" IEstadoFactura : <<State>>

  FacturaBuilder ..> Factura : <<Builder>> crea
  GeneradorPdfLegal --|> GeneradorDocumentoLegal
  GeneradorDocumentoLegal ..> DocumentoLegalPDF : <<Template Method>>

  DocumentoLegalPDF ..|> IDocumentoLegal
  DocumentoLegalProxy ..|> IDocumentoLegal
  DocumentoLegalProxy o--> "1" DocumentoLegalPDF : <<Proxy>>

  Factura *-- "1..*" LineaFactura
  Factura "1" -- "0..1" IDocumentoLegal
  SerieFacturacion "1" --> "*" Factura : numera >
  Factura "0..1" --> "0..1" Factura : rectifica a >
  LineaFactura "*" --> "0..1" ConceptoCatalogo
  Factura "*" --> "0..1" CategoriaFactura
  Presupuesto "1" --> "0..1" Factura : origina >
  Factura "*" --> "1" Cliente
  Factura "*" --> "0..1" Suscripcion
  FacturacionFacade ..> FacturaBuilder
  FacturacionFacade ..> GeneradorDocumentoLegal
}

' ==========================================================
' PARTE 5: PAGOS, CONCILIACIÓN E INCIDENCIAS
' ==========================================================
package "P5. Pagos y Conciliación" {
  interface IPasarelaPago <<interface>> {
    + procesarCargo(cliente : Cliente, importe : BigDecimal) : ResultadoTransaccion
    + verificarWebhook(payload : String, firma : String) : boolean
  }

  class PasarelaStripeAdapter {
    - clienteStripeSdk : Object
    + webhookPagoRecibido(payload : String, firma : String) : void
    + procesarCargo(cliente : Cliente, importe : BigDecimal) : ResultadoTransaccion
    + verificarWebhook(payload : String, firma : String) : boolean
  }

  interface IEstrategiaConciliacion <<interface>> {
    + conciliar(cobro : Cobro, pendientes : List<Factura>) : List<ConciliacionPago>
  }

  class ConciliacionPorReferencia {
    + conciliar(cobro : Cobro, pendientes : List<Factura>) : List<ConciliacionPago>
  }

  class ConciliacionFifoAntiguedad {
    + conciliar(cobro : Cobro, pendientes : List<Factura>) : List<ConciliacionPago>
  }

  class Cobro {
    - idCobro : Long
    - referenciaPasarela : String
    - fechaCobro : LocalDateTime
    - importe : BigDecimal
    - estado : EstadoCobro
  }

  class ConciliacionPago {
    - importeConciliado : BigDecimal
    - fechaConciliacion : LocalDateTime
  }

  class IncidenciaCobro {
    - idIncidencia : Long
    - motivo : String
    - estado : EstadoIncidencia
    - esIncobrable : boolean
    + declararIncobrable() : void
  }

  PasarelaStripeAdapter ..|> IPasarelaPago
  ConciliacionPorReferencia ..|> IEstrategiaConciliacion
  ConciliacionFifoAntiguedad ..|> IEstrategiaConciliacion
  Cobro "1" *-- "*" ConciliacionPago
  ConciliacionPago "*" --> "1" Factura
  IncidenciaCobro "*" --> "1" Factura
  IncidenciaCobro "*" --> "0..1" Cobro
}

' ==========================================================
' PARTE 6: OPERATIVA DIARIA, APROBACIONES Y REPORTING
' ==========================================================
package "P6. Operativa y Aprobaciones" {
  interface IComandoOperativo <<interface>> {
    + ejecutar() : void
    + rechazar(motivo : String) : void
  }

  class SolicitarRectificativaCmd {
    - idFactura : Long
    - motivo : String
    - facade : FacturacionFacade
    + ejecutar() : void
    + rechazar(motivo : String) : void
  }

  class GestorAprobaciones {
    - colaPendientes : List<IComandoOperativo>
    + registrarSolicitud(cmd : IComandoOperativo) : void
    + aprobarSolicitud(id : Long, aprobador : Usuario) : void
  }

  class OperativaDiariaFacade {
    + obtenerKpisFinancieros(desde : LocalDate, hasta : LocalDate) : ResumenKpiDTO
    + iniciarRectificacion(idFactura : Long, motivo : String, solicitante : Usuario) : void
  }

  SolicitarRectificativaCmd ..|> IComandoOperativo
  SolicitarRectificativaCmd --> "1" FacturacionFacade
  GestorAprobaciones o--> "*" IComandoOperativo : <<Command>>
  OperativaDiariaFacade ..> GestorAprobaciones
  OperativaDiariaFacade ..> FacturacionFacade
}

' ==========================================================
' PARTE 7: AUTOMATIZACIÓN, COMUNICACIONES Y CONFIGURACIÓN
' ==========================================================
package "P7. Automatización y Configuración" {
  class ConfiguracionEmisor <<Singleton>> {
    - {static} instance : ConfiguracionEmisor
    - nifEmisor : String
    - razonSocial : String
    - monedaBase : String
    - diasVencimientoDefecto : int
    - ConfiguracionEmisor()
    + {static} getInstance() : ConfiguracionEmisor
  }

  class GestorEventosDominio <<Subject>> {
    - observadores : List<IObservadorEvento>
    + suscribir(obs : IObservadorEvento) : void
    + publicar(evento : EventoDominio) : void
  }

  interface INotificador <<interface>> {
    + enviar(destinatario : String, asunto : String, cuerpo : String) : void
  }

  abstract class NotificadorFactory {
    + {abstract} crearNotificador() : INotificador
    + notificarCliente(c : Cliente, msg : String) : void
  }

  class EmailNotificadorFactory {
    + crearNotificador() : INotificador
  }

  class EmailNotificador {
    + enviar(destinatario : String, asunto : String, cuerpo : String) : void
  }

  class MotorNotificaciones {
    + actualizar(evento : EventoDominio) : void
  }

  class TareaProgramada {
    - idTarea : Long
    - nombre : String
    - expresionCron : String
    + ejecutarCicloFacturacion() : void
  }

  EmailNotificadorFactory --|> NotificadorFactory
  EmailNotificador ..|> INotificador
  EmailNotificadorFactory ..> EmailNotificador : <<Factory Method>>
  MotorNotificaciones ..|> IObservadorEvento
  MotorNotificaciones --> NotificadorFactory
  GestorEventosDominio o--> "*" IObservadorEvento : <<Observer>>
  TareaProgramada ..> FacturacionFacade

  ' Asociaciones de trazabilidad con P1 (Usuario) y P4 (Factura)
  Factura "*" --> "1" ConfiguracionEmisor
  Factura "*" --> "0..1" TareaProgramada
  ConfiguracionEmisor "*" --> "0..1" Usuario : actualizada por >
  TareaProgramada "*" --> "1" Usuario : gestionada por >
}
@enduml
```

---

## 3. Diagramas UML de Secuencia

### En qué consiste
Representa la interacción dinámica y el orden cronológico de los mensajes intercambiados entre actores y objetos del sistema para resolver los dos casos de uso críticos de negocio que atraviesan transversalmente los 7 módulos.

### Especificación Técnica

* **Sincronía y focos de control:** Se utilizan mensajes síncronos (`->`) con barras de activación (`activate`/`deactivate`) para las operaciones transaccionales críticas y mensajes asíncronos (`->>`) para la recepción de webhooks externos y la publicación de eventos de dominio.
* **Trazabilidad 1:1 con el Diagrama de Clases:** Cada participante corresponde a una instancia de clase o interfaz definida en el modelo estático, y cada firma de mensaje coincide con las operaciones declaradas en dichas clases.

### Justificación de Diseño

* **Atomicidad en numeración y sellado (Escenario A):** La asignación del número correlativo (`SerieFacturacion.asignarSiguienteNumero()`) ocurre estrictamente dentro de la transición `BorradorState --> EmitidaState` inmediatamente antes del sellado `SHA-256` del PDF (`GeneradorPdfLegal`). Esto impide tanto la existencia de facturas emitidas sin numerar como los saltos en la serie fiscal si falla la creación previa.
* **Resiliencia mediante bus asíncrono (Escenario A):** Al despachar `EventoFacturaEmitida` de forma asíncrona (`->>`) hacia `ServicioAuditoria` y `MotorNotificaciones`, una caída temporal del servidor SMTP no revierte ni bloquea la emisión contable de la factura.
* **Segregación de funciones (Escenario B):** La rectificación de una factura emitida exige un flujo en dos fases mediante el patrón `Command`: el gestor operativo registra la solicitud (`SolicitarRectificativaCmd`) y solo cuando el supervisor la aprueba (`aprobarSolicitud`) se ejecuta la transición `EmitidaState --> RectificadaState`.

### Código PlantUML — Escenario A: Facturación Recurrente Automática, Emisión Inmutable y Notificación (`03a_secuencia_facturacion_auto.puml`)

```plantuml
@startuml
autonumber
skinparam sequenceMessageAlign center

actor "Planificador (Cron)" as Cron
participant ": TareaProgramada" as Tarea
participant ": Suscripcion" as Susc
participant ": IEstrategiaProrrateo" as Strat
participant ": FacturacionFacade" as Facade
participant ": FacturaBuilder" as Builder
participant ": SerieFacturacion" as Serie
participant "f : Factura" as Fact
participant ": BorradorState" as Borrador
participant ": GeneradorPdfLegal" as GenPDF
participant ": GestorEventosDominio" as Bus
participant ": ServicioAuditoria" as Audit
participant ": MotorNotificaciones" as Notif

Cron -> Tarea : ejecutarCicloFacturacion()
activate Tarea

Tarea -> Susc : calcularCuotaPeriodo(fechaCorte)
activate Susc
Susc -> Strat : calcularImporteProporcional(base, inicio, fin)
activate Strat
Strat --> Susc : importeCalculado
deactivate Strat
Susc --> Tarea : importeCalculado
deactivate Susc

Tarea -> Facade : crearYEmitirDesdeSuscripcion(Susc)
activate Facade

Facade -> Builder : reset()
Facade -> Builder : setCliente(Susc.cliente)
Facade -> Builder : addLinea(desc, 1, importeCalculado, iva)
Facade -> Builder : build()
activate Builder
create Fact
Builder --> Fact : <<create>> (estado = BorradorState)
Builder --> Facade : f
deactivate Builder

Facade -> Fact : emitir(Serie)
activate Fact
Fact -> Borrador : emitir(f, Serie)
activate Borrador
Borrador -> Serie : asignarSiguienteNumero()
activate Serie
Serie --> Borrador : "F2026-00042"
deactivate Serie
Borrador -> Fact : setNumeroCorrelativo("F2026-00042")
Borrador -> Fact : setEstado(new EmitidaState())
deactivate Borrador
deactivate Fact

Facade -> GenPDF : generar(f)
activate GenPDF
GenPDF -> GenPDF : validarDatosFiscales(f)
GenPDF -> GenPDF : renderizarContenido(f)
GenPDF -> GenPDF : calcularHashSHA256(bytes)
GenPDF --> Facade : docLegalPDF
deactivate GenPDF

Facade -> Bus : publicar(EventoFacturaEmitida)
activate Bus
Bus ->> Audit : actualizar(EventoFacturaEmitida)
Bus ->> Notif : actualizar(EventoFacturaEmitida)
deactivate Bus

Facade --> Tarea : f
deactivate Facade
deactivate Tarea
@enduml
```

### Código PlantUML — Escenario B: Cobro por Pasarela Externa, Conciliación y Solicitud de Rectificación (`03b_secuencia_cobro_rectificativa.puml`)

```plantuml
@startuml
autonumber
skinparam sequenceMessageAlign center

actor "Pasarela Externa" as Gateway
participant ": PasarelaStripeAdapter" as Adapter
participant ": IEstrategiaConciliacion" as ConcilStrat
actor "Gestor Operativo" as Gestor
actor "Supervisor" as Super
participant ": OperativaDiariaFacade" as OpFacade
participant ": GestorAprobaciones" as Aprob
participant "cmd : SolicitarRectificativaCmd" as Cmd
participant ": FacturacionFacade" as FactFacade
participant "fOrig : Factura" as FOrig
participant ": EmitidaState" as Emitida

== Fase 1: Recepción de Webhook y Conciliación Automática (Parte 5 -> Parte 4) ==
Gateway ->> Adapter : webhookPagoRecibido(payload, firma)
activate Adapter
Adapter -> Adapter : verificarWebhook(payload, firma)
Adapter -> ConcilStrat : conciliar(cobro, facturasPendientes)
activate ConcilStrat
ConcilStrat --> Adapter : listaConciliacionPago
deactivate ConcilStrat
deactivate Adapter

== Fase 2: Solicitud de Rectificación con Flujo de Aprobación (Parte 6 -> Parte 4 -> Parte 1) ==
Gestor -> OpFacade : iniciarRectificacion(idFactura, motivo, Gestor)
activate OpFacade
create Cmd
OpFacade --> Cmd : <<create>> SolicitarRectificativaCmd(idFactura, motivo)
OpFacade -> Aprob : registrarSolicitud(cmd)
activate Aprob
Aprob --> OpFacade : idSolicitud
deactivate Aprob
OpFacade --> Gestor : solicitudPendiente(idSolicitud)
deactivate OpFacade

Super -> Aprob : aprobarSolicitud(idSolicitud, Super)
activate Aprob
Aprob -> Cmd : ejecutar()
activate Cmd
Cmd -> FactFacade : emitirRectificativa(idFactura, motivo)
activate FactFacade
FactFacade -> FOrig : generarRectificativa(motivo)
activate FOrig
FOrig -> Emitida : rectificar(fOrig, motivo)
activate Emitida
Emitida -> FOrig : setEstado(new RectificadaState())
Emitida --> FOrig : fRectificativa (emitida)
deactivate Emitida
FOrig --> FactFacade : fRectificativa
deactivate FOrig
FactFacade --> Cmd : fRectificativa
deactivate FactFacade
deactivate Cmd
deactivate Aprob
@enduml
```

---

## 4. Diagrama de Arquitectura y Componentes UML

### En qué consiste
Define la organización macroestructural de TurbineH descomponiendo el software en capas lógicas y componentes modulares (`<<component>>`), especificando sus interfaces provistas y requeridas, conectores de comunicación, nodos de persistencia/infraestructura externa y restricciones arquitectónicas.

### Especificación Técnica

* **Estilo Arquitectónico:** **Monolito Modular en Capas ($n$-Tier) combinado con Arquitectura Dirigida por Eventos (EDA)** interna.
* **Capas del Sistema:**
  1. *Capa de Presentación:* Interfaz Web Operativa (SPA) para personal interno y Portal Autoservicio para clientes.
  2. *Capa de Aplicación y Seguridad Transversal:* Filtro de seguridad RBAC/JWT (`P1`) y API de operativa diaria/reporting (`P6`).
  3. *Capa de Dominio Modular:* Subsistemas `P2`, `P3`, `P4`, `P5` y `P7` comunicados mediante interfaces explícitas y el `Bus de Eventos de Dominio (EDA)`.
  4. *Capa de Persistencia e Infraestructura:* SGBD Relacional (Oracle/PostgreSQL), almacenamiento inmutable WORM para PDFs legales, pasarelas de pago externas (Stripe/SEPA) y servidor SMTP.
* **Restricciones Arquitectónicas:**
  1. *Aislamiento de capas:* La Capa de Presentación tiene prohibido el acceso directo a la Capa de Persistencia; toda petición atraviesa `ISeguridadAcceso`.
  2. *Exclusividad de escritura legal:* Solo el componente `P4: Facturación y Documentos` posee permisos de escritura sobre el `Almacenamiento WORM (PDFs Legales)`, impidiendo borrados o sobrescrituras posteriores.

### Justificación de Diseño

* **Consistencia ACID vs. Desacoplamiento:** Un sistema contable y de facturación requiere transacciones ACID estrictas al emitir facturas y conciliar cobros, lo que descarta una arquitectura de microservicios distribuida con complejidad innecesaria. El **Monolito Modular** mantiene transacciones locales sobre un único SGBD relacional mientras preserva fronteras estrictas por componente para que los 7 integrantes trabajen sin conflictos.
* **Atributos de Calidad Garantizados:**
  * *Integridad y Seguridad:* Aseguradas por el filtro transversal `ISeguridadAcceso`, el sellado WORM y las transacciones ACID.
  * *Mantenibilidad y Extensibilidad:* Logradas mediante el bajo acoplamiento entre componentes y el bus de eventos EDA, que permite añadir nuevos consumidores (por ejemplo, exportación contable a ERP externo) sin modificar los módulos emisores.

### Código PlantUML (`04_arquitectura_componentes.puml`)

```plantuml
@startuml
skinparam componentStyle uml2
skinparam linetype ortho
skinparam packageStyle rectangle

' ==========================================================
' CAPA DE PRESENTACIÓN (CLIENTE)
' ==========================================================
package "Capa de Presentación" #F4F7FA {
  [Interfaz Web Operativa (SPA)] as UI_Op
  [Portal Autoservicio Cliente] as UI_Cli
}

' ==========================================================
' CAPA DE APLICACIÓN Y SEGURIDAD TRANSVERSAL
' ==========================================================
package "Capa de Aplicación y Seguridad" #EBF3FA {
  interface "ISeguridadAcceso" as ISec
  component "P1: Seguridad, Roles y Auditoría" as Comp_P1 {
    [ControlAccesoFilter]
    [ServicioAuditoria]
  }
  Comp_P1 -up- ISec

  interface "IOperativaAPI" as IOp
  component "P6: Operativa, Aprobaciones y Reporting" as Comp_P6 {
    [OperativaDiariaFacade]
    [GestorAprobaciones]
    [MotorReportingKPI]
  }
  Comp_P6 -up- IOp
}

UI_Op ..> ISec : <<HTTPS/JWT>>
UI_Op ..> IOp : <<REST API>>
UI_Cli ..> ISec : <<HTTPS/JWT>>

' ==========================================================
' CAPA DE DOMINIO MODULAR (NÚCLEO DE NEGOCIO)
' ==========================================================
package "Capa de Dominio Modular" #FFFFFF {
  interface "IClientes" as ICli
  component "P2: Clientes y Comercial" as Comp_P2
  Comp_P2 -up- ICli

  interface "ISuscripciones" as ISusc
  component "P3: Suscripciones y Tarifas" as Comp_P3
  Comp_P3 -up- ISusc

  interface "IFacturacion" as IFact
  component "P4: Facturación y Documentos" as Comp_P4 {
    [FacturacionFacade]
    [MotorInmutabilidadState]
    [GeneradorDocumentosLegales]
  }
  Comp_P4 -up- IFact

  interface "IPagosConciliacion" as IPagos
  component "P5: Pagos e Incidencias" as Comp_P5 {
    [MotorConciliacion]
    [PasarelaPagoAdapter]
  }
  Comp_P5 -up- IPagos

  interface "IAutomatizacionConfig" as IAuto
  component "P7: Automatización y Config" as Comp_P7 {
    [PlanificadorBatch]
    [MotorNotificaciones]
    [ConfiguracionEmisor <<Singleton>>]
  }
  Comp_P7 -up- IAuto

  queue "Bus de Eventos de Dominio (EDA)" as EventBus
}

' Conectores entre componentes (Interfaces requeridas -> provistas)
Comp_P6 ..> IFact : <<use>>
Comp_P6 ..> IPagos : <<use>>
Comp_P3 ..> ICli : <<use>>
Comp_P4 ..> ICli : <<use>>
Comp_P4 ..> ISusc : <<use>>
Comp_P4 ..> IAuto : <<consulta config>>
Comp_P5 ..> IFact : <<use>>
Comp_P7 ..> ISusc : <<dispara ciclo>>
Comp_P7 ..> IFact : <<emite lote>>

' Conexiones al Bus de Eventos
Comp_P3 --> EventBus : publica
Comp_P4 --> EventBus : publica
Comp_P5 --> EventBus : publica
EventBus --> Comp_P1 : audita
EventBus --> Comp_P7 : notifica

' ==========================================================
' CAPA DE PERSISTENCIA E INFRAESTRUCTURA
' ==========================================================
package "Capa de Persistencia e Infraestructura" #F9F9F9 {
  database "SGBD Relacional (Oracle/PostgreSQL)" as DB
  folder "Almacenamiento WORM (PDFs Legales)" as StoragePDF
  cloud "Pasarelas Pago (Stripe/SEPA)" as ExtPay
  cloud "Servidor Correo (SMTP)" as ExtMail
}

Comp_P1 --> DB : JDBC/JPA
Comp_P2 --> DB : JDBC/JPA
Comp_P3 --> DB : JDBC/JPA
Comp_P4 --> DB : JDBC/JPA
Comp_P4 --> StoragePDF : escritura inmutable
Comp_P5 --> DB : JDBC/JPA
Comp_P6 --> DB : JDBC/JPA
Comp_P7 --> DB : JDBC/JPA
Comp_P5 ..> ExtPay : <<HTTPS/Webhook>>
Comp_P7 ..> ExtMail : <<SMTP/TLS>>
@enduml
```
