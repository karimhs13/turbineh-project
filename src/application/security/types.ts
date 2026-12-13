import type { PermisoCodigo, RolNombre } from '../../domain/security/roles';
import type { SessionInfo, UserPublic } from '../../shared/schemas/auth';
import type { EventActor, EventContext } from '../events/domain-event';
import type { SessionRecord, UserRecord } from './ports';

/** Datos de correlación de la petición HTTP que inicia un caso de uso. */
export interface RequestContext {
  requestId: string;
  ipOrigen: string | null;
  userAgent: string | null;
}

/** Usuario autenticado que ejecuta una operación protegida. */
export interface AuthenticatedActor {
  id: string;
  email: string;
  nombre: string;
  rol: RolNombre;
}

/** Contexto de autenticación que el middleware `authSession` deja en `c.get('auth')`. */
export interface AuthContext {
  actor: AuthenticatedActor;
  user: UserPublic;
  permissions: PermisoCodigo[];
  session: SessionInfo;
  sessionId: string;
}

/** Proyección pública de un usuario: nunca expone `passwordHash` ni contadores internos. */
export function toUserPublic(user: UserRecord): UserPublic {
  return {
    id: user.id,
    nombre: user.nombre,
    email: user.email,
    rol: user.rol,
    estadoCuenta: user.estadoCuenta,
    fechaBaja: user.fechaBaja,
    version: user.version,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function toSessionInfo(session: SessionRecord): SessionInfo {
  return {
    id: session.id,
    fechaInicio: session.fechaInicio,
    ultimaActividad: session.ultimaActividad,
    fechaExpiracion: session.fechaExpiracion,
  };
}

export function actorToEventActor(actor: AuthenticatedActor): EventActor {
  return { usuarioId: actor.id, email: actor.email, rol: actor.rol };
}

export function userToEventActor(user: UserRecord): EventActor {
  return { usuarioId: user.id, email: user.email, rol: user.rol };
}

export function toEventContext(ctx: RequestContext): EventContext {
  return { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen };
}
