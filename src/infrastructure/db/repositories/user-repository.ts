import { and, asc, count, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { ITargetRoleResolver } from '../../../application/security/authorization-proxy';
import type {
  InsertUserResult,
  IUserRepository,
  NewUserRecord,
  UserListFilter,
  UserRecord,
} from '../../../application/security/ports';
import type { ICredentialStore, StoredCredential } from '../../../domain/security/auth-provider';
import type { RolNombre } from '../../../domain/security/roles';
import type { AppDatabase } from '../client';
import { sesiones, usuarios } from '../schema';

/** Escapa los comodines de `LIKE` para buscar el texto literal introducido por el usuario. */
export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (/UNIQUE constraint failed/i.test(current.message)) return true;
    current = current.cause;
  }
  return false;
}

/**
 * Repositorio D1 de `usuarios` (consultas Drizzle parametrizadas). Las actualizaciones de ficha
 * aplican concurrencia optimista `WHERE id = ? AND version = ?` e incrementan `version`.
 */
export class UserRepository implements IUserRepository, ICredentialStore, ITargetRoleResolver {
  constructor(private readonly db: AppDatabase) {}

  async findById(id: string): Promise<UserRecord | null> {
    return (await this.db.select().from(usuarios).where(eq(usuarios.id, id)).get()) ?? null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    return (await this.db.select().from(usuarios).where(eq(usuarios.email, normalized)).get()) ?? null;
  }

  async findCredentialByEmail(email: string): Promise<StoredCredential | null> {
    const row = await this.db
      .select({ usuarioId: usuarios.id, secretHash: usuarios.passwordHash })
      .from(usuarios)
      .where(eq(usuarios.email, email.trim().toLowerCase()))
      .get();
    return row ?? null;
  }

  async findRolById(id: string): Promise<RolNombre | null> {
    const row = await this.db.select({ rol: usuarios.rol }).from(usuarios).where(eq(usuarios.id, id)).get();
    return row?.rol ?? null;
  }

  async list(filter: UserListFilter): Promise<{ items: UserRecord[]; total: number }> {
    const conditions: SQL[] = [];
    if (filter.search !== undefined && filter.search.length > 0) {
      const pattern = `%${escapeLikePattern(filter.search.toLowerCase())}%`;
      const searchCondition = or(
        sql`lower(${usuarios.nombre}) LIKE ${pattern} ESCAPE '\\'`,
        sql`${usuarios.email} LIKE ${pattern} ESCAPE '\\'`,
      );
      if (searchCondition) conditions.push(searchCondition);
    }
    if (filter.rol !== undefined) conditions.push(eq(usuarios.rol, filter.rol));
    if (filter.estadoCuenta !== undefined) conditions.push(eq(usuarios.estadoCuenta, filter.estadoCuenta));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [items, totals] = await this.db.batch([
      this.db
        .select()
        .from(usuarios)
        .where(where)
        .orderBy(asc(usuarios.nombre), asc(usuarios.id))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db.select({ total: count() }).from(usuarios).where(where),
    ]);
    return { items, total: totals[0]?.total ?? 0 };
  }

  async insert(user: NewUserRecord): Promise<InsertUserResult> {
    try {
      const created = await this.db
        .insert(usuarios)
        .values({
          id: user.id,
          nombre: user.nombre,
          email: user.email.trim().toLowerCase(),
          passwordHash: user.passwordHash,
          rol: user.rol,
          estadoCuenta: 'ACTIVA',
          failedLoginAttempts: 0,
          version: 1,
          createdAt: user.createdAt,
          updatedAt: user.createdAt,
        })
        .returning()
        .get();
      return { ok: true, user: created };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_EMAIL' };
      throw error;
    }
  }

  async countActiveByRol(rol: RolNombre): Promise<number> {
    const row = await this.db
      .select({ total: count() })
      .from(usuarios)
      .where(and(eq(usuarios.rol, rol), eq(usuarios.estadoCuenta, 'ACTIVA')))
      .get();
    return row?.total ?? 0;
  }

  async updateProfile(
    id: string,
    expectedVersion: number,
    changes: { nombre?: string | undefined; rol?: RolNombre | undefined },
    now: string,
  ): Promise<UserRecord | null> {
    const updated = await this.db
      .update(usuarios)
      .set({
        ...(changes.nombre === undefined ? {} : { nombre: changes.nombre }),
        ...(changes.rol === undefined ? {} : { rol: changes.rol }),
        version: sql`${usuarios.version} + 1`,
        updatedAt: now,
      })
      .where(and(eq(usuarios.id, id), eq(usuarios.version, expectedVersion)))
      .returning()
      .get();
    return updated ?? null;
  }

  /**
   * Desactivación atómica (una transacción D1 `batch`): la cuenta pasa a `DESACTIVADA` y, en la misma
   * transacción, se revocan sus sesiones activas solo si el `UPDATE` condicionado por versión tuvo efecto.
   */
  async deactivate(
    id: string,
    expectedVersion: number,
    now: string,
  ): Promise<{ user: UserRecord; revokedSessions: number } | null> {
    const [updatedRows, revokedRows] = await this.db.batch([
      this.db
        .update(usuarios)
        .set({ estadoCuenta: 'DESACTIVADA', fechaBaja: now, version: sql`${usuarios.version} + 1`, updatedAt: now })
        .where(and(eq(usuarios.id, id), eq(usuarios.version, expectedVersion)))
        .returning(),
      this.db
        .update(sesiones)
        .set({ activa: 0, fechaCierre: now, motivoCierre: 'ACCOUNT_DEACTIVATED' })
        .where(
          and(
            eq(sesiones.usuarioId, id),
            eq(sesiones.activa, 1),
            inArray(
              sesiones.usuarioId,
              this.db
                .select({ id: usuarios.id })
                .from(usuarios)
                .where(and(eq(usuarios.id, id), eq(usuarios.estadoCuenta, 'DESACTIVADA'), eq(usuarios.fechaBaja, now))),
            ),
          ),
        )
        .returning({ id: sesiones.id }),
    ]);
    const user = updatedRows[0];
    if (!user) return null;
    return { user, revokedSessions: revokedRows.length };
  }

  async reactivate(id: string, expectedVersion: number, now: string): Promise<UserRecord | null> {
    const updated = await this.db
      .update(usuarios)
      .set({
        estadoCuenta: 'ACTIVA',
        fechaBaja: null,
        lockedUntil: null,
        failedLoginAttempts: 0,
        version: sql`${usuarios.version} + 1`,
        updatedAt: now,
      })
      .where(and(eq(usuarios.id, id), eq(usuarios.version, expectedVersion)))
      .returning()
      .get();
    return updated ?? null;
  }

  async incrementFailedLogins(id: string): Promise<number> {
    const row = await this.db
      .update(usuarios)
      .set({ failedLoginAttempts: sql`${usuarios.failedLoginAttempts} + 1` })
      .where(eq(usuarios.id, id))
      .returning({ failedLoginAttempts: usuarios.failedLoginAttempts })
      .get();
    return row?.failedLoginAttempts ?? 0;
  }

  async setLockedUntil(id: string, lockedUntil: string | null): Promise<void> {
    await this.db.update(usuarios).set({ lockedUntil }).where(eq(usuarios.id, id)).run();
  }

  async resetLoginFailures(id: string): Promise<void> {
    await this.db.update(usuarios).set({ failedLoginAttempts: 0, lockedUntil: null }).where(eq(usuarios.id, id)).run();
  }

  async replacePasswordAndRevokeSessions(id: string, passwordHash: string, now: string): Promise<number> {
    const [, revoked] = await this.db.batch([
      this.db
        .update(usuarios)
        .set({
          passwordHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
          version: sql`${usuarios.version} + 1`,
          updatedAt: now,
        })
        .where(eq(usuarios.id, id))
        .returning({ id: usuarios.id }),
      this.db
        .update(sesiones)
        .set({ activa: 0, fechaCierre: now, motivoCierre: 'PASSWORD_RESET' })
        .where(and(eq(sesiones.usuarioId, id), eq(sesiones.activa, 1)))
        .returning({ id: sesiones.id }),
    ]);
    return revoked.length;
  }
}
