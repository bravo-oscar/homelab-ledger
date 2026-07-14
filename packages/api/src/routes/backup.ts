import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';
import { badRequest, requiredString } from '../lib/httpErrors.js';
import { pageParams, type PageQuery } from '../lib/pagination.js';
import { markSchedulerDone, markSchedulerStart } from '../lib/schedulerStatus.js';
import { getProxmoxDashboard } from '../proxmoxClient.js';

type BackupSourceInput = {
  name?: string;
  kind?: string;
  endpoint?: string;
  status?: string;
  last_synced_at?: string | null;
  notes?: string;
};

type BackupArtifactInput = {
  source_id?: number;
  service_id?: number | null;
  external_id?: string;
  workload_ref?: string;
  kind?: string;
  status?: string;
  backup_started_at?: string | null;
  backup_finished_at?: string | null;
  size_bytes?: number | null;
  verified_at?: string | null;
  notes?: string;
};

type BackupSourceRow = {
  id: number;
  name: string;
  kind: string;
  endpoint: string;
  status: string;
};

type PbsSnapshot = {
  backupType?: string;
  backupId?: string;
  vmid?: number | null;
  backupAt?: string | null;
  size?: number | null;
  verification?: unknown;
};

function snapshotExternalId(snapshot: PbsSnapshot) {
  return `${snapshot.backupType ?? 'backup'}/${snapshot.backupId ?? 'unknown'}/${snapshot.backupAt ?? 'unknown'}`;
}

function snapshotStatus(snapshot: PbsSnapshot) {
  const verification = String(snapshot.verification ?? '').toLowerCase();
  if (verification.includes('fail')) return 'failed';
  return 'available';
}

function sourceSupportsProxmoxSync(source: BackupSourceRow) {
  const haystack = `${source.kind} ${source.name} ${source.endpoint}`.toLowerCase();
  return haystack.includes('proxmox') || haystack.includes('pbs');
}


function upsertDefaultProxmoxSource() {
  db.prepare(`
    INSERT INTO backup_sources (name, kind, endpoint, status, notes)
    VALUES ('Proxmox Backup Server', 'pbs', ?, 'unknown', 'Default read-only PBS sync source managed by Homelab Ledger.')
    ON CONFLICT(name) DO UPDATE SET
      kind = excluded.kind,
      endpoint = excluded.endpoint,
      notes = excluded.notes,
      updated_at = CURRENT_TIMESTAMP
  `).run(process.env.PBS_API_URL ?? '');
  return db.prepare('SELECT id, name, kind, endpoint, status FROM backup_sources WHERE name = ?').get('Proxmox Backup Server') as BackupSourceRow;
}

async function syncProxmoxSource(source: BackupSourceRow) {
  const dashboard = await getProxmoxDashboard();
  if (!dashboard.configured || dashboard.errors?.length) {
    db.prepare("UPDATE backup_sources SET status = 'degraded', last_synced_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(source.id);
    return {
      ok: false,
      mode: 'proxmox-pbs',
      synced: 0,
      errors: dashboard.errors ?? ['Proxmox/PBS connector is not configured']
    };
  }

  const snapshots = (dashboard.pbsSnapshots ?? []) as PbsSnapshot[];
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const snapshot of snapshots) upsertBackupArtifact(source.id, snapshot);
    db.prepare("UPDATE backup_sources SET status = 'healthy', last_synced_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(source.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  return {
    ok: true,
    mode: 'proxmox-pbs',
    synced: snapshots.length,
    datastore: dashboard.datastore,
    sourceId: source.id,
    message: `Synced ${snapshots.length} PBS snapshot artifact(s).`
  };
}

function upsertBackupArtifact(sourceId: number, snapshot: PbsSnapshot) {
  return db.prepare(`
    INSERT INTO backup_artifacts (source_id, service_id, external_id, workload_ref, kind, status, backup_started_at, backup_finished_at, size_bytes, verified_at, notes)
    VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
    ON CONFLICT(source_id, external_id) DO UPDATE SET
      workload_ref = excluded.workload_ref,
      kind = excluded.kind,
      status = excluded.status,
      backup_started_at = excluded.backup_started_at,
      backup_finished_at = excluded.backup_finished_at,
      size_bytes = excluded.size_bytes,
      notes = excluded.notes,
      updated_at = CURRENT_TIMESTAMP
  `).run(
    sourceId,
    snapshotExternalId(snapshot),
    snapshot.vmid ? String(snapshot.vmid) : String(snapshot.backupId ?? ''),
    snapshot.backupType ?? 'backup',
    snapshotStatus(snapshot),
    snapshot.backupAt ?? null,
    snapshot.backupAt ?? null,
    snapshot.size ?? null,
    `Synced from PBS snapshot for workload ${snapshot.backupId ?? 'unknown'}`
  );
}

export type ScheduledBackupSyncHandle = { stop: () => void };

// Periodic read-only PBS artifact sync, mirroring startScheduledChecks. Only
// runs when the PBS connector is configured; BACKUP_SYNC_INTERVAL_MS=0 disables.
export function startScheduledBackupSync(intervalMs = Number(process.env.BACKUP_SYNC_INTERVAL_MS ?? 21_600_000)): ScheduledBackupSyncHandle | null {
  if (process.env.DISABLE_SCHEDULER === 'true') return null;
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return null;
  const pbsConfigured = Boolean(process.env.PBS_API_URL && process.env.PBS_API_TOKEN_ID && process.env.PBS_API_TOKEN_SECRET);
  if (!pbsConfigured) return null;

  let running = false;
  const sync = () => {
    if (running) return;
    running = true;
    markSchedulerStart('backup-sync');
    Promise.resolve()
      .then(() => syncProxmoxSource(upsertDefaultProxmoxSource()))
      .then(() => markSchedulerDone('backup-sync'))
      .catch(error => {
        console.error('scheduled backup sync failed', error);
        markSchedulerDone('backup-sync', error);
      })
      .finally(() => { running = false; });
  };
  const timer = setInterval(sync, intervalMs).unref();
  // Prime once at startup so backup visibility doesn't wait for the first tick.
  sync();
  return { stop: () => clearInterval(timer) };
}

export async function registerBackupRoutes(app: FastifyInstance) {
  app.get('/api/backup-sources', async () => {
    return db.prepare(`
      SELECT backup_sources.*,
        COUNT(backup_artifacts.id) AS artifact_count,
        MAX(COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at)) AS latest_artifact_at
      FROM backup_sources
      LEFT JOIN backup_artifacts ON backup_artifacts.source_id = backup_sources.id
      GROUP BY backup_sources.id
      ORDER BY backup_sources.name
    `).all();
  });

  app.post<{ Body: BackupSourceInput }>('/api/backup-sources', async (request, reply) => {
    const body = request.body;
    const name = requiredString(body.name, 'name');
    const result = db.prepare(`
      INSERT INTO backup_sources (name, kind, endpoint, status, last_synced_at, notes)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET
        kind = excluded.kind,
        endpoint = excluded.endpoint,
        status = excluded.status,
        last_synced_at = excluded.last_synced_at,
        notes = excluded.notes,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      name,
      body.kind?.trim() || 'unknown',
      body.endpoint?.trim() || '',
      body.status?.trim() || 'unknown',
      body.last_synced_at?.trim() || null,
      body.notes?.trim() || ''
    );
    reply.status(201);
    return db.prepare('SELECT * FROM backup_sources WHERE id = ?').get(result.lastInsertRowid)
      ?? db.prepare('SELECT * FROM backup_sources WHERE name = ?').get(name);
  });

  app.get<{ Querystring: PageQuery }>('/api/backup-artifacts', async (request) => {
    const { limit, offset } = pageParams(request.query, { limit: 200, maxLimit: 1000 });
    return db.prepare(`
      SELECT backup_artifacts.*, backup_sources.name AS source_name, services.name AS service_name,
        CAST(julianday('now') - julianday(COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at)) AS INTEGER) AS age_days
      FROM backup_artifacts
      JOIN backup_sources ON backup_sources.id = backup_artifacts.source_id
      LEFT JOIN services ON services.id = backup_artifacts.service_id
      ORDER BY COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at) DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset);
  });

  app.post<{ Body: BackupArtifactInput }>('/api/backup-artifacts', async (request, reply) => {
    const body = request.body;
    if (!body.source_id) throw badRequest('source_id is required');
    const externalId = requiredString(body.external_id, 'external_id');
    const result = db.prepare(`
      INSERT INTO backup_artifacts (source_id, service_id, external_id, workload_ref, kind, status, backup_started_at, backup_finished_at, size_bytes, verified_at, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(source_id, external_id) DO UPDATE SET
        service_id = excluded.service_id,
        workload_ref = excluded.workload_ref,
        kind = excluded.kind,
        status = excluded.status,
        backup_started_at = excluded.backup_started_at,
        backup_finished_at = excluded.backup_finished_at,
        size_bytes = excluded.size_bytes,
        verified_at = excluded.verified_at,
        notes = excluded.notes,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      body.source_id,
      body.service_id || null,
      externalId,
      body.workload_ref?.trim() || '',
      body.kind?.trim() || 'backup',
      body.status?.trim() || 'available',
      body.backup_started_at?.trim() || null,
      body.backup_finished_at?.trim() || null,
      body.size_bytes || null,
      body.verified_at?.trim() || null,
      body.notes?.trim() || ''
    );
    reply.status(201);
    return db.prepare('SELECT * FROM backup_artifacts WHERE id = ?').get(result.lastInsertRowid)
      ?? db.prepare('SELECT * FROM backup_artifacts WHERE source_id = ? AND external_id = ?').get(body.source_id, externalId);
  });

  app.post<{ Params: { id: string } }>('/api/backup-sources/:id/sync', async (request, reply) => {
    const id = Number(request.params.id);
    const source = db.prepare('SELECT id, name, kind, endpoint, status FROM backup_sources WHERE id = ?').get(id) as BackupSourceRow | undefined;
    if (!source) {
      reply.status(404);
      return { ok: false, message: 'Backup source not found' };
    }
    if (!sourceSupportsProxmoxSync(source)) {
      db.prepare("UPDATE backup_sources SET status = 'sync-pending', last_synced_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
      return {
        ok: true,
        mode: 'manual-review',
        synced: 0,
        message: 'No read-only sync connector matches this source yet. Source marked sync-pending so it appears in operator review.'
      };
    }

    return syncProxmoxSource(source);
  });

  app.post('/api/backup-sources/sync-proxmox', async () => {
    const source = upsertDefaultProxmoxSource();
    return syncProxmoxSource(source);
  });
}
