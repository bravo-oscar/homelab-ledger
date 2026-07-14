import { DEFAULT_DISCOVERY_PORTS_TEXT } from '@homelab-ledger/shared';

export const emptyHost = { name: '', hostname: '', ip_address: '', kind: 'lxc', environment: 'homelab', criticality: 'normal', parent_host_id: '', tags: '', purchase_date: '', warranty_expires_at: '', proxmox_vmid: '', backup_tier: '', notes: '' };
export const emptyService = { host_id: '', name: '', kind: 'web', url: '', port: '', criticality: 'normal', backup_policy: '', backup_method: '', snapshot_policy: '', rollback_plan: '', runbook: '', desired_hostname: '', exposure: 'lan', proxy_mode: 'caddy', tls_mode: 'caddy_public_cert', target_scheme: '', target_host: '', target_port: '', tags: '', notes: '' };
export const emptyCheck = { service_id: '', kind: 'http', target: '', interval_seconds: '300', enabled: true };
export const emptyCandidate = { ip_address: '', hostname: '', open_ports: '[]', guessed_kind: 'unknown', notes: '' };
export const emptyScan = { cidr: '192.168.1.0/24', ports: DEFAULT_DISCOVERY_PORTS_TEXT };
export const emptyDependency = { service_id: '', depends_on_service_id: '', notes: '' };
export const emptyRecoveryPoint = { service_id: '', label: '', kind: 'snapshot', status: 'available', artifact_ref: '', verified_at: new Date().toISOString().slice(0, 10), review_after_days: '30', notes: '' };
export const importHint = 'Download the template, fill rows, upload the finished CSV, preview changes, then import. Paste is still available as a fallback. Devices are upserted by device_name. Services are upserted by service_name and link via service_device_name.';
