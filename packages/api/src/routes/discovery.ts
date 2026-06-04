import type { FastifyInstance } from 'fastify';
import { DEFAULT_DISCOVERY_PORTS_TEXT } from '@homelab-ledger/shared';
import { db } from '../db.js';
import { scanCidr } from '../discoveryScanner.js';

type DiscoveryScanInput = {
  cidr?: string;
  ports?: number[] | string;
};

type DiscoveryCandidateInput = {
  ip_address?: string;
  hostname?: string;
  open_ports?: string;
  guessed_kind?: string;
  notes?: string;
};

function requiredString(value: unknown, field: string) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} is required`);
  }
  return value.trim();
}

export async function registerDiscoveryRoutes(app: FastifyInstance) {
  app.post<{ Body: DiscoveryScanInput }>('/api/discovery/scan', async (request) => {
    const cidr = requiredString(request.body.cidr, 'cidr');
    const ports = Array.isArray(request.body.ports)
      ? request.body.ports
      : String(request.body.ports || DEFAULT_DISCOVERY_PORTS_TEXT).split(',').map(port => Number(port.trim()));
    const candidates = await scanCidr(cidr, ports);
    const upsert = db.prepare(`
      INSERT INTO discovery_candidates (ip_address, open_ports, guessed_kind, notes)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(ip_address) DO UPDATE SET
        open_ports = excluded.open_ports,
        guessed_kind = excluded.guessed_kind,
        notes = excluded.notes,
        last_seen_at = CURRENT_TIMESTAMP,
        status = CASE discovery_candidates.status WHEN 'ignored' THEN 'ignored' WHEN 'imported' THEN 'imported' ELSE 'new' END
    `);
    for (const candidate of candidates) upsert.run(candidate.ip_address, candidate.open_ports, candidate.guessed_kind, candidate.notes);
    return { scanned: cidr, found: candidates.length, candidates };
  });

  app.get('/api/discovery/candidates', async () => {
    return db.prepare(`
      SELECT *
      FROM discovery_candidates
      ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'reviewing' THEN 1 WHEN 'imported' THEN 2 ELSE 3 END, last_seen_at DESC
    `).all();
  });

  app.post<{ Body: DiscoveryCandidateInput }>('/api/discovery/candidates', async (request, reply) => {
    const body = request.body;
    const ipAddress = requiredString(body.ip_address, 'ip_address');
    const result = db.prepare(`
      INSERT INTO discovery_candidates (ip_address, hostname, open_ports, guessed_kind, notes)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(ip_address) DO UPDATE SET
        hostname = excluded.hostname,
        open_ports = excluded.open_ports,
        guessed_kind = excluded.guessed_kind,
        notes = excluded.notes,
        last_seen_at = CURRENT_TIMESTAMP,
        status = CASE discovery_candidates.status WHEN 'ignored' THEN 'ignored' ELSE 'new' END
    `).run(
      ipAddress,
      body.hostname?.trim() || null,
      body.open_ports?.trim() || '[]',
      body.guessed_kind?.trim() || 'unknown',
      body.notes?.trim() || ''
    );
    reply.status(201);
    return db.prepare('SELECT * FROM discovery_candidates WHERE ip_address = ?').get(ipAddress) ?? db.prepare('SELECT * FROM discovery_candidates WHERE id = ?').get(result.lastInsertRowid);
  });

  app.post<{ Params: { id: string } }>('/api/discovery/candidates/:id/ignore', async (request) => {
    db.prepare("UPDATE discovery_candidates SET status = 'ignored', last_seen_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(request.params.id));
    return db.prepare('SELECT * FROM discovery_candidates WHERE id = ?').get(Number(request.params.id));
  });

  app.post<{ Params: { id: string }; Body: { name?: string; kind?: string; criticality?: string } }>('/api/discovery/candidates/:id/import-device', async (request) => {
    const id = Number(request.params.id);
    const candidate = db.prepare('SELECT * FROM discovery_candidates WHERE id = ?').get(id) as { ip_address: string; hostname?: string; guessed_kind: string; notes: string } | undefined;
    if (!candidate) throw new Error('candidate not found');
    const name = request.body.name?.trim() || candidate.hostname || candidate.ip_address;
    const result = db.prepare(`
      INSERT INTO hosts (name, hostname, ip_address, kind, environment, criticality, notes)
      VALUES (?, ?, ?, ?, 'homelab', ?, ?)
    `).run(name, candidate.hostname || null, candidate.ip_address, request.body.kind?.trim() || candidate.guessed_kind || 'unknown', request.body.criticality?.trim() || 'normal', candidate.notes || 'Imported from discovery candidate.');
    db.prepare("UPDATE discovery_candidates SET status = 'imported', last_seen_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    return db.prepare('SELECT * FROM hosts WHERE id = ?').get(result.lastInsertRowid);
  });

}
