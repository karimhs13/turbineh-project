import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { TipoProcesoBatch } from '../../../shared/batch';
import { parseUtcIso, toBusinessDate } from '../../../shared/datetime';
import {
  addCents,
  applyBasisPoints,
  basisPoints,
  cents,
  formatMoney,
  multiplyCentsByRatio,
  parseDecimalToCents,
} from '../../../shared/money';
import type { ConnectorHealthStats, SystemHealthPanelResponse } from '../../../shared/schemas/batch';
import type { ComponentCheck, HealthResponse } from '../../../shared/schemas/health';
import { fetchSystemHealthPanel } from '../../api/batch';
import { ApiClientError, fetchHealth, type ApiResult } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import {
  BatchTaskStatusBadge,
  formatDurationMs,
  PROCESS_SHORT_LABELS,
} from '../automation/automationUi';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'loaded'; result: ApiResult<HealthResponse> }
  | { kind: 'failed'; error: ApiClientError };

type PanelLoadState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'loaded'; data: SystemHealthPanelResponse }
  | { kind: 'failed'; error: ApiClientError };

function toClientError(error: unknown): ApiClientError {
  if (error instanceof ApiClientError) return error;
  return new ApiClientError({
    status: 0,
    code: 'INTERNAL_ERROR',
    message: 'Se produjo un error inesperado al consultar el estado del sistema.',
    requestId: null,
  });
}

function formatUtc(timestamp: string): string {
  try {
    const iso = parseUtcIso(timestamp);
    return `${toBusinessDate(iso)} ${iso.slice(11, 19)} UTC`;
  } catch {
    return timestamp;
  }
}

/* ----------------------------------------------------------------------------------------------
 * Componentes de presentación
 * -------------------------------------------------------------------------------------------- */

function StatusBadge({ ok, okLabel = 'Operativo', errorLabel = 'Error' }: { ok: boolean; okLabel?: string; errorLabel?: string }) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold',
        ok ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-red-50 text-red-700 ring-1 ring-red-200',
      ].join(' ')}
    >
      <span aria-hidden="true" className={['h-1.5 w-1.5 rounded-full', ok ? 'bg-emerald-500' : 'bg-red-500'].join(' ')} />
      {ok ? okLabel : errorLabel}
    </span>
  );
}

function Card({ title, subtitle, badge, children }: { title: string; subtitle: string; badge: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <header className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        {badge}
      </header>
      <dl className="mt-auto space-y-2 text-sm">{children}</dl>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-slate-900 tabular-nums">{value}</dd>
    </div>
  );
}

function ComponentCard({ title, subtitle, check, extra }: { title: string; subtitle: string; check: ComponentCheck; extra?: ReactNode }) {
  const ok = check.status === 'ok';
  return (
    <Card title={title} subtitle={subtitle} badge={<StatusBadge ok={ok} />}>
      {extra}
      <Metric label="Latencia" value={`${check.latencyMs} ms`} />
      {!ok && check.error !== undefined && <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{check.error}</p>}
    </Card>
  );
}

function RetryButton({ onClick, busy, label }: { onClick: () => void; busy: boolean; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {busy && (
        <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
      )}
      {busy ? 'Consultando…' : label}
    </button>
  );
}

function ErrorBanner({ title, message, requestId, onRetry, busy }: { title: string; message: string; requestId: string | null; onRetry: () => void; busy: boolean }) {
  return (
    <div role="alert" className="flex flex-col gap-4 rounded-xl border border-red-200 bg-red-50 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-sm font-semibold text-red-800">{title}</p>
        <p className="mt-1 text-sm text-red-700">{message}</p>
        {requestId !== null && (
          <p className="mt-2 text-xs text-red-600">
            Identificador de la petición: <code className="break-all font-mono">{requestId}</code>
          </p>
        )}
      </div>
      <RetryButton onClick={onRetry} busy={busy} label="Reintentar" />
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-6">
      <span className="sr-only">Consultando el estado del sistema…</span>
      <div className="h-32 animate-pulse rounded-xl bg-slate-200" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((key) => (
          <div key={key} className="h-40 animate-pulse rounded-xl bg-slate-200" />
        ))}
      </div>
    </div>
  );
}

/** Tarjeta de verificación rápida del motor monetario (céntimos/BigInt) y temporal (UTC). */
function EngineCheckCard({ serverTimestamp }: { serverTimestamp: string }) {
  const floatSum = 0.1 + 0.2;
  const exactSum = addCents(parseDecimalToCents('0.1'), parseDecimalToCents('0.2'));
  const vat = applyBasisPoints(cents(12550), basisPoints(2100));
  const proration = multiplyCentsByRatio(cents(9900), 1, 31);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="text-sm font-semibold text-slate-900">Verificación rápida del motor de cálculo</h3>
      <p className="text-xs text-slate-500">Aritmética entera en céntimos y fechas en UTC compartidas por cliente y servidor.</p>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">0,10 € + 0,20 € (céntimos enteros)</dt>
          <dd className="font-semibold text-slate-900 tabular-nums">
            {formatMoney(exactSum)} <span className="text-xs font-normal text-slate-400">· coma flotante: {String(floatSum)}</span>
          </dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">IVA 21 % sobre 125,50 € (half-away-from-zero)</dt>
          <dd className="font-semibold text-slate-900 tabular-nums">{formatMoney(vat)}</dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">Prorrateo 1/31 de 99,00 €</dt>
          <dd className="font-semibold text-slate-900 tabular-nums">{formatMoney(proration)}</dd>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <dt className="text-xs text-slate-500">Marca temporal del servidor (fecha contable UTC)</dt>
          <dd className="font-semibold text-slate-900 tabular-nums">{formatUtc(serverTimestamp)}</dd>
        </div>
      </dl>
    </section>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Panel de Salud Operativo (SLICE-08 — FR-91, NFR-29, solo ADMINISTRADOR+)
 * -------------------------------------------------------------------------------------------- */

function ConnectorCard({ stats }: { stats: ConnectorHealthStats }) {
  const ok = stats.estado === 'OPERATIVO';
  return (
    <Card
      title={`Conector ${stats.canal}`}
      subtitle="Simulador determinista · últimos 7 días"
      badge={<StatusBadge ok={ok} okLabel="Operativo" errorLabel="Degradado" />}
    >
      <Metric label="Intentos (7d)" value={stats.totalIntentos7d} />
      <Metric label="Tasa de éxito" value={`${stats.tasaExitoPorcentaje.toFixed(1)} %`} />
      <Metric label="Rebotes permanentes" value={stats.rebotes7d} />
      <Metric label="Errores de conector" value={stats.erroresConector7d} />
    </Card>
  );
}

function OperationalHealthPanel({
  panel,
  onRetry,
  busy,
  canManageBackups,
}: {
  panel: PanelLoadState;
  onRetry: () => void;
  busy: boolean;
  canManageBackups: boolean;
}) {
  if (panel.kind === 'idle') return null;

  if (panel.kind === 'loading') {
    return (
      <section className="space-y-4">
        <div className="h-6 w-64 animate-pulse rounded bg-slate-200" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl bg-slate-200" />
          ))}
        </div>
      </section>
    );
  }

  if (panel.kind === 'failed') {
    return (
      <ErrorBanner
        title="No se pudo cargar el Panel de Salud Operativo"
        message={panel.error.message}
        requestId={panel.error.requestId}
        onRetry={onRetry}
        busy={busy}
      />
    );
  }

  const { data } = panel;
  const processes: TipoProcesoBatch[] = ['RECURRING_BILLING', 'PAYMENT_REMINDERS', 'DAILY_MAINTENANCE'];

  return (
    <section className="space-y-4" aria-label="Panel de Salud Operativo">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Panel de Salud Operativo</h2>
          <p className="text-xs text-slate-500">
            Métricas técnicas globales de automatización, cola de comunicaciones, conectores y copias de seguridad (FR-91, NFR-29).
          </p>
        </div>
        <Link
          to="/automatizacion"
          className="inline-flex w-fit items-center rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-800"
        >
          Ir a Automatización
        </Link>
      </div>

      {/* 1. Automatización y Cron */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Automatización y Cron</h3>
              <p className="text-xs text-slate-500">
                Programación <code className="rounded bg-slate-100 px-1 py-0.5 font-mono">{data.cron.expresion}</code> (02:00 UTC)
              </p>
            </div>
            <StatusBadge
              ok={data.tareasBatch.ultimos7Dias.fallidas === 0}
              okLabel="Sin fallos 7d"
              errorLabel={`${data.tareasBatch.ultimos7Dias.fallidas} fallida(s)`}
            />
          </div>

          <dl className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center text-xs">
            <div>
              <dt className="text-slate-500">Ejecuciones 7d</dt>
              <dd className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                {data.tareasBatch.ultimos7Dias.totalEjecuciones}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Tasa error 7d</dt>
              <dd className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                {data.tareasBatch.ultimos7Dias.tasaErrorPorcentaje.toFixed(1)} %
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Duración media</dt>
              <dd className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                {formatDurationMs(data.tareasBatch.ultimos7Dias.duracionMediaMs)}
              </dd>
            </div>
          </dl>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Última ejecución por proceso</p>
            <ul className="divide-y divide-slate-100 text-xs">
              {processes.map((proc) => {
                const last = data.tareasBatch.ultimasPorProceso[proc];
                return (
                  <li key={proc} className="flex items-center justify-between gap-2 py-2">
                    <div>
                      <p className="font-medium text-slate-900">{PROCESS_SHORT_LABELS[proc]}</p>
                      <p className="text-slate-500">
                        {last ? `${last.fechaNegocio} · ${last.elementosExitosos} ex / ${last.elementosFallidos} err` : 'Sin ejecuciones todavía'}
                      </p>
                    </div>
                    {last ? (
                      <Link to={`/automatizacion/${last.id}`} className="shrink-0">
                        <BatchTaskStatusBadge estado={last.estado} />
                      </Link>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* 2. Cola de comunicaciones y Copias de seguridad */}
        <div className="flex flex-col gap-4">
          <Card
            title="Cola de comunicaciones"
            subtitle="Envíos reales (excluyendo pruebas de plantilla)"
            badge={
              <StatusBadge
                ok={data.comunicaciones.fallidosUltimos7Dias === 0}
                okLabel="Cola saludable"
                errorLabel={`${data.comunicaciones.fallidosUltimos7Dias} fallido(s) 7d`}
              />
            }
          >
            <Metric label="Pendientes totales" value={data.comunicaciones.pendientesTotal} />
            <Metric label="Aplazados por festivo (RB-03)" value={data.comunicaciones.aplazadosFestivo} />
            <Metric label="Entregados (últimos 7d)" value={data.comunicaciones.entregadosUltimos7Dias} />
            <Metric label="Fallidos (últimos 7d)" value={data.comunicaciones.fallidosUltimos7Dias} />
          </Card>

          <Card
            title="Copias de seguridad"
            subtitle="Backups lógicos comprimidos en R2 (FR-15, FR-76, FR-91)"
            badge={
              data.copiaSeguridad.disponible && data.copiaSeguridad.ultimaCopia !== null ? (
                <StatusBadge ok={data.copiaSeguridad.ultimaCopia.estado === 'COMPLETADA'} okLabel="Disponible" errorLabel="Revisar" />
              ) : (
                <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                  Pendiente
                </span>
              )
            }
          >
            {data.copiaSeguridad.disponible && data.copiaSeguridad.ultimaCopia !== null ? (
              <>
                <Metric label="Última copia" value={formatUtc(data.copiaSeguridad.ultimaCopia.fechaGeneracion)} />
                <Metric label="Origen / Estado" value={`${data.copiaSeguridad.ultimaCopia.origen} · ${data.copiaSeguridad.ultimaCopia.estado}`} />
                <Metric
                  label="Tamaño / Tablas"
                  value={`${(data.copiaSeguridad.ultimaCopia.tamanoBytes / 1024).toFixed(1)} KB · ${data.copiaSeguridad.ultimaCopia.totalTablas} tablas`}
                />
                <Metric label="Registros" value={data.copiaSeguridad.ultimaCopia.totalRegistros} />
              </>
            ) : (
              <>
                <Metric label="Última copia registrada" value="Ninguna" />
                <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">{data.copiaSeguridad.mensaje}</p>
              </>
            )}
            {canManageBackups && (
              <div className="pt-2">
                <Link
                  to="/configuracion?tab=backups"
                  className="inline-flex items-center text-xs font-semibold text-brand-700 hover:underline"
                >
                  Gestionar copias de seguridad y restauración →
                </Link>
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* 3. Conectores simulados */}
      <div className="grid gap-4 sm:grid-cols-2">
        <ConnectorCard stats={data.comunicaciones.conectores.EMAIL} />
        <ConnectorCard stats={data.comunicaciones.conectores.WHATSAPP} />
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Vista principal
 * -------------------------------------------------------------------------------------------- */

export default function HealthPage() {
  const { hasPermission } = useAuth();
  const canViewDetailedPanel = hasPermission('system.health.detailed');
  const canManageBackups = hasPermission('backups.manage');

  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [panelState, setPanelState] = useState<PanelLoadState>({ kind: 'idle' });
  const [refreshing, setRefreshing] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRefreshing(true);

    if (canViewDetailedPanel) {
      setPanelState((prev) => (prev.kind === 'loaded' ? prev : { kind: 'loading' }));
    } else {
      setPanelState({ kind: 'idle' });
    }

    try {
      const healthPromise = fetchHealth(controller.signal);
      const panelPromise = canViewDetailedPanel
        ? fetchSystemHealthPanel(controller.signal).then(
            (res) => ({ ok: true as const, data: res.data }),
            (err) => ({ ok: false as const, error: toClientError(err) }),
          )
        : Promise.resolve(null);

      const [result, panelResult] = await Promise.all([healthPromise, panelPromise]);
      if (!controller.signal.aborted) {
        setState({ kind: 'loaded', result });
        if (panelResult !== null) {
          setPanelState(
            panelResult.ok
              ? { kind: 'loaded', data: panelResult.data }
              : { kind: 'failed', error: panelResult.error },
          );
        }
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setState({ kind: 'failed', error: toClientError(error) });
    } finally {
      if (!controller.signal.aborted) setRefreshing(false);
    }
  }, [canViewDetailedPanel]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const retry = () => void load();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Estado del Sistema</h1>
        <p className="mt-1 text-sm text-slate-600">
          Bienvenido a InvoiceH. Esta vista comprueba de extremo a extremo la API (Hono), la base de datos D1 y el almacenamiento R2.
        </p>
      </div>

      {state.kind === 'loading' && <LoadingSkeleton />}

      {state.kind === 'failed' && (
        <ErrorBanner
          title="No se pudo obtener el estado del sistema"
          message={state.error.message}
          requestId={state.error.requestId}
          onRetry={retry}
          busy={refreshing}
        />
      )}

      {state.kind === 'loaded' && (
        <>
          <HealthReport result={state.result} refreshing={refreshing} onRefresh={retry} />
          {canViewDetailedPanel && (
            <OperationalHealthPanel
              panel={panelState}
              onRetry={retry}
              busy={refreshing}
              canManageBackups={canManageBackups}
            />
          )}
        </>
      )}
    </div>
  );
}

function HealthReport({ result, refreshing, onRefresh }: { result: ApiResult<HealthResponse>; refreshing: boolean; onRefresh: () => void }) {
  const { data, requestId } = result;
  const healthy = data.status === 'ok';
  const failed = [data.checks.d1.status === 'error' ? 'D1' : null, data.checks.r2.status === 'error' ? 'R2' : null].filter(
    (name): name is string => name !== null,
  );
  const seedPending = data.checks.d1.status === 'ok' && (data.checks.d1.schemaVersion ?? null) === null;

  return (
    <div aria-busy={refreshing} className="space-y-6">
      {!healthy && (
        <ErrorBanner
          title="Sistema degradado"
          message={`Algunos componentes no responden correctamente (${failed.join(' y ')}). Revise los detalles y vuelva a intentarlo.`}
          requestId={requestId}
          onRetry={onRefresh}
          busy={refreshing}
        />
      )}

      {seedPending && (
        <div role="status" className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-800">
          <p className="font-semibold">Datos sintéticos pendientes de cargar</p>
          <p className="mt-1">
            La migración de D1 está aplicada, pero el seed aún no se ha ejecutado. Ejecute{' '}
            <code className="rounded bg-sky-100 px-1.5 py-0.5 font-mono text-xs">npm run db:seed:local</code> y actualice el estado.
          </p>
        </div>
      )}

      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <span
            aria-hidden="true"
            className={['mt-1 h-3 w-3 shrink-0 rounded-full', healthy ? 'bg-emerald-500 ring-4 ring-emerald-100' : 'bg-red-500 ring-4 ring-red-100'].join(' ')}
          />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{healthy ? 'Sistema operativo' : 'Sistema degradado'}</h2>
            <p className="text-sm text-slate-600">
              Versión <span className="font-medium text-slate-900">{data.version}</span> · Última comprobación{' '}
              <time dateTime={data.timestamp} className="font-medium text-slate-900">
                {formatUtc(data.timestamp)}
              </time>
            </p>
          </div>
        </div>
        <RetryButton onClick={onRefresh} busy={refreshing} label="Actualizar estado" />
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Card title="Worker API (Hono)" subtitle="Cloudflare Workers · /api/v1" badge={<StatusBadge ok okLabel="Responde" />}>
          <Metric label="Servicio" value={data.service} />
          <Metric label="Petición" value={<code className="font-mono text-xs">{requestId?.slice(0, 8) ?? '—'}</code>} />
        </Card>
        <ComponentCard
          title="Base de datos D1 (SQLite)"
          subtitle="Binding DB · Drizzle ORM"
          check={data.checks.d1}
          extra={<Metric label="Versión de esquema" value={data.checks.d1.schemaVersion ?? 'Sin seed'} />}
        />
        <ComponentCard title="Almacenamiento R2" subtitle="Binding STORAGE · archivos privados" check={data.checks.r2} />
      </div>

      <EngineCheckCard serverTimestamp={data.timestamp} />
    </div>
  );
}
