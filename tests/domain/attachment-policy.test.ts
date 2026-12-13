import { describe, expect, it } from 'vitest';
import {
  buildAttachmentR2Key,
  buildLegalPdfR2Key,
  sanitizeAttachmentFilename,
  validateAttachmentPolicy,
} from '../../src/domain/documents/attachment-policy';
import { UnprocessableEntityError } from '../../src/shared/errors';
import { MAX_ATTACHMENTS_PER_ENTITY, MAX_ATTACHMENT_SIZE_BYTES } from '../../src/shared/schemas/documents';

function expectRule(fn: () => unknown, rule: string) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(UnprocessableEntityError);
    expect((error as UnprocessableEntityError).details?.['rule']).toBe(rule);
    return;
  }
  throw new Error(`Se esperaba UnprocessableEntityError(${rule}) pero la validación no falló.`);
}

const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]); // %PDF-1.7\n
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);

describe('attachment-policy — validación estricta de formato, magic bytes, tamaño y saneamiento (FR-85)', () => {
  it('acepta PDF, PNG, JPEG, WEBP, text/plain UTF-8 y text/csv UTF-8 con tildes dentro de 1 B .. 5 MiB', () => {
    const pdf = validateAttachmentPolicy({
      nombreOriginal: 'Contrato_2026.pdf',
      declaredMimeType: 'application/pdf',
      bytes: PDF_BYTES,
      currentEntityAttachmentCount: 0,
    });
    expect(pdf.mimeType).toBe('application/pdf');
    expect(pdf.tamanoBytes).toBe(PDF_BYTES.byteLength);

    expect(
      validateAttachmentPolicy({ nombreOriginal: 'logo.png', declaredMimeType: 'image/png', bytes: PNG_BYTES, currentEntityAttachmentCount: 0 }).mimeType,
    ).toBe('image/png');
    expect(
      validateAttachmentPolicy({ nombreOriginal: 'foto.jpg', declaredMimeType: 'image/jpeg', bytes: JPEG_BYTES, currentEntityAttachmentCount: 0 }).mimeType,
    ).toBe('image/jpeg');
    expect(
      validateAttachmentPolicy({ nombreOriginal: 'captura.webp', declaredMimeType: 'image/webp', bytes: WEBP_BYTES, currentEntityAttachmentCount: 0 }).mimeType,
    ).toBe('image/webp');

    const txtBytes = new TextEncoder().encode('Aprobación recibida por José Núñez — Málaga 2026\n');
    expect(
      validateAttachmentPolicy({ nombreOriginal: 'nota.txt', declaredMimeType: 'text/plain; charset=utf-8', bytes: txtBytes, currentEntityAttachmentCount: 0 })
        .mimeType,
    ).toBe('text/plain');

    const csvBytes = new TextEncoder().encode('concepto;importe\nAuditoría técnica;1200,00\n');
    expect(
      validateAttachmentPolicy({ nombreOriginal: 'desglose.csv', declaredMimeType: 'text/csv', bytes: csvBytes, currentEntityAttachmentCount: 0 }).mimeType,
    ).toBe('text/csv');

    // Exactamente 5 MiB (5.242.880 B) → aceptado
    const maxPdf = new Uint8Array(MAX_ATTACHMENT_SIZE_BYTES);
    maxPdf.set(PDF_BYTES, 0);
    expect(
      validateAttachmentPolicy({ nombreOriginal: 'grande.pdf', declaredMimeType: 'application/pdf', bytes: maxPdf, currentEntityAttachmentCount: 19 }).tamanoBytes,
    ).toBe(MAX_ATTACHMENT_SIZE_BYTES);
  });

  it('rechaza archivos vacíos (0 B → FILE_EMPTY) y archivos > 5 MiB (5.242.881 B → FILE_TOO_LARGE)', () => {
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'vacio.pdf', declaredMimeType: 'application/pdf', bytes: new Uint8Array(0), currentEntityAttachmentCount: 0 }),
      'FILE_EMPTY',
    );

    const tooLarge = new Uint8Array(MAX_ATTACHMENT_SIZE_BYTES + 1);
    tooLarge.set(PDF_BYTES, 0);
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'enorme.pdf', declaredMimeType: 'application/pdf', bytes: tooLarge, currentEntityAttachmentCount: 0 }),
      'FILE_TOO_LARGE',
    );
  });

  it('rechaza spoofing de MIME: .exe (MZ) o HTML declarado como application/pdf o image/png', () => {
    const exeBytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]); // MZ...
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'virus.pdf', declaredMimeType: 'application/pdf', bytes: exeBytes, currentEntityAttachmentCount: 0 }),
      'INVALID_FILE_TYPE',
    );

    const htmlBytes = new TextEncoder().encode('<html><body><script>alert(1)</script></body></html>');
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'falso.pdf', declaredMimeType: 'application/pdf', bytes: htmlBytes, currentEntityAttachmentCount: 0 }),
      'INVALID_FILE_TYPE',
    );
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'falso.png', declaredMimeType: 'image/png', bytes: htmlBytes, currentEntityAttachmentCount: 0 }),
      'INVALID_FILE_TYPE',
    );
    // PNG real declarado como PDF → inconsistente
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'mix.pdf', declaredMimeType: 'application/pdf', bytes: PNG_BYTES, currentEntityAttachmentCount: 0 }),
      'INVALID_FILE_TYPE',
    );
  });

  it('rechaza image/svg+xml, text/html, application/javascript y text/plain con <svg o bytes nulos 0x00', () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'icon.svg', declaredMimeType: 'image/svg+xml', bytes: svg, currentEntityAttachmentCount: 0 }),
      'INVALID_FILE_TYPE',
    );
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'index.html', declaredMimeType: 'text/html', bytes: new TextEncoder().encode('<html></html>'), currentEntityAttachmentCount: 0 }),
      'INVALID_FILE_TYPE',
    );
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'app.js', declaredMimeType: 'application/javascript', bytes: new TextEncoder().encode('console.log(1)'), currentEntityAttachmentCount: 0 }),
      'INVALID_FILE_TYPE',
    );
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'sneaky.txt', declaredMimeType: 'text/plain', bytes: svg, currentEntityAttachmentCount: 0 }),
      'INVALID_FILE_TYPE',
    );
    expectRule(
      () => validateAttachmentPolicy({ nombreOriginal: 'nulo.txt', declaredMimeType: 'text/plain', bytes: new Uint8Array([0x41, 0x00, 0x42]), currentEntityAttachmentCount: 0 }),
      'INVALID_FILE_TYPE',
    );
  });

  it('sanea nombres frente a path traversal, espacios, tildes y truncado a 80 caracteres conservando extensión', () => {
    expect(sanitizeAttachmentFilename('../../etc/passwd.pdf')).toBe('etc_passwd.pdf');
    expect(sanitizeAttachmentFilename('  Factura España — Árbol 2026.PDF  ')).toBe('factura_espana_arbol_2026.pdf');

    const longName = `${'a'.repeat(110)}.pdf`;
    const sanitized = sanitizeAttachmentFilename(longName);
    expect(sanitized.length).toBeLessThanOrEqual(80);
    expect(sanitized.endsWith('.pdf')).toBe(true);

    expect(buildLegalPdfR2Key(2026, 'FAC', 'inv-1')).toBe('invoices/2026/FAC/inv-1.pdf');
    expect(buildAttachmentR2Key('CLIENTE', 'cli-1', 'doc-1', 'etc_passwd.pdf')).toBe('attachments/clients/cli-1/doc-1_etc_passwd.pdf');
  });

  it('impone el límite máximo de 20 adjuntos por entidad (rechaza el 21.º con MAX_ATTACHMENTS_REACHED)', () => {
    expectRule(
      () =>
        validateAttachmentPolicy({
          nombreOriginal: 'extra.pdf',
          declaredMimeType: 'application/pdf',
          bytes: PDF_BYTES,
          currentEntityAttachmentCount: MAX_ATTACHMENTS_PER_ENTITY,
        }),
      'MAX_ATTACHMENTS_REACHED',
    );
  });
});
