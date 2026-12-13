import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import {
  approveBadDebtCaseSchema,
  createBadDebtCaseSchema,
  listBadDebtCasesQuerySchema,
  rejectBadDebtCaseSchema,
} from '../../shared/schemas/payments';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Expedientes de deuda incobrable (`FR-62`, `RB-07`, `RB-22`, `Q-07`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `ConciliacionFacade`.
 */
export const badDebtCasesRoutes = new Hono<AppEnv>();

badDebtCasesRoutes.get('/', authSession, async (c) => {
  const query = listBadDebtCasesQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listBadDebtCases(requireAuth(c).actor, query, requestContext(c)), 200);
});

badDebtCasesRoutes.post('/', authSession, async (c) => {
  const input = createBadDebtCaseSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const badDebtCase = await authorization.createBadDebtCase(requireAuth(c).actor, input, requestContext(c));
  return c.json({ badDebtCase }, 201);
});

badDebtCasesRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const badDebtCase = await authorization.getBadDebtCase(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ badDebtCase }, 200);
});

badDebtCasesRoutes.post('/:id/approve', authSession, async (c) => {
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = approveBadDebtCaseSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.approveBadDebtCase(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
    idempotencyKey,
  );
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json({ badDebtCase: result.body }, 200);
});

badDebtCasesRoutes.post('/:id/reject', authSession, async (c) => {
  const input = rejectBadDebtCaseSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const badDebtCase = await authorization.rejectBadDebtCase(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json({ badDebtCase }, 200);
});
