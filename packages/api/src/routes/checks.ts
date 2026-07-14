import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { checkInputSchema, type CheckInput } from '@homelab-ledger/shared';
import { db } from '../db.js';
import { runCheckById, runHttpChecks, syncUrlChecks } from '../checkRunner.js';
import { badRequest, notFound } from '../lib/httpErrors.js';

type CheckIdentity = { service_id: number; kind: string; target: string };

// Heartbeat checks use the target field as their ping token. Generated tokens
// are unguessable so the unauthenticated ping endpoint can't be brute-forced
// into a fake-healthy backup.
function newHeartbeatToken() {
  return `hb_${randomBytes(12).toString('hex')}`;
}

function resolveTarget(body: CheckInput) {
  if (body.kind === 'heartbeat' && !body.target) return newHeartbeatToken();
  if (!body.target) throw badRequest('target is required');
  return body.target;
}

// A tombstone stops syncUrlChecks from recreating a derived check the
// operator deleted or re-targeted. Explicitly re-creating the same check
// clears it again.
function rememberTombstone(check: CheckIdentity) {
  db.prepare(`
    INSERT INTO check_tombstones (service_id, kind, target)
    VALUES (?, ?, ?)
    ON CONFLICT(service_id, kind, target) DO UPDATE SET deleted_at = CURRENT_TIMESTAMP
  `).run(check.service_id, check.kind, check.target);
}

function clearTombstone(check: CheckIdentity) {
  db.prepare('DELETE FROM check_tombstones WHERE service_id = ? AND kind = ? AND target = ?')
    .run(check.service_id, check.kind, check.target);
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
    const kind = body.kind || 'http';
    const result = db.prepare(`
      INSERT INTO checks (service_id, kind, target, interval_seconds, enabled)
      VALUES (?, ?, ?, ?, ?)
    `).run(body.service_id, kind, target, body.interval_seconds || 300, body.enabled === false || body.enabled === 0 ? 0 : 1);
    clearTombstone({ service_id: body.service_id, kind, target });
    reply.status(201);
    return db.prepare('SELECT * FROM checks WHERE id = ?').get(result.lastInsertRowid);
  });

  app.put<{ Params: { id: string }; Body: CheckInput }>('/api/checks/:id', async (request) => {
    const body = checkInputSchema.parse(request.body);
    const id = Number(request.params.id);
    const existing = db.prepare('SELECT service_id, kind, target FROM checks WHERE id = ?').get(id) as CheckIdentity | undefined;
    if (!existing) throw notFound('Check');
    const kind = body.kind || 'http';
    // Editing a heartbeat without supplying a target keeps the existing ping
    // token — silently rotating it would break every cron line that curls
    // the old URL. Rotation is explicit via /rotate-token below.
    const target = kind === 'heartbeat' && !body.target && existing.kind === 'heartbeat'
      ? existing.target
      : resolveTarget(body);
    db.prepare(`
      UPDATE checks
      SET service_id = ?, kind = ?, target = ?, interval_seconds = ?, enabled = ?
      WHERE id = ?
    `).run(
      body.service_id,
      kind,
      target,
      body.interval_seconds || 300,
      body.enabled === false || body.enabled === 0 ? 0 : 1,
      id
    );
    // Re-targeting leaves the old identity derivable from the service's URL
    // fields; tombstone it so the scheduler's sync doesn't bring it back.
    if (existing.service_id !== body.service_id || existing.kind !== kind || existing.target !== target) {
      rememberTombstone(existing);
      clearTombstone({ service_id: body.service_id, kind, target });
    }
    return db.prepare('SELECT * FROM checks WHERE id = ?').get(id);
  });

  app.post<{ Params: { id: string } }>('/api/checks/:id/toggle', async (request) => {
    const id = Number(request.params.id);
    const result = db.prepare('UPDATE checks SET enabled = CASE enabled WHEN 1 THEN 0 ELSE 1 END WHERE id = ?').run(id);
    if (result.changes === 0) throw notFound('Check');
    return db.prepare('SELECT * FROM checks WHERE id = ?').get(id);
  });

  // Invalidates the old ping token immediately and re-arms the check: it sits
  // at `unknown` until the job proves it can reach the new URL, instead of
  // staying green on pings that no longer arrive.
  app.post<{ Params: { id: string } }>('/api/checks/:id/rotate-token', async (request) => {
    const id = Number(request.params.id);
    const existing = db.prepare('SELECT kind FROM checks WHERE id = ?').get(id) as { kind: string } | undefined;
    if (!existing) throw notFound('Check');
    if (existing.kind !== 'heartbeat') throw badRequest('Only heartbeat checks have a ping token to rotate');
    db.prepare('UPDATE checks SET target = ?, last_ping_at = NULL WHERE id = ?').run(newHeartbeatToken(), id);
    return db.prepare('SELECT * FROM checks WHERE id = ?').get(id);
  });

  app.delete<{ Params: { id: string } }>('/api/checks/:id', async (request) => {
    const id = Number(request.params.id);
    const existing = db.prepare('SELECT service_id, kind, target FROM checks WHERE id = ?').get(id) as CheckIdentity | undefined;
    if (!existing) throw notFound('Check');
    rememberTombstone(existing);
    db.prepare('DELETE FROM checks WHERE id = ?').run(id);
    return { ok: true };
  });


  app.post('/api/checks/sync', async () => syncUrlChecks());
  app.post('/api/checks/run', async () => runHttpChecks());

  app.post<{ Params: { id: string } }>('/api/checks/:id/run', async (request) => {
    const result = await runCheckById(Number(request.params.id));
    if (!result) throw notFound('Check');
    return result;
  });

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
