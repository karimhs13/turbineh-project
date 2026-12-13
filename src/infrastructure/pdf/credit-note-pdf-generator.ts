import { PDFDocument, StandardFonts, type PDFPage } from 'pdf-lib';
import type { FiscalEmissionSnapshot } from '../../domain/billing/fiscal-snapshot';
import { rateMicros, rateMicrosToDecimalString } from '../../shared/money';
import type { TipoRectificacion } from '../../shared/schemas/credit-notes';
import type { InvoicePdfLine, InvoicePdfTaxBreakdown } from './invoice-pdf-generator';
import {
  A4_HEIGHT,
  A4_WIDTH,
  COLORS,
  CONTENT_WIDTH,
  drawDocumentFooter,
  drawRightAlignedText,
  drawTurbineHHeader,
  formatPdfBps,
  formatPdfDate,
  formatPdfMoney,
  formatPdfQuantity,
  PAGE_MARGIN,
  sanitizePdfText,
  wrapPdfText,
} from './pdf-helpers';

/**
 * Generador de PDFs A4 estándar de `FacturaRectificativa` / Nota de Crédito con `pdf-lib`
 * (FR-08, FR-87, NFR-14, NFR-22, Q-06, NFR-37).
 * Importes de abono presentados con signo negativo (`-X,XX EUR`) y referencia obligatoria a la factura original.
 */

export interface CreditNotePdfInput {
  numeroRectificativa: string;
  tipoRectificacion: TipoRectificacion;
  fechaEmision: string;
  facturaOriginalNumero: string;
  facturaOriginalFechaEmision: string | null;
  motivo: string;
  divisa: string;
  monedaBase?: string | null;
  tasaCambioMicros?: number | null;
  importeMonedaBaseCents?: number | null;
  saldoFacturaAntesCents: number | null;
  saldoFacturaDespuesCents: number | null;
  saldoFavorClienteCents: number;
  snapshot: FiscalEmissionSnapshot;
  lineas: readonly InvoicePdfLine[];
  subtotalBrutoCents: number;
  totalDescuentoCents: number;
  baseImponibleCents: number;
  totalImpuestosCents: number;
  importeRectificacionCents: number;
  desgloseImpuestos: readonly InvoicePdfTaxBreakdown[];
}

const COL = {
  descX: PAGE_MARGIN + 4,
  descW: 192,
  qtyRight: PAGE_MARGIN + 242,
  unitRight: PAGE_MARGIN + 312,
  discRight: PAGE_MARGIN + 358,
  taxRight: PAGE_MARGIN + 404,
  baseRight: PAGE_MARGIN + 462,
  totalRight: A4_WIDTH - PAGE_MARGIN - 4,
} as const;

export class CreditNotePdfGenerator {
  async generate(input: CreditNotePdfInput): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const fonts = { regular, bold };

    doc.setTitle(sanitizePdfText(`Factura Rectificativa ${input.numeroRectificativa} - TurbineH`));
    doc.setAuthor(sanitizePdfText(input.snapshot.emisor.nombreEmpresa));
    doc.setCreator('InvoiceH (pdf-lib)');

    const tipoLabel = input.tipoRectificacion === 'TOTAL' ? 'RECTIFICACION TOTAL' : 'RECTIFICACION PARCIAL';

    const addPageWithHeader = (): { page: PDFPage; y: number } => {
      const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
      const y = drawTurbineHHeader(page, fonts, {
        documentLabel: 'FACTURA RECTIFICATIVA / NOTA DE CREDITO',
        documentNumber: input.numeroRectificativa,
        subtitle: `${tipoLabel} - Emitida el ${formatPdfDate(input.fechaEmision)}`,
        accentColor: COLORS.rose,
      });
      return { page, y };
    };

    const drawTableHeader = (page: PDFPage, y: number): number => {
      page.drawRectangle({ x: PAGE_MARGIN, y: y - 16, width: CONTENT_WIDTH, height: 18, color: COLORS.rose });
      const textY = y - 11;
      page.drawText('Concepto abonado / rectificado', { x: COL.descX, y: textY, size: 7.8, font: bold, color: COLORS.white });
      drawRightAlignedText(page, 'Cant.', COL.qtyRight, textY, bold, 7.8, COLORS.white);
      drawRightAlignedText(page, 'P. Unit.', COL.unitRight, textY, bold, 7.8, COLORS.white);
      drawRightAlignedText(page, 'Dto.', COL.discRight, textY, bold, 7.8, COLORS.white);
      drawRightAlignedText(page, 'IVA', COL.taxRight, textY, bold, 7.8, COLORS.white);
      drawRightAlignedText(page, 'Base (-)', COL.baseRight, textY, bold, 7.8, COLORS.white);
      drawRightAlignedText(page, 'Abono (-)', COL.totalRight, textY, bold, 7.8, COLORS.white);
      return y - 22;
    };

    let { page, y } = addPageWithHeader();

    // Banner de referencia obligatoria a factura original y motivo legal
    const motivoLines = wrapPdfText(`Motivo legal: ${input.motivo}`, regular, 8, CONTENT_WIDTH - 16);
    const refBoxH = 26 + motivoLines.length * 10.5;
    page.drawRectangle({
      x: PAGE_MARGIN,
      y: y - refBoxH,
      width: CONTENT_WIDTH,
      height: refBoxH,
      color: COLORS.roseBg,
      borderColor: COLORS.rose,
      borderWidth: 0.8,
    });
    const refHeadline = sanitizePdfText(
      `Factura rectificada: ${input.facturaOriginalNumero} (fecha emision: ${formatPdfDate(input.facturaOriginalFechaEmision)}) - Tipo: ${tipoLabel}`,
    );
    page.drawText(refHeadline, { x: PAGE_MARGIN + 8, y: y - 13, size: 8.4, font: bold, color: COLORS.rose });
    motivoLines.forEach((ml, idx) => {
      page.drawText(ml, { x: PAGE_MARGIN + 8, y: y - 26 - idx * 10.5, size: 8, font: regular, color: COLORS.slate900 });
    });

    y = y - refBoxH - 12;

    // Bloques Emisor y Receptor (congelados desde snapshot)
    const boxGap = 14;
    const boxW = (CONTENT_WIDTH - boxGap) / 2;
    const boxH = 84;
    const boxY = y - boxH;

    page.drawRectangle({ x: PAGE_MARGIN, y: boxY, width: boxW, height: boxH, color: COLORS.slate100, borderColor: COLORS.slate200, borderWidth: 0.7 });
    page.drawRectangle({ x: PAGE_MARGIN + boxW + boxGap, y: boxY, width: boxW, height: boxH, color: COLORS.slate100, borderColor: COLORS.slate200, borderWidth: 0.7 });

    const drawPartyLines = (x: number, title: string, lines: readonly string[]) => {
      let py = y - 12;
      page.drawText(title, { x: x + 8, y: py, size: 7.4, font: bold, color: COLORS.rose });
      py -= 12.5;
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        const wrapped = wrapPdfText(line, i === 0 ? bold : regular, i === 0 ? 8.6 : 7.6, boxW - 16);
        for (const wLine of wrapped.slice(0, 2)) {
          if (py < boxY + 4) break;
          page.drawText(wLine, {
            x: x + 8,
            y: py,
            size: i === 0 ? 8.6 : 7.6,
            font: i === 0 ? bold : regular,
            color: i === 0 ? COLORS.slate900 : COLORS.slate700,
          });
          py -= 10;
        }
      }
    };

    const { emisor, receptor } = input.snapshot;
    drawPartyLines(PAGE_MARGIN, 'EMISOR', [
      emisor.nombreEmpresa,
      `NIF/CIF: ${emisor.identificacionFiscal}`,
      emisor.direccionFiscal,
      [emisor.codigoPostal, emisor.ciudad, emisor.pais].filter(Boolean).join(' '),
      emisor.emailContacto,
    ]);
    drawPartyLines(PAGE_MARGIN + boxW + boxGap, 'CLIENTE / RECEPTOR', [
      receptor.razonSocial,
      `NIF/CIF: ${receptor.idFiscal}`,
      receptor.direccionFiscal,
      [receptor.codigoPostal, receptor.ciudad, receptor.pais].filter(Boolean).join(' '),
      `Divisa: ${input.divisa}`,
    ]);

    y = boxY - 14;

    // Tabla de líneas en negativo
    y = drawTableHeader(page, y);
    const minRowY = 66;

    for (let i = 0; i < input.lineas.length; i += 1) {
      const line = input.lineas[i];
      if (!line) continue;
      const descLines = wrapPdfText(line.descripcion, regular, 8, COL.descW);
      const rowHeight = Math.max(18, descLines.length * 10 + 7);

      if (y - rowHeight < minRowY) {
        const next = addPageWithHeader();
        page = next.page;
        y = drawTableHeader(page, next.y);
      }

      if (i % 2 === 1) {
        page.drawRectangle({ x: PAGE_MARGIN, y: y - rowHeight + 4, width: CONTENT_WIDTH, height: rowHeight, color: COLORS.slate100 });
      }

      const topTextY = y - 8;
      descLines.forEach((dl, idx) => {
        page.drawText(dl, { x: COL.descX, y: topTextY - idx * 10, size: 8, font: regular, color: COLORS.slate900 });
      });

      drawRightAlignedText(page, formatPdfQuantity(line.cantidadX100), COL.qtyRight, topTextY, regular, 7.8);
      drawRightAlignedText(page, formatPdfMoney(-line.precioUnitarioCents, input.divisa), COL.unitRight, topTextY, regular, 7.4);
      drawRightAlignedText(page, line.descuentoBps > 0 ? formatPdfBps(line.descuentoBps) : '-', COL.discRight, topTextY, regular, 7.4, COLORS.slate700);
      drawRightAlignedText(page, formatPdfBps(line.impuestoBps), COL.taxRight, topTextY, regular, 7.4, COLORS.slate700);
      drawRightAlignedText(page, formatPdfMoney(-line.baseImponibleCents, input.divisa), COL.baseRight, topTextY, regular, 7.4);
      drawRightAlignedText(page, formatPdfMoney(-line.totalLineaCents, input.divisa), COL.totalRight, topTextY, bold, 7.8, COLORS.rose);

      page.drawLine({
        start: { x: PAGE_MARGIN, y: y - rowHeight + 4 },
        end: { x: A4_WIDTH - PAGE_MARGIN, y: y - rowHeight + 4 },
        thickness: 0.4,
        color: COLORS.slate200,
      });

      y -= rowHeight;
    }

    // Desglose IVA negativo + Totales + Impacto en saldo pendiente
    const breakdownRows = Math.max(1, input.desgloseImpuestos.length);
    const neededHeight = Math.max(breakdownRows * 16 + 40, 148) + 64;
    if (y - neededHeight < 50) {
      const next = addPageWithHeader();
      page = next.page;
      y = next.y;
    }

    y -= 14;
    const summaryTopY = y;

    const taxBoxW = 260;
    const sortedTax = [...input.desgloseImpuestos].sort((a, b) => a.impuestoBps - b.impuestoBps);
    page.drawText('DESGLOSE DE IMPUESTOS (ABONO)', { x: PAGE_MARGIN, y: summaryTopY, size: 7.5, font: bold, color: COLORS.rose });
    let ty = summaryTopY - 14;
    page.drawRectangle({ x: PAGE_MARGIN, y: ty - 4, width: taxBoxW, height: 15, color: COLORS.slate100 });
    page.drawText('Tipo IVA', { x: PAGE_MARGIN + 4, y: ty, size: 7.5, font: bold, color: COLORS.slate700 });
    drawRightAlignedText(page, 'Base (-)', PAGE_MARGIN + 158, ty, bold, 7.5, COLORS.slate700);
    drawRightAlignedText(page, 'Cuota IVA (-)', PAGE_MARGIN + taxBoxW - 4, ty, bold, 7.5, COLORS.slate700);
    ty -= 16;

    for (const entry of sortedTax) {
      page.drawText(formatPdfBps(entry.impuestoBps), { x: PAGE_MARGIN + 4, y: ty, size: 7.8, font: regular, color: COLORS.slate900 });
      drawRightAlignedText(page, formatPdfMoney(-entry.baseImponibleCents, input.divisa), PAGE_MARGIN + 158, ty, regular, 7.8);
      drawRightAlignedText(page, formatPdfMoney(-entry.importeImpuestoCents, input.divisa), PAGE_MARGIN + taxBoxW - 4, ty, regular, 7.8);
      ty -= 14;
    }

    const totBoxW = 232;
    const totBoxX = A4_WIDTH - PAGE_MARGIN - totBoxW;
    let ry = summaryTopY;
    const drawTotalRow = (label: string, value: string, emphasize = false) => {
      if (emphasize) {
        page.drawRectangle({ x: totBoxX, y: ry - 6, width: totBoxW, height: 22, color: COLORS.rose });
        page.drawText(sanitizePdfText(label), { x: totBoxX + 8, y: ry + 1, size: 9, font: bold, color: COLORS.white });
        drawRightAlignedText(page, value, totBoxX + totBoxW - 8, ry + 1, bold, 9.5, COLORS.white);
        ry -= 26;
      } else {
        page.drawText(sanitizePdfText(label), { x: totBoxX + 6, y: ry, size: 8.2, font: regular, color: COLORS.slate700 });
        drawRightAlignedText(page, value, totBoxX + totBoxW - 6, ry, regular, 8.2, COLORS.slate900);
        ry -= 15;
      }
    };

    drawTotalRow('Subtotal bruto abonado', formatPdfMoney(-input.subtotalBrutoCents, input.divisa));
    if (input.totalDescuentoCents > 0) {
      drawTotalRow('Descuentos', formatPdfMoney(input.totalDescuentoCents, input.divisa));
    }
    drawTotalRow('Base imponible abonada', formatPdfMoney(-input.baseImponibleCents, input.divisa));
    drawTotalRow('Total impuestos (IVA)', formatPdfMoney(-input.totalImpuestosCents, input.divisa));
    ry -= 2;
    drawTotalRow('TOTAL RECTIFICATIVA', formatPdfMoney(-input.importeRectificacionCents, input.divisa), true);

    if (
      input.monedaBase &&
      input.monedaBase !== input.divisa &&
      input.importeMonedaBaseCents !== null &&
      input.importeMonedaBaseCents !== undefined
    ) {
      const rateStr =
        input.tasaCambioMicros !== null && input.tasaCambioMicros !== undefined
          ? ` (tasa historica ${rateMicrosToDecimalString(rateMicros(input.tasaCambioMicros))})`
          : '';
      const eq = `Equivalente en ${input.monedaBase}: ${formatPdfMoney(-input.importeMonedaBaseCents, input.monedaBase)}${rateStr}`;
      for (const l of wrapPdfText(eq, regular, 7.2, totBoxW)) {
        page.drawText(l, { x: totBoxX + 2, y: ry, size: 7.2, font: regular, color: COLORS.slate500 });
        ry -= 10;
      }
    }

    // Resumen de impacto contable sobre la factura original
    const impactY = Math.min(ty, ry) - 12;
    const impactH = input.saldoFavorClienteCents > 0 ? 58 : 44;
    page.drawRectangle({ x: PAGE_MARGIN, y: impactY - impactH, width: CONTENT_WIDTH, height: impactH, color: COLORS.slate100, borderColor: COLORS.slate200, borderWidth: 0.7 });
    page.drawText('RESUMEN DE IMPACTO EN SALDO DE LA FACTURA ORIGINAL', {
      x: PAGE_MARGIN + 8,
      y: impactY - 12,
      size: 7.4,
      font: bold,
      color: COLORS.navy,
    });
    const saldoSummary = `Saldo pendiente antes: ${input.saldoFacturaAntesCents !== null ? formatPdfMoney(input.saldoFacturaAntesCents, input.divisa) : '-'}   |   Abono aplicado: ${formatPdfMoney(-input.importeRectificacionCents, input.divisa)}   |   Saldo pendiente actualizado: ${input.saldoFacturaDespuesCents !== null ? formatPdfMoney(input.saldoFacturaDespuesCents, input.divisa) : '-'}`;
    page.drawText(sanitizePdfText(saldoSummary), { x: PAGE_MARGIN + 8, y: impactY - 27, size: 8, font: regular, color: COLORS.slate900 });
    if (input.saldoFavorClienteCents > 0) {
      page.drawText(
        sanitizePdfText(`Credito a favor del cliente generado: ${formatPdfMoney(input.saldoFavorClienteCents, input.divisa)}`),
        { x: PAGE_MARGIN + 8, y: impactY - 42, size: 8.2, font: bold, color: COLORS.teal },
      );
    }

    const pages = doc.getPages();
    pages.forEach((p, idx) => {
      drawDocumentFooter(p, regular, idx + 1, pages.length, emisor.nombreEmpresa, emisor.identificacionFiscal);
    });

    return doc.save();
  }
}
