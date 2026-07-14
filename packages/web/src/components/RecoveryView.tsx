import { useState, type FormEvent } from 'react';
import { confirmDialog } from '../lib/dialogs.js';
import { formatBytes, recoveryStatus, restoreTestStatus, statusClass } from '../lib/ledgerUi.js';
import { deleteRecoveryPoint, saveRecoveryPoint, verifyRecoveryPoint } from '../state/actions.js';
import { emptyRecoveryPoint } from '../state/initialForms.js';
import type { BackupArtifact, RecoveryPoint, Service } from '../types.js';

type RecoveryViewProps = {
  adminControls: boolean;
  services: Service[];
  recoveryPoints: RecoveryPoint[];
  backupArtifacts: BackupArtifact[];
  staleRecoveryCount: number;
};

function draftForService(service: Service) {
  const today = new Date().toISOString().slice(0, 10);
  return {
    service_id: String(service.id),
    label: `${service.name} recovery proof`,
    kind: service.backup_method || service.backup_policy || 'backup/snapshot',
    status: 'unknown',
    artifact_ref: '',
    verified_at: today,
    review_after_days: service.criticality === 'critical' ? '30' : service.criticality === 'high' ? '45' : '90',
    notes: service.rollback_plan || 'Document restore steps, verification target, and rollback caveats.'
  };
}

function draftForArtifact(artifact: BackupArtifact) {
  const today = new Date().toISOString().slice(0, 10);
  return {
    service_id: artifact.service_id ? String(artifact.service_id) : '',
    label: `${artifact.service_name ?? (artifact.workload_ref || 'Backup')} restore proof`,
    kind: `${artifact.kind}-restore-test`,
    status: 'unknown',
    artifact_ref: artifact.external_id,
    verified_at: today,
    review_after_days: '90',
    notes: `Candidate artifact from ${artifact.source_name ?? 'backup source'} (${artifact.workload_ref || 'unknown workload'}). Restore to a safe test ID/target, verify health, then mark available.`
  };
}

export function RecoveryView({ adminControls, services, recoveryPoints, backupArtifacts, staleRecoveryCount }: RecoveryViewProps) {
  const [recoveryForm, setRecoveryForm] = useState(emptyRecoveryPoint);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAllArtifacts, setShowAllArtifacts] = useState(false);

  async function submitRecoveryPoint(event: FormEvent) {
    event.preventDefault();
    setBusy('save-recovery');
    const saved = await saveRecoveryPoint(recoveryForm);
    setBusy(null);
    if (saved) setRecoveryForm(emptyRecoveryPoint);
  }

  async function handleVerify(pointId: number) {
    setBusy(`recovery-${pointId}`);
    await verifyRecoveryPoint(pointId);
    setBusy(null);
  }

  async function handleDelete(point: RecoveryPoint) {
    const confirmed = await confirmDialog({
      title: 'Delete recovery point?',
      message: `"${point.label}" will be removed. The underlying backup artifact (if any) is untouched.`,
      confirmLabel: 'Delete',
      danger: true
    });
    if (!confirmed) return;
    setBusy(`recovery-${point.id}`);
    await deleteRecoveryPoint(point.id);
    setBusy(null);
  }

  const restoreProof = restoreTestStatus(recoveryPoints);
  const criticalServices = services.filter(service => ['critical', 'high'].includes(service.criticality));
  const servicesWithRecovery = new Set(recoveryPoints.map(point => point.service_id).filter(Boolean));
  const missingCriticalRecovery = criticalServices.filter(service => !servicesWithRecovery.has(service.id));
  const recoveryChecklist = [
    { label: 'Critical/high services with recovery proof', value: `${criticalServices.length - missingCriticalRecovery.length}/${criticalServices.length}`, status: missingCriticalRecovery.length === 0 ? 'healthy' : 'degraded', detail: missingCriticalRecovery.length ? `${missingCriticalRecovery.length} critical/high service(s) still need a recovery point.` : 'Every critical/high service has at least one recovery point.' },
    { label: 'Restore-test freshness', value: restoreProof.ageDays === null ? 'missing' : `${restoreProof.ageDays}d`, status: restoreProof.status, detail: restoreProof.label },
    { label: 'Stale recovery points', value: String(staleRecoveryCount), status: staleRecoveryCount > 0 ? 'degraded' : 'healthy', detail: 'Recovery points past their review window.' },
    { label: 'Synced backup artifacts', value: String(backupArtifacts.length), status: backupArtifacts.length > 0 ? 'healthy' : 'unknown', detail: 'Backups prove copies exist. Recovery points prove restore confidence.' }
  ];
  const restoreCandidates = backupArtifacts
    .filter(artifact => artifact.status === 'available' && artifact.service_id && !recoveryPoints.some(point => point.artifact_ref.includes(artifact.external_id)))
    .sort((a, b) => String(b.backup_finished_at ?? b.created_at).localeCompare(String(a.backup_finished_at ?? a.created_at)))
    .slice(0, 8);
  return <>
    {adminControls && <section className="gridTwo"><form className="panel form" onSubmit={submitRecoveryPoint}><h2>Add Recovery Point</h2><input placeholder="Label, e.g. pre-update snapshot" value={recoveryForm.label} onChange={event => setRecoveryForm({ ...recoveryForm, label: event.target.value })} required /><select value={recoveryForm.service_id} onChange={event => setRecoveryForm({ ...recoveryForm, service_id: event.target.value })}><option value="">Whole device/manual</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select><div className="row"><input placeholder="Kind" value={recoveryForm.kind} onChange={event => setRecoveryForm({ ...recoveryForm, kind: event.target.value })} /><select value={recoveryForm.status} onChange={event => setRecoveryForm({ ...recoveryForm, status: event.target.value })}><option>available</option><option>stale</option><option>failed</option><option>unknown</option></select></div><input placeholder="Artifact/reference, e.g. snapshot id, config file path" value={recoveryForm.artifact_ref} onChange={event => setRecoveryForm({ ...recoveryForm, artifact_ref: event.target.value })} /><div className="row"><input type="date" value={recoveryForm.verified_at} onChange={event => setRecoveryForm({ ...recoveryForm, verified_at: event.target.value })} /><input placeholder="Review after days" value={recoveryForm.review_after_days} onChange={event => setRecoveryForm({ ...recoveryForm, review_after_days: event.target.value })} /></div><textarea placeholder="Notes / rollback instructions" value={recoveryForm.notes} onChange={event => setRecoveryForm({ ...recoveryForm, notes: event.target.value })} /><button disabled={busy === 'save-recovery'}>{busy === 'save-recovery' ? 'Saving...' : 'Add recovery point'}</button></form><section className="panel"><div className="panelHeader"><h2>Recovery Freshness</h2><span>{staleRecoveryCount} stale</span></div><p className="muted">Recovery points now have a verification date and review interval. If a snapshot/config/backup artifact ages past policy, it shows up here and in Risk Radar.</p><p className="muted">Still no restore automation. This is accountability, not chainsaw mode.</p></section></section>}
    <section className="panel"><div className="panelHeader"><h2>Restore-Test Proof</h2><span className={statusClass(restoreProof.status)}>{restoreProof.status}</span></div><p className="muted">Policy: record at least one restore/recovery test every {restoreProof.staleAfterDays} days. Backup jobs prove copies exist. Restore tests prove they matter.</p><div className="checkList"><article className="checkCard"><div><div className="cardTitle"><strong>{restoreProof.latest?.label ?? 'No restore test recorded'}</strong><span className={statusClass(restoreProof.status)}>{restoreProof.ageDays === null ? 'missing' : `${restoreProof.ageDays}d`}</span></div><span>{restoreProof.label}</span>{restoreProof.latest?.artifact_ref && <span>{restoreProof.latest.artifact_ref}</span>}</div></article></div></section>

    <section className="panel"><div className="panelHeader"><h2>Recovery Checklist</h2><span>{missingCriticalRecovery.length} gaps</span></div><div className="summaryCards">{recoveryChecklist.map(item => <article key={item.label}><span>{item.label}</span><strong className={statusClass(item.status)}>{item.value}</strong><p>{item.detail}</p></article>)}</div>{missingCriticalRecovery.length > 0 && <div className="warningBox"><strong>Missing recovery proof</strong>{missingCriticalRecovery.slice(0, 8).map(service => <div className="gapAction" key={service.id}><p>{service.name} needs a recovery point or restore-test note.</p>{adminControls && <button className="secondary small" onClick={() => setRecoveryForm(draftForService(service))}>Draft recovery point</button>}</div>)}</div>}<p className="muted">Good recovery proof should include an artifact reference, verified date, rollback notes, and a review window. Still manual, still safe.</p></section>

    <section className="panel"><div className="panelHeader"><h2>Recovery Runbook Starter</h2><span>manual checklist</span></div><div className="stepList"><div><strong>1. Identify artifact</strong><p>Pick the latest known-good PBS snapshot, app backup, config export, or VM snapshot.</p></div><div><strong>2. Record restore path</strong><p>Write where to restore it, what credentials/environment are needed, and what gets overwritten.</p></div><div><strong>3. Verify without drama</strong><p>Boot/restore to a safe target when possible, or document why verification is limited.</p></div><div><strong>4. Set review window</strong><p>Use shorter windows for tier0/tier1 services. Stale proof is almost as bad as no proof.</p></div></div></section>

    <section className="panel"><div className="panelHeader"><h2>Restore-Test Candidates</h2><span>{restoreCandidates.length} ready</span></div><p className="muted">Available synced artifacts that do not appear to have recovery proof yet. Drafting only fills the form, it does not restore or save anything.</p><div className="checkList">{restoreCandidates.map(artifact => <article className="checkCard" key={artifact.id}><div><div className="cardTitle"><strong>{artifact.service_name ?? artifact.workload_ref}</strong><span className={statusClass(artifact.status)}>{artifact.status}</span></div><span>{artifact.external_id}</span><span>{artifact.source_name ?? 'backup source'} · {artifact.kind} · age {artifact.age_days ?? '?'}d · {formatBytes(artifact.size_bytes)}</span></div>{adminControls && <div className="manageActions"><button className="secondary small" onClick={() => setRecoveryForm(draftForArtifact(artifact))}>Draft restore proof</button></div>}</article>)}{restoreCandidates.length === 0 && <p className="muted">No unmatched available artifacts. Sync PBS artifacts or record recovery proof for fresh backups.</p>}</div></section>

    <section className="panel"><div className="panelHeader"><h2>Backup Artifacts</h2><span>{backupArtifacts.length} synced</span></div><p className="muted">Synced backup artifacts come from read-only backup connectors like PBS. They show copies exist. Recovery points show what has been tested.</p><div className="checkList">{(showAllArtifacts ? backupArtifacts : backupArtifacts.slice(0, 40)).map(artifact => <article className="checkCard" key={artifact.id}><div><div className="cardTitle"><strong>{artifact.external_id}</strong><span className={statusClass(artifact.status)}>{artifact.status}</span></div><span>{artifact.source_name ?? 'backup source'} · {artifact.kind} · workload {artifact.workload_ref || 'unknown'} · age {artifact.age_days ?? '?'}d</span><span>{artifact.backup_finished_at ?? artifact.backup_started_at ?? artifact.created_at} · {formatBytes(artifact.size_bytes)}</span>{artifact.notes && <p className="checkMessage">{artifact.notes}</p>}</div></article>)}{backupArtifacts.length === 0 && <p className="muted">No backup artifacts synced yet. Use Infrastructure → Sync PBS artifacts after connector env is live.</p>}</div>{backupArtifacts.length > 40 && <div className="formActions"><button className="secondary small" onClick={() => setShowAllArtifacts(!showAllArtifacts)}>{showAllArtifacts ? 'Show first 40' : `Show all ${backupArtifacts.length} loaded`}</button></div>}</section>
    <section className="panel"><div className="panelHeader"><h2>Recovery Points</h2><span>{recoveryPoints.length} total</span></div><div className="checkList">{recoveryPoints.map(point => { const status = recoveryStatus(point); return <article className="checkCard" key={point.id}><div><div className="cardTitle"><strong>{point.label}</strong><span className={statusClass(status)}>{status}</span></div><span>{point.service_name ?? 'Manual / device-level'} · {point.kind} · verified {point.verified_at}</span><span>Review due {point.review_due_at ?? 'unknown'} · age {point.age_days ?? 0}d / {point.review_after_days}d policy</span>{point.artifact_ref && <span>{point.artifact_ref}</span>}{point.notes && <p className="checkMessage">{point.notes}</p>}</div>{adminControls && <div className="manageActions"><button className="secondary small" disabled={busy === `recovery-${point.id}`} onClick={() => void handleVerify(point.id)}>Mark verified</button><button className="danger small" disabled={busy === `recovery-${point.id}`} onClick={() => void handleDelete(point)}>Delete</button></div>}</article>; })}{recoveryPoints.length === 0 && <p className="muted">No recovery points yet. Turn on Admin controls to add snapshots, backups, or config exports.</p>}</div></section>
  </>;
}
