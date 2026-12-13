import { describe, expect, it } from 'vitest';
import {
  assertInvoiceEligibleForBadDebt,
  convertBadDebtToBaseCurrency,
  isForbiddenBadDebtSelfApproval,
} from '../../src/domain/payments/bad-debt-rules';
import {
  assertIncidentCanPauseReminders,
  assertIncidentResolution,
  assertIncidentTransition,
  assertValidIncidentReviewDate,
  canTransitionIncidentState,
} from '../../src/domain/payments/incident-rules';
import {
  extractInvoiceNumberFromText,
  parseSettledAtToUtcBusinessDate,
  type NormalizedPaymentEvent,
} from '../../src/domain/payments/payment-event-adapter';
import {
  buildManualReconciliationPlan,
  calculateReconciliationRevert,
  type TargetInvoiceForManualReconciliation,
} from '../../src/domain/payments/reconciliation-rules';
import {
  ConciliacionExactaStrategy,
  ConciliacionPorReferenciaStrategy,
  ConciliacionStrategyChain,
  resolveAmbiguousAlertRouting,
  type OpenInvoiceCandidate,
} from '../../src/domain/payments/reconciliation-strategy';
import { BankTransferPaymentAdapter } from '../../src/infrastructure/simulators/bank-transfer-payment-adapter';
import { SimulatedGatewayAdapter } from '../../src/infrastructure/simulators/simulated-gateway-adapter';
import { parseBusinessDate } from '../../src/shared/datetime';
import { ConflictError, UnprocessableEntityError } from '../../src/shared/errors';

const bd = parseBusinessDate;

function makeCandidate(overrides: Partial<OpenInvoiceCandidate> = {}): OpenInvoiceCandidate {
  return {
    facturaId: 'inv-1',
    numeroFactura: 'FAC-2026-000001',
    clienteId: 'cli-1',
    clienteNombre: 'Norte Solar Energía S.L.',
    clienteIdFiscalNormalizado: 'B29000101',
    responsableUsuarioId: 'lector-1',
    estado: 'EMITIDA',
    divisa: 'EUR',
    importeTotalCents: 163_350,
    saldoPendienteCents: 163_350,
    fechaVencimiento: bd('2026-12-15'),
    ...overrides,
  };
}

function makeNormalizedEvent(overrides: Partial<NormalizedPaymentEvent> = {}): NormalizedPaymentEvent {
  return {
    origenPago: 'BANK_TRANSFER',
    referenciaTransaccion: 'SEPA-2026-0001',
    referenciaFacturaRecibida: 'FAC-2026-000001',
    concepto: 'Transferencia FAC-2026-000001',
    ordenanteNombre: 'Norte Solar Energía S.L.',
    ordenanteIdFiscal: 'B29000101',
    fechaCobro: bd('2026-12-11'),
    importeCents: 163_350,
    divisa: 'EUR',
    payloadOrigen: {},
    ...overrides,
  };
}

describe('Patrón Adapter — BankTransferPaymentAdapter y SimulatedGatewayAdapter', () => {
  const bankAdapter = new BankTransferPaymentAdapter();
  const gatewayAdapter = new SimulatedGatewayAdapter();

  it('normaliza campos heterogéneos y extrae el número de factura desde el concepto si no llega explícito', () => {
    const fromBank = bankAdapter.adapt({
      provider: 'BANK_TRANSFER',
      referenciaBanco: '  SEPA-998877  ',
      fechaValor: '2026-12-11',
      importeCentimos: 163_350,
      moneda: 'eur',
      concepto: 'Abono transferencia fac-2026-000001 correspondiente a noviembre',
      ordenanteNombre: 'Norte Solar',
      ordenanteIdFiscal: 'B-29000101',
    });

    expect(fromBank.origenPago).toBe('BANK_TRANSFER');
    expect(fromBank.referenciaTransaccion).toBe('SEPA-998877');
    expect(fromBank.referenciaFacturaRecibida).toBe('FAC-2026-000001');
    expect(fromBank.ordenanteIdFiscal).toBe('B29000101');
    expect(fromBank.divisa).toBe('EUR');
    expect(fromBank.importeCents).toBe(163_350);
    expect(fromBank.fechaCobro).toBe('2026-12-11');

    const fromGateway = gatewayAdapter.adapt({
      provider: 'PAYMENT_GATEWAY',
      transactionId: 'TXN-554433',
      settledAt: '2026-12-11',
      amountCents: 50_000,
      currency: 'CHF',
      description: 'Card settlement for FAC-2026-000002',
      payerName: 'Helvetia Cloud',
      payerTaxId: 'CHE-100.200.300',
    });

    expect(fromGateway.origenPago).toBe('PAYMENT_GATEWAY');
    expect(fromGateway.referenciaFacturaRecibida).toBe('FAC-2026-000002');
    expect(fromGateway.ordenanteIdFiscal).toBe('CHE100200300');
    expect(fromGateway.divisa).toBe('CHF');
    expect(extractInvoiceNumberFromText('Sin número de factura')).toBeNull();
  });

  it('convierte settledAt ISO-8601 con zona horaria a BusinessDate UTC sin desplazamiento local (NFR-50)', () => {
    // 2026-12-10 23:30 en UTC-02:00 corresponde a 2026-12-11 01:30Z -> BusinessDate 2026-12-11.
    expect(parseSettledAtToUtcBusinessDate('2026-12-10T23:30:00-02:00')).toBe('2026-12-11');
    // 2026-12-11 00:30 en UTC+02:00 corresponde a 2026-12-10 22:30Z -> BusinessDate 2026-12-10.
    expect(parseSettledAtToUtcBusinessDate('2026-12-11T00:30:00+02:00')).toBe('2026-12-10');

    const adapted = gatewayAdapter.adapt({
      provider: 'PAYMENT_GATEWAY',
      transactionId: 'TXN-TZ-01',
      settledAt: '2026-12-10T23:30:00-02:00',
      amountCents: 10_000,
      currency: 'EUR',
      description: 'Settlement UTC test',
    });
    expect(adapted.fechaCobro).toBe('2026-12-11');
  });
});

describe('Patrón Strategy — ConciliacionPorReferenciaStrategy, ConciliacionExactaStrategy y ConciliacionStrategyChain', () => {
  const byRef = new ConciliacionPorReferenciaStrategy();
  const exact = new ConciliacionExactaStrategy();
  const chain = new ConciliacionStrategyChain([byRef, exact]);

  it('referencia exacta + importe igual al saldo → EXACT_MATCH', () => {
    const inv = makeCandidate({ saldoPendienteCents: 163_350 });
    const decision = chain.evaluate(makeNormalizedEvent({ importeCents: 163_350 }), [inv]);
    expect(decision).toMatchObject({
      kind: 'EXACT_MATCH',
      strategyName: 'ConciliacionPorReferenciaStrategy',
      importeImputadoCents: 163_350,
    });
  });

  it('referencia exacta + pago parcial (1 céntimo menos) → PARTIAL_PAYMENT con saldoRestanteCents = 1 (RB-24, Q-04)', () => {
    const inv = makeCandidate({ saldoPendienteCents: 163_350 });
    const decision = chain.evaluate(makeNormalizedEvent({ importeCents: 163_349 }), [inv]);
    expect(decision).toMatchObject({
      kind: 'PARTIAL_PAYMENT',
      importeImputadoCents: 163_349,
      saldoRestanteCents: 1,
    });
  });

  it('referencia exacta + sobrepago (1 céntimo más) → OVERPAYMENT con excesoCents = 1 (FR-64, Q-04)', () => {
    const inv = makeCandidate({ saldoPendienteCents: 163_350 });
    const decision = chain.evaluate(makeNormalizedEvent({ importeCents: 163_351 }), [inv]);
    expect(decision).toMatchObject({
      kind: 'OVERPAYMENT',
      excesoCents: 1,
    });
  });

  it('referencia exacta + divisa distinta (USD vs EUR) → AMBIGUOUS (jamás cruza divisas)', () => {
    const inv = makeCandidate({ divisa: 'EUR', saldoPendienteCents: 163_350 });
    const decision = chain.evaluate(makeNormalizedEvent({ divisa: 'USD', importeCents: 163_350 }), [inv]);
    expect(decision.kind).toBe('AMBIGUOUS');
    if (decision.kind === 'AMBIGUOUS') {
      expect(decision.candidatos).toHaveLength(1);
    }
  });

  it('sin referencia + 1 única factura abierta con importe exacto → EXACT_MATCH vía ConciliacionExactaStrategy', () => {
    const inv = makeCandidate({ saldoPendienteCents: 80_000 });
    const decision = chain.evaluate(
      makeNormalizedEvent({ referenciaFacturaRecibida: null, ordenanteIdFiscal: null, importeCents: 80_000 }),
      [inv],
    );
    expect(decision).toMatchObject({
      kind: 'EXACT_MATCH',
      strategyName: 'ConciliacionExactaStrategy',
      importeImputadoCents: 80_000,
    });
  });

  it('sin referencia + 2 facturas abiertas con el mismo importe exacto → AMBIGUOUS con ambos candidatos (RB-23)', () => {
    const inv1 = makeCandidate({ facturaId: 'inv-1', numeroFactura: 'FAC-2026-000010', saldoPendienteCents: 50_000 });
    const inv2 = makeCandidate({
      facturaId: 'inv-2',
      numeroFactura: 'FAC-2026-000011',
      clienteId: 'cli-2',
      clienteIdFiscalNormalizado: 'A28000202',
      saldoPendienteCents: 50_000,
    });
    const decision = chain.evaluate(
      makeNormalizedEvent({ referenciaFacturaRecibida: null, ordenanteIdFiscal: null, importeCents: 50_000 }),
      [inv1, inv2],
    );
    expect(decision.kind).toBe('AMBIGUOUS');
    if (decision.kind === 'AMBIGUOUS') {
      expect(decision.candidatos.map((c) => c.facturaId)).toEqual(['inv-1', 'inv-2']);
    }
  });

  it('sin referencia + 2 facturas mismo importe pero ordenanteIdFiscal coincide con una sola → EXACT_MATCH', () => {
    const inv1 = makeCandidate({ facturaId: 'inv-1', clienteIdFiscalNormalizado: 'B29000101', saldoPendienteCents: 50_000 });
    const inv2 = makeCandidate({ facturaId: 'inv-2', clienteIdFiscalNormalizado: 'A28000202', saldoPendienteCents: 50_000 });
    const decision = chain.evaluate(
      makeNormalizedEvent({ referenciaFacturaRecibida: null, ordenanteIdFiscal: 'A28000202', importeCents: 50_000 }),
      [inv1, inv2],
    );
    expect(decision).toMatchObject({
      kind: 'EXACT_MATCH',
      strategyName: 'ConciliacionExactaStrategy',
      factura: { facturaId: 'inv-2' },
    });
  });

  it('sin referencia + 0 coincidencias → AMBIGUOUS sin candidatos', () => {
    const decision = chain.evaluate(
      makeNormalizedEvent({ referenciaFacturaRecibida: null, divisa: 'GBP', importeCents: 99_999 }),
      [makeCandidate({ divisa: 'EUR', saldoPendienteCents: 50_000 })],
    );
    expect(decision.kind).toBe('AMBIGUOUS');
    if (decision.kind === 'AMBIGUOUS') {
      expect(decision.candidatos).toEqual([]);
    }
  });
});

describe('Regla Q-09 — resolveAmbiguousAlertRouting', () => {
  it('2 candidatos con el mismo responsableUsuarioId → RESPONSABLE_CARTERA', () => {
    const res = resolveAmbiguousAlertRouting([
      makeCandidate({ facturaId: 'f1', responsableUsuarioId: 'lector-1' }),
      makeCandidate({ facturaId: 'f2', responsableUsuarioId: 'lector-1' }),
    ]);
    expect(res).toEqual({ enrutamiento: 'RESPONSABLE_CARTERA', responsableUsuarioId: 'lector-1' });
  });

  it('2 candidatos de carteras distintas → BANDEJA_ADMINISTRACION', () => {
    const res = resolveAmbiguousAlertRouting([
      makeCandidate({ facturaId: 'f1', responsableUsuarioId: 'lector-1' }),
      makeCandidate({ facturaId: 'f2', responsableUsuarioId: 'lector-2' }),
    ]);
    expect(res).toEqual({ enrutamiento: 'BANDEJA_ADMINISTRACION', responsableUsuarioId: null });
  });

  it('1 candidato sin responsable (null) o 0 candidatos → BANDEJA_ADMINISTRACION', () => {
    expect(resolveAmbiguousAlertRouting([makeCandidate({ responsableUsuarioId: null })])).toEqual({
      enrutamiento: 'BANDEJA_ADMINISTRACION',
      responsableUsuarioId: null,
    });
    expect(resolveAmbiguousAlertRouting([])).toEqual({
      enrutamiento: 'BANDEJA_ADMINISTRACION',
      responsableUsuarioId: null,
    });
  });
});

describe('Reglas de conciliación manual y reversión (NFR-39)', () => {
  const invoices = new Map<string, TargetInvoiceForManualReconciliation>([
    [
      'f1',
      {
        facturaId: 'f1',
        numeroFactura: 'FAC-2026-000001',
        clienteId: 'c1',
        estado: 'EMITIDA',
        divisa: 'EUR',
        importeTotalCents: 100_000,
        saldoPendienteCents: 60_000,
      },
    ],
    [
      'f2',
      {
        facturaId: 'f2',
        numeroFactura: 'FAC-2026-000002',
        clienteId: 'c1',
        estado: 'VENCIDA',
        divisa: 'EUR',
        importeTotalCents: 50_000,
        saldoPendienteCents: 40_000,
      },
    ],
  ]);

  it('calcula imputación multi-factura exacta al céntimo', () => {
    const plan = buildManualReconciliationPlan({
      eventImporteCents: 100_000,
      eventImporteImputadoCents: 0,
      eventDivisa: 'EUR',
      allocations: [
        { facturaId: 'f1', importeImputadoCents: 60_000 },
        { facturaId: 'f2', importeImputadoCents: 30_000 },
      ],
      invoicesById: invoices,
    });
    expect(plan.totalAImputarCents).toBe(90_000);
    expect(plan.nuevoImporteDisponibleEventoCents).toBe(10_000);
    expect(plan.imputaciones[0]).toMatchObject({ nuevoSaldoPendienteCents: 0, quedaPagada: true });
    expect(plan.imputaciones[1]).toMatchObject({ nuevoSaldoPendienteCents: 10_000, quedaPagada: false });
  });

  it('rechaza imputación que exceda importeDisponibleCents o saldoPendienteCents (422)', () => {
    expect(() =>
      buildManualReconciliationPlan({
        eventImporteCents: 50_000,
        eventImporteImputadoCents: 10_000,
        eventDivisa: 'EUR',
        allocations: [{ facturaId: 'f1', importeImputadoCents: 40_001 }],
        invoicesById: invoices,
      }),
    ).toThrow(UnprocessableEntityError);

    expect(() =>
      buildManualReconciliationPlan({
        eventImporteCents: 200_000,
        eventImporteImputadoCents: 0,
        eventDivisa: 'EUR',
        allocations: [{ facturaId: 'f1', importeImputadoCents: 60_001 }],
        invoicesById: invoices,
      }),
    ).toThrow(UnprocessableEntityError);
  });

  it('calculateReconciliationRevert rechaza conciliaciones ya revertidas (409) y recalcula saldos exactos', () => {
    expect(() =>
      calculateReconciliationRevert({
        reconciliationEstado: 'REVERTIDA',
        reconciliationImporteCents: 10_000,
        invoiceEstado: 'PAGADA',
        invoiceImporteTotalCents: 10_000,
        invoiceSaldoPendienteCents: 0,
        eventImporteImputadoCents: 10_000,
      }),
    ).toThrow(ConflictError);

    const calc = calculateReconciliationRevert({
      reconciliationEstado: 'ACTIVA',
      reconciliationImporteCents: 60_000,
      invoiceEstado: 'PAGADA',
      invoiceImporteTotalCents: 100_000,
      invoiceSaldoPendienteCents: 0,
      eventImporteImputadoCents: 100_000,
    });
    expect(calc).toEqual({
      nuevoSaldoPendienteFacturaCents: 60_000,
      nuevoImporteImputadoEventoCents: 40_000,
      facturaEstabaPagada: true,
    });
  });
});

describe('Reglas de Incidencias e Incobrables (FR-61, FR-62, RB-07)', () => {
  it('matriz de transiciones de EstadoIncidencia y validación de fechas', () => {
    expect(canTransitionIncidentState('ABIERTA', 'EN_REVISION')).toBe(true);
    expect(canTransitionIncidentState('ABIERTA', 'RESUELTA')).toBe(true);
    expect(canTransitionIncidentState('EN_REVISION', 'RESUELTA')).toBe(true);
    expect(canTransitionIncidentState('RESUELTA', 'CERRADA')).toBe(true);
    expect(canTransitionIncidentState('CERRADA', 'EN_REVISION')).toBe(true);
    expect(canTransitionIncidentState('CERRADA', 'ABIERTA')).toBe(false);
    expect(canTransitionIncidentState('CERRADA', 'RESUELTA')).toBe(false);
    expect(canTransitionIncidentState('RESUELTA', 'ABIERTA')).toBe(false);
    expect(canTransitionIncidentState('EN_REVISION', 'ABIERTA')).toBe(true);
    expect(canTransitionIncidentState('RESUELTA', 'EN_REVISION')).toBe(true);
    // Ninguna incidencia abierta o en revisión se cierra en un paso (sin resolución registrada).
    expect(canTransitionIncidentState('ABIERTA', 'CERRADA')).toBe(false);
    expect(canTransitionIncidentState('EN_REVISION', 'CERRADA')).toBe(false);
    expect(() => assertIncidentTransition('ABIERTA', 'CERRADA')).toThrow(UnprocessableEntityError);

    // Resolución (POST /resolve): solo desde ABIERTA/EN_REVISION; cierre directo = → RESUELTA → CERRADA.
    expect(assertIncidentResolution('ABIERTA', false)).toBe('RESUELTA');
    expect(assertIncidentResolution('EN_REVISION', false)).toBe('RESUELTA');
    expect(assertIncidentResolution('ABIERTA', true)).toBe('CERRADA');
    expect(assertIncidentResolution('EN_REVISION', true)).toBe('CERRADA');
    for (const from of ['RESUELTA', 'CERRADA'] as const) {
      for (const cerrar of [false, true]) {
        expect(() => assertIncidentResolution(from, cerrar)).toThrow(UnprocessableEntityError);
      }
    }

    expect(() => assertIncidentTransition('CERRADA', 'ABIERTA')).toThrow(UnprocessableEntityError);
    expect(() => assertValidIncidentReviewDate(bd('2026-12-10'), bd('2026-12-09'))).toThrow(UnprocessableEntityError);
    expect(() => assertIncidentCanPauseReminders(null)).toThrow(UnprocessableEntityError);
  });

  it('isForbiddenBadDebtSelfApproval aplica RB-07 por encima del umbral y permite <= umbral u otro admin', () => {
    expect(isForbiddenBadDebtSelfApproval({ solicitadoPorUsuarioId: 'admin-1', importeMonedaBaseCents: 50_001 }, 'admin-1', 50_000)).toBe(true);
    expect(isForbiddenBadDebtSelfApproval({ solicitadoPorUsuarioId: 'admin-1', importeMonedaBaseCents: 50_000 }, 'admin-1', 50_000)).toBe(false);
    expect(isForbiddenBadDebtSelfApproval({ solicitadoPorUsuarioId: 'admin-1', importeMonedaBaseCents: 200_000 }, 'admin-2', 50_000)).toBe(false);

    expect(convertBadDebtToBaseCurrency(100_000, 1_045_000)).toBe(104_500);
    expect(() => assertInvoiceEligibleForBadDebt('PAGADA', 0)).toThrow(UnprocessableEntityError);
    expect(() => assertInvoiceEligibleForBadDebt('BORRADOR', 50_000)).toThrow(UnprocessableEntityError);
    expect(() => assertInvoiceEligibleForBadDebt('EMITIDA', 50_000)).not.toThrow();
  });
});
