import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentRepository } from '../../src/infrastructure/db/repositories/document-repository';
import { computeSha256Hex } from '../../src/infrastructure/pdf/pdf-helpers';
import {
  AttachmentResponseSchema,
  AttachmentsListResponseSchema,
  DeleteDocumentResponseSchema,
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_ATTACHMENTS_PER_ENTITY,
} from '../../src/shared/schemas/documents';
import { MAX_MULTIPART_BODY_BYTES } from '../../src/worker/http-helpers';
import worker from '../../src/worker/index';
import { auditByRequest, auditFor, ensureSeed, loginOk, SEED_IDS, uniqueIp } from './auth-helpers';
import { BILLING_SEED, call, createInvoice, emitOk, expectDbFailure, getInvoice, lineBody, seriesLastNumber } from './billing-helpers';
import { addDays, CLIENT_SEED, expectError, expectForbiddenAudited, insertDelegationDirect, todayBd } from './client-helpers';

const LUCIA = SEED_IDS.LECTOR;
const JAVIER = '00000000-0000-4000-8000-000000000004';
const { INVOICE, QUOTE, SERIES, CONCEPT } = BILLING_SEED;

const VALID_PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0x65, 0x6f, 0x66]); // %PDF-1.7\n%eof
const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);

let lucia = '';
let javier = '';
let admin = '';
let superadmin = '';

async function uploadMultipart(
  path: string,
  cookie: string | null,
  file: { name: string; type: string; bytes: Uint8Array },
): Promise<Response> {
  const form = new FormData();
  const copy = new Uint8Array(file.bytes.byteLength);
  copy.set(file.bytes);
  form.append('file', new File([copy], file.name, { type: file.type }));

  const headers = new Headers({ Accept: 'application/json', 'CF-Connecting-IP': uniqueIp() });
  if (cookie) headers.set('Cookie', cookie);
  const ctx = createExecutionContext();
  const response = await worker.fetch(new Request(`http://localhost/api/v1${path}`, { method: 'POST', headers, body: form }), env, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

async function rawPost(path: string, cookie: string, body: string, contentType: string, withContentLength = false): Promise<Response> {
  const headers = new Headers({ Accept: 'application/json', 'CF-Connecting-IP': uniqueIp(), Cookie: cookie, 'Content-Type': contentType });
  if (withContentLength) headers.set('Content-Length', String(new TextEncoder().encode(body).byteLength));
  const ctx = createExecutionContext();
  const response = await worker.fetch(new Request(`http://localhost/api/v1${path}`, { method: 'POST', headers, body }), env, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

async function listR2Keys(prefix?: string): Promise<string[]> {
  const listed = await env.STORAGE.list(prefix ? { prefix } : undefined);
  return listed.objects.map((o) => o.key);
}

beforeAll(async () => {
  await ensureSeed();
  lucia = await loginOk('lector@turbineh.com');
  javier = await loginOk('lector2@turbineh.com');
  admin = await loginOk('admin@turbineh.com');
  superadmin = await loginOk('superadmin@turbineh.com');
});

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SLICE-06 — PDFs inmutables en R2, vista previa borrador, SecureDocumentProxy y DocumentoAdjunto', () => {
  it('emitir una factura genera y sella automáticamente el PDF inmutable en R2, fija ruta_pdf, crea fila documentos y audita INVOICE_PDF_GENERATED', async () => {
    const draft = await createInvoice(lucia, {
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      fechaEmisionPrevista: '2026-12-15',
      lineas: [lineBody({ conceptoCatalogoId: CONCEPT.MNT, precioUnitarioCents: 45_000 })],
    });
    expect(draft.pdfDocumentId).toBeNull();

    const emitted = await emitOk(lucia, draft.id, draft.version, { fechaEmision: '2026-12-15' });
    expect(emitted.invoice.pdfDocumentId).not.toBeNull();
    const expectedR2Key = `invoices/2026/FAC/${draft.id}.pdf`;

    const r2Obj = await env.STORAGE.get(expectedR2Key);
    expect(r2Obj).not.toBeNull();
    const r2Bytes = new Uint8Array(await r2Obj!.arrayBuffer());
    expect(new TextDecoder().decode(r2Bytes.slice(0, 5))).toBe('%PDF-');
    const loadedPdf = await PDFDocument.load(r2Bytes);
    expect(loadedPdf.getPageCount()).toBeGreaterThanOrEqual(1);
    const r2Sha = await computeSha256Hex(r2Bytes);

    const invRow = await env.DB.prepare('SELECT ruta_pdf FROM facturas WHERE id = ?').bind(draft.id).first<{ ruta_pdf: string | null }>();
    expect(invRow?.ruta_pdf).toBe(expectedR2Key);

    const docRow = await env.DB.prepare('SELECT id, tipo_documento, inmutable, sha256, r2_key FROM documentos WHERE id = ?')
      .bind(emitted.invoice.pdfDocumentId)
      .first<{ id: string; tipo_documento: string; inmutable: number; sha256: string; r2_key: string }>();
    expect(docRow).toEqual({
      id: emitted.invoice.pdfDocumentId,
      tipo_documento: 'FACTURA_PDF',
      inmutable: 1,
      sha256: r2Sha,
      r2_key: expectedR2Key,
    });

    const pdfAudits = await auditFor('INVOICE_PDF_GENERATED', draft.id);
    expect(pdfAudits).toHaveLength(1);
  });

  it('inmutabilidad histórica (Q-06, NFR-37): editar datos fiscales del cliente tras emitir no altera el PDF; los triggers bloquean UPDATE/DELETE', async () => {
    const draft = await createInvoice(lucia, {
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      fechaEmisionPrevista: '2026-12-15',
      lineas: [lineBody({ descripcion: 'Servicio inmutable', precioUnitarioCents: 20_000 })],
    });
    const emitted = await emitOk(lucia, draft.id, draft.version, { fechaEmision: '2026-12-15' });
    const pdfDocId = emitted.invoice.pdfDocumentId!;

    const firstDownload = await call(`/invoices/${draft.id}/pdf`, { cookie: lucia });
    expect(firstDownload.status).toBe(200);
    expect(firstDownload.headers.get('Content-Type')).toBe('application/pdf');
    expect(firstDownload.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(firstDownload.headers.get('Cache-Control')).toBe('private, no-store');
    const firstBytes = new Uint8Array(await firstDownload.arrayBuffer());
    const firstSha = await computeSha256Hex(firstBytes);

    // Modificar los datos fiscales del cliente en BD después de emitir la factura
    await env.DB.prepare("UPDATE datos_fiscales SET razon_social = 'Norte Solar Cambiada S.L.' WHERE cliente_id = ?")
      .bind(CLIENT_SEED.NORTE_SOLAR)
      .run();

    const secondDownload = await call(`/invoices/${draft.id}/pdf`, { cookie: lucia });
    expect(secondDownload.status).toBe(200);
    const secondBytes = new Uint8Array(await secondDownload.arrayBuffer());
    const secondSha = await computeSha256Hex(secondBytes);
    expect(secondSha).toBe(firstSha);
    expect(secondBytes).toEqual(firstBytes);

    // Triggers SQLite de inmutabilidad: UPDATE ruta_pdf en facturas, DELETE y UPDATE en documentos(inmutable=1)
    expect(await expectDbFailure("UPDATE facturas SET ruta_pdf = 'invoices/hack.pdf' WHERE id = ?", draft.id)).toMatch(/Q-06\/NFR-37/);
    expect(await expectDbFailure('DELETE FROM documentos WHERE id = ?', pdfDocId)).toMatch(/Q-06\/NFR-37/);
    expect(await expectDbFailure("UPDATE documentos SET nombre_original = 'hack.pdf' WHERE id = ?", pdfDocId)).toMatch(/Q-06\/NFR-37/);

    // Restaurar razón social original del cliente del seed
    await env.DB.prepare("UPDATE datos_fiscales SET razon_social = 'Norte Solar Energía S.L.' WHERE cliente_id = ?")
      .bind(CLIENT_SEED.NORTE_SOLAR)
      .run();
  });

  it('vista previa PDF previa a la emisión (FR-58): 200 application/pdf sin escribir en R2 ni consumir serie; en factura emitida → 422', async () => {
    const draft = await createInvoice(lucia, {
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      fechaEmisionPrevista: '2026-12-15',
      lineas: [lineBody({ descripcion: 'Concepto vista previa', precioUnitarioCents: 15_000 })],
    });
    const seriesBefore = await seriesLastNumber(SERIES.FAC);
    const r2Before = await listR2Keys(`invoices/2026/FAC/${draft.id}`);

    const previewRes = await call(`/invoices/${draft.id}/preview-pdf`, { cookie: lucia });
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get('Content-Type')).toBe('application/pdf');
    const previewBytes = new Uint8Array(await previewRes.arrayBuffer());
    expect(new TextDecoder().decode(previewBytes.slice(0, 5))).toBe('%PDF-');
    const loaded = await PDFDocument.load(previewBytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);

    expect(await seriesLastNumber(SERIES.FAC)).toBe(seriesBefore);
    expect(await listR2Keys(`invoices/2026/FAC/${draft.id}`)).toEqual(r2Before);

    // Sobre una factura ya emitida → 422
    const onIssued = await call(`/invoices/${INVOICE.EMITIDA_NS}/preview-pdf`, { cookie: lucia });
    await expectError(onIssued, 422);
  });

  it('descarga protegida por SecureDocumentProxy (FR-77, NFR-45): 401 sin sesión, cartera/delegación para LECTOR, 403+AUTHZ_DENIED fuera de cartera y 200 para ADMIN', async () => {
    // Sellado perezoso único sobre factura emitida pre-sembrada FAC-2026-000001 (Norte Solar — cartera de Lucía)
    const first = await call(`/invoices/${INVOICE.EMITIDA_NS}/pdf`, { cookie: lucia });
    expect(first.status).toBe(200);
    const inv = await getInvoice(lucia, INVOICE.EMITIDA_NS);
    expect(inv.pdfDocumentId).not.toBeNull();
    const docId = inv.pdfDocumentId!;

    // Sin sesión → 401
    const unauth = await call(`/documents/${docId}/download`);
    expect(unauth.status).toBe(401);

    // LECTOR titular (Lucía) → 200 + DOCUMENT_DOWNLOADED
    const okLucia = await call(`/documents/${docId}/download?disposition=inline`, { cookie: lucia });
    expect(okLucia.status).toBe(200);
    expect(okLucia.headers.get('Content-Disposition')).toContain('inline');
    expect((await auditByRequest(okLucia.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['DOCUMENT_DOWNLOADED']);

    // LECTOR fuera de cartera (Javier) → 403 + AUTHZ_DENIED
    await expectForbiddenAudited(await call(`/documents/${docId}/download`, { cookie: javier }), JAVIER);

    // Con delegación temporal vigente de Lucía hacia Javier → 200 + DOCUMENT_DOWNLOADED
    const today = todayBd();
    await insertDelegationDirect({
      cedente: LUCIA,
      receptor: JAVIER,
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      fechaInicio: addDays(today, -1),
      fechaFin: addDays(today, 2),
      activa: 1,
    });
    const okDelegated = await call(`/documents/${docId}/download`, { cookie: javier });
    expect(okDelegated.status).toBe(200);
    expect((await auditByRequest(okDelegated.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['DOCUMENT_DOWNLOADED']);

    // ADMINISTRADOR (alcance global) → 200 + DOCUMENT_DOWNLOADED
    const okAdmin = await call(`/documents/${docId}/download`, { cookie: admin });
    expect(okAdmin.status).toBe(200);
    expect((await auditByRequest(okAdmin.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['DOCUMENT_DOWNLOADED']);

    // Limpiar delegación creada para no afectar tests posteriores
    await env.DB.prepare('DELETE FROM delegaciones_temporales WHERE cedente_usuario_id = ? AND receptor_usuario_id = ?')
      .bind(LUCIA, JAVIER)
      .run();
  });

  it('adjuntos en clientes, facturas y presupuestos (FR-85, FR-86): subida, listado sin r2Key, descarga exacta, borrado y rechazo de fraude/inmutables', async () => {
    const targets: Array<{ path: string; file: { name: string; type: string; bytes: Uint8Array } }> = [
      { path: `/clients/${CLIENT_SEED.NORTE_SOLAR}/attachments`, file: { name: 'Contrato Marco.pdf', type: 'application/pdf', bytes: VALID_PDF_BYTES } },
      { path: `/invoices/${INVOICE.EMITIDA_NS}/attachments`, file: { name: 'Justificante.png', type: 'image/png', bytes: VALID_PNG_BYTES } },
      { path: `/quotes/${QUOTE.ACEPTADO_NS}/attachments`, file: { name: 'Aceptacion_Firmada.pdf', type: 'application/pdf', bytes: VALID_PDF_BYTES } },
    ];

    for (const target of targets) {
      const uploadRes = await uploadMultipart(target.path, lucia, target.file);
      expect(uploadRes.status).toBe(201);
      const rawText = await uploadRes.text();
      expect(rawText).not.toContain('r2Key');
      expect(rawText).not.toContain('r2_key');
      const { attachment } = AttachmentResponseSchema.parse(JSON.parse(rawText));
      expect(attachment.inmutable).toBe(false);
      expect(attachment.downloadPath).toBe(`/api/v1/documents/${attachment.id}/download`);
      expect((await auditByRequest(uploadRes.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['DOCUMENT_UPLOADED']);

      // Listado no expone r2Key
      const listRes = await call(target.path, { cookie: lucia });
      expect(listRes.status).toBe(200);
      const listRaw = await listRes.text();
      expect(listRaw).not.toContain('r2Key');
      const { attachments } = AttachmentsListResponseSchema.parse(JSON.parse(listRaw));
      expect(attachments.some((a) => a.id === attachment.id)).toBe(true);

      // Descarga binaria idéntica byte a byte
      const dlRes = await call(`/documents/${attachment.id}/download`, { cookie: lucia });
      expect(dlRes.status).toBe(200);
      expect(new Uint8Array(await dlRes.arrayBuffer())).toEqual(target.file.bytes);

      // Javier (fuera de cartera de Norte Solar) recibe 403 + AUTHZ_DENIED
      await expectForbiddenAudited(await call(`/documents/${attachment.id}/download`, { cookie: javier }), JAVIER);

      // Borrado elimina D1 + R2 y audita DOCUMENT_DELETED
      const rowBefore = await env.DB.prepare('SELECT r2_key FROM documentos WHERE id = ?').bind(attachment.id).first<{ r2_key: string }>();
      expect(rowBefore).not.toBeNull();
      const delRes = await call(`/documents/${attachment.id}`, { method: 'DELETE', cookie: lucia });
      expect(delRes.status).toBe(200);
      expect(DeleteDocumentResponseSchema.parse(await delRes.json())).toEqual({ deleted: true, documentId: attachment.id });
      expect((await auditByRequest(delRes.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['DOCUMENT_DELETED']);
      expect(await env.STORAGE.head(rowBefore!.r2_key)).toBeNull();
      expect(await env.DB.prepare('SELECT id FROM documentos WHERE id = ?').bind(attachment.id).first()).toBeNull();
    }

    // Intento de borrar FACTURA_PDF inmutable incluso como SUPERADMINISTRADOR → 422 IMMUTABLE_DOCUMENT
    const inv = await getInvoice(superadmin, INVOICE.EMITIDA_NS);
    const delImmutable = await call(`/documents/${inv.pdfDocumentId!}`, { method: 'DELETE', cookie: superadmin });
    const immErr = await expectError(delImmutable, 422);
    expect(immErr.details?.['rule']).toBe('IMMUTABLE_DOCUMENT');

    // Archivo fraudulento (HTML renombrado a .pdf) → 422 y cero objetos huérfanos en R2
    const keysBeforeFraud = await listR2Keys(`attachments/clients/${CLIENT_SEED.NORTE_SOLAR}/`);
    const fraudRes = await uploadMultipart(`/clients/${CLIENT_SEED.NORTE_SOLAR}/attachments`, lucia, {
      name: 'malicioso.pdf',
      type: 'application/pdf',
      bytes: new TextEncoder().encode('<html><script>alert(1)</script></html>'),
    });
    await expectError(fraudRes, 422);
    expect(await listR2Keys(`attachments/clients/${CLIENT_SEED.NORTE_SOLAR}/`)).toEqual(keysBeforeFraud);

    // Archivo > 5 MiB → 422 y cero objetos huérfanos en R2
    const huge = new Uint8Array(MAX_ATTACHMENT_SIZE_BYTES + 1);
    huge.set(VALID_PDF_BYTES, 0);
    const hugeRes = await uploadMultipart(`/clients/${CLIENT_SEED.NORTE_SOLAR}/attachments`, lucia, {
      name: 'enorme.pdf',
      type: 'application/pdf',
      bytes: huge,
    });
    await expectError(hugeRes, 422);
    expect(await listR2Keys(`attachments/clients/${CLIENT_SEED.NORTE_SOLAR}/`)).toEqual(keysBeforeFraud);
  });

  it('autoriza la subida ANTES de leer el cuerpo multipart: fuera de cartera → 403 + AUTHZ_DENIED aunque el cuerpo sea inválido; en cartera → 400', async () => {
    const targets = [
      `/clients/${CLIENT_SEED.NORTE_SOLAR}/attachments`,
      `/invoices/${INVOICE.EMITIDA_NS}/attachments`,
      `/quotes/${QUOTE.ACEPTADO_NS}/attachments`,
    ];
    for (const path of targets) {
      // Javier (fuera de cartera de Norte Solar) con un cuerpo que ni siquiera es multipart → 403, no 400
      await expectForbiddenAudited(await rawPost(path, javier, '{"no":"multipart"}', 'application/json'), JAVIER);
      // Lucía (titular) con el mismo cuerpo → 400 ValidationError en español
      const bad = await expectError(await rawPost(path, lucia, '{"no":"multipart"}', 'application/json'), 400);
      expect(bad.message).toContain('multipart/form-data');
    }
  });

  it('rechaza por Content-Length un cuerpo multipart que excede 5 MiB + margen antes de parsearlo (422 FILE_TOO_LARGE) sin objetos en R2', async () => {
    const prefix = `attachments/clients/${CLIENT_SEED.NORTE_SOLAR}/`;
    const keysBefore = await listR2Keys(prefix);
    // Observable: el rechazo ocurre antes de parsear el multipart, por lo que el Proxy nunca llega a ejecutarse.
    const proxyCountSpy = vi.spyOn(DocumentRepository.prototype, 'countAttachmentsByEntity');
    const boundary = 'invoicehBoundary0001';
    const envelopeHead = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="grande.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-`;
    const payload = envelopeHead + 'A'.repeat(MAX_MULTIPART_BODY_BYTES) + `\r\n--${boundary}--\r\n`;
    const res = await rawPost(`/clients/${CLIENT_SEED.NORTE_SOLAR}/attachments`, lucia, payload, `multipart/form-data; boundary=${boundary}`, true);
    const err = await expectError(res, 422);
    expect(err.details?.['rule']).toBe('FILE_TOO_LARGE');
    expect(err.details?.['maxBytes']).toBe(MAX_ATTACHMENT_SIZE_BYTES);
    expect(proxyCountSpy).not.toHaveBeenCalled();
    expect(await listR2Keys(prefix)).toEqual(keysBefore);
  });

  it('el tope de 20 adjuntos por entidad es atómico en D1: una subida concurrente que pasa la validación previa no crea el 21.º ni deja huérfanos en R2', async () => {
    const quoteId = QUOTE.ENVIADO_ALBA;
    const prefix = `attachments/quotes/${quoteId}/`;
    const clienteRow = await env.DB.prepare('SELECT cliente_id FROM presupuestos WHERE id = ?').bind(quoteId).first<{ cliente_id: string }>();
    const now = new Date().toISOString();
    const seededIds: string[] = [];
    for (let i = 0; i < MAX_ATTACHMENTS_PER_ENTITY; i++) {
      const id = crypto.randomUUID();
      seededIds.push(id);
      await env.DB.prepare(
        `INSERT INTO documentos (id, tipo_documento, entidad_tipo, entidad_id, cliente_id, nombre_original, mime_type, tamano_bytes, sha256, r2_key, inmutable, subido_por_usuario_id, created_at)
         VALUES (?, 'EVIDENCIA_PRESUPUESTO', 'PRESUPUESTO', ?, ?, ?, 'application/pdf', 13, ?, ?, 0, ?, ?)`,
      )
        .bind(id, quoteId, clienteRow!.cliente_id, `relleno-${i}.pdf`, 'a'.repeat(64), `${prefix}${id}_relleno-${i}.pdf`, SEED_IDS.ADMIN, now)
        .run();
    }
    try {
      const keysBefore = await listR2Keys(prefix);

      // Camino normal: el Proxy valida el tope antes de tocar R2
      const normal = await uploadMultipart(`/quotes/${quoteId}/attachments`, admin, { name: 'extra.pdf', type: 'application/pdf', bytes: VALID_PDF_BYTES });
      expect((await expectError(normal, 422)).details?.['rule']).toBe('MAX_ATTACHMENTS_REACHED');

      // Carrera simulada: el recuento previo ve 0 (otra subida aún no confirmada), pero el INSERT condicional lo impide
      vi.spyOn(DocumentRepository.prototype, 'countAttachmentsByEntity').mockResolvedValue(0);
      const raced = await uploadMultipart(`/quotes/${quoteId}/attachments`, admin, { name: 'carrera.pdf', type: 'application/pdf', bytes: VALID_PDF_BYTES });
      expect((await expectError(raced, 422)).details?.['rule']).toBe('MAX_ATTACHMENTS_REACHED');

      const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM documentos WHERE entidad_tipo = 'PRESUPUESTO' AND entidad_id = ?")
        .bind(quoteId)
        .first<{ n: number }>();
      expect(total?.n).toBe(MAX_ATTACHMENTS_PER_ENTITY);
      expect(await listR2Keys(prefix)).toEqual(keysBefore);
    } finally {
      for (const id of seededIds) {
        await env.DB.prepare('DELETE FROM documentos WHERE id = ?').bind(id).run();
      }
    }
  });
});
