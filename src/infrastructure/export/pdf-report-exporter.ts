import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import {
  ReportExporterFactory,
  type ExportedReportArtifact,
  type IReportExporter,
  type ReportColumn,
  type ReportDataset,
} from '../../domain/reporting/report-types';
import {
  A4_HEIGHT,
  A4_WIDTH,
  COLORS,
  computeSha256Hex,
  drawRightAlignedText,
  sanitizePdfText,
  wrapPdfText,
} from '../pdf/pdf-helpers';

/**
 * Exportador concreto de informes a **PDF estándar multipágina con `pdf-lib`** (`NFR-14`, `Invariante #9`)
 * y su creador `PdfExporterFactory` (**Factory Method** — `docs/ARCHITECTURE.md §5.1`).
 *
 * - 100 % compatible con V8 isolate de Cloudflare Workers (sin Chromium ni binarios nativos).
 * - Formato A4 horizontal (`841.89 × 595.28` pt) con cabecera corporativa TurbineH, filtros aplicados,
 *   tabla paginada con repetición de cabecera en páginas siguientes, caja de resumen y `Página X de Y`.
 * - Fechas de metadatos del PDF fijadas a `dataset.generatedAtUtc` para SHA-256 determinista.
 */

const LANDSCAPE_WIDTH = A4_HEIGHT; // 841.89
const LANDSCAPE_HEIGHT = A4_WIDTH; // 595.28
const MARGIN = 34;
const CONTENT_W = LANDSCAPE_WIDTH - MARGIN * 2;
const BOTTOM_LIMIT = 46;
const HEADER_FONT_SIZE = 7.5;
const CELL_FONT_SIZE = 7.2;
const LINE_HEIGHT = 9.5;
const ROW_PADDING_Y = 4;
const CELL_PADDING_X = 4;

function computeColumnWidths(columns: readonly ReportColumn[], totalWidth: number): number[] {
  if (columns.length === 0) return [];
  const weights = columns.map((col) => {
    if (col.align === 'right') return 1.15;
    if (col.header.length >= 16) return 1.35;
    if (col.header.length <= 7) return 0.75;
    return 1.05;
  });
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  return weights.map((w) => (w / totalWeight) * totalWidth);
}

function drawLandscapeHeader(
  page: PDFPage,
  fonts: { regular: PDFFont; bold: PDFFont },
  dataset: ReportDataset,
  isFirstPage: boolean,
): number {
  const topY = LANDSCAPE_HEIGHT - MARGIN;
  page.drawRectangle({ x: 0, y: LANDSCAPE_HEIGHT - 8, width: LANDSCAPE_WIDTH, height: 8, color: COLORS.navy });

  // Emblema compacto TurbineH
  const logoX = MARGIN;
  const logoY = topY - 26;
  page.drawRectangle({ x: logoX, y: logoY, width: 24, height: 24, color: COLORS.navy });
  page.drawCircle({ x: logoX + 12, y: logoY + 12, size: 7.5, borderColor: COLORS.teal, borderWidth: 1.6 });
  page.drawCircle({ x: logoX + 12, y: logoY + 12, size: 2.5, color: COLORS.white });

  page.drawText('TURBINEH · InvoiceH', {
    x: logoX + 32,
    y: topY - 12,
    size: 11.5,
    font: fonts.bold,
    color: COLORS.navy,
  });
  page.drawText(sanitizePdfText(dataset.titulo), {
    x: logoX + 32,
    y: topY - 25,
    size: 9.5,
    font: fonts.bold,
    color: COLORS.slate900,
  });

  const scopeLabel = dataset.alcance === 'GLOBAL' ? 'Alcance: Global TurbineH' : 'Alcance: Cartera y delegaciones';
  drawRightAlignedText(page, scopeLabel, LANDSCAPE_WIDTH - MARGIN, topY - 11, fonts.bold, 8, COLORS.teal);
  drawRightAlignedText(
    page,
    `Generado: ${dataset.generatedAtUtc.slice(0, 19).replace('T', ' ')} UTC`,
    LANDSCAPE_WIDTH - MARGIN,
    topY - 22,
    fonts.regular,
    7.5,
    COLORS.slate500,
  );

  let y = topY - 34;
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: LANDSCAPE_WIDTH - MARGIN, y },
    thickness: 0.8,
    color: COLORS.slate200,
  });
  y -= 12;

  if (isFirstPage) {
    page.drawText(sanitizePdfText(`${dataset.subtitulo}  |  Moneda base: ${dataset.monedaBase}  |  Solicitado por: ${dataset.generatedByEmail}`), {
      x: MARGIN,
      y,
      size: 7.8,
      font: fonts.regular,
      color: COLORS.slate700,
    });
    y -= 12;

    const filterEntries = Object.entries(dataset.filtrosAplicados).filter(
      ([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0),
    );
    const filtersText =
      filterEntries.length === 0
        ? 'Filtros aplicados: Ninguno (consulta completa en alcance)'
        : `Filtros aplicados: ${filterEntries
            .map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('/') : String(v)}`)
            .join(' · ')}`;
    const filterLines = wrapPdfText(filtersText, fonts.regular, 7.2, CONTENT_W);
    for (const line of filterLines.slice(0, 2)) {
      page.drawText(line, { x: MARGIN, y, size: 7.2, font: fonts.regular, color: COLORS.slate500 });
      y -= 9.5;
    }
    y -= 4;
  }

  return y;
}

function drawTableHeaderRow(
  page: PDFPage,
  y: number,
  columns: readonly ReportColumn[],
  colWidths: readonly number[],
  fontBold: PDFFont,
): number {
  const rowHeight = 18;
  page.drawRectangle({
    x: MARGIN,
    y: y - rowHeight,
    width: CONTENT_W,
    height: rowHeight,
    color: COLORS.navy,
  });

  let x = MARGIN;
  for (let i = 0; i < columns.length; i += 1) {
    const col = columns[i]!;
    const width = colWidths[i]!;
    const label = wrapPdfText(col.header, fontBold, HEADER_FONT_SIZE, Math.max(20, width - CELL_PADDING_X * 2))[0] ?? '';
    if (col.align === 'right') {
      drawRightAlignedText(page, label, x + width - CELL_PADDING_X, y - 12, fontBold, HEADER_FONT_SIZE, COLORS.white);
    } else {
      page.drawText(label, { x: x + CELL_PADDING_X, y: y - 12, size: HEADER_FONT_SIZE, font: fontBold, color: COLORS.white });
    }
    x += width;
  }
  return y - rowHeight;
}

function drawLandscapeFooter(page: PDFPage, font: PDFFont, pageNumber: number, totalPages: number, dataset: ReportDataset): void {
  const footerY = 20;
  page.drawLine({
    start: { x: MARGIN, y: footerY + 11 },
    end: { x: LANDSCAPE_WIDTH - MARGIN, y: footerY + 11 },
    thickness: 0.6,
    color: COLORS.slate200,
  });
  const left = sanitizePdfText(`InvoiceH · Informe ${dataset.tipoInforme} (${dataset.reportId.slice(0, 8)}) · Confidencial`);
  page.drawText(left, { x: MARGIN, y: footerY, size: 7.2, font, color: COLORS.slate500 });
  drawRightAlignedText(page, `Pagina ${pageNumber} de ${totalPages}`, LANDSCAPE_WIDTH - MARGIN, footerY, font, 7.2, COLORS.slate500);
}

export class PdfReportExporter implements IReportExporter {
  readonly formato = 'PDF' as const;
  readonly mimeType = 'application/pdf' as const;
  readonly fileExtension = 'pdf' as const;

  async export(dataset: ReportDataset): Promise<ExportedReportArtifact> {
    const pdfDoc = await PDFDocument.create();
    const fixedDate = new Date(dataset.generatedAtUtc);
    pdfDoc.setTitle(sanitizePdfText(dataset.titulo));
    pdfDoc.setAuthor('InvoiceH - TurbineH');
    pdfDoc.setSubject(sanitizePdfText(dataset.subtitulo));
    pdfDoc.setCreator('InvoiceH ReportExporter (pdf-lib)');
    pdfDoc.setProducer('pdf-lib');
    pdfDoc.setCreationDate(fixedDate);
    pdfDoc.setModificationDate(fixedDate);

    const regular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fonts = { regular, bold };

    const colWidths = computeColumnWidths(dataset.columns, CONTENT_W);

    const pages: PDFPage[] = [];
    let currentPage = pdfDoc.addPage([LANDSCAPE_WIDTH, LANDSCAPE_HEIGHT]);
    pages.push(currentPage);

    let y = drawLandscapeHeader(currentPage, fonts, dataset, true);
    y = drawTableHeaderRow(currentPage, y, dataset.columns, colWidths, bold);

    const addNextPage = () => {
      currentPage = pdfDoc.addPage([LANDSCAPE_WIDTH, LANDSCAPE_HEIGHT]);
      pages.push(currentPage);
      y = drawLandscapeHeader(currentPage, fonts, dataset, false);
      y = drawTableHeaderRow(currentPage, y, dataset.columns, colWidths, bold);
    };

    if (dataset.rows.length === 0) {
      currentPage.drawRectangle({
        x: MARGIN,
        y: y - 24,
        width: CONTENT_W,
        height: 24,
        color: COLORS.slate100,
      });
      currentPage.drawText('No se encontraron registros para los filtros seleccionados.', {
        x: MARGIN + 8,
        y: y - 15,
        size: 8,
        font: regular,
        color: COLORS.slate500,
      });
      y -= 28;
    } else {
      for (let rowIdx = 0; rowIdx < dataset.rows.length; rowIdx += 1) {
        const row = dataset.rows[rowIdx]!;
        const wrappedCells = dataset.columns.map((col, idx) => {
          const width = Math.max(20, (colWidths[idx] ?? 40) - CELL_PADDING_X * 2);
          return wrapPdfText(row[col.key] ?? '', regular, CELL_FONT_SIZE, width).slice(0, 3);
        });
        const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
        const rowHeight = maxLines * LINE_HEIGHT + ROW_PADDING_Y * 2;

        if (y - rowHeight < BOTTOM_LIMIT) {
          addNextPage();
        }

        if (rowIdx % 2 === 1) {
          currentPage.drawRectangle({
            x: MARGIN,
            y: y - rowHeight,
            width: CONTENT_W,
            height: rowHeight,
            color: COLORS.slate100,
          });
        }

        let x = MARGIN;
        for (let colIdx = 0; colIdx < dataset.columns.length; colIdx += 1) {
          const col = dataset.columns[colIdx]!;
          const width = colWidths[colIdx]!;
          const lines = wrappedCells[colIdx] ?? [''];
          for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
            const lineY = y - ROW_PADDING_Y - CELL_FONT_SIZE - lineIdx * LINE_HEIGHT;
            const text = lines[lineIdx] ?? '';
            if (col.align === 'right') {
              drawRightAlignedText(currentPage, text, x + width - CELL_PADDING_X, lineY, regular, CELL_FONT_SIZE, COLORS.slate900);
            } else {
              currentPage.drawText(text, {
                x: x + CELL_PADDING_X,
                y: lineY,
                size: CELL_FONT_SIZE,
                font: regular,
                color: COLORS.slate900,
              });
            }
          }
          x += width;
        }

        y -= rowHeight;
        currentPage.drawLine({
          start: { x: MARGIN, y },
          end: { x: LANDSCAPE_WIDTH - MARGIN, y },
          thickness: 0.35,
          color: COLORS.slate200,
        });
      }
    }

    // Caja de resumen en moneda base
    if (dataset.summary.length > 0) {
      const boxHeight = 20 + Math.ceil(dataset.summary.length / 3) * 18 + 10;
      if (y - boxHeight - 12 < BOTTOM_LIMIT) {
        currentPage = pdfDoc.addPage([LANDSCAPE_WIDTH, LANDSCAPE_HEIGHT]);
        pages.push(currentPage);
        y = drawLandscapeHeader(currentPage, fonts, dataset, false);
      }

      const boxTop = y - 10;
      currentPage.drawRectangle({
        x: MARGIN,
        y: boxTop - boxHeight,
        width: CONTENT_W,
        height: boxHeight,
        color: COLORS.slate100,
        borderColor: COLORS.slate200,
        borderWidth: 0.8,
      });

      currentPage.drawText(sanitizePdfText(`RESUMEN EN MONEDA BASE (${dataset.monedaBase})`), {
        x: MARGIN + 10,
        y: boxTop - 14,
        size: 8,
        font: bold,
        color: COLORS.navy,
      });

      const colStep = (CONTENT_W - 20) / 3;
      dataset.summary.forEach((metric, index) => {
        const colIndex = index % 3;
        const rowIndex = Math.floor(index / 3);
        const mx = MARGIN + 10 + colIndex * colStep;
        const my = boxTop - 30 - rowIndex * 18;
        currentPage.drawText(sanitizePdfText(`${metric.label}: `), {
          x: mx,
          y: my,
          size: 7.5,
          font: regular,
          color: COLORS.slate500,
        });
        const labelW = regular.widthOfTextAtSize(sanitizePdfText(`${metric.label}: `), 7.5);
        currentPage.drawText(sanitizePdfText(metric.value), {
          x: mx + labelW,
          y: my,
          size: 8,
          font: bold,
          color: COLORS.slate900,
        });
      });
    }

    const totalPages = pages.length;
    pages.forEach((page, idx) => {
      drawLandscapeFooter(page, regular, idx + 1, totalPages, dataset);
    });

    const bytes = await pdfDoc.save();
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

/** Fábrica concreta para exportación PDF (`pdf-lib`, **Factory Method**). */
export class PdfExporterFactory extends ReportExporterFactory {
  readonly formato = 'PDF' as const;

  createExporter(): IReportExporter {
    return new PdfReportExporter();
  }
}
