import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { cents, centsToDecimalString, parseDecimalToCents } from '../../../shared/money';
import type { InvoiceSummary } from '../../../shared/schemas/invoices';
import type { PaymentEventDetailDto, ReconciliationDto } from '../../../shared/schemas/payments';
import { listInvoices } from '../../api/billing';
import { toClientError, type ApiClientError } from '../../api/client';
import { getPaymentEvent, reconcilePaymentManually } from '../../api/payments';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, formatUtcInstant, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { formatBusinessDate } from '../clients/clientUi';
import {
  DiscrepancyBadge,
  formatPaymentMoney,
  PaymentOriginBadge,
  PaymentStateBadge,
  ReconciliationStateBadge,
  RevertReconciliationModal,
  RoutingBadge,
} from './paymentsUi';

interface AllocationRow {
  key: string;
  facturaId: string;
  importeDecimal: string;
}

/**
 * Detalle completo de `EventoCobro` (`/cobros/:id`):
 * - Resumen económico y trazabilidad de estrategia (`NFR-31`)
 * - Discrepancia activa y tabla de candidatos detectados
 * - Formulario de conciliación manual multi-factura (`FR-11`, `NFR-49`)
 * - Historial inmutable de conciliaciones y reversión auditada (`NFR-39`)
 */
export default function PaymentEventDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canReconcile = hasPermission('payments.reconcile');
  const canRevert = hasPermission('payments.revert');

  const [event, setEvent] = useState<PaymentEventDetailDto | null>(null);
  const [openInvoices, setOpenInvoices] = useState<InvoiceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);

  // Formulario de conciliación manual (conservado si hay error — NFR-49)
  const [rows, setRows] = useState<AllocationRow[]>([]);
  const [motivo, setMotivo] = useState('');
  const [resolverDiscrepancia, setResolverDiscrepancia] = useState(true);
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [reconcileError, setReconcileError] = useState<ApiClientError | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [revertTarget, setRevertTarget] = useState<ReconciliationDto | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const loaded = await getPaymentEvent(id);
      setEvent(loaded);
      const [emitted, overdue] = await Promise.all([
        listInvoices({ estado: 'EMITIDA', divisa: loaded.divisa, page: 1, pageSize: 100 }),
        listInvoices({ estado: 'VENCIDA', divisa: loaded.divisa, page: 1, pageSize: 100 }),
      ]);
      const available = [...emitted.items, ...overdue.items].filter((i) => i.saldoPendienteCents > 0);
      setOpenInvoices(available);
      setRows((prev) => {
        if (prev.length > 0) return prev;
        const first = loaded.candidatos[0]?.facturaId ?? available[0]?.id ?? '';
        const firstInv = available.find((i) => i.id === first);
        const suggestedCents = firstInv
          ? Math.min(loaded.importeDisponibleCents, firstInv.saldoPendienteCents)
          : loaded.importeDisponibleCents;
        return first
          ? [{ key: crypto.randomUUID(), facturaId: first, importeDecimal: centsToDecimalString(cents(Math.max(0, suggestedCents))) }]
          : [];
      });
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error !== null) {
    return (
      <div className="space-y-4">
        <Link to="/cobros" className="text-sm text-brand-700 hover:underline">
          ← Volver a cobros
        </Link>
        <Alert
          tone="error"
          title={error.status === 403 ? 'Acceso restringido (Q-09)' : 'No se pudo cargar el movimiento'}
          requestId={error.requestId}
          action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}
        >
          {error.message}
        </Alert>
      </div>
    );
  }

  if (loading && event === null) return <TableSkeleton rows={7} />;
  if (event === null) return null;

  const addRow = () => {
    const usedIds = new Set(rows.map((r) => r.facturaId));
    const nextInv = openInvoices.find((i) => !usedIds.has(i.id));
    setRows((prev) => [
      ...prev,
      {
        key: crypto.randomUUID(),
        facturaId: nextInv?.id ?? '',
        importeDecimal: nextInv ? centsToDecimalString(cents(Math.min(event.importeDisponibleCents, nextInv.saldoPendienteCents))) : '0.00',
      },
    ]);
  };

  const onSubmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setReconcileError(null);

    if (rows.length === 0) {
      setLocalError('Seleccione al menos una factura abierta para conciliar.');
      return;
    }
    if (motivo.trim().length < 5) {
      setLocalError('El motivo de la conciliación manual debe tener al menos 5 caracteres.');
      return;
    }

    const imputaciones: Array<{ facturaId: string; importeImputadoCents: number }> = [];
    let totalCents = 0;
    for (const row of rows) {
      if (!row.facturaId) {
        setLocalError('Todas las filas deben tener una factura seleccionada.');
        return;
      }
      let amountCents: number;
      try {
        amountCents = parseDecimalToCents(row.importeDecimal.trim());
        if (amountCents <= 0) throw new RangeError('Cada importe imputado debe ser mayor que cero.');
      } catch (caught) {
        setLocalError(caught instanceof Error ? caught.message : 'Importe inválido.');
        return;
      }
      totalCents += amountCents;
      imputaciones.push({ facturaId: row.facturaId, importeImputadoCents: amountCents });
    }

    if (totalCents > event.importeDisponibleCents) {
      setLocalError(
        `La suma imputada (${formatPaymentMoney(totalCents, event.divisa)}) supera el saldo disponible del cobro (${formatPaymentMoney(event.importeDisponibleCents, event.divisa)}).`,
      );
      return;
    }

    setReconcileBusy(true);
    try {
      const updated = await reconcilePaymentManually(
        event.id,
        {
          version: event.version,
          imputaciones,
          motivo: motivo.trim(),
          resolverDiscrepancia,
          notasResolucion: motivo.trim(),
        },
        crypto.randomUUID(),
      );
      setEvent(updated);
      setRows([]);
      setMotivo('');
      toast.show('Conciliación manual aplicada correctamente.');
      void load();
    } catch (caught) {
      setReconcileError(toClientError(caught));
    } finally {
      setReconcileBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Link to="/cobros" className="text-sm text-brand-700 hover:underline">
        ← Volver a cobros
      </Link>

      <header className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <PaymentOriginBadge origen={event.origenPago} />
            <PaymentStateBadge estado={event.estado} />
            {event.discrepancia !== null && (
              <DiscrepancyBadge tipo={event.discrepancia.tipo} resuelta={event.discrepancia.resuelta} />
            )}
            <RoutingBadge enrutamiento={event.enrutamientoAlerta} />
          </div>
          <h1 className="break-all font-mono text-xl font-semibold text-slate-900">{event.referenciaTransaccion}</h1>
          <p className="text-sm text-slate-700">{event.concepto}</p>
          <p className="text-xs text-slate-500">
            Fecha cobro: {formatBusinessDate(event.fechaCobro)}
            {event.estrategiaAplicada ? ` · Estrategia: ${event.estrategiaAplicada}` : ''}
            {event.ordenanteNombre ? ` · Ordenante: ${event.ordenanteNombre}` : ''}
            {event.responsableAlerta ? ` · Responsable Q-09: ${event.responsableAlerta.nombre}` : ''}
          </p>
        </div>
        <dl className="grid shrink-0 grid-cols-3 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-right text-sm">
          <div>
            <dt className="text-xs text-slate-500">Recibido</dt>
            <dd className="font-semibold tabular-nums text-slate-900">{formatPaymentMoney(event.importeCents, event.divisa)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Imputado</dt>
            <dd className="font-semibold tabular-nums text-emerald-700">{formatPaymentMoney(event.importeImputadoCents, event.divisa)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Disponible</dt>
            <dd className="font-semibold tabular-nums text-brand-700">{formatPaymentMoney(event.importeDisponibleCents, event.divisa)}</dd>
          </div>
        </dl>
      </header>

      {event.discrepancia !== null && (
        <Alert
          tone={event.discrepancia.resuelta ? 'info' : 'warning'}
          title={`Discrepancia ${event.discrepancia.tipo}${event.discrepancia.resuelta ? ' (Resuelta)' : ' (Pendiente)'}`}
        >
          <p>{event.discrepancia.descripcion}</p>
          <p className="mt-1 text-xs">
            Diferencia registrada: <strong>{formatPaymentMoney(event.discrepancia.importeDiferenciaCents, event.discrepancia.divisa)}</strong>
            {event.discrepancia.resolucionNotas ? ` · Notas resolución: ${event.discrepancia.resolucionNotas}` : ''}
          </p>
        </Alert>
      )}

      {event.candidatos.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Candidatos evaluados por el motor</h2>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Factura</th>
                  <th className="px-3 py-2">Cliente</th>
                  <th className="px-3 py-2">Vencimiento</th>
                  <th className="px-3 py-2 text-right">Saldo en evaluación</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {event.candidatos.map((c) => (
                  <tr key={c.facturaId}>
                    <td className="px-3 py-2 font-mono text-xs">
                      <Link to={`/facturacion/${c.facturaId}`} className="font-semibold text-brand-700 hover:underline">
                        {c.numeroFactura}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{c.clienteNombre}</td>
                    <td className="px-3 py-2 text-slate-600">{formatBusinessDate(c.fechaVencimiento)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900">
                      {formatPaymentMoney(c.saldoPendienteCents, c.divisa)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {event.importeDisponibleCents > 0 && canReconcile && (
        <form onSubmit={(e) => void onSubmitManual(e)} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Conciliación manual</h2>
              <p className="text-xs text-slate-500">
                Impute hasta {formatPaymentMoney(event.importeDisponibleCents, event.divisa)} en facturas abiertas en {event.divisa}.
              </p>
            </div>
            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={addRow} disabled={reconcileBusy || openInvoices.length === 0}>
              + Añadir factura
            </Button>
          </div>

          {localError !== null && <Alert tone="error">{localError}</Alert>}
          {reconcileError !== null && (
            <Alert
              tone={reconcileError.code === 'CONFLICT' ? 'warning' : 'error'}
              requestId={reconcileError.requestId}
              action={
                reconcileError.code === 'CONFLICT' ? (
                  <Button variant="secondary" onClick={() => void load()}>Recargar</Button>
                ) : undefined
              }
            >
              {reconcileError.message}
            </Alert>
          )}

          {openInvoices.length === 0 ? (
            <p className="text-sm text-slate-500">No hay facturas abiertas en {event.divisa} disponibles en su alcance.</p>
          ) : (
            <div className="space-y-3">
              {rows.map((row, idx) => (
                <div key={row.key} className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-12">
                  <div className="sm:col-span-7">
                    <label className="mb-1 block text-xs font-medium text-slate-600">Factura #{idx + 1}</label>
                    <select
                      className={INPUT_CLASS}
                      value={row.facturaId}
                      onChange={(e) =>
                        setRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, facturaId: e.target.value } : r)))
                      }
                      disabled={reconcileBusy}
                    >
                      <option value="">Seleccione factura…</option>
                      {openInvoices.map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.numeroFactura} · {inv.clienteNombre} · Pend.: {formatPaymentMoney(inv.saldoPendienteCents, inv.divisa)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-medium text-slate-600">Importe ({event.divisa})</label>
                    <input
                      className={INPUT_CLASS}
                      value={row.importeDecimal}
                      onChange={(e) =>
                        setRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, importeDecimal: e.target.value } : r)))
                      }
                      disabled={reconcileBusy}
                    />
                  </div>
                  <div className="flex items-end sm:col-span-2">
                    <Button
                      variant="ghost"
                      className="w-full text-xs text-red-700"
                      onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                      disabled={reconcileBusy}
                    >
                      Quitar
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <Field label="Motivo de la conciliación manual (mínimo 5 caracteres)">
            {(props) => (
              <textarea
                {...props}
                rows={2}
                className={INPUT_CLASS}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Ej.: Verificado extracto bancario con el cliente y aplicado a FAC-2026-000001."
                disabled={reconcileBusy}
              />
            )}
          </Field>

          {event.discrepancia !== null && !event.discrepancia.resuelta && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={resolverDiscrepancia}
                onChange={(e) => setResolverDiscrepancia(e.target.checked)}
                disabled={reconcileBusy}
                className="h-4 w-4 rounded border-slate-300 text-brand-700"
              />
              Marcar la discrepancia asociada como resuelta
            </label>
          )}

          <div className="flex justify-end">
            <Button type="submit" busy={reconcileBusy} busyLabel="Conciliando…" disabled={rows.length === 0}>
              Aplicar conciliación manual
            </Button>
          </div>
        </form>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
          Historial de conciliaciones (inmutable, NFR-39)
        </h2>
        {event.conciliaciones.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-center text-sm text-slate-500">
            Este movimiento aún no tiene conciliaciones aplicadas.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {event.conciliaciones.map((rec) => (
              <li key={rec.id} className="space-y-1.5 py-3 text-sm">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/facturacion/${rec.facturaId}`} className="font-mono font-semibold text-brand-700 hover:underline">
                        {rec.facturaNumero ?? rec.facturaId}
                      </Link>
                      <ReconciliationStateBadge estado={rec.estado} />
                      <span className="text-xs text-slate-600">{rec.clienteNombre}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-700">
                      Origen: {rec.tipoConciliacion === 'AUTOMATICA' ? 'Automática' : 'Manual'} · {rec.reglaOrigen}
                    </p>
                    <p className="text-xs text-slate-500">
                      Fecha: {formatBusinessDate(rec.fechaConciliacion)}
                      {rec.conciliadoPor ? ` · Por: ${rec.conciliadoPor.nombre}` : ''}
                    </p>
                    {rec.estado !== 'ACTIVA' && rec.motivoReversion !== null && (
                      <p className="mt-0.5 text-xs text-red-700">
                        {rec.estado === 'REVERTIDA' ? 'Revertida' : 'Desvinculada'} por {rec.revertidoPor?.nombre ?? 'Admin'}
                        {rec.revertidoEn ? ` (${formatUtcInstant(rec.revertidoEn).local})` : ''}: {rec.motivoReversion}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="font-semibold tabular-nums text-slate-900">
                      {formatPaymentMoney(rec.importeImputadoCents, rec.divisa)}
                    </span>
                    {rec.estado === 'ACTIVA' && canRevert && (
                      <Button variant="secondary" className="px-2.5 py-1 text-xs text-red-700" onClick={() => setRevertTarget(rec)}>
                        Revertir / Desvincular
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {revertTarget !== null && (
        <RevertReconciliationModal
          reconciliation={revertTarget}
          onClose={() => setRevertTarget(null)}
          onDone={() => {
            setRevertTarget(null);
            toast.show('Conciliación revertida correctamente.');
            void load();
          }}
        />
      )}
    </div>
  );
}
