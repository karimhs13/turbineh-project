import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  AlertEvaluationResponse,
  AlertPreviewResponse,
  AlertRuleDto,
  ApprovalDeputyDto,
  ApprovalDto,
  ApprovalsListResponse,
  CommentDto,
  CommentsListResponse,
  DailyWorkbenchResponse,
  NotificationDto,
  NotificationsListResponse,
} from '../../src/shared/schemas/operations';
import { auditFor, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import { call, createInvoice, emitOk, expectDbFailure, invoiceActionOk, lineBody } from './billing-helpers';
import { CLIENT_SEED } from './client-helpers';

const SEED_FAC_1 = '66000000-0000-4000-8000-000000000001';
const SEED_APPROVAL_INVOICE = 'a1000000-0000-4000-8000-000000000001';
const SEED_APPROVAL_PROPOSAL = 'a1000000-0000-4000-8000-000000000002';
const SEED_APPROVAL_CREDIT_NOTE = 'a1000000-0000-4000-8000-000000000003';
const SEED_NOTIF_ADMIN_AMBIGUOUS = 'a2000000-0000-4000-8000-000000000001';
const SEED_NOTIF_LECTOR_INFO = 'a2000000-0000-4000-8000-000000000002';

describe('SLICE-10 — Mesa de Trabajo Diaria, Aprobaciones (Command), Alertas (Strategy), Notificaciones (Observer) y Comentarios', () => {
  let superadminCookie = '';
  let adminCookie = '';
  let lectorCookie = '';

  beforeAll(async () => {
    await ensureSeed();
    superadminCookie = await loginOk('superadmin@turbineh.com');
    adminCookie = await loginOk('admin@turbineh.com');
    lectorCookie = await loginOk('lector@turbineh.com');
  });

  /* ------------------------------------------------------------------------------------------------
   * 1. Mesa de Trabajo Diaria (GET /api/v1/workbench/daily)
   * ---------------------------------------------------------------------------------------------- */

  it('Trabajo Diario: LECTOR recibe solo su cartera y nunca BANDEJA_ADMINISTRACION; ADMIN recibe vista global con cobro ambiguo y 3 aprobaciones seed', async () => {
    const lectorRes = await call('/workbench/daily?fecha=2026-12-11', { cookie: lectorCookie });
    expect(lectorRes.status).toBe(200);
    const lectorWb = (await lectorRes.json()) as DailyWorkbenchResponse;
    expect(lectorWb.esVistaGlobal).toBe(false);
    const LECTOR_CARTERA: readonly string[] = [CLIENT_SEED.NORTE_SOLAR, CLIENT_SEED.ALBA];
    // Las comprobaciones de cartera no son vacías: el Lector tiene aprobaciones y notificaciones propias seed.
    expect(lectorWb.aprobacionesPendientes.length).toBeGreaterThanOrEqual(3);
    expect(lectorWb.aprobacionesPendientes.every((a) => LECTOR_CARTERA.includes(a.clienteId))).toBe(true);
    expect(lectorWb.alertasPendientes.length).toBeGreaterThanOrEqual(1);
    expect(lectorWb.alertasPendientes.some((n) => n.id === SEED_NOTIF_LECTOR_INFO)).toBe(true);
    expect(lectorWb.impagos.every((f) => LECTOR_CARTERA.includes(f.clienteId))).toBe(true);
    expect(lectorWb.fallosEntrega.every((f) => LECTOR_CARTERA.includes(f.clienteId))).toBe(true);
    expect(lectorWb.vencimientosProximos.every((f) => LECTOR_CARTERA.includes(f.clienteId))).toBe(true);
    // Lector no ve Helvetia ni la bandeja de administración (Q-09)
    expect(lectorWb.alertasPendientes.every((n) => n.destinatarioTipo !== 'BANDEJA_ADMINISTRACION')).toBe(true);
    expect(lectorWb.vencimientosProximos.every((f) => f.clienteId !== CLIENT_SEED.HELVETIA)).toBe(true);
    expect(lectorWb.conciliacionesPendientes.every((p) => p.enrutamientoAlerta !== 'BANDEJA_ADMINISTRACION')).toBe(true);

    const adminRes = await call('/workbench/daily?fecha=2026-12-11', { cookie: adminCookie });
    expect(adminRes.status).toBe(200);
    const adminWb = (await adminRes.json()) as DailyWorkbenchResponse;
    expect(adminWb.esVistaGlobal).toBe(true);
    expect(adminWb.resumen.aprobacionesPendientes).toBeGreaterThanOrEqual(3);
    expect(
      adminWb.alertasPendientes.some((n) => n.id === SEED_NOTIF_ADMIN_AMBIGUOUS && n.destinatarioTipo === 'BANDEJA_ADMINISTRACION'),
    ).toBe(true);
    expect(
      adminWb.conciliacionesPendientes.some((p) => p.id === '95000000-0000-4000-8000-000000000001'),
    ).toBe(true);
  });

  /* ------------------------------------------------------------------------------------------------
   * 2. Bandeja de Aprobaciones + Command + RB-07 + Suplentes + Concurrencia + Idempotencia
   * ---------------------------------------------------------------------------------------------- */

  it('Aprobaciones: LECTOR consulta las suyas pero recibe 403 al aprobar o reasignar; RB-07 bloquea autoaprobación > umbral; SUPERADMIN sí aprueba', async () => {
    const lectorListRes = await call('/approvals', { cookie: lectorCookie });
    expect(lectorListRes.status).toBe(200);
    const lectorList = (await lectorListRes.json()) as ApprovalsListResponse;
    expect(lectorList.items.some((a) => a.id === SEED_APPROVAL_INVOICE)).toBe(true);

    // LECTOR no puede aprobar ni reasignar → 403
    const lectorApprove = await call(`/approvals/${SEED_APPROVAL_INVOICE}/approve`, {
      method: 'POST',
      cookie: lectorCookie,
      body: { version: 1, confirmarIrreversible: true },
    });
    expect(lectorApprove.status).toBe(403);

    const lectorReassign = await call(`/approvals/${SEED_APPROVAL_INVOICE}/reassign`, {
      method: 'POST',
      cookie: lectorCookie,
      body: { version: 1, nuevoAprobadorUsuarioId: SEED_IDS.SUPERADMIN, motivo: 'Intento no autorizado' },
    });
    expect(lectorReassign.status).toBe(403);

    // ADMIN crea solicitud manual por 60.000 céntimos (> umbral 50.000 céntimos)
    const createRes = await call('/approvals', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        tipoOperacion: 'REGULARIZACION_MANUAL',
        entidadTipo: 'CLIENTE',
        entidadId: CLIENT_SEED.NORTE_SOLAR,
        clienteId: CLIENT_SEED.NORTE_SOLAR,
        titulo: 'Regularización manual superior al umbral RB-07',
        motivo: 'Compensación excepcional pactada por incidencia operativa',
        importeCents: 60_000,
        divisa: 'EUR',
      },
    });
    expect(createRes.status).toBe(201);
    const created = ((await createRes.json()) as { approval: ApprovalDto }).approval;
    expect(created.blockedBySelfApproval).toBe(true);

    // Autoaprobación por ADMIN → 403 (RB-07)
    const selfApprove = await call(`/approvals/${created.id}/approve`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: created.version, confirmarIrreversible: true },
    });
    expect(selfApprove.status).toBe(403);

    // Concurrencia optimista: versión obsoleta → 409
    const staleVersion = await call(`/approvals/${created.id}/approve`, {
      method: 'POST',
      cookie: superadminCookie,
      body: { version: created.version + 5, confirmarIrreversible: true },
    });
    expect(staleVersion.status).toBe(409);

    // Idempotencia + aprobación válida por SUPERADMIN → 200
    const idemKey = `idem-approve-${crypto.randomUUID()}`;
    const superApprove = await call(`/approvals/${created.id}/approve`, {
      method: 'POST',
      cookie: superadminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: { version: created.version, comentariosResolucion: 'Aprobado tras revisión financiera' },
    });
    expect(superApprove.status).toBe(200);
    const approvedBody = (await superApprove.json()) as { commandId: string; reversible: boolean; approval: ApprovalDto };
    expect(approvedBody.approval.estado).toBe('APROBADA');
    expect(approvedBody.reversible).toBe(false);

    // Repetir con misma Idempotency-Key y mismo payload → replay idempotente
    const replayed = await call(`/approvals/${created.id}/approve`, {
      method: 'POST',
      cookie: superadminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: { version: created.version, comentariosResolucion: 'Aprobado tras revisión financiera' },
    });
    expect(replayed.status).toBe(200);
    expect(replayed.headers.get('Idempotency-Replayed')).toBe('true');

    // Reutilizar misma Idempotency-Key con payload distinto → 409 Conflict
    const conflictKey = await call(`/approvals/${created.id}/approve`, {
      method: 'POST',
      cookie: superadminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: { version: created.version, comentariosResolucion: 'Otro comentario diferente' },
    });
    expect(conflictKey.status).toBe(409);

    // Intentar undo() sobre AprobarSolicitudCommand (irreversible) → 409 Conflict
    const undoIrreversible = await call(`/commands/${approvedBody.commandId}/undo`, {
      method: 'POST',
      cookie: superadminCookie,
      body: { motivo: 'Intentar deshacer acción irreversible' },
    });
    expect(undoIrreversible.status).toBe(409);

    // Auditoría registrada
    const audits = await auditFor('APPROVAL_APPROVED', created.id);
    expect(audits.length).toBeGreaterThanOrEqual(1);
  });

  it('ReasignarAprobacionCommand + undo() (NFR-23, FR-42) y gestión de Suplentes temporales (FR-34)', async () => {
    const beforeGet = await call(`/approvals/${SEED_APPROVAL_PROPOSAL}`, { cookie: adminCookie });
    expect(beforeGet.status).toBe(200);
    const original = ((await beforeGet.json()) as { approval: ApprovalDto }).approval;
    expect(original.aprobadorAsignado?.id).toBe(SEED_IDS.ADMIN);

    // Reasignar a SUPERADMIN → 200 + commandId reversible
    const reassignRes = await call(`/approvals/${SEED_APPROVAL_PROPOSAL}/reassign`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        version: original.version,
        nuevoAprobadorUsuarioId: SEED_IDS.SUPERADMIN,
        motivo: 'Ausencia temporal del aprobador titular',
      },
    });
    expect(reassignRes.status).toBe(200);
    const reassigned = (await reassignRes.json()) as { commandId: string; reversible: boolean; approval: ApprovalDto };
    expect(reassigned.reversible).toBe(true);
    expect(reassigned.approval.aprobadorAsignado?.id).toBe(SEED_IDS.SUPERADMIN);
    expect(reassigned.approval.aprobadorOriginal?.id).toBe(SEED_IDS.ADMIN);

    // Auditoría NFR-23 registrada
    const reassignAudits = await auditFor('APPROVAL_REASSIGNED', SEED_APPROVAL_PROPOSAL);
    expect(reassignAudits.length).toBeGreaterThanOrEqual(1);

    // Ejecutar undo() → restaura al aprobador original (ADMIN) y audita COMMAND_UNDONE
    const undoRes = await call(`/commands/${reassigned.commandId}/undo`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Reasignación por error operativo' },
    });
    expect(undoRes.status).toBe(200);

    const afterUndo = ((await (await call(`/approvals/${SEED_APPROVAL_PROPOSAL}`, { cookie: adminCookie })).json()) as {
      approval: ApprovalDto;
    }).approval;
    expect(afterUndo.aprobadorAsignado?.id).toBe(SEED_IDS.ADMIN);

    // Reintentar undo() sobre el mismo comando ya deshecho → 409 Conflict
    const secondUndo = await call(`/commands/${reassigned.commandId}/undo`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Segundo intento de deshacer' },
    });
    expect(secondUndo.status).toBe(409);

    // Suplentes (FR-34): SUPERADMIN NO está asignado a SEED_APPROVAL_CREDIT_NOTE (asignada a ADMIN)
    const cnDetailBefore = ((await (await call(`/approvals/${SEED_APPROVAL_CREDIT_NOTE}`, { cookie: superadminCookie })).json()) as {
      approval: ApprovalDto;
    }).approval;
    expect(cnDetailBefore.canResolve).toBe(false);

    const blockedWithoutDeputy = await call(`/approvals/${SEED_APPROVAL_CREDIT_NOTE}/approve`, {
      method: 'POST',
      cookie: superadminCookie,
      body: { version: cnDetailBefore.version, confirmarIrreversible: true },
    });
    expect(blockedWithoutDeputy.status).toBe(403);

    // Designar a SUPERADMIN como suplente vigente de ADMIN
    const today = new Date().toISOString().slice(0, 10);
    const deputyCreate = await call('/approvals/deputies', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        titularUsuarioId: SEED_IDS.ADMIN,
        suplenteUsuarioId: SEED_IDS.SUPERADMIN,
        fechaInicio: today,
        fechaFin: '2027-12-31',
        motivo: 'Cobertura temporal de vacaciones de administración',
      },
    });
    expect(deputyCreate.status).toBe(201);
    const deputy = ((await deputyCreate.json()) as { deputy: ApprovalDeputyDto }).deputy;
    expect(deputy.vigenteHoy).toBe(true);

    // Ahora SUPERADMIN sí está habilitado vía suplencia y puede aprobar la rectificativa
    const cnDetailWithDeputy = ((await (await call(`/approvals/${SEED_APPROVAL_CREDIT_NOTE}`, { cookie: superadminCookie })).json()) as {
      approval: ApprovalDto;
    }).approval;
    expect(cnDetailWithDeputy.canResolve).toBe(true);
    expect(cnDetailWithDeputy.resolvedViaDeputy).toBe(true);

    // Sin confirmarIrreversible en acción irreversible → 422
    const unconfirmed = await call(`/approvals/${SEED_APPROVAL_CREDIT_NOTE}/approve`, {
      method: 'POST',
      cookie: superadminCookie,
      body: { version: cnDetailWithDeputy.version, confirmarIrreversible: false },
    });
    expect(unconfirmed.status).toBe(422);

    // Con confirmarIrreversible: true → 200
    const approvedViaDeputy = await call(`/approvals/${SEED_APPROVAL_CREDIT_NOTE}/approve`, {
      method: 'POST',
      cookie: superadminCookie,
      body: {
        version: cnDetailWithDeputy.version,
        confirmarIrreversible: true,
        comentariosResolucion: 'Aprobada por suplente autorizado',
      },
    });
    expect(approvedViaDeputy.status).toBe(200);

    // Revocar suplente → bloquea a SUPERADMIN sobre otra solicitud asignada a ADMIN (SEED_APPROVAL_INVOICE)
    const revokeRes = await call(`/approvals/deputies/${deputy.id}/revoke`, {
      method: 'POST',
      cookie: adminCookie,
      body: {},
    });
    expect(revokeRes.status).toBe(200);

    const invApproval = ((await (await call(`/approvals/${SEED_APPROVAL_INVOICE}`, { cookie: superadminCookie })).json()) as {
      approval: ApprovalDto;
    }).approval;
    expect(invApproval.canResolve).toBe(false);
    const blockedAfterRevoke = await call(`/approvals/${SEED_APPROVAL_INVOICE}/approve`, {
      method: 'POST',
      cookie: superadminCookie,
      body: { version: invApproval.version, confirmarIrreversible: true },
    });
    expect(blockedAfterRevoke.status).toBe(403);
  });

  /* ------------------------------------------------------------------------------------------------
   * 3. PausarRecordatoriosCommand reversible con undo() (RB-02, FR-42)
   * ---------------------------------------------------------------------------------------------- */

  it('PausarRecordatoriosCommand: ADMIN pausa recordatorios, undo() los restaura; LECTOR recibe 403', async () => {
    const lectorForbidden = await call('/commands/pause-reminders', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        facturaId: SEED_FAC_1,
        motivoPausa: 'INCIDENCIA',
        detalle: 'Intento no autorizado de pausa por lector',
      },
    });
    expect(lectorForbidden.status).toBe(403);

    const pauseRes = await call('/commands/pause-reminders', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        facturaId: SEED_FAC_1,
        motivoPausa: 'DISPUTA',
        detalle: 'Pausa temporal por revisión comercial con cliente',
      },
    });
    expect(pauseRes.status).toBe(200);
    const paused = (await pauseRes.json()) as {
      commandId: string;
      reversible: boolean;
      data: { recordatoriosPausados: boolean };
    };
    expect(paused.reversible).toBe(true);
    expect(paused.data.recordatoriosPausados).toBe(true);

    const rowAfterPause = await env.DB.prepare(
      'SELECT recordatorios_pausados FROM facturas_control_comunicacion WHERE factura_id = ?',
    )
      .bind(SEED_FAC_1)
      .first<{ recordatorios_pausados: number }>();
    expect(rowAfterPause?.recordatorios_pausados).toBe(1);

    const undoRes = await call(`/commands/${paused.commandId}/undo`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Cliente confirmó pago, reanudar recordatorios' },
    });
    expect(undoRes.status).toBe(200);

    const rowAfterUndo = await env.DB.prepare(
      'SELECT recordatorios_pausados FROM facturas_control_comunicacion WHERE factura_id = ?',
    )
      .bind(SEED_FAC_1)
      .first<{ recordatorios_pausados: number }>();
    expect(rowAfterUndo?.recordatorios_pausados).toBe(0);
  });

  /* ------------------------------------------------------------------------------------------------
   * 4. Reglas de Alerta Corporativa (Strategy + Preview FR-79 + Evaluación deduplicada)
   * ---------------------------------------------------------------------------------------------- */

  it('Reglas de Alerta: LECTOR 403; ADMIN crea regla DESVIACION_PORCENTUAL, previsualiza sin persistir y evalúa sin duplicados', async () => {
    const lectorRes = await call('/alerts/rules', { cookie: lectorCookie });
    expect(lectorRes.status).toBe(403);

    // Emitir 2 facturas base de 1000 EUR y 1 factura desviada de 2000 EUR para Alba Logística
    for (const amount of [100_000, 100_000, 200_000]) {
      const draft = await createInvoice(adminCookie, {
        clienteId: CLIENT_SEED.ALBA,
        divisa: 'EUR',
        fechaEmisionPrevista: '2026-12-10',
        lineas: [lineBody({ precioUnitarioCents: amount, impuestoBps: 0, descripcion: 'Servicio prueba desviación' })],
      });
      await emitOk(adminCookie, draft.id, draft.version, { fechaEmision: '2026-12-10' });
    }

    const createRuleRes = await call('/alerts/rules', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        codigo: 'ALERT_TEST_DEV_25',
        nombre: 'Desviación prueba 25 %',
        descripcion: 'Regla de prueba para desviación porcentual determinista.',
        tipoCondicion: 'DESVIACION_PORCENTUAL',
        umbralValor: 2500,
        parametros: { ventanaMeses: 6, minFacturasHistoricas: 2 },
        prioridad: 'ALTA',
        canalDefecto: 'TIEMPO_REAL',
        destinatarioTipo: 'BANDEJA_ADMINISTRACION',
        activa: true,
      },
    });
    expect(createRuleRes.status).toBe(201);
    const rule = ((await createRuleRes.json()) as { rule: AlertRuleDto }).rule;

    const notifCountBefore = await env.DB.prepare('SELECT COUNT(*) AS n FROM notificaciones_internas').first<{ n: number }>();

    // Preview (FR-79): devuelve coincidencias SIN insertar filas en notificaciones_internas
    const previewRes = await call('/alerts/rules/preview', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        reglaId: rule.id,
        nombre: rule.nombre,
        tipoCondicion: 'DESVIACION_PORCENTUAL',
        umbralValor: 2500,
        parametros: { ventanaMeses: 6, minFacturasHistoricas: 2 },
        prioridad: 'ALTA',
        canalDefecto: 'TIEMPO_REAL',
        destinatarioTipo: 'BANDEJA_ADMINISTRACION',
        fechaNegocio: '2026-12-11',
      },
    });
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as AlertPreviewResponse;
    expect(preview.totalCoincidencias).toBeGreaterThanOrEqual(1);

    const notifCountAfterPreview = await env.DB.prepare('SELECT COUNT(*) AS n FROM notificaciones_internas').first<{ n: number }>();
    expect(notifCountAfterPreview?.n).toBe(notifCountBefore?.n);

    // Primera evaluación real: crea notificaciones
    const eval1Res = await call('/alerts/evaluate', {
      method: 'POST',
      cookie: adminCookie,
      body: { fechaNegocio: '2026-12-11' },
    });
    expect(eval1Res.status).toBe(200);
    const eval1 = (await eval1Res.json()) as AlertEvaluationResponse;
    expect(eval1.notificacionesCreadas).toBeGreaterThanOrEqual(1);

    // Segunda evaluación idéntica: 0 duplicados creados
    const eval2Res = await call('/alerts/evaluate', {
      method: 'POST',
      cookie: adminCookie,
      body: { fechaNegocio: '2026-12-11' },
    });
    expect(eval2Res.status).toBe(200);
    const eval2 = (await eval2Res.json()) as AlertEvaluationResponse;
    expect(eval2.notificacionesCreadas).toBe(0);
    expect(eval2.duplicadasOmitidas).toBeGreaterThanOrEqual(1);
  });

  /* ------------------------------------------------------------------------------------------------
   * 5. Notificaciones Internas, Observer, Q-09, RB-25 y Preferencias (NFR-40)
   * ---------------------------------------------------------------------------------------------- */

  it('Notificaciones + Observer + Q-09 + RB-25 + Preferencias: cobro ambiguo genera alerta en BANDEJA_ADMINISTRACION, LECTOR 403 y RB-25 exige ATENDIDA/RESUELTA', async () => {
    // Emitir una factura abierta en EUR en otra cartera (Helvetia -> lector2) para que el cobro ambiguo sea multicartera (Q-09 -> BANDEJA_ADMINISTRACION)
    const helvetiaDraft = await createInvoice(adminCookie, {
      clienteId: CLIENT_SEED.HELVETIA,
      divisa: 'EUR',
      fechaEmisionPrevista: '2026-12-10',
      lineas: [lineBody({ precioUnitarioCents: 99_000, impuestoBps: 0, descripcion: 'Factura multicartera Q-09' })],
    });
    await emitOk(adminCookie, helvetiaDraft.id, helvetiaDraft.version, { fechaEmision: '2026-12-10' });

    // Ingestar un cobro ambiguo multicartera sin coincidencia (vía SLICE-09) → NotificacionInternaObserver crea alerta en BANDEJA_ADMINISTRACION
    const ingestRes = await call('/integrations/payments/webhook', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        provider: 'BANK_TRANSFER',
        referenciaBanco: `SEPA-OBS-AMB-${Date.now()}`,
        fechaValor: '2026-12-11',
        importeCentimos: 77_777,
        moneda: 'EUR',
        concepto: 'Ingreso sin referencia identificable para probar observer Q-09',
      },
    });
    expect(ingestRes.status).toBe(201);
    const ingested = (await ingestRes.json()) as { event: { id: string } };

    // LECTOR recibe 403 al solicitar bandeja=ADMINISTRACION (Q-09)
    const lectorAdminInbox = await call('/notifications?bandeja=ADMINISTRACION', { cookie: lectorCookie });
    expect(lectorAdminInbox.status).toBe(403);

    // ADMIN sí ve la notificación generada automáticamente por NotificacionInternaObserver
    const adminInboxRes = await call('/notifications?bandeja=ADMINISTRACION&limit=50', { cookie: adminCookie });
    expect(adminInboxRes.status).toBe(200);
    const adminInbox = (await adminInboxRes.json()) as NotificationsListResponse;
    const autoAlert = adminInbox.items.find(
      (n) => n.entidadTipo === 'EVENTO_COBRO' && n.entidadId === ingested.event.id,
    );
    expect(autoAlert).toBeDefined();
    expect(autoAlert?.tipo).toBe('ALERTA');
    expect(autoAlert?.destinatarioTipo).toBe('BANDEJA_ADMINISTRACION');
    expect(autoAlert?.requiereAccion).toBe(true);

    // RB-25: marcar LEIDA en una ALERTA NO la resuelve (requiereAccion sigue true)
    const readRes = await call(`/notifications/${autoAlert!.id}/state`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { estado: 'LEIDA' },
    });
    expect(readRes.status).toBe(200);
    const readNotif = ((await readRes.json()) as { notification: NotificationDto }).notification;
    expect(readNotif.estado).toBe('LEIDA');
    expect(readNotif.requiereAccion).toBe(true);

    // Marcar ATENDIDA y luego RESUELTA registra atendidaPor y resueltaPor
    const attendRes = await call(`/notifications/${autoAlert!.id}/state`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { estado: 'ATENDIDA', notasResolucion: 'En proceso de identificación con banco' },
    });
    expect(attendRes.status).toBe(200);
    const attended = ((await attendRes.json()) as { notification: NotificationDto }).notification;
    expect(attended.estado).toBe('ATENDIDA');
    expect(attended.requiereAccion).toBe(false);
    expect(attended.atendidaPor?.id).toBe(SEED_IDS.ADMIN);

    const resolveRes = await call(`/notifications/${autoAlert!.id}/state`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { estado: 'RESUELTA', notasResolucion: 'Conciliación finalizada' },
    });
    expect(resolveRes.status).toBe(200);
    const resolved = ((await resolveRes.json()) as { notification: NotificationDto }).notification;
    expect(resolved.estado).toBe('RESUELTA');
    expect(resolved.resueltaPor?.id).toBe(SEED_IDS.ADMIN);

    // Preferencias: guarda RESUMEN_DIARIO y rechaza 422 si se intenta silenciar ALERTA o INCIDENCIA
    const prefsOk = await call('/notifications/preferences', {
      method: 'PUT',
      cookie: lectorCookie,
      body: {
        preferencias: [
          { tipoNotificacion: 'INFORMATIVA', canal: 'RESUMEN_DIARIO', silenciada: false },
          { tipoNotificacion: 'ALERTA', canal: 'RESUMEN_DIARIO', silenciada: false },
        ],
      },
    });
    expect(prefsOk.status).toBe(200);

    const prefsMuteAlert = await call('/notifications/preferences', {
      method: 'PUT',
      cookie: lectorCookie,
      body: {
        preferencias: [{ tipoNotificacion: 'ALERTA', canal: 'TIEMPO_REAL', silenciada: true }],
      },
    });
    expect(prefsMuteAlert.status).toBe(422);

    const prefsMuteIncident = await call('/notifications/preferences', {
      method: 'PUT',
      cookie: lectorCookie,
      body: {
        preferencias: [{ tipoNotificacion: 'INCIDENCIA', canal: 'TIEMPO_REAL', silenciada: true }],
      },
    });
    expect(prefsMuteIncident.status).toBe(422);
  });

  /* ------------------------------------------------------------------------------------------------
   * 6. Comentarios Internos, @menciones (FR-39, FR-84), Concurrencia (409) y Triggers anti-borrado
   * ---------------------------------------------------------------------------------------------- */

  it('Comentarios internos: RESTRINGIDO invisible y prohibido (403) para LECTOR; @mención genera notificación; 409 en concurrencia; triggers anti-DELETE activos', async () => {
    // ADMIN crea comentario RESTRINGIDO en FAC-2026-000001
    const restrictedRes = await call('/comments', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        entidadTipo: 'FACTURA',
        entidadId: SEED_FAC_1,
        tipo: 'RESTRINGIDO',
        contenido: 'Nota confidencial de dirección financiera. @lector@turbineh.com no debe recibir notificación.',
      },
    });
    expect(restrictedRes.status).toBe(201);
    const restrictedComment = ((await restrictedRes.json()) as { comment: CommentDto }).comment;
    expect(restrictedComment.restringido).toBe(true);
    // El lector mencionado dentro de un comentario RESTRINGIDO se filtra automáticamente
    expect(restrictedComment.menciones.some((m) => m.usuarioId === SEED_IDS.LECTOR)).toBe(false);

    // LECTOR intenta crear un comentario RESTRINGIDO → 403
    const lectorRestrictedCreate = await call('/comments', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        entidadTipo: 'FACTURA',
        entidadId: SEED_FAC_1,
        tipo: 'RESTRINGIDO',
        contenido: 'Intento no autorizado de nota restringida',
      },
    });
    expect(lectorRestrictedCreate.status).toBe(403);

    // LECTOR publica comentario OPERATIVO mencionando @admin@turbineh.com
    const operativeRes = await call('/comments', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        entidadTipo: 'FACTURA',
        entidadId: SEED_FAC_1,
        tipo: 'OPERATIVO',
        contenido: 'Seguimiento actualizado con el cliente. @admin@turbineh.com por favor confirmar cierre.',
      },
    });
    expect(operativeRes.status).toBe(201);
    const operativeComment = ((await operativeRes.json()) as { comment: CommentDto }).comment;
    expect(operativeComment.restringido).toBe(false);
    expect(operativeComment.menciones.some((m) => m.usuarioId === SEED_IDS.ADMIN)).toBe(true);

    // La @mención disparó automáticamente una NotificacionInterna para admin@turbineh.com
    const adminNotifsRes = await call('/notifications?bandeja=PROPIA&limit=50', { cookie: adminCookie });
    expect(adminNotifsRes.status).toBe(200);
    const adminNotifs = (await adminNotifsRes.json()) as NotificationsListResponse;
    expect(
      adminNotifs.items.some(
        (n) => n.categoriaEvento === 'COMENTARIO_MENCION' && n.entidadTipo === 'COMENTARIO' && n.entidadId === operativeComment.id,
      ),
    ).toBe(true);

    // LECTOR lista comentarios de FAC-2026-000001: solo recibe OPERATIVO (0 RESTRINGIDO)
    const lectorCommentsRes = await call(`/comments?entidadTipo=FACTURA&entidadId=${SEED_FAC_1}`, {
      cookie: lectorCookie,
    });
    expect(lectorCommentsRes.status).toBe(200);
    const lectorComments = (await lectorCommentsRes.json()) as CommentsListResponse;
    expect(lectorComments.items.length).toBeGreaterThanOrEqual(2);
    expect(lectorComments.items.every((c) => !c.restringido)).toBe(true);
    expect(lectorComments.items.some((c) => c.id === restrictedComment.id)).toBe(false);

    // ADMIN sí ve ambos (OPERATIVO + RESTRINGIDO)
    const adminCommentsRes = await call(`/comments?entidadTipo=FACTURA&entidadId=${SEED_FAC_1}`, {
      cookie: adminCookie,
    });
    expect(adminCommentsRes.status).toBe(200);
    const adminComments = (await adminCommentsRes.json()) as CommentsListResponse;
    expect(adminComments.items.some((c) => c.id === restrictedComment.id && c.restringido)).toBe(true);

    // Editar comentario con versión obsoleta → 409 Conflict
    const staleEdit = await call(`/comments/${operativeComment.id}`, {
      method: 'PATCH',
      cookie: lectorCookie,
      body: { version: operativeComment.version + 3, contenido: 'Texto desactualizado' },
    });
    expect(staleEdit.status).toBe(409);

    // Editar comentario con versión correcta → 200 y editado = true
    const okEdit = await call(`/comments/${operativeComment.id}`, {
      method: 'PATCH',
      cookie: lectorCookie,
      body: { version: operativeComment.version, contenido: 'Seguimiento actualizado y validado con cliente.' },
    });
    expect(okEdit.status).toBe(200);
    const edited = ((await okEdit.json()) as { comment: CommentDto }).comment;
    expect(edited.editado).toBe(true);
    expect(edited.version).toBe(operativeComment.version + 1);

    // Triggers SQL anti-borrado físico en D1 (solicitudes_aprobacion, comandos_ejecutados, comentarios_internos)
    await expectDbFailure('DELETE FROM solicitudes_aprobacion WHERE id = ?', [SEED_APPROVAL_INVOICE]);
    await expectDbFailure('DELETE FROM comentarios_internos WHERE id = ?', [operativeComment.id]);
    const anyCommand = await env.DB.prepare('SELECT id FROM comandos_ejecutados LIMIT 1').first<{ id: string }>();
    expect(anyCommand).not.toBeNull();
    await expectDbFailure('DELETE FROM comandos_ejecutados WHERE id = ?', [anyCommand!.id]);
  });

  /* ------------------------------------------------------------------------------------------------
   * 7. Coherencia de solicitudes manuales (404/422), rechazo y concurrencia en reject/reassign
   * ---------------------------------------------------------------------------------------------- */

  it('POST /approvals valida cliente y entidad: 404 si no existen y 422 si la entidad no pertenece al cliente', async () => {
    const base = {
      tipoOperacion: 'REGULARIZACION_MANUAL',
      titulo: 'Regularización de coherencia',
      motivo: 'Comprobación de coherencia entidad-cliente',
      importeCents: 1_000,
      divisa: 'EUR',
    };

    const unknownClient = await call('/approvals', {
      method: 'POST',
      cookie: adminCookie,
      body: { ...base, entidadTipo: 'CLIENTE', entidadId: crypto.randomUUID(), clienteId: crypto.randomUUID() },
    });
    expect(unknownClient.status).toBe(404);

    const clientMismatch = await call('/approvals', {
      method: 'POST',
      cookie: adminCookie,
      body: { ...base, entidadTipo: 'CLIENTE', entidadId: CLIENT_SEED.ALBA, clienteId: CLIENT_SEED.NORTE_SOLAR },
    });
    expect(clientMismatch.status).toBe(422);

    const unknownInvoice = await call('/approvals', {
      method: 'POST',
      cookie: adminCookie,
      body: { ...base, entidadTipo: 'FACTURA', entidadId: crypto.randomUUID(), clienteId: CLIENT_SEED.NORTE_SOLAR },
    });
    expect(unknownInvoice.status).toBe(404);

    // LECTOR no puede colgar de un cliente de su cartera una factura de otro cliente.
    const invoiceOfOtherClient = await call('/approvals', {
      method: 'POST',
      cookie: lectorCookie,
      body: { ...base, entidadTipo: 'FACTURA', entidadId: SEED_FAC_1, clienteId: CLIENT_SEED.ALBA },
    });
    expect(invoiceOfOtherClient.status).toBe(422);

    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM solicitudes_aprobacion WHERE titulo = 'Regularización de coherencia'",
    ).first<{ n: number }>();
    expect(count?.n).toBe(0);
  });

  it('RechazarSolicitudCommand: 409 con versión obsoleta en reject y reassign, 400 sin motivo y rechazo válido notifica al solicitante', async () => {
    const createRes = await call('/approvals', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        tipoOperacion: 'REGULARIZACION_MANUAL',
        entidadTipo: 'CLIENTE',
        entidadId: CLIENT_SEED.ALBA,
        clienteId: CLIENT_SEED.ALBA,
        titulo: 'Regularización manual a rechazar',
        motivo: 'Abono de cortesía solicitado por el cliente',
        importeCents: 12_000,
        divisa: 'EUR',
      },
    });
    expect(createRes.status).toBe(201);
    const created = ((await createRes.json()) as { approval: ApprovalDto }).approval;

    const staleReassign = await call(`/approvals/${created.id}/reassign`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: created.version + 2, nuevoAprobadorUsuarioId: SEED_IDS.SUPERADMIN, motivo: 'Versión obsoleta' },
    });
    expect(staleReassign.status).toBe(409);

    const staleReject = await call(`/approvals/${created.id}/reject`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: created.version + 2, comentariosResolucion: 'Rechazo con versión obsoleta' },
    });
    expect(staleReject.status).toBe(409);

    const missingReason = await call(`/approvals/${created.id}/reject`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: created.version, comentariosResolucion: 'no' },
    });
    expect(missingReason.status).toBe(400);

    const rejectRes = await call(`/approvals/${created.id}/reject`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: created.version, comentariosResolucion: 'No procede: el abono ya se aplicó en la factura anterior' },
    });
    expect(rejectRes.status).toBe(200);
    const rejected = (await rejectRes.json()) as { reversible: boolean; approval: ApprovalDto };
    expect(rejected.reversible).toBe(false);
    expect(rejected.approval.estado).toBe('RECHAZADA');
    expect(rejected.approval.resueltoPor?.id).toBe(SEED_IDS.ADMIN);
    expect(rejected.approval.comentariosResolucion).toBe('No procede: el abono ya se aplicó en la factura anterior');

    // FR-33: el solicitante recibe la resolución en su bandeja.
    const notif = await env.DB.prepare(
      "SELECT destinatario_usuario_id AS dest FROM notificaciones_internas WHERE entidad_id = ? AND categoria_evento = 'APROBACION_RECHAZADA'",
    )
      .bind(created.id)
      .first<{ dest: string }>();
    expect(notif?.dest).toBe(SEED_IDS.LECTOR);

    // Una solicitud ya rechazada no admite nuevas resoluciones (422).
    const again = await call(`/approvals/${created.id}/approve`, {
      method: 'POST',
      cookie: superadminCookie,
      body: { version: rejected.approval.version, confirmarIrreversible: true },
    });
    expect(again.status).toBe(422);

    const audits = await auditFor('APPROVAL_REJECTED', created.id);
    expect(audits.length).toBeGreaterThanOrEqual(1);
  });

  it('Q-09: LECTOR recibe 403 al cambiar el estado de una notificación de la BANDEJA_ADMINISTRACION', async () => {
    const res = await call(`/notifications/${SEED_NOTIF_ADMIN_AMBIGUOUS}/state`, {
      method: 'PATCH',
      cookie: lectorCookie,
      body: { estado: 'LEIDA' },
    });
    expect(res.status).toBe(403);
    const row = await env.DB.prepare('SELECT estado FROM notificaciones_internas WHERE id = ?')
      .bind(SEED_NOTIF_ADMIN_AMBIGUOUS)
      .first<{ estado: string }>();
    expect(row?.estado).not.toBe('LEIDA');
  });

  /* ------------------------------------------------------------------------------------------------
   * 8. SolicitudAprobacionSyncObserver notifica al aprobador (FR-33, FR-65)
   * ---------------------------------------------------------------------------------------------- */

  it('SolicitudAprobacionSyncObserver: una solicitud de aprobación de factura (SLICE-05) crea su espejo y notifica al aprobador', async () => {
    const draft = await createInvoice(lectorCookie, {
      clienteId: CLIENT_SEED.ALBA,
      divisa: 'EUR',
      fechaEmisionPrevista: '2026-12-15',
      lineas: [lineBody({ precioUnitarioCents: 45_000, descuentoBps: 2_000, descripcion: 'Descuento extraordinario SLICE-10' })],
    });
    expect(draft.requiereAprobacion).toBe(true);
    await invoiceActionOk(lectorCookie, draft.id, 'request-approval', {
      version: draft.version,
      motivo: 'Descuento extraordinario pactado con el cliente',
    });

    const mirror = await env.DB.prepare(
      "SELECT id, aprobador_asignado_usuario_id AS aprobador FROM solicitudes_aprobacion WHERE entidad_tipo = 'FACTURA' AND entidad_id = ? AND estado = 'PENDIENTE'",
    )
      .bind(draft.id)
      .first<{ id: string; aprobador: string | null }>();
    expect(mirror).not.toBeNull();

    const notif = await env.DB.prepare(
      "SELECT destinatario_tipo AS tipo, destinatario_usuario_id AS dest FROM notificaciones_internas WHERE entidad_tipo = 'SOLICITUD_APROBACION' AND entidad_id = ? AND categoria_evento = 'APROBACION_SOLICITADA'",
    )
      .bind(mirror!.id)
      .all<{ tipo: string; dest: string | null }>();
    expect(notif.results).toHaveLength(1);
    if (mirror!.aprobador !== null) {
      expect(notif.results[0]).toEqual({ tipo: 'USUARIO', dest: mirror!.aprobador });
    } else {
      expect(notif.results[0]).toEqual({ tipo: 'BANDEJA_ADMINISTRACION', dest: null });
    }
  });

  /* ------------------------------------------------------------------------------------------------
   * 9. RevertirConciliacionCommand (Command irreversible sobre SLICE-09)
   * ---------------------------------------------------------------------------------------------- */

  it('RevertirConciliacionCommand: la reversión queda en comandos_ejecutados, el reintento idempotente no duplica y undo() devuelve 409', async () => {
    const draft = await createInvoice(adminCookie, {
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      divisa: 'EUR',
      fechaEmisionPrevista: '2026-12-10',
      lineas: [lineBody({ precioUnitarioCents: 23_450, impuestoBps: 0, descripcion: 'Servicio prueba reversión SLICE-10' })],
    });
    const emitted = await emitOk(adminCookie, draft.id, draft.version, { fechaEmision: '2026-12-10' });
    const numero = emitted.invoice.numeroFactura;

    const sim = await call('/payments/events/simulate', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        origenPago: 'BANK_TRANSFER',
        referenciaTransaccion: `SEPA-S10-REVERT-${Date.now()}`,
        fechaCobro: '2026-12-11',
        importeCents: 23_450,
        divisa: 'EUR',
        concepto: `Liquidación exacta ${numero}`,
        referenciaFactura: numero,
      },
    });
    expect(sim.status).toBe(201);
    const ingested = (await sim.json()) as { event: { conciliaciones: Array<{ id: string }> } };
    const recId = ingested.event.conciliaciones[0]!.id;

    const idemKey = `idem-revert-${crypto.randomUUID()}`;
    const revertBody = { accion: 'REVERTIDA', motivo: 'Devolución bancaria registrada por el banco' };
    const revert = await call(`/payments/reconciliations/${recId}/revert`, {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: revertBody,
    });
    expect(revert.status).toBe(200);
    const reverted = (await revert.json()) as { reconciliation: { estado: string } };
    expect(reverted.reconciliation.estado).toBe('REVERTIDA');

    const commandsQuery = env.DB.prepare(
      "SELECT id, reversible, estado FROM comandos_ejecutados WHERE command_type = 'REVERTIR_CONCILIACION' AND entidad_id = ?",
    ).bind(recId);
    const commands = await commandsQuery.all<{ id: string; reversible: number; estado: string }>();
    expect(commands.results).toHaveLength(1);
    expect(commands.results[0]).toMatchObject({ reversible: 0, estado: 'EJECUTADO' });

    // Reintento con la misma Idempotency-Key → replay sin registrar un segundo comando.
    const replay = await call(`/payments/reconciliations/${recId}/revert`, {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: revertBody,
    });
    expect(replay.status).toBe(200);
    expect(replay.headers.get('Idempotency-Replayed')).toBe('true');
    expect((await commandsQuery.all()).results).toHaveLength(1);

    // Irreversible: undo() → 409.
    const undo = await call(`/commands/${commands.results[0]!.id}/undo`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Intento de deshacer una reversión contable' },
    });
    expect(undo.status).toBe(409);

    expect((await auditFor('COMMAND_EXECUTED', commands.results[0]!.id)).length).toBeGreaterThanOrEqual(1);
  });
});
