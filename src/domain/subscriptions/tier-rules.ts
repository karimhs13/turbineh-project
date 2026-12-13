import { UnprocessableEntityError } from '../../shared/errors';

/**
 * Reglas deterministas de `TramoAnual` (FR-47, FR-48): rangos inclusivos `[umbralMinimoCents, umbralMaximoCents]`
 * en céntimos enteros, donde `umbralMaximoCents = null` representa un techo abierto (`+∞`).
 */

export interface TierRange {
  umbralMinimoCents: number;
  umbralMaximoCents: number | null;
}

export interface TierLike extends TierRange {
  id: string;
  activo: boolean;
}

export const TIER_OVERLAP_MESSAGE =
  'El rango del tramo se solapa con otro tramo activo del mismo plan. Los tramos deben ser contiguos sin intersecciones.';
export const TIER_RANGE_MESSAGE = 'El umbral máximo debe ser estrictamente superior al umbral mínimo.';

/** `true` si `volumenCents` cae dentro del rango inclusivo del tramo. */
export function comprobarTramo(tramo: TierRange, volumenCents: number): boolean {
  return volumenCents >= tramo.umbralMinimoCents && (tramo.umbralMaximoCents === null || volumenCents <= tramo.umbralMaximoCents);
}

/** Intersección de intervalos cerrados con `null` = `+∞`. */
export function tiersOverlap(a: TierRange, b: TierRange): boolean {
  return (a.umbralMaximoCents === null || b.umbralMinimoCents <= a.umbralMaximoCents) &&
    (b.umbralMaximoCents === null || a.umbralMinimoCents <= b.umbralMaximoCents);
}

/** Valida la coherencia interna de un rango (máximo estrictamente mayor que mínimo). */
export function assertTierRange(range: TierRange): void {
  if (!Number.isSafeInteger(range.umbralMinimoCents) || range.umbralMinimoCents < 0) {
    throw new UnprocessableEntityError('El umbral mínimo debe ser un importe entero no negativo en céntimos.', {
      details: { rule: 'TRAMO_RANGE' },
    });
  }
  if (range.umbralMaximoCents !== null && range.umbralMaximoCents <= range.umbralMinimoCents) {
    throw new UnprocessableEntityError(TIER_RANGE_MESSAGE, { details: { rule: 'TRAMO_RANGE' } });
  }
}

/**
 * Comprueba que `candidate` no se solape con ningún tramo **activo** existente del plan, ignorando los
 * inactivos y el propio tramo en edición (`candidate.id`). Lanza `422 TRAMO_OVERLAP` con el tramo en conflicto.
 */
export function assertNoTierOverlap(candidate: TierRange & { id?: string | null }, existingTiers: readonly TierLike[]): void {
  assertTierRange(candidate);
  for (const tier of existingTiers) {
    if (!tier.activo) continue;
    if (candidate.id !== undefined && candidate.id !== null && tier.id === candidate.id) continue;
    if (tiersOverlap(candidate, tier)) {
      throw new UnprocessableEntityError(TIER_OVERLAP_MESSAGE, {
        details: { rule: 'TRAMO_OVERLAP', conflictingTierId: tier.id },
      });
    }
  }
}

/** Valida que un conjunto de tramos nuevos (alta atómica de un plan) no se solapen entre sí. */
export function assertTierSetHasNoOverlap(tiers: ReadonlyArray<TierRange & { id: string }>): void {
  const accepted: TierLike[] = [];
  for (const tier of tiers) {
    assertNoTierOverlap(tier, accepted);
    accepted.push({ ...tier, activo: true });
  }
}

/** Único tramo activo que cubre `volumenCents`, o `null` si existe un hueco no cubierto. */
export function resolverTramoPorVolumen<T extends TierLike>(tiers: readonly T[], volumenCents: number): T | null {
  return tiers.find((tier) => tier.activo && comprobarTramo(tier, volumenCents)) ?? null;
}
