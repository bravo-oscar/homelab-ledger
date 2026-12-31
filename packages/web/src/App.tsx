import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_PROXY_BASE_DOMAIN } from '@homelab-ledger/shared';
import type { AuditEntry, BackupArtifact, BlastRadius, Check, CheckResult, Dependency, DiscoveryCandidate, DockerContainersResponse, Host, Incident, MaintenanceWindow, NotificationPreview, ProxmoxDashboard, RecoveryPoint, Service, Summary, SystemInfo } from './types.js';
import { AdminHiddenNotice } from './components/AdminHiddenNotice.js';
import { AdminInventoryForms } from './components/AdminInventoryForms.js';
import { AdminQuickActions } from './components/AdminQuickActions.js';
import { AppHeader } from './components/AppHeader.js';
import { AuditLogView } from './components/AuditLogView.js';
import { BulkImportView } from './components/BulkImportView.js';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette.js';
import { ContainersView } from './components/ContainersView.js';
import { DashboardCommandCenter } from './components/DashboardCommandCenter.js';
import { DashboardMetrics } from './components/DashboardMetrics.js';
import { DashboardRiskRadar } from './components/DashboardRiskRadar.js';
import { DialogHost } from './components/DialogHost.js';
import { DiscoveryView } from './components/DiscoveryView.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { FeedStatus } from './components/FeedStatus.js';
import { TopProgressBar } from './components/TopProgressBar.js';
import { IncidentsView } from './components/IncidentsView.js';
import { InfrastructureDashboard } from './components/InfrastructureDashboard.js';
import { InventoryFocusPanel } from './components/InventoryFocusPanel.js';
import { InventoryHostList } from './components/InventoryHostList.js';
import { InventoryServiceList } from './components/InventoryServiceList.js';
import { InventoryToolbar } from './components/InventoryToolbar.js';
import { LabDataQualityPanel } from './components/LabDataQualityPanel.js';
import { MetricsView } from './components/MetricsView.js';
import { MonitoringView } from './components/MonitoringView.js';
import { OpsOverviewDashboard } from './components/OpsOverviewDashboard.js';
import { ProxyDnsView } from './components/ProxyDnsView.js';
import { RecoveryView } from './components/RecoveryView.js';
import { RelationshipsView } from './components/RelationshipsView.js';
import { ReviewQueue } from './components/ReviewQueue.js';
import { SideNav } from './components/SideNav.js';
import { ToastHost } from './components/ToastHost.js';
import { jsonFetch } from './lib/api.js';
import { CORE_KEYS, invalidate, useResource, useStoreOverview } from './lib/apiStore.js';
import { confirmDialog } from './lib/dialogs.js';
import { usePref } from './lib/prefs.js';
import { defaultRoute, navigate, useRoute, type AppRoute } from './lib/router.js';
import { toastError } from './lib/toast.js';
import { useMetricsPolling } from './lib/useMetricsPolling.js';
import { buildReviewTicketGroups, buildRiskItems, staleRecoveryPoints as selectStaleRecoveryPoints, unconfiguredServices as selectUnconfiguredServices } from './lib/dashboardSelectors.js';
import { filterHosts, filterServices, filtersAreActive, selectedDependents as selectSelectedDependents, selectedDependsOn as selectSelectedDependsOn, selectedHost as selectSelectedHost, selectedService as selectSelectedService } from './lib/inventorySelectors.js';
import { hostDeleteImpact, serviceDeleteImpact } from './lib/deleteImpact.js';
import { restoreOrder as selectRestoreOrder, serviceDownstreamImpact } from './lib/dependencyImpact.js';
import { buildHostImpact } from './lib/hostImpact.js';
import { buildLabQualityReport } from './lib/labQuality.js';
import { buildOpsOverview } from './lib/opsOverview.js';
import { buildCommandPlan, type CommandPlanItem } from './lib/commandPlan.js';
import * as actions from './state/actions.js';

const PROXY_BASE_DOMAIN = import.meta.env.VITE_PROXY_BASE_DOMAIN ?? DEFAULT_PROXY_BASE_DOMAIN;

export function App() {
  const route = useRoute();
  const [navCollapsed, setNavCollapsed] = usePref('navCollapsed', false);
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const [adminControls, setAdminControls] = usePref('adminControls', false);
  const [metricsTimeframe, setMetricsTimeframe] = usePref('metricsTimeframe', 'hour');
  const [metricsAutoRefresh, setMetricsAutoRefresh] = usePref('metricsAutoRefresh', true);
  const [themePref, setThemePref] = usePref<'dark' | 'light' | 'system'>('theme', 'dark');
  const [busy, setBusy] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [histories, setHistories] = useState<Record<number, CheckResult[]>>({});

  const summary = useResource<Summary>('summary').data ?? null;
  const hostsResource = useResource<Host[]>('hosts');
  const hosts = hostsResource.data ?? [];
  const servicesResource = useResource<Service[]>('services');
  const services = servicesResource.data ?? [];
  const hostsLoading = hostsResource.loading && hostsResource.fetchedAt === null;
  const servicesLoading = servicesResource.loading && servicesResource.fetchedAt === null;
  const incidents = useResource<Incident[]>('incidents').data ?? [];
  const checks = useResource<Check[]>('checks').data ?? [];
  const candidates = useResource<DiscoveryCandidate[]>('candidates').data ?? [];
  const dependencies = useResource<Dependency[]>('dependencies').data ?? [];
  const recoveryPoints = useResource<RecoveryPoint[]>('recoveryPoints').data ?? [];
  const backupArtifacts = useResource<BackupArtifact[]>('backupArtifacts').data ?? [];
  const blastRadius = useResource<BlastRadius[]>('blastRadius').data ?? [];
  const proxmox = useResource<ProxmoxDashboard>('proxmox').data ?? null;
  const notificationPreview = useResource<NotificationPreview>('notificationPreview').data ?? null;
  const maintenanceWindows = useResource<MaintenanceWindow[]>('maintenanceWindows').data ?? [];
  const docker = useResource<DockerContainersResponse>('docker').data ?? null;
  const auditState = useResource<AuditEntry[]>('audit', { enabled: route.view === 'audit' });
  const systemInfo = useResource<SystemInfo>('systemInfo').data ?? null;
  const overview = useStoreOverview();

  const metrics = useMetricsPolling({ active: route.view === 'metrics', timeframe: metricsTimeframe, autoRefresh: metricsAutoRefresh });

  // Keep the always-visible chrome fresh without hammering connectors: core
  // keys only, once a minute, only while the tab is visible.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') invalidate(...CORE_KEYS);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.view]);

  // Resolve the persisted theme preference onto <html data-theme>; 'system'
  // tracks the OS setting live.
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      document.documentElement.dataset.theme = themePref === 'system' ? (media.matches ? 'light' : 'dark') : themePref;
    };
    apply();
    if (themePref !== 'system') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [themePref]);

  function cycleTheme() {
    setThemePref(themePref === 'dark' ? 'light' : themePref === 'light' ? 'system' : 'dark');
  }

  function searchByTag(tag: string) {
    go({ view: 'inventory', search: tag });
  }

  function go(partial: Partial<AppRoute> & { view: AppRoute['view'] }, options?: { replace?: boolean }) {
    navigate({ ...defaultRoute, ...partial }, options);
  }

  function showHost(hostId: number | null) {
    go({ view: 'inventory', hostId });
  }

  function showService(serviceId: number) {
    const service = services.find(item => item.id === serviceId);
    go({ view: 'inventory', serviceId, hostId: service?.host_id ?? null });
  }

  function showServices(statusFilter = 'all', criticalityFilter = 'all') {
    go({ view: 'inventory', statusFilter, criticalityFilter });
  }

  function openIncidents(incidentFilter = 'open') {
    go({ view: 'incidents', incidentFilter });
  }

  function editHost(host: Host) {
    go({ view: 'admin', editHostId: host.id });
  }

  function editService(service: Service) {
    go({ view: 'admin', editServiceId: service.id });
  }

  function openAdminForNew(kind: 'device' | 'service') {
    go({ view: 'admin', newKind: kind, seedHostId: kind === 'service' ? route.hostId : null });
  }

  function addServiceForHost(host: Host, seedPort?: number) {
    go({ view: 'admin', newKind: 'service', seedHostId: host.id, seedPort: seedPort ?? null });
  }

  function clearInventoryFilters() {
    go({ view: 'inventory' });
  }

  async function loadHistory(serviceId: number) {
    setBusy(`history-${serviceId}`);
    try {
      const history = await jsonFetch<CheckResult[]>(`/api/services/${serviceId}/check-results`);
      setHistories(current => ({ ...current, [serviceId]: history }));
    } catch (error) {
      toastError(error, 'Failed to load check history');
    } finally {
      setBusy(null);
    }
  }

  async function handleRunChecks() {
    setRunning(true);
    await actions.runChecks();
    setRunning(false);
  }

  async function handleSyncChecks() {
    setBusy('sync-checks');
    await actions.syncChecks();
    setBusy(null);
  }

  async function handleDeleteHost(id: number) {
    const impact = hostDeleteImpact(id, hosts, services);
    if (!(await confirmDialog({ title: 'Delete device?', message: impact.confirmMessage, confirmLabel: 'Delete', danger: true }))) return;
    setBusy(`host-${id}`);
    const removed = await actions.deleteHost(id);
    setBusy(null);
    if (removed && route.hostId === id) showHost(null);
  }

  async function handleDeleteService(id: number) {
    const impact = serviceDeleteImpact(id, dependencies, blastRadius);
    if (!(await confirmDialog({ title: 'Delete service?', message: impact.confirmMessage, confirmLabel: 'Delete', danger: true }))) return;
    setBusy(`service-${id}`);
    const removed = await actions.deleteService(id);
    setBusy(null);
    if (removed && route.serviceId === id) showHost(route.hostId);
  }

  async function handleResolveIncident(id: number) {
    const confirmed = await confirmDialog({
      title: 'Resolve incident?',
      message: 'Marks the ticket resolved now. If the underlying check is still failing, a new incident opens on the next run.',
      confirmLabel: 'Resolve'
    });
    if (!confirmed) return;
    setBusy(`incident-resolve-${id}`);
    await actions.resolveIncident(id);
    setBusy(null);
  }

  async function handleAcknowledgeIncident(id: number) {
    setBusy(`incident-ack-${id}`);
    await actions.acknowledgeIncident(id);
    setBusy(null);
  }

  async function handleCreateMaintenanceWindow(input: { service_id: number | null; label: string; duration_minutes: number }) {
    setBusy('maintenance-create');
    await actions.createMaintenanceWindow(input);
    setBusy(null);
  }

  async function handleDeleteMaintenanceWindow(id: number) {
    const confirmed = await confirmDialog({
      title: 'End maintenance window?',
      message: 'Notifications resume immediately for anything still failing.',
      confirmLabel: 'End window',
      danger: true
    });
    if (!confirmed) return;
    setBusy(`maintenance-${id}`);
    await actions.deleteMaintenanceWindow(id);
    setBusy(null);
  }

  async function handleSyncDocker() {
    setBusy('docker-sync');
    await actions.syncDocker();
    setBusy(null);
  }

  async function handleSyncPbsArtifacts() {
    setBusy('sync-pbs-artifacts');
    await actions.syncPbsArtifacts();
    setBusy(null);
  }

  const inventoryFilters = { search: route.search, statusFilter: route.statusFilter, criticalityFilter: route.criticalityFilter, selectedHostId: route.hostId, selectedServiceId: route.serviceId };
  const visibleServices = filterServices(services, inventoryFilters);
  const visibleHosts = filterHosts(hosts, services, inventoryFilters);
  const selectedHost = selectSelectedHost(hosts, route.hostId);
  const selectedService = selectSelectedService(services, route.serviceId);
  const selectedDependsOn = selectSelectedDependsOn(dependencies, selectedService);
  const selectedDependents = selectSelectedDependents(dependencies, selectedService);
  const selectedDownstreamImpact = selectedService ? serviceDownstreamImpact(blastRadius, selectedService.id) : undefined;
  const selectedRestoreOrder = selectedService ? selectRestoreOrder(selectedService.id, dependencies, services, recoveryPoints) : undefined;
  const selectedHostImpact = selectedHost ? buildHostImpact(selectedHost, hosts, services, dependencies) : undefined;

  const staleRecoveryPoints = selectStaleRecoveryPoints(recoveryPoints);
  const unconfiguredServices = selectUnconfiguredServices(services, checks);
  const ticketGroups = buildReviewTicketGroups(services, checks);
  const filtersActive = filtersAreActive(inventoryFilters);

  const riskItems = buildRiskItems(services, blastRadius, recoveryPoints, candidates);
  const labQualityReport = buildLabQualityReport({ hosts, services, checks, dependencies, recoveryPoints, candidates });
  const opsOverview = buildOpsOverview({ hosts, services, incidents, checks, recoveryPoints, blastRadius, proxmox });
  const commandPlan = buildCommandPlan({ services, incidents, checks, recoveryPoints, backupArtifacts, proxmox });

  function openCommandPlanItem(item: CommandPlanItem) {
    if (item.target === 'service' && item.serviceId) showService(item.serviceId);
    else if (item.target === 'incidents') openIncidents('open');
    else if (item.target === 'infrastructure') go({ view: 'infrastructure' });
    else if (item.target === 'recovery') go({ view: 'recovery' });
    else if (item.target === 'proxy') go({ view: 'proxy' });
    else if (item.target === 'review') go({ view: 'review' });
    else if (item.target === 'monitoring') go({ view: 'monitoring' });
  }

  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const views: PaletteCommand[] = [
      { id: 'go-dashboard', group: 'Go to', icon: 'dashboard', label: 'Dashboard', perform: () => go({ view: 'dashboard' }) },
      { id: 'go-inventory', group: 'Go to', icon: 'inventory', label: 'Devices & Services', keywords: 'hosts inventory', perform: () => showHost(null) },
      { id: 'go-infrastructure', group: 'Go to', icon: 'infrastructure', label: 'Infrastructure', keywords: 'proxmox pbs', perform: () => go({ view: 'infrastructure' }) },
      { id: 'go-containers', group: 'Go to', icon: 'containers', label: 'Containers', keywords: 'docker', perform: () => go({ view: 'containers' }) },
      { id: 'go-metrics', group: 'Go to', icon: 'metrics', label: 'Metrics', perform: () => go({ view: 'metrics' }) },
      { id: 'go-monitoring', group: 'Go to', icon: 'monitoring', label: 'Monitoring', keywords: 'checks', perform: () => go({ view: 'monitoring' }) },
      { id: 'go-incidents', group: 'Go to', icon: 'incidents', label: 'Incidents', perform: () => openIncidents('open') },
      { id: 'go-review', group: 'Go to', icon: 'review', label: 'Review Queue', perform: () => go({ view: 'review' }) },
      { id: 'go-proxy', group: 'Go to', icon: 'proxy', label: 'Proxy / DNS', keywords: 'caddy routes tls', perform: () => go({ view: 'proxy' }) },
      { id: 'go-relationships', group: 'Go to', icon: 'relationships', label: 'Relationships', keywords: 'dependencies graph', perform: () => go({ view: 'relationships' }) },
      { id: 'go-recovery', group: 'Go to', icon: 'recovery', label: 'Recovery', keywords: 'backups restore', perform: () => go({ view: 'recovery' }) },
      ...(adminControls ? [
        { id: 'go-admin', group: 'Go to', icon: 'add' as const, label: 'Add / Edit inventory', perform: () => go({ view: 'admin' }) },
        { id: 'go-import', group: 'Go to', icon: 'import' as const, label: 'Bulk Import', keywords: 'csv', perform: () => go({ view: 'import' }) },
        { id: 'go-discovery', group: 'Go to', icon: 'discovery' as const, label: 'Discovery', keywords: 'scan network', perform: () => go({ view: 'discovery' }) },
        { id: 'go-audit', group: 'Go to', icon: 'audit' as const, label: 'Audit Log', perform: () => go({ view: 'audit' }) }
      ] : [])
    ];
    const deviceCommands: PaletteCommand[] = hosts.map(host => ({ id: `host-${host.id}`, group: 'Device', icon: 'inventory', label: host.name, hint: host.ip_address || host.hostname || host.kind, keywords: `${host.hostname ?? ''} ${host.ip_address ?? ''} ${host.kind}`, perform: () => showHost(host.id) }));
    const serviceCommands: PaletteCommand[] = services.map(service => ({ id: `service-${service.id}`, group: 'Service', icon: 'metrics', label: service.name, hint: service.host_name ? `on ${service.host_name}` : service.status, keywords: `${service.url ?? ''} ${service.criticality} ${service.status}`, perform: () => showService(service.id) }));
    const actions: PaletteCommand[] = [
      { id: 'act-run-checks', group: 'Action', icon: 'refresh', label: 'Run checks now', keywords: 'probe health', perform: () => void handleRunChecks() },
      { id: 'act-theme', group: 'Action', icon: 'auto', label: 'Cycle color theme', keywords: 'dark light system', perform: () => cycleTheme() },
      { id: 'act-admin', group: 'Action', icon: 'add', label: adminControls ? 'Switch to operator mode' : 'Enable admin controls', keywords: 'edit', perform: () => setAdminControls(!adminControls) }
    ];
    return [...views, ...actions, ...deviceCommands, ...serviceCommands];
  }, [hosts, services, adminControls]); // eslint-disable-line react-hooks/exhaustive-deps

  return <main className={navCollapsed ? 'app navIsCollapsed' : 'app'}>
    <SideNav activeView={route.view} adminControls={adminControls} navCollapsed={navCollapsed} mobileOpen={navDrawerOpen} onToggleCollapsed={() => setNavCollapsed(!navCollapsed)} onToggleMobile={() => setNavDrawerOpen(open => !open)} onCloseMobile={() => setNavDrawerOpen(false)} onNavigate={(view) => view === 'inventory' ? showHost(null) : go({ view })} />
    <AppHeader adminControls={adminControls} running={running} syncBusy={busy === 'sync-checks'} dataUpdatedAt={overview.lastUpdatedAt} version={systemInfo?.version ?? null} compact={route.view !== 'dashboard'} themeLabel={themePref} onCycleTheme={cycleTheme} onToggleAdminControls={() => setAdminControls(!adminControls)} onRunChecks={() => void handleRunChecks()} onSyncChecks={() => void handleSyncChecks()} />
    <FeedStatus />
    <TopProgressBar />

    {/* Per-view boundary keyed on the route: a crash in one view shows a panel
        instead of blanking the shell, and navigating away remounts + recovers. */}
    <ErrorBoundary key={route.view} inline>
    {route.view === 'dashboard' && <DashboardMetrics summary={summary} onOpenInventory={() => showHost(null)} onOpenServices={() => showServices('all')} onOpenCritical={() => showServices('all', 'high-critical')} onOpenIncidents={() => openIncidents('open')} />}

    {/* The Action Plan is the single prioritized "what do I do next" feed; it
        supersedes the former Operator Brief, Next Actions, and Risk Radar panels. */}
    {route.view === 'dashboard' && <DashboardCommandCenter items={commandPlan} onOpenItem={openCommandPlanItem} />}

    {route.view === 'dashboard' && <OpsOverviewDashboard overview={opsOverview} showUrgent={false} onOpenInfrastructure={() => go({ view: 'infrastructure' })} onOpenRecovery={() => go({ view: 'recovery' })} onOpenIncidents={() => openIncidents('open')} onOpenProxy={() => go({ view: 'proxy' })} onRefresh={() => invalidate(...CORE_KEYS, 'proxmox', 'recoveryPoints', 'blastRadius', 'backupArtifacts', 'dependencies', 'candidates', 'notificationPreview')} />}

    {!adminControls && ['admin', 'import', 'discovery'].includes(route.view) && <AdminHiddenNotice onEnableAdminControls={() => setAdminControls(true)} />}

    {route.view === 'inventory' && <InventoryToolbar search={route.search} statusFilter={route.statusFilter} criticalityFilter={route.criticalityFilter} adminControls={adminControls} filtersActive={filtersActive} onSearchChange={(value) => navigate({ ...route, search: value }, { replace: true })} onStatusFilterChange={(value) => navigate({ ...route, statusFilter: value }, { replace: true })} onCriticalityFilterChange={(value) => navigate({ ...route, criticalityFilter: value }, { replace: true })} onAddDevice={() => openAdminForNew('device')} onAddService={() => openAdminForNew('service')} onClearFilters={clearInventoryFilters} />}

    {route.view === 'inventory' && (selectedHost || selectedService) && <InventoryFocusPanel selectedHost={selectedHost} selectedService={selectedService} selectedDependsOn={selectedDependsOn} selectedDependents={selectedDependents} hostImpact={selectedHostImpact} downstreamImpact={selectedDownstreamImpact} restoreOrder={selectedRestoreOrder} history={selectedService ? histories[selectedService.id] : undefined} adminControls={adminControls} onLoadHistory={(serviceId) => void loadHistory(serviceId)} onEditService={(service) => service ? editService(service) : go({ view: 'admin' })} onShowService={showService} />}

    {route.view === 'review' && <ReviewQueue groups={ticketGroups} unconfiguredCount={unconfiguredServices.length} adminControls={adminControls} onOpenService={showService} onEditService={editService} />}

    {route.view === 'dashboard' && <DashboardRiskRadar items={riskItems} onOpenRisk={(item) => { const service = services.find(candidate => candidate.id === item.serviceId); if (item.target === 'discovery') go({ view: 'discovery' }); else if (item.target === 'recovery' || !item.serviceId) go({ view: 'recovery' }); else if (adminControls && service && (item.action.startsWith('Add') || item.action.startsWith('Review'))) editService(service); else showService(item.serviceId); }} />}

    {route.view === 'dashboard' && <LabDataQualityPanel report={labQualityReport} adminControls={adminControls} onOpenImport={() => go({ view: 'import' })} onOpenDiscovery={() => go({ view: 'discovery' })} onOpenReview={() => go({ view: 'review' })} onOpenRecovery={() => go({ view: 'recovery' })} />}

    {route.view === 'dashboard' && adminControls && <AdminQuickActions onAddDevice={() => openAdminForNew('device')} onAddService={() => openAdminForNew('service')} onBulkImport={() => go({ view: 'import' })} onRunDiscovery={() => go({ view: 'discovery' })} onMapDependencies={() => go({ view: 'relationships' })} onAddRecoveryPoint={() => go({ view: 'recovery' })} />}

    {route.view === 'infrastructure' && <InfrastructureDashboard proxmox={proxmox} busy={busy} onRefresh={() => invalidate('proxmox', 'backupArtifacts')} onOpenRecovery={() => go({ view: 'recovery' })} onOpenInventory={() => showHost(null)} onSyncBackupArtifacts={() => void handleSyncPbsArtifacts()} />}
    {route.view === 'metrics' && <MetricsView metrics={metrics.metrics} pfsense={metrics.pfsense} timeframe={metricsTimeframe} autoRefresh={metricsAutoRefresh} updatedAt={metrics.updatedAt} loading={metrics.loading} onTimeframeChange={setMetricsTimeframe} onToggleAutoRefresh={() => setMetricsAutoRefresh(!metricsAutoRefresh)} onRefresh={metrics.refresh} />}

    {route.view === 'proxy' && <ProxyDnsView services={services} adminControls={adminControls} defaultProxyDomain={PROXY_BASE_DOMAIN} onShowService={showService} onEditService={editService} />}

    {route.view === 'monitoring' && <MonitoringView adminControls={adminControls} services={services} checks={checks} notificationPreview={notificationPreview} editCheckId={route.editCheckId} onRequestEditCheck={(checkId) => go({ view: 'monitoring', editCheckId: checkId })} />}

    {route.view === 'discovery' && adminControls && <DiscoveryView candidates={candidates} hosts={hosts} onShowHost={showHost} onAddServiceForHost={(host) => addServiceForHost(host)} onImportedHost={(hostId) => go({ view: 'admin', editHostId: hostId })} />}

    {route.view === 'import' && adminControls && <BulkImportView />}

    {route.view === 'admin' && adminControls && <AdminInventoryForms hosts={hosts} services={services} proxyBaseDomain={PROXY_BASE_DOMAIN} editHostId={route.editHostId} editServiceId={route.editServiceId} newKind={route.newKind} seedHostId={route.seedHostId} seedPort={route.seedPort} onSavedHost={showHost} onSavedService={showService} onCancelEdit={() => go({ view: 'admin' })} />}

    {route.view === 'inventory' && <InventoryHostList hosts={visibleHosts} allHosts={hosts} services={services} selectedHostId={route.hostId} adminControls={adminControls} busy={busy} loading={hostsLoading} filtersActive={filtersActive} onShowHost={showHost} onShowService={showService} onAddServiceForHost={addServiceForHost} onEditHost={editHost} onDeleteHost={(hostId) => void handleDeleteHost(hostId)} onClearFilters={clearInventoryFilters} onAddDevice={() => openAdminForNew('device')} onSearchTag={searchByTag} />}

    {route.view === 'inventory' && <InventoryServiceList services={visibleServices} allServices={services} selectedServiceId={route.serviceId} histories={histories} adminControls={adminControls} busy={busy} loading={servicesLoading} filtersActive={filtersActive} onShowService={showService} onLoadHistory={(serviceId) => void loadHistory(serviceId)} onEditService={editService} onDeleteService={(serviceId) => void handleDeleteService(serviceId)} onClearFilters={clearInventoryFilters} onAddService={() => openAdminForNew('service')} onSearchTag={searchByTag} />}

    {route.view === 'recovery' && <RecoveryView adminControls={adminControls} services={services} recoveryPoints={recoveryPoints} backupArtifacts={backupArtifacts} staleRecoveryCount={staleRecoveryPoints.length} />}

    {route.view === 'relationships' && <RelationshipsView adminControls={adminControls} services={services} dependencies={dependencies} blastRadius={blastRadius} selectedServiceId={route.serviceId} onShowService={showService} />}

    {route.view === 'incidents' && <IncidentsView incidents={incidents} incidentFilter={route.incidentFilter} adminControls={adminControls} blastRadius={blastRadius} services={services} maintenanceWindows={maintenanceWindows} busy={busy} onIncidentFilterChange={(filter) => go({ view: 'incidents', incidentFilter: filter })} onResolveIncident={(incidentId) => void handleResolveIncident(incidentId)} onAcknowledgeIncident={(incidentId) => void handleAcknowledgeIncident(incidentId)} onCreateMaintenanceWindow={(window) => void handleCreateMaintenanceWindow(window)} onDeleteMaintenanceWindow={(windowId) => void handleDeleteMaintenanceWindow(windowId)} />}

    {route.view === 'containers' && <ContainersView docker={docker} busy={busy} onSync={() => void handleSyncDocker()} onShowHost={showHost} />}

    {route.view === 'audit' && adminControls && <AuditLogView entries={auditState.data ?? []} busy={auditState.loading ? 'audit' : null} onRefresh={() => invalidate('audit')} />}
    {route.view === 'audit' && !adminControls && <AdminHiddenNotice onEnableAdminControls={() => setAdminControls(true)} />}
    </ErrorBoundary>

    <ToastHost />
    <DialogHost />
    <CommandPalette commands={paletteCommands} />
  </main>;
}
