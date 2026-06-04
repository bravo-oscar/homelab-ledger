import type { FastifyInstance } from 'fastify';
import { db } from '../db.js';

export async function registerRisksRoutes(app: FastifyInstance) {
  app.get('/api/risks', async () => {
    const rows = db.prepare(`
      SELECT id, name, status, url, backup_policy, snapshot_policy, rollback_plan, runbook, last_check_message
      FROM (
        SELECT services.*,
          (
            SELECT check_results.message
            FROM check_results
            JOIN checks ON checks.id = check_results.check_id
            WHERE checks.service_id = services.id
            ORDER BY check_results.checked_at DESC
            LIMIT 1
          ) AS last_check_message
        FROM services
      )
    `).all() as Array<{ id: number; name: string; status: string; url?: string; backup_policy: string; snapshot_policy: string; rollback_plan: string; runbook: string; last_check_message?: string }>;

    const risks = [];
    for (const service of rows) {
      if (service.status === 'down') risks.push({ serviceId: service.id, level: 'down', message: `${service.name} is down` });
      if (service.status === 'degraded') risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} is degraded` });
      if (service.url?.startsWith('http://')) risks.push({ serviceId: service.id, level: 'down', message: `${service.name} uses insecure HTTP` });
      if (service.last_check_message?.includes('TLS_INVALID')) risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} has a certificate issue` });
      if (!service.backup_policy?.trim()) risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} is missing backup notes` });
      if (!service.snapshot_policy?.trim()) risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} is missing snapshot policy` });
      if (!service.rollback_plan?.trim()) risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} is missing rollback plan` });
      if (!service.runbook?.trim()) risks.push({ serviceId: service.id, level: 'degraded', message: `${service.name} is missing a runbook` });
    }

    const staleRecovery = db.prepare(`
      SELECT recovery_points.*, services.id AS service_id, services.name AS service_name,
        CAST(julianday('now') - julianday(recovery_points.verified_at) AS INTEGER) AS age_days
      FROM recovery_points
      LEFT JOIN services ON services.id = recovery_points.service_id
      WHERE recovery_points.status IN ('stale', 'failed')
        OR datetime(recovery_points.verified_at, '+' || recovery_points.review_after_days || ' days') < datetime('now')
      ORDER BY recovery_points.verified_at ASC
      LIMIT 25
    `).all() as Array<{ service_id?: number; service_name?: string; label: string; status: string; age_days: number; review_after_days: number }>;
    for (const point of staleRecovery) {
      risks.push({ serviceId: point.service_id ?? null, level: point.status === 'failed' ? 'down' : 'degraded', message: `${point.service_name ?? 'Manual recovery point'}: ${point.label} needs recovery verification (${point.age_days}d old / ${point.review_after_days}d policy)` });
    }

    const staleArtifacts = db.prepare(`
      SELECT backup_artifacts.*, services.id AS service_id, services.name AS service_name, backup_sources.name AS source_name,
        CAST(julianday('now') - julianday(COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at)) AS INTEGER) AS age_days
      FROM backup_artifacts
      JOIN backup_sources ON backup_sources.id = backup_artifacts.source_id
      LEFT JOIN services ON services.id = backup_artifacts.service_id
      WHERE backup_artifacts.status IN ('failed', 'stale')
        OR datetime(COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at), '+30 days') < datetime('now')
      ORDER BY COALESCE(backup_artifacts.verified_at, backup_artifacts.backup_finished_at, backup_artifacts.backup_started_at, backup_artifacts.created_at) ASC
      LIMIT 25
    `).all() as Array<{ service_id?: number; service_name?: string; source_name: string; external_id: string; status: string; age_days: number }>;
    for (const artifact of staleArtifacts) {
      risks.push({ serviceId: artifact.service_id ?? null, level: artifact.status === 'failed' ? 'down' : 'degraded', message: `${artifact.service_name ?? artifact.source_name}: backup artifact ${artifact.external_id} needs review (${artifact.age_days}d old)` });
    }
    return risks;
  });
}
