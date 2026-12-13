/**
 * Jerarquía inclusiva de roles (RB-01, NFR-45):
 * `Rol <|-- RolLector (1) <|-- RolAdministrador (2) <|-- RolSuperadministrador (3)`.
 *
 * Cada subclase hereda (vía `super.getPermisos()`) todos los permisos del nivel inferior,
 * por lo que un rol superior nunca puede tener menos capacidades que uno inferior.
 */

export type RolNombre = 'LECTOR' | 'ADMINISTRADOR' | 'SUPERADMINISTRADOR';

export const PERMISOS = {
  SYSTEM_HEALTH_READ: 'system.health.read',
  SESSION_SELF_READ: 'session.self.read',
  USERS_READ: 'users.read',
  USERS_CREATE: 'users.create',
  USERS_UPDATE: 'users.update',
  USERS_DEACTIVATE: 'users.deactivate',
  USERS_MANAGE_SUPERADMIN: 'users.manage_superadmin',
  AUDIT_READ: 'audit.read',
  // Módulo 2 — Clientes y estructura comercial (SLICE-03).
  CLIENTS_READ: 'clients.read',
  CLIENTS_READ_ALL: 'clients.read_all',
  CLIENTS_CREATE: 'clients.create',
  CLIENTS_UPDATE: 'clients.update',
  CLIENTS_UPDATE_ALL: 'clients.update_all',
  CLIENTS_ASSIGN: 'clients.assign',
  CLIENTS_MERGE: 'clients.merge',
  CLIENTS_CONTACTS_MANAGE: 'clients.contacts.manage',
  CLIENTS_TAGS_READ: 'clients.tags.read',
  CLIENTS_TAGS_ASSIGN: 'clients.tags.assign',
  CLIENTS_TAGS_MANAGE: 'clients.tags.manage',
  // Módulo 1 — Delegaciones temporales de cartera (SLICE-03).
  DELEGATIONS_READ_OWN: 'delegations.read_own',
  DELEGATIONS_CREATE_OWN: 'delegations.create_own',
  DELEGATIONS_REVOKE_OWN: 'delegations.revoke_own',
  DELEGATIONS_MANAGE_ALL: 'delegations.manage_all',
  // Módulo 3 — Planes tarifarios, suscripciones y propuestas de ajuste (SLICE-04).
  PLANS_READ: 'plans.read',
  PLANS_MANAGE: 'plans.manage',
  SUBSCRIPTIONS_READ: 'subscriptions.read',
  SUBSCRIPTIONS_READ_ALL: 'subscriptions.read_all',
  SUBSCRIPTIONS_CREATE: 'subscriptions.create',
  SUBSCRIPTIONS_UPDATE: 'subscriptions.update',
  SUBSCRIPTIONS_UPDATE_ALL: 'subscriptions.update_all',
  SUBSCRIPTIONS_PROPOSALS_CREATE: 'subscriptions.proposals.create',
  SUBSCRIPTIONS_PROPOSALS_APPROVE: 'subscriptions.proposals.approve',
  // Módulo 4 — Facturación puntual, presupuestos, catálogo y configuración de facturación (SLICE-05).
  INVOICES_READ: 'invoices.read',
  INVOICES_READ_ALL: 'invoices.read_all',
  INVOICES_CREATE: 'invoices.create',
  INVOICES_UPDATE: 'invoices.update',
  INVOICES_UPDATE_ALL: 'invoices.update_all',
  INVOICES_EMIT: 'invoices.emit',
  INVOICES_APPROVE: 'invoices.approve',
  QUOTES_READ: 'quotes.read',
  QUOTES_READ_ALL: 'quotes.read_all',
  QUOTES_CREATE: 'quotes.create',
  QUOTES_UPDATE: 'quotes.update',
  QUOTES_UPDATE_ALL: 'quotes.update_all',
  CATALOG_READ: 'catalog.read',
  CATALOG_MANAGE: 'catalog.manage',
  BILLING_CATEGORIES_READ: 'billing.categories.read',
  BILLING_CATEGORIES_MANAGE: 'billing.categories.manage',
  EXCHANGE_RATES_READ: 'exchange_rates.read',
  EXCHANGE_RATES_MANAGE: 'exchange_rates.manage',
  BILLING_SERIES_READ: 'billing.series.read',
  BILLING_SERIES_MANAGE: 'billing.series.manage',
  // Módulo 4 (Parte B) + Módulo 2 (DocumentoAdjunto) — PDFs privados, adjuntos y rectificativas (SLICE-06).
  DOCUMENTS_READ: 'documents.read',
  DOCUMENTS_UPLOAD: 'documents.upload',
  DOCUMENTS_DELETE: 'documents.delete',
  CREDIT_NOTES_READ: 'credit_notes.read',
  CREDIT_NOTES_READ_ALL: 'credit_notes.read_all',
  CREDIT_NOTES_REQUEST: 'credit_notes.request',
  CREDIT_NOTES_APPROVE: 'credit_notes.approve',
  // Módulo 7 — Comunicaciones, Calendario Laboral y Plantillas (SLICE-07).
  CALENDAR_READ: 'calendar.read',
  CALENDAR_MANAGE: 'calendar.manage',
  TEMPLATES_READ: 'templates.read',
  TEMPLATES_MANAGE: 'templates.manage',
  COMMUNICATIONS_READ: 'communications.read',
  COMMUNICATIONS_READ_ALL: 'communications.read_all',
  COMMUNICATIONS_SEND: 'communications.send',
  COMMUNICATIONS_RETRY: 'communications.retry',
  COMMUNICATIONS_PAUSE_REMINDERS: 'communications.pause_reminders',
  // Módulo 7 — Automatización Batch Idempotente y Panel de Salud Operativo (SLICE-08).
  BATCH_READ: 'batch.read',
  BATCH_EXECUTE: 'batch.execute',
  SYSTEM_HEALTH_DETAILED: 'system.health.detailed',
  // Módulo 5 — Pagos, Conciliación, Discrepancias, Incidencias e Incobrables (SLICE-09).
  PAYMENTS_INGEST: 'payments.ingest',
  PAYMENTS_READ: 'payments.read',
  PAYMENTS_READ_ALL: 'payments.read_all',
  PAYMENTS_RECONCILE: 'payments.reconcile',
  PAYMENTS_REVERT: 'payments.revert',
  INCIDENTS_READ: 'incidents.read',
  INCIDENTS_READ_ALL: 'incidents.read_all',
  INCIDENTS_MANAGE: 'incidents.manage',
  INCIDENTS_MANAGE_ALL: 'incidents.manage_all',
  BAD_DEBT_READ: 'bad_debt.read',
  BAD_DEBT_READ_ALL: 'bad_debt.read_all',
  BAD_DEBT_REQUEST: 'bad_debt.request',
  BAD_DEBT_APPROVE: 'bad_debt.approve',
  // Módulo 6 — Mesa de Trabajo Diaria, Aprobaciones, Comentarios y Alertas Corporativas (SLICE-10).
  WORKBENCH_READ: 'workbench.read',
  APPROVALS_READ: 'approvals.read',
  APPROVALS_READ_ALL: 'approvals.read_all',
  APPROVALS_CREATE: 'approvals.create',
  APPROVALS_RESOLVE: 'approvals.resolve',
  APPROVALS_REASSIGN: 'approvals.reassign',
  COMMANDS_UNDO: 'commands.undo',
  ALERT_RULES_READ: 'alert_rules.read',
  ALERT_RULES_MANAGE: 'alert_rules.manage',
  NOTIFICATIONS_READ: 'notifications.read',
  NOTIFICATIONS_MANAGE: 'notifications.manage',
  NOTIFICATIONS_READ_ADMIN: 'notifications.read_admin',
  COMMENTS_READ: 'comments.read',
  COMMENTS_READ_RESTRICTED: 'comments.read_restricted',
  COMMENTS_CREATE: 'comments.create',
  COMMENTS_CREATE_RESTRICTED: 'comments.create_restricted',
  // Módulo 6 (Parte Reporting) — Dashboard Financiero, Objetivos, Informes (CSV/PDF) y Búsqueda Global (SLICE-11).
  DASHBOARD_READ: 'dashboard.read',
  DASHBOARD_READ_ALL: 'dashboard.read_all',
  OBJECTIVES_READ: 'objectives.read',
  OBJECTIVES_MANAGE: 'objectives.manage',
  REPORTS_READ: 'reports.read',
  REPORTS_READ_ALL: 'reports.read_all',
  REPORTS_EXPORT: 'reports.export',
  REPORTS_VIEWS_MANAGE: 'reports.views.manage',
  REPORTS_CLEANUP: 'reports.cleanup',
  SEARCH_GLOBAL: 'search.global',
  // Módulo 7 y Módulo 2 — Gobierno, Periodos Contables, Gestoría, Importaciones, RGPD, Backups y API Externa (SLICE-12).
  GOVERNANCE_CONFIG_READ: 'governance.config.read',
  GOVERNANCE_CONFIG_MANAGE: 'governance.config.manage',
  PERIODS_READ: 'periods.read',
  PERIODS_CLOSE: 'periods.close',
  PERIODS_REOPEN: 'periods.reopen',
  GESTORIA_MANAGE: 'gestoria.manage',
  IMPORTS_CLIENTS: 'imports.clients',
  IMPORTS_MIGRATED_INVOICES: 'imports.migrated_invoices',
  GDPR_REQUEST: 'gdpr.request',
  GDPR_MANAGE: 'gdpr.manage',
  BACKUPS_MANAGE: 'backups.manage',
  API_CLIENTS_MANAGE: 'api_clients.manage',
} as const;

export type PermisoCodigo = (typeof PERMISOS)[keyof typeof PERMISOS];

export abstract class Rol {
  abstract readonly nombre: RolNombre;
  abstract readonly nivelAutoridad: 1 | 2 | 3;
  abstract getPermisos(): ReadonlySet<PermisoCodigo>;

  tienePermiso(permiso: PermisoCodigo): boolean {
    return this.getPermisos().has(permiso);
  }

  /** `true` si este rol tiene igual o mayor autoridad que `otro`. */
  esIgualOSuperiorA(otro: Rol): boolean {
    return this.nivelAutoridad >= otro.nivelAutoridad;
  }
}

export class RolLector extends Rol {
  readonly nombre: RolNombre = 'LECTOR';
  readonly nivelAutoridad: 1 | 2 | 3 = 1;
  getPermisos(): ReadonlySet<PermisoCodigo> {
    return new Set<PermisoCodigo>([
      PERMISOS.SYSTEM_HEALTH_READ,
      PERMISOS.SESSION_SELF_READ,
      // Cartera propia + delegaciones vigentes (el alcance lo decide AuthorizationServiceProxy).
      PERMISOS.CLIENTS_READ,
      PERMISOS.CLIENTS_CREATE,
      PERMISOS.CLIENTS_UPDATE,
      PERMISOS.CLIENTS_CONTACTS_MANAGE,
      PERMISOS.CLIENTS_TAGS_READ,
      PERMISOS.CLIENTS_TAGS_ASSIGN,
      PERMISOS.DELEGATIONS_READ_OWN,
      PERMISOS.DELEGATIONS_CREATE_OWN,
      PERMISOS.DELEGATIONS_REVOKE_OWN,
      // Módulo 3: catálogo en lectura y suscripciones/propuestas de su cartera y delegaciones vigentes.
      PERMISOS.PLANS_READ,
      PERMISOS.SUBSCRIPTIONS_READ,
      PERMISOS.SUBSCRIPTIONS_CREATE,
      PERMISOS.SUBSCRIPTIONS_UPDATE,
      PERMISOS.SUBSCRIPTIONS_PROPOSALS_CREATE,
      // Módulo 4: facturas y presupuestos de su cartera y delegaciones vigentes; catálogo y configuración en lectura.
      PERMISOS.INVOICES_READ,
      PERMISOS.INVOICES_CREATE,
      PERMISOS.INVOICES_UPDATE,
      PERMISOS.INVOICES_EMIT,
      PERMISOS.QUOTES_READ,
      PERMISOS.QUOTES_CREATE,
      PERMISOS.QUOTES_UPDATE,
      PERMISOS.CATALOG_READ,
      PERMISOS.BILLING_CATEGORIES_READ,
      PERMISOS.EXCHANGE_RATES_READ,
      PERMISOS.BILLING_SERIES_READ,
      // SLICE-06: documentos privados y solicitud de rectificativas de su cartera y delegaciones vigentes.
      PERMISOS.DOCUMENTS_READ,
      PERMISOS.DOCUMENTS_UPLOAD,
      PERMISOS.DOCUMENTS_DELETE,
      PERMISOS.CREDIT_NOTES_READ,
      PERMISOS.CREDIT_NOTES_REQUEST,
      // SLICE-07: consulta de calendario y plantillas, y envíos/reintentos sobre su cartera y delegaciones vigentes.
      PERMISOS.CALENDAR_READ,
      PERMISOS.TEMPLATES_READ,
      PERMISOS.COMMUNICATIONS_READ,
      PERMISOS.COMMUNICATIONS_SEND,
      PERMISOS.COMMUNICATIONS_RETRY,
      // SLICE-09: cobros, conciliación manual, incidencias y solicitud de incobrables sobre su cartera y delegaciones vigentes (Q-09, RB-02).
      PERMISOS.PAYMENTS_READ,
      PERMISOS.PAYMENTS_RECONCILE,
      PERMISOS.INCIDENTS_READ,
      PERMISOS.INCIDENTS_MANAGE,
      PERMISOS.BAD_DEBT_READ,
      PERMISOS.BAD_DEBT_REQUEST,
      // SLICE-10: Mesa diaria acotada a cartera, aprobaciones propias/cartera, notificaciones propias y comentarios operativos (FR-33, FR-39, FR-65, FR-66).
      PERMISOS.WORKBENCH_READ,
      PERMISOS.APPROVALS_READ,
      PERMISOS.APPROVALS_CREATE,
      PERMISOS.NOTIFICATIONS_READ,
      PERMISOS.NOTIFICATIONS_MANAGE,
      PERMISOS.COMMENTS_READ,
      PERMISOS.COMMENTS_CREATE,
      // SLICE-11: Dashboard, objetivos en lectura, vistas guardadas/exportaciones propias acotadas a cartera (NFR-42) y búsqueda global.
      PERMISOS.DASHBOARD_READ,
      PERMISOS.OBJECTIVES_READ,
      PERMISOS.REPORTS_READ,
      PERMISOS.REPORTS_EXPORT,
      PERMISOS.REPORTS_VIEWS_MANAGE,
      PERMISOS.SEARCH_GLOBAL,
      // SLICE-12: Solicitud de anonimización RGPD acotada a su cartera y delegaciones vigentes (RB-10, CU-54).
      PERMISOS.GDPR_REQUEST,
    ]);
  }
}

export class RolAdministrador extends RolLector {
  override readonly nombre: RolNombre = 'ADMINISTRADOR';
  override readonly nivelAutoridad: 1 | 2 | 3 = 2;
  override getPermisos(): ReadonlySet<PermisoCodigo> {
    return new Set<PermisoCodigo>([
      ...super.getPermisos(),
      PERMISOS.USERS_READ,
      PERMISOS.USERS_CREATE,
      PERMISOS.USERS_UPDATE,
      PERMISOS.USERS_DEACTIVATE,
      PERMISOS.AUDIT_READ,
      // Alcance global sobre todos los clientes, cartera, fusión, catálogo de etiquetas y delegaciones.
      PERMISOS.CLIENTS_READ_ALL,
      PERMISOS.CLIENTS_UPDATE_ALL,
      PERMISOS.CLIENTS_ASSIGN,
      PERMISOS.CLIENTS_MERGE,
      PERMISOS.CLIENTS_TAGS_MANAGE,
      PERMISOS.DELEGATIONS_MANAGE_ALL,
      // Módulo 3: alcance global sobre suscripciones, finalización y aprobación de propuestas de ajuste.
      PERMISOS.SUBSCRIPTIONS_READ_ALL,
      PERMISOS.SUBSCRIPTIONS_UPDATE_ALL,
      PERMISOS.SUBSCRIPTIONS_PROPOSALS_APPROVE,
      // Módulo 4: alcance global, aprobación de facturas (RB-07) y gestión de catálogo, categorías y tasas de cambio.
      PERMISOS.INVOICES_READ_ALL,
      PERMISOS.INVOICES_UPDATE_ALL,
      PERMISOS.INVOICES_APPROVE,
      PERMISOS.QUOTES_READ_ALL,
      PERMISOS.QUOTES_UPDATE_ALL,
      PERMISOS.CATALOG_MANAGE,
      PERMISOS.BILLING_CATEGORIES_MANAGE,
      PERMISOS.EXCHANGE_RATES_MANAGE,
      // SLICE-06: alcance global y aprobación/rechazo de facturas rectificativas (con RB-07).
      PERMISOS.CREDIT_NOTES_READ_ALL,
      PERMISOS.CREDIT_NOTES_APPROVE,
      // SLICE-07: gestión de calendarios y plantillas, observabilidad global y pausas de recordatorios (FR-28, FR-38, FR-79, FR-80, RB-02).
      PERMISOS.CALENDAR_MANAGE,
      PERMISOS.TEMPLATES_MANAGE,
      PERMISOS.COMMUNICATIONS_READ_ALL,
      PERMISOS.COMMUNICATIONS_PAUSE_REMINDERS,
      // SLICE-08: automatización batch, Modo Demo y panel de salud operativo (FR-35, FR-78, FR-81, FR-91).
      PERMISOS.BATCH_READ,
      PERMISOS.BATCH_EXECUTE,
      PERMISOS.SYSTEM_HEALTH_DETAILED,
      // SLICE-09: ingesta/simulación de cobros, observabilidad global (bandeja administración Q-09), reversión (NFR-39) y aprobación de incobrables (FR-62, RB-07).
      PERMISOS.PAYMENTS_INGEST,
      PERMISOS.PAYMENTS_READ_ALL,
      PERMISOS.PAYMENTS_REVERT,
      PERMISOS.INCIDENTS_READ_ALL,
      PERMISOS.INCIDENTS_MANAGE_ALL,
      PERMISOS.BAD_DEBT_READ_ALL,
      PERMISOS.BAD_DEBT_APPROVE,
      // SLICE-10: Bandeja global de aprobaciones, reasignación/suplentes, undo de comandos, reglas de alerta, bandeja admin (Q-09) y comentarios restringidos (FR-39).
      PERMISOS.APPROVALS_READ_ALL,
      PERMISOS.APPROVALS_RESOLVE,
      PERMISOS.APPROVALS_REASSIGN,
      PERMISOS.COMMANDS_UNDO,
      PERMISOS.ALERT_RULES_READ,
      PERMISOS.ALERT_RULES_MANAGE,
      PERMISOS.NOTIFICATIONS_READ_ADMIN,
      PERMISOS.COMMENTS_READ_RESTRICTED,
      PERMISOS.COMMENTS_CREATE_RESTRICTED,
      // SLICE-11: Alcance global de dashboard, gestión de objetivos (FR-24), auditoría/listado global de exportaciones y limpieza manual (NFR-26).
      PERMISOS.DASHBOARD_READ_ALL,
      PERMISOS.OBJECTIVES_MANAGE,
      PERMISOS.REPORTS_READ_ALL,
      PERMISOS.REPORTS_CLEANUP,
      // SLICE-12: Consulta de configuración global, cierre de periodos, paquetes de gestoría, importaciones CSV/migradas y gestión RGPD.
      PERMISOS.GOVERNANCE_CONFIG_READ,
      PERMISOS.PERIODS_READ,
      PERMISOS.PERIODS_CLOSE,
      PERMISOS.GESTORIA_MANAGE,
      PERMISOS.IMPORTS_CLIENTS,
      PERMISOS.IMPORTS_MIGRATED_INVOICES,
      PERMISOS.GDPR_MANAGE,
    ]);
  }
}

export class RolSuperadministrador extends RolAdministrador {
  override readonly nombre: RolNombre = 'SUPERADMINISTRADOR';
  override readonly nivelAutoridad: 1 | 2 | 3 = 3;
  override getPermisos(): ReadonlySet<PermisoCodigo> {
    return new Set<PermisoCodigo>([
      ...super.getPermisos(),
      PERMISOS.USERS_MANAGE_SUPERADMIN,
      // Gobierno exclusivo del catálogo de planes tarifarios y tramos anuales (FR-47, A-08).
      PERMISOS.PLANS_MANAGE,
      // Gobierno exclusivo de las series de numeración (FR-51, NFR-34).
      PERMISOS.BILLING_SERIES_MANAGE,
      // SLICE-12: Gobierno exclusivo de configuración del emisor, reapertura de periodos, backups y clientes API externa.
      PERMISOS.GOVERNANCE_CONFIG_MANAGE,
      PERMISOS.PERIODS_REOPEN,
      PERMISOS.BACKUPS_MANAGE,
      PERMISOS.API_CLIENTS_MANAGE,
    ]);
  }
}

/** Factoría de roles a partir del nombre persistido en D1. */
export function createRol(nombre: RolNombre): Rol {
  switch (nombre) {
    case 'LECTOR':
      return new RolLector();
    case 'ADMINISTRADOR':
      return new RolAdministrador();
    case 'SUPERADMINISTRADOR':
      return new RolSuperadministrador();
    default: {
      const exhaustive: never = nombre;
      throw new RangeError(`Rol desconocido: ${String(exhaustive)}`);
    }
  }
}

/** Lista ordenada de permisos de un rol (formato estable para la API `GET /auth/me`). */
export function listPermisos(nombre: RolNombre): PermisoCodigo[] {
  return [...createRol(nombre).getPermisos()].sort();
}
