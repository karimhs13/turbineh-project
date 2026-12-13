import type { UtcIsoString } from '../../shared/datetime';
import type { AlcanceReporting, FormatoInforme, TipoInforme } from '../../shared/reporting';

/**
 * Contratos puros de exportación de informes y patrón **Factory Method** (`docs/ARCHITECTURE.md §5.1`).
 * Desacopla la generación de informes (`ReportGenerationTemplate`) de los formatos concretos (`CSV`, `PDF`),
 * cumpliendo el Principio Abierto/Cerrado (OCP).
 */

export interface ReportColumn {
  readonly key: string;
  readonly header: string;
  readonly align?: 'left' | 'right';
}

export interface ReportSummaryMetric {
  readonly label: string;
  readonly value: string;
}

export interface ReportDataset {
  readonly reportId: string;
  readonly tipoInforme: TipoInforme;
  readonly titulo: string;
  readonly subtitulo: string;
  readonly generatedAtUtc: UtcIsoString;
  readonly generatedByEmail: string;
  readonly alcance: AlcanceReporting;
  readonly monedaBase: string;
  readonly filtrosAplicados: Record<string, unknown>;
  readonly columns: readonly ReportColumn[];
  readonly rows: readonly Record<string, string>[];
  readonly summary: readonly ReportSummaryMetric[];
}

export interface ExportedReportArtifact {
  readonly formato: FormatoInforme;
  readonly mimeType: string;
  readonly fileExtension: 'csv' | 'pdf';
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

export interface IReportExporter {
  readonly formato: FormatoInforme;
  readonly mimeType: string;
  readonly fileExtension: 'csv' | 'pdf';
  export(dataset: ReportDataset): Promise<ExportedReportArtifact>;
}

/** Creador abstracto del patrón Factory Method (`docs/ARCHITECTURE.md §5.1`). */
export abstract class ReportExporterFactory {
  abstract readonly formato: FormatoInforme;
  abstract createExporter(): IReportExporter;

  async generate(dataset: ReportDataset): Promise<ExportedReportArtifact> {
    const exporter = this.createExporter();
    return exporter.export(dataset);
  }
}
