import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import { ListDeliveriesQuerySchema, RetryDeliverySchema } from '../../shared/schemas/communications';
import { createSecurityContainer } from '../composition';
import { readOptionalJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Observabilidad de comunicaciones, detalle de intentos y reintentos sin duplicación contable (FR-38, FR-59, NFR-38).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `ComunicacionesFacade`.
 */
export const communicationsRoutes = new Hono<AppEnv>();

communicationsRoutes.get('/', authSession, async (c) => {
  const query = ListDeliveriesQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listDeliveries(requireAuth(c).actor, query, requestContext(c)), 200);
});

communicationsRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const delivery = await authorization.getDelivery(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ delivery }, 200);
});

communicationsRoutes.post('/:id/retry', authSession, async (c) => {
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = RetryDeliverySchema.parse(await readOptionalJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.retryDelivery(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
    idempotencyKey,
  );
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, 200);
});
