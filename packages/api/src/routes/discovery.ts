import type { FastifyInstance } from 'fastify';
import { DEFAULT_DISCOVERY_PORTS_TEXT } from '@homelab-ledger/shared';
import { db } from '../db.js';
import { scanCidr, validateScanInput } from '../discoveryScanner.js';
import { badRequest, HttpError, notFound, requiredString } from '../lib/httpErrors.js';
import { markSchedulerDone, markSchedulerStart } from '../lib/schedulerStatus.js';

export type ScanJobStatus = {
  running: boolean;
  cidr: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  found: number | null;
  error: string | null;
};

// One scan at a time; the job runs detached so a /24 sweep no longer holds an
// HTTP request open for minutes. The UI polls /api/discovery/scan/status.
let scanJob: ScanJobStatus = { running: false, cidr: null, startedAt: null, finishedAt: null, found: null, error: null };

function upsertCandidates(candidates: Awaited<ReturnType<typeof scanCidr>>) {
  const upsert = db.prepare(`
    INSERT INTO discovery_candidates (ip_address, hostname, open_ports, guessed_kind, notes)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(ip_address) DO UPDATE SET
      hostname = COALESCE(excluded.hostname, discovery_candidates.hostname),
      open_ports = excluded.open_ports,
      guessed_kind = excluded.guessed_kind,
      notes = excluded.notes,
      last_seen_at = CURRENT_TIMESTAMP,
      status = CASE discovery_candidates.status WHEN 'ignored' THEN 'ignored' WHEN 'imported' THEN 'imported' ELSE 'new' END
  `);
  for (const candidate of candidates) upsert.run(candidate.ip_address, candidate.hostname, candidate.open_ports, candidate.guessed_kind, candidate.notes);
}

function startScanJob(cidr: string, ports: number[]) {
  scanJob = { running: true, cidr, startedAt: new Date().toISOString(), finishedAt: null, found: null, error: null };
  void (async () => {
    try {
      const candidates = await scanCidr(cidr, ports);
      upsertCandidates(candidates);
      scanJob = { ...scanJob, running: false, finishedAt: new Date().toISOString(), found: candidates.length };
    } catch (error) {
      scanJob = { ...scanJob, running: false, finishedAt: new Date().toISOString(), error: error instanceof Error ? error.message : 'Scan failed' };
    }
  })();
}

export type ScheduledDiscoveryHandle = { stop: () => void };

// Optional standing re-scan of one CIDR (DISCOVERY_RESCAN_CIDR), so
// last_seen_at stays honest without anyone pressing the button.
export function startScheduledDiscovery(intervalMs = Number(process.env.DISCOVERY_RESCAN_INTERVAL_MS ?? 86_400_000)): ScheduledDiscoveryHandle | null {
  if (process.env.DISABLE_SCHEDULER === 'true') return null;
  const cidr = process.env.DISCOVERY_RESCAN_CIDR?.trim();
  if (!cidr || !Number.isFinite(intervalMs) || intervalMs <= 0) return null;
  const ports = String(process.env.DISCOVERY_RESCAN_PORTS || DEFAULT_DISCOVERY_PORTS_TEXT).split(',').map(port => Number(port.trim()));

  const run = () => {
    if (scanJob.running) return;
    markSchedulerStart('discovery-rescan');
    void (async () => {
      try {
        const candidates = await scanCidr(cidr, ports);
        upsertCandidates(candidates);
        markSchedulerDone('discovery-rescan');
      } catch (error) {
        console.error('scheduled discovery rescan failed', error);
        markSchedulerDone('discovery-rescan', error);
      }
    })();
  };
  const timer = setInterval(run, intervalMs).unref();
  return { stop: () => clearInterval(timer) };
}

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

export async function registerDiscoveryRoutes(app: FastifyInstance) {
  app.post<{ Body: DiscoveryScanInput }>('/api/discovery/scan', async (request, reply) => {
    const cidr = requiredString(request.body.cidr, 'cidr');
    const ports = Array.isArray(request.body.ports)
      ? request.body.ports
      : String(request.body.ports || DEFAULT_DISCOVERY_PORTS_TEXT).split(',').map(port => Number(port.trim()));
    if (scanJob.running) throw new HttpError(409, `A scan of ${scanJob.cidr} is already running`);
    // Guardrail violations (public ranges, oversized CIDRs, bad ports) are
    // client errors and rejected before the background job starts.
    try {
      validateScanInput(cidr, ports);
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : 'Discovery scan failed');
    }
    startScanJob(cidr, ports);
    reply.status(202);
    return { started: true, cidr };
  });

  app.get('/api/discovery/scan/status', async () => scanJob);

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
    const result = db.prepare("UPDATE discovery_candidates SET status = 'ignored', last_seen_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(request.params.id));
    if (result.changes === 0) throw notFound('Discovery candidate');
    return db.prepare('SELECT * FROM discovery_candidates WHERE id = ?').get(Number(request.params.id));
  });

  app.post<{ Params: { id: string }; Body: { name?: string; kind?: string; criticality?: string } }>('/api/discovery/candidates/:id/import-device', async (request) => {
    const id = Number(request.params.id);
    const candidate = db.prepare('SELECT * FROM discovery_candidates WHERE id = ?').get(id) as { ip_address: string; hostname?: string; guessed_kind: string; notes: string } | undefined;
    if (!candidate) throw notFound('Discovery candidate');
    const name = request.body.name?.trim() || candidate.hostname || candidate.ip_address;
    const result = db.prepare(`
      INSERT INTO hosts (name, hostname, ip_address, kind, environment, criticality, notes)
      VALUES (?, ?, ?, ?, 'homelab', ?, ?)
    `).run(name, candidate.hostname || null, candidate.ip_address, request.body.kind?.trim() || candidate.guessed_kind || 'unknown', request.body.criticality?.trim() || 'normal', candidate.notes || 'Imported from discovery candidate.');
    db.prepare("UPDATE discovery_candidates SET status = 'imported', last_seen_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
    return db.prepare('SELECT * FROM hosts WHERE id = ?').get(result.lastInsertRowid);
  });

}
