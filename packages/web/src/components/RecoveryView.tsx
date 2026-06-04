import type { FormEvent } from 'react';
import { recoveryStatus, statusClass } from '../lib/ledgerUi.js';
import type { RecoveryPoint, Service } from '../types.js';

type RecoveryFormState = { service_id: string; label: string; kind: string; status: string; artifact_ref: string; verified_at: string; review_after_days: string; notes: string };

type RecoveryViewProps = {
  adminControls: boolean;
  services: Service[];
  recoveryPoints: RecoveryPoint[];
  staleRecoveryCount: number;
  recoveryForm: RecoveryFormState;
  busy: string | null;
  onRecoveryFormChange: (form: RecoveryFormState) => void;
  onSaveRecoveryPoint: (event: FormEvent) => void;
  onVerifyRecoveryPoint: (pointId: number) => void;
  onDeleteRecoveryPoint: (pointId: number) => void;
};

export function RecoveryView({ adminControls, services, recoveryPoints, staleRecoveryCount, recoveryForm, busy, onRecoveryFormChange, onSaveRecoveryPoint, onVerifyRecoveryPoint, onDeleteRecoveryPoint }: RecoveryViewProps) {
  return <>
    {adminControls && <section className="gridTwo"><form className="panel form" onSubmit={onSaveRecoveryPoint}><h2>Add Recovery Point</h2><input placeholder="Label, e.g. pre-update snapshot" value={recoveryForm.label} onChange={event => onRecoveryFormChange({ ...recoveryForm, label: event.target.value })} required /><select value={recoveryForm.service_id} onChange={event => onRecoveryFormChange({ ...recoveryForm, service_id: event.target.value })}><option value="">Whole device/manual</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select><div className="row"><input placeholder="Kind" value={recoveryForm.kind} onChange={event => onRecoveryFormChange({ ...recoveryForm, kind: event.target.value })} /><select value={recoveryForm.status} onChange={event => onRecoveryFormChange({ ...recoveryForm, status: event.target.value })}><option>available</option><option>stale</option><option>failed</option><option>unknown</option></select></div><input placeholder="Artifact/reference, e.g. snapshot id, config file path" value={recoveryForm.artifact_ref} onChange={event => onRecoveryFormChange({ ...recoveryForm, artifact_ref: event.target.value })} /><div className="row"><input type="date" value={recoveryForm.verified_at} onChange={event => onRecoveryFormChange({ ...recoveryForm, verified_at: event.target.value })} /><input placeholder="Review after days" value={recoveryForm.review_after_days} onChange={event => onRecoveryFormChange({ ...recoveryForm, review_after_days: event.target.value })} /></div><textarea placeholder="Notes / rollback instructions" value={recoveryForm.notes} onChange={event => onRecoveryFormChange({ ...recoveryForm, notes: event.target.value })} /><button disabled={busy === 'save-recovery'}>{busy === 'save-recovery' ? 'Saving...' : 'Add recovery point'}</button></form><section className="panel"><div className="panelHeader"><h2>Recovery Freshness</h2><span>{staleRecoveryCount} stale</span></div><p className="muted">Recovery points now have a verification date and review interval. If a snapshot/config/backup artifact ages past policy, it shows up here and in Risk Radar.</p><p className="muted">Still no restore automation. This is accountability, not chainsaw mode.</p></section></section>}
    <section className="panel"><div className="panelHeader"><h2>Recovery Points</h2><span>{recoveryPoints.length} total</span></div><div className="checkList">{recoveryPoints.map(point => { const status = recoveryStatus(point); return <article className="checkCard" key={point.id}><div><div className="cardTitle"><strong>{point.label}</strong><span className={statusClass(status)}>{status}</span></div><span>{point.service_name ?? 'Manual / device-level'} · {point.kind} · verified {point.verified_at}</span><span>Review due {point.review_due_at ?? 'unknown'} · age {point.age_days ?? 0}d / {point.review_after_days}d policy</span>{point.artifact_ref && <span>{point.artifact_ref}</span>}{point.notes && <p className="checkMessage">{point.notes}</p>}</div>{adminControls && <div className="manageActions"><button className="secondary small" disabled={busy === `recovery-${point.id}`} onClick={() => onVerifyRecoveryPoint(point.id)}>Mark verified</button><button className="danger small" disabled={busy === `recovery-${point.id}`} onClick={() => onDeleteRecoveryPoint(point.id)}>Delete</button></div>}</article>; })}{recoveryPoints.length === 0 && <p className="muted">No recovery points yet. Turn on Admin controls to add snapshots, backups, or config exports.</p>}</div></section>
  </>;
}
