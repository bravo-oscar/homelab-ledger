import { DEFAULT_PROXY_BASE_DOMAIN } from '@homelab-ledger/shared';
import { db } from './db.js';
import { derivedChecksForService, syncUrlChecks, type DerivableService } from './checkRunner.js';

const proxyBaseDomain = process.env.PROXY_BASE_DOMAIN ?? DEFAULT_PROXY_BASE_DOMAIN;

export const importTemplate = `record_type,device_name,device_hostname,device_ip_address,device_kind,device_environment,device_criticality,parent_device_name,device_notes,service_name,service_device_name,service_kind,service_url,service_port,service_criticality,desired_hostname,exposure,proxy_mode,tls_mode,target_scheme,target_host,target_port,backup_policy,backup_method,snapshot_policy,rollback_plan,runbook,service_notes
device,pve1,pve1.${proxyBaseDomain},192.0.2.10,proxmox,homelab,critical,,Main Proxmox node,,,,,,,,,,,,
device,core-switch,,192.0.2.20,switch,homelab,critical,,Core L3 switch,,,,,,,,,,,,
service,,,,,,,,,Proxmox Web UI,pve1,web,https://192.0.2.10:8006,8006,critical,proxmox-web-ui.${proxyBaseDomain},lan,caddy,upstream_self_signed,https,192.0.2.10,8006,Proxmox backups configured,Proxmox snapshot,Snapshot before updates,Rollback using latest known-good snapshot,Check pveproxy and cluster status,Management UI
`;

type Row = Record<string, string>;
type ParsedRow = { rowNumber: number; row: Row };
type ImportAction = 'create' | 'update' | 'skip';
type PreviewItem = { rowNumber: number; type: 'device' | 'service'; name: string; action: ImportAction; warnings: string[] };

export function parseCsvLine(line: string) {
  const values: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      values.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current.trim());
  return values;
}

function parseCsv(csv: string): ParsedRow[] {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).map((line, index) => ({ line, rowNumber: index + 1 })).filter(item => item.line.trim().length > 0 && !item.line.trim().startsWith('#'));
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0].line).map(header => header.trim());
  return lines.slice(1).map(item => {
    const values = parseCsvLine(item.line);
    return { rowNumber: item.rowNumber, row: Object.fromEntries(headers.map((header, index) => [header, values[index]?.trim() ?? ''])) as Row };
  });
}

export function rowKind(row: Row): 'device' | 'service' | null {
  const recordType = (row.record_type || '').toLowerCase();
  if (recordType === 'device') return 'device';
  if (recordType === 'service') return 'service';
  if (row.service_name?.trim()) return 'service';
  if (row.device_name?.trim()) return 'device';
  return null;
}

function splitRows(rows: ParsedRow[]) {
  return {
    deviceRows: rows.filter(item => rowKind(item.row) === 'device'),
    serviceRows: rows.filter(item => rowKind(item.row) === 'service'),
    skippedRows: rows.filter(item => rowKind(item.row) === null)
  };
}

function hostIdByName(name: string) {
  if (!name) return null;
  const row = db.prepare('SELECT id FROM hosts WHERE name = ?').get(name) as { id: number } | undefined;
  return row?.id ?? null;
}

function serviceIdByName(name: string) {
  if (!name) return null;
  const row = db.prepare('SELECT id FROM services WHERE name = ?').get(name) as { id: number } | undefined;
  return row?.id ?? null;
}

function derivableServiceByName(name: string): DerivableService | undefined {
  return db.prepare(`
    SELECT services.id, services.kind, services.url, services.port, services.desired_hostname, services.proxy_mode,
      hosts.ip_address AS host_ip, hosts.hostname
    FROM services
    LEFT JOIN hosts ON hosts.id = services.host_id
    WHERE services.name = ?
  `).get(name) as DerivableService | undefined;
}

function pruneStaleDerivedChecks(before: DerivableService | undefined, after: DerivableService | undefined) {
  if (!before || !after) return;
  const afterKeys = new Set(derivedChecksForService(after).map(check => `${check.kind}:${check.target}`));
  for (const stale of derivedChecksForService(before)) {
    if (!afterKeys.has(`${stale.kind}:${stale.target}`)) {
      db.prepare('DELETE FROM checks WHERE service_id = ? AND kind = ? AND target = ?').run(after.id, stale.kind, stale.target);
    }
  }
}

function nullable(value: string) {
  return value.trim() || null;
}

function numberOrNull(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : null;
}

export function previewInventoryCsv(csv: string) {
  const rows = parseCsv(csv);
  const { deviceRows, serviceRows, skippedRows } = splitRows(rows);
  const incomingDevices = new Set(deviceRows.map(item => item.row.device_name?.trim()).filter(Boolean));
  const warnings: string[] = [];
  const items: PreviewItem[] = [];
  let creates = 0;
  let updates = 0;
  let skips = 0;

  for (const item of skippedRows) {
    skips += 1;
    warnings.push(`Row ${item.rowNumber}: skipped because record_type/name is missing`);
  }

  for (const item of deviceRows) {
    const name = item.row.device_name?.trim() ?? '';
    const itemWarnings: string[] = [];
    if (!name) itemWarnings.push('device_name is required');
    const parentName = item.row.parent_device_name?.trim() ?? '';
    if (parentName && !hostIdByName(parentName) && !incomingDevices.has(parentName)) itemWarnings.push(`parent device not found: ${parentName}`);
    const action: ImportAction = name ? (hostIdByName(name) ? 'update' : 'create') : 'skip';
    if (action === 'create') creates += 1;
    if (action === 'update') updates += 1;
    if (action === 'skip') skips += 1;
    warnings.push(...itemWarnings.map(warning => `Row ${item.rowNumber}: ${warning}`));
    items.push({ rowNumber: item.rowNumber, type: 'device', name: name || '(missing device_name)', action, warnings: itemWarnings });
  }

  for (const item of serviceRows) {
    const name = item.row.service_name?.trim() ?? '';
    const deviceName = item.row.service_device_name?.trim() || item.row.device_name?.trim() || '';
    const itemWarnings: string[] = [];
    if (!name) itemWarnings.push('service_name is required');
    if (deviceName && !hostIdByName(deviceName) && !incomingDevices.has(deviceName)) itemWarnings.push(`device not found: ${deviceName}`);
    if (item.row.service_port?.trim() && numberOrNull(item.row.service_port) === null) itemWarnings.push(`invalid service_port: ${item.row.service_port}`);
    const action: ImportAction = name ? (serviceIdByName(name) ? 'update' : 'create') : 'skip';
    if (action === 'create') creates += 1;
    if (action === 'update') updates += 1;
    if (action === 'skip') skips += 1;
    warnings.push(...itemWarnings.map(warning => `Row ${item.rowNumber}: ${warning}`));
    items.push({ rowNumber: item.rowNumber, type: 'service', name: name || '(missing service_name)', action, warnings: itemWarnings });
  }

  return { rows: rows.length, devices: deviceRows.length, services: serviceRows.length, creates, updates, skips, warnings, items };
}

export function importInventoryCsv(csv: string) {
  const rows = parseCsv(csv);
  const { deviceRows, serviceRows } = splitRows(rows);

  const upsertHost = db.prepare(`
    INSERT INTO hosts (name, hostname, ip_address, kind, environment, criticality, parent_host_id, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      hostname = excluded.hostname,
      ip_address = excluded.ip_address,
      kind = excluded.kind,
      environment = excluded.environment,
      criticality = excluded.criticality,
      parent_host_id = excluded.parent_host_id,
      notes = excluded.notes,
      updated_at = CURRENT_TIMESTAMP
  `);
  const upsertService = db.prepare(`
    INSERT INTO services (host_id, name, kind, url, port, criticality, desired_hostname, exposure, proxy_mode, tls_mode, target_scheme, target_host, target_port, backup_policy, backup_method, snapshot_policy, rollback_plan, runbook, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      host_id = excluded.host_id,
      kind = excluded.kind,
      url = excluded.url,
      port = excluded.port,
      criticality = excluded.criticality,
      desired_hostname = excluded.desired_hostname,
      exposure = excluded.exposure,
      proxy_mode = excluded.proxy_mode,
      tls_mode = excluded.tls_mode,
      target_scheme = excluded.target_scheme,
      target_host = excluded.target_host,
      target_port = excluded.target_port,
      backup_policy = excluded.backup_policy,
      backup_method = excluded.backup_method,
      snapshot_policy = excluded.snapshot_policy,
      rollback_plan = excluded.rollback_plan,
      runbook = excluded.runbook,
      notes = excluded.notes,
      updated_at = CURRENT_TIMESTAMP
  `);

  let devices = 0;
  let services = 0;
  const errors: string[] = [];

  db.exec('BEGIN');
  try {
    for (const item of deviceRows) {
      const row = item.row;
      const name = row.device_name?.trim();
      if (!name) continue;
      upsertHost.run(
        name,
        nullable(row.device_hostname || ''),
        nullable(row.device_ip_address || ''),
        row.device_kind?.trim() || 'unknown',
        row.device_environment?.trim() || 'homelab',
        row.device_criticality?.trim() || 'normal',
        hostIdByName(row.parent_device_name || ''),
        row.device_notes?.trim() || ''
      );
      devices += 1;
    }

    for (const item of serviceRows) {
      const row = item.row;
      const name = row.service_name?.trim();
      if (!name) continue;
      const deviceName = row.service_device_name?.trim() || row.device_name?.trim() || '';
      const hostId = hostIdByName(deviceName);
      if (deviceName && !hostId) errors.push(`Service ${name}: device not found: ${deviceName}`);
      const before = derivableServiceByName(name);
      upsertService.run(
        hostId,
        name,
        row.service_kind?.trim() || 'app',
        nullable(row.service_url || ''),
        numberOrNull(row.service_port || ''),
        row.service_criticality?.trim() || 'normal',
        row.desired_hostname?.trim() || '',
        row.exposure?.trim() || 'lan',
        row.proxy_mode?.trim() || 'caddy',
        row.tls_mode?.trim() || 'caddy_public_cert',
        row.target_scheme?.trim() || '',
        row.target_host?.trim() || '',
        numberOrNull(row.target_port || ''),
        row.backup_policy?.trim() || '',
        row.backup_method?.trim() || '',
        row.snapshot_policy?.trim() || '',
        row.rollback_plan?.trim() || '',
        row.runbook?.trim() || '',
        row.service_notes?.trim() || ''
      );
      pruneStaleDerivedChecks(before, derivableServiceByName(name));
      services += 1;
    }

    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  const checks = syncUrlChecks();
  return { devices, services, checksCreated: checks.created, warnings: errors };
}
