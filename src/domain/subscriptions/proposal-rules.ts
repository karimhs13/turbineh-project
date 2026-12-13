import {
  addDaysBusinessDate,
  compareBusinessDates,
  diffDaysBusinessDate,
  type BusinessDate,
} from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';
import { applyBasisPoints, basisPoints, cents, subtractCents, type BasisPoints, type Cents } from '../../shared/money';

/**
 * Reglas deterministas de `PropuestaAjuste` y del `HistoricoTarifa` (FR-07, FR-48, FR-89, RB-07, RB-16, RB-33, A-11).
 * Ninguna regla aplica cambios de tarifa: solo calculan y validan.
 */

/** 500,00 € de diferencia absoluta mensual. */
export const UMBRAL_AUTOAPROBACION_CENTS: Cents = cents(50_000);
/** 10,00 % de variación respecto a la tarifa anterior. */
export const UMBRAL_AUTOAPROBACION_BPS: BasisPoints = basisPoints(1_000);
/** Días mínimos desde la última revisión (o el alta) para entrar en la campaña anual. */
export const DIAS_REVISION_ANUAL = 365;

export const NO_CHANGE_MESSAGE = 'La propuesta no introduce ningún cambio de tarifa ni de tramo.';
export const RB33_MESSAGE =
  'Las correcciones retroactivas requieren confirmación explícita de regularización manual y nunca generan facturas retroactivas automáticas.';
export const RB33_COMMENT_MESSAGE =
  'Explique en los comentarios (mínimo 5 caracteres) el plan de regularización manual de la corrección retroactiva.';
export const RB07_MESSAGE =
  'No puede aprobar su propia propuesta de ajuste porque supera el umbral configurado o tiene carácter retroactivo (RB-07). Debe aprobarla otro Administrador.';

/** `importePropuesto - importeAnterior` exacto en céntimos. */
export function calcularDiferencia(importePropuestoCents: Cents, importeAnteriorCents: Cents): Cents {
  return subtractCents(importePropuestoCents, importeAnteriorCents);
}

/** `422` si la propuesta no cambia ni la tarifa ni el tramo. */
export function assertPropuestaIntroduceCambio(input: {
  diferenciaCents: number;
  tramoActualId: string | null;
  tramoPropuestoId: string | null;
}): void {
  if (input.diferenciaCents === 0 && input.tramoPropuestoId === input.tramoActualId) {
    throw new UnprocessableEntityError(NO_CHANGE_MESSAGE, { details: { rule: 'PROPOSAL_NO_CHANGE' } });
  }
}

export interface Retroactividad {
  esRetroactiva: boolean;
  requiereRegularizacion: boolean;
}

/** FR-89 / RB-33: una vigencia anterior a hoy es retroactiva y exige regularización manual. */
export function evaluarRetroactividad(fechaVigenciaAplicacion: BusinessDate, today: BusinessDate): Retroactividad {
  const esRetroactiva = compareBusinessDates(fechaVigenciaAplicacion, today) < 0;
  return { esRetroactiva, requiereRegularizacion: esRetroactiva };
}

export interface ProposalApprovalFacts {
  diferenciaCents: number;
  importeAnteriorCents: number;
  esRetroactiva: boolean;
}

/**
 * RB-07 / RB-16: la propuesta exige un aprobador distinto del solicitante si la diferencia absoluta supera
 * 500 €, si la variación es ≥ 10 % de la tarifa anterior o si es retroactiva.
 */
export function requiresIndependentApprover(propuesta: ProposalApprovalFacts): boolean {
  const abs = cents(Math.abs(propuesta.diferenciaCents));
  if (abs > UMBRAL_AUTOAPROBACION_CENTS) return true;
  if (propuesta.importeAnteriorCents > 0 && abs >= applyBasisPoints(cents(propuesta.importeAnteriorCents), UMBRAL_AUTOAPROBACION_BPS)) {
    return true;
  }
  return propuesta.esRetroactiva;
}

/** `true` si el aprobador coincide con el solicitante y la propuesta exige aprobación independiente. */
export function isForbiddenSelfApproval(
  propuesta: ProposalApprovalFacts & { solicitadoPorUsuarioId: string },
  aprobadorId: string,
): boolean {
  return propuesta.solicitadoPorUsuarioId === aprobadorId && requiresIndependentApprover(propuesta);
}

/** RB-33: al aprobar una propuesta retroactiva se exige confirmación explícita y comentario explicativo. */
export function assertRegularizacionConfirmada(input: {
  requiereRegularizacion: boolean;
  confirmarRegularizacionManual: boolean;
  comentariosEvaluacion: string | null | undefined;
}): void {
  if (!input.requiereRegularizacion) return;
  if (!input.confirmarRegularizacionManual) {
    throw new UnprocessableEntityError(RB33_MESSAGE, { details: { rule: 'RB-33', field: 'confirmarRegularizacionManual' } });
  }
  if ((input.comentariosEvaluacion ?? '').trim().length < 5) {
    throw new UnprocessableEntityError(RB33_COMMENT_MESSAGE, { details: { rule: 'RB-33', field: 'comentariosEvaluacion' } });
  }
}

/** Días transcurridos desde la referencia de revisión (`ultimaRevisionTramoFecha ?? fechaInicio`). */
export function diasDesdeUltimaRevision(input: { ultimaRevisionTramoFecha: BusinessDate | null; fechaInicio: BusinessDate }, today: BusinessDate): number {
  return diffDaysBusinessDate(input.ultimaRevisionTramoFecha ?? input.fechaInicio, today);
}

/**
 * FR-48: una suscripción `ACTIVA` cuyo plan tiene al menos un tramo activo es elegible para la campaña de
 * revisión anual si han transcurrido ≥ 365 días desde su última revisión (o desde el alta).
 */
export function esElegibleRevisionAnual(
  input: { estado: string; planTieneTramosActivos: boolean; ultimaRevisionTramoFecha: BusinessDate | null; fechaInicio: BusinessDate },
  today: BusinessDate,
): boolean {
  if (input.estado !== 'ACTIVA' || !input.planTieneTramosActivos) return false;
  return diasDesdeUltimaRevision(input, today) >= DIAS_REVISION_ANUAL;
}

/**
 * Fecha de cierre del `HistoricoTarifa` vigente al aprobar: el día anterior a la nueva vigencia o, si la nueva
 * vigencia no es posterior al inicio del tramo previo, el propio día de inicio del tramo previo.
 */
export function calcularFechaFinHistoricoAnterior(fechaVigenciaAplicacion: BusinessDate, fechaInicioVigenciaAnterior: BusinessDate): BusinessDate {
  return compareBusinessDates(fechaVigenciaAplicacion, fechaInicioVigenciaAnterior) > 0
    ? addDaysBusinessDate(fechaVigenciaAplicacion, -1)
    : fechaInicioVigenciaAnterior;
}
