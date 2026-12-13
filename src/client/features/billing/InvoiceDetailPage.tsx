import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { rateMicros, rateMicrosToDecimalString } from '../../../shared/money';
import type { BillingConfigPublic } from '../../../shared/schemas/billing-catalog';
import type { CreditNoteDetail, InvoiceCreditNotesResponse } from '../../../shared/schemas/credit-notes';
import type { InvoiceDetail } from '../../../shared/schemas/invoices';
import { toClientError, type ApiClientError } from '../../api/client';
import { deleteInvoice, getBillingConfig, getInvoice, transitionInvoice } from '../../api/billing';
import { listInvoiceCreditNotes } from '../../api/credit-notes';
import { documentDownloadUrl, invoiceLegalPdfUrl, invoicePreviewPdfUrl } from '../../api/documents';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, formatUtcInstant, TableSkeleton } from '../../components/ui';
import { ClientStateBadge, DelegatedBadge, formatBusinessDate } from '../clients/clientUi';
import { InvoiceCommunicationsCard } from '../communications/communicationsUi';
import AttachmentsCard from '../documents/AttachmentsCard';
import CommentsPanel from '../operations/CommentsPanel';
import { InvoicePaymentsCard } from '../payments/paymentsUi';
import {
  BillingSubNav,
  Card,
  CreditNoteStateBadge,
  DeliveryStateBadge,
  formatPercent,
  InvoiceStateBadge,
  LinesTable,
  money,
  Row,
  TIPO_FACTURA_LABELS,
  TotalsSummary,
} from './billingUi';
import { ApproveCreditNoteModal, RejectCreditNoteModal, RequestCreditNoteModal } from './CreditNoteModals';
import { ConfirmModal, EmissionModal, ReasonModal } from './InvoiceModals';

type ActiveModal =
  | { kind: 'emit' }
  | { kind: 'request' }
  | { kind: 'approve' }
  | { kind: 'reject' }
  | { kind: 'return' }
  | { kind: 'cancel' }
  | { kind: 'delete' }
  | { kind: 'requestCreditNote' }
  | { kind: 'approveCreditNote'; creditNote: CreditNoteDetail }
  | { kind: 'rejectCreditNote'; creditNote: CreditNoteDetail }
  | null;

function creditNoteSelfApprovalBlocked(cn: CreditNoteDetail, userId: string | undefined, config: BillingConfigPublic | null): boolean {
  if (!userId || !config || cn.solicitadoPor.id !== userId) return false;
  const amountBase = cn.importeMonedaBaseCents ?? cn.importeRectificacionCents;
  return amountBase > config.umbralAutoaprobacionCents;
}

/** RB-07 en la UI: el solicitante no puede aprobar si supera el umbral o hay descuento extraordinario. */
function selfApprovalBlocked(invoice: InvoiceDetail, userId: string | undefined, config: BillingConfigPublic | null): boolean {
  if (config === null || userId === undefined || invoice.aprobacion.solicitadaPor?.id !== userId) return false;
  const importe = invoice.importeTotalMonedaBaseCents ?? invoice.importeTotalCents;
  const maxDto = invoice.lineas.reduce((acc, l) => Math.max(acc, l.descuentoBps), 0);
  const totalDto = BigInt(invoice.totalDescuentoCents) * 10_000n > BigInt(invoice.subtotalBrutoCents) * BigInt(config.umbralAprobacionDescuentoBps);
  return importe > config.umbralAutoaprobacionCents || maxDto > config.umbralAprobacionDescuentoBps || totalDto;
}

/** Ficha de factura (FR-50, FR-58, RB-12, RB-15): estado contable y de entrega, snapshot congelado y acciones del ciclo de vida. */
export default function InvoiceDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { hasPermission, user } = useAuth();
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  const [creditNotesData, setCreditNotesData] = useState<InvoiceCreditNotesResponse | null>(null);
  const [config, setConfig] = useState<BillingConfigPublic | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ApiClientError | null>(null);
  const canReadCreditNotes = hasPermission('credit_notes.read');

  const loadCreditNotes = useCallback(async () => {
    if (!canReadCreditNotes) return;
    try {
      setCreditNotesData(await listInvoiceCreditNotes(id));
    } catch {
      setCreditNotesData(null);
    }
  }, [canReadCreditNotes, id]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const loaded = await getInvoice(id);
      setInvoice(loaded);
      if (loaded.consumioSerie && canReadCreditNotes) {
        void loadCreditNotes();
      } else {
        setCreditNotesData(null);
      }
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, [canReadCreditNotes, id, loadCreditNotes]);

  useEffect(() => {
    void load();
    getBillingConfig()
      .then(setConfig)
      .catch(() => setConfig(null));
  }, [load]);

  if (error !== null) {
    return (
      <div className="space-y-4">
        <Link to="/facturacion" className="text-sm text-brand-700 hover:underline">
          ← Volver a facturas
        </Link>
        <Alert tone="error" title={error.status === 403 ? 'Acceso denegado' : 'No se pudo cargar la factura'} requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      </div>
    );
  }
  if (invoice === null) return <TableSkeleton rows={8} />;

  const ops = invoice.operacionesPermitidas;
  const canUpdate = hasPermission('invoices.update');
  const canEmit = hasPermission('invoices.emit');
  const canApprove = hasPermission('invoices.approve');
  const canReadDocs = hasPermission('documents.read');
  const canRequestCreditNote = hasPermission('credit_notes.request');
  const canApproveCreditNote = hasPermission('credit_notes.approve');
  const isPreEmission = invoice.estado === 'BORRADOR' || invoice.estado === 'PENDIENTE_APROBACION' || invoice.estado === 'LISTA_PARA_EMITIR';
  const canRectifyNow =
    canRequestCreditNote &&
    (invoice.estado === 'EMITIDA' || invoice.estado === 'VENCIDA' || invoice.estado === 'PAGADA') &&
    invoice.importeRectificableRestanteCents > 0;
  const pdfInlineHref =
    invoice.pdfDocumentId !== null ? documentDownloadUrl(invoice.pdfDocumentId, 'inline') : invoiceLegalPdfUrl(invoice.id, 'inline');
  const pdfDownloadHref =
    invoice.pdfDocumentId !== null ? documentDownloadUrl(invoice.pdfDocumentId, 'attachment') : invoiceLegalPdfUrl(invoice.id, 'attachment');
  const rb07 = selfApprovalBlocked(invoice, user?.id, config);
  const done = (updated: InvoiceDetail, message: string) => {
    setInvoice(updated);
    setModal(null);
    toast.show(message);
  };

  const quickAction = async (key: string, run: () => Promise<InvoiceDetail>, message: string) => {
    setBusy(key);
    setActionError(null);
    try {
      done(await run(), message);
    } catch (caught) {
      setActionError(toClientError(caught));
    } finally {
      setBusy(null);
    }
  };

  const snapshot = invoice.datosFiscalesEmision;
  const multidivisa = invoice.monedaBase !== null && invoice.divisa !== invoice.monedaBase;

  return (
    <div className="space-y-6">
      <BillingSubNav active="invoices" />
      <Link to="/facturacion" className="text-sm text-brand-700 hover:underline">
        ← Volver a facturas
      </Link>

      <header className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Factura {TIPO_FACTURA_LABELS[invoice.tipo].toLowerCase()}</p>
          <h1 className="break-words font-mono text-2xl font-semibold tracking-tight text-slate-900">
            {invoice.numeroFactura ?? <span className="font-sans text-slate-500">Sin número de serie — borrador</span>}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <InvoiceStateBadge estado={invoice.estado} />
            <DeliveryStateBadge estado={invoice.estadoEntrega} />
            <DelegatedBadge accesoVia={invoice.accesoVia} long />
            {invoice.consumioSerie && invoice.pdfDocumentId !== null && (
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                PDF inmutable en R2
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600">
            Cliente:{' '}
            <Link to={`/clientes/${invoice.clienteId}`} className="font-medium text-brand-700 hover:underline">
              {invoice.clienteNombre}
            </Link>{' '}
            <ClientStateBadge estado={invoice.cliente.estado} />
          </p>
          {invoice.presupuestoOrigen !== null && (
            <p className="text-sm text-slate-600">
              Generada desde el presupuesto{' '}
              <Link to={`/facturacion/presupuestos/${invoice.presupuestoOrigen.id}`} className="font-mono font-medium text-brand-700 hover:underline">
                {invoice.presupuestoOrigen.numero}
              </Link>
            </p>
          )}
        </div>
        <div className="text-left lg:text-right">
          <p className="text-xs text-slate-500">Total</p>
          <p className="text-3xl font-semibold tabular-nums text-slate-900">{money(invoice.importeTotalCents, invoice.divisa)}</p>
          {multidivisa && invoice.importeTotalMonedaBaseCents !== null && (
            <p className="text-sm text-slate-500">
              ≈ {money(invoice.importeTotalMonedaBaseCents, invoice.monedaBase ?? 'EUR')} {invoice.consumioSerie ? '(conversión congelada)' : '(estimación)'}
            </p>
          )}
          {invoice.consumioSerie && <p className="text-sm text-slate-600">Saldo pendiente: {money(invoice.saldoPendienteCents, invoice.divisa)}</p>}
        </div>
      </header>

      {invoice.consumioSerie && (
        <Alert tone="info" title="Documento emitido e inmutable">
          Cualquier corrección legal requiere una factura rectificativa (RB-15). Los datos fiscales, la categoría, la divisa y la tasa de cambio quedaron congelados al emitir.
        </Alert>
      )}
      {invoice.estado === 'ANULADA' && (
        <Alert tone="warning" title="Factura anulada antes de su emisión">
          {invoice.motivoEstado ?? 'Sin motivo registrado.'} No consumió número de serie.
        </Alert>
      )}
      {invoice.requiereAprobacion && !invoice.esInmutable && (
        <Alert tone="warning" title={invoice.estado === 'LISTA_PARA_EMITIR' ? 'Aprobación concedida' : 'Requiere aprobación previa a la emisión (FR-49)'}>
          <ul className="list-disc space-y-1 pl-5">
            {invoice.motivosAprobacion.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </Alert>
      )}
      {invoice.estado === 'BORRADOR' && invoice.motivoEstado !== null && <Alert tone="info">{invoice.motivoEstado}</Alert>}
      {actionError !== null && (
        <Alert
          tone={actionError.code === 'CONFLICT' ? 'warning' : 'error'}
          requestId={actionError.requestId}
          action={
            actionError.code === 'CONFLICT' ? (
              <Button variant="secondary" onClick={() => void load()}>
                Recargar ficha
              </Button>
            ) : undefined
          }
        >
          {actionError.message}
        </Alert>
      )}

      <section aria-label="Acciones" className="flex flex-wrap gap-2">
        {isPreEmission && (
          <a
            href={invoicePreviewPdfUrl(invoice.id)}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Vista previa PDF (borrador)
          </a>
        )}
        {invoice.consumioSerie && canReadDocs && (
          <>
            <a
              href={pdfInlineHref}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            >
              Ver PDF
            </a>
            <a
              href={pdfDownloadHref}
              className="inline-flex items-center rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800"
            >
              Descargar PDF
            </a>
          </>
        )}
        {ops.includes('editar') && canUpdate && (
          <Link to={`/facturacion/${invoice.id}/editar`} className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
            Editar
          </Link>
        )}
        {ops.includes('emitir') && canEmit && <Button onClick={() => setModal({ kind: 'emit' })}>Emitir factura</Button>}
        {ops.includes('solicitar_aprobacion') && canUpdate && (
          <Button variant={invoice.requiereAprobacion ? 'primary' : 'secondary'} onClick={() => setModal({ kind: 'request' })}>
            Solicitar aprobación
          </Button>
        )}
        {ops.includes('marcar_lista') && canUpdate && (
          <Button
            variant="secondary"
            busy={busy === 'ready'}
            busyLabel="Procesando…"
            onClick={() => void quickAction('ready', () => transitionInvoice(invoice.id, { action: 'mark-ready', body: { version: invoice.version } }), 'Factura lista para emitir.')}
          >
            Marcar lista para emitir
          </Button>
        )}
        {ops.includes('aprobar') && canApprove && (
          <Button onClick={() => setModal({ kind: 'approve' })} disabled={rb07} title={rb07 ? 'RB-07: debe aprobarla otro Administrador' : undefined}>
            Aprobar
          </Button>
        )}
        {ops.includes('rechazar_aprobacion') && canApprove && (
          <Button variant="secondary" onClick={() => setModal({ kind: 'reject' })}>
            Devolver a borrador
          </Button>
        )}
        {ops.includes('devolver_a_borrador') && canUpdate && (
          <Button variant="secondary" onClick={() => setModal({ kind: 'return' })}>
            Devolver a borrador
          </Button>
        )}
        {ops.includes('marcar_vencida') && canUpdate && invoice.vencidaSegunFecha && (
          <Button
            variant="secondary"
            busy={busy === 'overdue'}
            busyLabel="Procesando…"
            onClick={() => void quickAction('overdue', () => transitionInvoice(invoice.id, { action: 'mark-overdue', body: { version: invoice.version } }), 'Factura marcada como vencida.')}
          >
            Marcar como vencida
          </Button>
        )}
        {ops.includes('anular') && canUpdate && (
          <Button variant="danger" onClick={() => setModal({ kind: 'cancel' })}>
            Anular
          </Button>
        )}
        {ops.includes('eliminar') && canUpdate && (
          <Button variant="ghost" onClick={() => setModal({ kind: 'delete' })} className="text-red-700">
            Eliminar borrador
          </Button>
        )}
      </section>
      {ops.includes('aprobar') && canApprove && rb07 && (
        <Alert tone="warning" title="No puede aprobar su propia factura (RB-07)">
          Usted solicitó esta aprobación y la factura supera el umbral de autoaprobación o lleva un descuento extraordinario: debe aprobarla otro Administrador.
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Card title="Líneas">
            <LinesTable lines={invoice.lineas} divisa={invoice.divisa} />
          </Card>
          {snapshot !== null && (
            <Card title="Datos fiscales congelados en la emisión (RB-12)">
              <div className="grid gap-4 sm:grid-cols-2">
                <dl className="text-sm">
                  <dt className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Emisor</dt>
                  <dd className="text-slate-900">{snapshot.emisor.nombreEmpresa}</dd>
                  <dd className="font-mono text-xs text-slate-600">{snapshot.emisor.identificacionFiscal}</dd>
                  <dd className="text-slate-700">{snapshot.emisor.direccionFiscal}</dd>
                  <dd className="text-slate-700">
                    {snapshot.emisor.codigoPostal} {snapshot.emisor.ciudad} ({snapshot.emisor.pais})
                  </dd>
                </dl>
                <dl className="text-sm">
                  <dt className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Receptor</dt>
                  <dd className="text-slate-900">{snapshot.receptor.razonSocial}</dd>
                  <dd className="font-mono text-xs text-slate-600">{snapshot.receptor.idFiscal}</dd>
                  <dd className="text-slate-700">{snapshot.receptor.direccionFiscal}</dd>
                  <dd className="text-slate-700">
                    {snapshot.receptor.codigoPostal} {snapshot.receptor.ciudad} ({snapshot.receptor.pais})
                  </dd>
                </dl>
              </div>
            </Card>
          )}
          {(invoice.aprobacion.solicitadaPor !== null || invoice.aprobacion.comentarios !== null) && (
            <Card title="Aprobación">
              <dl className="divide-y divide-slate-100">
                <Row label="Solicitada por">{invoice.aprobacion.solicitadaPor?.nombre ?? null}</Row>
                <Row label="Motivo">{invoice.aprobacion.motivoSolicitud}</Row>
                <Row label="Aprobada por">{invoice.aprobacion.aprobadoPor?.nombre ?? null}</Row>
                <Row label="Comentarios">{invoice.aprobacion.comentarios}</Row>
              </dl>
            </Card>
          )}
          {invoice.consumioSerie && canReadCreditNotes && (
            <section aria-label="Facturas rectificativas y saldo" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Facturas rectificativas y saldo</h2>
                  <p className="text-xs text-slate-500">Notas de crédito vinculadas y recálculo de saldo pendiente (FR-87, RB-15).</p>
                </div>
                {canRectifyNow && (
                  <Button variant="secondary" onClick={() => setModal({ kind: 'requestCreditNote' })}>
                    Solicitar rectificativa
                  </Button>
                )}
              </div>

              <dl className="mb-4 grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-slate-500">Importe original</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">{money(invoice.importeTotalCents, invoice.divisa)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Total rectificado</dt>
                  <dd className="font-semibold tabular-nums text-rose-700">
                    {invoice.totalRectificadoCents > 0 ? `− ${money(invoice.totalRectificadoCents, invoice.divisa)}` : money(0, invoice.divisa)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Saldo pendiente</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">{money(invoice.saldoPendienteCents, invoice.divisa)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">
                    {invoice.saldoFavorClienteCents > 0 ? 'Crédito a favor' : 'Remanente rectificable'}
                  </dt>
                  <dd className={`font-semibold tabular-nums ${invoice.saldoFavorClienteCents > 0 ? 'text-teal-700' : 'text-slate-700'}`}>
                    {invoice.saldoFavorClienteCents > 0
                      ? money(invoice.saldoFavorClienteCents, invoice.divisa)
                      : money(invoice.importeRectificableRestanteCents, invoice.divisa)}
                  </dd>
                </div>
              </dl>

              {creditNotesData === null || creditNotesData.items.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-center text-sm text-slate-500">
                  No hay facturas rectificativas registradas para esta factura.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {creditNotesData.items.map((cn) => {
                    const cnRb07 = creditNoteSelfApprovalBlocked(cn, user?.id, config);
                    return (
                      <li key={cn.id} className="space-y-2 py-3 text-sm">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-slate-900">
                                {cn.numeroRectificativa ?? 'Pendiente de aprobación'}
                              </span>
                              <CreditNoteStateBadge estado={cn.estado} />
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                                {cn.tipoRectificacion === 'TOTAL' ? 'Total' : 'Parcial'}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-700">{cn.motivo}</p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              Solicitada por {cn.solicitadoPor.nombre} · {formatUtcInstant(cn.solicitadoEn).local}
                              {cn.resueltoPor !== null ? ` · Resuelta por ${cn.resueltoPor.nombre}` : ''}
                            </p>
                            {cn.comentariosResolucion !== null && (
                              <p className="mt-0.5 text-xs text-slate-600">Resolución: {cn.comentariosResolucion}</p>
                            )}
                          </div>
                          <div className="shrink-0 text-left sm:text-right">
                            <p className="font-semibold tabular-nums text-rose-700">− {money(cn.importeRectificacionCents, cn.divisa)}</p>
                            {cn.saldoFavorClienteCents > 0 && (
                              <p className="text-xs text-teal-700">Crédito favor: {money(cn.saldoFavorClienteCents, cn.divisa)}</p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {cn.estado === 'EMITIDA' && cn.pdfDocumentId !== null && (
                            <>
                              <a
                                href={documentDownloadUrl(cn.pdfDocumentId, 'inline')}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Ver PDF
                              </a>
                              <a
                                href={documentDownloadUrl(cn.pdfDocumentId, 'attachment')}
                                className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Descargar PDF
                              </a>
                            </>
                          )}
                          {cn.estado === 'PENDIENTE_APROBACION' && canApproveCreditNote && (
                            <>
                              <Button
                                className="px-3 py-1.5 text-xs"
                                disabled={cnRb07}
                                title={cnRb07 ? 'RB-07: supera el umbral de autoaprobación; debe aprobarla otro Administrador' : undefined}
                                onClick={() => setModal({ kind: 'approveCreditNote', creditNote: cn })}
                              >
                                Aprobar y emitir
                              </Button>
                              <Button
                                variant="secondary"
                                className="px-3 py-1.5 text-xs text-red-700"
                                onClick={() => setModal({ kind: 'rejectCreditNote', creditNote: cn })}
                              >
                                Rechazar
                              </Button>
                            </>
                          )}
                        </div>
                        {cn.estado === 'PENDIENTE_APROBACION' && canApproveCreditNote && cnRb07 && (
                          <p className="text-xs font-medium text-amber-700">
                            RB-07: usted solicitó esta rectificativa y supera el umbral de autoaprobación; debe aprobarla otro Administrador.
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
          {invoice.consumioSerie && (
            <InvoicePaymentsCard
              invoice={invoice}
              config={config}
              onInvoiceChanged={() => void load()}
            />
          )}
          {invoice.consumioSerie && (
            <InvoiceCommunicationsCard
              invoiceId={invoice.id}
              invoiceNumber={invoice.numeroFactura}
              onInvoiceDeliveryStateChanged={() => void load()}
            />
          )}
          <AttachmentsCard resource="invoices" entityId={invoice.id} title="Documentos adjuntos de la factura" />
          <CommentsPanel entidadTipo="FACTURA" entidadId={invoice.id} title="Comentarios internos de la factura" />
        </div>
        <div className="space-y-6">
          <Card title="Resumen">
            <TotalsSummary
              totals={invoice}
              divisa={invoice.divisa}
              equivalencia={
                multidivisa && invoice.importeTotalMonedaBaseCents !== null
                  ? { cents: invoice.importeTotalMonedaBaseCents, currency: invoice.monedaBase ?? 'EUR', label: `Equivalencia en ${invoice.monedaBase ?? 'EUR'}` }
                  : null
              }
            />
          </Card>
          <Card title="Datos">
            <dl className="divide-y divide-slate-100">
              <Row label={invoice.consumioSerie ? 'Emisión' : 'Emisión prevista'}>{invoice.fechaEmision ? formatBusinessDate(invoice.fechaEmision) : null}</Row>
              <Row label="Vencimiento">
                {formatBusinessDate(invoice.fechaVencimiento)}
                {invoice.fechaVencimientoPersonalizada ? <span className="ml-1 text-xs text-amber-700">(personalizado)</span> : null}
              </Row>
              <Row label="Periodo">{invoice.periodoFacturado ? formatBusinessDate(invoice.periodoFacturado) : null}</Row>
              <Row label="Categoría">
                {invoice.categoriaNombre}
                {invoice.consumioSerie && invoice.categoriaNombre !== null ? <span className="ml-1 text-xs text-slate-500">(congelada)</span> : null}
              </Row>
              <Row label="Centro de coste">{invoice.centroCosteNombre}</Row>
              <Row label="Divisa">{invoice.divisa}</Row>
              {multidivisa && invoice.tasaCambioMicrosSnapshot !== null && (
                <Row label="Tasa">
                  1 {invoice.divisa} = {rateMicrosToDecimalString(rateMicros(invoice.tasaCambioMicrosSnapshot)).replace('.', ',')} {invoice.monedaBase}
                </Row>
              )}
              <Row label="IVA">{invoice.desgloseImpuestos.map((d) => formatPercent(d.impuestoBps)).join(' · ')}</Row>
              <Row label="Notas">{invoice.notas}</Row>
              <Row label="Creada por">{invoice.creadoPor.nombre}</Row>
              {invoice.emitidaEn !== null && <Row label="Emitida">{`${formatUtcInstant(invoice.emitidaEn).local} · ${invoice.emitidaPor?.nombre ?? ''}`}</Row>}
            </dl>
          </Card>
        </div>
      </div>

      {modal?.kind === 'emit' && (
        <EmissionModal
          invoice={invoice}
          onClose={() => setModal(null)}
          onReload={() => {
            setModal(null);
            void load();
          }}
          onDone={(result) => {
            setInvoice(result.invoice);
            setModal(null);
            void loadCreditNotes();
            toast.show(
              result.advertencias.length > 0
                ? `Factura ${result.invoice.numeroFactura ?? ''} emitida con advertencias y PDF sellado en R2.`
                : `Factura ${result.invoice.numeroFactura ?? ''} emitida con PDF inmutable en R2.`,
            );
          }}
        />
      )}
      {modal?.kind === 'request' && (
        <ReasonModal
          title="Solicitar aprobación"
          description="La factura quedará pendiente de aprobación por un Administrador y no podrá editarse mientras tanto."
          label="Motivo de la solicitud"
          confirmLabel="Solicitar aprobación"
          minLength={5}
          submit={async (motivo) => done(await transitionInvoice(invoice.id, { action: 'request-approval', body: { version: invoice.version, motivo } }), 'Aprobación solicitada.')}
          onClose={() => setModal(null)}
          onReload={() => void load()}
        />
      )}
      {modal?.kind === 'approve' && (
        <ReasonModal
          title="Aprobar factura"
          description="La factura pasará a «Lista para emitir»."
          label="Comentarios"
          confirmLabel="Aprobar"
          minLength={1}
          optional
          submit={async (comentarios) =>
            done(
              await transitionInvoice(invoice.id, { action: 'approve', body: { version: invoice.version, ...(comentarios ? { comentarios } : {}) } }),
              'Factura aprobada: lista para emitir.',
            )
          }
          onClose={() => setModal(null)}
          onReload={() => void load()}
        />
      )}
      {modal?.kind === 'reject' && (
        <ReasonModal
          title="Devolver a borrador"
          description="Explique al solicitante qué debe corregir."
          label="Comentarios para el solicitante"
          confirmLabel="Devolver a borrador"
          minLength={5}
          submit={async (comentarios) =>
            done(await transitionInvoice(invoice.id, { action: 'reject-approval', body: { version: invoice.version, comentarios } }), 'Factura devuelta a borrador.')
          }
          onClose={() => setModal(null)}
          onReload={() => void load()}
        />
      )}
      {modal?.kind === 'return' && (
        <ReasonModal
          title="Devolver a borrador"
          description="La factura volverá a ser editable."
          label="Motivo"
          confirmLabel="Devolver a borrador"
          minLength={1}
          optional
          submit={async (motivo) =>
            done(
              await transitionInvoice(invoice.id, { action: 'return-to-draft', body: { version: invoice.version, ...(motivo ? { motivo } : {}) } }),
              'Factura devuelta a borrador.',
            )
          }
          onClose={() => setModal(null)}
          onReload={() => void load()}
        />
      )}
      {modal?.kind === 'cancel' && (
        <ReasonModal
          title="Anular factura"
          description="La anulación pre-emisión es definitiva y no consume número de serie."
          label="Motivo de la anulación"
          confirmLabel="Anular factura"
          minLength={5}
          danger
          submit={async (motivo) => done(await transitionInvoice(invoice.id, { action: 'cancel', body: { version: invoice.version, motivo } }), 'Factura anulada.')}
          onClose={() => setModal(null)}
          onReload={() => void load()}
        />
      )}
      {modal?.kind === 'delete' && (
        <ConfirmModal
          title="Eliminar borrador"
          description="El borrador se eliminará definitivamente (nunca tuvo número oficial)."
          confirmLabel="Eliminar borrador"
          submit={async () => {
            await deleteInvoice(invoice.id);
            toast.show('Borrador eliminado.');
            navigate('/facturacion');
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === 'requestCreditNote' && (
        <RequestCreditNoteModal
          invoice={invoice}
          onClose={() => setModal(null)}
          onCreated={() => {
            setModal(null);
            toast.show('Solicitud de factura rectificativa creada (pendiente de aprobación).');
            void load();
          }}
        />
      )}
      {modal?.kind === 'approveCreditNote' && (
        <ApproveCreditNoteModal
          creditNote={modal.creditNote}
          currentInvoiceBalanceCents={invoice.saldoPendienteCents}
          onClose={() => setModal(null)}
          onReload={() => {
            setModal(null);
            void load();
          }}
          onApproved={(result) => {
            setInvoice(result.invoice);
            setModal(null);
            toast.show(`Rectificativa ${result.creditNote.numeroRectificativa ?? ''} emitida y saldo actualizado.`);
            void loadCreditNotes();
          }}
        />
      )}
      {modal?.kind === 'rejectCreditNote' && (
        <RejectCreditNoteModal
          creditNote={modal.creditNote}
          onClose={() => setModal(null)}
          onReload={() => {
            setModal(null);
            void load();
          }}
          onRejected={() => {
            setModal(null);
            toast.show('Solicitud de factura rectificativa rechazada.');
            void loadCreditNotes();
          }}
        />
      )}
    </div>
  );
}
