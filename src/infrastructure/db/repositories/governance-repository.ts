import { and, count, desc, eq, gte, inArray, lte, ne, sql, type SQL } from 'drizzle-orm';
import type { AccessScopeFilter } from '../../../application/clients/ports';
import type {
  AccountingPeriodHistoryRecord,
  AccountingPeriodRecord,
  ApiClientRecord,
  BackupRecord,
  ExternalClientDebtInvoiceRow,
  GdprImpactFacts,
  GdprRequestRecord,
  GestoriaPackageRecord,
  IGovernanceRepository,
  ImportBatchRecord,
  LatestBackupHealthSummary,
  UpdateEmitterConfigChanges,
} from '../../../application/governance/ports';
import { BACKUP_EXPORT_TABLES } from '../../../domain/governance/backup-rules';
import type { ExistingFiscalIdMatch } from '../../../domain/governance/csv-client-parser';
import { buildAnonymizedClientFields, buildAnonymizedContactFields } from '../../../domain/governance/gdpr-rules';
import type {
  GestoriaCobroRow,
  GestoriaFacturaRow,
  GestoriaRectificativaRow,
} from '../../../domain/governance/paquete-gestoria-builder';
import type { EstadoCliente } from '../../../domain/clients/client-state';
import type { BusinessDate } from '../../../shared/datetime';
import { cents, convertCentsWithRateMicros, rateMicros } from '../../../shared/money';
import {
  DEFAULT_PARAMETROS_GLOBALES,
  ParametrosGlobalesSchema,
  type AlcanceAnonimizacion,
  type ApiScope,
  type EstadoAnonimizacion,
  type EstadoPeriodoContable,
  type GestoriaManifest,
  type ParametrosGlobales,
  type TipoPeriodoContable,
} from '../../../shared/schemas/governance';
import type { EmitterConfigRecord } from '../../cache/configuracion-emisor-cache';
import type { AppDatabase } from '../client';
import {
  apiClients,
  clientes,
  clientesContactos,
  conciliacionesPago,
  configuracionEmisor,
  copiasSeguridad,
  datosFiscales,
  documentos,
  eventosCobro,
  facturas,
  facturasRectificativas,
  importacionesLotes,
  paquetesExportacionGestoria,
  periodosContables,
  periodosContablesHistorial,
  personasContacto,
  solicitudesAnonimizacion,
  suscripciones,
  usuarios,
  type ApiClientRow,
  type CopiaSeguridadRow,
  type ImportacionLoteRow,
  type PaqueteExportacionGestoriaRow,
  type PeriodoContableRow,
  type SolicitudAnonimizacionRow,
} from '../schema';
import { clientScopeCondition, isUniqueViolation, toBool, toD1Statement, toInt } from './scope-sql';

const ALLOWED_BACKUP_TABLES: ReadonlySet<string> = new Set(BACKUP_EXPORT_TABLES);

export function parseParametrosGlobales(raw: string | null | undefined): ParametrosGlobales {
  if (!raw) return { ...DEFAULT_PARAMETROS_GLOBALES, cadenciaRecordatoriosDias: [...DEFAULT_PARAMETROS_GLOBALES.cadenciaRecordatoriosDias] };
  try {
    const parsed = ParametrosGlobalesSchema.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
  } catch {
    // Fallback determinista si hubiese JSON corrupto
  }
  return { ...DEFAULT_PARAMETROS_GLOBALES, cadenciaRecordatoriosDias: [...DEFAULT_PARAMETROS_GLOBALES.cadenciaRecordatoriosDias] };
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class GovernanceRepository implements IGovernanceRepository {
  constructor(private readonly db: AppDatabase) {}

  private async loadUserNames(ids: ReadonlyArray<string | null | undefined>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))];
    if (unique.length === 0) return new Map();
    const rows = await this.db
      .select({ id: usuarios.id, nombre: usuarios.nombre })
      .from(usuarios)
      .where(inArray(usuarios.id, unique));
    return new Map(rows.map((r) => [r.id, r.nombre]));
  }

  /* ------------------------------------ Emisor ------------------------------------ */

  async getEmitterConfig(): Promise<EmitterConfigRecord | null> {
    const row = await this.db.select().from(configuracionEmisor).where(eq(configuracionEmisor.id, 'default')).get();
    if (!row) return null;
    return {
      id: row.id,
      nombreEmpresa: row.nombreEmpresa,
      identificacionFiscal: row.identificacionFiscal,
      direccionFiscal: row.direccionFiscal,
      codigoPostal: row.codigoPostal,
      ciudad: row.ciudad,
      pais: row.pais,
      divisaBase: row.divisaBase,
      emailContacto: row.emailContacto,
      telefonoContacto: row.telefonoContacto,
      plazoPagoDefectoDias: row.plazoPagoDefectoDias,
      umbralAprobacionImporteCents: row.umbralAprobacionImporteCents,
      umbralAprobacionDescuentoBps: row.umbralAprobacionDescuentoBps,
      umbralAutoaprobacionCents: row.umbralAutoaprobacionCents,
      parametrosGlobales: parseParametrosGlobales(row.parametrosGlobalesJson),
      version: row.version,
      updatedAt: row.updatedAt,
    };
  }

  async updateEmitterConfig(
    expectedVersion: number,
    changes: UpdateEmitterConfigChanges,
    now: string,
  ): Promise<EmitterConfigRecord | null> {
    const row = await this.db
      .update(configuracionEmisor)
      .set({
        nombreEmpresa: changes.nombreEmpresa,
        identificacionFiscal: changes.identificacionFiscal,
        direccionFiscal: changes.direccionFiscal,
        codigoPostal: changes.codigoPostal,
        ciudad: changes.ciudad,
        pais: changes.pais,
        divisaBase: changes.divisaBase,
        emailContacto: changes.emailContacto,
        telefonoContacto: changes.telefonoContacto,
        plazoPagoDefectoDias: changes.plazoPagoDefectoDias,
        umbralAprobacionImporteCents: changes.umbralAprobacionImporteCents,
        umbralAprobacionDescuentoBps: changes.umbralAprobacionDescuentoBps,
        umbralAutoaprobacionCents: changes.umbralAutoaprobacionCents,
        parametrosGlobalesJson: JSON.stringify(changes.parametrosGlobales),
        version: sql`${configuracionEmisor.version} + 1`,
        updatedAt: now,
      })
      .where(and(eq(configuracionEmisor.id, 'default'), eq(configuracionEmisor.version, expectedVersion)))
      .returning()
      .get();

    if (!row) return null;
    return {
      id: row.id,
      nombreEmpresa: row.nombreEmpresa,
      identificacionFiscal: row.identificacionFiscal,
      direccionFiscal: row.direccionFiscal,
      codigoPostal: row.codigoPostal,
      ciudad: row.ciudad,
      pais: row.pais,
      divisaBase: row.divisaBase,
      emailContacto: row.emailContacto,
      telefonoContacto: row.telefonoContacto,
      plazoPagoDefectoDias: row.plazoPagoDefectoDias,
      umbralAprobacionImporteCents: row.umbralAprobacionImporteCents,
      umbralAprobacionDescuentoBps: row.umbralAprobacionDescuentoBps,
      umbralAutoaprobacionCents: row.umbralAutoaprobacionCents,
      parametrosGlobales: parseParametrosGlobales(row.parametrosGlobalesJson),
      version: row.version,
      updatedAt: row.updatedAt,
    };
  }

  /* ------------------------------------ Periodos Contables ------------------------------------ */

  private async mapPeriods(rows: PeriodoContableRow[]): Promise<AccountingPeriodRecord[]> {
    if (rows.length === 0) return [];
    const userNames = await this.loadUserNames(
      rows.flatMap((r) => [r.cerradoPorUsuarioId, r.reabiertoPorUsuarioId]),
    );
    const periodIds = rows.map((r) => r.id);
    const pkgCounts = await this.db
      .select({
        periodoContableId: paquetesExportacionGestoria.periodoContableId,
        total: count(),
      })
      .from(paquetesExportacionGestoria)
      .where(inArray(paquetesExportacionGestoria.periodoContableId, periodIds))
      .groupBy(paquetesExportacionGestoria.periodoContableId);
    const countMap = new Map(pkgCounts.map((c) => [c.periodoContableId, c.total]));

    return rows.map((row) => ({
      id: row.id,
      tipoPeriodo: row.tipoPeriodo,
      codigoPeriodo: row.codigoPeriodo,
      fechaInicio: row.fechaInicio as BusinessDate,
      fechaFin: row.fechaFin as BusinessDate,
      estado: row.estado,
      fechaCierre: row.fechaCierre,
      cerradoPorUsuarioId: row.cerradoPorUsuarioId,
      cerradoPorNombre: row.cerradoPorUsuarioId ? (userNames.get(row.cerradoPorUsuarioId) ?? null) : null,
      motivoCierre: row.motivoCierre,
      fechaReapertura: row.fechaReapertura,
      reabiertoPorUsuarioId: row.reabiertoPorUsuarioId,
      reabiertoPorNombre: row.reabiertoPorUsuarioId ? (userNames.get(row.reabiertoPorUsuarioId) ?? null) : null,
      motivoReapertura: row.motivoReapertura,
      creadoPorUsuarioId: row.creadoPorUsuarioId,
      version: row.version,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      paquetesCount: countMap.get(row.id) ?? 0,
    }));
  }

  async listPeriods(filter: {
    tipoPeriodo?: TipoPeriodoContable | undefined;
    estado?: EstadoPeriodoContable | undefined;
  }): Promise<AccountingPeriodRecord[]> {
    const conditions: SQL[] = [];
    if (filter.tipoPeriodo !== undefined) conditions.push(eq(periodosContables.tipoPeriodo, filter.tipoPeriodo));
    if (filter.estado !== undefined) conditions.push(eq(periodosContables.estado, filter.estado));
    const rows = await this.db
      .select()
      .from(periodosContables)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(periodosContables.fechaInicio), desc(periodosContables.codigoPeriodo));
    return this.mapPeriods(rows);
  }

  async findPeriodById(id: string): Promise<AccountingPeriodRecord | null> {
    const row = await this.db.select().from(periodosContables).where(eq(periodosContables.id, id)).get();
    if (!row) return null;
    const [mapped] = await this.mapPeriods([row]);
    return mapped ?? null;
  }

  async findPeriodHistory(periodoId: string): Promise<AccountingPeriodHistoryRecord[]> {
    const rows = await this.db
      .select()
      .from(periodosContablesHistorial)
      .where(eq(periodosContablesHistorial.periodoContableId, periodoId))
      .orderBy(desc(periodosContablesHistorial.fechaAccion));
    const userNames = await this.loadUserNames(rows.map((r) => r.ejecutadoPorUsuarioId));
    return rows.map((row) => ({
      id: row.id,
      periodoContableId: row.periodoContableId,
      accion: row.accion,
      estadoAnterior: row.estadoAnterior,
      estadoNuevo: row.estadoNuevo,
      motivo: row.motivo,
      ejecutadoPorUsuarioId: row.ejecutadoPorUsuarioId,
      ejecutadoPorNombre: userNames.get(row.ejecutadoPorUsuarioId) ?? null,
      fechaAccion: row.fechaAccion,
    }));
  }

  async createPeriod(
    period: {
      id: string;
      tipoPeriodo: TipoPeriodoContable;
      codigoPeriodo: string;
      fechaInicio: BusinessDate;
      fechaFin: BusinessDate;
      creadoPorUsuarioId: string;
      now: string;
    },
    historyId: string,
  ): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_PERIOD_CODE' }> {
    try {
      await this.db.batch([
        this.db.insert(periodosContables).values({
          id: period.id,
          tipoPeriodo: period.tipoPeriodo,
          codigoPeriodo: period.codigoPeriodo,
          fechaInicio: period.fechaInicio,
          fechaFin: period.fechaFin,
          estado: 'ABIERTO',
          creadoPorUsuarioId: period.creadoPorUsuarioId,
          version: 1,
          createdAt: period.now,
          updatedAt: period.now,
        }),
        this.db.insert(periodosContablesHistorial).values({
          id: historyId,
          periodoContableId: period.id,
          accion: 'CREACION',
          estadoAnterior: null,
          estadoNuevo: 'ABIERTO',
          motivo: `Apertura de periodo ${period.tipoPeriodo.toLowerCase()} ${period.codigoPeriodo}`,
          ejecutadoPorUsuarioId: period.creadoPorUsuarioId,
          fechaAccion: period.now,
        }),
      ]);
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_PERIOD_CODE' };
      throw error;
    }
  }

  async closePeriod(params: {
    id: string;
    expectedVersion: number;
    motivo: string;
    usuarioId: string;
    historyId: string;
    now: string;
  }): Promise<AccountingPeriodRecord | null> {
    // Transacción D1 (RB-08): el historial inmutable y la transición comparten la misma guarda sobre el
    // estado previo; la transición va al final para que la guarda se evalúe antes de incrementar la versión.
    const guard = sql`EXISTS (SELECT 1 FROM periodos_contables pg WHERE pg.id = ${params.id} AND pg.version = ${params.expectedVersion} AND pg.estado = 'ABIERTO')`;
    const results = await this.db.$client.batch([
      toD1Statement(
        this.db,
        sql`INSERT INTO periodos_contables_historial
              (id, periodo_contable_id, accion, estado_anterior, estado_nuevo, motivo, ejecutado_por_usuario_id, fecha_accion)
            SELECT ${params.historyId}, ${params.id}, 'CIERRE', 'ABIERTO', 'CERRADO', ${params.motivo}, ${params.usuarioId}, ${params.now}
            WHERE ${guard}`,
      ),
      toD1Statement(
        this.db,
        this.db
          .update(periodosContables)
          .set({
            estado: 'CERRADO',
            fechaCierre: params.now,
            cerradoPorUsuarioId: params.usuarioId,
            motivoCierre: params.motivo,
            version: sql`${periodosContables.version} + 1`,
            updatedAt: params.now,
          })
          .where(
            and(
              eq(periodosContables.id, params.id),
              eq(periodosContables.version, params.expectedVersion),
              eq(periodosContables.estado, 'ABIERTO'),
            ),
          ),
      ),
    ]);
    if ((results[1]?.meta.changes ?? 0) === 0) return null;

    const updated = await this.db.select().from(periodosContables).where(eq(periodosContables.id, params.id)).get();
    if (!updated) return null;
    const [mapped] = await this.mapPeriods([updated]);
    return mapped ?? null;
  }

  async reopenPeriod(params: {
    id: string;
    expectedVersion: number;
    motivo: string;
    usuarioId: string;
    historyId: string;
    now: string;
  }): Promise<AccountingPeriodRecord | null> {
    // Transacción D1 (RB-08): el historial inmutable y la transición comparten la misma guarda sobre el
    // estado previo; la transición va al final para que la guarda se evalúe antes de incrementar la versión.
    const guard = sql`EXISTS (SELECT 1 FROM periodos_contables pg WHERE pg.id = ${params.id} AND pg.version = ${params.expectedVersion} AND pg.estado = 'CERRADO')`;
    const results = await this.db.$client.batch([
      toD1Statement(
        this.db,
        sql`INSERT INTO periodos_contables_historial
              (id, periodo_contable_id, accion, estado_anterior, estado_nuevo, motivo, ejecutado_por_usuario_id, fecha_accion)
            SELECT ${params.historyId}, ${params.id}, 'REAPERTURA', 'CERRADO', 'ABIERTO', ${params.motivo}, ${params.usuarioId}, ${params.now}
            WHERE ${guard}`,
      ),
      toD1Statement(
        this.db,
        this.db
          .update(periodosContables)
          .set({
            estado: 'ABIERTO',
            fechaReapertura: params.now,
            reabiertoPorUsuarioId: params.usuarioId,
            motivoReapertura: params.motivo,
            version: sql`${periodosContables.version} + 1`,
            updatedAt: params.now,
          })
          .where(
            and(
              eq(periodosContables.id, params.id),
              eq(periodosContables.version, params.expectedVersion),
              eq(periodosContables.estado, 'CERRADO'),
            ),
          ),
      ),
    ]);
    if ((results[1]?.meta.changes ?? 0) === 0) return null;

    const updated = await this.db.select().from(periodosContables).where(eq(periodosContables.id, params.id)).get();
    if (!updated) return null;
    const [mapped] = await this.mapPeriods([updated]);
    return mapped ?? null;
  }

  /* ------------------------------------ Paquetes Gestoría ------------------------------------ */

  private async mapGestoriaPackages(rows: PaqueteExportacionGestoriaRow[]): Promise<GestoriaPackageRecord[]> {
    if (rows.length === 0) return [];
    const userNames = await this.loadUserNames(rows.map((r) => r.generadoPorUsuarioId));
    const periodIds = [...new Set(rows.map((r) => r.periodoContableId))];
    const periods = await this.db
      .select({ id: periodosContables.id, codigoPeriodo: periodosContables.codigoPeriodo })
      .from(periodosContables)
      .where(inArray(periodosContables.id, periodIds));
    const codeMap = new Map(periods.map((p) => [p.id, p.codigoPeriodo]));

    return rows.map((row) => ({
      id: row.id,
      periodoContableId: row.periodoContableId,
      codigoPeriodo: codeMap.get(row.periodoContableId) ?? null,
      version: row.version,
      periodoInicio: row.periodoInicio as BusinessDate,
      periodoFin: row.periodoFin as BusinessDate,
      formato: row.formato,
      estado: row.estado,
      nombreArchivo: row.nombreArchivo,
      mimeType: row.mimeType,
      r2Key: row.r2Key,
      tamanoBytes: row.tamanoBytes,
      sha256: row.sha256,
      totalFacturas: row.totalFacturas,
      totalRectificativas: row.totalRectificativas,
      totalCobros: row.totalCobros,
      importeFacturadoBaseCents: row.importeFacturadoBaseCents,
      importeCobradoBaseCents: row.importeCobradoBaseCents,
      divisaBase: row.divisaBase,
      manifiesto: parseJsonSafe<GestoriaManifest>(row.manifiestoJson, {
        periodoId: row.periodoContableId,
        codigoPeriodo: codeMap.get(row.periodoContableId) ?? row.periodoContableId,
        periodoInicio: row.periodoInicio,
        periodoFin: row.periodoFin,
        version: row.version,
        formato: row.formato,
        generadoEnUtc: row.fechaGeneracion,
        emisor: { nombreEmpresa: '', identificacionFiscal: '', divisaBase: row.divisaBase },
        totales: {
          totalFacturas: row.totalFacturas,
          totalRectificativas: row.totalRectificativas,
          totalCobros: row.totalCobros,
          importeFacturadoBaseCents: row.importeFacturadoBaseCents,
          importeCobradoBaseCents: row.importeCobradoBaseCents,
          divisaBase: row.divisaBase,
        },
        archivos: [],
      }),
      generadoPorUsuarioId: row.generadoPorUsuarioId,
      generadoPorNombre: userNames.get(row.generadoPorUsuarioId) ?? null,
      fechaGeneracion: row.fechaGeneracion,
      descargadoPorUsuarioId: row.descargadoPorUsuarioId,
      ultimaDescargaEn: row.ultimaDescargaEn,
      createdAt: row.createdAt,
    }));
  }

  async listGestoriaPackages(periodoContableId?: string): Promise<GestoriaPackageRecord[]> {
    const rows = await this.db
      .select()
      .from(paquetesExportacionGestoria)
      .where(periodoContableId ? eq(paquetesExportacionGestoria.periodoContableId, periodoContableId) : undefined)
      .orderBy(desc(paquetesExportacionGestoria.fechaGeneracion), desc(paquetesExportacionGestoria.version));
    return this.mapGestoriaPackages(rows);
  }

  async findGestoriaPackageById(id: string): Promise<GestoriaPackageRecord | null> {
    const row = await this.db
      .select()
      .from(paquetesExportacionGestoria)
      .where(eq(paquetesExportacionGestoria.id, id))
      .get();
    if (!row) return null;
    const [mapped] = await this.mapGestoriaPackages([row]);
    return mapped ?? null;
  }

  async getNextGestoriaVersion(periodoContableId: string): Promise<number> {
    const row = await this.db
      .select({ maxVersion: sql<number>`COALESCE(MAX(${paquetesExportacionGestoria.version}), 0)` })
      .from(paquetesExportacionGestoria)
      .where(eq(paquetesExportacionGestoria.periodoContableId, periodoContableId))
      .get();
    return Number(row?.maxVersion ?? 0) + 1;
  }

  async queryGestoriaPeriodData(
    fechaInicio: BusinessDate,
    fechaFin: BusinessDate,
    monedaBase: string,
  ): Promise<{
    facturas: GestoriaFacturaRow[];
    rectificativas: GestoriaRectificativaRow[];
    cobros: GestoriaCobroRow[];
  }> {
    const invoiceRows = await this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        tipo: facturas.tipo,
        estado: facturas.estado,
        fechaEmision: facturas.fechaEmision,
        fechaVencimiento: facturas.fechaVencimiento,
        clienteId: facturas.clienteId,
        clienteNombre: clientes.nombre,
        clienteIdFiscal: datosFiscales.idFiscal,
        categoriaNombreSnapshot: facturas.categoriaNombreSnapshot,
        divisa: facturas.divisa,
        baseImponibleCents: facturas.baseImponibleCents,
        totalImpuestosCents: facturas.totalImpuestosCents,
        importeTotalCents: facturas.importeTotalCents,
        saldoPendienteCents: facturas.saldoPendienteCents,
        monedaBaseSnapshot: facturas.monedaBaseSnapshot,
        importeTotalMonedaBaseCents: facturas.importeTotalMonedaBaseCents,
      })
      .from(facturas)
      .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
      .leftJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
      .where(
        and(
          inArray(facturas.estado, ['EMITIDA', 'VENCIDA', 'PAGADA', 'RECTIFICADA', 'INCOBRABLE']),
          gte(facturas.fechaEmision, fechaInicio),
          lte(facturas.fechaEmision, fechaFin),
        ),
      )
      .orderBy(facturas.fechaEmision, facturas.numeroFactura);

    const creditNoteRows = await this.db
      .select({
        id: facturasRectificativas.id,
        numeroRectificativa: facturasRectificativas.numeroRectificativa,
        facturaOriginalNumero: facturas.numeroFactura,
        tipoRectificacion: facturasRectificativas.tipoRectificacion,
        fechaEmision: facturasRectificativas.fechaEmision,
        clienteNombre: clientes.nombre,
        clienteIdFiscal: datosFiscales.idFiscal,
        motivo: facturasRectificativas.motivo,
        divisa: facturasRectificativas.divisa,
        baseImponibleCents: facturasRectificativas.baseImponibleCents,
        totalImpuestosCents: facturasRectificativas.totalImpuestosCents,
        importeRectificacionCents: facturasRectificativas.importeRectificacionCents,
        monedaBaseSnapshot: facturasRectificativas.monedaBaseSnapshot,
        importeMonedaBaseCents: facturasRectificativas.importeMonedaBaseCents,
      })
      .from(facturasRectificativas)
      .innerJoin(clientes, eq(clientes.id, facturasRectificativas.clienteId))
      .leftJoin(datosFiscales, eq(datosFiscales.clienteId, clientes.id))
      .leftJoin(facturas, eq(facturas.id, facturasRectificativas.facturaOriginalId))
      .where(
        and(
          eq(facturasRectificativas.estado, 'EMITIDA'),
          gte(facturasRectificativas.fechaEmision, fechaInicio),
          lte(facturasRectificativas.fechaEmision, fechaFin),
        ),
      )
      .orderBy(facturasRectificativas.fechaEmision, facturasRectificativas.numeroRectificativa);

    const paymentRows = await this.db
      .select({
        id: conciliacionesPago.id,
        referenciaTransaccion: eventosCobro.referenciaTransaccion,
        origenPago: eventosCobro.origenPago,
        fechaCobro: eventosCobro.fechaCobro,
        clienteNombre: clientes.nombre,
        facturaNumero: facturas.numeroFactura,
        divisa: eventosCobro.divisa,
        importeAplicadoCents: conciliacionesPago.importeImputadoCents,
        tasaCambioMicrosSnapshot: facturas.tasaCambioMicrosSnapshot,
        monedaBaseSnapshot: facturas.monedaBaseSnapshot,
        estado: conciliacionesPago.estado,
      })
      .from(conciliacionesPago)
      .innerJoin(eventosCobro, eq(eventosCobro.id, conciliacionesPago.eventoCobroId))
      .innerJoin(facturas, eq(facturas.id, conciliacionesPago.facturaId))
      .innerJoin(clientes, eq(clientes.id, facturas.clienteId))
      .where(
        and(
          eq(conciliacionesPago.estado, 'ACTIVA'),
          gte(eventosCobro.fechaCobro, fechaInicio),
          lte(eventosCobro.fechaCobro, fechaFin),
        ),
      )
      .orderBy(eventosCobro.fechaCobro, conciliacionesPago.id);

    return {
      facturas: invoiceRows.map((r) => ({
        id: r.id,
        numeroFactura: r.numeroFactura ?? r.id,
        tipo: r.tipo,
        estado: r.estado,
        fechaEmision: r.fechaEmision ?? fechaInicio,
        fechaVencimiento: r.fechaVencimiento,
        clienteId: r.clienteId,
        clienteNombre: r.clienteNombre,
        clienteIdFiscal: r.clienteIdFiscal ?? '',
        categoriaNombre: r.categoriaNombreSnapshot,
        divisa: r.divisa,
        baseImponibleCents: r.baseImponibleCents,
        totalImpuestosCents: r.totalImpuestosCents,
        importeTotalCents: r.importeTotalCents,
        saldoPendienteCents: r.saldoPendienteCents,
        monedaBase: r.monedaBaseSnapshot ?? monedaBase,
        importeTotalMonedaBaseCents: r.importeTotalMonedaBaseCents ?? r.importeTotalCents,
      })),
      rectificativas: creditNoteRows.map((r) => ({
        id: r.id,
        numeroRectificativa: r.numeroRectificativa ?? r.id,
        facturaOriginalNumero: r.facturaOriginalNumero,
        tipoRectificacion: r.tipoRectificacion,
        fechaEmision: r.fechaEmision ?? fechaInicio,
        clienteNombre: r.clienteNombre,
        clienteIdFiscal: r.clienteIdFiscal ?? '',
        motivo: r.motivo,
        divisa: r.divisa,
        baseImponibleCents: r.baseImponibleCents,
        totalImpuestosCents: r.totalImpuestosCents,
        importeRectificacionCents: r.importeRectificacionCents,
        monedaBase: r.monedaBaseSnapshot ?? monedaBase,
        importeMonedaBaseCents: r.importeMonedaBaseCents ?? r.importeRectificacionCents,
      })),
      cobros: paymentRows.map((r) => {
        const appliedBase =
          r.divisa === (r.monedaBaseSnapshot ?? monedaBase) || !r.tasaCambioMicrosSnapshot
            ? r.importeAplicadoCents
            : Number(convertCentsWithRateMicros(cents(r.importeAplicadoCents), rateMicros(r.tasaCambioMicrosSnapshot)));
        return {
          id: r.id,
          referenciaTransaccion: r.referenciaTransaccion,
          origenPago: r.origenPago,
          fechaCobro: r.fechaCobro,
          clienteNombre: r.clienteNombre,
          facturaNumero: r.facturaNumero,
          divisa: r.divisa,
          importeAplicadoCents: r.importeAplicadoCents,
          monedaBase: r.monedaBaseSnapshot ?? monedaBase,
          importeAplicadoMonedaBaseCents: appliedBase,
          estado: r.estado,
        };
      }),
    };
  }

  async insertGestoriaPackage(
    record: Omit<GestoriaPackageRecord, 'codigoPeriodo' | 'generadoPorNombre'>,
  ): Promise<{ ok: boolean }> {
    try {
      await this.db.insert(paquetesExportacionGestoria).values({
        id: record.id,
        periodoContableId: record.periodoContableId,
        version: record.version,
        periodoInicio: record.periodoInicio,
        periodoFin: record.periodoFin,
        formato: record.formato,
        estado: record.estado,
        nombreArchivo: record.nombreArchivo,
        mimeType: record.mimeType,
        r2Key: record.r2Key,
        tamanoBytes: record.tamanoBytes,
        sha256: record.sha256,
        totalFacturas: record.totalFacturas,
        totalRectificativas: record.totalRectificativas,
        totalCobros: record.totalCobros,
        importeFacturadoBaseCents: record.importeFacturadoBaseCents,
        importeCobradoBaseCents: record.importeCobradoBaseCents,
        divisaBase: record.divisaBase,
        manifiestoJson: JSON.stringify(record.manifiesto),
        generadoPorUsuarioId: record.generadoPorUsuarioId,
        fechaGeneracion: record.fechaGeneracion,
        descargadoPorUsuarioId: record.descargadoPorUsuarioId,
        ultimaDescargaEn: record.ultimaDescargaEn,
        createdAt: record.createdAt,
      });
    } catch (error) {
      // Otra generación concurrente reservó la misma versión (UNIQUE periodo_contable_id, version / r2_key).
      if (isUniqueViolation(error)) return { ok: false };
      throw error;
    }
    return { ok: true };
  }

  async setGestoriaPackageEstado(
    id: string,
    from: GestoriaPackageRecord['estado'],
    to: GestoriaPackageRecord['estado'],
  ): Promise<void> {
    await this.db
      .update(paquetesExportacionGestoria)
      .set({ estado: to })
      .where(and(eq(paquetesExportacionGestoria.id, id), eq(paquetesExportacionGestoria.estado, from)));
  }
  async markGestoriaPackageDownloaded(id: string, usuarioId: string, now: string): Promise<void> {
    await this.db
      .update(paquetesExportacionGestoria)
      .set({
        estado: 'DESCARGADO',
        descargadoPorUsuarioId: usuarioId,
        ultimaDescargaEn: now,
      })
      .where(
        and(
          eq(paquetesExportacionGestoria.id, id),
          inArray(paquetesExportacionGestoria.estado, ['GENERADO', 'DESCARGADO']),
        ),
      );
  }

  /* ------------------------------------ Importaciones ------------------------------------ */

  async findExistingClientsByFiscalIds(normalizedIds: readonly string[]): Promise<Map<string, ExistingFiscalIdMatch>> {
    const unique = [...new Set(normalizedIds.filter((s) => s.length > 0))];
    if (unique.length === 0) return new Map();
    const rows = await this.db
      .select({
        clienteId: datosFiscales.clienteId,
        idFiscalNormalizado: datosFiscales.idFiscalNormalizado,
        nombre: clientes.nombre,
      })
      .from(datosFiscales)
      .innerJoin(clientes, eq(clientes.id, datosFiscales.clienteId))
      .where(inArray(datosFiscales.idFiscalNormalizado, unique));

    const map = new Map<string, ExistingFiscalIdMatch>();
    for (const row of rows) {
      if (!map.has(row.idFiscalNormalizado)) {
        map.set(row.idFiscalNormalizado, { clienteId: row.clienteId, nombre: row.nombre });
      }
    }
    return map;
  }

  async insertImportBatch(record: Omit<ImportBatchRecord, 'ejecutadoPorNombre'>): Promise<void> {
    await this.db.insert(importacionesLotes).values({
      id: record.id,
      tipo: record.tipo,
      nombreArchivo: record.nombreArchivo,
      estado: record.estado,
      totalFilas: record.totalFilas,
      filasValidas: record.filasValidas,
      filasImportadas: record.filasImportadas,
      filasOmitidas: record.filasOmitidas,
      filasErroneas: record.filasErroneas,
      mapeoColumnasJson: record.mapeoColumnas === null ? null : JSON.stringify(record.mapeoColumnas),
      resumenErroresJson: JSON.stringify(record.resumenErrores),
      entidadesCreadasJson: JSON.stringify(record.entidadesCreadas),
      ejecutadoPorUsuarioId: record.ejecutadoPorUsuarioId,
      createdAt: record.createdAt,
    });
  }

  private async mapImportBatches(rows: ImportacionLoteRow[]): Promise<ImportBatchRecord[]> {
    const userNames = await this.loadUserNames(rows.map((r) => r.ejecutadoPorUsuarioId));
    return rows.map((row) => ({
      id: row.id,
      tipo: row.tipo,
      nombreArchivo: row.nombreArchivo,
      estado: row.estado,
      totalFilas: row.totalFilas,
      filasValidas: row.filasValidas,
      filasImportadas: row.filasImportadas,
      filasOmitidas: row.filasOmitidas,
      filasErroneas: row.filasErroneas,
      mapeoColumnas: parseJsonSafe<Record<string, string> | null>(row.mapeoColumnasJson, null),
      resumenErrores: parseJsonSafe<Array<{ fila: number; errores: string[] }>>(row.resumenErroresJson, []),
      entidadesCreadas: parseJsonSafe<Array<{ id: string; etiqueta: string; fila?: number }>>(row.entidadesCreadasJson, []),
      ejecutadoPorUsuarioId: row.ejecutadoPorUsuarioId,
      ejecutadoPorNombre: userNames.get(row.ejecutadoPorUsuarioId) ?? null,
      createdAt: row.createdAt,
    }));
  }

  async listImportBatches(filter: {
    tipo?: 'CLIENTES_CSV' | 'FACTURAS_MIGRADAS' | undefined;
    page: number;
    pageSize: number;
  }): Promise<{ items: ImportBatchRecord[]; total: number }> {
    const where = filter.tipo ? eq(importacionesLotes.tipo, filter.tipo) : undefined;
    const [rows, totals] = await Promise.all([
      this.db
        .select()
        .from(importacionesLotes)
        .where(where)
        .orderBy(desc(importacionesLotes.createdAt))
        .limit(filter.pageSize)
        .offset((filter.page - 1) * filter.pageSize),
      this.db.select({ total: count() }).from(importacionesLotes).where(where),
    ]);
    return {
      items: await this.mapImportBatches(rows),
      total: totals[0]?.total ?? 0,
    };
  }

  async existsInvoiceNumber(numeroFactura: string): Promise<boolean> {
    const row = await this.db
      .select({ id: facturas.id })
      .from(facturas)
      .where(eq(facturas.numeroFactura, numeroFactura))
      .get();
    return row !== undefined;
  }

  /* ------------------------------------ RGPD ------------------------------------ */

  private async mapGdprRequests(rows: SolicitudAnonimizacionRow[]): Promise<GdprRequestRecord[]> {
    if (rows.length === 0) return [];
    const userNames = await this.loadUserNames(
      rows.flatMap((r) => [r.solicitadoPorUsuarioId, r.confirmadoPorUsuarioId]),
    );
    const clientIds = [...new Set(rows.map((r) => r.clienteId))];
    const contactIds = [...new Set(rows.map((r) => r.personaContactoId).filter((v): v is string => v !== null))];

    const [clientRows, contactRows] = await Promise.all([
      this.db.select({ id: clientes.id, nombre: clientes.nombre }).from(clientes).where(inArray(clientes.id, clientIds)),
      contactIds.length > 0
        ? this.db
            .select({ id: personasContacto.id, nombre: personasContacto.nombre, email: personasContacto.email })
            .from(personasContacto)
            .where(inArray(personasContacto.id, contactIds))
        : Promise.resolve([]),
    ]);

    const clientMap = new Map(clientRows.map((c) => [c.id, c.nombre]));
    const contactMap = new Map(contactRows.map((c) => [c.id, { nombre: c.nombre, email: c.email }]));

    return rows.map((row) => ({
      id: row.id,
      alcance: row.alcance,
      clienteId: row.clienteId,
      clienteNombre: clientMap.get(row.clienteId) ?? null,
      personaContactoId: row.personaContactoId,
      personaContactoNombre: row.personaContactoId ? (contactMap.get(row.personaContactoId)?.nombre ?? null) : null,
      personaContactoEmail: row.personaContactoId ? (contactMap.get(row.personaContactoId)?.email ?? null) : null,
      documentoSolicitud: row.documentoSolicitud,
      motivo: row.motivo,
      estado: row.estado,
      fechaSolicitud: row.fechaSolicitud,
      fechaConfirmacion: row.fechaConfirmacion,
      fechaEjecucion: row.fechaEjecucion,
      camposAnonimizados: parseJsonSafe<string[]>(row.camposAnonimizadosJson, []),
      deudaPendienteCents: row.deudaPendienteCents,
      datosMinimosRecobroConservados: toBool(row.datosMinimosRecobroConservados),
      vinculosAjenosPreservados: row.vinculosAjenosPreservados,
      suscripcionesDetenidas: row.suscripcionesDetenidas,
      solicitadoPorUsuarioId: row.solicitadoPorUsuarioId,
      solicitadoPorNombre: userNames.get(row.solicitadoPorUsuarioId) ?? null,
      confirmadoPorUsuarioId: row.confirmadoPorUsuarioId,
      confirmadoPorNombre: row.confirmadoPorUsuarioId ? (userNames.get(row.confirmadoPorUsuarioId) ?? null) : null,
      comentariosResolucion: row.comentariosResolucion,
      version: row.version,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  async listGdprRequests(
    filter: { estado?: EstadoAnonimizacion | undefined; clienteId?: string | undefined },
    scope: AccessScopeFilter,
  ): Promise<GdprRequestRecord[]> {
    const conditions: SQL[] = [];
    if (filter.estado !== undefined) conditions.push(eq(solicitudesAnonimizacion.estado, filter.estado));
    if (filter.clienteId !== undefined) conditions.push(eq(solicitudesAnonimizacion.clienteId, filter.clienteId));
    const scopeSql = clientScopeCondition(scope, solicitudesAnonimizacion.clienteId);
    if (scopeSql !== undefined) conditions.push(scopeSql);

    const rows = await this.db
      .select()
      .from(solicitudesAnonimizacion)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(solicitudesAnonimizacion.createdAt));
    return this.mapGdprRequests(rows);
  }

  async findGdprRequestById(id: string): Promise<GdprRequestRecord | null> {
    const row = await this.db
      .select()
      .from(solicitudesAnonimizacion)
      .where(eq(solicitudesAnonimizacion.id, id))
      .get();
    if (!row) return null;
    const [mapped] = await this.mapGdprRequests([row]);
    return mapped ?? null;
  }

  async insertGdprRequest(params: {
    id: string;
    alcance: AlcanceAnonimizacion;
    clienteId: string;
    personaContactoId: string | null;
    documentoSolicitud: string;
    motivo: string;
    solicitadoPorUsuarioId: string;
    now: string;
  }): Promise<void> {
    await this.db.insert(solicitudesAnonimizacion).values({
      id: params.id,
      alcance: params.alcance,
      clienteId: params.clienteId,
      personaContactoId: params.personaContactoId,
      documentoSolicitud: params.documentoSolicitud,
      motivo: params.motivo,
      estado: 'SOLICITADA',
      fechaSolicitud: params.now,
      solicitadoPorUsuarioId: params.solicitadoPorUsuarioId,
      version: 1,
      createdAt: params.now,
      updatedAt: params.now,
    });
  }

  async loadGdprImpactFacts(
    clienteId: string,
    personaContactoId: string | null,
  ): Promise<GdprImpactFacts | null> {
    const client = await this.db
      .select({ id: clientes.id, nombre: clientes.nombre })
      .from(clientes)
      .where(eq(clientes.id, clienteId))
      .get();
    if (!client) return null;

    let personaContactoNombre: string | null = null;
    const otherActiveCompanyLinks: Array<{ clienteId: string; clienteNombre: string }> = [];

    if (personaContactoId !== null) {
      const contact = await this.db
        .select({ id: personasContacto.id, nombre: personasContacto.nombre })
        .from(personasContacto)
        .where(eq(personasContacto.id, personaContactoId))
        .get();
      personaContactoNombre = contact?.nombre ?? null;

      const otherLinks = await this.db
        .select({
          clienteId: clientesContactos.clienteId,
          clienteNombre: clientes.nombre,
        })
        .from(clientesContactos)
        .innerJoin(clientes, eq(clientes.id, clientesContactos.clienteId))
        .where(
          and(
            eq(clientesContactos.personaContactoId, personaContactoId),
            ne(clientesContactos.clienteId, clienteId),
            eq(clientesContactos.activo, 1),
          ),
        );
      for (const link of otherLinks) {
        otherActiveCompanyLinks.push({ clienteId: link.clienteId, clienteNombre: link.clienteNombre });
      }
    }

    const [debtStats, totalInvoicesRow, totalDocsRow, clientLinks, activeSubs] = await Promise.all([
      this.db
        .select({
          deuda: sql<number>`COALESCE(SUM(${facturas.saldoPendienteCents}), 0)`,
          conDeuda: count(),
        })
        .from(facturas)
        .where(
          and(
            eq(facturas.clienteId, clienteId),
            inArray(facturas.estado, ['EMITIDA', 'VENCIDA']),
            sql`${facturas.saldoPendienteCents} > 0`,
          ),
        )
        .get(),
      this.db
        .select({ total: count() })
        .from(facturas)
        .where(eq(facturas.clienteId, clienteId))
        .get(),
      this.db
        .select({ total: count() })
        .from(documentos)
        .where(and(eq(documentos.clienteId, clienteId), eq(documentos.inmutable, 1)))
        .get(),
      this.db
        .select({ personaContactoId: clientesContactos.personaContactoId })
        .from(clientesContactos)
        .where(eq(clientesContactos.clienteId, clienteId)),
      this.db
        .select({ id: suscripciones.id })
        .from(suscripciones)
        .where(
          and(
            eq(suscripciones.clienteId, clienteId),
            inArray(suscripciones.estado, ['ACTIVA', 'SUSPENDIDA', 'PENDIENTE']),
          ),
        ),
    ]);

    const exclusiveClientContactIds: string[] = [];
    const sharedClientContactIds: string[] = [];
    const uniqueContactIds = [...new Set(clientLinks.map((l) => l.personaContactoId))];

    if (uniqueContactIds.length > 0) {
      const otherLinksForAll = await this.db
        .select({
          personaContactoId: clientesContactos.personaContactoId,
          clienteId: clientesContactos.clienteId,
          clienteNombre: clientes.nombre,
        })
        .from(clientesContactos)
        .innerJoin(clientes, eq(clientes.id, clientesContactos.clienteId))
        .where(
          and(
            inArray(clientesContactos.personaContactoId, uniqueContactIds),
            ne(clientesContactos.clienteId, clienteId),
            eq(clientesContactos.activo, 1),
          ),
        );
      const sharedSet = new Set(otherLinksForAll.map((l) => l.personaContactoId));
      for (const cid of uniqueContactIds) {
        if (sharedSet.has(cid)) {
          sharedClientContactIds.push(cid);
        } else {
          exclusiveClientContactIds.push(cid);
        }
      }
      if (personaContactoId === null) {
        const seenOther = new Set<string>();
        for (const l of otherLinksForAll) {
          if (!seenOther.has(l.clienteId)) {
            seenOther.add(l.clienteId);
            otherActiveCompanyLinks.push({ clienteId: l.clienteId, clienteNombre: l.clienteNombre });
          }
        }
      }
    }

    return {
      clienteNombre: client.nombre,
      personaContactoNombre,
      deudaPendienteCents: Number(debtStats?.deuda ?? 0),
      facturasConDeudaCount: Number(debtStats?.conDeuda ?? 0),
      facturasPreservadasCount: Number(totalInvoicesRow?.total ?? 0),
      documentosPdfPreservadosCount: Number(totalDocsRow?.total ?? 0),
      otherActiveCompanyLinks,
      exclusiveClientContactIds,
      sharedClientContactIds,
      activeSubscriptionIds: activeSubs.map((s) => s.id),
    };
  }

  async executeGdprAnonymization(params: {
    requestId: string;
    expectedVersion: number;
    alcance: AlcanceAnonimizacion;
    clienteId: string;
    personaContactoId: string | null;
    anonymizeGlobalContact: boolean;
    exclusiveClientContactIds: readonly string[];
    deudaPendienteCents: number;
    datosMinimosRecobroConservados: boolean;
    vinculosAjenosPreservados: number;
    activeSubscriptionIds: readonly string[];
    nuevoEstadoCliente: EstadoCliente | null;
    camposAnonimizados: readonly string[];
    confirmadoPorUsuarioId: string;
    comentariosResolucion: string;
    now: string;
    today: BusinessDate;
  }): Promise<GdprRequestRecord | null> {
    // Transacción D1 única (RB-10, RB-28, Q-08): todos los efectos comparten la guarda sobre el estado
    // previo de la solicitud (SOLICITADA + versión esperada) y la transición SOLICITADA → EJECUTADA va al
    // final. Si otra ejecución gana la carrera, ningún efecto se aplica; si un efecto falla, nada se aplica.
    // Facturas, documentos (PDFs en R2), registros_envio y registros_auditoria nunca se tocan.
    const guard = sql`EXISTS (SELECT 1 FROM solicitudes_anonimizacion sg WHERE sg.id = ${params.requestId} AND sg.version = ${params.expectedVersion} AND sg.estado = 'SOLICITADA')`;
    const effects: D1PreparedStatement[] = [];

    const anonymizeContact = (contactId: string): void => {
      const anon = buildAnonymizedContactFields(contactId, params.now);
      effects.push(
        toD1Statement(
          this.db,
          this.db
            .update(personasContacto)
            .set({
              nombre: anon.nombre,
              email: anon.email,
              telefono: null,
              telefonoValido: 0,
              activo: 0,
              fechaAnonimizacion: anon.fechaAnonimizacion,
              version: sql`${personasContacto.version} + 1`,
              updatedAt: params.now,
            })
            .where(and(eq(personasContacto.id, contactId), guard)),
        ),
      );
    };

    if (params.alcance === 'CONTACTO_EN_CLIENTE' && params.personaContactoId !== null) {
      effects.push(
        toD1Statement(
          this.db,
          this.db
            .update(clientesContactos)
            .set({ activo: 0, consentimientoWhatsapp: 0, updatedAt: params.now })
            .where(
              and(
                eq(clientesContactos.clienteId, params.clienteId),
                eq(clientesContactos.personaContactoId, params.personaContactoId),
                guard,
              ),
            ),
        ),
      );
      if (params.anonymizeGlobalContact) anonymizeContact(params.personaContactoId);
    } else if (params.alcance === 'CONTACTO_GLOBAL' && params.personaContactoId !== null) {
      effects.push(
        toD1Statement(
          this.db,
          this.db
            .update(clientesContactos)
            .set({ activo: 0, consentimientoWhatsapp: 0, updatedAt: params.now })
            .where(and(eq(clientesContactos.personaContactoId, params.personaContactoId), guard)),
        ),
      );
      anonymizeContact(params.personaContactoId);
    } else if (params.alcance === 'CLIENTE') {
      // Detener suscripciones vigentes sin condonar deuda previa (RB-18)
      if (params.activeSubscriptionIds.length > 0) {
        effects.push(
          toD1Statement(
            this.db,
            this.db
              .update(suscripciones)
              .set({
                estado: 'CANCELADA',
                fechaBajaEfectiva: params.today,
                motivoEstado: 'Baja por solicitud de supresión RGPD',
                version: sql`${suscripciones.version} + 1`,
                updatedAt: params.now,
              })
              .where(
                and(
                  inArray(suscripciones.id, [...params.activeSubscriptionIds]),
                  inArray(suscripciones.estado, ['ACTIVA', 'SUSPENDIDA', 'PENDIENTE']),
                  guard,
                ),
              ),
          ),
        );
      }

      const hasDebt = params.deudaPendienteCents > 0;
      const clientFields = buildAnonymizedClientFields(params.clienteId, hasDebt);
      effects.push(
        toD1Statement(
          this.db,
          this.db
            .update(clientes)
            .set({
              ...(clientFields.nombre !== undefined ? { nombre: clientFields.nombre } : {}),
              notasComerciales: null,
              web: null,
              estado: clientFields.estado,
              motivoEstado: clientFields.motivoEstado,
              version: sql`${clientes.version} + 1`,
              updatedAt: params.now,
            })
            .where(and(eq(clientes.id, params.clienteId), guard)),
        ),
      );

      if (!hasDebt) {
        // Sin deuda: desactivar todos los vínculos del cliente y anonimizar contactos exclusivos
        effects.push(
          toD1Statement(
            this.db,
            this.db
              .update(clientesContactos)
              .set({ activo: 0, consentimientoWhatsapp: 0, updatedAt: params.now })
              .where(and(eq(clientesContactos.clienteId, params.clienteId), guard)),
          ),
        );
        for (const contactId of params.exclusiveClientContactIds) anonymizeContact(contactId);
      }
    }

    const transition = toD1Statement(
      this.db,
      this.db
        .update(solicitudesAnonimizacion)
        .set({
          estado: 'EJECUTADA',
          fechaConfirmacion: params.now,
          fechaEjecucion: params.now,
          camposAnonimizadosJson: JSON.stringify(params.camposAnonimizados),
          deudaPendienteCents: params.deudaPendienteCents,
          datosMinimosRecobroConservados: toInt(params.datosMinimosRecobroConservados),
          vinculosAjenosPreservados: params.vinculosAjenosPreservados,
          suscripcionesDetenidas: params.activeSubscriptionIds.length,
          confirmadoPorUsuarioId: params.confirmadoPorUsuarioId,
          comentariosResolucion: params.comentariosResolucion,
          version: sql`${solicitudesAnonimizacion.version} + 1`,
          updatedAt: params.now,
        })
        .where(
          and(
            eq(solicitudesAnonimizacion.id, params.requestId),
            eq(solicitudesAnonimizacion.version, params.expectedVersion),
            eq(solicitudesAnonimizacion.estado, 'SOLICITADA'),
          ),
        ),
    );

    const results = await this.db.$client.batch([...effects, transition]);
    if ((results[results.length - 1]?.meta.changes ?? 0) === 0) return null;

    const updatedReq = await this.db
      .select()
      .from(solicitudesAnonimizacion)
      .where(eq(solicitudesAnonimizacion.id, params.requestId))
      .get();
    if (!updatedReq) return null;
    const [mapped] = await this.mapGdprRequests([updatedReq]);
    return mapped ?? null;
  }

  async rejectGdprRequest(params: {
    requestId: string;
    expectedVersion: number;
    confirmadoPorUsuarioId: string;
    comentariosResolucion: string;
    now: string;
  }): Promise<GdprRequestRecord | null> {
    const updated = await this.db
      .update(solicitudesAnonimizacion)
      .set({
        estado: 'RECHAZADA',
        fechaConfirmacion: params.now,
        confirmadoPorUsuarioId: params.confirmadoPorUsuarioId,
        comentariosResolucion: params.comentariosResolucion,
        version: sql`${solicitudesAnonimizacion.version} + 1`,
        updatedAt: params.now,
      })
      .where(
        and(
          eq(solicitudesAnonimizacion.id, params.requestId),
          eq(solicitudesAnonimizacion.version, params.expectedVersion),
          eq(solicitudesAnonimizacion.estado, 'SOLICITADA'),
        ),
      )
      .returning()
      .get();

    if (!updated) return null;
    const [mapped] = await this.mapGdprRequests([updated]);
    return mapped ?? null;
  }

  /* ------------------------------------ Copias de Seguridad ------------------------------------ */

  private async mapBackups(rows: CopiaSeguridadRow[]): Promise<BackupRecord[]> {
    const userNames = await this.loadUserNames(rows.map((r) => r.iniciadoPorUsuarioId));
    return rows.map((row) => ({
      id: row.id,
      tareaBatchId: row.tareaBatchId,
      origen: row.origen,
      claveIdempotencia: row.claveIdempotencia,
      fechaNegocio: row.fechaNegocio as BusinessDate,
      fechaGeneracion: row.fechaGeneracion,
      estado: row.estado,
      r2Key: row.r2Key,
      tamanoBytes: row.tamanoBytes,
      sha256: row.sha256,
      schemaVersion: row.schemaVersion,
      totalTablas: row.totalTablas,
      totalRegistros: row.totalRegistros,
      manifiesto: parseJsonSafe<Record<string, unknown>>(row.manifiestoJson, {}),
      retencionDias: row.retencionDias,
      expiresAt: row.expiresAt,
      errorDetalle: row.errorDetalle,
      iniciadoPorUsuarioId: row.iniciadoPorUsuarioId,
      iniciadoPorNombre: row.iniciadoPorUsuarioId ? (userNames.get(row.iniciadoPorUsuarioId) ?? null) : null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  async listBackups(limit = 50): Promise<BackupRecord[]> {
    const rows = await this.db
      .select()
      .from(copiasSeguridad)
      .orderBy(desc(copiasSeguridad.fechaGeneracion))
      .limit(limit);
    return this.mapBackups(rows);
  }

  async findBackupById(id: string): Promise<BackupRecord | null> {
    const row = await this.db.select().from(copiasSeguridad).where(eq(copiasSeguridad.id, id)).get();
    if (!row) return null;
    const [mapped] = await this.mapBackups([row]);
    return mapped ?? null;
  }

  async findBackupByIdempotencyKey(claveIdempotencia: string): Promise<BackupRecord | null> {
    const row = await this.db
      .select()
      .from(copiasSeguridad)
      .where(eq(copiasSeguridad.claveIdempotencia, claveIdempotencia))
      .get();
    if (!row) return null;
    const [mapped] = await this.mapBackups([row]);
    return mapped ?? null;
  }

  async findLatestBackupForHealth(): Promise<LatestBackupHealthSummary | null> {
    const row = await this.db
      .select({
        id: copiasSeguridad.id,
        origen: copiasSeguridad.origen,
        fechaNegocio: copiasSeguridad.fechaNegocio,
        fechaGeneracion: copiasSeguridad.fechaGeneracion,
        estado: copiasSeguridad.estado,
        tamanoBytes: copiasSeguridad.tamanoBytes,
        totalTablas: copiasSeguridad.totalTablas,
        totalRegistros: copiasSeguridad.totalRegistros,
        expiresAt: copiasSeguridad.expiresAt,
      })
      .from(copiasSeguridad)
      .where(eq(copiasSeguridad.estado, 'COMPLETADA'))
      .orderBy(desc(copiasSeguridad.fechaGeneracion))
      .limit(1)
      .get();
    if (!row) return null;
    return {
      ...row,
      fechaNegocio: row.fechaNegocio as BusinessDate,
    };
  }

  async insertBackupInProgress(params: {
    id: string;
    tareaBatchId: string | null;
    origen: 'CRON' | 'MANUAL';
    claveIdempotencia: string;
    fechaNegocio: BusinessDate;
    schemaVersion: string;
    retencionDias: number;
    expiresAt: string;
    iniciadoPorUsuarioId: string | null;
    now: string;
  }): Promise<BackupRecord | null> {
    let row: typeof copiasSeguridad.$inferSelect;
    try {
      row = await this.db
        .insert(copiasSeguridad)
        .values({
          id: params.id,
          tareaBatchId: params.tareaBatchId,
          origen: params.origen,
          claveIdempotencia: params.claveIdempotencia,
          fechaNegocio: params.fechaNegocio,
          fechaGeneracion: params.now,
          estado: 'EN_PROGRESO',
          schemaVersion: params.schemaVersion,
          retencionDias: params.retencionDias,
          expiresAt: params.expiresAt,
          iniciadoPorUsuarioId: params.iniciadoPorUsuarioId,
          createdAt: params.now,
          updatedAt: params.now,
        })
        .returning()
        .get();
    } catch (error) {
      // Carrera con otra ejecución que reservó la misma clave de idempotencia (UNIQUE).
      if (isUniqueViolation(error)) return null;
      throw error;
    }
    const [mapped] = await this.mapBackups([row]);
    return mapped ?? null;
  }

  async restartBackupAttempt(params: {
    id: string;
    tareaBatchId: string | null;
    retencionDias: number;
    expiresAt: string;
    iniciadoPorUsuarioId: string | null;
    staleBefore: string;
    now: string;
  }): Promise<BackupRecord | null> {
    const row = await this.db
      .update(copiasSeguridad)
      .set({
        estado: 'EN_PROGRESO',
        tareaBatchId: params.tareaBatchId,
        fechaGeneracion: params.now,
        r2Key: null,
        tamanoBytes: 0,
        sha256: null,
        totalTablas: 0,
        totalRegistros: 0,
        manifiestoJson: '{}',
        retencionDias: params.retencionDias,
        expiresAt: params.expiresAt,
        errorDetalle: null,
        iniciadoPorUsuarioId: params.iniciadoPorUsuarioId,
        updatedAt: params.now,
      })
      .where(
        and(
          eq(copiasSeguridad.id, params.id),
          sql`(${copiasSeguridad.estado} = 'FALLIDA' OR (${copiasSeguridad.estado} = 'EN_PROGRESO' AND ${copiasSeguridad.updatedAt} < ${params.staleBefore}))`,
        ),
      )
      .returning()
      .get();
    if (!row) return null;
    const [mapped] = await this.mapBackups([row]);
    return mapped ?? null;
  }

  async completeBackup(params: {
    id: string;
    r2Key: string;
    tamanoBytes: number;
    sha256: string;
    totalTablas: number;
    totalRegistros: number;
    manifiesto: Record<string, unknown>;
    now: string;
  }): Promise<BackupRecord> {
    const row = await this.db
      .update(copiasSeguridad)
      .set({
        estado: 'COMPLETADA',
        r2Key: params.r2Key,
        tamanoBytes: params.tamanoBytes,
        sha256: params.sha256,
        totalTablas: params.totalTablas,
        totalRegistros: params.totalRegistros,
        manifiestoJson: JSON.stringify(params.manifiesto),
        updatedAt: params.now,
      })
      .where(eq(copiasSeguridad.id, params.id))
      .returning()
      .get();
    const [mapped] = await this.mapBackups([row]);
    return mapped!;
  }

  async failBackup(id: string, errorDetalle: string, now: string): Promise<void> {
    await this.db
      .update(copiasSeguridad)
      .set({
        estado: 'FALLIDA',
        errorDetalle: errorDetalle.slice(0, 1000),
        updatedAt: now,
      })
      .where(and(eq(copiasSeguridad.id, id), eq(copiasSeguridad.estado, 'EN_PROGRESO')));
  }

  async findExpiredCompletedBackups(now: string): Promise<Array<{ id: string; r2Key: string | null }>> {
    return this.db
      .select({ id: copiasSeguridad.id, r2Key: copiasSeguridad.r2Key })
      .from(copiasSeguridad)
      .where(and(eq(copiasSeguridad.estado, 'COMPLETADA'), lte(copiasSeguridad.expiresAt, now)));
  }

  async markBackupExpired(id: string, now: string): Promise<void> {
    await this.db
      .update(copiasSeguridad)
      .set({ estado: 'EXPIRADA', updatedAt: now })
      .where(eq(copiasSeguridad.id, id));
  }

  async exportTableRows(tableName: string): Promise<Record<string, unknown>[]> {
    if (!ALLOWED_BACKUP_TABLES.has(tableName)) {
      throw new RangeError(`Tabla no autorizada para exportación de backup: ${tableName}`);
    }
    const result = await this.db.$client.prepare(`SELECT * FROM "${tableName}"`).all<Record<string, unknown>>();
    return result.results ?? [];
  }

  async listDocumentsInventory(): Promise<
    Array<{ id: string; r2Key: string; sha256: string; tamanoBytes: number; tipoDocumento: string }>
  > {
    return this.db
      .select({
        id: documentos.id,
        r2Key: documentos.r2Key,
        sha256: documentos.sha256,
        tamanoBytes: documentos.tamanoBytes,
        tipoDocumento: documentos.tipoDocumento,
      })
      .from(documentos);
  }

  /* ------------------------------------ API Externa ------------------------------------ */

  private async mapApiClients(rows: ApiClientRow[]): Promise<ApiClientRecord[]> {
    const userNames = await this.loadUserNames(rows.map((r) => r.creadoPorUsuarioId));
    return rows.map((row) => ({
      id: row.id,
      nombre: row.nombre,
      descripcion: row.descripcion,
      prefijoClave: row.prefijoClave,
      keyHash: row.keyHash,
      scopes: parseJsonSafe<ApiScope[]>(row.scopesJson, []),
      activo: toBool(row.activo),
      ultimoUsoEn: row.ultimoUsoEn,
      creadoPorUsuarioId: row.creadoPorUsuarioId,
      creadoPorNombre: userNames.get(row.creadoPorUsuarioId) ?? null,
      revocadoPorUsuarioId: row.revocadoPorUsuarioId,
      revocadoEn: row.revocadoEn,
      motivoRevocacion: row.motivoRevocacion,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  async listApiClients(): Promise<ApiClientRecord[]> {
    const rows = await this.db
      .select()
      .from(apiClients)
      .orderBy(desc(apiClients.activo), desc(apiClients.createdAt));
    return this.mapApiClients(rows);
  }

  async findApiClientById(id: string): Promise<ApiClientRecord | null> {
    const row = await this.db.select().from(apiClients).where(eq(apiClients.id, id)).get();
    if (!row) return null;
    const [mapped] = await this.mapApiClients([row]);
    return mapped ?? null;
  }

  async findActiveApiClientByKeyHash(keyHash: string): Promise<ApiClientRecord | null> {
    const row = await this.db
      .select()
      .from(apiClients)
      .where(and(eq(apiClients.keyHash, keyHash), eq(apiClients.activo, 1)))
      .get();
    if (!row) return null;
    const [mapped] = await this.mapApiClients([row]);
    return mapped ?? null;
  }

  async insertApiClient(params: {
    id: string;
    nombre: string;
    descripcion: string | null;
    prefijoClave: string;
    keyHash: string;
    scopes: ApiScope[];
    creadoPorUsuarioId: string;
    now: string;
  }): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_NAME' }> {
    try {
      await this.db.insert(apiClients).values({
        id: params.id,
        nombre: params.nombre,
        descripcion: params.descripcion,
        prefijoClave: params.prefijoClave,
        keyHash: params.keyHash,
        scopesJson: JSON.stringify(params.scopes),
        activo: 1,
        creadoPorUsuarioId: params.creadoPorUsuarioId,
        createdAt: params.now,
        updatedAt: params.now,
      });
      return { ok: true };
    } catch (error) {
      if (isUniqueViolation(error)) return { ok: false, reason: 'DUPLICATE_NAME' };
      throw error;
    }
  }

  async revokeApiClient(id: string, usuarioId: string, motivo: string, now: string): Promise<ApiClientRecord | null> {
    const row = await this.db
      .update(apiClients)
      .set({
        activo: 0,
        revocadoPorUsuarioId: usuarioId,
        revocadoEn: now,
        motivoRevocacion: motivo,
        updatedAt: now,
      })
      .where(and(eq(apiClients.id, id), eq(apiClients.activo, 1)))
      .returning()
      .get();
    if (!row) return null;
    const [mapped] = await this.mapApiClients([row]);
    return mapped ?? null;
  }

  async touchApiClientLastUsed(id: string, now: string): Promise<void> {
    await this.db
      .update(apiClients)
      .set({ ultimoUsoEn: now, updatedAt: now })
      .where(eq(apiClients.id, id));
  }

  async findClientPendingInvoicesForExternalDebt(clienteId: string): Promise<ExternalClientDebtInvoiceRow[]> {
    return this.db
      .select({
        id: facturas.id,
        numeroFactura: facturas.numeroFactura,
        estado: facturas.estado,
        fechaEmision: facturas.fechaEmision,
        fechaVencimiento: facturas.fechaVencimiento,
        divisa: facturas.divisa,
        importeTotalCents: facturas.importeTotalCents,
        saldoPendienteCents: facturas.saldoPendienteCents,
        tasaCambioMicrosSnapshot: facturas.tasaCambioMicrosSnapshot,
        monedaBaseSnapshot: facturas.monedaBaseSnapshot,
      })
      .from(facturas)
      .where(
        and(
          eq(facturas.clienteId, clienteId),
          inArray(facturas.estado, ['EMITIDA', 'VENCIDA']),
          sql`${facturas.saldoPendienteCents} > 0`,
        ),
      )
      .orderBy(facturas.fechaVencimiento, facturas.id);
  }

  async cancelClientSubscriptionsForExternalRequest(params: {
    clienteId: string;
    expectedClientVersion: number;
    fechaBajaEfectiva: BusinessDate;
    motivo: string;
    now: string;
  }): Promise<{ cancelledSubscriptionsCount: number; clientState: EstadoCliente } | null> {
    // Transacción D1 única (RB-06, RB-18): las suscripciones solo se cancelan si el cliente sigue en la
    // versión observada y en un estado que admite la baja; la transición del cliente va al final.
    const guard = sql`EXISTS (SELECT 1 FROM clientes cg WHERE cg.id = ${params.clienteId} AND cg.version = ${params.expectedClientVersion} AND cg.estado IN ('ACTIVO', 'BAJA_SOLICITADA'))`;
    const results = await this.db.$client.batch([
      toD1Statement(
        this.db,
        this.db
          .update(suscripciones)
          .set({
            estado: 'CANCELADA',
            fechaBajaEfectiva: params.fechaBajaEfectiva,
            motivoEstado: params.motivo,
            version: sql`${suscripciones.version} + 1`,
            updatedAt: params.now,
          })
          .where(
            and(
              eq(suscripciones.clienteId, params.clienteId),
              inArray(suscripciones.estado, ['PENDIENTE', 'ACTIVA', 'SUSPENDIDA']),
              guard,
            ),
          ),
      ),
      toD1Statement(
        this.db,
        this.db
          .update(clientes)
          .set({
            estado: 'BAJA_SOLICITADA',
            motivoEstado: params.motivo,
            version: sql`${clientes.version} + 1`,
            updatedAt: params.now,
          })
          .where(
            and(
              eq(clientes.id, params.clienteId),
              eq(clientes.version, params.expectedClientVersion),
              inArray(clientes.estado, ['ACTIVO', 'BAJA_SOLICITADA']),
            ),
          ),
      ),
    ]);
    if ((results[1]?.meta.changes ?? 0) === 0) return null;

    return {
      cancelledSubscriptionsCount: results[0]?.meta.changes ?? 0,
      clientState: 'BAJA_SOLICITADA',
    };
  }
}
