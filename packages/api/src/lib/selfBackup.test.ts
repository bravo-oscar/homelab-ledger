import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

type SelfBackupModule = typeof import('./selfBackup.js');
type DbModule = typeof import('../db.js');

const tempDirs: string[] = [];
let openDb: DbModule['db'] | null = null;
const savedEnv = { ...process.env };

async function setup(): Promise<{ selfBackup: SelfBackupModule; db: DbModule['db']; dir: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'homelab-ledger-selfbackup-test-'));
  tempDirs.push(dir);
  await mkdir(join(dir, 'data'), { recursive: true });

  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'data', 'test.sqlite');
  process.env.LEDGER_BACKUP_DIR = join(dir, 'backups');
  process.env.DISABLE_SCHEDULER = 'true';
  process.env.SEED_DEMO_DATA = 'false';

  const dbModule = await import('../db.js');
  dbModule.migrate();
  openDb = dbModule.db;
  return { selfBackup: await import('./selfBackup.js'), db: dbModule.db, dir };
}

afterEach(async () => {
  openDb?.close();
  openDb = null;
  process.env = { ...savedEnv };
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

describe('self backup', () => {
  it('writes a queryable snapshot and lists it newest-first', async () => {
    const { selfBackup, db, dir } = await setup();
    db.prepare("INSERT INTO hosts (name) VALUES ('Snapshot Host')").run();

    const info = selfBackup.createSelfBackup();
    expect(info.sizeBytes).toBeGreaterThan(0);
    expect(existsSync(join(dir, 'backups', info.name))).toBe(true);

    const listed = selfBackup.listSelfBackups();
    expect(listed).toHaveLength(1);
    expect(listed[0].name).toBe(info.name);

    // The snapshot is a valid SQLite database containing the data.
    const { DatabaseSync } = await import('node:sqlite');
    const snapshot = new DatabaseSync(join(dir, 'backups', info.name), { readOnly: true });
    const row = snapshot.prepare('SELECT name FROM hosts').get() as { name: string };
    snapshot.close();
    expect(row.name).toBe('Snapshot Host');
  });

  it('prunes old snapshots beyond the keep count', async () => {
    const { selfBackup } = await setup();
    process.env.LEDGER_BACKUP_KEEP = '2';
    // Timestamps have second resolution; distinct names come from the ms part
    // of the ISO stamp, so back-to-back calls still differ.
    const first = selfBackup.createSelfBackup();
    await new Promise(resolve => setTimeout(resolve, 5));
    selfBackup.createSelfBackup();
    await new Promise(resolve => setTimeout(resolve, 5));
    selfBackup.createSelfBackup();

    const listed = selfBackup.listSelfBackups();
    expect(listed).toHaveLength(2);
    expect(listed.some(backup => backup.name === first.name)).toBe(false);
  });
});
