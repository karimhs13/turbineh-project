import { Hono } from 'hono';
import {
  createIncidentSchema,
  listIncidentsQuerySchema,
  resolveIncidentSchema,
  toggleIncidentRemindersPauseSchema,
  updateIncidentSchema,
} from '../../shared/schemas/payments';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Incidencias de facturación y pausa de recordatorios (`FR-61`, `FR-83`, `RB-02`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `ConciliacionFacade`.
 */
export const incidentsRoutes = new Hono<AppEnv>();

incidentsRoutes.get('/', authSession, async (c) => {
  const query = listIncidentsQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listIncidents(requireAuth(c).actor, query, requestContext(c)), 200);
});

incidentsRoutes.post('/', authSession, async (c) => {
  const input = createIncidentSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const incident = await authorization.createIncident(requireAuth(c).actor, input, requestContext(c));
  return c.json({ incident }, 201);
});

incidentsRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const incident = await authorization.getIncident(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ incident }, 200);
});

incidentsRoutes.patch('/:id', authSession, async (c) => {
  const input = updateIncidentSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const incident = await authorization.updateIncident(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json({ incident }, 200);
});

incidentsRoutes.post('/:id/reminders-pause', authSession, async (c) => {
  const input = toggleIncidentRemindersPauseSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const incident = await authorization.toggleIncidentRemindersPause(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json({ incident }, 200);
});

incidentsRoutes.post('/:id/resolve', authSession, async (c) => {
  const input = resolveIncidentSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const incident = await authorization.resolveIncident(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json({ incident }, 200);
});
