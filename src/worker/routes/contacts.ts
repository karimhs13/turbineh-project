import { Hono } from 'hono';
import {
  ContactsListQuerySchema,
  ContactStatusChangeRequestSchema,
  CreateContactRequestSchema,
  LinkClientContactRequestSchema,
  UpdateClientContactRequestSchema,
  UpdateContactRequestSchema,
} from '../../shared/schemas/contacts';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * `PersonaContacto` reutilizable (FR-45, A-10). Todas las operaciones pasan por `AuthorizationServiceProxy`;
 * `authSession` se aplica por ruta para que los métodos no soportados respondan `404`.
 */
export const contactsRoutes = new Hono<AppEnv>();

contactsRoutes.get('/', authSession, async (c) => {
  const query = ContactsListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listContacts(requireAuth(c).actor, query, requestContext(c)), 200);
});

contactsRoutes.post('/', authSession, async (c) => {
  const input = CreateContactRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const contact = await authorization.createContact(requireAuth(c).actor, input, requestContext(c));
  return c.json({ contact }, 201);
});

contactsRoutes.patch('/:contactId', authSession, async (c) => {
  const input = UpdateContactRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const contact = await authorization.updateContact(requireAuth(c).actor, c.req.param('contactId'), input, requestContext(c));
  return c.json({ contact }, 200);
});

contactsRoutes.post('/:contactId/deactivate', authSession, async (c) => {
  const input = ContactStatusChangeRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const contact = await authorization.deactivateContact(requireAuth(c).actor, c.req.param('contactId'), input, requestContext(c));
  return c.json({ contact }, 200);
});

contactsRoutes.post('/:contactId/reactivate', authSession, async (c) => {
  const input = ContactStatusChangeRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const contact = await authorization.reactivateContact(requireAuth(c).actor, c.req.param('contactId'), input, requestContext(c));
  return c.json({ contact }, 200);
});

/** Vínculos N:M montados bajo `/api/v1/clients/:clientId/contacts`. */
export const clientContactsRoutes = new Hono<AppEnv>();

function clientIdParam(c: { req: { param: (name: 'clientId') => string | undefined } }): string {
  return c.req.param('clientId') ?? '';
}

clientContactsRoutes.post('/', authSession, async (c) => {
  const input = LinkClientContactRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const link = await authorization.linkClientContact(requireAuth(c).actor, clientIdParam(c), input, requestContext(c));
  return c.json({ link }, 201);
});

clientContactsRoutes.patch('/:linkId', authSession, async (c) => {
  const input = UpdateClientContactRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const link = await authorization.updateClientContact(requireAuth(c).actor, clientIdParam(c), c.req.param('linkId'), input, requestContext(c));
  return c.json({ link }, 200);
});

/** Desactivación lógica del vínculo (`activo = 0`): nunca hay borrado físico (A-10). */
clientContactsRoutes.delete('/:linkId', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const link = await authorization.deactivateClientContact(requireAuth(c).actor, clientIdParam(c), c.req.param('linkId'), requestContext(c));
  return c.json({ link }, 200);
});
