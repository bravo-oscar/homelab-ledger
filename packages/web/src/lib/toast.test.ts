import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { dismissToast, resetToastsForTests, toast, useToasts } from './toast.js';

afterEach(() => {
  cleanup();
  resetToastsForTests();
  vi.useRealTimers();
});

describe('toasts', () => {
  it('auto-expires successes before errors and supports manual dismissal', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToasts());

    act(() => {
      toast.success('Saved.');
      toast.error('Broke.');
    });
    expect(result.current).toHaveLength(2);

    act(() => { vi.advanceTimersByTime(5000); });
    expect(result.current).toHaveLength(1);
    expect(result.current[0].kind).toBe('error');

    act(() => { dismissToast(result.current[0].id); });
    expect(result.current).toHaveLength(0);
  });

  it('expires errors after their longer window', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToasts());
    act(() => { toast.error('Broke.'); });
    act(() => { vi.advanceTimersByTime(8100); });
    expect(result.current).toHaveLength(0);
  });
});
