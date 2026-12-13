import { useId } from 'react';
import type { ConceptoCatalogoPublic } from '../../../shared/schemas/billing-catalog';
import type { DocumentLine, DocumentLineInput } from '../../../shared/schemas/quotes';
import { Button, INPUT_CLASS } from '../../components/ui';
import { centsToInput, parseMoneyInput } from '../subscriptions/subscriptionUi';
import { computeLine, hundredthsToInput, money, parsePercentInput, parseQuantityInput } from './billingUi';

/** Línea en edición: los importes se escriben como texto y se convierten a enteros sin coma flotante. */
export interface LineDraft {
  key: string;
  conceptoCatalogoId: string | null;
  descripcion: string;
  cantidad: string;
  precio: string;
  descuento: string;
  impuesto: string;
}

let lineCounter = 0;
function newKey(): string {
  lineCounter += 1;
  return `l-${Date.now().toString(36)}-${lineCounter}`;
}

export function emptyLine(): LineDraft {
  return { key: newKey(), conceptoCatalogoId: null, descripcion: '', cantidad: '1', precio: '', descuento: '0', impuesto: '21' };
}

export function lineFromConcept(c: ConceptoCatalogoPublic): LineDraft {
  return {
    key: newKey(),
    conceptoCatalogoId: c.id,
    descripcion: c.nombre,
    cantidad: '1',
    precio: centsToInput(c.precioBaseCents),
    descuento: '0',
    impuesto: hundredthsToInput(c.impuestoDefectoBps),
  };
}

export function lineFromDocument(l: DocumentLine): LineDraft {
  return {
    key: newKey(),
    conceptoCatalogoId: l.conceptoCatalogoId,
    descripcion: l.descripcion,
    cantidad: hundredthsToInput(l.cantidadX100),
    precio: centsToInput(l.precioUnitarioCents),
    descuento: hundredthsToInput(l.descuentoBps),
    impuesto: hundredthsToInput(l.impuestoBps),
  };
}

export type LineErrors = Partial<Record<'descripcion' | 'cantidad' | 'precio' | 'descuento' | 'impuesto', string>>;

/** Convierte una línea editada al contrato `DocumentLineInput`; devuelve errores por campo (sin borrar datos). */
export function toLineInput(line: LineDraft): { input: DocumentLineInput | null; errors: LineErrors } {
  const errors: LineErrors = {};
  const cantidadX100 = parseQuantityInput(line.cantidad);
  const precioUnitarioCents = parseMoneyInput(line.precio);
  const descuentoBps = parsePercentInput(line.descuento);
  const impuestoBps = parsePercentInput(line.impuesto);
  if (line.descripcion.trim().length < 2) errors.descripcion = 'La descripción de la línea es obligatoria.';
  if (cantidadX100 === null) errors.cantidad = 'Cantidad mayor que cero con hasta 2 decimales.';
  if (precioUnitarioCents === null) errors.precio = 'Precio no negativo con hasta 2 decimales.';
  if (descuentoBps === null) errors.descuento = 'Descuento entre 0 % y 100 %.';
  if (impuestoBps === null) errors.impuesto = 'Impuesto entre 0 % y 100 %.';
  if (cantidadX100 === null || precioUnitarioCents === null || descuentoBps === null || impuestoBps === null || errors.descripcion !== undefined) {
    return { input: null, errors };
  }
  return {
    input: { conceptoCatalogoId: line.conceptoCatalogoId, descripcion: line.descripcion.trim(), cantidadX100, precioUnitarioCents, descuentoBps, impuestoBps },
    errors,
  };
}

function NumberCell({
  label,
  value,
  onChange,
  error,
  disabled,
  suffix,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  disabled: boolean;
  suffix?: string;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-slate-600">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          inputMode="decimal"
          value={value}
          disabled={disabled}
          aria-invalid={error !== undefined}
          aria-describedby={error !== undefined ? `${id}-err` : undefined}
          onChange={(e) => onChange(e.target.value)}
          className={`${INPUT_CLASS} text-right tabular-nums ${suffix ? 'pr-7' : ''}`}
        />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-slate-400">{suffix}</span>}
      </div>
      {error !== undefined && (
        <p id={`${id}-err`} className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Editor de líneas reutilizable por facturas y presupuestos (FR-57): inserción desde el catálogo de conceptos
 * (ajustable libremente), cantidades con 2 decimales, descuento e IVA en %, y total de línea calculado al céntimo.
 */
export default function LineItemsEditor({
  lines,
  onChange,
  concepts,
  divisa,
  disabled = false,
  serverErrors = {},
  showErrors,
}: {
  lines: LineDraft[];
  onChange: (lines: LineDraft[]) => void;
  concepts: readonly ConceptoCatalogoPublic[];
  divisa: string;
  disabled?: boolean;
  serverErrors?: Record<string, string>;
  showErrors: boolean;
}) {
  const update = (key: string, patch: Partial<LineDraft>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: string) => onChange(lines.filter((l) => l.key !== key));
  const activeConcepts = concepts.filter((c) => c.activo);

  return (
    <div className="space-y-3">
      {lines.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 px-3 py-4 text-center text-sm text-slate-500">Añada al menos una línea.</p>}
      <ol className="space-y-3">
        {lines.map((line, index) => {
          const { input, errors } = toLineInput(line);
          const visible = showErrors ? errors : {};
          const descError = visible.descripcion ?? serverErrors[`lineas.${index}.descripcion`];
          const live = input === null ? null : computeLine(input);
          const concept = line.conceptoCatalogoId === null ? null : concepts.find((c) => c.id === line.conceptoCatalogoId);
          return (
            <li key={line.key} className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Línea {index + 1}
                  {concept ? <span className="ml-2 font-mono normal-case text-slate-400">{concept.codigo}</span> : null}
                </span>
                <button
                  type="button"
                  onClick={() => remove(line.key)}
                  disabled={disabled}
                  className="rounded-md px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                  aria-label={`Quitar la línea ${index + 1}`}
                >
                  Quitar
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-12">
                <div className="col-span-2 space-y-1 sm:col-span-12">
                  <label className="block text-xs font-medium text-slate-600" htmlFor={`${line.key}-desc`}>
                    Descripción
                  </label>
                  <input
                    id={`${line.key}-desc`}
                    value={line.descripcion}
                    disabled={disabled}
                    aria-invalid={descError !== undefined}
                    onChange={(e) => update(line.key, { descripcion: e.target.value })}
                    className={INPUT_CLASS}
                    maxLength={300}
                  />
                  {descError !== undefined && <p className="text-xs text-red-600">{descError}</p>}
                </div>
                <div className="sm:col-span-2">
                  <NumberCell label="Cantidad" value={line.cantidad} onChange={(v) => update(line.key, { cantidad: v })} error={visible.cantidad} disabled={disabled} />
                </div>
                <div className="sm:col-span-3">
                  <NumberCell label={`Precio (${divisa})`} value={line.precio} onChange={(v) => update(line.key, { precio: v })} error={visible.precio} disabled={disabled} />
                </div>
                <div className="sm:col-span-2">
                  <NumberCell label="Dto." value={line.descuento} onChange={(v) => update(line.key, { descuento: v })} error={visible.descuento} disabled={disabled} suffix="%" />
                </div>
                <div className="sm:col-span-2">
                  <NumberCell label="IVA" value={line.impuesto} onChange={(v) => update(line.key, { impuesto: v })} error={visible.impuesto} disabled={disabled} suffix="%" />
                </div>
                <div className="col-span-2 flex items-end justify-end sm:col-span-3">
                  <p className="text-right">
                    <span className="block text-xs text-slate-500">Total línea</span>
                    <span className="text-base font-semibold tabular-nums text-slate-900">{live === null ? '—' : money(live.totalLineaCents, divisa)}</span>
                  </p>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="sr-only" htmlFor="concept-picker">
          Añadir línea desde el catálogo
        </label>
        <select
          id="concept-picker"
          value=""
          disabled={disabled || activeConcepts.length === 0}
          onChange={(e) => {
            const concept = activeConcepts.find((c) => c.id === e.target.value);
            if (concept !== undefined) onChange([...lines, lineFromConcept(concept)]);
          }}
          className={`${INPUT_CLASS} sm:max-w-sm`}
        >
          <option value="">{activeConcepts.length === 0 ? 'Sin conceptos activos en el catálogo' : 'Añadir desde el catálogo de conceptos…'}</option>
          {activeConcepts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.codigo} — {c.nombre} ({money(c.precioBaseCents, c.divisa)})
            </option>
          ))}
        </select>
        <Button variant="secondary" onClick={() => onChange([...lines, emptyLine()])} disabled={disabled}>
          Añadir línea libre
        </Button>
      </div>
    </div>
  );
}
