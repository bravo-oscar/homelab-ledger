import http from 'node:http';
import https from 'node:https';
import { db } from './db.js';

type CheckRow = { id: number; service_id: number; target: string; service_name: string };
type HttpCheckResult = { statusCode: number; statusMessage: string; protocol: 'http' | 'https'; tlsValid: boolean | null; tlsError?: string; certExpires?: string };

export function syncUrlChecks() {
  const services = db.prepare(`
    SELECT services.id, services.url
    FROM services
    LEFT JOIN checks ON checks.service_id = services.id AND checks.kind = 'http'
    WHERE services.url IS NOT NULL
      AND services.url != ''
      AND services.url LIKE 'http%'
      AND checks.id IS NULL
  `).all() as Array<{ id: number; url: string }>;

  const insertCheck = db.prepare(`
    INSERT INTO checks (service_id, kind, target, interval_seconds)
    VALUES (?, 'http', ?, 300)
  `);

  for (const service of services) insertCheck.run(service.id, service.url);
  return { created: services.length };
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
    if (process.env.ALLOW_INSECURE_TLS === 'false') throw error;
    const tlsError = error instanceof Error ? error.message : 'TLS verification failed';
    const response = await requestUrl(target, false);
    return { ...response, protocol, tlsValid: false, tlsError };
  }
}

function recordIncidentState(serviceId: number, serviceName: string, status: string, message: string) {
  const findOpenIncident = db.prepare("SELECT id FROM incidents WHERE service_id = ? AND status = 'open' LIMIT 1");
  const openIncident = db.prepare(`
    INSERT INTO incidents (service_id, title, severity, status, notes)
    VALUES (?, ?, ?, 'open', ?)
  `);
  const resolveIncident = db.prepare(`
    UPDATE incidents
    SET status = 'resolved', resolved_at = CURRENT_TIMESTAMP, notes = notes || ?
    WHERE id = ?
  `);
  const existing = findOpenIncident.get(serviceId) as { id: number } | undefined;

  if (status === 'healthy') {
    if (existing) resolveIncident.run(`\nResolved automatically after healthy check: ${message}`, existing.id);
    return;
  }

  if (!existing) {
    const severity = status === 'down' ? 'critical' : 'warning';
    openIncident.run(serviceId, `${serviceName} is ${status}`, severity, `Opened automatically from health check: ${message}`);
  }
}

export async function runHttpChecks() {
  syncUrlChecks();

  const insertResult = db.prepare(`
    INSERT INTO check_results (check_id, status, message, latency_ms)
    VALUES (?, ?, ?, ?)
  `);
  const updateService = db.prepare('UPDATE services SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
  const checks = db.prepare(`
    SELECT checks.*, services.name AS service_name
    FROM checks
    JOIN services ON services.id = checks.service_id
    WHERE checks.enabled = 1 AND checks.kind = 'http'
  `).all() as CheckRow[];

  const results = [];

  for (const check of checks) {
    const started = Date.now();
    try {
      const response = await checkHttpUrl(check.target);
      const latency = Date.now() - started;
      const reachable = response.statusCode >= 200 && response.statusCode < 400;
      const secure = response.protocol === 'https' && response.tlsValid === true;
      const status = reachable && secure ? 'healthy' : reachable ? 'degraded' : 'down';
      const expiryNote = response.certExpires ? ` · CERT_EXPIRES=${response.certExpires}` : '';
      const securityNote = response.protocol === 'http'
        ? 'INSECURE_HTTP'
        : response.tlsValid === false
          ? `TLS_INVALID: ${response.tlsError}${expiryNote}`
          : `TLS_VALID${expiryNote}`;
      const message = `HTTP ${response.statusCode} ${response.statusMessage} · ${securityNote}`;
      insertResult.run(check.id, status, message, latency);
      updateService.run(status, check.service_id);
      recordIncidentState(check.service_id, check.service_name, status, message);
      results.push({ checkId: check.id, service: check.service_name, status, message, latencyMs: latency });
    } catch (error) {
      const latency = Date.now() - started;
      const message = error instanceof Error ? error.message : 'Unknown check failure';
      insertResult.run(check.id, 'down', message, latency);
      updateService.run('down', check.service_id);
      recordIncidentState(check.service_id, check.service_name, 'down', message);
      results.push({ checkId: check.id, service: check.service_name, status: 'down', message, latencyMs: latency });
    }
  }

  return { ran: results.length, results };
}

export function startScheduledChecks(intervalMs = Number(process.env.CHECK_INTERVAL_MS ?? 300_000)) {
  if (process.env.DISABLE_SCHEDULER === 'true') return;

  setInterval(() => {
    runHttpChecks().catch((error) => {
      console.error('scheduled check run failed', error);
    });
  }, intervalMs).unref();
}
