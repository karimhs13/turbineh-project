import { env } from 'cloudflare:workers';

/** Ejecuta el `seeds/seed.sql` real sentencia a sentencia (ignorando comentarios). */
export async function runSeed(): Promise<void> {
  const statements = env.TEST_SEED_SQL.split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
  await env.DB.batch(statements.map((statement) => env.DB.prepare(statement)));
}

/** Vacía la tabla técnica para simular «migración aplicada pero seed no cargado». */
export async function clearSystemMeta(): Promise<void> {
  await env.DB.prepare('DELETE FROM system_meta').run();
}

function bindIfFunction(target: object, prop: string | symbol): unknown {
  const value: unknown = Reflect.get(target, prop, target);
  return typeof value === 'function' ? value.bind(target) : value;
}

/** Envuelve el D1 real para que toda consulta sea rechazada (simula caída de la base de datos). */
export function createFailingD1(real: D1Database): D1Database {
  const reject = (): Promise<never> => Promise.reject(new Error('D1_ERROR: simulated outage (internal detail)'));

  const failingStatement = (statement: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, prop) {
        if (prop === 'bind') {
          return (...values: unknown[]) => failingStatement(target.bind(...values));
        }
        if (prop === 'first' || prop === 'all' || prop === 'raw' || prop === 'run') {
          return reject;
        }
        return bindIfFunction(target, prop);
      },
    });

  return new Proxy(real, {
    get(target, prop) {
      if (prop === 'prepare') {
        return (query: string) => failingStatement(target.prepare(query));
      }
      if (prop === 'batch' || prop === 'exec') {
        return reject;
      }
      return bindIfFunction(target, prop);
    },
  });
}

/** Envuelve el R2 real para que `list()` sea rechazado (simula caída del almacenamiento). */
export function createFailingR2(real: R2Bucket): R2Bucket {
  return new Proxy(real, {
    get(target, prop) {
      if (prop === 'list') {
        return (): Promise<never> => Promise.reject(new Error('R2_ERROR: simulated outage (internal detail)'));
      }
      return bindIfFunction(target, prop);
    },
  });
}

/** Extrae las líneas JSON registradas en un spy de `console.*`. */
export function parseJsonLogs(calls: unknown[][]): Record<string, unknown>[] {
  const entries: Record<string, unknown>[] = [];
  for (const args of calls) {
    const [first] = args;
    if (typeof first !== 'string') continue;
    try {
      const parsed: unknown = JSON.parse(first);
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        entries.push(parsed as Record<string, unknown>);
      }
    } catch {
      // Línea no JSON: se ignora.
    }
  }
  return entries;
}
