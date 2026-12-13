import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';
import { PDFDocument } from 'pdf-lib';
import { CreditNotePdfGenerator } from '../../src/infrastructure/pdf/credit-note-pdf-generator';
import {
  ApproveCreditNoteResponseSchema,
  CreditNoteResponseSchema,
  CreditNotesListResponseSchema,
  InvoiceCreditNotesResponseSchema,
} from '../../src/shared/schemas/credit-notes';
import { auditByRequest, auditFor, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import { BILLING_SEED, call, createInvoice, emitOk, expectDbFailure, getInvoice, lineBody, seriesLastNumber } from './billing-helpers';
import { CLIENT_SEED, expectError, expectForbiddenAudited } from './client-helpers';

const LUCIA = SEED_IDS.LECTOR;
const ADMIN = SEED_IDS.ADMIN;
const JAVIER = '00000000-0000-4000-8000-000000000004';
const { INVOICE, SERIES, CONCEPT } = BILLING_SEED;

let lucia = '';
let javier = '';
let admin = '';
let superadmin = '';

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

async function createAndEmitInvoiceForNorteSolar(priceCents = 100_000) {
  const draft = await createInvoice(lucia, {
    clienteId: CLIENT_SEED.NORTE_SOLAR,
    fechaEmisionPrevista: '2026-12-15',
    lineas: [lineBody({ conceptoCatalogoId: CONCEPT.MNT, descripcion: 'Mantenimiento correctivo', precioUnitarioCents: priceCents, impuestoBps: 2100 })],
  });
  const emitted = await emitOk(lucia, draft.id, draft.version, { fechaEmision: '2026-12-15' });
  return emitted.invoice;
}

describe('SLICE-06 — Facturas Rectificativas / Notas de Crédito (FR-87, RB-07, RB-14, RB-15, RB-22, NFR-24)', () => {
  it('flujo completo PARCIAL + idempotencia: solicitud por LECTOR, bloqueo de aprobación para LECTOR, emisión atómica por ADMIN con PDF y saldo actualizado', async () => {
    const invoice = await createAndEmitInvoiceForNorteSolar(100_000); // total = 121_000 cents
    const recBefore = await seriesLastNumber(SERIES.REC);

    // LECTOR solicita rectificativa parcial (20_000 + 21% IVA = 24_200)
    const reqRes = await call(`/invoices/${invoice.id}/credit-notes`, {
      method: 'POST',
      cookie: lucia,
      body: {
        tipoRectificacion: 'PARCIAL',
        motivo: 'Descuento comercial pactado tras revisión técnica del servicio',
        lineas: [{ descripcion: 'Abono comercial', cantidadX100: 100, precioUnitarioCents: 20_000, descuentoBps: 0, impuestoBps: 2100 }],
      },
    });
    expect(reqRes.status).toBe(201);
    const { creditNote: requested } = CreditNoteResponseSchema.parse(await reqRes.json());
    expect(requested).toMatchObject({
      estado: 'PENDIENTE_APROBACION',
      numeroRectificativa: null,
      tipoRectificacion: 'PARCIAL',
      baseImponibleCents: 20_000,
      totalImpuestosCents: 4_200,
      importeRectificacionCents: 24_200,
    });
    expect(await seriesLastNumber(SERIES.REC)).toBe(recBefore);
    expect((await auditByRequest(reqRes.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['CREDIT_NOTE_REQUESTED']);

    // LECTOR intenta aprobarla → 403 + AUTHZ_DENIED
    await expectForbiddenAudited(
      await call(`/credit-notes/${requested.id}/approve-and-emit`, {
        method: 'POST',
        cookie: lucia,
        body: { version: requested.version, fechaEmision: '2026-12-15' },
      }),
      LUCIA,
    );

    // ADMINISTRADOR aprueba y emite con Idempotency-Key
    const idemKey = 'cn-approve-partial-key-0001';
    const approveRes = await call(`/credit-notes/${requested.id}/approve-and-emit`, {
      method: 'POST',
      cookie: admin,
      headers: { 'Idempotency-Key': idemKey },
      body: { version: requested.version, fechaEmision: '2026-12-15', comentarios: 'Aprobada por administración' },
    });
    expect(approveRes.status).toBe(200);
    const approved = ApproveCreditNoteResponseSchema.parse(await approveRes.json());
    expect(approved.creditNote.estado).toBe('EMITIDA');
    expect(approved.creditNote.numeroRectificativa).toBe('REC-2026-000001');
    expect(approved.creditNote.saldoFacturaAntesCents).toBe(121_000);
    expect(approved.creditNote.saldoFacturaDespuesCents).toBe(96_800);
    expect(approved.creditNote.saldoFavorClienteCents).toBe(0);
    expect(approved.creditNote.pdfDocumentId).not.toBeNull();
    expect(approved.invoice.estado).toBe('EMITIDA');
    expect(approved.invoice.saldoPendienteCents).toBe(96_800);
    expect(approved.invoice.totalRectificadoCents).toBe(24_200);
    expect(approved.invoice.importeRectificableRestanteCents).toBe(96_800);
    expect(await seriesLastNumber(SERIES.REC)).toBe(recBefore + 1);

    // PDF de la rectificativa descargable vía SecureDocumentProxy y recargable por pdf-lib
    const pdfRes = await call(`/documents/${approved.creditNote.pdfDocumentId!}/download`, { cookie: lucia });
    expect(pdfRes.status).toBe(200);
    const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer());
    expect(new TextDecoder().decode(pdfBytes.slice(0, 5))).toBe('%PDF-');
    expect((await PDFDocument.load(pdfBytes)).getPageCount()).toBeGreaterThanOrEqual(1);

    expect((await auditByRequest(approveRes.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual([
      'CREDIT_NOTE_EMITTED',
      'CREDIT_NOTE_PDF_GENERATED',
    ]);

    // Idempotencia: misma clave y mismo cuerpo → 200 con Idempotency-Replayed: true sin re-numerar ni volver a descontar saldo
    const replayRes = await call(`/credit-notes/${requested.id}/approve-and-emit`, {
      method: 'POST',
      cookie: admin,
      headers: { 'Idempotency-Key': idemKey },
      body: { version: requested.version, fechaEmision: '2026-12-15', comentarios: 'Aprobada por administración' },
    });
    expect(replayRes.status).toBe(200);
    expect(replayRes.headers.get('Idempotency-Replayed')).toBe('true');
    const replayed = ApproveCreditNoteResponseSchema.parse(await replayRes.json());
    expect(replayed.creditNote.numeroRectificativa).toBe('REC-2026-000001');
    expect(await seriesLastNumber(SERIES.REC)).toBe(recBefore + 1);
    expect((await getInvoice(admin, invoice.id)).saldoPendienteCents).toBe(96_800);

    // Misma clave con distinto cuerpo → 409
    const conflictRes = await call(`/credit-notes/${requested.id}/approve-and-emit`, {
      method: 'POST',
      cookie: admin,
      headers: { 'Idempotency-Key': idemKey },
      body: { version: requested.version, fechaEmision: '2026-12-16' },
    });
    await expectError(conflictRes, 409);

    // Listado por factura devuelve resumen y detalle
    const invCnRes = await call(`/invoices/${invoice.id}/credit-notes`, { cookie: lucia });
    expect(invCnRes.status).toBe(200);
    const invCn = InvoiceCreditNotesResponseSchema.parse(await invCnRes.json());
    expect(invCn.summary).toMatchObject({
      importeOriginalCents: 121_000,
      totalRectificadoCents: 24_200,
      importeRectificableRestanteCents: 96_800,
      saldoPendienteCents: 96_800,
      puedeSolicitarRectificativa: true,
    });
    expect(invCn.items).toHaveLength(1);
  });

  it('flujo TOTAL transiciona la factura original a RECTIFICADA, registra INVOICE_MARKED_RECTIFIED y bloquea nuevas rectificativas', async () => {
    const invoice = await createAndEmitInvoiceForNorteSolar(50_000); // total = 60_500

    const reqRes = await call(`/invoices/${invoice.id}/credit-notes`, {
      method: 'POST',
      cookie: lucia,
      body: {
        tipoRectificacion: 'TOTAL',
        motivo: 'Error en los conceptos facturados: se anula íntegramente mediante abono total',
      },
    });
    expect(reqRes.status).toBe(201);
    const { creditNote } = CreditNoteResponseSchema.parse(await reqRes.json());
    expect(creditNote.importeRectificacionCents).toBe(60_500);

    const approveRes = await call(`/credit-notes/${creditNote.id}/approve-and-emit`, {
      method: 'POST',
      cookie: admin,
      body: { version: creditNote.version, fechaEmision: '2026-12-15' },
    });
    expect(approveRes.status).toBe(200);
    const emitted = ApproveCreditNoteResponseSchema.parse(await approveRes.json());
    expect(emitted.invoice.estado).toBe('RECTIFICADA');
    expect(emitted.invoice.saldoPendienteCents).toBe(0);
    expect(emitted.invoice.importeRectificableRestanteCents).toBe(0);
    expect((await auditFor('INVOICE_MARKED_RECTIFIED', invoice.id)).length).toBe(1);

    // Intentar rectificar de nuevo una factura RECTIFICADA → 422
    const again = await call(`/invoices/${invoice.id}/credit-notes`, {
      method: 'POST',
      cookie: lucia,
      body: {
        tipoRectificacion: 'TOTAL',
        motivo: 'Intento duplicado sobre factura ya rectificada',
      },
    });
    await expectError(again, 422);
  });

  it('regla anti-autoaprobación (RB-07): ADMIN solicita > 500 € y no puede autoaprobarse (403 SELF_APPROVAL_FORBIDDEN); SUPERADMIN sí puede', async () => {
    const invoice = await createAndEmitInvoiceForNorteSolar(80_000); // total = 96_800 (> 50_000)

    const reqRes = await call(`/invoices/${invoice.id}/credit-notes`, {
      method: 'POST',
      cookie: admin,
      body: {
        tipoRectificacion: 'PARCIAL',
        motivo: 'Rectificación de 600 euros solicitada por administrador para probar RB-07',
        lineas: [{ descripcion: 'Abono > 500 EUR', cantidadX100: 100, precioUnitarioCents: 60_000, descuentoBps: 0, impuestoBps: 0 }],
      },
    });
    expect(reqRes.status).toBe(201);
    const { creditNote } = CreditNoteResponseSchema.parse(await reqRes.json());
    expect(creditNote.importeMonedaBaseCents).toBe(60_000);

    // Autoaprobación por el mismo ADMIN → 403 SELF_APPROVAL_FORBIDDEN + AUTHZ_DENIED
    const selfRes = await call(`/credit-notes/${creditNote.id}/approve-and-emit`, {
      method: 'POST',
      cookie: admin,
      body: { version: creditNote.version, fechaEmision: '2026-12-15' },
    });
    const auditedPayload = await expectForbiddenAudited(selfRes, ADMIN);
    expect(auditedPayload['rule']).toBe('SELF_APPROVAL_FORBIDDEN');

    // SUPERADMINISTRADOR (distinto usuario) sí puede aprobarla y emitirla → 200
    const superRes = await call(`/credit-notes/${creditNote.id}/approve-and-emit`, {
      method: 'POST',
      cookie: superadmin,
      body: { version: creditNote.version, fechaEmision: '2026-12-15' },
    });
    expect(superRes.status).toBe(200);
    const approved = ApproveCreditNoteResponseSchema.parse(await superRes.json());
    expect(approved.creditNote.estado).toBe('EMITIDA');
  });

  it('rechazo con motivo: estado RECHAZADA sin consumir serie ni alterar saldo, audita CREDIT_NOTE_REJECTED', async () => {
    const invoice = await createAndEmitInvoiceForNorteSolar(40_000); // total = 48_400
    const recBefore = await seriesLastNumber(SERIES.REC);

    const reqRes = await call(`/invoices/${invoice.id}/credit-notes`, {
      method: 'POST',
      cookie: lucia,
      body: {
        tipoRectificacion: 'PARCIAL',
        motivo: 'Solicitud que será rechazada por administración por falta de justificación',
        lineas: [{ descripcion: 'Abono improcedente', cantidadX100: 100, precioUnitarioCents: 10_000, descuentoBps: 0, impuestoBps: 2100 }],
      },
    });
    expect(reqRes.status).toBe(201);
    const { creditNote } = CreditNoteResponseSchema.parse(await reqRes.json());

    const rejRes = await call(`/credit-notes/${creditNote.id}/reject`, {
      method: 'POST',
      cookie: admin,
      body: { version: creditNote.version, comentarios: 'No consta acuerdo comercial de descuento' },
    });
    expect(rejRes.status).toBe(200);
    const { creditNote: rejected } = CreditNoteResponseSchema.parse(await rejRes.json());
    expect(rejected.estado).toBe('RECHAZADA');
    expect(rejected.numeroRectificativa).toBeNull();
    expect(await seriesLastNumber(SERIES.REC)).toBe(recBefore);
    expect((await getInvoice(admin, invoice.id)).saldoPendienteCents).toBe(48_400);
    expect((await auditByRequest(rejRes.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['CREDIT_NOTE_REJECTED']);
  });

  it('concurrencia optimista (FR-74 → 409) e inmutabilidad en BD mediante triggers SQLite (RB-14, RB-15)', async () => {
    const invoice = await createAndEmitInvoiceForNorteSolar(30_000);
    const reqRes = await call(`/invoices/${invoice.id}/credit-notes`, {
      method: 'POST',
      cookie: lucia,
      body: {
        tipoRectificacion: 'TOTAL',
        motivo: 'Prueba de concurrencia optimista y triggers SQLite de rectificativas',
      },
    });
    const { creditNote } = CreditNoteResponseSchema.parse(await reqRes.json());

    // Versión obsoleta → 409
    const stale = await call(`/credit-notes/${creditNote.id}/approve-and-emit`, {
      method: 'POST',
      cookie: admin,
      body: { version: 99, fechaEmision: '2026-12-15' },
    });
    await expectError(stale, 409);

    // Emitir correctamente
    const okRes = await call(`/credit-notes/${creditNote.id}/approve-and-emit`, {
      method: 'POST',
      cookie: admin,
      body: { version: creditNote.version, fechaEmision: '2026-12-15' },
    });
    expect(okRes.status).toBe(200);

    // Triggers SQLite impiden DELETE / UPDATE sobre la rectificativa emitida y sus líneas
    expect(await expectDbFailure('DELETE FROM facturas_rectificativas WHERE id = ?', creditNote.id)).toMatch(/RB-14/);
    expect(await expectDbFailure("UPDATE facturas_rectificativas SET motivo = 'Alterado' WHERE id = ?", creditNote.id)).toMatch(/RB-15/);
    expect(await expectDbFailure("UPDATE lineas_rectificativa SET descripcion = 'Alterada' WHERE rectificativa_id = ?", creditNote.id)).toMatch(/RB-15/);
    expect(await expectDbFailure('DELETE FROM lineas_rectificativa WHERE rectificativa_id = ?', creditNote.id)).toMatch(/RB-14/);
  });

  it('recuperación Q-06: si el PDF falla tras el lote D1, el reintento con la misma Idempotency-Key sella el PDF una sola vez sin re-numerar ni re-descontar saldo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const invoice = await createAndEmitInvoiceForNorteSolar(40_000); // total = 48_400
    const reqRes = await call(`/invoices/${invoice.id}/credit-notes`, {
      method: 'POST',
      cookie: lucia,
      body: {
        tipoRectificacion: 'PARCIAL',
        motivo: 'Abono parcial para verificar la recuperación del PDF legal',
        lineas: [{ descripcion: 'Abono parcial', cantidadX100: 100, precioUnitarioCents: 10_000, descuentoBps: 0, impuestoBps: 2100 }],
      },
    });
    expect(reqRes.status).toBe(201);
    const { creditNote } = CreditNoteResponseSchema.parse(await reqRes.json());
    const recBefore = await seriesLastNumber(SERIES.REC);

    // Fallo simulado de pdf-lib DESPUÉS de confirmar el lote atómico en D1
    const generateSpy = vi.spyOn(CreditNotePdfGenerator.prototype, 'generate').mockRejectedValueOnce(new Error('Fallo simulado de pdf-lib'));
    const idemKey = 'cn-pdf-recovery-key-0001';
    const body = { version: creditNote.version, fechaEmision: '2026-12-15' };
    const failed = await call(`/credit-notes/${creditNote.id}/approve-and-emit`, {
      method: 'POST',
      cookie: admin,
      headers: { 'Idempotency-Key': idemKey },
      body,
    });
    expect(failed.status).toBe(500);
    expect(generateSpy).toHaveBeenCalledTimes(1);

    // Estado intermedio: EMITIDA y numerada, saldo descontado una vez, pero sin PDF ni ruta_pdf
    const midRow = await env.DB.prepare('SELECT estado, numero_rectificativa, ruta_pdf FROM facturas_rectificativas WHERE id = ?')
      .bind(creditNote.id)
      .first<{ estado: string; numero_rectificativa: string | null; ruta_pdf: string | null }>();
    expect(midRow?.estado).toBe('EMITIDA');
    expect(midRow?.numero_rectificativa).not.toBeNull();
    expect(midRow?.ruta_pdf).toBeNull();
    expect(await seriesLastNumber(SERIES.REC)).toBe(recBefore + 1);
    expect((await getInvoice(admin, invoice.id)).saldoPendienteCents).toBe(48_400 - 12_100);
    expect(await env.DB.prepare("SELECT id FROM documentos WHERE tipo_documento = 'RECTIFICATIVA_PDF' AND entidad_id = ?").bind(creditNote.id).first()).toBeNull();

    // Reintento con la misma clave y cuerpo → 200 replay, sella el PDF desde los datos congelados
    const retry = await call(`/credit-notes/${creditNote.id}/approve-and-emit`, {
      method: 'POST',
      cookie: admin,
      headers: { 'Idempotency-Key': idemKey },
      body,
    });
    expect(retry.status).toBe(200);
    expect(retry.headers.get('Idempotency-Replayed')).toBe('true');
    const recovered = ApproveCreditNoteResponseSchema.parse(await retry.json());
    expect(recovered.creditNote.numeroRectificativa).toBe(midRow?.numero_rectificativa);
    expect(recovered.creditNote.pdfDocumentId).not.toBeNull();
    expect(recovered.invoice.saldoPendienteCents).toBe(48_400 - 12_100);
    expect(await seriesLastNumber(SERIES.REC)).toBe(recBefore + 1);
    expect((await auditByRequest(retry.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['CREDIT_NOTE_PDF_GENERATED']);

    const docRow = await env.DB.prepare('SELECT r2_key, sha256, inmutable FROM documentos WHERE id = ?')
      .bind(recovered.creditNote.pdfDocumentId!)
      .first<{ r2_key: string; sha256: string; inmutable: number }>();
    expect(docRow?.inmutable).toBe(1);
    expect(docRow?.r2_key).toBe(`invoices/2026/REC/${creditNote.id}.pdf`);
    const cnRow = await env.DB.prepare('SELECT ruta_pdf FROM facturas_rectificativas WHERE id = ?').bind(creditNote.id).first<{ ruta_pdf: string }>();
    expect(cnRow?.ruta_pdf).toBe(docRow?.r2_key);
    const obj = await env.STORAGE.get(docRow!.r2_key);
    const bytes = new Uint8Array(await obj!.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');

    // Un segundo reintento devuelve la respuesta guardada sin volver a generar ni auditar
    const again = await call(`/credit-notes/${creditNote.id}/approve-and-emit`, {
      method: 'POST',
      cookie: admin,
      headers: { 'Idempotency-Key': idemKey },
      body,
    });
    expect(again.status).toBe(200);
    expect(again.headers.get('Idempotency-Replayed')).toBe('true');
    expect(await auditByRequest(again.headers.get('X-Request-Id'))).toEqual([]);
    expect((await auditFor('CREDIT_NOTE_PDF_GENERATED', creditNote.id)).length).toBe(1);
  });

  it('aislamiento de cartera: LECTOR no puede ver ni solicitar rectificativas de facturas fuera de su cartera (403 + listado filtrado)', async () => {
    // FAC-2026-000001 pertenece a Norte Solar (cartera de Lucía, NO de Javier)
    await expectForbiddenAudited(
      await call(`/invoices/${INVOICE.EMITIDA_NS}/credit-notes`, { cookie: javier }),
      JAVIER,
    );
    await expectForbiddenAudited(
      await call(`/invoices/${INVOICE.EMITIDA_NS}/credit-notes`, {
        method: 'POST',
        cookie: javier,
        body: { tipoRectificacion: 'TOTAL', motivo: 'Intento sin acceso de cartera sobre factura ajena' },
      }),
      JAVIER,
    );
    // Detalle de la rectificativa pre-sembrada de Norte Solar → 403 para Javier
    await expectForbiddenAudited(
      await call('/credit-notes/70000000-0000-4000-8000-000000000001', { cookie: javier }),
      JAVIER,
    );

    // Listado global para Javier no incluye rectificativas de Norte Solar
    const listJavier = await call('/credit-notes', { cookie: javier });
    expect(listJavier.status).toBe(200);
    const parsedJavier = CreditNotesListResponseSchema.parse(await listJavier.json());
    expect(parsedJavier.items.every((item) => item.cliente.id !== CLIENT_SEED.NORTE_SOLAR)).toBe(true);

    // Listado global para ADMIN sí incluye la rectificativa pre-sembrada
    const listAdmin = await call('/credit-notes?estado=PENDIENTE_APROBACION', { cookie: admin });
    expect(listAdmin.status).toBe(200);
    const parsedAdmin = CreditNotesListResponseSchema.parse(await listAdmin.json());
    expect(parsedAdmin.items.some((item) => item.id === '70000000-0000-4000-8000-000000000001')).toBe(true);
  });
});
