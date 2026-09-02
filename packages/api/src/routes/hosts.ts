import type { FastifyInstance } from 'fastify';
import { hostInputSchema, hostInterfaceInputSchema, type HostInput, type HostInterfaceInput } from '@homelab-ledger/shared';
import { db } from '../db.js';
import { notFound } from '../lib/httpErrors.js';

type HostRow = Record<string, unknown> & { id: number };
type InterfaceRow = Record<string, unknown> & { host_id: number };

function hostsWithInterfaces(hosts: HostRow[]) {
  if (hosts.length === 0) return hosts;
  const interfaces = db.prepare(`
    SELECT *
    FROM host_interfaces
    WHERE host_id IN (${hosts.map(() => '?').join(',')})
    ORDER BY vlan, role, ip_address
  `).all(...hosts.map(host => host.id)) as InterfaceRow[];
  const byHost = new Map<number, InterfaceRow[]>();
  for (const row of interfaces) {
    if (!byHost.has(row.host_id)) byHost.set(row.host_id, []);
    byHost.get(row.host_id)!.push(row);
  }
  return hosts.map(host => ({ ...host, interfaces: byHost.get(host.id) ?? [] }));
}

export async function registerHostRoutes(app: FastifyInstance) {
  app.get('/api/hosts', async () => {
    const hosts = db.prepare(`
      SELECT hosts.*, parent.name AS parent_host_name
      FROM hosts
      LEFT JOIN hosts AS parent ON parent.id = hosts.parent_host_id
      ORDER BY hosts.name
    `).all() as HostRow[];
    return hostsWithInterfaces(hosts);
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
    return hostsWithInterfaces([db.prepare('SELECT * FROM hosts WHERE id = ?').get(result.lastInsertRowid) as HostRow])[0];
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
    return hostsWithInterfaces([db.prepare('SELECT * FROM hosts WHERE id = ?').get(id) as HostRow])[0];
  });

  app.delete<{ Params: { id: string } }>('/api/hosts/:id', async (request) => {
    const result = db.prepare('DELETE FROM hosts WHERE id = ?').run(Number(request.params.id));
    if (result.changes === 0) throw notFound('Host');
    return { ok: true };
  });

  app.post<{ Params: { id: string }; Body: HostInterfaceInput }>('/api/hosts/:id/interfaces', async (request, reply) => {
    const hostId = Number(request.params.id);
    const body = hostInterfaceInputSchema.parse(request.body);
    const host = db.prepare('SELECT id FROM hosts WHERE id = ?').get(hostId);
    if (!host) throw new Error('host not found');
    const result = db.prepare(`
      INSERT INTO host_interfaces (host_id, ip_address, hostname, mac_address, vlan, role, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(host_id, ip_address) DO UPDATE SET
        hostname = excluded.hostname,
        mac_address = excluded.mac_address,
        vlan = excluded.vlan,
        role = excluded.role,
        notes = excluded.notes,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      hostId,
      body.ip_address,
      body.hostname?.trim() || null,
      body.mac_address?.trim() || null,
      body.vlan?.trim() || '',
      body.role?.trim() || '',
      body.notes?.trim() || ''
    );
    reply.status(201);
    return db.prepare('SELECT * FROM host_interfaces WHERE id = ? OR (host_id = ? AND ip_address = ?) ORDER BY id DESC LIMIT 1').get(result.lastInsertRowid, hostId, body.ip_address);
  });

  app.put<{ Params: { id: string; interfaceId: string }; Body: HostInterfaceInput }>('/api/hosts/:id/interfaces/:interfaceId', async (request) => {
    const hostId = Number(request.params.id);
    const interfaceId = Number(request.params.interfaceId);
    const body = hostInterfaceInputSchema.parse(request.body);
    db.prepare(`
      UPDATE host_interfaces
      SET ip_address = ?, hostname = ?, mac_address = ?, vlan = ?, role = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND host_id = ?
    `).run(
      body.ip_address,
      body.hostname?.trim() || null,
      body.mac_address?.trim() || null,
      body.vlan?.trim() || '',
      body.role?.trim() || '',
      body.notes?.trim() || '',
      interfaceId,
      hostId
    );
    return db.prepare('SELECT * FROM host_interfaces WHERE id = ? AND host_id = ?').get(interfaceId, hostId);
  });

  app.delete<{ Params: { id: string; interfaceId: string } }>('/api/hosts/:id/interfaces/:interfaceId', async (request) => {
    db.prepare('DELETE FROM host_interfaces WHERE id = ? AND host_id = ?').run(Number(request.params.interfaceId), Number(request.params.id));
    return { ok: true };
  });
}
