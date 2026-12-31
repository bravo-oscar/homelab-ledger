import type { BlastRadius, Check, DiscoveryCandidate, RecoveryPoint, Service } from '../types.js';
import type { DashboardRiskItem } from '../components/DashboardRiskRadar.js';
import { recoveryStatus, serviceTarget } from './ledgerUi.js';

export type ReviewTicketGroup = {
  label: string;
  items: Array<{ service: Service; issue: string }>;
};

export type ServiceReviewItem = {
  service: Service;
  issues: string[];
};

export function staleRecoveryPoints(recoveryPoints: RecoveryPoint[]): RecoveryPoint[] {
  return recoveryPoints.filter(point => ['stale', 'failed'].includes(recoveryStatus(point)));
}

export function buildChecksByService(checks: Check[]): Map<number, number> {
  const checksByService = new Map<number, number>();
  checks.forEach(check => checksByService.set(check.service_id, (checksByService.get(check.service_id) ?? 0) + 1));
  return checksByService;
}

export function serviceReviewIssues(service: Service, checksByService: Map<number, number>): string[] {
  return [
    !service.host_id ? 'No device linked' : null,
    !service.url?.trim() && !service.port ? 'No URL or port' : null,
    !checksByService.has(service.id) ? 'No health check' : null,
    service.proxy_mode !== 'none' && !service.desired_hostname?.trim() ? 'No route hostname' : null,
    service.proxy_mode === 'caddy' && !serviceTarget(service) ? 'No proxy target' : null,
    service.exposure === 'public' ? 'Public exposure needs review' : null,
    !service.backup_policy?.trim() ? 'Missing backup notes' : null,
    !service.rollback_plan?.trim() ? 'Missing rollback plan' : null,
    !service.runbook?.trim() ? 'Missing runbook' : null
  ].filter((issue): issue is string => Boolean(issue));
}

export function unconfiguredServices(services: Service[], checks: Check[]): ServiceReviewItem[] {
  const checksByService = buildChecksByService(checks);
  return services.map(service => ({ service, issues: serviceReviewIssues(service, checksByService) })).filter(item => item.issues.length > 0);
}

export function buildReviewTicketGroups(services: Service[], checks: Check[]): ReviewTicketGroup[] {
  const checksByService = buildChecksByService(checks);
  const issuesFor = (service: Service) => serviceReviewIssues(service, checksByService);
  return [
    { label: 'Broken now', items: services.filter(service => ['down', 'degraded'].includes(service.status)).map(service => ({ service, issue: `${service.name} is ${service.status}` })) },
    { label: 'Route intent', items: services.filter(service => service.proxy_mode !== 'none' && (!service.desired_hostname?.trim() || !serviceTarget(service))).map(service => ({ service, issue: !service.desired_hostname?.trim() ? 'Missing desired hostname' : 'Missing proxy target' })) },
    { label: 'Insecure / TLS', items: services.filter(service => service.url?.startsWith('http://') || service.last_check_message?.includes('TLS_INVALID') || service.tls_mode === 'none').map(service => ({ service, issue: service.last_check_message?.includes('TLS_INVALID') ? 'TLS certificate issue' : service.tls_mode === 'none' ? 'No TLS intended' : 'Currently plain HTTP' })) },
    { label: 'Recovery docs', items: services.filter(service => !service.backup_policy?.trim() || !service.rollback_plan?.trim() || !service.runbook?.trim()).map(service => ({ service, issue: issuesFor(service).filter(issue => issue.startsWith('Missing')).join(', ') || 'Recovery metadata incomplete' })) }
  ];
}

function parseCandidatePorts(value: string): number[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((port): port is number => Number.isInteger(port)) : [];
  } catch {
    return [];
  }
}

function discoveryRiskItems(candidates: DiscoveryCandidate[]): DashboardRiskItem[] {
  return candidates
    .filter(candidate => ['new', 'reviewing'].includes(candidate.status))
    .flatMap(candidate => {
      const ports = new Set(parseCandidatePorts(candidate.open_ports));
      const label = candidate.hostname || candidate.ip_address;
      const items: Array<DashboardRiskItem | null> = [
        ports.has(80) || ports.has(8080) ? { level: 'degraded', text: `${label} exposes a likely plain HTTP management UI`, serviceId: 0, action: 'Open discovery', target: 'discovery' } : null,
        ports.has(445) || ports.has(139) ? { level: 'degraded', text: `${label} exposes SMB`, serviceId: 0, action: 'Open discovery', target: 'discovery' } : null,
        ports.has(22) ? { level: 'unknown', text: `${label} exposes SSH`, serviceId: 0, action: 'Open discovery', target: 'discovery' } : null,
        !candidate.notes.includes('matches existing host') && [80, 443, 8006, 8123, 11434].some(port => ports.has(port))
          ? { level: 'unknown', text: `${label} looks like an unmapped service`, serviceId: 0, action: 'Open discovery', target: 'discovery' }
          : null
      ];
      return items;
    })
    .filter((item): item is DashboardRiskItem => Boolean(item));
}

export function buildRiskItems(services: Service[], blastRadius: BlastRadius[], recoveryPoints: RecoveryPoint[], candidates: DiscoveryCandidate[] = []): DashboardRiskItem[] {
  const stale = staleRecoveryPoints(recoveryPoints);
  return [
    ...services.filter(service => service.status === 'down').map(service => ({ level: 'down', text: `${service.name} is down`, serviceId: service.id, action: 'Open service' })),
    ...blastRadius.filter(item => ['down', 'degraded'].includes(item.service_status)).map(item => ({ level: item.service_status, text: `${item.service_name} impacts ${item.affected_count} dependent service${item.affected_count === 1 ? '' : 's'}`, serviceId: item.service_id, action: 'View blast radius' })),
    ...services.filter(service => service.status === 'degraded').map(service => ({ level: 'degraded', text: `${service.name} is degraded`, serviceId: service.id, action: 'Open service' })),
    ...stale.map(point => ({ level: recoveryStatus(point) === 'failed' ? 'down' : 'degraded', text: `${point.service_name ?? 'Manual recovery'}: ${point.label} needs verification`, serviceId: 0, action: 'Open recovery', target: 'recovery' })),
    ...discoveryRiskItems(candidates),
    ...services.filter(service => service.url?.startsWith('http://')).map(service => ({ level: 'down', text: `${service.name} uses insecure HTTP`, serviceId: service.id, action: 'Review service' })),
    ...services.filter(service => service.last_check_message?.includes('TLS_INVALID')).map(service => ({ level: 'degraded', text: `${service.name} has a certificate issue`, serviceId: service.id, action: 'Review cert' })),
    ...services.filter(service => !service.backup_policy?.trim()).map(service => ({ level: 'degraded', text: `${service.name} is missing backup notes`, serviceId: service.id, action: 'Add backup notes' })),
    ...services.filter(service => !service.snapshot_policy?.trim()).map(service => ({ level: 'degraded', text: `${service.name} is missing snapshot policy`, serviceId: service.id, action: 'Add snapshot plan' })),
    ...services.filter(service => !service.rollback_plan?.trim()).map(service => ({ level: 'degraded', text: `${service.name} is missing rollback plan`, serviceId: service.id, action: 'Add rollback' })),
    ...services.filter(service => !service.runbook?.trim()).map(service => ({ level: 'degraded', text: `${service.name} is missing a runbook`, serviceId: service.id, action: 'Add runbook' }))
  ].slice(0, 10) satisfies DashboardRiskItem[];
}
