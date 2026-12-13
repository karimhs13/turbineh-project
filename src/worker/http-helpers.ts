import type { Context } from 'hono';
import type { AuthContext, RequestContext } from '../application/security/types';
import { ATTACHMENT_ERRORS } from '../domain/documents/attachment-policy';
import { UnauthorizedError, UnprocessableEntityError, ValidationError } from '../shared/errors';
import { MAX_ATTACHMENT_SIZE_BYTES } from '../shared/schemas/documents';
import type { AppEnv } from './types';

/** Correlación de la petición para casos de uso y auditoría. */
export function requestContext(c: Context<AppEnv>): RequestContext {
  return {
    requestId: c.get('requestId'),
    ipOrigen: c.req.header('CF-Connecting-IP') ?? null,
    userAgent: c.req.header('User-Agent')?.slice(0, 300) ?? null,
  };
}

/** Contexto autenticado que `authSession` dejó en la petición (defensa en profundidad). */
export function requireAuth(c: Context<AppEnv>): AuthContext {
  const auth = c.get('auth');
  if (auth === undefined) throw new UnauthorizedError();
  return auth;
}

/** Lee el cuerpo JSON; un cuerpo malformado es un `400` y no un `500`. */
export async function readJsonBody(c: Context<AppEnv>): Promise<unknown> {
  try {
    return (await c.req.json()) as unknown;
  } catch {
    throw new ValidationError('El cuerpo de la petición debe ser un JSON válido.');
  }
}

/** Lee un cuerpo JSON opcional: si viene vacío devuelve `{}`; si viene malformado devuelve `400`. */
export async function readOptionalJsonBody(c: Context<AppEnv>): Promise<unknown> {
  const raw = await c.req.text();
  if (raw.trim().length === 0) return {};
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ValidationError('El cuerpo de la petición debe ser un JSON válido.');
  }
}

export function isHttps(c: Context<AppEnv>): boolean {
  return new URL(c.req.url).protocol === 'https:';
}

/** Tamaño máximo del cuerpo multipart completo: archivo de 5 MiB + 64 KiB de margen para el sobre multipart. */
export const MAX_MULTIPART_BODY_BYTES = MAX_ATTACHMENT_SIZE_BYTES + 64 * 1024;

export interface UploadedMultipartFile {
  nombreOriginal: string;
  declaredMimeType: string;
  bytes: ArrayBuffer;
}

/** Lee el campo obligatorio `file` de una petición `multipart/form-data` (400 si falta o no es multipart). */
export async function readMultipartFile(c: Context<AppEnv>): Promise<UploadedMultipartFile> {
  const contentType = c.req.header('Content-Type') ?? '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    throw new ValidationError('La subida de archivos debe enviarse como multipart/form-data con el campo "file".');
  }
  // Rechazo temprano sin cargar el cuerpo en memoria: 5 MiB + margen para cabeceras/límites multipart (FR-85).
  const declaredLength = Number(c.req.header('Content-Length') ?? '');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_MULTIPART_BODY_BYTES) {
    throw new UnprocessableEntityError(ATTACHMENT_ERRORS.FILE_TOO_LARGE, {
      details: { rule: 'FILE_TOO_LARGE', maxBytes: MAX_ATTACHMENT_SIZE_BYTES },
    });
  }
  let formData: FormData;
  try {
    formData = await c.req.formData();
  } catch {
    throw new ValidationError('No se pudo leer el formulario multipart/form-data.');
  }
  const entry = formData.get('file');
  if (entry === null || typeof entry === 'string') {
    throw new ValidationError('Debe adjuntar un archivo en el campo obligatorio "file".');
  }
  const file = entry as File;
  const bytes = await file.arrayBuffer();
  return {
    nombreOriginal: file.name || 'archivo',
    declaredMimeType: file.type || '',
    bytes,
  };
}

/** Construye una respuesta binaria privada segura (`X-Content-Type-Options`, `Cache-Control: private, no-store`). */
export function binaryDocumentResponse(
  body: ArrayBuffer | Uint8Array,
  mimeType: string,
  filename: string,
  disposition: 'attachment' | 'inline',
): Response {
  const asciiFallback = filename
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .slice(0, 120) || 'documento';
  const encoded = encodeURIComponent(filename);
  const headers = new Headers({
    'Content-Type': mimeType,
    'Content-Disposition': `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  });
  const payload = body instanceof Uint8Array ? body : new Uint8Array(body);
  const copy = new Uint8Array(payload.byteLength);
  copy.set(payload);
  return new Response(copy, { status: 200, headers });
}
