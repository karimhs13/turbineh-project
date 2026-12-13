import type { MiddlewareHandler } from 'hono';
import { assertExternalApiEnabled } from '../../application/facades/gobierno-facade';
import { createDb } from '../../infrastructure/db/client';
import { GovernanceRepository } from '../../infrastructure/db/repositories/governance-repository';
import { sha256Hex, timingSafeEqualHex } from '../../infrastructure/security/crypto';
import { nowUtcIso } from '../../shared/datetime';
import { ForbiddenError, UnauthorizedError } from '../../shared/errors';
import type { ApiScope } from '../../shared/schemas/governance';
import type { AppEnv } from '../types';

/**
 * Middleware `externalApiAuth` (`FR-55`, `FR-90`, `NFR-12`, `SLICE-12`):
 * - Verifica que `parametrosGlobales.apiExternaHabilitada === true` (`503` si está deshabilitada).
 * - Extrae la clave de `Authorization: Bearer <key>` o `X-API-Key: <key>`.
 * - Calcula SHA-256, busca en `api_clients` activos y compara en tiempo constante (`timingSafeEqualHex`).
 * - Valida `requiredScope` si se especifica (`403` si la clave no tiene ese scope).
 * - Actualiza `ultimo_uso_en` y coloca `apiClient` en el contexto Hono.
 */

export function extractExternalApiKey(headerAuth: string | undefined, headerApiKey: string | undefined): string | null {
  if (headerAuth) {
    const match = /^Bearer\s+(.+)$/i.exec(headerAuth.trim());
    if (match?.[1]) return match[1].trim();
  }
  if (headerApiKey && headerApiKey.trim().length > 0) {
    return headerApiKey.trim();
  }
  return null;
}

export function externalApiAuth(requiredScope?: ApiScope): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const db = createDb(c.env.DB);
    const repo = new GovernanceRepository(db);

    await assertExternalApiEnabled(repo);

    const rawKey = extractExternalApiKey(c.req.header('Authorization'), c.req.header('X-API-Key'));
    if (rawKey === null || rawKey.length < 16) {
      throw new UnauthorizedError('Se requiere una clave de API externa válida (Authorization: Bearer o X-API-Key).');
    }

    const candidateHash = await sha256Hex(rawKey);
    const client = await repo.findActiveApiClientByKeyHash(candidateHash);
    if (client === null || !timingSafeEqualHex(candidateHash, client.keyHash)) {
      throw new UnauthorizedError('La clave de API externa es inválida o ha sido revocada.');
    }

    if (requiredScope !== undefined && !client.scopes.includes(requiredScope)) {
      throw new ForbiddenError(`La clave de API externa no dispone del scope requerido (${requiredScope}).`, {
        details: { requiredScope, grantedScopes: client.scopes },
      });
    }

    await repo.touchApiClientLastUsed(client.id, nowUtcIso());
    c.set('apiClient', client);
    await next();
  };
}
