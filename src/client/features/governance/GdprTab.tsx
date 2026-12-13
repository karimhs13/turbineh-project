import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { cents, formatMoney } from '../../../shared/money';
import type { ClientSummary } from '../../../shared/schemas/clients';
import type { GdprImpactAnalysisDto, GdprRequestDto } from '../../../shared/schemas/governance';
import { toClientError, type ApiClientError } from '../../api/client';
import { listClients } from '../../api/clients';
import {
  executeGdprRequest,
  getGdprImpact,
  listGdprRequests,
  rejectGdprRequest,
} from '../../api/governance';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { formatUtcShort as formatUtcInstant, SimpleField as Field, SimpleModal as Modal } from './governanceUi';
import GdprRequestModal from './GdprRequestModal';

export default function GdprTab() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('gdpr.manage');
  const toast = useToast();

  const [requests, setRequests] = useState<GdprRequestDto[]>([]);
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedReq, setSelectedReq] = useState<GdprRequestDto | null>(null);
  const [impact, setImpact] = useState<GdprImpactAnalysisDto | null>(null);
  const [loadingImpact, setLoadingImpact] = useState(false);

  const [resolveModal, setResolveModal] = useState<{ kind: 'execute' | 'reject'; req: GdprRequestDto } | null>(null);
  const [comments, setComments] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rRes, cRes] = await Promise.all([
        listGdprRequests(statusFilter ? { estado: statusFilter } : undefined),
        listClients({ page: 1, pageSize: 50 }),
      ]);
      setRequests(rRes.items);
      setClients(cRes.items);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const onInspectImpact = async (req: GdprRequestDto) => {
    setSelectedReq(req);
    setImpact(null);
    setLoadingImpact(true);
    setError(null);
    try {
      setImpact(await getGdprImpact(req.id));
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoadingImpact(false);
    }
  };

  const onConfirmResolve = async (e: FormEvent) => {
    e.preventDefault();
    if (!resolveModal) return;
    setBusy(true);
    setError(null);
    try {
      if (resolveModal.kind === 'execute') {
        await executeGdprRequest(resolveModal.req.id, {
          version: resolveModal.req.version,
          comentariosResolucion: comments.trim(),
          confirmacionExplicita: true,
        });
        toast.show('Anonimización RGPD ejecutada preservando facturas, PDFs y auditoría (RB-10, Q-08).');
      } else {
        await rejectGdprRequest(resolveModal.req.id, {
          version: resolveModal.req.version,
          comentariosResolucion: comments.trim(),
        });
        toast.show('Solicitud RGPD rechazada con motivo registrado.');
      }
      setResolveModal(null);
      setSelectedReq(null);
      setImpact(null);
      setComments('');
      setConfirmed(false);
      await load();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  if (loading && requests.length === 0) return <TableSkeleton rows={5} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Solicitudes de Supresión y Anonimización RGPD</h2>
          <p className="text-xs text-slate-500">
            Flujo CU-54 con análisis de impacto previo (vínculos N:M, conservación mínima por deuda pendiente y preservación legal, RB-10, Q-08).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Filtrar por estado"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Todos los estados</option>
            <option value="SOLICITADA">SOLICITADA</option>
            <option value="EJECUTADA">EJECUTADA</option>
            <option value="RECHAZADA">RECHAZADA</option>
          </select>
          <Button onClick={() => setCreateOpen(true)}>Nueva solicitud documentada</Button>
        </div>
      </div>

      {error !== null && (
        <Alert tone="error" title="Error en gestión RGPD" requestId={error.requestId}>
          {error.message}
        </Alert>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Expediente / Fecha</th>
              <th className="px-4 py-3">Alcance</th>
              <th className="px-4 py-3">Cliente / Contacto</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {requests.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No hay solicitudes RGPD para el filtro seleccionado.
                </td>
              </tr>
            ) : (
              requests.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs font-semibold text-slate-900">{r.documentoSolicitud}</p>
                    <p className="text-[11px] text-slate-500">{formatUtcInstant(r.fechaSolicitud)}</p>
                  </td>
                  <td className="px-4 py-3 text-xs font-medium text-slate-700">{r.alcance}</td>
                  <td className="px-4 py-3 text-xs">
                    <p className="font-medium text-slate-900">{r.clienteNombre ?? r.clienteId}</p>
                    {r.personaContactoId && (
                      <p className="text-slate-500">
                        Contacto: {r.personaContactoNombre ?? r.personaContactoId} ({r.personaContactoEmail ?? ''})
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        r.estado === 'SOLICITADA'
                          ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                          : r.estado === 'EJECUTADA'
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                            : 'bg-slate-100 text-slate-700 ring-1 ring-slate-200'
                      }`}
                    >
                      {r.estado}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canManage && (
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button variant="secondary" onClick={() => void onInspectImpact(r)}>
                          Analizar impacto
                        </Button>
                        {r.estado === 'SOLICITADA' && (
                          <>
                            <Button
                              variant="danger"
                              onClick={() => {
                                setResolveModal({ kind: 'execute', req: r });
                                setComments('');
                                setConfirmed(false);
                              }}
                            >
                              Ejecutar
                            </Button>
                            <Button
                              variant="ghost"
                              onClick={() => {
                                setResolveModal({ kind: 'reject', req: r });
                                setComments('');
                              }}
                            >
                              Rechazar
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Panel de Análisis de Impacto */}
      {selectedReq !== null && (
        <section className="rounded-xl border border-brand-200 bg-brand-50/40 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Análisis de Impacto RGPD — {selectedReq.documentoSolicitud} ({selectedReq.alcance})
            </h3>
            <Button variant="ghost" onClick={() => { setSelectedReq(null); setImpact(null); }}>
              Cerrar
            </Button>
          </div>
          {loadingImpact ? (
            <TableSkeleton rows={3} />
          ) : (
            impact !== null && (
              <div className="space-y-4 text-xs">
                <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                    <dt className="text-slate-500">Deuda pendiente</dt>
                    <dd className="mt-1 text-sm font-bold text-slate-900">
                      {formatMoney(cents(impact.deudaPendienteCents))} ({impact.facturasConDeudaCount} fac.)
                    </dd>
                  </div>
                  <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                    <dt className="text-slate-500">Vínculos ajenos preservados</dt>
                    <dd className="mt-1 text-sm font-bold text-slate-900">{impact.vinculosAjenosPreservados}</dd>
                  </div>
                  <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                    <dt className="text-slate-500">Suscripciones a detener</dt>
                    <dd className="mt-1 text-sm font-bold text-slate-900">{impact.suscripcionesADetenerCount}</dd>
                  </div>
                  <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                    <dt className="text-slate-500">Documentos legales intactos</dt>
                    <dd className="mt-1 text-sm font-bold text-emerald-700">
                      {impact.facturasPreservadasCount} fac. · {impact.documentosPdfPreservadosCount} PDF(s)
                    </dd>
                  </div>
                </dl>

                <div className="rounded-lg bg-white p-3 ring-1 ring-slate-200">
                  <p className="font-semibold text-slate-900">Campos que se anonimizarán / modificarán:</p>
                  <p className="mt-1 font-mono text-slate-700">{impact.camposAAnonimizar.join(', ') || 'Ninguno'}</p>
                </div>

                <ul className="space-y-1 text-slate-700">
                  {impact.advertencias.map((w) => (
                    <li key={w}>• {w}</li>
                  ))}
                </ul>
              </div>
            )
          )}
        </section>
      )}

      <GdprRequestModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setCreateOpen(false);
          toast.show('Solicitud RGPD documentada registrada.');
          void load();
        }}
        availableClients={clients.map((c) => ({ id: c.id, nombre: c.nombre }))}
      />

      <Modal
        open={resolveModal !== null}
        onClose={() => setResolveModal(null)}
        title={
          resolveModal?.kind === 'execute'
            ? `Ejecutar anonimización RGPD (${resolveModal.req.documentoSolicitud})`
            : `Rechazar solicitud RGPD (${resolveModal?.req.documentoSolicitud ?? ''})`
        }
      >
        {resolveModal !== null && (
          <form onSubmit={(e) => void onConfirmResolve(e)} className="space-y-4">
            <Alert tone={resolveModal.kind === 'execute' ? 'warning' : 'info'}>
              {resolveModal.kind === 'execute'
                ? 'Esta operación es irreversible (FR-42). Sobrescribirá únicamente los datos personales operativos permitidos según CU-54 y conservará intactos facturas, PDFs y auditoría.'
                : 'La solicitud quedará marcada como RECHAZADA en el registro histórico inmutable.'}
            </Alert>
            <Field
              id="gdpr-res-comments"
              label={resolveModal.kind === 'execute' ? 'Comentarios de resolución (mín. 5 caracteres)' : 'Motivo de rechazo (mín. 10 caracteres)'}
              required
            >
              <textarea
                id="gdpr-res-comments"
                rows={3}
                className={INPUT_CLASS}
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                required
              />
            </Field>
            {resolveModal.kind === 'execute' && (
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                <span>Confirmo explícitamente la ejecución irreversible de esta anonimización RGPD.</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setResolveModal(null)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                variant={resolveModal.kind === 'execute' ? 'danger' : 'primary'}
                disabled={
                  (resolveModal.kind === 'execute' && (!confirmed || comments.trim().length < 5)) ||
                  (resolveModal.kind === 'reject' && comments.trim().length < 10)
                }
                busy={busy}
                busyLabel="Procesando..."
              >
                {resolveModal.kind === 'execute' ? 'Confirmar y ejecutar anonimización' : 'Confirmar rechazo'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
