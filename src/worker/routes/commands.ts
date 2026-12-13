import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import { pauseRemindersCommandSchema, undoCommandSchema } from '../../shared/schemas/operations';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Comandos administrativos reversibles e historial de ejecución (`FR-42`, patrón `Command`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `OperativaDiariaFacade`.
 */
export const commandsRoutes = new Hono<AppEnv>();

commandsRoutes.get('/recent', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listRecentCommands(requireAuth(c).actor, requestContext(c)), 200);
});

commandsRoutes.post('/pause-reminders', authSession, async (c) => {
  const input = pauseRemindersCommandSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.executePauseRemindersCommand(requireAuth(c).actor, input, requestContext(c));
  return c.json(result, 200);
});

commandsRoutes.post('/:id/undo', authSession, async (c) => {
  const input = undoCommandSchema.parse(await readJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.undoCommand(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
    idempotencyKey,
  );
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, 200);
});
