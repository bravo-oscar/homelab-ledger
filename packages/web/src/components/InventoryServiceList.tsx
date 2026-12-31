import { When } from './When.js';
import { pressable } from '../lib/interactive.js';
import { certExpiryBadge, docsBadge, statusClass, transportBadge } from '../lib/ledgerUi.js';
import type { CheckResult, Service } from '../types.js';

type InventoryServiceListProps = {
  services: Service[];
  allServices: Service[];
  selectedServiceId: number | null;
  histories: Record<number, CheckResult[]>;
  adminControls: boolean;
  busy: string | null;
  loading?: boolean;
  filtersActive: boolean;
  onShowService: (serviceId: number) => void;
  onLoadHistory: (serviceId: number) => void;
  onEditService: (service: Service) => void;
  onDeleteService: (serviceId: number) => void;
  onClearFilters: () => void;
  onAddService: () => void;
  onSearchTag: (tag: string) => void;
};

function splitTags(tags: string | undefined) {
  return (tags ?? '').split(',').map(tag => tag.trim()).filter(Boolean);
}

export function InventoryServiceList({ services, allServices, selectedServiceId, histories, adminControls, busy, loading, filtersActive, onShowService, onLoadHistory, onEditService, onDeleteService, onClearFilters, onAddService, onSearchTag }: InventoryServiceListProps) {
  if (loading && services.length === 0) {
    return <section className="panel">
      <div className="panelHeader"><h2>Services</h2><span className="muted">loading…</span></div>
      <div className="skeletonList" aria-hidden="true">{[0, 1, 2, 3].map(index => <div className="skeletonRow" key={index} />)}</div>
    </section>;
  }
  return <section className="panel">
    <div className="panelHeader"><h2>Services</h2><span>{services.length}/{allServices.length} shown</span></div>
    <div className="serviceGrid">{services.map(service => {
      const badge = transportBadge(service);
      const certBadge = certExpiryBadge(service);
      const docs = docsBadge(service);
      const tags = splitTags(service.tags);
      return <article className={`service clickableCard ${selectedServiceId === service.id ? 'selectedCard' : ''}`} key={service.id} onClick={() => onShowService(service.id)} {...pressable(() => onShowService(service.id))} aria-label={`Focus service ${service.name}`}>
        <div className="serviceTop"><div><h3>{service.name}</h3><p>{service.host_name ?? 'No device'} · {service.kind}</p></div><span className={statusClass(service.status)}>{service.status}</span></div>
        <div className="badgeRow">{badge && <span className={badge.className}>{badge.label}</span>}{certBadge && <span className={certBadge.className}>{certBadge.label}</span>}<span className={docs.className}>{docs.label}</span></div>
        {tags.length > 0 && <div className="serviceChips">{tags.map(tag => <button key={tag} className="tagChip" onClick={(event) => { event.stopPropagation(); onSearchTag(tag); }}>#{tag}</button>)}</div>}
        {service.desired_hostname && <p className="routeIntent">Intent: {service.desired_hostname} · {service.exposure} · {service.proxy_mode} · {service.tls_mode}</p>}
        {service.url && <a href={service.url} target="_blank" rel="noreferrer" onClick={event => event.stopPropagation()}>{service.url}</a>}
        {service.last_check_message && <p className="checkMessage">{service.last_check_message}</p>}
        <dl><div><dt>Criticality</dt><dd>{service.criticality}</dd></div><div><dt>Backup</dt><dd>{service.backup_policy || 'Not documented yet'}</dd></div><div><dt>Backup method</dt><dd>{service.backup_method || 'Not documented yet'}</dd></div><div><dt>Snapshot/config policy</dt><dd>{service.snapshot_policy || 'Not documented yet'}</dd></div><div><dt>Rollback</dt><dd>{service.rollback_plan || 'Not documented yet'}</dd></div><div><dt>Runbook</dt><dd>{service.runbook || 'Not documented yet'}</dd></div></dl>
        <details className="historyZone" onClick={event => event.stopPropagation()}><summary>Check history</summary><button className="secondary small" disabled={busy === `history-${service.id}`} onClick={() => onLoadHistory(service.id)}>{busy === `history-${service.id}` ? 'Loading...' : 'Load latest'}</button>{histories[service.id]?.length ? <ol className="historyList">{histories[service.id].map(result => <li key={result.id}><span className={statusClass(result.status)}>{result.status}</span><span><When value={result.checked_at} /></span><span>{result.latency_ms ?? '-'}ms</span><p>{result.message}</p></li>)}</ol> : <p className="muted">No history loaded.</p>}</details>
        {adminControls && <details className="dangerZone" onClick={event => event.stopPropagation()}><summary>Manage</summary><div className="manageActions"><button className="secondary small" onClick={() => onEditService(service)}>Edit service</button><button className="danger small" disabled={busy === `service-${service.id}`} onClick={() => onDeleteService(service.id)}>Delete service</button></div></details>}
      </article>;
    })}
    {services.length === 0 && <div className="emptyState"><strong>No services match this view.</strong><p>Clear filters, pick a different device, or add the service you expected to see.</p><div className="formActions">{filtersActive && <button type="button" className="secondary small" onClick={onClearFilters}>Clear filters</button>}{adminControls && <button type="button" className="small" onClick={onAddService}>Add service</button>}</div></div>}
    </div>
  </section>;
}
