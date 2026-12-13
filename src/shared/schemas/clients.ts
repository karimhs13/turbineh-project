import { z } from 'zod';
import { PaginationMetaSchema, PaginationQuerySchema } from './common';
import { ClientContactLinkSchema } from './contacts';
import { TagRefSchema } from './tags';

/**
 * Clientes (Módulo 2): ficha comercial y datos fiscales internacionalizables claramente separados
 * (FR-02, FR-46, NFR-35), duplicados por `idFiscal` sin fusión automática (FR-56, RB-19, Q-03).
 */

export const EstadoClienteSchema = z.enum(['PENDIENTE_VALIDACION', 'ACTIVO', 'BAJA_SOLICITADA', 'INACTIVO', 'BLOQUEADO'], {
  error: 'Seleccione un estado de cliente válido.',
});

export const CountryCodeSchema = z
  .string({ error: 'Indique un código de país ISO de 2 letras (p. ej. ES, FR, US, CH).' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Indique un código de país ISO de 2 letras (p. ej. ES, FR, US, CH).');

export const CurrencyCodeSchema = z
  .string({ error: 'Indique una divisa ISO de 3 letras (p. ej. EUR, USD, GBP, CHF).' })
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Indique una divisa ISO de 3 letras (p. ej. EUR, USD, GBP, CHF).');

export const FiscalIdSchema = z
  .string({ error: 'El identificador fiscal es obligatorio.' })
  .trim()
  .min(3, 'El identificador fiscal debe tener al menos 3 caracteres.')
  .max(40, 'El identificador fiscal no puede superar 40 caracteres.')
  .regex(/^[A-Za-z0-9\s./-]+$/, 'El identificador fiscal solo puede contener letras, números, espacios, puntos, guiones o barras.');

/** Cadena opcional: `''`/`undefined` → `null`. */
function optionalText(max: number, message: string) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(max, message).nullable().optional(),
  );
}

function requiredText(label: string, min: number, max: number) {
  return z
    .string({ error: `${label} es obligatorio.` })
    .trim()
    .min(min, `${label} debe tener al menos ${min} caracteres.`)
    .max(max, `${label} no puede superar ${max} caracteres.`);
}

const WebSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z
    .string()
    .trim()
    .max(250, 'La web no puede superar 250 caracteres.')
    .regex(/^https?:\/\/[^\s]+\.[^\s]+$/i, 'Indique una dirección web completa que empiece por http:// o https://.')
    .nullable()
    .optional(),
);

export const DatosComercialesInputSchema = z.object({
  nombre: requiredText('El nombre comercial', 2, 150),
  sector: requiredText('El sector', 2, 100),
  ciudad: requiredText('La ciudad', 2, 100),
  provinciaEstado: optionalText(100, 'La provincia o estado no puede superar 100 caracteres.'),
  paisComercial: CountryCodeSchema,
  web: WebSchema,
  notasComerciales: optionalText(1000, 'Las notas comerciales no pueden superar 1000 caracteres.'),
});

export const DatosFiscalesInputSchema = z.object({
  idFiscal: FiscalIdSchema,
  razonSocial: requiredText('La razón social', 2, 200),
  direccionFiscal: requiredText('La dirección fiscal', 5, 300),
  codigoPostal: optionalText(20, 'El código postal no puede superar 20 caracteres.'),
  ciudadFiscal: requiredText('La ciudad fiscal', 2, 100),
  pais: CountryCodeSchema,
  divisa: CurrencyCodeSchema,
  condicionesPagoDias: z
    .number({ error: 'Las condiciones de pago deben ser un número de días.' })
    .int('Las condiciones de pago deben ser un número entero de días.')
    .min(0, 'Las condiciones de pago no pueden ser negativas.')
    .max(180, 'Las condiciones de pago no pueden superar 180 días.')
    .nullable()
    .optional(),
});

const VersionSchema = z
  .number({ error: 'Falta la versión del registro.' })
  .int('La versión debe ser un número entero.')
  .positive('La versión debe ser positiva.');

const UuidSchema = z.string().uuid('Identificador no válido.');

const MotivoDuplicadoSchema = z.string().trim().max(300, 'El motivo no puede superar 300 caracteres.').optional();

export const CreateClientRequestSchema = z
  .object({
    comercial: DatosComercialesInputSchema,
    fiscal: DatosFiscalesInputSchema,
    asignadoAUsuarioId: UuidSchema.nullable().optional(),
    etiquetaIds: z.array(UuidSchema).max(20, 'No puede asignar más de 20 etiquetas.').optional(),
    confirmarDuplicado: z.boolean().optional(),
    motivoDuplicado: MotivoDuplicadoSchema,
  })
  .refine((v) => v.confirmarDuplicado !== true || (v.motivoDuplicado ?? '').trim().length >= 5, {
    message: 'Indique un motivo de al menos 5 caracteres para crear la ficha independiente.',
    path: ['motivoDuplicado'],
  });

export const UpdateClientRequestSchema = z
  .object({
    comercial: DatosComercialesInputSchema.partial().optional(),
    fiscal: DatosFiscalesInputSchema.partial().optional(),
    version: VersionSchema,
    confirmarDuplicado: z.boolean().optional(),
    motivoDuplicado: MotivoDuplicadoSchema,
  })
  .refine(
    (v) =>
      (v.comercial !== undefined && Object.values(v.comercial).some((x) => x !== undefined)) ||
      (v.fiscal !== undefined && Object.values(v.fiscal).some((x) => x !== undefined)),
    { message: 'Indique al menos un dato comercial o fiscal a modificar.', path: ['comercial'] },
  )
  .refine((v) => v.confirmarDuplicado !== true || (v.motivoDuplicado ?? '').trim().length >= 5, {
    message: 'Indique un motivo de al menos 5 caracteres para mantener la ficha independiente.',
    path: ['motivoDuplicado'],
  });

export const ChangeClientStateRequestSchema = z.object({
  estado: EstadoClienteSchema,
  motivo: z.string().trim().max(300, 'El motivo no puede superar 300 caracteres.').optional(),
  version: VersionSchema,
});

export const AssignClientRequestSchema = z.object({
  usuarioId: UuidSchema.nullable(),
  motivo: z
    .string({ error: 'Indique un motivo de al menos 5 caracteres.' })
    .trim()
    .min(5, 'Indique un motivo de al menos 5 caracteres.')
    .max(300, 'El motivo no puede superar 300 caracteres.'),
  version: VersionSchema,
});

export const SetFavoriteRequestSchema = z.object({ favorito: z.boolean({ error: 'Indique si el cliente es favorito.' }) });

export const MergeClientsRequestSchema = z
  .object({
    sourceClientId: UuidSchema,
    targetClientId: UuidSchema,
    sourceVersion: VersionSchema,
    targetVersion: VersionSchema,
    motivo: z
      .string({ error: 'Indique un motivo de al menos 10 caracteres.' })
      .trim()
      .min(10, 'Indique un motivo de al menos 10 caracteres.')
      .max(400, 'El motivo no puede superar 400 caracteres.'),
    confirmarFusion: z.literal(true, { error: 'Debe confirmar explícitamente la fusión asistida.' }),
    transferirContactos: z.boolean().default(true),
    transferirEtiquetas: z.boolean().default(true),
  })
  .refine((v) => v.sourceClientId !== v.targetClientId, {
    message: 'El cliente origen y el cliente destino deben ser distintos.',
    path: ['targetClientId'],
  });

const emptyToUndefined = (value: unknown): unknown => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const booleanQuery = z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()).transform((v) =>
  v === undefined ? undefined : v === 'true',
);
const textFilter = (max: number) =>
  z.preprocess(emptyToUndefined, z.string().trim().max(max, `El filtro no puede superar ${max} caracteres.`).optional());

export const ClientSortBySchema = z.enum(['nombre', 'updatedAt', 'createdAt', 'ultimoAcceso']);

export const ClientsListQuerySchema = PaginationQuerySchema.extend({
  search: textFilter(120),
  pais: z.preprocess(emptyToUndefined, CountryCodeSchema.optional()),
  ciudad: textFilter(100),
  sector: textFilter(100),
  estado: z.preprocess(emptyToUndefined, EstadoClienteSchema.optional()),
  etiquetaId: z.preprocess(emptyToUndefined, UuidSchema.optional()),
  favoritos: booleanQuery,
  recientes: booleanQuery,
  asignadoAUsuarioId: z.preprocess(emptyToUndefined, UuidSchema.optional()),
  sortBy: z.preprocess(emptyToUndefined, ClientSortBySchema.optional()),
  sortDir: z.preprocess(emptyToUndefined, z.enum(['asc', 'desc']).optional()),
});

export const DuplicatesQuerySchema = z.object({
  idFiscal: z
    .string({ error: 'Indique el identificador fiscal a comprobar.' })
    .trim()
    .min(2, 'Indique al menos 2 caracteres del identificador fiscal.')
    .max(40, 'El identificador fiscal no puede superar 40 caracteres.'),
  excludeClientId: z.preprocess(emptyToUndefined, UuidSchema.optional()),
});

/* ------------------------------------------------------------------------------------------------
 * DTOs de respuesta
 * ---------------------------------------------------------------------------------------------- */

export const AccesoViaSchema = z.enum(['CARTERA', 'DELEGACION', 'GLOBAL']);

export const ClientBillingReadinessSchema = z.object({
  puedeActivarse: z.boolean(),
  puedeFacturarRecurrente: z.boolean(),
  fiscalCompleto: z.boolean(),
  tieneContactoFacturacionActivo: z.boolean(),
  contactosFacturacionActivosCount: z.number().int().nonnegative(),
  tieneEmailUtilizable: z.boolean(),
  tieneWhatsAppUtilizable: z.boolean(),
  bloqueos: z.array(z.string()),
  advertencias: z.array(z.string()),
});

const UserRefSchema = z.object({ id: z.string(), nombre: z.string(), email: z.string() });

export const ClientSummarySchema = z.object({
  id: z.string(),
  nombre: z.string(),
  razonSocial: z.string().nullable(),
  idFiscal: z.string().nullable(),
  paisFiscal: z.string().nullable(),
  divisa: z.string().nullable(),
  sector: z.string(),
  ciudad: z.string(),
  provinciaEstado: z.string().nullable(),
  paisComercial: z.string(),
  estado: EstadoClienteSchema,
  etiquetas: z.array(TagRefSchema),
  responsable: UserRefSchema.nullable(),
  accesoVia: AccesoViaSchema,
  favorito: z.boolean(),
  ultimoAccesoAt: z.string().nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ClientComercialSchema = z.object({
  nombre: z.string(),
  sector: z.string(),
  ciudad: z.string(),
  provinciaEstado: z.string().nullable(),
  paisComercial: z.string(),
  web: z.string().nullable(),
  notasComerciales: z.string().nullable(),
});

export const ClientFiscalSchema = z.object({
  idFiscal: z.string(),
  idFiscalNormalizado: z.string(),
  razonSocial: z.string(),
  direccionFiscal: z.string(),
  codigoPostal: z.string().nullable(),
  ciudadFiscal: z.string(),
  pais: z.string(),
  divisa: z.string(),
  condicionesPagoDias: z.number().int().nullable(),
  updatedAt: z.string(),
});

export const ClientAssignmentSchema = z.object({
  usuario: UserRefSchema,
  asignadoPorUsuarioId: z.string(),
  fechaAsignacion: z.string(),
  motivo: z.string().nullable(),
});

export const ClientDetailSchema = z.object({
  id: z.string(),
  comercial: ClientComercialSchema,
  fiscal: ClientFiscalSchema.nullable(),
  estado: EstadoClienteSchema,
  motivoEstado: z.string().nullable(),
  asignacion: ClientAssignmentSchema.nullable(),
  accesoVia: AccesoViaSchema,
  etiquetas: z.array(TagRefSchema),
  contactos: z.array(ClientContactLinkSchema),
  favorito: z.boolean(),
  ultimoAccesoAt: z.string().nullable(),
  billingReadiness: ClientBillingReadinessSchema,
  creadoPorUsuarioId: z.string(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const DuplicateMatchSchema = z.object({
  id: z.string(),
  nombre: z.string(),
  razonSocial: z.string(),
  idFiscal: z.string(),
  pais: z.string(),
  estado: EstadoClienteSchema,
  /** `true` si el actor puede abrir la ficha (rol global, cartera asignada o delegación vigente). */
  enTuCartera: z.boolean(),
});

export const ClientMergeResultSchema = z.object({
  source: ClientDetailSchema,
  target: ClientDetailSchema,
  contactosTransferidos: z.number().int().nonnegative(),
  etiquetasTransferidas: z.number().int().nonnegative(),
});

export const ClientsListResponseSchema = z.object({ items: z.array(ClientSummarySchema), pagination: PaginationMetaSchema });
export const ClientResponseSchema = z.object({ client: ClientDetailSchema });
export const DuplicatesResponseSchema = z.object({ duplicateDetected: z.boolean(), matches: z.array(DuplicateMatchSchema) });
export const FavoriteResponseSchema = z.object({ clienteId: z.string(), favorito: z.boolean() });
export const ClientTagsResponseSchema = z.object({ clienteId: z.string(), etiquetas: z.array(TagRefSchema) });
export const MergeResponseSchema = z.object({ result: ClientMergeResultSchema });

export type EstadoCliente = z.infer<typeof EstadoClienteSchema>;
export type DatosComercialesInput = z.infer<typeof DatosComercialesInputSchema>;
export type DatosFiscalesInput = z.infer<typeof DatosFiscalesInputSchema>;
export type CreateClientRequest = z.infer<typeof CreateClientRequestSchema>;
export type UpdateClientRequest = z.infer<typeof UpdateClientRequestSchema>;
export type ChangeClientStateRequest = z.infer<typeof ChangeClientStateRequestSchema>;
export type AssignClientRequest = z.infer<typeof AssignClientRequestSchema>;
export type SetFavoriteRequest = z.infer<typeof SetFavoriteRequestSchema>;
export type MergeClientsRequest = z.infer<typeof MergeClientsRequestSchema>;
export type ClientSortBy = z.infer<typeof ClientSortBySchema>;
export type ClientsListQuery = z.infer<typeof ClientsListQuerySchema>;
export type DuplicatesQuery = z.infer<typeof DuplicatesQuerySchema>;
export type AccesoVia = z.infer<typeof AccesoViaSchema>;
export type ClientBillingReadinessDto = z.infer<typeof ClientBillingReadinessSchema>;
export type ClientSummary = z.infer<typeof ClientSummarySchema>;
export type ClientDetail = z.infer<typeof ClientDetailSchema>;
export type DuplicateMatch = z.infer<typeof DuplicateMatchSchema>;
export type ClientMergeResult = z.infer<typeof ClientMergeResultSchema>;
export type ClientsListResponse = z.infer<typeof ClientsListResponseSchema>;
export type DuplicatesResponse = z.infer<typeof DuplicatesResponseSchema>;
