import { R2_PREFIXES } from '../../infrastructure/storage/prefixes';
import { UnprocessableEntityError } from '../../shared/errors';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  MAX_ATTACHMENTS_PER_ENTITY,
  MAX_ATTACHMENT_SIZE_BYTES,
  type AllowedAttachmentMimeType,
  type AttachmentEntityType,
  type DocumentType,
} from '../../shared/schemas/documents';

/**
 * Política pura de seguridad y validación de adjuntos (FR-77, FR-85, FR-86).
 * Sin dependencias de Hono, D1 ni R2: 100 % determinista y testeable en aislamiento.
 */

export const ATTACHMENT_ERRORS = {
  FILE_EMPTY: 'El archivo está vacío.',
  FILE_TOO_LARGE: 'El archivo supera el tamaño máximo permitido de 5 MB.',
  INVALID_FILE_TYPE: 'Formato de archivo no permitido o contenido inconsistente con su tipo MIME.',
  MAX_ATTACHMENTS_REACHED: `Se ha alcanzado el límite máximo de ${MAX_ATTACHMENTS_PER_ENTITY} adjuntos para este registro.`,
} as const;

const ALLOWED_SET: ReadonlySet<string> = new Set(ALLOWED_ATTACHMENT_MIME_TYPES);

const MAGIC_PDF = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-
const MAGIC_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const MAGIC_JPEG = [0xff, 0xd8, 0xff] as const;
const MAGIC_RIFF = [0x52, 0x49, 0x46, 0x46] as const; // RIFF
const MAGIC_WEBP = [0x57, 0x45, 0x42, 0x50] as const; // WEBP

function startsWithBytes(data: Uint8Array, prefix: readonly number[], offset = 0): boolean {
  if (data.byteLength < offset + prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (data[offset + i] !== prefix[i]) return false;
  }
  return true;
}

/** Detecta el tipo binario real a partir de los *magic bytes* (independiente de extensión y cabecera). */
export function detectBinaryMimeFromMagicBytes(data: Uint8Array): Exclude<AllowedAttachmentMimeType, 'text/plain' | 'text/csv'> | null {
  if (startsWithBytes(data, MAGIC_PDF)) return 'application/pdf';
  if (startsWithBytes(data, MAGIC_PNG)) return 'image/png';
  if (startsWithBytes(data, MAGIC_JPEG)) return 'image/jpeg';
  if (startsWithBytes(data, MAGIC_RIFF, 0) && startsWithBytes(data, MAGIC_WEBP, 8)) return 'image/webp';
  return null;
}

function normalizeDeclaredMime(raw: string): string {
  return raw.split(';')[0]?.trim().toLowerCase() ?? '';
}

function validateTextContent(data: Uint8Array): boolean {
  for (let i = 0; i < data.byteLength; i += 1) {
    if (data[i] === 0x00) return false;
  }
  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(data);
  } catch {
    return false;
  }
  const leading = decoded.replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (
    leading.startsWith('<svg') ||
    leading.startsWith('<html') ||
    leading.startsWith('<!doctype html') ||
    leading.startsWith('<script')
  ) {
    return false;
  }
  return true;
}

/**
 * Sanea el nombre del archivo frente a *path traversal*, tildes, espacios y exceso de longitud:
 * - normaliza NFD eliminando diacríticos y convierte a minúsculas;
 * - neutraliza secuencias `..` y reemplaza cualquier carácter fuera de `[a-z0-9._-]` por `_`;
 * - colapsa guiones bajos consecutivos y elimina prefijos `.`, `/` o `_`;
 * - limita a 80 caracteres conservando la extensión.
 */
export function sanitizeAttachmentFilename(nombreOriginal: string): string {
  const normalized = nombreOriginal
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const cleaned = normalized
    .replace(/\.{2,}/g, '_')
    .replace(/[^a-z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._/-]+/, '')
    .replace(/[._-]+$/, '');

  if (cleaned.length === 0 || !/[a-z0-9]/.test(cleaned)) {
    return 'archivo';
  }

  if (cleaned.length <= 80) {
    return cleaned;
  }

  const lastDot = cleaned.lastIndexOf('.');
  if (lastDot > 0) {
    const ext = cleaned.slice(lastDot);
    if (ext.length <= 12) {
      const maxBase = Math.max(1, 80 - ext.length);
      const base = cleaned.slice(0, lastDot).slice(0, maxBase).replace(/[._-]+$/, '') || 'archivo';
      return `${base}${ext}`;
    }
  }

  return cleaned.slice(0, 80);
}

export interface ValidateAttachmentInput {
  nombreOriginal: string;
  declaredMimeType: string;
  bytes: ArrayBuffer | Uint8Array;
  currentEntityAttachmentCount: number;
}

export interface ValidatedAttachment {
  mimeType: AllowedAttachmentMimeType;
  tamanoBytes: number;
  nombreOriginal: string;
  nombreSaneado: string;
}

/**
 * Valida límite por entidad, tamaño (`1 B .. 5 MiB`), whitelist MIME y *magic bytes* reales.
 * Lanza `422 UnprocessableEntityError` con código de regla específico si algo incumple la política.
 */
export function validateAttachmentPolicy(input: ValidateAttachmentInput): ValidatedAttachment {
  if (input.currentEntityAttachmentCount >= MAX_ATTACHMENTS_PER_ENTITY) {
    throw new UnprocessableEntityError(ATTACHMENT_ERRORS.MAX_ATTACHMENTS_REACHED, {
      details: { rule: 'MAX_ATTACHMENTS_REACHED', maxAttachments: MAX_ATTACHMENTS_PER_ENTITY },
    });
  }

  const data = input.bytes instanceof Uint8Array ? input.bytes : new Uint8Array(input.bytes);
  if (data.byteLength === 0) {
    throw new UnprocessableEntityError(ATTACHMENT_ERRORS.FILE_EMPTY, {
      details: { rule: 'FILE_EMPTY' },
    });
  }
  if (data.byteLength > MAX_ATTACHMENT_SIZE_BYTES) {
    throw new UnprocessableEntityError(ATTACHMENT_ERRORS.FILE_TOO_LARGE, {
      details: { rule: 'FILE_TOO_LARGE', maxSizeBytes: MAX_ATTACHMENT_SIZE_BYTES, actualBytes: data.byteLength },
    });
  }

  const declared = normalizeDeclaredMime(input.declaredMimeType);
  const detectedBinary = detectBinaryMimeFromMagicBytes(data);

  let verifiedMime: AllowedAttachmentMimeType | null = null;

  if (detectedBinary !== null) {
    // Los magic bytes reales prevalecen; si el cliente declaró un MIME concreto distinto (no genérico), es spoofing.
    if (declared === '' || declared === 'application/octet-stream' || declared === detectedBinary) {
      verifiedMime = detectedBinary;
    } else {
      verifiedMime = null;
    }
  } else if (declared === 'text/plain' || declared === 'text/csv') {
    if (validateTextContent(data)) {
      verifiedMime = declared;
    }
  } else if (declared !== '' && !ALLOWED_SET.has(declared)) {
    verifiedMime = null;
  }

  if (verifiedMime === null) {
    throw new UnprocessableEntityError(ATTACHMENT_ERRORS.INVALID_FILE_TYPE, {
      details: { rule: 'INVALID_FILE_TYPE', declaredMimeType: declared || null },
    });
  }

  const rawName = input.nombreOriginal.trim();
  const safeDisplayName = rawName.length > 0 ? rawName.slice(0, 200) : 'archivo';
  const nombreSaneado = sanitizeAttachmentFilename(safeDisplayName);

  return {
    mimeType: verifiedMime,
    tamanoBytes: data.byteLength,
    nombreOriginal: safeDisplayName,
    nombreSaneado,
  };
}

const ATTACHMENT_ENTITY_FOLDER: Readonly<Record<AttachmentEntityType, string>> = {
  CLIENTE: 'clients',
  FACTURA: 'invoices',
  PRESUPUESTO: 'quotes',
};

const ATTACHMENT_DOCUMENT_TYPE: Readonly<Record<AttachmentEntityType, DocumentType>> = {
  CLIENTE: 'ADJUNTO_CLIENTE',
  FACTURA: 'ADJUNTO_FACTURA',
  PRESUPUESTO: 'EVIDENCIA_PRESUPUESTO',
};

export function attachmentDocumentTypeForEntity(entidadTipo: AttachmentEntityType): DocumentType {
  return ATTACHMENT_DOCUMENT_TYPE[entidadTipo];
}

/** Clave canónica R2 para adjuntos: `attachments/{clients|invoices|quotes}/{entidadId}/{uuid}_{nombreSaneado}`. */
export function buildAttachmentR2Key(
  entidadTipo: AttachmentEntityType,
  entidadId: string,
  uuid: string,
  nombreSaneado: string,
): string {
  return `${R2_PREFIXES.attachments}${ATTACHMENT_ENTITY_FOLDER[entidadTipo]}/${entidadId}/${uuid}_${nombreSaneado}`;
}

/** Clave canónica R2 para PDFs legales inmutables: `invoices/{anio}/{prefijoSerie}/{documentoId}.pdf`. */
export function buildLegalPdfR2Key(anio: number, prefijoSerie: string, documentoId: string): string {
  const safePrefix = prefijoSerie.trim().replace(/[^A-Za-z0-9_-]/g, '');
  return `${R2_PREFIXES.invoices}${anio}/${safePrefix}/${documentoId}.pdf`;
}
