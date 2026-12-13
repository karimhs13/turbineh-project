import { z } from 'zod';
import { VersionSchema } from './billing-catalog';
import { IdiomaContactoSchema } from './contacts';
import { BusinessDateSchema } from './subscriptions';

/**
 * Esquemas Zod para Plantillas de Notificación, versiones, previsualización y envío de pruebas (FR-79, FR-80).
 */

export const CodigoPlantillaSchema = z.enum([
  'FACTURA_EMITIDA',
  'RECORDATORIO_EMISION',
  'RECORDATORIO_PRE_VENCIMIENTO_3D',
  'RECORDATORIO_PRE_VENCIMIENTO_1D',
  'RECORDATORIO_IMPAGO',
  'CONTINGENCIA_REBOTE_WHATSAPP',
]);

export const TipoPlantillaSchema = z.enum(['RECORDATORIO', 'AVISO', 'CONFIRMACION']);

export const CanalEnvioSchema = z.enum(['EMAIL', 'WHATSAPP']);

const queryBool = z
  .enum(['true', 'false'], { error: 'El filtro debe ser true o false.' })
  .transform((value) => value === 'true');

export const ListTemplatesQuerySchema = z.object({
  codigo: CodigoPlantillaSchema.optional(),
  tipo: TipoPlantillaSchema.optional(),
  canal: CanalEnvioSchema.optional(),
  idioma: IdiomaContactoSchema.optional(),
  activa: queryBool.optional(),
});

export const CreateTemplateSchema = z
  .object({
    codigo: CodigoPlantillaSchema,
    nombre: z
      .string({ error: 'Indique el nombre de la plantilla.' })
      .trim()
      .min(3, 'El nombre debe tener al menos 3 caracteres.')
      .max(120, 'El nombre no puede superar 120 caracteres.'),
    tipo: TipoPlantillaSchema,
    canal: CanalEnvioSchema,
    idioma: IdiomaContactoSchema,
    asunto: z.string().trim().max(200, 'El asunto no puede superar 200 caracteres.').nullable().optional(),
    contenido: z
      .string({ error: 'Indique el contenido de la plantilla.' })
      .trim()
      .min(10, 'El contenido debe tener al menos 10 caracteres.')
      .max(4000, 'El contenido no puede superar 4000 caracteres.'),
    activa: z.boolean().default(true),
    motivoCambio: z
      .string()
      .trim()
      .min(3, 'El motivo debe tener al menos 3 caracteres.')
      .max(300, 'El motivo no puede superar 300 caracteres.')
      .default('Creación inicial de plantilla'),
  })
  .superRefine((data, ctx) => {
    if (data.canal === 'EMAIL') {
      if (!data.asunto || data.asunto.trim().length < 3) {
        ctx.addIssue({
          code: 'custom',
          path: ['asunto'],
          message: 'El asunto es obligatorio para plantillas EMAIL (mínimo 3 caracteres).',
        });
      }
    } else if (data.asunto !== undefined && data.asunto !== null && data.asunto.trim().length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['asunto'],
        message: 'Las plantillas de canal WHATSAPP no deben llevar asunto.',
      });
    }
  });

export const UpdateTemplateSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(3, 'El nombre debe tener al menos 3 caracteres.')
    .max(120, 'El nombre no puede superar 120 caracteres.')
    .optional(),
  asunto: z.string().trim().max(200, 'El asunto no puede superar 200 caracteres.').nullable().optional(),
  contenido: z
    .string()
    .trim()
    .min(10, 'El contenido debe tener al menos 10 caracteres.')
    .max(4000, 'El contenido no puede superar 4000 caracteres.')
    .optional(),
  activa: z.boolean().optional(),
  motivoCambio: z
    .string()
    .trim()
    .min(3, 'El motivo del cambio debe tener al menos 3 caracteres.')
    .max(300, 'El motivo del cambio no puede superar 300 caracteres.')
    .optional(),
  version: VersionSchema,
});

export const RestoreTemplateVersionSchema = z.object({
  numeroVersion: z
    .number({ error: 'Indique el número de versión a restaurar.' })
    .int('El número de versión debe ser un entero.')
    .min(1, 'El número de versión mínimo es 1.'),
  motivoCambio: z
    .string({ error: 'Indique el motivo de la restauración.' })
    .trim()
    .min(3, 'El motivo debe tener al menos 3 caracteres.')
    .max(300, 'El motivo no puede superar 300 caracteres.'),
  version: VersionSchema,
});

export const PreviewTemplateSchema = z.object({
  facturaId: z.string().uuid('El identificador de factura no es válido.').optional(),
  asuntoDraft: z.string().max(200, 'El asunto no puede superar 200 caracteres.').nullable().optional(),
  contenidoDraft: z.string().max(4000, 'El contenido no puede superar 4000 caracteres.').optional(),
});

export const TestSendTemplateSchema = z.object({
  destino: z
    .string({ error: 'Indique el destino de prueba (email o teléfono E.164).' })
    .trim()
    .min(3, 'Indique un destino válido.')
    .max(180, 'El destino no puede superar 180 caracteres.'),
  nombreDestinatario: z
    .string()
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres.')
    .max(120, 'El nombre no puede superar 120 caracteres.')
    .default('Destinatario de prueba'),
  facturaId: z.string().uuid('El identificador de factura no es válido.').optional(),
  fechaEnvioSimulada: BusinessDateSchema.optional(),
  bypassCalendarioLaboral: z.boolean().default(true),
});

/* ------------------------------------------- DTOs ------------------------------------------- */

export const TemplateVersionPublicSchema = z.object({
  id: z.string(),
  plantillaId: z.string(),
  numeroVersion: z.number().int(),
  asunto: z.string().nullable(),
  contenido: z.string(),
  motivoCambio: z.string(),
  creadoPorUsuarioId: z.string(),
  createdAt: z.string(),
});

export const TemplatePublicSchema = z.object({
  id: z.string(),
  codigo: CodigoPlantillaSchema,
  nombre: z.string(),
  tipo: TipoPlantillaSchema,
  canal: CanalEnvioSchema,
  idioma: IdiomaContactoSchema,
  asunto: z.string().nullable(),
  contenido: z.string(),
  versionActual: z.number().int(),
  activa: z.boolean(),
  creadoPorUsuarioId: z.string(),
  actualizadoPorUsuarioId: z.string(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const TemplateDetailSchema = TemplatePublicSchema.extend({
  versiones: z.array(TemplateVersionPublicSchema),
  variablesPermitidas: z.array(z.string()),
});

export const TemplatePreviewSchema = z.object({
  plantillaId: z.string(),
  codigo: CodigoPlantillaSchema,
  canal: CanalEnvioSchema,
  idioma: IdiomaContactoSchema,
  asuntoRenderizado: z.string().nullable(),
  contenidoRenderizado: z.string(),
  variablesDetectadas: z.array(z.string()),
  contextoUsado: z.enum(['FACTURA_REAL', 'MUESTRA_SINTETICA']),
  facturaNumero: z.string().nullable(),
});

export const TemplatesListResponseSchema = z.object({
  items: z.array(TemplatePublicSchema),
  variablesPermitidas: z.array(z.string()),
});
export const TemplateResponseSchema = z.object({ template: TemplateDetailSchema });
export const TemplatePreviewResponseSchema = z.object({ preview: TemplatePreviewSchema });

export type CodigoPlantilla = z.infer<typeof CodigoPlantillaSchema>;
export type TipoPlantilla = z.infer<typeof TipoPlantillaSchema>;
export type CanalEnvio = z.infer<typeof CanalEnvioSchema>;
export type ListTemplatesQuery = z.infer<typeof ListTemplatesQuerySchema>;
export type CreateTemplateRequest = z.infer<typeof CreateTemplateSchema>;
export type UpdateTemplateRequest = z.infer<typeof UpdateTemplateSchema>;
export type RestoreTemplateVersionRequest = z.infer<typeof RestoreTemplateVersionSchema>;
export type PreviewTemplateRequest = z.infer<typeof PreviewTemplateSchema>;
export type TestSendTemplateRequest = z.infer<typeof TestSendTemplateSchema>;
export type TemplateVersionPublic = z.infer<typeof TemplateVersionPublicSchema>;
export type TemplatePublic = z.infer<typeof TemplatePublicSchema>;
export type TemplateDetail = z.infer<typeof TemplateDetailSchema>;
export type TemplatePreviewResponse = z.infer<typeof TemplatePreviewResponseSchema>;
export type TemplatesListResponse = z.infer<typeof TemplatesListResponseSchema>;
