import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, unique, uniqueIndex } from 'drizzle-orm/sqlite-core';
import {
  ENRUTAMIENTO_ALERTA_COBRO_VALUES,
  ESTADO_COBRO_VALUES,
  ESTADO_CONCILIACION_VALUES,
  ESTADO_EXPEDIENTE_INCOBRABLE_VALUES,
  ESTADO_INCIDENCIA_VALUES,
  ORIGEN_INCIDENCIA_VALUES,
  ORIGEN_PAGO_VALUES,
  PRIORIDAD_VALUES,
  TIPO_CONCILIACION_VALUES,
  TIPO_DISCREPANCIA_VALUES,
} from '../../../shared/payments';
import { usuarios } from './auth';
import { facturas } from './billing';
import { clientes } from './clients';

/**
 * Módulo 5 — Pagos, Conciliación, Discrepancias, Incidencias e Incobrables (SLICE-09).
 * Refleja 1:1 la migración `0010_payments_reconciliation_incidents.sql`.
 * Importes en céntimos enteros (`INTEGER`), fechas contables en BusinessDate (`YYYY-MM-DD`),
 * marcas temporales en ISO-8601 UTC (`TEXT`).
 */

export * from '../../../shared/payments';

/** 1. Eventos de Cobro normalizados (FR-63, FR-65, NFR-50, A-14, Q-09). */
export const eventosCobro = sqliteTable(
  'eventos_cobro',
  {
    id: text('id').primaryKey(),
    origenPago: text('origen_pago', { enum: ORIGEN_PAGO_VALUES }).notNull(),
    referenciaTransaccion: text('referencia_transaccion').notNull(),
    referenciaFacturaRecibida: text('referencia_factura_recibida'),
    concepto: text('concepto').notNull(),
    ordenanteNombre: text('ordenante_nombre'),
    ordenanteIdFiscal: text('ordenante_id_fiscal'),
    fechaCobro: text('fecha_cobro').notNull(),
    importeCents: integer('importe_cents').notNull(),
    importeImputadoCents: integer('importe_imputado_cents').notNull().default(0),
    divisa: text('divisa').notNull(),
    estado: text('estado', { enum: ESTADO_COBRO_VALUES }).notNull().default('PENDIENTE'),
    enrutamientoAlerta: text('enrutamiento_alerta', { enum: ENRUTAMIENTO_ALERTA_COBRO_VALUES }).notNull().default('NINGUNO'),
    responsableAlertaUsuarioId: text('responsable_alerta_usuario_id').references(() => usuarios.id),
    candidatosJson: text('candidatos_json').notNull().default('[]'),
    payloadOrigenJson: text('payload_origen_json').notNull(),
    estrategiaAplicada: text('estrategia_aplicada'),
    registradoPorUsuarioId: text('registrado_por_usuario_id').references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    unique().on(table.origenPago, table.referenciaTransaccion),
    index('idx_eventos_cobro_estado_fecha').on(table.estado, sql`${table.fechaCobro} DESC`, sql`${table.createdAt} DESC`),
    index('idx_eventos_cobro_enrutamiento').on(table.enrutamientoAlerta, table.responsableAlertaUsuarioId, table.estado),
    index('idx_eventos_cobro_divisa_importe').on(table.divisa, table.importeCents),
  ],
);

/** 2. Conciliaciones de Pago — sin borrado físico (NFR-31, NFR-39). */
export const conciliacionesPago = sqliteTable(
  'conciliaciones_pago',
  {
    id: text('id').primaryKey(),
    eventoCobroId: text('evento_cobro_id')
      .notNull()
      .references(() => eventosCobro.id),
    facturaId: text('factura_id')
      .notNull()
      .references(() => facturas.id),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    fechaConciliacion: text('fecha_conciliacion').notNull(),
    importeImputadoCents: integer('importe_imputado_cents').notNull(),
    divisa: text('divisa').notNull(),
    tipoConciliacion: text('tipo_conciliacion', { enum: TIPO_CONCILIACION_VALUES }).notNull(),
    reglaOrigen: text('regla_origen').notNull(),
    estado: text('estado', { enum: ESTADO_CONCILIACION_VALUES }).notNull().default('ACTIVA'),
    conciliadoPorUsuarioId: text('conciliado_por_usuario_id').references(() => usuarios.id),
    motivoReversion: text('motivo_reversion'),
    revertidoPorUsuarioId: text('revertido_por_usuario_id').references(() => usuarios.id),
    revertidoEn: text('revertido_en'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_conciliaciones_evento').on(table.eventoCobroId, table.estado),
    index('idx_conciliaciones_factura').on(table.facturaId, table.estado, sql`${table.fechaConciliacion} DESC`),
    index('idx_conciliaciones_cliente').on(table.clienteId, sql`${table.fechaConciliacion} DESC`),
  ],
);

/** 3. Discrepancias de Cobro (FR-63, FR-64, RB-23, RB-24, Q-04, Q-09). */
export const discrepanciasCobro = sqliteTable(
  'discrepancias_cobro',
  {
    id: text('id').primaryKey(),
    eventoCobroId: text('evento_cobro_id')
      .notNull()
      .unique()
      .references(() => eventosCobro.id),
    facturaSugeridaId: text('factura_sugerida_id').references(() => facturas.id),
    clienteSugeridoId: text('cliente_sugerido_id').references(() => clientes.id),
    tipo: text('tipo', { enum: TIPO_DISCREPANCIA_VALUES }).notNull(),
    importeDiferenciaCents: integer('importe_diferencia_cents').notNull(),
    divisa: text('divisa').notNull(),
    descripcion: text('descripcion').notNull(),
    fechaDeteccion: text('fecha_deteccion').notNull(),
    resuelta: integer('resuelta').notNull().default(0),
    resolucionNotas: text('resolucion_notas'),
    resueltaPorUsuarioId: text('resuelta_por_usuario_id').references(() => usuarios.id),
    resueltaEn: text('resuelta_en'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_discrepancias_resuelta_tipo').on(table.resuelta, table.tipo, sql`${table.fechaDeteccion} DESC`),
    index('idx_discrepancias_factura').on(table.facturaSugeridaId),
  ],
);

/** 4. Incidencias de Facturación (FR-61, FR-83, RB-02, RB-11, RB-20, RB-24). */
export const incidenciasFacturacion = sqliteTable(
  'incidencias_facturacion',
  {
    id: text('id').primaryKey(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    facturaId: text('factura_id').references(() => facturas.id),
    discrepanciaCobroId: text('discrepancia_cobro_id').references(() => discrepanciasCobro.id),
    origen: text('origen', { enum: ORIGEN_INCIDENCIA_VALUES }).notNull().default('MANUAL'),
    claveOrigenUnica: text('clave_origen_unica'),
    titulo: text('titulo').notNull(),
    descripcion: text('descripcion').notNull(),
    motivo: text('motivo').notNull(),
    fechaApertura: text('fecha_apertura').notNull(),
    fechaRevision: text('fecha_revision'),
    prioridad: text('prioridad', { enum: PRIORIDAD_VALUES }).notNull().default('MEDIA'),
    estado: text('estado', { enum: ESTADO_INCIDENCIA_VALUES }).notNull().default('ABIERTA'),
    recordatoriosPausados: integer('recordatorios_pausados').notNull().default(0),
    resolucion: text('resolucion'),
    fechaResolucion: text('fecha_resolucion'),
    creadoPorUsuarioId: text('creado_por_usuario_id').references(() => usuarios.id),
    asignadoAUsuarioId: text('asignado_a_usuario_id').references(() => usuarios.id),
    resueltoPorUsuarioId: text('resuelto_por_usuario_id').references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_incidencias_clave_origen_activa')
      .on(table.claveOrigenUnica)
      .where(sql`${table.claveOrigenUnica} IS NOT NULL AND ${table.estado} IN ('ABIERTA', 'EN_REVISION')`),
    index('idx_incidencias_cliente_estado').on(table.clienteId, table.estado, table.prioridad),
    index('idx_incidencias_factura_estado').on(table.facturaId, table.estado),
    index('idx_incidencias_estado_fecha').on(table.estado, table.prioridad, sql`${table.fechaApertura} DESC`),
  ],
);

/** 5. Expedientes de Deuda Incobrable — sin borrado físico (FR-62, RB-07, RB-22, Q-07). */
export const expedientesIncobrables = sqliteTable(
  'expedientes_incobrables',
  {
    id: text('id').primaryKey(),
    facturaId: text('factura_id')
      .notNull()
      .references(() => facturas.id),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    fechaSolicitud: text('fecha_solicitud').notNull(),
    fechaDeclaracion: text('fecha_declaracion'),
    justificacion: text('justificacion').notNull(),
    documentacion: text('documentacion'),
    importeIncobrableCents: integer('importe_incobrable_cents').notNull(),
    divisa: text('divisa').notNull(),
    importeMonedaBaseCents: integer('importe_moneda_base_cents').notNull(),
    monedaBaseSnapshot: text('moneda_base_snapshot').notNull(),
    estado: text('estado', { enum: ESTADO_EXPEDIENTE_INCOBRABLE_VALUES }).notNull().default('PENDIENTE'),
    solicitadoPorUsuarioId: text('solicitado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    resueltoPorUsuarioId: text('resuelto_por_usuario_id').references(() => usuarios.id),
    resueltoEn: text('resuelto_en'),
    comentariosResolucion: text('comentarios_resolucion'),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_expediente_incobrable_activo_factura')
      .on(table.facturaId)
      .where(sql`${table.estado} IN ('PENDIENTE', 'APROBADO')`),
    index('idx_expedientes_incobrables_estado').on(table.estado, sql`${table.fechaSolicitud} DESC`),
    index('idx_expedientes_incobrables_cliente').on(table.clienteId, table.estado),
  ],
);

export type EventoCobroRow = typeof eventosCobro.$inferSelect;
export type NewEventoCobroRow = typeof eventosCobro.$inferInsert;
export type ConciliacionPagoRow = typeof conciliacionesPago.$inferSelect;
export type NewConciliacionPagoRow = typeof conciliacionesPago.$inferInsert;
export type DiscrepanciaCobroRow = typeof discrepanciasCobro.$inferSelect;
export type NewDiscrepanciaCobroRow = typeof discrepanciasCobro.$inferInsert;
export type IncidenciaFacturacionRow = typeof incidenciasFacturacion.$inferSelect;
export type NewIncidenciaFacturacionRow = typeof incidenciasFacturacion.$inferInsert;
export type ExpedienteIncobrableRow = typeof expedientesIncobrables.$inferSelect;
export type NewExpedienteIncobrableRow = typeof expedientesIncobrables.$inferInsert;
