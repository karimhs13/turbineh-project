import {
  BusinessDayCheckResultSchema,
  CalendarResponseSchema,
  CalendarsListResponseSchema,
  DeleteHolidayResponseSchema,
  HolidayResponseSchema,
  type BusinessDayCheckResult,
  type CalendarDetail,
  type CalendarSummary,
  type CreateCalendarRequest,
  type CreateHolidayRequest,
  type HolidayPublic,
  type UpdateCalendarRequest,
} from '../../shared/schemas/calendar';
import {
  CommunicationControlResponseSchema,
  DeliveriesListResponseSchema,
  DeliveryDetailResponseSchema,
  InvoiceDeliveriesResponseSchema,
  RetryDeliveryResponseSchema,
  SendInvoiceDeliveryResponseSchema,
  TestSendTemplateResponseSchema,
  type CommunicationControlPublic,
  type DeliveriesListResponse,
  type DeliveryDetail,
  type InvoiceDeliveriesResponse,
  type PauseRemindersRequest,
  type ResumeRemindersRequest,
  type RetryDeliveryRequest,
  type RetryDeliveryResponse,
  type SendInvoiceDeliveryRequest,
  type SendInvoiceDeliveryResponse,
} from '../../shared/schemas/communications';
import {
  TemplatePreviewResponseSchema,
  TemplateResponseSchema,
  TemplatesListResponseSchema,
  type CreateTemplateRequest,
  type PreviewTemplateRequest,
  type RestoreTemplateVersionRequest,
  type TemplateDetail,
  type TemplatePreviewResponse,
  type TemplatesListResponse,
  type TestSendTemplateRequest,
  type UpdateTemplateRequest,
} from '../../shared/schemas/templates';
import { apiRequest } from './client';

type Query = Record<string, string | number | undefined | null>;
const enc = encodeURIComponent;
const withSignal = (signal?: AbortSignal) => (signal === undefined ? {} : { signal });

/* ------------------------------------ Calendario Laboral ------------------------------------ */

export async function listCalendars(query: Query = {}, signal?: AbortSignal): Promise<CalendarSummary[]> {
  return (await apiRequest('/calendar', { schema: CalendarsListResponseSchema, query, ...withSignal(signal) })).data.items;
}

export async function getCalendar(id: string, signal?: AbortSignal): Promise<CalendarDetail> {
  return (await apiRequest(`/calendar/${enc(id)}`, { schema: CalendarResponseSchema, ...withSignal(signal) })).data.calendar;
}

export async function createCalendar(input: CreateCalendarRequest): Promise<CalendarDetail> {
  return (await apiRequest('/calendar', { method: 'POST', body: input, schema: CalendarResponseSchema })).data.calendar;
}

export async function updateCalendar(id: string, input: UpdateCalendarRequest): Promise<CalendarDetail> {
  return (await apiRequest(`/calendar/${enc(id)}`, { method: 'PATCH', body: input, schema: CalendarResponseSchema })).data.calendar;
}

export async function addCalendarHoliday(calendarId: string, input: CreateHolidayRequest): Promise<HolidayPublic> {
  return (await apiRequest(`/calendar/${enc(calendarId)}/holidays`, { method: 'POST', body: input, schema: HolidayResponseSchema })).data.holiday;
}

export async function deleteCalendarHoliday(calendarId: string, holidayId: string): Promise<void> {
  await apiRequest(`/calendar/${enc(calendarId)}/holidays/${enc(holidayId)}`, {
    method: 'DELETE',
    schema: DeleteHolidayResponseSchema,
  });
}

export async function checkBusinessDay(fecha: string, pais = 'ES', signal?: AbortSignal): Promise<BusinessDayCheckResult> {
  return (
    await apiRequest('/calendar/check-business-day', {
      schema: BusinessDayCheckResultSchema,
      query: { fecha, pais },
      ...withSignal(signal),
    })
  ).data;
}

/* ------------------------------------ Plantillas de Notificación ------------------------------------ */

export async function listTemplates(query: Query = {}, signal?: AbortSignal): Promise<TemplatesListResponse> {
  return (await apiRequest('/templates', { schema: TemplatesListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function getTemplate(id: string, signal?: AbortSignal): Promise<TemplateDetail> {
  return (await apiRequest(`/templates/${enc(id)}`, { schema: TemplateResponseSchema, ...withSignal(signal) })).data.template;
}

export async function createTemplate(input: CreateTemplateRequest): Promise<TemplateDetail> {
  return (await apiRequest('/templates', { method: 'POST', body: input, schema: TemplateResponseSchema })).data.template;
}

export async function updateTemplate(id: string, input: UpdateTemplateRequest): Promise<TemplateDetail> {
  return (await apiRequest(`/templates/${enc(id)}`, { method: 'PATCH', body: input, schema: TemplateResponseSchema })).data.template;
}

export async function restoreTemplateVersion(id: string, input: RestoreTemplateVersionRequest): Promise<TemplateDetail> {
  return (
    await apiRequest(`/templates/${enc(id)}/restore-version`, {
      method: 'POST',
      body: input,
      schema: TemplateResponseSchema,
    })
  ).data.template;
}

export async function previewTemplate(id: string, input: PreviewTemplateRequest = {}): Promise<TemplatePreviewResponse['preview']> {
  return (
    await apiRequest(`/templates/${enc(id)}/preview`, {
      method: 'POST',
      body: input,
      schema: TemplatePreviewResponseSchema,
    })
  ).data.preview;
}

export async function testSendTemplate(id: string, input: TestSendTemplateRequest): Promise<DeliveryDetail> {
  return (
    await apiRequest(`/templates/${enc(id)}/test-send`, {
      method: 'POST',
      body: input,
      schema: TestSendTemplateResponseSchema,
    })
  ).data.delivery;
}

/* ------------------------------------ Envíos, Reintentos y Control ------------------------------------ */

export async function listDeliveries(query: Query = {}, signal?: AbortSignal): Promise<DeliveriesListResponse> {
  return (await apiRequest('/communications', { schema: DeliveriesListResponseSchema, query, ...withSignal(signal) })).data;
}

export async function getDelivery(id: string, signal?: AbortSignal): Promise<DeliveryDetail> {
  return (await apiRequest(`/communications/${enc(id)}`, { schema: DeliveryDetailResponseSchema, ...withSignal(signal) })).data.delivery;
}

export async function retryDelivery(
  id: string,
  input: RetryDeliveryRequest,
  idempotencyKey?: string,
): Promise<RetryDeliveryResponse> {
  return (
    await apiRequest(`/communications/${enc(id)}/retry`, {
      method: 'POST',
      body: input,
      ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
      schema: RetryDeliveryResponseSchema,
    })
  ).data;
}

export async function getInvoiceDeliveries(invoiceId: string, signal?: AbortSignal): Promise<InvoiceDeliveriesResponse> {
  return (
    await apiRequest(`/invoices/${enc(invoiceId)}/deliveries`, {
      schema: InvoiceDeliveriesResponseSchema,
      ...withSignal(signal),
    })
  ).data;
}

export async function sendInvoice(
  invoiceId: string,
  input: SendInvoiceDeliveryRequest,
  idempotencyKey: string,
): Promise<SendInvoiceDeliveryResponse> {
  return (
    await apiRequest(`/invoices/${enc(invoiceId)}/send`, {
      method: 'POST',
      body: input,
      headers: { 'Idempotency-Key': idempotencyKey },
      schema: SendInvoiceDeliveryResponseSchema,
    })
  ).data;
}

export async function pauseInvoiceReminders(
  invoiceId: string,
  input: PauseRemindersRequest,
): Promise<CommunicationControlPublic> {
  return (
    await apiRequest(`/invoices/${enc(invoiceId)}/reminders/pause`, {
      method: 'POST',
      body: input,
      schema: CommunicationControlResponseSchema,
    })
  ).data.controlComunicacion;
}

export async function resumeInvoiceReminders(
  invoiceId: string,
  input: ResumeRemindersRequest,
): Promise<CommunicationControlPublic> {
  return (
    await apiRequest(`/invoices/${enc(invoiceId)}/reminders/resume`, {
      method: 'POST',
      body: input,
      schema: CommunicationControlResponseSchema,
    })
  ).data.controlComunicacion;
}
