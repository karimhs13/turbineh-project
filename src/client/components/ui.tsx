import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { EstadoCuenta, Rol } from '../../shared/schemas/auth';
import { ROLE_LABELS } from '../auth/AuthContext';

/* ------------------------------------------------------------------------------------------------
 * Botones y estados
 * ---------------------------------------------------------------------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

const BUTTON_VARIANTS: Readonly<Record<ButtonVariant, string>> = {
  primary: 'bg-brand-700 text-white shadow-sm hover:bg-brand-800 focus-visible:outline-brand-600',
  secondary: 'border border-slate-300 bg-white text-slate-700 shadow-sm hover:bg-slate-50 focus-visible:outline-brand-600',
  danger: 'bg-red-600 text-white shadow-sm hover:bg-red-700 focus-visible:outline-red-600',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-brand-600',
};

export function Spinner({ className = 'h-4 w-4 border-2' }: { className?: string }) {
  return <span aria-hidden="true" className={`inline-block animate-spin rounded-full border-current border-t-transparent ${className}`} />;
}

export function Button({
  variant = 'primary',
  busy = false,
  busyLabel,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; busy?: boolean; busyLabel?: string }) {
  return (
    <button
      type={type}
      disabled={disabled === true || busy}
      aria-busy={busy || undefined}
      className={[
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
        BUTTON_VARIANTS[variant],
        className,
      ].join(' ')}
      {...rest}
    >
      {busy && <Spinner />}
      {busy && busyLabel !== undefined ? busyLabel : children}
    </button>
  );
}

type AlertTone = 'error' | 'success' | 'info' | 'warning';

const ALERT_TONES: Readonly<Record<AlertTone, string>> = {
  error: 'border-red-200 bg-red-50 text-red-800',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  info: 'border-sky-200 bg-sky-50 text-sky-800',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
};

export function Alert({
  tone,
  title,
  children,
  requestId,
  action,
}: {
  tone: AlertTone;
  title?: string;
  children?: ReactNode;
  requestId?: string | null;
  action?: ReactNode;
}) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-4 py-3 text-sm ${ALERT_TONES[tone]}`}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          {title !== undefined && <p className="font-semibold">{title}</p>}
          {children !== undefined && <div className={title === undefined ? '' : 'mt-0.5'}>{children}</div>}
          {requestId !== undefined && requestId !== null && (
            <p className="mt-1 text-xs opacity-80">
              Identificador de la petición: <code className="break-all font-mono">{requestId}</code>
            </p>
          )}
        </div>
        {action}
      </div>
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description?: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      {description !== undefined && <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>}
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
      <span className="sr-only">Cargando datos…</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-10 animate-pulse rounded-md bg-slate-100" />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Badges
 * ---------------------------------------------------------------------------------------------- */

const ROLE_STYLES: Readonly<Record<Rol, string>> = {
  LECTOR: 'bg-slate-100 text-slate-700 ring-slate-200',
  ADMINISTRADOR: 'bg-sky-50 text-sky-700 ring-sky-200',
  SUPERADMINISTRADOR: 'bg-violet-50 text-violet-700 ring-violet-200',
};

export function RoleBadge({ rol, dark = false }: { rol: Rol; dark?: boolean }) {
  return (
    <span
      className={[
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1',
        dark ? 'bg-slate-800 text-slate-100 ring-slate-700' : ROLE_STYLES[rol],
      ].join(' ')}
    >
      {ROLE_LABELS[rol]}
    </span>
  );
}

const ESTADO_STYLES: Readonly<Record<EstadoCuenta, { label: string; className: string }>> = {
  ACTIVA: { label: 'Activa', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  SUSPENDIDA: { label: 'Suspendida', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  BLOQUEADA: { label: 'Bloqueada', className: 'bg-orange-50 text-orange-700 ring-orange-200' },
  DESACTIVADA: { label: 'Desactivada', className: 'bg-red-50 text-red-700 ring-red-200' },
};

export function AccountStatusBadge({ estado }: { estado: EstadoCuenta }) {
  const style = ESTADO_STYLES[estado];
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${style.className}`}>{style.label}</span>;
}

export const ESTADO_LABELS: Readonly<Record<EstadoCuenta, string>> = {
  ACTIVA: 'Activa',
  SUSPENDIDA: 'Suspendida',
  BLOQUEADA: 'Bloqueada',
  DESACTIVADA: 'Desactivada',
};

/* ------------------------------------------------------------------------------------------------
 * Formularios
 * ---------------------------------------------------------------------------------------------- */

export const INPUT_CLASS =
  'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20 disabled:bg-slate-100 aria-[invalid=true]:border-red-400 aria-[invalid=true]:ring-red-200';

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string | undefined;
  hint?: ReactNode;
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined }) => ReactNode;
}) {
  const id = useId();
  const describedBy = error !== undefined ? `${id}-error` : hint !== undefined ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      {children({ id, 'aria-invalid': error !== undefined, 'aria-describedby': describedBy })}
      {error !== undefined ? (
        <p id={`${id}-error`} className="text-xs text-red-600">
          {error}
        </p>
      ) : (
        hint !== undefined && (
          <div id={`${id}-hint`} className="text-xs text-slate-500">
            {hint}
          </div>
        )
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Modal accesible (Escape, foco inicial, clic fuera) y paginación
 * ---------------------------------------------------------------------------------------------- */

export function Modal({
  title,
  description,
  onClose,
  children,
  footer,
  closeDisabled = false,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  closeDisabled?: boolean;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const firstField = panelRef.current?.querySelector<HTMLElement>('input, select, textarea, button');
    firstField?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closeDisabled) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, closeDisabled]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-slate-950/50" aria-hidden="true" onClick={closeDisabled ? undefined : onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:max-w-lg sm:rounded-2xl"
      >
        <header className="border-b border-slate-200 px-5 py-4">
          <h2 id={titleId} className="text-base font-semibold text-slate-900">
            {title}
          </h2>
          {description !== undefined && <p className="mt-1 text-sm text-slate-500">{description}</p>}
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer !== undefined && (
          <footer className="flex flex-col-reverse gap-2 border-t border-slate-200 px-5 py-4 sm:flex-row sm:justify-end">{footer}</footer>
        )}
      </div>
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  disabled = false,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}) {
  const from = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, totalItems);
  return (
    <nav aria-label="Paginación" className="flex flex-col items-center justify-between gap-3 text-sm text-slate-600 sm:flex-row">
      <p>
        Mostrando <span className="font-medium text-slate-900">{from}</span>–<span className="font-medium text-slate-900">{to}</span> de{' '}
        <span className="font-medium text-slate-900">{totalItems}</span>
      </p>
      <div className="flex items-center gap-2">
        <Button variant="secondary" onClick={() => onPageChange(page - 1)} disabled={disabled || page <= 1}>
          Anterior
        </Button>
        <span className="tabular-nums">
          Página {totalPages === 0 ? 0 : page} de {totalPages}
        </span>
        <Button variant="secondary" onClick={() => onPageChange(page + 1)} disabled={disabled || page >= totalPages}>
          Siguiente
        </Button>
      </div>
    </nav>
  );
}

/** Fecha/hora UTC legible y su conversión a la zona local del navegador. */
export function formatUtcInstant(iso: string): { utc: string; local: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { utc: iso, local: iso };
  return {
    utc: `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`,
    local: new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'medium' }).format(date),
  };
}
