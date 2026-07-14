import type { ReviewTicketGroup } from '../lib/dashboardSelectors.js';
import type { Service } from '../types.js';

type ReviewQueueProps = {
  groups: ReviewTicketGroup[];
  unconfiguredCount: number;
  adminControls: boolean;
  onOpenService: (serviceId: number) => void;
  onEditService: (service: Service) => void;
};

export function ReviewQueue({ groups, unconfiguredCount, adminControls, onOpenService, onEditService }: ReviewQueueProps) {
  const totalTickets = groups.reduce((sum, group) => sum + group.items.length, 0);
  const hottestGroup = [...groups].sort((a, b) => b.items.length - a.items.length)[0];
  return <section className="panel">
    <div className="panelHeader"><h2>Tickets / Review Queue</h2><span>{unconfiguredCount} services need configuration</span></div>
    <p className="muted">Tickets are grouped by what kind of operator decision is needed. Open to inspect, flip on Admin controls to fix the source fields.</p>
    <div className="summaryCards"><article><span>Total tickets</span><strong>{totalTickets}</strong><p>Decision points across health, routes, TLS, and recovery docs.</p></article><article><span>Hottest lane</span><strong>{hottestGroup?.label ?? 'clear'}</strong><p>{hottestGroup?.items.length ?? 0} item{hottestGroup?.items.length === 1 ? '' : 's'} need attention here.</p></article><article><span>Mode</span><strong>{adminControls ? 'editable' : 'review'}</strong><p>{adminControls ? 'Edit source is available.' : 'Read-only until Admin controls are enabled.'}</p></article></div>
    <div className="ticketGroupGrid">{groups.map(group => <div className="ticketGroup" key={group.label}>
      <h3>{group.label}</h3>
      <span>{group.items.length} item{group.items.length === 1 ? '' : 's'}</span>
      {group.items.slice(0, 6).map(item => <div className="ticketMiniRow" key={`${group.label}-${item.service.id}-${item.issue}`}><button className="ticketMini clickable" onClick={() => onOpenService(item.service.id)}><strong>{item.service.name}</strong><p>{item.issue}</p></button>{adminControls && <button className="secondary small" onClick={() => onEditService(item.service)}>Edit</button>}</div>)}
      {group.items.length === 0 && <p className="muted">Clear.</p>}
    </div>)}</div>
  </section>;
}
