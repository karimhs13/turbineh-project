import { env } from 'cloudflare:workers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BillingConfigResponseSchema,
  CategoriesListResponseSchema,
  CategoryResponseSchema,
  ConceptResponseSchema,
  ConceptsListResponseSchema,
  CostCenterResponseSchema,
  CostCentersListResponseSchema,
  ExchangeRateResponseSchema,
  SeriesResponseSchema,
} from '../../src/shared/schemas/billing-catalog';
import { ClientResponseSchema } from '../../src/shared/schemas/clients';
import {
  EmissionPreviewResponseSchema,
  EmitInvoiceResponseSchema,
  InvoiceResponseSchema,
  InvoicesListResponseSchema,
} from '../../src/shared/schemas/invoices';
import { QuoteResponseSchema, QuotesListResponseSchema } from '../../src/shared/schemas/quotes';
import { auditByRequest, auditFor, createUserDirect, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import {
  BILLING_SEED,
  call,
  createInvoice,
  createQuote,
  emitInvoice,
  emitOk,
  expectDbFailure,
  getInvoice,
  getQuote,
  invoiceAction,
  invoiceActionOk,
  invoiceRow,
  lineBody,
  lineRows,
  quoteActionOk,
  seriesLastNumber,
} from './billing-helpers';
import { addDays, CLIENT_SEED, countRows, expectError, expectForbiddenAudited, insertDelegationDirect, todayBd, uniqueSuffix } from './client-helpers';
import { createActiveClient } from './subscription-helpers';
import { createDb } from '../../src/infrastructure/db/client';
import { InvoiceRepository } from '../../src/infrastructure/db/repositories/invoice-repository';
import { parseBusinessDate } from '../../src/shared/datetime';

const LUCIA = SEED_IDS.LECTOR;
const JAVIER = '00000000-0000-4000-8000-000000000004';
const { INVOICE, QUOTE, SERIES, CATEGORY, CONCEPT, COST_CENTER } = BILLING_SEED;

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

/** Borrador PUNTUAL sencillo (EUR, sin aprobación) para Norte Solar (cartera de Lucía). */
function nsDraftBody(o: Record<string, unknown> = {}) {
  return {
    clienteId: CLIENT_SEED.NORTE_SOLAR,
    fechaEmisionPrevista: '2026-12-15',
    lineas: [lineBody({ conceptoCatalogoId: CONCEPT.MNT, precioUnitarioCents: 45_000 })],
    ...o,
  };
}

/* ==================================================================================================
 * 1. Numeración atómica sin saltos ni duplicados, idempotencia, inmutabilidad fiscal y multidivisa.
 *    (Primer bloque del fichero: la serie FAC-2026 parte del seed con ultimo_numero = 2.)
 * ================================================================================================ */
describe('Numeración atómica, idempotencia de emisión, inmutabilidad fiscal y multidivisa (FR-51, NFR-34, RB-12, RB-14, RB-15, NFR-21)', () => {
  it('los borradores y las facturas anuladas o eliminadas antes de emitir no incrementan la serie', async () => {
    expect(await seriesLastNumber(SERIES.FAC)).toBe(2);
    const draft = await createInvoice(lucia, nsDraftBody());
    expect(draft).toMatchObject({ estado: 'BORRADOR', numeroFactura: null, tipo: 'PUNTUAL', estadoEntrega: 'PENDIENTE', fechaVencimiento: '2027-01-14' });
    expect(await seriesLastNumber(SERIES.FAC)).toBe(2);

    const anulada = await invoiceActionOk(lucia, draft.id, 'cancel', { version: draft.version, motivo: 'Pedido duplicado por error' });
    expect(anulada).toMatchObject({ estado: 'ANULADA', numeroFactura: null, consumioSerie: false, esInmutable: true, motivoEstado: 'Pedido duplicado por error' });
    expect(await seriesLastNumber(SERIES.FAC)).toBe(2);

    const otro = await createInvoice(lucia, nsDraftBody());
    const deleted = await call(`/invoices/${otro.id}`, { method: 'DELETE', cookie: lucia });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ id: otro.id, eliminada: true });
    expect(await invoiceRow(otro.id)).toBeNull();
    expect(await lineRows('factura_id', otro.id)).toHaveLength(0);
    expect((await auditByRequest(deleted.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['INVOICE_DELETED']);
    expect(await seriesLastNumber(SERIES.FAC)).toBe(2);
  });

  it('emite el borrador del seed asignando exactamente FAC-2026-000003 y congelando el snapshot fiscal (emisor + receptor)', async () => {
    const before = await getInvoice(lucia, INVOICE.BORRADOR_ALBA);
    expect(before).toMatchObject({ estado: 'BORRADOR', numeroFactura: null, importeTotalCents: 143_688 });

    // FR-58: la vista previa no tiene efectos secundarios y anticipa número, snapshot y totales.
    const previewRes = await call(`/invoices/${INVOICE.BORRADOR_ALBA}/emission-preview?fechaEmision=2026-12-15`, { cookie: lucia });
    expect(previewRes.status).toBe(200);
    const preview = EmissionPreviewResponseSchema.parse(await previewRes.json()).preview;
    expect(preview).toMatchObject({
      puedeEmitir: true,
      bloqueos: [],
      requiereAprobacion: false,
      estadoEntregaPrevisto: 'PENDIENTE',
      importeTotalMonedaBaseCents: 143_688,
      serie: { siguienteNumero: 'FAC-2026-000003', ultimoNumero: 2 },
      tasaCambio: { tasaMicros: 1_000_000, esIdentidad: true },
    });
    expect(preview.snapshotPrevisto?.receptor.razonSocial).toBe('Alba Logística Iberia S.A.');
    expect(preview.desgloseImpuestos).toEqual([{ impuestoBps: 2100, baseImponibleCents: 118_750, importeImpuestoCents: 24_938 }]);
    expect(await seriesLastNumber(SERIES.FAC)).toBe(2);

    // FR-42: sin confirmación explícita → 400; clave de idempotencia inválida → 400.
    await expectError(
      await call(`/invoices/${INVOICE.BORRADOR_ALBA}/emit`, { method: 'POST', cookie: lucia, body: { version: before.version, fechaEmision: '2026-12-15' } }),
      400,
    );
    await expectError(await emitInvoice(lucia, INVOICE.BORRADOR_ALBA, before.version, { key: 'abc' }), 400);
    expect(await seriesLastNumber(SERIES.FAC)).toBe(2);

    const response = await emitInvoice(lucia, INVOICE.BORRADOR_ALBA, before.version, { key: 'emit-alba-0003-key' });
    expect(response.status).toBe(200);
    expect(response.headers.get('Idempotency-Replayed')).toBeNull();
    const { invoice, advertencias } = EmitInvoiceResponseSchema.parse(await response.json());
    expect(advertencias).toEqual([]);
    expect(invoice).toMatchObject({
      numeroFactura: 'FAC-2026-000003',
      estado: 'EMITIDA',
      estadoEntrega: 'PENDIENTE',
      fechaEmision: '2026-12-15',
      serieNumeracionId: SERIES.FAC,
      saldoPendienteCents: 143_688,
      categoriaNombreSnapshot: 'Consultoría técnica',
      centroCosteNombreSnapshot: 'Centro Distribución Madrid',
      tasaCambioMicrosSnapshot: 1_000_000,
      monedaBase: 'EUR',
      importeTotalMonedaBaseCents: 143_688,
      esInmutable: true,
      consumioSerie: true,
      operacionesPermitidas: ['marcar_vencida', 'marcar_pagada', 'marcar_rectificada', 'marcar_incobrable'],
      emitidaPor: { id: LUCIA },
    });
    expect(invoice.datosFiscalesEmision?.emisor).toMatchObject({ nombreEmpresa: 'TurbineH Energía y Servicios S.L.', identificacionFiscal: 'B-29999999' });
    expect(invoice.datosFiscalesEmision?.receptor).toMatchObject({
      clienteId: CLIENT_SEED.ALBA,
      razonSocial: 'Alba Logística Iberia S.A.',
      idFiscal: 'A-28000202',
      direccionFiscal: 'Avenida del Transporte 45',
    });
    expect(await seriesLastNumber(SERIES.FAC)).toBe(3);

    const audit = await auditByRequest(response.headers.get('X-Request-Id'));
    expect(audit.map((a) => a.accion)).toEqual(['INVOICE_EMITTED', 'INVOICE_PDF_GENERATED']);
    expect(audit[0]).toMatchObject({ actor_usuario_id: LUCIA, entidad_afectada: 'Factura', entidad_id: INVOICE.BORRADOR_ALBA });
    expect(JSON.parse(audit[0]?.valor_nuevo ?? '{}')).toMatchObject({ numeroFactura: 'FAC-2026-000003', importeTotalCents: 143_688, tasaCambioMicros: 1_000_000 });
    expect(await countRows("SELECT COUNT(*) AS n FROM idempotency_keys WHERE clave = 'emit-alba-0003-key' AND status_code = 200")).toBe(1);
  });

  it('reenviar la misma Idempotency-Key devuelve el mismo resultado sin volver a numerar; con otro cuerpo → 409', async () => {
    const replay = await emitInvoice(lucia, INVOICE.BORRADOR_ALBA, 1, { key: 'emit-alba-0003-key' });
    expect(replay.status).toBe(200);
    expect(replay.headers.get('Idempotency-Replayed')).toBe('true');
    const body = EmitInvoiceResponseSchema.parse(await replay.json());
    expect(body.invoice.numeroFactura).toBe('FAC-2026-000003');
    expect(await seriesLastNumber(SERIES.FAC)).toBe(3);
    expect(await auditFor('INVOICE_EMITTED', INVOICE.BORRADOR_ALBA)).toHaveLength(1);

    const reused = await emitInvoice(lucia, INVOICE.BORRADOR_ALBA, 1, { key: 'emit-alba-0003-key', fechaEmision: '2026-12-16' });
    const error = await expectError(reused, 409);
    expect(error.message).toBe('La clave de idempotencia ya fue utilizada con parámetros distintos.');

    // Sin clave y con la versión ya obsoleta → 409 de concurrencia, sin incremento.
    await expectError(await emitInvoice(lucia, INVOICE.BORRADOR_ALBA, 1), 409);
    expect(await seriesLastNumber(SERIES.FAC)).toBe(3);
  });

  it('emitir con una versión obsoleta devuelve 409 sin producir saltos en la serie', async () => {
    const draft = await createInvoice(lucia, nsDraftBody());
    const patched = await call(`/invoices/${draft.id}`, { method: 'PATCH', cookie: lucia, body: { version: draft.version, notas: 'Añadida referencia de pedido' } });
    expect(patched.status).toBe(200);
    const error = await expectError(await emitInvoice(lucia, draft.id, draft.version, { key: `stale-${uniqueSuffix()}` }), 409);
    expect(error.details?.['conflictType']).toBe('VERSION_MISMATCH');
    expect(await seriesLastNumber(SERIES.FAC)).toBe(3);
    expect(await invoiceRow(draft.id)).toMatchObject({ estado: 'BORRADOR', numero_factura: null });
  });

  it('dos facturas distintas emitidas en paralelo reciben números consecutivos únicos (FAC-2026-000004 y 000005)', async () => {
    const [a, b] = await Promise.all([createInvoice(lucia, nsDraftBody()), createInvoice(lucia, nsDraftBody())]);
    const [ra, rb] = await Promise.all([emitOk(lucia, a.id, a.version), emitOk(lucia, b.id, b.version)]);
    expect([ra.invoice.numeroFactura, rb.invoice.numeroFactura].sort()).toEqual(['FAC-2026-000004', 'FAC-2026-000005']);
    expect(await seriesLastNumber(SERIES.FAC)).toBe(5);
    expect(await countRows('SELECT COUNT(*) - COUNT(DISTINCT numero_factura) AS n FROM facturas WHERE numero_factura IS NOT NULL')).toBe(0);
  });

  it('la misma factura emitida dos veces en paralelo solo consume un número (la otra petición recibe 409)', async () => {
    const draft = await createInvoice(lucia, nsDraftBody());
    const before = await seriesLastNumber(SERIES.FAC);
    const responses = await Promise.all([
      emitInvoice(lucia, draft.id, draft.version, { key: `par-a-${uniqueSuffix()}` }),
      emitInvoice(lucia, draft.id, draft.version, { key: `par-b-${uniqueSuffix()}` }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await seriesLastNumber(SERIES.FAC)).toBe(before + 1);
    expect(await auditFor('INVOICE_EMITTED', draft.id)).toHaveLength(1);
  });

  it('dos facturas distintas emitidas en paralelo con la misma Idempotency-Key: una emite y la otra recibe 409 sin salto de serie', async () => {
    const [a, b] = await Promise.all([createInvoice(lucia, nsDraftBody()), createInvoice(lucia, nsDraftBody())]);
    const before = await seriesLastNumber(SERIES.FAC);
    const sharedKey = `shared-key-${uniqueSuffix()}`;
    const [resA, resB] = await Promise.all([
      emitInvoice(lucia, a.id, a.version, { key: sharedKey }),
      emitInvoice(lucia, b.id, b.version, { key: sharedKey }),
    ]);
    expect([resA.status, resB.status].sort()).toEqual([200, 409]);
    const conflictRes = resA.status === 409 ? resA : resB;
    const conflictErr = await expectError(conflictRes, 409);
    expect(conflictErr.details?.['conflictType']).toBe('IDEMPOTENCY_KEY_REUSED');
    // Solo se consume 1 número de serie; la otra factura queda intacta en BORRADOR.
    expect(await seriesLastNumber(SERIES.FAC)).toBe(before + 1);
    const [rowA, rowB] = await Promise.all([invoiceRow(a.id), invoiceRow(b.id)]);
    expect([rowA?.estado, rowB?.estado].sort()).toEqual(['BORRADOR', 'EMITIDA']);
    expect([rowA?.numero_factura, rowB?.numero_factura].filter((n) => n !== null)).toHaveLength(1);
  });

  it('el lote atómico no reserva la clave de idempotencia si la emisión no se aplicó, aunque coincida el instante', async () => {
    const draft = await createInvoice(lucia, nsDraftBody());
    const { invoice } = await emitOk(lucia, draft.id, draft.version);
    const before = await seriesLastNumber(SERIES.FAC);
    const repo = new InvoiceRepository(createDb(env.DB));
    const row = await invoiceRow(draft.id);
    const applied = await repo.emitAtomically({
      invoiceId: draft.id,
      expectedVersion: draft.version,
      serieId: SERIES.FAC,
      fechaEmision: parseBusinessDate('2026-12-15'),
      datosFiscalesEmision: '{}',
      categoriaNombreSnapshot: null,
      centroCosteNombreSnapshot: null,
      tasaCambioHistoricaId: null,
      tasaCambioMicrosSnapshot: 1_000_000,
      monedaBaseSnapshot: 'EUR',
      importeTotalMonedaBaseCents: 1,
      emitidaPorUsuarioId: LUCIA,
      // Mismo instante que la emisión ganadora: la guarda debe apoyarse en `changes()` y no solo en `emitida_en`.
      now: invoice.emitidaEn ?? '',
      idempotency: {
        clave: 'carrera-mismo-instante',
        operacion: 'INVOICE_EMIT',
        usuarioId: LUCIA,
        requestHash: 'hash',
        statusCode: 200,
        entidadId: draft.id,
        createdAt: invoice.emitidaEn ?? '',
        expiresAt: '2099-01-01T00:00:00.000Z',
      },
    });
    expect(applied).toBe(false);
    expect(await countRows("SELECT COUNT(*) AS n FROM idempotency_keys WHERE clave = 'carrera-mismo-instante'")).toBe(0);
    expect(await seriesLastNumber(SERIES.FAC)).toBe(before);
    expect(await invoiceRow(draft.id)).toMatchObject({ numero_factura: row?.numero_factura, version: row?.version });
  });

  it('modificar la razón social y la dirección fiscal del cliente no altera el snapshot de la factura emitida (RB-12)', async () => {
    const before = await invoiceRow(INVOICE.BORRADOR_ALBA);
    const clientRes = await call(`/clients/${CLIENT_SEED.ALBA}`, { cookie: admin });
    const client = ClientResponseSchema.parse(await clientRes.json()).client;
    const patch = await call(`/clients/${CLIENT_SEED.ALBA}`, {
      method: 'PATCH',
      cookie: admin,
      body: { version: client.version, fiscal: { razonSocial: 'Alba Logística Renombrada S.A.', direccionFiscal: 'Nueva Avenida 99' } },
    });
    expect(patch.status).toBe(200);
    const after = await invoiceRow(INVOICE.BORRADOR_ALBA);
    expect(after?.datos_fiscales_emision).toBe(before?.datos_fiscales_emision);
    const invoice = await getInvoice(lucia, INVOICE.BORRADOR_ALBA);
    expect(invoice.datosFiscalesEmision?.receptor).toMatchObject({ razonSocial: 'Alba Logística Iberia S.A.', direccionFiscal: 'Avenida del Transporte 45' });
  });

  it('multidivisa: la factura CHF congela la tasa vigente al emitir y no cambia al registrar una tasa posterior (NFR-21)', async () => {
    const draft = await createInvoice(admin, {
      clienteId: CLIENT_SEED.HELVETIA,
      fechaEmisionPrevista: '2026-12-15',
      lineas: [lineBody({ conceptoCatalogoId: CONCEPT.AUD, precioUnitarioCents: 100_000, impuestoBps: 0 })],
    });
    expect(draft).toMatchObject({ divisa: 'CHF', fechaVencimiento: '2027-01-29', fechaVencimientoPersonalizada: false });
    const { invoice } = await emitOk(admin, draft.id, draft.version);
    expect(invoice).toMatchObject({
      divisa: 'CHF',
      importeTotalCents: 100_000,
      tasaCambioHistoricaId: BILLING_SEED.RATE.CHF_DEC,
      tasaCambioMicrosSnapshot: 1_062_500,
      importeTotalMonedaBaseCents: 106_250,
      monedaBase: 'EUR',
    });

    const rate = await call('/billing/exchange-rates', {
      method: 'POST',
      cookie: admin,
      body: { divisaOrigen: 'chf', tasaMicros: 1_100_000, fechaRegistro: '2026-12-20', fuente: 'Tabla de prueba' },
    });
    expect(rate.status).toBe(201);
    expect(ExchangeRateResponseSchema.parse(await rate.json()).exchangeRate).toMatchObject({ divisaOrigen: 'CHF', divisaDestino: 'EUR', tasaDecimal: '1.100000' });

    expect(await getInvoice(admin, draft.id)).toMatchObject({ tasaCambioMicrosSnapshot: 1_062_500, importeTotalMonedaBaseCents: 106_250 });
    expect(await getInvoice(admin, INVOICE.EMITIDA_CHF)).toMatchObject({
      numeroFactura: 'FAC-2026-000002',
      tasaCambioMicrosSnapshot: 1_045_000,
      importeTotalMonedaBaseCents: 250_800,
    });

    // Una nueva emisión en fecha posterior usaría la nueva tasa (la tasa depende de la fecha de emisión).
    const otro = await createInvoice(admin, {
      clienteId: CLIENT_SEED.HELVETIA,
      fechaEmisionPrevista: '2026-12-21',
      lineas: [lineBody({ precioUnitarioCents: 100_000, impuestoBps: 0 })],
    });
    const previewRes = await call(`/invoices/${otro.id}/emission-preview?fechaEmision=2026-12-21`, { cookie: admin });
    expect(EmissionPreviewResponseSchema.parse(await previewRes.json()).preview).toMatchObject({
      tasaCambio: { tasaMicros: 1_100_000 },
      importeTotalMonedaBaseCents: 110_000,
    });
    // Antes de la primera tasa registrada (y fuera del periodo cerrado 2026-Q3) no hay conversión posible: 422 EXCHANGE_RATE_MISSING.
    const sinTasa = await emitInvoice(admin, otro.id, otro.version, { fechaEmision: '2026-06-01' });
    expect((await expectError(sinTasa, 422)).details?.['rule']).toBe('EXCHANGE_RATE_MISSING');
  });

  it('PATCH, DELETE y anulación de una factura EMITIDA devuelven 422; los triggers de D1 bloquean SQL directo (RB-14, RB-15)', async () => {
    const emitted = await getInvoice(lucia, INVOICE.BORRADOR_ALBA);
    const patch = await call(`/invoices/${emitted.id}`, { method: 'PATCH', cookie: lucia, body: { version: emitted.version, notas: 'Intento de edición' } });
    expect((await expectError(patch, 422)).details?.['rule']).toBe('RB-15');
    const del = await call(`/invoices/${emitted.id}`, { method: 'DELETE', cookie: lucia });
    expect((await expectError(del, 422)).details?.['rule']).toBe('RB-14');
    const cancel = await invoiceAction(lucia, emitted.id, 'cancel', { version: emitted.version, motivo: 'Intento de anulación directa' });
    expect((await expectError(cancel, 422)).details?.['rule']).toBe('RB-15');
    const preview = await call(`/invoices/${emitted.id}/emission-preview`, { cookie: lucia });
    await expectError(preview, 422);

    expect(await expectDbFailure('DELETE FROM facturas WHERE id = ?', emitted.id)).toMatch(/RB-14/);
    expect(await expectDbFailure('UPDATE facturas SET importe_total_cents = 1 WHERE id = ?', emitted.id)).toMatch(/RB-15/);
    expect(await expectDbFailure("UPDATE facturas SET estado = 'BORRADOR' WHERE id = ?", emitted.id)).toMatch(/RB-15/);
    expect(await expectDbFailure("UPDATE facturas SET datos_fiscales_emision = '{}' WHERE id = ?", emitted.id)).toMatch(/RB-15/);
    expect(await expectDbFailure('UPDATE lineas_factura SET precio_unitario_cents = 1 WHERE factura_id = ?', emitted.id)).toMatch(/RB-15/);
    expect(await expectDbFailure('DELETE FROM lineas_factura WHERE factura_id = ?', emitted.id)).toMatch(/RB-14/);
    expect(await invoiceRow(emitted.id)).toMatchObject({ estado: 'EMITIDA', numero_factura: 'FAC-2026-000003', importe_total_cents: 143_688 });
  });
});

/* ==================================================================================================
 * 2. Presupuestos y conversión trazable 1:1 (FR-86, RB-34).
 * ================================================================================================ */
describe('Presupuestos y conversión trazable a factura puntual (FR-86, RB-34)', () => {
  it('flujo completo: crear (PRE-2026-000004) → editar → enviar → aceptar → convertir con Idempotency-Key', async () => {
    const facBefore = await seriesLastNumber(SERIES.FAC);
    const quote = await createQuote(lucia, {
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      fechaCreacion: '2026-12-10',
      fechaValidez: addDays(todayBd(), 30),
      categoriaFacturaId: CATEGORY.CONSULTORIA,
      centroCosteId: COST_CENTER.SOL_02,
      notas: 'Auditoría de la subestación',
      lineas: [
        lineBody({ conceptoCatalogoId: CONCEPT.AUD, descripcion: 'Auditoría técnica', precioUnitarioCents: 120_000 }),
        lineBody({ conceptoCatalogoId: CONCEPT.ING, descripcion: 'Horas de ingeniería', cantidadX100: 250, precioUnitarioCents: 9_500 }),
      ],
    });
    expect(quote).toMatchObject({
      numeroPresupuesto: 'PRE-2026-000004',
      estado: 'BORRADOR',
      divisa: 'EUR',
      version: 1,
      importeTotalCents: 173_938,
      categoriaNombre: 'Consultoría técnica',
      centroCosteNombre: 'Subestación Sur',
      operacionesPermitidas: ['editar', 'enviar', 'rechazar', 'caducar'],
      creadoPor: { id: LUCIA },
    });
    expect(await seriesLastNumber(SERIES.PRE)).toBe(4);
    expect(await seriesLastNumber(SERIES.FAC)).toBe(facBefore);

    const editRes = await call(`/quotes/${quote.id}`, {
      method: 'PATCH',
      cookie: lucia,
      body: {
        version: 1,
        lineas: [
          lineBody({ conceptoCatalogoId: CONCEPT.AUD, descripcion: 'Auditoría técnica', precioUnitarioCents: 120_000 }),
          lineBody({ conceptoCatalogoId: CONCEPT.ING, descripcion: 'Horas de ingeniería', cantidadX100: 250, precioUnitarioCents: 9_500, descuentoBps: 1_000 }),
          lineBody({ descripcion: 'Desplazamiento', precioUnitarioCents: 15_000, impuestoBps: 1_000 }),
        ],
      },
    });
    expect(editRes.status).toBe(200);
    const edited = QuoteResponseSchema.parse(await editRes.json()).quote;
    expect(edited.version).toBe(2);
    expect(edited.lineas).toHaveLength(3);
    expect(edited.desgloseImpuestos.map((d) => d.impuestoBps)).toEqual([1000, 2100]);

    // FR-74: versión obsoleta → 409.
    const stale = await call(`/quotes/${quote.id}`, { method: 'PATCH', cookie: lucia, body: { version: 1, notas: 'Edición concurrente' } });
    expect((await expectError(stale, 409)).details?.['conflictType']).toBe('VERSION_MISMATCH');

    const sent = await quoteActionOk(lucia, quote.id, 'send', { version: 2 });
    expect(sent).toMatchObject({ estado: 'ENVIADO', version: 3 });
    expect(sent.fechaEnvio).not.toBeNull();
    const editAfterSend = await call(`/quotes/${quote.id}`, { method: 'PATCH', cookie: lucia, body: { version: 3, notas: 'Cambio tardío' } });
    expect((await expectError(editAfterSend, 422)).details?.['rule']).toBe('QUOTE_STATE_TRANSITION');
    await expectError(await call(`/quotes/${quote.id}/accept`, { method: 'POST', cookie: lucia, body: { version: 3, evidenciaAceptacion: 'ok' } }), 400);

    const accepted = await quoteActionOk(lucia, quote.id, 'accept', { version: 3, evidenciaAceptacion: 'Pedido firmado ref. NS-2026-77' });
    expect(accepted).toMatchObject({ estado: 'ACEPTADO', version: 4, evidenciaAceptacion: 'Pedido firmado ref. NS-2026-77', operacionesPermitidas: ['convertir'] });
    const quoteLinesBefore = await lineRows('presupuesto_id', quote.id);

    const convertRes = await call(`/quotes/${quote.id}/convert`, {
      method: 'POST',
      cookie: lucia,
      headers: { 'Idempotency-Key': 'convert-pre-0004-key' },
      body: {},
    });
    expect(convertRes.status).toBe(201);
    const invoice = InvoiceResponseSchema.parse(await convertRes.json()).invoice;
    expect(invoice).toMatchObject({
      estado: 'BORRADOR',
      numeroFactura: null,
      tipo: 'PUNTUAL',
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      presupuestoOrigen: { id: quote.id, numero: 'PRE-2026-000004' },
      categoriaFacturaId: CATEGORY.CONSULTORIA,
      centroCosteId: COST_CENTER.SOL_02,
      subtotalBrutoCents: accepted.subtotalBrutoCents,
      totalDescuentoCents: accepted.totalDescuentoCents,
      baseImponibleCents: accepted.baseImponibleCents,
      totalImpuestosCents: accepted.totalImpuestosCents,
      importeTotalCents: accepted.importeTotalCents,
    });
    const strip = (l: { orden: number; conceptoCatalogoId: string | null; descripcion: string; cantidadX100: number; precioUnitarioCents: number; descuentoBps: number; impuestoBps: number; totalLineaCents: number }) => ({
      orden: l.orden,
      conceptoCatalogoId: l.conceptoCatalogoId,
      descripcion: l.descripcion,
      cantidadX100: l.cantidadX100,
      precioUnitarioCents: l.precioUnitarioCents,
      descuentoBps: l.descuentoBps,
      impuestoBps: l.impuestoBps,
      totalLineaCents: l.totalLineaCents,
    });
    expect(invoice.lineas.map(strip)).toEqual(accepted.lineas.map(strip));
    expect(await seriesLastNumber(SERIES.FAC)).toBe(facBefore);
    expect((await auditByRequest(convertRes.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['INVOICE_CREATED', 'QUOTE_CONVERTED']);

    // El presupuesto queda intacto y de solo lectura, con enlace bidireccional.
    const after = await getQuote(lucia, quote.id);
    expect(after).toMatchObject({ estado: 'ACEPTADO', version: 4, facturaConvertidaId: invoice.id, facturaConvertidaNumero: null, operacionesPermitidas: [] });
    expect(await lineRows('presupuesto_id', quote.id)).toEqual(quoteLinesBefore);

    // Reintento con la misma clave → replay 201 con la misma factura.
    const replay = await call(`/quotes/${quote.id}/convert`, { method: 'POST', cookie: lucia, headers: { 'Idempotency-Key': 'convert-pre-0004-key' }, body: {} });
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotency-Replayed')).toBe('true');
    expect(InvoiceResponseSchema.parse(await replay.json()).invoice.id).toBe(invoice.id);

    // Sin clave, con otra clave o reutilizando la clave con otro cuerpo → 409, sin duplicar la factura.
    await expectError(await call(`/quotes/${quote.id}/convert`, { method: 'POST', cookie: lucia, body: {} }), 409);
    await expectError(await call(`/quotes/${quote.id}/convert`, { method: 'POST', cookie: lucia, headers: { 'Idempotency-Key': 'convert-pre-0004-otra' }, body: {} }), 409);
    await expectError(
      await call(`/quotes/${quote.id}/convert`, { method: 'POST', cookie: lucia, headers: { 'Idempotency-Key': 'convert-pre-0004-key' }, body: { notas: 'Otra' } }),
      409,
    );
    expect(await countRows('SELECT COUNT(*) AS n FROM facturas WHERE presupuesto_origen_id = ?', quote.id)).toBe(1);
  });

  it('convierte el presupuesto ACEPTADO del seed (PRE-2026-000001) en una factura BORRADOR sin consumir serie', async () => {
    const facBefore = await seriesLastNumber(SERIES.FAC);
    const vencimiento = addDays(todayBd(), 75);
    const res = await call(`/quotes/${QUOTE.ACEPTADO_NS}/convert`, { method: 'POST', cookie: lucia, body: { fechaVencimiento: vencimiento } });
    expect(res.status).toBe(201);
    const invoice = InvoiceResponseSchema.parse(await res.json()).invoice;
    expect(invoice).toMatchObject({
      estado: 'BORRADOR',
      importeTotalCents: 260_150,
      presupuestoOrigen: { id: QUOTE.ACEPTADO_NS, numero: 'PRE-2026-000001' },
      fechaVencimiento: vencimiento,
      fechaEmision: todayBd(),
      fechaVencimientoPersonalizada: true,
      requiereAprobacion: true,
    });
    expect(await seriesLastNumber(SERIES.FAC)).toBe(facBefore);
    expect(await getQuote(lucia, QUOTE.ACEPTADO_NS)).toMatchObject({ estado: 'ACEPTADO', facturaConvertidaId: invoice.id });
  });

  it('bloquea la aceptación de un presupuesto caducado y permite rechazar con motivo o marcar caducado', async () => {
    const quote = await createQuote(lucia, {
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      fechaCreacion: '2026-12-01',
      fechaValidez: '2026-12-05',
      lineas: [lineBody()],
    });
    expect(quote.caducadoPorFecha).toBe(true);
    const sent = await quoteActionOk(lucia, quote.id, 'send', { version: quote.version });
    expect(sent.operacionesPermitidas).toEqual(['rechazar', 'caducar']);
    const accept = await call(`/quotes/${quote.id}/accept`, { method: 'POST', cookie: lucia, body: { version: sent.version, evidenciaAceptacion: 'Correo del cliente' } });
    expect((await expectError(accept, 422)).details?.['rule']).toBe('QUOTE_EXPIRED');
    const expired = await quoteActionOk(lucia, quote.id, 'expire', { version: sent.version });
    expect(expired).toMatchObject({ estado: 'CADUCADO', operacionesPermitidas: [] });

    const fechaInvalida = await call('/quotes', { method: 'POST', cookie: lucia, body: { clienteId: CLIENT_SEED.NORTE_SOLAR, fechaCreacion: '2026-12-10', fechaValidez: '2026-12-01', lineas: [lineBody()] } });
    await expectError(fechaInvalida, 400);
    await expectError(await call('/quotes', { method: 'POST', cookie: lucia, body: { clienteId: CLIENT_SEED.NORTE_SOLAR, fechaValidez: '2027-01-01', lineas: [] } }), 400);

    const seedSent = await getQuote(lucia, QUOTE.ENVIADO_ALBA);
    const rejected = await quoteActionOk(lucia, QUOTE.ENVIADO_ALBA, 'reject', { version: seedSent.version, motivo: 'El cliente ha elegido otro proveedor' });
    expect(rejected).toMatchObject({ estado: 'RECHAZADO', motivoRechazo: 'El cliente ha elegido otro proveedor', resueltoPor: { id: LUCIA } });
    const convert = await call(`/quotes/${QUOTE.ENVIADO_ALBA}/convert`, { method: 'POST', cookie: lucia, body: {} });
    expect((await expectError(convert, 422)).details?.['rule']).toBe('RB-34');
  });
});

/* ==================================================================================================
 * 3. Autorización RBAC, cartera y delegaciones (Proxy, NFR-04, NFR-45).
 * ================================================================================================ */
describe('Autorización RBAC, cartera y delegaciones vigentes (Proxy, NFR-45)', () => {
  it('Lucía solo lista facturas y presupuestos de su cartera (Norte Solar y Alba)', async () => {
    const invoicesRes = await call('/invoices?pageSize=100', { cookie: lucia });
    const invoices = InvoicesListResponseSchema.parse(await invoicesRes.json()).items;
    expect(invoices.length).toBeGreaterThan(0);
    expect(new Set(invoices.map((i) => i.clienteId))).toEqual(new Set([CLIENT_SEED.NORTE_SOLAR, CLIENT_SEED.ALBA]));
    expect(invoices.map((i) => i.id)).not.toContain(INVOICE.EMITIDA_CHF);
    expect(invoices.map((i) => i.id)).toContain(INVOICE.EMITIDA_NS);

    const quotes = QuotesListResponseSchema.parse(await (await call('/quotes?pageSize=100', { cookie: lucia })).json()).items;
    expect(quotes.every((q) => q.clienteId === CLIENT_SEED.NORTE_SOLAR || q.clienteId === CLIENT_SEED.ALBA)).toBe(true);
    expect(quotes.map((q) => q.id)).not.toContain(QUOTE.BORRADOR_HELVETIA);

    const all = InvoicesListResponseSchema.parse(await (await call('/invoices?pageSize=100', { cookie: admin })).json()).items;
    expect(all.map((i) => i.id)).toContain(INVOICE.EMITIDA_CHF);
    expect(all.find((i) => i.id === INVOICE.EMITIDA_CHF)?.accesoVia).toBe('GLOBAL');
  });

  it('acceder u operar sobre documentos de Helvetia Cloud (cartera de Javier) devuelve 403 y audita AUTHZ_DENIED', async () => {
    await expectForbiddenAudited(await call(`/invoices/${INVOICE.EMITIDA_CHF}`, { cookie: lucia }), LUCIA);
    await expectForbiddenAudited(await call(`/invoices/${INVOICE.EMITIDA_CHF}/emission-preview`, { cookie: lucia }), LUCIA);
    await expectForbiddenAudited(await emitInvoice(lucia, INVOICE.EMITIDA_CHF, 2), LUCIA);
    await expectForbiddenAudited(await call(`/quotes/${QUOTE.BORRADOR_HELVETIA}`, { cookie: lucia }), LUCIA);
    const q = await getQuote(javier, QUOTE.BORRADOR_HELVETIA);
    await expectForbiddenAudited(await call(`/quotes/${QUOTE.BORRADOR_HELVETIA}`, { method: 'PATCH', cookie: lucia, body: { version: q.version, notas: 'Intento' } }), LUCIA);
    await expectForbiddenAudited(await call(`/clients/${CLIENT_SEED.HELVETIA}/cost-centers`, { cookie: lucia }), LUCIA);
    await expectForbiddenAudited(
      await call('/invoices', { method: 'POST', cookie: lucia, body: { clienteId: CLIENT_SEED.HELVETIA, lineas: [lineBody()] } }),
      LUCIA,
    );
    // Javier (titular) sí accede.
    expect((await call(`/invoices/${INVOICE.EMITIDA_CHF}`, { cookie: javier })).status).toBe(200);
  });

  it('con una delegación temporal vigente Javier → Lucía, Lucía opera sobre Helvetia; al revocarla vuelve a recibir 403', async () => {
    const delegationId = await insertDelegationDirect({
      cedente: JAVIER,
      receptor: LUCIA,
      clienteId: CLIENT_SEED.HELVETIA,
      fechaInicio: addDays(todayBd(), -1),
      fechaFin: addDays(todayBd(), 5),
    });
    const invoice = await getInvoice(lucia, INVOICE.EMITIDA_CHF);
    expect(invoice.accesoVia).toBe('DELEGACION');
    const list = InvoicesListResponseSchema.parse(await (await call('/invoices?pageSize=100', { cookie: lucia })).json()).items;
    expect(list.map((i) => i.id)).toContain(INVOICE.EMITIDA_CHF);
    const quote = await getQuote(lucia, QUOTE.BORRADOR_HELVETIA);
    const patched = await call(`/quotes/${QUOTE.BORRADOR_HELVETIA}`, { method: 'PATCH', cookie: lucia, body: { version: quote.version, notas: 'Revisado por cobertura de vacaciones' } });
    expect(patched.status).toBe(200);
    expect((await call(`/clients/${CLIENT_SEED.HELVETIA}/cost-centers`, { cookie: lucia })).status).toBe(200);

    const revoke = await call(`/delegations/${delegationId}/revoke`, { method: 'POST', cookie: javier, body: { motivo: 'Fin de la cobertura temporal' } });
    expect(revoke.status).toBe(200);
    await expectForbiddenAudited(await call(`/invoices/${INVOICE.EMITIDA_CHF}`, { cookie: lucia }), LUCIA);
    await expectForbiddenAudited(await call(`/quotes/${QUOTE.BORRADOR_HELVETIA}`, { cookie: lucia }), LUCIA);
  });

  it('LECTOR consulta catálogo, categorías, tasas, series y configuración, pero recibe 403 al gestionarlos o aprobar', async () => {
    for (const path of ['/catalog/concepts', '/billing/categories', '/billing/exchange-rates', '/billing/series', '/billing/config']) {
      expect((await call(path, { cookie: lucia })).status).toBe(200);
    }
    const config = BillingConfigResponseSchema.parse(await (await call('/billing/config', { cookie: lucia })).json()).config;
    expect(config).toMatchObject({ divisaBase: 'EUR', plazoPagoDefectoDias: 30, umbralAprobacionImporteCents: 500_000, umbralAutoaprobacionCents: 50_000 });

    await expectForbiddenAudited(
      await call('/catalog/concepts', { method: 'POST', cookie: lucia, body: { codigo: 'LEC-01', nombre: 'Concepto', descripcion: 'Intento de lector', precioBaseCents: 100 } }),
      LUCIA,
    );
    await expectForbiddenAudited(await call('/billing/categories', { method: 'POST', cookie: lucia, body: { nombre: 'Categoría lector' } }), LUCIA);
    await expectForbiddenAudited(
      await call('/billing/exchange-rates', { method: 'POST', cookie: lucia, body: { divisaOrigen: 'USD', tasaMicros: 900_000, fechaRegistro: '2026-12-02' } }),
      LUCIA,
    );
    const pending = await getInvoice(lucia, INVOICE.PENDIENTE_NS);
    await expectForbiddenAudited(await invoiceAction(lucia, INVOICE.PENDIENTE_NS, 'approve', { version: pending.version }), LUCIA);
    await expectForbiddenAudited(await call('/billing/series', { method: 'POST', cookie: lucia, body: { anio: 2028, tipoDocumento: 'FACTURA', prefijo: 'FAC' } }), LUCIA);
  });

  it('ADMINISTRADOR gestiona conceptos, categorías y tasas, pero recibe 403 al crear o modificar series (exclusivo SUPERADMINISTRADOR)', async () => {
    const suffix = uniqueSuffix().slice(-6);
    const concept = await call('/catalog/concepts', {
      method: 'POST',
      cookie: admin,
      body: { codigo: `adm-${suffix}`, nombre: 'Formación de operarios', descripcion: 'Curso de seguridad en turbinas', precioBaseCents: 60_000, categoriaFacturaId: CATEGORY.CONSULTORIA },
    });
    expect(concept.status).toBe(201);
    expect(ConceptResponseSchema.parse(await concept.json()).concept).toMatchObject({ codigo: `ADM-${suffix}`, divisa: 'EUR', impuestoDefectoBps: 2100, activo: true });
    expect((await call('/billing/categories', { method: 'POST', cookie: admin, body: { nombre: `Formación ${suffix}` } })).status).toBe(201);
    expect(
      (await call('/billing/exchange-rates', { method: 'POST', cookie: admin, body: { divisaOrigen: 'USD', tasaMicros: 931_000, fechaRegistro: '2026-12-03' } })).status,
    ).toBe(201);
    await expectForbiddenAudited(await call('/billing/series', { method: 'POST', cookie: admin, body: { anio: 2028, tipoDocumento: 'FACTURA', prefijo: 'FAC' } }), SEED_IDS.ADMIN);
    await expectForbiddenAudited(await call(`/billing/series/${SERIES.REC}`, { method: 'PATCH', cookie: admin, body: { activa: false } }), SEED_IDS.ADMIN);
  });

  it('SUPERADMINISTRADOR crea la serie FAC-2029 (auditada) y gobierna su activación', async () => {
    const res = await call('/billing/series', { method: 'POST', cookie: superadmin, body: { anio: 2029, tipoDocumento: 'FACTURA', prefijo: 'fac' } });
    expect(res.status).toBe(201);
    const series = SeriesResponseSchema.parse(await res.json()).series;
    expect(series).toMatchObject({ anio: 2029, tipoDocumento: 'FACTURA', prefijo: 'FAC', ultimoNumero: 0, activa: true, siguienteNumero: 'FAC-2029-000001' });
    expect((await auditByRequest(res.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['NUMBERING_SERIES_CREATED']);
    await expectError(await call('/billing/series', { method: 'POST', cookie: superadmin, body: { anio: 2029, tipoDocumento: 'FACTURA', prefijo: 'FAC' } }), 409);

    // Una segunda serie del mismo tipo y año nace desactivada (numeración por defecto inequívoca).
    const second = await call('/billing/series', { method: 'POST', cookie: superadmin, body: { anio: 2029, tipoDocumento: 'FACTURA', prefijo: 'FACB' } });
    const secondSeries = SeriesResponseSchema.parse(await second.json()).series;
    expect(secondSeries.activa).toBe(false);
    const activateSecond = await call(`/billing/series/${secondSeries.id}`, { method: 'PATCH', cookie: superadmin, body: { activa: true } });
    expect((await expectError(activateSecond, 422)).details?.['rule']).toBe('SERIE_ACTIVA_UNICA');

    const off = await call(`/billing/series/${series.id}`, { method: 'PATCH', cookie: superadmin, body: { activa: false } });
    expect(off.status).toBe(200);
    expect(SeriesResponseSchema.parse(await off.json()).series.activa).toBe(false);
    await expectError(await call(`/billing/series/${series.id}`, { method: 'PATCH', cookie: superadmin, body: { activa: false } }), 422);
    await expectError(await call(`/billing/series/${crypto.randomUUID()}`, { method: 'PATCH', cookie: superadmin, body: { activa: true } }), 404);
  });
});

/* ==================================================================================================
 * 4. Catálogo, categorías inmutables en histórico (NFR-17), conceptos (NFR-33) y centros de coste (FR-23).
 * ================================================================================================ */
describe('Catálogo, categorías inmutables en histórico y centros de coste (FR-22, FR-23, FR-57, NFR-17, NFR-33)', () => {
  it('renombrar y desactivar «Mantenimiento puntual» no altera la categoría congelada de FAC-2026-000001', async () => {
    const categories = CategoriesListResponseSchema.parse(await (await call('/billing/categories', { cookie: admin })).json()).items;
    const cat = categories.find((c) => c.id === CATEGORY.MANTENIMIENTO);
    expect(cat?.nombre).toBe('Mantenimiento puntual');
    const renamed = await call(`/billing/categories/${CATEGORY.MANTENIMIENTO}`, {
      method: 'PATCH',
      cookie: admin,
      body: { version: cat?.version, nombre: 'Mantenimiento correctivo y preventivo' },
    });
    expect(renamed.status).toBe(200);
    const renamedCat = CategoryResponseSchema.parse(await renamed.json()).category;
    const deactivated = await call(`/billing/categories/${CATEGORY.MANTENIMIENTO}/deactivate`, { method: 'POST', cookie: admin, body: { version: renamedCat.version } });
    expect(deactivated.status).toBe(200);
    expect(CategoryResponseSchema.parse(await deactivated.json()).category.activa).toBe(false);
    await expectError(
      await call(`/billing/categories/${CATEGORY.MANTENIMIENTO}/deactivate`, { method: 'POST', cookie: admin, body: { version: renamedCat.version + 1 } }),
      422,
    );

    const invoice = await getInvoice(lucia, INVOICE.EMITIDA_NS);
    expect(invoice).toMatchObject({ categoriaNombreSnapshot: 'Mantenimiento puntual', categoriaNombre: 'Mantenimiento puntual', numeroFactura: 'FAC-2026-000001' });
    expect((await invoiceRow(INVOICE.EMITIDA_NS))?.categoria_nombre_snapshot).toBe('Mantenimiento puntual');

    // Una categoría desactivada no puede asignarse a documentos nuevos.
    const res = await call('/invoices', { method: 'POST', cookie: lucia, body: nsDraftBody({ categoriaFacturaId: CATEGORY.MANTENIMIENTO }) });
    expect((await expectError(res, 422)).details?.['rule']).toBe('CATEGORIA_INACTIVA');
    // Nombre duplicado → 409.
    await expectError(await call('/billing/categories', { method: 'POST', cookie: admin, body: { nombre: 'consultoría   técnica' } }), 409);
  });

  it('editar el precio de un concepto del catálogo no modifica líneas ya guardadas de presupuestos ni facturas (NFR-33)', async () => {
    const quoteLines = await lineRows('presupuesto_id', QUOTE.ACEPTADO_NS);
    const invoiceLines = await lineRows('factura_id', INVOICE.EMITIDA_NS);
    const list = ConceptsListResponseSchema.parse(await (await call('/catalog/concepts?search=CON-AUD', { cookie: admin })).json()).items;
    const aud = list.find((c) => c.id === CONCEPT.AUD);
    expect(aud?.precioBaseCents).toBe(120_000);
    const patch = await call(`/catalog/concepts/${CONCEPT.AUD}`, { method: 'PATCH', cookie: admin, body: { version: aud?.version, precioBaseCents: 150_000 } });
    expect(patch.status).toBe(200);
    const updated = ConceptResponseSchema.parse(await patch.json()).concept;
    expect(updated.precioBaseCents).toBe(150_000);
    expect(await lineRows('presupuesto_id', QUOTE.ACEPTADO_NS)).toEqual(quoteLines);
    expect(await lineRows('factura_id', INVOICE.EMITIDA_NS)).toEqual(invoiceLines);
    expect(quoteLines.find((l) => l.concepto_catalogo_id === CONCEPT.AUD)?.precio_unitario_cents).toBe(120_000);

    await expectError(await call(`/catalog/concepts/${CONCEPT.AUD}`, { method: 'PATCH', cookie: admin, body: { version: aud?.version, nombre: 'Obsoleta' } }), 409);
    await expectError(await call(`/catalog/concepts/${CONCEPT.AUD}`, { method: 'PATCH', cookie: admin, body: { version: updated.version, codigo: 'CON-MNT' } }), 409);
    const off = await call(`/catalog/concepts/${CONCEPT.AUD}/deactivate`, { method: 'POST', cookie: admin, body: { version: updated.version, motivo: 'Revisión de tarifas 2027' } });
    expect(off.status).toBe(200);
    const offConcept = ConceptResponseSchema.parse(await off.json()).concept;
    expect(offConcept.activo).toBe(false);
    const on = await call(`/catalog/concepts/${CONCEPT.AUD}/reactivate`, { method: 'POST', cookie: admin, body: { version: offConcept.version } });
    expect(ConceptResponseSchema.parse(await on.json()).concept.activo).toBe(true);
    const inactive = ConceptsListResponseSchema.parse(await (await call('/catalog/concepts?activo=false', { cookie: lucia })).json()).items;
    expect(inactive.map((c) => c.codigo)).toContain('CON-LEG');
  });

  it('asignar a una factura o presupuesto un centro de coste de otro cliente o inactivo devuelve 422', async () => {
    const otherClient = await call('/invoices', { method: 'POST', cookie: lucia, body: nsDraftBody({ centroCosteId: COST_CENTER.LOG_01 }) });
    expect((await expectError(otherClient, 422)).details?.['rule']).toBe('CENTRO_COSTE_OTRO_CLIENTE');
    const quote = await call('/quotes', {
      method: 'POST',
      cookie: lucia,
      body: { clienteId: CLIENT_SEED.NORTE_SOLAR, fechaCreacion: '2026-12-10', fechaValidez: '2027-01-31', centroCosteId: COST_CENTER.LOG_01, lineas: [lineBody()] },
    });
    expect((await expectError(quote, 422)).details?.['rule']).toBe('CENTRO_COSTE_OTRO_CLIENTE');

    const created = await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers`, { method: 'POST', cookie: lucia, body: { codigo: `tmp-${uniqueSuffix().slice(-5)}`, nombre: `Proyecto temporal ${uniqueSuffix()}` } });
    const cc = CostCenterResponseSchema.parse(await created.json()).costCenter;
    await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers/${cc.id}/deactivate`, { method: 'POST', cookie: lucia, body: { version: cc.version } });
    const inactive = await call('/invoices', { method: 'POST', cookie: lucia, body: nsDraftBody({ centroCosteId: cc.id }) });
    expect((await expectError(inactive, 422)).details?.['rule']).toBe('CENTRO_COSTE_INACTIVO');
  });

  it('gestión de centros de coste del cliente en cartera: alta, duplicados (409), concurrencia (409) y (des)activación', async () => {
    const suffix = uniqueSuffix().slice(-5);
    const res = await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers`, {
      method: 'POST',
      cookie: lucia,
      body: { codigo: `pry-${suffix}`, nombre: `Parque Eólico ${suffix}`, descripcion: 'Ampliación 2027' },
    });
    expect(res.status).toBe(201);
    const cc = CostCenterResponseSchema.parse(await res.json()).costCenter;
    expect(cc).toMatchObject({ clienteId: CLIENT_SEED.NORTE_SOLAR, codigo: `PRY-${suffix}`, activo: true, version: 1 });
    expect((await auditByRequest(res.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['COST_CENTER_CREATED']);

    const dupCode = await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers`, { method: 'POST', cookie: lucia, body: { codigo: `PRY-${suffix}`, nombre: 'Otro nombre distinto' } });
    expect((await expectError(dupCode, 409)).details?.['conflictType']).toBe('DUPLICATE_COST_CENTER_CODE');
    const dupName = await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers`, { method: 'POST', cookie: lucia, body: { codigo: `ALT-${suffix}`, nombre: `parque eólico ${suffix}` } });
    expect((await expectError(dupName, 409)).details?.['conflictType']).toBe('DUPLICATE_COST_CENTER_NAME');

    const patched = await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers/${cc.id}`, { method: 'PATCH', cookie: lucia, body: { version: 1, nombre: `Parque Eólico ${suffix} (fase 2)` } });
    expect(patched.status).toBe(200);
    await expectError(await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers/${cc.id}`, { method: 'PATCH', cookie: lucia, body: { version: 1, nombre: 'Concurrente' } }), 409);
    // El centro de un cliente no es accesible a través de la ruta de otro cliente.
    await expectError(await call(`/clients/${CLIENT_SEED.ALBA}/cost-centers/${cc.id}`, { method: 'PATCH', cookie: lucia, body: { version: 2, nombre: 'Cruzado' } }), 404);

    const list = CostCentersListResponseSchema.parse(await (await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers`, { cookie: lucia })).json()).items;
    expect(list.map((c) => c.codigo)).toEqual(expect.arrayContaining(['PRY-SOL-01', 'PRY-SOL-02', `PRY-${suffix}`]));
    const off = await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers/${cc.id}/deactivate`, { method: 'POST', cookie: lucia, body: { version: 2 } });
    expect(CostCenterResponseSchema.parse(await off.json()).costCenter.activo).toBe(false);
    await expectError(await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers/${cc.id}/deactivate`, { method: 'POST', cookie: lucia, body: { version: 3 } }), 422);
    const on = await call(`/clients/${CLIENT_SEED.NORTE_SOLAR}/cost-centers/${cc.id}/reactivate`, { method: 'POST', cookie: lucia, body: { version: 3 } });
    expect(CostCenterResponseSchema.parse(await on.json()).costCenter.activo).toBe(true);
  });

  it('tasas de cambio: histórico de solo inserción (par + fecha duplicado → 409) y misma divisa → 422', async () => {
    await expectError(
      await call('/billing/exchange-rates', { method: 'POST', cookie: admin, body: { divisaOrigen: 'CHF', tasaMicros: 1_000_001, fechaRegistro: '2026-12-01' } }),
      409,
    );
    const same = await call('/billing/exchange-rates', { method: 'POST', cookie: admin, body: { divisaOrigen: 'EUR', divisaDestino: 'EUR', tasaMicros: 1_000_000, fechaRegistro: '2026-12-01' } });
    expect((await expectError(same, 422)).details?.['rule']).toBe('MISMA_DIVISA');
    await expectError(await call('/billing/exchange-rates', { method: 'POST', cookie: admin, body: { divisaOrigen: 'GBP', tasaMicros: 1.19, fechaRegistro: '2026-12-01' } }), 400);
  });
});

/* ==================================================================================================
 * 5. Aprobación (FR-49, RB-16), anti-autoaprobación (RB-07), concurrencia optimista (FR-74) y FR-32.
 * ================================================================================================ */
describe('Aprobación previa, anti-autoaprobación, concurrencia y advertencias de entrega (FR-49, RB-07, FR-74, FR-32)', () => {
  it('descuento del 20 %: la emisión directa y «lista para emitir» devuelven 422 APPROVAL_REQUIRED; se solicita aprobación', async () => {
    const facBefore = await seriesLastNumber(SERIES.FAC);
    const draft = await createInvoice(lucia, nsDraftBody({ lineas: [lineBody({ precioUnitarioCents: 45_000, descuentoBps: 2_000 })] }));
    expect(draft.requiereAprobacion).toBe(true);
    expect(draft.motivosAprobacion.join(' ')).toMatch(/Descuento extraordinario/);
    expect(draft.operacionesPermitidas).toEqual(['editar', 'eliminar', 'solicitar_aprobacion', 'anular']);

    const emit = await emitInvoice(lucia, draft.id, draft.version);
    expect((await expectError(emit, 422)).details?.['rule']).toBe('APPROVAL_REQUIRED');
    const ready = await invoiceAction(lucia, draft.id, 'mark-ready', { version: draft.version });
    expect((await expectError(ready, 422)).details?.['rule']).toBe('APPROVAL_REQUIRED');
    const preview = EmissionPreviewResponseSchema.parse(await (await call(`/invoices/${draft.id}/emission-preview?fechaEmision=2026-12-15`, { cookie: lucia })).json()).preview;
    expect(preview.puedeEmitir).toBe(false);
    expect(preview.bloqueos.map((b) => b.codigo)).toContain('APROBACION_REQUERIDA');
    expect(await seriesLastNumber(SERIES.FAC)).toBe(facBefore);

    const requested = await invoiceActionOk(lucia, draft.id, 'request-approval', { version: draft.version, motivo: 'Descuento de lanzamiento pactado' });
    expect(requested).toMatchObject({ estado: 'PENDIENTE_APROBACION', aprobacion: { solicitadaPor: { id: LUCIA }, motivoSolicitud: 'Descuento de lanzamiento pactado' } });
    // Edición bloqueada mientras está pendiente de aprobación.
    await expectError(await call(`/invoices/${draft.id}`, { method: 'PATCH', cookie: lucia, body: { version: requested.version, notas: 'Cambio' } }), 422);
    expect(await auditFor('INVOICE_APPROVAL_REQUESTED', draft.id)).toHaveLength(1);
  });

  it('RB-07: un Administrador no puede aprobar su propia factura de 6.000 €; otro Administrador sí, y después se emite', async () => {
    const draft = await createInvoice(admin, nsDraftBody({ lineas: [lineBody({ precioUnitarioCents: 600_000, impuestoBps: 0 })] }));
    expect(draft).toMatchObject({ requiereAprobacion: true, importeTotalMonedaBaseCents: 600_000 });
    const requested = await invoiceActionOk(admin, draft.id, 'request-approval', { version: draft.version, motivo: 'Proyecto especial de alto importe' });

    const self = await invoiceAction(admin, draft.id, 'approve', { version: requested.version });
    const denied = await expectForbiddenAudited(self, SEED_IDS.ADMIN);
    expect(denied).toMatchObject({ rule: 'RB-07', operacion: 'invoices.approve' });
    expect((await getInvoice(admin, draft.id)).estado).toBe('PENDIENTE_APROBACION');

    const otherAdmin = await createUserDirect('ADMINISTRADOR', { nombre: 'Segunda Administradora' });
    const otherCookie = await loginOk(otherAdmin.email, otherAdmin.password);
    const approved = await invoiceActionOk(otherCookie, draft.id, 'approve', { version: requested.version, comentarios: 'Validado con dirección financiera' });
    expect(approved).toMatchObject({
      estado: 'LISTA_PARA_EMITIR',
      aprobacion: { aprobadoPor: { id: otherAdmin.id }, comentarios: 'Validado con dirección financiera' },
      operacionesPermitidas: ['emitir', 'devolver_a_borrador', 'anular'],
    });
    const { invoice } = await emitOk(admin, draft.id, approved.version);
    expect(invoice.estado).toBe('EMITIDA');
    expect(invoice.numeroFactura).toMatch(/^FAC-2026-\d{6}$/);
  });

  it('el Administrador aprueba la factura pendiente solicitada por Lucía (seed) y un Superadministrador también puede aprobar', async () => {
    const pending = await getInvoice(admin, INVOICE.PENDIENTE_NS);
    expect(pending).toMatchObject({ estado: 'PENDIENTE_APROBACION', requiereAprobacion: true, aprobacion: { solicitadaPor: { id: LUCIA } } });
    const approved = await invoiceActionOk(admin, INVOICE.PENDIENTE_NS, 'approve', { version: pending.version });
    expect(approved.estado).toBe('LISTA_PARA_EMITIR');
    expect(await auditFor('INVOICE_APPROVED', INVOICE.PENDIENTE_NS)).toHaveLength(1);

    const draft = await createInvoice(admin, nsDraftBody({ lineas: [lineBody({ precioUnitarioCents: 700_000, impuestoBps: 0 })] }));
    const requested = await invoiceActionOk(admin, draft.id, 'request-approval', { version: draft.version, motivo: 'Suministro extraordinario' });
    expect((await invoiceActionOk(superadmin, draft.id, 'approve', { version: requested.version })).estado).toBe('LISTA_PARA_EMITIR');
  });

  it('rechazar la aprobación devuelve la factura a BORRADOR registrando los comentarios del aprobador', async () => {
    const draft = await createInvoice(lucia, nsDraftBody({ lineas: [lineBody({ precioUnitarioCents: 45_000, descuentoBps: 2_500 })] }));
    const requested = await invoiceActionOk(lucia, draft.id, 'request-approval', { version: draft.version, motivo: 'Descuento por volumen' });
    await expectError(await invoiceAction(admin, draft.id, 'reject-approval', { version: requested.version, comentarios: 'no' }), 400);
    const res = await invoiceAction(admin, draft.id, 'reject-approval', { version: requested.version, comentarios: 'Reduzca el descuento al 10 %' });
    expect(res.status).toBe(200);
    const rejected = InvoiceResponseSchema.parse(await res.json()).invoice;
    expect(rejected).toMatchObject({ estado: 'BORRADOR', aprobacion: { comentarios: 'Reduzca el descuento al 10 %', aprobadoPor: null } });
    expect(rejected.motivoEstado).toContain('Reduzca el descuento al 10 %');
    expect((await auditByRequest(res.headers.get('X-Request-Id'))).map((a) => a.accion)).toEqual(['INVOICE_APPROVAL_REJECTED']);

    // Corregido el descuento, ya no requiere aprobación y puede marcarse lista y emitirse.
    const fixed = await call(`/invoices/${draft.id}`, {
      method: 'PATCH',
      cookie: lucia,
      body: { version: rejected.version, lineas: [lineBody({ precioUnitarioCents: 45_000, descuentoBps: 1_000 })] },
    });
    const fixedInvoice = InvoiceResponseSchema.parse(await fixed.json()).invoice;
    expect(fixedInvoice.requiereAprobacion).toBe(false);
    const ready = await invoiceActionOk(lucia, draft.id, 'mark-ready', { version: fixedInvoice.version });
    expect(ready.estado).toBe('LISTA_PARA_EMITIR');
    const back = await invoiceActionOk(lucia, draft.id, 'return-to-draft', { version: ready.version, motivo: 'Revisar notas' });
    expect(back).toMatchObject({ estado: 'BORRADOR', motivoEstado: 'Revisar notas' });
  });

  it('cliente en PENDIENTE_VALIDACION (Atlantic BioLabs): la vista previa muestra bloqueos y la emisión devuelve 422 (RB-04, FR-31)', async () => {
    const facBefore = await seriesLastNumber(SERIES.FAC);
    const draft = await createInvoice(admin, { clienteId: CLIENT_SEED.ATLANTIC, fechaEmisionPrevista: '2026-12-15', lineas: [lineBody({ impuestoBps: 0 })] });
    expect(draft).toMatchObject({ divisa: 'GBP', fechaVencimiento: '2027-01-14' });
    const previewRes = await call(`/invoices/${draft.id}/emission-preview?fechaEmision=2026-12-15`, { cookie: admin });
    const preview = EmissionPreviewResponseSchema.parse(await previewRes.json()).preview;
    expect(preview.puedeEmitir).toBe(false);
    expect(preview.bloqueos.map((b) => b.codigo)).toEqual(expect.arrayContaining(['CLIENTE_NO_ACTIVO', 'SIN_CONTACTO_FACTURACION']));
    expect(preview.tasaCambio).toMatchObject({ tasaMicros: 1_190_000 });

    const emit = await emitInvoice(admin, draft.id, draft.version);
    const error = await expectError(emit, 422);
    expect(error.details?.['rule']).toBe('EMISSION_BLOCKED');
    expect(error.details?.['bloqueos']).toEqual(expect.arrayContaining(['CLIENTE_NO_ACTIVO', 'SIN_CONTACTO_FACTURACION']));
    expect(await seriesLastNumber(SERIES.FAC)).toBe(facBefore);
    expect((await getInvoice(admin, draft.id)).estado).toBe('BORRADOR');
  });

  it('cliente ACTIVO sin correo utilizable: emite con advertencia y entrega PENDIENTE (FR-32)', async () => {
    const client = await createActiveClient(admin);
    await env.DB.prepare(
      "UPDATE personas_contacto SET email = 'sin-correo-' || id WHERE id IN (SELECT persona_contacto_id FROM clientes_contactos WHERE cliente_id = ?)",
    )
      .bind(client.id)
      .run();
    const draft = await createInvoice(admin, { clienteId: client.id, fechaEmisionPrevista: '2026-12-15', lineas: [lineBody()] });
    const preview = EmissionPreviewResponseSchema.parse(await (await call(`/invoices/${draft.id}/emission-preview?fechaEmision=2026-12-15`, { cookie: admin })).json())
      .preview;
    expect(preview.puedeEmitir).toBe(true);
    expect(preview.advertencias.map((a) => a.codigo)).toEqual(['SIN_EMAIL_UTILIZABLE']);
    const { invoice, advertencias } = await emitOk(admin, draft.id, draft.version);
    expect(invoice).toMatchObject({ estado: 'EMITIDA', estadoEntrega: 'PENDIENTE' });
    expect(advertencias.map((a) => a.codigo)).toEqual(['SIN_EMAIL_UTILIZABLE']);
  });

  it('edición concurrente de una factura borrador con versión desactualizada devuelve 409 (FR-74)', async () => {
    const draft = await createInvoice(lucia, nsDraftBody());
    const first = await call(`/invoices/${draft.id}`, { method: 'PATCH', cookie: lucia, body: { version: draft.version, lineas: [lineBody({ cantidadX100: 300 })] } });
    expect(first.status).toBe(200);
    const updated = InvoiceResponseSchema.parse(await first.json()).invoice;
    expect(updated).toMatchObject({ version: 2, importeTotalCents: 36_300 });
    expect(updated.lineas).toHaveLength(1);
    const second = await call(`/invoices/${draft.id}`, { method: 'PATCH', cookie: lucia, body: { version: draft.version, notas: 'Edición concurrente' } });
    const error = await expectError(second, 409);
    expect(error.details).toMatchObject({ conflictType: 'VERSION_MISMATCH', currentVersion: 2 });
  });

  it('EMITIDA → VENCIDA solo cuando el vencimiento ya pasó; con vencimiento futuro devuelve 422', async () => {
    const old = await createInvoice(lucia, nsDraftBody({ fechaEmisionPrevista: '2026-10-01' }));
    expect(old.fechaVencimiento).toBe('2026-10-31');
    const { invoice } = await emitOk(lucia, old.id, old.version, { fechaEmision: '2026-10-01' });
    expect(invoice.vencidaSegunFecha).toBe(true);
    const overdue = await invoiceActionOk(lucia, old.id, 'mark-overdue', { version: invoice.version });
    expect(overdue).toMatchObject({ estado: 'VENCIDA', operacionesPermitidas: ['marcar_pagada', 'marcar_rectificada', 'marcar_incobrable'] });
    expect(await auditFor('INVOICE_MARKED_OVERDUE', old.id)).toHaveLength(1);

    const future = await createInvoice(lucia, nsDraftBody({ fechaVencimiento: '2030-12-31' }));
    expect(future).toMatchObject({ fechaVencimientoPersonalizada: true, requiereAprobacion: true });
    const requested = await invoiceActionOk(lucia, future.id, 'request-approval', { version: future.version, motivo: 'Plazo especial acordado' });
    const approved = await invoiceActionOk(admin, future.id, 'approve', { version: requested.version });
    const emitted = await emitOk(lucia, future.id, approved.version);
    expect(emitted.invoice.vencidaSegunFecha).toBe(false);
    const notYet = await invoiceAction(lucia, future.id, 'mark-overdue', { version: emitted.invoice.version });
    expect((await expectError(notYet, 422)).details?.['rule']).toBe('NOT_OVERDUE');
  });

  it('FR-49 / RB-16: registrar una tasa de cambio tras crear un borrador multidivisa bloquea mark-ready y la emisión sin aprobación', async () => {
    const facBefore = await seriesLastNumber(SERIES.FAC);
    // 1. Borrador en JPY sin tasa registrada todavía → inicialmente requiereAprobacion = false.
    const jpyDraft = await createInvoice(lucia, {
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      divisa: 'JPY',
      fechaEmisionPrevista: '2026-12-15',
      lineas: [lineBody({ precioUnitarioCents: 1_000_000, impuestoBps: 0 })],
    });
    expect(jpyDraft.requiereAprobacion).toBe(false);
    // 2. Otro borrador en CAD marcado listo antes de existir tasa CAD → EUR.
    const cadDraft = await createInvoice(lucia, {
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      divisa: 'CAD',
      fechaEmisionPrevista: '2026-12-15',
      lineas: [lineBody({ precioUnitarioCents: 1_000_000, impuestoBps: 0 })],
    });
    const cadReady = await invoiceActionOk(lucia, cadDraft.id, 'mark-ready', { version: cadDraft.version });
    expect(cadReady.estado).toBe('LISTA_PARA_EMITIR');

    // Al registrar tasas que colocan ambos totales > 5.000,00 €:
    expect(
      (await call('/billing/exchange-rates', { method: 'POST', cookie: admin, body: { divisaOrigen: 'JPY', tasaMicros: 600_000, fechaRegistro: '2026-12-01' } })).status,
    ).toBe(201);
    expect(
      (await call('/billing/exchange-rates', { method: 'POST', cookie: admin, body: { divisaOrigen: 'CAD', tasaMicros: 700_000, fechaRegistro: '2026-12-01' } })).status,
    ).toBe(201);

    // `mark-ready` sobre el borrador JPY ahora bloquea con APPROVAL_REQUIRED.
    const jpyReady = await invoiceAction(lucia, jpyDraft.id, 'mark-ready', { version: jpyDraft.version });
    expect((await expectError(jpyReady, 422)).details?.['rule']).toBe('APPROVAL_REQUIRED');

    // `cadReady` (que pasó a LISTA_PARA_EMITIR sin aprobación) queda bloqueada tanto en vista previa como en emisión.
    const previewRes = await call(`/invoices/${cadDraft.id}/emission-preview?fechaEmision=2026-12-15`, { cookie: lucia });
    const preview = EmissionPreviewResponseSchema.parse(await previewRes.json()).preview;
    expect(preview.puedeEmitir).toBe(false);
    expect(preview.bloqueos.map((b) => b.codigo)).toContain('APROBACION_REQUERIDA');

    const blockedEmit = await emitInvoice(lucia, cadDraft.id, cadReady.version);
    expect((await expectError(blockedEmit, 422)).details?.['rule']).toBe('APPROVAL_REQUIRED');
    expect(await seriesLastNumber(SERIES.FAC)).toBe(facBefore);

    // Tras devolver a borrador, solicitar aprobación y aprobar por Administrador, sí puede emitirse.
    const back = await invoiceActionOk(lucia, cadDraft.id, 'return-to-draft', { version: cadReady.version });
    const req = await invoiceActionOk(lucia, cadDraft.id, 'request-approval', { version: back.version, motivo: 'Importe superior tras registrar tasa CAD' });
    const app = await invoiceActionOk(admin, cadDraft.id, 'approve', { version: req.version, comentarios: 'OK' });
    const emitted = await emitOk(lucia, cadDraft.id, app.version);
    expect(emitted.invoice).toMatchObject({ estado: 'EMITIDA', divisa: 'CAD', importeTotalMonedaBaseCents: 700_000 });
  });
});

/* ==================================================================================================
 * 6. Búsqueda, filtros (FR-17) y paginación en servidor (NFR-46).
 * ================================================================================================ */
describe('Filtros de facturas (FR-17) y paginación en servidor (NFR-46)', () => {
  async function list(cookie: string, query: string) {
    const response = await call(`/invoices?${query}`, { cookie });
    expect(response.status).toBe(200);
    return InvoicesListResponseSchema.parse(await response.json());
  }

  it('filtra por tipo, estado, sector, rango de emisión, divisa, búsqueda y pendientes de aprobación', async () => {
    const emitidas = (await list(admin, 'tipo=PUNTUAL&estado=EMITIDA&pageSize=100')).items;
    expect(emitidas.every((i) => i.tipo === 'PUNTUAL' && i.estado === 'EMITIDA')).toBe(true);
    expect(emitidas.map((i) => i.id)).toEqual(expect.arrayContaining([INVOICE.EMITIDA_NS, INVOICE.EMITIDA_CHF]));

    const tecnologia = (await list(admin, `sector=${encodeURIComponent('Tecnología')}&pageSize=100`)).items;
    expect(tecnologia.length).toBeGreaterThan(0);
    expect(tecnologia.every((i) => i.clienteSector === 'Tecnología')).toBe(true);
    expect((await list(lucia, `sector=${encodeURIComponent('Tecnología')}`)).items).toHaveLength(0);

    const rango = (await list(admin, 'fechaEmisionDesde=2026-11-15&fechaEmisionHasta=2026-11-15&estado=EMITIDA')).items;
    expect(rango.map((i) => i.id)).toEqual([INVOICE.EMITIDA_NS]);

    const chf = (await list(admin, 'divisa=chf&pageSize=100')).items;
    expect(chf.length).toBeGreaterThan(0);
    expect(chf.every((i) => i.divisa === 'CHF')).toBe(true);
    expect(chf.find((i) => i.id === INVOICE.EMITIDA_CHF)).toMatchObject({ importeTotalMonedaBaseCents: 250_800, monedaBase: 'EUR' });

    expect((await list(admin, 'search=FAC-2026-000001')).items.map((i) => i.id)).toEqual([INVOICE.EMITIDA_NS]);
    const helvetia = (await list(admin, 'search=helvetia&pageSize=100')).items;
    expect(helvetia.every((i) => i.clienteId === CLIENT_SEED.HELVETIA)).toBe(true);

    const pendientes = (await list(admin, 'soloPendientesAprobacion=true&pageSize=100')).items;
    expect(pendientes.length).toBeGreaterThan(0);
    expect(pendientes.every((i) => i.estado === 'PENDIENTE_APROBACION')).toBe(true);

    const porCliente = (await list(admin, `clienteId=${CLIENT_SEED.ALBA}&categoriaId=${CATEGORY.CONSULTORIA}&estadoEntrega=PENDIENTE`)).items;
    expect(porCliente.map((i) => i.id)).toContain(INVOICE.BORRADOR_ALBA);

    await expectError(await call('/invoices?estado=FOO', { cookie: admin }), 400);
    await expectError(await call('/invoices?fechaEmisionDesde=2026-02-30', { cookie: admin }), 400);
  });

  it('pagina en servidor con metadatos coherentes y páginas disjuntas', async () => {
    const page1 = await list(admin, 'pageSize=2&page=1');
    const page2 = await list(admin, 'pageSize=2&page=2');
    expect(page1.items).toHaveLength(2);
    expect(page1.pagination).toMatchObject({ page: 1, pageSize: 2 });
    expect(page1.pagination.totalPages).toBe(Math.ceil(page1.pagination.totalItems / 2));
    expect(page2.pagination.totalItems).toBe(page1.pagination.totalItems);
    const ids1 = new Set(page1.items.map((i) => i.id));
    expect(page2.items.some((i) => ids1.has(i.id))).toBe(false);
    await expectError(await call('/invoices?pageSize=101', { cookie: admin }), 400);
    expect((await call('/invoices')).status).toBe(401);
  });
});
