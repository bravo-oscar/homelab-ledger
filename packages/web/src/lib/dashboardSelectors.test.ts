import { describe, expect, it } from 'vitest';
import { buildReviewTicketGroups, buildRiskItems, serviceReviewIssues, staleRecoveryPoints, unconfiguredServices } from './dashboardSelectors.js';
import type { Check, DiscoveryCandidate, RecoveryPoint, Service } from '../types.js';

const service = (overrides: Partial<Service> = {}): Service => ({
  id: 1,
  host_id: 1,
  name: 'Ledger API',
  kind: 'api',
  url: 'https://ledger.home.arpa/health',
  port: 443,
  criticality: 'normal',
  status: 'healthy',
  backup_policy: 'pbs daily',
  backup_method: 'pbs',
  snapshot_policy: 'before risky changes',
  rollback_plan: 'restore latest backup',
  runbook: 'docs/runbook.md',
  desired_hostname: 'ledger.home.arpa',
  exposure: 'lan',
  proxy_mode: 'caddy',
  tls_mode: 'caddy_public_cert',
  target_scheme: 'https',
  target_host: '192.168.1.20',
  target_port: 443,
  notes: '',
  ...overrides
});

const check = (service_id = 1): Check => ({ id: 1, service_id, service_name: 'Ledger API', service_status: 'healthy', kind: 'http', target: 'https://ledger.home.arpa/health', interval_seconds: 60, enabled: 1 });

const recoveryPoint = (overrides: Partial<RecoveryPoint> = {}): RecoveryPoint => ({
  id: 1,
  label: 'Nightly backup',
  kind: 'pbs',
  status: 'available',
  artifact_ref: 'vm/100',
  notes: '',
  verified_at: '2026-06-01',
  review_after_days: 30,
  freshness_status: 'fresh',
  created_at: '2026-06-01',
  ...overrides
});

const candidate = (overrides: Partial<DiscoveryCandidate> = {}): DiscoveryCandidate => ({
  id: 1,
  ip_address: '192.168.1.10',
  hostname: '',
  open_ports: '[22,80,445]',
  guessed_kind: 'network-device',
  status: 'new',
  notes: 'no existing host match',
  first_seen_at: '2026-09-01',
  last_seen_at: '2026-09-01',
  ...overrides
});

describe('dashboardSelectors', () => {
  it('finds service review issues from missing relationships and docs', () => {
    const issues = serviceReviewIssues(service({ host_id: undefined, backup_policy: '', rollback_plan: '', runbook: '' }), new Map());
    expect(issues).toContain('No device linked');
    expect(issues).toContain('No health check');
    expect(issues).toContain('Missing backup notes');
    expect(issues).toContain('Missing rollback plan');
    expect(issues).toContain('Missing runbook');
  });

  it('returns unconfigured services only when issues exist', () => {
    expect(unconfiguredServices([service()], [check()])).toHaveLength(0);
    expect(unconfiguredServices([service({ runbook: '' })], [check()])).toHaveLength(1);
  });

  it('builds review groups for broken, routing, TLS, and recovery docs', () => {
    const groups = buildReviewTicketGroups([
      service({ id: 1, status: 'down' }),
      service({ id: 2, name: 'Plain HTTP', url: 'http://plain.home.arpa', target_scheme: 'http' }),
      service({ id: 3, name: 'No Docs', backup_policy: '', rollback_plan: '', runbook: '' })
    ], [check(1), check(2), check(3)]);
    expect(groups.find(group => group.label === 'Broken now')?.items).toHaveLength(1);
    expect(groups.find(group => group.label === 'Insecure / TLS')?.items).toHaveLength(1);
    expect(groups.find(group => group.label === 'Recovery docs')?.items).toHaveLength(1);
  });

  it('finds stale recovery points and risk items', () => {
    const stale = recoveryPoint({ freshness_status: 'stale', service_name: 'Ledger API' });
    expect(staleRecoveryPoints([stale])).toHaveLength(1);
    const risks = buildRiskItems([service({ status: 'down' })], [{ service_id: 1, service_name: 'Ledger API', service_status: 'down', affected_count: 2, affected_services: 'Web, DNS' }], [stale]);
    expect(risks.some(risk => risk.text === 'Ledger API is down')).toBe(true);
    expect(risks.some(risk => risk.text.includes('impacts 2 dependent services'))).toBe(true);
    expect(risks.some(risk => risk.text.includes('needs verification'))).toBe(true);
  });

  it('raises discovery candidate risk items for exposed management surfaces', () => {
    const risks = buildRiskItems([], [], [], [candidate()]);
    expect(risks.some(risk => risk.text.includes('plain HTTP management UI'))).toBe(true);
    expect(risks.some(risk => risk.text.includes('exposes SMB'))).toBe(true);
    expect(risks.some(risk => risk.text.includes('exposes SSH'))).toBe(true);
    expect(risks.every(risk => risk.target === 'discovery')).toBe(true);
  });
});
