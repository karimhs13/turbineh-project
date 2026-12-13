import { z } from 'zod';

/** Etiquetas operativas (FR-82, RB-31): clasificación libre, visualmente separada de los estados contables. */

export const ColorEtiquetaSchema = z.enum(['slate', 'blue', 'emerald', 'amber', 'rose', 'violet', 'cyan'], {
  error: 'Seleccione un color válido para la etiqueta.',
});

const TagNombreSchema = z
  .string({ error: 'El nombre de la etiqueta es obligatorio.' })
  .trim()
  .min(2, 'El nombre de la etiqueta debe tener al menos 2 caracteres.')
  .max(40, 'El nombre de la etiqueta no puede superar 40 caracteres.');

const TagDescripcionSchema = z
  .string()
  .trim()
  .max(200, 'La descripción no puede superar 200 caracteres.')
  .nullable()
  .optional()
  .transform((v) => (v === undefined || v === null || v.length === 0 ? null : v));

export const CreateTagRequestSchema = z.object({
  nombre: TagNombreSchema,
  descripcion: TagDescripcionSchema,
  color: ColorEtiquetaSchema.default('slate'),
});

export const UpdateTagRequestSchema = z
  .object({
    nombre: TagNombreSchema.optional(),
    descripcion: z
      .string()
      .trim()
      .max(200, 'La descripción no puede superar 200 caracteres.')
      .nullable()
      .optional(),
    color: ColorEtiquetaSchema.optional(),
  })
  .refine((v) => v.nombre !== undefined || v.descripcion !== undefined || v.color !== undefined, {
    message: 'Indique al menos un campo a modificar.',
    path: ['nombre'],
  });

/** Representación mínima para pills de etiqueta en listados y fichas. */
export const TagRefSchema = z.object({
  id: z.string(),
  nombre: z.string(),
  color: ColorEtiquetaSchema,
});

export const TagPublicSchema = TagRefSchema.extend({
  descripcion: z.string().nullable(),
  /** Nº de clientes visibles para el actor que tienen asignada la etiqueta. */
  clientesCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const TagsListResponseSchema = z.object({ items: z.array(TagPublicSchema) });
export const TagResponseSchema = z.object({ tag: TagPublicSchema });

export type ColorEtiqueta = z.infer<typeof ColorEtiquetaSchema>;
export type CreateTagRequest = z.infer<typeof CreateTagRequestSchema>;
export type UpdateTagRequest = z.infer<typeof UpdateTagRequestSchema>;
export type TagRef = z.infer<typeof TagRefSchema>;
export type TagPublic = z.infer<typeof TagPublicSchema>;
export type TagsListResponse = z.infer<typeof TagsListResponseSchema>;
