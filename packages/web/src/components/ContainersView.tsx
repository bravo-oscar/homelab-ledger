import { statusClass } from '../lib/ledgerUi.js';
import type { DockerContainersResponse } from '../types.js';

type ContainersViewProps = {
  docker: DockerContainersResponse | null;
  busy: string | null;
  onSync: () => void;
};

function containerStatus(state: string) {
  if (state === 'running') return 'healthy';
  if (state === 'restarting') return 'down';
  if (state === 'exited' || state === 'dead') return 'degraded';
  return 'unknown';
}

export function ContainersView({ docker, busy, onSync }: ContainersViewProps) {
  const containers = docker?.containers ?? [];
  const updates = containers.filter(container => container.update_available === 1);
  const byHost = [...new Set(containers.map(container => container.host_label))];

  if (docker && !docker.configured) {
    return <section className="panel"><div className="panelHeader"><h2>Containers</h2></div>
      <p className="muted">The Docker connector is not configured. Set <code>DOCKER_HOSTS</code> in the service environment, e.g. <code>local=unix:///var/run/docker.sock</code> or <code>nas=tcp://192.168.1.20:2375</code>, then restart. The connector is read-only: it lists and inspects containers, and never starts, stops, or pulls anything.</p>
    </section>;
  }

  return <section className="panel">
    <div className="panelHeader"><h2>Containers</h2><span>{containers.length} across {byHost.length} host{byHost.length === 1 ? '' : 's'}{updates.length > 0 ? ` · ${updates.length} with image updates` : ''}</span></div>
    <p className="muted">Read-only view from the Docker engine: states, restart counts, and registry update checks. Restart-looping containers open incidents automatically. Updates are shown, never applied — pull on your own schedule.</p>
    <div className="formActions"><button className="secondary" disabled={busy === 'docker-sync'} onClick={onSync}>{busy === 'docker-sync' ? 'Syncing...' : 'Sync now'}</button></div>
    {byHost.map(host => <div key={host}>
      <h3 className="hostGroupLabel">{host}</h3>
      <div className="checkList">
        {containers.filter(container => container.host_label === host).map(container => <article className="checkCard" key={container.id}>
          <div>
            <div className="cardTitle"><strong>{container.name}</strong><span className={statusClass(containerStatus(container.state))}>{container.state}</span>{container.update_available === 1 && <span className="updateBadge">update available</span>}</div>
            <span>{container.image}</span>
            <span>{container.status}{container.restart_count > 0 ? ` · ${container.restart_count} restart${container.restart_count === 1 ? '' : 's'}` : ''}</span>
            {container.update_checked_at && <span className="muted">Registry checked {container.update_checked_at}</span>}
          </div>
        </article>)}
      </div>
    </div>)}
    {containers.length === 0 && <p className="muted">No containers synced yet. Use “Sync now” or wait for the scheduled sync.</p>}
  </section>;
}
