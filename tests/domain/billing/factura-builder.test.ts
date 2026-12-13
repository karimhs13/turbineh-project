import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APPROVAL_THRESHOLDS,
  evaluateInvoiceApprovalRequirement,
  hasExtraordinaryDiscount,
  isForbiddenInvoiceSelfApproval,
  type InvoiceApprovalFacts,
} from '../../../src/domain/billing/approval-rules';
import { FacturaBuilder } from '../../../src/domain/billing/factura-builder';
import type { LineInput } from '../../../src/domain/billing/line-calculator';
import { parseBusinessDate } from '../../../src/shared/datetime';
import { UnprocessableEntityError } from '../../../src/shared/errors';
import { basisPoints, cents, rateMicros } from '../../../src/shared/money';

const bd = parseBusinessDate;
const line = (overrides: Partial<LineInput> = {}): LineInput => ({
  descripcion: 'Servicio técnico',
  cantidadX100: 100,
  precioUnitarioCents: 10_000,
  descuentoBps: 0,
  impuestoBps: 2100,
  ...overrides,
});

/** Builder EUR mínimo y válido (cliente con 30 días pactados). */
function baseBuilder(): FacturaBuilder {
  return new FacturaBuilder()
    .forClient('cliente-1', 30, 30)
    .withCurrency('EUR', 'EUR', null)
    .withDates({ fechaEmisionPrevista: bd('2026-12-01') })
    .withLines([line()]);
}

function expect422(fn: () => unknown, rule: string): void {
  try {
    fn();
    expect.unreachable('Se esperaba un 422');
  } catch (error) {
    expect(error).toBeInstanceOf(UnprocessableEntityError);
    expect((error as UnprocessableEntityError).details?.['rule']).toBe(rule);
  }
}

describe('FacturaBuilder — construcción fluida (patrón Builder)', () => {
  it('ensambla una factura CHF completa: totales, equivalencia en EUR con tasa histórica y plazo del cliente (RB-21)', () => {
    const draft = new FacturaBuilder()
      .forClient('helvetia', 45, 30)
      .withCategory({ id: 'cat-3', nombre: 'Consultoría técnica' })
      .withCostCenter({ id: 'cc-4', clienteId: 'helvetia', nombre: 'Data Center Zürich Tier IV', activo: true })
      .withCurrency('chf', 'EUR', { id: 'rate-chf', tasaMicros: rateMicros(1_045_000) })
      .withDates({ fechaEmisionPrevista: bd('2026-11-20'), periodoFacturado: bd('2026-11-01') })
      .addLine(line({ descripcion: 'Auditoría técnica', cantidadX100: 200, precioUnitarioCents: 120_000, impuestoBps: 0 }))
      .addLine(line({ descripcion: 'Horas de ingeniería', cantidadX100: 150, precioUnitarioCents: 9_500, descuentoBps: 1_000, impuestoBps: 0 }))
      .withNotes('  Operación exenta (A-09).  ')
      .build();

    expect(draft).toMatchObject({
      clienteId: 'helvetia',
      tipo: 'PUNTUAL',
      estado: 'BORRADOR',
      estadoEntrega: 'PENDIENTE',
      divisa: 'CHF',
      fechaEmisionPrevista: '2026-11-20',
      // 45 días pactados con el cliente prevalecen sobre los 30 del emisor.
      fechaVencimiento: '2027-01-04',
      fechaVencimientoPersonalizada: false,
      periodoFacturado: '2026-11-01',
      categoriaFacturaId: 'cat-3',
      categoriaNombreSnapshot: 'Consultoría técnica',
      centroCosteId: 'cc-4',
      centroCosteNombreSnapshot: 'Data Center Zürich Tier IV',
      monedaBaseSnapshot: 'EUR',
      tasaCambioHistoricaId: 'rate-chf',
      tasaCambioMicrosSnapshot: 1_045_000,
      notas: 'Operación exenta (A-09).',
      presupuestoOrigenId: null,
      suscripcionId: null,
    });
    // 2400,00 + (142,50 − 14,25 = 128,25) = 2528,25 CHF.
    expect(draft.totals).toMatchObject({
      subtotalBrutoCents: 254_250,
      totalDescuentoCents: 1_425,
      baseImponibleCents: 252_825,
      totalImpuestosCents: 0,
      importeTotalCents: 252_825,
    });
    // 2528,25 × 1,045 = 2642,021… → 2642,02 EUR.
    expect(draft.importeTotalMonedaBaseCents).toBe(264_202);
    expect(draft.lineas.map((l) => l.orden)).toEqual([1, 2]);
    expect(draft.requiereAprobacion).toBe(false);
    expect(draft.motivosAprobacion).toEqual([]);
  });

  it('sin plazo particular del cliente usa el plazo por defecto del emisor', () => {
    const draft = new FacturaBuilder()
      .forClient('c', null, 30)
      .withCurrency('EUR', 'EUR', null)
      .withDates({ fechaEmisionPrevista: bd('2026-01-31') })
      .withLines([line()])
      .build();
    expect(draft.fechaVencimiento).toBe('2026-03-02');
    expect(draft.fechaVencimientoPersonalizada).toBe(false);
  });

  it('misma divisa que la base: tasa identidad 1,000000 y equivalencia igual al total', () => {
    const draft = baseBuilder().build();
    expect(draft.tasaCambioMicrosSnapshot).toBe(1_000_000);
    expect(draft.tasaCambioHistoricaId).toBeNull();
    expect(draft.importeTotalMonedaBaseCents).toBe(draft.totals.importeTotalCents);
  });

  it('multidivisa sin tasa disponible: equivalencia nula (no dispara aprobación por importe)', () => {
    const draft = baseBuilder()
      .withCurrency('USD', 'EUR', null)
      .withLines([line({ precioUnitarioCents: 9_000_000, impuestoBps: 0 })])
      .build();
    expect(draft.importeTotalMonedaBaseCents).toBeNull();
    expect(draft.tasaCambioMicrosSnapshot).toBeNull();
    expect(draft.requiereAprobacion).toBe(false);
  });

  it('fromQuote y fromSubscription fijan trazabilidad y tipo', () => {
    expect(baseBuilder().fromQuote('pre-1').build()).toMatchObject({ presupuestoOrigenId: 'pre-1', tipo: 'PUNTUAL' });
    expect(baseBuilder().fromSubscription('sub-1').build()).toMatchObject({ suscripcionId: 'sub-1', tipo: 'RECURRENTE' });
  });

  it('422 sin líneas', () => {
    expect422(() => baseBuilder().withLines([]).build(), 'SIN_LINEAS');
  });

  it('422 si el centro de coste pertenece a otro cliente', () => {
    expect422(
      () => baseBuilder().withCostCenter({ id: 'cc', clienteId: 'otro-cliente', nombre: 'Ajeno', activo: true }).build(),
      'CENTRO_COSTE_OTRO_CLIENTE',
    );
  });

  it('422 si el centro de coste está inactivo', () => {
    expect422(() => baseBuilder().withCostCenter({ id: 'cc', clienteId: 'cliente-1', nombre: 'Cerrado', activo: false }).build(), 'CENTRO_COSTE_INACTIVO');
  });

  it('422 si la fecha de vencimiento es anterior a la emisión prevista', () => {
    expect422(
      () => baseBuilder().withDates({ fechaEmisionPrevista: bd('2026-12-01'), fechaVencimiento: bd('2026-11-30') }).build(),
      'VENCIMIENTO_ANTERIOR_EMISION',
    );
  });

  it('422 sin cliente, sin divisa válida o sin fechas', () => {
    expect422(() => new FacturaBuilder().withCurrency('EUR', 'EUR', null).withDates({ fechaEmisionPrevista: bd('2026-12-01') }).withLines([line()]).build(), 'CLIENTE_REQUERIDO');
    expect422(() => new FacturaBuilder().forClient('c', 30, 30).withDates({ fechaEmisionPrevista: bd('2026-12-01') }).withLines([line()]).build(), 'DIVISA_REQUERIDA');
    expect422(() => new FacturaBuilder().forClient('c', 30, 30).withCurrency('EUR', 'EUR', null).withLines([line()]).build(), 'FECHAS_REQUERIDAS');
  });
});

describe('FacturaBuilder — disparadores de aprobación (FR-49, RB-16)', () => {
  it('importe en moneda base 500001 céntimos dispara; el borde 500000 no', () => {
    const over = baseBuilder().withLines([line({ precioUnitarioCents: 500_001, impuestoBps: 0 })]).build();
    expect(over.importeTotalMonedaBaseCents).toBe(500_001);
    expect(over.requiereAprobacion).toBe(true);
    expect(over.motivosAprobacion).toHaveLength(1);
    expect(over.motivosAprobacion[0]).toMatch(/Importe elevado/);

    const edge = baseBuilder().withLines([line({ precioUnitarioCents: 500_000, impuestoBps: 0 })]).build();
    expect(edge.requiereAprobacion).toBe(false);
  });

  it('el importe se evalúa en moneda base: 4.800 CHF × 1,0625 = 5.100 EUR dispara aunque el total en CHF no supere 5.000', () => {
    const draft = baseBuilder()
      .withCurrency('CHF', 'EUR', { id: 'r', tasaMicros: rateMicros(1_062_500) })
      .withLines([line({ precioUnitarioCents: 480_000, impuestoBps: 0 })])
      .build();
    expect(draft.totals.importeTotalCents).toBe(480_000);
    expect(draft.importeTotalMonedaBaseCents).toBe(510_000);
    expect(draft.requiereAprobacion).toBe(true);
  });

  it('descuento en línea de 1501 bps dispara; el borde 1500 bps no', () => {
    const over = baseBuilder().withLines([line({ descuentoBps: 1_501 })]).build();
    expect(over.requiereAprobacion).toBe(true);
    expect(over.motivosAprobacion[0]).toMatch(/Descuento extraordinario/);
    expect(baseBuilder().withLines([line({ descuentoBps: 1_500 })]).build().requiereAprobacion).toBe(false);
  });

  it('fecha de vencimiento personalizada distinta del plazo del cliente dispara; igual al plazo, no', () => {
    const custom = baseBuilder().withDates({ fechaEmisionPrevista: bd('2026-12-01'), fechaVencimiento: bd('2027-02-15') }).build();
    expect(custom.fechaVencimientoPersonalizada).toBe(true);
    expect(custom.requiereAprobacion).toBe(true);
    expect(custom.motivosAprobacion[0]).toMatch(/vencimiento/);

    const same = baseBuilder().withDates({ fechaEmisionPrevista: bd('2026-12-01'), fechaVencimiento: bd('2026-12-31') }).build();
    expect(same.fechaVencimientoPersonalizada).toBe(false);
    expect(same.requiereAprobacion).toBe(false);
  });

  it('acumula los tres motivos y respeta umbrales configurados distintos', () => {
    const draft = baseBuilder()
      .withDates({ fechaEmisionPrevista: bd('2026-12-01'), fechaVencimiento: bd('2026-12-05') })
      .withLines([line({ precioUnitarioCents: 1_000_000, descuentoBps: 2_000 })])
      .build();
    expect(draft.motivosAprobacion).toHaveLength(3);

    const relaxed = baseBuilder()
      .withLines([line({ precioUnitarioCents: 1_000_000, descuentoBps: 2_000 })])
      .withApprovalThresholds({ ...DEFAULT_APPROVAL_THRESHOLDS, umbralAprobacionImporteCents: cents(99_999_999), umbralAprobacionDescuentoBps: basisPoints(2_500) })
      .build();
    expect(relaxed.requiereAprobacion).toBe(false);
  });

  it('evaluateInvoiceApprovalRequirement: el descuento total sobre el bruto se compara exactamente con BigInt', () => {
    const facts = { subtotalBrutoCents: 10_000, totalDescuentoCents: 1_501, maxDescuentoLineaBps: 0 };
    expect(hasExtraordinaryDiscount(facts, 1_500)).toBe(true);
    expect(hasExtraordinaryDiscount({ ...facts, totalDescuentoCents: 1_500 }, 1_500)).toBe(false);
    const result = evaluateInvoiceApprovalRequirement(
      { ...facts, importeTotalMonedaBaseCents: 8_499, fechaVencimientoPersonalizada: false },
      DEFAULT_APPROVAL_THRESHOLDS,
    );
    expect(result.codigos).toEqual(['DESCUENTO_EXTRAORDINARIO']);
  });
});

describe('Regla anti-autoaprobación (RB-07)', () => {
  const facts = (overrides: Partial<InvoiceApprovalFacts> = {}): InvoiceApprovalFacts => ({
    solicitadoPorUsuarioId: 'lucia',
    importeTotalCents: 10_000,
    importeTotalMonedaBaseCents: 10_000,
    subtotalBrutoCents: 10_000,
    totalDescuentoCents: 0,
    maxDescuentoLineaBps: 0,
    ...overrides,
  });

  it('bloquea al solicitante si el importe supera 50000 céntimos; permite el borde 50000', () => {
    expect(isForbiddenInvoiceSelfApproval(facts({ importeTotalMonedaBaseCents: 50_001 }), 'lucia', DEFAULT_APPROVAL_THRESHOLDS)).toBe(true);
    expect(isForbiddenInvoiceSelfApproval(facts({ importeTotalMonedaBaseCents: 50_000 }), 'lucia', DEFAULT_APPROVAL_THRESHOLDS)).toBe(false);
  });

  it('bloquea al solicitante con descuento extraordinario aunque el importe sea pequeño', () => {
    expect(isForbiddenInvoiceSelfApproval(facts({ maxDescuentoLineaBps: 2_000, totalDescuentoCents: 2_000 }), 'lucia', DEFAULT_APPROVAL_THRESHOLDS)).toBe(
      true,
    );
  });

  it('sin conversión a moneda base usa el importe en divisa original', () => {
    expect(isForbiddenInvoiceSelfApproval(facts({ importeTotalMonedaBaseCents: null, importeTotalCents: 60_000 }), 'lucia', DEFAULT_APPROVAL_THRESHOLDS)).toBe(
      true,
    );
  });

  it('permite la aprobación por un Administrador distinto del solicitante', () => {
    expect(
      isForbiddenInvoiceSelfApproval(facts({ importeTotalMonedaBaseCents: 900_000, maxDescuentoLineaBps: 5_000 }), 'carlos', DEFAULT_APPROVAL_THRESHOLDS),
    ).toBe(false);
    expect(isForbiddenInvoiceSelfApproval(facts({ solicitadoPorUsuarioId: null, importeTotalMonedaBaseCents: 900_000 }), 'carlos', DEFAULT_APPROVAL_THRESHOLDS)).toBe(
      false,
    );
  });
});
