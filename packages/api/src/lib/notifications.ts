import { db } from '../db.js';

type NotificationEvent = {
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  source: string;
};

function count(query: string) {
  const row = db.prepare(query).get() as { count: number };
  return row.count;
}

export function notificationConfig() {
  return {
    enabled: process.env.NOTIFICATIONS_ENABLED === 'true',
    provider: process.env.NOTIFICATION_PROVIDER || 'webhook',
    webhookConfigured: Boolean(process.env.NOTIFICATION_WEBHOOK_URL),
    dryRun: process.env.NOTIFICATIONS_DRY_RUN !== 'false'
  };
}

export function buildNotificationPreview() {
  const events: NotificationEvent[] = [];
  const openIncidents = count("SELECT COUNT(*) AS count FROM incidents WHERE status = 'open'");
  const downServices = count("SELECT COUNT(*) AS count FROM services WHERE status = 'down'");
  const staleRecovery = count("SELECT COUNT(*) AS count FROM recovery_points WHERE julianday('now') - julianday(verified_at) > review_after_days");
  const failedBackups = count("SELECT COUNT(*) AS count FROM backup_artifacts WHERE status = 'failed'");

  if (downServices > 0) events.push({ severity: 'critical', title: `${downServices} service(s) down`, detail: 'Service status is down in inventory/check results.', source: 'services' });
  if (openIncidents > 0) events.push({ severity: 'warning', title: `${openIncidents} open incident(s)`, detail: 'Incident queue has unresolved items.', source: 'incidents' });
  if (staleRecovery > 0) events.push({ severity: 'warning', title: `${staleRecovery} stale recovery point(s)`, detail: 'Recovery proof is past its review window.', source: 'recovery' });
  if (failedBackups > 0) events.push({ severity: 'critical', title: `${failedBackups} failed backup artifact(s)`, detail: 'Backup artifacts are marked failed.', source: 'backups' });
  if (events.length === 0) events.push({ severity: 'info', title: 'No notification-worthy events', detail: 'No open incidents, down services, stale recovery points, or failed backup artifacts.', source: 'system' });

  return {
    generatedAt: new Date().toISOString(),
    config: notificationConfig(),
    counts: {
      critical: events.filter(event => event.severity === 'critical').length,
      warning: events.filter(event => event.severity === 'warning').length,
      info: events.filter(event => event.severity === 'info').length
    },
    events
  };
}
