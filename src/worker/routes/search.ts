import { Hono } from 'hono';
import { GlobalSearchQuerySchema } from '../../shared/schemas/reporting';
import { createSecurityContainer } from '../composition';
import { requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Búsqueda global rápida multisectorial acotada por RBAC/cartera/delegaciones y `Q-09` (`FR-41`, `FR-69`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `ReportingFacade`.
 */
export const searchRoutes = new Hono<AppEnv>();

searchRoutes.get('/', authSession, async (c) => {
  const query = GlobalSearchQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.searchGlobal(requireAuth(c).actor, query, requestContext(c)), 200);
});
