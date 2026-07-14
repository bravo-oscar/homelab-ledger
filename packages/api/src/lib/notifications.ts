import { db } from '../db.js';

type NotificationEvent = {
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  source: string;
};

export type OutboundNotification = {
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  source: string;
};

export type ProviderRequest = { url: string; init: RequestInit };

// Build the HTTP request for each supported provider. All four are plain HTTP
// POSTs so delivery needs no extra dependencies. The webhook URL doubles as the
// provider endpoint: ntfy URLs include the topic, Gotify URLs include
// /message?token=..., Discord URLs are the full webhook URL.
export function buildProviderRequest(provider: string, url: string, notification: OutboundNotification): ProviderRequest {
  const { severity, title, detail } = notification;
  switch (provider) {
    case 'ntfy':
      return {
        url,
        init: {
          method: 'POST',
          headers: {
            Title: title,
            Priority: severity === 'critical' ? 'urgent' : severity === 'warning' ? 'high' : 'default',
            Tags: severity === 'critical' ? 'rotating_light' : severity === 'warning' ? 'warning' : 'information_source'
          },
          body: detail
        }
      };
    case 'gotify':
      return {
        url,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, message: detail, priority: severity === 'critical' ? 8 : severity === 'warning' ? 5 : 2 })
        }
      };
    case 'discord':
      return {
        url,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: `${severity === 'critical' ? '🚨' : severity === 'warning' ? '⚠️' : 'ℹ️'} **${title}**\n${detail}` })
        }
      };
    default:
      return {
        url,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...notification, occurredAt: new Date().toISOString(), app: 'homelab-ledger' })
        }
      };
  }
}

export type DeliveryResult = { delivered: boolean; reason: string };

// Every attempt on a configured setup (including dry runs and failures) is
// recorded so delivery is queryable instead of vanishing into stderr. Wholly
// unconfigured installs are not logged — every incident would otherwise
// leave a row for a feature that's off.
function recordDelivery(notification: OutboundNotification, provider: string, result: DeliveryResult) {
  try {
    db.prepare(`
      INSERT INTO notification_log (severity, title, detail, source, provider, delivered, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(notification.severity, notification.title, notification.detail, notification.source, provider, result.delivered ? 1 : 0, result.reason);
  } catch (error) {
    console.error('failed to record notification delivery', error);
  }
}

// Deliver a single notification, respecting the safety defaults: nothing is
// sent unless NOTIFICATIONS_ENABLED=true, a webhook URL is set, AND
// NOTIFICATIONS_DRY_RUN=false. Failures are reported, never thrown — a dead
// ntfy server must not break the check runner.
export async function deliverNotification(notification: OutboundNotification): Promise<DeliveryResult> {
  const config = notificationConfig();
  if (!config.enabled) return { delivered: false, reason: 'notifications disabled (NOTIFICATIONS_ENABLED!=true)' };
  const url = process.env.NOTIFICATION_WEBHOOK_URL;
  if (!url) return { delivered: false, reason: 'NOTIFICATION_WEBHOOK_URL is not set' };

  let result: DeliveryResult;
  if (config.dryRun) {
    result = { delivered: false, reason: 'dry run (set NOTIFICATIONS_DRY_RUN=false to send)' };
  } else {
    const request = buildProviderRequest(config.provider, url, notification);
    try {
      const response = await fetch(request.url, { ...request.init, signal: AbortSignal.timeout(8000) });
      result = response.ok
        ? { delivered: true, reason: `sent via ${config.provider}` }
        : { delivered: false, reason: `provider responded ${response.status} ${response.statusText}` };
    } catch (error) {
      result = { delivered: false, reason: error instanceof Error ? error.message : 'delivery failed' };
    }
  }
  recordDelivery(notification, config.provider, result);
  return result;
}

// Fire-and-forget wrapper for call sites inside the check runner that must
// never await or throw on delivery problems.
export function dispatchNotification(notification: OutboundNotification) {
  void deliverNotification(notification).then(result => {
    if (!result.delivered && notificationConfig().enabled && !notificationConfig().dryRun) {
      console.error(`notification delivery failed: ${result.reason}`);
    }
  });
}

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

  const updatesAvailable = count('SELECT COUNT(DISTINCT image) AS count FROM docker_containers WHERE update_available = 1');
  const expiringWarranties = count("SELECT COUNT(*) AS count FROM hosts WHERE warranty_expires_at IS NOT NULL AND warranty_expires_at != '' AND julianday(warranty_expires_at) - julianday('now') BETWEEN 0 AND 60");

  if (downServices > 0) events.push({ severity: 'critical', title: `${downServices} service(s) down`, detail: 'Service status is down in inventory/check results.', source: 'services' });
  if (openIncidents > 0) events.push({ severity: 'warning', title: `${openIncidents} open incident(s)`, detail: 'Incident queue has unresolved items.', source: 'incidents' });
  if (staleRecovery > 0) events.push({ severity: 'warning', title: `${staleRecovery} stale recovery point(s)`, detail: 'Recovery proof is past its review window.', source: 'recovery' });
  if (failedBackups > 0) events.push({ severity: 'critical', title: `${failedBackups} failed backup artifact(s)`, detail: 'Backup artifacts are marked failed.', source: 'backups' });
  if (updatesAvailable > 0) events.push({ severity: 'info', title: `${updatesAvailable} container image update(s) available`, detail: 'Registry digests differ from running containers. Review and pull on your schedule.', source: 'docker' });
  if (expiringWarranties > 0) events.push({ severity: 'info', title: `${expiringWarranties} device ${expiringWarranties === 1 ? 'warranty' : 'warranties'} expiring within 60 days`, detail: 'Check warranty dates in inventory before they lapse.', source: 'inventory' });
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
