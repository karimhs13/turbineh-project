import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import {
  ApproveAndEmitCreditNoteRequestSchema,
  CreditNotesListQuerySchema,
  RejectCreditNoteRequestSchema,
} from '../../shared/schemas/credit-notes';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Facturas Rectificativas / Notas de Crédito (FR-87, RB-07, RB-14, RB-15, RB-22).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `FacturacionFacade`.
 */
export const creditNotesRoutes = new Hono<AppEnv>();

creditNotesRoutes.get('/', authSession, async (c) => {
  const query = CreditNotesListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listCreditNotes(requireAuth(c).actor, query, requestContext(c)), 200);
});

creditNotesRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ creditNote: await authorization.getCreditNote(requireAuth(c).actor, c.req.param('id'), requestContext(c)) }, 200);
});

creditNotesRoutes.post('/:id/approve-and-emit', authSession, async (c) => {
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = ApproveAndEmitCreditNoteRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.approveAndEmitCreditNote(requireAuth(c).actor, c.req.param('id'), input, requestContext(c), idempotencyKey);
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, 200);
});

creditNotesRoutes.post('/:id/reject', authSession, async (c) => {
  const input = RejectCreditNoteRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ creditNote: await authorization.rejectCreditNote(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});
