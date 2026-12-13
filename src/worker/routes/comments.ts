import { Hono } from 'hono';
import { createCommentSchema, listCommentsQuerySchema, updateCommentSchema } from '../../shared/schemas/operations';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Comentarios Internos operativos y restringidos con `@menciones` (`FR-39`, `FR-84`, `RB-32`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `OperativaDiariaFacade`.
 */
export const commentsRoutes = new Hono<AppEnv>();

commentsRoutes.get('/', authSession, async (c) => {
  const query = listCommentsQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listComments(requireAuth(c).actor, query, requestContext(c)), 200);
});

commentsRoutes.post('/', authSession, async (c) => {
  const input = createCommentSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const comment = await authorization.createComment(requireAuth(c).actor, input, requestContext(c));
  return c.json({ comment }, 201);
});

commentsRoutes.patch('/:id', authSession, async (c) => {
  const input = updateCommentSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const comment = await authorization.updateComment(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json({ comment }, 200);
});
