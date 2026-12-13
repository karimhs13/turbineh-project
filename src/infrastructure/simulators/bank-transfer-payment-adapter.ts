import {
  cleanOptionalText,
  extractInvoiceNumberFromText,
  normalizeTaxId,
  type IPaymentEventSource,
  type NormalizedPaymentEvent,
} from '../../domain/payments/payment-event-adapter';
import { parseBusinessDate } from '../../shared/datetime';
import { cents } from '../../shared/money';
import type { BankTransferWebhookInput } from '../../shared/schemas/payments';

/**
 * Patrón **Adapter** concreto para transferencias bancarias SEPA/internacionales simuladas (`FR-63`, `A-14`).
 * Traduce campos heterogéneos (`referenciaBanco`, `fechaValor`, `importeCentimos`, `moneda`, `concepto`, `ibanOrdenante`)
 * a un `NormalizedPaymentEvent` homogéneo para el motor de conciliación.
 */
export class BankTransferPaymentAdapter implements IPaymentEventSource<BankTransferWebhookInput> {
  readonly origenPago = 'BANK_TRANSFER' as const;

  adapt(raw: BankTransferWebhookInput): NormalizedPaymentEvent {
    const explicitRef = cleanOptionalText(raw.referenciaFactura);
    const extractedRef = explicitRef !== null ? explicitRef.toUpperCase() : extractInvoiceNumberFromText(raw.concepto);

    return {
      origenPago: this.origenPago,
      referenciaTransaccion: raw.referenciaBanco.trim(),
      referenciaFacturaRecibida: extractedRef,
      concepto: raw.concepto.trim(),
      ordenanteNombre: cleanOptionalText(raw.ordenanteNombre),
      ordenanteIdFiscal: normalizeTaxId(raw.ordenanteIdFiscal),
      fechaCobro: parseBusinessDate(raw.fechaValor),
      importeCents: cents(raw.importeCentimos),
      divisa: raw.moneda.trim().toUpperCase(),
      payloadOrigen: {
        provider: raw.provider,
        referenciaBanco: raw.referenciaBanco.trim(),
        fechaValor: raw.fechaValor,
        importeCentimos: raw.importeCentimos,
        moneda: raw.moneda.trim().toUpperCase(),
        concepto: raw.concepto.trim(),
        ...(explicitRef !== null ? { referenciaFactura: explicitRef } : {}),
        ...(cleanOptionalText(raw.ordenanteNombre) !== null ? { ordenanteNombre: cleanOptionalText(raw.ordenanteNombre) } : {}),
        ...(cleanOptionalText(raw.ordenanteIdFiscal) !== null ? { ordenanteIdFiscal: cleanOptionalText(raw.ordenanteIdFiscal) } : {}),
        ...(cleanOptionalText(raw.ibanOrdenante) !== null ? { ibanOrdenante: cleanOptionalText(raw.ibanOrdenante) } : {}),
      },
    };
  }
}
