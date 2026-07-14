import { useEffect, useRef, useState, type FormEvent } from 'react';
import { NotificationPreviewPanel } from './NotificationPreviewPanel.js';
import { Sparkline } from './Sparkline.js';
import { When } from './When.js';
import { apiUrl } from '../lib/api.js';
import { invalidate, useResource } from '../lib/apiStore.js';
import { copyText } from '../lib/clipboard.js';
import { confirmDialog } from '../lib/dialogs.js';
import { formatBytes, statusClass } from '../lib/ledgerUi.js';
import { checkToForm } from '../lib/formMappers.js';
import { toast } from '../lib/toast.js';
import { deleteCheck, runCheckNow, runSelfBackup, saveCheck, sendTestNotification, syncChecks, toggleCheck } from '../state/actions.js';
import { emptyCheck } from '../state/initialForms.js';
import type { Check, NotificationLogEntry, NotificationPreview, Service, SystemInfo } from '../types.js';

const CHECK_KINDS = ['http', 'tcp', 'smtp', 'heartbeat', 'ping', 'dns', 'ssh-disk', 'ssh-systemd'];

const TARGET_HINTS: Record<string, string> = {
  heartbeat: 'Leave blank to generate a ping token',
  ping: 'Host or IP to ping, e.g. 192.168.1.1',
  dns: 'Name to resolve, e.g. nas.home.example',
  'ssh-disk': 'user@host or user@host:/mount (needs an SSH key, BatchMode)',
  'ssh-systemd': 'user@host:unit-name, e.g. backup@nas:smbd'
};

const SCHEDULER_LABELS: Record<string, string> = {
  checks: 'Check runner',
  'backup-sync': 'PBS artifact sync',
  'docker-sync': 'Docker sync',
  retention: 'Retention sweep',
  'self-backup': 'Ledger self-backup'
};

function latencyValues(check: Check): Array<number | null> {
  if (!check.latency_series) return [];
  // Stored newest-first; the sparkline reads left-to-right oldest-first.
  return check.latency_series.split(',').map(value => { const n = Number(value); return Number.isFinite(n) ? n : null; }).reverse();
}

function pingUrl(check: Check) {
  return `${window.location.origin}/api/ping/${check.target}`;
}

type MonitoringViewProps = {
  adminControls: boolean;
  services: Service[];
  checks: Check[];
  notificationPreview: NotificationPreview | null;
  editCheckId: number | null;
  onRequestEditCheck: (checkId: number | null) => void;
};

// Owns the check form; /monitoring?check=7 deep-links an edit.
export function MonitoringView({ adminControls, services, checks, notificationPreview, editCheckId, onRequestEditCheck }: MonitoringViewProps) {
  const systemInfo = useResource<SystemInfo>('systemInfo').data ?? null;
  const deliveryHistory = useResource<NotificationLogEntry[]>('notificationHistory').data ?? [];
  const [checkForm, setCheckForm] = useState(emptyCheck);
  const [busy, setBusy] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterKind, setFilterKind] = useState('all');
  const [enabledOnly, setEnabledOnly] = useState(false);

  const editingCheck = editCheckId ? checks.find(check => check.id === editCheckId) ?? null : null;
  const seededKey = useRef('');
  useEffect(() => {
    const key = `${editCheckId ?? 'new'}:${editingCheck ? 'ready' : 'pending'}`;
    if (seededKey.current === key) return;
    seededKey.current = key;
    setCheckForm(editingCheck ? checkToForm(editingCheck) : emptyCheck);
  }, [editCheckId, editingCheck]);

  async function submitCheck(event: FormEvent) {
    event.preventDefault();
    setBusy('save-check');
    const saved = await saveCheck(checkForm, editCheckId);
    setBusy(null);
    if (saved) {
      setCheckForm(emptyCheck);
      if (editCheckId) onRequestEditCheck(null);
    }
  }

  async function handleSync() {
    setBusy('sync-checks');
    await syncChecks();
    setBusy(null);
  }

  async function handleToggle(checkId: number) {
    setBusy(`check-${checkId}`);
    await toggleCheck(checkId);
    setBusy(null);
  }

  async function handleDelete(check: Check) {
    const confirmed = await confirmDialog({
      title: 'Delete check?',
      message: `This deletes the ${check.kind.toUpperCase()} check for ${check.service_name} and its history. Deleted derived checks are not re-created by sync.`,
      confirmLabel: 'Delete',
      danger: true
    });
    if (!confirmed) return;
    setBusy(`check-${check.id}`);
    const removed = await deleteCheck(check.id);
    setBusy(null);
    if (removed && editCheckId === check.id) onRequestEditCheck(null);
  }

  async function handleSendTest() {
    setBusy('notifications-test');
    setTestResult(null);
    const result = await sendTestNotification();
    setBusy(null);
    if (result) setTestResult(result.delivered ? `Delivered: ${result.reason}` : `Not delivered: ${result.reason}`);
  }

  async function handleRunNow(checkId: number) {
    setBusy(`check-${checkId}`);
    await runCheckNow(checkId);
    setBusy(null);
  }

  async function handleSelfBackup() {
    setBusy('self-backup');
    await runSelfBackup();
    setBusy(null);
  }

  async function handleCopyPing(check: Check) {
    const copied = await copyText(`curl -fsS ${pingUrl(check)}`);
    if (copied) toast.success('curl command copied.');
    else toast.error('Clipboard blocked — select the snippet and copy manually.');
  }

  const trimmedQuery = filterQuery.trim().toLowerCase();
  const filteredChecks = checks.filter(check => {
    if (filterStatus !== 'all' && (check.last_status ?? 'unknown') !== filterStatus) return false;
    if (filterKind !== 'all' && check.kind !== filterKind) return false;
    if (enabledOnly && !check.enabled) return false;
    if (trimmedQuery && ![check.service_name, check.target, check.kind].some(value => value.toLowerCase().includes(trimmedQuery))) return false;
    return true;
  });

  return <>
    {adminControls && <section className="gridTwo">
      <form className="panel form" onSubmit={submitCheck}><h2>{editCheckId ? 'Edit Check' : 'Add Check'}</h2><select value={checkForm.service_id} onChange={event => setCheckForm({ ...checkForm, service_id: event.target.value })} required><option value="">Choose service</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select><div className="row"><select aria-label="Check kind" value={checkForm.kind} onChange={event => setCheckForm({ ...checkForm, kind: event.target.value })}>{CHECK_KINDS.map(kind => <option key={kind} value={kind}>{kind}</option>)}</select><input placeholder={checkForm.kind === 'heartbeat' ? 'Ping window seconds (e.g. 90000 for daily job)' : 'Interval seconds'} value={checkForm.interval_seconds} onChange={event => setCheckForm({ ...checkForm, interval_seconds: event.target.value })} /></div><input placeholder={TARGET_HINTS[checkForm.kind] ?? 'Target, e.g. https://host/health or 192.0.2.10:8006'} value={checkForm.target} onChange={event => setCheckForm({ ...checkForm, target: event.target.value })} required={checkForm.kind !== 'heartbeat'} /><label className="checkToggle"><input type="checkbox" checked={checkForm.enabled} onChange={event => setCheckForm({ ...checkForm, enabled: event.target.checked })} /> Enabled</label><div className="formActions"><button disabled={busy === 'save-check'}>{busy === 'save-check' ? 'Saving...' : editCheckId ? 'Save check' : 'Add check'}</button>{editCheckId && <button type="button" className="secondary" onClick={() => onRequestEditCheck(null)}>Cancel</button>}</div></form>
      <section className="panel"><div className="panelHeader"><h2>Monitoring Notes</h2><span>{checks.filter(check => check.enabled).length} enabled</span></div><p className="muted">HTTP checks validate reachability plus TLS. TCP/SMTP checks validate ports are reachable. Service status uses the worst current check, so one bad check still keeps attention on the service.</p>{adminControls && <button className="secondary" onClick={() => void handleSync()} disabled={busy === 'sync-checks'}>Sync derived checks</button>}</section>
    </section>}
    <NotificationPreviewPanel preview={notificationPreview} busy={false} onRefresh={() => invalidate('notificationPreview')} testBusy={busy === 'notifications-test'} testResult={testResult} onSendTest={() => void handleSendTest()} />

    <section className="gridTwo">
      <section className="panel"><div className="panelHeader"><h2>Ledger System</h2><span>{systemInfo ? `v${systemInfo.version}` : 'loading…'}</span></div>
        {systemInfo && <>
          <div className="summaryCards">
            <article><span>Database</span><strong>{systemInfo.dbSizeBytes !== null ? formatBytes(systemInfo.dbSizeBytes) : '?'}</strong><p>{systemInfo.counts.check_results?.toLocaleString() ?? 0} check results · {systemInfo.counts.audit_log?.toLocaleString() ?? 0} audit rows</p></article>
            <article><span>Self-backups</span><strong>{systemInfo.backups.count}</strong><p>{systemInfo.backups.latest ? <>latest <When value={systemInfo.backups.latest.createdAt} /> · {formatBytes(systemInfo.backups.latest.sizeBytes)}</> : 'No snapshots yet.'}</p></article>
          </div>
          <div className="checkList">
            {Object.entries(systemInfo.schedulers).map(([name, status]) => <article className="checkCard" key={name}><div>
              <div className="cardTitle"><strong>{SCHEDULER_LABELS[name] ?? name}</strong>{status.schedulerDisabled ? <span className="unknown status">disabled</span> : status.lastError ? <span className="down status">error</span> : status.lastCompletedAt ? <span className="healthy status">ok</span> : <span className="unknown status">pending</span>}</div>
              <span>{status.lastCompletedAt ? <>last completed <When value={status.lastCompletedAt} /></> : 'has not completed yet'}</span>
              {status.lastError && <p className="checkMessage">{status.lastError}</p>}
            </div></article>)}
          </div>
          {adminControls && <div className="formActions"><button className="secondary small" disabled={busy === 'self-backup'} onClick={() => void handleSelfBackup()}>{busy === 'self-backup' ? 'Snapshotting…' : 'Back up ledger now'}</button>{systemInfo.backups.latest && <a className="buttonLink secondaryLink" href={apiUrl(`/api/system/backups/${systemInfo.backups.latest.name}/download`)}>Download latest snapshot</a>}</div>}
          <p className="muted">Snapshots live in {systemInfo.backups.dir}. Restore: stop the service, replace the database file with a snapshot, start again — see docs/deployment.md.</p>
        </>}
      </section>
      <section className="panel"><div className="panelHeader"><h2>Notification Delivery History</h2><span>{deliveryHistory.length} loaded</span></div>
        <p className="muted">Every attempt on a configured provider, including dry runs and failures. Unconfigured installs log nothing.</p>
        <div className="checkList">{deliveryHistory.slice(0, 30).map(entry => <article className="checkCard" key={entry.id}><div>
          <div className="cardTitle"><strong>{entry.title}</strong><span className={statusClass(entry.delivered ? 'healthy' : 'degraded')}>{entry.delivered ? 'sent' : 'not sent'}</span><span className="muted">{entry.provider}</span></div>
          <span><When value={entry.created_at} /> · {entry.severity} · {entry.source}</span>
          <p className="checkMessage">{entry.reason}</p>
        </div></article>)}{deliveryHistory.length === 0 && <p className="muted">No delivery attempts recorded yet.</p>}</div>
      </section>
    </section>
    <section className="panel"><div className="panelHeader"><h2>Checks</h2><span>{filteredChecks.length}/{checks.length} shown</span></div><div className="formActions"><input className="listSearch" aria-label="Filter checks" placeholder="Filter by service, target, kind..." value={filterQuery} onChange={event => setFilterQuery(event.target.value)} /><select aria-label="Check status filter" value={filterStatus} onChange={event => setFilterStatus(event.target.value)}><option value="all">All statuses</option><option value="healthy">Healthy</option><option value="degraded">Degraded</option><option value="down">Down</option><option value="unknown">Unknown</option></select><select aria-label="Check kind filter" value={filterKind} onChange={event => setFilterKind(event.target.value)}><option value="all">All kinds</option>{CHECK_KINDS.map(kind => <option key={kind} value={kind}>{kind}</option>)}</select><label className="checkToggle"><input type="checkbox" checked={enabledOnly} onChange={event => setEnabledOnly(event.target.checked)} /> Enabled only</label></div><div className="checkList">{filteredChecks.map(check => <article className="checkCard" key={check.id}><div><div className="cardTitle"><strong>{check.service_name}</strong><span className={statusClass(check.last_status ?? 'unknown')}>{check.last_status ?? 'unknown'}</span>{typeof check.uptime_percent === 'number' && <span className="muted">{check.uptime_percent}% of last 50</span>}</div><span>{check.kind.toUpperCase()} · {check.kind === 'heartbeat' ? `window ${check.interval_seconds}s` : check.target}</span><span>{check.enabled ? 'enabled' : 'disabled'} · every {check.interval_seconds}s</span>{check.kind === 'heartbeat' && <span className="pingUrl">Ping URL: <code>{pingUrl(check)}</code> — add <code>curl -fsS {pingUrl(check)}</code> to the end of the job{check.last_ping_at ? <> · last ping <When value={check.last_ping_at} /></> : ' · never pinged'}</span>}{check.last_message && <p className="checkMessage">{check.last_message}</p>}{check.last_checked_at && <span>Last checked <When value={check.last_checked_at} /></span>}{latencyValues(check).filter(value => value !== null).length > 1 && check.kind !== 'heartbeat' && <div className="latencyTrend"><span className="muted">Latency trend (ms)</span><Sparkline values={latencyValues(check)} color="var(--chart-blue)" height={24} /></div>}</div><div className="manageActions">{check.kind === 'heartbeat' && <button className="secondary small" onClick={() => void handleCopyPing(check)}>Copy curl</button>}{adminControls && <>{check.kind !== 'heartbeat' && <button className="secondary small" disabled={busy === `check-${check.id}`} onClick={() => void handleRunNow(check.id)}>Run now</button>}<button className="secondary small" onClick={() => onRequestEditCheck(check.id)}>Edit</button><button className="secondary small" disabled={busy === `check-${check.id}`} onClick={() => void handleToggle(check.id)}>{check.enabled ? 'Disable' : 'Enable'}</button><button className="danger small" disabled={busy === `check-${check.id}`} onClick={() => void handleDelete(check)}>Delete</button></>}</div></article>)}{checks.length > 0 && filteredChecks.length === 0 && <p className="muted">No checks match this filter.</p>}{checks.length === 0 && <p className="muted">No checks yet. Turn on Admin controls to sync checks or add one manually.</p>}</div></section>
  </>;
}
