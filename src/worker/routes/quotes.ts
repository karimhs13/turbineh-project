import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import {
  AcceptQuoteRequestSchema,
  ConvertQuoteRequestSchema,
  CreateQuoteRequestSchema,
  QuotesListQuerySchema,
  QuoteVersionRequestSchema,
  RejectQuoteRequestSchema,
  UpdateQuoteRequestSchema,
} from '../../shared/schemas/quotes';
import { createSecurityContainer } from '../composition';
import { readJsonBody, readMultipartFile, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Presupuestos (FR-86, RB-34): ciclo BORRADOR → ENVIADO → ACEPTADO/RECHAZADO/CADUCADO y conversión trazable 1:1
 * a factura puntual con `Idempotency-Key`. Todas las rutas pasan por `AuthorizationServiceProxy`.
 */
export const quotesRoutes = new Hono<AppEnv>();

quotesRoutes.get('/', authSession, async (c) => {
  const query = QuotesListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listQuotes(requireAuth(c).actor, query, requestContext(c)), 200);
});

quotesRoutes.post('/', authSession, async (c) => {
  const input = CreateQuoteRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ quote: await authorization.createQuote(requireAuth(c).actor, input, requestContext(c)) }, 201);
});

quotesRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ quote: await authorization.getQuote(requireAuth(c).actor, c.req.param('id'), requestContext(c)) }, 200);
});

quotesRoutes.patch('/:id', authSession, async (c) => {
  const input = UpdateQuoteRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ quote: await authorization.updateQuote(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

quotesRoutes.post('/:id/send', authSession, async (c) => {
  const input = QuoteVersionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ quote: await authorization.sendQuote(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

quotesRoutes.post('/:id/accept', authSession, async (c) => {
  const input = AcceptQuoteRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ quote: await authorization.acceptQuote(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

quotesRoutes.post('/:id/reject', authSession, async (c) => {
  const input = RejectQuoteRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ quote: await authorization.rejectQuote(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

quotesRoutes.post('/:id/expire', authSession, async (c) => {
  const input = QuoteVersionRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ quote: await authorization.expireQuote(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

quotesRoutes.post('/:id/convert', authSession, async (c) => {
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = ConvertQuoteRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.convertQuote(requireAuth(c).actor, c.req.param('id'), input, requestContext(c), idempotencyKey);
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, result.statusCode === 201 ? 201 : 200);
});

// Evidencias documentales adjuntas de presupuestos (SLICE-06, FR-86).
quotesRoutes.get('/:id/attachments', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const attachments = await authorization.listQuoteAttachments(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ attachments }, 200);
});

quotesRoutes.post('/:id/attachments', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const attachment = await authorization.uploadQuoteAttachment(requireAuth(c).actor, c.req.param('id'), () => readMultipartFile(c), requestContext(c));
  return c.json({ attachment }, 201);
});
