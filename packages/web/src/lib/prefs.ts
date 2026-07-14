import { useCallback, useState } from 'react';

// UI preferences that should survive a reload but don't belong in the URL
// (nav collapsed, admin mode, metrics timeframe, proxy planner inputs).
export function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(`ledger:${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writePref<T>(key: string, value: T) {
  try {
    window.localStorage.setItem(`ledger:${key}`, JSON.stringify(value));
  } catch {
    // Private mode / storage full: the preference just won't stick.
  }
}

export function usePref<T>(key: string, fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => readPref(key, fallback));
  const set = useCallback((next: T) => {
    setValue(next);
    writePref(key, next);
  }, [key]);
  return [value, set];
}
