import { createExecutionContext, createScheduledController, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/worker/app';
import worker from '../../src/worker/index';
import { ApiErrorResponseSchema } from '../../src/shared/schemas/common';
import { HealthResponseSchema } from '../../src/shared/schemas/health';
import { clearSystemMeta, createFailingD1, createFailingR2, parseJsonLogs, runSeed } from './helpers';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function callApp(path: string, bindings: Env = env): Promise<Response> {
  const ctx = createExecutionContext();
  const response = await app.fetch(new Request(`http://localhost${path}`), bindings, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

function expectNoInternalLeak(rawBody: string): void {
  expect(rawBody).not.toMatch(/simulated outage|internal detail|D1_ERROR|R2_ERROR/);
  expect(rawBody).not.toMatch(/\n\s+at\s|stack/i);
}

beforeEach(async () => {
  await clearSystemMeta();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GET /api/v1/health', () => {
  it('200 con migración aplicada y seed cargado (a través del entrypoint del Worker)', async () => {
    await runSeed();
    const ctx = createExecutionContext();
    const response = await worker.fetch(new Request('http://localhost/api/v1/health'), env, ctx);
    await waitOnExecutionContext(ctx);

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    const requestId = response.headers.get('X-Request-Id');
    expect(requestId).toMatch(UUID_PATTERN);

    const body = HealthResponseSchema.parse(await response.json());
    expect(body.status).toBe('ok');
    expect(body.service).toBe('invoiceh');
    expect(body.version).toBe('0.1.0');
    expect(body.checks.d1.status).toBe('ok');
    expect(body.checks.d1.schemaVersion).toBe('0013');
    expect(body.checks.r2.status).toBe('ok');
    expect(body.checks.d1.error).toBeUndefined();
    expect(body.checks.r2.error).toBeUndefined();
    expect(body.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('el seed es idempotente: ejecutarlo dos veces deja exactamente los mismos 3 registros', async () => {
    await runSeed();
    await runSeed();
    const { results } = await env.DB.prepare('SELECT key, value, updated_at FROM system_meta ORDER BY key').all<{
      key: string;
      value: string;
      updated_at: string;
    }>();
    expect(results).toEqual([
      { key: 'environment', value: 'local-demo-synthetic', updated_at: '2026-12-10T00:00:00.000Z' },
      { key: 'issuer_code', value: 'TURBINEH', updated_at: '2026-12-10T00:00:00.000Z' },
      { key: 'schema_version', value: '0013', updated_at: '2026-12-11T00:00:00.000Z' },
    ]);
  });

  it('200 con migración aplicada pero sin seed: schemaVersion null sin marcar error', async () => {
    const response = await callApp('/api/v1/health');

    expect(response.status).toBe(200);
    const body = HealthResponseSchema.parse(await response.json());
    expect(body.status).toBe('ok');
    expect(body.checks.d1.status).toBe('ok');
    expect(body.checks.d1.schemaVersion).toBeNull();
    expect(body.checks.r2.status).toBe('ok');
  });

  it('503 degradado cuando D1 rechaza las consultas (R2 sigue ok, sin filtrar detalles internos)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await runSeed();
    const response = await callApp('/api/v1/health', { ...env, DB: createFailingD1(env.DB) });

    expect(response.status).toBe(503);
    expect(response.headers.get('X-Request-Id')).toMatch(UUID_PATTERN);
    const raw = await response.text();
    expectNoInternalLeak(raw);

    const body = HealthResponseSchema.parse(JSON.parse(raw));
    expect(body.status).toBe('degraded');
    expect(body.checks.d1.status).toBe('error');
    expect(body.checks.d1.error).toBe('No se pudo consultar la base de datos D1.');
    expect(body.checks.r2.status).toBe('ok');
  });

  it('503 degradado cuando R2 rechaza list() (D1 sigue ok, sin filtrar detalles internos)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await runSeed();
    const response = await callApp('/api/v1/health', { ...env, STORAGE: createFailingR2(env.STORAGE) });

    expect(response.status).toBe(503);
    const raw = await response.text();
    expectNoInternalLeak(raw);

    const body = HealthResponseSchema.parse(JSON.parse(raw));
    expect(body.status).toBe('degraded');
    expect(body.checks.d1.status).toBe('ok');
    expect(body.checks.d1.schemaVersion).toBe('0013');
    expect(body.checks.r2.status).toBe('error');
    expect(body.checks.r2.error).toBe('No se pudo acceder al almacenamiento R2.');
  });

  it('503 con ambos componentes caídos', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await callApp('/api/v1/health', {
      ...env,
      DB: createFailingD1(env.DB),
      STORAGE: createFailingR2(env.STORAGE),
    });

    expect(response.status).toBe(503);
    const body = HealthResponseSchema.parse(await response.json());
    expect(body.status).toBe('degraded');
    expect(body.checks.d1.status).toBe('error');
    expect(body.checks.r2.status).toBe('error');
  });

  it('registra un log JSON estructurado por petición correlacionado con X-Request-Id', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const response = await callApp('/api/v1/health');
    const requestId = response.headers.get('X-Request-Id');

    const entry = parseJsonLogs(logSpy.mock.calls).find((log) => log.event === 'http.request');
    expect(entry).toBeDefined();
    expect(entry).toMatchObject({
      level: 'info',
      event: 'http.request',
      requestId,
      method: 'GET',
      path: '/api/v1/health',
      status: 200,
    });
    expect(typeof entry?.durationMs).toBe('number');
    expect(entry?.durationMs).toBeGreaterThanOrEqual(0);
    expect(typeof entry?.timestamp).toBe('string');
  });

  it('cada petición recibe un X-Request-Id distinto', async () => {
    const [a, b] = await Promise.all([callApp('/api/v1/health'), callApp('/api/v1/health')]);
    expect(a.headers.get('X-Request-Id')).not.toBe(b.headers.get('X-Request-Id'));
  });
});

describe('Rutas inexistentes bajo /api/*', () => {
  it.each(['/api/v1/does-not-exist', '/api/v2/health', '/api/'])('GET %s → 404 JSON tipado', async (path) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const response = await callApp(path);

    expect(response.status).toBe(404);
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    const body = ApiErrorResponseSchema.parse(await response.json());
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.message).toBe('El endpoint solicitado no existe.');
    expect(body.error.requestId).toBe(response.headers.get('X-Request-Id'));
  });

  it('POST a una ruta API inexistente también devuelve 404 JSON', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ctx = createExecutionContext();
    const response = await app.fetch(new Request('http://localhost/api/v1/nope', { method: 'POST' }), env, ctx);
    await waitOnExecutionContext(ctx);
    expect(response.status).toBe(404);
    expect(ApiErrorResponseSchema.parse(await response.json()).error.code).toBe('NOT_FOUND');
  });
});

describe('Handler scheduled() del Worker', () => {
  it('resuelve sin lanzar y escribe un log JSON estructurado del cron', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const controller = createScheduledController({
      cron: '0 2 * * *',
      scheduledTime: new Date('2026-12-11T02:00:00.000Z'),
    });
    const ctx = createExecutionContext();

    await expect(worker.scheduled(controller, env, ctx)).resolves.toBeUndefined();
    await waitOnExecutionContext(ctx);

    const entry = parseJsonLogs(logSpy.mock.calls).find((log) => log.event === 'cron.triggered');
    expect(entry).toMatchObject({
      level: 'info',
      event: 'cron.triggered',
      cron: '0 2 * * *',
      scheduledTime: '2026-12-11T02:00:00.000Z',
    });
    expect(typeof entry?.message).toBe('string');
  });
});
