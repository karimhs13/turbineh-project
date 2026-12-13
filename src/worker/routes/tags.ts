import { Hono } from 'hono';
import { CreateTagRequestSchema, UpdateTagRequestSchema } from '../../shared/schemas/tags';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/** Catálogo de etiquetas operativas (FR-82, RB-31) vía `AuthorizationServiceProxy`. */
export const tagsRoutes = new Hono<AppEnv>();

tagsRoutes.get('/', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ items: await authorization.listTags(requireAuth(c).actor, requestContext(c)) }, 200);
});

tagsRoutes.post('/', authSession, async (c) => {
  const input = CreateTagRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const tag = await authorization.createTag(requireAuth(c).actor, input, requestContext(c));
  return c.json({ tag }, 201);
});

tagsRoutes.patch('/:tagId', authSession, async (c) => {
  const input = UpdateTagRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const tag = await authorization.updateTag(requireAuth(c).actor, c.req.param('tagId'), input, requestContext(c));
  return c.json({ tag }, 200);
});

tagsRoutes.delete('/:tagId', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.deleteTag(requireAuth(c).actor, c.req.param('tagId'), requestContext(c)), 200);
});
