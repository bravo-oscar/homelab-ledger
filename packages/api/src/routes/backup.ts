import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';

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

function requiredString(value: unknown, field: string) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} is required`);
  }
  return value.trim();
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

  app.get('/api/backup-artifacts', async () => {
    return db.prepare(`
      SELECT backup_artifacts.*, backup_sources.name AS source_name, services.name AS service_name,
        CAST(julianday('now') - julianday(COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at)) AS INTEGER) AS age_days
      FROM backup_artifacts
      JOIN backup_sources ON backup_sources.id = backup_artifacts.source_id
      LEFT JOIN services ON services.id = backup_artifacts.service_id
      ORDER BY COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at) DESC
      LIMIT 200
    `).all();
  });

  app.post<{ Body: BackupArtifactInput }>('/api/backup-artifacts', async (request, reply) => {
    const body = request.body;
    if (!body.source_id) throw new Error('source_id is required');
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

  app.post<{ Params: { id: string } }>('/api/backup-sources/:id/sync', async (request) => {
    const id = Number(request.params.id);
    db.prepare("UPDATE backup_sources SET status = 'sync-pending', last_synced_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    return {
      ok: true,
      mode: 'manual-placeholder',
      message: 'Read-only Proxmox/PBS sync is planned, but not wired yet. Source marked sync-pending so it appears in operator review.'
    };
  });
}
