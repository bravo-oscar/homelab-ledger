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
import { recordAudit } from './lib/audit.js';
import { registerBackupRoutes, startScheduledBackupSync } from './routes/backup.js';
import { registerCheckRoutes } from './routes/checks.js';
import { registerDiscoveryRoutes } from './routes/discovery.js';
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

export async function createApp(options: { serveStatic?: boolean; logger?: false } = {}) {
  const app = Fastify({ logger: options.logger === false ? false : loggerConfig });
  await app.register(cors, { origin: true });
  const startedAt = Date.now();

  app.setErrorHandler((error, _request, reply) => {
    app.log.error(error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    reply.status(400).send({ error: message });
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

  const port = Number(process.env.PORT ?? 4010);
  const host = process.env.HOST ?? '127.0.0.1';
  const shutdown = async (signal: NodeJS.Signals) => {
    app.log.info({ signal }, 'shutting down');
    scheduledChecks?.stop();
    scheduledBackupSync?.stop();
    retentionSweeper?.stop();
    dockerSync?.stop();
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
