import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import {
  CleanupTempReportsRequestSchema,
  CreateSavedReportViewRequestSchema,
  ExportReportRequestSchema,
  ListTempReportsQuerySchema,
  UpdateSavedReportViewRequestSchema,
} from '../../shared/schemas/reporting';
import { createSecurityContainer } from '../composition';
import { binaryDocumentResponse, readJsonBody, readOptionalJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Informes filtrables, `VistaGuardadaInforme`, exportación CSV/PDF privada y limpieza temporal
 * (`FR-68`, `FR-69`, `FR-77`, `NFR-14`, `NFR-15`, `NFR-25`, `NFR-26`, `NFR-42`).
 * Todas las rutas pasan por `AuthorizationServiceProxy` → `ReportingFacade`.
 */
export const reportsRoutes = new Hono<AppEnv>();

// Vistas guardadas de informes (FR-69)
reportsRoutes.get('/views', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listSavedReportViews(requireAuth(c).actor, requestContext(c)), 200);
});

reportsRoutes.post('/views', authSession, async (c) => {
  const input = CreateSavedReportViewRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const view = await authorization.createSavedReportView(requireAuth(c).actor, input, requestContext(c));
  return c.json({ view }, 201);
});

reportsRoutes.patch('/views/:id', authSession, async (c) => {
  const id = c.req.param('id');
  const input = UpdateSavedReportViewRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const view = await authorization.updateSavedReportView(requireAuth(c).actor, id, input, requestContext(c));
  return c.json({ view }, 200);
});

reportsRoutes.delete('/views/:id', authSession, async (c) => {
  const id = c.req.param('id');
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.deleteSavedReportView(requireAuth(c).actor, id, requestContext(c)), 200);
});

// Exportación CSV / PDF + Idempotency-Key (FR-68, NFR-14, NFR-15, NFR-24, NFR-25, NFR-42)
reportsRoutes.post('/export', authSession, async (c) => {
  const input = ExportReportRequestSchema.parse(await readJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.exportReport(requireAuth(c).actor, input, idempotencyKey, requestContext(c));
  if (result.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json({ report: result.body }, result.statusCode === 200 ? 200 : 201);
});

// Listado de informes temporales
reportsRoutes.get('/exports', authSession, async (c) => {
  const query = ListTempReportsQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listTempReports(requireAuth(c).actor, query, requestContext(c)), 200);
});

// Descarga privada autenticada sin URLs públicas de R2 (FR-77, Invariante #6)
reportsRoutes.get('/exports/:id/download', authSession, async (c) => {
  const id = c.req.param('id');
  const { authorization } = createSecurityContainer(c.env);
  const { record, body } = await authorization.downloadTempReport(requireAuth(c).actor, id, requestContext(c));
  return binaryDocumentResponse(body, record.mimeType, record.nombreArchivo, 'attachment');
});

// Limpieza manual de informes temporales expirados (NFR-26)
reportsRoutes.post('/cleanup', authSession, async (c) => {
  const input = CleanupTempReportsRequestSchema.parse(await readOptionalJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.cleanupTempReports(requireAuth(c).actor, input, requestContext(c)), 200);
});
