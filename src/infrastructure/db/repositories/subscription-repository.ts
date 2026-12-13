import { and, asc, count, desc, eq, getTableColumns, isNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { AccessScopeFilter } from '../../../application/clients/ports';
import type {
  HistoryRecord,
  HistoryView,
  ISubscriptionRepository,
  ISubscriptionScopeResolver,
  ProposalApprovalFactsRecord,
  SubscriptionChanges,
  SubscriptionListFilter,
  SubscriptionRecord,
  SubscriptionView,
  TierReviewFilter,
  TierReviewRow,
  UpdateSubscriptionOptions,
} from '../../../application/subscriptions/ports';
import type { BusinessDate } from '../../../shared/datetime';
import type { AppDatabase } from '../client';
import {
  asignacionesClientes,
  clientes,
  historicoTarifas,
  planesTarifarios,
  propuestasAjuste,
  suscripciones,
  tramosAnuales,
  usuarios,
  type HistoricoTarifaRow,
  type SuscripcionRow,
} from '../schema';
import { clientScopeCondition, isUniqueViolation, likePattern, toBool, toInt, type SqliteBatch } from './scope-sql';

/**
 * Columna de cliente **cualificada** para el filtro de cartera: dentro de subconsultas correlacionadas
 * (también en `UPDATE`) una columna sin prefijo se resolvería contra la tabla interna.
 */
const SUB_CLIENT_COLUMN = sql.raw('suscripciones.cliente_id');

export function toSubscriptionRecord(row: SuscripcionRow): SubscriptionRecord {
  return {
    id: row.id,
    clienteId: row.clienteId,
    planTarifarioId: row.planTarifarioId,
    tramoAnualId: row.tramoAnualId,
    responsableUsuarioId: row.responsableUsuarioId,
    fechaInicio: row.fechaInicio as BusinessDate,
    fechaFin: row.fechaFin as BusinessDate | null,
    fechaBajaEfectiva: row.fechaBajaEfectiva as BusinessDate | null,
    fechaPausaInicio: row.fechaPausaInicio as BusinessDate | null,
    fechaReactivacionPrevista: row.fechaReactivacionPrevista as BusinessDate | null,
    motivoPausa: row.motivoPausa,
    avisoReactivacionEmitidoEn: row.avisoReactivacionEmitidoEn,
    estado: row.estado,
    motivoEstado: row.motivoEstado,
    tarifaAcordadaCents: row.tarifaAcordadaCents,
    divisa: row.divisa,
    condicionesPagoDias: row.condicionesPagoDias,
    condicionesPago: row.condicionesPago,
    estrategiaProrrateo: row.estrategiaProrrateo,
    prorrateoInicialCents: row.prorrateoInicialCents,
    prorrateoDiasFacturados: row.prorrateoDiasFacturados,
    prorrateoDiasMes: row.prorrateoDiasMes,
    prorrateoFormula: row.prorrateoFormula,
    enlaceContrato: row.enlaceContrato,
    conservaRecobroPendiente: toBool(row.conservaRecobroPendiente),
    ultimaRevisionTramoFecha: row.ultimaRevisionTramoFecha as BusinessDate | null,
    creadoPorUsuarioId: row.creadoPorUsuarioId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toHistoryRecord(row: HistoricoTarifaRow): HistoryRecord {
  return {
    id: row.id,
    suscripcionId: row.suscripcionId,
    tramoAnualId: row.tramoAnualId,
    fechaInicioVigencia: row.fechaInicioVigencia as BusinessDate,
    fechaFinVigencia: row.fechaFinVigencia as BusinessDate | null,
    importeTarifaCents: row.importeTarifaCents,
    divisa: row.divisa,
    motivoCambio: row.motivoCambio,
    propuestaAjusteId: row.propuestaAjusteId,
    registradoPorUsuarioId: row.registradoPorUsuarioId,
    createdAt: row.createdAt,
  };
}

function toSubscriptionValues(record: SubscriptionRecord) {
  return { ...record, conservaRecobroPendiente: toInt(record.conservaRecobroPendiente) };
}

function toChangeValues(changes: SubscriptionChanges) {
  const { conservaRecobroPendiente, ...rest } = changes;
  return { ...rest, ...(conservaRecobroPendiente === undefined ? {} : { conservaRecobroPendiente: toInt(conservaRecobroPendiente) }) };
}

const responsable = alias(usuarios, 'responsable');

/** Pausa con reactivación prevista alcanzada (FR-54). */
function reactivationDue(today: BusinessDate): SQL {
  return sql`(${suscripciones.estado} = 'SUSPENDIDA' AND ${suscripciones.fechaReactivacionPrevista} IS NOT NULL AND ${suscripciones.fechaReactivacionPrevista} <= ${today})`;
}

/**
 * Repositorio D1 de suscripciones e histórico de tarifas (consultas Drizzle parametrizadas). El alcance de
 * cartera de un `LECTOR` se aplica siempre con `clientScopeCondition()` y las escrituras multi-tabla se hacen
 * en una única transacción `db.batch()` con guarda de versión.
 */
export class SubscriptionRepository implements ISubscriptionRepository, ISubscriptionScopeResolver {
  constructor(private readonly db: AppDatabase) {}

  private viewQuery() {
    return this.db
      .select({
        sub: getTableColumns(suscripciones),
        clienteNombre: clientes.nombre,
        planCodigo: planesTarifarios.codigo,
        planNombre: planesTarifarios.nombre,
        tramoNombre: tramosAnuales.nombre,
        responsableId: responsable.id,
        responsableNombre: responsable.nombre,
        responsableEmail: responsable.email,
        assignedUserId: asignacionesClientes.usuarioId,
      })
      .from(suscripciones)
      .innerJoin(clientes, eq(clientes.id, suscripciones.clienteId))
      .innerJoin(planesTarifarios, eq(planesTarifarios.id, suscripciones.planTarifarioId))
      .leftJoin(tramosAnuales, eq(tramosAnuales.id, suscripciones.tramoAnualId))
      .leftJoin(responsable, eq(responsable.id, suscripciones.responsableUsuarioId))
      .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, suscripciones.clienteId));
  }

  private toView(row: Awaited<ReturnType<ReturnType<SubscriptionRepository['viewQuery']>['all']>>[number]): SubscriptionView {
    return {
      ...toSubscriptionRecord(row.sub),
      clienteNombre: row.clienteNombre,
      planCodigo: row.planCodigo,
      planNombre: row.planNombre,
      tramoNombre: row.tramoNombre,
      responsable:
        row.responsableId === null ? null : { id: row.responsableId, nombre: row.responsableNombre ?? '', email: row.responsableEmail ?? '' },
      assignedUserId: row.assignedUserId,
    };
  }

  async findById(id: string): Promise<SubscriptionRecord | null> {
    const row = await this.db.select().from(suscripciones).where(eq(suscripciones.id, id)).get();
    return row ? toSubscriptionRecord(row) : null;
  }

  async findView(id: string): Promise<SubscriptionView | null> {
    const row = await this.viewQuery().where(eq(suscripciones.id, id)).get();
    return row ? this.toView(row) : null;
  }

  async list(filter: SubscriptionListFilter, scope: AccessScopeFilter): Promise<{ items: SubscriptionView[]; total: number }> {
    const conditions: SQL[] = [];
    const scopeCondition = clientScopeCondition(scope, SUB_CLIENT_COLUMN);
    if (scopeCondition) conditions.push(scopeCondition);
    if (filter.clienteId !== undefined) conditions.push(eq(suscripciones.clienteId, filter.clienteId));
    if (filter.planTarifarioId !== undefined) conditions.push(eq(suscripciones.planTarifarioId, filter.planTarifarioId));
    if (filter.estado !== undefined) conditions.push(eq(suscripciones.estado, filter.estado));
    if (filter.q !== undefined) {
      const pattern = likePattern(filter.q);
      const search = or(
        sql`lower(${clientes.nombre}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${planesTarifarios.nombre}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${planesTarifarios.codigo}) LIKE ${pattern} ESCAPE '\\'`,
      );
      if (search) conditions.push(search);
    }
    if (filter.reactivacionPendiente === true) conditions.push(reactivationDue(filter.today));
    if (filter.activacionFutura === true) {
      conditions.push(sql`(${suscripciones.estado} = 'PENDIENTE' AND ${suscripciones.fechaInicio} > ${filter.today})`);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, totals] = await Promise.all([
      this.viewQuery()
        .where(where)
        .orderBy(asc(sql`lower(${clientes.nombre})`), desc(suscripciones.fechaInicio), asc(suscripciones.id))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db
        .select({ total: count() })
        .from(suscripciones)
        .innerJoin(clientes, eq(clientes.id, suscripciones.clienteId))
        .innerJoin(planesTarifarios, eq(planesTarifarios.id, suscripciones.planTarifarioId))
        .where(where),
    ]);
    return { items: rows.map((row) => this.toView(row)), total: totals[0]?.total ?? 0 };
  }

  async countReactivationsDue(scope: AccessScopeFilter, today: BusinessDate): Promise<number> {
    const conditions: SQL[] = [reactivationDue(today)];
    const scopeCondition = clientScopeCondition(scope, SUB_CLIENT_COLUMN);
    if (scopeCondition) conditions.push(scopeCondition);
    const row = await this.db
      .select({ total: count() })
      .from(suscripciones)
      .where(and(...conditions))
      .get();
    return row?.total ?? 0;
  }

  async insertWithInitialHistory(
    record: SubscriptionRecord,
    history: HistoryRecord,
  ): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_LIVE_SUBSCRIPTION' }> {
    try {
      await this.db.batch([this.db.insert(suscripciones).values(toSubscriptionValues(record)), this.db.insert(historicoTarifas).values(history)]);
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_LIVE_SUBSCRIPTION' };
      throw error;
    }
  }

  async update(
    id: string,
    expectedVersion: number,
    changes: SubscriptionChanges,
    now: string,
    options: UpdateSubscriptionOptions = {},
  ): Promise<SubscriptionRecord | null> {
    const statements: unknown[] = [];
    if (options.syncInitialHistoryStart !== undefined) {
      // Solo el tramo inicial abierto (sin propuesta) de una suscripción que aún no ha empezado; misma guarda de versión.
      statements.push(
        this.db
          .update(historicoTarifas)
          .set({ fechaInicioVigencia: options.syncInitialHistoryStart })
          .where(
            and(
              eq(historicoTarifas.suscripcionId, id),
              isNull(historicoTarifas.propuestaAjusteId),
              isNull(historicoTarifas.fechaFinVigencia),
              sql`EXISTS (SELECT 1 FROM suscripciones gs WHERE gs.id = ${id} AND gs.version = ${expectedVersion})`,
            ),
          ),
      );
    }
    statements.push(
      this.db
        .update(suscripciones)
        .set({ ...toChangeValues(changes), version: sql`${suscripciones.version} + 1`, updatedAt: now })
        .where(and(eq(suscripciones.id, id), eq(suscripciones.version, expectedVersion)))
        .returning(),
    );
    const results = await this.db.batch(statements as SqliteBatch);
    const rows = results[results.length - 1] as SuscripcionRow[] | undefined;
    const updated = Array.isArray(rows) ? rows[0] : undefined;
    return updated ? toSubscriptionRecord(updated) : null;
  }

  async markReactivationNotices(scope: AccessScopeFilter, today: BusinessDate, now: string, subscriptionId?: string): Promise<SubscriptionRecord[]> {
    const conditions: SQL[] = [reactivationDue(today), isNull(suscripciones.avisoReactivacionEmitidoEn)];
    if (subscriptionId !== undefined) conditions.push(eq(suscripciones.id, subscriptionId));
    const scopeCondition = clientScopeCondition(scope, SUB_CLIENT_COLUMN);
    if (scopeCondition) conditions.push(scopeCondition);
    // `UPDATE … WHERE aviso IS NULL RETURNING`: atómico e idempotente; nunca modifica `estado` ni `version`.
    const rows = await this.db
      .update(suscripciones)
      .set({ avisoReactivacionEmitidoEn: now })
      .where(and(...conditions))
      .returning();
    return rows.map(toSubscriptionRecord);
  }

  async listHistory(subscriptionId: string): Promise<HistoryView[]> {
    const rows = await this.db
      .select({
        h: getTableColumns(historicoTarifas),
        tramoNombre: tramosAnuales.nombre,
        userNombre: usuarios.nombre,
        userEmail: usuarios.email,
      })
      .from(historicoTarifas)
      .innerJoin(usuarios, eq(usuarios.id, historicoTarifas.registradoPorUsuarioId))
      .leftJoin(tramosAnuales, eq(tramosAnuales.id, historicoTarifas.tramoAnualId))
      .where(eq(historicoTarifas.suscripcionId, subscriptionId))
      .orderBy(desc(historicoTarifas.fechaInicioVigencia), desc(historicoTarifas.createdAt), desc(historicoTarifas.id));
    return rows.map((row) => ({
      ...toHistoryRecord(row.h),
      tramoNombre: row.tramoNombre,
      registradoPor: { id: row.h.registradoPorUsuarioId, nombre: row.userNombre, email: row.userEmail },
    }));
  }

  async findOpenHistory(subscriptionId: string): Promise<HistoryRecord | null> {
    const row = await this.db
      .select()
      .from(historicoTarifas)
      .where(and(eq(historicoTarifas.suscripcionId, subscriptionId), isNull(historicoTarifas.fechaFinVigencia)))
      .orderBy(desc(historicoTarifas.fechaInicioVigencia), desc(historicoTarifas.createdAt))
      .get();
    return row ? toHistoryRecord(row) : null;
  }

  async listTierReviews(filter: TierReviewFilter, scope: AccessScopeFilter): Promise<{ items: TierReviewRow[]; total: number }> {
    const referencia = sql`COALESCE(${suscripciones.ultimaRevisionTramoFecha}, ${suscripciones.fechaInicio})`;
    const pendientes = sql<number>`(SELECT COUNT(*) FROM propuestas_ajuste pp WHERE pp.suscripcion_id = suscripciones.id AND pp.estado = 'PENDIENTE')`;
    const conditions: SQL[] = [
      eq(suscripciones.estado, 'ACTIVA'),
      sql`EXISTS (SELECT 1 FROM tramos_anuales ta WHERE ta.plan_tarifario_id = suscripciones.plan_tarifario_id AND ta.activo = 1)`,
    ];
    const scopeCondition = clientScopeCondition(scope, SUB_CLIENT_COLUMN);
    if (scopeCondition) conditions.push(scopeCondition);
    if (filter.soloElegibles) conditions.push(sql`(${referencia} <= ${filter.cutoff} OR ${pendientes} > 0)`);
    const where = and(...conditions);

    const [rows, totals] = await Promise.all([
      this.db
        .select({
          suscripcionId: suscripciones.id,
          clienteId: suscripciones.clienteId,
          clienteNombre: clientes.nombre,
          assignedUserId: asignacionesClientes.usuarioId,
          planTarifarioId: suscripciones.planTarifarioId,
          planNombre: planesTarifarios.nombre,
          tramoAnualId: suscripciones.tramoAnualId,
          tramoNombre: tramosAnuales.nombre,
          tarifaAcordadaCents: suscripciones.tarifaAcordadaCents,
          divisa: suscripciones.divisa,
          fechaInicio: suscripciones.fechaInicio,
          ultimaRevisionTramoFecha: suscripciones.ultimaRevisionTramoFecha,
          propuestasPendientes: pendientes,
        })
        .from(suscripciones)
        .innerJoin(clientes, eq(clientes.id, suscripciones.clienteId))
        .innerJoin(planesTarifarios, eq(planesTarifarios.id, suscripciones.planTarifarioId))
        .leftJoin(tramosAnuales, eq(tramosAnuales.id, suscripciones.tramoAnualId))
        .leftJoin(asignacionesClientes, eq(asignacionesClientes.clienteId, suscripciones.clienteId))
        .where(where)
        .orderBy(asc(referencia), asc(suscripciones.id))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db.select({ total: count() }).from(suscripciones).where(where),
    ]);
    return {
      items: rows.map((row) => ({
        ...row,
        fechaInicio: row.fechaInicio as BusinessDate,
        ultimaRevisionTramoFecha: row.ultimaRevisionTramoFecha as BusinessDate | null,
        propuestasPendientes: Number(row.propuestasPendientes),
      })),
      total: totals[0]?.total ?? 0,
    };
  }

  /* -------------------------------- ISubscriptionScopeResolver (Proxy) -------------------------------- */

  async findSubscriptionClientId(subscriptionId: string): Promise<string | null> {
    const row = await this.db.select({ clienteId: suscripciones.clienteId }).from(suscripciones).where(eq(suscripciones.id, subscriptionId)).get();
    return row?.clienteId ?? null;
  }

  async findProposalApprovalFacts(proposalId: string): Promise<ProposalApprovalFactsRecord | null> {
    const row = await this.db
      .select({
        proposalId: propuestasAjuste.id,
        clienteId: suscripciones.clienteId,
        solicitadoPorUsuarioId: propuestasAjuste.solicitadoPorUsuarioId,
        diferenciaCents: propuestasAjuste.diferenciaCents,
        importeAnteriorCents: propuestasAjuste.importeAnteriorCents,
        esRetroactiva: propuestasAjuste.esRetroactiva,
      })
      .from(propuestasAjuste)
      .innerJoin(suscripciones, eq(suscripciones.id, propuestasAjuste.suscripcionId))
      .where(eq(propuestasAjuste.id, proposalId))
      .get();
    return row ? { ...row, esRetroactiva: toBool(row.esRetroactiva) } : null;
  }
}
