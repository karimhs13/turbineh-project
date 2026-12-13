import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../../src/infrastructure/db/client';
import { PaymentRepository } from '../../src/infrastructure/db/repositories/payment-repository';
import { parseBusinessDate } from '../../src/shared/datetime';
import {
  IngestPaymentResponseSchema,
  InvoicePaymentSummaryDtoSchema,
  PaymentEventResponseSchema,
  PaymentEventsListResponseSchema,
  RevertReconciliationResponseSchema,
} from '../../src/shared/schemas/payments';
import { auditFor, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import { call, createInvoice, emitOk, expectDbFailure, getInvoice, lineBody } from './billing-helpers';
import { CLIENT_SEED } from './client-helpers';

describe('SLICE-09 — Pagos, Motor de Conciliación, Discrepancias, Q-09 y Reversión (NFR-39)', () => {
  let adminCookie = '';
  let lectorCookie = '';
  let lector2Cookie = '';

  beforeAll(async () => {
    await ensureSeed();
    adminCookie = await loginOk('admin@turbineh.com');
    lectorCookie = await loginOk('lector@turbineh.com');
    lector2Cookie = await loginOk('lector2@turbineh.com');
  });

  async function emitFreshInvoice(
    cookie: string,
    clienteId: string,
    precioUnitarioCents: number,
    divisa = 'EUR',
    impuestoBps = 0,
  ) {
    const draft = await createInvoice(cookie, {
      clienteId,
      divisa,
      fechaEmisionPrevista: '2026-12-10',
      lineas: [lineBody({ precioUnitarioCents, impuestoBps, descripcion: 'Servicio prueba SLICE-09' })],
    });
    const emitted = await emitOk(cookie, draft.id, draft.version, { fechaEmision: '2026-12-10' });
    return emitted.invoice;
  }

  it('escenario 1 (EXACT_MATCH): webhook BANK_TRANSFER concilia automáticamente, marca PAGADA y audita', async () => {
    const inv = await emitFreshInvoice(adminCookie, CLIENT_SEED.NORTE_SOLAR, 31_700, 'EUR', 0);

    const res = await call('/integrations/payments/webhook', {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': 'pay-exact-0001' },
      body: {
        provider: 'BANK_TRANSFER',
        referenciaBanco: 'SEPA-EXACT-TEST-01',
        fechaValor: '2026-12-11',
        importeCentimos: 31_700,
        moneda: 'EUR',
        concepto: `Liquidación factura ${inv.numeroFactura}`,
        ordenanteNombre: 'Norte Solar Energía S.L.',
      },
    });
    expect(res.status).toBe(201);
    const body = IngestPaymentResponseSchema.parse(await res.json());
    expect(body.decision).toBe('EXACT_MATCH');
    expect(body.event.estado).toBe('CONCILIADO');
    expect(body.event.importeImputadoCents).toBe(31_700);
    expect(body.event.importeDisponibleCents).toBe(0);
    expect(body.event.conciliaciones).toHaveLength(1);
    expect(body.event.conciliaciones[0]!.tipoConciliacion).toBe('AUTOMATICA');
    expect(body.event.conciliaciones[0]!.estado).toBe('ACTIVA');

    const updatedInv = await getInvoice(adminCookie, inv.id);
    expect(updatedInv.estado).toBe('PAGADA');
    expect(updatedInv.saldoPendienteCents).toBe(0);

    const autoAudit = await auditFor('PAYMENT_RECONCILED_AUTO', body.event.conciliaciones[0]!.id);
    const paidAudit = await auditFor('INVOICE_MARKED_PAID', inv.id);
    expect(autoAudit.length).toBeGreaterThanOrEqual(1);
    expect(paidAudit.length).toBeGreaterThanOrEqual(1);

    // Idempotencia: reenvío con misma clave y mismo cuerpo → 200 sin duplicar
    const replay = await call('/integrations/payments/webhook', {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': 'pay-exact-0001' },
      body: {
        provider: 'BANK_TRANSFER',
        referenciaBanco: 'SEPA-EXACT-TEST-01',
        fechaValor: '2026-12-11',
        importeCentimos: 31_700,
        moneda: 'EUR',
        concepto: `Liquidación factura ${inv.numeroFactura}`,
        ordenanteNombre: 'Norte Solar Energía S.L.',
      },
    });
    expect(replay.status).toBe(200);
    expect(replay.headers.get('Idempotency-Replayed')).toBe('true');

    // Misma clave con distinto payload → 409
    const conflictKey = await call('/integrations/payments/webhook', {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': 'pay-exact-0001' },
      body: {
        provider: 'BANK_TRANSFER',
        referenciaBanco: 'SEPA-EXACT-TEST-01',
        fechaValor: '2026-12-11',
        importeCentimos: 31_701,
        moneda: 'EUR',
        concepto: `Liquidación factura ${inv.numeroFactura}`,
      },
    });
    expect(conflictKey.status).toBe(409);

    // Misma transacción sin clave de idempotencia → 409
    const dupTx = await call('/integrations/payments/webhook', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        provider: 'BANK_TRANSFER',
        referenciaBanco: 'SEPA-EXACT-TEST-01',
        fechaValor: '2026-12-11',
        importeCentimos: 31_700,
        moneda: 'EUR',
        concepto: `Duplicado ${inv.numeroFactura}`,
      },
    });
    expect(dupTx.status).toBe(409);
  });

  it('escenario 2 (PARTIAL_PAYMENT, RB-24, Q-04): simulador PAYMENT_GATEWAY imputa parcial, mantiene abierta la factura y abre incidencia', async () => {
    const inv = await emitFreshInvoice(adminCookie, CLIENT_SEED.NORTE_SOLAR, 42_500, 'EUR', 0);

    const res = await call('/payments/events/simulate', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        origenPago: 'PAYMENT_GATEWAY',
        referenciaTransaccion: 'GW-PARTIAL-TEST-01',
        fechaCobro: '2026-12-11',
        importeCents: 20_000,
        divisa: 'EUR',
        concepto: `Pago parcial pasarela ${inv.numeroFactura}`,
        referenciaFactura: inv.numeroFactura,
      },
    });
    expect(res.status).toBe(201);
    const body = IngestPaymentResponseSchema.parse(await res.json());
    expect(body.decision).toBe('PARTIAL_PAYMENT');
    expect(body.event.estado).toBe('CON_DISCREPANCIA');
    expect(body.event.importeImputadoCents).toBe(20_000);
    expect(body.event.discrepancia?.tipo).toBe('PAGO_INFERIOR');
    expect(body.event.discrepancia?.importeDiferenciaCents).toBe(22_500);
    expect(body.incidenciaCreadaId).not.toBeNull();

    const updatedInv = await getInvoice(adminCookie, inv.id);
    expect(updatedInv.estado).toBe('EMITIDA');
    expect(updatedInv.saldoPendienteCents).toBe(22_500);
  });

  it('escenario 3 (OVERPAYMENT, FR-64, Q-04): no marca PAGADA, retiene cobro con PAGO_SUPERIOR y abre incidencia', async () => {
    const inv = await emitFreshInvoice(adminCookie, CLIENT_SEED.ALBA, 19_000, 'EUR', 0);

    const res = await call('/payments/events/simulate', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        origenPago: 'BANK_TRANSFER',
        referenciaTransaccion: 'SEPA-OVER-TEST-01',
        fechaCobro: '2026-12-11',
        importeCents: 25_000,
        divisa: 'EUR',
        concepto: `Transferencia excesiva ${inv.numeroFactura}`,
        referenciaFactura: inv.numeroFactura,
      },
    });
    expect(res.status).toBe(201);
    const body = IngestPaymentResponseSchema.parse(await res.json());
    expect(body.decision).toBe('OVERPAYMENT');
    expect(body.event.estado).toBe('CON_DISCREPANCIA');
    expect(body.event.importeImputadoCents).toBe(0);
    expect(body.event.discrepancia?.tipo).toBe('PAGO_SUPERIOR');
    expect(body.event.discrepancia?.importeDiferenciaCents).toBe(6_000);
    expect(body.incidenciaCreadaId).not.toBeNull();

    const updatedInv = await getInvoice(adminCookie, inv.id);
    expect(updatedInv.estado).toBe('EMITIDA');
    expect(updatedInv.saldoPendienteCents).toBe(19_000);
  });

  it('escenario 4A (AMBIGUOUS en carteras distintas, RB-23, Q-09): BANDEJA_ADMINISTRACION bloquea LECTOR (403+AUTHZ_DENIED) y audita acceso ADMIN', async () => {
    // Norte Solar pertenece a lector (0003); Helvetia pertenece a lector2 (0004).
    const invNs = await emitFreshInvoice(adminCookie, CLIENT_SEED.NORTE_SOLAR, 37_777, 'EUR', 0);
    const invHelv = await emitFreshInvoice(adminCookie, CLIENT_SEED.HELVETIA, 37_777, 'EUR', 0);

    const res = await call('/payments/events/simulate', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        origenPago: 'BANK_TRANSFER',
        referenciaTransaccion: 'SEPA-AMB-MULTI-01',
        fechaCobro: '2026-12-11',
        importeCents: 37_777,
        divisa: 'EUR',
        concepto: 'Transferencia sin referencia con importe duplicado entre carteras',
      },
    });
    expect(res.status).toBe(201);
    const body = IngestPaymentResponseSchema.parse(await res.json());
    expect(body.decision).toBe('AMBIGUOUS');
    expect(body.event.enrutamientoAlerta).toBe('BANDEJA_ADMINISTRACION');
    expect(body.event.responsableAlerta).toBeNull();

    // LECTOR no ve el evento en listado ni puede abrirlo ni conciliarlo (Q-09)
    const lectorList = PaymentEventsListResponseSchema.parse(
      await (await call('/payments/events?pageSize=100', { cookie: lectorCookie })).json(),
    );
    expect(lectorList.items.some((e) => e.id === body.event.id)).toBe(false);

    const lectorGet = await call(`/payments/events/${body.event.id}`, { cookie: lectorCookie });
    expect(lectorGet.status).toBe(403);
    const deniedAudits = await auditFor('AUTHZ_DENIED', body.event.id);
    expect(deniedAudits.length).toBeGreaterThanOrEqual(1);

    const lectorReconcile = await call(`/payments/events/${body.event.id}/reconcile`, {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        version: body.event.version,
        imputaciones: [{ facturaId: invNs.id, importeImputadoCents: 37_777 }],
        motivo: 'Intento no autorizado de lector sobre bandeja administración',
      },
    });
    expect(lectorReconcile.status).toBe(403);

    // ADMIN accede (200 + PAYMENT_AMBIGUOUS_ACCESSED) y concilia manualmente
    const adminGet = await call(`/payments/events/${body.event.id}`, { cookie: adminCookie });
    expect(adminGet.status).toBe(200);
    const accessedAudits = await auditFor('PAYMENT_AMBIGUOUS_ACCESSED', body.event.id);
    expect(accessedAudits.length).toBeGreaterThanOrEqual(1);

    const manualRes = await call(`/payments/events/${body.event.id}/reconcile`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        version: body.event.version,
        imputaciones: [{ facturaId: invHelv.id, importeImputadoCents: 37_777 }],
        motivo: 'Verificado con cliente Helvetia en extracto bancario',
        resolverDiscrepancia: true,
      },
    });
    expect(manualRes.status).toBe(200);
    const manualBody = PaymentEventResponseSchema.parse(await manualRes.json());
    expect(manualBody.event.estado).toBe('CONCILIADO');
    expect(manualBody.event.discrepancia?.resuelta).toBe(true);
    expect((await getInvoice(adminCookie, invHelv.id)).estado).toBe('PAGADA');
    expect((await getInvoice(adminCookie, invNs.id)).estado).toBe('EMITIDA');
  });

  it('escenario 4B (AMBIGUOUS en misma cartera, Q-09): RESPONSABLE_CARTERA accesible por su LECTOR y bloqueado para lector2', async () => {
    // Norte Solar y Alba Logística pertenecen ambos a lector@turbineh.com (0003).
    const inv1 = await emitFreshInvoice(adminCookie, CLIENT_SEED.NORTE_SOLAR, 29_111, 'EUR', 0);
    await emitFreshInvoice(adminCookie, CLIENT_SEED.ALBA, 29_111, 'EUR', 0);

    const sim = await call('/payments/events/simulate', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        origenPago: 'BANK_TRANSFER',
        referenciaTransaccion: 'SEPA-AMB-SAME-PORTFOLIO-01',
        fechaCobro: '2026-12-11',
        importeCents: 29_111,
        divisa: 'EUR',
        concepto: 'Transferencia ambigua dentro de cartera de Lucía',
      },
    });
    expect(sim.status).toBe(201);
    const body = IngestPaymentResponseSchema.parse(await sim.json());
    expect(body.event.enrutamientoAlerta).toBe('RESPONSABLE_CARTERA');
    expect(body.event.responsableAlerta?.email).toBe('lector@turbineh.com');

    // Otro LECTOR (lector2) queda bloqueado con 403
    expect((await call(`/payments/events/${body.event.id}`, { cookie: lector2Cookie })).status).toBe(403);

    // LECTOR titular sí puede verlo y conciliarlo manualmente
    expect((await call(`/payments/events/${body.event.id}`, { cookie: lectorCookie })).status).toBe(200);
    const recRes = await call(`/payments/events/${body.event.id}/reconcile`, {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        version: body.event.version,
        imputaciones: [{ facturaId: inv1.id, importeImputadoCents: 29_111 }],
        motivo: 'Confirmado por la gestora de cartera con el cliente',
      },
    });
    expect(recRes.status).toBe(200);
    expect((await getInvoice(lectorCookie, inv1.id)).estado).toBe('PAGADA');
  });

  it('concurrencia optimista (409) en conciliación manual y reversión auditada (NFR-39) con trigger anti-DELETE', async () => {
    const inv = await emitFreshInvoice(adminCookie, CLIENT_SEED.NORTE_SOLAR, 15_500, 'EUR', 0);

    // Cobro con referencia e importe exactos → conciliación automática ACTIVA que después se revierte
    const sim = await call('/payments/events/simulate', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        origenPago: 'BANK_TRANSFER',
        referenciaTransaccion: 'SEPA-REVERT-FLOW-01',
        fechaCobro: '2026-12-11',
        importeCents: 15_500,
        divisa: 'EUR',
        concepto: `Liquidación exacta ${inv.numeroFactura}`,
        referenciaFactura: inv.numeroFactura,
      },
    });
    expect(sim.status).toBe(201);
    const ingested = IngestPaymentResponseSchema.parse(await sim.json());
    const recId = ingested.event.conciliaciones[0]!.id;

    // LECTOR no puede revertir (403)
    const lectorRevert = await call(`/payments/reconciliations/${recId}/revert`, {
      method: 'POST',
      cookie: lectorCookie,
      body: { accion: 'REVERTIDA', motivo: 'Intento sin permisos de reversión' },
    });
    expect(lectorRevert.status).toBe(403);

    // El trigger SQL impide DELETE físico sobre conciliaciones_pago (NFR-39)
    const triggerErr = await expectDbFailure('DELETE FROM conciliaciones_pago WHERE id = ?', recId);
    expect(triggerErr).toContain('NFR-39');

    // ADMIN revierte → 200, registro pasa a REVERTIDA, factura regresa a EMITIDA con saldo restaurado y evento recupera importe disponible
    const adminRevert = await call(`/payments/reconciliations/${recId}/revert`, {
      method: 'POST',
      cookie: adminCookie,
      body: { accion: 'REVERTIDA', motivo: 'Devolución bancaria SEPA por cuenta cerrada' },
    });
    expect(adminRevert.status).toBe(200);
    const reverted = RevertReconciliationResponseSchema.parse(await adminRevert.json());
    expect(reverted.reconciliation.estado).toBe('REVERTIDA');
    expect(reverted.reconciliation.motivoReversion).toBe('Devolución bancaria SEPA por cuenta cerrada');
    expect(reverted.facturaEstadoNuevo).toBe('EMITIDA');
    expect(reverted.facturaSaldoPendienteNuevoCents).toBe(15_500);
    expect(reverted.event.importeDisponibleCents).toBe(15_500);

    // Concurrencia optimista (409) usando versión antigua del evento en conciliación manual
    const staleVersionRes = await call(`/payments/events/${reverted.event.id}/reconcile`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        version: 1, // versión ya incrementada a 2 tras reversión
        imputaciones: [{ facturaId: inv.id, importeImputadoCents: 15_500 }],
        motivo: 'Intento con versión obsoleta para validar 409',
      },
    });
    expect(staleVersionRes.status).toBe(409);

    // Resumen de cobros de la factura muestra historial inmutable y bloquea acceso a lector2
    const summaryRes = await call(`/payments/invoices/${inv.id}`, { cookie: lectorCookie });
    expect(summaryRes.status).toBe(200);
    const summary = InvoicePaymentSummaryDtoSchema.parse(await summaryRes.json());
    expect(summary.conciliaciones.some((c) => c.id === recId && c.estado === 'REVERTIDA')).toBe(true);
    expect((await call(`/payments/invoices/${inv.id}`, { cookie: lector2Cookie })).status).toBe(403);
  });

  it('atomicidad de la ingesta (CLAUDE.md §3): colisión de versión de la factura no persiste ninguna fila del Módulo 5', async () => {
    const inv = await emitFreshInvoice(adminCookie, CLIENT_SEED.NORTE_SOLAR, 27_300, 'EUR', 0);
    const before = await getInvoice(adminCookie, inv.id);
    const repo = new PaymentRepository(createDb(env.DB));

    const now = '2026-12-11T09:30:00.000Z';
    const today = parseBusinessDate('2026-12-11');
    const eventId = crypto.randomUUID();
    const reconciliationId = crypto.randomUUID();
    const discrepancyId = crypto.randomUUID();
    const incidentId = crypto.randomUUID();

    // Pago parcial (inserta evento + conciliación + discrepancia + incidencia) con versión de factura obsoleta.
    const result = await repo.persistIngestedPayment({
      event: {
        id: eventId,
        origenPago: 'BANK_TRANSFER',
        referenciaTransaccion: 'SEPA-STALE-VERSION-01',
        referenciaFacturaRecibida: inv.numeroFactura,
        concepto: `Pago parcial ${inv.numeroFactura}`,
        ordenanteNombre: null,
        ordenanteIdFiscal: null,
        fechaCobro: today,
        importeCents: 10_000,
        importeImputadoCents: 10_000,
        divisa: 'EUR',
        estado: 'CON_DISCREPANCIA',
        enrutamientoAlerta: 'NINGUNO',
        responsableAlertaUsuarioId: null,
        candidatosJson: '[]',
        payloadOrigenJson: '{}',
        estrategiaAplicada: 'ConciliacionPorReferenciaStrategy',
        registradoPorUsuarioId: SEED_IDS.ADMIN,
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      reconciliation: {
        id: reconciliationId,
        eventoCobroId: eventId,
        facturaId: inv.id,
        clienteId: CLIENT_SEED.NORTE_SOLAR,
        fechaConciliacion: today,
        importeImputadoCents: 10_000,
        divisa: 'EUR',
        tipoConciliacion: 'AUTOMATICA',
        reglaOrigen: 'ConciliacionPorReferenciaStrategy (pago parcial RB-24)',
        estado: 'ACTIVA',
        conciliadoPorUsuarioId: SEED_IDS.ADMIN,
        motivoReversion: null,
        revertidoPorUsuarioId: null,
        revertidoEn: null,
        createdAt: now,
        updatedAt: now,
      },
      invoiceUpdate: {
        facturaId: inv.id,
        expectedVersion: before.version - 1, // versión obsoleta: otro proceso modificó la factura
        nuevoEstado: before.estado,
        nuevoSaldoPendienteCents: before.saldoPendienteCents - 10_000,
      },
      discrepancy: {
        id: discrepancyId,
        eventoCobroId: eventId,
        facturaSugeridaId: inv.id,
        clienteSugeridoId: CLIENT_SEED.NORTE_SOLAR,
        tipo: 'PAGO_INFERIOR',
        importeDiferenciaCents: before.saldoPendienteCents - 10_000,
        divisa: 'EUR',
        descripcion: 'Pago parcial con versión obsoleta',
        fechaDeteccion: today,
        resuelta: false,
        resolucionNotas: null,
        resueltaPorUsuarioId: null,
        resueltaEn: null,
        createdAt: now,
        updatedAt: now,
      },
      incident: {
        id: incidentId,
        clienteId: CLIENT_SEED.NORTE_SOLAR,
        facturaId: inv.id,
        discrepanciaCobroId: discrepancyId,
        origen: 'DISCREPANCIA_COBRO',
        claveOrigenUnica: `DISCREPANCIA:${discrepancyId}`,
        titulo: 'Pago parcial con versión obsoleta',
        descripcion: 'Pago parcial con versión obsoleta',
        motivo: 'Discrepancia automática por pago inferior (RB-24).',
        fechaApertura: today,
        fechaRevision: null,
        prioridad: 'ALTA',
        estado: 'ABIERTA',
        recordatoriosPausados: false,
        resolucion: null,
        fechaResolucion: null,
        creadoPorUsuarioId: SEED_IDS.ADMIN,
        asignadoAUsuarioId: null,
        resueltoPorUsuarioId: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      now,
    });

    expect(result).toEqual({ ok: false, reason: 'VERSION_CONFLICT' });

    const count = async (sqlText: string, id: string) =>
      (await env.DB.prepare(sqlText).bind(id).first<{ n: number }>())?.n ?? -1;
    expect(await count('SELECT COUNT(*) AS n FROM eventos_cobro WHERE id = ?', eventId)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM conciliaciones_pago WHERE id = ?', reconciliationId)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM discrepancias_cobro WHERE id = ?', discrepancyId)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM incidencias_facturacion WHERE id = ?', incidentId)).toBe(0);

    const after = await getInvoice(adminCookie, inv.id);
    expect(after).toMatchObject({
      estado: before.estado,
      saldoPendienteCents: before.saldoPendienteCents,
      version: before.version,
    });

    // La referencia de transacción queda libre: el reintento legítimo se concilia sin 409 por duplicado.
    const retry = await call('/payments/events/simulate', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        origenPago: 'BANK_TRANSFER',
        referenciaTransaccion: 'SEPA-STALE-VERSION-01',
        fechaCobro: '2026-12-11',
        importeCents: 10_000,
        divisa: 'EUR',
        concepto: `Pago parcial ${inv.numeroFactura}`,
        referenciaFactura: inv.numeroFactura,
      },
    });
    expect(retry.status).toBe(201);
    const retried = IngestPaymentResponseSchema.parse(await retry.json());
    expect(retried.decision).toBe('PARTIAL_PAYMENT');
    expect((await getInvoice(adminCookie, inv.id)).saldoPendienteCents).toBe(before.saldoPendienteCents - 10_000);
  });

  it('reversión de una factura cobrada con vencimiento pasado la devuelve a VENCIDA (PagadaState.revertirPago, NFR-39)', async () => {
    const draft = await createInvoice(adminCookie, {
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      divisa: 'EUR',
      fechaEmisionPrevista: '2026-10-01',
      lineas: [lineBody({ precioUnitarioCents: 12_300, impuestoBps: 0, descripcion: 'Servicio vencido SLICE-09' })],
    });
    const { invoice: inv } = await emitOk(adminCookie, draft.id, draft.version, { fechaEmision: '2026-10-01' });
    expect(inv.fechaVencimiento < '2026-12-11').toBe(true);

    const sim = await call('/payments/events/simulate', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        origenPago: 'PAYMENT_GATEWAY',
        referenciaTransaccion: 'GW-REVERT-OVERDUE-01',
        fechaCobro: '2026-12-11',
        importeCents: 12_300,
        divisa: 'EUR',
        concepto: `Cobro tardío ${inv.numeroFactura}`,
        referenciaFactura: inv.numeroFactura,
      },
    });
    expect(sim.status).toBe(201);
    const ingested = IngestPaymentResponseSchema.parse(await sim.json());
    expect(ingested.decision).toBe('EXACT_MATCH');
    expect((await getInvoice(adminCookie, inv.id)).estado).toBe('PAGADA');
    const recId = ingested.event.conciliaciones[0]!.id;

    const revert = await call(`/payments/reconciliations/${recId}/revert`, {
      method: 'POST',
      cookie: adminCookie,
      body: { accion: 'DESVINCULADA', motivo: 'Cobro imputado a la factura equivocada' },
    });
    expect(revert.status).toBe(200);
    const reverted = RevertReconciliationResponseSchema.parse(await revert.json());
    expect(reverted.reconciliation.estado).toBe('DESVINCULADA');
    expect(reverted.facturaEstadoNuevo).toBe('VENCIDA');
    expect(reverted.facturaSaldoPendienteNuevoCents).toBe(12_300);
    expect(reverted.event.importeDisponibleCents).toBe(12_300);

    const after = await getInvoice(adminCookie, inv.id);
    expect(after).toMatchObject({ estado: 'VENCIDA', saldoPendienteCents: 12_300 });
    expect((await auditFor('PAYMENT_RECONCILIATION_REVERTED', recId)).length).toBe(1);
  });

  it('RBAC antes de validar el cuerpo: LECTOR recibe 403 en webhook y simulador aunque el payload sea inválido', async () => {
    const invalidBody = { provider: 'BANK_TRANSFER' };
    for (const path of ['/integrations/payments/webhook', '/payments/events/simulate']) {
      const lectorRes = await call(path, { method: 'POST', cookie: lectorCookie, body: invalidBody });
      expect(lectorRes.status).toBe(403);
      const adminRes = await call(path, { method: 'POST', cookie: adminCookie, body: invalidBody });
      expect(adminRes.status).toBe(400);
    }
  });
});
