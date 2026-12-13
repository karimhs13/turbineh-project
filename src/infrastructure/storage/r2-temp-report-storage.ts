import type {
  ITempReportStoragePort,
  StoreTempReportObjectInput,
} from '../../application/reporting/ports';
import { assertTempReportR2Key } from '../../domain/reporting/temp-report-policy';

/**
 * Adaptador de Cloudflare R2 estrictamente acotado al prefijo `tmp/reports/` (`NFR-26`, `FR-77`).
 * Cualquier operación (`put`, `get`, `delete`) valida el prefijo antes de tocar el bucket, haciendo
 * imposible alterar o borrar objetos legales de `invoices/`, `attachments/`, `gestoria/` o `backups/`.
 */
export class R2TempReportStorage implements ITempReportStoragePort {
  constructor(private readonly bucket: R2Bucket) {}

  async putTempReport(input: StoreTempReportObjectInput): Promise<void> {
    const safeKey = assertTempReportR2Key(input.r2Key);
    await this.bucket.put(safeKey, input.bytes, {
      httpMetadata: { contentType: input.mimeType },
      customMetadata: {
        reportId: input.metadata.reportId,
        tipoInforme: input.metadata.tipoInforme,
        formato: input.metadata.formato,
        requestedByUserId: input.metadata.requestedByUserId,
        expiresAt: input.metadata.expiresAt,
        sha256: input.metadata.sha256,
      },
    });
  }

  async getTempReport(r2Key: string): Promise<ArrayBuffer | null> {
    const safeKey = assertTempReportR2Key(r2Key);
    const obj = await this.bucket.get(safeKey);
    if (obj === null) return null;
    return obj.arrayBuffer();
  }

  async deleteTempReport(r2Key: string): Promise<void> {
    const safeKey = assertTempReportR2Key(r2Key);
    await this.bucket.delete(safeKey);
  }
}
