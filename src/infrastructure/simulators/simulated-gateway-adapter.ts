import {
  cleanOptionalText,
  extractInvoiceNumberFromText,
  normalizeTaxId,
  parseSettledAtToUtcBusinessDate,
  type IPaymentEventSource,
  type NormalizedPaymentEvent,
} from '../../domain/payments/payment-event-adapter';
import { cents } from '../../shared/money';
import type { PaymentGatewayWebhookInput } from '../../shared/schemas/payments';

/**
 * Patrón **Adapter** concreto para la pasarela de pagos simulada (`FR-63`, `NFR-50`, `A-14`).
 * Traduce el payload estilo gateway (`transactionId`, `settledAt`, `amountCents`, `currency`, `description`,
 * `invoiceReference`, `payerName`, `payerTaxId`) a `NormalizedPaymentEvent`, normalizando `settledAt` a `BusinessDate` UTC.
 */
export class SimulatedGatewayAdapter implements IPaymentEventSource<PaymentGatewayWebhookInput> {
  readonly origenPago = 'PAYMENT_GATEWAY' as const;

  adapt(raw: PaymentGatewayWebhookInput): NormalizedPaymentEvent {
    const explicitRef = cleanOptionalText(raw.invoiceReference);
    const extractedRef = explicitRef !== null ? explicitRef.toUpperCase() : extractInvoiceNumberFromText(raw.description);

    return {
      origenPago: this.origenPago,
      referenciaTransaccion: raw.transactionId.trim(),
      referenciaFacturaRecibida: extractedRef,
      concepto: raw.description.trim(),
      ordenanteNombre: cleanOptionalText(raw.payerName),
      ordenanteIdFiscal: normalizeTaxId(raw.payerTaxId),
      fechaCobro: parseSettledAtToUtcBusinessDate(raw.settledAt),
      importeCents: cents(raw.amountCents),
      divisa: raw.currency.trim().toUpperCase(),
      payloadOrigen: {
        provider: raw.provider,
        transactionId: raw.transactionId.trim(),
        settledAt: raw.settledAt.trim(),
        amountCents: raw.amountCents,
        currency: raw.currency.trim().toUpperCase(),
        description: raw.description.trim(),
        ...(explicitRef !== null ? { invoiceReference: explicitRef } : {}),
        ...(cleanOptionalText(raw.payerName) !== null ? { payerName: cleanOptionalText(raw.payerName) } : {}),
        ...(cleanOptionalText(raw.payerTaxId) !== null ? { payerTaxId: cleanOptionalText(raw.payerTaxId) } : {}),
        ...(cleanOptionalText(raw.paymentMethod) !== null ? { paymentMethod: cleanOptionalText(raw.paymentMethod) } : {}),
      },
    };
  }
}
