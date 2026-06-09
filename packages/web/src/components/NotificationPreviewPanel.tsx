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
  const bySeverity = ['critical', 'warning', 'info'].map(severity => ({ severity, events: events.filter(event => event.severity === severity) })).filter(group => group.events.length > 0);
  return <section className="panel"><div className="panelHeader"><h2>Notification Preview</h2><span>{preview?.config.enabled ? 'enabled' : 'dry-run / disabled'}{preview?.generatedAt ? ` · ${preview.generatedAt}` : ''}</span></div><p className="muted">Safe preview only. This shows what Ledger would notify on. No webhook or external delivery happens from this panel.</p><div className="summaryCards"><article><span>Provider</span><strong>{preview?.config.provider ?? '-'}</strong><p>{preview?.config.webhookConfigured ? 'Webhook URL configured.' : 'No webhook URL configured.'}</p></article><article><span>Mode</span><strong>{preview?.config.dryRun === false ? 'live-ready' : 'dry-run'}</strong><p>Delivery should stay opt-in until the rules are tuned.</p></article><article><span>Critical</span><strong>{preview?.counts?.critical ?? events.filter(event => event.severity === 'critical').length}</strong><p>Would page/alert first when delivery is enabled.</p></article><article><span>Warnings</span><strong>{preview?.counts?.warning ?? events.filter(event => event.severity === 'warning').length}</strong><p>Would roll into lower-noise operational summaries.</p></article><article><span>Info</span><strong>{preview?.counts?.info ?? events.filter(event => event.severity === 'info').length}</strong><p>Mostly proves the rule engine is alive.</p></article></div><div className="formActions"><button className="secondary" disabled={busy} onClick={onRefresh}>{busy ? 'Refreshing...' : 'Refresh preview'}</button></div><div className="checkList">{bySeverity.map(group => <details className="checkCard" open={group.severity !== 'info'} key={group.severity}><summary><div><div className="cardTitle"><strong>{group.severity}</strong><span className={statusClass(severityStatus(group.severity))}>{group.events.length}</span></div><span>{group.events.map(event => event.source).join(', ')}</span></div><span className="detailHint">events</span></summary>{group.events.map(event => <div className="nestedEvent" key={`${event.source}-${event.title}`}><strong>{event.title}</strong><span>{event.source}</span><p>{event.detail}</p></div>)}</details>)}{events.length === 0 && <p className="muted">No preview data loaded yet.</p>}</div></section>;
}
