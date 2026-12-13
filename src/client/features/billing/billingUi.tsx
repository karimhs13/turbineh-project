import { Link } from 'react-router';
import {
  addCents,
  applyBasisPoints,
  basisPoints,
  calculateLineTotal,
  cents,
  centsToDecimalString,
  subtractCents,
  ZERO_CENTS,
  type Cents,
} from '../../../shared/money';
import type { BillingConfigPublic } from '../../../shared/schemas/billing-catalog';
import type { EstadoRectificativa } from '../../../shared/schemas/credit-notes';
import type { EstadoEntrega, EstadoFactura, TipoFactura } from '../../../shared/schemas/invoices';
import type { DocumentLine, DocumentLineInput, EstadoPresupuesto, TaxBreakdownItem } from '../../../shared/schemas/quotes';
import { money, parseMoneyInput } from '../subscriptions/subscriptionUi';

export { Card, money, Row } from '../subscriptions/subscriptionUi';

/* ------------------------------------------------------------------------------------------------
 * Etiquetas de negocio y badges (estado contable y estado de entrega separados, FR-50)
 * ---------------------------------------------------------------------------------------------- */

export const ESTADO_FACTURA_LABELS: Readonly<Record<EstadoFactura, string>> = {
  BORRADOR: 'Borrador',
  PENDIENTE_APROBACION: 'Pendiente de aprobación',
  LISTA_PARA_EMITIR: 'Lista para emitir',
  EMITIDA: 'Emitida',
  VENCIDA: 'Vencida',
  PAGADA: 'Pagada',
  ANULADA: 'Anulada',
  RECTIFICADA: 'Rectificada',
  INCOBRABLE: 'Incobrable',
};

const ESTADO_FACTURA_STYLES: Readonly<Record<EstadoFactura, string>> = {
  BORRADOR: 'bg-slate-100 text-slate-700 ring-slate-300',
  PENDIENTE_APROBACION: 'bg-amber-50 text-amber-800 ring-amber-300',
  LISTA_PARA_EMITIR: 'bg-sky-50 text-sky-800 ring-sky-300',
  EMITIDA: 'bg-emerald-50 text-emerald-800 ring-emerald-300',
  VENCIDA: 'bg-red-50 text-red-700 ring-red-300',
  PAGADA: 'bg-teal-50 text-teal-800 ring-teal-300',
  ANULADA: 'bg-slate-100 text-slate-500 ring-slate-300 line-through',
  RECTIFICADA: 'bg-violet-50 text-violet-800 ring-violet-300',
  INCOBRABLE: 'bg-rose-100 text-rose-800 ring-rose-300',
};

export function InvoiceStateBadge({ estado }: { estado: EstadoFactura }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${ESTADO_FACTURA_STYLES[estado]}`}>{ESTADO_FACTURA_LABELS[estado]}</span>;
}

export const ESTADO_ENTREGA_LABELS: Readonly<Record<EstadoEntrega, string>> = {
  PENDIENTE: 'Entrega pendiente',
  ENTREGADA: 'Entregada',
  PARCIAL: 'Entrega parcial',
  FALLIDA: 'Entrega fallida',
};

const ESTADO_ENTREGA_STYLES: Readonly<Record<EstadoEntrega, string>> = {
  PENDIENTE: 'border-slate-300 text-slate-600',
  ENTREGADA: 'border-emerald-300 text-emerald-700',
  PARCIAL: 'border-amber-300 text-amber-800',
  FALLIDA: 'border-red-300 text-red-700',
};

/** Estado de entrega: pill con borde (nunca confundible con el estado contable). */
export function DeliveryStateBadge({ estado }: { estado: EstadoEntrega }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border bg-white px-2 py-0.5 text-xs font-medium ${ESTADO_ENTREGA_STYLES[estado]}`}>
      <span aria-hidden="true">✉</span>
      {ESTADO_ENTREGA_LABELS[estado]}
    </span>
  );
}

export const TIPO_FACTURA_LABELS: Readonly<Record<TipoFactura, string>> = {
  PUNTUAL: 'Puntual',
  RECURRENTE: 'Recurrente',
  MIGRADA: 'Migrada',
};

export const ESTADO_PRESUPUESTO_LABELS: Readonly<Record<EstadoPresupuesto, string>> = {
  BORRADOR: 'Borrador',
  ENVIADO: 'Enviado',
  ACEPTADO: 'Aceptado',
  RECHAZADO: 'Rechazado',
  CADUCADO: 'Caducado',
};

const ESTADO_PRESUPUESTO_STYLES: Readonly<Record<EstadoPresupuesto, string>> = {
  BORRADOR: 'bg-slate-100 text-slate-700 ring-slate-300',
  ENVIADO: 'bg-sky-50 text-sky-800 ring-sky-300',
  ACEPTADO: 'bg-emerald-50 text-emerald-800 ring-emerald-300',
  RECHAZADO: 'bg-red-50 text-red-700 ring-red-300',
  CADUCADO: 'bg-amber-50 text-amber-800 ring-amber-300',
};

export function QuoteStateBadge({ estado }: { estado: EstadoPresupuesto }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${ESTADO_PRESUPUESTO_STYLES[estado]}`}>
      {ESTADO_PRESUPUESTO_LABELS[estado]}
    </span>
  );
}

export const ESTADO_RECTIFICATIVA_LABELS: Readonly<Record<EstadoRectificativa, string>> = {
  PENDIENTE_APROBACION: 'Pendiente de aprobación',
  EMITIDA: 'Emitida',
  RECHAZADA: 'Rechazada',
};

const ESTADO_RECTIFICATIVA_STYLES: Readonly<Record<EstadoRectificativa, string>> = {
  PENDIENTE_APROBACION: 'bg-amber-50 text-amber-800 ring-amber-300',
  EMITIDA: 'bg-emerald-50 text-emerald-800 ring-emerald-300',
  RECHAZADA: 'bg-red-50 text-red-700 ring-red-300',
};

export function CreditNoteStateBadge({ estado }: { estado: EstadoRectificativa }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${ESTADO_RECTIFICATIVA_STYLES[estado]}`}>
      {ESTADO_RECTIFICATIVA_LABELS[estado]}
    </span>
  );
}

/** Subnavegación del módulo de Facturación. */
export function BillingSubNav({ active }: { active: 'invoices' | 'quotes' | 'credit-notes' | 'catalog' }) {
  const items: Array<{ key: typeof active; to: string; label: string }> = [
    { key: 'invoices', to: '/facturacion', label: 'Facturas' },
    { key: 'credit-notes', to: '/facturacion/rectificativas', label: 'Rectificativas' },
    { key: 'quotes', to: '/facturacion/presupuestos', label: 'Presupuestos' },
    { key: 'catalog', to: '/facturacion/catalogo', label: 'Catálogo y configuración' },
  ];
  return (
    <nav aria-label="Secciones de facturación" className="flex gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-white p-1 text-sm">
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

/* ------------------------------------------------------------------------------------------------
 * Entrada numérica sin coma flotante: cantidades ×100 y porcentajes en puntos básicos
 * ---------------------------------------------------------------------------------------------- */

/** `"1,5"` → `150` (cantidad ×100); `null` si no es válida o no es positiva. */
export function parseQuantityInput(value: string): number | null {
  const parsed = parseMoneyInput(value);
  return parsed === null || parsed <= 0 ? null : parsed;
}

/** `"21"` → `2100` bps; `"12,5"` → `1250`; `null` si no es un porcentaje entre 0 y 100. */
export function parsePercentInput(value: string): number | null {
  const parsed = parseMoneyInput(value === '' ? '0' : value);
  return parsed === null || parsed > 10_000 ? null : parsed;
}

/** `150` → `"1,5"`; `2100` → `"21"` (sin ceros decimales superfluos). */
export function hundredthsToInput(value: number): string {
  const text = centsToDecimalString(cents(value)).replace('.', ',');
  return text.replace(/,00$/, '').replace(/(,\d)0$/, '$1');
}

export function formatPercent(bps: number): string {
  return `${hundredthsToInput(bps)} %`;
}

export function formatQuantity(x100: number): string {
  return hundredthsToInput(x100);
}

/* ------------------------------------------------------------------------------------------------
 * Cálculo en tiempo real al céntimo (mismas reglas que el servidor, vía src/shared/money.ts)
 * ---------------------------------------------------------------------------------------------- */

export interface LiveLine {
  importeBrutoCents: Cents;
  importeDescuentoCents: Cents;
  baseImponibleCents: Cents;
  importeImpuestoCents: Cents;
  totalLineaCents: Cents;
}

export function computeLine(input: DocumentLineInput): LiveLine {
  const bruto = calculateLineTotal(cents(input.precioUnitarioCents), input.cantidadX100);
  const descuento = applyBasisPoints(bruto, basisPoints(input.descuentoBps));
  const base = subtractCents(bruto, descuento);
  const impuesto = applyBasisPoints(base, basisPoints(input.impuestoBps));
  return { importeBrutoCents: bruto, importeDescuentoCents: descuento, baseImponibleCents: base, importeImpuestoCents: impuesto, totalLineaCents: addCents(base, impuesto) };
}

export interface LiveTotals {
  subtotalBrutoCents: Cents;
  totalDescuentoCents: Cents;
  baseImponibleCents: Cents;
  totalImpuestosCents: Cents;
  importeTotalCents: Cents;
  desgloseImpuestos: TaxBreakdownItem[];
  maxDescuentoBps: number;
}

export function computeTotals(inputs: readonly DocumentLineInput[]): LiveTotals {
  let bruto = ZERO_CENTS;
  let descuento = ZERO_CENTS;
  let base = ZERO_CENTS;
  let impuestos = ZERO_CENTS;
  let maxDescuentoBps = 0;
  const porTipo = new Map<number, { base: Cents; impuesto: Cents }>();
  for (const input of inputs) {
    const line = computeLine(input);
    bruto = addCents(bruto, line.importeBrutoCents);
    descuento = addCents(descuento, line.importeDescuentoCents);
    base = addCents(base, line.baseImponibleCents);
    impuestos = addCents(impuestos, line.importeImpuestoCents);
    maxDescuentoBps = Math.max(maxDescuentoBps, input.descuentoBps);
    const current = porTipo.get(input.impuestoBps) ?? { base: ZERO_CENTS, impuesto: ZERO_CENTS };
    porTipo.set(input.impuestoBps, { base: addCents(current.base, line.baseImponibleCents), impuesto: addCents(current.impuesto, line.importeImpuestoCents) });
  }
  return {
    subtotalBrutoCents: bruto,
    totalDescuentoCents: descuento,
    baseImponibleCents: base,
    totalImpuestosCents: impuestos,
    importeTotalCents: addCents(base, impuestos),
    desgloseImpuestos: [...porTipo.entries()]
      .sort(([a], [b]) => a - b)
      .map(([impuestoBps, v]) => ({ impuestoBps, baseImponibleCents: v.base, importeImpuestoCents: v.impuesto })),
    maxDescuentoBps,
  };
}

/** Avisos dinámicos de aprobación previa (FR-49, RB-16) a partir de los umbrales del emisor. */
export function approvalWarnings(
  totals: LiveTotals,
  config: BillingConfigPublic | null,
  options: { divisa: string; vencimientoPersonalizado: boolean },
): string[] {
  if (config === null) return [];
  const warnings: string[] = [];
  if (options.divisa === config.divisaBase && totals.importeTotalCents > config.umbralAprobacionImporteCents) {
    warnings.push(`Importe superior a ${money(config.umbralAprobacionImporteCents, config.divisaBase)}: requerirá aprobación de un Administrador.`);
  }
  const totalPct = BigInt(totals.totalDescuentoCents) * 10_000n > BigInt(totals.subtotalBrutoCents) * BigInt(config.umbralAprobacionDescuentoBps);
  if (totals.maxDescuentoBps > config.umbralAprobacionDescuentoBps || totalPct) {
    warnings.push(`Descuento superior al ${formatPercent(config.umbralAprobacionDescuentoBps)}: requerirá aprobación (descuento extraordinario).`);
  }
  if (options.vencimientoPersonalizado) {
    warnings.push('Vencimiento distinto del plazo pactado con el cliente: requerirá aprobación (RB-21).');
  }
  return warnings;
}

/* ------------------------------------------------------------------------------------------------
 * Presentación de totales y líneas de documentos guardados
 * ---------------------------------------------------------------------------------------------- */

export function TotalsSummary({
  totals,
  divisa,
  equivalencia,
}: {
  totals: {
    subtotalBrutoCents: number;
    totalDescuentoCents: number;
    baseImponibleCents: number;
    totalImpuestosCents: number;
    importeTotalCents: number;
    desgloseImpuestos: readonly TaxBreakdownItem[];
  };
  divisa: string;
  equivalencia?: { cents: number; currency: string; label: string } | null;
}) {
  return (
    <dl className="space-y-1.5 text-sm">
      <div className="flex justify-between gap-4">
        <dt className="text-slate-500">Subtotal bruto</dt>
        <dd className="tabular-nums text-slate-900">{money(totals.subtotalBrutoCents, divisa)}</dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt className="text-slate-500">Descuentos</dt>
        <dd className="tabular-nums text-slate-900">{totals.totalDescuentoCents > 0 ? `− ${money(totals.totalDescuentoCents, divisa)}` : money(0, divisa)}</dd>
      </div>
      <div className="flex justify-between gap-4 border-t border-slate-100 pt-1.5">
        <dt className="text-slate-500">Base imponible</dt>
        <dd className="tabular-nums text-slate-900">{money(totals.baseImponibleCents, divisa)}</dd>
      </div>
      {totals.desgloseImpuestos.map((d) => (
        <div key={d.impuestoBps} className="flex justify-between gap-4 text-xs">
          <dt className="text-slate-500">
            IVA {formatPercent(d.impuestoBps)} sobre {money(d.baseImponibleCents, divisa)}
          </dt>
          <dd className="tabular-nums text-slate-700">{money(d.importeImpuestoCents, divisa)}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4">
        <dt className="text-slate-500">Total impuestos</dt>
        <dd className="tabular-nums text-slate-900">{money(totals.totalImpuestosCents, divisa)}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-4 border-t border-slate-200 pt-2">
        <dt className="font-semibold text-slate-900">Total</dt>
        <dd className="text-xl font-semibold tabular-nums text-slate-900">{money(totals.importeTotalCents, divisa)}</dd>
      </div>
      {equivalencia !== undefined && equivalencia !== null && (
        <div className="flex justify-between gap-4 text-xs">
          <dt className="text-slate-500">{equivalencia.label}</dt>
          <dd className="tabular-nums text-slate-700">{money(equivalencia.cents, equivalencia.currency)}</dd>
        </div>
      )}
    </dl>
  );
}

/** Tabla de líneas guardadas (escritorio) y tarjetas (móvil). */
export function LinesTable({ lines, divisa }: { lines: readonly DocumentLine[]; divisa: string }) {
  return (
    <div>
      <div className="hidden overflow-x-auto md:block">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="py-2 pr-3">Concepto</th>
              <th scope="col" className="px-3 py-2 text-right">Cantidad</th>
              <th scope="col" className="px-3 py-2 text-right">Precio</th>
              <th scope="col" className="px-3 py-2 text-right">Dto.</th>
              <th scope="col" className="px-3 py-2 text-right">IVA</th>
              <th scope="col" className="py-2 pl-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l) => (
              <tr key={l.id}>
                <td className="py-2 pr-3 text-slate-900">{l.descripcion}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(l.cantidadX100)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(l.precioUnitarioCents, divisa)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{l.descuentoBps > 0 ? formatPercent(l.descuentoBps) : '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatPercent(l.impuestoBps)}</td>
                <td className="py-2 pl-3 text-right font-medium tabular-nums text-slate-900">{money(l.totalLineaCents, divisa)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-2 md:hidden">
        {lines.map((l) => (
          <li key={l.id} className="rounded-lg border border-slate-200 p-3 text-sm">
            <p className="font-medium text-slate-900">{l.descripcion}</p>
            <p className="mt-1 text-xs text-slate-500">
              {formatQuantity(l.cantidadX100)} × {money(l.precioUnitarioCents, divisa)}
              {l.descuentoBps > 0 ? ` · Dto. ${formatPercent(l.descuentoBps)}` : ''} · IVA {formatPercent(l.impuestoBps)}
            </p>
            <p className="mt-1 text-right font-semibold tabular-nums">{money(l.totalLineaCents, divisa)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Issues de Zod (validación en cliente) → errores por campo (`lineas.0.descripcion`). */
export function issuesToErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join('.');
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}

/** UUID por intento de operación crítica (cabecera `Idempotency-Key`, NFR-24). */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
