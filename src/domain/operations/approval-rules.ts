import { compareBusinessDates, type BusinessDate } from '../../shared/datetime';
import { ForbiddenError, UnprocessableEntityError } from '../../shared/errors';
import type { EstadoSolicitud, TipoOperacionAprobacion } from '../../shared/operations';
import type { RolNombre } from '../security/roles';

/**
 * Reglas puras del flujo unificado de `SolicitudAprobacion` y `SuplenteAprobacion`
 * (`FR-33`, `FR-34`, `FR-42`, `RB-07`, `NFR-23`).
 */

export const APPROVAL_MESSAGES = {
  RB07_SELF_APPROVAL:
    'No puede autoaprobar su propia solicitud cuando el importe en moneda base supera el umbral de autoaprobación configurado (RB-07).',
  NOT_PENDING: 'La solicitud de aprobación ya fue resuelta o cancelada y no admite más cambios.',
  INVALID_TRANSITION: 'Transición de estado de solicitud de aprobación no permitida.',
  NOT_AUTHORIZED_APPROVER:
    'Solo el aprobador asignado o un suplente temporal vigente puede resolver esta solicitud (FR-34).',
  REQUIRES_CONFIRMATION:
    'Esta operación tiene impacto legal o económico irreversible y exige confirmación explícita (`confirmarIrreversible = true`, FR-42).',
  INVALID_ASSIGNEE_ROLE: 'El aprobador asignado debe ser un usuario activo con rol Administrador o Superadministrador.',
  INVALID_DEPUTY_ROLE: 'Tanto el titular como el suplente deben ser usuarios activos con rol Administrador o Superadministrador.',
} as const;

export interface ActiveDeputyRuleInput {
  titularUsuarioId: string;
  suplenteUsuarioId: string;
  fechaInicio: BusinessDate;
  fechaFin: BusinessDate;
  activa: boolean;
}

export interface ApprovalResolutionEligibilityInput {
  actorId: string;
  actorRol: RolNombre;
  solicitanteUsuarioId: string;
  aprobadorAsignadoUsuarioId: string | null;
  estado: EstadoSolicitud;
  importeMonedaBaseCents: number;
  umbralAutoaprobacionCents: number;
  activeDeputies: readonly ActiveDeputyRuleInput[];
  today: BusinessDate;
}

export interface ApprovalResolutionEligibility {
  canResolve: boolean;
  blockedBySelfApproval: boolean;
  resolvedViaDeputy: boolean;
  reason: string | null;
}

/**
 * Operaciones que producen un efecto legal o contable irreversible al aprobarse (`FR-42`):
 * emisión de rectificativa con serie legal, declaración de incobrable o cambio de tarifa vigente.
 */
const IRREVERSIBLE_OPERATIONS: ReadonlySet<TipoOperacionAprobacion> = new Set<TipoOperacionAprobacion>([
  'FACTURA_RECTIFICATIVA',
  'EXPEDIENTE_INCOBRABLE',
  'PROPUESTA_TARIFA',
]);

export function isIrreversibleApprovalOperation(tipoOperacion: TipoOperacionAprobacion): boolean {
  return IRREVERSIBLE_OPERATIONS.has(tipoOperacion);
}

/**
 * Regla `RB-07`: prohíbe la autoaprobación cuando el importe en moneda base supera
 * estrictamente `umbralAutoaprobacionCents`. En el límite exacto (`===`) está permitida.
 */
export function isForbiddenSelfApproval(
  actorId: string,
  solicitanteId: string,
  importeMonedaBaseCents: number,
  umbralAutoaprobacionCents: number,
): boolean {
  return actorId === solicitanteId && importeMonedaBaseCents > umbralAutoaprobacionCents;
}

/** `true` si la suplencia está activa y cubre exactamente `today` (`fechaInicio <= today <= fechaFin`). */
export function isDeputyActiveOnDate(deputy: ActiveDeputyRuleInput, today: BusinessDate): boolean {
  if (!deputy.activa) return false;
  return (
    compareBusinessDates(deputy.fechaInicio, today) <= 0 &&
    compareBusinessDates(today, deputy.fechaFin) <= 0
  );
}

/** Valida que una transición de `EstadoSolicitud` sea legal. */
export function assertValidApprovalTransition(from: EstadoSolicitud, to: EstadoSolicitud): void {
  if (from !== 'PENDIENTE') {
    throw new UnprocessableEntityError(APPROVAL_MESSAGES.NOT_PENDING, {
      details: { rule: 'APPROVAL_NOT_PENDING', estadoActual: from, estadoDestino: to },
    });
  }
  if (to === 'PENDIENTE') {
    throw new UnprocessableEntityError(APPROVAL_MESSAGES.INVALID_TRANSITION, {
      details: { rule: 'INVALID_APPROVAL_TRANSITION', from, to },
    });
  }
}

/**
 * Evalúa si un actor puede resolver (aprobar o rechazar) una solicitud concreta,
 * considerando rol (`ADMIN+`), estado `PENDIENTE`, regla anti-autoaprobación `RB-07`
 * y suplencias vigentes (`FR-34`).
 */
export function evaluateApprovalEligibility(input: ApprovalResolutionEligibilityInput): ApprovalResolutionEligibility {
  if (input.estado !== 'PENDIENTE') {
    return {
      canResolve: false,
      blockedBySelfApproval: false,
      resolvedViaDeputy: false,
      reason: APPROVAL_MESSAGES.NOT_PENDING,
    };
  }

  if (input.actorRol !== 'ADMINISTRADOR' && input.actorRol !== 'SUPERADMINISTRADOR') {
    return {
      canResolve: false,
      blockedBySelfApproval: false,
      resolvedViaDeputy: false,
      reason: APPROVAL_MESSAGES.INVALID_ASSIGNEE_ROLE,
    };
  }

  const selfBlocked = isForbiddenSelfApproval(
    input.actorId,
    input.solicitanteUsuarioId,
    input.importeMonedaBaseCents,
    input.umbralAutoaprobacionCents,
  );
  if (selfBlocked) {
    return {
      canResolve: false,
      blockedBySelfApproval: true,
      resolvedViaDeputy: false,
      reason: APPROVAL_MESSAGES.RB07_SELF_APPROVAL,
    };
  }

  if (input.aprobadorAsignadoUsuarioId === null || input.aprobadorAsignadoUsuarioId === input.actorId) {
    return {
      canResolve: true,
      blockedBySelfApproval: false,
      resolvedViaDeputy: false,
      reason: null,
    };
  }

  const matchingDeputy = input.activeDeputies.some(
    (d) =>
      d.titularUsuarioId === input.aprobadorAsignadoUsuarioId &&
      d.suplenteUsuarioId === input.actorId &&
      isDeputyActiveOnDate(d, input.today),
  );
  if (matchingDeputy) {
    return {
      canResolve: true,
      blockedBySelfApproval: false,
      resolvedViaDeputy: true,
      reason: null,
    };
  }

  // Si el aprobador asignado es el propio solicitante bloqueado por RB-07, otro ADMIN+ puede resolverla.
  const assigneeSelfBlocked = isForbiddenSelfApproval(
    input.aprobadorAsignadoUsuarioId,
    input.solicitanteUsuarioId,
    input.importeMonedaBaseCents,
    input.umbralAutoaprobacionCents,
  );
  if (assigneeSelfBlocked) {
    return {
      canResolve: true,
      blockedBySelfApproval: false,
      resolvedViaDeputy: false,
      reason: null,
    };
  }

  return {
    canResolve: false,
    blockedBySelfApproval: false,
    resolvedViaDeputy: false,
    reason: APPROVAL_MESSAGES.NOT_AUTHORIZED_APPROVER,
  };
}

/** Exige elegibilidad efectiva para aprobar, lanzando `403` si viola `RB-07` o `FR-34`, o `422` si no está `PENDIENTE`. */
export function assertActorCanApprove(input: ApprovalResolutionEligibilityInput): ApprovalResolutionEligibility {
  if (input.estado !== 'PENDIENTE') {
    throw new UnprocessableEntityError(APPROVAL_MESSAGES.NOT_PENDING, {
      details: { rule: 'APPROVAL_NOT_PENDING', estado: input.estado },
    });
  }
  const result = evaluateApprovalEligibility(input);
  if (!result.canResolve) {
    throw new ForbiddenError(result.reason ?? APPROVAL_MESSAGES.NOT_AUTHORIZED_APPROVER, {
      details: {
        rule: result.blockedBySelfApproval ? 'SELF_APPROVAL_FORBIDDEN' : 'APPROVER_NOT_ASSIGNED',
        importeMonedaBaseCents: input.importeMonedaBaseCents,
        umbralAutoaprobacionCents: input.umbralAutoaprobacionCents,
      },
    });
  }
  return result;
}
