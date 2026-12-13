import { and, asc, count, desc, eq, gt, gte, isNotNull, isNull, lt, lte, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type {
  AccessScopeFilter,
  DelegationListFilter,
  DelegationRecord,
  DelegationView,
  IDelegationRepository,
  UserDirectoryEntry,
} from '../../../application/clients/ports';
import type { BusinessDate } from '../../../shared/datetime';
import type { EstadoDelegacion } from '../../../shared/schemas/delegations';
import type { AppDatabase } from '../client';
import { clientes, delegacionesTemporales, usuarios } from '../schema';
import { toBool, toInt } from './scope-sql';

type DelegationRow = typeof delegacionesTemporales.$inferSelect;

function toRecord(row: DelegationRow): DelegationRecord {
  return { ...row, activa: toBool(row.activa) };
}

const cedente = alias(usuarios, 'cedente');
const receptor = alias(usuarios, 'receptor');

/** Traducción SQL del estado efectivo (idéntica a `computeDelegationStatus` del dominio). */
function estadoCondition(estado: EstadoDelegacion, today: BusinessDate): SQL | undefined {
  const d = delegacionesTemporales;
  switch (estado) {
    case 'PROGRAMADA':
      return and(eq(d.activa, 1), gt(d.fechaInicio, today));
    case 'VIGENTE':
      return and(eq(d.activa, 1), lte(d.fechaInicio, today), gte(d.fechaFin, today));
    case 'EXPIRADA':
      return or(and(eq(d.activa, 0), isNull(d.finalizadaPorUsuarioId)), and(eq(d.activa, 1), lt(d.fechaFin, today)));
    case 'REVOCADA':
      return and(eq(d.activa, 0), isNotNull(d.finalizadaPorUsuarioId));
    default: {
      const exhaustive: never = estado;
      throw new RangeError(`Estado de delegación desconocido: ${String(exhaustive)}`);
    }
  }
}

/** Repositorio D1 de `delegaciones_temporales` (+ directorio mínimo de usuarios activos para selectores). */
export class DelegationRepository implements IDelegationRepository {
  constructor(private readonly db: AppDatabase) {}

  async syncExpired(today: BusinessDate, now: string, reason: string): Promise<DelegationRecord[]> {
    const rows = await this.db
      .update(delegacionesTemporales)
      .set({ activa: 0, finalizadaEn: now, motivoFinalizacion: reason, updatedAt: now })
      .where(and(eq(delegacionesTemporales.activa, 1), lt(delegacionesTemporales.fechaFin, today)))
      .returning();
    return rows.map(toRecord);
  }

  private viewQuery() {
    return this.db
      .select({
        delegation: delegacionesTemporales,
        cedenteNombre: cedente.nombre,
        cedenteEmail: cedente.email,
        receptorNombre: receptor.nombre,
        receptorEmail: receptor.email,
        clienteNombre: clientes.nombre,
      })
      .from(delegacionesTemporales)
      .innerJoin(cedente, eq(cedente.id, delegacionesTemporales.cedenteUsuarioId))
      .innerJoin(receptor, eq(receptor.id, delegacionesTemporales.receptorUsuarioId))
      .leftJoin(clientes, eq(clientes.id, delegacionesTemporales.clienteId));
  }

  private toView(row: {
    delegation: DelegationRow;
    cedenteNombre: string;
    cedenteEmail: string;
    receptorNombre: string;
    receptorEmail: string;
    clienteNombre: string | null;
  }): DelegationView {
    const record = toRecord(row.delegation);
    return {
      ...record,
      cedente: { id: record.cedenteUsuarioId, nombre: row.cedenteNombre, email: row.cedenteEmail },
      receptor: { id: record.receptorUsuarioId, nombre: row.receptorNombre, email: row.receptorEmail },
      cliente: record.clienteId === null ? null : { id: record.clienteId, nombre: row.clienteNombre ?? '' },
    };
  }

  async list(
    filter: DelegationListFilter,
    scope: AccessScopeFilter,
    today: BusinessDate,
  ): Promise<{ items: DelegationView[]; total: number }> {
    const d = delegacionesTemporales;
    const conditions: SQL[] = [];
    if (scope.mode === 'SCOPED') {
      const own = or(eq(d.cedenteUsuarioId, scope.userId), eq(d.receptorUsuarioId, scope.userId));
      if (own) conditions.push(own);
    }
    if (filter.estadoEfectivo !== undefined) {
      const estado = estadoCondition(filter.estadoEfectivo, today);
      if (estado) conditions.push(estado);
    }
    if (filter.cedenteUsuarioId !== undefined) conditions.push(eq(d.cedenteUsuarioId, filter.cedenteUsuarioId));
    if (filter.receptorUsuarioId !== undefined) conditions.push(eq(d.receptorUsuarioId, filter.receptorUsuarioId));
    if (filter.clienteId !== undefined) conditions.push(eq(d.clienteId, filter.clienteId));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    // En paralelo y no con `db.batch`: el batch de Drizzle sobre D1 mapea por nombre de columna (colisión de `nombre`).
    const [rows, totals] = await Promise.all([
      this.viewQuery()
        .where(where)
        .orderBy(desc(d.createdAt), asc(d.id))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db.select({ total: count() }).from(d).where(where),
    ]);
    return { items: rows.map((r) => this.toView(r)), total: totals[0]?.total ?? 0 };
  }

  async findById(id: string): Promise<DelegationView | null> {
    const row = await this.viewQuery().where(eq(delegacionesTemporales.id, id)).get();
    return row ? this.toView(row) : null;
  }

  async findActiveBetween(cedenteUsuarioId: string, receptorUsuarioId: string): Promise<DelegationRecord[]> {
    const rows = await this.db
      .select()
      .from(delegacionesTemporales)
      .where(
        and(
          eq(delegacionesTemporales.cedenteUsuarioId, cedenteUsuarioId),
          eq(delegacionesTemporales.receptorUsuarioId, receptorUsuarioId),
          eq(delegacionesTemporales.activa, 1),
        ),
      );
    return rows.map(toRecord);
  }

  async insert(record: DelegationRecord): Promise<void> {
    await this.db
      .insert(delegacionesTemporales)
      .values({ ...record, activa: toInt(record.activa) })
      .run();
  }

  async revoke(id: string, actorId: string, motivo: string, now: string): Promise<DelegationRecord | null> {
    const row = await this.db
      .update(delegacionesTemporales)
      .set({ activa: 0, finalizadaEn: now, finalizadaPorUsuarioId: actorId, motivoFinalizacion: motivo, updatedAt: now })
      .where(and(eq(delegacionesTemporales.id, id), eq(delegacionesTemporales.activa, 1)))
      .returning()
      .get();
    return row ? toRecord(row) : null;
  }

  async listActiveUsers(): Promise<UserDirectoryEntry[]> {
    return this.db
      .select({ id: usuarios.id, nombre: usuarios.nombre, email: usuarios.email, rol: usuarios.rol, estadoCuenta: usuarios.estadoCuenta })
      .from(usuarios)
      .where(eq(usuarios.estadoCuenta, 'ACTIVA'))
      .orderBy(asc(usuarios.nombre), asc(usuarios.id));
  }

  async findUser(id: string): Promise<UserDirectoryEntry | null> {
    const row = await this.db
      .select({ id: usuarios.id, nombre: usuarios.nombre, email: usuarios.email, rol: usuarios.rol, estadoCuenta: usuarios.estadoCuenta })
      .from(usuarios)
      .where(eq(usuarios.id, id))
      .get();
    return row ?? null;
  }
}
