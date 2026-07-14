import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';
import { badRequest, notFound } from '../lib/httpErrors.js';
import { pageParams, type PageQuery } from '../lib/pagination.js';

export async function registerIncidentsRoutes(app: FastifyInstance) {
  app.get<{ Querystring: PageQuery }>('/api/incidents', async (request) => {
    const { limit, offset } = pageParams(request.query, { limit: 50, maxLimit: 500 });
    return db.prepare(`
      SELECT incidents.*, services.name AS service_name, root_service.name AS root_service_name
      FROM incidents
      LEFT JOIN services ON services.id = incidents.service_id
      LEFT JOIN incidents AS root ON root.id = incidents.root_incident_id
      LEFT JOIN services AS root_service ON root_service.id = root.service_id
      ORDER BY incidents.opened_at DESC, incidents.id DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset);
  });

  app.post<{ Params: { id: string } }>('/api/incidents/:id/resolve', async (request) => {
    const result = db.prepare("UPDATE incidents SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(request.params.id));
    if (result.changes === 0) throw notFound('Incident');
    return { ok: true };
  });

  // Acknowledged = "an operator has seen this and is on it". The incident
  // stays open; the UI just stops shouting about it. Acknowledging an
  // already-resolved incident stays a quiet no-op.
  app.post<{ Params: { id: string } }>('/api/incidents/:id/acknowledge', async (request) => {
    const id = Number(request.params.id);
    if (!db.prepare('SELECT id FROM incidents WHERE id = ?').get(id)) throw notFound('Incident');
    db.prepare("UPDATE incidents SET acknowledged_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'open'").run(id);
    return { ok: true };
  });

  app.get('/api/maintenance-windows', async () => {
    return db.prepare(`
      SELECT maintenance_windows.*, services.name AS service_name,
        CASE WHEN starts_at <= datetime('now') AND ends_at > datetime('now') THEN 1 ELSE 0 END AS active
      FROM maintenance_windows
      LEFT JOIN services ON services.id = maintenance_windows.service_id
      WHERE ends_at > datetime('now', '-1 day')
      ORDER BY ends_at DESC
      LIMIT 50
    `).all();
  });

  app.post<{ Body: { service_id?: number | null; label?: string; duration_minutes?: number } }>('/api/maintenance-windows', async (request, reply) => {
    const body = request.body ?? {};
    const minutes = Number(body.duration_minutes ?? 60);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 7 * 24 * 60) throw badRequest('duration_minutes must be between 1 and 10080');
    const result = db.prepare(`
      INSERT INTO maintenance_windows (service_id, label, starts_at, ends_at)
      VALUES (?, ?, datetime('now'), datetime('now', ?))
    `).run(body.service_id || null, (body.label ?? '').trim(), `+${Math.round(minutes)} minutes`);
    reply.status(201);
    return db.prepare('SELECT * FROM maintenance_windows WHERE id = ?').get(result.lastInsertRowid);
  });

  app.delete<{ Params: { id: string } }>('/api/maintenance-windows/:id', async (request) => {
    const result = db.prepare('DELETE FROM maintenance_windows WHERE id = ?').run(Number(request.params.id));
    if (result.changes === 0) throw notFound('Maintenance window');
    return { ok: true };
  });
}
