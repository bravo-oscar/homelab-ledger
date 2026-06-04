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
  });
});
