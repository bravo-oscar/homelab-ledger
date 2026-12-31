import { describe, expect, it } from 'vitest';
import { buildCommandPlan } from './commandPlan.js';
import type { ProxmoxDashboard, Service } from '../types.js';

const service = (overrides: Partial<Service> = {}): Service => ({
  id: 1,
  name: 'App',
  kind: 'web',
  criticality: 'critical',
  status: 'healthy',
  backup_policy: 'daily',
  backup_method: 'pbs',
  snapshot_policy: 'pre-change',
  rollback_plan: 'restore',
  runbook: 'runbook',
  desired_hostname: 'app.test',
  exposure: 'lan',
  proxy_mode: 'caddy',
  tls_mode: 'caddy_public_cert',
  target_scheme: 'http',
  target_host: '10.0.0.5',
  notes: '',
  ...overrides
});

const proxmox: ProxmoxDashboard = { configured: true, nodes: [], workloads: [], pbsSnapshots: [], backupFreshness: [], risk: { stoppedCritical: [], failedBackupTasks: [{}], storagePressure: [], missingBackups: [{ vmid: 100, name: 'app' }], staleBackups: [], uncoveredBackups: [] }, errors: [] };

describe('commandPlan', () => {
  it('prioritizes open incidents before backup cleanup', () => {
    const plan = buildCommandPlan({ services: [service()], incidents: [{ id: 1, title: 'Outage', severity: 'critical', status: 'open', opened_at: '', notes: '' }], checks: [], recoveryPoints: [], backupArtifacts: [], proxmox });
    expect(plan[0].id).toBe('open-incidents');
    expect(plan.some(item => item.id === 'failed-backup-tasks')).toBe(true);
    expect(plan.some(item => item.id === 'backup-coverage')).toBe(true);
  });

  it('surfaces service route and monitoring gaps', () => {
    const plan = buildCommandPlan({ services: [service({ url: 'http://app.test', exposure: 'public' })], incidents: [], checks: [], recoveryPoints: [], backupArtifacts: [], proxmox: null });
    expect(plan.map(item => item.id)).toContain('route-hardening');
    expect(plan.map(item => item.id)).toContain('missing-checks');
    expect(plan.map(item => item.id)).toContain('critical-recovery-gaps');
  });
});
