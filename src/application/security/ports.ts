import type { RolNombre } from '../../domain/security/roles';
import type { EstadoCuentaNombre } from '../../domain/security/auth-provider';

/**
 * Puertos (interfaces) que la capa de aplicación necesita de la infraestructura.
 * Las implementaciones D1/Drizzle viven en `src/infrastructure/db/repositories/`.
 */

export type MotivoCierreSesion =
  | 'LOGOUT'
  | 'INACTIVITY_TIMEOUT'
  | 'ABSOLUTE_EXPIRY'
  | 'ACCOUNT_DEACTIVATED'
  | 'PASSWORD_RESET'
  | 'REVOKED_BY_ADMIN';

export interface UserRecord {
  id: string;
  nombre: string;
  email: string;
  passwordHash: string;
  rol: RolNombre;
  estadoCuenta: EstadoCuentaNombre;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  fechaBaja: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface NewUserRecord {
  id: string;
  nombre: string;
  email: string;
  passwordHash: string;
  rol: RolNombre;
  createdAt: string;
}

export interface UserListFilter {
  page: number;
  pageSize: number;
  search?: string | undefined;
  rol?: RolNombre | undefined;
  estadoCuenta?: EstadoCuentaNombre | undefined;
}

export type InsertUserResult = { ok: true; user: UserRecord } | { ok: false; reason: 'DUPLICATE_EMAIL' };

export interface IUserRepository {
  findById(id: string): Promise<UserRecord | null>;
  findByEmail(email: string): Promise<UserRecord | null>;
  list(filter: UserListFilter): Promise<{ items: UserRecord[]; total: number }>;
  insert(user: NewUserRecord): Promise<InsertUserResult>;
  countActiveByRol(rol: RolNombre): Promise<number>;
  /** `UPDATE … WHERE id = ? AND version = ?` → `null` si la versión no coincide. */
  updateProfile(
    id: string,
    expectedVersion: number,
    changes: { nombre?: string | undefined; rol?: RolNombre | undefined },
    now: string,
  ): Promise<UserRecord | null>;
  /** Desactiva y revoca atómicamente sus sesiones activas → `null` si la versión no coincide. */
  deactivate(id: string, expectedVersion: number, now: string): Promise<{ user: UserRecord; revokedSessions: number } | null>;
  reactivate(id: string, expectedVersion: number, now: string): Promise<UserRecord | null>;
  /** Incrementa atómicamente `failed_login_attempts` y devuelve el nuevo valor. */
  incrementFailedLogins(id: string): Promise<number>;
  setLockedUntil(id: string, lockedUntil: string | null): Promise<void>;
  resetLoginFailures(id: string): Promise<void>;
  /** Cambia la contraseña, limpia bloqueos, incrementa versión y revoca sesiones (`PASSWORD_RESET`). */
  replacePasswordAndRevokeSessions(id: string, passwordHash: string, now: string): Promise<number>;
}

export interface SessionRecord {
  id: string;
  usuarioId: string;
  tokenHash: string;
  activa: number;
  ipOrigen: string | null;
  userAgent: string | null;
  fechaInicio: string;
  ultimaActividad: string;
  fechaExpiracion: string;
  fechaCierre: string | null;
  motivoCierre: MotivoCierreSesion | null;
}

export interface ISessionRepository {
  create(session: Omit<SessionRecord, 'activa' | 'fechaCierre' | 'motivoCierre'>): Promise<SessionRecord>;
  findByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  touch(id: string, now: string): Promise<void>;
  /** Cierra la sesión si sigue activa. Devuelve `true` si se cerró en esta llamada. */
  close(id: string, motivo: MotivoCierreSesion, now: string): Promise<boolean>;
}

export interface RateLimitRecord {
  scopeKey: string;
  failedCount: number;
  firstFailedAt: string;
  lastFailedAt: string;
  lockedUntil: string | null;
}

export interface ILoginRateLimitRepository {
  find(scopeKey: string): Promise<RateLimitRecord | null>;
  save(record: RateLimitRecord): Promise<void>;
}

export interface PasswordResetRecord {
  id: string;
  usuarioId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface IPasswordResetRepository {
  create(record: Omit<PasswordResetRecord, 'usedAt'>): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<PasswordResetRecord | null>;
  /** Marca el token como usado solo si no lo estaba (`WHERE used_at IS NULL`): garantiza un único uso. */
  markUsed(id: string, now: string): Promise<boolean>;
}

export interface OutboxEmail {
  id: string;
  destinatario: string;
  asunto: string;
  cuerpo: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface IOutboxRepository {
  enqueueEmail(email: OutboxEmail): Promise<void>;
  listRecent(limit: number): Promise<OutboxEmail[]>;
}

export interface AuditRecord {
  id: string;
  fechaHora: string;
  actorUsuarioId: string | null;
  actorEmail: string | null;
  actorRol: string | null;
  accion: string;
  entidadAfectada: string;
  entidadId: string | null;
  valorAnterior: string | null;
  valorNuevo: string | null;
  motivo: string | null;
  requestId: string | null;
  ipOrigen: string | null;
}

export interface AuditFilter {
  page: number;
  pageSize: number;
  accion?: string | undefined;
  entidadAfectada?: string | undefined;
  actorUsuarioId?: string | undefined;
  desde?: string | undefined;
  hasta?: string | undefined;
}

/** Repositorio estrictamente append-only (RB-28): sin métodos de actualización ni borrado. */
export interface IAuditRepository {
  append(record: AuditRecord): Promise<void>;
  findPaginated(filter: AuditFilter): Promise<{ items: AuditRecord[]; total: number }>;
}

/** Primitivas criptográficas (Web Crypto) que necesita la aplicación. */
export interface IPasswordHasher {
  hashPassword(password: string): Promise<string>;
}

export interface ITokenService {
  generateOpaqueToken(): string;
  sha256Hex(value: string): Promise<string>;
}

export type Clock = () => Date;
