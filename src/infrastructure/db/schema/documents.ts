import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { usuarios } from './auth';
import { facturas, seriesNumeracion } from './billing';
import { clientes } from './clients';

/**
 * Módulo 4 (Parte B) + Módulo 2 (`DocumentoAdjunto`):
 * Catálogo privado de documentos en R2 (PDFs legales inmutables + adjuntos) y Facturas Rectificativas.
 * Refleja 1:1 la migración `0007_documents_credit_notes.sql` (los triggers de inmutabilidad viven en SQL).
 */

export const TIPO_DOCUMENTO_VALUES = [
  'FACTURA_PDF',
  'RECTIFICATIVA_PDF',
  'ADJUNTO_CLIENTE',
  'ADJUNTO_FACTURA',
  'EVIDENCIA_PRESUPUESTO',
] as const;

export const ENTIDAD_DOCUMENTO_VALUES = ['CLIENTE', 'FACTURA', 'RECTIFICATIVA', 'PRESUPUESTO'] as const;
export const TIPO_RECTIFICACION_VALUES = ['TOTAL', 'PARCIAL'] as const;
export const ESTADO_RECTIFICATIVA_VALUES = ['PENDIENTE_APROBACION', 'EMITIDA', 'RECHAZADA'] as const;

/** Catálogo unificado de documentos almacenados en Cloudflare R2 (FR-08, FR-77, FR-85, FR-86, Q-06, NFR-37). */
export const documentos = sqliteTable(
  'documentos',
  {
    id: text('id').primaryKey(),
    tipoDocumento: text('tipo_documento', { enum: TIPO_DOCUMENTO_VALUES }).notNull(),
    entidadTipo: text('entidad_tipo', { enum: ENTIDAD_DOCUMENTO_VALUES }).notNull(),
    entidadId: text('entidad_id').notNull(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    nombreOriginal: text('nombre_original').notNull(),
    mimeType: text('mime_type').notNull(),
    tamanoBytes: integer('tamano_bytes').notNull(),
    sha256: text('sha256').notNull(),
    r2Key: text('r2_key').notNull().unique(),
    inmutable: integer('inmutable').notNull().default(0),
    subidoPorUsuarioId: text('subido_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_documentos_entidad').on(table.entidadTipo, table.entidadId, sql`${table.createdAt} DESC`),
    index('idx_documentos_cliente').on(table.clienteId, table.tipoDocumento),
    uniqueIndex('uq_documentos_pdf_legal_por_entidad')
      .on(table.tipoDocumento, table.entidadId)
      .where(sql`${table.tipoDocumento} IN ('FACTURA_PDF', 'RECTIFICATIVA_PDF')`),
  ],
);

/** Facturas Rectificativas / Notas de Crédito (Módulo 4 UML, FR-87, RB-07, RB-14, RB-15, RB-22). */
export const facturasRectificativas = sqliteTable(
  'facturas_rectificativas',
  {
    id: text('id').primaryKey(),
    facturaOriginalId: text('factura_original_id')
      .notNull()
      .references(() => facturas.id),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    serieNumeracionId: text('serie_numeracion_id').references(() => seriesNumeracion.id),
    numeroRectificativa: text('numero_rectificativa'),
    tipoRectificacion: text('tipo_rectificacion', { enum: TIPO_RECTIFICACION_VALUES }).notNull(),
    estado: text('estado', { enum: ESTADO_RECTIFICATIVA_VALUES }).notNull().default('PENDIENTE_APROBACION'),
    fechaEmision: text('fecha_emision'),
    motivo: text('motivo').notNull(),
    datosFiscalesEmision: text('datos_fiscales_emision'),
    divisa: text('divisa').notNull(),
    subtotalBrutoCents: integer('subtotal_bruto_cents').notNull(),
    totalDescuentoCents: integer('total_descuento_cents').notNull().default(0),
    baseImponibleCents: integer('base_imponible_cents').notNull(),
    totalImpuestosCents: integer('total_impuestos_cents').notNull().default(0),
    importeRectificacionCents: integer('importe_rectificacion_cents').notNull(),
    tasaCambioMicrosSnapshot: integer('tasa_cambio_micros_snapshot'),
    monedaBaseSnapshot: text('moneda_base_snapshot'),
    importeMonedaBaseCents: integer('importe_moneda_base_cents'),
    saldoFacturaAntesCents: integer('saldo_factura_antes_cents'),
    saldoFacturaDespuesCents: integer('saldo_factura_despues_cents'),
    saldoFavorClienteCents: integer('saldo_favor_cliente_cents').notNull().default(0),
    rutaPdf: text('ruta_pdf'),
    solicitadoPorUsuarioId: text('solicitado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    solicitadoEn: text('solicitado_en').notNull(),
    resueltoPorUsuarioId: text('resuelto_por_usuario_id').references(() => usuarios.id),
    resueltoEn: text('resuelto_en'),
    comentariosResolucion: text('comentarios_resolucion'),
    emitidaEn: text('emitida_en'),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_rectificativas_numero')
      .on(table.numeroRectificativa)
      .where(sql`${table.numeroRectificativa} IS NOT NULL`),
    index('idx_rectificativas_factura').on(table.facturaOriginalId, sql`${table.createdAt} DESC`),
    index('idx_rectificativas_cliente_estado').on(table.clienteId, table.estado),
    index('idx_rectificativas_estado_fecha').on(table.estado, sql`${table.createdAt} DESC`),
  ],
);

/** Líneas de detalle de cada factura rectificativa (mismas convenciones que `lineas_factura`). */
export const lineasRectificativa = sqliteTable(
  'lineas_rectificativa',
  {
    id: text('id').primaryKey(),
    rectificativaId: text('rectificativa_id')
      .notNull()
      .references(() => facturasRectificativas.id, { onDelete: 'cascade' }),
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
  (table) => [index('idx_lineas_rectificativa_id').on(table.rectificativaId, table.orden)],
);

export type DocumentoRow = typeof documentos.$inferSelect;
export type NewDocumentoRow = typeof documentos.$inferInsert;
export type FacturaRectificativaRow = typeof facturasRectificativas.$inferSelect;
export type NewFacturaRectificativaRow = typeof facturasRectificativas.$inferInsert;
export type LineaRectificativaRow = typeof lineasRectificativa.$inferSelect;
export type NewLineaRectificativaRow = typeof lineasRectificativa.$inferInsert;
