import type { FastifyInstance } from 'fastify';
import { getProxmoxMetrics } from '../proxmoxClient.js';
import { getPfsenseDashboard } from '../pfsenseClient.js';

export async function registerMetricsRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { timeframe?: string } }>('/api/proxmox/metrics', async (request) => getProxmoxMetrics(request.query.timeframe));

  app.get('/api/pfsense/dashboard', async () => getPfsenseDashboard());
}
