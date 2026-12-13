import { compareBusinessDates, diffDaysBusinessDate, type BusinessDate } from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';

/**
 * Reglas de `DelegacionTemporal` (FR-73, RB-29): rango inclusivo `[fechaInicio, fechaFin]` en fechas
 * de negocio UTC, reversión automática determinista y ausencia de encadenamiento transitivo.
 */

export const MAX_DELEGATION_DAYS = 365;
export const AUTO_EXPIRY_REASON = 'Expiración automática por fin de periodo';

export type EstadoDelegacion = 'PROGRAMADA' | 'VIGENTE' | 'EXPIRADA' | 'REVOCADA';

export interface DelegationLike {
  cedenteUsuarioId: string;
  receptorUsuarioId: string;
  clienteId: string | null;
  fechaInicio: string;
  fechaFin: string;
  activa: boolean;
  finalizadaPorUsuarioId?: string | null;
}

const bd = (value: string): BusinessDate => value as BusinessDate;

/**
 * Vigencia efectiva: activa en BD **y** `fechaInicio <= today <= fechaFin`. En cuanto `today > fechaFin`
 * devuelve `false` al instante, sin depender de ningún Cron (reversión automática).
 */
export function isDelegationEffectiveOn(d: DelegationLike, today: BusinessDate): boolean {
  return d.activa && compareBusinessDates(bd(d.fechaInicio), today) <= 0 && compareBusinessDates(today, bd(d.fechaFin)) <= 0;
}

export function computeDelegationStatus(d: DelegationLike, today: BusinessDate): EstadoDelegacion {
  if (!d.activa) {
    return d.finalizadaPorUsuarioId !== null && d.finalizadaPorUsuarioId !== undefined ? 'REVOCADA' : 'EXPIRADA';
  }
  if (compareBusinessDates(today, bd(d.fechaInicio)) < 0) return 'PROGRAMADA';
  if (compareBusinessDates(today, bd(d.fechaFin)) > 0) return 'EXPIRADA';
  return 'VIGENTE';
}

/** Duración inclusiva en días: `diff(fechaInicio, fechaFin) + 1`. */
export function delegationDurationDays(fechaInicio: BusinessDate, fechaFin: BusinessDate): number {
  return diffDaysBusinessDate(fechaInicio, fechaFin) + 1;
}

/** Mismo par cedente/receptor y mismo ámbito (igual cliente, o alguna de las dos de cartera completa). */
export function sameDelegationScope(a: DelegationLike, b: DelegationLike): boolean {
  return (
    a.cedenteUsuarioId === b.cedenteUsuarioId &&
    a.receptorUsuarioId === b.receptorUsuarioId &&
    (a.clienteId === null || b.clienteId === null || a.clienteId === b.clienteId)
  );
}

/** Dos delegaciones activas del mismo ámbito se solapan si `a.inicio <= b.fin && b.inicio <= a.fin`. */
export function delegationsOverlap(a: DelegationLike, b: DelegationLike): boolean {
  return (
    a.activa &&
    b.activa &&
    sameDelegationScope(a, b) &&
    compareBusinessDates(bd(a.fechaInicio), bd(b.fechaFin)) <= 0 &&
    compareBusinessDates(bd(b.fechaInicio), bd(a.fechaFin)) <= 0
  );
}

export function findOverlappingDelegation<T extends DelegationLike>(candidate: DelegationLike, existing: readonly T[]): T | null {
  return existing.find((d) => delegationsOverlap(candidate, d)) ?? null;
}

/**
 * Validación de alta (`422`): sin auto-delegación, `fechaFin >= fechaInicio`, no expirada al crearse
 * (`fechaFin >= today`) y duración máxima de 365 días. El solapamiento se valida aparte (`409`).
 */
export function assertDelegationCreatable(
  input: { cedenteUsuarioId: string; receptorUsuarioId: string; fechaInicio: BusinessDate; fechaFin: BusinessDate },
  today: BusinessDate,
): void {
  const fail = (message: string, rule: string): never => {
    throw new UnprocessableEntityError(message, { details: { rule } });
  };
  if (input.cedenteUsuarioId === input.receptorUsuarioId) {
    fail('No puede delegar la cartera en el mismo usuario que la cede.', 'DELEGATION_SELF');
  }
  if (compareBusinessDates(input.fechaFin, input.fechaInicio) < 0) {
    fail('La fecha de fin no puede ser anterior a la fecha de inicio.', 'DELEGATION_RANGE');
  }
  if (compareBusinessDates(input.fechaFin, today) < 0) {
    fail('No se puede crear una delegación cuyo periodo ya ha finalizado.', 'DELEGATION_EXPIRED');
  }
  if (delegationDurationDays(input.fechaInicio, input.fechaFin) > MAX_DELEGATION_DAYS) {
    fail(`La delegación no puede superar ${MAX_DELEGATION_DAYS} días.`, 'DELEGATION_MAX_DURATION');
  }
}
