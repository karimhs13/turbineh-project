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