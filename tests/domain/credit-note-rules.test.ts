import { describe, expect, it } from 'vitest';
import {
  calculateCreditNoteBalanceImpact,
  calculateCreditNoteDraft,
  convertCreditNoteToBaseCurrency,
  isForbiddenCreditNoteSelfApproval,
  type OriginalInvoiceForCreditNote,
} from '../../src/domain/billing/credit-note-rules';
import type { EstadoFactura } from '../../src/domain/billing/factura-state';
import { UnprocessableEntityError } from '../../src/shared/errors';

function makeInvoice(overrides: Partial<OriginalInvoiceForCreditNote> = {}): OriginalInvoiceForCreditNote {
  return {
    id: 'inv-1',
    numeroFactura: 'FAC-2026-000001',
    estado: 'EMITIDA',
    divisa: 'EUR',
    subtotalBrutoCents: 100_000,
    totalDescuentoCents: 0,
    baseImponibleCents: 100_000,
    totalImpuestosCents: 21_000,
    importeTotalCents: 121_000,
    saldoPendienteCents: 121_000,
    tasaCambioMicrosSnapshot: 1_000_000,
    monedaBaseSnapshot: 'EUR',
    lineas: [
      {
        orden: 1,
        descripcion: 'Mantenimiento anual de turbinas',
        cantidadX100: 200,
        precioUnitarioCents: 50_000,
        descuentoBps: 0,
        impuestoBps: 2100,
        importeBrutoCents: 100_000,
        importeDescuentoCents: 0,
        baseImponibleCents: 100_000,
        importeImpuestoCents: 21_000,
        totalLineaCents: 121_000,
      },
    ],
    ...overrides,
  };
}

function expectRule(fn: () => unknown, rule: string) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(UnprocessableEntityError);
    expect((error as UnprocessableEntityError).details?.['rule']).toBe(rule);
    return;
  }
  throw new Error(`Se esperaba UnprocessableEntityError(${rule})`);
}

describe('credit-note-rules — reglas puras de FacturaRectificativa (FR-87, RB-07, RB-15, RB-22, NFR-21)', () => {
  it('rechaza solicitud sobre estados no rectificables (BORRADOR, PENDIENTE_APROBACION, LISTA_PARA_EMITIR, ANULADA, RECTIFICADA, INCOBRABLE)', () => {
    const forbidden: EstadoFactura[] = ['BORRADOR', 'PENDIENTE_APROBACION', 'LISTA_PARA_EMITIR', 'ANULADA', 'RECTIFICADA', 'INCOBRABLE'];
    for (const estado of forbidden) {
      expectRule(
        () =>
          calculateCreditNoteDraft({
            facturaOriginal: makeInvoice({ estado }),
            totalYaRectificadoCents: 0,
            tipoRectificacion: 'TOTAL',
          }),
        'INVOICE_NOT_RECTIFIABLE',
      );
    }
  });

  it('acepta solicitud sobre EMITIDA, VENCIDA y PAGADA', () => {
    for (const estado of ['EMITIDA', 'VENCIDA', 'PAGADA'] as const) {
      const calc = calculateCreditNoteDraft({
        facturaOriginal: makeInvoice({ estado, saldoPendienteCents: estado === 'PAGADA' ? 0 : 121_000 }),
        totalYaRectificadoCents: 0,
        tipoRectificacion: 'TOTAL',
      });
      expect(calc.importeRectificacionCents).toBe(121_000);
    }
  });

  it('rectificativa TOTAL sin rectificaciones previas clona líneas y coincide al céntimo; transiciona a RECTIFICADA', () => {
    const invoice = makeInvoice();
    const calc = calculateCreditNoteDraft({
      facturaOriginal: invoice,
      totalYaRectificadoCents: 0,
      tipoRectificacion: 'TOTAL',
    });
    expect(calc.lineas).toHaveLength(1);
    expect(calc.totals.baseImponibleCents).toBe(100_000);
    expect(calc.totals.totalImpuestosCents).toBe(21_000);
    expect(calc.importeRectificacionCents).toBe(121_000);

    const impact = calculateCreditNoteBalanceImpact({
      estadoFacturaOriginal: 'EMITIDA',
      importeTotalOriginalCents: 121_000,
      saldoPendienteActualCents: 121_000,
      totalYaRectificadoCents: 0,
      importeRectificacionCents: calc.importeRectificacionCents,
    });
    expect(impact).toEqual({
      saldoFacturaAntesCents: 121_000,
      saldoFacturaDespuesCents: 0,
      saldoFavorClienteCents: 0,
      totalRectificadoFinalCents: 121_000,
      transicionaARectificada: true,
    });
  });

  it('rectificativa PARCIAL válida reduce saldo pendiente sin transicionar a RECTIFICADA; dos parciales al 100 % sí transicionan', () => {
    const invoice = makeInvoice();
    const first = calculateCreditNoteDraft({
      facturaOriginal: invoice,
      totalYaRectificadoCents: 0,
      tipoRectificacion: 'PARCIAL',
      lineasParciales: [{ descripcion: 'Abono parcial 1', cantidadX100: 100, precioUnitarioCents: 40_000, descuentoBps: 0, impuestoBps: 2100 }],
    });
    expect(first.importeRectificacionCents).toBe(48_400);

    const impact1 = calculateCreditNoteBalanceImpact({
      estadoFacturaOriginal: 'EMITIDA',
      importeTotalOriginalCents: 121_000,
      saldoPendienteActualCents: 121_000,
      totalYaRectificadoCents: 0,
      importeRectificacionCents: first.importeRectificacionCents,
    });
    expect(impact1.saldoFacturaDespuesCents).toBe(72_600);
    expect(impact1.transicionaARectificada).toBe(false);

    // Segunda rectificativa parcial que completa exactamente el 100 % (60.000 base + 12.600 IVA = 72.600)
    const second = calculateCreditNoteDraft({
      facturaOriginal: makeInvoice({ saldoPendienteCents: 72_600 }),
      totalYaRectificadoCents: 48_400,
      tipoRectificacion: 'PARCIAL',
      lineasParciales: [{ descripcion: 'Abono parcial 2', cantidadX100: 100, precioUnitarioCents: 60_000, descuentoBps: 0, impuestoBps: 2100 }],
    });
    expect(second.importeRectificacionCents).toBe(72_600);

    const impact2 = calculateCreditNoteBalanceImpact({
      estadoFacturaOriginal: 'EMITIDA',
      importeTotalOriginalCents: 121_000,
      saldoPendienteActualCents: 72_600,
      totalYaRectificadoCents: 48_400,
      importeRectificacionCents: second.importeRectificacionCents,
    });
    expect(impact2.saldoFacturaDespuesCents).toBe(0);
    expect(impact2.transicionaARectificada).toBe(true);
  });

  it('rechaza PARCIAL que supera el remanente rectificable por 1 céntimo (CREDIT_NOTE_EXCEEDS_REMAINING)', () => {
    const invoice = makeInvoice({ importeTotalCents: 10_000, baseImponibleCents: 10_000, totalImpuestosCents: 0, subtotalBrutoCents: 10_000, saldoPendienteCents: 10_000 });
    expectRule(
      () =>
        calculateCreditNoteDraft({
          facturaOriginal: invoice,
          totalYaRectificadoCents: 4_000, // remanente = 6_000
          tipoRectificacion: 'PARCIAL',
          lineasParciales: [{ descripcion: 'Exceso de 1 céntimo', cantidadX100: 100, precioUnitarioCents: 6_001, descuentoBps: 0, impuestoBps: 0 }],
        }),
      'CREDIT_NOTE_EXCEEDS_REMAINING',
    );
  });

  it('rectificativa TOTAL tras parcial previa rectifica exactamente el remanente al céntimo (base + IVA === remanente)', () => {
    const invoice = makeInvoice(); // 121_000 total (100_000 base + 21_000 IVA)
    const calc = calculateCreditNoteDraft({
      facturaOriginal: invoice,
      totalYaRectificadoCents: 36_300, // remanente = 84_700
      tipoRectificacion: 'TOTAL',
    });
    expect(calc.importeRectificacionCents).toBe(84_700);
    expect(calc.totals.baseImponibleCents + calc.totals.totalImpuestosCents).toBe(84_700);

    const impact = calculateCreditNoteBalanceImpact({
      estadoFacturaOriginal: 'EMITIDA',
      importeTotalOriginalCents: 121_000,
      saldoPendienteActualCents: 84_700,
      totalYaRectificadoCents: 36_300,
      importeRectificacionCents: calc.importeRectificacionCents,
    });
    expect(impact.transicionaARectificada).toBe(true);
    expect(impact.saldoFacturaDespuesCents).toBe(0);
  });

  it('rectificativa sobre factura PAGADA (saldo 0) genera saldoFavorClienteCents y solo pasa a RECTIFICADA al 100 %', () => {
    const partial = calculateCreditNoteBalanceImpact({
      estadoFacturaOriginal: 'PAGADA',
      importeTotalOriginalCents: 121_000,
      saldoPendienteActualCents: 0,
      totalYaRectificadoCents: 0,
      importeRectificacionCents: 36_300,
    });
    expect(partial.saldoFacturaDespuesCents).toBe(0);
    expect(partial.saldoFavorClienteCents).toBe(36_300);
    expect(partial.transicionaARectificada).toBe(false);

    const total = calculateCreditNoteBalanceImpact({
      estadoFacturaOriginal: 'PAGADA',
      importeTotalOriginalCents: 121_000,
      saldoPendienteActualCents: 0,
      totalYaRectificadoCents: 36_300,
      importeRectificacionCents: 84_700,
    });
    expect(total.saldoFacturaDespuesCents).toBe(0);
    expect(total.saldoFavorClienteCents).toBe(84_700);
    expect(total.transicionaARectificada).toBe(true);
  });

  it('regla RB-07 anti-autoaprobación: 50000 permitido, 50001 bloqueado, distinto aprobador 500000 permitido', () => {
    expect(isForbiddenCreditNoteSelfApproval({ solicitadoPorUsuarioId: 'admin-1', importeMonedaBaseCents: 50_000 }, 'admin-1', 50_000)).toBe(false);
    expect(isForbiddenCreditNoteSelfApproval({ solicitadoPorUsuarioId: 'admin-1', importeMonedaBaseCents: 50_001 }, 'admin-1', 50_000)).toBe(true);
    expect(isForbiddenCreditNoteSelfApproval({ solicitadoPorUsuarioId: 'admin-1', importeMonedaBaseCents: 500_000 }, 'superadmin-1', 50_000)).toBe(false);
  });

  it('conversión a moneda base en multidivisa (CHF → EUR) hereda la tasa histórica con redondeo half-away-from-zero', () => {
    // 100,01 CHF × 1,045000 = 104,51045 → 104,51 EUR (10451 cents)
    expect(convertCreditNoteToBaseCurrency(10_001, 1_045_000)).toBe(10_451);
    // 100,00 CHF × 1,045005 = 104,5005 → half-away-from-zero: 10000 × 1045050 / 1000000 = 10450.5 → 10451
    expect(convertCreditNoteToBaseCurrency(10_000, 1_045_050)).toBe(10_451);

    const chfInvoice = makeInvoice({
      divisa: 'CHF',
      tasaCambioMicrosSnapshot: 1_045_000,
      monedaBaseSnapshot: 'EUR',
      baseImponibleCents: 240_000,
      totalImpuestosCents: 0,
      importeTotalCents: 240_000,
      saldoPendienteCents: 240_000,
      lineas: [
        {
          orden: 1,
          descripcion: 'Auditoría Zúrich',
          cantidadX100: 200,
          precioUnitarioCents: 120_000,
          descuentoBps: 0,
          impuestoBps: 0,
          importeBrutoCents: 240_000,
          importeDescuentoCents: 0,
          baseImponibleCents: 240_000,
          importeImpuestoCents: 0,
          totalLineaCents: 240_000,
        },
      ],
    });
    const calc = calculateCreditNoteDraft({
      facturaOriginal: chfInvoice,
      totalYaRectificadoCents: 0,
      tipoRectificacion: 'TOTAL',
    });
    expect(calc.tasaCambioMicrosSnapshot).toBe(1_045_000);
    expect(calc.monedaBaseSnapshot).toBe('EUR');
    expect(calc.importeMonedaBaseCents).toBe(250_800);
  });
});
