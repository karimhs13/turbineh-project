import { defineConfig } from 'vitest/config';

// Suite unitaria pura (Node): utilidades compartidas y reglas de dominio sin I/O.
export default defineConfig({
  test: {
    name: 'unit',
    include: ['tests/shared/**/*.test.ts', 'tests/domain/**/*.test.ts'],
    environment: 'node',
  },
});
