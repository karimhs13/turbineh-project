import { Factura, type ResultadoEntregaCanal } from '../billing/factura';
import type { EstadoEntrega } from '../billing/factura-state';
import { parseBusinessDate } from '../../shared/datetime';
import type { CanalEnvio, ClaveAviso, EstadoEnvio } from '../../shared/communications';

/**
 * Reglas puras de estado de entrega de facturas (`Q-10`, `FR-50`, `FR-59`) y elegibilidad
 * del canal complementario WhatsApp (`FR-32`, `RB-09`).
 */

export const E164_PHONE_REGEX = /^\+[1-9]\d{7,14}$/;

export interface InvoiceDeliveryRecordForStatus {
  readonly claveAviso: ClaveAviso;
  readonly canal: CanalEnvio;
  readonly estado: EstadoEnvio;
  readonly esPrueba: boolean;
}

/**
 * Mapea el estado de un `RegistroEnvio` EMAIL de factura a `ResultadoEntregaCanal`.
 * - `'ENTREGADO'` → `'ENTREGADO'`
 * - `'FALLIDO'` → `'FALLIDO'`
 * - `'PENDIENTE' | 'ENVIADO'` → `'PENDIENTE'`
 */
export function mapDeliveryStateToChannelOutcome(estado: EstadoEnvio): ResultadoEntregaCanal {
  if (estado === 'ENTREGADO') return 'ENTREGADO';
  if (estado === 'FALLIDO') return 'FALLIDO';
  return 'PENDIENTE';
}

/**
 * Evalúa el `EstadoEntrega` global de una factura a partir de sus registros de envío (`Q-10`, `FR-50`),
 * delegando en `Factura.recalcularEstadoEntrega()`.
 *
 * **Invariante crítica:** solo cuentan registros `claveAviso === 'FACTURA_EMITIDA'`, `canal === 'EMAIL'`
 * y `esPrueba === false`. Un aviso complementario de WhatsApp jamás cuenta como entrega del PDF.
 */
export function evaluateInvoiceDeliveryStatus(records: readonly InvoiceDeliveryRecordForStatus[]): EstadoEntrega {
  const emailInvoiceDeliveries = records.filter(
    (r) => !r.esPrueba && r.claveAviso === 'FACTURA_EMITIDA' && r.canal === 'EMAIL',
  );
  const outcomes: ResultadoEntregaCanal[] = emailInvoiceDeliveries.map((r) => mapDeliveryStateToChannelOutcome(r.estado));

  const stub = new Factura({
    id: 'delivery-status-evaluator',
    estado: 'EMITIDA',
    estadoEntrega: 'PENDIENTE',
    numeroFactura: 'EVAL',
    requiereAprobacion: false,
    fechaEmision: parseBusinessDate('2026-01-01'),
    fechaVencimiento: parseBusinessDate('2026-01-31'),
    importeTotalCents: 0,
    saldoPendienteCents: 0,
    motivoEstado: null,
    aprobacionSolicitadaPorUsuarioId: null,
  });

  return stub.recalcularEstadoEntrega(outcomes);
}

export type WhatsAppEligibilityResult =
  | { readonly eligible: true; readonly phone: string }
  | {
      readonly eligible: false;
      readonly reason: 'OMITIDO_SIN_CONSENTIMIENTO' | 'OMITIDO_TELEFONO_INVALIDO';
      readonly detail: string;
    };

/**
 * Evalúa si un contacto puede recibir un aviso complementario por WhatsApp (`FR-32`, `FR-59`, `RB-09`).
 * Exige consentimiento explícito registrado para ese cliente Y teléfono en formato E.164 válido.
 */
export function evaluateWhatsAppEligibility(input: {
  readonly telefono: string | null | undefined;
  readonly telefonoValido: boolean;
  readonly consentimientoWhatsapp: boolean;
}): WhatsAppEligibilityResult {
  if (!input.consentimientoWhatsapp) {
    return {
      eligible: false,
      reason: 'OMITIDO_SIN_CONSENTIMIENTO',
      detail: 'Aviso complementario WhatsApp omitido: el contacto no tiene consentimiento explícito registrado para este cliente (RB-09).',
    };
  }
  const phone = input.telefono?.trim() ?? '';
  if (!input.telefonoValido || phone.length === 0 || !E164_PHONE_REGEX.test(phone)) {
    return {
      eligible: false,
      reason: 'OMITIDO_TELEFONO_INVALIDO',
      detail: 'Aviso complementario WhatsApp omitido: el contacto no dispone de un teléfono válido en formato E.164 (FR-32).',
    };
  }
  return { eligible: true, phone };
}
