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

describe('dependency-aware incident suppression', () => {
  it('links downstream incidents to the upstream root cause', async () => {
    const { runner, db } = await setup();
    runner.registerCheckKind('always-down-test', async () => ({ status: 'down', message: 'unreachable' }));

    const upstream = db.prepare("INSERT INTO services (name) VALUES ('Proxmox')").run();
    const downstream = db.prepare("INSERT INTO services (name) VALUES ('Wiki')").run();
    db.prepare('INSERT INTO dependencies (service_id, depends_on_service_id, notes) VALUES (?, ?, ?)').run(downstream.lastInsertRowid, upstream.lastInsertRowid, '');
    // Upstream check first so its incident opens before the downstream one.
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'always-down-test', 'up')").run(upstream.lastInsertRowid);
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'always-down-test', 'down')").run(downstream.lastInsertRowid);

    await runner.runChecks();

    const incidents = db.prepare('SELECT service_id, root_incident_id, notes FROM incidents ORDER BY id').all() as Array<{ service_id: number; root_incident_id: number | null; notes: string }>;
    expect(incidents).toHaveLength(2);
    const rootIncident = incidents.find(incident => incident.service_id === Number(upstream.lastInsertRowid))!;
    const childIncident = incidents.find(incident => incident.service_id === Number(downstream.lastInsertRowid))!;
    expect(rootIncident.root_incident_id).toBeNull();
    expect(rootIncident.notes).toContain('1 dependent service may be impacted');
    expect(childIncident.root_incident_id).not.toBeNull();
    expect(childIncident.notes).toContain('Suppressed: downstream of "Proxmox"');
  });

  it('opens an unsuppressed incident when no upstream incident exists', async () => {
    const { runner, db } = await setup();
    runner.registerCheckKind('always-down-test', async () => ({ status: 'down', message: 'unreachable' }));

    const standalone = db.prepare("INSERT INTO services (name) VALUES ('Standalone')").run();
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'always-down-test', 'x')").run(standalone.lastInsertRowid);

    await runner.runChecks();
    const incident = db.prepare('SELECT root_incident_id FROM incidents').get() as { root_incident_id: number | null };
    expect(incident.root_incident_id).toBeNull();
  });
});

describe('certExpiryDays', () => {
  it('computes whole days until expiry', async () => {
    const { runner } = await setup();
    const now = Date.parse('2026-06-01T00:00:00Z');
    expect(runner.certExpiryDays('2026-06-11T00:00:00Z', now)).toBe(10);
    expect(runner.certExpiryDays('2026-06-01T12:00:00Z', now)).toBe(0);
    expect(runner.certExpiryDays('2026-05-01T00:00:00Z', now)).toBeLessThan(0);
  });

  it('returns null for unparseable dates', async () => {
    const { runner } = await setup();
    expect(runner.certExpiryDays('not-a-date')).toBeNull();
  });
});
