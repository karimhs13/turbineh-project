import { Hono } from 'hono';
import { DashboardDrilldownQuerySchema, DashboardQuerySchema } from '../../shared/schemas/reporting';
import { createSecurityContainer } from '../composition';
import { requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Dashboard Financiero consolidado en moneda base y navegación drill-down (`FR-13`, `FR-30`, `FR-67`, `FR-88`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `ReportingFacade`.
 */
export const dashboardRoutes = new Hono<AppEnv>();

dashboardRoutes.get('/', authSession, async (c) => {
  const query = DashboardQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.getDashboard(requireAuth(c).actor, query, requestContext(c)), 200);
});

dashboardRoutes.get('/drilldown', authSession, async (c) => {
  const query = DashboardDrilldownQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.getDashboardDrilldown(requireAuth(c).actor, query, requestContext(c)), 200);
});
