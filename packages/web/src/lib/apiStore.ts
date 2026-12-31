import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { jsonFetch } from './api.js';

// One cache entry per API endpoint. Each entry loads, fails, and refreshes
// independently, so one down connector degrades one panel instead of blanking
// the whole app (the old single Promise.all did exactly that). On refresh
// failure the previous data is kept and the error is reported alongside it.
export type ResourceKey =
  | 'summary' | 'hosts' | 'services' | 'incidents' | 'checks' | 'candidates'
  | 'dependencies' | 'recoveryPoints' | 'backupArtifacts' | 'blastRadius'
  | 'proxmox' | 'notificationPreview' | 'maintenanceWindows' | 'docker' | 'audit'
  | 'systemInfo' | 'notificationHistory';

const RESOURCE_PATHS: Record<ResourceKey, string> = {
  summary: '/api/summary',
  hosts: '/api/hosts',
  services: '/api/services',
  incidents: '/api/incidents',
  checks: '/api/checks',
  candidates: '/api/discovery/candidates',
  dependencies: '/api/dependencies',
  recoveryPoints: '/api/recovery-points',
  backupArtifacts: '/api/backup-artifacts',
  blastRadius: '/api/dependencies/blast-radius',
  proxmox: '/api/proxmox/dashboard',
  notificationPreview: '/api/notifications/preview',
  maintenanceWindows: '/api/maintenance-windows',
  docker: '/api/docker/containers',
  audit: '/api/audit-log',
  systemInfo: '/api/system/info',
  notificationHistory: '/api/notifications/history'
};

// Keys the always-visible chrome depends on; the App shell auto-refreshes
// these on an interval while the tab is visible.
export const CORE_KEYS: ResourceKey[] = ['summary', 'hosts', 'services', 'incidents', 'checks', 'docker', 'maintenanceWindows'];

export type ResourceState<T = unknown> = {
  data: T | undefined;
  error: string | null;
  loading: boolean;
  fetchedAt: number | null;
};

type Entry = {
  snapshot: ResourceState;
  promise: Promise<void> | null;
  refetchQueued: boolean;
  listeners: Set<() => void>;
};

const STALE_MS = 30_000;

const entries = new Map<ResourceKey, Entry>();

export type StoreOverview = {
  lastUpdatedAt: number | null;
  failing: Array<{ key: ResourceKey; error: string }>;
  pending: number;
};

let overview: StoreOverview = { lastUpdatedAt: null, failing: [], pending: 0 };
const overviewListeners = new Set<() => void>();

function entry(key: ResourceKey): Entry {
  let existing = entries.get(key);
  if (!existing) {
    existing = {
      snapshot: { data: undefined, error: null, loading: false, fetchedAt: null },
      promise: null,
      refetchQueued: false,
      listeners: new Set()
    };
    entries.set(key, existing);
  }
  return existing;
}

function recomputeOverview() {
  let lastUpdatedAt: number | null = null;
  let pending = 0;
  const failing: StoreOverview['failing'] = [];
  for (const [key, item] of entries) {
    if (item.snapshot.fetchedAt && (!lastUpdatedAt || item.snapshot.fetchedAt > lastUpdatedAt)) lastUpdatedAt = item.snapshot.fetchedAt;
    if (item.snapshot.error) failing.push({ key, error: item.snapshot.error });
    if (item.snapshot.loading) pending += 1;
  }
  overview = { lastUpdatedAt, failing, pending };
  for (const listener of overviewListeners) listener();
}

function setState(key: ResourceKey, patch: Partial<ResourceState>) {
  const item = entry(key);
  item.snapshot = { ...item.snapshot, ...patch };
  for (const listener of item.listeners) listener();
  recomputeOverview();
}

function fetchResource(key: ResourceKey): Promise<void> {
  const item = entry(key);
  if (item.promise) {
    // A refresh requested mid-flight runs again once the current one lands,
    // so invalidate() after a mutation can never be swallowed.
    item.refetchQueued = true;
    return item.promise;
  }
  setState(key, { loading: true });
  item.promise = (async () => {
    try {
      const data = await jsonFetch<unknown>(RESOURCE_PATHS[key]);
      setState(key, { data, error: null, loading: false, fetchedAt: Date.now() });
    } catch (error) {
      // Keep the previous data: stale beats blank while a feed is down.
      setState(key, { error: error instanceof Error ? error.message : 'Request failed', loading: false });
    } finally {
      item.promise = null;
      if (item.refetchQueued) {
        item.refetchQueued = false;
        void fetchResource(key);
      }
    }
  })();
  return item.promise;
}

export function ensureFresh(key: ResourceKey) {
  const item = entry(key);
  if (item.promise) return;
  const { fetchedAt } = item.snapshot;
  if (fetchedAt && Date.now() - fetchedAt < STALE_MS) return;
  void fetchResource(key);
}

// Refetch after a mutation. Keys that were never loaded (no subscriber ever
// asked) are skipped — they will fetch on first use anyway.
export function invalidate(...keys: ResourceKey[]) {
  for (const key of keys) {
    const item = entries.get(key);
    if (!item) continue;
    if (item.snapshot.fetchedAt !== null || item.listeners.size > 0 || item.promise) void fetchResource(key);
  }
}

function subscribe(key: ResourceKey, callback: () => void) {
  const item = entry(key);
  item.listeners.add(callback);
  return () => item.listeners.delete(callback);
}

export function useResource<T>(key: ResourceKey, options: { enabled?: boolean } = {}): ResourceState<T> {
  const enabled = options.enabled ?? true;
  const subscribeToKey = useCallback((callback: () => void) => subscribe(key, callback), [key]);
  const getSnapshot = useCallback(() => entry(key).snapshot, [key]);
  const state = useSyncExternalStore(subscribeToKey, getSnapshot) as ResourceState<T>;
  useEffect(() => {
    if (enabled) ensureFresh(key);
  }, [key, enabled]);
  return state;
}

export function useStoreOverview(): StoreOverview {
  return useSyncExternalStore(
    callback => {
      overviewListeners.add(callback);
      return () => overviewListeners.delete(callback);
    },
    () => overview
  );
}

export function resetStoreForTests() {
  entries.clear();
  overview = { lastUpdatedAt: null, failing: [], pending: 0 };
}
