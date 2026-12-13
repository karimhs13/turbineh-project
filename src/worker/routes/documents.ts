import { Hono } from 'hono';
import { DownloadDispositionQuerySchema } from '../../shared/schemas/documents';
import { createSecurityContainer } from '../composition';
import { binaryDocumentResponse, requestContext, requireAuth } from '../http-helpers';
import { authSession } from '../middleware/authSession';
import type { AppEnv } from '../types';

/**
 * Descarga segura y eliminación controlada de documentos privados en Cloudflare R2 (FR-77, FR-85, Q-06, NFR-37).
 * Todas las peticiones pasan por `AuthorizationServiceProxy` → `SecureDocumentProxy`.
 */
export const documentsRoutes = new Hono<AppEnv>();

documentsRoutes.get('/:id/download', authSession, async (c) => {
  const query = DownloadDispositionQuerySchema.parse(c.req.query());
  const { authorization } = createSecurityContainer(c.env);
  const stream = await authorization.downloadDocument(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return binaryDocumentResponse(stream.body, stream.documento.mimeType, stream.documento.nombreOriginal, query.disposition);
});

documentsRoutes.delete('/:id', authSession, async (c) => {
  const { authorization } = createSecurityContainer(c.env);
  const result = await authorization.deleteDocument(requireAuth(c).actor, c.req.param('id'), requestContext(c));
  return c.json(result, 200);
});
