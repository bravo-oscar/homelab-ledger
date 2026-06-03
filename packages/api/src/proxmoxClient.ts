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
  const tier0 = new Set([117, 129, 103, 107]);
  const tier1 = new Set([100, 133, 124, 125, 134]);
  const tier2 = new Set([120, 128, 106, 130]);
  if (tier0.has(id)) return 'tier0';
  if (tier1.has(id)) return 'tier1';
  if (tier2.has(id)) return 'tier2';
  return 'unclassified';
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
  if (pbsConfigured) {
    const pbsVersion = await fetchJson<JsonObject>(pbsOptions(), '/api2/json/version');
    pbsStatus = pbsVersion.ok ? pbsVersion.data : null;
    pbsError = errorMessage(pbsVersion);
  }

  return {
    configured: true,
    pveConfigured,
    pbsConfigured,
    datastore,
    version: version.ok ? version.data : null,
    pbsStatus,
    nodes: nodeDetails,
    resources,
    workloads,
    backupJobs,
    risk: {
      stoppedCritical,
      failedBackupTasks: nodeDetails.flatMap(node => node.failedBackupTasks),
      storagePressure
    },
    errors: [errorMessage(version), errorMessage(nodesResult), errorMessage(resourcesResult), errorMessage(backupJobsResult), pbsError].filter(Boolean)
  };
}
