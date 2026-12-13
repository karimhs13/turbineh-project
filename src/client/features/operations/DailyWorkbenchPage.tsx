import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { cents, formatMoney } from '../../../shared/money';
import type {
  CanalNotificacion,
  DestinatarioReglaAlerta,
  EstadoNotificacion,
  MotivoPausaComando,
  TipoCondicionAlerta,
} from '../../../shared/operations';
import type { PrioridadIncidencia } from '../../../shared/payments';
import type {
  AlertPreviewResponse,
  AlertRuleDto,
  ApprovalDeputyDto,
  ApprovalDto,
  ApprovalsListResponse,
  DailyWorkbenchResponse,
  NotificationDto,
  NotificationPreferenceDto,
  NotificationsListResponse,
  NotificationsSummaryResponse,
} from '../../../shared/schemas/operations';
import { ApiClientError } from '../../api/client';
import { listClients } from '../../api/clients';
import {
  approveApproval,
  createAlertRule,
  createApproval,
  createApprovalDeputy,
  evaluateAlertRules,
  getDailyWorkbench,
  getNotificationPreferences,
  getNotificationsSummary,
  listAlertRules,
  listApprovalDeputies,
  listApprovals,
  listNotifications,
  pauseRemindersCommand,
  previewAlertRule,
  reassignApproval,
  rejectApproval,
  revokeApprovalDeputy,
  undoCommand,
  updateAlertRule,
  updateNotificationPreferences,
  updateNotificationState,
} from '../../api/operations';
import { listUsers } from '../../api/users';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, EmptyState, formatUtcInstant, INPUT_CLASS, Modal, TableSkeleton } from '../../components/ui';
import { formatBusinessDate } from '../clients/clientUi';
import {
  ApprovalStateBadge,
  CANAL_NOTIFICACION_LABELS,
  DESTINATARIO_REGLA_LABELS,
  formatAlertThreshold,
  NotificationStateBadge,
  NotificationTypeBadge,
  notifyBadgeRefresh,
  PriorityBadge,
  TIPO_CONDICION_LABELS,
  TIPO_NOTIFICACION_LABELS,
  TIPO_OPERACION_LABELS,
} from './operationsUi';

type WorkbenchTab = 'resumen' | 'aprobaciones' | 'notificaciones' | 'alertas';

function toClientError(caught: unknown): ApiClientError {
  if (caught instanceof ApiClientError) return caught;
  return new ApiClientError({
    status: 0,
    code: 'NETWORK_ERROR',
    message: caught instanceof Error ? caught.message : 'Error inesperado.',
    requestId: null,
  });
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/* ================================================================================================
 * PÁGINA PRINCIPAL: MESA DE TRABAJO DIARIA (/trabajo-diario)
 * ============================================================================================== */

export default function DailyWorkbenchPage() {
  const { hasPermission } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const canReadAlertRules = hasPermission('alert_rules.read');

  const rawTab = searchParams.get('tab');
  const activeTab: WorkbenchTab =
    rawTab === 'aprobaciones' || rawTab === 'notificaciones' || (rawTab === 'alertas' && canReadAlertRules)
      ? rawTab
      : 'resumen';

  const setTab = (tab: WorkbenchTab) => {
    setSearchParams({ tab }, { replace: true });
  };

  const tabs: Array<{ id: WorkbenchTab; label: string }> = [
    { id: 'resumen', label: 'Resumen Operativo' },
    { id: 'aprobaciones', label: 'Aprobaciones y Suplentes' },
    { id: 'notificaciones', label: 'Notificaciones y Preferencias' },
    ...(canReadAlertRules ? [{ id: 'alertas' as const, label: 'Reglas de Alerta' }] : []),
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Trabajo Diario</h1>
          <p className="mt-1 text-sm text-slate-600">
            Mesa operativa unificada: vencimientos, impagos, fallos de entrega, conciliaciones, aprobaciones,
            notificaciones internas y alertas corporativas.
          </p>
        </div>
      </header>

      <nav aria-label="Secciones de Trabajo Diario" className="border-b border-slate-200">
        <div className="-mb-px flex flex-wrap gap-2">
          {tabs.map((tab) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTab(tab.id)}
                className={[
                  'border-b-2 px-4 py-2.5 text-sm font-medium transition-colors',
                  selected
                    ? 'border-brand-600 text-brand-700'
                    : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900',
                ].join(' ')}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>

      {activeTab === 'resumen' && <SummaryTab onSwitchTab={setTab} />}
      {activeTab === 'aprobaciones' && <ApprovalsTab />}
      {activeTab === 'notificaciones' && <NotificationsTab />}
      {activeTab === 'alertas' && canReadAlertRules && <AlertRulesTab />}
    </div>
  );
}

/* ================================================================================================
 * PESTAÑA 1: RESUMEN OPERATIVO (FR-66, NFR-41)
 * ============================================================================================== */

function SummaryTab({ onSwitchTab }: { onSwitchTab: (tab: WorkbenchTab) => void }) {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canPauseReminders = hasPermission('communications.pause_reminders');

  const [fecha, setFecha] = useState(todayIsoDate());
  const [data, setData] = useState<DailyWorkbenchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [pauseTarget, setPauseTarget] = useState<{ id: string; label: string } | null>(null);
  const [busyNotifId, setBusyNotifId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getDailyWorkbench(fecha));
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [fecha]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleQuickNotificationAction = async (n: NotificationDto) => {
    setBusyNotifId(n.id);
    try {
      const nextState: 'LEIDA' | 'ATENDIDA' = n.tipo === 'INFORMATIVA' ? 'LEIDA' : 'ATENDIDA';
      await updateNotificationState(n.id, { estado: nextState });
      notifyBadgeRefresh();
      toast.show(n.tipo === 'INFORMATIVA' ? 'Notificación marcada como leída.' : 'Alerta marcada como atendida.');
      await load();
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    } finally {
      setBusyNotifId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="workbench-date" className="text-sm font-medium text-slate-700">
            Fecha de operativa:
          </label>
          <input
            id="workbench-date"
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className={`${INPUT_CLASS} w-auto`}
          />
          {data !== null && (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              {data.esVistaGlobal ? 'Vista global · Administración' : 'Vista acotada · Mi cartera y delegaciones'}
            </span>
          )}
        </div>
        <Button variant="secondary" onClick={() => void load()} disabled={loading}>
          Actualizar mesa
        </Button>
      </div>

      {error !== null && (
        <Alert tone="error" requestId={error.requestId}>
          {error.message}
        </Alert>
      )}

      {loading && data === null ? (
        <TableSkeleton rows={6} />
      ) : data === null ? null : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Notificaciones pendientes"
              value={data.resumen.notificacionesPendientes}
              tone={data.resumen.notificacionesPendientes > 0 ? 'amber' : 'emerald'}
              onClick={() => onSwitchTab('notificaciones')}
            />
            <KpiCard
              label="Aprobaciones pendientes"
              value={data.resumen.aprobacionesPendientes}
              tone={data.resumen.aprobacionesPendientes > 0 ? 'amber' : 'emerald'}
              onClick={() => onSwitchTab('aprobaciones')}
            />
            <KpiCard
              label="Impagos / Vencimientos (7 d)"
              value={`${data.resumen.impagos} / ${data.resumen.vencimientosProximos}`}
              tone={data.resumen.impagos > 0 ? 'red' : 'slate'}
            />
            <KpiCard
              label="Conciliaciones / Fallos entrega"
              value={`${data.resumen.conciliacionesPendientes} / ${data.resumen.fallosEntrega}`}
              tone={data.resumen.conciliacionesPendientes + data.resumen.fallosEntrega > 0 ? 'amber' : 'emerald'}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Bloque 1: Alertas y notificaciones pendientes */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">Alertas y notificaciones prioritarias</h2>
                <button
                  type="button"
                  onClick={() => onSwitchTab('notificaciones')}
                  className="text-xs font-semibold text-brand-700 hover:underline"
                >
                  Ver todas →
                </button>
              </div>
              {data.alertasPendientes.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">Tu bandeja de notificaciones está al día.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.alertasPendientes.slice(0, 6).map((n) => (
                    <li key={n.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <NotificationTypeBadge tipo={n.tipo} />
                          <PriorityBadge prioridad={n.prioridad} />
                          {n.destinatarioTipo === 'BANDEJA_ADMINISTRACION' && (
                            <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-800 ring-1 ring-purple-200">
                              Bandeja Admin
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-medium text-slate-900">{n.titulo}</p>
                        <p className="text-xs text-slate-600">{n.mensaje}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {n.enlaceRuta && (
                          <Link
                            to={n.enlaceRuta}
                            className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-slate-50"
                          >
                            Abrir
                          </Link>
                        )}
                        <Button
                          variant="secondary"
                          className="px-2.5 py-1 text-xs"
                          busy={busyNotifId === n.id}
                          disabled={busyNotifId === n.id}
                          onClick={() => void handleQuickNotificationAction(n)}
                        >
                          {n.tipo === 'INFORMATIVA' ? 'Marcar leída' : 'Marcar atendida'}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Bloque 2: Aprobaciones pendientes */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">Aprobaciones pendientes</h2>
                <button
                  type="button"
                  onClick={() => onSwitchTab('aprobaciones')}
                  className="text-xs font-semibold text-brand-700 hover:underline"
                >
                  Gestionar bandeja →
                </button>
              </div>
              {data.aprobacionesPendientes.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">Sin aprobaciones pendientes.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.aprobacionesPendientes.slice(0, 6).map((a) => (
                    <li key={a.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">{a.titulo}</p>
                        <p className="text-xs text-slate-600">
                          {TIPO_OPERACION_LABELS[a.tipoOperacion]} · {a.clienteNombre} ·{' '}
                          <span className="font-semibold">{formatMoney(cents(a.importeCents), a.divisa)}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSwitchTab('aprobaciones')}
                        className="shrink-0 rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100"
                      >
                        {a.canResolve ? 'Revisar' : 'Ver estado'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Bloque 3: Vencimientos próximos e impagos */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="mb-3 text-base font-semibold text-slate-900">
                Vencimientos próximos (7 días) e Impagos
              </h2>
              {data.impagos.length === 0 && data.vencimientosProximos.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No hay impagos ni vencimientos en los próximos 7 días.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {[...data.impagos, ...data.vencimientosProximos].slice(0, 8).map((inv) => (
                    <li key={inv.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/facturacion/${inv.id}`}
                            className="font-mono text-sm font-semibold text-brand-700 hover:underline"
                          >
                            {inv.numeroFactura ?? inv.id.slice(0, 8)}
                          </Link>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              inv.estado === 'VENCIDA'
                                ? 'bg-red-50 text-red-800'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {inv.estado === 'VENCIDA' ? 'Vencida' : `Vence ${inv.fechaVencimiento ?? ''}`}
                          </span>
                          {inv.recordatoriosPausados && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                              Recordatorios pausados
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600">
                          {inv.clienteNombre} · Saldo:{' '}
                          <span className="font-semibold">
                            {formatMoney(cents(inv.saldoPendienteCents), inv.divisa)}
                          </span>
                        </p>
                      </div>
                      {canPauseReminders && !inv.recordatoriosPausados && (
                        <Button
                          variant="secondary"
                          className="shrink-0 px-2.5 py-1 text-xs"
                          onClick={() =>
                            setPauseTarget({
                              id: inv.id,
                              label: `${inv.numeroFactura ?? inv.id.slice(0, 8)} (${inv.clienteNombre})`,
                            })
                          }
                        >
                          Pausar recordatorios
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Bloque 4: Conciliaciones pendientes, fallos de entrega y revisiones */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="mb-3 text-base font-semibold text-slate-900">
                Conciliaciones, fallos de entrega y revisiones
              </h2>
              {data.conciliacionesPendientes.length === 0 &&
              data.fallosEntrega.length === 0 &&
              data.revisionesPendientes.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  No hay cobros ambiguos, fallos de entrega ni revisiones pendientes.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.conciliacionesPendientes.slice(0, 4).map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          Cobro {p.referenciaTransaccion} ({formatMoney(cents(p.importeCents), p.divisa)})
                        </p>
                        <p className="text-xs text-slate-600">
                          {p.tipoDiscrepancia ?? p.estado} · {p.enrutamientoAlerta}
                        </p>
                      </div>
                      <Link
                        to={`/cobros/${p.id}`}
                        className="shrink-0 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-slate-50"
                      >
                        Ir a conciliar
                      </Link>
                    </li>
                  ))}
                  {data.fallosEntrega.slice(0, 3).map((inv) => (
                    <li key={`del-${inv.id}`} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          Entrega {inv.estadoEntrega}: {inv.numeroFactura ?? inv.id.slice(0, 8)}
                        </p>
                        <p className="text-xs text-slate-600">{inv.clienteNombre}</p>
                      </div>
                      <Link
                        to={`/facturacion/${inv.id}`}
                        className="shrink-0 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-slate-50"
                      >
                        Revisar envío
                      </Link>
                    </li>
                  ))}
                  {data.revisionesPendientes.slice(0, 4).map((rev) => (
                    <li key={`${rev.kind}-${rev.id}`} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">{rev.titulo}</p>
                        <p className="truncate text-xs text-slate-600">
                          {rev.clienteNombre} · {rev.detalle}
                        </p>
                      </div>
                      <Link
                        to={rev.enlaceRuta}
                        className="shrink-0 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-slate-50"
                      >
                        Revisar
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}

      {pauseTarget !== null && (
        <PauseRemindersModal
          facturaId={pauseTarget.id}
          label={pauseTarget.label}
          onClose={() => setPauseTarget(null)}
          onDone={(commandId) => {
            setPauseTarget(null);
            void load();
            toast.show('Recordatorios pausados.', {
              onUndo: async () => {
                await undoCommand(commandId, { motivo: 'Reversión rápida desde Trabajo Diario (FR-42)' });
                toast.show('Pausa de recordatorios deshecha.');
                await load();
              },
            });
          }}
        />
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone,
  onClick,
}: {
  label: string;
  value: number | string;
  tone: 'amber' | 'emerald' | 'red' | 'slate';
  onClick?: () => void;
}) {
  const toneClasses = {
    amber: 'border-amber-200 bg-amber-50/50 text-amber-900',
    emerald: 'border-emerald-200 bg-emerald-50/50 text-emerald-900',
    red: 'border-red-200 bg-red-50/50 text-red-900',
    slate: 'border-slate-200 bg-white text-slate-900',
  };
  const body = (
    <div className={`rounded-xl border p-4 shadow-sm transition hover:shadow ${toneClasses[tone]}`}>
      <p className="text-xs font-medium uppercase tracking-wide opacity-80">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
    </div>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className="w-full text-left">
        {body}
      </button>
    );
  }
  return body;
}

function PauseRemindersModal({
  facturaId,
  label,
  onClose,
  onDone,
}: {
  facturaId: string;
  label: string;
  onClose: () => void;
  onDone: (commandId: string) => void;
}) {
  const [motivoPausa, setMotivoPausa] = useState<MotivoPausaComando>('INCIDENCIA');
  const [detalle, setDetalle] = useState('');
  const [fechaRevision, setFechaRevision] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (detalle.trim().length < 5) {
      setError('Indica un detalle de al menos 5 caracteres.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await pauseRemindersCommand({
        facturaId,
        motivoPausa,
        detalle: detalle.trim(),
        ...(fechaRevision ? { fechaRevision } : {}),
      });
      onDone(res.commandId);
    } catch (caught) {
      setError(toClientError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Pausar recordatorios — ${label}`} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <p className="text-xs text-slate-600">
          Acción reversible: tras aplicarla podrás pulsar «Deshacer» durante 24 horas (FR-42).
        </p>
        <div>
          <label className="block text-sm font-medium text-slate-700">Motivo de pausa</label>
          <select
            value={motivoPausa}
            onChange={(e) => setMotivoPausa(e.target.value as MotivoPausaComando)}
            className={`${INPUT_CLASS} mt-1`}
          >
            <option value="INCIDENCIA">Incidencia abierta</option>
            <option value="DISPUTA">Disputa comercial</option>
            <option value="SEGUIMIENTO_PAUSADO">Seguimiento pausado temporalmente</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">Detalle</label>
          <textarea
            rows={3}
            value={detalle}
            onChange={(e) => setDetalle(e.target.value)}
            className={`${INPUT_CLASS} mt-1`}
            placeholder="Describe el motivo de la pausa…"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">Fecha de revisión (opcional)</label>
          <input
            type="date"
            value={fechaRevision}
            onChange={(e) => setFechaRevision(e.target.value)}
            className={`${INPUT_CLASS} mt-1`}
          />
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" busy={busy} disabled={busy}>
            Pausar recordatorios
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ================================================================================================
 * PESTAÑA 2: APROBACIONES Y SUPLENTES (FR-33, FR-34, FR-42, RB-07, NFR-23)
 * ============================================================================================== */

function ApprovalsTab() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canResolve = hasPermission('approvals.resolve');
  const canReassign = hasPermission('approvals.reassign');

  const [data, setData] = useState<ApprovalsListResponse | null>(null);
  const [deputies, setDeputies] = useState<ApprovalDeputyDto[]>([]);
  const [adminUsers, setAdminUsers] = useState<Array<{ id: string; nombre: string; email: string }>>([]);
  const [clients, setClients] = useState<Array<{ id: string; nombre: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);

  const [estado, setEstado] = useState('PENDIENTE');
  const [tipoOperacion, setTipoOperacion] = useState('');

  const [approveTarget, setApproveTarget] = useState<ApprovalDto | null>(null);
  const [rejectTarget, setRejectTarget] = useState<ApprovalDto | null>(null);
  const [reassignTarget, setReassignTarget] = useState<ApprovalDto | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [deputyOpen, setDeputyOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [approvalsRes, deputiesRes] = await Promise.all([
        listApprovals({
          ...(estado ? { estado } : {}),
          ...(tipoOperacion ? { tipoOperacion } : {}),
          limit: 50,
          offset: 0,
        }),
        canReassign ? listApprovalDeputies() : Promise.resolve([]),
      ]);
      setData(approvalsRes);
      setDeputies(deputiesRes);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [canReassign, estado, tipoOperacion]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (canReassign) {
      listUsers({ page: 1, pageSize: 100 })
        .then((res) =>
          setAdminUsers(
            res.items
              .filter((u) => u.estadoCuenta === 'ACTIVA' && (u.rol === 'ADMINISTRADOR' || u.rol === 'SUPERADMINISTRADOR'))
              .map((u) => ({ id: u.id, nombre: u.nombre, email: u.email })),
          ),
        )
        .catch(() => setAdminUsers([]));
    }
    listClients({ page: 1, pageSize: 100 })
      .then((res) => setClients(res.items.map((c) => ({ id: c.id, nombre: c.nombre }))))
      .catch(() => setClients([]));
  }, [canReassign]);

  const handleRevokeDeputy = async (id: string) => {
    try {
      await revokeApprovalDeputy(id);
      toast.show('Suplencia revocada.');
      await load();
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            aria-label="Filtrar por estado de aprobación"
            value={estado}
            onChange={(e) => setEstado(e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">Todos los estados</option>
            <option value="PENDIENTE">Pendientes</option>
            <option value="APROBADA">Aprobadas</option>
            <option value="RECHAZADA">Rechazadas</option>
            <option value="CANCELADA">Canceladas</option>
          </select>
          <select
            aria-label="Filtrar por tipo de operación"
            value={tipoOperacion}
            onChange={(e) => setTipoOperacion(e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">Todos los tipos</option>
            {Object.entries(TIPO_OPERACION_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          {clients.length > 0 && (
            <Button variant="secondary" onClick={() => setCreateOpen(true)}>
              Nueva solicitud manual
            </Button>
          )}
          {canReassign && (
            <Button onClick={() => setDeputyOpen(true)}>Designar suplente</Button>
          )}
        </div>
      </div>

      {error !== null && (
        <Alert tone="error" requestId={error.requestId}>
          {error.message}
        </Alert>
      )}

      {loading && data === null ? (
        <TableSkeleton rows={5} />
      ) : data === null || data.items.length === 0 ? (
        <EmptyState
          title="Sin aprobaciones en esta vista"
          description="No existen solicitudes que coincidan con los filtros seleccionados."
        />
      ) : (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-sm">
          {data.items.map((item) => (
            <div key={item.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{item.titulo}</span>
                  <ApprovalStateBadge estado={item.estado} />
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                    {TIPO_OPERACION_LABELS[item.tipoOperacion]}
                  </span>
                  {item.resolvedViaDeputy && item.estado === 'PENDIENTE' && (
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-800 ring-1 ring-indigo-200">
                      Habilitado como suplente
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-700">
                  Cliente: <span className="font-medium">{item.clienteNombre}</span> · Importe:{' '}
                  <span className="font-semibold">{formatMoney(cents(item.importeCents), item.divisa)}</span>
                  {item.divisa !== item.monedaBaseSnapshot && (
                    <> ({formatMoney(cents(item.importeMonedaBaseCents), item.monedaBaseSnapshot)})</>
                  )}
                </p>
                <p className="text-xs text-slate-600">{item.motivo}</p>
                <p className="text-xs text-slate-500">
                  Solicitante: {item.solicitante.nombre} ({formatUtcInstant(item.fechaSolicitud).local})
                  {item.aprobadorAsignado ? ` · Aprobador asignado: ${item.aprobadorAsignado.nombre}` : ' · Sin aprobador asignado'}
                  {item.resueltoPor ? ` · Resuelto por ${item.resueltoPor.nombre}` : ''}
                </p>
                {item.comentariosResolucion && (
                  <p className="rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                    <span className="font-semibold">Comentarios del aprobador:</span> {item.comentariosResolucion}
                  </p>
                )}
                {item.blockedBySelfApproval && item.estado === 'PENDIENTE' && (
                  <p className="text-xs font-medium text-amber-800">
                    Autoaprobación bloqueada (RB-07): supera el umbral de autoaprobación; requiere otro aprobador.
                  </p>
                )}
              </div>

              {item.estado === 'PENDIENTE' && canResolve && (
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button
                    disabled={!item.canResolve}
                    onClick={() => setApproveTarget(item)}
                    className="px-3 py-1.5 text-xs"
                  >
                    Aprobar
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!item.canResolve && !item.blockedBySelfApproval}
                    onClick={() => setRejectTarget(item)}
                    className="px-3 py-1.5 text-xs"
                  >
                    Rechazar
                  </Button>
                  {canReassign && (
                    <Button
                      variant="secondary"
                      onClick={() => setReassignTarget(item)}
                      className="px-3 py-1.5 text-xs"
                    >
                      Reasignar
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {canReassign && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Suplentes temporales de aprobación (FR-34)</h2>
              <p className="text-xs text-slate-500">
                Permiten que otro Administrador o Superadministrador resuelva solicitudes durante ausencias del titular.
              </p>
            </div>
          </div>
          {deputies.length === 0 ? (
            <p className="py-4 text-center text-sm text-slate-500">No hay suplencias registradas.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {deputies.map((d) => (
                <div key={d.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-sm">
                    <p className="font-medium text-slate-900">
                      Titular: {d.titular.nombre} → Suplente: {d.suplente.nombre}
                      {d.vigenteHoy ? (
                        <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                          Vigente hoy
                        </span>
                      ) : !d.activa ? (
                        <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                          Revocada
                        </span>
                      ) : (
                        <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800">
                          Programada / expirada
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-600">
                      Del {formatBusinessDate(d.fechaInicio)} al {formatBusinessDate(d.fechaFin)} · {d.motivo}
                    </p>
                  </div>
                  {d.activa && (
                    <Button
                      variant="secondary"
                      className="shrink-0 px-3 py-1 text-xs"
                      onClick={() => void handleRevokeDeputy(d.id)}
                    >
                      Revocar
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {approveTarget && (
        <ApproveModal
          approval={approveTarget}
          onClose={() => setApproveTarget(null)}
          onDone={() => {
            setApproveTarget(null);
            notifyBadgeRefresh();
            toast.show('Solicitud aprobada correctamente.');
            void load();
          }}
        />
      )}

      {rejectTarget && (
        <RejectModal
          approval={rejectTarget}
          onClose={() => setRejectTarget(null)}
          onDone={() => {
            setRejectTarget(null);
            notifyBadgeRefresh();
            toast.show('Solicitud rechazada.');
            void load();
          }}
        />
      )}

      {reassignTarget && (
        <ReassignModal
          approval={reassignTarget}
          adminUsers={adminUsers}
          onClose={() => setReassignTarget(null)}
          onDone={(commandId) => {
            setReassignTarget(null);
            notifyBadgeRefresh();
            void load();
            toast.show('Solicitud reasignada correctamente.', {
              onUndo: async () => {
                await undoCommand(commandId, { motivo: 'Reversión de reasignación desde Trabajo Diario (FR-42)' });
                toast.show('Reasignación deshecha: aprobador original restaurado.');
                await load();
              },
            });
          }}
        />
      )}

      {createOpen && (
        <CreateManualApprovalModal
          clients={clients}
          adminUsers={adminUsers}
          onClose={() => setCreateOpen(false)}
          onDone={() => {
            setCreateOpen(false);
            notifyBadgeRefresh();
            toast.show('Solicitud de aprobación creada.');
            void load();
          }}
        />
      )}

      {deputyOpen && (
        <CreateDeputyModal
          adminUsers={adminUsers}
          onClose={() => setDeputyOpen(false)}
          onDone={() => {
            setDeputyOpen(false);
            toast.show('Suplente temporal designado.');
            void load();
          }}
        />
      )}
    </div>
  );
}

function ApproveModal({
  approval,
  onClose,
  onDone,
}: {
  approval: ApprovalDto;
  onClose: () => void;
  onDone: () => void;
}) {
  const [comentarios, setComentarios] = useState('');
  const [confirmIrreversible, setConfirmIrreversible] = useState(!approval.requiresExplicitConfirmation);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (approval.requiresExplicitConfirmation && !confirmIrreversible) {
      setError('Debes confirmar explícitamente esta operación irreversible (FR-42).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await approveApproval(
        approval.id,
        {
          version: approval.version,
          ...(comentarios.trim() ? { comentariosResolucion: comentarios.trim() } : {}),
          confirmarIrreversible: confirmIrreversible,
        },
        crypto.randomUUID(),
      );
      onDone();
    } catch (caught) {
      setError(toClientError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Aprobar solicitud" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          <p className="font-semibold text-slate-900">{approval.titulo}</p>
          <p className="mt-1">
            {approval.clienteNombre} · {formatMoney(cents(approval.importeCents), approval.divisa)}
          </p>
        </div>

        {approval.requiresExplicitConfirmation && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="font-semibold">Acción legal/económica irreversible (FR-42)</p>
            <p className="mt-1">
              Al aprobar esta operación se aplicará inmediatamente su efecto contable o documental y no podrá
              deshacerse.
            </p>
            <label className="mt-2 flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={confirmIrreversible}
                onChange={(e) => setConfirmIrreversible(e.target.checked)}
              />
              Confirmo explícitamente la aprobación irreversible
            </label>
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-slate-700">Comentarios de resolución (opcional)</label>
          <textarea
            rows={3}
            value={comentarios}
            onChange={(e) => setComentarios(e.target.value)}
            className={`${INPUT_CLASS} mt-1`}
            placeholder="Observaciones visibles para el solicitante…"
          />
        </div>

        {error && <Alert tone="error">{error}</Alert>}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" busy={busy} disabled={busy || (approval.requiresExplicitConfirmation && !confirmIrreversible)}>
            Confirmar aprobación
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RejectModal({
  approval,
  onClose,
  onDone,
}: {
  approval: ApprovalDto;
  onClose: () => void;
  onDone: () => void;
}) {
  const [comentarios, setComentarios] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (comentarios.trim().length < 5) {
      setError('El motivo de rechazo debe tener al menos 5 caracteres.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await rejectApproval(
        approval.id,
        { version: approval.version, comentariosResolucion: comentarios.trim() },
        crypto.randomUUID(),
      );
      onDone();
    } catch (caught) {
      setError(toClientError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Rechazar solicitud" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <p className="text-xs text-slate-600">{approval.titulo}</p>
        <div>
          <label className="block text-sm font-medium text-slate-700">Motivo del rechazo (obligatorio)</label>
          <textarea
            rows={3}
            value={comentarios}
            onChange={(e) => setComentarios(e.target.value)}
            className={`${INPUT_CLASS} mt-1`}
            placeholder="Indica al solicitante por qué se rechaza…"
          />
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" variant="danger" busy={busy} disabled={busy}>
            Rechazar solicitud
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ReassignModal({
  approval,
  adminUsers,
  onClose,
  onDone,
}: {
  approval: ApprovalDto;
  adminUsers: Array<{ id: string; nombre: string; email: string }>;
  onClose: () => void;
  onDone: (commandId: string) => void;
}) {
  const [nuevoAprobadorId, setNuevoAprobadorId] = useState(
    adminUsers.find((u) => u.id !== approval.aprobadorAsignado?.id)?.id ?? '',
  );
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!nuevoAprobadorId) {
      setError('Selecciona un nuevo aprobador.');
      return;
    }
    if (motivo.trim().length < 5) {
      setError('El motivo de reasignación debe tener al menos 5 caracteres.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await reassignApproval(approval.id, {
        version: approval.version,
        nuevoAprobadorUsuarioId: nuevoAprobadorId,
        motivo: motivo.trim(),
      });
      onDone(res.commandId);
    } catch (caught) {
      setError(toClientError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Reasignar aprobación (FR-34)" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <p className="text-xs text-slate-600">
          Acción reversible: se registrará en auditoría (NFR-23) y podrás pulsar «Deshacer» desde el aviso.
        </p>
        <div>
          <label className="block text-sm font-medium text-slate-700">Nuevo aprobador (Admin / Superadmin)</label>
          <select
            value={nuevoAprobadorId}
            onChange={(e) => setNuevoAprobadorId(e.target.value)}
            className={`${INPUT_CLASS} mt-1`}
          >
            <option value="">Seleccionar aprobador…</option>
            {adminUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nombre} ({u.email})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">Motivo de la reasignación</label>
          <textarea
            rows={3}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            className={`${INPUT_CLASS} mt-1`}
            placeholder="Ej. Ausencia del aprobador principal…"
          />
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" busy={busy} disabled={busy}>
            Reasignar
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function CreateManualApprovalModal({
  clients,
  adminUsers,
  onClose,
  onDone,
}: {
  clients: Array<{ id: string; nombre: string }>;
  adminUsers: Array<{ id: string; nombre: string; email: string }>;
  onClose: () => void;
  onDone: () => void;
}) {
  const [clienteId, setClienteId] = useState(clients[0]?.id ?? '');
  const [titulo, setTitulo] = useState('');
  const [motivo, setMotivo] = useState('');
  const [importeEuros, setImporteEuros] = useState('150.00');
  const [aprobadorId, setAprobadorId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const numeric = Math.round(Number(importeEuros.replace(',', '.')) * 100);
    if (!Number.isFinite(numeric) || numeric < 0) {
      setError('Introduce un importe válido.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createApproval({
        tipoOperacion: 'REGULARIZACION_MANUAL',
        entidadTipo: 'CLIENTE',
        entidadId: clienteId,
        clienteId,
        titulo: titulo.trim(),
        motivo: motivo.trim(),
        importeCents: numeric,
        divisa: 'EUR',
        ...(aprobadorId ? { aprobadorAsignadoUsuarioId: aprobadorId } : {}),
      });
      onDone();
    } catch (caught) {
      setError(toClientError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Nueva solicitud de regularización manual" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700">Cliente</label>
          <select value={clienteId} onChange={(e) => setClienteId(e.target.value)} className={`${INPUT_CLASS} mt-1`}>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">Título</label>
          <input
            type="text"
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            className={`${INPUT_CLASS} mt-1`}
            placeholder="Ej. Regularización comercial Q4"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">Importe (EUR)</label>
          <input
            type="text"
            value={importeEuros}
            onChange={(e) => setImporteEuros(e.target.value)}
            className={`${INPUT_CLASS} mt-1`}
          />
        </div>
        {adminUsers.length > 0 && (
          <div>
            <label className="block text-sm font-medium text-slate-700">Aprobador asignado (opcional)</label>
            <select value={aprobadorId} onChange={(e) => setAprobadorId(e.target.value)} className={`${INPUT_CLASS} mt-1`}>
              <option value="">Sin asignar (bandeja general de Administración)</option>
              {adminUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre} ({u.email})
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="block text-sm font-medium text-slate-700">Motivo</label>
          <textarea
            rows={3}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            className={`${INPUT_CLASS} mt-1`}
          />
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" busy={busy} disabled={busy}>
            Enviar solicitud
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function CreateDeputyModal({
  adminUsers,
  onClose,
  onDone,
}: {
  adminUsers: Array<{ id: string; nombre: string; email: string }>;
  onClose: () => void;
  onDone: () => void;
}) {
  const [titularId, setTitularId] = useState(adminUsers[0]?.id ?? '');
  const [suplenteId, setSuplenteId] = useState(adminUsers[1]?.id ?? '');
  const [fechaInicio, setFechaInicio] = useState(todayIsoDate());
  const [fechaFin, setFechaFin] = useState(todayIsoDate());
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createApprovalDeputy({
        titularUsuarioId: titularId,
        suplenteUsuarioId: suplenteId,
        fechaInicio,
        fechaFin,
        motivo: motivo.trim(),
      });
      onDone();
    } catch (caught) {
      setError(toClientError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Designar suplente temporal de aprobación" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-slate-700">Aprobador titular</label>
            <select value={titularId} onChange={(e) => setTitularId(e.target.value)} className={`${INPUT_CLASS} mt-1`}>
              {adminUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Suplente</label>
            <select value={suplenteId} onChange={(e) => setSuplenteId(e.target.value)} className={`${INPUT_CLASS} mt-1`}>
              {adminUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-slate-700">Fecha inicio</label>
            <input type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Fecha fin</label>
            <input type="date" value={fechaFin} onChange={(e) => setFechaFin(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">Motivo</label>
          <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={`${INPUT_CLASS} mt-1`} placeholder="Vacaciones / ausencia temporal…" />
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" busy={busy} disabled={busy}>
            Guardar suplencia
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ================================================================================================
 * PESTAÑA 3: NOTIFICACIONES Y PREFERENCIAS (FR-27, FR-65, NFR-40, RB-25, Q-09)
 * ============================================================================================== */

function NotificationsTab() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canReadAdminInbox = hasPermission('notifications.read_admin');

  const [list, setList] = useState<NotificationsListResponse | null>(null);
  const [summary, setSummary] = useState<NotificationsSummaryResponse | null>(null);
  const [prefs, setPrefs] = useState<NotificationPreferenceDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);

  const [bandeja, setBandeja] = useState(canReadAdminInbox ? 'TODAS' : 'PROPIA');
  const [tipo, setTipo] = useState('');
  const [prioridad, setPrioridad] = useState('');
  const [estado, setEstado] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [listRes, summaryRes, prefsRes] = await Promise.all([
        listNotifications({
          bandeja,
          ...(tipo ? { tipo } : {}),
          ...(prioridad ? { prioridad } : {}),
          ...(estado ? { estado } : {}),
          limit: 50,
          offset: 0,
        }),
        getNotificationsSummary(),
        getNotificationPreferences(),
      ]);
      setList(listRes);
      setSummary(summaryRes);
      setPrefs(prefsRes);
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, [bandeja, estado, prioridad, tipo]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeState = async (id: string, next: EstadoNotificacion) => {
    if (next === 'PENDIENTE') return;
    setBusyId(id);
    try {
      await updateNotificationState(id, { estado: next });
      notifyBadgeRefresh();
      toast.show(`Notificación marcada como ${next.toLowerCase()}.`);
      await load();
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const savePreferences = async () => {
    setSavingPrefs(true);
    try {
      const updated = await updateNotificationPreferences({
        preferencias: prefs.map((p) => ({
          tipoNotificacion: p.tipoNotificacion,
          canal: p.canal,
          silenciada: p.tipoNotificacion === 'INFORMATIVA' ? p.silenciada : false,
        })),
      });
      setPrefs(updated);
      toast.show('Preferencias de notificación guardadas.');
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        <select aria-label="Bandeja" value={bandeja} onChange={(e) => setBandeja(e.target.value)} className={INPUT_CLASS}>
          <option value="PROPIA">Mi bandeja personal</option>
          {canReadAdminInbox && <option value="ADMINISTRACION">Bandeja Administración (Q-09)</option>}
          {canReadAdminInbox && <option value="TODAS">Todas (propia + administración)</option>}
        </select>
        <select aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className={INPUT_CLASS}>
          <option value="">Todos los tipos</option>
          <option value="INFORMATIVA">Informativa</option>
          <option value="ALERTA">Alerta</option>
          <option value="INCIDENCIA">Incidencia</option>
        </select>
        <select aria-label="Prioridad" value={prioridad} onChange={(e) => setPrioridad(e.target.value)} className={INPUT_CLASS}>
          <option value="">Todas las prioridades</option>
          <option value="ALTA">Alta</option>
          <option value="MEDIA">Media</option>
          <option value="BAJA">Baja</option>
        </select>
        <select aria-label="Estado" value={estado} onChange={(e) => setEstado(e.target.value)} className={INPUT_CLASS}>
          <option value="">Todos los estados</option>
          <option value="PENDIENTE">Pendiente</option>
          <option value="LEIDA">Leída</option>
          <option value="ATENDIDA">Atendida</option>
          <option value="RESUELTA">Resuelta</option>
        </select>
      </div>

      {error !== null && (
        <Alert tone="error" requestId={error.requestId}>
          {error.message}
        </Alert>
      )}

      {loading && list === null ? (
        <TableSkeleton rows={5} />
      ) : list === null || list.items.length === 0 ? (
        <EmptyState
          title="Tu bandeja de notificaciones está al día"
          description="No hay notificaciones que coincidan con los filtros seleccionados."
        />
      ) : (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-sm">
          {list.items.map((n) => (
            <div key={n.id} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <NotificationTypeBadge tipo={n.tipo} />
                  <PriorityBadge prioridad={n.prioridad} />
                  <NotificationStateBadge estado={n.estado} requiereAccion={n.requiereAccion} />
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                    {CANAL_NOTIFICACION_LABELS[n.canal]}
                  </span>
                  {n.destinatarioTipo === 'BANDEJA_ADMINISTRACION' && (
                    <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-800 ring-1 ring-purple-200">
                      Bandeja Administración (Q-09)
                    </span>
                  )}
                </div>
                <p className="text-sm font-semibold text-slate-900">{n.titulo}</p>
                <p className="text-xs text-slate-700">{n.mensaje}</p>
                <p className="text-xs text-slate-500">
                  {formatUtcInstant(n.createdAt).local}
                  {n.clienteNombre ? ` · Cliente: ${n.clienteNombre}` : ''}
                  {n.atendidaPor ? ` · Atendida por ${n.atendidaPor.nombre}` : ''}
                  {n.resueltaPor ? ` · Resuelta por ${n.resueltaPor.nombre}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {n.enlaceRuta && (
                  <Link
                    to={n.enlaceRuta}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-slate-50"
                  >
                    Abrir
                  </Link>
                )}
                {n.estado === 'PENDIENTE' && (
                  <Button
                    variant="secondary"
                    className="px-3 py-1.5 text-xs"
                    busy={busyId === n.id}
                    disabled={busyId === n.id}
                    onClick={() => void changeState(n.id, 'LEIDA')}
                  >
                    Marcar leída
                  </Button>
                )}
                {n.tipo !== 'INFORMATIVA' && (n.estado === 'PENDIENTE' || n.estado === 'LEIDA') && (
                  <Button
                    variant="secondary"
                    className="px-3 py-1.5 text-xs"
                    busy={busyId === n.id}
                    disabled={busyId === n.id}
                    onClick={() => void changeState(n.id, 'ATENDIDA')}
                  >
                    Marcar atendida
                  </Button>
                )}
                {n.estado !== 'RESUELTA' && (
                  <Button
                    className="px-3 py-1.5 text-xs"
                    busy={busyId === n.id}
                    disabled={busyId === n.id}
                    onClick={() => void changeState(n.id, 'RESUELTA')}
                  >
                    Marcar resuelta
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Preferencias personales y Resumen Diario (FR-27, NFR-40) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Preferencias de notificación (FR-27, NFR-40)</h2>
          <p className="mt-1 text-xs text-slate-500">
            Elige recepción en tiempo real o agrupada en resumen diario. Las alertas e incidencias nunca pueden
            silenciarse.
          </p>
          <div className="mt-4 space-y-3">
            {prefs.map((p, idx) => (
              <div
                key={p.tipoNotificacion}
                className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {TIPO_NOTIFICACION_LABELS[p.tipoNotificacion]}
                  </p>
                  {p.puedeSilenciar ? (
                    <label className="mt-1 inline-flex items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={p.silenciada}
                        onChange={(e) =>
                          setPrefs((curr) =>
                            curr.map((item, i) => (i === idx ? { ...item, silenciada: e.target.checked } : item)),
                          )
                        }
                      />
                      Silenciar informativas
                    </label>
                  ) : (
                    <p className="text-xs text-slate-500">Obligatoria (no silenciable)</p>
                  )}
                </div>
                <select
                  aria-label={`Canal para ${p.tipoNotificacion}`}
                  value={p.canal}
                  onChange={(e) =>
                    setPrefs((curr) =>
                      curr.map((item, i) =>
                        i === idx ? { ...item, canal: e.target.value as CanalNotificacion } : item,
                      ),
                    )
                  }
                  className={`${INPUT_CLASS} sm:w-44`}
                >
                  <option value="TIEMPO_REAL">Tiempo real</option>
                  <option value="RESUMEN_DIARIO">Resumen diario</option>
                </select>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end">
            <Button onClick={() => void savePreferences()} busy={savingPrefs} disabled={savingPrefs}>
              Guardar preferencias
            </Button>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Resumen diario consolidado (NFR-40)</h2>
          <p className="mt-1 text-xs text-slate-500">
            Notificaciones agrupadas en canal «Resumen diario» pendientes de revisión.
          </p>
          {summary === null || summary.resumenDiario.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No tienes notificaciones pendientes en tu resumen diario.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {summary.resumenDiario.map((n) => (
                <li key={n.id} className="py-2.5 text-sm">
                  <div className="flex items-center gap-2">
                    <NotificationTypeBadge tipo={n.tipo} />
                    <span className="font-medium text-slate-900">{n.titulo}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">{n.mensaje}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/* ================================================================================================
 * PESTAÑA 4: REGLAS DE ALERTA CORPORATIVA (FR-26, FR-79, NFR-19, A-13, PATRÓN STRATEGY)
 * ============================================================================================== */

function AlertRulesTab() {
  const toast = useToast();
  const [rules, setRules] = useState<AlertRuleDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [editRule, setEditRule] = useState<AlertRuleDto | 'new' | null>(null);
  const [previewResult, setPreviewResult] = useState<{ title: string; result: AlertPreviewResponse } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRules(await listAlertRules());
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleEvaluateNow = async () => {
    setEvaluating(true);
    try {
      const res = await evaluateAlertRules({});
      notifyBadgeRefresh();
      toast.show(
        `Evaluadas ${res.reglasEvaluadas} reglas: ${res.notificacionesCreadas} alertas nuevas (${res.duplicadasOmitidas} duplicadas omitidas).`,
      );
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    } finally {
      setEvaluating(false);
    }
  };

  const handlePreviewExisting = async (rule: AlertRuleDto) => {
    try {
      const res = await previewAlertRule({
        reglaId: rule.id,
        nombre: rule.nombre,
        tipoCondicion: rule.tipoCondicion,
        umbralValor: rule.umbralValor,
        parametros: rule.parametros,
        prioridad: rule.prioridad,
        canalDefecto: rule.canalDefecto,
        destinatarioTipo: rule.destinatarioTipo,
      });
      setPreviewResult({ title: rule.nombre, result: res });
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    }
  };

  const handleToggleActive = async (rule: AlertRuleDto) => {
    try {
      await updateAlertRule(rule.id, { version: rule.version, activa: !rule.activa });
      toast.show(rule.activa ? 'Regla desactivada.' : 'Regla activada.');
      await load();
    } catch (caught) {
      toast.show(toClientError(caught).message, { tone: 'error' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Motor determinista de reglas de alerta (NFR-19)</h2>
          <p className="text-xs text-slate-500">
            Estrategias cerradas parametrizables (Desviación porcentual A-13, Vencimiento próximo y Fallo operativo),
            con previsualización sin persistir (FR-79).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void handleEvaluateNow()} busy={evaluating} disabled={evaluating}>
            Evaluar ahora
          </Button>
          <Button onClick={() => setEditRule('new')}>Nueva regla</Button>
        </div>
      </div>

      {error !== null && (
        <Alert tone="error" requestId={error.requestId}>
          {error.message}
        </Alert>
      )}

      {loading && rules.length === 0 ? (
        <TableSkeleton rows={4} />
      ) : rules.length === 0 ? (
        <EmptyState title="No hay reglas de alerta configuradas" description="Crea la primera regla corporativa." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {rules.map((rule) => (
            <div key={rule.id} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-slate-500">{rule.codigo}</span>
                  <div className="flex items-center gap-1.5">
                    <PriorityBadge prioridad={rule.prioridad} />
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        rule.activa ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {rule.activa ? 'Activa' : 'Inactiva'}
                    </span>
                  </div>
                </div>
                <h3 className="text-sm font-semibold text-slate-900">{rule.nombre}</h3>
                <p className="text-xs text-slate-600">{rule.descripcion}</p>
                <dl className="space-y-1 pt-2 text-xs text-slate-600">
                  <div>
                    <span className="font-medium text-slate-800">Estrategia:</span>{' '}
                    {TIPO_CONDICION_LABELS[rule.tipoCondicion]}
                  </div>
                  <div>
                    <span className="font-medium text-slate-800">Umbral:</span>{' '}
                    {formatAlertThreshold(rule.tipoCondicion, rule.umbralValor)}
                  </div>
                  <div>
                    <span className="font-medium text-slate-800">Destinatario:</span>{' '}
                    {DESTINATARIO_REGLA_LABELS[rule.destinatarioTipo]}
                  </div>
                </dl>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <Button
                  variant="secondary"
                  className="px-2.5 py-1 text-xs"
                  onClick={() => void handlePreviewExisting(rule)}
                >
                  Previsualizar impactos
                </Button>
                <Button
                  variant="secondary"
                  className="px-2.5 py-1 text-xs"
                  onClick={() => setEditRule(rule)}
                >
                  Editar
                </Button>
                <Button
                  variant="secondary"
                  className="px-2.5 py-1 text-xs"
                  onClick={() => void handleToggleActive(rule)}
                >
                  {rule.activa ? 'Desactivar' : 'Activar'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {previewResult && (
        <Modal
          title={`Previsualización en seco (FR-79) — ${previewResult.title}`}
          onClose={() => setPreviewResult(null)}
        >
          <div className="space-y-3">
            <p className="text-xs text-slate-600">
              Fecha evaluada: <span className="font-semibold">{previewResult.result.fechaNegocio}</span> · Coincidencias
              detectadas sin persistir notificaciones:{' '}
              <span className="font-semibold">{previewResult.result.totalCoincidencias}</span>
            </p>
            {previewResult.result.coincidencias.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
                Ningún registro cumple actualmente el umbral de esta regla.
              </p>
            ) : (
              <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                {previewResult.result.coincidencias.map((m) => (
                  <li key={m.claveDeduplicacion} className="p-3 text-xs">
                    <p className="font-semibold text-slate-900">{m.titulo}</p>
                    <p className="mt-0.5 text-slate-600">{m.mensaje}</p>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => setPreviewResult(null)}>
                Cerrar
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {editRule !== null && (
        <AlertRuleFormModal
          rule={editRule === 'new' ? null : editRule}
          onClose={() => setEditRule(null)}
          onSaved={() => {
            setEditRule(null);
            toast.show(editRule === 'new' ? 'Regla de alerta creada.' : 'Regla de alerta actualizada.');
            void load();
          }}
        />
      )}
    </div>
  );
}

function AlertRuleFormModal({
  rule,
  onClose,
  onSaved,
}: {
  rule: AlertRuleDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [codigo, setCodigo] = useState(rule?.codigo ?? '');
  const [nombre, setNombre] = useState(rule?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(rule?.descripcion ?? '');
  const [tipoCondicion, setTipoCondicion] = useState<TipoCondicionAlerta>(rule?.tipoCondicion ?? 'DESVIACION_PORCENTUAL');
  const [umbralValor, setUmbralValor] = useState(String(rule?.umbralValor ?? 3000));
  const [prioridad, setPrioridad] = useState<PrioridadIncidencia>(rule?.prioridad ?? 'MEDIA');
  const [canalDefecto, setCanalDefecto] = useState<CanalNotificacion>(rule?.canalDefecto ?? 'TIEMPO_REAL');
  const [destinatarioTipo, setDestinatarioTipo] = useState<DestinatarioReglaAlerta>(
    rule?.destinatarioTipo ?? 'RESPONSABLE_CARTERA',
  );
  const [activa, setActiva] = useState(rule?.activa ?? true);
  const [preview, setPreview] = useState<AlertPreviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedUmbral = useMemo(() => Number.parseInt(umbralValor, 10), [umbralValor]);

  const handlePreview = async () => {
    if (!Number.isInteger(parsedUmbral) || parsedUmbral <= 0) {
      setError('Introduce un umbral entero positivo.');
      return;
    }
    setPreviewBusy(true);
    setError(null);
    try {
      const res = await previewAlertRule({
        ...(rule ? { reglaId: rule.id } : {}),
        nombre: nombre.trim() || 'Previsualización',
        tipoCondicion,
        umbralValor: parsedUmbral,
        parametros: {},
        prioridad,
        canalDefecto,
        destinatarioTipo,
      });
      setPreview(res);
    } catch (caught) {
      setError(toClientError(caught).message);
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (rule === null) {
        await createAlertRule({
          codigo: codigo.trim().toUpperCase(),
          nombre: nombre.trim(),
          descripcion: descripcion.trim(),
          tipoCondicion,
          umbralValor: parsedUmbral,
          parametros: {},
          prioridad,
          canalDefecto,
          destinatarioTipo,
          activa,
        });
      } else {
        await updateAlertRule(rule.id, {
          version: rule.version,
          nombre: nombre.trim(),
          descripcion: descripcion.trim(),
          umbralValor: parsedUmbral,
          prioridad,
          canalDefecto,
          destinatarioTipo,
          activa,
        });
      }
      onSaved();
    } catch (caught) {
      setError(toClientError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={rule ? `Editar regla ${rule.codigo}` : 'Nueva regla de alerta corporativa'} onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        {rule === null && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Código único</label>
              <input
                type="text"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                placeholder="ALERT_CUSTOM_01"
                className={`${INPUT_CLASS} mt-1`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Estrategia (NFR-19)</label>
              <select
                value={tipoCondicion}
                onChange={(e) => setTipoCondicion(e.target.value as TipoCondicionAlerta)}
                className={`${INPUT_CLASS} mt-1`}
              >
                <option value="DESVIACION_PORCENTUAL">Desviación porcentual (bps)</option>
                <option value="VENCIMIENTO_PROXIMO">Vencimiento próximo (días)</option>
                <option value="FALLO_OPERATIVO">Fallo operativo (recuento)</option>
              </select>
            </div>
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-700">Nombre</label>
          <input type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700">Descripción</label>
          <textarea rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              {tipoCondicion === 'DESVIACION_PORCENTUAL'
                ? 'Umbral (bps, 3000=30%)'
                : tipoCondicion === 'VENCIMIENTO_PROXIMO'
                  ? 'Umbral (días)'
                  : 'Mínimo fallos'}
            </label>
            <input type="number" value={umbralValor} onChange={(e) => setUmbralValor(e.target.value)} className={`${INPUT_CLASS} mt-1`} />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Prioridad</label>
            <select value={prioridad} onChange={(e) => setPrioridad(e.target.value as PrioridadIncidencia)} className={`${INPUT_CLASS} mt-1`}>
              <option value="ALTA">Alta</option>
              <option value="MEDIA">Media</option>
              <option value="BAJA">Baja</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Canal por defecto</label>
            <select value={canalDefecto} onChange={(e) => setCanalDefecto(e.target.value as CanalNotificacion)} className={`${INPUT_CLASS} mt-1`}>
              <option value="TIEMPO_REAL">Tiempo real</option>
              <option value="RESUMEN_DIARIO">Resumen diario</option>
            </select>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-700">Destinatario</label>
            <select
              value={destinatarioTipo}
              onChange={(e) => setDestinatarioTipo(e.target.value as DestinatarioReglaAlerta)}
              className={`${INPUT_CLASS} mt-1`}
            >
              <option value="RESPONSABLE_CARTERA">Responsable de cartera</option>
              <option value="BANDEJA_ADMINISTRACION">Bandeja Administración</option>
              <option value="AMBOS">Ambos</option>
            </select>
          </div>
          <label className="flex items-center gap-2 pt-5 text-sm text-slate-700">
            <input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} />
            Regla activa
          </label>
        </div>

        {preview !== null && (
          <div className="rounded-lg border border-brand-200 bg-brand-50/50 p-3 text-xs text-slate-700">
            <p className="font-semibold text-brand-900">
              Previsualización ({preview.fechaNegocio}): {preview.totalCoincidencias} coincidencia(s) sin persistir.
            </p>
            {preview.coincidencias.slice(0, 3).map((m) => (
              <p key={m.claveDeduplicacion} className="mt-1 truncate">
                • {m.titulo}
              </p>
            ))}
          </div>
        )}

        {error && <Alert tone="error">{error}</Alert>}

        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <Button variant="secondary" onClick={() => void handlePreview()} busy={previewBusy} disabled={previewBusy || busy}>
            Previsualizar impactos
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button type="submit" busy={busy} disabled={busy}>
              Guardar regla
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
