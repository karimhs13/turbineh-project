import { Hono } from 'hono';
import { CreateCostCenterRequestSchema, StatusVersionRequestSchema, UpdateCostCenterRequestSchema } from '../../shared/schemas/billing-catalog';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Centros de coste del cliente (`/api/v1/clients/:clientId/cost-centers/*`, FR-23): lectura con `clients.read`
 * y gestión con `clients.update`, siempre acotadas a cartera + delegaciones vigentes por `AuthorizationServiceProxy`.
 */
export const clientCostCentersRoutes = new Hono<AppEnv>();

function clientIdOf(param: string | undefined): string {
  return param ?? '';
}

clientCostCentersRoutes.get('/', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ items: await authorization.listCostCenters(requireAuth(c).actor, clientIdOf(c.req.param('clientId')), requestContext(c)) }, 200);
});

clientCostCentersRoutes.post('/', authSession, async (c) => {
  const input = CreateCostCenterRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const costCenter = await authorization.createCostCenter(requireAuth(c).actor, clientIdOf(c.req.param('clientId')), input, requestContext(c));
  return c.json({ costCenter }, 201);
});

clientCostCentersRoutes.patch('/:costCenterId', authSession, async (c) => {
  const input = UpdateCostCenterRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const costCenter = await authorization.updateCostCenter(
    requireAuth(c).actor,
    clientIdOf(c.req.param('clientId')),
    c.req.param('costCenterId'),
    input,
    requestContext(c),
  );
  return c.json({ costCenter }, 200);
});

clientCostCentersRoutes.post('/:costCenterId/deactivate', authSession, async (c) => {
  const input = StatusVersionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const costCenter = await authorization.deactivateCostCenter(
    requireAuth(c).actor,
    clientIdOf(c.req.param('clientId')),
    c.req.param('costCenterId'),
    input,
    requestContext(c),
  );
  return c.json({ costCenter }, 200);
});

clientCostCentersRoutes.post('/:costCenterId/reactivate', authSession, async (c) => {
  const input = StatusVersionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const costCenter = await authorization.reactivateCostCenter(
    requireAuth(c).actor,
    clientIdOf(c.req.param('clientId')),
    c.req.param('costCenterId'),
    input,
    requestContext(c),
  );
  return c.json({ costCenter }, 200);
});
