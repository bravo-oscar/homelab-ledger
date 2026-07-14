import { createReadStream, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { db, dbPath } from '../db.js';
import { getCheckRunnerStatus } from '../checkRunner.js';
import { notFound } from '../lib/httpErrors.js';
import { pageParams, type PageQuery } from '../lib/pagination.js';
import { buildNotificationPreview, deliverNotification, notificationConfig } from '../lib/notifications.js';
import { schedulerStatuses } from '../lib/schedulerStatus.js';
import { createSelfBackup, listSelfBackups, selfBackupDir } from '../lib/selfBackup.js';
import { getProxmoxDashboard } from '../proxmoxClient.js';

const packageInfo = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version?: string };

const COUNTED_TABLES = ['hosts', 'services', 'checks', 'check_results', 'incidents', 'dependencies', 'recovery_points', 'backup_artifacts', 'audit_log', 'notification_log'] as const;

export async function registerSystemRoutes(app: FastifyInstance, startedAt: number) {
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

  app.get<{ Querystring: PageQuery }>('/api/audit-log', async (request) => {
    const { limit, offset } = pageParams(request.query, { limit: 200, maxLimit: 1000 });
    return db.prepare(`
      SELECT id, occurred_at, actor, source, action, entity_type, entity_id, request_id, notes
      FROM audit_log
      ORDER BY occurred_at DESC, id DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset);
  });

  app.get('/api/notifications/preview', async () => buildNotificationPreview());

  app.get<{ Querystring: PageQuery }>('/api/notifications/history', async (request) => {
    const { limit, offset } = pageParams(request.query, { limit: 100, maxLimit: 500 });
    return db.prepare('SELECT * FROM notification_log ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?').all(limit, offset);
  });

  // The ledger's own health card: version, database size, row counts, and
  // the last run of every background scheduler.
  app.get('/api/system/info', async () => {
    const counts: Record<string, number> = {};
    for (const table of COUNTED_TABLES) {
      counts[table] = (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;
    }
    let dbSizeBytes: number | null = null;
    try {
      dbSizeBytes = statSync(dbPath).size;
    } catch {
      // In-memory or freshly-created databases may not stat cleanly.
    }
    const backups = listSelfBackups();
    return {
      version: packageInfo.version ?? 'unknown',
      dbPath,
      dbSizeBytes,
      counts,
      schedulers: { checks: getCheckRunnerStatus(), ...schedulerStatuses() },
      backups: { count: backups.length, latest: backups[0] ?? null, dir: selfBackupDir() }
    };
  });

  // Prometheus text exposition, dependency-free. Service/check status use a
  // one-hot gauge per state so alerts can match on labels.
  app.get('/metrics', async (_request, reply) => {
    const escape = (value: unknown) => String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
    const lines: string[] = [];
    const push = (name: string, help: string, type: 'gauge' | 'counter', rows: Array<{ labels?: Record<string, unknown>; value: number }>) => {
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
      for (const row of rows) {
        const labels = row.labels ? `{${Object.entries(row.labels).map(([key, value]) => `${key}="${escape(value)}"`).join(',')}}` : '';
        lines.push(`${name}${labels} ${row.value}`);
      }
    };

    push('ledger_info', 'Build information.', 'gauge', [{ labels: { version: packageInfo.version ?? 'unknown' }, value: 1 }]);
    for (const table of ['hosts', 'services', 'checks', 'incidents'] as const) {
      const count = (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;
      push(`ledger_${table}_total`, `Rows in ${table}.`, 'gauge', [{ value: count }]);
    }
    const openIncidents = (db.prepare("SELECT COUNT(*) AS count FROM incidents WHERE status = 'open'").get() as { count: number }).count;
    push('ledger_open_incidents', 'Currently open incidents.', 'gauge', [{ value: openIncidents }]);

    const services = db.prepare('SELECT name, status FROM services').all() as Array<{ name: string; status: string }>;
    push('ledger_service_status', 'Service status as one-hot labels.', 'gauge', services.flatMap(service =>
      ['healthy', 'degraded', 'down', 'unknown'].map(status => ({ labels: { service: service.name, status }, value: service.status === status ? 1 : 0 }))
    ));

    let dbSize = 0;
    try {
      dbSize = statSync(dbPath).size;
    } catch {
      // Unstat-able database: report 0 rather than failing the scrape.
    }
    push('ledger_db_size_bytes', 'SQLite database size.', 'gauge', [{ value: dbSize }]);

    const schedulerRows = Object.entries({ checks: getCheckRunnerStatus(), ...schedulerStatuses() })
      .map(([name, status]) => {
        const completed = (status as { lastCompletedAt?: string | null }).lastCompletedAt;
        const at = completed ? Date.parse(completed) : NaN;
        return { labels: { scheduler: name }, value: Number.isNaN(at) ? 0 : Math.floor(at / 1000) };
      });
    push('ledger_scheduler_last_success_timestamp_seconds', 'Unix time of each scheduler\'s last successful run (0 = never).', 'gauge', schedulerRows);

    reply.header('content-type', 'text/plain; version=0.0.4; charset=utf-8');
    return `${lines.join('\n')}\n`;
  });

  app.post('/api/system/backup', async (_request, reply) => {
    const info = createSelfBackup();
    reply.status(201);
    return { ok: true, ...info };
  });

  app.get('/api/system/backups', async () => listSelfBackups());

  app.get<{ Params: { name: string } }>('/api/system/backups/:name/download', async (request, reply) => {
    const name = request.params.name;
    // Membership in the real listing doubles as path-traversal protection.
    if (!listSelfBackups().some(backup => backup.name === name)) throw notFound('Backup');
    reply.header('content-type', 'application/octet-stream');
    reply.header('content-disposition', `attachment; filename="${name}"`);
    return reply.send(createReadStream(join(selfBackupDir(), name)));
  });

  // Sends one test message through the configured provider. With dry run on
  // (the default) this only reports what WOULD happen, so it is always safe.
  app.post('/api/notifications/test', async () => {
    const result = await deliverNotification({
      severity: 'info',
      title: 'Homelab Ledger test notification',
      detail: 'If you can read this, notification delivery works.',
      source: 'system'
    });
    return { ...result, config: notificationConfig() };
  });

  app.get('/api/summary', async () => {
    const hosts = db.prepare('SELECT COUNT(*) as count FROM hosts').get();
    const services = db.prepare('SELECT COUNT(*) as count FROM services').get();
    const openIncidents = db.prepare("SELECT COUNT(*) as count FROM incidents WHERE status = 'open'").get();
    const statuses = db.prepare('SELECT status, COUNT(*) as count FROM services GROUP BY status ORDER BY status').all();
    const critical = db.prepare("SELECT COUNT(*) as count FROM services WHERE criticality IN ('critical', 'high')").get();
    return { hosts, services, openIncidents, critical, statuses };
  });
}
