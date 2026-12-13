import { addHoursUtc, parseUtcIso, type UtcIsoString } from '../../shared/datetime';

/**
 * Reglas deterministas de Copias de Seguridad (`FR-15`, `FR-76`, `FR-91`, `NFR-09`):
 * - Definición explícita de tablas exportables y tablas excluidas por seguridad.
 * - Sanitización de campos secretos (hashes de contraseñas, claves API, tokens efímeros).
 * - Cálculo de expiración según retención configurable (`retencionBackupsDias`).
 * - Verificación estructural de snapshots de restauración (*dry-run*).
 */

export const BACKUP_SCHEMA_VERSION = '0013';

/** Tablas operativas exportadas en cada snapshot lógico D1 (orden topológico por FK). */
export const BACKUP_EXPORT_TABLES = [
  'system_meta',
  'configuracion_emisor',
  'usuarios',
  'clientes',
  'datos_fiscales',
  'asignaciones_clientes',
  'delegaciones_temporales',
  'personas_contacto',
  'clientes_contactos',
  'etiquetas_operativas',
  'clientes_etiquetas',
  'planes_tarifarios',
  'tramos_anuales',
  'suscripciones',
  'historico_tarifas',
  'propuestas_ajuste',
  'categorias_factura',
  'conceptos_catalogo',
  'centros_coste',
  'tasas_cambio_historicas',
  'series_numeracion',
  'presupuestos',
  'facturas',
  'lineas_factura',
  'documentos',
  'facturas_rectificativas',
  'lineas_rectificativa',
  'calendarios_laborales',
  'festivos_calendario',
  'plantillas_notificacion',
  'plantillas_notificacion_versiones',
  'registros_envio',
  'intentos_envio',
  'eventos_cobro',
  'conciliaciones_pago',
  'discrepancias_cobro',
  'incidencias_facturacion',
  'expedientes_incobrables',
  'solicitudes_aprobacion',
  'reglas_alerta_corporativa',
  'notificaciones_internas',
  'comentarios_internos',
  'objetivos_financieros',
  'vistas_guardadas_informes',
  'periodos_contables',
  'periodos_contables_historial',
  'paquetes_exportacion_gestoria',
  'importaciones_lotes',
  'solicitudes_anonimizacion',
  'registros_auditoria',
] as const;

export type BackupExportTable = (typeof BACKUP_EXPORT_TABLES)[number];

/** Tablas efímeras o de credenciales explícitamente excluidas del backup lógico. */
export const BACKUP_EXCLUDED_TABLES = [
  'sesiones',
  'password_reset_tokens',
  'login_rate_limits',
  'idempotency_keys',
  'api_clients',
] as const;

const REDACTED_COLUMNS: ReadonlySet<string> = new Set([
  'password_hash',
  'key_hash',
  'token_hash',
]);

/** Elimina o enmascara columnas de credenciales antes de serializar el backup. */
export function sanitizeBackupRow(row: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (REDACTED_COLUMNS.has(key.toLowerCase())) {
      clean[key] = '[REDACTED_SYNTHETIC_RESTORE_REQUIRED]';
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

/** Calcula `expiresAt` UTC a partir de `generatedAtUtc` y `retencionDias` (1..365). */
export function calculateBackupExpiresAt(generatedAtUtc: UtcIsoString, retencionDias: number): UtcIsoString {
  const clampedDays = Math.min(365, Math.max(1, Math.trunc(retencionDias)));
  return addHoursUtc(parseUtcIso(generatedAtUtc), clampedDays * 24);
}

export interface BackupPayloadDocument {
  meta: {
    backupId: string;
    schemaVersion: string;
    generatedAtUtc: string;
    fechaNegocio: string;
    origen: 'CRON' | 'MANUAL';
    excluidasPorSeguridad: readonly string[];
  };
  tablas: Record<string, unknown[]>;
  inventarioDocumentosR2: Array<{
    id: string;
    r2Key: string;
    sha256: string;
    tamanoBytes: number;
    tipoDocumento: string;
  }>;
}

export interface BackupTableVerification {
  tabla: string;
  registrosEnManifiesto: number;
  registrosEnSnapshot: number;
  coincide: boolean;
}

export function verifyBackupSnapshotStructure(
  manifestTablas: Record<string, number>,
  payload: BackupPayloadDocument,
): {
  tablasVerificadas: BackupTableVerification[];
  totalTablas: number;
  totalRegistros: number;
  allMatch: boolean;
} {
  const allTableNames = new Set<string>([...Object.keys(manifestTablas), ...Object.keys(payload.tablas ?? {})]);
  const tablasVerificadas: BackupTableVerification[] = [];
  let totalRegistros = 0;
  let allMatch = true;

  for (const tabla of [...allTableNames].sort()) {
    const registrosEnManifiesto = manifestTablas[tabla] ?? 0;
    const rows = payload.tablas?.[tabla];
    const registrosEnSnapshot = Array.isArray(rows) ? rows.length : -1;
    const coincide = registrosEnSnapshot === registrosEnManifiesto;
    if (!coincide) allMatch = false;
    if (registrosEnSnapshot >= 0) totalRegistros += registrosEnSnapshot;
    tablasVerificadas.push({
      tabla,
      registrosEnManifiesto,
      registrosEnSnapshot: Math.max(0, registrosEnSnapshot),
      coincide,
    });
  }

  return {
    tablasVerificadas,
    totalTablas: tablasVerificadas.length,
    totalRegistros,
    allMatch,
  };
}

export function buildRestoreInstructions(backupId: string, r2Key: string, schemaVersion: string): string[] {
  return [
    `1. Descargar el artefacto comprimido desde /api/v1/governance/backups/${backupId}/download (clave R2: ${r2Key}).`,
    '2. Verificar la integridad criptográfica SHA-256 del fichero .json.gz antes de descomprimir (gunzip -c backup.json.gz > backup.json).',
    `3. Preparar una base de datos D1 limpia aplicando las migraciones hasta la versión ${schemaVersion} (npm run db:migrate:local o wrangler d1 migrations apply DB --remote).`,
    '4. Cargar las tablas operativas en orden topológico desde backup.json y restablecer credenciales de acceso o re-ejecutar el seed de cuentas según docs/OPERATIONS.md.',
    '5. Verificar el inventario de documentos inmutables en R2 contra inventarioDocumentosR2 y comprobar GET /api/v1/health y GET /api/v1/system/health-panel.',
  ];
}
