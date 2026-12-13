import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { EstadoCliente } from '../../../shared/schemas/clients';
import type { SubscriptionSummary } from '../../../shared/schemas/subscriptions';
import { toClientError, type ApiClientError } from '../../api/client';
import { listSubscriptions } from '../../api/subscriptions';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, Spinner } from '../../components/ui';
import { formatBusinessDate } from '../clients/clientUi';
import { money, SubscriptionStateBadge } from './subscriptionUi';

/** Tarjeta «Suscripciones» de la ficha de cliente con acceso directo a «Nueva suscripción» (NFR-28). */
export default function ClientSubscriptionsCard({ clienteId, estadoCliente }: { clienteId: string; estadoCliente: EstadoCliente }) {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('subscriptions.create') && (estadoCliente === 'ACTIVO' || estadoCliente === 'PENDIENTE_VALIDACION');
  const [items, setItems] = useState<SubscriptionSummary[] | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setItems((await listSubscriptions({ clienteId, pageSize: 50 })).items);
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, [clienteId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-label="Suscripciones" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Suscripciones</h2>
        {canCreate && (
          <Link
            to={`/suscripciones/nueva?clienteId=${encodeURIComponent(clienteId)}`}
            className="inline-flex items-center rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-brand-800"
          >
            Nueva suscripción
          </Link>
        )}
      </div>
      {error !== null && (
        <Alert tone="error" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}
      {items === null && error === null && (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Cargando suscripciones…
        </p>
      )}
      {items !== null && items.length === 0 && <p className="text-sm text-slate-500">Este cliente no tiene suscripciones.</p>}
      {items !== null && items.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {items.map((s) => (
            <li key={s.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <Link to={`/suscripciones/${s.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                  {s.planNombre}
                </Link>
                <p className="text-xs text-slate-500">
                  {s.tramoNombre ? `${s.tramoNombre} · ` : ''}Inicio {formatBusinessDate(s.fechaInicio)}
                  {s.reactivacionPendienteRevision ? ' · Reactivación vencida' : ''}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm tabular-nums text-slate-900">{money(s.tarifaAcordadaCents, s.divisa)}/mes</span>
                <SubscriptionStateBadge estado={s.estado} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
