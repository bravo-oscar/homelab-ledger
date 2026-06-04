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

    const exported = await jsonInject<{ schemaVersion: number; hosts: Array<{ name: string }> }>(api.app, '/api/export');
    expect(exported.statusCode).toBe(200);
    expect(exported.body.schemaVersion).toBe(1);
    expect(exported.body.hosts.some(host => host.name === 'api-test-host')).toBe(true);
  });
});
