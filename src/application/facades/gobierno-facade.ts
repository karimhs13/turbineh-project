import { buildFiscalEmissionSnapshot, serializeFiscalSnapshot } from '../../domain/billing/fiscal-snapshot';
import { calculateDocumentTotals, calculateLine } from '../../domain/billing/line-calculator';
import {
  ATTACHMENT_ERRORS,
  detectBinaryMimeFromMagicBytes,
} from '../../domain/documents/attachment-policy';
import {
  assertCanClosePeriod,
  assertCanReopenPeriod,
  deriveAccountingPeriodRange,
} from '../../domain/governance/accounting-period';
import {
  buildRestoreInstructions,
  verifyBackupSnapshotStructure,
  type BackupPayloadDocument,
} from '../../domain/governance/backup-rules';
import { parseClientsCsv } from '../../domain/governance/csv-client-parser';
import { evaluateGdprImpact } from '../../domain/governance/gdpr-rules';
import { PaqueteGestoriaBuilder } from '../../domain/governance/paquete-gestoria-builder';
import type { NormalizedPaymentEvent } from '../../domain/payments/payment-event-adapter';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, type AuditAction } from '../../domain/security/audit-actions';
import { ConfiguracionEmisorCache } from '../../infrastructure/cache/configuracion-emisor-cache';
import { isUniqueViolation } from '../../infrastructure/db/repositories/scope-sql';
import { generateGestoriaSummaryPdf } from '../../infrastructure/pdf/gestoria-summary-pdf';
import { computeSha256Hex } from '../../infrastructure/pdf/pdf-helpers';
import { generateOpaqueToken, sha256Hex } from '../../infrastructure/security/crypto';
import { gzipDecompress, type IGovernanceStoragePort } from '../../infrastructure/storage/r2-governance-storage';
import { nowUtcIso, parseBusinessDate, toBusinessDate } from '../../shared/datetime';
import {
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  UnprocessableEntityError,
  ValidationError,
} from '../../shared/errors';
import { addCents, cents, convertCentsWithRateMicros, IDENTITY_RATE, rateMicros, ZERO_CENTS, type Cents } from '../../shared/money';
import { buildPaginationMeta } from '../../shared/schemas/common';
import { MAX_ATTACHMENT_SIZE_BYTES } from '../../shared/schemas/documents';
import type {
  AccountingPeriodDetailResponse,
  AccountingPeriodDto,
  AccountingPeriodsListResponse,
  ApiClientDto,
  ApiClientsListResponse,
  BackupDto,
  BackupsListResponse,
  ClientsCsvCommitRequest,
  ClientsCsvCommitResponse,
  ClientsCsvPreviewRequest,
  ClientsCsvPreviewResponse,
  CloseAccountingPeriodRequest,
  CreateAccountingPeriodRequest,
  CreateApiClientRequest,
  CreateApiClientResponse,
  CreateGdprRequest,
  EmitterConfigDto,
  EmitterConfigResponse,
  ExecuteGdprRequest,
  ExternalCancellationRequest,
  ExternalCancellationResponse,
  ExternalClientDebtResponse,
  ExternalEventRequest,
  ExternalEventResponse,
  ExternalSpecResponse,
  GdprImpactAnalysisDto,
  GdprRequestDto,
  GdprRequestsListResponse,
  GenerateGestoriaPackageRequest,
  GestoriaPackageDto,
  GestoriaPackagesListResponse,
  ImportBatchDto,
  ImportBatchesListResponse,
  ImportMigratedInvoiceRequest,
  ImportMigratedInvoiceResponse,
  ListAccountingPeriodsQuery,
  ListGdprRequestsQuery,
  ListGestoriaPackagesQuery,
  ListImportBatchesQuery,
  RejectGdprRequest,
  ReopenAccountingPeriodRequest,
  RevokeApiClientRequest,
  RunBackupRequest,
  RunBackupResponse,
  UpdateEmitterConfigRequest,
  VerifyBackupRestoreResponse,
} from '../../shared/schemas/governance';
import type { CopiaSeguridadBatch } from '../batch/copia-seguridad-batch';
import {
  computeRequestHash,
  IDEMPOTENCY_KEY_REUSED_MESSAGE,
  IDEMPOTENCY_OPERATIONS,
  IDEMPOTENCY_TTL_MS,
  type IdempotencyOperation,
} from '../billing/idempotency';
import type {
  IAccountingPeriodGuard,
  IExchangeRateRepository,
  IIdempotencyRepository,
  IInvoiceRepository,
  InvoiceRecord,
  LineRecord,
} from '../billing/ports';
import type { IClientManagementService } from '../clients/client-service';
import type { IContactManagementService } from '../clients/contact-service';
import type { AccessScopeFilter, IClientRepository, IContactRepository } from '../clients/ports';
import { versionConflict } from '../clients/shared';
import type { IDocumentStorageService } from '../documents/ports';
import type { IDomainEventBus } from '../events/domain-event';
import type {
  AccountingPeriodRecord,
  ApiClientRecord,
  BackupRecord,
  GdprRequestRecord,
  GestoriaPackageRecord,
  IGovernanceRepository,
  ImportBatchRecord,
} from '../governance/ports';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import type { IConciliacionFacade } from './conciliacion-facade';
import type { IdempotentResult } from './facturacion-facade';

/**
 * Patrón **Facade** (`GobiernoFacade`) — SLICE-12.
 * Punto de entrada unificado para gobierno administrativo, cumplimiento normativo y API externa:
 * 1. Configuración Global del Emisor + Caché `Singleton` (`ConfiguracionEmisorCache`).
 * 2. Cierre y reapertura de `PeriodoContable` (`RB-08`).
 * 3. Paquetes versionados para gestoría (`PaqueteGestoriaBuilder` + R2).
 * 4. Importación CSV de clientes (`FR-70`) e importación de facturas `MIGRADA` (`FR-71`, `RB-26`).
 * 5. RGPD — flujo completo de `SolicitudAnonimizacion` (CU-54, `RB-10`, `Q-08`).
 * 6. Copias de seguridad (`CopiaSeguridadBatch` Template Method) y verificación *dry-run* de restauración (`FR-76`).
 * 7. Gestión de claves y endpoints de API externa (`/api/v1/external/*`, `FR-55`, `FR-90`).
 */

export interface GobiernoFacadeDeps {
  governanceRepo: IGovernanceRepository;
  storage: IGovernanceStoragePort;
  backupBatch: CopiaSeguridadBatch;
  periodGuard: IAccountingPeriodGuard;
  clients: IClientRepository;
  contacts: IContactRepository;
  clientService: Pick<IClientManagementService, 'createClient'>;
  contactService: Pick<IContactManagementService, 'createContact' | 'linkContact'>;
  invoices: IInvoiceRepository;
  exchangeRates: IExchangeRateRepository;
  documentStorage: Pick<IDocumentStorageService, 'storeImmutableLegalPdf'>;
  conciliacionFacade: Pick<IConciliacionFacade, 'ingestAndProcessPayment' | 'createIncident'>;
  idempotency: IIdempotencyRepository;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

export interface IGobiernoFacade {
  // Emisor
  getEmitterConfig(): Promise<EmitterConfigResponse>;
  updateEmitterConfig(actor: AuthenticatedActor, input: UpdateEmitterConfigRequest, ctx: RequestContext): Promise<EmitterConfigResponse>;
  // Periodos
  listPeriods(query: ListAccountingPeriodsQuery): Promise<AccountingPeriodsListResponse>;
  getPeriodDetail(id: string): Promise<AccountingPeriodDetailResponse>;
  createPeriod(actor: AuthenticatedActor, input: CreateAccountingPeriodRequest, ctx: RequestContext): Promise<AccountingPeriodDto>;
  closePeriod(
    actor: AuthenticatedActor,
    id: string,
    input: CloseAccountingPeriodRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ period: AccountingPeriodDto }>>;
  reopenPeriod(actor: AuthenticatedActor, id: string, input: ReopenAccountingPeriodRequest, ctx: RequestContext): Promise<{ period: AccountingPeriodDto }>;
  // Gestoría
  listGestoriaPackages(query: ListGestoriaPackagesQuery): Promise<GestoriaPackagesListResponse>;
  generateGestoriaPackage(
    actor: AuthenticatedActor,
    input: GenerateGestoriaPackageRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ package: GestoriaPackageDto }>>;
  downloadGestoriaPackage(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<{ bytes: Uint8Array; filename: string; mimeType: string }>;
  // Importaciones
  listImportBatches(query: ListImportBatchesQuery): Promise<ImportBatchesListResponse>;
  previewClientsCsv(input: ClientsCsvPreviewRequest): Promise<ClientsCsvPreviewResponse>;
  commitClientsCsv(
    actor: AuthenticatedActor,
    input: ClientsCsvCommitRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<ClientsCsvCommitResponse>>;
  importMigratedInvoice(
    actor: AuthenticatedActor,
    input: ImportMigratedInvoiceRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<ImportMigratedInvoiceResponse>>;
  // RGPD
  listGdprRequests(query: ListGdprRequestsQuery, scope: AccessScopeFilter): Promise<GdprRequestsListResponse>;
  createGdprRequest(actor: AuthenticatedActor, input: CreateGdprRequest, ctx: RequestContext): Promise<{ request: GdprRequestDto }>;
  getGdprImpact(id: string): Promise<GdprImpactAnalysisDto>;
  executeGdprRequest(
    actor: AuthenticatedActor,
    id: string,
    input: ExecuteGdprRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ request: GdprRequestDto }>>;
  rejectGdprRequest(actor: AuthenticatedActor, id: string, input: RejectGdprRequest, ctx: RequestContext): Promise<{ request: GdprRequestDto }>;
  // Backups
  listBackups(): Promise<BackupsListResponse>;
  runManualBackup(
    actor: AuthenticatedActor,
    input: RunBackupRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<{ statusCode: 200 | 201; body: RunBackupResponse }>;
  downloadBackup(actor: AuthenticatedActor, id: string, ctx: RequestContext): Promise<{ bytes: Uint8Array; filename: string }>;
  verifyBackupRestore(actor: AuthenticatedActor, id: string, ctx: RequestContext): Promise<VerifyBackupRestoreResponse>;
  // API Externa (gestión interna + endpoints externos)
  listApiClients(): Promise<ApiClientsListResponse>;
  createApiClient(actor: AuthenticatedActor, input: CreateApiClientRequest, ctx: RequestContext): Promise<CreateApiClientResponse>;
  revokeApiClient(actor: AuthenticatedActor, id: string, input: RevokeApiClientRequest, ctx: RequestContext): Promise<{ apiClient: ApiClientDto }>;
  getExternalSpec(): ExternalSpecResponse;
  getExternalClientDebt(clientId: string): Promise<ExternalClientDebtResponse>;
  requestExternalClientCancellation(
    apiClient: ApiClientRecord,
    clientId: string,
    input: ExternalCancellationRequest,
    ctx: RequestContext,
    idempotencyKey: string,
  ): Promise<IdempotentResult<ExternalCancellationResponse>>;
  processExternalEvent(
    apiClient: ApiClientRecord,
    input: ExternalEventRequest,
    ctx: RequestContext,
    idempotencyKey: string,
  ): Promise<IdempotentResult<ExternalEventResponse>>;
}

function decodeBase64ToBytes(rawBase64: string): Uint8Array {
  const cleaned = rawBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  let binary: string;
  try {
    binary = atob(cleaned);
  } catch {
    throw new UnprocessableEntityError('El contenido PDF en Base64 no es válido.', {
      details: { rule: 'INVALID_PDF_BASE64' },
    });
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toPeriodDto(row: AccountingPeriodRecord): AccountingPeriodDto {
  return { ...row };
}

function toPackageDto(row: GestoriaPackageRecord): GestoriaPackageDto {
  return { ...row };
}

function toBatchDto(row: ImportBatchRecord): ImportBatchDto {
  return { ...row };
}

function toGdprDto(row: GdprRequestRecord): GdprRequestDto {
  return { ...row };
}

function toBackupDto(row: BackupRecord): BackupDto {
  return { ...row };
}

function toApiClientDto(row: ApiClientRecord): ApiClientDto {
  return {
    id: row.id,
    nombre: row.nombre,
    descripcion: row.descripcion,
    prefijoClave: row.prefijoClave,
    scopes: row.scopes,
    activo: row.activo,
    ultimoUsoEn: row.ultimoUsoEn,
    creadoPorUsuarioId: row.creadoPorUsuarioId,
    creadoPorNombre: row.creadoPorNombre,
    revocadoPorUsuarioId: row.revocadoPorUsuarioId,
    revocadoEn: row.revocadoEn,
    motivoRevocacion: row.motivoRevocacion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class GobiernoFacade implements IGobiernoFacade {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: GobiernoFacadeDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  private async publish(
    actor: AuthenticatedActor | null,
    type: AuditAction,
    entidad: string,
    id: string | null,
    ctx: RequestContext,
    data: { before?: unknown; after?: unknown; motivo?: string | null },
  ): Promise<void> {
    await this.deps.eventBus.publish({
      type,
      occurredAt: nowUtcIso(this.clock),
      actor: actor === null ? null : actorToEventActor(actor),
      entity: { tipo: entidad, id },
      ...(data.before === undefined ? {} : { before: data.before }),
      ...(data.after === undefined ? {} : { after: data.after }),
      motivo: data.motivo ?? null,
      context: toEventContext(ctx),
    });
  }

  private async checkIdempotency<T>(
    idempotencyKey: string | null,
    operacion: IdempotencyOperation,
    usuarioId: string,
    resourceId: string,
    payload: unknown,
  ): Promise<{ requestHash: string | null; replay: IdempotentResult<T> | null }> {
    if (idempotencyKey === null) return { requestHash: null, replay: null };
    const now = nowUtcIso(this.clock);
    const requestHash = await computeRequestHash(resourceId, payload);
    const existing = await this.deps.idempotency.find(idempotencyKey, operacion, usuarioId);
    if (existing !== null) {
      if (existing.expiresAt <= now) {
        await this.deps.idempotency.deleteExpired(idempotencyKey, operacion, usuarioId, now);
        return { requestHash, replay: null };
      }
      if (existing.requestHash !== requestHash) {
        throw new ConflictError(IDEMPOTENCY_KEY_REUSED_MESSAGE, {
          details: { conflictType: 'IDEMPOTENCY_KEY_REUSED' },
        });
      }
      return {
        requestHash,
        replay: {
          body: JSON.parse(existing.responseBody) as T,
          statusCode: 200,
          replayed: true,
        },
      };
    }
    return { requestHash, replay: null };
  }

  private async saveIdempotency(
    idempotencyKey: string | null,
    requestHash: string | null,
    operacion: IdempotencyOperation,
    usuarioId: string,
    entidadId: string | null,
    statusCode: 200 | 201,
    body: unknown,
  ): Promise<void> {
    if (idempotencyKey === null || requestHash === null || !this.deps.idempotency.save) return;
    const nowDate = this.clock();
    await this.deps.idempotency.save({
      clave: idempotencyKey,
      operacion,
      usuarioId,
      requestHash,
      statusCode,
      responseBody: JSON.stringify(body),
      entidadId,
      createdAt: nowDate.toISOString(),
      expiresAt: new Date(nowDate.getTime() + IDEMPOTENCY_TTL_MS).toISOString(),
    });
  }

  /* ==============================================================================================
   * 1. Configuración Global del Emisor + Singleton Cache (FR-14, FR-21, FR-60, RB-30)
   * ============================================================================================ */

  async getEmitterConfig(): Promise<EmitterConfigResponse> {
    const cache = ConfiguracionEmisorCache.getInstance();
    const config = await cache.get(() => this.deps.governanceRepo.getEmitterConfig(), this.clock().getTime());
    if (config === null) {
      throw new NotFoundError('La configuración del emisor no está cargada.');
    }
    return {
      config: config as EmitterConfigDto,
      cacheStats: cache.getStats(),
    };
  }

  async updateEmitterConfig(
    actor: AuthenticatedActor,
    input: UpdateEmitterConfigRequest,
    ctx: RequestContext,
  ): Promise<EmitterConfigResponse> {
    const current = await this.deps.governanceRepo.getEmitterConfig();
    if (current === null) {
      throw new NotFoundError('La configuración del emisor no está cargada.');
    }
    if (current.version !== input.version) {
      throw versionConflict(current.version);
    }

    const now = nowUtcIso(this.clock);
    const updated = await this.deps.governanceRepo.updateEmitterConfig(
      input.version,
      {
        nombreEmpresa: input.nombreEmpresa,
        identificacionFiscal: input.identificacionFiscal,
        direccionFiscal: input.direccionFiscal,
        codigoPostal: input.codigoPostal,
        ciudad: input.ciudad,
        pais: input.pais,
        divisaBase: input.divisaBase,
        emailContacto: input.emailContacto,
        telefonoContacto: input.telefonoContacto,
        plazoPagoDefectoDias: input.plazoPagoDefectoDias,
        umbralAprobacionImporteCents: input.umbralAprobacionImporteCents,
        umbralAprobacionDescuentoBps: input.umbralAprobacionDescuentoBps,
        umbralAutoaprobacionCents: input.umbralAutoaprobacionCents,
        parametrosGlobales: input.parametrosGlobales,
      },
      now,
    );

    if (updated === null) {
      const latest = await this.deps.governanceRepo.getEmitterConfig();
      throw versionConflict(latest?.version ?? current.version);
    }

    // Invariante SLICE-12: invalidación explícita inmediata del Singleton al guardar.
    const cache = ConfiguracionEmisorCache.getInstance();
    cache.invalidate();

    await this.publish(actor, AUDIT_ACTIONS.EMITTER_CONFIG_UPDATED, AUDIT_ENTITIES.CONFIGURACION_EMISOR, 'default', ctx, {
      before: current,
      after: updated,
      motivo: 'Actualización de configuración global del emisor (aplica solo a futuras operaciones, RB-30).',
    });

    return {
      config: updated as EmitterConfigDto,
      cacheStats: cache.getStats(),
    };
  }

  /* ==============================================================================================
   * 2. Periodos Contables (FR-36, RB-08, RB-33)
   * ============================================================================================ */

  async listPeriods(query: ListAccountingPeriodsQuery): Promise<AccountingPeriodsListResponse> {
    const items = await this.deps.governanceRepo.listPeriods(query);
    return { items: items.map(toPeriodDto) };
  }

  async getPeriodDetail(id: string): Promise<AccountingPeriodDetailResponse> {
    const period = await this.deps.governanceRepo.findPeriodById(id);
    if (period === null) {
      throw new NotFoundError('El periodo contable solicitado no existe.');
    }
    const [historial, paquetes] = await Promise.all([
      this.deps.governanceRepo.findPeriodHistory(id),
      this.deps.governanceRepo.listGestoriaPackages(id),
    ]);
    return {
      period: toPeriodDto(period),
      historial,
      paquetes: paquetes.map(toPackageDto),
    };
  }

  async createPeriod(
    actor: AuthenticatedActor,
    input: CreateAccountingPeriodRequest,
    ctx: RequestContext,
  ): Promise<AccountingPeriodDto> {
    const derived = deriveAccountingPeriodRange(input.tipoPeriodo, input.codigoPeriodo);
    const now = nowUtcIso(this.clock);
    const id = `per-${derived.codigoPeriodo.toLowerCase()}`;
    const result = await this.deps.governanceRepo.createPeriod(
      {
        id,
        tipoPeriodo: derived.tipoPeriodo,
        codigoPeriodo: derived.codigoPeriodo,
        fechaInicio: derived.fechaInicio,
        fechaFin: derived.fechaFin,
        creadoPorUsuarioId: actor.id,
        now,
      },
      this.newId(),
    );
    if (!result.ok) {
      throw new ConflictError(`Ya existe un periodo contable con el código ${derived.codigoPeriodo}.`, {
        details: { conflictType: 'DUPLICATE_PERIOD_CODE', codigoPeriodo: derived.codigoPeriodo },
      });
    }
    const created = await this.deps.governanceRepo.findPeriodById(id);
    if (created === null) throw new NotFoundError('No se pudo recuperar el periodo contable recién creado.');
    await this.publish(actor, AUDIT_ACTIONS.ACCOUNTING_PERIOD_CREATED, AUDIT_ENTITIES.PERIODO_CONTABLE, id, ctx, {
      after: {
        id: created.id,
        tipoPeriodo: created.tipoPeriodo,
        codigoPeriodo: created.codigoPeriodo,
        fechaInicio: created.fechaInicio,
        fechaFin: created.fechaFin,
        estado: created.estado,
      },
    });
    return toPeriodDto(created);
  }

  async closePeriod(
    actor: AuthenticatedActor,
    id: string,
    input: CloseAccountingPeriodRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ period: AccountingPeriodDto }>> {
    const { requestHash, replay } = await this.checkIdempotency<{ period: AccountingPeriodDto }>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.PERIOD_CLOSE,
      actor.id,
      id,
      input,
    );
    if (replay !== null) return replay;

    const current = await this.deps.governanceRepo.findPeriodById(id);
    if (current === null) throw new NotFoundError('El periodo contable solicitado no existe.');
    if (current.version !== input.version) throw versionConflict(current.version);
    assertCanClosePeriod(current.estado, current.codigoPeriodo);

    const now = nowUtcIso(this.clock);
    const updated = await this.deps.governanceRepo.closePeriod({
      id,
      expectedVersion: input.version,
      motivo: input.motivo,
      usuarioId: actor.id,
      historyId: this.newId(),
      now,
    });
    if (updated === null) {
      const latest = await this.deps.governanceRepo.findPeriodById(id);
      throw versionConflict(latest?.version ?? current.version);
    }

    await this.publish(actor, AUDIT_ACTIONS.ACCOUNTING_PERIOD_CLOSED, AUDIT_ENTITIES.PERIODO_CONTABLE, id, ctx, {
      before: { estado: current.estado, version: current.version },
      after: { estado: updated.estado, fechaCierre: updated.fechaCierre, version: updated.version },
      motivo: input.motivo,
    });

    const body = { period: toPeriodDto(updated) };
    await this.saveIdempotency(idempotencyKey, requestHash, IDEMPOTENCY_OPERATIONS.PERIOD_CLOSE, actor.id, id, 200, body);
    return { body, statusCode: 200, replayed: false };
  }

  async reopenPeriod(
    actor: AuthenticatedActor,
    id: string,
    input: ReopenAccountingPeriodRequest,
    ctx: RequestContext,
  ): Promise<{ period: AccountingPeriodDto }> {
    const current = await this.deps.governanceRepo.findPeriodById(id);
    if (current === null) throw new NotFoundError('El periodo contable solicitado no existe.');
    if (current.version !== input.version) throw versionConflict(current.version);
    assertCanReopenPeriod(current.estado, current.codigoPeriodo);

    const now = nowUtcIso(this.clock);
    const updated = await this.deps.governanceRepo.reopenPeriod({
      id,
      expectedVersion: input.version,
      motivo: input.motivo,
      usuarioId: actor.id,
      historyId: this.newId(),
      now,
    });
    if (updated === null) {
      const latest = await this.deps.governanceRepo.findPeriodById(id);
      throw versionConflict(latest?.version ?? current.version);
    }

    await this.publish(actor, AUDIT_ACTIONS.ACCOUNTING_PERIOD_REOPENED, AUDIT_ENTITIES.PERIODO_CONTABLE, id, ctx, {
      before: { estado: current.estado, version: current.version },
      after: { estado: updated.estado, fechaReapertura: updated.fechaReapertura, version: updated.version },
      motivo: input.motivo,
    });

    return { period: toPeriodDto(updated) };
  }

  /* ==============================================================================================
   * 3. Paquetes Versionados para Gestoría (FR-37, FR-77, NFR-14, NFR-15, NFR-25)
   * ============================================================================================ */

  async listGestoriaPackages(query: ListGestoriaPackagesQuery): Promise<GestoriaPackagesListResponse> {
    const items = await this.deps.governanceRepo.listGestoriaPackages(query.periodoContableId);
    return { items: items.map(toPackageDto) };
  }

  async generateGestoriaPackage(
    actor: AuthenticatedActor,
    input: GenerateGestoriaPackageRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ package: GestoriaPackageDto }>> {
    const { requestHash, replay } = await this.checkIdempotency<{ package: GestoriaPackageDto }>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.GESTORIA_PACKAGE_GENERATE,
      actor.id,
      input.periodoContableId,
      input,
    );
    if (replay !== null) return replay;

    const periodo = await this.deps.governanceRepo.findPeriodById(input.periodoContableId);
    if (periodo === null) {
      throw new NotFoundError('El periodo contable indicado no existe.');
    }

    const { config: emisor } = await this.getEmitterConfig();
    const version = await this.deps.governanceRepo.getNextGestoriaVersion(periodo.id);
    const data = await this.deps.governanceRepo.queryGestoriaPeriodData(
      periodo.fechaInicio,
      periodo.fechaFin,
      emisor.divisaBase,
    );

    const now = nowUtcIso(this.clock);
    const periodoInfo = {
      id: periodo.id,
      codigoPeriodo: periodo.codigoPeriodo,
      fechaInicio: periodo.fechaInicio,
      fechaFin: periodo.fechaFin,
    };
    const emitterSummary = {
      nombreEmpresa: emisor.nombreEmpresa,
      identificacionFiscal: emisor.identificacionFiscal,
      divisaBase: emisor.divisaBase,
    };

    const builder = new PaqueteGestoriaBuilder()
      .setPeriodo(periodoInfo, version)
      .setEmisor(emitterSummary)
      .setFormato(input.formato)
      .withFacturas(data.facturas)
      .withRectificativas(data.rectificativas)
      .withCobros(data.cobros);

    if (input.formato === 'ZIP_COMPLETO') {
      const pdfBytes = await generateGestoriaSummaryPdf({
        periodo: periodoInfo,
        version,
        emisor: emitterSummary,
        generatedAtUtc: now,
        facturas: data.facturas,
        rectificativas: data.rectificativas,
        cobros: data.cobros,
      });
      builder.withResumenPdf(pdfBytes);
    }

    const built = await builder.build(now);
    const packageId = this.newId();
    const r2Key = `gestoria/${periodo.id}/v${version}.zip`;

    // 1. Reservar la versión en D1 ANTES de escribir en R2: el UNIQUE (periodo, version) decide
    //    qué generación concurrente gana, evitando sobrescribir un ZIP inmutable ya publicado.
    const reserved = await this.deps.governanceRepo.insertGestoriaPackage({
      id: packageId,
      periodoContableId: periodo.id,
      version,
      periodoInicio: periodo.fechaInicio,
      periodoFin: periodo.fechaFin,
      formato: input.formato,
      estado: 'PENDIENTE',
      nombreArchivo: built.nombreArchivo,
      mimeType: 'application/zip',
      r2Key,
      tamanoBytes: built.tamanoBytes,
      sha256: built.sha256,
      totalFacturas: built.totales.totalFacturas,
      totalRectificativas: built.totales.totalRectificativas,
      totalCobros: built.totales.totalCobros,
      importeFacturadoBaseCents: built.totales.importeFacturadoBaseCents,
      importeCobradoBaseCents: built.totales.importeCobradoBaseCents,
      divisaBase: built.totales.divisaBase,
      manifiesto: built.manifiesto,
      generadoPorUsuarioId: actor.id,
      fechaGeneracion: now,
      descargadoPorUsuarioId: null,
      ultimaDescargaEn: null,
      createdAt: now,
    });
    if (!reserved.ok) {
      throw new ConflictError(
        `Se está generando otra versión del paquete de gestoría para ${periodo.codigoPeriodo}. Recargue el listado e inténtelo de nuevo.`,
        { details: { conflictType: 'GESTORIA_VERSION_TAKEN', periodoContableId: periodo.id, version } },
      );
    }

    // 2. Publicar el ZIP inmutable en R2 y confirmar el paquete (PENDIENTE → GENERADO).
    try {
      await this.deps.storage.putGestoriaZip(r2Key, built.zipBytes, built.sha256);
    } catch (error) {
      await this.deps.governanceRepo.setGestoriaPackageEstado(packageId, 'PENDIENTE', 'ERROR');
      throw error;
    }
    await this.deps.governanceRepo.setGestoriaPackageEstado(packageId, 'PENDIENTE', 'GENERADO');

    const persisted = await this.deps.governanceRepo.findGestoriaPackageById(packageId);
    if (persisted === null) throw new NotFoundError('No se pudo recuperar el paquete de gestoría generado.');

    await this.publish(actor, AUDIT_ACTIONS.GESTORIA_PACKAGE_GENERATED, AUDIT_ENTITIES.PAQUETE_GESTORIA, packageId, ctx, {
      after: {
        packageId,
        periodoContableId: periodo.id,
        codigoPeriodo: periodo.codigoPeriodo,
        version,
        r2Key,
        sha256: built.sha256,
        tamanoBytes: built.tamanoBytes,
        totales: built.totales,
      },
    });

    const body = { package: toPackageDto(persisted) };
    await this.saveIdempotency(
      idempotencyKey,
      requestHash,
      IDEMPOTENCY_OPERATIONS.GESTORIA_PACKAGE_GENERATE,
      actor.id,
      packageId,
      201,
      body,
    );
    return { body, statusCode: 201, replayed: false };
  }

  async downloadGestoriaPackage(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<{ bytes: Uint8Array; filename: string; mimeType: string }> {
    const pkg = await this.deps.governanceRepo.findGestoriaPackageById(id);
    if (pkg === null) {
      throw new NotFoundError('El paquete de gestoría solicitado no existe.');
    }
    if (pkg.estado !== 'GENERADO' && pkg.estado !== 'DESCARGADO') {
      throw new UnprocessableEntityError(`El paquete de gestoría no está disponible para descarga (estado ${pkg.estado}).`, {
        details: { rule: 'GESTORIA_PACKAGE_NOT_READY', estado: pkg.estado },
      });
    }
    const bytes = await this.deps.storage.getGestoriaZip(pkg.r2Key);
    if (bytes === null) {
      throw new NotFoundError('El archivo ZIP del paquete de gestoría no está disponible en R2.');
    }

    const now = nowUtcIso(this.clock);
    await this.deps.governanceRepo.markGestoriaPackageDownloaded(id, actor.id, now);
    await this.publish(actor, AUDIT_ACTIONS.GESTORIA_PACKAGE_DOWNLOADED, AUDIT_ENTITIES.PAQUETE_GESTORIA, id, ctx, {
      after: {
        packageId: id,
        periodoContableId: pkg.periodoContableId,
        version: pkg.version,
        r2Key: pkg.r2Key,
        sha256: pkg.sha256,
        estado: 'DESCARGADO',
      },
      motivo: 'Descarga privada autenticada de paquete para gestoría (NFR-25).',
    });

    return {
      bytes,
      filename: pkg.nombreArchivo,
      mimeType: pkg.mimeType,
    };
  }

  /* ==============================================================================================
   * 4. Importación CSV de Clientes (FR-70, NFR-43, RB-19) y Facturas MIGRADA (FR-71, RB-26)
   * ============================================================================================ */

  async listImportBatches(query: ListImportBatchesQuery): Promise<ImportBatchesListResponse> {
    const { items, total } = await this.deps.governanceRepo.listImportBatches({
      tipo: query.tipo,
      page: query.page,
      pageSize: query.pageSize,
    });
    return {
      items: items.map(toBatchDto),
      pagination: buildPaginationMeta(query.page, query.pageSize, total),
    };
  }

  async previewClientsCsv(input: ClientsCsvPreviewRequest): Promise<ClientsCsvPreviewResponse> {
    // Primera pasada para extraer IDs fiscales normalizados candidatos
    const initial = parseClientsCsv({
      csvText: input.csvText,
      delimiter: input.delimiter,
      ...(input.columnMapping === undefined ? {} : { columnMapping: input.columnMapping }),
    });
    const fiscalIds = initial.rows
      .map((r) => r.datos?.idFiscalNormalizado)
      .filter((v): v is string => typeof v === 'string' && v.length > 0);
    const existingByFiscalId = await this.deps.governanceRepo.findExistingClientsByFiscalIds(fiscalIds);

    const parsed = parseClientsCsv({
      csvText: input.csvText,
      delimiter: input.delimiter,
      ...(input.columnMapping === undefined ? {} : { columnMapping: input.columnMapping }),
      existingByFiscalId,
    });

    return {
      nombreArchivo: input.nombreArchivo,
      ...parsed,
    };
  }

  async commitClientsCsv(
    actor: AuthenticatedActor,
    input: ClientsCsvCommitRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<ClientsCsvCommitResponse>> {
    const { requestHash, replay } = await this.checkIdempotency<ClientsCsvCommitResponse>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.CLIENTS_CSV_COMMIT,
      actor.id,
      input.nombreArchivo,
      input,
    );
    if (replay !== null) return replay;

    const preview = await this.previewClientsCsv(input);
    if (preview.totalFilas === 0) {
      throw new UnprocessableEntityError('El archivo CSV no contiene filas de datos para importar.', {
        details: { rule: 'CSV_EMPTY' },
      });
    }

    const resumenErrores: Array<{ fila: number; errores: string[] }> = [];
    const entidadesCreadas: Array<{ id: string; etiqueta: string; fila?: number }> = [];
    const clientesCreados: Array<{ id: string; nombre: string; idFiscal: string; fila: number }> = [];

    let filasImportadas = 0;
    let filasOmitidas = 0;
    let filasErroneas = 0;

    for (const row of preview.rows) {
      if (row.estado === 'ERROR' || row.datos === null) {
        filasErroneas += 1;
        resumenErrores.push({ fila: row.rowNumber, errores: row.errores });
        continue;
      }

      if (row.estado === 'ADVERTENCIA_DUPLICADO' && input.skipDuplicates) {
        filasOmitidas += 1;
        continue;
      }

      try {
        const d = row.datos;
        const created = await this.deps.clientService.createClient(
          actor,
          {
            comercial: {
              nombre: d.nombre,
              sector: d.sector,
              ciudad: d.ciudad,
              paisComercial: d.paisComercial,
            },
            fiscal: {
              idFiscal: d.idFiscal,
              razonSocial: d.razonSocial,
              direccionFiscal: d.direccionFiscal,
              codigoPostal: d.codigoPostal,
              ciudadFiscal: d.ciudadFiscal,
              pais: d.paisFiscal,
              divisa: d.divisa,
              condicionesPagoDias: d.condicionesPagoDias,
            },
            etiquetaIds: [],
            confirmarDuplicado: true,
            asignadoAUsuarioId: actor.id,
          },
          ctx,
        );

        // Si incluye contacto principal de facturación, lo creamos/vinculamos de forma aislada
        if (d.contactoNombre && d.contactoEmail) {
          try {
            const existingContact = await this.deps.contacts.findByEmail(d.contactoEmail.toLowerCase());
            const personaId =
              existingContact !== null
                ? existingContact.id
                : (
                    await this.deps.contactService.createContact(
                      actor,
                      {
                        nombre: d.contactoNombre,
                        email: d.contactoEmail,
                        telefono: d.contactoTelefono,
                      },
                      ctx,
                    )
                  ).id;
            await this.deps.contactService.linkContact(
              actor,
              created.id,
              {
                mode: 'existing',
                personaContactoId: personaId,
                rol: 'FACTURACION',
                idioma: d.contactoIdioma as 'es' | 'en' | 'fr' | 'de' | 'pt' | 'it',
                consentimientoWhatsApp: false,
              },
              ctx,
            );
          } catch (contactError) {
            // El fallo de contacto opcional no invalida el alta del cliente ya creado (NFR-43),
            // pero queda trazado en el resumen del lote para que el usuario lo complete a mano.
            resumenErrores.push({
              fila: row.rowNumber,
              errores: [
                `Aviso: cliente creado, pero no se pudo vincular el contacto «${d.contactoEmail}»: ${
                  contactError instanceof Error ? contactError.message : 'error desconocido'
                }`,
              ],
            });
          }
        }

        filasImportadas += 1;
        clientesCreados.push({
          id: created.id,
          nombre: created.comercial.nombre,
          idFiscal: d.idFiscal,
          fila: row.rowNumber,
        });
        entidadesCreadas.push({
          id: created.id,
          etiqueta: `${created.comercial.nombre} (${d.idFiscal})`,
          fila: row.rowNumber,
        });
      } catch (error) {
        filasErroneas += 1;
        resumenErrores.push({
          fila: row.rowNumber,
          errores: [error instanceof Error ? error.message : 'Error al importar la fila.'],
        });
      }
    }

    const batchId = this.newId();
    const now = nowUtcIso(this.clock);
    const estado =
      filasImportadas === 0 && filasErroneas > 0
        ? 'FALLIDO'
        : filasErroneas > 0
          ? 'COMPLETADO_CON_ERRORES'
          : 'COMPLETADO';

    await this.deps.governanceRepo.insertImportBatch({
      id: batchId,
      tipo: 'CLIENTES_CSV',
      nombreArchivo: input.nombreArchivo,
      estado,
      totalFilas: preview.totalFilas,
      filasValidas: preview.filasValidas + (input.skipDuplicates ? 0 : preview.filasDuplicadas),
      filasImportadas,
      filasOmitidas,
      filasErroneas,
      mapeoColumnas: preview.detectedMapping,
      resumenErrores,
      entidadesCreadas,
      ejecutadoPorUsuarioId: actor.id,
      createdAt: now,
    });

    const batchDto: ImportBatchDto = {
      id: batchId,
      tipo: 'CLIENTES_CSV',
      nombreArchivo: input.nombreArchivo,
      estado,
      totalFilas: preview.totalFilas,
      filasValidas: preview.filasValidas + (input.skipDuplicates ? 0 : preview.filasDuplicadas),
      filasImportadas,
      filasOmitidas,
      filasErroneas,
      mapeoColumnas: preview.detectedMapping,
      resumenErrores,
      entidadesCreadas,
      ejecutadoPorUsuarioId: actor.id,
      ejecutadoPorNombre: actor.nombre,
      createdAt: now,
    };

    await this.publish(actor, AUDIT_ACTIONS.CLIENTS_CSV_IMPORTED, AUDIT_ENTITIES.LOTE_IMPORTACION, batchId, ctx, {
      after: {
        batchId,
        nombreArchivo: input.nombreArchivo,
        estado,
        totalFilas: preview.totalFilas,
        filasImportadas,
        filasOmitidas,
        filasErroneas,
      },
    });

    const body: ClientsCsvCommitResponse = {
      batch: batchDto,
      clientesCreados,
    };
    await this.saveIdempotency(
      idempotencyKey,
      requestHash,
      IDEMPOTENCY_OPERATIONS.CLIENTS_CSV_COMMIT,
      actor.id,
      batchId,
      201,
      body,
    );
    return { body, statusCode: 201, replayed: false };
  }

  async importMigratedInvoice(
    actor: AuthenticatedActor,
    input: ImportMigratedInvoiceRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<ImportMigratedInvoiceResponse>> {
    const { requestHash, replay } = await this.checkIdempotency<ImportMigratedInvoiceResponse>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.MIGRATED_INVOICE_IMPORT,
      actor.id,
      input.numeroFacturaExterno,
      input,
    );
    if (replay !== null) return replay;

    const fechaEmision = parseBusinessDate(input.fechaEmision);
    const fechaVencimiento = parseBusinessDate(input.fechaVencimiento);

    // 1. Verificar periodo contable abierto (RB-08)
    await this.deps.periodGuard.assertPeriodOpen(fechaEmision);

    // 2. Verificar cliente y datos fiscales
    const clientAgg = await this.deps.clients.findById(input.clienteId);
    if (clientAgg === null) {
      throw new NotFoundError('El cliente indicado para la factura migrada no existe.');
    }

    // 3. Verificar unicidad del número de factura externo (409)
    const existsNumber = await this.deps.governanceRepo.existsInvoiceNumber(input.numeroFacturaExterno);
    if (existsNumber) {
      throw new ConflictError(`Ya existe una factura registrada con el número "${input.numeroFacturaExterno}".`, {
        details: { conflictType: 'DUPLICATE_INVOICE_NUMBER', numeroFactura: input.numeroFacturaExterno },
      });
    }

    // 4. Validar PDF opcional ANTES de insertar en D1 (1 B..5 MiB y magic bytes %PDF-)
    let pdfBytes: Uint8Array | null = null;
    if (input.pdfBase64 !== undefined && input.pdfBase64.trim().length > 0) {
      pdfBytes = decodeBase64ToBytes(input.pdfBase64);
      if (pdfBytes.byteLength === 0) {
        throw new UnprocessableEntityError(ATTACHMENT_ERRORS.FILE_EMPTY, { details: { rule: 'INVALID_PDF' } });
      }
      if (pdfBytes.byteLength > MAX_ATTACHMENT_SIZE_BYTES) {
        throw new UnprocessableEntityError(ATTACHMENT_ERRORS.FILE_TOO_LARGE, { details: { rule: 'FILE_TOO_LARGE' } });
      }
      const detected = detectBinaryMimeFromMagicBytes(pdfBytes);
      if (detected !== 'application/pdf') {
        throw new UnprocessableEntityError(
          'El archivo adjuntado para la factura migrada no es un PDF válido (%PDF-).',
          { details: { rule: 'INVALID_PDF_MAGIC' } },
        );
      }
    }

    // 5. Emisor, cálculo al céntimo y tasa de cambio
    const { config: emisor } = await this.getEmitterConfig();
    const calculatedLines = input.lineas.map((line, idx) => calculateLine(line, idx + 1));
    const totals = calculateDocumentTotals(calculatedLines);

    let tasaCambioHistoricaId: string | null = null;
    let tasaCambioMicrosSnapshot: number = Number(IDENTITY_RATE);
    let importeTotalMonedaBaseCents = Number(totals.importeTotalCents);

    if (input.divisa !== emisor.divisaBase) {
      const rate = await this.deps.exchangeRates.findLatest(input.divisa, emisor.divisaBase, fechaEmision);
      if (rate === null) {
        throw new UnprocessableEntityError(
          `No existe tasa de cambio histórica registrada para ${input.divisa} → ${emisor.divisaBase} en o antes de ${fechaEmision}.`,
          { details: { rule: 'EXCHANGE_RATE_MISSING', divisa: input.divisa, monedaBase: emisor.divisaBase, fechaEmision } },
        );
      }
      tasaCambioHistoricaId = rate.id;
      tasaCambioMicrosSnapshot = rate.tasaMicros;
      importeTotalMonedaBaseCents = Number(
        convertCentsWithRateMicros(totals.importeTotalCents, rateMicros(rate.tasaMicros)),
      );
    }

    const now = nowUtcIso(this.clock);
    const snapshot = buildFiscalEmissionSnapshot(
      {
        nombreEmpresa: emisor.nombreEmpresa,
        identificacionFiscal: emisor.identificacionFiscal,
        direccionFiscal: emisor.direccionFiscal,
        codigoPostal: emisor.codigoPostal,
        ciudad: emisor.ciudad,
        pais: emisor.pais,
        emailContacto: emisor.emailContacto,
        telefonoContacto: emisor.telefonoContacto,
      },
      {
        clienteId: clientAgg.cliente.id,
        nombreComercial: clientAgg.cliente.nombre,
        fiscal: clientAgg.fiscal,
      },
      now,
    );

    const invoiceId = this.newId();
    const saldoPendienteCents = input.estado === 'PAGADA' ? 0 : Number(totals.importeTotalCents);

    const invoiceRecord: InvoiceRecord = {
      id: invoiceId,
      clienteId: input.clienteId,
      suscripcionId: null,
      presupuestoOrigenId: null,
      // RB-26: MIGRADA jamás consume serie activa
      serieNumeracionId: null,
      numeroFactura: input.numeroFacturaExterno,
      tipo: 'MIGRADA',
      estado: input.estado,
      // FR-71 / RB-26: no dispara envíos ni recordatorios
      estadoEntrega: 'ENTREGADA',
      fechaEmision,
      fechaVencimiento,
      fechaVencimientoPersonalizada: true,
      periodoFacturado: null,
      categoriaFacturaId: null,
      categoriaNombreSnapshot: input.categoriaNombre ?? 'Histórico Migrado',
      centroCosteId: null,
      centroCosteNombreSnapshot: null,
      datosFiscalesEmision: serializeFiscalSnapshot(snapshot),
      divisa: input.divisa,
      subtotalBrutoCents: Number(totals.subtotalBrutoCents),
      totalDescuentoCents: Number(totals.totalDescuentoCents),
      baseImponibleCents: Number(totals.baseImponibleCents),
      totalImpuestosCents: Number(totals.totalImpuestosCents),
      importeTotalCents: Number(totals.importeTotalCents),
      saldoPendienteCents,
      tasaCambioHistoricaId,
      tasaCambioMicrosSnapshot,
      monedaBaseSnapshot: emisor.divisaBase,
      importeTotalMonedaBaseCents,
      rutaPdf: null,
      notas: input.notas ?? null,
      motivoEstado: 'Importación administrativa de factura histórica (MIGRADA, FR-71).',
      requiereAprobacion: false,
      motivosAprobacion: [],
      aprobacionSolicitadaPorUsuarioId: null,
      aprobacionSolicitadaEn: null,
      aprobacionMotivoSolicitud: null,
      aprobadoPorUsuarioId: null,
      aprobacionResueltaEn: null,
      aprobacionComentarios: null,
      emitidaEn: now,
      emitidaPorUsuarioId: actor.id,
      creadoPorUsuarioId: actor.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    const lines: LineRecord[] = calculatedLines.map((line) => ({
      id: this.newId(),
      facturaId: invoiceId,
      presupuestoId: null,
      conceptoCatalogoId: null,
      orden: line.orden,
      descripcion: line.descripcion,
      cantidadX100: line.cantidadX100,
      precioUnitarioCents: Number(line.precioUnitarioCents),
      descuentoBps: Number(line.descuentoBps),
      impuestoBps: Number(line.impuestoBps),
      importeBrutoCents: Number(line.importeBrutoCents),
      importeDescuentoCents: Number(line.importeDescuentoCents),
      baseImponibleCents: Number(line.baseImponibleCents),
      importeImpuestoCents: Number(line.importeImpuestoCents),
      totalLineaCents: Number(line.totalLineaCents),
      createdAt: now,
    }));

    try {
      await this.deps.invoices.insert(invoiceRecord, lines);
    } catch (error) {
      // Carrera entre importaciones concurrentes con el mismo número externo (UNIQUE numero_factura).
      if (isUniqueViolation(error)) {
        throw new ConflictError(`Ya existe una factura registrada con el número "${input.numeroFacturaExterno}".`, {
          details: { conflictType: 'DUPLICATE_INVOICE_NUMBER', numeroFactura: input.numeroFacturaExterno },
        });
      }
      throw error;
    }

    // R2 y D1 no comparten transacción: si el PDF falla tras insertar la factura, la factura (ya legal
    // e inmutable) queda igualmente registrada en el lote y en auditoría, y el error se propaga.
    let pdfDocumentId: string | null = null;
    let pdfError: unknown = null;
    if (pdfBytes !== null) {
      try {
        const anio = Number(fechaEmision.slice(0, 4));
        const storedDoc = await this.deps.documentStorage.storeImmutableLegalPdf({
          tipoDocumento: 'FACTURA_PDF',
          entidadTipo: 'FACTURA',
          entidadId: invoiceId,
          clienteId: input.clienteId,
          anio,
          prefijoSerie: 'MIGRADA',
          nombreOriginal: input.pdfNombreOriginal ?? `${input.numeroFacturaExterno}.pdf`,
          bytes: pdfBytes,
          subidoPorUsuarioId: actor.id,
          now,
        });
        pdfDocumentId = storedDoc.id;
        await this.deps.invoices.setRutaPdfOnce(invoiceId, storedDoc.r2Key, now);
      } catch (error) {
        pdfError = error;
      }
    }
    const pdfErrorMessage =
      pdfError === null
        ? null
        : `La factura se importó, pero el PDF original no pudo almacenarse: ${
            pdfError instanceof Error ? pdfError.message : 'error desconocido'
          }`;

    const batchId = this.newId();
    await this.deps.governanceRepo.insertImportBatch({
      id: batchId,
      tipo: 'FACTURAS_MIGRADAS',
      nombreArchivo: input.pdfNombreOriginal ?? `${input.numeroFacturaExterno}.migrada`,
      estado: pdfErrorMessage === null ? 'COMPLETADO' : 'COMPLETADO_CON_ERRORES',
      totalFilas: 1,
      filasValidas: 1,
      filasImportadas: 1,
      filasOmitidas: 0,
      filasErroneas: 0,
      mapeoColumnas: null,
      resumenErrores: pdfErrorMessage === null ? [] : [{ fila: 1, errores: [pdfErrorMessage] }],
      entidadesCreadas: [{ id: invoiceId, etiqueta: input.numeroFacturaExterno }],
      ejecutadoPorUsuarioId: actor.id,
      createdAt: now,
    });

    await this.publish(actor, AUDIT_ACTIONS.MIGRATED_INVOICE_IMPORTED, AUDIT_ENTITIES.FACTURA, invoiceId, ctx, {
      after: {
        invoiceId,
        numeroFactura: input.numeroFacturaExterno,
        tipo: 'MIGRADA',
        serieNumeracionId: null,
        estado: input.estado,
        importeTotalCents: invoiceRecord.importeTotalCents,
        saldoPendienteCents,
        pdfDocumentId,
        batchId,
        ...(pdfErrorMessage === null ? {} : { pdfError: pdfErrorMessage }),
      },
      motivo: 'Importación administrativa de factura histórica sin consumir serie ni disparar envíos (FR-71, RB-26).',
    });

    if (pdfError !== null) throw pdfError;

    const body: ImportMigratedInvoiceResponse = {
      invoiceId,
      numeroFactura: input.numeroFacturaExterno,
      tipo: 'MIGRADA',
      estado: input.estado,
      importeTotalCents: invoiceRecord.importeTotalCents,
      saldoPendienteCents,
      divisa: input.divisa,
      importeTotalMonedaBaseCents,
      monedaBaseSnapshot: emisor.divisaBase,
      pdfDocumentId,
      batchId,
    };

    await this.saveIdempotency(
      idempotencyKey,
      requestHash,
      IDEMPOTENCY_OPERATIONS.MIGRATED_INVOICE_IMPORT,
      actor.id,
      invoiceId,
      201,
      body,
    );
    return { body, statusCode: 201, replayed: false };
  }

  /* ==============================================================================================
   * 5. RGPD / SolicitudAnonimizacion (RB-10, RB-28, Q-08, CU-54)
   * ============================================================================================ */

  async listGdprRequests(query: ListGdprRequestsQuery, scope: AccessScopeFilter): Promise<GdprRequestsListResponse> {
    const items = await this.deps.governanceRepo.listGdprRequests(query, scope);
    return { items: items.map(toGdprDto) };
  }

  async createGdprRequest(
    actor: AuthenticatedActor,
    input: CreateGdprRequest,
    ctx: RequestContext,
  ): Promise<{ request: GdprRequestDto }> {
    const client = await this.deps.clients.findById(input.clienteId);
    if (client === null) {
      throw new NotFoundError('El cliente indicado para la solicitud RGPD no existe.');
    }

    const personaContactoId = input.alcance === 'CLIENTE' ? null : (input.personaContactoId ?? null);
    if (input.alcance !== 'CLIENTE' && personaContactoId === null) {
      throw new UnprocessableEntityError('Debe indicar la persona de contacto afectada por la solicitud RGPD.', {
        details: { rule: 'GDPR_CONTACT_REQUIRED', alcance: input.alcance },
      });
    }
    if (personaContactoId !== null) {
      const contact = await this.deps.contacts.findById(personaContactoId);
      if (contact === null) {
        throw new NotFoundError('La persona de contacto indicada no existe.');
      }
      // CU-54 / NFR-45: la persona debe estar vinculada al cliente de la solicitud. Así el control de
      // cartera sobre `clienteId` cubre también al contacto y no se puede anonimizar a un contacto ajeno.
      const link = await this.deps.contacts.findLinkByPair(input.clienteId, personaContactoId);
      if (link === null) {
        throw new UnprocessableEntityError('La persona de contacto indicada no está vinculada a este cliente.', {
          details: { rule: 'CONTACT_NOT_LINKED_TO_CLIENT', clienteId: input.clienteId, personaContactoId },
        });
      }
    }

    const id = this.newId();
    const now = nowUtcIso(this.clock);
    await this.deps.governanceRepo.insertGdprRequest({
      id,
      alcance: input.alcance,
      clienteId: input.clienteId,
      personaContactoId,
      documentoSolicitud: input.documentoSolicitud,
      motivo: input.motivo,
      solicitadoPorUsuarioId: actor.id,
      now,
    });

    const created = await this.deps.governanceRepo.findGdprRequestById(id);
    if (created === null) throw new NotFoundError('No se pudo recuperar la solicitud RGPD creada.');

    await this.publish(actor, AUDIT_ACTIONS.GDPR_REQUEST_CREATED, AUDIT_ENTITIES.SOLICITUD_ANONIMIZACION, id, ctx, {
      after: {
        id,
        alcance: input.alcance,
        clienteId: input.clienteId,
        personaContactoId,
        documentoSolicitud: input.documentoSolicitud,
        estado: 'SOLICITADA',
      },
      motivo: input.motivo,
    });

    return { request: toGdprDto(created) };
  }

  async getGdprImpact(id: string): Promise<GdprImpactAnalysisDto> {
    const req = await this.deps.governanceRepo.findGdprRequestById(id);
    if (req === null) {
      throw new NotFoundError('La solicitud de anonimización RGPD no existe.');
    }
    const facts = await this.deps.governanceRepo.loadGdprImpactFacts(req.clienteId, req.personaContactoId);
    if (facts === null) {
      throw new NotFoundError('El cliente asociado a la solicitud RGPD no existe.');
    }

    const evalResult = evaluateGdprImpact({
      alcance: req.alcance,
      clienteId: req.clienteId,
      clienteNombre: facts.clienteNombre,
      personaContactoId: req.personaContactoId,
      personaContactoNombre: facts.personaContactoNombre,
      deudaPendienteCents: facts.deudaPendienteCents,
      facturasConDeudaCount: facts.facturasConDeudaCount,
      facturasPreservadasCount: facts.facturasPreservadasCount,
      documentosPdfPreservadosCount: facts.documentosPdfPreservadosCount,
      otherActiveCompanyLinks: facts.otherActiveCompanyLinks,
      exclusiveClientContactCount: facts.exclusiveClientContactIds.length,
      sharedClientContactCount: facts.sharedClientContactIds.length,
      activeSubscriptionsCount: facts.activeSubscriptionIds.length,
    });

    return {
      requestId: req.id,
      alcance: req.alcance,
      clienteId: req.clienteId,
      clienteNombre: facts.clienteNombre,
      personaContactoId: req.personaContactoId,
      personaContactoNombre: facts.personaContactoNombre,
      ...evalResult,
    };
  }

  async executeGdprRequest(
    actor: AuthenticatedActor,
    id: string,
    input: ExecuteGdprRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<IdempotentResult<{ request: GdprRequestDto }>> {
    const { requestHash, replay } = await this.checkIdempotency<{ request: GdprRequestDto }>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.GDPR_EXECUTE,
      actor.id,
      id,
      input,
    );
    if (replay !== null) return replay;

    const current = await this.deps.governanceRepo.findGdprRequestById(id);
    if (current === null) {
      throw new NotFoundError('La solicitud de anonimización RGPD no existe.');
    }
    if (current.version !== input.version) {
      throw versionConflict(current.version);
    }
    if (current.estado !== 'SOLICITADA') {
      throw new UnprocessableEntityError(`La solicitud RGPD ya fue resuelta con estado ${current.estado}.`, {
        details: { rule: 'GDPR_ALREADY_RESOLVED', estado: current.estado },
      });
    }

    const facts = await this.deps.governanceRepo.loadGdprImpactFacts(current.clienteId, current.personaContactoId);
    if (facts === null) throw new NotFoundError('El cliente asociado a la solicitud RGPD no existe.');

    const impact = evaluateGdprImpact({
      alcance: current.alcance,
      clienteId: current.clienteId,
      clienteNombre: facts.clienteNombre,
      personaContactoId: current.personaContactoId,
      personaContactoNombre: facts.personaContactoNombre,
      deudaPendienteCents: facts.deudaPendienteCents,
      facturasConDeudaCount: facts.facturasConDeudaCount,
      facturasPreservadasCount: facts.facturasPreservadasCount,
      documentosPdfPreservadosCount: facts.documentosPdfPreservadosCount,
      otherActiveCompanyLinks: facts.otherActiveCompanyLinks,
      exclusiveClientContactCount: facts.exclusiveClientContactIds.length,
      sharedClientContactCount: facts.sharedClientContactIds.length,
      activeSubscriptionsCount: facts.activeSubscriptionIds.length,
    });

    const now = nowUtcIso(this.clock);
    const today = toBusinessDate(now);
    const executed = await this.deps.governanceRepo.executeGdprAnonymization({
      requestId: id,
      expectedVersion: input.version,
      alcance: current.alcance,
      clienteId: current.clienteId,
      personaContactoId: current.personaContactoId,
      anonymizeGlobalContact: impact.anonymizeGlobalContact,
      exclusiveClientContactIds: facts.exclusiveClientContactIds,
      deudaPendienteCents: impact.deudaPendienteCents,
      datosMinimosRecobroConservados: impact.datosMinimosRecobroConservados,
      vinculosAjenosPreservados: impact.vinculosAjenosPreservados,
      activeSubscriptionIds: facts.activeSubscriptionIds,
      nuevoEstadoCliente: impact.nuevoEstadoCliente,
      camposAnonimizados: impact.camposAAnonimizar,
      confirmadoPorUsuarioId: actor.id,
      comentariosResolucion: input.comentariosResolucion,
      now,
      today,
    });

    if (executed === null) {
      const latest = await this.deps.governanceRepo.findGdprRequestById(id);
      throw versionConflict(latest?.version ?? current.version);
    }

    await this.publish(actor, AUDIT_ACTIONS.GDPR_REQUEST_EXECUTED, AUDIT_ENTITIES.SOLICITUD_ANONIMIZACION, id, ctx, {
      before: { estado: 'SOLICITADA', version: current.version },
      after: {
        estado: 'EJECUTADA',
        alcance: executed.alcance,
        clienteId: executed.clienteId,
        personaContactoId: executed.personaContactoId,
        deudaPendienteCents: executed.deudaPendienteCents,
        datosMinimosRecobroConservados: executed.datosMinimosRecobroConservados,
        vinculosAjenosPreservados: executed.vinculosAjenosPreservados,
        suscripcionesDetenidas: executed.suscripcionesDetenidas,
        camposAnonimizados: executed.camposAnonimizados,
      },
      motivo: input.comentariosResolucion,
    });

    const body = { request: toGdprDto(executed) };
    await this.saveIdempotency(idempotencyKey, requestHash, IDEMPOTENCY_OPERATIONS.GDPR_EXECUTE, actor.id, id, 200, body);
    return { body, statusCode: 200, replayed: false };
  }

  async rejectGdprRequest(
    actor: AuthenticatedActor,
    id: string,
    input: RejectGdprRequest,
    ctx: RequestContext,
  ): Promise<{ request: GdprRequestDto }> {
    const current = await this.deps.governanceRepo.findGdprRequestById(id);
    if (current === null) {
      throw new NotFoundError('La solicitud de anonimización RGPD no existe.');
    }
    if (current.version !== input.version) {
      throw versionConflict(current.version);
    }
    if (current.estado !== 'SOLICITADA') {
      throw new UnprocessableEntityError(`La solicitud RGPD ya fue resuelta con estado ${current.estado}.`, {
        details: { rule: 'GDPR_ALREADY_RESOLVED', estado: current.estado },
      });
    }

    const rejected = await this.deps.governanceRepo.rejectGdprRequest({
      requestId: id,
      expectedVersion: input.version,
      confirmadoPorUsuarioId: actor.id,
      comentariosResolucion: input.comentariosResolucion,
      now: nowUtcIso(this.clock),
    });
    if (rejected === null) {
      const latest = await this.deps.governanceRepo.findGdprRequestById(id);
      throw versionConflict(latest?.version ?? current.version);
    }

    await this.publish(actor, AUDIT_ACTIONS.GDPR_REQUEST_REJECTED, AUDIT_ENTITIES.SOLICITUD_ANONIMIZACION, id, ctx, {
      before: { estado: 'SOLICITADA', version: current.version },
      after: { estado: 'RECHAZADA', version: rejected.version },
      motivo: input.comentariosResolucion,
    });

    return { request: toGdprDto(rejected) };
  }

  /* ==============================================================================================
   * 6. Copias de Seguridad y Verificación Dry-Run de Restauración (FR-15, FR-76, FR-91)
   * ============================================================================================ */

  async listBackups(): Promise<BackupsListResponse> {
    const items = await this.deps.governanceRepo.listBackups(50);
    return { items: items.map(toBackupDto) };
  }

  async runManualBackup(
    actor: AuthenticatedActor,
    input: RunBackupRequest,
    ctx: RequestContext,
    idempotencyKey: string | null,
  ): Promise<{ statusCode: 200 | 201; body: RunBackupResponse }> {
    const fechaNegocio = input.fechaNegocio ? parseBusinessDate(input.fechaNegocio) : toBusinessDate(nowUtcIso(this.clock));
    const result = await this.deps.backupBatch.run({
      origen: 'MANUAL',
      fechaNegocio,
      actor,
      ctx,
      idempotencyKey,
    });
    return {
      statusCode: result.alreadyCompleted ? 200 : 201,
      body: {
        backup: toBackupDto(result.backup),
        alreadyCompleted: result.alreadyCompleted,
      },
    };
  }

  async downloadBackup(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<{ bytes: Uint8Array; filename: string }> {
    const backup = await this.deps.governanceRepo.findBackupById(id);
    if (backup === null) {
      throw new NotFoundError('La copia de seguridad solicitada no existe.');
    }
    if (backup.estado === 'EXPIRADA') {
      throw new UnprocessableEntityError('La copia de seguridad ha expirado según la política de retención.', {
        details: { rule: 'BACKUP_EXPIRED', backupId: id },
      });
    }
    if (backup.estado !== 'COMPLETADA' || backup.r2Key === null) {
      throw new UnprocessableEntityError('La copia de seguridad no está en estado COMPLETADA para descarga.', {
        details: { rule: 'BACKUP_NOT_READY', estado: backup.estado },
      });
    }

    const bytes = await this.deps.storage.getBackupGzip(backup.r2Key);
    if (bytes === null) {
      throw new NotFoundError('El archivo de copia de seguridad no está disponible en R2.');
    }

    await this.publish(actor, AUDIT_ACTIONS.BACKUP_DOWNLOADED, AUDIT_ENTITIES.COPIA_SEGURIDAD, id, ctx, {
      after: { backupId: id, r2Key: backup.r2Key, sha256: backup.sha256, tamanoBytes: backup.tamanoBytes },
      motivo: 'Descarga privada de copia de seguridad por Superadministrador (FR-76).',
    });

    return {
      bytes,
      filename: `invoiceh-backup-${backup.fechaNegocio}-${backup.id.slice(0, 8)}.json.gz`,
    };
  }

  async verifyBackupRestore(
    actor: AuthenticatedActor,
    id: string,
    ctx: RequestContext,
  ): Promise<VerifyBackupRestoreResponse> {
    const backup = await this.deps.governanceRepo.findBackupById(id);
    if (backup === null) {
      throw new NotFoundError('La copia de seguridad solicitada no existe.');
    }
    if (backup.estado !== 'COMPLETADA' || backup.r2Key === null || backup.sha256 === null) {
      throw new UnprocessableEntityError('Solo pueden verificarse copias de seguridad en estado COMPLETADA.', {
        details: { rule: 'BACKUP_NOT_VERIFIABLE', estado: backup.estado },
      });
    }

    const gzBytes = await this.deps.storage.getBackupGzip(backup.r2Key);
    if (gzBytes === null) {
      throw new NotFoundError('El artefacto de copia de seguridad no se encuentra en R2.');
    }

    const computedSha256 = await computeSha256Hex(gzBytes);
    const checksumValid = computedSha256 === backup.sha256;

    const decompressedBytes = await gzipDecompress(gzBytes);
    let payload: BackupPayloadDocument;
    try {
      payload = JSON.parse(new TextDecoder().decode(decompressedBytes)) as BackupPayloadDocument;
    } catch {
      throw new UnprocessableEntityError('El contenido descomprimido de la copia de seguridad no es JSON válido.', {
        details: { rule: 'BACKUP_CORRUPT_JSON' },
      });
    }

    const manifestTablas = (backup.manifiesto['tablas'] as Record<string, number> | undefined) ?? {};
    const verification = verifyBackupSnapshotStructure(manifestTablas, payload);

    await this.publish(actor, AUDIT_ACTIONS.BACKUP_RESTORE_VERIFIED, AUDIT_ENTITIES.COPIA_SEGURIDAD, id, ctx, {
      after: {
        backupId: id,
        checksumValid,
        totalTablas: verification.totalTablas,
        totalRegistros: verification.totalRegistros,
        allTablesMatch: verification.allMatch,
      },
      motivo: 'Verificación dry-run de integridad y restauración de copia de seguridad (FR-76, NFR-09).',
    });

    return {
      backupId: id,
      r2Key: backup.r2Key,
      schemaVersion: payload.meta?.schemaVersion ?? backup.schemaVersion,
      checksumValid,
      expectedSha256: backup.sha256,
      computedSha256,
      decompressedBytes: decompressedBytes.byteLength,
      compressedBytes: gzBytes.byteLength,
      totalTablas: verification.totalTablas,
      totalRegistros: verification.totalRegistros,
      tablasVerificadas: verification.tablasVerificadas,
      inventarioDocumentosR2: Array.isArray(payload.inventarioDocumentosR2) ? payload.inventarioDocumentosR2.length : 0,
      pasosRestauracion: buildRestoreInstructions(id, backup.r2Key, backup.schemaVersion),
    };
  }

  /* ==============================================================================================
   * 7. API Externa Autenticada (FR-55, FR-90, RB-06, RB-18, NFR-12)
   * ============================================================================================ */

  async listApiClients(): Promise<ApiClientsListResponse> {
    const items = await this.deps.governanceRepo.listApiClients();
    return { items: items.map(toApiClientDto) };
  }

  async createApiClient(
    actor: AuthenticatedActor,
    input: CreateApiClientRequest,
    ctx: RequestContext,
  ): Promise<CreateApiClientResponse> {
    const rawSecret = generateOpaqueToken(28);
    const plainApiKey = `invh_ext_${rawSecret}`;
    const prefijoClave = plainApiKey.slice(0, 14);
    const keyHash = await sha256Hex(plainApiKey);
    const id = this.newId();
    const now = nowUtcIso(this.clock);
    const uniqueScopes = [...new Set(input.scopes)];

    const result = await this.deps.governanceRepo.insertApiClient({
      id,
      nombre: input.nombre,
      descripcion: input.descripcion ?? null,
      prefijoClave,
      keyHash,
      scopes: uniqueScopes,
      creadoPorUsuarioId: actor.id,
      now,
    });
    if (!result.ok) {
      throw new ConflictError(`Ya existe un cliente de API externa con el nombre "${input.nombre}".`, {
        details: { conflictType: 'DUPLICATE_API_CLIENT_NAME' },
      });
    }

    const created = await this.deps.governanceRepo.findApiClientById(id);
    if (created === null) throw new NotFoundError('No se pudo recuperar el cliente API creado.');

    // Nunca incluir plainApiKey ni keyHash en auditoría (NFR-12)
    await this.publish(actor, AUDIT_ACTIONS.API_CLIENT_CREATED, AUDIT_ENTITIES.API_CLIENT, id, ctx, {
      after: {
        id,
        nombre: created.nombre,
        prefijoClave: created.prefijoClave,
        scopes: created.scopes,
        activo: true,
      },
    });

    return {
      apiClient: toApiClientDto(created),
      plainApiKey,
    };
  }

  async revokeApiClient(
    actor: AuthenticatedActor,
    id: string,
    input: RevokeApiClientRequest,
    ctx: RequestContext,
  ): Promise<{ apiClient: ApiClientDto }> {
    const current = await this.deps.governanceRepo.findApiClientById(id);
    if (current === null) {
      throw new NotFoundError('El cliente de API externa solicitado no existe.');
    }
    if (!current.activo) {
      throw new UnprocessableEntityError('La clave de API externa ya se encuentra revocada.', {
        details: { rule: 'API_CLIENT_ALREADY_REVOKED' },
      });
    }

    const revoked = await this.deps.governanceRepo.revokeApiClient(id, actor.id, input.motivo, nowUtcIso(this.clock));
    if (revoked === null) {
      throw new UnprocessableEntityError('La clave de API externa ya fue revocada previamente.');
    }

    await this.publish(actor, AUDIT_ACTIONS.API_CLIENT_REVOKED, AUDIT_ENTITIES.API_CLIENT, id, ctx, {
      before: { activo: true, prefijoClave: current.prefijoClave },
      after: { activo: false, revocadoEn: revoked.revocadoEn },
      motivo: input.motivo,
    });

    return { apiClient: toApiClientDto(revoked) };
  }

  getExternalSpec(): ExternalSpecResponse {
    return {
      service: 'invoiceh-external-api',
      version: 'v1',
      authentication: ['Authorization: Bearer <apiKey>', 'X-API-Key: <apiKey>'],
      scopes: ['debt:read', 'cancellations:write', 'events:write'],
      endpoints: [
        {
          method: 'GET',
          path: '/api/v1/external/spec',
          scope: 'any',
          idempotencyKeyRequired: false,
          description: 'Especificación resumida de la API externa autenticada.',
        },
        {
          method: 'GET',
          path: '/api/v1/external/clients/:clientId/debt',
          scope: 'debt:read',
          idempotencyKeyRequired: false,
          description: 'Consulta deuda pendiente y vencida exacta al céntimo en moneda base.',
        },
        {
          method: 'POST',
          path: '/api/v1/external/clients/:clientId/cancellation-requests',
          scope: 'cancellations:write',
          idempotencyKeyRequired: true,
          description: 'Registra solicitud de baja de cliente y detiene suscripciones vigentes preservando deuda previa (RB-06, RB-18).',
        },
        {
          method: 'POST',
          path: '/api/v1/external/events',
          scope: 'events:write',
          idempotencyKeyRequired: true,
          description: 'Recibe notificaciones externas (PAYMENT_NOTIFICATION, CLIENT_CANCELLATION_NOTICE, BILLING_DISPUTE_NOTICE).',
        },
      ],
    };
  }

  async getExternalClientDebt(clientId: string): Promise<ExternalClientDebtResponse> {
    const client = await this.deps.clients.findById(clientId);
    if (client === null) {
      throw new NotFoundError('El cliente solicitado no existe.');
    }
    const { config } = await this.getEmitterConfig();
    const rows = await this.deps.governanceRepo.findClientPendingInvoicesForExternalDebt(clientId);

    let totalDeuda = ZERO_CENTS;
    let totalVencida = ZERO_CENTS;
    let overdueInvoicesCount = 0;

    const facturasPendientes = rows.map((row) => {
      let saldoBase: Cents;
      if (row.divisa === config.divisaBase) {
        saldoBase = cents(row.saldoPendienteCents);
      } else if (row.tasaCambioMicrosSnapshot === null || row.tasaCambioMicrosSnapshot <= 0) {
        // Nunca sumar importes de divisas distintas sin conversión (precisión financiera, invariante 1).
        throw new UnprocessableEntityError(
          `La factura ${row.numeroFactura ?? row.id} en ${row.divisa} no tiene tasa de cambio congelada para convertir a ${config.divisaBase}.`,
          { details: { rule: 'EXCHANGE_RATE_MISSING', facturaId: row.id, divisa: row.divisa, monedaBase: config.divisaBase } },
        );
      } else {
        saldoBase = convertCentsWithRateMicros(cents(row.saldoPendienteCents), rateMicros(row.tasaCambioMicrosSnapshot));
      }
      totalDeuda = addCents(totalDeuda, saldoBase);
      if (row.estado === 'VENCIDA') {
        totalVencida = addCents(totalVencida, saldoBase);
        overdueInvoicesCount += 1;
      }
      return {
        id: row.id,
        numeroFactura: row.numeroFactura,
        estado: row.estado,
        fechaEmision: row.fechaEmision,
        fechaVencimiento: row.fechaVencimiento,
        divisa: row.divisa,
        importeTotalCents: row.importeTotalCents,
        saldoPendienteCents: row.saldoPendienteCents,
        saldoPendienteMonedaBaseCents: Number(saldoBase),
      };
    });

    return {
      clientId: client.cliente.id,
      clientName: client.cliente.nombre,
      clientState: client.cliente.estado,
      monedaBase: config.divisaBase,
      totalDeudaMonedaBaseCents: Number(totalDeuda),
      totalVencidaMonedaBaseCents: Number(totalVencida),
      pendingInvoicesCount: facturasPendientes.length,
      overdueInvoicesCount,
      facturasPendientes,
    };
  }

  /**
   * Actor técnico de la API externa (FR-90, RB-28). `registros_auditoria.actor_usuario_id` referencia a
   * `usuarios`, por lo que el responsable legal es el Superadministrador que emitió la clave; el origen
   * real queda explícito y no confundible con una persona:
   * - `actor_email` sintético `api-externa.<prefijo>@api.invalid` (dominio reservado `.invalid`).
   * - `request_id` prefijado con `ext:<apiClientId>:` en todos los eventos, incluidos los anidados
   *   de `ConciliacionFacade` (cobros e incidencias).
   * El rol técnico delegado es `ADMINISTRADOR` (mínimo necesario para las operaciones expuestas).
   */
  private buildExternalActor(apiClient: ApiClientRecord): AuthenticatedActor {
    return {
      id: apiClient.creadoPorUsuarioId,
      nombre: `API Externa (${apiClient.nombre})`,
      email: `api-externa.${apiClient.prefijoClave}@api.invalid`,
      rol: 'ADMINISTRADOR',
    };
  }

  private buildExternalContext(apiClient: ApiClientRecord, ctx: RequestContext): RequestContext {
    const prefix = `ext:${apiClient.id}:`;
    const requestId = ctx.requestId ?? null;
    return {
      ...ctx,
      requestId: requestId === null ? `${prefix}${this.newId()}` : requestId.startsWith(prefix) ? requestId : `${prefix}${requestId}`,
    };
  }

  /** La idempotencia de la API externa se aísla por clave API (no por el usuario que la creó). */
  private scopeExternalIdempotencyKey(apiClient: ApiClientRecord, idempotencyKey: string): string {
    const prefix = `ext:${apiClient.id}:`;
    return idempotencyKey.startsWith(prefix) ? idempotencyKey : `${prefix}${idempotencyKey}`;
  }

  async requestExternalClientCancellation(
    apiClient: ApiClientRecord,
    clientId: string,
    input: ExternalCancellationRequest,
    ctx: RequestContext,
    idempotencyKey: string,
  ): Promise<IdempotentResult<ExternalCancellationResponse>> {
    const actor = this.buildExternalActor(apiClient);
    ctx = this.buildExternalContext(apiClient, ctx);
    idempotencyKey = this.scopeExternalIdempotencyKey(apiClient, idempotencyKey);
    const { requestHash, replay } = await this.checkIdempotency<ExternalCancellationResponse>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.EXTERNAL_CANCELLATION,
      actor.id,
      clientId,
      input,
    );
    if (replay !== null) return replay;

    const client = await this.deps.clients.findById(clientId);
    if (client === null) {
      throw new NotFoundError('El cliente solicitado no existe.');
    }

    const fechaBajaEfectiva = parseBusinessDate(input.fechaBajaEfectiva);
    const now = nowUtcIso(this.clock);
    const motivoFull = input.referenciaExterna
      ? `[API ${apiClient.nombre} · Ref ${input.referenciaExterna}] ${input.motivo}`
      : `[API ${apiClient.nombre}] ${input.motivo}`;

    // RB-06: solo un cliente ACTIVO (o con la baja ya solicitada) admite la solicitud de baja externa.
    if (client.cliente.estado !== 'ACTIVO' && client.cliente.estado !== 'BAJA_SOLICITADA') {
      throw new UnprocessableEntityError(
        `El cliente está en estado ${client.cliente.estado} y no admite una solicitud de baja externa.`,
        { details: { rule: 'CLIENT_STATE_INVALID', estado: client.cliente.estado } },
      );
    }

    const cancelRes = await this.deps.governanceRepo.cancelClientSubscriptionsForExternalRequest({
      clienteId: clientId,
      expectedClientVersion: client.cliente.version,
      fechaBajaEfectiva,
      motivo: motivoFull,
      now,
    });
    if (cancelRes === null) {
      const latest = await this.deps.clients.findById(clientId);
      throw versionConflict(latest?.cliente.version ?? client.cliente.version);
    }

    const debt = await this.getExternalClientDebt(clientId);

    await this.publish(actor, AUDIT_ACTIONS.EXTERNAL_API_CANCELLATION_REQUESTED, AUDIT_ENTITIES.CLIENTE, clientId, ctx, {
      before: { estado: client.cliente.estado },
      after: {
        apiClientId: apiClient.id,
        apiClientNombre: apiClient.nombre,
        clientState: cancelRes.clientState,
        cancelledSubscriptionsCount: cancelRes.cancelledSubscriptionsCount,
        pendingDebtMonedaBaseCents: debt.totalDeudaMonedaBaseCents,
        fechaBajaEfectiva,
      },
      motivo: motivoFull,
    });

    const body: ExternalCancellationResponse = {
      clientId,
      clientState: cancelRes.clientState,
      cancelledSubscriptionsCount: cancelRes.cancelledSubscriptionsCount,
      pendingDebtMonedaBaseCents: debt.totalDeudaMonedaBaseCents,
      pendingInvoicesCount: debt.pendingInvoicesCount,
      monedaBase: debt.monedaBase,
      fechaBajaEfectiva,
    };

    await this.saveIdempotency(
      idempotencyKey,
      requestHash,
      IDEMPOTENCY_OPERATIONS.EXTERNAL_CANCELLATION,
      actor.id,
      clientId,
      201,
      body,
    );
    return { body, statusCode: 201, replayed: false };
  }

  async processExternalEvent(
    apiClient: ApiClientRecord,
    input: ExternalEventRequest,
    ctx: RequestContext,
    idempotencyKey: string,
  ): Promise<IdempotentResult<ExternalEventResponse>> {
    const actor = this.buildExternalActor(apiClient);
    ctx = this.buildExternalContext(apiClient, ctx);
    idempotencyKey = this.scopeExternalIdempotencyKey(apiClient, idempotencyKey);
    const { requestHash, replay } = await this.checkIdempotency<ExternalEventResponse>(
      idempotencyKey,
      IDEMPOTENCY_OPERATIONS.EXTERNAL_EVENT,
      actor.id,
      input.tipoEvento,
      input,
    );
    if (replay !== null) return replay;

    let resultado: Record<string, unknown>;
    let entityTipo: string = AUDIT_ENTITIES.SISTEMA;
    let entityId: string | null = null;

    if (input.tipoEvento === 'PAYMENT_NOTIFICATION') {
      const normalized: NormalizedPaymentEvent = {
        origenPago: input.provider,
        referenciaTransaccion: input.referenciaTransaccion,
        referenciaFacturaRecibida: input.referenciaFactura ?? null,
        concepto: input.concepto ?? `Notificación externa ${input.referenciaTransaccion}`,
        ordenanteNombre: input.ibanOrigen ? `IBAN ${input.ibanOrigen}` : `API ${apiClient.nombre}`,
        ordenanteIdFiscal: null,
        fechaCobro: parseBusinessDate(input.fechaCobro),
        importeCents: input.importeCents,
        divisa: input.divisa,
        payloadOrigen: {
          apiClientId: apiClient.id,
          provider: input.provider,
          ibanOrigen: input.ibanOrigen ?? null,
        },
      };

      const ingested = await this.deps.conciliacionFacade.ingestAndProcessPayment(
        actor,
        normalized,
        ctx,
        `ext-pay:${idempotencyKey}`,
      );
      entityTipo = AUDIT_ENTITIES.EVENTO_COBRO;
      entityId = ingested.body.event.id;
      resultado = {
        eventoCobroId: ingested.body.event.id,
        estado: ingested.body.event.estado,
        decision: ingested.body.decision,
        conciliacionesCount: ingested.body.event.conciliaciones.length,
        discrepanciasCount: ingested.body.event.discrepancia === null ? 0 : 1,
      };
    } else if (input.tipoEvento === 'CLIENT_CANCELLATION_NOTICE') {
      const cancelled = await this.requestExternalClientCancellation(
        apiClient,
        input.clienteId,
        {
          fechaBajaEfectiva: input.fechaBajaEfectiva,
          motivo: input.motivo,
          ...(input.referenciaExterna === undefined ? {} : { referenciaExterna: input.referenciaExterna }),
        },
        ctx,
        `ext-cancel:${idempotencyKey}`,
      );
      entityTipo = AUDIT_ENTITIES.CLIENTE;
      entityId = input.clienteId;
      resultado = cancelled.body as unknown as Record<string, unknown>;
    } else {
      // BILLING_DISPUTE_NOTICE -> delega en ConciliacionFacade.createIncident
      const incident = await this.deps.conciliacionFacade.createIncident(
        actor,
        {
          clienteId: input.clienteId,
          facturaId: input.facturaId,
          titulo: `Disputa externa: ${input.motivo.slice(0, 120)}`,
          descripcion: input.descripcion,
          motivo: input.motivo.length >= 5 ? input.motivo : `${input.motivo} (API externa)`,
          prioridad: input.prioridad ?? 'ALTA',
          pausarRecordatorios: input.pausarRecordatorios ?? true,
        },
        ctx,
      );
      entityTipo = AUDIT_ENTITIES.INCIDENCIA_FACTURACION;
      entityId = incident.id;
      resultado = {
        incidenciaId: incident.id,
        estado: incident.estado,
        recordatoriosPausados: incident.recordatoriosPausados,
      };
    }

    await this.publish(actor, AUDIT_ACTIONS.EXTERNAL_API_EVENT_PROCESSED, entityTipo, entityId, ctx, {
      after: {
        apiClientId: apiClient.id,
        apiClientNombre: apiClient.nombre,
        tipoEvento: input.tipoEvento,
        resultado,
      },
    });

    const body: ExternalEventResponse = {
      tipoEvento: input.tipoEvento,
      procesado: true,
      resultado,
    };
    await this.saveIdempotency(
      idempotencyKey,
      requestHash,
      IDEMPOTENCY_OPERATIONS.EXTERNAL_EVENT,
      actor.id,
      entityId,
      201,
      body,
    );
    return { body, statusCode: 201, replayed: false };
  }
}

/** Verifica que la API externa esté habilitada en la configuración global (`503` si está desactivada). */
export async function assertExternalApiEnabled(repo: IGovernanceRepository): Promise<void> {
  const config = await ConfiguracionEmisorCache.getInstance().get(() => repo.getEmitterConfig());
  if (config !== null && !config.parametrosGlobales.apiExternaHabilitada) {
    throw new ServiceUnavailableError('La API externa está deshabilitada temporalmente por configuración global.');
  }
}

/** Valida que exista `Idempotency-Key` en endpoints de escritura de API externa (`400` si falta). */
export function requireExternalIdempotencyKey(key: string | null): string {
  if (key === null) {
    throw new ValidationError('La cabecera Idempotency-Key es obligatoria en operaciones de escritura de la API externa.', {
      details: { issues: [{ path: 'Idempotency-Key', message: 'Cabecera Idempotency-Key obligatoria.' }] },
    });
  }
  return key;
}
