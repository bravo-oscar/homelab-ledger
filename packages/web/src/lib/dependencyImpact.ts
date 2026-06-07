import type { BlastRadius, Dependency, RecoveryPoint, Service } from '../types.js';

export type DownstreamImpact = { affectedCount: number; affectedServices: string[] };

// Transitive "what breaks if this dies" for a single service, read from the
// blast-radius rollup the API already computes. Services with no dependents do
// not appear in blastRadius, so they correctly report zero impact.
export function serviceDownstreamImpact(blastRadius: BlastRadius[], serviceId: number): DownstreamImpact {
  const row = blastRadius.find(item => item.service_id === serviceId);
  if (!row) return { affectedCount: 0, affectedServices: [] };
  const affectedServices = (row.affected_services ?? '').split(',').map(name => name.trim()).filter(Boolean);
  return { affectedCount: row.affected_count, affectedServices };
}

export type RestoreReadiness = 'ready' | 'stale' | 'missing';

export type RestoreStep = {
  service_id: number;
  service_name: string;
  readiness: RestoreReadiness;
  detail: string;
};

export type RestoreOrder = { steps: RestoreStep[]; hasCycle: boolean };

function recoveryReadiness(recoveryPoints: RecoveryPoint[], serviceId: number): { readiness: RestoreReadiness; detail: string } {
  const points = recoveryPoints.filter(point => point.service_id === serviceId);
  if (points.length === 0) return { readiness: 'missing', detail: 'No recovery point recorded.' };
  const fresh = points.find(point => (point.freshness_status || point.status) === 'available');
  if (fresh) return { readiness: 'ready', detail: `${fresh.label} verified ${fresh.verified_at || 'unknown'}` };
  const latest = points[0];
  return { readiness: 'stale', detail: `${latest.label} is ${latest.freshness_status || latest.status}` };
}

// Dependency-ordered restore steps for a service: restore the deepest upstream
// dependencies first, the target service last. Uses Kahn-style peeling limited
// to the target plus its transitive upstreams, with a cycle guard so a circular
// dependency degrades gracefully instead of looping forever.
export function restoreOrder(serviceId: number, dependencies: Dependency[], services: Service[], recoveryPoints: RecoveryPoint[]): RestoreOrder {
  const nameById = new Map(services.map(service => [service.id, service.name]));
  // upstreams.get(x) = services x directly depends on.
  const upstreams = new Map<number, Set<number>>();
  for (const dep of dependencies) {
    if (!upstreams.has(dep.service_id)) upstreams.set(dep.service_id, new Set());
    upstreams.get(dep.service_id)!.add(dep.depends_on_service_id);
  }

  // Collect the target and everything it transitively depends on.
  const inScope = new Set<number>();
  const stack = [serviceId];
  while (stack.length) {
    const current = stack.pop()!;
    if (inScope.has(current)) continue;
    inScope.add(current);
    for (const up of upstreams.get(current) ?? []) stack.push(up);
  }

  const remaining = new Set(inScope);
  const ordered: number[] = [];
  let hasCycle = false;
  while (remaining.size) {
    // A node is ready to restore once all its in-scope upstreams are restored.
    const ready = [...remaining].filter(id => [...(upstreams.get(id) ?? [])].every(up => !remaining.has(up) || !inScope.has(up)));
    if (ready.length === 0) {
      // Cycle: nothing has all upstreams satisfied. Emit the rest in stable id order.
      hasCycle = true;
      ordered.push(...[...remaining].sort((a, b) => a - b));
      break;
    }
    ready.sort((a, b) => a - b);
    for (const id of ready) {
      ordered.push(id);
      remaining.delete(id);
    }
  }

  const steps = ordered.map(id => {
    const { readiness, detail } = recoveryReadiness(recoveryPoints, id);
    return { service_id: id, service_name: nameById.get(id) ?? `Service ${id}`, readiness, detail };
  });
  return { steps, hasCycle };
}
