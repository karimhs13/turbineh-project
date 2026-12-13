import { buildZipArchive, type ZipEntryInput } from '../../infrastructure/export/zip-archive-builder';
import { UnprocessableEntityError } from '../../shared/errors';
import { addCents, cents, centsToDecimalString, ZERO_CENTS } from '../../shared/money';
import type { FormatoPaqueteGestoria, GestoriaManifest } from '../../shared/schemas/governance';

/**
 * Patrón **Builder** (`PaqueteGestoriaBuilder`) — `FR-37`, `FR-77`, `NFR-14`, `NFR-15`, `A-06`.
 * Construye paso a paso paquetes `.zip` versionados para gestoría externa con:
 * - `facturas.csv` (UTF-8 con BOM)
 * - `rectificativas.csv` (UTF-8 con BOM)
 * - `cobros.csv` (UTF-8 con BOM)
 * - `resumen_gestoria.pdf` (opcional según formato `ZIP_COMPLETO`)
 * - `manifest.json` (con SHA-256 por archivo y totales exactos al céntimo en moneda base)
 */

export interface PeriodoContableInfo {
  id: string;
  codigoPeriodo: string;
  fechaInicio: string;
  fechaFin: string;
}

export interface EmitterSummary {
  nombreEmpresa: string;
  identificacionFiscal: string;
  divisaBase: string;
}

export interface GestoriaFacturaRow {
  id: string;
  numeroFactura: string;
  tipo: string;
  estado: string;
  fechaEmision: string;
  fechaVencimiento: string;
  clienteId: string;
  clienteNombre: string;
  clienteIdFiscal: string;
  categoriaNombre: string | null;
  divisa: string;
  baseImponibleCents: number;
  totalImpuestosCents: number;
  importeTotalCents: number;
  saldoPendienteCents: number;
  monedaBase: string;
  importeTotalMonedaBaseCents: number;
}

export interface GestoriaRectificativaRow {
  id: string;
  numeroRectificativa: string;
  facturaOriginalNumero: string | null;
  tipoRectificacion: string;
  fechaEmision: string;
  clienteNombre: string;
  clienteIdFiscal: string;
  motivo: string;
  divisa: string;
  baseImponibleCents: number;
  totalImpuestosCents: number;
  importeRectificacionCents: number;
  monedaBase: string;
  importeMonedaBaseCents: number;
}

export interface GestoriaCobroRow {
  id: string;
  referenciaTransaccion: string;
  origenPago: string;
  fechaCobro: string;
  clienteNombre: string | null;
  facturaNumero: string | null;
  divisa: string;
  importeAplicadoCents: number;
  monedaBase: string;
  importeAplicadoMonedaBaseCents: number;
  estado: string;
}

export interface BuiltGestoriaPackage {
  zipBytes: Uint8Array;
  sha256: string;
  tamanoBytes: number;
  manifiesto: GestoriaManifest;
  nombreArchivo: string;
  totales: {
    totalFacturas: number;
    totalRectificativas: number;
    totalCobros: number;
    importeFacturadoBaseCents: number;
    importeCobradoBaseCents: number;
    divisaBase: string;
  };
}

export interface IPaqueteGestoriaBuilder {
  setPeriodo(periodo: PeriodoContableInfo, version: number): this;
  setEmisor(emisor: EmitterSummary): this;
  setFormato(formato: FormatoPaqueteGestoria): this;
  withFacturas(facturas: readonly GestoriaFacturaRow[]): this;
  withRectificativas(rectificativas: readonly GestoriaRectificativaRow[]): this;
  withCobros(cobros: readonly GestoriaCobroRow[]): this;
  withResumenPdf(pdfBytes: Uint8Array): this;
  build(generatedAtUtc: string): Promise<BuiltGestoriaPackage>;
}

const UTF8_BOM = '\uFEFF';
const encoder = new TextEncoder();

function escapeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  const text = String(raw);
  if (text.includes(',') || text.includes('"') || text.includes('\n') || text.includes('\r')) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function buildCsvWithBom(headers: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): Uint8Array {
  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return encoder.encode(`${UTF8_BOM}${lines.join('\r\n')}\r\n`);
}

async function sha256BytesHex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class PaqueteGestoriaBuilder implements IPaqueteGestoriaBuilder {
  private periodo: PeriodoContableInfo | null = null;
  private version: number | null = null;
  private emisor: EmitterSummary | null = null;
  private formato: FormatoPaqueteGestoria = 'ZIP_COMPLETO';
  private facturas: readonly GestoriaFacturaRow[] | null = null;
  private rectificativas: readonly GestoriaRectificativaRow[] | null = null;
  private cobros: readonly GestoriaCobroRow[] | null = null;
  private resumenPdfBytes: Uint8Array | null = null;

  constructor(private readonly zipPacker: (entries: readonly ZipEntryInput[]) => Uint8Array = buildZipArchive) {}

  setPeriodo(periodo: PeriodoContableInfo, version: number): this {
    if (!Number.isSafeInteger(version) || version < 1) {
      throw new UnprocessableEntityError('La versión del paquete de gestoría debe ser un entero positivo.');
    }
    this.periodo = periodo;
    this.version = version;
    return this;
  }

  setEmisor(emisor: EmitterSummary): this {
    this.emisor = emisor;
    return this;
  }

  setFormato(formato: FormatoPaqueteGestoria): this {
    this.formato = formato;
    return this;
  }

  withFacturas(facturas: readonly GestoriaFacturaRow[]): this {
    this.facturas = facturas;
    return this;
  }

  withRectificativas(rectificativas: readonly GestoriaRectificativaRow[]): this {
    this.rectificativas = rectificativas;
    return this;
  }

  withCobros(cobros: readonly GestoriaCobroRow[]): this {
    this.cobros = cobros;
    return this;
  }

  withResumenPdf(pdfBytes: Uint8Array): this {
    this.resumenPdfBytes = pdfBytes;
    return this;
  }

  async build(generatedAtUtc: string): Promise<BuiltGestoriaPackage> {
    if (this.periodo === null || this.version === null) {
      throw new UnprocessableEntityError('No se puede construir el paquete de gestoría sin periodo contable ni versión.', {
        details: { rule: 'GESTORIA_BUILDER_MISSING_PERIOD' },
      });
    }
    if (this.emisor === null) {
      throw new UnprocessableEntityError('No se puede construir el paquete de gestoría sin datos del emisor.', {
        details: { rule: 'GESTORIA_BUILDER_MISSING_EMITTER' },
      });
    }
    if (this.facturas === null || this.rectificativas === null || this.cobros === null) {
      throw new UnprocessableEntityError(
        'No se puede construir el paquete de gestoría sin establecer facturas, rectificativas y cobros.',
        { details: { rule: 'GESTORIA_BUILDER_MISSING_DATA' } },
      );
    }
    if (this.formato === 'ZIP_COMPLETO' && this.resumenPdfBytes === null) {
      throw new UnprocessableEntityError(
        'El formato ZIP_COMPLETO requiere incluir resumen_gestoria.pdf antes de construir el paquete.',
        { details: { rule: 'GESTORIA_BUILDER_MISSING_PDF' } },
      );
    }

    const facturasCsv = buildCsvWithBom(
      [
        'id',
        'numero_factura',
        'tipo',
        'estado',
        'fecha_emision',
        'fecha_vencimiento',
        'cliente_id_fiscal',
        'cliente_nombre',
        'categoria',
        'divisa',
        'base_imponible',
        'impuestos',
        'importe_total',
        'saldo_pendiente',
        'moneda_base',
        'importe_total_moneda_base',
      ],
      this.facturas.map((f) => [
        f.id,
        f.numeroFactura,
        f.tipo,
        f.estado,
        f.fechaEmision,
        f.fechaVencimiento,
        f.clienteIdFiscal,
        f.clienteNombre,
        f.categoriaNombre ?? '',
        f.divisa,
        centsToDecimalString(cents(f.baseImponibleCents)),
        centsToDecimalString(cents(f.totalImpuestosCents)),
        centsToDecimalString(cents(f.importeTotalCents)),
        centsToDecimalString(cents(f.saldoPendienteCents)),
        f.monedaBase,
        centsToDecimalString(cents(f.importeTotalMonedaBaseCents)),
      ]),
    );

    const rectificativasCsv = buildCsvWithBom(
      [
        'id',
        'numero_rectificativa',
        'factura_original_numero',
        'tipo_rectificacion',
        'fecha_emision',
        'cliente_id_fiscal',
        'cliente_nombre',
        'motivo',
        'divisa',
        'base_imponible',
        'impuestos',
        'importe_rectificacion',
        'moneda_base',
        'importe_moneda_base',
      ],
      this.rectificativas.map((r) => [
        r.id,
        r.numeroRectificativa,
        r.facturaOriginalNumero ?? '',
        r.tipoRectificacion,
        r.fechaEmision,
        r.clienteIdFiscal,
        r.clienteNombre,
        r.motivo,
        r.divisa,
        centsToDecimalString(cents(r.baseImponibleCents)),
        centsToDecimalString(cents(r.totalImpuestosCents)),
        centsToDecimalString(cents(r.importeRectificacionCents)),
        r.monedaBase,
        centsToDecimalString(cents(r.importeMonedaBaseCents)),
      ]),
    );

    const cobrosCsv = buildCsvWithBom(
      [
        'id',
        'referencia_transaccion',
        'origen_pago',
        'fecha_cobro',
        'cliente_nombre',
        'factura_numero',
        'divisa',
        'importe_aplicado',
        'moneda_base',
        'importe_aplicado_moneda_base',
        'estado',
      ],
      this.cobros.map((c) => [
        c.id,
        c.referenciaTransaccion,
        c.origenPago,
        c.fechaCobro,
        c.clienteNombre ?? '',
        c.facturaNumero ?? '',
        c.divisa,
        centsToDecimalString(cents(c.importeAplicadoCents)),
        c.monedaBase,
        centsToDecimalString(cents(c.importeAplicadoMonedaBaseCents)),
        c.estado,
      ]),
    );

    // Cálculo exacto al céntimo entero (Invariante #1)
    let importeFacturadoBase = ZERO_CENTS;
    for (const f of this.facturas) {
      importeFacturadoBase = addCents(importeFacturadoBase, cents(f.importeTotalMonedaBaseCents));
    }
    let importeCobradoBase = ZERO_CENTS;
    for (const c of this.cobros) {
      importeCobradoBase = addCents(importeCobradoBase, cents(c.importeAplicadoMonedaBaseCents));
    }

    const totales = {
      totalFacturas: this.facturas.length,
      totalRectificativas: this.rectificativas.length,
      totalCobros: this.cobros.length,
      importeFacturadoBaseCents: Number(importeFacturadoBase),
      importeCobradoBaseCents: Number(importeCobradoBase),
      divisaBase: this.emisor.divisaBase,
    };

    const contentFiles: Array<{ nombre: string; mimeType: string; bytes: Uint8Array }> = [
      { nombre: 'facturas.csv', mimeType: 'text/csv; charset=utf-8', bytes: facturasCsv },
      { nombre: 'rectificativas.csv', mimeType: 'text/csv; charset=utf-8', bytes: rectificativasCsv },
      { nombre: 'cobros.csv', mimeType: 'text/csv; charset=utf-8', bytes: cobrosCsv },
    ];
    if (this.resumenPdfBytes !== null) {
      contentFiles.push({
        nombre: 'resumen_gestoria.pdf',
        mimeType: 'application/pdf',
        bytes: this.resumenPdfBytes,
      });
    }

    const archivosManifiesto = await Promise.all(
      contentFiles.map(async (f) => ({
        nombre: f.nombre,
        mimeType: f.mimeType,
        tamanoBytes: f.bytes.byteLength,
        sha256: await sha256BytesHex(f.bytes),
      })),
    );

    const manifiesto: GestoriaManifest = {
      periodoId: this.periodo.id,
      codigoPeriodo: this.periodo.codigoPeriodo,
      periodoInicio: this.periodo.fechaInicio,
      periodoFin: this.periodo.fechaFin,
      version: this.version,
      formato: this.formato,
      generadoEnUtc: generatedAtUtc,
      emisor: {
        nombreEmpresa: this.emisor.nombreEmpresa,
        identificacionFiscal: this.emisor.identificacionFiscal,
        divisaBase: this.emisor.divisaBase,
      },
      totales,
      archivos: archivosManifiesto,
    };

    const manifestBytes = encoder.encode(`${JSON.stringify(manifiesto, null, 2)}\n`);

    const zipEntries: ZipEntryInput[] = [
      { name: 'manifest.json', content: manifestBytes, modifiedAtUtc: generatedAtUtc },
      ...contentFiles.map((f) => ({
        name: f.nombre,
        content: f.bytes,
        modifiedAtUtc: generatedAtUtc,
      })),
    ];

    const zipBytes = this.zipPacker(zipEntries);
    const sha256 = await sha256BytesHex(zipBytes);
    const nombreArchivo = `gestoria_${this.periodo.codigoPeriodo}_v${this.version}.zip`;

    return {
      zipBytes,
      sha256,
      tamanoBytes: zipBytes.byteLength,
      manifiesto,
      nombreArchivo,
      totales,
    };
  }
}
