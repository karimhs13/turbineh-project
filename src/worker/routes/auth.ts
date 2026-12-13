import { Hono } from 'hono';
import { ForbiddenError } from '../../shared/errors';
import {
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  ResetPasswordRequestSchema,
  type AuthMeResponse,
  type DevOutboxResponse,
} from '../../shared/schemas/auth';
import type { AuthContext } from '../../application/security/types';
import { readSystemMeta } from '../../infrastructure/db/repositories/session-repository';
import { createSecurityContainer } from '../composition';
import { readJsonBody, requestContext, requireAuth } from '../http-helpers';
import { authSession, clearSessionCookie, setSessionCookie } from '../middleware/authSession';
import type { AppEnv } from '../types';

const DEMO_ENVIRONMENT = 'local-demo-synthetic';
const DEV_OUTBOX_LIMIT = 20;

function toMeResponse(auth: AuthContext): AuthMeResponse {
  return { user: auth.user, permissions: auth.permissions, session: auth.session };
}

export const authRoutes = new Hono<AppEnv>();

/** `POST /api/v1/auth/login` — 200 + cookie `HttpOnly`; 400 / 401 / 429. */
authRoutes.post('/login', async (c) => {
  const input = LoginRequestSchema.parse(await readJsonBody(c));
  const { authService } = createSecurityContainer(c.env);
  const { auth, token } = await authService.login(input, requestContext(c));
  setSessionCookie(c, token);
  return c.json(toMeResponse(auth), 200);
});

/** `POST /api/v1/auth/logout` — cierra la sesión actual (`LOGOUT`) y borra la cookie. */
authRoutes.post('/logout', authSession, async (c) => {
  const { authService } = createSecurityContainer(c.env);
  await authService.logout(requireAuth(c), requestContext(c));
  clearSessionCookie(c);
  return c.json({ ok: true as const }, 200);
});

/** `GET /api/v1/auth/me` — usuario, permisos heredados y datos de la sesión. */
authRoutes.get('/me', authSession, (c) => c.json(toMeResponse(requireAuth(c)), 200));

/** `POST /api/v1/auth/forgot-password` — siempre 200 con el mismo mensaje (anti-enumeración). */
authRoutes.post('/forgot-password', async (c) => {
  const input = ForgotPasswordRequestSchema.parse(await readJsonBody(c));
  const { authService } = createSecurityContainer(c.env);
  const message = await authService.requestPasswordReset(input, requestContext(c), new URL(c.req.url).origin);
  return c.json({ message }, 200);
});

/** `POST /api/v1/auth/reset-password` — 200 / 400 / 422 (token inválido, caducado o ya usado). */
authRoutes.post('/reset-password', async (c) => {
  const input = ResetPasswordRequestSchema.parse(await readJsonBody(c));
  const { authService } = createSecurityContainer(c.env);
  await authService.resetPassword(input, requestContext(c));
  return c.json({ ok: true as const }, 200);
});

/** `GET /api/v1/auth/dev-outbox` — bandeja simulada, solo en el entorno demo sintético. */
authRoutes.get('/dev-outbox', async (c) => {
  const { db, outbox } = createSecurityContainer(c.env);
  if ((await readSystemMeta(db, 'environment')) !== DEMO_ENVIRONMENT) {
    throw new ForbiddenError('La bandeja de salida simulada solo está disponible en el entorno local de demostración.');
  }
  const items = await outbox.listRecent(DEV_OUTBOX_LIMIT);
  const body: DevOutboxResponse = { items: items.map((item) => ({ ...item, canal: 'EMAIL' as const })) };
  return c.json(body, 200);
});
