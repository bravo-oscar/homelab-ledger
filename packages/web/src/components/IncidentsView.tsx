import { serviceDownstreamImpact } from '../lib/dependencyImpact.js';
import { statusClass } from '../lib/ledgerUi.js';
import type { BlastRadius, Incident } from '../types.js';

type IncidentsViewProps = {
  incidents: Incident[];
  visibleIncidents: Incident[];
  incidentFilter: string;
  adminControls: boolean;
  blastRadius: BlastRadius[];
  onIncidentFilterChange: (filter: string) => void;
  onResolveIncident: (incidentId: number) => void;
};

export function IncidentsView({ incidents, visibleIncidents, incidentFilter, adminControls, blastRadius, onIncidentFilterChange, onResolveIncident }: IncidentsViewProps) {
  return <section className="panel"><div className="panelHeader"><h2>Incident Tickets</h2><span>{incidents.filter(i => i.status === 'open').length} open</span></div><div className="incidentFilters"><button className={incidentFilter === 'open' ? 'activeTab small' : 'secondary small'} onClick={() => onIncidentFilterChange('open')}>Open</button><button className={incidentFilter === 'resolved' ? 'activeTab small' : 'secondary small'} onClick={() => onIncidentFilterChange('resolved')}>Resolved</button><button className={incidentFilter === 'all' ? 'activeTab small' : 'secondary small'} onClick={() => onIncidentFilterChange('all')}>All</button></div><div className="ticketList">{visibleIncidents.map(incident => <article className="ticket" key={incident.id}><div className="ticketTop"><div><span className="ticketId">HL-{String(incident.id).padStart(4, '0')}</span><h3>{incident.title}</h3></div><span className={statusClass(incident.status)}>{incident.status}</span></div><div className="ticketMeta"><span>{incident.service_name ?? 'Unknown service'}</span><span>{incident.severity}</span><span>Opened {incident.opened_at}</span>{incident.resolved_at && <span>Resolved {incident.resolved_at}</span>}{incident.root_incident_id && <span className="suppressedBadge">↳ downstream of {incident.root_service_name ?? `HL-${String(incident.root_incident_id).padStart(4, '0')}`} (suppressed)</span>}</div>{incident.notes && <p>{incident.notes}</p>}{(() => { const impact = incident.service_id ? serviceDownstreamImpact(blastRadius, incident.service_id) : null; return impact && impact.affectedCount > 0 ? <p className="blastHint"><strong>Blast radius:</strong> {impact.affectedCount} downstream service{impact.affectedCount === 1 ? '' : 's'} at risk — {impact.affectedServices.join(', ')}</p> : null; })()}{adminControls && <div className="ticketActions">{incident.status === 'open' && <button className="small" onClick={() => onResolveIncident(incident.id)}>Resolve ticket</button>}</div>}</article>)}{visibleIncidents.length === 0 && <p className="muted">No incidents in this view.</p>}</div></section>;
}
