import type { BlastRadius, Check, Host, Incident, ProxmoxDashboard, RecoveryPoint, Service } from '../types.js';
import { recoveryStatus, restoreTestStatus } from './ledgerUi.js';

export type OpsTile = {
  label: string;
  value: string;
  status: 'healthy' | 'degraded' | 'down' | 'unknown';
  detail: string;
};

export type OpsSection = {
  title: string;
  subtitle: string;
  tiles: OpsTile[];
};

export type OpsOverview = {
  posture: 'healthy' | 'degraded' | 'down' | 'unknown';
  headline: string;
  summary: string;
  sections: OpsSection[];
  urgent: string[];
};

function statusFromCounts(down: number, degraded: number, unknown = 0): OpsTile['status'] {
  if (down > 0) return 'down';
  if (degraded > 0) return 'degraded';
  if (unknown > 0) return 'unknown';
  return 'healthy';
}

function plural(count: number, singular: string, pluralText = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralText}`;
}

function serviceMatches(service: Service, terms: string[]) {
  const haystack = [service.name, service.kind, service.host_name, service.url, service.desired_hostname, service.notes].join(' ').toLowerCase();
  return terms.some(term => haystack.includes(term));
}

export function buildOpsOverview(input: { hosts: Host[]; services: Service[]; incidents: Incident[]; checks: Check[]; recoveryPoints: RecoveryPoint[]; blastRadius: BlastRadius[]; proxmox: ProxmoxDashboard | null }): OpsOverview {
  const { hosts, services, incidents, checks, recoveryPoints, blastRadius, proxmox } = input;
  const openIncidents = incidents.filter(incident => incident.status === 'open');
  const downServices = services.filter(service => service.status === 'down');
  const degradedServices = services.filter(service => service.status === 'degraded');
  const unknownServices = services.filter(service => service.status === 'unknown');
  const criticalServices = services.filter(service => ['critical', 'high'].includes(service.criticality));
  const criticalDown = criticalServices.filter(service => ['down', 'degraded'].includes(service.status));
  const staleRecovery = recoveryPoints.filter(point => ['stale', 'failed'].includes(recoveryStatus(point)));
  const restoreProof = restoreTestStatus(recoveryPoints);

  const networkServices = services.filter(service => serviceMatches(service, ['pfsense', 'firewall', 'router', 'switch', 'dns', 'dhcp', 'gateway']));
  const proxyServices = services.filter(service => service.proxy_mode === 'caddy' || serviceMatches(service, ['caddy', 'proxy']));
  const backupServices = services.filter(service => serviceMatches(service, ['pbs', 'backup', 'proxmox backup']));
  const pfsense = services.find(service => serviceMatches(service, ['pfsense', 'firewall', 'router']));
  const caddy = services.find(service => serviceMatches(service, ['caddy', 'proxy']));

  const proxmoxRiskCount = (proxmox?.risk?.stoppedCritical?.length ?? 0) + (proxmox?.risk?.failedBackupTasks?.length ?? 0) + (proxmox?.risk?.missingBackups?.length ?? 0) + (proxmox?.risk?.staleBackups?.length ?? 0) + (proxmox?.risk?.storagePressure?.length ?? 0);
  const proxmoxDown = proxmox?.risk?.stoppedCritical?.length ?? 0;
  const failedBackups = proxmox?.risk?.failedBackupTasks?.length ?? 0;
  const uncoveredBackups = proxmox?.risk?.uncoveredBackups?.length ?? 0;
  const staleBackups = (proxmox?.risk?.missingBackups?.length ?? 0) + (proxmox?.risk?.staleBackups?.length ?? 0) + uncoveredBackups;
  const pbsSnapshots = proxmox?.pbsSnapshots?.length ?? 0;

  const networkDown = networkServices.filter(service => service.status === 'down').length;
  const networkDegraded = networkServices.filter(service => service.status === 'degraded').length;
  const proxyDown = proxyServices.filter(service => service.status === 'down').length;
  const proxyDegraded = proxyServices.filter(service => service.status === 'degraded').length;
  const backupDown = backupServices.filter(service => service.status === 'down').length;
  const backupDegraded = backupServices.filter(service => service.status === 'degraded').length + staleRecovery.length + failedBackups + staleBackups + (restoreProof.status === 'degraded' ? 1 : 0);

  const posture = statusFromCounts(openIncidents.length + criticalDown.length + proxmoxDown, proxmoxRiskCount + degradedServices.length + staleRecovery.length, unknownServices.length);
  const headline = posture === 'healthy' ? 'Homelab looks calm' : posture === 'down' ? 'Homelab needs attention' : posture === 'degraded' ? 'Homelab has rough edges' : 'Homelab needs more signal';
  const summary = `${plural(hosts.length, 'host')} · ${plural(services.length, 'service')} · ${plural(checks.length, 'check')} · ${proxmox?.configured ? 'Proxmox live' : 'Proxmox not configured'}`;

  const sections: OpsSection[] = [
    {
      title: 'Virtualization',
      subtitle: 'Proxmox, nodes, workloads, PBS',
      tiles: [
        { label: 'Proxmox connector', value: proxmox?.configured ? 'live' : 'off', status: proxmox?.configured ? 'healthy' : 'unknown', detail: proxmox?.configured ? `${proxmox.nodes?.length ?? 0} nodes, ${proxmox.workloads?.length ?? 0} workloads` : 'Add PVE/PBS env vars for live metrics.' },
        { label: 'Workloads', value: String(proxmox?.workloads?.length ?? 0), status: statusFromCounts(proxmoxDown, 0, proxmox?.configured ? 0 : 1), detail: `${proxmox?.risk?.stoppedCritical?.length ?? 0} stopped critical workload(s).` },
        { label: 'PBS snapshots', value: String(pbsSnapshots), status: statusFromCounts(0, staleBackups, proxmox?.configured ? 0 : 1), detail: `${staleBackups} missing/stale backup signal(s).` },
        { label: 'Storage pressure', value: String(proxmox?.risk?.storagePressure?.length ?? 0), status: statusFromCounts(0, proxmox?.risk?.storagePressure?.length ?? 0), detail: 'Datastores above pressure threshold.' }
      ]
    },
    {
      title: 'Network edge',
      subtitle: 'pfSense/router, switching, DNS/DHCP',
      tiles: [
        { label: 'pfSense/router', value: pfsense?.status ?? 'missing', status: pfsense ? statusFromCounts(pfsense.status === 'down' ? 1 : 0, pfsense.status === 'degraded' ? 1 : 0, pfsense.status === 'unknown' ? 1 : 0) : 'unknown', detail: pfsense ? `${pfsense.name} on ${pfsense.host_name ?? 'unknown host'}` : 'Add a firewall/router service record.' },
        { label: 'Network services', value: String(networkServices.length), status: statusFromCounts(networkDown, networkDegraded, networkServices.length === 0 ? 1 : 0), detail: `${networkDown} down, ${networkDegraded} degraded.` },
        { label: 'Blast radius roots', value: String(blastRadius.length), status: blastRadius.length > 0 ? 'healthy' : 'unknown', detail: 'Dependency roots with downstream impact.' },
        { label: 'Critical services', value: String(criticalServices.length), status: statusFromCounts(criticalDown.length, 0, criticalServices.length === 0 ? 1 : 0), detail: `${criticalDown.length} critical/high service(s) degraded or down.` }
      ]
    },
    {
      title: 'Access & routing',
      subtitle: 'Caddy, TLS, route intent',
      tiles: [
        { label: 'Caddy/proxy', value: caddy?.status ?? 'missing', status: caddy ? statusFromCounts(caddy.status === 'down' ? 1 : 0, caddy.status === 'degraded' ? 1 : 0, caddy.status === 'unknown' ? 1 : 0) : 'unknown', detail: caddy ? `${caddy.name} · ${caddy.desired_hostname || caddy.url || 'no route'}` : 'Add proxy gateway service record.' },
        { label: 'Proxied routes', value: String(proxyServices.length), status: statusFromCounts(proxyDown, proxyDegraded, proxyServices.length === 0 ? 1 : 0), detail: `${proxyDown} down, ${proxyDegraded} degraded.` },
        { label: 'Plain HTTP', value: String(services.filter(service => service.url?.startsWith('http://')).length), status: services.some(service => service.url?.startsWith('http://')) ? 'degraded' : 'healthy', detail: 'Services currently reporting plain HTTP URLs.' },
        { label: 'Public exposure', value: String(services.filter(service => service.exposure === 'public').length), status: services.some(service => service.exposure === 'public') ? 'degraded' : 'healthy', detail: 'Public route intents needing review.' }
      ]
    },
    {
      title: 'Recovery & incidents',
      subtitle: 'Backups, recovery freshness, open tickets',
      tiles: [
        { label: 'Open incidents', value: String(openIncidents.length), status: statusFromCounts(openIncidents.length, 0), detail: 'Active incident tickets.' },
        { label: 'Backup services', value: String(backupServices.length), status: statusFromCounts(backupDown, backupDegraded, backupServices.length === 0 ? 1 : 0), detail: `${backupDown} down, ${backupDegraded} degraded/stale signals.` },
        { label: 'Recovery points', value: String(recoveryPoints.length), status: statusFromCounts(0, staleRecovery.length, recoveryPoints.length === 0 ? 1 : 0), detail: `${staleRecovery.length} stale or failed recovery point(s).` },
        { label: 'Restore proof', value: restoreProof.ageDays === null ? 'missing' : `${restoreProof.ageDays}d`, status: restoreProof.status, detail: restoreProof.label },
        { label: 'Failed backup tasks', value: String(failedBackups), status: statusFromCounts(failedBackups, 0), detail: 'Failed tasks reported by Proxmox/PBS connector.' }
      ]
    }
  ];

  const urgent = [
    ...openIncidents.slice(0, 3).map(incident => `Incident: ${incident.title}`),
    ...criticalDown.slice(0, 3).map(service => `${service.name} is ${service.status}`),
    ...(failedBackups > 0 ? [`${failedBackups} failed backup task(s)`] : []),
    ...(uncoveredBackups > 0 ? [`${uncoveredBackups} workload(s) missing enabled backup job coverage`] : []),
    ...(staleBackups > 0 ? [`${staleBackups} missing/stale PBS backup signal(s)`] : []),
    ...(restoreProof.status === 'degraded' ? [`Restore-test proof: ${restoreProof.label}`] : []),
    ...staleRecovery.slice(0, 2).map(point => `Recovery stale: ${point.label}`)
  ].slice(0, 6);

  return { posture, headline, summary, sections, urgent };
}
