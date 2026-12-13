import { degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { cents, centsToDecimalString } from '../../shared/money';

/**
 * Utilidades puras compartidas por los generadores PDF (`pdf-lib`, 100 % V8 isolate).
 * - Saneamiento WinAnsi determinista sin excepciones de codificación.
 * - Formato exacto al céntimo en convención española (`1.234,56 EUR` / `-363,00 EUR`, `NFR-22`).
 * - Cabecera corporativa vectorial TurbineH / InvoiceH (`FR-08`) y marca de agua de borrador (`FR-58`).
 */

export const PDF_TEMPLATE_VERSION = 'v1';

export const A4_WIDTH = 595.28;
export const A4_HEIGHT = 841.89;
export const PAGE_MARGIN = 40;
export const CONTENT_WIDTH = A4_WIDTH - PAGE_MARGIN * 2;

export const COLORS = {
  navy: rgb(0.08, 0.14, 0.25),
  slate900: rgb(0.09, 0.13, 0.2),
  slate700: rgb(0.27, 0.33, 0.42),
  slate500: rgb(0.45, 0.51, 0.59),
  slate200: rgb(0.86, 0.89, 0.93),
  slate100: rgb(0.95, 0.96, 0.98),
  teal: rgb(0.05, 0.52, 0.5),
  amberBg: rgb(1, 0.97, 0.91),
  amberText: rgb(0.65, 0.35, 0.03),
  rose: rgb(0.75, 0.14, 0.2),
  roseBg: rgb(0.99, 0.94, 0.95),
  white: rgb(1, 1, 1),
} as const;

const WINANSI_SPECIAL_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/[\u201C\u201D\u00AB\u00BB]/g, '"'],
  [/[\u2018\u2019]/g, "'"],
  [/[\u2014\u2013\u2212]/g, '-'],
  [/\u2026/g, '...'],
  [/\u00A0/g, ' '],
  [/[\u2022\u00B7]/g, '-'],
];

/**
 * Sanea cualquier cadena a texto seguro para WinAnsi (`StandardFonts.Helvetica*` en `pdf-lib`):
 * reemplaza comillas curvas, guiones largos, elipsis y espacios no separables por ASCII y sustituye
 * cualquier carácter fuera de WinAnsi (ej. emojis o alfabetos no latinos) por `'?'`.
 */
export function sanitizePdfText(input: string): string {
  let result = input;
  for (const [pattern, replacement] of WINANSI_SPECIAL_REPLACEMENTS) {
    result = result.replace(pattern, replacement);
  }
  let out = '';
  for (const char of result) {
    const code = char.codePointAt(0) ?? 0;
    if (
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff) ||
      code === 0x20ac // €
    ) {
      out += char;
    } else if (code === 0x09) {
      out += ' ';
    } else if (code === 0x0a || code === 0x0d) {
      out += ' ';
    } else {
      out += '?';
    }
  }
  return out;
}

/** Formatea céntimos enteros en convención española (`1.234,56 EUR` o `-363,00 EUR`), sin coma flotante. */
export function formatPdfMoney(amountCents: number, currency: string): string {
  const canonical = centsToDecimalString(cents(amountCents));
  const negative = canonical.startsWith('-');
  const unsigned = negative ? canonical.slice(1) : canonical;
  const [intPart = '0', decPart = '00'] = unsigned.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cur = sanitizePdfText(currency.toUpperCase());
  return `${negative ? '-' : ''}${grouped},${decPart} ${cur}`;
}

/** Formatea puntos básicos a porcentaje español (`2100` → `21,00 %`). */
export function formatPdfBps(bps: number): string {
  return `${centsToDecimalString(cents(bps)).replace('.', ',')} %`;
}

/** Formatea cantidades ×100 (`150` → `1,50`, `100` → `1,00`). */
export function formatPdfQuantity(cantidadX100: number): string {
  return centsToDecimalString(cents(cantidadX100)).replace('.', ',');
}

/** Formatea fecha `YYYY-MM-DD` a `DD/MM/YYYY` para lectura natural en el PDF. */
export function formatPdfDate(date: string | null | undefined): string {
  if (!date) return '-';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return sanitizePdfText(date);
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/** Divide un texto en líneas ajustadas a `maxWidth` usando la métrica real de `font`. */
export function wrapPdfText(rawText: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const text = sanitizePdfText(rawText).trim();
  if (text.length === 0) return [''];

  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  const pushOversizedWord = (word: string) => {
    let chunk = '';
    for (const ch of word) {
      const candidate = chunk + ch;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth || chunk.length === 0) {
        chunk = candidate;
      } else {
        lines.push(chunk);
        chunk = ch;
      }
    }
    if (chunk.length > 0) current = chunk;
  };

  for (const word of words) {
    if (current.length === 0) {
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
      } else {
        pushOversizedWord(word);
      }
    } else {
      const candidate = `${current} ${word}`;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = '';
        if (font.widthOfTextAtSize(word, size) <= maxWidth) {
          current = word;
        } else {
          pushOversizedWord(word);
        }
      }
    }
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

export function drawRightAlignedText(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color = COLORS.slate900,
): void {
  const safe = sanitizePdfText(text);
  const width = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, { x: rightX - width, y, size, font, color });
}

export interface CorporateHeaderOptions {
  documentLabel: string;
  documentNumber: string;
  subtitle?: string;
  accentColor?: ReturnType<typeof rgb>;
}

/** Cabecera corporativa vectorial de TurbineH / InvoiceH (`FR-08`). Devuelve la coordenada Y tras la cabecera. */
export function drawTurbineHHeader(
  page: PDFPage,
  fonts: { regular: PDFFont; bold: PDFFont },
  options: CorporateHeaderOptions,
): number {
  const accent = options.accentColor ?? COLORS.navy;
  const topY = A4_HEIGHT - PAGE_MARGIN;

  // Banda superior corporativa
  page.drawRectangle({ x: 0, y: A4_HEIGHT - 10, width: A4_WIDTH, height: 10, color: accent });

  // Emblema vectorial TurbineH (hexágono/turbina estilizada con 3 palas)
  const logoX = PAGE_MARGIN;
  const logoY = topY - 34;
  page.drawRectangle({ x: logoX, y: logoY, width: 32, height: 32, color: COLORS.navy });
  page.drawCircle({ x: logoX + 16, y: logoY + 16, size: 10, borderColor: COLORS.teal, borderWidth: 2 });
  page.drawCircle({ x: logoX + 16, y: logoY + 16, size: 3.5, color: COLORS.white });
  page.drawLine({ start: { x: logoX + 16, y: logoY + 16 }, end: { x: logoX + 16, y: logoY + 27 }, thickness: 2, color: COLORS.white });
  page.drawLine({ start: { x: logoX + 16, y: logoY + 16 }, end: { x: logoX + 26, y: logoY + 10 }, thickness: 2, color: COLORS.white });
  page.drawLine({ start: { x: logoX + 16, y: logoY + 16 }, end: { x: logoX + 6, y: logoY + 10 }, thickness: 2, color: COLORS.white });

  // Marca corporativa
  page.drawText('TURBINEH', { x: logoX + 42, y: topY - 17, size: 16, font: fonts.bold, color: COLORS.navy });
  page.drawText('InvoiceH - Plataforma de Facturacion', { x: logoX + 42, y: topY - 30, size: 8.5, font: fonts.regular, color: COLORS.slate500 });

  // Bloque derecho: tipo y número de documento
  drawRightAlignedText(page, options.documentLabel, A4_WIDTH - PAGE_MARGIN, topY - 14, fonts.bold, 12, accent);
  drawRightAlignedText(page, options.documentNumber, A4_WIDTH - PAGE_MARGIN, topY - 29, fonts.bold, 10.5, COLORS.slate900);
  if (options.subtitle) {
    drawRightAlignedText(page, options.subtitle, A4_WIDTH - PAGE_MARGIN, topY - 41, fonts.regular, 8, COLORS.slate500);
  }

  const lineY = topY - 48;
  page.drawLine({
    start: { x: PAGE_MARGIN, y: lineY },
    end: { x: A4_WIDTH - PAGE_MARGIN, y: lineY },
    thickness: 1,
    color: COLORS.slate200,
  });

  return lineY - 14;
}

/** Marca de agua diagonal semitransparente para vista previa de borrador (`FR-58`). */
export function drawDraftWatermark(page: PDFPage, fontBold: PDFFont): void {
  const text = 'BORRADOR - SIN VALIDEZ LEGAL';
  page.drawText(text, {
    x: 85,
    y: 270,
    size: 28,
    font: fontBold,
    color: COLORS.rose,
    opacity: 0.14,
    rotate: degrees(35),
  });
}

/** Pie legal con paginación y versión de plantilla en todas las páginas. */
export function drawDocumentFooter(
  page: PDFPage,
  font: PDFFont,
  pageNumber: number,
  totalPages: number,
  issuerName: string,
  issuerTaxId: string,
): void {
  const footerY = 26;
  page.drawLine({
    start: { x: PAGE_MARGIN, y: footerY + 12 },
    end: { x: A4_WIDTH - PAGE_MARGIN, y: footerY + 12 },
    thickness: 0.6,
    color: COLORS.slate200,
  });
  const left = sanitizePdfText(`${issuerName} (${issuerTaxId}) - InvoiceH - Plantilla ${PDF_TEMPLATE_VERSION}`);
  page.drawText(left, { x: PAGE_MARGIN, y: footerY, size: 7.5, font, color: COLORS.slate500 });
  drawRightAlignedText(page, `Pagina ${pageNumber} de ${totalPages}`, A4_WIDTH - PAGE_MARGIN, footerY, font, 7.5, COLORS.slate500);
}

/** Calcula el digest SHA-256 hexadecimal (64 caracteres) usando Web Crypto API. */
export async function computeSha256Hex(data: Uint8Array | ArrayBuffer): Promise<string> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
