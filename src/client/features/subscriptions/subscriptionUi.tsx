import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cents, centsToDecimalString, formatMoney, parseDecimalToCents } from '../../../shared/money';
import type { EstadoPropuesta, EstadoSuscripcion, EstrategiaProrrateo, OrigenPropuesta } from '../../../shared/schemas/subscriptions';

/* ------------------------------------------------------------------------------------------------
 * Etiquetas y badges
 * ---------------------------------------------------------------------------------------------- */

export const ESTADO_SUSCRIPCION_LABELS: Readonly<Record<EstadoSuscripcion, string>> = {
  PENDIENTE: 'Pendiente',
  ACTIVA: 'Activa',
  SUSPENDIDA: 'Pausada',
  CANCELADA: 'Cancelada',
  FINALIZADA: 'Finalizada',
};

const ESTADO_STYLES: Readonly<Record<EstadoSuscripcion, string>> = {
  PENDIENTE: 'bg-sky-50 text-sky-800 ring-sky-200',
  ACTIVA: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  SUSPENDIDA: 'bg-amber-50 text-amber-800 ring-amber-200',
  CANCELADA: 'bg-red-50 text-red-700 ring-red-200',
  FINALIZADA: 'bg-slate-100 text-slate-700 ring-slate-200',
};

export function SubscriptionStateBadge({ estado }: { estado: EstadoSuscripcion }) {
  return <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${ESTADO_STYLES[estado]}`}>{ESTADO_SUSCRIPCION_LABELS[estado]}</span>;
}

export const ESTADO_PROPUESTA_LABELS: Readonly<Record<EstadoPropuesta, string>> = {
  PENDIENTE: 'Pendiente',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
};

const PROPUESTA_STYLES: Readonly<Record<EstadoPropuesta, string>> = {
  PENDIENTE: 'bg-sky-50 text-sky-800 ring-sky-200',
  APROBADA: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  RECHAZADA: 'bg-slate-100 text-slate-700 ring-slate-200',
};

export function ProposalStateBadge({ estado }: { estado: EstadoPropuesta }) {
  return <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${PROPUESTA_STYLES[estado]}`}>{ESTADO_PROPUESTA_LABELS[estado]}</span>;
}

export const ORIGEN_PROPUESTA_LABELS: Readonly<Record<OrigenPropuesta, string>> = {
  REVISION_TRAMO_ANUAL: 'Revisión anual de tramo',
  AJUSTE_MANUAL: 'Ajuste manual',
};

export const ESTRATEGIA_LABELS: Readonly<Record<EstrategiaProrrateo, string>> = {
  DIAS_REALES: 'Prorrateo por días reales',
  SIN_PRORRATEO: 'Sin prorrateo (mes completo)',
};

export function RetroBadge() {
  return (
    <span className="inline-flex rounded-md bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-800 ring-1 ring-orange-200">
      Retroactiva · Regularización manual
    </span>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Dinero (céntimos enteros, sin coma flotante)
 * ---------------------------------------------------------------------------------------------- */

/** Presentación de un importe en céntimos. */
export function money(value: number, currency = 'EUR'): string {
  try {
    return formatMoney(cents(value), currency);
  } catch {
    return `${centsToDecimalString(cents(value))} ${currency}`;
  }
}

/** Texto editable (`"650,00"`) a partir de céntimos. */
export function centsToInput(value: number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return centsToDecimalString(cents(value)).replace('.', ',');
}

/** Convierte la entrada del usuario (`"650"`, `"650,5"`, `"650.50"`) a céntimos; `null` si no es válida. */
export function parseMoneyInput(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  try {
    const parsed = parseDecimalToCents(trimmed);
    return parsed < 0 ? null : parsed;
  } catch {
    return null;
  }
}

export const MONEY_INPUT_HINT = 'Importe con hasta 2 decimales, p. ej. 650,00 (se guarda en céntimos exactos).';

export function DiffAmount({ value, currency }: { value: number; currency: string }) {
  const tone = value > 0 ? 'text-red-700' : value < 0 ? 'text-emerald-700' : 'text-slate-600';
  return (
    <span className={`font-semibold tabular-nums ${tone}`}>
      {value > 0 ? '+' : ''}
      {money(value, currency)}
    </span>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Maquetación
 * ---------------------------------------------------------------------------------------------- */

export function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 py-1.5 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="col-span-2 break-words text-slate-900">{children ?? <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

export function SubNav({ active }: { active: 'list' | 'plans' | 'proposals' }) {
  const items: Array<{ key: typeof active; to: string; label: string }> = [
    { key: 'list', to: '/suscripciones', label: 'Suscripciones' },
    { key: 'plans', to: '/suscripciones/planes', label: 'Planes y tramos' },
    { key: 'proposals', to: '/suscripciones/propuestas', label: 'Revisiones y propuestas' },
  ];
  return (
    <nav aria-label="Secciones de suscripciones" className="flex gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-white p-1 text-sm">
      {items.map((item) => (
        <Link
          key={item.key}
          to={item.to}
          aria-current={active === item.key ? 'page' : undefined}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 font-medium ${active === item.key ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
