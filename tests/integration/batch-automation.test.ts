import { createExecutionContext, createScheduledController, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BatchPreviewResponseSchema,
  BatchRunResponseSchema,
  BatchTaskDetailResponseSchema,
  BatchTasksListResponseSchema,
  SystemHealthPanelResponseSchema,
} from '../../src/shared/schemas/batch';
import { InvoiceDeliveriesResponseSchema } from '../../src/shared/schemas/communications';
import worker from '../../src/worker/index';
import { auditByRequest, loginOk, SEED_IDS } from './auth-helpers';
import { call, createInvoice, emitInvoice, getInvoice, lineBody } from './billing-helpers';
import { createClient, expectError, getClient, linkNewContact, uniqueSuffix } from './client-helpers';
import { runSeed } from './helpers';
import { createSubscription, PLAN_SEED, SUB_SEED } from './subscription-helpers';

let adminCookie: string;
let superadminCookie: string;
let lectorCookie: string;

beforeAll(async () => {
  await runSeed();
  adminCookie = await loginOk('admin@turbineh.com');
  superadminCookie = await loginOk('superadmin@turbineh.com');
  lectorCookie = await loginOk('lector@turbineh.com');
});

async function createActiveClientWithEmail(
  cookie: string,
  email: string,
  extra: { pais?: string; divisa?: string } = {},
) {
  const client = await createClient(cookie, {
    pais: extra.pais ?? 'ES',
    divisa: extra.divisa ?? 'EUR',
  });
  const link = await linkNewContact(cookie, client.id, {
    rol: 'FACTURACION',
    email,
    telefono: '+34600111222',
    consentimientoWhatsApp: true,
    idioma: 'es',
  });
  const fresh = await getClient(cookie, client.id);
  const activate = await call(`/clients/${client.id}/state`, {
    method: 'POST',
    cookie,
    body: { estado: 'ACTIVO', version: fresh.version, motivo: 'Cliente verificado SLICE-08' },
  });
  expect(activate.status).toBe(200);
  return { clientId: client.id, linkId: link.linkId, version: fresh.version + 1 };
}

describe('SLICE-08 (1) — RBAC y control de acceso (NFR-45, RB-01)', () => {
  it('sin sesión devuelve 401 en todos los endpoints /api/v1/batch/* y /api/v1/system/health-panel', async () => {
    const endpoints: Array<{ path: string; method: 'GET' | 'POST'; body?: unknown }> = [
      { path: '/batch/tasks', method: 'GET' },
      { path: '/batch/tasks/90000000-0000-4000-8000-000000000001', method: 'GET' },
      { path: '/batch/preview', method: 'POST', body: { tipoProceso: 'DAILY_MAINTENANCE', fechaNegocio: '2026-12-11' } },
      {
        path: '/batch/run',
        method: 'POST',
        body: { tipoProceso: 'DAILY_MAINTENANCE', fechaNegocio: '2026-12-11', confirmado: true },
      },
      {
        path: '/batch/tasks/90000000-0000-4000-8000-000000000001/resume',
        method: 'POST',
        body: { confirmado: true },
      },
      { path: '/system/health-panel', method: 'GET' },
    ];

    for (const ep of endpoints) {
      const res = await call(ep.path, { method: ep.method, body: ep.body });
      await expectError(res, 401);
    }
  });

  it('LECTOR recibe 403 y registra AUTHZ_DENIED en auditoría en todos los endpoints de batch y health-panel', async () => {
    const checks: Array<{ path: string; method: 'GET' | 'POST'; body?: unknown }> = [
      { path: '/batch/tasks', method: 'GET' },
      { path: '/batch/preview', method: 'POST', body: { tipoProceso: 'DAILY_MAINTENANCE', fechaNegocio: '2026-12-11' } },
      {
        path: '/batch/run',
        method: 'POST',
        body: { tipoProceso: 'DAILY_MAINTENANCE', fechaNegocio: '2026-12-11', confirmado: true },
      },
      {
        path: '/batch/tasks/90000000-0000-4000-8000-000000000001/resume',
        method: 'POST',
        body: { confirmado: true },
      },
      { path: '/system/health-panel', method: 'GET' },
    ];

    for (const ep of checks) {
      const res = await call(ep.path, { method: ep.method, cookie: lectorCookie, body: ep.body });
      const requestId = res.headers.get('X-Request-Id');
      await expectError(res, 403);
      expect(requestId).toBeTruthy();
      const audits = await auditByRequest(requestId!);
      expect(audits.some((a) => a.accion === 'AUTHZ_DENIED')).toBe(true);
    }
  });

  it('ADMINISTRADOR y SUPERADMINISTRADOR están autorizados a consultar tareas y panel de salud', async () => {
    for (const cookie of [adminCookie, superadminCookie]) {
      const listRes = await call('/batch/tasks', { cookie });
      expect(listRes.status).toBe(200);
      const list = BatchTasksListResponseSchema.parse(await listRes.json());
      expect(list.items.some((t) => t.claveIdempotencia === 'DAILY_MAINTENANCE:2026-12-10')).toBe(true);

      const panelRes = await call('/system/health-panel', { cookie });
      expect(panelRes.status).toBe(200);
      const panel = SystemHealthPanelResponseSchema.parse(await panelRes.json());
      expect(panel.copiaSeguridad.disponible).toBe(false);
    }
  });
});

describe('SLICE-08 (2) — Confirmación explícita y preview sin efectos secundarios (FR-81)', () => {
  it('POST /api/v1/batch/preview no crea filas en tareas_batch, facturas ni registros_envio', async () => {
    const beforeTasks = (await env.DB.prepare('SELECT COUNT(*) AS c FROM tareas_batch').first<{ c: number }>())?.c ?? 0;
    const beforeInvoices = (await env.DB.prepare('SELECT COUNT(*) AS c FROM facturas').first<{ c: number }>())?.c ?? 0;
    const beforeDeliveries =
      (await env.DB.prepare('SELECT COUNT(*) AS c FROM registros_envio').first<{ c: number }>())?.c ?? 0;

    const previewRes = await call('/batch/preview', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'RECURRING_BILLING', fechaNegocio: '2027-01-01', enviarFacturas: true },
    });
    expect(previewRes.status).toBe(200);
    const preview = BatchPreviewResponseSchema.parse(await previewRes.json());
    expect(preview.claveIdempotencia).toBe('RECURRING_BILLING:2027-01');
    expect(preview.yaCompletada).toBe(false);
    expect(preview.totalCandidatos).toBeGreaterThanOrEqual(1);

    const afterTasks = (await env.DB.prepare('SELECT COUNT(*) AS c FROM tareas_batch').first<{ c: number }>())?.c ?? 0;
    const afterInvoices = (await env.DB.prepare('SELECT COUNT(*) AS c FROM facturas').first<{ c: number }>())?.c ?? 0;
    const afterDeliveries =
      (await env.DB.prepare('SELECT COUNT(*) AS c FROM registros_envio').first<{ c: number }>())?.c ?? 0;

    expect(afterTasks).toBe(beforeTasks);
    expect(afterInvoices).toBe(beforeInvoices);
    expect(afterDeliveries).toBe(beforeDeliveries);
  });

  it('POST /api/v1/batch/run sin confirmado: true es rechazado con 400', async () => {
    const resMissing = await call('/batch/run', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'DAILY_MAINTENANCE', fechaNegocio: '2026-12-11' },
    });
    await expectError(resMissing, 400);

    const resFalse = await call('/batch/run', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'DAILY_MAINTENANCE', fechaNegocio: '2026-12-11', confirmado: false },
    });
    await expectError(resFalse, 400);
  });
});

describe('SLICE-08 (3) — Facturación mensual end-to-end, prorrateo, aislamiento de fallos e idempotencia', () => {
  it('procesa 3 suscripciones activas (normal, prorrateada sin contactos, cliente BLOQUEADO) y evita duplicados al re-ejecutar', async () => {
    // Pausamos temporalmente la suscripción activa del seed para tener exactamente las 3 del escenario controlado.
    await env.DB.prepare("UPDATE suscripciones SET estado = 'SUSPENDIDA' WHERE id = ?")
      .bind(SUB_SEED.NORTE_SOLAR)
      .run();

    const createdSubIds: string[] = [];
    try {
      // 1) Normal activa con email válido (alta 2026-12-01 -> cuota mensual completa en 2027-01)
      const c1 = await createActiveClientWithEmail(adminCookie, `normal-${uniqueSuffix()}@cliente.example`);
      const sub1 = await createSubscription(adminCookie, c1.clientId, {
        planTarifarioId: PLAN_SEED.BASE,
        fechaInicio: '2026-12-01',
        tarifaAcordadaCents: 20000,
        activarInmediatamente: true,
      });
      createdSubIds.push(sub1.id);

      // 2) Alta día 15 de enero 2027 (prorrateada) y sin contactos de facturación activos (FR-32).
      // Se crea como PENDIENTE (FR-53 en 2026-12-11) y se activa para simular estar en 2027-01.
      const c2 = await createActiveClientWithEmail(adminCookie, `temp-${uniqueSuffix()}@cliente.example`);
      const sub2 = await createSubscription(adminCookie, c2.clientId, {
        planTarifarioId: PLAN_SEED.BASE,
        fechaInicio: '2027-01-15',
        tarifaAcordadaCents: 100000,
        activarInmediatamente: false,
      });
      createdSubIds.push(sub2.id);
      await env.DB.prepare("UPDATE suscripciones SET estado = 'ACTIVA' WHERE id = ?").bind(sub2.id).run();
      // Desactivamos el contacto de facturación de c2 tras activar la suscripción (escenario FR-32)
      await env.DB.prepare('UPDATE clientes_contactos SET activo = 0 WHERE cliente_id = ?').bind(c2.clientId).run();

      // 3) Suscripción activa cuyo cliente pasa a BLOQUEADO (FR-31, FR-43)
      const c3 = await createActiveClientWithEmail(adminCookie, `blocked-${uniqueSuffix()}@cliente.example`);
      const sub3 = await createSubscription(adminCookie, c3.clientId, {
        planTarifarioId: PLAN_SEED.BASE,
        fechaInicio: '2027-01-01',
        tarifaAcordadaCents: 30000,
        activarInmediatamente: false,
      });
      createdSubIds.push(sub3.id);
      await env.DB.prepare("UPDATE suscripciones SET estado = 'ACTIVA' WHERE id = ?").bind(sub3.id).run();
      const blockRes = await call(`/clients/${c3.clientId}/state`, {
        method: 'POST',
        cookie: adminCookie,
        body: { estado: 'BLOQUEADO', version: c3.version, motivo: 'Bloqueo preventivo para prueba FR-43' },
      });
      expect(blockRes.status).toBe(200);

      // Ejecutar facturación mensual para 2027-01-01
      const runRes = await call('/batch/run', {
        method: 'POST',
        cookie: adminCookie,
        body: {
          tipoProceso: 'RECURRING_BILLING',
          fechaNegocio: '2027-01-01',
          confirmado: true,
          enviarFacturas: true,
        },
      });
      expect(runRes.status).toBe(201);
      const runBody = BatchRunResponseSchema.parse(await runRes.json());
      const requestId = runRes.headers.get('X-Request-Id')!;

      expect(runBody.alreadyCompleted).toBe(false);
      expect(runBody.tarea.estado).toBe('COMPLETADA_CON_ERRORES');
      expect(runBody.tarea.elementosExitosos).toBe(2);
      expect(runBody.tarea.elementosFallidos).toBe(1);
      expect(runBody.tarea.elementosOmitidos).toBe(0);

      // Verificar las 2 facturas emitidas: numeración correlativa sin saltos, periodo_facturado, PDF en R2 y snapshot
      const item1 = runBody.items.find((i) => i.suscripcionId === sub1.id)!;
      const item2 = runBody.items.find((i) => i.suscripcionId === sub2.id)!;
      const item3 = runBody.items.find((i) => i.suscripcionId === sub3.id)!;

      expect(item1.estado).toBe('EXITOSO');
      expect(item2.estado).toBe('EXITOSO');
      expect(item3.estado).toBe('FALLIDO');
      expect(item3.codigoResultado).toBe('CLIENTE_ESTADO_INVALIDO');

      const inv1 = await getInvoice(adminCookie, item1.facturaId!);
      const inv2 = await getInvoice(adminCookie, item2.facturaId!);

      expect([inv1.numeroFactura, inv2.numeroFactura].sort()).toEqual(['FAC-2027-000001', 'FAC-2027-000002']);
      expect(inv1.periodoFacturado).toBe('2027-01-01');
      expect(inv2.periodoFacturado).toBe('2027-01-01');
      expect(inv1.datosFiscalesEmision).not.toBeNull();
      expect(inv2.datosFiscalesEmision).not.toBeNull();
      expect(inv1.pdfDocumentId).toBeTruthy();
      expect(inv2.pdfDocumentId).toBeTruthy();

      // Verificar PDF real en R2 para ambas facturas
      for (const invId of [inv1.id, inv2.id]) {
        const pdfRow = await env.DB.prepare(
          "SELECT r2_key FROM documentos WHERE tipo_documento = 'FACTURA_PDF' AND entidad_id = ?",
        )
          .bind(invId)
          .first<{ r2_key: string }>();
        expect(pdfRow?.r2_key).toBeTruthy();
        const obj = await env.STORAGE.head(pdfRow!.r2_key);
        expect(obj).not.toBeNull();
      }

      // La prorrateada (sub2) usa prorrateo_inicial_cents y queda en entrega PENDIENTE (FR-32)
      expect(inv2.baseImponibleCents).toBe(sub2.prorrateoInicialCents);
      expect(inv2.estadoEntrega).toBe('PENDIENTE');

      // Auditoría registró BATCH_ITEM_FAILED
      const audits = await auditByRequest(requestId);
      expect(audits.some((a) => a.accion === 'BATCH_ITEM_FAILED')).toBe(true);

      // Re-ejecutar en 2027-01-05 cuando la tarea terminó en COMPLETADA_CON_ERRORES devuelve 409 invitando a reanudar
      const reRunIncomplete = await call('/batch/run', {
        method: 'POST',
        cookie: adminCookie,
        body: { tipoProceso: 'RECURRING_BILLING', fechaNegocio: '2027-01-05', confirmado: true },
      });
      await expectError(reRunIncomplete, 409);

      // Escenario de tarea COMPLETADA -> segunda ejecución en distinto día del mismo mes devuelve alreadyCompleted: true
      await env.DB.prepare("UPDATE suscripciones SET estado = 'CANCELADA' WHERE id = ?").bind(sub3.id).run();
      const cleanRun1 = await call('/batch/run', {
        method: 'POST',
        cookie: adminCookie,
        body: { tipoProceso: 'RECURRING_BILLING', fechaNegocio: '2027-03-01', confirmado: true, enviarFacturas: false },
      });
      expect(cleanRun1.status).toBe(201);
      const cleanBody1 = BatchRunResponseSchema.parse(await cleanRun1.json());
      expect(cleanBody1.tarea.estado).toBe('COMPLETADA');
      expect(cleanBody1.tarea.elementosExitosos).toBe(2);

      const seriesBefore = await env.DB.prepare(
        "SELECT ultimo_numero FROM series_numeracion WHERE anio = 2027 AND tipo_documento = 'FACTURA'",
      ).first<{ ultimo_numero: number }>();

      const cleanRun2 = await call('/batch/run', {
        method: 'POST',
        cookie: adminCookie,
        body: { tipoProceso: 'RECURRING_BILLING', fechaNegocio: '2027-03-05', confirmado: true, enviarFacturas: false },
      });
      expect(cleanRun2.status).toBe(200);
      const cleanBody2 = BatchRunResponseSchema.parse(await cleanRun2.json());
      expect(cleanBody2.alreadyCompleted).toBe(true);
      expect(cleanBody2.tarea.id).toBe(cleanBody1.tarea.id);

      const seriesAfter = await env.DB.prepare(
        "SELECT ultimo_numero FROM series_numeracion WHERE anio = 2027 AND tipo_documento = 'FACTURA'",
      ).first<{ ultimo_numero: number }>();
      expect(seriesAfter?.ultimo_numero).toBe(seriesBefore?.ultimo_numero);
    } finally {
      for (const id of createdSubIds) {
        await env.DB.prepare("UPDATE suscripciones SET estado = 'FINALIZADA' WHERE id = ?").bind(id).run();
      }
      await env.DB.prepare("UPDATE suscripciones SET estado = 'ACTIVA' WHERE id = ?")
        .bind(SUB_SEED.NORTE_SOLAR)
        .run();
    }
  });
});

describe('SLICE-08 (4) — Fallo forzado a mitad de lote y reanudación idempotente (NFR-47, Q-05)', () => {
  it('falloForzadoEnIndice: 1 emite #1, interrumpe en FALLIDA y al reanudar emite #2 y #3 sin duplicados ni saltos de serie', async () => {
    // Crear serie 2028 limpia para verificar exactamente FAC-2028-000001, FAC-2028-000002, FAC-2028-000003
    await env.DB.prepare(
      `INSERT OR IGNORE INTO series_numeracion (id, anio, tipo_documento, prefijo, ultimo_numero, activa, created_at, updated_at)
       VALUES ('64000000-0000-4000-8000-000000000028', 2028, 'FACTURA', 'FAC', 0, 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
    ).run();

    // Garantizar exactamente 3 suscripciones activas válidas
    await env.DB.prepare("UPDATE suscripciones SET estado = 'SUSPENDIDA' WHERE estado = 'ACTIVA'").run();

    const subs = [];
    try {
      for (let i = 1; i <= 3; i += 1) {
        const c = await createActiveClientWithEmail(adminCookie, `resume-${i}-${uniqueSuffix()}@cliente.example`);
        const s = await createSubscription(adminCookie, c.clientId, {
          planTarifarioId: PLAN_SEED.BASE,
          fechaInicio: `2027-12-0${i}`,
          tarifaAcordadaCents: 10000 * i,
          activarInmediatamente: false,
        });
        await env.DB.prepare("UPDATE suscripciones SET estado = 'ACTIVA' WHERE id = ?").bind(s.id).run();
        subs.push(s);
      }

      // 1. Ejecutar con falloForzadoEnIndice = 1 (procesa #0, falla antes de #1)
      const failRes = await call('/batch/run', {
        method: 'POST',
        cookie: adminCookie,
        body: {
          tipoProceso: 'RECURRING_BILLING',
          fechaNegocio: '2028-01-01',
          confirmado: true,
          enviarFacturas: false,
          falloForzadoEnIndice: 1,
        },
      });
      expect(failRes.status).toBe(201);
      const failBody = BatchRunResponseSchema.parse(await failRes.json());

      expect(failBody.tarea.estado).toBe('FALLIDA');
      expect(failBody.tarea.elementosExitosos).toBe(1);
      expect(failBody.tarea.motivoFalloGlobal).toContain('elemento #1');

      const firstInvoice = await getInvoice(adminCookie, failBody.items[0]!.facturaId!);
      expect(firstInvoice.numeroFactura).toBe('FAC-2028-000001');

      // 2. Reanudar la tarea
      const resumeRes = await call(`/batch/tasks/${failBody.tarea.id}/resume`, {
        method: 'POST',
        cookie: adminCookie,
        body: { confirmado: true, enviarFacturas: false },
      });
      expect(resumeRes.status).toBe(200);
      const resumeBody = BatchRunResponseSchema.parse(await resumeRes.json());

      expect(resumeBody.resumed).toBe(true);
      expect(resumeBody.tarea.estado).toBe('COMPLETADA');
      expect(resumeBody.tarea.numeroReintentos).toBe(1);
      expect(resumeBody.tarea.elementosExitosos).toBe(3);
      expect(resumeBody.tarea.elementosFallidos).toBe(0);

      const emittedNumbers = (
        await env.DB.prepare(
          "SELECT numero_factura FROM facturas WHERE periodo_facturado = '2028-01-01' AND tipo = 'RECURRENTE' ORDER BY numero_factura ASC",
        ).all<{ numero_factura: string }>()
      ).results.map((r) => r.numero_factura);

      expect(emittedNumbers).toEqual(['FAC-2028-000001', 'FAC-2028-000002', 'FAC-2028-000003']);

      // Verificar detalle de tarea vía GET /api/v1/batch/tasks/:id
      const detailRes = await call(`/batch/tasks/${failBody.tarea.id}`, { cookie: adminCookie });
      expect(detailRes.status).toBe(200);
      const detail = BatchTaskDetailResponseSchema.parse(await detailRes.json());
      expect(detail.totalItems).toBe(3);
    } finally {
      for (const s of subs) {
        await env.DB.prepare("UPDATE suscripciones SET estado = 'FINALIZADA' WHERE id = ?").bind(s.id).run();
      }
      await env.DB.prepare("UPDATE suscripciones SET estado = 'ACTIVA' WHERE id = ?")
        .bind(SUB_SEED.NORTE_SOLAR)
        .run();
    }
  });
});

describe('SLICE-08 (5) — Recordatorios de pago, calendario laboral, vencimiento y pausas (FR-10, RB-03, RB-20, RB-26)', () => {
  it('aplaza D-3 en sábado, despacha en lunes junto a D-1, marca VENCIDA, envía +2d, respeta pausa en +4d y excluye MIGRADA', async () => {
    const client = await createActiveClientWithEmail(adminCookie, `reminders-${uniqueSuffix()}@cliente.example`);

    // Factura normal venciendo el 2026-12-15 (emitida el 2026-11-15)
    const draft = await createInvoice(adminCookie, {
      clienteId: client.clientId,
      fechaEmisionPrevista: '2026-11-15',
      fechaVencimiento: '2026-12-15',
      lineas: [lineBody({ descripcion: 'Servicio recordatorios SLICE-08', precioUnitarioCents: 50000 })],
    });
    const emittedRes = await emitInvoice(adminCookie, draft.id, draft.version, {
      key: `emit-rem-${uniqueSuffix()}`,
      fechaEmision: '2026-11-15',
    });
    expect(emittedRes.status).toBe(200);
    const invoiceId = draft.id;

    // Insertar una factura MIGRADA venciendo también el 2026-12-15 para verificar RB-26
    const migratedId = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO facturas (
        id, cliente_id, tipo, estado, estado_entrega, fecha_emision, fecha_vencimiento,
        divisa, subtotal_bruto_cents, total_descuento_cents, base_imponible_cents, total_impuestos_cents,
        importe_total_cents, saldo_pendiente_cents, creado_por_usuario_id, version, created_at, updated_at
      ) VALUES (?, ?, 'MIGRADA', 'EMITIDA', 'ENTREGADA', '2026-11-15', '2026-12-15', 'EUR', 10000, 0, 10000, 2100, 12100, 12100, ?, 1, '2026-11-15T10:00:00.000Z', '2026-11-15T10:00:00.000Z')`,
    )
      .bind(migratedId, client.clientId, SEED_IDS.ADMIN)
      .run();

    // 1) Sábado 2026-12-12 (D-3): aplazado al lunes 2026-12-14 (RB-03)
    const satRes = await call('/batch/run', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'PAYMENT_REMINDERS', fechaNegocio: '2026-12-12', confirmado: true },
    });
    expect(satRes.status).toBe(201);
    const satBody = BatchRunResponseSchema.parse(await satRes.json());
    const satItem = satBody.items.find((i) => i.facturaId === invoiceId)!;
    expect(satItem.estado).toBe('EXITOSO');
    expect(satItem.codigoResultado).toBe('RECORDATORIO_APLAZADO');
    // La factura MIGRADA no debe aparecer nunca (RB-26)
    expect(satBody.items.some((i) => i.facturaId === migratedId)).toBe(false);

    const delAfterSat = InvoiceDeliveriesResponseSchema.parse(
      await (await call(`/invoices/${invoiceId}/deliveries`, { cookie: adminCookie })).json(),
    );
    expect(delAfterSat.envios).toHaveLength(1);
    expect(delAfterSat.envios[0]!.claveAviso).toBe('RECORDATORIO_PRE_VENCIMIENTO_3D');
    expect(delAfterSat.envios[0]!.estado).toBe('PENDIENTE');
    expect(delAfterSat.envios[0]!.aplazadoDesdeFecha).toBe('2026-12-12');
    expect(delAfterSat.envios[0]!.fechaProgramada).toBe('2026-12-14');

    // 2) Re-ejecución en 2026-12-12 -> alreadyCompleted = true, 0 duplicados
    const satRes2 = await call('/batch/run', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'PAYMENT_REMINDERS', fechaNegocio: '2026-12-12', confirmado: true },
    });
    expect(satRes2.status).toBe(200);
    expect(BatchRunResponseSchema.parse(await satRes2.json()).alreadyCompleted).toBe(true);

    // 3) Lunes 2026-12-14 (D-1): despacha el aplazado D-3 y envía D-1
    const monRes = await call('/batch/run', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'PAYMENT_REMINDERS', fechaNegocio: '2026-12-14', confirmado: true },
    });
    expect(monRes.status).toBe(201);
    const monBody = BatchRunResponseSchema.parse(await monRes.json());
    expect(
      monBody.items.some(
        (i) => i.entidadTipo === 'ENVIO' && i.facturaId === invoiceId && i.codigoResultado === 'ENVIO_APLAZADO_DESPACHADO',
      ),
    ).toBe(true);
    expect(
      monBody.items.some(
        (i) => i.entidadTipo === 'FACTURA' && i.facturaId === invoiceId && i.codigoResultado === 'RECORDATORIO_ENVIADO',
      ),
    ).toBe(true);

    const delAfterMon = InvoiceDeliveriesResponseSchema.parse(
      await (await call(`/invoices/${invoiceId}/deliveries`, { cookie: adminCookie })).json(),
    );
    expect(delAfterMon.envios).toHaveLength(2);
    expect(delAfterMon.envios.every((e) => e.estado === 'ENTREGADO')).toBe(true);

    // 4) Miércoles 2026-12-16: DAILY_MAINTENANCE pasa la factura de EMITIDA a VENCIDA
    const maintRes = await call('/batch/run', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'DAILY_MAINTENANCE', fechaNegocio: '2026-12-16', confirmado: true },
    });
    expect(maintRes.status).toBe(201);
    const maintBody = BatchRunResponseSchema.parse(await maintRes.json());
    expect(
      maintBody.items.some(
        (i) => i.facturaId === invoiceId && i.codigoResultado === 'FACTURA_MARCADA_VENCIDA',
      ),
    ).toBe(true);
    expect((await getInvoice(adminCookie, invoiceId)).estado).toBe('VENCIDA');

    // 5) Jueves 2026-12-17 (+2d): envía RECORDATORIO_IMPAGO
    const d2Res = await call('/batch/run', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'PAYMENT_REMINDERS', fechaNegocio: '2026-12-17', confirmado: true },
    });
    expect(d2Res.status).toBe(201);
    const d2Body = BatchRunResponseSchema.parse(await d2Res.json());
    const d2Item = d2Body.items.find((i) => i.facturaId === invoiceId && i.entidadTipo === 'FACTURA')!;
    expect(d2Item.estado).toBe('EXITOSO');
    expect(d2Item.codigoResultado).toBe('RECORDATORIO_ENVIADO');

    // 6) Pausar recordatorios en la factura y ejecutar 2026-12-19 (+4d) -> OMITIDO (RECORDATORIO_PAUSADO)
    const pauseRes = await call(`/invoices/${invoiceId}/reminders/pause`, {
      method: 'POST',
      cookie: adminCookie,
      body: { detalle: 'Acuerdo temporal de pago en curso (prueba SLICE-08)' },
    });
    expect(pauseRes.status).toBe(200);

    const d4Res = await call('/batch/run', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'PAYMENT_REMINDERS', fechaNegocio: '2026-12-19', confirmado: true },
    });
    expect(d4Res.status).toBe(201);
    const d4Body = BatchRunResponseSchema.parse(await d4Res.json());
    const d4Item = d4Body.items.find((i) => i.facturaId === invoiceId && i.entidadTipo === 'FACTURA')!;
    expect(d4Item.estado).toBe('OMITIDO');
    expect(d4Item.codigoResultado).toBe('RECORDATORIO_PAUSADO');

    // Verificar que la factura MIGRADA sigue con 0 envíos
    const migDel = await env.DB.prepare('SELECT COUNT(*) AS c FROM registros_envio WHERE factura_id = ?')
      .bind(migratedId)
      .first<{ c: number }>();
    expect(migDel?.c).toBe(0);
  });
});

describe('SLICE-08 (6) — Mantenimiento diario: aviso de reactivación (FR-54) y expiración de delegaciones (FR-73)', () => {
  it('emite aviso de reactivación sin reactivar la suscripción y expira delegaciones temporales vencidas', async () => {
    // Suscripción SUSPENDIDA del seed (ALBA) tiene fecha_reactivacion_prevista = '2026-12-05' y aviso_reactivacion_emitido_en = NULL
    // Además creamos una delegación temporal activa con fecha_fin = '2026-12-20'
    const delId = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO delegaciones_temporales (
        id, cedente_usuario_id, receptor_usuario_id, cliente_id, fecha_inicio, fecha_fin,
        activa, motivo, creado_por_usuario_id, created_at, updated_at
      ) VALUES (?, ?, ?, NULL, '2026-12-01', '2026-12-20', 1, 'Cobertura prueba FR-73', ?, '2026-12-01T08:00:00.000Z', '2026-12-01T08:00:00.000Z')`,
    )
      .bind(delId, SEED_IDS.LECTOR, '00000000-0000-4000-8000-000000000004', SEED_IDS.ADMIN)
      .run();

    // Aseguramos que el aviso en SUB_SEED.ALBA esté limpio
    await env.DB.prepare('UPDATE suscripciones SET aviso_reactivacion_emitido_en = NULL WHERE id = ?')
      .bind(SUB_SEED.ALBA)
      .run();

    const runRes = await call('/batch/run', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'DAILY_MAINTENANCE', fechaNegocio: '2026-12-21', confirmado: true },
    });
    expect(runRes.status).toBe(201);
    const requestId = runRes.headers.get('X-Request-Id')!;
    const body = BatchRunResponseSchema.parse(await runRes.json());

    expect(
      body.items.some((i) => i.suscripcionId === SUB_SEED.ALBA && i.codigoResultado === 'AVISO_REACTIVACION_EMITIDO'),
    ).toBe(true);
    expect(
      body.items.some((i) => i.entidadId === delId && i.codigoResultado === 'DELEGACION_EXPIRADA'),
    ).toBe(true);

    // FR-54: suscripción permanece SUSPENDIDA con aviso_reactivacion_emitido_en relleno
    const subRow = await env.DB.prepare('SELECT estado, aviso_reactivacion_emitido_en FROM suscripciones WHERE id = ?')
      .bind(SUB_SEED.ALBA)
      .first<{ estado: string; aviso_reactivacion_emitido_en: string | null }>();
    expect(subRow?.estado).toBe('SUSPENDIDA');
    expect(subRow?.aviso_reactivacion_emitido_en).not.toBeNull();

    // FR-73: delegación pasa a activa = 0
    const delRow = await env.DB.prepare('SELECT activa, finalizada_en FROM delegaciones_temporales WHERE id = ?')
      .bind(delId)
      .first<{ activa: number; finalizada_en: string | null }>();
    expect(delRow?.activa).toBe(0);
    expect(delRow?.finalizada_en).not.toBeNull();

    const audits = await auditByRequest(requestId);
    expect(audits.some((a) => a.accion === 'SUBSCRIPTION_REACTIVATION_DUE')).toBe(true);
    expect(audits.some((a) => a.accion === 'DELEGATION_EXPIRED')).toBe(true);
  });
});

describe('SLICE-08 (7) — Panel de salud (FR-91), triggers anti-borrado (FR-78) y Cron scheduled() (Q-05)', () => {
  it('GET /api/v1/system/health-panel devuelve métricas reales de D1, R2, tareas batch, comunicaciones y copiaSeguridad (SLICE-12)', async () => {
    const res = await call('/system/health-panel', { cookie: adminCookie });
    expect(res.status).toBe(200);
    const panel = SystemHealthPanelResponseSchema.parse(await res.json());

    expect(panel.infraestructura.d1.status).toBe('ok');
    expect(panel.infraestructura.r2.status).toBe('ok');
    expect(panel.cron.expresion).toBe('0 2 * * *');
    expect(panel.tareasBatch.ultimasPorProceso.RECURRING_BILLING).not.toBeNull();
    expect(panel.tareasBatch.ultimasPorProceso.PAYMENT_REMINDERS).not.toBeNull();
    expect(panel.tareasBatch.ultimasPorProceso.DAILY_MAINTENANCE).not.toBeNull();
    expect(panel.tareasBatch.ultimos7Dias.totalEjecuciones).toBeGreaterThanOrEqual(1);
    expect(panel.comunicaciones.conectores.EMAIL.canal).toBe('EMAIL');
    expect(panel.comunicaciones.conectores.WHATSAPP.canal).toBe('WHATSAPP');
    // Tras ejecutar DAILY_MAINTENANCE en tests previos, el hook de SLICE-12 ya generó la copia real en R2.
    expect(panel.copiaSeguridad.disponible).toBe(true);
    expect(panel.copiaSeguridad.ultimaCopia?.estado).toBe('COMPLETADA');
    expect(panel.copiaSeguridad.ultimaCopia?.totalTablas).toBeGreaterThan(0);
  });

  it('impide borrar físicamente registros de tareas_batch y tareas_batch_items mediante triggers SQLite (FR-78)', async () => {
    await expect(
      env.DB.prepare("DELETE FROM tareas_batch WHERE id = '90000000-0000-4000-8000-000000000001'").run(),
    ).rejects.toThrow(/FR-78/);

    const anyItem = await env.DB.prepare('SELECT id FROM tareas_batch_items LIMIT 1').first<{ id: string }>();
    expect(anyItem?.id).toBeTruthy();
    await expect(env.DB.prepare('DELETE FROM tareas_batch_items WHERE id = ?').bind(anyItem!.id).run()).rejects.toThrow(
      /FR-78/,
    );
  });

  it('scheduled() ejecuta el ciclo diario completo de forma idempotente incluyendo autorrecuperación mensual día 2+ (Q-05)', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    // Invocamos scheduled() en 2027-04-02 (día 2 sin ejecución del día 1 -> debe autorrecuperar RECURRING_BILLING:2027-04)
    const controller = createScheduledController({
      cron: '0 2 * * *',
      scheduledTime: new Date('2027-04-02T02:00:00.000Z'),
    });
    const ctx1 = createExecutionContext();
    await worker.scheduled(controller, env, ctx1);
    await waitOnExecutionContext(ctx1);

    const tasksAfter1 = (
      await env.DB.prepare(
        `SELECT clave_idempotencia, origen, estado FROM tareas_batch
         WHERE clave_idempotencia IN ('DAILY_MAINTENANCE:2027-04-02', 'RECURRING_BILLING:2027-04', 'PAYMENT_REMINDERS:2027-04-02')
         ORDER BY clave_idempotencia`,
      ).all<{ clave_idempotencia: string; origen: string; estado: string }>()
    ).results;

    expect(tasksAfter1).toHaveLength(3);
    expect(tasksAfter1.every((t) => t.origen === 'CRON')).toBe(true);
    expect(tasksAfter1.find((t) => t.clave_idempotencia === 'RECURRING_BILLING:2027-04')?.estado).toBe('COMPLETADA');

    const countBefore2 =
      (await env.DB.prepare("SELECT COUNT(*) AS c FROM facturas WHERE periodo_facturado = '2027-04-01'").first<{ c: number }>())
        ?.c ?? 0;
    expect(countBefore2).toBeGreaterThanOrEqual(1);

    // Segunda invocación en 2027-04-03 -> RECURRING_BILLING:2027-04 ya completada, 0 nuevas facturas
    const controller2 = createScheduledController({
      cron: '0 2 * * *',
      scheduledTime: new Date('2027-04-03T02:00:00.000Z'),
    });
    const ctx2 = createExecutionContext();
    await worker.scheduled(controller2, env, ctx2);
    await waitOnExecutionContext(ctx2);

    const countAfter2 =
      (await env.DB.prepare("SELECT COUNT(*) AS c FROM facturas WHERE periodo_facturado = '2027-04-01'").first<{ c: number }>())
        ?.c ?? 0;
    expect(countAfter2).toBe(countBefore2);
  });
});

describe('SLICE-08 (8) — Borrador recurrente huérfano tras caída entre inserción y emisión (NFR-47, Q-05)', () => {
  it('no confunde un BORRADOR huérfano con una factura emitida: lo reclama y emite con número correlativo sin duplicar', async () => {
    const client = await createActiveClientWithEmail(adminCookie, `orphan-${uniqueSuffix()}@cliente.example`);
    const sub = await createSubscription(adminCookie, client.clientId, {
      planTarifarioId: PLAN_SEED.BASE,
      fechaInicio: '2027-05-01',
      tarifaAcordadaCents: 15000,
      activarInmediatamente: false,
    });
    await env.DB.prepare("UPDATE suscripciones SET estado = 'ACTIVA' WHERE id = ?").bind(sub.id).run();

    // Simula la caída: quedó insertado el BORRADOR RECURRENTE del periodo, pero nunca llegó a emitirse.
    const orphanId = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO facturas (
        id, cliente_id, suscripcion_id, tipo, estado, estado_entrega, fecha_vencimiento, periodo_facturado,
        divisa, subtotal_bruto_cents, total_descuento_cents, base_imponible_cents, total_impuestos_cents,
        importe_total_cents, saldo_pendiente_cents, creado_por_usuario_id, version, created_at, updated_at
      ) VALUES (?, ?, ?, 'RECURRENTE', 'BORRADOR', 'PENDIENTE', '2027-06-15', '2027-06-01', 'EUR', 15000, 0, 15000, 3150, 18150, 18150, ?, 1, '2027-06-01T02:00:00.000Z', '2027-06-01T02:00:00.000Z')`,
    )
      .bind(orphanId, client.clientId, sub.id, SEED_IDS.ADMIN)
      .run();

    try {
      const seriesBefore = await env.DB.prepare(
        "SELECT ultimo_numero FROM series_numeracion WHERE anio = 2027 AND tipo_documento = 'FACTURA' AND activa = 1",
      ).first<{ ultimo_numero: number }>();

      const res = await call('/batch/run', {
        method: 'POST',
        cookie: adminCookie,
        body: { tipoProceso: 'RECURRING_BILLING', fechaNegocio: '2027-06-01', confirmado: true, enviarFacturas: false },
      });
      expect(res.status).toBe(201);
      const body = BatchRunResponseSchema.parse(await res.json());
      const item = body.items.find((i) => i.suscripcionId === sub.id)!;

      // Antes del arreglo quedaba OMITIDO (FACTURA_YA_EMITIDA) y el cliente nunca se facturaba.
      expect(item.estado).toBe('EXITOSO');
      expect(item.codigoResultado).toBe('FACTURA_EMITIDA_SIN_ENVIO');
      expect(item.facturaId).not.toBe(orphanId);

      const invoice = await getInvoice(adminCookie, item.facturaId!);
      expect(invoice.estado).toBe('EMITIDA');
      expect(invoice.periodoFacturado).toBe('2027-06-01');
      expect(invoice.numeroFactura).toMatch(/^FAC-2027-\d{6}$/);

      // El huérfano ha desaparecido y solo existe una factura recurrente no anulada para la suscripción y el periodo.
      const rows = (
        await env.DB.prepare(
          "SELECT id, estado FROM facturas WHERE suscripcion_id = ? AND periodo_facturado = '2027-06-01' AND tipo = 'RECURRENTE' AND estado != 'ANULADA'",
        )
          .bind(sub.id)
          .all<{ id: string; estado: string }>()
      ).results;
      expect(rows).toEqual([{ id: item.facturaId!, estado: 'EMITIDA' }]);

      // Numeración sin saltos: la serie avanzó exactamente por las facturas emitidas en este lote.
      const emitted = body.items.filter((i) => i.estado === 'EXITOSO').length;
      const seriesAfter = await env.DB.prepare(
        "SELECT ultimo_numero FROM series_numeracion WHERE anio = 2027 AND tipo_documento = 'FACTURA' AND activa = 1",
      ).first<{ ultimo_numero: number }>();
      expect(seriesAfter!.ultimo_numero - seriesBefore!.ultimo_numero).toBe(emitted);
    } finally {
      await env.DB.prepare("UPDATE suscripciones SET estado = 'FINALIZADA' WHERE id = ?").bind(sub.id).run();
    }
  });
});
