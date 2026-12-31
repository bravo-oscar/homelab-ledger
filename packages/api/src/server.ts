import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { db, migrate, seed } from './db.js';
import { startScheduledChecks } from './checkRunner.js';
import { loggerConfig } from './lib/logger.js';
import { startRetentionSweeper } from './lib/retention.js';
import { startScheduledSelfBackup } from './lib/selfBackup.js';
import { recordAudit } from './lib/audit.js';
import { registerBackupRoutes, startScheduledBackupSync } from './routes/backup.js';
import { registerCheckRoutes } from './routes/checks.js';
import { registerDiscoveryRoutes, startScheduledDiscovery } from './routes/discovery.js';
import { registerDockerRoutes, startScheduledDockerSync } from './routes/docker.js';
import { registerDnsRoutes } from './routes/dns.js';
import { registerHostRoutes } from './routes/hosts.js';
import { registerImportExportRoutes } from './routes/importExport.js';
import { registerIncidentsRoutes } from './routes/incidents.js';
import { registerMetricsRoutes } from './routes/metrics.js';
import { registerRecoveryRoutes } from './routes/recovery.js';
import { registerRelationshipsRoutes } from './routes/relationships.js';
import { registerRisksRoutes } from './routes/risks.js';
import { registerServiceRoutes } from './routes/services.js';
import { registerSystemRoutes } from './routes/system.js';

// With no auth, reflecting every Origin (the old `origin: true`) let any
// website open in a LAN browser read and mutate the ledger cross-origin.
// Same-origin requests send no Origin header and are unaffected; localhost
// stays allowed for the Vite dev server; anything else needs an explicit
// CORS_ALLOWED_ORIGINS entry.
function isAllowedCorsOrigin(origin: string): boolean {
  const allowlist = (process.env.CORS_ALLOWED_ORIGINS ?? '').split(',').map(entry => entry.trim()).filter(Boolean);
  if (allowlist.includes(origin)) return true;
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
  } catch {
    return false;
  }
}

function isZodValidationError(error: unknown): error is Error & { issues: Array<{ path: Array<string | number>; message: string }> } {
  return error instanceof Error && error.name === 'ZodError' && Array.isArray((error as { issues?: unknown }).issues);
}

// SQLITE_CONSTRAINT family (unique names, foreign keys): a conflict with
// existing data, not a malformed request or a server bug.
function isSqliteConstraintError(error: unknown): error is Error {
  return error instanceof Error && (error as { code?: unknown }).code === 'ERR_SQLITE_ERROR' && /constraint/i.test(error.message);
}

// Turn a raw SQLite constraint message into something a user can act on
// without leaking table/column internals (e.g. "UNIQUE constraint failed:
// services.name").
function constraintMessage(error: Error): string {
  const message = error.message.toLowerCase();
  if (message.includes('unique')) return 'A record with that name or unique value already exists.';
  if (message.includes('foreign key')) return 'This references a record that does not exist, or is still in use elsewhere.';
  if (message.includes('not null')) return 'A required field is missing.';
  return 'The request conflicts with existing data.';
}

// A full /api/export of a real homelab (inventory + check-result history +
// artifacts) or a large CSV easily exceeds Fastify's 1 MB default, which would
// 413 before any of the error handling below runs. BODY_LIMIT_BYTES overrides.
const BODY_LIMIT_BYTES = Number(process.env.BODY_LIMIT_BYTES ?? 50 * 1024 * 1024);

export async function createApp(options: { serveStatic?: boolean; logger?: false } = {}) {
  const app = Fastify({ logger: options.logger === false ? false : loggerConfig, bodyLimit: Number.isFinite(BODY_LIMIT_BYTES) && BODY_LIMIT_BYTES > 0 ? BODY_LIMIT_BYTES : 50 * 1024 * 1024 });
  await app.register(cors, {
    origin: (origin, callback) => callback(null, !origin || isAllowedCorsOrigin(origin))
  });
  const startedAt = Date.now();

  app.setErrorHandler((error, _request, reply) => {
    if (isZodValidationError(error)) {
      const detail = error.issues.map(issue => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ');
      return reply.status(400).send({ error: `Validation failed — ${detail}` });
    }
    if (isSqliteConstraintError(error)) {
      return reply.status(409).send({ error: constraintMessage(error) });
    }
    const rawStatus = (error as { statusCode?: unknown } | null)?.statusCode;
    const statusCode = typeof rawStatus === 'number' && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
    if (statusCode >= 500) {
      // Unexpected errors are server bugs: log the details, don't leak them.
      app.log.error(error);
      return reply.status(statusCode).send({ error: 'Internal server error' });
    }
    app.log.info({ err: error }, 'request rejected');
    return reply.status(statusCode).send({ error: error instanceof Error ? error.message : 'Request rejected' });
  });

  app.addHook('onResponse', async (request, reply) => {
    const method = request.method.toUpperCase();
    if (!['POST', 'PUT', 'DELETE'].includes(method)) return;
    if (request.url.startsWith('/api/import/preview') || request.url.startsWith('/api/dns/verify')) return;
    // Heartbeat pings arrive every few minutes from cron jobs; auditing them
    // would drown the log in noise.
    if (request.url.startsWith('/api/ping/')) return;

    try {
      recordAudit({
        actor: request.headers['remote-user']?.toString() || 'anonymous',
        source: 'http',
        action: `${method} ${request.routeOptions.url ?? request.url}`,
        entityType: request.routeOptions.url?.toString() ?? request.url,
        entityId: (request.params as { id?: string } | undefined)?.id ?? null,
        requestId: request.id,
        after: { statusCode: reply.statusCode },
        notes: `HTTP ${method} ${request.url}`
      });
    } catch (error) {
      request.log.error(error, 'failed to write audit log entry');
    }
  });

  await registerSystemRoutes(app, startedAt);
  await registerImportExportRoutes(app);
  await registerDnsRoutes(app);

  await registerHostRoutes(app);
  await registerServiceRoutes(app);
  await registerRisksRoutes(app);
  await registerRecoveryRoutes(app);
  await registerBackupRoutes(app);
  await registerRelationshipsRoutes(app);
  await registerIncidentsRoutes(app);
  await registerCheckRoutes(app);
  await registerDiscoveryRoutes(app);
  await registerDockerRoutes(app);
  await registerMetricsRoutes(app);

  const __dirname = dirname(fileURLToPath(import.meta.url));
  const webDist = resolve(__dirname, '../../web/dist');
  if (options.serveStatic !== false && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, prefix: '/' });
    app.setNotFoundHandler((request, reply) => {
      if (request.raw.url?.startsWith('/api/')) return reply.status(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}


async function startServer() {
  migrate();
  seed();
  const app = await createApp();
  const scheduledChecks = startScheduledChecks();
  const scheduledBackupSync = startScheduledBackupSync();
  const retentionSweeper = startRetentionSweeper();
  const dockerSync = startScheduledDockerSync();
  const selfBackup = startScheduledSelfBackup();
  const discoveryRescan = startScheduledDiscovery();

  // Last-resort safety net. Every background job (schedulers, scan jobs,
  // notification dispatch) already catches internally, so these should never
  // fire — but if a future async path throws uncaught, log it loudly instead
  // of letting the process die silently.
  process.on('unhandledRejection', (reason) => {
    app.log.error({ err: reason }, 'unhandled promise rejection');
  });
  process.on('uncaughtException', (error) => {
    app.log.error({ err: error }, 'uncaught exception');
  });

  const port = Number(process.env.PORT ?? 4010);
  const host = process.env.HOST ?? '127.0.0.1';
  const shutdown = async (signal: NodeJS.Signals) => {
    app.log.info({ signal }, 'shutting down');
    scheduledChecks?.stop();
    scheduledBackupSync?.stop();
    retentionSweeper?.stop();
    dockerSync?.stop();
    selfBackup?.stop();
    discoveryRescan?.stop();
    await app.close();
    db.close();
  };

  process.once('SIGTERM', () => {
    shutdown('SIGTERM').catch(error => {
      app.log.error(error, 'graceful shutdown failed');
      process.exitCode = 1;
    });
  });

  process.once('SIGINT', () => {
    shutdown('SIGINT').catch(error => {
      app.log.error(error, 'graceful shutdown failed');
      process.exitCode = 1;
    });
  });

  await app.listen({ port, host });
}

const isDirectRun = process.argv[1] ? resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (isDirectRun) await startServer();
