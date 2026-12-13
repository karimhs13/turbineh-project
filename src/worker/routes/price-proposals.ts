import { Hono } from 'hono';
import {
  ApprovePriceProposalRequestSchema,
  PriceProposalsListQuerySchema,
  RejectPriceProposalRequestSchema,
} from '../../shared/schemas/subscriptions';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Propuestas de ajuste de tarifa y revisión anual de tramos (FR-07, FR-48, FR-89, RB-07, RB-16, RB-33).
 * La creación vive en `POST /api/v1/subscriptions/:id/price-proposals`.
 */
export const priceProposalsRoutes = new Hono<AppEnv>();

priceProposalsRoutes.get('/', authSession, async (c) => {
  const query = PriceProposalsListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listPriceProposals(requireAuth(c).actor, query, requestContext(c)), 200);
});

priceProposalsRoutes.post('/:id/approve', authSession, async (c) => {
  const input = ApprovePriceProposalRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const proposal = await authorization.approvePriceProposal(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ proposal }, 200);
});

priceProposalsRoutes.post('/:id/reject', authSession, async (c) => {
  const input = RejectPriceProposalRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const proposal = await authorization.rejectPriceProposal(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ proposal }, 200);
});
