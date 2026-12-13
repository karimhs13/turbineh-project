import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  EstadoPropuestaSchema,
  OrigenPropuestaSchema,
  type PriceProposalPublic,
  type PriceProposalsListResponse,
  type TierReviewsListResponse,
} from '../../../shared/schemas/subscriptions';
import { toClientError, type ApiClientError } from '../../api/client';
import { listPriceProposals, listTierReviews } from '../../api/subscriptions';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, EmptyState, INPUT_CLASS, Pagination, TableSkeleton } from '../../components/ui';
import { DelegatedBadge, formatBusinessDate } from '../clients/clientUi';
import { ApproveProposalModal, isSelfApprovalBlocked, RejectProposalModal } from './ProposalModals';
import { DiffAmount, ESTADO_PROPUESTA_LABELS, money, ORIGEN_PROPUESTA_LABELS, ProposalStateBadge, RetroBadge, SubNav } from './subscriptionUi';

const PAGE_SIZE = 10;
type Tab = 'proposals' | 'reviews';

function ProposalsTab() {
  const { hasPermission, user } = useAuth();
  const toast = useToast();
  const canApprove = hasPermission('subscriptions.proposals.approve');
  const [estado, setEstado] = useState('PENDIENTE');
  const [origen, setOrigen] = useState('');
  const [soloRetro, setSoloRetro] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PriceProposalsListResponse | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [modal, setModal] = useState<{ kind: 'approve' | 'reject'; proposal: PriceProposalPublic } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setError(null);
    try {
      const response = await listPriceProposals(
        { page, pageSize: PAGE_SIZE, estado, origen, soloRetroactivas: soloRetro ? 'true' : undefined },
        controller.signal,
      );
      if (!controller.signal.aborted) setData(response);
    } catch (caught) {
      if (!controller.signal.aborted) setError(toClientError(caught));
    }
  }, [page, estado, origen, soloRetro]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);
  useEffect(() => setPage(1), [estado, origen, soloRetro]);

  const done = (message: string) => {
    setModal(null);
    toast.show(message);
    void load();
  };

  return (
    <div className="space-y-4">
      <section aria-label="Filtros de propuestas" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-slate-700">Estado</span>
          <select value={estado} onChange={(e) => setEstado(e.target.value)} className={INPUT_CLASS}>
            <option value="">Todos</option>
            {EstadoPropuestaSchema.options.map((e) => (
              <option key={e} value={e}>
                {ESTADO_PROPUESTA_LABELS[e]}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-slate-700">Origen</span>
          <select value={origen} onChange={(e) => setOrigen(e.target.value)} className={INPUT_CLASS}>
            <option value="">Todos</option>
            {OrigenPropuestaSchema.options.map((o) => (
              <option key={o} value={o}>
                {ORIGEN_PROPUESTA_LABELS[o]}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={soloRetro} onChange={(e) => setSoloRetro(e.target.checked)} />
          Solo retroactivas
        </label>
      </section>

      {error !== null && (
        <Alert tone="error" title="No se pudieron cargar las propuestas" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}
      {data === null && error === null && <TableSkeleton />}
      {data !== null && data.items.length === 0 && (
        <EmptyState
          title={estado === 'PENDIENTE' ? 'No hay propuestas pendientes' : 'No hay propuestas con estos filtros'}
          description="Las propuestas se crean desde la ficha de cada suscripción (revisión de tramo o ajuste manual)."
        />
      )}
      {data !== null && data.items.length > 0 && (
        <>
          <ul className="space-y-3">
            {data.items.map((p) => {
              const blocked = isSelfApprovalBlocked(p, user?.id);
              return (
                <li key={p.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ProposalStateBadge estado={p.estado} />
                        <span className="text-sm font-medium text-slate-900">{ORIGEN_PROPUESTA_LABELS[p.origen]}</span>
                        {p.esRetroactiva && <RetroBadge />}
                      </div>
                      <Link to={`/suscripciones/${p.suscripcionId}`} className="block font-semibold text-slate-900 hover:text-brand-700 hover:underline">
                        {p.clienteNombre} · {p.planNombre}
                      </Link>
                      <p className="text-sm tabular-nums text-slate-700">
                        {money(p.importeAnteriorCents, p.divisa)} → {money(p.importePropuestoCents, p.divisa)} (<DiffAmount value={p.diferenciaCents} currency={p.divisa} />) desde{' '}
                        {formatBusinessDate(p.fechaVigenciaAplicacion)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {p.tramoActualNombre ?? 'Sin tramo'} → {p.tramoPropuestoNombre ?? 'mismo tramo'}
                        {p.volumenFacturacionAnualCents !== null ? ` · Volumen ${money(p.volumenFacturacionAnualCents, p.divisa)}` : ''}
                        {p.fuenteFacturacion ? ` · Fuente: ${p.fuenteFacturacion}` : ''}
                      </p>
                      <p className="text-xs text-slate-500">
                        {p.motivo} · Solicitada por {p.solicitadoPor.nombre} el {formatBusinessDate(p.fechaSolicitud)}
                        {p.evaluadoPor ? ` · Evaluada por ${p.evaluadoPor.nombre}` : ''}
                      </p>
                    </div>
                    {canApprove && p.estado === 'PENDIENTE' && (
                      <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
                        <div className="flex gap-2">
                          <Button onClick={() => setModal({ kind: 'approve', proposal: p })} disabled={blocked} className="px-3 py-1.5 text-xs">
                            Aprobar
                          </Button>
                          <Button variant="secondary" onClick={() => setModal({ kind: 'reject', proposal: p })} className="px-3 py-1.5 text-xs">
                            Rechazar
                          </Button>
                        </div>
                        {blocked && <p className="max-w-xs text-xs text-amber-700">Bloqueado (RB-07): no puede aprobar su propia propuesta por superar el umbral o ser retroactiva. Debe aprobarla otro Administrador.</p>}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <Pagination
            page={data.pagination.page}
            pageSize={data.pagination.pageSize}
            totalItems={data.pagination.totalItems}
            totalPages={data.pagination.totalPages}
            onPageChange={setPage}
          />
        </>
      )}

      {modal?.kind === 'approve' && <ApproveProposalModal proposal={modal.proposal} onClose={() => setModal(null)} onDone={() => done('Propuesta aprobada y tarifa actualizada.')} />}
      {modal?.kind === 'reject' && <RejectProposalModal proposal={modal.proposal} onClose={() => setModal(null)} onDone={() => done('Propuesta rechazada.')} />}
    </div>
  );
}

function ReviewsTab() {
  const [soloElegibles, setSoloElegibles] = useState(true);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<TierReviewsListResponse | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setError(null);
    try {
      const response = await listTierReviews({ page, pageSize: PAGE_SIZE, soloElegibles: soloElegibles ? 'true' : 'false' }, controller.signal);
      if (!controller.signal.aborted) setData(response);
    } catch (caught) {
      if (!controller.signal.aborted) setError(toClientError(caught));
    }
  }, [page, soloElegibles]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);
  useEffect(() => setPage(1), [soloElegibles]);

  return (
    <div className="space-y-4">
      <Alert tone="info">
        Suscripciones activas con tramos anuales y 12 meses o más desde su última revisión (FR-48). Abra la ficha para evaluar el tramo con el volumen verificado y
        crear la propuesta (FR-89).
      </Alert>
      <label className="inline-flex items-center gap-2 text-sm">
        <input type="checkbox" checked={soloElegibles} onChange={(e) => setSoloElegibles(e.target.checked)} />
        Solo elegibles o con propuestas pendientes
      </label>
      {error !== null && (
        <Alert tone="error" title="No se pudo cargar la campaña" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}
      {data === null && error === null && <TableSkeleton />}
      {data !== null && data.items.length === 0 && <EmptyState title="No hay suscripciones pendientes de revisión anual" description="Vuelva a consultar más adelante." />}
      {data !== null && data.items.length > 0 && (
        <>
          <ul className="space-y-3">
            {data.items.map((r) => (
              <li key={r.suscripcionId} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{r.clienteNombre}</span>
                    <DelegatedBadge accesoVia={r.accesoVia} />
                    {r.elegible ? (
                      <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">Revisión pendiente</span>
                    ) : (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">Al día</span>
                    )}
                    {r.propuestasPendientes > 0 && <span className="text-xs text-sky-700">{r.propuestasPendientes} propuesta(s) pendiente(s)</span>}
                  </div>
                  <p className="text-sm text-slate-600">
                    {r.planNombre}
                    {r.tramoNombre ? ` · ${r.tramoNombre}` : ''} · {money(r.tarifaAcordadaCents, r.divisa)}/mes
                  </p>
                  <p className="text-xs text-slate-500">
                    Referencia {formatBusinessDate(r.fechaReferenciaRevision)} · {r.diasDesdeUltimaRevision} días desde la última revisión
                  </p>
                </div>
                <Link to={`/suscripciones/${r.suscripcionId}`} className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  Abrir ficha y evaluar tramo
                </Link>
              </li>
            ))}
          </ul>
          <Pagination
            page={data.pagination.page}
            pageSize={data.pagination.pageSize}
            totalItems={data.pagination.totalItems}
            totalPages={data.pagination.totalPages}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}

/** Propuestas de ajuste y campaña de revisión anual de tramos (FR-07, FR-48, FR-89, RB-07, RB-33). */
export default function PriceProposalsPage() {
  const [tab, setTab] = useState<Tab>('proposals');
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Revisiones y propuestas de ajuste</h1>
        <p className="mt-1 text-sm text-slate-500">Las tarifas solo cambian tras la aprobación de un Administrador; nunca se generan facturas retroactivas automáticas.</p>
      </header>
      <SubNav active="proposals" />
      <div role="tablist" aria-label="Secciones" className="flex gap-1 border-b border-slate-200">
        {(
          [
            ['proposals', 'Propuestas de ajuste'],
            ['reviews', 'Campaña de revisión anual'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === key ? 'border-brand-700 text-brand-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'proposals' ? <ProposalsTab /> : <ReviewsTab />}
    </div>
  );
}
