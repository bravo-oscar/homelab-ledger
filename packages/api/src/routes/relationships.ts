import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';
import { badRequest, notFound } from '../lib/httpErrors.js';

type DependencyInput = {
  service_id?: number;
  depends_on_service_id?: number;
  notes?: string;
};

type ServiceRow = {
  id: number;
  name: string;
  kind: string;
  host_name?: string | null;
  backup_policy: string;
  backup_method: string;
  proxy_mode: string;
  notes: string;
};

type StarterDependency = { service_id: number; depends_on_service_id: number; notes: string };

function serviceHaystack(service: ServiceRow) {
  return [service.name, service.kind, service.host_name, service.backup_policy, service.backup_method, service.proxy_mode, service.notes].join(' ').toLowerCase();
}

function findService(services: ServiceRow[], terms: string[]) {
  return services.find(service => terms.some(term => serviceHaystack(service).includes(term)));
}

function pushDependency(items: StarterDependency[], service: ServiceRow | undefined, upstream: ServiceRow | undefined, notes: string) {
  if (!service || !upstream || service.id === upstream.id) return;
  if (items.some(item => item.service_id === service.id && item.depends_on_service_id === upstream.id)) return;
  items.push({ service_id: service.id, depends_on_service_id: upstream.id, notes });
}

function buildStarterDependencies(services: ServiceRow[]) {
  const proxmox = findService(services, ['proxmox', 'pve']);
  const pbs = findService(services, ['proxmox backup', 'pbs', 'backup server']);
  const caddy = findService(services, ['caddy', 'proxy']);
  const ugreen = findService(services, ['ugreen']);
  const unraid = findService(services, ['unraid']);
  const items: StarterDependency[] = [];

  pushDependency(items, pbs, ugreen, 'PBS datastore lives on NAS-backed storage.');
  pushDependency(items, caddy, proxmox, 'Caddy gateway is hosted on Proxmox infrastructure.');

  for (const service of services) {
    const haystack = serviceHaystack(service);
    const isCore = [proxmox, pbs, caddy, ugreen, unraid].some(core => core?.id === service.id);
    if (isCore) continue;
    if (service.proxy_mode === 'caddy') pushDependency(items, service, caddy, 'Clean web route depends on Caddy reverse proxy.');
    if (haystack.includes('pbs') || haystack.includes('backup')) pushDependency(items, service, pbs, 'Backup posture depends on Proxmox Backup Server.');
    if (haystack.includes('proxmox') || haystack.includes('lxc') || haystack.includes('vm')) pushDependency(items, service, proxmox, 'Workload depends on Proxmox host availability.');
    if (haystack.includes('media') || haystack.includes('arr') || haystack.includes('jellyfin') || haystack.includes('nextcloud')) pushDependency(items, service, unraid, 'Storage/app stack depends on NAS services.');
  }

  return items;
}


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


  app.post<{ Querystring: { apply?: string } }>('/api/dependencies/starter-pack', async (request) => {
    const services = db.prepare(`
      SELECT services.id, services.name, services.kind, hosts.name AS host_name, services.backup_policy, services.backup_method, services.proxy_mode, services.notes
      FROM services
      LEFT JOIN hosts ON hosts.id = services.host_id
      ORDER BY services.name
    `).all() as ServiceRow[];
    const candidates = buildStarterDependencies(services);
    const existing = db.prepare('SELECT service_id, depends_on_service_id FROM dependencies').all() as Array<{ service_id: number; depends_on_service_id: number }>;
    const creates = candidates.filter(candidate => !existing.some(item => item.service_id === candidate.service_id && item.depends_on_service_id === candidate.depends_on_service_id));

    if (request.query.apply === 'true') {
      db.exec('BEGIN IMMEDIATE');
      try {
        const upsert = db.prepare(`
          INSERT INTO dependencies (service_id, depends_on_service_id, notes)
          VALUES (?, ?, ?)
          ON CONFLICT(service_id, depends_on_service_id) DO UPDATE SET notes = excluded.notes
        `);
        for (const item of creates) upsert.run(item.service_id, item.depends_on_service_id, item.notes);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }

    const byId = new Map(services.map(service => [service.id, service.name]));
    return {
      apply: request.query.apply === 'true',
      candidates: creates.map(item => ({ ...item, service_name: byId.get(item.service_id), depends_on_service_name: byId.get(item.depends_on_service_id) })),
      created: request.query.apply === 'true' ? creates.length : 0,
      message: request.query.apply === 'true' ? `Created/updated ${creates.length} starter dependencies.` : 'Preview only. Re-run with ?apply=true to create these relationships.'
    };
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
    if (!body.service_id || !body.depends_on_service_id) throw badRequest('service_id and depends_on_service_id are required');
    if (body.service_id === body.depends_on_service_id) throw badRequest('service cannot depend on itself');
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
    const result = db.prepare('DELETE FROM dependencies WHERE id = ?').run(Number(request.params.id));
    if (result.changes === 0) throw notFound('Dependency');
    return { ok: true };
  });
}
