import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { usuarios } from './auth';
import { clientes } from './clients';

/**
 * Módulo 3 — Planes Tarifarios, Tramos Anuales, Suscripciones, Histórico de Tarifas y Propuestas de Ajuste.
 * Refleja 1:1 la migración `0005_plans_tiers_subscriptions.sql`.
 * Importes y umbrales en céntimos enteros (`INTEGER`); fechas contables `YYYY-MM-DD`; instantes ISO-8601 UTC.
 */

export const PERIODICIDAD_BASE_VALUES = ['MENSUAL', 'TRIMESTRAL', 'ANUAL'] as const;
export const ESTADO_SUSCRIPCION_VALUES = ['PENDIENTE', 'ACTIVA', 'SUSPENDIDA', 'CANCELADA', 'FINALIZADA'] as const;
export const ESTRATEGIA_PRORRATEO_VALUES = ['DIAS_REALES', 'SIN_PRORRATEO'] as const;
export const ORIGEN_PROPUESTA_VALUES = ['REVISION_TRAMO_ANUAL', 'AJUSTE_MANUAL'] as const;
export const ESTADO_PROPUESTA_VALUES = ['PENDIENTE', 'APROBADA', 'RECHAZADA'] as const;

export const planesTarifarios = sqliteTable(
  'planes_tarifarios',
  {
    id: text('id').primaryKey(),
    codigo: text('codigo').notNull().unique(),
    nombre: text('nombre').notNull(),
    descripcion: text('descripcion'),
    periodicidadBase: text('periodicidad_base', { enum: PERIODICIDAD_BASE_VALUES }).notNull().default('MENSUAL'),
    tarifaEstandarCents: integer('tarifa_estandar_cents').notNull(),
    divisa: text('divisa').notNull().default('EUR'),
    vigente: integer('vigente').notNull().default(1),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_planes_vigente').on(table.vigente, table.nombre)],
);

/** Escalados anuales por volumen (FR-47). Rangos inclusivos; `umbral_maximo_cents NULL` = sin techo. */
export const tramosAnuales = sqliteTable(
  'tramos_anuales',
  {
    id: text('id').primaryKey(),
    planTarifarioId: text('plan_tarifario_id')
      .notNull()
      .references(() => planesTarifarios.id),
    nombre: text('nombre').notNull(),
    umbralMinimoCents: integer('umbral_minimo_cents').notNull(),
    umbralMaximoCents: integer('umbral_maximo_cents'),
    tarifaAplicableCents: integer('tarifa_aplicable_cents').notNull(),
    orden: integer('orden').notNull().default(1),
    activo: integer('activo').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_tramos_plan_activo').on(table.planTarifarioId, table.activo, table.umbralMinimoCents)],
);

/** Ficha contractual de suscripción recurrente (FR-44, FR-52, FR-53, FR-54, FR-12). */
export const suscripciones = sqliteTable(
  'suscripciones',
  {
    id: text('id').primaryKey(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    planTarifarioId: text('plan_tarifario_id')
      .notNull()
      .references(() => planesTarifarios.id),
    tramoAnualId: text('tramo_anual_id').references(() => tramosAnuales.id),
    responsableUsuarioId: text('responsable_usuario_id').references(() => usuarios.id),
    fechaInicio: text('fecha_inicio').notNull(),
    fechaFin: text('fecha_fin'),
    fechaBajaEfectiva: text('fecha_baja_efectiva'),
    fechaPausaInicio: text('fecha_pausa_inicio'),
    fechaReactivacionPrevista: text('fecha_reactivacion_prevista'),
    motivoPausa: text('motivo_pausa'),
    avisoReactivacionEmitidoEn: text('aviso_reactivacion_emitido_en'),
    estado: text('estado', { enum: ESTADO_SUSCRIPCION_VALUES }).notNull().default('PENDIENTE'),
    motivoEstado: text('motivo_estado'),
    tarifaAcordadaCents: integer('tarifa_acordada_cents').notNull(),
    divisa: text('divisa').notNull(),
    condicionesPagoDias: integer('condiciones_pago_dias'),
    condicionesPago: text('condiciones_pago'),
    estrategiaProrrateo: text('estrategia_prorrateo', { enum: ESTRATEGIA_PRORRATEO_VALUES }).notNull().default('DIAS_REALES'),
    prorrateoInicialCents: integer('prorrateo_inicial_cents').notNull(),
    prorrateoDiasFacturados: integer('prorrateo_dias_facturados').notNull(),
    prorrateoDiasMes: integer('prorrateo_dias_mes').notNull(),
    prorrateoFormula: text('prorrateo_formula').notNull(),
    enlaceContrato: text('enlace_contrato'),
    conservaRecobroPendiente: integer('conserva_recobro_pendiente').notNull().default(1),
    ultimaRevisionTramoFecha: text('ultima_revision_tramo_fecha'),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_suscripciones_cliente_plan_viva')
      .on(table.clienteId, table.planTarifarioId)
      .where(sql`estado IN ('PENDIENTE', 'ACTIVA', 'SUSPENDIDA')`),
    index('idx_suscripciones_cliente').on(table.clienteId, table.estado),
    index('idx_suscripciones_estado').on(table.estado, table.fechaInicio),
    index('idx_suscripciones_plan').on(table.planTarifarioId),
    index('idx_suscripciones_reactivacion').on(table.estado, table.fechaReactivacionPrevista),
    index('idx_suscripciones_responsable').on(table.responsableUsuarioId),
  ],
);

/** Evolución de tarifas aplicadas (Suscripcion 1 *-- 1..* HistoricoTarifa). */
export const historicoTarifas = sqliteTable(
  'historico_tarifas',
  {
    id: text('id').primaryKey(),
    suscripcionId: text('suscripcion_id')
      .notNull()
      .references(() => suscripciones.id),
    tramoAnualId: text('tramo_anual_id').references(() => tramosAnuales.id),
    fechaInicioVigencia: text('fecha_inicio_vigencia').notNull(),
    fechaFinVigencia: text('fecha_fin_vigencia'),
    importeTarifaCents: integer('importe_tarifa_cents').notNull(),
    divisa: text('divisa').notNull(),
    motivoCambio: text('motivo_cambio').notNull(),
    propuestaAjusteId: text('propuesta_ajuste_id'),
    registradoPorUsuarioId: text('registrado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_historico_tarifas_suscripcion').on(table.suscripcionId, sql`${table.fechaInicioVigencia} DESC`)],
);

/** Propuestas de revisión anual de tramo y ajustes manuales (FR-07, FR-48, FR-89, RB-07, RB-16, RB-33). */
export const propuestasAjuste = sqliteTable(
  'propuestas_ajuste',
  {
    id: text('id').primaryKey(),
    suscripcionId: text('suscripcion_id')
      .notNull()
      .references(() => suscripciones.id),
    origen: text('origen', { enum: ORIGEN_PROPUESTA_VALUES }).notNull(),
    tramoActualId: text('tramo_actual_id').references(() => tramosAnuales.id),
    tramoPropuestoId: text('tramo_propuesto_id').references(() => tramosAnuales.id),
    fechaSolicitud: text('fecha_solicitud').notNull(),
    fechaVigenciaAplicacion: text('fecha_vigencia_aplicacion').notNull(),
    importeAnteriorCents: integer('importe_anterior_cents').notNull(),
    importePropuestoCents: integer('importe_propuesto_cents').notNull(),
    diferenciaCents: integer('diferencia_cents').notNull(),
    divisa: text('divisa').notNull(),
    volumenFacturacionAnualCents: integer('volumen_facturacion_anual_cents'),
    fuenteFacturacion: text('fuente_facturacion'),
    esRetroactiva: integer('es_retroactiva').notNull().default(0),
    requiereRegularizacion: integer('requiere_regularizacion').notNull().default(0),
    regularizacionConfirmada: integer('regularizacion_confirmada').notNull().default(0),
    motivo: text('motivo').notNull(),
    estado: text('estado', { enum: ESTADO_PROPUESTA_VALUES }).notNull().default('PENDIENTE'),
    solicitadoPorUsuarioId: text('solicitado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    evaluadoPorUsuarioId: text('evaluado_por_usuario_id').references(() => usuarios.id),
    fechaEvaluacion: text('fecha_evaluacion'),
    comentariosEvaluacion: text('comentarios_evaluacion'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_propuestas_suscripcion').on(table.suscripcionId, table.estado),
    index('idx_propuestas_estado_fecha').on(table.estado, sql`${table.fechaSolicitud} DESC`),
  ],
);

export type PlanTarifarioRow = typeof planesTarifarios.$inferSelect;
export type NewPlanTarifarioRow = typeof planesTarifarios.$inferInsert;
export type TramoAnualRow = typeof tramosAnuales.$inferSelect;
export type NewTramoAnualRow = typeof tramosAnuales.$inferInsert;
export type SuscripcionRow = typeof suscripciones.$inferSelect;
export type NewSuscripcionRow = typeof suscripciones.$inferInsert;
export type HistoricoTarifaRow = typeof historicoTarifas.$inferSelect;
export type NewHistoricoTarifaRow = typeof historicoTarifas.$inferInsert;
export type PropuestaAjusteRow = typeof propuestasAjuste.$inferSelect;
export type NewPropuestaAjusteRow = typeof propuestasAjuste.$inferInsert;
