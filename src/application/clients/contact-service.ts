import { isActiveBillingContact } from '../../domain/clients/client-state';
import { applyWhatsAppConsent, assertBillingContactInvariant, assertWhatsAppConsentAllowed } from '../../domain/clients/contact-rules';
import { evaluatePhoneValidity } from '../../domain/clients/fiscal-validation';
import type { AccessControlService } from '../../domain/security/access-control';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { PERMISOS } from '../../domain/security/roles';
import { nowUtcIso, toBusinessDate } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import { buildPaginationMeta, type PaginationMeta } from '../../shared/schemas/common';
import type {
  ClientContactLink,
  ContactPublic,
  ContactsListQuery,
  ContactStatusChangeRequest,
  CreateContactRequest,
  LinkClientContactRequest,
  UpdateClientContactRequest,
  UpdateContactRequest,
} from '../../shared/schemas/contacts';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import type {
  AccessScopeFilter,
  ContactChanges,
  ContactRecord,
  IClientPortfolioResolver,
  IClientRepository,
  IContactRepository,
  LinkChanges,
  LinkRecord,
  LinkWithPersona,
} from './ports';
import { linkAuditSnapshot, ScopeEvaluator, toContactPublic, toLinkDto, versionConflict } from './shared';

export interface ContactsPage {
  items: ContactPublic[];
  pagination: PaginationMeta;
}

/**
 * Sujeto real del Proxy para contactos N:M (FR-45, RB-05, RB-09, A-10): sin borrado físico de personas
 * ni de vínculos; desactivación lógica preservando la trazabilidad histórica.
 */
export interface IContactManagementService {
  listContacts(actor: AuthenticatedActor, query: ContactsListQuery, scope: AccessScopeFilter): Promise<ContactsPage>;
  createContact(actor: AuthenticatedActor, input: CreateContactRequest, ctx: RequestContext): Promise<ContactPublic>;
  updateContact(actor: AuthenticatedActor, contactId: string, input: UpdateContactRequest, ctx: RequestContext): Promise<ContactPublic>;
  deactivateContact(
    actor: AuthenticatedActor,
    contactId: string,
    input: ContactStatusChangeRequest,
    ctx: RequestContext,
  ): Promise<ContactPublic>;
  reactivateContact(
    actor: AuthenticatedActor,
    contactId: string,
    input: ContactStatusChangeRequest,
    ctx: RequestContext,
  ): Promise<ContactPublic>;
  linkContact(actor: AuthenticatedActor, clientId: string, input: LinkClientContactRequest, ctx: RequestContext): Promise<ClientContactLink>;
  updateLink(
    actor: AuthenticatedActor,
    clientId: string,
    linkId: string,
    input: UpdateClientContactRequest,
    ctx: RequestContext,
  ): Promise<ClientContactLink>;
  deactivateLink(actor: AuthenticatedActor, clientId: string, linkId: string, ctx: RequestContext): Promise<ClientContactLink>;
}

export const CONTACT_MESSAGES = {
  NOT_FOUND: 'La persona de contacto solicitada no existe.',
  LINK_NOT_FOUND: 'El vínculo de contacto solicitado no existe en este cliente.',
  CLIENT_NOT_FOUND: 'El cliente solicitado no existe.',
  DUPLICATE_EMAIL: 'Ya existe una persona de contacto con ese correo electrónico. Puede vincularla directamente a este cliente.',
  ALREADY_LINKED: 'Esta persona ya está vinculada a este cliente. Edite el vínculo existente para reactivarlo o cambiar su rol.',
  PERSON_INACTIVE: 'La persona de contacto está desactivada. Reactívela antes de vincularla a un cliente.',
  ALREADY_INACTIVE: 'La persona de contacto ya está desactivada.',
} as const;

export interface ContactManagementServiceDeps {
  contacts: IContactRepository;
  clients: Pick<IClientRepository, 'findById'>;
  portfolio: IClientPortfolioResolver;
  accessControl: AccessControlService;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

export class ContactManagementService implements IContactManagementService {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: ContactManagementServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  private async loadContactOrThrow(id: string): Promise<ContactRecord> {
    const contact = await this.deps.contacts.findById(id);
    if (contact === null) throw new NotFoundError(CONTACT_MESSAGES.NOT_FOUND);
    return contact;
  }

  private async loadClientOrThrow(id: string) {
    const agg = await this.deps.clients.findById(id);
    if (agg === null) throw new NotFoundError(CONTACT_MESSAGES.CLIENT_NOT_FOUND);
    return agg;
  }

  private async loadLinkOrThrow(clientId: string, linkId: string): Promise<LinkWithPersona> {
    const link = await this.deps.contacts.findLink(linkId);
    if (link === null || link.clienteId !== clientId) throw new NotFoundError(CONTACT_MESSAGES.LINK_NOT_FOUND);
    return link;
  }

  private duplicateEmail(existing: ContactRecord): ConflictError {
    return new ConflictError(CONTACT_MESSAGES.DUPLICATE_EMAIL, {
      details: {
        conflictType: 'DUPLICATE_CONTACT_EMAIL',
        existingContact: { id: existing.id, nombre: existing.nombre, email: existing.email, activo: existing.activo },
      },
    });
  }

  private async conflictOrNotFound(id: string): Promise<never> {
    const current = await this.deps.contacts.findById(id);
    if (current === null) throw new NotFoundError(CONTACT_MESSAGES.NOT_FOUND);
    throw versionConflict(current.version);
  }

  /** DTO del vínculo con `editableGlobalmente` calculado con el mismo `AccessControlService` que el Proxy. */
  private async linkDto(actor: AuthenticatedActor, link: LinkWithPersona): Promise<ClientContactLink> {
    if (this.deps.accessControl.can(actor, PERMISOS.CLIENTS_UPDATE_ALL).allowed) return toLinkDto(link, true);
    const evaluator = await ScopeEvaluator.create(actor, this.deps.accessControl, this.deps.portfolio, toBusinessDate(nowUtcIso(this.clock)));
    const linked = await this.deps.contacts.linkedClientsForPersonas([link.personaContactoId]);
    const editable = linked.every((row) => evaluator.canAccess(row.clienteId, row.assignedUserId, PERMISOS.CLIENTS_UPDATE_ALL));
    return toLinkDto(link, editable);
  }

  private async reloadLink(actor: AuthenticatedActor, linkId: string): Promise<ClientContactLink> {
    const link = await this.deps.contacts.findLink(linkId);
    if (link === null) throw new NotFoundError(CONTACT_MESSAGES.LINK_NOT_FOUND);
    return this.linkDto(actor, link);
  }

  /* ------------------------------------------ PersonaContacto ------------------------------------------ */

  async listContacts(_actor: AuthenticatedActor, query: ContactsListQuery, scope: AccessScopeFilter): Promise<ContactsPage> {
    const { items, total } = await this.deps.contacts.list(
      { page: query.page, pageSize: query.pageSize, search: query.search, activo: query.activo },
      scope,
    );
    return { items: items.map(toContactPublic), pagination: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  private newContactRecord(actor: AuthenticatedActor, input: { nombre: string; email: string; telefono?: string | null | undefined }, nowIso: string) {
    const phone = evaluatePhoneValidity(input.telefono);
    const record: ContactRecord = {
      id: this.newId(),
      nombre: input.nombre,
      email: input.email,
      telefono: phone.telefono,
      telefonoValido: phone.telefonoValido,
      activo: true,
      fechaAnonimizacion: null,
      creadoPorUsuarioId: actor.id,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    return record;
  }

  async createContact(actor: AuthenticatedActor, input: CreateContactRequest, ctx: RequestContext): Promise<ContactPublic> {
    const existing = await this.deps.contacts.findByEmail(input.email);
    if (existing !== null) throw this.duplicateEmail(existing);
    const nowIso = nowUtcIso(this.clock);
    const record = this.newContactRecord(actor, input, nowIso);
    const result = await this.deps.contacts.insert(record);
    if (!result.ok) {
      const raced = await this.deps.contacts.findByEmail(input.email);
      if (raced !== null) throw this.duplicateEmail(raced);
      throw new ConflictError(CONTACT_MESSAGES.DUPLICATE_EMAIL);
    }
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.CONTACT_CREATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PERSONA_CONTACTO, id: record.id },
      after: toContactPublic(record),
      context: toEventContext(ctx),
    });
    return toContactPublic(record);
  }

  async updateContact(actor: AuthenticatedActor, contactId: string, input: UpdateContactRequest, ctx: RequestContext): Promise<ContactPublic> {
    const current = await this.loadContactOrThrow(contactId);
    if (current.version !== input.version) throw versionConflict(current.version);

    const changes: ContactChanges = {};
    if (input.nombre !== undefined) changes.nombre = input.nombre;
    if (input.email !== undefined && input.email !== current.email) {
      const existing = await this.deps.contacts.findByEmail(input.email);
      if (existing !== null && existing.id !== contactId) throw this.duplicateEmail(existing);
      changes.email = input.email;
    }
    if (input.telefono !== undefined) {
      // Si el teléfono deja de ser E.164 válido, el consentimiento queda registrado pero inutilizable (FR-32).
      const phone = evaluatePhoneValidity(input.telefono);
      changes.telefono = phone.telefono;
      changes.telefonoValido = phone.telefonoValido;
    }

    const nowIso = nowUtcIso(this.clock);
    const updated = await this.deps.contacts.update(contactId, input.version, changes, nowIso);
    if (updated === 'DUPLICATE_EMAIL') {
      const existing = await this.deps.contacts.findByEmail(input.email ?? '');
      if (existing !== null) throw this.duplicateEmail(existing);
      throw new ConflictError(CONTACT_MESSAGES.DUPLICATE_EMAIL);
    }
    if (updated === null) return this.conflictOrNotFound(contactId);

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.CONTACT_UPDATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PERSONA_CONTACTO, id: contactId },
      before: toContactPublic(current),
      after: toContactPublic(updated),
      context: toEventContext(ctx),
    });
    return toContactPublic(updated);
  }

  async deactivateContact(
    actor: AuthenticatedActor,
    contactId: string,
    input: ContactStatusChangeRequest,
    ctx: RequestContext,
  ): Promise<ContactPublic> {
    const current = await this.loadContactOrThrow(contactId);
    if (current.version !== input.version) throw versionConflict(current.version);
    if (!current.activo) throw new UnprocessableEntityError(CONTACT_MESSAGES.ALREADY_INACTIVE, { details: { rule: 'CONTACT_STATE' } });

    // RB-05 sobre todos los clientes ACTIVO en los que la persona es contacto de facturación activo.
    const impacts = await this.deps.contacts.billingImpactForPersona(contactId);
    assertBillingContactInvariant(
      impacts.map((i) => ({ clienteId: i.clienteId, estadoCliente: i.estadoCliente, countBefore: i.activeBillingCount, countAfter: i.activeBillingCount - 1 })),
    );

    const nowIso = nowUtcIso(this.clock);
    const updated = await this.deps.contacts.setActive(contactId, input.version, false, nowIso);
    if (updated === null) return this.conflictOrNotFound(contactId);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.CONTACT_DEACTIVATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PERSONA_CONTACTO, id: contactId },
      before: { activo: true, version: current.version },
      after: { activo: false, version: updated.version, clientesAfectados: impacts.map((i) => i.clienteId) },
      motivo: input.motivo,
      context: toEventContext(ctx),
    });
    return toContactPublic(updated);
  }

  async reactivateContact(
    actor: AuthenticatedActor,
    contactId: string,
    input: ContactStatusChangeRequest,
    ctx: RequestContext,
  ): Promise<ContactPublic> {
    const current = await this.loadContactOrThrow(contactId);
    if (current.version !== input.version) throw versionConflict(current.version);
    if (current.activo) return toContactPublic(current);

    const nowIso = nowUtcIso(this.clock);
    const updated = await this.deps.contacts.setActive(contactId, input.version, true, nowIso);
    if (updated === null) return this.conflictOrNotFound(contactId);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.CONTACT_REACTIVATED,
      occurredAt: nowIso,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.PERSONA_CONTACTO, id: contactId },
      before: { activo: false, version: current.version },
      after: { activo: true, version: updated.version },
      motivo: input.motivo,
      context: toEventContext(ctx),
    });
    return toContactPublic(updated);
  }

  /* ----------------------------------------- Vínculos N:M ----------------------------------------- */

  async linkContact(
    actor: AuthenticatedActor,
    clientId: string,
    input: LinkClientContactRequest,
    ctx: RequestContext,
  ): Promise<ClientContactLink> {
    await this.loadClientOrThrow(clientId);
    const nowIso = nowUtcIso(this.clock);
    const linkBase = (personaContactoId: string): LinkRecord => ({
      id: this.newId(),
      clienteId: clientId,
      personaContactoId,
      rol: input.rol,
      idioma: input.idioma,
      activo: true,
      consentimientoWhatsApp: input.consentimientoWhatsApp,
      fechaConsentimiento: input.consentimientoWhatsApp ? nowIso : null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    let link: LinkRecord;
    let createdContact: ContactRecord | null = null;
    if (input.mode === 'existing') {
      const persona = await this.loadContactOrThrow(input.personaContactoId);
      if (!persona.activo) throw new UnprocessableEntityError(CONTACT_MESSAGES.PERSON_INACTIVE, { details: { rule: 'CONTACT_STATE' } });
      const already = await this.deps.contacts.findLinkByPair(clientId, persona.id);
      if (already !== null) {
        throw new ConflictError(CONTACT_MESSAGES.ALREADY_LINKED, { details: { conflictType: 'CONTACT_ALREADY_LINKED', linkId: already.id } });
      }
      assertWhatsAppConsentAllowed(persona.telefonoValido, input.consentimientoWhatsApp);
      link = linkBase(persona.id);
      await this.deps.contacts.insertLink(link);
    } else {
      const existing = await this.deps.contacts.findByEmail(input.email);
      if (existing !== null) throw this.duplicateEmail(existing);
      createdContact = this.newContactRecord(actor, input, nowIso);
      assertWhatsAppConsentAllowed(createdContact.telefonoValido, input.consentimientoWhatsApp);
      link = linkBase(createdContact.id);
      const result = await this.deps.contacts.insertContactWithLink(createdContact, link);
      if (!result.ok) {
        const raced = await this.deps.contacts.findByEmail(input.email);
        if (raced !== null) throw this.duplicateEmail(raced);
        throw new ConflictError(CONTACT_MESSAGES.DUPLICATE_EMAIL);
      }
    }

    const eventBase = { occurredAt: nowIso, actor: actorToEventActor(actor), context: toEventContext(ctx) };
    if (createdContact !== null) {
      await this.deps.eventBus.publish({
        ...eventBase,
        type: AUDIT_ACTIONS.CONTACT_CREATED,
        entity: { tipo: AUDIT_ENTITIES.PERSONA_CONTACTO, id: createdContact.id },
        after: toContactPublic(createdContact),
      });
    }
    await this.deps.eventBus.publish({
      ...eventBase,
      type: AUDIT_ACTIONS.CLIENT_CONTACT_LINKED,
      entity: { tipo: AUDIT_ENTITIES.CLIENTE_CONTACTO, id: link.id },
      after: linkAuditSnapshot(link),
    });
    if (link.consentimientoWhatsApp) {
      await this.deps.eventBus.publish({
        ...eventBase,
        type: AUDIT_ACTIONS.CLIENT_CONTACT_CONSENT_CHANGED,
        entity: { tipo: AUDIT_ENTITIES.CLIENTE_CONTACTO, id: link.id },
        before: { consentimientoWhatsApp: false, fechaConsentimiento: null },
        after: { consentimientoWhatsApp: true, fechaConsentimiento: link.fechaConsentimiento, clienteId: clientId },
      });
    }
    return this.reloadLink(actor, link.id);
  }

  async updateLink(
    actor: AuthenticatedActor,
    clientId: string,
    linkId: string,
    input: UpdateClientContactRequest,
    ctx: RequestContext,
  ): Promise<ClientContactLink> {
    const client = await this.loadClientOrThrow(clientId);
    const link = await this.loadLinkOrThrow(clientId, linkId);
    const nowIso = nowUtcIso(this.clock);

    const nextRol = input.rol ?? link.rol;
    const nextActivo = input.activo ?? link.activo;
    // RB-05: perder la condición de contacto de facturación activo no puede dejar a un cliente ACTIVO sin ninguno.
    const wasBilling = isActiveBillingContact({ rol: link.rol, vinculoActivo: link.activo, personaActiva: link.persona.activo });
    const willBeBilling = isActiveBillingContact({ rol: nextRol, vinculoActivo: nextActivo, personaActiva: link.persona.activo });
    if (wasBilling && !willBeBilling) {
      const countBefore = await this.deps.contacts.countActiveBillingContacts(clientId);
      assertBillingContactInvariant({ clienteId: clientId, estadoCliente: client.cliente.estado, countBefore, countAfter: countBefore - 1 });
    }

    const changes: LinkChanges = {};
    if (input.rol !== undefined && input.rol !== link.rol) changes.rol = input.rol;
    if (input.idioma !== undefined && input.idioma !== link.idioma) changes.idioma = input.idioma;
    if (input.activo !== undefined && input.activo !== link.activo) changes.activo = input.activo;
    let consentChanged = false;
    if (input.consentimientoWhatsApp !== undefined) {
      // RB-09: el consentimiento exige teléfono E.164 válido; al revocarlo se limpia la fecha.
      const consent = applyWhatsAppConsent(link, input.consentimientoWhatsApp, link.persona.telefonoValido, nowIso);
      consentChanged = consent.changed;
      if (consent.changed) {
        changes.consentimientoWhatsApp = consent.consentimientoWhatsApp;
        changes.fechaConsentimiento = consent.fechaConsentimiento;
      }
    }
    if (Object.keys(changes).length === 0) return this.linkDto(actor, link);

    const updated = await this.deps.contacts.updateLink(linkId, changes, nowIso);
    if (updated === null) throw new NotFoundError(CONTACT_MESSAGES.LINK_NOT_FOUND);

    const eventBase = { occurredAt: nowIso, actor: actorToEventActor(actor), context: toEventContext(ctx) };
    const otherFieldsChanged = changes.rol !== undefined || changes.idioma !== undefined || changes.activo !== undefined;
    if (otherFieldsChanged) {
      await this.deps.eventBus.publish({
        ...eventBase,
        type: changes.activo === false ? AUDIT_ACTIONS.CLIENT_CONTACT_DEACTIVATED : AUDIT_ACTIONS.CLIENT_CONTACT_UPDATED,
        entity: { tipo: AUDIT_ENTITIES.CLIENTE_CONTACTO, id: linkId },
        before: linkAuditSnapshot(link),
        after: linkAuditSnapshot(updated),
      });
    }
    if (consentChanged) {
      await this.deps.eventBus.publish({
        ...eventBase,
        type: AUDIT_ACTIONS.CLIENT_CONTACT_CONSENT_CHANGED,
        entity: { tipo: AUDIT_ENTITIES.CLIENTE_CONTACTO, id: linkId },
        before: { consentimientoWhatsApp: link.consentimientoWhatsApp, fechaConsentimiento: link.fechaConsentimiento },
        after: { consentimientoWhatsApp: updated.consentimientoWhatsApp, fechaConsentimiento: updated.fechaConsentimiento, clienteId: clientId },
      });
    }
    return this.reloadLink(actor, linkId);
  }

  async deactivateLink(actor: AuthenticatedActor, clientId: string, linkId: string, ctx: RequestContext): Promise<ClientContactLink> {
    return this.updateLink(actor, clientId, linkId, { activo: false }, ctx);
  }
}
