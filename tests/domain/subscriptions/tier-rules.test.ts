import { describe, expect, it } from 'vitest';
import {
  assertNoTierOverlap,
  assertTierSetHasNoOverlap,
  comprobarTramo,
  resolverTramoPorVolumen,
  type TierLike,
} from '../../../src/domain/subscriptions/tier-rules';
import { UnprocessableEntityError } from '../../../src/shared/errors';

const tier = (id: string, min: number, max: number | null, activo = true): TierLike => ({
  id,
  umbralMinimoCents: min,
  umbralMaximoCents: max,
  activo,
});

const CONTIGUOS = [tier('t1', 0, 10_000_000), tier('t2', 10_000_001, 50_000_000), tier('t3', 50_000_001, null)];

function overlapError(fn: () => void): UnprocessableEntityError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(UnprocessableEntityError);
    return error as UnprocessableEntityError;
  }
  throw new Error('Se esperaba un 422 TRAMO_OVERLAP');
}

describe('comprobarTramo() en bordes exactos (FR-47)', () => {
  const t = tier('t', 10_000_001, 50_000_000);

  it('incluye ambos umbrales y excluye los valores adyacentes', () => {
    expect(comprobarTramo(t, 10_000_001)).toBe(true);
    expect(comprobarTramo(t, 50_000_000)).toBe(true);
    expect(comprobarTramo(t, 10_000_000)).toBe(false);
    expect(comprobarTramo(t, 50_000_001)).toBe(false);
  });

  it('tramo abierto (umbralMaximoCents = null) cubre cualquier volumen ≥ mínimo', () => {
    const abierto = tier('a', 100_000_001, null);
    expect(comprobarTramo(abierto, 100_000_001)).toBe(true);
    expect(comprobarTramo(abierto, 999_999_999_999)).toBe(true);
    expect(comprobarTramo(abierto, 100_000_000)).toBe(false);
  });
});

describe('assertNoTierOverlap()', () => {
  it('permite tramos contiguos', () => {
    expect(() => assertTierSetHasNoOverlap(CONTIGUOS)).not.toThrow();
    expect(() => assertNoTierOverlap({ umbralMinimoCents: 50_000_001, umbralMaximoCents: 60_000_000 }, CONTIGUOS.slice(0, 2))).not.toThrow();
  });

  it('rechaza el solapamiento exacto en la frontera con 422 TRAMO_OVERLAP', () => {
    const error = overlapError(() =>
      assertNoTierOverlap({ umbralMinimoCents: 10_000_000, umbralMaximoCents: 20_000_000 }, [tier('t1', 0, 10_000_000)]),
    );
    expect(error.statusCode).toBe(422);
    expect(error.details).toEqual({ rule: 'TRAMO_OVERLAP', conflictingTierId: 't1' });
  });

  it('rechaza dos tramos abiertos (techo NULL) en el mismo plan', () => {
    const error = overlapError(() => assertNoTierOverlap({ umbralMinimoCents: 200_000_000, umbralMaximoCents: null }, [tier('abierto', 100_000_001, null)]));
    expect(error.details).toMatchObject({ rule: 'TRAMO_OVERLAP', conflictingTierId: 'abierto' });
  });

  it('rechaza un rango contenido dentro de otro tramo', () => {
    expect(overlapError(() => assertNoTierOverlap({ umbralMinimoCents: 20_000_000, umbralMaximoCents: 30_000_000 }, CONTIGUOS)).details).toMatchObject({
      conflictingTierId: 't2',
    });
  });

  it('ignora tramos inactivos y el propio tramo en edición', () => {
    expect(() =>
      assertNoTierOverlap({ umbralMinimoCents: 0, umbralMaximoCents: 5_000_000 }, [tier('viejo', 0, 10_000_000, false)]),
    ).not.toThrow();
    expect(() =>
      assertNoTierOverlap({ id: 't2', umbralMinimoCents: 10_000_001, umbralMaximoCents: 40_000_000 }, CONTIGUOS),
    ).not.toThrow();
  });

  it('rechaza un rango incoherente (máximo ≤ mínimo)', () => {
    expect(overlapError(() => assertNoTierOverlap({ umbralMinimoCents: 500, umbralMaximoCents: 500 }, [])).details).toMatchObject({
      rule: 'TRAMO_RANGE',
    });
  });

  it('detecta solapamientos dentro de un conjunto de tramos iniciales', () => {
    expect(overlapError(() => assertTierSetHasNoOverlap([tier('a', 0, 100), tier('b', 100, 200)])).details).toMatchObject({
      conflictingTierId: 'a',
    });
  });
});

describe('resolverTramoPorVolumen()', () => {
  it('devuelve el tramo exacto que cubre el volumen', () => {
    expect(resolverTramoPorVolumen(CONTIGUOS, 0)?.id).toBe('t1');
    expect(resolverTramoPorVolumen(CONTIGUOS, 10_000_001)?.id).toBe('t2');
    expect(resolverTramoPorVolumen(CONTIGUOS, 75_000_000)?.id).toBe('t3');
  });

  it('devuelve null si hay un hueco no cubierto o el tramo está inactivo', () => {
    const conHueco = [tier('t1', 0, 1_000), tier('t2', 2_000, 3_000)];
    expect(resolverTramoPorVolumen(conHueco, 1_500)).toBeNull();
    expect(resolverTramoPorVolumen([tier('t1', 0, 1_000, false)], 500)).toBeNull();
  });
});
