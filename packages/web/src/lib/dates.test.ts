import { describe, expect, it } from 'vitest';
import { daysUntil, parseDbTime, timeAgo } from './dates.js';

describe('dates', () => {
  it('parses SQLite UTC timestamps as UTC, not local time', () => {
    expect(parseDbTime('2026-07-13 12:00:00')).toBe(Date.parse('2026-07-13T12:00:00Z'));
  });

  it('parses ISO strings and dates, and rejects garbage', () => {
    expect(parseDbTime('2026-07-13T12:00:00.000Z')).toBe(Date.parse('2026-07-13T12:00:00Z'));
    expect(parseDbTime('2026-07-13')).not.toBeNull();
    expect(parseDbTime('not-a-date')).toBeNull();
    expect(parseDbTime('')).toBeNull();
    expect(parseDbTime(null)).toBeNull();
  });

  it('renders relative times in both directions', () => {
    const now = Date.parse('2026-07-13T12:00:00Z');
    expect(timeAgo('2026-07-13 11:57:00', now)).toBe('3m ago');
    expect(timeAgo('2026-07-13 09:00:00', now)).toBe('3h ago');
    expect(timeAgo('2026-07-10 12:00:00', now)).toBe('3d ago');
    expect(timeAgo('2026-07-13 13:30:00', now)).toBe('in 1h');
    expect(timeAgo('2026-07-13 11:59:40', now)).toBe('just now');
    expect(timeAgo('garbage', now)).toBe('garbage');
  });

  it('computes whole days until a date', () => {
    const now = Date.parse('2026-07-13T12:00:00Z');
    expect(daysUntil('2026-07-20 12:00:00', now)).toBe(7);
    expect(daysUntil('2026-07-10 12:00:00', now)).toBe(-3);
    expect(daysUntil(null, now)).toBeNull();
  });
});
