import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';
import { badRequest, notFound, requiredString } from '../lib/httpErrors.js';
import { inMaintenanceWindow } from '../lib/maintenance.js';
import { dispatchNotification } from '../lib/notifications.js';
import { pageParams, type PageQuery } from '../lib/pagination.js';

type IncidentInput = { title?: string; severity?: string; service_id?: number | null; notes?: string };

const SEVERITIES = new Set(['critical', 'warning', 'info']);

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

  // Manual incidents: the product plan always defined incidents as created by
  // failed checks *or by the operator* — power blips and disk swaps belong in
  // the ledger even when no check saw them.
  app.post<{ Body: IncidentInput }>('/api/incidents', async (request, reply) => {
    const body = request.body ?? {};
    const title = requiredString(body.title, 'title');
    if (body.severity !== undefined && !SEVERITIES.has(body.severity)) throw badRequest('severity must be critical, warning, or info');
    const severity = body.severity ?? 'warning';
    const serviceId = body.service_id || null;
    if (serviceId && !db.prepare('SELECT id FROM services WHERE id = ?').get(serviceId)) throw notFound('Service');
    const notes = body.notes?.trim() || 'Opened manually by the operator.';
    const result = db.prepare("INSERT INTO incidents (service_id, title, severity, status, notes) VALUES (?, ?, ?, 'open', ?)").run(serviceId, title, severity, notes);
    if (!inMaintenanceWindow(serviceId)) {
      dispatchNotification({ severity: severity === 'critical' ? 'critical' : severity === 'info' ? 'info' : 'warning', title, detail: notes, source: 'incidents' });
    }
    reply.status(201);
    return db.prepare('SELECT * FROM incidents WHERE id = ?').get(result.lastInsertRowid);
  });

  app.patch<{ Params: { id: string }; Body: IncidentInput }>('/api/incidents/:id', async (request) => {
    const id = Number(request.params.id);
    const existing = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id) as { title: string; severity: string; notes: string } | undefined;
    if (!existing) throw notFound('Incident');
    const body = request.body ?? {};
    const title = body.title !== undefined ? requiredString(body.title, 'title') : existing.title;
    if (body.severity !== undefined && !SEVERITIES.has(body.severity)) throw badRequest('severity must be critical, warning, or info');
    const severity = body.severity ?? existing.severity;
    const notes = body.notes !== undefined ? String(body.notes) : existing.notes;
    db.prepare('UPDATE incidents SET title = ?, severity = ?, notes = ? WHERE id = ?').run(title, severity, notes, id);
    return db.prepare('SELECT * FROM incidents WHERE id = ?').get(id);
  });

  app.post<{ Params: { id: string } }>('/api/incidents/:id/reopen', async (request) => {
    const id = Number(request.params.id);
    const existing = db.prepare('SELECT status FROM incidents WHERE id = ?').get(id) as { status: string } | undefined;
    if (!existing) throw notFound('Incident');
    if (existing.status === 'open') throw badRequest('Incident is already open');
    db.prepare("UPDATE incidents SET status = 'open', resolved_at = NULL, acknowledged_at = NULL, notes = notes || ? WHERE id = ?")
      .run('\nReopened by the operator.', id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/incidents/:id/unacknowledge', async (request) => {
    const id = Number(request.params.id);
    if (!db.prepare('SELECT id FROM incidents WHERE id = ?').get(id)) throw notFound('Incident');
    db.prepare('UPDATE incidents SET acknowledged_at = NULL WHERE id = ?').run(id);
    return { ok: true };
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
