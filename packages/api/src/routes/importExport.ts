import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';
import { importInventoryCsv, importTemplate, previewInventoryCsv } from '../importer.js';
import { badRequest, HttpError, requiredString } from '../lib/httpErrors.js';
import { createSelfBackup } from '../lib/selfBackup.js';

type ImportInput = { csv?: string };

// Insertion order matters only for readability — foreign keys are off during
// the restore transaction and integrity is verified before COMMIT.
const IMPORT_TABLES: Array<{ key: string; table: string }> = [
  { key: 'hosts', table: 'hosts' },
  { key: 'hostInterfaces', table: 'host_interfaces' },
  { key: 'services', table: 'services' },
  { key: 'discoveryCandidates', table: 'discovery_candidates' },
  { key: 'checks', table: 'checks' },
  { key: 'dependencies', table: 'dependencies' },
  { key: 'incidents', table: 'incidents' },
  { key: 'recoveryPoints', table: 'recovery_points' },
  { key: 'backupSources', table: 'backup_sources' },
  { key: 'backupArtifacts', table: 'backup_artifacts' }
];

// Local operational tables wiped alongside a replace-restore because they
// reference the rows being replaced.
const REPLACE_ALSO_CLEARS = ['check_results', 'check_tombstones', 'maintenance_windows'];

function toSqliteValue(value: unknown): string | number | bigint | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return value;
  return JSON.stringify(value);
}

function insertRows(table: string, rows: Array<Record<string, unknown>>): number {
  if (rows.length === 0) return 0;
  const columns = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(column => column.name));
  let inserted = 0;
  const sorted = [...rows].sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0));
  for (const row of sorted) {
    const keys = Object.keys(row).filter(key => columns.has(key));
    if (keys.length === 0) continue;
    db.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
      .run(...keys.map(key => toSqliteValue(row[key])));
    inserted += 1;
  }
  return inserted;
}

export async function registerImportExportRoutes(app: FastifyInstance) {
  app.get('/api/import/template.csv', async (_request, reply) => {
    reply.header('content-type', 'text/csv; charset=utf-8');
    reply.header('content-disposition', 'attachment; filename="homelab-ledger-import-template.csv"');
    return importTemplate;
  });

  app.post<{ Body: ImportInput }>('/api/import/preview', async (request) => {
    const csv = requiredString(request.body.csv, 'csv');
    return previewInventoryCsv(csv);
  });

  app.post<{ Body: ImportInput }>('/api/import/inventory', async (request) => {
    const csv = requiredString(request.body.csv, 'csv');
    return importInventoryCsv(csv);
  });

  // Full-fidelity restore of a /api/export snapshot. IDs are preserved so
  // every cross-reference (parent hosts, dependencies, root incidents)
  // survives; heartbeat tokens were redacted at export time and are
  // regenerated fresh here.
  app.post<{ Body: Record<string, unknown>; Querystring: { replace?: string } }>('/api/import/json', async (request) => {
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('Body must be a JSON export object');
    if ((body as { schemaVersion?: unknown }).schemaVersion !== 1) throw badRequest('Unsupported or missing schemaVersion (expected 1)');
    const replace = request.query.replace === 'true';

    const hasData = IMPORT_TABLES.some(({ table }) => (db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count > 0);
    if (hasData && !replace) throw new HttpError(409, 'This ledger already has data. Re-run with ?replace=true to wipe it and restore the snapshot.');

    // A replace-restore DELETEs every inventory table. Capture a self-backup
    // first so a bad snapshot (or a mistaken ?replace=true) is always
    // recoverable from data/backups, even though the restore itself is
    // transactional. Only worth it when there's actually data to lose.
    let safetyBackup: string | null = null;
    if (replace && hasData) safetyBackup = createSelfBackup().name;

    const imported: Record<string, number> = {};
    // Invariant: node:sqlite is synchronous and there is NO `await` between the
    // PRAGMA foreign_keys = OFF below and the matching ON — if one is ever
    // added, concurrent requests could transiently run with FKs disabled.
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN IMMEDIATE');
    try {
      if (replace) {
        for (const table of REPLACE_ALSO_CLEARS) db.exec(`DELETE FROM ${table}`);
        for (const { table } of [...IMPORT_TABLES].reverse()) db.exec(`DELETE FROM ${table}`);
      }
      for (const { key, table } of IMPORT_TABLES) {
        const rows = (body as Record<string, unknown>)[key];
        imported[key] = insertRows(table, Array.isArray(rows) ? rows as Array<Record<string, unknown>> : []);
      }
      const violations = db.prepare('PRAGMA foreign_key_check').all();
      if (violations.length > 0) throw new Error(`snapshot has ${violations.length} broken reference(s)`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      db.exec('PRAGMA foreign_keys = ON');
      throw badRequest(`Import failed, nothing was changed: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
    db.exec('PRAGMA foreign_keys = ON');

    const heartbeatTokensRegenerated = db.prepare(
      "UPDATE checks SET target = 'hb_' || lower(hex(randomblob(12))), last_ping_at = NULL WHERE kind = 'heartbeat' AND target = 'hb_redacted'"
    ).run().changes;

    return { ok: true, imported, heartbeatTokensRegenerated, safetyBackup };
  });

  app.get('/api/export', async (_request, reply) => {
    const exportedAt = new Date().toISOString();
    const data = {
      schemaVersion: 1,
      exportedAt,
      hosts: db.prepare('SELECT * FROM hosts ORDER BY id').all(),
      hostInterfaces: db.prepare('SELECT * FROM host_interfaces ORDER BY host_id, vlan, role, ip_address').all(),
      services: db.prepare('SELECT * FROM services ORDER BY id').all(),
      discoveryCandidates: db.prepare('SELECT * FROM discovery_candidates ORDER BY id').all(),
      // Heartbeat targets are bearer tokens for the unauthenticated ping
      // endpoint; an export shared for debugging must not hand them out.
      checks: (db.prepare('SELECT * FROM checks ORDER BY id').all() as Array<{ kind: string; target: string }>)
        .map(check => check.kind === 'heartbeat' ? { ...check, target: 'hb_redacted' } : check),
      dependencies: db.prepare('SELECT * FROM dependencies ORDER BY id').all(),
      incidents: db.prepare('SELECT * FROM incidents ORDER BY id').all(),
      recoveryPoints: db.prepare('SELECT * FROM recovery_points ORDER BY id').all(),
      backupSources: db.prepare('SELECT * FROM backup_sources ORDER BY id').all(),
      backupArtifacts: db.prepare('SELECT * FROM backup_artifacts ORDER BY id').all()
    };
    reply.header('content-type', 'application/json');
    reply.header('content-disposition', `attachment; filename="homelab-ledger-export-${exportedAt.slice(0, 10)}.json"`);
    return data;
  });
}
