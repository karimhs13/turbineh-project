import { R2_PREFIXES } from './prefixes';
import { UnprocessableEntityError } from '../../shared/errors';

/**
 * Almacenamiento en Cloudflare R2 para artefactos de Gobierno (`SLICE-12`):
 * - `gestoria/{periodoId}/v{version}.zip` (inmutable)
 * - `backups/{fechaUTC}_{backupId}/backup.json.gz` (comprimido nativamente con `CompressionStream('gzip')`)
 * Compatible 100 % con Cloudflare Workers (V8 isolate) sin dependencias nativas de Node.
 */

export interface IGovernanceStoragePort {
  putGestoriaZip(r2Key: string, zipBytes: Uint8Array, sha256: string): Promise<void>;
  getGestoriaZip(r2Key: string): Promise<Uint8Array | null>;
  putBackupGzip(r2Key: string, gzBytes: Uint8Array, sha256: string): Promise<void>;
  getBackupGzip(r2Key: string): Promise<Uint8Array | null>;
  deleteExpiredBackupObject(r2Key: string): Promise<void>;
}

/** Comprime un `Uint8Array` en formato `gzip` usando la Web Streams API (`CompressionStream`). */
export async function gzipCompress(bytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy]).stream().pipeThrough(new CompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

/** Descomprime un `Uint8Array` en formato `gzip` usando la Web Streams API (`DecompressionStream`). */
export async function gzipDecompress(gzBytes: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(gzBytes.byteLength);
  copy.set(gzBytes);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

export class R2GovernanceStorage implements IGovernanceStoragePort {
  constructor(private readonly bucket: R2Bucket) {}

  async putGestoriaZip(r2Key: string, zipBytes: Uint8Array, sha256: string): Promise<void> {
    if (!r2Key.startsWith(R2_PREFIXES.gestoria)) {
      throw new UnprocessableEntityError('Clave R2 inválida para paquete de gestoría.');
    }
    const copy = new Uint8Array(zipBytes.byteLength);
    copy.set(zipBytes);
    await this.bucket.put(r2Key, copy, {
      httpMetadata: { contentType: 'application/zip' },
      customMetadata: { sha256, immutable: '1' },
    });
  }

  async getGestoriaZip(r2Key: string): Promise<Uint8Array | null> {
    if (!r2Key.startsWith(R2_PREFIXES.gestoria)) return null;
    const obj = await this.bucket.get(r2Key);
    if (obj === null) return null;
    return new Uint8Array(await obj.arrayBuffer());
  }

  async putBackupGzip(r2Key: string, gzBytes: Uint8Array, sha256: string): Promise<void> {
    if (!r2Key.startsWith(R2_PREFIXES.backups)) {
      throw new UnprocessableEntityError('Clave R2 inválida para copia de seguridad.');
    }
    const copy = new Uint8Array(gzBytes.byteLength);
    copy.set(gzBytes);
    await this.bucket.put(r2Key, copy, {
      httpMetadata: { contentType: 'application/gzip' },
      customMetadata: { sha256 },
    });
  }

  async getBackupGzip(r2Key: string): Promise<Uint8Array | null> {
    if (!r2Key.startsWith(R2_PREFIXES.backups)) return null;
    const obj = await this.bucket.get(r2Key);
    if (obj === null) return null;
    return new Uint8Array(await obj.arrayBuffer());
  }

  async deleteExpiredBackupObject(r2Key: string): Promise<void> {
    if (!r2Key.startsWith(R2_PREFIXES.backups)) {
      throw new UnprocessableEntityError('Solo pueden eliminarse objetos expirados bajo el prefijo backups/.');
    }
    await this.bucket.delete(r2Key);
  }
}
