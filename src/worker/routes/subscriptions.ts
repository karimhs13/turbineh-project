import { Hono } from 'hono';
import {
  ActivateSubscriptionRequestSchema,
  CancelSubscriptionRequestSchema,
  CreatePriceProposalRequestSchema,
  CreateSubscriptionRequestSchema,
  EvaluateTierRequestSchema,
  FinalizeSubscriptionRequestSchema,
  PauseSubscriptionRequestSchema,
  ProrationPreviewRequestSchema,
  ResumeSubscriptionRequestSchema,
  SubscriptionsListQuerySchema,
  TierReviewsListQuerySchema,
  UpdateSubscriptionRequestSchema,
} from '../../shared/schemas/subscriptions';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Suscripciones, prorrateo y revisión anual de tramos (FR-05, FR-06, FR-12, FR-44, FR-48, FR-52..54).
 * Ninguna ruta accede a repositorios ni servicios reales: todas pasan por `AuthorizationServiceProxy`.
 */
export const subscriptionsRoutes = new Hono<AppEnv>();

// Rutas estáticas antes de `/:id`.
subscriptionsRoutes.post('/proration-preview', authSession, async (c) => {
  const input = ProrationPreviewRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ preview: await authorization.previewProration(requireAuth(c).actor, input, requestContext(c)) }, 200);
});

subscriptionsRoutes.get('/tier-reviews', authSession, async (c) => {
  const query = TierReviewsListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listTierReviews(requireAuth(c).actor, query, requestContext(c)), 200);
});

subscriptionsRoutes.get('/', authSession, async (c) => {
  const query = SubscriptionsListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listSubscriptions(requireAuth(c).actor, query, requestContext(c)), 200);
});

subscriptionsRoutes.post('/', authSession, async (c) => {
  const input = CreateSubscriptionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ subscription: await authorization.createSubscription(requireAuth(c).actor, input, requestContext(c)) }, 201);
});

subscriptionsRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ subscription: await authorization.getSubscription(requireAuth(c).actor, c.req.param('id'), requestContext(c)) }, 200);
});

subscriptionsRoutes.patch('/:id', authSession, async (c) => {
  const input = UpdateSubscriptionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const subscription = await authorization.updateSubscription(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ subscription }, 200);
});

subscriptionsRoutes.post('/:id/activate', authSession, async (c) => {
  const input = ActivateSubscriptionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const subscription = await authorization.activateSubscription(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ subscription }, 200);
});

subscriptionsRoutes.post('/:id/pause', authSession, async (c) => {
  const input = PauseSubscriptionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const subscription = await authorization.pauseSubscription(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ subscription }, 200);
});

subscriptionsRoutes.post('/:id/resume', authSession, async (c) => {
  const input = ResumeSubscriptionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const subscription = await authorization.resumeSubscription(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ subscription }, 200);
});

subscriptionsRoutes.post('/:id/cancel', authSession, async (c) => {
  const input = CancelSubscriptionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const subscription = await authorization.cancelSubscription(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ subscription }, 200);
});

subscriptionsRoutes.post('/:id/finalize', authSession, async (c) => {
  const input = FinalizeSubscriptionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const subscription = await authorization.finalizeSubscription(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ subscription }, 200);
});

subscriptionsRoutes.post('/:id/evaluate-tier', authSession, async (c) => {
  const input = EvaluateTierRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const evaluacion = await authorization.evaluateSubscriptionTier(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ evaluacion }, 200);
});

subscriptionsRoutes.post('/:id/price-proposals', authSession, async (c) => {
  const input = CreatePriceProposalRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const proposal = await authorization.createPriceProposal(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ proposal }, 201);
});
