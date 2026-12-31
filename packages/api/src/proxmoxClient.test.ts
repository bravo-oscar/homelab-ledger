import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ProxmoxModule = typeof import('./proxmoxClient.js');

const tempDirs: string[] = [];
let mod: ProxmoxModule;

beforeEach(async () => {
  // Importing the client opens the SQLite db at module load; point it at a
  // throwaway file so these pure-parser tests never touch the repo database.
  const dir = await mkdtemp(join(tmpdir(), 'hl-proxmox-test-'));
  tempDirs.push(dir);
  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'test.sqlite');
  mod = await import('./proxmoxClient.js');
});

afterEach(async () => {
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

describe('apiTokenHeader', () => {
  it('uses "=" for PVE and ":" for PBS between id and secret', () => {
    expect(mod.apiTokenHeader('PVEAPIToken', 'root@pam!ci', 'sek')).toBe('PVEAPIToken=root@pam!ci=sek');
    expect(mod.apiTokenHeader('PBSAPIToken', 'root@pbs!ci', 'sek')).toBe('PBSAPIToken=root@pbs!ci:sek');
  });
});

describe('toUnixSeconds', () => {
  it('passes through finite numbers and numeric strings', () => {
    expect(mod.toUnixSeconds(1_700_000_000)).toBe(1_700_000_000);
    expect(mod.toUnixSeconds('1700000000')).toBe(1_700_000_000);
  });
  it('parses ISO date strings to whole seconds', () => {
    expect(mod.toUnixSeconds('2023-11-14T22:13:20.000Z')).toBe(1_700_000_000);
  });
  it('returns null for unparseable input', () => {
    expect(mod.toUnixSeconds('not-a-date')).toBeNull();
    expect(mod.toUnixSeconds(undefined)).toBeNull();
    expect(mod.toUnixSeconds(Number.NaN)).toBeNull();
  });
});

describe('summarizeStorage', () => {
  it('computes fractional usage and guards divide-by-zero', () => {
    expect(mod.summarizeStorage({ storage: 'local', used: 50, total: 200 }).usage).toBe(0.25);
    expect(mod.summarizeStorage({ storage: 'empty', used: 0, total: 0 }).usage).toBeNull();
  });
});

describe('normalizePbsSnapshot', () => {
  it('reads the hyphenated PBS field names', () => {
    const snap = mod.normalizePbsSnapshot({ 'backup-type': 'vm', 'backup-id': '101', 'backup-time': 1_700_000_000, verification: 'ok' });
    expect(snap.backupType).toBe('vm');
    expect(snap.backupId).toBe('101');
    expect(snap.vmid).toBe(101);
    expect(snap.backupTime).toBe(1_700_000_000);
    expect(snap.backupAt).toBe('2023-11-14T22:13:20.000Z');
    expect(snap.verification).toBe('ok');
  });
  it('falls back to alternate field spellings', () => {
    const snap = mod.normalizePbsSnapshot({ type: 'ct', id: '202', ctime: '1700000000' });
    expect(snap.backupType).toBe('ct');
    expect(snap.vmid).toBe(202);
    expect(snap.backupTime).toBe(1_700_000_000);
  });
  it('yields a null vmid when the backup id is not numeric', () => {
    const snap = mod.normalizePbsSnapshot({ 'backup-type': 'host', 'backup-id': 'mail-server' });
    expect(snap.vmid).toBeNull();
    expect(snap.backupTime).toBeNull();
    expect(snap.backupAt).toBeNull();
  });
});

describe('latestSnapshotsByVmid', () => {
  it('keeps the newest snapshot per vmid and drops null vmids', () => {
    const snaps = [
      mod.normalizePbsSnapshot({ 'backup-id': '101', 'backup-time': 1000 }),
      mod.normalizePbsSnapshot({ 'backup-id': '101', 'backup-time': 2000 }),
      mod.normalizePbsSnapshot({ 'backup-id': 'notnum', 'backup-time': 3000 })
    ];
    const latest = mod.latestSnapshotsByVmid(snaps);
    expect(Object.keys(latest)).toEqual(['101']);
    expect(latest['101'].backupTime).toBe(2000);
  });
});

describe('normalizeNodeSeries', () => {
  it('derives a memory ratio and the latest defined value of each series', () => {
    const series = mod.normalizeNodeSeries([
      { time: 1, cpu: 0.1, memtotal: 100, memused: 40, netin: 10, netout: 5, loadavg: 0.5 },
      { time: 2, cpu: 0.2, memtotal: 100, memused: 60, netin: 20, netout: null, loadavg: 0.7 }
    ]);
    expect(series.mem).toEqual([0.4, 0.6]);
    expect(series.latest.cpu).toBe(0.2);
    expect(series.latest.netout).toBe(5); // last non-null, not the trailing null
  });
  it('guards against a zero memtotal', () => {
    const series = mod.normalizeNodeSeries([{ time: 1, memtotal: 0, memused: 10 }]);
    expect(series.mem).toEqual([null]);
  });
});
