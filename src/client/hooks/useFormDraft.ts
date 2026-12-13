import { useCallback, useEffect, useRef, useState } from 'react';

const DRAFT_PREFIX = 'invoiceh:draft:';

interface StoredDraft<T> {
  value: T;
  savedAt: string;
  /** Versión del registro en servidor cuando se guardó el borrador (edición). */
  baseVersion: number | null;
}

export interface FormDraftState<T> {
  /** Borrador pendiente de recuperar al abrir el formulario (o `null`). */
  pending: StoredDraft<T> | null;
  /** Hora del último autoguardado de esta sesión del formulario. */
  lastSavedAt: Date | null;
  restore: () => T | null;
  discard: () => void;
  /** Elimina el borrador tras un guardado correcto en servidor. */
  clear: () => void;
}

function readDraft<T>(key: string): StoredDraft<T> | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_PREFIX + key);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed !== null && typeof parsed === 'object' && 'value' in parsed && 'savedAt' in parsed) {
      return parsed as StoredDraft<T>;
    }
  } catch {
    // Borrador corrupto o almacenamiento no disponible: se ignora.
  }
  return null;
}

/**
 * Autoguardado de borradores de formulario en `localStorage` (FR-40, NFR-49) con debounce.
 * No guarda nada hasta que el usuario modifica el formulario (`dirty`), y ofrece recuperar o descartar
 * el borrador previo al volver a abrir el formulario.
 */
export function useFormDraft<T>(key: string, value: T, options: { dirty: boolean; baseVersion?: number | null; delayMs?: number }): FormDraftState<T> {
  const { dirty, baseVersion = null, delayMs = 600 } = options;
  const [pending, setPending] = useState<StoredDraft<T> | null>(() => readDraft<T>(key));
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const keyRef = useRef(key);

  useEffect(() => {
    if (keyRef.current !== key) {
      keyRef.current = key;
      setPending(readDraft<T>(key));
      setLastSavedAt(null);
    }
  }, [key]);

  useEffect(() => {
    if (!dirty) return undefined;
    const timer = window.setTimeout(() => {
      const draft: StoredDraft<T> = { value, savedAt: new Date().toISOString(), baseVersion };
      try {
        window.localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify(draft));
        setLastSavedAt(new Date());
      } catch {
        // Cuota excedida o modo privado: el formulario sigue funcionando sin autoguardado.
      }
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [key, value, dirty, baseVersion, delayMs]);

  const clear = useCallback(() => {
    window.localStorage.removeItem(DRAFT_PREFIX + key);
    setPending(null);
    setLastSavedAt(null);
  }, [key]);

  const discard = useCallback(() => {
    window.localStorage.removeItem(DRAFT_PREFIX + key);
    setPending(null);
  }, [key]);

  const restore = useCallback((): T | null => {
    const draft = pending;
    setPending(null);
    return draft?.value ?? null;
  }, [pending]);

  return { pending, lastSavedAt, restore, discard, clear };
}
