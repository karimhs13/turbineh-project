import type {
  CanalNotificacion,
  DestinatarioReglaAlerta,
  EstadoNotificacion,
  EstadoSolicitud,
  TipoCondicionAlerta,
  TipoNotificacion,
  TipoOperacionAprobacion,
} from '../../../shared/operations';
import type { PrioridadIncidencia } from '../../../shared/payments';

export const TIPO_OPERACION_LABELS: Readonly<Record<TipoOperacionAprobacion, string>> = {
  FACTURA_DESCUENTO_IMPORTE: 'Factura (descuento / importe)',
  PROPUESTA_TARIFA: 'Propuesta de tarifa',
  FACTURA_RECTIFICATIVA: 'Factura rectificativa',
  EXPEDIENTE_INCOBRABLE: 'Expediente incobrable',
  REGULARIZACION_MANUAL: 'Regularización manual',
};

export const ESTADO_SOLICITUD_LABELS: Readonly<Record<EstadoSolicitud, string>> = {
  PENDIENTE: 'Pendiente',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
  CANCELADA: 'Cancelada',
};

export const TIPO_CONDICION_LABELS: Readonly<Record<TipoCondicionAlerta, string>> = {
  DESVIACION_PORCENTUAL: 'Desviación porcentual histórica (A-13)',
  VENCIMIENTO_PROXIMO: 'Vencimiento próximo (días)',
  FALLO_OPERATIVO: 'Fallos operativos acumulados',
};

export const DESTINATARIO_REGLA_LABELS: Readonly<Record<DestinatarioReglaAlerta, string>> = {
  RESPONSABLE_CARTERA: 'Responsable de cartera',
  BANDEJA_ADMINISTRACION: 'Bandeja Administración',
  AMBOS: 'Responsable + Administración',
};

export const TIPO_NOTIFICACION_LABELS: Readonly<Record<TipoNotificacion, string>> = {
  INFORMATIVA: 'Informativa',
  ALERTA: 'Alerta',
  INCIDENCIA: 'Incidencia',
};

export const ESTADO_NOTIFICACION_LABELS: Readonly<Record<EstadoNotificacion, string>> = {
  PENDIENTE: 'Pendiente',
  LEIDA: 'Leída',
  ATENDIDA: 'Atendida',
  RESUELTA: 'Resuelta',
};

export const CANAL_NOTIFICACION_LABELS: Readonly<Record<CanalNotificacion, string>> = {
  TIEMPO_REAL: 'Tiempo real',
  RESUMEN_DIARIO: 'Resumen diario',
};

export function ApprovalStateBadge({ estado }: { estado: EstadoSolicitud }) {
  const styles: Record<EstadoSolicitud, string> = {
    PENDIENTE: 'bg-amber-50 text-amber-800 ring-amber-200',
    APROBADA: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    RECHAZADA: 'bg-red-50 text-red-800 ring-red-200',
    CANCELADA: 'bg-slate-100 text-slate-600 ring-slate-200',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${styles[estado]}`}>
      {ESTADO_SOLICITUD_LABELS[estado]}
    </span>
  );
}

export function NotificationTypeBadge({ tipo }: { tipo: TipoNotificacion }) {
  const styles: Record<TipoNotificacion, string> = {
    INFORMATIVA: 'bg-sky-50 text-sky-800 ring-sky-200',
    ALERTA: 'bg-amber-50 text-amber-800 ring-amber-200',
    INCIDENCIA: 'bg-red-50 text-red-800 ring-red-200',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${styles[tipo]}`}>
      {TIPO_NOTIFICACION_LABELS[tipo]}
    </span>
  );
}

export function NotificationStateBadge({ estado, requiereAccion }: { estado: EstadoNotificacion; requiereAccion: boolean }) {
  const styles: Record<EstadoNotificacion, string> = {
    PENDIENTE: 'bg-amber-50 text-amber-800 ring-amber-200',
    LEIDA: requiereAccion ? 'bg-orange-50 text-orange-800 ring-orange-200' : 'bg-slate-100 text-slate-700 ring-slate-200',
    ATENDIDA: 'bg-blue-50 text-blue-800 ring-blue-200',
    RESUELTA: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${styles[estado]}`}>
      {ESTADO_NOTIFICACION_LABELS[estado]}
      {estado === 'LEIDA' && requiereAccion ? ' · Requiere acción' : ''}
    </span>
  );
}

export function PriorityBadge({ prioridad }: { prioridad: PrioridadIncidencia }) {
  const styles: Record<PrioridadIncidencia, string> = {
    ALTA: 'bg-red-50 text-red-800 ring-red-200',
    MEDIA: 'bg-amber-50 text-amber-800 ring-amber-200',
    BAJA: 'bg-slate-100 text-slate-700 ring-slate-200',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${styles[prioridad]}`}>
      {prioridad}
    </span>
  );
}

export function formatAlertThreshold(tipo: TipoCondicionAlerta, umbralValor: number): string {
  if (tipo === 'DESVIACION_PORCENTUAL') {
    const whole = Math.floor(umbralValor / 100);
    const frac = umbralValor % 100;
    return `${whole},${String(frac).padStart(2, '0')} %`;
  }
  if (tipo === 'VENCIMIENTO_PROXIMO') {
    return `${umbralValor} ${umbralValor === 1 ? 'día' : 'días'}`;
  }
  return `>= ${umbralValor} ${umbralValor === 1 ? 'fallo' : 'fallos'}`;
}

export function notifyBadgeRefresh(): void {
  window.dispatchEvent(new Event('invoiceh:notifications-changed'));
}
