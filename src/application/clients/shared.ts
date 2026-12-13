import type { AccessControlService, ClientAccessVia } from '../../domain/security/access-control';
import type { DelegationLike } from '../../domain/clients/delegation-rules';
import { PERMISOS, type PermisoCodigo } from '../../domain/security/roles';
import type { BusinessDate } from '../../shared/datetime';
import { ConflictError } from '../../shared/errors';
import type { AccesoVia } from '../../shared/schemas/clients';
import type { ClientContactLink, ContactPublic } from '../../shared/schemas/contacts';
import type { TagRef } from '../../shared/schemas/tags';
import type { AuthenticatedActor } from '../security/types';
import type { ContactRecord, IClientPortfolioResolver, LinkWithPersona, TagRecord } from './ports';

export const VERSION_CONFLICT_MESSAGE = 'La ficha fue modificada por otro usuario. Recargue los datos antes de guardar.';

/** `409 Conflict` de concurrencia optimista (FR-74). */
export function versionConflict(currentVersion: number): ConflictError {
  return new ConflictError(VERSION_CONFLICT_MESSAGE, { details: { conflictType: 'VERSION_MISMATCH', currentVersion } });
}

export const VIA_TO_DTO: Readonly<Record<ClientAccessVia, AccesoVia>> = {
  GLOBAL_ROLE: 'GLOBAL',
  PORTFOLIO_ASSIGNMENT: 'CARTERA',
  TEMPORARY_DELEGATION: 'DELEGACION',
};

/**
 * Evaluador de alcance para **presentación** (badges «Delegado», `enTuCartera`, `editableGlobalmente`).
 * La decisión de seguridad la toma siempre `AuthorizationServiceProxy`; esto solo describe el resultado
 * usando el mismo `AccessControlService` para que UI y servidor no diverjan.
 */
export class ScopeEvaluator {
  private constructor(
    private readonly actor: AuthenticatedActor,
    private readonly accessControl: AccessControlService,
    private readonly delegations: readonly DelegationLike[],
    private readonly today: BusinessDate,
  ) {}

  static async create(
    actor: AuthenticatedActor,
    accessControl: AccessControlService,
    resolver: IClientPortfolioResolver,
    today: BusinessDate,
  ): Promise<ScopeEvaluator> {
    const global = accessControl.can(actor, PERMISOS.CLIENTS_READ_ALL).allowed;
    const delegations = global ? [] : await resolver.findActiveDelegationsForReceptor(actor.id);
    return new ScopeEvaluator(actor, accessControl, delegations, today);
  }

  via(clienteId: string, assignedUserId: string | null, globalPermission: PermisoCodigo = PERMISOS.CLIENTS_READ_ALL): ClientAccessVia | null {
    const decision = this.accessControl.canAccessClient(this.actor, {
      clienteId,
      assignedUserId,
      delegations: this.delegations,
      today: this.today,
      globalPermission,
    });
    return decision.allowed ? decision.via : null;
  }

  canAccess(clienteId: string, assignedUserId: string | null, globalPermission: PermisoCodigo = PERMISOS.CLIENTS_READ_ALL): boolean {
    return this.via(clienteId, assignedUserId, globalPermission) !== null;
  }
}

export function toContactPublic(contact: ContactRecord): ContactPublic {
  return {
    id: contact.id,
    nombre: contact.nombre,
    email: contact.email,
    telefono: contact.telefono,
    telefonoValido: contact.telefonoValido,
    activo: contact.activo,
    fechaAnonimizacion: contact.fechaAnonimizacion,
    version: contact.version,
    createdAt: contact.createdAt,
    updatedAt: contact.updatedAt,
  };
}

export function toLinkDto(link: LinkWithPersona, editableGlobalmente: boolean): ClientContactLink {
  return {
    linkId: link.id,
    clienteId: link.clienteId,
    personaContactoId: link.personaContactoId,
    nombre: link.persona.nombre,
    email: link.persona.email,
    telefono: link.persona.telefono,
    telefonoValido: link.persona.telefonoValido,
    personaActiva: link.persona.activo,
    personaVersion: link.persona.version,
    rol: link.rol,
    idioma: link.idioma,
    activo: link.activo,
    consentimientoWhatsApp: link.consentimientoWhatsApp,
    fechaConsentimiento: link.fechaConsentimiento,
    editableGlobalmente,
    createdAt: link.createdAt,
    updatedAt: link.updatedAt,
  };
}

export function toTagRef(tag: TagRecord): TagRef {
  return { id: tag.id, nombre: tag.nombre, color: tag.color };
}

/** Instantánea auditable de un vínculo (sin datos de otras empresas). */
export function linkAuditSnapshot(link: {
  id: string;
  clienteId: string;
  personaContactoId: string;
  rol: string;
  idioma: string;
  activo: boolean;
  consentimientoWhatsApp: boolean;
  fechaConsentimiento: string | null;
}) {
  return {
    linkId: link.id,
    clienteId: link.clienteId,
    personaContactoId: link.personaContactoId,
    rol: link.rol,
    idioma: link.idioma,
    activo: link.activo,
    consentimientoWhatsApp: link.consentimientoWhatsApp,
    fechaConsentimiento: link.fechaConsentimiento,
  };
}
