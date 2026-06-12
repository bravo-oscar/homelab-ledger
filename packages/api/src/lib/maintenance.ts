import { db } from '../db.js';

// True when the service (or everything, via a global window with NULL
// service_id) is inside an active maintenance window. Pass null to ask only
// about global windows — used for incidents not tied to a service, like
// Docker container alerts.
export function inMaintenanceWindow(serviceId: number | null): boolean {
  const row = serviceId === null
    ? db.prepare(`
        SELECT 1 FROM maintenance_windows
        WHERE service_id IS NULL AND starts_at <= datetime('now') AND ends_at > datetime('now')
        LIMIT 1
      `).get()
    : db.prepare(`
        SELECT 1 FROM maintenance_windows
        WHERE (service_id IS NULL OR service_id = ?) AND starts_at <= datetime('now') AND ends_at > datetime('now')
        LIMIT 1
      `).get(serviceId);
  return row !== undefined;
}
