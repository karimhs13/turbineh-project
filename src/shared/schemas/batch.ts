import { z } from 'zod';
import {
  ENTIDAD_ITEM_BATCH_VALUES,
  ESTADO_ITEM_BATCH_VALUES,
  ESTADO_TAREA_BATCH_VALUES,
  ORIGEN_TAREA_BATCH_VALUES,
  TIPO_PROCESO_BATCH_VALUES,
} from '../batch';
import { ComponentCheckSchema } from './health';
import { BusinessDateSchema } from './subscriptions';

/**
 * Esquemas Zod y DTOs REST de Tareas Batch Idempotentes, Modo Demo y Panel de Salud (SLICE-08).
 */

export const TipoProcesoBatchSchema = z.enum(TIPO_PROCESO_BATCH_VALUES, {
  error: 'Tipo de proceso batch no válido.',
});

export const OrigenTareaBatchSchema = z.enum(ORIGEN_TAREA_BATCH_VALUES, {
  error: 'Origen de tarea batch no válido.',
});

export const EstadoTareaBatchSchema = z.enum(ESTADO_TAREA_BATCH_VALUES, {
  error: 'Estado de tarea batch no válido.',
});

export const EstadoItemBatchSchema = z.enum(ESTADO_ITEM_BATCH_VALUES, {
  error: 'Estado de elemento batch no válido.',
});

export const EntidadItemBatchSchema = z.enum(ENTIDAD_ITEM_BATCH_VALUES, {
  error: 'Tipo de entidad de elemento batch no válido.',
});

/* ----------------------------------------- Peticiones ----------------------------------------- */

export const ListBatchTasksQuerySchema = z
  .object({
    tipoProceso: TipoProcesoBatchSchema.optional(),
    estado: EstadoTareaBatchSchema.optional(),
    origen: OrigenTareaBatchSchema.optional(),
    fechaDesde: BusinessDateSchema.optional(),
    fechaHasta: BusinessDateSchema.optional(),
    limit: z.coerce
      .number({ error: 'El límite debe ser un número.' })
      .int('El límite debe ser un entero.')
      .min(1, 'El límite mínimo es 1.')
      .max(100, 'El límite máximo es 100.')
      .default(20),
    offset: z.coerce
      .number({ error: 'El desplazamiento debe ser un número.' })
      .int('El desplazamiento debe ser un entero.')
      .min(0, 'El desplazamiento mínimo es 0.')
      .default(0),
  })
  .refine(
    (q) => q.fechaDesde === undefined || q.fechaHasta === undefined || q.fechaDesde <= q.fechaHasta,
    {
      path: ['fechaDesde'],
      message: 'La fecha de inicio no puede ser posterior a la fecha de fin.',
    },
  );

export const GetBatchTaskQuerySchema = z.object({
  estadoItem: EstadoItemBatchSchema.optional(),
  limit: z.coerce
    .number({ error: 'El límite debe ser un número.' })
    .int('El límite debe ser un entero.')
    .min(1, 'El límite mínimo es 1.')
    .max(100, 'El límite máximo es 100.')
    .default(50),
  offset: z.coerce
    .number({ error: 'El desplazamiento debe ser un número.' })
    .int('El desplazamiento debe ser un entero.')
    .min(0, 'El desplazamiento mínimo es 0.')
    .default(0),
});

export const PreviewBatchTaskRequestSchema = z.object({
  tipoProceso: TipoProcesoBatchSchema,
  fechaNegocio: BusinessDateSchema,
  enviarFacturas: z.boolean().default(true),
});

export const RunBatchTaskRequestSchema = z.object({
  tipoProceso: TipoProcesoBatchSchema,
  fechaNegocio: BusinessDateSchema,
  confirmado: z.literal(true, {
    error: 'Debe confirmar explícitamente la ejecución de la tarea batch (FR-81).',
  }),
  enviarFacturas: z.boolean().default(true),
  falloForzadoEnIndice: z
    .number({ error: 'El índice de fallo forzado debe ser un número entero.' })
    .int('El índice de fallo forzado debe ser un número entero.')
    .min(0, 'El índice de fallo forzado mínimo es 0.')
    .max(500, 'El índice de fallo forzado máximo es 500.')
    .optional(),
});

export const ResumeBatchTaskRequestSchema = z.object({
  confirmado: z.literal(true, {
    error: 'Debe confirmar explícitamente la reanudación de la tarea batch (FR-81).',
  }),
  enviarFacturas: z.boolean().optional(),
  falloForzadoEnIndice: z
    .number({ error: 'El índice de fallo forzado debe ser un número entero.' })
    .int('El índice de fallo forzado debe ser un número entero.')
    .min(0, 'El índice de fallo forzado mínimo es 0.')
    .max(500, 'El índice de fallo forzado máximo es 500.')
    .optional(),
});

/* ------------------------------------------- DTOs ------------------------------------------- */

export const BatchTaskSummarySchema = z.object({
  id: z.string(),
  nombre: z.string(),
  tipoProceso: TipoProcesoBatchSchema,
  origen: OrigenTareaBatchSchema,
  fechaNegocio: z.string(),
  periodoObjetivo: z.string().nullable(),
  claveIdempotencia: z.string(),
  estado: EstadoTareaBatchSchema,
  fechaInicio: z.string(),
  fechaFin: z.string().nullable(),
  duracionMs: z.number().int().nonnegative().nullable(),
  numeroReintentos: z.number().int().nonnegative(),
  totalElementos: z.number().int().nonnegative(),
  elementosProcesados: z.number().int().nonnegative(),
  elementosExitosos: z.number().int().nonnegative(),
  elementosOmitidos: z.number().int().nonnegative(),
  elementosFallidos: z.number().int().nonnegative(),
  motivoFalloGlobal: z.string().nullable(),
  resumen: z.record(z.string(), z.unknown()).nullable(),
  iniciadoPorUsuarioId: z.string().nullable(),
  iniciadoPorNombre: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const BatchTaskItemPublicSchema = z.object({
  id: z.string(),
  tareaBatchId: z.string(),
  claveElemento: z.string(),
  claveIdempotenciaGlobal: z.string(),
  orden: z.number().int().min(1),
  entidadTipo: EntidadItemBatchSchema,
  entidadId: z.string(),
  clienteId: z.string().nullable(),
  clienteNombre: z.string().nullable(),
  suscripcionId: z.string().nullable(),
  facturaId: z.string().nullable(),
  facturaNumero: z.string().nullable(),
  estado: EstadoItemBatchSchema,
  codigoResultado: z.string(),
  detalle: z.string(),
  datos: z.record(z.string(), z.unknown()).nullable(),
  procesadoEn: z.string(),
});

export const BatchDeliveriesSummarySchema = z.object({
  total: z.number().int().nonnegative(),
  entregados: z.number().int().nonnegative(),
  enviados: z.number().int().nonnegative(),
  pendientes: z.number().int().nonnegative(),
  aplazados: z.number().int().nonnegative(),
  fallidos: z.number().int().nonnegative(),
});

export const BatchTasksListResponseSchema = z.object({
  items: z.array(BatchTaskSummarySchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int(),
  offset: z.number().int(),
});

export const BatchTaskDetailResponseSchema = z.object({
  tarea: BatchTaskSummarySchema,
  items: z.array(BatchTaskItemPublicSchema),
  totalItems: z.number().int().nonnegative(),
  limit: z.number().int(),
  offset: z.number().int(),
  enviosResumen: BatchDeliveriesSummarySchema,
});

export const BatchPreviewItemSchema = z.object({
  claveElemento: z.string(),
  entidadTipo: EntidadItemBatchSchema,
  entidadId: z.string(),
  etiqueta: z.string(),
  accionPrevista: z.enum(['PROCESAR', 'OMITIR', 'CON_ERROR_PREVISTO']),
  detalle: z.string(),
});

export const BatchPreviewResponseSchema = z.object({
  tipoProceso: TipoProcesoBatchSchema,
  fechaNegocio: z.string(),
  periodoObjetivo: z.string().nullable(),
  claveIdempotencia: z.string(),
  tareaExistente: z
    .object({
      id: z.string(),
      estado: EstadoTareaBatchSchema,
      elementosExitosos: z.number().int().nonnegative(),
      elementosOmitidos: z.number().int().nonnegative(),
      elementosFallidos: z.number().int().nonnegative(),
    })
    .nullable(),
  requiereReanudacion: z.boolean(),
  yaCompletada: z.boolean(),
  totalCandidatos: z.number().int().nonnegative(),
  estimacionProcesar: z.number().int().nonnegative(),
  estimacionOmitir: z.number().int().nonnegative(),
  estimacionAdvertencias: z.number().int().nonnegative(),
  advertencias: z.array(z.object({ codigo: z.string(), mensaje: z.string() })),
  muestraElementos: z.array(BatchPreviewItemSchema),
});

export const BatchRunResponseSchema = z.object({
  tarea: BatchTaskSummarySchema,
  alreadyCompleted: z.boolean(),
  resumed: z.boolean(),
  items: z.array(BatchTaskItemPublicSchema),
});

export const ConnectorHealthStatsSchema = z.object({
  canal: z.enum(['EMAIL', 'WHATSAPP']),
  estado: z.enum(['OPERATIVO', 'DEGRADADO']),
  totalIntentos7d: z.number().int().nonnegative(),
  exitosos7d: z.number().int().nonnegative(),
  rebotes7d: z.number().int().nonnegative(),
  erroresConector7d: z.number().int().nonnegative(),
  tasaExitoPorcentaje: z.number().min(0).max(100),
});

export const SystemHealthPanelResponseSchema = z.object({
  timestamp: z.string(),
  estadoGeneral: z.enum(['OPERATIVO', 'DEGRADADO', 'CRITICO']),
  infraestructura: z.object({
    d1: ComponentCheckSchema,
    r2: ComponentCheckSchema,
  }),
  cron: z.object({
    expresion: z.string(),
    ultimaEjecucionCron: BatchTaskSummarySchema.nullable(),
  }),
  tareasBatch: z.object({
    ultimasPorProceso: z.object({
      RECURRING_BILLING: BatchTaskSummarySchema.nullable(),
      PAYMENT_REMINDERS: BatchTaskSummarySchema.nullable(),
      DAILY_MAINTENANCE: BatchTaskSummarySchema.nullable(),
    }),
    ultimos7Dias: z.object({
      totalEjecuciones: z.number().int().nonnegative(),
      completadas: z.number().int().nonnegative(),
      completadasConErrores: z.number().int().nonnegative(),
      fallidas: z.number().int().nonnegative(),
      tasaErrorPorcentaje: z.number().min(0).max(100),
      duracionMediaMs: z.number().int().nonnegative().nullable(),
    }),
  }),
  comunicaciones: z.object({
    pendientesTotal: z.number().int().nonnegative(),
    aplazadosFestivo: z.number().int().nonnegative(),
    fallidosUltimos7Dias: z.number().int().nonnegative(),
    entregadosUltimos7Dias: z.number().int().nonnegative(),
    conectores: z.object({
      EMAIL: ConnectorHealthStatsSchema,
      WHATSAPP: ConnectorHealthStatsSchema,
    }),
  }),
  copiaSeguridad: z.object({
    disponible: z.boolean(),
    ultimaCopia: z
      .object({
        id: z.string(),
        origen: z.enum(['CRON', 'MANUAL']),
        fechaNegocio: z.string(),
        fechaGeneracion: z.string(),
        estado: z.enum(['EN_PROGRESO', 'COMPLETADA', 'FALLIDA', 'EXPIRADA']),
        tamanoBytes: z.number().int().nonnegative(),
        totalTablas: z.number().int().nonnegative(),
        totalRegistros: z.number().int().nonnegative(),
        expiresAt: z.string(),
      })
      .nullable(),
    mensaje: z.string(),
  }),
});

export type ListBatchTasksQuery = z.infer<typeof ListBatchTasksQuerySchema>;
export type GetBatchTaskQuery = z.infer<typeof GetBatchTaskQuerySchema>;
export type PreviewBatchTaskRequest = z.infer<typeof PreviewBatchTaskRequestSchema>;
export type RunBatchTaskRequest = z.infer<typeof RunBatchTaskRequestSchema>;
export type ResumeBatchTaskRequest = z.infer<typeof ResumeBatchTaskRequestSchema>;
export type BatchTaskSummary = z.infer<typeof BatchTaskSummarySchema>;
export type BatchTaskItemPublic = z.infer<typeof BatchTaskItemPublicSchema>;
export type BatchDeliveriesSummary = z.infer<typeof BatchDeliveriesSummarySchema>;
export type BatchTasksListResponse = z.infer<typeof BatchTasksListResponseSchema>;
export type BatchTaskDetailResponse = z.infer<typeof BatchTaskDetailResponseSchema>;
export type BatchPreviewItem = z.infer<typeof BatchPreviewItemSchema>;
export type BatchPreviewResponse = z.infer<typeof BatchPreviewResponseSchema>;
export type BatchRunResponse = z.infer<typeof BatchRunResponseSchema>;
export type ConnectorHealthStats = z.infer<typeof ConnectorHealthStatsSchema>;
export type SystemHealthPanelResponse = z.infer<typeof SystemHealthPanelResponseSchema>;
