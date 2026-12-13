import type { BusinessDate } from '../../shared/datetime';
import { isDelegationEffectiveOn, type DelegationLike } from '../clients/delegation-rules';
import { createRol, PERMISOS, type PermisoCodigo, type RolNombre } from './roles';

/** Identidad mínima necesaria para decidir permisos. */
export interface AccessSubject {
  id: string;
  rol: RolNombre;
}

/** Ámbito opcional del recurso solicitado (no altera la decisión puramente basada en rol de `can()`). */
export interface ResourceScope {
  entidad: string;
  entidadId?: string;
  clienteId?: string;
}

export type AccessDecision =
  | { allowed: true; permisoRequerido: PermisoCodigo }
  | { allowed: false; permisoRequerido: PermisoCodigo; reason: string };

/**
 * Datos necesarios para decidir el acceso a un cliente concreto (FR-03, FR-73, NFR-04, RB-29):
 * titular actual de la cartera y delegaciones en las que el sujeto es receptor.
 */
export interface ClientAccessContext {
  clienteId: string;
  /** `asignaciones_clientes.usuario_id` (o `null` si el cliente no tiene responsable). */
  assignedUserId: string | null;
  /** Delegaciones candidatas recibidas por el sujeto (se filtran aquí por vigencia, cedente y ámbito). */
  delegations: readonly DelegationLike[];
  /** Fecha de negocio UTC de evaluación. */
  today: BusinessDate;
  /** Permiso global que concede acceso sin cartera (`clients.read_all` o `clients.update_all`). */
  globalPermission: PermisoCodigo;
}

export type ClientAccessVia = 'GLOBAL_ROLE' | 'PORTFOLIO_ASSIGNMENT' | 'TEMPORARY_DELEGATION';

export type ClientAccessDecision = { allowed: true; via: ClientAccessVia } | { allowed: false; reason: string };

export type DelegationAction = 'read' | 'revoke';

/**
 * Punto único de decisión de permisos (NFR-45). Ninguna otra pieza del sistema
 * interpreta roles directamente: todas preguntan a este servicio.
 */
export class AccessControlService {
  can(subject: AccessSubject, permiso: PermisoCodigo, _scope?: ResourceScope): AccessDecision {
    const rol = createRol(subject.rol);
    if (rol.tienePermiso(permiso)) {
      return { allowed: true, permisoRequerido: permiso };
    }
    return {
      allowed: false,
      permisoRequerido: permiso,
      reason: `El rol ${rol.nombre} no dispone del permiso ${permiso}.`,
    };
  }

  /**
   * Protección anti-escalada: gestionar (crear, editar, promover, desactivar o reactivar)
   * a un `SUPERADMINISTRADOR` exige `users.manage_superadmin`.
   */
  canManageTargetRole(subject: AccessSubject, targetRol: RolNombre): AccessDecision {
    if (targetRol === 'SUPERADMINISTRADOR') {
      return this.can(subject, PERMISOS.USERS_MANAGE_SUPERADMIN);
    }
    return this.can(subject, PERMISOS.USERS_UPDATE);
  }

  /**
   * Acceso a un cliente concreto, en este orden:
   *  1. rol con permiso global (`GLOBAL_ROLE`);
   *  2. titular de la cartera (`PORTFOLIO_ASSIGNMENT`);
   *  3. delegación **directa** vigente del titular actual hacia el sujeto, de cartera completa o de ese
   *     cliente (`TEMPORARY_DELEGATION`). Nunca transitiva: solo cuenta una delegación cuyo cedente sea
   *     exactamente el titular actual del cliente.
   */
  canAccessClient(subject: AccessSubject, ctx: ClientAccessContext): ClientAccessDecision {
    if (this.can(subject, ctx.globalPermission).allowed) {
      return { allowed: true, via: 'GLOBAL_ROLE' };
    }
    if (ctx.assignedUserId !== null && ctx.assignedUserId === subject.id) {
      return { allowed: true, via: 'PORTFOLIO_ASSIGNMENT' };
    }
    if (ctx.assignedUserId !== null) {
      const owner = ctx.assignedUserId;
      const delegated = ctx.delegations.some(
        (d) =>
          d.receptorUsuarioId === subject.id &&
          d.cedenteUsuarioId === owner &&
          (d.clienteId === null || d.clienteId === ctx.clienteId) &&
          isDelegationEffectiveOn(d, ctx.today),
      );
      if (delegated) return { allowed: true, via: 'TEMPORARY_DELEGATION' };
    }
    return {
      allowed: false,
      reason: 'El cliente no pertenece a su cartera asignada ni a una delegación temporal vigente.',
    };
  }

  /**
   * Acceso a una delegación: `delegations.manage_all` permite todo; en otro caso se puede consultar
   * siendo cedente o receptor, y revocar únicamente siendo cedente.
   */
  canAccessDelegation(
    subject: AccessSubject,
    delegation: Pick<DelegationLike, 'cedenteUsuarioId' | 'receptorUsuarioId'>,
    action: DelegationAction,
  ): AccessDecision {
    const manageAll = this.can(subject, PERMISOS.DELEGATIONS_MANAGE_ALL);
    if (manageAll.allowed) return manageAll;
    const permiso = action === 'read' ? PERMISOS.DELEGATIONS_READ_OWN : PERMISOS.DELEGATIONS_REVOKE_OWN;
    const base = this.can(subject, permiso);
    if (!base.allowed) return base;
    const isCedente = delegation.cedenteUsuarioId === subject.id;
    const allowed = action === 'read' ? isCedente || delegation.receptorUsuarioId === subject.id : isCedente;
    if (allowed) return base;
    return {
      allowed: false,
      permisoRequerido: PERMISOS.DELEGATIONS_MANAGE_ALL,
      reason:
        action === 'read'
          ? 'Solo puede consultar delegaciones en las que participa.'
          : 'Solo el usuario cedente (o un Administrador) puede revocar la delegación.',
    };
  }
}
