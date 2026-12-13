import type { ReportExporterFactory } from '../../domain/reporting/report-types';
import { UnprocessableEntityError } from '../../shared/errors';
import type { FormatoInforme } from '../../shared/reporting';

/**
 * Registro extensible (OCP) de fábricas `ReportExporterFactory` (**Factory Method**).
 * Permite resolver `CSV` → `CsvExporterFactory` y `PDF` → `PdfExporterFactory` sin `switch`
 * en la capa de aplicación.
 */
export class ReportExporterFactoryRegistry {
  private readonly factories = new Map<FormatoInforme, ReportExporterFactory>();

  constructor(factories: readonly ReportExporterFactory[]) {
    for (const factory of factories) {
      this.factories.set(factory.formato, factory);
    }
  }

  getFactory(formato: FormatoInforme): ReportExporterFactory {
    const factory = this.factories.get(formato);
    if (factory === undefined) {
      throw new UnprocessableEntityError(`No existe un exportador registrado para el formato "${formato}".`);
    }
    return factory;
  }

  listSupportedFormats(): FormatoInforme[] {
    return [...this.factories.keys()];
  }
}
