import type { BackupArtifact, Check, Incident, ProxmoxDashboard, RecoveryPoint, Service } from '../types.js';
import { recoveryStatus, restoreTestStatus } from './ledgerUi.js';

export type CommandPlanItem = {
  id: string;
  level: 'down' | 'degraded' | 'unknown' | 'healthy';
  lane: 'Incidents' | 'Services' | 'Backups' | 'Recovery' | 'Routes' | 'Inventory';
  title: string;
  evidence: string;
  impact: string;
  nextStep: string;
  target: 'incidents' | 'service' | 'infrastructure' | 'recovery' | 'proxy' | 'review' | 'monitoring';
  serviceId?: number;
  rank: number;
};

function plural(count: number, singular: string, pluralText = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralText}`;
}

function addIf<T>(condition: boolean, item: T): T[] {
  return condition ? [item] : [];
}

export function buildCommandPlan(input: { services: Service[]; incidents: Incident[]; checks: Check[]; recoveryPoints: RecoveryPoint[]; backupArtifacts: BackupArtifact[]; proxmox: ProxmoxDashboard | null }): CommandPlanItem[] {
  const { services, incidents, checks, recoveryPoints, backupArtifacts, proxmox } = input;
  const openIncidents = incidents.filter(incident => incident.status === 'open');
  const downCritical = services.filter(service => ['critical', 'high'].includes(service.criticality) && ['down', 'degraded'].includes(service.status));
  const failedBackupTasks = proxmox?.risk?.failedBackupTasks?.length ?? 0;
  const uncoveredBackups = proxmox?.risk?.uncoveredBackups?.length ?? 0;
  const missingBackups = proxmox?.risk?.missingBackups?.length ?? 0;
  const staleBackups = proxmox?.risk?.staleBackups?.length ?? 0;
  const restoreProof = restoreTestStatus(recoveryPoints);
  const staleRecovery = recoveryPoints.filter(point => ['stale', 'failed'].includes(recoveryStatus(point)));
  const plainHttp = services.filter(service => service.url?.startsWith('http://'));
  const publicServices = services.filter(service => service.exposure === 'public');
  const servicesWithoutChecks = services.filter(service => !checks.some(check => check.service_id === service.id));
  const criticalWithoutRecovery = services.filter(service => ['critical', 'high'].includes(service.criticality) && !recoveryPoints.some(point => point.service_id === service.id));
  const failedArtifacts = backupArtifacts.filter(artifact => artifact.status === 'failed');

  const items: CommandPlanItem[] = [
    ...addIf(openIncidents.length > 0, {
      id: 'open-incidents', level: 'down' as const, lane: 'Incidents' as const, title: 'Clear open incidents first', evidence: `${plural(openIncidents.length, 'incident')} open`, impact: 'Active incidents usually mean user-visible or operator-visible breakage.', nextStep: 'Open incident queue, resolve stale noise, then chase real failures.', target: 'incidents' as const, rank: 10
    }),
    ...downCritical.slice(0, 3).map((service, index) => ({
      id: `critical-service-${service.id}`, level: service.status === 'down' ? 'down' as const : 'degraded' as const, lane: 'Services' as const, title: `${service.name} is ${service.status}`, evidence: `${service.criticality} service on ${service.host_name ?? 'unknown device'}`, impact: 'Critical/high services should not stay red while cleanup work continues.', nextStep: 'Open the focused service view, inspect last check message and dependency blast radius.', target: 'service' as const, serviceId: service.id, rank: 20 + index
    })),
    ...addIf(failedBackupTasks > 0, {
      id: 'failed-backup-tasks', level: 'down' as const, lane: 'Backups' as const, title: 'Investigate failed Proxmox backup tasks', evidence: `${plural(failedBackupTasks, 'failed task')}`, impact: 'A failed backup task can silently erase restore confidence for multiple workloads.', nextStep: 'Open Infrastructure, expand failed task details, then inspect the UPID log in Proxmox.', target: 'infrastructure' as const, rank: 30
    }),
    ...addIf(failedArtifacts.length > 0, {
      id: 'failed-artifacts', level: 'down' as const, lane: 'Backups' as const, title: 'Backup artifacts marked failed', evidence: `${plural(failedArtifacts.length, 'failed artifact')}`, impact: 'Imported backup evidence includes failed results that should not be trusted for recovery.', nextStep: 'Open Recovery, review failed artifacts, and replace them with fresh known-good backups.', target: 'recovery' as const, rank: 35
    }),
    ...addIf(uncoveredBackups + missingBackups + staleBackups > 0, {
      id: 'backup-coverage', level: 'degraded' as const, lane: 'Backups' as const, title: 'Close backup coverage gaps', evidence: `${uncoveredBackups} unscheduled · ${missingBackups} missing · ${staleBackups} stale`, impact: 'Protected-tier workloads need both scheduled jobs and recent PBS evidence.', nextStep: 'Use Infrastructure Backup Posture and Critical Risks to decide job changes or manual backup runs.', target: 'infrastructure' as const, rank: 40
    }),
    ...addIf(restoreProof.status !== 'healthy', {
      id: 'restore-proof', level: 'degraded' as const, lane: 'Recovery' as const, title: 'Record or refresh restore-test proof', evidence: restoreProof.label, impact: 'Backups prove copies exist. Restore proof proves they are usable.', nextStep: 'Open Recovery and record a restore-test recovery point from a recent artifact.', target: 'recovery' as const, rank: 50
    }),
    ...addIf(criticalWithoutRecovery.length > 0, {
      id: 'critical-recovery-gaps', level: 'degraded' as const, lane: 'Recovery' as const, title: 'Add recovery proof for critical/high services', evidence: `${plural(criticalWithoutRecovery.length, 'service')} missing recovery proof`, impact: 'Critical services without recovery records create blind spots during outages.', nextStep: 'Use Recovery → Draft recovery point for each missing service.', target: 'recovery' as const, rank: 55
    }),
    ...addIf(staleRecovery.length > 0, {
      id: 'stale-recovery', level: 'degraded' as const, lane: 'Recovery' as const, title: 'Review stale recovery points', evidence: `${plural(staleRecovery.length, 'recovery point')} stale or failed`, impact: 'Old recovery evidence goes stale as services and configs drift.', nextStep: 'Mark verified if still valid, otherwise create a fresh recovery point.', target: 'recovery' as const, rank: 60
    }),
    ...addIf(plainHttp.length + publicServices.length > 0, {
      id: 'route-hardening', level: 'degraded' as const, lane: 'Routes' as const, title: 'Tighten route and exposure hygiene', evidence: `${plainHttp.length} plain HTTP · ${publicServices.length} public`, impact: 'Internal HTTP and public exposure need explicit review before they become permanent weirdness.', nextStep: 'Open Proxy/DNS plan, verify DNS drift, then move safe targets behind Caddy.', target: 'proxy' as const, rank: 70
    }),
    ...addIf(servicesWithoutChecks.length > 0, {
      id: 'missing-checks', level: 'unknown' as const, lane: 'Inventory' as const, title: 'Add health checks to quiet unknowns', evidence: `${plural(servicesWithoutChecks.length, 'service')} without checks`, impact: 'No check means Ledger cannot tell quiet from broken.', nextStep: 'Open Monitoring or Review Queue and add/sync checks for important services first.', target: 'monitoring' as const, rank: 80
    })
  ];

  return items.sort((a, b) => a.rank - b.rank).slice(0, 8);
}
