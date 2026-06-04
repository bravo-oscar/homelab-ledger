import type { Check, Dependency, DiscoveryCandidate, Host, RecoveryPoint, Service } from '../types.js';
import { recoveryStatus, serviceTarget } from './ledgerUi.js';

export type LabQualityItem = {
  label: string;
  value: string;
  status: 'healthy' | 'degraded' | 'down' | 'unknown';
  detail: string;
};

export type LabQualityReport = {
  score: number;
  label: string;
  items: LabQualityItem[];
  nextSteps: string[];
};

function pct(numerator: number, denominator: number) {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 100);
}

function statusForPercent(value: number): LabQualityItem['status'] {
  if (value >= 85) return 'healthy';
  if (value >= 55) return 'degraded';
  return 'down';
}

export function buildLabQualityReport(input: { hosts: Host[]; services: Service[]; checks: Check[]; dependencies: Dependency[]; recoveryPoints: RecoveryPoint[]; candidates: DiscoveryCandidate[] }): LabQualityReport {
  const { hosts, services, checks, dependencies, recoveryPoints, candidates } = input;
  const serviceCount = services.length;
  const checksByService = new Set(checks.map(check => check.service_id));
  const servicesWithChecks = services.filter(service => checksByService.has(service.id)).length;
  const servicesLinkedToHosts = services.filter(service => Boolean(service.host_id)).length;
  const servicesWithRecoveryDocs = services.filter(service => service.backup_policy?.trim() && service.rollback_plan?.trim() && service.runbook?.trim()).length;
  const servicesWithRouteIntent = services.filter(service => service.proxy_mode === 'none' || (service.desired_hostname?.trim() && serviceTarget(service))).length;
  const dependentServiceIds = new Set(dependencies.map(dep => dep.service_id));
  const dependencyCoverage = services.filter(service => dependentServiceIds.has(service.id)).length;
  const freshRecoveryPoints = recoveryPoints.filter(point => recoveryStatus(point) === 'available').length;
  const newCandidates = candidates.filter(candidate => candidate.status === 'new').length;

  const hostCoverage = pct(servicesLinkedToHosts, serviceCount);
  const checkCoverage = pct(servicesWithChecks, serviceCount);
  const docsCoverage = pct(servicesWithRecoveryDocs, serviceCount);
  const routeCoverage = pct(servicesWithRouteIntent, serviceCount);
  const dependencyPercent = pct(dependencyCoverage, serviceCount);
  const recoveryPercent = pct(freshRecoveryPoints, Math.max(recoveryPoints.length, serviceCount > 0 ? 1 : 0));

  const scoreParts = serviceCount > 0 ? [hostCoverage, checkCoverage, docsCoverage, routeCoverage, dependencyPercent, recoveryPercent] : [hosts.length > 0 ? 40 : 0];
  const score = Math.round(scoreParts.reduce((sum, value) => sum + value, 0) / scoreParts.length);
  const label = score >= 85 ? 'Operationally useful' : score >= 55 ? 'Good skeleton, needs detail' : 'Needs lab data';

  const items: LabQualityItem[] = [
    { label: 'Inventory links', value: `${servicesLinkedToHosts}/${serviceCount}`, status: statusForPercent(hostCoverage), detail: 'Services attached to a device/host.' },
    { label: 'Health checks', value: `${servicesWithChecks}/${serviceCount}`, status: statusForPercent(checkCoverage), detail: 'Services with at least one check.' },
    { label: 'Recovery docs', value: `${servicesWithRecoveryDocs}/${serviceCount}`, status: statusForPercent(docsCoverage), detail: 'Services with backup policy, rollback plan, and runbook.' },
    { label: 'Route intent', value: `${servicesWithRouteIntent}/${serviceCount}`, status: statusForPercent(routeCoverage), detail: 'Services with desired hostname and proxy/direct target.' },
    { label: 'Dependency map', value: `${dependencyCoverage}/${serviceCount}`, status: statusForPercent(dependencyPercent), detail: 'Services represented in dependency chains.' },
    { label: 'Fresh recovery', value: `${freshRecoveryPoints}/${recoveryPoints.length}`, status: statusForPercent(recoveryPercent), detail: 'Recovery points currently available/fresh.' },
    { label: 'Discovery queue', value: `${newCandidates} new`, status: newCandidates > 10 ? 'degraded' : 'healthy', detail: 'New candidates waiting for review/import.' }
  ];

  const nextSteps = [
    servicesLinkedToHosts < serviceCount ? 'Attach orphan services to devices.' : null,
    servicesWithChecks < serviceCount ? 'Add health checks for services without probes.' : null,
    servicesWithRecoveryDocs < serviceCount ? 'Fill backup policy, rollback plan, and runbook fields.' : null,
    servicesWithRouteIntent < serviceCount ? 'Fill desired hostname/proxy target for route planning.' : null,
    dependencyCoverage < serviceCount ? 'Map dependencies for critical services first.' : null,
    freshRecoveryPoints === 0 ? 'Add or verify at least one recovery point.' : null,
    newCandidates > 0 ? 'Review discovery candidates and import the real devices.' : null
  ].filter((step): step is string => Boolean(step)).slice(0, 4);

  return { score, label, items, nextSteps };
}
