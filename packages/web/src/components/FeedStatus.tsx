import { invalidate, useStoreOverview } from '../lib/apiStore.js';

const FEED_LABELS: Record<string, string> = {
  summary: 'summary',
  hosts: 'devices',
  services: 'services',
  incidents: 'incidents',
  checks: 'checks',
  candidates: 'discovery candidates',
  dependencies: 'dependencies',
  recoveryPoints: 'recovery points',
  backupArtifacts: 'backup artifacts',
  blastRadius: 'blast radius',
  proxmox: 'Proxmox connector',
  notificationPreview: 'notification preview',
  maintenanceWindows: 'maintenance windows',
  docker: 'Docker connector',
  audit: 'audit log',
  systemInfo: 'system info',
  notificationHistory: 'notification history'
};

// Replaces the old single error banner: failing feeds are named, everything
// else keeps rendering from its own (possibly stale) data.
export function FeedStatus() {
  const overview = useStoreOverview();
  if (overview.failing.length === 0) return null;
  return <section className="feedStrip" role="alert">
    <strong>{overview.failing.length} data feed{overview.failing.length === 1 ? '' : 's'} failing:</strong>
    <span>{overview.failing.map(item => FEED_LABELS[item.key] ?? item.key).join(', ')}</span>
    <button type="button" className="secondary small" onClick={() => invalidate(...overview.failing.map(item => item.key))}>Retry now</button>
  </section>;
}
