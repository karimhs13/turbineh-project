import { Hono } from 'hono';
import {
  AssignClientRequestSchema,
  ChangeClientStateRequestSchema,
  ClientsListQuerySchema,
  CreateClientRequestSchema,
  DuplicatesQuerySchema,
  MergeClientsRequestSchema,
  SetFavoriteRequestSchema,
  UpdateClientRequestSchema,
} from '../../shared/schemas/clients';
import { createSecurityContainer } from '../composition';
import { readJsonBody, readMultipartFile, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';
import { clientContactsRoutes } from './contacts';
import { clientCostCentersRoutes } from './cost-centers';

/**
 * Clientes (FR-02, FR-04, FR-31, FR-56). Ninguna ruta accede a repositorios ni servicios reales:
 * todas invocan `AuthorizationServiceProxy` (rol + cartera + delegaciones vigentes, NFR-45).
 */
export const clientsRoutes = new Hono<AppEnv>();

clientsRoutes.get('/', authSession, async (c) => {
  const query = ClientsListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listClients(requireAuth(c).actor, query, requestContext(c)), 200);
});

// Rutas estáticas antes de `/:id`.
clientsRoutes.get('/duplicates', authSession, async (c) => {
  const query = DuplicatesQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  const matches = await authorization.findClientDuplicates(requireAuth(c).actor, query, requestContext(c));
  return c.json({ duplicateDetected: matches.length > 0, matches }, 200);
});

clientsRoutes.post('/merge', authSession, async (c) => {
  const input = MergeClientsRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.mergeClients(requireAuth(c).actor, input, requestContext(c));
  return c.json({ result }, 200);
});

clientsRoutes.post('/', authSession, async (c) => {
  const input = CreateClientRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const client = await authorization.createClient(requireAuth(c).actor, input, requestContext(c));
  return c.json({ client }, 201);
});

clientsRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const client = await authorization.getClient(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ client }, 200);
});

clientsRoutes.patch('/:id', authSession, async (c) => {
  const input = UpdateClientRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const client = await authorization.updateClient(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ client }, 200);
});

clientsRoutes.post('/:id/state', authSession, async (c) => {
  const input = ChangeClientStateRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const client = await authorization.changeClientState(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ client }, 200);
});

clientsRoutes.put('/:id/assignment', authSession, async (c) => {
  const input = AssignClientRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const client = await authorization.assignClient(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ client }, 200);
});

clientsRoutes.put('/:id/favorite', authSession, async (c) => {
  const input = SetFavoriteRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.setClientFavorite(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)), 200);
});

clientsRoutes.post('/:id/tags/:tagId', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(
    await authorization.assignClientTag(requireAuth(c).actor, c.req.param('id'), c.req.param('tagId'), requestContext(c)),
    200,
  );
});

clientsRoutes.delete('/:id/tags/:tagId', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(
    await authorization.removeClientTag(requireAuth(c).actor, c.req.param('id'), c.req.param('tagId'), requestContext(c)),
    200,
  );
});

// Adjuntos de clientes (SLICE-06, FR-85).
clientsRoutes.get('/:id/attachments', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const attachments = await authorization.listClientAttachments(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ attachments }, 200);
});

clientsRoutes.post('/:id/attachments', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const attachment = await authorization.uploadClientAttachment(requireAuth(c).actor, c.req.param('id'), () => readMultipartFile(c), requestContext(c));
  return c.json({ attachment }, 201);
});

clientsRoutes.route('/:clientId/contacts', clientContactsRoutes);
// Centros de coste por cliente (SLICE-05, FR-23).
clientsRoutes.route('/:clientId/cost-centers', clientCostCentersRoutes);
