import { describe, expect, it } from 'vitest';
import {
  assertPropuestaIntroduceCambio,
  assertRegularizacionConfirmada,
  calcularDiferencia,
  calcularFechaFinHistoricoAnterior,
  esElegibleRevisionAnual,
  evaluarRetroactividad,
  isForbiddenSelfApproval,
  requiresIndependentApprover,
  UMBRAL_AUTOAPROBACION_BPS,
  UMBRAL_AUTOAPROBACION_CENTS,
} from '../../../src/domain/subscriptions/proposal-rules';
import { addDaysBusinessDate, parseBusinessDate } from '../../../src/shared/datetime';
import { UnprocessableEntityError } from '../../../src/shared/errors';
import { cents } from '../../../src/shared/money';

const bd = parseBusinessDate;
const TODAY = bd('2026-12-11');

function err(fn: () => void): UnprocessableEntityError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(UnprocessableEntityError);
    return error as UnprocessableEntityError;
  }
  throw new Error('Se esperaba un 422');
}

describe('Diferencia y propuesta sin cambios (FR-07)', () => {
  it('calcula la diferencia exacta positiva y negativa en céntimos', () => {
    expect(calcularDiferencia(cents(110000), cents(65000))).toBe(45000);
    expect(calcularDiferencia(cents(35000), cents(65000))).toBe(-30000);
    expect(calcularDiferencia(cents(65000), cents(65000))).toBe(0);
  });

  it('rechaza (422) una propuesta sin cambio de tarifa ni de tramo, pero acepta un cambio de tramo con la misma tarifa', () => {
    expect(err(() => assertPropuestaIntroduceCambio({ diferenciaCents: 0, tramoActualId: 't2', tramoPropuestoId: 't2' })).details).toMatchObject({
      rule: 'PROPOSAL_NO_CHANGE',
    });
    expect(() => assertPropuestaIntroduceCambio({ diferenciaCents: 0, tramoActualId: 't2', tramoPropuestoId: 't3' })).not.toThrow();
    expect(() => assertPropuestaIntroduceCambio({ diferenciaCents: 1, tramoActualId: null, tramoPropuestoId: null })).not.toThrow();
  });
});

describe('Retroactividad (FR-89, RB-33)', () => {
  it('fecha anterior a hoy → retroactiva con regularización; hoy o futura → no', () => {
    expect(evaluarRetroactividad(bd('2026-12-10'), TODAY)).toEqual({ esRetroactiva: true, requiereRegularizacion: true });
    expect(evaluarRetroactividad(TODAY, TODAY)).toEqual({ esRetroactiva: false, requiereRegularizacion: false });
    expect(evaluarRetroactividad(bd('2027-01-01'), TODAY)).toEqual({ esRetroactiva: false, requiereRegularizacion: false });
  });

  it('aprobar una retroactiva exige confirmación explícita y comentario (RB-33)', () => {
    expect(
      err(() => assertRegularizacionConfirmada({ requiereRegularizacion: true, confirmarRegularizacionManual: false, comentariosEvaluacion: 'Plan de regularización' }))
        .details,
    ).toMatchObject({ rule: 'RB-33', field: 'confirmarRegularizacionManual' });
    expect(
      err(() => assertRegularizacionConfirmada({ requiereRegularizacion: true, confirmarRegularizacionManual: true, comentariosEvaluacion: 'ok' })).details,
    ).toMatchObject({ rule: 'RB-33', field: 'comentariosEvaluacion' });
    expect(() =>
      assertRegularizacionConfirmada({ requiereRegularizacion: true, confirmarRegularizacionManual: true, comentariosEvaluacion: 'Abono manual en enero' }),
    ).not.toThrow();
    expect(() => assertRegularizacionConfirmada({ requiereRegularizacion: false, confirmarRegularizacionManual: false, comentariosEvaluacion: null })).not.toThrow();
  });
});

describe('Anti-autoaprobación (RB-07, RB-16)', () => {
  it('constantes deterministas: 500,00 € y 10 %', () => {
    expect(UMBRAL_AUTOAPROBACION_CENTS).toBe(50_000);
    expect(UMBRAL_AUTOAPROBACION_BPS).toBe(1_000);
  });

  it('false para +2000 céntimos sobre 65000 no retroactivo (< 10 % y ≤ 500 €)', () => {
    expect(requiresIndependentApprover({ diferenciaCents: 2000, importeAnteriorCents: 65000, esRetroactiva: false })).toBe(false);
  });

  it('true si la diferencia absoluta supera 50000 céntimos (también en negativo)', () => {
    expect(requiresIndependentApprover({ diferenciaCents: 50001, importeAnteriorCents: 10_000_000, esRetroactiva: false })).toBe(true);
    expect(requiresIndependentApprover({ diferenciaCents: -50001, importeAnteriorCents: 10_000_000, esRetroactiva: false })).toBe(true);
    expect(requiresIndependentApprover({ diferenciaCents: 50000, importeAnteriorCents: 10_000_000, esRetroactiva: false })).toBe(false);
  });

  it('true si la variación es ≥ 10 % (6500 sobre 65000) y false justo por debajo', () => {
    expect(requiresIndependentApprover({ diferenciaCents: 6500, importeAnteriorCents: 65000, esRetroactiva: false })).toBe(true);
    expect(requiresIndependentApprover({ diferenciaCents: -6500, importeAnteriorCents: 65000, esRetroactiva: false })).toBe(true);
    expect(requiresIndependentApprover({ diferenciaCents: 6499, importeAnteriorCents: 65000, esRetroactiva: false })).toBe(false);
  });

  it('true si es retroactiva, independientemente del importe', () => {
    expect(requiresIndependentApprover({ diferenciaCents: 1, importeAnteriorCents: 65000, esRetroactiva: true })).toBe(true);
  });

  it('desde una tarifa anterior 0 solo cuenta el umbral absoluto o la retroactividad', () => {
    expect(requiresIndependentApprover({ diferenciaCents: 10000, importeAnteriorCents: 0, esRetroactiva: false })).toBe(false);
  });

  it('autoaprobación prohibida solo si el aprobador es el solicitante y se supera el umbral', () => {
    const facts = { diferenciaCents: 60000, importeAnteriorCents: 65000, esRetroactiva: false, solicitadoPorUsuarioId: 'admin' };
    expect(isForbiddenSelfApproval(facts, 'admin')).toBe(true);
    expect(isForbiddenSelfApproval(facts, 'otro-admin')).toBe(false);
    expect(isForbiddenSelfApproval({ ...facts, diferenciaCents: 2000 }, 'admin')).toBe(false);
  });
});

describe('Elegibilidad de revisión anual (FR-48)', () => {
  const base = { estado: 'ACTIVA', planTieneTramosActivos: true, ultimaRevisionTramoFecha: null };

  it('364 días → false; 365 días → true', () => {
    expect(esElegibleRevisionAnual({ ...base, fechaInicio: addDaysBusinessDate(TODAY, -364) }, TODAY)).toBe(false);
    expect(esElegibleRevisionAnual({ ...base, fechaInicio: addDaysBusinessDate(TODAY, -365) }, TODAY)).toBe(true);
  });

  it('usa la última revisión si existe y exige estado ACTIVA con tramos activos', () => {
    const fechaInicio = bd('2020-01-01');
    expect(esElegibleRevisionAnual({ ...base, fechaInicio, ultimaRevisionTramoFecha: addDaysBusinessDate(TODAY, -10) }, TODAY)).toBe(false);
    expect(esElegibleRevisionAnual({ ...base, fechaInicio, estado: 'SUSPENDIDA' }, TODAY)).toBe(false);
    expect(esElegibleRevisionAnual({ ...base, fechaInicio, planTieneTramosActivos: false }, TODAY)).toBe(false);
  });
});

describe('Cierre del HistoricoTarifa al aprobar', () => {
  it('fecha fin = vigencia − 1 día', () => {
    expect(calcularFechaFinHistoricoAnterior(bd('2027-01-01'), bd('2025-11-15'))).toBe('2026-12-31');
    expect(calcularFechaFinHistoricoAnterior(bd('2028-03-01'), bd('2025-11-15'))).toBe('2028-02-29');
  });

  it('mismo día si la nueva vigencia coincide (o es anterior) con el inicio del tramo previo', () => {
    expect(calcularFechaFinHistoricoAnterior(bd('2025-11-15'), bd('2025-11-15'))).toBe('2025-11-15');
    expect(calcularFechaFinHistoricoAnterior(bd('2025-11-01'), bd('2025-11-15'))).toBe('2025-11-15');
  });
});
