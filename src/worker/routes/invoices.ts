import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import { CreateCreditNoteRequestSchema } from '../../shared/schemas/credit-notes';
import {
  PauseRemindersSchema,
  ResumeRemindersSchema,
  SendInvoiceDeliverySchema,
} from '../../shared/schemas/communications';
import { DownloadDispositionQuerySchema } from '../../shared/schemas/documents';
import {
  ApproveInvoiceSchema,
  CancelInvoiceSchema,
  CreateInvoiceRequestSchema,
  EmissionPreviewQuerySchema,
  EmitInvoiceRequestSchema,
  InvoicesListQuerySchema,
  RejectInvoiceApprovalSchema,
  RequestInvoiceApprovalSchema,
  SimpleVersionSchema,
  UpdateInvoiceRequestSchema,
} from '../../shared/schemas/invoices';
import { createSecurityContainer } from '../composition';
import { binaryDocumentResponse, readJsonBody, readMultipartFile, readOptionalJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Facturas puntuales y ciclo de vida completo (FR-05, FR-17, FR-49, FR-50, FR-51, FR-58, RB-07, RB-14, RB-15).
 * Ninguna ruta accede a repositorios: todas pasan por `AuthorizationServiceProxy` → `FacturacionFacade`.
 */
export const invoicesRoutes = new Hono<AppEnv>();

invoicesRoutes.get('/', authSession, async (c) => {
  const query = InvoicesListQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listInvoices(requireAuth(c).actor, query, requestContext(c)), 200);
});

invoicesRoutes.post('/', authSession, async (c) => {
  const input = CreateInvoiceRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ invoice: await authorization.createInvoice(requireAuth(c).actor, input, requestContext(c)) }, 201);
});

invoicesRoutes.get('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ invoice: await authorization.getInvoice(requireAuth(c).actor, c.req.param('id'), requestContext(c)) }, 200);
});

invoicesRoutes.patch('/:id', authSession, async (c) => {
  const input = UpdateInvoiceRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ invoice: await authorization.updateInvoice(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

invoicesRoutes.delete('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.deleteInvoice(requireAuth(c).actor, c.req.param('id'), requestContext(c)), 200);
});

invoicesRoutes.get('/:id/emission-preview', authSession, async (c) => {
  const query = EmissionPreviewQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ preview: await authorization.getEmissionPreview(requireAuth(c).actor, c.req.param('id'), query, requestContext(c)) }, 200);
});

invoicesRoutes.post('/:id/request-approval', authSession, async (c) => {
  const input = RequestInvoiceApprovalSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ invoice: await authorization.requestInvoiceApproval(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

invoicesRoutes.post('/:id/approve', authSession, async (c) => {
  const input = ApproveInvoiceSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ invoice: await authorization.approveInvoice(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

invoicesRoutes.post('/:id/reject-approval', authSession, async (c) => {
  const input = RejectInvoiceApprovalSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ invoice: await authorization.rejectInvoiceApproval(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

invoicesRoutes.post('/:id/mark-ready', authSession, async (c) => {
  const input = SimpleVersionSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ invoice: await authorization.markInvoiceReady(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

invoicesRoutes.post('/:id/return-to-draft', authSession, async (c) => {
  const input = SimpleVersionSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ invoice: await authorization.returnInvoiceToDraft(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

invoicesRoutes.post('/:id/emit', authSession, async (c) => {
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = EmitInvoiceRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.emitInvoice(requireAuth(c).actor, c.req.param('id'), input, requestContext(c), idempotencyKey);
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, 200);
});

invoicesRoutes.post('/:id/cancel', authSession, async (c) => {
  const input = CancelInvoiceSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ invoice: await authorization.cancelInvoice(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

invoicesRoutes.post('/:id/mark-overdue', authSession, async (c) => {
  const input = SimpleVersionSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json({ invoice: await authorization.markInvoiceOverdue(requireAuth(c).actor, c.req.param('id'), input, requestContext(c)) }, 200);
});

// SLICE-06: Vista previa PDF de borrador (FR-58), PDF legal inmutable (FR-08/Q-06), adjuntos (FR-85) y rectificativas (FR-87).
invoicesRoutes.get('/:id/preview-pdf', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const { bytes, filename } = await authorization.previewInvoicePdf(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return binaryDocumentResponse(bytes, 'application/pdf', filename, 'inline');
});

invoicesRoutes.get('/:id/pdf', authSession, async (c) => {
  const query = DownloadDispositionQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  const stream = await authorization.downloadInvoiceLegalPdf(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return binaryDocumentResponse(stream.body, stream.documento.mimeType, stream.documento.nombreOriginal, query.disposition);
});

invoicesRoutes.get('/:id/attachments', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const attachments = await authorization.listInvoiceAttachments(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ attachments }, 200);
});

invoicesRoutes.post('/:id/attachments', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const attachment = await authorization.uploadInvoiceAttachment(requireAuth(c).actor, c.req.param('id'), () => readMultipartFile(c), requestContext(c));
  return c.json({ attachment }, 201);
});

invoicesRoutes.get('/:id/credit-notes', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listInvoiceCreditNotes(requireAuth(c).actor, c.req.param('id'), requestContext(c)), 200);
});

invoicesRoutes.post('/:id/credit-notes', authSession, async (c) => {
  const input = CreateCreditNoteRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const creditNote = await authorization.requestCreditNote(requireAuth(c).actor, c.req.param('id'), input, requestContext(c));
  return c.json({ creditNote }, 201);
});

// SLICE-07: Envío de factura emitida, historial de entregas y pausa/reanudación de recordatorios (FR-09, FR-32, FR-50, FR-59, RB-02, RB-20).
invoicesRoutes.post('/:id/send', authSession, async (c) => {
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = SendInvoiceDeliverySchema.parse(await readOptionalJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.sendInvoice(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
    idempotencyKey,
  );
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, 201);
});

invoicesRoutes.get('/:id/deliveries', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.getInvoiceDeliveries(requireAuth(c).actor, c.req.param('id'), requestContext(c)), 200);
});

invoicesRoutes.post('/:id/reminders/pause', authSession, async (c) => {
  const input = PauseRemindersSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const controlComunicacion = await authorization.pauseInvoiceReminders(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json({ controlComunicacion }, 200);
});

invoicesRoutes.post('/:id/reminders/resume', authSession, async (c) => {
  const input = ResumeRemindersSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const controlComunicacion = await authorization.resumeInvoiceReminders(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
  );
  return c.json({ controlComunicacion }, 200);
});
