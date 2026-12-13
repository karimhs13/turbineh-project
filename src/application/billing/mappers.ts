import { Factura } from '../../domain/billing/factura';
import type { CalculatedLine, TaxBreakdownEntry } from '../../domain/billing/line-calculator';
import { calculateDocumentTotals } from '../../domain/billing/line-calculator';
import { basisPoints, cents } from '../../shared/money';
import type { FiscalEmissionSnapshot, InvoiceSummary } from '../../shared/schemas/invoices';
import { FiscalEmissionSnapshotSchema } from '../../shared/schemas/invoices';
import type { DocumentLine, QuoteSummary, TaxBreakdownItem } from '../../shared/schemas/quotes';
import type { AccesoVia } from '../../shared/schemas/clients';
import type { InvoiceRecord, InvoiceView, LineRecord, QuoteView } from './ports';

/** Reconstruye la entidad de dominio (patrón State) a partir del registro persistido. */
export function toFacturaEntity(record: InvoiceRecord, overrides: { requiereAprobacion?: boolean } = {}): Factura {
  return new Factura({
    id: record.id,
    estado: record.estado,
    estadoEntrega: record.estadoEntrega,
    numeroFactura: record.numeroFactura,
    requiereAprobacion: overrides.requiereAprobacion ?? record.requiereAprobacion,
    fechaEmision: record.fechaEmision,
    fechaVencimiento: record.fechaVencimiento,
    importeTotalCents: record.importeTotalCents,
    saldoPendienteCents: record.saldoPendienteCents,
    motivoEstado: record.motivoEstado,
    aprobacionSolicitadaPorUsuarioId: record.aprobacionSolicitadaPorUsuarioId,
    aprobadoPorUsuarioId: record.aprobadoPorUsuarioId,
  });
}

/** Línea calculada (dominio) → registro persistible de `lineas_factura` (XOR factura / presupuesto). */
export function toLineRecords(
  lines: readonly CalculatedLine[],
  owner: { facturaId: string } | { presupuestoId: string },
  now: string,
  newId: () => string,
): LineRecord[] {
  return lines.map((l) => ({
    id: newId(),
    facturaId: 'facturaId' in owner ? owner.facturaId : null,
    presupuestoId: 'presupuestoId' in owner ? owner.presupuestoId : null,
    conceptoCatalogoId: l.conceptoCatalogoId,
    orden: l.orden,
    descripcion: l.descripcion,
    cantidadX100: l.cantidadX100,
    precioUnitarioCents: l.precioUnitarioCents,
    descuentoBps: l.descuentoBps,
    impuestoBps: l.impuestoBps,
    importeBrutoCents: l.importeBrutoCents,
    importeDescuentoCents: l.importeDescuentoCents,
    baseImponibleCents: l.baseImponibleCents,
    importeImpuestoCents: l.importeImpuestoCents,
    totalLineaCents: l.totalLineaCents,
    createdAt: now,
  }));
}

/** Registro persistido → entrada reutilizable por el motor de cálculo (conversión o edición parcial). */
export function lineRecordToInput(l: LineRecord) {
  return {
    conceptoCatalogoId: l.conceptoCatalogoId,
    descripcion: l.descripcion,
    cantidadX100: l.cantidadX100,
    precioUnitarioCents: l.precioUnitarioCents,
    descuentoBps: l.descuentoBps,
    impuestoBps: l.impuestoBps,
  };
}

/** Registro persistido → línea calculada (para reconstruir desglose y descuentos máximos). */
export function lineRecordToCalculated(l: LineRecord): CalculatedLine {
  return {
    orden: l.orden,
    conceptoCatalogoId: l.conceptoCatalogoId,
    descripcion: l.descripcion,
    cantidadX100: l.cantidadX100,
    precioUnitarioCents: cents(l.precioUnitarioCents),
    descuentoBps: basisPoints(l.descuentoBps),
    impuestoBps: basisPoints(l.impuestoBps),
    importeBrutoCents: cents(l.importeBrutoCents),
    importeDescuentoCents: cents(l.importeDescuentoCents),
    baseImponibleCents: cents(l.baseImponibleCents),
    importeImpuestoCents: cents(l.importeImpuestoCents),
    totalLineaCents: cents(l.totalLineaCents),
  };
}

export function toLineDto(l: LineRecord): DocumentLine {
  return {
    id: l.id,
    orden: l.orden,
    conceptoCatalogoId: l.conceptoCatalogoId,
    descripcion: l.descripcion,
    cantidadX100: l.cantidadX100,
    precioUnitarioCents: l.precioUnitarioCents,
    descuentoBps: l.descuentoBps,
    impuestoBps: l.impuestoBps,
    importeBrutoCents: l.importeBrutoCents,
    importeDescuentoCents: l.importeDescuentoCents,
    baseImponibleCents: l.baseImponibleCents,
    importeImpuestoCents: l.importeImpuestoCents,
    totalLineaCents: l.totalLineaCents,
  };
}

export function toTaxBreakdownDto(entries: readonly TaxBreakdownEntry[]): TaxBreakdownItem[] {
  return entries.map((e) => ({ impuestoBps: e.impuestoBps, baseImponibleCents: e.baseImponibleCents, importeImpuestoCents: e.importeImpuestoCents }));
}

/** Desglose y descuento máximo recalculados de forma determinista a partir de las líneas guardadas. */
export function totalsFromLines(lines: readonly LineRecord[]) {
  return calculateDocumentTotals(lines.map(lineRecordToCalculated));
}

/** Snapshot fiscal persistido (JSON) → DTO validado; `null` si no existe. */
export function parseFiscalSnapshot(json: string | null): FiscalEmissionSnapshot | null {
  if (json === null) return null;
  const parsed = FiscalEmissionSnapshotSchema.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : null;
}

/** Nombre de categoría a mostrar: congelado si la factura tiene número oficial (NFR-17); vivo en pre-emisión. */
export function displayCategoryName(view: InvoiceView): string | null {
  return view.numeroFactura !== null ? view.categoriaNombreSnapshot : (view.categoriaNombreActual ?? view.categoriaNombreSnapshot);
}

export function toInvoiceSummary(view: InvoiceView, accesoVia: AccesoVia): InvoiceSummary {
  return {
    id: view.id,
    numeroFactura: view.numeroFactura,
    clienteId: view.clienteId,
    clienteNombre: view.clienteNombre,
    clienteSector: view.clienteSector,
    tipo: view.tipo,
    estado: view.estado,
    estadoEntrega: view.estadoEntrega,
    fechaEmision: view.fechaEmision,
    fechaVencimiento: view.fechaVencimiento,
    categoriaNombre: displayCategoryName(view),
    divisa: view.divisa,
    importeTotalCents: view.importeTotalCents,
    saldoPendienteCents: view.saldoPendienteCents,
    importeTotalMonedaBaseCents: view.importeTotalMonedaBaseCents,
    monedaBase: view.monedaBaseSnapshot,
    requiereAprobacion: view.requiereAprobacion,
    accesoVia,
    version: view.version,
    createdAt: view.createdAt,
    updatedAt: view.updatedAt,
  };
}

export function toQuoteSummary(view: QuoteView, accesoVia: AccesoVia, caducadoPorFecha: boolean): QuoteSummary {
  return {
    id: view.id,
    numeroPresupuesto: view.numeroPresupuesto,
    clienteId: view.clienteId,
    clienteNombre: view.clienteNombre,
    estado: view.estado,
    fechaCreacion: view.fechaCreacion,
    fechaValidez: view.fechaValidez,
    divisa: view.divisa,
    importeTotalCents: view.importeTotalCents,
    caducadoPorFecha,
    facturaConvertidaId: view.facturaConvertidaId,
    facturaConvertidaNumero: view.facturaConvertidaNumero,
    accesoVia,
    version: view.version,
    updatedAt: view.updatedAt,
  };
}
