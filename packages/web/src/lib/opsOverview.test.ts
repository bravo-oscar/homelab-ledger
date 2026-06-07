import { describe, expect, it } from 'vitest';
import { buildOpsOverview } from './opsOverview.js';
import type { Host, ProxmoxDashboard, RecoveryPoint, Service } from '../types.js';

const host: Host = { id: 1, name: 'pve', kind: 'proxmox', environment: 'homelab', criticality: 'critical', notes: '' };
const service = (overrides: Partial<Service> = {}): Service => ({
  id: 1,
  host_id: 1,
  host_name: 'pve',
  name: 'Proxmox Web UI',
  kind: 'virtualization',
  url: 'https://10.0.0.10:8006',
  port: 8006,
  criticality: 'critical',
  status: 'healthy',
  backup_policy: 'pbs',
  backup_method: 'pbs',
  snapshot_policy: 'before upgrades',
  rollback_plan: 'restore backup',
  runbook: 'check pveproxy',
  desired_hostname: 'pve.test',
  exposure: 'lan',
  proxy_mode: 'caddy',
  tls_mode: 'upstream_self_signed',
  target_scheme: 'https',
  target_host: '10.0.0.10',
  target_port: 8006,
  notes: '',
  ...overrides
});
const recovery: RecoveryPoint = { id: 1, label: 'Restore test snapshot', kind: 'restore-test', status: 'available', artifact_ref: '', notes: '', verified_at: new Date().toISOString(), review_after_days: 30, created_at: new Date().toISOString(), freshness_status: 'available' };
const proxmox: ProxmoxDashboard = { configured: true, nodes: [{ node: 'pve', summary: { status: 'online' }, status: {}, storage: [], failedBackupTasks: [], errors: [] }], workloads: [{ vmid: 100, name: 'app', status: 'running', tier: 'tier1' }], pbsSnapshots: [{}], backupFreshness: [], risk: { stoppedCritical: [], failedBackupTasks: [], storagePressure: [], missingBackups: [], staleBackups: [], uncoveredBackups: [] }, errors: [] };

describe('opsOverview', () => {
  it('builds a healthy overview with live proxmox and network records', () => {
    const overview = buildOpsOverview({ hosts: [host], services: [service(), service({ id: 2, name: 'pfSense Firewall', kind: 'network', proxy_mode: 'direct' }), service({ id: 3, name: 'Caddy Gateway', kind: 'proxy' })], incidents: [], checks: [], recoveryPoints: [recovery], blastRadius: [{ service_id: 1, service_name: 'Proxmox Web UI', service_status: 'healthy', affected_count: 1 }], proxmox });
    expect(overview.posture).toBe('healthy');
    expect(overview.sections).toHaveLength(4);
    expect(overview.sections.find(section => section.title === 'Virtualization')?.tiles[0].value).toBe('live');
  });

  it('surfaces down critical services and backup risks', () => {
    const risky = buildOpsOverview({ hosts: [host], services: [service({ status: 'down' })], incidents: [{ id: 1, title: 'broken', severity: 'critical', status: 'open', opened_at: '', notes: '' }], checks: [], recoveryPoints: [{ ...recovery, status: 'stale', freshness_status: 'stale' }], blastRadius: [], proxmox: { ...proxmox, risk: { stoppedCritical: [{ vmid: 100, name: 'app', status: 'stopped', tier: 'tier1' }], failedBackupTasks: [{}], storagePressure: [], missingBackups: [{ vmid: 100, name: 'app' }], staleBackups: [], uncoveredBackups: [{ vmid: 200, name: 'unscheduled', tier: 'tier2', covered: false, jobIds: [] }] } } });
    expect(risky.posture).toBe('down');
    expect(risky.urgent.some(item => item.includes('Incident'))).toBe(true);
    expect(risky.urgent.some(item => item.includes('failed backup'))).toBe(true);
    expect(risky.urgent.some(item => item.includes('missing enabled backup job coverage'))).toBe(true);
  });
});
