import type { AuditEntry } from '../types.js';

type AuditLogViewProps = {
  entries: AuditEntry[];
  busy: string | null;
  onRefresh: () => void;
};

export function AuditLogView({ entries, busy, onRefresh }: AuditLogViewProps) {
  return <section className="panel">
    <div className="panelHeader"><h2>Audit Log</h2><span>last {entries.length} mutations</span></div>
    <p className="muted">Every POST/PUT/DELETE against the API, newest first. The actor comes from the <code>Remote-User</code> header when a reverse proxy passes one; otherwise requests show as anonymous. Entries are pruned after the audit retention window.</p>
    <div className="formActions"><button className="secondary" disabled={busy === 'audit'} onClick={onRefresh}>{busy === 'audit' ? 'Refreshing...' : 'Refresh'}</button></div>
    <div className="checkList">
      {entries.map(entry => <article className="checkCard" key={entry.id}>
        <div>
          <div className="cardTitle"><strong>{entry.action}</strong><span className="muted">{entry.occurred_at}</span></div>
          <span>{entry.actor} via {entry.source}{entry.request_id ? ` · ${entry.request_id}` : ''}</span>
          {entry.notes && <span className="muted">{entry.notes}</span>}
        </div>
      </article>)}
      {entries.length === 0 && <p className="muted">No audit entries loaded yet.</p>}
    </div>
  </section>;
}
