import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { invalidate, resetStoreForTests, useResource, useStoreOverview } from './apiStore.js';

function okResponse(data: unknown) {
  return { ok: true, status: 200, statusText: 'OK', json: async () => data };
}

function errResponse(status: number, error: string) {
  return { ok: false, status, statusText: 'ERR', json: async () => ({ error }) };
}

afterEach(() => {
  cleanup();
  resetStoreForTests();
  vi.unstubAllGlobals();
});

describe('apiStore', () => {
  it('fetches on first subscribe and exposes the data', async () => {
    const fetchMock = vi.fn(async (url: string) => okResponse([{ id: 1 }]) as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useResource<Array<{ id: number }>>('hosts'));
    await waitFor(() => expect(result.current.data).toEqual([{ id: 1 }]));
    expect(result.current.error).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/hosts');
  });

  it('keeps stale data when a refresh fails and isolates the failure to its key', async () => {
    let failServices = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/services') return failServices ? errResponse(500, 'connector down') : okResponse([{ id: 5 }]);
      return okResponse([{ id: 9 }]);
    }));

    const services = renderHook(() => useResource<Array<{ id: number }>>('services'));
    const hosts = renderHook(() => useResource<Array<{ id: number }>>('hosts'));
    const overview = renderHook(() => useStoreOverview());
    await waitFor(() => expect(services.result.current.data).toEqual([{ id: 5 }]));
    await waitFor(() => expect(hosts.result.current.data).toEqual([{ id: 9 }]));

    failServices = true;
    act(() => { invalidate('services'); });
    await waitFor(() => expect(services.result.current.error).toBe('connector down'));

    // Stale beats blank: the old rows are still there, and hosts is untouched.
    expect(services.result.current.data).toEqual([{ id: 5 }]);
    expect(hosts.result.current.error).toBeNull();
    expect(overview.result.current.failing.map(item => item.key)).toEqual(['services']);
  });

  it('only refetches keys that were actually loaded', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      return okResponse([]);
    }));

    const { result } = renderHook(() => useResource('hosts'));
    await waitFor(() => expect(result.current.fetchedAt).not.toBeNull());

    act(() => { invalidate('checks', 'hosts'); });
    await waitFor(() => expect(urls.filter(url => url === '/api/hosts')).toHaveLength(2));
    expect(urls.filter(url => url === '/api/checks')).toHaveLength(0);
  });
});
