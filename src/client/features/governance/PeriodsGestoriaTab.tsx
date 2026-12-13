import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { cents, formatMoney } from '../../../shared/money';
import type {
  AccountingPeriodDetailResponse,
  AccountingPeriodDto,
  GestoriaPackageDto,
} from '../../../shared/schemas/governance';
import { toClientError, type ApiClientError } from '../../api/client';
import {
  closeAccountingPeriod,
  createAccountingPeriod,
  downloadGestoriaPackageFile,
  generateGestoriaPackage,
  getAccountingPeriodDetail,
  listAccountingPeriods,
  listGestoriaPackages,
  reopenAccountingPeriod,
} from '../../api/governance';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { formatUtcShort as formatUtcInstant, SimpleField as Field, SimpleModal as Modal } from './governanceUi';

export default function PeriodsGestoriaTab() {
  const { hasPermission } = useAuth();
  const canReopen = hasPermission('periods.reopen');
  const toast = useToast();

  const [periods, setPeriods] = useState<AccountingPeriodDto[]>([]);
  const [packages, setPackages] = useState<GestoriaPackageDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [expandedDetail, setExpandedDetail] = useState<AccountingPeriodDetailResponse | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newTipo, setNewTipo] = useState<'MENSUAL' | 'TRIMESTRAL'>('MENSUAL');
  const [newCodigo, setNewCodigo] = useState('2026-11');

  const [actionModal, setActionModal] = useState<{
    kind: 'close' | 'reopen';
    period: AccountingPeriodDto;
  } | null>(null);
  const [motivo, setMotivo] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRes, gRes] = await Promise.all([listAccountingPeriods(), listGestoriaPackages()]);
      setPeriods(pRes.items);
      setPackages(gRes.items);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreatePeriod = async (e: FormEvent) => {
    e.preventDefault();
    setBusyId('create');
    setError(null);
    try {
      await createAccountingPeriod({ tipoPeriodo: newTipo, codigoPeriodo: newCodigo.trim().toUpperCase() });
      setCreateOpen(false);
      toast.show(`Periodo contable ${newCodigo.trim().toUpperCase()} creado en estado ABIERTO.`);
      await load();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusyId(null);
    }
  };

  const onConfirmPeriodAction = async (e: FormEvent) => {
    e.preventDefault();
    if (!actionModal || !confirmed) return;
    setBusyId(actionModal.period.id);
    setError(null);
    try {
      if (actionModal.kind === 'close') {
        await closeAccountingPeriod(actionModal.period.id, {
          version: actionModal.period.version,
          motivo,
          confirmacionExplicita: true,
        });
        toast.show(`Periodo ${actionModal.period.codigoPeriodo} cerrado (RB-08 activo).`);
      } else {
        await reopenAccountingPeriod(actionModal.period.id, {
          version: actionModal.period.version,
          motivo,
          confirmacionExplicita: true,
        });
        toast.show(`Periodo ${actionModal.period.codigoPeriodo} reabierto con motivo auditado.`);
      }
      setActionModal(null);
      setMotivo('');
      setConfirmed(false);
      await load();
      if (expandedDetail?.period.id === actionModal.period.id) {
        setExpandedDetail(await getAccountingPeriodDetail(actionModal.period.id));
      }
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusyId(null);
    }
  };

  const onGeneratePackage = async (period: AccountingPeriodDto) => {
    setBusyId(`pkg-${period.id}`);
    setError(null);
    try {
      const pkg = await generateGestoriaPackage({
        periodoContableId: period.id,
        formato: 'ZIP_COMPLETO',
      });
      toast.show(`Paquete de gestoría ${pkg.nombreArchivo} (v${pkg.version}) generado en R2.`);
      await load();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusyId(null);
    }
  };

  const onDownloadPackage = async (pkg: GestoriaPackageDto) => {
    setBusyId(`dl-${pkg.id}`);
    setError(null);
    try {
      await downloadGestoriaPackageFile(pkg.id, pkg.nombreArchivo);
      toast.show(`Paquete ${pkg.nombreArchivo} descargado y auditado (NFR-25).`);
      await load();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusyId(null);
    }
  };

  const onToggleHistory = async (periodId: string) => {
    if (expandedDetail?.period.id === periodId) {
      setExpandedDetail(null);
      return;
    }
    setBusyId(`hist-${periodId}`);
    try {
      setExpandedDetail(await getAccountingPeriodDetail(periodId));
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusyId(null);
    }
  };

  if (loading && periods.length === 0) return <TableSkeleton rows={6} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Periodos Contables y Paquetes para Gestoría</h2>
          <p className="text-xs text-slate-500">
            Cierre contable mensual/trimestral (RB-08) y exportación de paquetes ZIP versionados (FR-36, FR-37, A-06).
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>Crear periodo</Button>
      </div>

      {error !== null && (
        <Alert tone="error" title="Error en periodos o gestoría" requestId={error.requestId}>
          {error.message}
        </Alert>
      )}

      {/* Tabla de periodos contables */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Periodo</th>
              <th className="px-4 py-3">Tipo</th>
              <th className="px-4 py-3">Rango</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Paquetes</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {periods.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No hay periodos contables registrados. Cree el primer periodo con «Crear periodo».
                </td>
              </tr>
            ) : (
              periods.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900">{p.codigoPeriodo}</td>
                  <td className="px-4 py-3 text-slate-600">{p.tipoPeriodo}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {p.fechaInicio} → {p.fechaFin}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        p.estado === 'ABIERTO'
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : 'bg-red-50 text-red-700 ring-1 ring-red-200'
                      }`}
                    >
                      {p.estado}
                    </span>
                  </td>
                  <td className="px-4 py-3 tabular-nums text-slate-700">{p.paquetesCount ?? 0}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        variant="ghost"
                        onClick={() => void onToggleHistory(p.id)}
                        busy={busyId === `hist-${p.id}`}
                      >
                        {expandedDetail?.period.id === p.id ? 'Ocultar historial' : 'Historial'}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => void onGeneratePackage(p)}
                        busy={busyId === `pkg-${p.id}`}
                        busyLabel="Procesando..."
                      >
                        Generar paquete (v{(p.paquetesCount ?? 0) + 1})
                      </Button>
                      {p.estado === 'ABIERTO' ? (
                        <Button
                          variant="danger"
                          onClick={() => {
                            setActionModal({ kind: 'close', period: p });
                            setMotivo('');
                            setConfirmed(false);
                          }}
                        >
                          Cerrar periodo
                        </Button>
                      ) : (
                        canReopen && (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setActionModal({ kind: 'reopen', period: p });
                              setMotivo('');
                              setConfirmed(false);
                            }}
                          >
                            Reabrir periodo
                          </Button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Historial desplegable del periodo */}
      {expandedDetail !== null && (
        <section className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Historial inmutable del periodo {expandedDetail.period.codigoPeriodo}
            </h3>
            <Button variant="ghost" onClick={() => setExpandedDetail(null)}>
              Cerrar panel
            </Button>
          </div>
          <ul className="space-y-2 text-xs">
            {expandedDetail.historial.map((h) => (
              <li key={h.id} className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {h.accion} ({h.estadoAnterior ?? '—'} → {h.estadoNuevo})
                  </span>
                  <span className="text-slate-500">
                    {h.ejecutadoPorNombre ?? h.ejecutadoPorUsuarioId} · {formatUtcInstant(h.fechaAccion)}
                  </span>
                </div>
                <p className="mt-1 text-slate-600">{h.motivo}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Listado de paquetes de gestoría */}
      <section className="space-y-3">
        <h3 className="text-base font-semibold text-slate-900">Paquetes Versionados para Gestoría (.zip)</h3>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Archivo</th>
                <th className="px-4 py-3">Periodo</th>
                <th className="px-4 py-3">Contenido</th>
                <th className="px-4 py-3">Facturado / Cobrado</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3 text-right">Descarga</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {packages.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Todavía no se ha generado ningún paquete para gestoría. Pulse «Generar paquete» en un periodo.
                  </td>
                </tr>
              ) : (
                packages.map((pkg) => (
                  <tr key={pkg.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs font-semibold text-slate-900">{pkg.nombreArchivo}</p>
                      <p className="text-[11px] text-slate-500">
                        {(pkg.tamanoBytes / 1024).toFixed(1)} KB · SHA-256 {pkg.sha256.slice(0, 12)}…
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {pkg.codigoPeriodo ?? pkg.periodoContableId} (v{pkg.version})
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {pkg.totalFacturas} fac · {pkg.totalRectificativas} rect · {pkg.totalCobros} cobros
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums text-slate-800">
                      <div>{formatMoney(cents(pkg.importeFacturadoBaseCents), pkg.divisaBase)}</div>
                      <div className="text-slate-500">{formatMoney(cents(pkg.importeCobradoBaseCents), pkg.divisaBase)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-sky-200">
                        {pkg.estado}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="secondary"
                        onClick={() => void onDownloadPackage(pkg)}
                        disabled={pkg.estado !== 'GENERADO' && pkg.estado !== 'DESCARGADO'}
                        busy={busyId === `dl-${pkg.id}`}
                        busyLabel="Descargando..."
                      >
                        Descargar ZIP
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal Crear Periodo */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Crear periodo contable">
        <form onSubmit={(e) => void onCreatePeriod(e)} className="space-y-4">
          <Field id="per-tipo" label="Tipo de periodo" required>
            <select
              id="per-tipo"
              className={INPUT_CLASS}
              value={newTipo}
              onChange={(e) => {
                const t = e.target.value as 'MENSUAL' | 'TRIMESTRAL';
                setNewTipo(t);
                setNewCodigo(t === 'MENSUAL' ? '2026-11' : '2026-Q4');
              }}
            >
              <option value="MENSUAL">MENSUAL (YYYY-MM)</option>
              <option value="TRIMESTRAL">TRIMESTRAL (YYYY-Q1..Q4)</option>
            </select>
          </Field>
          <Field
            id="per-codigo"
            label="Código de periodo"
            required
            hint={newTipo === 'MENSUAL' ? 'Formato YYYY-MM (p. ej. 2026-11)' : 'Formato YYYY-Q1..Q4 (p. ej. 2026-Q4)'}
          >
            <input
              id="per-codigo"
              className={INPUT_CLASS}
              value={newCodigo}
              onChange={(e) => setNewCodigo(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" busy={busyId === 'create'} busyLabel="Procesando...">
              Crear periodo
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Cerrar / Reabrir Periodo */}
      <Modal
        open={actionModal !== null}
        onClose={() => setActionModal(null)}
        title={
          actionModal?.kind === 'close'
            ? `Cerrar periodo ${actionModal.period.codigoPeriodo}`
            : `Reabrir periodo ${actionModal?.period.codigoPeriodo ?? ''}`
        }
      >
        {actionModal !== null && (
          <form onSubmit={(e) => void onConfirmPeriodAction(e)} className="space-y-4">
            <Alert tone={actionModal.kind === 'close' ? 'warning' : 'info'}>
              {actionModal.kind === 'close'
                ? `Al cerrar ${actionModal.period.codigoPeriodo} (${actionModal.period.fechaInicio} a ${actionModal.period.fechaFin}), quedará bloqueada toda emisión de facturas, rectificativas, conciliaciones y facturas migradas en esas fechas (RB-08).`
                : `La reapertura excepcional de ${actionModal.period.codigoPeriodo} es exclusiva de Superadministrador y queda registrada de forma inmutable en auditoría (RB-08).`}
            </Alert>
            <Field
              id="per-motivo"
              label={actionModal.kind === 'close' ? 'Motivo de cierre (mín. 5 caracteres)' : 'Motivo de reapertura (mín. 10 caracteres)'}
              required
            >
              <textarea
                id="per-motivo"
                rows={3}
                className={INPUT_CLASS}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </Field>
            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-slate-300"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              <span>Confirmo explícitamente esta operación sobre el periodo contable.</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setActionModal(null)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                variant={actionModal.kind === 'close' ? 'danger' : 'primary'}
                disabled={!confirmed || motivo.trim().length < (actionModal.kind === 'close' ? 5 : 10)}
                busy={busyId === actionModal.period.id}
                busyLabel="Procesando..."
              >
                {actionModal.kind === 'close' ? 'Confirmar cierre' : 'Confirmar reapertura'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
