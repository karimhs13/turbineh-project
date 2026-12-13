import {
  isResumableBatchTask,
  type EstadoItemBatch,
  type EstadoTareaBatch,
  type OrigenTareaBatch,
  type TipoProcesoBatch,
} from '../../../shared/batch';

export const PROCESS_LABELS: Readonly<Record<TipoProcesoBatch, string>> = {
  RECURRING_BILLING: 'Facturación mensual recurrente',
  PAYMENT_REMINDERS: 'Ciclo de recordatorios de pago',
  DAILY_MAINTENANCE: 'Mantenimiento diario (vencimientos, pausas y delegaciones)',
};

export const PROCESS_SHORT_LABELS: Readonly<Record<TipoProcesoBatch, string>> = {
  RECURRING_BILLING: 'Facturación mensual',
  PAYMENT_REMINDERS: 'Recordatorios de pago',
  DAILY_MAINTENANCE: 'Mantenimiento diario',
};

export const ORIGIN_LABELS: Readonly<Record<OrigenTareaBatch, string>> = {
  CRON: 'Cron automático',
  MANUAL_DEMO: 'Modo Demo',
  REANUDACION: 'Reanudación',
};

const TASK_STATE_STYLES: Readonly<Record<EstadoTareaBatch, { label: string; className: string }>> = {
  PENDIENTE: { label: 'Pendiente', className: 'bg-slate-100 text-slate-700 ring-slate-200' },
  EN_EJECUCION: { label: 'En ejecución', className: 'bg-sky-50 text-sky-700 ring-sky-200' },
  COMPLETADA: { label: 'Completada', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  COMPLETADA_CON_ERRORES: {
    label: 'Completada con errores',
    className: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  FALLIDA: { label: 'Fallida', className: 'bg-red-50 text-red-700 ring-red-200' },
};

const ITEM_STATE_STYLES: Readonly<Record<EstadoItemBatch, { label: string; className: string }>> = {
  EXITOSO: { label: 'Exitoso', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  OMITIDO: { label: 'Omitido', className: 'bg-slate-100 text-slate-700 ring-slate-200' },
  FALLIDO: { label: 'Fallido', className: 'bg-red-50 text-red-700 ring-red-200' },
};

const PREVIEW_ACTION_STYLES: Readonly<Record<'PROCESAR' | 'OMITIR' | 'CON_ERROR_PREVISTO', { label: string; className: string }>> = {
  PROCESAR: { label: 'Procesar', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  OMITIR: { label: 'Omitir', className: 'bg-slate-100 text-slate-700 ring-slate-200' },
  CON_ERROR_PREVISTO: { label: 'Error previsto', className: 'bg-red-50 text-red-700 ring-red-200' },
};

export function BatchTaskStatusBadge({ estado }: { estado: EstadoTareaBatch }) {
  const style = TASK_STATE_STYLES[estado];
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${style.className}`}>
      {style.label}
    </span>
  );
}

export function BatchItemStatusBadge({ estado }: { estado: EstadoItemBatch }) {
  const style = ITEM_STATE_STYLES[estado];
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${style.className}`}>
      {style.label}
    </span>
  );
}

export function PreviewActionBadge({ action }: { action: 'PROCESAR' | 'OMITIR' | 'CON_ERROR_PREVISTO' }) {
  const style = PREVIEW_ACTION_STYLES[action];
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${style.className}`}>
      {style.label}
    </span>
  );
}

export function formatDurationMs(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Reanudable si está `FALLIDA`, `COMPLETADA_CON_ERRORES` o `EN_EJECUCION` sin latido reciente (caída real, NFR-47).
 * Misma regla que aplica el servidor (`isResumableBatchTask`).
 */
export function isResumableTask(task: { estado: EstadoTareaBatch; updatedAt: string }): boolean {
  return isResumableBatchTask(task, Date.now());
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function firstDayOfCurrentMonth(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export function firstDayOfNextMonth(): string {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return next.toISOString().slice(0, 10);
}
