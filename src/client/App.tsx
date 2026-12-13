import { lazy, Suspense, type ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import { AuthProvider } from './auth/AuthContext';
import { ToastProvider } from './components/Toast';
import { TableSkeleton } from './components/ui';
import { RedirectIfAuthenticated, RequireAuth, RequirePermission } from './auth/guards';
import Layout from './components/Layout';
import AuditLogPage from './features/audit/AuditLogPage';
import ForgotPasswordPage from './features/auth/ForgotPasswordPage';
import LoginPage from './features/auth/LoginPage';
import ResetPasswordPage from './features/auth/ResetPasswordPage';
import HealthPage from './features/system/HealthPage';
import NotFoundPage from './features/system/NotFoundPage';
import UsersPage from './features/users/UsersPage';

// Módulo de Clientes (SLICE-03) cargado bajo demanda para mantener ligero el bundle inicial.
const ClientsPage = lazy(() => import('./features/clients/ClientsPage'));
const ClientFormPage = lazy(() => import('./features/clients/ClientFormPage'));
const ClientDetailPage = lazy(() => import('./features/clients/ClientDetailPage'));
const DelegationsPage = lazy(() => import('./features/clients/DelegationsPage'));
// Módulo de Suscripciones, planes y propuestas (SLICE-04).
const SubscriptionsPage = lazy(() => import('./features/subscriptions/SubscriptionsPage'));
const SubscriptionFormPage = lazy(() => import('./features/subscriptions/SubscriptionFormPage'));
const SubscriptionDetailPage = lazy(() => import('./features/subscriptions/SubscriptionDetailPage'));
const PlansPage = lazy(() => import('./features/subscriptions/PlansPage'));
const PriceProposalsPage = lazy(() => import('./features/subscriptions/PriceProposalsPage'));
// Módulo de Facturación: facturas puntuales, presupuestos y catálogo (SLICE-05).
const InvoicesPage = lazy(() => import('./features/billing/InvoicesPage'));
const InvoiceFormPage = lazy(() => import('./features/billing/InvoiceFormPage'));
const InvoiceDetailPage = lazy(() => import('./features/billing/InvoiceDetailPage'));
const QuotesPage = lazy(() => import('./features/billing/QuotesPage'));
const QuoteFormPage = lazy(() => import('./features/billing/QuoteFormPage'));
const QuoteDetailPage = lazy(() => import('./features/billing/QuoteDetailPage'));
const BillingCatalogPage = lazy(() => import('./features/billing/BillingCatalogPage'));
const CreditNotesPage = lazy(() => import('./features/billing/CreditNotesPage'));
// Módulo de Comunicaciones, Plantillas y Calendario Laboral (SLICE-07).
const CommunicationsPage = lazy(() => import('./features/communications/CommunicationsPage'));
const TemplatesPage = lazy(() => import('./features/communications/TemplatesPage'));
const CalendarPage = lazy(() => import('./features/communications/CalendarPage'));
// Módulo de Automatización Batch y Modo Demo (SLICE-08).
const AutomationPage = lazy(() => import('./features/automation/AutomationPage'));
const BatchTaskDetailPage = lazy(() => import('./features/automation/BatchTaskDetailPage'));
// Módulo de Cobros, Conciliación, Incidencias e Incobrables (SLICE-09).
const PaymentsPage = lazy(() => import('./features/payments/PaymentsPage'));
const PaymentEventDetailPage = lazy(() => import('./features/payments/PaymentEventDetailPage'));
// Módulo de Operativa Diaria, Aprobaciones, Notificaciones y Alertas (SLICE-10).
const DailyWorkbenchPage = lazy(() => import('./features/operations/DailyWorkbenchPage'));
// Módulo de Reporting: Dashboard Financiero, Informes (CSV/PDF) y Búsqueda Global (SLICE-11).
const DashboardPage = lazy(() => import('./features/reporting/DashboardPage'));
const ReportsPage = lazy(() => import('./features/reporting/ReportsPage'));
const GlobalSearchPage = lazy(() => import('./features/reporting/GlobalSearchPage'));
// Módulo de Gobierno, Cierre de Periodos, Gestoría, CSV/Migración, RGPD, Backups y API Externa (SLICE-12).
const GovernancePage = lazy(() => import('./features/governance/GovernancePage'));

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<TableSkeleton rows={6} />}>{children}</Suspense>;
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Routes>
          {/* Rutas públicas (sin barra lateral) */}
          <Route
            path="/login"
            element={
              <RedirectIfAuthenticated>
                <LoginPage />
              </RedirectIfAuthenticated>
            }
          />
          <Route
            path="/forgot-password"
            element={
              <RedirectIfAuthenticated>
                <ForgotPasswordPage />
              </RedirectIfAuthenticated>
            }
          />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          {/* Rutas protegidas */}
          <Route element={<RequireAuth />}>
            <Route element={<Layout />}>
              <Route index element={<HealthPage />} />
              <Route
                path="trabajo-diario"
                element={
                  <RequirePermission permission="workbench.read">
                    <Lazy><DailyWorkbenchPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="usuarios"
                element={
                  <RequirePermission permission="users.read">
                    <UsersPage />
                  </RequirePermission>
                }
              />
              <Route
                path="clientes"
                element={
                  <RequirePermission permission="clients.read">
                    <Lazy><ClientsPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="clientes/nuevo"
                element={
                  <RequirePermission permission="clients.create">
                    <Lazy><ClientFormPage key="create" mode="create" /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="clientes/delegaciones"
                element={
                  <RequirePermission permission="delegations.read_own">
                    <Lazy><DelegationsPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="clientes/:id"
                element={
                  <RequirePermission permission="clients.read">
                    <Lazy><ClientDetailPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="clientes/:id/editar"
                element={
                  <RequirePermission permission="clients.update">
                    <Lazy><ClientFormPage key="edit" mode="edit" /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="suscripciones"
                element={
                  <RequirePermission permission="subscriptions.read">
                    <Lazy><SubscriptionsPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="suscripciones/nueva"
                element={
                  <RequirePermission permission="subscriptions.create">
                    <Lazy><SubscriptionFormPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="suscripciones/planes"
                element={
                  <RequirePermission permission="plans.read">
                    <Lazy><PlansPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="suscripciones/propuestas"
                element={
                  <RequirePermission permission="subscriptions.read">
                    <Lazy><PriceProposalsPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="suscripciones/:id"
                element={
                  <RequirePermission permission="subscriptions.read">
                    <Lazy><SubscriptionDetailPage key="detail" /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="facturacion"
                element={
                  <RequirePermission permission="invoices.read">
                    <Lazy><InvoicesPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="facturacion/nueva"
                element={
                  <RequirePermission permission="invoices.create">
                    <Lazy><InvoiceFormPage key="create" mode="create" /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="facturacion/presupuestos"
                element={
                  <RequirePermission permission="quotes.read">
                    <Lazy><QuotesPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="facturacion/presupuestos/nuevo"
                element={
                  <RequirePermission permission="quotes.create">
                    <Lazy><QuoteFormPage key="create" mode="create" /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="facturacion/presupuestos/:id"
                element={
                  <RequirePermission permission="quotes.read">
                    <Lazy><QuoteDetailPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="facturacion/presupuestos/:id/editar"
                element={
                  <RequirePermission permission="quotes.update">
                    <Lazy><QuoteFormPage key="edit" mode="edit" /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="facturacion/rectificativas"
                element={
                  <RequirePermission permission="credit_notes.read">
                    <Lazy><CreditNotesPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="facturacion/catalogo"
                element={
                  <RequirePermission permission="catalog.read">
                    <Lazy><BillingCatalogPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="facturacion/:id"
                element={
                  <RequirePermission permission="invoices.read">
                    <Lazy><InvoiceDetailPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="facturacion/:id/editar"
                element={
                  <RequirePermission permission="invoices.update">
                    <Lazy><InvoiceFormPage key="edit" mode="edit" /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="comunicaciones"
                element={
                  <RequirePermission permission="communications.read">
                    <Lazy><CommunicationsPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="comunicaciones/plantillas"
                element={
                  <RequirePermission permission="templates.read">
                    <Lazy><TemplatesPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="comunicaciones/calendario"
                element={
                  <RequirePermission permission="calendar.read">
                    <Lazy><CalendarPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="automatizacion"
                element={
                  <RequirePermission permission="batch.read">
                    <Lazy><AutomationPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="automatizacion/:id"
                element={
                  <RequirePermission permission="batch.read">
                    <Lazy><BatchTaskDetailPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="cobros"
                element={
                  <RequirePermission permission="payments.read">
                    <Lazy><PaymentsPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="cobros/:id"
                element={
                  <RequirePermission permission="payments.read">
                    <Lazy><PaymentEventDetailPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="dashboard"
                element={
                  <RequirePermission permission="dashboard.read">
                    <Lazy><DashboardPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="informes"
                element={
                  <RequirePermission permission="reports.read">
                    <Lazy><ReportsPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="buscar"
                element={
                  <RequirePermission permission="search.global">
                    <Lazy><GlobalSearchPage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route
                path="auditoria"
                element={
                  <RequirePermission permission="audit.read">
                    <AuditLogPage />
                  </RequirePermission>
                }
              />
              <Route
                path="configuracion"
                element={
                  <RequirePermission permission="governance.config.read">
                    <Lazy><GovernancePage /></Lazy>
                  </RequirePermission>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </ToastProvider>
    </AuthProvider>
  );
}
