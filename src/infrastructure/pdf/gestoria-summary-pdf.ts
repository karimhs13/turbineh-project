import { PDFDocument, StandardFonts } from 'pdf-lib';
import type {
  EmitterSummary,
  GestoriaCobroRow,
  GestoriaFacturaRow,
  GestoriaRectificativaRow,
  PeriodoContableInfo,
} from '../../domain/governance/paquete-gestoria-builder';
import { addCents, cents, ZERO_CENTS } from '../../shared/money';
import {
  A4_HEIGHT,
  A4_WIDTH,
  COLORS,
  CONTENT_WIDTH,
  drawDocumentFooter,
  drawRightAlignedText,
  drawTurbineHHeader,
  formatPdfDate,
  formatPdfMoney,
  PAGE_MARGIN,
  sanitizePdfText,
} from './pdf-helpers';

/**
 * Generador de `resumen_gestoria.pdf` con `pdf-lib` (100 % V8 isolate) para `PaqueteGestoriaBuilder`.
 * Resume emisor, periodo contable, versión del paquete, totales facturado/rectificado/cobrado en moneda base
 * y desglose exacto de facturas por estado contable (`FR-37`, `NFR-14`, `NFR-22`).
 */

export interface GestoriaSummaryPdfInput {
  periodo: PeriodoContableInfo;
  version: number;
  emisor: EmitterSummary;
  generatedAtUtc: string;
  facturas: readonly GestoriaFacturaRow[];
  rectificativas: readonly GestoriaRectificativaRow[];
  cobros: readonly GestoriaCobroRow[];
}

export async function generateGestoriaSummaryPdf(input: GestoriaSummaryPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
  let y = drawTurbineHHeader(page, { regular: fontRegular, bold: fontBold }, {
    documentLabel: 'RESUMEN PARA GESTORIA',
    documentNumber: `${input.periodo.codigoPeriodo} · v${input.version}`,
    subtitle: `Generado ${input.generatedAtUtc.slice(0, 19).replace('T', ' ')} UTC`,
  });

  // Datos del emisor y del periodo
  page.drawRectangle({
    x: PAGE_MARGIN,
    y: y - 62,
    width: CONTENT_WIDTH,
    height: 62,
    color: COLORS.slate100,
    borderColor: COLORS.slate200,
    borderWidth: 0.75,
  });

  page.drawText('EMISOR', { x: PAGE_MARGIN + 12, y: y - 16, size: 7.5, font: fontBold, color: COLORS.slate500 });
  page.drawText(sanitizePdfText(input.emisor.nombreEmpresa), {
    x: PAGE_MARGIN + 12,
    y: y - 31,
    size: 10.5,
    font: fontBold,
    color: COLORS.slate900,
  });
  page.drawText(
    sanitizePdfText(`NIF/CIF: ${input.emisor.identificacionFiscal} · Moneda base: ${input.emisor.divisaBase}`),
    { x: PAGE_MARGIN + 12, y: y - 46, size: 8.5, font: fontRegular, color: COLORS.slate700 },
  );

  const rightColX = PAGE_MARGIN + CONTENT_WIDTH / 2 + 10;
  page.drawText('PERIODO CONTABLE', { x: rightColX, y: y - 16, size: 7.5, font: fontBold, color: COLORS.slate500 });
  page.drawText(sanitizePdfText(`Periodo ${input.periodo.codigoPeriodo} (Paquete v${input.version})`), {
    x: rightColX,
    y: y - 31,
    size: 10.5,
    font: fontBold,
    color: COLORS.slate900,
  });
  page.drawText(
    sanitizePdfText(`Rango: ${formatPdfDate(input.periodo.fechaInicio)} a ${formatPdfDate(input.periodo.fechaFin)}`),
    { x: rightColX, y: y - 46, size: 8.5, font: fontRegular, color: COLORS.slate700 },
  );

  y -= 84;

  // Totales exactos al céntimo en moneda base
  let totalFacturadoBase = ZERO_CENTS;
  let totalRectificadoBase = ZERO_CENTS;
  let totalCobradoBase = ZERO_CENTS;
  const byEstado = new Map<string, { count: number; totalBase: ReturnType<typeof cents> }>();

  for (const f of input.facturas) {
    const amount = cents(f.importeTotalMonedaBaseCents);
    totalFacturadoBase = addCents(totalFacturadoBase, amount);
    const current = byEstado.get(f.estado) ?? { count: 0, totalBase: ZERO_CENTS };
    byEstado.set(f.estado, {
      count: current.count + 1,
      totalBase: addCents(current.totalBase, amount),
    });
  }
  for (const r of input.rectificativas) {
    totalRectificadoBase = addCents(totalRectificadoBase, cents(r.importeMonedaBaseCents));
  }
  for (const c of input.cobros) {
    totalCobradoBase = addCents(totalCobradoBase, cents(c.importeAplicadoMonedaBaseCents));
  }

  page.drawText('RESUMEN CONSOLIDADO EN MONEDA BASE', {
    x: PAGE_MARGIN,
    y,
    size: 10,
    font: fontBold,
    color: COLORS.navy,
  });
  y -= 16;

  const summaryRows: Array<{ label: string; count: string; amount: string }> = [
    {
      label: 'Facturas emitidas / migradas en el periodo',
      count: `${input.facturas.length} doc(s)`,
      amount: formatPdfMoney(Number(totalFacturadoBase), input.emisor.divisaBase),
    },
    {
      label: 'Facturas rectificativas emitidas en el periodo',
      count: `${input.rectificativas.length} doc(s)`,
      amount: formatPdfMoney(Number(totalRectificadoBase), input.emisor.divisaBase),
    },
    {
      label: 'Cobros conciliados en el periodo',
      count: `${input.cobros.length} mov(s)`,
      amount: formatPdfMoney(Number(totalCobradoBase), input.emisor.divisaBase),
    },
  ];

  // Cabecera de tabla resumen
  page.drawRectangle({ x: PAGE_MARGIN, y: y - 18, width: CONTENT_WIDTH, height: 18, color: COLORS.navy });
  page.drawText('CONCEPTO', { x: PAGE_MARGIN + 8, y: y - 13, size: 8, font: fontBold, color: COLORS.white });
  drawRightAlignedText(page, 'REGISTROS', PAGE_MARGIN + CONTENT_WIDTH - 140, y - 13, fontBold, 8, COLORS.white);
  drawRightAlignedText(page, `IMPORTE (${input.emisor.divisaBase})`, A4_WIDTH - PAGE_MARGIN - 8, y - 13, fontBold, 8, COLORS.white);
  y -= 18;

  for (let i = 0; i < summaryRows.length; i += 1) {
    const row = summaryRows[i]!;
    if (i % 2 === 1) {
      page.drawRectangle({ x: PAGE_MARGIN, y: y - 20, width: CONTENT_WIDTH, height: 20, color: COLORS.slate100 });
    }
    page.drawText(sanitizePdfText(row.label), {
      x: PAGE_MARGIN + 8,
      y: y - 14,
      size: 9,
      font: fontRegular,
      color: COLORS.slate900,
    });
    drawRightAlignedText(page, row.count, PAGE_MARGIN + CONTENT_WIDTH - 140, y - 14, fontRegular, 9, COLORS.slate700);
    drawRightAlignedText(page, row.amount, A4_WIDTH - PAGE_MARGIN - 8, y - 14, fontBold, 9, COLORS.slate900);
    y -= 20;
  }

  y -= 24;
  page.drawText('DESGLOSE DE FACTURAS POR ESTADO', {
    x: PAGE_MARGIN,
    y,
    size: 10,
    font: fontBold,
    color: COLORS.navy,
  });
  y -= 16;

  page.drawRectangle({ x: PAGE_MARGIN, y: y - 18, width: CONTENT_WIDTH, height: 18, color: COLORS.slate700 });
  page.drawText('ESTADO', { x: PAGE_MARGIN + 8, y: y - 13, size: 8, font: fontBold, color: COLORS.white });
  drawRightAlignedText(page, 'FACTURAS', PAGE_MARGIN + CONTENT_WIDTH - 140, y - 13, fontBold, 8, COLORS.white);
  drawRightAlignedText(page, `TOTAL (${input.emisor.divisaBase})`, A4_WIDTH - PAGE_MARGIN - 8, y - 13, fontBold, 8, COLORS.white);
  y -= 18;

  const estadoEntries = [...byEstado.entries()].sort(([a], [b]) => a.localeCompare(b));
  if (estadoEntries.length === 0) {
    page.drawText('Sin facturas registradas en el periodo seleccionado.', {
      x: PAGE_MARGIN + 8,
      y: y - 14,
      size: 8.5,
      font: fontRegular,
      color: COLORS.slate500,
    });
    y -= 22;
  } else {
    estadoEntries.forEach(([estado, stats], idx) => {
      if (idx % 2 === 1) {
        page.drawRectangle({ x: PAGE_MARGIN, y: y - 19, width: CONTENT_WIDTH, height: 19, color: COLORS.slate100 });
      }
      page.drawText(sanitizePdfText(estado), {
        x: PAGE_MARGIN + 8,
        y: y - 13,
        size: 8.5,
        font: fontBold,
        color: COLORS.slate900,
      });
      drawRightAlignedText(page, String(stats.count), PAGE_MARGIN + CONTENT_WIDTH - 140, y - 13, fontRegular, 8.5, COLORS.slate700);
      drawRightAlignedText(
        page,
        formatPdfMoney(Number(stats.totalBase), input.emisor.divisaBase),
        A4_WIDTH - PAGE_MARGIN - 8,
        y - 13,
        fontRegular,
        8.5,
        COLORS.slate900,
      );
      y -= 19;
    });
  }

  y -= 22;
  page.drawText(
    'Nota de integridad: este paquete incluye manifest.json con los hash SHA-256 de todos los ficheros CSV y de este PDF.',
    { x: PAGE_MARGIN, y, size: 8, font: fontRegular, color: COLORS.slate500 },
  );

  drawDocumentFooter(page, fontRegular, 1, 1, input.emisor.nombreEmpresa, input.emisor.identificacionFiscal);
  return doc.save();
}
