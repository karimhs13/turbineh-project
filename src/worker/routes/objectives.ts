import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import {
  CreateObjectiveRequestSchema,
  ListObjectivesQuerySchema,
  ToggleObjectiveRequestSchema,
  UpdateObjectiveRequestSchema,
} from '../../shared/schemas/reporting';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Gestión de `ObjetivoFinanciero` e historial inmutable de cambios (`FR-24`, `FR-25`, `NFR-18`, `A-03`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `ReportingFacade`.
 */
export const objectivesRoutes = new Hono<AppEnv>();

objectivesRoutes.get('/', authSession, async (c) => {
  const query = ListObjectivesQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listObjectives(requireAuth(c).actor, query, requestContext(c)), 200);
});

objectivesRoutes.post('/', authSession, async (c) => {
  const input = CreateObjectiveRequestSchema.parse(await readJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.createObjective(requireAuth(c).actor, input, idempotencyKey, requestContext(c));
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json({ objective: result.body }, result.statusCode === 200 ? 200 : 201);
});

objectivesRoutes.patch('/:id', authSession, async (c) => {
  const id = c.req.param('id');
  const input = UpdateObjectiveRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const objective = await authorization.updateObjective(requireAuth(c).actor, id, input, requestContext(c));
  return c.json({ objective }, 200);
});

objectivesRoutes.post('/:id/deactivate', authSession, async (c) => {
  const id = c.req.param('id');
  const input = ToggleObjectiveRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const objective = await authorization.deactivateObjective(requireAuth(c).actor, id, input, requestContext(c));
  return c.json({ objective }, 200);
});

objectivesRoutes.post('/:id/reactivate', authSession, async (c) => {
  const id = c.req.param('id');
  const input = ToggleObjectiveRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const objective = await authorization.reactivateObjective(requireAuth(c).actor, id, input, requestContext(c));
  return c.json({ objective }, 200);
});

objectivesRoutes.get('/:id/history', authSession, async (c) => {
  const id = c.req.param('id');
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listObjectiveHistory(requireAuth(c).actor, id, requestContext(c)), 200);
});
