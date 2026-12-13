import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { QuoteDetail } from '../../../shared/schemas/quotes';
import { toClientError, type ApiClientError } from '../../api/client';
import { convertQuote, getQuote, transitionQuote } from '../../api/billing';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, formatUtcInstant, INPUT_CLASS, Modal, TableSkeleton } from '../../components/ui';
import { DelegatedBadge, formatBusinessDate } from '../clients/clientUi';
import { BillingSubNav, Card, ESTADO_FACTURA_LABELS, LinesTable, money, newIdempotencyKey, QuoteStateBadge, Row, TotalsSummary } from './billingUi';
import { ConfirmModal, ReasonModal } from './InvoiceModals';
import AttachmentsCard from '../documents/AttachmentsCard';

type ActiveModal = 'accept' | 'reject' | 'expire' | 'convert' | null;

/** Conversión 1:1 en factura puntual (FR-86, RB-34) con una `Idempotency-Key` por intento. */
function ConvertModal({ quote, onClose, onDone }: { quote: QuoteDetail; onClose: () => void; onDone: (invoiceId: string) => void }) {
  const [fechaVencimiento, setFechaVencimiento] = useState('');
  const [notas, setNotas] = useState(quote.notas ?? '');
  const [key] = useState(newIdempotencyKey);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const invoice = await convertQuote(quote.id, key, { ...(fechaVencimiento ? { fechaVencimiento } : {}), notas: notas.trim() || null });
      onDone(invoice.id);
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };
  return (
    <Modal
      title="Convertir en factura puntual"
      description={`Se creará una factura en BORRADOR con las líneas y totales de ${quote.numeroPresupuesto}. El presupuesto original quedará intacto.`}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} busy={submitting} busyLabel="Procesando…">
            Convertir en factura
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error !== null && (
          <Alert tone="error" requestId={error.requestId}>
            {error.message}
          </Alert>
        )}
        <Field label="Fecha de vencimiento (opcional)" hint="Si la deja vacía se aplica el plazo pactado con el cliente; una fecha distinta exigirá aprobación.">
          {(p) => <input {...p} type="date" value={fechaVencimiento} onChange={(e) => setFechaVencimiento(e.target.value)} className={`${INPUT_CLASS} sm:max-w-xs`} />}
        </Field>
        <Field label="Notas de la factura">
          {(p) => <textarea {...p} rows={2} maxLength={1000} value={notas} onChange={(e) => setNotas(e.target.value)} className={INPUT_CLASS} />}
        </Field>
        <p className="text-sm text-slate-600">
          Total: <span className="font-semibold">{money(quote.importeTotalCents, quote.divisa)}</span>. La factura no consume número de serie hasta su emisión.
        </p>
      </div>
    </Modal>
  );
}

/** Ficha de presupuesto (FR-86, RB-34): ciclo de vida, evidencia de aceptación y conversión trazable. */
export default function QuoteDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { hasPermission } = useAuth();
  const [quote, setQuote] = useState<QuoteDetail | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<ApiClientError | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setQuote(await getQuote(id));
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error !== null) {
    return (
      <div className="space-y-4">
        <Link to="/facturacion/presupuestos" className="text-sm text-brand-700 hover:underline">
          ← Volver a presupuestos
        </Link>
        <Alert tone="error" title={error.status === 403 ? 'Acceso denegado' : 'No se pudo cargar el presupuesto'} requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      </div>
    );
  }
  if (quote === null) return <TableSkeleton rows={8} />;

  const ops = quote.operacionesPermitidas;
  const canUpdate = hasPermission('quotes.update');
  const canConvert = hasPermission('invoices.create');
  const done = (updated: QuoteDetail, message: string) => {
    setQuote(updated);
    setModal(null);
    toast.show(message);
  };

  const send = async () => {
    setBusy(true);
    setActionError(null);
    try {
      done(await transitionQuote(quote.id, { action: 'send', body: { version: quote.version } }), 'Presupuesto marcado como enviado.');
    } catch (caught) {
      setActionError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <BillingSubNav active="quotes" />
      <Link to="/facturacion/presupuestos" className="text-sm text-brand-700 hover:underline">
        ← Volver a presupuestos
      </Link>

      <header className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Presupuesto</p>
          <h1 className="font-mono text-2xl font-semibold tracking-tight text-slate-900">{quote.numeroPresupuesto}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <QuoteStateBadge estado={quote.estado} />
            <DelegatedBadge accesoVia={quote.accesoVia} long />
          </div>
          <p className="text-sm text-slate-600">
            Cliente:{' '}
            <Link to={`/clientes/${quote.clienteId}`} className="font-medium text-brand-700 hover:underline">
              {quote.clienteNombre}
            </Link>
          </p>
        </div>
        <div className="text-left lg:text-right">
          <p className="text-xs text-slate-500">Total</p>
          <p className="text-3xl font-semibold tabular-nums text-slate-900">{money(quote.importeTotalCents, quote.divisa)}</p>
          <p className={`text-sm ${quote.caducadoPorFecha ? 'font-medium text-amber-700' : 'text-slate-500'}`}>Válido hasta {formatBusinessDate(quote.fechaValidez)}</p>
        </div>
      </header>

      {quote.facturaConvertidaId !== null && (
        <Alert tone="success" title="Presupuesto convertido en factura (RB-34)">
          Factura generada:{' '}
          <Link to={`/facturacion/${quote.facturaConvertidaId}`} className="font-mono font-semibold underline">
            {quote.facturaConvertidaNumero ?? 'borrador sin número'}
          </Link>
          {quote.facturaConvertidaEstado !== null ? ` (${ESTADO_FACTURA_LABELS[quote.facturaConvertidaEstado]})` : ''}. El presupuesto
          original se conserva sin cambios.
        </Alert>
      )}
      {quote.caducadoPorFecha && (
        <Alert tone="warning" title="Fuera de su periodo de validez">
          Ya no puede aceptarse. Márquelo como caducado o rechazado para cerrar el seguimiento.
        </Alert>
      )}
      {actionError !== null && (
        <Alert tone={actionError.code === 'CONFLICT' ? 'warning' : 'error'} requestId={actionError.requestId} action={actionError.code === 'CONFLICT' ? <Button variant="secondary" onClick={() => void load()}>Recargar</Button> : undefined}>
          {actionError.message}
        </Alert>
      )}

      <section aria-label="Acciones" className="flex flex-wrap gap-2">
        {ops.includes('convertir') && canConvert && <Button onClick={() => setModal('convert')}>Convertir en factura puntual</Button>}
        {ops.includes('editar') && canUpdate && (
          <Link
            to={`/facturacion/presupuestos/${quote.id}/editar`}
            className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Editar
          </Link>
        )}
        {ops.includes('enviar') && canUpdate && (
          <Button variant="secondary" onClick={() => void send()} busy={busy} busyLabel="Procesando…">
            Marcar como enviado
          </Button>
        )}
        {ops.includes('aceptar') && canUpdate && <Button onClick={() => setModal('accept')}>Registrar aceptación</Button>}
        {ops.includes('rechazar') && canUpdate && (
          <Button variant="secondary" onClick={() => setModal('reject')}>
            Rechazar
          </Button>
        )}
        {ops.includes('caducar') && canUpdate && (
          <Button variant="ghost" onClick={() => setModal('expire')}>
            Marcar caducado
          </Button>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Card title="Líneas">
            <LinesTable lines={quote.lineas} divisa={quote.divisa} />
          </Card>
          <AttachmentsCard
            resource="quotes"
            entityId={quote.id}
            title="Evidencias y documentos adjuntos"
            subtitle="Adjunte aceptación firmada, correos o documentación del presupuesto (PDF, PNG, JPG, WEBP, TXT o CSV · Máx. 5 MB)"
          />
        </div>
        <div className="space-y-6">
          <Card title="Resumen">
            <TotalsSummary totals={quote} divisa={quote.divisa} />
          </Card>
          <Card title="Datos">
            <dl className="divide-y divide-slate-100">
              <Row label="Creación">{formatBusinessDate(quote.fechaCreacion)}</Row>
              <Row label="Validez">{formatBusinessDate(quote.fechaValidez)}</Row>
              <Row label="Categoría">{quote.categoriaNombre}</Row>
              <Row label="Centro de coste">{quote.centroCosteNombre}</Row>
              <Row label="Notas">{quote.notas}</Row>
              <Row label="Enviado">{quote.fechaEnvio ? formatUtcInstant(quote.fechaEnvio).local : null}</Row>
              <Row label="Evidencia">{quote.evidenciaAceptacion}</Row>
              <Row label="Motivo rechazo">{quote.motivoRechazo}</Row>
              <Row label="Resuelto por">{quote.resueltoPor?.nombre ?? null}</Row>
              <Row label="Creado por">{quote.creadoPor.nombre}</Row>
            </dl>
          </Card>
        </div>
      </div>

      {modal === 'accept' && (
        <ReasonModal
          title="Registrar aceptación"
          description="Indique la evidencia verificable de la aceptación del cliente (correo, pedido firmado, referencia…)."
          label="Evidencia de aceptación"
          confirmLabel="Registrar aceptación"
          minLength={5}
          submit={async (evidenciaAceptacion) =>
            done(await transitionQuote(quote.id, { action: 'accept', body: { version: quote.version, evidenciaAceptacion } }), 'Aceptación registrada.')
          }
          onClose={() => setModal(null)}
          onReload={() => void load()}
        />
      )}
      {modal === 'reject' && (
        <ReasonModal
          title="Rechazar presupuesto"
          description="El rechazo es definitivo."
          label="Motivo del rechazo"
          confirmLabel="Rechazar"
          minLength={5}
          danger
          submit={async (motivo) => done(await transitionQuote(quote.id, { action: 'reject', body: { version: quote.version, motivo } }), 'Presupuesto rechazado.')}
          onClose={() => setModal(null)}
          onReload={() => void load()}
        />
      )}
      {modal === 'expire' && (
        <ConfirmModal
          title="Marcar como caducado"
          description="El presupuesto quedará cerrado y no podrá aceptarse ni convertirse."
          confirmLabel="Marcar caducado"
          submit={async () => done(await transitionQuote(quote.id, { action: 'expire', body: { version: quote.version } }), 'Presupuesto marcado como caducado.')}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'convert' && (
        <ConvertModal
          quote={quote}
          onClose={() => setModal(null)}
          onDone={(invoiceId) => {
            toast.show('Factura puntual creada en borrador a partir del presupuesto.');
            navigate(`/facturacion/${invoiceId}`);
          }}
        />
      )}
    </div>
  );
}
