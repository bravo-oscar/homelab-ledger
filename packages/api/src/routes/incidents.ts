import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';

export async function registerIncidentsRoutes(app: FastifyInstance) {
  app.get('/api/incidents', async () => {
    return db.prepare(`
      SELECT incidents.*, services.name AS service_name, root_service.name AS root_service_name
      FROM incidents
      LEFT JOIN services ON services.id = incidents.service_id
      LEFT JOIN incidents AS root ON root.id = incidents.root_incident_id
      LEFT JOIN services AS root_service ON root_service.id = root.service_id
      ORDER BY incidents.opened_at DESC
      LIMIT 50
    `).all();
  });

  app.post<{ Params: { id: string } }>('/api/incidents/:id/resolve', async (request) => {
    db.prepare("UPDATE incidents SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(request.params.id));
    return { ok: true };
  });
}
