import type { D1Migration } from 'cloudflare:test';

// Bindings adicionales inyectados solo por vitest.workers.config.ts.
declare global {
  namespace Cloudflare {
    interface Env {
      TEST_MIGRATIONS: D1Migration[];
      TEST_SEED_SQL: string;
    }
  }
}
