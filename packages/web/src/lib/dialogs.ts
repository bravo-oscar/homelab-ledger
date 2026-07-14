import { useSyncExternalStore } from 'react';

// Promise-based modal confirm/prompt, replacing window.confirm/window.prompt.
// One dialog at a time; opening a new one cancels the pending one.
export type DialogRequest = {
  id: number;
  kind: 'confirm' | 'prompt';
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  defaultValue: string;
};

let active: DialogRequest | null = null;
let resolver: ((value: boolean | string | null) => void) | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function open(request: Omit<DialogRequest, 'id'>): Promise<boolean | string | null> {
  if (resolver) resolver(active?.kind === 'prompt' ? null : false);
  active = { ...request, id: nextId++ };
  const promise = new Promise<boolean | string | null>(resolve => {
    resolver = resolve;
  });
  emit();
  return promise;
}

export function confirmDialog(options: { title: string; message?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean }): Promise<boolean> {
  return open({
    kind: 'confirm',
    title: options.title,
    message: options.message ?? '',
    confirmLabel: options.confirmLabel ?? 'Confirm',
    cancelLabel: options.cancelLabel ?? 'Cancel',
    danger: options.danger ?? false,
    defaultValue: ''
  }) as Promise<boolean>;
}

export function promptDialog(options: { title: string; message?: string; defaultValue?: string; confirmLabel?: string; cancelLabel?: string }): Promise<string | null> {
  return open({
    kind: 'prompt',
    title: options.title,
    message: options.message ?? '',
    confirmLabel: options.confirmLabel ?? 'Save',
    cancelLabel: options.cancelLabel ?? 'Cancel',
    danger: false,
    defaultValue: options.defaultValue ?? ''
  }) as Promise<string | null>;
}

export function settleDialog(value: boolean | string | null) {
  if (!resolver) return;
  const resolve = resolver;
  resolver = null;
  active = null;
  emit();
  resolve(value);
}

export function useActiveDialog(): DialogRequest | null {
  return useSyncExternalStore(
    callback => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => active
  );
}

export function resetDialogsForTests() {
  resolver = null;
  active = null;
}
