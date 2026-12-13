import { and, count, desc, eq, getTableColumns, isNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { AccessScopeFilter } from '../../../application/clients/ports';
import type {
  ApproveProposalCommand,
  IPriceProposalRepository,
  ProposalListFilter,
  ProposalRecord,
  ProposalView,
} from '../../../application/subscriptions/ports';
import type { BusinessDate } from '../../../shared/datetime';
import type { AppDatabase } from '../client';
import { clientes, historicoTarifas, planesTarifarios, propuestasAjuste, suscripciones, tramosAnuales, usuarios, type PropuestaAjusteRow } from '../schema';
import { clientScopeCondition, toBool, toD1Statement, toInt } from './scope-sql';

const SUB_CLIENT_COLUMN = sql.raw('suscripciones.cliente_id');
const tramoActual = alias(tramosAnuales, 'tramo_actual');
const tramoPropuesto = alias(tramosAnuales, 'tramo_propuesto');
const solicitante = alias(usuarios, 'solicitante');
const evaluador = alias(usuarios, 'evaluador');

function toProposalRecord(row: PropuestaAjusteRow): ProposalRecord {
  return {
    id: row.id,
    suscripcionId: row.suscripcionId,
    origen: row.origen,
    tramoActualId: row.tramoActualId,
    tramoPropuestoId: row.tramoPropuestoId,
    fechaSolicitud: row.fechaSolicitud as BusinessDate,
    fechaVigenciaAplicacion: row.fechaVigenciaAplicacion as BusinessDate,
    importeAnteriorCents: row.importeAnteriorCents,
    importePropuestoCents: row.importePropuestoCents,
    diferenciaCents: row.diferenciaCents,
    divisa: row.divisa,
    volumenFacturacionAnualCents: row.volumenFacturacionAnualCents,
    fuenteFacturacion: row.fuenteFacturacion,
    esRetroactiva: toBool(row.esRetroactiva),
    requiereRegularizacion: toBool(row.requiereRegularizacion),
    regularizacionConfirmada: toBool(row.regularizacionConfirmada),
    motivo: row.motivo,
    estado: row.estado,
    solicitadoPorUsuarioId: row.solicitadoPorUsuarioId,
    evaluadoPorUsuarioId: row.evaluadoPorUsuarioId,
    fechaEvaluacion: row.fechaEvaluacion,
    comentariosEvaluacion: row.comentariosEvaluacion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Repositorio D1 de `propuestas_ajuste`. La aprobación es una única transacción D1 en la que todas las
 * sentencias comparten la misma guarda (propuesta aún `PENDIENTE` + versión esperada de la suscripción):
 * o se aplica todo (cierre del histórico previo, nuevo histórico, suscripción y propuesta) o nada.
 */
export class ProposalRepository implements IPriceProposalRepository {
  constructor(private readonly db: AppDatabase) {}

  private viewQuery() {
    return this.db
      .select({
        p: getTableColumns(propuestasAjuste),
        clienteId: suscripciones.clienteId,
        clienteNombre: clientes.nombre,
        planNombre: planesTarifarios.nombre,
        tramoActualNombre: tramoActual.nombre,
        tramoPropuestoNombre: tramoPropuesto.nombre,
        solicitanteNombre: solicitante.nombre,
        solicitanteEmail: solicitante.email,
        evaluadorId: evaluador.id,
        evaluadorNombre: evaluador.nombre,
        evaluadorEmail: evaluador.email,
      })
      .from(propuestasAjuste)
      .innerJoin(suscripciones, eq(suscripciones.id, propuestasAjuste.suscripcionId))
      .innerJoin(clientes, eq(clientes.id, suscripciones.clienteId))
      .innerJoin(planesTarifarios, eq(planesTarifarios.id, suscripciones.planTarifarioId))
      .innerJoin(solicitante, eq(solicitante.id, propuestasAjuste.solicitadoPorUsuarioId))
      .leftJoin(tramoActual, eq(tramoActual.id, propuestasAjuste.tramoActualId))
      .leftJoin(tramoPropuesto, eq(tramoPropuesto.id, propuestasAjuste.tramoPropuestoId))
      .leftJoin(evaluador, eq(evaluador.id, propuestasAjuste.evaluadoPorUsuarioId));
  }

  private toView(row: Awaited<ReturnType<ReturnType<ProposalRepository['viewQuery']>['all']>>[number]): ProposalView {
    return {
      ...toProposalRecord(row.p),
      clienteId: row.clienteId,
      clienteNombre: row.clienteNombre,
      planNombre: row.planNombre,
      tramoActualNombre: row.tramoActualNombre,
      tramoPropuestoNombre: row.tramoPropuestoNombre,
      solicitadoPor: { id: row.p.solicitadoPorUsuarioId, nombre: row.solicitanteNombre, email: row.solicitanteEmail },
      evaluadoPor:
        row.evaluadorId === null ? null : { id: row.evaluadorId, nombre: row.evaluadorNombre ?? '', email: row.evaluadorEmail ?? '' },
    };
  }

  async insert(record: ProposalRecord): Promise<void> {
    await this.db
      .insert(propuestasAjuste)
      .values({
        ...record,
        esRetroactiva: toInt(record.esRetroactiva),
        requiereRegularizacion: toInt(record.requiereRegularizacion),
        regularizacionConfirmada: toInt(record.regularizacionConfirmada),
      })
      .run();
  }

  async findById(id: string): Promise<ProposalView | null> {
    const row = await this.viewQuery().where(eq(propuestasAjuste.id, id)).get();
    return row ? this.toView(row) : null;
  }

  async list(filter: ProposalListFilter, scope: AccessScopeFilter): Promise<{ items: ProposalView[]; total: number }> {
    const conditions: SQL[] = [];
    const scopeCondition = clientScopeCondition(scope, SUB_CLIENT_COLUMN);
    if (scopeCondition) conditions.push(scopeCondition);
    if (filter.estado !== undefined) conditions.push(eq(propuestasAjuste.estado, filter.estado));
    if (filter.origen !== undefined) conditions.push(eq(propuestasAjuste.origen, filter.origen));
    if (filter.suscripcionId !== undefined) conditions.push(eq(propuestasAjuste.suscripcionId, filter.suscripcionId));
    if (filter.clienteId !== undefined) conditions.push(eq(suscripciones.clienteId, filter.clienteId));
    if (filter.soloRetroactivas === true) conditions.push(eq(propuestasAjuste.esRetroactiva, 1));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, totals] = await Promise.all([
      this.viewQuery()
        .where(where)
        .orderBy(sql`CASE WHEN ${propuestasAjuste.estado} = 'PENDIENTE' THEN 0 ELSE 1 END`, desc(propuestasAjuste.createdAt), desc(propuestasAjuste.id))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db
        .select({ total: count() })
        .from(propuestasAjuste)
        .innerJoin(suscripciones, eq(suscripciones.id, propuestasAjuste.suscripcionId))
        .where(where),
    ]);
    return { items: rows.map((row) => this.toView(row)), total: totals[0]?.total ?? 0 };
  }

  async listForSubscription(subscriptionId: string): Promise<ProposalView[]> {
    const rows = await this.viewQuery()
      .where(eq(propuestasAjuste.suscripcionId, subscriptionId))
      .orderBy(desc(propuestasAjuste.createdAt), desc(propuestasAjuste.id));
    return rows.map((row) => this.toView(row));
  }

  async approve(command: ApproveProposalCommand): Promise<boolean> {
    const { proposalId, subscriptionId, expectedSubscriptionVersion: version, newHistory: h, now } = command;
    const pending = sql`EXISTS (SELECT 1 FROM propuestas_ajuste gp WHERE gp.id = ${proposalId} AND gp.estado = 'PENDIENTE')`;
    const versionMatches = sql`EXISTS (SELECT 1 FROM suscripciones gs WHERE gs.id = ${subscriptionId} AND gs.version = ${version})`;
    const changes = command.subscriptionChanges;

    const statements: D1PreparedStatement[] = [];
    if (command.previousHistory !== null) {
      statements.push(
        toD1Statement(
          this.db,
          this.db
            .update(historicoTarifas)
            .set({ fechaFinVigencia: command.previousHistory.fechaFinVigencia })
            .where(and(eq(historicoTarifas.id, command.previousHistory.id), isNull(historicoTarifas.fechaFinVigencia), pending, versionMatches)),
        ),
      );
    }
    statements.push(
      toD1Statement(
        this.db,
        sql`
        INSERT INTO historico_tarifas
          (id, suscripcion_id, tramo_anual_id, fecha_inicio_vigencia, fecha_fin_vigencia, importe_tarifa_cents, divisa,
           motivo_cambio, propuesta_ajuste_id, registrado_por_usuario_id, created_at)
        SELECT ${h.id}, ${h.suscripcionId}, ${h.tramoAnualId}, ${h.fechaInicioVigencia}, NULL, ${h.importeTarifaCents}, ${h.divisa},
               ${h.motivoCambio}, ${h.propuestaAjusteId}, ${h.registradoPorUsuarioId}, ${h.createdAt}
        WHERE ${pending} AND ${versionMatches}`,
      ),
      toD1Statement(
        this.db,
        this.db
          .update(suscripciones)
          .set({
            tarifaAcordadaCents: changes.tarifaAcordadaCents,
            tramoAnualId: changes.tramoAnualId,
            ...(changes.ultimaRevisionTramoFecha === undefined ? {} : { ultimaRevisionTramoFecha: changes.ultimaRevisionTramoFecha }),
            ...(changes.prorrateo ?? {}),
            version: sql`${suscripciones.version} + 1`,
            updatedAt: now,
          })
          .where(and(eq(suscripciones.id, subscriptionId), eq(suscripciones.version, version), pending)),
      ),
      toD1Statement(
        this.db,
        this.db
          .update(propuestasAjuste)
          .set({
            estado: 'APROBADA',
            evaluadoPorUsuarioId: command.evaluadoPorUsuarioId,
            fechaEvaluacion: now,
            comentariosEvaluacion: command.comentariosEvaluacion,
            regularizacionConfirmada: toInt(command.regularizacionConfirmada),
            updatedAt: now,
          })
          .where(
            and(
              eq(propuestasAjuste.id, proposalId),
              eq(propuestasAjuste.estado, 'PENDIENTE'),
              sql`EXISTS (SELECT 1 FROM historico_tarifas gh WHERE gh.id = ${h.id})`,
              sql`EXISTS (SELECT 1 FROM suscripciones gs WHERE gs.id = ${subscriptionId} AND gs.version = ${version + 1})`,
            ),
          ),
      ),
    );
    const results = await this.db.$client.batch(statements);
    return (results[results.length - 1]?.meta.changes ?? 0) === 1;
  }

  async reject(id: string, evaluadoPorUsuarioId: string, comentarios: string, now: string): Promise<ProposalRecord | null> {
    const row = await this.db
      .update(propuestasAjuste)
      .set({ estado: 'RECHAZADA', evaluadoPorUsuarioId, fechaEvaluacion: now, comentariosEvaluacion: comentarios, updatedAt: now })
      .where(and(eq(propuestasAjuste.id, id), eq(propuestasAjuste.estado, 'PENDIENTE')))
      .returning()
      .get();
    return row ? toProposalRecord(row) : null;
  }
}
