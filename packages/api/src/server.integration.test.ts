import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

type TestApi = {
  app: FastifyInstance;
  dir: string;
  db: { close: () => void };
};

const testApis: TestApi[] = [];

async function startApi(): Promise<TestApi> {
  const dir = await mkdtemp(join(tmpdir(), 'homelab-ledger-api-test-'));
  await mkdir(join(dir, 'data'), { recursive: true });

  vi.resetModules();
  process.env.HOMELAB_LEDGER_DB = join(dir, 'data', 'test.sqlite');
  process.env.DISABLE_SCHEDULER = 'true';
  process.env.SEED_DEMO_DATA = 'false';

  const [{ createApp }, { db, migrate, seed }] = await Promise.all([
    import('./server.js'),
    import('./db.js')
  ]);

  migrate();
  seed();
  const app = await createApp({ serveStatic: false, logger: false });
  await app.ready();

  const api = { app, dir, db };
  testApis.push(api);
  return api;
}

afterEach(async () => {
  while (testApis.length) {
    const api = testApis.pop()!;
    await api.app.close();
    api.db.close();
    await rm(api.dir, { recursive: true, force: true });
  }
  delete process.env.HOMELAB_LEDGER_DB;
  delete process.env.DISABLE_SCHEDULER;
  delete process.env.SEED_DEMO_DATA;
  delete process.env.CORS_ALLOWED_ORIGINS;
  delete process.env.LEDGER_BACKUP_DIR;
  delete process.env.NOTIFICATIONS_ENABLED;
  delete process.env.NOTIFICATION_WEBHOOK_URL;
  delete process.env.NOTIFICATIONS_DRY_RUN;
});

async function jsonInject<T>(app: FastifyInstance, path: string, init?: { method?: string; body?: unknown }): Promise<{ statusCode: number; body: T }> {
  const response = await app.inject({
    method: init?.method ?? 'GET',
    url: path,
    payload: init?.body,
    headers: init?.body ? { 'content-type': 'application/json' } : undefined
  });
  return { statusCode: response.statusCode, body: response.json() as T };
}

describe('API integration smoke', () => {
  it('validates CRUD input and writes audit rows for mutations', async () => {
    const api = await startApi();

    const health = await jsonInject<{ ok: boolean }>(api.app, '/health');
    expect(health.statusCode).toBe(200);
    expect(health.body.ok).toBe(true);

    const invalid = await jsonInject<{ error: string }>(api.app, '/api/hosts', { method: 'POST', body: { kind: 'lxc' } });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body.error).toContain('name');

    const created = await jsonInject<{ id: number; name: string }>(api.app, '/api/hosts', { method: 'POST', body: { name: 'api-test-host', kind: 'lxc' } });
    expect(created.statusCode).toBe(201);
    expect(created.body.name).toBe('api-test-host');

    const hostInterface = await jsonInject<{ id: number; ip_address: string; vlan: string; role: string }>(api.app, `/api/hosts/${created.body.id}/interfaces`, { method: 'POST', body: { ip_address: '192.168.13.22', vlan: 'iot', role: 'haos-iot' } });
    expect(hostInterface.statusCode).toBe(201);
    expect(hostInterface.body).toMatchObject({ ip_address: '192.168.13.22', vlan: 'iot', role: 'haos-iot' });

    const hosts = await jsonInject<Array<{ id: number; interfaces: Array<{ ip_address: string }> }>>(api.app, '/api/hosts');
    expect(hosts.statusCode).toBe(200);
    expect(hosts.body.find(host => host.id === created.body.id)?.interfaces).toContainEqual(expect.objectContaining({ ip_address: '192.168.13.22' }));

    const scanStatus = await jsonInject<{ running: boolean; scannedHosts: number; totalHosts: number; found: number | null }>(api.app, '/api/discovery/scan/status');
    expect(scanStatus.statusCode).toBe(200);
    expect(scanStatus.body).toMatchObject({ running: false, scannedHosts: 0, totalHosts: 0, found: null });
    const cancelScan = await jsonInject<{ running: boolean }>(api.app, '/api/discovery/scan/cancel', { method: 'POST' });
    expect(cancelScan.statusCode).toBe(200);
    expect(cancelScan.body.running).toBe(false);
    const discoveryCandidate = await jsonInject<{ id: number }>(api.app, '/api/discovery/candidates', { method: 'POST', body: { ip_address: '192.168.13.44', open_ports: '[22,80,445]', guessed_kind: 'network-device', notes: 'no existing host match' } });
    expect(discoveryCandidate.statusCode).toBe(201);

    const service = await jsonInject<{ id: number; name: string }>(api.app, '/api/services', { method: 'POST', body: { host_id: created.body.id, name: 'api-test-service', kind: 'web', url: 'http://127.0.0.1:1', criticality: 'high' } });
    expect(service.statusCode).toBe(201);

    const upstreamService = await jsonInject<{ id: number; name: string }>(api.app, '/api/services', { method: 'POST', body: { host_id: created.body.id, name: 'api-test-upstream', kind: 'network', url: 'https://127.0.0.1:2', criticality: 'critical' } });
    expect(upstreamService.statusCode).toBe(201);

    const check = await jsonInject<{ id: number }>(api.app, '/api/checks', { method: 'POST', body: { service_id: service.body.id, kind: 'http', target: 'http://127.0.0.1:1', interval_seconds: 60, enabled: true } });
    expect(check.statusCode).toBe(201);

    const recovery = await jsonInject<{ id: number; label: string }>(api.app, '/api/recovery-points', { method: 'POST', body: { service_id: service.body.id, label: 'api-test-snapshot', kind: 'snapshot', status: 'available', review_after_days: 7 } });
    expect(recovery.statusCode).toBe(201);

    const dependency = await jsonInject<{ id: number }>(api.app, '/api/dependencies', { method: 'POST', body: { service_id: service.body.id, depends_on_service_id: upstreamService.body.id, notes: 'smoke dependency' } });
    expect(dependency.statusCode).toBe(201);


    const caddy = await jsonInject<{ id: number }>(api.app, '/api/services', { method: 'POST', body: { host_id: created.body.id, name: 'Caddy Gateway', kind: 'proxy', criticality: 'high' } });
    expect(caddy.statusCode).toBe(201);
    const pbs = await jsonInject<{ id: number }>(api.app, '/api/services', { method: 'POST', body: { host_id: created.body.id, name: 'Proxmox Backup Server', kind: 'backup', criticality: 'critical' } });
    expect(pbs.statusCode).toBe(201);
    const starterPreview = await jsonInject<{ candidates: Array<{ service_name: string; depends_on_service_name: string }>; created: number }>(api.app, '/api/dependencies/starter-pack', { method: 'POST' });
    expect(starterPreview.statusCode).toBe(200);
    expect(starterPreview.body.created).toBe(0);
    expect(starterPreview.body.candidates.some(item => item.service_name === 'api-test-service' && item.depends_on_service_name === 'Caddy Gateway')).toBe(true);
    const starterApply = await jsonInject<{ created: number }>(api.app, '/api/dependencies/starter-pack?apply=true', { method: 'POST' });
    expect(starterApply.statusCode).toBe(200);
    expect(starterApply.body.created).toBeGreaterThan(0);

    const backupSource = await jsonInject<{ id: number }>(api.app, '/api/backup-sources', { method: 'POST', body: { name: 'api-test-pbs', kind: 'pbs' } });
    expect(backupSource.statusCode).toBe(201);

    const backupArtifact = await jsonInject<{ id: number }>(api.app, '/api/backup-artifacts', { method: 'POST', body: { source_id: backupSource.body.id, service_id: service.body.id, external_id: 'vm/100/2026-06-04', kind: 'snapshot', status: 'available' } });
    expect(backupArtifact.statusCode).toBe(201);

    const manualSource = await jsonInject<{ id: number }>(api.app, '/api/backup-sources', { method: 'POST', body: { name: 'api-test-manual-backups', kind: 'manual' } });
    expect(manualSource.statusCode).toBe(201);
    const manualSync = await jsonInject<{ ok: boolean; mode: string; synced: number }>(api.app, `/api/backup-sources/${manualSource.body.id}/sync`, { method: 'POST' });
    expect(manualSync.statusCode).toBe(200);
    expect(manualSync.body).toMatchObject({ ok: true, mode: 'manual-review', synced: 0 });

    const pbsSync = await jsonInject<{ ok: boolean; mode: string; synced: number; errors: string[] }>(api.app, `/api/backup-sources/${backupSource.body.id}/sync`, { method: 'POST' });
    expect(pbsSync.statusCode).toBe(200);
    expect(pbsSync.body).toMatchObject({ ok: false, mode: 'proxmox-pbs', synced: 0 });
    expect(pbsSync.body.errors[0]).toContain('connector');
    const defaultPbsSync = await jsonInject<{ ok: boolean; mode: string; synced: number; errors: string[] }>(api.app, '/api/backup-sources/sync-proxmox', { method: 'POST' });
    expect(defaultPbsSync.statusCode).toBe(200);
    expect(defaultPbsSync.body).toMatchObject({ ok: false, mode: 'proxmox-pbs', synced: 0 });

    api.db.prepare("INSERT INTO incidents (service_id, title, severity, status, notes) VALUES (?, 'api-test-incident', 'warning', 'open', '')").run(service.body.id);
    const incidents = await jsonInject<Array<{ title: string }>>(api.app, '/api/incidents');
    expect(incidents.statusCode).toBe(200);
    expect(incidents.body.some(incident => incident.title === 'api-test-incident')).toBe(true);

    const risks = await jsonInject<Array<{ serviceId: number; message: string }>>(api.app, '/api/risks');
    expect(risks.statusCode).toBe(200);
    expect(risks.body.some(risk => risk.message.includes('insecure HTTP'))).toBe(true);
    expect(risks.body.some(risk => risk.message.includes('plain HTTP management UI'))).toBe(true);
    expect(risks.body.some(risk => risk.message.includes('exposes SMB'))).toBe(true);
    expect(risks.body.some(risk => risk.message.includes('exposes SSH'))).toBe(true);

    const audit = await jsonInject<Array<{ action: string; entity_type: string }>>(api.app, '/api/audit-log');
    expect(audit.statusCode).toBe(200);
    expect(audit.body.some(row => row.action === 'POST /api/hosts')).toBe(true);

    const template = await api.app.inject({ method: 'GET', url: '/api/import/template.csv' });
    expect(template.statusCode).toBe(200);
    expect(template.headers['content-type']).toContain('text/csv');
    expect(template.body).toContain('record_type,device_name');

    const csv = 'record_type,device_name,device_kind\ndevice,import-test,lxc\n';
    const preview = await jsonInject<{ devices: number; creates: number; warnings: string[] }>(api.app, '/api/import/preview', { method: 'POST', body: { csv } });
    expect(preview.statusCode).toBe(200);
    expect(preview.body).toMatchObject({ devices: 1, creates: 1, warnings: [] });

    const dns = await jsonInject<{ checked: number; results: Array<{ hostname: string; status: string }> }>(api.app, '/api/dns/verify', { method: 'POST', body: { records: [{ hostname: 'invalid.localdomain.test', expectedIp: '127.0.0.1' }] } });
    expect(dns.statusCode).toBe(200);
    expect(dns.body.checked).toBe(1);
    expect(dns.body.results[0].status).toBe('missing');

    const exported = await jsonInject<{ schemaVersion: number; hosts: Array<{ name: string }>; hostInterfaces: Array<{ ip_address: string }>; services: Array<{ name: string }> }>(api.app, '/api/export');
    expect(exported.statusCode).toBe(200);
    expect(exported.body.schemaVersion).toBe(1);
    expect(exported.body.hosts.some(host => host.name === 'api-test-host')).toBe(true);
    expect(exported.body.hostInterfaces.some(iface => iface.ip_address === '192.168.13.22')).toBe(true);
    expect(exported.body.services.some(item => item.name === 'api-test-service')).toBe(true);
  });

  it('returns real HTTP semantics: 404 for missing rows, 409 for conflicts', async () => {
    const api = await startApi();

    expect((await jsonInject(api.app, '/api/hosts/9999', { method: 'PUT', body: { name: 'ghost' } })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/hosts/9999', { method: 'DELETE' })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/services/9999', { method: 'PUT', body: { name: 'ghost' } })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/services/9999', { method: 'DELETE' })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/checks/9999', { method: 'DELETE' })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/checks/9999/toggle', { method: 'POST' })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/incidents/9999/resolve', { method: 'POST' })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/incidents/9999/acknowledge', { method: 'POST' })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/recovery-points/9999/verify', { method: 'POST' })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/recovery-points/9999', { method: 'DELETE' })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/maintenance-windows/9999', { method: 'DELETE' })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/dependencies/9999', { method: 'DELETE' })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/discovery/candidates/9999/ignore', { method: 'POST' })).statusCode).toBe(404);

    const first = await jsonInject(api.app, '/api/hosts', { method: 'POST', body: { name: 'dup-host' } });
    expect(first.statusCode).toBe(201);
    const dup = await jsonInject<{ error: string }>(api.app, '/api/hosts', { method: 'POST', body: { name: 'dup-host' } });
    expect(dup.statusCode).toBe(409);
    // Friendly, non-leaky constraint message (no raw "UNIQUE constraint failed: hosts.name").
    expect(dup.body.error).toContain('already exists');
    expect(dup.body.error).not.toContain('constraint');
  });

  it('pages incidents and the audit log with clamped limit/offset', async () => {
    const api = await startApi();
    const insertIncident = api.db.prepare("INSERT INTO incidents (service_id, title, severity, status, notes, opened_at) VALUES (NULL, ?, 'warning', 'open', '', datetime('now', ?))");
    for (let index = 0; index < 60; index += 1) insertIncident.run(`paged-${index}`, `-${index} minutes`);

    const defaultPage = await jsonInject<Array<{ title: string }>>(api.app, '/api/incidents');
    expect(defaultPage.body).toHaveLength(50);
    expect(defaultPage.body[0].title).toBe('paged-0');

    const secondPage = await jsonInject<Array<{ title: string }>>(api.app, '/api/incidents?limit=50&offset=50');
    expect(secondPage.body).toHaveLength(10);
    expect(secondPage.body[0].title).toBe('paged-50');

    const clamped = await jsonInject<Array<{ title: string }>>(api.app, '/api/incidents?limit=99999');
    expect(clamped.body).toHaveLength(60);

    // Audit log pages too (rows exist from the mutations startApi ran).
    const auditPage = await jsonInject<Array<{ id: number }>>(api.app, '/api/audit-log?limit=1');
    expect(auditPage.body.length).toBeLessThanOrEqual(1);
  });

  it('runs a single check on demand and 404s unknown ids', async () => {
    const api = await startApi();
    const host = await jsonInject<{ id: number }>(api.app, '/api/hosts', { method: 'POST', body: { name: 'run-now-host' } });
    const service = await jsonInject<{ id: number }>(api.app, '/api/services', { method: 'POST', body: { host_id: host.body.id, name: 'run-now-service' } });
    const check = await jsonInject<{ id: number }>(api.app, '/api/checks', { method: 'POST', body: { service_id: service.body.id, kind: 'tcp', target: '127.0.0.1:1' } });

    const run = await jsonInject<{ status: string; checkId: number }>(api.app, `/api/checks/${check.body.id}/run`, { method: 'POST' });
    expect(run.statusCode).toBe(200);
    expect(run.body.checkId).toBe(check.body.id);
    expect(['down', 'healthy']).toContain(run.body.status);

    expect((await jsonInject(api.app, '/api/checks/9999/run', { method: 'POST' })).statusCode).toBe(404);
  });

  it('self-backup: snapshot, list, download, and system info', async () => {
    process.env.LEDGER_BACKUP_DIR = join(tmpdir(), `hl-backups-${Date.now()}`);
    const api = await startApi();
    await jsonInject(api.app, '/api/hosts', { method: 'POST', body: { name: 'backup-host' } });

    const created = await jsonInject<{ ok: boolean; name: string; sizeBytes: number }>(api.app, '/api/system/backup', { method: 'POST' });
    expect(created.statusCode).toBe(201);
    expect(created.body.sizeBytes).toBeGreaterThan(0);

    const listed = await jsonInject<Array<{ name: string }>>(api.app, '/api/system/backups');
    expect(listed.body.some(backup => backup.name === created.body.name)).toBe(true);

    const download = await api.app.inject({ method: 'GET', url: `/api/system/backups/${created.body.name}/download` });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toContain('application/octet-stream');
    expect(download.rawPayload.length).toBe(created.body.sizeBytes);
    expect((await api.app.inject({ method: 'GET', url: '/api/system/backups/../../etc/passwd/download' })).statusCode).toBe(404);

    const info = await jsonInject<{ version: string; counts: Record<string, number>; backups: { count: number } }>(api.app, '/api/system/info');
    expect(info.statusCode).toBe(200);
    expect(info.body.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(info.body.counts.hosts).toBe(1);
    expect(info.body.backups.count).toBeGreaterThanOrEqual(1);

    await rm(process.env.LEDGER_BACKUP_DIR!, { recursive: true, force: true });
  });

  it('JSON import restores an export into a fresh install and regenerates heartbeat tokens', async () => {
    const source = await startApi();
    const host = await jsonInject<{ id: number }>(source.app, '/api/hosts', { method: 'POST', body: { name: 'restore-host' } });
    await jsonInject(source.app, `/api/hosts/${host.body.id}/interfaces`, { method: 'POST', body: { ip_address: '10.9.8.7', vlan: 'restore-test', role: 'api' } });
    const service = await jsonInject<{ id: number }>(source.app, '/api/services', { method: 'POST', body: { host_id: host.body.id, name: 'restore-service', url: 'http://restore.local/' } });
    const upstream = await jsonInject<{ id: number }>(source.app, '/api/services', { method: 'POST', body: { host_id: host.body.id, name: 'restore-upstream' } });
    await jsonInject(source.app, '/api/dependencies', { method: 'POST', body: { service_id: service.body.id, depends_on_service_id: upstream.body.id, notes: 'restore dep' } });
    const heartbeat = await jsonInject<{ id: number; target: string }>(source.app, '/api/checks', { method: 'POST', body: { service_id: service.body.id, kind: 'heartbeat', interval_seconds: 3600 } });
    await jsonInject(source.app, '/api/recovery-points', { method: 'POST', body: { service_id: service.body.id, label: 'restore-proof', kind: 'snapshot' } });
    const exported = await jsonInject<Record<string, unknown>>(source.app, '/api/export');

    const target = await startApi();
    process.env.LEDGER_BACKUP_DIR = join(tmpdir(), `hl-restore-backups-${Date.now()}`);
    const conflictTest = await jsonInject(target.app, '/api/hosts', { method: 'POST', body: { name: 'pre-existing' } });
    expect(conflictTest.statusCode).toBe(201);
    expect((await jsonInject(target.app, '/api/import/json', { method: 'POST', body: exported.body })).statusCode).toBe(409);

    const replaced = await jsonInject<{ ok: boolean; imported: Record<string, number>; heartbeatTokensRegenerated: number; safetyBackup: string | null }>(target.app, '/api/import/json?replace=true', { method: 'POST', body: exported.body });
    expect(replaced.statusCode).toBe(200);
    expect(replaced.body.imported.hosts).toBe(1);
    expect(replaced.body.imported.hostInterfaces).toBe(1);
    expect(replaced.body.imported.services).toBe(2);
    expect(replaced.body.imported.dependencies).toBe(1);
    expect(replaced.body.heartbeatTokensRegenerated).toBe(1);
    // A replace-wipe of a ledger that had data must leave a pre-wipe snapshot behind.
    expect(replaced.body.safetyBackup).toBeTruthy();
    const safetyBackups = await jsonInject<Array<{ name: string }>>(target.app, '/api/system/backups');
    expect(safetyBackups.body.some(backup => backup.name === replaced.body.safetyBackup)).toBe(true);
    await rm(process.env.LEDGER_BACKUP_DIR!, { recursive: true, force: true });
    delete process.env.LEDGER_BACKUP_DIR;

    const hosts = await jsonInject<Array<{ name: string; interfaces?: Array<{ ip_address: string }> }>>(target.app, '/api/hosts');
    expect(hosts.body.map(item => item.name)).toEqual(['restore-host']);
    expect(hosts.body[0].interfaces?.map(item => item.ip_address)).toEqual(['10.9.8.7']);
    const deps = await jsonInject<Array<{ service_name: string; depends_on_service_name: string }>>(target.app, '/api/dependencies');
    expect(deps.body[0].service_name).toBe('restore-service');

    // Regenerated token is fresh, valid, and different from the original.
    type CheckRowOut = { id: number; kind: string; target: string };
    const checks = await jsonInject<CheckRowOut[]>(target.app, '/api/checks');
    const restoredHeartbeat = checks.body.find(item => item.kind === 'heartbeat')!;
    expect(restoredHeartbeat.target.startsWith('hb_')).toBe(true);
    expect(restoredHeartbeat.target).not.toBe('hb_redacted');
    expect(restoredHeartbeat.target).not.toBe(heartbeat.body.target);
    expect((await jsonInject(target.app, `/api/ping/${restoredHeartbeat.target}`)).statusCode).toBe(200);
  });

  it('supports manual incident lifecycle: create, edit, reopen, unacknowledge', async () => {
    const api = await startApi();
    const created = await jsonInject<{ id: number; status: string; severity: string }>(api.app, '/api/incidents', { method: 'POST', body: { title: 'Power blip in rack', severity: 'critical', notes: 'UPS caught it.' } });
    expect(created.statusCode).toBe(201);
    expect(created.body.status).toBe('open');

    expect((await jsonInject(api.app, '/api/incidents', { method: 'POST', body: { severity: 'critical' } })).statusCode).toBe(400);
    expect((await jsonInject(api.app, '/api/incidents', { method: 'POST', body: { title: 'x', severity: 'nuclear' } })).statusCode).toBe(400);

    const patched = await jsonInject<{ severity: string; title: string }>(api.app, `/api/incidents/${created.body.id}`, { method: 'PATCH', body: { severity: 'warning' } });
    expect(patched.body.severity).toBe('warning');
    expect(patched.body.title).toBe('Power blip in rack');

    await jsonInject(api.app, `/api/incidents/${created.body.id}/acknowledge`, { method: 'POST' });
    await jsonInject(api.app, `/api/incidents/${created.body.id}/unacknowledge`, { method: 'POST' });
    const afterUnack = (await jsonInject<Array<{ id: number; acknowledged_at: string | null }>>(api.app, '/api/incidents')).body.find(item => item.id === created.body.id)!;
    expect(afterUnack.acknowledged_at).toBeNull();

    expect((await jsonInject(api.app, `/api/incidents/${created.body.id}/reopen`, { method: 'POST' })).statusCode).toBe(400);
    await jsonInject(api.app, `/api/incidents/${created.body.id}/resolve`, { method: 'POST' });
    expect((await jsonInject(api.app, `/api/incidents/${created.body.id}/reopen`, { method: 'POST' })).statusCode).toBe(200);
    const reopened = (await jsonInject<Array<{ id: number; status: string }>>(api.app, '/api/incidents')).body.find(item => item.id === created.body.id)!;
    expect(reopened.status).toBe('open');

    expect((await jsonInject(api.app, '/api/incidents/9999', { method: 'PATCH', body: { title: 'x' } })).statusCode).toBe(404);
    expect((await jsonInject(api.app, '/api/incidents/9999/reopen', { method: 'POST' })).statusCode).toBe(404);
  });

  it('runs discovery scans as background jobs with status polling', async () => {
    const api = await startApi();

    expect((await jsonInject(api.app, '/api/discovery/scan', { method: 'POST', body: { cidr: '8.8.8.0/30', ports: [80] } })).statusCode).toBe(400);

    const started = await jsonInject<{ started: boolean }>(api.app, '/api/discovery/scan', { method: 'POST', body: { cidr: '10.255.255.1/32', ports: [9] } });
    expect(started.statusCode).toBe(202);
    expect(started.body.started).toBe(true);

    let status = (await jsonInject<{ running: boolean; found: number | null; error: string | null }>(api.app, '/api/discovery/scan/status')).body;
    const deadline = Date.now() + 10_000;
    while (status.running && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 200));
      status = (await jsonInject<{ running: boolean; found: number | null; error: string | null }>(api.app, '/api/discovery/scan/status')).body;
    }
    expect(status.running).toBe(false);
    expect(status.error).toBeNull();
    expect(status.found).toBe(0);
  });

  it('stores proxmox vmid and backup tier on hosts and exposes /metrics', async () => {
    const api = await startApi();
    const host = await jsonInject<{ id: number; proxmox_vmid: number; backup_tier: string }>(api.app, '/api/hosts', { method: 'POST', body: { name: 'tiered-host', proxmox_vmid: 103, backup_tier: 'tier0' } });
    expect(host.statusCode).toBe(201);
    expect(host.body.proxmox_vmid).toBe(103);
    expect(host.body.backup_tier).toBe('tier0');

    expect((await jsonInject(api.app, '/api/hosts', { method: 'POST', body: { name: 'bad-tier', backup_tier: 'tier9' } })).statusCode).toBe(400);
    expect((await jsonInject(api.app, '/api/hosts', { method: 'POST', body: { name: 'bad-crit', criticality: 'apocalyptic' } })).statusCode).toBe(400);

    const metrics = await api.app.inject({ method: 'GET', url: '/metrics' });
    expect(metrics.statusCode).toBe(200);
    expect(metrics.headers['content-type']).toContain('text/plain');
    expect(metrics.body).toContain('ledger_hosts_total 1');
    expect(metrics.body).toContain('ledger_info{version=');
    expect(metrics.body).toContain('ledger_scheduler_last_success_timestamp_seconds');
  });

  it('records configured notification attempts in the delivery history', async () => {
    process.env.NOTIFICATIONS_ENABLED = 'true';
    process.env.NOTIFICATION_WEBHOOK_URL = 'http://127.0.0.1:9/webhook';
    process.env.NOTIFICATIONS_DRY_RUN = 'true';
    const api = await startApi();

    await jsonInject(api.app, '/api/notifications/test', { method: 'POST' });
    const history = await jsonInject<Array<{ title: string; delivered: number; reason: string; provider: string }>>(api.app, '/api/notifications/history');
    expect(history.statusCode).toBe(200);
    expect(history.body.length).toBeGreaterThanOrEqual(1);
    expect(history.body[0].delivered).toBe(0);
    expect(history.body[0].reason).toContain('dry run');
  });

  it('scopes CORS to localhost plus the explicit allowlist', async () => {
    process.env.CORS_ALLOWED_ORIGINS = 'https://ops.example';
    const api = await startApi();

    const evil = await api.app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://evil.example' } });
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();

    const dev = await api.app.inject({ method: 'GET', url: '/health', headers: { origin: 'http://localhost:5173' } });
    expect(dev.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const allowed = await api.app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://ops.example' } });
    expect(allowed.headers['access-control-allow-origin']).toBe('https://ops.example');
  });

  it('protects heartbeat ping tokens: redacted export, stable updates, explicit rotation', async () => {
    const api = await startApi();
    const host = await jsonInject<{ id: number }>(api.app, '/api/hosts', { method: 'POST', body: { name: 'hb-host' } });
    const service = await jsonInject<{ id: number }>(api.app, '/api/services', { method: 'POST', body: { host_id: host.body.id, name: 'hb-service' } });
    const check = await jsonInject<{ id: number; target: string }>(api.app, '/api/checks', { method: 'POST', body: { service_id: service.body.id, kind: 'heartbeat', interval_seconds: 3600 } });
    expect(check.statusCode).toBe(201);
    const token = check.body.target;
    expect(token.startsWith('hb_')).toBe(true);

    expect((await jsonInject(api.app, `/api/ping/${token}`)).statusCode).toBe(200);

    // Updating without a target must keep the token — cron lines depend on it.
    const updated = await jsonInject<{ target: string }>(api.app, `/api/checks/${check.body.id}`, { method: 'PUT', body: { service_id: service.body.id, kind: 'heartbeat', interval_seconds: 7200 } });
    expect(updated.statusCode).toBe(200);
    expect(updated.body.target).toBe(token);

    const exported = await jsonInject<{ checks: Array<{ kind: string; target: string }> }>(api.app, '/api/export');
    const exportedHeartbeat = exported.body.checks.find(item => item.kind === 'heartbeat');
    expect(exportedHeartbeat?.target).toBe('hb_redacted');

    const rotated = await jsonInject<{ target: string; last_ping_at: string | null }>(api.app, `/api/checks/${check.body.id}/rotate-token`, { method: 'POST' });
    expect(rotated.statusCode).toBe(200);
    expect(rotated.body.target).not.toBe(token);
    expect(rotated.body.last_ping_at).toBeNull();
    expect((await jsonInject(api.app, `/api/ping/${token}`)).statusCode).toBe(404);
    expect((await jsonInject(api.app, `/api/ping/${rotated.body.target}`)).statusCode).toBe(200);

    const plain = await jsonInject<{ id: number }>(api.app, '/api/checks', { method: 'POST', body: { service_id: service.body.id, kind: 'tcp', target: 'host:9' } });
    expect((await jsonInject(api.app, `/api/checks/${plain.body.id}/rotate-token`, { method: 'POST' })).statusCode).toBe(400);
  });

  it('keeps deleted derived checks deleted, prunes on URL change, and closes incidents on service delete', async () => {
    const api = await startApi();
    const host = await jsonInject<{ id: number }>(api.app, '/api/hosts', { method: 'POST', body: { name: 'derive-host', ip_address: '127.0.0.1' } });
    const service = await jsonInject<{ id: number }>(api.app, '/api/services', { method: 'POST', body: { host_id: host.body.id, name: 'derive-service', url: 'http://first.local/' } });

    type CheckRowOut = { id: number; service_id: number; target: string };
    const listChecks = async (serviceId: number) =>
      (await jsonInject<CheckRowOut[]>(api.app, '/api/checks')).body.filter(item => item.service_id === serviceId);

    const created = await listChecks(service.body.id);
    expect(created.map(item => item.target)).toContain('http://first.local/');

    // Deleting the derived check must survive an explicit sync.
    const derived = created.find(item => item.target === 'http://first.local/')!;
    expect((await jsonInject(api.app, `/api/checks/${derived.id}`, { method: 'DELETE' })).statusCode).toBe(200);
    await jsonInject(api.app, '/api/checks/sync', { method: 'POST' });
    expect((await listChecks(service.body.id)).map(item => item.target)).not.toContain('http://first.local/');

    // Changing the URL prunes the old derived check and creates the new one.
    const second = await jsonInject<{ id: number }>(api.app, '/api/services', { method: 'POST', body: { host_id: host.body.id, name: 'prune-service', url: 'http://old.local/' } });
    await jsonInject(api.app, `/api/services/${second.body.id}`, { method: 'PUT', body: { host_id: host.body.id, name: 'prune-service', url: 'http://new.local/' } });
    const pruned = await listChecks(second.body.id);
    expect(pruned.map(item => item.target)).toContain('http://new.local/');
    expect(pruned.map(item => item.target)).not.toContain('http://old.local/');

    // CSV upserts use the same pruning path when removing URL-derived checks.
    const importCsv = (url: string) => `record_type,service_name,service_device_name,service_kind,service_url,service_port,target_host,target_port
service,csv-prune-service,derive-host,app,${url},1234,derive-host,1234
`;
    expect((await jsonInject(api.app, '/api/import/inventory', { method: 'POST', body: { csv: importCsv('http://csv-old.local/') } })).statusCode).toBe(200);
    const csvService = (await jsonInject<Array<{ id: number; name: string }>>(api.app, '/api/services')).body.find(item => item.name === 'csv-prune-service')!;
    expect((await listChecks(csvService.id)).map(item => item.target)).toContain('http://csv-old.local/');

    const tcpOnlyCsv = `record_type,service_name,service_device_name,service_kind,service_url,service_port,target_host,target_port
service,csv-prune-service,derive-host,app,,1234,derive-host,1234
`;
    expect((await jsonInject(api.app, '/api/import/inventory', { method: 'POST', body: { csv: tcpOnlyCsv } })).statusCode).toBe(200);
    const csvPruned = await listChecks(csvService.id);
    expect(csvPruned.map(item => item.target)).not.toContain('http://csv-old.local/');
    expect(csvPruned.map(item => item.target)).toContain('127.0.0.1:1234');

    // Deleting a service resolves its open incidents instead of orphaning them.
    api.db.prepare("INSERT INTO incidents (service_id, title, severity, status, notes) VALUES (?, 'orphan-test', 'warning', 'open', '')").run(second.body.id);
    expect((await jsonInject(api.app, `/api/services/${second.body.id}`, { method: 'DELETE' })).statusCode).toBe(200);
    const orphan = api.db.prepare("SELECT status, notes FROM incidents WHERE title = 'orphan-test'").get() as { status: string; notes: string };
    expect(orphan.status).toBe('resolved');
    expect(orphan.notes).toContain('service was deleted');
  });
});
