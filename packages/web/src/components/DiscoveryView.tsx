import { useEffect, useState, type FormEvent } from 'react';
import { When } from './When.js';
import { invalidate } from '../lib/apiStore.js';
import { promptDialog } from '../lib/dialogs.js';
import { scanSizeHint, statusClass } from '../lib/ledgerUi.js';
import { cancelDiscoveryScan, fetchScanStatus, ignoreCandidate, importCandidate, saveCandidate, startDiscoveryScan } from '../state/actions.js';
import { emptyCandidate, emptyScan } from '../state/initialForms.js';
import type { DiscoveryCandidate, Host, ScanStatus } from '../types.js';

type DiscoveryViewProps = {
  candidates: DiscoveryCandidate[];
  hosts: Host[];
  onShowHost: (hostId: number) => void;
  onAddServiceForHost: (host: Host) => void;
  onImportedHost: (hostId: number) => void;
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

export function DiscoveryView({ candidates, hosts, onShowHost, onAddServiceForHost, onImportedHost }: DiscoveryViewProps) {
  const [scanForm, setScanForm] = useState(emptyScan);
  const [candidateForm, setCandidateForm] = useState(emptyCandidate);
  const [busy, setBusy] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState<ScanStatus | null>(null);
  const [scanStartedAt, setScanStartedAt] = useState<number | null>(null);
  const [scanElapsed, setScanElapsed] = useState(0);

  useEffect(() => {
    if (!scanStartedAt) return;
    setScanElapsed(Math.floor((Date.now() - scanStartedAt) / 1000));
    const timer = window.setInterval(() => {
      setScanElapsed(Math.floor((Date.now() - scanStartedAt) / 1000));
      void fetchScanStatus().then(status => { if (status) setScanStatus(status); });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [scanStartedAt]);

  // The scan runs server-side as a background job; poll until it lands so a
  // /24 sweep doesn't pin an HTTP request (or this tab) for minutes.
  async function submitScan(event: FormEvent) {
    event.preventDefault();
    setScanResult(null);
    setScanStatus(null);
    setScanElapsed(0);
    const started = await startDiscoveryScan(scanForm.cidr, scanForm.ports);
    if (!started) return;
    setBusy('scan');
    setScanStartedAt(Date.now());
    const poll = window.setInterval(() => {
      void fetchScanStatus().then(status => {
        if (!status || status.running) return;
        window.clearInterval(poll);
        setScanStatus(status);
        setBusy(null);
        setScanStartedAt(null);
        if (status.error) setScanResult(`Scan failed: ${status.error}`);
        else setScanResult(`Scan finished for ${status.cidr}: ${status.found ?? 0} candidate${status.found === 1 ? '' : 's'} found. Review the Candidates list below before importing.`);
        invalidate('candidates');
      });
    }, 2000);
  }

  async function handleCancelScan() {
    const status = await cancelDiscoveryScan();
    if (status) setScanStatus(status);
    setScanResult('Scan cancellation requested.');
  }

  async function submitCandidate(event: FormEvent) {
    event.preventDefault();
    setBusy('save-candidate');
    const saved = await saveCandidate(candidateForm);
    setBusy(null);
    if (saved) setCandidateForm(emptyCandidate);
  }

  async function handleIgnore(candidateId: number) {
    setBusy(`candidate-${candidateId}`);
    await ignoreCandidate(candidateId);
    setBusy(null);
  }

  async function handleImport(candidate: DiscoveryCandidate) {
    const name = await promptDialog({
      title: 'Import device',
      message: 'Name this device as it should appear in the inventory.',
      defaultValue: candidate.hostname || candidate.ip_address,
      confirmLabel: 'Import'
    });
    if (!name?.trim()) return;
    setBusy(`candidate-${candidate.id}`);
    const host = await importCandidate(candidate.id, name.trim(), candidate.guessed_kind);
    setBusy(null);
    if (host) onImportedHost(host.id);
  }

  const [statusTab, setStatusTab] = useState('all');
  const hostByIp = new Map<string, Host>();
  for (const host of hosts) {
    if (host.ip_address) hostByIp.set(host.ip_address, host);
    for (const iface of host.interfaces ?? []) hostByIp.set(iface.ip_address, host);
  }
  const newCandidates = candidates.filter(candidate => candidate.status === 'new');
  const importedCandidates = candidates.filter(candidate => candidate.status === 'imported' || hostByIp.has(candidate.ip_address));
  const ignoredCandidates = candidates.filter(candidate => candidate.status === 'ignored');
  const webUiCandidates = candidates.filter(candidate => candidateIntent(parsePorts(candidate.open_ports)) === 'web UI likely');
  const visibleCandidates = statusTab === 'all' ? candidates : candidates.filter(candidate => candidate.status === statusTab);
  const scanProgressText = scanStatus ? `${scanStatus.scannedHosts}/${scanStatus.totalHosts} hosts checked, ${scanStatus.found ?? 0} found.` : 'Still working, not frozen.';
  return <>
    <section className="gridTwo">
      <form className="panel form" onSubmit={submitScan}><h2>Guarded LAN Scan</h2><input placeholder="CIDR, private /24-/32 only" value={scanForm.cidr} onChange={event => setScanForm({ ...scanForm, cidr: event.target.value })} required /><input placeholder="Ports, comma-separated" value={scanForm.ports} onChange={event => setScanForm({ ...scanForm, ports: event.target.value })} required /><p className="muted">Creates candidates only. Private IPv4 ranges only. No auto-import.</p>{busy === 'scan' && <p className="checkMessage">{scanSizeHint(scanForm.cidr, scanForm.ports)} Elapsed: {scanElapsed}s. {scanProgressText}</p>}{scanResult && <p className="checkMessage">{scanResult}</p>}<div className="formActions"><button disabled={busy === 'scan'}>{busy === 'scan' ? `Scanning ${scanElapsed}s...` : 'Scan into candidates'}</button>{busy === 'scan' && <button type="button" className="secondary" onClick={() => void handleCancelScan()}>Cancel scan</button>}</div></form>
      <form className="panel form" onSubmit={submitCandidate}><h2>Add Discovery Candidate</h2><input placeholder="IP address" value={candidateForm.ip_address} onChange={event => setCandidateForm({ ...candidateForm, ip_address: event.target.value })} required /><input placeholder="Hostname" value={candidateForm.hostname} onChange={event => setCandidateForm({ ...candidateForm, hostname: event.target.value })} /><div className="row"><input placeholder="Guessed kind, e.g. switch, access-point, nas" value={candidateForm.guessed_kind} onChange={event => setCandidateForm({ ...candidateForm, guessed_kind: event.target.value })} /><input placeholder="Open ports JSON, e.g. [22,80,443]" value={candidateForm.open_ports} onChange={event => setCandidateForm({ ...candidateForm, open_ports: event.target.value })} /></div><textarea placeholder="Notes" value={candidateForm.notes} onChange={event => setCandidateForm({ ...candidateForm, notes: event.target.value })} /><button disabled={busy === 'save-candidate'}>{busy === 'save-candidate' ? 'Saving...' : 'Add candidate'}</button></form>
      <section className="panel"><div className="panelHeader"><h2>Discovery Safety</h2><span>{newCandidates.length} new</span></div><p className="muted">Discovery is review-first. Candidates are not devices until you import them. This keeps scans from polluting inventory with random stale endpoints.</p><div className="summaryCards"><article><span>New</span><strong>{newCandidates.length}</strong><p>Waiting for import or ignore.</p></article><article><span>Imported</span><strong>{importedCandidates.length}</strong><p>Already represented in inventory.</p></article><article><span>Ignored</span><strong>{ignoredCandidates.length}</strong><p>Muted from review.</p></article><article><span>Web UI likely</span><strong>{webUiCandidates.length}</strong><p>Ports suggest a browser-facing admin surface.</p></article></div></section>
    </section>
    <section className="panel"><div className="panelHeader"><h2>Candidates</h2><span>{visibleCandidates.length}/{candidates.length} shown</span></div><div className="incidentFilters">{['all', 'new', 'imported', 'ignored'].map(tab => <button key={tab} className={statusTab === tab ? 'activeTab small' : 'secondary small'} onClick={() => setStatusTab(tab)}>{tab}</button>)}</div><div className="checkList">{visibleCandidates.map(candidate => { const importedHost = hostByIp.get(candidate.ip_address); const ports = parsePorts(candidate.open_ports); const intent = candidateIntent(ports); return <article className="checkCard" key={candidate.id}><div><div className="cardTitle"><strong>{candidate.hostname || candidate.ip_address}</strong><span className={statusClass(candidate.status)}>{candidate.status}</span></div><span>{candidate.ip_address} · {candidate.guessed_kind} · {intent}</span><span>Ports {ports.length ? ports.join(', ') : 'none seen'} · last seen <When value={candidate.last_seen_at} /></span>{importedHost && <span>Imported as {importedHost.name}</span>}{candidate.notes && <p className="checkMessage">{candidate.notes}</p>}</div><div className="manageActions">{importedHost && <button className="secondary small" onClick={() => onShowHost(importedHost.id)}>Open device</button>}{importedHost && <button className="secondary small" onClick={() => onAddServiceForHost(importedHost)}>Add service</button>}{candidate.status !== 'imported' && !importedHost && <button className="secondary small" disabled={busy === `candidate-${candidate.id}`} onClick={() => void handleImport(candidate)}>{candidate.status === 'ignored' ? 'Import anyway' : 'Import device'}</button>}{candidate.status !== 'ignored' && <button className="secondary small" disabled={busy === `candidate-${candidate.id}`} onClick={() => void handleIgnore(candidate.id)}>Ignore</button>}</div></article>; })}{candidates.length > 0 && visibleCandidates.length === 0 && <p className="muted">No candidates in this tab.</p>}{candidates.length === 0 && <p className="muted">No candidates yet. Run a guarded scan above or add a candidate manually.</p>}</div></section>
  </>;
}
