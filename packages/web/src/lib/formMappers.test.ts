import { describe, expect, it } from 'vitest';
import { checkToForm, hostToForm, seedServiceFormForHost, serviceToForm } from './formMappers.js';
import type { Check, Host, Service } from '../types.js';

describe('formMappers', () => {
  it('maps hosts to editable form state', () => {
    const host: Host = { id: 1, name: 'PVE', hostname: undefined, ip_address: '192.168.1.10', kind: 'proxmox', environment: 'homelab', criticality: 'critical', notes: '', parent_host_id: 9 };
    expect(hostToForm(host)).toMatchObject({ name: 'PVE', hostname: '', parent_host_id: '9', criticality: 'critical' });
  });

  it('maps services to editable form state', () => {
    const service: Service = {
      id: 1,
      host_id: 2,
      name: 'PVE UI',
      kind: 'web',
      port: 8006,
      criticality: 'critical',
      status: 'healthy',
      backup_policy: 'pbs',
      backup_method: 'pbs',
      snapshot_policy: 'before upgrades',
      rollback_plan: 'restore snapshot',
      runbook: 'docs/pve.md',
      desired_hostname: 'pve.home.arpa',
      exposure: 'lan',
      proxy_mode: 'caddy',
      tls_mode: 'upstream_self_signed',
      target_scheme: 'https',
      target_host: '192.168.1.10',
      target_port: 8006,
      notes: ''
    };
    expect(serviceToForm(service)).toMatchObject({ host_id: '2', port: '8006', target_port: '8006', tls_mode: 'upstream_self_signed' });
  });

  it('maps checks to editable form state', () => {
    const check: Check = { id: 1, service_id: 7, service_name: 'API', service_status: 'healthy', kind: 'http', target: 'https://api/health', interval_seconds: 60, enabled: 0 };
    expect(checkToForm(check)).toEqual({ service_id: '7', kind: 'http', target: 'https://api/health', interval_seconds: '60', enabled: false });
  });

  it('seeds a web service form from a host with an HTTP(S) port', () => {
    const host: Host = { id: 4, name: 'NAS', hostname: 'nas.local', ip_address: '192.168.1.30', kind: 'nas', environment: 'homelab', criticality: 'high', notes: '' };
    expect(seedServiceFormForHost(host, 443)).toMatchObject({ host_id: '4', name: 'NAS HTTPS', kind: 'web', url: 'https://nas.local', port: '443' });
    expect(seedServiceFormForHost(host, 80)).toMatchObject({ name: 'NAS HTTP', url: 'http://nas.local', port: '80' });
  });

  it('seeds a generic service form when no web port is given', () => {
    const host: Host = { id: 4, name: 'Switch', kind: 'switch', environment: 'homelab', criticality: 'normal', notes: '' };
    expect(seedServiceFormForHost(host)).toMatchObject({ host_id: '4', name: 'Switch service', kind: 'tcp', url: '', port: '' });
  });
});
