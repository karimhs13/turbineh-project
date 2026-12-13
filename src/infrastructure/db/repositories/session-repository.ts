import { and, desc, eq, isNull } from 'drizzle-orm';
import type {
  ILoginRateLimitRepository,
  IOutboxRepository,
  IPasswordResetRepository,
  ISessionRepository,
  MotivoCierreSesion,
  OutboxEmail,
  PasswordResetRecord,
  RateLimitRecord,
  SessionRecord,
} from '../../../application/security/ports';
import type { AppDatabase } from '../client';
import { loginRateLimits, passwordResetTokens, sesiones, simulatedOutbox, systemMeta } from '../schema';

/** Sesiones con token opaco: en D1 solo se guarda `token_hash` (SHA-256). */
export class SessionRepository implements ISessionRepository {
  constructor(private readonly db: AppDatabase) {}

  async create(session: Omit<SessionRecord, 'activa' | 'fechaCierre' | 'motivoCierre'>): Promise<SessionRecord> {
    return this.db
      .insert(sesiones)
      .values({ ...session, activa: 1 })
      .returning()
      .get();
  }

  async findByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    return (await this.db.select().from(sesiones).where(eq(sesiones.tokenHash, tokenHash)).get()) ?? null;
  }

  async touch(id: string, now: string): Promise<void> {
    await this.db
      .update(sesiones)
      .set({ ultimaActividad: now })
      .where(and(eq(sesiones.id, id), eq(sesiones.activa, 1)))
      .run();
  }

  async close(id: string, motivo: MotivoCierreSesion, now: string): Promise<boolean> {
    const closed = await this.db
      .update(sesiones)
      .set({ activa: 0, fechaCierre: now, motivoCierre: motivo })
      .where(and(eq(sesiones.id, id), eq(sesiones.activa, 1)))
      .returning({ id: sesiones.id })
      .all();
    return closed.length > 0;
  }
}

/** Contadores de intentos fallidos por ámbito (`ip:<ip>`). */
export class LoginRateLimitRepository implements ILoginRateLimitRepository {
  constructor(private readonly db: AppDatabase) {}

  async find(scopeKey: string): Promise<RateLimitRecord | null> {
    return (await this.db.select().from(loginRateLimits).where(eq(loginRateLimits.scopeKey, scopeKey)).get()) ?? null;
  }

  async save(record: RateLimitRecord): Promise<void> {
    await this.db
      .insert(loginRateLimits)
      .values(record)
      .onConflictDoUpdate({
        target: loginRateLimits.scopeKey,
        set: {
          failedCount: record.failedCount,
          firstFailedAt: record.firstFailedAt,
          lastFailedAt: record.lastFailedAt,
          lockedUntil: record.lockedUntil,
        },
      })
      .run();
  }
}

/** Tokens de recuperación de un solo uso (solo se guarda su hash). */
export class PasswordResetRepository implements IPasswordResetRepository {
  constructor(private readonly db: AppDatabase) {}

  async create(record: Omit<PasswordResetRecord, 'usedAt'>): Promise<void> {
    await this.db.insert(passwordResetTokens).values(record).run();
  }

  async findByTokenHash(tokenHash: string): Promise<PasswordResetRecord | null> {
    return (
      (await this.db.select().from(passwordResetTokens).where(eq(passwordResetTokens.tokenHash, tokenHash)).get()) ?? null
    );
  }

  async markUsed(id: string, now: string): Promise<boolean> {
    const rows = await this.db
      .update(passwordResetTokens)
      .set({ usedAt: now })
      .where(and(eq(passwordResetTokens.id, id), isNull(passwordResetTokens.usedAt)))
      .returning({ id: passwordResetTokens.id })
      .all();
    return rows.length === 1;
  }
}

function parseMetadata(value: string | null): Record<string, unknown> | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Bandeja de salida simulada: sustituye al envío real de correo (sin SMTP ni proveedores de pago). */
export class OutboxRepository implements IOutboxRepository {
  constructor(private readonly db: AppDatabase) {}

  async enqueueEmail(email: OutboxEmail): Promise<void> {
    await this.db
      .insert(simulatedOutbox)
      .values({
        id: email.id,
        canal: 'EMAIL',
        destinatario: email.destinatario,
        asunto: email.asunto,
        cuerpo: email.cuerpo,
        metadataJson: email.metadata === null ? null : JSON.stringify(email.metadata),
        createdAt: email.createdAt,
      })
      .run();
  }

  async listRecent(limit: number): Promise<OutboxEmail[]> {
    const rows = await this.db
      .select()
      .from(simulatedOutbox)
      .orderBy(desc(simulatedOutbox.createdAt), desc(simulatedOutbox.id))
      .limit(limit)
      .all();
    return rows.map((row) => ({
      id: row.id,
      destinatario: row.destinatario,
      asunto: row.asunto,
      cuerpo: row.cuerpo,
      metadata: parseMetadata(row.metadataJson),
      createdAt: row.createdAt,
    }));
  }
}

/** Lectura de `system_meta` (p. ej. `environment` para habilitar la bandeja demo). */
export async function readSystemMeta(db: AppDatabase, key: string): Promise<string | null> {
  const row = await db.select({ value: systemMeta.value }).from(systemMeta).where(eq(systemMeta.key, key)).get();
  return row?.value ?? null;
}
