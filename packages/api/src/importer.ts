import { db } from './db.js';
import { syncUrlChecks } from './checkRunner.js';

export const importTemplate = `record_type,device_name,device_hostname,device_ip_address,device_kind,device_environment,device_criticality,parent_device_name,device_notes,service_name,service_device_name,service_kind,service_url,service_port,service_criticality,backup_policy,backup_method,snapshot_policy,rollback_plan,runbook,service_notes
device,pve1,pve1.sambo.pw,10.2.3.5,proxmox,homelab,critical,,Main Proxmox node,,,,,,,,,,,,
device,core-switch,,10.2.3.202,switch,homelab,critical,,Core L3 switch,,,,,,,,,,,,
service,,,,,,,,,Proxmox Web UI,pve1,web,https://10.2.3.5:8006,8006,critical,Proxmox backups configured,Proxmox snapshot,Snapshot before updates,Rollback using latest known-good snapshot,Check pveproxy and cluster status,Management UI
`;

type Row = Record<string, string>;

function parseCsvLine(line: string) {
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

function parseCsv(csv: string) {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim().length > 0 && !line.trim().startsWith('#'));
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]).map(header => header.trim());
  return lines.slice(1).map(line => {
    const values = parseCsvLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, values[index]?.trim() ?? ''])) as Row;
  });
}

function hostIdByName(name: string) {
  if (!name) return null;
  const row = db.prepare('SELECT id FROM hosts WHERE name = ?').get(name) as { id: number } | undefined;
  return row?.id ?? null;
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

export function importInventoryCsv(csv: string) {
  const rows = parseCsv(csv);
  const deviceRows = rows.filter(row => (row.record_type || '').toLowerCase() === 'device' || row.device_name);
  const serviceRows = rows.filter(row => (row.record_type || '').toLowerCase() === 'service' || row.service_name);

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
    INSERT INTO services (host_id, name, kind, url, port, criticality, backup_policy, backup_method, snapshot_policy, rollback_plan, runbook, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      host_id = excluded.host_id,
      kind = excluded.kind,
      url = excluded.url,
      port = excluded.port,
      criticality = excluded.criticality,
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
    for (const row of deviceRows) {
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

    for (const row of serviceRows) {
      const name = row.service_name?.trim();
      if (!name) continue;
      const deviceName = row.service_device_name?.trim() || row.device_name?.trim() || '';
      const hostId = hostIdByName(deviceName);
      if (deviceName && !hostId) errors.push(`Service ${name}: device not found: ${deviceName}`);
      upsertService.run(
        hostId,
        name,
        row.service_kind?.trim() || 'app',
        nullable(row.service_url || ''),
        numberOrNull(row.service_port || ''),
        row.service_criticality?.trim() || 'normal',
        row.backup_policy?.trim() || '',
        row.backup_method?.trim() || '',
        row.snapshot_policy?.trim() || '',
        row.rollback_plan?.trim() || '',
        row.runbook?.trim() || '',
        row.service_notes?.trim() || ''
      );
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
