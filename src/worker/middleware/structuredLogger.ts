import { createMiddleware } from 'hono/factory';
import { nowUtcIso } from '../../shared/datetime';
import type { AppEnv } from '../types';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  level: LogLevel;
  event: string;
  message?: string;
  [field: string]: unknown;
}

/**
 * Escribe una línea de log JSON estructurado (una por evento) para Workers Observability.
 * Nunca debe recibir secretos ni datos personales.
 */
export function logJson(entry: LogEntry): void {
  const line = JSON.stringify({ timestamp: nowUtcIso(), ...entry });
  if (entry.level === 'error') {
    console.error(line);
  } else if (entry.level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';

/**
 * Middleware de correlación y logging:
 * 1. Genera un `requestId` (UUID v4) y lo guarda en el contexto.
 * 2. Lo expone en la cabecera `X-Request-Id` de toda respuesta.
 * 3. Normaliza `Content-Type` JSON a `application/json; charset=utf-8`.
 * 4. Emite un log JSON por petición (método, ruta, status, duración, requestId).
 */
export const structuredLogger = createMiddleware<AppEnv>(async (c, next) => {
  const requestId = crypto.randomUUID();
  const startedAt = Date.now();
  c.set('requestId', requestId);

  await next();

  const headers = new Headers(c.res.headers);
  headers.set('X-Request-Id', requestId);
  const contentType = headers.get('Content-Type');
  if (contentType !== null && contentType.startsWith('application/json')) {
    headers.set('Content-Type', JSON_CONTENT_TYPE);
  }
  c.res = new Response(c.res.body, { status: c.res.status, statusText: c.res.statusText, headers });

  const status = c.res.status;
  logJson({
    level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
    event: 'http.request',
    requestId,
    method: c.req.method,
    path: c.req.path,
    status,
    durationMs: Math.max(0, Date.now() - startedAt),
  });
});
