import { normalizeTagName } from '../../domain/clients/tag-rules';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, type AuditAction } from '../../domain/security/audit-actions';
import { nowUtcIso, parseBusinessDate } from '../../shared/datetime';
import { ConflictError, NotFoundError, ServiceUnavailableError, UnprocessableEntityError } from '../../shared/errors';
import { rateMicros, rateMicrosToDecimalString } from '../../shared/money';
import type {
  BillingConfigPublic,
  CategoriaFacturaPublic,
  CategoriesListQuery,
  CentroCostePublic,
  ConceptoCatalogoPublic,
  ConceptsListQuery,
  CreateBillingCategoryRequest,
  CreateConceptRequest,
  CreateCostCenterRequest,
  CreateExchangeRateRequest,
  CreateSeriesRequest,
  DeactivateConceptRequest,
  ExchangeRatesListQuery,
  SerieNumeracionPublic,
  SeriesListQuery,
  StatusVersionRequest,
  TasaCambioPublic,
  UpdateBillingCategoryRequest,
  UpdateConceptRequest,
  UpdateCostCenterRequest,
  UpdateSeriesRequest,
} from '../../shared/schemas/billing-catalog';
import { buildPaginationMeta, type PaginationMeta } from '../../shared/schemas/common';
import type { IClientRepository } from '../clients/ports';
import { versionConflict } from '../clients/shared';
import type { IDomainEventBus } from '../events/domain-event';
import type { Clock } from '../security/ports';
import { actorToEventActor, toEventContext, type AuthenticatedActor, type RequestContext } from '../security/types';
import type {
  BillingConfigRecord,
  CategoryRecord,
  ConceptRecord,
  ConceptView,
  CostCenterRecord,
  ExchangeRateView,
  IBillingCategoryRepository,
  IBillingConfigRepository,
  ICatalogRepository,
  ICostCenterRepository,
  IExchangeRateRepository,
  ISeriesRepository,
  SeriesRecord,
} from './ports';

export interface ConceptsPage {
  items: ConceptoCatalogoPublic[];
  pagination: PaginationMeta;
}

export interface ExchangeRatesPage {
  items: TasaCambioPublic[];
  pagination: PaginationMeta;
}

/**
 * Sujeto real del Proxy para la configuración de facturación: `ConfiguracionEmisor` (lectura), `ConceptoCatalogo`,
 * `CategoriaFactura`, `CentroCoste`, `TasaCambioHistorica` y `SerieNumeracion`. No decide permisos ni cartera.
 * Ninguna operación de catálogo modifica documentos ya guardados (NFR-17, NFR-21, NFR-33).
 */
export interface ICatalogManagementService {
  getBillingConfig(): Promise<BillingConfigPublic>;
  listConcepts(query: ConceptsListQuery): Promise<ConceptsPage>;
  createConcept(actor: AuthenticatedActor, input: CreateConceptRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic>;
  updateConcept(actor: AuthenticatedActor, id: string, input: UpdateConceptRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic>;
  deactivateConcept(actor: AuthenticatedActor, id: string, input: DeactivateConceptRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic>;
  reactivateConcept(actor: AuthenticatedActor, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic>;
  listCategories(query: CategoriesListQuery): Promise<CategoriaFacturaPublic[]>;
  createCategory(actor: AuthenticatedActor, input: CreateBillingCategoryRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic>;
  updateCategory(actor: AuthenticatedActor, id: string, input: UpdateBillingCategoryRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic>;
  deactivateCategory(actor: AuthenticatedActor, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic>;
  reactivateCategory(actor: AuthenticatedActor, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic>;
  listCostCenters(clienteId: string): Promise<CentroCostePublic[]>;
  createCostCenter(actor: AuthenticatedActor, clienteId: string, input: CreateCostCenterRequest, ctx: RequestContext): Promise<CentroCostePublic>;
  updateCostCenter(actor: AuthenticatedActor, clienteId: string, id: string, input: UpdateCostCenterRequest, ctx: RequestContext): Promise<CentroCostePublic>;
  deactivateCostCenter(actor: AuthenticatedActor, clienteId: string, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<CentroCostePublic>;
  reactivateCostCenter(actor: AuthenticatedActor, clienteId: string, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<CentroCostePublic>;
  listExchangeRates(query: ExchangeRatesListQuery): Promise<ExchangeRatesPage>;
  createExchangeRate(actor: AuthenticatedActor, input: CreateExchangeRateRequest, ctx: RequestContext): Promise<TasaCambioPublic>;
  listSeries(query: SeriesListQuery): Promise<SerieNumeracionPublic[]>;
  createSeries(actor: AuthenticatedActor, input: CreateSeriesRequest, ctx: RequestContext): Promise<SerieNumeracionPublic>;
  updateSeries(actor: AuthenticatedActor, id: string, input: UpdateSeriesRequest, ctx: RequestContext): Promise<SerieNumeracionPublic>;
}

export const CATALOG_MESSAGES = {
  CONFIG_MISSING: 'La configuración del emisor no está cargada. Ejecute `npm run db:seed:local`.',
  CONCEPT_NOT_FOUND: 'El concepto de catálogo solicitado no existe.',
  CONCEPT_DUPLICATE: 'Ya existe un concepto de catálogo con ese código.',
  CATEGORY_NOT_FOUND: 'La categoría de factura solicitada no existe.',
  CATEGORY_DUPLICATE: 'Ya existe una categoría de factura con ese nombre.',
  CATEGORY_INACTIVE: 'La categoría seleccionada está desactivada.',
  COST_CENTER_NOT_FOUND: 'El centro de coste solicitado no existe para este cliente.',
  COST_CENTER_DUPLICATE_CODE: 'El cliente ya tiene un centro de coste con ese código.',
  COST_CENTER_DUPLICATE_NAME: 'El cliente ya tiene un centro de coste con ese nombre.',
  CLIENT_NOT_FOUND: 'El cliente solicitado no existe.',
  RATE_DUPLICATE: 'Ya existe una tasa registrada para ese par de divisas en esa fecha: el histórico no se edita, registre otra fecha.',
  RATE_SAME_CURRENCY: 'La divisa de origen y la de destino deben ser distintas.',
  SERIES_NOT_FOUND: 'La serie de numeración solicitada no existe.',
  SERIES_DUPLICATE: 'Ya existe una serie con ese año, tipo de documento y prefijo.',
  SERIES_OTHER_ACTIVE: 'Ya hay otra serie activa del mismo tipo de documento para ese año: desactívela antes de activar esta.',
} as const;

export interface CatalogManagementServiceDeps {
  config: IBillingConfigRepository;
  concepts: ICatalogRepository;
  categories: IBillingCategoryRepository;
  costCenters: ICostCenterRepository;
  exchangeRates: IExchangeRateRepository;
  series: ISeriesRepository;
  clients: Pick<IClientRepository, 'findById'>;
  eventBus: IDomainEventBus;
  clock?: Clock;
  idGenerator?: () => string;
}

/* ------------------------------------------------------------------------------------------------
 * Mapeadores a DTO
 * ---------------------------------------------------------------------------------------------- */

export function formatSeriesNumber(prefijo: string, anio: number, numero: number): string {
  return `${prefijo}-${anio}-${String(numero).padStart(6, '0')}`;
}

export function toBillingConfigPublic(c: BillingConfigRecord): BillingConfigPublic {
  return { ...c };
}

export function toConceptPublic(c: ConceptView): ConceptoCatalogoPublic {
  return {
    id: c.id,
    codigo: c.codigo,
    nombre: c.nombre,
    descripcion: c.descripcion,
    precioBaseCents: c.precioBaseCents,
    divisa: c.divisa,
    impuestoDefectoBps: c.impuestoDefectoBps,
    categoriaFacturaId: c.categoriaFacturaId,
    categoriaNombre: c.categoriaNombre,
    activo: c.activo,
    version: c.version,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export function toCategoryPublic(c: CategoryRecord): CategoriaFacturaPublic {
  return { id: c.id, nombre: c.nombre, descripcion: c.descripcion, activa: c.activa, version: c.version, createdAt: c.createdAt, updatedAt: c.updatedAt };
}

export function toCostCenterPublic(c: CostCenterRecord): CentroCostePublic {
  return {
    id: c.id,
    clienteId: c.clienteId,
    codigo: c.codigo,
    nombre: c.nombre,
    descripcion: c.descripcion,
    activo: c.activo,
    version: c.version,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export function toExchangeRatePublic(r: ExchangeRateView): TasaCambioPublic {
  return {
    id: r.id,
    divisaOrigen: r.divisaOrigen,
    divisaDestino: r.divisaDestino,
    tasaMicros: r.tasaMicros,
    tasaDecimal: rateMicrosToDecimalString(rateMicros(r.tasaMicros)),
    fechaRegistro: r.fechaRegistro,
    fuente: r.fuente,
    registradoPor: r.registradoPor,
    createdAt: r.createdAt,
  };
}

export function toSeriesPublic(s: SeriesRecord): SerieNumeracionPublic {
  return {
    id: s.id,
    anio: s.anio,
    tipoDocumento: s.tipoDocumento,
    prefijo: s.prefijo,
    ultimoNumero: s.ultimoNumero,
    siguienteNumero: formatSeriesNumber(s.prefijo, s.anio, s.ultimoNumero + 1),
    activa: s.activa,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

function conceptSnapshot(c: ConceptRecord) {
  return {
    codigo: c.codigo,
    nombre: c.nombre,
    descripcion: c.descripcion,
    precioBaseCents: c.precioBaseCents,
    divisa: c.divisa,
    impuestoDefectoBps: c.impuestoDefectoBps,
    categoriaFacturaId: c.categoriaFacturaId,
    activo: c.activo,
    version: c.version,
  };
}

function categorySnapshot(c: CategoryRecord) {
  return { nombre: c.nombre, descripcion: c.descripcion, activa: c.activa, version: c.version };
}

function costCenterSnapshot(c: CostCenterRecord) {
  return { clienteId: c.clienteId, codigo: c.codigo, nombre: c.nombre, descripcion: c.descripcion, activo: c.activo, version: c.version };
}

function definedEntries<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export class CatalogManagementService implements ICatalogManagementService {
  private readonly clock: Clock;
  private readonly newId: () => string;

  constructor(private readonly deps: CatalogManagementServiceDeps) {
    this.clock = deps.clock ?? (() => new Date());
    this.newId = deps.idGenerator ?? (() => crypto.randomUUID());
  }

  private async publish(
    actor: AuthenticatedActor,
    type: AuditAction,
    entidad: string,
    id: string,
    ctx: RequestContext,
    data: { before?: unknown; after?: unknown; motivo?: string | null },
  ): Promise<void> {
    await this.deps.eventBus.publish({
      type,
      occurredAt: nowUtcIso(this.clock),
      actor: actorToEventActor(actor),
      entity: { tipo: entidad, id },
      ...(data.before === undefined ? {} : { before: data.before }),
      ...(data.after === undefined ? {} : { after: data.after }),
      motivo: data.motivo ?? null,
      context: toEventContext(ctx),
    });
  }

  /* ---------------------------------------- Configuración ---------------------------------------- */

  async getBillingConfig(): Promise<BillingConfigPublic> {
    const config = await this.deps.config.getConfig();
    if (config === null) throw new ServiceUnavailableError(CATALOG_MESSAGES.CONFIG_MISSING);
    return toBillingConfigPublic(config);
  }

  /* ------------------------------------------ Conceptos ------------------------------------------ */

  private async assertCategoryUsable(categoriaFacturaId: string | null | undefined): Promise<void> {
    if (categoriaFacturaId === null || categoriaFacturaId === undefined) return;
    const category = await this.deps.categories.findById(categoriaFacturaId);
    if (category === null) throw new UnprocessableEntityError(CATALOG_MESSAGES.CATEGORY_NOT_FOUND, { details: { rule: 'CATEGORIA_INVALIDA' } });
    if (!category.activa) throw new UnprocessableEntityError(CATALOG_MESSAGES.CATEGORY_INACTIVE, { details: { rule: 'CATEGORIA_INACTIVA' } });
  }

  private async loadConcept(id: string): Promise<ConceptView> {
    const concept = await this.deps.concepts.findById(id);
    if (concept === null) throw new NotFoundError(CATALOG_MESSAGES.CONCEPT_NOT_FOUND);
    return concept;
  }

  private conceptDuplicate(): ConflictError {
    return new ConflictError(CATALOG_MESSAGES.CONCEPT_DUPLICATE, { details: { conflictType: 'DUPLICATE_CONCEPT_CODE' } });
  }

  async listConcepts(query: ConceptsListQuery): Promise<ConceptsPage> {
    const { items, total } = await this.deps.concepts.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search !== undefined && query.search.length > 0 ? query.search : undefined,
      activo: query.activo === undefined ? undefined : query.activo === 'true',
      categoriaId: query.categoriaId,
    });
    return { items: items.map(toConceptPublic), pagination: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  async createConcept(actor: AuthenticatedActor, input: CreateConceptRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic> {
    await this.assertCategoryUsable(input.categoriaFacturaId);
    const now = nowUtcIso(this.clock);
    const record: ConceptRecord = {
      id: this.newId(),
      codigo: input.codigo,
      nombre: input.nombre,
      descripcion: input.descripcion,
      precioBaseCents: input.precioBaseCents,
      divisa: input.divisa,
      impuestoDefectoBps: input.impuestoDefectoBps,
      categoriaFacturaId: input.categoriaFacturaId ?? null,
      activo: true,
      creadoPorUsuarioId: actor.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    const result = await this.deps.concepts.insert(record);
    if (!result.ok) throw this.conceptDuplicate();
    await this.publish(actor, AUDIT_ACTIONS.CATALOG_CONCEPT_CREATED, AUDIT_ENTITIES.CONCEPTO_CATALOGO, record.id, ctx, { after: conceptSnapshot(record) });
    return toConceptPublic(await this.loadConcept(record.id));
  }

  async updateConcept(actor: AuthenticatedActor, id: string, input: UpdateConceptRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic> {
    const current = await this.loadConcept(id);
    if (current.version !== input.version) throw versionConflict(current.version);
    if (input.categoriaFacturaId !== current.categoriaFacturaId) await this.assertCategoryUsable(input.categoriaFacturaId);
    const { version: _version, ...rest } = input;
    const updated = await this.deps.concepts.update(id, input.version, definedEntries(rest), nowUtcIso(this.clock));
    if (updated === 'DUPLICATE_CODE') throw this.conceptDuplicate();
    if (updated === null) throw versionConflict((await this.loadConcept(id)).version);
    await this.publish(actor, AUDIT_ACTIONS.CATALOG_CONCEPT_UPDATED, AUDIT_ENTITIES.CONCEPTO_CATALOGO, id, ctx, {
      before: conceptSnapshot(current),
      after: conceptSnapshot(updated),
    });
    return toConceptPublic(await this.loadConcept(id));
  }

  private async setConceptActive(
    actor: AuthenticatedActor,
    id: string,
    version: number,
    activo: boolean,
    motivo: string | null,
    ctx: RequestContext,
  ): Promise<ConceptoCatalogoPublic> {
    const current = await this.loadConcept(id);
    if (current.version !== version) throw versionConflict(current.version);
    if (current.activo === activo) {
      throw new UnprocessableEntityError(activo ? 'El concepto ya está activo.' : 'El concepto ya está desactivado.', {
        details: { rule: 'ESTADO_SIN_CAMBIO' },
      });
    }
    const updated = await this.deps.concepts.setActive(id, version, activo, nowUtcIso(this.clock));
    if (updated === null) throw versionConflict((await this.loadConcept(id)).version);
    await this.publish(
      actor,
      activo ? AUDIT_ACTIONS.CATALOG_CONCEPT_REACTIVATED : AUDIT_ACTIONS.CATALOG_CONCEPT_DEACTIVATED,
      AUDIT_ENTITIES.CONCEPTO_CATALOGO,
      id,
      ctx,
      { before: conceptSnapshot(current), after: conceptSnapshot(updated), motivo },
    );
    return toConceptPublic(await this.loadConcept(id));
  }

  deactivateConcept(actor: AuthenticatedActor, id: string, input: DeactivateConceptRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic> {
    return this.setConceptActive(actor, id, input.version, false, input.motivo, ctx);
  }

  reactivateConcept(actor: AuthenticatedActor, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<ConceptoCatalogoPublic> {
    return this.setConceptActive(actor, id, input.version, true, null, ctx);
  }

  /* ----------------------------------------- Categorías ----------------------------------------- */

  private async loadCategory(id: string): Promise<CategoryRecord> {
    const category = await this.deps.categories.findById(id);
    if (category === null) throw new NotFoundError(CATALOG_MESSAGES.CATEGORY_NOT_FOUND);
    return category;
  }

  private categoryDuplicate(): ConflictError {
    return new ConflictError(CATALOG_MESSAGES.CATEGORY_DUPLICATE, { details: { conflictType: 'DUPLICATE_CATEGORY_NAME' } });
  }

  async listCategories(query: CategoriesListQuery): Promise<CategoriaFacturaPublic[]> {
    const items = await this.deps.categories.list({ activa: query.activa === undefined ? undefined : query.activa === 'true' });
    return items.map(toCategoryPublic);
  }

  async createCategory(actor: AuthenticatedActor, input: CreateBillingCategoryRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic> {
    const now = nowUtcIso(this.clock);
    const record: CategoryRecord = {
      id: this.newId(),
      nombre: input.nombre,
      nombreNormalizado: normalizeTagName(input.nombre),
      descripcion: input.descripcion ?? null,
      activa: true,
      creadoPorUsuarioId: actor.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    const result = await this.deps.categories.insert(record);
    if (!result.ok) throw this.categoryDuplicate();
    await this.publish(actor, AUDIT_ACTIONS.BILLING_CATEGORY_CREATED, AUDIT_ENTITIES.CATEGORIA_FACTURA, record.id, ctx, { after: categorySnapshot(record) });
    return toCategoryPublic(record);
  }

  async updateCategory(actor: AuthenticatedActor, id: string, input: UpdateBillingCategoryRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic> {
    const current = await this.loadCategory(id);
    if (current.version !== input.version) throw versionConflict(current.version);
    const changes = definedEntries({
      nombre: input.nombre,
      nombreNormalizado: input.nombre === undefined ? undefined : normalizeTagName(input.nombre),
      descripcion: input.descripcion,
    });
    const updated = await this.deps.categories.update(id, input.version, changes, nowUtcIso(this.clock));
    if (updated === 'DUPLICATE_NAME') throw this.categoryDuplicate();
    if (updated === null) throw versionConflict((await this.loadCategory(id)).version);
    // NFR-17: las facturas emitidas conservan su `categoria_nombre_snapshot`; aquí solo cambia el catálogo.
    await this.publish(actor, AUDIT_ACTIONS.BILLING_CATEGORY_UPDATED, AUDIT_ENTITIES.CATEGORIA_FACTURA, id, ctx, {
      before: categorySnapshot(current),
      after: categorySnapshot(updated),
    });
    return toCategoryPublic(updated);
  }

  private async setCategoryActive(actor: AuthenticatedActor, id: string, version: number, activa: boolean, ctx: RequestContext): Promise<CategoriaFacturaPublic> {
    const current = await this.loadCategory(id);
    if (current.version !== version) throw versionConflict(current.version);
    if (current.activa === activa) {
      throw new UnprocessableEntityError(activa ? 'La categoría ya está activa.' : 'La categoría ya está desactivada.', {
        details: { rule: 'ESTADO_SIN_CAMBIO' },
      });
    }
    const updated = await this.deps.categories.setActive(id, version, activa, nowUtcIso(this.clock));
    if (updated === null) throw versionConflict((await this.loadCategory(id)).version);
    await this.publish(
      actor,
      activa ? AUDIT_ACTIONS.BILLING_CATEGORY_REACTIVATED : AUDIT_ACTIONS.BILLING_CATEGORY_DEACTIVATED,
      AUDIT_ENTITIES.CATEGORIA_FACTURA,
      id,
      ctx,
      { before: categorySnapshot(current), after: categorySnapshot(updated) },
    );
    return toCategoryPublic(updated);
  }

  deactivateCategory(actor: AuthenticatedActor, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic> {
    return this.setCategoryActive(actor, id, input.version, false, ctx);
  }

  reactivateCategory(actor: AuthenticatedActor, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<CategoriaFacturaPublic> {
    return this.setCategoryActive(actor, id, input.version, true, ctx);
  }

  /* --------------------------------------- Centros de coste --------------------------------------- */

  private async assertClientExists(clienteId: string): Promise<void> {
    if ((await this.deps.clients.findById(clienteId)) === null) throw new NotFoundError(CATALOG_MESSAGES.CLIENT_NOT_FOUND);
  }

  private async loadCostCenter(clienteId: string, id: string): Promise<CostCenterRecord> {
    const record = await this.deps.costCenters.findById(id);
    if (record === null || record.clienteId !== clienteId) throw new NotFoundError(CATALOG_MESSAGES.COST_CENTER_NOT_FOUND);
    return record;
  }

  private costCenterDuplicate(reason: 'DUPLICATE_CODE' | 'DUPLICATE_NAME'): ConflictError {
    return new ConflictError(reason === 'DUPLICATE_CODE' ? CATALOG_MESSAGES.COST_CENTER_DUPLICATE_CODE : CATALOG_MESSAGES.COST_CENTER_DUPLICATE_NAME, {
      details: { conflictType: reason === 'DUPLICATE_CODE' ? 'DUPLICATE_COST_CENTER_CODE' : 'DUPLICATE_COST_CENTER_NAME' },
    });
  }

  async listCostCenters(clienteId: string): Promise<CentroCostePublic[]> {
    await this.assertClientExists(clienteId);
    return (await this.deps.costCenters.listForClient(clienteId)).map(toCostCenterPublic);
  }

  async createCostCenter(actor: AuthenticatedActor, clienteId: string, input: CreateCostCenterRequest, ctx: RequestContext): Promise<CentroCostePublic> {
    await this.assertClientExists(clienteId);
    const now = nowUtcIso(this.clock);
    const record: CostCenterRecord = {
      id: this.newId(),
      clienteId,
      codigo: input.codigo,
      nombre: input.nombre,
      nombreNormalizado: normalizeTagName(input.nombre),
      descripcion: input.descripcion ?? null,
      activo: true,
      creadoPorUsuarioId: actor.id,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    const result = await this.deps.costCenters.insert(record);
    if (!result.ok) throw this.costCenterDuplicate(result.reason);
    await this.publish(actor, AUDIT_ACTIONS.COST_CENTER_CREATED, AUDIT_ENTITIES.CENTRO_COSTE, record.id, ctx, { after: costCenterSnapshot(record) });
    return toCostCenterPublic(record);
  }

  async updateCostCenter(
    actor: AuthenticatedActor,
    clienteId: string,
    id: string,
    input: UpdateCostCenterRequest,
    ctx: RequestContext,
  ): Promise<CentroCostePublic> {
    const current = await this.loadCostCenter(clienteId, id);
    if (current.version !== input.version) throw versionConflict(current.version);
    const changes = definedEntries({
      codigo: input.codigo,
      nombre: input.nombre,
      nombreNormalizado: input.nombre === undefined ? undefined : normalizeTagName(input.nombre),
      descripcion: input.descripcion,
    });
    const updated = await this.deps.costCenters.update(id, input.version, changes, nowUtcIso(this.clock));
    if (updated === 'DUPLICATE_CODE' || updated === 'DUPLICATE_NAME') throw this.costCenterDuplicate(updated);
    if (updated === null) throw versionConflict((await this.loadCostCenter(clienteId, id)).version);
    await this.publish(actor, AUDIT_ACTIONS.COST_CENTER_UPDATED, AUDIT_ENTITIES.CENTRO_COSTE, id, ctx, {
      before: costCenterSnapshot(current),
      after: costCenterSnapshot(updated),
    });
    return toCostCenterPublic(updated);
  }

  private async setCostCenterActive(
    actor: AuthenticatedActor,
    clienteId: string,
    id: string,
    version: number,
    activo: boolean,
    ctx: RequestContext,
  ): Promise<CentroCostePublic> {
    const current = await this.loadCostCenter(clienteId, id);
    if (current.version !== version) throw versionConflict(current.version);
    if (current.activo === activo) {
      throw new UnprocessableEntityError(activo ? 'El centro de coste ya está activo.' : 'El centro de coste ya está desactivado.', {
        details: { rule: 'ESTADO_SIN_CAMBIO' },
      });
    }
    const updated = await this.deps.costCenters.setActive(id, version, activo, nowUtcIso(this.clock));
    if (updated === null) throw versionConflict((await this.loadCostCenter(clienteId, id)).version);
    await this.publish(
      actor,
      activo ? AUDIT_ACTIONS.COST_CENTER_REACTIVATED : AUDIT_ACTIONS.COST_CENTER_DEACTIVATED,
      AUDIT_ENTITIES.CENTRO_COSTE,
      id,
      ctx,
      { before: costCenterSnapshot(current), after: costCenterSnapshot(updated) },
    );
    return toCostCenterPublic(updated);
  }

  deactivateCostCenter(actor: AuthenticatedActor, clienteId: string, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<CentroCostePublic> {
    return this.setCostCenterActive(actor, clienteId, id, input.version, false, ctx);
  }

  reactivateCostCenter(actor: AuthenticatedActor, clienteId: string, id: string, input: StatusVersionRequest, ctx: RequestContext): Promise<CentroCostePublic> {
    return this.setCostCenterActive(actor, clienteId, id, input.version, true, ctx);
  }

  /* --------------------------------------- Tasas de cambio --------------------------------------- */

  async listExchangeRates(query: ExchangeRatesListQuery): Promise<ExchangeRatesPage> {
    const { items, total } = await this.deps.exchangeRates.list({
      page: query.page,
      pageSize: query.pageSize,
      divisaOrigen: query.divisaOrigen,
      divisaDestino: query.divisaDestino,
    });
    return { items: items.map(toExchangeRatePublic), pagination: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  async createExchangeRate(actor: AuthenticatedActor, input: CreateExchangeRateRequest, ctx: RequestContext): Promise<TasaCambioPublic> {
    if (input.divisaOrigen === input.divisaDestino) {
      throw new UnprocessableEntityError(CATALOG_MESSAGES.RATE_SAME_CURRENCY, { details: { rule: 'MISMA_DIVISA' } });
    }
    const now = nowUtcIso(this.clock);
    const record = {
      id: this.newId(),
      divisaOrigen: input.divisaOrigen,
      divisaDestino: input.divisaDestino,
      tasaMicros: rateMicros(input.tasaMicros),
      fechaRegistro: parseBusinessDate(input.fechaRegistro),
      fuente: input.fuente ?? null,
      registradoPorUsuarioId: actor.id,
      createdAt: now,
    };
    const result = await this.deps.exchangeRates.insert(record);
    if (!result.ok) throw new ConflictError(CATALOG_MESSAGES.RATE_DUPLICATE, { details: { conflictType: 'DUPLICATE_EXCHANGE_RATE' } });
    await this.publish(actor, AUDIT_ACTIONS.EXCHANGE_RATE_CREATED, AUDIT_ENTITIES.TASA_CAMBIO_HISTORICA, record.id, ctx, {
      after: { ...record, tasaDecimal: rateMicrosToDecimalString(record.tasaMicros) },
    });
    const view = await this.deps.exchangeRates.findById(record.id);
    if (view === null) throw new NotFoundError('La tasa de cambio registrada no se encuentra.');
    return toExchangeRatePublic(view);
  }

  /* ------------------------------------------- Series ------------------------------------------- */

  async listSeries(query: SeriesListQuery): Promise<SerieNumeracionPublic[]> {
    const items = await this.deps.series.list({
      anio: query.anio,
      tipoDocumento: query.tipoDocumento,
      activa: query.activa === undefined ? undefined : query.activa === 'true',
    });
    return items.map(toSeriesPublic);
  }

  /**
   * Alta de serie (solo Superadministrador vía Proxy). Se garantiza una única serie activa por tipo y año para
   * que la numeración por defecto sea inequívoca: si ya existe otra activa, la nueva nace desactivada.
   */
  async createSeries(actor: AuthenticatedActor, input: CreateSeriesRequest, ctx: RequestContext): Promise<SerieNumeracionPublic> {
    const otraActiva = await this.deps.series.findActive(input.tipoDocumento, input.anio);
    const now = nowUtcIso(this.clock);
    const record: SeriesRecord = {
      id: this.newId(),
      anio: input.anio,
      tipoDocumento: input.tipoDocumento,
      prefijo: input.prefijo,
      ultimoNumero: 0,
      activa: otraActiva === null,
      createdAt: now,
      updatedAt: now,
    };
    const result = await this.deps.series.insert(record);
    if (!result.ok) throw new ConflictError(CATALOG_MESSAGES.SERIES_DUPLICATE, { details: { conflictType: 'DUPLICATE_SERIES' } });
    await this.publish(actor, AUDIT_ACTIONS.NUMBERING_SERIES_CREATED, AUDIT_ENTITIES.SERIE_NUMERACION, record.id, ctx, {
      after: { anio: record.anio, tipoDocumento: record.tipoDocumento, prefijo: record.prefijo, ultimoNumero: 0, activa: record.activa },
    });
    return toSeriesPublic(record);
  }

  async updateSeries(actor: AuthenticatedActor, id: string, input: UpdateSeriesRequest, ctx: RequestContext): Promise<SerieNumeracionPublic> {
    const current = await this.deps.series.findById(id);
    if (current === null) throw new NotFoundError(CATALOG_MESSAGES.SERIES_NOT_FOUND);
    if (current.activa === input.activa) {
      throw new UnprocessableEntityError(input.activa ? 'La serie ya está activa.' : 'La serie ya está desactivada.', {
        details: { rule: 'ESTADO_SIN_CAMBIO' },
      });
    }
    if (input.activa) {
      const otra = await this.deps.series.findActive(current.tipoDocumento, current.anio);
      if (otra !== null && otra.id !== id) {
        throw new UnprocessableEntityError(CATALOG_MESSAGES.SERIES_OTHER_ACTIVE, { details: { rule: 'SERIE_ACTIVA_UNICA', serieActivaId: otra.id } });
      }
    }
    const updated = await this.deps.series.setActive(id, input.activa, nowUtcIso(this.clock));
    if (updated === null) throw new NotFoundError(CATALOG_MESSAGES.SERIES_NOT_FOUND);
    await this.publish(actor, AUDIT_ACTIONS.NUMBERING_SERIES_UPDATED, AUDIT_ENTITIES.SERIE_NUMERACION, id, ctx, {
      before: { activa: current.activa, ultimoNumero: current.ultimoNumero },
      after: { activa: updated.activa, ultimoNumero: updated.ultimoNumero },
    });
    return toSeriesPublic(updated);
  }
}
