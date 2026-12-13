import {
  ReportExporterFactory,
  type ExportedReportArtifact,
  type IReportExporter,
  type ReportDataset,
} from '../../domain/reporting/report-types';
import { computeSha256Hex } from '../pdf/pdf-helpers';

/**
 * Exportador concreto de informes a **CSV UTF-8 con BOM** (`NFR-15`) y su creador `CsvExporterFactory`
 * (**Factory Method** — `docs/ARCHITECTURE.md §5.1`).
 *
 * Garantías:
 * - BOM UTF-8 (`0xEF 0xBB 0xBF`) al inicio para preservar tildes, `ñ` y `€` en Excel/LibreOffice.
 * - Delimitador estándar RFC 4180 coma (`,`) y terminación CRLF (`\r\n`).
 * - Protección anti-CSV-injection neutralizando celdas que empiezan por `=`, `+`, `-`, `@`, `\t` o `\r`,
 *   sin alterar números negativos legítimos (`-125,50` o `-125.50`).
 */

const UTF8_BOM = new Uint8Array([0xef, 0xbb, 0xbf]);
const PURE_NEGATIVE_NUMBER = /^-\d+(?:[.,]\d+)?$/;
const FORMULA_TRIGGER_CHARS = new Set(['=', '+', '-', '@', '\t', '\r']);

/** Neutraliza posibles fórmulas maliciosas en hojas de cálculo manteniendo intactos los números negativos legítimos. */
export function neutralizeCsvCell(rawValue: string): string {
  if (rawValue.length === 0) return '';
  const first = rawValue.charAt(0);
  if (FORMULA_TRIGGER_CHARS.has(first) && !PURE_NEGATIVE_NUMBER.test(rawValue.trim())) {
    return `'${rawValue}`;
  }
  return rawValue;
}

/** Escapa una celda según RFC 4180 (comillas dobles cuando contiene coma, comilla doble o salto de línea). */
export function escapeCsvCell(rawValue: string): string {
  const safe = neutralizeCsvCell(rawValue);
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export class CsvReportExporter implements IReportExporter {
  readonly formato = 'CSV' as const;
  readonly mimeType = 'text/csv; charset=utf-8' as const;
  readonly fileExtension = 'csv' as const;

  async export(dataset: ReportDataset): Promise<ExportedReportArtifact> {
    const lines: string[] = [];
    lines.push(dataset.columns.map((col) => escapeCsvCell(col.header)).join(','));

    for (const row of dataset.rows) {
      const cells = dataset.columns.map((col) => escapeCsvCell(row[col.key] ?? ''));
      lines.push(cells.join(','));
    }

    const csvText = `${lines.join('\r\n')}\r\n`;
    const bodyBytes = new TextEncoder().encode(csvText);
    const bytes = new Uint8Array(UTF8_BOM.byteLength + bodyBytes.byteLength);
    bytes.set(UTF8_BOM, 0);
    bytes.set(bodyBytes, UTF8_BOM.byteLength);

    const sha256 = await computeSha256Hex(bytes);

    return {
      formato: this.formato,
      mimeType: this.mimeType,
      fileExtension: this.fileExtension,
      bytes,
      sha256,
    };
  }
}

/** Fábrica concreta para exportación CSV (**Factory Method**). */
export class CsvExporterFactory extends ReportExporterFactory {
  readonly formato = 'CSV' as const;

  createExporter(): IReportExporter {
    return new CsvReportExporter();
  }
}
