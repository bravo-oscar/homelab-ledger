import { useState } from 'react';
import { When } from './When.js';
import { jsonFetch } from '../lib/api.js';
import { toastError } from '../lib/toast.js';
import type { AuditEntry } from '../types.js';

const PAGE_SIZE = 200;

type AuditLogViewProps = {
  entries: AuditEntry[];
  busy: string | null;
  onRefresh: () => void;
};

export function AuditLogView({ entries, busy, onRefresh }: AuditLogViewProps) {
  const [query, setQuery] = useState('');
  const [older, setOlder] = useState<AuditEntry[]>([]);
  const [hasMore, setHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const combined = [...entries, ...older.filter(item => !entries.some(existing => existing.id === item.id))];
  const moreLikely = hasMore ?? entries.length >= PAGE_SIZE;

  async function loadOlder() {
    setLoadingOlder(true);
    try {
      const page = await jsonFetch<AuditEntry[]>(`/api/audit-log?limit=${PAGE_SIZE}&offset=${combined.length}`);
      setOlder(current => [...current, ...page.filter(item => !current.some(existing => existing.id === item.id) && !entries.some(existing => existing.id === item.id))]);
      setHasMore(page.length === PAGE_SIZE);
    } catch (error) {
      toastError(error, 'Failed to load older audit entries');
    } finally {
      setLoadingOlder(false);
    }
  }

  const trimmedQuery = query.trim().toLowerCase();
  const visible = combined.filter(entry =>
    trimmedQuery === '' || [entry.action, entry.actor, entry.source, entry.entity_type, entry.notes ?? ''].some(value => value.toLowerCase().includes(trimmedQuery))
  );

  return <section className="panel">
    <div className="panelHeader"><h2>Audit Log</h2><span>{visible.length} of {combined.length} loaded</span></div>
    <p className="muted">Every POST/PUT/DELETE against the API, newest first. The actor comes from the <code>Remote-User</code> header when a reverse proxy passes one; otherwise requests show as anonymous. Entries are pruned after the audit retention window.</p>
    <div className="formActions"><input className="listSearch" aria-label="Filter audit entries" placeholder="Filter by action, actor, notes..." value={query} onChange={event => setQuery(event.target.value)} /><button className="secondary" disabled={busy === 'audit'} onClick={onRefresh}>{busy === 'audit' ? 'Refreshing...' : 'Refresh'}</button></div>
    <div className="checkList">
      {visible.map(entry => <article className="checkCard" key={entry.id}>
        <div>
          <div className="cardTitle"><strong>{entry.action}</strong><span className="muted"><When value={entry.occurred_at} /></span></div>
          <span>{entry.actor} via {entry.source}{entry.request_id ? ` · ${entry.request_id}` : ''}</span>
          {entry.notes && <span className="muted">{entry.notes}</span>}
        </div>
      </article>)}
      {visible.length === 0 && <p className="muted">{combined.length === 0 ? 'No audit entries loaded yet.' : 'No entries match this filter.'}</p>}
    </div>
    {moreLikely && <div className="formActions"><button className="secondary small" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? 'Loading...' : 'Load older entries'}</button></div>}
  </section>;
}
