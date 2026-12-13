import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { InvoiceSummary } from '../../../shared/schemas/invoices';
import type { QuoteSummary } from '../../../shared/schemas/quotes';
import { toClientError, type ApiClientError } from '../../api/client';
import { listInvoices, listQuotes } from '../../api/billing';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, Spinner } from '../../components/ui';
import { formatBusinessDate } from '../clients/clientUi';
import { InvoiceStateBadge, money, QuoteStateBadge } from './billingUi';

/** Tarjeta «Facturación y presupuestos recientes» de la ficha de cliente (FR-16) con accesos directos. */
export default function ClientBillingCard({ clienteId }: { clienteId: string }) {
  const { hasPermission } = useAuth();
  const canInvoice = hasPermission('invoices.create');
  const canQuote = hasPermission('quotes.create');
  const canSeeQuotes = hasPermission('quotes.read');
  const [invoices, setInvoices] = useState<InvoiceSummary[] | null>(null);
  const [quotes, setQuotes] = useState<QuoteSummary[] | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [inv, quo] = await Promise.all([
        listInvoices({ clienteId, pageSize: 5 }),
        canSeeQuotes ? listQuotes({ clienteId, pageSize: 5 }) : Promise.resolve(null),
      ]);
      setInvoices(inv.items);
      setQuotes(quo?.items ?? []);
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, [clienteId, canSeeQuotes]);

  useEffect(() => {
    void load();
  }, [load]);

  const q = `?clienteId=${encodeURIComponent(clienteId)}`;
  return (
    <section aria-label="Facturación reciente" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Facturación y presupuestos recientes</h2>
        <div className="flex flex-wrap gap-2">
          {canInvoice && (
            <Link to={`/facturacion/nueva${q}`} className="inline-flex items-center rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-brand-800">
              Nueva factura puntual
            </Link>
          )}
          {canQuote && (
            <Link
              to={`/facturacion/presupuestos/nuevo${q}`}
              className="inline-flex items-center rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Nuevo presupuesto
            </Link>
          )}
        </div>
      </div>
      {error !== null && (
        <Alert tone="error" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}
      {invoices === null && error === null && (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Cargando facturación…
        </p>
      )}
      {invoices !== null && (
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-xs font-semibold text-slate-600">Facturas</h3>
            {invoices.length === 0 ? (
              <p className="text-sm text-slate-500">Sin facturas todavía.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {invoices.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <Link to={`/facturacion/${i.id}`} className="block truncate font-mono font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {i.numeroFactura ?? 'Borrador sin número'}
                      </Link>
                      <p className="text-xs text-slate-500">{i.fechaEmision ? formatBusinessDate(i.fechaEmision) : '—'}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="tabular-nums">{money(i.importeTotalCents, i.divisa)}</span>
                      <InvoiceStateBadge estado={i.estado} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Link to={`/facturacion`} className="mt-2 inline-block text-xs font-semibold text-brand-700 hover:underline">
              Ver todas las facturas
            </Link>
          </div>
          {canSeeQuotes && (
            <div>
              <h3 className="mb-2 text-xs font-semibold text-slate-600">Presupuestos</h3>
              {quotes === null || quotes.length === 0 ? (
                <p className="text-sm text-slate-500">Sin presupuestos todavía.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {quotes.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <div className="min-w-0">
                        <Link to={`/facturacion/presupuestos/${p.id}`} className="block truncate font-mono font-medium text-slate-900 hover:text-brand-700 hover:underline">
                          {p.numeroPresupuesto}
                        </Link>
                        <p className="text-xs text-slate-500">Válido hasta {formatBusinessDate(p.fechaValidez)}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="tabular-nums">{money(p.importeTotalCents, p.divisa)}</span>
                        <QuoteStateBadge estado={p.estado} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
