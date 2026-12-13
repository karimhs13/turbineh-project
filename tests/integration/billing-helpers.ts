import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect } from 'vitest';
import { EmitInvoiceResponseSchema, InvoiceResponseSchema, type EmitInvoiceResponse, type InvoiceDetail } from '../../src/shared/schemas/invoices';
import { QuoteResponseSchema, type QuoteDetail } from '../../src/shared/schemas/quotes';
import worker from '../../src/worker/index';
import { uniqueIp } from './auth-helpers';

/** Identificadores sintéticos de `seeds/seed.sql` (SLICE-05). */
export const BILLING_SEED = {
  CATEGORY: {
    RECURRENTES: '61000000-0000-4000-8000-000000000001',
    MANTENIMIENTO: '61000000-0000-4000-8000-000000000002',
    CONSULTORIA: '61000000-0000-4000-8000-000000000003',
    HARDWARE: '61000000-0000-4000-8000-000000000004',
  },
  CONCEPT: {
    AUD: '60000000-0000-4000-8000-000000000001',
    MNT: '60000000-0000-4000-8000-000000000002',
    IOT: '60000000-0000-4000-8000-000000000003',
    ING: '60000000-0000-4000-8000-000000000004',
    LEG: '60000000-0000-4000-8000-000000000005',
  },
  COST_CENTER: {
    SOL_01: '62000000-0000-4000-8000-000000000001',
    SOL_02: '62000000-0000-4000-8000-000000000002',
    LOG_01: '62000000-0000-4000-8000-000000000003',
    ZRH_01: '62000000-0000-4000-8000-000000000004',
  },
  RATE: { CHF_SEP: '63000000-0000-4000-8000-000000000001', CHF_DEC: '63000000-0000-4000-8000-000000000002' },
  SERIES: {
    FAC: '64000000-0000-4000-8000-000000000001',
    PRE: '64000000-0000-4000-8000-000000000002',
    REC: '64000000-0000-4000-8000-000000000003',
  },
  QUOTE: {
    ACEPTADO_NS: '65000000-0000-4000-8000-000000000001',
    ENVIADO_ALBA: '65000000-0000-4000-8000-000000000002',
    BORRADOR_HELVETIA: '65000000-0000-4000-8000-000000000003',
  },
  INVOICE: {
    EMITIDA_NS: '66000000-0000-4000-8000-000000000001',
    EMITIDA_CHF: '66000000-0000-4000-8000-000000000002',
    BORRADOR_ALBA: '66000000-0000-4000-8000-000000000003',
    PENDIENTE_NS: '66000000-0000-4000-8000-000000000004',
  },
} as const;

export interface CallOptions {
  method?: string;
  body?: unknown;
  cookie?: string | null;
  headers?: Record<string, string>;
}

/** Llama al entrypoint real del Worker admitiendo cabeceras adicionales (p. ej. `Idempotency-Key`). */
export async function call(path: string, options: CallOptions = {}): Promise<Response> {
  const headers = new Headers({ Accept: 'application/json', 'CF-Connecting-IP': uniqueIp(), ...options.headers });
  if (options.cookie) headers.set('Cookie', options.cookie);
  let body: string | undefined;
  if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers.set('Content-Type', 'application/json');
  }
  const ctx = createExecutionContext();
  const response = await worker.fetch(
    new Request(`http://localhost/api/v1${path}`, { method: options.method ?? 'GET', headers, ...(body === undefined ? {} : { body }) }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}

export interface LineOverrides {
  conceptoCatalogoId?: string | null;
  descripcion?: string;
  cantidadX100?: number;
  precioUnitarioCents?: number;
  descuentoBps?: number;
  impuestoBps?: number;
}

export function lineBody(o: LineOverrides = {}) {
  return {
    conceptoCatalogoId: o.conceptoCatalogoId ?? null,
    descripcion: o.descripcion ?? 'Servicio técnico de prueba',
    cantidadX100: o.cantidadX100 ?? 100,
    precioUnitarioCents: o.precioUnitarioCents ?? 10_000,
    descuentoBps: o.descuentoBps ?? 0,
    impuestoBps: o.impuestoBps ?? 2100,
  };
}

export async function createInvoice(cookie: string, body: Record<string, unknown>): Promise<InvoiceDetail> {
  const response = await call('/invoices', { method: 'POST', cookie, body });
  if (response.status !== 201) {
    throw new Error(`createInvoice → ${response.status}: ${await response.text()}`);
  }
  return InvoiceResponseSchema.parse(await response.json()).invoice;
}

export async function getInvoice(cookie: string, id: string): Promise<InvoiceDetail> {
  const response = await call(`/invoices/${id}`, { cookie });
  expect(response.status).toBe(200);
  return InvoiceResponseSchema.parse(await response.json()).invoice;
}

export function emitInvoice(
  cookie: string,
  id: string,
  version: number,
  o: { key?: string; fechaEmision?: string; extra?: Record<string, unknown> } = {},
): Promise<Response> {
  return call(`/invoices/${id}/emit`, {
    method: 'POST',
    cookie,
    headers: o.key === undefined ? {} : { 'Idempotency-Key': o.key },
    body: { version, fechaEmision: o.fechaEmision ?? '2026-12-15', confirmarEmisionIrreversible: true, ...o.extra },
  });
}

export async function emitOk(cookie: string, id: string, version: number, o: { key?: string; fechaEmision?: string } = {}): Promise<EmitInvoiceResponse> {
  const response = await emitInvoice(cookie, id, version, o);
  if (response.status !== 200) {
    throw new Error(`emit → ${response.status}: ${await response.text()}`);
  }
  return EmitInvoiceResponseSchema.parse(await response.json());
}

export async function invoiceAction(cookie: string, id: string, action: string, body: Record<string, unknown>): Promise<Response> {
  return call(`/invoices/${id}/${action}`, { method: 'POST', cookie, body });
}

export async function invoiceActionOk(cookie: string, id: string, action: string, body: Record<string, unknown>): Promise<InvoiceDetail> {
  const response = await invoiceAction(cookie, id, action, body);
  if (response.status !== 200) {
    throw new Error(`${action} → ${response.status}: ${await response.text()}`);
  }
  return InvoiceResponseSchema.parse(await response.json()).invoice;
}

export async function createQuote(cookie: string, body: Record<string, unknown>): Promise<QuoteDetail> {
  const response = await call('/quotes', { method: 'POST', cookie, body });
  if (response.status !== 201) {
    throw new Error(`createQuote → ${response.status}: ${await response.text()}`);
  }
  return QuoteResponseSchema.parse(await response.json()).quote;
}

export async function getQuote(cookie: string, id: string): Promise<QuoteDetail> {
  const response = await call(`/quotes/${id}`, { cookie });
  expect(response.status).toBe(200);
  return QuoteResponseSchema.parse(await response.json()).quote;
}

export async function quoteActionOk(cookie: string, id: string, action: string, body: Record<string, unknown>): Promise<QuoteDetail> {
  const response = await call(`/quotes/${id}/${action}`, { method: 'POST', cookie, body });
  if (response.status !== 200) {
    throw new Error(`${action} → ${response.status}: ${await response.text()}`);
  }
  return QuoteResponseSchema.parse(await response.json()).quote;
}

export async function seriesLastNumber(id: string): Promise<number> {
  const row = await env.DB.prepare('SELECT ultimo_numero FROM series_numeracion WHERE id = ?').bind(id).first<{ ultimo_numero: number }>();
  return row?.ultimo_numero ?? -1;
}

export async function invoiceRow(id: string) {
  return env.DB.prepare('SELECT * FROM facturas WHERE id = ?').bind(id).first<{
    id: string;
    estado: string;
    numero_factura: string | null;
    version: number;
    datos_fiscales_emision: string | null;
    categoria_nombre_snapshot: string | null;
    tasa_cambio_micros_snapshot: number | null;
    importe_total_moneda_base_cents: number | null;
    importe_total_cents: number;
  }>();
}

export async function lineRows(column: 'factura_id' | 'presupuesto_id', ownerId: string) {
  const { results } = await env.DB.prepare(`SELECT * FROM lineas_factura WHERE ${column} = ? ORDER BY orden`).bind(ownerId).all<{
    id: string;
    orden: number;
    concepto_catalogo_id: string | null;
    descripcion: string;
    cantidad_x100: number;
    precio_unitario_cents: number;
    descuento_bps: number;
    impuesto_bps: number;
    total_linea_cents: number;
  }>();
  return results;
}

/** Espera un error de base de datos (triggers SQLite de inmutabilidad). */
export async function expectDbFailure(sqlText: string, ...params: unknown[]): Promise<string> {
  try {
    await env.DB.prepare(sqlText)
      .bind(...params)
      .run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error(`La sentencia debía fallar por un trigger: ${sqlText}`);
}
