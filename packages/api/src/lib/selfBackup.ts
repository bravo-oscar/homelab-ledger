import { mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { db } from '../db.js';
import { markSchedulerDone, markSchedulerStart } from './schedulerStatus.js';

// The ledger's own recovery story: periodic VACUUM INTO snapshots of the
// SQLite file, pruned to a small keep-count. VACUUM INTO writes a compact,
// transactionally-consistent copy without stopping the running app.
export type SelfBackupInfo = { name: string; sizeBytes: number; createdAt: string };

const FILE_PATTERN = /^homelab-ledger-[0-9TZ-]+\.sqlite$/;

export function selfBackupDir(): string {
  return resolve(process.env.LEDGER_BACKUP_DIR ?? 'data/backups');
}

function keepCount(): number {
  const parsed = Number(process.env.LEDGER_BACKUP_KEEP ?? 7);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 7;
}

export function createSelfBackup(): SelfBackupInfo {
  const dir = selfBackupDir();
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = join(dir, `homelab-ledger-${stamp}.sqlite`);
  db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  const info: SelfBackupInfo = { name: basename(file), sizeBytes: statSync(file).size, createdAt: new Date().toISOString() };
  pruneSelfBackups();
  return info;
}

// Newest first; the timestamped names sort lexicographically.
export function listSelfBackups(): SelfBackupInfo[] {
  const dir = selfBackupDir();
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter(name => FILE_PATTERN.test(name))
    .map(name => {
      const stats = statSync(join(dir, name));
      return { name, sizeBytes: stats.size, createdAt: stats.mtime.toISOString() };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

export function pruneSelfBackups(keep = keepCount()): number {
  const stale = listSelfBackups().slice(keep);
  for (const backup of stale) unlinkSync(join(selfBackupDir(), backup.name));
  return stale.length;
}

export type ScheduledSelfBackupHandle = { stop: () => void };

// Daily by default; LEDGER_BACKUP_INTERVAL_MS=0 disables. Primes once at
// startup — a snapshot on boot is cheap and means a fresh deploy always has
// at least one restore point.
export function startScheduledSelfBackup(intervalMs = Number(process.env.LEDGER_BACKUP_INTERVAL_MS ?? 86_400_000)): ScheduledSelfBackupHandle | null {
  if (process.env.DISABLE_SCHEDULER === 'true') return null;
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return null;

  const run = () => {
    markSchedulerStart('self-backup');
    try {
      const info = createSelfBackup();
      console.info(`self-backup: wrote ${info.name} (${info.sizeBytes} bytes)`);
      markSchedulerDone('self-backup');
    } catch (error) {
      console.error('self-backup failed', error);
      markSchedulerDone('self-backup', error);
    }
  };
  const timer = setInterval(run, intervalMs).unref();
  run();
  return { stop: () => clearInterval(timer) };
}
