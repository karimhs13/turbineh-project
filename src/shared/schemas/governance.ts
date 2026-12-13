import { z } from 'zod';
import { BusinessDateSchema } from './subscriptions';
import { PaginationMetaSchema } from './common';

/**
 * Esquemas Zod y DTOs compartidos del Módulo de Gobierno (SLICE-12):
 * Configuración del Emisor, Periodos Contables, Paquetes para Gestoría,
 * Importación CSV / Facturas Migradas, RGPD (`SolicitudAnonimizacion`),
 * Copias de Seguridad y API Externa Autenticada.
 * Todos los mensajes de error están en español claro de negocio (`NFR-49`).
 */

export const DEFAULT_PARAMETROS_GLOBALES = {
  cadenciaRecordatoriosDias: [0, -3, -1, 2],
  retencionBackupsDias: 30,
  retencionInformesTemporalesHoras: 24,
  apiExternaHabilitada: true,
} as const;

export const API_SCOPES = ['debt:read', 'cancellations:write', 'events:write'] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const ApiScopeSchema = z.enum(API_SCOPES, {
  error: 'Alcance (scope) de API externa no válido.',
});

export const TipoPeriodoContableSchema = z.enum(['MENSUAL', 'TRIMESTRAL'], {
  error: 'El tipo de periodo contable debe ser MENSUAL o TRIMESTRAL.',
});

export const EstadoPeriodoContableSchema = z.enum(['ABIERTO', 'CERRADO'], {
  error: 'Estado de periodo contable no válido.',
});

export const AccionHistorialPeriodoSchema = z.enum(['CREACION', 'CIERRE', 'REAPERTURA'], {
  error: 'Acción de historial de periodo no válida.',
});

export const FormatoPaqueteGestoriaSchema = z.enum(['ZIP_CSV', 'ZIP_COMPLETO'], {
  error: 'El formato del paquete de gestoría debe ser ZIP_CSV o ZIP_COMPLETO.',
});

export const EstadoPaqueteGestoriaSchema = z.enum(['PENDIENTE', 'GENERADO', 'DESCARGADO', 'ERROR'], {
  error: 'Estado de paquete de gestoría no válido.',
});

export const TipoLoteImportacionSchema = z.enum(['CLIENTES_CSV', 'FACTURAS_MIGRADAS'], {
  error: 'Tipo de lote de importación no válido.',
});

export const EstadoLoteImportacionSchema = z.enum(['COMPLETADO', 'COMPLETADO_CON_ERRORES', 'FALLIDO'], {
  error: 'Estado de lote de importación no válido.',
});

export const AlcanceAnonimizacionSchema = z.enum(['CONTACTO_EN_CLIENTE', 'CONTACTO_GLOBAL', 'CLIENTE'], {
  error: 'El alcance RGPD debe ser CONTACTO_EN_CLIENTE, CONTACTO_GLOBAL o CLIENTE.',
});

export const EstadoAnonimizacionSchema = z.enum(['SOLICITADA', 'EJECUTADA', 'RECHAZADA'], {
  error: 'Estado de solicitud RGPD no válido.',
});

export const OrigenCopiaSeguridadSchema = z.enum(['CRON', 'MANUAL'], {
  error: 'Origen de copia de seguridad no válido.',
});

export const EstadoCopiaSeguridadSchema = z.enum(['EN_PROGRESO', 'COMPLETADA', 'FALLIDA', 'EXPIRADA'], {
  error: 'Estado de copia de seguridad no válido.',
});

export const MigratedInvoiceEstadoSchema = z.enum(['EMITIDA', 'VENCIDA', 'PAGADA', 'INCOBRABLE'], {
  error: 'El estado de la factura migrada debe ser EMITIDA, VENCIDA, PAGADA o INCOBRABLE.',
});

/* ------------------------------------------------------------------------------------------------
 * 1. Configuración Global del Emisor + Parámetros Globales (FR-14, FR-21, FR-60, RB-30)
 * ---------------------------------------------------------------------------------------------- */

export const ParametrosGlobalesSchema = z.object({
  cadenciaRecordatoriosDias: z
    .array(
      z
        .number({ error: 'Cada día de cadencia debe ser un entero.' })
        .int('Cada día de cadencia debe ser un número entero.')
        .min(-90, 'El desplazamiento mínimo de recordatorio es -90 días.')
        .max(90, 'El desplazamiento máximo de recordatorio es 90 días.'),
    )
    .min(1, 'Debe configurar al menos un hito de recordatorio.')
    .max(10, 'No se permiten más de 10 hitos en la cadencia de recordatorios.'),
  retencionBackupsDias: z
    .number({ error: 'La retención de copias de seguridad debe ser un número.' })
    .int('La retención de copias de seguridad debe ser un entero.')
    .min(1, 'La retención mínima de copias de seguridad es 1 día.')
    .max(365, 'La retención máxima de copias de seguridad es 365 días.')
    .default(30),
  retencionInformesTemporalesHoras: z
    .number({ error: 'La retención de informes temporales debe ser un número.' })
    .int('La retención de informes temporales debe ser un entero.')
    .min(1, 'La retención mínima de informes temporales es 1 hora.')
    .max(168, 'La retención máxima de informes temporales es 168 horas.')
    .default(24),
  apiExternaHabilitada: z.boolean({
    error: 'El indicador de API externa habilitada debe ser booleano.',
  }),
});

export const UpdateEmitterConfigRequestSchema = z.object({
  version: z
    .number({ error: 'La versión optimista es obligatoria.' })
    .int('La versión debe ser un entero.')
    .min(1, 'La versión debe ser mayor o igual a 1.'),
  nombreEmpresa: z.string().trim().min(2, 'El nombre de la empresa debe tener al menos 2 caracteres.').max(160),
  identificacionFiscal: z.string().trim().min(3, 'La identificación fiscal debe tener al menos 3 caracteres.').max(40),
  direccionFiscal: z.string().trim().min(5, 'La dirección fiscal debe tener al menos 5 caracteres.').max(240),
  codigoPostal: z.string().trim().max(20, 'El código postal no puede superar 20 caracteres.').nullable(),
  ciudad: z.string().trim().min(2, 'La ciudad debe tener al menos 2 caracteres.').max(100),
  pais: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z]{2}$/.test(v), 'El país debe ser un código ISO-2 en mayúsculas (p. ej. ES).'),
  divisaBase: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z]{3}$/.test(v), 'La divisa base debe ser un código ISO-3 en mayúsculas (p. ej. EUR).'),
  emailContacto: z.string().trim().email('Debe indicar un correo de contacto válido.').max(160),
  telefonoContacto: z.string().trim().max(40, 'El teléfono no puede superar 40 caracteres.').nullable(),
  plazoPagoDefectoDias: z
    .number({ error: 'El plazo de pago debe ser un entero.' })
    .int('El plazo de pago debe ser un entero.')
    .min(0, 'El plazo mínimo es 0 días.')
    .max(180, 'El plazo máximo es 180 días.'),
  umbralAprobacionImporteCents: z
    .number({ error: 'El umbral de aprobación por importe debe ser un entero en céntimos.' })
    .int('El umbral de aprobación por importe debe ser un entero en céntimos.')
    .min(0, 'El umbral de aprobación por importe no puede ser negativo.'),
  umbralAprobacionDescuentoBps: z
    .number({ error: 'El umbral de descuento debe ser un entero en puntos básicos.' })
    .int('El umbral de descuento debe ser un entero en puntos básicos.')
    .min(0, 'El umbral mínimo de descuento es 0 bps.')
    .max(10000, 'El umbral máximo de descuento es 10000 bps (100 %).'),
  umbralAutoaprobacionCents: z
    .number({ error: 'El umbral de autoaprobación debe ser un entero en céntimos.' })
    .int('El umbral de autoaprobación debe ser un entero en céntimos.')
    .min(0, 'El umbral de autoaprobación no puede ser negativo.'),
  parametrosGlobales: ParametrosGlobalesSchema,
});

export const EmitterConfigDtoSchema = z.object({
  id: z.string(),
  nombreEmpresa: z.string(),
  identificacionFiscal: z.string(),
  direccionFiscal: z.string(),
  codigoPostal: z.string().nullable(),
  ciudad: z.string(),
  pais: z.string(),
  divisaBase: z.string(),
  emailContacto: z.string(),
  telefonoContacto: z.string().nullable(),
  plazoPagoDefectoDias: z.number().int(),
  umbralAprobacionImporteCents: z.number().int(),
  umbralAprobacionDescuentoBps: z.number().int(),
  umbralAutoaprobacionCents: z.number().int(),
  parametrosGlobales: ParametrosGlobalesSchema,
  version: z.number().int(),
  updatedAt: z.string(),
});

export const CacheStatsSchema = z.object({
  hits: z.number().int().nonnegative(),
  misses: z.number().int().nonnegative(),
  cached: z.boolean(),
});

export const EmitterConfigResponseSchema = z.object({
  config: EmitterConfigDtoSchema,
  cacheStats: CacheStatsSchema,
});

/* ------------------------------------------------------------------------------------------------
 * 2. Periodos Contables (FR-36, RB-08, RB-33)
 * ---------------------------------------------------------------------------------------------- */

const MONTHLY_CODE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const QUARTERLY_CODE_PATTERN = /^\d{4}-Q[1-4]$/;

export const CreateAccountingPeriodRequestSchema = z
  .object({
    tipoPeriodo: TipoPeriodoContableSchema,
    codigoPeriodo: z.string().trim().min(6, 'El código de periodo es obligatorio.').max(12),
  })
  .superRefine((data, ctx) => {
    const upper = data.codigoPeriodo.toUpperCase();
    if (data.tipoPeriodo === 'MENSUAL' && !MONTHLY_CODE_PATTERN.test(upper)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['codigoPeriodo'],
        message: 'Para un periodo MENSUAL el código debe tener formato YYYY-MM (p. ej. 2026-11).',
      });
    }
    if (data.tipoPeriodo === 'TRIMESTRAL' && !QUARTERLY_CODE_PATTERN.test(upper)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['codigoPeriodo'],
        message: 'Para un periodo TRIMESTRAL el código debe tener formato YYYY-Q1..Q4 (p. ej. 2026-Q4).',
      });
    }
  });

export const CloseAccountingPeriodRequestSchema = z.object({
  version: z.number({ error: 'La versión es obligatoria.' }).int().min(1),
  motivo: z.string().trim().min(5, 'El motivo de cierre debe tener al menos 5 caracteres.').max(400),
  confirmacionExplicita: z.literal(true, {
    error: 'Debe confirmar explícitamente el cierre del periodo contable (FR-81).',
  }),
});

export const ReopenAccountingPeriodRequestSchema = z.object({
  version: z.number({ error: 'La versión es obligatoria.' }).int().min(1),
  motivo: z.string().trim().min(10, 'El motivo de reapertura excepcional debe tener al menos 10 caracteres (RB-08).').max(500),
  confirmacionExplicita: z.literal(true, {
    error: 'Debe confirmar explícitamente la reapertura del periodo contable.',
  }),
});

export const ListAccountingPeriodsQuerySchema = z.object({
  tipoPeriodo: TipoPeriodoContableSchema.optional(),
  estado: EstadoPeriodoContableSchema.optional(),
});

export const AccountingPeriodHistoryEntryDtoSchema = z.object({
  id: z.string(),
  periodoContableId: z.string(),
  accion: AccionHistorialPeriodoSchema,
  estadoAnterior: EstadoPeriodoContableSchema.nullable(),
  estadoNuevo: EstadoPeriodoContableSchema,
  motivo: z.string(),
  ejecutadoPorUsuarioId: z.string(),
  ejecutadoPorNombre: z.string().nullable(),
  fechaAccion: z.string(),
});

export const AccountingPeriodDtoSchema = z.object({
  id: z.string(),
  tipoPeriodo: TipoPeriodoContableSchema,
  codigoPeriodo: z.string(),
  fechaInicio: z.string(),
  fechaFin: z.string(),
  estado: EstadoPeriodoContableSchema,
  fechaCierre: z.string().nullable(),
  cerradoPorUsuarioId: z.string().nullable(),
  cerradoPorNombre: z.string().nullable(),
  motivoCierre: z.string().nullable(),
  fechaReapertura: z.string().nullable(),
  reabiertoPorUsuarioId: z.string().nullable(),
  reabiertoPorNombre: z.string().nullable(),
  motivoReapertura: z.string().nullable(),
  creadoPorUsuarioId: z.string(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  paquetesCount: z.number().int().nonnegative().optional(),
});

export const AccountingPeriodsListResponseSchema = z.object({
  items: z.array(AccountingPeriodDtoSchema),
});

export const AccountingPeriodDetailResponseSchema = z.object({
  period: AccountingPeriodDtoSchema,
  historial: z.array(AccountingPeriodHistoryEntryDtoSchema),
  paquetes: z.array(z.lazy(() => GestoriaPackageDtoSchema)),
});

/* ------------------------------------------------------------------------------------------------
 * 3. Paquetes Versionados para Gestoría (FR-37, FR-77, NFR-14, NFR-15, NFR-25)
 * ---------------------------------------------------------------------------------------------- */

export const GenerateGestoriaPackageRequestSchema = z.object({
  periodoContableId: z.string().trim().min(1, 'Debe indicar el periodo contable objetivo.'),
  formato: FormatoPaqueteGestoriaSchema.default('ZIP_COMPLETO'),
});

export const ListGestoriaPackagesQuerySchema = z.object({
  periodoContableId: z.string().trim().min(1).optional(),
});

export const GestoriaManifestFileSchema = z.object({
  nombre: z.string(),
  mimeType: z.string(),
  tamanoBytes: z.number().int().nonnegative(),
  sha256: z.string(),
});

export const GestoriaManifestSchema = z.object({
  periodoId: z.string(),
  codigoPeriodo: z.string(),
  periodoInicio: z.string(),
  periodoFin: z.string(),
  version: z.number().int().min(1),
  formato: FormatoPaqueteGestoriaSchema,
  generadoEnUtc: z.string(),
  emisor: z.object({
    nombreEmpresa: z.string(),
    identificacionFiscal: z.string(),
    divisaBase: z.string(),
  }),
  totales: z.object({
    totalFacturas: z.number().int().nonnegative(),
    totalRectificativas: z.number().int().nonnegative(),
    totalCobros: z.number().int().nonnegative(),
    importeFacturadoBaseCents: z.number().int(),
    importeCobradoBaseCents: z.number().int(),
    divisaBase: z.string(),
  }),
  archivos: z.array(GestoriaManifestFileSchema),
});

export const GestoriaPackageDtoSchema = z.object({
  id: z.string(),
  periodoContableId: z.string(),
  codigoPeriodo: z.string().nullable().optional(),
  version: z.number().int().min(1),
  periodoInicio: z.string(),
  periodoFin: z.string(),
  formato: FormatoPaqueteGestoriaSchema,
  estado: EstadoPaqueteGestoriaSchema,
  nombreArchivo: z.string(),
  mimeType: z.string(),
  r2Key: z.string(),
  tamanoBytes: z.number().int().nonnegative(),
  sha256: z.string(),
  totalFacturas: z.number().int().nonnegative(),
  totalRectificativas: z.number().int().nonnegative(),
  totalCobros: z.number().int().nonnegative(),
  importeFacturadoBaseCents: z.number().int(),
  importeCobradoBaseCents: z.number().int(),
  divisaBase: z.string(),
  manifiesto: GestoriaManifestSchema,
  generadoPorUsuarioId: z.string(),
  generadoPorNombre: z.string().nullable().optional(),
  fechaGeneracion: z.string(),
  descargadoPorUsuarioId: z.string().nullable(),
  ultimaDescargaEn: z.string().nullable(),
  createdAt: z.string(),
});

export const GestoriaPackagesListResponseSchema = z.object({
  items: z.array(GestoriaPackageDtoSchema),
});

export const GestoriaPackageResponseSchema = z.object({
  package: GestoriaPackageDtoSchema,
});

/* ------------------------------------------------------------------------------------------------
 * 4. Importación CSV de Clientes (FR-70, FR-81, NFR-43, RB-19) y Facturas MIGRADA (FR-71, RB-26)
 * ---------------------------------------------------------------------------------------------- */

export const ClientsCsvPreviewRequestSchema = z.object({
  nombreArchivo: z.string().trim().min(1, 'El nombre del archivo es obligatorio.').max(160),
  csvText: z
    .string()
    .min(1, 'El contenido CSV no puede estar vacío.')
    .max(1_048_576, 'El archivo CSV no puede superar 1 MiB.'),
  delimiter: z.enum([',', ';', 'auto']).default('auto'),
  columnMapping: z.record(z.string(), z.string()).optional(),
});

export const ClientsCsvCommitRequestSchema = ClientsCsvPreviewRequestSchema.extend({
  skipDuplicates: z.boolean().default(true),
  confirmacionExplicita: z.literal(true, {
    error: 'Debe confirmar explícitamente la importación del lote CSV (FR-81).',
  }),
});

export const CsvPreviewRowStatusSchema = z.enum(['VALIDA', 'ADVERTENCIA_DUPLICADO', 'ERROR']);

export const CsvPreviewRowDtoSchema = z.object({
  rowNumber: z.number().int().min(2),
  estado: CsvPreviewRowStatusSchema,
  errores: z.array(z.string()),
  advertencias: z.array(z.string()),
  duplicadoExistenteClienteId: z.string().nullable(),
  duplicadoExistenteNombre: z.string().nullable(),
  duplicadoEnArchivoFila: z.number().int().nullable(),
  datos: z
    .object({
      nombre: z.string(),
      sector: z.string(),
      ciudad: z.string(),
      paisComercial: z.string(),
      idFiscal: z.string(),
      idFiscalNormalizado: z.string(),
      razonSocial: z.string(),
      direccionFiscal: z.string(),
      codigoPostal: z.string().nullable(),
      ciudadFiscal: z.string(),
      paisFiscal: z.string(),
      divisa: z.string(),
      condicionesPagoDias: z.number().int().nullable(),
      contactoNombre: z.string().nullable(),
      contactoEmail: z.string().nullable(),
      contactoTelefono: z.string().nullable(),
      contactoIdioma: z.string(),
    })
    .nullable(),
});

export const ClientsCsvPreviewResponseSchema = z.object({
  nombreArchivo: z.string(),
  delimiter: z.enum([',', ';']),
  headers: z.array(z.string()),
  detectedMapping: z.record(z.string(), z.string()),
  totalFilas: z.number().int().nonnegative(),
  filasValidas: z.number().int().nonnegative(),
  filasDuplicadas: z.number().int().nonnegative(),
  filasErroneas: z.number().int().nonnegative(),
  rows: z.array(CsvPreviewRowDtoSchema),
});

export const ImportBatchDtoSchema = z.object({
  id: z.string(),
  tipo: TipoLoteImportacionSchema,
  nombreArchivo: z.string(),
  estado: EstadoLoteImportacionSchema,
  totalFilas: z.number().int().nonnegative(),
  filasValidas: z.number().int().nonnegative(),
  filasImportadas: z.number().int().nonnegative(),
  filasOmitidas: z.number().int().nonnegative(),
  filasErroneas: z.number().int().nonnegative(),
  mapeoColumnas: z.record(z.string(), z.string()).nullable(),
  resumenErrores: z.array(
    z.object({
      fila: z.number().int(),
      errores: z.array(z.string()),
    }),
  ),
  entidadesCreadas: z.array(
    z.object({
      id: z.string(),
      etiqueta: z.string(),
      fila: z.number().int().optional(),
    }),
  ),
  ejecutadoPorUsuarioId: z.string(),
  ejecutadoPorNombre: z.string().nullable().optional(),
  createdAt: z.string(),
});

export const ClientsCsvCommitResponseSchema = z.object({
  batch: ImportBatchDtoSchema,
  clientesCreados: z.array(
    z.object({
      id: z.string(),
      nombre: z.string(),
      idFiscal: z.string(),
      fila: z.number().int(),
    }),
  ),
});

export const ListImportBatchesQuerySchema = z.object({
  tipo: TipoLoteImportacionSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const ImportBatchesListResponseSchema = z.object({
  items: z.array(ImportBatchDtoSchema),
  pagination: PaginationMetaSchema,
});

export const MigratedInvoiceLineInputSchema = z.object({
  descripcion: z.string().trim().min(1, 'La descripción de la línea es obligatoria.').max(300),
  cantidadX100: z
    .number({ error: 'La cantidad ×100 debe ser un entero positivo.' })
    .int('La cantidad ×100 debe ser un entero.')
    .min(1, 'La cantidad debe ser mayor que 0.'),
  precioUnitarioCents: z
    .number({ error: 'El precio unitario debe ser un entero en céntimos.' })
    .int('El precio unitario debe ser un entero en céntimos.')
    .min(0, 'El precio unitario no puede ser negativo.'),
  descuentoBps: z
    .number({ error: 'El descuento debe ser un entero en puntos básicos.' })
    .int()
    .min(0, 'El descuento mínimo es 0 bps.')
    .max(10000, 'El descuento máximo es 10000 bps.')
    .default(0),
  impuestoBps: z
    .number({ error: 'El impuesto debe ser un entero en puntos básicos.' })
    .int()
    .min(0, 'El impuesto mínimo es 0 bps.')
    .max(10000, 'El impuesto máximo es 10000 bps.')
    .default(2100),
});

export const ImportMigratedInvoiceRequestSchema = z
  .object({
    clienteId: z.string().trim().min(1, 'Debe seleccionar un cliente.'),
    numeroFacturaExterno: z
      .string()
      .trim()
      .min(2, 'El número de factura externo debe tener al menos 2 caracteres.')
      .max(60, 'El número de factura externo no puede superar 60 caracteres.'),
    fechaEmision: BusinessDateSchema,
    fechaVencimiento: BusinessDateSchema,
    estado: MigratedInvoiceEstadoSchema,
    divisa: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => /^[A-Z]{3}$/.test(v), 'La divisa debe ser un código ISO-3 en mayúsculas (p. ej. EUR).'),
    categoriaNombre: z.string().trim().max(80).optional(),
    notas: z.string().trim().max(1000).optional(),
    lineas: z.array(MigratedInvoiceLineInputSchema).min(1, 'Debe incluir al menos una línea de factura.'),
    pdfBase64: z.string().optional(),
    pdfNombreOriginal: z.string().trim().max(180).optional(),
  })
  .refine((data) => data.fechaVencimiento >= data.fechaEmision, {
    path: ['fechaVencimiento'],
    message: 'La fecha de vencimiento no puede ser anterior a la fecha de emisión.',
  });

export const ImportMigratedInvoiceResponseSchema = z.object({
  invoiceId: z.string(),
  numeroFactura: z.string(),
  tipo: z.literal('MIGRADA'),
  estado: MigratedInvoiceEstadoSchema,
  importeTotalCents: z.number().int(),
  saldoPendienteCents: z.number().int(),
  divisa: z.string(),
  importeTotalMonedaBaseCents: z.number().int(),
  monedaBaseSnapshot: z.string(),
  pdfDocumentId: z.string().nullable(),
  batchId: z.string(),
});

/* ------------------------------------------------------------------------------------------------
 * 5. RGPD / SolicitudAnonimizacion (RB-10, RB-28, Q-08, CU-54)
 * ---------------------------------------------------------------------------------------------- */

export const CreateGdprRequestSchema = z
  .object({
    alcance: AlcanceAnonimizacionSchema,
    clienteId: z.string().trim().min(1, 'Debe indicar el cliente afectado.'),
    personaContactoId: z.string().trim().min(1).nullable().optional(),
    documentoSolicitud: z
      .string()
      .trim()
      .min(3, 'La referencia documental de la solicitud debe tener al menos 3 caracteres.')
      .max(200),
    motivo: z.string().trim().min(10, 'El motivo debe tener al menos 10 caracteres.').max(500),
  })
  .superRefine((data, ctx) => {
    if (data.alcance === 'CLIENTE' && data.personaContactoId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['personaContactoId'],
        message: 'En una solicitud de alcance CLIENTE no debe indicarse personaContactoId.',
      });
    }
    if ((data.alcance === 'CONTACTO_EN_CLIENTE' || data.alcance === 'CONTACTO_GLOBAL') && !data.personaContactoId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['personaContactoId'],
        message: 'Debe seleccionar la persona de contacto afectada.',
      });
    }
  });

export const ExecuteGdprRequestSchema = z.object({
  version: z.number({ error: 'La versión optimista es obligatoria.' }).int().min(1),
  comentariosResolucion: z.string().trim().min(5, 'Debe indicar comentarios de resolución (mínimo 5 caracteres).').max(500),
  confirmacionExplicita: z.literal(true, {
    error: 'Debe confirmar explícitamente la ejecución irreversible de la anonimización RGPD (FR-42).',
  }),
});

export const RejectGdprRequestSchema = z.object({
  version: z.number({ error: 'La versión optimista es obligatoria.' }).int().min(1),
  comentariosResolucion: z.string().trim().min(10, 'El motivo de rechazo debe tener al menos 10 caracteres.').max(500),
});

export const ListGdprRequestsQuerySchema = z.object({
  estado: EstadoAnonimizacionSchema.optional(),
  clienteId: z.string().trim().min(1).optional(),
});

export const GdprRequestDtoSchema = z.object({
  id: z.string(),
  alcance: AlcanceAnonimizacionSchema,
  clienteId: z.string(),
  clienteNombre: z.string().nullable().optional(),
  personaContactoId: z.string().nullable(),
  personaContactoNombre: z.string().nullable().optional(),
  personaContactoEmail: z.string().nullable().optional(),
  documentoSolicitud: z.string(),
  motivo: z.string(),
  estado: EstadoAnonimizacionSchema,
  fechaSolicitud: z.string(),
  fechaConfirmacion: z.string().nullable(),
  fechaEjecucion: z.string().nullable(),
  camposAnonimizados: z.array(z.string()),
  deudaPendienteCents: z.number().int().nonnegative(),
  datosMinimosRecobroConservados: z.boolean(),
  vinculosAjenosPreservados: z.number().int().nonnegative(),
  suscripcionesDetenidas: z.number().int().nonnegative(),
  solicitadoPorUsuarioId: z.string(),
  solicitadoPorNombre: z.string().nullable().optional(),
  confirmadoPorUsuarioId: z.string().nullable(),
  confirmadoPorNombre: z.string().nullable().optional(),
  comentariosResolucion: z.string().nullable(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const GdprRequestsListResponseSchema = z.object({
  items: z.array(GdprRequestDtoSchema),
});

export const GdprRequestResponseSchema = z.object({
  request: GdprRequestDtoSchema,
});

export const GdprImpactAnalysisDtoSchema = z.object({
  requestId: z.string(),
  alcance: AlcanceAnonimizacionSchema,
  clienteId: z.string(),
  clienteNombre: z.string(),
  personaContactoId: z.string().nullable(),
  personaContactoNombre: z.string().nullable(),
  deudaPendienteCents: z.number().int().nonnegative(),
  facturasConDeudaCount: z.number().int().nonnegative(),
  facturasPreservadasCount: z.number().int().nonnegative(),
  documentosPdfPreservadosCount: z.number().int().nonnegative(),
  datosMinimosRecobroConservados: z.boolean(),
  anonymizeGlobalContact: z.boolean(),
  vinculosAjenosPreservados: z.number().int().nonnegative(),
  empresasAjenasPreservadas: z.array(z.object({ clienteId: z.string(), clienteNombre: z.string() })),
  suscripcionesADetenerCount: z.number().int().nonnegative(),
  nuevoEstadoCliente: z.string().nullable(),
  camposAAnonimizar: z.array(z.string()),
  advertencias: z.array(z.string()),
});

/* ------------------------------------------------------------------------------------------------
 * 6. Copias de Seguridad (FR-15, FR-76, FR-91, NFR-09)
 * ---------------------------------------------------------------------------------------------- */

export const RunBackupRequestSchema = z.object({
  fechaNegocio: BusinessDateSchema.optional(),
});

export const BackupManifestSchema = z.object({
  backupId: z.string(),
  schemaVersion: z.string(),
  generatedAtUtc: z.string(),
  fechaNegocio: z.string(),
  origen: OrigenCopiaSeguridadSchema,
  tablas: z.record(z.string(), z.number().int().nonnegative()),
  excluidasPorSeguridad: z.array(z.string()),
  inventarioDocumentosR2: z.number().int().nonnegative(),
});

export const BackupDtoSchema = z.object({
  id: z.string(),
  tareaBatchId: z.string().nullable(),
  origen: OrigenCopiaSeguridadSchema,
  claveIdempotencia: z.string(),
  fechaNegocio: z.string(),
  fechaGeneracion: z.string(),
  estado: EstadoCopiaSeguridadSchema,
  r2Key: z.string().nullable(),
  tamanoBytes: z.number().int().nonnegative(),
  sha256: z.string().nullable(),
  schemaVersion: z.string(),
  totalTablas: z.number().int().nonnegative(),
  totalRegistros: z.number().int().nonnegative(),
  manifiesto: z.record(z.string(), z.unknown()),
  retencionDias: z.number().int(),
  expiresAt: z.string(),
  errorDetalle: z.string().nullable(),
  iniciadoPorUsuarioId: z.string().nullable(),
  iniciadoPorNombre: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const BackupsListResponseSchema = z.object({
  items: z.array(BackupDtoSchema),
});

export const RunBackupResponseSchema = z.object({
  backup: BackupDtoSchema,
  alreadyCompleted: z.boolean(),
});

export const VerifyBackupRestoreResponseSchema = z.object({
  backupId: z.string(),
  r2Key: z.string(),
  schemaVersion: z.string(),
  checksumValid: z.boolean(),
  expectedSha256: z.string(),
  computedSha256: z.string(),
  decompressedBytes: z.number().int().nonnegative(),
  compressedBytes: z.number().int().nonnegative(),
  totalTablas: z.number().int().nonnegative(),
  totalRegistros: z.number().int().nonnegative(),
  tablasVerificadas: z.array(
    z.object({
      tabla: z.string(),
      registrosEnManifiesto: z.number().int().nonnegative(),
      registrosEnSnapshot: z.number().int().nonnegative(),
      coincide: z.boolean(),
    }),
  ),
  inventarioDocumentosR2: z.number().int().nonnegative(),
  pasosRestauracion: z.array(z.string()),
});

/* ------------------------------------------------------------------------------------------------
 * 7. Claves y Endpoints de API Externa (FR-55, FR-90, NFR-12)
 * ---------------------------------------------------------------------------------------------- */

export const CreateApiClientRequestSchema = z.object({
  nombre: z.string().trim().min(3, 'El nombre del cliente API debe tener al menos 3 caracteres.').max(100),
  descripcion: z.string().trim().max(300).optional(),
  scopes: z.array(ApiScopeSchema).min(1, 'Debe seleccionar al menos un scope de autorización.'),
});

export const RevokeApiClientRequestSchema = z.object({
  motivo: z.string().trim().min(5, 'El motivo de revocación debe tener al menos 5 caracteres.').max(300),
  confirmacionExplicita: z.literal(true, {
    error: 'Debe confirmar explícitamente la revocación de la clave API.',
  }),
});

export const ApiClientDtoSchema = z.object({
  id: z.string(),
  nombre: z.string(),
  descripcion: z.string().nullable(),
  prefijoClave: z.string(),
  scopes: z.array(ApiScopeSchema),
  activo: z.boolean(),
  ultimoUsoEn: z.string().nullable(),
  creadoPorUsuarioId: z.string(),
  creadoPorNombre: z.string().nullable().optional(),
  revocadoPorUsuarioId: z.string().nullable(),
  revocadoEn: z.string().nullable(),
  motivoRevocacion: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ApiClientsListResponseSchema = z.object({
  items: z.array(ApiClientDtoSchema),
});

export const CreateApiClientResponseSchema = z.object({
  apiClient: ApiClientDtoSchema,
  /** Mostrado una única vez en el alta; jamás se vuelve a devolver ni entra en auditoría. */
  plainApiKey: z.string(),
});

export const RevokeApiClientResponseSchema = z.object({
  apiClient: ApiClientDtoSchema,
});

export const ExternalCancellationRequestSchema = z.object({
  fechaBajaEfectiva: BusinessDateSchema,
  motivo: z.string().trim().min(5, 'El motivo de baja debe tener al menos 5 caracteres.').max(400),
  referenciaExterna: z.string().trim().max(120).optional(),
});

export const ExternalCancellationResponseSchema = z.object({
  clientId: z.string(),
  clientState: z.string(),
  cancelledSubscriptionsCount: z.number().int().nonnegative(),
  pendingDebtMonedaBaseCents: z.number().int().nonnegative(),
  pendingInvoicesCount: z.number().int().nonnegative(),
  monedaBase: z.string(),
  fechaBajaEfectiva: z.string(),
});

export const ExternalClientDebtResponseSchema = z.object({
  clientId: z.string(),
  clientName: z.string(),
  clientState: z.string(),
  monedaBase: z.string(),
  totalDeudaMonedaBaseCents: z.number().int().nonnegative(),
  totalVencidaMonedaBaseCents: z.number().int().nonnegative(),
  pendingInvoicesCount: z.number().int().nonnegative(),
  overdueInvoicesCount: z.number().int().nonnegative(),
  facturasPendientes: z.array(
    z.object({
      id: z.string(),
      numeroFactura: z.string().nullable(),
      estado: z.string(),
      fechaEmision: z.string().nullable(),
      fechaVencimiento: z.string(),
      divisa: z.string(),
      importeTotalCents: z.number().int(),
      saldoPendienteCents: z.number().int(),
      saldoPendienteMonedaBaseCents: z.number().int(),
    }),
  ),
});

export const ExternalEventRequestSchema = z.discriminatedUnion('tipoEvento', [
  z.object({
    tipoEvento: z.literal('PAYMENT_NOTIFICATION'),
    provider: z.enum(['BANK_TRANSFER', 'PAYMENT_GATEWAY']),
    referenciaTransaccion: z.string().trim().min(3, 'La referencia de transacción es obligatoria.').max(120),
    fechaCobro: BusinessDateSchema,
    importeCents: z
      .number({ error: 'El importe debe ser un entero positivo en céntimos.' })
      .int()
      .min(1, 'El importe debe ser mayor que cero.'),
    divisa: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => /^[A-Z]{3}$/.test(v), 'La divisa debe ser un código ISO-3.'),
    referenciaFactura: z.string().trim().max(80).optional(),
    concepto: z.string().trim().max(300).optional(),
    ibanOrigen: z.string().trim().max(40).optional(),
  }),
  z.object({
    tipoEvento: z.literal('CLIENT_CANCELLATION_NOTICE'),
    clienteId: z.string().trim().min(1, 'Debe indicar clienteId.'),
    fechaBajaEfectiva: BusinessDateSchema,
    motivo: z.string().trim().min(5, 'El motivo debe tener al menos 5 caracteres.').max(400),
    referenciaExterna: z.string().trim().max(120).optional(),
  }),
  z.object({
    tipoEvento: z.literal('BILLING_DISPUTE_NOTICE'),
    clienteId: z.string().trim().min(1, 'Debe indicar clienteId.'),
    facturaId: z.string().trim().min(1, 'Debe indicar facturaId.'),
    motivo: z.string().trim().min(3, 'El motivo de la disputa es obligatorio.').max(200),
    descripcion: z.string().trim().min(10, 'La descripción debe tener al menos 10 caracteres.').max(1000),
    prioridad: z.enum(['BAJA', 'MEDIA', 'ALTA']).optional(),
    pausarRecordatorios: z.boolean().optional(),
  }),
]);

export const ExternalEventResponseSchema = z.object({
  tipoEvento: z.enum(['PAYMENT_NOTIFICATION', 'CLIENT_CANCELLATION_NOTICE', 'BILLING_DISPUTE_NOTICE']),
  procesado: z.literal(true),
  resultado: z.record(z.string(), z.unknown()),
});

export const ExternalSpecResponseSchema = z.object({
  service: z.literal('invoiceh-external-api'),
  version: z.literal('v1'),
  authentication: z.array(z.string()),
  scopes: z.array(ApiScopeSchema),
  endpoints: z.array(
    z.object({
      method: z.string(),
      path: z.string(),
      scope: z.string(),
      idempotencyKeyRequired: z.boolean(),
      description: z.string(),
    }),
  ),
});

/* ----------------------------------------- Tipos inferidos ----------------------------------------- */

export type ParametrosGlobales = z.infer<typeof ParametrosGlobalesSchema>;
export type UpdateEmitterConfigRequest = z.infer<typeof UpdateEmitterConfigRequestSchema>;
export type EmitterConfigDto = z.infer<typeof EmitterConfigDtoSchema>;
export type EmitterConfigResponse = z.infer<typeof EmitterConfigResponseSchema>;
export type TipoPeriodoContable = z.infer<typeof TipoPeriodoContableSchema>;
export type EstadoPeriodoContable = z.infer<typeof EstadoPeriodoContableSchema>;
export type CreateAccountingPeriodRequest = z.infer<typeof CreateAccountingPeriodRequestSchema>;
export type CloseAccountingPeriodRequest = z.infer<typeof CloseAccountingPeriodRequestSchema>;
export type ReopenAccountingPeriodRequest = z.infer<typeof ReopenAccountingPeriodRequestSchema>;
export type ListAccountingPeriodsQuery = z.infer<typeof ListAccountingPeriodsQuerySchema>;
export type AccountingPeriodHistoryEntryDto = z.infer<typeof AccountingPeriodHistoryEntryDtoSchema>;
export type AccountingPeriodDto = z.infer<typeof AccountingPeriodDtoSchema>;
export type AccountingPeriodsListResponse = z.infer<typeof AccountingPeriodsListResponseSchema>;
export type AccountingPeriodDetailResponse = z.infer<typeof AccountingPeriodDetailResponseSchema>;
export type FormatoPaqueteGestoria = z.infer<typeof FormatoPaqueteGestoriaSchema>;
export type EstadoPaqueteGestoria = z.infer<typeof EstadoPaqueteGestoriaSchema>;
export type GenerateGestoriaPackageRequest = z.infer<typeof GenerateGestoriaPackageRequestSchema>;
export type ListGestoriaPackagesQuery = z.infer<typeof ListGestoriaPackagesQuerySchema>;
export type GestoriaManifest = z.infer<typeof GestoriaManifestSchema>;
export type GestoriaPackageDto = z.infer<typeof GestoriaPackageDtoSchema>;
export type GestoriaPackagesListResponse = z.infer<typeof GestoriaPackagesListResponseSchema>;
export type ClientsCsvPreviewRequest = z.infer<typeof ClientsCsvPreviewRequestSchema>;
export type ClientsCsvCommitRequest = z.infer<typeof ClientsCsvCommitRequestSchema>;
export type CsvPreviewRowDto = z.infer<typeof CsvPreviewRowDtoSchema>;
export type ClientsCsvPreviewResponse = z.infer<typeof ClientsCsvPreviewResponseSchema>;
export type ClientsCsvCommitResponse = z.infer<typeof ClientsCsvCommitResponseSchema>;
export type ImportBatchDto = z.infer<typeof ImportBatchDtoSchema>;
export type ListImportBatchesQuery = z.infer<typeof ListImportBatchesQuerySchema>;
export type ImportBatchesListResponse = z.infer<typeof ImportBatchesListResponseSchema>;
export type ImportMigratedInvoiceRequest = z.infer<typeof ImportMigratedInvoiceRequestSchema>;
export type ImportMigratedInvoiceResponse = z.infer<typeof ImportMigratedInvoiceResponseSchema>;
export type AlcanceAnonimizacion = z.infer<typeof AlcanceAnonimizacionSchema>;
export type EstadoAnonimizacion = z.infer<typeof EstadoAnonimizacionSchema>;
export type CreateGdprRequest = z.infer<typeof CreateGdprRequestSchema>;
export type ExecuteGdprRequest = z.infer<typeof ExecuteGdprRequestSchema>;
export type RejectGdprRequest = z.infer<typeof RejectGdprRequestSchema>;
export type ListGdprRequestsQuery = z.infer<typeof ListGdprRequestsQuerySchema>;
export type GdprRequestDto = z.infer<typeof GdprRequestDtoSchema>;
export type GdprRequestsListResponse = z.infer<typeof GdprRequestsListResponseSchema>;
export type GdprImpactAnalysisDto = z.infer<typeof GdprImpactAnalysisDtoSchema>;
export type RunBackupRequest = z.infer<typeof RunBackupRequestSchema>;
export type BackupDto = z.infer<typeof BackupDtoSchema>;
export type BackupsListResponse = z.infer<typeof BackupsListResponseSchema>;
export type RunBackupResponse = z.infer<typeof RunBackupResponseSchema>;
export type VerifyBackupRestoreResponse = z.infer<typeof VerifyBackupRestoreResponseSchema>;
export type CreateApiClientRequest = z.infer<typeof CreateApiClientRequestSchema>;
export type RevokeApiClientRequest = z.infer<typeof RevokeApiClientRequestSchema>;
export type ApiClientDto = z.infer<typeof ApiClientDtoSchema>;
export type ApiClientsListResponse = z.infer<typeof ApiClientsListResponseSchema>;
export type CreateApiClientResponse = z.infer<typeof CreateApiClientResponseSchema>;
export type ExternalCancellationRequest = z.infer<typeof ExternalCancellationRequestSchema>;
export type ExternalCancellationResponse = z.infer<typeof ExternalCancellationResponseSchema>;
export type ExternalClientDebtResponse = z.infer<typeof ExternalClientDebtResponseSchema>;
export type ExternalEventRequest = z.infer<typeof ExternalEventRequestSchema>;
export type ExternalEventResponse = z.infer<typeof ExternalEventResponseSchema>;
export type ExternalSpecResponse = z.infer<typeof ExternalSpecResponseSchema>;
