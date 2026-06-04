import React, { FormEvent, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_DISCOVERY_PORTS_TEXT, DEFAULT_PROXY_BASE_DOMAIN } from '@homelab-ledger/shared';
import './styles.css';

const API = import.meta.env.VITE_API_URL ?? '';
const PROXY_BASE_DOMAIN = import.meta.env.VITE_PROXY_BASE_DOMAIN ?? DEFAULT_PROXY_BASE_DOMAIN;

type Summary = { hosts: { count: number }; services: { count: number }; openIncidents: { count: number }; critical: { count: number }; statuses: Array<{ status: string; count: number }> };
type Host = { id: number; name: string; hostname?: string; ip_address?: string; kind: string; environment: string; criticality: string; notes: string; parent_host_id?: number; parent_host_name?: string };
type Service = { id: number; host_id?: number; name: string; kind: string; url?: string; port?: number; criticality: string; status: string; host_name?: string; host_ip?: string; backup_policy: string; backup_method: string; snapshot_policy: string; rollback_plan: string; runbook: string; desired_hostname: string; exposure: string; proxy_mode: string; tls_mode: string; target_scheme: string; target_host: string; target_port?: number; notes: string; last_check_message?: string; last_checked_at?: string };
type Incident = { id: number; service_name?: string; title: string; severity: string; status: string; opened_at: string; resolved_at?: string; notes: string };
type CheckResult = { id: number; status: string; message: string; latency_ms?: number; checked_at: string; target: string };
type Check = { id: number; service_id: number; service_name: string; service_status: string; kind: string; target: string; interval_seconds: number; enabled: number; last_status?: string; last_message?: string; last_checked_at?: string };
type DiscoveryCandidate = { id: number; ip_address: string; hostname?: string; open_ports: string; guessed_kind: string; status: string; notes: string; first_seen_at: string; last_seen_at: string };
type Dependency = { id: number; service_id: number; depends_on_service_id: number; service_name: string; depends_on_service_name: string; notes: string };
type RecoveryPoint = { id: number; service_id?: number; service_name?: string; label: string; kind: string; status: string; artifact_ref: string; notes: string; verified_at: string; review_after_days: number; age_days?: number; review_due_at?: string; freshness_status?: string; created_at: string };
type BlastRadius = { service_id: number; service_name: string; service_status: string; affected_count: number; affected_services?: string };
type DiscoveryScanResult = { scanned: string; found: number; candidates: DiscoveryCandidate[] };
type ImportPreviewItem = { rowNumber: number; type: 'device' | 'service'; name: string; action: 'create' | 'update' | 'skip'; warnings: string[] };
type ImportPreview = { rows: number; devices: number; services: number; creates: number; updates: number; skips: number; warnings: string[]; items: ImportPreviewItem[] };
type DnsVerifyResult = { hostname: string; expectedIp: string; addresses: string[]; status: 'ok' | 'drift' | 'missing' | 'observed'; error?: string };
type ProxmoxWorkload = { id?: string; type?: string; node?: string; vmid?: number; name?: string; status?: string; cpu?: number; maxcpu?: number; mem?: number; maxmem?: number; disk?: number; maxdisk?: number; uptime?: number; tier?: string };
type ProxmoxStorage = { storage?: string; node?: string; type?: string; active?: number; enabled?: number; used?: number; total?: number; usage?: number | null };
type ProxmoxSnapshot = { backupType?: string; backupId?: string; vmid?: number | null; backupTime?: number | null; backupAt?: string | null; size?: number | null; owner?: string | null; verification?: unknown };
type ProxmoxBackupFreshness = { vmid: number; name?: string; type?: string; tier?: string; status?: string; latestSnapshot?: ProxmoxSnapshot | null; ageDays?: number | null };
type ProxmoxNode = { node: string; summary?: Record<string, unknown>; status?: Record<string, unknown> | null; storage: ProxmoxStorage[]; failedBackupTasks: Array<Record<string, unknown>>; errors: string[] };
type ProxmoxDashboard = { configured: boolean; datastore?: string; version?: Record<string, unknown> | null; pbsStatus?: Record<string, unknown> | null; pbsDatastoreStatus?: Record<string, unknown> | null; pbsSnapshots?: ProxmoxSnapshot[]; latestBackups?: Record<string, ProxmoxSnapshot>; backupFreshness?: ProxmoxBackupFreshness[]; nodes?: ProxmoxNode[]; workloads?: ProxmoxWorkload[]; backupJobs?: Array<Record<string, unknown>>; risk?: { stoppedCritical?: ProxmoxWorkload[]; failedBackupTasks?: Array<Record<string, unknown>>; storagePressure?: ProxmoxStorage[]; missingBackups?: ProxmoxBackupFreshness[]; staleBackups?: ProxmoxBackupFreshness[] }; errors?: string[] };

const emptyHost = { name: '', hostname: '', ip_address: '', kind: 'lxc', environment: 'homelab', criticality: 'normal', parent_host_id: '', notes: '' };
const emptyService = { host_id: '', name: '', kind: 'web', url: '', port: '', criticality: 'normal', backup_policy: '', backup_method: '', snapshot_policy: '', rollback_plan: '', runbook: '', desired_hostname: '', exposure: 'lan', proxy_mode: 'caddy', tls_mode: 'caddy_public_cert', target_scheme: '', target_host: '', target_port: '', notes: '' };
const emptyCheck = { service_id: '', kind: 'http', target: '', interval_seconds: '300', enabled: true };
const emptyCandidate = { ip_address: '', hostname: '', open_ports: '[]', guessed_kind: 'unknown', notes: '' };
const emptyScan = { cidr: '192.168.1.0/24', ports: DEFAULT_DISCOVERY_PORTS_TEXT };
const emptyDependency = { service_id: '', depends_on_service_id: '', notes: '' };
const emptyRecoveryPoint = { service_id: '', label: '', kind: 'snapshot', status: 'available', artifact_ref: '', verified_at: new Date().toISOString().slice(0, 10), review_after_days: '30', notes: '' };
const importHint = 'Download the template, fill rows, upload the finished CSV, preview changes, then import. Paste is still available as a fallback. Devices are upserted by device_name. Services are upserted by service_name and link via service_device_name.';

function scanSizeHint(cidr: string, ports: string) {
  const prefix = Number(cidr.split('/')[1]);
  const ipCount = Number.isFinite(prefix) ? Math.max(1, 2 ** (32 - prefix)) : null;
  const portCount = ports.split(',').map(port => port.trim()).filter(Boolean).length;
  if (!ipCount || !portCount) return 'Scanning private LAN range, this can take a minute.';
  return `Scanning up to ${ipCount} IPs across ${portCount} port${portCount === 1 ? '' : 's'}. /24 scans may take a couple minutes.`;
}

function statusClass(status: string) {
  if (status === 'healthy' || status === 'available') return 'status healthy';
  if (status === 'down' || status === 'failed') return 'status down';
  if (status === 'degraded' || status === 'stale') return 'status degraded';
  return 'status unknown';
}

function docsBadge(service: Service) {
  const missing = [];
  if (!service.backup_policy?.trim()) missing.push('backup');
  if (!service.runbook?.trim()) missing.push('runbook');
  if (!service.snapshot_policy?.trim()) missing.push('snapshot');
  if (!service.rollback_plan?.trim()) missing.push('rollback');
  if (missing.length === 0) return { className: 'transport https', label: 'Recovery docs present' };
  return { className: missing.length === 2 ? 'transport http' : 'transport tlsWarn', label: `Missing ${missing.join(' + ')}` };
}

function certExpiryBadge(service: Service) {
  const msg = service.last_check_message ?? '';
  const match = msg.match(/CERT_EXPIRES=([^·]+)/);
  if (!match) return null;
  const expiry = new Date(match[1].trim());
  if (Number.isNaN(expiry.getTime())) return null;
  const days = Math.ceil((expiry.getTime() - Date.now()) / 86_400_000);
  if (days < 0) return { className: 'transport http', label: `Cert expired ${Math.abs(days)}d ago` };
  if (days <= 14) return { className: 'transport http', label: `Cert expires in ${days}d` };
  if (days <= 30) return { className: 'transport tlsWarn', label: `Cert expires in ${days}d` };
  return { className: 'transport https', label: `Cert ${days}d` };
}

function transportBadge(service: Service) {
  if (!service.url) return null;
  const scheme = service.url.toLowerCase().startsWith('https://') ? 'https' : service.url.toLowerCase().startsWith('http://') ? 'http' : 'other';
  const msg = service.last_check_message ?? '';
  if (scheme === 'http') return { className: 'transport http', label: 'HTTP insecure' };
  if (scheme === 'https' && msg.includes('TLS_VALID')) return { className: 'transport https', label: 'HTTPS valid' };
  if (scheme === 'https' && msg.includes('TLS_INVALID')) return { className: 'transport tlsWarn', label: 'HTTPS cert issue' };
  if (scheme === 'https') return { className: 'transport pending', label: 'HTTPS unchecked' };
  return { className: 'transport pending', label: 'URL unchecked' };
}

function recoveryStatus(point: RecoveryPoint) {
  return point.freshness_status || point.status;
}

function formatBytes(value?: number | null) {
  if (!value || value <= 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let current = value;
  let unit = 0;
  while (current >= 1024 && unit < units.length - 1) { current /= 1024; unit += 1; }
  return `${current.toFixed(current >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatPercent(value?: number | null) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '-';
  return `${Math.round(value * 100)}%`;
}

function backupLabel(item?: ProxmoxBackupFreshness) {
  if (!item?.latestSnapshot) return 'No PBS backup seen';
  const age = typeof item.ageDays === 'number' ? `${item.ageDays}d ago` : 'age unknown';
  return `${item.latestSnapshot.backupType ?? 'backup'} ${item.latestSnapshot.backupAt?.slice(0, 10) ?? ''} · ${age}`;
}

function hostHealth(host: Host, services: Service[]) {
  const linked = services.filter(service => service.host_id === host.id);
  if (linked.length === 0) return { status: 'unknown', label: 'no services yet' };
  if (linked.some(service => service.status === 'down')) return { status: 'down', label: `${linked.length} service${linked.length === 1 ? '' : 's'}` };
  if (linked.some(service => service.status === 'degraded')) return { status: 'degraded', label: `${linked.length} service${linked.length === 1 ? '' : 's'}` };
  if (linked.every(service => service.status === 'healthy')) return { status: 'healthy', label: `${linked.length} service${linked.length === 1 ? '' : 's'}` };
  return { status: 'unknown', label: `${linked.length} service${linked.length === 1 ? '' : 's'}` };
}

async function jsonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = init?.body ? { 'Content-Type': 'application/json', ...(init.headers ?? {}) } : init?.headers;
  const response = await fetch(`${API}${path}`, { ...init, headers });
  if (!response.ok) throw new Error((await response.json()).error ?? response.statusText);
  return response.json();
}


function slugifyHostname(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'service';
}

function serviceTarget(service: Service) {
  if (service.target_host?.trim() && service.target_port) {
    const scheme = service.target_scheme?.trim() || (service.target_port === 443 || service.target_port === 8443 || service.target_port === 8006 ? 'https' : 'http');
    return { scheme, host: service.target_host.trim(), port: String(service.target_port), upstream: `${scheme}://${service.target_host.trim()}:${service.target_port}` };
  }
  if (service.url?.trim()) {
    try {
      const url = new URL(service.url);
      const port = url.port || (url.protocol === 'https:' ? '443' : '80');
      return { scheme: url.protocol.replace(':', ''), host: url.hostname, port, upstream: `${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ''}` };
    } catch {
      return null;
    }
  }
  if (!service.host_ip || !service.port) return null;
  const scheme = service.port === 443 || service.port === 8443 || service.port === 8006 ? 'https' : 'http';
  return { scheme, host: service.host_ip, port: String(service.port), upstream: `${scheme}://${service.host_ip}:${service.port}` };
}

function proxyWarnings(service: Service) {
  const target = serviceTarget(service);
  const warnings = [];
  if (service.proxy_mode === 'none') warnings.push('Proxy disabled by route intent');
  if (!service.desired_hostname?.trim()) warnings.push('No desired hostname set');
  if (service.exposure === 'public') warnings.push('Marked public exposure');
  if (!target) warnings.push('Missing URL or host IP + port');
  if (service.url?.startsWith('http://')) warnings.push('Currently plain HTTP');
  if (target?.scheme === 'https' && service.last_check_message?.includes('TLS_INVALID')) warnings.push('Upstream TLS has a cert issue');
  if (!service.host_ip && !service.url?.trim()) warnings.push('No device IP available');
  return warnings;
}

function App() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [hosts, setHosts] = useState<Host[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [checks, setChecks] = useState<Check[]>([]);
  const [candidates, setCandidates] = useState<DiscoveryCandidate[]>([]);
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [recoveryPoints, setRecoveryPoints] = useState<RecoveryPoint[]>([]);
  const [blastRadius, setBlastRadius] = useState<BlastRadius[]>([]);
  const [proxmox, setProxmox] = useState<ProxmoxDashboard | null>(null);
  const [histories, setHistories] = useState<Record<number, CheckResult[]>>({});
  const [hostForm, setHostForm] = useState(emptyHost);
  const [serviceForm, setServiceForm] = useState(emptyService);
  const [checkForm, setCheckForm] = useState(emptyCheck);
  const [candidateForm, setCandidateForm] = useState(emptyCandidate);
  const [scanForm, setScanForm] = useState(emptyScan);
  const [dependencyForm, setDependencyForm] = useState(emptyDependency);
  const [recoveryForm, setRecoveryForm] = useState(emptyRecoveryPoint);
  const [importCsv, setImportCsv] = useState('');
  const [importResult, setImportResult] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [scanResult, setScanResult] = useState<string | null>(null);
  const [scanStartedAt, setScanStartedAt] = useState<number | null>(null);
  const [scanElapsed, setScanElapsed] = useState(0);
  const [editingCheckId, setEditingCheckId] = useState<number | null>(null);
  const [editingHostId, setEditingHostId] = useState<number | null>(null);
  const [editingServiceId, setEditingServiceId] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [criticalityFilter, setCriticalityFilter] = useState('all');
  const [incidentFilter, setIncidentFilter] = useState('open');
  const [selectedHostId, setSelectedHostId] = useState<number | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<number | null>(null);
  const [activeView, setActiveView] = useState<'dashboard' | 'inventory' | 'infrastructure' | 'monitoring' | 'discovery' | 'relationships' | 'recovery' | 'review' | 'proxy' | 'import' | 'incidents' | 'admin'>('dashboard');
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [adminControls, setAdminControls] = useState(false);
  const [proxyDomain, setProxyDomain] = useState(PROXY_BASE_DOMAIN);
  const [caddyTargetIp, setCaddyTargetIp] = useState('');
  const [proxyOnlyNeedsWork, setProxyOnlyNeedsWork] = useState(true);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [dnsResults, setDnsResults] = useState<DnsVerifyResult[]>([]);

  useEffect(() => {
    if (!scanStartedAt) return;
    setScanElapsed(Math.floor((Date.now() - scanStartedAt) / 1000));
    const timer = window.setInterval(() => setScanElapsed(Math.floor((Date.now() - scanStartedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [scanStartedAt]);

  async function load() {
    setError(null);
    try {
      const [summaryData, hostsData, servicesData, incidentsData, checksData, candidatesData, dependenciesData, recoveryData, blastData, proxmoxData] = await Promise.all([
        jsonFetch<Summary>('/api/summary'), jsonFetch<Host[]>('/api/hosts'), jsonFetch<Service[]>('/api/services'), jsonFetch<Incident[]>('/api/incidents'), jsonFetch<Check[]>('/api/checks'), jsonFetch<DiscoveryCandidate[]>('/api/discovery/candidates'), jsonFetch<Dependency[]>('/api/dependencies'), jsonFetch<RecoveryPoint[]>('/api/recovery-points'), jsonFetch<BlastRadius[]>('/api/dependencies/blast-radius'), jsonFetch<ProxmoxDashboard>('/api/proxmox/dashboard')
      ]);
      setSummary(summaryData); setHosts(hostsData); setServices(servicesData); setIncidents(incidentsData); setChecks(checksData); setCandidates(candidatesData); setDependencies(dependenciesData); setRecoveryPoints(recoveryData); setBlastRadius(blastData); setProxmox(proxmoxData);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load dashboard'); }
  }

  async function runChecks() {
    setRunning(true); setError(null);
    try { await jsonFetch('/api/checks/run', { method: 'POST' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to run checks'); }
    finally { setRunning(false); }
  }

  async function syncChecks() {
    setBusy('sync-checks'); setError(null);
    try { await jsonFetch('/api/checks/sync', { method: 'POST' }); await runChecks(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to sync URL checks'); }
    finally { setBusy(null); }
  }

  async function saveHost(event: FormEvent) {
    event.preventDefault(); setBusy('add-host'); setError(null);
    try {
      const path = editingHostId ? `/api/hosts/${editingHostId}` : '/api/hosts';
      const method = editingHostId ? 'PUT' : 'POST';
      const savedHost = await jsonFetch<Host>(path, { method, body: JSON.stringify({ ...hostForm, parent_host_id: hostForm.parent_host_id ? Number(hostForm.parent_host_id) : null }) });
      setHostForm(emptyHost); setEditingHostId(null); await load(); showHost(savedHost.id);
    }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to save device'); }
    finally { setBusy(null); }
  }

  function editHost(host: Host) {
    setActiveView('admin');
    cancelServiceEdit();
    setEditingHostId(host.id);
    setHostForm({
      name: host.name ?? '', hostname: host.hostname ?? '', ip_address: host.ip_address ?? '',
      kind: host.kind ?? 'unknown', environment: host.environment ?? 'homelab',
      criticality: host.criticality ?? 'normal', parent_host_id: host.parent_host_id ? String(host.parent_host_id) : '', notes: host.notes ?? ''
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelHostEdit() { setEditingHostId(null); setHostForm(emptyHost); }

  async function saveService(event: FormEvent) {
    event.preventDefault(); setBusy('add-service'); setError(null);
    try {
      const body = { ...serviceForm, host_id: serviceForm.host_id ? Number(serviceForm.host_id) : null, port: serviceForm.port ? Number(serviceForm.port) : null, target_port: serviceForm.target_port ? Number(serviceForm.target_port) : null };
      const path = editingServiceId ? `/api/services/${editingServiceId}` : '/api/services';
      const method = editingServiceId ? 'PUT' : 'POST';
      const savedService = await jsonFetch<Service>(path, { method, body: JSON.stringify(body) });
      setServiceForm(emptyService); setEditingServiceId(null); await load(); showService(savedService.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to save service'); }
    finally { setBusy(null); }
  }

  function editService(service: Service) {
    setActiveView('admin');
    cancelHostEdit();
    setEditingServiceId(service.id);
    setServiceForm({
      host_id: service.host_id ? String(service.host_id) : '', name: service.name ?? '',
      kind: service.kind ?? 'web', url: service.url ?? '', port: service.port ? String(service.port) : '',
      criticality: service.criticality ?? 'normal', backup_policy: service.backup_policy ?? '',
      backup_method: service.backup_method ?? '', snapshot_policy: service.snapshot_policy ?? '', rollback_plan: service.rollback_plan ?? '',
      runbook: service.runbook ?? '', desired_hostname: service.desired_hostname ?? '', exposure: service.exposure ?? 'lan', proxy_mode: service.proxy_mode ?? 'caddy', tls_mode: service.tls_mode ?? 'caddy_public_cert', target_scheme: service.target_scheme ?? '', target_host: service.target_host ?? '', target_port: service.target_port ? String(service.target_port) : '', notes: service.notes ?? ''
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelServiceEdit() { setEditingServiceId(null); setServiceForm(emptyService); }

  async function deleteHost(id: number) {
    if (!confirm('Delete this device? Linked services will remain but lose their device link.')) return;
    setBusy(`host-${id}`); setError(null);
    try { await jsonFetch(`/api/hosts/${id}`, { method: 'DELETE' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete device'); }
    finally { setBusy(null); }
  }

  async function deleteService(id: number) {
    if (!confirm('Delete this service and its checks?')) return;
    setBusy(`service-${id}`); setError(null);
    try { await jsonFetch(`/api/services/${id}`, { method: 'DELETE' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete service'); }
    finally { setBusy(null); }
  }

  async function loadHistory(serviceId: number) {
    setBusy(`history-${serviceId}`); setError(null);
    try {
      const history = await jsonFetch<CheckResult[]>(`/api/services/${serviceId}/check-results`);
      setHistories(current => ({ ...current, [serviceId]: history }));
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load check history'); }
    finally { setBusy(null); }
  }

  async function resolveIncident(id: number) { await jsonFetch(`/api/incidents/${id}/resolve`, { method: 'POST' }); await load(); }


  async function saveCheck(event: FormEvent) {
    event.preventDefault(); setBusy('save-check'); setError(null);
    try {
      const body = { ...checkForm, service_id: Number(checkForm.service_id), interval_seconds: Number(checkForm.interval_seconds), enabled: checkForm.enabled };
      const path = editingCheckId ? `/api/checks/${editingCheckId}` : '/api/checks';
      const method = editingCheckId ? 'PUT' : 'POST';
      await jsonFetch(path, { method, body: JSON.stringify(body) });
      setCheckForm(emptyCheck); setEditingCheckId(null); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to save check'); }
    finally { setBusy(null); }
  }

  function editCheck(check: Check) {
    setEditingCheckId(check.id);
    setCheckForm({ service_id: String(check.service_id), kind: check.kind, target: check.target, interval_seconds: String(check.interval_seconds), enabled: check.enabled === 1 });
    setActiveView('monitoring');
  }

  function cancelCheckEdit() { setEditingCheckId(null); setCheckForm(emptyCheck); }

  async function toggleCheck(id: number) {
    setBusy(`check-${id}`); setError(null);
    try { await jsonFetch(`/api/checks/${id}/toggle`, { method: 'POST' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to toggle check'); }
    finally { setBusy(null); }
  }

  async function deleteCheck(id: number) {
    if (!confirm('Delete this check and its history?')) return;
    setBusy(`check-${id}`); setError(null);
    try { await jsonFetch(`/api/checks/${id}`, { method: 'DELETE' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete check'); }
    finally { setBusy(null); }
  }






  async function previewImport() {
    setBusy('preview-import'); setError(null); setImportResult(null);
    try {
      const result = await jsonFetch<ImportPreview>('/api/import/preview', { method: 'POST', body: JSON.stringify({ csv: importCsv }) });
      setImportPreview(result);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to preview import'); }
    finally { setBusy(null); }
  }

  async function importInventory(event: FormEvent) {
    event.preventDefault();
    if (!importPreview) { setError('Preview the CSV before importing so you can catch bad rows first.'); return; }
    setBusy('import'); setError(null); setImportResult(null);
    try {
      const result = await jsonFetch<{ devices: number; services: number; checksCreated: number; warnings: string[] }>('/api/import/inventory', { method: 'POST', body: JSON.stringify({ csv: importCsv }) });
      setImportResult(`Imported/updated ${result.devices} devices and ${result.services} services. Created ${result.checksCreated} checks.${result.warnings.length ? ` Warnings: ${result.warnings.join('; ')}` : ''}`);
      setImportPreview(null);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to import inventory'); }
    finally { setBusy(null); }
  }

  async function loadImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy('read-import-file'); setError(null); setImportResult(null); setImportPreview(null);
    try {
      setImportCsv(await file.text());
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to read CSV file'); }
    finally { setBusy(null); }
  }

  async function saveRecoveryPoint(event: FormEvent) {
    event.preventDefault(); setBusy('save-recovery'); setError(null);
    try {
      await jsonFetch('/api/recovery-points', { method: 'POST', body: JSON.stringify({ ...recoveryForm, service_id: recoveryForm.service_id ? Number(recoveryForm.service_id) : null, review_after_days: Number(recoveryForm.review_after_days) || 30 }) });
      setRecoveryForm(emptyRecoveryPoint); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to save recovery point'); }
    finally { setBusy(null); }
  }

  async function verifyRecoveryPoint(id: number) {
    setBusy(`recovery-${id}`); setError(null);
    try { await jsonFetch(`/api/recovery-points/${id}/verify`, { method: 'POST' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to verify recovery point'); }
    finally { setBusy(null); }
  }

  async function deleteRecoveryPoint(id: number) {
    if (!confirm('Delete this recovery point?')) return;
    setBusy(`recovery-${id}`); setError(null);
    try { await jsonFetch(`/api/recovery-points/${id}`, { method: 'DELETE' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete recovery point'); }
    finally { setBusy(null); }
  }

  async function saveDependency(event: FormEvent) {
    event.preventDefault(); setBusy('save-dependency'); setError(null);
    try {
      await jsonFetch('/api/dependencies', { method: 'POST', body: JSON.stringify({ ...dependencyForm, service_id: Number(dependencyForm.service_id), depends_on_service_id: Number(dependencyForm.depends_on_service_id) }) });
      setDependencyForm(emptyDependency); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to save dependency'); }
    finally { setBusy(null); }
  }

  async function deleteDependency(id: number) {
    if (!confirm('Remove this dependency relationship?')) return;
    setBusy(`dependency-${id}`); setError(null);
    try { await jsonFetch(`/api/dependencies/${id}`, { method: 'DELETE' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete dependency'); }
    finally { setBusy(null); }
  }

  async function runDiscoveryScan(event: FormEvent) {
    event.preventDefault(); setBusy('scan'); setError(null); setScanResult(null); setScanElapsed(0); setScanStartedAt(Date.now());
    try {
      const result = await jsonFetch<DiscoveryScanResult>('/api/discovery/scan', { method: 'POST', body: JSON.stringify({ cidr: scanForm.cidr, ports: scanForm.ports }) });
      setScanResult(`Scan finished for ${result.scanned}: ${result.found} candidate${result.found === 1 ? '' : 's'} found. Review the Candidates list below before importing.`);
      await load();
    }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to run discovery scan'); }
    finally { setBusy(null); setScanStartedAt(null); }
  }

  async function saveCandidate(event: FormEvent) {
    event.preventDefault(); setBusy('save-candidate'); setError(null);
    try { await jsonFetch('/api/discovery/candidates', { method: 'POST', body: JSON.stringify(candidateForm) }); setCandidateForm(emptyCandidate); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to save discovery candidate'); }
    finally { setBusy(null); }
  }

  async function ignoreCandidate(id: number) {
    setBusy(`candidate-${id}`); setError(null);
    try { await jsonFetch(`/api/discovery/candidates/${id}/ignore`, { method: 'POST' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to ignore candidate'); }
    finally { setBusy(null); }
  }

  async function importCandidate(candidate: DiscoveryCandidate) {
    const name = prompt('Device name?', candidate.hostname || candidate.ip_address);
    if (!name) return;
    setBusy(`candidate-${candidate.id}`); setError(null);
    try {
      const host = await jsonFetch<Host>(`/api/discovery/candidates/${candidate.id}/import-device`, { method: 'POST', body: JSON.stringify({ name, kind: candidate.guessed_kind }) });
      await load();
      editHost(host);
      setSelectedHostId(host.id);
    }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to import candidate'); }
    finally { setBusy(null); }
  }

  function addServiceForHost(host: Host, seedPort?: number) {
    setActiveView('admin');
    cancelHostEdit();
    cancelServiceEdit();
    const isHttps = seedPort === 443;
    const isHttp = seedPort === 80 || seedPort === 443;
    setServiceForm({
      ...emptyService,
      host_id: String(host.id),
      name: isHttp ? `${host.name} ${isHttps ? 'HTTPS' : 'HTTP'}` : `${host.name} service`,
      kind: isHttp ? 'web' : 'tcp',
      url: isHttp ? `${isHttps ? 'https' : 'http'}://${host.hostname || host.ip_address || host.name}` : '',
      port: seedPort ? String(seedPort) : ''
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showServices(nextStatus = 'all', nextCriticality = 'all') {
    setActiveView('inventory');
    setStatusFilter(nextStatus);
    setCriticalityFilter(nextCriticality);
    setSelectedHostId(null);
    setSelectedServiceId(null);
  }

  function showHost(hostId: number | null) {
    setActiveView('inventory');
    setSelectedHostId(hostId);
    setSelectedServiceId(null);
    setStatusFilter('all');
    setCriticalityFilter('all');
  }

  function showService(serviceId: number) {
    const service = services.find(item => item.id === serviceId);
    setActiveView('inventory');
    setSelectedServiceId(serviceId);
    setSelectedHostId(service?.host_id ?? null);
    setStatusFilter('all');
    setCriticalityFilter('all');
  }

  function openIncidents(nextFilter = 'open') {
    setActiveView('incidents');
    setIncidentFilter(nextFilter);
  }

  function openAdminForService(service?: Service) {
    setActiveView('admin');
    if (service) editService(service);
  }

  function openAdminForNew(kind: 'device' | 'service') {
    setActiveView('admin');
    cancelHostEdit();
    cancelServiceEdit();
    if (kind === 'service' && selectedHostId) setServiceForm(current => ({ ...current, host_id: String(selectedHostId) }));
  }

  async function copyText(label: string, text: string) {
    if (!text.trim()) { setCopyStatus(`Nothing to copy for ${label}.`); return; }
    setError(null);
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (!copied) throw new Error('Clipboard is blocked by this browser/context');
      }
      setCopyStatus(`Copied ${label}.`);
    } catch (err) {
      setCopyStatus(`${label} could not be copied automatically. Select the preview text below and copy it manually.`);
      setError(err instanceof Error ? err.message : 'Clipboard copy failed');
    }
  }

  async function verifyDnsPlan() {
    setBusy('verify-dns'); setError(null); setDnsResults([]);
    try {
      const result = await jsonFetch<{ checked: number; results: DnsVerifyResult[] }>('/api/dns/verify', {
        method: 'POST',
        body: JSON.stringify({ records: proxyPlanItems.map(item => ({ hostname: item.hostname, expectedIp: caddyTargetIp })) })
      });
      setDnsResults(result.results);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to verify DNS plan'); }
    finally { setBusy(null); }
  }

  useEffect(() => { void load(); }, []);

  const visibleServices = services.filter(service => {
    const haystack = [service.name, service.host_name, service.kind, service.url, service.desired_hostname, service.exposure, service.proxy_mode, service.tls_mode, service.notes, service.backup_policy, service.backup_method, service.snapshot_policy, service.rollback_plan, service.runbook].join(' ').toLowerCase();
    const matchesSearch = haystack.includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || service.status === statusFilter;
    const matchesCriticality = criticalityFilter === 'all' || service.criticality === criticalityFilter || (criticalityFilter === 'high-critical' && ['high', 'critical'].includes(service.criticality));
    const matchesHost = selectedHostId === null || service.host_id === selectedHostId;
    return matchesSearch && matchesStatus && matchesCriticality && matchesHost;
  });
  const visibleHosts = hosts.filter(host => {
    const linked = services.filter(service => service.host_id === host.id);
    const haystack = [host.name, host.hostname, host.ip_address, host.kind, host.notes, ...linked.map(service => service.name)].join(' ').toLowerCase();
    const matchesSelected = selectedHostId === null || host.id === selectedHostId;
    return matchesSelected && haystack.includes(search.toLowerCase());
  });
  const selectedHost = selectedHostId ? hosts.find(host => host.id === selectedHostId) : null;
  const selectedService = selectedServiceId ? services.find(service => service.id === selectedServiceId) : null;
  const selectedDependsOn = selectedService ? dependencies.filter(dep => dep.service_id === selectedService.id) : [];
  const selectedDependents = selectedService ? dependencies.filter(dep => dep.depends_on_service_id === selectedService.id) : [];

  const visibleIncidents = incidents.filter(incident => incidentFilter === 'all' || incident.status === incidentFilter);
  const hostByIp = new Map(hosts.filter(host => host.ip_address).map(host => [host.ip_address, host]));

  const staleRecoveryPoints = recoveryPoints.filter(point => ['stale', 'failed'].includes(recoveryStatus(point)));
  const checksByService = new Map<number, number>();
  checks.forEach(check => checksByService.set(check.service_id, (checksByService.get(check.service_id) ?? 0) + 1));
  const serviceReviewIssues = (service: Service) => [
    !service.host_id ? 'No device linked' : null,
    !service.url?.trim() && !service.port ? 'No URL or port' : null,
    !checksByService.has(service.id) ? 'No health check' : null,
    service.proxy_mode !== 'none' && !service.desired_hostname?.trim() ? 'No route hostname' : null,
    service.proxy_mode === 'caddy' && !serviceTarget(service) ? 'No proxy target' : null,
    service.exposure === 'public' ? 'Public exposure needs review' : null,
    !service.backup_policy?.trim() ? 'Missing backup notes' : null,
    !service.rollback_plan?.trim() ? 'Missing rollback plan' : null,
    !service.runbook?.trim() ? 'Missing runbook' : null
  ].filter((issue): issue is string => Boolean(issue));
  const unconfiguredServices = services.map(service => ({ service, issues: serviceReviewIssues(service) })).filter(item => item.issues.length > 0);
  const ticketGroups = [
    { label: 'Broken now', items: services.filter(service => ['down', 'degraded'].includes(service.status)).map(service => ({ service, issue: `${service.name} is ${service.status}` })) },
    { label: 'Route intent', items: services.filter(service => service.proxy_mode !== 'none' && (!service.desired_hostname?.trim() || !serviceTarget(service))).map(service => ({ service, issue: !service.desired_hostname?.trim() ? 'Missing desired hostname' : 'Missing proxy target' })) },
    { label: 'Insecure / TLS', items: services.filter(service => service.url?.startsWith('http://') || service.last_check_message?.includes('TLS_INVALID') || service.tls_mode === 'none').map(service => ({ service, issue: service.last_check_message?.includes('TLS_INVALID') ? 'TLS certificate issue' : service.tls_mode === 'none' ? 'No TLS intended' : 'Currently plain HTTP' })) },
    { label: 'Recovery docs', items: services.filter(service => !service.backup_policy?.trim() || !service.rollback_plan?.trim() || !service.runbook?.trim()).map(service => ({ service, issue: serviceReviewIssues(service).filter(issue => issue.startsWith('Missing')).join(', ') || 'Recovery metadata incomplete' })) }
  ];
  const proxyPlanItems = services.map(service => ({ service, hostname: service.desired_hostname?.trim() || `${slugifyHostname(service.name)}.${proxyDomain.replace(/^\*\.?/, '').trim() || 'local'}`, target: serviceTarget(service), warnings: proxyWarnings(service) })).filter(item => item.service.proxy_mode !== 'none' && (!proxyOnlyNeedsWork || item.warnings.length > 0 || item.service.url?.startsWith('http://') || !item.target));
  const caddyPlan = proxyPlanItems.filter(item => item.target).map(item => `${item.hostname} {\n  reverse_proxy ${item.target!.upstream}${item.target!.scheme === 'https' && item.service.tls_mode === 'upstream_self_signed' ? ` {\n    transport http {\n      tls_insecure_skip_verify\n    }\n  }` : ''}\n}`).join('\n\n');
  const dnsPlan = proxyPlanItems.map(item => `${item.hostname}  A  ${caddyTargetIp || '<caddy-ip>'}`).join('\n');
  const filtersActive = Boolean(search.trim()) || selectedHostId !== null || selectedServiceId !== null || statusFilter !== 'all' || criticalityFilter !== 'all';

  const riskItems = [
    ...services.filter(service => service.status === 'down').map(service => ({ level: 'down', text: `${service.name} is down`, serviceId: service.id, action: 'Open service' })),
    ...blastRadius.filter(item => ['down', 'degraded'].includes(item.service_status)).map(item => ({ level: item.service_status, text: `${item.service_name} impacts ${item.affected_count} dependent service${item.affected_count === 1 ? '' : 's'}`, serviceId: item.service_id, action: 'View blast radius' })),
    ...services.filter(service => service.status === 'degraded').map(service => ({ level: 'degraded', text: `${service.name} is degraded`, serviceId: service.id, action: 'Open service' })),
    ...staleRecoveryPoints.map(point => ({ level: recoveryStatus(point) === 'failed' ? 'down' : 'degraded', text: `${point.service_name ?? 'Manual recovery'}: ${point.label} needs verification`, serviceId: 0, action: 'Open recovery' })),
    ...services.filter(service => service.url?.startsWith('http://')).map(service => ({ level: 'down', text: `${service.name} uses insecure HTTP`, serviceId: service.id, action: 'Review service' })),
    ...services.filter(service => service.last_check_message?.includes('TLS_INVALID')).map(service => ({ level: 'degraded', text: `${service.name} has a certificate issue`, serviceId: service.id, action: 'Review cert' })),
    ...services.filter(service => !service.backup_policy?.trim()).map(service => ({ level: 'degraded', text: `${service.name} is missing backup notes`, serviceId: service.id, action: 'Add backup notes' })),
    ...services.filter(service => !service.snapshot_policy?.trim()).map(service => ({ level: 'degraded', text: `${service.name} is missing snapshot policy`, serviceId: service.id, action: 'Add snapshot plan' })),
    ...services.filter(service => !service.rollback_plan?.trim()).map(service => ({ level: 'degraded', text: `${service.name} is missing rollback plan`, serviceId: service.id, action: 'Add rollback' })),
    ...services.filter(service => !service.runbook?.trim()).map(service => ({ level: 'degraded', text: `${service.name} is missing a runbook`, serviceId: service.id, action: 'Add runbook' }))
  ].slice(0, 10);

  const nextActions = [
    incidents.filter(incident => incident.status === 'open').length > 0 ? { level: 'down', title: 'Review open incidents', detail: `${incidents.filter(incident => incident.status === 'open').length} ticket${incidents.filter(incident => incident.status === 'open').length === 1 ? '' : 's'} need a look before cleanup work.`, action: 'Open incidents', onClick: () => openIncidents('open') } : null,
    services.some(service => service.status === 'down') ? { level: 'down', title: 'Fix down services', detail: `${services.filter(service => service.status === 'down').length} service${services.filter(service => service.status === 'down').length === 1 ? '' : 's'} currently report down. Start here if anything feels broken.`, action: 'Show down', onClick: () => showServices('down') } : null,
    proxyPlanItems.length > 0 ? { level: services.some(service => service.url?.startsWith('http://')) ? 'degraded' : 'unknown', title: 'Tighten Proxy / DNS', detail: `${proxyPlanItems.length} route${proxyPlanItems.length === 1 ? '' : 's'} need review, DNS, or cleaner HTTPS.`, action: 'Open plan', onClick: () => setActiveView('proxy') } : null,
    staleRecoveryPoints.length > 0 ? { level: 'degraded', title: 'Verify recovery points', detail: `${staleRecoveryPoints.length} backup/snapshot artifact${staleRecoveryPoints.length === 1 ? '' : 's'} stale or failed.`, action: 'Open recovery', onClick: () => setActiveView('recovery') } : null,
    unconfiguredServices.length > 0 ? { level: 'unknown', title: 'Finish service records', detail: `${unconfiguredServices.length} service${unconfiguredServices.length === 1 ? '' : 's'} missing basics like checks, backup notes, rollback, or runbook.`, action: 'Open review queue', onClick: () => setActiveView('review') } : null
  ].filter((item): item is { level: string; title: string; detail: string; action: string; onClick: () => void } => Boolean(item)).slice(0, 4);

  const navGroups = [
    { label: 'Overview', items: [{ view: 'dashboard' as const, label: 'Dashboard', icon: '⌂' }, { view: 'infrastructure' as const, label: 'Infrastructure', icon: '▣' }, { view: 'review' as const, label: 'Review Queue', icon: '◇' }, { view: 'incidents' as const, label: 'Incidents', icon: '!' }] },
    { label: 'Inventory', items: [{ view: 'inventory' as const, label: 'Devices & Services', icon: '▦' }, { view: 'admin' as const, label: 'Add / Edit', icon: '+', admin: true }, { view: 'import' as const, label: 'Bulk Import', icon: '⇪', admin: true }, { view: 'discovery' as const, label: 'Discovery', icon: '⌕', admin: true }] },
    { label: 'Operations', items: [{ view: 'monitoring' as const, label: 'Monitoring', icon: '◉' }, { view: 'proxy' as const, label: 'Proxy / DNS', icon: '⇥' }, { view: 'relationships' as const, label: 'Relationships', icon: '⇄' }, { view: 'recovery' as const, label: 'Recovery', icon: '↺' }] }
  ];

  return <main className={navCollapsed ? 'app navIsCollapsed' : 'app'}>
    <aside className="sideNav" aria-label="Primary navigation">
      <div className="sideBrand"><div><strong>Ledger</strong><span>HomeOps</span></div><button className="navToggle" type="button" aria-label={navCollapsed ? 'Expand navigation' : 'Collapse navigation'} onClick={() => setNavCollapsed(value => !value)}>{navCollapsed ? '›' : '‹'}</button></div>
      {navGroups.map(group => <div className="navGroup" key={group.label}><span className="navGroupLabel">{group.label}</span>{group.items.filter(item => adminControls || !('admin' in item && item.admin)).map(item => <button key={item.view} className={activeView === item.view ? 'navItem activeNavItem' : 'navItem'} title={item.label} onClick={() => item.view === 'inventory' ? showHost(null) : setActiveView(item.view)}><span className="navIcon">{item.icon}</span><span className="navText">{item.label}</span></button>)}</div>)}
    </aside>
    <header className="hero"><div><p className="eyebrow">Local-first HomeOps</p><h1>Homelab Ledger</h1><p className="subtitle">Inventory, health, backups, incidents, and runbooks for the kingdom.</p></div><div className="actions"><button className={adminControls ? 'activeTab' : 'secondary'} onClick={() => setAdminControls(value => !value)}>{adminControls ? 'Admin controls on' : 'Operator mode'}</button><button onClick={runChecks} disabled={running}>{running ? 'Checking...' : 'Run checks'}</button>{adminControls && <button className="secondary" onClick={syncChecks} disabled={busy === 'sync-checks'}>{busy === 'sync-checks' ? 'Syncing...' : 'Sync checks'}</button>}<a className="buttonLink" href="/api/export">Export JSON</a></div></header>
    {error && <section className="error">{error}</section>}

    <section className="cards"><Metric label="Devices" value={summary?.hosts.count ?? '...'} hint="Open inventory" onClick={() => showHost(null)} /><Metric label="Services" value={summary?.services.count ?? '...'} hint="Open services" onClick={() => showServices('all')} /><Metric label="Critical services" value={summary?.critical.count ?? '...'} hint="Open critical/high" onClick={() => showServices('all', 'high-critical')} /><Metric label="Open incidents" value={summary?.openIncidents.count ?? '...'} hint="Open tickets" onClick={() => openIncidents('open')} /></section>

    {!adminControls && ['admin', 'import', 'discovery'].includes(activeView) && <section className="panel emptyState"><strong>Admin controls are hidden.</strong><p>Turn on Admin controls when you need to add, import, discover, or edit inventory.</p><button className="secondary small" onClick={() => setAdminControls(true)}>Enable admin controls</button></section>}

    {activeView === 'inventory' && <section className="panel toolbar"><input placeholder="Search devices, services, notes..." value={search} onChange={e => setSearch(e.target.value)} /><select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="all">All statuses</option><option value="healthy">Healthy</option><option value="degraded">Degraded</option><option value="down">Down</option><option value="unknown">Unknown</option></select><select value={criticalityFilter} onChange={e => setCriticalityFilter(e.target.value)}><option value="all">All criticalities</option><option value="critical">Critical</option><option value="high">High</option><option value="high-critical">High + critical</option><option value="normal">Normal</option><option value="low">Low</option></select><div className="toolbarActions">{adminControls && <button type="button" className="secondary" onClick={() => openAdminForNew('device')}>Add device</button>}{adminControls && <button type="button" className="secondary" onClick={() => openAdminForNew('service')}>Add service</button>}{filtersActive && <button type="button" className="secondary" onClick={() => { setSearch(''); setSelectedHostId(null); setSelectedServiceId(null); setStatusFilter('all'); setCriticalityFilter('all'); }}>Clear filters</button>}</div></section>}

    {activeView === 'inventory' && (selectedHost || selectedService) && <section className="panel focusPanel"><div className="panelHeader"><h2>{selectedService ? selectedService.name : selectedHost?.name}</h2><span>Focused view</span></div>{selectedHost && <p className="muted">{selectedHost.kind} · {selectedHost.hostname || selectedHost.ip_address || 'no address'} · {selectedHost.criticality}{selectedHost.parent_host_name ? ` · runs on ${selectedHost.parent_host_name}` : ''}</p>}{selectedService && <div className="focusActions"><button onClick={() => void loadHistory(selectedService.id)}>Load check history</button>{adminControls && <button className="secondary" onClick={() => openAdminForService(selectedService)}>Edit service</button>}{selectedService.url && <a className="buttonLink secondaryLink" href={selectedService.url} target="_blank" rel="noreferrer">Open URL</a>}</div>}{selectedService?.last_check_message && <p className="checkMessage">{selectedService.last_check_message}</p>}{selectedService && <div className="dependencyContext"><div><strong>Depends on</strong>{selectedDependsOn.length ? selectedDependsOn.map(dep => <button key={dep.id} className="inlineLink" onClick={() => showService(dep.depends_on_service_id)}>{dep.depends_on_service_name}</button>) : <span className="muted">No upstream dependencies mapped.</span>}</div><div><strong>Impacts</strong>{selectedDependents.length ? selectedDependents.map(dep => <button key={dep.id} className="inlineLink" onClick={() => showService(dep.service_id)}>{dep.service_name}</button>) : <span className="muted">No downstream dependents mapped.</span>}</div></div>}{selectedService && histories[selectedService.id]?.length ? <ol className="historyList">{histories[selectedService.id].map(result => <li key={result.id}><span className={statusClass(result.status)}>{result.status}</span><span>{result.checked_at}</span><span>{result.latency_ms ?? '-'}ms</span><p>{result.message}</p></li>)}</ol> : selectedService ? <p className="muted">Click Load check history for recent probe details.</p> : null}</section>}

    {activeView === 'dashboard' && <section className="panel"><div className="panelHeader"><h2>Operator Brief</h2><span>{adminControls ? 'admin controls visible' : 'read-first mode'}</span></div><div className="quickActions"><button className="secondary" onClick={() => openIncidents('open')}>{incidents.filter(i => i.status === 'open').length} open incidents</button><button className="secondary" onClick={() => showServices('down')}>{services.filter(service => service.status === 'down').length} down services</button><button className="secondary" onClick={() => setActiveView('recovery')}>{staleRecoveryPoints.length} recovery items need review</button><button className="secondary" onClick={() => setActiveView('review')}>{unconfiguredServices.length} services need configuration</button><button className="secondary" onClick={() => setActiveView('proxy')}>{proxyPlanItems.length} proxy/DNS items</button></div><p className="muted">Operator mode keeps the ledger readable. Flip on Admin controls only when you need to change inventory, imports, checks, or relationships.</p></section>}

    {activeView === 'dashboard' && <section className="panel"><div className="panelHeader"><h2>Next Best Actions</h2><span>{nextActions.length ? 'prioritized' : 'clear'}</span></div>{nextActions.length > 0 ? <div className="actionList">{nextActions.map(item => <button key={item.title} className="actionCard clickable" onClick={item.onClick}><span className={statusClass(item.level)}>{item.level}</span><strong>{item.title}</strong><p>{item.detail}</p><em>{item.action}</em></button>)}</div> : <div className="emptyState"><strong>No urgent next action.</strong><p>Run checks, import more inventory, or use Proxy / DNS to keep polishing routes.</p></div>}</section>}

    {activeView === 'review' && <section className="panel"><div className="panelHeader"><h2>Tickets / Review Queue</h2><span>{unconfiguredServices.length} services need configuration</span></div><p className="muted">Tickets are grouped by what kind of operator decision is needed. Open to inspect, flip on Admin controls to fix the source fields.</p><div className="ticketGroupGrid">{ticketGroups.map(group => <div className="ticketGroup" key={group.label}><h3>{group.label}</h3><span>{group.items.length} item{group.items.length === 1 ? '' : 's'}</span>{group.items.slice(0, 6).map(item => <button className="ticketMini clickable" key={`${group.label}-${item.service.id}-${item.issue}`} onClick={() => showService(item.service.id)}><strong>{item.service.name}</strong><p>{item.issue}</p>{adminControls && <em onClick={(event) => { event.stopPropagation(); editService(item.service); }}>Edit source</em>}</button>)}{group.items.length === 0 && <p className="muted">Clear.</p>}</div>)}</div></section>}

    {activeView === 'dashboard' && <section className="panel"><div className="panelHeader"><h2>Risk Radar</h2><span>{riskItems.length} visible</span></div>{riskItems.length > 0 ? <div className="riskList">{riskItems.map((item, index) => <button key={`${item.text}-${index}`} className="riskItem clickable" onClick={() => { const service = services.find(candidate => candidate.id === item.serviceId); if (!item.serviceId) setActiveView('recovery'); else if (adminControls && service && (item.action.startsWith('Add') || item.action.startsWith('Review'))) editService(service); else showService(item.serviceId); }}><span className={statusClass(item.level)}>{item.level}</span><strong>{item.text}</strong><em>{item.action}</em></button>)}</div> : <p className="muted">No obvious risks from current data. Suspiciously tidy.</p>}</section>}

    {activeView === 'dashboard' && adminControls && <section className="panel"><div className="panelHeader"><h2>Admin Quick Actions</h2><span>common moves</span></div><div className="quickActions"><button onClick={() => openAdminForNew('device')}>Add device</button><button className="secondary" onClick={() => openAdminForNew('service')}>Add service</button><button className="secondary" onClick={() => setActiveView('import')}>Bulk import</button><button className="secondary" onClick={() => setActiveView('discovery')}>Run discovery</button><button className="secondary" onClick={() => setActiveView('relationships')}>Map dependencies</button><button className="secondary" onClick={() => setActiveView('recovery')}>Add recovery point</button></div></section>}


    {activeView === 'infrastructure' && <section className="panel"><div className="panelHeader"><h2>Proxmox Core</h2><span>{proxmox?.configured ? 'read-only connector' : 'not configured'}</span></div>{proxmox?.configured ? <><div className="quickActions"><button className="secondary" onClick={() => void load()}>Refresh</button><button className="secondary" onClick={() => setActiveView('recovery')}>{proxmox.risk?.failedBackupTasks?.length ?? 0} failed backup tasks</button><button className="secondary" onClick={() => setActiveView('inventory')}>{proxmox.workloads?.length ?? 0} workloads</button><button className="secondary">{proxmox.pbsSnapshots?.length ?? 0} PBS snapshots</button><button className="secondary">Datastore {proxmox.datastore ?? 'unknown'}</button></div>{proxmox.errors?.length ? <div className="warningBox"><strong>Connector warnings</strong>{proxmox.errors.map(error => <p key={error}>{error}</p>)}</div> : null}</> : <div className="emptyState"><strong>Proxmox connector is waiting on deployment env vars.</strong><p>Add PVE/PBS URLs and API tokens to the Ledger service environment, then restart the service.</p></div>}</section>}

    {activeView === 'infrastructure' && proxmox?.configured && <section className="gridTwo"><section className="panel"><div className="panelHeader"><h2>Nodes</h2><span>{proxmox.nodes?.length ?? 0} total</span></div><div className="checkList">{proxmox.nodes?.map(node => { const status = node.status ?? {}; const cpu = typeof status.cpu === 'number' ? status.cpu : typeof node.summary?.cpu === 'number' ? node.summary.cpu : null; const memory = status.memory as { used?: number; total?: number } | undefined; return <article className="checkCard" key={node.node}><div><div className="cardTitle"><strong>{node.node}</strong><span className={statusClass(String(node.summary?.status ?? 'unknown'))}>{String(node.summary?.status ?? 'unknown')}</span></div><span>CPU {formatPercent(cpu)} · RAM {formatBytes(memory?.used)} / {formatBytes(memory?.total)}</span><span>{node.storage.length} storage entries · {node.failedBackupTasks.length} failed backup task(s)</span>{node.errors.length > 0 && <p className="checkMessage">{node.errors.join(' · ')}</p>}</div></article>; })}</div></section><section className="panel"><div className="panelHeader"><h2>Storage Pressure</h2><span>{proxmox.risk?.storagePressure?.length ?? 0} hot</span></div><div className="checkList">{(proxmox.nodes ?? []).flatMap(node => node.storage).map(storage => <article className="checkCard" key={`${storage.node}-${storage.storage}`}><div><div className="cardTitle"><strong>{storage.node} / {storage.storage}</strong><span className={typeof storage.usage === 'number' && storage.usage >= 0.85 ? 'status degraded' : 'status healthy'}>{formatPercent(storage.usage)}</span></div><span>{storage.type} · {formatBytes(storage.used)} / {formatBytes(storage.total)}</span><span>{storage.enabled ? 'enabled' : 'disabled'} · {storage.active ? 'active' : 'inactive'}</span></div></article>)}</div></section></section>}

    {activeView === 'infrastructure' && proxmox?.configured && <section className="panel"><div className="panelHeader"><h2>VM/LXC Workloads</h2><span>{proxmox.workloads?.length ?? 0} total</span></div><div className="checkList">{proxmox.workloads?.map(workload => { const backup = proxmox.backupFreshness?.find(item => item.vmid === Number(workload.vmid)); const backupStatus = !backup?.latestSnapshot ? 'degraded' : typeof backup.ageDays === 'number' && backup.ageDays > 2 && (workload.tier === 'tier0' || workload.tier === 'tier1') ? 'degraded' : 'healthy'; return <article className="checkCard" key={`${workload.type}-${workload.vmid}`}><div><div className="cardTitle"><strong>{workload.vmid} · {workload.name || workload.id}</strong><span className={statusClass(workload.status === 'running' ? 'healthy' : workload.tier === 'tier0' || workload.tier === 'tier1' ? 'degraded' : 'unknown')}>{workload.status ?? 'unknown'}</span></div><span>{workload.type} · {workload.node} · {workload.tier}</span><span>CPU {formatPercent(workload.cpu)} · RAM {formatBytes(workload.mem)} / {formatBytes(workload.maxmem)} · Disk {formatBytes(workload.disk)} / {formatBytes(workload.maxdisk)}</span><span className={statusClass(backupStatus)}>PBS: {backupLabel(backup)}</span></div></article>; })}</div></section>}

    {activeView === 'infrastructure' && proxmox?.configured && <section className="gridTwo"><section className="panel"><div className="panelHeader"><h2>PBS Latest Backups</h2><span>{proxmox.pbsSnapshots?.length ?? 0} snapshots</span></div><div className="checkList">{proxmox.backupFreshness?.filter(item => item.tier !== 'unclassified').map(item => <article className="checkCard" key={`backup-${item.vmid}`}><div><div className="cardTitle"><strong>{item.vmid} · {item.name}</strong><span className={statusClass(!item.latestSnapshot ? 'degraded' : typeof item.ageDays === 'number' && item.ageDays > 2 && (item.tier === 'tier0' || item.tier === 'tier1') ? 'degraded' : 'healthy')}>{item.latestSnapshot ? `${item.ageDays ?? '?'}d` : 'missing'}</span></div><span>{item.type} · {item.tier} · {item.status}</span><span>{backupLabel(item)}</span></div></article>)}{(proxmox.backupFreshness?.length ?? 0) === 0 && <p className="muted">No PBS snapshot data returned yet.</p>}</div></section><section className="panel"><div className="panelHeader"><h2>Backup Jobs</h2><span>{proxmox.backupJobs?.length ?? 0} configured</span></div><div className="checkList">{proxmox.backupJobs?.map((job, index) => <article className="checkCard" key={String(job.id ?? index)}><div><div className="cardTitle"><strong>{String(job.id ?? 'backup job')}</strong><span className="transport pending">{String(job.enabled ?? 'unknown')}</span></div><span>storage {String(job.storage ?? 'unknown')} · schedule {String(job.schedule ?? 'manual/unknown')}</span><span>{String(job.vmid ?? job.all ?? 'scope unknown')}</span></div></article>)}</div></section></section>}
+
+    {activeView === 'infrastructure' && proxmox?.configured && <section className="panel"><div className="panelHeader"><h2>Critical Risks</h2><span>{(proxmox.risk?.stoppedCritical?.length ?? 0) + (proxmox.risk?.failedBackupTasks?.length ?? 0) + (proxmox.risk?.missingBackups?.length ?? 0) + (proxmox.risk?.staleBackups?.length ?? 0)} visible</span></div><div className="checkList">{proxmox.risk?.missingBackups?.map(item => <article className="checkCard" key={`missing-backup-${item.vmid}`}><div><div className="cardTitle"><strong>{item.vmid} · {item.name}</strong><span className="status degraded">no PBS backup</span></div><span>{item.tier} workload has no matching PBS snapshot in {proxmox.datastore}.</span></div></article>)}{proxmox.risk?.staleBackups?.map(item => <article className="checkCard" key={`stale-backup-${item.vmid}`}><div><div className="cardTitle"><strong>{item.vmid} · {item.name}</strong><span className="status degraded">backup {item.ageDays}d old</span></div><span>{backupLabel(item)}</span></div></article>)}{proxmox.risk?.stoppedCritical?.map(workload => <article className="checkCard" key={`stopped-${workload.vmid}`}><div><div className="cardTitle"><strong>{workload.vmid} · {workload.name}</strong><span className="status degraded">stopped</span></div><span>{workload.tier} critical workload is not running.</span></div></article>)}{proxmox.risk?.failedBackupTasks?.slice(0, 10).map((task, index) => <article className="checkCard" key={String(task.upid ?? index)}><div><div className="cardTitle"><strong>{String(task.type ?? 'task')}</strong><span className="status down">{String(task.status ?? 'failed')}</span></div><span>{String(task.node ?? '')} · {String(task.user ?? '')}</span></div></article>)}</div></section>}


    {activeView === 'proxy' && <section className="gridTwo"><section className="panel form"><h2>Proxy / DNS Plan</h2><p className="muted">Preview-only for now. This turns inventory into clean hostnames, Caddy reverse-proxy blocks, and DNS records. Nothing is applied automatically.</p><div className="row"><input placeholder="Base domain" value={proxyDomain} onChange={e => setProxyDomain(e.target.value)} /><input placeholder="Caddy IP for DNS records" value={caddyTargetIp} onChange={e => { setCaddyTargetIp(e.target.value); setDnsResults([]); }} /></div><label className="checkToggle"><input type="checkbox" checked={proxyOnlyNeedsWork} onChange={e => setProxyOnlyNeedsWork(e.target.checked)} /> Show only services needing proxy/DNS attention</label><div className="formActions"><button type="button" className="secondary" onClick={() => void copyText('Caddyfile', caddyPlan)}>Copy Caddyfile</button><button type="button" className="secondary" onClick={() => void copyText('DNS plan', dnsPlan)}>Copy DNS plan</button><button type="button" disabled={busy === 'verify-dns'} onClick={() => void verifyDnsPlan()}>{busy === 'verify-dns' ? 'Checking DNS...' : 'Verify DNS'}</button></div>{copyStatus && <p className="copyStatus">{copyStatus}</p>}</section><section className="panel"><div className="panelHeader"><h2>Plan Summary</h2><span>{proxyPlanItems.length} services</span></div><p className="muted">Golden path: DNS points clean names at Caddy. Caddy terminates trusted HTTPS and proxies to the weird internal IP/port.</p><div className="previewStats"><span>{proxyPlanItems.filter(item => item.target).length} routable</span><span>{proxyPlanItems.filter(item => item.warnings.length).length} warnings</span><span>{services.filter(service => service.url?.startsWith('http://')).length} plain HTTP</span></div>{dnsResults.length > 0 && <div className="dnsResultList">{dnsResults.map(result => <div className="dnsResult" key={result.hostname}><span className={result.status === 'ok' ? 'transport https' : result.status === 'observed' ? 'transport pending' : result.status === 'drift' ? 'transport tlsWarn' : 'transport http'}>{result.status}</span><strong>{result.hostname}</strong><p>{result.addresses.length ? result.addresses.join(', ') : result.error || 'No A record found'}{result.expectedIp ? ` · expected ${result.expectedIp}` : ''}</p></div>)}</div>}</section></section>}

    {activeView === 'proxy' && <section className="panel"><div className="panelHeader"><h2>Manual Apply Checklist</h2><span>safe order</span></div><div className="stepList"><div><strong>1. Copy DNS plan</strong><p>Add or update A records in Windows DNS so each hostname points at the Caddy IP.</p></div><div><strong>2. Copy Caddyfile</strong><p>Paste routes into the real Caddyfile or include file, then run format, validate, and reload on the Caddy host.</p></div><div><strong>3. Verify DNS</strong><p>Use Verify DNS here. Green means Ledger resolves the hostname to the expected Caddy IP.</p></div><div><strong>4. Test the clean URL</strong><p>Open the new hostname or run checks after DNS and Caddy both agree.</p></div></div></section>}

    {activeView === 'proxy' && <section className="panel"><div className="panelHeader"><h2>Service Routes</h2><span>review before applying</span></div><div className="checkList">{proxyPlanItems.map(item => <article className="checkCard" key={item.service.id}><div><div className="cardTitle"><strong>{item.hostname}</strong><span className={item.target ? 'transport pending' : 'transport http'}>{item.target ? 'route planned' : 'needs target'}</span></div><span>{item.service.name} · {item.service.host_name || 'No device'} · {item.target?.upstream || 'No URL/port target'}</span>{item.warnings.length > 0 && <div className="serviceChips">{item.warnings.map(warning => <span className="transport tlsWarn" key={warning}>{warning}</span>)}</div>}</div><div className="manageActions"><button className="secondary small" onClick={() => showService(item.service.id)}>Open service</button>{adminControls && <button className="small" onClick={() => editService(item.service)}>Edit source</button>}</div></article>)}{proxyPlanItems.length === 0 && <div className="emptyState"><strong>No proxy/DNS work found.</strong><p>Turn off the filter to generate config for every service.</p></div>}</div></section>}

    {activeView === 'proxy' && <section className="gridTwo"><section className="panel"><div className="panelHeader"><h2>Caddyfile Preview</h2><span>export only</span></div><pre className="configPreview">{caddyPlan || '# No routable services yet'}</pre></section><section className="panel"><div className="panelHeader"><h2>DNS Plan</h2><span>{proxyDomain}</span></div><pre className="configPreview">{dnsPlan || '# No DNS records yet'}</pre></section></section>}

    {activeView === 'monitoring' && adminControls && <section className="gridTwo">
      <form className="panel form" onSubmit={saveCheck}><h2>{editingCheckId ? 'Edit Check' : 'Add Check'}</h2><select value={checkForm.service_id} onChange={e => setCheckForm({ ...checkForm, service_id: e.target.value })} required><option value="">Choose service</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select><div className="row"><select value={checkForm.kind} onChange={e => setCheckForm({ ...checkForm, kind: e.target.value })}><option value="http">http</option><option value="tcp">tcp</option><option value="smtp">smtp</option></select><input placeholder="Interval seconds" value={checkForm.interval_seconds} onChange={e => setCheckForm({ ...checkForm, interval_seconds: e.target.value })} /></div><input placeholder="Target, e.g. https://host/health or 10.2.3.5:8006" value={checkForm.target} onChange={e => setCheckForm({ ...checkForm, target: e.target.value })} required /><label className="checkToggle"><input type="checkbox" checked={checkForm.enabled} onChange={e => setCheckForm({ ...checkForm, enabled: e.target.checked })} /> Enabled</label><div className="formActions"><button disabled={busy === 'save-check'}>{busy === 'save-check' ? 'Saving...' : editingCheckId ? 'Save check' : 'Add check'}</button>{editingCheckId && <button type="button" className="secondary" onClick={cancelCheckEdit}>Cancel</button>}</div></form>
      <section className="panel"><div className="panelHeader"><h2>Monitoring Notes</h2><span>{checks.filter(check => check.enabled).length} enabled</span></div><p className="muted">HTTP checks validate reachability plus TLS. TCP/SMTP checks validate ports are reachable. Service status uses the worst current check, so one bad check still keeps attention on the service.</p>{adminControls && <button className="secondary" onClick={syncChecks} disabled={busy === 'sync-checks'}>Sync derived checks</button>}</section>
    </section>}

    {activeView === 'monitoring' && <section className="panel"><div className="panelHeader"><h2>Checks</h2><span>{checks.length} total</span></div><div className="checkList">{checks.map(check => <article className="checkCard" key={check.id}><div><div className="cardTitle"><strong>{check.service_name}</strong><span className={statusClass(check.last_status ?? 'unknown')}>{check.last_status ?? 'unknown'}</span></div><span>{check.kind.toUpperCase()} · {check.target}</span><span>{check.enabled ? 'enabled' : 'disabled'} · every {check.interval_seconds}s</span>{check.last_message && <p className="checkMessage">{check.last_message}</p>}{check.last_checked_at && <span>Last checked {check.last_checked_at}</span>}</div>{adminControls && <div className="manageActions"><button className="secondary small" onClick={() => editCheck(check)}>Edit</button><button className="secondary small" disabled={busy === `check-${check.id}`} onClick={() => void toggleCheck(check.id)}>{check.enabled ? 'Disable' : 'Enable'}</button><button className="danger small" disabled={busy === `check-${check.id}`} onClick={() => void deleteCheck(check.id)}>Delete</button></div>}</article>)}{checks.length === 0 && <p className="muted">No checks yet. Turn on Admin controls to sync checks or add one manually.</p>}</div></section>}


    {activeView === 'discovery' && adminControls && <section className="gridTwo">
      <form className="panel form" onSubmit={runDiscoveryScan}><h2>Guarded LAN Scan</h2><input placeholder="CIDR, private /24-/32 only" value={scanForm.cidr} onChange={e => setScanForm({ ...scanForm, cidr: e.target.value })} required /><input placeholder="Ports, comma-separated" value={scanForm.ports} onChange={e => setScanForm({ ...scanForm, ports: e.target.value })} required /><p className="muted">Creates candidates only. Private IPv4 ranges only. No auto-import.</p>{busy === 'scan' && <p className="checkMessage">{scanSizeHint(scanForm.cidr, scanForm.ports)} Elapsed: {scanElapsed}s. Still working, not frozen.</p>}{scanResult && <p className="checkMessage">{scanResult}</p>}<button disabled={busy === 'scan'}>{busy === 'scan' ? `Scanning ${scanElapsed}s...` : 'Scan into candidates'}</button></form>
      <form className="panel form" onSubmit={saveCandidate}><h2>Add Discovery Candidate</h2><input placeholder="IP address" value={candidateForm.ip_address} onChange={e => setCandidateForm({ ...candidateForm, ip_address: e.target.value })} required /><input placeholder="Hostname" value={candidateForm.hostname} onChange={e => setCandidateForm({ ...candidateForm, hostname: e.target.value })} /><div className="row"><input placeholder="Guessed kind, e.g. switch, access-point, nas" value={candidateForm.guessed_kind} onChange={e => setCandidateForm({ ...candidateForm, guessed_kind: e.target.value })} /><input placeholder="Open ports JSON, e.g. [22,80,443]" value={candidateForm.open_ports} onChange={e => setCandidateForm({ ...candidateForm, open_ports: e.target.value })} /></div><textarea placeholder="Notes" value={candidateForm.notes} onChange={e => setCandidateForm({ ...candidateForm, notes: e.target.value })} /><button disabled={busy === 'save-candidate'}>{busy === 'save-candidate' ? 'Saving...' : 'Add candidate'}</button></form>
      <section className="panel"><div className="panelHeader"><h2>Discovery Safety</h2><span>{candidates.filter(candidate => candidate.status === 'new').length} new</span></div><p className="muted">Discovery is review-first. Candidates are not devices until you import them. This keeps scans from polluting inventory with random ghosts and printer goblins.</p><p className="muted">Run a guarded CIDR scan above or add candidates manually. Candidates stay review-first until imported.</p></section>
    </section>}

    {activeView === 'discovery' && adminControls && <section className="panel"><div className="panelHeader"><h2>Candidates</h2><span>{candidates.length} total</span></div><div className="checkList">{candidates.map(candidate => { const importedHost = hostByIp.get(candidate.ip_address); return <article className="checkCard" key={candidate.id}><div><div className="cardTitle"><strong>{candidate.hostname || candidate.ip_address}</strong><span className={statusClass(candidate.status)}>{candidate.status}</span></div><span>{candidate.ip_address} · {candidate.guessed_kind}</span><span>Ports {candidate.open_ports || '[]'} · last seen {candidate.last_seen_at}</span>{importedHost && <span>Imported as {importedHost.name}</span>}{candidate.notes && <p className="checkMessage">{candidate.notes}</p>}</div><div className="manageActions">{importedHost && <button className="secondary small" onClick={() => showHost(importedHost.id)}>Open device</button>}{importedHost && <button className="secondary small" onClick={() => addServiceForHost(importedHost)}>Add service</button>}{candidate.status !== 'imported' && !importedHost && <button className="secondary small" disabled={busy === `candidate-${candidate.id}`} onClick={() => void importCandidate(candidate)}>{candidate.status === 'ignored' ? 'Import anyway' : 'Import device'}</button>}{candidate.status !== 'ignored' && <button className="secondary small" disabled={busy === `candidate-${candidate.id}`} onClick={() => void ignoreCandidate(candidate.id)}>Ignore</button>}</div></article>; })}{candidates.length === 0 && <p className="muted">No candidates yet. Run a guarded scan above or add a candidate manually.</p>}</div></section>}


    {activeView === 'import' && adminControls && <section className="gridTwo"><form className="panel form" onSubmit={importInventory}><h2>Bulk Import</h2><p className="muted">{importHint}</p><label className="fileDrop"><span>Upload completed CSV</span><input type="file" accept=".csv,text/csv" onChange={event => void loadImportFile(event)} /></label>{importCsv.trim() && <p className="checkMessage">CSV loaded: {importCsv.split(/\r?\n/).filter(Boolean).length - 1} data row(s). Preview before importing.</p>}<div className="formActions"><a className="buttonLink secondaryLink" href="/api/import/template.csv">Download CSV template</a><button type="button" className="secondary" disabled={busy === 'preview-import' || !importCsv.trim()} onClick={() => void previewImport()}>{busy === 'preview-import' ? 'Previewing...' : 'Preview CSV'}</button><button disabled={busy === 'import' || !importCsv.trim() || !importPreview}>{busy === 'import' ? 'Importing...' : importPreview ? 'Import previewed CSV' : 'Preview required'}</button></div><textarea className="importBox" placeholder="Optional fallback: paste completed CSV text here" value={importCsv} onChange={e => { setImportCsv(e.target.value); setImportPreview(null); setImportResult(null); }} />{importResult && <p className="checkMessage">{importResult}</p>}</form><section className="panel"><div className="panelHeader"><h2>Import Preview</h2><span>{importPreview ? `${importPreview.rows} rows` : 'dry run'}</span></div>{importPreview ? <><div className="previewStats"><span>{importPreview.devices} devices</span><span>{importPreview.services} services</span><span>{importPreview.creates} create</span><span>{importPreview.updates} update</span><span>{importPreview.skips} skip</span></div>{importPreview.warnings.length > 0 && <div className="warningBox"><strong>Warnings</strong>{importPreview.warnings.map(warning => <p key={warning}>{warning}</p>)}</div>}<div className="previewList">{importPreview.items.slice(0, 30).map(item => <article key={`${item.rowNumber}-${item.type}-${item.name}`} className="previewItem"><span>Row {item.rowNumber}</span><strong>{item.name}</strong><em>{item.type} · {item.action}</em>{item.warnings.map(warning => <p key={warning}>{warning}</p>)}</article>)}</div>{importPreview.items.length > 30 && <p className="muted">Showing first 30 rows. Import will process all rows.</p>}</> : <><p className="muted">Step 1: download the template. Step 2: upload the completed CSV. Step 3: preview. Step 4: import.</p><p className="muted">CSV import does not delete anything. That is deliberate. Teeth, but not chainsaw mode.</p></>}</section></section>}

    {activeView === 'admin' && adminControls && <section className="gridTwo">
      <form className="panel form" onSubmit={saveHost}><h2>{editingHostId ? 'Edit Device' : 'Add Device'}</h2><input placeholder="Name" value={hostForm.name} onChange={e => setHostForm({ ...hostForm, name: e.target.value })} required /><input placeholder="Hostname" value={hostForm.hostname} onChange={e => setHostForm({ ...hostForm, hostname: e.target.value })} /><input placeholder="IP address" value={hostForm.ip_address} onChange={e => setHostForm({ ...hostForm, ip_address: e.target.value })} /><div className="row"><input placeholder="Kind, e.g. proxmox, switch, access-point, lxc" value={hostForm.kind} onChange={e => setHostForm({ ...hostForm, kind: e.target.value })} /><select value={hostForm.criticality} onChange={e => setHostForm({ ...hostForm, criticality: e.target.value })}><option>normal</option><option>high</option><option>critical</option><option>low</option></select></div><select value={hostForm.parent_host_id} onChange={e => setHostForm({ ...hostForm, parent_host_id: e.target.value })}><option value="">No parent device / physical gear</option>{hosts.filter(host => host.id !== editingHostId).map(host => <option key={host.id} value={host.id}>Runs on / depends on {host.name}</option>)}</select><textarea placeholder="Notes" value={hostForm.notes} onChange={e => setHostForm({ ...hostForm, notes: e.target.value })} /><div className="formActions"><button disabled={busy === 'add-host'}>{busy === 'add-host' ? 'Saving...' : editingHostId ? 'Save device' : 'Add device'}</button>{editingHostId && <button type="button" className="secondary" onClick={cancelHostEdit}>Cancel</button>}</div></form>
      <form className="panel form" onSubmit={saveService}><h2>{editingServiceId ? 'Edit Service' : 'Add Service'}</h2><input placeholder="Name" value={serviceForm.name} onChange={e => setServiceForm({ ...serviceForm, name: e.target.value })} required /><select value={serviceForm.host_id} onChange={e => setServiceForm({ ...serviceForm, host_id: e.target.value })}><option value="">No device</option>{hosts.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}</select><div className="row"><input placeholder="Kind" value={serviceForm.kind} onChange={e => setServiceForm({ ...serviceForm, kind: e.target.value })} /><select value={serviceForm.criticality} onChange={e => setServiceForm({ ...serviceForm, criticality: e.target.value })}><option>normal</option><option>high</option><option>critical</option><option>low</option></select></div><input placeholder="Health URL, what checks should probe" value={serviceForm.url} onChange={e => setServiceForm({ ...serviceForm, url: e.target.value })} /><input placeholder="Port" value={serviceForm.port} onChange={e => setServiceForm({ ...serviceForm, port: e.target.value })} /><div className="formSubhead"><strong>Route Intent</strong><span>How this should be reached, not necessarily how it is reached today.</span></div><input placeholder={`Desired hostname, e.g. proxmox-web-ui.${PROXY_BASE_DOMAIN}`} value={serviceForm.desired_hostname} onChange={e => setServiceForm({ ...serviceForm, desired_hostname: e.target.value })} /><div className="row"><select value={serviceForm.exposure} onChange={e => setServiceForm({ ...serviceForm, exposure: e.target.value })}><option value="lan">LAN only</option><option value="vpn">VPN only</option><option value="public">Public</option><option value="blocked">Blocked / no access</option></select><select value={serviceForm.proxy_mode} onChange={e => setServiceForm({ ...serviceForm, proxy_mode: e.target.value })}><option value="caddy">Caddy proxy</option><option value="direct">Direct DNS</option><option value="none">No route</option></select></div><div className="row"><select value={serviceForm.tls_mode} onChange={e => setServiceForm({ ...serviceForm, tls_mode: e.target.value })}><option value="caddy_public_cert">Caddy trusted cert</option><option value="caddy_internal">Caddy internal CA</option><option value="upstream_self_signed">Upstream self-signed TLS</option><option value="none">No TLS</option></select><input placeholder="Target scheme, http/https" value={serviceForm.target_scheme} onChange={e => setServiceForm({ ...serviceForm, target_scheme: e.target.value })} /></div><div className="row"><input placeholder="Target host override, e.g. 10.2.3.5" value={serviceForm.target_host} onChange={e => setServiceForm({ ...serviceForm, target_host: e.target.value })} /><input placeholder="Target port override" value={serviceForm.target_port} onChange={e => setServiceForm({ ...serviceForm, target_port: e.target.value })} /></div><textarea placeholder="Backup policy, what is protected and how often" value={serviceForm.backup_policy} onChange={e => setServiceForm({ ...serviceForm, backup_policy: e.target.value })} /><input placeholder="Backup method, e.g. Proxmox snapshot, pfSense config export" value={serviceForm.backup_method} onChange={e => setServiceForm({ ...serviceForm, backup_method: e.target.value })} /><textarea placeholder="Snapshot/config policy, when to capture before changes" value={serviceForm.snapshot_policy} onChange={e => setServiceForm({ ...serviceForm, snapshot_policy: e.target.value })} /><textarea placeholder="Rollback plan, how to restore after a bad update" value={serviceForm.rollback_plan} onChange={e => setServiceForm({ ...serviceForm, rollback_plan: e.target.value })} /><textarea placeholder="Runbook" value={serviceForm.runbook} onChange={e => setServiceForm({ ...serviceForm, runbook: e.target.value })} /><div className="formActions"><button disabled={busy === 'add-service'}>{busy === 'add-service' ? 'Saving...' : editingServiceId ? 'Save service' : 'Add service'}</button>{editingServiceId && <button type="button" className="secondary" onClick={cancelServiceEdit}>Cancel</button>}</div></form>
    </section>}

    {activeView === 'inventory' && <section className="panel"><div className="panelHeader"><h2>Devices</h2><span>{visibleHosts.length}/{hosts.length} shown</span></div><div className="hostList">{visibleHosts.map(host => { const health = hostHealth(host, services); const linkedServices = services.filter(service => service.host_id === host.id); return <article className={`mini hostCard clickableCard ${selectedHostId === host.id ? 'selectedCard' : ''}`} key={host.id} onClick={() => showHost(host.id)}><div><div className="cardTitle"><strong>{host.name}</strong><span className={statusClass(health.status)}>{health.status}</span></div><span>{host.kind} · {host.hostname || host.ip_address || 'no address'} · {host.criticality}</span>{host.parent_host_name && <span>Runs on / depends on {host.parent_host_name}</span>}<span>{health.label}</span>{linkedServices.length > 0 ? <div className="serviceChips">{linkedServices.map(service => <button key={service.id} className={statusClass(service.status)} onClick={(event) => { event.stopPropagation(); showService(service.id); }}>{service.name}</button>)}</div> : adminControls ? <div className="serviceChips"><button className="secondary small" onClick={(event) => { event.stopPropagation(); addServiceForHost(host); }}>Add first service</button></div> : null}{host.notes && <p>{host.notes}</p>}{adminControls && <div className="manageActions inlineManage"><button className="secondary small" onClick={(event) => { event.stopPropagation(); editHost(host); }}>Edit device</button><button className="secondary small" onClick={(event) => { event.stopPropagation(); addServiceForHost(host); }}>Add service</button></div>}</div>{adminControls && <details className="dangerZone" onClick={event => event.stopPropagation()}><summary>Danger</summary><div className="manageActions"><button className="danger small" disabled={busy === `host-${host.id}`} onClick={() => void deleteHost(host.id)}>Delete device</button></div></details>}</article>; })}{visibleHosts.length === 0 && <div className="emptyState"><strong>No devices match this view.</strong><p>Clear filters or add the missing box to the ledger.</p><div className="formActions">{filtersActive && <button type="button" className="secondary small" onClick={() => { setSearch(''); setSelectedHostId(null); setSelectedServiceId(null); setStatusFilter('all'); setCriticalityFilter('all'); }}>Clear filters</button>}{adminControls && <button type="button" className="small" onClick={() => openAdminForNew('device')}>Add device</button>}</div></div>}</div></section>}

    {activeView === 'inventory' && <section className="panel"><div className="panelHeader"><h2>Services</h2><span>{visibleServices.length}/{services.length} shown</span></div><div className="serviceGrid">{visibleServices.map(service => { const badge = transportBadge(service); const certBadge = certExpiryBadge(service); const docs = docsBadge(service); return <article className={`service clickableCard ${selectedServiceId === service.id ? 'selectedCard' : ''}`} key={service.id} onClick={() => showService(service.id)}><div className="serviceTop"><div><h3>{service.name}</h3><p>{service.host_name ?? 'No device'} · {service.kind}</p></div><span className={statusClass(service.status)}>{service.status}</span></div><div className="badgeRow">{badge && <span className={badge.className}>{badge.label}</span>}{certBadge && <span className={certBadge.className}>{certBadge.label}</span>}<span className={docs.className}>{docs.label}</span></div>{service.desired_hostname && <p className="routeIntent">Intent: {service.desired_hostname} · {service.exposure} · {service.proxy_mode} · {service.tls_mode}</p>}{service.url && <a href={service.url} target="_blank" rel="noreferrer" onClick={event => event.stopPropagation()}>{service.url}</a>}{service.last_check_message && <p className="checkMessage">{service.last_check_message}</p>}<dl><div><dt>Criticality</dt><dd>{service.criticality}</dd></div><div><dt>Backup</dt><dd>{service.backup_policy || 'Not documented yet'}</dd></div><div><dt>Backup method</dt><dd>{service.backup_method || 'Not documented yet'}</dd></div><div><dt>Snapshot/config policy</dt><dd>{service.snapshot_policy || 'Not documented yet'}</dd></div><div><dt>Rollback</dt><dd>{service.rollback_plan || 'Not documented yet'}</dd></div><div><dt>Runbook</dt><dd>{service.runbook || 'Not documented yet'}</dd></div></dl><details className="historyZone" onClick={event => event.stopPropagation()}><summary>Check history</summary><button className="secondary small" disabled={busy === `history-${service.id}`} onClick={() => void loadHistory(service.id)}>{busy === `history-${service.id}` ? 'Loading...' : 'Load latest'}</button>{histories[service.id]?.length ? <ol className="historyList">{histories[service.id].map(result => <li key={result.id}><span className={statusClass(result.status)}>{result.status}</span><span>{result.checked_at}</span><span>{result.latency_ms ?? '-'}ms</span><p>{result.message}</p></li>)}</ol> : <p className="muted">No history loaded.</p>}</details>{adminControls && <details className="dangerZone" onClick={event => event.stopPropagation()}><summary>Manage</summary><div className="manageActions"><button className="secondary small" onClick={() => editService(service)}>Edit service</button><button className="danger small" disabled={busy === `service-${service.id}`} onClick={() => void deleteService(service.id)}>Delete service</button></div></details>}</article>; })}{visibleServices.length === 0 && <div className="emptyState"><strong>No services match this view.</strong><p>Clear filters, pick a different device, or add the service you expected to see.</p><div className="formActions">{filtersActive && <button type="button" className="secondary small" onClick={() => { setSearch(''); setSelectedHostId(null); setSelectedServiceId(null); setStatusFilter('all'); setCriticalityFilter('all'); }}>Clear filters</button>}{adminControls && <button type="button" className="small" onClick={() => openAdminForNew('service')}>Add service</button>}</div></div>}</div></section>}



    {activeView === 'recovery' && adminControls && <section className="gridTwo"><form className="panel form" onSubmit={saveRecoveryPoint}><h2>Add Recovery Point</h2><input placeholder="Label, e.g. pre-update snapshot" value={recoveryForm.label} onChange={e => setRecoveryForm({ ...recoveryForm, label: e.target.value })} required /><select value={recoveryForm.service_id} onChange={e => setRecoveryForm({ ...recoveryForm, service_id: e.target.value })}><option value="">Whole device/manual</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select><div className="row"><input placeholder="Kind" value={recoveryForm.kind} onChange={e => setRecoveryForm({ ...recoveryForm, kind: e.target.value })} /><select value={recoveryForm.status} onChange={e => setRecoveryForm({ ...recoveryForm, status: e.target.value })}><option>available</option><option>stale</option><option>failed</option><option>unknown</option></select></div><input placeholder="Artifact/reference, e.g. snapshot id, config file path" value={recoveryForm.artifact_ref} onChange={e => setRecoveryForm({ ...recoveryForm, artifact_ref: e.target.value })} /><div className="row"><input type="date" value={recoveryForm.verified_at} onChange={e => setRecoveryForm({ ...recoveryForm, verified_at: e.target.value })} /><input placeholder="Review after days" value={recoveryForm.review_after_days} onChange={e => setRecoveryForm({ ...recoveryForm, review_after_days: e.target.value })} /></div><textarea placeholder="Notes / rollback instructions" value={recoveryForm.notes} onChange={e => setRecoveryForm({ ...recoveryForm, notes: e.target.value })} /><button disabled={busy === 'save-recovery'}>{busy === 'save-recovery' ? 'Saving...' : 'Add recovery point'}</button></form><section className="panel"><div className="panelHeader"><h2>Recovery Freshness</h2><span>{staleRecoveryPoints.length} stale</span></div><p className="muted">Recovery points now have a verification date and review interval. If a snapshot/config/backup artifact ages past policy, it shows up here and in Risk Radar.</p><p className="muted">Still no restore automation. This is accountability, not chainsaw mode.</p></section></section>}

    {activeView === 'recovery' && <section className="panel"><div className="panelHeader"><h2>Recovery Points</h2><span>{recoveryPoints.length} total</span></div><div className="checkList">{recoveryPoints.map(point => { const status = recoveryStatus(point); return <article className="checkCard" key={point.id}><div><div className="cardTitle"><strong>{point.label}</strong><span className={statusClass(status)}>{status}</span></div><span>{point.service_name ?? 'Manual / device-level'} · {point.kind} · verified {point.verified_at}</span><span>Review due {point.review_due_at ?? 'unknown'} · age {point.age_days ?? 0}d / {point.review_after_days}d policy</span>{point.artifact_ref && <span>{point.artifact_ref}</span>}{point.notes && <p className="checkMessage">{point.notes}</p>}</div>{adminControls && <div className="manageActions"><button className="secondary small" disabled={busy === `recovery-${point.id}`} onClick={() => void verifyRecoveryPoint(point.id)}>Mark verified</button><button className="danger small" disabled={busy === `recovery-${point.id}`} onClick={() => void deleteRecoveryPoint(point.id)}>Delete</button></div>}</article>; })}{recoveryPoints.length === 0 && <p className="muted">No recovery points yet. Turn on Admin controls to add snapshots, backups, or config exports.</p>}</div></section>}

    {activeView === 'relationships' && adminControls && <section className="gridTwo"><form className="panel form" onSubmit={saveDependency}><h2>Add Service Dependency</h2><select value={dependencyForm.service_id} onChange={e => setDependencyForm({ ...dependencyForm, service_id: e.target.value })} required><option value="">Service</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select><select value={dependencyForm.depends_on_service_id} onChange={e => setDependencyForm({ ...dependencyForm, depends_on_service_id: e.target.value })} required><option value="">Depends on</option>{services.filter(service => String(service.id) !== dependencyForm.service_id).map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select><textarea placeholder="Notes, e.g. needs DNS, NAS storage, reverse proxy" value={dependencyForm.notes} onChange={e => setDependencyForm({ ...dependencyForm, notes: e.target.value })} /><button disabled={busy === 'save-dependency'}>{busy === 'save-dependency' ? 'Saving...' : 'Add relationship'}</button></form><section className="panel"><div className="panelHeader"><h2>Blast Radius</h2><span>{blastRadius.length} roots</span></div><p className="muted">If one of these services breaks, these are the downstream services that may catch fire next.</p><div className="blastList">{blastRadius.map(item => <button key={item.service_id} className="blastItem clickable" onClick={() => showService(item.service_id)}><span className={statusClass(item.service_status)}>{item.service_status}</span><strong>{item.service_name}</strong><em>{item.affected_count} affected</em><p>{item.affected_services || 'No named dependents'}</p></button>)}{blastRadius.length === 0 && <p className="muted">No dependency blast radius yet. Add dependencies to map failure chains.</p>}</div></section></section>}


    {activeView === 'relationships' && <section className="panel"><div className="panelHeader"><h2>Service Dependencies</h2><span>{dependencies.length} total</span></div><div className="checkList">{dependencies.map(dep => <article className="checkCard" key={dep.id}><div><div className="cardTitle"><strong>{dep.service_name}</strong><span className="transport pending">depends on</span><strong>{dep.depends_on_service_name}</strong></div>{dep.notes && <p className="checkMessage">{dep.notes}</p>}</div>{adminControls && <div className="manageActions"><button className="danger small" disabled={busy === `dependency-${dep.id}`} onClick={() => void deleteDependency(dep.id)}>Remove</button></div>}</article>)}{dependencies.length === 0 && <p className="muted">No service dependencies yet. Turn on Admin controls to map dependency chains.</p>}</div></section>}

    {activeView === 'incidents' && <section className="panel"><div className="panelHeader"><h2>Incident Tickets</h2><span>{incidents.filter(i => i.status === 'open').length} open</span></div><div className="incidentFilters"><button className={incidentFilter === 'open' ? 'activeTab small' : 'secondary small'} onClick={() => setIncidentFilter('open')}>Open</button><button className={incidentFilter === 'resolved' ? 'activeTab small' : 'secondary small'} onClick={() => setIncidentFilter('resolved')}>Resolved</button><button className={incidentFilter === 'all' ? 'activeTab small' : 'secondary small'} onClick={() => setIncidentFilter('all')}>All</button></div><div className="ticketList">{visibleIncidents.map(incident => <article className="ticket" key={incident.id}><div className="ticketTop"><div><span className="ticketId">HL-{String(incident.id).padStart(4, '0')}</span><h3>{incident.title}</h3></div><span className={statusClass(incident.status)}>{incident.status}</span></div><div className="ticketMeta"><span>{incident.service_name ?? 'Unknown service'}</span><span>{incident.severity}</span><span>Opened {incident.opened_at}</span>{incident.resolved_at && <span>Resolved {incident.resolved_at}</span>}</div>{incident.notes && <p>{incident.notes}</p>}{adminControls && <div className="ticketActions">{incident.status === 'open' && <button className="small" onClick={() => void resolveIncident(incident.id)}>Resolve ticket</button>}</div>}</article>)}{visibleIncidents.length === 0 && <p className="muted">No incidents in this view.</p>}</div></section>}
  </main>;
}

function Metric({ label, value, hint, onClick }: { label: string; value: string | number; hint?: string; onClick?: () => void }) { return <button className="metric clickable" onClick={onClick}><span>{label}</span><strong>{value}</strong>{hint && <em>{hint}</em>}</button>; }
createRoot(document.getElementById('root')!).render(<App />);
