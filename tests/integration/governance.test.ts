import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it } from 'vitest';
import { ConfiguracionEmisorCache } from '../../src/infrastructure/cache/configuracion-emisor-cache';
import { SystemHealthPanelResponseSchema } from '../../src/shared/schemas/batch';
import { ApiErrorResponseSchema } from '../../src/shared/schemas/common';
import {
  AccountingPeriodDetailResponseSchema,
  AccountingPeriodDtoSchema,
  ClientsCsvCommitResponseSchema,
  ClientsCsvPreviewResponseSchema,
  CreateApiClientResponseSchema,
  EmitterConfigResponseSchema,
  ExternalCancellationResponseSchema,
  ExternalClientDebtResponseSchema,
  ExternalEventResponseSchema,
  GdprImpactAnalysisDtoSchema,
  GdprRequestResponseSchema,
  GestoriaPackageResponseSchema,
  ImportMigratedInvoiceResponseSchema,
  RunBackupResponseSchema,
  VerifyBackupRestoreResponseSchema,
} from '../../src/shared/schemas/governance';
import worker from '../../src/worker/index';
import { loginOk, uniqueIp } from './auth-helpers';
import { runSeed } from './helpers';

const SEED_CLIENTS = {
  NORTE_SOLAR: '20000000-0000-4000-8000-000000000001', // Cartera Lucía (lector@)
  ALBA: '20000000-0000-4000-8000-000000000002', // Cartera Lucía (lector@)
  HELVETIA: '20000000-0000-4000-8000-000000000003', // Cartera Javier (lector2@)
  VIENTO_SUR: '20000000-0000-4000-8000-000000000005', // Sin deuda pendiente
} as const;

const SEED_CONTACTS = {
  MARTA: '30000000-0000-4000-8000-000000000001', // Vinculada a NORTE_SOLAR y HELVETIA
} as const;

const DEMO_API_KEY = 'invh_ext_demo_turbineh_2026_synthetic_key_001';

async function call(
  path: string,
  options: {
    method?: string;
    cookie?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
): Promise<Response> {
  const headers = new Headers({
    Accept: 'application/json',
    'CF-Connecting-IP': uniqueIp(),
    ...(options.headers ?? {}),
  });
  if (options.cookie) headers.set('Cookie', options.cookie);
  let body: string | undefined;
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }
  const ctx = createExecutionContext();
  const response = await worker.fetch(
    new Request(`http://localhost/api/v1${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(body === undefined ? {} : { body }),
    }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}

async function expectError(res: Response, status: number) {
  expect(res.status).toBe(status);
  return ApiErrorResponseSchema.parse(await res.json()).error;
}

async function makeValidPdfBase64(): Promise<string> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  const bytes = await doc.save();
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

let superadminCookie: string;
let adminCookie: string;
let lectorCookie: string;

beforeEach(async () => {
  ConfiguracionEmisorCache.resetInstanceForTests();
  await runSeed();
  superadminCookie = await loginOk('superadmin@turbineh.com');
  adminCookie = await loginOk('admin@turbineh.com');
  lectorCookie = await loginOk('lector@turbineh.com');
});

/* ================================================================================================
 * 1. Configuración del Emisor + Singleton (FR-14, FR-21, RB-30)
 * ============================================================================================== */
describe('SLICE-12 (1) — Configuración del Emisor + Singleton (FR-14, FR-21, RB-30)', () => {
  it('RBAC estricto, actualización optimista con invalidación Singleton, 409 en versión obsoleta e inmutabilidad RB-30', async () => {
    // LECTOR recibe 403 en GET
    await expectError(await call('/governance/emitter-config', { cookie: lectorCookie }), 403);

    // ADMINISTRADOR puede GET (200) pero recibe 403 en PATCH
    const adminGet = await call('/governance/emitter-config', { cookie: adminCookie });
    expect(adminGet.status).toBe(200);
    const initial = EmitterConfigResponseSchema.parse(await adminGet.json());
    expect(initial.cacheStats.misses).toBeGreaterThanOrEqual(1);

    // Snapshot fiscal de factura ya emitida antes del cambio
    const existingSnapshotBefore = (
      await env.DB.prepare("SELECT datos_fiscales_emision FROM facturas WHERE numero_factura = 'FAC-2026-000001'").first<{
        datos_fiscales_emision: string;
      }>()
    )?.datos_fiscales_emision;

    const patchBody = {
      version: initial.config.version,
      nombreEmpresa: 'TurbineH Global Energy S.L.',
      identificacionFiscal: initial.config.identificacionFiscal,
      direccionFiscal: 'Avenida Innovación 99',
      codigoPostal: '29010',
      ciudad: initial.config.ciudad,
      pais: initial.config.pais,
      divisaBase: initial.config.divisaBase,
      emailContacto: initial.config.emailContacto,
      telefonoContacto: '+34952999888',
      plazoPagoDefectoDias: 45,
      umbralAprobacionImporteCents: 600_000,
      umbralAprobacionDescuentoBps: 2000,
      umbralAutoaprobacionCents: 75_000,
      parametrosGlobales: {
        cadenciaRecordatoriosDias: [0, -5, -1, 3],
        retencionBackupsDias: 45,
        retencionInformesTemporalesHoras: 48,
        apiExternaHabilitada: true,
      },
    };

    // LECTOR y ADMINISTRADOR reciben 403 en PATCH
    await expectError(
      await call('/governance/emitter-config', { method: 'PATCH', cookie: lectorCookie, body: patchBody }),
      403,
    );
    await expectError(
      await call('/governance/emitter-config', { method: 'PATCH', cookie: adminCookie, body: patchBody }),
      403,
    );

    // SUPERADMINISTRADOR actualiza (200) e invalida caché Singleton
    const updatedRes = await call('/governance/emitter-config', {
      method: 'PATCH',
      cookie: superadminCookie,
      body: patchBody,
    });
    expect(updatedRes.status).toBe(200);
    const updated = EmitterConfigResponseSchema.parse(await updatedRes.json());
    expect(updated.config.nombreEmpresa).toBe('TurbineH Global Energy S.L.');
    expect(updated.config.version).toBe(initial.config.version + 1);
    expect(updated.cacheStats.cached).toBe(false);

    // Siguiente lectura recarga desde D1 los nuevos valores
    const afterGet = EmitterConfigResponseSchema.parse(
      await (await call('/governance/emitter-config', { cookie: adminCookie })).json(),
    );
    expect(afterGet.config.nombreEmpresa).toBe('TurbineH Global Energy S.L.');
    expect(afterGet.config.parametrosGlobales.retencionBackupsDias).toBe(45);

    // Versión obsoleta devuelve 409 Conflict
    await expectError(
      await call('/governance/emitter-config', { method: 'PATCH', cookie: superadminCookie, body: patchBody }),
      409,
    );

    // RB-30: las facturas ya emitidas conservan intacto su datos_fiscales_emision
    const existingSnapshotAfter = (
      await env.DB.prepare("SELECT datos_fiscales_emision FROM facturas WHERE numero_factura = 'FAC-2026-000001'").first<{
        datos_fiscales_emision: string;
      }>()
    )?.datos_fiscales_emision;
    expect(existingSnapshotAfter).toBe(existingSnapshotBefore);
  });
});

/* ================================================================================================
 * 2. Periodos Contables + D1AccountingPeriodGuard (FR-36, RB-08)
 * ============================================================================================== */
describe('SLICE-12 (2) — Periodos Contables y D1AccountingPeriodGuard (FR-36, RB-08)', () => {
  it('cerrar periodo bloquea (422 PERIODO_CERRADO) emisión, rectificativas, cobros y migradas; solo SUPERADMIN reabre', async () => {
    // Crear un periodo nuevo 2026-11 y cerrar per-2026-10
    const createRes = await call('/governance/periods', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoPeriodo: 'MENSUAL', codigoPeriodo: '2026-11' },
    });
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as { period: unknown };
    expect(AccountingPeriodDtoSchema.parse(createdBody.period).codigoPeriodo).toBe('2026-11');

    // Cerrar per-2026-10 (ABIERTO en seed)
    const closeRes = await call('/governance/periods/per-2026-10/close', {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': 'close-per-2026-10-test' },
      body: { version: 1, motivo: 'Cierre de octubre para prueba RB-08', confirmacionExplicita: true },
    });
    expect(closeRes.status).toBe(200);
    const closedPeriod = AccountingPeriodDtoSchema.parse(((await closeRes.json()) as { period: unknown }).period);
    expect(closedPeriod.estado).toBe('CERRADO');

    // Crear borrador e intentar emitir en fecha cerrada 2026-10-15 -> 422 PERIODO_CERRADO
    const draftRes = await call('/invoices', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        clienteId: SEED_CLIENTS.NORTE_SOLAR,
        fechaEmisionPrevista: '2026-10-15',
        lineas: [{ descripcion: 'Servicio prueba periodo', cantidadX100: 100, precioUnitarioCents: 10_000, descuentoBps: 0, impuestoBps: 2100 }],
      },
    });
    expect(draftRes.status).toBe(201);
    const draft = ((await draftRes.json()) as { invoice: { id: string; version: number } }).invoice;

    const emitBlocked = await call(`/invoices/${draft.id}/emit`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: draft.version, fechaEmision: '2026-10-15', confirmarEmisionIrreversible: true },
    });
    expect((await expectError(emitBlocked, 422)).details?.['rule']).toBe('PERIODO_CERRADO');

    // Solicitar rectificativa e intentar emitirla en fecha cerrada 2026-10-18 -> 422 PERIODO_CERRADO
    const emittedListRes = await call('/invoices?estado=EMITIDA&limit=5', { cookie: adminCookie });
    expect(emittedListRes.status).toBe(200);
    const emittedList = (await emittedListRes.json()) as { items: Array<{ id: string }> };
    const originalForCn = emittedList.items[0]!;
    const cnReqRes = await call(`/invoices/${originalForCn.id}/credit-notes`, {
      method: 'POST',
      cookie: adminCookie,
      body: {
        tipoRectificacion: 'PARCIAL',
        motivo: 'Prueba de bloqueo de emisión rectificativa en periodo cerrado',
        lineas: [{ descripcion: 'Abono de prueba', cantidadX100: 100, precioUnitarioCents: 1_000, descuentoBps: 0, impuestoBps: 2100 }],
      },
    });
    expect(cnReqRes.status).toBe(201);
    const cn = ((await cnReqRes.json()) as { creditNote: { id: string; version: number } }).creditNote;
    const cnEmitBlocked = await call(`/credit-notes/${cn.id}/approve-and-emit`, {
      method: 'POST',
      cookie: superadminCookie,
      body: { version: cn.version, fechaEmision: '2026-10-18' },
    });
    expect((await expectError(cnEmitBlocked, 422)).details?.['rule']).toBe('PERIODO_CERRADO');

    // Importar factura MIGRADA en fecha cerrada 2026-10-20 -> 422 PERIODO_CERRADO
    const migBlocked = await call('/governance/imports/migrated-invoices', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        clienteId: SEED_CLIENTS.NORTE_SOLAR,
        numeroFacturaExterno: 'MIG-CLOSED-001',
        fechaEmision: '2026-10-20',
        fechaVencimiento: '2026-11-20',
        estado: 'EMITIDA',
        divisa: 'EUR',
        lineas: [{ descripcion: 'Migrada bloqueada', cantidadX100: 100, precioUnitarioCents: 10_000, descuentoBps: 0, impuestoBps: 2100 }],
      },
    });
    expect((await expectError(migBlocked, 422)).details?.['rule']).toBe('PERIODO_CERRADO');

    // Ingesta/conciliación de cobro con fechaCobro en periodo cerrado -> 422 PERIODO_CERRADO
    const payBlocked = await call('/payments/events/simulate', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        origenPago: 'BANK_TRANSFER',
        referenciaTransaccion: 'TX-CLOSED-2026-10',
        fechaCobro: '2026-10-22',
        importeCents: 12_100,
        divisa: 'EUR',
        concepto: 'Cobro bloqueado por cierre',
      },
    });
    expect((await expectError(payBlocked, 422)).details?.['rule']).toBe('PERIODO_CERRADO');

    // ADMINISTRADOR intentando reabrir -> 403
    await expectError(
      await call('/governance/periods/per-2026-10/reopen', {
        method: 'POST',
        cookie: adminCookie,
        body: { version: closedPeriod.version, motivo: 'Intento sin permiso de superadmin', confirmacionExplicita: true },
      }),
      403,
    );

    // SUPERADMINISTRADOR reabre el periodo con motivo auditado (200)
    const reopenRes = await call('/governance/periods/per-2026-10/reopen', {
      method: 'POST',
      cookie: superadminCookie,
      body: {
        version: closedPeriod.version,
        motivo: 'Reapertura excepcional autorizada para emitir ajuste contable de octubre',
        confirmacionExplicita: true,
      },
    });
    expect(reopenRes.status).toBe(200);

    // Historial registra CREACION, CIERRE y REAPERTURA
    const detail = AccountingPeriodDetailResponseSchema.parse(
      await (await call('/governance/periods/per-2026-10', { cookie: adminCookie })).json(),
    );
    expect(detail.historial.map((h) => h.accion)).toContain('REAPERTURA');
    expect(detail.historial.map((h) => h.accion)).toContain('CIERRE');

    // Emitir factura en 2026-10-15 vuelve a tener éxito
    const emitOk = await call(`/invoices/${draft.id}/emit`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: draft.version, fechaEmision: '2026-10-15', confirmarEmisionIrreversible: true },
    });
    expect(emitOk.status).toBe(200);
  });
});

/* ================================================================================================
 * 3. Paquetes de Gestoría en R2 (FR-37, FR-77, NFR-25)
 * ============================================================================================== */
describe('SLICE-12 (3) — Paquetes Versionados para Gestoría en R2 (FR-37, FR-77, NFR-25)', () => {
  it('genera v1 y v2 en R2, descarga ZIP privada auditada actualiza a DESCARGADO y bloquea a LECTOR (403)', async () => {
    await expectError(
      await call('/governance/gestoria/packages', {
        method: 'POST',
        cookie: lectorCookie,
        body: { periodoContableId: 'per-2026-09' },
      }),
      403,
    );

    const v1Res = await call('/governance/gestoria/packages', {
      method: 'POST',
      cookie: adminCookie,
      body: { periodoContableId: 'per-2026-09', formato: 'ZIP_COMPLETO' },
    });
    expect(v1Res.status).toBe(201);
    const v1 = GestoriaPackageResponseSchema.parse(await v1Res.json()).package;
    expect(v1.version).toBe(1);
    expect(v1.r2Key).toBe('gestoria/per-2026-09/v1.zip');
    expect(await env.STORAGE.head(v1.r2Key)).not.toBeNull();

    const v2Res = await call('/governance/gestoria/packages', {
      method: 'POST',
      cookie: adminCookie,
      body: { periodoContableId: 'per-2026-09', formato: 'ZIP_COMPLETO' },
    });
    expect(v2Res.status).toBe(201);
    const v2 = GestoriaPackageResponseSchema.parse(await v2Res.json()).package;
    expect(v2.version).toBe(2);
    expect(v2.r2Key).toBe('gestoria/per-2026-09/v2.zip');

    // Descarga privada autenticada
    const dlRes = await call(`/governance/gestoria/packages/${v1.id}/download`, { cookie: adminCookie });
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('Content-Type')).toBe('application/zip');
    const zipBytes = new Uint8Array(await dlRes.arrayBuffer());
    expect(zipBytes[0]).toBe(0x50); // 'P'
    expect(zipBytes[1]).toBe(0x4b); // 'K'

    // Estado actualizado a DESCARGADO y auditado
    const row = await env.DB.prepare('SELECT estado FROM paquetes_exportacion_gestoria WHERE id = ?')
      .bind(v1.id)
      .first<{ estado: string }>();
    expect(row?.estado).toBe('DESCARGADO');

    const audit = await env.DB.prepare(
      "SELECT COUNT(*) AS c FROM registros_auditoria WHERE accion = 'GESTORIA_PACKAGE_DOWNLOADED' AND entidad_id = ?",
    )
      .bind(v1.id)
      .first<{ c: number }>();
    expect(audit?.c).toBeGreaterThanOrEqual(1);
  });
});

/* ================================================================================================
 * 4. Importación CSV de Clientes y Facturas MIGRADA (FR-70, FR-71, NFR-43, RB-19, RB-26)
 * ============================================================================================== */
describe('SLICE-12 (4) — Importación CSV de Clientes y Facturas MIGRADA', () => {
  it('preview + commit CSV aísla errores, omite duplicados y respeta Idempotency-Key (200 replay)', async () => {
    const csvText = [
      'nombre,sector,ciudad,paisComercial,idFiscal,razonSocial,direccionFiscal,ciudadFiscal,paisFiscal,divisa,contactoNombre,contactoEmail',
      'Nueva Energia A,Energia,Malaga,ES,B-77000101,Nueva Energia A S.L.,Calle Sol 1,Malaga,ES,EUR,Clara,clara@nuevaa.example',
      'Duplicada Norte,Energia,Malaga,ES,B-29000101,Duplicada Norte S.L.,Calle Dup 2,Malaga,ES,EUR,Bob,bob@dup.example',
      'Erronea Sin NIF,Servicios,Madrid,ES,,Erronea S.L.,Calle Err 3,Madrid,ES,EUR,,',
    ].join('\n');

    const prevRes = await call('/governance/imports/clients/preview', {
      method: 'POST',
      cookie: adminCookie,
      body: { nombreArchivo: 'lote_mixto.csv', csvText },
    });
    expect(prevRes.status).toBe(200);
    const preview = ClientsCsvPreviewResponseSchema.parse(await prevRes.json());
    expect(preview.filasValidas).toBe(1);
    expect(preview.filasDuplicadas).toBe(1);
    expect(preview.filasErroneas).toBe(1);

    const idemKey = 'csv-commit-idempotent-001';
    const commitRes = await call('/governance/imports/clients/commit', {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: { nombreArchivo: 'lote_mixto.csv', csvText, skipDuplicates: true, confirmacionExplicita: true },
    });
    expect(commitRes.status).toBe(201);
    const commitBody = ClientsCsvCommitResponseSchema.parse(await commitRes.json());
    expect(commitBody.batch.filasImportadas).toBe(1);
    expect(commitBody.batch.filasOmitidas).toBe(1);
    expect(commitBody.batch.filasErroneas).toBe(1);
    expect(commitBody.clientesCreados).toHaveLength(1);

    // Reenvío idempotente -> 200 + Idempotency-Replayed: true
    const replayRes = await call('/governance/imports/clients/commit', {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: { nombreArchivo: 'lote_mixto.csv', csvText, skipDuplicates: true, confirmacionExplicita: true },
    });
    expect(replayRes.status).toBe(200);
    expect(replayRes.headers.get('Idempotency-Replayed')).toBe('true');
  });

  it('importación de factura MIGRADA con PDF no altera series ni genera envíos, almacena PDF privado, 409 duplicado, 422 no-PDF', async () => {
    const serieBefore = (
      await env.DB.prepare("SELECT ultimo_numero FROM series_numeracion WHERE tipo_documento = 'FACTURA' AND anio = 2026 AND activa = 1").first<{
        ultimo_numero: number;
      }>()
    )?.ultimo_numero;
    const deliveriesBefore = (await env.DB.prepare('SELECT COUNT(*) AS c FROM registros_envio').first<{ c: number }>())?.c ?? 0;

    // Archivo no-PDF -> 422
    const badPdfRes = await call('/governance/imports/migrated-invoices', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        clienteId: SEED_CLIENTS.NORTE_SOLAR,
        numeroFacturaExterno: 'LEGACY-BADPDF-01',
        fechaEmision: '2026-10-15',
        fechaVencimiento: '2026-11-15',
        estado: 'PAGADA',
        divisa: 'EUR',
        lineas: [{ descripcion: 'Concepto', cantidadX100: 100, precioUnitarioCents: 10_000, descuentoBps: 0, impuestoBps: 2100 }],
        pdfBase64: btoa('NOT A PDF FILE'),
      },
    });
    await expectError(badPdfRes, 422);

    // Importación válida con PDF real
    const validPdfBase64 = await makeValidPdfBase64();
    const okRes = await call('/governance/imports/migrated-invoices', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        clienteId: SEED_CLIENTS.NORTE_SOLAR,
        numeroFacturaExterno: 'LEGACY-2025-9001',
        fechaEmision: '2026-10-15',
        fechaVencimiento: '2026-11-15',
        estado: 'EMITIDA',
        divisa: 'EUR',
        lineas: [{ descripcion: 'Servicio histórico', cantidadX100: 100, precioUnitarioCents: 20_000, descuentoBps: 0, impuestoBps: 2100 }],
        pdfBase64: validPdfBase64,
        pdfNombreOriginal: 'legacy_9001.pdf',
      },
    });
    expect(okRes.status).toBe(201);
    const mig = ImportMigratedInvoiceResponseSchema.parse(await okRes.json());
    expect(mig.tipo).toBe('MIGRADA');
    expect(mig.numeroFactura).toBe('LEGACY-2025-9001');
    expect(mig.importeTotalCents).toBe(24_200);
    expect(mig.saldoPendienteCents).toBe(24_200);
    expect(mig.pdfDocumentId).toBeTruthy();

    // No consumió serie ni creó envíos (RB-26)
    const serieAfter = (
      await env.DB.prepare("SELECT ultimo_numero FROM series_numeracion WHERE tipo_documento = 'FACTURA' AND anio = 2026 AND activa = 1").first<{
        ultimo_numero: number;
      }>()
    )?.ultimo_numero;
    const deliveriesAfter = (await env.DB.prepare('SELECT COUNT(*) AS c FROM registros_envio').first<{ c: number }>())?.c ?? 0;
    expect(serieAfter).toBe(serieBefore);
    expect(deliveriesAfter).toBe(deliveriesBefore);

    const invRow = await env.DB.prepare('SELECT tipo, serie_numeracion_id FROM facturas WHERE id = ?')
      .bind(mig.invoiceId)
      .first<{ tipo: string; serie_numeracion_id: string | null }>();
    expect(invRow?.tipo).toBe('MIGRADA');
    expect(invRow?.serie_numeracion_id).toBeNull();

    // Descarga del PDF inmutable vía SecureDocumentProxy
    const docDl = await call(`/documents/${mig.pdfDocumentId}/download`, { cookie: adminCookie });
    expect(docDl.status).toBe(200);
    expect(docDl.headers.get('Content-Type')).toBe('application/pdf');

    // Mismo número externo -> 409 Conflict
    const dupRes = await call('/governance/imports/migrated-invoices', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        clienteId: SEED_CLIENTS.NORTE_SOLAR,
        numeroFacturaExterno: 'LEGACY-2025-9001',
        fechaEmision: '2026-10-16',
        fechaVencimiento: '2026-11-16',
        estado: 'PAGADA',
        divisa: 'EUR',
        lineas: [{ descripcion: 'Duplicada', cantidadX100: 100, precioUnitarioCents: 10_000, descuentoBps: 0, impuestoBps: 2100 }],
      },
    });
    await expectError(dupRes, 409);
  });
});

/* ================================================================================================
 * 5. RGPD / Anonimización (RB-10, RB-28, Q-08, CU-54)
 * ============================================================================================== */
describe('SLICE-12 (5) — RGPD / Anonimización (CU-54, RB-10, RB-28, Q-08)', () => {
  it('CONTACTO_EN_CLIENTE multi-empresa preserva PersonaContacto en empresa B y desactiva solo vínculo en empresa A', async () => {
    // gdpr-demo-01 del seed: Marta en HELVETIA (también vinculada a NORTE_SOLAR)
    const impactRes = await call('/governance/gdpr/requests/gdpr-demo-01/impact', { cookie: adminCookie });
    expect(impactRes.status).toBe(200);
    const impact = GdprImpactAnalysisDtoSchema.parse(await impactRes.json());
    expect(impact.vinculosAjenosPreservados).toBe(1);
    expect(impact.anonymizeGlobalContact).toBe(false);

    const execRes = await call('/governance/gdpr/requests/gdpr-demo-01/execute', {
      method: 'POST',
      cookie: adminCookie,
      body: { version: 1, comentariosResolucion: 'Ejecución CU-54 preservando vínculo en Norte Solar', confirmacionExplicita: true },
    });
    expect(execRes.status).toBe(200);
    const executed = GdprRequestResponseSchema.parse(await execRes.json()).request;
    expect(executed.estado).toBe('EJECUTADA');
    expect(executed.vinculosAjenosPreservados).toBe(1);

    // Vínculo en HELVETIA desactivado, vínculo en NORTE_SOLAR y ficha global de Marta intactos
    const linkHelvetia = await env.DB.prepare(
      'SELECT activo FROM clientes_contactos WHERE cliente_id = ? AND persona_contacto_id = ?',
    )
      .bind(SEED_CLIENTS.HELVETIA, SEED_CONTACTS.MARTA)
      .first<{ activo: number }>();
    const linkNorte = await env.DB.prepare(
      'SELECT activo FROM clientes_contactos WHERE cliente_id = ? AND persona_contacto_id = ?',
    )
      .bind(SEED_CLIENTS.NORTE_SOLAR, SEED_CONTACTS.MARTA)
      .first<{ activo: number }>();
    const marta = await env.DB.prepare('SELECT nombre, email, activo FROM personas_contacto WHERE id = ?')
      .bind(SEED_CONTACTS.MARTA)
      .first<{ nombre: string; email: string; activo: number }>();

    expect(linkHelvetia?.activo).toBe(0);
    expect(linkNorte?.activo).toBe(1);
    expect(marta?.activo).toBe(1);
    expect(marta?.email).toBe('marta.roldan@nortesolar.example');
  });

  it('CLIENTE con deuda pendiente detiene suscripción, conserva mínimo fiscal y preserva facturas/auditoría; sin deuda anonimiza ficha completa', async () => {
    const auditsBefore = (await env.DB.prepare('SELECT COUNT(*) AS c FROM registros_auditoria').first<{ c: number }>())?.c ?? 0;

    // 1. Cliente con deuda pendiente (NORTE_SOLAR tiene factura EMITIDA/VENCIDA y suscripción ACTIVA)
    const reqDebt = GdprRequestResponseSchema.parse(
      await (
        await call('/governance/gdpr/requests', {
          method: 'POST',
          cookie: adminCookie,
          body: {
            alcance: 'CLIENTE',
            clienteId: SEED_CLIENTS.NORTE_SOLAR,
            documentoSolicitud: 'RGPD-DEBT-01',
            motivo: 'Solicitud de supresión de empresa con deuda pendiente',
          },
        })
      ).json(),
    ).request;

    const execDebt = GdprRequestResponseSchema.parse(
      await (
        await call(`/governance/gdpr/requests/${reqDebt.id}/execute`, {
          method: 'POST',
          cookie: adminCookie,
          body: { version: 1, comentariosResolucion: 'Conservación mínima fiscal por deuda', confirmacionExplicita: true },
        })
      ).json(),
    ).request;
    expect(execDebt.datosMinimosRecobroConservados).toBe(true);
    expect(execDebt.suscripcionesDetenidas).toBeGreaterThanOrEqual(1);

    const subStatus = await env.DB.prepare("SELECT estado FROM suscripciones WHERE id = '52000000-0000-4000-8000-000000000001'").first<{
      estado: string;
    }>();
    expect(subStatus?.estado).toBe('CANCELADA');

    // 2. Cliente sin deuda (VIENTO_SUR)
    const reqClean = GdprRequestResponseSchema.parse(
      await (
        await call('/governance/gdpr/requests', {
          method: 'POST',
          cookie: adminCookie,
          body: {
            alcance: 'CLIENTE',
            clienteId: SEED_CLIENTS.VIENTO_SUR,
            documentoSolicitud: 'RGPD-CLEAN-01',
            motivo: 'Solicitud de supresión de cliente histórico sin deuda',
          },
        })
      ).json(),
    ).request;

    const execClean = GdprRequestResponseSchema.parse(
      await (
        await call(`/governance/gdpr/requests/${reqClean.id}/execute`, {
          method: 'POST',
          cookie: adminCookie,
          body: { version: 1, comentariosResolucion: 'Anonimización operativa completa sin deuda', confirmacionExplicita: true },
        })
      ).json(),
    ).request;
    expect(execClean.datosMinimosRecobroConservados).toBe(false);

    const vientoRow = await env.DB.prepare('SELECT nombre, estado FROM clientes WHERE id = ?')
      .bind(SEED_CLIENTS.VIENTO_SUR)
      .first<{ nombre: string; estado: string }>();
    expect(vientoRow?.nombre).toContain('Cliente Anonimizado');
    expect(vientoRow?.estado).toBe('INACTIVO');

    // Registros de auditoría estrictamente crecientes (nunca borrados)
    const auditsAfter = (await env.DB.prepare('SELECT COUNT(*) AS c FROM registros_auditoria').first<{ c: number }>())?.c ?? 0;
    expect(auditsAfter).toBeGreaterThan(auditsBefore);
  });

  it('LECTOR puede crear solicitud sobre su cartera (201), recibe 403 fuera de cartera y 403 al ejecutar', async () => {
    const okOwn = await call('/governance/gdpr/requests', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        alcance: 'CLIENTE',
        clienteId: SEED_CLIENTS.ALBA,
        documentoSolicitud: 'RGPD-LECTOR-01',
        motivo: 'Solicitud recibida por gestor de cartera Alba Logística',
      },
    });
    expect(okOwn.status).toBe(201);
    const req = GdprRequestResponseSchema.parse(await okOwn.json()).request;

    // Cliente fuera de cartera de Lucía (HELVETIA pertenece a Javier) -> 403
    await expectError(
      await call('/governance/gdpr/requests', {
        method: 'POST',
        cookie: lectorCookie,
        body: {
          alcance: 'CLIENTE',
          clienteId: SEED_CLIENTS.HELVETIA,
          documentoSolicitud: 'RGPD-LECTOR-02',
          motivo: 'Intento sobre cliente fuera de cartera asignada',
        },
      }),
      403,
    );

    // LECTOR no puede ejecutarla -> 403
    await expectError(
      await call(`/governance/gdpr/requests/${req.id}/execute`, {
        method: 'POST',
        cookie: lectorCookie,
        body: { version: 1, comentariosResolucion: 'Intento de ejecución por Lector', confirmacionExplicita: true },
      }),
      403,
    );
  });
});

/* ================================================================================================
 * 6. Copias de Seguridad y Panel de Salud (FR-15, FR-76, FR-91)
 * ============================================================================================== */
describe('SLICE-12 (6) — Copias de Seguridad y Panel de Salud (FR-15, FR-76, FR-91)', () => {
  it('ADMINISTRADOR recibe 403; SUPERADMIN genera, descarga, verifica dry-run, idempotencia y actualiza health-panel', async () => {
    await expectError(await call('/governance/backups', { cookie: adminCookie }), 403);
    await expectError(await call('/governance/backups/run', { method: 'POST', cookie: adminCookie }), 403);

    const idemKey = 'backup-manual-idempotent-001';
    const runRes = await call('/governance/backups/run', {
      method: 'POST',
      cookie: superadminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: { fechaNegocio: '2026-12-11' },
    });
    expect(runRes.status).toBe(201);
    const runBody = RunBackupResponseSchema.parse(await runRes.json());
    expect(runBody.alreadyCompleted).toBe(false);
    expect(runBody.backup.estado).toBe('COMPLETADA');
    expect(runBody.backup.r2Key).toMatch(/^backups\//);

    // Idempotencia: misma clave no duplica backup
    const replayRes = await call('/governance/backups/run', {
      method: 'POST',
      cookie: superadminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: { fechaNegocio: '2026-12-11' },
    });
    expect(replayRes.status).toBe(200);
    const replayBody = RunBackupResponseSchema.parse(await replayRes.json());
    expect(replayBody.alreadyCompleted).toBe(true);
    expect(replayBody.backup.id).toBe(runBody.backup.id);

    // Descarga del .json.gz
    const dlRes = await call(`/governance/backups/${runBody.backup.id}/download`, { cookie: superadminCookie });
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('Content-Type')).toBe('application/gzip');
    const gzBytes = new Uint8Array(await dlRes.arrayBuffer());
    expect(gzBytes[0]).toBe(0x1f); // gzip magic
    expect(gzBytes[1]).toBe(0x8b);

    // Verificación dry-run de restauración
    const verifyRes = await call(`/governance/backups/${runBody.backup.id}/verify-restore`, {
      method: 'POST',
      cookie: superadminCookie,
    });
    expect(verifyRes.status).toBe(200);
    const verify = VerifyBackupRestoreResponseSchema.parse(await verifyRes.json());
    expect(verify.checksumValid).toBe(true);
    expect(verify.totalTablas).toBeGreaterThan(20);
    expect(verify.totalRegistros).toBeGreaterThan(0);

    // Panel de salud refleja la copia real (FR-91)
    const healthRes = await call('/system/health-panel', { cookie: adminCookie });
    expect(healthRes.status).toBe(200);
    const health = SystemHealthPanelResponseSchema.parse(await healthRes.json());
    expect(health.copiaSeguridad.disponible).toBe(true);
    expect(health.copiaSeguridad.ultimaCopia?.id).toBe(runBody.backup.id);
  });
});

/* ================================================================================================
 * 7. API Externa Autenticada (/api/v1/external/*, FR-55, FR-90)
 * ============================================================================================== */
describe('SLICE-12 (7) — API Externa Autenticada (/api/v1/external/*)', () => {
  it('rechaza sin clave/inválida/revocada (401) y sin scope (403); consulta deuda, baja idempotente y concilia cobro', async () => {
    // Sin clave o clave inválida -> 401
    await expectError(await call(`/external/clients/${SEED_CLIENTS.NORTE_SOLAR}/debt`), 401);
    await expectError(
      await call(`/external/clients/${SEED_CLIENTS.NORTE_SOLAR}/debt`, {
        headers: { Authorization: 'Bearer invh_ext_invalid_key_000000000000' },
      }),
      401,
    );

    // Crear clave solo con scope debt:read
    const createdClientRes = await call('/governance/api-clients', {
      method: 'POST',
      cookie: superadminCookie,
      body: { nombre: 'Cliente Solo Lectura Deuda', scopes: ['debt:read'] },
    });
    expect(createdClientRes.status).toBe(201);
    const createdClient = CreateApiClientResponseSchema.parse(await createdClientRes.json());
    expect(createdClient.plainApiKey).toMatch(/^invh_ext_/);

    // Con scope debt:read puede consultar deuda (200)
    const debtRes = await call(`/external/clients/${SEED_CLIENTS.NORTE_SOLAR}/debt`, {
      headers: { Authorization: `Bearer ${createdClient.plainApiKey}` },
    });
    expect(debtRes.status).toBe(200);
    const debt = ExternalClientDebtResponseSchema.parse(await debtRes.json());
    expect(debt.clientId).toBe(SEED_CLIENTS.NORTE_SOLAR);
    expect(debt.totalDeudaMonedaBaseCents).toBeGreaterThan(0);
    expect(debt.pendingInvoicesCount).toBeGreaterThan(0);
    // Deuda exacta al céntimo frente a D1 (saldo convertido con la tasa congelada de cada factura).
    const debtRows = await env.DB.prepare(
      `SELECT id, divisa, saldo_pendiente_cents AS saldo, tasa_cambio_micros_snapshot AS tasa
         FROM facturas
        WHERE cliente_id = ? AND estado IN ('EMITIDA', 'VENCIDA') AND saldo_pendiente_cents > 0`,
    )
      .bind(SEED_CLIENTS.NORTE_SOLAR)
      .all<{ id: string; divisa: string; saldo: number; tasa: number }>();
    expect(debt.pendingInvoicesCount).toBe(debtRows.results.length);
    const expectedById = new Map(
      debtRows.results.map((r) => [r.id, r.divisa === debt.monedaBase ? r.saldo : Math.round((r.saldo * r.tasa) / 1_000_000)]),
    );
    for (const f of debt.facturasPendientes) {
      expect(f.saldoPendienteMonedaBaseCents).toBe(expectedById.get(f.id));
    }
    expect(debt.totalDeudaMonedaBaseCents).toBe([...expectedById.values()].reduce((a, b) => a + b, 0));

    // Sin scope cancellations:write -> 403
    await expectError(
      await call(`/external/clients/${SEED_CLIENTS.NORTE_SOLAR}/cancellation-requests`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${createdClient.plainApiKey}`,
          'Idempotency-Key': 'ext-cancel-scope-test',
        },
        body: { fechaBajaEfectiva: '2026-12-31', motivo: 'Prueba de scope insuficiente' },
      }),
      403,
    );

    // Revocar clave y comprobar que inmediatamente responde 401
    const revokeRes = await call(`/governance/api-clients/${createdClient.apiClient.id}/revoke`, {
      method: 'POST',
      cookie: superadminCookie,
      body: { motivo: 'Fin de prueba de rotación', confirmacionExplicita: true },
    });
    expect(revokeRes.status).toBe(200);
    await expectError(
      await call(`/external/clients/${SEED_CLIENTS.NORTE_SOLAR}/debt`, {
        headers: { Authorization: `Bearer ${createdClient.plainApiKey}` },
      }),
      401,
    );

    // cancellation-requests sin Idempotency-Key -> 400
    await expectError(
      await call(`/external/clients/${SEED_CLIENTS.NORTE_SOLAR}/cancellation-requests`, {
        method: 'POST',
        headers: { 'X-API-Key': DEMO_API_KEY },
        body: { fechaBajaEfectiva: '2026-12-31', motivo: 'Baja sin clave de idempotencia' },
      }),
      400,
    );

    // Asegurar estado activo de la suscripción de NORTE_SOLAR (aislado del test RGPD previo)
    await env.DB.prepare("UPDATE suscripciones SET estado = 'ACTIVA', fecha_baja_efectiva = NULL WHERE id = '52000000-0000-4000-8000-000000000001'").run();

    // cancellation-requests con Idempotency-Key -> 201, cancela suscripción, conserva deuda previa (RB-06, RB-18)
    const cancelKey = 'ext-cancel-norte-001';
    const cancelRes = await call(`/external/clients/${SEED_CLIENTS.NORTE_SOLAR}/cancellation-requests`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${DEMO_API_KEY}`, 'Idempotency-Key': cancelKey },
      body: { fechaBajaEfectiva: '2026-12-31', motivo: 'Solicitud de baja desde portal externo' },
    });
    expect(cancelRes.status).toBe(201);
    const cancelBody = ExternalCancellationResponseSchema.parse(await cancelRes.json());
    expect(cancelBody.clientState).toBe('BAJA_SOLICITADA');
    expect(cancelBody.cancelledSubscriptionsCount).toBeGreaterThanOrEqual(1);
    expect(cancelBody.pendingDebtMonedaBaseCents).toBe(debt.totalDeudaMonedaBaseCents);

    // Replay idempotente -> 200
    const cancelReplay = await call(`/external/clients/${SEED_CLIENTS.NORTE_SOLAR}/cancellation-requests`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${DEMO_API_KEY}`, 'Idempotency-Key': cancelKey },
      body: { fechaBajaEfectiva: '2026-12-31', motivo: 'Solicitud de baja desde portal externo' },
    });
    expect(cancelReplay.status).toBe(200);
    expect(cancelReplay.headers.get('Idempotency-Replayed')).toBe('true');

    // POST /api/v1/external/events (PAYMENT_NOTIFICATION) concilia automáticamente vía ConciliacionFacade
    const targetInvoice = debt.facturasPendientes[0]!;
    const payEventRes = await call('/external/events', {
      method: 'POST',
      headers: { 'X-API-Key': DEMO_API_KEY, 'Idempotency-Key': 'ext-event-payment-001' },
      body: {
        tipoEvento: 'PAYMENT_NOTIFICATION',
        provider: 'BANK_TRANSFER',
        referenciaTransaccion: 'EXT-SEPA-2026-991',
        fechaCobro: '2026-12-10',
        importeCents: targetInvoice.saldoPendienteCents,
        divisa: targetInvoice.divisa,
        ...(targetInvoice.numeroFactura ? { referenciaFactura: targetInvoice.numeroFactura } : {}),
        concepto: `Transferencia factura ${targetInvoice.numeroFactura ?? targetInvoice.id}`,
      },
    });
    expect(payEventRes.status).toBe(201);
    const payEventBody = ExternalEventResponseSchema.parse(await payEventRes.json());
    expect(payEventBody.procesado).toBe(true);
    expect(payEventBody.resultado['decision']).toBe('EXACT_MATCH');
    expect(payEventBody.resultado['estado']).toBe('CONCILIADO');
  });
});

/* ================================================================================================
 * 8. Regresiones de la auditoría /check-slice 12 (idempotencia, carreras, atomicidad y cartera)
 * ============================================================================================== */
describe('SLICE-12 (8) — Robustez: reintentos, concurrencia, atomicidad y alcance', () => {
  async function insertBackupAttempt(id: string, clave: string, estado: 'FALLIDA' | 'EN_PROGRESO', updatedAt: string) {
    await env.DB.prepare(
      `INSERT INTO copias_seguridad
         (id, origen, clave_idempotencia, fecha_negocio, fecha_generacion, estado, retencion_dias, expires_at, error_detalle, created_at, updated_at)
       VALUES (?, 'MANUAL', ?, '2026-12-11', ?, ?, 30, '2027-01-10T00:00:00.000Z', ?, ?, ?)`,
    )
      .bind(id, clave, updatedAt, estado, estado === 'FALLIDA' ? 'Fallo simulado de R2' : null, updatedAt, updatedAt)
      .run();
  }

  it('una copia FALLIDA se reintenta con la misma Idempotency-Key (201, mismo registro) y una EN_PROGRESO reciente devuelve 409', async () => {
    const failedId = 'bk-failed-retry-0001';
    await insertBackupAttempt(failedId, 'MANUAL:backup-retry-after-fail', 'FALLIDA', '2026-12-11T01:00:00.000Z');

    const retryRes = await call('/governance/backups/run', {
      method: 'POST',
      cookie: superadminCookie,
      headers: { 'Idempotency-Key': 'backup-retry-after-fail' },
      body: { fechaNegocio: '2026-12-11' },
    });
    expect(retryRes.status).toBe(201);
    const retried = RunBackupResponseSchema.parse(await retryRes.json());
    expect(retried.backup.id).toBe(failedId);
    expect(retried.backup.estado).toBe('COMPLETADA');
    expect(retried.backup.r2Key).not.toBeNull();
    expect(await env.STORAGE.head(retried.backup.r2Key ?? '')).not.toBeNull();

    // Reenvío tras completar: replay idempotente sin duplicar
    const replayRes = await call('/governance/backups/run', {
      method: 'POST',
      cookie: superadminCookie,
      headers: { 'Idempotency-Key': 'backup-retry-after-fail' },
      body: { fechaNegocio: '2026-12-11' },
    });
    expect(replayRes.status).toBe(200);
    expect(RunBackupResponseSchema.parse(await replayRes.json()).alreadyCompleted).toBe(true);
    const count = await env.DB.prepare("SELECT COUNT(*) AS c FROM copias_seguridad WHERE clave_idempotencia = 'MANUAL:backup-retry-after-fail'")
      .first<{ c: number }>();
    expect(count?.c).toBe(1);

    // Intento EN_PROGRESO reciente (otra ejecución en curso) -> 409 sin tocarlo
    await insertBackupAttempt('bk-running-0001', 'MANUAL:backup-running-now', 'EN_PROGRESO', new Date().toISOString());
    const busy = await expectError(
      await call('/governance/backups/run', {
        method: 'POST',
        cookie: superadminCookie,
        headers: { 'Idempotency-Key': 'backup-running-now' },
        body: { fechaNegocio: '2026-12-11' },
      }),
      409,
    );
    expect(busy.details).toMatchObject({ conflictType: 'BACKUP_IN_PROGRESS' });

    // Intento EN_PROGRESO abandonado (> 15 min sin actividad) -> se reanuda
    await insertBackupAttempt('bk-stale-0001', 'MANUAL:backup-stale-attempt', 'EN_PROGRESO', '2026-01-01T00:00:00.000Z');
    const staleRes = await call('/governance/backups/run', {
      method: 'POST',
      cookie: superadminCookie,
      headers: { 'Idempotency-Key': 'backup-stale-attempt' },
      body: { fechaNegocio: '2026-12-11' },
    });
    expect(staleRes.status).toBe(201);
    expect(RunBackupResponseSchema.parse(await staleRes.json()).backup.id).toBe('bk-stale-0001');
  });

  it('generaciones concurrentes de gestoría nunca sobrescriben un ZIP: versiones únicas y SHA-256 de D1 = objeto R2; PENDIENTE no se descarga', async () => {
    const responses = await Promise.all(
      [1, 2, 3].map(() =>
        call('/governance/gestoria/packages', {
          method: 'POST',
          cookie: adminCookie,
          body: { periodoContableId: 'per-2026-09', formato: 'ZIP_CSV' },
        }),
      ),
    );
    for (const res of responses) expect([201, 409]).toContain(res.status);
    const created = await Promise.all(
      responses.filter((r) => r.status === 201).map(async (r) => GestoriaPackageResponseSchema.parse(await r.json()).package),
    );
    expect(created.length).toBeGreaterThanOrEqual(1);
    expect(new Set(created.map((p) => p.version)).size).toBe(created.length);

    const rows = await env.DB.prepare(
      "SELECT id, version, r2_key AS r2Key, sha256, estado FROM paquetes_exportacion_gestoria WHERE periodo_contable_id = 'per-2026-09'",
    ).all<{ id: string; version: number; r2Key: string; sha256: string; estado: string }>();
    // Los perdedores de la carrera no dejan filas huérfanas: cada fila nueva corresponde a una respuesta 201.
    const createdIds = new Set(created.map((p) => p.id));
    const createdVersions = new Set(created.map((p) => p.version));
    for (const row of rows.results) {
      if (createdVersions.has(row.version)) expect(createdIds.has(row.id)).toBe(true);
    }
    expect(new Set(rows.results.map((r) => r.version)).size).toBe(rows.results.length);
    for (const row of rows.results) {
      expect(['GENERADO', 'DESCARGADO']).toContain(row.estado);
      const obj = await env.STORAGE.head(row.r2Key);
      expect(obj?.customMetadata?.['sha256']).toBe(row.sha256);
    }

    // Una reserva PENDIENTE (o en ERROR) no es descargable (422) y no se marca como DESCARGADO.
    await env.DB.prepare(
      `INSERT INTO paquetes_exportacion_gestoria
         (id, periodo_contable_id, version, periodo_inicio, periodo_fin, formato, estado, nombre_archivo, r2_key,
          tamano_bytes, sha256, manifiesto_json, generado_por_usuario_id, fecha_generacion, created_at)
       VALUES ('pkg-pending-0001', 'per-2026-09', 99, '2026-09-01', '2026-09-30', 'ZIP_CSV', 'PENDIENTE', 'p.zip',
               'gestoria/per-2026-09/v99.zip', 0, ?, '{}', '00000000-0000-4000-8000-000000000002', '2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z')`,
    )
      .bind('0'.repeat(64))
      .run();
    const notReady = await expectError(
      await call('/governance/gestoria/packages/pkg-pending-0001/download', { cookie: adminCookie }),
      422,
    );
    expect(notReady.details).toMatchObject({ rule: 'GESTORIA_PACKAGE_NOT_READY' });
  });

  it('RGPD: una persona de contacto no vinculada al cliente se rechaza (422) y no permite anonimizar contactos ajenos a la cartera', async () => {
    const foreign = await env.DB.prepare(
      `SELECT persona_contacto_id AS id FROM clientes_contactos
        WHERE cliente_id = ?
          AND persona_contacto_id NOT IN (SELECT persona_contacto_id FROM clientes_contactos WHERE cliente_id = ?)
        LIMIT 1`,
    )
      .bind(SEED_CLIENTS.HELVETIA, SEED_CLIENTS.NORTE_SOLAR)
      .first<{ id: string }>();
    expect(foreign?.id).toBeTruthy();
    const foreignContactId = foreign?.id ?? '';

    for (const cookie of [lectorCookie, adminCookie]) {
      const err = await expectError(
        await call('/governance/gdpr/requests', {
          method: 'POST',
          cookie,
          body: {
            alcance: 'CONTACTO_GLOBAL',
            clienteId: SEED_CLIENTS.NORTE_SOLAR,
            personaContactoId: foreignContactId,
            documentoSolicitud: 'RGPD-TEST-FOREIGN',
            motivo: 'Intento de anonimizar un contacto de otra empresa',
          },
        }),
        422,
      );
      expect(err.details).toMatchObject({ rule: 'CONTACT_NOT_LINKED_TO_CLIENT' });
    }
    const created = await env.DB.prepare(
      "SELECT COUNT(*) AS c FROM solicitudes_anonimizacion WHERE documento_solicitud = 'RGPD-TEST-FOREIGN'",
    ).first<{ c: number }>();
    expect(created?.c).toBe(0);
  });

  it('RGPD: una ejecución con versión obsoleta no aplica ningún efecto (transacción con guarda única)', async () => {
    const link = await env.DB.prepare(
      'SELECT persona_contacto_id AS id FROM clientes_contactos WHERE cliente_id = ? AND activo = 1 LIMIT 1',
    )
      .bind(SEED_CLIENTS.ALBA)
      .first<{ id: string }>();
    expect(link?.id).toBeTruthy();
    const contactId = link?.id ?? '';

    const createRes = await call('/governance/gdpr/requests', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        alcance: 'CONTACTO_EN_CLIENTE',
        clienteId: SEED_CLIENTS.ALBA,
        personaContactoId: contactId,
        documentoSolicitud: 'RGPD-TEST-STALE',
        motivo: 'Solicitud para comprobar la guarda de versión',
      },
    });
    expect(createRes.status).toBe(201);
    const request = GdprRequestResponseSchema.parse(await createRes.json()).request;

    await expectError(
      await call(`/governance/gdpr/requests/${request.id}/execute`, {
        method: 'POST',
        cookie: adminCookie,
        body: { version: request.version + 5, comentariosResolucion: 'Versión obsoleta', confirmacionExplicita: true },
      }),
      409,
    );
    const after = await env.DB.prepare('SELECT activo FROM clientes_contactos WHERE cliente_id = ? AND persona_contacto_id = ?')
      .bind(SEED_CLIENTS.ALBA, contactId)
      .first<{ activo: number }>();
    expect(after?.activo).toBe(1);
    const persona = await env.DB.prepare('SELECT fecha_anonimizacion AS f FROM personas_contacto WHERE id = ?')
      .bind(contactId)
      .first<{ f: string | null }>();
    expect(persona?.f).toBeNull();
    const req = await env.DB.prepare('SELECT estado, version FROM solicitudes_anonimizacion WHERE id = ?')
      .bind(request.id)
      .first<{ estado: string; version: number }>();
    expect(req).toMatchObject({ estado: 'SOLICITADA', version: request.version });

    // Con la versión correcta la transacción completa se aplica de una vez.
    const okRes = await call(`/governance/gdpr/requests/${request.id}/execute`, {
      method: 'POST',
      cookie: adminCookie,
      body: { version: request.version, comentariosResolucion: 'Ejecución confirmada', confirmacionExplicita: true },
    });
    expect(okRes.status).toBe(200);
    const linkAfter = await env.DB.prepare('SELECT activo FROM clientes_contactos WHERE cliente_id = ? AND persona_contacto_id = ?')
      .bind(SEED_CLIENTS.ALBA, contactId)
      .first<{ activo: number }>();
    expect(linkAfter?.activo).toBe(0);
  });

  it('API externa: la idempotencia se aísla por clave API y la auditoría identifica el origen técnico', async () => {
    const mkClient = async (nombre: string) => {
      const res = await call('/governance/api-clients', {
        method: 'POST',
        cookie: superadminCookie,
        body: { nombre, scopes: ['cancellations:write', 'debt:read'] },
      });
      expect(res.status).toBe(201);
      return CreateApiClientResponseSchema.parse(await res.json());
    };
    const a = await mkClient('Integración A');
    const b = await mkClient('Integración B');
    const sharedKey = 'ext-shared-key-0001';

    const resA = await call(`/external/clients/${SEED_CLIENTS.NORTE_SOLAR}/cancellation-requests`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${a.plainApiKey}`, 'Idempotency-Key': sharedKey },
      body: { fechaBajaEfectiva: '2026-12-31', motivo: 'Baja solicitada desde integración A' },
    });
    expect(resA.status).toBe(201);

    // Misma clave de idempotencia desde OTRA clave API con otro payload: no es un replay ni un 409 de reuso.
    const resB = await call(`/external/clients/${SEED_CLIENTS.ALBA}/cancellation-requests`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${b.plainApiKey}`, 'Idempotency-Key': sharedKey },
      body: { fechaBajaEfectiva: '2026-12-31', motivo: 'Baja solicitada desde integración B' },
    });
    expect(resB.status).toBe(201);
    expect(resB.headers.get('Idempotency-Replayed')).toBeNull();
    expect(ExternalCancellationResponseSchema.parse(await resB.json()).clientId).toBe(SEED_CLIENTS.ALBA);

    const audit = await env.DB.prepare(
      "SELECT actor_email AS email, request_id AS requestId FROM registros_auditoria WHERE accion = 'EXTERNAL_API_CANCELLATION_REQUESTED' AND entidad_id = ?",
    )
      .bind(SEED_CLIENTS.ALBA)
      .first<{ email: string; requestId: string }>();
    expect(audit?.email).toMatch(/^api-externa\..+@api\.invalid$/);
    expect(audit?.requestId.startsWith(`ext:${b.apiClient.id}:`)).toBe(true);

    // Un cliente que ya no admite la baja (INACTIVO) devuelve 422 sin tocar suscripciones.
    await env.DB.prepare("UPDATE clientes SET estado = 'INACTIVO' WHERE id = ?").bind(SEED_CLIENTS.VIENTO_SUR).run();
    const invalid = await expectError(
      await call(`/external/clients/${SEED_CLIENTS.VIENTO_SUR}/cancellation-requests`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${a.plainApiKey}`, 'Idempotency-Key': 'ext-cancel-inactive-001' },
        body: { fechaBajaEfectiva: '2026-12-31', motivo: 'Baja sobre cliente inactivo' },
      }),
      422,
    );
    expect(invalid.details).toMatchObject({ rule: 'CLIENT_STATE_INVALID' });
  });
});
