import type { ApiErrorCode } from './schemas/common';

export type AppErrorStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503;

export interface AppErrorOptions {
  /** Información adicional segura para el cliente (nunca secretos ni stack traces). */
  details?: Record<string, unknown>;
  /** Error original, solo para logs del servidor. */
  cause?: unknown;
}

/**
 * Error base de aplicación: el `errorHandler` lo traduce al sobre JSON estándar
 * `{ error: { code, message, requestId, details? } }` con su código HTTP.
 */
export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly statusCode: AppErrorStatus;
  readonly details?: Record<string, unknown>;

  constructor(code: ApiErrorCode, statusCode: AppErrorStatus, message: string, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    if (options.details !== undefined) {
      this.details = options.details;
    }
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Los datos enviados no son válidos.', options?: AppErrorOptions) {
    super('VALIDATION_ERROR', 400, message, options);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Debe iniciar sesión para continuar.', options?: AppErrorOptions) {
    super('UNAUTHORIZED', 401, message, options);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'No tiene permisos para realizar esta operación.', options?: AppErrorOptions) {
    super('FORBIDDEN', 403, message, options);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'El recurso solicitado no existe.', options?: AppErrorOptions) {
    super('NOT_FOUND', 404, message, options);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'El recurso ha sido modificado por otro usuario.', options?: AppErrorOptions) {
    super('CONFLICT', 409, message, options);
  }
}

export class UnprocessableEntityError extends AppError {
  constructor(message = 'La operación no puede procesarse en el estado actual.', options?: AppErrorOptions) {
    super('UNPROCESSABLE_ENTITY', 422, message, options);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = 'Demasiados intentos. Inténtelo de nuevo más tarde.', options?: AppErrorOptions) {
    super('TOO_MANY_REQUESTS', 429, message, options);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = 'El servicio no está disponible temporalmente.', options?: AppErrorOptions) {
    super('SERVICE_UNAVAILABLE', 503, message, options);
  }
}
