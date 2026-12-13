import { Hono } from 'hono';
import {
  listNotificationsQuerySchema,
  updateNotificationPreferencesSchema,
  updateNotificationStateSchema,
} from '../../shared/schemas/operations';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Bandeja de `NotificacionInterna` y `PreferenciaNotificacionUsuario` (`FR-27`, `FR-65`, `NFR-40`, `RB-25`, `Q-09`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `OperativaDiariaFacade`.
 */
export const notificationsRoutes = new Hono<AppEnv>();

notificationsRoutes.get('/', authSession, async (c) => {
  const query = listNotificationsQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listNotifications(requireAuth(c).actor, query, requestContext(c)), 200);
});

notificationsRoutes.get('/summary', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.getNotificationsSummary(requireAuth(c).actor, requestContext(c)), 200);
});

notificationsRoutes.get('/preferences', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.getNotificationPreferences(requireAuth(c).actor, requestContext(c)), 200);
});

notificationsRoutes.put('/preferences', authSession, async (c) => {
  const input = updateNotificationPreferencesSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.updateNotificationPreferences(requireAuth(c).actor, input, requestContext(c)), 200);
});

notificationsRoutes.patch('/:id/state', authSession, async (c) => {
  const input = updateNotificationStateSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const notification = await authorization.updateNotificationState(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json({ notification }, 200);
});
