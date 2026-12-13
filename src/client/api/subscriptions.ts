import {
  PlanResponseSchema,
  PlansListResponseSchema,
  TierResponseSchema,
  type CreatePlanRequest,
  type CreateTierInput,
  type PlanTarifarioPublic,
  type TramoAnualPublic,
  type UpdatePlanRequest,
  type UpdateTierRequest,
} from '../../shared/schemas/plans';
import {
  PriceProposalResponseSchema,
  PriceProposalsListResponseSchema,
  ProrationPreviewResponseSchema,
  SubscriptionResponseSchema,
  SubscriptionsListResponseSchema,
  TierEvaluationResponseSchema,
  TierReviewsListResponseSchema,
  type ActivateSubscriptionRequest,
  type ApprovePriceProposalRequest,
  type CancelSubscriptionRequest,
  type CreatePriceProposalRequest,
  type CreateSubscriptionRequest,
  type FinalizeSubscriptionRequest,
  type PauseSubscriptionRequest,
  type PriceProposalPublic,
  type PriceProposalsListResponse,
  type ProrationPreviewRequest,
  type ProrrateoResultDto,
  type ResumeSubscriptionRequest,
  type SubscriptionDetail,
  type SubscriptionsListResponse,
  type TierEvaluation,
  type TierReviewsListResponse,
  type UpdateSubscriptionRequest,
} from '../../shared/schemas/subscriptions';
import { apiRequest } from './client';

type Query = Record<string, string | number | undefined | null>;
const enc = encodeURIComponent;
const withSignal = (signal?: AbortSignal) => (signal === undefined ? {} : { signal });

/* ------------------------------------------- Planes y tramos ------------------------------------------- */

export async function listPlans(query: Query = {}, signal?: AbortSignal): Promise<PlanTarifarioPublic[]> {
  return (await apiRequest('/plans', { schema: PlansListResponseSchema, query, ...withSignal(signal) })).data.items;
}

export async function createPlan(input: CreatePlanRequest): Promise<PlanTarifarioPublic> {
  return (await apiRequest('/plans', { method: 'POST', body: input, schema: PlanResponseSchema })).data.plan;
}

export async function updatePlan(id: string, input: UpdatePlanRequest): Promise<PlanTarifarioPublic> {
  return (await apiRequest(`/plans/${enc(id)}`, { method: 'PATCH', body: input, schema: PlanResponseSchema })).data.plan;
}

export async function deprecatePlan(id: string, version: number, motivo: string): Promise<PlanTarifarioPublic> {
  return (await apiRequest(`/plans/${enc(id)}/deprecate`, { method: 'POST', body: { version, motivo }, schema: PlanResponseSchema })).data.plan;
}

export async function addTier(planId: string, input: CreateTierInput): Promise<TramoAnualPublic> {
  return (await apiRequest(`/plans/${enc(planId)}/tiers`, { method: 'POST', body: input, schema: TierResponseSchema })).data.tier;
}

export async function updateTier(planId: string, tierId: string, input: UpdateTierRequest): Promise<TramoAnualPublic> {
  return (await apiRequest(`/plans/${enc(planId)}/tiers/${enc(tierId)}`, { method: 'PATCH', body: input, schema: TierResponseSchema })).data.tier;
}

export async function deactivateTier(planId: string, tierId: string, motivo: string): Promise<TramoAnualPublic> {
  return (
    await apiRequest(`/plans/${enc(planId)}/tiers/${enc(tierId)}/deactivate`, { method: 'POST', body: { motivo }, schema: TierResponseSchema })
  ).data.tier;
}

/* -------------------------------------------- Suscripciones -------------------------------------------- */

export async function previewProration(input: ProrationPreviewRequest, signal?: AbortSignal): Promise<ProrrateoResultDto> {
  return (
    await apiRequest('/subscriptions/proration-preview', { method: 'POST', body: input, schema: ProrationPreviewResponseSchema, ...withSignal(signal) })
  ).data.preview;
}

export async function listSubscriptions(query: Query, signal?: AbortSignal): Promise<SubscriptionsListResponse> {
  return (await apiRequest('/subscriptions', { schema: SubscriptionsListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function getSubscription(id: string, signal?: AbortSignal): Promise<SubscriptionDetail> {
  return (await apiRequest(`/subscriptions/${enc(id)}`, { schema: SubscriptionResponseSchema, ...withSignal(signal) })).data.subscription;
}

export async function createSubscription(input: CreateSubscriptionRequest): Promise<SubscriptionDetail> {
  return (await apiRequest('/subscriptions', { method: 'POST', body: input, schema: SubscriptionResponseSchema })).data.subscription;
}

export async function updateSubscription(id: string, input: UpdateSubscriptionRequest): Promise<SubscriptionDetail> {
  return (await apiRequest(`/subscriptions/${enc(id)}`, { method: 'PATCH', body: input, schema: SubscriptionResponseSchema })).data.subscription;
}

type TransitionBody =
  | { action: 'activate'; body: ActivateSubscriptionRequest }
  | { action: 'pause'; body: PauseSubscriptionRequest }
  | { action: 'resume'; body: ResumeSubscriptionRequest }
  | { action: 'cancel'; body: CancelSubscriptionRequest }
  | { action: 'finalize'; body: FinalizeSubscriptionRequest };

export async function transitionSubscription(id: string, t: TransitionBody): Promise<SubscriptionDetail> {
  return (await apiRequest(`/subscriptions/${enc(id)}/${t.action}`, { method: 'POST', body: t.body, schema: SubscriptionResponseSchema })).data
    .subscription;
}

export async function evaluateTier(id: string, volumenFacturacionAnualCents: number): Promise<TierEvaluation> {
  return (
    await apiRequest(`/subscriptions/${enc(id)}/evaluate-tier`, {
      method: 'POST',
      body: { volumenFacturacionAnualCents },
      schema: TierEvaluationResponseSchema,
    })
  ).data.evaluacion;
}

export async function listTierReviews(query: Query, signal?: AbortSignal): Promise<TierReviewsListResponse> {
  return (await apiRequest('/subscriptions/tier-reviews', { schema: TierReviewsListResponseSchema, query, ...withSignal(signal) })).data;
}

/* ----------------------------------------- Propuestas de ajuste ----------------------------------------- */

export async function listPriceProposals(query: Query, signal?: AbortSignal): Promise<PriceProposalsListResponse> {
  return (await apiRequest('/price-proposals', { schema: PriceProposalsListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function createPriceProposal(subscriptionId: string, input: CreatePriceProposalRequest): Promise<PriceProposalPublic> {
  return (
    await apiRequest(`/subscriptions/${enc(subscriptionId)}/price-proposals`, { method: 'POST', body: input, schema: PriceProposalResponseSchema })
  ).data.proposal;
}

export async function approvePriceProposal(id: string, input: ApprovePriceProposalRequest): Promise<PriceProposalPublic> {
  return (await apiRequest(`/price-proposals/${enc(id)}/approve`, { method: 'POST', body: input, schema: PriceProposalResponseSchema })).data.proposal;
}

export async function rejectPriceProposal(id: string, comentariosEvaluacion: string): Promise<PriceProposalPublic> {
  return (
    await apiRequest(`/price-proposals/${enc(id)}/reject`, { method: 'POST', body: { comentariosEvaluacion }, schema: PriceProposalResponseSchema })
  ).data.proposal;
}
