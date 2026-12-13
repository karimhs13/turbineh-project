import { Hono } from 'hono';
import { dailyWorkbenchQuerySchema } from '../../shared/schemas/operations';
import { createSecurityContainer } from '../composition';
import { requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Mesa de Trabajo Diaria (`FR-66`, `NFR-41`, `Q-09`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `OperativaDiariaFacade`.
 */
export const workbenchRoutes = new Hono<AppEnv>();

workbenchRoutes.get('/daily', authSession, async (c) => {
  const query = dailyWorkbenchQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.getDailyWorkbench(requireAuth(c).actor, query, requestContext(c)), 200);
});
