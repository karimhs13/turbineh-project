import { Hono } from 'hono';
import { CreateDelegationRequestSchema, DelegationsListQuerySchema, RevokeDelegationRequestSchema } from '../../shared/schemas/delegations';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/** Delegaciones temporales de cartera (FR-73, RB-29) vía `AuthorizationServiceProxy`. */
export const delegationsRoutes = new Hono<AppEnv>();

delegationsRoutes.get('/', authSession, async (c) => {
  const query = DelegationsListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listDelegations(requireAuth(c).actor, query, requestContext(c)), 200);
});

delegationsRoutes.get('/candidates', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ items: await authorization.listDelegationCandidates(requireAuth(c).actor, requestContext(c)) }, 200);
});

delegationsRoutes.post('/', authSession, async (c) => {
  const input = CreateDelegationRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const delegation = await authorization.createDelegation(requireAuth(c).actor, input, requestContext(c));
  return c.json({ delegation }, 201);
});

delegationsRoutes.post('/:id/revoke', authSession, async (c) => {
  const input = RevokeDelegationRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const delegation = await authorization.revokeDelegation(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ delegation }, 200);
});
