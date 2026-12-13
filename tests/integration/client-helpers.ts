import { env } from 'cloudflare:workers';
import { expect } from 'vitest';
import { ApiErrorResponseSchema } from '../../src/shared/schemas/common';
import { ClientResponseSchema, type ClientDetail } from '../../src/shared/schemas/clients';
import { ClientContactLinkResponseSchema, type ClientContactLink } from '../../src/shared/schemas/contacts';
import { api, auditByRequest, createUserDirect, loginOk } from './auth-helpers';

export const CLIENT_SEED = {
  NORTE_SOLAR: '20000000-0000-4000-8000-000000000001',
  ALBA: '20000000-0000-4000-8000-000000000002',
  HELVETIA: '20000000-0000-4000-8000-000000000003',
  ATLANTIC: '20000000-0000-4000-8000-000000000004',
  VIENTO_SUR: '20000000-0000-4000-8000-000000000005',
} as const;

export const TAG_SEED = {
  VIP: '10000000-0000-4000-8000-000000000001',
  INTERNACIONAL: '10000000-0000-4000-8000-000000000002',
} as const;

let counter = 0;
/** Sufijo único (alfanumérico, en mayúsculas) para aislar los datos de cada test. */
export function uniqueSuffix(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`.toUpperCase();
}

export function todayBd(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface ClientBodyOverrides {
  nombre?: string;
  sector?: string;
  ciudad?: string;
  paisComercial?: string;
  idFiscal?: string;
  pais?: string;
  divisa?: string;
  codigoPostal?: string | null;
  asignadoAUsuarioId?: string | null;
  etiquetaIds?: string[];
  confirmarDuplicado?: boolean;
  motivoDuplicado?: string;
}

export function clientBody(o: ClientBodyOverrides = {}) {
  const suffix = uniqueSuffix();
  const nombre = o.nombre ?? `Cliente Prueba ${suffix}`;
  return {
    comercial: {
      nombre,
      sector: o.sector ?? 'Industria',
      ciudad: o.ciudad ?? 'Córdoba',
      provinciaEstado: null,
      paisComercial: o.paisComercial ?? 'ES',
      web: null,
      notasComerciales: null,
    },
    fiscal: {
      idFiscal: o.idFiscal ?? `T-${suffix}`,
      razonSocial: `${nombre} S.L.`,
      direccionFiscal: 'Calle de las Pruebas 1',
      codigoPostal: o.codigoPostal === undefined ? '14001' : o.codigoPostal,
      ciudadFiscal: o.ciudad ?? 'Córdoba',
      pais: o.pais ?? 'ES',
      divisa: o.divisa ?? 'EUR',
      condicionesPagoDias: 30,
    },
    ...(o.asignadoAUsuarioId === undefined ? {} : { asignadoAUsuarioId: o.asignadoAUsuarioId }),
    ...(o.etiquetaIds === undefined ? {} : { etiquetaIds: o.etiquetaIds }),
    ...(o.confirmarDuplicado === undefined ? {} : { confirmarDuplicado: o.confirmarDuplicado }),
    ...(o.motivoDuplicado === undefined ? {} : { motivoDuplicado: o.motivoDuplicado }),
  };
}

export async function createClient(cookie: string, overrides: ClientBodyOverrides = {}): Promise<ClientDetail> {
  const response = await api('/clients', { method: 'POST', cookie, body: clientBody(overrides) });
  expect(response.status).toBe(201);
  return ClientResponseSchema.parse(await response.json()).client;
}

export async function getClient(cookie: string, id: string): Promise<ClientDetail> {
  const response = await api(`/clients/${id}`, { cookie });
  expect(response.status).toBe(200);
  return ClientResponseSchema.parse(await response.json()).client;
}

export async function linkNewContact(
  cookie: string,
  clientId: string,
  o: { rol?: string; telefono?: string | null; consentimientoWhatsApp?: boolean; idioma?: string; email?: string } = {},
): Promise<ClientContactLink> {
  const suffix = uniqueSuffix().toLowerCase();
  const response = await api(`/clients/${clientId}/contacts`, {
    method: 'POST',
    cookie,
    body: {
      mode: 'new',
      nombre: `Contacto ${suffix}`,
      email: o.email ?? `contacto.${suffix}@cliente.example`,
      telefono: o.telefono === undefined ? '+34600000001' : o.telefono,
      rol: o.rol ?? 'FACTURACION',
      idioma: o.idioma ?? 'es',
      consentimientoWhatsApp: o.consentimientoWhatsApp ?? false,
    },
  });
  expect(response.status).toBe(201);
  return ClientContactLinkResponseSchema.parse(await response.json()).link;
}

/** Usuario LECTOR nuevo (aislado entre tests) con su cookie de sesión. */
export async function newLector(nombre = 'Lector Prueba'): Promise<{ id: string; email: string; cookie: string }> {
  const user = await createUserDirect('LECTOR', { nombre });
  return { id: user.id, email: user.email, cookie: await loginOk(user.email, user.password) };
}

/** Asigna directamente la cartera en D1 (preparación de escenarios). */
export async function assignDirect(clienteId: string, usuarioId: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO asignaciones_clientes (cliente_id, usuario_id, asignado_por_usuario_id, fecha_asignacion, motivo)
     VALUES (?, ?, '00000000-0000-4000-8000-000000000002', ?, 'Preparación de test')
     ON CONFLICT (cliente_id) DO UPDATE SET usuario_id = excluded.usuario_id`,
  )
    .bind(clienteId, usuarioId, now)
    .run();
}

export async function insertDelegationDirect(d: {
  cedente: string;
  receptor: string;
  clienteId?: string | null;
  fechaInicio: string;
  fechaFin: string;
  activa?: number;
}): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO delegaciones_temporales (id, cedente_usuario_id, receptor_usuario_id, cliente_id, fecha_inicio, fecha_fin, activa, motivo, creado_por_usuario_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'Preparación de test', ?, ?, ?)`,
  )
    .bind(id, d.cedente, d.receptor, d.clienteId ?? null, d.fechaInicio, d.fechaFin, d.activa ?? 1, d.cedente, now, now)
    .run();
  return id;
}

export async function clientRow(id: string) {
  return env.DB.prepare('SELECT * FROM clientes WHERE id = ?').bind(id).first<{
    id: string;
    nombre: string;
    estado: string;
    version: number;
    updated_at: string;
    motivo_estado: string | null;
  }>();
}

export async function fiscalRow(id: string) {
  return env.DB.prepare('SELECT * FROM datos_fiscales WHERE cliente_id = ?').bind(id).first<{
    id_fiscal: string;
    id_fiscal_normalizado: string;
    razon_social: string;
    updated_at: string;
  }>();
}

export async function countRows(sql: string, ...params: unknown[]): Promise<number> {
  const row = await env.DB.prepare(sql)
    .bind(...params)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** 403 tipado + exactamente un `AUTHZ_DENIED` auditado para la petición. */
export async function expectForbiddenAudited(response: Response, actorId: string): Promise<Record<string, unknown>> {
  expect(response.status).toBe(403);
  const body = ApiErrorResponseSchema.parse(await response.json());
  expect(body.error.code).toBe('FORBIDDEN');
  const audit = await auditByRequest(response.headers.get('X-Request-Id'));
  expect(audit.map((a) => a.accion)).toEqual(['AUTHZ_DENIED']);
  expect(audit[0]?.actor_usuario_id).toBe(actorId);
  return JSON.parse(audit[0]?.valor_nuevo ?? '{}') as Record<string, unknown>;
}

export async function expectError(response: Response, status: number) {
  expect(response.status).toBe(status);
  return ApiErrorResponseSchema.parse(await response.json()).error;
}
