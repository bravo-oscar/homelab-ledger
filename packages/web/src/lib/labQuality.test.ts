import { describe, expect, it } from 'vitest';
import { buildLabQualityReport } from './labQuality.js';
import type { Check, Dependency, DiscoveryCandidate, Host, RecoveryPoint, Service } from '../types.js';

const host: Host = { id: 1, name: 'pve', kind: 'proxmox', environment: 'homelab', criticality: 'critical', notes: '' };
const service = (overrides: Partial<Service> = {}): Service => ({
  id: 1,
  host_id: 1,
  name: 'PVE UI',
  kind: 'web',
  url: 'https://10.0.0.10:8006',
  port: 8006,
  criticality: 'critical',
  status: 'healthy',
  backup_policy: 'pbs',
  backup_method: 'pbs',
  snapshot_policy: 'before updates',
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
const check: Check = { id: 1, service_id: 1, service_name: 'PVE UI', service_status: 'healthy', kind: 'http', target: 'https://10.0.0.10:8006', interval_seconds: 300, enabled: 1 };
const dep: Dependency = { id: 1, service_id: 1, depends_on_service_id: 2, service_name: 'PVE UI', depends_on_service_name: 'Router', notes: '' };
const recovery: RecoveryPoint = { id: 1, service_id: 1, service_name: 'PVE UI', label: 'snapshot', kind: 'snapshot', status: 'available', artifact_ref: 'snap', notes: '', verified_at: new Date().toISOString(), review_after_days: 30, freshness_status: 'available', created_at: new Date().toISOString() };

describe('labQuality', () => {
  it('scores a filled-out lab as operationally useful', () => {
    const report = buildLabQualityReport({ hosts: [host], services: [service()], checks: [check], dependencies: [dep], recoveryPoints: [recovery], candidates: [] });
    expect(report.score).toBeGreaterThanOrEqual(85);
    expect(report.label).toBe('Operationally useful');
    expect(report.nextSteps).toHaveLength(0);
  });

  it('creates a punch list for sparse lab data', () => {
    const report = buildLabQualityReport({ hosts: [host], services: [service({ host_id: undefined, backup_policy: '', rollback_plan: '', runbook: '', desired_hostname: '', target_host: '' })], checks: [], dependencies: [], recoveryPoints: [], candidates: [{ id: 1, ip_address: '10.0.0.20', open_ports: '[]', guessed_kind: 'unknown', status: 'new', notes: '', first_seen_at: '', last_seen_at: '' }] });
    expect(report.score).toBeLessThan(55);
    expect(report.nextSteps).toContain('Attach orphan services to devices.');
    expect(report.nextSteps).toContain('Add health checks for services without probes.');
  });
});
