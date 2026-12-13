import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { DeliveriesListResponse, DeliveryDetail, DeliveryPublic } from '../../../shared/schemas/communications';
import { toClientError, type ApiClientError } from '../../api/client';
import { listDeliveries } from '../../api/communications';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, EmptyState, formatUtcInstant, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { formatBusinessDate } from '../clients/clientUi';
import {
  ChannelBadge,
  CLAVE_AVISO_LABELS,
  CommunicationsSubNav,
  DeliveryDetailModal,
  DeliveryStatusBadge,
  RetryDeliveryModal,
  WhatsAppContingencyBadge,
} from './communicationsUi';

const PAGE_LIMIT = 20;

function MetricCard({ label, value, tone = 'slate' }: { label: string; value: number; tone?: 'slate' | 'emerald' | 'amber' | 'red' | 'teal' | 'sky' }) {
  const colors: Readonly<Record<typeof tone, string>> = {
    slate: 'text-slate-900',
    emerald: 'text-emerald-700',
    amber: 'text-amber-700',
    red: 'text-red-700',
    teal: 'text-teal-700',
    sky: 'text-sky-700',
  };
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${colors[tone]}`}>{value}</p>
    </div>
  );
}

/**
 * Panel de observabilidad de comunicaciones y envíos (FR-38, FR-59, NFR-45).
 * LECTOR ve únicamente los envíos de su cartera y delegaciones vigentes; ADMIN+ ve observabilidad global.
 */
export default function CommunicationsPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const isGlobal = hasPermission('communications.read_all');
  const canRetry = hasPermission('communications.retry');

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [estado, setEstado] = useState('');
  const [canal, setCanal] = useState('');
  const [claveAviso, setClaveAviso] = useState('');
  const [esPrueba, setEsPrueba] = useState('');
  const [offset, setOffset] = useState(0);

  const [data, setData] = useState<DeliveriesListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [retryTarget, setRetryTarget] = useState<DeliveryPublic | DeliveryDetail | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await listDeliveries(
          {
            limit: PAGE_LIMIT,
            offset,
            estado: estado || undefined,
            canal: canal || undefined,
            claveAviso: claveAviso || undefined,
            esPrueba: esPrueba || undefined,
            search: debouncedSearch.trim() || undefined,
          },
          signal,
        );
        setData(res);
      } catch (caught) {
        if (signal?.aborted) return;
        setError(toClientError(caught));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [canal, claveAviso, debouncedSearch, esPrueba, estado, offset],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const resetFilters = () => {
    setSearch('');
    setEstado('');
    setCanal('');
    setClaveAviso('');
    setEsPrueba('');
    setOffset(0);
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_LIMIT)) : 1;
  const currentPage = Math.floor(offset / PAGE_LIMIT) + 1;

  return (
    <div className="space-y-6">
      <CommunicationsSubNav active="deliveries" />

      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Comunicaciones y observabilidad</h1>
          <p className="mt-1 text-sm text-slate-600">
            {isGlobal
              ? 'Seguimiento global de envíos por correo y contingencia WhatsApp simulados (FR-38).'
              : 'Envíos de facturas correspondientes a su cartera asignada y delegaciones vigentes.'}
          </p>
        </div>
        <Button variant="secondary" onClick={() => void load()}>
          Actualizar
        </Button>
      </header>

      {data !== null && (
        <section aria-label="Métricas de observabilidad" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <MetricCard label="Total envíos" value={data.metrics.total} />
          <MetricCard label="Entregados" value={data.metrics.entregados} tone="emerald" />
          <MetricCard label="Pendientes" value={data.metrics.pendientes} tone="amber" />
          <MetricCard label="Fallidos" value={data.metrics.fallidos} tone="red" />
          <MetricCard label="Aplazados calendario" value={data.metrics.aplazadosCalendario} tone="sky" />
          <MetricCard label="Contingencia WA" value={data.metrics.contingenciaWhatsappEnviados} tone="teal" />
        </section>
      )}

      <section aria-label="Filtros" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-6">
        <input
          type="search"
          aria-label="Buscar por destinatario, cliente o factura"
          placeholder="Buscar destinatario, cliente o factura…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setOffset(0); }}
          className={`${INPUT_CLASS} lg:col-span-2`}
        />
        <select
          aria-label="Filtrar por estado"
          value={estado}
          onChange={(e) => { setEstado(e.target.value); setOffset(0); }}
          className={INPUT_CLASS}
        >
          <option value="">Todos los estados</option>
          <option value="ENTREGADO">Entregado</option>
          <option value="ENVIADO">Enviado</option>
          <option value="PENDIENTE">Pendiente</option>
          <option value="FALLIDO">Fallido</option>
        </select>
        <select
          aria-label="Filtrar por canal"
          value={canal}
          onChange={(e) => { setCanal(e.target.value); setOffset(0); }}
          className={INPUT_CLASS}
        >
          <option value="">Todos los canales</option>
          <option value="EMAIL">Email</option>
          <option value="WHATSAPP">WhatsApp</option>
        </select>
        <select
          aria-label="Filtrar por tipo de aviso"
          value={claveAviso}
          onChange={(e) => { setClaveAviso(e.target.value); setOffset(0); }}
          className={INPUT_CLASS}
        >
          <option value="">Todos los avisos</option>
          {Object.entries(CLAVE_AVISO_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        {isGlobal ? (
          <select
            aria-label="Filtrar pruebas"
            value={esPrueba}
            onChange={(e) => { setEsPrueba(e.target.value); setOffset(0); }}
            className={INPUT_CLASS}
          >
            <option value="">Reales y pruebas</option>
            <option value="false">Solo reales</option>
            <option value="true">Solo pruebas</option>
          </select>
        ) : (
          <Button variant="secondary" onClick={resetFilters}>
            Limpiar
          </Button>
        )}
      </section>

      {error !== null && (
        <Alert tone="error" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}

      {loading && data === null && <TableSkeleton rows={6} />}

      {data !== null && data.items.length === 0 && !loading && (
        <EmptyState
          title="No se encontraron envíos con los filtros actuales"
          description="Puede enviar una factura emitida desde la sección de Facturación o ajustar los filtros."
        />
      )}

      {data !== null && data.items.length > 0 && (
        <>
          {/* Tabla escritorio */}
          <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:block">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Destinatario</th>
                    <th className="px-4 py-3">Factura / Cliente</th>
                    <th className="px-4 py-3">Canal / Aviso</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3">Fecha</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{item.nombreDestinatario}</p>
                        <p className="font-mono text-xs text-slate-500">{item.destinatario}</p>
                      </td>
                      <td className="px-4 py-3">
                        {item.facturaId ? (
                          <Link to={`/facturacion/${item.facturaId}`} className="font-mono font-medium text-brand-700 hover:underline">
                            {item.facturaNumero ?? item.facturaId.slice(0, 8)}
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-400">Sin factura (prueba)</span>
                        )}
                        {item.clienteNombre && <p className="text-xs text-slate-600">{item.clienteNombre}</p>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <ChannelBadge canal={item.canal} />
                          <span className="text-xs text-slate-700">{CLAVE_AVISO_LABELS[item.claveAviso]}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">Idioma: {item.idiomaAplicado.toUpperCase()} · Intentos: {item.numeroIntentos}</p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <DeliveryStatusBadge estado={item.estado} />
                          <WhatsAppContingencyBadge estado={item.whatsappContingenciaEstado} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <p>Prog.: {formatBusinessDate(item.fechaProgramada)}</p>
                        {item.aplazadoDesdeFecha && (
                          <p className="text-sky-700">Desde: {formatBusinessDate(item.aplazadoDesdeFecha)}</p>
                        )}
                        {item.fechaEnvio && <p className="text-slate-500">{formatUtcInstant(item.fechaEnvio).local}</p>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setDetailId(item.id)}>
                            Intentos
                          </Button>
                          {canRetry && (item.estado === 'FALLIDO' || item.estado === 'PENDIENTE') && (
                            <Button className="px-3 py-1.5 text-xs" onClick={() => setRetryTarget(item)}>
                              Reintentar
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Tarjetas móvil */}
          <ul className="space-y-3 md:hidden">
            {data.items.map((item) => (
              <li key={item.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm text-sm">
                <div className="flex flex-wrap items-center gap-1.5">
                  <DeliveryStatusBadge estado={item.estado} />
                  <ChannelBadge canal={item.canal} />
                  <WhatsAppContingencyBadge estado={item.whatsappContingenciaEstado} />
                </div>
                <div>
                  <p className="font-semibold text-slate-900">{item.nombreDestinatario}</p>
                  <p className="break-all font-mono text-xs text-slate-500">{item.destinatario}</p>
                </div>
                <p className="text-xs text-slate-600">
                  {CLAVE_AVISO_LABELS[item.claveAviso]}
                  {item.facturaNumero ? ` · ${item.facturaNumero}` : ''}
                  {item.clienteNombre ? ` · ${item.clienteNombre}` : ''}
                </p>
                <p className="text-xs text-slate-500">
                  Programado: {formatBusinessDate(item.fechaProgramada)} · Intentos: {item.numeroIntentos}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setDetailId(item.id)}>
                    Ver intentos
                  </Button>
                  {canRetry && (item.estado === 'FALLIDO' || item.estado === 'PENDIENTE') && (
                    <Button className="px-3 py-1.5 text-xs" onClick={() => setRetryTarget(item)}>
                      Reintentar
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {/* Paginación */}
          {data.total > PAGE_LIMIT && (
            <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-sm text-slate-600">
              <span>
                Página {currentPage} de {totalPages} ({data.total} envíos)
              </span>
              <div className="flex gap-2">
                <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_LIMIT))}>
                  Anterior
                </Button>
                <Button
                  variant="secondary"
                  disabled={offset + PAGE_LIMIT >= data.total}
                  onClick={() => setOffset(offset + PAGE_LIMIT)}
                >
                  Siguiente
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {detailId !== null && (
        <DeliveryDetailModal
          deliveryId={detailId}
          onClose={() => setDetailId(null)}
          {...(canRetry
            ? {
                onOpenRetry: (d) => {
                  setDetailId(null);
                  setRetryTarget(d);
                },
              }
            : {})}
        />
      )}

      {retryTarget !== null && (
        <RetryDeliveryModal
          delivery={retryTarget}
          onClose={() => setRetryTarget(null)}
          onDone={() => {
            setRetryTarget(null);
            toast.show('Reintento ejecutado.');
            void load();
          }}
        />
      )}
    </div>
  );
}
