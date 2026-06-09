import { request } from 'node:https';
import { URL } from 'node:url';

type JsonObject = Record<string, unknown>;
type FetchResult<T> = { ok: true; data: T } | { ok: false; error: string };

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}

function firstNumber(source: JsonObject, keys: string[]): number | null {
  for (const key of keys) {
    const raw = source[key];
    if (raw === null || raw === undefined || raw === '') continue;
    const value = Number(raw);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function firstString(source: JsonObject, keys: string[]): string | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.length > 0) return value;
    if (typeof value === 'number') return String(value);
  }
  return null;
}

// pfSense reports uptime as a human string ("188 Days 04 Hours 52 Minutes 09
// Seconds"), but older/other endpoints may give raw seconds. Accept both.
const UPTIME_UNIT_SECONDS: Array<[RegExp, number]> = [
  [/(\d+)\s*days?/i, 86400],
  [/(\d+)\s*hours?/i, 3600],
  [/(\d+)\s*min(?:ute)?s?/i, 60],
  [/(\d+)\s*sec(?:ond)?s?/i, 1]
];

export function parseUptimeSeconds(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  // Bare numeric string (e.g. "1623847") is already seconds.
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  let total = 0;
  let matched = false;
  for (const [pattern, factor] of UPTIME_UNIT_SECONDS) {
    const match = trimmed.match(pattern);
    if (match) {
      total += Number(match[1]) * factor;
      matched = true;
    }
  }
  return matched ? total : null;
}

// Read-only GET against the pfSense RESTful API v2 package. The API key is sent
// in the X-API-Key header by default (override with PFSENSE_API_KEY_HEADER).
async function pfsenseFetch<T>(path: string): Promise<FetchResult<T>> {
  const baseUrl = process.env.PFSENSE_API_URL;
  const apiKey = process.env.PFSENSE_API_KEY;
  if (!baseUrl || !apiKey) return { ok: false, error: 'pfSense connector is not configured' };
  const headerName = process.env.PFSENSE_API_KEY_HEADER || 'X-API-Key';
  const allowSelfSigned = process.env.PFSENSE_ALLOW_SELF_SIGNED !== 'false';
  const url = new URL(`${trimTrailingSlash(baseUrl)}${path}`);

  return new Promise((resolve) => {
    const req = request(url, {
      method: 'GET',
      timeout: Number(process.env.PFSENSE_API_TIMEOUT_MS ?? 8000),
      rejectUnauthorized: !allowSelfSigned,
      headers: { [headerName]: apiKey, Accept: 'application/json' }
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

function asArray<T = JsonObject>(result: FetchResult<T[]>): T[] {
  return result.ok && Array.isArray(result.data) ? result.data : [];
}

function errorMessage(result: FetchResult<unknown>) {
  return result.ok ? null : result.error;
}

// pfSense field names vary across versions; read defensively and keep raw.
export function normalizeSystem(system: JsonObject) {
  return {
    cpuUsage: firstNumber(system, ['cpu_usage', 'cpu', 'cpu_load']),
    memUsage: firstNumber(system, ['mem_usage', 'memory_usage', 'mem']),
    swapUsage: firstNumber(system, ['swap_usage', 'swap']),
    diskUsage: firstNumber(system, ['disk_usage', 'disk']),
    tempC: firstNumber(system, ['temp_c', 'temp', 'cpu_temp']),
    uptimeSeconds: parseUptimeSeconds(system.uptime_seconds ?? system.uptime),
    uptimeText: firstString(system, ['uptime']),
    loadAvg: Array.isArray(system.cpu_load_avg) ? (system.cpu_load_avg as unknown[]).map(Number).filter(Number.isFinite) : null,
    raw: system
  };
}

export function normalizeGateway(gateway: JsonObject) {
  return {
    name: firstString(gateway, ['name', 'gateway', 'descr']) ?? 'gateway',
    status: firstString(gateway, ['status', 'state']) ?? 'unknown',
    monitor: firstString(gateway, ['monitorip', 'monitor', 'gateway']),
    delayMs: firstNumber(gateway, ['delay']),
    stddevMs: firstNumber(gateway, ['stddev']),
    lossPercent: firstNumber(gateway, ['loss']),
    raw: gateway
  };
}

export function normalizeInterface(iface: JsonObject) {
  return {
    name: firstString(iface, ['descr', 'name', 'hwif', 'if']) ?? 'interface',
    status: firstString(iface, ['status', 'state']) ?? 'unknown',
    inBytes: firstNumber(iface, ['inbytes', 'bytes_in', 'inbytespass']),
    outBytes: firstNumber(iface, ['outbytes', 'bytes_out', 'outbytespass']),
    inErrors: firstNumber(iface, ['inerrs', 'errors_in']),
    outErrors: firstNumber(iface, ['outerrs', 'errors_out']),
    raw: iface
  };
}

// Read-only pfSense status snapshot: system resources, gateway health, and
// per-interface counters from the RESTful API package.
export async function getPfsenseDashboard() {
  const configured = Boolean(process.env.PFSENSE_API_URL && process.env.PFSENSE_API_KEY);
  if (!configured) return { configured: false, system: null, gateways: [], interfaces: [], errors: ['pfSense connector is not configured'] };

  const [system, gateways, interfaces] = await Promise.all([
    pfsenseFetch<JsonObject>('/api/v2/status/system'),
    pfsenseFetch<JsonObject[]>('/api/v2/status/gateways'),
    pfsenseFetch<JsonObject[]>('/api/v2/status/interfaces')
  ]);

  return {
    configured: true,
    system: system.ok ? normalizeSystem(system.data) : null,
    gateways: asArray(gateways).map(normalizeGateway),
    interfaces: asArray(interfaces).map(normalizeInterface),
    errors: [errorMessage(system), errorMessage(gateways), errorMessage(interfaces)].filter(Boolean)
  };
}
