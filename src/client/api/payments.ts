import {
  BadDebtCaseResponseSchema,
  BadDebtCasesListResponseSchema,
  IncidentResponseSchema,
  IncidentsListResponseSchema,
  IngestPaymentResponseSchema,
  InvoicePaymentSummaryDtoSchema,
  PaymentEventResponseSchema,
  PaymentEventsListResponseSchema,
  RevertReconciliationResponseSchema,
  type ApproveBadDebtCaseInput,
  type BadDebtCaseDto,
  type BadDebtCasesListResponse,
  type CreateBadDebtCaseInput,
  type CreateIncidentInput,
  type IncidentDto,
  type IncidentsListResponse,
  type IngestPaymentResponse,
  type InvoicePaymentSummaryDto,
  type ManualReconcilePaymentInput,
  type PaymentEventDetailDto,
  type PaymentEventsListResponse,
  type RejectBadDebtCaseInput,
  type ResolveIncidentInput,
  type RevertReconciliationInput,
  type RevertReconciliationResponse,
  type SimulatePaymentEventInput,
  type ToggleIncidentRemindersPauseInput,
  type UpdateIncidentInput,
} from '../../shared/schemas/payments';
import { apiRequest } from './client';

/** Cliente HTTP tipado del Módulo 5 — Pagos, Conciliación, Incidencias e Incobrables (`SLICE-09`). */

export async function listPaymentEvents(
  query: {
    page?: number;
    pageSize?: number;
    estado?: string;
    origenPago?: string;
    enrutamientoAlerta?: string;
    tipoDiscrepancia?: string;
    q?: string;
  } = {},
): Promise<PaymentEventsListResponse> {
  const { data } = await apiRequest('/payments/events', {
    schema: PaymentEventsListResponseSchema,
    query,
  });
  return data;
}

export async function getPaymentEvent(id: string): Promise<PaymentEventDetailDto> {
  const { data } = await apiRequest(`/payments/events/${encodeURIComponent(id)}`, {
    schema: PaymentEventResponseSchema,
  });
  return data.event;
}

export async function simulatePaymentEvent(
  input: SimulatePaymentEventInput,
  idempotencyKey?: string,
): Promise<IngestPaymentResponse> {
  const { data } = await apiRequest('/payments/events/simulate', {
    method: 'POST',
    body: input,
    schema: IngestPaymentResponseSchema,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  });
  return data;
}

export async function reconcilePaymentManually(
  eventId: string,
  input: ManualReconcilePaymentInput,
  idempotencyKey?: string,
): Promise<PaymentEventDetailDto> {
  const { data } = await apiRequest(`/payments/events/${encodeURIComponent(eventId)}/reconcile`, {
    method: 'POST',
    body: input,
    schema: PaymentEventResponseSchema,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  });
  return data.event;
}

export async function revertPaymentReconciliation(
  reconciliationId: string,
  input: RevertReconciliationInput,
  idempotencyKey?: string,
): Promise<RevertReconciliationResponse> {
  const { data } = await apiRequest(`/payments/reconciliations/${encodeURIComponent(reconciliationId)}/revert`, {
    method: 'POST',
    body: input,
    schema: RevertReconciliationResponseSchema,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  });
  return data;
}

export async function getInvoicePaymentSummary(facturaId: string): Promise<InvoicePaymentSummaryDto> {
  const { data } = await apiRequest(`/payments/invoices/${encodeURIComponent(facturaId)}`, {
    schema: InvoicePaymentSummaryDtoSchema,
  });
  return data;
}

/* ---------------------------------------- Incidencias ---------------------------------------- */

export async function listIncidents(
  query: {
    page?: number;
    pageSize?: number;
    estado?: string;
    prioridad?: string;
    origen?: string;
    clienteId?: string;
    facturaId?: string;
    recordatoriosPausados?: string;
    q?: string;
  } = {},
): Promise<IncidentsListResponse> {
  const { data } = await apiRequest('/incidents', {
    schema: IncidentsListResponseSchema,
    query,
  });
  return data;
}

export async function createIncident(input: CreateIncidentInput): Promise<IncidentDto> {
  const { data } = await apiRequest('/incidents', {
    method: 'POST',
    body: input,
    schema: IncidentResponseSchema,
  });
  return data.incident;
}

export async function updateIncident(id: string, input: UpdateIncidentInput): Promise<IncidentDto> {
  const { data } = await apiRequest(`/incidents/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: input,
    schema: IncidentResponseSchema,
  });
  return data.incident;
}

export async function toggleIncidentRemindersPause(
  id: string,
  input: ToggleIncidentRemindersPauseInput,
): Promise<IncidentDto> {
  const { data } = await apiRequest(`/incidents/${encodeURIComponent(id)}/reminders-pause`, {
    method: 'POST',
    body: input,
    schema: IncidentResponseSchema,
  });
  return data.incident;
}

export async function resolveIncident(id: string, input: ResolveIncidentInput): Promise<IncidentDto> {
  const { data } = await apiRequest(`/incidents/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
    body: input,
    schema: IncidentResponseSchema,
  });
  return data.incident;
}

/* ---------------------------------- Expedientes incobrables ---------------------------------- */

export async function listBadDebtCases(
  query: {
    page?: number;
    pageSize?: number;
    estado?: string;
    clienteId?: string;
    facturaId?: string;
    q?: string;
  } = {},
): Promise<BadDebtCasesListResponse> {
  const { data } = await apiRequest('/bad-debt-cases', {
    schema: BadDebtCasesListResponseSchema,
    query,
  });
  return data;
}

export async function createBadDebtCase(input: CreateBadDebtCaseInput): Promise<BadDebtCaseDto> {
  const { data } = await apiRequest('/bad-debt-cases', {
    method: 'POST',
    body: input,
    schema: BadDebtCaseResponseSchema,
  });
  return data.badDebtCase;
}

export async function approveBadDebtCase(
  id: string,
  input: ApproveBadDebtCaseInput,
  idempotencyKey?: string,
): Promise<BadDebtCaseDto> {
  const { data } = await apiRequest(`/bad-debt-cases/${encodeURIComponent(id)}/approve`, {
    method: 'POST',
    body: input,
    schema: BadDebtCaseResponseSchema,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  });
  return data.badDebtCase;
}

export async function rejectBadDebtCase(id: string, input: RejectBadDebtCaseInput): Promise<BadDebtCaseDto> {
  const { data } = await apiRequest(`/bad-debt-cases/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
    body: input,
    schema: BadDebtCaseResponseSchema,
  });
  return data.badDebtCase;
}
