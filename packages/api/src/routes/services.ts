import type { FastifyInstance } from 'fastify';
import { serviceInputSchema, type ServiceInput } from '@homelab-ledger/shared';
import { db } from '../db.js';
import { derivedChecksForService, syncUrlChecks, type DerivableService } from '../checkRunner.js';
import { notFound } from '../lib/httpErrors.js';

function derivableService(id: number): DerivableService | undefined {
  return db.prepare(`
    SELECT services.id, services.kind, services.url, services.port, services.desired_hostname, services.proxy_mode,
      hosts.ip_address AS host_ip, hosts.hostname
    FROM services
    LEFT JOIN hosts ON hosts.id = services.host_id
    WHERE services.id = ?
  `).get(id) as DerivableService | undefined;
}

export async function registerServiceRoutes(app: FastifyInstance) {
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
      INSERT INTO services (host_id, name, kind, url, port, criticality, backup_policy, backup_method, snapshot_policy, rollback_plan, runbook, desired_hostname, exposure, proxy_mode, tls_mode, target_scheme, target_host, target_port, tags, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      body.tags?.trim() || '',
      body.notes?.trim() || ''
    );

    // Derive URL/route/port checks immediately instead of waiting for the
    // next scheduler tick; tombstones keep this from resurrecting deletions.
    syncUrlChecks();

    reply.status(201);
    return db.prepare('SELECT * FROM services WHERE id = ?').get(result.lastInsertRowid);
  });

  app.put<{ Params: { id: string }; Body: ServiceInput }>('/api/services/:id', async (request) => {
    const body = serviceInputSchema.parse(request.body);
    const id = Number(request.params.id);
    const before = derivableService(id);
    if (!before) throw notFound('Service');
    const name = body.name;
    db.prepare(`
      UPDATE services
      SET host_id = ?, name = ?, kind = ?, url = ?, port = ?, criticality = ?, backup_policy = ?, backup_method = ?, snapshot_policy = ?, rollback_plan = ?, runbook = ?, desired_hostname = ?, exposure = ?, proxy_mode = ?, tls_mode = ?, target_scheme = ?, target_host = ?, target_port = ?, tags = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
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
      body.tags?.trim() || '',
      body.notes?.trim() || '',
      id
    );

    // Prune checks derived from URL/route/port values this update removed —
    // left in place they keep probing the old target and drag status down.
    const after = derivableService(id);
    const afterKeys = new Set(derivedChecksForService(after ?? { id }).map(check => `${check.kind}:${check.target}`));
    for (const stale of derivedChecksForService(before)) {
      if (!afterKeys.has(`${stale.kind}:${stale.target}`)) {
        db.prepare('DELETE FROM checks WHERE service_id = ? AND kind = ? AND target = ?').run(id, stale.kind, stale.target);
      }
    }
    syncUrlChecks();

    return db.prepare('SELECT * FROM services WHERE id = ?').get(id);
  });

  app.delete<{ Params: { id: string } }>('/api/services/:id', async (request) => {
    const id = Number(request.params.id);
    const existing = db.prepare('SELECT id FROM services WHERE id = ?').get(id);
    if (!existing) throw notFound('Service');
    // ON DELETE SET NULL would orphan these with no path to auto-resolve
    // (resolution requires a healthy check on the service).
    db.prepare("UPDATE incidents SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP, notes = notes || ? WHERE service_id = ? AND status = 'open'")
      .run('\nResolved automatically: service was deleted from the ledger.', id);
    db.prepare('DELETE FROM services WHERE id = ?').run(id);
    return { ok: true };
  });
}
