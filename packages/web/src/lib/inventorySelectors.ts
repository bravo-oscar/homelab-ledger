import type { Dependency, Host, Service } from '../types.js';

export type InventoryFilters = {
  search: string;
  statusFilter: string;
  criticalityFilter: string;
  selectedHostId: number | null;
  selectedServiceId?: number | null;
};

export function filterServices(services: Service[], filters: InventoryFilters): Service[] {
  const query = filters.search.toLowerCase();
  return services.filter(service => {
    const haystack = [service.name, service.host_name, service.kind, service.url, service.desired_hostname, service.exposure, service.proxy_mode, service.tls_mode, service.notes, service.backup_policy, service.backup_method, service.snapshot_policy, service.rollback_plan, service.runbook, service.tags].join(' ').toLowerCase();
    const matchesSearch = haystack.includes(query);
    const matchesStatus = filters.statusFilter === 'all' || service.status === filters.statusFilter;
    const matchesCriticality = filters.criticalityFilter === 'all' || service.criticality === filters.criticalityFilter || (filters.criticalityFilter === 'high-critical' && ['high', 'critical'].includes(service.criticality));
    const matchesHost = filters.selectedHostId === null || service.host_id === filters.selectedHostId;
    return matchesSearch && matchesStatus && matchesCriticality && matchesHost;
  });
}

export function filterHosts(hosts: Host[], services: Service[], filters: InventoryFilters): Host[] {
  const query = filters.search.toLowerCase();
  return hosts.filter(host => {
    const linked = services.filter(service => service.host_id === host.id);
    const interfaceTokens = host.interfaces?.flatMap(iface => [iface.ip_address, iface.hostname, iface.mac_address, iface.vlan, iface.role, iface.notes]) ?? [];
    const haystack = [host.name, host.hostname, host.ip_address, host.kind, host.notes, host.tags, ...interfaceTokens, ...linked.map(service => service.name)].join(' ').toLowerCase();
    const matchesSelected = filters.selectedHostId === null || host.id === filters.selectedHostId;
    return matchesSelected && haystack.includes(query);
  });
}

export function filtersAreActive(filters: InventoryFilters): boolean {
  return Boolean(filters.search.trim()) || filters.selectedHostId !== null || filters.selectedServiceId !== null || filters.statusFilter !== 'all' || filters.criticalityFilter !== 'all';
}

export function selectedHost(hosts: Host[], selectedHostId: number | null): Host | null {
  return selectedHostId ? hosts.find(host => host.id === selectedHostId) ?? null : null;
}

export function selectedService(services: Service[], selectedServiceId: number | null): Service | null {
  return selectedServiceId ? services.find(service => service.id === selectedServiceId) ?? null : null;
}

export function selectedDependsOn(dependencies: Dependency[], service: Service | null): Dependency[] {
  return service ? dependencies.filter(dep => dep.service_id === service.id) : [];
}

export function selectedDependents(dependencies: Dependency[], service: Service | null): Dependency[] {
  return service ? dependencies.filter(dep => dep.depends_on_service_id === service.id) : [];
}
