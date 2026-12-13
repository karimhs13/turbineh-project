import type { UserPublic } from '../../shared/schemas/auth';
import {
  UserResponseSchema,
  UsersListResponseSchema,
  type CreateUserRequest,
  type UpdateUserRequest,
  type UserStatusChangeRequest,
  type UsersListResponse,
} from '../../shared/schemas/users';
import { apiRequest } from './client';

export interface UsersListParams {
  page: number;
  pageSize: number;
  search?: string;
  rol?: string;
  estadoCuenta?: string;
}

export async function listUsers(params: UsersListParams, signal?: AbortSignal): Promise<UsersListResponse> {
  const { data } = await apiRequest('/users', {
    schema: UsersListResponseSchema,
    query: { ...params },
    ...(signal === undefined ? {} : { signal }),
  });
  return data;
}

export async function createUser(input: CreateUserRequest): Promise<UserPublic> {
  const { data } = await apiRequest('/users', { method: 'POST', body: input, schema: UserResponseSchema });
  return data.user;
}

export async function updateUser(id: string, input: UpdateUserRequest): Promise<UserPublic> {
  const { data } = await apiRequest(`/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: input, schema: UserResponseSchema });
  return data.user;
}

export async function deactivateUser(id: string, input: UserStatusChangeRequest): Promise<UserPublic> {
  const { data } = await apiRequest(`/users/${encodeURIComponent(id)}/deactivate`, {
    method: 'POST',
    body: input,
    schema: UserResponseSchema,
  });
  return data.user;
}

export async function reactivateUser(id: string, input: UserStatusChangeRequest): Promise<UserPublic> {
  const { data } = await apiRequest(`/users/${encodeURIComponent(id)}/reactivate`, {
    method: 'POST',
    body: input,
    schema: UserResponseSchema,
  });
  return data.user;
}
