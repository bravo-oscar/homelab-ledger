import type { FormEvent } from 'react';
import { scanSizeHint, statusClass } from '../lib/ledgerUi.js';
import type { DiscoveryCandidate, Host } from '../types.js';

type ScanFormState = { cidr: string; ports: string };
type CandidateFormState = { ip_address: string; hostname: string; open_ports: string; guessed_kind: string; notes: string };

type DiscoveryViewProps = {
  candidates: DiscoveryCandidate[];
  hosts: Host[];
  scanForm: ScanFormState;
  candidateForm: CandidateFormState;
  busy: string | null;
  scanElapsed: number;
  scanResult: string | null;
  onScanFormChange: (form: ScanFormState) => void;
  onCandidateFormChange: (form: CandidateFormState) => void;
  onRunScan: (event: FormEvent) => void;
  onSaveCandidate: (event: FormEvent) => void;
  onShowHost: (hostId: number) => void;
  onAddServiceForHost: (host: Host) => void;
  onImportCandidate: (candidate: DiscoveryCandidate) => void;
  onIgnoreCandidate: (candidateId: number) => void;
};

function parsePorts(value: string) {
  try {
    const parsed = JSON.parse(value || '[]') as unknown;
    if (Array.isArray(parsed)) return parsed.map(Number).filter(Number.isFinite);
  } catch {
    // Fall back to comma-ish strings from manual notes.
  }
  return value.split(/[^0-9]+/).map(Number).filter(Number.isFinite);
}

function candidateIntent(ports: number[]) {
  if (ports.some(port => [80, 443, 8006, 8080, 8443, 9443].includes(port))) return 'web UI likely';
  if (ports.some(port => [22, 3389, 5900].includes(port))) return 'admin access likely';
  if (ports.some(port => [53, 67, 68, 123].includes(port))) return 'network service likely';
  return 'review manually';
}

export function DiscoveryView({ candidates, hosts, scanForm, candidateForm, busy, scanElapsed, scanResult, onScanFormChange, onCandidateFormChange, onRunScan, onSaveCandidate, onShowHost, onAddServiceForHost, onImportCandidate, onIgnoreCandidate }: DiscoveryViewProps) {
  const hostByIp = new Map(hosts.filter(host => host.ip_address).map(host => [host.ip_address, host]));
  const newCandidates = candidates.filter(candidate => candidate.status === 'new');
  const importedCandidates = candidates.filter(candidate => candidate.status === 'imported' || hostByIp.has(candidate.ip_address));
  const ignoredCandidates = candidates.filter(candidate => candidate.status === 'ignored');
  const webUiCandidates = candidates.filter(candidate => candidateIntent(parsePorts(candidate.open_ports)) === 'web UI likely');
  return <>
    <section className="gridTwo">
      <form className="panel form" onSubmit={onRunScan}><h2>Guarded LAN Scan</h2><input placeholder="CIDR, private /24-/32 only" value={scanForm.cidr} onChange={event => onScanFormChange({ ...scanForm, cidr: event.target.value })} required /><input placeholder="Ports, comma-separated" value={scanForm.ports} onChange={event => onScanFormChange({ ...scanForm, ports: event.target.value })} required /><p className="muted">Creates candidates only. Private IPv4 ranges only. No auto-import.</p>{busy === 'scan' && <p className="checkMessage">{scanSizeHint(scanForm.cidr, scanForm.ports)} Elapsed: {scanElapsed}s. Still working, not frozen.</p>}{scanResult && <p className="checkMessage">{scanResult}</p>}<button disabled={busy === 'scan'}>{busy === 'scan' ? `Scanning ${scanElapsed}s...` : 'Scan into candidates'}</button></form>
      <form className="panel form" onSubmit={onSaveCandidate}><h2>Add Discovery Candidate</h2><input placeholder="IP address" value={candidateForm.ip_address} onChange={event => onCandidateFormChange({ ...candidateForm, ip_address: event.target.value })} required /><input placeholder="Hostname" value={candidateForm.hostname} onChange={event => onCandidateFormChange({ ...candidateForm, hostname: event.target.value })} /><div className="row"><input placeholder="Guessed kind, e.g. switch, access-point, nas" value={candidateForm.guessed_kind} onChange={event => onCandidateFormChange({ ...candidateForm, guessed_kind: event.target.value })} /><input placeholder="Open ports JSON, e.g. [22,80,443]" value={candidateForm.open_ports} onChange={event => onCandidateFormChange({ ...candidateForm, open_ports: event.target.value })} /></div><textarea placeholder="Notes" value={candidateForm.notes} onChange={event => onCandidateFormChange({ ...candidateForm, notes: event.target.value })} /><button disabled={busy === 'save-candidate'}>{busy === 'save-candidate' ? 'Saving...' : 'Add candidate'}</button></form>
      <section className="panel"><div className="panelHeader"><h2>Discovery Safety</h2><span>{newCandidates.length} new</span></div><p className="muted">Discovery is review-first. Candidates are not devices until you import them. This keeps scans from polluting inventory with random ghosts and printer goblins.</p><div className="summaryCards"><article><span>New</span><strong>{newCandidates.length}</strong><p>Waiting for import or ignore.</p></article><article><span>Imported</span><strong>{importedCandidates.length}</strong><p>Already represented in inventory.</p></article><article><span>Ignored</span><strong>{ignoredCandidates.length}</strong><p>Muted from review.</p></article><article><span>Web UI likely</span><strong>{webUiCandidates.length}</strong><p>Ports suggest a browser-facing admin surface.</p></article></div></section>
    </section>
    <section className="panel"><div className="panelHeader"><h2>Candidates</h2><span>{candidates.length} total</span></div><div className="checkList">{candidates.map(candidate => { const importedHost = hostByIp.get(candidate.ip_address); const ports = parsePorts(candidate.open_ports); const intent = candidateIntent(ports); return <article className="checkCard" key={candidate.id}><div><div className="cardTitle"><strong>{candidate.hostname || candidate.ip_address}</strong><span className={statusClass(candidate.status)}>{candidate.status}</span></div><span>{candidate.ip_address} · {candidate.guessed_kind} · {intent}</span><span>Ports {ports.length ? ports.join(', ') : 'none seen'} · last seen {candidate.last_seen_at}</span>{importedHost && <span>Imported as {importedHost.name}</span>}{candidate.notes && <p className="checkMessage">{candidate.notes}</p>}</div><div className="manageActions">{importedHost && <button className="secondary small" onClick={() => onShowHost(importedHost.id)}>Open device</button>}{importedHost && <button className="secondary small" onClick={() => onAddServiceForHost(importedHost)}>Add service</button>}{candidate.status !== 'imported' && !importedHost && <button className="secondary small" disabled={busy === `candidate-${candidate.id}`} onClick={() => onImportCandidate(candidate)}>{candidate.status === 'ignored' ? 'Import anyway' : 'Import device'}</button>}{candidate.status !== 'ignored' && <button className="secondary small" disabled={busy === `candidate-${candidate.id}`} onClick={() => onIgnoreCandidate(candidate.id)}>Ignore</button>}</div></article>; })}{candidates.length === 0 && <p className="muted">No candidates yet. Run a guarded scan above or add a candidate manually.</p>}</div></section>
  </>;
}
