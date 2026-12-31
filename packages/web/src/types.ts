import type { Host as HostRecord, ServiceInput, CheckInput, RecoveryPointInput } from '@homelab-ledger/shared';

export type ActiveView = 'dashboard' | 'inventory' | 'infrastructure' | 'containers' | 'metrics' | 'monitoring' | 'discovery' | 'relationships' | 'recovery' | 'review' | 'proxy' | 'import' | 'incidents' | 'admin' | 'audit';
export type Summary = { hosts: { count: number }; services: { count: number }; openIncidents: { count: number }; critical: { count: number }; statuses: Array<{ status: string; count: number }> };
// Entity response shapes are derived from the shared Zod schemas (the single
// source of truth also used for API input validation) plus the server-computed
// and joined fields the API adds. A schema change now surfaces here as a type
// error instead of silently drifting.
// tags/backup_tier always arrive from the API (server defaults) but are kept
// optional here to match how the web has always treated them; every other
// field — notably the enums — is authoritative from the shared schema.
export type HostInterface = { id: number; host_id: number; ip_address: string; hostname?: string | null; mac_address?: string | null; vlan: string; role: string; notes: string };
export type Host = Omit<HostRecord, 'id' | 'tags' | 'backup_tier'> & { id: number; tags?: string; backup_tier?: HostRecord['backup_tier']; parent_host_name?: string; interfaces?: HostInterface[] };
export type Service = Omit<ServiceInput, 'tags'> & { id: number; status: string; tags?: string; host_name?: string; host_ip?: string; last_check_message?: string; last_checked_at?: string };
export type Incident = { id: number; service_id?: number; service_name?: string; title: string; severity: string; status: string; opened_at: string; resolved_at?: string; notes: string; root_incident_id?: number | null; root_service_name?: string | null; acknowledged_at?: string | null };
export type NotificationTestResult = { delivered: boolean; reason: string };
export type MaintenanceWindow = { id: number; service_id?: number | null; service_name?: string | null; label: string; starts_at: string; ends_at: string; active: number };
export type DockerContainerRow = { id: number; host_label: string; host_id?: number | null; host_name?: string | null; container_id: string; name: string; image: string; state: string; status: string; restart_count: number; update_available: number; remote_digest?: string | null; update_checked_at?: string | null; updated_at: string };
export type DockerContainersResponse = { configured: boolean; hosts: string[]; containers: DockerContainerRow[] };
export type AuditEntry = { id: number; occurred_at: string; actor: string; source: string; action: string; entity_type: string; entity_id?: string | null; request_id?: string | null; notes?: string | null };
export type CheckResult = { id: number; status: string; message: string; latency_ms?: number; checked_at: string; target: string };
export type Check = Omit<CheckInput, 'enabled'> & { id: number; service_name: string; service_status: string; enabled: number; last_status?: string; last_message?: string; last_checked_at?: string; last_ping_at?: string | null; uptime_percent?: number | null; latency_series?: string | null };
export type DiscoveryCandidate = { id: number; ip_address: string; hostname?: string; open_ports: string; guessed_kind: string; status: string; notes: string; first_seen_at: string; last_seen_at: string };
export type Dependency = { id: number; service_id: number; depends_on_service_id: number; service_name: string; depends_on_service_name: string; notes: string };
export type DependencyStarterPackResult = { apply: boolean; created: number; message: string; candidates: Array<{ service_id: number; depends_on_service_id: number; service_name?: string; depends_on_service_name?: string; notes: string }> };
export type RecoveryPoint = RecoveryPointInput & { id: number; service_name?: string; age_days?: number; review_due_at?: string; freshness_status?: string; created_at: string };
export type BackupArtifact = { id: number; source_id: number; source_name?: string; service_id?: number | null; service_name?: string | null; external_id: string; workload_ref: string; kind: string; status: string; backup_started_at?: string | null; backup_finished_at?: string | null; size_bytes?: number | null; verified_at?: string | null; notes: string; age_days?: number; created_at: string; updated_at: string };
export type BlastRadius = { service_id: number; service_name: string; service_status: string; affected_count: number; affected_services?: string };
export type DiscoveryScanResult = { scanned: string; found: number; candidates: DiscoveryCandidate[] };
export type ScanStatus = { running: boolean; cidr: string | null; startedAt: string | null; finishedAt: string | null; scannedHosts: number; totalHosts: number; found: number | null; error: string | null; cancelRequested: boolean };
export type ImportPreviewItem = { rowNumber: number; type: 'device' | 'service'; name: string; action: 'create' | 'update' | 'skip'; warnings: string[] };
export type ImportPreview = { rows: number; devices: number; services: number; creates: number; updates: number; skips: number; warnings: string[]; items: ImportPreviewItem[] };
export type DnsVerifyResult = { hostname: string; expectedIp: string; addresses: string[]; status: 'ok' | 'drift' | 'missing' | 'observed'; error?: string };
export type ProxmoxWorkload = { id?: string; type?: string; node?: string; vmid?: number; name?: string; status?: string; cpu?: number; maxcpu?: number; mem?: number; maxmem?: number; disk?: number; maxdisk?: number; uptime?: number; tier?: string };
export type ProxmoxStorage = { storage?: string; node?: string; type?: string; active?: number; enabled?: number; used?: number; total?: number; usage?: number | null };
export type ProxmoxSnapshot = { backupType?: string; backupId?: string; vmid?: number | null; backupTime?: number | null; backupAt?: string | null; size?: number | null; owner?: string | null; verification?: unknown };
export type ProxmoxBackupCoverage = { vmid: number; name?: string; type?: string; tier?: string; covered: boolean; jobIds: string[] };
export type ProxmoxBackupFreshness = { vmid: number; name?: string; type?: string; tier?: string; status?: string; latestSnapshot?: ProxmoxSnapshot | null; ageDays?: number | null; staleThresholdDays?: number | null; backupStatus?: 'fresh' | 'stale' | 'missing' | string };
export type ProxmoxNode = { node: string; summary?: Record<string, unknown>; status?: Record<string, unknown> | null; storage: ProxmoxStorage[]; failedBackupTasks: Array<Record<string, unknown>>; errors: string[] };
export type ProxmoxDashboard = { configured: boolean; datastore?: string; version?: Record<string, unknown> | null; pbsStatus?: Record<string, unknown> | null; pbsDatastoreStatus?: Record<string, unknown> | null; pbsSnapshots?: ProxmoxSnapshot[]; latestBackups?: Record<string, ProxmoxSnapshot>; backupFreshness?: ProxmoxBackupFreshness[]; backupCoverage?: ProxmoxBackupCoverage[]; nodes?: ProxmoxNode[]; workloads?: ProxmoxWorkload[]; backupJobs?: Array<Record<string, unknown>>; risk?: { stoppedCritical?: ProxmoxWorkload[]; failedBackupTasks?: Array<Record<string, unknown>>; storagePressure?: ProxmoxStorage[]; missingBackups?: ProxmoxBackupFreshness[]; staleBackups?: ProxmoxBackupFreshness[]; uncoveredBackups?: ProxmoxBackupCoverage[] }; errors?: string[] };

export type MetricSeries = Array<number | null>;
export type ProxmoxNodeSeries = { time: MetricSeries; cpu: MetricSeries; mem: MetricSeries; netin: MetricSeries; netout: MetricSeries; loadavg: MetricSeries; latest: { cpu: number | null; mem: number | null; netin: number | null; netout: number | null; loadavg: number | null } };
export type ProxmoxNodeMetrics = { node: string; status: string; series: ProxmoxNodeSeries; error?: string | null };
export type ProxmoxMetrics = { configured: boolean; timeframe: string; nodes: ProxmoxNodeMetrics[]; errors?: string[] };
export type PfsenseSystem = { cpuUsage: number | null; memUsage: number | null; swapUsage: number | null; diskUsage: number | null; tempC: number | null; uptimeSeconds: number | null; uptimeText: string | null; loadAvg: number[] | null };
export type PfsenseGateway = { name: string; status: string; monitor: string | null; delayMs: number | null; stddevMs: number | null; lossPercent: number | null };
export type PfsenseInterfaceHistory = { totalErrors: number | null; inBytes: number | null; outBytes: number | null; capturedAt: string };
export type PfsenseInterface = { name: string; status: string; hardware: string | null; macAddress: string | null; mtu: number | null; media: string | null; ipv4: string | null; ipv6: string | null; gateway: string | null; gatewayv6: string | null; inBytes: number | null; outBytes: number | null; inPackets: number | null; outPackets: number | null; inErrors: number | null; outErrors: number | null; collisions: number | null; totalErrors?: number | null; errorDelta?: number | null; previousTotalErrors?: number | null; previousCapturedAt?: string | null; history?: PfsenseInterfaceHistory[] };
export type PfsenseDashboard = { configured: boolean; system: PfsenseSystem | null; gateways: PfsenseGateway[]; interfaces: PfsenseInterface[]; errors?: string[] };
export type NotificationPreview = { generatedAt?: string; config: { enabled: boolean; provider: string; webhookConfigured: boolean; dryRun: boolean }; counts?: { critical: number; warning: number; info: number }; events: Array<{ severity: 'info' | 'warning' | 'critical'; title: string; detail: string; source: string }> };
export type NotificationLogEntry = { id: number; created_at: string; severity: string; title: string; detail: string; source: string; provider: string; delivered: number; reason: string };
export type SchedulerRunStatus = { lastStartedAt?: string | null; lastCompletedAt?: string | null; lastError?: string | null; intervalMs?: number; schedulerDisabled?: boolean };
export type SelfBackupInfo = { name: string; sizeBytes: number; createdAt: string };
export type SystemInfo = { version: string; dbPath: string; dbSizeBytes: number | null; counts: Record<string, number>; schedulers: Record<string, SchedulerRunStatus>; backups: { count: number; latest: SelfBackupInfo | null; dir: string } };
export type JsonImportResult = { ok: boolean; imported: Record<string, number>; heartbeatTokensRegenerated: number };
