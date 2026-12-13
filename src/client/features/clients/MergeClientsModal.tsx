import { useEffect, useState, type FormEvent } from 'react';
import type { ClientDetail, ClientSummary } from '../../../shared/schemas/clients';
import { toClientError, type ApiClientError } from '../../api/client';
import { getClient, mergeClients } from '../../api/clients';
import { Alert, Button, INPUT_CLASS, Modal, Spinner } from '../../components/ui';
import ClientPicker from './ClientPicker';
import { ClientStateBadge } from './clientUi';

/**
 * Fusión asistida (FR-56, RB-19, Q-03, FR-81): nunca automática. Muestra el alcance antes de ejecutar,
 * exige motivo (≥10 caracteres) y confirmación explícita, y envía las versiones de ambos clientes.
 */
export default function MergeClientsModal({ onClose, onMerged }: { onClose: () => void; onMerged: (message: string) => void }) {
  const [source, setSource] = useState<ClientSummary | null>(null);
  const [target, setTarget] = useState<ClientSummary | null>(null);
  const [details, setDetails] = useState<{ source: ClientDetail; target: ClientDetail } | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [transferirContactos, setTransferirContactos] = useState(true);
  const [transferirEtiquetas, setTransferirEtiquetas] = useState(true);
  const [motivo, setMotivo] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setDetails(null);
    if (source === null || target === null) return undefined;
    let cancelled = false;
    setLoadingDetails(true);
    Promise.all([getClient(source.id), getClient(target.id)])
      .then(([s, t]) => {
        if (!cancelled) setDetails({ source: s, target: t });
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(toClientError(caught));
      })
      .finally(() => {
        if (!cancelled) setLoadingDetails(false);
      });
    return () => {
      cancelled = true;
    };
  }, [source, target]);

  const targetPersonas = new Set(details?.target.contactos.map((c) => c.personaContactoId) ?? []);
  const targetTags = new Set(details?.target.etiquetas.map((t) => t.id) ?? []);
  const contactsToTransfer = details?.source.contactos.filter((c) => !targetPersonas.has(c.personaContactoId)).length ?? 0;
  const tagsToTransfer = details?.source.etiquetas.filter((t) => !targetTags.has(t.id)).length ?? 0;
  const motivoValido = motivo.trim().length >= 10;
  const targetInactive = details?.target.estado === 'INACTIVO';

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (details === null || !confirmar || !motivoValido || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await mergeClients({
        sourceClientId: details.source.id,
        targetClientId: details.target.id,
        sourceVersion: details.source.version,
        targetVersion: details.target.version,
        motivo: motivo.trim(),
        confirmarFusion: true,
        transferirContactos,
        transferirEtiquetas,
      });
      onMerged(
        `«${result.source.comercial.nombre}» fusionado en «${result.target.comercial.nombre}»: ${result.contactosTransferidos} contacto(s) y ${result.etiquetasTransferidas} etiqueta(s) transferidos.`,
      );
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Fusionar clientes duplicados"
      description="La ficha de origen pasará a INACTIVO (sin borrado). La operación queda auditada."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="merge-form"
            variant="danger"
            busy={submitting}
            busyLabel="Fusionando…"
            disabled={details === null || !confirmar || !motivoValido || targetInactive}
          >
            Fusionar
          </Button>
        </>
      }
    >
      <form id="merge-form" noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert tone="error" requestId={error.requestId}>
            {error.message}
            {error.code === 'CONFLICT' && ' Vuelva a seleccionar los clientes para cargar la versión más reciente.'}
          </Alert>
        )}
        <ClientPicker label="Cliente origen (pasará a INACTIVO)" value={source} onChange={setSource} excludeId={target?.id} />
        <ClientPicker label="Cliente destino (se conserva)" value={target} onChange={setTarget} excludeId={source?.id} />

        {loadingDetails && (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Spinner /> Calculando el alcance de la fusión…
          </p>
        )}

        {details !== null && (
          <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">Resumen del impacto</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                «{details.source.comercial.nombre}» (<ClientStateBadge estado={details.source.estado} />) pasará a <strong>INACTIVO</strong>.
              </li>
              <li>{contactsToTransfer} contacto(s) no duplicados se vincularán al destino.</li>
              <li>{tagsToTransfer} etiqueta(s) operativas se añadirán al destino.</li>
              <li>
                Identificadores fiscales: <span className="font-mono">{details.source.fiscal?.idFiscal}</span> →{' '}
                <span className="font-mono">{details.target.fiscal?.idFiscal}</span>
              </li>
            </ul>
            {targetInactive && <p className="font-semibold text-red-700">El destino está INACTIVO: reactívelo antes de fusionar.</p>}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={transferirContactos} onChange={(e) => setTransferirContactos(e.target.checked)} />
              Transferir contactos
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={transferirEtiquetas} onChange={(e) => setTransferirEtiquetas(e.target.checked)} />
              Transferir etiquetas
            </label>
          </div>
        )}

        <label className="block space-y-1 text-sm">
          <span className="font-medium text-slate-700">Motivo de la fusión (mínimo 10 caracteres)</span>
          <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} className={INPUT_CLASS} />
          {motivo.length > 0 && !motivoValido && <span className="text-xs text-red-600">Indique un motivo de al menos 10 caracteres.</span>}
        </label>
        <label className="flex items-start gap-2 text-sm text-slate-800">
          <input type="checkbox" checked={confirmar} onChange={(e) => setConfirmar(e.target.checked)} className="mt-0.5" />
          Confirmo explícitamente la fusión asistida y entiendo que la ficha de origen quedará inactiva.
        </label>
      </form>
    </Modal>
  );
}
