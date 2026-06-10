import { describe, expect, it } from 'vitest';
import { hostDeleteImpact, serviceDeleteImpact } from './deleteImpact.js';
import type { BlastRadius, Dependency, Host, Service } from '../types.js';

const service = (id: number, name: string, host_id = 1): Service => ({
  id,
  host_id,
  host_name: 'pve',
  name,
  kind: 'web',
  url: '',
  port: 0,
  criticality: 'normal',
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
  target_port: 0,
  notes: ''
});

const host = (id: number, name: string, parent_host_id?: number): Host => ({
  id,
  parent_host_id,
  name,
  kind: 'vm',
  hostname: '',
  ip_address: '',
  environment: 'prod',
  criticality: 'normal',
  notes: ''
});

const dep = (id: number, service_id: number, depends_on_service_id: number, service_name: string): Dependency => ({
  id,
  service_id,
  depends_on_service_id,
  service_name,
  depends_on_service_name: '',
  notes: ''
});

describe('serviceDeleteImpact', () => {
  it('keeps the base message when nothing depends on the service', () => {
    const impact = serviceDeleteImpact(4, [], []);
    expect(impact.directDependents).toEqual([]);
    expect(impact.confirmMessage).toBe('Delete this service and its checks?');
  });

  it('warns about direct dependents that will lose their upstream link', () => {
    const deps = [dep(1, 3, 1, 'Caddy'), dep(2, 4, 1, 'App')];
    const impact = serviceDeleteImpact(1, deps, []);
    expect(impact.directDependents).toEqual(['Caddy', 'App']);
    expect(impact.confirmMessage).toContain('2 services depend on it (Caddy, App)');
  });

  it('mentions the wider blast radius when it exceeds direct dependents', () => {
    const deps = [dep(1, 2, 1, 'PBS')];
    const blast: BlastRadius[] = [{ service_id: 1, service_name: 'Proxmox', service_status: 'healthy', affected_count: 3, affected_services: 'PBS, Caddy, App' }];
    const impact = serviceDeleteImpact(1, deps, blast);
    expect(impact.downstream).toEqual(['PBS', 'Caddy', 'App']);
    expect(impact.confirmMessage).toContain('1 service depends on it (PBS)');
    expect(impact.confirmMessage).toContain('Up to 3 services sit downstream');
  });

  it('deduplicates dependents and truncates long lists', () => {
    const deps = [
      dep(1, 2, 1, 'PBS'), dep(2, 2, 1, 'PBS'),
      dep(3, 3, 1, 'A'), dep(4, 4, 1, 'B'), dep(5, 5, 1, 'C'),
      dep(6, 6, 1, 'D'), dep(7, 7, 1, 'E')
    ];
    const impact = serviceDeleteImpact(1, deps, []);
    expect(impact.directDependents).toHaveLength(6);
    expect(impact.confirmMessage).toContain('PBS, A, B, C, D, +1 more');
  });
});

describe('hostDeleteImpact', () => {
  it('keeps the base message for an unlinked host', () => {
    const impact = hostDeleteImpact(9, [host(9, 'Spare NUC')], []);
    expect(impact.confirmMessage).toBe('Delete this device? Linked services will remain but lose their device link.');
  });

  it('lists services that will be unlinked', () => {
    const impact = hostDeleteImpact(1, [host(1, 'PVE')], [service(10, 'Caddy', 1), service(11, 'App', 1), service(12, 'Elsewhere', 2)]);
    expect(impact.linkedServices).toEqual(['Caddy', 'App']);
    expect(impact.confirmMessage).toContain('2 services are linked here and will be unlinked (Caddy, App)');
  });

  it('lists child devices that will be detached', () => {
    const impact = hostDeleteImpact(1, [host(1, 'PVE'), host(2, 'VM-1', 1), host(3, 'VM-2', 1)], []);
    expect(impact.childDevices).toEqual(['VM-1', 'VM-2']);
    expect(impact.confirmMessage).toContain('2 child devices will be detached to top level (VM-1, VM-2)');
  });
});
