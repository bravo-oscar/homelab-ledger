import { describe, expect, it } from 'vitest';
import { restoreOrder, serviceDownstreamImpact } from './dependencyImpact.js';
import type { BlastRadius, Dependency, RecoveryPoint, Service } from '../types.js';

const service = (id: number, name: string): Service => ({
  id,
  host_id: 1,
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

const dep = (id: number, service_id: number, depends_on_service_id: number): Dependency => ({
  id,
  service_id,
  depends_on_service_id,
  service_name: '',
  depends_on_service_name: '',
  notes: ''
});

// 1 Proxmox <- 2 PBS <- 3 Caddy <- 4 App  (App depends on Caddy depends on PBS depends on Proxmox)
const services = [service(1, 'Proxmox'), service(2, 'PBS'), service(3, 'Caddy'), service(4, 'App')];
const chain = [dep(1, 2, 1), dep(2, 3, 2), dep(3, 4, 3)];

describe('serviceDownstreamImpact', () => {
  it('reads transitive impact from the blast-radius rollup', () => {
    const blast: BlastRadius[] = [{ service_id: 1, service_name: 'Proxmox', service_status: 'healthy', affected_count: 3, affected_services: 'PBS, Caddy, App' }];
    expect(serviceDownstreamImpact(blast, 1)).toEqual({ affectedCount: 3, affectedServices: ['PBS', 'Caddy', 'App'] });
  });

  it('reports zero impact for a leaf service not present in the rollup', () => {
    expect(serviceDownstreamImpact([], 4)).toEqual({ affectedCount: 0, affectedServices: [] });
  });
});

describe('restoreOrder', () => {
  it('orders deepest upstream first and the target last', () => {
    const order = restoreOrder(4, chain, services, []);
    expect(order.hasCycle).toBe(false);
    expect(order.steps.map(step => step.service_id)).toEqual([1, 2, 3, 4]);
  });

  it('only includes the target and its transitive upstreams', () => {
    const order = restoreOrder(2, chain, services, []);
    expect(order.steps.map(step => step.service_name)).toEqual(['Proxmox', 'PBS']);
  });

  it('annotates restore readiness from recovery points', () => {
    const recovery: RecoveryPoint[] = [
      { id: 1, service_id: 1, label: 'PVE config', kind: 'config', status: 'available', artifact_ref: '', notes: '', verified_at: '2026-06-01', review_after_days: 30, created_at: '', freshness_status: 'available' },
      { id: 2, service_id: 2, label: 'PBS datastore', kind: 'snapshot', status: 'stale', artifact_ref: '', notes: '', verified_at: '2026-01-01', review_after_days: 30, created_at: '', freshness_status: 'stale' }
    ];
    const order = restoreOrder(4, chain, services, recovery);
    const byId = Object.fromEntries(order.steps.map(step => [step.service_id, step.readiness]));
    expect(byId[1]).toBe('ready');
    expect(byId[2]).toBe('stale');
    expect(byId[3]).toBe('missing');
    expect(byId[4]).toBe('missing');
  });

  it('degrades gracefully on a dependency cycle', () => {
    const cyclic = [dep(1, 1, 2), dep(2, 2, 1)];
    const order = restoreOrder(1, cyclic, services, []);
    expect(order.hasCycle).toBe(true);
    expect(order.steps.map(step => step.service_id).sort()).toEqual([1, 2]);
  });
});
