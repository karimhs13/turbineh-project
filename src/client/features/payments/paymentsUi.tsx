import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ALLOWED_INCIDENT_TRANSITIONS } from '../../../domain/payments/incident-rules';
import { cents, formatMoney } from '../../../shared/money';
import type {
  EnrutamientoAlertaCobro,
  EstadoCobro,
  EstadoConciliacion,
  EstadoExpedienteIncobrable,
  EstadoIncidencia,
  OrigenIncidencia,
  OrigenPago,
  PrioridadIncidencia,
  TipoDiscrepancia,
} from '../../../shared/payments';
import type { BillingConfigPublic } from '../../../shared/schemas/billing-catalog';
import type { InvoiceDetail } from '../../../shared/schemas/invoices';
import type {
  BadDebtCaseDto,
  IncidentDto,
  InvoicePaymentSummaryDto,
  ReconciliationDto,
} from '../../../shared/schemas/payments';
import { toClientError, type ApiClientError } from '../../api/client';
import {
  approveBadDebtCase,
  createBadDebtCase,
  createIncident,
  getInvoicePaymentSummary,
  rejectBadDebtCase,
  resolveIncident,
  revertPaymentReconciliation,
  toggleIncidentRemindersPause,
  updateIncident,
} from '../../api/payments';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, Field, formatUtcInstant, INPUT_CLASS, Modal } from '../../components/ui';
import { formatBusinessDate } from '../clients/clientUi';

export function formatPaymentMoney(amountCents: number, currency: string): string {
  return formatMoney(cents(amountCents), currency);
}

/* ------------------------------------------------------------------------------------------------
 * Badges del Módulo 5
 * ---------------------------------------------------------------------------------------------- */

const PAYMENT_STATE_STYLES: Readonly<Record<EstadoCobro, { label: string; className: string }>> = {
  PENDIENTE: { label: 'Pendiente', className: 'bg-slate-100 text-slate-700 ring-slate-200' },
  PROCESADO: { label: 'Procesado parcial', className: 'bg-sky-50 text-sky-700 ring-sky-200' },
  CONCILIADO: { label: 'Conciliado', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  CON_DISCREPANCIA: { label: 'Con discrepancia', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
};

export function PaymentStateBadge({ estado }: { estado: EstadoCobro }) {
  const s = PAYMENT_STATE_STYLES[estado];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${s.className}`}>{s.label}</span>;
}

const ORIGIN_LABELS: Readonly<Record<OrigenPago, string>> = {
  BANK_TRANSFER: 'Transferencia bancaria',
  PAYMENT_GATEWAY: 'Pasarela simulada',
};

export function PaymentOriginBadge({ origen }: { origen: OrigenPago }) {
  return (
    <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
      {ORIGIN_LABELS[origen]}
    </span>
  );
}

const DISCREPANCY_STYLES: Readonly<Record<TipoDiscrepancia, { label: string; className: string }>> = {
  PAGO_INFERIOR: { label: 'Pago parcial', className: 'bg-orange-50 text-orange-800 ring-orange-200' },
  PAGO_SUPERIOR: { label: 'Sobrepago', className: 'bg-rose-50 text-rose-700 ring-rose-200' },
  REFERENCIA_AMBIGUA: { label: 'Referencia ambigua', className: 'bg-violet-50 text-violet-700 ring-violet-200' },
};

export function DiscrepancyBadge({ tipo, resuelta }: { tipo: TipoDiscrepancia; resuelta?: boolean }) {
  const s = DISCREPANCY_STYLES[tipo];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${resuelta ? 'bg-slate-100 text-slate-600 ring-slate-200 line-through' : s.className}`}>
      {s.label}
    </span>
  );
}

export function RoutingBadge({ enrutamiento }: { enrutamiento: EnrutamientoAlertaCobro }) {
  if (enrutamiento === 'NINGUNO') return null;
  if (enrutamiento === 'BANDEJA_ADMINISTRACION') {
    return (
      <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
        Bandeja Administración (Q-09)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200">
      Responsable Cartera (Q-09)
    </span>
  );
}

const REC_STATE_STYLES: Readonly<Record<EstadoConciliacion, { label: string; className: string }>> = {
  ACTIVA: { label: 'Activa', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  REVERTIDA: { label: 'Revertida', className: 'bg-red-50 text-red-700 ring-red-200' },
  DESVINCULADA: { label: 'Desvinculada', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
};

export function ReconciliationStateBadge({ estado }: { estado: EstadoConciliacion }) {
  const s = REC_STATE_STYLES[estado];
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${s.className}`}>{s.label}</span>;
}

const INCIDENT_STATE_STYLES: Readonly<Record<EstadoIncidencia, { label: string; className: string }>> = {
  ABIERTA: { label: 'Abierta', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  EN_REVISION: { label: 'En revisión', className: 'bg-sky-50 text-sky-700 ring-sky-200' },
  RESUELTA: { label: 'Resuelta', className: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  CERRADA: { label: 'Cerrada', className: 'bg-slate-100 text-slate-600 ring-slate-200' },
};

const PATCHABLE_INCIDENT_STATES: readonly ('ABIERTA' | 'EN_REVISION' | 'CERRADA')[] = ['ABIERTA', 'EN_REVISION', 'CERRADA'];

export function IncidentStateBadge({ estado }: { estado: EstadoIncidencia }) {
  const s = INCIDENT_STATE_STYLES[estado];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${s.className}`}>{s.label}</span>;
}

const PRIORITY_STYLES: Readonly<Record<PrioridadIncidencia, { label: string; className: string }>> = {
  BAJA: { label: 'Baja', className: 'bg-slate-100 text-slate-600' },
  MEDIA: { label: 'Media', className: 'bg-amber-50 text-amber-800' },
  ALTA: { label: 'Alta', className: 'bg-red-50 text-red-700' },
};

export function IncidentPriorityBadge({ prioridad }: { prioridad: PrioridadIncidencia }) {
  const s = PRIORITY_STYLES[prioridad];
  return <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold ${s.className}`}>{s.label}</span>;
}

const INCIDENT_ORIGIN_LABELS: Readonly<Record<OrigenIncidencia, string>> = {
  MANUAL: 'Manual',
  DISCREPANCIA_COBRO: 'Discrepancia cobro',
  REBOTE_EMAIL: 'Rebote email',
  BATCH_ERROR: 'Error batch',
};

export function IncidentOriginBadge({ origen }: { origen: OrigenIncidencia }) {
  return (
    <span className="inline-flex items-center rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
      {INCIDENT_ORIGIN_LABELS[origen]}
    </span>
  );
}

const BAD_DEBT_STYLES: Readonly<Record<EstadoExpedienteIncobrable, { label: string; className: string }>> = {
  PENDIENTE: { label: 'Pendiente de aprobación', className: 'bg-amber-50 text-amber-800 ring-amber-200' },
  APROBADO: { label: 'Aprobado (Incobrable)', className: 'bg-rose-50 text-rose-700 ring-rose-200' },
  RECHAZADO: { label: 'Rechazado', className: 'bg-slate-100 text-slate-600 ring-slate-200' },
};

export function BadDebtStateBadge({ estado }: { estado: EstadoExpedienteIncobrable }) {
  const s = BAD_DEBT_STYLES[estado];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${s.className}`}>{s.label}</span>;
}

export function isBadDebtSelfApprovalBlocked(
  item: BadDebtCaseDto,
  userId: string | undefined,
  config: BillingConfigPublic | null,
): boolean {
  if (!userId || !config || item.solicitadoPor.id !== userId) return false;
  return item.importeMonedaBaseCents > config.umbralAutoaprobacionCents;
}

/* ------------------------------------------------------------------------------------------------
 * Modales reutilizables
 * ---------------------------------------------------------------------------------------------- */

export function RevertReconciliationModal({
  reconciliation,
  onClose,
  onDone,
}: {
  reconciliation: ReconciliationDto;
  onClose: () => void;
  onDone: () => void;
}) {
  const [accion, setAccion] = useState<'REVERTIDA' | 'DESVINCULADA'>('REVERTIDA');
  const [motivo, setMotivo] = useState('');
  const [confirmado, setConfirmado] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const onSubmit = async () => {
    if (motivo.trim().length < 5 || !confirmado) return;
    setBusy(true);
    setError(null);
    try {
      await revertPaymentReconciliation(
        reconciliation.id,
        { accion, motivo: motivo.trim() },
        crypto.randomUUID(),
      );
      onDone();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Revertir / desvincular conciliación"
      description="El registro permanecerá inmutable en el historial con el motivo, autor y fecha (NFR-39). La factura recuperará el saldo pendiente y dejará de estar PAGADA si procedía."
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            busy={busy}
            busyLabel="Revirtiendo…"
            disabled={motivo.trim().length < 5 || !confirmado}
            onClick={() => void onSubmit()}
          >
            Confirmar reversión
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <p>
            <strong>Factura:</strong> {reconciliation.facturaNumero ?? reconciliation.facturaId}
          </p>
          <p>
            <strong>Importe imputado:</strong> {formatPaymentMoney(reconciliation.importeImputadoCents, reconciliation.divisa)}
          </p>
          <p>
            <strong>Movimiento:</strong> <span className="font-mono text-xs">{reconciliation.eventoReferenciaTransaccion}</span>
          </p>
        </div>
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <Field label="Tipo de operación">
          {(props) => (
            <select
              {...props}
              className={INPUT_CLASS}
              value={accion}
              onChange={(e) => setAccion(e.target.value as 'REVERTIDA' | 'DESVINCULADA')}
              disabled={busy}
            >
              <option value="REVERTIDA">Revertir conciliación</option>
              <option value="DESVINCULADA">Desvincular cobro de la factura</option>
            </select>
          )}
        </Field>
        <Field label="Motivo obligatorio (mínimo 5 caracteres)">
          {(props) => (
            <textarea
              {...props}
              rows={3}
              className={INPUT_CLASS}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej.: Transferencia imputada por error a factura distinta…"
              disabled={busy}
            />
          )}
        </Field>
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={confirmado}
            onChange={(e) => setConfirmado(e.target.checked)}
            disabled={busy}
            className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-700"
          />
          <span>Confirmo que deseo revertir esta conciliación y reabrir el saldo pendiente de la factura (FR-42, NFR-39).</span>
        </label>
      </div>
    </Modal>
  );
}

export function CreateIncidentModal({
  defaultClienteId,
  defaultClienteNombre,
  defaultFacturaId,
  defaultFacturaNumero,
  clients,
  onClose,
  onCreated,
}: {
  defaultClienteId?: string;
  defaultClienteNombre?: string;
  defaultFacturaId?: string;
  defaultFacturaNumero?: string | null;
  clients?: ReadonlyArray<{ id: string; nombre: string }>;
  onClose: () => void;
  onCreated: (inc: IncidentDto) => void;
}) {
  const { hasPermission } = useAuth();
  const canPause = hasPermission('communications.pause_reminders');
  const [clienteId, setClienteId] = useState(defaultClienteId ?? clients?.[0]?.id ?? '');
  const [titulo, setTitulo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [prioridad, setPrioridad] = useState<PrioridadIncidencia>('MEDIA');
  const [fechaRevision, setFechaRevision] = useState('');
  const [pausarRecordatorios, setPausarRecordatorios] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const valid =
    clienteId.length > 0 &&
    titulo.trim().length >= 3 &&
    motivo.trim().length >= 5 &&
    descripcion.trim().length >= 5;

  const onSubmit = async () => {
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createIncident({
        clienteId,
        facturaId: defaultFacturaId ?? null,
        titulo: titulo.trim(),
        motivo: motivo.trim(),
        descripcion: descripcion.trim(),
        prioridad,
        fechaRevision: fechaRevision.trim().length > 0 ? fechaRevision.trim() : null,
        pausarRecordatorios: canPause && defaultFacturaId !== undefined ? pausarRecordatorios : false,
      });
      onCreated(created);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Nueva incidencia de facturación"
      description={
        defaultFacturaNumero
          ? `Asociada a la factura ${defaultFacturaNumero} (${defaultClienteNombre ?? ''}).`
          : 'Registre una disputa o incidencia operativa asociada a un cliente o factura (FR-61, FR-83).'
      }
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button busy={busy} busyLabel="Guardando…" disabled={!valid} onClick={() => void onSubmit()}>
            Crear incidencia
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        {defaultClienteId === undefined && clients !== undefined && (
          <Field label="Cliente">
            {(props) => (
              <select
                {...props}
                className={INPUT_CLASS}
                value={clienteId}
                onChange={(e) => setClienteId(e.target.value)}
                disabled={busy}
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label="Título">
          {(props) => (
            <input
              {...props}
              className={INPUT_CLASS}
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ej.: Disputa en horas facturadas"
              disabled={busy}
            />
          )}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Prioridad">
            {(props) => (
              <select
                {...props}
                className={INPUT_CLASS}
                value={prioridad}
                onChange={(e) => setPrioridad(e.target.value as PrioridadIncidencia)}
                disabled={busy}
              >
                <option value="BAJA">Baja</option>
                <option value="MEDIA">Media</option>
                <option value="ALTA">Alta</option>
              </select>
            )}
          </Field>
          <Field label="Fecha de revisión (opcional)">
            {(props) => (
              <input
                {...props}
                type="date"
                className={INPUT_CLASS}
                value={fechaRevision}
                onChange={(e) => setFechaRevision(e.target.value)}
                disabled={busy}
              />
            )}
          </Field>
        </div>
        <Field label="Motivo">
          {(props) => (
            <input
              {...props}
              className={INPUT_CLASS}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Motivo conciso de apertura (mínimo 5 caracteres)"
              disabled={busy}
            />
          )}
        </Field>
        <Field label="Descripción detallada">
          {(props) => (
            <textarea
              {...props}
              rows={3}
              className={INPUT_CLASS}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Detalle de la incidencia o disputa…"
              disabled={busy}
            />
          )}
        </Field>
        {defaultFacturaId !== undefined && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={pausarRecordatorios}
                onChange={(e) => setPausarRecordatorios(e.target.checked)}
                disabled={busy || !canPause}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-700"
              />
              <span>
                <strong>Pausar recordatorios automáticos</strong> de esta factura (sin alterar su saldo pendiente, FR-61).
                {!canPause && <span className="block text-xs text-amber-700">Solo un Administrador puede pausar recordatorios (RB-02).</span>}
              </span>
            </label>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function IncidentManageModal({
  incident,
  onClose,
  onUpdated,
}: {
  incident: IncidentDto;
  onClose: () => void;
  onUpdated: (inc: IncidentDto) => void;
}) {
  const { hasPermission } = useAuth();
  const canPause = hasPermission('communications.pause_reminders');
  const [mode, setMode] = useState<'edit' | 'resolve' | 'pause'>('edit');
  // Solo se ofrecen los destinos permitidos por la matriz de dominio y editables por PATCH
  // (RESUELTA únicamente se alcanza desde «Resolver», con resolución obligatoria).
  const estadoTargets = PATCHABLE_INCIDENT_STATES.filter((e) => ALLOWED_INCIDENT_TRANSITIONS[incident.estado].includes(e));
  const [estado, setEstado] = useState<EstadoIncidencia>(incident.estado);
  const [prioridad, setPrioridad] = useState<PrioridadIncidencia>(incident.prioridad);
  const [fechaRevision, setFechaRevision] = useState(incident.fechaRevision ?? '');
  const [resolucion, setResolucion] = useState(incident.resolucion ?? '');
  const [cerrarDirectamente, setCerrarDirectamente] = useState(false);
  const [reanudarRecordatorios, setReanudarRecordatorios] = useState(incident.recordatoriosPausados && canPause);
  const [motivoPausa, setMotivoPausa] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const onSaveEdit = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await updateIncident(incident.id, {
        version: incident.version,
        ...(estado !== incident.estado && estado !== 'RESUELTA' ? { estado } : {}),
        prioridad,
        fechaRevision: fechaRevision.trim().length > 0 ? fechaRevision.trim() : null,
      });
      onUpdated(updated);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  const onResolve = async () => {
    if (resolucion.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await resolveIncident(incident.id, {
        version: incident.version,
        resolucion: resolucion.trim(),
        cerrarDirectamente,
        reanudarRecordatorios: canPause ? reanudarRecordatorios : false,
      });
      onUpdated(updated);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  const onTogglePause = async () => {
    if (motivoPausa.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await toggleIncidentRemindersPause(incident.id, {
        version: incident.version,
        pausar: !incident.recordatoriosPausados,
        motivo: motivoPausa.trim(),
        fechaRevision: fechaRevision.trim().length > 0 ? fechaRevision.trim() : null,
      });
      onUpdated(updated);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Incidencia: ${incident.titulo}`}
      description={`${incident.clienteNombre}${incident.facturaNumero ? ` · ${incident.facturaNumero}` : ''}`}
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cerrar
          </Button>
          {mode === 'edit' && (
            <Button busy={busy} busyLabel="Guardando…" onClick={() => void onSaveEdit()}>
              Guardar cambios
            </Button>
          )}
          {mode === 'resolve' && (
            <Button busy={busy} busyLabel="Resolviendo…" disabled={resolucion.trim().length < 5} onClick={() => void onResolve()}>
              Resolver incidencia
            </Button>
          )}
          {mode === 'pause' && (
            <Button busy={busy} busyLabel="Actualizando…" disabled={motivoPausa.trim().length < 5} onClick={() => void onTogglePause()}>
              {incident.recordatoriosPausados ? 'Reanudar recordatorios' : 'Pausar recordatorios'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          <Button variant={mode === 'edit' ? 'primary' : 'secondary'} className="px-3 py-1.5 text-xs" onClick={() => setMode('edit')}>
            Editar estado
          </Button>
          {(incident.estado === 'ABIERTA' || incident.estado === 'EN_REVISION') && (
            <Button variant={mode === 'resolve' ? 'primary' : 'secondary'} className="px-3 py-1.5 text-xs" onClick={() => setMode('resolve')}>
              Resolver
            </Button>
          )}
          {incident.facturaId !== null && canPause && (
            <Button variant={mode === 'pause' ? 'primary' : 'secondary'} className="px-3 py-1.5 text-xs" onClick={() => setMode('pause')}>
              {incident.recordatoriosPausados ? 'Reanudar recordatorios' : 'Pausar recordatorios'}
            </Button>
          )}
        </div>

        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          <p className="font-semibold text-slate-900">Motivo: {incident.motivo}</p>
          <p className="mt-1">{incident.descripcion}</p>
        </div>

        {mode === 'edit' && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Estado"
                hint={
                  incident.estado === 'ABIERTA' || incident.estado === 'EN_REVISION'
                    ? 'Para cerrar la incidencia use «Resolver»: el cierre exige registrar una resolución.'
                    : undefined
                }
              >
                {(props) => (
                  <select
                    {...props}
                    className={INPUT_CLASS}
                    value={estado}
                    onChange={(e) => setEstado(e.target.value as EstadoIncidencia)}
                    disabled={busy}
                  >
                    <option value={incident.estado}>{INCIDENT_STATE_STYLES[incident.estado].label} (actual)</option>
                    {estadoTargets.map((target) => (
                      <option key={target} value={target}>
                        {INCIDENT_STATE_STYLES[target].label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Prioridad">
                {(props) => (
                  <select
                    {...props}
                    className={INPUT_CLASS}
                    value={prioridad}
                    onChange={(e) => setPrioridad(e.target.value as PrioridadIncidencia)}
                    disabled={busy}
                  >
                    <option value="BAJA">Baja</option>
                    <option value="MEDIA">Media</option>
                    <option value="ALTA">Alta</option>
                  </select>
                )}
              </Field>
            </div>
            <Field label="Fecha de revisión">
              {(props) => (
                <input
                  {...props}
                  type="date"
                  className={INPUT_CLASS}
                  value={fechaRevision}
                  onChange={(e) => setFechaRevision(e.target.value)}
                  disabled={busy}
                />
              )}
            </Field>
          </div>
        )}

        {mode === 'resolve' && (
          <div className="space-y-3">
            <Field label="Resolución (mínimo 5 caracteres)">
              {(props) => (
                <textarea
                  {...props}
                  rows={3}
                  className={INPUT_CLASS}
                  value={resolucion}
                  onChange={(e) => setResolucion(e.target.value)}
                  placeholder="Explique cómo se resolvió la incidencia…"
                  disabled={busy}
                />
              )}
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={cerrarDirectamente}
                onChange={(e) => setCerrarDirectamente(e.target.checked)}
                disabled={busy}
                className="h-4 w-4 rounded border-slate-300 text-brand-700"
              />
              Cerrar definitivamente al resolver
            </label>
            {incident.recordatoriosPausados && incident.facturaId !== null && (
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={reanudarRecordatorios}
                  onChange={(e) => setReanudarRecordatorios(e.target.checked)}
                  disabled={busy || !canPause}
                  className="h-4 w-4 rounded border-slate-300 text-brand-700"
                />
                Reanudar recordatorios automáticos de la factura {!canPause ? '(solo Administrador, RB-02)' : ''}
              </label>
            )}
          </div>
        )}

        {mode === 'pause' && (
          <div className="space-y-3">
            <Field label={incident.recordatoriosPausados ? 'Motivo de reanudación' : 'Motivo de pausa de recordatorios'}>
              {(props) => (
                <textarea
                  {...props}
                  rows={3}
                  className={INPUT_CLASS}
                  value={motivoPausa}
                  onChange={(e) => setMotivoPausa(e.target.value)}
                  placeholder="Indique el motivo auditado (mínimo 5 caracteres)…"
                  disabled={busy}
                />
              )}
            </Field>
            {!incident.recordatoriosPausados && (
              <Field label="Fecha de revisión (opcional)">
                {(props) => (
                  <input
                    {...props}
                    type="date"
                    className={INPUT_CLASS}
                    value={fechaRevision}
                    onChange={(e) => setFechaRevision(e.target.value)}
                    disabled={busy}
                  />
                )}
              </Field>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function RequestBadDebtModal({
  invoice,
  onClose,
  onCreated,
}: {
  invoice: InvoiceDetail;
  onClose: () => void;
  onCreated: (badDebtCase: BadDebtCaseDto) => void;
}) {
  const [justificacion, setJustificacion] = useState('');
  const [documentacion, setDocumentacion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const onSubmit = async () => {
    if (justificacion.trim().length < 15) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createBadDebtCase({
        facturaId: invoice.id,
        justificacion: justificacion.trim(),
        documentacion: documentacion.trim().length > 0 ? documentacion.trim() : null,
      });
      onCreated(created);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Solicitar declaración de deuda incobrable"
      description="Se abrirá un expediente en estado PENDIENTE que deberá aprobar un Administrador (FR-62, RB-22). Nunca equivale a marcar la factura como PAGADA."
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            busy={busy}
            busyLabel="Enviando solicitud…"
            disabled={justificacion.trim().length < 15}
            onClick={() => void onSubmit()}
          >
            Solicitar expediente
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <p>
            <strong>Factura:</strong> <span className="font-mono">{invoice.numeroFactura}</span> ({invoice.clienteNombre})
          </p>
          <p>
            <strong>Saldo incobrable a declarar:</strong> {formatPaymentMoney(invoice.saldoPendienteCents, invoice.divisa)}
          </p>
        </div>
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <Field label="Justificación formal (mínimo 15 caracteres)">
          {(props) => (
            <textarea
              {...props}
              rows={4}
              className={INPUT_CLASS}
              value={justificacion}
              onChange={(e) => setJustificacion(e.target.value)}
              placeholder="Ej.: Insolvencia declarada en procedimiento concursal tras agotar reclamaciones…"
              disabled={busy}
            />
          )}
        </Field>
        <Field label="Referencia documental de soporte (opcional)">
          {(props) => (
            <input
              {...props}
              className={INPUT_CLASS}
              value={documentacion}
              onChange={(e) => setDocumentacion(e.target.value)}
              placeholder="Ej.: Burofax #2026-114 / Auto concursal adjunto en ficha"
              disabled={busy}
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}

export function ApproveBadDebtModal({
  item,
  rb07Blocked,
  onClose,
  onDone,
}: {
  item: BadDebtCaseDto;
  rb07Blocked: boolean;
  onClose: () => void;
  onDone: (updated: BadDebtCaseDto) => void;
}) {
  const [comentarios, setComentarios] = useState('');
  const [confirmado, setConfirmado] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const onSubmit = async () => {
    if (!confirmado || rb07Blocked) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await approveBadDebtCase(
        item.id,
        {
          version: item.version,
          comentariosResolucion: comentarios.trim().length > 0 ? comentarios.trim() : null,
          confirmacionIrreversible: true,
        },
        crypto.randomUUID(),
      );
      onDone(updated);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Aprobar y declarar deuda incobrable"
      description="Acción contable irreversible (FR-42, FR-62, FR-81). La factura pasará a estado INCOBRABLE conservando su saldo pendiente."
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            busy={busy}
            busyLabel="Declarando incobrable…"
            disabled={!confirmado || rb07Blocked}
            onClick={() => void onSubmit()}
          >
            Confirmar declaración incobrable
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <p>
            <strong>Factura:</strong> <span className="font-mono">{item.facturaNumero ?? item.facturaId}</span> — {item.clienteNombre}
          </p>
          <p>
            <strong>Importe incobrable:</strong> {formatPaymentMoney(item.importeIncobrableCents, item.divisa)}
          </p>
          <p className="mt-1 text-xs text-slate-600">{item.justificacion}</p>
        </div>
        {rb07Blocked && (
          <Alert tone="warning" title="Autoaprobación bloqueada (RB-07)">
            Usted solicitó este expediente y su importe en moneda base supera el umbral de autoaprobación configurado. Debe aprobarlo otro Administrador.
          </Alert>
        )}
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <Field label="Comentarios de resolución (opcional)">
          {(props) => (
            <textarea
              {...props}
              rows={3}
              className={INPUT_CLASS}
              value={comentarios}
              onChange={(e) => setComentarios(e.target.value)}
              placeholder="Ej.: Verificada documentación concursal y reclamaciones previas."
              disabled={busy || rb07Blocked}
            />
          )}
        </Field>
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={confirmado}
            onChange={(e) => setConfirmado(e.target.checked)}
            disabled={busy || rb07Blocked}
            className="mt-1 h-4 w-4 rounded border-slate-300 text-red-600"
          />
          <span>Confirmo de forma explícita que esta declaración de deuda incobrable es definitiva e irreversible (FR-42, FR-81).</span>
        </label>
      </div>
    </Modal>
  );
}

export function RejectBadDebtModal({
  item,
  onClose,
  onDone,
}: {
  item: BadDebtCaseDto;
  onClose: () => void;
  onDone: (updated: BadDebtCaseDto) => void;
}) {
  const [comentarios, setComentarios] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const onSubmit = async () => {
    if (comentarios.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await rejectBadDebtCase(item.id, {
        version: item.version,
        comentariosResolucion: comentarios.trim(),
      });
      onDone(updated);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Rechazar expediente de incobrable"
      description="El expediente pasará a RECHAZADO y la factura conservará su estado actual."
      onClose={onClose}
      closeDisabled={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            busy={busy}
            busyLabel="Rechazando…"
            disabled={comentarios.trim().length < 5}
            onClick={() => void onSubmit()}
          >
            Rechazar expediente
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <Field label="Motivo del rechazo (mínimo 5 caracteres)">
          {(props) => (
            <textarea
              {...props}
              rows={3}
              className={INPUT_CLASS}
              value={comentarios}
              onChange={(e) => setComentarios(e.target.value)}
              placeholder="Ej.: Falta acreditar el último requerimiento de pago…"
              disabled={busy}
            />
          )}
        </Field>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Tarjetas integradas en InvoiceDetailPage (/facturacion/:id)
 * ---------------------------------------------------------------------------------------------- */

export function InvoicePaymentsCard({
  invoice,
  config,
  onInvoiceChanged,
}: {
  invoice: InvoiceDetail;
  config: BillingConfigPublic | null;
  onInvoiceChanged: () => void;
}) {
  const { hasPermission, user } = useAuth();
  const toast = useToast();
  const [summary, setSummary] = useState<InvoicePaymentSummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [revertTarget, setRevertTarget] = useState<ReconciliationDto | null>(null);
  const [createIncidentOpen, setCreateIncidentOpen] = useState(false);
  const [manageIncident, setManageIncident] = useState<IncidentDto | null>(null);
  const [requestBadDebtOpen, setRequestBadDebtOpen] = useState(false);
  const [approveTarget, setApproveTarget] = useState<BadDebtCaseDto | null>(null);
  const [rejectTarget, setRejectTarget] = useState<BadDebtCaseDto | null>(null);

  const canRead = hasPermission('payments.read');
  const canRevert = hasPermission('payments.revert');
  const canManageIncidents = hasPermission('incidents.manage');
  const canRequestBadDebt = hasPermission('bad_debt.request');
  const canApproveBadDebt = hasPermission('bad_debt.approve');

  const load = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setError(null);
    try {
      setSummary(await getInvoicePaymentSummary(invoice.id));
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [canRead, invoice.id]);

  useEffect(() => {
    void load();
  }, [load, invoice.version, invoice.estado, invoice.saldoPendienteCents]);

  if (!canRead) return null;

  const hasActiveBadDebt = (summary?.expedientesIncobrables ?? []).some(
    (e) => e.estado === 'PENDIENTE' || e.estado === 'APROBADO',
  );
  const canRequestBadDebtNow =
    canRequestBadDebt &&
    (invoice.estado === 'EMITIDA' || invoice.estado === 'VENCIDA') &&
    invoice.saldoPendienteCents > 0 &&
    !hasActiveBadDebt;

  return (
    <div className="space-y-6">
      {/* 1. Cobros y conciliaciones */}
      <section aria-label="Cobros y conciliaciones" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Cobros y conciliaciones</h2>
            <p className="text-xs text-slate-500">Justificante de cobro verificado (NFR-31) e historial inmutable de reversiones (NFR-39).</p>
          </div>
          {canRequestBadDebtNow && (
            <Button variant="secondary" className="text-rose-700" onClick={() => setRequestBadDebtOpen(true)}>
              Solicitar declaración de incobrable
            </Button>
          )}
        </div>

        {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}

        {loading && summary === null ? (
          <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
        ) : summary !== null ? (
          <>
            <dl className="mb-4 grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-slate-500">Total factura</dt>
                <dd className="font-semibold tabular-nums text-slate-900">{formatPaymentMoney(summary.importeTotalCents, summary.divisa)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Total cobrado (activo)</dt>
                <dd className="font-semibold tabular-nums text-emerald-700">{formatPaymentMoney(summary.totalCobradoActivoCents, summary.divisa)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Saldo pendiente</dt>
                <dd className="font-semibold tabular-nums text-slate-900">{formatPaymentMoney(summary.saldoPendienteCents, summary.divisa)}</dd>
              </div>
            </dl>

            {summary.conciliaciones.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-center text-sm text-slate-500">
                No hay cobros conciliados sobre esta factura.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {summary.conciliaciones.map((rec) => (
                  <li key={rec.id} className="space-y-1.5 py-3 text-sm">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link to={`/cobros/${rec.eventoCobroId}`} className="font-mono font-semibold text-brand-700 hover:underline">
                            {rec.eventoReferenciaTransaccion}
                          </Link>
                          <ReconciliationStateBadge estado={rec.estado} />
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                            {rec.tipoConciliacion === 'AUTOMATICA' ? 'Automática' : 'Manual'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-700">
                          Justificante: {rec.reglaOrigen} · Fecha: {formatBusinessDate(rec.fechaConciliacion)}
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
                            Revertir
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {/* Expedientes incobrables vinculados */}
            {summary.expedientesIncobrables.length > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Expedientes de deuda incobrable (FR-62)
                </h3>
                <ul className="divide-y divide-slate-100">
                  {summary.expedientesIncobrables.map((exp) => {
                    const rb07 = isBadDebtSelfApprovalBlocked(exp, user?.id, config);
                    return (
                      <li key={exp.id} className="space-y-2 py-2.5 text-sm">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <BadDebtStateBadge estado={exp.estado} />
                              <span className="text-xs text-slate-500">
                                Solicitado el {formatBusinessDate(exp.fechaSolicitud)} por {exp.solicitadoPor.nombre}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-700">{exp.justificacion}</p>
                            {exp.comentariosResolucion && (
                              <p className="mt-0.5 text-xs text-slate-500">Resolución: {exp.comentariosResolucion}</p>
                            )}
                          </div>
                          <div className="shrink-0 font-semibold tabular-nums text-rose-700">
                            {formatPaymentMoney(exp.importeIncobrableCents, exp.divisa)}
                          </div>
                        </div>
                        {exp.estado === 'PENDIENTE' && canApproveBadDebt && (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              variant="danger"
                              className="px-3 py-1.5 text-xs"
                              disabled={rb07}
                              title={rb07 ? 'RB-07: supera umbral de autoaprobación' : undefined}
                              onClick={() => setApproveTarget(exp)}
                            >
                              Aprobar y declarar incobrable
                            </Button>
                            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setRejectTarget(exp)}>
                              Rechazar
                            </Button>
                            {rb07 && (
                              <span className="text-xs font-medium text-amber-700">
                                RB-07: debe aprobarlo otro Administrador.
                              </span>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </>
        ) : null}
      </section>

      {/* 2. Incidencias asociadas */}
      <section aria-label="Incidencias asociadas" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Incidencias asociadas</h2>
            <p className="text-xs text-slate-500">Disputas, discrepancias de cobro y pausas de recordatorios (FR-61, FR-83).</p>
          </div>
          {canManageIncidents && (
            <Button variant="secondary" onClick={() => setCreateIncidentOpen(true)}>
              Nueva incidencia
            </Button>
          )}
        </div>

        {summary === null || summary.incidencias.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-center text-sm text-slate-500">
            No hay incidencias registradas para esta factura.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {summary.incidencias.map((inc) => (
              <li key={inc.id} className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-900">{inc.titulo}</span>
                    <IncidentStateBadge estado={inc.estado} />
                    <IncidentPriorityBadge prioridad={inc.prioridad} />
                    <IncidentOriginBadge origen={inc.origen} />
                    {inc.recordatoriosPausados && (
                      <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                        Recordatorios pausados
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">{inc.motivo}</p>
                  <p className="text-xs text-slate-500">
                    Abierta el {formatBusinessDate(inc.fechaApertura)}
                    {inc.fechaRevision ? ` · Revisión: ${formatBusinessDate(inc.fechaRevision)}` : ''}
                  </p>
                </div>
                {canManageIncidents && (
                  <Button variant="secondary" className="shrink-0 px-3 py-1.5 text-xs" onClick={() => setManageIncident(inc)}>
                    Gestionar
                  </Button>
                )}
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
            toast.show('Conciliación revertida y saldo pendiente restaurado.');
            void load();
            onInvoiceChanged();
          }}
        />
      )}
      {createIncidentOpen && (
        <CreateIncidentModal
          defaultClienteId={invoice.clienteId}
          defaultClienteNombre={invoice.clienteNombre}
          defaultFacturaId={invoice.id}
          defaultFacturaNumero={invoice.numeroFactura}
          onClose={() => setCreateIncidentOpen(false)}
          onCreated={() => {
            setCreateIncidentOpen(false);
            toast.show('Incidencia creada correctamente.');
            void load();
            onInvoiceChanged();
          }}
        />
      )}
      {manageIncident !== null && (
        <IncidentManageModal
          incident={manageIncident}
          onClose={() => setManageIncident(null)}
          onUpdated={() => {
            setManageIncident(null);
            toast.show('Incidencia actualizada.');
            void load();
            onInvoiceChanged();
          }}
        />
      )}
      {requestBadDebtOpen && (
        <RequestBadDebtModal
          invoice={invoice}
          onClose={() => setRequestBadDebtOpen(false)}
          onCreated={() => {
            setRequestBadDebtOpen(false);
            toast.show('Expediente de deuda incobrable solicitado (pendiente de aprobación).');
            void load();
          }}
        />
      )}
      {approveTarget !== null && (
        <ApproveBadDebtModal
          item={approveTarget}
          rb07Blocked={isBadDebtSelfApprovalBlocked(approveTarget, user?.id, config)}
          onClose={() => setApproveTarget(null)}
          onDone={() => {
            setApproveTarget(null);
            toast.show('Factura declarada como INCOBRABLE.');
            void load();
            onInvoiceChanged();
          }}
        />
      )}
      {rejectTarget !== null && (
        <RejectBadDebtModal
          item={rejectTarget}
          onClose={() => setRejectTarget(null)}
          onDone={() => {
            setRejectTarget(null);
            toast.show('Expediente de incobrable rechazado.');
            void load();
          }}
        />
      )}
    </div>
  );
}
