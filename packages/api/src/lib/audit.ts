import { db } from '../db.js';

type AuditEntry = {
  actor?: string;
  source?: string;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  before?: unknown;
  after?: unknown;
  requestId?: string;
  notes?: string;
};

function jsonOrNull(value: unknown) {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value);
}

export function recordAudit(entry: AuditEntry) {
  db.prepare(`
    INSERT INTO audit_log (actor, source, action, entity_type, entity_id, before_json, after_json, request_id, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.actor ?? 'system',
    entry.source ?? 'api',
    entry.action,
    entry.entityType,
    entry.entityId === undefined || entry.entityId === null ? null : String(entry.entityId),
    jsonOrNull(entry.before),
    jsonOrNull(entry.after),
    entry.requestId ?? null,
    entry.notes ?? null
  );
}
