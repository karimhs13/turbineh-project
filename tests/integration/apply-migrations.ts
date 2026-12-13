import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

// Aplica las migraciones reales de `migrations/` sobre el D1 de Miniflare antes de cada fichero de tests.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
