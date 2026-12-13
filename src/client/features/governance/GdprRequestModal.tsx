import { useState, type FormEvent } from 'react';
import type { ClientContactLink } from '../../../shared/schemas/contacts';
import type { AlcanceAnonimizacion } from '../../../shared/schemas/governance';
import { toClientError, type ApiClientError } from '../../api/client';
import { createGdprRequest } from '../../api/governance';
import { Alert, Button, INPUT_CLASS } from '../../components/ui';
import { SimpleField as Field, SimpleModal as Modal } from './governanceUi';

export interface GdprRequestModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  defaultClienteId?: string;
  defaultClienteNombre?: string;
  contacts?: readonly ClientContactLink[];
  availableClients?: ReadonlyArray<{ id: string; nombre: string }>;
}

export default function GdprRequestModal({
  open,
  onClose,
  onCreated,
  defaultClienteId,
  defaultClienteNombre,
  contacts = [],
  availableClients = [],
}: GdprRequestModalProps) {
  const [alcance, setAlcance] = useState<AlcanceAnonimizacion>('CONTACTO_EN_CLIENTE');
  const [clienteId, setClienteId] = useState(defaultClienteId ?? availableClients[0]?.id ?? '');
  const [personaContactoId, setPersonaContactoId] = useState(contacts[0]?.personaContactoId ?? '');
  const [documentoSolicitud, setDocumentoSolicitud] = useState('RGPD-2026-');
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const effectiveClientId = defaultClienteId ?? clienteId;
  const needsContact = alcance !== 'CLIENTE';

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createGdprRequest({
        alcance,
        clienteId: effectiveClientId,
        personaContactoId: needsContact ? personaContactoId.trim() : null,
        documentoSolicitud: documentoSolicitud.trim(),
        motivo: motivo.trim(),
      });
      onCreated();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Nueva solicitud documentada RGPD">
      <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        <Alert tone="info">
          Esta solicitud queda pendiente de análisis de impacto y confirmación por un Administrador. Facturas, PDFs y auditoría permanecen siempre intactos (RB-10, Q-08).
        </Alert>

        {error !== null && (
          <Alert tone="error" title="No se pudo registrar la solicitud" requestId={error.requestId}>
            {error.message}
          </Alert>
        )}

        <Field id="gdpr-alcance" label="Alcance de supresión" required>
          <select
            id="gdpr-alcance"
            className={INPUT_CLASS}
            value={alcance}
            onChange={(e) => setAlcance(e.target.value as AlcanceAnonimizacion)}
          >
            <option value="CONTACTO_EN_CLIENTE">CONTACTO_EN_CLIENTE (preserva otros vínculos N:M)</option>
            <option value="CONTACTO_GLOBAL">CONTACTO_GLOBAL (desactiva en todas las empresas)</option>
            <option value="CLIENTE">CLIENTE (detiene suscripciones y evalúa deuda pendiente)</option>
          </select>
        </Field>

        {defaultClienteId ? (
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
            Cliente: <strong className="text-slate-900">{defaultClienteNombre ?? defaultClienteId}</strong>
          </div>
        ) : (
          <Field id="gdpr-client" label="Cliente afectado" required>
            <select
              id="gdpr-client"
              className={INPUT_CLASS}
              value={clienteId}
              onChange={(e) => setClienteId(e.target.value)}
              required
            >
              <option value="">Seleccione un cliente...</option>
              {availableClients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </Field>
        )}

        {needsContact && (
          <Field id="gdpr-contact" label="Persona de contacto afectada" required>
            {contacts.length > 0 ? (
              <select
                id="gdpr-contact"
                className={INPUT_CLASS}
                value={personaContactoId}
                onChange={(e) => setPersonaContactoId(e.target.value)}
                required
              >
                <option value="">Seleccione contacto...</option>
                {contacts.map((c) => (
                  <option key={c.linkId} value={c.personaContactoId}>
                    {c.nombre} ({c.email}) — {c.rol}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="gdpr-contact"
                placeholder="UUID de persona_contacto"
                className={INPUT_CLASS}
                value={personaContactoId}
                onChange={(e) => setPersonaContactoId(e.target.value)}
                required
              />
            )}
          </Field>
        )}

        <Field id="gdpr-doc" label="Referencia documental de la solicitud" required hint="Ej.: RGPD-2026-042 o expediente DPO">
          <input
            id="gdpr-doc"
            className={INPUT_CLASS}
            value={documentoSolicitud}
            onChange={(e) => setDocumentoSolicitud(e.target.value)}
            required
          />
        </Field>

        <Field id="gdpr-motivo" label="Motivo documentado (mín. 10 caracteres)" required>
          <textarea
            id="gdpr-motivo"
            rows={3}
            className={INPUT_CLASS}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            required
          />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            busy={busy}
            busyLabel="Procesando..."
            disabled={!effectiveClientId || (needsContact && !personaContactoId.trim()) || motivo.trim().length < 10}
          >
            Registrar solicitud RGPD
          </Button>
        </div>
      </form>
    </Modal>
  );
}
