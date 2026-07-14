export type PageQuery = { limit?: string; offset?: string };

// Clamped limit/offset for list endpoints. Defaults match each endpoint's
// previous hardcoded LIMIT so existing clients see no change; the cap stops
// a bad query from dragging the whole table through JSON.
export function pageParams(query: PageQuery | undefined, defaults: { limit: number; maxLimit: number }) {
  const limitRaw = Number(query?.limit);
  const offsetRaw = Number(query?.offset);
  const limit = Number.isInteger(limitRaw) && limitRaw >= 1 ? Math.min(limitRaw, defaults.maxLimit) : defaults.limit;
  const offset = Number.isInteger(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0;
  return { limit, offset };
}
