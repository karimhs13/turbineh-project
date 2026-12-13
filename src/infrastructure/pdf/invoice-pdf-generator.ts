import { PDFDocument, StandardFonts, type PDFPage } from 'pdf-lib';
import type { FiscalEmissionSnapshot } from '../../domain/billing/fiscal-snapshot';
import { rateMicros, rateMicrosToDecimalString } from '../../shared/money';
import {
  A4_HEIGHT,
  A4_WIDTH,
  COLORS,
  CONTENT_WIDTH,
  drawDocumentFooter,
  drawDraftWatermark,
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
 * Generador de PDFs A4 estándar de `Factura` con `pdf-lib` (FR-08, FR-58, NFR-14, NFR-22, Q-06, NFR-37).
 * 100 % compatible con Cloudflare Workers V8 isolate; lee únicamente del snapshot fiscal y líneas congeladas.
 */

export interface InvoicePdfLine {
  orden: number;
  descripcion: string;
  cantidadX100: number;
  precioUnitarioCents: number;
  descuentoBps: number;
  impuestoBps: number;
  baseImponibleCents: number;
  importeImpuestoCents: number;
  totalLineaCents: number;
}

export interface InvoicePdfTaxBreakdown {
  impuestoBps: number;
  baseImponibleCents: number;
  importeImpuestoCents: number;
}

export interface InvoicePdfInput {
  esBorrador: boolean;
  numeroFactura: string | null;
  fechaEmision: string;
  fechaVencimiento: string;
  periodoFacturado?: string | null;
  categoriaNombre?: string | null;
  centroCosteNombre?: string | null;
  divisa: string;
  monedaBase?: string | null;
  tasaCambioMicros?: number | null;
  importeTotalMonedaBaseCents?: number | null;
  snapshot: FiscalEmissionSnapshot;
  lineas: readonly InvoicePdfLine[];
  subtotalBrutoCents: number;
  totalDescuentoCents: number;
  baseImponibleCents: number;
  totalImpuestosCents: number;
  importeTotalCents: number;
  desgloseImpuestos: readonly InvoicePdfTaxBreakdown[];
  notas?: string | null;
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

export class InvoicePdfGenerator {
  async generate(input: InvoicePdfInput): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const regular = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const fonts = { regular, bold };

    doc.setTitle(sanitizePdfText(input.esBorrador ? 'Borrador de Factura - TurbineH' : `Factura ${input.numeroFactura ?? ''} - TurbineH`));
    doc.setAuthor(sanitizePdfText(input.snapshot.emisor.nombreEmpresa));
    doc.setCreator('InvoiceH (pdf-lib)');

    const docLabel = input.esBorrador ? 'FACTURA (BORRADOR)' : 'FACTURA';
    const docNumber = input.esBorrador ? 'PENDIENTE DE NUMERACION' : (input.numeroFactura ?? 'SIN NUMERO');
    const docSubtitle = input.esBorrador ? 'Vista previa previa a la emision (FR-58)' : `Emitida el ${formatPdfDate(input.fechaEmision)}`;

    const addPageWithHeader = (): { page: PDFPage; y: number } => {
      const page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
      const y = drawTurbineHHeader(page, fonts, {
        documentLabel: docLabel,
        documentNumber: docNumber,
        subtitle: docSubtitle,
        accentColor: input.esBorrador ? COLORS.amberText : COLORS.navy,
      });
      return { page, y };
    };

    const drawTableHeader = (page: PDFPage, y: number): number => {
      page.drawRectangle({ x: PAGE_MARGIN, y: y - 16, width: CONTENT_WIDTH, height: 18, color: COLORS.navy });
      const textY = y - 11;
      page.drawText('Concepto / Descripcion', { x: COL.descX, y: textY, size: 7.8, font: bold, color: COLORS.white });
      drawRightAlignedText(page, 'Cant.', COL.qtyRight, textY, bold, 7.8, COLORS.white);
      drawRightAlignedText(page, 'P. Unit.', COL.unitRight, textY, bold, 7.8, COLORS.white);
      drawRightAlignedText(page, 'Dto.', COL.discRight, textY, bold, 7.8, COLORS.white);
      drawRightAlignedText(page, 'IVA', COL.taxRight, textY, bold, 7.8, COLORS.white);
      drawRightAlignedText(page, 'Base', COL.baseRight, textY, bold, 7.8, COLORS.white);
      drawRightAlignedText(page, 'Total', COL.totalRight, textY, bold, 7.8, COLORS.white);
      return y - 22;
    };

    let { page, y } = addPageWithHeader();

    // Bloques Emisor y Receptor
    const boxGap = 14;
    const boxW = (CONTENT_WIDTH - boxGap) / 2;
    const boxH = 88;
    const boxY = y - boxH;

    page.drawRectangle({ x: PAGE_MARGIN, y: boxY, width: boxW, height: boxH, color: COLORS.slate100, borderColor: COLORS.slate200, borderWidth: 0.7 });
    page.drawRectangle({ x: PAGE_MARGIN + boxW + boxGap, y: boxY, width: boxW, height: boxH, color: COLORS.slate100, borderColor: COLORS.slate200, borderWidth: 0.7 });

    const drawPartyLines = (x: number, title: string, lines: readonly string[]) => {
      let py = y - 13;
      page.drawText(title, { x: x + 8, y: py, size: 7.5, font: bold, color: COLORS.teal });
      py -= 13;
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        const wrapped = wrapPdfText(line, i === 0 ? bold : regular, i === 0 ? 8.8 : 7.8, boxW - 16);
        for (const wLine of wrapped.slice(0, 2)) {
          if (py < boxY + 5) break;
          page.drawText(wLine, {
            x: x + 8,
            y: py,
            size: i === 0 ? 8.8 : 7.8,
            font: i === 0 ? bold : regular,
            color: i === 0 ? COLORS.slate900 : COLORS.slate700,
          });
          py -= 10.5;
        }
      }
    };

    const { emisor, receptor } = input.snapshot;
    const emisorLoc = [emisor.codigoPostal, emisor.ciudad, emisor.pais].filter(Boolean).join(' ');
    const receptorLoc = [receptor.codigoPostal, receptor.ciudad, receptor.pais].filter(Boolean).join(' ');

    drawPartyLines(PAGE_MARGIN, 'EMISOR', [
      emisor.nombreEmpresa,
      `NIF/CIF: ${emisor.identificacionFiscal}`,
      emisor.direccionFiscal,
      emisorLoc,
      [emisor.emailContacto, emisor.telefonoContacto].filter(Boolean).join(' · '),
    ]);

    drawPartyLines(PAGE_MARGIN + boxW + boxGap, 'CLIENTE / RECEPTOR', [
      receptor.razonSocial,
      `NIF/CIF: ${receptor.idFiscal}`,
      receptor.direccionFiscal,
      receptorLoc,
      receptor.nombreComercial !== receptor.razonSocial ? `Comercial: ${receptor.nombreComercial}` : `Divisa: ${input.divisa}`,
    ]);

    y = boxY - 12;

    // Franja de metadatos contables
    const metaHeight = 34;
    page.drawRectangle({ x: PAGE_MARGIN, y: y - metaHeight, width: CONTENT_WIDTH, height: metaHeight, borderColor: COLORS.slate200, borderWidth: 0.7 });
    const metaItems: Array<[string, string]> = [
      ['Fecha emision', formatPdfDate(input.fechaEmision)],
      ['Vencimiento', formatPdfDate(input.fechaVencimiento)],
      ['Divisa', input.divisa],
      ['Categoria', input.categoriaNombre ?? '-'],
      ['Centro de coste', input.centroCosteNombre ?? '-'],
    ];
    const colW = CONTENT_WIDTH / metaItems.length;
    metaItems.forEach(([label, value], index) => {
      const mx = PAGE_MARGIN + index * colW + 7;
      page.drawText(sanitizePdfText(label.toUpperCase()), { x: mx, y: y - 12, size: 6.5, font: bold, color: COLORS.slate500 });
      const truncated = wrapPdfText(value, bold, 8, colW - 12)[0] ?? '-';
      page.drawText(truncated, { x: mx, y: y - 24, size: 8, font: bold, color: COLORS.slate900 });
    });

    y = y - metaHeight - 14;

    // Tabla de líneas con soporte multipágina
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
      drawRightAlignedText(page, formatPdfMoney(line.precioUnitarioCents, input.divisa), COL.unitRight, topTextY, regular, 7.5);
      drawRightAlignedText(page, line.descuentoBps > 0 ? formatPdfBps(line.descuentoBps) : '-', COL.discRight, topTextY, regular, 7.5, COLORS.slate700);
      drawRightAlignedText(page, formatPdfBps(line.impuestoBps), COL.taxRight, topTextY, regular, 7.5, COLORS.slate700);
      drawRightAlignedText(page, formatPdfMoney(line.baseImponibleCents, input.divisa), COL.baseRight, topTextY, regular, 7.5);
      drawRightAlignedText(page, formatPdfMoney(line.totalLineaCents, input.divisa), COL.totalRight, topTextY, bold, 7.8);

      page.drawLine({
        start: { x: PAGE_MARGIN, y: y - rowHeight + 4 },
        end: { x: A4_WIDTH - PAGE_MARGIN, y: y - rowHeight + 4 },
        thickness: 0.4,
        color: COLORS.slate200,
      });

      y -= rowHeight;
    }

    // Bloque de desglose IVA y totales (asegurar espacio suficiente en página)
    const breakdownRows = Math.max(1, input.desgloseImpuestos.length);
    const hasMulticurrency =
      input.monedaBase !== null &&
      input.monedaBase !== undefined &&
      input.monedaBase !== input.divisa &&
      input.importeTotalMonedaBaseCents !== null &&
      input.importeTotalMonedaBaseCents !== undefined;
    const summaryNeededHeight = Math.max(breakdownRows * 16 + 34, hasMulticurrency ? 128 : 104) + (input.notas ? 52 : 0);

    if (y - summaryNeededHeight < 52) {
      const next = addPageWithHeader();
      page = next.page;
      y = next.y;
    }

    y -= 14;
    const summaryTopY = y;

    // Izquierda: desglose de IVA agrupado por tipo ascendente
    const taxBoxW = 260;
    const sortedTax = [...input.desgloseImpuestos].sort((a, b) => a.impuestoBps - b.impuestoBps);
    page.drawText('DESGLOSE DE IMPUESTOS (IVA)', { x: PAGE_MARGIN, y: summaryTopY, size: 7.5, font: bold, color: COLORS.teal });
    let ty = summaryTopY - 14;
    page.drawRectangle({ x: PAGE_MARGIN, y: ty - 4, width: taxBoxW, height: 15, color: COLORS.slate100 });
    page.drawText('Tipo IVA', { x: PAGE_MARGIN + 4, y: ty, size: 7.5, font: bold, color: COLORS.slate700 });
    drawRightAlignedText(page, 'Base imponible', PAGE_MARGIN + 158, ty, bold, 7.5, COLORS.slate700);
    drawRightAlignedText(page, 'Cuota IVA', PAGE_MARGIN + taxBoxW - 4, ty, bold, 7.5, COLORS.slate700);
    ty -= 16;

    for (const entry of sortedTax) {
      page.drawText(formatPdfBps(entry.impuestoBps), { x: PAGE_MARGIN + 4, y: ty, size: 7.8, font: regular, color: COLORS.slate900 });
      drawRightAlignedText(page, formatPdfMoney(entry.baseImponibleCents, input.divisa), PAGE_MARGIN + 158, ty, regular, 7.8);
      drawRightAlignedText(page, formatPdfMoney(entry.importeImpuestoCents, input.divisa), PAGE_MARGIN + taxBoxW - 4, ty, regular, 7.8);
      ty -= 14;
    }

    // Derecha: resumen de totales exactos al céntimo
    const totBoxW = 232;
    const totBoxX = A4_WIDTH - PAGE_MARGIN - totBoxW;
    let ry = summaryTopY;
    const drawTotalRow = (label: string, value: string, emphasize = false) => {
      if (emphasize) {
        page.drawRectangle({ x: totBoxX, y: ry - 6, width: totBoxW, height: 22, color: COLORS.navy });
        page.drawText(sanitizePdfText(label), { x: totBoxX + 8, y: ry + 1, size: 9.2, font: bold, color: COLORS.white });
        drawRightAlignedText(page, value, totBoxX + totBoxW - 8, ry + 1, bold, 9.8, COLORS.white);
        ry -= 26;
      } else {
        page.drawText(sanitizePdfText(label), { x: totBoxX + 6, y: ry, size: 8.2, font: regular, color: COLORS.slate700 });
        drawRightAlignedText(page, value, totBoxX + totBoxW - 6, ry, regular, 8.2, COLORS.slate900);
        ry -= 15;
      }
    };

    drawTotalRow('Subtotal bruto', formatPdfMoney(input.subtotalBrutoCents, input.divisa));
    if (input.totalDescuentoCents > 0) {
      drawTotalRow('Descuentos', formatPdfMoney(-input.totalDescuentoCents, input.divisa));
    }
    drawTotalRow('Base imponible', formatPdfMoney(input.baseImponibleCents, input.divisa));
    drawTotalRow('Total impuestos (IVA)', formatPdfMoney(input.totalImpuestosCents, input.divisa));
    ry -= 2;
    drawTotalRow('TOTAL FACTURA', formatPdfMoney(input.importeTotalCents, input.divisa), true);

    if (hasMulticurrency && input.monedaBase && input.importeTotalMonedaBaseCents !== null && input.importeTotalMonedaBaseCents !== undefined) {
      const rateText =
        input.tasaCambioMicros !== null && input.tasaCambioMicros !== undefined
          ? ` (tasa ${rateMicrosToDecimalString(rateMicros(input.tasaCambioMicros))})`
          : '';
      const info = `Equivalente informativo en ${input.monedaBase}: ${formatPdfMoney(input.importeTotalMonedaBaseCents, input.monedaBase)}${rateText}`;
      const wrappedInfo = wrapPdfText(info, regular, 7.2, totBoxW);
      for (const l of wrappedInfo) {
        page.drawText(l, { x: totBoxX + 2, y: ry, size: 7.2, font: regular, color: COLORS.slate500 });
        ry -= 10;
      }
    }

    y = Math.min(ty, ry) - 10;

    // Notas adicionales
    if (input.notas && input.notas.trim().length > 0) {
      const noteLines = wrapPdfText(input.notas, regular, 7.8, CONTENT_WIDTH - 16);
      const noteH = noteLines.length * 10.5 + 20;
      if (y - noteH < 50) {
        const next = addPageWithHeader();
        page = next.page;
        y = next.y;
      }
      page.drawRectangle({ x: PAGE_MARGIN, y: y - noteH, width: CONTENT_WIDTH, height: noteH, color: COLORS.slate100, borderColor: COLORS.slate200, borderWidth: 0.6 });
      page.drawText('OBSERVACIONES', { x: PAGE_MARGIN + 8, y: y - 12, size: 7.2, font: bold, color: COLORS.slate500 });
      noteLines.forEach((nl, idx) => {
        page.drawText(nl, { x: PAGE_MARGIN + 8, y: y - 24 - idx * 10.5, size: 7.8, font: regular, color: COLORS.slate700 });
      });
    }

    // Marca de agua y pie de página en todas las páginas
    const pages = doc.getPages();
    pages.forEach((p, idx) => {
      if (input.esBorrador) {
        drawDraftWatermark(p, bold);
      }
      drawDocumentFooter(p, regular, idx + 1, pages.length, emisor.nombreEmpresa, emisor.identificacionFiscal);
    });

    return doc.save();
  }
}
