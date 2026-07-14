import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DockerContainer } from '../dockerClient.js';

type DockerModule = typeof import('./docker.js');
type DbModule = typeof import('../db.js');

const tempDirs: string[] = [];
let openDb: DbModule['db'] | null = null;
const savedEnv = { ...process.env };

async function setup(): Promise<{ docker: DockerModule; db: DbModule['db'] }> {
  const dir = await mkdtemp(join(tmpdir(), 'homelab-ledger-docker-test-'));
  tempDirs.push(dir);
  await mkdir(join(dir, 'data'), { recursive: true });

  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'data', 'test.sqlite');
  process.env.DISABLE_SCHEDULER = 'true';
  process.env.SEED_DEMO_DATA = 'false';
  delete process.env.NOTIFICATIONS_ENABLED;

  const dbModule = await import('../db.js');
  dbModule.migrate();
  openDb = dbModule.db;
  return { docker: await import('./docker.js'), db: dbModule.db };
}

afterEach(async () => {
  openDb?.close();
  openDb = null;
  process.env = { ...savedEnv };
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

const container = (overrides: Partial<DockerContainer> = {}): DockerContainer => ({
  id: 'abc123', name: 'wiki', image: 'nginx:1.27', imageId: 'sha256:x', state: 'running', status: 'Up 2 hours', restartCount: 0, ...overrides
});

describe('applyContainerSnapshot', () => {
  it('upserts containers and removes ones that disappeared', async () => {
    const { docker, db } = await setup();
    docker.applyContainerSnapshot('nas', [container(), container({ id: 'def456', name: 'media' })]);
    expect((db.prepare('SELECT COUNT(*) AS count FROM docker_containers').get() as { count: number }).count).toBe(2);

    const result = docker.applyContainerSnapshot('nas', [container({ status: 'Up 3 hours' })]);
    expect(result).toEqual({ seen: 1, removed: 1 });
    const rows = db.prepare('SELECT name, status FROM docker_containers').all() as Array<{ name: string; status: string }>;
    expect(rows).toEqual([{ name: 'wiki', status: 'Up 3 hours' }]);
  });

  it('opens an incident for a restarting container and resolves it on recovery', async () => {
    const { docker, db } = await setup();
    docker.applyContainerSnapshot('nas', [container({ state: 'restarting', status: 'Restarting (1) 5 seconds ago', restartCount: 4 })]);
    const open = db.prepare("SELECT title, status FROM incidents WHERE status = 'open'").all() as Array<{ title: string; status: string }>;
    expect(open).toHaveLength(1);
    expect(open[0].title).toBe('Container wiki (nas) is restart-looping');

    docker.applyContainerSnapshot('nas', [container({ state: 'running', restartCount: 4 })]);
    const after = db.prepare('SELECT status FROM incidents').all() as Array<{ status: string }>;
    expect(after).toEqual([{ status: 'resolved' }]);
  });

  it('treats a restart-count jump as a loop even when state reads running', async () => {
    const { docker, db } = await setup();
    docker.applyContainerSnapshot('nas', [container({ restartCount: 1 })]);
    docker.applyContainerSnapshot('nas', [container({ restartCount: 4 })]);
    const open = db.prepare("SELECT COUNT(*) AS count FROM incidents WHERE status = 'open'").get() as { count: number };
    expect(open.count).toBe(1);
  });

  it('does not reopen incidents for a stable container', async () => {
    const { docker, db } = await setup();
    docker.applyContainerSnapshot('nas', [container()]);
    docker.applyContainerSnapshot('nas', [container({ status: 'Up 4 hours' })]);
    expect((db.prepare('SELECT COUNT(*) AS count FROM incidents').get() as { count: number }).count).toBe(0);
  });

  it('links containers to inventory hosts by label match', async () => {
    const { docker, db } = await setup();
    const host = db.prepare("INSERT INTO hosts (name, hostname) VALUES ('nas', 'nas.local')").run();
    docker.applyContainerSnapshot('NAS', [container()]);
    const row = db.prepare('SELECT host_id FROM docker_containers').get() as { host_id: number | null };
    expect(row.host_id).toBe(Number(host.lastInsertRowid));

    docker.applyContainerSnapshot('unmatched-label', [container({ id: 'zzz', name: 'other' })]);
    const unmatched = db.prepare("SELECT host_id FROM docker_containers WHERE host_label = 'unmatched-label'").get() as { host_id: number | null };
    expect(unmatched.host_id).toBeNull();
  });

  it('resolves the open incident when a looping container disappears', async () => {
    const { docker, db } = await setup();
    docker.applyContainerSnapshot('nas', [container({ state: 'restarting', status: 'Restarting (1) 5 seconds ago', restartCount: 4 })]);
    expect((db.prepare("SELECT COUNT(*) AS count FROM incidents WHERE status = 'open'").get() as { count: number }).count).toBe(1);

    docker.applyContainerSnapshot('nas', []);
    const resolved = db.prepare('SELECT status, notes FROM incidents').get() as { status: string; notes: string };
    expect(resolved.status).toBe('resolved');
    expect(resolved.notes).toContain('no longer reported by the Docker engine');
  });
});
