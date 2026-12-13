import { asc, eq, sql, type SQL } from 'drizzle-orm';
import type { LineRecord } from '../../../application/billing/ports';
import type { AppDatabase } from '../client';
import { lineasFactura, type LineaFacturaRow } from '../schema';
import { toD1Statement } from './scope-sql';

/**
 * Sentencias compartidas de `lineas_factura` (factura XOR presupuesto). Las inserciones van condicionadas
 * (`INSERT … SELECT … WHERE guard`) para que, dentro de un lote atómico, no se escriban líneas si la guarda
 * de versión/estado del documento no se cumple. Todos los valores van parametrizados.
 */
export function guardedLineInsert(db: AppDatabase, line: LineRecord, guard: SQL): D1PreparedStatement {
  return toD1Statement(
    db,
    sql`
    INSERT INTO lineas_factura
      (id, factura_id, presupuesto_id, concepto_catalogo_id, orden, descripcion, cantidad_x100, precio_unitario_cents,
       descuento_bps, impuesto_bps, importe_bruto_cents, importe_descuento_cents, base_imponible_cents,
       importe_impuesto_cents, total_linea_cents, created_at)
    SELECT ${line.id}, ${line.facturaId}, ${line.presupuestoId}, ${line.conceptoCatalogoId}, ${line.orden}, ${line.descripcion},
           ${line.cantidadX100}, ${line.precioUnitarioCents}, ${line.descuentoBps}, ${line.impuestoBps}, ${line.importeBrutoCents},
           ${line.importeDescuentoCents}, ${line.baseImponibleCents}, ${line.importeImpuestoCents}, ${line.totalLineaCents}, ${line.createdAt}
    WHERE ${guard}`,
  );
}

export function toLineRecord(row: LineaFacturaRow): LineRecord {
  return { ...row };
}

export async function findLinesBy(db: AppDatabase, column: 'factura' | 'presupuesto', ownerId: string): Promise<LineRecord[]> {
  const target = column === 'factura' ? lineasFactura.facturaId : lineasFactura.presupuestoId;
  const rows = await db.select().from(lineasFactura).where(eq(target, ownerId)).orderBy(asc(lineasFactura.orden), asc(lineasFactura.id));
  return rows.map(toLineRecord);
}
