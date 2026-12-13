import { CatalogManagementService } from '../application/billing/catalog-service';
import { CopiaSeguridadBatch } from '../application/batch/copia-seguridad-batch';
import { FacturacionMensualBatch } from '../application/batch/facturacion-mensual-batch';
import { MantenimientoDiarioBatch } from '../application/batch/mantenimiento-diario-batch';
import { RecordatoriosPagoBatch } from '../application/batch/recordatorios-pago-batch';
import { ClientManagementService } from '../application/clients/client-service';
import { ContactManagementService } from '../application/clients/contact-service';
import { DelegationManagementService } from '../application/clients/delegation-service';
import { TagManagementService } from '../application/clients/tag-service';
import { SecureDocumentProxy } from '../application/documents/secure-document-proxy';
import { AuditoriaObserver } from '../application/events/auditoria-observer';
import { DomainEventBus } from '../application/events/domain-event-bus';
import { EntregaEstadoObserver } from '../application/events/entrega-estado-observer';
import { IncidenciaAutomaticaObserver } from '../application/events/incidencia-automatica-observer';
import { NotificacionInternaObserver } from '../application/events/notificacion-interna-observer';
import { SolicitudAprobacionSyncObserver } from '../application/events/solicitud-aprobacion-sync-observer';
import { BatchOrchestrationFacade } from '../application/facades/batch-orchestration-facade';
import { ComunicacionesFacade } from '../application/facades/comunicaciones-facade';
import { ConciliacionFacade } from '../application/facades/conciliacion-facade';
import { FacturacionFacade } from '../application/facades/facturacion-facade';
import { GobiernoFacade } from '../application/facades/gobierno-facade';
import { OperativaDiariaFacade } from '../application/facades/operativa-diaria-facade';
import { ReportingFacade } from '../application/facades/reporting-facade';
import {
  ClientesReportGenerator,
  CobrosReportGenerator,
  FacturasReportGenerator,
  ReportGeneratorRegistry,
  ResumenFinancieroReportGenerator,
  SuscripcionesReportGenerator,
} from '../application/reporting/report-generation-template';
import { TempReportCleanupService } from '../application/reporting/temp-report-cleanup-service';
import { EmailNotifierFactory, NotifierFactoryRegistry, WhatsAppNotifierFactory } from '../domain/automation/notifier-factory';
import { AuditQueryService } from '../application/security/audit-query-service';
import { AuthService } from '../application/security/auth-service';
import { AuthorizationServiceProxy } from '../application/security/authorization-proxy';
import { UserManagementService } from '../application/security/user-management-service';
import { PlanManagementService } from '../application/subscriptions/plan-service';
import { PriceProposalService } from '../application/subscriptions/proposal-service';
import { SubscriptionManagementService } from '../application/subscriptions/subscription-service';
import { ProrrateoStrategyRegistry } from '../domain/subscriptions/prorrateo-strategy';
import { AccessControlService } from '../domain/security/access-control';
import { createDb, type AppDatabase } from '../infrastructure/db/client';
import { D1AccountingPeriodGuard } from '../infrastructure/db/d1-accounting-period-guard';
import { AuditRepository } from '../infrastructure/db/repositories/audit-repository';
import { BatchRepository } from '../infrastructure/db/repositories/batch-repository';
import {
  BillingCategoryRepository,
  BillingConfigRepository,
  CatalogRepository,
  CostCenterRepository,
  ExchangeRateRepository,
  IdempotencyRepository,
  SeriesRepository,
} from '../infrastructure/db/repositories/billing-catalog-repository';
import { CreditNoteRepository } from '../infrastructure/db/repositories/credit-note-repository';
import { CalendarRepository } from '../infrastructure/db/repositories/calendar-repository';
import { DeliveryRepository } from '../infrastructure/db/repositories/delivery-repository';
import { DocumentRepository } from '../infrastructure/db/repositories/document-repository';
import { GovernanceRepository } from '../infrastructure/db/repositories/governance-repository';
import { InvoiceRepository } from '../infrastructure/db/repositories/invoice-repository';
import { OperationsRepository } from '../infrastructure/db/repositories/operations-repository';
import { PaymentRepository } from '../infrastructure/db/repositories/payment-repository';
import { QuoteRepository } from '../infrastructure/db/repositories/quote-repository';
import { ReportingRepository } from '../infrastructure/db/repositories/reporting-repository';
import { TemplateRepository } from '../infrastructure/db/repositories/template-repository';
import { CsvExporterFactory } from '../infrastructure/export/csv-report-exporter';
import { PdfExporterFactory } from '../infrastructure/export/pdf-report-exporter';
import { ReportExporterFactoryRegistry } from '../infrastructure/export/report-exporter-registry';
import { SimulatedEmailAdapter } from '../infrastructure/simulators/simulated-email-adapter';
import { SimulatedWhatsAppAdapter } from '../infrastructure/simulators/simulated-whatsapp-adapter';
import { R2DocumentStorageService } from '../infrastructure/storage/r2-document-storage';
import { R2GovernanceStorage } from '../infrastructure/storage/r2-governance-storage';
import { R2TempReportStorage } from '../infrastructure/storage/r2-temp-report-storage';
import { ClientRepository } from '../infrastructure/db/repositories/client-repository';
import { ContactRepository } from '../infrastructure/db/repositories/contact-repository';
import { DelegationRepository } from '../infrastructure/db/repositories/delegation-repository';
import { PlanRepository } from '../infrastructure/db/repositories/plan-repository';
import { ProposalRepository } from '../infrastructure/db/repositories/proposal-repository';
import { SubscriptionRepository } from '../infrastructure/db/repositories/subscription-repository';
import { TagRepository } from '../infrastructure/db/repositories/tag-repository';
import {
  LoginRateLimitRepository,
  OutboxRepository,
  PasswordResetRepository,
  SessionRepository,
} from '../infrastructure/db/repositories/session-repository';
import { UserRepository } from '../infrastructure/db/repositories/user-repository';
import { webCryptoSecurity } from '../infrastructure/security/crypto';
import { PasswordAuthProvider } from '../infrastructure/security/password-auth-provider';

export interface SecurityContainer {
  db: AppDatabase;
  authService: AuthService;
  /**
   * Única puerta de entrada (NFR-45) a usuarios, auditoría, clientes, contactos, etiquetas, delegaciones,
   * planes tarifarios, suscripciones, propuestas de ajuste, catálogo de facturación, presupuestos y facturas.
   */
  authorization: AuthorizationServiceProxy;
  outbox: OutboxRepository;
}

/**
 * Raíz de composición de los Módulos 1, 2, 3 y 4 (inyección de dependencias manual, por petición).
 * Los servicios reales (usuarios, auditoría, clientes, contactos, etiquetas y delegaciones) solo se
 * entregan envueltos en `AuthorizationServiceProxy`: las rutas no tienen forma de obtenerlos sin el proxy.
 */
export function createSecurityContainer(env: Env): SecurityContainer {
  const db = createDb(env.DB);
  const users = new UserRepository(db);
  const auditRepository = new AuditRepository(db);
  const outbox = new OutboxRepository(db);

  const eventBus = new DomainEventBus();
  eventBus.subscribe(new AuditoriaObserver(auditRepository));

  const authService = new AuthService({
    users,
    sessions: new SessionRepository(db),
    rateLimits: new LoginRateLimitRepository(db),
    resetTokens: new PasswordResetRepository(db),
    outbox,
    authProvider: new PasswordAuthProvider(users),
    hasher: webCryptoSecurity,
    tokens: webCryptoSecurity,
    eventBus,
  });

  const accessControl = new AccessControlService();
  const clientRepository = new ClientRepository(db);
  const contactRepository = new ContactRepository(db);
  const tagRepository = new TagRepository(db);
  const delegationRepository = new DelegationRepository(db);
  // Módulo 3 (SLICE-04).
  const planRepository = new PlanRepository(db);
  const subscriptionRepository = new SubscriptionRepository(db);
  const proposalRepository = new ProposalRepository(db);
  const strategies = new ProrrateoStrategyRegistry();
  // Módulo 4 (SLICE-05).
  const billingConfigRepository = new BillingConfigRepository(db);
  const conceptRepository = new CatalogRepository(db);
  const categoryRepository = new BillingCategoryRepository(db);
  const costCenterRepository = new CostCenterRepository(db);
  const exchangeRateRepository = new ExchangeRateRepository(db);
  const seriesRepository = new SeriesRepository(db);
  const invoiceRepository = new InvoiceRepository(db);
  // Módulo 4 Parte B + DocumentoAdjunto (SLICE-06): R2 detrás de SecureDocumentProxy.
  const documentRepository = new DocumentRepository(db);
  const creditNoteRepository = new CreditNoteRepository(db);
  const idempotencyRepository = new IdempotencyRepository(db);
  const r2Storage = new R2DocumentStorageService(env.STORAGE, documentRepository);
  const secureDocumentProxy = new SecureDocumentProxy({
    realStorage: r2Storage,
    documents: documentRepository,
    accessControl,
    portfolioResolver: clientRepository,
    eventBus,
  });
  // Módulo 7 — Comunicaciones, Calendario Laboral, Plantillas y Simuladores (SLICE-07).
  const calendarRepository = new CalendarRepository(db);
  const templateRepository = new TemplateRepository(db);
  const deliveryRepository = new DeliveryRepository(db);
  const notifierRegistry = new NotifierFactoryRegistry([
    new EmailNotifierFactory(new SimulatedEmailAdapter()),
    new WhatsAppNotifierFactory(new SimulatedWhatsAppAdapter()),
  ]);
  eventBus.subscribe(new EntregaEstadoObserver(deliveryRepository, invoiceRepository));
  // Módulo 5 — Pagos, Conciliación, Discrepancias, Incidencias e Incobrables (SLICE-09).
  const paymentRepository = new PaymentRepository(db);
  eventBus.subscribe(new IncidenciaAutomaticaObserver(paymentRepository));
  // Módulo 6 — Operativa Diaria, Aprobaciones, Comandos, Alertas, Notificaciones y Comentarios (SLICE-10).
  const operationsRepository = new OperationsRepository(db);
  const notificacionInternaObserver = new NotificacionInternaObserver(operationsRepository);
  eventBus.subscribe(notificacionInternaObserver);
  eventBus.subscribe(new SolicitudAprobacionSyncObserver(operationsRepository, notificacionInternaObserver));
  const priceProposalService = new PriceProposalService({
    proposals: proposalRepository,
    subscriptions: subscriptionRepository,
    plans: planRepository,
    eventBus,
    strategies,
  });
  const periodGuard = new D1AccountingPeriodGuard(db);
  const conciliacionFacade = new ConciliacionFacade({
    payments: paymentRepository,
    invoices: invoiceRepository,
    clients: clientRepository,
    deliveries: deliveryRepository,
    idempotency: idempotencyRepository,
    periodGuard,
    eventBus,
  });
  const comunicacionesFacade = new ComunicacionesFacade({
    calendars: calendarRepository,
    templates: templateRepository,
    deliveries: deliveryRepository,
    invoices: invoiceRepository,
    clients: clientRepository,
    billingConfig: billingConfigRepository,
    documents: documentRepository,
    idempotency: idempotencyRepository,
    notifierRegistry,
    eventBus,
    // Referencia diferida: ambas fachadas colaboran (emitir+enviar / sellar PDF antes de enviar).
    legalPdf: {
      ensureInvoiceLegalPdf: (actor, facturaId, ctx) => facturacionFacade.ensureInvoiceLegalPdf(actor, facturaId, ctx),
    },
  });
  const facturacionFacade = new FacturacionFacade({
    config: billingConfigRepository,
    invoices: invoiceRepository,
    quotes: new QuoteRepository(db),
    concepts: conceptRepository,
    categories: categoryRepository,
    costCenters: costCenterRepository,
    exchangeRates: exchangeRateRepository,
    series: seriesRepository,
    idempotency: idempotencyRepository,
    clients: clientRepository,
    contacts: contactRepository,
    portfolio: clientRepository,
    periodGuard,
    accessControl,
    eventBus,
    documents: documentRepository,
    documentStorage: secureDocumentProxy,
    creditNotes: creditNoteRepository,
    communications: comunicacionesFacade,
  });

  const operativaDiariaFacade = new OperativaDiariaFacade({
    operations: operationsRepository,
    billingConfig: billingConfigRepository,
    exchangeRates: exchangeRateRepository,
    idempotency: idempotencyRepository,
    deliveries: deliveryRepository,
    facturacion: facturacionFacade,
    proposals: priceProposalService,
    conciliacion: conciliacionFacade,
    comunicaciones: comunicacionesFacade,
    eventBus,
  });

  // Módulo 6 (Parte Reporting — SLICE-11): Dashboard, Objetivos, Informes (Factory Method + Template Method) y Búsqueda Global.
  const reportingRepository = new ReportingRepository(db);
  const tempReportStorage = new R2TempReportStorage(env.STORAGE);
  const exporterRegistry = new ReportExporterFactoryRegistry([
    new CsvExporterFactory(),
    new PdfExporterFactory(),
  ]);
  const reportTemplateDeps = {
    reportingRepo: reportingRepository,
    storage: tempReportStorage,
    exporterRegistry,
    eventBus,
  };
  const reportGeneratorRegistry = new ReportGeneratorRegistry([
    new FacturasReportGenerator(reportTemplateDeps),
    new ClientesReportGenerator(reportTemplateDeps),
    new CobrosReportGenerator(reportTemplateDeps),
    new SuscripcionesReportGenerator(reportTemplateDeps),
    new ResumenFinancieroReportGenerator(reportTemplateDeps),
  ]);
  const tempReportCleanupService = new TempReportCleanupService({
    reportingRepo: reportingRepository,
    storage: tempReportStorage,
    eventBus,
  });
  const reportingFacade = new ReportingFacade({
    reportingRepo: reportingRepository,
    storage: tempReportStorage,
    generatorRegistry: reportGeneratorRegistry,
    cleanupService: tempReportCleanupService,
    idempotency: idempotencyRepository,
    eventBus,
  });

  // Módulo 7 y Módulo 2 — Gobierno, Periodos Contables, Gestoría, Importaciones, RGPD, Backups y API Externa (SLICE-12).
  const clientManagementService = new ClientManagementService({
    clients: clientRepository,
    contacts: contactRepository,
    tags: tagRepository,
    portfolio: clientRepository,
    directory: delegationRepository,
    accessControl,
    eventBus,
  });
  const contactManagementService = new ContactManagementService({
    contacts: contactRepository,
    clients: clientRepository,
    portfolio: clientRepository,
    accessControl,
    eventBus,
  });
  const governanceRepository = new GovernanceRepository(db);
  const governanceStorage = new R2GovernanceStorage(env.STORAGE);
  const backupBatch = new CopiaSeguridadBatch({
    governanceRepo: governanceRepository,
    storage: governanceStorage,
    eventBus,
  });
  const gobiernoFacade = new GobiernoFacade({
    governanceRepo: governanceRepository,
    storage: governanceStorage,
    backupBatch,
    periodGuard,
    clients: clientRepository,
    contacts: contactRepository,
    clientService: clientManagementService,
    contactService: contactManagementService,
    invoices: invoiceRepository,
    exchangeRates: exchangeRateRepository,
    documentStorage: r2Storage,
    conciliacionFacade,
    idempotency: idempotencyRepository,
    eventBus,
  });

  // Módulo 7 — Automatización Batch Idempotente y Panel de Salud Operativo (SLICE-08).
  const batchRepository = new BatchRepository(db, env.STORAGE);
  const recurringBillingBatch = new FacturacionMensualBatch({
    batchRepo: batchRepository,
    eventBus,
    recurringQuery: batchRepository,
    billingConfig: billingConfigRepository,
    series: seriesRepository,
    exchangeRates: exchangeRateRepository,
    periodGuard,
    facturacionFacade,
    comunicacionesFacade,
  });
  const paymentRemindersBatch = new RecordatoriosPagoBatch({
    batchRepo: batchRepository,
    eventBus,
    reminderQuery: batchRepository,
    comunicacionesFacade,
  });
  const dailyMaintenanceBatch = new MantenimientoDiarioBatch({
    batchRepo: batchRepository,
    eventBus,
    maintenanceQuery: batchRepository,
    facturacionFacade,
    alertRulesEvaluator: operativaDiariaFacade,
    tempReportCleaner: tempReportCleanupService,
    backupRunner: backupBatch,
  });
  const batchOrchestrationFacade = new BatchOrchestrationFacade({
    batchRepo: batchRepository,
    healthQuery: batchRepository,
    recurringBillingBatch,
    paymentRemindersBatch,
    dailyMaintenanceBatch,
    latestBackupQuery: governanceRepository,
  });

  const authorization = new AuthorizationServiceProxy({
    users: new UserManagementService({ users, hasher: webCryptoSecurity, eventBus }),
    audit: new AuditQueryService(auditRepository),
    accessControl,
    eventBus,
    targetRoles: users,
    clients: clientManagementService,
    contacts: contactManagementService,
    tags: new TagManagementService({ tags: tagRepository, eventBus }),
    delegations: new DelegationManagementService({ delegations: delegationRepository, clients: clientRepository, eventBus }),
    portfolioResolver: clientRepository,
    plans: new PlanManagementService({ plans: planRepository, eventBus }),
    subscriptions: new SubscriptionManagementService({
      subscriptions: subscriptionRepository,
      proposals: proposalRepository,
      plans: planRepository,
      clients: clientRepository,
      contacts: contactRepository,
      portfolio: clientRepository,
      directory: delegationRepository,
      accessControl,
      eventBus,
      strategies,
    }),
    proposals: priceProposalService,
    subscriptionScope: subscriptionRepository,
    catalog: new CatalogManagementService({
      config: billingConfigRepository,
      concepts: conceptRepository,
      categories: categoryRepository,
      costCenters: costCenterRepository,
      exchangeRates: exchangeRateRepository,
      series: seriesRepository,
      clients: clientRepository,
      eventBus,
    }),
    billing: facturacionFacade,
    billingScope: invoiceRepository,
    billingConfig: billingConfigRepository,
    documentStorage: secureDocumentProxy,
    communications: comunicacionesFacade,
    communicationsScope: deliveryRepository,
    batch: batchOrchestrationFacade,
    payments: conciliacionFacade,
    paymentsScope: paymentRepository,
    operations: operativaDiariaFacade,
    operationsScope: operationsRepository,
    reporting: reportingFacade,
    governance: gobiernoFacade,
  });

  return { db, authService, authorization, outbox };
}

/**
 * Composición específica para el handler `scheduled()` de Cloudflare Cron (`0 2 * * *`).
 * Nunca se expone a rutas HTTP (las rutas HTTP pasan obligatoriamente por `AuthorizationServiceProxy`).
 */
export function createCronBatchRunner(env: Env): Pick<BatchOrchestrationFacade, 'runDailyCronCycle'> {
  const db = createDb(env.DB);
  const auditRepository = new AuditRepository(db);
  const eventBus = new DomainEventBus();
  eventBus.subscribe(new AuditoriaObserver(auditRepository));

  const accessControl = new AccessControlService();
  const clientRepository = new ClientRepository(db);
  const contactRepository = new ContactRepository(db);
  const billingConfigRepository = new BillingConfigRepository(db);
  const conceptRepository = new CatalogRepository(db);
  const categoryRepository = new BillingCategoryRepository(db);
  const costCenterRepository = new CostCenterRepository(db);
  const exchangeRateRepository = new ExchangeRateRepository(db);
  const seriesRepository = new SeriesRepository(db);
  const invoiceRepository = new InvoiceRepository(db);
  const documentRepository = new DocumentRepository(db);
  const creditNoteRepository = new CreditNoteRepository(db);
  const idempotencyRepository = new IdempotencyRepository(db);
  const r2Storage = new R2DocumentStorageService(env.STORAGE, documentRepository);
  const secureDocumentProxy = new SecureDocumentProxy({
    realStorage: r2Storage,
    documents: documentRepository,
    accessControl,
    portfolioResolver: clientRepository,
    eventBus,
  });
  const calendarRepository = new CalendarRepository(db);
  const templateRepository = new TemplateRepository(db);
  const deliveryRepository = new DeliveryRepository(db);
  const notifierRegistry = new NotifierFactoryRegistry([
    new EmailNotifierFactory(new SimulatedEmailAdapter()),
    new WhatsAppNotifierFactory(new SimulatedWhatsAppAdapter()),
  ]);
  eventBus.subscribe(new EntregaEstadoObserver(deliveryRepository, invoiceRepository));
  const cronPaymentRepository = new PaymentRepository(db);
  eventBus.subscribe(new IncidenciaAutomaticaObserver(cronPaymentRepository));
  const cronOperationsRepository = new OperationsRepository(db);
  const cronNotificacionInternaObserver = new NotificacionInternaObserver(cronOperationsRepository);
  eventBus.subscribe(cronNotificacionInternaObserver);
  eventBus.subscribe(new SolicitudAprobacionSyncObserver(cronOperationsRepository, cronNotificacionInternaObserver));

  const comunicacionesFacade = new ComunicacionesFacade({
    calendars: calendarRepository,
    templates: templateRepository,
    deliveries: deliveryRepository,
    invoices: invoiceRepository,
    clients: clientRepository,
    billingConfig: billingConfigRepository,
    documents: documentRepository,
    idempotency: idempotencyRepository,
    notifierRegistry,
    eventBus,
    legalPdf: {
      ensureInvoiceLegalPdf: (actor, facturaId, ctx) => facturacionFacade.ensureInvoiceLegalPdf(actor, facturaId, ctx),
    },
  });
  const periodGuard = new D1AccountingPeriodGuard(db);
  const facturacionFacade = new FacturacionFacade({
    config: billingConfigRepository,
    invoices: invoiceRepository,
    quotes: new QuoteRepository(db),
    concepts: conceptRepository,
    categories: categoryRepository,
    costCenters: costCenterRepository,
    exchangeRates: exchangeRateRepository,
    series: seriesRepository,
    idempotency: idempotencyRepository,
    clients: clientRepository,
    contacts: contactRepository,
    portfolio: clientRepository,
    periodGuard,
    accessControl,
    eventBus,
    documents: documentRepository,
    documentStorage: secureDocumentProxy,
    creditNotes: creditNoteRepository,
    communications: comunicacionesFacade,
  });

  const cronProposalService = new PriceProposalService({
    proposals: new ProposalRepository(db),
    subscriptions: new SubscriptionRepository(db),
    plans: new PlanRepository(db),
    eventBus,
    strategies: new ProrrateoStrategyRegistry(),
  });
  const cronConciliacionFacade = new ConciliacionFacade({
    payments: cronPaymentRepository,
    invoices: invoiceRepository,
    clients: clientRepository,
    deliveries: deliveryRepository,
    idempotency: idempotencyRepository,
    periodGuard,
    eventBus,
  });
  const cronOperativaFacade = new OperativaDiariaFacade({
    operations: cronOperationsRepository,
    billingConfig: billingConfigRepository,
    exchangeRates: exchangeRateRepository,
    idempotency: idempotencyRepository,
    deliveries: deliveryRepository,
    facturacion: facturacionFacade,
    proposals: cronProposalService,
    conciliacion: cronConciliacionFacade,
    comunicaciones: comunicacionesFacade,
    eventBus,
  });

  const cronTempReportCleaner = new TempReportCleanupService({
    reportingRepo: new ReportingRepository(db),
    storage: new R2TempReportStorage(env.STORAGE),
    eventBus,
  });
  const cronGovernanceRepo = new GovernanceRepository(db);
  const cronBackupBatch = new CopiaSeguridadBatch({
    governanceRepo: cronGovernanceRepo,
    storage: new R2GovernanceStorage(env.STORAGE),
    eventBus,
  });

  const batchRepository = new BatchRepository(db, env.STORAGE);
  return new BatchOrchestrationFacade({
    batchRepo: batchRepository,
    healthQuery: batchRepository,
    recurringBillingBatch: new FacturacionMensualBatch({
      batchRepo: batchRepository,
      eventBus,
      recurringQuery: batchRepository,
      billingConfig: billingConfigRepository,
      series: seriesRepository,
      exchangeRates: exchangeRateRepository,
      periodGuard,
      facturacionFacade,
      comunicacionesFacade,
    }),
    paymentRemindersBatch: new RecordatoriosPagoBatch({
      batchRepo: batchRepository,
      eventBus,
      reminderQuery: batchRepository,
      comunicacionesFacade,
    }),
    dailyMaintenanceBatch: new MantenimientoDiarioBatch({
      batchRepo: batchRepository,
      eventBus,
      maintenanceQuery: batchRepository,
      facturacionFacade,
      alertRulesEvaluator: cronOperativaFacade,
      tempReportCleaner: cronTempReportCleaner,
      backupRunner: cronBackupBatch,
    }),
    latestBackupQuery: cronGovernanceRepo,
  });
}

/**
 * Composición específica para la API REST Externa (`/api/v1/external/*`, FR-55, FR-90).
 * Siempre protegida por el middleware `externalApiAuth` (clave API hasheada + scopes + apiExternaHabilitada).
 */
export function createExternalApiContainer(env: Env): {
  governanceRepo: GovernanceRepository;
  gobierno: GobiernoFacade;
} {
  const db = createDb(env.DB);
  const auditRepository = new AuditRepository(db);
  const eventBus = new DomainEventBus();
  eventBus.subscribe(new AuditoriaObserver(auditRepository));

  const accessControl = new AccessControlService();
  const clientRepository = new ClientRepository(db);
  const contactRepository = new ContactRepository(db);
  const tagRepository = new TagRepository(db);
  const delegationRepository = new DelegationRepository(db);
  const exchangeRateRepository = new ExchangeRateRepository(db);
  const invoiceRepository = new InvoiceRepository(db);
  const documentRepository = new DocumentRepository(db);
  const idempotencyRepository = new IdempotencyRepository(db);
  const deliveryRepository = new DeliveryRepository(db);
  const paymentRepository = new PaymentRepository(db);
  const operationsRepository = new OperationsRepository(db);
  const notificacionInternaObserver = new NotificacionInternaObserver(operationsRepository);
  eventBus.subscribe(new IncidenciaAutomaticaObserver(paymentRepository));
  eventBus.subscribe(notificacionInternaObserver);
  eventBus.subscribe(new SolicitudAprobacionSyncObserver(operationsRepository, notificacionInternaObserver));

  const periodGuard = new D1AccountingPeriodGuard(db);
  const conciliacionFacade = new ConciliacionFacade({
    payments: paymentRepository,
    invoices: invoiceRepository,
    clients: clientRepository,
    deliveries: deliveryRepository,
    idempotency: idempotencyRepository,
    periodGuard,
    eventBus,
  });

  const governanceRepo = new GovernanceRepository(db);
  const governanceStorage = new R2GovernanceStorage(env.STORAGE);
  const r2Storage = new R2DocumentStorageService(env.STORAGE, documentRepository);
  const backupBatch = new CopiaSeguridadBatch({
    governanceRepo,
    storage: governanceStorage,
    eventBus,
  });
  const clientManagementService = new ClientManagementService({
    clients: clientRepository,
    contacts: contactRepository,
    tags: tagRepository,
    portfolio: clientRepository,
    directory: delegationRepository,
    accessControl,
    eventBus,
  });
  const contactManagementService = new ContactManagementService({
    contacts: contactRepository,
    clients: clientRepository,
    portfolio: clientRepository,
    accessControl,
    eventBus,
  });

  const gobierno = new GobiernoFacade({
    governanceRepo,
    storage: governanceStorage,
    backupBatch,
    periodGuard,
    clients: clientRepository,
    contacts: contactRepository,
    clientService: clientManagementService,
    contactService: contactManagementService,
    invoices: invoiceRepository,
    exchangeRates: exchangeRateRepository,
    documentStorage: r2Storage,
    conciliacionFacade,
    idempotency: idempotencyRepository,
    eventBus,
  });

  return { governanceRepo, gobierno };
}
