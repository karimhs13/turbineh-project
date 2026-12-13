import {
  BillingConfigResponseSchema,
  CategoriesListResponseSchema,
  CategoryResponseSchema,
  ConceptResponseSchema,
  ConceptsListResponseSchema,
  CostCenterResponseSchema,
  CostCentersListResponseSchema,
  ExchangeRateResponseSchema,
  ExchangeRatesListResponseSchema,
  SeriesListResponseSchema,
  SeriesResponseSchema,
  type BillingConfigPublic,
  type CategoriaFacturaPublic,
  type CentroCostePublic,
  type ConceptoCatalogoPublic,
  type ConceptsListResponse,
  type CreateBillingCategoryRequest,
  type CreateConceptRequest,
  type CreateCostCenterRequest,
  type CreateExchangeRateRequest,
  type CreateSeriesRequest,
  type ExchangeRatesListResponse,
  type SerieNumeracionPublic,
  type TasaCambioPublic,
  type UpdateBillingCategoryRequest,
  type UpdateConceptRequest,
  type UpdateCostCenterRequest,
} from '../../shared/schemas/billing-catalog';
import {
  DeleteInvoiceResponseSchema,
  EmissionPreviewResponseSchema,
  EmitInvoiceResponseSchema,
  InvoiceResponseSchema,
  InvoicesListResponseSchema,
  type CreateInvoiceRequest,
  type EmissionPreviewDto,
  type EmitInvoiceResponse,
  type InvoiceDetail,
  type InvoicesListResponse,
  type UpdateInvoiceRequest,
} from '../../shared/schemas/invoices';
import {
  QuoteResponseSchema,
  QuotesListResponseSchema,
  type CreateQuoteRequest,
  type QuoteDetail,
  type QuotesListResponse,
  type UpdateQuoteRequest,
} from '../../shared/schemas/quotes';
import { apiRequest } from './client';

type Query = Record<string, string | number | undefined | null>;
const enc = encodeURIComponent;
const withSignal = (signal?: AbortSignal) => (signal === undefined ? {} : { signal });

/* -------------------------------------- Configuración y catálogo -------------------------------------- */

export async function getBillingConfig(signal?: AbortSignal): Promise<BillingConfigPublic> {
  return (await apiRequest('/billing/config', { schema: BillingConfigResponseSchema, ...withSignal(signal) })).data.config;
}

export async function listConcepts(query: Query = {}, signal?: AbortSignal): Promise<ConceptsListResponse> {
  return (await apiRequest('/catalog/concepts', { schema: ConceptsListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function createConcept(input: CreateConceptRequest): Promise<ConceptoCatalogoPublic> {
  return (await apiRequest('/catalog/concepts', { method: 'POST', body: input, schema: ConceptResponseSchema })).data.concept;
}

export async function updateConcept(id: string, input: UpdateConceptRequest): Promise<ConceptoCatalogoPublic> {
  return (await apiRequest(`/catalog/concepts/${enc(id)}`, { method: 'PATCH', body: input, schema: ConceptResponseSchema })).data.concept;
}

export async function setConceptActive(id: string, activo: boolean, version: number, motivo?: string): Promise<ConceptoCatalogoPublic> {
  return (
    await apiRequest(`/catalog/concepts/${enc(id)}/${activo ? 'reactivate' : 'deactivate'}`, {
      method: 'POST',
      body: activo ? { version } : { version, motivo },
      schema: ConceptResponseSchema,
    })
  ).data.concept;
}

export async function listCategories(query: Query = {}, signal?: AbortSignal): Promise<CategoriaFacturaPublic[]> {
  return (await apiRequest('/billing/categories', { schema: CategoriesListResponseSchema, query, ...withSignal(signal) })).data.items;
}

export async function createCategory(input: CreateBillingCategoryRequest): Promise<CategoriaFacturaPublic> {
  return (await apiRequest('/billing/categories', { method: 'POST', body: input, schema: CategoryResponseSchema })).data.category;
}

export async function updateCategory(id: string, input: UpdateBillingCategoryRequest): Promise<CategoriaFacturaPublic> {
  return (await apiRequest(`/billing/categories/${enc(id)}`, { method: 'PATCH', body: input, schema: CategoryResponseSchema })).data.category;
}

export async function setCategoryActive(id: string, activa: boolean, version: number): Promise<CategoriaFacturaPublic> {
  return (
    await apiRequest(`/billing/categories/${enc(id)}/${activa ? 'reactivate' : 'deactivate'}`, { method: 'POST', body: { version }, schema: CategoryResponseSchema })
  ).data.category;
}

export async function listExchangeRates(query: Query = {}, signal?: AbortSignal): Promise<ExchangeRatesListResponse> {
  return (await apiRequest('/billing/exchange-rates', { schema: ExchangeRatesListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function createExchangeRate(input: CreateExchangeRateRequest): Promise<TasaCambioPublic> {
  return (await apiRequest('/billing/exchange-rates', { method: 'POST', body: input, schema: ExchangeRateResponseSchema })).data.exchangeRate;
}

export async function listSeries(query: Query = {}, signal?: AbortSignal): Promise<SerieNumeracionPublic[]> {
  return (await apiRequest('/billing/series', { schema: SeriesListResponseSchema, query, ...withSignal(signal) })).data.items;
}

export async function createSeries(input: CreateSeriesRequest): Promise<SerieNumeracionPublic> {
  return (await apiRequest('/billing/series', { method: 'POST', body: input, schema: SeriesResponseSchema })).data.series;
}

export async function setSeriesActive(id: string, activa: boolean): Promise<SerieNumeracionPublic> {
  return (await apiRequest(`/billing/series/${enc(id)}`, { method: 'PATCH', body: { activa }, schema: SeriesResponseSchema })).data.series;
}

/* ------------------------------------------ Centros de coste ------------------------------------------ */

export async function listCostCenters(clientId: string, signal?: AbortSignal): Promise<CentroCostePublic[]> {
  return (await apiRequest(`/clients/${enc(clientId)}/cost-centers`, { schema: CostCentersListResponseSchema, ...withSignal(signal) })).data.items;
}

export async function createCostCenter(clientId: string, input: CreateCostCenterRequest): Promise<CentroCostePublic> {
  return (await apiRequest(`/clients/${enc(clientId)}/cost-centers`, { method: 'POST', body: input, schema: CostCenterResponseSchema })).data.costCenter;
}

export async function updateCostCenter(clientId: string, id: string, input: UpdateCostCenterRequest): Promise<CentroCostePublic> {
  return (await apiRequest(`/clients/${enc(clientId)}/cost-centers/${enc(id)}`, { method: 'PATCH', body: input, schema: CostCenterResponseSchema })).data
    .costCenter;
}

export async function setCostCenterActive(clientId: string, id: string, activo: boolean, version: number): Promise<CentroCostePublic> {
  return (
    await apiRequest(`/clients/${enc(clientId)}/cost-centers/${enc(id)}/${activo ? 'reactivate' : 'deactivate'}`, {
      method: 'POST',
      body: { version },
      schema: CostCenterResponseSchema,
    })
  ).data.costCenter;
}

/* -------------------------------------------- Presupuestos -------------------------------------------- */

export async function listQuotes(query: Query, signal?: AbortSignal): Promise<QuotesListResponse> {
  return (await apiRequest('/quotes', { schema: QuotesListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function getQuote(id: string, signal?: AbortSignal): Promise<QuoteDetail> {
  return (await apiRequest(`/quotes/${enc(id)}`, { schema: QuoteResponseSchema, ...withSignal(signal) })).data.quote;
}

export async function createQuote(input: CreateQuoteRequest): Promise<QuoteDetail> {
  return (await apiRequest('/quotes', { method: 'POST', body: input, schema: QuoteResponseSchema })).data.quote;
}

export async function updateQuote(id: string, input: UpdateQuoteRequest): Promise<QuoteDetail> {
  return (await apiRequest(`/quotes/${enc(id)}`, { method: 'PATCH', body: input, schema: QuoteResponseSchema })).data.quote;
}

export type QuoteTransition =
  | { action: 'send'; body: { version: number } }
  | { action: 'expire'; body: { version: number } }
  | { action: 'accept'; body: { version: number; evidenciaAceptacion: string } }
  | { action: 'reject'; body: { version: number; motivo: string } };

export async function transitionQuote(id: string, t: QuoteTransition): Promise<QuoteDetail> {
  return (await apiRequest(`/quotes/${enc(id)}/${t.action}`, { method: 'POST', body: t.body, schema: QuoteResponseSchema })).data.quote;
}

/** Conversión 1:1 en factura puntual con `Idempotency-Key` (un UUID por intento, NFR-24). */
export async function convertQuote(id: string, idempotencyKey: string, body: { fechaVencimiento?: string; notas?: string | null } = {}): Promise<InvoiceDetail> {
  return (
    await apiRequest(`/quotes/${enc(id)}/convert`, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': idempotencyKey },
      schema: InvoiceResponseSchema,
    })
  ).data.invoice;
}

/* ---------------------------------------------- Facturas ---------------------------------------------- */

export async function listInvoices(query: Query, signal?: AbortSignal): Promise<InvoicesListResponse> {
  return (await apiRequest('/invoices', { schema: InvoicesListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function getInvoice(id: string, signal?: AbortSignal): Promise<InvoiceDetail> {
  return (await apiRequest(`/invoices/${enc(id)}`, { schema: InvoiceResponseSchema, ...withSignal(signal) })).data.invoice;
}

export async function createInvoice(input: CreateInvoiceRequest): Promise<InvoiceDetail> {
  return (await apiRequest('/invoices', { method: 'POST', body: input, schema: InvoiceResponseSchema })).data.invoice;
}

export async function updateInvoice(id: string, input: UpdateInvoiceRequest): Promise<InvoiceDetail> {
  return (await apiRequest(`/invoices/${enc(id)}`, { method: 'PATCH', body: input, schema: InvoiceResponseSchema })).data.invoice;
}

export async function deleteInvoice(id: string): Promise<void> {
  await apiRequest(`/invoices/${enc(id)}`, { method: 'DELETE', schema: DeleteInvoiceResponseSchema });
}

export async function getEmissionPreview(id: string, query: Query = {}, signal?: AbortSignal): Promise<EmissionPreviewDto> {
  return (await apiRequest(`/invoices/${enc(id)}/emission-preview`, { schema: EmissionPreviewResponseSchema, query, ...withSignal(signal) })).data.preview;
}

export type InvoiceTransition =
  | { action: 'request-approval'; body: { version: number; motivo: string } }
  | { action: 'approve'; body: { version: number; comentarios?: string } }
  | { action: 'reject-approval'; body: { version: number; comentarios: string } }
  | { action: 'mark-ready'; body: { version: number } }
  | { action: 'return-to-draft'; body: { version: number; motivo?: string } }
  | { action: 'cancel'; body: { version: number; motivo: string } }
  | { action: 'mark-overdue'; body: { version: number } };

export async function transitionInvoice(id: string, t: InvoiceTransition): Promise<InvoiceDetail> {
  return (await apiRequest(`/invoices/${enc(id)}/${t.action}`, { method: 'POST', body: t.body, schema: InvoiceResponseSchema })).data.invoice;
}

/** Emisión irreversible con confirmación explícita (FR-42) y `Idempotency-Key` (NFR-24). */
export async function emitInvoice(
  id: string,
  input: {
    version: number;
    fechaEmision?: string;
    serieNumeracionId?: string;
    enviarAutomaticamente?: boolean;
    fechaEnvioSimulada?: string;
    bypassCalendarioLaboral?: boolean;
  },
  idempotencyKey: string,
): Promise<EmitInvoiceResponse> {
  return (
    await apiRequest(`/invoices/${enc(id)}/emit`, {
      method: 'POST',
      body: { ...input, confirmarEmisionIrreversible: true },
      headers: { 'Idempotency-Key': idempotencyKey },
      schema: EmitInvoiceResponseSchema,
    })
  ).data;
}
