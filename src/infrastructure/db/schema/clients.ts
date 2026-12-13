import { index, integer, primaryKey, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
import { usuarios } from './auth';

/**
 * Módulo 2 — Clientes y Estructura Comercial + Módulo 1 (DelegacionTemporal).
 * Refleja 1:1 la migración `0004_clients_contacts_portfolio.sql`.
 * Marcas temporales en ISO-8601 UTC; fechas de delegación en `BusinessDate` (`YYYY-MM-DD`).
 */

export const ESTADO_CLIENTE_VALUES = ['PENDIENTE_VALIDACION', 'ACTIVO', 'BAJA_SOLICITADA', 'INACTIVO', 'BLOQUEADO'] as const;
export const ROL_CONTACTO_VALUES = ['FACTURACION', 'ADMINISTRACION', 'COMERCIAL', 'TECNICO', 'OTRO'] as const;
export const IDIOMA_CONTACTO_VALUES = ['es', 'en', 'fr', 'de', 'pt', 'it'] as const;
export const COLOR_ETIQUETA_VALUES = ['slate', 'blue', 'emerald', 'amber', 'rose', 'violet', 'cyan'] as const;

export const clientes = sqliteTable(
  'clientes',
  {
    id: text('id').primaryKey(),
    nombre: text('nombre').notNull(),
    sector: text('sector').notNull(),
    ciudad: text('ciudad').notNull(),
    provinciaEstado: text('provincia_estado'),
    paisComercial: text('pais_comercial').notNull(),
    web: text('web'),
    notasComerciales: text('notas_comerciales'),
    estado: text('estado', { enum: ESTADO_CLIENTE_VALUES }).notNull().default('PENDIENTE_VALIDACION'),
    motivoEstado: text('motivo_estado'),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_clientes_estado').on(table.estado),
    index('idx_clientes_sector').on(table.sector),
    index('idx_clientes_ubicacion').on(table.paisComercial, table.ciudad),
    index('idx_clientes_nombre').on(table.nombre),
    index('idx_clientes_updated_at').on(table.updatedAt),
  ],
);

/** Composición 1:1 diferenciada (FR-46, NFR-35). Sin UNIQUE en `id_fiscal_normalizado` (RB-19/Q-03). */
export const datosFiscales = sqliteTable(
  'datos_fiscales',
  {
    clienteId: text('cliente_id')
      .primaryKey()
      .references(() => clientes.id),
    idFiscal: text('id_fiscal').notNull(),
    idFiscalNormalizado: text('id_fiscal_normalizado').notNull(),
    razonSocial: text('razon_social').notNull(),
    direccionFiscal: text('direccion_fiscal').notNull(),
    codigoPostal: text('codigo_postal'),
    ciudadFiscal: text('ciudad_fiscal').notNull(),
    pais: text('pais').notNull(),
    divisa: text('divisa').notNull(),
    condicionesPagoDias: integer('condiciones_pago_dias'),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_datos_fiscales_id_norm').on(table.idFiscalNormalizado),
    index('idx_datos_fiscales_pais').on(table.pais),
    index('idx_datos_fiscales_divisa').on(table.divisa),
  ],
);

/** Asignación principal de cartera (Cliente 1 — 0..1 AsignacionCliente). */
export const asignacionesClientes = sqliteTable(
  'asignaciones_clientes',
  {
    clienteId: text('cliente_id')
      .primaryKey()
      .references(() => clientes.id),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    asignadoPorUsuarioId: text('asignado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    fechaAsignacion: text('fecha_asignacion').notNull(),
    motivo: text('motivo'),
  },
  (table) => [index('idx_asignaciones_usuario').on(table.usuarioId)],
);

/** Delegación temporal de cartera completa (`clienteId = null`) o de un cliente concreto (FR-73, RB-29). */
export const delegacionesTemporales = sqliteTable(
  'delegaciones_temporales',
  {
    id: text('id').primaryKey(),
    cedenteUsuarioId: text('cedente_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    receptorUsuarioId: text('receptor_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    clienteId: text('cliente_id').references(() => clientes.id),
    fechaInicio: text('fecha_inicio').notNull(),
    fechaFin: text('fecha_fin').notNull(),
    activa: integer('activa').notNull().default(1),
    motivo: text('motivo').notNull(),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    finalizadaEn: text('finalizada_en'),
    finalizadaPorUsuarioId: text('finalizada_por_usuario_id').references(() => usuarios.id),
    motivoFinalizacion: text('motivo_finalizacion'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_delegaciones_receptor_activa').on(table.receptorUsuarioId, table.activa, table.fechaInicio, table.fechaFin),
    index('idx_delegaciones_cedente_activa').on(table.cedenteUsuarioId, table.activa),
    index('idx_delegaciones_cliente').on(table.clienteId),
  ],
);

/** Personas de contacto reutilizables entre múltiples empresas (A-10, FR-45). */
export const personasContacto = sqliteTable(
  'personas_contacto',
  {
    id: text('id').primaryKey(),
    nombre: text('nombre').notNull(),
    email: text('email').notNull().unique(),
    telefono: text('telefono'),
    telefonoValido: integer('telefono_valido').notNull().default(0),
    activo: integer('activo').notNull().default(1),
    /** Reservada para SLICE-12 (RGPD). */
    fechaAnonimizacion: text('fecha_anonimizacion'),
    creadoPorUsuarioId: text('creado_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    version: integer('version').notNull().default(1),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_personas_contacto_activo').on(table.activo), index('idx_personas_contacto_nombre').on(table.nombre)],
);

/** Vínculo N:M Cliente ↔ PersonaContacto con rol, idioma y consentimiento por empresa (FR-45, RB-09). */
export const clientesContactos = sqliteTable(
  'clientes_contactos',
  {
    id: text('id').primaryKey(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    personaContactoId: text('persona_contacto_id')
      .notNull()
      .references(() => personasContacto.id),
    rol: text('rol', { enum: ROL_CONTACTO_VALUES }).notNull(),
    idioma: text('idioma', { enum: IDIOMA_CONTACTO_VALUES }).notNull().default('es'),
    activo: integer('activo').notNull().default(1),
    consentimientoWhatsapp: integer('consentimiento_whatsapp').notNull().default(0),
    fechaConsentimiento: text('fecha_consentimiento'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    unique().on(table.clienteId, table.personaContactoId),
    index('idx_clientes_contactos_cliente').on(table.clienteId, table.activo, table.rol),
    index('idx_clientes_contactos_persona').on(table.personaContactoId, table.activo),
  ],
);

/** Etiquetas operativas independientes de estados contables (FR-82, RB-31). */
export const etiquetasOperativas = sqliteTable('etiquetas_operativas', {
  id: text('id').primaryKey(),
  nombre: text('nombre').notNull(),
  nombreNormalizado: text('nombre_normalizado').notNull().unique(),
  descripcion: text('descripcion'),
  color: text('color', { enum: COLOR_ETIQUETA_VALUES }).notNull().default('slate'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const clientesEtiquetas = sqliteTable(
  'clientes_etiquetas',
  {
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    etiquetaId: text('etiqueta_id')
      .notNull()
      .references(() => etiquetasOperativas.id),
    asignadaPorUsuarioId: text('asignada_por_usuario_id')
      .notNull()
      .references(() => usuarios.id),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.clienteId, table.etiquetaId] }), index('idx_clientes_etiquetas_etiqueta').on(table.etiquetaId)],
);

/** Favoritos y accesos recientes por usuario: no incrementan `clientes.version` (evita falsos 409). */
export const clientesPreferenciasUsuario = sqliteTable(
  'clientes_preferencias_usuario',
  {
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id),
    favorito: integer('favorito').notNull().default(0),
    ultimoAccesoAt: text('ultimo_acceso_at'),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.usuarioId, table.clienteId] }),
    index('idx_clientes_pref_favorito').on(table.usuarioId, table.favorito),
    index('idx_clientes_pref_reciente').on(table.usuarioId, table.ultimoAccesoAt),
  ],
);

export type ClienteRow = typeof clientes.$inferSelect;
export type NewClienteRow = typeof clientes.$inferInsert;
export type DatosFiscalesRow = typeof datosFiscales.$inferSelect;
export type NewDatosFiscalesRow = typeof datosFiscales.$inferInsert;
export type AsignacionClienteRow = typeof asignacionesClientes.$inferSelect;
export type NewAsignacionClienteRow = typeof asignacionesClientes.$inferInsert;
export type DelegacionTemporalRow = typeof delegacionesTemporales.$inferSelect;
export type NewDelegacionTemporalRow = typeof delegacionesTemporales.$inferInsert;
export type PersonaContactoRow = typeof personasContacto.$inferSelect;
export type NewPersonaContactoRow = typeof personasContacto.$inferInsert;
export type ClienteContactoRow = typeof clientesContactos.$inferSelect;
export type NewClienteContactoRow = typeof clientesContactos.$inferInsert;
export type EtiquetaOperativaRow = typeof etiquetasOperativas.$inferSelect;
export type NewEtiquetaOperativaRow = typeof etiquetasOperativas.$inferInsert;
export type ClienteEtiquetaRow = typeof clientesEtiquetas.$inferSelect;
export type NewClienteEtiquetaRow = typeof clientesEtiquetas.$inferInsert;
export type ClientePreferenciaUsuarioRow = typeof clientesPreferenciasUsuario.$inferSelect;
export type NewClientePreferenciaUsuarioRow = typeof clientesPreferenciasUsuario.$inferInsert;
