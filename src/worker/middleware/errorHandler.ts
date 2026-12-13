import type { Context, ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ZodError } from 'zod';
import { AppError, NotFoundError } from '../../shared/errors';
import type { ApiErrorCode, ApiErrorResponse } from '../../shared/schemas/common';
import type { AppEnv } from '../types';
import { logJson } from './structuredLogger';

const STATUS_TO_CODE: Readonly<Record<number, ApiErrorCode>> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'TOO_MANY_REQUESTS',
  503: 'SERVICE_UNAVAILABLE',
};

function resolveRequestId(c: Context<AppEnv>): string {
  return c.get('requestId') ?? crypto.randomUUID();
}

/** Construye la respuesta con el sobre de error estándar (`ApiErrorResponseSchema`). */
export function errorResponse(
  c: Context<AppEnv>,
  status: ContentfulStatusCode,
  code: ApiErrorCode,
  message: string,
  details?: Record<string, unknown>,
): Response {
  const body: ApiErrorResponse = {
    error: {
      code,
      message,
      requestId: resolveRequestId(c),
      ...(details === undefined ? {} : { details }),
    },
  };
  return c.json(body, status);
}

/**
 * Manejador global (`app.onError`): traduce `AppError`, `ZodError`, `HTTPException`
 * y errores inesperados al sobre JSON estándar sin filtrar stack traces al cliente.
 */
export const errorHandler: ErrorHandler<AppEnv> = (err, c) => {
  const requestId = resolveRequestId(c);

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logJson({ level: 'error', event: 'http.app_error', requestId, code: err.code, message: err.message });
    }
    const response = errorResponse(c, err.statusCode, err.code, err.message, err.details);
    // 429: expone también la cabecera estándar `Retry-After` (segundos) si el error la conoce.
    const retryAfter = err.details?.['retryAfterSeconds'];
    if (err.statusCode === 429 && typeof retryAfter === 'number' && Number.isFinite(retryAfter)) {
      response.headers.set('Retry-After', String(Math.max(1, Math.ceil(retryAfter))));
    }
    return response;
  }

  if (err instanceof ZodError) {
    return errorResponse(c, 400, 'VALIDATION_ERROR', 'Los datos enviados no son válidos.', {
      issues: err.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })),
    });
  }

  if (err instanceof HTTPException) {
    const code = STATUS_TO_CODE[err.status] ?? 'INTERNAL_ERROR';
    const status: ContentfulStatusCode = code === 'INTERNAL_ERROR' ? 500 : err.status;
    return errorResponse(c, status, code, err.message || 'Error en la petición.');
  }

  logJson({
    level: 'error',
    event: 'http.unhandled_error',
    requestId,
    errorName: err.name,
    message: err.message,
    stack: err.stack,
  });
  return errorResponse(c, 500, 'INTERNAL_ERROR', 'Se ha producido un error interno. Inténtelo de nuevo más tarde.');
};

/** Fallback 404 JSON para rutas inexistentes (evita devolver el `index.html` de la SPA bajo `/api/*`). */
export const notFoundHandler = (c: Context<AppEnv>): Response => {
  const err = new NotFoundError('El endpoint solicitado no existe.');
  return errorResponse(c, err.statusCode, err.code, err.message);
};
