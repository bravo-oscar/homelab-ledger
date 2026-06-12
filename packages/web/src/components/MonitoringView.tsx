import type { FormEvent } from 'react';
import { NotificationPreviewPanel } from './NotificationPreviewPanel.js';
import { statusClass } from '../lib/ledgerUi.js';
import type { Check, NotificationPreview, Service } from '../types.js';

type CheckFormState = { service_id: string; kind: string; target: string; interval_seconds: string; enabled: boolean };

type MonitoringViewProps = {
  adminControls: boolean;
  services: Service[];
  checks: Check[];
  checkForm: CheckFormState;
  editingCheckId: number | null;
  busy: string | null;
  notificationPreview: NotificationPreview | null;
  onCheckFormChange: (form: CheckFormState) => void;
  onSaveCheck: (event: FormEvent) => void;
  onCancelCheckEdit: () => void;
  onSyncChecks: () => void;
  onEditCheck: (check: Check) => void;
  onToggleCheck: (checkId: number) => void;
  onDeleteCheck: (checkId: number) => void;
  onRefreshNotifications: () => void;
  notificationTestBusy: boolean;
  notificationTestResult: string | null;
  onSendTestNotification: () => void;
};

export function MonitoringView({ adminControls, services, checks, checkForm, editingCheckId, busy, notificationPreview, onCheckFormChange, onSaveCheck, onCancelCheckEdit, onSyncChecks, onEditCheck, onToggleCheck, onDeleteCheck, onRefreshNotifications, notificationTestBusy, notificationTestResult, onSendTestNotification }: MonitoringViewProps) {
  return <>
    {adminControls && <section className="gridTwo">
      <form className="panel form" onSubmit={onSaveCheck}><h2>{editingCheckId ? 'Edit Check' : 'Add Check'}</h2><select value={checkForm.service_id} onChange={event => onCheckFormChange({ ...checkForm, service_id: event.target.value })} required><option value="">Choose service</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select><div className="row"><select value={checkForm.kind} onChange={event => onCheckFormChange({ ...checkForm, kind: event.target.value })}><option value="http">http</option><option value="tcp">tcp</option><option value="smtp">smtp</option></select><input placeholder="Interval seconds" value={checkForm.interval_seconds} onChange={event => onCheckFormChange({ ...checkForm, interval_seconds: event.target.value })} /></div><input placeholder="Target, e.g. https://host/health or 192.0.2.10:8006" value={checkForm.target} onChange={event => onCheckFormChange({ ...checkForm, target: event.target.value })} required /><label className="checkToggle"><input type="checkbox" checked={checkForm.enabled} onChange={event => onCheckFormChange({ ...checkForm, enabled: event.target.checked })} /> Enabled</label><div className="formActions"><button disabled={busy === 'save-check'}>{busy === 'save-check' ? 'Saving...' : editingCheckId ? 'Save check' : 'Add check'}</button>{editingCheckId && <button type="button" className="secondary" onClick={onCancelCheckEdit}>Cancel</button>}</div></form>
      <section className="panel"><div className="panelHeader"><h2>Monitoring Notes</h2><span>{checks.filter(check => check.enabled).length} enabled</span></div><p className="muted">HTTP checks validate reachability plus TLS. TCP/SMTP checks validate ports are reachable. Service status uses the worst current check, so one bad check still keeps attention on the service.</p>{adminControls && <button className="secondary" onClick={onSyncChecks} disabled={busy === 'sync-checks'}>Sync derived checks</button>}</section>
    </section>}
    <NotificationPreviewPanel preview={notificationPreview} busy={busy === 'notifications-preview'} onRefresh={onRefreshNotifications} testBusy={notificationTestBusy} testResult={notificationTestResult} onSendTest={onSendTestNotification} />
    <section className="panel"><div className="panelHeader"><h2>Checks</h2><span>{checks.length} total</span></div><div className="checkList">{checks.map(check => <article className="checkCard" key={check.id}><div><div className="cardTitle"><strong>{check.service_name}</strong><span className={statusClass(check.last_status ?? 'unknown')}>{check.last_status ?? 'unknown'}</span></div><span>{check.kind.toUpperCase()} · {check.target}</span><span>{check.enabled ? 'enabled' : 'disabled'} · every {check.interval_seconds}s</span>{check.last_message && <p className="checkMessage">{check.last_message}</p>}{check.last_checked_at && <span>Last checked {check.last_checked_at}</span>}</div>{adminControls && <div className="manageActions"><button className="secondary small" onClick={() => onEditCheck(check)}>Edit</button><button className="secondary small" disabled={busy === `check-${check.id}`} onClick={() => onToggleCheck(check.id)}>{check.enabled ? 'Disable' : 'Enable'}</button><button className="danger small" disabled={busy === `check-${check.id}`} onClick={() => onDeleteCheck(check.id)}>Delete</button></div>}</article>)}{checks.length === 0 && <p className="muted">No checks yet. Turn on Admin controls to sync checks or add one manually.</p>}</div></section>
  </>;
}
