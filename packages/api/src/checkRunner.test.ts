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

  it('promotes a still-failing downstream to an independent incident once its root clears', async () => {
    const { runner, db } = await setup();
    let upstreamStatus: 'down' | 'healthy' = 'down';
    runner.registerCheckKind('ctl-up', async () => ({ status: upstreamStatus, message: `upstream ${upstreamStatus}` }));
    runner.registerCheckKind('ctl-down', async () => ({ status: 'down', message: 'downstream broken on its own' }));

    const upstream = db.prepare("INSERT INTO services (name) VALUES ('Proxmox')").run();
    const downstream = db.prepare("INSERT INTO services (name) VALUES ('Wiki')").run();
    db.prepare('INSERT INTO dependencies (service_id, depends_on_service_id, notes) VALUES (?, ?, ?)').run(downstream.lastInsertRowid, upstream.lastInsertRowid, '');
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'ctl-up', 'up')").run(upstream.lastInsertRowid);
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'ctl-down', 'down')").run(downstream.lastInsertRowid);

    // Pass 1: both down, downstream opens suppressed under the upstream root.
    await runner.runChecks();
    const child = db.prepare('SELECT id, root_incident_id FROM incidents WHERE service_id = ?').get(downstream.lastInsertRowid) as { id: number; root_incident_id: number | null };
    expect(child.root_incident_id).not.toBeNull();

    // Pass 2: upstream recovers, downstream still broken for its own reason.
    upstreamStatus = 'healthy';
    await runner.runChecks();

    const rootIncident = db.prepare('SELECT status FROM incidents WHERE service_id = ?').get(upstream.lastInsertRowid) as { status: string };
    expect(rootIncident.status).toBe('resolved');
    const promoted = db.prepare('SELECT status, root_incident_id, notes FROM incidents WHERE id = ?').get(child.id) as { status: string; root_incident_id: number | null; notes: string };
    expect(promoted.status).toBe('open');
    expect(promoted.root_incident_id).toBeNull();
    expect(promoted.notes).toContain('promoted to an independent incident');
  });

  it('quietly resolves a suppressed downstream whose root cleared and service recovered', async () => {
    const { runner, db } = await setup();
    let bothStatus: 'down' | 'healthy' = 'down';
    runner.registerCheckKind('ctl-both', async () => ({ status: bothStatus, message: `state ${bothStatus}` }));

    const upstream = db.prepare("INSERT INTO services (name) VALUES ('Root')").run();
    const downstream = db.prepare("INSERT INTO services (name) VALUES ('Leaf')").run();
    db.prepare('INSERT INTO dependencies (service_id, depends_on_service_id, notes) VALUES (?, ?, ?)').run(downstream.lastInsertRowid, upstream.lastInsertRowid, '');
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'ctl-both', 'up')").run(upstream.lastInsertRowid);
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'ctl-both', 'down')").run(downstream.lastInsertRowid);

    await runner.runChecks();
    bothStatus = 'healthy';
    await runner.runChecks();

    const incidents = db.prepare("SELECT COUNT(*) AS open FROM incidents WHERE status = 'open'").get() as { open: number };
    expect(incidents.open).toBe(0);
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

describe('heartbeat checks', () => {
  it('reports unknown before the first ping and opens no incident', async () => {
    const { runner, db } = await setup();
    const service = db.prepare("INSERT INTO services (name) VALUES ('Backup Job')").run();
    db.prepare("INSERT INTO checks (service_id, kind, target, interval_seconds) VALUES (?, 'heartbeat', 'hb_token', 3600)").run(service.lastInsertRowid);

    const { results } = await runner.runChecks();
    expect(results[0].status).toBe('unknown');
    expect((db.prepare('SELECT COUNT(*) AS count FROM incidents').get() as { count: number }).count).toBe(0);
    const row = db.prepare('SELECT status FROM services WHERE id = ?').get(service.lastInsertRowid) as { status: string };
    expect(row.status).toBe('unknown');
  });

  it('is healthy within the window and down when overdue', async () => {
    const { runner } = await setup();
    const now = Date.parse('2026-06-11T12:00:00Z');
    const recent = new Date(now - 60_000).toISOString();
    const stale = new Date(now - 7_200_000).toISOString();
    expect(runner.heartbeatStatus(recent, 3600, now).status).toBe('healthy');
    expect(runner.heartbeatStatus(stale, 3600, now).status).toBe('down');
    expect(runner.heartbeatStatus(stale, 3600, now).message).toContain('overdue');
  });

  it('flips down via runChecks when the last ping is too old, and opens an incident', async () => {
    const { runner, db } = await setup();
    const service = db.prepare("INSERT INTO services (name) VALUES ('Nightly Backup')").run();
    const staleIso = new Date(Date.now() - 10_000_000).toISOString();
    db.prepare("INSERT INTO checks (service_id, kind, target, interval_seconds, last_ping_at) VALUES (?, 'heartbeat', 'hb_token2', 3600, ?)").run(service.lastInsertRowid, staleIso);

    await runner.runChecks();
    const incident = db.prepare('SELECT title, severity FROM incidents').get() as { title: string; severity: string };
    expect(incident.title).toBe('Nightly Backup is down');
    expect(incident.severity).toBe('critical');
  });
});

describe('maintenance windows', () => {
  it('annotates incidents opened during a window as suppressed', async () => {
    const { runner, db } = await setup();
    runner.registerCheckKind('always-down-test', async () => ({ status: 'down', message: 'unreachable' }));
    const service = db.prepare("INSERT INTO services (name) VALUES ('Patching Target')").run();
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'always-down-test', 'x')").run(service.lastInsertRowid);
    db.prepare("INSERT INTO maintenance_windows (service_id, label, starts_at, ends_at) VALUES (?, 'patching', datetime('now', '-5 minutes'), datetime('now', '+55 minutes'))").run(service.lastInsertRowid);

    await runner.runChecks();
    const incident = db.prepare('SELECT notes FROM incidents').get() as { notes: string };
    expect(incident.notes).toContain('Maintenance window active: notification suppressed');
  });

  it('does not annotate when the window has expired', async () => {
    const { runner, db } = await setup();
    runner.registerCheckKind('always-down-test', async () => ({ status: 'down', message: 'unreachable' }));
    const service = db.prepare("INSERT INTO services (name) VALUES ('Past Window')").run();
    db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'always-down-test', 'x')").run(service.lastInsertRowid);
    db.prepare("INSERT INTO maintenance_windows (service_id, label, starts_at, ends_at) VALUES (?, 'done', datetime('now', '-2 hours'), datetime('now', '-1 hour'))").run(service.lastInsertRowid);

    await runner.runChecks();
    const incident = db.prepare('SELECT notes FROM incidents').get() as { notes: string };
    expect(incident.notes).not.toContain('Maintenance window');
  });
});

describe('per-check intervals', () => {
  it('scheduler mode (dueOnly) skips checks with a fresh result and runs stale ones', async () => {
    const { runner, db } = await setup();
    runner.registerCheckKind('interval-test', async () => ({ status: 'healthy', message: 'ok' }));
    const service = db.prepare("INSERT INTO services (name) VALUES ('Interval Service')").run();
    const fresh = db.prepare("INSERT INTO checks (service_id, kind, target, interval_seconds) VALUES (?, 'interval-test', 'fresh-target', 3600)").run(service.lastInsertRowid);
    const stale = db.prepare("INSERT INTO checks (service_id, kind, target, interval_seconds) VALUES (?, 'interval-test', 'stale-target', 3600)").run(service.lastInsertRowid);
    db.prepare("INSERT INTO check_results (check_id, status, message, checked_at) VALUES (?, 'healthy', 'recent', datetime('now', '-60 seconds'))").run(fresh.lastInsertRowid);
    db.prepare("INSERT INTO check_results (check_id, status, message, checked_at) VALUES (?, 'healthy', 'old', datetime('now', '-2 hours'))").run(stale.lastInsertRowid);

    const { results } = await runner.runChecks({ dueOnly: true });
    const ranIds = results.map(result => result.checkId);
    expect(ranIds).toContain(Number(stale.lastInsertRowid));
    expect(ranIds).not.toContain(Number(fresh.lastInsertRowid));
  });

  it('manual runs ignore freshness and run everything', async () => {
    const { runner, db } = await setup();
    runner.registerCheckKind('interval-test', async () => ({ status: 'healthy', message: 'ok' }));
    const service = db.prepare("INSERT INTO services (name) VALUES ('Manual Run Service')").run();
    const check = db.prepare("INSERT INTO checks (service_id, kind, target, interval_seconds) VALUES (?, 'interval-test', 'x', 3600)").run(service.lastInsertRowid);
    db.prepare("INSERT INTO check_results (check_id, status, message, checked_at) VALUES (?, 'healthy', 'recent', datetime('now', '-10 seconds'))").run(check.lastInsertRowid);

    const { results } = await runner.runChecks();
    expect(results.map(result => result.checkId)).toContain(Number(check.lastInsertRowid));
  });

  it('always evaluates heartbeats in scheduler mode — interval_seconds is their ping window', async () => {
    const { runner, db } = await setup();
    const service = db.prepare("INSERT INTO services (name) VALUES ('HB Interval Service')").run();
    const heartbeat = db.prepare("INSERT INTO checks (service_id, kind, target, interval_seconds, last_ping_at) VALUES (?, 'heartbeat', 'hb_interval', 3600, ?)").run(service.lastInsertRowid, new Date().toISOString());
    db.prepare("INSERT INTO check_results (check_id, status, message, checked_at) VALUES (?, 'healthy', 'recent', datetime('now', '-10 seconds'))").run(heartbeat.lastInsertRowid);

    const { results } = await runner.runChecks({ dueOnly: true });
    expect(results.map(result => result.checkId)).toContain(Number(heartbeat.lastInsertRowid));
  });
});

describe('runCheckById', () => {
  it('runs one check, records its result, and updates the service like a scheduled pass', async () => {
    const { runner, db } = await setup();
    runner.registerCheckKind('single-down-test', async () => ({ status: 'down', message: 'manual probe failed' }));
    const service = db.prepare("INSERT INTO services (name) VALUES ('Single Run Service')").run();
    const check = db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'single-down-test', 'x')").run(service.lastInsertRowid);

    const result = await runner.runCheckById(Number(check.lastInsertRowid));
    expect(result?.status).toBe('down');

    const row = db.prepare('SELECT status FROM services WHERE id = ?').get(service.lastInsertRowid) as { status: string };
    expect(row.status).toBe('down');
    const incident = db.prepare('SELECT title FROM incidents').get() as { title: string };
    expect(incident.title).toBe('Single Run Service is down');
    expect((db.prepare('SELECT COUNT(*) AS count FROM check_results').get() as { count: number }).count).toBe(1);
  });

  it('returns null for a missing check', async () => {
    const { runner } = await setup();
    expect(await runner.runCheckById(9999)).toBeNull();
  });
});

describe('syncUrlChecks tombstones', () => {
  it('does not recreate a derived check the operator deleted', async () => {
    const { runner, db } = await setup();
    const service = db.prepare("INSERT INTO services (name, url) VALUES ('Tombstoned', 'http://tombstoned.local/')").run();

    runner.syncUrlChecks();
    const created = db.prepare('SELECT id FROM checks WHERE service_id = ? AND target = ?').get(service.lastInsertRowid, 'http://tombstoned.local/') as { id: number } | undefined;
    expect(created).toBeTruthy();

    db.prepare('DELETE FROM checks WHERE id = ?').run(created!.id);
    db.prepare('INSERT INTO check_tombstones (service_id, kind, target) VALUES (?, ?, ?)').run(service.lastInsertRowid, 'http', 'http://tombstoned.local/');

    const { created: recreated } = runner.syncUrlChecks();
    expect(recreated).toBe(0);
    expect((db.prepare('SELECT COUNT(*) AS count FROM checks WHERE service_id = ?').get(service.lastInsertRowid) as { count: number }).count).toBe(0);
  });
});

describe('ping and dns kinds', () => {
  it('registers both new kinds', async () => {
    const { runner } = await setup();
    expect(runner.registeredCheckKinds()).toEqual(expect.arrayContaining(['ping', 'dns']));
  });

  it('rejects unsafe ping targets without spawning anything', async () => {
    const { runner, db } = await setup();
    const service = db.prepare("INSERT INTO services (name) VALUES ('Ping Service')").run();
    const check = db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'ping', '-c 100000 evil')").run(service.lastInsertRowid);

    const result = await runner.runCheckById(Number(check.lastInsertRowid));
    expect(result?.status).toBe('unknown');
    expect(result?.message).toContain('must be a plain hostname or IP');
  });

  it('validates target shapes for ping', async () => {
    const { runner } = await setup();
    expect(runner.isSafePingTarget('192.168.1.1')).toBe(true);
    expect(runner.isSafePingTarget('nas.local')).toBe(true);
    expect(runner.isSafePingTarget('fe80::1')).toBe(true);
    expect(runner.isSafePingTarget('-c')).toBe(false);
    expect(runner.isSafePingTarget('host name')).toBe(false);
    expect(runner.isSafePingTarget('host;rm')).toBe(false);
  });
});

describe('ssh kinds', () => {
  it('registers ssh-disk and ssh-systemd', async () => {
    const { runner } = await setup();
    expect(runner.registeredCheckKinds()).toEqual(expect.arrayContaining(['ssh-disk', 'ssh-systemd']));
  });

  it('parses ssh targets and rejects garbage', async () => {
    const { runner } = await setup();
    expect(runner.parseSshTarget('backup@nas.local')).toEqual({ userHost: 'backup@nas.local', extra: null });
    expect(runner.parseSshTarget('backup@nas.local:/srv/tank')).toEqual({ userHost: 'backup@nas.local', extra: '/srv/tank' });
    expect(runner.parseSshTarget('nas:/data')).toEqual({ userHost: 'nas', extra: '/data' });
    expect(runner.parseSshTarget('root@host:smbd')).toEqual({ userHost: 'root@host', extra: 'smbd' });
    expect(runner.parseSshTarget('-oProxyCommand=evil@host')).toBeNull();
    expect(runner.parseSshTarget('user@host; rm -rf /')).toBeNull();
  });

  it('parses df output and grades disk usage', async () => {
    const { runner } = await setup();
    const output = 'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/sda1 100000000 42000000 58000000 42% /';
    expect(runner.parseDfOutput(output)).toEqual({ usedPercent: 42, availableKb: 58000000 });
    expect(runner.parseDfOutput('garbage')).toBeNull();

    expect(runner.diskOutcome('/', { usedPercent: 42, availableKb: 58000000 }).status).toBe('healthy');
    expect(runner.diskOutcome('/', { usedPercent: 88, availableKb: 1000000 }).status).toBe('degraded');
    expect(runner.diskOutcome('/', { usedPercent: 97, availableKb: 100000 }).status).toBe('down');
  });

  it('returns unknown for malformed ssh-disk targets without connecting', async () => {
    const { runner, db } = await setup();
    const service = db.prepare("INSERT INTO services (name) VALUES ('SSH Service')").run();
    const check = db.prepare("INSERT INTO checks (service_id, kind, target) VALUES (?, 'ssh-disk', 'user@host:relative/path')").run(service.lastInsertRowid);
    const result = await runner.runCheckById(Number(check.lastInsertRowid));
    expect(result?.status).toBe('unknown');
    expect(result?.message).toContain('absolute path');
  });
});

describe('isTlsFailure', () => {
  it('classifies certificate failures as TLS and plain unreachability as not', async () => {
    const { runner } = await setup();
    const withCode = (code: string, message = 'boom') => Object.assign(new Error(message), { code });
    expect(runner.isTlsFailure(withCode('CERT_HAS_EXPIRED'))).toBe(true);
    expect(runner.isTlsFailure(withCode('DEPTH_ZERO_SELF_SIGNED_CERT'))).toBe(true);
    expect(runner.isTlsFailure(withCode('ERR_TLS_CERT_ALTNAME_INVALID'))).toBe(true);
    expect(runner.isTlsFailure(new Error('unable to verify the first certificate'))).toBe(true);
    expect(runner.isTlsFailure(withCode('ECONNREFUSED', 'connect ECONNREFUSED 192.0.2.1:443'))).toBe(false);
    expect(runner.isTlsFailure(withCode('ENOTFOUND', 'getaddrinfo ENOTFOUND nope.example'))).toBe(false);
    expect(runner.isTlsFailure(new Error('HTTP check timed out'))).toBe(false);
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
