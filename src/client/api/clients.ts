import { z } from 'zod';
import {
  ClientResponseSchema,
  ClientsListResponseSchema,
  ClientTagsResponseSchema,
  DuplicatesResponseSchema,
  FavoriteResponseSchema,
  MergeResponseSchema,
  type AssignClientRequest,
  type ChangeClientStateRequest,
  type ClientDetail,
  type ClientMergeResult,
  type ClientsListResponse,
  type CreateClientRequest,
  type DuplicatesResponse,
  type MergeClientsRequest,
  type UpdateClientRequest,
} from '../../shared/schemas/clients';
import {
  ClientContactLinkResponseSchema,
  ContactResponseSchema,
  ContactsListResponseSchema,
  type ClientContactLink,
  type ContactPublic,
  type ContactsListResponse,
  type ContactStatusChangeRequest,
  type CreateContactRequest,
  type LinkClientContactRequest,
  type UpdateClientContactRequest,
  type UpdateContactRequest,
} from '../../shared/schemas/contacts';
import {
  DelegationCandidatesResponseSchema,
  DelegationResponseSchema,
  DelegationsListResponseSchema,
  type CreateDelegationRequest,
  type DelegationCandidate,
  type DelegationPublic,
  type DelegationsListResponse,
} from '../../shared/schemas/delegations';
import {
  TagResponseSchema,
  TagsListResponseSchema,
  type CreateTagRequest,
  type TagPublic,
  type TagRef,
  type UpdateTagRequest,
} from '../../shared/schemas/tags';
import { apiRequest } from './client';

type Query = Record<string, string | number | undefined | null>;
const enc = encodeURIComponent;
const withSignal = (signal?: AbortSignal) => (signal === undefined ? {} : { signal });

/* ------------------------------------------- Clientes ------------------------------------------- */

export async function listClients(query: Query, signal?: AbortSignal): Promise<ClientsListResponse> {
  return (await apiRequest('/clients', { schema: ClientsListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function checkDuplicates(idFiscal: string, excludeClientId?: string, signal?: AbortSignal): Promise<DuplicatesResponse> {
  return (
    await apiRequest('/clients/duplicates', {
      schema: DuplicatesResponseSchema,
      query: { idFiscal, excludeClientId },
      ...withSignal(signal),
    })
  ).data;
}

export async function getClient(id: string, signal?: AbortSignal): Promise<ClientDetail> {
  return (await apiRequest(`/clients/${enc(id)}`, { schema: ClientResponseSchema, ...withSignal(signal) })).data.client;
}

export async function createClient(input: CreateClientRequest): Promise<ClientDetail> {
  return (await apiRequest('/clients', { method: 'POST', body: input, schema: ClientResponseSchema })).data.client;
}

export async function updateClient(id: string, input: UpdateClientRequest): Promise<ClientDetail> {
  return (await apiRequest(`/clients/${enc(id)}`, { method: 'PATCH', body: input, schema: ClientResponseSchema })).data.client;
}

export async function changeClientState(id: string, input: ChangeClientStateRequest): Promise<ClientDetail> {
  return (await apiRequest(`/clients/${enc(id)}/state`, { method: 'POST', body: input, schema: ClientResponseSchema })).data.client;
}

export async function assignClient(id: string, input: AssignClientRequest): Promise<ClientDetail> {
  return (await apiRequest(`/clients/${enc(id)}/assignment`, { method: 'PUT', body: input, schema: ClientResponseSchema })).data.client;
}

export async function setFavorite(id: string, favorito: boolean): Promise<boolean> {
  return (await apiRequest(`/clients/${enc(id)}/favorite`, { method: 'PUT', body: { favorito }, schema: FavoriteResponseSchema })).data.favorito;
}

export async function assignTag(id: string, tagId: string): Promise<TagRef[]> {
  return (await apiRequest(`/clients/${enc(id)}/tags/${enc(tagId)}`, { method: 'POST', schema: ClientTagsResponseSchema })).data.etiquetas;
}

export async function removeTag(id: string, tagId: string): Promise<TagRef[]> {
  return (await apiRequest(`/clients/${enc(id)}/tags/${enc(tagId)}`, { method: 'DELETE', schema: ClientTagsResponseSchema })).data.etiquetas;
}

export async function mergeClients(input: MergeClientsRequest): Promise<ClientMergeResult> {
  return (await apiRequest('/clients/merge', { method: 'POST', body: input, schema: MergeResponseSchema })).data.result;
}

/* ------------------------------------------ Contactos ------------------------------------------ */

export async function listContacts(query: Query, signal?: AbortSignal): Promise<ContactsListResponse> {
  return (await apiRequest('/contacts', { schema: ContactsListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function createContact(input: CreateContactRequest): Promise<ContactPublic> {
  return (await apiRequest('/contacts', { method: 'POST', body: input, schema: ContactResponseSchema })).data.contact;
}

export async function updateContact(id: string, input: UpdateContactRequest): Promise<ContactPublic> {
  return (await apiRequest(`/contacts/${enc(id)}`, { method: 'PATCH', body: input, schema: ContactResponseSchema })).data.contact;
}

export async function setContactActive(id: string, activo: boolean, input: ContactStatusChangeRequest): Promise<ContactPublic> {
  return (
    await apiRequest(`/contacts/${enc(id)}/${activo ? 'reactivate' : 'deactivate'}`, { method: 'POST', body: input, schema: ContactResponseSchema })
  ).data.contact;
}

export async function linkContact(clientId: string, input: LinkClientContactRequest): Promise<ClientContactLink> {
  return (await apiRequest(`/clients/${enc(clientId)}/contacts`, { method: 'POST', body: input, schema: ClientContactLinkResponseSchema })).data.link;
}

export async function updateLink(clientId: string, linkId: string, input: UpdateClientContactRequest): Promise<ClientContactLink> {
  return (
    await apiRequest(`/clients/${enc(clientId)}/contacts/${enc(linkId)}`, { method: 'PATCH', body: input, schema: ClientContactLinkResponseSchema })
  ).data.link;
}

export async function deactivateLink(clientId: string, linkId: string): Promise<ClientContactLink> {
  return (await apiRequest(`/clients/${enc(clientId)}/contacts/${enc(linkId)}`, { method: 'DELETE', schema: ClientContactLinkResponseSchema })).data.link;
}

/* ------------------------------------------- Etiquetas ------------------------------------------- */

export async function listTags(signal?: AbortSignal): Promise<TagPublic[]> {
  return (await apiRequest('/tags', { schema: TagsListResponseSchema, ...withSignal(signal) })).data.items;
}

export async function createTag(input: CreateTagRequest): Promise<TagPublic> {
  return (await apiRequest('/tags', { method: 'POST', body: input, schema: TagResponseSchema })).data.tag;
}

export async function updateTag(id: string, input: UpdateTagRequest): Promise<TagPublic> {
  return (await apiRequest(`/tags/${enc(id)}`, { method: 'PATCH', body: input, schema: TagResponseSchema })).data.tag;
}

export async function deleteTag(id: string): Promise<void> {
  await apiRequest(`/tags/${enc(id)}`, { method: 'DELETE', schema: z.object({ id: z.string(), clientesDesvinculados: z.number() }) });
}

/* ----------------------------------------- Delegaciones ----------------------------------------- */

export async function listDelegations(query: Query, signal?: AbortSignal): Promise<DelegationsListResponse> {
  return (await apiRequest('/delegations', { schema: DelegationsListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function listDelegationCandidates(signal?: AbortSignal): Promise<DelegationCandidate[]> {
  return (await apiRequest('/delegations/candidates', { schema: DelegationCandidatesResponseSchema, ...withSignal(signal) })).data.items;
}

export async function createDelegation(input: CreateDelegationRequest): Promise<DelegationPublic> {
  return (await apiRequest('/delegations', { method: 'POST', body: input, schema: DelegationResponseSchema })).data.delegation;
}

export async function revokeDelegation(id: string, motivo: string): Promise<DelegationPublic> {
  return (await apiRequest(`/delegations/${enc(id)}/revoke`, { method: 'POST', body: { motivo }, schema: DelegationResponseSchema })).data.delegation;
}
