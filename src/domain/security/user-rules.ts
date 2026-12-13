import type { RolNombre } from './roles';

/**
 * Reglas de integridad de la gestión de usuarios (RB-27), puras y deterministas.
 * Devuelven `null` si la operación es válida o un mensaje de negocio (→ 422) si no lo es.
 */

export interface UserRuleTarget {
  id: string;
  rol: RolNombre;
  estadoCuenta: 'ACTIVA' | 'SUSPENDIDA' | 'BLOQUEADA' | 'DESACTIVADA';
}

export const USER_RULE_MESSAGES = {
  SELF_DEACTIVATION: 'No puede desactivar su propia cuenta.',
  LAST_SUPERADMIN_DEACTIVATION: 'No se puede desactivar al último Superadministrador activo del sistema.',
  LAST_SUPERADMIN_DEMOTION: 'No se puede retirar el rol al último Superadministrador activo del sistema.',
  ALREADY_DEACTIVATED: 'La cuenta ya está desactivada.',
  ALREADY_ACTIVE: 'La cuenta ya está activa.',
} as const;

function isLastActiveSuperadmin(target: UserRuleTarget, activeSuperadminCount: number): boolean {
  return target.rol === 'SUPERADMINISTRADOR' && target.estadoCuenta === 'ACTIVA' && activeSuperadminCount <= 1;
}

export function checkDeactivation(actorId: string, target: UserRuleTarget, activeSuperadminCount: number): string | null {
  if (actorId === target.id) return USER_RULE_MESSAGES.SELF_DEACTIVATION;
  if (target.estadoCuenta === 'DESACTIVADA') return USER_RULE_MESSAGES.ALREADY_DEACTIVATED;
  if (isLastActiveSuperadmin(target, activeSuperadminCount)) return USER_RULE_MESSAGES.LAST_SUPERADMIN_DEACTIVATION;
  return null;
}

export function checkRoleChange(target: UserRuleTarget, newRol: RolNombre, activeSuperadminCount: number): string | null {
  if (newRol !== 'SUPERADMINISTRADOR' && isLastActiveSuperadmin(target, activeSuperadminCount)) {
    return USER_RULE_MESSAGES.LAST_SUPERADMIN_DEMOTION;
  }
  return null;
}

export function checkReactivation(target: UserRuleTarget): string | null {
  if (target.estadoCuenta === 'ACTIVA') return USER_RULE_MESSAGES.ALREADY_ACTIVE;
  return null;
}
