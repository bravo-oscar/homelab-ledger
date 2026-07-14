import { db } from '../db.js';
import { sendMail, smtpConfigFromEnv } from './smtpMailer.js';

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

const SEVERITY_RANK: Record<OutboundNotification['severity'], number> = { info: 0, warning: 1, critical: 2 };

export function severityAllowed(severity: OutboundNotification['severity'], minSeverity: string): boolean {
  const floor = SEVERITY_RANK[minSeverity as OutboundNotification['severity']] ?? 0;
  return SEVERITY_RANK[severity] >= floor;
}

// Quiet hours use the server's local clock, spec "22-7". Criticals always
// pass — quiet hours exist to stop midnight nags, not to hide fires.
export function inQuietHours(spec: string | undefined, hour: number): boolean {
  const match = /^(\d{1,2})\s*-\s*(\d{1,2})$/.exec(spec?.trim() ?? '');
  if (!match) return false;
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (start > 23 || end > 23 || start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

// What "configured" means depends on the provider — email and telegram don't
// use NOTIFICATION_WEBHOOK_URL.
function providerMissingConfig(provider: string): string | null {
  if (provider === 'email') return smtpConfigFromEnv() ? null : 'email needs NOTIFY_SMTP_HOST, NOTIFY_SMTP_FROM, and NOTIFY_SMTP_TO';
  if (provider === 'telegram') {
    return process.env.NOTIFY_TELEGRAM_TOKEN && process.env.NOTIFY_TELEGRAM_CHAT_ID
      ? null
      : 'telegram needs NOTIFY_TELEGRAM_TOKEN and NOTIFY_TELEGRAM_CHAT_ID';
  }
  return process.env.NOTIFICATION_WEBHOOK_URL ? null : 'NOTIFICATION_WEBHOOK_URL is not set';
}

async function sendViaProvider(provider: string, notification: OutboundNotification): Promise<DeliveryResult> {
  try {
    if (provider === 'email') {
      const smtp = smtpConfigFromEnv();
      if (!smtp) return { delivered: false, reason: 'email provider is not configured' };
      await sendMail(smtp, {
        subject: `[homelab-ledger] ${notification.severity.toUpperCase()}: ${notification.title}`,
        text: `${notification.detail}\n\nsource: ${notification.source}\nseverity: ${notification.severity}`
      });
      return { delivered: true, reason: `sent via email to ${smtp.to.join(', ')}` };
    }
    if (provider === 'telegram') {
      const response = await fetch(`https://api.telegram.org/bot${process.env.NOTIFY_TELEGRAM_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: process.env.NOTIFY_TELEGRAM_CHAT_ID,
          text: `${notification.severity === 'critical' ? '🚨' : notification.severity === 'warning' ? '⚠️' : 'ℹ️'} ${notification.title}\n${notification.detail}`
        }),
        signal: AbortSignal.timeout(8000)
      });
      return response.ok
        ? { delivered: true, reason: 'sent via telegram' }
        : { delivered: false, reason: `telegram responded ${response.status} ${response.statusText}` };
    }
    const request = buildProviderRequest(provider, process.env.NOTIFICATION_WEBHOOK_URL ?? '', notification);
    const response = await fetch(request.url, { ...request.init, signal: AbortSignal.timeout(8000) });
    return response.ok
      ? { delivered: true, reason: `sent via ${provider}` }
      : { delivered: false, reason: `provider responded ${response.status} ${response.statusText}` };
  } catch (error) {
    return { delivered: false, reason: error instanceof Error ? error.message : 'delivery failed' };
  }
}

// Deliver a single notification, respecting the safety defaults: nothing is
// sent unless NOTIFICATIONS_ENABLED=true, the provider is configured, AND
// NOTIFICATIONS_DRY_RUN=false. A severity floor and quiet hours can mute
// low-priority noise. Failures are reported, never thrown — a dead ntfy
// server must not break the check runner.
export async function deliverNotification(notification: OutboundNotification): Promise<DeliveryResult> {
  const config = notificationConfig();
  if (!config.enabled) return { delivered: false, reason: 'notifications disabled (NOTIFICATIONS_ENABLED!=true)' };
  const missing = providerMissingConfig(config.provider);
  if (missing) return { delivered: false, reason: missing };

  let result: DeliveryResult;
  if (!severityAllowed(notification.severity, config.minSeverity)) {
    result = { delivered: false, reason: `below NOTIFICATIONS_MIN_SEVERITY (${config.minSeverity})` };
  } else if (notification.severity !== 'critical' && inQuietHours(config.quietHours, new Date().getHours())) {
    result = { delivered: false, reason: `quiet hours (${config.quietHours}) — critical still sends` };
  } else if (config.dryRun) {
    result = { delivered: false, reason: 'dry run (set NOTIFICATIONS_DRY_RUN=false to send)' };
  } else {
    result = await sendViaProvider(config.provider, notification);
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
  const provider = process.env.NOTIFICATION_PROVIDER || 'webhook';
  return {
    enabled: process.env.NOTIFICATIONS_ENABLED === 'true',
    provider,
    // Kept name for UI compatibility; means "the active provider has the
    // config it needs", whatever that provider is.
    webhookConfigured: providerMissingConfig(provider) === null,
    dryRun: process.env.NOTIFICATIONS_DRY_RUN !== 'false',
    minSeverity: process.env.NOTIFICATIONS_MIN_SEVERITY || 'info',
    quietHours: process.env.NOTIFICATIONS_QUIET_HOURS || ''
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
