import { statusClass } from '../lib/ledgerUi.js';
import type { Incident } from '../types.js';

type IncidentsViewProps = {
  incidents: Incident[];
  visibleIncidents: Incident[];
  incidentFilter: string;
  adminControls: boolean;
  onIncidentFilterChange: (filter: string) => void;
  onResolveIncident: (incidentId: number) => void;
};

export function IncidentsView({ incidents, visibleIncidents, incidentFilter, adminControls, onIncidentFilterChange, onResolveIncident }: IncidentsViewProps) {
  return <section className="panel"><div className="panelHeader"><h2>Incident Tickets</h2><span>{incidents.filter(i => i.status === 'open').length} open</span></div><div className="incidentFilters"><button className={incidentFilter === 'open' ? 'activeTab small' : 'secondary small'} onClick={() => onIncidentFilterChange('open')}>Open</button><button className={incidentFilter === 'resolved' ? 'activeTab small' : 'secondary small'} onClick={() => onIncidentFilterChange('resolved')}>Resolved</button><button className={incidentFilter === 'all' ? 'activeTab small' : 'secondary small'} onClick={() => onIncidentFilterChange('all')}>All</button></div><div className="ticketList">{visibleIncidents.map(incident => <article className="ticket" key={incident.id}><div className="ticketTop"><div><span className="ticketId">HL-{String(incident.id).padStart(4, '0')}</span><h3>{incident.title}</h3></div><span className={statusClass(incident.status)}>{incident.status}</span></div><div className="ticketMeta"><span>{incident.service_name ?? 'Unknown service'}</span><span>{incident.severity}</span><span>Opened {incident.opened_at}</span>{incident.resolved_at && <span>Resolved {incident.resolved_at}</span>}</div>{incident.notes && <p>{incident.notes}</p>}{adminControls && <div className="ticketActions">{incident.status === 'open' && <button className="small" onClick={() => onResolveIncident(incident.id)}>Resolve ticket</button>}</div>}</article>)}{visibleIncidents.length === 0 && <p className="muted">No incidents in this view.</p>}</div></section>;
}
