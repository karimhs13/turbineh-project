import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AccessScopeFilter } from '../../../application/clients/ports';
import type { AppDatabase } from '../client';

/**
 * Condición SQL de alcance de cartera (NFR-45): el cliente `clientIdColumn` es visible para
 * `scope.userId` si es su titular o si existe una delegación **directa** activa y vigente en
 * `effectiveDate` del titular actual hacia él (de cartera completa o de ese cliente). Nunca transitiva.
 * Todos los valores van parametrizados.
 */
export function clientScopeCondition(scope: AccessScopeFilter, clientIdColumn: SQLWrapper): SQL | undefined {
  if (scope.mode === 'ALL') return undefined;
  const { userId, effectiveDate } = scope;
  return sql`EXISTS (
    SELECT 1 FROM asignaciones_clientes sa
    WHERE sa.cliente_id = ${clientIdColumn}
      AND (
        sa.usuario_id = ${userId}
        OR EXISTS (
          SELECT 1 FROM delegaciones_temporales sd
          WHERE sd.activa = 1
            AND sd.receptor_usuario_id = ${userId}
            AND sd.cedente_usuario_id = sa.usuario_id
            AND (sd.cliente_id IS NULL OR sd.cliente_id = ${clientIdColumn})
            AND sd.fecha_inicio <= ${effectiveDate}
            AND sd.fecha_fin >= ${effectiveDate}
        )
      )
  )`;
}

/** Escapa los comodines de `LIKE` para buscar el texto literal introducido por el usuario. */
export function likePattern(term: string): string {
  return `%${term.toLowerCase().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (/UNIQUE constraint failed/i.test(current.message)) return true;
    current = current.cause;
  }
  return false;
}

export type SqliteBatch = [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]];

export const toBool = (value: number | null | undefined): boolean => value === 1;
export const toInt = (value: boolean): number => (value ? 1 : 0);

/**
 * Convierte una sentencia Drizzle (`sql\`…\`` o query builder) en un `D1PreparedStatement` parametrizado.
 * Necesario para lotes atómicos con SQL crudo: el `batch()` de Drizzle sobre D1 no admite `SQLiteRaw`
 * con parámetros y mapea los resultados por nombre de columna.
 */
export function toD1Statement(db: AppDatabase, query: SQL | { toSQL(): { sql: string; params: unknown[] } }): D1PreparedStatement {
  const built = 'toSQL' in query ? query.toSQL() : db.all(query).getQuery();
  return db.$client.prepare(built.sql).bind(...built.params);
}
