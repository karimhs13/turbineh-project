import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { ReportDataset } from '../../../src/domain/reporting/report-types';
import {
  assertTempReportR2Key,
  buildTempReportR2Key,
  calculateTempReportExpiresAt,
} from '../../../src/domain/reporting/temp-report-policy';
import { CsvExporterFactory } from '../../../src/infrastructure/export/csv-report-exporter';
import { PdfExporterFactory } from '../../../src/infrastructure/export/pdf-report-exporter';
import { ReportExporterFactoryRegistry } from '../../../src/infrastructure/export/report-exporter-registry';
import { parseUtcIso } from '../../../src/shared/datetime';

function sampleDataset(rowCount = 3): ReportDataset {
  const rows: Record<string, string>[] = [];
  for (let i = 0; i < rowCount; i += 1) {
    rows.push({
      cliente: i === 0 ? 'Energía Española, S.L. "Ñandú"' : `Cliente Demo ${i + 1} — Málaga`,
      formula: i === 0 ? '=SUM(A1:A5)' : i === 1 ? '+CMD|test' : i === 2 ? '@HYPERLINK("x")' : '-1+1',
      importe: i === 0 ? '-125,50' : '1250,00 €',
      nota: i === 0 ? 'Línea 1\nLínea 2 con áéíóú ñ' : 'Sin incidencias',
    });
  }
  return {
    reportId: '11111111-1111-4111-8111-111111111111',
    tipoInforme: 'FACTURAS',
    titulo: 'Informe de Facturas — Prueba',
    subtitulo: 'Exportación verificada en moneda base',
    generatedAtUtc: parseUtcIso('2026-12-11T10:00:00.000Z'),
    generatedByEmail: 'admin@turbineh.com',
    alcance: 'GLOBAL',
    monedaBase: 'EUR',
    filtrosAplicados: { desde: '2026-12-01', hasta: '2026-12-31' },
    columns: [
      { key: 'cliente', header: 'Cliente', align: 'left' },
      { key: 'formula', header: 'Campo libre', align: 'left' },
      { key: 'importe', header: 'Importe', align: 'right' },
      { key: 'nota', header: 'Observaciones', align: 'left' },
    ],
    rows,
    summary: [
      { label: 'Registros', value: String(rowCount) },
      { label: 'Moneda base', value: 'EUR' },
    ],
  };
}

describe('SLICE-11 — Exportadores (Factory Method CSV/PDF) y política de temporales R2', () => {
  it('CsvExporterFactory genera BOM UTF-8, conserva tildes/ñ/€, escapa RFC 4180 y neutraliza fórmulas sin alterar negativos', async () => {
    const factory = new CsvExporterFactory();
    const dataset = sampleDataset(4);
    const artifact = await factory.generate(dataset);

    expect(artifact.formato).toBe('CSV');
    expect(artifact.mimeType).toBe('text/csv; charset=utf-8');
    expect(artifact.fileExtension).toBe('csv');
    expect(artifact.sha256).toMatch(/^[0-9a-f]{64}$/);
    // BOM UTF-8: 0xEF 0xBB 0xBF
    expect(Array.from(artifact.bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);

    const text = new TextDecoder('utf-8').decode(artifact.bytes.slice(3));
    expect(text).toContain('Energía Española, S.L. ""Ñandú""');
    expect(text).toContain('áéíóú ñ');
    expect(text).toContain('1250,00 €');
    // Neutralización anti-CSV-injection
    expect(text).toContain("'=SUM(A1:A5)");
    expect(text).toContain("'+CMD|test");
    expect(text).toContain(`"'@HYPERLINK(""x"")"` );
    expect(text).toContain("'-1+1");
    // Número negativo legítimo preservado intacto (sin prefijo apóstrofo)
    expect(text).toContain('"-125,50"');
    expect(text).not.toContain("'-125,50");
  });

  it('PdfExporterFactory genera PDF estándar parseable con pdf-lib, multipágina (>=40 filas) y sha256 determinista', async () => {
    const factory = new PdfExporterFactory();
    const dataset = sampleDataset(45);

    const first = await factory.generate(dataset);
    const second = await factory.generate(dataset);

    expect(first.formato).toBe('PDF');
    expect(first.mimeType).toBe('application/pdf');
    expect(first.fileExtension).toBe('pdf');
    expect(new TextDecoder('ascii').decode(first.bytes.slice(0, 5))).toBe('%PDF-');
    expect(first.sha256).toBe(second.sha256);

    const parsed = await PDFDocument.load(first.bytes);
    expect(parsed.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it('ReportExporterFactoryRegistry resuelve CSV y PDF sin condicionales en consumidores (OCP)', () => {
    const registry = new ReportExporterFactoryRegistry([new CsvExporterFactory(), new PdfExporterFactory()]);
    expect(registry.listSupportedFormats()).toEqual(['CSV', 'PDF']);
    expect(registry.getFactory('CSV')).toBeInstanceOf(CsvExporterFactory);
    expect(registry.getFactory('PDF')).toBeInstanceOf(PdfExporterFactory);
  });

  it('temp-report-policy valida estrictamente prefijo tmp/reports/ y rechaza rutas legales o path traversal (NFR-26)', () => {
    const key = buildTempReportR2Key('11111111-1111-4111-8111-111111111111', 'csv');
    expect(key).toBe('tmp/reports/11111111-1111-4111-8111-111111111111.csv');
    expect(assertTempReportR2Key(key)).toBe(key);

    expect(() => assertTempReportR2Key('invoices/2026/FAC/1.pdf')).toThrow();
    expect(() => assertTempReportR2Key('attachments/FACTURA/1/doc.pdf')).toThrow();
    expect(() => assertTempReportR2Key('gestoria/2026-12/v1.zip')).toThrow();
    expect(() => assertTempReportR2Key('backups/2026-12-11/backup.json.gz')).toThrow();
    expect(() => assertTempReportR2Key('tmp/reports/../invoices/1.pdf')).toThrow();
    expect(() => assertTempReportR2Key('tmp/reports/evil.exe')).toThrow();

    const expires = calculateTempReportExpiresAt(parseUtcIso('2026-12-11T10:00:00.000Z'), 24);
    expect(expires).toBe('2026-12-12T10:00:00.000Z');
  });
});
