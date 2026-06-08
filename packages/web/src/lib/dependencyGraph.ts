import type { Dependency, Service } from '../types.js';

export type GraphNode = { id: number; name: string; status: string; layer: number; x: number; y: number; w: number; h: number };
// from = upstream dependency (fails first), to = downstream dependent (breaks next).
export type GraphEdge = { from: number; to: number };
export type DependencyGraph = { nodes: GraphNode[]; edges: GraphEdge[]; width: number; height: number; hasCycle: boolean };

export type GraphLayoutOptions = { nodeWidth?: number; nodeHeight?: number; hGap?: number; vGap?: number; margin?: number };

const DEFAULTS = { nodeWidth: 152, nodeHeight: 46, hGap: 72, vGap: 22, margin: 22 };

// Layered layout for service dependencies. A node's layer is its longest
// "depends on" chain, so foundations (nothing to depend on) sit on the left and
// the services that rely on them fan out to the right. Edges point in the
// direction failure propagates: upstream dependency -> downstream dependent.
export function buildDependencyGraph(services: Service[], dependencies: Dependency[], options: GraphLayoutOptions = {}): DependencyGraph {
  const { nodeWidth, nodeHeight, hGap, vGap, margin } = { ...DEFAULTS, ...options };
  const nameById = new Map(services.map(service => [service.id, service]));

  // Only graph services that participate in at least one dependency edge.
  const involved = new Set<number>();
  const upstreams = new Map<number, Set<number>>();
  for (const dep of dependencies) {
    if (!nameById.has(dep.service_id) || !nameById.has(dep.depends_on_service_id)) continue;
    involved.add(dep.service_id);
    involved.add(dep.depends_on_service_id);
    if (!upstreams.has(dep.service_id)) upstreams.set(dep.service_id, new Set());
    upstreams.get(dep.service_id)!.add(dep.depends_on_service_id);
  }

  let hasCycle = false;
  const layerCache = new Map<number, number>();
  function layerOf(id: number, path: Set<number>): number {
    const cached = layerCache.get(id);
    if (cached !== undefined) return cached;
    if (path.has(id)) { hasCycle = true; return 0; }
    path.add(id);
    let layer = 0;
    for (const up of upstreams.get(id) ?? []) layer = Math.max(layer, layerOf(up, path) + 1);
    path.delete(id);
    layerCache.set(id, layer);
    return layer;
  }

  const ids = [...involved];
  const layerByNode = new Map(ids.map(id => [id, layerOf(id, new Set())]));
  const maxLayer = ids.reduce((max, id) => Math.max(max, layerByNode.get(id)!), 0);

  // Bucket nodes per layer, stable-sorted by name for deterministic output.
  const columns: number[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const id of ids) columns[layerByNode.get(id)!].push(id);
  for (const column of columns) column.sort((a, b) => (nameById.get(a)!.name).localeCompare(nameById.get(b)!.name));

  const maxColumnSize = columns.reduce((max, column) => Math.max(max, column.length), 0);
  const rowStride = nodeHeight + vGap;
  const colStride = nodeWidth + hGap;

  const nodes: GraphNode[] = [];
  columns.forEach((column, layer) => {
    const columnTop = margin + ((maxColumnSize - column.length) * rowStride) / 2;
    column.forEach((id, index) => {
      const service = nameById.get(id)!;
      nodes.push({ id, name: service.name, status: service.status, layer, x: margin + layer * colStride, y: columnTop + index * rowStride, w: nodeWidth, h: nodeHeight });
    });
  });

  const edges: GraphEdge[] = [];
  for (const [dependentId, ups] of upstreams) {
    for (const upstreamId of ups) edges.push({ from: upstreamId, to: dependentId });
  }

  const width = margin * 2 + (maxLayer + 1) * colStride - hGap;
  const height = margin * 2 + Math.max(maxColumnSize, 1) * rowStride - vGap;
  return { nodes, edges, width: Math.max(width, margin * 2), height: Math.max(height, margin * 2), hasCycle };
}
