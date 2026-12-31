import type { Dependency, Host, Service } from '../types.js';

export type ImpactedService = { id: number; name: string; status: string; host_id?: number; host_name?: string };
export type ImpactedHost = { id: number; name: string; kind: string };

export type HostImpact = {
  // Hosts that run on this host (transitively), e.g. LXCs on a Proxmox node.
  childHosts: ImpactedHost[];
  // Services that go down with the host: hosted here or on a descendant host.
  hostedServices: ImpactedService[];
  // Services elsewhere that transitively depend on a hosted service.
  knockOnServices: ImpactedService[];
};

// "What breaks if this host dies?" A host failure takes down everything running
// on it — its services and any child hosts (and their services) — and then
// ripples out to services elsewhere that depend on any of those.
export function buildHostImpact(host: Host | null, hosts: Host[], services: Service[], dependencies: Dependency[]): HostImpact {
  if (!host) return { childHosts: [], hostedServices: [], knockOnServices: [] };

  // Collect this host plus every host that runs on it, transitively.
  const childrenByParent = new Map<number, Host[]>();
  for (const candidate of hosts) {
    if (candidate.parent_host_id === undefined || candidate.parent_host_id === null) continue;
    if (!childrenByParent.has(candidate.parent_host_id)) childrenByParent.set(candidate.parent_host_id, []);
    childrenByParent.get(candidate.parent_host_id)!.push(candidate);
  }
  const downHostIds = new Set<number>([host.id]);
  const childHosts: ImpactedHost[] = [];
  const stack = [host.id];
  while (stack.length) {
    const current = stack.pop()!;
    for (const child of childrenByParent.get(current) ?? []) {
      if (downHostIds.has(child.id)) continue;
      downHostIds.add(child.id);
      childHosts.push({ id: child.id, name: child.name, kind: child.kind });
      stack.push(child.id);
    }
  }

  const hostNameById = new Map(hosts.map(item => [item.id, item.name]));
  const toImpacted = (service: Service): ImpactedService => ({ id: service.id, name: service.name, status: service.status, host_id: service.host_id ?? undefined, host_name: service.host_id ? hostNameById.get(service.host_id) ?? service.host_name : service.host_name });

  const hostedServices = services.filter(service => service.host_id != null && downHostIds.has(service.host_id)).map(toImpacted);
  const hostedServiceIds = new Set(hostedServices.map(service => service.id));

  // Walk the dependency edges outward: anything that depends on a hosted
  // service (directly or transitively) loses that dependency when the host dies.
  const dependentsByUpstream = new Map<number, number[]>();
  for (const dep of dependencies) {
    if (!dependentsByUpstream.has(dep.depends_on_service_id)) dependentsByUpstream.set(dep.depends_on_service_id, []);
    dependentsByUpstream.get(dep.depends_on_service_id)!.push(dep.service_id);
  }
  const knockOnIds = new Set<number>();
  const depStack = [...hostedServiceIds];
  while (depStack.length) {
    const current = depStack.pop()!;
    for (const dependent of dependentsByUpstream.get(current) ?? []) {
      if (hostedServiceIds.has(dependent) || knockOnIds.has(dependent)) continue;
      knockOnIds.add(dependent);
      depStack.push(dependent);
    }
  }
  const serviceById = new Map(services.map(service => [service.id, service]));
  const knockOnServices = [...knockOnIds].map(id => serviceById.get(id)).filter((service): service is Service => Boolean(service)).map(toImpacted);

  const byName = (a: ImpactedService, b: ImpactedService) => a.name.localeCompare(b.name);
  return { childHosts, hostedServices: hostedServices.sort(byName), knockOnServices: knockOnServices.sort(byName) };
}
