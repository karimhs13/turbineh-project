import { Hono } from 'hono';
import {
  CategoriesListQuerySchema,
  ConceptsListQuerySchema,
  CreateBillingCategoryRequestSchema,
  CreateConceptRequestSchema,
  CreateExchangeRateRequestSchema,
  CreateSeriesRequestSchema,
  DeactivateConceptRequestSchema,
  ExchangeRatesListQuerySchema,
  SeriesListQuerySchema,
  StatusVersionRequestSchema,
  UpdateBillingCategoryRequestSchema,
  UpdateConceptRequestSchema,
  UpdateSeriesRequestSchema,
} from '../../shared/schemas/billing-catalog';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Configuración de facturación (`/api/v1/billing/*`): emisor (lectura), categorías personalizadas (FR-22),
 * tasas de cambio históricas (FR-29, FR-30) y series de numeración (FR-51). Todo pasa por `AuthorizationServiceProxy`.
 */
export const billingRoutes = new Hono<AppEnv>();

billingRoutes.get('/config', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ config: await authorization.getBillingConfig(requireAuth(c).actor, requestContext(c)) }, 200);
});

billingRoutes.get('/categories', authSession, async (c) => {
  const query = CategoriesListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ items: await authorization.listBillingCategories(requireAuth(c).actor, query, requestContext(c)) }, 200);
});

billingRoutes.post('/categories', authSession, async (c) => {
  const input = CreateBillingCategoryRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ category: await authorization.createBillingCategory(requireAuth(c).actor, input, requestContext(c)) }, 201);
});

billingRoutes.patch('/categories/:id', authSession, async (c) => {
  const input = UpdateBillingCategoryRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ category: await authorization.updateBillingCategory(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

billingRoutes.post('/categories/:id/deactivate', authSession, async (c) => {
  const input = StatusVersionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ category: await authorization.deactivateBillingCategory(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

billingRoutes.post('/categories/:id/reactivate', authSession, async (c) => {
  const input = StatusVersionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ category: await authorization.reactivateBillingCategory(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

billingRoutes.get('/exchange-rates', authSession, async (c) => {
  const query = ExchangeRatesListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listExchangeRates(requireAuth(c).actor, query, requestContext(c)), 200);
});

billingRoutes.post('/exchange-rates', authSession, async (c) => {
  const input = CreateExchangeRateRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ exchangeRate: await authorization.createExchangeRate(requireAuth(c).actor, input, requestContext(c)) }, 201);
});

billingRoutes.get('/series', authSession, async (c) => {
  const query = SeriesListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ items: await authorization.listSeries(requireAuth(c).actor, query, requestContext(c)) }, 200);
});

billingRoutes.post('/series', authSession, async (c) => {
  const input = CreateSeriesRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ series: await authorization.createSeries(requireAuth(c).actor, input, requestContext(c)) }, 201);
});

billingRoutes.patch('/series/:id', authSession, async (c) => {
  const input = UpdateSeriesRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ series: await authorization.updateSeries(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

/** Catálogo interno de conceptos reutilizables (`/api/v1/catalog/concepts/*`, FR-57). */
export const catalogRoutes = new Hono<AppEnv>();

catalogRoutes.get('/concepts', authSession, async (c) => {
  const query = ConceptsListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listConcepts(requireAuth(c).actor, query, requestContext(c)), 200);
});

catalogRoutes.post('/concepts', authSession, async (c) => {
  const input = CreateConceptRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ concept: await authorization.createConcept(requireAuth(c).actor, input, requestContext(c)) }, 201);
});

catalogRoutes.patch('/concepts/:id', authSession, async (c) => {
  const input = UpdateConceptRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ concept: await authorization.updateConcept(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

catalogRoutes.post('/concepts/:id/deactivate', authSession, async (c) => {
  const input = DeactivateConceptRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ concept: await authorization.deactivateConcept(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

catalogRoutes.post('/concepts/:id/reactivate', authSession, async (c) => {
  const input = StatusVersionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ concept: await authorization.reactivateConcept(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});
