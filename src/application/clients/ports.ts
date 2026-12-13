import type { EstadoCliente } from '../../domain/clients/client-state';
import type { DelegationLike } from '../../domain/clients/delegation-rules';
import type { RolNombre } from '../../domain/security/roles';
import type { BusinessDate } from '../../shared/datetime';
import type { ClientSortBy } from '../../shared/schemas/clients';
import type { IdiomaContacto, RolContacto } from '../../shared/schemas/contacts';
import type { EstadoDelegacion } from '../../shared/schemas/delegations';
import type { ColorEtiqueta } from '../../shared/schemas/tags';

/**
 * Puertos del Módulo 2 (Clientes) y de las delegaciones temporales del Módulo 1.
 * Implementaciones D1/Drizzle en `src/infrastructure/db/repositories/`.
 */

/**
 * Filtro de alcance obligatorio que `AuthorizationServiceProxy` inyecta en todo listado (NFR-45):
 * ninguna consulta SQL puede olvidar el filtro de cartera/delegación de un `LECTOR`.
 */
export type AccessScopeFilter = { mode: 'ALL' } | { mode: 'SCOPED'; userId: string; effectiveDate: BusinessDate };

export interface UserRef {
  id: string;
  nombre: string;
  email: string;
}

/* ------------------------------------------------------------------------------------------------
 * Clientes
 * ---------------------------------------------------------------------------------------------- */

export interface ClientRecord {
  id: string;
  nombre: string;
  sector: string;
  ciudad: string;
  provinciaEstado: string | null;
  paisComercial: string;
  web: string | null;
  notasComerciales: string | null;
  estado: EstadoCliente;
  motivoEstado: string | null;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface FiscalRecord {
  clienteId: string;
  idFiscal: string;
  idFiscalNormalizado: string;
  razonSocial: string;
  direccionFiscal: string;
  codigoPostal: string | null;
  ciudadFiscal: string;
  pais: string;
  divisa: string;
  condicionesPagoDias: number | null;
  updatedAt: string;
}

export interface AssignmentRecord {
  clienteId: string;
  usuarioId: string;
  asignadoPorUsuarioId: string;
  fechaAsignacion: string;
  motivo: string | null;
}

export interface ClientAggregate {
  cliente: ClientRecord;
  fiscal: FiscalRecord | null;
  asignacion: (AssignmentRecord & { usuario: UserRef }) | null;
}

export interface ClientListItem {
  cliente: ClientRecord;
  fiscal: Pick<FiscalRecord, 'razonSocial' | 'idFiscal' | 'pais' | 'divisa'> | null;
  responsable: UserRef | null;
  accesoVia: 'CARTERA' | 'DELEGACION' | 'GLOBAL';
  favorito: boolean;
  ultimoAccesoAt: string | null;
}

export interface ClientListFilter {
  page: number;
  pageSize: number;
  actorUserId: string;
  search?: string | undefined;
  pais?: string | undefined;
  ciudad?: string | undefined;
  sector?: string | undefined;
  estado?: EstadoCliente | undefined;
  etiquetaId?: string | undefined;
  favoritos?: boolean | undefined;
  recientes?: boolean | undefined;
  asignadoAUsuarioId?: string | undefined;
  sortBy: ClientSortBy;
  sortDir: 'asc' | 'desc';
}

export interface DuplicateCandidate {
  id: string;
  nombre: string;
  razonSocial: string;
  idFiscal: string;
  pais: string;
  estado: EstadoCliente;
  assignedUserId: string | null;
}

export interface NewClientBundle {
  cliente: ClientRecord;
  fiscal: FiscalRecord;
  asignacion: AssignmentRecord | null;
  etiquetas: ReadonlyArray<{ etiquetaId: string; asignadaPorUsuarioId: string }>;
}

export type ComercialChanges = Partial<
  Pick<ClientRecord, 'nombre' | 'sector' | 'ciudad' | 'provinciaEstado' | 'paisComercial' | 'web' | 'notasComerciales'>
>;
export type FiscalChanges = Partial<Omit<FiscalRecord, 'clienteId' | 'updatedAt'>>;

export interface MergeCommand {
  sourceId: string;
  targetId: string;
  sourceVersion: number;
  targetVersion: number;
  transferirContactos: boolean;
  transferirEtiquetas: boolean;
  actorId: string;
  motivoEstadoOrigen: string;
  now: string;
}

export type MergeOutcome = { ok: true; contactosTransferidos: number; etiquetasTransferidas: number } | { ok: false };

export interface IClientRepository {
  findById(id: string): Promise<ClientAggregate | null>;
  list(filter: ClientListFilter, scope: AccessScopeFilter): Promise<{ items: ClientListItem[]; total: number }>;
  findDuplicates(idFiscalNormalizado: string, excludeClientId?: string): Promise<DuplicateCandidate[]>;
  /** Alta atómica (`db.batch`): cliente + datos fiscales + asignación + etiquetas. */
  insert(bundle: NewClientBundle): Promise<void>;
  /** Concurrencia optimista atómica: `null` si `version` no coincide (sin mutaciones parciales). */
  update(id: string, expectedVersion: number, comercial: ComercialChanges, fiscal: FiscalChanges, now: string): Promise<ClientRecord | null>;
  changeState(id: string, expectedVersion: number, estado: EstadoCliente, motivoEstado: string | null, now: string): Promise<ClientRecord | null>;
  /** Asigna (o desasigna con `null`) la cartera principal incrementando `version`. */
  assign(
    id: string,
    expectedVersion: number,
    assignment: Omit<AssignmentRecord, 'clienteId'> | null,
    now: string,
  ): Promise<ClientRecord | null>;
  /** Fusión asistida atómica: ninguna mutación si alguna versión no coincide. */
  merge(command: MergeCommand): Promise<MergeOutcome>;
  getPreference(userId: string, clienteId: string): Promise<{ favorito: boolean; ultimoAccesoAt: string | null } | null>;
  setFavorite(userId: string, clienteId: string, favorito: boolean, now: string): Promise<void>;
  touchLastAccess(userId: string, clienteId: string, now: string): Promise<void>;
}

/** Resolución de cartera/delegación usada por el Proxy antes de delegar en los servicios reales. */
export interface ClientAccessInfo {
  clienteId: string;
  estado: EstadoCliente;
  assignedUserId: string | null;
  delegations: DelegationLike[];
}

export interface IClientPortfolioResolver {
  /** `null` si el cliente no existe. `delegations`: delegaciones activas recibidas por `userId`. */
  resolveClientAccess(userId: string, clienteId: string): Promise<ClientAccessInfo | null>;
  /** Delegaciones con `activa = 1` en las que `userId` es receptor (la vigencia la decide el dominio). */
  findActiveDelegationsForReceptor(userId: string): Promise<DelegationLike[]>;
  /** Clientes (y su titular) vinculados a una persona de contacto; `null` si la persona no existe. */
  findContactLinkedClients(personaContactoId: string): Promise<Array<{ clienteId: string; assignedUserId: string | null }> | null>;
  /** Cedente/receptor de una delegación; `null` si no existe. */
  findDelegationParties(delegationId: string): Promise<{ cedenteUsuarioId: string; receptorUsuarioId: string } | null>;
}

/* ------------------------------------------------------------------------------------------------
 * Contactos
 * ---------------------------------------------------------------------------------------------- */

export interface ContactRecord {
  id: string;
  nombre: string;
  email: string;
  telefono: string | null;
  telefonoValido: boolean;
  activo: boolean;
  fechaAnonimizacion: string | null;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface LinkRecord {
  id: string;
  clienteId: string;
  personaContactoId: string;
  rol: RolContacto;
  idioma: IdiomaContacto;
  activo: boolean;
  consentimientoWhatsApp: boolean;
  fechaConsentimiento: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LinkWithPersona extends LinkRecord {
  persona: ContactRecord;
}

export interface ContactListFilter {
  page: number;
  pageSize: number;
  search?: string | undefined;
  activo?: boolean | undefined;
}

export type ContactChanges = Partial<Pick<ContactRecord, 'nombre' | 'email' | 'telefono' | 'telefonoValido'>>;
export type LinkChanges = Partial<Pick<LinkRecord, 'rol' | 'idioma' | 'activo' | 'consentimientoWhatsApp' | 'fechaConsentimiento'>>;

/** Para RB-05: clientes donde la persona es contacto de facturación activo y su recuento actual. */
export interface PersonaBillingImpact {
  clienteId: string;
  estadoCliente: EstadoCliente;
  activeBillingCount: number;
}

export interface IContactRepository {
  findById(id: string): Promise<ContactRecord | null>;
  findByEmail(email: string): Promise<ContactRecord | null>;
  list(filter: ContactListFilter, scope: AccessScopeFilter): Promise<{ items: ContactRecord[]; total: number }>;
  insert(contact: ContactRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_EMAIL' }>;
  update(id: string, expectedVersion: number, changes: ContactChanges, now: string): Promise<ContactRecord | null | 'DUPLICATE_EMAIL'>;
  setActive(id: string, expectedVersion: number, activo: boolean, now: string): Promise<ContactRecord | null>;
  listLinksForClient(clienteId: string): Promise<LinkWithPersona[]>;
  findLink(linkId: string): Promise<LinkWithPersona | null>;
  findLinkByPair(clienteId: string, personaContactoId: string): Promise<LinkRecord | null>;
  insertLink(link: LinkRecord): Promise<void>;
  /** Alta atómica de persona + vínculo (`db.batch`). */
  insertContactWithLink(contact: ContactRecord, link: LinkRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_EMAIL' }>;
  updateLink(linkId: string, changes: LinkChanges, now: string): Promise<LinkRecord | null>;
  /** Nº de contactos de facturación activos (vínculo FACTURACION activo + persona activa) del cliente. */
  countActiveBillingContacts(clienteId: string): Promise<number>;
  /** Clientes en los que la persona es contacto de facturación activo, con su recuento actual. */
  billingImpactForPersona(personaContactoId: string): Promise<PersonaBillingImpact[]>;
  /** Vínculos (de cualquier estado) de cada persona y titular actual de cada cliente vinculado. */
  linkedClientsForPersonas(
    personaIds: readonly string[],
  ): Promise<Array<{ personaContactoId: string; clienteId: string; assignedUserId: string | null }>>;
}

/* ------------------------------------------------------------------------------------------------
 * Etiquetas
 * ---------------------------------------------------------------------------------------------- */

export interface TagRecord {
  id: string;
  nombre: string;
  nombreNormalizado: string;
  descripcion: string | null;
  color: ColorEtiqueta;
  createdAt: string;
  updatedAt: string;
}

export type TagChanges = Partial<Pick<TagRecord, 'nombre' | 'nombreNormalizado' | 'descripcion' | 'color'>>;

export interface ITagRepository {
  list(scope: AccessScopeFilter): Promise<Array<TagRecord & { clientesCount: number }>>;
  findById(id: string): Promise<TagRecord | null>;
  findByIds(ids: readonly string[]): Promise<TagRecord[]>;
  countVisibleClients(tagId: string, scope: AccessScopeFilter): Promise<number>;
  insert(tag: TagRecord): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_NAME' }>;
  update(id: string, changes: TagChanges, now: string): Promise<TagRecord | null | 'DUPLICATE_NAME'>;
  /** Borra la etiqueta y sus vínculos (`db.batch`); devuelve el nº de clientes desvinculados o `null` si no existía. */
  delete(id: string): Promise<number | null>;
  listForClient(clienteId: string): Promise<TagRecord[]>;
  listForClients(clienteIds: readonly string[]): Promise<Map<string, TagRecord[]>>;
  /** `true` si se insertó; `false` si ya estaba asignada (idempotente). */
  assignToClient(clienteId: string, etiquetaId: string, actorId: string, now: string): Promise<boolean>;
  removeFromClient(clienteId: string, etiquetaId: string): Promise<boolean>;
}

/* ------------------------------------------------------------------------------------------------
 * Delegaciones temporales
 * ---------------------------------------------------------------------------------------------- */

export interface DelegationRecord {
  id: string;
  cedenteUsuarioId: string;
  receptorUsuarioId: string;
  clienteId: string | null;
  fechaInicio: string;
  fechaFin: string;
  activa: boolean;
  motivo: string;
  creadoPorUsuarioId: string;
  finalizadaEn: string | null;
  finalizadaPorUsuarioId: string | null;
  motivoFinalizacion: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DelegationView extends DelegationRecord {
  cedente: UserRef;
  receptor: UserRef;
  cliente: { id: string; nombre: string } | null;
}

export interface DelegationListFilter {
  page: number;
  pageSize: number;
  estadoEfectivo?: EstadoDelegacion | undefined;
  cedenteUsuarioId?: string | undefined;
  receptorUsuarioId?: string | undefined;
  clienteId?: string | undefined;
}

export interface UserDirectoryEntry extends UserRef {
  rol: RolNombre;
  estadoCuenta: string;
}

export interface IDelegationRepository {
  /** Marca `activa = 0` las vencidas (`fecha_fin < today`) y las devuelve (para `DELEGATION_EXPIRED`). */
  syncExpired(today: BusinessDate, now: string, reason: string): Promise<DelegationRecord[]>;
  list(filter: DelegationListFilter, scope: AccessScopeFilter, today: BusinessDate): Promise<{ items: DelegationView[]; total: number }>;
  findById(id: string): Promise<DelegationView | null>;
  findActiveBetween(cedenteUsuarioId: string, receptorUsuarioId: string): Promise<DelegationRecord[]>;
  insert(record: DelegationRecord): Promise<void>;
  /** Revoca solo si sigue activa; `null` si no lo estaba. */
  revoke(id: string, actorId: string, motivo: string, now: string): Promise<DelegationRecord | null>;
  listActiveUsers(): Promise<UserDirectoryEntry[]>;
  findUser(id: string): Promise<UserDirectoryEntry | null>;
}
