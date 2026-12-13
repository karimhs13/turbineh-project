import { describe, expect, it } from 'vitest';
import {
  evaluateInvoiceDeliveryStatus,
  evaluateWhatsAppEligibility,
  type InvoiceDeliveryRecordForStatus,
} from '../../../src/domain/automation/delivery-status';

const emailRecord = (estado: InvoiceDeliveryRecordForStatus['estado']): InvoiceDeliveryRecordForStatus => ({
  claveAviso: 'FACTURA_EMITIDA',
  canal: 'EMAIL',
  estado,
  esPrueba: false,
});

describe('EstadoEntrega de factura (Q-10, FR-50, FR-59) y elegibilidad WhatsApp (FR-32, RB-09)', () => {
  it('verifica la tabla completa de Q-10 con múltiples destinatarios', () => {
    expect(evaluateInvoiceDeliveryStatus([])).toBe('PENDIENTE');
    expect(evaluateInvoiceDeliveryStatus([emailRecord('ENTREGADO'), emailRecord('ENTREGADO')])).toBe('ENTREGADA');
    expect(evaluateInvoiceDeliveryStatus([emailRecord('ENTREGADO'), emailRecord('FALLIDO')])).toBe('PARCIAL');
    expect(evaluateInvoiceDeliveryStatus([emailRecord('ENTREGADO'), emailRecord('PENDIENTE')])).toBe('PARCIAL');
    expect(evaluateInvoiceDeliveryStatus([emailRecord('FALLIDO'), emailRecord('FALLIDO')])).toBe('FALLIDA');
    expect(evaluateInvoiceDeliveryStatus([emailRecord('FALLIDO'), emailRecord('PENDIENTE')])).toBe('PENDIENTE');
  });

  it('un aviso WhatsApp exitoso o envío de prueba jamás acredita entrega del PDF (Q-10, FR-59)', () => {
    const records: InvoiceDeliveryRecordForStatus[] = [
      emailRecord('FALLIDO'),
      // Incluso si existiera un registro WHATSAPP en estado ENVIADO/ENTREGADO o una prueba ENTREGADO, no cuenta.
      { claveAviso: 'FACTURA_EMITIDA', canal: 'WHATSAPP', estado: 'ENVIADO', esPrueba: false },
      { claveAviso: 'FACTURA_EMITIDA', canal: 'WHATSAPP', estado: 'ENTREGADO', esPrueba: false },
      { claveAviso: 'PRUEBA_PLANTILLA', canal: 'EMAIL', estado: 'ENTREGADO', esPrueba: true },
    ];
    expect(evaluateInvoiceDeliveryStatus(records)).toBe('FALLIDA');
  });

  it('evalúa por separado consentimiento y validez de teléfono E.164 para contingencia WhatsApp', () => {
    expect(
      evaluateWhatsAppEligibility({ telefono: '+34600112233', telefonoValido: true, consentimientoWhatsapp: false }),
    ).toMatchObject({ eligible: false, reason: 'OMITIDO_SIN_CONSENTIMIENTO' });

    expect(
      evaluateWhatsAppEligibility({ telefono: '600112233', telefonoValido: false, consentimientoWhatsapp: true }),
    ).toMatchObject({ eligible: false, reason: 'OMITIDO_TELEFONO_INVALIDO' });

    expect(
      evaluateWhatsAppEligibility({ telefono: null, telefonoValido: true, consentimientoWhatsapp: true }),
    ).toMatchObject({ eligible: false, reason: 'OMITIDO_TELEFONO_INVALIDO' });

    expect(
      evaluateWhatsAppEligibility({ telefono: '+34600112233', telefonoValido: true, consentimientoWhatsapp: true }),
    ).toEqual({ eligible: true, phone: '+34600112233' });
  });
});
