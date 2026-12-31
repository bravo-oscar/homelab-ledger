import type { Host, ProxmoxBackupFreshness, RecoveryPoint, Service } from '../types.js';

export function scanSizeHint(cidr: string, ports: string) {
  const prefix = Number(cidr.split('/')[1]);
  const ipCount = Number.isFinite(prefix) ? Math.max(1, 2 ** (32 - prefix)) : null;
  const portCount = ports.split(',').map(port => port.trim()).filter(Boolean).length;
  if (!ipCount || !portCount) return 'Scanning private LAN range, this can take a minute.';
  return `Scanning up to ${ipCount} IPs across ${portCount} port${portCount === 1 ? '' : 's'}. /24 scans may take a couple minutes.`;
}

export function statusClass(status: string) {
  if (status === 'healthy' || status === 'available') return 'status healthy';
  if (status === 'down' || status === 'failed') return 'status down';
  if (status === 'degraded' || status === 'stale') return 'status degraded';
  return 'status unknown';
}

export function docsBadge(service: Service) {
  const missing = [];
  if (!service.backup_policy?.trim()) missing.push('backup');
  if (!service.runbook?.trim()) missing.push('runbook');
  if (!service.snapshot_policy?.trim()) missing.push('snapshot');
  if (!service.rollback_plan?.trim()) missing.push('rollback');
  if (missing.length === 0) return { className: 'transport https', label: 'Recovery docs present' };
  return { className: missing.length === 2 ? 'transport http' : 'transport tlsWarn', label: `Missing ${missing.join(' + ')}` };
}

export function certExpiryBadge(service: Service) {
  const msg = service.last_check_message ?? '';
  const match = msg.match(/CERT_EXPIRES=([^·]+)/);
  if (!match) return null;
  const expiry = new Date(match[1].trim());
  if (Number.isNaN(expiry.getTime())) return null;
  const days = Math.ceil((expiry.getTime() - Date.now()) / 86_400_000);
  if (days < 0) return { className: 'transport http', label: `Cert expired ${Math.abs(days)}d ago` };
  if (days <= 14) return { className: 'transport http', label: `Cert expires in ${days}d` };
  if (days <= 30) return { className: 'transport tlsWarn', label: `Cert expires in ${days}d` };
  return { className: 'transport https', label: `Cert ${days}d` };
}

export function transportBadge(service: Service) {
  if (!service.url) return null;
  const scheme = service.url.toLowerCase().startsWith('https://') ? 'https' : service.url.toLowerCase().startsWith('http://') ? 'http' : 'other';
  const msg = service.last_check_message ?? '';
  if (scheme === 'http') return { className: 'transport http', label: 'HTTP insecure' };
  if (scheme === 'https' && msg.includes('TLS_VALID')) return { className: 'transport https', label: 'HTTPS valid' };
  if (scheme === 'https' && msg.includes('TLS_INVALID')) return { className: 'transport tlsWarn', label: 'HTTPS cert issue' };
  if (scheme === 'https') return { className: 'transport pending', label: 'HTTPS unchecked' };
  return { className: 'transport pending', label: 'URL unchecked' };
}

export function recoveryStatus(point: RecoveryPoint) {
  return point.freshness_status || point.status;
}

export function formatBytes(value?: number | null) {
  if (!value || value <= 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let current = value;
  let unit = 0;
  while (current >= 1024 && unit < units.length - 1) { current /= 1024; unit += 1; }
  return `${current.toFixed(current >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function formatPercent(value?: number | null) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '-';
  return `${Math.round(value * 100)}%`;
}

export function backupLabel(item?: ProxmoxBackupFreshness) {
  if (!item?.latestSnapshot) return 'No PBS backup seen';
  const age = typeof item.ageDays === 'number' ? `${item.ageDays}d ago` : 'age unknown';
  return `${item.latestSnapshot.backupType ?? 'backup'} ${item.latestSnapshot.backupAt?.slice(0, 10) ?? ''} · ${age}`;
}

export function backupStatusClass(item?: ProxmoxBackupFreshness) {
  if (!item?.latestSnapshot) return statusClass('degraded');
  return statusClass(item.backupStatus === 'stale' ? 'degraded' : 'healthy');
}


export function isRestoreTest(point: RecoveryPoint) {
  const haystack = [point.kind, point.label, point.artifact_ref, point.notes].join(' ').toLowerCase();
  return haystack.includes('restore') || haystack.includes('recovery test') || haystack.includes('recovered');
}

export function latestRestoreTest(recoveryPoints: RecoveryPoint[]) {
  return recoveryPoints
    .filter(isRestoreTest)
    .sort((a, b) => Date.parse(b.verified_at ?? '') - Date.parse(a.verified_at ?? ''))[0] ?? null;
}

export function restoreTestStatus(recoveryPoints: RecoveryPoint[], staleAfterDays = 90) {
  const latest = latestRestoreTest(recoveryPoints);
  if (!latest) return { status: 'degraded' as const, label: 'No restore test recorded', latest: null, ageDays: null, staleAfterDays };
  const ageDays = Math.floor((Date.now() - Date.parse(latest.verified_at ?? '')) / 86_400_000);
  return {
    status: Number.isFinite(ageDays) && ageDays <= staleAfterDays ? 'healthy' as const : 'degraded' as const,
    label: Number.isFinite(ageDays) ? `Latest restore test ${ageDays}d ago` : 'Latest restore test age unknown',
    latest,
    ageDays: Number.isFinite(ageDays) ? ageDays : null,
    staleAfterDays
  };
}

export function hostHealth(host: Host, services: Service[]) {
  const linked = services.filter(service => service.host_id === host.id);
  if (linked.length === 0) return { status: 'unknown', label: 'no services yet' };
  if (linked.some(service => service.status === 'down')) return { status: 'down', label: `${linked.length} service${linked.length === 1 ? '' : 's'}` };
  if (linked.some(service => service.status === 'degraded')) return { status: 'degraded', label: `${linked.length} service${linked.length === 1 ? '' : 's'}` };
  if (linked.every(service => service.status === 'healthy')) return { status: 'healthy', label: `${linked.length} service${linked.length === 1 ? '' : 's'}` };
  return { status: 'unknown', label: `${linked.length} service${linked.length === 1 ? '' : 's'}` };
}

export function slugifyHostname(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'service';
}

export function serviceTarget(service: Service) {
  if (service.target_host?.trim() && service.target_port) {
    const scheme = service.target_scheme?.trim() || (service.target_port === 443 || service.target_port === 8443 || service.target_port === 8006 ? 'https' : 'http');
    return { scheme, host: service.target_host.trim(), port: String(service.target_port), upstream: `${scheme}://${service.target_host.trim()}:${service.target_port}` };
  }
  if (service.url?.trim()) {
    try {
      const url = new URL(service.url);
      const port = url.port || (url.protocol === 'https:' ? '443' : '80');
      return { scheme: url.protocol.replace(':', ''), host: url.hostname, port, upstream: `${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ''}` };
    } catch {
      return null;
    }
  }
  if (!service.host_ip || !service.port) return null;
  const scheme = service.port === 443 || service.port === 8443 || service.port === 8006 ? 'https' : 'http';
  return { scheme, host: service.host_ip, port: String(service.port), upstream: `${scheme}://${service.host_ip}:${service.port}` };
}

export function proxyWarnings(service: Service) {
  const target = serviceTarget(service);
  const warnings = [];
  if (service.proxy_mode === 'none') warnings.push('Proxy disabled by route intent');
  if (!service.desired_hostname?.trim()) warnings.push('No desired hostname set');
  if (service.exposure === 'public') warnings.push('Marked public exposure');
  if (!target) warnings.push('Missing URL or host IP + port');
  if (service.url?.startsWith('http://')) warnings.push('Currently plain HTTP');
  if (target?.scheme === 'https' && service.last_check_message?.includes('TLS_INVALID')) warnings.push('Upstream TLS has a cert issue');
  if (!service.host_ip && !service.url?.trim()) warnings.push('No device IP available');
  return warnings;
}
