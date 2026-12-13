import { Hono } from 'hono';
import { createSecurityContainer } from '../composition';
import { requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Rutas de observabilidad operativa del sistema (`/api/v1/system/*`, FR-91, NFR-29).
 * Requieren sesión activa y permiso `system.health.detailed` (ADMINISTRADOR+).
 */
export const systemRoutes = new Hono<AppEnv>();

systemRoutes.get('/health-panel', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.getSystemHealthPanel(requireAuth(c).actor, requestContext(c)), 200);
});
