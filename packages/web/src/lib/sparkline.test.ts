import { describe, expect, it } from 'vitest';
import { buildSparkline } from './sparkline.js';

describe('buildSparkline', () => {
  it('maps a rising series across the full height', () => {
    const geo = buildSparkline([0, 0.5, 1], 100, 10);
    // First point at min -> bottom (y=height), last at max -> top (y=0).
    expect(geo.path.startsWith('M0.00,10.00')).toBe(true);
    expect(geo.lastPoint).toEqual({ x: 100, y: 0 });
  });

  it('respects an explicit domain so a flat-high line reads as high', () => {
    const geo = buildSparkline([0.9, 0.9, 0.9], 100, 10, [0, 1]);
    // 0.9 of full height from the top -> y = 10 - 0.9*10 = 1.
    expect(geo.lastPoint?.y).toBeCloseTo(1, 5);
  });

  it('breaks the line on null gaps instead of dropping to zero', () => {
    const geo = buildSparkline([1, null, 1], 100, 10, [0, 1]);
    // A move command appears twice: the gap restarts the pen.
    expect((geo.path.match(/M/g) ?? []).length).toBe(2);
  });

  it('returns empty geometry for an all-null or empty series', () => {
    expect(buildSparkline([null, null], 100, 10)).toEqual({ path: '', areaPath: '', lastPoint: null });
    expect(buildSparkline([], 100, 10)).toEqual({ path: '', areaPath: '', lastPoint: null });
  });
});
