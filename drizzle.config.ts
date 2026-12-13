import { defineConfig } from 'drizzle-kit';

// Drizzle Kit genera migraciones SQL en `migrations/` (formato compatible con
// `wrangler d1 migrations apply`) a partir del esquema tipado de la infraestructura.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/infrastructure/db/schema',
  out: './migrations',
});
