import React, { FormEvent, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DEFAULT_PROXY_BASE_DOMAIN } from '@homelab-ledger/shared';
import type { ActiveView, AuditEntry, BackupArtifact, BlastRadius, Check, CheckResult, Dependency, DependencyStarterPackResult, DiscoveryCandidate, DiscoveryScanResult, DnsVerifyResult, DockerContainersResponse, Host, ImportPreview, Incident, MaintenanceWindow, NotificationPreview, NotificationTestResult, PfsenseDashboard, ProxmoxDashboard, ProxmoxMetrics, RecoveryPoint, Service, Summary } from './types.js';
import { AdminHiddenNotice } from './components/AdminHiddenNotice.js';
import { AuditLogView } from './components/AuditLogView.js';
import { ContainersView } from './components/ContainersView.js';
import { AdminInventoryForms } from './components/AdminInventoryForms.js';
import { AdminQuickActions } from './components/AdminQuickActions.js';
import { AppHeader } from './components/AppHeader.js';
import { BulkImportView } from './components/BulkImportView.js';
import { DashboardMetrics } from './components/DashboardMetrics.js';
import { DashboardCommandCenter } from './components/DashboardCommandCenter.js';
import { DashboardNextActions, type DashboardNextAction } from './components/DashboardNextActions.js';
import { DashboardOperatorBrief } from './components/DashboardOperatorBrief.js';
import { DashboardRiskRadar } from './components/DashboardRiskRadar.js';
import { InventoryFocusPanel } from './components/InventoryFocusPanel.js';
import { LabDataQualityPanel } from './components/LabDataQualityPanel.js';
import { InventoryHostList } from './components/InventoryHostList.js';
import { InventoryServiceList } from './components/InventoryServiceList.js';
import { DiscoveryView } from './components/DiscoveryView.js';
import { InfrastructureDashboard } from './components/InfrastructureDashboard.js';
import { InventoryToolbar } from './components/InventoryToolbar.js';
import { MetricsView } from './components/MetricsView.js';
import { MonitoringView } from './components/MonitoringView.js';
import { OpsOverviewDashboard } from './components/OpsOverviewDashboard.js';
import { ProxyDnsView } from './components/ProxyDnsView.js';
import { IncidentsView } from './components/IncidentsView.js';
import { RecoveryView } from './components/RecoveryView.js';
import { RelationshipsView } from './components/RelationshipsView.js';
import { ReviewQueue } from './components/ReviewQueue.js';
import { SideNav } from './components/SideNav.js';
import { jsonFetch } from './lib/api.js';
import { serviceTarget } from './lib/ledgerUi.js';
import { buildReviewTicketGroups, buildRiskItems, staleRecoveryPoints as selectStaleRecoveryPoints, unconfiguredServices as selectUnconfiguredServices } from './lib/dashboardSelectors.js';
import { checkToForm, hostToForm, serviceToForm } from './lib/formMappers.js';
import { checkPayload, dependencyPayload, hostPayload, recoveryPointPayload, servicePayload } from './lib/formPayloads.js';
import { filterHosts, filterServices, filtersAreActive, selectedDependents as selectSelectedDependents, selectedDependsOn as selectSelectedDependsOn, selectedHost as selectSelectedHost, selectedService as selectSelectedService } from './lib/inventorySelectors.js';
import { hostDeleteImpact, serviceDeleteImpact } from './lib/deleteImpact.js';
import { restoreOrder as selectRestoreOrder, serviceDownstreamImpact } from './lib/dependencyImpact.js';
import { buildHostImpact } from './lib/hostImpact.js';
import { buildLabQualityReport } from './lib/labQuality.js';
import { buildOpsOverview } from './lib/opsOverview.js';
import { buildCaddyPlan, buildDnsPlan, buildProxyPlanItems } from './lib/routePlanning.js';
import { buildCommandPlan, type CommandPlanItem } from './lib/commandPlan.js';
import { emptyCandidate, emptyCheck, emptyDependency, emptyHost, emptyRecoveryPoint, emptyScan, emptyService, importHint } from './state/initialForms.js';
import './styles.css';

const PROXY_BASE_DOMAIN = import.meta.env.VITE_PROXY_BASE_DOMAIN ?? DEFAULT_PROXY_BASE_DOMAIN;

function App() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [hosts, setHosts] = useState<Host[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [checks, setChecks] = useState<Check[]>([]);
  const [candidates, setCandidates] = useState<DiscoveryCandidate[]>([]);
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [starterPackResult, setStarterPackResult] = useState<DependencyStarterPackResult | null>(null);
  const [opsMessage, setOpsMessage] = useState<string | null>(null);
  const [recoveryPoints, setRecoveryPoints] = useState<RecoveryPoint[]>([]);
  const [backupArtifacts, setBackupArtifacts] = useState<BackupArtifact[]>([]);
  const [blastRadius, setBlastRadius] = useState<BlastRadius[]>([]);
  const [proxmox, setProxmox] = useState<ProxmoxDashboard | null>(null);
  const [notificationPreview, setNotificationPreview] = useState<NotificationPreview | null>(null);
  const [notificationTestResult, setNotificationTestResult] = useState<string | null>(null);
  const [docker, setDocker] = useState<DockerContainersResponse | null>(null);
  const [maintenanceWindows, setMaintenanceWindows] = useState<MaintenanceWindow[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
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
  const [activeView, setActiveView] = useState<ActiveView>('dashboard');
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [adminControls, setAdminControls] = useState(false);
  const [proxyDomain, setProxyDomain] = useState(PROXY_BASE_DOMAIN);
  const [caddyTargetIp, setCaddyTargetIp] = useState('');
  const [proxyOnlyNeedsWork, setProxyOnlyNeedsWork] = useState(true);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [dnsResults, setDnsResults] = useState<DnsVerifyResult[]>([]);
  const [proxmoxMetrics, setProxmoxMetrics] = useState<ProxmoxMetrics | null>(null);
  const [pfsense, setPfsense] = useState<PfsenseDashboard | null>(null);
  const [metricsTimeframe, setMetricsTimeframe] = useState('hour');
  const [metricsAutoRefresh, setMetricsAutoRefresh] = useState(true);
  const [metricsUpdatedAt, setMetricsUpdatedAt] = useState<number | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);

  useEffect(() => {
    if (!scanStartedAt) return;
    setScanElapsed(Math.floor((Date.now() - scanStartedAt) / 1000));
    const timer = window.setInterval(() => setScanElapsed(Math.floor((Date.now() - scanStartedAt) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [scanStartedAt]);

  async function load() {
    setError(null);
    try {
      const [summaryData, hostsData, servicesData, incidentsData, checksData, candidatesData, dependenciesData, recoveryData, backupArtifactData, blastData, proxmoxData, notificationData, maintenanceData, dockerData] = await Promise.all([
        jsonFetch<Summary>('/api/summary'), jsonFetch<Host[]>('/api/hosts'), jsonFetch<Service[]>('/api/services'), jsonFetch<Incident[]>('/api/incidents'), jsonFetch<Check[]>('/api/checks'), jsonFetch<DiscoveryCandidate[]>('/api/discovery/candidates'), jsonFetch<Dependency[]>('/api/dependencies'), jsonFetch<RecoveryPoint[]>('/api/recovery-points'), jsonFetch<BackupArtifact[]>('/api/backup-artifacts'), jsonFetch<BlastRadius[]>('/api/dependencies/blast-radius'), jsonFetch<ProxmoxDashboard>('/api/proxmox/dashboard'), jsonFetch<NotificationPreview>('/api/notifications/preview'), jsonFetch<MaintenanceWindow[]>('/api/maintenance-windows'), jsonFetch<DockerContainersResponse>('/api/docker/containers')
      ]);
      setSummary(summaryData); setHosts(hostsData); setServices(servicesData); setIncidents(incidentsData); setChecks(checksData); setCandidates(candidatesData); setDependencies(dependenciesData); setRecoveryPoints(recoveryData); setBackupArtifacts(backupArtifactData); setBlastRadius(blastData); setProxmox(proxmoxData); setNotificationPreview(notificationData); setMaintenanceWindows(maintenanceData); setDocker(dockerData);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load dashboard'); }
  }

  async function loadMetrics(timeframe: string) {
    setMetricsLoading(true);
    try {
      const [metricsData, pfsenseData] = await Promise.all([
        jsonFetch<ProxmoxMetrics>(`/api/proxmox/metrics?timeframe=${encodeURIComponent(timeframe)}`),
        jsonFetch<PfsenseDashboard>('/api/pfsense/dashboard')
      ]);
      setProxmoxMetrics(metricsData); setPfsense(pfsenseData); setMetricsUpdatedAt(Date.now());
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to load metrics'); }
    finally { setMetricsLoading(false); }
  }

  async function loadNotificationPreview() {
    setBusy('notifications-preview'); setError(null);
    try { setNotificationPreview(await jsonFetch<NotificationPreview>('/api/notifications/preview')); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to load notification preview'); }
    finally { setBusy(null); }
  }

  async function sendTestNotification() {
    setBusy('notifications-test'); setError(null); setNotificationTestResult(null);
    try {
      const result = await jsonFetch<NotificationTestResult>('/api/notifications/test', { method: 'POST' });
      setNotificationTestResult(result.delivered ? `Delivered: ${result.reason}` : `Not delivered: ${result.reason}`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to send test notification'); }
    finally { setBusy(null); }
  }

  function draftRecoveryPoint(service: Service) {
    const today = new Date().toISOString().slice(0, 10);
    setRecoveryForm({
      service_id: String(service.id),
      label: `${service.name} recovery proof`,
      kind: service.backup_method || service.backup_policy || 'backup/snapshot',
      status: 'unknown',
      artifact_ref: '',
      verified_at: today,
      review_after_days: service.criticality === 'critical' ? '30' : service.criticality === 'high' ? '45' : '90',
      notes: service.rollback_plan || 'Document restore steps, verification target, and rollback caveats.'
    });
    setActiveView('recovery');
    setAdminControls(true);
  }

  function draftArtifactRecovery(artifact: BackupArtifact) {
    const today = new Date().toISOString().slice(0, 10);
    setRecoveryForm({
      service_id: artifact.service_id ? String(artifact.service_id) : '',
      label: `${artifact.service_name ?? (artifact.workload_ref || 'Backup')} restore proof`,
      kind: `${artifact.kind}-restore-test`,
      status: 'unknown',
      artifact_ref: artifact.external_id,
      verified_at: today,
      review_after_days: '90',
      notes: `Candidate artifact from ${artifact.source_name ?? 'backup source'} (${artifact.workload_ref || 'unknown workload'}). Restore to a safe test ID/target, verify health, then mark available.`
    });
    setActiveView('recovery');
    setAdminControls(true);
  }

  // Poll live metrics only while the Metrics view is open, so we don't hammer
  // the connectors from other screens. Re-runs on timeframe or toggle changes.
  useEffect(() => {
    if (activeView !== 'metrics') return;
    void loadMetrics(metricsTimeframe);
    if (!metricsAutoRefresh) return;
    const timer = window.setInterval(() => void loadMetrics(metricsTimeframe), 10000);
    return () => window.clearInterval(timer);
  }, [activeView, metricsTimeframe, metricsAutoRefresh]);


  async function syncPbsArtifacts() {
    setBusy('sync-pbs-artifacts'); setError(null); setOpsMessage(null);
    try {
      const result = await jsonFetch<{ ok: boolean; synced: number; message?: string; errors?: string[] }>('/api/backup-sources/sync-proxmox', { method: 'POST' });
      setOpsMessage(result.ok ? result.message ?? `Synced ${result.synced} PBS artifact(s).` : `PBS sync needs attention: ${(result.errors ?? []).join('; ')}`);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to sync PBS artifacts'); }
    finally { setBusy(null); }
  }

  async function previewDependencyStarterPack() {
    setBusy('dependency-starter-preview'); setError(null); setOpsMessage(null);
    try {
      const result = await jsonFetch<DependencyStarterPackResult>('/api/dependencies/starter-pack', { method: 'POST' });
      setStarterPackResult(result);
      setOpsMessage(result.message);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to preview dependency starter pack'); }
    finally { setBusy(null); }
  }

  async function applyDependencyStarterPack() {
    setBusy('dependency-starter-apply'); setError(null); setOpsMessage(null);
    try {
      const result = await jsonFetch<DependencyStarterPackResult>('/api/dependencies/starter-pack?apply=true', { method: 'POST' });
      setStarterPackResult(result);
      setOpsMessage(result.message);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to apply dependency starter pack'); }
    finally { setBusy(null); }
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
      const savedHost = await jsonFetch<Host>(path, { method, body: JSON.stringify(hostPayload(hostForm)) });
      setHostForm(emptyHost); setEditingHostId(null); await load(); showHost(savedHost.id);
    }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to save device'); }
    finally { setBusy(null); }
  }

  function editHost(host: Host) {
    setActiveView('admin');
    cancelServiceEdit();
    setEditingHostId(host.id);
    setHostForm(hostToForm(host));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelHostEdit() { setEditingHostId(null); setHostForm(emptyHost); }

  async function saveService(event: FormEvent) {
    event.preventDefault(); setBusy('add-service'); setError(null);
    try {
      const path = editingServiceId ? `/api/services/${editingServiceId}` : '/api/services';
      const method = editingServiceId ? 'PUT' : 'POST';
      const savedService = await jsonFetch<Service>(path, { method, body: JSON.stringify(servicePayload(serviceForm)) });
      setServiceForm(emptyService); setEditingServiceId(null); await load(); showService(savedService.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to save service'); }
    finally { setBusy(null); }
  }

  function editService(service: Service) {
    setActiveView('admin');
    cancelHostEdit();
    setEditingServiceId(service.id);
    setServiceForm(serviceToForm(service));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelServiceEdit() { setEditingServiceId(null); setServiceForm(emptyService); }

  async function deleteHost(id: number) {
    if (!confirm(hostDeleteImpact(id, hosts, services).confirmMessage)) return;
    setBusy(`host-${id}`); setError(null);
    try { await jsonFetch(`/api/hosts/${id}`, { method: 'DELETE' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete device'); }
    finally { setBusy(null); }
  }

  async function deleteService(id: number) {
    if (!confirm(serviceDeleteImpact(id, dependencies, blastRadius).confirmMessage)) return;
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

  async function resolveIncident(id: number) {
    setBusy(`incident-resolve-${id}`); setError(null);
    try { await jsonFetch(`/api/incidents/${id}/resolve`, { method: 'POST' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to resolve incident'); }
    finally { setBusy(null); }
  }

  async function acknowledgeIncident(id: number) {
    setBusy(`incident-ack-${id}`); setError(null);
    try { await jsonFetch(`/api/incidents/${id}/acknowledge`, { method: 'POST' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to acknowledge incident'); }
    finally { setBusy(null); }
  }

  async function createMaintenanceWindow(window: { service_id: number | null; label: string; duration_minutes: number }) {
    setBusy('maintenance-create'); setError(null);
    try { await jsonFetch('/api/maintenance-windows', { method: 'POST', body: JSON.stringify(window) }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to create maintenance window'); }
    finally { setBusy(null); }
  }

  async function deleteMaintenanceWindow(id: number) {
    setBusy(`maintenance-${id}`); setError(null);
    try { await jsonFetch(`/api/maintenance-windows/${id}`, { method: 'DELETE' }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to delete maintenance window'); }
    finally { setBusy(null); }
  }

  async function syncDocker() {
    setBusy('docker-sync'); setError(null); setOpsMessage(null);
    try {
      const result = await jsonFetch<{ configured: boolean; errors: string[] }>('/api/docker/sync', { method: 'POST' });
      setOpsMessage(result.configured ? (result.errors.length ? `Docker sync finished with warnings: ${result.errors.join('; ')}` : 'Docker sync finished.') : 'Docker connector is not configured (set DOCKER_HOSTS).');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to sync Docker hosts'); }
    finally { setBusy(null); }
  }

  async function loadAudit() {
    setBusy('audit'); setError(null);
    try { setAuditEntries(await jsonFetch<AuditEntry[]>('/api/audit-log')); }
    catch (err) { setError(err instanceof Error ? err.message : 'Failed to load audit log'); }
    finally { setBusy(null); }
  }

  useEffect(() => { if (activeView === 'audit') void loadAudit(); }, [activeView]);


  async function saveCheck(event: FormEvent) {
    event.preventDefault(); setBusy('save-check'); setError(null);
    try {
      const path = editingCheckId ? `/api/checks/${editingCheckId}` : '/api/checks';
      const method = editingCheckId ? 'PUT' : 'POST';
      await jsonFetch(path, { method, body: JSON.stringify(checkPayload(checkForm)) });
      setCheckForm(emptyCheck); setEditingCheckId(null); await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to save check'); }
    finally { setBusy(null); }
  }

  function editCheck(check: Check) {
    setEditingCheckId(check.id);
    setCheckForm(checkToForm(check));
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
      await jsonFetch('/api/recovery-points', { method: 'POST', body: JSON.stringify(recoveryPointPayload(recoveryForm)) });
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
      await jsonFetch('/api/dependencies', { method: 'POST', body: JSON.stringify(dependencyPayload(dependencyForm)) });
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

  const inventoryFilters = { search, statusFilter, criticalityFilter, selectedHostId, selectedServiceId };
  const visibleServices = filterServices(services, inventoryFilters);
  const visibleHosts = filterHosts(hosts, services, inventoryFilters);
  const selectedHost = selectSelectedHost(hosts, selectedHostId);
  const selectedService = selectSelectedService(services, selectedServiceId);
  const selectedDependsOn = selectSelectedDependsOn(dependencies, selectedService);
  const selectedDependents = selectSelectedDependents(dependencies, selectedService);
  const selectedDownstreamImpact = selectedService ? serviceDownstreamImpact(blastRadius, selectedService.id) : undefined;
  const selectedRestoreOrder = selectedService ? selectRestoreOrder(selectedService.id, dependencies, services, recoveryPoints) : undefined;
  const selectedHostImpact = selectedHost ? buildHostImpact(selectedHost, hosts, services, dependencies) : undefined;

  const visibleIncidents = incidents.filter(incident => incidentFilter === 'all' || incident.status === incidentFilter);
  const hostByIp = new Map(hosts.filter(host => host.ip_address).map(host => [host.ip_address, host]));

  const staleRecoveryPoints = selectStaleRecoveryPoints(recoveryPoints);
  const unconfiguredServices = selectUnconfiguredServices(services, checks);
  const ticketGroups = buildReviewTicketGroups(services, checks);
  const proxyPlanItems = buildProxyPlanItems(services, proxyDomain, proxyOnlyNeedsWork);
  const caddyPlan = buildCaddyPlan(proxyPlanItems);
  const dnsPlan = buildDnsPlan(proxyPlanItems, caddyTargetIp);
  const filtersActive = filtersAreActive(inventoryFilters);

  const riskItems = buildRiskItems(services, blastRadius, recoveryPoints);
  const labQualityReport = buildLabQualityReport({ hosts, services, checks, dependencies, recoveryPoints, candidates });
  const opsOverview = buildOpsOverview({ hosts, services, incidents, checks, recoveryPoints, blastRadius, proxmox });
  const commandPlan = buildCommandPlan({ services, incidents, checks, recoveryPoints, backupArtifacts, proxmox });

  function openCommandPlanItem(item: CommandPlanItem) {
    if (item.target === 'service' && item.serviceId) showService(item.serviceId);
    else if (item.target === 'incidents') openIncidents('open');
    else if (item.target === 'infrastructure') setActiveView('infrastructure');
    else if (item.target === 'recovery') setActiveView('recovery');
    else if (item.target === 'proxy') setActiveView('proxy');
    else if (item.target === 'review') setActiveView('review');
    else if (item.target === 'monitoring') setActiveView('monitoring');
  }

  const nextActions = [
    incidents.filter(incident => incident.status === 'open').length > 0 ? { level: 'down', title: 'Review open incidents', detail: `${incidents.filter(incident => incident.status === 'open').length} ticket${incidents.filter(incident => incident.status === 'open').length === 1 ? '' : 's'} need a look before cleanup work.`, action: 'Open incidents', onClick: () => openIncidents('open') } : null,
    services.some(service => service.status === 'down') ? { level: 'down', title: 'Fix down services', detail: `${services.filter(service => service.status === 'down').length} service${services.filter(service => service.status === 'down').length === 1 ? '' : 's'} currently report down. Start here if anything feels broken.`, action: 'Show down', onClick: () => showServices('down') } : null,
    proxyPlanItems.length > 0 ? { level: services.some(service => service.url?.startsWith('http://')) ? 'degraded' : 'unknown', title: 'Tighten Proxy / DNS', detail: `${proxyPlanItems.length} route${proxyPlanItems.length === 1 ? '' : 's'} need review, DNS, or cleaner HTTPS.`, action: 'Open plan', onClick: () => setActiveView('proxy') } : null,
    staleRecoveryPoints.length > 0 ? { level: 'degraded', title: 'Verify recovery points', detail: `${staleRecoveryPoints.length} backup/snapshot artifact${staleRecoveryPoints.length === 1 ? '' : 's'} stale or failed.`, action: 'Open recovery', onClick: () => setActiveView('recovery') } : null,
    unconfiguredServices.length > 0 ? { level: 'unknown', title: 'Finish service records', detail: `${unconfiguredServices.length} service${unconfiguredServices.length === 1 ? '' : 's'} missing basics like checks, backup notes, rollback, or runbook.`, action: 'Open review queue', onClick: () => setActiveView('review') } : null
  ].filter((item): item is DashboardNextAction => Boolean(item)).slice(0, 4);

  return <main className={navCollapsed ? 'app navIsCollapsed' : 'app'}>
    <SideNav activeView={activeView} adminControls={adminControls} navCollapsed={navCollapsed} onToggleCollapsed={() => setNavCollapsed(value => !value)} onNavigate={(view) => view === 'inventory' ? showHost(null) : setActiveView(view)} />
    <AppHeader adminControls={adminControls} running={running} syncBusy={busy === 'sync-checks'} onToggleAdminControls={() => setAdminControls(value => !value)} onRunChecks={runChecks} onSyncChecks={syncChecks} />
    {error && <section className="error">{error}</section>}
    {opsMessage && <section className="panel notice"><p>{opsMessage}</p></section>}

    <DashboardMetrics summary={summary} onOpenInventory={() => showHost(null)} onOpenServices={() => showServices('all')} onOpenCritical={() => showServices('all', 'high-critical')} onOpenIncidents={() => openIncidents('open')} />

    {activeView === 'dashboard' && <OpsOverviewDashboard overview={opsOverview} onOpenInfrastructure={() => setActiveView('infrastructure')} onOpenRecovery={() => setActiveView('recovery')} onOpenIncidents={() => openIncidents('open')} onOpenProxy={() => setActiveView('proxy')} onRefresh={() => void load()} />}

    {activeView === 'dashboard' && <DashboardCommandCenter items={commandPlan} onOpenItem={openCommandPlanItem} />}

    {!adminControls && ['admin', 'import', 'discovery'].includes(activeView) && <AdminHiddenNotice onEnableAdminControls={() => setAdminControls(true)} />}

    {activeView === 'inventory' && <InventoryToolbar search={search} statusFilter={statusFilter} criticalityFilter={criticalityFilter} adminControls={adminControls} filtersActive={filtersActive} onSearchChange={setSearch} onStatusFilterChange={setStatusFilter} onCriticalityFilterChange={setCriticalityFilter} onAddDevice={() => openAdminForNew('device')} onAddService={() => openAdminForNew('service')} onClearFilters={() => { setSearch(''); setSelectedHostId(null); setSelectedServiceId(null); setStatusFilter('all'); setCriticalityFilter('all'); }} />}

    {activeView === 'inventory' && (selectedHost || selectedService) && <InventoryFocusPanel selectedHost={selectedHost} selectedService={selectedService} selectedDependsOn={selectedDependsOn} selectedDependents={selectedDependents} hostImpact={selectedHostImpact} downstreamImpact={selectedDownstreamImpact} restoreOrder={selectedRestoreOrder} history={selectedService ? histories[selectedService.id] : undefined} adminControls={adminControls} onLoadHistory={(serviceId) => void loadHistory(serviceId)} onEditService={openAdminForService} onShowService={showService} />}

    {activeView === 'dashboard' && <DashboardOperatorBrief adminControls={adminControls} openIncidents={incidents.filter(i => i.status === 'open').length} downServices={services.filter(service => service.status === 'down').length} staleRecoveryPoints={staleRecoveryPoints.length} unconfiguredServices={unconfiguredServices.length} proxyPlanItems={proxyPlanItems.length} onOpenIncidents={() => openIncidents('open')} onShowDownServices={() => showServices('down')} onOpenRecovery={() => setActiveView('recovery')} onOpenReview={() => setActiveView('review')} onOpenProxy={() => setActiveView('proxy')} />}

    {activeView === 'dashboard' && <DashboardNextActions actions={nextActions} />}

    {activeView === 'review' && <ReviewQueue groups={ticketGroups} unconfiguredCount={unconfiguredServices.length} adminControls={adminControls} onOpenService={showService} onEditService={editService} />}

    {activeView === 'dashboard' && <DashboardRiskRadar items={riskItems} onOpenRisk={(item) => { const service = services.find(candidate => candidate.id === item.serviceId); if (!item.serviceId) setActiveView('recovery'); else if (adminControls && service && (item.action.startsWith('Add') || item.action.startsWith('Review'))) editService(service); else showService(item.serviceId); }} />}

    {activeView === 'dashboard' && <LabDataQualityPanel report={labQualityReport} adminControls={adminControls} onOpenImport={() => setActiveView('import')} onOpenDiscovery={() => setActiveView('discovery')} onOpenReview={() => setActiveView('review')} onOpenRecovery={() => setActiveView('recovery')} />}

    {activeView === 'dashboard' && adminControls && <AdminQuickActions onAddDevice={() => openAdminForNew('device')} onAddService={() => openAdminForNew('service')} onBulkImport={() => setActiveView('import')} onRunDiscovery={() => setActiveView('discovery')} onMapDependencies={() => setActiveView('relationships')} onAddRecoveryPoint={() => setActiveView('recovery')} />}


    {activeView === 'infrastructure' && <InfrastructureDashboard proxmox={proxmox} busy={busy} onRefresh={() => void load()} onOpenRecovery={() => setActiveView('recovery')} onOpenInventory={() => setActiveView('inventory')} onSyncBackupArtifacts={() => void syncPbsArtifacts()} />}
    {activeView === 'metrics' && <MetricsView metrics={proxmoxMetrics} pfsense={pfsense} timeframe={metricsTimeframe} autoRefresh={metricsAutoRefresh} updatedAt={metricsUpdatedAt} loading={metricsLoading} onTimeframeChange={setMetricsTimeframe} onToggleAutoRefresh={() => setMetricsAutoRefresh(value => !value)} onRefresh={() => void loadMetrics(metricsTimeframe)} />}


    {activeView === 'proxy' && <ProxyDnsView proxyDomain={proxyDomain} caddyTargetIp={caddyTargetIp} proxyOnlyNeedsWork={proxyOnlyNeedsWork} busy={busy} copyStatus={copyStatus} caddyPlan={caddyPlan} dnsPlan={dnsPlan} dnsResults={dnsResults} proxyPlanItems={proxyPlanItems} plainHttpCount={services.filter(service => service.url?.startsWith('http://')).length} adminControls={adminControls} onProxyDomainChange={setProxyDomain} onCaddyTargetIpChange={(value) => { setCaddyTargetIp(value); setDnsResults([]); }} onProxyOnlyNeedsWorkChange={setProxyOnlyNeedsWork} onCopyCaddyfile={() => void copyText('Caddyfile', caddyPlan)} onCopyDnsPlan={() => void copyText('DNS plan', dnsPlan)} onVerifyDns={() => void verifyDnsPlan()} onShowService={showService} onEditService={editService} />}

    {activeView === 'monitoring' && <MonitoringView adminControls={adminControls} services={services} checks={checks} checkForm={checkForm} editingCheckId={editingCheckId} busy={busy} notificationPreview={notificationPreview} onCheckFormChange={setCheckForm} onSaveCheck={saveCheck} onCancelCheckEdit={cancelCheckEdit} onSyncChecks={syncChecks} onEditCheck={editCheck} onToggleCheck={(checkId) => void toggleCheck(checkId)} onDeleteCheck={(checkId) => void deleteCheck(checkId)} onRefreshNotifications={() => void loadNotificationPreview()} notificationTestBusy={busy === 'notifications-test'} notificationTestResult={notificationTestResult} onSendTestNotification={() => void sendTestNotification()} />}


    {activeView === 'discovery' && adminControls && <DiscoveryView candidates={candidates} hosts={hosts} scanForm={scanForm} candidateForm={candidateForm} busy={busy} scanElapsed={scanElapsed} scanResult={scanResult} onScanFormChange={setScanForm} onCandidateFormChange={setCandidateForm} onRunScan={runDiscoveryScan} onSaveCandidate={saveCandidate} onShowHost={showHost} onAddServiceForHost={addServiceForHost} onImportCandidate={(candidate) => void importCandidate(candidate)} onIgnoreCandidate={(candidateId) => void ignoreCandidate(candidateId)} />}


    {activeView === 'import' && adminControls && <BulkImportView importHint={importHint} importCsv={importCsv} importResult={importResult} importPreview={importPreview} busy={busy} onImportInventory={importInventory} onLoadImportFile={(event) => void loadImportFile(event)} onPreviewImport={() => void previewImport()} onImportCsvChange={(value) => { setImportCsv(value); setImportPreview(null); setImportResult(null); }} />}

    {activeView === 'admin' && adminControls && <AdminInventoryForms hosts={hosts} proxyBaseDomain={PROXY_BASE_DOMAIN} hostForm={hostForm} serviceForm={serviceForm} editingHostId={editingHostId} editingServiceId={editingServiceId} busy={busy} onHostFormChange={setHostForm} onServiceFormChange={setServiceForm} onSaveHost={saveHost} onSaveService={saveService} onCancelHostEdit={cancelHostEdit} onCancelServiceEdit={cancelServiceEdit} />}

    {activeView === 'inventory' && <InventoryHostList hosts={visibleHosts} allHosts={hosts} services={services} selectedHostId={selectedHostId} adminControls={adminControls} busy={busy} filtersActive={filtersActive} onShowHost={showHost} onShowService={showService} onAddServiceForHost={addServiceForHost} onEditHost={editHost} onDeleteHost={(hostId) => void deleteHost(hostId)} onClearFilters={() => { setSearch(''); setSelectedHostId(null); setSelectedServiceId(null); setStatusFilter('all'); setCriticalityFilter('all'); }} onAddDevice={() => openAdminForNew('device')} />}

    {activeView === 'inventory' && <InventoryServiceList services={visibleServices} allServices={services} selectedServiceId={selectedServiceId} histories={histories} adminControls={adminControls} busy={busy} filtersActive={filtersActive} onShowService={showService} onLoadHistory={(serviceId) => void loadHistory(serviceId)} onEditService={editService} onDeleteService={(serviceId) => void deleteService(serviceId)} onClearFilters={() => { setSearch(''); setSelectedHostId(null); setSelectedServiceId(null); setStatusFilter('all'); setCriticalityFilter('all'); }} onAddService={() => openAdminForNew('service')} />}

    {activeView === 'recovery' && <RecoveryView adminControls={adminControls} services={services} recoveryPoints={recoveryPoints} backupArtifacts={backupArtifacts} staleRecoveryCount={staleRecoveryPoints.length} recoveryForm={recoveryForm} busy={busy} onRecoveryFormChange={setRecoveryForm} onSaveRecoveryPoint={saveRecoveryPoint} onDraftRecoveryPoint={draftRecoveryPoint} onDraftArtifactRecovery={draftArtifactRecovery} onVerifyRecoveryPoint={(pointId) => void verifyRecoveryPoint(pointId)} onDeleteRecoveryPoint={(pointId) => void deleteRecoveryPoint(pointId)} />}

    {activeView === 'relationships' && <RelationshipsView adminControls={adminControls} services={services} dependencies={dependencies} blastRadius={blastRadius} selectedServiceId={selectedServiceId} dependencyForm={dependencyForm} busy={busy} starterPackResult={starterPackResult} onDependencyFormChange={setDependencyForm} onSaveDependency={saveDependency} onShowService={showService} onDeleteDependency={(dependencyId) => void deleteDependency(dependencyId)} onPreviewStarterPack={() => void previewDependencyStarterPack()} onApplyStarterPack={() => void applyDependencyStarterPack()} />}

    {activeView === 'incidents' && <IncidentsView incidents={incidents} visibleIncidents={visibleIncidents} incidentFilter={incidentFilter} adminControls={adminControls} blastRadius={blastRadius} services={services} maintenanceWindows={maintenanceWindows} busy={busy} onIncidentFilterChange={setIncidentFilter} onResolveIncident={(incidentId) => void resolveIncident(incidentId)} onAcknowledgeIncident={(incidentId) => void acknowledgeIncident(incidentId)} onCreateMaintenanceWindow={(window) => void createMaintenanceWindow(window)} onDeleteMaintenanceWindow={(windowId) => void deleteMaintenanceWindow(windowId)} />}

    {activeView === 'containers' && <ContainersView docker={docker} busy={busy} onSync={() => void syncDocker()} />}

    {activeView === 'audit' && adminControls && <AuditLogView entries={auditEntries} busy={busy} onRefresh={() => void loadAudit()} />}
    {activeView === 'audit' && !adminControls && <AdminHiddenNotice onEnableAdminControls={() => setAdminControls(true)} />}
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
