import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { checkInputSchema, type CheckInput } from '@homelab-ledger/shared';
import { db } from '../db.js';
import { runHttpChecks, syncUrlChecks } from '../checkRunner.js';

// Heartbeat checks use the target field as their ping token. Generated tokens
// are unguessable so the unauthenticated ping endpoint can't be brute-forced
// into a fake-healthy backup.
function resolveTarget(body: CheckInput) {
  if (body.kind === 'heartbeat' && !body.target) return `hb_${randomBytes(12).toString('hex')}`;
  if (!body.target) throw new Error('target is required');
  return body.target;
}

export async function registerCheckRoutes(app: FastifyInstance) {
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
        ) AS last_checked_at,
        (
          SELECT ROUND(100.0 * SUM(CASE WHEN recent.status = 'healthy' THEN 1 ELSE 0 END) / COUNT(*), 1)
          FROM (
            SELECT check_results.status FROM check_results
            WHERE check_results.check_id = checks.id
            ORDER BY check_results.checked_at DESC
            LIMIT 50
          ) AS recent
        ) AS uptime_percent,
        (
          SELECT GROUP_CONCAT(recent.latency_ms)
          FROM (
            SELECT check_results.latency_ms FROM check_results
            WHERE check_results.check_id = checks.id
            ORDER BY check_results.checked_at DESC
            LIMIT 20
          ) AS recent
        ) AS latency_series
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
    const target = resolveTarget(body);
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
    const target = resolveTarget(body);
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


  app.post('/api/checks/sync', async () => syncUrlChecks());
  app.post('/api/checks/run', async () => runHttpChecks());

  // Dead-man's-switch ping target. GET and POST both work so a bare curl in a
  // cron line or a backup tool's webhook hook can hit it. The next scheduled
  // run flips the check healthy; an overdue ping flips it down.
  const recordPing = (token: string) => {
    const result = db.prepare("UPDATE checks SET last_ping_at = ? WHERE kind = 'heartbeat' AND target = ?")
      .run(new Date().toISOString(), token);
    return result.changes > 0;
  };

  app.get<{ Params: { token: string } }>('/api/ping/:token', async (request, reply) => {
    if (!recordPing(request.params.token)) { reply.status(404); return { ok: false, error: 'Unknown ping token' }; }
    return { ok: true };
  });

  app.post<{ Params: { token: string } }>('/api/ping/:token', async (request, reply) => {
    if (!recordPing(request.params.token)) { reply.status(404); return { ok: false, error: 'Unknown ping token' }; }
    return { ok: true };
  });
}
