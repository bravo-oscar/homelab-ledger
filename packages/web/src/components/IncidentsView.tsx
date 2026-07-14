import { useState, type FormEvent } from 'react';
import { When } from './When.js';
import { jsonFetch } from '../lib/api.js';
import { serviceDownstreamImpact } from '../lib/dependencyImpact.js';
import { statusClass } from '../lib/ledgerUi.js';
import { toastError } from '../lib/toast.js';
import type { BlastRadius, Incident, MaintenanceWindow, Service } from '../types.js';

const PAGE_SIZE = 50;

type IncidentsViewProps = {
  incidents: Incident[];
  incidentFilter: string;
  adminControls: boolean;
  blastRadius: BlastRadius[];
  services: Service[];
  maintenanceWindows: MaintenanceWindow[];
  busy: string | null;
  onIncidentFilterChange: (filter: string) => void;
  onResolveIncident: (incidentId: number) => void;
  onAcknowledgeIncident: (incidentId: number) => void;
  onCreateMaintenanceWindow: (window: { service_id: number | null; label: string; duration_minutes: number }) => void;
  onDeleteMaintenanceWindow: (windowId: number) => void;
};

export function IncidentsView({ incidents, incidentFilter, adminControls, blastRadius, services, maintenanceWindows, busy, onIncidentFilterChange, onResolveIncident, onAcknowledgeIncident, onCreateMaintenanceWindow, onDeleteMaintenanceWindow }: IncidentsViewProps) {
  const [windowServiceId, setWindowServiceId] = useState('');
  const [windowLabel, setWindowLabel] = useState('');
  const [windowMinutes, setWindowMinutes] = useState('60');
  const [query, setQuery] = useState('');
  // Older pages fetched past the store's first page; deduped because the
  // first page refreshes on its own and rows can shift between offsets.
  const [older, setOlder] = useState<Incident[]>([]);
  const [hasMore, setHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const combined = [...incidents, ...older.filter(item => !incidents.some(existing => existing.id === item.id))];
  const moreLikely = hasMore ?? incidents.length >= PAGE_SIZE;

  async function loadOlder() {
    setLoadingOlder(true);
    try {
      const page = await jsonFetch<Incident[]>(`/api/incidents?limit=${PAGE_SIZE}&offset=${combined.length}`);
      setOlder(current => [...current, ...page.filter(item => !current.some(existing => existing.id === item.id) && !incidents.some(existing => existing.id === item.id))]);
      setHasMore(page.length === PAGE_SIZE);
    } catch (error) {
      toastError(error, 'Failed to load older incidents');
    } finally {
      setLoadingOlder(false);
    }
  }

  const trimmedQuery = query.trim().toLowerCase();
  const visibleIncidents = combined.filter(incident =>
    (incidentFilter === 'all' || incident.status === incidentFilter)
    && (trimmedQuery === '' || [incident.title, incident.service_name ?? '', incident.notes].some(value => value.toLowerCase().includes(trimmedQuery)))
  );

  function submitWindow(event: FormEvent) {
    event.preventDefault();
    onCreateMaintenanceWindow({ service_id: windowServiceId ? Number(windowServiceId) : null, label: windowLabel, duration_minutes: Number(windowMinutes) || 60 });
    setWindowLabel('');
  }

  return <>
  {adminControls && <section className="panel">
    <div className="panelHeader"><h2>Maintenance Windows</h2><span>{maintenanceWindows.filter(window => window.active === 1).length} active</span></div>
    <p className="muted">During an active window, incidents still open and resolve for the record, but nothing is notified. Leave the service blank to quiet everything (host reboots, network work).</p>
    <form className="form" onSubmit={submitWindow}>
      <div className="row">
        <select aria-label="Service for maintenance window" value={windowServiceId} onChange={event => setWindowServiceId(event.target.value)}><option value="">All services (global)</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select>
        <input aria-label="Maintenance window label" placeholder="Label, e.g. Proxmox kernel update" value={windowLabel} onChange={event => setWindowLabel(event.target.value)} />
        <input aria-label="Maintenance window minutes" type="number" min="1" max="10080" placeholder="Minutes" value={windowMinutes} onChange={event => setWindowMinutes(event.target.value)} />
        <button disabled={busy === 'maintenance-create'}>{busy === 'maintenance-create' ? 'Starting...' : 'Start window'}</button>
      </div>
    </form>
    <div className="checkList">{maintenanceWindows.map(window => <article className="checkCard" key={window.id}><div><div className="cardTitle"><strong>{window.service_name ?? 'All services'}</strong>{window.active === 1 ? <span className={statusClass('degraded')}>active</span> : <span className="muted">ended</span>}</div><span>{window.label || 'Maintenance'} · ends <When value={window.ends_at} /></span></div><div className="manageActions"><button className="danger small" disabled={busy === `maintenance-${window.id}`} onClick={() => onDeleteMaintenanceWindow(window.id)}>End / delete</button></div></article>)}{maintenanceWindows.length === 0 && <p className="muted">No recent maintenance windows.</p>}</div>
  </section>}
  <section className="panel"><div className="panelHeader"><h2>Incident Tickets</h2><span>{combined.filter(incident => incident.status === 'open').length} open</span></div><div className="incidentFilters"><button className={incidentFilter === 'open' ? 'activeTab small' : 'secondary small'} onClick={() => onIncidentFilterChange('open')}>Open</button><button className={incidentFilter === 'resolved' ? 'activeTab small' : 'secondary small'} onClick={() => onIncidentFilterChange('resolved')}>Resolved</button><button className={incidentFilter === 'all' ? 'activeTab small' : 'secondary small'} onClick={() => onIncidentFilterChange('all')}>All</button><input className="listSearch" aria-label="Search incidents" placeholder="Search title, service, notes..." value={query} onChange={event => setQuery(event.target.value)} /></div><div className="ticketList">{visibleIncidents.map(incident => <article className="ticket" key={incident.id}><div className="ticketTop"><div><span className="ticketId">HL-{String(incident.id).padStart(4, '0')}</span><h3>{incident.title}</h3></div><span className={statusClass(incident.status)}>{incident.status}</span></div><div className="ticketMeta"><span>{incident.service_name ?? 'Unknown service'}</span><span>{incident.severity}</span><span>Opened <When value={incident.opened_at} /></span>{incident.resolved_at && <span>Resolved <When value={incident.resolved_at} /></span>}{incident.root_incident_id && <span className="suppressedBadge">↳ downstream of {incident.root_service_name ?? `HL-${String(incident.root_incident_id).padStart(4, '0')}`} (suppressed)</span>}{incident.acknowledged_at && incident.status === 'open' && <span className="ackBadge">✓ acknowledged <When value={incident.acknowledged_at} /></span>}</div>{incident.notes && <p>{incident.notes}</p>}{(() => { const impact = incident.service_id ? serviceDownstreamImpact(blastRadius, incident.service_id) : null; return impact && impact.affectedCount > 0 ? <p className="blastHint"><strong>Blast radius:</strong> {impact.affectedCount} downstream service{impact.affectedCount === 1 ? '' : 's'} at risk — {impact.affectedServices.join(', ')}</p> : null; })()}{adminControls && <div className="ticketActions">{incident.status === 'open' && !incident.acknowledged_at && <button className="secondary small" onClick={() => onAcknowledgeIncident(incident.id)}>Acknowledge</button>}{incident.status === 'open' && <button className="small" onClick={() => onResolveIncident(incident.id)}>Resolve ticket</button>}</div>}</article>)}{visibleIncidents.length === 0 && <p className="muted">No incidents in this view.</p>}</div>{moreLikely && <div className="formActions"><button className="secondary small" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? 'Loading...' : 'Load older incidents'}</button></div>}</section>
  </>;
}
