export type BackupJobLike = {
  id?: unknown;
  enabled?: unknown;
  storage?: unknown;
  vmid?: unknown;
  all?: unknown;
  schedule?: unknown;
};

export type WorkloadLike = {
  vmid?: unknown;
  name?: unknown;
  type?: unknown;
  tier?: unknown;
};

export type BackupCoverage = {
  vmid: number;
  name?: unknown;
  type?: unknown;
  tier: unknown;
  covered: boolean;
  jobIds: string[];
};

export function isProtectedTier(tier: unknown) {
  return ['tier0', 'tier1', 'tier2', 'tier3'].includes(String(tier));
}

export function staleAfterDays(tier: unknown) {
  switch (tier) {
    case 'tier0': return 2;
    case 'tier1': return 4;
    case 'tier2': return 10;
    case 'tier3': return 45;
    default: return null;
  }
}

function isEnabled(value: unknown) {
  return value === 1 || value === true || value === '1' || value === 'true';
}

function vmidSet(value: unknown) {
  return new Set(
    String(value ?? '')
      .split(',')
      .map(item => Number(item.trim()))
      .filter(item => Number.isInteger(item))
  );
}

export function backupJobCoversVmid(job: BackupJobLike, vmid: number) {
  if (!isEnabled(job.enabled)) return false;
  if (job.all === 1 || job.all === true || job.all === '1') return true;
  return vmidSet(job.vmid).has(vmid);
}

export function backupCoverage(workloads: WorkloadLike[], backupJobs: BackupJobLike[]): BackupCoverage[] {
  return workloads
    .filter(workload => isProtectedTier(workload.tier))
    .map(workload => {
      const vmid = Number(workload.vmid);
      const jobs = Number.isFinite(vmid) ? backupJobs.filter(job => backupJobCoversVmid(job, vmid)) : [];
      return {
        vmid,
        name: workload.name,
        type: workload.type,
        tier: workload.tier,
        covered: jobs.length > 0,
        jobIds: jobs.map(job => String(job.id ?? 'backup job'))
      };
    });
}
