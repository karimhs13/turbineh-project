import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import type {
  ITemplateRepository,
  TemplateListFilter,
  TemplateRecord,
  TemplateVersionRecord,
  TemplateWithVersions,
} from '../../../application/communications/ports';
import type { AppDatabase } from '../client';
import {
  plantillasNotificacion,
  plantillasNotificacionVersiones,
  usuarios,
  type CanalEnvio,
  type CodigoPlantilla,
  type PlantillaNotificacionRow,
} from '../schema';
import { toBool, toD1Statement, toInt } from './scope-sql';

function toTemplateRecord(row: PlantillaNotificacionRow): TemplateRecord {
  return {
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    tipo: row.tipo,
    canal: row.canal,
    idioma: row.idioma,
    asunto: row.asunto,
    contenido: row.contenido,
    versionActual: row.versionActual,
    activa: toBool(row.activa),
    creadoPorUsuarioId: row.creadoPorUsuarioId,
    actualizadoPorUsuarioId: row.actualizadoPorUsuarioId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Repositorio D1 de `plantillas_notificacion` y su historial inmutable `plantillas_notificacion_versiones` (FR-79, FR-80). */
export class TemplateRepository implements ITemplateRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(filter: TemplateListFilter): Promise<TemplateRecord[]> {
    const conditions: SQL[] = [];
    if (filter.codigo !== undefined) conditions.push(eq(plantillasNotificacion.codigo, filter.codigo));
    if (filter.tipo !== undefined) conditions.push(eq(plantillasNotificacion.tipo, filter.tipo));
    if (filter.canal !== undefined) conditions.push(eq(plantillasNotificacion.canal, filter.canal));
    if (filter.idioma !== undefined) conditions.push(eq(plantillasNotificacion.idioma, filter.idioma));
    if (filter.activa !== undefined) conditions.push(eq(plantillasNotificacion.activa, toInt(filter.activa)));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await this.db
      .select()
      .from(plantillasNotificacion)
      .where(where)
      .orderBy(asc(plantillasNotificacion.codigo), asc(plantillasNotificacion.canal), asc(plantillasNotificacion.idioma));

    return rows.map(toTemplateRecord);
  }

  private async loadVersions(plantillaId: string): Promise<TemplateVersionRecord[]> {
    const rows = await this.db
      .select({
        v: plantillasNotificacionVersiones,
        creadoPorNombre: usuarios.nombre,
      })
      .from(plantillasNotificacionVersiones)
      .leftJoin(usuarios, eq(usuarios.id, plantillasNotificacionVersiones.creadoPorUsuarioId))
      .where(eq(plantillasNotificacionVersiones.plantillaId, plantillaId))
      .orderBy(desc(plantillasNotificacionVersiones.numeroVersion));

    return rows.map((row) => ({
      id: row.v.id,
      plantillaId: row.v.plantillaId,
      numeroVersion: row.v.numeroVersion,
      asunto: row.v.asunto,
      contenido: row.v.contenido,
      motivoCambio: row.v.motivoCambio,
      creadoPorUsuarioId: row.v.creadoPorUsuarioId,
      creadoPorNombre: row.creadoPorNombre,
      createdAt: row.v.createdAt,
    }));
  }

  async findById(id: string): Promise<TemplateWithVersions | null> {
    const row = await this.db.select().from(plantillasNotificacion).where(eq(plantillasNotificacion.id, id)).get();
    if (!row) return null;
    const versiones = await this.loadVersions(row.id);
    return { ...toTemplateRecord(row), versiones };
  }

  async findActiveCandidates(codigo: CodigoPlantilla, canal: CanalEnvio): Promise<TemplateRecord[]> {
    const rows = await this.db
      .select()
      .from(plantillasNotificacion)
      .where(
        and(
          eq(plantillasNotificacion.codigo, codigo),
          eq(plantillasNotificacion.canal, canal),
          eq(plantillasNotificacion.activa, 1),
        ),
      );
    return rows.map(toTemplateRecord);
  }

  async insertWithInitialVersion(
    template: TemplateRecord,
    initialVersion: Omit<TemplateVersionRecord, 'creadoPorNombre'>,
  ): Promise<TemplateWithVersions> {
    await this.db.$client.batch([
      toD1Statement(
        this.db,
        this.db.insert(plantillasNotificacion).values({
          id: template.id,
          codigo: template.codigo,
          nombre: template.nombre,
          tipo: template.tipo,
          canal: template.canal,
          idioma: template.idioma,
          asunto: template.asunto,
          contenido: template.contenido,
          versionActual: template.versionActual,
          activa: toInt(template.activa),
          creadoPorUsuarioId: template.creadoPorUsuarioId,
          actualizadoPorUsuarioId: template.actualizadoPorUsuarioId,
          version: template.version,
          createdAt: template.createdAt,
          updatedAt: template.updatedAt,
        }),
      ),
      toD1Statement(
        this.db,
        this.db.insert(plantillasNotificacionVersiones).values({
          id: initialVersion.id,
          plantillaId: initialVersion.plantillaId,
          numeroVersion: initialVersion.numeroVersion,
          asunto: initialVersion.asunto,
          contenido: initialVersion.contenido,
          motivoCambio: initialVersion.motivoCambio,
          creadoPorUsuarioId: initialVersion.creadoPorUsuarioId,
          createdAt: initialVersion.createdAt,
        }),
      ),
    ]);
    const loaded = await this.findById(template.id);
    if (loaded === null) throw new Error('Error inesperado al recuperar la plantilla recién creada.');
    return loaded;
  }

  async updateWithOptionalVersion(params: {
    id: string;
    expectedVersion: number;
    changes: {
      nombre?: string;
      asunto?: string | null;
      contenido?: string;
      activa?: boolean;
      versionActual?: number;
      actualizadoPorUsuarioId: string;
    };
    newVersionRow: Omit<TemplateVersionRecord, 'creadoPorNombre'> | null;
    now: string;
  }): Promise<TemplateWithVersions | null> {
    const { id, expectedVersion, changes, newVersionRow, now } = params;
    const statements: D1PreparedStatement[] = [
      toD1Statement(
        this.db,
        this.db
          .update(plantillasNotificacion)
          .set({
            ...(changes.nombre === undefined ? {} : { nombre: changes.nombre }),
            ...(changes.asunto === undefined ? {} : { asunto: changes.asunto }),
            ...(changes.contenido === undefined ? {} : { contenido: changes.contenido }),
            ...(changes.activa === undefined ? {} : { activa: toInt(changes.activa) }),
            ...(changes.versionActual === undefined ? {} : { versionActual: changes.versionActual }),
            actualizadoPorUsuarioId: changes.actualizadoPorUsuarioId,
            version: sql`${plantillasNotificacion.version} + 1`,
            updatedAt: now,
          })
          .where(and(eq(plantillasNotificacion.id, id), eq(plantillasNotificacion.version, expectedVersion))),
      ),
    ];

    if (newVersionRow !== null) {
      // Solo inserta la nueva versión si el UPDATE inmediatamente anterior se aplicó (changes() = 1).
      statements.push(
        toD1Statement(
          this.db,
          sql`INSERT INTO plantillas_notificacion_versiones
              (id, plantilla_id, numero_version, asunto, contenido, motivo_cambio, creado_por_usuario_id, created_at)
              SELECT ${newVersionRow.id}, ${newVersionRow.plantillaId}, ${newVersionRow.numeroVersion},
                     ${newVersionRow.asunto}, ${newVersionRow.contenido}, ${newVersionRow.motivoCambio},
                     ${newVersionRow.creadoPorUsuarioId}, ${newVersionRow.createdAt}
              WHERE changes() = 1`,
        ),
      );
    }

    const results = await this.db.$client.batch(statements);
    if ((results[0]?.meta.changes ?? 0) !== 1) return null;
    return this.findById(id);
  }
}
