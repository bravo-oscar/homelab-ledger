import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

type RetentionModule = typeof import('./retention.js');
type DbModule = typeof import('../db.js');

const tempDirs: string[] = [];
let openDb: DbModule['db'] | null = null;
const savedEnv = { ...process.env };

async function setup(env: Record<string, string> = {}): Promise<{ retention: RetentionModule; db: DbModule['db'] }> {
  const dir = await mkdtemp(join(tmpdir(), 'homelab-ledger-retention-test-'));
  tempDirs.push(dir);
  await mkdir(join(dir, 'data'), { recursive: true });

  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'data', 'test.sqlite');
  process.env.DISABLE_SCHEDULER = 'true';
  process.env.SEED_DEMO_DATA = 'false';
  delete process.env.CHECK_RESULTS_RETENTION_DAYS;
  delete process.env.AUDIT_LOG_RETENTION_DAYS;
  delete process.env.PFSENSE_SAMPLE_RETENTION_DAYS;
  delete process.env.NOTIFICATION_LOG_RETENTION_DAYS;
  Object.assign(process.env, env);

  const dbModule = await import('../db.js');
  dbModule.migrate();
  openDb = dbModule.db;
  return { retention: await import('./retention.js'), db: dbModule.db };
}

afterEach(async () => {
  openDb?.close();
  openDb = null;
  process.env = { ...savedEnv };
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

function seedRows(db: DbModule['db']) {
  const service = db.prepare("INSERT INTO services (name) VALUES ('Retention Service')").run();
  const check = db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'tcp', 'host:1')").run(service.lastInsertRowid);
  db.prepare("INSERT INTO check_results (check_id, status, message, latency_ms, checked_at) VALUES (?, 'healthy', 'old', 1, datetime('now', '-200 days'))").run(check.lastInsertRowid);
  db.prepare("INSERT INTO check_results (check_id, status, message, latency_ms, checked_at) VALUES (?, 'healthy', 'fresh', 1, datetime('now'))").run(check.lastInsertRowid);
  db.prepare("INSERT INTO audit_log (action, entity_type, occurred_at) VALUES ('POST /old', 'test', datetime('now', '-500 days'))").run();
  db.prepare("INSERT INTO audit_log (action, entity_type, occurred_at) VALUES ('POST /fresh', 'test', datetime('now'))").run();
  db.prepare("INSERT INTO pfsense_interface_samples (name, status, captured_at) VALUES ('wan', 'up', datetime('now', '-200 days'))").run();
  db.prepare("INSERT INTO pfsense_interface_samples (name, status, captured_at) VALUES ('wan', 'up', datetime('now'))").run();
  db.prepare("INSERT INTO notification_log (severity, title, created_at) VALUES ('info', 'old', datetime('now', '-200 days'))").run();
  db.prepare("INSERT INTO notification_log (severity, title, created_at) VALUES ('info', 'fresh', datetime('now'))").run();
}

describe('pruneOldRecords', () => {
  it('prunes past the default retention windows and keeps fresh rows', async () => {
    const { retention, db } = await setup();
    seedRows(db);
    const result = retention.pruneOldRecords();
    expect(result).toEqual({ checkResultsDeleted: 1, auditLogDeleted: 1, pfsenseSamplesDeleted: 1, notificationLogDeleted: 1 });
    expect((db.prepare('SELECT COUNT(*) AS count FROM check_results').get() as { count: number }).count).toBe(1);
    expect((db.prepare('SELECT COUNT(*) AS count FROM audit_log').get() as { count: number }).count).toBe(1);
    expect((db.prepare('SELECT COUNT(*) AS count FROM pfsense_interface_samples').get() as { count: number }).count).toBe(1);
    expect((db.prepare('SELECT COUNT(*) AS count FROM notification_log').get() as { count: number }).count).toBe(1);
  });

  it('honors custom retention windows', async () => {
    const { retention, db } = await setup({ CHECK_RESULTS_RETENTION_DAYS: '365', AUDIT_LOG_RETENTION_DAYS: '600', PFSENSE_SAMPLE_RETENTION_DAYS: '365', NOTIFICATION_LOG_RETENTION_DAYS: '365' });
    seedRows(db);
    const result = retention.pruneOldRecords();
    expect(result).toEqual({ checkResultsDeleted: 0, auditLogDeleted: 0, pfsenseSamplesDeleted: 0, notificationLogDeleted: 0 });
  });

  it('treats 0 as disabled', async () => {
    const { retention, db } = await setup({ CHECK_RESULTS_RETENTION_DAYS: '0', AUDIT_LOG_RETENTION_DAYS: '0', PFSENSE_SAMPLE_RETENTION_DAYS: '0', NOTIFICATION_LOG_RETENTION_DAYS: '0' });
    seedRows(db);
    const result = retention.pruneOldRecords();
    expect(result).toEqual({ checkResultsDeleted: 0, auditLogDeleted: 0, pfsenseSamplesDeleted: 0, notificationLogDeleted: 0 });
    expect((db.prepare('SELECT COUNT(*) AS count FROM check_results').get() as { count: number }).count).toBe(2);
    expect((db.prepare('SELECT COUNT(*) AS count FROM pfsense_interface_samples').get() as { count: number }).count).toBe(2);
    expect((db.prepare('SELECT COUNT(*) AS count FROM notification_log').get() as { count: number }).count).toBe(2);
  });
});
