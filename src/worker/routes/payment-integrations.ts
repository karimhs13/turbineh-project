import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import { BankTransferPaymentAdapter } from '../../infrastructure/simulators/bank-transfer-payment-adapter';
import { SimulatedGatewayAdapter } from '../../infrastructure/simulators/simulated-gateway-adapter';
import { paymentWebhookSchema } from '../../shared/schemas/payments';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

const bankAdapter = new BankTransferPaymentAdapter();
const gatewayAdapter = new SimulatedGatewayAdapter();

/**
 * Webhook desacoplado de ingesta de cobros simulados (patrón Adapter — FR-63, A-14).
 * Normaliza payloads heterogéneos (`BANK_TRANSFER` / `PAYMENT_GATEWAY`) y delega en
 * `AuthorizationServiceProxy` → `ConciliacionFacade`.
 */
export const paymentIntegrationsRoutes = new Hono<AppEnv>();

paymentIntegrationsRoutes.post('/webhook', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  // RBAC primero: un rol sin `payments.ingest` recibe 403 aunque el cuerpo sea inválido.
  await authorization.assertCanIngestPayments(requireAuth(c).actor, requestContext(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const payload = paymentWebhookSchema.parse(await readJsonBody(c));
  const normalized =
    payload.provider === 'BANK_TRANSFER'
      ? bankAdapter.adapt(payload)
      : gatewayAdapter.adapt(payload);

  const result = await authorization.ingestPaymentEvent(
    requireAuth(c).actor,
    normalized,
    requestContext(c),
    idempotencyKey,
  );
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(result.body, result.statusCode === 201 ? 201 : 200);
});
