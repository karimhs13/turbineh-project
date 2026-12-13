import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Suite de integración ejecutada dentro del runtime de Workers (workerd/Miniflare)
// con los bindings reales D1 (`DB`) y R2 (`STORAGE`) definidos en wrangler.jsonc.
export default defineConfig(async () => {
  const migrations = await readD1Migrations(fileURLToPath(new URL('./migrations', import.meta.url)));
  // El seed real se inyecta como texto para verificar su contrato e idempotencia en los tests.
  const seedSql = await readFile(new URL('./seeds/seed.sql', import.meta.url), 'utf8');

  return {
    plugins: [
      cloudflareTest({
        main: './src/worker/index.ts',
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          // Migraciones y seed se exponen como bindings exclusivos del entorno de test.
          bindings: { TEST_MIGRATIONS: migrations, TEST_SEED_SQL: seedSql },
        },
      }),
    ],
    test: {
      name: 'integration',
      include: ['tests/integration/**/*.test.ts'],
      setupFiles: ['./tests/integration/apply-migrations.ts'],
    },
  };
});
