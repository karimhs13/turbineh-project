import { Hono } from 'hono';
import { AuditListQuerySchema } from '../../shared/schemas/audit';
import { createSecurityContainer } from '../composition';
import { requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Consulta read-only del registro de auditoría (FR-75, RB-28). Solo existe `GET /`:
 * `PUT`/`PATCH`/`DELETE` no están registrados y el router responde 404.
 */
export const auditRoutes = new Hono<AppEnv>();

auditRoutes.get('/', authSession, async (c) => {
  const query = AuditListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listAudit(requireAuth(c).actor, query, requestContext(c)), 200);
});
