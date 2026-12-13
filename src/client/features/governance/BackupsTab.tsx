import { useCallback, useEffect, useState } from 'react';
import type { BackupDto, VerifyBackupRestoreResponse } from '../../../shared/schemas/governance';
import { toClientError, type ApiClientError } from '../../api/client';
import {
  downloadBackupFile,
  listBackups,
  runManualBackup,
  verifyBackupRestore,
} from '../../api/governance';
import { useToast } from '../../components/Toast';
import { Alert, Button, TableSkeleton } from '../../components/ui';
import { formatUtcShort as formatUtcInstant, SimpleModal as Modal } from './governanceUi';

export default function BackupsTab() {
  const toast = useToast();
  const [backups, setBackups] = useState<BackupDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [verifyReport, setVerifyReport] = useState<VerifyBackupRestoreResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listBackups();
      setBackups(res.items);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRunBackup = async () => {
    setBusyId('run');
    setError(null);
    try {
      const res = await runManualBackup();
      toast.show(
        `Copia de seguridad completada (${res.backup.totalTablas} tablas, ${res.backup.totalRegistros} registros).`,
      );
      await load();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusyId(null);
    }
  };

  const onDownload = async (b: BackupDto) => {
    setBusyId(`dl-${b.id}`);
    setError(null);
    try {
      await downloadBackupFile(b.id, b.fechaNegocio);
      toast.show('Copia de seguridad (.json.gz) descargada y auditada.');
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusyId(null);
    }
  };

  const onVerify = async (b: BackupDto) => {
    setBusyId(`verify-${b.id}`);
    setError(null);
    try {
      const report = await verifyBackupRestore(b.id);
      setVerifyReport(report);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusyId(null);
    }
  };

  if (loading && backups.length === 0) return <TableSkeleton rows={5} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Copias de Seguridad y Verificación de Restauración</h2>
          <p className="text-xs text-slate-500">
            Snapshots lógicos de D1 + inventario R2 comprimidos con gzip en Cloudflare R2 (FR-15, FR-76, FR-91, NFR-09). Exclusivo de Superadministrador.
          </p>
        </div>
        <Button onClick={() => void onRunBackup()} busy={busyId === 'run'} busyLabel="Procesando...">
          Generar copia ahora
        </Button>
      </div>

      {error !== null && (
        <Alert tone="error" title="Error en copias de seguridad" requestId={error.requestId}>
          {error.message}
        </Alert>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Fecha / Origen</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Contenido</th>
              <th className="px-4 py-3">Tamaño / Retención</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {backups.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No hay copias de seguridad registradas todavía. Pulse «Generar copia ahora» para crear la primera en R2.
                </td>
              </tr>
            ) : (
              backups.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="text-xs font-semibold text-slate-900">{formatUtcInstant(b.fechaGeneracion)}</p>
                    <p className="text-[11px] text-slate-500">
                      Origen: {b.origen} · Esquema {b.schemaVersion}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        b.estado === 'COMPLETADA'
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : b.estado === 'EXPIRADA'
                            ? 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                            : 'bg-red-50 text-red-700 ring-1 ring-red-200'
                      }`}
                    >
                      {b.estado}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-slate-700">
                    {b.totalTablas} tablas · {b.totalRegistros} registros
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>{(b.tamanoBytes / 1024).toFixed(1)} KB (.json.gz)</div>
                    <div className="text-[11px] text-slate-500">Expira: {formatUtcInstant(b.expiresAt)}</div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {b.estado === 'COMPLETADA' && (
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          variant="secondary"
                          onClick={() => void onVerify(b)}
                          busy={busyId === `verify-${b.id}`}
                          busyLabel="Verificando..."
                        >
                          Verificar integridad / Dry-run
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() => void onDownload(b)}
                          busy={busyId === `dl-${b.id}`}
                          busyLabel="Descargando..."
                        >
                          Descargar .json.gz
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal de Verificación Dry-run */}
      <Modal
        open={verifyReport !== null}
        onClose={() => setVerifyReport(null)}
        title="Verificación de Integridad y Plan de Restauración (Dry-Run)"
      >
        {verifyReport !== null && (
          <div className="space-y-4 text-xs">
            <Alert tone={verifyReport.checksumValid ? 'success' : 'error'}>
              {verifyReport.checksumValid
                ? `SHA-256 verificado correctamente (${verifyReport.computedSha256.slice(0, 16)}…). Archivo descomprimido con éxito (${(verifyReport.decompressedBytes / 1024).toFixed(1)} KB).`
                : '¡Alerta! El hash SHA-256 calculado no coincide con el registrado en D1.'}
            </Alert>
            <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3">
              <div>
                <dt className="text-slate-500">Tablas verificadas</dt>
                <dd className="font-bold text-slate-900">{verifyReport.totalTablas}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Registros totales</dt>
                <dd className="font-bold text-slate-900">{verifyReport.totalRegistros}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Inventario R2</dt>
                <dd className="font-bold text-slate-900">{verifyReport.inventarioDocumentosR2} documento(s)</dd>
              </div>
              <div>
                <dt className="text-slate-500">Versión esquema</dt>
                <dd className="font-bold text-slate-900">{verifyReport.schemaVersion}</dd>
              </div>
            </dl>
            <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 p-2">
              <table className="min-w-full text-[11px]">
                <thead>
                  <tr className="text-left text-slate-500">
                    <th className="py-1">Tabla</th>
                    <th className="py-1 text-right">Registros</th>
                    <th className="py-1 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {verifyReport.tablasVerificadas.map((t) => (
                    <tr key={t.tabla}>
                      <td className="py-1 font-mono">{t.tabla}</td>
                      <td className="py-1 text-right tabular-nums">{t.registrosEnSnapshot}</td>
                      <td className="py-1 text-right">{t.coincide ? '✓ OK' : '✕ Error'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <p className="font-semibold text-slate-900">Procedimiento reproducible de restauración (docs/OPERATIONS.md):</p>
              <ol className="mt-1 space-y-1 text-slate-600">
                {verifyReport.pasosRestauracion.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ol>
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setVerifyReport(null)}>Cerrar</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
