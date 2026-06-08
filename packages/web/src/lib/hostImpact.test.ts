import { describe, expect, it } from 'vitest';
import { buildHostImpact } from './hostImpact.js';
import type { Dependency, Host, Service } from '../types.js';

const host = (id: number, name: string, parent_host_id?: number): Host => ({ id, name, kind: id === 1 ? 'proxmox' : 'lxc', environment: 'homelab', criticality: 'high', notes: '', parent_host_id });

const service = (id: number, name: string, host_id: number, status = 'healthy'): Service => ({
  id, host_id, host_name: '', name, kind: 'web', url: '', port: 0, criticality: 'normal', status,
  backup_policy: '', backup_method: '', snapshot_policy: '', rollback_plan: '', runbook: '',
  desired_hostname: '', exposure: 'lan', proxy_mode: 'caddy', tls_mode: 'caddy_public_cert',
  target_scheme: '', target_host: '', target_port: 0, notes: ''
});

const dep = (id: number, service_id: number, depends_on_service_id: number): Dependency => ({
  id, service_id, depends_on_service_id, service_name: '', depends_on_service_name: '', notes: ''
});

// Host 1 = Proxmox; Host 2 = LXC on Proxmox; Host 3 = standalone NAS.
const hosts = [host(1, 'Proxmox', undefined), host(2, 'App LXC', 1), host(3, 'NAS', undefined)];
// svc1 on Proxmox, svc2 on the child LXC, svc3 on the NAS (depends on svc2).
const services = [service(1, 'PVE UI', 1), service(2, 'App', 2), service(3, 'Backups', 3)];
const deps = [dep(1, 3, 2)]; // Backups depends on App

describe('buildHostImpact', () => {
  it('returns empty impact for no host', () => {
    expect(buildHostImpact(null, hosts, services, deps)).toEqual({ childHosts: [], hostedServices: [], knockOnServices: [] });
  });

  it('cascades to child hosts and their services', () => {
    const impact = buildHostImpact(hosts[0], hosts, services, deps);
    expect(impact.childHosts.map(host => host.name)).toEqual(['App LXC']);
    expect(impact.hostedServices.map(service => service.name)).toEqual(['App', 'PVE UI']);
  });

  it('flags knock-on services that depend on a hosted service', () => {
    const impact = buildHostImpact(hosts[0], hosts, services, deps);
    // Backups (on the NAS) depends on App (on the child LXC) -> knock-on.
    expect(impact.knockOnServices.map(service => service.name)).toEqual(['Backups']);
  });

  it('does not double-count a hosted service as knock-on', () => {
    const impact = buildHostImpact(hosts[1], hosts, services, deps);
    expect(impact.hostedServices.map(service => service.name)).toEqual(['App']);
    expect(impact.knockOnServices.map(service => service.name)).toEqual(['Backups']);
  });

  it('annotates hosted services with their host name', () => {
    const impact = buildHostImpact(hosts[0], hosts, services, deps);
    const byName = Object.fromEntries(impact.hostedServices.map(service => [service.name, service.host_name]));
    expect(byName['App']).toBe('App LXC');
    expect(byName['PVE UI']).toBe('Proxmox');
  });

  it('handles a standalone host with no children or dependents', () => {
    const impact = buildHostImpact(hosts[2], hosts, services, deps);
    expect(impact.childHosts).toEqual([]);
    expect(impact.hostedServices.map(service => service.name)).toEqual(['Backups']);
    expect(impact.knockOnServices).toEqual([]);
  });
});
