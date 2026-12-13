import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import {
  ABSOLUTE_TTL_MS,
  calculateLockoutDurationMs,
  evaluateSessionValidity,
  registerIpFailure,
  remainingLockSeconds,
  type IAuthProvider,
} from '../../domain/security/auth-provider';
import { listPermisos } from '../../domain/security/roles';
import { nowUtcIso } from '../../shared/datetime';
import { TooManyRequestsError, UnauthorizedError, UnprocessableEntityError } from '../../shared/errors';
import type { ForgotPasswordRequest, LoginRequest, ResetPasswordRequest } from '../../shared/schemas/auth';
import type { EventActor, IDomainEventBus } from '../events/domain-event';
import type {
  Clock,
  ILoginRateLimitRepository,
  IOutboxRepository,
  IPasswordHasher,
  IPasswordResetRepository,
  ISessionRepository,
  ITokenService,
  IUserRepository,
  SessionRecord,
  UserRecord,
} from './ports';
import {
  toEventContext,
  toSessionInfo,
  toUserPublic,
  userToEventActor,
  type AuthContext,
  type RequestContext,
} from './types';

export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

export const AUTH_MESSAGES = {
  INVALID_CREDENTIALS: 'Correo o contraseña incorrectos.',
  ACCOUNT_NOT_ACTIVE: 'La cuenta no está activa. Contacte con un administrador.',
  ACCOUNT_LOCKED: 'La cuenta está bloqueada temporalmente por intentos fallidos. Inténtelo más tarde.',
  IP_LOCKED: 'Demasiados intentos fallidos desde esta red. Inténtelo más tarde.',
  SESSION_REQUIRED: 'Debe iniciar sesión para continuar.',
  SESSION_INACTIVITY: 'Su sesión ha caducado por inactividad. Inicie sesión de nuevo.',
  SESSION_ABSOLUTE: 'Su sesión ha alcanzado la duración máxima. Inicie sesión de nuevo.',
  SESSION_ACCOUNT: 'Su cuenta ya no está activa. Contacte con un administrador.',
  FORGOT_PASSWORD:
    'Si existe una cuenta activa asociada a ese correo, recibirá en breve un enlace para restablecer la contraseña.',
  RESET_TOKEN_INVALID: 'El enlace de recuperación no es válido, ha caducado o ya se ha utilizado.',
} as const;

export interface LoginResult {
  auth: AuthContext;
  /** Token opaco en claro: solo viaja en la cookie `HttpOnly`, nunca se persiste ni se audita. */
  token: string;
}

export interface AuthServiceDeps {
  users: IUserRepository;
  sessions: ISessionRepository;
  rateLimits: ILoginRateLimitRepository;
  resetTokens: IPasswordResetRepository;
  outbox: IOutboxRepository;
  authProvider: IAuthProvider;
  hasher: IPasswordHasher;
  tokens: ITokenService;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

/** Casos de uso de autenticación (FR-01, FR-18, FR-19, FR-72). */
export class AuthService {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: AuthServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  private buildAuthContext(user: UserRecord, session: SessionRecord): AuthContext {
    return {
      actor: { id: user.id, email: user.email, nombre: user.nombre, rol: user.rol },
      user: toUserPublic(user),
      permissions: listPermisos(user.rol),
      session: toSessionInfo(session),
      sessionId: session.id,
    };
  }

  private async publishLoginFailed(actor: EventActor, ctx: RequestContext, motivo: string, after?: unknown): Promise<void> {
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      occurredAt: nowUtcIso(this.clock),
      actor,
      entity: { tipo: AUDIT_ENTITIES.USUARIO, id: actor.usuarioId },
      after,
      motivo,
      context: toEventContext(ctx),
    });
  }

  async login(input: LoginRequest, ctx: RequestContext): Promise<LoginResult> {
    const now = this.clock();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();
    const ipKey = `ip:${ctx.ipOrigen ?? 'unknown'}`;

    const user = await this.deps.users.findByEmail(input.email);
    const failedActor: EventActor = user ? userToEventActor(user) : { usuarioId: null, email: input.email, rol: null };

    // 1. Bloqueo vigente por IP.
    const ipState = await this.deps.rateLimits.find(ipKey);
    const ipRemaining = remainingLockSeconds(ipState?.lockedUntil ?? null, nowMs);
    if (ipRemaining > 0) {
      await this.publishLoginFailed(failedActor, ctx, 'Intento rechazado: origen bloqueado temporalmente.');
      throw new TooManyRequestsError(AUTH_MESSAGES.IP_LOCKED, { details: { retryAfterSeconds: ipRemaining } });
    }

    // 2. Bloqueo vigente de la cuenta (aunque la contraseña sea correcta).
    if (user) {
      const accountRemaining = remainingLockSeconds(user.lockedUntil, nowMs);
      if (accountRemaining > 0) {
        await this.publishLoginFailed(failedActor, ctx, 'Intento rechazado: cuenta bloqueada temporalmente.');
        throw new TooManyRequestsError(AUTH_MESSAGES.ACCOUNT_LOCKED, { details: { retryAfterSeconds: accountRemaining } });
      }
    }

    // 3. Verificación de credenciales a través del proveedor modular (NFR-44).
    const result = await this.deps.authProvider.authenticate({ email: input.email, password: input.password });
    const authenticated = result.ok && user !== null && result.usuarioId === user.id;

    if (!authenticated) {
      let lockMs = 0;
      let failedAttempts: number | null = null;
      let lockedUntil: string | null = null;
      if (user) {
        failedAttempts = await this.deps.users.incrementFailedLogins(user.id);
        lockMs = calculateLockoutDurationMs(failedAttempts);
        if (lockMs > 0) {
          lockedUntil = new Date(nowMs + lockMs).toISOString();
          await this.deps.users.setLockedUntil(user.id, lockedUntil);
        }
      }
      const ipNext = registerIpFailure(ipState, nowMs);
      await this.deps.rateLimits.save({ scopeKey: ipKey, ...ipNext, lastFailedAt: nowIso });

      await this.publishLoginFailed(failedActor, ctx, 'Credenciales incorrectas.', {
        failedLoginAttempts: failedAttempts,
      });

      if (user && lockMs > 0) {
        await this.deps.eventBus.publish({
          type: AUDIT_ACTIONS.AUTH_ACCOUNT_LOCKED,
          occurredAt: nowIso,
          actor: failedActor,
          entity: { tipo: AUDIT_ENTITIES.USUARIO, id: user.id },
          after: { failedLoginAttempts: failedAttempts, lockedUntil },
          motivo: `Bloqueo temporal de ${lockMs / 60_000} minutos tras ${String(failedAttempts)} intentos fallidos.`,
          context: toEventContext(ctx),
        });
        throw new TooManyRequestsError(AUTH_MESSAGES.ACCOUNT_LOCKED, {
          details: { retryAfterSeconds: Math.ceil(lockMs / 1000) },
        });
      }
      if (ipNext.lockedUntil !== null) {
        throw new TooManyRequestsError(AUTH_MESSAGES.IP_LOCKED, {
          details: { retryAfterSeconds: remainingLockSeconds(ipNext.lockedUntil, nowMs) },
        });
      }
      throw new UnauthorizedError(AUTH_MESSAGES.INVALID_CREDENTIALS);
    }

    // 4. Cuenta con credenciales correctas pero no operativa.
    if (user.estadoCuenta !== 'ACTIVA') {
      await this.publishLoginFailed(failedActor, ctx, `Intento rechazado: cuenta en estado ${user.estadoCuenta}.`);
      throw new UnauthorizedError(AUTH_MESSAGES.ACCOUNT_NOT_ACTIVE);
    }

    // 5. Éxito: reinicio de contadores y sesión con token opaco (solo se guarda su hash).
    if (user.failedLoginAttempts !== 0 || user.lockedUntil !== null) {
      await this.deps.users.resetLoginFailures(user.id);
    }
    const token = this.deps.tokens.generateOpaqueToken();
    const session = await this.deps.sessions.create({
      id: this.newId(),
      usuarioId: user.id,
      tokenHash: await this.deps.tokens.sha256Hex(token),
      ipOrigen: ctx.ipOrigen,
      userAgent: ctx.userAgent,
      fechaInicio: nowIso,
      ultimaActividad: nowIso,
      fechaExpiracion: new Date(nowMs + ABSOLUTE_TTL_MS).toISOString(),
    });

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.AUTH_LOGIN_SUCCESS,
      occurredAt: nowIso,
      actor: userToEventActor(user),
      entity: { tipo: AUDIT_ENTITIES.SESION, id: session.id },
      after: { sesionId: session.id, fechaExpiracion: session.fechaExpiracion, metodo: this.deps.authProvider.method },
      context: toEventContext(ctx),
    });

    const refreshed: UserRecord = { ...user, failedLoginAttempts: 0, lockedUntil: null };
    return { auth: this.buildAuthContext(refreshed, session), token };
  }

  /**
   * Valida el token de la cookie en cada petición (FR-18). Si la sesión ha caducado, la cierra con su
   * motivo exacto, emite `AUTH_SESSION_EXPIRED` y lanza `401`. Si es válida, renueva `ultima_actividad`.
   */
  async validateSession(token: string | undefined, ctx: RequestContext): Promise<AuthContext> {
    if (token === undefined || token.length === 0) {
      throw new UnauthorizedError(AUTH_MESSAGES.SESSION_REQUIRED);
    }
    const session = await this.deps.sessions.findByTokenHash(await this.deps.tokens.sha256Hex(token));
    if (!session) throw new UnauthorizedError(AUTH_MESSAGES.SESSION_REQUIRED);
    const user = await this.deps.users.findById(session.usuarioId);
    if (!user) throw new UnauthorizedError(AUTH_MESSAGES.SESSION_REQUIRED);

    const now = this.clock();
    const nowIso = now.toISOString();
    const validity = evaluateSessionValidity(session, user.estadoCuenta, now.getTime());

    if (!validity.valid) {
      if (validity.reason === 'SESSION_CLOSED') {
        throw new UnauthorizedError(AUTH_MESSAGES.SESSION_REQUIRED);
      }
      const closed = await this.deps.sessions.close(session.id, validity.reason, nowIso);
      if (closed) {
        await this.deps.eventBus.publish({
          type: AUDIT_ACTIONS.AUTH_SESSION_EXPIRED,
          occurredAt: nowIso,
          actor: userToEventActor(user),
          entity: { tipo: AUDIT_ENTITIES.SESION, id: session.id },
          before: { activa: true, ultimaActividad: session.ultimaActividad, fechaExpiracion: session.fechaExpiracion },
          after: { activa: false, motivoCierre: validity.reason },
          motivo: validity.reason,
          context: toEventContext(ctx),
        });
      }
      const message =
        validity.reason === 'INACTIVITY_TIMEOUT'
          ? AUTH_MESSAGES.SESSION_INACTIVITY
          : validity.reason === 'ABSOLUTE_EXPIRY'
            ? AUTH_MESSAGES.SESSION_ABSOLUTE
            : AUTH_MESSAGES.SESSION_ACCOUNT;
      throw new UnauthorizedError(message, { details: { reason: validity.reason } });
    }

    await this.deps.sessions.touch(session.id, nowIso);
    return this.buildAuthContext(user, { ...session, ultimaActividad: nowIso });
  }

  async logout(auth: AuthContext, ctx: RequestContext): Promise<void> {
    const nowIso = nowUtcIso(this.clock);
    await this.deps.sessions.close(auth.sessionId, 'LOGOUT', nowIso);
    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.AUTH_LOGOUT,
      occurredAt: nowIso,
      actor: { usuarioId: auth.actor.id, email: auth.actor.email, rol: auth.actor.rol },
      entity: { tipo: AUDIT_ENTITIES.SESION, id: auth.sessionId },
      after: { activa: false, motivoCierre: 'LOGOUT' },
      context: toEventContext(ctx),
    });
  }

  /**
   * Recuperación de contraseña (FR-72) con respuesta anti-enumeración: el mensaje devuelto es idéntico
   * exista o no la cuenta. Solo las cuentas `ACTIVA` reciben correo en la bandeja simulada.
   */
  async requestPasswordReset(input: ForgotPasswordRequest, ctx: RequestContext, appOrigin: string): Promise<string> {
    const user = await this.deps.users.findByEmail(input.email);
    if (!user || user.estadoCuenta !== 'ACTIVA') {
      return AUTH_MESSAGES.FORGOT_PASSWORD;
    }

    const now = this.clock();
    const nowIso = now.toISOString();
    const token = this.deps.tokens.generateOpaqueToken();
    const resetTokenId = this.newId();
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS).toISOString();
    await this.deps.resetTokens.create({
      id: resetTokenId,
      usuarioId: user.id,
      tokenHash: await this.deps.tokens.sha256Hex(token),
      expiresAt,
      createdAt: nowIso,
    });

    const resetUrl = `${appOrigin}/reset-password?token=${encodeURIComponent(token)}`;
    await this.deps.outbox.enqueueEmail({
      id: this.newId(),
      destinatario: user.email,
      asunto: 'InvoiceH · Restablecimiento de contraseña',
      cuerpo: [
        `Hola, ${user.nombre}:`,
        '',
        'Hemos recibido una solicitud para restablecer la contraseña de su cuenta de InvoiceH.',
        `Utilice este enlace de un solo uso antes de 30 minutos: ${resetUrl}`,
        '',
        'Si no ha solicitado el cambio, ignore este mensaje.',
        '— InvoiceH (correo simulado, entorno sintético)',
      ].join('\n'),
      metadata: { tipo: 'PASSWORD_RESET', usuarioId: user.id, resetUrl, expiresAt },
      createdAt: nowIso,
    });

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.AUTH_PASSWORD_RESET_REQUESTED,
      occurredAt: nowIso,
      actor: userToEventActor(user),
      entity: { tipo: AUDIT_ENTITIES.USUARIO, id: user.id },
      after: { resetTokenId, expiresAt, canal: 'EMAIL_SIMULADO' },
      context: toEventContext(ctx),
    });
    return AUTH_MESSAGES.FORGOT_PASSWORD;
  }

  async resetPassword(input: ResetPasswordRequest, ctx: RequestContext): Promise<void> {
    const now = this.clock();
    const nowIso = now.toISOString();
    const record = await this.deps.resetTokens.findByTokenHash(await this.deps.tokens.sha256Hex(input.token));
    if (!record || record.usedAt !== null || now.getTime() > Date.parse(record.expiresAt)) {
      throw new UnprocessableEntityError(AUTH_MESSAGES.RESET_TOKEN_INVALID);
    }
    const user = await this.deps.users.findById(record.usuarioId);
    if (!user || user.estadoCuenta !== 'ACTIVA') {
      throw new UnprocessableEntityError(AUTH_MESSAGES.RESET_TOKEN_INVALID);
    }
    // Reclamación atómica del token (un único uso incluso ante peticiones concurrentes).
    const claimed = await this.deps.resetTokens.markUsed(record.id, nowIso);
    if (!claimed) {
      throw new UnprocessableEntityError(AUTH_MESSAGES.RESET_TOKEN_INVALID);
    }
    const passwordHash = await this.deps.hasher.hashPassword(input.newPassword);
    const revokedSessions = await this.deps.users.replacePasswordAndRevokeSessions(user.id, passwordHash, nowIso);

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.AUTH_PASSWORD_RESET_COMPLETED,
      occurredAt: nowIso,
      actor: userToEventActor(user),
      entity: { tipo: AUDIT_ENTITIES.USUARIO, id: user.id },
      after: { resetTokenId: record.id, sesionesRevocadas: revokedSessions, version: user.version + 1 },
      context: toEventContext(ctx),
    });
  }
}
