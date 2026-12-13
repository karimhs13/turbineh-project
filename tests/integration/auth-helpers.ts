import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect } from 'vitest';
import type { RolNombre } from '../../src/domain/security/roles';
import { hashPassword } from '../../src/infrastructure/security/crypto';
import worker from '../../src/worker/index';
import { runSeed } from './helpers';

export const DEMO_PASSWORD = 'TurbineH!2026';
export const SEED_IDS = {
  SUPERADMIN: '00000000-0000-4000-8000-000000000001',
  ADMIN: '00000000-0000-4000-8000-000000000002',
  LECTOR: '00000000-0000-4000-8000-000000000003',
} as const;

let ipCounter = 0;
/** IP de prueba única (TEST-NET-3) para aislar los contadores de fuerza bruta por IP entre tests. */
export function uniqueIp(): string {
  ipCounter += 1;
  return `203.0.${Math.floor(ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`;
}

let emailCounter = 0;
export function uniqueEmail(prefix = 'usuario'): string {
  emailCounter += 1;
  return `${prefix}.${Date.now().toString(36)}.${emailCounter}@turbineh.com`;
}

export interface ApiCallOptions {
  method?: string;
  body?: unknown;
  rawBody?: string;
  cookie?: string | null;
  ip?: string;
}

/** Llama al entrypoint real del Worker (incluye middlewares, errorHandler y logger). */
export async function api(path: string, options: ApiCallOptions = {}): Promise<Response> {
  const headers = new Headers({ Accept: 'application/json', 'CF-Connecting-IP': options.ip ?? uniqueIp() });
  if (options.cookie) headers.set('Cookie', options.cookie);
  let body: string | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
    headers.set('Content-Type', 'application/json');
  } else if (options.body !== undefined) {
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

/** Extrae la cabecera `Set-Cookie` de la sesión. */
export function sessionSetCookie(response: Response): string | null {
  return response.headers.getSetCookie().find((cookie) => cookie.startsWith('invoiceh_session=')) ?? null;
}

/** Convierte `Set-Cookie` en la cabecera `Cookie` que reenviaría el navegador. */
export function toCookieHeader(setCookie: string | null): string {
  expect(setCookie).not.toBeNull();
  return (setCookie ?? '').split(';')[0] ?? '';
}

export async function login(email: string, password = DEMO_PASSWORD, ip?: string): Promise<{ response: Response; cookie: string }> {
  const response = await api('/auth/login', { method: 'POST', body: { email, password }, ...(ip ? { ip } : {}) });
  const setCookie = sessionSetCookie(response);
  return { response, cookie: setCookie ? toCookieHeader(setCookie) : '' };
}

export async function loginOk(email: string, password = DEMO_PASSWORD): Promise<string> {
  const { response, cookie } = await login(email, password);
  expect(response.status).toBe(200);
  return cookie;
}

/** Inserta un usuario de prueba directamente en D1 con hash PBKDF2 real. */
export async function createUserDirect(rol: RolNombre, overrides: { email?: string; password?: string; nombre?: string } = {}) {
  const id = crypto.randomUUID();
  const email = overrides.email ?? uniqueEmail(rol.toLowerCase());
  const password = overrides.password ?? 'Prueba2026Segura';
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO usuarios (id, nombre, email, password_hash, rol, estado_cuenta, failed_login_attempts, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'ACTIVA', 0, 1, ?, ?)`,
  )
    .bind(id, overrides.nombre ?? `Usuario ${rol}`, email, await hashPassword(password), rol, now, now)
    .run();
  return { id, email, password };
}

export interface AuditRow {
  id: string;
  fecha_hora: string;
  actor_usuario_id: string | null;
  actor_email: string | null;
  actor_rol: string | null;
  accion: string;
  entidad_afectada: string;
  entidad_id: string | null;
  valor_anterior: string | null;
  valor_nuevo: string | null;
  motivo: string | null;
  request_id: string | null;
  ip_origen: string | null;
}

export async function auditByRequest(requestId: string | null): Promise<AuditRow[]> {
  const { results } = await env.DB.prepare('SELECT * FROM registros_auditoria WHERE request_id = ? ORDER BY rowid').bind(requestId).all<AuditRow>();
  return results;
}

export async function auditFor(accion: string, entidadId: string | null = null): Promise<AuditRow[]> {
  const query =
    entidadId === null
      ? env.DB.prepare('SELECT * FROM registros_auditoria WHERE accion = ? ORDER BY rowid').bind(accion)
      : env.DB.prepare('SELECT * FROM registros_auditoria WHERE accion = ? AND entidad_id = ? ORDER BY rowid').bind(accion, entidadId);
  const { results } = await query.all<AuditRow>();
  return results;
}

export async function getUserRow(id: string) {
  return env.DB.prepare('SELECT * FROM usuarios WHERE id = ?').bind(id).first<{
    id: string;
    email: string;
    rol: string;
    estado_cuenta: string;
    failed_login_attempts: number;
    locked_until: string | null;
    fecha_baja: string | null;
    version: number;
    password_hash: string;
  }>();
}

/** Garantiza el seed (idempotente) sin depender del orden de los tests. */
export async function ensureSeed(): Promise<void> {
  await runSeed();
}
