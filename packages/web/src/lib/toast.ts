import { useSyncExternalStore } from 'react';

// App-wide transient feedback. Replaces the previous six ad-hoc message
// channels (global error banner, opsMessage, copyStatus, ...) with one
// dismissible, auto-expiring stack rendered by ToastHost.
export type Toast = { id: number; kind: 'success' | 'error' | 'info'; message: string };

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit() {
  for (const listener of listeners) listener();
}

function push(kind: Toast['kind'], message: string): number {
  const id = nextId++;
  toasts = [...toasts, { id, kind, message }];
  // Errors linger longer; everything can also be dismissed by hand.
  const ttl = kind === 'error' ? 8000 : 4500;
  timers.set(id, setTimeout(() => dismissToast(id), ttl));
  emit();
  return id;
}

export const toast = {
  success: (message: string) => push('success', message),
  error: (message: string) => push('error', message),
  info: (message: string) => push('info', message)
};

export function toastError(error: unknown, fallback: string) {
  toast.error(error instanceof Error ? error.message : fallback);
}

export function dismissToast(id: number) {
  const timer = timers.get(id);
  if (timer) clearTimeout(timer);
  timers.delete(id);
  if (!toasts.some(item => item.id === id)) return;
  toasts = toasts.filter(item => item.id !== id);
  emit();
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    callback => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => toasts
  );
}

export function resetToastsForTests() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  toasts = [];
}
