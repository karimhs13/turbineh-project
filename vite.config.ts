import { cloudflare } from '@cloudflare/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Un único `npm run dev` levanta la SPA React (HMR) y el Worker Hono en el runtime real
// de Cloudflare (workerd) con D1 y R2 locales.
//
// `persistState` apunta a `.wrangler/state`, el mismo directorio que usan
// `npm run db:migrate:local` y `npm run db:seed:local` (Wrangler CLI); sin esto el plugin v2
// usaría `.cloudflare/state` y el servidor de desarrollo no vería las migraciones ni el seed.
export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare({ persistState: { path: '.wrangler/state' } })],
});
