import type { Service, Host, Dependency, BlastRadius } from '../types.js';
import { serviceDownstreamImpact } from './dependencyImpact.js';

// Operator-facing delete guards: spell out what a destructive action takes with
// it before the operator confirms, using the same dependency/blast-radius data
// the Phase 4 map is built from. Messages are plain text for window.confirm().

function summarizeNames(names: string[], max = 5): string {
  const shown = names.slice(0, max);
  const extra = names.length - shown.length;
  return shown.join(', ') + (extra > 0 ? `, +${extra} more` : '');
}

function uniqueNames(names: string[]): string[] {
  return names.filter((name, index, all) => all.indexOf(name) === index);
}

export type ServiceDeleteImpact = {
  // Services that depend directly on this one and will lose an upstream link.
  directDependents: string[];
  // Transitive blast radius (everything that degrades if this service is down).
  downstream: string[];
  confirmMessage: string;
};

// Deleting a service CASCADES its checks and every dependency row it touches, so
// each direct dependent silently loses an upstream. Surface that first.
export function serviceDeleteImpact(serviceId: number, dependencies: Dependency[], blastRadius: BlastRadius[]): ServiceDeleteImpact {
  const directDependents = uniqueNames(
    dependencies.filter(dep => dep.depends_on_service_id === serviceId).map(dep => dep.service_name)
  );
  const downstream = serviceDownstreamImpact(blastRadius, serviceId).affectedServices;

  const base = 'Delete this service and its checks?';
  if (directDependents.length === 0) return { directDependents, downstream, confirmMessage: base };

  const label = directDependents.length === 1 ? '1 service depends' : `${directDependents.length} services depend`;
  const lines = [base, '', `Warning: ${label} on it (${summarizeNames(directDependents)}). Those dependency links will be removed.`];
  if (downstream.length > directDependents.length) {
    lines.push(`Up to ${downstream.length} services sit downstream in its blast radius.`);
  }
  return { directDependents, downstream, confirmMessage: lines.join('\n') };
}

export type HostDeleteImpact = {
  // Services linked here that will be unlinked (they survive, host_id -> null).
  linkedServices: string[];
  // Child devices that will be detached to top level (parent_host_id -> null).
  childDevices: string[];
  confirmMessage: string;
};

// Deleting a host SET NULLs its services' host_id and its children's parent, so
// nothing is destroyed but links are lost. Warn about the scope of that unlink.
export function hostDeleteImpact(hostId: number, hosts: Host[], services: Service[]): HostDeleteImpact {
  const linkedServices = services.filter(service => service.host_id === hostId).map(service => service.name);
  const childDevices = hosts.filter(host => host.parent_host_id === hostId).map(host => host.name);

  const base = 'Delete this device? Linked services will remain but lose their device link.';
  if (linkedServices.length === 0 && childDevices.length === 0) {
    return { linkedServices, childDevices, confirmMessage: base };
  }
  const lines = [base, ''];
  if (linkedServices.length > 0) {
    const label = linkedServices.length === 1 ? '1 service is' : `${linkedServices.length} services are`;
    lines.push(`${label} linked here and will be unlinked (${summarizeNames(linkedServices)}).`);
  }
  if (childDevices.length > 0) {
    const label = childDevices.length === 1 ? '1 child device' : `${childDevices.length} child devices`;
    lines.push(`${label} will be detached to top level (${summarizeNames(childDevices)}).`);
  }
  return { linkedServices, childDevices, confirmMessage: lines.join('\n') };
}
