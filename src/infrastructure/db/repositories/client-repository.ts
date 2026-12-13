import { and, asc, count, desc, eq, isNotNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type {
  AccessScopeFilter,
  AssignmentRecord,
  ClientAccessInfo,
  ClientAggregate,
  ClientListFilter,
  ClientListItem,
  ClientRecord,
  ComercialChanges,
  DuplicateCandidate,
  FiscalChanges,
  IClientPortfolioResolver,
  IClientRepository,
  MergeCommand,
  MergeOutcome,
  NewClientBundle,
} from '../../../application/clients/ports';
import type { DelegationLike } from '../../../domain/clients/delegation-rules';
import { normalizeFiscalIdLoose } from '../../../domain/clients/fiscal-validation';
import type { AppDatabase } from '../client';
import {
  asignacionesClientes,
  clientes,
  clientesContactos,
  clientesEtiquetas,
  clientesPreferenciasUsuario,
  datosFiscales,
  delegacionesTemporales,
  personasContacto,
  usuarios,
} from '../schema';
import { clientScopeCondition, likePattern, toBool, toD1Statement, type SqliteBatch } from './scope-sql';

/** Expresión SQLite que genera un UUID v4 (para copias atómicas `INSERT … SELECT` en la fusión). */
const UUID_V4_SQL = sql.raw(
  "lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || " +
    "substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))",
);

const clientColumns = {
  id: clientes.id,
  nombre: clientes.nombre,
  sector: clientes.sector,
  ciudad: clientes.ciudad,
  provinciaEstado: clientes.provinciaEstado,
  paisComercial: clientes.paisComercial,
  web: clientes.web,
  notasComerciales: clientes.notasComerciales,
  estado: clientes.estado,
  motivoEstado: clientes.motivoEstado,
  creadoPorUsuarioId: clientes.creadoPorUsuarioId,
  version: clientes.version,
  createdAt: clientes.createdAt,
  updatedAt: clientes.updatedAt,
};

function pickClient(row: ClientRecord): ClientRecord {
  return {
    id: row.id,
    nombre: row.nombre,
    sector: row.sector,
    ciudad: row.ciudad,
    provinciaEstado: row.provinciaEstado,
    paisComercial: row.paisComercial,
    web: row.web,
    notasComerciales: row.notasComerciales,
    estado: row.estado,
    motivoEstado: row.motivoEstado,
    creadoPorUsuarioId: row.creadoPorUsuarioId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDelegationLike(row: typeof delegacionesTemporales.$inferSelect): DelegationLike {
  return {
    cedenteUsuarioId: row.cedenteUsuarioId,
    receptorUsuarioId: row.receptorUsuarioId,
    clienteId: row.clienteId,
    fechaInicio: row.fechaInicio,
    fechaFin: row.fechaFin,
    activa: toBool(row.activa),
    finalizadaPorUsuarioId: row.finalizadaPorUsuarioId,
  };
}

/**
 * Repositorio D1 de clientes (consultas Drizzle parametrizadas). Las escrituras multi-tabla usan
 * `db.batch()` (transacción D1) con guardas de versión para evitar mutaciones parciales.
 * Implementa también el resolvedor de cartera/delegaciones que usa `AuthorizationServiceProxy`.
 */
export class ClientRepository implements IClientRepository, IClientPortfolioResolver {
  constructor(private readonly db: AppDatabase) {}

  /* -------------------------------------------- Lectura -------------------------------------------- */

  async findById(id: string): Promise<ClientAggregate | null> {
    const row = await this.db
      .select({
        cliente: clientColumns,
        fiscalClienteId: datosFiscales.clienteId,
        idFiscal: datosFiscales.idFiscal,
        idFiscalNormalizado: datosFiscales.idFiscalNormalizado,
        razonSocial: datosFiscales.razonSocial,
        direccionFiscal: datosFiscales.direccionFiscal,
        codigoPostal: datosFiscales.codigoPostal,
        ciudadFiscal: datosFiscales.ciudadFiscal,
        pais: datosFiscales.pais,
        divisa: datosFiscales.divisa,
        condicionesPagoDias: datosFiscales.condicionesPagoDias,
        fiscalUpdatedAt: datosFiscales.updatedAt,
        asignadoUsuarioId: asignacionesClientes.usuarioId,
        asignadoPorUsuarioId: asignacionesClientes.asignadoPorUsuarioId,
        fechaAsignacion: asignacionesClientes.fechaAsignacion,
        motivoAsignacion: asignacionesClientes.motivo,
        usuarioNombre: usuarios.nombre,
        usuarioEmail: usuarios.email,
      })
      .from(clientes)
      .leftJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
      .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, clientes.id))
      .leftJoin(usuarios, eq(usuarios.id, asignacionesClientes.usuarioId))
      .where(eq(clientes.id, id))
      .get();
    if (!row) return null;
    return {
      cliente: pickClient(row.cliente),
      fiscal:
        row.fiscalClienteId === null
          ? null
          : {
              clienteId: row.fiscalClienteId,
              idFiscal: row.idFiscal ?? '',
              idFiscalNormalizado: row.idFiscalNormalizado ?? '',
              razonSocial: row.razonSocial ?? '',
              direccionFiscal: row.direccionFiscal ?? '',
              codigoPostal: row.codigoPostal,
              ciudadFiscal: row.ciudadFiscal ?? '',
              pais: row.pais ?? '',
              divisa: row.divisa ?? '',
              condicionesPagoDias: row.condicionesPagoDias,
              updatedAt: row.fiscalUpdatedAt ?? '',
            },
      asignacion:
        row.asignadoUsuarioId === null
          ? null
          : {
              clienteId: id,
              usuarioId: row.asignadoUsuarioId,
              asignadoPorUsuarioId: row.asignadoPorUsuarioId ?? '',
              fechaAsignacion: row.fechaAsignacion ?? '',
              motivo: row.motivoAsignacion,
              usuario: { id: row.asignadoUsuarioId, nombre: row.usuarioNombre ?? '', email: row.usuarioEmail ?? '' },
            },
    };
  }

  async list(filter: ClientListFilter, scope: AccessScopeFilter): Promise<{ items: ClientListItem[]; total: number }> {
    const conditions: SQL[] = [];
    const scopeCondition = clientScopeCondition(scope, clientes.id);
    if (scopeCondition) conditions.push(scopeCondition);

    if (filter.search !== undefined && filter.search.length > 0) {
      const pattern = likePattern(filter.search);
      const fiscalPattern = likePattern(normalizeFiscalIdLoose(filter.search));
      const search = or(
        sql`lower(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${datosFiscales.razonSocial}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${datosFiscales.idFiscalNormalizado}) LIKE ${fiscalPattern} ESCAPE '\\'`,
        sql`lower(${clientes.ciudad}) LIKE ${pattern} ESCAPE '\\'`,
      );
      if (search) conditions.push(search);
    }
    if (filter.pais !== undefined) conditions.push(eq(clientes.paisComercial, filter.pais));
    if (filter.ciudad !== undefined) conditions.push(sql`lower(${clientes.ciudad}) = lower(${filter.ciudad})`);
    if (filter.sector !== undefined) conditions.push(sql`lower(${clientes.sector}) = lower(${filter.sector})`);
    if (filter.estado !== undefined) conditions.push(eq(clientes.estado, filter.estado));
    if (filter.asignadoAUsuarioId !== undefined) conditions.push(eq(asignacionesClientes.usuarioId, filter.asignadoAUsuarioId));
    if (filter.etiquetaId !== undefined) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM clientes_etiquetas ce WHERE ce.cliente_id = ${clientes.id} AND ce.etiqueta_id = ${filter.etiquetaId})`,
      );
    }
    if (filter.favoritos === true) conditions.push(eq(clientesPreferenciasUsuario.favorito, 1));
    if (filter.recientes === true) conditions.push(isNotNull(clientesPreferenciasUsuario.ultimoAccesoAt));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const direction = filter.sortDir === 'asc' ? asc : desc;
    const sortColumn = {
      nombre: sql`lower(${clientes.nombre})`,
      updatedAt: sql`${clientes.updatedAt}`,
      createdAt: sql`${clientes.createdAt}`,
      ultimoAcceso: sql`${clientesPreferenciasUsuario.ultimoAccesoAt}`,
    }[filter.sortBy];

    const accesoVia =
      scope.mode === 'ALL'
        ? sql<string>`'GLOBAL'`
        : sql<string>`CASE WHEN ${asignacionesClientes.usuarioId} = ${scope.userId} THEN 'CARTERA' ELSE 'DELEGACION' END`;
    const prefJoin = and(eq(clientesPreferenciasUsuario.clienteId, clientes.id), eq(clientesPreferenciasUsuario.usuarioId, filter.actorUserId));

    // Lecturas en paralelo (no `db.batch`): el batch de Drizzle sobre D1 mapea por nombre de columna y
    // `clientes.nombre` colisionaría con `usuarios.nombre`.
    const [rows, totals] = await Promise.all([
      this.db
        .select({
          cliente: clientColumns,
          razonSocial: datosFiscales.razonSocial,
          idFiscal: datosFiscales.idFiscal,
          paisFiscal: datosFiscales.pais,
          divisa: datosFiscales.divisa,
          responsableId: asignacionesClientes.usuarioId,
          responsableNombre: usuarios.nombre,
          responsableEmail: usuarios.email,
          favorito: clientesPreferenciasUsuario.favorito,
          ultimoAccesoAt: clientesPreferenciasUsuario.ultimoAccesoAt,
          accesoVia,
        })
        .from(clientes)
        .leftJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
        .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, clientes.id))
        .leftJoin(usuarios, eq(usuarios.id, asignacionesClientes.usuarioId))
        .leftJoin(clientesPreferenciasUsuario, prefJoin)
        .where(where)
        .orderBy(direction(sortColumn), asc(clientes.id))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db
        .select({ total: count() })
        .from(clientes)
        .leftJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
        .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, clientes.id))
        .leftJoin(clientesPreferenciasUsuario, prefJoin)
        .where(where),
    ]);

    return {
      items: rows.map((row) => ({
        cliente: pickClient(row.cliente),
        fiscal:
          row.idFiscal === null
            ? null
            : { razonSocial: row.razonSocial ?? '', idFiscal: row.idFiscal, pais: row.paisFiscal ?? '', divisa: row.divisa ?? '' },
        responsable:
          row.responsableId === null
            ? null
            : { id: row.responsableId, nombre: row.responsableNombre ?? '', email: row.responsableEmail ?? '' },
        accesoVia: row.accesoVia === 'CARTERA' || row.accesoVia === 'DELEGACION' ? row.accesoVia : 'GLOBAL',
        favorito: row.favorito === 1,
        ultimoAccesoAt: row.ultimoAccesoAt ?? null,
      })),
      total: totals[0]?.total ?? 0,
    };
  }

  async findDuplicates(idFiscalNormalizado: string, excludeClientId?: string): Promise<DuplicateCandidate[]> {
    const conditions: SQL[] = [eq(datosFiscales.idFiscalNormalizado, idFiscalNormalizado)];
    if (excludeClientId !== undefined) conditions.push(ne(clientes.id, excludeClientId));
    const rows = await this.db
      .select({
        id: clientes.id,
        nombre: clientes.nombre,
        razonSocial: datosFiscales.razonSocial,
        idFiscal: datosFiscales.idFiscal,
        pais: datosFiscales.pais,
        estado: clientes.estado,
        assignedUserId: asignacionesClientes.usuarioId,
      })
      .from(datosFiscales)
      .innerJoin(clientes, eq(clientes.id, datosFiscales.clienteId))
      .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, clientes.id))
      .where(and(...conditions))
      .orderBy(asc(clientes.nombre), asc(clientes.id))
      .limit(20);
    return rows;
  }

  /* ------------------------------------------- Escritura ------------------------------------------- */

  async insert(bundle: NewClientBundle): Promise<void> {
    const statements: SqliteBatch = [this.db.insert(clientes).values(bundle.cliente), this.db.insert(datosFiscales).values(bundle.fiscal)];
    if (bundle.asignacion !== null) statements.push(this.db.insert(asignacionesClientes).values(bundle.asignacion));
    if (bundle.etiquetas.length > 0) {
      statements.push(
        this.db
          .insert(clientesEtiquetas)
          .values(
            bundle.etiquetas.map((e) => ({
              clienteId: bundle.cliente.id,
              etiquetaId: e.etiquetaId,
              asignadaPorUsuarioId: e.asignadaPorUsuarioId,
              createdAt: bundle.cliente.createdAt,
            })),
          )
          .onConflictDoNothing(),
      );
    }
    await this.db.batch(statements);
  }

  /** Guarda de versión evaluada sobre el estado previo (las tablas dependientes se actualizan antes). */
  private versionGuard(id: string, expectedVersion: number): SQL {
    return sql`EXISTS (SELECT 1 FROM clientes gc WHERE gc.id = ${id} AND gc.version = ${expectedVersion})`;
  }

  async update(
    id: string,
    expectedVersion: number,
    comercial: ComercialChanges,
    fiscal: FiscalChanges,
    now: string,
  ): Promise<ClientRecord | null> {
    const statements: BatchItem<'sqlite'>[] = [];
    if (Object.keys(fiscal).length > 0) {
      statements.push(
        this.db
          .update(datosFiscales)
          .set({ ...fiscal, updatedAt: now })
          .where(and(eq(datosFiscales.clienteId, id), this.versionGuard(id, expectedVersion))),
      );
    }
    statements.push(
      this.db
        .update(clientes)
        .set({ ...comercial, version: sql`${clientes.version} + 1`, updatedAt: now })
        .where(and(eq(clientes.id, id), eq(clientes.version, expectedVersion)))
        .returning(clientColumns),
    );
    const results = await this.db.batch(statements as SqliteBatch);
    const rows = results[results.length - 1] as ClientRecord[] | undefined;
    const updated = Array.isArray(rows) ? rows[0] : undefined;
    return updated ? pickClient(updated) : null;
  }

  async changeState(
    id: string,
    expectedVersion: number,
    estado: ClientRecord['estado'],
    motivoEstado: string | null,
    now: string,
  ): Promise<ClientRecord | null> {
    const updated = await this.db
      .update(clientes)
      .set({ estado, motivoEstado, version: sql`${clientes.version} + 1`, updatedAt: now })
      .where(and(eq(clientes.id, id), eq(clientes.version, expectedVersion)))
      .returning(clientColumns)
      .get();
    return updated ? pickClient(updated) : null;
  }

  async assign(
    id: string,
    expectedVersion: number,
    assignment: Omit<AssignmentRecord, 'clienteId'> | null,
    now: string,
  ): Promise<ClientRecord | null> {
    const guard = this.versionGuard(id, expectedVersion);
    const first =
      assignment === null
        ? sql`DELETE FROM asignaciones_clientes WHERE cliente_id = ${id} AND ${guard}`
        : sql`
            INSERT INTO asignaciones_clientes (cliente_id, usuario_id, asignado_por_usuario_id, fecha_asignacion, motivo)
            SELECT ${id}, ${assignment.usuarioId}, ${assignment.asignadoPorUsuarioId}, ${assignment.fechaAsignacion}, ${assignment.motivo}
            WHERE ${guard}
            ON CONFLICT (cliente_id) DO UPDATE SET
              usuario_id = excluded.usuario_id,
              asignado_por_usuario_id = excluded.asignado_por_usuario_id,
              fecha_asignacion = excluded.fecha_asignacion,
              motivo = excluded.motivo`;
    // Transacción D1: la guarda se evalúa antes de incrementar la versión del cliente.
    const results = await this.db.$client.batch([
      toD1Statement(this.db, first),
      toD1Statement(
        this.db,
        this.db
          .update(clientes)
          .set({ version: sql`${clientes.version} + 1`, updatedAt: now })
          .where(and(eq(clientes.id, id), eq(clientes.version, expectedVersion))),
      ),
    ]);
    if ((results[1]?.meta.changes ?? 0) === 0) return null;
    const updated = await this.db.select(clientColumns).from(clientes).where(eq(clientes.id, id)).get();
    return updated ? pickClient(updated) : null;
  }

  /**
   * Fusión asistida en una única transacción D1. Todas las sentencias comparten la misma guarda sobre
   * el estado previo (`source.version` y `target.version`); si alguna versión no coincide no se copia
   * nada ni se modifica ningún cliente. El origen pasa a `INACTIVO` (sin borrado físico).
   */
  async merge(command: MergeCommand): Promise<MergeOutcome> {
    const { sourceId, targetId, sourceVersion, targetVersion, now } = command;
    const guard = sql`(SELECT COUNT(*) FROM clientes mg WHERE (mg.id = ${sourceId} AND mg.version = ${sourceVersion}) OR (mg.id = ${targetId} AND mg.version = ${targetVersion})) = 2`;
    const enabledContacts = command.transferirContactos ? sql`1 = 1` : sql`1 = 0`;
    const enabledTags = command.transferirEtiquetas ? sql`1 = 1` : sql`1 = 0`;

    const [contactResult, tagResult, updatedResult] = await this.db.$client.batch<Record<string, unknown>>([
      toD1Statement(
        this.db,
        sql`
        INSERT OR IGNORE INTO clientes_contactos
          (id, cliente_id, persona_contacto_id, rol, idioma, activo, consentimiento_whatsapp, fecha_consentimiento, created_at, updated_at)
        SELECT ${UUID_V4_SQL}, ${targetId}, cc.persona_contacto_id, cc.rol, cc.idioma, cc.activo, cc.consentimiento_whatsapp,
               cc.fecha_consentimiento, ${now}, ${now}
        FROM clientes_contactos cc
        WHERE cc.cliente_id = ${sourceId} AND ${enabledContacts} AND ${guard}
        RETURNING id`,
      ),
      toD1Statement(
        this.db,
        sql`
        INSERT OR IGNORE INTO clientes_etiquetas (cliente_id, etiqueta_id, asignada_por_usuario_id, created_at)
        SELECT ${targetId}, ce.etiqueta_id, ${command.actorId}, ${now}
        FROM clientes_etiquetas ce
        WHERE ce.cliente_id = ${sourceId} AND ${enabledTags} AND ${guard}
        RETURNING etiqueta_id`,
      ),
      toD1Statement(
        this.db,
        sql`
        UPDATE clientes SET
          version = version + 1,
          updated_at = ${now},
          estado = CASE WHEN id = ${sourceId} THEN 'INACTIVO' ELSE estado END,
          motivo_estado = CASE WHEN id = ${sourceId} THEN ${command.motivoEstadoOrigen} ELSE motivo_estado END
        WHERE id IN (${sourceId}, ${targetId}) AND ${guard}
        RETURNING id`,
      ),
    ]);
    const contactRows = contactResult?.results ?? [];
    const tagRows = tagResult?.results ?? [];
    const updatedRows = updatedResult?.results ?? [];
    if (updatedRows.length !== 2) return { ok: false };
    return { ok: true, contactosTransferidos: contactRows.length, etiquetasTransferidas: tagRows.length };
  }

  /* ------------------------------------- Preferencias personales ------------------------------------- */

  async getPreference(userId: string, clienteId: string): Promise<{ favorito: boolean; ultimoAccesoAt: string | null } | null> {
    const row = await this.db
      .select({ favorito: clientesPreferenciasUsuario.favorito, ultimoAccesoAt: clientesPreferenciasUsuario.ultimoAccesoAt })
      .from(clientesPreferenciasUsuario)
      .where(and(eq(clientesPreferenciasUsuario.usuarioId, userId), eq(clientesPreferenciasUsuario.clienteId, clienteId)))
      .get();
    return row ? { favorito: row.favorito === 1, ultimoAccesoAt: row.ultimoAccesoAt } : null;
  }

  async setFavorite(userId: string, clienteId: string, favorito: boolean, now: string): Promise<void> {
    await this.db
      .insert(clientesPreferenciasUsuario)
      .values({ usuarioId: userId, clienteId, favorito: favorito ? 1 : 0, updatedAt: now })
      .onConflictDoUpdate({
        target: [clientesPreferenciasUsuario.usuarioId, clientesPreferenciasUsuario.clienteId],
        set: { favorito: favorito ? 1 : 0, updatedAt: now },
      })
      .run();
  }

  async touchLastAccess(userId: string, clienteId: string, now: string): Promise<void> {
    await this.db
      .insert(clientesPreferenciasUsuario)
      .values({ usuarioId: userId, clienteId, favorito: 0, ultimoAccesoAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: [clientesPreferenciasUsuario.usuarioId, clientesPreferenciasUsuario.clienteId],
        set: { ultimoAccesoAt: now, updatedAt: now },
      })
      .run();
  }

  /* ------------------------------- IClientPortfolioResolver (Proxy) ------------------------------- */

  async findActiveDelegationsForReceptor(userId: string): Promise<DelegationLike[]> {
    const rows = await this.db
      .select()
      .from(delegacionesTemporales)
      .where(and(eq(delegacionesTemporales.receptorUsuarioId, userId), eq(delegacionesTemporales.activa, 1)));
    return rows.map(toDelegationLike);
  }

  async resolveClientAccess(userId: string, clienteId: string): Promise<ClientAccessInfo | null> {
    const [clientRows, delegationRows] = await this.db.batch([
      this.db
        .select({ id: clientes.id, estado: clientes.estado, assignedUserId: asignacionesClientes.usuarioId })
        .from(clientes)
        .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, clientes.id))
        .where(eq(clientes.id, clienteId)),
      this.db
        .select()
        .from(delegacionesTemporales)
        .where(and(eq(delegacionesTemporales.receptorUsuarioId, userId), eq(delegacionesTemporales.activa, 1))),
    ]);
    const client = clientRows[0];
    if (!client) return null;
    return {
      clienteId: client.id,
      estado: client.estado,
      assignedUserId: client.assignedUserId ?? null,
      delegations: delegationRows.map(toDelegationLike),
    };
  }

  async findContactLinkedClients(personaContactoId: string): Promise<Array<{ clienteId: string; assignedUserId: string | null }> | null> {
    const [persona, links] = await this.db.batch([
      this.db.select({ id: personasContacto.id }).from(personasContacto).where(eq(personasContacto.id, personaContactoId)),
      this.db
        .select({ clienteId: clientesContactos.clienteId, assignedUserId: asignacionesClientes.usuarioId })
        .from(clientesContactos)
        .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, clientesContactos.clienteId))
        .where(eq(clientesContactos.personaContactoId, personaContactoId)),
    ]);
    if (persona.length === 0) return null;
    return links.map((l) => ({ clienteId: l.clienteId, assignedUserId: l.assignedUserId ?? null }));
  }

  async findDelegationParties(delegationId: string): Promise<{ cedenteUsuarioId: string; receptorUsuarioId: string } | null> {
    const row = await this.db
      .select({ cedenteUsuarioId: delegacionesTemporales.cedenteUsuarioId, receptorUsuarioId: delegacionesTemporales.receptorUsuarioId })
      .from(delegacionesTemporales)
      .where(eq(delegacionesTemporales.id, delegationId))
      .get();
    return row ?? null;
  }
}
