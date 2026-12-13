import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { FiscalEmissionSnapshot } from '../../src/domain/billing/fiscal-snapshot';
import { CreditNotePdfGenerator } from '../../src/infrastructure/pdf/credit-note-pdf-generator';
import { InvoicePdfGenerator } from '../../src/infrastructure/pdf/invoice-pdf-generator';

const SAMPLE_SNAPSHOT: FiscalEmissionSnapshot = {
  version: 1,
  generadoEn: '2026-12-10T10:00:00.000Z',
  emisor: {
    nombreEmpresa: 'TurbineH Energía y Servicios S.L.',
    identificacionFiscal: 'B-29999999',
    direccionFiscal: 'Parque Tecnológico de Andalucía, Calle Ficticia 100',
    codigoPostal: '29590',
    ciudad: 'Málaga',
    pais: 'ES',
    emailContacto: 'facturacion@turbineh.com',
    telefonoContacto: '+34951000100',
  },
  receptor: {
    clienteId: 'cli-1',
    nombreComercial: 'Norte Solar Energía S.L.',
    razonSocial: 'Norte Solar Energía S.L.',
    idFiscal: 'B-29000101',
    direccionFiscal: 'Calle de la Energía 12, Polígono Ficticio',
    codigoPostal: '29001',
    ciudad: 'Málaga',
    pais: 'ES',
    divisa: 'EUR',
  },
};

function assertPdfHeader(bytes: Uint8Array) {
  const header = new TextDecoder().decode(bytes.slice(0, 5));
  expect(header).toBe('%PDF-');
}

describe('pdf-generators — InvoicePdfGenerator y CreditNotePdfGenerator con pdf-lib (FR-08, FR-58, NFR-14)', () => {
  const invoiceGen = new InvoicePdfGenerator();
  const creditNoteGen = new CreditNotePdfGenerator();

  it('genera un PDF legal estándar recargable con caracteres españoles (á é í ó ú ñ Ñ €) y caracteres fuera de WinAnsi sin lanzar', async () => {
    const bytes = await invoiceGen.generate({
      esBorrador: false,
      numeroFactura: 'FAC-2026-000001',
      fechaEmision: '2026-12-10',
      fechaVencimiento: '2027-01-09',
      categoriaNombre: 'Consultoría técnica',
      centroCosteNombre: 'Planta Fotovoltaica Axarquía',
      divisa: 'EUR',
      monedaBase: 'EUR',
      tasaCambioMicros: 1_000_000,
      importeTotalMonedaBaseCents: 163_350,
      snapshot: SAMPLE_SNAPSHOT,
      lineas: [
        {
          orden: 1,
          descripcion: 'Revisión técnica á é í ó ú ñ Ñ € — “Comillas” … 🚀 日本語',
          cantidadX100: 300,
          precioUnitarioCents: 45_000,
          descuentoBps: 0,
          impuestoBps: 2100,
          baseImponibleCents: 135_000,
          importeImpuestoCents: 28_350,
          totalLineaCents: 163_350,
        },
      ],
      subtotalBrutoCents: 135_000,
      totalDescuentoCents: 0,
      baseImponibleCents: 135_000,
      totalImpuestosCents: 28_350,
      importeTotalCents: 163_350,
      desgloseImpuestos: [{ impuestoBps: 2100, baseImponibleCents: 135_000, importeImpuestoCents: 28_350 }],
      notas: 'Pago por transferencia bancaria — 30 días.',
    });

    assertPdfHeader(bytes);
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it('genera múltiples páginas automáticamente cuando la factura tiene 35 líneas', async () => {
    const lineas = Array.from({ length: 35 }, (_, idx) => ({
      orden: idx + 1,
      descripcion: `Servicio de mantenimiento preventivo en aerogenerador #${idx + 1} con revisión de sensores`,
      cantidadX100: 100,
      precioUnitarioCents: 10_000,
      descuentoBps: 0,
      impuestoBps: 2100,
      baseImponibleCents: 10_000,
      importeImpuestoCents: 2_100,
      totalLineaCents: 12_100,
    }));

    const bytes = await invoiceGen.generate({
      esBorrador: false,
      numeroFactura: 'FAC-2026-000099',
      fechaEmision: '2026-12-10',
      fechaVencimiento: '2027-01-09',
      divisa: 'EUR',
      snapshot: SAMPLE_SNAPSHOT,
      lineas,
      subtotalBrutoCents: 350_000,
      totalDescuentoCents: 0,
      baseImponibleCents: 350_000,
      totalImpuestosCents: 73_500,
      importeTotalCents: 423_500,
      desgloseImpuestos: [{ impuestoBps: 2100, baseImponibleCents: 350_000, importeImpuestoCents: 73_500 }],
    });

    assertPdfHeader(bytes);
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it('en modo borrador (esBorrador: true) genera PDF válido sin exigir numeroFactura y distinto al legal', async () => {
    const baseInput = {
      fechaEmision: '2026-12-10',
      fechaVencimiento: '2027-01-09',
      divisa: 'EUR',
      snapshot: SAMPLE_SNAPSHOT,
      lineas: [
        {
          orden: 1,
          descripcion: 'Auditoría energética',
          cantidadX100: 100,
          precioUnitarioCents: 50_000,
          descuentoBps: 0,
          impuestoBps: 2100,
          baseImponibleCents: 50_000,
          importeImpuestoCents: 10_500,
          totalLineaCents: 60_500,
        },
      ],
      subtotalBrutoCents: 50_000,
      totalDescuentoCents: 0,
      baseImponibleCents: 50_000,
      totalImpuestosCents: 10_500,
      importeTotalCents: 60_500,
      desgloseImpuestos: [{ impuestoBps: 2100, baseImponibleCents: 50_000, importeImpuestoCents: 10_500 }],
    };

    const draftBytes = await invoiceGen.generate({ ...baseInput, esBorrador: true, numeroFactura: null });
    const legalBytes = await invoiceGen.generate({ ...baseInput, esBorrador: false, numeroFactura: 'FAC-2026-000010' });

    assertPdfHeader(draftBytes);
    const loaded = await PDFDocument.load(draftBytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(draftBytes).not.toEqual(legalBytes);
  });

  it('CreditNotePdfGenerator genera PDFs válidos recargables para rectificativas TOTAL y PARCIAL', async () => {
    for (const tipo of ['PARCIAL', 'TOTAL'] as const) {
      const bytes = await creditNoteGen.generate({
        numeroRectificativa: tipo === 'PARCIAL' ? 'REC-2026-000001' : 'REC-2026-000002',
        tipoRectificacion: tipo,
        fechaEmision: '2026-12-11',
        facturaOriginalNumero: 'FAC-2026-000001',
        facturaOriginalFechaEmision: '2026-11-15',
        motivo: 'Ajuste comercial acordado con cliente por retraso en puesta en marcha',
        divisa: 'EUR',
        monedaBase: 'EUR',
        tasaCambioMicros: 1_000_000,
        importeMonedaBaseCents: 36_300,
        saldoFacturaAntesCents: 163_350,
        saldoFacturaDespuesCents: tipo === 'TOTAL' ? 0 : 127_050,
        saldoFavorClienteCents: 0,
        snapshot: SAMPLE_SNAPSHOT,
        lineas: [
          {
            orden: 1,
            descripcion: 'Abono comercial sobre mantenimiento correctivo',
            cantidadX100: 100,
            precioUnitarioCents: 30_000,
            descuentoBps: 0,
            impuestoBps: 2100,
            baseImponibleCents: 30_000,
            importeImpuestoCents: 6_300,
            totalLineaCents: 36_300,
          },
        ],
        subtotalBrutoCents: 30_000,
        totalDescuentoCents: 0,
        baseImponibleCents: 30_000,
        totalImpuestosCents: 6_300,
        importeRectificacionCents: 36_300,
        desgloseImpuestos: [{ impuestoBps: 2100, baseImponibleCents: 30_000, importeImpuestoCents: 6_300 }],
      });

      assertPdfHeader(bytes);
      const loaded = await PDFDocument.load(bytes);
      expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);
    }
  });
});
