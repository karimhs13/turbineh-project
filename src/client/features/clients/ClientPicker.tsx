import { useEffect, useState } from 'react';
import type { ClientSummary } from '../../../shared/schemas/clients';
import { listClients } from '../../api/clients';
import { INPUT_CLASS, Spinner } from '../../components/ui';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { ClientStateBadge } from './clientUi';

/** Buscador compacto de clientes (respeta el alcance de cartera del actor en servidor). */
export default function ClientPicker({
  label,
  value,
  onChange,
  excludeId,
  extraQuery,
}: {
  label: string;
  value: ClientSummary | null;
  onChange: (client: ClientSummary | null) => void;
  excludeId?: string | undefined;
  extraQuery?: Record<string, string>;
}) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<ClientSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const debounced = useDebouncedValue(search.trim(), 300);
  const extraKey = JSON.stringify(extraQuery ?? {});

  useEffect(() => {
    if (value !== null) return undefined;
    const controller = new AbortController();
    setLoading(true);
    listClients({ search: debounced, pageSize: 8, ...(JSON.parse(extraKey) as Record<string, string>) }, controller.signal)
      .then((data) => setResults(data.items.filter((c) => c.id !== excludeId)))
      .catch(() => setResults([]))
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [debounced, value, excludeId, extraKey]);

  if (value !== null) {
    return (
      <div className="space-y-1">
        <p className="text-sm font-medium text-slate-700">{label}</p>
        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900">{value.nombre}</p>
            <p className="truncate font-mono text-xs text-slate-500">{value.idFiscal}</p>
          </div>
          <button type="button" onClick={() => onChange(null)} className="text-xs font-semibold text-brand-700 hover:underline">
            Cambiar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-slate-700">{label}</span>
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar cliente…" className={INPUT_CLASS} />
      </label>
      <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white">
        {loading && (
          <li className="flex items-center gap-2 px-3 py-2 text-xs text-slate-500">
            <Spinner /> Buscando…
          </li>
        )}
        {!loading && results.length === 0 && <li className="px-3 py-2 text-xs text-slate-500">Sin resultados.</li>}
        {!loading &&
          results.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onChange(c)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-50">
                <span className="min-w-0">
                  <span className="block truncate text-sm text-slate-900">{c.nombre}</span>
                  <span className="block truncate font-mono text-xs text-slate-500">{c.idFiscal}</span>
                </span>
                <ClientStateBadge estado={c.estado} />
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}
