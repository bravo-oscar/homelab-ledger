import { useState } from 'react';
import { When } from './When.js';
import { statusClass } from '../lib/ledgerUi.js';
import type { DockerContainersResponse } from '../types.js';

type ContainersViewProps = {
  docker: DockerContainersResponse | null;
  busy: string | null;
  onSync: () => void;
  onShowHost: (hostId: number) => void;
};

function containerStatus(state: string) {
  if (state === 'running') return 'healthy';
  if (state === 'restarting') return 'down';
  if (state === 'exited' || state === 'dead') return 'degraded';
  return 'unknown';
}

export function ContainersView({ docker, busy, onSync, onShowHost }: ContainersViewProps) {
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState('all');
  const [updatesOnly, setUpdatesOnly] = useState(false);

  const containers = docker?.containers ?? [];
  const updates = containers.filter(container => container.update_available === 1);
  const trimmedQuery = query.trim().toLowerCase();
  const filtered = containers.filter(container => {
    if (stateFilter !== 'all' && container.state !== stateFilter) return false;
    if (updatesOnly && container.update_available !== 1) return false;
    if (trimmedQuery && ![container.name, container.image, container.host_label].some(value => value.toLowerCase().includes(trimmedQuery))) return false;
    return true;
  });
  const states = [...new Set(containers.map(container => container.state))].sort();
  const byHost = [...new Set(filtered.map(container => container.host_label))];

  if (docker && !docker.configured) {
    return <section className="panel"><div className="panelHeader"><h2>Containers</h2></div>
      <p className="muted">The Docker connector is not configured. Set <code>DOCKER_HOSTS</code> in the service environment, e.g. <code>local=unix:///var/run/docker.sock</code> or <code>nas=tcp://192.168.1.20:2375</code>, then restart. The connector is read-only: it lists and inspects containers, and never starts, stops, or pulls anything.</p>
    </section>;
  }

  return <section className="panel">
    <div className="panelHeader"><h2>Containers</h2><span>{filtered.length}/{containers.length} shown{updates.length > 0 ? ` · ${updates.length} with image updates` : ''}</span></div>
    <p className="muted">Read-only view from the Docker engine: states, restart counts, and registry update checks. Restart-looping containers open incidents automatically. Updates are shown, never applied — pull on your own schedule.</p>
    <div className="formActions">
      <input className="listSearch" aria-label="Filter containers" placeholder="Filter by name, image, host..." value={query} onChange={event => setQuery(event.target.value)} />
      <select aria-label="Container state filter" value={stateFilter} onChange={event => setStateFilter(event.target.value)}><option value="all">All states</option>{states.map(state => <option key={state} value={state}>{state}</option>)}</select>
      <label className="checkToggle"><input type="checkbox" checked={updatesOnly} onChange={event => setUpdatesOnly(event.target.checked)} /> Updates only</label>
      <button className="secondary" disabled={busy === 'docker-sync'} onClick={onSync}>{busy === 'docker-sync' ? 'Syncing...' : 'Sync now'}</button>
    </div>
    {byHost.map(host => <div key={host}>
      <h3 className="hostGroupLabel">{host}</h3>
      <div className="checkList">
        {filtered.filter(container => container.host_label === host).map(container => <article className="checkCard" key={container.id}>
          <div>
            <div className="cardTitle"><strong>{container.name}</strong><span className={statusClass(containerStatus(container.state))}>{container.state}</span>{container.update_available === 1 && <span className="updateBadge">update available</span>}</div>
            <span>{container.image}</span>
            <span>{container.status}{container.restart_count > 0 ? ` · ${container.restart_count} restart${container.restart_count === 1 ? '' : 's'}` : ''}</span>
            {container.update_checked_at && <span className="muted">Registry checked <When value={container.update_checked_at} /></span>}
          </div>
          {container.host_id && <div className="manageActions"><button className="secondary small" onClick={() => onShowHost(container.host_id!)}>Open device{container.host_name ? `: ${container.host_name}` : ''}</button></div>}
        </article>)}
      </div>
    </div>)}
    {containers.length > 0 && filtered.length === 0 && <p className="muted">No containers match this filter.</p>}
    {containers.length === 0 && <p className="muted">No containers synced yet. Use “Sync now” or wait for the scheduled sync.</p>}
  </section>;
}
