import { resolveDateWindow, resolveObjectivePeriodBounds } from '../../domain/reporting/date-windows';
import {
  calculateObjectiveProgress,
  computeDashboardMetrics,
  evaluateSubscriptionMrr,
  isOpenInvoiceOverdue,
  resolveCollectionBaseCents,
  resolveCreditNoteBaseCents,
  resolveInvoicePendingBaseCents,
  resolveInvoiceTotalBaseCents,
} from '../../domain/reporting/kpi-calculator';
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../../domain/security/audit-actions';
import { isUniqueViolation } from '../../infrastructure/db/repositories/scope-sql';
import { nowUtcIso, parseBusinessDate, toBusinessDate, type UtcIsoString } from '../../shared/datetime';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors';
import { addCents, cents, ZERO_CENTS } from '../../shared/money';
import { normalizeSavedViewName } from '../../shared/reporting';
import {
  ReportFiltersSchema,
  type CleanupTempReportsRequest,
  type CleanupTempReportsResponse,
  type CreateObjectiveRequest,
  type CreateSavedReportViewRequest,
  type DashboardDrilldownQuery,
  type DashboardDrilldownResponse,
  type DashboardQuery,
  type DashboardResponse,
  type DrilldownItemDto,
  type ExportReportRequest,
  type GlobalSearchQuery,
  type GlobalSearchResponse,
  type ListObjectivesQuery,
  type ListTempReportsQuery,
  type ObjectiveHistoryResponse,
  type ObjectiveProgressDto,
  type ObjectivesListResponse,
  type ReportFilters,
  type SavedReportViewDto,
  type SavedReportViewsListResponse,
  type TempReportDto,
  type TempReportsListResponse,
  type ToggleObjectiveRequest,
  type UpdateObjectiveRequest,
  type UpdateSavedReportViewRequest,
} from '../../shared/schemas/reporting';
import {
  computeRequestHash,
  IDEMPOTENCY_KEY_REUSED_MESSAGE,
  IDEMPOTENCY_OPERATIONS,
  IDEMPOTENCY_TTL_MS,
  type IdempotencyOperation,
} from '../billing/idempotency';
import type { IIdempotencyRepository } from '../billing/ports';
import type { IDomainEventBus } from '../events/domain-event';
import type { IdempotentResult } from '../facades/facturacion-facade';
import type { Clock } from '../security/ports';
import { actorToEventActor, type AuthenticatedActor, type RequestContext } from '../security/types';
import type {
  IReportingRepository,
  ITempReportCleanupService,
  ITempReportStoragePort,
  ObjectiveHistoryRecord,
  ObjectiveRecord,
  ReportingScope,
  SavedReportViewRecord,
  TempReportRecord,
} from '../reporting/ports';
import type { ReportGeneratorRegistry } from '../reporting/report-generation-template';

export interface DownloadedTempReport {
  readonly record: TempReportRecord;
  readonly body: ArrayBuffer;
}

export interface IReportingFacade {
  getDashboard(scope: ReportingScope, query: DashboardQuery): Promise<DashboardResponse>;
  getDashboardDrilldown(scope: ReportingScope, query: DashboardDrilldownQuery): Promise<DashboardDrilldownResponse>;

  listObjectives(scope: ReportingScope, query: ListObjectivesQuery): Promise<ObjectivesListResponse>;
  createObjective(
    scope: ReportingScope,
    input: CreateObjectiveRequest,
    idempotencyKey: string | null,
    ctx: RequestContext,
  ): Promise<IdempotentResult<ObjectiveProgressDto>>;
  updateObjective(
    scope: ReportingScope,
    id: string,
    input: UpdateObjectiveRequest,
    ctx: RequestContext,
  ): Promise<ObjectiveProgressDto>;
  deactivateObjective(
    scope: ReportingScope,
    id: string,
    input: ToggleObjectiveRequest,
    ctx: RequestContext,
  ): Promise<ObjectiveProgressDto>;
  reactivateObjective(
    scope: ReportingScope,
    id: string,
    input: ToggleObjectiveRequest,
    ctx: RequestContext,
  ): Promise<ObjectiveProgressDto>;
  listObjectiveHistory(id: string): Promise<ObjectiveHistoryResponse>;

  listSavedViews(actor: AuthenticatedActor): Promise<SavedReportViewsListResponse>;
  createSavedView(
    actor: AuthenticatedActor,
    input: CreateSavedReportViewRequest,
    ctx: RequestContext,
  ): Promise<SavedReportViewDto>;
  updateSavedView(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateSavedReportViewRequest,
    ctx: RequestContext,
  ): Promise<SavedReportViewDto>;
  deleteSavedView(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<{ deleted: true; id: string }>;

  exportReport(
    scope: ReportingScope,
    input: ExportReportRequest,
    idempotencyKey: string | null,
    ctx: RequestContext,
  ): Promise<IdempotentResult<TempReportDto>>;
  listTempReports(
    actor: AuthenticatedActor,
    query: ListTempReportsQuery,
    canReadAll: boolean,
  ): Promise<TempReportsListResponse>;
  findTempReportMeta(id: string): Promise<TempReportRecord | null>;
  downloadTempReport(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<DownloadedTempReport>;
  cleanupTempReports(
    actor: AuthenticatedActor,
    input: CleanupTempReportsRequest,
    ctx: RequestContext,
  ): Promise<CleanupTempReportsResponse>;

  searchGlobal(scope: ReportingScope, query: GlobalSearchQuery): Promise<GlobalSearchResponse>;
}

export interface ReportingFacadeDeps {
  readonly reportingRepo: IReportingRepository;
  readonly storage: ITempReportStoragePort;
  readonly generatorRegistry: ReportGeneratorRegistry;
  readonly cleanupService: ITempReportCleanupService;
  readonly idempotency: IIdempotencyRepository;
  readonly eventBus: IDomainEventBus;
  readonly clock?: Clock;
  readonly idGenerator?: () => string;
}

function parseFiltersSafe(rawJson: string): ReportFilters {
  try {
    const parsed = ReportFiltersSchema.safeParse(JSON.parse(rawJson));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

function toSavedViewDto(record: SavedReportViewRecord): SavedReportViewDto {
  return {
    id: record.id,
    usuarioId: record.usuarioId,
    nombre: record.nombre,
    descripcion: record.descripcion,
    tipoInforme: record.tipoInforme,
    filtros: parseFiltersSafe(record.filtrosJson),
    formatoExportacion: record.formatoExportacion,
    version: record.version,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function toTempReportDto(
  record: TempReportRecord,
  userRef: { id: string; nombre: string; email: string },
): TempReportDto {
  return {
    id: record.id,
    tipoInforme: record.tipoInforme,
    formato: record.formato,
    nombreArchivo: record.nombreArchivo,
    mimeType: record.mimeType,
    tamanoBytes: record.tamanoBytes,
    sha256: record.sha256,
    filtros: parseFiltersSafe(record.filtrosJson),
    alcancePermiso: record.alcancePermiso,
    numRegistros: record.numRegistros,
    estado: record.estado,
    retencionHoras: record.retencionHoras,
    expiresAt: record.expiresAt,
    deletedAt: record.deletedAt,
    vistaGuardadaId: record.vistaGuardadaId,
    solicitadoPor: userRef,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    downloadPath: `/api/v1/reports/exports/${record.id}/download`,
  };
}

/**
 * Patrón **Facade** (`ReportingFacade`) para el Módulo 6 — Parte Reporting (`SLICE-11`).
 * Coordina el Dashboard Financiero, Drill-Down, Objetivos con historial inmutable,
 * Vistas Guardadas, exportación CSV/PDF vía `ReportGenerationTemplate` + `ReportExporterFactory`,
 * descargas privadas, limpieza automática y Búsqueda Global.
 * Siempre invocado detrás de `AuthorizationServiceProxy` (`NFR-45`).
 */
export class ReportingFacade implements IReportingFacade {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: ReportingFacadeDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  /* ----------------------------------------------------------------------------------------------
   * 1. Dashboard Financiero y Drill-Down (FR-13, FR-25, FR-30, FR-67, FR-88, NFR-22, A-15)
   * -------------------------------------------------------------------------------------------- */

  async getDashboard(scope: ReportingScope, query: DashboardQuery): Promise<DashboardResponse> {
    const monedaBase = await this.deps.reportingRepo.getBaseCurrency();
    const fechaReferencia = query.fechaReferencia
      ? parseBusinessDate(query.fechaReferencia)
      : toBusinessDate(nowUtcIso(this.clock));
    const window = resolveDateWindow({
      granularity: query.granularity,
      fechaReferencia,
      desde: query.desde ? parseBusinessDate(query.desde) : undefined,
      hasta: query.hasta ? parseBusinessDate(query.hasta) : undefined,
    });

    const [raw, overlappingObjectives] = await Promise.all([
      this.deps.reportingRepo.loadDashboardRawData(scope, {
        desde: window.desde,
        hasta: window.hasta,
        fechaReferencia: window.fechaReferencia,
        monedaBase,
        clienteId: query.clienteId,
        divisa: query.divisa,
      }),
      this.deps.reportingRepo.listOverlappingActiveObjectives(window.desde, window.hasta),
    ]);

    const computed = computeDashboardMetrics({ window, monedaBase, ...raw });
    const objetivos = await Promise.all(
      overlappingObjectives.map((obj) =>
        this.hydrateObjectiveProgress(scope, obj, window.fechaReferencia, monedaBase, query.clienteId, query.divisa),
      ),
    );

    return {
      alcance: scope.alcance,
      monedaBase,
      granularity: window.granularity,
      fechaReferencia: window.fechaReferencia,
      desde: window.desde,
      hasta: window.hasta,
      etiquetaPeriodo: window.etiquetaPeriodo,
      filtros: {
        clienteId: query.clienteId ?? null,
        divisa: query.divisa ?? null,
      },
      kpis: computed.kpis,
      series: computed.series,
      desgloseEstados: computed.desgloseEstados,
      desgloseCategorias: computed.desgloseCategorias,
      desgloseDivisas: computed.desgloseDivisas,
      objetivos,
    };
  }

  async getDashboardDrilldown(
    scope: ReportingScope,
    query: DashboardDrilldownQuery,
  ): Promise<DashboardDrilldownResponse> {
    const monedaBase = await this.deps.reportingRepo.getBaseCurrency();
    const fechaReferencia = query.fechaReferencia
      ? parseBusinessDate(query.fechaReferencia)
      : toBusinessDate(nowUtcIso(this.clock));
    const window = resolveDateWindow({
      granularity: query.granularity,
      fechaReferencia,
      desde: query.desde ? parseBusinessDate(query.desde) : undefined,
      hasta: query.hasta ? parseBusinessDate(query.hasta) : undefined,
    });

    const filter = {
      desde: window.desde,
      hasta: window.hasta,
      fechaReferencia: window.fechaReferencia,
      monedaBase,
      clienteId: query.clienteId,
      divisa: query.divisa,
    };

    const allItems: DrilldownItemDto[] = [];
    let totalBase = ZERO_CENTS;

    switch (query.metric) {
      case 'FACTURADO': {
        const invoices = await this.deps.reportingRepo.loadDrilldownInvoices(scope, filter);
        for (const inv of invoices) {
          const base = resolveInvoiceTotalBaseCents({
            divisa: inv.divisa,
            monedaBase,
            importeTotalCents: inv.importeTotalCents,
            importeTotalMonedaBaseCents: inv.importeTotalMonedaBaseCents,
            tasaCambioMicrosSnapshot: inv.tasaCambioMicrosSnapshot,
          });
          totalBase = addCents(totalBase, base);
          allItems.push({
            id: inv.id,
            entidadTipo: 'FACTURA',
            referencia: inv.numeroFactura ?? inv.id.slice(0, 8),
            clienteId: inv.clienteId,
            clienteNombre: inv.clienteNombre,
            fecha: inv.fechaEmision,
            estado: inv.estado,
            divisaOriginal: inv.divisa,
            importeOriginalCents: inv.importeTotalCents,
            importeMonedaBaseCents: base,
            tasaCambioMicros: inv.tasaCambioMicrosSnapshot,
            detalle: inv.categoria,
            route: `/facturacion/${inv.id}`,
          });
        }
        break;
      }

      case 'RECTIFICADO': {
        const creditNotes = await this.deps.reportingRepo.loadDrilldownCreditNotes(scope, filter);
        for (const cn of creditNotes) {
          const base = resolveCreditNoteBaseCents({
            divisa: cn.divisa,
            monedaBase,
            importeRectificacionCents: cn.importeRectificacionCents,
            importeMonedaBaseCents: cn.importeMonedaBaseCents,
            tasaCambioMicrosSnapshot: cn.tasaCambioMicrosSnapshot,
          });
          totalBase = addCents(totalBase, base);
          allItems.push({
            id: cn.id,
            entidadTipo: 'RECTIFICATIVA',
            referencia: cn.numeroRectificativa ?? cn.id.slice(0, 8),
            clienteId: cn.clienteId,
            clienteNombre: cn.clienteNombre,
            fecha: cn.fechaEmision,
            estado: 'EMITIDA',
            divisaOriginal: cn.divisa,
            importeOriginalCents: cn.importeRectificacionCents,
            importeMonedaBaseCents: base,
            tasaCambioMicros: cn.tasaCambioMicrosSnapshot,
            detalle: 'Factura rectificativa emitida',
            route: `/facturacion/${cn.facturaOriginalId}`,
          });
        }
        break;
      }

      case 'COBRADO': {
        const collections = await this.deps.reportingRepo.loadDrilldownCollections(scope, filter);
        for (const col of collections) {
          const base = resolveCollectionBaseCents({
            divisa: col.divisa,
            monedaBase,
            importeImputadoCents: col.importeImputadoCents,
            tasaCambioMicros: col.tasaCambioMicros,
          });
          totalBase = addCents(totalBase, base);
          allItems.push({
            id: col.id,
            entidadTipo: 'CONCILIACION',
            referencia: col.referenciaTransaccion,
            clienteId: col.clienteId,
            clienteNombre: col.clienteNombre,
            fecha: col.fechaCobro,
            estado: 'ACTIVA',
            divisaOriginal: col.divisa,
            importeOriginalCents: col.importeImputadoCents,
            importeMonedaBaseCents: base,
            tasaCambioMicros: col.tasaCambioMicros,
            detalle: col.numeroFactura ? `Factura ${col.numeroFactura}` : null,
            route: `/cobros/${col.eventoCobroId}`,
          });
        }
        break;
      }

      case 'PENDIENTE':
      case 'VENCIDO': {
        const invoices = await this.deps.reportingRepo.loadDrilldownInvoices(scope, filter);
        for (const inv of invoices) {
          if (inv.estado !== 'EMITIDA' && inv.estado !== 'VENCIDA') continue;
          const pendingBase = resolveInvoicePendingBaseCents({
            divisa: inv.divisa,
            monedaBase,
            saldoPendienteCents: inv.saldoPendienteCents,
            tasaCambioMicrosSnapshot: inv.tasaCambioMicrosSnapshot,
          });
          if (pendingBase <= 0) continue;
          if (
            query.metric === 'VENCIDO' &&
            !isOpenInvoiceOverdue(inv.estado, inv.fechaVencimiento, window.fechaReferencia)
          ) {
            continue;
          }
          totalBase = addCents(totalBase, pendingBase);
          allItems.push({
            id: inv.id,
            entidadTipo: 'FACTURA',
            referencia: inv.numeroFactura ?? inv.id.slice(0, 8),
            clienteId: inv.clienteId,
            clienteNombre: inv.clienteNombre,
            fecha: inv.fechaVencimiento,
            estado: inv.estado,
            divisaOriginal: inv.divisa,
            importeOriginalCents: inv.saldoPendienteCents,
            importeMonedaBaseCents: pendingBase,
            tasaCambioMicros: inv.tasaCambioMicrosSnapshot,
            detalle: `Emitida ${inv.fechaEmision} · Vence ${inv.fechaVencimiento}`,
            route: `/facturacion/${inv.id}`,
          });
        }
        break;
      }

      case 'PENDIENTE_ACUMULADO': {
        const pendingAll = await this.deps.reportingRepo.loadDrilldownPendingAll(scope, filter);
        for (const inv of pendingAll) {
          const pendingBase = resolveInvoicePendingBaseCents({
            divisa: inv.divisa,
            monedaBase,
            saldoPendienteCents: inv.saldoPendienteCents,
            tasaCambioMicrosSnapshot: inv.tasaCambioMicrosSnapshot,
          });
          if (pendingBase <= 0) continue;
          totalBase = addCents(totalBase, pendingBase);
          allItems.push({
            id: inv.id,
            entidadTipo: 'FACTURA',
            referencia: inv.numeroFactura ?? inv.id.slice(0, 8),
            clienteId: inv.clienteId,
            clienteNombre: inv.clienteNombre,
            fecha: inv.fechaVencimiento,
            estado: inv.estado,
            divisaOriginal: inv.divisa,
            importeOriginalCents: inv.saldoPendienteCents,
            importeMonedaBaseCents: pendingBase,
            tasaCambioMicros: inv.tasaCambioMicrosSnapshot,
            detalle: inv.fechaEmision ? `Emitida ${inv.fechaEmision}` : 'Saldo vivo acumulado',
            route: `/facturacion/${inv.id}`,
          });
        }
        break;
      }

      case 'INCOBRABLE': {
        const badDebts = await this.deps.reportingRepo.loadDrilldownBadDebt(scope, filter);
        for (const bd of badDebts) {
          const base = cents(bd.importeMonedaBaseCents);
          totalBase = addCents(totalBase, base);
          allItems.push({
            id: bd.id,
            entidadTipo: 'EXPEDIENTE_INCOBRABLE',
            referencia: bd.numeroFactura ?? bd.facturaId.slice(0, 8),
            clienteId: bd.clienteId,
            clienteNombre: bd.clienteNombre,
            fecha: bd.fechaDeclaracion,
            estado: 'APROBADO',
            divisaOriginal: bd.divisa,
            importeOriginalCents: bd.importeIncobrableCents,
            importeMonedaBaseCents: base,
            tasaCambioMicros: null,
            detalle: 'Declarado incobrable (excluido de cobros, RB-22)',
            route: `/facturacion/${bd.facturaId}`,
          });
        }
        break;
      }

      case 'MRR_ACTIVO': {
        const subs = await this.deps.reportingRepo.loadDrilldownSubscriptions(scope, filter);
        for (const sub of subs) {
          const evaluated = evaluateSubscriptionMrr(sub, window.fechaReferencia, monedaBase);
          if (!evaluated.eligible) continue;
          const monthlyBase = evaluated.monthlyBaseCents ?? ZERO_CENTS;
          if (!evaluated.missingExchangeRate && evaluated.monthlyBaseCents !== null) {
            totalBase = addCents(totalBase, evaluated.monthlyBaseCents);
          }
          allItems.push({
            id: sub.id,
            entidadTipo: 'SUSCRIPCION',
            referencia: sub.planNombre,
            clienteId: sub.clienteId,
            clienteNombre: sub.clienteNombre,
            fecha: sub.fechaInicio,
            estado: sub.estado,
            divisaOriginal: sub.divisa,
            importeOriginalCents: evaluated.monthlyOriginalCents,
            importeMonedaBaseCents: monthlyBase,
            tasaCambioMicros: sub.tasaCambioMicrosVigente,
            detalle: evaluated.missingExchangeRate
              ? `${sub.periodicidadBase} · Sin tasa de cambio hacia ${monedaBase}`
              : `${sub.periodicidadBase} · Agregación lineal determinista (A-15)`,
            route: `/suscripciones/${sub.id}`,
          });
        }
        break;
      }
    }

    const pageItems = allItems.slice(query.offset, query.offset + query.limit);

    return {
      alcance: scope.alcance,
      monedaBase,
      metric: query.metric,
      desde: window.desde,
      hasta: window.hasta,
      fechaReferencia: window.fechaReferencia,
      totalMonedaBaseCents: totalBase,
      totalItems: allItems.length,
      limit: query.limit,
      offset: query.offset,
      items: pageItems,
    };
  }

  /* ----------------------------------------------------------------------------------------------
   * 2. Objetivos Financieros e Historial Inmutable (FR-24, FR-25, NFR-18, A-03)
   * -------------------------------------------------------------------------------------------- */

  private async hydrateObjectiveProgress(
    scope: ReportingScope,
    obj: ObjectiveRecord,
    fechaReferencia: ReturnType<typeof parseBusinessDate>,
    monedaBase: string,
    clienteId?: string,
    divisa?: string,
  ): Promise<ObjectiveProgressDto> {
    const actualCents = await this.deps.reportingRepo.computeObjectiveActualCents(
      scope,
      obj.tipo,
      obj.fechaInicio,
      obj.fechaFin,
      monedaBase,
      clienteId,
      divisa,
    );
    const progress = calculateObjectiveProgress({
      importeObjetivoCents: obj.importeObjetivoCents,
      importeActualCents: actualCents,
      fechaFin: obj.fechaFin,
      fechaReferencia,
    });
    return {
      id: obj.id,
      nombre: obj.nombre,
      tipo: obj.tipo,
      periodicidad: obj.periodicidad,
      periodo: obj.periodo,
      divisaBase: obj.divisaBase,
      fechaInicio: obj.fechaInicio,
      fechaFin: obj.fechaFin,
      notas: obj.notas,
      activo: obj.activo,
      importeObjetivoCents: obj.importeObjetivoCents,
      importeActualCents: progress.importeActualCents,
      restanteCents: progress.restanteCents,
      progresoBps: progress.progresoBps,
      estadoProgreso: progress.estadoProgreso,
      version: obj.version,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
    };
  }

  async listObjectives(scope: ReportingScope, query: ListObjectivesQuery): Promise<ObjectivesListResponse> {
    const monedaBase = await this.deps.reportingRepo.getBaseCurrency();
    const fechaReferencia = query.fechaReferencia
      ? parseBusinessDate(query.fechaReferencia)
      : toBusinessDate(nowUtcIso(this.clock));
    const records = await this.deps.reportingRepo.listObjectives(query);
    const items = await Promise.all(
      records.map((rec) => this.hydrateObjectiveProgress(scope, rec, fechaReferencia, monedaBase)),
    );
    return {
      alcance: scope.alcance,
      monedaBase,
      fechaReferencia,
      items,
    };
  }

  async createObjective(
    scope: ReportingScope,
    input: CreateObjectiveRequest,
    idempotencyKey: string | null,
    ctx: RequestContext,
  ): Promise<IdempotentResult<ObjectiveProgressDto>> {
    const replay = await this.checkIdempotency<ObjectiveProgressDto>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.OBJECTIVE_CREATE,
      scope.actor.id,
      'create-objective',
      input,
    );
    if (replay !== null) return replay;

    const monedaBase = await this.deps.reportingRepo.getBaseCurrency();
    const { fechaInicio, fechaFin } = resolveObjectivePeriodBounds(input.periodicidad, input.periodo);
    const now = nowUtcIso(this.clock);
    const id = this.newId();

    const record: ObjectiveRecord = {
      id,
      nombre: input.nombre,
      tipo: input.tipo,
      periodicidad: input.periodicidad,
      periodo: input.periodo,
      importeObjetivoCents: input.importeObjetivoCents,
      divisaBase: monedaBase,
      fechaInicio,
      fechaFin,
      notas: input.notas ?? null,
      activo: true,
      creadoPorUsuarioId: scope.actor.id,
      actualizadoPorUsuarioId: scope.actor.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    const historyEntry: ObjectiveHistoryRecord = {
      id: this.newId(),
      objetivoId: id,
      tipoCambio: 'CREACION',
      nombreAnterior: null,
      nombreNuevo: record.nombre,
      importeAnteriorCents: null,
      importeNuevoCents: record.importeObjetivoCents,
      fechaInicioAnterior: null,
      fechaInicioNueva: record.fechaInicio,
      fechaFinAnterior: null,
      fechaFinNueva: record.fechaFin,
      activoAnterior: null,
      activoNuevo: true,
      motivo: input.motivo,
      cambiadoPorUsuarioId: scope.actor.id,
      fechaCambio: now,
    };

    try {
      await this.deps.reportingRepo.createObjectiveWithHistory(record, historyEntry);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          `Ya existe un objetivo activo de ${input.tipo} (${input.periodicidad}) para el periodo ${input.periodo}.`,
          { details: { rule: 'DUPLICATE_ACTIVE_OBJECTIVE', tipo: input.tipo, periodicidad: input.periodicidad, periodo: input.periodo } },
        );
      }
      throw error;
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.OBJECTIVE_CREATED,
      occurredAt: now,
      actor: actorToEventActor(scope.actor),
      entity: { tipo: AUDIT_ENTITIES.OBJETIVO_FINANCIERO, id },
      after: {
        nombre: record.nombre,
        tipo: record.tipo,
        periodicidad: record.periodicidad,
        periodo: record.periodo,
        importeObjetivoCents: record.importeObjetivoCents,
        divisaBase: record.divisaBase,
        fechaInicio: record.fechaInicio,
        fechaFin: record.fechaFin,
      },
      motivo: input.motivo,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    const dto = await this.hydrateObjectiveProgress(scope, record, toBusinessDate(now), monedaBase);
    await this.saveIdempotency(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.OBJECTIVE_CREATE,
      scope.actor.id,
      'create-objective',
      input,
      201,
      dto,
      id,
      now,
    );
    return { statusCode: 201, body: dto, replayed: false };
  }

  async updateObjective(
    scope: ReportingScope,
    id: string,
    input: UpdateObjectiveRequest,
    ctx: RequestContext,
  ): Promise<ObjectiveProgressDto> {
    const existing = await this.deps.reportingRepo.findObjectiveById(id);
    if (existing === null) {
      throw new NotFoundError('El objetivo financiero solicitado no existe.');
    }
    if (existing.version !== input.version) {
      throw new ConflictError('El objetivo financiero ha sido modificado por otro usuario. Recargue los datos antes de guardar.');
    }

    const now = nowUtcIso(this.clock);
    const nextNombre = input.nombre ?? existing.nombre;
    const nextImporte = input.importeObjetivoCents ?? existing.importeObjetivoCents;
    const nextNotas = input.notas !== undefined ? input.notas : existing.notas;

    const historyEntry: ObjectiveHistoryRecord = {
      id: this.newId(),
      objetivoId: existing.id,
      tipoCambio: 'ACTUALIZACION',
      nombreAnterior: existing.nombre,
      nombreNuevo: nextNombre,
      importeAnteriorCents: existing.importeObjetivoCents,
      importeNuevoCents: nextImporte,
      fechaInicioAnterior: existing.fechaInicio,
      fechaInicioNueva: existing.fechaInicio,
      fechaFinAnterior: existing.fechaFin,
      fechaFinNueva: existing.fechaFin,
      activoAnterior: existing.activo,
      activoNuevo: existing.activo,
      motivo: input.motivo,
      cambiadoPorUsuarioId: scope.actor.id,
      fechaCambio: now,
    };

    const updated = await this.deps.reportingRepo.updateObjectiveWithHistory(
      id,
      input.version,
      {
        nombre: nextNombre,
        importeObjetivoCents: nextImporte,
        notas: nextNotas,
        activo: existing.activo,
        actualizadoPorUsuarioId: scope.actor.id,
        updatedAt: now,
      },
      historyEntry,
    );
    if (updated === null) {
      throw new ConflictError('El objetivo financiero ha sido modificado por otro usuario.');
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.OBJECTIVE_UPDATED,
      occurredAt: now,
      actor: actorToEventActor(scope.actor),
      entity: { tipo: AUDIT_ENTITIES.OBJETIVO_FINANCIERO, id },
      before: {
        nombre: existing.nombre,
        importeObjetivoCents: existing.importeObjetivoCents,
        notas: existing.notas,
      },
      after: {
        nombre: updated.nombre,
        importeObjetivoCents: updated.importeObjetivoCents,
        notas: updated.notas,
      },
      motivo: input.motivo,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return this.hydrateObjectiveProgress(scope, updated, toBusinessDate(now), updated.divisaBase);
  }

  async deactivateObjective(
    scope: ReportingScope,
    id: string,
    input: ToggleObjectiveRequest,
    ctx: RequestContext,
  ): Promise<ObjectiveProgressDto> {
    const existing = await this.deps.reportingRepo.findObjectiveById(id);
    if (existing === null) {
      throw new NotFoundError('El objetivo financiero solicitado no existe.');
    }
    if (!existing.activo) {
      throw new UnprocessableEntityError('El objetivo financiero ya se encuentra desactivado.');
    }
    if (existing.version !== input.version) {
      throw new ConflictError('El objetivo financiero ha sido modificado por otro usuario.');
    }

    const now = nowUtcIso(this.clock);
    const historyEntry: ObjectiveHistoryRecord = {
      id: this.newId(),
      objetivoId: existing.id,
      tipoCambio: 'DESACTIVACION',
      nombreAnterior: existing.nombre,
      nombreNuevo: existing.nombre,
      importeAnteriorCents: existing.importeObjetivoCents,
      importeNuevoCents: existing.importeObjetivoCents,
      fechaInicioAnterior: existing.fechaInicio,
      fechaInicioNueva: existing.fechaInicio,
      fechaFinAnterior: existing.fechaFin,
      fechaFinNueva: existing.fechaFin,
      activoAnterior: true,
      activoNuevo: false,
      motivo: input.motivo,
      cambiadoPorUsuarioId: scope.actor.id,
      fechaCambio: now,
    };

    const updated = await this.deps.reportingRepo.updateObjectiveWithHistory(
      id,
      input.version,
      {
        nombre: existing.nombre,
        importeObjetivoCents: existing.importeObjetivoCents,
        notas: existing.notas,
        activo: false,
        actualizadoPorUsuarioId: scope.actor.id,
        updatedAt: now,
      },
      historyEntry,
    );
    if (updated === null) {
      throw new ConflictError('El objetivo financiero ha sido modificado por otro usuario.');
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.OBJECTIVE_DEACTIVATED,
      occurredAt: now,
      actor: actorToEventActor(scope.actor),
      entity: { tipo: AUDIT_ENTITIES.OBJETIVO_FINANCIERO, id },
      before: { activo: true },
      after: { activo: false },
      motivo: input.motivo,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return this.hydrateObjectiveProgress(scope, updated, toBusinessDate(now), updated.divisaBase);
  }

  async reactivateObjective(
    scope: ReportingScope,
    id: string,
    input: ToggleObjectiveRequest,
    ctx: RequestContext,
  ): Promise<ObjectiveProgressDto> {
    const existing = await this.deps.reportingRepo.findObjectiveById(id);
    if (existing === null) {
      throw new NotFoundError('El objetivo financiero solicitado no existe.');
    }
    if (existing.activo) {
      throw new UnprocessableEntityError('El objetivo financiero ya se encuentra activo.');
    }
    if (existing.version !== input.version) {
      throw new ConflictError('El objetivo financiero ha sido modificado por otro usuario.');
    }

    const now = nowUtcIso(this.clock);
    const historyEntry: ObjectiveHistoryRecord = {
      id: this.newId(),
      objetivoId: existing.id,
      tipoCambio: 'REACTIVACION',
      nombreAnterior: existing.nombre,
      nombreNuevo: existing.nombre,
      importeAnteriorCents: existing.importeObjetivoCents,
      importeNuevoCents: existing.importeObjetivoCents,
      fechaInicioAnterior: existing.fechaInicio,
      fechaInicioNueva: existing.fechaInicio,
      fechaFinAnterior: existing.fechaFin,
      fechaFinNueva: existing.fechaFin,
      activoAnterior: false,
      activoNuevo: true,
      motivo: input.motivo,
      cambiadoPorUsuarioId: scope.actor.id,
      fechaCambio: now,
    };

    let updated: ObjectiveRecord | null;
    try {
      updated = await this.deps.reportingRepo.updateObjectiveWithHistory(
        id,
        input.version,
        {
          nombre: existing.nombre,
          importeObjetivoCents: existing.importeObjetivoCents,
          notas: existing.notas,
          activo: true,
          actualizadoPorUsuarioId: scope.actor.id,
          updatedAt: now,
        },
        historyEntry,
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          `Ya existe otro objetivo activo de ${existing.tipo} (${existing.periodicidad}) para el periodo ${existing.periodo}.`,
        );
      }
      throw error;
    }

    if (updated === null) {
      throw new ConflictError('El objetivo financiero ha sido modificado por otro usuario.');
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.OBJECTIVE_REACTIVATED,
      occurredAt: now,
      actor: actorToEventActor(scope.actor),
      entity: { tipo: AUDIT_ENTITIES.OBJETIVO_FINANCIERO, id },
      before: { activo: false },
      after: { activo: true },
      motivo: input.motivo,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return this.hydrateObjectiveProgress(scope, updated, toBusinessDate(now), updated.divisaBase);
  }

  async listObjectiveHistory(id: string): Promise<ObjectiveHistoryResponse> {
    const objective = await this.deps.reportingRepo.findObjectiveById(id);
    if (objective === null) {
      throw new NotFoundError('El objetivo financiero solicitado no existe.');
    }
    const entries = await this.deps.reportingRepo.listObjectiveHistory(id);
    const userRefs = await this.deps.reportingRepo.findUserRefs(entries.map((e) => e.cambiadoPorUsuarioId));

    return {
      objetivoId: objective.id,
      nombre: objective.nombre,
      divisaBase: objective.divisaBase,
      items: entries.map((e) => ({
        id: e.id,
        objetivoId: e.objetivoId,
        tipoCambio: e.tipoCambio,
        nombreAnterior: e.nombreAnterior,
        nombreNuevo: e.nombreNuevo,
        importeAnteriorCents: e.importeAnteriorCents,
        importeNuevoCents: e.importeNuevoCents,
        fechaInicioAnterior: e.fechaInicioAnterior,
        fechaInicioNueva: e.fechaInicioNueva,
        fechaFinAnterior: e.fechaFinAnterior,
        fechaFinNueva: e.fechaFinNueva,
        activoAnterior: e.activoAnterior,
        activoNuevo: e.activoNuevo,
        motivo: e.motivo,
        cambiadoPor: userRefs.get(e.cambiadoPorUsuarioId) ?? {
          id: e.cambiadoPorUsuarioId,
          nombre: 'Usuario desconocido',
          email: '',
        },
        fechaCambio: e.fechaCambio,
      })),
    };
  }

  /* ----------------------------------------------------------------------------------------------
   * 3. Vistas Guardadas de Informes (FR-69)
   * -------------------------------------------------------------------------------------------- */

  async listSavedViews(actor: AuthenticatedActor): Promise<SavedReportViewsListResponse> {
    const rows = await this.deps.reportingRepo.listSavedViewsByUser(actor.id);
    return { items: rows.map(toSavedViewDto) };
  }

  async createSavedView(
    actor: AuthenticatedActor,
    input: CreateSavedReportViewRequest,
    ctx: RequestContext,
  ): Promise<SavedReportViewDto> {
    const now = nowUtcIso(this.clock);
    const id = this.newId();
    const record: SavedReportViewRecord = {
      id,
      usuarioId: actor.id,
      nombre: input.nombre,
      nombreNormalizado: normalizeSavedViewName(input.nombre),
      descripcion: input.descripcion ?? null,
      tipoInforme: input.tipoInforme,
      filtrosJson: JSON.stringify(input.filtros),
      formatoExportacion: input.formatoExportacion,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await this.deps.reportingRepo.createSavedView(record);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(`Ya tiene una vista guardada con el nombre "${input.nombre}".`);
      }
      throw error;
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.REPORT_VIEW_CREATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.VISTA_GUARDADA_INFORME, id },
      after: {
        nombre: record.nombre,
        tipoInforme: record.tipoInforme,
        formatoExportacion: record.formatoExportacion,
        filtros: input.filtros,
      },
      motivo: `Creación de vista guardada "${record.nombre}"`,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return toSavedViewDto(record);
  }

  async updateSavedView(
    actor: AuthenticatedActor,
    id: string,
    input: UpdateSavedReportViewRequest,
    ctx: RequestContext,
  ): Promise<SavedReportViewDto> {
    const existing = await this.deps.reportingRepo.findSavedViewById(id);
    if (existing === null || existing.usuarioId !== actor.id) {
      throw new NotFoundError('La vista guardada solicitada no existe.');
    }
    if (existing.version !== input.version) {
      throw new ConflictError('La vista guardada ha sido modificada. Recargue antes de guardar los cambios.');
    }

    const now = nowUtcIso(this.clock);
    let updated: SavedReportViewRecord | null;
    try {
      updated = await this.deps.reportingRepo.updateSavedView(id, actor.id, input.version, {
        nombre: input.nombre,
        nombreNormalizado: normalizeSavedViewName(input.nombre),
        descripcion: input.descripcion ?? null,
        tipoInforme: input.tipoInforme,
        filtrosJson: JSON.stringify(input.filtros),
        formatoExportacion: input.formatoExportacion,
        updatedAt: now,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(`Ya tiene otra vista guardada con el nombre "${input.nombre}".`);
      }
      throw error;
    }

    if (updated === null) {
      throw new ConflictError('La vista guardada ha sido modificada por otra petición.');
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.REPORT_VIEW_UPDATED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.VISTA_GUARDADA_INFORME, id },
      before: {
        nombre: existing.nombre,
        tipoInforme: existing.tipoInforme,
        formatoExportacion: existing.formatoExportacion,
      },
      after: {
        nombre: updated.nombre,
        tipoInforme: updated.tipoInforme,
        formatoExportacion: updated.formatoExportacion,
        filtros: input.filtros,
      },
      motivo: `Actualización de vista guardada "${updated.nombre}"`,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return toSavedViewDto(updated);
  }

  async deleteSavedView(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<{ deleted: true; id: string }> {
    const existing = await this.deps.reportingRepo.findSavedViewById(id);
    if (existing === null || existing.usuarioId !== actor.id) {
      throw new NotFoundError('La vista guardada solicitada no existe.');
    }

    const deleted = await this.deps.reportingRepo.deleteSavedView(id, actor.id);
    if (!deleted) {
      throw new NotFoundError('La vista guardada solicitada ya no existe.');
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.REPORT_VIEW_DELETED,
      occurredAt: nowUtcIso(this.clock),
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.VISTA_GUARDADA_INFORME, id },
      before: { nombre: existing.nombre, tipoInforme: existing.tipoInforme },
      motivo: `Eliminación de vista guardada "${existing.nombre}"`,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return { deleted: true, id };
  }

  /* ----------------------------------------------------------------------------------------------
   * 4. Exportación de Informes (Template Method + Factory Method), Descarga Privada y Limpieza
   * -------------------------------------------------------------------------------------------- */

  async exportReport(
    scope: ReportingScope,
    input: ExportReportRequest,
    idempotencyKey: string | null,
    ctx: RequestContext,
  ): Promise<IdempotentResult<TempReportDto>> {
    const replay = await this.checkIdempotency<TempReportDto>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.REPORT_EXPORT,
      scope.actor.id,
      `${input.tipoInforme}:${input.formato}`,
      input,
    );
    if (replay !== null) return replay;

    if (input.vistaGuardadaId !== undefined) {
      const view = await this.deps.reportingRepo.findSavedViewById(input.vistaGuardadaId);
      if (view === null || view.usuarioId !== scope.actor.id) {
        throw new NotFoundError('La vista guardada referenciada no existe o no pertenece al usuario.');
      }
    }

    const monedaBase = await this.deps.reportingRepo.getBaseCurrency();
    const generatedAtUtc = nowUtcIso(this.clock);
    const reportId = this.newId();

    const generator = this.deps.generatorRegistry.getGenerator(input.tipoInforme);
    const { record } = await generator.execute({
      reportId,
      actor: scope.actor,
      scope,
      formato: input.formato,
      filtros: input.filtros,
      vistaGuardadaId: input.vistaGuardadaId ?? null,
      retencionHoras: input.retencionHoras,
      monedaBase,
      generatedAtUtc,
      ctx,
    });

    const dto = toTempReportDto(record, {
      id: scope.actor.id,
      nombre: scope.actor.nombre,
      email: scope.actor.email,
    });

    await this.saveIdempotency(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.REPORT_EXPORT,
      scope.actor.id,
      `${input.tipoInforme}:${input.formato}`,
      input,
      201,
      dto,
      record.id,
      generatedAtUtc,
    );

    return { statusCode: 201, body: dto, replayed: false };
  }

  async listTempReports(
    actor: AuthenticatedActor,
    query: ListTempReportsQuery,
    canReadAll: boolean,
  ): Promise<TempReportsListResponse> {
    const page = await this.deps.reportingRepo.listTempReports({
      query,
      restrictToUserId: canReadAll ? undefined : actor.id,
    });
    const userRefs = await this.deps.reportingRepo.findUserRefs(page.items.map((r) => r.solicitadoPorUsuarioId));
    return {
      totalItems: page.totalItems,
      limit: query.limit,
      offset: query.offset,
      items: page.items.map((r) =>
        toTempReportDto(
          r,
          userRefs.get(r.solicitadoPorUsuarioId) ?? {
            id: r.solicitadoPorUsuarioId,
            nombre: 'Usuario desconocido',
            email: '',
          },
        ),
      ),
    };
  }

  async findTempReportMeta(id: string): Promise<TempReportRecord | null> {
    return this.deps.reportingRepo.findTempReportById(id);
  }

  async downloadTempReport(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<DownloadedTempReport> {
    const record = await this.deps.reportingRepo.findTempReportById(id);
    if (record === null || record.estado !== 'DISPONIBLE') {
      throw new NotFoundError('El informe temporal solicitado no existe o ya fue eliminado.');
    }

    const now = nowUtcIso(this.clock);
    if (record.expiresAt <= now) {
      throw new NotFoundError('El informe temporal ha expirado y ya no está disponible para descarga.');
    }

    const body = await this.deps.storage.getTempReport(record.r2Key);
    if (body === null) {
      throw new NotFoundError('El archivo temporal del informe no está disponible en almacenamiento.');
    }

    await this.deps.eventBus.publish({
      type: AUDIT_ACTIONS.REPORT_DOWNLOADED,
      occurredAt: now,
      actor: actorToEventActor(actor),
      entity: { tipo: AUDIT_ENTITIES.INFORME_TEMPORAL, id: record.id },
      after: {
        informeId: record.id,
        tipoInforme: record.tipoInforme,
        formato: record.formato,
        nombreArchivo: record.nombreArchivo,
        alcancePermiso: record.alcancePermiso,
      },
      motivo: `Descarga privada de informe ${record.nombreArchivo}`,
      context: { requestId: ctx.requestId, ipOrigen: ctx.ipOrigen },
    });

    return { record, body };
  }

  async cleanupTempReports(
    actor: AuthenticatedActor,
    input: CleanupTempReportsRequest,
    ctx: RequestContext,
  ): Promise<CleanupTempReportsResponse> {
    const fechaCorte = (input.fechaCorteUtc ?? nowUtcIso(this.clock)) as UtcIsoString;
    return this.deps.cleanupService.cleanupExpired(actor, fechaCorte, ctx);
  }

  /* ----------------------------------------------------------------------------------------------
   * 5. Búsqueda Global Multisectorial (FR-41, FR-69, Q-09)
   * -------------------------------------------------------------------------------------------- */

  async searchGlobal(scope: ReportingScope, query: GlobalSearchQuery): Promise<GlobalSearchResponse> {
    const groups = await this.deps.reportingRepo.searchGlobal(
      scope,
      query.q,
      query.categories,
      query.limitPerCategory,
    );
    const totalResults = groups.reduce((acc, g) => acc + g.total, 0);
    return {
      q: query.q,
      alcance: scope.alcance,
      totalResults,
      groups: [...groups],
    };
  }

  /* ----------------------------------------------------------------------------------------------
   * Helpers de idempotencia (NFR-24)
   * -------------------------------------------------------------------------------------------- */

  private async checkIdempotency<T>(
    key: string | null,
    operation: IdempotencyOperation,
    userId: string,
    resourceId: string,
    payload: unknown,
  ): Promise<IdempotentResult<T> | null> {
    if (key === null) return null;
    const now = nowUtcIso(this.clock);
    const existing = await this.deps.idempotency.find(key, operation, userId);
    if (existing === null) return null;
    if (existing.expiresAt <= now) {
      await this.deps.idempotency.deleteExpired(key, operation, userId, now);
      return null;
    }
    const requestHash = await computeRequestHash(resourceId, payload);
    if (existing.requestHash !== requestHash) {
      throw new ConflictError(IDEMPOTENCY_KEY_REUSED_MESSAGE);
    }
    return {
      statusCode: existing.statusCode as 200 | 201,
      body: JSON.parse(existing.responseBody) as T,
      replayed: true,
    };
  }

  private async saveIdempotency(
    key: string | null,
    operation: IdempotencyOperation,
    userId: string,
    resourceId: string,
    payload: unknown,
    statusCode: number,
    responseBody: unknown,
    entidadId: string,
    now: UtcIsoString,
  ): Promise<void> {
    if (key === null || !this.deps.idempotency.save) return;
    const requestHash = await computeRequestHash(resourceId, payload);
    const expiresAt = new Date(new Date(now).getTime() + IDEMPOTENCY_TTL_MS).toISOString();
    try {
      await this.deps.idempotency.save({
        clave: key,
        operacion: operation,
        usuarioId: userId,
        requestHash,
        statusCode,
        responseBody: JSON.stringify(responseBody),
        entidadId,
        createdAt: now,
        expiresAt,
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
}
