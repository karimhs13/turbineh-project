import { z } from 'zod';
import { diffDaysBusinessDate, parseBusinessDate, parseUtcIso } from '../datetime';
import {
  ALCANCE_REPORTING_VALUES,
  DASHBOARD_DRILLDOWN_METRIC_VALUES,
  DASHBOARD_GRANULARITY_VALUES,
  ESTADO_INFORME_TEMPORAL_VALUES,
  ESTADO_PROGRESO_OBJETIVO_VALUES,
  FORMATO_INFORME_VALUES,
  PERIODICIDAD_OBJETIVO_VALUES,
  SEARCH_CATEGORY_VALUES,
  TIPO_CAMBIO_OBJETIVO_VALUES,
  TIPO_INFORME_VALUES,
  TIPO_OBJETIVO_VALUES,
  type SearchCategory,
} from '../reporting';
import { IsoCurrencySchema, UserRefSchema, VersionSchema } from './billing-catalog';
import { BusinessDateSchema } from './subscriptions';

export type UserRef = z.infer<typeof UserRefSchema>;

/**
 * Contratos Zod compartidos del Módulo 6 (Reporting — SLICE-11):
 * Dashboard Financiero, Drill-Down, Objetivos, Informes (CSV/PDF), Vistas Guardadas y Búsqueda Global.
 * Todos los importes van en céntimos enteros (`INTEGER`) y porcentajes en puntos básicos (`INTEGER`).
 */

const UuidSchema = z.string().uuid('El identificador no es válido.');

const UTC_ISO_MESSAGE = 'La marca temporal UTC debe tener formato YYYY-MM-DDTHH:mm:ss.sssZ.';
export const UtcIsoSchema = z.string({ error: UTC_ISO_MESSAGE }).refine((value) => {
  try {
    parseUtcIso(value);
    return true;
  } catch {
    return false;
  }
}, UTC_ISO_MESSAGE);

const OptionalNullableNotesSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z.string().trim().max(500, 'Las notas no pueden superar 500 caracteres.').nullable().optional(),
);

const OptionalNullableDescSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z.string().trim().max(300, 'La descripción no puede superar 300 caracteres.').nullable().optional(),
);

const QueryBoolSchema = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'boolean') return val;
  if (val === 'true' || val === '1') return true;
  if (val === 'false' || val === '0') return false;
  return val;
}, z.boolean().optional());

export const DashboardGranularitySchema = z.enum(DASHBOARD_GRANULARITY_VALUES, {
  error: 'Seleccione una granularidad válida (SEMANA, MES o ANIO).',
});
export const DashboardDrilldownMetricSchema = z.enum(DASHBOARD_DRILLDOWN_METRIC_VALUES, {
  error: 'Seleccione una métrica de desglose válida.',
});
export const TipoObjetivoSchema = z.enum(TIPO_OBJETIVO_VALUES, {
  error: 'Seleccione un tipo de objetivo válido (FACTURACION o COBRO).',
});
export const PeriodicidadObjetivoSchema = z.enum(PERIODICIDAD_OBJETIVO_VALUES, {
  error: 'Seleccione una periodicidad válida (MENSUAL o ANUAL).',
});
export const TipoCambioObjetivoSchema = z.enum(TIPO_CAMBIO_OBJETIVO_VALUES);
export const EstadoProgresoObjetivoSchema = z.enum(ESTADO_PROGRESO_OBJETIVO_VALUES);
export const FormatoInformeSchema = z.enum(FORMATO_INFORME_VALUES, {
  error: 'Seleccione un formato de exportación válido (CSV o PDF).',
});
export const TipoInformeSchema = z.enum(TIPO_INFORME_VALUES, {
  error: 'Seleccione un tipo de informe válido.',
});
export const EstadoInformeTemporalSchema = z.enum(ESTADO_INFORME_TEMPORAL_VALUES);
export const AlcanceReportingSchema = z.enum(ALCANCE_REPORTING_VALUES);
export const SearchCategorySchema = z.enum(SEARCH_CATEGORY_VALUES);

/* ------------------------------------------------------------------------------------------------
 * 1. Dashboard Financiero y Drill-Down (FR-13, FR-30, FR-67, FR-88)
 * ---------------------------------------------------------------------------------------------- */

const DashboardQueryBaseObject = z.object({
  granularity: DashboardGranularitySchema.default('MES'),
  fechaReferencia: BusinessDateSchema.optional(),
  desde: BusinessDateSchema.optional(),
  hasta: BusinessDateSchema.optional(),
  clienteId: UuidSchema.optional(),
  divisa: IsoCurrencySchema.optional(),
});

function validateDateRangePair(
  data: { desde?: string | undefined; hasta?: string | undefined },
  ctx: z.RefinementCtx,
  requireBoth: boolean,
  maxDays?: number,
): void {
  if (requireBoth && ((data.desde !== undefined && data.hasta === undefined) || (data.desde === undefined && data.hasta !== undefined))) {
    ctx.addIssue({
      code: 'custom',
      path: data.desde === undefined ? ['desde'] : ['hasta'],
      message: 'Debe indicar tanto "desde" como "hasta" para consultar un rango personalizado.',
    });
    return;
  }
  if (data.desde !== undefined && data.hasta !== undefined) {
    const d = parseBusinessDate(data.desde);
    const h = parseBusinessDate(data.hasta);
    const diff = diffDaysBusinessDate(d, h);
    if (diff < 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['hasta'],
        message: 'La fecha "hasta" debe ser igual o posterior a la fecha "desde".',
      });
    } else if (maxDays !== undefined && diff > maxDays) {
      ctx.addIssue({
        code: 'custom',
        path: ['hasta'],
        message: `El rango personalizado no puede superar ${maxDays} días.`,
      });
    }
  }
}

export const DashboardQuerySchema = DashboardQueryBaseObject.superRefine((data, ctx) => {
  validateDateRangePair(data, ctx, true, 366);
});

export type DashboardQuery = z.infer<typeof DashboardQuerySchema>;

export const DashboardDrilldownQuerySchema = DashboardQueryBaseObject.extend({
  metric: DashboardDrilldownMetricSchema,
  limit: z.coerce
    .number({ error: 'El límite debe ser un número entero.' })
    .int('El límite debe ser un número entero.')
    .min(1, 'El límite mínimo es 1.')
    .max(100, 'El límite máximo es 100.')
    .default(25),
  offset: z.coerce
    .number({ error: 'El desplazamiento debe ser un número entero.' })
    .int('El desplazamiento debe ser un número entero.')
    .min(0, 'El desplazamiento no puede ser negativo.')
    .default(0),
}).superRefine((data, ctx) => {
  validateDateRangePair(data, ctx, true, 366);
});

export type DashboardDrilldownQuery = z.infer<typeof DashboardDrilldownQuerySchema>;

export const DashboardKpisSchema = z.object({
  facturadoBrutoCents: z.number().int(),
  rectificadoCents: z.number().int(),
  facturadoNetoCents: z.number().int(),
  cobradoCents: z.number().int(),
  pendientePeriodoCents: z.number().int(),
  pendienteAcumuladoCents: z.number().int(),
  vencidoPeriodoCents: z.number().int(),
  vencidoAcumuladoCents: z.number().int(),
  incobrableCents: z.number().int(),
  mrrSuscripcionesActivasCents: z.number().int(),
  suscripcionesActivasCount: z.number().int().nonnegative(),
  suscripcionesSinTasaCambioCount: z.number().int().nonnegative(),
  tasaCobroBps: z.number().int().nonnegative(),
  facturasEmitidasCount: z.number().int().nonnegative(),
  rectificativasEmitidasCount: z.number().int().nonnegative(),
  conciliacionesActivasCount: z.number().int().nonnegative(),
});

export type DashboardKpis = z.infer<typeof DashboardKpisSchema>;

export const DashboardTimeSeriesPointSchema = z.object({
  bucketKey: z.string(),
  label: z.string(),
  fechaInicio: BusinessDateSchema,
  fechaFin: BusinessDateSchema,
  facturadoBrutoCents: z.number().int(),
  rectificadoCents: z.number().int(),
  facturadoNetoCents: z.number().int(),
  cobradoCents: z.number().int(),
  pendienteCents: z.number().int(),
  vencidoCents: z.number().int(),
  incobrableCents: z.number().int(),
});

export type DashboardTimeSeriesPoint = z.infer<typeof DashboardTimeSeriesPointSchema>;

export const DashboardStatusBreakdownSchema = z.object({
  estado: z.string(),
  count: z.number().int().nonnegative(),
  importeMonedaBaseCents: z.number().int(),
  saldoPendienteMonedaBaseCents: z.number().int(),
});

export const DashboardCategoryBreakdownSchema = z.object({
  categoria: z.string(),
  count: z.number().int().nonnegative(),
  importeMonedaBaseCents: z.number().int(),
});

export const DashboardCurrencyBreakdownSchema = z.object({
  divisa: z.string(),
  count: z.number().int().nonnegative(),
  importeOriginalCents: z.number().int(),
  importeMonedaBaseCents: z.number().int(),
});

export const ObjectiveProgressDtoSchema = z.object({
  id: UuidSchema,
  nombre: z.string(),
  tipo: TipoObjetivoSchema,
  periodicidad: PeriodicidadObjetivoSchema,
  periodo: z.string(),
  divisaBase: z.string(),
  fechaInicio: BusinessDateSchema,
  fechaFin: BusinessDateSchema,
  notas: z.string().nullable(),
  activo: z.boolean(),
  importeObjetivoCents: z.number().int().positive(),
  importeActualCents: z.number().int(),
  restanteCents: z.number().int().nonnegative(),
  progresoBps: z.number().int().nonnegative(),
  estadoProgreso: EstadoProgresoObjetivoSchema,
  version: z.number().int().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ObjectiveProgressDto = z.infer<typeof ObjectiveProgressDtoSchema>;

export const DashboardResponseSchema = z.object({
  alcance: AlcanceReportingSchema,
  monedaBase: z.string(),
  granularity: DashboardGranularitySchema,
  fechaReferencia: BusinessDateSchema,
  desde: BusinessDateSchema,
  hasta: BusinessDateSchema,
  etiquetaPeriodo: z.string(),
  filtros: z.object({
    clienteId: UuidSchema.nullable(),
    divisa: z.string().nullable(),
  }),
  kpis: DashboardKpisSchema,
  series: z.array(DashboardTimeSeriesPointSchema),
  desgloseEstados: z.array(DashboardStatusBreakdownSchema),
  desgloseCategorias: z.array(DashboardCategoryBreakdownSchema),
  desgloseDivisas: z.array(DashboardCurrencyBreakdownSchema),
  objetivos: z.array(ObjectiveProgressDtoSchema),
});

export type DashboardResponse = z.infer<typeof DashboardResponseSchema>;

export const DrilldownItemDtoSchema = z.object({
  id: z.string(),
  entidadTipo: z.enum(['FACTURA', 'RECTIFICATIVA', 'CONCILIACION', 'EXPEDIENTE_INCOBRABLE', 'SUSCRIPCION']),
  referencia: z.string(),
  clienteId: UuidSchema,
  clienteNombre: z.string(),
  fecha: BusinessDateSchema,
  estado: z.string(),
  divisaOriginal: z.string(),
  importeOriginalCents: z.number().int(),
  importeMonedaBaseCents: z.number().int(),
  tasaCambioMicros: z.number().int().nullable(),
  detalle: z.string().nullable(),
  route: z.string(),
});

export type DrilldownItemDto = z.infer<typeof DrilldownItemDtoSchema>;

export const DashboardDrilldownResponseSchema = z.object({
  alcance: AlcanceReportingSchema,
  monedaBase: z.string(),
  metric: DashboardDrilldownMetricSchema,
  desde: BusinessDateSchema,
  hasta: BusinessDateSchema,
  fechaReferencia: BusinessDateSchema,
  totalMonedaBaseCents: z.number().int(),
  totalItems: z.number().int().nonnegative(),
  limit: z.number().int().min(1).max(100),
  offset: z.number().int().nonnegative(),
  items: z.array(DrilldownItemDtoSchema),
});

export type DashboardDrilldownResponse = z.infer<typeof DashboardDrilldownResponseSchema>;

/* ------------------------------------------------------------------------------------------------
 * 2. Objetivos Financieros e Historial Inmutable (FR-24, FR-25, NFR-18, A-03)
 * ---------------------------------------------------------------------------------------------- */

export const ListObjectivesQuerySchema = z.object({
  tipo: TipoObjetivoSchema.optional(),
  periodicidad: PeriodicidadObjetivoSchema.optional(),
  activo: QueryBoolSchema,
  fechaReferencia: BusinessDateSchema.optional(),
});

export type ListObjectivesQuery = z.infer<typeof ListObjectivesQuerySchema>;

export const CreateObjectiveRequestSchema = z
  .object({
    nombre: z
      .string({ error: 'El nombre del objetivo es obligatorio.' })
      .trim()
      .min(3, 'El nombre del objetivo debe tener al menos 3 caracteres.')
      .max(120, 'El nombre del objetivo no puede superar 120 caracteres.'),
    tipo: TipoObjetivoSchema,
    periodicidad: PeriodicidadObjetivoSchema,
    periodo: z.string({ error: 'El periodo es obligatorio.' }).trim(),
    importeObjetivoCents: z
      .number({ error: 'El importe objetivo debe ser un número entero en céntimos.' })
      .int('El importe objetivo debe expresarse en céntimos enteros.')
      .positive('El importe objetivo debe ser mayor que 0 céntimos.')
      .max(100_000_000_000, 'El importe objetivo excede el máximo permitido.'),
    notas: OptionalNullableNotesSchema,
    motivo: z
      .string()
      .trim()
      .min(3, 'Indique el motivo del alta del objetivo.')
      .max(300, 'El motivo no puede superar 300 caracteres.')
      .default('Configuración inicial de objetivo'),
  })
  .superRefine((data, ctx) => {
    if (data.periodicidad === 'MENSUAL') {
      const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(data.periodo);
      if (!match) {
        ctx.addIssue({
          code: 'custom',
          path: ['periodo'],
          message: 'Para periodicidad MENSUAL, el periodo debe tener formato YYYY-MM (p. ej. 2026-12).',
        });
        return;
      }
      const year = Number(match[1]);
      if (year < 2020 || year > 2099) {
        ctx.addIssue({
          code: 'custom',
          path: ['periodo'],
          message: 'El año del periodo debe estar comprendido entre 2020 y 2099.',
        });
      }
    } else {
      const match = /^(\d{4})$/.exec(data.periodo);
      if (!match) {
        ctx.addIssue({
          code: 'custom',
          path: ['periodo'],
          message: 'Para periodicidad ANUAL, el periodo debe tener formato YYYY (p. ej. 2026).',
        });
        return;
      }
      const year = Number(match[1]);
      if (year < 2020 || year > 2099) {
        ctx.addIssue({
          code: 'custom',
          path: ['periodo'],
          message: 'El año del periodo debe estar comprendido entre 2020 y 2099.',
        });
      }
    }
  });

export type CreateObjectiveRequest = z.infer<typeof CreateObjectiveRequestSchema>;

export const UpdateObjectiveRequestSchema = z
  .object({
    nombre: z
      .string()
      .trim()
      .min(3, 'El nombre del objetivo debe tener al menos 3 caracteres.')
      .max(120, 'El nombre del objetivo no puede superar 120 caracteres.')
      .optional(),
    importeObjetivoCents: z
      .number({ error: 'El importe objetivo debe ser un número entero en céntimos.' })
      .int('El importe objetivo debe expresarse en céntimos enteros.')
      .positive('El importe objetivo debe ser mayor que 0 céntimos.')
      .max(100_000_000_000, 'El importe objetivo excede el máximo permitido.')
      .optional(),
    notas: OptionalNullableNotesSchema,
    motivo: z
      .string({ error: 'Debe indicar el motivo del cambio para el historial de auditoría.' })
      .trim()
      .min(3, 'Debe indicar el motivo del cambio para el historial de auditoría.')
      .max(300, 'El motivo no puede superar 300 caracteres.'),
    version: VersionSchema,
  })
  .refine(
    (data) => data.nombre !== undefined || data.importeObjetivoCents !== undefined || data.notas !== undefined,
    { message: 'Debe indicar al menos un campo a modificar (nombre, importeObjetivoCents o notas).' },
  );

export type UpdateObjectiveRequest = z.infer<typeof UpdateObjectiveRequestSchema>;

export const ToggleObjectiveRequestSchema = z.object({
  motivo: z
    .string({ error: 'Debe indicar el motivo del cambio para el historial de auditoría.' })
    .trim()
    .min(3, 'Debe indicar el motivo del cambio (mínimo 3 caracteres).')
    .max(300, 'El motivo no puede superar 300 caracteres.'),
  version: VersionSchema,
});

export type ToggleObjectiveRequest = z.infer<typeof ToggleObjectiveRequestSchema>;

export const ObjectiveHistoryEntryDtoSchema = z.object({
  id: UuidSchema,
  objetivoId: UuidSchema,
  tipoCambio: TipoCambioObjetivoSchema,
  nombreAnterior: z.string().nullable(),
  nombreNuevo: z.string(),
  importeAnteriorCents: z.number().int().nullable(),
  importeNuevoCents: z.number().int().positive(),
  fechaInicioAnterior: BusinessDateSchema.nullable(),
  fechaInicioNueva: BusinessDateSchema,
  fechaFinAnterior: BusinessDateSchema.nullable(),
  fechaFinNueva: BusinessDateSchema,
  activoAnterior: z.boolean().nullable(),
  activoNuevo: z.boolean(),
  motivo: z.string(),
  cambiadoPor: UserRefSchema,
  fechaCambio: z.string(),
});

export type ObjectiveHistoryEntryDto = z.infer<typeof ObjectiveHistoryEntryDtoSchema>;

export const ObjectivesListResponseSchema = z.object({
  alcance: AlcanceReportingSchema,
  monedaBase: z.string(),
  fechaReferencia: BusinessDateSchema,
  items: z.array(ObjectiveProgressDtoSchema),
});

export type ObjectivesListResponse = z.infer<typeof ObjectivesListResponseSchema>;

export const ObjectiveHistoryResponseSchema = z.object({
  objetivoId: UuidSchema,
  nombre: z.string(),
  divisaBase: z.string(),
  items: z.array(ObjectiveHistoryEntryDtoSchema),
});

export type ObjectiveHistoryResponse = z.infer<typeof ObjectiveHistoryResponseSchema>;

/* ------------------------------------------------------------------------------------------------
 * 3. Informes Filtrables, Vistas Guardadas y Exportaciones Temporales (FR-68, FR-69, FR-77, NFR-25/26)
 * ---------------------------------------------------------------------------------------------- */

export const ReportFiltersSchema = z
  .object({
    desde: BusinessDateSchema.optional(),
    hasta: BusinessDateSchema.optional(),
    clienteId: UuidSchema.optional(),
    estados: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
    estado: z.string().trim().min(1).max(40).optional(),
    tipo: z.string().trim().min(1).max(40).optional(),
    divisa: IsoCurrencySchema.optional(),
    sector: z.string().trim().min(1).max(80).optional(),
    categoriaFacturaId: UuidSchema.optional(),
    granularity: DashboardGranularitySchema.optional(),
    fechaReferencia: BusinessDateSchema.optional(),
  })
  .superRefine((data, ctx) => {
    validateDateRangePair(data, ctx, false);
  });

export type ReportFilters = z.infer<typeof ReportFiltersSchema>;

export const CreateSavedReportViewRequestSchema = z.object({
  nombre: z
    .string({ error: 'El nombre de la vista es obligatorio.' })
    .trim()
    .min(2, 'El nombre de la vista debe tener al menos 2 caracteres.')
    .max(100, 'El nombre de la vista no puede superar 100 caracteres.'),
  descripcion: OptionalNullableDescSchema,
  tipoInforme: TipoInformeSchema,
  filtros: ReportFiltersSchema.default({}),
  formatoExportacion: FormatoInformeSchema,
});

export type CreateSavedReportViewRequest = z.infer<typeof CreateSavedReportViewRequestSchema>;

export const UpdateSavedReportViewRequestSchema = z.object({
  nombre: z
    .string({ error: 'El nombre de la vista es obligatorio.' })
    .trim()
    .min(2, 'El nombre de la vista debe tener al menos 2 caracteres.')
    .max(100, 'El nombre de la vista no puede superar 100 caracteres.'),
  descripcion: OptionalNullableDescSchema,
  tipoInforme: TipoInformeSchema,
  filtros: ReportFiltersSchema.default({}),
  formatoExportacion: FormatoInformeSchema,
  version: VersionSchema,
});

export type UpdateSavedReportViewRequest = z.infer<typeof UpdateSavedReportViewRequestSchema>;

export const SavedReportViewDtoSchema = z.object({
  id: UuidSchema,
  usuarioId: UuidSchema,
  nombre: z.string(),
  descripcion: z.string().nullable(),
  tipoInforme: TipoInformeSchema,
  filtros: ReportFiltersSchema,
  formatoExportacion: FormatoInformeSchema,
  version: z.number().int().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type SavedReportViewDto = z.infer<typeof SavedReportViewDtoSchema>;

export const SavedReportViewsListResponseSchema = z.object({
  items: z.array(SavedReportViewDtoSchema),
});

export type SavedReportViewsListResponse = z.infer<typeof SavedReportViewsListResponseSchema>;

export const ExportReportRequestSchema = z.object({
  tipoInforme: TipoInformeSchema,
  formato: FormatoInformeSchema,
  filtros: ReportFiltersSchema.default({}),
  vistaGuardadaId: UuidSchema.optional(),
  retencionHoras: z
    .number({ error: 'Las horas de retención deben ser un número entero.' })
    .int('Las horas de retención deben ser un número entero.')
    .min(1, 'La retención mínima es 1 hora.')
    .max(168, 'La retención máxima es 168 horas (7 días).')
    .default(24),
});

export type ExportReportRequest = z.infer<typeof ExportReportRequestSchema>;

export const ListTempReportsQuerySchema = z.object({
  tipoInforme: TipoInformeSchema.optional(),
  formato: FormatoInformeSchema.optional(),
  estado: EstadoInformeTemporalSchema.optional(),
  usuarioId: UuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ListTempReportsQuery = z.infer<typeof ListTempReportsQuerySchema>;

export const TempReportDtoSchema = z.object({
  id: UuidSchema,
  tipoInforme: TipoInformeSchema,
  formato: FormatoInformeSchema,
  nombreArchivo: z.string(),
  mimeType: z.string(),
  tamanoBytes: z.number().int().nonnegative(),
  sha256: z.string(),
  filtros: ReportFiltersSchema,
  alcancePermiso: AlcanceReportingSchema,
  numRegistros: z.number().int().nonnegative(),
  estado: EstadoInformeTemporalSchema,
  retencionHoras: z.number().int().min(1).max(168),
  expiresAt: z.string(),
  deletedAt: z.string().nullable(),
  vistaGuardadaId: UuidSchema.nullable(),
  solicitadoPor: UserRefSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  downloadPath: z.string(),
});

export type TempReportDto = z.infer<typeof TempReportDtoSchema>;

export const TempReportsListResponseSchema = z.object({
  totalItems: z.number().int().nonnegative(),
  limit: z.number().int().min(1).max(100),
  offset: z.number().int().nonnegative(),
  items: z.array(TempReportDtoSchema),
});

export type TempReportsListResponse = z.infer<typeof TempReportsListResponseSchema>;

export const CleanupTempReportsRequestSchema = z.object({
  fechaCorteUtc: UtcIsoSchema.optional(),
});

export type CleanupTempReportsRequest = z.infer<typeof CleanupTempReportsRequestSchema>;

export const CleanupTempReportsResponseSchema = z.object({
  fechaCorteUtc: z.string(),
  evaluados: z.number().int().nonnegative(),
  eliminados: z.number().int().nonnegative(),
  fallidos: z.number().int().nonnegative(),
  errores: z.array(
    z.object({
      informeId: z.string(),
      r2Key: z.string(),
      mensaje: z.string(),
    }),
  ),
});

export type CleanupTempReportsResponse = z.infer<typeof CleanupTempReportsResponseSchema>;

/* ------------------------------------------------------------------------------------------------
 * 4. Búsqueda Global Multisectorial (FR-41, FR-69, Q-09)
 * ---------------------------------------------------------------------------------------------- */

const SEARCH_CATEGORY_SET = new Set<string>(SEARCH_CATEGORY_VALUES);

export const GlobalSearchQuerySchema = z.object({
  q: z
    .string({ error: 'Introduzca un término de búsqueda.' })
    .trim()
    .min(2, 'Introduzca al menos 2 caracteres para buscar.')
    .max(100, 'La búsqueda no puede superar 100 caracteres.'),
  categories: z
    .string()
    .optional()
    .transform((raw, ctx): SearchCategory[] => {
      if (raw === undefined || raw.trim() === '') return [...SEARCH_CATEGORY_VALUES];
      const parts = raw
        .split(',')
        .map((p) => p.trim().toUpperCase())
        .filter((p) => p.length > 0);
      if (parts.length === 0) return [...SEARCH_CATEGORY_VALUES];
      const unique: SearchCategory[] = [];
      for (const part of parts) {
        if (!SEARCH_CATEGORY_SET.has(part)) {
          ctx.addIssue({
            code: 'custom',
            message: `Categoría de búsqueda desconocida: "${part}".`,
          });
          return z.NEVER;
        }
        const cat = part as SearchCategory;
        if (!unique.includes(cat)) unique.push(cat);
      }
      return unique;
    }),
  limitPerCategory: z.coerce
    .number({ error: 'El límite por categoría debe ser un número entero.' })
    .int('El límite por categoría debe ser un número entero.')
    .min(1, 'El límite por categoría mínimo es 1.')
    .max(20, 'El límite por categoría máximo es 20.')
    .default(5),
});

export type GlobalSearchQuery = z.infer<typeof GlobalSearchQuerySchema>;

export const SearchResultItemDtoSchema = z.object({
  category: SearchCategorySchema,
  id: z.string(),
  title: z.string(),
  subtitle: z.string(),
  badge: z.string().nullable(),
  route: z.string(),
  updatedAt: z.string(),
});

export type SearchResultItemDto = z.infer<typeof SearchResultItemDtoSchema>;

export const GlobalSearchCategoryGroupSchema = z.object({
  category: SearchCategorySchema,
  total: z.number().int().nonnegative(),
  items: z.array(SearchResultItemDtoSchema),
});

export type GlobalSearchCategoryGroup = z.infer<typeof GlobalSearchCategoryGroupSchema>;

export const GlobalSearchResponseSchema = z.object({
  q: z.string(),
  alcance: AlcanceReportingSchema,
  totalResults: z.number().int().nonnegative(),
  groups: z.array(GlobalSearchCategoryGroupSchema),
});

export type GlobalSearchResponse = z.infer<typeof GlobalSearchResponseSchema>;
