import { statusClass } from '../lib/ledgerUi.js';
import type { NotificationPreview } from '../types.js';

type NotificationPreviewPanelProps = {
  preview: NotificationPreview | null;
  busy: boolean;
  onRefresh: () => void;
};

function severityStatus(severity: string) {
  if (severity === 'critical') return 'down';
  if (severity === 'warning') return 'degraded';
  return 'healthy';
}

export function NotificationPreviewPanel({ preview, busy, onRefresh }: NotificationPreviewPanelProps) {
  const events = preview?.events ?? [];
  return <section className="panel"><div className="panelHeader"><h2>Notification Preview</h2><span>{preview?.config.enabled ? 'enabled' : 'dry-run / disabled'}</span></div><p className="muted">Safe preview only. This shows what Ledger would notify on. No webhook or external delivery happens from this panel.</p><div className="summaryCards"><article><span>Provider</span><strong>{preview?.config.provider ?? '-'}</strong><p>{preview?.config.webhookConfigured ? 'Webhook URL configured.' : 'No webhook URL configured.'}</p></article><article><span>Mode</span><strong>{preview?.config.dryRun === false ? 'live-ready' : 'dry-run'}</strong><p>Delivery should stay opt-in until the rules are tuned.</p></article><article><span>Events</span><strong>{events.length || '-'}</strong><p>Current notification-worthy items.</p></article></div><div className="formActions"><button className="secondary" disabled={busy} onClick={onRefresh}>{busy ? 'Refreshing...' : 'Refresh preview'}</button></div><div className="checkList">{events.map(event => <article className="checkCard" key={`${event.source}-${event.title}`}><div><div className="cardTitle"><strong>{event.title}</strong><span className={statusClass(severityStatus(event.severity))}>{event.severity}</span></div><span>{event.source}</span><p className="checkMessage">{event.detail}</p></div></article>)}{events.length === 0 && <p className="muted">No preview data loaded yet.</p>}</div></section>;
}
