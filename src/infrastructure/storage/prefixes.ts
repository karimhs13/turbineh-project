/**
 * Prefijos oficiales de objetos en Cloudflare R2 (docs/ARCHITECTURE.md §6.2).
 * Ningún objeto se expone públicamente: las descargas pasarán por `SecureDocumentProxy` (SLICE-06).
 */
export const R2_PREFIXES = {
  /** `invoices/{anio}/{serie}/{facturaId}.pdf` — PDF legal inmutable. */
  invoices: 'invoices/',
  /** `attachments/{entidad}/{entidadId}/{uuid}_{nombre}` — adjuntos validados. */
  attachments: 'attachments/',
  /** `gestoria/{periodoId}/v{version}.zip` — paquetes para gestoría versionados. */
  gestoria: 'gestoria/',
  /** `backups/{fechaUTC}/backup.json.gz` — copias de seguridad lógicas. */
  backups: 'backups/',
  /** `tmp/reports/{uuid}.{csv|pdf}` — informes temporales con limpieza periódica. */
  tmpReports: 'tmp/reports/',
} as const;

export type R2Prefix = (typeof R2_PREFIXES)[keyof typeof R2_PREFIXES];
