import { addDaysBusinessDate, daysInMonth, parseBusinessDate, type BusinessDate } from '../../../shared/datetime';
import { cents, centsToDecimalString, formatMoney } from '../../../shared/money';
import type {
  DashboardDrilldownMetric,
  DashboardGranularity,
  EstadoProgresoObjetivo,
  SearchCategory,
  TipoCambioObjetivo,
  TipoInforme,
  TipoObjetivo,
} from '../../../shared/reporting';

export function formatCentsDisplay(amountCents: number, currency = 'EUR'): string {
  try {
    return formatMoney(cents(amountCents), currency);
  } catch {
    return `${centsToDecimalString(cents(amountCents))} ${currency}`;
  }
}

export function formatBpsPercent(bps: number): string {
  return `${centsToDecimalString(cents(bps)).replace('.', ',')} %`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = Math.round((bytes / 1024) * 10) / 10;
  if (kb < 1024) return `${kb.toString().replace('.', ',')} KB`;
  const mb = Math.round((kb / 1024) * 100) / 100;
  return `${mb.toString().replace('.', ',')} MB`;
}

/** Desplaza `fechaReferencia` una unidad hacia atrás (`-1`) o adelante (`+1`) según la granularidad. */
export function shiftReferenceDate(
  fechaReferencia: string,
  granularity: DashboardGranularity,
  direction: -1 | 1,
): BusinessDate {
  const date = parseBusinessDate(fechaReferencia);
  if (granularity === 'SEMANA') {
    return addDaysBusinessDate(date, direction * 7);
  }
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));

  if (granularity === 'MES') {
    let nextYear = year;
    let nextMonth = month + direction;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    const maxDay = daysInMonth(nextYear, nextMonth);
    const clampedDay = Math.min(day, maxDay);
    return parseBusinessDate(`${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`);
  }

  // ANIO
  const nextYear = year + direction;
  const maxDay = daysInMonth(nextYear, month);
  const clampedDay = Math.min(day, maxDay);
  return parseBusinessDate(`${nextYear}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`);
}

export const GRANULARITY_LABELS: Readonly<Record<DashboardGranularity, string>> = {
  SEMANA: 'Semana',
  MES: 'Mes',
  ANIO: 'Año',
};

export const DRILLDOWN_METRIC_LABELS: Readonly<Record<DashboardDrilldownMetric, string>> = {
  FACTURADO: 'Facturado bruto del periodo',
  RECTIFICADO: 'Rectificativas emitidas del periodo',
  COBRADO: 'Cobros conciliados del periodo',
  PENDIENTE: 'Pendiente de cobro del periodo',
  PENDIENTE_ACUMULADO: 'Pendiente acumulado total',
  VENCIDO: 'Saldo vencido del periodo',
  INCOBRABLE: 'Deuda declarada incobrable del periodo',
  MRR_ACTIVO: 'MRR de suscripciones activas (lineal)',
};

export const TIPO_OBJETIVO_LABELS: Readonly<Record<TipoObjetivo, string>> = {
  FACTURACION: 'Facturación neta',
  COBRO: 'Cobro conciliado',
};

export const TIPO_CAMBIO_OBJETIVO_LABELS: Readonly<Record<TipoCambioObjetivo, string>> = {
  CREACION: 'Creación',
  ACTUALIZACION: 'Modificación',
  DESACTIVACION: 'Desactivación',
  REACTIVACION: 'Reactivación',
};

export const ESTADO_PROGRESO_STYLES: Readonly<
  Record<EstadoProgresoObjetivo, { label: string; className: string; barClass: string }>
> = {
  EN_CURSO: {
    label: 'En curso',
    className: 'bg-sky-50 text-sky-700 ring-sky-200',
    barClass: 'bg-brand-600',
  },
  CUMPLIDO: {
    label: 'Cumplido',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    barClass: 'bg-emerald-600',
  },
  NO_ALCANZADO: {
    label: 'No alcanzado',
    className: 'bg-rose-50 text-rose-700 ring-rose-200',
    barClass: 'bg-rose-500',
  },
};

export const TIPO_INFORME_LABELS: Readonly<Record<TipoInforme, string>> = {
  FACTURAS: 'Facturas',
  CLIENTES: 'Clientes',
  COBROS: 'Cobros y conciliaciones',
  SUSCRIPCIONES: 'Suscripciones y MRR',
  RESUMEN_FINANCIERO: 'Resumen financiero',
};

export const SEARCH_CATEGORY_LABELS: Readonly<Record<SearchCategory, string>> = {
  CLIENTES: 'Clientes',
  CONTACTOS: 'Contactos',
  FACTURAS: 'Facturas',
  PRESUPUESTOS: 'Presupuestos',
  SUSCRIPCIONES: 'Suscripciones',
  COBROS: 'Cobros',
  INCIDENCIAS: 'Incidencias',
};

export function ObjectiveProgressBadge({ estado }: { estado: EstadoProgresoObjetivo }) {
  const style = ESTADO_PROGRESO_STYLES[estado];
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${style.className}`}>
      {style.label}
    </span>
  );
}
