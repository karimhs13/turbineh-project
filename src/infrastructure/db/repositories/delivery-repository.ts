import { and, asc, desc, eq, getTableColumns, gte, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import type { AccessScopeFilter } from '../../../application/clients/ports';
import type {
  CommunicationControlRecord,
  DeliveryAttemptRecord,
  DeliveryListFilter,
  DeliveryMetrics,
  DeliveryRecord,
  DeliveryView,
  EligibleBillingContactRecord,
  IDeliveryRepository,
} from '../../../application/communications/ports';
import type { AttemptLogEntry, IAttemptLogger } from '../../../domain/automation/notifier';
import type { BusinessDate } from '../../../shared/datetime';
import type { AppDatabase } from '../client';
import {
  clientes,
  clientesContactos,
  facturas,
  facturasControlComunicacion,
  intentosEnvio,
  personasContacto,
  registrosEnvio,
  type CanalEnvio,
  type ClaveAviso,
  type EstadoEnvio,
  type FacturaControlComunicacionRow,
  type IntentoEnvioRow,
  type RegistroEnvioRow,
  type WhatsAppContingenciaEstado,
} from '../schema';
import { clientScopeCondition, likePattern, toBool, toInt } from './scope-sql';

const DELIVERY_CLIENT_COLUMN = sql.raw('registros_envio.cliente_id');

function toDeliveryRecord(row: RegistroEnvioRow): DeliveryRecord {
  return {
    id: row.id,
    facturaId: row.facturaId,
    clienteId: row.clienteId,
    personaContactoId: row.personaContactoId,
    plantillaId: row.plantillaId,
    plantillaVersion: row.plantillaVersion,
    tareaBatchId: row.tareaBatchId,
    claveAviso: row.claveAviso,
    claveIdempotencia: row.claveIdempotencia,
    canal: row.canal,
    nombreDestinatario: row.nombreDestinatario,
    destinatario: row.destinatario,
    idiomaAplicado: row.idiomaAplicado,
    asuntoRenderizado: row.asuntoRenderizado,
    contenidoRenderizado: row.contenidoRenderizado,
    estado: row.estado,
    fechaProgramada: row.fechaProgramada as BusinessDate,
    aplazadoDesdeFecha: row.aplazadoDesdeFecha as BusinessDate | null,
    fechaEnvio: row.fechaEnvio,
    numeroIntentos: row.numeroIntentos,
    resultadoEntrega: row.resultadoEntrega,
    whatsappContingenciaEstado: row.whatsappContingenciaEstado,
    esPrueba: toBool(row.esPrueba),
    iniciadoPorUsuarioId: row.iniciadoPorUsuarioId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toAttemptRecord(row: IntentoEnvioRow): DeliveryAttemptRecord {
  return {
    id: row.id,
    registroEnvioId: row.registroEnvioId,
    numeroIntento: row.numeroIntento,
    fechaIntento: row.fechaIntento,
    tipoIntento: row.tipoIntento,
    canal: row.canal,
    destinoUsado: row.destinoUsado,
    resultado: row.resultado,
    codigoError: row.codigoError,
    detalleResultado: row.detalleResultado,
    referenciaExterna: row.referenciaExterna,
    ejecutadoPorUsuarioId: row.ejecutadoPorUsuarioId,
    createdAt: row.createdAt,
  };
}

function toControlRecord(row: FacturaControlComunicacionRow): CommunicationControlRecord {
  return {
    facturaId: row.facturaId,
    recordatoriosPausados: toBool(row.recordatoriosPausados),
    motivoPausa: row.motivoPausa,
    detallePausa: row.detallePausa,
    pausadoEn: row.pausadoEn,
    pausadoPorUsuarioId: row.pausadoPorUsuarioId,
    fechaRevision: row.fechaRevision as BusinessDate | null,
    reanudadoEn: row.reanudadoEn,
    reanudadoPorUsuarioId: row.reanudadoPorUsuarioId,
    updatedAt: row.updatedAt,
  };
}

/**
 * Repositorio D1 de `registros_envio`, `intentos_envio` (append-only) y `facturas_control_comunicacion`.
 * Implementa `IDeliveryRepository` e `IAttemptLogger` para los decoradores del motor de notificaciones.
 */
export class DeliveryRepository implements IDeliveryRepository, IAttemptLogger {
  constructor(
    private readonly db: AppDatabase,
    private readonly idGenerator: () => string = () => crypto.randomUUID(),
  ) {}

  private viewQuery() {
    return this.db
      .select({
        r: getTableColumns(registrosEnvio),
        facturaNumero: facturas.numeroFactura,
        clienteNombre: clientes.nombre,
        emailActualContacto: personasContacto.email,
        telefonoActualContacto: personasContacto.telefono,
      })
      .from(registrosEnvio)
      .leftJoin(facturas, eq(facturas.id, registrosEnvio.facturaId))
      .leftJoin(clientes, eq(clientes.id, registrosEnvio.clienteId))
      .leftJoin(personasContacto, eq(personasContacto.id, registrosEnvio.personaContactoId));
  }

  private toView(row: Awaited<ReturnType<ReturnType<DeliveryRepository['viewQuery']>['all']>>[number]): DeliveryView {
    return {
      ...toDeliveryRecord(row.r),
      facturaNumero: row.facturaNumero,
      clienteNombre: row.clienteNombre,
      emailActualContacto: row.emailActualContacto,
      telefonoActualContacto: row.telefonoActualContacto,
    };
  }

  async list(
    filter: DeliveryListFilter,
    scope: AccessScopeFilter,
  ): Promise<{ items: DeliveryView[]; total: number; metrics: DeliveryMetrics }> {
    const conditions: SQL[] = [];
    if (scope.mode === 'SCOPED') {
      const scopeCond = clientScopeCondition(scope, DELIVERY_CLIENT_COLUMN);
      if (scopeCond) {
        // LECTOR solo ve envíos vinculados a clientes de su cartera o delegaciones vigentes.
        conditions.push(and(sql`${registrosEnvio.clienteId} IS NOT NULL`, scopeCond)!);
      }
    }
    if (filter.estado !== undefined) conditions.push(eq(registrosEnvio.estado, filter.estado));
    if (filter.canal !== undefined) conditions.push(eq(registrosEnvio.canal, filter.canal));
    if (filter.claveAviso !== undefined) conditions.push(eq(registrosEnvio.claveAviso, filter.claveAviso));
    if (filter.facturaId !== undefined) conditions.push(eq(registrosEnvio.facturaId, filter.facturaId));
    if (filter.clienteId !== undefined) conditions.push(eq(registrosEnvio.clienteId, filter.clienteId));
    if (filter.esPrueba !== undefined) conditions.push(eq(registrosEnvio.esPrueba, toInt(filter.esPrueba)));
    if (filter.desde !== undefined) conditions.push(gte(registrosEnvio.fechaProgramada, filter.desde));
    if (filter.hasta !== undefined) conditions.push(lte(registrosEnvio.fechaProgramada, filter.hasta));
    if (filter.search !== undefined && filter.search.length > 0) {
      const pattern = likePattern(filter.search);
      const searchCond = or(
        sql`lower(${registrosEnvio.destinatario}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(${registrosEnvio.nombreDestinatario}) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(coalesce(${facturas.numeroFactura}, '')) LIKE ${pattern} ESCAPE '\\'`,
        sql`lower(coalesce(${clientes.nombre}, '')) LIKE ${pattern} ESCAPE '\\'`,
      );
      if (searchCond) conditions.push(searchCond);
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, aggRows] = await Promise.all([
      this.viewQuery()
        .where(where)
        .orderBy(desc(registrosEnvio.createdAt), desc(registrosEnvio.id))
        .limit(filter.limit)
        .offset(filter.offset),
      this.db
        .select({
          total: sql<number>`count(*)`,
          entregados: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'ENTREGADO' then 1 else 0 end), 0)`,
          enviados: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'ENVIADO' then 1 else 0 end), 0)`,
          pendientes: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'PENDIENTE' then 1 else 0 end), 0)`,
          fallidos: sql<number>`coalesce(sum(case when ${registrosEnvio.estado} = 'FALLIDO' then 1 else 0 end), 0)`,
          contingenciaWhatsappEnviados: sql<number>`coalesce(sum(case when ${registrosEnvio.whatsappContingenciaEstado} = 'ENVIADO' then 1 else 0 end), 0)`,
          aplazadosCalendario: sql<number>`coalesce(sum(case when ${registrosEnvio.aplazadoDesdeFecha} is not null and ${registrosEnvio.estado} = 'PENDIENTE' then 1 else 0 end), 0)`,
        })
        .from(registrosEnvio)
        .leftJoin(facturas, eq(facturas.id, registrosEnvio.facturaId))
        .leftJoin(clientes, eq(clientes.id, registrosEnvio.clienteId))
        .where(where),
    ]);

    const agg = aggRows[0];
    const metrics: DeliveryMetrics = {
      total: Number(agg?.total ?? 0),
      entregados: Number(agg?.entregados ?? 0),
      enviados: Number(agg?.enviados ?? 0),
      pendientes: Number(agg?.pendientes ?? 0),
      fallidos: Number(agg?.fallidos ?? 0),
      contingenciaWhatsappEnviados: Number(agg?.contingenciaWhatsappEnviados ?? 0),
      aplazadosCalendario: Number(agg?.aplazadosCalendario ?? 0),
    };

    return {
      items: rows.map((row) => this.toView(row)),
      total: metrics.total,
      metrics,
    };
  }

  async findViewById(id: string): Promise<DeliveryView | null> {
    const row = await this.viewQuery().where(eq(registrosEnvio.id, id)).get();
    return row ? this.toView(row) : null;
  }

  async findByInvoiceId(facturaId: string): Promise<DeliveryView[]> {
    const rows = await this.viewQuery()
      .where(and(eq(registrosEnvio.facturaId, facturaId), eq(registrosEnvio.esPrueba, 0)))
      .orderBy(desc(registrosEnvio.createdAt), desc(registrosEnvio.id));
    return rows.map((row) => this.toView(row));
  }

  async findEmailInvoiceDeliveriesForStatus(
    facturaId: string,
  ): Promise<Array<{ claveAviso: ClaveAviso; canal: CanalEnvio; estado: EstadoEnvio; esPrueba: boolean }>> {
    const rows = await this.db
      .select({
        claveAviso: registrosEnvio.claveAviso,
        canal: registrosEnvio.canal,
        estado: registrosEnvio.estado,
        esPrueba: registrosEnvio.esPrueba,
      })
      .from(registrosEnvio)
      .where(
        and(
          eq(registrosEnvio.facturaId, facturaId),
          eq(registrosEnvio.claveAviso, 'FACTURA_EMITIDA'),
          eq(registrosEnvio.canal, 'EMAIL'),
          eq(registrosEnvio.esPrueba, 0),
        ),
      );
    return rows.map((r) => ({
      claveAviso: r.claveAviso,
      canal: r.canal,
      estado: r.estado,
      esPrueba: toBool(r.esPrueba),
    }));
  }

  async findAttemptsByDeliveryIds(deliveryIds: readonly string[]): Promise<Map<string, DeliveryAttemptRecord[]>> {
    const unique = [...new Set(deliveryIds)];
    if (unique.length === 0) return new Map();
    const rows = await this.db
      .select()
      .from(intentosEnvio)
      .where(inArray(intentosEnvio.registroEnvioId, unique))
      .orderBy(asc(intentosEnvio.numeroIntento));
    const map = new Map<string, DeliveryAttemptRecord[]>();
    for (const row of rows) {
      const list = map.get(row.registroEnvioId) ?? [];
      list.push(toAttemptRecord(row));
      map.set(row.registroEnvioId, list);
    }
    return map;
  }

  async insertDelivery(record: DeliveryRecord): Promise<void> {
    await this.db.insert(registrosEnvio).values({
      id: record.id,
      facturaId: record.facturaId,
      clienteId: record.clienteId,
      personaContactoId: record.personaContactoId,
      plantillaId: record.plantillaId,
      plantillaVersion: record.plantillaVersion,
      tareaBatchId: record.tareaBatchId,
      claveAviso: record.claveAviso,
      claveIdempotencia: record.claveIdempotencia,
      canal: record.canal,
      nombreDestinatario: record.nombreDestinatario,
      destinatario: record.destinatario,
      idiomaAplicado: record.idiomaAplicado,
      asuntoRenderizado: record.asuntoRenderizado,
      contenidoRenderizado: record.contenidoRenderizado,
      estado: record.estado,
      fechaProgramada: record.fechaProgramada,
      aplazadoDesdeFecha: record.aplazadoDesdeFecha,
      fechaEnvio: record.fechaEnvio,
      numeroIntentos: record.numeroIntentos,
      resultadoEntrega: record.resultadoEntrega,
      whatsappContingenciaEstado: record.whatsappContingenciaEstado,
      esPrueba: toInt(record.esPrueba),
      iniciadoPorUsuarioId: record.iniciadoPorUsuarioId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }

  async updateDeliveryProgress(
    id: string,
    changes: {
      estado?: EstadoEnvio;
      fechaProgramada?: BusinessDate;
      aplazadoDesdeFecha?: BusinessDate | null;
      fechaEnvio?: string | null;
      numeroIntentos?: number;
      resultadoEntrega?: string | null;
      whatsappContingenciaEstado?: WhatsAppContingenciaEstado | null;
    },
    now: string,
  ): Promise<void> {
    await this.db
      .update(registrosEnvio)
      .set({
        ...(changes.estado === undefined ? {} : { estado: changes.estado }),
        ...(changes.fechaProgramada === undefined ? {} : { fechaProgramada: changes.fechaProgramada }),
        ...(changes.aplazadoDesdeFecha === undefined ? {} : { aplazadoDesdeFecha: changes.aplazadoDesdeFecha }),
        ...(changes.fechaEnvio === undefined ? {} : { fechaEnvio: changes.fechaEnvio }),
        ...(changes.numeroIntentos === undefined ? {} : { numeroIntentos: changes.numeroIntentos }),
        ...(changes.resultadoEntrega === undefined ? {} : { resultadoEntrega: changes.resultadoEntrega }),
        ...(changes.whatsappContingenciaEstado === undefined
          ? {}
          : { whatsappContingenciaEstado: changes.whatsappContingenciaEstado }),
        updatedAt: now,
      })
      .where(eq(registrosEnvio.id, id));
  }

  async appendAttempt(attempt: DeliveryAttemptRecord): Promise<void> {
    await this.db.insert(intentosEnvio).values({
      id: attempt.id,
      registroEnvioId: attempt.registroEnvioId,
      numeroIntento: attempt.numeroIntento,
      fechaIntento: attempt.fechaIntento,
      tipoIntento: attempt.tipoIntento,
      canal: attempt.canal,
      destinoUsado: attempt.destinoUsado,
      resultado: attempt.resultado,
      codigoError: attempt.codigoError,
      detalleResultado: attempt.detalleResultado,
      referenciaExterna: attempt.referenciaExterna,
      ejecutadoPorUsuarioId: attempt.ejecutadoPorUsuarioId,
      createdAt: attempt.createdAt,
    });
  }

  /** Implementación de `IAttemptLogger` para los decoradores de `INotifier`. */
  async logAttempt(entry: AttemptLogEntry): Promise<void> {
    await this.appendAttempt({
      id: this.idGenerator(),
      registroEnvioId: entry.registroEnvioId,
      numeroIntento: entry.numeroIntento,
      fechaIntento: entry.fechaIntento,
      tipoIntento: entry.tipoIntento,
      canal: entry.canal,
      destinoUsado: entry.destinoUsado,
      resultado: entry.resultado,
      codigoError: entry.codigoError,
      detalleResultado: entry.detalleResultado,
      referenciaExterna: entry.referenciaExterna,
      ejecutadoPorUsuarioId: entry.ejecutadoPorUsuarioId,
      createdAt: entry.fechaIntento,
    });
  }

  async getNextAttemptNumber(registroEnvioId: string): Promise<number> {
    const row = await this.db
      .select({ maxNum: sql<number>`coalesce(max(${intentosEnvio.numeroIntento}), 0)` })
      .from(intentosEnvio)
      .where(eq(intentosEnvio.registroEnvioId, registroEnvioId))
      .get();
    return Number(row?.maxNum ?? 0) + 1;
  }

  async findEligibleBillingContacts(clienteId: string): Promise<EligibleBillingContactRecord[]> {
    const rows = await this.db
      .select({
        linkId: clientesContactos.id,
        personaContactoId: personasContacto.id,
        nombre: personasContacto.nombre,
        email: personasContacto.email,
        idioma: clientesContactos.idioma,
        telefono: personasContacto.telefono,
        telefonoValido: personasContacto.telefonoValido,
        consentimientoWhatsapp: clientesContactos.consentimientoWhatsapp,
      })
      .from(clientesContactos)
      .innerJoin(personasContacto, eq(personasContacto.id, clientesContactos.personaContactoId))
      .where(
        and(
          eq(clientesContactos.clienteId, clienteId),
          eq(clientesContactos.rol, 'FACTURACION'),
          eq(clientesContactos.activo, 1),
          eq(personasContacto.activo, 1),
        ),
      )
      .orderBy(asc(personasContacto.nombre));

    return rows.map((r) => ({
      linkId: r.linkId,
      personaContactoId: r.personaContactoId,
      nombre: r.nombre,
      email: r.email,
      idioma: r.idioma,
      telefono: r.telefono,
      telefonoValido: toBool(r.telefonoValido),
      consentimientoWhatsapp: toBool(r.consentimientoWhatsapp),
    }));
  }

  async findContactLinkForClient(clienteId: string, personaContactoId: string): Promise<EligibleBillingContactRecord | null> {
    const row = await this.db
      .select({
        linkId: clientesContactos.id,
        personaContactoId: personasContacto.id,
        nombre: personasContacto.nombre,
        email: personasContacto.email,
        idioma: clientesContactos.idioma,
        telefono: personasContacto.telefono,
        telefonoValido: personasContacto.telefonoValido,
        consentimientoWhatsapp: clientesContactos.consentimientoWhatsapp,
      })
      .from(clientesContactos)
      .innerJoin(personasContacto, eq(personasContacto.id, clientesContactos.personaContactoId))
      .where(and(eq(clientesContactos.clienteId, clienteId), eq(clientesContactos.personaContactoId, personaContactoId)))
      .get();

    if (!row) return null;
    return {
      linkId: row.linkId,
      personaContactoId: row.personaContactoId,
      nombre: row.nombre,
      email: row.email,
      idioma: row.idioma,
      telefono: row.telefono,
      telefonoValido: toBool(row.telefonoValido),
      consentimientoWhatsapp: toBool(row.consentimientoWhatsapp),
    };
  }

  async getCommunicationControl(facturaId: string): Promise<CommunicationControlRecord | null> {
    const row = await this.db
      .select()
      .from(facturasControlComunicacion)
      .where(eq(facturasControlComunicacion.facturaId, facturaId))
      .get();
    return row ? toControlRecord(row) : null;
  }

  async upsertCommunicationControl(record: CommunicationControlRecord): Promise<CommunicationControlRecord> {
    await this.db
      .insert(facturasControlComunicacion)
      .values({
        facturaId: record.facturaId,
        recordatoriosPausados: toInt(record.recordatoriosPausados),
        motivoPausa: record.motivoPausa,
        detallePausa: record.detallePausa,
        pausadoEn: record.pausadoEn,
        pausadoPorUsuarioId: record.pausadoPorUsuarioId,
        fechaRevision: record.fechaRevision,
        reanudadoEn: record.reanudadoEn,
        reanudadoPorUsuarioId: record.reanudadoPorUsuarioId,
        updatedAt: record.updatedAt,
      })
      .onConflictDoUpdate({
        target: facturasControlComunicacion.facturaId,
        set: {
          recordatoriosPausados: toInt(record.recordatoriosPausados),
          motivoPausa: record.motivoPausa,
          detallePausa: record.detallePausa,
          pausadoEn: record.pausadoEn,
          pausadoPorUsuarioId: record.pausadoPorUsuarioId,
          fechaRevision: record.fechaRevision,
          reanudadoEn: record.reanudadoEn,
          reanudadoPorUsuarioId: record.reanudadoPorUsuarioId,
          updatedAt: record.updatedAt,
        },
      });
    return record;
  }

  async pauseRemindersOnBounceIfNotPaused(facturaId: string, detail: string, now: string): Promise<boolean> {
    const existing = await this.getCommunicationControl(facturaId);
    if (existing !== null && existing.recordatoriosPausados) {
      return false;
    }
    await this.upsertCommunicationControl({
      facturaId,
      recordatoriosPausados: true,
      motivoPausa: 'REBOTE_EMAIL',
      detallePausa: detail,
      pausadoEn: now,
      pausadoPorUsuarioId: null,
      fechaRevision: null,
      reanudadoEn: null,
      reanudadoPorUsuarioId: null,
      updatedAt: now,
    });
    return true;
  }

  async findDeliveryScopeInfo(deliveryId: string): Promise<{ clienteId: string | null; esPrueba: boolean } | null> {
    const row = await this.db
      .select({ clienteId: registrosEnvio.clienteId, esPrueba: registrosEnvio.esPrueba })
      .from(registrosEnvio)
      .where(eq(registrosEnvio.id, deliveryId))
      .get();
    return row ? { clienteId: row.clienteId, esPrueba: toBool(row.esPrueba) } : null;
  }
}
