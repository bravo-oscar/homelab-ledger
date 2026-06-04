import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';

type DependencyInput = {
  service_id?: number;
  depends_on_service_id?: number;
  notes?: string;
};

export async function registerRelationshipsRoutes(app: FastifyInstance) {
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
}
