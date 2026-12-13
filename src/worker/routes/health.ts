import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { APP_VERSION, SERVICE_NAME } from '../../shared/constants';
import { nowUtcIso } from '../../shared/datetime';
import type { ComponentCheck, HealthResponse } from '../../shared/schemas/health';
import { createDb } from '../../infrastructure/db/client';
import { systemMeta } from '../../infrastructure/db/schema';
import { logJson } from '../middleware/structuredLogger';
import type { AppEnv } from '../types';

function elapsedSince(startedAt: number): number {
  return Math.max(0, Math.round(Date.now() - startedAt));
}

/**
 * Verifica D1 con una consulta real a `system_meta`.
 * La ausencia de seed (`schema_version` inexistente) NO es un error: devuelve `schemaVersion: null`.
 */
async function checkD1(d1: D1Database, requestId: string): Promise<ComponentCheck> {
  const startedAt = Date.now();
  try {
    const row = await createDb(d1)
      .select({ value: systemMeta.value })
      .from(systemMeta)
      .where(eq(systemMeta.key, 'schema_version'))
      .get();
    return { status: 'ok', latencyMs: elapsedSince(startedAt), schemaVersion: row?.value ?? null };
  } catch (error) {
    logJson({
      level: 'error',
      event: 'health.d1_failed',
      requestId,
      message: error instanceof Error ? error.message : String(error),
    });
    return {
      status: 'error',
      latencyMs: elapsedSince(startedAt),
      schemaVersion: null,
      error: 'No se pudo consultar la base de datos D1.',
    };
  }
}

/** Verifica R2 con una operación de solo lectura de bajo coste (`list({ limit: 1 })`). */
async function checkR2(storage: R2Bucket, requestId: string): Promise<ComponentCheck> {
  const startedAt = Date.now();
  try {
    await storage.list({ limit: 1 });
    return { status: 'ok', latencyMs: elapsedSince(startedAt) };
  } catch (error) {
    logJson({
      level: 'error',
      event: 'health.r2_failed',
      requestId,
      message: error instanceof Error ? error.message : String(error),
    });
    return {
      status: 'error',
      latencyMs: elapsedSince(startedAt),
      error: 'No se pudo acceder al almacenamiento R2.',
    };
  }
}

export const healthRoutes = new Hono<AppEnv>();

/** `GET /api/v1/health` — 200 si D1 y R2 responden; 503 (`degraded`) si alguno falla. */
healthRoutes.get('/', async (c) => {
  const requestId = c.get('requestId');
  const [d1, r2] = await Promise.all([checkD1(c.env.DB, requestId), checkR2(c.env.STORAGE, requestId)]);
  const healthy = d1.status === 'ok' && r2.status === 'ok';

  const body: HealthResponse = {
    status: healthy ? 'ok' : 'degraded',
    service: SERVICE_NAME,
    version: APP_VERSION,
    timestamp: nowUtcIso(),
    checks: { d1, r2 },
  };
  return c.json(body, healthy ? 200 : 503);
});
