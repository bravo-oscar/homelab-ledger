import { readFile } from 'node:fs/promises';
import { db } from './db.js';
import { syncUrlChecks } from './checkRunner.js';

type LabHost = {
  name: string;
  hostname?: string;
  ip_address?: string;
  kind?: string;
  environment?: string;
  criticality?: string;
  parent?: string;
  notes?: string;
};

type LabService = {
  name: string;
  host?: string;
  kind?: string;
  url?: string;
  port?: number;
  criticality?: string;
  status?: string;
  backup_policy?: string;
  backup_method?: string;
  snapshot_policy?: string;
  rollback_plan?: string;
  runbook?: string;
  desired_hostname?: string;
  exposure?: string;
  proxy_mode?: string;
  tls_mode?: string;
  target_scheme?: string;
  target_host?: string;
  target_port?: number;
  notes?: string;
};

type LabCheck = {
  service: string;
  kind?: string;
  target: string;
  interval_seconds?: number;
  enabled?: boolean;
};

type LabDependency = {
  service: string;
  depends_on: string;
  notes?: string;
};

type LabRecoveryPoint = {
  service?: string;
  label: string;
  kind?: string;
  status?: string;
  artifact_ref?: string;
  verified_at?: string;
  review_after_days?: number;
  notes?: string;
};

export type LabProfile = {
  name?: string;
  description?: string;
  hosts?: LabHost[];
  services?: LabService[];
  checks?: LabCheck[];
  dependencies?: LabDependency[];
  recovery_points?: LabRecoveryPoint[];
};

export type LabProfilePreview = {
  name: string;
  hosts: number;
  services: number;
  checks: number;
  dependencies: number;
  recovery_points: number;
  warnings: string[];
};

export type LabProfileApplyResult = LabProfilePreview & {
  applied: true;
  checks_synced: number;
};

function requiredName(value: unknown, field: string) {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`${field} is required`);
  return value.trim();
}

function optionalText(value: unknown, fallback: string | null = '') {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
}

function optionalNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function hostIdByName(name?: string) {
  if (!name) return null;
  const row = db.prepare('SELECT id FROM hosts WHERE name = ?').get(name) as { id: number } | undefined;
  return row?.id ?? null;
}

function serviceIdByName(name?: string) {
  if (!name) return null;
  const row = db.prepare('SELECT id FROM services WHERE name = ?').get(name) as { id: number } | undefined;
  return row?.id ?? null;
}

function profileNames(profile: LabProfile) {
  return {
    hosts: new Set((profile.hosts ?? []).map(host => host.name).filter(Boolean)),
    services: new Set((profile.services ?? []).map(service => service.name).filter(Boolean))
  };
}

export async function readLabProfile(path: string): Promise<LabProfile> {
  const parsed = JSON.parse(await readFile(path, 'utf8')) as LabProfile;
  if (!parsed || typeof parsed !== 'object') throw new Error('Lab profile must be a JSON object');
  return parsed;
}

export function previewLabProfile(profile: LabProfile): LabProfilePreview {
  const names = profileNames(profile);
  const warnings: string[] = [];

  for (const [index, host] of (profile.hosts ?? []).entries()) {
    if (!host.name?.trim()) warnings.push(`hosts[${index}]: name is required`);
    if (host.parent && !hostIdByName(host.parent) && !names.hosts.has(host.parent)) warnings.push(`host ${host.name}: parent not found: ${host.parent}`);
  }

  for (const [index, service] of (profile.services ?? []).entries()) {
    if (!service.name?.trim()) warnings.push(`services[${index}]: name is required`);
    if (service.host && !hostIdByName(service.host) && !names.hosts.has(service.host)) warnings.push(`service ${service.name}: host not found: ${service.host}`);
  }

  for (const [index, check] of (profile.checks ?? []).entries()) {
    if (!check.service?.trim()) warnings.push(`checks[${index}]: service is required`);
    if (!check.target?.trim()) warnings.push(`checks[${index}]: target is required`);
    if (check.service && !serviceIdByName(check.service) && !names.services.has(check.service)) warnings.push(`check ${index + 1}: service not found: ${check.service}`);
  }

  for (const [index, dependency] of (profile.dependencies ?? []).entries()) {
    if (!dependency.service?.trim()) warnings.push(`dependencies[${index}]: service is required`);
    if (!dependency.depends_on?.trim()) warnings.push(`dependencies[${index}]: depends_on is required`);
    if (dependency.service && !serviceIdByName(dependency.service) && !names.services.has(dependency.service)) warnings.push(`dependency ${index + 1}: service not found: ${dependency.service}`);
    if (dependency.depends_on && !serviceIdByName(dependency.depends_on) && !names.services.has(dependency.depends_on)) warnings.push(`dependency ${index + 1}: depends_on not found: ${dependency.depends_on}`);
  }

  for (const [index, point] of (profile.recovery_points ?? []).entries()) {
    if (!point.label?.trim()) warnings.push(`recovery_points[${index}]: label is required`);
    if (point.service && !serviceIdByName(point.service) && !names.services.has(point.service)) warnings.push(`recovery point ${point.label}: service not found: ${point.service}`);
  }

  return {
    name: profile.name ?? 'unnamed lab profile',
    hosts: profile.hosts?.length ?? 0,
    services: profile.services?.length ?? 0,
    checks: profile.checks?.length ?? 0,
    dependencies: profile.dependencies?.length ?? 0,
    recovery_points: profile.recovery_points?.length ?? 0,
    warnings
  };
}

export function applyLabProfile(profile: LabProfile): LabProfileApplyResult {
  const preview = previewLabProfile(profile);
  if (preview.warnings.some(warning => warning.includes('required') || warning.includes('not found'))) {
    throw new Error(`Lab profile has validation warnings:\n${preview.warnings.join('\n')}`);
  }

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
    INSERT INTO services (host_id, name, kind, url, port, criticality, status, backup_policy, backup_method, snapshot_policy, rollback_plan, runbook, desired_hostname, exposure, proxy_mode, tls_mode, target_scheme, target_host, target_port, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      host_id = excluded.host_id,
      kind = excluded.kind,
      url = excluded.url,
      port = excluded.port,
      criticality = excluded.criticality,
      status = excluded.status,
      backup_policy = excluded.backup_policy,
      backup_method = excluded.backup_method,
      snapshot_policy = excluded.snapshot_policy,
      rollback_plan = excluded.rollback_plan,
      runbook = excluded.runbook,
      desired_hostname = excluded.desired_hostname,
      exposure = excluded.exposure,
      proxy_mode = excluded.proxy_mode,
      tls_mode = excluded.tls_mode,
      target_scheme = excluded.target_scheme,
      target_host = excluded.target_host,
      target_port = excluded.target_port,
      notes = excluded.notes,
      updated_at = CURRENT_TIMESTAMP
  `);
  const findCheck = db.prepare('SELECT id FROM checks WHERE service_id = ? AND kind = ? AND target = ?');
  const insertCheck = db.prepare('INSERT INTO checks (service_id, kind, target, interval_seconds, enabled) VALUES (?, ?, ?, ?, ?)');
  const updateCheck = db.prepare('UPDATE checks SET interval_seconds = ?, enabled = ? WHERE id = ?');
  const upsertDependency = db.prepare(`
    INSERT INTO dependencies (service_id, depends_on_service_id, notes)
    VALUES (?, ?, ?)
    ON CONFLICT(service_id, depends_on_service_id) DO UPDATE SET notes = excluded.notes
  `);
  const findRecoveryPoint = db.prepare('SELECT id FROM recovery_points WHERE COALESCE(service_id, 0) = COALESCE(?, 0) AND label = ?');
  const insertRecoveryPoint = db.prepare('INSERT INTO recovery_points (service_id, label, kind, status, artifact_ref, notes, verified_at, review_after_days) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const updateRecoveryPoint = db.prepare('UPDATE recovery_points SET kind = ?, status = ?, artifact_ref = ?, notes = ?, verified_at = ?, review_after_days = ? WHERE id = ?');

  db.exec('BEGIN');
  try {
    for (const host of profile.hosts ?? []) {
      const name = requiredName(host.name, 'host.name');
      upsertHost.run(
        name,
        optionalText(host.hostname, null),
        optionalText(host.ip_address, null),
        optionalText(host.kind, 'unknown'),
        optionalText(host.environment, 'homelab'),
        optionalText(host.criticality, 'normal'),
        hostIdByName(host.parent),
        optionalText(host.notes)
      );
    }

    for (const service of profile.services ?? []) {
      const name = requiredName(service.name, 'service.name');
      upsertService.run(
        hostIdByName(service.host),
        name,
        optionalText(service.kind, 'app'),
        optionalText(service.url, null),
        optionalNumber(service.port),
        optionalText(service.criticality, 'normal'),
        optionalText(service.status, 'unknown'),
        optionalText(service.backup_policy),
        optionalText(service.backup_method),
        optionalText(service.snapshot_policy),
        optionalText(service.rollback_plan),
        optionalText(service.runbook),
        optionalText(service.desired_hostname),
        optionalText(service.exposure, 'lan'),
        optionalText(service.proxy_mode, 'caddy'),
        optionalText(service.tls_mode, 'caddy_public_cert'),
        optionalText(service.target_scheme),
        optionalText(service.target_host),
        optionalNumber(service.target_port),
        optionalText(service.notes)
      );
    }

    for (const check of profile.checks ?? []) {
      const serviceId = serviceIdByName(requiredName(check.service, 'check.service'));
      const kind = optionalText(check.kind, 'http');
      const target = requiredName(check.target, 'check.target');
      const intervalSeconds = check.interval_seconds ?? 300;
      const enabled = check.enabled === false ? 0 : 1;
      const existing = findCheck.get(serviceId, kind, target) as { id: number } | undefined;
      if (existing) updateCheck.run(intervalSeconds, enabled, existing.id);
      else insertCheck.run(serviceId, kind, target, intervalSeconds, enabled);
    }

    for (const dependency of profile.dependencies ?? []) {
      upsertDependency.run(
        serviceIdByName(requiredName(dependency.service, 'dependency.service')),
        serviceIdByName(requiredName(dependency.depends_on, 'dependency.depends_on')),
        optionalText(dependency.notes)
      );
    }

    for (const point of profile.recovery_points ?? []) {
      const serviceId = serviceIdByName(point.service);
      const label = requiredName(point.label, 'recovery_point.label');
      const kind = optionalText(point.kind, 'manual');
      const status = optionalText(point.status, 'available');
      const artifactRef = optionalText(point.artifact_ref);
      const notes = optionalText(point.notes);
      const verifiedAt = optionalText(point.verified_at, new Date().toISOString());
      const reviewAfterDays = point.review_after_days ?? 30;
      const existing = findRecoveryPoint.get(serviceId, label) as { id: number } | undefined;
      if (existing) updateRecoveryPoint.run(kind, status, artifactRef, notes, verifiedAt, reviewAfterDays, existing.id);
      else insertRecoveryPoint.run(serviceId, label, kind, status, artifactRef, notes, verifiedAt, reviewAfterDays);
    }

    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  const checks = syncUrlChecks();
  return { ...preview, applied: true, checks_synced: checks.created };
}
