import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

type TestApi = {
  app: FastifyInstance;
  dir: string;
  db: { close: () => void };
};

const testApis: TestApi[] = [];

async function startApi(): Promise<TestApi> {
  const dir = await mkdtemp(join(tmpdir(), 'homelab-ledger-api-test-'));
  await mkdir(join(dir, 'data'), { recursive: true });

  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'data', 'test.sqlite');
  process.env.DISABLE_SCHEDULER = 'true';
  process.env.SEED_DEMO_DATA = 'false';

  const [{ createApp }, { db, migrate, seed }] = await Promise.all([
    import('./server.js'),
    import('./db.js')
  ]);

  migrate();
  seed();
  const app = await createApp({ serveStatic: false, logger: false });
  await app.ready();

  const api = { app, dir, db };
  testApis.push(api);
  return api;
}

afterEach(async () => {
  while (testApis.length) {
    const api = testApis.pop()!;
    await api.app.close();
    api.db.close();
    await rm(api.dir, { recursive: true, force: true });
  }
  delete process.env.HOMELAB_LEDGER_DB;
  delete process.env.DISABLE_SCHEDULER;
  delete process.env.SEED_DEMO_DATA;
});

async function jsonInject<T>(app: FastifyInstance, path: string, init?: { method?: string; body?: unknown }): Promise<{ statusCode: number; body: T }> {
  const response = await app.inject({
    method: init?.method ?? 'GET',
    url: path,
    payload: init?.body,
    headers: init?.body ? { 'content-type': 'application/json' } : undefined
  });
  return { statusCode: response.statusCode, body: response.json() as T };
}

describe('API integration smoke', () => {
  it('validates CRUD input and writes audit rows for mutations', async () => {
    const api = await startApi();

    const health = await jsonInject<{ ok: boolean }>(api.app, '/health');
    expect(health.statusCode).toBe(200);
    expect(health.body.ok).toBe(true);

    const invalid = await jsonInject<{ error: string }>(api.app, '/api/hosts', { method: 'POST', body: { kind: 'lxc' } });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body.error).toContain('name');

    const created = await jsonInject<{ id: number; name: string }>(api.app, '/api/hosts', { method: 'POST', body: { name: 'api-test-host', kind: 'lxc' } });
    expect(created.statusCode).toBe(201);
    expect(created.body.name).toBe('api-test-host');

    const service = await jsonInject<{ id: number; name: string }>(api.app, '/api/services', { method: 'POST', body: { host_id: created.body.id, name: 'api-test-service', kind: 'web', url: 'http://127.0.0.1:1', criticality: 'high' } });
    expect(service.statusCode).toBe(201);

    const upstreamService = await jsonInject<{ id: number; name: string }>(api.app, '/api/services', { method: 'POST', body: { host_id: created.body.id, name: 'api-test-upstream', kind: 'network', url: 'https://127.0.0.1:2', criticality: 'critical' } });
    expect(upstreamService.statusCode).toBe(201);

    const check = await jsonInject<{ id: number }>(api.app, '/api/checks', { method: 'POST', body: { service_id: service.body.id, kind: 'http', target: 'http://127.0.0.1:1', interval_seconds: 60, enabled: true } });
    expect(check.statusCode).toBe(201);

    const recovery = await jsonInject<{ id: number; label: string }>(api.app, '/api/recovery-points', { method: 'POST', body: { service_id: service.body.id, label: 'api-test-snapshot', kind: 'snapshot', status: 'available', review_after_days: 7 } });
    expect(recovery.statusCode).toBe(201);

    const dependency = await jsonInject<{ id: number }>(api.app, '/api/dependencies', { method: 'POST', body: { service_id: service.body.id, depends_on_service_id: upstreamService.body.id, notes: 'smoke dependency' } });
    expect(dependency.statusCode).toBe(201);


    const caddy = await jsonInject<{ id: number }>(api.app, '/api/services', { method: 'POST', body: { host_id: created.body.id, name: 'Caddy Gateway', kind: 'proxy', criticality: 'high' } });
    expect(caddy.statusCode).toBe(201);
    const pbs = await jsonInject<{ id: number }>(api.app, '/api/services', { method: 'POST', body: { host_id: created.body.id, name: 'Proxmox Backup Server', kind: 'backup', criticality: 'critical' } });
    expect(pbs.statusCode).toBe(201);
    const starterPreview = await jsonInject<{ candidates: Array<{ service_name: string; depends_on_service_name: string }>; created: number }>(api.app, '/api/dependencies/starter-pack', { method: 'POST' });
    expect(starterPreview.statusCode).toBe(200);
    expect(starterPreview.body.created).toBe(0);
    expect(starterPreview.body.candidates.some(item => item.service_name === 'api-test-service' && item.depends_on_service_name === 'Caddy Gateway')).toBe(true);
    const starterApply = await jsonInject<{ created: number }>(api.app, '/api/dependencies/starter-pack?apply=true', { method: 'POST' });
    expect(starterApply.statusCode).toBe(200);
    expect(starterApply.body.created).toBeGreaterThan(0);

    const backupSource = await jsonInject<{ id: number }>(api.app, '/api/backup-sources', { method: 'POST', body: { name: 'api-test-pbs', kind: 'pbs' } });
    expect(backupSource.statusCode).toBe(201);

    const backupArtifact = await jsonInject<{ id: number }>(api.app, '/api/backup-artifacts', { method: 'POST', body: { source_id: backupSource.body.id, service_id: service.body.id, external_id: 'vm/100/2026-06-04', kind: 'snapshot', status: 'available' } });
    expect(backupArtifact.statusCode).toBe(201);

    const manualSource = await jsonInject<{ id: number }>(api.app, '/api/backup-sources', { method: 'POST', body: { name: 'api-test-manual-backups', kind: 'manual' } });
    expect(manualSource.statusCode).toBe(201);
    const manualSync = await jsonInject<{ ok: boolean; mode: string; synced: number }>(api.app, `/api/backup-sources/${manualSource.body.id}/sync`, { method: 'POST' });
    expect(manualSync.statusCode).toBe(200);
    expect(manualSync.body).toMatchObject({ ok: true, mode: 'manual-review', synced: 0 });

    const pbsSync = await jsonInject<{ ok: boolean; mode: string; synced: number; errors: string[] }>(api.app, `/api/backup-sources/${backupSource.body.id}/sync`, { method: 'POST' });
    expect(pbsSync.statusCode).toBe(200);
    expect(pbsSync.body).toMatchObject({ ok: false, mode: 'proxmox-pbs', synced: 0 });
    expect(pbsSync.body.errors[0]).toContain('connector');
    const defaultPbsSync = await jsonInject<{ ok: boolean; mode: string; synced: number; errors: string[] }>(api.app, '/api/backup-sources/sync-proxmox', { method: 'POST' });
    expect(defaultPbsSync.statusCode).toBe(200);
    expect(defaultPbsSync.body).toMatchObject({ ok: false, mode: 'proxmox-pbs', synced: 0 });

    api.db.prepare("INSERT INTO incidents (service_id, title, severity, status, notes) VALUES (?, 'api-test-incident', 'warning', 'open', '')").run(service.body.id);
    const incidents = await jsonInject<Array<{ title: string }>>(api.app, '/api/incidents');
    expect(incidents.statusCode).toBe(200);
    expect(incidents.body.some(incident => incident.title === 'api-test-incident')).toBe(true);

    const risks = await jsonInject<Array<{ serviceId: number; message: string }>>(api.app, '/api/risks');
    expect(risks.statusCode).toBe(200);
    expect(risks.body.some(risk => risk.message.includes('insecure HTTP'))).toBe(true);

    const audit = await jsonInject<Array<{ action: string; entity_type: string }>>(api.app, '/api/audit-log');
    expect(audit.statusCode).toBe(200);
    expect(audit.body.some(row => row.action === 'POST /api/hosts')).toBe(true);

    const template = await api.app.inject({ method: 'GET', url: '/api/import/template.csv' });
    expect(template.statusCode).toBe(200);
    expect(template.headers['content-type']).toContain('text/csv');
    expect(template.body).toContain('record_type,device_name');

    const csv = 'record_type,device_name,device_kind\ndevice,import-test,lxc\n';
    const preview = await jsonInject<{ devices: number; creates: number; warnings: string[] }>(api.app, '/api/import/preview', { method: 'POST', body: { csv } });
    expect(preview.statusCode).toBe(200);
    expect(preview.body).toMatchObject({ devices: 1, creates: 1, warnings: [] });

    const dns = await jsonInject<{ checked: number; results: Array<{ hostname: string; status: string }> }>(api.app, '/api/dns/verify', { method: 'POST', body: { records: [{ hostname: 'invalid.localdomain.test', expectedIp: '127.0.0.1' }] } });
    expect(dns.statusCode).toBe(200);
    expect(dns.body.checked).toBe(1);
    expect(dns.body.results[0].status).toBe('missing');

    const exported = await jsonInject<{ schemaVersion: number; hosts: Array<{ name: string }>; services: Array<{ name: string }> }>(api.app, '/api/export');
    expect(exported.statusCode).toBe(200);
    expect(exported.body.schemaVersion).toBe(1);
    expect(exported.body.hosts.some(host => host.name === 'api-test-host')).toBe(true);
    expect(exported.body.services.some(item => item.name === 'api-test-service')).toBe(true);
  });
});
