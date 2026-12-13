import { Hono } from 'hono';
import {
  CreateTemplateSchema,
  ListTemplatesQuerySchema,
  PreviewTemplateSchema,
  RestoreTemplateVersionSchema,
  TestSendTemplateSchema,
  UpdateTemplateSchema,
} from '../../shared/schemas/templates';
import { createSecurityContainer } from '../composition';
import { readJsonBody, readOptionalJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Plantillas de notificación, historial de versiones, previsualización y envío de pruebas (FR-79, FR-80).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `ComunicacionesFacade`.
 */
export const templatesRoutes = new Hono<AppEnv>();

templatesRoutes.get('/', authSession, async (c) => {
  const query = ListTemplatesQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listTemplates(requireAuth(c).actor, query, requestContext(c)), 200);
});

templatesRoutes.post('/', authSession, async (c) => {
  const input = CreateTemplateSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const template = await authorization.createTemplate(requireAuth(c).actor, input, requestContext(c));
  return c.json({ template }, 201);
});

templatesRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const template = await authorization.getTemplate(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ template }, 200);
});

templatesRoutes.patch('/:id', authSession, async (c) => {
  const input = UpdateTemplateSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const template = await authorization.updateTemplate(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ template }, 200);
});

templatesRoutes.post('/:id/restore-version', authSession, async (c) => {
  const input = RestoreTemplateVersionSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const template = await authorization.restoreTemplateVersion(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json({ template }, 200);
});

templatesRoutes.post('/:id/preview', authSession, async (c) => {
  const input = PreviewTemplateSchema.parse(await readOptionalJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const preview = await authorization.previewTemplate(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ preview }, 200);
});

templatesRoutes.post('/:id/test-send', authSession, async (c) => {
  const input = TestSendTemplateSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const delivery = await authorization.testSendTemplate(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ delivery }, 201);
});
