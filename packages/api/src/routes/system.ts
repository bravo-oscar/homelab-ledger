import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';
import { getCheckRunnerStatus } from '../checkRunner.js';
import { pageParams, type PageQuery } from '../lib/pagination.js';
import { buildNotificationPreview, deliverNotification, notificationConfig } from '../lib/notifications.js';
import { getProxmoxDashboard } from '../proxmoxClient.js';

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
