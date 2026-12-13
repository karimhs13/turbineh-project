import { useEffect, useState } from 'react';

/** Devuelve `value` tras `delayMs` sin cambios (búsqueda en servidor sin una petición por tecla). */
export function useDebouncedValue<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
