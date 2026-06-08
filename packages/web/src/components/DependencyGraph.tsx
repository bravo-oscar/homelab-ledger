import { useMemo } from 'react';
import { buildDependencyGraph } from '../lib/dependencyGraph.js';
import type { Dependency, Service } from '../types.js';

type DependencyGraphProps = {
  services: Service[];
  dependencies: Dependency[];
  selectedServiceId: number | null;
  onShowService: (serviceId: number) => void;
};

const STATUS_COLOR: Record<string, string> = { healthy: '#79ffa8', up: '#79ffa8', down: '#ff6868', failed: '#ff6868', degraded: '#ffce64' };
function statusColor(status: string) { return STATUS_COLOR[status] ?? '#9fb4d8'; }

export function DependencyGraph({ services, dependencies, selectedServiceId, onShowService }: DependencyGraphProps) {
  const graph = useMemo(() => buildDependencyGraph(services, dependencies), [services, dependencies]);
  const nodeById = useMemo(() => new Map(graph.nodes.map(node => [node.id, node])), [graph]);

  if (graph.nodes.length === 0) {
    return <section className="panel"><div className="panelHeader"><h2>Dependency Graph</h2></div><p className="muted">No dependency edges to graph yet. Map service dependencies or apply the starter pack to see the failure-propagation map.</p></section>;
  }

  // A node/edge is "related" when it touches the selected service, so selecting
  // a node spotlights its failure chain and dims everything else.
  const related = new Set<number>();
  if (selectedServiceId !== null && nodeById.has(selectedServiceId)) {
    related.add(selectedServiceId);
    for (const edge of graph.edges) {
      if (edge.from === selectedServiceId) related.add(edge.to);
      if (edge.to === selectedServiceId) related.add(edge.from);
    }
  }
  const hasSelection = related.size > 0;
  const edgeActive = (from: number, to: number) => !hasSelection || from === selectedServiceId || to === selectedServiceId;

  return <section className="panel">
    <div className="panelHeader"><h2>Dependency Graph</h2><span>{graph.nodes.length} services · {graph.edges.length} links</span></div>
    <p className="muted">Foundations on the left, the services that rely on them to the right. Arrows point the way failure spreads — follow an arrow to see what breaks next.{graph.hasCycle && ' Heads up: a dependency cycle is present, so layering is best-effort.'}</p>
    <div className="graphScroll">
      <svg className="depGraph" viewBox={`0 0 ${graph.width} ${graph.height}`} width={graph.width} height={graph.height} role="img" aria-label="Service dependency graph">
        <defs>
          <marker id="depArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#6f8bbd" /></marker>
          <marker id="depArrowActive" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#8dc8ff" /></marker>
        </defs>
        {graph.edges.map(edge => {
          const from = nodeById.get(edge.from); const to = nodeById.get(edge.to);
          if (!from || !to) return null;
          const x1 = from.x + from.w; const y1 = from.y + from.h / 2;
          const x2 = to.x; const y2 = to.y + to.h / 2;
          const midX = (x1 + x2) / 2;
          const active = edgeActive(edge.from, edge.to);
          return <path key={`${edge.from}-${edge.to}`} className={active ? 'depEdge active' : 'depEdge'} d={`M${x1},${y1} C${midX},${y1} ${midX},${y2} ${x2},${y2}`} markerEnd={`url(#${active ? 'depArrowActive' : 'depArrow'})`} />;
        })}
        {graph.nodes.map(node => {
          const dim = hasSelection && !related.has(node.id);
          const selected = node.id === selectedServiceId;
          return <g key={node.id} className={`depNode${dim ? ' dim' : ''}${selected ? ' selected' : ''}`} transform={`translate(${node.x}, ${node.y})`} onClick={() => onShowService(node.id)} role="button" aria-label={`${node.name} (${node.status})`}>
            <rect width={node.w} height={node.h} rx="12" />
            <circle cx="15" cy={node.h / 2} r="5" fill={statusColor(node.status)} />
            <text x="28" y={node.h / 2} dominantBaseline="middle">{node.name.length > 18 ? `${node.name.slice(0, 17)}…` : node.name}</text>
          </g>;
        })}
      </svg>
    </div>
  </section>;
}
