import { Hono } from 'hono';
import {
  CreatePlanRequestSchema,
  CreateTierInputSchema,
  DeactivateTierRequestSchema,
  DeprecatePlanRequestSchema,
  PlansListQuerySchema,
  UpdatePlanRequestSchema,
  UpdateTierRequestSchema,
} from '../../shared/schemas/plans';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Planes tarifarios y tramos anuales (FR-47, NFR-33, RB-30). Lectura para todo rol autenticado
 * (`plans.read`); escritura exclusiva de `SUPERADMINISTRADOR` (`plans.manage`) vía `AuthorizationServiceProxy`.
 */
export const plansRoutes = new Hono<AppEnv>();

plansRoutes.get('/', authSession, async (c) => {
  const query = PlansListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ items: await authorization.listPlans(requireAuth(c).actor, query, requestContext(c)) }, 200);
});

plansRoutes.post('/', authSession, async (c) => {
  const input = CreatePlanRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ plan: await authorization.createPlan(requireAuth(c).actor, input, requestContext(c)) }, 201);
});

plansRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ plan: await authorization.getPlan(requireAuth(c).actor, c.req.param('id'), requestContext(c)) }, 200);
});

plansRoutes.patch('/:id', authSession, async (c) => {
  const input = UpdatePlanRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ plan: await authorization.updatePlan(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

plansRoutes.post('/:id/deprecate', authSession, async (c) => {
  const input = DeprecatePlanRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ plan: await authorization.deprecatePlan(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

plansRoutes.post('/:id/tiers', authSession, async (c) => {
  const input = CreateTierInputSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ tier: await authorization.addPlanTier(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 201);
});

plansRoutes.patch('/:id/tiers/:tierId', authSession, async (c) => {
  const input = UpdateTierRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const tier = await authorization.updatePlanTier(requireAuth(c).actor, c.req.param('id'), c.req.param('tierId'), input, requestContext(c));
  return c.json({ tier }, 200);
});

plansRoutes.post('/:id/tiers/:tierId/deactivate', authSession, async (c) => {
  const input = DeactivateTierRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const tier = await authorization.deactivatePlanTier(requireAuth(c).actor, c.req.param('id'), c.req.param('tierId'), input, requestContext(c));
  return c.json({ tier }, 200);
});
