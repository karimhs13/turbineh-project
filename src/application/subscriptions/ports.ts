import type { BusinessDate } from '../../shared/datetime';
import type { PeriodicidadBase } from '../../shared/schemas/plans';
import type { EstadoPropuesta, EstadoSuscripcion, EstrategiaProrrateo, OrigenPropuesta } from '../../shared/schemas/subscriptions';
import type { AccessScopeFilter, UserRef } from '../clients/ports';

/**
 * Puertos del Módulo 3 (Planes, Tramos, Suscripciones, Histórico de tarifas y Propuestas de ajuste).
 * Implementaciones D1/Drizzle en `src/infrastructure/db/repositories/`. Importes en céntimos enteros.
 */

/* ------------------------------------------------------------------------------------------------
 * Planes tarifarios y tramos anuales
 * ---------------------------------------------------------------------------------------------- */

export interface PlanRecord {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  periodicidadBase: PeriodicidadBase;
  tarifaEstandarCents: number;
  divisa: string;
  vigente: boolean;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TierRecord {
  id: string;
  planTarifarioId: string;
  nombre: string;
  umbralMinimoCents: number;
  umbralMaximoCents: number | null;
  tarifaAplicableCents: number;
  orden: number;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PlanChanges = Partial<Pick<PlanRecord, 'nombre' | 'descripcion' | 'periodicidadBase' | 'tarifaEstandarCents' | 'divisa'>>;
export type TierChanges = Partial<Pick<TierRecord, 'nombre' | 'umbralMinimoCents' | 'umbralMaximoCents' | 'tarifaAplicableCents' | 'orden'>>;

export interface IPlanRepository {
  list(filter: { vigente?: boolean | undefined; q?: string | undefined }): Promise<PlanRecord[]>;
  findById(id: string): Promise<PlanRecord | null>;
  /** Tramos (activos e inactivos) de los planes indicados, ordenados por `orden` y umbral. */
  listTiers(planIds: readonly string[]): Promise<TierRecord[]>;
  findTier(tierId: string): Promise<TierRecord | null>;
  /** Nº de suscripciones vivas (`PENDIENTE`, `ACTIVA`, `SUSPENDIDA`) por plan. */
  countLiveSubscriptions(planIds: readonly string[]): Promise<Map<string, number>>;
  /** Alta atómica (`db.batch`) de plan + tramos iniciales. */
  insert(plan: PlanRecord, tiers: readonly TierRecord[]): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_CODE' }>;
  /** `UPDATE … WHERE version = ?` → `null` si no coincide. Nunca toca suscripciones (NFR-33). */
  update(id: string, expectedVersion: number, changes: PlanChanges, now: string): Promise<PlanRecord | null>;
  deprecate(id: string, expectedVersion: number, now: string): Promise<PlanRecord | null>;
  insertTier(tier: TierRecord): Promise<void>;
  updateTier(tierId: string, changes: TierChanges, now: string): Promise<TierRecord | null>;
  /** Desactivación lógica (`activo = 0`) solo si estaba activo; `null` en otro caso. */
  deactivateTier(tierId: string, now: string): Promise<TierRecord | null>;
}

/* ------------------------------------------------------------------------------------------------
 * Suscripciones e histórico de tarifas
 * ---------------------------------------------------------------------------------------------- */

export interface SubscriptionRecord {
  id: string;
  clienteId: string;
  planTarifarioId: string;
  tramoAnualId: string | null;
  responsableUsuarioId: string | null;
  fechaInicio: BusinessDate;
  fechaFin: BusinessDate | null;
  fechaBajaEfectiva: BusinessDate | null;
  fechaPausaInicio: BusinessDate | null;
  fechaReactivacionPrevista: BusinessDate | null;
  motivoPausa: string | null;
  avisoReactivacionEmitidoEn: string | null;
  estado: EstadoSuscripcion;
  motivoEstado: string | null;
  tarifaAcordadaCents: number;
  divisa: string;
  condicionesPagoDias: number | null;
  condicionesPago: string | null;
  estrategiaProrrateo: EstrategiaProrrateo;
  prorrateoInicialCents: number;
  prorrateoDiasFacturados: number;
  prorrateoDiasMes: number;
  prorrateoFormula: string;
  enlaceContrato: string | null;
  conservaRecobroPendiente: boolean;
  ultimaRevisionTramoFecha: BusinessDate | null;
  creadoPorUsuarioId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** Suscripción con los datos de presentación unidos (cliente, plan, tramo, responsable y titular de cartera). */
export interface SubscriptionView extends SubscriptionRecord {
  clienteNombre: string;
  planCodigo: string;
  planNombre: string;
  tramoNombre: string | null;
  responsable: UserRef | null;
  assignedUserId: string | null;
}

export type SubscriptionChanges = Partial<
  Pick<
    SubscriptionRecord,
    | 'estado'
    | 'fechaInicio'
    | 'fechaFin'
    | 'fechaBajaEfectiva'
    | 'fechaPausaInicio'
    | 'fechaReactivacionPrevista'
    | 'motivoPausa'
    | 'avisoReactivacionEmitidoEn'
    | 'motivoEstado'
    | 'conservaRecobroPendiente'
    | 'responsableUsuarioId'
    | 'condicionesPagoDias'
    | 'condicionesPago'
    | 'enlaceContrato'
    | 'estrategiaProrrateo'
    | 'prorrateoInicialCents'
    | 'prorrateoDiasFacturados'
    | 'prorrateoDiasMes'
    | 'prorrateoFormula'
  >
>;

export interface HistoryRecord {
  id: string;
  suscripcionId: string;
  tramoAnualId: string | null;
  fechaInicioVigencia: BusinessDate;
  fechaFinVigencia: BusinessDate | null;
  importeTarifaCents: number;
  divisa: string;
  motivoCambio: string;
  propuestaAjusteId: string | null;
  registradoPorUsuarioId: string;
  createdAt: string;
}

export interface HistoryView extends HistoryRecord {
  tramoNombre: string | null;
  registradoPor: UserRef;
}

export interface SubscriptionListFilter {
  page: number;
  pageSize: number;
  today: BusinessDate;
  clienteId?: string | undefined;
  planTarifarioId?: string | undefined;
  estado?: EstadoSuscripcion | undefined;
  q?: string | undefined;
  reactivacionPendiente?: boolean | undefined;
  activacionFutura?: boolean | undefined;
}

export interface TierReviewFilter {
  page: number;
  pageSize: number;
  /** Fecha límite: elegible si `COALESCE(ultima_revision_tramo_fecha, fecha_inicio) <= cutoff`. */
  cutoff: BusinessDate;
  soloElegibles: boolean;
}

export interface TierReviewRow {
  suscripcionId: string;
  clienteId: string;
  clienteNombre: string;
  assignedUserId: string | null;
  planTarifarioId: string;
  planNombre: string;
  tramoAnualId: string | null;
  tramoNombre: string | null;
  tarifaAcordadaCents: number;
  divisa: string;
  fechaInicio: BusinessDate;
  ultimaRevisionTramoFecha: BusinessDate | null;
  propuestasPendientes: number;
}

export interface UpdateSubscriptionOptions {
  /** Ajusta el inicio del tramo inicial abierto del histórico (sin propuesta) al cambiar `fechaInicio` en PENDIENTE. */
  syncInitialHistoryStart?: BusinessDate;
}

export interface ISubscriptionRepository {
  findById(id: string): Promise<SubscriptionRecord | null>;
  findView(id: string): Promise<SubscriptionView | null>;
  list(filter: SubscriptionListFilter, scope: AccessScopeFilter): Promise<{ items: SubscriptionView[]; total: number }>;
  countReactivationsDue(scope: AccessScopeFilter, today: BusinessDate): Promise<number>;
  /** Alta atómica (`db.batch`) de la suscripción y su primer `HistoricoTarifa`. */
  insertWithInitialHistory(
    record: SubscriptionRecord,
    history: HistoryRecord,
  ): Promise<{ ok: true } | { ok: false; reason: 'DUPLICATE_LIVE_SUBSCRIPTION' }>;
  /** Concurrencia optimista: `null` si `version` no coincide (sin mutaciones parciales). */
  update(
    id: string,
    expectedVersion: number,
    changes: SubscriptionChanges,
    now: string,
    options?: UpdateSubscriptionOptions,
  ): Promise<SubscriptionRecord | null>;
  /**
   * FR-54 idempotente: marca `aviso_reactivacion_emitido_en` en las pausas visibles con reactivación prevista
   * alcanzada que aún no tenían aviso, y devuelve solo las marcadas en esta llamada. Nunca cambia el estado.
   */
  markReactivationNotices(scope: AccessScopeFilter, today: BusinessDate, now: string, subscriptionId?: string): Promise<SubscriptionRecord[]>;
  listHistory(subscriptionId: string): Promise<HistoryView[]>;
  findOpenHistory(subscriptionId: string): Promise<HistoryRecord | null>;
  listTierReviews(filter: TierReviewFilter, scope: AccessScopeFilter): Promise<{ items: TierReviewRow[]; total: number }>;
}

/* ------------------------------------------------------------------------------------------------
 * Propuestas de ajuste
 * ---------------------------------------------------------------------------------------------- */

export interface ProposalRecord {
  id: string;
  suscripcionId: string;
  origen: OrigenPropuesta;
  tramoActualId: string | null;
  tramoPropuestoId: string | null;
  fechaSolicitud: BusinessDate;
  fechaVigenciaAplicacion: BusinessDate;
  importeAnteriorCents: number;
  importePropuestoCents: number;
  diferenciaCents: number;
  divisa: string;
  volumenFacturacionAnualCents: number | null;
  fuenteFacturacion: string | null;
  esRetroactiva: boolean;
  requiereRegularizacion: boolean;
  regularizacionConfirmada: boolean;
  motivo: string;
  estado: EstadoPropuesta;
  solicitadoPorUsuarioId: string;
  evaluadoPorUsuarioId: string | null;
  fechaEvaluacion: string | null;
  comentariosEvaluacion: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProposalView extends ProposalRecord {
  clienteId: string;
  clienteNombre: string;
  planNombre: string;
  tramoActualNombre: string | null;
  tramoPropuestoNombre: string | null;
  solicitadoPor: UserRef;
  evaluadoPor: UserRef | null;
}

export interface ProposalListFilter {
  page: number;
  pageSize: number;
  estado?: EstadoPropuesta | undefined;
  origen?: OrigenPropuesta | undefined;
  suscripcionId?: string | undefined;
  clienteId?: string | undefined;
  soloRetroactivas?: boolean | undefined;
}

/** Aprobación atómica: propuesta + cierre del histórico previo + nuevo histórico + suscripción. */
export interface ApproveProposalCommand {
  proposalId: string;
  subscriptionId: string;
  expectedSubscriptionVersion: number;
  previousHistory: { id: string; fechaFinVigencia: BusinessDate } | null;
  newHistory: HistoryRecord;
  subscriptionChanges: {
    tarifaAcordadaCents: number;
    tramoAnualId: string | null;
    ultimaRevisionTramoFecha?: BusinessDate;
    prorrateo?: Pick<SubscriptionRecord, 'prorrateoInicialCents' | 'prorrateoDiasFacturados' | 'prorrateoDiasMes' | 'prorrateoFormula'>;
  };
  evaluadoPorUsuarioId: string;
  comentariosEvaluacion: string | null;
  regularizacionConfirmada: boolean;
  now: string;
}

export interface IPriceProposalRepository {
  insert(record: ProposalRecord): Promise<void>;
  findById(id: string): Promise<ProposalView | null>;
  list(filter: ProposalListFilter, scope: AccessScopeFilter): Promise<{ items: ProposalView[]; total: number }>;
  listForSubscription(subscriptionId: string): Promise<ProposalView[]>;
  /** `true` si la transacción se aplicó (propuesta seguía PENDIENTE y la versión de la suscripción coincidía). */
  approve(command: ApproveProposalCommand): Promise<boolean>;
  /** Rechaza solo si sigue `PENDIENTE`; `null` en otro caso. */
  reject(id: string, evaluadoPorUsuarioId: string, comentarios: string, now: string): Promise<ProposalRecord | null>;
}

/* ------------------------------------------------------------------------------------------------
 * Resolución de alcance para AuthorizationServiceProxy
 * ---------------------------------------------------------------------------------------------- */

export interface ProposalApprovalFactsRecord {
  proposalId: string;
  clienteId: string;
  solicitadoPorUsuarioId: string;
  diferenciaCents: number;
  importeAnteriorCents: number;
  esRetroactiva: boolean;
}

export interface ISubscriptionScopeResolver {
  /** Cliente propietario de la suscripción; `null` si la suscripción no existe. */
  findSubscriptionClientId(subscriptionId: string): Promise<string | null>;
  /** Datos de la propuesta necesarios para cartera y RB-07; `null` si no existe. */
  findProposalApprovalFacts(proposalId: string): Promise<ProposalApprovalFactsRecord | null>;
}
