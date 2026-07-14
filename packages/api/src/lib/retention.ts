import { db } from '../db.js';
import { markSchedulerDone, markSchedulerStart } from './schedulerStatus.js';

export type RetentionResult = { checkResultsDeleted: number; auditLogDeleted: number; pfsenseSamplesDeleted: number; notificationLogDeleted: number };
export type RetentionSweeperHandle = { stop: () => void };

function retentionDays(envVar: string, fallback: number) {
  const parsed = Number(process.env[envVar] ?? fallback);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return parsed;
}

// Delete old check results and audit entries so the SQLite file stops growing
// unbounded. A retention of 0 disables pruning for that table.
export function pruneOldRecords(): RetentionResult {
  const checkResultsDays = retentionDays('CHECK_RESULTS_RETENTION_DAYS', 90);
  const auditLogDays = retentionDays('AUDIT_LOG_RETENTION_DAYS', 365);
  // pfSense interface samples are written on every Metrics-view poll and only
  // feed short-window rate deltas; they don't deserve long retention.
  const pfsenseSamplesDays = retentionDays('PFSENSE_SAMPLE_RETENTION_DAYS', 30);
  const notificationLogDays = retentionDays('NOTIFICATION_LOG_RETENTION_DAYS', 90);

  let checkResultsDeleted = 0;
  let auditLogDeleted = 0;
  let pfsenseSamplesDeleted = 0;
  let notificationLogDeleted = 0;
  if (checkResultsDays > 0) {
    checkResultsDeleted = db.prepare(
      "DELETE FROM check_results WHERE checked_at < datetime('now', ?)"
    ).run(`-${checkResultsDays} days`).changes as number;
  }
  if (auditLogDays > 0) {
    auditLogDeleted = db.prepare(
      "DELETE FROM audit_log WHERE occurred_at < datetime('now', ?)"
    ).run(`-${auditLogDays} days`).changes as number;
  }
  if (pfsenseSamplesDays > 0) {
    pfsenseSamplesDeleted = db.prepare(
      "DELETE FROM pfsense_interface_samples WHERE captured_at < datetime('now', ?)"
    ).run(`-${pfsenseSamplesDays} days`).changes as number;
  }
  if (notificationLogDays > 0) {
    notificationLogDeleted = db.prepare(
      "DELETE FROM notification_log WHERE created_at < datetime('now', ?)"
    ).run(`-${notificationLogDays} days`).changes as number;
  }
  return { checkResultsDeleted, auditLogDeleted, pfsenseSamplesDeleted, notificationLogDeleted };
}

// Daily sweep, primed once at startup, mirroring the other schedulers.
export function startRetentionSweeper(intervalMs = 86_400_000): RetentionSweeperHandle | null {
  if (process.env.DISABLE_SCHEDULER === 'true') return null;

  const sweep = () => {
    markSchedulerStart('retention');
    try {
      const result = pruneOldRecords();
      if (result.checkResultsDeleted > 0 || result.auditLogDeleted > 0 || result.pfsenseSamplesDeleted > 0 || result.notificationLogDeleted > 0) {
        console.info(`retention sweep: pruned ${result.checkResultsDeleted} check result(s), ${result.auditLogDeleted} audit entr(ies), ${result.pfsenseSamplesDeleted} pfSense sample(s), ${result.notificationLogDeleted} notification log row(s)`);
      }
      markSchedulerDone('retention');
    } catch (error) {
      console.error('retention sweep failed', error);
      markSchedulerDone('retention', error);
    }
  };
  const timer = setInterval(sweep, intervalMs).unref();
  sweep();
  return { stop: () => clearInterval(timer) };
}
