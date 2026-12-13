import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
  UnprocessableEntityError,
  ValidationError,
} from '../../src/shared/errors';
import { ApiErrorResponseSchema } from '../../src/shared/schemas/common';
import { errorHandler, notFoundHandler } from '../../src/worker/middleware/errorHandler';
import { structuredLogger } from '../../src/worker/middleware/structuredLogger';
import type { AppEnv } from '../../src/worker/types';

/** App mínima con los middlewares reales para ejercitar el manejador global de errores. */
function buildApp(thrower: () => never): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use('*', structuredLogger);
  app.get('/boom', () => thrower());
  app.notFound(notFoundHandler);
  app.onError(errorHandler);
  return app;
}

async function call(app: Hono<AppEnv>, path = '/boom'): Promise<Response> {
  const ctx = createExecutionContext();
  const response = await app.fetch(new Request(`http://localhost${path}`), env, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('errorHandler — traducción al sobre JSON estándar', () => {
  it.each([
    [new ValidationError(), 400, 'VALIDATION_ERROR'],
    [new UnauthorizedError(), 401, 'UNAUTHORIZED'],
    [new ForbiddenError(), 403, 'FORBIDDEN'],
    [new NotFoundError(), 404, 'NOT_FOUND'],
    [new ConflictError(), 409, 'CONFLICT'],
    [new UnprocessableEntityError(), 422, 'UNPROCESSABLE_ENTITY'],
    [new ServiceUnavailableError(), 503, 'SERVICE_UNAVAILABLE'],
  ] as const)('%s → HTTP %d / %s', async (error, status, code) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await call(
      buildApp(() => {
        throw error;
      }),
    );

    expect(response.status).toBe(status);
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    const body = ApiErrorResponseSchema.parse(await response.json());
    expect(body.error.code).toBe(code);
    expect(body.error.message).toBe(error.message);
    expect(body.error.requestId).toBe(response.headers.get('X-Request-Id'));
    expect(error).toBeInstanceOf(AppError);
  });

  it('propaga details de AppError', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const response = await call(
      buildApp(() => {
        throw new ConflictError('La factura fue modificada por otro usuario.', { details: { currentVersion: 4 } });
      }),
    );
    const body = ApiErrorResponseSchema.parse(await response.json());
    expect(response.status).toBe(409);
    expect(body.error.details).toEqual({ currentVersion: 4 });
  });

  it('ZodError → 400 VALIDATION_ERROR con issues', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const response = await call(
      buildApp(() => {
        z.object({ email: z.string().email() }).parse({ email: 'no-es-un-email' });
        throw new Error('inalcanzable');
      }),
    );
    expect(response.status).toBe(400);
    const body = ApiErrorResponseSchema.parse(await response.json());
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details).toMatchObject({ issues: [{ path: 'email' }] });
  });

  it('HTTPException de Hono se mapea por código HTTP', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const response = await call(
      buildApp(() => {
        throw new HTTPException(403, { message: 'Prohibido por middleware.' });
      }),
    );
    expect(response.status).toBe(403);
    expect(ApiErrorResponseSchema.parse(await response.json()).error.code).toBe('FORBIDDEN');
  });

  it('error inesperado → 500 INTERNAL_ERROR sin filtrar mensaje interno ni stack trace', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await call(
      buildApp(() => {
        throw new Error('secreto interno: password=hunter2');
      }),
    );

    expect(response.status).toBe(500);
    const raw = await response.text();
    expect(raw).not.toContain('hunter2');
    expect(raw).not.toMatch(/\n\s+at\s|stack/i);
    const body = ApiErrorResponseSchema.parse(JSON.parse(raw));
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(body.error.message).toBe('Se ha producido un error interno. Inténtelo de nuevo más tarde.');
    // El detalle sí queda en el log estructurado del servidor.
    expect(errorSpy.mock.calls.some(([line]) => typeof line === 'string' && line.includes('http.unhandled_error'))).toBe(true);
  });

  it('notFoundHandler responde 404 JSON para rutas no registradas', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const response = await call(
      buildApp(() => {
        throw new Error('no se usa');
      }),
      '/no-registrada',
    );
    expect(response.status).toBe(404);
    const body = ApiErrorResponseSchema.parse(await response.json());
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.message).toBe('El endpoint solicitado no existe.');
  });
});
