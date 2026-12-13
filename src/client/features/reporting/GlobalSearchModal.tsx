import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { GlobalSearchResponse, SearchResultItemDto } from '../../../shared/schemas/reporting';
import { toClientError } from '../../api/client';
import { fetchGlobalSearch } from '../../api/reporting';
import { Alert, Spinner } from '../../components/ui';
import { SEARCH_CATEGORY_LABELS } from './reportingUi';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Modal de búsqueda global multisectorial (`Ctrl+K` / `Cmd+K`, `FR-41`, `FR-69`).
 * Debounce de 250 ms, resultados agrupados por categoría y navegación con teclado (`↑`/`↓`/`Enter`/`Esc`).
 */
export default function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<GlobalSearchResponse | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const flatItems = useMemo<SearchResultItemDto[]>(() => {
    if (!data) return [];
    return data.groups.flatMap((g) => g.items);
  }, [data]);

  useEffect(() => {
    if (!open) return undefined;
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    document.body.style.overflow = 'hidden';
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = '';
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setData(null);
      setError(null);
      setLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      fetchGlobalSearch({ q: trimmed, limitPerCategory: 4, signal: controller.signal })
        .then((res) => {
          setData(res);
          setActiveIndex(0);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setError(toClientError(err).message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  if (!open) return null;

  const handleSelect = (item: SearchResultItemDto) => {
    onClose();
    void navigate(item.route);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (flatItems.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatItems.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
    } else if (event.key === 'Enter') {
      const selected = flatItems[activeIndex];
      if (selected) {
        event.preventDefault();
        handleSelect(selected);
      }
    }
  };

  let runningIndex = -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-14 sm:pt-20"
      onKeyDown={handleKeyDown}
    >
      <div className="absolute inset-0 bg-slate-950/60" aria-hidden="true" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Búsqueda global rápida"
        className="relative flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            className="h-5 w-5 shrink-0 text-slate-400"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar clientes, facturas, presupuestos, suscripciones, cobros o incidencias…"
            aria-label="Término de búsqueda global"
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {loading && <Spinner className="h-4 w-4 shrink-0 border-2 text-brand-700" />}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
          >
            Esc
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {error !== null && <Alert tone="error" title="Error al buscar">{error}</Alert>}

          {query.trim().length < 2 && error === null && (
            <div className="px-3 py-8 text-center text-sm text-slate-500">
              Escriba al menos <span className="font-semibold text-slate-700">2 caracteres</span> para buscar en toda su área autorizada.
            </div>
          )}

          {query.trim().length >= 2 && !loading && error === null && data !== null && data.totalResults === 0 && (
            <div className="px-3 py-8 text-center text-sm text-slate-500">
              No se encontraron resultados para «{data.q}».
            </div>
          )}

          {data !== null && data.totalResults > 0 && (
            <div className="space-y-4">
              {data.groups
                .filter((g) => g.items.length > 0)
                .map((group) => (
                  <section key={group.category}>
                    <div className="mb-1.5 flex items-center justify-between px-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {SEARCH_CATEGORY_LABELS[group.category]}
                      </h3>
                      <span className="text-xs text-slate-400">{group.total} coincidencia{group.total === 1 ? '' : 's'}</span>
                    </div>
                    <ul className="space-y-1">
                      {group.items.map((item) => {
                        runningIndex += 1;
                        const idx = runningIndex;
                        const isActive = idx === activeIndex;
                        return (
                          <li key={`${item.category}-${item.id}`}>
                            <button
                              type="button"
                              onMouseEnter={() => setActiveIndex(idx)}
                              onClick={() => handleSelect(item)}
                              className={[
                                'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors',
                                isActive ? 'bg-brand-50 text-brand-900' : 'text-slate-800 hover:bg-slate-50',
                              ].join(' ')}
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium">{item.title}</p>
                                <p className="truncate text-xs text-slate-500">{item.subtitle}</p>
                              </div>
                              {item.badge !== null && (
                                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                  {item.badge}
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-500">
          <span>↑↓ navegar · Enter abrir · Esc cerrar</span>
          <Link
            to={query.trim().length >= 2 ? `/buscar?q=${encodeURIComponent(query.trim())}` : '/buscar'}
            onClick={onClose}
            className="font-semibold text-brand-700 hover:underline"
          >
            Ver todos los resultados en /buscar →
          </Link>
        </footer>
      </div>
    </div>
  );
}
