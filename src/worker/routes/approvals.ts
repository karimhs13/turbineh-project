import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import {
  approveApprovalSchema,
  createApprovalSchema,
  createDeputySchema,
  listApprovalsQuerySchema,
  reassignApprovalSchema,
  rejectApprovalSchema,
} from '../../shared/schemas/operations';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Bandeja unificada de `SolicitudAprobacion` y `SuplenteAprobacion` (`FR-33`, `FR-34`, `FR-42`, `RB-07`, `NFR-23`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `OperativaDiariaFacade`.
 */
export const approvalsRoutes = new Hono<AppEnv>();

approvalsRoutes.get('/', authSession, async (c) => {
  const query = listApprovalsQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listApprovals(requireAuth(c).actor, query, requestContext(c)), 200);
});

approvalsRoutes.post('/', authSession, async (c) => {
  const input = createApprovalSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const approval = await authorization.createApproval(requireAuth(c).actor, input, requestContext(c));
  return c.json({ approval }, 201);
});

// Rutas estáticas de suplentes antes de `/:id` para evitar colisión de parámetros.
approvalsRoutes.get('/deputies', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listApprovalDeputies(requireAuth(c).actor, requestContext(c)), 200);
});

approvalsRoutes.post('/deputies', authSession, async (c) => {
  const input = createDeputySchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const deputy = await authorization.createApprovalDeputy(requireAuth(c).actor, input, requestContext(c));
  return c.json({ deputy }, 201);
});

approvalsRoutes.post('/deputies/:id/revoke', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const deputy = await authorization.revokeApprovalDeputy(
    requireAuth(c).actor,
    c.req.param('id'),
    requestContext(c),
  );
  return c.json({ deputy }, 200);
});

approvalsRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const approval = await authorization.getApproval(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ approval }, 200);
});

approvalsRoutes.post('/:id/approve', authSession, async (c) => {
  const input = approveApprovalSchema.parse(await readJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.approveApproval(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
    idempotencyKey,
  );
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, 200);
});

approvalsRoutes.post('/:id/reject', authSession, async (c) => {
  const input = rejectApprovalSchema.parse(await readJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.rejectApproval(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
    idempotencyKey,
  );
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, 200);
});

approvalsRoutes.post('/:id/reassign', authSession, async (c) => {
  const input = reassignApprovalSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.reassignApproval(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json(result, 200);
});
