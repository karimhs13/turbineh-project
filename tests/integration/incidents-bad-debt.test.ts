import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../../src/infrastructure/db/client';
import { PaymentRepository } from '../../src/infrastructure/db/repositories/payment-repository';
import {
  BadDebtCaseResponseSchema,
  IncidentResponseSchema,
  IncidentsListResponseSchema,
} from '../../src/shared/schemas/payments';
import { auditFor, createUserDirect, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import { call, createInvoice, emitOk, expectDbFailure, getInvoice, lineBody } from './billing-helpers';
import { CLIENT_SEED, expectError } from './client-helpers';

describe('SLICE-09 — Incidencias, Pausa Recordatorios (FR-61/RB-02), Observer (RB-20) e Incobrables (FR-62/RB-07)', () => {
  let superadminCookie = '';
  let adminCookie = '';
  let lectorCookie = '';
  let lector2Cookie = '';

  beforeAll(async () => {
    await ensureSeed();
    superadminCookie = await loginOk('superadmin@turbineh.com');
    adminCookie = await loginOk('admin@turbineh.com');
    lectorCookie = await loginOk('lector@turbineh.com');
    lector2Cookie = await loginOk('lector2@turbineh.com');
  });

  async function emitOpenInvoice(cookie: string, clienteId: string, precioUnitarioCents: number) {
    const draft = await createInvoice(cookie, {
      clienteId,
      divisa: 'EUR',
      fechaEmisionPrevista: '2026-12-10',
      lineas: [lineBody({ precioUnitarioCents, impuestoBps: 0, descripcion: 'Servicio incidencias/incobrable' })],
    });
    const emitted = await emitOk(cookie, draft.id, draft.version, { fechaEmision: '2026-12-10' });
    return emitted.invoice;
  }

  it('incidencias: LECTOR crea/edita en su cartera, bloqueado en ajena y bloqueado al pausar recordatorios (RB-02)', async () => {
    const inv = await emitOpenInvoice(adminCookie, CLIENT_SEED.NORTE_SOLAR, 25_000);

    // LECTOR crea incidencia sin pausa sobre cliente de su cartera → 201
    const createRes = await call('/incidents', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        clienteId: CLIENT_SEED.NORTE_SOLAR,
        facturaId: inv.id,
        titulo: 'Revisión de orden de compra',
        descripcion: 'El cliente requiere incluir código interno de pedido en el seguimiento.',
        motivo: 'Discrepancia administrativa reportada por cliente',
        prioridad: 'MEDIA',
        fechaRevision: '2026-12-20',
        pausarRecordatorios: false,
      },
    });
    expect(createRes.status).toBe(201);
    const created = IncidentResponseSchema.parse(await createRes.json()).incident;

    // LECTOR actualiza su incidencia → 200
    const patchRes = await call(`/incidents/${created.id}`, {
      method: 'PATCH',
      cookie: lectorCookie,
      body: { version: created.version, estado: 'EN_REVISION', prioridad: 'ALTA' },
    });
    expect(patchRes.status).toBe(200);
    const updated = IncidentResponseSchema.parse(await patchRes.json()).incident;
    expect(updated.estado).toBe('EN_REVISION');
    expect(updated.prioridad).toBe('ALTA');

    // LECTOR bloqueado en cliente ajeno (Helvetia pertenece a lector2) → 403
    const foreignRes = await call('/incidents', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        clienteId: CLIENT_SEED.HELVETIA,
        titulo: 'Intento ajeno',
        descripcion: 'No debería poder crear incidencia fuera de cartera.',
        motivo: 'Motivo de prueba fuera de cartera',
      },
    });
    expect(foreignRes.status).toBe(403);

    // RB-02: LECTOR bloqueado al intentar pausar recordatorios al crear o mediante endpoint dedicado → 403
    const lectorPauseCreate = await call('/incidents', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        clienteId: CLIENT_SEED.NORTE_SOLAR,
        facturaId: inv.id,
        titulo: 'Intento pausa lector',
        descripcion: 'Un lector no puede pausar recordatorios.',
        motivo: 'Intento pausa RB-02',
        pausarRecordatorios: true,
      },
    });
    expect(lectorPauseCreate.status).toBe(403);

    const lectorPauseToggle = await call(`/incidents/${updated.id}/reminders-pause`, {
      method: 'POST',
      cookie: lectorCookie,
      body: { version: updated.version, pausar: true, motivo: 'Intento pausa por lector' },
    });
    expect(lectorPauseToggle.status).toBe(403);

    // ADMIN pausa recordatorios desde la incidencia → actualiza facturas_control_comunicacion sin alterar saldo
    const adminPause = await call(`/incidents/${updated.id}/reminders-pause`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        version: updated.version,
        pausar: true,
        motivo: 'Disputa comercial verificada pendiente de respuesta',
        fechaRevision: '2026-12-28',
      },
    });
    expect(adminPause.status).toBe(200);
    const pausedInc = IncidentResponseSchema.parse(await adminPause.json()).incident;
    expect(pausedInc.recordatoriosPausados).toBe(true);

    const ctrlRow = await env.DB.prepare(
      'SELECT recordatorios_pausados, motivo_pausa, fecha_revision FROM facturas_control_comunicacion WHERE factura_id = ?',
    )
      .bind(inv.id)
      .first<{ recordatorios_pausados: number; motivo_pausa: string; fecha_revision: string | null }>();
    expect(ctrlRow).toEqual({
      recordatorios_pausados: 1,
      motivo_pausa: 'INCIDENCIA',
      fecha_revision: '2026-12-28',
    });
    expect((await getInvoice(adminCookie, inv.id)).saldoPendienteCents).toBe(25_000);

    // Atomicidad (CLAUDE.md §3): con versión obsoleta de la incidencia, el control de comunicación no se modifica.
    const repo = new PaymentRepository(createDb(env.DB));
    const staleNow = '2026-12-11T12:00:00.000Z';
    const staleResult = await repo.updateIncident(
      pausedInc.id,
      updated.version, // versión anterior a la pausa → obsoleta
      { recordatoriosPausados: false },
      staleNow,
      {
        facturaId: inv.id,
        recordatoriosPausados: false,
        motivoPausa: 'INCIDENCIA',
        detallePausa: 'Reanudación con versión obsoleta',
        pausadoEn: null,
        pausadoPorUsuarioId: null,
        fechaRevision: null,
        reanudadoEn: staleNow,
        reanudadoPorUsuarioId: SEED_IDS.ADMIN,
        updatedAt: staleNow,
      },
    );
    expect(staleResult).toBeNull();
    const ctrlAfterStale = await env.DB.prepare(
      'SELECT recordatorios_pausados, motivo_pausa, fecha_revision FROM facturas_control_comunicacion WHERE factura_id = ?',
    )
      .bind(inv.id)
      .first<{ recordatorios_pausados: number; motivo_pausa: string; fecha_revision: string | null }>();
    expect(ctrlAfterStale).toEqual(ctrlRow);

    // ADMIN resuelve incidencia reanudando recordatorios
    const resolveRes = await call(`/incidents/${pausedInc.id}/resolve`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        version: pausedInc.version,
        resolucion: 'Código de pedido confirmado con el cliente.',
        reanudarRecordatorios: true,
      },
    });
    expect(resolveRes.status).toBe(200);
    const resolvedInc = IncidentResponseSchema.parse(await resolveRes.json()).incident;
    expect(resolvedInc.estado).toBe('RESUELTA');
    expect(resolvedInc.recordatoriosPausados).toBe(false);

    const ctrlAfter = await env.DB.prepare(
      'SELECT recordatorios_pausados FROM facturas_control_comunicacion WHERE factura_id = ?',
    )
      .bind(inv.id)
      .first<{ recordatorios_pausados: number }>();
    expect(ctrlAfter?.recordatorios_pausados).toBe(0);
  });

  it('transiciones de incidencia: PATCH nunca cierra sin resolución; /resolve admite cierre directo y la reapertura es controlada', async () => {
    const createRes = await call('/incidents', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        clienteId: CLIENT_SEED.NORTE_SOLAR,
        titulo: 'Consulta de condiciones de pago',
        descripcion: 'El cliente pregunta por el plazo de pago aplicable al contrato vigente.',
        motivo: 'Consulta administrativa del cliente',
      },
    });
    expect(createRes.status).toBe(201);
    const created = IncidentResponseSchema.parse(await createRes.json()).incident;
    expect(created.estado).toBe('ABIERTA');

    // PATCH ABIERTA → CERRADA: 422 (cerraría sin resolución)
    const patchClose = await call(`/incidents/${created.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { version: created.version, estado: 'CERRADA' },
    });
    const patchCloseErr = await expectError(patchClose, 422);
    expect(patchCloseErr.details).toMatchObject({ rule: 'INVALID_INCIDENT_TRANSITION', from: 'ABIERTA', to: 'CERRADA' });

    // /resolve con cerrarDirectamente desde ABIERTA → CERRADA con resolución registrada
    const closeRes = await call(`/incidents/${created.id}/resolve`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: created.version, resolucion: 'Plazo de 30 días confirmado por correo.', cerrarDirectamente: true },
    });
    expect(closeRes.status).toBe(200);
    const closed = IncidentResponseSchema.parse(await closeRes.json()).incident;
    expect(closed).toMatchObject({ estado: 'CERRADA', resolucion: 'Plazo de 30 días confirmado por correo.' });

    // Resolver una incidencia ya CERRADA → 422
    const resolveClosed = await call(`/incidents/${closed.id}/resolve`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: closed.version, resolucion: 'Segundo intento de resolución' },
    });
    await expectError(resolveClosed, 422);

    // Reapertura controlada CERRADA → EN_REVISION, nueva resolución y cierre por PATCH desde RESUELTA
    const reopenRes = await call(`/incidents/${closed.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { version: closed.version, estado: 'EN_REVISION' },
    });
    expect(reopenRes.status).toBe(200);
    const reopened = IncidentResponseSchema.parse(await reopenRes.json()).incident;
    expect(reopened.estado).toBe('EN_REVISION');

    const resolveRes = await call(`/incidents/${reopened.id}/resolve`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: reopened.version, resolucion: 'El cliente aporta nueva documentación y se valida.' },
    });
    expect(resolveRes.status).toBe(200);
    const resolved = IncidentResponseSchema.parse(await resolveRes.json()).incident;
    expect(resolved.estado).toBe('RESUELTA');

    const finalClose = await call(`/incidents/${resolved.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { version: resolved.version, estado: 'CERRADA' },
    });
    expect(finalClose.status).toBe(200);
    expect(IncidentResponseSchema.parse(await finalClose.json()).incident.estado).toBe('CERRADA');
  });

  it('IncidenciaAutomaticaObserver (RB-20): rebote de correo (*@bounce.test) en SLICE-07 crea IncidenciaFacturacion automática', async () => {
    // Norte Solar tiene el contacto seed 'facturacion.rebote@bounce.test' (30000000-0000-4000-8000-000000000006).
    const inv = await emitOpenInvoice(adminCookie, CLIENT_SEED.NORTE_SOLAR, 18_000);

    const sendRes = await call(`/invoices/${inv.id}/send`, {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': `bounce-obs-${inv.id.slice(0, 8)}` },
      body: {
        fechaProgramada: '2026-12-11',
        bypassCalendarioLaboral: true,
      },
    });
    expect(sendRes.status).toBe(201);

    const listRes = await call(`/incidents?facturaId=${inv.id}&origen=REBOTE_EMAIL`, { cookie: adminCookie });
    expect(listRes.status).toBe(200);
    const incidents = IncidentsListResponseSchema.parse(await listRes.json());
    expect(incidents.items).toHaveLength(1);
    expect(incidents.items[0]!.origen).toBe('REBOTE_EMAIL');
    expect(incidents.items[0]!.prioridad).toBe('ALTA');
    expect(incidents.items[0]!.recordatoriosPausados).toBe(true);
  });

  it('expedientes de deuda incobrable (FR-62, RB-07, RB-22, Q-07): solicitud, duplicado 409, anti-autoaprobación 403, aprobación → INCOBRABLE y rechazo', async () => {
    // 1. LECTOR solicita sobre factura propia (> umbral 500 € = 50.000 cents) y recibe 409 al duplicar
    const inv1 = await emitOpenInvoice(adminCookie, CLIENT_SEED.NORTE_SOLAR, 80_000);

    const req1 = await call('/bad-debt-cases', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        facturaId: inv1.id,
        justificacion: 'Empresa en concurso de acreedores tras 120 días de impago acreditado.',
        documentacion: 'Auto concursal 2026/901',
      },
    });
    expect(req1.status).toBe(201);
    const case1 = BadDebtCaseResponseSchema.parse(await req1.json()).badDebtCase;
    expect(case1.estado).toBe('PENDIENTE');

    const dupReq = await call('/bad-debt-cases', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        facturaId: inv1.id,
        justificacion: 'Segunda solicitud simultánea sobre la misma factura.',
      },
    });
    expect(dupReq.status).toBe(409);

    // LECTOR no puede aprobar ni acceder al expediente de otra cartera
    expect(
      (
        await call(`/bad-debt-cases/${case1.id}/approve`, {
          method: 'POST',
          cookie: lectorCookie,
          body: { version: case1.version, confirmacionIrreversible: true },
        })
      ).status,
    ).toBe(403);
    expect((await call(`/bad-debt-cases/${case1.id}`, { cookie: lector2Cookie })).status).toBe(403);

    // Rechazo con motivo deja la factura intacta (EMITIDA)
    const rejectRes = await call(`/bad-debt-cases/${case1.id}/reject`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: case1.version, comentariosResolucion: 'Falta adjuntar último burofax de reclamación.' },
    });
    expect(rejectRes.status).toBe(200);
    const rejected = BadDebtCaseResponseSchema.parse(await rejectRes.json()).badDebtCase;
    expect(rejected.estado).toBe('RECHAZADO');
    expect((await getInvoice(adminCookie, inv1.id)).estado).toBe('EMITIDA');

    // 2. RB-07: ADMIN solicita expediente por encima del umbral (800 € > 500 €) → autoaprobación bloqueada (403 + AUTHZ_DENIED)
    const adminReq = await call('/bad-debt-cases', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        facturaId: inv1.id,
        justificacion: 'Expediente completo con burofax y resolución concursal verificada.',
      },
    });
    expect(adminReq.status).toBe(201);
    const case2 = BadDebtCaseResponseSchema.parse(await adminReq.json()).badDebtCase;

    const selfApprove = await call(`/bad-debt-cases/${case2.id}/approve`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: case2.version, confirmacionIrreversible: true, comentariosResolucion: 'Intento autoaprobación' },
    });
    expect(selfApprove.status).toBe(403);
    const rb07Audits = await auditFor('AUTHZ_DENIED', case2.id);
    expect(rb07Audits.length).toBeGreaterThanOrEqual(1);

    // Otro Administrador / Superadministrador sí puede aprobarlo → factura pasa a INCOBRABLE preservando saldo > 0
    const otherAdmin = await createUserDirect('ADMINISTRADOR');
    const otherAdminCookie = await loginOk(otherAdmin.email, otherAdmin.password);
    const approveRes = await call(`/bad-debt-cases/${case2.id}/approve`, {
      method: 'POST',
      cookie: otherAdminCookie,
      headers: { 'Idempotency-Key': `bd-approve-${case2.id.slice(0, 8)}` },
      body: {
        version: case2.version,
        confirmacionIrreversible: true,
        comentariosResolucion: 'Aprobado tras revisión independiente de administración.',
      },
    });
    expect(approveRes.status).toBe(200);
    const approved = BadDebtCaseResponseSchema.parse(await approveRes.json()).badDebtCase;
    expect(approved.estado).toBe('APROBADO');
    expect(approved.fechaDeclaracion).not.toBeNull();

    const badDebtInvoice = await getInvoice(superadminCookie, inv1.id);
    expect(badDebtInvoice.estado).toBe('INCOBRABLE');
    // RB-22 / Q-07: INCOBRABLE jamás pone saldo a 0 ni equivale a PAGADA
    expect(badDebtInvoice.saldoPendienteCents).toBe(80_000);

    expect((await auditFor('BAD_DEBT_APPROVED', case2.id)).length).toBeGreaterThanOrEqual(1);
    expect((await auditFor('INVOICE_MARKED_UNCOLLECTIBLE', inv1.id)).length).toBeGreaterThanOrEqual(1);

    // Trigger SQL anti-borrado físico en expedientes_incobrables
    const delErr = await expectDbFailure('DELETE FROM expedientes_incobrables WHERE id = ?', case2.id);
    expect(delErr).toContain('FR-62');
  });
});
