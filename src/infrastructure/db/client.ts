import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';

/** Crea el cliente Drizzle tipado sobre el binding D1 (consultas siempre parametrizadas). */
export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type AppDatabase = ReturnType<typeof createDb>;
