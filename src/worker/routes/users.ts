import { Hono } from 'hono';
import {
  CreateUserRequestSchema,
  UpdateUserRequestSchema,
  UserStatusChangeRequestSchema,
  UsersListQuerySchema,
} from '../../shared/schemas/users';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Gestión de usuarios internos (FR-03). Todas las operaciones pasan por `AuthorizationServiceProxy`.
 * `authSession` se aplica por ruta (no con `*`) para que métodos no soportados (`DELETE`, `PUT`)
 * caigan en el 404 del router en lugar de exigir sesión.
 */
export const usersRoutes = new Hono<AppEnv>();

usersRoutes.get('/', authSession, async (c) => {
  const query = UsersListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listUsers(requireAuth(c).actor, query, requestContext(c)), 200);
});

usersRoutes.post('/', authSession, async (c) => {
  const input = CreateUserRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const user = await authorization.createUser(requireAuth(c).actor, input, requestContext(c));
  return c.json({ user }, 201);
});

usersRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const user = await authorization.getUser(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ user }, 200);
});

usersRoutes.patch('/:id', authSession, async (c) => {
  const input = UpdateUserRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const user = await authorization.updateUser(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ user }, 200);
});

usersRoutes.post('/:id/deactivate', authSession, async (c) => {
  const input = UserStatusChangeRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const user = await authorization.deactivateUser(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ user }, 200);
});

usersRoutes.post('/:id/reactivate', authSession, async (c) => {
  const input = UserStatusChangeRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const user = await authorization.reactivateUser(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ user }, 200);
});
