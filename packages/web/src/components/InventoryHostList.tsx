import { daysUntil } from '../lib/dates.js';
import { pressable } from '../lib/interactive.js';
import { hostHealth, statusClass } from '../lib/ledgerUi.js';
import type { Host, Service } from '../types.js';

type InventoryHostListProps = {
  hosts: Host[];
  allHosts: Host[];
  services: Service[];
  selectedHostId: number | null;
  adminControls: boolean;
  busy: string | null;
  loading?: boolean;
  filtersActive: boolean;
  onShowHost: (hostId: number | null) => void;
  onShowService: (serviceId: number) => void;
  onAddServiceForHost: (host: Host) => void;
  onEditHost: (host: Host) => void;
  onDeleteHost: (hostId: number) => void;
  onClearFilters: () => void;
  onAddDevice: () => void;
  onSearchTag: (tag: string) => void;
};

function splitTags(tags: string | undefined) {
  return (tags ?? '').split(',').map(tag => tag.trim()).filter(Boolean);
}

export function InventoryHostList({ hosts, allHosts, services, selectedHostId, adminControls, busy, loading, filtersActive, onShowHost, onShowService, onAddServiceForHost, onEditHost, onDeleteHost, onClearFilters, onAddDevice, onSearchTag }: InventoryHostListProps) {
  if (loading && hosts.length === 0) {
    return <section className="panel">
      <div className="panelHeader"><h2>Devices</h2><span className="muted">loading…</span></div>
      <div className="skeletonList" aria-hidden="true">{[0, 1, 2].map(index => <div className="skeletonRow" key={index} />)}</div>
    </section>;
  }
  return <section className="panel">
    <div className="panelHeader"><h2>Devices</h2><span>{hosts.length}/{allHosts.length} shown</span></div>
    <div className="hostList">{hosts.map(host => {
      const health = hostHealth(host, services);
      const linkedServices = services.filter(service => service.host_id === host.id);
      const tags = splitTags(host.tags);
      const warrantyDays = daysUntil(host.warranty_expires_at);
      return <article className={`mini hostCard clickableCard ${selectedHostId === host.id ? 'selectedCard' : ''}`} key={host.id} onClick={() => onShowHost(host.id)} {...pressable(() => onShowHost(host.id))} aria-label={`Focus device ${host.name}`}>
        <div>
          <div className="cardTitle"><strong>{host.name}</strong><span className={statusClass(health.status)}>{health.status}</span>{warrantyDays !== null && warrantyDays <= 60 && <span className={warrantyDays < 0 ? 'transport http' : 'transport tlsWarn'}>{warrantyDays < 0 ? `warranty expired ${Math.abs(warrantyDays)}d ago` : `warranty ends in ${warrantyDays}d`}</span>}</div>
          <span>{host.kind} · {host.hostname || host.ip_address || 'no address'} · {host.criticality}</span>
          {host.parent_host_name && <span>Runs on / depends on {host.parent_host_name}</span>}
          {(host.interfaces?.length ?? 0) > 0 && <div className="interfaceChips">{host.interfaces!.map(iface => <span key={iface.id}>{iface.ip_address}{iface.vlan ? ` · ${iface.vlan}` : ''}{iface.role ? ` · ${iface.role}` : ''}</span>)}</div>}
          <span>{health.label}</span>
          {tags.length > 0 && <div className="serviceChips">{tags.map(tag => <button key={tag} className="tagChip" onClick={(event) => { event.stopPropagation(); onSearchTag(tag); }}>#{tag}</button>)}</div>}
          {linkedServices.length > 0 ? <div className="serviceChips">{linkedServices.map(service => <button key={service.id} className={statusClass(service.status)} onClick={(event) => { event.stopPropagation(); onShowService(service.id); }}>{service.name}</button>)}</div> : adminControls ? <div className="serviceChips"><button className="secondary small" onClick={(event) => { event.stopPropagation(); onAddServiceForHost(host); }}>Add first service</button></div> : null}
          {host.notes && <p>{host.notes}</p>}
          {adminControls && <div className="manageActions inlineManage"><button className="secondary small" onClick={(event) => { event.stopPropagation(); onEditHost(host); }}>Edit device</button><button className="secondary small" onClick={(event) => { event.stopPropagation(); onAddServiceForHost(host); }}>Add service</button></div>}
        </div>
        {adminControls && <details className="dangerZone" onClick={event => event.stopPropagation()}><summary>Danger</summary><div className="manageActions"><button className="danger small" disabled={busy === `host-${host.id}`} onClick={() => onDeleteHost(host.id)}>Delete device</button></div></details>}
      </article>;
    })}
    {hosts.length === 0 && <div className="emptyState"><strong>No devices match this view.</strong><p>Clear filters or add the missing box to the ledger.</p><div className="formActions">{filtersActive && <button type="button" className="secondary small" onClick={onClearFilters}>Clear filters</button>}{adminControls && <button type="button" className="small" onClick={onAddDevice}>Add device</button>}</div></div>}
    </div>
  </section>;
}
