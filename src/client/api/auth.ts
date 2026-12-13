import {
  AuthMeResponseSchema,
  DevOutboxResponseSchema,
  MessageResponseSchema,
  OkResponseSchema,
  type AuthMeResponse,
  type DevOutboxResponse,
  type ForgotPasswordRequest,
  type LoginRequest,
  type ResetPasswordRequest,
} from '../../shared/schemas/auth';
import { apiRequest } from './client';

export async function login(input: LoginRequest): Promise<AuthMeResponse> {
  const { data } = await apiRequest('/auth/login', {
    method: 'POST',
    body: input,
    schema: AuthMeResponseSchema,
    skipUnauthorizedHandler: true,
  });
  return data;
}

export async function logout(): Promise<void> {
  await apiRequest('/auth/logout', { method: 'POST', schema: OkResponseSchema, skipUnauthorizedHandler: true });
}

export async function fetchMe(signal?: AbortSignal): Promise<AuthMeResponse> {
  const { data } = await apiRequest('/auth/me', {
    schema: AuthMeResponseSchema,
    skipUnauthorizedHandler: true,
    ...(signal === undefined ? {} : { signal }),
  });
  return data;
}

export async function requestPasswordReset(input: ForgotPasswordRequest): Promise<string> {
  const { data } = await apiRequest('/auth/forgot-password', { method: 'POST', body: input, schema: MessageResponseSchema });
  return data.message;
}

export async function resetPassword(input: ResetPasswordRequest): Promise<void> {
  await apiRequest('/auth/reset-password', { method: 'POST', body: input, schema: OkResponseSchema });
}

export async function fetchDevOutbox(): Promise<DevOutboxResponse> {
  const { data } = await apiRequest('/auth/dev-outbox', { schema: DevOutboxResponseSchema });
  return data;
}
