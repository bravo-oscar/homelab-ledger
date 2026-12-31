import { execFile } from 'node:child_process';
import { Resolver } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import pLimit from 'p-limit';
import { db } from './db.js';
import { inMaintenanceWindow } from './lib/maintenance.js';
import { dispatchNotification } from './lib/notifications.js';

type CheckRow = { id: number; service_id: number; kind: string; target: string; interval_seconds: number; last_ping_at?: string | null; service_name: string; tls_mode: string; desired_hostname?: string };
type HttpCheckResult = { statusCode: number; statusMessage: string; protocol: 'http' | 'https'; tlsValid: boolean | null; tlsError?: string; certExpires?: string };
type ParsedSocketTarget = { host: string; port: number };
type ScheduledChecksHandle = { stop: () => void };
type CheckRunnerStatus = {
  intervalMs: number;
  schedulerDisabled: boolean;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  lastError: string | null;
};

let currentIntervalMs = Number(process.env.CHECK_INTERVAL_MS ?? 300_000);
let lastStartedAt: string | null = null;
let lastCompletedAt: string | null = null;
let lastError: string | null = null;

function checkConcurrency() {
  const parsed = Number(process.env.CHECK_CONCURRENCY ?? 8);
  if (!Number.isInteger(parsed) || parsed < 1) return 8;
  return parsed;
}

export function getCheckRunnerStatus(): CheckRunnerStatus {
  return {
    intervalMs: currentIntervalMs,
    schedulerDisabled: process.env.DISABLE_SCHEDULER === 'true',
    lastStartedAt,
    lastCompletedAt,
    lastError
  };
}

function socketTargetForService(service: { url?: string | null; port?: number | null; host_ip?: string | null; hostname?: string | null }) {
  if (!service.port) return null;
  if (service.url) {
    try {
      return `${new URL(service.url).hostname}:${service.port}`;
    } catch {
      // Fall through to host fields.
    }
  }
  const host = service.host_ip || service.hostname;
  return host ? `${host}:${service.port}` : null;
}

export type DerivableService = {
  id: number;
  kind?: string | null;
  url?: string | null;
  port?: number | null;
  desired_hostname?: string | null;
  proxy_mode?: string | null;
  host_ip?: string | null;
  hostname?: string | null;
};

// Checks the ledger derives from a service's route intent, URL, and port.
// Shared between the scheduler's sync and the service-update pruning in
// routes/services.ts so the two can't drift.
export function derivedChecksForService(service: DerivableService): Array<{ kind: string; target: string }> {
  const derived: Array<{ kind: string; target: string }> = [];
  if (service.desired_hostname?.trim() && service.proxy_mode !== 'none') {
    derived.push({ kind: 'http', target: `https://${service.desired_hostname.trim()}` });
  }
  if (service.url && /^https?:\/\//i.test(service.url)) {
    derived.push({ kind: 'http', target: service.url });
  }
  const socketTarget = socketTargetForService(service);
  if (socketTarget) {
    const kind = service.kind?.toLowerCase().includes('smtp') || [25, 465, 587].includes(Number(service.port)) ? 'smtp' : 'tcp';
    derived.push({ kind, target: socketTarget });
  }
  return derived;
}

export function syncUrlChecks() {
  const services = db.prepare(`
    SELECT services.id, services.kind, services.url, services.port, services.desired_hostname, services.proxy_mode, hosts.ip_address AS host_ip, hosts.hostname
    FROM services
    LEFT JOIN hosts ON hosts.id = services.host_id
  `).all() as DerivableService[];

  const existing = db.prepare('SELECT service_id, kind, target FROM checks').all() as Array<{ service_id: number; kind: string; target: string }>;
  const existingKeys = new Set(existing.map(check => `${check.service_id}:${check.kind}:${check.target}`));
  // Tombstones record checks the operator deleted; without them this sync
  // would silently resurrect every deleted derived check on the next tick.
  const tombstones = db.prepare('SELECT service_id, kind, target FROM check_tombstones').all() as Array<{ service_id: number; kind: string; target: string }>;
  for (const tombstone of tombstones) existingKeys.add(`${tombstone.service_id}:${tombstone.kind}:${tombstone.target}`);
  const insertCheck = db.prepare(`
    INSERT INTO checks (service_id, kind, target, interval_seconds)
    VALUES (?, ?, ?, 300)
  `);

  let created = 0;
  for (const service of services) {
    for (const check of derivedChecksForService(service)) {
      const key = `${service.id}:${check.kind}:${check.target}`;
      if (!existingKeys.has(key)) {
        insertCheck.run(service.id, check.kind, check.target);
        existingKeys.add(key);
        created += 1;
      }
    }
  }

  return { created };
}

function requestUrl(target: string, rejectUnauthorized: boolean): Promise<{ statusCode: number; statusMessage: string; certExpires?: string }> {
  const url = new URL(target);
  const client = url.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    const request = client.request(url, {
      method: 'GET',
      timeout: 8000,
      rejectUnauthorized
    }, (response) => {
      const socket = response.socket as unknown as { getPeerCertificate?: () => { valid_to?: string } } | null;
      const cert = socket?.getPeerCertificate?.();
      response.resume();
      response.on('end', () => {
        resolve({
          statusCode: response.statusCode ?? 0,
          statusMessage: response.statusMessage ?? '',
          certExpires: cert?.valid_to
        });
      });
    });

    request.on('timeout', () => request.destroy(new Error('HTTP check timed out')));
    request.on('error', reject);
    request.end();
  });
}

const TLS_FAILURE_CODES = new Set([
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_UNTRUSTED',
  'CERT_REVOKED',
  'CERT_SIGNATURE_FAILURE',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'HOSTNAME_MISMATCH',
  'EPROTO'
]);

// Distinguishes certificate-verification failures (worth retrying without
// verification to report "reachable but TLS-invalid") from plain
// unreachability (retrying just doubles the timeout for a down service).
export function isTlsFailure(error: unknown): boolean {
  const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : '';
  if (TLS_FAILURE_CODES.has(code) || code.startsWith('ERR_TLS_')) return true;
  const message = error instanceof Error ? error.message : '';
  return /certificat|self[ -]signed|ssl routines|tls/i.test(message) && !/timed out/i.test(message);
}

async function checkHttpUrl(target: string): Promise<HttpCheckResult> {
  const url = new URL(target);
  const protocol = url.protocol === 'https:' ? 'https' : 'http';

  if (protocol === 'http') {
    const response = await requestUrl(target, false);
    return { ...response, protocol, tlsValid: null };
  }

  try {
    const response = await requestUrl(target, true);
    return { ...response, protocol, tlsValid: true };
  } catch (error) {
    if (process.env.ALLOW_INSECURE_TLS === 'false' || !isTlsFailure(error)) throw error;
    const tlsError = error instanceof Error ? error.message : 'TLS verification failed';
    const response = await requestUrl(target, false);
    return { ...response, protocol, tlsValid: false, tlsError };
  }
}

function parseSocketTarget(target: string): ParsedSocketTarget {
  const trimmed = target.trim();
  const url = trimmed.includes('://') ? new URL(trimmed) : null;
  if (url) return { host: url.hostname, port: Number(url.port || (url.protocol === 'smtp:' ? 25 : '0')) };

  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon <= 0) throw new Error('TCP target must look like host:port');
  const host = trimmed.slice(0, lastColon).replace(/^\[/, '').replace(/\]$/, '');
  const port = Number(trimmed.slice(lastColon + 1));
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('TCP target must look like host:port');
  return { host, port };
}

function checkSocket(target: string): Promise<{ message: string }> {
  const parsed = parseSocketTarget(target);
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(parsed);
    socket.setTimeout(5000);
    socket.once('connect', () => {
      socket.end();
      resolve({ message: `TCP ${parsed.host}:${parsed.port} reachable` });
    });
    socket.once('timeout', () => socket.destroy(new Error(`TCP ${parsed.host}:${parsed.port} timed out`)));
    socket.once('error', reject);
  });
}

// Number of days before TLS cert expiry at which HTTP checks degrade.
function certExpiryWarnDays() {
  const parsed = Number(process.env.CERT_EXPIRY_WARN_DAYS ?? 14);
  if (!Number.isFinite(parsed) || parsed < 0) return 14;
  return parsed;
}

export function certExpiryDays(validTo: string, now = Date.now()): number | null {
  const expiresAt = Date.parse(validTo);
  if (Number.isNaN(expiresAt)) return null;
  return Math.floor((expiresAt - now) / 86_400_000);
}

// Oldest open incident on any service this one transitively depends on. If a
// root-cause incident exists upstream, the new downstream incident links to it
// and stays out of notifications — one failure, one alert.
function findRootIncident(serviceId: number): { id: number; service_name: string } | undefined {
  return db.prepare(`
    WITH RECURSIVE upstream(id, depth, path) AS (
      SELECT depends_on_service_id, 1, printf('%d', depends_on_service_id)
      FROM dependencies WHERE service_id = ?
      UNION ALL
      SELECT dependencies.depends_on_service_id, upstream.depth + 1, upstream.path || ',' || dependencies.depends_on_service_id
      FROM dependencies
      JOIN upstream ON dependencies.service_id = upstream.id
      WHERE upstream.depth < 8 AND instr(upstream.path, printf('%d', dependencies.depends_on_service_id)) = 0
    )
    SELECT incidents.id, services.name AS service_name
    FROM incidents
    JOIN upstream ON upstream.id = incidents.service_id
    JOIN services ON services.id = incidents.service_id
    WHERE incidents.status = 'open'
    ORDER BY incidents.opened_at ASC, incidents.id ASC
    LIMIT 1
  `).get(serviceId) as { id: number; service_name: string } | undefined;
}

function downstreamServiceCount(serviceId: number): number {
  const row = db.prepare(`
    WITH RECURSIVE impact(dependent_id, depth, path) AS (
      SELECT service_id, 1, printf('%d', service_id)
      FROM dependencies WHERE depends_on_service_id = ?
      UNION ALL
      SELECT dependencies.service_id, impact.depth + 1, impact.path || ',' || dependencies.service_id
      FROM dependencies
      JOIN impact ON dependencies.depends_on_service_id = impact.dependent_id
      WHERE impact.depth < 8 AND instr(impact.path, printf('%d', dependencies.service_id)) = 0
    )
    SELECT COUNT(DISTINCT dependent_id) AS count FROM impact
  `).get(serviceId) as { count: number };
  return row.count;
}

function recordIncidentState(serviceId: number, serviceName: string, status: string, message: string) {
  const findOpenIncident = db.prepare("SELECT id, root_incident_id FROM incidents WHERE service_id = ? AND status = 'open' LIMIT 1");
  const openIncident = db.prepare(`
    INSERT INTO incidents (service_id, title, severity, status, notes, root_incident_id)
    VALUES (?, ?, ?, 'open', ?, ?)
  `);
  const resolveIncident = db.prepare(`
    UPDATE incidents
    SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP, notes = notes || ?
    WHERE id = ?
  `);
  const existing = findOpenIncident.get(serviceId) as { id: number; root_incident_id: number | null } | undefined;

  if (status === 'healthy') {
    if (existing) {
      resolveIncident.run(`\nResolved automatically after healthy check: ${message}`, existing.id);
      // Downstream incidents were silent on open, so they stay silent on resolve.
      if (existing.root_incident_id === null && !inMaintenanceWindow(serviceId)) {
        dispatchNotification({ severity: 'info', title: `${serviceName} recovered`, detail: message, source: 'incidents' });
      }
    }
    return;
  }

  // 'unknown' (unarmed heartbeats, unregistered kinds) is visible as service
  // status but is not incident-worthy: nothing is confirmed broken yet.
  if (status === 'unknown') return;

  if (!existing) {
    const severity = status === 'down' ? 'critical' : 'warning';
    const root = findRootIncident(serviceId);
    if (root) {
      openIncident.run(serviceId, `${serviceName} is ${status}`, severity,
        `Opened automatically from health check: ${message}\nSuppressed: downstream of "${root.service_name}" (incident #${root.id}).`, root.id);
      return;
    }
    const blast = downstreamServiceCount(serviceId);
    const blastNote = blast > 0 ? ` · ${blast} dependent service${blast === 1 ? '' : 's'} may be impacted.` : '';
    const maintenance = inMaintenanceWindow(serviceId);
    const maintenanceNote = maintenance ? '\nMaintenance window active: notification suppressed.' : '';
    openIncident.run(serviceId, `${serviceName} is ${status}`, severity, `Opened automatically from health check: ${message}${blastNote}${maintenanceNote}`, null);
    if (!maintenance) {
      dispatchNotification({
        severity: status === 'down' ? 'critical' : 'warning',
        title: `${serviceName} is ${status}`,
        detail: `${message}${blastNote}`,
        source: 'incidents'
      });
    }
  }
}

// Once a root incident is no longer open, a downstream incident that was
// opened suppressed (silent, "one failure one alert") must stop hiding a
// service that is still failing on its own. Promote such incidents to
// independent (root_incident_id = NULL) so they become visible first-class
// incidents instead of lingering silent or auto-resolving unnoticed — without
// firing a fresh alert now (the operator asked for no late re-alert). A
// suppressed incident whose service has since recovered has nothing left to
// track once its root is gone, so it is resolved quietly.
function reconcileSuppressedIncidents() {
  const orphaned = db.prepare(`
    SELECT incidents.id, incidents.root_incident_id, services.status AS service_status
    FROM incidents
    JOIN services ON services.id = incidents.service_id
    WHERE incidents.status = 'open' AND incidents.root_incident_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM incidents root
        WHERE root.id = incidents.root_incident_id AND root.status = 'open'
      )
  `).all() as Array<{ id: number; root_incident_id: number; service_status: string }>;
  if (orphaned.length === 0) return;

  const promote = db.prepare("UPDATE incidents SET root_incident_id = NULL, notes = notes || ? WHERE id = ?");
  const resolve = db.prepare("UPDATE incidents SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP, notes = notes || ? WHERE id = ?");
  for (const incident of orphaned) {
    if (['down', 'degraded'].includes(incident.service_status)) {
      promote.run(`\nRoot incident #${incident.root_incident_id} cleared but this service is still ${incident.service_status}; promoted to an independent incident.`, incident.id);
    } else {
      resolve.run(`\nResolved automatically: root incident #${incident.root_incident_id} cleared and this service is healthy again.`, incident.id);
    }
  }
}

function recordResult(check: CheckRow, status: string, message: string, latency: number) {
  db.prepare(`
    INSERT INTO check_results (check_id, status, message, latency_ms)
    VALUES (?, ?, ?, ?)
  `).run(check.id, status, message, latency);
  return { checkId: check.id, serviceId: check.service_id, service: check.service_name, status, message, latencyMs: latency };
}

function worstStatus(statuses: string[]) {
  if (statuses.includes('down')) return 'down';
  if (statuses.includes('degraded')) return 'degraded';
  if (statuses.includes('healthy')) return 'healthy';
  return 'unknown';
}

function isRouteCheck(target: string, desiredHostname?: string) {
  if (!desiredHostname?.trim()) return false;
  try {
    return new URL(target).hostname.toLowerCase() === desiredHostname.trim().toLowerCase();
  } catch {
    return false;
  }
}

// Pluggable check handlers. A handler receives the check row (kind, target,
// plus service context like tls_mode) and returns a status + message; throwing
// records the check as down with the error message. Register new kinds at
// startup before the first run — see docs/extending-checks.md.
export type CheckContext = Readonly<CheckRow>;
export type CheckOutcome = { status: 'healthy' | 'degraded' | 'down' | 'unknown'; message: string };
export type CheckHandler = (check: CheckContext) => Promise<CheckOutcome>;

const checkHandlers = new Map<string, CheckHandler>();

export function registerCheckKind(kind: string, handler: CheckHandler) {
  const key = kind.trim().toLowerCase();
  if (!key) throw new Error('Check kind must be a non-empty string');
  checkHandlers.set(key, handler);
}

export function registeredCheckKinds(): string[] {
  return [...checkHandlers.keys()];
}

registerCheckKind('http', async (check) => {
  const response = await checkHttpUrl(check.target);
  const reachable = response.statusCode >= 200 && response.statusCode < 400;
  const secure = response.protocol === 'https' && response.tlsValid === true;
  const expectedSelfSigned = response.tlsValid === false && check.tls_mode === 'upstream_self_signed' && !isRouteCheck(check.target, check.desired_hostname);
  const expiryDays = response.certExpires ? certExpiryDays(response.certExpires) : null;
  const certExpiring = expiryDays !== null && expiryDays <= certExpiryWarnDays();
  const status = !reachable ? 'down' : (secure || expectedSelfSigned) && !certExpiring ? 'healthy' : 'degraded';
  const expiringNote = certExpiring ? ` · CERT_EXPIRING_IN_${expiryDays}D` : '';
  const expiryNote = response.certExpires ? ` · CERT_EXPIRES=${response.certExpires}${expiringNote}` : '';
  const securityNote = response.protocol === 'http'
    ? 'INSECURE_HTTP'
    : response.tlsValid === false
      ? expectedSelfSigned ? `TLS_INVALID_EXPECTED: ${response.tlsError}${expiryNote}` : `TLS_INVALID: ${response.tlsError}${expiryNote}`
      : `TLS_VALID${expiryNote}`;
  return { status, message: `HTTP ${response.statusCode} ${response.statusMessage} · ${securityNote}` };
});

registerCheckKind('tcp', async (check) => {
  const response = await checkSocket(check.target);
  return { status: 'healthy', message: response.message };
});

registerCheckKind('smtp', async (check) => {
  const response = await checkSocket(check.target);
  return { status: 'healthy', message: response.message.replace('TCP', 'SMTP') };
});

// Dead-man's-switch evaluation: the job pings us, silence is the failure.
// interval_seconds is the expected ping window; size it with slack for the
// job's own schedule (hourly cron → 3900-4500s, not 3600s).
export function heartbeatStatus(lastPingAt: string | null | undefined, windowSeconds: number, now = Date.now()): CheckOutcome {
  if (!lastPingAt) return { status: 'unknown', message: 'No ping received yet — send one to the ping URL to arm this check.' };
  const pingedAt = Date.parse(lastPingAt);
  if (Number.isNaN(pingedAt)) return { status: 'unknown', message: `Unreadable last ping timestamp: ${lastPingAt}` };
  const ageSeconds = Math.max(0, Math.floor((now - pingedAt) / 1000));
  if (ageSeconds <= windowSeconds) return { status: 'healthy', message: `Heartbeat: last ping ${ageSeconds}s ago (window ${windowSeconds}s)` };
  return { status: 'down', message: `Heartbeat overdue: last ping ${ageSeconds}s ago exceeds the ${windowSeconds}s window` };
}

registerCheckKind('heartbeat', async (check) => heartbeatStatus(check.last_ping_at, check.interval_seconds));

// ICMP needs privileges Node doesn't have, so ping shells out to the system
// binary. execFile uses no shell; the validation also rejects a leading '-'
// so a target can never be parsed as a flag.
export function isSafePingTarget(target: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9.:_-]*$/.test(target);
}

function pingOnce(host: string): Promise<{ timeMs: number | null }> {
  const args = process.platform === 'darwin' ? ['-c', '1', '-t', '5', host] : ['-c', '1', '-W', '5', host];
  return new Promise((resolvePing, rejectPing) => {
    execFile('ping', args, { timeout: 8000 }, (error, stdout) => {
      if (error) return rejectPing(new Error(`Ping ${host} failed: no reply`));
      const match = /time[=<]([\d.]+)\s*ms/.exec(String(stdout));
      resolvePing({ timeMs: match ? Number(match[1]) : null });
    });
  });
}

registerCheckKind('ping', async (check) => {
  const host = check.target.trim();
  if (!isSafePingTarget(host)) return { status: 'unknown', message: `Ping target "${host}" must be a plain hostname or IP` };
  const result = await pingOnce(host);
  return { status: 'healthy', message: `Ping reply from ${host}${result.timeMs !== null ? ` in ${result.timeMs}ms` : ''}` };
});

// SSH kinds shell out to the system ssh binary with BatchMode (never prompts,
// so a missing key fails fast instead of hanging) and strict target
// validation. The remote side runs through a shell, so every injected piece
// is charset-validated first — no quotes, spaces, or separators survive.
const SSH_ARGS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', '-o', 'StrictHostKeyChecking=accept-new'];

export function parseSshTarget(target: string): { userHost: string; extra: string | null } | null {
  const trimmed = target.trim();
  const match = /^((?:[a-zA-Z0-9._-]+@)?[a-zA-Z0-9][a-zA-Z0-9._-]*)(?::(.+))?$/.exec(trimmed);
  if (!match) return null;
  return { userHost: match[1], extra: match[2] ?? null };
}

function runSsh(userHost: string, command: string): Promise<{ ok: boolean; stdout: string; transportError: boolean }> {
  return new Promise(resolveSsh => {
    execFile('ssh', [...SSH_ARGS, '--', userHost, command], { timeout: 12_000 }, (error, stdout) => {
      const err = error as (Error & { code?: number | string; killed?: boolean }) | null;
      resolveSsh({
        ok: !err,
        stdout: String(stdout ?? '').trim(),
        // ssh exits 255 on transport/auth failure; anything else is the
        // remote command's own exit code.
        transportError: Boolean(err && (err.code === 255 || err.code === 'ETIMEDOUT' || err.killed === true))
      });
    });
  });
}

// df -P output: header, then "<fs> <blocks> <used> <available> <cap%> <mount>".
export function parseDfOutput(output: string): { usedPercent: number; availableKb: number } | null {
  const lines = output.trim().split('\n');
  const last = lines[lines.length - 1]?.trim().split(/\s+/);
  if (!last || last.length < 6) return null;
  const usedPercent = Number(last[4].replace('%', ''));
  const availableKb = Number(last[3]);
  if (!Number.isFinite(usedPercent)) return null;
  return { usedPercent, availableKb: Number.isFinite(availableKb) ? availableKb : 0 };
}

export function diskOutcome(path: string, usage: { usedPercent: number; availableKb: number }): CheckOutcome {
  const freeGb = (usage.availableKb / 1024 / 1024).toFixed(1);
  const message = `Disk ${path}: ${usage.usedPercent}% used, ${freeGb} GiB free`;
  if (usage.usedPercent >= 95) return { status: 'down', message: `${message} · CRITICALLY FULL` };
  if (usage.usedPercent >= 85) return { status: 'degraded', message: `${message} · filling up` };
  return { status: 'healthy', message };
}

registerCheckKind('ssh-disk', async (check) => {
  const parsed = parseSshTarget(check.target);
  if (!parsed) return { status: 'unknown', message: `ssh-disk target must look like user@host or user@host:/mount` };
  const path = parsed.extra ?? '/';
  if (!/^\/[A-Za-z0-9._/-]*$/.test(path)) return { status: 'unknown', message: `ssh-disk path "${path}" must be an absolute path without spaces or quotes` };
  const result = await runSsh(parsed.userHost, `df -P '${path}'`);
  if (result.transportError) throw new Error(`SSH to ${parsed.userHost} failed (check keys and BatchMode access)`);
  if (!result.ok) throw new Error(`df failed on ${parsed.userHost}: ${result.stdout || 'no output'}`);
  const usage = parseDfOutput(result.stdout);
  if (!usage) throw new Error(`Could not parse df output from ${parsed.userHost}`);
  return diskOutcome(path, usage);
});

registerCheckKind('ssh-systemd', async (check) => {
  const parsed = parseSshTarget(check.target);
  if (!parsed || !parsed.extra) return { status: 'unknown', message: 'ssh-systemd target must look like user@host:unit-name' };
  const unit = parsed.extra;
  if (!/^[A-Za-z0-9@._-]+$/.test(unit)) return { status: 'unknown', message: `ssh-systemd unit "${unit}" has unsupported characters` };
  const result = await runSsh(parsed.userHost, `systemctl is-active '${unit}'`);
  if (result.transportError) throw new Error(`SSH to ${parsed.userHost} failed (check keys and BatchMode access)`);
  if (result.stdout === 'active') return { status: 'healthy', message: `systemd unit ${unit} is active on ${parsed.userHost}` };
  return { status: 'down', message: `systemd unit ${unit} is ${result.stdout || 'not active'} on ${parsed.userHost}` };
});

const dnsResolver = new Resolver({ timeout: 5000, tries: 1 });

registerCheckKind('dns', async (check) => {
  const name = check.target.trim();
  try {
    const addresses = await dnsResolver.resolve4(name);
    return { status: 'healthy', message: `DNS A ${name} → ${addresses.slice(0, 3).join(', ')}${addresses.length > 3 ? '…' : ''}` };
  } catch {
    try {
      const addresses = await dnsResolver.resolve6(name);
      return { status: 'healthy', message: `DNS AAAA ${name} → ${addresses.slice(0, 3).join(', ')}` };
    } catch (error) {
      throw new Error(`DNS lookup failed for ${name}: ${error instanceof Error ? error.message : 'no records'}`);
    }
  }
});

async function runSingleCheck(check: CheckRow) {
  const started = Date.now();
  const handler = checkHandlers.get(check.kind.toLowerCase());
  try {
    if (!handler) return recordResult(check, 'unknown', `No handler registered for check kind "${check.kind}"`, 0);
    const outcome = await handler(check);
    return recordResult(check, outcome.status, outcome.message, Date.now() - started);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown check failure';
    return recordResult(check, 'down', message, Date.now() - started);
  }
}

// dueOnly (the scheduler's mode) honors each check's interval_seconds: a
// check runs when it has no result newer than its interval. The 15s grace
// absorbs the lag between a tick starting and the result row being written —
// without it, a check whose interval equals the tick cadence would look
// "fresh" on every other tick and run at half its configured rate. Heartbeats
// are exempt: their interval_seconds is the ping window, and an overdue job
// should be caught on the next tick, not one window later. Manual runs
// (POST /api/checks/run) omit dueOnly and run everything.
// Every pass that recomputes services.status + incident state — the scheduled
// tick, POST /api/checks/run, and POST /api/checks/:id/run — runs through this
// chain so they execute one at a time. Without it a manual run could interleave
// with a scheduled tick and both recompute the same service's status at once,
// producing a transient incident open/resolve flap.
let checkRunChain: Promise<unknown> = Promise.resolve();
function serializeCheckRun<T>(task: () => Promise<T>): Promise<T> {
  const next = checkRunChain.then(task, task);
  checkRunChain = next.then(() => undefined, () => undefined);
  return next;
}

export async function runChecks(options: { dueOnly?: boolean } = {}) {
  return serializeCheckRun(() => runChecksInner(options));
}

async function runChecksInner(options: { dueOnly?: boolean } = {}) {
  lastStartedAt = new Date().toISOString();
  syncUrlChecks();

  const checks = db.prepare(`
    SELECT checks.*, services.name AS service_name, services.tls_mode, services.desired_hostname
    FROM checks
    JOIN services ON services.id = checks.service_id
    WHERE checks.enabled = 1
      AND (
        ? = 0
        OR checks.kind = 'heartbeat'
        OR NOT EXISTS (
          SELECT 1 FROM check_results
          WHERE check_results.check_id = checks.id
            AND (julianday('now') - julianday(check_results.checked_at)) * 86400 < MAX(checks.interval_seconds - 15, 0)
        )
      )
  `).all(options.dueOnly ? 1 : 0) as CheckRow[];

  try {
    const limit = pLimit(checkConcurrency());
    const results = await Promise.all(checks.map(check => limit(() => runSingleCheck(check))));

    const byService = new Map<number, typeof results>();
    for (const result of results) {
      byService.set(result.serviceId, [...(byService.get(result.serviceId) ?? []), result]);
    }

    const updateService = db.prepare('UPDATE services SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
    for (const [serviceId, serviceResults] of byService) {
      const status = worstStatus(serviceResults.map(result => result.status));
      const message = serviceResults.map(result => `${result.status}: ${result.message}`).join(' | ');
      const serviceName = serviceResults[0]?.service ?? 'Unknown service';
      updateService.run(status, serviceId);
      recordIncidentState(serviceId, serviceName, status, message);
    }

    // After every service in this pass has its new status, re-check whether any
    // suppressed downstream incident has outlived its root cause.
    reconcileSuppressedIncidents();

    lastCompletedAt = new Date().toISOString();
    lastError = null;
    return { ran: results.length, results };
  } catch (error) {
    lastError = error instanceof Error ? error.message : 'Unknown check runner error';
    throw error;
  }
}

export const runHttpChecks = runChecks;

// Manual "run now" for one check. The service's status is recomputed from
// every enabled check's most recent result, so a single manual run lands
// exactly like a scheduled pass would — including incident open/resolve.
export async function runCheckById(checkId: number) {
  return serializeCheckRun(() => runCheckByIdInner(checkId));
}

async function runCheckByIdInner(checkId: number) {
  const check = db.prepare(`
    SELECT checks.*, services.name AS service_name, services.tls_mode, services.desired_hostname
    FROM checks
    JOIN services ON services.id = checks.service_id
    WHERE checks.id = ?
  `).get(checkId) as CheckRow | undefined;
  if (!check) return null;

  const result = await runSingleCheck(check);

  const latestStatuses = (db.prepare(`
    SELECT (
      SELECT check_results.status FROM check_results
      WHERE check_results.check_id = checks.id
      ORDER BY check_results.checked_at DESC, check_results.id DESC
      LIMIT 1
    ) AS status
    FROM checks
    WHERE checks.service_id = ? AND checks.enabled = 1
  `).all(check.service_id) as Array<{ status: string | null }>)
    .map(row => row.status)
    .filter((status): status is string => Boolean(status));

  const serviceStatus = worstStatus(latestStatuses.length ? latestStatuses : [result.status]);
  db.prepare('UPDATE services SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(serviceStatus, check.service_id);
  recordIncidentState(check.service_id, check.service_name, serviceStatus, `${result.status}: ${result.message}`);
  // A single manual run can resolve a root; keep suppressed downstreams honest.
  reconcileSuppressedIncidents();
  return result;
}

export function startScheduledChecks(intervalMs = Number(process.env.CHECK_INTERVAL_MS ?? 300_000)): ScheduledChecksHandle | null {
  currentIntervalMs = intervalMs;
  if (process.env.DISABLE_SCHEDULER === 'true') return null;

  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    runChecks({ dueOnly: true })
      .catch((error) => {
        console.error('scheduled check run failed', error);
      })
      .finally(() => {
        running = false;
      });
  }, intervalMs).unref();

  return { stop: () => clearInterval(timer) };
}
