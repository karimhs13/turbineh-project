import { UnprocessableEntityError } from '../../shared/errors';
import type { CanalNotificacion, EstadoNotificacion, TipoNotificacion } from '../../shared/operations';

/**
 * Reglas de dominio para `NotificacionInterna` y `PreferenciaNotificacionUsuario`
 * (`FR-27`, `FR-65`, `NFR-40`, `RB-25`).
 */

export const NOTIFICATION_MESSAGES = {
  ALREADY_RESOLVED: 'La notificación ya fue resuelta y no puede volver a un estado anterior.',
  INVALID_TRANSITION: 'La transición de estado solicitada no está permitida para este tipo de notificación (RB-25).',
  CANNOT_MUTE_CRITICAL:
    'Solo las notificaciones de tipo INFORMATIVA pueden silenciarse; las alertas e incidencias son obligatorias (FR-27, NFR-40).',
} as const;

export interface NotificationPreferenceRule {
  tipoNotificacion: TipoNotificacion;
  canal: CanalNotificacion;
  silenciada: boolean;
}

/**
 * `RB-25`:
 * - `INFORMATIVA`: se completa al marcarse `LEIDA` (o `RESUELTA`).
 * - `ALERTA` e `INCIDENCIA`: marcarse `LEIDA` NO la completa; exige `ATENDIDA` o `RESUELTA`.
 */
export function isNotificationCompleted(tipo: TipoNotificacion, estado: EstadoNotificacion): boolean {
  if (tipo === 'INFORMATIVA') {
    return estado === 'LEIDA' || estado === 'RESUELTA';
  }
  return estado === 'ATENDIDA' || estado === 'RESUELTA';
}

export function notificationRequiresAction(tipo: TipoNotificacion, estado: EstadoNotificacion): boolean {
  return !isNotificationCompleted(tipo, estado);
}

/** Valida transiciones de estado de `NotificacionInterna` según `RB-25`. */
export function assertValidNotificationTransition(
  tipo: TipoNotificacion,
  from: EstadoNotificacion,
  to: EstadoNotificacion,
): void {
  if (from === 'RESUELTA') {
    throw new UnprocessableEntityError(NOTIFICATION_MESSAGES.ALREADY_RESOLVED, {
      details: { rule: 'NOTIFICATION_ALREADY_RESOLVED', from, to },
    });
  }
  if (to === 'PENDIENTE') {
    throw new UnprocessableEntityError(NOTIFICATION_MESSAGES.INVALID_TRANSITION, {
      details: { rule: 'NOTIFICATION_INVALID_TRANSITION', tipo, from, to },
    });
  }

  if (tipo === 'INFORMATIVA') {
    if (to === 'ATENDIDA') {
      throw new UnprocessableEntityError(
        'Las notificaciones INFORMATIVA se completan marcándolas como LEIDA o RESUELTA (RB-25).',
        { details: { rule: 'NOTIFICATION_INVALID_TRANSITION', tipo, from, to } },
      );
    }
    if (from === 'LEIDA' && to === 'LEIDA') return;
    return;
  }

  // ALERTA o INCIDENCIA
  if (from === 'ATENDIDA' && to === 'LEIDA') {
    throw new UnprocessableEntityError(NOTIFICATION_MESSAGES.INVALID_TRANSITION, {
      details: { rule: 'NOTIFICATION_INVALID_TRANSITION', tipo, from, to },
    });
  }
}

/** Valida que no se silencie ningún tipo distinto de `INFORMATIVA` (`FR-27`, `NFR-40`). */
export function assertValidNotificationPreferences(preferencias: readonly NotificationPreferenceRule[]): void {
  for (const pref of preferencias) {
    if (pref.tipoNotificacion !== 'INFORMATIVA' && pref.silenciada) {
      throw new UnprocessableEntityError(NOTIFICATION_MESSAGES.CANNOT_MUTE_CRITICAL, {
        details: { rule: 'CANNOT_MUTE_CRITICAL_NOTIFICATION', tipoNotificacion: pref.tipoNotificacion },
      });
    }
  }
}

/** Resuelve canal efectivo y si se debe entregar según preferencias del usuario (`NFR-40`). */
export function resolveNotificationDelivery(input: {
  tipo: TipoNotificacion;
  defaultCanal: CanalNotificacion;
  preference: NotificationPreferenceRule | null;
}): { deliver: boolean; canal: CanalNotificacion } {
  const { tipo, defaultCanal, preference } = input;
  if (preference === null) {
    return { deliver: true, canal: defaultCanal };
  }
  if (tipo === 'INFORMATIVA' && preference.silenciada) {
    return { deliver: false, canal: preference.canal };
  }
  return { deliver: true, canal: preference.canal };
}
