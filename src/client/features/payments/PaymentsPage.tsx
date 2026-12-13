import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import CommentsPanel from '../operations/CommentsPanel';
import { cents, centsToDecimalString, parseDecimalToCents } from '../../../shared/money';
import type { OrigenPago } from '../../../shared/payments';
import type { BillingConfigPublic } from '../../../shared/schemas/billing-catalog';
import type { InvoiceSummary } from '../../../shared/schemas/invoices';
import type {
  BadDebtCaseDto,
  BadDebtCasesListResponse,
  IncidentDto,
  IncidentsListResponse,
  IngestPaymentResponse,
  PaymentEventsListResponse,
} from '../../../shared/schemas/payments';
import { getBillingConfig, listInvoices } from '../../api/billing';
import { listClients } from '../../api/clients';
import { toClientError, type ApiClientError } from '../../api/client';
import { listBadDebtCases, listIncidents, listPaymentEvents, simulatePaymentEvent } from '../../api/payments';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, EmptyState, Field, INPUT_CLASS, Pagination, TableSkeleton } from '../../components/ui';
import { formatBusinessDate } from '../clients/clientUi';
import {
  ApproveBadDebtModal,
  BadDebtStateBadge,
  CreateIncidentModal,
  DiscrepancyBadge,
  formatPaymentMoney,
  IncidentManageModal,
  IncidentOriginBadge,
  IncidentPriorityBadge,
  IncidentStateBadge,
  isBadDebtSelfApprovalBlocked,
  PaymentOriginBadge,
  PaymentStateBadge,
  RejectBadDebtModal,
  RoutingBadge,
} from './paymentsUi';

type PaymentsTab = 'events' | 'simulator' | 'incidents' | 'bad-debt';

function todayBusinessDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Vista principal del Módulo 5 (`/cobros`):
 * - Movimientos y Conciliación (bandeja manual + enrutamiento `Q-09`)
 * - Simulador de Banco / Pasarela (solo `payments.ingest`, 4 escenarios rápidos)
 * - Incidencias de Facturación (pausa de recordatorios según `RB-02`)
 * - Expedientes Incobrables (`FR-62`, `RB-07`, `FR-42`/`FR-81`)
 */
export default function PaymentsPage() {
  const { hasPermission } = useAuth();
  const canIngest = hasPermission('payments.ingest');
  const [tab, setTab] = useState<PaymentsTab>('events');

  const tabs: Array<{ id: PaymentsTab; label: string }> = [
    { id: 'events', label: 'Movimientos y Conciliación' },
    ...(canIngest ? [{ id: 'simulator' as const, label: 'Simulador de Banco / Pasarela' }] : []),
    { id: 'incidents', label: 'Incidencias' },
    { id: 'bad-debt', label: 'Expedientes Incobrables' },
  ];

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Cobros, Conciliación e Incidencias</h1>
        <p className="text-sm text-slate-600">
          Motor determinista de conciliación bancaria/pasarela, gestión de discrepancias, incidencias y expedientes de deuda incobrable.
        </p>
      </header>

      <nav aria-label="Secciones de cobros" className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={[
              'rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors',
              tab === t.id
                ? 'bg-brand-700 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
            ].join(' ')}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'events' && <PaymentEventsTab />}
      {tab === 'simulator' && canIngest && <PaymentSimulatorTab />}
      {tab === 'incidents' && <IncidentsTab />}
      {tab === 'bad-debt' && <BadDebtTab />}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Pestaña 1: Movimientos y Conciliación
 * ---------------------------------------------------------------------------------------------- */

function PaymentEventsTab() {
  const [data, setData] = useState<PaymentEventsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [page, setPage] = useState(1);
  const [estado, setEstado] = useState('');
  const [origenPago, setOrigenPago] = useState('');
  const [enrutamientoAlerta, setEnrutamientoAlerta] = useState('');
  const [tipoDiscrepancia, setTipoDiscrepancia] = useState('');
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(
        await listPaymentEvents({
          page,
          pageSize: 20,
          ...(estado ? { estado } : {}),
          ...(origenPago ? { origenPago } : {}),
          ...(enrutamientoAlerta ? { enrutamientoAlerta } : {}),
          ...(tipoDiscrepancia ? { tipoDiscrepancia } : {}),
          ...(q.trim() ? { q: q.trim() } : {}),
        }),
      );
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [enrutamientoAlerta, estado, origenPago, page, q, tipoDiscrepancia]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="space-y-4">
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
        <input
          type="search"
          className={INPUT_CLASS}
          placeholder="Buscar por referencia, concepto…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Filtrar por estado"
          className={INPUT_CLASS}
          value={estado}
          onChange={(e) => {
            setEstado(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Todos los estados</option>
          <option value="PENDIENTE">Pendiente</option>
          <option value="PROCESADO">Procesado parcial</option>
          <option value="CON_DISCREPANCIA">Con discrepancia</option>
          <option value="CONCILIADO">Conciliado</option>
        </select>
        <select
          aria-label="Filtrar por origen"
          className={INPUT_CLASS}
          value={origenPago}
          onChange={(e) => {
            setOrigenPago(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Todos los orígenes</option>
          <option value="BANK_TRANSFER">Transferencia bancaria</option>
          <option value="PAYMENT_GATEWAY">Pasarela simulada</option>
        </select>
        <select
          aria-label="Filtrar por enrutamiento"
          className={INPUT_CLASS}
          value={enrutamientoAlerta}
          onChange={(e) => {
            setEnrutamientoAlerta(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Todos los enrutamientos</option>
          <option value="RESPONSABLE_CARTERA">Responsable de cartera</option>
          <option value="BANDEJA_ADMINISTRACION">Bandeja Administración</option>
        </select>
        <select
          aria-label="Filtrar por discrepancia"
          className={INPUT_CLASS}
          value={tipoDiscrepancia}
          onChange={(e) => {
            setTipoDiscrepancia(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Todas las discrepancias</option>
          <option value="PAGO_INFERIOR">Pago parcial</option>
          <option value="PAGO_SUPERIOR">Sobrepago</option>
          <option value="REFERENCIA_AMBIGUA">Referencia ambigua</option>
        </select>
      </div>

      {error !== null && (
        <Alert tone="error" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}

      {loading && data === null ? (
        <TableSkeleton rows={6} />
      ) : data === null || data.items.length === 0 ? (
        <EmptyState
          title="No hay movimientos de cobro con estos filtros"
          description="Pruebe a limpiar los filtros o utilice el Simulador de Banco / Pasarela para inyectar eventos de demostración."
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Movimiento / Concepto</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3 text-right">Importe / Disponible</th>
                  <th className="px-4 py-3">Estado y Discrepancia</th>
                  <th className="px-4 py-3 text-right">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link to={`/cobros/${item.id}`} className="font-mono text-xs font-semibold text-brand-700 hover:underline">
                          {item.referenciaTransaccion}
                        </Link>
                        <PaymentOriginBadge origen={item.origenPago} />
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-700">{item.concepto}</p>
                      {item.referenciaFacturaRecibida && (
                        <p className="mt-0.5 text-xs text-slate-500">
                          Ref. factura: <span className="font-mono">{item.referenciaFacturaRecibida}</span>
                        </p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">{formatBusinessDate(item.fechaCobro)}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      <p className="font-semibold text-slate-900">{formatPaymentMoney(item.importeCents, item.divisa)}</p>
                      <p className="text-xs text-slate-500">
                        Disp.: {formatPaymentMoney(item.importeDisponibleCents, item.divisa)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <PaymentStateBadge estado={item.estado} />
                        {item.discrepancia !== null && (
                          <DiscrepancyBadge tipo={item.discrepancia.tipo} resuelta={item.discrepancia.resuelta} />
                        )}
                        <RoutingBadge enrutamiento={item.enrutamientoAlerta} />
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <Link
                        to={`/cobros/${item.id}`}
                        className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Abrir
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            totalItems={data.pagination.totalItems}
            pageSize={data.pagination.pageSize}
            onPageChange={setPage}
            disabled={loading}
          />
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Pestaña 2: Simulador de Banco / Pasarela (solo payments.ingest)
 * ---------------------------------------------------------------------------------------------- */

function PaymentSimulatorTab() {
  const toast = useToast();
  const [openInvoices, setOpenInvoices] = useState<InvoiceSummary[]>([]);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [origenPago, setOrigenPago] = useState<OrigenPago>('BANK_TRANSFER');
  const [referenciaTransaccion, setReferenciaTransaccion] = useState('');
  const [fechaCobro, setFechaCobro] = useState(todayBusinessDate());
  const [importeDecimal, setImporteDecimal] = useState('100.00');
  const [divisa, setDivisa] = useState('EUR');
  const [concepto, setConcepto] = useState('');
  const [referenciaFactura, setReferenciaFactura] = useState('');
  const [ordenanteNombre, setOrdenanteNombre] = useState('');
  const [ordenanteIdFiscal, setOrdenanteIdFiscal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [result, setResult] = useState<IngestPaymentResponse | null>(null);

  const loadOpenInvoices = useCallback(async () => {
    try {
      const [emitted, overdue] = await Promise.all([
        listInvoices({ estado: 'EMITIDA', page: 1, pageSize: 50 }),
        listInvoices({ estado: 'VENCIDA', page: 1, pageSize: 50 }),
      ]);
      const combined = [...emitted.items, ...overdue.items].filter((i) => i.saldoPendienteCents > 0);
      setOpenInvoices(combined);
      if (combined.length > 0 && selectedInvoiceId === '') {
        setSelectedInvoiceId(combined[0]!.id);
      }
    } catch {
      setOpenInvoices([]);
    }
  }, [selectedInvoiceId]);

  useEffect(() => {
    void loadOpenInvoices();
  }, [loadOpenInvoices]);

  const selectedInvoice = openInvoices.find((i) => i.id === selectedInvoiceId) ?? openInvoices[0] ?? null;

  const applyPreset = (kind: 'exact' | 'partial' | 'overpay' | 'ambiguous') => {
    setLocalError(null);
    setError(null);
    const suffix = crypto.randomUUID().slice(0, 6).toUpperCase();
    const inv = selectedInvoice;
    if (kind === 'ambiguous') {
      setOrigenPago('BANK_TRANSFER');
      setReferenciaTransaccion(`SEPA-AMB-${suffix}`);
      setFechaCobro(todayBusinessDate());
      setImporteDecimal('1234.56');
      setDivisa('EUR');
      setConcepto('Transferencia sin referencia identificable de factura');
      setReferenciaFactura('');
      setOrdenanteNombre('Ordenante Desconocido Demo S.L.');
      setOrdenanteIdFiscal('');
      return;
    }
    if (inv === null) {
      setLocalError('No hay facturas abiertas (EMITIDA/VENCIDA con saldo > 0) para rellenar este escenario.');
      return;
    }
    setDivisa(inv.divisa);
    setFechaCobro(todayBusinessDate());
    setOrdenanteNombre(inv.clienteNombre);
    setOrdenanteIdFiscal('');
    const num = inv.numeroFactura ?? '';

    if (kind === 'exact') {
      setOrigenPago('BANK_TRANSFER');
      setReferenciaTransaccion(`SEPA-EXACT-${suffix}`);
      setImporteDecimal(centsToDecimalString(cents(inv.saldoPendienteCents)));
      setConcepto(`Transferencia liquidación factura ${num}`);
      setReferenciaFactura(num);
    } else if (kind === 'partial') {
      const partialCents = Math.max(100, Math.floor(inv.saldoPendienteCents / 2));
      setOrigenPago('PAYMENT_GATEWAY');
      setReferenciaTransaccion(`GW-PART-${suffix}`);
      setImporteDecimal(centsToDecimalString(cents(partialCents)));
      setConcepto(`Pago parcial pasarela para ${num}`);
      setReferenciaFactura(num);
    } else {
      const overCents = inv.saldoPendienteCents + 5000;
      setOrigenPago('BANK_TRANSFER');
      setReferenciaTransaccion(`SEPA-OVER-${suffix}`);
      setImporteDecimal(centsToDecimalString(cents(overCents)));
      setConcepto(`Transferencia con exceso para ${num}`);
      setReferenciaFactura(num);
    }
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setError(null);
    let importeCents: number;
    try {
      importeCents = parseDecimalToCents(importeDecimal.trim());
      if (importeCents <= 0) throw new RangeError('El importe debe ser mayor que cero.');
    } catch (caught) {
      setLocalError(caught instanceof Error ? caught.message : 'Importe inválido.');
      return;
    }
    if (concepto.trim().length < 3) {
      setLocalError('Indique un concepto de al menos 3 caracteres.');
      return;
    }

    setBusy(true);
    try {
      const response = await simulatePaymentEvent(
        {
          origenPago,
          ...(referenciaTransaccion.trim().length >= 3 ? { referenciaTransaccion: referenciaTransaccion.trim() } : {}),
          fechaCobro,
          importeCents,
          divisa: divisa.trim().toUpperCase(),
          concepto: concepto.trim(),
          referenciaFactura: referenciaFactura.trim().length > 0 ? referenciaFactura.trim() : null,
          ordenanteNombre: ordenanteNombre.trim().length > 0 ? ordenanteNombre.trim() : null,
          ordenanteIdFiscal: ordenanteIdFiscal.trim().length > 0 ? ordenanteIdFiscal.trim() : null,
        },
        crypto.randomUUID(),
      );
      setResult(response);
      toast.show(`Cobro procesado (${response.decision}).`);
      void loadOpenInvoices();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Escenarios rápidos de demostración (Modo Demo)</h2>
          <p className="text-xs text-slate-500">
            Seleccione una factura abierta y pre-rellene cualquiera de los 4 escenarios del motor de conciliación (`FR-63`, `FR-64`, `RB-23`, `RB-24`, `Q-09`).
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Factura abierta objetivo">
            {(props) => (
              <select
                {...props}
                className={INPUT_CLASS}
                value={selectedInvoiceId}
                onChange={(e) => setSelectedInvoiceId(e.target.value)}
                disabled={busy}
              >
                {openInvoices.length === 0 ? (
                  <option value="">No hay facturas abiertas con saldo pendiente</option>
                ) : (
                  openInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.numeroFactura} · {inv.clienteNombre} · Saldo: {formatPaymentMoney(inv.saldoPendienteCents, inv.divisa)}
                    </option>
                  ))
                )}
              </select>
            )}
          </Field>
          <div className="flex flex-wrap items-end gap-2">
            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => applyPreset('exact')}>
              1. Coincidencia exacta
            </Button>
            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => applyPreset('partial')}>
              2. Pago parcial
            </Button>
            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => applyPreset('overpay')}>
              3. Sobrepago
            </Button>
            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => applyPreset('ambiguous')}>
              4. Referencia ambigua
            </Button>
          </div>
        </div>
      </div>

      <form onSubmit={(e) => void onSubmit(e)} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Inyectar evento de cobro simulado</h2>
        {localError !== null && <Alert tone="error">{localError}</Alert>}
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Adaptador / Origen de pago">
            {(props) => (
              <select
                {...props}
                className={INPUT_CLASS}
                value={origenPago}
                onChange={(e) => setOrigenPago(e.target.value as OrigenPago)}
                disabled={busy}
              >
                <option value="BANK_TRANSFER">BankTransferPaymentAdapter (SEPA)</option>
                <option value="PAYMENT_GATEWAY">SimulatedGatewayAdapter (Pasarela)</option>
              </select>
            )}
          </Field>
          <Field label="Fecha de cobro (BusinessDate UTC)">
            {(props) => (
              <input {...props} type="date" className={INPUT_CLASS} value={fechaCobro} onChange={(e) => setFechaCobro(e.target.value)} disabled={busy} />
            )}
          </Field>
          <Field label="Referencia de transacción (opcional)">
            {(props) => (
              <input
                {...props}
                className={INPUT_CLASS}
                value={referenciaTransaccion}
                onChange={(e) => setReferenciaTransaccion(e.target.value)}
                placeholder="Auto: SIM-YYYYMMDD-..."
                disabled={busy}
              />
            )}
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Importe (decimal, máx. 2 decimales)">
            {(props) => (
              <input
                {...props}
                className={INPUT_CLASS}
                value={importeDecimal}
                onChange={(e) => setImporteDecimal(e.target.value)}
                placeholder="1633.50"
                disabled={busy}
              />
            )}
          </Field>
          <Field label="Divisa (ISO 4217)">
            {(props) => (
              <input
                {...props}
                maxLength={3}
                className={INPUT_CLASS}
                value={divisa}
                onChange={(e) => setDivisa(e.target.value.toUpperCase())}
                disabled={busy}
              />
            )}
          </Field>
          <Field label="Referencia de factura (opcional)">
            {(props) => (
              <input
                {...props}
                className={INPUT_CLASS}
                value={referenciaFactura}
                onChange={(e) => setReferenciaFactura(e.target.value)}
                placeholder="FAC-2026-000001"
                disabled={busy}
              />
            )}
          </Field>
        </div>

        <Field label="Concepto del movimiento">
          {(props) => (
            <input
              {...props}
              className={INPUT_CLASS}
              value={concepto}
              onChange={(e) => setConcepto(e.target.value)}
              placeholder="Ej.: Transferencia liquidación FAC-2026-000001"
              disabled={busy}
            />
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre ordenante (opcional)">
            {(props) => (
              <input
                {...props}
                className={INPUT_CLASS}
                value={ordenanteNombre}
                onChange={(e) => setOrdenanteNombre(e.target.value)}
                disabled={busy}
              />
            )}
          </Field>
          <Field label="NIF / ID fiscal ordenante (opcional)">
            {(props) => (
              <input
                {...props}
                className={INPUT_CLASS}
                value={ordenanteIdFiscal}
                onChange={(e) => setOrdenanteIdFiscal(e.target.value)}
                placeholder="B-29000101"
                disabled={busy}
              />
            )}
          </Field>
        </div>

        <div className="flex justify-end">
          <Button type="submit" busy={busy} busyLabel="Procesando…">
            Ejecutar motor de conciliación
          </Button>
        </div>
      </form>

      {result !== null && (
        <Alert
          tone={result.decision === 'EXACT_MATCH' ? 'success' : 'warning'}
          title={`Resultado del motor: ${result.decision} (${result.event.estrategiaAplicada ?? 'Strategy'})`}
          action={
            <Link
              to={`/cobros/${result.event.id}`}
              className="inline-flex shrink-0 items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Ver detalle del cobro
            </Link>
          }
        >
          <p>
            Movimiento <span className="font-mono">{result.event.referenciaTransaccion}</span> · Estado: <strong>{result.event.estado}</strong>
            {result.event.enrutamientoAlerta !== 'NINGUNO' ? ` · Enrutamiento Q-09: ${result.event.enrutamientoAlerta}` : ''}
            {result.incidenciaCreadaId !== null ? ' · Se abrió una incidencia automática de seguimiento.' : ''}
          </p>
        </Alert>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Pestaña 3: Incidencias de Facturación
 * ---------------------------------------------------------------------------------------------- */

function IncidentsTab() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canManage = hasPermission('incidents.manage');
  const [data, setData] = useState<IncidentsListResponse | null>(null);
  const [clients, setClients] = useState<Array<{ id: string; nombre: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [page, setPage] = useState(1);
  const [estado, setEstado] = useState('');
  const [prioridad, setPrioridad] = useState('');
  const [origen, setOrigen] = useState('');
  const [recordatoriosPausados, setRecordatoriosPausados] = useState('');
  const [q, setQ] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [manageTarget, setManageTarget] = useState<IncidentDto | null>(null);
  const [expandedCommentsId, setExpandedCommentsId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(
        await listIncidents({
          page,
          pageSize: 20,
          ...(estado ? { estado } : {}),
          ...(prioridad ? { prioridad } : {}),
          ...(origen ? { origen } : {}),
          ...(recordatoriosPausados ? { recordatoriosPausados } : {}),
          ...(q.trim() ? { q: q.trim() } : {}),
        }),
      );
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [estado, origen, page, prioridad, q, recordatoriosPausados]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!canManage) return;
    listClients({ page: 1, pageSize: 100 })
      .then((res) => setClients(res.items.map((c) => ({ id: c.id, nombre: c.nombre }))))
      .catch(() => setClients([]));
  }, [canManage]);

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="search"
            className={INPUT_CLASS}
            placeholder="Buscar incidencia…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
          <select aria-label="Estado" className={INPUT_CLASS} value={estado} onChange={(e) => { setEstado(e.target.value); setPage(1); }}>
            <option value="">Todos los estados</option>
            <option value="ABIERTA">Abierta</option>
            <option value="EN_REVISION">En revisión</option>
            <option value="RESUELTA">Resuelta</option>
            <option value="CERRADA">Cerrada</option>
          </select>
          <select aria-label="Prioridad" className={INPUT_CLASS} value={prioridad} onChange={(e) => { setPrioridad(e.target.value); setPage(1); }}>
            <option value="">Todas las prioridades</option>
            <option value="ALTA">Alta</option>
            <option value="MEDIA">Media</option>
            <option value="BAJA">Baja</option>
          </select>
          <select aria-label="Origen" className={INPUT_CLASS} value={origen} onChange={(e) => { setOrigen(e.target.value); setPage(1); }}>
            <option value="">Todos los orígenes</option>
            <option value="MANUAL">Manual</option>
            <option value="DISCREPANCIA_COBRO">Discrepancia cobro</option>
            <option value="REBOTE_EMAIL">Rebote email</option>
            <option value="BATCH_ERROR">Error batch</option>
          </select>
          <select
            aria-label="Pausa recordatorios"
            className={INPUT_CLASS}
            value={recordatoriosPausados}
            onChange={(e) => {
              setRecordatoriosPausados(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Recordatorios (todos)</option>
            <option value="true">Con pausa activa</option>
            <option value="false">Sin pausa</option>
          </select>
        </div>
        {canManage && clients.length > 0 && (
          <Button className="shrink-0" onClick={() => setCreateOpen(true)}>
            Nueva incidencia
          </Button>
        )}
      </div>

      {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}

      {loading && data === null ? (
        <TableSkeleton rows={5} />
      ) : data === null || data.items.length === 0 ? (
        <EmptyState title="No hay incidencias registradas" description="No existen incidencias que coincidan con los filtros seleccionados." />
      ) : (
        <>
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-sm">
            {data.items.map((inc) => (
              <div key={inc.id} className="space-y-3 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{inc.titulo}</span>
                      <IncidentStateBadge estado={inc.estado} />
                      <IncidentPriorityBadge prioridad={inc.prioridad} />
                      <IncidentOriginBadge origen={inc.origen} />
                      {inc.recordatoriosPausados && (
                        <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                          Recordatorios pausados
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-700">
                      Cliente: <Link to={`/clientes/${inc.clienteId}`} className="font-medium text-brand-700 hover:underline">{inc.clienteNombre}</Link>
                      {inc.facturaId && (
                        <>
                          {' · '}Factura:{' '}
                          <Link to={`/facturacion/${inc.facturaId}`} className="font-mono font-medium text-brand-700 hover:underline">
                            {inc.facturaNumero ?? inc.facturaId}
                          </Link>
                        </>
                      )}
                    </p>
                    <p className="text-xs text-slate-600">{inc.motivo}</p>
                    <p className="text-xs text-slate-500">
                      Apertura: {formatBusinessDate(inc.fechaApertura)}
                      {inc.fechaRevision ? ` · Revisión: ${formatBusinessDate(inc.fechaRevision)}` : ''}
                      {inc.resolucion ? ` · Resolución: ${inc.resolucion}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      className="px-3 py-1.5 text-xs"
                      onClick={() => setExpandedCommentsId((curr) => (curr === inc.id ? null : inc.id))}
                    >
                      {expandedCommentsId === inc.id ? 'Ocultar comentarios' : 'Comentarios'}
                    </Button>
                    {canManage && (
                      <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setManageTarget(inc)}>
                        Gestionar
                      </Button>
                    )}
                  </div>
                </div>
                {expandedCommentsId === inc.id && (
                  <CommentsPanel
                    entidadTipo="INCIDENCIA"
                    entidadId={inc.id}
                    title={`Comentarios internos — ${inc.titulo}`}
                  />
                )}
              </div>
            ))}
          </div>
          <Pagination
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            totalItems={data.pagination.totalItems}
            pageSize={data.pagination.pageSize}
            onPageChange={setPage}
            disabled={loading}
          />
        </>
      )}

      {createOpen && (
        <CreateIncidentModal
          clients={clients}
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            setCreateOpen(false);
            toast.show('Incidencia creada.');
            void load();
          }}
        />
      )}
      {manageTarget !== null && (
        <IncidentManageModal
          incident={manageTarget}
          onClose={() => setManageTarget(null)}
          onUpdated={() => {
            setManageTarget(null);
            toast.show('Incidencia actualizada.');
            void load();
          }}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Pestaña 4: Expedientes de Deuda Incobrable
 * ---------------------------------------------------------------------------------------------- */

function BadDebtTab() {
  const { hasPermission, user } = useAuth();
  const toast = useToast();
  const canApprove = hasPermission('bad_debt.approve');
  const [data, setData] = useState<BadDebtCasesListResponse | null>(null);
  const [config, setConfig] = useState<BillingConfigPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [page, setPage] = useState(1);
  const [estado, setEstado] = useState('');
  const [q, setQ] = useState('');
  const [approveTarget, setApproveTarget] = useState<BadDebtCaseDto | null>(null);
  const [rejectTarget, setRejectTarget] = useState<BadDebtCaseDto | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(
        await listBadDebtCases({
          page,
          pageSize: 20,
          ...(estado ? { estado } : {}),
          ...(q.trim() ? { q: q.trim() } : {}),
        }),
      );
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [estado, page, q]);

  useEffect(() => {
    void load();
    getBillingConfig()
      .then(setConfig)
      .catch(() => setConfig(null));
  }, [load]);

  return (
    <section className="space-y-4">
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <input
          type="search"
          className={INPUT_CLASS}
          placeholder="Buscar por factura, cliente o justificación…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <select aria-label="Estado del expediente" className={INPUT_CLASS} value={estado} onChange={(e) => { setEstado(e.target.value); setPage(1); }}>
          <option value="">Todos los estados</option>
          <option value="PENDIENTE">Pendiente de aprobación</option>
          <option value="APROBADO">Aprobado (Incobrable)</option>
          <option value="RECHAZADO">Rechazado</option>
        </select>
      </div>

      {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}

      {loading && data === null ? (
        <TableSkeleton rows={5} />
      ) : data === null || data.items.length === 0 ? (
        <EmptyState
          title="No hay expedientes de deuda incobrable"
          description="Para abrir uno, entre en la ficha de una factura EMITIDA o VENCIDA con saldo pendiente y pulse «Solicitar declaración de incobrable»."
        />
      ) : (
        <>
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-sm">
            {data.items.map((exp) => {
              const rb07 = isBadDebtSelfApprovalBlocked(exp, user?.id, config);
              return (
                <div key={exp.id} className="space-y-2 p-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link to={`/facturacion/${exp.facturaId}`} className="font-mono font-semibold text-brand-700 hover:underline">
                          {exp.facturaNumero ?? exp.facturaId}
                        </Link>
                        <BadDebtStateBadge estado={exp.estado} />
                        <span className="text-xs text-slate-600">{exp.clienteNombre}</span>
                      </div>
                      <p className="text-xs text-slate-700">{exp.justificacion}</p>
                      <p className="text-xs text-slate-500">
                        Solicitado el {formatBusinessDate(exp.fechaSolicitud)} por {exp.solicitadoPor.nombre}
                        {exp.resueltoPor ? ` · Resuelto por ${exp.resueltoPor.nombre}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-left sm:text-right">
                      <p className="font-semibold tabular-nums text-rose-700">
                        {formatPaymentMoney(exp.importeIncobrableCents, exp.divisa)}
                      </p>
                      {exp.divisa !== exp.monedaBaseSnapshot && (
                        <p className="text-xs text-slate-500">
                          ≈ {formatPaymentMoney(exp.importeMonedaBaseCents, exp.monedaBaseSnapshot)}
                        </p>
                      )}
                    </div>
                  </div>
                  {exp.estado === 'PENDIENTE' && canApprove && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        variant="danger"
                        className="px-3 py-1.5 text-xs"
                        disabled={rb07}
                        title={rb07 ? 'RB-07: supera el umbral de autoaprobación' : undefined}
                        onClick={() => setApproveTarget(exp)}
                      >
                        Aprobar y declarar incobrable
                      </Button>
                      <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setRejectTarget(exp)}>
                        Rechazar
                      </Button>
                      {rb07 && (
                        <span className="text-xs font-medium text-amber-700">
                          RB-07: usted solicitó este expediente y supera el umbral; debe aprobarlo otro Administrador.
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <Pagination
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            totalItems={data.pagination.totalItems}
            pageSize={data.pagination.pageSize}
            onPageChange={setPage}
            disabled={loading}
          />
        </>
      )}

      {approveTarget !== null && (
        <ApproveBadDebtModal
          item={approveTarget}
          rb07Blocked={isBadDebtSelfApprovalBlocked(approveTarget, user?.id, config)}
          onClose={() => setApproveTarget(null)}
          onDone={() => {
            setApproveTarget(null);
            toast.show('Expediente aprobado y factura declarada INCOBRABLE.');
            void load();
          }}
        />
      )}
      {rejectTarget !== null && (
        <RejectBadDebtModal
          item={rejectTarget}
          onClose={() => setRejectTarget(null)}
          onDone={() => {
            setRejectTarget(null);
            toast.show('Expediente rechazado.');
            void load();
          }}
        />
      )}
    </section>
  );
}
