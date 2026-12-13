import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { UserRef } from '../../../application/clients/ports';
import type { DocumentoRecord, IDocumentRepository } from '../../../application/documents/ports';
import { attachmentDocumentTypeForEntity } from '../../../domain/documents/attachment-policy';
import type { AttachmentEntityType } from '../../../shared/schemas/documents';
import type { AppDatabase } from '../client';
import { documentos, usuarios, type DocumentoRow } from '../schema';
import { toBool, toD1Statement, toInt } from './scope-sql';

function toDocumentoRecord(row: DocumentoRow): DocumentoRecord {
  return {
    id: row.id,
    tipoDocumento: row.tipoDocumento,
    entidadTipo: row.entidadTipo,
    entidadId: row.entidadId,
    clienteId: row.clienteId,
    nombreOriginal: row.nombreOriginal,
    mimeType: row.mimeType,
    tamanoBytes: row.tamanoBytes,
    sha256: row.sha256,
    r2Key: row.r2Key,
    inmutable: toBool(row.inmutable),
    subidoPorUsuarioId: row.subidoPorUsuarioId,
    createdAt: row.createdAt,
  };
}

/**
 * Repositorio D1 del catálogo privado `documentos` (FR-08, FR-77, FR-85, FR-86, Q-06, NFR-37).
 * Los triggers SQLite impiden actualizar o eliminar cualquier fila con `inmutable = 1`.
 */
export class DocumentRepository implements IDocumentRepository {
  constructor(private readonly db: AppDatabase) {}

  async findById(id: string): Promise<DocumentoRecord | null> {
    const row = await this.db.select().from(documentos).where(eq(documentos.id, id)).get();
    return row ? toDocumentoRecord(row) : null;
  }

  async findLegalPdf(tipoDocumento: 'FACTURA_PDF' | 'RECTIFICATIVA_PDF', entidadId: string): Promise<DocumentoRecord | null> {
    const row = await this.db
      .select()
      .from(documentos)
      .where(and(eq(documentos.tipoDocumento, tipoDocumento), eq(documentos.entidadId, entidadId)))
      .get();
    return row ? toDocumentoRecord(row) : null;
  }

  async listAttachmentsByEntity(entidadTipo: AttachmentEntityType, entidadId: string): Promise<DocumentoRecord[]> {
    const tipoDocumento = attachmentDocumentTypeForEntity(entidadTipo);
    const rows = await this.db
      .select()
      .from(documentos)
      .where(and(eq(documentos.entidadTipo, entidadTipo), eq(documentos.entidadId, entidadId), eq(documentos.tipoDocumento, tipoDocumento)))
      .orderBy(desc(documentos.createdAt), desc(documentos.id));
    return rows.map(toDocumentoRecord);
  }

  async countAttachmentsByEntity(entidadTipo: AttachmentEntityType, entidadId: string): Promise<number> {
    const tipoDocumento = attachmentDocumentTypeForEntity(entidadTipo);
    const rows = await this.db
      .select({ total: count() })
      .from(documentos)
      .where(and(eq(documentos.entidadTipo, entidadTipo), eq(documentos.entidadId, entidadId), eq(documentos.tipoDocumento, tipoDocumento)));
    return rows[0]?.total ?? 0;
  }

  async insert(record: DocumentoRecord): Promise<void> {
    await this.db.insert(documentos).values({
      ...record,
      inmutable: toInt(record.inmutable),
    });
  }

  /**
   * Inserta un adjunto (no inmutable) solo si la entidad sigue por debajo de `maxPorEntidad` adjuntos,
   * en una única sentencia `INSERT ... SELECT ... WHERE (SELECT COUNT(*) ...) < ?` (atómica en D1/SQLite, FR-85).
   * Devuelve `false` si el límite se alcanzó entre la validación previa y la inserción (subidas concurrentes).
   */
  async insertAttachmentWithinLimit(record: DocumentoRecord, maxPorEntidad: number): Promise<boolean> {
    const stmt = toD1Statement(
      this.db,
      sql`INSERT INTO documentos (id, tipo_documento, entidad_tipo, entidad_id, cliente_id, nombre_original, mime_type,
                                  tamano_bytes, sha256, r2_key, inmutable, subido_por_usuario_id, created_at)
          SELECT ${record.id}, ${record.tipoDocumento}, ${record.entidadTipo}, ${record.entidadId}, ${record.clienteId},
                 ${record.nombreOriginal}, ${record.mimeType}, ${record.tamanoBytes}, ${record.sha256}, ${record.r2Key},
                 0, ${record.subidoPorUsuarioId}, ${record.createdAt}
          WHERE (
            SELECT COUNT(*) FROM documentos d
            WHERE d.entidad_tipo = ${record.entidadTipo}
              AND d.entidad_id = ${record.entidadId}
              AND d.tipo_documento = ${record.tipoDocumento}
          ) < ${maxPorEntidad}`,
    );
    const result = await stmt.run();
    return (result.meta.changes ?? 0) === 1;
  }

  async deleteById(id: string): Promise<boolean> {
    const result = await this.db.delete(documentos).where(and(eq(documentos.id, id), eq(documentos.inmutable, 0))).returning({ id: documentos.id }).get();
    return result !== undefined;
  }

  async findUserRefs(ids: readonly string[]): Promise<Map<string, UserRef>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.db.select({ id: usuarios.id, nombre: usuarios.nombre, email: usuarios.email }).from(usuarios).where(inArray(usuarios.id, unique));
    return new Map(rows.map((r) => [r.id, r]));
  }
}
