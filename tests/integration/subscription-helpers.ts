import { env } from 'cloudflare:workers';
import { expect } from 'vitest';
import type { ClientDetail } from '../../src/shared/schemas/clients';
import { PlanResponseSchema, type PlanTarifarioPublic } from '../../src/shared/schemas/plans';
import {
  PriceProposalResponseSchema,
  SubscriptionResponseSchema,
  type PriceProposalPublic,
  type SubscriptionDetail,
} from '../../src/shared/schemas/subscriptions';
import { api } from './auth-helpers';
import { addDays, createClient, getClient, linkNewContact, todayBd, uniqueSuffix, type ClientBodyOverrides } from './client-helpers';

export const PLAN_SEED = {
  BASE: '50000000-0000-4000-8000-000000000001',
  ENT: '50000000-0000-4000-8000-000000000002',
  LEG: '50000000-0000-4000-8000-000000000003',
} as const;

export const TIER_SEED = {
  T1: '51000000-0000-4000-8000-000000000001',
  T2: '51000000-0000-4000-8000-000000000002',
  T3: '51000000-0000-4000-8000-000000000003',
  T4: '51000000-0000-4000-8000-000000000004',
} as const;

export const SUB_SEED = {
  NORTE_SOLAR: '52000000-0000-4000-8000-000000000001',
  ALBA: '52000000-0000-4000-8000-000000000002',
  HELVETIA: '52000000-0000-4000-8000-000000000003',
  VIENTO_SUR: '52000000-0000-4000-8000-000000000004',
} as const;

export const PROPOSAL_SEED = { NORTE_SOLAR: '54000000-0000-4000-8000-000000000001' } as const;

export { addDays, todayBd };

/**
 * Cliente ACTIVO listo para facturar (RB-04): alta con la cookie del propietario (un LECTOR queda autoasignado),
 * contacto de facturación activo y transición `PENDIENTE_VALIDACION → ACTIVO`.
 */
export async function createActiveClient(ownerCookie: string, overrides: ClientBodyOverrides = {}): Promise<ClientDetail> {
  const client = await createClient(ownerCookie, overrides);
  await linkNewContact(ownerCookie, client.id, { rol: 'FACTURACION' });
  const current = await getClient(ownerCookie, client.id);
  const response = await api(`/clients/${client.id}/state`, {
    method: 'POST',
    cookie: ownerCookie,
    body: { estado: 'ACTIVO', version: current.version },
  });
  expect(response.status).toBe(200);
  return getClient(ownerCookie, client.id);
}

export interface SubscriptionBodyOverrides {
  planTarifarioId?: string;
  tramoAnualId?: string | null;
  fechaInicio?: string;
  tarifaAcordadaCents?: number;
  divisa?: string;
  estrategiaProrrateo?: 'DIAS_REALES' | 'SIN_PRORRATEO';
  activarInmediatamente?: boolean;
  condicionesPagoDias?: number | null;
  enlaceContrato?: string | null;
}

export function subscriptionBody(clienteId: string, o: SubscriptionBodyOverrides = {}) {
  return {
    clienteId,
    planTarifarioId: o.planTarifarioId ?? PLAN_SEED.BASE,
    fechaInicio: o.fechaInicio ?? todayBd(),
    ...(o.tramoAnualId === undefined ? {} : { tramoAnualId: o.tramoAnualId }),
    ...(o.tarifaAcordadaCents === undefined ? {} : { tarifaAcordadaCents: o.tarifaAcordadaCents }),
    ...(o.divisa === undefined ? {} : { divisa: o.divisa }),
    ...(o.estrategiaProrrateo === undefined ? {} : { estrategiaProrrateo: o.estrategiaProrrateo }),
    ...(o.activarInmediatamente === undefined ? {} : { activarInmediatamente: o.activarInmediatamente }),
    ...(o.condicionesPagoDias === undefined ? {} : { condicionesPagoDias: o.condicionesPagoDias }),
    ...(o.enlaceContrato === undefined ? {} : { enlaceContrato: o.enlaceContrato }),
  };
}

export async function createSubscription(cookie: string, clienteId: string, o: SubscriptionBodyOverrides = {}): Promise<SubscriptionDetail> {
  const response = await api('/subscriptions', { method: 'POST', cookie, body: subscriptionBody(clienteId, o) });
  expect(response.status).toBe(201);
  return SubscriptionResponseSchema.parse(await response.json()).subscription;
}

export async function getSubscription(cookie: string, id: string): Promise<SubscriptionDetail> {
  const response = await api(`/subscriptions/${id}`, { cookie });
  expect(response.status).toBe(200);
  return SubscriptionResponseSchema.parse(await response.json()).subscription;
}

export async function transition(cookie: string, id: string, action: string, body: Record<string, unknown>): Promise<Response> {
  return api(`/subscriptions/${id}/${action}`, { method: 'POST', cookie, body });
}

export async function transitionOk(cookie: string, id: string, action: string, body: Record<string, unknown>): Promise<SubscriptionDetail> {
  const response = await transition(cookie, id, action, body);
  expect(response.status).toBe(200);
  return SubscriptionResponseSchema.parse(await response.json()).subscription;
}

/** Cliente ACTIVO + suscripción ACTIVA (alta inmediata) sobre el plan indicado. */
export async function createActiveSubscription(
  ownerCookie: string,
  o: SubscriptionBodyOverrides = {},
): Promise<{ client: ClientDetail; subscription: SubscriptionDetail }> {
  const client = await createActiveClient(ownerCookie);
  const subscription = await createSubscription(ownerCookie, client.id, { activarInmediatamente: true, ...o });
  expect(subscription.estado).toBe('ACTIVA');
  return { client, subscription };
}

/** Plan tarifario nuevo (código único) creado por el Superadministrador. */
export async function createPlan(
  superCookie: string,
  o: { tarifaEstandarCents?: number; tramos?: Array<Record<string, unknown>>; divisa?: string } = {},
): Promise<PlanTarifarioPublic> {
  const response = await api('/plans', {
    method: 'POST',
    cookie: superCookie,
    body: {
      codigo: `T-${uniqueSuffix()}`.slice(0, 32),
      nombre: `Plan de prueba ${uniqueSuffix()}`,
      tarifaEstandarCents: o.tarifaEstandarCents ?? 20000,
      divisa: o.divisa ?? 'EUR',
      ...(o.tramos === undefined ? {} : { tramos: o.tramos }),
    },
  });
  expect(response.status).toBe(201);
  return PlanResponseSchema.parse(await response.json()).plan;
}

export async function createProposal(cookie: string, subscriptionId: string, body: Record<string, unknown>): Promise<PriceProposalPublic> {
  const response = await api(`/subscriptions/${subscriptionId}/price-proposals`, { method: 'POST', cookie, body });
  expect(response.status).toBe(201);
  return PriceProposalResponseSchema.parse(await response.json()).proposal;
}

export interface SubscriptionRow {
  id: string;
  estado: string;
  fecha_inicio: string;
  tarifa_acordada_cents: number;
  tramo_anual_id: string | null;
  prorrateo_inicial_cents: number;
  conserva_recobro_pendiente: number;
  ultima_revision_tramo_fecha: string | null;
  aviso_reactivacion_emitido_en: string | null;
  version: number;
}

export async function subscriptionRow(id: string): Promise<SubscriptionRow | null> {
  return env.DB.prepare('SELECT * FROM suscripciones WHERE id = ?').bind(id).first<SubscriptionRow>();
}

export interface HistoryRow {
  id: string;
  tramo_anual_id: string | null;
  fecha_inicio_vigencia: string;
  fecha_fin_vigencia: string | null;
  importe_tarifa_cents: number;
  propuesta_ajuste_id: string | null;
}

export async function historyRows(subscriptionId: string): Promise<HistoryRow[]> {
  const { results } = await env.DB.prepare('SELECT * FROM historico_tarifas WHERE suscripcion_id = ? ORDER BY fecha_inicio_vigencia, created_at')
    .bind(subscriptionId)
    .all<HistoryRow>();
  return results;
}

export function yearsAgo(days = 400): string {
  return addDays(todayBd(), -days);
}
