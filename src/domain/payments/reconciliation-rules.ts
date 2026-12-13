import { ConflictError, UnprocessableEntityError } from '../../shared/errors';
import { addCents, cents, subtractCents } from '../../shared/money';
import type { EstadoConciliacion } from '../../shared/payments';
import type { EstadoFactura } from '../billing/factura-state';

/**
 * Reglas puras de conciliación manual y reversión/desvinculación auditada (`FR-11`, `FR-64`, `RB-22`, `RB-24`, `NFR-39`).
 * Cero coma flotante: toda la aritmética usa céntimos enteros vía `src/shared/money.ts`.
 */

const RECONCILABLE_INVOICE_STATES: ReadonlySet<EstadoFactura> = new Set<EstadoFactura>(['EMITIDA', 'VENCIDA']);
const REVERTIBLE_INVOICE_STATES: ReadonlySet<EstadoFactura> = new Set<EstadoFactura>(['EMITIDA', 'VENCIDA', 'PAGADA']);

export interface ManualAllocationInput {
  readonly facturaId: string;
  readonly importeImputadoCents: number;
}

export interface TargetInvoiceForManualReconciliation {
  readonly facturaId: string;
  readonly numeroFactura: string | null;
  readonly clienteId: string;
  readonly estado: EstadoFactura;
  readonly divisa: string;
  readonly importeTotalCents: number;
  readonly saldoPendienteCents: number;
}

export interface ComputedAllocationOutcome {
  readonly facturaId: string;
  readonly clienteId: string;
  readonly importeImputadoCents: number;
  readonly saldoAnteriorCents: number;
  readonly nuevoSaldoPendienteCents: number;
  readonly quedaPagada: boolean;
}

export interface ManualReconciliationPlan {
  readonly totalAImputarCents: number;
  readonly nuevoImporteImputadoEventoCents: number;
  readonly nuevoImporteDisponibleEventoCents: number;
  readonly imputaciones: readonly ComputedAllocationOutcome[];
}

export function computeAvailablePaymentAmountCents(importeCents: number, importeImputadoCents: number): number {
  const available = subtractCents(cents(importeCents), cents(importeImputadoCents));
  return available < 0 ? 0 : available;
}

/**
 * Valida una operación de conciliación manual sobre uno o varios documentos y calcula los nuevos saldos al céntimo.
 */
export function buildManualReconciliationPlan(params: {
  eventImporteCents: number;
  eventImporteImputadoCents: number;
  eventDivisa: string;
  allocations: readonly ManualAllocationInput[];
  invoicesById: ReadonlyMap<string, TargetInvoiceForManualReconciliation>;
}): ManualReconciliationPlan {
  const { eventImporteCents, eventImporteImputadoCents, eventDivisa, allocations, invoicesById } = params;

  if (allocations.length === 0) {
    throw new UnprocessableEntityError('Debe indicar al menos una factura a conciliar.', {
      details: { rule: 'EMPTY_ALLOCATIONS' },
    });
  }

  const disponible = computeAvailablePaymentAmountCents(eventImporteCents, eventImporteImputadoCents);
  if (disponible <= 0) {
    throw new UnprocessableEntityError('El movimiento de cobro ya ha sido imputado en su totalidad y no tiene saldo disponible.', {
      details: { rule: 'NO_AVAILABLE_PAYMENT_AMOUNT', importeDisponibleCents: 0 },
    });
  }

  const seen = new Set<string>();
  const outcomes: ComputedAllocationOutcome[] = [];
  let totalAImputar = cents(0);

  for (const alloc of allocations) {
    if (seen.has(alloc.facturaId)) {
      throw new UnprocessableEntityError('No se puede repetir la misma factura en la conciliación manual.', {
        details: { rule: 'DUPLICATE_INVOICE_ALLOCATION', facturaId: alloc.facturaId },
      });
    }
    seen.add(alloc.facturaId);

    if (!Number.isSafeInteger(alloc.importeImputadoCents) || alloc.importeImputadoCents <= 0) {
      throw new UnprocessableEntityError('El importe imputado debe ser un entero en céntimos mayor que cero.', {
        details: { rule: 'INVALID_ALLOCATION_AMOUNT', facturaId: alloc.facturaId },
      });
    }

    const invoice = invoicesById.get(alloc.facturaId);
    if (invoice === undefined) {
      throw new UnprocessableEntityError(`La factura ${alloc.facturaId} no está disponible para conciliación.`, {
        details: { rule: 'INVOICE_NOT_FOUND', facturaId: alloc.facturaId },
      });
    }

    if (!RECONCILABLE_INVOICE_STATES.has(invoice.estado)) {
      throw new UnprocessableEntityError(
        `La factura ${invoice.numeroFactura ?? invoice.facturaId} está en estado ${invoice.estado} y solo pueden conciliarse facturas EMITIDA o VENCIDA (RB-22).`,
        {
          details: { rule: 'INVOICE_NOT_RECONCILABLE', facturaId: invoice.facturaId, estado: invoice.estado },
        },
      );
    }

    if (invoice.divisa.toUpperCase() !== eventDivisa.toUpperCase()) {
      throw new UnprocessableEntityError(
        `La divisa de la factura ${invoice.numeroFactura ?? invoice.facturaId} (${invoice.divisa}) no coincide con la divisa del cobro (${eventDivisa}).`,
        {
          details: { rule: 'CURRENCY_MISMATCH', facturaDivisa: invoice.divisa, cobroDivisa: eventDivisa },
        },
      );
    }

    if (invoice.saldoPendienteCents <= 0) {
      throw new UnprocessableEntityError(
        `La factura ${invoice.numeroFactura ?? invoice.facturaId} no tiene saldo pendiente que conciliar.`,
        {
          details: { rule: 'INVOICE_NO_PENDING_BALANCE', facturaId: invoice.facturaId },
        },
      );
    }

    if (alloc.importeImputadoCents > invoice.saldoPendienteCents) {
      throw new UnprocessableEntityError(
        `El importe imputado supera el saldo pendiente de la factura ${invoice.numeroFactura ?? invoice.facturaId}.`,
        {
          details: {
            rule: 'ALLOCATION_EXCEEDS_INVOICE_BALANCE',
            facturaId: invoice.facturaId,
            importeImputadoCents: alloc.importeImputadoCents,
            saldoPendienteCents: invoice.saldoPendienteCents,
          },
        },
      );
    }

    const nuevoSaldo = subtractCents(cents(invoice.saldoPendienteCents), cents(alloc.importeImputadoCents));
    totalAImputar = addCents(totalAImputar, cents(alloc.importeImputadoCents));

    outcomes.push({
      facturaId: invoice.facturaId,
      clienteId: invoice.clienteId,
      importeImputadoCents: alloc.importeImputadoCents,
      saldoAnteriorCents: invoice.saldoPendienteCents,
      nuevoSaldoPendienteCents: nuevoSaldo,
      quedaPagada: nuevoSaldo === 0,
    });
  }

  if (totalAImputar > disponible) {
    throw new UnprocessableEntityError(
      'La suma de importes imputados supera el saldo disponible del movimiento de cobro.',
      {
        details: {
          rule: 'ALLOCATION_EXCEEDS_PAYMENT_AVAILABLE',
          totalAImputarCents: totalAImputar,
          importeDisponibleCents: disponible,
        },
      },
    );
  }

  const nuevoImporteImputadoEventoCents = addCents(cents(eventImporteImputadoCents), totalAImputar);
  const nuevoImporteDisponibleEventoCents = subtractCents(cents(eventImporteCents), nuevoImporteImputadoEventoCents);

  return {
    totalAImputarCents: totalAImputar,
    nuevoImporteImputadoEventoCents,
    nuevoImporteDisponibleEventoCents,
    imputaciones: outcomes,
  };
}

export interface ReconciliationRevertCalculation {
  readonly nuevoSaldoPendienteFacturaCents: number;
  readonly nuevoImporteImputadoEventoCents: number;
  readonly facturaEstabaPagada: boolean;
}

/**
 * Valida la reversión o desvinculación de una conciliación activa (`NFR-39`).
 * Nunca permite eliminar físicamente el registro; recalcula saldo pendiente de factura e importe imputado del cobro.
 */
export function calculateReconciliationRevert(params: {
  reconciliationEstado: EstadoConciliacion;
  reconciliationImporteCents: number;
  invoiceEstado: EstadoFactura;
  invoiceImporteTotalCents: number;
  invoiceSaldoPendienteCents: number;
  eventImporteImputadoCents: number;
}): ReconciliationRevertCalculation {
  if (params.reconciliationEstado !== 'ACTIVA') {
    throw new ConflictError(`La conciliación ya se encuentra en estado ${params.reconciliationEstado} y no puede revertirse de nuevo.`, {
      details: { rule: 'RECONCILIATION_NOT_ACTIVE', estado: params.reconciliationEstado },
    });
  }

  if (!REVERTIBLE_INVOICE_STATES.has(params.invoiceEstado)) {
    throw new UnprocessableEntityError(
      `No se puede revertir una conciliación asociada a una factura en estado ${params.invoiceEstado}.`,
      {
        details: { rule: 'INVOICE_STATE_BLOCKS_REVERT', estado: params.invoiceEstado },
      },
    );
  }

  const nuevoSaldo = addCents(cents(params.invoiceSaldoPendienteCents), cents(params.reconciliationImporteCents));
  if (nuevoSaldo > params.invoiceImporteTotalCents) {
    throw new UnprocessableEntityError(
      'El saldo pendiente resultante superaría el importe total original de la factura (verifique si existen rectificativas posteriores).',
      {
        details: {
          rule: 'REVERTED_BALANCE_EXCEEDS_TOTAL',
          nuevoSaldoPendienteFacturaCents: nuevoSaldo,
          importeTotalCents: params.invoiceImporteTotalCents,
        },
      },
    );
  }

  const nuevoImporteImputadoEvento = subtractCents(
    cents(params.eventImporteImputadoCents),
    cents(params.reconciliationImporteCents),
  );
  if (nuevoImporteImputadoEvento < 0) {
    throw new UnprocessableEntityError(
      'Inconsistencia interna: el importe a liberar supera el importe imputado del movimiento de cobro.',
      {
        details: { rule: 'REVERT_EXCEEDS_EVENT_ALLOCATED' },
      },
    );
  }

  return {
    nuevoSaldoPendienteFacturaCents: nuevoSaldo,
    nuevoImporteImputadoEventoCents: nuevoImporteImputadoEvento,
    facturaEstabaPagada: params.invoiceEstado === 'PAGADA',
  };
}
