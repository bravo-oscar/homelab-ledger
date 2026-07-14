import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';
import { dockerHosts, imageRepoDigests, listContainers, type DockerContainer } from '../dockerClient.js';
import { inMaintenanceWindow } from '../lib/maintenance.js';
import { dispatchNotification } from '../lib/notifications.js';
import { markSchedulerDone, markSchedulerStart } from '../lib/schedulerStatus.js';
import { fetchRemoteDigest, localDigestFor, parseImageRef } from '../updateChecker.js';

export type ScheduledDockerSyncHandle = { stop: () => void };

type ContainerRow = { id: number; container_id: string; name: string; state: string; restart_count: number };

// A container is incident-worthy when Docker reports it stuck restarting, or
// its restart count jumped since the last sync (crash loop with restart=always
// briefly shows "running" between attempts).
function isRestartLooping(container: DockerContainer, previous: ContainerRow | undefined) {
  if (container.state === 'restarting') return true;
  return previous !== undefined && container.restartCount - previous.restart_count >= 2;
}

function incidentTitle(hostLabel: string, name: string) {
  return `Container ${name} (${hostLabel}) is restart-looping`;
}

function recordContainerIncident(hostLabel: string, container: DockerContainer, looping: boolean) {
  const title = incidentTitle(hostLabel, container.name);
  const existing = db.prepare("SELECT id FROM incidents WHERE service_id IS NULL AND title = ? AND status = 'open' LIMIT 1").get(title) as { id: number } | undefined;
  if (looping && !existing) {
    db.prepare("INSERT INTO incidents (service_id, title, severity, status, notes) VALUES (NULL, ?, 'warning', 'open', ?)")
      .run(title, `Opened automatically from Docker sync: state=${container.state}, restart_count=${container.restartCount} (${container.status})`);
    if (!inMaintenanceWindow(null)) {
      dispatchNotification({ severity: 'warning', title, detail: `state=${container.state}, restart_count=${container.restartCount}`, source: 'docker' });
    }
  }
  if (!looping && existing && container.state === 'running') {
    db.prepare("UPDATE incidents SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP, notes = notes || ? WHERE id = ?")
      .run(`\nResolved automatically: container running (restart_count=${container.restartCount}).`, existing.id);
    if (!inMaintenanceWindow(null)) {
      dispatchNotification({ severity: 'info', title: `Container ${container.name} (${hostLabel}) recovered`, detail: container.status, source: 'docker' });
    }
  }
}

// A removed or renamed container can never match its incident title again;
// without this the open incident would sit there forever.
function resolveIncidentForGoneContainer(hostLabel: string, name: string) {
  const title = incidentTitle(hostLabel, name);
  const existing = db.prepare("SELECT id FROM incidents WHERE service_id IS NULL AND title = ? AND status = 'open' LIMIT 1").get(title) as { id: number } | undefined;
  if (!existing) return;
  db.prepare("UPDATE incidents SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP, notes = notes || ? WHERE id = ?")
    .run('\nResolved automatically: container no longer reported by the Docker engine.', existing.id);
}

// Best-effort inventory link: the DOCKER_HOSTS label is operator-chosen, so
// match it against host names and hostnames case-insensitively.
function hostIdForLabel(hostLabel: string): number | null {
  const row = db.prepare('SELECT id FROM hosts WHERE lower(name) = lower(?) OR lower(hostname) = lower(?) LIMIT 1').get(hostLabel, hostLabel) as { id: number } | undefined;
  return row?.id ?? null;
}

// Upsert one host's container snapshot. Exported separately from the network
// fetch so tests can drive it with fabricated containers.
export function applyContainerSnapshot(hostLabel: string, containers: DockerContainer[]) {
  const previousRows = db.prepare('SELECT id, container_id, name, state, restart_count FROM docker_containers WHERE host_label = ?').all(hostLabel) as ContainerRow[];
  const previousById = new Map(previousRows.map(row => [row.container_id, row]));
  const linkedHostId = hostIdForLabel(hostLabel);
  const upsert = db.prepare(`
    INSERT INTO docker_containers (host_label, host_id, container_id, name, image, image_digest, state, status, restart_count, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(host_label, container_id) DO UPDATE SET
      host_id = excluded.host_id,
      name = excluded.name,
      image = excluded.image,
      image_digest = excluded.image_digest,
      state = excluded.state,
      status = excluded.status,
      restart_count = excluded.restart_count,
      updated_at = CURRENT_TIMESTAMP
  `);

  for (const container of containers) {
    const previous = previousById.get(container.id);
    upsert.run(hostLabel, linkedHostId, container.id, container.name, container.image, container.imageId || null, container.state, container.status, container.restartCount);
    recordContainerIncident(hostLabel, container, isRestartLooping(container, previous));
    previousById.delete(container.id);
  }

  // Containers that disappeared were removed/recreated; drop their rows so the
  // view reflects what the engine actually reports, and close any open
  // restart-loop incident tied to the vanished name.
  const removeRow = db.prepare('DELETE FROM docker_containers WHERE id = ?');
  for (const gone of previousById.values()) {
    removeRow.run(gone.id);
    resolveIncidentForGoneContainer(hostLabel, gone.name);
  }

  return { seen: containers.length, removed: previousById.size };
}

async function checkImageUpdates(hostLabel: string, endpoint: string) {
  const intervalMs = Number(process.env.UPDATE_CHECK_INTERVAL_MS ?? 86_400_000);
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return { checked: 0 };

  const dueRows = db.prepare(`
    SELECT DISTINCT image FROM docker_containers
    WHERE host_label = ? AND image != ''
      AND (update_checked_at IS NULL OR (julianday('now') - julianday(update_checked_at)) * 86400000 > ?)
  `).all(hostLabel, intervalMs) as Array<{ image: string }>;

  let checked = 0;
  const markChecked = db.prepare('UPDATE docker_containers SET update_available = ?, remote_digest = ?, update_checked_at = CURRENT_TIMESTAMP WHERE host_label = ? AND image = ?');
  for (const { image } of dueRows) {
    const ref = parseImageRef(image);
    if (!ref) { markChecked.run(0, null, hostLabel, image); continue; }
    try {
      const repoDigests = await imageRepoDigests(endpoint, image);
      const localDigest = localDigestFor(ref, repoDigests);
      if (!localDigest) { markChecked.run(0, null, hostLabel, image); continue; }
      const remoteDigest = await fetchRemoteDigest(ref);
      markChecked.run(remoteDigest !== null && remoteDigest !== localDigest ? 1 : 0, remoteDigest, hostLabel, image);
      checked += 1;
    } catch {
      markChecked.run(0, null, hostLabel, image);
    }
  }
  return { checked };
}

export async function syncDockerHosts() {
  const hosts = dockerHosts();
  if (hosts.length === 0) return { configured: false, hosts: [], errors: ['DOCKER_HOSTS is not configured'] };

  const results: Array<{ label: string; seen?: number; removed?: number; updatesChecked?: number; error?: string }> = [];
  for (const host of hosts) {
    try {
      const containers = await listContainers(host.endpoint);
      const snapshot = applyContainerSnapshot(host.label, containers);
      const updates = await checkImageUpdates(host.label, host.endpoint);
      results.push({ label: host.label, ...snapshot, updatesChecked: updates.checked });
    } catch (error) {
      results.push({ label: host.label, error: error instanceof Error ? error.message : 'Docker sync failed' });
    }
  }
  return { configured: true, hosts: results, errors: results.filter(result => result.error).map(result => `${result.label}: ${result.error}`) };
}

export function startScheduledDockerSync(intervalMs = Number(process.env.DOCKER_SYNC_INTERVAL_MS ?? 120_000)): ScheduledDockerSyncHandle | null {
  if (process.env.DISABLE_SCHEDULER === 'true') return null;
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return null;
  if (dockerHosts().length === 0) return null;

  let running = false;
  const sync = () => {
    if (running) return;
    running = true;
    markSchedulerStart('docker-sync');
    syncDockerHosts()
      .then(() => markSchedulerDone('docker-sync'))
      .catch(error => {
        console.error('scheduled docker sync failed', error);
        markSchedulerDone('docker-sync', error);
      })
      .finally(() => { running = false; });
  };
  const timer = setInterval(sync, intervalMs).unref();
  sync();
  return { stop: () => clearInterval(timer) };
}

export async function registerDockerRoutes(app: FastifyInstance) {
  app.get('/api/docker/containers', async () => {
    return {
      configured: dockerHosts().length > 0,
      hosts: dockerHosts().map(host => host.label),
      containers: db.prepare(`
        SELECT docker_containers.*, hosts.name AS host_name
        FROM docker_containers
        LEFT JOIN hosts ON hosts.id = docker_containers.host_id
        ORDER BY host_label, CASE state WHEN 'restarting' THEN 0 WHEN 'exited' THEN 1 ELSE 2 END, docker_containers.name
      `).all()
    };
  });

  app.post('/api/docker/sync', async () => syncDockerHosts());
}
