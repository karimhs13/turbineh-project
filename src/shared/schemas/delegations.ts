import { z } from 'zod';
import { parseBusinessDate } from '../datetime';
import { RolSchema } from './auth';
import { PaginationMetaSchema, PaginationQuerySchema } from './common';

/** Delegaciones temporales de cartera (FR-73, RB-29). Rango inclusivo `[fechaInicio, fechaFin]` en `BusinessDate` UTC. */

export const BusinessDateSchema = z
  .string({ error: 'Indique una fecha con formato AAAA-MM-DD.' })
  .trim()
  .refine((value) => {
    try {
      parseBusinessDate(value);
      return true;
    } catch {
      return false;
    }
  }, 'Indique una fecha existente con formato AAAA-MM-DD.');

export const EstadoDelegacionSchema = z.enum(['PROGRAMADA', 'VIGENTE', 'EXPIRADA', 'REVOCADA']);

const MotivoSchema = z
  .string({ error: 'Indique un motivo de al menos 5 caracteres.' })
  .trim()
  .min(5, 'Indique un motivo de al menos 5 caracteres.')
  .max(300, 'El motivo no puede superar 300 caracteres.');

const UuidSchema = z.string({ error: 'Seleccione un usuario.' }).uuid('Identificador no válido.');

export const CreateDelegationRequestSchema = z
  .object({
    cedenteUsuarioId: UuidSchema,
    receptorUsuarioId: UuidSchema,
    clienteId: z.string().uuid('Identificador de cliente no válido.').nullable().optional(),
    fechaInicio: BusinessDateSchema,
    fechaFin: BusinessDateSchema,
    motivo: MotivoSchema,
  })
  .refine((v) => v.cedenteUsuarioId !== v.receptorUsuarioId, {
    message: 'No puede delegar la cartera en el mismo usuario que la cede.',
    path: ['receptorUsuarioId'],
  })
  .refine((v) => v.fechaFin >= v.fechaInicio, {
    message: 'La fecha de fin no puede ser anterior a la fecha de inicio.',
    path: ['fechaFin'],
  });

export const RevokeDelegationRequestSchema = z.object({ motivo: MotivoSchema });

const emptyToUndefined = (value: unknown): unknown => (typeof value === 'string' && value.trim() === '' ? undefined : value);

export const DelegationsListQuerySchema = PaginationQuerySchema.extend({
  estadoEfectivo: z.preprocess(emptyToUndefined, EstadoDelegacionSchema.optional()),
  cedenteUsuarioId: z.preprocess(emptyToUndefined, z.string().uuid('Identificador no válido.').optional()),
  receptorUsuarioId: z.preprocess(emptyToUndefined, z.string().uuid('Identificador no válido.').optional()),
  clienteId: z.preprocess(emptyToUndefined, z.string().uuid('Identificador no válido.').optional()),
});

const UserRefSchema = z.object({ id: z.string(), nombre: z.string(), email: z.string() });

export const DelegationPublicSchema = z.object({
  id: z.string(),
  cedente: UserRefSchema,
  receptor: UserRefSchema,
  cliente: z.object({ id: z.string(), nombre: z.string() }).nullable(),
  fechaInicio: z.string(),
  fechaFin: z.string(),
  activa: z.boolean(),
  estadoEfectivo: EstadoDelegacionSchema,
  motivo: z.string(),
  creadoPorUsuarioId: z.string(),
  finalizadaEn: z.string().nullable(),
  finalizadaPorUsuarioId: z.string().nullable(),
  motivoFinalizacion: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const DelegationCandidateSchema = z.object({
  id: z.string(),
  nombre: z.string(),
  email: z.string(),
  rol: RolSchema,
});

export const DelegationsListResponseSchema = z.object({ items: z.array(DelegationPublicSchema), pagination: PaginationMetaSchema });
export const DelegationResponseSchema = z.object({ delegation: DelegationPublicSchema });
export const DelegationCandidatesResponseSchema = z.object({ items: z.array(DelegationCandidateSchema) });

export type EstadoDelegacion = z.infer<typeof EstadoDelegacionSchema>;
export type CreateDelegationRequest = z.infer<typeof CreateDelegationRequestSchema>;
export type RevokeDelegationRequest = z.infer<typeof RevokeDelegationRequestSchema>;
export type DelegationsListQuery = z.infer<typeof DelegationsListQuerySchema>;
export type DelegationPublic = z.infer<typeof DelegationPublicSchema>;
export type DelegationCandidate = z.infer<typeof DelegationCandidateSchema>;
export type DelegationsListResponse = z.infer<typeof DelegationsListResponseSchema>;
