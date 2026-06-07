import { request } from 'node:https';
import { URL } from 'node:url';

type JsonObject = Record<string, unknown>;

type ProxmoxRequestOptions = {
  baseUrl?: string;
  tokenId?: string;
  tokenSecret?: string;
  authPrefix: 'PVEAPIToken' | 'PBSAPIToken';
};

type ProxmoxFetchResult<T> = { ok: true; data: T } | { ok: false; error: string };

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}

function apiTokenHeader(prefix: 'PVEAPIToken' | 'PBSAPIToken', tokenId: string, tokenSecret: string) {
  const separator = prefix === 'PBSAPIToken' ? ':' : '=';
  return `${prefix}=${tokenId}${separator}${tokenSecret}`;
}

async function fetchJson<T>(options: ProxmoxRequestOptions, path: string): Promise<ProxmoxFetchResult<T>> {
  const { baseUrl, tokenId, tokenSecret } = options;
  if (!baseUrl || !tokenId || !tokenSecret) return { ok: false, error: 'connector is not configured' };
  const url = new URL(`${trimTrailingSlash(baseUrl)}${path}`);
  const allowSelfSigned = process.env.PROXMOX_ALLOW_SELF_SIGNED !== 'false';

  return new Promise((resolve) => {
    const req = request(url, {
      method: 'GET',
      timeout: Number(process.env.PROXMOX_API_TIMEOUT_MS ?? 8000),
      rejectUnauthorized: !allowSelfSigned,
      headers: {
        Authorization: apiTokenHeader(options.authPrefix, tokenId, tokenSecret),
        Accept: 'application/json'
      }
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          resolve({ ok: false, error: `HTTP ${res.statusCode ?? 'unknown'} ${body.slice(0, 200)}` });
          return;
        }
        try {
          const parsed = JSON.parse(body) as { data?: T };
          resolve({ ok: true, data: (parsed.data ?? parsed) as T });
        } catch (error) {
          resolve({ ok: false, error: error instanceof Error ? error.message : 'Invalid JSON response' });
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('request timed out')));
    req.on('error', error => resolve({ ok: false, error: error.message }));
    req.end();
  });
}

const pveOptions = (): ProxmoxRequestOptions => ({
  baseUrl: process.env.PVE_API_URL,
  tokenId: process.env.PVE_API_TOKEN_ID,
  tokenSecret: process.env.PVE_API_TOKEN_SECRET,
  authPrefix: 'PVEAPIToken'
});

const pbsOptions = (): ProxmoxRequestOptions => ({
  baseUrl: process.env.PBS_API_URL,
  tokenId: process.env.PBS_API_TOKEN_ID,
  tokenSecret: process.env.PBS_API_TOKEN_SECRET,
  authPrefix: 'PBSAPIToken'
});

function asArray<T = JsonObject>(result: ProxmoxFetchResult<T[]>): T[] {
  return result.ok && Array.isArray(result.data) ? result.data : [];
}

function errorMessage(result: ProxmoxFetchResult<unknown>) {
  return result.ok ? null : result.error;
}

function workloadTier(vmid: unknown) {
  const id = Number(vmid);
  const tier0 = vmidSetFromEnv('WORKLOAD_TIER0_VMIDS');
  const tier1 = vmidSetFromEnv('WORKLOAD_TIER1_VMIDS');
  const tier2 = vmidSetFromEnv('WORKLOAD_TIER2_VMIDS');
  const tier3 = vmidSetFromEnv('WORKLOAD_TIER3_VMIDS');
  if (tier0.has(id)) return 'tier0';
  if (tier1.has(id)) return 'tier1';
  if (tier2.has(id)) return 'tier2';
  if (tier3.has(id)) return 'tier3';
  return 'unclassified';
}

function staleAfterDays(tier: unknown) {
  switch (tier) {
    case 'tier0': return 2;
    case 'tier1': return 4;
    case 'tier2': return 10;
    case 'tier3': return 45;
    default: return null;
  }
}

function isProtectedTier(tier: unknown) {
  return ['tier0', 'tier1', 'tier2', 'tier3'].includes(String(tier));
}

function vmidSetFromEnv(name: string) {
  return new Set(
    String(process.env[name] ?? '')
      .split(',')
      .map(value => Number(value.trim()))
      .filter(value => Number.isInteger(value))
  );
}

function normalizeResource(resource: JsonObject) {
  return {
    id: resource.id,
    type: resource.type,
    node: resource.node,
    vmid: resource.vmid,
    name: resource.name,
    status: resource.status,
    cpu: resource.cpu,
    maxcpu: resource.maxcpu,
    mem: resource.mem,
    maxmem: resource.maxmem,
    disk: resource.disk,
    maxdisk: resource.maxdisk,
    uptime: resource.uptime,
    tier: workloadTier(resource.vmid)
  };
}

function summarizeStorage(storage: JsonObject) {
  const used = Number(storage.used ?? 0);
  const total = Number(storage.total ?? 0);
  return {
    storage: storage.storage,
    node: storage.node,
    type: storage.type,
    active: storage.active,
    enabled: storage.enabled,
    used,
    total,
    usage: total > 0 ? used / total : null
  };
}

function toUnixSeconds(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return Math.floor(parsed / 1000);
  }
  return null;
}

function normalizePbsSnapshot(snapshot: JsonObject) {
  const backupType = String(snapshot['backup-type'] ?? snapshot.backup_type ?? snapshot.type ?? snapshot['group-type'] ?? 'unknown');
  const backupId = String(snapshot['backup-id'] ?? snapshot.backup_id ?? snapshot.id ?? snapshot['group-id'] ?? 'unknown');
  const backupTime = toUnixSeconds(snapshot['backup-time'] ?? snapshot.backup_time ?? snapshot.time ?? snapshot.ctime);
  const vmid = Number(backupId);
  const verified = snapshot.verification ?? snapshot.verify_state ?? snapshot['verification-state'] ?? null;
  return {
    backupType,
    backupId,
    vmid: Number.isFinite(vmid) ? vmid : null,
    backupTime,
    backupAt: backupTime ? new Date(backupTime * 1000).toISOString() : null,
    size: snapshot.size ?? snapshot['size-bytes'] ?? null,
    owner: snapshot.owner ?? null,
    files: snapshot.files ?? null,
    verification: verified,
    raw: snapshot
  };
}

function latestSnapshotsByVmid(snapshots: ReturnType<typeof normalizePbsSnapshot>[]) {
  const latest = new Map<number, ReturnType<typeof normalizePbsSnapshot>>();
  for (const snapshot of snapshots) {
    if (snapshot.vmid === null) continue;
    const existing = latest.get(snapshot.vmid);
    if (!existing || (snapshot.backupTime ?? 0) > (existing.backupTime ?? 0)) latest.set(snapshot.vmid, snapshot);
  }
  return Object.fromEntries([...latest.entries()].map(([vmid, snapshot]) => [String(vmid), snapshot]));
}

function backupAgeDays(snapshot: ReturnType<typeof normalizePbsSnapshot> | undefined) {
  if (!snapshot?.backupTime) return null;
  return Math.floor((Date.now() - snapshot.backupTime * 1000) / 86_400_000);
}

export async function getProxmoxDashboard() {
  const pveConfigured = Boolean(process.env.PVE_API_URL && process.env.PVE_API_TOKEN_ID && process.env.PVE_API_TOKEN_SECRET);
  const pbsConfigured = Boolean(process.env.PBS_API_URL && process.env.PBS_API_TOKEN_ID && process.env.PBS_API_TOKEN_SECRET);
  const datastore = process.env.PBS_DATASTORE ?? 'UGREEN_PBS';

  if (!pveConfigured) {
    return { configured: false, pveConfigured, pbsConfigured, datastore, errors: ['PVE connector is not configured'] };
  }

  const options = pveOptions();
  const [version, nodesResult, resourcesResult, backupJobsResult] = await Promise.all([
    fetchJson<JsonObject>(options, '/api2/json/version'),
    fetchJson<JsonObject[]>(options, '/api2/json/nodes'),
    fetchJson<JsonObject[]>(options, '/api2/json/cluster/resources'),
    fetchJson<JsonObject[]>(options, '/api2/json/cluster/backup')
  ]);

  const nodes = asArray(nodesResult);
  const nodeDetails = await Promise.all(nodes.map(async node => {
    const nodeName = String(node.node ?? 'unknown');
    const [status, storage, tasks] = await Promise.all([
      fetchJson<JsonObject>(options, `/api2/json/nodes/${encodeURIComponent(nodeName)}/status`),
      fetchJson<JsonObject[]>(options, `/api2/json/nodes/${encodeURIComponent(nodeName)}/storage`),
      fetchJson<JsonObject[]>(options, `/api2/json/nodes/${encodeURIComponent(nodeName)}/tasks?limit=50`)
    ]);
    const recentTasks = asArray(tasks).slice(0, 25).map(task => ({
      upid: task.upid,
      type: task.type,
      status: task.status,
      user: task.user,
      starttime: task.starttime,
      endtime: task.endtime,
      node: nodeName
    }));
    const failedBackupTasks = recentTasks.filter(task => String(task.type ?? '').includes('vzdump') && String(task.status ?? '').toUpperCase() !== 'OK');
    return {
      node: nodeName,
      summary: node,
      status: status.ok ? status.data : null,
      storage: asArray(storage).map(summarizeStorage),
      recentTasks,
      failedBackupTasks,
      errors: [errorMessage(status), errorMessage(storage), errorMessage(tasks)].filter(Boolean)
    };
  }));

  const resources = asArray(resourcesResult).map(normalizeResource);
  const workloads = resources.filter(resource => ['qemu', 'lxc'].includes(String(resource.type)));
  const stoppedCritical = workloads.filter(resource => ['tier0', 'tier1'].includes(resource.tier) && resource.status !== 'running');
  const backupJobs = asArray(backupJobsResult);
  const storagePressure = nodeDetails.flatMap(node => node.storage).filter(storage => typeof storage.usage === 'number' && storage.usage >= 0.85);

  let pbsStatus: JsonObject | null = null;
  let pbsError: string | null = null;
  let pbsDatastoreStatus: JsonObject | null = null;
  let pbsSnapshots: ReturnType<typeof normalizePbsSnapshot>[] = [];
  let pbsSnapshotError: string | null = null;
  if (pbsConfigured) {
    const pbs = pbsOptions();
    const [pbsVersion, datastoreStatus, snapshots] = await Promise.all([
      fetchJson<JsonObject>(pbs, '/api2/json/version'),
      fetchJson<JsonObject>(pbs, `/api2/json/admin/datastore/${encodeURIComponent(datastore)}/status`),
      fetchJson<JsonObject[]>(pbs, `/api2/json/admin/datastore/${encodeURIComponent(datastore)}/snapshots`)
    ]);
    pbsStatus = pbsVersion.ok ? pbsVersion.data : null;
    pbsError = errorMessage(pbsVersion);
    pbsDatastoreStatus = datastoreStatus.ok ? datastoreStatus.data : null;
    pbsSnapshots = asArray(snapshots).map(normalizePbsSnapshot).sort((a, b) => (b.backupTime ?? 0) - (a.backupTime ?? 0));
    pbsSnapshotError = errorMessage(snapshots) ?? errorMessage(datastoreStatus);
  }

  const latestBackups = latestSnapshotsByVmid(pbsSnapshots);
  const backupFreshness = workloads.map(workload => {
    const vmid = Number(workload.vmid);
    const snapshot = Number.isFinite(vmid) ? latestBackups[String(vmid)] : undefined;
    const ageDays = backupAgeDays(snapshot);
    const staleThresholdDays = staleAfterDays(workload.tier);
    return {
      vmid,
      name: workload.name,
      type: workload.type,
      tier: workload.tier,
      status: workload.status,
      latestSnapshot: snapshot ?? null,
      ageDays,
      staleThresholdDays,
      backupStatus: !snapshot ? 'missing' : typeof ageDays === 'number' && typeof staleThresholdDays === 'number' && ageDays > staleThresholdDays ? 'stale' : 'fresh'
    };
  });
  const missingBackups = backupFreshness.filter(item => isProtectedTier(item.tier) && !item.latestSnapshot);
  const staleBackups = backupFreshness.filter(item => isProtectedTier(item.tier) && item.backupStatus === 'stale');

  return {
    configured: true,
    pveConfigured,
    pbsConfigured,
    datastore,
    version: version.ok ? version.data : null,
    pbsStatus,
    pbsDatastoreStatus,
    pbsSnapshots,
    latestBackups,
    backupFreshness,
    nodes: nodeDetails,
    resources,
    workloads,
    backupJobs,
    risk: {
      stoppedCritical,
      failedBackupTasks: nodeDetails.flatMap(node => node.failedBackupTasks),
      storagePressure,
      missingBackups,
      staleBackups
    },
    errors: [errorMessage(version), errorMessage(nodesResult), errorMessage(resourcesResult), errorMessage(backupJobsResult), pbsError, pbsSnapshotError].filter(Boolean)
  };
}
