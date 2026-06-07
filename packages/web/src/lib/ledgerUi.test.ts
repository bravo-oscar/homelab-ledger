import { describe, expect, it, vi } from 'vitest';
import { backupLabel, certExpiryBadge, docsBadge, formatBytes, formatPercent, hostHealth, isRestoreTest, proxyWarnings, restoreTestStatus, scanSizeHint, serviceTarget, statusClass, transportBadge } from './ledgerUi.js';
import type { Host, ProxmoxBackupFreshness, RecoveryPoint, Service } from '../types.js';

const baseService: Service = {
  id: 1,
  name: 'Home Assistant',
  kind: 'web',
  criticality: 'high',
  status: 'healthy',
  backup_policy: '',
  backup_method: '',
  snapshot_policy: '',
  rollback_plan: '',
  runbook: '',
  desired_hostname: '',
  exposure: 'lan',
  proxy_mode: 'caddy',
  tls_mode: 'caddy_public_cert',
  target_scheme: '',
  target_host: '',
  notes: ''
};

describe('ledger UI helpers', () => {
  it('maps known statuses to badge classes', () => {
    expect(statusClass('healthy')).toBe('status healthy');
    expect(statusClass('failed')).toBe('status down');
    expect(statusClass('stale')).toBe('status degraded');
    expect(statusClass('weird')).toBe('status unknown');
  });

  it('formats bytes and percentages for dashboard cards', () => {
    expect(formatBytes(0)).toBe('-');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10 MB');
    expect(formatPercent(0.823)).toBe('82%');
    expect(formatPercent(null)).toBe('-');
  });

  it('summarizes scan size from CIDR and port list', () => {
    expect(scanSizeHint('192.168.1.0/30', '22,80')).toContain('4 IPs across 2 ports');
    expect(scanSizeHint('not-a-cidr', '')).toContain('private LAN range');
  });

  it('computes service target from explicit proxy target, URL, or host IP and port', () => {
    expect(serviceTarget({ ...baseService, target_host: '10.0.0.5', target_port: 8006 })?.upstream).toBe('https://10.0.0.5:8006');
    expect(serviceTarget({ ...baseService, url: 'https://example.lab/app' })?.port).toBe('443');
    expect(serviceTarget({ ...baseService, host_ip: '10.0.0.9', port: 8123 })?.upstream).toBe('http://10.0.0.9:8123');
    expect(serviceTarget(baseService)).toBeNull();
  });

  it('flags proxy warnings for risky or incomplete routes', () => {
    const warnings = proxyWarnings({ ...baseService, exposure: 'public', url: 'http://internal.lab' });
    expect(warnings).toContain('No desired hostname set');
    expect(warnings).toContain('Marked public exposure');
    expect(warnings).toContain('Currently plain HTTP');
  });



  it('tracks restore-test proof freshness', () => {
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    const point: RecoveryPoint = { id: 1, label: 'Restore test LXC 100 to 910', kind: 'restore-test', status: 'available', artifact_ref: 'ct/100', notes: 'Booted recovered container', verified_at: '2026-05-15T00:00:00Z', review_after_days: 90, created_at: '2026-05-15T00:00:00Z' };
    expect(isRestoreTest(point)).toBe(true);
    expect(restoreTestStatus([point])).toMatchObject({ status: 'healthy', ageDays: 17 });
    expect(restoreTestStatus([])).toMatchObject({ status: 'degraded', latest: null });
    vi.useRealTimers();
  });

  it('builds documentation, transport, cert, host, and backup labels', () => {
    vi.setSystemTime(new Date('2026-06-01T00:00:00Z'));
    expect(docsBadge(baseService).label).toContain('Missing');
    expect(transportBadge({ ...baseService, url: 'https://example.lab', last_check_message: 'TLS_VALID' })?.label).toBe('HTTPS valid');
    expect(certExpiryBadge({ ...baseService, last_check_message: 'CERT_EXPIRES=2026-06-20T00:00:00Z · TLS_VALID' })?.label).toBe('Cert expires in 19d');

    const host: Host = { id: 7, name: 'node-a', kind: 'lxc', environment: 'homelab', criticality: 'normal', notes: '' };
    expect(hostHealth(host, [{ ...baseService, host_id: 7, status: 'down' }])).toEqual({ status: 'down', label: '1 service' });

    const freshness: ProxmoxBackupFreshness = { vmid: 100, latestSnapshot: { backupType: 'vm', backupAt: '2026-05-31T01:00:00Z' }, ageDays: 1 };
    expect(backupLabel(freshness)).toBe('vm 2026-05-31 · 1d ago');
    vi.useRealTimers();
  });
});
