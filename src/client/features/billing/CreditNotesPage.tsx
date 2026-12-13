import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { BillingConfigPublic } from '../../../shared/schemas/billing-catalog';
import type { CreditNoteSummaryItem, EstadoRectificativa } from '../../../shared/schemas/credit-notes';
import { getBillingConfig } from '../../api/billing';
import { toClientError, type ApiClientError } from '../../api/client';
import { listCreditNotes } from '../../api/credit-notes';
import { documentDownloadUrl } from '../../api/documents';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { formatBusinessDate } from '../clients/clientUi';
import { BillingSubNav, CreditNoteStateBadge, money } from './billingUi';
import { ApproveCreditNoteModal, RejectCreditNoteModal } from './CreditNoteModals';

const PAGE_LIMIT = 20;

const FILTER_TABS: Array<{ value: '' | EstadoRectificativa; label: string }> = [
  { value: '', label: 'Todas' },
  { value: 'PENDIENTE_APROBACION', label: 'Pendiente de aprobación' },
  { value: 'EMITIDA', label: 'Emitida' },
  { value: 'RECHAZADA', label: 'Rechazada' },
];

function isSelfApprovalBlocked(item: CreditNoteSummaryItem, userId: string | undefined, config: BillingConfigPublic | null): boolean {
  if (!userId || !config) return false;
  if (item.solicitadoPor.id !== userId) return false;
  const amountBase = item.importeMonedaBaseCents ?? item.importeRectificacionCents;
  return amountBase > config.umbralAutoaprobacionCents;
}

/**
 * Listado paginado de Facturas Rectificativas / Notas de Crédito (`/facturacion/rectificativas`, FR-87, RB-07).
 */
export default function CreditNotesPage() {
  const { hasPermission, user } = useAuth();
  const toast = useToast();
  const canApprove = hasPermission('credit_notes.approve');

  const [estado, setEstado] = useState<'' | EstadoRectificativa>('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<CreditNoteSummaryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [config, setConfig] = useState<BillingConfigPublic | null>(null);
  const [modal, setModal] = useState<{ kind: 'approve' | 'reject'; item: CreditNoteSummaryItem } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listCreditNotes({
        estado: estado === '' ? undefined : estado,
        q: debouncedSearch.trim() || undefined,
        limit: PAGE_LIMIT,
        offset,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, estado, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    getBillingConfig()
      .then(setConfig)
      .catch(() => setConfig(null));
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));
  const currentPage = Math.floor(offset / PAGE_LIMIT) + 1;

  return (
    <div className="space-y-6">
      <BillingSubNav active="credit-notes" />

      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Facturas rectificativas</h1>
          <p className="mt-1 text-sm text-slate-600">
            Notas de crédito vinculadas a facturas emitidas, con autorización administrativa, numeración correlativa y PDF inmutable en R2.
          </p>
        </div>
      </header>

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.value || 'ALL'}
              type="button"
              onClick={() => {
                setEstado(tab.value);
                setOffset(0);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                estado === tab.value ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="w-full sm:max-w-xs">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOffset(0);
            }}
            placeholder="Buscar por número, factura, cliente o motivo…"
            aria-label="Buscar rectificativas"
            className={INPUT_CLASS}
          />
        </div>
      </div>

      {error !== null ? (
        <Alert
          tone="error"
          title="No se pudieron cargar las facturas rectificativas"
          requestId={error.requestId}
          action={
            <Button variant="secondary" onClick={() => void load()}>
              Reintentar
            </Button>
          }
        >
          {error.message}
        </Alert>
      ) : loading ? (
        <TableSkeleton rows={5} />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-medium text-slate-700">No hay facturas rectificativas que coincidan con los filtros.</p>
          <p className="mt-1 text-xs text-slate-500">
            Puede solicitar una rectificativa desde la ficha de cualquier factura en estado Emitida, Vencida o Pagada.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {/* Vista escritorio */}
          <div className="hidden overflow-x-auto md:block">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">Número / Tipo</th>
                  <th scope="col" className="px-4 py-3">Factura original</th>
                  <th scope="col" className="px-4 py-3">Cliente</th>
                  <th scope="col" className="px-4 py-3">Estado</th>
                  <th scope="col" className="px-4 py-3 text-right">Importe abonado</th>
                  <th scope="col" className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => {
                  const rb07 = isSelfApprovalBlocked(item, user?.id, config);
                  return (
                    <tr key={item.id} className="align-top">
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-slate-900">
                          {item.numeroRectificativa ?? <span className="font-sans text-xs text-slate-500">Pendiente de numerar</span>}
                        </p>
                        <p className="text-xs text-slate-500">
                          {item.tipoRectificacion === 'TOTAL' ? 'Total' : 'Parcial'}
                          {item.fechaEmision ? ` · ${formatBusinessDate(item.fechaEmision)}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Link to={`/facturacion/${item.facturaOriginalId}`} className="font-mono font-medium text-brand-700 hover:underline">
                          {item.facturaOriginalNumero ?? item.facturaOriginalId.slice(0, 8)}
                        </Link>
                        <p className="mt-0.5 line-clamp-2 max-w-xs text-xs text-slate-500">{item.motivo}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Link to={`/clientes/${item.cliente.id}`} className="font-medium text-slate-900 hover:underline">
                          {item.cliente.nombreComercial}
                        </Link>
                        <p className="text-xs text-slate-500">Solicitada por {item.solicitadoPor.nombre}</p>
                      </td>
                      <td className="px-4 py-3">
                        <CreditNoteStateBadge estado={item.estado} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <p className="font-semibold tabular-nums text-rose-700">− {money(item.importeRectificacionCents, item.divisa)}</p>
                        {item.saldoFavorClienteCents > 0 && (
                          <p className="text-xs text-teal-700">Crédito favor: {money(item.saldoFavorClienteCents, item.divisa)}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          {item.estado === 'EMITIDA' && item.pdfDocumentId !== null && (
                            <a
                              href={documentDownloadUrl(item.pdfDocumentId, 'attachment')}
                              className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                            >
                              Descargar PDF
                            </a>
                          )}
                          {item.estado === 'PENDIENTE_APROBACION' && canApprove && (
                            <>
                              <Button
                                className="px-3 py-1.5 text-xs"
                                disabled={rb07}
                                title={rb07 ? 'RB-07: supera el umbral de autoaprobación; debe aprobarla otro Administrador' : undefined}
                                onClick={() => setModal({ kind: 'approve', item })}
                              >
                                Aprobar y emitir
                              </Button>
                              <Button
                                variant="secondary"
                                className="px-3 py-1.5 text-xs text-red-700"
                                onClick={() => setModal({ kind: 'reject', item })}
                              >
                                Rechazar
                              </Button>
                            </>
                          )}
                        </div>
                        {item.estado === 'PENDIENTE_APROBACION' && canApprove && rb07 && (
                          <p className="mt-1 text-xs text-amber-700">RB-07: debe aprobarla otro Administrador.</p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Vista móvil */}
          <ul className="divide-y divide-slate-200 md:hidden">
            {items.map((item) => {
              const rb07 = isSelfApprovalBlocked(item, user?.id, config);
              return (
                <li key={item.id} className="space-y-2 p-4 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono font-semibold text-slate-900">
                        {item.numeroRectificativa ?? 'Pendiente de aprobación'}
                      </p>
                      <p className="text-xs text-slate-500">
                        Factura:{' '}
                        <Link to={`/facturacion/${item.facturaOriginalId}`} className="font-mono text-brand-700 underline">
                          {item.facturaOriginalNumero ?? item.facturaOriginalId.slice(0, 8)}
                        </Link>{' '}
                        · {item.tipoRectificacion}
                      </p>
                    </div>
                    <CreditNoteStateBadge estado={item.estado} />
                  </div>
                  <p className="text-xs text-slate-700">{item.cliente.nombreComercial}</p>
                  <p className="text-xs text-slate-500">{item.motivo}</p>
                  <p className="font-semibold tabular-nums text-rose-700">− {money(item.importeRectificacionCents, item.divisa)}</p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {item.estado === 'EMITIDA' && item.pdfDocumentId !== null && (
                      <a
                        href={documentDownloadUrl(item.pdfDocumentId, 'attachment')}
                        className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        Descargar PDF
                      </a>
                    )}
                    {item.estado === 'PENDIENTE_APROBACION' && canApprove && (
                      <>
                        <Button className="px-3 py-1.5 text-xs" disabled={rb07} onClick={() => setModal({ kind: 'approve', item })}>
                          Aprobar y emitir
                        </Button>
                        <Button variant="secondary" className="px-3 py-1.5 text-xs text-red-700" onClick={() => setModal({ kind: 'reject', item })}>
                          Rechazar
                        </Button>
                      </>
                    )}
                  </div>
                  {item.estado === 'PENDIENTE_APROBACION' && canApprove && rb07 && (
                    <p className="text-xs text-amber-700">RB-07: supera el umbral de autoaprobación; debe aprobarla otro Administrador.</p>
                  )}
                </li>
              );
            })}
          </ul>

          {/* Paginación en servidor */}
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <span>
              Mostrando {offset + 1}–{Math.min(offset + items.length, total)} de {total}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="secondary" className="px-3 py-1 text-xs" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_LIMIT))}>
                Anterior
              </Button>
              <span>
                Página {currentPage} de {totalPages}
              </span>
              <Button
                variant="secondary"
                className="px-3 py-1 text-xs"
                disabled={offset + PAGE_LIMIT >= total}
                onClick={() => setOffset(offset + PAGE_LIMIT)}
              >
                Siguiente
              </Button>
            </div>
          </div>
        </div>
      )}

      {modal?.kind === 'approve' && (
        <ApproveCreditNoteModal
          creditNote={modal.item}
          onClose={() => setModal(null)}
          onReload={() => {
            setModal(null);
            void load();
          }}
          onApproved={(result) => {
            setModal(null);
            toast.show(`Rectificativa ${result.creditNote.numeroRectificativa ?? ''} emitida con PDF inmutable.`);
            void load();
          }}
        />
      )}
      {modal?.kind === 'reject' && (
        <RejectCreditNoteModal
          creditNote={modal.item}
          onClose={() => setModal(null)}
          onReload={() => {
            setModal(null);
            void load();
          }}
          onRejected={() => {
            setModal(null);
            toast.show('Solicitud de rectificativa rechazada.');
            void load();
          }}
        />
      )}
    </div>
  );
}
