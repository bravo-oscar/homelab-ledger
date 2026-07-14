// SQLite CURRENT_TIMESTAMP writes 'YYYY-MM-DD HH:MM:SS' in UTC with no zone
// marker; JS would parse that as local time. Everything the API returns goes
// through here so timestamps render in the operator's timezone.
export function parseDbTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;
  const parsed = Date.parse(normalized);
  return Number.isNaN(parsed) ? null : parsed;
}

const UNITS: Array<[number, string]> = [
  [365 * 86_400_000, 'y'],
  [30 * 86_400_000, 'mo'],
  [86_400_000, 'd'],
  [3_600_000, 'h'],
  [60_000, 'm']
];

// '3h ago' / 'in 2d'; falls back to the raw string for unparseable values so
// nothing silently disappears.
export function timeAgo(value: string | null | undefined, nowMs = Date.now()): string {
  const timestamp = parseDbTime(value);
  if (timestamp === null) return value ?? '';
  const diff = nowMs - timestamp;
  const magnitude = Math.abs(diff);
  for (const [unitMs, label] of UNITS) {
    if (magnitude >= unitMs) {
      const count = Math.floor(magnitude / unitMs);
      return diff >= 0 ? `${count}${label} ago` : `in ${count}${label}`;
    }
  }
  return diff >= 0 ? 'just now' : 'in <1m';
}

export function formatLocal(value: string | null | undefined): string {
  const timestamp = parseDbTime(value);
  return timestamp === null ? (value ?? '') : new Date(timestamp).toLocaleString();
}

// Whole days from now until the given date; negative means it's in the past.
export function daysUntil(value: string | null | undefined, nowMs = Date.now()): number | null {
  const timestamp = parseDbTime(value);
  if (timestamp === null) return null;
  return Math.floor((timestamp - nowMs) / 86_400_000);
}
