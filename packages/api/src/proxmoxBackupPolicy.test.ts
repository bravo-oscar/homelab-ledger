import { describe, expect, it } from 'vitest';
import { backupCoverage, backupJobCoversVmid, staleAfterDays } from './proxmoxBackupPolicy.js';

describe('Proxmox backup policy helpers', () => {
  it('uses tier-specific stale thresholds', () => {
    expect(staleAfterDays('tier0')).toBe(2);
    expect(staleAfterDays('tier1')).toBe(4);
    expect(staleAfterDays('tier2')).toBe(10);
    expect(staleAfterDays('tier3')).toBe(45);
    expect(staleAfterDays('unclassified')).toBeNull();
  });

  it('detects enabled backup jobs that cover VMIDs', () => {
    expect(backupJobCoversVmid({ enabled: 1, vmid: '100,101' }, 101)).toBe(true);
    expect(backupJobCoversVmid({ enabled: 0, vmid: '100,101' }, 101)).toBe(false);
    expect(backupJobCoversVmid({ enabled: 1, all: 1 }, 999)).toBe(true);
  });

  it('flags protected workloads missing enabled job coverage', () => {
    const coverage = backupCoverage([
      { vmid: 100, name: 'covered', tier: 'tier1' },
      { vmid: 200, name: 'missing', tier: 'tier2' },
      { vmid: 300, name: 'ignored', tier: 'unclassified' }
    ], [
      { id: 'tier1', enabled: 1, vmid: '100,101' },
      { id: 'disabled', enabled: 0, vmid: '200' }
    ]);

    expect(coverage).toHaveLength(2);
    expect(coverage.find(item => item.vmid === 100)).toMatchObject({ covered: true, jobIds: ['tier1'] });
    expect(coverage.find(item => item.vmid === 200)).toMatchObject({ covered: false, jobIds: [] });
  });
});
