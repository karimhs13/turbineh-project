import type { z } from 'zod';
import { ApiErrorResponseSchema, type ApiErrorCode } from '../../shared/schemas/common';
import { HealthResponseSchema, type HealthResponse } from '../../shared/schemas/health';

const API_BASE = '/api/v1';

export type ClientErrorCode = ApiErrorCode | 'NETWORK_ERROR' | 'INVALID_RESPONSE';

/** Error normalizado del cliente HTTP con mensaje en español apto para mostrar en la UI. */
export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ClientErrorCode;
  readonly requestId: string | null;
  readonly details?: Record<string, unknown>;

  constructor(params: {
    status: number;
    code: ClientErrorCode;
    message: string;
    requestId: string | null;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
    if (params.details !== undefined) {
      this.details = params.details;
    }
  }
}

export interface ApiResult<T> {
  data: T;
  status: number;
  requestId: string | null;
}

type UnauthorizedListener = (error: ApiClientError) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

/**
 * Suscribe un manejador global a las respuestas `401` (sesión caducada o revocada).
 * `AuthProvider` lo usa para volver a `/login` sin que cada vista gestione la expiración.
 */
export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

export interface ApiRequestOptions<T> {
  /** Esquema Zod con el que se valida el cuerpo de la respuesta. */
  schema: z.ZodType<T>;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Códigos no-2xx cuyo cuerpo sigue el esquema de éxito (p. ej. 503 en `/health`). */
  acceptStatuses?: readonly number[];
  /** Query string opcional (se omiten valores vacíos o `undefined`). */
  query?: Record<string, string | number | undefined | null>;
  /** No notificar `401` al manejador global (p. ej. login con credenciales erróneas). */
  skipUnauthorizedHandler?: boolean;
  /** Cabeceras adicionales (p. ej. `Idempotency-Key` en emisión y conversión, NFR-24). */
  headers?: Record<string, string>;
}

function buildQuery(query: ApiRequestOptions<unknown>['query']): string {
  if (query === undefined) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const text = params.toString();
  return text.length > 0 ? `?${text}` : '';
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length === 0) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Cliente `fetch` tipado hacia `/api/v1` con validación Zod y normalización de errores. */
export async function apiRequest<T>(path: string, options: ApiRequestOptions<T>): Promise<ApiResult<T>> {
  const { schema, method = 'GET', body, signal, acceptStatuses = [], query, skipUnauthorizedHandler = false, headers = {} } = options;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}${buildQuery(query)}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'No se pudo conectar con el servidor. Compruebe que `npm run dev` está en ejecución.',
      requestId: null,
    });
  }

  const requestId = response.headers.get('X-Request-Id');
  const payload = await readJson(response);

  if (!response.ok && !acceptStatuses.includes(response.status)) {
    const parsedError = ApiErrorResponseSchema.safeParse(payload);
    if (parsedError.success) {
      const { code, message, details } = parsedError.data.error;
      const error = new ApiClientError({
        status: response.status,
        code,
        message,
        requestId: parsedError.data.error.requestId,
        ...(details === undefined ? {} : { details }),
      });
      if (response.status === 401 && !skipUnauthorizedHandler) {
        for (const listener of unauthorizedListeners) listener(error);
      }
      throw error;
    }
    throw new ApiClientError({
      status: response.status,
      code: 'INTERNAL_ERROR',
      message: `El servidor respondió con un error inesperado (HTTP ${response.status}).`,
      requestId,
    });
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiClientError({
      status: response.status,
      code: 'INVALID_RESPONSE',
      message: 'La respuesta del servidor no tiene el formato esperado.',
      requestId,
    });
  }

  return { data: parsed.data, status: response.status, requestId };
}

/** `GET /api/v1/health`: un 503 devuelve igualmente el informe (estado `degraded`). */
export function fetchHealth(signal?: AbortSignal): Promise<ApiResult<HealthResponse>> {
  return apiRequest('/health', {
    schema: HealthResponseSchema,
    acceptStatuses: [503],
    ...(signal === undefined ? {} : { signal }),
  });
}

/** Normaliza cualquier error a `ApiClientError` para mostrarlo en la UI. */
export function toClientError(error: unknown, fallback = 'Se produjo un error inesperado. Inténtelo de nuevo.'): ApiClientError {
  if (error instanceof ApiClientError) return error;
  return new ApiClientError({ status: 0, code: 'INTERNAL_ERROR', message: fallback, requestId: null });
}

/** Extrae los mensajes de validación Zod devueltos por la API (`details.issues`) indexados por campo. */
export function fieldErrorsFrom(error: ApiClientError): Record<string, string> {
  const issues = error.details?.['issues'];
  const result: Record<string, string> = {};
  if (!Array.isArray(issues)) return result;
  for (const issue of issues) {
    if (issue !== null && typeof issue === 'object' && 'path' in issue && 'message' in issue) {
      const path = String(issue.path);
      if (!(path in result)) result[path] = String(issue.message);
    }
  }
  return result;
}
