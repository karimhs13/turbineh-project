import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type {
  ClaveAviso,
  DeliveryDetail,
  DeliveryPublic,
  EligibleRecipientPublic,
  EstadoEnvio,
  InvoiceDeliveriesResponse,
  ResultadoIntento,
  TipoIntento,
  WhatsAppContingenciaEstado,
} from '../../../shared/schemas/communications';
import type { CanalEnvio, CodigoPlantilla, TipoPlantilla } from '../../../shared/schemas/templates';
import { toClientError, type ApiClientError } from '../../api/client';
import {
  getDelivery,
  getInvoiceDeliveries,
  pauseInvoiceReminders,
  resumeInvoiceReminders,
  retryDelivery,
  sendInvoice,
} from '../../api/communications';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, formatUtcInstant, INPUT_CLASS, Modal, Spinner, TableSkeleton } from '../../components/ui';
import { DeliveryStateBadge, newIdempotencyKey } from '../billing/billingUi';
import { formatBusinessDate, todayBusinessDate } from '../clients/clientUi';

/* ------------------------------------------- Etiquetas y Badges ------------------------------------------- */

export const ESTADO_ENVIO_STYLES: Readonly<Record<EstadoEnvio, { label: string; className: string }>> = {
  PENDIENTE: { label: 'Pendiente', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  ENVIADO: { label: 'Enviado', className: 'bg-sky-50 text-sky-700 ring-sky-200' },
  ENTREGADO: { label: 'Entregado', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  FALLIDO: { label: 'Fallido', className: 'bg-red-50 text-red-700 ring-red-200' },
};

export function DeliveryStatusBadge({ estado }: { estado: EstadoEnvio }) {
  const s = ESTADO_ENVIO_STYLES[estado];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${s.className}`}>{s.label}</span>;
}

export function ChannelBadge({ canal }: { canal: CanalEnvio }) {
  return canal === 'EMAIL' ? (
    <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200">
      Email
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
      WhatsApp
    </span>
  );
}

const WA_CONTINGENCY_STYLES: Readonly<Record<WhatsAppContingenciaEstado, { label: string; className: string }>> = {
  NO_APLICA: { label: 'Sin contingencia', className: 'bg-slate-100 text-slate-600 ring-slate-200' },
  ENVIADO: { label: 'WhatsApp enviado (no acredita PDF)', className: 'bg-teal-50 text-teal-800 ring-teal-200' },
  FALLIDO: { label: 'WhatsApp fallido', className: 'bg-rose-50 text-rose-700 ring-rose-200' },
  OMITIDO_SIN_CONSENTIMIENTO: { label: 'WhatsApp omitido (sin consentimiento)', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  OMITIDO_TELEFONO_INVALIDO: { label: 'WhatsApp omitido (teléfono inválido)', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
};

export function WhatsAppContingencyBadge({ estado }: { estado: WhatsAppContingenciaEstado | null }) {
  if (estado === null || estado === 'NO_APLICA') return null;
  const s = WA_CONTINGENCY_STYLES[estado];
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${s.className}`}>{s.label}</span>;
}

export const RESULTADO_INTENTO_LABELS: Readonly<Record<ResultadoIntento, { label: string; className: string }>> = {
  ENTREGADO: { label: 'Entregado', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  ENVIADO: { label: 'Enviado', className: 'bg-teal-50 text-teal-800 ring-teal-200' },
  REBOTADO_PERMANENTE: { label: 'Rebotado permanente', className: 'bg-red-50 text-red-700 ring-red-200' },
  FALLO_TRANSITORIO: { label: 'Fallo transitorio', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  ERROR_CONECTOR: { label: 'Error de conector', className: 'bg-rose-50 text-rose-700 ring-rose-200' },
  APLAZADO: { label: 'Aplazado por calendario', className: 'bg-sky-50 text-sky-700 ring-sky-200' },
  OMITIDO_SIN_CONSENTIMIENTO: { label: 'Omitido (sin consentimiento)', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  OMITIDO_TELEFONO_INVALIDO: { label: 'Omitido (teléfono inválido)', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
};

export const TIPO_INTENTO_LABELS: Readonly<Record<TipoIntento, string>> = {
  ENVIO_INICIAL: 'Envío inicial',
  REINTENTO: 'Reintento',
  CONTINGENCIA_WHATSAPP: 'Contingencia WhatsApp',
  APLAZADO_FESTIVO: 'Aplazado festivo/fin de semana',
  PRUEBA: 'Envío de prueba',
};

export const CLAVE_AVISO_LABELS: Readonly<Record<ClaveAviso, string>> = {
  FACTURA_EMITIDA: 'Factura emitida',
  RECORDATORIO_EMISION: 'Recordatorio emisión',
  RECORDATORIO_PRE_VENCIMIENTO_3D: 'Pre-vencimiento (3d)',
  RECORDATORIO_PRE_VENCIMIENTO_1D: 'Pre-vencimiento (1d)',
  RECORDATORIO_IMPAGO: 'Recordatorio impago',
  PRUEBA_PLANTILLA: 'Prueba de plantilla',
};

export const CODIGO_PLANTILLA_LABELS: Readonly<Record<CodigoPlantilla, string>> = {
  FACTURA_EMITIDA: 'Factura emitida',
  RECORDATORIO_EMISION: 'Recordatorio emisión',
  RECORDATORIO_PRE_VENCIMIENTO_3D: 'Recordatorio 3d antes',
  RECORDATORIO_PRE_VENCIMIENTO_1D: 'Recordatorio 1d antes',
  RECORDATORIO_IMPAGO: 'Recordatorio impago',
  CONTINGENCIA_REBOTE_WHATSAPP: 'Contingencia rebote WhatsApp',
};

export const TIPO_PLANTILLA_LABELS: Readonly<Record<TipoPlantilla, string>> = {
  CONFIRMACION: 'Confirmación',
  RECORDATORIO: 'Recordatorio',
  AVISO: 'Aviso',
};

export const WEEKDAY_LABELS: readonly { value: number; short: string; label: string }[] = [
  { value: 1, short: 'Lun', label: 'Lunes' },
  { value: 2, short: 'Mar', label: 'Martes' },
  { value: 3, short: 'Mié', label: 'Miércoles' },
  { value: 4, short: 'Jue', label: 'Jueves' },
  { value: 5, short: 'Vie', label: 'Viernes' },
  { value: 6, short: 'Sáb', label: 'Sábado' },
  { value: 0, short: 'Dom', label: 'Domingo' },
];

/* ------------------------------------------- Subnavegación ------------------------------------------- */

export function CommunicationsSubNav({ active }: { active: 'deliveries' | 'templates' | 'calendar' }) {
  const { hasPermission } = useAuth();
  const tabs: Array<{ key: 'deliveries' | 'templates' | 'calendar'; label: string; to: string; visible: boolean }> = [
    { key: 'deliveries', label: 'Envíos y observabilidad', to: '/comunicaciones', visible: hasPermission('communications.read') },
    { key: 'templates', label: 'Plantillas', to: '/comunicaciones/plantillas', visible: hasPermission('templates.read') },
    { key: 'calendar', label: 'Calendario laboral', to: '/comunicaciones/calendario', visible: hasPermission('calendar.read') },
  ];

  return (
    <nav aria-label="Secciones de comunicaciones" className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
      {tabs
        .filter((t) => t.visible)
        .map((tab) => (
          <Link
            key={tab.key}
            to={tab.to}
            className={[
              'rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors',
              active === tab.key ? 'bg-brand-700 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
            ].join(' ')}
          >
            {tab.label}
          </Link>
        ))}
    </nav>
  );
}

/* ------------------------------------------- Modal de Detalle de Envío ------------------------------------------- */

export function DeliveryDetailModal({
  deliveryId,
  initialDelivery,
  onClose,
  onOpenRetry,
}: {
  deliveryId: string;
  initialDelivery?: DeliveryDetail;
  onClose: () => void;
  onOpenRetry?: (delivery: DeliveryDetail) => void;
}) {
  const { hasPermission } = useAuth();
  const [detail, setDetail] = useState<DeliveryDetail | null>(initialDelivery ?? null);
  const [loading, setLoading] = useState(initialDelivery === undefined);
  const [error, setError] = useState<ApiClientError | null>(null);

  useEffect(() => {
    if (initialDelivery !== undefined) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    getDelivery(deliveryId, controller.signal)
      .then(setDetail)
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(toClientError(caught));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [deliveryId, initialDelivery]);

  const canRetry =
    hasPermission('communications.retry') &&
    detail !== null &&
    (detail.estado === 'FALLIDO' || detail.estado === 'PENDIENTE') &&
    onOpenRetry !== undefined;

  return (
    <Modal
      title="Detalle de comunicación e intentos"
      description="Trazabilidad completa del envío, snapshot del receptor (RB-13) e historial append-only de intentos (FR-59)."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
          {canRetry && (
            <Button onClick={() => onOpenRetry(detail)}>
              {detail.estado === 'PENDIENTE' ? 'Despachar / reintentar' : 'Reintentar envío'}
            </Button>
          )}
        </>
      }
    >
      {loading && (
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Cargando trazabilidad del envío…
        </p>
      )}
      {error !== null && (
        <Alert tone="error" requestId={error.requestId}>
          {error.message}
        </Alert>
      )}
      {detail !== null && !loading && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <DeliveryStatusBadge estado={detail.estado} />
            <ChannelBadge canal={detail.canal} />
            <WhatsAppContingencyBadge estado={detail.whatsappContingenciaEstado} />
            {detail.esPrueba && (
              <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700 ring-1 ring-violet-200">
                Envío de prueba
              </span>
            )}
          </div>

          <dl className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-slate-500">Destinatario (snapshot inmutable RB-13)</dt>
              <dd className="font-medium text-slate-900">{detail.nombreDestinatario}</dd>
              <dd className="break-all font-mono text-xs text-slate-600">{detail.destinatario}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Tipo de aviso / idioma</dt>
              <dd className="font-medium text-slate-900">
                {CLAVE_AVISO_LABELS[detail.claveAviso]} · <span className="uppercase">{detail.idiomaAplicado}</span>
              </dd>
              {detail.facturaNumero && (
                <dd className="font-mono text-xs text-slate-600">Factura {detail.facturaNumero}</dd>
              )}
            </div>
            <div>
              <dt className="text-xs text-slate-500">Fecha programada</dt>
              <dd className="text-slate-900">{formatBusinessDate(detail.fechaProgramada)}</dd>
              {detail.aplazadoDesdeFecha && (
                <dd className="text-xs text-sky-700">Aplazado desde {formatBusinessDate(detail.aplazadoDesdeFecha)} (RB-03)</dd>
              )}
            </div>
            <div>
              <dt className="text-xs text-slate-500">Último intento efectivo</dt>
              <dd className="text-slate-900">{detail.fechaEnvio ? formatUtcInstant(detail.fechaEnvio).local : 'Pendiente'}</dd>
              <dd className="text-xs text-slate-500">Intentos registrados: {detail.numeroIntentos}</dd>
            </div>
          </dl>

          {detail.emailActualContacto !== null && detail.emailActualContacto !== detail.destinatario && (
            <Alert tone="info" title="El correo actual del contacto ha cambiado">
              Snapshot original: <code className="font-mono">{detail.destinatario}</code> · Correo actual del contacto:{' '}
              <code className="font-mono">{detail.emailActualContacto}</code>. Puede usar el correo actualizado al reintentar.
            </Alert>
          )}

          <div className="space-y-1 rounded-lg border border-slate-200 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Contenido renderizado</p>
            {detail.asuntoRenderizado && <p className="text-sm font-semibold text-slate-900">{detail.asuntoRenderizado}</p>}
            <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap font-sans text-xs text-slate-700">{detail.contenidoRenderizado}</pre>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Historial inmutable de intentos ({detail.intentos.length})
            </h3>
            {detail.intentos.length === 0 ? (
              <p className="text-xs text-slate-500">Sin intentos registrados todavía.</p>
            ) : (
              <ol className="space-y-2">
                {detail.intentos.map((attempt) => {
                  const resStyle = RESULTADO_INTENTO_LABELS[attempt.resultado];
                  return (
                    <li key={attempt.id} className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold text-slate-900">#{attempt.numeroIntento}</span>
                          <span className="font-medium text-slate-700">{TIPO_INTENTO_LABELS[attempt.tipoIntento]}</span>
                          <ChannelBadge canal={attempt.canal} />
                          <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold ring-1 ${resStyle.className}`}>
                            {resStyle.label}
                          </span>
                        </div>
                        <span className="text-slate-500">{formatUtcInstant(attempt.fechaIntento).local}</span>
                      </div>
                      <p className="mt-1 text-slate-700">
                        Destino usado: <code className="break-all font-mono text-slate-900">{attempt.destinoUsado}</code>
                      </p>
                      <p className="mt-0.5 text-slate-600">{attempt.detalleResultado}</p>
                      {(attempt.codigoError || attempt.referenciaExterna) && (
                        <p className="mt-1 font-mono text-[11px] text-slate-500">
                          {attempt.codigoError ? `Código: ${attempt.codigoError}` : ''}
                          {attempt.codigoError && attempt.referenciaExterna ? ' · ' : ''}
                          {attempt.referenciaExterna ? `Ref: ${attempt.referenciaExterna}` : ''}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------- Modal de Reintento ------------------------------------------- */

export function RetryDeliveryModal({
  delivery,
  onClose,
  onDone,
}: {
  delivery: DeliveryDetail | DeliveryPublic;
  onClose: () => void;
  onDone: (updated: DeliveryDetail) => void;
}) {
  const currentContactEmail = 'emailActualContacto' in delivery ? delivery.emailActualContacto : null;
  const hasUpdatedContactEmail = currentContactEmail !== null && currentContactEmail !== delivery.destinatario;

  const [mode, setMode] = useState<'same' | 'updated' | 'override'>(hasUpdatedContactEmail ? 'updated' : 'same');
  const [destinoOverride, setDestinoOverride] = useState('');
  const [fechaEnvioSimulada, setFechaEnvioSimulada] = useState(todayBusinessDate());
  const [bypassCalendarioLaboral, setBypassCalendarioLaboral] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        usarEmailActualizadoContacto: mode === 'updated',
        ...(mode === 'override' && destinoOverride.trim().length > 0 ? { destinoOverride: destinoOverride.trim() } : {}),
        ...(fechaEnvioSimulada ? { fechaEnvioSimulada } : {}),
        bypassCalendarioLaboral,
        ...(motivo.trim().length >= 3 ? { motivo: motivo.trim() } : {}),
      };
      const result = await retryDelivery(delivery.id, payload, idempotencyKey);
      onDone(result.delivery);
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Reintentar envío de comunicación"
      description="Registra un nuevo intento sin duplicar la factura ni alterar su número de serie (NFR-38). El snapshot original del receptor permanece inmutable (RB-13)."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="retry-delivery-form" busy={submitting} busyLabel="Procesando…">
            Ejecutar reintento
          </Button>
        </>
      }
    >
      <form id="retry-delivery-form" onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert tone="error" requestId={error.requestId}>
            {error.message}
          </Alert>
        )}

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          <p>
            Destinatario original (snapshot): <code className="font-mono font-semibold text-slate-900">{delivery.destinatario}</code>
          </p>
          {delivery.facturaNumero && <p className="mt-0.5">Factura: <span className="font-mono font-semibold">{delivery.facturaNumero}</span></p>}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700">Dirección de destino para este reintento</legend>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="radio" name="retry-dest" checked={mode === 'same'} onChange={() => setMode('same')} className="mt-1" />
            <span>Reutilizar dirección original (<code className="font-mono text-xs">{delivery.destinatario}</code>)</span>
          </label>
          {currentContactEmail !== null && (
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="radio" name="retry-dest" checked={mode === 'updated'} onChange={() => setMode('updated')} className="mt-1" />
              <span>Usar el correo actual del contacto (<code className="font-mono text-xs">{currentContactEmail}</code>)</span>
            </label>
          )}
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="radio" name="retry-dest" checked={mode === 'override'} onChange={() => setMode('override')} className="mt-1" />
            <span>Introducir dirección de correo corregida</span>
          </label>
        </fieldset>

        {mode === 'override' && (
          <Field label="Correo electrónico alternativo" hint="Ejemplo: corregido@cliente.test">
            {(p) => (
              <input
                {...p}
                type="email"
                required
                value={destinoOverride}
                onChange={(e) => setDestinoOverride(e.target.value)}
                placeholder="corregido@cliente.test"
                className={INPUT_CLASS}
              />
            )}
          </Field>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Fecha de envío simulada" hint="Para probar festivos o fines de semana.">
            {(p) => (
              <input
                {...p}
                type="date"
                value={fechaEnvioSimulada}
                onChange={(e) => setFechaEnvioSimulada(e.target.value)}
                className={INPUT_CLASS}
              />
            )}
          </Field>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={!bypassCalendarioLaboral}
                onChange={(e) => setBypassCalendarioLaboral(!e.target.checked)}
              />
              Respetar calendario laboral (RB-03)
            </label>
          </div>
        </div>

        <Field label="Motivo (opcional)" hint="Se registrará en auditoría si indica al menos 3 caracteres.">
          {(p) => <input {...p} type="text" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}

/* ------------------------------------------- Modal de Envío de Factura ------------------------------------------- */

export function SendInvoiceModal({
  invoiceId,
  invoiceNumber,
  eligibleContacts,
  onClose,
  onSent,
}: {
  invoiceId: string;
  invoiceNumber: string | null;
  eligibleContacts: readonly EligibleRecipientPublic[];
  onClose: () => void;
  onSent: () => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>(() => eligibleContacts.map((c) => c.personaContactoId));
  const [fechaEnvioSimulada, setFechaEnvioSimulada] = useState(todayBusinessDate());
  const [respectCalendar, setRespectCalendar] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const toggleContact = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await sendInvoice(
        invoiceId,
        {
          ...(fechaEnvioSimulada ? { fechaEnvioSimulada } : {}),
          bypassCalendarioLaboral: !respectCalendar,
          ...(eligibleContacts.length > 0 && selectedIds.length > 0 && selectedIds.length < eligibleContacts.length
            ? { contactoIds: selectedIds }
            : {}),
        },
        idempotencyKey,
      );
      onSent();
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={`Enviar factura ${invoiceNumber ?? ''}`}
      description="Despacha la factura emitida por correo simulado a los contactos de facturación activos congelando sus datos (FR-09, FR-45, RB-13)."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="send-invoice-form"
            busy={submitting}
            busyLabel="Procesando…"
            disabled={eligibleContacts.length > 0 && selectedIds.length === 0}
          >
            Enviar factura
          </Button>
        </>
      }
    >
      <form id="send-invoice-form" onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert tone="error" requestId={error.requestId}>
            {error.message}
          </Alert>
        )}

        {eligibleContacts.length === 0 ? (
          <Alert tone="warning" title="Sin contactos de facturación activos (FR-32)">
            Este cliente no tiene ningún contacto activo con rol FACTURACION. Si continúa, no se enviará ningún correo y la factura permanecerá en estado de entrega PENDIENTE.
          </Alert>
        ) : (
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Contactos de facturación activos ({eligibleContacts.length})</p>
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
              {eligibleContacts.map((contact) => {
                const checked = selectedIds.includes(contact.personaContactoId);
                return (
                  <li key={contact.personaContactoId} className="flex items-start gap-3 p-3 text-xs">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleContact(contact.personaContactoId)}
                      className="mt-1"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900">
                        {contact.nombre} <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 uppercase text-slate-600">{contact.idioma}</span>
                      </p>
                      <p className="break-all font-mono text-slate-600">{contact.email}</p>
                      <p className="mt-0.5 text-slate-500">
                        WhatsApp contingencia:{' '}
                        {contact.whatsappElegible ? (
                          <span className="font-medium text-emerald-700">Elegible ({contact.telefono})</span>
                        ) : (
                          <span className="text-amber-700">{contact.motivoWhatsappNoElegible ?? 'No elegible'}</span>
                        )}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Fecha de envío simulada" hint="Ej.: 2026-12-25 (Navidad) para probar aplazamiento RB-03.">
            {(p) => (
              <input
                {...p}
                type="date"
                value={fechaEnvioSimulada}
                onChange={(e) => setFechaEnvioSimulada(e.target.value)}
                className={INPUT_CLASS}
              />
            )}
          </Field>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={respectCalendar} onChange={(e) => setRespectCalendar(e.target.checked)} />
              Respetar calendario laboral (RB-03)
            </label>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------- Tarjeta en Ficha de Factura ------------------------------------------- */

export function InvoiceCommunicationsCard({
  invoiceId,
  invoiceNumber,
  onInvoiceDeliveryStateChanged,
}: {
  invoiceId: string;
  invoiceNumber: string | null;
  onInvoiceDeliveryStateChanged: () => void;
}) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<InvoiceDeliveriesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [detailDelivery, setDetailDelivery] = useState<DeliveryDetail | null>(null);
  const [retryTarget, setRetryTarget] = useState<DeliveryDetail | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [pauseDetalle, setPauseDetalle] = useState('');
  const [pauseFechaRev, setPauseFechaRev] = useState('');
  const [resumeMotivo, setResumeMotivo] = useState('');
  const [controlBusy, setControlBusy] = useState(false);
  const [controlError, setControlError] = useState<ApiClientError | null>(null);

  const canRead = hasPermission('communications.read');
  const canSend = hasPermission('communications.send');
  const canRetry = hasPermission('communications.retry');
  const canPause = hasPermission('communications.pause_reminders');

  const load = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      setData(await getInvoiceDeliveries(invoiceId));
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [canRead, invoiceId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canRead) return null;

  const submitPause = async (e: FormEvent) => {
    e.preventDefault();
    if (controlBusy) return;
    setControlBusy(true);
    setControlError(null);
    try {
      await pauseInvoiceReminders(invoiceId, {
        detalle: pauseDetalle.trim(),
        ...(pauseFechaRev ? { fechaRevision: pauseFechaRev } : {}),
      });
      setPauseOpen(false);
      setPauseDetalle('');
      setPauseFechaRev('');
      toast.show('Recordatorios pausados para esta factura.');
      void load();
    } catch (caught) {
      setControlError(toClientError(caught));
    } finally {
      setControlBusy(false);
    }
  };

  const submitResume = async (e: FormEvent) => {
    e.preventDefault();
    if (controlBusy) return;
    setControlBusy(true);
    setControlError(null);
    try {
      await resumeInvoiceReminders(invoiceId, { motivo: resumeMotivo.trim() });
      setResumeOpen(false);
      setResumeMotivo('');
      toast.show('Recordatorios reanudados para esta factura.');
      void load();
    } catch (caught) {
      setControlError(toClientError(caught));
    } finally {
      setControlBusy(false);
    }
  };

  return (
    <section aria-label="Comunicaciones y entregas" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Comunicaciones y entregas</h2>
            {data !== null && <DeliveryStateBadge estado={data.estadoEntrega} />}
          </div>
          <p className="text-xs text-slate-500">
            Envíos simulados por correo, protocolo de contingencia WhatsApp y trazabilidad por destinatario (FR-09, FR-45, FR-59).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canPause && data !== null && !data.controlComunicacion.recordatoriosPausados && (
            <Button variant="secondary" onClick={() => { setControlError(null); setPauseOpen(true); }}>
              Pausar recordatorios
            </Button>
          )}
          {canSend && data !== null && (
            <Button onClick={() => setSendOpen(true)}>Enviar factura</Button>
          )}
        </div>
      </div>

      {loading && <TableSkeleton rows={3} />}
      {error !== null && (
        <Alert tone="error" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}

      {data !== null && !loading && (
        <div className="space-y-4">
          {data.controlComunicacion.recordatoriosPausados && (
            <Alert
              tone="warning"
              title={`Recordatorios automáticos pausados (${data.controlComunicacion.motivoPausa ?? 'MANUAL'})`}
              action={
                canPause ? (
                  <Button variant="secondary" onClick={() => { setControlError(null); setResumeOpen(true); }} className="shrink-0">
                    Reanudar recordatorios
                  </Button>
                ) : undefined
              }
            >
              <p>{data.controlComunicacion.detallePausa ?? 'Recordatorios pausados hasta revisión.'}</p>
              {data.controlComunicacion.fechaRevision && (
                <p className="mt-0.5 text-xs">Fecha de revisión prevista: {formatBusinessDate(data.controlComunicacion.fechaRevision)}</p>
              )}
            </Alert>
          )}

          {data.envios.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500">
              Todavía no se ha enviado esta factura. Pulse «Enviar factura» para despacharla a los contactos de facturación activos.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.envios.map((delivery) => (
                <li key={delivery.id} className="space-y-2 py-3 text-sm">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{delivery.nombreDestinatario}</span>
                        <ChannelBadge canal={delivery.canal} />
                        <DeliveryStatusBadge estado={delivery.estado} />
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs uppercase text-slate-600">{delivery.idiomaAplicado}</span>
                        <WhatsAppContingencyBadge estado={delivery.whatsappContingenciaEstado} />
                      </div>
                      <p className="break-all font-mono text-xs text-slate-600">{delivery.destinatario}</p>
                      <p className="text-xs text-slate-500">
                        Programado: {formatBusinessDate(delivery.fechaProgramada)}
                        {delivery.aplazadoDesdeFecha ? ` (aplazado desde ${formatBusinessDate(delivery.aplazadoDesdeFecha)})` : ''}
                        {' · '}Intentos: {delivery.numeroIntentos}
                      </p>
                      {delivery.resultadoEntrega && <p className="text-xs text-slate-600">{delivery.resultadoEntrega}</p>}
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setDetailDelivery(delivery)}>
                        Ver intentos
                      </Button>
                      {canRetry && (delivery.estado === 'FALLIDO' || delivery.estado === 'PENDIENTE') && (
                        <Button className="px-3 py-1.5 text-xs" onClick={() => setRetryTarget(delivery)}>
                          Reintentar
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {sendOpen && data !== null && (
        <SendInvoiceModal
          invoiceId={invoiceId}
          invoiceNumber={invoiceNumber}
          eligibleContacts={data.destinatariosElegibles}
          onClose={() => setSendOpen(false)}
          onSent={() => {
            setSendOpen(false);
            toast.show('Envío de factura procesado.');
            void load();
            onInvoiceDeliveryStateChanged();
          }}
        />
      )}

      {detailDelivery !== null && (
        <DeliveryDetailModal
          deliveryId={detailDelivery.id}
          initialDelivery={detailDelivery}
          onClose={() => setDetailDelivery(null)}
          {...(canRetry
            ? {
                onOpenRetry: (d) => {
                  setDetailDelivery(null);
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
            toast.show('Reintento ejecutado correctamente.');
            void load();
            onInvoiceDeliveryStateChanged();
          }}
        />
      )}

      {pauseOpen && (
        <Modal
          title="Pausar recordatorios de la factura"
          description="Detiene temporalmente los recordatorios automáticos de pago para esta factura (RB-02, FR-61)."
          onClose={() => setPauseOpen(false)}
          closeDisabled={controlBusy}
          footer={
            <>
              <Button variant="secondary" onClick={() => setPauseOpen(false)} disabled={controlBusy}>
                Cancelar
              </Button>
              <Button type="submit" form="pause-reminders-form" busy={controlBusy} busyLabel="Procesando…" disabled={pauseDetalle.trim().length < 5}>
                Pausar recordatorios
              </Button>
            </>
          }
        >
          <form id="pause-reminders-form" onSubmit={(e) => void submitPause(e)} className="space-y-4">
            {controlError && <Alert tone="error" requestId={controlError.requestId}>{controlError.message}</Alert>}
            <Field label="Motivo de la pausa" hint="Mínimo 5 caracteres.">
              {(p) => (
                <textarea
                  {...p}
                  rows={3}
                  maxLength={300}
                  value={pauseDetalle}
                  onChange={(e) => setPauseDetalle(e.target.value)}
                  className={INPUT_CLASS}
                />
              )}
            </Field>
            <Field label="Fecha de revisión (opcional)">
              {(p) => <input {...p} type="date" value={pauseFechaRev} onChange={(e) => setPauseFechaRev(e.target.value)} className={INPUT_CLASS} />}
            </Field>
          </form>
        </Modal>
      )}

      {resumeOpen && (
        <Modal
          title="Reanudar recordatorios"
          description="Reactiva los recordatorios automáticos de esta factura dejando constancia en auditoría."
          onClose={() => setResumeOpen(false)}
          closeDisabled={controlBusy}
          footer={
            <>
              <Button variant="secondary" onClick={() => setResumeOpen(false)} disabled={controlBusy}>
                Cancelar
              </Button>
              <Button type="submit" form="resume-reminders-form" busy={controlBusy} busyLabel="Procesando…" disabled={resumeMotivo.trim().length < 3}>
                Reanudar recordatorios
              </Button>
            </>
          }
        >
          <form id="resume-reminders-form" onSubmit={(e) => void submitResume(e)} className="space-y-4">
            {controlError && <Alert tone="error" requestId={controlError.requestId}>{controlError.message}</Alert>}
            <Field label="Motivo de la reanudación" hint="Ej.: Correo corregido y entrega confirmada (mínimo 3 caracteres).">
              {(p) => (
                <textarea
                  {...p}
                  rows={3}
                  maxLength={300}
                  value={resumeMotivo}
                  onChange={(e) => setResumeMotivo(e.target.value)}
                  className={INPUT_CLASS}
                />
              )}
            </Field>
          </form>
        </Modal>
      )}
    </section>
  );
}
