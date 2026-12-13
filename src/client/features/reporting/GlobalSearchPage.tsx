import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SEARCH_CATEGORY_VALUES, type SearchCategory } from '../../../shared/reporting';
import type { GlobalSearchResponse } from '../../../shared/schemas/reporting';
import { toClientError } from '../../api/client';
import { fetchGlobalSearch } from '../../api/reporting';
import { Alert, Button, EmptyState, INPUT_CLASS, TableSkeleton } from '../../components/ui';
import { SEARCH_CATEGORY_LABELS } from './reportingUi';

/**
 * Vista dedicada de Búsqueda Global Multisectorial (`/buscar`, `FR-41`, `FR-69`).
 */
export default function GlobalSearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQ = searchParams.get('q') ?? '';
  const [inputValue, setInputValue] = useState(initialQ);
  const [selectedCategories, setSelectedCategories] = useState<SearchCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<GlobalSearchResponse | null>(null);

  const activeQuery = searchParams.get('q')?.trim() ?? '';

  useEffect(() => {
    setInputValue(activeQuery);
  }, [activeQuery]);

  useEffect(() => {
    if (activeQuery.length < 2) {
      setData(null);
      setError(null);
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetchGlobalSearch({
      q: activeQuery,
      categories: selectedCategories.length > 0 ? selectedCategories : undefined,
      limitPerCategory: 15,
      signal: controller.signal,
    })
      .then((res) => setData(res))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(toClientError(err).message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [activeQuery, selectedCategories]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const next = inputValue.trim();
    if (next.length === 0) {
      setSearchParams({});
    } else {
      setSearchParams({ q: next });
    }
  };

  const toggleCategory = (cat: SearchCategory) => {
    setSelectedCategories((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]));
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Búsqueda Global</h1>
          <p className="mt-1 text-sm text-slate-600">
            Localice al instante clientes, contactos, facturas, presupuestos, suscripciones, cobros e incidencias dentro de su alcance autorizado.
          </p>
        </div>
        {data !== null && (
          <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700">
            {data.alcance === 'GLOBAL' ? 'Alcance: Global TurbineH' : 'Alcance: Mi cartera y delegaciones'}
          </span>
        )}
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
          <input
            type="search"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder="Ej.: Norte, FAC-2026-000001, B-29000101, SEPA-2026..."
            aria-label="Buscar en InvoiceH"
            className={`${INPUT_CLASS} flex-1`}
          />
          <Button type="submit" busy={loading} busyLabel="Buscando…">
            Buscar
          </Button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Categorías:</span>
          <button
            type="button"
            onClick={() => setSelectedCategories([])}
            className={[
              'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
              selectedCategories.length === 0
                ? 'bg-brand-700 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100',
            ].join(' ')}
          >
            Todas
          </button>
          {SEARCH_CATEGORY_VALUES.map((cat) => {
            const active = selectedCategories.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => toggleCategory(cat)}
                className={[
                  'rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                  active
                    ? 'bg-brand-700 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                ].join(' ')}
              >
                {SEARCH_CATEGORY_LABELS[cat]}
              </button>
            );
          })}
        </div>
      </section>

      {error !== null && <Alert tone="error" title="Error en la búsqueda">{error}</Alert>}

      {activeQuery.length < 2 && (
        <EmptyState
          title="Introduzca un término de búsqueda"
          description="Escriba al menos 2 caracteres (nombre de cliente, número de factura, ID fiscal, referencia de cobro o incidencia)."
        />
      )}

      {loading && <TableSkeleton rows={6} />}

      {!loading && data !== null && data.totalResults === 0 && (
        <EmptyState
          title={`No se encontraron resultados para “${data.q}”`}
          description="Pruebe con otro término o amplíe las categorías seleccionadas."
        />
      )}

      {!loading && data !== null && data.totalResults > 0 && (
        <div className="space-y-5">
          <p className="text-sm text-slate-600">
            Se encontraron <span className="font-semibold text-slate-900">{data.totalResults}</span> resultados para{' '}
            <span className="font-semibold text-slate-900">«{data.q}»</span>.
          </p>

          {data.groups
            .filter((g) => g.items.length > 0)
            .map((group) => (
              <section key={group.category} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
                  <h2 className="text-sm font-semibold text-slate-900">{SEARCH_CATEGORY_LABELS[group.category]}</h2>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                    {group.total}
                  </span>
                </header>
                <ul className="divide-y divide-slate-100">
                  {group.items.map((item) => (
                    <li key={`${item.category}-${item.id}`}>
                      <Link
                        to={item.route}
                        className="flex flex-col gap-1 px-5 py-3.5 transition-colors hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-brand-700">{item.title}</p>
                          <p className="truncate text-xs text-slate-600">{item.subtitle}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {item.badge !== null && (
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                              {item.badge}
                            </span>
                          )}
                          <span className="text-xs font-medium text-brand-700">Abrir →</span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
        </div>
      )}
    </div>
  );
}
