import { z } from 'zod';
import { CorporateEmailSchema, EstadoCuentaSchema, RolSchema, StrongPasswordSchema, UserPublicSchema } from './auth';
import { PaginationMetaSchema, PaginationQuerySchema } from './common';

const NombreSchema = z
  .string({ error: 'El nombre es obligatorio.' })
  .trim()
  .min(2, 'El nombre debe tener al menos 2 caracteres.')
  .max(120, 'El nombre no puede superar 120 caracteres.');

const VersionSchema = z
  .number({ error: 'Falta la versión del registro.' })
  .int('La versión debe ser un número entero.')
  .positive('La versión debe ser positiva.');

export const CreateUserRequestSchema = z.object({
  nombre: NombreSchema,
  email: CorporateEmailSchema,
  rol: RolSchema,
  password: StrongPasswordSchema,
});

export const UpdateUserRequestSchema = z
  .object({
    nombre: NombreSchema.optional(),
    rol: RolSchema.optional(),
    motivo: z
      .string()
      .trim()
      .min(3, 'El motivo debe tener al menos 3 caracteres.')
      .max(300, 'El motivo no puede superar 300 caracteres.')
      .optional(),
    version: VersionSchema,
  })
  .refine((v) => v.nombre !== undefined || v.rol !== undefined, {
    message: 'Indique al menos el nombre o el rol a modificar.',
    path: ['nombre'],
  });

export const UserStatusChangeRequestSchema = z.object({
  motivo: z
    .string({ error: 'Indique un motivo de al menos 5 caracteres.' })
    .trim()
    .min(5, 'Indique un motivo de al menos 5 caracteres.')
    .max(300, 'El motivo no puede superar 300 caracteres.'),
  version: VersionSchema,
});

/** Convierte cadenas vacías de query string en `undefined` (filtros opcionales). */
const emptyToUndefined = (value: unknown): unknown => (typeof value === 'string' && value.trim() === '' ? undefined : value);

export const UsersListQuerySchema = PaginationQuerySchema.extend({
  search: z.preprocess(emptyToUndefined, z.string().trim().max(120, 'La búsqueda no puede superar 120 caracteres.').optional()),
  rol: z.preprocess(emptyToUndefined, RolSchema.optional()),
  estadoCuenta: z.preprocess(emptyToUndefined, EstadoCuentaSchema.optional()),
});

export const UserResponseSchema = z.object({ user: UserPublicSchema });

export const UsersListResponseSchema = z.object({
  items: z.array(UserPublicSchema),
  pagination: PaginationMetaSchema,
});

export type CreateUserRequest = z.infer<typeof CreateUserRequestSchema>;
export type UpdateUserRequest = z.infer<typeof UpdateUserRequestSchema>;
export type UserStatusChangeRequest = z.infer<typeof UserStatusChangeRequestSchema>;
export type UsersListQuery = z.infer<typeof UsersListQuerySchema>;
export type UsersListResponse = z.infer<typeof UsersListResponseSchema>;
