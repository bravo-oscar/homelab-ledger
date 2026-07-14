import { formatLocal, parseDbTime, timeAgo } from '../lib/dates.js';

// Relative timestamp with the exact local time on hover; unparseable values
// render as-is instead of vanishing.
export function When({ value }: { value: string | null | undefined }) {
  const timestamp = parseDbTime(value);
  if (timestamp === null) return <>{value ?? ''}</>;
  return <time dateTime={new Date(timestamp).toISOString()} title={formatLocal(value)}>{timeAgo(value)}</time>;
}
