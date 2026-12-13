import {
  ApproveCreditNoteResponseSchema,
  CreditNoteResponseSchema,
  CreditNotesListResponseSchema,
  InvoiceCreditNotesResponseSchema,
  type ApproveAndEmitCreditNoteRequest,
  type ApproveCreditNoteResponse,
  type CreateCreditNoteRequest,
  type CreditNoteDetail,
  type CreditNotesListResponse,
  type EstadoRectificativa,
  type InvoiceCreditNotesResponse,
  type RejectCreditNoteRequest,
} from '../../shared/schemas/credit-notes';
import { apiRequest } from './client';

export interface ListCreditNotesParams {
  estado?: EstadoRectificativa | undefined;
  clienteId?: string | undefined;
  facturaOriginalId?: string | undefined;
  q?: string | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

export async function listCreditNotes(params: ListCreditNotesParams = {}, signal?: AbortSignal): Promise<CreditNotesListResponse> {
  const result = await apiRequest('/credit-notes', {
    schema: CreditNotesListResponseSchema,
    query: {
      estado: params.estado,
      clienteId: params.clienteId,
      facturaOriginalId: params.facturaOriginalId,
      q: params.q,
      limit: params.limit,
      offset: params.offset,
    },
    ...(signal === undefined ? {} : { signal }),
  });
  return result.data;
}

export async function listInvoiceCreditNotes(invoiceId: string, signal?: AbortSignal): Promise<InvoiceCreditNotesResponse> {
  const result = await apiRequest(`/invoices/${invoiceId}/credit-notes`, {
    schema: InvoiceCreditNotesResponseSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  return result.data;
}

export async function getCreditNote(id: string, signal?: AbortSignal): Promise<CreditNoteDetail> {
  const result = await apiRequest(`/credit-notes/${id}`, {
    schema: CreditNoteResponseSchema,
    ...(signal === undefined ? {} : { signal }),
  });
  return result.data.creditNote;
}

export async function requestCreditNote(invoiceId: string, body: CreateCreditNoteRequest): Promise<CreditNoteDetail> {
  const result = await apiRequest(`/invoices/${invoiceId}/credit-notes`, {
    method: 'POST',
    body,
    schema: CreditNoteResponseSchema,
  });
  return result.data.creditNote;
}

export async function approveAndEmitCreditNote(
  id: string,
  body: ApproveAndEmitCreditNoteRequest,
  idempotencyKey: string,
): Promise<ApproveCreditNoteResponse> {
  const result = await apiRequest(`/credit-notes/${id}/approve-and-emit`, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': idempotencyKey },
    schema: ApproveCreditNoteResponseSchema,
  });
  return result.data;
}

export async function rejectCreditNote(id: string, body: RejectCreditNoteRequest): Promise<CreditNoteDetail> {
  const result = await apiRequest(`/credit-notes/${id}/reject`, {
    method: 'POST',
    body,
    schema: CreditNoteResponseSchema,
  });
  return result.data.creditNote;
}
