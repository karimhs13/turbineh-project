import { and, desc, eq, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AccessScopeFilter } from '../../../application/clients/ports';
import type {
  AlertRuleRecord,
  ApprovalDeputyRecord,
  ApprovalRecord,
  CommandLogRecord,
  CommentRecord,
  IOperationsRepository,
  NewApprovalRecord,
  NewNotificationRecord,
  NotificationPreferenceRecord,
  NotificationRecord,
  OperationsUserInfo,
} from '../../../application/operations/ports';
import type {
  InvoiceDeviationSample,
  OperationalFailureSample,
  UpcomingDueInvoiceSample,
} from '../../../domain/operations/alert-strategy';
import {
  addDaysBusinessDate,
  diffDaysBusinessDate,
  parseBusinessDate,
  type BusinessDate,
  type UtcIsoString,
} from '../../../shared/datetime';
import type {
  BandejaNotificaciones,
  CanalNotificacion,
  DestinatarioNotificacion,
  EntidadAprobacion,
  EntidadComentario,
  EstadoNotificacion,
  EstadoSolicitud,
  TipoComentario,
  TipoNotificacion,
  TipoOperacionAprobacion,
} from '../../../shared/operations';
import type { PrioridadIncidencia } from '../../../shared/payments';
import type {
  DailyWorkbenchInvoiceItem,
  DailyWorkbenchPaymentItem,
  DailyWorkbenchReviewItem,
  UserRef,
} from '../../../shared/schemas/operations';
import type { AppDatabase } from '../client';
import { usuarios } from '../schema/auth';
import { facturas } from '../schema/billing';
import { asignacionesClientes, clientes } from '../schema/clients';
import { facturasControlComunicacion } from '../schema/communications';
import { facturasRectificativas } from '../schema/documents';
import {
  comandosEjecutados,
  comentariosInternos,
  notificacionesInternas,
  preferenciasNotificacionUsuario,
  reglasAlertaCorporativa,
  solicitudesAprobacion,
  suplentesAprobacion,
} from '../schema/operations';
import {
  discrepanciasCobro,
  eventosCobro,
  expedientesIncobrables,
  incidenciasFacturacion,
} from '../schema/payments';
import { propuestasAjuste, suscripciones } from '../schema/subscriptions';
import { tareasBatch } from '../schema/batch';
import { clientScopeCondition, isUniqueViolation, toBool, toInt } from './scope-sql';

function mapApproval(row: typeof solicitudesAprobacion.$inferSelect, clienteNombre: string): ApprovalRecord {
  return {
    id: row.id,
    tipoOperacion: row.tipoOperacion,
    entidadTipo: row.entidadTipo,
    entidadId: row.entidadId,
    clienteId: row.clienteId,
    clienteNombre,
    titulo: row.titulo,
    motivo: row.motivo,
    importeCents: row.importeCents,
    divisa: row.divisa,
    importeMonedaBaseCents: row.importeMonedaBaseCents,
    monedaBaseSnapshot: row.monedaBaseSnapshot,
    payloadJson: row.payloadJson,
    estado: row.estado,
    solicitanteUsuarioId: row.solicitanteUsuarioId,
    aprobadorAsignadoUsuarioId: row.aprobadorAsignadoUsuarioId,
    aprobadorOriginalUsuarioId: row.aprobadorOriginalUsuarioId,
    resueltoPorUsuarioId: row.resueltoPorUsuarioId,
    comentariosResolucion: row.comentariosResolucion,
    fechaSolicitud: row.fechaSolicitud,
    fechaResolucion: row.fechaResolucion,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapDeputy(row: typeof suplentesAprobacion.$inferSelect): ApprovalDeputyRecord {
  return {
    id: row.id,
    titularUsuarioId: row.titularUsuarioId,
    suplenteUsuarioId: row.suplenteUsuarioId,
    fechaInicio: parseBusinessDate(row.fechaInicio),
    fechaFin: parseBusinessDate(row.fechaFin),
    motivo: row.motivo,
    activa: toBool(row.activa),
    creadoPorUsuarioId: row.creadoPorUsuarioId,
    revocadoPorUsuarioId: row.revocadoPorUsuarioId,
    revocadoEn: row.revocadoEn,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapCommandLog(row: typeof comandosEjecutados.$inferSelect): CommandLogRecord {
  return {
    id: row.id,
    commandType: row.commandType,
    entidadTipo: row.entidadTipo,
    entidadId: row.entidadId,
    reversible: toBool(row.reversible),
    estado: row.estado,
    beforeSnapshotJson: row.beforeSnapshotJson,
    afterSnapshotJson: row.afterSnapshotJson,
    motivo: row.motivo,
    ejecutadoPorUsuarioId: row.ejecutadoPorUsuarioId,
    ejecutadoEn: row.ejecutadoEn,
    deshechoPorUsuarioId: row.deshechoPorUsuarioId,
    deshechoEn: row.deshechoEn,
    motivoDeshacer: row.motivoDeshacer,
    undoExpiresAt: row.undoExpiresAt,
  };
}

function mapAlertRule(row: typeof reglasAlertaCorporativa.$inferSelect): AlertRuleRecord {
  return {
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    descripcion: row.descripcion,
    tipoCondicion: row.tipoCondicion,
    umbralValor: row.umbralValor,
    parametrosJson: row.parametrosJson,
    prioridad: row.prioridad,
    canalDefecto: row.canalDefecto,
    destinatarioTipo: row.destinatarioTipo,
    activa: toBool(row.activa),
    configuradoPorUsuarioId: row.configuradoPorUsuarioId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapNotification(row: typeof notificacionesInternas.$inferSelect, clienteNombre: string | null): NotificationRecord {
  return {
    id: row.id,
    destinatarioUsuarioId: row.destinatarioUsuarioId,
    destinatarioTipo: row.destinatarioTipo,
    tipo: row.tipo,
    categoriaEvento: row.categoriaEvento,
    canal: row.canal,
    prioridad: row.prioridad,
    estado: row.estado,
    titulo: row.titulo,
    mensaje: row.mensaje,
    claveDeduplicacion: row.claveDeduplicacion,
    reglaAlertaId: row.reglaAlertaId,
    entidadTipo: row.entidadTipo,
    entidadId: row.entidadId,
    clienteId: row.clienteId,
    clienteNombre,
    enlaceRuta: row.enlaceRuta,
    leidaEn: row.leidaEn,
    atendidaPorUsuarioId: row.atendidaPorUsuarioId,
    atendidaEn: row.atendidaEn,
    resueltaPorUsuarioId: row.resueltaPorUsuarioId,
    resueltaEn: row.resueltaEn,
    notasResolucion: row.notasResolucion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapComment(row: typeof comentariosInternos.$inferSelect): CommentRecord {
  return {
    id: row.id,
    entidadTipo: row.entidadTipo,
    entidadId: row.entidadId,
    clienteId: row.clienteId,
    autorUsuarioId: row.autorUsuarioId,
    tipo: row.tipo,
    restringido: toBool(row.restringido),
    contenido: row.contenido,
    mencionesJson: row.mencionesJson,
    editado: toBool(row.editado),
    editadoEn: row.editadoEn,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Repositorio D1 (Drizzle) del Módulo 6 (Operativa Diaria — SLICE-10).
 */
export class OperationsRepository implements IOperationsRepository {
  constructor(private readonly db: AppDatabase) {}

  /* ------------------------------------ Usuarios ------------------------------------ */

  async findUsersByIds(ids: readonly string[]): Promise<Map<string, OperationsUserInfo>> {
    const unique = [...new Set(ids.filter((id) => id.length > 0))];
    const map = new Map<string, OperationsUserInfo>();
    if (unique.length === 0) return map;

    const rows = await this.db
      .select({
        id: usuarios.id,
        nombre: usuarios.nombre,
        email: usuarios.email,
        rol: usuarios.rol,
        estadoCuenta: usuarios.estadoCuenta,
      })
      .from(usuarios)
      .where(inArray(usuarios.id, unique));

    for (const r of rows) {
      map.set(r.id, {
        id: r.id,
        nombre: r.nombre,
        email: r.email,
        rol: r.rol,
        activo: r.estadoCuenta === 'ACTIVA',
      });
    }
    return map;
  }

  async findUserRefsByIds(ids: readonly string[]): Promise<Map<string, UserRef>> {
    const map = await this.findUsersByIds(ids);
    const refs = new Map<string, UserRef>();
    for (const [id, u] of map.entries()) {
      refs.set(id, { id: u.id, nombre: u.nombre, email: u.email });
    }
    return refs;
  }

  async findActiveUsersByEmails(emails: readonly string[]): Promise<OperationsUserInfo[]> {
    const normalized = [...new Set(emails.map((e) => e.toLowerCase()))];
    if (normalized.length === 0) return [];

    const rows = await this.db
      .select({
        id: usuarios.id,
        nombre: usuarios.nombre,
        email: usuarios.email,
        rol: usuarios.rol,
        estadoCuenta: usuarios.estadoCuenta,
      })
      .from(usuarios)
      .where(and(eq(usuarios.estadoCuenta, 'ACTIVA'), inArray(sql`lower(${usuarios.email})`, normalized)));

    return rows.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      email: r.email,
      rol: r.rol,
      activo: r.estadoCuenta === 'ACTIVA',
    }));
  }

  async listActiveCorporateUsers(): Promise<OperationsUserInfo[]> {
    const rows = await this.db
      .select({
        id: usuarios.id,
        nombre: usuarios.nombre,
        email: usuarios.email,
        rol: usuarios.rol,
        estadoCuenta: usuarios.estadoCuenta,
      })
      .from(usuarios)
      .where(eq(usuarios.estadoCuenta, 'ACTIVA'))
      .orderBy(usuarios.nombre);

    return rows.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      email: r.email,
      rol: r.rol,
      activo: true,
    }));
  }

  async hasUserClientAccess(usuarioId: string, clienteId: string, effectiveDate: BusinessDate): Promise<boolean> {
    const cond = clientScopeCondition({ mode: 'SCOPED', userId: usuarioId, effectiveDate }, clientes.id);
    const rows = await this.db
      .select({ id: clientes.id })
      .from(clientes)
      .where(and(eq(clientes.id, clienteId), cond))
      .limit(1);
    return rows.length > 0;
  }

  /* ------------------------------------ Scope helpers ------------------------------------ */

  async findApprovalAccessInfo(id: string): Promise<{ clienteId: string; solicitanteUsuarioId: string } | null> {
    const rows = await this.db
      .select({
        clienteId: solicitudesAprobacion.clienteId,
        solicitanteUsuarioId: solicitudesAprobacion.solicitanteUsuarioId,
      })
      .from(solicitudesAprobacion)
      .where(eq(solicitudesAprobacion.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findCommentEntityClientId(entidadTipo: EntidadComentario, entidadId: string): Promise<string | null> {
    if (entidadTipo === 'CLIENTE') {
      const rows = await this.db.select({ id: clientes.id }).from(clientes).where(eq(clientes.id, entidadId)).limit(1);
      return rows[0]?.id ?? null;
    }
    if (entidadTipo === 'FACTURA') {
      const rows = await this.db
        .select({ clienteId: facturas.clienteId })
        .from(facturas)
        .where(eq(facturas.id, entidadId))
        .limit(1);
      return rows[0]?.clienteId ?? null;
    }
    const rows = await this.db
      .select({ clienteId: incidenciasFacturacion.clienteId })
      .from(incidenciasFacturacion)
      .where(eq(incidenciasFacturacion.id, entidadId))
      .limit(1);
    return rows[0]?.clienteId ?? null;
  }

  async findCommentAccessInfo(
    id: string,
  ): Promise<{ clienteId: string; autorUsuarioId: string; tipo: TipoComentario } | null> {
    const rows = await this.db
      .select({
        clienteId: comentariosInternos.clienteId,
        autorUsuarioId: comentariosInternos.autorUsuarioId,
        tipo: comentariosInternos.tipo,
      })
      .from(comentariosInternos)
      .where(eq(comentariosInternos.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async findNotificationAccessInfo(
    id: string,
  ): Promise<{ destinatarioUsuarioId: string | null; destinatarioTipo: DestinatarioNotificacion } | null> {
    const rows = await this.db
      .select({
        destinatarioUsuarioId: notificacionesInternas.destinatarioUsuarioId,
        destinatarioTipo: notificacionesInternas.destinatarioTipo,
      })
      .from(notificacionesInternas)
      .where(eq(notificacionesInternas.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  /* ------------------------------------ Sync helpers (Observers) ------------------------------------ */

  async findClientResponsibleUserId(clienteId: string): Promise<string | null> {
    const rows = await this.db
      .select({ usuarioId: asignacionesClientes.usuarioId })
      .from(asignacionesClientes)
      .where(eq(asignacionesClientes.clienteId, clienteId))
      .limit(1);
    return rows[0]?.usuarioId ?? null;
  }

  async findInvoiceClientId(facturaId: string): Promise<string | null> {
    const rows = await this.db
      .select({ clienteId: facturas.clienteId })
      .from(facturas)
      .where(eq(facturas.id, facturaId))
      .limit(1);
    return rows[0]?.clienteId ?? null;
  }

  async findDefaultApproverUserId(): Promise<string | null> {
    const rows = await this.db
      .select({ id: usuarios.id })
      .from(usuarios)
      .where(and(eq(usuarios.rol, 'ADMINISTRADOR'), eq(usuarios.estadoCuenta, 'ACTIVA')))
      .orderBy(usuarios.createdAt)
      .limit(1);
    return rows[0]?.id ?? null;
  }

  async findInvoiceSyncInfo(facturaId: string) {
    const rows = await this.db
      .select({
        id: facturas.id,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        numeroFactura: facturas.numeroFactura,
        importeTotalCents: facturas.importeTotalCents,
        divisa: facturas.divisa,
        importeMonedaBaseCents: facturas.importeTotalMonedaBaseCents,
        monedaBaseSnapshot: facturas.monedaBaseSnapshot,
        version: facturas.version,
      })
      .from(facturas)
      .innerJoin(clientes, eq(facturas.clienteId, clientes.id))
      .where(eq(facturas.id, facturaId))
      .limit(1);
    const row = rows[0];
    if (row === undefined) return null;
    return {
      ...row,
      importeMonedaBaseCents: row.importeMonedaBaseCents ?? row.importeTotalCents,
      monedaBaseSnapshot: row.monedaBaseSnapshot ?? row.divisa,
    };
  }

  async findProposalSyncInfo(proposalId: string) {
    const rows = await this.db
      .select({
        id: propuestasAjuste.id,
        suscripcionId: propuestasAjuste.suscripcionId,
        clienteId: suscripciones.clienteId,
        clienteNombre: clientes.nombre,
        importePropuestoCents: propuestasAjuste.importePropuestoCents,
        divisa: propuestasAjuste.divisa,
        motivo: propuestasAjuste.motivo,
        requiereRegularizacion: propuestasAjuste.requiereRegularizacion,
      })
      .from(propuestasAjuste)
      .innerJoin(suscripciones, eq(propuestasAjuste.suscripcionId, suscripciones.id))
      .innerJoin(clientes, eq(suscripciones.clienteId, clientes.id))
      .where(eq(propuestasAjuste.id, proposalId))
      .limit(1);
    const row = rows[0];
    if (row === undefined) return null;
    return {
      ...row,
      requiereRegularizacion: toBool(row.requiereRegularizacion),
    };
  }

  async findCreditNoteSyncInfo(creditNoteId: string) {
    const rows = await this.db
      .select({
        id: facturasRectificativas.id,
        facturaOriginalId: facturasRectificativas.facturaOriginalId,
        clienteId: facturasRectificativas.clienteId,
        clienteNombre: clientes.nombre,
        importeRectificacionCents: facturasRectificativas.importeRectificacionCents,
        divisa: facturasRectificativas.divisa,
        importeMonedaBaseCents: facturasRectificativas.importeMonedaBaseCents,
        monedaBaseSnapshot: facturasRectificativas.monedaBaseSnapshot,
        tipoRectificacion: facturasRectificativas.tipoRectificacion,
        motivo: facturasRectificativas.motivo,
        version: facturasRectificativas.version,
      })
      .from(facturasRectificativas)
      .innerJoin(clientes, eq(facturasRectificativas.clienteId, clientes.id))
      .where(eq(facturasRectificativas.id, creditNoteId))
      .limit(1);
    const row = rows[0];
    if (row === undefined) return null;
    return {
      ...row,
      importeMonedaBaseCents: row.importeMonedaBaseCents ?? row.importeRectificacionCents,
      monedaBaseSnapshot: row.monedaBaseSnapshot ?? row.divisa,
    };
  }

  async findBadDebtSyncInfo(badDebtId: string) {
    const rows = await this.db
      .select({
        id: expedientesIncobrables.id,
        facturaId: expedientesIncobrables.facturaId,
        clienteId: expedientesIncobrables.clienteId,
        clienteNombre: clientes.nombre,
        importeIncobrableCents: expedientesIncobrables.importeIncobrableCents,
        divisa: expedientesIncobrables.divisa,
        importeMonedaBaseCents: expedientesIncobrables.importeMonedaBaseCents,
        monedaBaseSnapshot: expedientesIncobrables.monedaBaseSnapshot,
        justificacion: expedientesIncobrables.justificacion,
        version: expedientesIncobrables.version,
      })
      .from(expedientesIncobrables)
      .innerJoin(clientes, eq(expedientesIncobrables.clienteId, clientes.id))
      .where(eq(expedientesIncobrables.id, badDebtId))
      .limit(1);
    return rows[0] ?? null;
  }

  /* ------------------------------------ Aprobaciones y Suplentes ------------------------------------ */

  async createApprovalIfNotExists(record: NewApprovalRecord): Promise<boolean> {
    try {
      await this.db.insert(solicitudesAprobacion).values(record);
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async syncPendingApprovalResolution(input: {
    entidadTipo: EntidadAprobacion;
    entidadId: string;
    estado: 'APROBADA' | 'RECHAZADA' | 'CANCELADA';
    resueltoPorUsuarioId: string | null;
    comentariosResolucion: string | null;
    fechaResolucion: string;
    updatedAt: string;
  }): Promise<boolean> {
    const result = await this.db
      .update(solicitudesAprobacion)
      .set({
        estado: input.estado,
        resueltoPorUsuarioId: input.resueltoPorUsuarioId,
        comentariosResolucion: input.comentariosResolucion,
        fechaResolucion: input.fechaResolucion,
        version: sql`${solicitudesAprobacion.version} + 1`,
        updatedAt: input.updatedAt,
      })
      .where(
        and(
          eq(solicitudesAprobacion.entidadTipo, input.entidadTipo),
          eq(solicitudesAprobacion.entidadId, input.entidadId),
          eq(solicitudesAprobacion.estado, 'PENDIENTE'),
        ),
      )
      .returning({ id: solicitudesAprobacion.id });
    return result.length > 0;
  }

  async listApprovals(
    filter: {
      estado?: EstadoSolicitud;
      tipoOperacion?: TipoOperacionAprobacion;
      aprobadorId?: string;
      limit: number;
      offset: number;
    },
    scope: AccessScopeFilter,
    requesterOnlyOrScopeUserId: string | null,
  ): Promise<{ items: ApprovalRecord[]; total: number }> {
    const conditions: SQL[] = [];
    if (filter.estado) conditions.push(eq(solicitudesAprobacion.estado, filter.estado));
    if (filter.tipoOperacion) conditions.push(eq(solicitudesAprobacion.tipoOperacion, filter.tipoOperacion));
    if (filter.aprobadorId) conditions.push(eq(solicitudesAprobacion.aprobadorAsignadoUsuarioId, filter.aprobadorId));

    const scopeCond = clientScopeCondition(scope, solicitudesAprobacion.clienteId);
    if (scopeCond !== undefined && requesterOnlyOrScopeUserId !== null) {
      const combined = or(eq(solicitudesAprobacion.solicitanteUsuarioId, requesterOnlyOrScopeUserId), scopeCond);
      if (combined !== undefined) conditions.push(combined);
    } else if (scopeCond !== undefined) {
      conditions.push(scopeCond);
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRows, rows] = await Promise.all([
      this.db
        .select({ total: sql<number>`count(*)` })
        .from(solicitudesAprobacion)
        .where(where),
      this.db
        .select({
          row: solicitudesAprobacion,
          clienteNombre: clientes.nombre,
        })
        .from(solicitudesAprobacion)
        .innerJoin(clientes, eq(solicitudesAprobacion.clienteId, clientes.id))
        .where(where)
        .orderBy(desc(solicitudesAprobacion.fechaSolicitud), desc(solicitudesAprobacion.createdAt))
        .limit(filter.limit)
        .offset(filter.offset),
    ]);

    return {
      items: rows.map((r) => mapApproval(r.row, r.clienteNombre)),
      total: Number(countRows[0]?.total ?? 0),
    };
  }

  async findApprovalById(id: string): Promise<ApprovalRecord | null> {
    const rows = await this.db
      .select({ row: solicitudesAprobacion, clienteNombre: clientes.nombre })
      .from(solicitudesAprobacion)
      .innerJoin(clientes, eq(solicitudesAprobacion.clienteId, clientes.id))
      .where(eq(solicitudesAprobacion.id, id))
      .limit(1);
    const first = rows[0];
    return first ? mapApproval(first.row, first.clienteNombre) : null;
  }

  async insertApproval(record: NewApprovalRecord): Promise<{ ok: boolean }> {
    const ok = await this.createApprovalIfNotExists(record);
    return { ok };
  }

  async resolveApprovalStrict(input: {
    id: string;
    expectedVersion: number;
    estado: 'APROBADA' | 'RECHAZADA' | 'CANCELADA';
    resueltoPorUsuarioId: string;
    comentariosResolucion: string | null;
    fechaResolucion: string;
    updatedAt: string;
  }): Promise<boolean> {
    const updated = await this.db
      .update(solicitudesAprobacion)
      .set({
        estado: input.estado,
        resueltoPorUsuarioId: input.resueltoPorUsuarioId,
        comentariosResolucion: input.comentariosResolucion,
        fechaResolucion: input.fechaResolucion,
        version: input.expectedVersion + 1,
        updatedAt: input.updatedAt,
      })
      .where(
        and(
          eq(solicitudesAprobacion.id, input.id),
          eq(solicitudesAprobacion.version, input.expectedVersion),
          eq(solicitudesAprobacion.estado, 'PENDIENTE'),
        ),
      )
      .returning({ id: solicitudesAprobacion.id });
    return updated.length > 0;
  }

  async finalizeApprovalAfterDelegate(input: {
    id: string;
    estado: 'APROBADA' | 'RECHAZADA';
    resueltoPorUsuarioId: string;
    comentariosResolucion: string | null;
    fechaResolucion: string;
    updatedAt: string;
  }): Promise<void> {
    // Si SolicitudAprobacionSyncObserver ya cambió el estado, aseguramos comentarios y metadatos coherentes.
    const current = await this.db
      .select({ estado: solicitudesAprobacion.estado, version: solicitudesAprobacion.version })
      .from(solicitudesAprobacion)
      .where(eq(solicitudesAprobacion.id, input.id))
      .limit(1);
    const row = current[0];
    if (row === undefined) return;

    await this.db
      .update(solicitudesAprobacion)
      .set({
        estado: input.estado,
        resueltoPorUsuarioId: input.resueltoPorUsuarioId,
        comentariosResolucion: input.comentariosResolucion,
        fechaResolucion: input.fechaResolucion,
        version: row.estado === 'PENDIENTE' ? row.version + 1 : row.version,
        updatedAt: input.updatedAt,
      })
      .where(eq(solicitudesAprobacion.id, input.id));
  }

  async reassignApproval(input: {
    id: string;
    expectedVersion: number;
    nuevoAprobadorUsuarioId: string | null;
    aprobadorOriginalUsuarioId: string | null;
    updatedAt: string;
  }): Promise<ApprovalRecord | null> {
    const updated = await this.db
      .update(solicitudesAprobacion)
      .set({
        aprobadorAsignadoUsuarioId: input.nuevoAprobadorUsuarioId,
        aprobadorOriginalUsuarioId: input.aprobadorOriginalUsuarioId,
        version: input.expectedVersion + 1,
        updatedAt: input.updatedAt,
      })
      .where(
        and(
          eq(solicitudesAprobacion.id, input.id),
          eq(solicitudesAprobacion.version, input.expectedVersion),
          eq(solicitudesAprobacion.estado, 'PENDIENTE'),
        ),
      )
      .returning({ id: solicitudesAprobacion.id });

    if (updated.length === 0) return null;
    return this.findApprovalById(input.id);
  }

  async listDeputies(): Promise<ApprovalDeputyRecord[]> {
    const rows = await this.db
      .select()
      .from(suplentesAprobacion)
      .orderBy(desc(suplentesAprobacion.activa), desc(suplentesAprobacion.fechaInicio));
    return rows.map(mapDeputy);
  }

  async findActiveDeputiesOnDate(today: BusinessDate): Promise<ApprovalDeputyRecord[]> {
    const rows = await this.db
      .select()
      .from(suplentesAprobacion)
      .where(
        and(
          eq(suplentesAprobacion.activa, 1),
          lte(suplentesAprobacion.fechaInicio, today),
          sql`${suplentesAprobacion.fechaFin} >= ${today}`,
        ),
      );
    return rows.map(mapDeputy);
  }

  async findDeputyById(id: string): Promise<ApprovalDeputyRecord | null> {
    const rows = await this.db.select().from(suplentesAprobacion).where(eq(suplentesAprobacion.id, id)).limit(1);
    return rows[0] ? mapDeputy(rows[0]) : null;
  }

  async insertDeputy(record: ApprovalDeputyRecord): Promise<void> {
    await this.db.insert(suplentesAprobacion).values({
      id: record.id,
      titularUsuarioId: record.titularUsuarioId,
      suplenteUsuarioId: record.suplenteUsuarioId,
      fechaInicio: record.fechaInicio,
      fechaFin: record.fechaFin,
      motivo: record.motivo,
      activa: toInt(record.activa),
      creadoPorUsuarioId: record.creadoPorUsuarioId,
      revocadoPorUsuarioId: record.revocadoPorUsuarioId,
      revocadoEn: record.revocadoEn,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }

  async revokeDeputy(id: string, revocadoPorUsuarioId: string, now: UtcIsoString): Promise<boolean> {
    const updated = await this.db
      .update(suplentesAprobacion)
      .set({
        activa: 0,
        revocadoPorUsuarioId,
        revocadoEn: now,
        updatedAt: now,
      })
      .where(and(eq(suplentesAprobacion.id, id), eq(suplentesAprobacion.activa, 1)))
      .returning({ id: suplentesAprobacion.id });
    return updated.length > 0;
  }

  /* ------------------------------------ Comandos ejecutados ------------------------------------ */

  async insertCommandLog(record: CommandLogRecord): Promise<void> {
    await this.db.insert(comandosEjecutados).values({
      id: record.id,
      commandType: record.commandType,
      entidadTipo: record.entidadTipo,
      entidadId: record.entidadId,
      reversible: toInt(record.reversible),
      estado: record.estado,
      beforeSnapshotJson: record.beforeSnapshotJson,
      afterSnapshotJson: record.afterSnapshotJson,
      motivo: record.motivo,
      ejecutadoPorUsuarioId: record.ejecutadoPorUsuarioId,
      ejecutadoEn: record.ejecutadoEn,
      deshechoPorUsuarioId: record.deshechoPorUsuarioId,
      deshechoEn: record.deshechoEn,
      motivoDeshacer: record.motivoDeshacer,
      undoExpiresAt: record.undoExpiresAt,
    });
  }

  async findCommandLogById(id: string): Promise<CommandLogRecord | null> {
    const rows = await this.db.select().from(comandosEjecutados).where(eq(comandosEjecutados.id, id)).limit(1);
    return rows[0] ? mapCommandLog(rows[0]) : null;
  }

  async markCommandUndone(input: {
    id: string;
    deshechoPorUsuarioId: string;
    deshechoEn: UtcIsoString;
    motivoDeshacer: string;
  }): Promise<boolean> {
    const updated = await this.db
      .update(comandosEjecutados)
      .set({
        estado: 'DESHECHO',
        deshechoPorUsuarioId: input.deshechoPorUsuarioId,
        deshechoEn: input.deshechoEn,
        motivoDeshacer: input.motivoDeshacer,
      })
      .where(and(eq(comandosEjecutados.id, input.id), eq(comandosEjecutados.estado, 'EJECUTADO')))
      .returning({ id: comandosEjecutados.id });
    return updated.length > 0;
  }

  async listRecentCommandsByUser(usuarioId: string, limit: number): Promise<CommandLogRecord[]> {
    const rows = await this.db
      .select()
      .from(comandosEjecutados)
      .where(eq(comandosEjecutados.ejecutadoPorUsuarioId, usuarioId))
      .orderBy(desc(comandosEjecutados.ejecutadoEn))
      .limit(limit);
    return rows.map(mapCommandLog);
  }

  /* ------------------------------------ Reglas de Alerta Corporativa ------------------------------------ */

  async listAlertRules(onlyActive = false): Promise<AlertRuleRecord[]> {
    const rows = await this.db
      .select()
      .from(reglasAlertaCorporativa)
      .where(onlyActive ? eq(reglasAlertaCorporativa.activa, 1) : undefined)
      .orderBy(desc(reglasAlertaCorporativa.activa), reglasAlertaCorporativa.codigo);
    return rows.map(mapAlertRule);
  }

  async findAlertRuleById(id: string): Promise<AlertRuleRecord | null> {
    const rows = await this.db
      .select()
      .from(reglasAlertaCorporativa)
      .where(eq(reglasAlertaCorporativa.id, id))
      .limit(1);
    return rows[0] ? mapAlertRule(rows[0]) : null;
  }

  async insertAlertRule(record: AlertRuleRecord): Promise<{ ok: boolean }> {
    try {
      await this.db.insert(reglasAlertaCorporativa).values({
        id: record.id,
        codigo: record.codigo,
        nombre: record.nombre,
        descripcion: record.descripcion,
        tipoCondicion: record.tipoCondicion,
        umbralValor: record.umbralValor,
        parametrosJson: record.parametrosJson,
        prioridad: record.prioridad,
        canalDefecto: record.canalDefecto,
        destinatarioTipo: record.destinatarioTipo,
        activa: toInt(record.activa),
        configuradoPorUsuarioId: record.configuradoPorUsuarioId,
        version: record.version,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      });
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false };
      throw error;
    }
  }

  async updateAlertRule(input: {
    id: string;
    expectedVersion: number;
    changes: Partial<
      Pick<
        AlertRuleRecord,
        | 'nombre'
        | 'descripcion'
        | 'umbralValor'
        | 'parametrosJson'
        | 'prioridad'
        | 'canalDefecto'
        | 'destinatarioTipo'
        | 'activa'
      >
    >;
    updatedAt: string;
  }): Promise<AlertRuleRecord | null> {
    const set: Partial<typeof reglasAlertaCorporativa.$inferInsert> = {
      version: input.expectedVersion + 1,
      updatedAt: input.updatedAt,
    };
    if (input.changes.nombre !== undefined) set.nombre = input.changes.nombre;
    if (input.changes.descripcion !== undefined) set.descripcion = input.changes.descripcion;
    if (input.changes.umbralValor !== undefined) set.umbralValor = input.changes.umbralValor;
    if (input.changes.parametrosJson !== undefined) set.parametrosJson = input.changes.parametrosJson;
    if (input.changes.prioridad !== undefined) set.prioridad = input.changes.prioridad;
    if (input.changes.canalDefecto !== undefined) set.canalDefecto = input.changes.canalDefecto;
    if (input.changes.destinatarioTipo !== undefined) set.destinatarioTipo = input.changes.destinatarioTipo;
    if (input.changes.activa !== undefined) set.activa = toInt(input.changes.activa);

    const updated = await this.db
      .update(reglasAlertaCorporativa)
      .set(set)
      .where(
        and(
          eq(reglasAlertaCorporativa.id, input.id),
          eq(reglasAlertaCorporativa.version, input.expectedVersion),
        ),
      )
      .returning();

    return updated[0] ? mapAlertRule(updated[0]) : null;
  }

  async loadInvoiceDeviationSamples(): Promise<InvoiceDeviationSample[]> {
    const rows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        responsableUsuarioId: asignacionesClientes.usuarioId,
        tipo: facturas.tipo,
        estado: facturas.estado,
        fechaEmision: facturas.fechaEmision,
        importeTotalCents: facturas.importeTotalCents,
        importeMonedaBaseCents: facturas.importeTotalMonedaBaseCents,
        monedaBaseSnapshot: facturas.monedaBaseSnapshot,
        divisa: facturas.divisa,
      })
      .from(facturas)
      .innerJoin(clientes, eq(facturas.clienteId, clientes.id))
      .leftJoin(asignacionesClientes, eq(clientes.id, asignacionesClientes.clienteId))
      .where(sql`${facturas.estado} NOT IN ('ANULADA', 'MIGRADA')`);

    return rows.map((r) => ({
      id: r.id,
      numeroFactura: r.numeroFactura,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      responsableUsuarioId: r.responsableUsuarioId ?? null,
      tipo: r.tipo,
      estado: r.estado,
      fechaEmision: r.fechaEmision ? parseBusinessDate(r.fechaEmision) : null,
      importeMonedaBaseCents: r.importeMonedaBaseCents ?? r.importeTotalCents,
      monedaBase: r.monedaBaseSnapshot ?? r.divisa,
    }));
  }

  async loadUpcomingDueInvoiceSamples(): Promise<UpcomingDueInvoiceSample[]> {
    const rows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        responsableUsuarioId: asignacionesClientes.usuarioId,
        estado: facturas.estado,
        fechaVencimiento: facturas.fechaVencimiento,
        saldoPendienteCents: facturas.saldoPendienteCents,
        divisa: facturas.divisa,
      })
      .from(facturas)
      .innerJoin(clientes, eq(facturas.clienteId, clientes.id))
      .leftJoin(asignacionesClientes, eq(clientes.id, asignacionesClientes.clienteId))
      .where(and(eq(facturas.estado, 'EMITIDA'), sql`${facturas.saldoPendienteCents} > 0`));

    return rows.map((r) => ({
      id: r.id,
      numeroFactura: r.numeroFactura,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      responsableUsuarioId: r.responsableUsuarioId ?? null,
      estado: r.estado,
      fechaVencimiento: r.fechaVencimiento ? parseBusinessDate(r.fechaVencimiento) : null,
      saldoPendienteCents: r.saldoPendienteCents,
      divisa: r.divisa,
    }));
  }

  async loadOperationalFailureSamples(): Promise<OperationalFailureSample[]> {
    const [incidentRows, deliveryRows, batchRows] = await Promise.all([
      this.db
        .select({
          id: incidenciasFacturacion.id,
          origen: incidenciasFacturacion.origen,
          clienteId: incidenciasFacturacion.clienteId,
          clienteNombre: clientes.nombre,
          responsableUsuarioId: asignacionesClientes.usuarioId,
          titulo: incidenciasFacturacion.titulo,
          descripcion: incidenciasFacturacion.descripcion,
          facturaId: incidenciasFacturacion.facturaId,
        })
        .from(incidenciasFacturacion)
        .innerJoin(clientes, eq(incidenciasFacturacion.clienteId, clientes.id))
        .leftJoin(asignacionesClientes, eq(clientes.id, asignacionesClientes.clienteId))
        .where(
          and(
            inArray(incidenciasFacturacion.estado, ['ABIERTA', 'EN_REVISION']),
            inArray(incidenciasFacturacion.origen, ['REBOTE_EMAIL', 'BATCH_ERROR', 'DISCREPANCIA_COBRO']),
          ),
        ),
      this.db
        .select({
          id: facturas.id,
          numeroFactura: facturas.numeroFactura,
          clienteId: facturas.clienteId,
          clienteNombre: clientes.nombre,
          responsableUsuarioId: asignacionesClientes.usuarioId,
        })
        .from(facturas)
        .innerJoin(clientes, eq(facturas.clienteId, clientes.id))
        .leftJoin(asignacionesClientes, eq(clientes.id, asignacionesClientes.clienteId))
        .where(eq(facturas.estadoEntrega, 'FALLIDA')),
      this.db
        .select({
          id: tareasBatch.id,
          nombre: tareasBatch.nombre,
          motivoFalloGlobal: tareasBatch.motivoFalloGlobal,
          elementosFallidos: tareasBatch.elementosFallidos,
        })
        .from(tareasBatch)
        .where(inArray(tareasBatch.estado, ['FALLIDA', 'COMPLETADA_CON_ERRORES']))
        .orderBy(desc(tareasBatch.createdAt))
        .limit(20),
    ]);

    const samples: OperationalFailureSample[] = [];
    for (const inc of incidentRows) {
      if (inc.origen === 'MANUAL') continue;
      samples.push({
        entidadTipo: 'INCIDENCIA',
        entidadId: inc.id,
        origen: inc.origen,
        clienteId: inc.clienteId,
        clienteNombre: inc.clienteNombre,
        responsableUsuarioId: inc.responsableUsuarioId ?? null,
        titulo: inc.titulo,
        detalle: inc.descripcion,
        enlaceRuta: inc.facturaId ? `/facturacion/${inc.facturaId}` : '/cobros?tab=incidencias',
      });
    }
    for (const del of deliveryRows) {
      samples.push({
        entidadTipo: 'FACTURA',
        entidadId: del.id,
        origen: 'ENTREGA_FALLIDA',
        clienteId: del.clienteId,
        clienteNombre: del.clienteNombre,
        responsableUsuarioId: del.responsableUsuarioId ?? null,
        titulo: `Entrega fallida en ${del.numeroFactura ?? del.id.slice(0, 8)}`,
        detalle: `La factura ${del.numeroFactura ?? del.id.slice(0, 8)} de ${del.clienteNombre} se encuentra con estado de entrega FALLIDA.`,
        enlaceRuta: `/facturacion/${del.id}`,
      });
    }
    for (const bt of batchRows) {
      samples.push({
        entidadTipo: 'TAREA_BATCH',
        entidadId: bt.id,
        origen: 'BATCH_ERROR',
        clienteId: null,
        clienteNombre: null,
        responsableUsuarioId: null,
        titulo: `Tarea batch con errores: ${bt.nombre}`,
        detalle:
          bt.motivoFalloGlobal ??
          `La tarea automática «${bt.nombre}» finalizó con ${bt.elementosFallidos} elemento(s) fallido(s).`,
        enlaceRuta: `/automatizacion/${bt.id}`,
      });
    }

    return samples;
  }

  /* ------------------------------------ Notificaciones Internas y Preferencias ------------------------------------ */

  async createNotificationIfNotExists(record: NewNotificationRecord): Promise<boolean> {
    try {
      await this.db.insert(notificacionesInternas).values({
        id: record.id,
        destinatarioUsuarioId: record.destinatarioUsuarioId,
        destinatarioTipo: record.destinatarioTipo,
        tipo: record.tipo,
        categoriaEvento: record.categoriaEvento,
        canal: record.canal,
        prioridad: record.prioridad,
        estado: record.estado,
        titulo: record.titulo,
        mensaje: record.mensaje,
        claveDeduplicacion: record.claveDeduplicacion,
        reglaAlertaId: record.reglaAlertaId,
        entidadTipo: record.entidadTipo,
        entidadId: record.entidadId,
        clienteId: record.clienteId,
        enlaceRuta: record.enlaceRuta,
        leidaEn: null,
        atendidaPorUsuarioId: null,
        atendidaEn: null,
        resueltaPorUsuarioId: null,
        resueltaEn: null,
        notasResolucion: null,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      });
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async findUserPreference(
    usuarioId: string,
    tipo: TipoNotificacion,
  ): Promise<NotificationPreferenceRecord | null> {
    const rows = await this.db
      .select()
      .from(preferenciasNotificacionUsuario)
      .where(
        and(
          eq(preferenciasNotificacionUsuario.usuarioId, usuarioId),
          eq(preferenciasNotificacionUsuario.tipoNotificacion, tipo),
        ),
      )
      .limit(1);
    const r = rows[0];
    if (r === undefined) return null;
    return {
      usuarioId: r.usuarioId,
      tipoNotificacion: r.tipoNotificacion,
      canal: r.canal,
      silenciada: toBool(r.silenciada),
      updatedAt: r.updatedAt,
    };
  }

  async listNotifications(filter: {
    usuarioId: string;
    canReadAdminInbox: boolean;
    bandeja: BandejaNotificaciones;
    tipo?: TipoNotificacion;
    prioridad?: PrioridadIncidencia;
    estado?: EstadoNotificacion;
    canal?: CanalNotificacion;
    limit: number;
    offset: number;
  }): Promise<{ items: NotificationRecord[]; total: number }> {
    const conditions: SQL[] = [];

    if (filter.bandeja === 'ADMINISTRACION') {
      conditions.push(eq(notificacionesInternas.destinatarioTipo, 'BANDEJA_ADMINISTRACION'));
      conditions.push(isNull(notificacionesInternas.destinatarioUsuarioId));
    } else if (filter.bandeja === 'PROPIA' || !filter.canReadAdminInbox) {
      conditions.push(eq(notificacionesInternas.destinatarioUsuarioId, filter.usuarioId));
    } else {
      // TODAS (solo ADMIN+)
      const ownOrAdmin = or(
        eq(notificacionesInternas.destinatarioUsuarioId, filter.usuarioId),
        eq(notificacionesInternas.destinatarioTipo, 'BANDEJA_ADMINISTRACION'),
      );
      if (ownOrAdmin !== undefined) conditions.push(ownOrAdmin);
    }

    if (filter.tipo) conditions.push(eq(notificacionesInternas.tipo, filter.tipo));
    if (filter.prioridad) conditions.push(eq(notificacionesInternas.prioridad, filter.prioridad));
    if (filter.estado) conditions.push(eq(notificacionesInternas.estado, filter.estado));
    if (filter.canal) conditions.push(eq(notificacionesInternas.canal, filter.canal));

    const where = and(...conditions);

    const [countRows, rows] = await Promise.all([
      this.db
        .select({ total: sql<number>`count(*)` })
        .from(notificacionesInternas)
        .where(where),
      this.db
        .select({
          row: notificacionesInternas,
          clienteNombre: clientes.nombre,
        })
        .from(notificacionesInternas)
        .leftJoin(clientes, eq(notificacionesInternas.clienteId, clientes.id))
        .where(where)
        .orderBy(
          sql`CASE ${notificacionesInternas.estado} WHEN 'PENDIENTE' THEN 0 WHEN 'LEIDA' THEN 1 WHEN 'ATENDIDA' THEN 2 ELSE 3 END`,
          sql`CASE ${notificacionesInternas.prioridad} WHEN 'ALTA' THEN 0 WHEN 'MEDIA' THEN 1 ELSE 2 END`,
          desc(notificacionesInternas.createdAt),
        )
        .limit(filter.limit)
        .offset(filter.offset),
    ]);

    return {
      items: rows.map((r) => mapNotification(r.row, r.clienteNombre ?? null)),
      total: Number(countRows[0]?.total ?? 0),
    };
  }

  async findNotificationById(id: string): Promise<NotificationRecord | null> {
    const rows = await this.db
      .select({ row: notificacionesInternas, clienteNombre: clientes.nombre })
      .from(notificacionesInternas)
      .leftJoin(clientes, eq(notificacionesInternas.clienteId, clientes.id))
      .where(eq(notificacionesInternas.id, id))
      .limit(1);
    const first = rows[0];
    return first ? mapNotification(first.row, first.clienteNombre ?? null) : null;
  }

  async updateNotificationState(input: {
    id: string;
    estado: EstadoNotificacion;
    leidaEn?: string;
    atendidaPorUsuarioId?: string;
    atendidaEn?: string;
    resueltaPorUsuarioId?: string;
    resueltaEn?: string;
    notasResolucion?: string | null;
    updatedAt: string;
  }): Promise<NotificationRecord | null> {
    const set: Partial<typeof notificacionesInternas.$inferInsert> = {
      estado: input.estado,
      updatedAt: input.updatedAt,
    };
    if (input.leidaEn !== undefined) set.leidaEn = input.leidaEn;
    if (input.atendidaPorUsuarioId !== undefined) set.atendidaPorUsuarioId = input.atendidaPorUsuarioId;
    if (input.atendidaEn !== undefined) set.atendidaEn = input.atendidaEn;
    if (input.resueltaPorUsuarioId !== undefined) set.resueltaPorUsuarioId = input.resueltaPorUsuarioId;
    if (input.resueltaEn !== undefined) set.resueltaEn = input.resueltaEn;
    if (input.notasResolucion !== undefined) set.notasResolucion = input.notasResolucion;

    const updated = await this.db
      .update(notificacionesInternas)
      .set(set)
      .where(eq(notificacionesInternas.id, input.id))
      .returning({ id: notificacionesInternas.id });
    if (updated.length === 0) return null;
    return this.findNotificationById(input.id);
  }

  async getNotificationsSummaryData(
    usuarioId: string,
    canReadAdminInbox: boolean,
  ): Promise<{
    pendientesPropias: number;
    noLeidasPropias: number;
    requierenAccionPropias: number;
    pendientesAdministracion: number;
    resumenDiario: NotificationRecord[];
  }> {
    const ownRows = await this.db
      .select({
        tipo: notificacionesInternas.tipo,
        estado: notificacionesInternas.estado,
      })
      .from(notificacionesInternas)
      .where(eq(notificacionesInternas.destinatarioUsuarioId, usuarioId));

    let pendientesPropias = 0;
    let noLeidasPropias = 0;
    let requierenAccionPropias = 0;
    for (const r of ownRows) {
      if (r.estado === 'PENDIENTE') {
        pendientesPropias += 1;
        noLeidasPropias += 1;
      }
      if (
        (r.tipo === 'INFORMATIVA' && r.estado === 'PENDIENTE') ||
        (r.tipo !== 'INFORMATIVA' && (r.estado === 'PENDIENTE' || r.estado === 'LEIDA'))
      ) {
        requierenAccionPropias += 1;
      }
    }

    let pendientesAdministracion = 0;
    if (canReadAdminInbox) {
      const adminCountRows = await this.db
        .select({ total: sql<number>`count(*)` })
        .from(notificacionesInternas)
        .where(
          and(
            eq(notificacionesInternas.destinatarioTipo, 'BANDEJA_ADMINISTRACION'),
            inArray(notificacionesInternas.estado, ['PENDIENTE', 'LEIDA']),
          ),
        );
      pendientesAdministracion = Number(adminCountRows[0]?.total ?? 0);
    }

    const digestCondition = canReadAdminInbox
      ? or(
          eq(notificacionesInternas.destinatarioUsuarioId, usuarioId),
          eq(notificacionesInternas.destinatarioTipo, 'BANDEJA_ADMINISTRACION'),
        )
      : eq(notificacionesInternas.destinatarioUsuarioId, usuarioId);

    const digestRows = await this.db
      .select({ row: notificacionesInternas, clienteNombre: clientes.nombre })
      .from(notificacionesInternas)
      .leftJoin(clientes, eq(notificacionesInternas.clienteId, clientes.id))
      .where(
        and(
          digestCondition,
          eq(notificacionesInternas.canal, 'RESUMEN_DIARIO'),
          inArray(notificacionesInternas.estado, ['PENDIENTE', 'LEIDA']),
        ),
      )
      .orderBy(desc(notificacionesInternas.createdAt))
      .limit(30);

    return {
      pendientesPropias,
      noLeidasPropias,
      requierenAccionPropias,
      pendientesAdministracion,
      resumenDiario: digestRows.map((r) => mapNotification(r.row, r.clienteNombre ?? null)),
    };
  }

  async listUserPreferences(usuarioId: string): Promise<NotificationPreferenceRecord[]> {
    const rows = await this.db
      .select()
      .from(preferenciasNotificacionUsuario)
      .where(eq(preferenciasNotificacionUsuario.usuarioId, usuarioId));
    return rows.map((r) => ({
      usuarioId: r.usuarioId,
      tipoNotificacion: r.tipoNotificacion,
      canal: r.canal,
      silenciada: toBool(r.silenciada),
      updatedAt: r.updatedAt,
    }));
  }

  async upsertUserPreferences(records: readonly NotificationPreferenceRecord[]): Promise<void> {
    for (const r of records) {
      await this.db
        .insert(preferenciasNotificacionUsuario)
        .values({
          usuarioId: r.usuarioId,
          tipoNotificacion: r.tipoNotificacion,
          canal: r.canal,
          silenciada: toInt(r.silenciada),
          updatedAt: r.updatedAt,
        })
        .onConflictDoUpdate({
          target: [preferenciasNotificacionUsuario.usuarioId, preferenciasNotificacionUsuario.tipoNotificacion],
          set: {
            canal: r.canal,
            silenciada: toInt(r.silenciada),
            updatedAt: r.updatedAt,
          },
        });
    }
  }

  /* ------------------------------------ Comentarios Internos ------------------------------------ */

  async listComments(filter: {
    entidadTipo: EntidadComentario;
    entidadId: string;
    includeRestricted: boolean;
    limit: number;
    offset: number;
  }): Promise<{ items: CommentRecord[]; total: number }> {
    const conditions: SQL[] = [
      eq(comentariosInternos.entidadTipo, filter.entidadTipo),
      eq(comentariosInternos.entidadId, filter.entidadId),
    ];
    if (!filter.includeRestricted) {
      conditions.push(eq(comentariosInternos.restringido, 0));
    }
    const where = and(...conditions);

    const [countRows, rows] = await Promise.all([
      this.db
        .select({ total: sql<number>`count(*)` })
        .from(comentariosInternos)
        .where(where),
      this.db
        .select()
        .from(comentariosInternos)
        .where(where)
        .orderBy(desc(comentariosInternos.createdAt))
        .limit(filter.limit)
        .offset(filter.offset),
    ]);

    return {
      items: rows.map(mapComment),
      total: Number(countRows[0]?.total ?? 0),
    };
  }

  async findCommentById(id: string): Promise<CommentRecord | null> {
    const rows = await this.db.select().from(comentariosInternos).where(eq(comentariosInternos.id, id)).limit(1);
    return rows[0] ? mapComment(rows[0]) : null;
  }

  async insertComment(record: CommentRecord): Promise<void> {
    await this.db.insert(comentariosInternos).values({
      id: record.id,
      entidadTipo: record.entidadTipo,
      entidadId: record.entidadId,
      clienteId: record.clienteId,
      autorUsuarioId: record.autorUsuarioId,
      tipo: record.tipo,
      restringido: toInt(record.restringido),
      contenido: record.contenido,
      mencionesJson: record.mencionesJson,
      editado: toInt(record.editado),
      editadoEn: record.editadoEn,
      version: record.version,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }

  async updateComment(input: {
    id: string;
    expectedVersion: number;
    contenido: string;
    mencionesJson: string;
    editadoEn: string;
    updatedAt: string;
  }): Promise<CommentRecord | null> {
    const updated = await this.db
      .update(comentariosInternos)
      .set({
        contenido: input.contenido,
        mencionesJson: input.mencionesJson,
        editado: 1,
        editadoEn: input.editadoEn,
        version: input.expectedVersion + 1,
        updatedAt: input.updatedAt,
      })
      .where(
        and(
          eq(comentariosInternos.id, input.id),
          eq(comentariosInternos.version, input.expectedVersion),
        ),
      )
      .returning();

    return updated[0] ? mapComment(updated[0]) : null;
  }

  /* ------------------------------------ Mesa de Trabajo Diaria (FR-66) ------------------------------------ */

  async loadWorkbenchUpcomingInvoices(
    today: BusinessDate,
    horizonDays: number,
    scope: AccessScopeFilter,
  ): Promise<DailyWorkbenchInvoiceItem[]> {
    const upperBound = addDaysBusinessDate(today, horizonDays);
    const scopeCond = clientScopeCondition(scope, facturas.clienteId);
    const conditions: SQL[] = [
      eq(facturas.estado, 'EMITIDA'),
      sql`${facturas.saldoPendienteCents} > 0`,
      sql`${facturas.fechaVencimiento} IS NOT NULL`,
      sql`${facturas.fechaVencimiento} >= ${today}`,
      sql`${facturas.fechaVencimiento} <= ${upperBound}`,
    ];
    if (scopeCond) conditions.push(scopeCond);

    const rows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        estado: facturas.estado,
        estadoEntrega: facturas.estadoEntrega,
        fechaEmision: facturas.fechaEmision,
        fechaVencimiento: facturas.fechaVencimiento,
        importeTotalCents: facturas.importeTotalCents,
        saldoPendienteCents: facturas.saldoPendienteCents,
        divisa: facturas.divisa,
        recordatoriosPausados: facturasControlComunicacion.recordatoriosPausados,
      })
      .from(facturas)
      .innerJoin(clientes, eq(facturas.clienteId, clientes.id))
      .leftJoin(facturasControlComunicacion, eq(facturas.id, facturasControlComunicacion.facturaId))
      .where(and(...conditions))
      .orderBy(facturas.fechaVencimiento)
      .limit(20);

    return rows.map((r) => ({
      id: r.id,
      numeroFactura: r.numeroFactura,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      estado: r.estado,
      estadoEntrega: r.estadoEntrega,
      fechaEmision: r.fechaEmision,
      fechaVencimiento: r.fechaVencimiento,
      diasHastaVencimiento: r.fechaVencimiento ? diffDaysBusinessDate(today, parseBusinessDate(r.fechaVencimiento)) : null,
      importeTotalCents: r.importeTotalCents,
      saldoPendienteCents: r.saldoPendienteCents,
      divisa: r.divisa,
      recordatoriosPausados: toBool(r.recordatoriosPausados),
    }));
  }

  async loadWorkbenchOverdueInvoices(
    today: BusinessDate,
    scope: AccessScopeFilter,
  ): Promise<DailyWorkbenchInvoiceItem[]> {
    const scopeCond = clientScopeCondition(scope, facturas.clienteId);
    const conditions: SQL[] = [
      eq(facturas.estado, 'VENCIDA'),
      sql`${facturas.saldoPendienteCents} > 0`,
    ];
    if (scopeCond) conditions.push(scopeCond);

    const rows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        estado: facturas.estado,
        estadoEntrega: facturas.estadoEntrega,
        fechaEmision: facturas.fechaEmision,
        fechaVencimiento: facturas.fechaVencimiento,
        importeTotalCents: facturas.importeTotalCents,
        saldoPendienteCents: facturas.saldoPendienteCents,
        divisa: facturas.divisa,
        recordatoriosPausados: facturasControlComunicacion.recordatoriosPausados,
      })
      .from(facturas)
      .innerJoin(clientes, eq(facturas.clienteId, clientes.id))
      .leftJoin(facturasControlComunicacion, eq(facturas.id, facturasControlComunicacion.facturaId))
      .where(and(...conditions))
      .orderBy(facturas.fechaVencimiento)
      .limit(20);

    return rows.map((r) => ({
      id: r.id,
      numeroFactura: r.numeroFactura,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      estado: r.estado,
      estadoEntrega: r.estadoEntrega,
      fechaEmision: r.fechaEmision,
      fechaVencimiento: r.fechaVencimiento,
      diasHastaVencimiento: r.fechaVencimiento ? diffDaysBusinessDate(today, parseBusinessDate(r.fechaVencimiento)) : null,
      importeTotalCents: r.importeTotalCents,
      saldoPendienteCents: r.saldoPendienteCents,
      divisa: r.divisa,
      recordatoriosPausados: toBool(r.recordatoriosPausados),
    }));
  }

  async loadWorkbenchDeliveryFailures(scope: AccessScopeFilter): Promise<DailyWorkbenchInvoiceItem[]> {
    const scopeCond = clientScopeCondition(scope, facturas.clienteId);
    const conditions: SQL[] = [inArray(facturas.estadoEntrega, ['FALLIDA', 'PARCIAL'])];
    if (scopeCond) conditions.push(scopeCond);

    const rows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        estado: facturas.estado,
        estadoEntrega: facturas.estadoEntrega,
        fechaEmision: facturas.fechaEmision,
        fechaVencimiento: facturas.fechaVencimiento,
        importeTotalCents: facturas.importeTotalCents,
        saldoPendienteCents: facturas.saldoPendienteCents,
        divisa: facturas.divisa,
        recordatoriosPausados: facturasControlComunicacion.recordatoriosPausados,
      })
      .from(facturas)
      .innerJoin(clientes, eq(facturas.clienteId, clientes.id))
      .leftJoin(facturasControlComunicacion, eq(facturas.id, facturasControlComunicacion.facturaId))
      .where(and(...conditions))
      .orderBy(desc(facturas.updatedAt))
      .limit(20);

    return rows.map((r) => ({
      id: r.id,
      numeroFactura: r.numeroFactura,
      clienteId: r.clienteId,
      clienteNombre: r.clienteNombre,
      estado: r.estado,
      estadoEntrega: r.estadoEntrega,
      fechaEmision: r.fechaEmision,
      fechaVencimiento: r.fechaVencimiento,
      diasHastaVencimiento: null,
      importeTotalCents: r.importeTotalCents,
      saldoPendienteCents: r.saldoPendienteCents,
      divisa: r.divisa,
      recordatoriosPausados: toBool(r.recordatoriosPausados),
    }));
  }

  async loadWorkbenchPendingPayments(
    usuarioId: string,
    canReadAdminInbox: boolean,
    scope: AccessScopeFilter,
  ): Promise<DailyWorkbenchPaymentItem[]> {
    const conditions: SQL[] = [inArray(eventosCobro.estado, ['PENDIENTE', 'CON_DISCREPANCIA', 'PROCESADO'])];

    if (!canReadAdminInbox) {
      // LECTOR (Q-09): solo cobros enrutados a su responsabilidad o vinculados a clientes de su cartera; jamás BANDEJA_ADMINISTRACION.
      const scopeCond = clientScopeCondition(scope, discrepanciasCobro.clienteSugeridoId);
      const lectorCond =
        scopeCond !== undefined
          ? and(
              sql`${eventosCobro.enrutamientoAlerta} <> 'BANDEJA_ADMINISTRACION'`,
              or(eq(eventosCobro.responsableAlertaUsuarioId, usuarioId), scopeCond),
            )
          : and(
              sql`${eventosCobro.enrutamientoAlerta} <> 'BANDEJA_ADMINISTRACION'`,
              eq(eventosCobro.responsableAlertaUsuarioId, usuarioId),
            );
      if (lectorCond !== undefined) conditions.push(lectorCond);
    }

    const rows = await this.db
      .select({
        id: eventosCobro.id,
        referenciaTransaccion: eventosCobro.referenciaTransaccion,
        concepto: eventosCobro.concepto,
        fechaCobro: eventosCobro.fechaCobro,
        importeCents: eventosCobro.importeCents,
        importeImputadoCents: eventosCobro.importeImputadoCents,
        divisa: eventosCobro.divisa,
        estado: eventosCobro.estado,
        enrutamientoAlerta: eventosCobro.enrutamientoAlerta,
        tipoDiscrepancia: discrepanciasCobro.tipo,
        clienteSugeridoNombre: clientes.nombre,
      })
      .from(eventosCobro)
      .leftJoin(discrepanciasCobro, eq(eventosCobro.id, discrepanciasCobro.eventoCobroId))
      .leftJoin(clientes, eq(discrepanciasCobro.clienteSugeridoId, clientes.id))
      .where(and(...conditions))
      .orderBy(desc(eventosCobro.fechaCobro), desc(eventosCobro.createdAt))
      .limit(20);

    return rows.map((r) => ({
      id: r.id,
      referenciaTransaccion: r.referenciaTransaccion,
      concepto: r.concepto,
      fechaCobro: r.fechaCobro,
      importeCents: r.importeCents,
      importePendienteImputarCents: Math.max(0, r.importeCents - r.importeImputadoCents),
      divisa: r.divisa,
      estado: r.estado,
      enrutamientoAlerta: r.enrutamientoAlerta,
      tipoDiscrepancia: r.tipoDiscrepancia ?? null,
      clienteSugeridoNombre: r.clienteSugeridoNombre ?? null,
    }));
  }

  async loadWorkbenchPendingReviews(
    today: BusinessDate,
    scope: AccessScopeFilter,
  ): Promise<DailyWorkbenchReviewItem[]> {
    const propScopeCond = clientScopeCondition(scope, suscripciones.clienteId);
    const subScopeCond = clientScopeCondition(scope, suscripciones.clienteId);

    const [propRows, subRows] = await Promise.all([
      this.db
        .select({
          id: propuestasAjuste.id,
          clienteId: suscripciones.clienteId,
          clienteNombre: clientes.nombre,
          motivo: propuestasAjuste.motivo,
          fechaVigenciaAplicacion: propuestasAjuste.fechaVigenciaAplicacion,
          origen: propuestasAjuste.origen,
        })
        .from(propuestasAjuste)
        .innerJoin(suscripciones, eq(propuestasAjuste.suscripcionId, suscripciones.id))
        .innerJoin(clientes, eq(suscripciones.clienteId, clientes.id))
        .where(
          propScopeCond !== undefined
            ? and(eq(propuestasAjuste.estado, 'PENDIENTE'), propScopeCond)
            : eq(propuestasAjuste.estado, 'PENDIENTE'),
        )
        .orderBy(propuestasAjuste.fechaVigenciaAplicacion)
        .limit(15),
      this.db
        .select({
          id: suscripciones.id,
          clienteId: suscripciones.clienteId,
          clienteNombre: clientes.nombre,
          fechaReactivacionPrevista: suscripciones.fechaReactivacionPrevista,
          motivoPausa: suscripciones.motivoPausa,
        })
        .from(suscripciones)
        .innerJoin(clientes, eq(suscripciones.clienteId, clientes.id))
        .where(
          subScopeCond !== undefined
            ? and(
                eq(suscripciones.estado, 'SUSPENDIDA'),
                sql`${suscripciones.fechaReactivacionPrevista} IS NOT NULL`,
                lte(suscripciones.fechaReactivacionPrevista, today),
                subScopeCond,
              )
            : and(
                eq(suscripciones.estado, 'SUSPENDIDA'),
                sql`${suscripciones.fechaReactivacionPrevista} IS NOT NULL`,
                lte(suscripciones.fechaReactivacionPrevista, today),
              ),
        )
        .orderBy(suscripciones.fechaReactivacionPrevista)
        .limit(15),
    ]);

    const items: DailyWorkbenchReviewItem[] = [];
    for (const p of propRows) {
      items.push({
        kind: 'PROPUESTA_TARIFA',
        id: p.id,
        clienteId: p.clienteId,
        clienteNombre: p.clienteNombre,
        titulo: `Propuesta de tarifa (${p.origen === 'REVISION_TRAMO_ANUAL' ? 'revisión anual' : 'ajuste manual'})`,
        detalle: p.motivo,
        fechaReferencia: p.fechaVigenciaAplicacion,
        enlaceRuta: '/suscripciones/propuestas',
      });
    }
    for (const s of subRows) {
      items.push({
        kind: 'REACTIVACION_SUSCRIPCION',
        id: s.id,
        clienteId: s.clienteId,
        clienteNombre: s.clienteNombre,
        titulo: 'Suscripción suspendida pendiente de reactivación (FR-54)',
        detalle: s.motivoPausa ?? 'Fecha de reactivación prevista alcanzada; requiere confirmación explícita.',
        fechaReferencia: s.fechaReactivacionPrevista ?? today,
        enlaceRuta: `/suscripciones/${s.id}`,
      });
    }
    return items;
  }
}
