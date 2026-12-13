import type { BusinessDate } from '../../shared/datetime';
import { cents, subtractCents } from '../../shared/money';
import { normalizeTaxId, type NormalizedPaymentEvent } from './payment-event-adapter';

/**
 * Patrón **Strategy** — Motor determinista de conciliación de cobros (`FR-63`, `FR-64`, `FR-65`, `RB-23`, `RB-24`, `Q-04`, `Q-09`).
 *
 * Encapsula estrategias intercambiables de emparejamiento y la regla de enrutamiento de cobros ambiguos
 * en lógica pura sin dependencias de HTTP ni D1.
 */

export interface OpenInvoiceCandidate {
  readonly facturaId: string;
  readonly numeroFactura: string;
  readonly clienteId: string;
  readonly clienteNombre: string;
  readonly clienteIdFiscalNormalizado: string | null;
  readonly responsableUsuarioId: string | null;
  readonly estado: 'EMITIDA' | 'VENCIDA';
  readonly divisa: string;
  readonly importeTotalCents: number;
  readonly saldoPendienteCents: number;
  readonly fechaVencimiento: BusinessDate;
}

export type ReconciliationDecision =
  | {
      readonly kind: 'EXACT_MATCH';
      readonly strategyName: string;
      readonly factura: OpenInvoiceCandidate;
      readonly importeImputadoCents: number;
    }
  | {
      readonly kind: 'PARTIAL_PAYMENT';
      readonly strategyName: string;
      readonly factura: OpenInvoiceCandidate;
      readonly importeImputadoCents: number;
      readonly saldoRestanteCents: number;
    }
  | {
      readonly kind: 'OVERPAYMENT';
      readonly strategyName: string;
      readonly factura: OpenInvoiceCandidate;
      readonly excesoCents: number;
    }
  | {
      readonly kind: 'AMBIGUOUS';
      readonly strategyName: string;
      readonly motivo: string;
      readonly candidatos: readonly OpenInvoiceCandidate[];
    }
  | {
      readonly kind: 'NO_MATCH';
      readonly strategyName: string;
    };

export interface IConciliacionStrategy {
  readonly name: string;
  evaluate(event: NormalizedPaymentEvent, openInvoices: readonly OpenInvoiceCandidate[]): ReconciliationDecision;
}

/**
 * Estrategia 1: conciliación por referencia inequívoca de número de factura (`FR-63`, `FR-64`, `RB-24`, `Q-04`).
 * - Si coincide referencia y divisa:
 *   - `importe === saldo` → `EXACT_MATCH`
 *   - `importe < saldo` → `PARTIAL_PAYMENT` (imputación parcial sin marcar `PAGADA`)
 *   - `importe > saldo` → `OVERPAYMENT` (retiene el movimiento en discrepancia sin marcar `PAGADA`)
 * - Si coincide referencia pero difiere la divisa → `AMBIGUOUS` (jamás convierte divisas automáticamente).
 */
export class ConciliacionPorReferenciaStrategy implements IConciliacionStrategy {
  readonly name = 'ConciliacionPorReferenciaStrategy';

  evaluate(event: NormalizedPaymentEvent, openInvoices: readonly OpenInvoiceCandidate[]): ReconciliationDecision {
    if (event.referenciaFacturaRecibida === null) {
      return { kind: 'NO_MATCH', strategyName: this.name };
    }

    const refUpper = event.referenciaFacturaRecibida.trim().toUpperCase();
    const matches = openInvoices.filter(
      (inv) => inv.saldoPendienteCents > 0 && inv.numeroFactura.toUpperCase() === refUpper,
    );

    if (matches.length === 0) {
      return { kind: 'NO_MATCH', strategyName: this.name };
    }

    if (matches.length > 1) {
      return {
        kind: 'AMBIGUOUS',
        strategyName: this.name,
        motivo: `Existen múltiples facturas abiertas coincidentes con la referencia ${refUpper}.`,
        candidatos: matches,
      };
    }

    const factura = matches[0]!;
    if (factura.divisa.toUpperCase() !== event.divisa.toUpperCase()) {
      return {
        kind: 'AMBIGUOUS',
        strategyName: this.name,
        motivo: `La factura ${factura.numeroFactura} está emitida en ${factura.divisa} y el cobro recibido está en ${event.divisa}: no se concilia automáticamente entre divisas distintas.`,
        candidatos: [factura],
      };
    }

    const importe = cents(event.importeCents);
    const saldo = cents(factura.saldoPendienteCents);

    if (importe === saldo) {
      return {
        kind: 'EXACT_MATCH',
        strategyName: this.name,
        factura,
        importeImputadoCents: importe,
      };
    }

    if (importe < saldo) {
      return {
        kind: 'PARTIAL_PAYMENT',
        strategyName: this.name,
        factura,
        importeImputadoCents: importe,
        saldoRestanteCents: subtractCents(saldo, importe),
      };
    }

    return {
      kind: 'OVERPAYMENT',
      strategyName: this.name,
      factura,
      excesoCents: subtractCents(importe, saldo),
    };
  }
}

/**
 * Estrategia 2: conciliación por coincidencia exacta de divisa e importe pendiente (`FR-63`, `RB-23`).
 * - Refina opcionalmente por `ordenanteIdFiscal` normalizado si reduce a un subconjunto no vacío.
 * - Solo concilia automáticamente si existe exactamente 1 factura candidata.
 * - Si existen >= 2 candidatos, retiene en `AMBIGUOUS` sin asignar jamás por azar (`RB-23`).
 */
export class ConciliacionExactaStrategy implements IConciliacionStrategy {
  readonly name = 'ConciliacionExactaStrategy';

  evaluate(event: NormalizedPaymentEvent, openInvoices: readonly OpenInvoiceCandidate[]): ReconciliationDecision {
    const eventCurrency = event.divisa.toUpperCase();
    const byAmount = openInvoices.filter(
      (inv) =>
        inv.saldoPendienteCents > 0 &&
        inv.divisa.toUpperCase() === eventCurrency &&
        inv.saldoPendienteCents === event.importeCents,
    );

    if (byAmount.length === 0) {
      return { kind: 'NO_MATCH', strategyName: this.name };
    }

    let candidates = byAmount;
    const taxId = normalizeTaxId(event.ordenanteIdFiscal);
    if (taxId !== null) {
      const refined = byAmount.filter((inv) => inv.clienteIdFiscalNormalizado === taxId);
      if (refined.length > 0) {
        candidates = refined;
      }
    }

    if (candidates.length === 1) {
      const factura = candidates[0]!;
      return {
        kind: 'EXACT_MATCH',
        strategyName: this.name,
        factura,
        importeImputadoCents: cents(event.importeCents),
      };
    }

    return {
      kind: 'AMBIGUOUS',
      strategyName: this.name,
      motivo: `Existen ${candidates.length} facturas abiertas en ${eventCurrency} con saldo pendiente exactamente igual al cobro recibido; se retiene para revisión manual (RB-23).`,
      candidatos: candidates,
    };
  }
}

/**
 * Orquestador ordenado de estrategias (`IConciliacionStrategy`).
 * Evalúa cada estrategia en orden y devuelve la primera decisión distinta de `NO_MATCH`.
 * Si ninguna encuentra coincidencia, devuelve `AMBIGUOUS` con los candidatos abiertos en la misma divisa.
 */
export class ConciliacionStrategyChain {
  private readonly strategies: readonly IConciliacionStrategy[];

  constructor(strategies?: readonly IConciliacionStrategy[]) {
    this.strategies = strategies ?? [new ConciliacionPorReferenciaStrategy(), new ConciliacionExactaStrategy()];
  }

  evaluate(event: NormalizedPaymentEvent, openInvoices: readonly OpenInvoiceCandidate[]): Exclude<ReconciliationDecision, { kind: 'NO_MATCH' }> {
    for (const strategy of this.strategies) {
      const decision = strategy.evaluate(event, openInvoices);
      if (decision.kind !== 'NO_MATCH') {
        return decision;
      }
    }

    const eventCurrency = event.divisa.toUpperCase();
    const sameCurrencyCandidates = openInvoices.filter(
      (inv) => inv.saldoPendienteCents > 0 && inv.divisa.toUpperCase() === eventCurrency,
    );

    return {
      kind: 'AMBIGUOUS',
      strategyName: 'ConciliacionStrategyChain',
      motivo: 'No se encontró ninguna factura abierta con referencia ni importe coincidente.',
      candidatos: sameCurrencyCandidates,
    };
  }
}

export interface AmbiguousRoutingResult {
  readonly enrutamiento: 'RESPONSABLE_CARTERA' | 'BANDEJA_ADMINISTRACION';
  readonly responsableUsuarioId: string | null;
}

/**
 * Regla determinista `Q-09` / `FR-65` de enrutamiento de cobros ambiguos:
 * - Si no hay candidatos → `BANDEJA_ADMINISTRACION`.
 * - Si algún candidato carece de responsable asignado o pertenecen a distintos responsables → `BANDEJA_ADMINISTRACION`.
 * - Si todos los candidatos comparten exactamente un único `responsableUsuarioId` → `RESPONSABLE_CARTERA`.
 */
export function resolveAmbiguousAlertRouting(candidatos: readonly OpenInvoiceCandidate[]): AmbiguousRoutingResult {
  if (candidatos.length === 0) {
    return { enrutamiento: 'BANDEJA_ADMINISTRACION', responsableUsuarioId: null };
  }

  const owners = new Set<string>();
  for (const candidate of candidatos) {
    if (candidate.responsableUsuarioId === null || candidate.responsableUsuarioId.trim().length === 0) {
      return { enrutamiento: 'BANDEJA_ADMINISTRACION', responsableUsuarioId: null };
    }
    owners.add(candidate.responsableUsuarioId);
    if (owners.size > 1) {
      return { enrutamiento: 'BANDEJA_ADMINISTRACION', responsableUsuarioId: null };
    }
  }

  const [onlyOwner] = owners;
  return {
    enrutamiento: 'RESPONSABLE_CARTERA',
    responsableUsuarioId: onlyOwner ?? null,
  };
}
