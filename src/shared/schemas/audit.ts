import { z } from 'zod';
import { PaginationMetaSchema, PaginationQuerySchema } from './common';

const emptyToUndefined = (value: unknown): unknown => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/** Instante UTC (`Z`), normalizado a `YYYY-MM-DDTHH:mm:ss.sssZ` para comparar con `fecha_hora`. */
const UtcInstantSchema = z.iso
  .datetime({ message: 'Use una fecha/hora ISO-8601 en UTC (p. ej. 2026-12-10T00:00:00.000Z).' })
  .transform((v) => new Date(v).toISOString());

export const AuditListQuerySchema = PaginationQuerySchema.extend({
  accion: z.preprocess(emptyToUndefined, z.string().trim().max(80).optional()),
  entidadAfectada: z.preprocess(emptyToUndefined, z.string().trim().max(80).optional()),
  actorUsuarioId: z.preprocess(emptyToUndefined, z.string().trim().max(64).optional()),
  desde: z.preprocess(emptyToUndefined, UtcInstantSchema.optional()),
  hasta: z.preprocess(emptyToUndefined, UtcInstantSchema.optional()),
}).refine((v) => v.desde === undefined || v.hasta === undefined || v.desde <= v.hasta, {
  message: 'La fecha «desde» no puede ser posterior a «hasta».',
  path: ['desde'],
});

export const AuditEntrySchema = z.object({
  id: z.string(),
  fechaHora: z.string(),
  actorUsuarioId: z.string().nullable(),
  actorEmail: z.string().nullable(),
  actorRol: z.string().nullable(),
  accion: z.string(),
  entidadAfectada: z.string(),
  entidadId: z.string().nullable(),
  valorAnterior: z.unknown().nullable(),
  valorNuevo: z.unknown().nullable(),
  motivo: z.string().nullable(),
  requestId: z.string().nullable(),
  ipOrigen: z.string().nullable(),
});

export const AuditListResponseSchema = z.object({
  items: z.array(AuditEntrySchema),
  pagination: PaginationMetaSchema,
});

export type AuditListQuery = z.infer<typeof AuditListQuerySchema>;
export type AuditEntry = z.infer<typeof AuditEntrySchema>;
export type AuditListResponse = z.infer<typeof AuditListResponseSchema>;
