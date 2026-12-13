import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, unique, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { usuarios } from './auth';
import { clientes } from './clients';
import { suscripciones } from './subscriptions';

/**
 * Módulo 4 (Parte A) — Facturación y Documentos Contables + `CentroCoste` (Módulo 2) + `ConfiguracionEmisor` base.
 * Refleja 1:1 la migración `0006_billing_core.sql` (los triggers de inmutabilidad viven solo en SQL).
 * Importes en céntimos enteros, porcentajes en puntos básicos, cantidades ×100 y tasas en micros (escala 1_000_000).
 */

export const TIPO_DOCUMENTO_SERIE_VALUES = ['FACTURA', 'RECTIFICATIVA', 'PRESUPUESTO'] as const;
export const ESTADO_PRESUPUESTO_VALUES = ['BORRADOR', 'ENVIADO', 'ACEPTADO', 'RECHAZADO', 'CADUCADO'] as const;
export const TIPO_FACTURA_VALUES = ['RECURRENTE', 'PUNTUAL', 'MIGRADA'] as const;
export const ESTADO_FACTURA_VALUES = [
  'BORRADOR',
  'PENDIENTE_APROBACION',
  'LISTA_PARA_EMITIR',
  'EMITIDA',
  'VENCIDA',
  'PAGADA',
  'ANULADA',
  'RECTIFICADA',
  'INCOBRABLE',
] as const;
export const ESTADO_ENTREGA_VALUES = ['PENDIENTE', 'ENTREGADA', 'PARCIAL', 'FALLIDA'] as const;

/** Configuración base del emisor (A-02, NFR-16). Solo lectura en SLICE-05. */
export const configuracionEmisor = sqliteTable('configuracion_emisor', {
  id: text('id').primaryKey(),
  nombreEmpresa: text('nombre_empresa').notNull(),
  identificacionFiscal: text('identificacion_fiscal').notNull(),
  direccionFiscal: text('direccion_fiscal').notNull(),
  codigoPostal: text('codigo_postal'),
  ciudad: text('ciudad').notNull(),
  pais: text('pais').notNull(),
  divisaBase: text('divisa_base').notNull().default('EUR'),
  emailContacto: text('email_contacto').notNull(),
  telefonoContacto: text('telefono_contacto'),
  plazoPagoDefectoDias: integer('plazo_pago_defecto_dias').notNull().default(30),
  umbralAprobacionImporteCents: integer('umbral_aprobacion_importe_cents').notNull().default(500000),
  umbralAprobacionDescuentoBps: integer('umbral_aprobacion_descuento_bps').notNull().default(1500),
  umbralAutoaprobacionCents: integer('umbral_autoaprobacion_cents').notNull().default(50000),
  parametrosGlobalesJson: text('parametros_globales_json')
    .notNull()
    .default(
      '{"cadenciaRecordatoriosDias":[0,-3,-1,2],"retencionBackupsDias":30,"retencionInformesTemporalesHoras":24,"apiExternaHabilitada":true}',
    ),
  version: integer('version').notNull().default(1),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** Categorías personalizadas de facturas (FR-22, NFR-17). */
export const categoriasFactura = sqliteTable(
  'categorias_factura',
  {
    id: text('id').primaryKey(),
    nombre: text('nombre').notNull(),
    nombreNormalizado: text('nombre_normalizado').notNull().unique(),
    descripcion: text('descripcion'),
    activa: integer('activa').notNull().default(1),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_categorias_factura_activa').on(table.activa, table.nombre)],
);

/** Catálogo interno de conceptos reutilizables (FR-57). */
export const conceptosCatalogo = sqliteTable(
  'conceptos_catalogo',
  {
    id: text('id').primaryKey(),
    codigo: text('codigo').notNull().unique(),
    nombre: text('nombre').notNull(),
    descripcion: text('descripcion').notNull(),
    precioBaseCents: integer('precio_base_cents').notNull(),
    divisa: text('divisa').notNull().default('EUR'),
    impuestoDefectoBps: integer('impuesto_defecto_bps').notNull().default(2100),
    categoriaFacturaId: text('categoria_factura_id').references(() => categoriasFactura.id),
    activo: integer('activo').notNull().default(1),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_conceptos_catalogo_activo').on(table.activo, table.nombre)],
);

/** Centros de coste / proyectos por cliente (Módulo 2, FR-23). */
export const centrosCoste = sqliteTable(
  'centros_coste',
  {
    id: text('id').primaryKey(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    codigo: text('codigo').notNull(),
    nombre: text('nombre').notNull(),
    nombreNormalizado: text('nombre_normalizado').notNull(),
    descripcion: text('descripcion'),
    activo: integer('activo').notNull().default(1),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    unique().on(table.clienteId, table.codigo),
    unique().on(table.clienteId, table.nombreNormalizado),
    index('idx_centros_coste_cliente').on(table.clienteId, table.activo, table.nombre),
  ],
);

/** Tasas de cambio históricas (FR-29, FR-30, NFR-21, A-04). Solo inserción. */
export const tasasCambioHistoricas = sqliteTable(
  'tasas_cambio_historicas',
  {
    id: text('id').primaryKey(),
    divisaOrigen: text('divisa_origen').notNull(),
    divisaDestino: text('divisa_destino').notNull(),
    tasaMicros: integer('tasa_micros').notNull(),
    fechaRegistro: text('fecha_registro').notNull(),
    fuente: text('fuente'),
    registradoPorUsuarioId: text('registrado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    unique().on(table.divisaOrigen, table.divisaDestino, table.fechaRegistro),
    index('idx_tasas_cambio_par_fecha').on(table.divisaOrigen, table.divisaDestino, sql`${table.fechaRegistro} DESC`, sql`${table.createdAt} DESC`),
  ],
);

/** Series de numeración correlativa (FR-51, NFR-34, RB-14). */
export const seriesNumeracion = sqliteTable(
  'series_numeracion',
  {
    id: text('id').primaryKey(),
    anio: integer('anio').notNull(),
    tipoDocumento: text('tipo_documento', { enum: TIPO_DOCUMENTO_SERIE_VALUES }).notNull(),
    prefijo: text('prefijo').notNull(),
    ultimoNumero: integer('ultimo_numero').notNull().default(0),
    activa: integer('activa').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    unique().on(table.anio, table.tipoDocumento, table.prefijo),
    index('idx_series_activas').on(table.tipoDocumento, table.anio, table.activa),
  ],
);

/** Presupuestos convertibles a factura puntual (FR-86, RB-34). */
export const presupuestos = sqliteTable(
  'presupuestos',
  {
    id: text('id').primaryKey(),
    serieNumeracionId: text('serie_numeracion_id')
      .notNull()
      .references(() => seriesNumeracion.id),
    numeroPresupuesto: text('numero_presupuesto').notNull().unique(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    categoriaFacturaId: text('categoria_factura_id').references(() => categoriasFactura.id),
    centroCosteId: text('centro_coste_id').references(() => centrosCoste.id),
    fechaCreacion: text('fecha_creacion').notNull(),
    fechaValidez: text('fecha_validez').notNull(),
    estado: text('estado', { enum: ESTADO_PRESUPUESTO_VALUES }).notNull().default('BORRADOR'),
    divisa: text('divisa').notNull(),
    subtotalBrutoCents: integer('subtotal_bruto_cents').notNull().default(0),
    totalDescuentoCents: integer('total_descuento_cents').notNull().default(0),
    baseImponibleCents: integer('base_imponible_cents').notNull().default(0),
    totalImpuestosCents: integer('total_impuestos_cents').notNull().default(0),
    importeTotalCents: integer('importe_total_cents').notNull().default(0),
    notas: text('notas'),
    evidenciaAceptacion: text('evidencia_aceptacion'),
    motivoRechazo: text('motivo_rechazo'),
    fechaEnvio: text('fecha_envio'),
    fechaResolucion: text('fecha_resolucion'),
    resueltoPorUsuarioId: text('resuelto_por_usuario_id').references(() => usuarios.id),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_presupuestos_cliente_estado').on(table.clienteId, table.estado),
    index('idx_presupuestos_estado_fecha').on(table.estado, sql`${table.fechaCreacion} DESC`),
  ],
);

/** Facturas (Módulo 4, FR-05, FR-50, FR-51, RB-12, RB-14, RB-15). */
export const facturas = sqliteTable(
  'facturas',
  {
    id: text('id').primaryKey(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    suscripcionId: text('suscripcion_id').references(() => suscripciones.id),
    presupuestoOrigenId: text('presupuesto_origen_id').references(() => presupuestos.id),
    serieNumeracionId: text('serie_numeracion_id').references(() => seriesNumeracion.id),
    numeroFactura: text('numero_factura'),
    tipo: text('tipo', { enum: TIPO_FACTURA_VALUES }).notNull().default('PUNTUAL'),
    estado: text('estado', { enum: ESTADO_FACTURA_VALUES }).notNull().default('BORRADOR'),
    estadoEntrega: text('estado_entrega', { enum: ESTADO_ENTREGA_VALUES }).notNull().default('PENDIENTE'),
    fechaEmision: text('fecha_emision'),
    fechaVencimiento: text('fecha_vencimiento').notNull(),
    fechaVencimientoPersonalizada: integer('fecha_vencimiento_personalizada').notNull().default(0),
    periodoFacturado: text('periodo_facturado'),
    categoriaFacturaId: text('categoria_factura_id').references(() => categoriasFactura.id),
    categoriaNombreSnapshot: text('categoria_nombre_snapshot'),
    centroCosteId: text('centro_coste_id').references(() => centrosCoste.id),
    centroCosteNombreSnapshot: text('centro_coste_nombre_snapshot'),
    datosFiscalesEmision: text('datos_fiscales_emision'),
    divisa: text('divisa').notNull(),
    subtotalBrutoCents: integer('subtotal_bruto_cents').notNull().default(0),
    totalDescuentoCents: integer('total_descuento_cents').notNull().default(0),
    baseImponibleCents: integer('base_imponible_cents').notNull().default(0),
    totalImpuestosCents: integer('total_impuestos_cents').notNull().default(0),
    importeTotalCents: integer('importe_total_cents').notNull().default(0),
    saldoPendienteCents: integer('saldo_pendiente_cents').notNull().default(0),
    tasaCambioHistoricaId: text('tasa_cambio_historica_id').references(() => tasasCambioHistoricas.id),
    tasaCambioMicrosSnapshot: integer('tasa_cambio_micros_snapshot'),
    monedaBaseSnapshot: text('moneda_base_snapshot'),
    importeTotalMonedaBaseCents: integer('importe_total_moneda_base_cents'),
    rutaPdf: text('ruta_pdf'),
    notas: text('notas'),
    motivoEstado: text('motivo_estado'),
    requiereAprobacion: integer('requiere_aprobacion').notNull().default(0),
    motivosAprobacionJson: text('motivos_aprobacion_json'),
    aprobacionSolicitadaPorUsuarioId: text('aprobacion_solicitada_por_usuario_id').references(() => usuarios.id),
    aprobacionSolicitadaEn: text('aprobacion_solicitada_en'),
    aprobacionMotivoSolicitud: text('aprobacion_motivo_solicitud'),
    aprobadoPorUsuarioId: text('aprobado_por_usuario_id').references(() => usuarios.id),
    aprobacionResueltaEn: text('aprobacion_resuelta_en'),
    aprobacionComentarios: text('aprobacion_comentarios'),
    emitidaEn: text('emitida_en'),
    emitidaPorUsuarioId: text('emitida_por_usuario_id').references(() => usuarios.id),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_facturas_numero_factura')
      .on(table.numeroFactura)
      .where(sql`${table.numeroFactura} IS NOT NULL`),
    uniqueIndex('uq_facturas_presupuesto_origen')
      .on(table.presupuestoOrigenId)
      .where(sql`${table.presupuestoOrigenId} IS NOT NULL`),
    index('idx_facturas_cliente_estado').on(table.clienteId, table.estado),
    index('idx_facturas_estado_emision').on(table.estado, sql`${table.fechaEmision} DESC`),
    index('idx_facturas_tipo_estado').on(table.tipo, table.estado),
    index('idx_facturas_vencimiento').on(table.estado, table.fechaVencimiento),
    index('idx_facturas_categoria').on(table.categoriaFacturaId),
    index('idx_facturas_created_at').on(sql`${table.createdAt} DESC`),
  ],
);

/** Líneas compartidas por `Factura` y `Presupuesto` con invariante XOR del UML (CHECK en SQL). */
export const lineasFactura = sqliteTable(
  'lineas_factura',
  {
    id: text('id').primaryKey(),
    facturaId: text('factura_id').references(() => facturas.id, { onDelete: 'cascade' }),
    presupuestoId: text('presupuesto_id').references(() => presupuestos.id, { onDelete: 'cascade' }),
    conceptoCatalogoId: text('concepto_catalogo_id').references(() => conceptosCatalogo.id),
    orden: integer('orden').notNull(),
    descripcion: text('descripcion').notNull(),
    cantidadX100: integer('cantidad_x100').notNull(),
    precioUnitarioCents: integer('precio_unitario_cents').notNull(),
    descuentoBps: integer('descuento_bps').notNull().default(0),
    impuestoBps: integer('impuesto_bps').notNull().default(2100),
    importeBrutoCents: integer('importe_bruto_cents').notNull(),
    importeDescuentoCents: integer('importe_descuento_cents').notNull(),
    baseImponibleCents: integer('base_imponible_cents').notNull(),
    importeImpuestoCents: integer('importe_impuesto_cents').notNull(),
    totalLineaCents: integer('total_linea_cents').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_lineas_factura_id').on(table.facturaId, table.orden),
    index('idx_lineas_presupuesto_id').on(table.presupuestoId, table.orden),
  ],
);

/** Claves de idempotencia HTTP para operaciones críticas (Invariante #8, NFR-24). */
export const idempotencyKeys = sqliteTable(
  'idempotency_keys',
  {
    clave: text('clave').notNull(),
    operacion: text('operacion').notNull(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    requestHash: text('request_hash').notNull(),
    statusCode: integer('status_code').notNull(),
    responseBody: text('response_body').notNull(),
    entidadId: text('entidad_id'),
    createdAt: text('created_at').notNull(),
    expiresAt: text('expires_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.clave, table.operacion, table.usuarioId] }), index('idx_idempotency_expires').on(table.expiresAt)],
);

export type ConfiguracionEmisorRow = typeof configuracionEmisor.$inferSelect;
export type CategoriaFacturaRow = typeof categoriasFactura.$inferSelect;
export type ConceptoCatalogoRow = typeof conceptosCatalogo.$inferSelect;
export type CentroCosteRow = typeof centrosCoste.$inferSelect;
export type TasaCambioRow = typeof tasasCambioHistoricas.$inferSelect;
export type SerieNumeracionRow = typeof seriesNumeracion.$inferSelect;
export type PresupuestoRow = typeof presupuestos.$inferSelect;
export type FacturaRow = typeof facturas.$inferSelect;
export type LineaFacturaRow = typeof lineasFactura.$inferSelect;
export type IdempotencyKeyRow = typeof idempotencyKeys.$inferSelect;
