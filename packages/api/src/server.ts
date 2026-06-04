import { existsSync } from 'node:fs';
import { resolve4 } from 'node:dns/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import {
  DEFAULT_DISCOVERY_PORTS_TEXT,
  checkInputSchema,
  hostInputSchema,
  recoveryPointInputSchema,
  serviceInputSchema,
  type CheckInput,
  type HostInput,
  type RecoveryPointInput,
  type ServiceInput
} from '@homelab-ledger/shared';
import { db, migrate, seed } from './db.js';
import { getCheckRunnerStatus, runHttpChecks, startScheduledChecks, syncUrlChecks } from './checkRunner.js';
import { scanCidr } from './discoveryScanner.js';
import { importInventoryCsv, importTemplate, previewInventoryCsv } from './importer.js';
import { getProxmoxDashboard } from './proxmoxClient.js';
import { loggerConfig } from './lib/logger.js';
import { recordAudit } from './lib/audit.js';

type ImportInput = { csv?: string };

type DnsVerifyInput = { records?: Array<{ hostname?: string; expectedIp?: string }> };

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

type DependencyInput = {
  service_id?: number;
  depends_on_service_id?: number;
  notes?: string;
};

type DiscoveryScanInput = {
  cidr?: string;
  ports?: number[] | string;
};

type DiscoveryCandidateInput = {
  ip_address?: string;
  hostname?: string;
  open_ports?: string;
  guessed_kind?: string;
  notes?: string;
};

function requiredString(value: unknown, field: string) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} is required`);
  }
  return value.trim();
}

export async function createApp(options: { serveStatic?: boolean; logger?: false } = {}) {
  const app = Fastify({ logger: options.logger === false ? false : loggerConfig });
  await app.register(cors, { origin: true });
  const startedAt = Date.now();

  app.setErrorHandler((error, _request, reply) => {
    app.log.error(error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    reply.status(400).send({ error: message });
  });

  app.addHook('onResponse', async (request, reply) => {
    const method = request.method.toUpperCase();
    if (!['POST', 'PUT', 'DELETE'].includes(method)) return;
    if (request.url.startsWith('/api/import/preview') || request.url.startsWith('/api/dns/verify')) return;

    try {
      recordAudit({
        actor: request.headers['remote-user']?.toString() || 'anonymous',
        source: 'http',
        action: `${method} ${request.routeOptions.url ?? request.url}`,
        entityType: request.routeOptions.url?.toString() ?? request.url,
        requestId: request.id,
        after: { statusCode: reply.statusCode },
        notes: `HTTP ${method} ${request.url}`
      });
    } catch (error) {
      request.log.error(error, 'failed to write audit log entry');
    }
  });

  app.get('/health', async (_request, reply) => {
    try {
      db.prepare('SELECT 1').get();
      return { ok: true, service: 'homelab-ledger-api', db: 'ok' };
    } catch (error) {
      reply.status(503);
      return { ok: false, service: 'homelab-ledger-api', db: 'error', error: error instanceof Error ? error.message : 'Unknown DB error' };
    }
  });

  app.get('/ready', async (_request, reply) => {
    const status = getCheckRunnerStatus();
    if (status.schedulerDisabled) return { ok: true, scheduler: 'disabled', checks: status };

    const maxAgeMs = status.intervalMs * 3;
    const completedAt = status.lastCompletedAt ? new Date(status.lastCompletedAt).getTime() : null;
    const ageMs = completedAt ? Date.now() - completedAt : null;
    const warming = !completedAt && Date.now() - startedAt <= maxAgeMs;
    const ready = warming || (typeof ageMs === 'number' && ageMs <= maxAgeMs);
    if (!ready) reply.status(503);
    return { ok: ready, scheduler: ready ? 'ready' : 'stale', checkAgeMs: ageMs, checks: status };
  });

  app.get('/api/proxmox/dashboard', async () => getProxmoxDashboard());

  app.get('/api/audit-log', async () => db.prepare(`
    SELECT id, occurred_at, actor, source, action, entity_type, entity_id, request_id, notes
    FROM audit_log
    ORDER BY occurred_at DESC, id DESC
    LIMIT 200
  `).all());

  app.get('/api/import/template.csv', async (_request, reply) => {
    reply.header('content-type', 'text/csv; charset=utf-8');
    reply.header('content-disposition', 'attachment; filename="homelab-ledger-import-template.csv"');
    return importTemplate;
  });

  app.post<{ Body: ImportInput }>('/api/import/preview', async (request) => {
    const csv = requiredString(request.body.csv, 'csv');
    return previewInventoryCsv(csv);
  });

  app.post<{ Body: ImportInput }>('/api/import/inventory', async (request) => {
    const csv = requiredString(request.body.csv, 'csv');
    return importInventoryCsv(csv);
  });

  app.get('/api/export', async (_request, reply) => {
    const exportedAt = new Date().toISOString();
    const data = {
      schemaVersion: 1,
      exportedAt,
      hosts: db.prepare('SELECT * FROM hosts ORDER BY id').all(),
      services: db.prepare('SELECT * FROM services ORDER BY id').all(),
      discoveryCandidates: db.prepare('SELECT * FROM discovery_candidates ORDER BY id').all(),
      checks: db.prepare('SELECT * FROM checks ORDER BY id').all(),
      dependencies: db.prepare('SELECT * FROM dependencies ORDER BY id').all(),
      incidents: db.prepare('SELECT * FROM incidents ORDER BY id').all(),
      recoveryPoints: db.prepare('SELECT * FROM recovery_points ORDER BY id').all(),
      backupSources: db.prepare('SELECT * FROM backup_sources ORDER BY id').all(),
      backupArtifacts: db.prepare('SELECT * FROM backup_artifacts ORDER BY id').all()
    };
    reply.header('content-type', 'application/json');
    reply.header('content-disposition', `attachment; filename="homelab-ledger-export-${exportedAt.slice(0, 10)}.json"`);
    return data;
  });

  app.post<{ Body: DnsVerifyInput }>('/api/dns/verify', async (request) => {
    const records = request.body.records ?? [];
    if (!Array.isArray(records)) throw new Error('records must be an array');
    const uniqueRecords = new Map<string, string>();
    for (const record of records) {
      const hostname = record.hostname?.trim().toLowerCase();
      if (!hostname) continue;
      uniqueRecords.set(hostname, record.expectedIp?.trim() || '');
    }

    const results = [];
    for (const [hostname, expectedIp] of uniqueRecords) {
      try {
        const addresses = await resolve4(hostname);
        const matches = Boolean(expectedIp && addresses.includes(expectedIp));
        results.push({ hostname, expectedIp, addresses, status: expectedIp ? matches ? 'ok' : 'drift' : 'observed' });
      } catch (error) {
        results.push({ hostname, expectedIp, addresses: [], status: 'missing', error: error instanceof Error ? error.message : 'DNS lookup failed' });
      }
    }
    return { checked: results.length, results };
  });

  app.get('/api/summary', async () => {
    const hosts = db.prepare('SELECT COUNT(*) as count FROM hosts').get();
    const services = db.prepare('SELECT COUNT(*) as count FROM services').get();
    const openIncidents = db.prepare("SELECT COUNT(*) as count FROM incidents WHERE status = 'open'").get();
    const statuses = db.prepare('SELECT status, COUNT(*) as count FROM services GROUP BY status ORDER BY status').all();
    const critical = db.prepare("SELECT COUNT(*) as count FROM services WHERE criticality IN ('critical', 'high')").get();
    return { hosts, services, openIncidents, critical, statuses };
  });

  app.get('/api/hosts', async () => {
    return db.prepare(`
      SELECT hosts.*, parent.name AS parent_host_name
      FROM hosts
      LEFT JOIN hosts AS parent ON parent.id = hosts.parent_host_id
      ORDER BY hosts.name
    `).all();
  });

  app.post<{ Body: HostInput }>('/api/hosts', async (request, reply) => {
    const body = hostInputSchema.parse(request.body);
    const name = body.name;
    const result = db.prepare(`
      INSERT INTO hosts (name, hostname, ip_address, kind, environment, criticality, parent_host_id, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      name,
      body.hostname?.trim() || null,
      body.ip_address?.trim() || null,
      body.kind?.trim() || 'unknown',
      body.environment?.trim() || 'homelab',
      body.criticality?.trim() || 'normal',
      body.parent_host_id || null,
      body.notes?.trim() || ''
    );
    reply.status(201);
    return db.prepare('SELECT * FROM hosts WHERE id = ?').get(result.lastInsertRowid);
  });

  app.put<{ Params: { id: string }; Body: HostInput }>('/api/hosts/:id', async (request) => {
    const body = hostInputSchema.parse(request.body);
    const id = Number(request.params.id);
    const name = body.name;
    db.prepare(`
      UPDATE hosts
      SET name = ?, hostname = ?, ip_address = ?, kind = ?, environment = ?, criticality = ?, parent_host_id = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      name,
      body.hostname?.trim() || null,
      body.ip_address?.trim() || null,
      body.kind?.trim() || 'unknown',
      body.environment?.trim() || 'homelab',
      body.criticality?.trim() || 'normal',
      body.parent_host_id || null,
      body.notes?.trim() || '',
      id
    );
    return db.prepare('SELECT * FROM hosts WHERE id = ?').get(id);
  });

  app.delete<{ Params: { id: string } }>('/api/hosts/:id', async (request) => {
    db.prepare('DELETE FROM hosts WHERE id = ?').run(Number(request.params.id));
    return { ok: true };
  });

  app.get('/api/services', async () => {
    return db.prepare(`
      SELECT services.*, hosts.name AS host_name, hosts.ip_address AS host_ip,
        (
          SELECT check_results.message
          FROM check_results
          JOIN checks ON checks.id = check_results.check_id
          WHERE checks.service_id = services.id
          ORDER BY check_results.checked_at DESC
          LIMIT 1
        ) AS last_check_message,
        (
          SELECT check_results.checked_at
          FROM check_results
          JOIN checks ON checks.id = check_results.check_id
          WHERE checks.service_id = services.id
          ORDER BY check_results.checked_at DESC
          LIMIT 1
        ) AS last_checked_at
      FROM services
      LEFT JOIN hosts ON hosts.id = services.host_id
      ORDER BY services.criticality, services.name
    `).all();
  });

  app.post<{ Body: ServiceInput }>('/api/services', async (request, reply) => {
    const body = serviceInputSchema.parse(request.body);
    const name = body.name;
    const url = body.url || null;
    const result = db.prepare(`
      INSERT INTO services (host_id, name, kind, url, port, criticality, backup_policy, backup_method, snapshot_policy, rollback_plan, runbook, desired_hostname, exposure, proxy_mode, tls_mode, target_scheme, target_host, target_port, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      body.host_id || null,
      name,
      body.kind?.trim() || 'app',
      url,
      body.port || null,
      body.criticality?.trim() || 'normal',
      body.backup_policy?.trim() || '',
      body.backup_method?.trim() || '',
      body.snapshot_policy?.trim() || '',
      body.rollback_plan?.trim() || '',
      body.runbook?.trim() || '',
      body.desired_hostname?.trim() || '',
      body.exposure?.trim() || 'lan',
      body.proxy_mode?.trim() || 'caddy',
      body.tls_mode?.trim() || 'caddy_public_cert',
      body.target_scheme?.trim() || '',
      body.target_host?.trim() || '',
      body.target_port || null,
      body.notes?.trim() || ''
    );

    if (url && /^https?:\/\//i.test(url)) {
      db.prepare(`
        INSERT INTO checks (service_id, kind, target, interval_seconds)
        VALUES (?, 'http', ?, 300)
      `).run(result.lastInsertRowid, url);
    }

    reply.status(201);
    return db.prepare('SELECT * FROM services WHERE id = ?').get(result.lastInsertRowid);
  });

  app.put<{ Params: { id: string }; Body: ServiceInput }>('/api/services/:id', async (request) => {
    const body = serviceInputSchema.parse(request.body);
    const id = Number(request.params.id);
    const name = body.name;
    db.prepare(`
      UPDATE services
      SET host_id = ?, name = ?, kind = ?, url = ?, port = ?, criticality = ?, backup_policy = ?, backup_method = ?, snapshot_policy = ?, rollback_plan = ?, runbook = ?, desired_hostname = ?, exposure = ?, proxy_mode = ?, tls_mode = ?, target_scheme = ?, target_host = ?, target_port = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      body.host_id || null,
      name,
      body.kind?.trim() || 'app',
      body.url?.trim() || null,
      body.port || null,
      body.criticality?.trim() || 'normal',
      body.backup_policy?.trim() || '',
      body.backup_method?.trim() || '',
      body.snapshot_policy?.trim() || '',
      body.rollback_plan?.trim() || '',
      body.runbook?.trim() || '',
      body.desired_hostname?.trim() || '',
      body.exposure?.trim() || 'lan',
      body.proxy_mode?.trim() || 'caddy',
      body.tls_mode?.trim() || 'caddy_public_cert',
      body.target_scheme?.trim() || '',
      body.target_host?.trim() || '',
      body.target_port || null,
      body.notes?.trim() || '',
      id
    );
    return db.prepare('SELECT * FROM services WHERE id = ?').get(id);
  });

  app.delete<{ Params: { id: string } }>('/api/services/:id', async (request) => {
    db.prepare('DELETE FROM services WHERE id = ?').run(Number(request.params.id));
    return { ok: true };
  });

  app.get('/api/risks', async () => {
    const rows = db.prepare(`
      SELECT id, name, status, url, backup_policy, snapshot_policy, rollback_plan, runbook, last_check_message
      FROM (
        SELECT services.*,
          (
            SELECT check_results.message
            FROM check_results
            JOIN checks ON checks.id = check_results.check_id
            WHERE checks.service_id = services.id
            ORDER BY check_results.checked_at DESC
            LIMIT 1
          ) AS last_check_message
        FROM services
      )
    `).all() as Array<{ id: number; name: string; status: string; url?: string; backup_policy: string; snapshot_policy: string; rollback_plan: string; runbook: string; last_check_message?: string }>;

    const risks = [];
    for (const service of rows) {
      if (service.status === 'down') risks.push({ serviceId: service.id, level: 'down', message: `${service.name} is down` });
      if (service.status === 'degraded') risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} is degraded` });
      if (service.url?.startsWith('http://')) risks.push({ serviceId: service.id, level: 'down', message: `${service.name} uses insecure HTTP` });
      if (service.last_check_message?.includes('TLS_INVALID')) risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} has a certificate issue` });
      if (!service.backup_policy?.trim()) risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} is missing backup notes` });
      if (!service.snapshot_policy?.trim()) risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} is missing snapshot policy` });
      if (!service.rollback_plan?.trim()) risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} is missing rollback plan` });
      if (!service.runbook?.trim()) risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} is missing a runbook` });
    }

    const staleRecovery = db.prepare(`
      SELECT recovery_points.*, services.id AS service_id, services.name AS service_name,
        CAST(julianday('now') - julianday(recovery_points.verified_at) AS INTEGER) AS age_days
      FROM recovery_points
      LEFT JOIN services ON services.id = recovery_points.service_id
      WHERE recovery_points.status IN ('stale', 'failed')
        OR datetime(recovery_points.verified_at, '+' || recovery_points.review_after_days || ' days') < datetime('now')
      ORDER BY recovery_points.verified_at ASC
      LIMIT 25
    `).all() as Array<{ service_id?: number; service_name?: string; label: string; status: string; age_days: number; review_after_days: number }>;
    for (const point of staleRecovery) {
      risks.push({ serviceId: point.service_id ?? null, level: point.status === 'failed' ? 'down' : 'degraded', message: `${point.service_name ?? 'Manual recovery point'}: ${point.label} needs recovery verification (${point.age_days}d old / ${point.review_after_days}d policy)` });
    }

    const staleArtifacts = db.prepare(`
      SELECT backup_artifacts.*, services.id AS service_id, services.name AS service_name, backup_sources.name AS source_name,
        CAST(julianday('now') - julianday(COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at)) AS INTEGER) AS age_days
      FROM backup_artifacts
      JOIN backup_sources ON backup_sources.id = backup_artifacts.source_id
      LEFT JOIN services ON services.id = backup_artifacts.service_id
      WHERE backup_artifacts.status IN ('failed', 'stale')
        OR datetime(COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at), '+30 days') < datetime('now')
      ORDER BY COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at) ASC
      LIMIT 25
    `).all() as Array<{ service_id?: number; service_name?: string; source_name: string; external_id: string; status: string; age_days: number }>;
    for (const artifact of staleArtifacts) {
      risks.push({ serviceId: artifact.service_id ?? null, level: artifact.status === 'failed' ? 'down' : 'degraded', message: `${artifact.service_name ?? artifact.source_name}: backup artifact ${artifact.external_id} needs review (${artifact.age_days}d old)` });
    }
    return risks;
  });



  app.get('/api/recovery-points', async () => {
    return db.prepare(`
      SELECT recovery_points.*, services.name AS service_name,
        CAST(julianday('now') - julianday(recovery_points.verified_at) AS INTEGER) AS age_days,
        datetime(recovery_points.verified_at, '+' || recovery_points.review_after_days || ' days') AS review_due_at,
        CASE
          WHEN recovery_points.status IN ('failed', 'stale') THEN recovery_points.status
          WHEN datetime(recovery_points.verified_at, '+' || recovery_points.review_after_days || ' days') < datetime('now') THEN 'stale'
          ELSE 'available'
        END AS freshness_status
      FROM recovery_points
      LEFT JOIN services ON services.id = recovery_points.service_id
      ORDER BY recovery_points.verified_at DESC
      LIMIT 100
    `).all();
  });

  app.post<{ Body: RecoveryPointInput }>('/api/recovery-points', async (request, reply) => {
    const body = recoveryPointInputSchema.parse(request.body);
    const label = body.label;
    const result = db.prepare(`
      INSERT INTO recovery_points (service_id, label, kind, status, artifact_ref, notes, verified_at, review_after_days)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      body.service_id || null,
      label,
      body.kind?.trim() || 'manual',
      body.status?.trim() || 'available',
      body.artifact_ref?.trim() || '',
      body.notes?.trim() || '',
      body.verified_at?.trim() || new Date().toISOString(),
      body.review_after_days || 30
    );
    reply.status(201);
    return db.prepare('SELECT * FROM recovery_points WHERE id = ?').get(result.lastInsertRowid);
  });

  app.post<{ Params: { id: string } }>('/api/recovery-points/:id/verify', async (request) => {
    db.prepare("UPDATE recovery_points SET status = 'available', verified_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(request.params.id));
    return db.prepare('SELECT * FROM recovery_points WHERE id = ?').get(Number(request.params.id));
  });

  app.delete<{ Params: { id: string } }>('/api/recovery-points/:id', async (request) => {
    db.prepare('DELETE FROM recovery_points WHERE id = ?').run(Number(request.params.id));
    return { ok: true };
  });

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

  app.get('/api/dependencies', async () => {
    return db.prepare(`
      SELECT dependencies.*, services.name AS service_name, upstream.name AS depends_on_service_name
      FROM dependencies
      JOIN services ON services.id = dependencies.service_id
      JOIN services AS upstream ON upstream.id = dependencies.depends_on_service_id
      ORDER BY services.name, upstream.name
    `).all();
  });


  app.get('/api/dependencies/blast-radius', async () => {
    return db.prepare(`
      WITH RECURSIVE impact(root_id, dependent_id, depth, path) AS (
        SELECT depends_on_service_id, service_id, 1, printf('%d', service_id)
        FROM dependencies
        UNION ALL
        SELECT impact.root_id, dependencies.service_id, impact.depth + 1, impact.path || ',' || dependencies.service_id
        FROM dependencies
        JOIN impact ON dependencies.depends_on_service_id = impact.dependent_id
        WHERE impact.depth < 8 AND instr(impact.path, printf('%d', dependencies.service_id)) = 0
      )
      SELECT root.id AS service_id,
        root.name AS service_name,
        root.status AS service_status,
        COUNT(DISTINCT impact.dependent_id) AS affected_count,
        GROUP_CONCAT(DISTINCT affected.name) AS affected_services
      FROM services AS root
      LEFT JOIN impact ON impact.root_id = root.id
      LEFT JOIN services AS affected ON affected.id = impact.dependent_id
      GROUP BY root.id
      HAVING affected_count > 0
      ORDER BY affected_count DESC, root.name
    `).all();
  });

  app.post<{ Body: DependencyInput }>('/api/dependencies', async (request, reply) => {
    const body = request.body;
    if (!body.service_id || !body.depends_on_service_id) throw new Error('service_id and depends_on_service_id are required');
    if (body.service_id === body.depends_on_service_id) throw new Error('service cannot depend on itself');
    const result = db.prepare(`
      INSERT INTO dependencies (service_id, depends_on_service_id, notes)
      VALUES (?, ?, ?)
      ON CONFLICT(service_id, depends_on_service_id) DO UPDATE SET notes = excluded.notes
    `).run(body.service_id, body.depends_on_service_id, body.notes?.trim() || '');
    reply.status(201);
    return db.prepare('SELECT * FROM dependencies WHERE id = ?').get(result.lastInsertRowid)
      ?? db.prepare('SELECT * FROM dependencies WHERE service_id = ? AND depends_on_service_id = ?').get(body.service_id, body.depends_on_service_id);
  });

  app.delete<{ Params: { id: string } }>('/api/dependencies/:id', async (request) => {
    db.prepare('DELETE FROM dependencies WHERE id = ?').run(Number(request.params.id));
    return { ok: true };
  });

  app.get('/api/incidents', async () => {
    return db.prepare(`
      SELECT incidents.*, services.name AS service_name
      FROM incidents
      LEFT JOIN services ON services.id = incidents.service_id
      ORDER BY incidents.opened_at DESC
      LIMIT 50
    `).all();
  });

  app.post<{ Params: { id: string } }>('/api/incidents/:id/resolve', async (request) => {
    db.prepare("UPDATE incidents SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(request.params.id));
    return { ok: true };
  });

  app.get('/api/checks', async () => {
    return db.prepare(`
      SELECT checks.*, services.name AS service_name, services.status AS service_status,
        (
          SELECT check_results.status
          FROM check_results
          WHERE check_results.check_id = checks.id
          ORDER BY check_results.checked_at DESC
          LIMIT 1
        ) AS last_status,
        (
          SELECT check_results.message
          FROM check_results
          WHERE check_results.check_id = checks.id
          ORDER BY check_results.checked_at DESC
          LIMIT 1
        ) AS last_message,
        (
          SELECT check_results.checked_at
          FROM check_results
          WHERE check_results.check_id = checks.id
          ORDER BY check_results.checked_at DESC
          LIMIT 1
        ) AS last_checked_at
      FROM checks
      JOIN services ON services.id = checks.service_id
      ORDER BY services.name, checks.kind, checks.target
    `).all();
  });

  app.get<{ Params: { id: string } }>('/api/services/:id/check-results', async (request) => {
    return db.prepare(`
      SELECT check_results.*, checks.kind, checks.target
      FROM check_results
      JOIN checks ON checks.id = check_results.check_id
      WHERE checks.service_id = ?
      ORDER BY check_results.checked_at DESC
      LIMIT 10
    `).all(Number(request.params.id));
  });

  app.post<{ Body: CheckInput }>('/api/checks', async (request, reply) => {
    const body = checkInputSchema.parse(request.body);
    const target = body.target;
    const result = db.prepare(`
      INSERT INTO checks (service_id, kind, target, interval_seconds, enabled)
      VALUES (?, ?, ?, ?, ?)
    `).run(body.service_id, body.kind || 'http', target, body.interval_seconds || 300, body.enabled === false || body.enabled === 0 ? 0 : 1);
    reply.status(201);
    return db.prepare('SELECT * FROM checks WHERE id = ?').get(result.lastInsertRowid);
  });

  app.put<{ Params: { id: string }; Body: CheckInput }>('/api/checks/:id', async (request) => {
    const body = checkInputSchema.parse(request.body);
    const id = Number(request.params.id);
    const target = body.target;
    db.prepare(`
      UPDATE checks
      SET service_id = ?, kind = ?, target = ?, interval_seconds = ?, enabled = ?
      WHERE id = ?
    `).run(
      body.service_id,
      body.kind || 'http',
      target,
      body.interval_seconds || 300,
      body.enabled === false || body.enabled === 0 ? 0 : 1,
      id
    );
    return db.prepare('SELECT * FROM checks WHERE id = ?').get(id);
  });

  app.post<{ Params: { id: string } }>('/api/checks/:id/toggle', async (request) => {
    const id = Number(request.params.id);
    db.prepare('UPDATE checks SET enabled = CASE enabled WHEN 1 THEN 0 ELSE 1 END WHERE id = ?').run(id);
    return db.prepare('SELECT * FROM checks WHERE id = ?').get(id);
  });

  app.delete<{ Params: { id: string } }>('/api/checks/:id', async (request) => {
    db.prepare('DELETE FROM checks WHERE id = ?').run(Number(request.params.id));
    return { ok: true };
  });



  app.post<{ Body: DiscoveryScanInput }>('/api/discovery/scan', async (request) => {
    const cidr = requiredString(request.body.cidr, 'cidr');
    const ports = Array.isArray(request.body.ports)
      ? request.body.ports
      : String(request.body.ports || DEFAULT_DISCOVERY_PORTS_TEXT).split(',').map(port => Number(port.trim()));
    const candidates = await scanCidr(cidr, ports);
    const upsert = db.prepare(`
      INSERT INTO discovery_candidates (ip_address, open_ports, guessed_kind, notes)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(ip_address) DO UPDATE SET
        open_ports = excluded.open_ports,
        guessed_kind = excluded.guessed_kind,
        notes = excluded.notes,
        last_seen_at = CURRENT_TIMESTAMP,
        status = CASE discovery_candidates.status WHEN 'ignored' THEN 'ignored' WHEN 'imported' THEN 'imported' ELSE 'new' END
    `);
    for (const candidate of candidates) upsert.run(candidate.ip_address, candidate.open_ports, candidate.guessed_kind, candidate.notes);
    return { scanned: cidr, found: candidates.length, candidates };
  });

  app.get('/api/discovery/candidates', async () => {
    return db.prepare(`
      SELECT *
      FROM discovery_candidates
      ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'reviewing' THEN 1 WHEN 'imported' THEN 2 ELSE 3 END, last_seen_at DESC
    `).all();
  });

  app.post<{ Body: DiscoveryCandidateInput }>('/api/discovery/candidates', async (request, reply) => {
    const body = request.body;
    const ipAddress = requiredString(body.ip_address, 'ip_address');
    const result = db.prepare(`
      INSERT INTO discovery_candidates (ip_address, hostname, open_ports, guessed_kind, notes)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(ip_address) DO UPDATE SET
        hostname = excluded.hostname,
        open_ports = excluded.open_ports,
        guessed_kind = excluded.guessed_kind,
        notes = excluded.notes,
        last_seen_at = CURRENT_TIMESTAMP,
        status = CASE discovery_candidates.status WHEN 'ignored' THEN 'ignored' ELSE 'new' END
    `).run(
      ipAddress,
      body.hostname?.trim() || null,
      body.open_ports?.trim() || '[]',
      body.guessed_kind?.trim() || 'unknown',
      body.notes?.trim() || ''
    );
    reply.status(201);
    return db.prepare('SELECT * FROM discovery_candidates WHERE ip_address = ?').get(ipAddress) ?? db.prepare('SELECT * FROM discovery_candidates WHERE id = ?').get(result.lastInsertRowid);
  });

  app.post<{ Params: { id: string } }>('/api/discovery/candidates/:id/ignore', async (request) => {
    db.prepare("UPDATE discovery_candidates SET status = 'ignored', last_seen_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(request.params.id));
    return db.prepare('SELECT * FROM discovery_candidates WHERE id = ?').get(Number(request.params.id));
  });

  app.post<{ Params: { id: string }; Body: { name?: string; kind?: string; criticality?: string } }>('/api/discovery/candidates/:id/import-device', async (request) => {
    const id = Number(request.params.id);
    const candidate = db.prepare('SELECT * FROM discovery_candidates WHERE id = ?').get(id) as { ip_address: string; hostname?: string; guessed_kind: string; notes: string } | undefined;
    if (!candidate) throw new Error('candidate not found');
    const name = request.body.name?.trim() || candidate.hostname || candidate.ip_address;
    const result = db.prepare(`
      INSERT INTO hosts (name, hostname, ip_address, kind, environment, criticality, notes)
      VALUES (?, ?, ?, ?, 'homelab', ?, ?)
    `).run(name, candidate.hostname || null, candidate.ip_address, request.body.kind?.trim() || candidate.guessed_kind || 'unknown', request.body.criticality?.trim() || 'normal', candidate.notes || 'Imported from discovery candidate.');
    db.prepare("UPDATE discovery_candidates SET status = 'imported', last_seen_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    return db.prepare('SELECT * FROM hosts WHERE id = ?').get(result.lastInsertRowid);
  });

  app.post('/api/checks/sync', async () => syncUrlChecks());
  app.post('/api/checks/run', async () => runHttpChecks());

  const __dirname = dirname(fileURLToPath(import.meta.url));
  const webDist = resolve(__dirname, '../../web/dist');
  if (options.serveStatic !== false && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, prefix: '/' });
    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url?.startsWith('/api/')) return reply.status(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}


async function startServer() {
  migrate();
  seed();
  const app = await createApp();
  const scheduledChecks = startScheduledChecks();

  const port = Number(process.env.PORT ?? 4010);
  const host = process.env.HOST ?? '127.0.0.1';
  const shutdown = async (signal: NodeJS.Signals) => {
    app.log.info({ signal }, 'shutting down');
    scheduledChecks?.stop();
    await app.close();
    db.close();
  };

  process.once('SIGTERM', () => {
    shutdown('SIGTERM').catch(error => {
      app.log.error(error, 'graceful shutdown failed');
      process.exitCode = 1;
    });
  });

  process.once('SIGINT', () => {
    shutdown('SIGINT').catch(error => {
      app.log.error(error, 'graceful shutdown failed');
      process.exitCode = 1;
    });
  });

  await app.listen({ port, host });
}

const isDirectRun = process.argv[1] ? resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (isDirectRun) await startServer();
