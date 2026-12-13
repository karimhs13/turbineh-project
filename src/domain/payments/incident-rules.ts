import { compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import { UnprocessableEntityError } from '../../shared/errors';
import type { EstadoIncidencia } from '../../shared/payments';

/**
 * Reglas puras del ciclo de vida de `IncidenciaFacturacion` (`FR-61`, `FR-83`, `RB-02`).
 */

/**
 * Matriz de transiciones de un solo paso (`ABIERTA ↔ EN_REVISION → RESUELTA → CERRADA`, con reapertura
 * controlada a `EN_REVISION`). Interpretación acordada de `SLICE-09` §2.1/§4.2:
 * - `ABIERTA → RESUELTA` se admite porque `POST /incidents/:id/resolve` no exige pasar antes por revisión
 *   (agilidad del Lector, incidencias automáticas) y siempre registra una resolución obligatoria.
 * - Ninguna incidencia `ABIERTA`/`EN_REVISION` puede llegar a `CERRADA` sin resolución: el cierre directo
 *   solo existe vía `resolve` con `cerrarDirectamente`, validado como `→ RESUELTA → CERRADA`
 *   (`assertIncidentResolution`). Por `PATCH` solo se cierra una incidencia ya `RESUELTA`.
 */
export const ALLOWED_INCIDENT_TRANSITIONS: Readonly<Record<EstadoIncidencia, readonly EstadoIncidencia[]>> = {
  ABIERTA: ['EN_REVISION', 'RESUELTA'],
  EN_REVISION: ['ABIERTA', 'RESUELTA'],
  RESUELTA: ['EN_REVISION', 'CERRADA'],
  CERRADA: ['EN_REVISION'],
};

/** Estados desde los que se puede resolver una incidencia (con resolución obligatoria). */
export const RESOLVABLE_INCIDENT_STATES: ReadonlySet<EstadoIncidencia> = new Set<EstadoIncidencia>(['ABIERTA', 'EN_REVISION']);

export function canTransitionIncidentState(from: EstadoIncidencia, to: EstadoIncidencia): boolean {
  if (from === to) return true;
  return ALLOWED_INCIDENT_TRANSITIONS[from].includes(to);
}

export function assertIncidentTransition(from: EstadoIncidencia, to: EstadoIncidencia): void {
  if (!canTransitionIncidentState(from, to)) {
    throw new UnprocessableEntityError(
      `No se puede cambiar una incidencia de estado ${from} a ${to}.`,
      {
        details: {
          rule: 'INVALID_INCIDENT_TRANSITION',
          from,
          to,
          transicionesPermitidas: [...ALLOWED_INCIDENT_TRANSITIONS[from]],
        },
      },
    );
  }
}

/**
 * Valida la resolución de una incidencia y devuelve el estado destino.
 * - Solo se resuelven incidencias `ABIERTA` o `EN_REVISION`.
 * - `cerrarDirectamente` se valida como composición de dos pasos permitidos (`→ RESUELTA → CERRADA`),
 *   de modo que el cierre siempre queda precedido de una resolución registrada.
 */
export function assertIncidentResolution(from: EstadoIncidencia, cerrarDirectamente: boolean): EstadoIncidencia {
  if (!RESOLVABLE_INCIDENT_STATES.has(from)) {
    throw new UnprocessableEntityError(
      `Solo se pueden resolver incidencias ABIERTA o EN_REVISION; esta incidencia está ${from}.`,
      {
        details: {
          rule: 'INVALID_INCIDENT_TRANSITION',
          from,
          to: cerrarDirectamente ? 'CERRADA' : 'RESUELTA',
          estadosResolubles: [...RESOLVABLE_INCIDENT_STATES],
        },
      },
    );
  }
  assertIncidentTransition(from, 'RESUELTA');
  if (!cerrarDirectamente) return 'RESUELTA';
  assertIncidentTransition('RESUELTA', 'CERRADA');
  return 'CERRADA';
}

export function assertValidIncidentReviewDate(
  fechaApertura: BusinessDate,
  fechaRevision: BusinessDate | null | undefined,
): void {
  if (fechaRevision === null || fechaRevision === undefined) return;
  if (compareBusinessDates(fechaRevision, fechaApertura) < 0) {
    throw new UnprocessableEntityError(
      `La fecha de revisión (${fechaRevision}) no puede ser anterior a la fecha de apertura (${fechaApertura}).`,
      {
        details: { rule: 'INVALID_REVIEW_DATE', fechaApertura, fechaRevision },
      },
    );
  }
}

export function assertIncidentCanPauseReminders(facturaId: string | null): void {
  if (facturaId === null) {
    throw new UnprocessableEntityError(
      'Solo se pueden pausar o reanudar recordatorios en incidencias asociadas a una factura concreta (FR-61).',
      {
        details: { rule: 'INCIDENT_WITHOUT_INVOICE' },
      },
    );
  }
}
