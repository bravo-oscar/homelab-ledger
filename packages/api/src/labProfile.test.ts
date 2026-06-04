import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LabProfile } from './labProfile.js';

const tempDirs: string[] = [];
const closeCallbacks: Array<() => void> = [];

async function loadWithTempDb() {
  const dir = await mkdtemp(join(tmpdir(), 'homelab-ledger-profile-test-'));
  tempDirs.push(dir);
  await mkdir(join(dir, 'data'), { recursive: true });
  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'data', 'test.sqlite');
  process.env.SEED_DEMO_DATA = 'false';
  process.env.DISABLE_SCHEDULER = 'true';
  const [{ db, migrate, seed }, labProfile] = await Promise.all([
    import('./db.js'),
    import('./labProfile.js')
  ]);
  migrate();
  seed();
  closeCallbacks.push(() => db.close());
  return { db, ...labProfile };
}

afterEach(async () => {
  while (closeCallbacks.length) closeCallbacks.pop()!();
  while (tempDirs.length) await rm(tempDirs.pop()!, { recursive: true, force: true });
  delete process.env.HOMELAB_LEDGER_DB;
  delete process.env.SEED_DEMO_DATA;
  delete process.env.DISABLE_SCHEDULER;
});

const profile: LabProfile = {
  name: 'test profile',
  hosts: [{ name: 'pve-test', ip_address: '10.0.0.10', kind: 'proxmox', criticality: 'critical' }],
  services: [{ name: 'PVE UI', host: 'pve-test', url: 'https://10.0.0.10:8006', port: 8006, criticality: 'critical', desired_hostname: 'pve.test', target_scheme: 'https', target_host: '10.0.0.10', target_port: 8006, backup_policy: 'pbs', rollback_plan: 'restore backup', runbook: 'check pveproxy' }],
  checks: [{ service: 'PVE UI', target: 'https://10.0.0.10:8006', interval_seconds: 60 }],
  dependencies: [],
  recovery_points: [{ service: 'PVE UI', label: 'pre-test', kind: 'snapshot', status: 'available', verified_at: '2026-06-01T00:00:00Z', review_after_days: 7 }]
};

describe('labProfile', () => {
  it('previews and applies a lab profile idempotently', async () => {
    const { db, previewLabProfile, applyLabProfile } = await loadWithTempDb();
    expect(previewLabProfile(profile)).toMatchObject({ hosts: 1, services: 1, checks: 1, recovery_points: 1, warnings: [] });

    const first = applyLabProfile(profile);
    expect(first.applied).toBe(true);

    const second = applyLabProfile(profile);
    expect(second.applied).toBe(true);

    expect((db.prepare('SELECT COUNT(*) AS count FROM hosts').get() as { count: number }).count).toBe(1);
    expect((db.prepare('SELECT COUNT(*) AS count FROM services').get() as { count: number }).count).toBe(1);
    expect((db.prepare('SELECT COUNT(*) AS count FROM recovery_points').get() as { count: number }).count).toBe(1);
  });

  it('rejects missing referenced services before apply', async () => {
    const { previewLabProfile, applyLabProfile } = await loadWithTempDb();
    const invalid: LabProfile = { name: 'bad', checks: [{ service: 'missing', target: 'https://missing' }] };
    expect(previewLabProfile(invalid).warnings.some(warning => warning.includes('service not found'))).toBe(true);
    expect(() => applyLabProfile(invalid)).toThrow('validation warnings');
  });
});
