import { describe, expect, it } from 'vitest';
import { buildDependencyGraph } from './dependencyGraph.js';
import type { Dependency, Service } from '../types.js';

const service = (id: number, name: string, status = 'healthy'): Service => ({
  id, host_id: 1, host_name: 'pve', name, kind: 'web', url: '', port: 0, criticality: 'normal', status,
  backup_policy: '', backup_method: '', snapshot_policy: '', rollback_plan: '', runbook: '',
  desired_hostname: '', exposure: 'lan', proxy_mode: 'caddy', tls_mode: 'caddy_public_cert',
  target_scheme: '', target_host: '', target_port: 0, notes: ''
});

const dep = (id: number, service_id: number, depends_on_service_id: number): Dependency => ({
  id, service_id, depends_on_service_id, service_name: '', depends_on_service_name: '', notes: ''
});

// 1 Proxmox <- 2 PBS <- 3 Caddy <- 4 App
const services = [service(1, 'Proxmox'), service(2, 'PBS'), service(3, 'Caddy'), service(4, 'App'), service(5, 'Orphan')];
const chain = [dep(1, 2, 1), dep(2, 3, 2), dep(3, 4, 3)];

describe('buildDependencyGraph', () => {
  it('layers foundations on the left and dependents on the right', () => {
    const graph = buildDependencyGraph(services, chain);
    const layer = Object.fromEntries(graph.nodes.map(node => [node.name, node.layer]));
    expect(layer).toEqual({ Proxmox: 0, PBS: 1, Caddy: 2, App: 3 });
    expect(graph.hasCycle).toBe(false);
  });

  it('excludes services with no dependency edges', () => {
    const graph = buildDependencyGraph(services, chain);
    expect(graph.nodes.find(node => node.name === 'Orphan')).toBeUndefined();
    expect(graph.nodes).toHaveLength(4);
  });

  it('orients edges from upstream dependency to downstream dependent', () => {
    const graph = buildDependencyGraph(services, chain);
    expect(graph.edges).toContainEqual({ from: 1, to: 2 });
    expect(graph.edges).toContainEqual({ from: 3, to: 4 });
  });

  it('increases x with layer and keeps positive dimensions', () => {
    const graph = buildDependencyGraph(services, chain);
    const byName = Object.fromEntries(graph.nodes.map(node => [node.name, node]));
    expect(byName.PBS.x).toBeGreaterThan(byName.Proxmox.x);
    expect(byName.App.x).toBeGreaterThan(byName.Caddy.x);
    expect(graph.width).toBeGreaterThan(0);
    expect(graph.height).toBeGreaterThan(0);
  });

  it('ignores edges that reference unknown services', () => {
    const graph = buildDependencyGraph([service(1, 'Proxmox')], [dep(1, 99, 1)]);
    expect(graph.nodes).toHaveLength(0);
    expect(graph.edges).toHaveLength(0);
  });

  it('flags a dependency cycle without looping forever', () => {
    const graph = buildDependencyGraph([service(1, 'A'), service(2, 'B')], [dep(1, 1, 2), dep(2, 2, 1)]);
    expect(graph.hasCycle).toBe(true);
    expect(graph.nodes).toHaveLength(2);
  });
});
