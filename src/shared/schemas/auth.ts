import { z } from 'zod';

/** Dominio corporativo exclusivo de acceso (FR-01). */
export const CORPORATE_EMAIL_DOMAIN = '@turbineh.com';

export const RolSchema = z.enum(['LECTOR', 'ADMINISTRADOR', 'SUPERADMINISTRADOR']);
export const EstadoCuentaSchema = z.enum(['ACTIVA', 'SUSPENDIDA', 'BLOQUEADA', 'DESACTIVADA']);

export const CorporateEmailSchema = z
  .string({ error: 'El correo electrónico es obligatorio.' })
  .trim()
  .toLowerCase()
  .email('Introduzca un correo electrónico válido.')
  .refine((v) => v.endsWith(CORPORATE_EMAIL_DOMAIN), 'Solo se permiten cuentas corporativas @turbineh.com.');

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Requisitos de fortaleza (expuestos también para la validación en tiempo real de la UI). */
export const PASSWORD_RULES = [
  { id: 'length', label: `Al menos ${PASSWORD_MIN_LENGTH} caracteres`, test: (v: string) => v.length >= PASSWORD_MIN_LENGTH },
  { id: 'upper', label: 'Una letra mayúscula', test: (v: string) => /[A-Z]/.test(v) },
  { id: 'lower', label: 'Una letra minúscula', test: (v: string) => /[a-z]/.test(v) },
  { id: 'digit', label: 'Un dígito', test: (v: string) => /[0-9]/.test(v) },
] as const;

export const StrongPasswordSchema = z
  .string({ error: 'La contraseña es obligatoria.' })
  .min(PASSWORD_MIN_LENGTH, `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`)
  .max(PASSWORD_MAX_LENGTH, `La contraseña no puede superar ${PASSWORD_MAX_LENGTH} caracteres.`)
  .regex(/[A-Z]/, 'La contraseña debe incluir al menos una letra mayúscula.')
  .regex(/[a-z]/, 'La contraseña debe incluir al menos una letra minúscula.')
  .regex(/[0-9]/, 'La contraseña debe incluir al menos un dígito.');

export const LoginRequestSchema = z.object({
  email: CorporateEmailSchema,
  password: z
    .string({ error: 'La contraseña es obligatoria.' })
    .min(1, 'La contraseña es obligatoria.')
    .max(PASSWORD_MAX_LENGTH, `La contraseña no puede superar ${PASSWORD_MAX_LENGTH} caracteres.`),
});

export const ForgotPasswordRequestSchema = z.object({ email: CorporateEmailSchema });

export const ResetPasswordRequestSchema = z.object({
  token: z.string({ error: 'El enlace de recuperación no es válido.' }).min(16, 'El enlace de recuperación no es válido.'),
  newPassword: StrongPasswordSchema,
});

/** Representación pública de un usuario: jamás incluye `passwordHash`. */
export const UserPublicSchema = z.object({
  id: z.string().min(1),
  nombre: z.string(),
  email: z.string(),
  rol: RolSchema,
  estadoCuenta: EstadoCuentaSchema,
  fechaBaja: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const SessionInfoSchema = z.object({
  id: z.string().min(1),
  fechaInicio: z.string(),
  ultimaActividad: z.string(),
  fechaExpiracion: z.string(),
});

export const AuthMeResponseSchema = z.object({
  user: UserPublicSchema,
  permissions: z.array(z.string()),
  session: SessionInfoSchema,
});

export const MessageResponseSchema = z.object({ message: z.string() });
export const OkResponseSchema = z.object({ ok: z.literal(true) });

export const DevOutboxItemSchema = z.object({
  id: z.string(),
  canal: z.literal('EMAIL'),
  destinatario: z.string(),
  asunto: z.string(),
  cuerpo: z.string(),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string(),
});

export const DevOutboxResponseSchema = z.object({ items: z.array(DevOutboxItemSchema) });

export type Rol = z.infer<typeof RolSchema>;
export type EstadoCuenta = z.infer<typeof EstadoCuentaSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;
export type UserPublic = z.infer<typeof UserPublicSchema>;
export type SessionInfo = z.infer<typeof SessionInfoSchema>;
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;
export type DevOutboxItem = z.infer<typeof DevOutboxItemSchema>;
export type DevOutboxResponse = z.infer<typeof DevOutboxResponseSchema>;
