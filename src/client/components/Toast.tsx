import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  onUndo?: () => void | Promise<void>;
}

interface ToastContextValue {
  /** Muestra un aviso temporal; con `onUndo` añade el botón «Deshacer» (FR-42). */
  show: (message: string, options?: { tone?: ToastTone; onUndo?: () => void | Promise<void>; durationMs?: number }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONES: Readonly<Record<ToastTone, string>> = {
  success: 'border-emerald-200 bg-white text-slate-900',
  error: 'border-red-200 bg-red-50 text-red-900',
  info: 'border-slate-200 bg-white text-slate-900',
};

function ToastView({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }) {
  const [busy, setBusy] = useState(false);
  const undo = async () => {
    if (item.onUndo === undefined || busy) return;
    setBusy(true);
    try {
      await item.onUndo();
    } finally {
      onDismiss();
    }
  };
  return (
    <div role="status" className={`pointer-events-auto flex items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${TONES[item.tone]}`}>
      <p className="flex-1">{item.message}</p>
      {item.onUndo !== undefined && (
        <button
          type="button"
          onClick={() => void undo()}
          disabled={busy}
          className="rounded-md px-2 py-1 text-sm font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-60"
        >
          {busy ? 'Deshaciendo…' : 'Deshacer'}
        </button>
      )}
      <button type="button" onClick={onDismiss} aria-label="Cerrar aviso" className="rounded-md px-1.5 text-slate-400 hover:text-slate-700">
        ×
      </button>
    </div>
  );
}

/** Pila de avisos accesible (región `aria-live`) para acciones reversibles con «Deshacer». */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const counter = useRef(0);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const show = useCallback<ToastContextValue['show']>(
    (message, options = {}) => {
      counter.current += 1;
      const id = counter.current;
      const item: ToastItem = { id, message, tone: options.tone ?? 'success', ...(options.onUndo ? { onUndo: options.onUndo } : {}) };
      setItems((current) => [...current.slice(-2), item]);
      timers.current.set(id, window.setTimeout(() => dismiss(id), options.durationMs ?? (options.onUndo ? 7000 : 4000)));
    },
    [dismiss],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
    };
  }, []);

  const value = useMemo(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end">
        {items.map((item) => (
          <div key={item.id} className="w-full max-w-sm">
            <ToastView item={item} onDismiss={() => dismiss(item.id)} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (ctx === null) throw new Error('useToast() debe usarse dentro de <ToastProvider>.');
  return ctx;
}
