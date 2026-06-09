import { request } from 'node:https';
import { URL } from 'node:url';

type JsonObject = Record<string, unknown>;
type FetchResult<T> = { ok: true; data: T } | { ok: false; error: string };
type NormalizedInterface = ReturnType<typeof normalizeInterface>;

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}

export function buildPfsenseUrl(baseUrl: string, path: string) {
  const trimmedBase = trimTrailingSlash(baseUrl);
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  // Let operators set either https://firewall:port, https://firewall:port/api/v2,
  // or https://firewall:port/api/v1. Without this, a base URL that already
  // includes an API prefix becomes /api/v2/api/v2/... and pfSense returns the
  // GUI's HTML 404 page. If fallbacks cross versions, replace the API prefix.
  const apiPrefix = trimmedBase.match(/\/api\/v\d+$/)?.[0];
  if (apiPrefix && normalizedPath.startsWith('/api/v')) {
    return new URL(`${trimmedBase.slice(0, -apiPrefix.length)}${normalizedPath}`);
  }

  return new URL(`${trimmedBase}${normalizedPath}`);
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

// Read-only GET against the pfREST REST API package. The API key is sent
// in the X-API-Key header by default (override with PFSENSE_API_KEY_HEADER).
async function pfsenseFetch<T>(path: string): Promise<FetchResult<T>> {
  const baseUrl = process.env.PFSENSE_API_URL;
  const apiKey = process.env.PFSENSE_API_KEY;
  if (!baseUrl || !apiKey) return { ok: false, error: 'pfSense connector is not configured' };
  const headerName = process.env.PFSENSE_API_KEY_HEADER || 'X-API-Key';
  const allowSelfSigned = process.env.PFSENSE_ALLOW_SELF_SIGNED !== 'false';
  const url = buildPfsenseUrl(baseUrl, path);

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
          resolve({ ok: false, error: `${path}: HTTP ${res.statusCode ?? 'unknown'} ${body.slice(0, 160)}` });
          return;
        }
        try {
          const parsed = JSON.parse(body) as { data?: T };
          resolve({ ok: true, data: (parsed.data ?? parsed) as T });
        } catch (error) {
          resolve({ ok: false, error: `${path}: ${error instanceof Error ? error.message : 'Invalid JSON response'}` });
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('request timed out')));
    req.on('error', error => resolve({ ok: false, error: `${path}: ${error.message}` }));
    req.end();
  });
}

function envPathList(name: string, defaults: string[]) {
  return (process.env[name]?.split(',').map(path => path.trim()).filter(Boolean) ?? defaults);
}

async function pfsenseFetchFirst<T>(paths: string[]): Promise<FetchResult<T>> {
  const errors: string[] = [];
  for (const path of paths) {
    const result = await pfsenseFetch<T>(path);
    if (result.ok) return result;
    errors.push(result.error);
  }
  return { ok: false, error: errors.join(' · ') };
}

export function resultAsArray<T = JsonObject>(result: FetchResult<unknown>): T[] {
  if (!result.ok) return [];
  const data = result.data;
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object') {
    const object = data as JsonObject;
    for (const key of ['items', 'rows', 'results']) {
      if (Array.isArray(object[key])) return object[key] as T[];
    }

    // Some pfSense API variants return plural resources as an object keyed by
    // interface/gateway ID instead of an array. Preserve the key as `id`/`name`
    // when the payload does not already include one.
    const values = Object.entries(object).filter(([, value]) => value && typeof value === 'object' && !Array.isArray(value));
    if (values.length > 0) {
      return values.map(([key, value]) => ({ id: key, name: key, ...(value as JsonObject) })) as T[];
    }
  }
  return [];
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
    name: firstString(gateway, ['name', 'gateway', 'descr', 'id', 'interface']) ?? 'gateway',
    status: firstString(gateway, ['status', 'state']) ?? 'unknown',
    monitor: firstString(gateway, ['monitorip', 'monitor', 'gateway', 'ip']),
    delayMs: firstNumber(gateway, ['delay']),
    stddevMs: firstNumber(gateway, ['stddev']),
    lossPercent: firstNumber(gateway, ['loss']),
    raw: gateway
  };
}

export function normalizeInterface(iface: JsonObject) {
  return {
    name: firstString(iface, ['descr', 'name', 'id', 'hwif', 'if']) ?? 'interface',
    status: firstString(iface, ['status', 'state', 'enable']) ?? 'unknown',
    hardware: firstString(iface, ['hwif', 'if']),
    macAddress: firstString(iface, ['macaddr', 'mac', 'spoofmac']),
    mtu: firstNumber(iface, ['mtu']),
    media: firstString(iface, ['media', 'mediaopt']),
    ipv4: firstString(iface, ['ipaddr', 'ip_address', 'address']),
    ipv6: firstString(iface, ['ipaddrv6', 'ipv6_address', 'addressv6']),
    gateway: firstString(iface, ['gateway']),
    gatewayv6: firstString(iface, ['gatewayv6']),
    inBytes: firstNumber(iface, ['inbytes', 'bytes_in', 'inbytespass']),
    outBytes: firstNumber(iface, ['outbytes', 'bytes_out', 'outbytespass']),
    inPackets: firstNumber(iface, ['inpkts', 'packets_in', 'inpktspass']),
    outPackets: firstNumber(iface, ['outpkts', 'packets_out', 'outpktspass']),
    inErrors: firstNumber(iface, ['inerrs', 'errors_in']),
    outErrors: firstNumber(iface, ['outerrs', 'errors_out']),
    collisions: firstNumber(iface, ['collisions']),
    raw: iface
  };
}

function counterValue(value: number | null) {
  return value ?? 0;
}

function safeDelta(current: number, previous: number | null | undefined) {
  if (previous === null || previous === undefined) return null;
  // Interface counters can reset after reboot/link/interface reset. Do not show
  // a scary negative delta; treat it as a new baseline.
  if (current < previous) return null;
  return current - previous;
}

async function annotateInterfaceDeltas(interfaces: NormalizedInterface[]) {
  if (interfaces.length === 0) return interfaces;

  try {
    const { db } = await import('./db.js');
    const previousStmt = db.prepare(`
      SELECT in_errors as inErrors, out_errors as outErrors, collisions, total_errors as totalErrors, captured_at as capturedAt
      FROM pfsense_interface_samples
      WHERE name = ?
      ORDER BY id DESC
      LIMIT 1
    `);
    const historyStmt = db.prepare(`
      SELECT total_errors as totalErrors, in_bytes as inBytes, out_bytes as outBytes, captured_at as capturedAt
      FROM pfsense_interface_samples
      WHERE name = ?
      ORDER BY id DESC
      LIMIT 24
    `);
    const insertStmt = db.prepare(`
      INSERT INTO pfsense_interface_samples (name, status, in_bytes, out_bytes, in_packets, out_packets, in_errors, out_errors, collisions, total_errors)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const annotated = interfaces.map(iface => {
      const previous = previousStmt.get(iface.name) as { inErrors: number | null; outErrors: number | null; collisions: number | null; totalErrors: number | null; capturedAt: string } | undefined;
      const history = (historyStmt.all(iface.name) as Array<{ totalErrors: number | null; inBytes: number | null; outBytes: number | null; capturedAt: string }>).reverse();
      const totalErrors = counterValue(iface.inErrors) + counterValue(iface.outErrors) + counterValue(iface.collisions);
      const errorDelta = safeDelta(totalErrors, previous?.totalErrors);
      insertStmt.run(iface.name, iface.status, iface.inBytes, iface.outBytes, iface.inPackets, iface.outPackets, iface.inErrors, iface.outErrors, iface.collisions, totalErrors);
      const currentHistory = [...history, { totalErrors, inBytes: iface.inBytes, outBytes: iface.outBytes, capturedAt: new Date().toISOString() }];
      return {
        ...iface,
        totalErrors,
        errorDelta,
        previousTotalErrors: previous?.totalErrors ?? null,
        previousCapturedAt: previous?.capturedAt ?? null,
        history: currentHistory
      };
    });
    return annotated;
  } catch {
    // Metrics should remain visible even if history storage is unavailable
    // during first boot, tests, or DB migrations.
    return interfaces.map(iface => ({
      ...iface,
      totalErrors: counterValue(iface.inErrors) + counterValue(iface.outErrors) + counterValue(iface.collisions),
      errorDelta: null,
      previousTotalErrors: null,
      previousCapturedAt: null,
      history: [{ totalErrors: counterValue(iface.inErrors) + counterValue(iface.outErrors) + counterValue(iface.collisions), inBytes: iface.inBytes, outBytes: iface.outBytes, capturedAt: new Date().toISOString() }]
    }));
  }
}

// Read-only pfSense status snapshot: system resources, gateway health, and
// per-interface counters from the pfREST package when available.
export async function getPfsenseDashboard() {
  const configured = Boolean(process.env.PFSENSE_API_URL && process.env.PFSENSE_API_KEY);
  if (!configured) return { configured: false, system: null, gateways: [], interfaces: [], errors: ['pfSense connector is not configured'] };

  const gatewayPaths = envPathList('PFSENSE_GATEWAYS_PATHS', [
    '/api/v2/status/gateways',
    '/api/v2/status/gateway',
    '/api/v2/routing/gateways',
    '/api/v1/status/gateway',
    '/api/v1/routing/gateway'
  ]);
  const interfacePaths = envPathList('PFSENSE_INTERFACES_PATHS', [
    '/api/v2/status/interfaces',
    '/api/v2/status/interface',
    '/api/v2/interfaces',
    '/api/v1/status/interface',
    '/api/v1/interface'
  ]);
  const systemPaths = envPathList('PFSENSE_SYSTEM_PATHS', [
    '/api/v2/status/system',
    '/api/v1/status/system'
  ]);

  const [system, gateways, interfaces] = await Promise.all([
    pfsenseFetchFirst<JsonObject>(systemPaths),
    pfsenseFetchFirst<unknown>(gatewayPaths),
    pfsenseFetchFirst<unknown>(interfacePaths)
  ]);

  const normalizedInterfaces = resultAsArray<JsonObject>(interfaces).map(normalizeInterface);

  return {
    configured: true,
    system: system.ok ? normalizeSystem(system.data) : null,
    gateways: resultAsArray<JsonObject>(gateways).map(normalizeGateway),
    interfaces: await annotateInterfaceDeltas(normalizedInterfaces),
    errors: [errorMessage(system), errorMessage(gateways), errorMessage(interfaces)].filter(Boolean)
  };
}
