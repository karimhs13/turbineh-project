import { Hono } from 'hono';
import { NotFoundError } from '../shared/errors';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { structuredLogger } from './middleware/structuredLogger';
import { auditRoutes } from './routes/audit';
import { alertsRoutes } from './routes/alerts';
import { approvalsRoutes } from './routes/approvals';
import { badDebtCasesRoutes } from './routes/bad-debt-cases';
import { batchRoutes } from './routes/batch';
import { billingRoutes, catalogRoutes } from './routes/billing-catalog';
import { authRoutes } from './routes/auth';
import { calendarRoutes } from './routes/calendar';
import { clientsRoutes } from './routes/clients';
import { commandsRoutes } from './routes/commands';
import { commentsRoutes } from './routes/comments';
import { communicationsRoutes } from './routes/communications';
import { contactsRoutes } from './routes/contacts';
import { creditNotesRoutes } from './routes/credit-notes';
import { dashboardRoutes } from './routes/dashboard';
import { delegationsRoutes } from './routes/delegations';
import { documentsRoutes } from './routes/documents';
import { externalRoutes } from './routes/external';
import { governanceRoutes } from './routes/governance';
import { healthRoutes } from './routes/health';
import { incidentsRoutes } from './routes/incidents';
import { invoicesRoutes } from './routes/invoices';
import { notificationsRoutes } from './routes/notifications';
import { objectivesRoutes } from './routes/objectives';
import { paymentIntegrationsRoutes } from './routes/payment-integrations';
import { paymentsRoutes } from './routes/payments';
import { plansRoutes } from './routes/plans';
import { priceProposalsRoutes } from './routes/price-proposals';
import { quotesRoutes } from './routes/quotes';
import { reportsRoutes } from './routes/reports';
import { searchRoutes } from './routes/search';
import { subscriptionsRoutes } from './routes/subscriptions';
import { systemRoutes } from './routes/system';
import { tagsRoutes } from './routes/tags';
import { templatesRoutes } from './routes/templates';
import { usersRoutes } from './routes/users';
import { workbenchRoutes } from './routes/workbench';
import type { AppEnv } from './types';

/** Composición de la API REST de InvoiceH (`/api/v1/*`). */
export function createApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use('*', structuredLogger);
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Robots-Tag', 'noindex, nofollow');
  });

  // Pública (SLICE-01): sin autenticación.
  app.route('/api/v1/health', healthRoutes);
  // Módulo 1 — Seguridad (SLICE-02).
  app.route('/api/v1/auth', authRoutes);
  app.route('/api/v1/users', usersRoutes);
  app.route('/api/v1/audit', auditRoutes);
  // Módulo 2 — Clientes, contactos, etiquetas y delegaciones de cartera (SLICE-03).
  app.route('/api/v1/clients', clientsRoutes);
  app.route('/api/v1/contacts', contactsRoutes);
  app.route('/api/v1/tags', tagsRoutes);
  app.route('/api/v1/delegations', delegationsRoutes);
  // Módulo 3 — Planes, tramos, suscripciones y propuestas de ajuste (SLICE-04).
  app.route('/api/v1/plans', plansRoutes);
  app.route('/api/v1/subscriptions', subscriptionsRoutes);
  app.route('/api/v1/price-proposals', priceProposalsRoutes);
  // Módulo 4 — Catálogo, configuración de facturación, presupuestos y facturas (SLICE-05).
  app.route('/api/v1/billing', billingRoutes);
  app.route('/api/v1/catalog', catalogRoutes);
  app.route('/api/v1/quotes', quotesRoutes);
  app.route('/api/v1/invoices', invoicesRoutes);
  // Módulo 4 Parte B + DocumentoAdjunto — PDFs privados, adjuntos y rectificativas (SLICE-06).
  app.route('/api/v1/documents', documentsRoutes);
  app.route('/api/v1/credit-notes', creditNotesRoutes);
  // Módulo 7 — Comunicaciones, Calendario Laboral y Plantillas (SLICE-07).
  app.route('/api/v1/calendar', calendarRoutes);
  app.route('/api/v1/templates', templatesRoutes);
  app.route('/api/v1/communications', communicationsRoutes);
  // Módulo 7 — Automatización Batch Idempotente y Panel de Salud Operativo (SLICE-08).
  app.route('/api/v1/batch', batchRoutes);
  app.route('/api/v1/system', systemRoutes);
  // Módulo 5 — Pagos, Conciliación, Discrepancias, Incidencias e Incobrables (SLICE-09).
  app.route('/api/v1/integrations/payments', paymentIntegrationsRoutes);
  app.route('/api/v1/payments', paymentsRoutes);
  app.route('/api/v1/incidents', incidentsRoutes);
  app.route('/api/v1/bad-debt-cases', badDebtCasesRoutes);
  // Módulo 6 — Mesa de Trabajo Diaria, Aprobaciones, Comandos, Alertas, Notificaciones y Comentarios (SLICE-10).
  app.route('/api/v1/workbench', workbenchRoutes);
  app.route('/api/v1/approvals', approvalsRoutes);
  app.route('/api/v1/commands', commandsRoutes);
  app.route('/api/v1/alerts', alertsRoutes);
  app.route('/api/v1/notifications', notificationsRoutes);
  app.route('/api/v1/comments', commentsRoutes);
  // Módulo 6 (Parte Reporting) — Dashboard Financiero, Objetivos, Informes (CSV/PDF) y Búsqueda Global (SLICE-11).
  app.route('/api/v1/dashboard', dashboardRoutes);
  app.route('/api/v1/objectives', objectivesRoutes);
  app.route('/api/v1/reports', reportsRoutes);
  app.route('/api/v1/search', searchRoutes);
  // Módulo 7 y Módulo 2 — Gobierno, Periodos Contables, Gestoría, Importaciones, RGPD, Backups y API Externa (SLICE-12).
  app.route('/api/v1/governance', governanceRoutes);
  app.route('/api/v1/external', externalRoutes);

  // Fallback explícito: cualquier ruta no registrada bajo /api/* responde 404 JSON tipado.
  app.all('/api/*', () => {
    throw new NotFoundError('El endpoint solicitado no existe.');
  });

  app.notFound(notFoundHandler);
  app.onError(errorHandler);

  return app;
}

const app = createApp();

export default app;
