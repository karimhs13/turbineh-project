import { Hono } from 'hono';
import { parseIdempotencyKey } from '../../application/billing/idempotency';
import {
  ClientsCsvCommitRequestSchema,
  ClientsCsvPreviewRequestSchema,
  CloseAccountingPeriodRequestSchema,
  CreateAccountingPeriodRequestSchema,
  CreateApiClientRequestSchema,
  CreateGdprRequestSchema,
  ExecuteGdprRequestSchema,
  GenerateGestoriaPackageRequestSchema,
  ImportMigratedInvoiceRequestSchema,
  ListAccountingPeriodsQuerySchema,
  ListGdprRequestsQuerySchema,
  ListGestoriaPackagesQuerySchema,
  ListImportBatchesQuerySchema,
  RejectGdprRequestSchema,
  ReopenAccountingPeriodRequestSchema,
  RevokeApiClientRequestSchema,
  RunBackupRequestSchema,
  UpdateEmitterConfigRequestSchema,
} from '../../shared/schemas/governance';
import { createSecurityContainer } from '../composition';
import { binaryDocumentResponse, readJsonBody, readOptionalJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Rutas internas de Gobierno (`/api/v1/governance/*`, SLICE-12):
 * Configuración del Emisor, Periodos Contables, Paquetes de Gestoría,
 * Importación CSV / Facturas Migradas, RGPD, Copias de Seguridad y Claves API Externa.
 * Todas las rutas pasan obligatoriamente por `authSession` + `AuthorizationServiceProxy`.
 */
export const governanceRoutes = new Hono<AppEnv>();

/* -------------------------------- 1. Configuración Emisor -------------------------------- */

governanceRoutes.get('/emitter-config', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.getEmitterConfig(requireAuth(c).actor, requestContext(c)), 200);
});

governanceRoutes.patch('/emitter-config', authSession, async (c) => {
  const input = UpdateEmitterConfigRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.updateEmitterConfig(requireAuth(c).actor, input, requestContext(c)), 200);
});

/* -------------------------------- 2. Periodos Contables -------------------------------- */

governanceRoutes.get('/periods', authSession, async (c) => {
  const query = ListAccountingPeriodsQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listAccountingPeriods(requireAuth(c).actor, query, requestContext(c)), 200);
});

governanceRoutes.post('/periods', authSession, async (c) => {
  const input = CreateAccountingPeriodRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  const period = await authorization.createAccountingPeriod(requireAuth(c).actor, input, requestContext(c));
  return c.json({ period }, 201);
});

governanceRoutes.get('/periods/:id', authSession, async (c) => {
  const id = c.req.param('id');
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.getAccountingPeriodDetail(requireAuth(c).actor, id, requestContext(c)), 200);
});

governanceRoutes.post('/periods/:id/close', authSession, async (c) => {
  const id = c.req.param('id');
  const input = CloseAccountingPeriodRequestSchema.parse(await readJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const res = await authorization.closeAccountingPeriod(requireAuth(c).actor, id, input, requestContext(c), idempotencyKey);
  if (res.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(res.body, 200);
});

governanceRoutes.post('/periods/:id/reopen', authSession, async (c) => {
  const id = c.req.param('id');
  const input = ReopenAccountingPeriodRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.reopenAccountingPeriod(requireAuth(c).actor, id, input, requestContext(c)), 200);
});

/* -------------------------------- 3. Paquetes Gestoría -------------------------------- */

governanceRoutes.get('/gestoria/packages', authSession, async (c) => {
  const query = ListGestoriaPackagesQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listGestoriaPackages(requireAuth(c).actor, query, requestContext(c)), 200);
});

governanceRoutes.post('/gestoria/packages', authSession, async (c) => {
  const input = GenerateGestoriaPackageRequestSchema.parse(await readJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const res = await authorization.generateGestoriaPackage(requireAuth(c).actor, input, requestContext(c), idempotencyKey);
  if (res.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(res.body, res.statusCode === 200 ? 200 : 201);
});

governanceRoutes.get('/gestoria/packages/:id/download', authSession, async (c) => {
  const id = c.req.param('id');
  const { authorization } = createSecurityContainer(c.env);
  const file = await authorization.downloadGestoriaPackage(requireAuth(c).actor, id, requestContext(c));
  return binaryDocumentResponse(file.bytes, file.mimeType, file.filename, 'attachment');
});

/* -------------------------------- 4. Importaciones CSV y MIGRADA -------------------------------- */

governanceRoutes.get('/imports/batches', authSession, async (c) => {
  const query = ListImportBatchesQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listImportBatches(requireAuth(c).actor, query, requestContext(c)), 200);
});

governanceRoutes.post('/imports/clients/preview', authSession, async (c) => {
  const input = ClientsCsvPreviewRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.previewClientsCsv(requireAuth(c).actor, input, requestContext(c)), 200);
});

governanceRoutes.post('/imports/clients/commit', authSession, async (c) => {
  const input = ClientsCsvCommitRequestSchema.parse(await readJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const res = await authorization.commitClientsCsv(requireAuth(c).actor, input, requestContext(c), idempotencyKey);
  if (res.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(res.body, res.statusCode === 200 ? 200 : 201);
});

governanceRoutes.post('/imports/migrated-invoices', authSession, async (c) => {
  const input = ImportMigratedInvoiceRequestSchema.parse(await readJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const res = await authorization.importMigratedInvoice(requireAuth(c).actor, input, requestContext(c), idempotencyKey);
  if (res.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(res.body, res.statusCode === 200 ? 200 : 201);
});

/* -------------------------------- 5. RGPD / Anonimización -------------------------------- */

governanceRoutes.get('/gdpr/requests', authSession, async (c) => {
  const query = ListGdprRequestsQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listGdprRequests(requireAuth(c).actor, query, requestContext(c)), 200);
});

governanceRoutes.post('/gdpr/requests', authSession, async (c) => {
  const input = CreateGdprRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.createGdprRequest(requireAuth(c).actor, input, requestContext(c)), 201);
});

governanceRoutes.get('/gdpr/requests/:id/impact', authSession, async (c) => {
  const id = c.req.param('id');
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.getGdprImpact(requireAuth(c).actor, id, requestContext(c)), 200);
});

governanceRoutes.post('/gdpr/requests/:id/execute', authSession, async (c) => {
  const id = c.req.param('id');
  const input = ExecuteGdprRequestSchema.parse(await readJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const res = await authorization.executeGdprRequest(requireAuth(c).actor, id, input, requestContext(c), idempotencyKey);
  if (res.replayed) c.header('Idempotency-Replayed', 'true');
  return c.json(res.body, 200);
});

governanceRoutes.post('/gdpr/requests/:id/reject', authSession, async (c) => {
  const id = c.req.param('id');
  const input = RejectGdprRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.rejectGdprRequest(requireAuth(c).actor, id, input, requestContext(c)), 200);
});

/* -------------------------------- 6. Copias de Seguridad -------------------------------- */

governanceRoutes.get('/backups', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listBackups(requireAuth(c).actor, requestContext(c)), 200);
});

governanceRoutes.post('/backups/run', authSession, async (c) => {
  const input = RunBackupRequestSchema.parse(await readOptionalJsonBody(c));
  const idempotencyKey = parseIdempotencyKey(c.req.header('Idempotency-Key'));
  const { authorization } = createSecurityContainer(c.env);
  const res = await authorization.runManualBackup(requireAuth(c).actor, input, requestContext(c), idempotencyKey);
  return c.json(res.body, res.statusCode);
});

governanceRoutes.get('/backups/:id/download', authSession, async (c) => {
  const id = c.req.param('id');
  const { authorization } = createSecurityContainer(c.env);
  const file = await authorization.downloadBackup(requireAuth(c).actor, id, requestContext(c));
  return binaryDocumentResponse(file.bytes, 'application/gzip', file.filename, 'attachment');
});

governanceRoutes.post('/backups/:id/verify-restore', authSession, async (c) => {
  const id = c.req.param('id');
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.verifyBackupRestore(requireAuth(c).actor, id, requestContext(c)), 200);
});

/* -------------------------------- 7. Clientes de API Externa -------------------------------- */

governanceRoutes.get('/api-clients', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.listApiClients(requireAuth(c).actor, requestContext(c)), 200);
});

governanceRoutes.post('/api-clients', authSession, async (c) => {
  const input = CreateApiClientRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.createApiClient(requireAuth(c).actor, input, requestContext(c)), 201);
});

governanceRoutes.post('/api-clients/:id/revoke', authSession, async (c) => {
  const id = c.req.param('id');
  const input = RevokeApiClientRequestSchema.parse(await readJsonBody(c));
  const { authorization } = createSecurityContainer(c.env);
  return c.json(await authorization.revokeApiClient(requireAuth(c).actor, id, input, requestContext(c)), 200);
});
