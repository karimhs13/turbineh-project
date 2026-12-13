import { z } from 'zod';

export const ComponentCheckSchema = z.object({
  status: z.enum(['ok', 'error']),
  latencyMs: z.number().int().nonnegative(),
  schemaVersion: z.string().nullable().optional(),
  error: z.string().optional(),
});

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.literal('invoiceh'),
  version: z.string().min(1),
  timestamp: z.string().datetime(),
  checks: z.object({
    d1: ComponentCheckSchema,
    r2: ComponentCheckSchema,
  }),
});

export type ComponentCheck = z.infer<typeof ComponentCheckSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
