import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import {
  GetBatchTaskQuerySchema,
  ListBatchTasksQuerySchema,
  PreviewBatchTaskRequestSchema,
  ResumeBatchTaskRequestSchema,
  RunBatchTaskRequestSchema,
} from '../../shared/schemas/batch';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Rutas de Automatización Batch y Modo Demo Universitaria (`/api/v1/batch/*`, SLICE-08).
 * Todas las operaciones requieren sesión activa (`authSession`) y pasan por `AuthorizationServiceProxy`.
 */
export const batchRoutes = new Hono<AppEnv>();

batchRoutes.get('/tasks', authSession, async (c) => {
  const query = ListBatchTasksQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listBatchTasks(requireAuth(c).actor, query, requestContext(c)), 200);
});

batchRoutes.get('/tasks/:id', authSession, async (c) => {
  const query = GetBatchTaskQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(
    await authorization.getBatchTask(requireAuth(c).actor, c.req.param('id'), query, requestContext(c)),
    200,
  );
});

batchRoutes.post('/preview', authSession, async (c) => {
  const input = PreviewBatchTaskRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.previewBatchTask(requireAuth(c).actor, input, requestContext(c)), 200);
});

batchRoutes.post('/run', authSession, async (c) => {
  // Valida formato si el cliente envía la cabecera opcional Idempotency-Key (la clave de negocio blinda la tarea).
  parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = RunBatchTaskRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.runBatchTask(requireAuth(c).actor, input, requestContext(c));
  if (result.body.alreadyCompleted) {
    c.header('Idempotency-Replayed', 'true');
  }
  return c.json(result.body, result.statusCode);
});

batchRoutes.post('/tasks/:id/resume', authSession, async (c) => {
  parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = ResumeBatchTaskRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const body = await authorization.resumeBatchTask(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json(body, 200);
});
