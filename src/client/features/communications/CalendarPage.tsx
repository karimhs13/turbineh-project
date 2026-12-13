import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { BusinessDayCheckResult, CalendarDetail, CalendarSummary } from '../../../shared/schemas/calendar';
import { toClientError, type ApiClientError } from '../../api/client';
import {
  addCalendarHoliday,
  checkBusinessDay,
  createCalendar,
  deleteCalendarHoliday,
  getCalendar,
  listCalendars,
  updateCalendar,
} from '../../api/communications';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, EmptyState, Field, INPUT_CLASS, Modal, Spinner, TableSkeleton } from '../../components/ui';
import { formatBusinessDate } from '../clients/clientUi';
import { CommunicationsSubNav, WEEKDAY_LABELS } from './communicationsUi';

/**
 * Gestión de Calendarios Laborales, días no laborables, festivos y calculadora interactiva
 * de siguiente día hábil (FR-28, NFR-20, RB-03).
 */
export default function CalendarPage() {
  const { hasPermission } = useAuth();
  const toast = useToast();
  const canManage = hasPermission('calendar.manage');

  const [calendars, setCalendars] = useState<CalendarSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CalendarDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  // Días no laborables editables
  const [nonWorkingDays, setNonWorkingDays] = useState<number[]>([0, 6]);
  const [savingDays, setSavingDays] = useState(false);
  const [actionError, setActionError] = useState<ApiClientError | null>(null);

  // Añadir festivo
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [addingHoliday, setAddingHoliday] = useState(false);
  const [deletingHolidayId, setDeletingHolidayId] = useState<string | null>(null);

  // Nuevo calendario
  const [createOpen, setCreateOpen] = useState(false);

  // Calculadora interactiva de día hábil
  const [calcDate, setCalcDate] = useState('2026-12-25');
  const [calcPais, setCalcPais] = useState('ES');
  const [calcResult, setCalcResult] = useState<BusinessDayCheckResult | null>(null);
  const [calcBusy, setCalcBusy] = useState(false);
  const [calcError, setCalcError] = useState<ApiClientError | null>(null);

  const loadList = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const items = await listCalendars({}, signal);
      setCalendars(items);
      setSelectedId((prev) => (prev && items.some((c) => c.id === prev) ? prev : (items[0]?.id ?? null)));
    } catch (caught) {
      if (!signal?.aborted) setError(toClientError(caught));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadList(controller.signal);
    return () => controller.abort();
  }, [loadList]);

  const loadDetail = useCallback(async (id: string, signal?: AbortSignal) => {
    setDetailLoading(true);
    setActionError(null);
    try {
      const loaded = await getCalendar(id, signal);
      setDetail(loaded);
      setNonWorkingDays(loaded.diasNoLaborables);
      setHolidayDate(`${loaded.anio}-01-01`);
    } catch (caught) {
      if (!signal?.aborted) setActionError(toClientError(caught));
    } finally {
      if (!signal?.aborted) setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      return undefined;
    }
    const controller = new AbortController();
    void loadDetail(selectedId, controller.signal);
    return () => controller.abort();
  }, [loadDetail, selectedId]);

  const toggleWeekday = (day: number) => {
    if (!canManage) return;
    setNonWorkingDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)));
  };

  const saveWeekdays = async () => {
    if (!detail || !canManage || savingDays) return;
    setSavingDays(true);
    setActionError(null);
    try {
      const updated = await updateCalendar(detail.id, {
        diasNoLaborables: nonWorkingDays,
        version: detail.version,
      });
      setDetail(updated);
      setNonWorkingDays(updated.diasNoLaborables);
      toast.show('Días no laborables actualizados.');
      void loadList();
    } catch (caught) {
      setActionError(toClientError(caught));
    } finally {
      setSavingDays(false);
    }
  };

  const handleAddHoliday = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !canManage || addingHoliday) return;
    setAddingHoliday(true);
    setActionError(null);
    try {
      await addCalendarHoliday(detail.id, {
        fecha: holidayDate,
        nombre: holidayName.trim(),
      });
      setHolidayName('');
      toast.show('Festivo añadido al calendario.');
      await loadDetail(detail.id);
      void loadList();
    } catch (caught) {
      setActionError(toClientError(caught));
    } finally {
      setAddingHoliday(false);
    }
  };

  const handleDeleteHoliday = async (holidayId: string) => {
    if (!detail || !canManage) return;
    setDeletingHolidayId(holidayId);
    setActionError(null);
    try {
      await deleteCalendarHoliday(detail.id, holidayId);
      toast.show('Festivo eliminado.');
      await loadDetail(detail.id);
      void loadList();
    } catch (caught) {
      setActionError(toClientError(caught));
    } finally {
      setDeletingHolidayId(null);
    }
  };

  const runCalculator = async (e: FormEvent) => {
    e.preventDefault();
    if (calcBusy) return;
    setCalcBusy(true);
    setCalcError(null);
    try {
      setCalcResult(await checkBusinessDay(calcDate, calcPais));
    } catch (caught) {
      setCalcError(toClientError(caught));
    } finally {
      setCalcBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <CommunicationsSubNav active="calendar" />

      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Calendario laboral</h1>
          <p className="mt-1 text-sm text-slate-600">
            Fines de semana, festivos locales y regla de aplazamiento al primer día laborable posterior (FR-28, NFR-20, RB-03).
          </p>
        </div>
        {canManage && <Button onClick={() => setCreateOpen(true)}>Nuevo calendario</Button>}
      </header>

      {/* Calculadora interactiva de día hábil */}
      <section aria-label="Calculadora de siguiente día hábil" className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Calculadora de día hábil (RB-03)</h2>
          <p className="text-xs text-slate-500">
            Compruebe si una fecha es laborable o a qué fecha se aplazaría un envío automático (ej.: 2026-12-25 → 2026-12-28).
          </p>
        </div>
        <form onSubmit={(e) => void runCalculator(e)} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Fecha a comprobar">
            {(p) => <input {...p} type="date" required value={calcDate} onChange={(e) => setCalcDate(e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <Field label="País (ISO-2)">
            {(p) => <input {...p} type="text" maxLength={2} required value={calcPais} onChange={(e) => setCalcPais(e.target.value.toUpperCase())} className={`${INPUT_CLASS} w-24 uppercase`} />}
          </Field>
          <Button type="submit" busy={calcBusy} busyLabel="Calculando…">
            Comprobar
          </Button>
        </form>
        {calcError && <Alert tone="error" requestId={calcError.requestId}>{calcError.message}</Alert>}
        {calcResult !== null && (
          <Alert
            tone={calcResult.esDiaHabil ? 'success' : 'info'}
            title={calcResult.esDiaHabil ? `${formatBusinessDate(calcResult.fecha)} es día hábil` : `${formatBusinessDate(calcResult.fecha)} NO es día hábil`}
          >
            {calcResult.esDiaHabil ? (
              <p>Los envíos programados para esta fecha se despacharán el mismo día.</p>
            ) : (
              <p>
                Motivo: <strong>{calcResult.motivoNoHabil}</strong>. Siguiente día hábil propuesto:{' '}
                <strong className="font-mono">{formatBusinessDate(calcResult.siguienteDiaHabil)}</strong> ({calcResult.siguienteDiaHabil}).
              </p>
            )}
          </Alert>
        )}
      </section>

      {error !== null && (
        <Alert tone="error" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void loadList()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}

      {loading && calendars.length === 0 ? (
        <TableSkeleton rows={5} />
      ) : calendars.length === 0 ? (
        <EmptyState title="No hay calendarios laborales configurados" description="Cree el calendario del año actual para configurar festivos." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <aside className="lg:col-span-4">
            <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              {calendars.map((cal) => {
                const selected = cal.id === selectedId;
                return (
                  <li key={cal.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(cal.id)}
                      className={`w-full px-4 py-3 text-left transition-colors ${selected ? 'bg-brand-50/70' : 'hover:bg-slate-50'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{cal.nombre}</span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                          {cal.pais} · {cal.anio}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {cal.totalFestivos} festivos · {cal.activo ? 'Activo' : 'Inactivo'}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <div className="space-y-6 lg:col-span-8">
            {detailLoading || detail === null ? (
              <TableSkeleton rows={5} />
            ) : (
              <>
                {actionError && (
                  <Alert
                    tone={actionError.code === 'CONFLICT' ? 'warning' : 'error'}
                    requestId={actionError.requestId}
                    action={
                      actionError.code === 'CONFLICT' ? (
                        <Button variant="secondary" onClick={() => void loadDetail(detail.id)}>
                          Recargar
                        </Button>
                      ) : undefined
                    }
                  >
                    {actionError.message}
                  </Alert>
                )}

                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-lg font-semibold text-slate-900">{detail.nombre}</h2>
                      <p className="text-xs text-slate-500">
                        País {detail.pais} · Año {detail.anio} · Versión {detail.version}
                      </p>
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-sm font-medium text-slate-700">Días de la semana no laborables</p>
                    <div className="flex flex-wrap gap-2">
                      {WEEKDAY_LABELS.map((day) => {
                        const checked = nonWorkingDays.includes(day.value);
                        return (
                          <button
                            key={day.value}
                            type="button"
                            disabled={!canManage || savingDays}
                            onClick={() => toggleWeekday(day.value)}
                            className={[
                              'rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors',
                              checked
                                ? 'border-amber-300 bg-amber-50 text-amber-900'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                              !canManage ? 'cursor-default' : '',
                            ].join(' ')}
                          >
                            {day.label} {checked ? '(No laborable)' : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex justify-end">
                      <Button variant="secondary" onClick={() => void saveWeekdays()} busy={savingDays} busyLabel="Guardando…">
                        Guardar días no laborables
                      </Button>
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                    Festivos configurados ({detail.festivos.length})
                  </h3>

                  {canManage && (
                    <form onSubmit={(e) => void handleAddHoliday(e)} className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-12 sm:items-end">
                      <div className="sm:col-span-4">
                        <Field label={`Fecha (${detail.anio})`}>
                          {(p) => <input {...p} type="date" required value={holidayDate} onChange={(e) => setHolidayDate(e.target.value)} className={INPUT_CLASS} />}
                        </Field>
                      </div>
                      <div className="sm:col-span-5">
                        <Field label="Nombre del festivo">
                          {(p) => (
                            <input
                              {...p}
                              type="text"
                              required
                              minLength={2}
                              maxLength={120}
                              value={holidayName}
                              onChange={(e) => setHolidayName(e.target.value)}
                              placeholder="Ej.: Día de Andalucía"
                              className={INPUT_CLASS}
                            />
                          )}
                        </Field>
                      </div>
                      <div className="sm:col-span-3">
                        <Button type="submit" className="w-full" busy={addingHoliday} busyLabel="Añadiendo…">
                          Añadir festivo
                        </Button>
                      </div>
                    </form>
                  )}

                  {detail.festivos.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-sm text-slate-500">
                      No hay festivos registrados para este año.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {detail.festivos.map((h) => (
                        <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                          <div>
                            <span className="font-mono font-semibold text-slate-900">{formatBusinessDate(h.fecha)}</span>
                            <span className="ml-2 text-slate-700">{h.nombre}</span>
                          </div>
                          {canManage && (
                            <Button
                              variant="ghost"
                              className="px-2.5 py-1 text-xs text-red-700"
                              disabled={deletingHolidayId === h.id}
                              onClick={() => void handleDeleteHoliday(h.id)}
                            >
                              {deletingHolidayId === h.id ? <Spinner /> : 'Eliminar'}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      )}

      {createOpen && (
        <CreateCalendarModal
          onClose={() => setCreateOpen(false)}
          onCreated={(created) => {
            setCreateOpen(false);
            toast.show(`Calendario «${created.nombre}» creado.`);
            setSelectedId(created.id);
            void loadList();
          }}
        />
      )}
    </div>
  );
}

function CreateCalendarModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (cal: CalendarDetail) => void;
}) {
  const [anio, setAnio] = useState(2028);
  const [pais, setPais] = useState('ES');
  const [nombre, setNombre] = useState('Calendario laboral España 2028');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await createCalendar({
        anio,
        pais: pais.trim().toUpperCase(),
        nombre: nombre.trim(),
        diasNoLaborables: [0, 6],
        activo: true,
      });
      onCreated(created);
    } catch (caught) {
      setError(toClientError(caught));
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Nuevo calendario laboral"
      description="Configure un calendario anual por país (FR-28)."
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form="create-calendar-form" busy={submitting} busyLabel="Creando…">
            Crear calendario
          </Button>
        </>
      }
    >
      <form id="create-calendar-form" onSubmit={(e) => void onSubmit(e)} className="space-y-3">
        {error && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Año">
            {(p) => <input {...p} type="number" min={2020} max={2100} required value={anio} onChange={(e) => setAnio(Number(e.target.value))} className={INPUT_CLASS} />}
          </Field>
          <Field label="País (ISO-2)">
            {(p) => <input {...p} type="text" maxLength={2} required value={pais} onChange={(e) => setPais(e.target.value.toUpperCase())} className={`${INPUT_CLASS} uppercase`} />}
          </Field>
        </div>
        <Field label="Nombre">
          {(p) => <input {...p} type="text" required value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT_CLASS} />}
        </Field>
      </form>
    </Modal>
  );
}
