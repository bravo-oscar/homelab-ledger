import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

type Runner = typeof import('./checkRunner.js');
type DbModule = typeof import('./db.js');

const tempDirs: string[] = [];
let openDb: DbModule['db'] | null = null;

async function setup(): Promise<{ runner: Runner; db: DbModule['db'] }> {
  const dir = await mkdtemp(join(tmpdir(), 'homelab-ledger-runner-test-'));
  tempDirs.push(dir);
  await mkdir(join(dir, 'data'), { recursive: true });

  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'data', 'test.sqlite');
  process.env.DISABLE_SCHEDULER = 'true';
  process.env.SEED_DEMO_DATA = 'false';

  const dbModule = await import('./db.js');
  dbModule.migrate();
  openDb = dbModule.db;
  const runner = await import('./checkRunner.js');
  return { runner, db: dbModule.db };
}

afterEach(async () => {
  openDb?.close();
  openDb = null;
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

describe('check kind registry', () => {
  it('ships with the built-in kinds registered', async () => {
    const { runner } = await setup();
    expect(runner.registeredCheckKinds()).toEqual(expect.arrayContaining(['http', 'tcp', 'smtp']));
  });

  it('rejects empty kind names', async () => {
    const { runner } = await setup();
    expect(() => runner.registerCheckKind('  ', async () => ({ status: 'healthy', message: 'ok' }))).toThrow();
  });

  it('runs a custom registered kind and applies its outcome to the service', async () => {
    const { runner, db } = await setup();
    runner.registerCheckKind('always-degraded', async (check) => ({ status: 'degraded', message: `custom saw ${check.target}` }));

    const service = db.prepare("INSERT INTO services (name) VALUES ('Plugin Service')").run();
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'always-degraded', 'demo-target')").run(service.lastInsertRowid);

    const { results } = await runner.runChecks();
    const custom = results.find(result => result.message.includes('custom saw demo-target'));
    expect(custom?.status).toBe('degraded');

    const row = db.prepare('SELECT status FROM services WHERE id = ?').get(service.lastInsertRowid) as { status: string };
    expect(row.status).toBe('degraded');
  });

  it('records an unknown result for a kind with no handler', async () => {
    const { runner, db } = await setup();
    const service = db.prepare("INSERT INTO services (name) VALUES ('Mystery Service')").run();
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'carrier-pigeon', 'coop:1')").run(service.lastInsertRowid);

    const { results } = await runner.runChecks();
    const mystery = results.find(result => result.message.includes('carrier-pigeon'));
    expect(mystery?.status).toBe('unknown');
    expect(mystery?.message).toContain('No handler registered');
  });

  it('marks a check down when its handler throws', async () => {
    const { runner, db } = await setup();
    runner.registerCheckKind('always-throws', async () => { throw new Error('handler exploded'); });

    const service = db.prepare("INSERT INTO services (name) VALUES ('Fragile Service')").run();
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'always-throws', 'x')").run(service.lastInsertRowid);

    const { results } = await runner.runChecks();
    const fragile = results.find(result => result.message.includes('handler exploded'));
    expect(fragile?.status).toBe('down');
  });
});
