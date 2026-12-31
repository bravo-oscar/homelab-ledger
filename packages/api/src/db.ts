import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_PROXY_BASE_DOMAIN } from '@homelab-ledger/shared';
import { type Migration, runMigrations } from './db/migrate.js';

export const dbPath = resolve(process.env.HOMELAB_LEDGER_DB ?? 'data/homelab-ledger.sqlite');
mkdirSync(dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);
// busy_timeout: a concurrent reader (backup-db.sh, sqlite3 shell) would
// otherwise surface as an instant SQLITE_BUSY error instead of a short wait.
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

const migrations: Migration[] = [
  {
    version: 1,
    name: 'baseline_inventory_monitoring_recovery',
    sql: `
      CREATE TABLE IF NOT EXISTS hosts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        hostname TEXT,
        ip_address TEXT,
        kind TEXT NOT NULL DEFAULT 'unknown',
        environment TEXT NOT NULL DEFAULT 'homelab',
        criticality TEXT NOT NULL DEFAULT 'normal',
        parent_host_id INTEGER REFERENCES hosts(id) ON DELETE SET NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS services (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        host_id INTEGER REFERENCES hosts(id) ON DELETE SET NULL,
        name TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL DEFAULT 'app',
        url TEXT,
        port INTEGER,
        criticality TEXT NOT NULL DEFAULT 'normal',
        status TEXT NOT NULL DEFAULT 'unknown',
        backup_policy TEXT NOT NULL DEFAULT '',
        backup_method TEXT NOT NULL DEFAULT '',
        snapshot_policy TEXT NOT NULL DEFAULT '',
        rollback_plan TEXT NOT NULL DEFAULT '',
        runbook TEXT NOT NULL DEFAULT '',
        desired_hostname TEXT NOT NULL DEFAULT '',
        exposure TEXT NOT NULL DEFAULT 'lan',
        proxy_mode TEXT NOT NULL DEFAULT 'caddy',
        tls_mode TEXT NOT NULL DEFAULT 'caddy_public_cert',
        target_scheme TEXT NOT NULL DEFAULT '',
        target_host TEXT NOT NULL DEFAULT '',
        target_port INTEGER,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS checks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        interval_seconds INTEGER NOT NULL DEFAULT 300,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS check_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        check_id INTEGER NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        message TEXT NOT NULL DEFAULT '',
        latency_ms INTEGER,
        checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS incidents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'warning',
        status TEXT NOT NULL DEFAULT 'open',
        opened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        resolved_at TEXT,
        notes TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS dependencies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
        depends_on_service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
        notes TEXT NOT NULL DEFAULT '',
        UNIQUE(service_id, depends_on_service_id)
      );

      CREATE TABLE IF NOT EXISTS discovery_candidates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ip_address TEXT NOT NULL,
        hostname TEXT,
        open_ports TEXT NOT NULL DEFAULT '[]',
        guessed_kind TEXT NOT NULL DEFAULT 'unknown',
        status TEXT NOT NULL DEFAULT 'new',
        notes TEXT NOT NULL DEFAULT '',
        first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(ip_address)
      );

      CREATE TABLE IF NOT EXISTS recovery_points (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
        label TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'manual',
        status TEXT NOT NULL DEFAULT 'available',
        artifact_ref TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        review_after_days INTEGER NOT NULL DEFAULT 30,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS backup_sources (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL DEFAULT 'unknown',
        endpoint TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'unknown',
        last_synced_at TEXT,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS backup_artifacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source_id INTEGER NOT NULL REFERENCES backup_sources(id) ON DELETE CASCADE,
        service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
        external_id TEXT NOT NULL,
        workload_ref TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'backup',
        status TEXT NOT NULL DEFAULT 'available',
        backup_started_at TEXT,
        backup_finished_at TEXT,
        size_bytes INTEGER,
        verified_at TEXT,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(source_id, external_id)
      );
    `
  },
  {
    version: 2,
    name: 'add_audit_log',
    sql: `
      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        actor TEXT NOT NULL DEFAULT 'system',
        source TEXT NOT NULL DEFAULT 'api',
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        before_json TEXT,
        after_json TEXT,
        request_id TEXT,
        notes TEXT
      );

      CREATE INDEX IF NOT EXISTS audit_log_occurred_at ON audit_log(occurred_at);
      CREATE INDEX IF NOT EXISTS audit_log_entity ON audit_log(entity_type, entity_id);
      CREATE INDEX IF NOT EXISTS audit_log_actor ON audit_log(actor, occurred_at);
    `
  },
  {
    version: 3,
    name: 'add_pfsense_interface_samples',
    sql: `
      CREATE TABLE IF NOT EXISTS pfsense_interface_samples (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'unknown',
        in_bytes INTEGER,
        out_bytes INTEGER,
        in_packets INTEGER,
        out_packets INTEGER,
        in_errors INTEGER,
        out_errors INTEGER,
        collisions INTEGER,
        total_errors INTEGER NOT NULL DEFAULT 0,
        captured_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS pfsense_interface_samples_name_time ON pfsense_interface_samples(name, captured_at);
    `
  },
  {
    version: 4,
    name: 'add_incident_root_cause',
    sql: `
      ALTER TABLE incidents ADD COLUMN root_incident_id INTEGER REFERENCES incidents(id) ON DELETE SET NULL;

      CREATE INDEX IF NOT EXISTS incidents_root ON incidents(root_incident_id);
    `
  },
  {
    version: 5,
    name: 'heartbeats_docker_maintenance_qol',
    sql: `
      ALTER TABLE checks ADD COLUMN last_ping_at TEXT;
      ALTER TABLE incidents ADD COLUMN acknowledged_at TEXT;
      ALTER TABLE services ADD COLUMN tags TEXT NOT NULL DEFAULT '';
      ALTER TABLE hosts ADD COLUMN tags TEXT NOT NULL DEFAULT '';
      ALTER TABLE hosts ADD COLUMN purchase_date TEXT;
      ALTER TABLE hosts ADD COLUMN warranty_expires_at TEXT;

      CREATE TABLE IF NOT EXISTS maintenance_windows (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        service_id INTEGER REFERENCES services(id) ON DELETE CASCADE,
        label TEXT NOT NULL DEFAULT '',
        starts_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        ends_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS maintenance_windows_active ON maintenance_windows(ends_at);

      CREATE TABLE IF NOT EXISTS docker_containers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        host_label TEXT NOT NULL,
        container_id TEXT NOT NULL,
        name TEXT NOT NULL,
        image TEXT NOT NULL DEFAULT '',
        image_digest TEXT,
        state TEXT NOT NULL DEFAULT 'unknown',
        status TEXT NOT NULL DEFAULT '',
        restart_count INTEGER NOT NULL DEFAULT 0,
        update_available INTEGER NOT NULL DEFAULT 0,
        remote_digest TEXT,
        update_checked_at TEXT,
        first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(host_label, container_id)
      );

      CREATE INDEX IF NOT EXISTS docker_containers_host ON docker_containers(host_label, name);
    `
  },
  {
    version: 6,
    name: 'check_tombstones_and_result_index',
    sql: `
      CREATE TABLE IF NOT EXISTS check_tombstones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        target TEXT NOT NULL,
        deleted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(service_id, kind, target)
      );

      CREATE INDEX IF NOT EXISTS check_results_check_time ON check_results(check_id, checked_at);
    `
  },
  {
    version: 7,
    name: 'notification_log',
    sql: `
      CREATE TABLE IF NOT EXISTS notification_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        severity TEXT NOT NULL DEFAULT 'info',
        title TEXT NOT NULL,
        detail TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT '',
        provider TEXT NOT NULL DEFAULT '',
        delivered INTEGER NOT NULL DEFAULT 0,
        reason TEXT NOT NULL DEFAULT ''
      );

      CREATE INDEX IF NOT EXISTS notification_log_time ON notification_log(created_at);
    `
  },
  {
    version: 8,
    name: 'docker_host_link_and_backup_tiers',
    sql: `
      ALTER TABLE docker_containers ADD COLUMN host_id INTEGER REFERENCES hosts(id) ON DELETE SET NULL;
      ALTER TABLE hosts ADD COLUMN proxmox_vmid INTEGER;
      ALTER TABLE hosts ADD COLUMN backup_tier TEXT NOT NULL DEFAULT '';
    `
  },
  {
    version: 9,
    name: 'add_host_interfaces',
    sql: `
      CREATE TABLE IF NOT EXISTS host_interfaces (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        host_id INTEGER NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
        ip_address TEXT NOT NULL,
        hostname TEXT,
        mac_address TEXT,
        vlan TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(host_id, ip_address)
      );

      CREATE INDEX IF NOT EXISTS host_interfaces_ip_address ON host_interfaces(ip_address);
      CREATE INDEX IF NOT EXISTS host_interfaces_host_id ON host_interfaces(host_id);
    `
  }
];

export function migrate() {
  runMigrations(db, migrations);
  applyLegacyAdditiveColumns();
}

function applyLegacyAdditiveColumns() {
  const hostColumns = db.prepare('PRAGMA table_info(hosts)').all() as Array<{ name: string }>;
  const existingHostColumns = new Set(hostColumns.map(column => column.name));
  if (!existingHostColumns.has('parent_host_id')) db.exec('ALTER TABLE hosts ADD COLUMN parent_host_id INTEGER REFERENCES hosts(id) ON DELETE SET NULL');

  const columns = db.prepare('PRAGMA table_info(services)').all() as Array<{ name: string }>;
  const existing = new Set(columns.map(column => column.name));
  const addColumn = (name: string, definition: string) => { if (!existing.has(name)) db.exec(`ALTER TABLE services ADD COLUMN ${name} ${definition}`); };
  addColumn('backup_method', "TEXT NOT NULL DEFAULT ''");
  addColumn('snapshot_policy', "TEXT NOT NULL DEFAULT ''");
  addColumn('rollback_plan', "TEXT NOT NULL DEFAULT ''");
  addColumn('desired_hostname', "TEXT NOT NULL DEFAULT ''");
  addColumn('exposure', "TEXT NOT NULL DEFAULT 'lan'");
  addColumn('proxy_mode', "TEXT NOT NULL DEFAULT 'caddy'");
  addColumn('tls_mode', "TEXT NOT NULL DEFAULT 'caddy_public_cert'");
  addColumn('target_scheme', "TEXT NOT NULL DEFAULT ''");
  addColumn('target_host', "TEXT NOT NULL DEFAULT ''");
  addColumn('target_port', 'INTEGER');

  const recoveryColumns = db.prepare('PRAGMA table_info(recovery_points)').all() as Array<{ name: string }>;
  const existingRecovery = new Set(recoveryColumns.map(column => column.name));
  if (!existingRecovery.has('verified_at')) db.exec('ALTER TABLE recovery_points ADD COLUMN verified_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP');
  if (!existingRecovery.has('review_after_days')) db.exec('ALTER TABLE recovery_points ADD COLUMN review_after_days INTEGER NOT NULL DEFAULT 30');
}

export function seed() {
  if (process.env.SEED_DEMO_DATA === 'false') return;

  const count = db.prepare('SELECT COUNT(*) as count FROM hosts').get() as { count: number };
  if (count.count > 0) return;

  const insertHost = db.prepare(`
    INSERT INTO hosts (name, hostname, ip_address, kind, environment, criticality, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertService = db.prepare(`
    INSERT INTO services (host_id, name, kind, url, port, criticality, status, backup_policy, backup_method, snapshot_policy, rollback_plan, runbook, desired_hostname, exposure, proxy_mode, tls_mode, target_scheme, target_host, target_port, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertCheck = db.prepare(`
    INSERT INTO checks (service_id, kind, target, interval_seconds)
    VALUES (?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    insertHost.run('Example App Server', 'app01.local', '192.168.1.20', 'lxc', 'homelab', 'high', 'Demo application host. Replace this with your own inventory.');
    insertHost.run('Example NAS', 'nas.local', '192.168.1.30', 'nas', 'homelab', 'high', 'Demo storage host.');
    insertHost.run('Example VPS', 'example-vps', null, 'vps', 'production', 'normal', 'Demo public host.');

    const demoPort = Number(process.env.PORT ?? 4010);
    const proxyBaseDomain = process.env.PROXY_BASE_DOMAIN ?? DEFAULT_PROXY_BASE_DOMAIN;
    insertService.run(1, 'Homelab Ledger', 'web', `http://localhost:${demoPort}/health`, demoPort, 'normal', 'unknown', 'SQLite file under data/.', 'sqlite backup script', 'Backup before deploys.', 'Restore DB backup, git checkout known-good commit, restart service.', 'Restart the API service and inspect logs.', `homelab-ledger.${proxyBaseDomain}`, 'lan', 'caddy', 'caddy_public_cert', 'http', 'localhost', demoPort, 'This app.');
    insertService.run(3, 'Example Public Site', 'web', 'https://example.com/', 443, 'normal', 'unknown', 'Document production backup policy here.', 'provider snapshot/manual export', 'Snapshot before major updates.', 'Restore provider snapshot or redeploy last known-good build.', 'Check web server, app process, and DNS.', `example.${proxyBaseDomain}`, 'lan', 'caddy', 'caddy_public_cert', 'https', 'example.com', 443, 'Safe demo URL.');

    insertCheck.run(1, 'http', `http://localhost:${demoPort}/health`, 300);
    insertCheck.run(2, 'http', 'https://example.com/', 300);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export type Row = Record<string, unknown>;
