import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';
import { importInventoryCsv, importTemplate, previewInventoryCsv } from '../importer.js';
import { requiredString } from '../lib/httpErrors.js';

type ImportInput = { csv?: string };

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

  app.get('/api/export', async (_request, reply) => {
    const exportedAt = new Date().toISOString();
    const data = {
      schemaVersion: 1,
      exportedAt,
      hosts: db.prepare('SELECT * FROM hosts ORDER BY id').all(),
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
