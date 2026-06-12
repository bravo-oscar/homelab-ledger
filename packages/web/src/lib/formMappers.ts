import type { Check, Host, Service } from '../types.js';
import type { emptyCheck, emptyHost, emptyService } from '../state/initialForms.js';

type HostForm = typeof emptyHost;
type ServiceForm = typeof emptyService;
type CheckForm = typeof emptyCheck;

export function hostToForm(host: Host): HostForm {
  return {
    name: host.name ?? '',
    hostname: host.hostname ?? '',
    ip_address: host.ip_address ?? '',
    kind: host.kind ?? 'unknown',
    environment: host.environment ?? 'homelab',
    criticality: host.criticality ?? 'normal',
    parent_host_id: host.parent_host_id ? String(host.parent_host_id) : '',
    tags: host.tags ?? '',
    purchase_date: host.purchase_date ?? '',
    warranty_expires_at: host.warranty_expires_at ?? '',
    notes: host.notes ?? ''
  };
}

export function serviceToForm(service: Service): ServiceForm {
  return {
    host_id: service.host_id ? String(service.host_id) : '',
    name: service.name ?? '',
    kind: service.kind ?? 'web',
    url: service.url ?? '',
    port: service.port ? String(service.port) : '',
    criticality: service.criticality ?? 'normal',
    backup_policy: service.backup_policy ?? '',
    backup_method: service.backup_method ?? '',
    snapshot_policy: service.snapshot_policy ?? '',
    rollback_plan: service.rollback_plan ?? '',
    runbook: service.runbook ?? '',
    desired_hostname: service.desired_hostname ?? '',
    exposure: service.exposure ?? 'lan',
    proxy_mode: service.proxy_mode ?? 'caddy',
    tls_mode: service.tls_mode ?? 'caddy_public_cert',
    target_scheme: service.target_scheme ?? '',
    target_host: service.target_host ?? '',
    target_port: service.target_port ? String(service.target_port) : '',
    tags: service.tags ?? '',
    notes: service.notes ?? ''
  };
}

export function checkToForm(check: Check): CheckForm {
  return {
    service_id: String(check.service_id),
    kind: check.kind,
    target: check.target,
    interval_seconds: String(check.interval_seconds),
    enabled: check.enabled === 1
  };
}
