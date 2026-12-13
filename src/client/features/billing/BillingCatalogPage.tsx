import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { parseDecimalToRateMicros } from '../../../shared/money';
import type {
  CategoriaFacturaPublic,
  ConceptoCatalogoPublic,
  ConceptsListResponse,
  ExchangeRatesListResponse,
  SerieNumeracionPublic,
  TipoDocumentoSerie,
} from '../../../shared/schemas/billing-catalog';
import { ApiClientError, fieldErrorsFrom, toClientError } from '../../api/client';
import {
  createCategory,
  createConcept,
  createExchangeRate,
  createSeries,
  listCategories,
  listConcepts,
  listExchangeRates,
  listSeries,
  setCategoryActive,
  setConceptActive,
  setSeriesActive,
  updateCategory,
  updateConcept,
} from '../../api/billing';
import { useAuth } from '../../auth/AuthContext';
import { useToast } from '../../components/Toast';
import { Alert, Button, EmptyState, Field, formatUtcInstant, INPUT_CLASS, Modal, Pagination, TableSkeleton } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { COMMON_CURRENCIES, formatBusinessDate, todayBusinessDate } from '../clients/clientUi';
import { centsToInput, parseMoneyInput } from '../subscriptions/subscriptionUi';
import { BillingSubNav, formatPercent, hundredthsToInput, money, parsePercentInput } from './billingUi';
import { ReasonModal } from './InvoiceModals';

type Tab = 'conceptos' | 'categorias' | 'tasas' | 'series';
const TABS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: 'conceptos', label: 'Conceptos' },
  { key: 'categorias', label: 'Categorías' },
  { key: 'tasas', label: 'Tasas de cambio' },
  { key: 'series', label: 'Series de numeración' },
];

function ActiveBadge({ active }: { active: boolean }) {
  return (
    <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ${active ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-100 text-slate-600 ring-slate-200'}`}>
      {active ? 'Activo' : 'Desactivado'}
    </span>
  );
}

/** Modal de formulario con envío único, errores por campo y 409 explicado. */
function FormModal({
  title,
  description,
  confirmLabel,
  onClose,
  submit,
  children,
}: {
  title: string;
  description?: string;
  confirmLabel: string;
  onClose: () => void;
  submit: () => Promise<void>;
  children: (fieldErrors: Record<string, string>) => ReactNode;
}) {
  const [error, setError] = useState<ApiClientError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const formId = `form-${title.replace(/\s+/g, '-').toLowerCase()}`;
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await submit();
    } catch (caught) {
      const apiError = toClientError(caught);
      setError(apiError);
      setFieldErrors(fieldErrorsFrom(apiError));
      setSubmitting(false);
    }
  };
  return (
    <Modal
      title={title}
      {...(description === undefined ? {} : { description })}
      onClose={onClose}
      closeDisabled={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="submit" form={formId} busy={submitting} busyLabel="Procesando…">
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-4">
        {error !== null && (
          <Alert tone={error.code === 'CONFLICT' ? 'warning' : 'error'} requestId={error.requestId}>
            {error.message}
          </Alert>
        )}
        {children(fieldErrors)}
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Conceptos (FR-57)
 * ---------------------------------------------------------------------------------------------- */

function ConceptModal({ concept, categories, onClose, onSaved }: { concept: ConceptoCatalogoPublic | null; categories: CategoriaFacturaPublic[]; onClose: () => void; onSaved: () => void }) {
  const [codigo, setCodigo] = useState(concept?.codigo ?? '');
  const [nombre, setNombre] = useState(concept?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(concept?.descripcion ?? '');
  const [precio, setPrecio] = useState(concept === null ? '' : centsToInput(concept.precioBaseCents));
  const [divisa, setDivisa] = useState(concept?.divisa ?? 'EUR');
  const [impuesto, setImpuesto] = useState(concept === null ? '21' : hundredthsToInput(concept.impuestoDefectoBps));
  const [categoriaId, setCategoriaId] = useState(concept?.categoriaFacturaId ?? '');
  const precioCents = parseMoneyInput(precio);
  const impuestoBps = parsePercentInput(impuesto);
  return (
    <FormModal
      title={concept === null ? 'Nuevo concepto' : 'Editar concepto'}
      description="Los cambios nunca alteran presupuestos ni facturas ya guardados (NFR-33)."
      confirmLabel="Guardar"
      onClose={onClose}
      submit={async () => {
        if (precioCents === null || impuestoBps === null) {
          const issues: Array<{ path: string; message: string }> = [];
          if (precioCents === null) issues.push({ path: 'precioBaseCents', message: 'Indique un importe no negativo con hasta 2 decimales.' });
          if (impuestoBps === null) issues.push({ path: 'impuestoDefectoBps', message: 'Indique un porcentaje entre 0 % y 100 %.' });
          throw new ApiClientError({ status: 400, code: 'VALIDATION_ERROR', message: 'Revise los campos marcados.', requestId: null, details: { issues } });
        }
        const body = {
          codigo,
          nombre,
          descripcion,
          precioBaseCents: precioCents,
          divisa,
          impuestoDefectoBps: impuestoBps,
          categoriaFacturaId: categoriaId || null,
        };
        if (concept === null) await createConcept(body);
        else await updateConcept(concept.id, { ...body, version: concept.version });
        onSaved();
      }}
    >
      {(errors) => (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Código" error={errors['codigo']}>
            {(p) => <input {...p} value={codigo} onChange={(e) => setCodigo(e.target.value)} className={`${INPUT_CLASS} font-mono uppercase`} maxLength={32} />}
          </Field>
          <Field label="Nombre" error={errors['nombre']}>
            {(p) => <input {...p} value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT_CLASS} maxLength={120} />}
          </Field>
          <div className="sm:col-span-2">
            <Field label="Descripción" error={errors['descripcion']}>
              {(p) => <textarea {...p} rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={INPUT_CLASS} maxLength={500} />}
            </Field>
          </div>
          <Field label="Precio base" error={errors['precioBaseCents'] ?? (precio !== '' && precioCents === null ? 'Importe no válido (2 decimales).' : undefined)}>
            {(p) => <input {...p} inputMode="decimal" value={precio} onChange={(e) => setPrecio(e.target.value)} className={INPUT_CLASS} placeholder="450,00" />}
          </Field>
          <Field label="Divisa" error={errors['divisa']}>
            {(p) => (
              <select {...p} value={divisa} onChange={(e) => setDivisa(e.target.value)} className={INPUT_CLASS}>
                {COMMON_CURRENCIES.map(([code]) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="IVA por defecto (%)" error={errors['impuestoDefectoBps'] ?? (impuestoBps === null ? 'Entre 0 y 100.' : undefined)}>
            {(p) => <input {...p} inputMode="decimal" value={impuesto} onChange={(e) => setImpuesto(e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <Field label="Categoría" error={errors['categoriaFacturaId']}>
            {(p) => (
              <select {...p} value={categoriaId} onChange={(e) => setCategoriaId(e.target.value)} className={INPUT_CLASS}>
                <option value="">Sin categoría</option>
                {categories
                  .filter((c) => c.activa || c.id === categoriaId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
              </select>
            )}
          </Field>
        </div>
      )}
    </FormModal>
  );
}

function ConceptsTab({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [activo, setActivo] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ConceptsListResponse | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [categories, setCategories] = useState<CategoriaFacturaPublic[]>([]);
  const [editing, setEditing] = useState<ConceptoCatalogoPublic | 'new' | null>(null);
  const [deactivating, setDeactivating] = useState<ConceptoCatalogoPublic | null>(null);
  const debounced = useDebouncedValue(search.trim(), 300);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await listConcepts({ page, pageSize: 10, search: debounced, activo }));
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, [page, debounced, activo]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [debounced, activo]);
  useEffect(() => {
    listCategories()
      .then(setCategories)
      .catch(() => setCategories([]));
  }, []);

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block flex-1 space-y-1 text-sm">
          <span className="font-medium text-slate-700">Buscar</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Código, nombre o descripción…" className={INPUT_CLASS} />
        </label>
        <label className="block space-y-1 text-sm sm:w-48">
          <span className="font-medium text-slate-700">Estado</span>
          <select value={activo} onChange={(e) => setActivo(e.target.value)} className={INPUT_CLASS}>
            <option value="">Todos</option>
            <option value="true">Activos</option>
            <option value="false">Desactivados</option>
          </select>
        </label>
        {canManage && <Button onClick={() => setEditing('new')}>Nuevo concepto</Button>}
      </div>
      {error !== null && (
        <Alert tone="error" requestId={error.requestId} action={<Button variant="secondary" onClick={() => void load()}>Reintentar</Button>}>
          {error.message}
        </Alert>
      )}
      {data === null && error === null && <TableSkeleton rows={4} />}
      {data !== null && data.items.length === 0 && <EmptyState title="No hay conceptos que coincidan" description="Ajuste la búsqueda o cree un concepto nuevo." />}
      {data !== null && data.items.length > 0 && (
        <>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
            {data.items.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">
                    <span className="mr-2 font-mono text-xs text-slate-500">{c.codigo}</span>
                    {c.nombre}
                  </p>
                  <p className="text-xs text-slate-500">{c.descripcion}</p>
                  <p className="mt-1 text-xs text-slate-600">
                    {money(c.precioBaseCents, c.divisa)} · IVA {formatPercent(c.impuestoDefectoBps)}
                    {c.categoriaNombre ? ` · ${c.categoriaNombre}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <ActiveBadge active={c.activo} />
                  {canManage && (
                    <>
                      <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setEditing(c)}>
                        Editar
                      </Button>
                      {c.activo ? (
                        <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setDeactivating(c)}>
                          Desactivar
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          className="px-3 py-1.5 text-xs"
                          onClick={() =>
                            void setConceptActive(c.id, true, c.version)
                              .then(() => {
                                toast.show('Concepto reactivado.');
                                void load();
                              })
                              .catch((caught: unknown) => setError(toClientError(caught)))
                          }
                        >
                          Reactivar
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={data.pagination.page} pageSize={data.pagination.pageSize} totalItems={data.pagination.totalItems} totalPages={data.pagination.totalPages} onPageChange={setPage} />
        </>
      )}
      {editing !== null && (
        <ConceptModal
          concept={editing === 'new' ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.show('Concepto guardado.');
            void load();
          }}
        />
      )}
      {deactivating !== null && (
        <ReasonModal
          title="Desactivar concepto"
          description="Dejará de ofrecerse en nuevas líneas; los documentos existentes no cambian."
          label="Motivo"
          confirmLabel="Desactivar"
          minLength={5}
          submit={async (motivo) => {
            await setConceptActive(deactivating.id, false, deactivating.version, motivo);
            setDeactivating(null);
            toast.show('Concepto desactivado.');
            void load();
          }}
          onClose={() => setDeactivating(null)}
          onReload={() => void load()}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Categorías (FR-22, NFR-17)
 * ---------------------------------------------------------------------------------------------- */

function CategoryModal({ category, onClose, onSaved }: { category: CategoriaFacturaPublic | null; onClose: () => void; onSaved: () => void }) {
  const [nombre, setNombre] = useState(category?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(category?.descripcion ?? '');
  return (
    <FormModal
      title={category === null ? 'Nueva categoría' : 'Editar categoría'}
      description="Renombrar una categoría no modifica el nombre congelado en facturas ya emitidas (NFR-17)."
      confirmLabel="Guardar"
      onClose={onClose}
      submit={async () => {
        if (category === null) await createCategory({ nombre, descripcion: descripcion || null });
        else await updateCategory(category.id, { version: category.version, nombre, descripcion: descripcion || null });
        onSaved();
      }}
    >
      {(errors) => (
        <>
          <Field label="Nombre" error={errors['nombre']}>
            {(p) => <input {...p} value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT_CLASS} maxLength={80} />}
          </Field>
          <Field label="Descripción (opcional)" error={errors['descripcion']}>
            {(p) => <textarea {...p} rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={INPUT_CLASS} maxLength={300} />}
          </Field>
        </>
      )}
    </FormModal>
  );
}

function CategoriesTab({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const [items, setItems] = useState<CategoriaFacturaPublic[] | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [editing, setEditing] = useState<CategoriaFacturaPublic | 'new' | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setItems(await listCategories());
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const toggle = async (c: CategoriaFacturaPublic) => {
    try {
      await setCategoryActive(c.id, !c.activa, c.version);
      toast.show(c.activa ? 'Categoría desactivada.' : 'Categoría reactivada.');
      void load();
    } catch (caught) {
      setError(toClientError(caught));
    }
  };
  return (
    <section className="space-y-4">
      <Alert tone="info" title="Inmutabilidad histórica (NFR-17)">
        Las facturas emitidas conservan la categoría vigente en el momento de su emisión aunque después se renombre o desactive.
      </Alert>
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={() => setEditing('new')}>Nueva categoría</Button>
        </div>
      )}
      {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
      {items === null && error === null && <TableSkeleton rows={4} />}
      {items !== null && items.length === 0 && <EmptyState title="No hay categorías" />}
      {items !== null && items.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
          {items.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium text-slate-900">{c.nombre}</p>
                {c.descripcion && <p className="text-xs text-slate-500">{c.descripcion}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <ActiveBadge active={c.activa} />
                {canManage && (
                  <>
                    <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setEditing(c)}>
                      Editar
                    </Button>
                    <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => void toggle(c)}>
                      {c.activa ? 'Desactivar' : 'Reactivar'}
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing !== null && (
        <CategoryModal
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.show('Categoría guardada.');
            void load();
          }}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Tasas de cambio (FR-29, FR-30, NFR-21)
 * ---------------------------------------------------------------------------------------------- */

function RateModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [origen, setOrigen] = useState('CHF');
  const [destino, setDestino] = useState('EUR');
  const [tasa, setTasa] = useState('');
  const [fecha, setFecha] = useState(todayBusinessDate());
  const [fuente, setFuente] = useState('');
  let micros: number | null = null;
  try {
    micros = tasa.trim() === '' ? null : parseDecimalToRateMicros(tasa);
  } catch {
    micros = null;
  }
  return (
    <FormModal
      title="Registrar tasa de cambio"
      description="El histórico es de solo inserción: las facturas emitidas conservan siempre su tasa congelada (NFR-21)."
      confirmLabel="Registrar"
      onClose={onClose}
      submit={async () => {
        if (micros === null) {
          throw new ApiClientError({
            status: 400,
            code: 'VALIDATION_ERROR',
            message: 'Revise los campos marcados.',
            requestId: null,
            details: { issues: [{ path: 'tasaMicros', message: 'Indique una tasa positiva con hasta 6 decimales (p. ej. 1,062500).' }] },
          });
        }
        await createExchangeRate({ divisaOrigen: origen, divisaDestino: destino, tasaMicros: micros, fechaRegistro: fecha, fuente: fuente || null });
        onSaved();
      }}
    >
      {(errors) => (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Divisa origen" error={errors['divisaOrigen']}>
            {(p) => (
              <select {...p} value={origen} onChange={(e) => setOrigen(e.target.value)} className={INPUT_CLASS}>
                {COMMON_CURRENCIES.map(([code]) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Divisa destino" error={errors['divisaDestino']}>
            {(p) => (
              <select {...p} value={destino} onChange={(e) => setDestino(e.target.value)} className={INPUT_CLASS}>
                {COMMON_CURRENCIES.map(([code]) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field
            label={`Tasa (1 ${origen} = x ${destino})`}
            error={errors['tasaMicros'] ?? (tasa !== '' && micros === null ? 'Número positivo con hasta 6 decimales.' : undefined)}
            hint="Hasta 6 decimales, p. ej. 1,062500."
          >
            {(p) => <input {...p} inputMode="decimal" value={tasa} onChange={(e) => setTasa(e.target.value)} className={INPUT_CLASS} placeholder="1,062500" />}
          </Field>
          <Field label="Fecha de registro" error={errors['fechaRegistro']}>
            {(p) => <input {...p} type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <div className="sm:col-span-2">
            <Field label="Fuente (opcional)" error={errors['fuente']}>
              {(p) => <input {...p} value={fuente} onChange={(e) => setFuente(e.target.value)} className={INPUT_CLASS} maxLength={150} />}
            </Field>
          </div>
        </div>
      )}
    </FormModal>
  );
}

function RatesTab({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const [origen, setOrigen] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ExchangeRatesListResponse | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [creating, setCreating] = useState(false);
  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await listExchangeRates({ page, pageSize: 10, divisaOrigen: origen }));
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, [page, origen]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => setPage(1), [origen]);
  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <label className="block space-y-1 text-sm sm:w-48">
          <span className="font-medium text-slate-700">Divisa origen</span>
          <select value={origen} onChange={(e) => setOrigen(e.target.value)} className={INPUT_CLASS}>
            <option value="">Todas</option>
            {COMMON_CURRENCIES.map(([code]) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>
        {canManage && <Button onClick={() => setCreating(true)}>Registrar tasa</Button>}
      </div>
      {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
      {data === null && error === null && <TableSkeleton rows={4} />}
      {data !== null && data.items.length === 0 && <EmptyState title="No hay tasas registradas" />}
      {data !== null && data.items.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">Par</th>
                  <th scope="col" className="px-4 py-3">Fecha</th>
                  <th scope="col" className="px-4 py-3 text-right">Tasa</th>
                  <th scope="col" className="hidden px-4 py-3 sm:table-cell">Fuente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono">
                      {r.divisaOrigen} → {r.divisaDestino}
                    </td>
                    <td className="px-4 py-3">{formatBusinessDate(r.fechaRegistro)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{r.tasaDecimal.replace('.', ',')}</td>
                    <td className="hidden px-4 py-3 text-slate-600 sm:table-cell">
                      {r.fuente ?? '—'}
                      <span className="block text-xs text-slate-400">
                        {r.registradoPor.nombre} · {formatUtcInstant(r.createdAt).local}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={data.pagination.page} pageSize={data.pagination.pageSize} totalItems={data.pagination.totalItems} totalPages={data.pagination.totalPages} onPageChange={setPage} />
        </>
      )}
      {creating && (
        <RateModal
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            toast.show('Tasa de cambio registrada.');
            void load();
          }}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Series de numeración (FR-51) — gestión exclusiva de Superadministrador
 * ---------------------------------------------------------------------------------------------- */

const TIPO_SERIE_LABELS: Readonly<Record<TipoDocumentoSerie, string>> = { FACTURA: 'Factura', RECTIFICATIVA: 'Rectificativa', PRESUPUESTO: 'Presupuesto' };
const TIPOS_SERIE: readonly TipoDocumentoSerie[] = ['FACTURA', 'RECTIFICATIVA', 'PRESUPUESTO'];

function SeriesModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [anio, setAnio] = useState(String(new Date().getUTCFullYear() + 1));
  const [tipo, setTipo] = useState<TipoDocumentoSerie>('FACTURA');
  const [prefijo, setPrefijo] = useState('FAC');
  return (
    <FormModal
      title="Nueva serie de numeración"
      description="El número oficial se asigna de forma correlativa y atómica al emitir. Solo puede haber una serie activa por tipo y año."
      confirmLabel="Crear serie"
      onClose={onClose}
      submit={async () => {
        await createSeries({ anio: Number(anio), tipoDocumento: tipo, prefijo });
        onSaved();
      }}
    >
      {(errors) => (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Año" error={errors['anio']}>
            {(p) => <input {...p} type="number" min={2000} max={9999} value={anio} onChange={(e) => setAnio(e.target.value)} className={INPUT_CLASS} />}
          </Field>
          <Field label="Tipo" error={errors['tipoDocumento']}>
            {(p) => (
              <select
                {...p}
                value={tipo}
                onChange={(e) => {
                  const selected = TIPOS_SERIE.find((t) => t === e.target.value);
                  if (selected !== undefined) setTipo(selected);
                }}
                className={INPUT_CLASS}
              >
                {TIPOS_SERIE.map((t) => (
                  <option key={t} value={t}>
                    {TIPO_SERIE_LABELS[t]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Prefijo" error={errors['prefijo']}>
            {(p) => <input {...p} value={prefijo} onChange={(e) => setPrefijo(e.target.value)} className={`${INPUT_CLASS} font-mono uppercase`} maxLength={12} />}
          </Field>
        </div>
      )}
    </FormModal>
  );
}

function SeriesTab({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const [items, setItems] = useState<SerieNumeracionPublic[] | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setItems(await listSeries());
    } catch (caught) {
      setError(toClientError(caught));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const toggle = async (s: SerieNumeracionPublic) => {
    setBusy(s.id);
    try {
      await setSeriesActive(s.id, !s.activa);
      toast.show(s.activa ? 'Serie desactivada.' : 'Serie activada.');
      void load();
    } catch (caught) {
      setError(toClientError(caught));
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="space-y-4">
      {!canManage && (
        <Alert tone="info">Consulta en solo lectura: crear o activar series es exclusivo del Superadministrador.</Alert>
      )}
      {canManage && (
        <div className="flex justify-end">
          <Button onClick={() => setCreating(true)}>Nueva serie</Button>
        </div>
      )}
      {error !== null && <Alert tone="error" requestId={error.requestId}>{error.message}</Alert>}
      {items === null && error === null && <TableSkeleton rows={3} />}
      {items !== null && items.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-3">Serie</th>
                <th scope="col" className="px-4 py-3">Tipo</th>
                <th scope="col" className="px-4 py-3 text-right">Último número</th>
                <th scope="col" className="hidden px-4 py-3 sm:table-cell">Siguiente</th>
                <th scope="col" className="px-4 py-3">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-mono font-medium">
                    {s.prefijo}-{s.anio}
                  </td>
                  <td className="px-4 py-3">{TIPO_SERIE_LABELS[s.tipoDocumento]}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{s.ultimoNumero}</td>
                  <td className="hidden px-4 py-3 font-mono text-xs text-slate-500 sm:table-cell">{s.siguienteNumero}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <ActiveBadge active={s.activa} />
                      {canManage && (
                        <Button variant="ghost" className="px-2 py-1 text-xs" busy={busy === s.id} onClick={() => void toggle(s)}>
                          {s.activa ? 'Desactivar' : 'Activar'}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && (
        <SeriesModal
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            toast.show('Serie de numeración creada.');
            void load();
          }}
        />
      )}
    </section>
  );
}

/** Catálogo y configuración de facturación: conceptos, categorías, tasas de cambio y series (FR-22, FR-29, FR-51, FR-57). */
export default function BillingCatalogPage() {
  const { hasPermission } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab');
  const tab: Tab = TABS.find((t) => t.key === requested)?.key ?? 'conceptos';

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Catálogo y configuración</h1>
        <p className="mt-1 text-sm text-slate-500">Conceptos reutilizables, categorías, tasas de cambio históricas y series de numeración.</p>
      </header>
      <BillingSubNav active="catalog" />
      <div role="tablist" aria-label="Secciones del catálogo" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setSearchParams({ tab: t.key })}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${tab === t.key ? 'border-brand-700 text-brand-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'conceptos' && <ConceptsTab canManage={hasPermission('catalog.manage')} />}
        {tab === 'categorias' && <CategoriesTab canManage={hasPermission('billing.categories.manage')} />}
        {tab === 'tasas' && <RatesTab canManage={hasPermission('exchange_rates.manage')} />}
        {tab === 'series' && <SeriesTab canManage={hasPermission('billing.series.manage')} />}
      </div>
    </div>
  );
}
