import { useCallback, useEffect, useRef, useState } from 'react';
import { jsonFetch } from './api.js';
import { toast } from './toast.js';
import type { PfsenseDashboard, ProxmoxMetrics } from '../types.js';

type MetricsState = {
  metrics: ProxmoxMetrics | null;
  pfsense: PfsenseDashboard | null;
  updatedAt: number | null;
  loading: boolean;
};

// Live-metrics polling, active only while the Metrics view is open. The
// AbortController closes the old race where switching timeframes could let a
// stale in-flight response overwrite the fresh one.
export function useMetricsPolling(options: { active: boolean; timeframe: string; autoRefresh: boolean }) {
  const { active, timeframe, autoRefresh } = options;
  const [state, setState] = useState<MetricsState>({ metrics: null, pfsense: null, updatedAt: null, loading: false });
  const errorToastShown = useRef(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setState(current => ({ ...current, loading: true }));
    try {
      const [metrics, pfsense] = await Promise.all([
        jsonFetch<ProxmoxMetrics>(`/api/proxmox/metrics?timeframe=${encodeURIComponent(timeframe)}`, { signal }),
        jsonFetch<PfsenseDashboard>('/api/pfsense/dashboard', { signal })
      ]);
      errorToastShown.current = false;
      setState({ metrics, pfsense, updatedAt: Date.now(), loading: false });
    } catch (error) {
      if (signal?.aborted) return;
      setState(current => ({ ...current, loading: false }));
      // Polling every 10s: report the first failure, stay quiet until it heals.
      if (!errorToastShown.current) {
        errorToastShown.current = true;
        toast.error(error instanceof Error ? error.message : 'Failed to load metrics');
      }
    }
  }, [timeframe]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void load(controller.signal);
    const timer = autoRefresh ? window.setInterval(() => void load(controller.signal), 10_000) : null;
    return () => {
      controller.abort();
      if (timer) window.clearInterval(timer);
    };
  }, [active, autoRefresh, load]);

  const refresh = useCallback(() => { void load(); }, [load]);

  return { ...state, refresh };
}
