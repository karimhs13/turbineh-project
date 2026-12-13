import { env } from 'cloudflare:workers';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import type {
  CleanupTempReportsResponse,
  DashboardDrilldownResponse,
  DashboardResponse,
  GlobalSearchResponse,
  ObjectiveHistoryResponse,
  ObjectiveProgressDto,
  ObjectivesListResponse,
  SavedReportViewDto,
  SavedReportViewsListResponse,
  TempReportDto,
  TempReportsListResponse,
} from '../../src/shared/schemas/reporting';
import { auditFor, ensureSeed, loginOk, SEED_IDS } from './auth-helpers';
import { call, createInvoice, emitOk, expectDbFailure, lineBody } from './billing-helpers';
import { CLIENT_SEED } from './client-helpers';

describe('SLICE-11 — Dashboard Financiero, Objetivos, Informes (CSV/PDF) y Búsqueda Global', () => {
  let adminCookie = '';
  let lectorCookie = '';

  beforeAll(async () => {
    await ensureSeed();
    adminCookie = await loginOk('admin@turbineh.com');
    lectorCookie = await loginOk('lector@turbineh.com');
  });

  /* ----------------------------------------------------------------------------------------------
   * 1. Dashboard Financiero, ventanas temporales y conversión multidivisa (FR-13, FR-30, FR-67, NFR-21/22, A-15)
   * -------------------------------------------------------------------------------------------- */

  it('Dashboard: ADMIN obtiene alcance GLOBAL, EUR, MRR lineal, ventanas SEMANA/MES/ANIO y conversión USD exacta', async () => {
    // Emitir factura en USD en diciembre 2026 para Norte Solar (tasa seed USD→EUR 2026-12-01 = 928000)
    const usdInv = await createInvoice(adminCookie, {
      clienteId: CLIENT_SEED.NORTE_SOLAR,
      fechaEmision: '2026-12-11',
      fechaVencimiento: '2027-01-10',
      divisa: 'USD',
      lineas: [lineBody({ descripcion: 'Consultoría USD Slice-11', cantidadX100: 100, precioUnitarioCents: 100_000, impuestoBps: 0 })],
    });
    const { invoice: emittedUsd } = await emitOk(adminCookie, usdInv.id, usdInv.version, {
      key: 'slice11-usd-emit-001',
      fechaEmision: '2026-12-11',
    });
    expect(emittedUsd.divisa).toBe('USD');
    expect(emittedUsd.importeTotalCents).toBe(100_000);
    // 100_000 * 928_000 / 1_000_000 = 92_800 EUR cents
    expect(emittedUsd.importeTotalMonedaBaseCents).toBe(92_800);

    const mesRes = await call('/dashboard?granularity=MES&fechaReferencia=2026-12-11', { cookie: adminCookie });
    expect(mesRes.status).toBe(200);
    const mes = (await mesRes.json()) as DashboardResponse;
    expect(mes.alcance).toBe('GLOBAL');
    expect(mes.monedaBase).toBe('EUR');
    expect(mes.desde).toBe('2026-12-01');
    expect(mes.hasta).toBe('2026-12-31');
    expect(mes.series).toHaveLength(31);
    expect(mes.kpis.facturadoBrutoCents).toBeGreaterThanOrEqual(92_800);
    // MRR lineal seed: Norte Solar suscripción ACTIVA 65.000 céntimos EUR/mes
    expect(mes.kpis.mrrSuscripcionesActivasCents).toBeGreaterThanOrEqual(65_000);
    expect(mes.desgloseDivisas.some((d) => d.divisa === 'USD' && d.importeOriginalCents >= 100_000 && d.importeMonedaBaseCents >= 92_800)).toBe(true);
    // Objetivos seed de diciembre 2026 + anual 2026 visibles en dashboard
    expect(mes.objetivos.length).toBeGreaterThanOrEqual(3);

    // Verificar inmutabilidad del importe original USD en BD (NFR-21)
    const invRow = await env.DB.prepare('SELECT divisa, importe_total_cents, importe_total_moneda_base_cents FROM facturas WHERE id = ?')
      .bind(usdInv.id)
      .first<{ divisa: string; importe_total_cents: number; importe_total_moneda_base_cents: number }>();
    expect(invRow).toEqual({ divisa: 'USD', importe_total_cents: 100_000, importe_total_moneda_base_cents: 92_800 });

    // Ventanas SEMANA y ANIO coherentes
    const semRes = await call('/dashboard?granularity=SEMANA&fechaReferencia=2026-12-11', { cookie: adminCookie });
    expect(semRes.status).toBe(200);
    const sem = (await semRes.json()) as DashboardResponse;
    expect(sem.desde).toBe('2026-12-07');
    expect(sem.hasta).toBe('2026-12-13');
    expect(sem.series).toHaveLength(7);

    const anioRes = await call('/dashboard?granularity=ANIO&fechaReferencia=2026-12-11', { cookie: adminCookie });
    expect(anioRes.status).toBe(200);
    const anio = (await anioRes.json()) as DashboardResponse;
    expect(anio.desde).toBe('2026-01-01');
    expect(anio.hasta).toBe('2026-12-31');
    expect(anio.series).toHaveLength(12);
    // Incluye FAC-2026-000001 (163.350 EUR) + FAC-2026-000002 (250.800 EUR de CHF) + nuestra USD (92.800 EUR)
    expect(anio.kpis.facturadoBrutoCents).toBeGreaterThanOrEqual(163_350 + 250_800 + 92_800);
  });

  /* ----------------------------------------------------------------------------------------------
   * 2. Aislamiento RBAC por cartera y delegaciones (NFR-04, NFR-42, NFR-45)
   * -------------------------------------------------------------------------------------------- */

  it('RBAC cartera: LECTOR recibe alcance CARTERA estrictamente acotado y 403 + AUTHZ_DENIED al filtrar cliente ajeno', async () => {
    const [adminYearRes, lectorYearRes] = await Promise.all([
      call('/dashboard?granularity=ANIO&fechaReferencia=2026-12-11', { cookie: adminCookie }),
      call('/dashboard?granularity=ANIO&fechaReferencia=2026-12-11', { cookie: lectorCookie }),
    ]);
    expect(adminYearRes.status).toBe(200);
    expect(lectorYearRes.status).toBe(200);
    const adminYear = (await adminYearRes.json()) as DashboardResponse;
    const lectorYear = (await lectorYearRes.json()) as DashboardResponse;

    expect(adminYear.alcance).toBe('GLOBAL');
    expect(lectorYear.alcance).toBe('CARTERA');
    // Helvetia (250.800 EUR en noviembre) NO pertenece a lector@turbineh.com → cifras de LECTOR estrictamente menores
    expect(lectorYear.kpis.facturadoBrutoCents).toBeLessThan(adminYear.kpis.facturadoBrutoCents);
    expect(adminYear.kpis.facturadoBrutoCents - lectorYear.kpis.facturadoBrutoCents).toBeGreaterThanOrEqual(250_800);

    // LECTOR pasando clienteId de Helvetia (fuera de cartera) → 403 + AUTHZ_DENIED
    const deniedDash = await call(
      `/dashboard?granularity=MES&fechaReferencia=2026-12-11&clienteId=${CLIENT_SEED.HELVETIA}`,
      { cookie: lectorCookie },
    );
    expect(deniedDash.status).toBe(403);

    const deniedDrill = await call(
      `/dashboard/drilldown?granularity=MES&fechaReferencia=2026-12-11&metric=FACTURADO&clienteId=${CLIENT_SEED.HELVETIA}`,
      { cookie: lectorCookie },
    );
    expect(deniedDrill.status).toBe(403);

    const audits = await auditFor('AUTHZ_DENIED', CLIENT_SEED.HELVETIA);
    expect(audits.length).toBeGreaterThanOrEqual(2);
  });

  /* ----------------------------------------------------------------------------------------------
   * 3. Drill-down exacto al céntimo (FR-88, NFR-22)
   * -------------------------------------------------------------------------------------------- */

  it('Drill-down: totalMonedaBaseCents coincide exactamente al céntimo con cada KPI del dashboard', async () => {
    const dashRes = await call('/dashboard?granularity=ANIO&fechaReferencia=2026-12-11', { cookie: adminCookie });
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as DashboardResponse;

    const metricPairs: ReadonlyArray<readonly [string, number]> = [
      ['FACTURADO', dash.kpis.facturadoBrutoCents],
      ['RECTIFICADO', dash.kpis.rectificadoCents],
      ['COBRADO', dash.kpis.cobradoCents],
      ['PENDIENTE', dash.kpis.pendientePeriodoCents],
      ['PENDIENTE_ACUMULADO', dash.kpis.pendienteAcumuladoCents],
      ['VENCIDO', dash.kpis.vencidoPeriodoCents],
      ['INCOBRABLE', dash.kpis.incobrableCents],
      ['MRR_ACTIVO', dash.kpis.mrrSuscripcionesActivasCents],
    ];

    for (const [metric, expectedCents] of metricPairs) {
      const ddRes = await call(
        `/dashboard/drilldown?granularity=ANIO&fechaReferencia=2026-12-11&metric=${metric}&limit=100`,
        { cookie: adminCookie },
      );
      expect(ddRes.status).toBe(200);
      const dd = (await ddRes.json()) as DashboardDrilldownResponse;
      expect(dd.totalMonedaBaseCents).toBe(expectedCents);
      const sumOfPage = dd.items.reduce((acc, item) => acc + item.importeMonedaBaseCents, 0);
      if (dd.totalItems <= 100) {
        expect(sumOfPage).toBe(expectedCents);
      }
    }
  });

  /* ----------------------------------------------------------------------------------------------
   * 4. Objetivos Financieros, concurrencia optimista e historial inmutable (FR-24, FR-25, NFR-18, A-03)
   * -------------------------------------------------------------------------------------------- */

  it('Objetivos: LECTOR 403 al crear; ADMIN CRUD completo + 409 duplicado/versión + triggers inmutabilidad + sin impacto en facturas', async () => {
    const lectorCreate = await call('/objectives', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        nombre: 'Intento no autorizado',
        tipo: 'FACTURACION',
        periodicidad: 'MENSUAL',
        periodo: '2027-02',
        importeObjetivoCents: 100_000,
        motivo: 'Intento de lector',
      },
    });
    expect(lectorCreate.status).toBe(403);

    // Captura de facturas antes de tocar objetivos (A-03)
    const beforeInvoices = await env.DB.prepare('SELECT COUNT(*) AS c, SUM(importe_total_cents) AS s FROM facturas').first<{ c: number; s: number }>();

    // Crear objetivo mensual 2027-02
    const createRes = await call('/objectives', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        nombre: 'Objetivo Facturación Febrero 2027',
        tipo: 'FACTURACION',
        periodicidad: 'MENSUAL',
        periodo: '2027-02',
        importeObjetivoCents: 600_000,
        motivo: 'Planificación comercial Q1 2027',
      },
    });
    expect(createRes.status).toBe(201);
    const created = ((await createRes.json()) as { objective: ObjectiveProgressDto }).objective;
    expect(created.fechaInicio).toBe('2027-02-01');
    expect(created.fechaFin).toBe('2027-02-28');
    expect(created.version).toBe(1);

    // Duplicado activo en el mismo (tipo, periodicidad, periodo) → 409 Conflict
    const dupRes = await call('/objectives', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        nombre: 'Duplicado Febrero 2027',
        tipo: 'FACTURACION',
        periodicidad: 'MENSUAL',
        periodo: '2027-02',
        importeObjetivoCents: 700_000,
        motivo: 'Intento duplicado',
      },
    });
    expect(dupRes.status).toBe(409);

    // Actualizar con versión correcta → 200 y nueva entrada en historial
    const patchRes = await call(`/objectives/${created.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: {
        importeObjetivoCents: 750_000,
        motivo: 'Revisión al alza por nueva cartera',
        version: 1,
      },
    });
    expect(patchRes.status).toBe(200);
    const updated = ((await patchRes.json()) as { objective: ObjectiveProgressDto }).objective;
    expect(updated.importeObjetivoCents).toBe(750_000);
    expect(updated.version).toBe(2);

    // Concurrencia optimista: reintentar con versión obsoleta → 409
    const staleRes = await call(`/objectives/${created.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: {
        importeObjetivoCents: 800_000,
        motivo: 'Versión obsoleta',
        version: 1,
      },
    });
    expect(staleRes.status).toBe(409);

    // Desactivar y reactivar
    const deactRes = await call(`/objectives/${created.id}/deactivate`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Pausa temporal por revisión presupuestaria', version: 2 },
    });
    expect(deactRes.status).toBe(200);
    const deactivated = ((await deactRes.json()) as { objective: ObjectiveProgressDto }).objective;
    expect(deactivated.activo).toBe(false);
    expect(deactivated.version).toBe(3);

    const reactRes = await call(`/objectives/${created.id}/reactivate`, {
      method: 'POST',
      cookie: adminCookie,
      body: { motivo: 'Reactivación confirmada por dirección', version: 3 },
    });
    expect(reactRes.status).toBe(200);
    const reactivated = ((await reactRes.json()) as { objective: ObjectiveProgressDto }).objective;
    expect(reactivated.activo).toBe(true);
    expect(reactivated.version).toBe(4);

    // Historial accesible para LECTOR también (objectives.read) con 4 entradas
    const histRes = await call(`/objectives/${created.id}/history`, { cookie: lectorCookie });
    expect(histRes.status).toBe(200);
    const history = (await histRes.json()) as ObjectiveHistoryResponse;
    expect(history.items).toHaveLength(4);
    expect(history.items.map((h) => h.tipoCambio)).toEqual(
      expect.arrayContaining(['CREACION', 'ACTUALIZACION', 'DESACTIVACION', 'REACTIVACION']),
    );

    // Triggers SQL de inmutabilidad en D1 (NFR-18)
    expect(
      await expectDbFailure(
        "UPDATE objetivos_financieros_historial SET motivo = 'tamper' WHERE objetivo_id = ?",
        created.id,
      ),
    ).toMatch(/inmutable/i);
    expect(
      await expectDbFailure('DELETE FROM objetivos_financieros_historial WHERE objetivo_id = ?', created.id),
    ).toMatch(/inmutable/i);
    expect(await expectDbFailure('DELETE FROM objetivos_financieros WHERE id = ?', created.id)).toMatch(
      /borrado físico/i,
    );

    // Listado de objetivos funciona
    const listObjRes = await call('/objectives', { cookie: adminCookie });
    expect(listObjRes.status).toBe(200);
    const listObj = (await listObjRes.json()) as ObjectivesListResponse;
    expect(listObj.items.some((o) => o.id === created.id)).toBe(true);

    // Ninguna factura fue alterada por la gestión de objetivos (A-03)
    const afterInvoices = await env.DB.prepare('SELECT COUNT(*) AS c, SUM(importe_total_cents) AS s FROM facturas').first<{ c: number; s: number }>();
    expect(afterInvoices).toEqual(beforeInvoices);
  });

  /* ----------------------------------------------------------------------------------------------
   * 5. Vistas guardadas + Exportación CSV/PDF con Idempotency-Key + Auditoría + Descarga privada (FR-68/69/77, NFR-14/15/25/42)
   * -------------------------------------------------------------------------------------------- */

  it('Vistas guardadas CRUD y aislamiento entre usuarios + Exportación CSV/PDF idempotente, auditada y descarga privada segura', async () => {
    // CRUD de VistaGuardadaInforme por LECTOR
    const createViewRes = await call('/reports/views', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        nombre: 'Facturas EUR cartera',
        descripcion: 'Solo EUR de mi cartera',
        tipoInforme: 'FACTURAS',
        filtros: { divisa: 'EUR' },
        formatoExportacion: 'CSV',
      },
    });
    expect(createViewRes.status).toBe(201);
    const createdView = ((await createViewRes.json()) as { view: SavedReportViewDto }).view;

    const listViewsRes = await call('/reports/views', { cookie: lectorCookie });
    expect(listViewsRes.status).toBe(200);
    const viewsList = (await listViewsRes.json()) as SavedReportViewsListResponse;
    expect(viewsList.items.some((v) => v.id === createdView.id)).toBe(true);

    // Otro usuario (ADMIN) no puede editar ni eliminar la vista privada de LECTOR
    const otherEdit = await call(`/reports/views/${createdView.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: {
        nombre: 'Hack',
        tipoInforme: 'FACTURAS',
        filtros: {},
        formatoExportacion: 'CSV',
        version: 1,
      },
    });
    expect(otherEdit.status).toBe(404);

    const otherDelete = await call(`/reports/views/${createdView.id}`, { method: 'DELETE', cookie: adminCookie });
    expect(otherDelete.status).toBe(404);
    const viewStillThere = await env.DB.prepare('SELECT nombre, version FROM vistas_guardadas_informes WHERE id = ?')
      .bind(createdView.id)
      .first<{ nombre: string; version: number }>();
    expect(viewStillThere?.nombre).toBe(createdView.nombre);
    expect(viewStillThere?.version).toBe(1);

    // Propietario actualiza con versión correcta (200) y falla con obsoleta (409)
    const editOk = await call(`/reports/views/${createdView.id}`, {
      method: 'PATCH',
      cookie: lectorCookie,
      body: {
        nombre: 'Facturas EUR cartera v2',
        descripcion: 'Actualizada',
        tipoInforme: 'FACTURAS',
        filtros: { divisa: 'EUR' },
        formatoExportacion: 'PDF',
        version: 1,
      },
    });
    expect(editOk.status).toBe(200);

    const editStale = await call(`/reports/views/${createdView.id}`, {
      method: 'PATCH',
      cookie: lectorCookie,
      body: {
        nombre: 'Stale',
        tipoInforme: 'FACTURAS',
        filtros: {},
        formatoExportacion: 'CSV',
        version: 1,
      },
    });
    expect(editStale.status).toBe(409);

    // Exportación CSV por ADMIN con Idempotency-Key
    const idemKey = 'slice11-export-csv-key-001';
    const exportCsv1 = await call('/reports/export', {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: {
        tipoInforme: 'FACTURAS',
        formato: 'CSV',
        filtros: {},
        retencionHoras: 24,
      },
    });
    expect(exportCsv1.status).toBe(201);
    const adminCsv = ((await exportCsv1.json()) as { report: TempReportDto }).report;
    expect(adminCsv.alcancePermiso).toBe('GLOBAL');
    expect(adminCsv.numRegistros).toBeGreaterThanOrEqual(3);

    // Replay idempotente: no crea otro objeto ni otra fila
    const exportCsv2 = await call('/reports/export', {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'Idempotency-Key': idemKey },
      body: {
        tipoInforme: 'FACTURAS',
        formato: 'CSV',
        filtros: {},
        retencionHoras: 24,
      },
    });
    expect(exportCsv2.status).toBe(201);
    expect(exportCsv2.headers.get('Idempotency-Replayed')).toBe('true');
    const replayedCsv = ((await exportCsv2.json()) as { report: TempReportDto }).report;
    expect(replayedCsv.id).toBe(adminCsv.id);

    // Auditoría NFR-25 con filtros y numRegistros
    const exportAudits = await auditFor('REPORT_EXPORTED', adminCsv.id);
    expect(exportAudits).toHaveLength(1);
    expect(exportAudits[0]?.actor_usuario_id).toBe(SEED_IDS.ADMIN);
    const payload = JSON.parse(exportAudits[0]?.valor_nuevo ?? '{}') as Record<string, unknown>;
    expect(payload['numRegistros']).toBe(adminCsv.numRegistros);
    expect(payload['alcancePermiso']).toBe('GLOBAL');

    // Descarga privada del CSV de ADMIN → 200, BOM UTF-8, tildes y auditoría REPORT_DOWNLOADED
    const dlCsvRes = await call(`/reports/exports/${adminCsv.id}/download`, { cookie: adminCookie });
    expect(dlCsvRes.status).toBe(200);
    expect(dlCsvRes.headers.get('Cache-Control')).toBe('private, no-store');
    expect(dlCsvRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const csvBuf = new Uint8Array(await dlCsvRes.arrayBuffer());
    expect(Array.from(csvBuf.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder('utf-8').decode(csvBuf.slice(3));
    expect(csvText).toContain('Norte Solar Energía S.L.');
    expect(csvText).toContain('Helvetia Cloud Systems AG');

    const dlAudits = await auditFor('REPORT_DOWNLOADED', adminCsv.id);
    expect(dlAudits.length).toBeGreaterThanOrEqual(1);

    // Seguridad FR-77 / NFR-42: LECTOR NO puede descargar el informe temporal de ADMIN → 403
    const lectorSteal = await call(`/reports/exports/${adminCsv.id}/download`, { cookie: lectorCookie });
    expect(lectorSteal.status).toBe(403);

    // Exportación CSV por LECTOR: estrictamente acotada a su cartera (sin Helvetia)
    const lectorExportRes = await call('/reports/export', {
      method: 'POST',
      cookie: lectorCookie,
      body: {
        tipoInforme: 'FACTURAS',
        formato: 'CSV',
        filtros: {},
        retencionHoras: 12,
      },
    });
    expect(lectorExportRes.status).toBe(201);
    const lectorCsv = ((await lectorExportRes.json()) as { report: TempReportDto }).report;
    expect(lectorCsv.alcancePermiso).toBe('CARTERA');
    expect(lectorCsv.numRegistros).toBeLessThan(adminCsv.numRegistros);

    const lectorDlRes = await call(`/reports/exports/${lectorCsv.id}/download`, { cookie: lectorCookie });
    expect(lectorDlRes.status).toBe(200);
    const lectorCsvText = new TextDecoder('utf-8').decode(new Uint8Array(await lectorDlRes.arrayBuffer()).slice(3));
    expect(lectorCsvText).toContain('Norte Solar Energía S.L.');
    expect(lectorCsvText).not.toContain('Helvetia Cloud Systems AG');

    // Exportación PDF (RESUMEN_FINANCIERO) parseable con pdf-lib
    const exportPdfRes = await call('/reports/export', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        tipoInforme: 'RESUMEN_FINANCIERO',
        formato: 'PDF',
        filtros: { granularity: 'ANIO', fechaReferencia: '2026-12-11' },
        retencionHoras: 24,
      },
    });
    expect(exportPdfRes.status).toBe(201);
    const adminPdf = ((await exportPdfRes.json()) as { report: TempReportDto }).report;
    const dlPdfRes = await call(`/reports/exports/${adminPdf.id}/download`, { cookie: adminCookie });
    expect(dlPdfRes.status).toBe(200);
    expect(dlPdfRes.headers.get('Content-Type')).toBe('application/pdf');
    const pdfBytes = new Uint8Array(await dlPdfRes.arrayBuffer());
    expect(new TextDecoder('ascii').decode(pdfBytes.slice(0, 5))).toBe('%PDF-');
    const parsedPdf = await PDFDocument.load(pdfBytes);
    expect(parsedPdf.getPageCount()).toBeGreaterThanOrEqual(1);

    // Eliminar vista guardada
    const delViewRes = await call(`/reports/views/${createdView.id}`, { method: 'DELETE', cookie: lectorCookie });
    expect(delViewRes.status).toBe(200);
  });

  /* ----------------------------------------------------------------------------------------------
   * 6. Limpieza automática de informes temporales sin tocar PDFs legales (NFR-26)
   * -------------------------------------------------------------------------------------------- */

  it('Limpieza temporal (NFR-26): borra objetos expirados en tmp/reports/, preserva PDFs legales en invoices/ y bloquea a LECTOR', async () => {
    // LECTOR → 403
    const lectorCleanup = await call('/reports/cleanup', { method: 'POST', cookie: lectorCookie, body: {} });
    expect(lectorCleanup.status).toBe(403);

    // Asegurar un PDF legal real en R2 bajo invoices/
    const legalPdfRes = await call('/invoices/66000000-0000-4000-8000-000000000001/pdf', { cookie: adminCookie });
    expect(legalPdfRes.status).toBe(200);
    const legalDoc = await env.DB.prepare(
      "SELECT r2_key FROM documentos WHERE entidad_id = '66000000-0000-4000-8000-000000000001' AND tipo_documento = 'FACTURA_PDF' LIMIT 1",
    ).first<{ r2_key: string }>();
    expect(legalDoc?.r2_key).toMatch(/^invoices\//);
    expect(await env.STORAGE.head(legalDoc!.r2_key)).not.toBeNull();

    // Generar un informe temporal nuevo con retención 1h
    const expRes = await call('/reports/export', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoInforme: 'CLIENTES', formato: 'CSV', filtros: {}, retencionHoras: 1 },
    });
    expect(expRes.status).toBe(201);
    const tempReport = ((await expRes.json()) as { report: TempReportDto }).report;
    const tempR2Key = `tmp/reports/${tempReport.id}.csv`;
    expect(await env.STORAGE.head(tempR2Key)).not.toBeNull();

    // Ejecutar limpieza con fechaCorteUtc posterior a expiresAt
    const futureCutoff = new Date(new Date(tempReport.expiresAt).getTime() + 60_000).toISOString();
    const cleanupRes = await call('/reports/cleanup', {
      method: 'POST',
      cookie: adminCookie,
      body: { fechaCorteUtc: futureCutoff },
    });
    expect(cleanupRes.status).toBe(200);
    const cleanup = (await cleanupRes.json()) as CleanupTempReportsResponse;
    expect(cleanup.eliminados).toBeGreaterThanOrEqual(1);
    expect(cleanup.fallidos).toBe(0);

    // El objeto temporal desapareció de R2 y en D1 figura ELIMINADO (sin borrado físico)
    expect(await env.STORAGE.head(tempR2Key)).toBeNull();
    const rowAfter = await env.DB.prepare('SELECT estado, deleted_at FROM informes_temporales WHERE id = ?')
      .bind(tempReport.id)
      .first<{ estado: string; deleted_at: string | null }>();
    expect(rowAfter?.estado).toBe('ELIMINADO');
    expect(rowAfter?.deleted_at).not.toBeNull();

    // Descargar el informe limpiado devuelve 404
    const dlDeleted = await call(`/reports/exports/${tempReport.id}/download`, { cookie: adminCookie });
    expect(dlDeleted.status).toBe(404);

    // Verificar también limpieza automática integrada en MantenimientoDiarioBatch (NFR-26)
    const expBatchRes = await call('/reports/export', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoInforme: 'SUSCRIPCIONES', formato: 'CSV', filtros: {}, retencionHoras: 1 },
    });
    expect(expBatchRes.status).toBe(201);
    const batchTempReport = ((await expBatchRes.json()) as { report: TempReportDto }).report;
    const batchTempKey = `tmp/reports/${batchTempReport.id}.csv`;
    expect(await env.STORAGE.head(batchTempKey)).not.toBeNull();
    // Forzamos expires_at en pasado para que MantenimientoDiarioBatch lo recoja con el reloj real
    await env.DB.prepare("UPDATE informes_temporales SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?")
      .bind(batchTempReport.id)
      .run();

    const batchRunRes = await call('/batch/run', {
      method: 'POST',
      cookie: adminCookie,
      body: { tipoProceso: 'DAILY_MAINTENANCE', fechaNegocio: '2026-12-29', confirmado: true },
    });
    expect([200, 201]).toContain(batchRunRes.status);
    expect(await env.STORAGE.head(batchTempKey)).toBeNull();
    const batchRowAfter = await env.DB.prepare('SELECT estado, deleted_at FROM informes_temporales WHERE id = ?')
      .bind(batchTempReport.id)
      .first<{ estado: string; deleted_at: string | null }>();
    expect(batchRowAfter?.estado).toBe('ELIMINADO');
    expect(batchRowAfter?.deleted_at).not.toBeNull();

    // El PDF legal en invoices/ sigue 100 % intacto tras ambos ciclos de limpieza
    expect(await env.STORAGE.head(legalDoc!.r2_key)).not.toBeNull();

    // Listado de exportaciones refleja el estado ELIMINADO
    const listExpRes = await call('/reports/exports?estado=ELIMINADO', { cookie: adminCookie });
    expect(listExpRes.status).toBe(200);
    const listExp = (await listExpRes.json()) as TempReportsListResponse;
    expect(listExp.items.some((i) => i.id === tempReport.id)).toBe(true);

    // Verificar trigger anti-borrado físico en informes_temporales
    expect(await expectDbFailure('DELETE FROM informes_temporales WHERE id = ?', tempReport.id)).toMatch(
      /borrado físico/i,
    );
  });

  /* ----------------------------------------------------------------------------------------------
   * 7. Búsqueda global multisectorial (FR-41, FR-69, Q-09)
   * -------------------------------------------------------------------------------------------- */

  it('Búsqueda global: multi-categoría para ADMIN, ocultamiento Q-09 de cobro ambiguo para LECTOR y validación q < 2 chars', async () => {
    const adminSearchRes = await call('/search?q=Norte', { cookie: adminCookie });
    expect(adminSearchRes.status).toBe(200);
    const adminSearch = (await adminSearchRes.json()) as GlobalSearchResponse;
    expect(adminSearch.alcance).toBe('GLOBAL');
    const matchedCategories = adminSearch.groups.filter((g) => g.total > 0).map((g) => g.category);
    expect(matchedCategories).toEqual(expect.arrayContaining(['CLIENTES', 'FACTURAS', 'SUSCRIPCIONES', 'INCIDENCIAS']));

    // Q-09: cobro ambiguo SEPA-2026-DEMO-AMB-01 en BANDEJA_ADMINISTRACION
    const adminCobroRes = await call('/search?q=SEPA-2026-DEMO-AMB-01', { cookie: adminCookie });
    expect(adminCobroRes.status).toBe(200);
    const adminCobro = (await adminCobroRes.json()) as GlobalSearchResponse;
    const adminCobrosGroup = adminCobro.groups.find((g) => g.category === 'COBROS');
    expect(adminCobrosGroup?.total).toBe(1);

    const lectorCobroRes = await call('/search?q=SEPA-2026-DEMO-AMB-01', { cookie: lectorCookie });
    expect(lectorCobroRes.status).toBe(200);
    const lectorCobro = (await lectorCobroRes.json()) as GlobalSearchResponse;
    expect(lectorCobro.alcance).toBe('CARTERA');
    const lectorCobrosGroup = lectorCobro.groups.find((g) => g.category === 'COBROS');
    expect(lectorCobrosGroup?.total).toBe(0);

    // Validación: q de 1 carácter → 400
    const shortRes = await call('/search?q=a', { cookie: adminCookie });
    expect(shortRes.status).toBe(400);
  });
});
