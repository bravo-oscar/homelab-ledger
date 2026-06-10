import { describe, expect, it } from 'vitest';
import { filterHosts, filterServices, filtersAreActive, selectedDependents, selectedDependsOn, selectedHost, selectedService } from './inventorySelectors.js';
import type { Dependency, Host, Service } from '../types.js';

const host = (overrides: Partial<Host> = {}): Host => ({ id: 1, name: 'Proxmox', hostname: 'pve', ip_address: '192.168.1.10', kind: 'proxmox', environment: 'prod', criticality: 'critical', notes: '', ...overrides });
const service = (overrides: Partial<Service> = {}): Service => ({
  id: 1,
  host_id: 1,
  name: 'Proxmox UI',
  kind: 'web',
  url: 'https://pve.home.arpa',
  port: 8006,
  criticality: 'critical',
  status: 'healthy',
  host_name: 'Proxmox',
  backup_policy: 'pbs',
  backup_method: 'pbs',
  snapshot_policy: 'before upgrades',
  rollback_plan: 'restore snapshot',
  runbook: 'docs/pve.md',
  desired_hostname: 'pve.home.arpa',
  exposure: 'lan',
  proxy_mode: 'caddy',
  tls_mode: 'caddy_public_cert',
  target_scheme: 'https',
  target_host: '192.168.1.10',
  target_port: 8006,
  notes: '',
  ...overrides
});

const filters = { search: '', statusFilter: 'all', criticalityFilter: 'all', selectedHostId: null, selectedServiceId: null };

describe('inventorySelectors', () => {
  it('filters services by search, status, criticality, and host', () => {
    const services = [service(), service({ id: 2, host_id: 2, name: 'Jellyfin', status: 'down', criticality: 'normal', kind: 'media' })];
    expect(filterServices(services, { ...filters, search: 'jelly' }).map(item => item.id)).toEqual([2]);
    expect(filterServices(services, { ...filters, statusFilter: 'down' }).map(item => item.id)).toEqual([2]);
    expect(filterServices(services, { ...filters, criticalityFilter: 'high-critical' }).map(item => item.id)).toEqual([1]);
    expect(filterServices(services, { ...filters, selectedHostId: 1 }).map(item => item.id)).toEqual([1]);
  });

  it('filters hosts by selected host and linked service names', () => {
    const hosts = [host(), host({ id: 2, name: 'Media Box', hostname: 'media', ip_address: '192.168.1.20', kind: 'lxc' })];
    const services = [service(), service({ id: 2, host_id: 2, name: 'Jellyfin' })];
    expect(filterHosts(hosts, services, { ...filters, search: 'jelly' }).map(item => item.id)).toEqual([2]);
    expect(filterHosts(hosts, services, { ...filters, selectedHostId: 1 }).map(item => item.id)).toEqual([1]);
  });

  it('detects active filters', () => {
    expect(filtersAreActive(filters)).toBe(false);
    expect(filtersAreActive({ ...filters, search: 'nas' })).toBe(true);
    expect(filtersAreActive({ ...filters, selectedServiceId: 42 })).toBe(true);
  });

  it('selects host, service, dependencies, and dependents', () => {
    const svc = service();
    const deps: Dependency[] = [
      { id: 1, service_id: 1, depends_on_service_id: 2, service_name: 'A', depends_on_service_name: 'B', notes: '' },
      { id: 2, service_id: 3, depends_on_service_id: 1, service_name: 'C', depends_on_service_name: 'A', notes: '' }
    ];
    expect(selectedHost([host()], 1)?.name).toBe('Proxmox');
    expect(selectedService([svc], 1)?.name).toBe('Proxmox UI');
    expect(selectedDependsOn(deps, svc).map(dep => dep.id)).toEqual([1]);
    expect(selectedDependents(deps, svc).map(dep => dep.id)).toEqual([2]);
  });
});
