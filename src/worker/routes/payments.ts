import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import { BankTransferPaymentAdapter } from '../../infrastructure/simulators/bank-transfer-payment-adapter';
import { SimulatedGatewayAdapter } from '../../infrastructure/simulators/simulated-gateway-adapter';
import {
  listPaymentEventsQuerySchema,
  manualReconcilePaymentSchema,
  revertReconciliationSchema,
  simulatePaymentEventSchema,
} from '../../shared/schemas/payments';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

const bankAdapter = new BankTransferPaymentAdapter();
const gatewayAdapter = new SimulatedGatewayAdapter();

function resolveSimulatedRef(
  provided: string | undefined,
  fechaCobro: string,
  idempotencyKey: string | null,
): string {
  if (provided !== undefined && provided.trim().length > 0) {
    return provided.trim();
  }
  const dateCompact = fechaCobro.replace(/-/g, '');
  if (idempotencyKey !== null) {
    const clean = idempotencyKey.replace(/[^A-Za-z0-9]/g, '').slice(0, 16).toUpperCase();
    if (clean.length >= 4) {
      return `SIM-${dateCompact}-${clean}`;
    }
  }
  return `SIM-${dateCompact}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

/**
 * Pagos, conciliación automática/manual y reversión auditada (`SLICE-09`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `ConciliacionFacade`.
 */
export const paymentsRoutes = new Hono<AppEnv>();

paymentsRoutes.post('/events/simulate', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  // RBAC primero: un rol sin `payments.ingest` recibe 403 aunque el cuerpo sea inválido.
  await authorization.assertCanIngestPayments(requireAuth(c).actor, requestContext(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = simulatePaymentEventSchema.parse(await readJsonBody(c));
  const ref = resolveSimulatedRef(input.referenciaTransaccion, input.fechaCobro, idempotencyKey);

  const normalized =
    input.origenPago === 'BANK_TRANSFER'
      ? bankAdapter.adapt({
          provider: 'BANK_TRANSFER',
          referenciaBanco: ref,
          fechaValor: input.fechaCobro,
          importeCentimos: input.importeCents,
          moneda: input.divisa,
          concepto: input.concepto,
          referenciaFactura: input.referenciaFactura ?? null,
          ordenanteNombre: input.ordenanteNombre ?? null,
          ordenanteIdFiscal: input.ordenanteIdFiscal ?? null,
        })
      : gatewayAdapter.adapt({
          provider: 'PAYMENT_GATEWAY',
          transactionId: ref,
          settledAt: input.fechaCobro,
          amountCents: input.importeCents,
          currency: input.divisa,
          description: input.concepto,
          invoiceReference: input.referenciaFactura ?? null,
          payerName: input.ordenanteNombre ?? null,
          payerTaxId: input.ordenanteIdFiscal ?? null,
        });

  const result = await authorization.ingestPaymentEvent(
    requireAuth(c).actor,
    normalized,
    requestContext(c),
    idempotencyKey,
  );
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, result.statusCode === 201 ? 201 : 200);
});

paymentsRoutes.get('/events', authSession, async (c) => {
  const query = listPaymentEventsQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listPaymentEvents(requireAuth(c).actor, query, requestContext(c)), 200);
});

paymentsRoutes.get('/events/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const event = await authorization.getPaymentEvent(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json({ event }, 200);
});

paymentsRoutes.post('/events/:id/reconcile', authSession, async (c) => {
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = manualReconcilePaymentSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.reconcilePaymentManually(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
    idempotencyKey,
  );
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json({ event: result.body }, 200);
});

paymentsRoutes.post('/reconciliations/:id/revert', authSession, async (c) => {
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const input = revertReconciliationSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.revertPaymentReconciliation(
    requireAuth(c).actor,
    c.req.param('id'),
    input,
    requestContext(c),
    idempotencyKey,
  );
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, 200);
});

paymentsRoutes.get('/invoices/:facturaId', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const summary = await authorization.getInvoicePaymentSummary(
    requireAuth(c).actor,
    c.req.param('facturaId'),
    requestContext(c),
  );
  return c.json(summary, 200);
});
