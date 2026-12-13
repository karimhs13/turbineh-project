import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { API_SCOPES, type ApiClientDto, type ApiScope } from '../../../shared/schemas/governance';
import { toClientError, type ApiClientError } from '../../api/client';
import { createApiClient, listApiClients, revokeApiClient } from '../../api/governance';
import { useToast } from '../../components/Toast';
import { Alert, Button, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { formatUtcShort as formatUtcInstant, SimpleField as Field, SimpleModal as Modal } from './governanceUi';

export default function ApiClientsTab() {
  const toast = useToast();
  const [clients, setClients] = useState<ApiClientDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<ApiScope[]>(['debt:read']);
  const [createdKeyOnce, setCreatedKeyOnce] = useState<string | null>(null);

  const [revokeTarget, setRevokeTarget] = useState<ApiClientDto | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeConfirm, setRevokeConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setClients((await listApiClients()).items);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleScope = (scope: ApiScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );
  };

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedScopes.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await createApiClient({
        nombre: nombre.trim(),
        ...(descripcion.trim() ? { descripcion: descripcion.trim() } : {}),
        scopes: selectedScopes,
      });
      setCreatedKeyOnce(res.plainApiKey);
      setNombre('');
      setDescripcion('');
      setSelectedScopes(['debt:read']);
      await load();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  const onRevoke = async (e: FormEvent) => {
    e.preventDefault();
    if (!revokeTarget || !revokeConfirm) return;
    setBusy(true);
    setError(null);
    try {
      await revokeApiClient(revokeTarget.id, {
        motivo: revokeReason.trim(),
        confirmacionExplicita: true,
      });
      toast.show(`Clave API "${revokeTarget.nombre}" revocada inmediatamente.`);
      setRevokeTarget(null);
      setRevokeReason('');
      setRevokeConfirm(false);
      await load();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  const onCopyKey = async () => {
    if (!createdKeyOnce) return;
    try {
      await navigator.clipboard.writeText(createdKeyOnce);
      toast.show('Clave API copiada al portapapeles.');
    } catch {
      toast.show('Seleccione y copie manualmente la clave.', { tone: 'error' });
    }
  };

  if (loading && clients.length === 0) return <TableSkeleton rows={4} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Claves y Endpoints de API Externa Autenticada</h2>
          <p className="text-xs text-slate-500">
            Integración segura para sistemas externos con claves hasheadas SHA-256, scopes e idempotencia obligatoria (FR-55, FR-90, NFR-12).
          </p>
        </div>
        <Button
          onClick={() => {
            setCreatedKeyOnce(null);
            setCreateOpen(true);
          }}
        >
          Generar clave API
        </Button>
      </div>

      {error !== null && (
        <Alert tone="error" title="Error en gestión de API externa" requestId={error.requestId}>
          {error.message}
        </Alert>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Cliente API</th>
              <th className="px-4 py-3">Prefijo</th>
              <th className="px-4 py-3">Scopes</th>
              <th className="px-4 py-3">Último uso</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {clients.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No hay clientes API externos configurados.
                </td>
              </tr>
            ) : (
              clients.map((cli) => (
                <tr key={cli.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{cli.nombre}</p>
                    {cli.descripcion && <p className="text-xs text-slate-500">{cli.descripcion}</p>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">{cli.prefijoClave}…</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {cli.scopes.map((s) => (
                        <span key={s} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                          {s}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {cli.ultimoUsoEn ? formatUtcInstant(cli.ultimoUsoEn) : 'Nunca'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        cli.activo
                          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                          : 'bg-red-50 text-red-700 ring-1 ring-red-200'
                      }`}
                    >
                      {cli.activo ? 'ACTIVA' : 'REVOCADA'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {cli.activo && (
                      <Button
                        variant="danger"
                        onClick={() => {
                          setRevokeTarget(cli);
                          setRevokeReason('');
                          setRevokeConfirm(false);
                        }}
                      >
                        Revocar clave
                      </Button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Referencia rápida de los 3 endpoints externos */}
      <section className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
        <h3 className="text-sm font-semibold text-slate-900">Referencia rápida de endpoints `/api/v1/external/*`</h3>
        <p className="text-slate-600">
          Autenticación: <code className="rounded bg-white px-1.5 py-0.5 font-mono">Authorization: Bearer &lt;apiKey&gt;</code> o{' '}
          <code className="rounded bg-white px-1.5 py-0.5 font-mono">X-API-Key: &lt;apiKey&gt;</code>. Consulte{' '}
          <code className="font-mono">docs/OPERATIONS.md</code> para ejemplos cURL completos.
        </p>
        <ul className="space-y-1.5 font-mono text-[11px] text-slate-800">
          <li>GET /api/v1/external/clients/:clientId/debt — scope: debt:read</li>
          <li>POST /api/v1/external/clients/:clientId/cancellation-requests — scope: cancellations:write (Idempotency-Key obligatorio)</li>
          <li>POST /api/v1/external/events — scope: events:write (Idempotency-Key obligatorio)</li>
        </ul>
      </section>

      {/* Modal Generar Clave */}
      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setCreatedKeyOnce(null);
        }}
        title="Generar nueva clave de API externa"
      >
        {createdKeyOnce !== null ? (
          <div className="space-y-4">
            <Alert tone="warning" title="Copie esta clave ahora: no volverá a mostrarse">
              InvoiceH almacena únicamente el hash SHA-256 de la clave. Si la pierde deberá revocarla y generar una nueva.
            </Alert>
            <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-900 p-3 font-mono text-xs text-emerald-300 break-all">
              <span className="flex-1">{createdKeyOnce}</span>
              <Button variant="secondary" onClick={() => void onCopyKey()}>
                Copiar
              </Button>
            </div>
            <div className="flex justify-end">
              <Button
                onClick={() => {
                  setCreateOpen(false);
                  setCreatedKeyOnce(null);
                }}
              >
                He guardado la clave
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void onCreate(e)} className="space-y-4">
            <Field id="api-name" label="Nombre del sistema externo" required>
              <input
                id="api-name"
                className={INPUT_CLASS}
                placeholder="ERP Contable / Portal Clientes"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                required
              />
            </Field>
            <Field id="api-desc" label="Descripción (opcional)">
              <input
                id="api-desc"
                className={INPUT_CLASS}
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
              />
            </Field>
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-700">Scopes permitidos *</p>
              {API_SCOPES.map((scope) => (
                <label key={scope} className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={selectedScopes.includes(scope)}
                    onChange={() => toggleScope(scope)}
                  />
                  <span className="font-mono font-semibold">{scope}</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                busy={busy}
                busyLabel="Generando..."
                disabled={nombre.trim().length < 3 || selectedScopes.length === 0}
              >
                Generar clave
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Revocar Clave */}
      <Modal
        open={revokeTarget !== null}
        onClose={() => setRevokeTarget(null)}
        title={`Revocar clave API: ${revokeTarget?.nombre ?? ''}`}
      >
        {revokeTarget !== null && (
          <form onSubmit={(e) => void onRevoke(e)} className="space-y-4">
            <Alert tone="warning">
              Al revocar la clave con prefijo <code>{revokeTarget.prefijoClave}…</code>, todas las integraciones que la utilicen recibirán HTTP 401 de forma inmediata.
            </Alert>
            <Field id="rev-reason" label="Motivo de revocación (mín. 5 caracteres)" required>
              <textarea
                id="rev-reason"
                rows={3}
                className={INPUT_CLASS}
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                required
              />
            </Field>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={revokeConfirm}
                onChange={(e) => setRevokeConfirm(e.target.checked)}
              />
              <span>Confirmo explícitamente la revocación de esta clave API.</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setRevokeTarget(null)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="danger"
                busy={busy}
                busyLabel="Revocando..."
                disabled={!revokeConfirm || revokeReason.trim().length < 5}
              >
                Confirmar revocación
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
