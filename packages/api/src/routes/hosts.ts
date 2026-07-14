import type { FastifyInstance } from 'fastify';
import { hostInputSchema, type HostInput } from '@homelab-ledger/shared';
import { db } from '../db.js';
import { notFound } from '../lib/httpErrors.js';

export async function registerHostRoutes(app: FastifyInstance) {
  app.get('/api/hosts', async () => {
    return db.prepare(`
      SELECT hosts.*, parent.name AS parent_host_name
      FROM hosts
      LEFT JOIN hosts AS parent ON parent.id = hosts.parent_host_id
      ORDER BY hosts.name
    `).all();
  });

  app.post<{ Body: HostInput }>('/api/hosts', async (request, reply) => {
    const body = hostInputSchema.parse(request.body);
    const name = body.name;
    const result = db.prepare(`
      INSERT INTO hosts (name, hostname, ip_address, kind, environment, criticality, parent_host_id, tags, purchase_date, warranty_expires_at, proxmox_vmid, backup_tier, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      name,
      body.hostname?.trim() || null,
      body.ip_address?.trim() || null,
      body.kind?.trim() || 'unknown',
      body.environment?.trim() || 'homelab',
      body.criticality?.trim() || 'normal',
      body.parent_host_id || null,
      body.tags?.trim() || '',
      body.purchase_date?.trim() || null,
      body.warranty_expires_at?.trim() || null,
      body.proxmox_vmid || null,
      body.backup_tier || '',
      body.notes?.trim() || ''
    );
    reply.status(201);
    return db.prepare('SELECT * FROM hosts WHERE id = ?').get(result.lastInsertRowid);
  });

  app.put<{ Params: { id: string }; Body: HostInput }>('/api/hosts/:id', async (request) => {
    const body = hostInputSchema.parse(request.body);
    const id = Number(request.params.id);
    if (!db.prepare('SELECT id FROM hosts WHERE id = ?').get(id)) throw notFound('Host');
    const name = body.name;
    db.prepare(`
      UPDATE hosts
      SET name = ?, hostname = ?, ip_address = ?, kind = ?, environment = ?, criticality = ?, parent_host_id = ?, tags = ?, purchase_date = ?, warranty_expires_at = ?, proxmox_vmid = ?, backup_tier = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      name,
      body.hostname?.trim() || null,
      body.ip_address?.trim() || null,
      body.kind?.trim() || 'unknown',
      body.environment?.trim() || 'homelab',
      body.criticality?.trim() || 'normal',
      body.parent_host_id || null,
      body.tags?.trim() || '',
      body.purchase_date?.trim() || null,
      body.warranty_expires_at?.trim() || null,
      body.proxmox_vmid || null,
      body.backup_tier || '',
      body.notes?.trim() || '',
      id
    );
    return db.prepare('SELECT * FROM hosts WHERE id = ?').get(id);
  });

  app.delete<{ Params: { id: string } }>('/api/hosts/:id', async (request) => {
    const result = db.prepare('DELETE FROM hosts WHERE id = ?').run(Number(request.params.id));
    if (result.changes === 0) throw notFound('Host');
    return { ok: true };
  });
}
