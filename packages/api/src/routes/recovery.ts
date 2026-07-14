import type { FastifyInstance } from 'fastify';
import { recoveryPointInputSchema, type RecoveryPointInput } from '@homelab-ledger/shared';
import { db } from '../db.js';
import { notFound } from '../lib/httpErrors.js';

export async function registerRecoveryRoutes(app: FastifyInstance) {
  app.get('/api/recovery-points', async () => {
    return db.prepare(`
      SELECT recovery_points.*, services.name AS service_name,
        CAST(julianday('now') - julianday(recovery_points.verified_at) AS INTEGER) AS age_days,
        datetime(recovery_points.verified_at, '+' || recovery_points.review_after_days || ' days') AS review_due_at,
        CASE
          WHEN recovery_points.status IN ('failed', 'stale') THEN recovery_points.status
          WHEN datetime(recovery_points.verified_at, '+' || recovery_points.review_after_days || ' days') < datetime('now') THEN 'stale'
          ELSE 'available'
        END AS freshness_status
      FROM recovery_points
      LEFT JOIN services ON services.id = recovery_points.service_id
      ORDER BY recovery_points.verified_at DESC
      LIMIT 100
    `).all();
  });

  app.post<{ Body: RecoveryPointInput }>('/api/recovery-points', async (request, reply) => {
    const body = recoveryPointInputSchema.parse(request.body);
    const label = body.label;
    const result = db.prepare(`
      INSERT INTO recovery_points (service_id, label, kind, status, artifact_ref, notes, verified_at, review_after_days)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      body.service_id || null,
      label,
      body.kind?.trim() || 'manual',
      body.status?.trim() || 'available',
      body.artifact_ref?.trim() || '',
      body.notes?.trim() || '',
      body.verified_at?.trim() || new Date().toISOString(),
      body.review_after_days || 30
    );
    reply.status(201);
    return db.prepare('SELECT * FROM recovery_points WHERE id = ?').get(result.lastInsertRowid);
  });

  app.post<{ Params: { id: string } }>('/api/recovery-points/:id/verify', async (request) => {
    const result = db.prepare("UPDATE recovery_points SET status = 'available', verified_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(request.params.id));
    if (result.changes === 0) throw notFound('Recovery point');
    return db.prepare('SELECT * FROM recovery_points WHERE id = ?').get(Number(request.params.id));
  });

  app.delete<{ Params: { id: string } }>('/api/recovery-points/:id', async (request) => {
    const result = db.prepare('DELETE FROM recovery_points WHERE id = ?').run(Number(request.params.id));
    if (result.changes === 0) throw notFound('Recovery point');
    return { ok: true };
  });
}
