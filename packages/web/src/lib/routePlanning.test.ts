import { describe, expect, it } from 'vitest';
import { buildCaddyPlan, buildDnsPlan, buildProxyPlanItems } from './routePlanning.js';
import type { Service } from '../types.js';

const baseService: Service = {
  id: 1,
  name: 'Proxmox Web UI',
  kind: 'web',
  criticality: 'normal',
  status: 'unknown',
  backup_policy: '',
  backup_method: '',
  snapshot_policy: '',
  rollback_plan: '',
  runbook: '',
  desired_hostname: '',
  exposure: 'lan',
  proxy_mode: 'caddy',
  tls_mode: 'caddy_public_cert',
  target_scheme: 'http',
  target_host: '192.168.1.10',
  target_port: 8006,
  notes: ''
};

describe('routePlanning', () => {
  it('builds proxy plan items with slugged fallback hostnames', () => {
    const items = buildProxyPlanItems([baseService], '*.home.arpa', false);
    expect(items).toHaveLength(1);
    expect(items[0].hostname).toBe('proxmox-web-ui.home.arpa');
    expect(items[0].target?.upstream).toBe('http://192.168.1.10:8006');
  });

  it('filters no-route services and only-needs-work clean services', () => {
    const clean = { ...baseService, id: 2, desired_hostname: 'clean.home.arpa', url: 'https://192.168.1.10:8006', target_host: '', target_port: undefined };
    const hidden: Service = { ...baseService, id: 3, proxy_mode: 'none' };
    expect(buildProxyPlanItems([clean, hidden], 'home.arpa', true)).toHaveLength(0);
    expect(buildProxyPlanItems([clean, hidden], 'home.arpa', false)).toHaveLength(1);
  });

  it('renders caddy and DNS plans', () => {
    const items = buildProxyPlanItems([{ ...baseService, desired_hostname: 'pve.home.arpa', tls_mode: 'upstream_self_signed', target_scheme: 'https' }], 'home.arpa', false);
    expect(buildCaddyPlan(items)).toContain('reverse_proxy https://192.168.1.10:8006');
    expect(buildCaddyPlan(items)).toContain('tls_insecure_skip_verify');
    expect(buildDnsPlan(items, '192.168.1.2')).toBe('pve.home.arpa  A  192.168.1.2');
  });
});
