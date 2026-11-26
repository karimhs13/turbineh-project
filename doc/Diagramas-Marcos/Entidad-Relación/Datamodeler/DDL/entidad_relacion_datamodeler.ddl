-- Generado por Oracle SQL Developer Data Modeler 24.3.1.351.0831
--   en:        2026-11-26 10:04:53 CET
--   sitio:      Oracle Database 21c
--   tipo:      Oracle Database 21c



-- predefined type, no DDL - MDSYS.SDO_GEOMETRY

-- predefined type, no DDL - XMLTYPE

CREATE TABLE CATEGORIA_FACTURA 
    ( 
     id_categoria NUMBER (10)  NOT NULL , 
     nombre       VARCHAR2 (60)  NOT NULL , 
     activa       NUMBER (1) DEFAULT 1  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE CATEGORIA_FACTURA 
    ADD CONSTRAINT ck_cat_factura_activa 
    CHECK (activa IN (0, 1))
;
ALTER TABLE CATEGORIA_FACTURA 
    ADD CONSTRAINT pk_categoria_factura PRIMARY KEY ( id_categoria ) ;

ALTER TABLE CATEGORIA_FACTURA 
    ADD CONSTRAINT uk_cat_factura_nombre UNIQUE ( nombre ) ;

CREATE TABLE CLIENTE 
    ( 
     id_cliente       NUMBER (10)  NOT NULL , 
     nif_cif          VARCHAR2 (20)  NOT NULL , 
     razon_social     VARCHAR2 (150)  NOT NULL , 
     direccion_fiscal VARCHAR2 (250)  NOT NULL , 
     pais_iso         CHAR (2) DEFAULT 'ES'  NOT NULL , 
     estado_cliente   VARCHAR2 (20)  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE CLIENTE 
    ADD CONSTRAINT ck_cliente_estado 
    CHECK (estado_cliente IN ('ACTIVO', 'MOROSO', 'BAJA'))
;
ALTER TABLE CLIENTE 
    ADD CONSTRAINT pk_cliente PRIMARY KEY ( id_cliente ) ;

ALTER TABLE CLIENTE 
    ADD CONSTRAINT uk_cliente_nif UNIQUE ( nif_cif ) ;

CREATE TABLE CLIENTE_SEGMENTO 
    ( 
     id_cliente      NUMBER (10)  NOT NULL , 
     id_segmento     NUMBER (10)  NOT NULL , 
     fecha_inclusion DATE DEFAULT SYSDATE  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE CLIENTE_SEGMENTO 
    ADD CONSTRAINT pk_cliente_segmento PRIMARY KEY ( id_cliente, id_segmento ) ;

CREATE TABLE COBRO 
    ( 
     id_cobro            NUMBER (10)  NOT NULL , 
     id_cliente          NUMBER (10)  NOT NULL , 
     referencia_pasarela VARCHAR2 (80)  NOT NULL , 
     metodo_pago         VARCHAR2 (30)  NOT NULL , 
     fecha_cobro         TIMESTAMP  NOT NULL , 
     importe             NUMBER (12,2)  NOT NULL , 
     estado              VARCHAR2 (20)  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE COBRO 
    ADD CONSTRAINT ck_cobro_estado 
    CHECK (estado IN ('PENDIENTE', 'VERIFICADO', 'FALLIDO', 'DEVUELTO'))
;


ALTER TABLE COBRO 
    ADD CONSTRAINT ck_cobro_importe 
    CHECK (importe > 0)
;
ALTER TABLE COBRO 
    ADD CONSTRAINT pk_cobro PRIMARY KEY ( id_cobro ) ;

ALTER TABLE COBRO 
    ADD CONSTRAINT uk_cobro_referencia UNIQUE ( referencia_pasarela ) ;

CREATE TABLE CONCEPTO_CATALOGO 
    ( 
     id_concepto      NUMBER (10)  NOT NULL , 
     codigo           VARCHAR2 (30)  NOT NULL , 
     descripcion      VARCHAR2 (200)  NOT NULL , 
     precio_defecto   NUMBER (12,2)  NOT NULL , 
     impuesto_defecto NUMBER (5,2)  NOT NULL , 
     activo           NUMBER (1) DEFAULT 1  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE CONCEPTO_CATALOGO 
    ADD CONSTRAINT ck_concepto_activo 
    CHECK (activo IN (0, 1))
;
ALTER TABLE CONCEPTO_CATALOGO 
    ADD CONSTRAINT pk_concepto_catalogo PRIMARY KEY ( id_concepto ) ;

ALTER TABLE CONCEPTO_CATALOGO 
    ADD CONSTRAINT uk_concepto_codigo UNIQUE ( codigo ) ;

CREATE TABLE CONCILIACION_PAGO 
    ( 
     id_cobro           NUMBER (10)  NOT NULL , 
     id_factura         NUMBER (10)  NOT NULL , 
     importe_conciliado NUMBER (12,2)  NOT NULL , 
     fecha_conciliacion TIMESTAMP DEFAULT CURRENT_TIMESTAMP  NOT NULL , 
     tipo_conciliacion  VARCHAR2 (20)  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE CONCILIACION_PAGO 
    ADD CONSTRAINT ck_concil_importe 
    CHECK (importe_conciliado > 0)
;
ALTER TABLE CONCILIACION_PAGO 
    ADD CONSTRAINT pk_conciliacion_pago PRIMARY KEY ( id_cobro, id_factura ) ;

CREATE TABLE CONFIGURACION_EMISOR 
    ( 
     id_config                NUMBER (1)  NOT NULL , 
     id_usuario_modificacion  NUMBER (10) , 
     nif_emisor               VARCHAR2 (20)  NOT NULL , 
     razon_social_emisor      VARCHAR2 (150)  NOT NULL , 
     moneda_base              CHAR (3) DEFAULT 'EUR'  NOT NULL , 
     dias_vencimiento_defecto NUMBER (3) DEFAULT 30  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE CONFIGURACION_EMISOR 
    ADD CONSTRAINT ck_config_singleton 
    CHECK (id_config = 1)
;
ALTER TABLE CONFIGURACION_EMISOR 
    ADD CONSTRAINT pk_configuracion_emisor PRIMARY KEY ( id_config ) ;

CREATE TABLE CONTACTO_CLIENTE 
    ( 
     id_contacto  NUMBER (10)  NOT NULL , 
     id_cliente   NUMBER (10)  NOT NULL , 
     nombre       VARCHAR2 (100)  NOT NULL , 
     email        VARCHAR2 (120)  NOT NULL , 
     telefono     VARCHAR2 (25) , 
     es_principal NUMBER (1) DEFAULT 0  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE CONTACTO_CLIENTE 
    ADD CONSTRAINT ck_contacto_principal 
    CHECK (es_principal IN (0, 1))
;
ALTER TABLE CONTACTO_CLIENTE 
    ADD CONSTRAINT pk_contacto_cliente PRIMARY KEY ( id_contacto ) ;

CREATE TABLE DOCUMENTO_LEGAL_PDF 
    ( 
     id_documento        NUMBER (10)  NOT NULL , 
     id_factura          NUMBER (10)  NOT NULL , 
     ruta_almacenamiento VARCHAR2 (300)  NOT NULL , 
     hash_sha256         CHAR (64)  NOT NULL , 
     version_plantilla   VARCHAR2 (20)  NOT NULL , 
     fecha_sellado       TIMESTAMP DEFAULT CURRENT_TIMESTAMP  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE DOCUMENTO_LEGAL_PDF 
    ADD CONSTRAINT pk_documento_legal_pdf PRIMARY KEY ( id_documento ) ;

ALTER TABLE DOCUMENTO_LEGAL_PDF 
    ADD CONSTRAINT uk_docpdf_factura UNIQUE ( id_factura ) ;

CREATE TABLE FACTURA 
    ( 
     id_factura             NUMBER (10)  NOT NULL , 
     id_cliente             NUMBER (10)  NOT NULL , 
     id_config              NUMBER (1) DEFAULT 1  NOT NULL , 
     id_suscripcion         NUMBER (10) , 
     id_serie               NUMBER (10) , 
     id_categoria           NUMBER (10) , 
     id_presupuesto_origen  NUMBER (10) , 
     id_factura_rectificada NUMBER (10) , 
     id_tarea_origen        NUMBER (10) , 
     numero_correlativo     VARCHAR2 (35) , 
     estado                 VARCHAR2 (20)  NOT NULL , 
     fecha_emision          DATE  NOT NULL , 
     fecha_vencimiento      DATE , 
     base_imponible         NUMBER (12,2)  NOT NULL , 
     total_impuestos        NUMBER (12,2)  NOT NULL , 
     importe_total          NUMBER (12,2)  NOT NULL , 
     divisa                 CHAR (3) DEFAULT 'EUR'  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE FACTURA 
    ADD CONSTRAINT ck_factura_estado 
    CHECK (estado IN ('BORRADOR', 'EMITIDA', 'PAGADA_PARCIAL', 'PAGADA', 'RECTIFICADA', 'ANULADA', 'INCOBRABLE'))
;
ALTER TABLE FACTURA 
    ADD CONSTRAINT pk_factura PRIMARY KEY ( id_factura ) ;

ALTER TABLE FACTURA 
    ADD CONSTRAINT uk_factura_numero UNIQUE ( numero_correlativo ) ;

ALTER TABLE FACTURA 
    ADD CONSTRAINT uk_factura_presupuesto UNIQUE ( id_presupuesto_origen ) ;

ALTER TABLE FACTURA 
    ADD CONSTRAINT uk_factura_rectificada UNIQUE ( id_factura_rectificada ) ;

CREATE TABLE INCIDENCIA_COBRO 
    ( 
     id_incidencia NUMBER (10)  NOT NULL , 
     id_factura    NUMBER (10)  NOT NULL , 
     id_cobro      NUMBER (10) , 
     motivo        VARCHAR2 (200)  NOT NULL , 
     estado        VARCHAR2 (25)  NOT NULL , 
     es_incobrable NUMBER (1) DEFAULT 0  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE INCIDENCIA_COBRO 
    ADD CONSTRAINT ck_incidencia_incobrable 
    CHECK (es_incobrable IN (0, 1))
;
ALTER TABLE INCIDENCIA_COBRO 
    ADD CONSTRAINT pk_incidencia_cobro PRIMARY KEY ( id_incidencia ) ;

CREATE TABLE LINEA_FACTURA 
    ( 
     id_factura           NUMBER (10)  NOT NULL , 
     num_linea            NUMBER (4)  NOT NULL , 
     id_concepto          NUMBER (10) , 
     descripcion          VARCHAR2 (250)  NOT NULL , 
     cantidad             NUMBER (10,3)  NOT NULL , 
     precio_unitario      NUMBER (12,2)  NOT NULL , 
     porcentaje_descuento NUMBER (5,2) DEFAULT 0  NOT NULL , 
     porcentaje_impuesto  NUMBER (5,2)  NOT NULL , 
     importe_linea        NUMBER (12,2)  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE LINEA_FACTURA 
    ADD CONSTRAINT pk_linea_factura PRIMARY KEY ( id_factura, num_linea ) ;

CREATE TABLE NOTIFICACION 
    ( 
     id_notificacion NUMBER (12)  NOT NULL , 
     id_cliente      NUMBER (10)  NOT NULL , 
     id_factura      NUMBER (10) , 
     canal           VARCHAR2 (20)  NOT NULL , 
     destinatario    VARCHAR2 (150)  NOT NULL , 
     estado_envio    VARCHAR2 (20)  NOT NULL , 
     fecha_envio     TIMESTAMP 
    ) 
    LOGGING 
;

ALTER TABLE NOTIFICACION 
    ADD CONSTRAINT ck_notif_estado 
    CHECK (estado_envio IN ('PENDIENTE', 'ENVIADA', 'FALLIDA'))
;
ALTER TABLE NOTIFICACION 
    ADD CONSTRAINT pk_notificacion PRIMARY KEY ( id_notificacion ) ;

CREATE TABLE PERMISO 
    ( 
     id_permiso NUMBER (10)  NOT NULL , 
     codigo     VARCHAR2 (60)  NOT NULL , 
     modulo     VARCHAR2 (50)  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE PERMISO 
    ADD CONSTRAINT pk_permiso PRIMARY KEY ( id_permiso ) ;

ALTER TABLE PERMISO 
    ADD CONSTRAINT uk_permiso_codigo UNIQUE ( codigo ) ;

CREATE TABLE PLAN 
    ( 
     id_plan      NUMBER (10)  NOT NULL , 
     codigo_plan  VARCHAR2 (30)  NOT NULL , 
     nombre       VARCHAR2 (100)  NOT NULL , 
     periodicidad VARCHAR2 (20)  NOT NULL , 
     activo       NUMBER (1) DEFAULT 1  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE PLAN 
    ADD CONSTRAINT ck_plan_activo 
    CHECK (activo IN (0, 1))
;


ALTER TABLE PLAN 
    ADD CONSTRAINT ck_plan_periodicidad 
    CHECK (periodicidad IN ('MENSUAL', 'TRIMESTRAL', 'ANUAL'))
;
ALTER TABLE PLAN 
    ADD CONSTRAINT pk_plan PRIMARY KEY ( id_plan ) ;

ALTER TABLE PLAN 
    ADD CONSTRAINT uk_plan_codigo UNIQUE ( codigo_plan ) ;

CREATE TABLE PLAN_TARIFA 
    ( 
     id_plan               NUMBER (10)  NOT NULL , 
     id_tarifa             NUMBER (10)  NOT NULL , 
     fecha_inicio_vigencia DATE  NOT NULL , 
     fecha_fin_vigencia    DATE 
    ) 
    LOGGING 
;

ALTER TABLE PLAN_TARIFA 
    ADD CONSTRAINT pk_plan_tarifa PRIMARY KEY ( id_plan, id_tarifa ) ;

CREATE TABLE PRESUPUESTO 
    ( 
     id_presupuesto     NUMBER (10)  NOT NULL , 
     id_cliente         NUMBER (10)  NOT NULL , 
     numero_presupuesto VARCHAR2 (30)  NOT NULL , 
     fecha_emision      DATE  NOT NULL , 
     fecha_validez      DATE , 
     estado             VARCHAR2 (20)  NOT NULL , 
     importe_total      NUMBER (12,2)  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE PRESUPUESTO 
    ADD CONSTRAINT ck_presupuesto_estado 
    CHECK (estado IN ('BORRADOR', 'ENVIADO', 'ACEPTADO', 'RECHAZADO', 'CONVERTIDO'))
;
ALTER TABLE PRESUPUESTO 
    ADD CONSTRAINT pk_presupuesto PRIMARY KEY ( id_presupuesto ) ;

ALTER TABLE PRESUPUESTO 
    ADD CONSTRAINT uk_presupuesto_numero UNIQUE ( numero_presupuesto ) ;

CREATE TABLE REGISTRO_AUDITORIA 
    ( 
     id_auditoria     NUMBER (15)  NOT NULL , 
     id_usuario       NUMBER (10)  NOT NULL , 
     entidad_afectada VARCHAR2 (60)  NOT NULL , 
     id_entidad       VARCHAR2 (50)  NOT NULL , 
     accion           VARCHAR2 (40)  NOT NULL , 
     fecha_hora       TIMESTAMP DEFAULT CURRENT_TIMESTAMP  NOT NULL , 
     detalle_json     CLOB 
    ) 
    LOGGING 
;

ALTER TABLE REGISTRO_AUDITORIA 
    ADD CONSTRAINT pk_registro_auditoria PRIMARY KEY ( id_auditoria ) ;

CREATE TABLE ROL 
    ( 
     id_rol      NUMBER (10)  NOT NULL , 
     nombre      VARCHAR2 (50)  NOT NULL , 
     descripcion VARCHAR2 (200) 
    ) 
    LOGGING 
;

ALTER TABLE ROL 
    ADD CONSTRAINT pk_rol PRIMARY KEY ( id_rol ) ;

ALTER TABLE ROL 
    ADD CONSTRAINT uk_rol_nombre UNIQUE ( nombre ) ;

CREATE TABLE ROL_PERMISO 
    ( 
     id_rol     NUMBER (10)  NOT NULL , 
     id_permiso NUMBER (10)  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE ROL_PERMISO 
    ADD CONSTRAINT pk_rol_permiso PRIMARY KEY ( id_rol, id_permiso ) ;

CREATE TABLE SEGMENTO 
    ( 
     id_segmento NUMBER (10)  NOT NULL , 
     nombre      VARCHAR2 (60)  NOT NULL , 
     criterio    VARCHAR2 (200) 
    ) 
    LOGGING 
;

ALTER TABLE SEGMENTO 
    ADD CONSTRAINT pk_segmento PRIMARY KEY ( id_segmento ) ;

ALTER TABLE SEGMENTO 
    ADD CONSTRAINT uk_segmento_nombre UNIQUE ( nombre ) ;

CREATE TABLE SERIE_FACTURACION 
    ( 
     id_serie           NUMBER (10)  NOT NULL , 
     prefijo            VARCHAR2 (15)  NOT NULL , 
     anio_fiscal        NUMBER (4)  NOT NULL , 
     ultimo_correlativo NUMBER (10) DEFAULT 0  NOT NULL , 
     activa             NUMBER (1) DEFAULT 1  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE SERIE_FACTURACION 
    ADD CONSTRAINT ck_serie_activa 
    CHECK (activa IN (0, 1))
;
ALTER TABLE SERIE_FACTURACION 
    ADD CONSTRAINT pk_serie_facturacion PRIMARY KEY ( id_serie ) ;

ALTER TABLE SERIE_FACTURACION 
    ADD CONSTRAINT uk_serie_prefijo_anio UNIQUE ( prefijo , anio_fiscal ) ;

CREATE TABLE SOLICITUD_APROBACION 
    ( 
     id_solicitud   NUMBER (10)  NOT NULL , 
     id_solicitante NUMBER (10)  NOT NULL , 
     id_aprobador   NUMBER (10) , 
     id_factura     NUMBER (10) , 
     tipo_operacion VARCHAR2 (40)  NOT NULL , 
     estado         VARCHAR2 (20)  NOT NULL , 
     justificacion  VARCHAR2 (300) 
    ) 
    LOGGING 
;

ALTER TABLE SOLICITUD_APROBACION 
    ADD CONSTRAINT ck_aprob_estado 
    CHECK (estado IN ('PENDIENTE', 'APROBADA', 'RECHAZADA'))
;
ALTER TABLE SOLICITUD_APROBACION 
    ADD CONSTRAINT pk_solicitud_aprobacion PRIMARY KEY ( id_solicitud ) ;

CREATE TABLE SUSCRIPCION 
    ( 
     id_suscripcion      NUMBER (10)  NOT NULL , 
     id_cliente          NUMBER (10)  NOT NULL , 
     id_plan             NUMBER (10)  NOT NULL , 
     fecha_inicio        DATE  NOT NULL , 
     fecha_fin           DATE , 
     proxima_facturacion DATE , 
     estado              VARCHAR2 (20)  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE SUSCRIPCION 
    ADD CONSTRAINT ck_suscripcion_estado 
    CHECK (estado IN ('ACTIVA', 'PAUSADA', 'CANCELADA'))
;
ALTER TABLE SUSCRIPCION 
    ADD CONSTRAINT pk_suscripcion PRIMARY KEY ( id_suscripcion ) ;

CREATE TABLE TAREA_PROGRAMADA 
    ( 
     id_tarea               NUMBER (10)  NOT NULL , 
     id_usuario_responsable NUMBER (10)  NOT NULL , 
     nombre                 VARCHAR2 (80)  NOT NULL , 
     expresion_cron         VARCHAR2 (40)  NOT NULL , 
     ultima_ejecucion       TIMESTAMP , 
     estado                 VARCHAR2 (20)  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE TAREA_PROGRAMADA 
    ADD CONSTRAINT ck_tarea_estado 
    CHECK (estado IN ('ACTIVA', 'PAUSADA', 'ERROR'))
;
ALTER TABLE TAREA_PROGRAMADA 
    ADD CONSTRAINT pk_tarea_programada PRIMARY KEY ( id_tarea ) ;

ALTER TABLE TAREA_PROGRAMADA 
    ADD CONSTRAINT uk_tarea_nombre UNIQUE ( nombre ) ;

CREATE TABLE TARIFA 
    ( 
     id_tarifa     NUMBER (10)  NOT NULL , 
     importe_base  NUMBER (12,2)  NOT NULL , 
     divisa        CHAR (3) DEFAULT 'EUR'  NOT NULL , 
     tipo_impuesto NUMBER (5,2)  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE TARIFA 
    ADD CONSTRAINT ck_tarifa_importe 
    CHECK (importe_base >= 0)
;


ALTER TABLE TARIFA 
    ADD CONSTRAINT ck_tarifa_impuesto 
    CHECK (tipo_impuesto >= 0)
;
ALTER TABLE TARIFA 
    ADD CONSTRAINT pk_tarifa PRIMARY KEY ( id_tarifa ) ;

CREATE TABLE USUARIO 
    ( 
     id_usuario     NUMBER (10)  NOT NULL , 
     username       VARCHAR2 (50)  NOT NULL , 
     email          VARCHAR2 (120)  NOT NULL , 
     password_hash  VARCHAR2 (255)  NOT NULL , 
     activo         NUMBER (1) DEFAULT 1  NOT NULL , 
     fecha_creacion TIMESTAMP DEFAULT CURRENT_TIMESTAMP  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE USUARIO 
    ADD CONSTRAINT ck_usuario_activo 
    CHECK (activo IN (0, 1))
;
ALTER TABLE USUARIO 
    ADD CONSTRAINT pk_usuario PRIMARY KEY ( id_usuario ) ;

ALTER TABLE USUARIO 
    ADD CONSTRAINT uk_usuario_email UNIQUE ( email ) ;

ALTER TABLE USUARIO 
    ADD CONSTRAINT uk_usuario_username UNIQUE ( username ) ;

CREATE TABLE USUARIO_ROL 
    ( 
     id_usuario       NUMBER (10)  NOT NULL , 
     id_rol           NUMBER (10)  NOT NULL , 
     fecha_asignacion DATE DEFAULT SYSDATE  NOT NULL 
    ) 
    LOGGING 
;

ALTER TABLE USUARIO_ROL 
    ADD CONSTRAINT pk_usuario_rol PRIMARY KEY ( id_usuario, id_rol ) ;

ALTER TABLE SOLICITUD_APROBACION 
    ADD CONSTRAINT fk_aprob_aprobador FOREIGN KEY 
    ( 
     id_aprobador
    ) 
    REFERENCES USUARIO 
    ( 
     id_usuario
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE SOLICITUD_APROBACION 
    ADD CONSTRAINT fk_aprob_factura FOREIGN KEY 
    ( 
     id_factura
    ) 
    REFERENCES FACTURA 
    ( 
     id_factura
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE SOLICITUD_APROBACION 
    ADD CONSTRAINT fk_aprob_solicitante FOREIGN KEY 
    ( 
     id_solicitante
    ) 
    REFERENCES USUARIO 
    ( 
     id_usuario
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE REGISTRO_AUDITORIA 
    ADD CONSTRAINT fk_auditoria_usuario FOREIGN KEY 
    ( 
     id_usuario
    ) 
    REFERENCES USUARIO 
    ( 
     id_usuario
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE CLIENTE_SEGMENTO 
    ADD CONSTRAINT fk_cliseg_cliente FOREIGN KEY 
    ( 
     id_cliente
    ) 
    REFERENCES CLIENTE 
    ( 
     id_cliente
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE CLIENTE_SEGMENTO 
    ADD CONSTRAINT fk_cliseg_segmento FOREIGN KEY 
    ( 
     id_segmento
    ) 
    REFERENCES SEGMENTO 
    ( 
     id_segmento
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE COBRO 
    ADD CONSTRAINT fk_cobro_cliente FOREIGN KEY 
    ( 
     id_cliente
    ) 
    REFERENCES CLIENTE 
    ( 
     id_cliente
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE CONCILIACION_PAGO 
    ADD CONSTRAINT fk_concil_cobro FOREIGN KEY 
    ( 
     id_cobro
    ) 
    REFERENCES COBRO 
    ( 
     id_cobro
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE CONCILIACION_PAGO 
    ADD CONSTRAINT fk_concil_factura FOREIGN KEY 
    ( 
     id_factura
    ) 
    REFERENCES FACTURA 
    ( 
     id_factura
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE CONFIGURACION_EMISOR 
    ADD CONSTRAINT fk_config_usuario FOREIGN KEY 
    ( 
     id_usuario_modificacion
    ) 
    REFERENCES USUARIO 
    ( 
     id_usuario
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE CONTACTO_CLIENTE 
    ADD CONSTRAINT fk_contacto_cliente FOREIGN KEY 
    ( 
     id_cliente
    ) 
    REFERENCES CLIENTE 
    ( 
     id_cliente
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE DOCUMENTO_LEGAL_PDF 
    ADD CONSTRAINT fk_docpdf_factura FOREIGN KEY 
    ( 
     id_factura
    ) 
    REFERENCES FACTURA 
    ( 
     id_factura
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE FACTURA 
    ADD CONSTRAINT fk_factura_categoria FOREIGN KEY 
    ( 
     id_categoria
    ) 
    REFERENCES CATEGORIA_FACTURA 
    ( 
     id_categoria
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE FACTURA 
    ADD CONSTRAINT fk_factura_cliente FOREIGN KEY 
    ( 
     id_cliente
    ) 
    REFERENCES CLIENTE 
    ( 
     id_cliente
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE FACTURA 
    ADD CONSTRAINT fk_factura_config FOREIGN KEY 
    ( 
     id_config
    ) 
    REFERENCES CONFIGURACION_EMISOR 
    ( 
     id_config
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE FACTURA 
    ADD CONSTRAINT fk_factura_presupuesto FOREIGN KEY 
    ( 
     id_presupuesto_origen
    ) 
    REFERENCES PRESUPUESTO 
    ( 
     id_presupuesto
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE FACTURA 
    ADD CONSTRAINT fk_factura_rectificada FOREIGN KEY 
    ( 
     id_factura_rectificada
    ) 
    REFERENCES FACTURA 
    ( 
     id_factura
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE FACTURA 
    ADD CONSTRAINT fk_factura_serie FOREIGN KEY 
    ( 
     id_serie
    ) 
    REFERENCES SERIE_FACTURACION 
    ( 
     id_serie
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE FACTURA 
    ADD CONSTRAINT fk_factura_suscripcion FOREIGN KEY 
    ( 
     id_suscripcion
    ) 
    REFERENCES SUSCRIPCION 
    ( 
     id_suscripcion
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE FACTURA 
    ADD CONSTRAINT fk_factura_tarea FOREIGN KEY 
    ( 
     id_tarea_origen
    ) 
    REFERENCES TAREA_PROGRAMADA 
    ( 
     id_tarea
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE INCIDENCIA_COBRO 
    ADD CONSTRAINT fk_incidencia_cobro FOREIGN KEY 
    ( 
     id_cobro
    ) 
    REFERENCES COBRO 
    ( 
     id_cobro
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE INCIDENCIA_COBRO 
    ADD CONSTRAINT fk_incidencia_factura FOREIGN KEY 
    ( 
     id_factura
    ) 
    REFERENCES FACTURA 
    ( 
     id_factura
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE LINEA_FACTURA 
    ADD CONSTRAINT fk_linea_concepto FOREIGN KEY 
    ( 
     id_concepto
    ) 
    REFERENCES CONCEPTO_CATALOGO 
    ( 
     id_concepto
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE LINEA_FACTURA 
    ADD CONSTRAINT fk_linea_factura FOREIGN KEY 
    ( 
     id_factura
    ) 
    REFERENCES FACTURA 
    ( 
     id_factura
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE NOTIFICACION 
    ADD CONSTRAINT fk_notif_cliente FOREIGN KEY 
    ( 
     id_cliente
    ) 
    REFERENCES CLIENTE 
    ( 
     id_cliente
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE NOTIFICACION 
    ADD CONSTRAINT fk_notif_factura FOREIGN KEY 
    ( 
     id_factura
    ) 
    REFERENCES FACTURA 
    ( 
     id_factura
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE PLAN_TARIFA 
    ADD CONSTRAINT fk_plantar_plan FOREIGN KEY 
    ( 
     id_plan
    ) 
    REFERENCES PLAN 
    ( 
     id_plan
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE PLAN_TARIFA 
    ADD CONSTRAINT fk_plantar_tarifa FOREIGN KEY 
    ( 
     id_tarifa
    ) 
    REFERENCES TARIFA 
    ( 
     id_tarifa
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE PRESUPUESTO 
    ADD CONSTRAINT fk_presupuesto_cliente FOREIGN KEY 
    ( 
     id_cliente
    ) 
    REFERENCES CLIENTE 
    ( 
     id_cliente
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE ROL_PERMISO 
    ADD CONSTRAINT fk_rolperm_permiso FOREIGN KEY 
    ( 
     id_permiso
    ) 
    REFERENCES PERMISO 
    ( 
     id_permiso
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE ROL_PERMISO 
    ADD CONSTRAINT fk_rolperm_rol FOREIGN KEY 
    ( 
     id_rol
    ) 
    REFERENCES ROL 
    ( 
     id_rol
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE SUSCRIPCION 
    ADD CONSTRAINT fk_suscripcion_cliente FOREIGN KEY 
    ( 
     id_cliente
    ) 
    REFERENCES CLIENTE 
    ( 
     id_cliente
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE SUSCRIPCION 
    ADD CONSTRAINT fk_suscripcion_plan FOREIGN KEY 
    ( 
     id_plan
    ) 
    REFERENCES PLAN 
    ( 
     id_plan
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE TAREA_PROGRAMADA 
    ADD CONSTRAINT fk_tarea_usuario FOREIGN KEY 
    ( 
     id_usuario_responsable
    ) 
    REFERENCES USUARIO 
    ( 
     id_usuario
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE USUARIO_ROL 
    ADD CONSTRAINT fk_usurol_rol FOREIGN KEY 
    ( 
     id_rol
    ) 
    REFERENCES ROL 
    ( 
     id_rol
    ) 
    NOT DEFERRABLE 
;

ALTER TABLE USUARIO_ROL 
    ADD CONSTRAINT fk_usurol_usuario FOREIGN KEY 
    ( 
     id_usuario
    ) 
    REFERENCES USUARIO 
    ( 
     id_usuario
    ) 
    NOT DEFERRABLE 
;



-- Informe de Resumen de Oracle SQL Developer Data Modeler: 
-- 
-- CREATE TABLE                            28
-- CREATE INDEX                             0
-- ALTER TABLE                            102
-- CREATE VIEW                              0
-- ALTER VIEW                               0
-- CREATE PACKAGE                           0
-- CREATE PACKAGE BODY                      0
-- CREATE PROCEDURE                         0
-- CREATE FUNCTION                          0
-- CREATE TRIGGER                           0
-- ALTER TRIGGER                            0
-- CREATE COLLECTION TYPE                   0
-- CREATE STRUCTURED TYPE                   0
-- CREATE STRUCTURED TYPE BODY              0
-- CREATE CLUSTER                           0
-- CREATE CONTEXT                           0
-- CREATE DATABASE                          0
-- CREATE DIMENSION                         0
-- CREATE DIRECTORY                         0
-- CREATE DISK GROUP                        0
-- CREATE ROLE                              0
-- CREATE ROLLBACK SEGMENT                  0
-- CREATE SEQUENCE                          0
-- CREATE MATERIALIZED VIEW                 0
-- CREATE MATERIALIZED VIEW LOG             0
-- CREATE SYNONYM                           0
-- CREATE TABLESPACE                        0
-- CREATE USER                              0
-- 
-- DROP TABLESPACE                          0
-- DROP DATABASE                            0
-- 
-- REDACTION POLICY                         0
-- 
-- ORDS DROP SCHEMA                         0
-- ORDS ENABLE SCHEMA                       0
-- ORDS ENABLE OBJECT                       0
-- 
-- ERRORS                                   0
-- WARNINGS                                 0
