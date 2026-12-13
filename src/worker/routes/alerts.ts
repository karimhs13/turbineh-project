import { Hono } from 'hono';
import {
  createAlertRuleSchema,
  evaluateAlertsSchema,
  previewAlertRuleSchema,
  updateAlertRuleSchema,
} from '../../shared/schemas/operations';
import { createSecurityContainer } from '../composition';
import { readJsonBody, readOptionalJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Motor determinista de `ReglaAlertaCorporativa` (`FR-26`, `FR-79`, `NFR-19`, `A-13`, patrón `Strategy`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `OperativaDiariaFacade`.
 */
export const alertsRoutes = new Hono<AppEnv>();

alertsRoutes.get('/rules', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listAlertRules(requireAuth(c).actor, requestContext(c)), 200);
});

alertsRoutes.post('/rules', authSession, async (c) => {
  const input = createAlertRuleSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const rule = await authorization.createAlertRule(requireAuth(c).actor, input, requestContext(c));
  return c.json({ rule }, 201);
});

alertsRoutes.post('/rules/preview', authSession, async (c) => {
  const input = previewAlertRuleSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.previewAlertRule(requireAuth(c).actor, input, requestContext(c)), 200);
});

alertsRoutes.patch('/rules/:id', authSession, async (c) => {
  const input = updateAlertRuleSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const rule = await authorization.updateAlertRule(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json({ rule }, 200);
});

alertsRoutes.post('/evaluate', authSession, async (c) => {
  const input = evaluateAlertsSchema.parse(await readOptionalJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.evaluateAlertRules(requireAuth(c).actor, input, requestContext(c)), 200);
});
