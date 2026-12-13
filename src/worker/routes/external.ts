import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import {
  assertExternalApiEnabled,
  requireExternalIdempotencyKey,
} from '../../application/facades/gobierno-facade';
import { ForbiddenError, UnauthorizedError } from '../../shared/errors';
import {
  ExternalCancellationRequestSchema,
  ExternalEventRequestSchema,
} from '../../shared/schemas/governance';
import { createExternalApiContainer } from '../composition';
import { readJsonBody, requestContext } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import { externalApiAuth, extractExternalApiKey } from '../middleware/externalApiAuth';
import type { AppEnv } from '../types';

/**
 * API REST Autenticada para Sistemas Externos (`/api/v1/external/*`, FR-55, FR-90, NFR-12).
 * Autenticada mediante `externalApiAuth` (`Authorization: Bearer` o `X-API-Key`).
 * Reutiliza estrictamente todas las reglas de negocio (`RB-06`, `RB-08`, `RB-18`, auditoría e idempotencia).
 */
export const externalRoutes = new Hono<AppEnv>();

// Especificación resumida: acepta cualquier clave activa o una sesión de ADMINISTRADOR+
externalRoutes.get('/spec', async (c) => {
  const hasApiKey = extractExternalApiKey(c.req.header('Authorization'), c.req.header('X-API-Key')) !== null;
  if (hasApiKey) {
    return externalApiAuth()(c, async () => {
      const { gobierno } = createExternalApiContainer(c.env);
      c.res = c.json(gobierno.getExternalSpec(), 200);
    });
  }
  // Fallback a sesión administrativa
  return authSession(c, async () => {
    const auth = c.get('auth');
    if (!auth) throw new UnauthorizedError();
    if (auth.actor.rol === 'LECTOR') {
      throw new ForbiddenError('Solo un Administrador o una clave API activa pueden consultar la especificación externa.');
    }
    const { governanceRepo, gobierno } = createExternalApiContainer(c.env);
    await assertExternalApiEnabled(governanceRepo);
    c.res = c.json(gobierno.getExternalSpec(), 200);
  });
});

// Consulta de deuda exacta al céntimo en moneda base (`debt:read`)
externalRoutes.get('/clients/:clientId/debt', externalApiAuth('debt:read'), async (c) => {
  const clientId = c.req.param('clientId');
  const { gobierno } = createExternalApiContainer(c.env);
  return c.json(await gobierno.getExternalClientDebt(clientId), 200);
});

// Solicitud de baja de cliente (`cancellations:write`, `Idempotency-Key` obligatorio)
externalRoutes.post('/clients/:clientId/cancellation-requests', externalApiAuth('cancellations:write'), async (c) => {
  const clientId = c.req.param('clientId');
  const idempotencyKey = requireExternalIdempotencyKey(parseIdempotencyKey(c.req.header('Idempotency-Key')));
  const input = ExternalCancellationRequestSchema.parse(await readJsonBody(c));
  const apiClient = c.get('apiClient');
  if (!apiClient) throw new UnauthorizedError();
  const { gobierno } = createExternalApiContainer(c.env);
  const res = await gobierno.requestExternalClientCancellation(apiClient, clientId, input, requestContext(c), idempotencyKey);
  if (res.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(res.body, res.statusCode === 200 ? 200 : 201);
});

// Ingesta de eventos externos (`events:write`, `Idempotency-Key` obligatorio)
externalRoutes.post('/events', externalApiAuth('events:write'), async (c) => {
  const idempotencyKey = requireExternalIdempotencyKey(parseIdempotencyKey(c.req.header('Idempotency-Key')));
  const input = ExternalEventRequestSchema.parse(await readJsonBody(c));
  const apiClient = c.get('apiClient');
  if (!apiClient) throw new UnauthorizedError();
  const { gobierno } = createExternalApiContainer(c.env);
  const res = await gobierno.processExternalEvent(apiClient, input, requestContext(c), idempotencyKey);
  if (res.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(res.body, res.statusCode === 200 ? 200 : 201);
});

