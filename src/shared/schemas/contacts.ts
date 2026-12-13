import { z } from 'zod';
import { PaginationMetaSchema, PaginationQuerySchema } from './common';

/** Contactos N:M (FR-45, A-10): `PersonaContacto` reutilizable y vínculo `ClienteContacto` por empresa. */

export const RolContactoSchema = z.enum(['FACTURACION', 'ADMINISTRACION', 'COMERCIAL', 'TECNICO', 'OTRO'], {
  error: 'Seleccione un rol de contacto válido.',
});
export const IdiomaContactoSchema = z.enum(['es', 'en', 'fr', 'de', 'pt', 'it'], {
  error: 'Seleccione un idioma válido.',
});

/** Los contactos externos de clientes pueden usar cualquier dominio (no `@turbineh.com`). */
export const ContactEmailSchema = z
  .string({ error: 'El correo electrónico es obligatorio.' })
  .trim()
  .toLowerCase()
  .email('Indique un correo electrónico válido.')
  .max(160, 'El correo electrónico no puede superar 160 caracteres.');

/**
 * Se acepta cualquier cadena (o vacía) como referencia comercial; `telefonoValido` solo será `true`
 * para formato internacional E.164 normalizado (`evaluatePhoneValidity` en el dominio).
 */
export const ContactPhoneSchema = z.string().trim().max(30, 'El teléfono no puede superar 30 caracteres.').nullable().optional();

const ContactNombreSchema = z
  .string({ error: 'El nombre del contacto es obligatorio.' })
  .trim()
  .min(2, 'El nombre del contacto debe tener al menos 2 caracteres.')
  .max(150, 'El nombre del contacto no puede superar 150 caracteres.');

const VersionSchema = z
  .number({ error: 'Falta la versión del registro.' })
  .int('La versión debe ser un número entero.')
  .positive('La versión debe ser positiva.');

const MotivoSchema = z
  .string({ error: 'Indique un motivo de al menos 5 caracteres.' })
  .trim()
  .min(5, 'Indique un motivo de al menos 5 caracteres.')
  .max(300, 'El motivo no puede superar 300 caracteres.');

const UuidSchema = z.string().uuid('Identificador no válido.');

export const CreateContactRequestSchema = z.object({
  nombre: ContactNombreSchema,
  email: ContactEmailSchema,
  telefono: ContactPhoneSchema,
});

export const UpdateContactRequestSchema = z
  .object({
    nombre: ContactNombreSchema.optional(),
    email: ContactEmailSchema.optional(),
    telefono: ContactPhoneSchema,
    version: VersionSchema,
  })
  .refine((v) => v.nombre !== undefined || v.email !== undefined || v.telefono !== undefined, {
    message: 'Indique al menos un dato del contacto a modificar.',
    path: ['nombre'],
  });

export const ContactStatusChangeRequestSchema = z.object({ motivo: MotivoSchema, version: VersionSchema });

const emptyToUndefined = (value: unknown): unknown => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const booleanQuery = z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()).transform((v) =>
  v === undefined ? undefined : v === 'true',
);

export const ContactsListQuerySchema = PaginationQuerySchema.extend({
  search: z.preprocess(emptyToUndefined, z.string().trim().max(120, 'La búsqueda no puede superar 120 caracteres.').optional()),
  activo: booleanQuery,
});

export const LinkClientContactRequestSchema = z.discriminatedUnion(
  'mode',
  [
    z.object({
      mode: z.literal('existing'),
      personaContactoId: UuidSchema,
      rol: RolContactoSchema,
      idioma: IdiomaContactoSchema,
      consentimientoWhatsApp: z.boolean({ error: 'Indique si existe consentimiento de WhatsApp.' }),
    }),
    z.object({
      mode: z.literal('new'),
      nombre: ContactNombreSchema,
      email: ContactEmailSchema,
      telefono: ContactPhoneSchema,
      rol: RolContactoSchema,
      idioma: IdiomaContactoSchema,
      consentimientoWhatsApp: z.boolean({ error: 'Indique si existe consentimiento de WhatsApp.' }),
    }),
  ],
  { error: 'Indique si desea vincular un contacto existente o crear uno nuevo.' },
);

export const UpdateClientContactRequestSchema = z
  .object({
    rol: RolContactoSchema.optional(),
    idioma: IdiomaContactoSchema.optional(),
    activo: z.boolean().optional(),
    consentimientoWhatsApp: z.boolean().optional(),
  })
  .refine((v) => v.rol !== undefined || v.idioma !== undefined || v.activo !== undefined || v.consentimientoWhatsApp !== undefined, {
    message: 'Indique al menos un dato del vínculo a modificar.',
    path: ['rol'],
  });

/* ------------------------------------------------------------------------------------------------
 * DTOs de respuesta
 * ---------------------------------------------------------------------------------------------- */

export const ContactPublicSchema = z.object({
  id: z.string(),
  nombre: z.string(),
  email: z.string(),
  telefono: z.string().nullable(),
  telefonoValido: z.boolean(),
  activo: z.boolean(),
  fechaAnonimizacion: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** Vínculo de una persona con un cliente concreto, tal como se muestra en la ficha del cliente. */
export const ClientContactLinkSchema = z.object({
  linkId: z.string(),
  clienteId: z.string(),
  personaContactoId: z.string(),
  nombre: z.string(),
  email: z.string(),
  telefono: z.string().nullable(),
  telefonoValido: z.boolean(),
  personaActiva: z.boolean(),
  personaVersion: z.number().int().positive(),
  rol: RolContactoSchema,
  idioma: IdiomaContactoSchema,
  activo: z.boolean(),
  consentimientoWhatsApp: z.boolean(),
  fechaConsentimiento: z.string().nullable(),
  /** `false` si el actor no puede editar los datos globales (contacto compartido con otra cartera). */
  editableGlobalmente: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ContactsListResponseSchema = z.object({ items: z.array(ContactPublicSchema), pagination: PaginationMetaSchema });
export const ContactResponseSchema = z.object({ contact: ContactPublicSchema });
export const ClientContactLinkResponseSchema = z.object({ link: ClientContactLinkSchema });

export type RolContacto = z.infer<typeof RolContactoSchema>;
export type IdiomaContacto = z.infer<typeof IdiomaContactoSchema>;
export type CreateContactRequest = z.infer<typeof CreateContactRequestSchema>;
export type UpdateContactRequest = z.infer<typeof UpdateContactRequestSchema>;
export type ContactStatusChangeRequest = z.infer<typeof ContactStatusChangeRequestSchema>;
export type ContactsListQuery = z.infer<typeof ContactsListQuerySchema>;
export type LinkClientContactRequest = z.infer<typeof LinkClientContactRequestSchema>;
export type UpdateClientContactRequest = z.infer<typeof UpdateClientContactRequestSchema>;
export type ContactPublic = z.infer<typeof ContactPublicSchema>;
export type ClientContactLink = z.infer<typeof ClientContactLinkSchema>;
export type ContactsListResponse = z.infer<typeof ContactsListResponseSchema>;
